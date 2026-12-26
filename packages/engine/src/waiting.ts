import { existsSync, readdirSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";

/** Load every JSON file waiting in a folder. Loaded files are renamed .done, bad ones .bad, so each runs once. */
export function loadWaiting(dir: string, load: (raw: unknown) => string) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => n.endsWith(".json"))
    .sort()
    .map((name) => {
      const path = join(dir, name);
      try {
        const text = load(JSON.parse(readFileSync(path, "utf8")));
        renameSync(path, `${path}.done`);
        return { name, text };
      } catch (e) {
        renameSync(path, `${path}.bad`);
        return {
          name,
          text: `couldn't be read (${e instanceof Error ? e.message : String(e)})`,
          failed: true,
        };
      }
    });
}
