/** The five phone tabs. They match the desktop pages, so the remembered page is the same on both. */
export type Tab = "board" | "starred" | "record" | "research" | "scorecard";

export const TABS: { id: Tab; name: string }[] = [
  { id: "board", name: "Board" },
  { id: "starred", name: "Starred" },
  { id: "record", name: "My record" },
  { id: "research", name: "Research" },
  { id: "scorecard", name: "Scorecard" },
];

/** The saved page name (shared with the desktop's "flow-view"), or Board when it's anything else. */
export const tabOf = (v: unknown): Tab =>
  v === "starred" || v === "record" || v === "research" || v === "scorecard" ? v : "board";
