import type { Meta, OddsFormat } from "@flow/core";
import { useState } from "react";
import { api } from "../api/client";

export type Theme = "dark" | "light";
const systemTheme = (): Theme => (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");

/** Dark or light. index.html applies a saved choice before the first paint; this keeps it in sync. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(
    () => (document.documentElement.dataset.theme as Theme) || systemTheme(),
  );
  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("flow-theme", next); // plain string: index.html reads it before React loads
    } catch {
      /* private mode: it just won't be remembered */
    }
    setTheme(next);
  };
  return { theme, toggle };
}

/** American or decimal odds. Saved on the server so the desktop and the phone agree. */
export function useOddsFormat(meta: Meta | undefined) {
  const [override, setOverride] = useState<OddsFormat | null>(null);
  const fmt: OddsFormat = override ?? (meta?.settings.oddsFormat === "decimal" ? "decimal" : "american");
  const set = (x: OddsFormat) => {
    setOverride(x);
    api.saveSettings({ oddsFormat: x }).catch(() => {});
  };
  return [fmt, set] as const;
}
