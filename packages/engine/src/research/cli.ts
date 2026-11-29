import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ResearchResult,
  buildPrompt,
  extractJson,
  type ResearchFacts,
  type ResearchProvider,
} from "./types.js";

/**
 * Research runs through a command-line agent installed on this computer, signed in with your own plan:
 *  - Claude Code (`claude`), included with Claude Pro
 *  - Codex CLI (`codex`), included with ChatGPT Plus
 * No API keys, no per-call billing.
 */
function run(
  cmd: string,
  args: string[],
  opts: { timeoutMs: number; signal?: AbortSignal },
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], signal: opts.signal });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), opts.timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(
        (e as NodeJS.ErrnoException).code === "ENOENT"
          ? new Error(`"${cmd}" is not installed or not on your PATH`)
          : e,
      );
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(explainFailure(cmd, code, out, err)));
    });
  });
}

/**
 * A plain reason for a failed research run. Claude Code with --output-format json puts its error in the
 * `result` field on stdout and leaves stderr empty, so stderr alone said nothing useful.
 */
export function explainFailure(cmd: string, code: number | null, stdout: string, stderr: string): string {
  let detail = stderr.trim();
  try {
    const env = JSON.parse(stdout) as { result?: unknown };
    if (typeof env.result === "string" && env.result.trim()) detail = env.result.trim();
  } catch {
    if (!detail) detail = stdout.trim();
  }
  const name = cmd === "claude" ? "Claude Code" : "Codex";
  if (/authenticat|oauth|log ?in|not logged|unauthori[sz]ed|\b401\b/i.test(detail))
    return `${name} is signed out. Open Terminal, run ${cmd}, then sign in (${cmd === "claude" ? "/login" : "codex login"})`;
  if (/usage limit|rate limit|limit reached|quota/i.test(detail))
    return `${name} hit your plan's usage limit. Research works again once it resets`;
  if (code === null) return `${name} took too long and was stopped`;
  return `${name} failed (exit ${code})${detail ? `: ${detail.slice(0, 300)}` : ""}`;
}

export class ClaudeCodeProvider implements ResearchProvider {
  name = "Claude Code";
  constructor(private timeoutMs = 240_000) {}

  async research(facts: ResearchFacts, signal?: AbortSignal) {
    const out = await run(
      "claude",
      ["-p", buildPrompt(facts), "--output-format", "json", "--allowedTools", "WebSearch,WebFetch"],
      { timeoutMs: this.timeoutMs, signal },
    );
    const envelope = JSON.parse(out) as { result?: string; is_error?: boolean };
    if (envelope.is_error || typeof envelope.result !== "string")
      throw new Error(explainFailure("claude", 1, out, ""));
    return ResearchResult.parse(extractJson(envelope.result));
  }
}

export class CodexProvider implements ResearchProvider {
  name = "Codex";
  constructor(private timeoutMs = 240_000) {}

  async research(facts: ResearchFacts, signal?: AbortSignal) {
    const dir = await mkdtemp(join(tmpdir(), "flow-codex-"));
    const file = join(dir, "last.txt");
    try {
      await run(
        "codex",
        [
          "exec",
          "--skip-git-repo-check",
          "--sandbox",
          "read-only",
          "--output-last-message",
          file,
          buildPrompt(facts),
        ],
        { timeoutMs: this.timeoutMs, signal },
      );
      return ResearchResult.parse(extractJson(await readFile(file, "utf8")));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

/** Quick sign-in check for `pnpm health`: one tiny prompt, no tools. */
export async function checkClaudeSignIn(timeoutMs = 60_000): Promise<string> {
  const out = await run("claude", ["-p", "Reply with the word ok", "--output-format", "json"], { timeoutMs });
  const env = JSON.parse(out) as { is_error?: boolean };
  if (env.is_error) throw new Error(explainFailure("claude", 1, out, ""));
  return "signed in";
}

export function makeProvider(name: "claude" | "codex" | "off"): ResearchProvider | null {
  if (name === "claude") return new ClaudeCodeProvider();
  if (name === "codex") return new CodexProvider();
  return null;
}
