import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync, readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { REPO_ROOT } from "@flow/db";

/**
 * Background jobs on the Mac, run by launchd (macOS's built-in scheduler, free, nothing to install).
 *
 * - grade: 2 AM, 5 AM and 8 AM, and at login. launchd runs a missed time as soon as the Mac wakes, so a Mac
 *   that slept through 2 AM grades when you open it. Each run grades everything still open from the last
 *   week, so the later runs catch late stats and the login run catches up after the Mac was off.
 * - scan: 9 AM each day. Builds the morning board (games, plays, Flow research). A Mac that slept through 9 AM
 *   scans as soon as it wakes. A scan after tip-off leaves started games' plays as they were.
 * - check: right after each scheduled scan, and again at 11 AM. Looks for anything that cost good plays (a scan
 *   that never ran, games without prices, hot props cut, steady winners missing) and shows a banner if it finds
 *   something. Read-only.
 * - power: 10 PM. If the Mac is on battery, a banner asks you to plug it in, so it can wake for the 9 AM scan
 *   (Dec 22 to 27 2026: the scan ran on time 1 of 6 mornings, every miss on battery). Run late, it stays quiet.
 * - close: every 10 minutes while the Mac is awake. It stops straight away unless a game starts within 40
 *   minutes, and pays Odds API credits only for your own prop picks, once per game.
 */
export const LABEL_PREFIX = "com.flow";
export const GRADE_HOURS = [2, 5, 8];
export const SCAN_HOURS = [9];
export const CHECK_HOURS = [11];
export const POWER_HOURS = [22];
export const CLOSE_EVERY_SEC = 600;

export interface JobSpec {
  label: string;
  args: string[];
  /** launchd StartCalendarInterval hours (at minute 0), or a fixed interval in seconds */
  hours?: number[];
  everySec?: number;
  runAtLoad: boolean;
  log: string;
}

export interface Paths {
  node: string;
  repo: string;
  logDir: string;
  agentsDir: string;
}

export function defaultPaths(): Paths {
  return {
    node: process.execPath,
    repo: REPO_ROOT,
    logDir: resolve(REPO_ROOT, "data/logs"),
    agentsDir: join(homedir(), "Library/LaunchAgents"),
  };
}

export function jobSpecs(p: Paths): JobSpec[] {
  const cli = ["--import", "tsx", join(p.repo, "apps/worker/src/cli.ts")];
  return [
    {
      label: `${LABEL_PREFIX}.grade`,
      args: [p.node, ...cli, "grade", "--scheduled"],
      hours: GRADE_HOURS,
      runAtLoad: true,
      log: join(p.logDir, "grade.log"),
    },
    {
      label: `${LABEL_PREFIX}.scan`,
      args: [p.node, ...cli, "scan", "--scheduled"],
      hours: SCAN_HOURS,
      runAtLoad: false,
      log: join(p.logDir, "scan.log"),
    },
    {
      label: `${LABEL_PREFIX}.check`,
      args: [p.node, ...cli, "daily-check", "--scheduled"],
      hours: CHECK_HOURS,
      runAtLoad: false,
      log: join(p.logDir, "check.log"),
    },
    {
      label: `${LABEL_PREFIX}.power`,
      args: [p.node, ...cli, "power-check", "--scheduled"],
      hours: POWER_HOURS,
      runAtLoad: false,
      log: join(p.logDir, "power.log"),
    },
    {
      label: `${LABEL_PREFIX}.close`,
      args: [p.node, ...cli, "close", "--scheduled"],
      everySec: CLOSE_EVERY_SEC,
      runAtLoad: false,
      log: join(p.logDir, "close.log"),
    },
  ];
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The launchd property list for one job. */
export function plist(j: JobSpec, p: Paths): string {
  const lines = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">`,
    `<plist version="1.0">`,
    `<dict>`,
    `  <key>Label</key><string>${esc(j.label)}</string>`,
    `  <key>ProgramArguments</key>`,
    `  <array>`,
    ...j.args.map((a) => `    <string>${esc(a)}</string>`),
    `  </array>`,
    `  <key>WorkingDirectory</key><string>${esc(p.repo)}</string>`,
    `  <key>EnvironmentVariables</key>`,
    `  <dict>`,
    // launchd starts jobs with a bare PATH; keep node's folder (and ~/.local/bin, where the claude CLI used for
    // research lives) on it for anything Flow spawns
    `    <key>PATH</key><string>${esc(`${resolve(p.node, "..")}:${join(homedir(), ".local/bin")}:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin`)}</string>`,
    `  </dict>`,
  ];
  if (j.hours) {
    lines.push(`  <key>StartCalendarInterval</key>`, `  <array>`);
    for (const h of j.hours)
      lines.push(
        `    <dict><key>Hour</key><integer>${h}</integer><key>Minute</key><integer>0</integer></dict>`,
      );
    lines.push(`  </array>`);
  }
  if (j.everySec) lines.push(`  <key>StartInterval</key><integer>${j.everySec}</integer>`);
  lines.push(
    `  <key>RunAtLoad</key><${j.runAtLoad}/>`,
    // background priority: never slows down what you're doing
    `  <key>ProcessType</key><string>Background</string>`,
    `  <key>LowPriorityIO</key><true/>`,
    `  <key>StandardOutPath</key><string>${esc(j.log)}</string>`,
    `  <key>StandardErrorPath</key><string>${esc(j.log)}</string>`,
    `</dict>`,
    `</plist>`,
    ``,
  );
  return lines.join("\n");
}

