#!/usr/bin/env node
// Drives a throwaway copy of the app. Usage: verify.mjs up | doctor | look [page] [--phone] | run <journey|all> | down
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const APP = "flow";
/** Ports of the real app. This script never starts on, drives or stops anything there. */
const LIVE_PORTS = [8787, 5173];
/** Keeps a verification run off paid odds credits and the AI research tool, even when a .env exists. */
const SAFE_ENV = { ODDS_API_KEY: "", RESEARCH_PROVIDER: "off" };

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, "../../../..");
const RUNS = join(ROOT, "data/verify");
const [cmd, ...args] = process.argv.slice(2);
const phone = args.includes("--phone");
const arg = args.find((a) => !a.startsWith("--"));

const fail = (msg) => {
  console.error(`FAIL ${msg}`);
  process.exit(1);
};
const sh = (bin, a, opts = {}) =>
  (
    execFileSync(bin, a, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts }) ?? ""
  ).trim();
/** Changes when the commit, an edit or a new file changes, because the web build is made once, at `up`. */
const codeId = () => {
  const code = ["--", "apps", "packages"];
  const fresh = sh("git", ["ls-files", "-o", "--exclude-standard", ...code])
    .split("\n")
    .filter(Boolean);
  const h = createHash("sha256").update(
    sh("git", ["rev-parse", "HEAD"]) + sh("git", ["diff", "HEAD", ...code]),
  );
  for (const f of fresh) h.update(f).update(readFileSync(join(ROOT, f)));
  return h.digest("hex").slice(0, 12);
};
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const freePort = () =>
  new Promise((ok, no) => {
    const s = createServer()
      .once("error", no)
      .listen(0, "127.0.0.1", () => {
        const { port } = s.address();
        s.close(() => ok(port));
      });
  });
const portOwner = (port) => {
  try {
    return Number(sh("lsof", ["-tnP", `-iTCP:${port}`, "-sTCP:LISTEN"]).split("\n")[0]);
  } catch {
    return null;
  }
};

const hasOpen = (pid, file) => {
  try {
    return sh("lsof", ["-p", String(pid), "-Fn"]).includes(`n${file}`);
  } catch {
    return false;
  }
};

/** The run to act on: VERIFY_RUN if set, else the newest one still marked as up. */
function current() {
  const ids = process.env.VERIFY_RUN
    ? [process.env.VERIFY_RUN]
    : existsSync(RUNS)
      ? readdirSync(RUNS).sort().reverse()
      : [];
  const id = ids.find((i) => existsSync(join(RUNS, i, "state.json")));
  if (!id) fail("no run is up. Start one with: verify.mjs up");
  return JSON.parse(readFileSync(join(RUNS, id, "state.json"), "utf8"));
}

function stop(s) {
  for (const pid of [s.web, s.api]) {
    if (!pid || !alive(pid)) continue;
    // only stop a process this run started: its command line names our run folder or port
    const command = sh("ps", ["-o", "command=", "-p", String(pid)]);
    if (command.includes(s.id)) process.kill(pid, "SIGTERM");
  }
}

async function up() {
  const id = `${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}-${process.pid}`;
  const dir = join(RUNS, id);
  mkdirSync(join(dir, "evidence"), { recursive: true });
  const [apiPort, webPort] = [await freePort(), await freePort()];
  if ([apiPort, webPort].some((p) => LIVE_PORTS.includes(p))) fail("picked a live port, run up again");
  const db = join(dir, "demo.db");
  const env = {
    ...process.env,
    ...SAFE_ENV,
    DATABASE_PATH: db,
    API_PORT: String(apiPort),
    LOG_LEVEL: "warn",
  };
  const opts = { env, stdio: ["ignore", "inherit", "inherit"] };
  sh(process.execPath, ["--import", "tsx", "apps/worker/src/seed-demo.ts"], opts);
  const vite = join(ROOT, "apps/web/node_modules/vite/bin/vite.js");
  const web = join(dir, "web");
  sh(process.execPath, [vite, "build", "--outDir", web, "--emptyOutDir", "--logLevel", "warn"], {
    ...opts,
    cwd: join(ROOT, "apps/web"),
  });
  const start = (name, a, cwd = ROOT) => {
    const log = openSync(join(dir, `${name}.log`), "a");
    const p = spawn(process.execPath, a, { cwd, env, detached: true, stdio: ["ignore", log, log] });
    p.unref();
    return p.pid;
  };
  const s = { id, dir, db, apiPort, webPort, url: `http://127.0.0.1:${webPort}`, code: codeId() };
  // the trailing run id is ignored by the server; it lets `down` recognise its own process
  s.api = start("api", ["--import", "tsx", "apps/api/src/main.ts", id]);
  s.web = start(
    "web",
    // Vite allows one preview per project by default. Each run has its own build, port and database.
    [
      vite,
      "preview",
      "--bypass-lock",
      "--outDir",
      web,
      "--host",
      "127.0.0.1",
      "--port",
      String(webPort),
      "--strictPort",
    ],
    join(ROOT, "apps/web"),
  );
  writeFileSync(join(dir, "state.json"), JSON.stringify(s, null, 2));
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(`${s.url}/api/health`).then(
        (r) => r.ok,
        () => false,
      )
    ) {
      console.log(`UP ${APP} ${s.url} (run ${id})`);
      return;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  stop(s);
  rmSync(join(dir, "state.json"));
  fail(`didn't become ready in 30s, see ${dir}/api.log and web.log`);
}

