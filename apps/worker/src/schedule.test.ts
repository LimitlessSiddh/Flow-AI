import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { jobSpecs, plist, trimLog, type Paths } from "./schedule.js";

const p: Paths = {
  node: "/opt/homebrew/bin/node",
  repo: "/Users/me/outputs/Flow AI & co",
  logDir: "/Users/me/outputs/Flow AI & co/data/logs",
  agentsDir: "/Users/me/Library/LaunchAgents",
};

describe("Mac background jobs", () => {
  it("grades at 2, 5 and 8 AM and at login, with absolute paths launchd can run", () => {
    const [grade, scan, check, close] = jobSpecs(p);
    const x = plist(grade!, p);
    expect(x).toContain("<key>Label</key><string>com.flow.grade</string>");
    expect(x).toContain("<string>/opt/homebrew/bin/node</string>");
    expect(x).toContain("<string>/Users/me/outputs/Flow AI &amp; co/apps/worker/src/cli.ts</string>");
    expect(x).toContain("<string>--scheduled</string>");
    for (const h of [2, 5, 8]) expect(x).toContain(`<key>Hour</key><integer>${h}</integer>`);
    expect(x).toContain("<key>RunAtLoad</key><true/>");
    expect(x).toContain("<key>WorkingDirectory</key><string>/Users/me/outputs/Flow AI &amp; co</string>");
    expect(x).toContain("data/logs/grade.log");
    expect(x).not.toMatch(/&(?!amp;|lt;|gt;|quot;)/);

    const sc = plist(scan!, p);
    expect(sc).toContain("<key>Label</key><string>com.flow.scan</string>");
    expect(sc).toContain("<string>scan</string>");
    expect(sc).toContain("<key>Hour</key><integer>9</integer>");
    expect(sc).toContain("<key>RunAtLoad</key><false/>");
    expect(sc).toContain("data/logs/scan.log");
    expect(sc).toMatch(/<key>PATH<\/key><string>[^<]*\/\.local\/bin:/);

    const ck = plist(check!, p);
    expect(ck).toContain("<key>Label</key><string>com.flow.check</string>");
    expect(ck).toContain("<string>daily-check</string>");
    expect(ck).toContain("<key>Hour</key><integer>11</integer>");

    const c = plist(close!, p);
    expect(c).toContain("<key>StartInterval</key><integer>600</integer>");
    expect(c).toContain("<key>RunAtLoad</key><false/>");
    expect(c).not.toContain("StartCalendarInterval");
  });

  it("keeps log files small, cutting at a line break", () => {
    const f = join(mkdtempSync(join(tmpdir(), "flow-")), "grade.log");
    writeFileSync(f, Array.from({ length: 200 }, (_, i) => `line ${i}`).join("\n") + "\n");
    trimLog(f, 500, 100);
    const kept = readFileSync(f, "utf8");
    expect(kept.length).toBeLessThanOrEqual(100);
    expect(kept.startsWith("line ")).toBe(true);
    expect(kept.endsWith("line 199\n")).toBe(true);
  });
});