const domain = () => `gui/${userInfo().uid}`;
const launchctl = (...args: string[]) => spawnSync("launchctl", args, { encoding: "utf8" });

function requireMac() {
  if (process.platform !== "darwin")
    throw new Error("Background jobs use macOS launchd; run this on the Mac.");
}

export function install(p = defaultPaths()): string[] {
  requireMac();
  if (!existsSync(join(p.repo, "node_modules/tsx")))
    throw new Error("Dependencies are missing. Run pnpm install first.");
  mkdirSync(p.logDir, { recursive: true });
  mkdirSync(p.agentsDir, { recursive: true });
  const out: string[] = [];
  for (const j of jobSpecs(p)) {
    const file = join(p.agentsDir, `${j.label}.plist`);
    launchctl("bootout", `${domain()}/${j.label}`); // fine if it wasn't loaded
    writeFileSync(file, plist(j, p));
    const r = launchctl("bootstrap", domain(), file);
    if (r.status !== 0) throw new Error(`launchd refused ${j.label}: ${(r.stderr || r.stdout).trim()}`);
    out.push(`${j.label}: installed (${file})`);
  }
  return out;
}

export function remove(p = defaultPaths()): string[] {
  requireMac();
  return jobSpecs(p).map((j) => {
    launchctl("bootout", `${domain()}/${j.label}`);
    const file = join(p.agentsDir, `${j.label}.plist`);
    if (existsSync(file)) rmSync(file);
    return `${j.label}: removed`;
  });
}

export interface JobState {
  label: string;
  installed: boolean;
  loaded: boolean;
  /** the plist points at a node binary that no longer exists (node was upgraded); reinstall to fix */
  staleNode: boolean;
  lastExit: string | null;
}

export function status(p = defaultPaths()): JobState[] {
  return jobSpecs(p).map((j) => {
    const file = join(p.agentsDir, `${j.label}.plist`);
    const installed = existsSync(file);
    const node = installed
      ? /<array>\s*<string>([^<]+)<\/string>/.exec(readFileSync(file, "utf8"))?.[1]
      : null;
    const r = process.platform === "darwin" ? launchctl("print", `${domain()}/${j.label}`) : null;
    const exit = r?.stdout.match(/last exit code = (.+)/)?.[1]?.trim() ?? null;
    return {
      label: j.label,
      installed,
      loaded: r?.status === 0,
      staleNode: !!node && !existsSync(node),
      lastExit: exit,
    };
  });
}

/** Keep log files small: when one passes maxBytes, keep only its last keepBytes. */
export function trimLog(file: string, maxBytes = 1_000_000, keepBytes = 200_000) {
  try {
    if (!existsSync(file) || statSync(file).size <= maxBytes) return;
    const buf = readFileSync(file);
    const tail = buf.subarray(buf.length - keepBytes);
    const nl = tail.indexOf(10);
    writeFileSync(file, tail.subarray(nl + 1));
  } catch {
    /* a log we can't trim isn't worth failing a run over */
  }
}

/** A banner in Notification Center. Best effort, Mac only. */
export function notify(title: string, body: string) {
  if (process.platform !== "darwin") return;
  const q = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  spawnSync("osascript", ["-e", `display notification ${q(body)} with title ${q(title)}`]);
}

/** Is the Mac running on battery? Reads `pmset -g batt`. false off a Mac or when it can't tell. */
export function onBattery(pmsetOutput?: string): boolean {
  const out =
    pmsetOutput ??
    (process.platform === "darwin"
      ? (spawnSync("pmset", ["-g", "batt"], { encoding: "utf8" }).stdout ?? "")
      : "");
  return /drawing from 'Battery Power'/.test(out);
}

/**
 * The 10 PM reminder: on battery between 8 PM and midnight, ask for the charger. launchd runs a missed time when
 * the Mac wakes, so a run at 9 AM the next day says nothing.
 */
export function powerReminder(battery: boolean, localHour: number): string | null {
  if (!battery || localHour < 20) return null;
  return "Your Mac is on battery. Plug it in and leave the lid open so tomorrow's 9 AM board builds on time.";
}