async function doctor(s) {
  const checks = {
    "api process is ours": alive(s.api) && portOwner(s.apiPort) === s.api,
    "web process is ours": alive(s.web) && portOwner(s.webPort) === s.web,
    "not a live port": ![s.apiPort, s.webPort].some((p) => LIVE_PORTS.includes(p)),
    "api has the demo database open": hasOpen(s.api, s.db),
    "page reaches the api": await fetch(`${s.url}/api/health`).then(
      (r) => r.ok,
      () => false,
    ),
    "code unchanged since up": s.code === codeId(),
  };
  for (const [k, ok] of Object.entries(checks)) console.log(`${ok ? "ok  " : "FAIL"} ${k}`);
  if (Object.values(checks).includes(false)) fail("instance is not worth driving: run down, then up");
}

/** One hidden Chrome per command, so it doesn't keep flashing in the Dock. Each page gets its own clean profile. */
let browser;
async function withPage(s, isPhone, fn) {
  browser ??= await chromium.launch({ channel: "chrome" });
  let page;
  try {
    page = await browser.newPage(
      isPhone
        ? { viewport: { width: 428, height: 926 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }
        : { viewport: { width: 1440, height: 1000 } },
    );
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const shot = async (name) => {
      const f = join(s.dir, "evidence", name);
      await page.screenshot({ path: `${f}.png` });
      writeFileSync(`${f}.aria.txt`, `${page.url()}\n${await page.locator("body").ariaSnapshot()}\n`);
    };
    const api = async (path) => (await fetch(`${s.url}${path}`)).json();
    await fn({ page, shot, api, url: s.url });
    if (errors.length) throw new Error(`page errors: ${errors.join("; ")}`);
  } finally {
    await page?.close();
  }
}

async function run(s) {
  const all = readdirSync(join(here, "journeys")).map((f) => f.replace(/\.mjs$/, ""));
  const names = arg === "all" ? all : [arg];
  if (!names.every((n) => all.includes(n))) fail(`pick a journey: all, ${all.join(", ")}`);
  let bad = 0;
  for (const name of names) {
    const j = await import(join(here, "journeys", `${name}.mjs`));
    let at = "start";
    try {
      await withPage(s, j.phone, async (ctx) => {
        const step = async (label, fn) => {
          at = label;
          await fn();
          console.log(`ok   ${name}: ${label}`);
        };
        await j.default({ ...ctx, step, shot: (n) => ctx.shot(`${name}-${n}`) }).catch(async (e) => {
          await ctx.shot(`${name}-FAILED`);
          throw e;
        });
      });
    } catch (e) {
      bad++;
      console.log(`FAIL ${name}: ${at}\n${e.message}`);
    }
  }
  console.log(`${names.length - bad}/${names.length} journeys passed. Evidence: ${join(s.dir, "evidence")}`);
  if (bad) process.exitCode = 1;
}

if (cmd === "up") await up();
else if (cmd === "doctor") await doctor(current());
else if (cmd === "look")
  await withPage(current(), phone, async ({ page, shot, url }) => {
    await page.goto(url);
    if (arg) await page.getByRole("navigation", { name: "Pages" }).getByRole("button", { name: arg }).click();
    await page.waitForLoadState("networkidle");
    await shot(`look-${(arg ?? "home").replace(/\W+/g, "-")}${phone ? "-phone" : ""}`);
    console.log(await page.locator("body").ariaSnapshot());
  });
else if (cmd === "run") {
  const s = current();
  await doctor(s);
  await run(s);
} else if (cmd === "down") {
  const s = current();
  stop(s);
  for (const f of ["demo.db", "demo.db-shm", "demo.db-wal", "web", "state.json"])
    rmSync(join(s.dir, f), { recursive: true, force: true });
  console.log(`DOWN ${s.id}. Evidence kept: ${join(s.dir, "evidence")}`);
} else fail("usage: verify.mjs up | doctor | look [page] [--phone] | run <journey|all> | down");
await browser?.close();
