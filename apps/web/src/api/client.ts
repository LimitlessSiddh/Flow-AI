import type {
  Board,
  Climb,
  ClimbBet,
  ClimbResult,
  DaySummary,
  Meta,
  Outcome,
  PickInput,
  PlayDetail,
  RecordReport,
  RecordView,
  Research,
  ScorecardReport,
  ScanStatus,
  StarStage,
} from "@flow/core";

export interface RecordParams {
  view: RecordView;
  from: string | null;
  league: string | null;
}
const recordQs = (p: RecordParams) =>
  new URLSearchParams({
    view: p.view,
    ...(p.from ? { from: p.from } : {}),
    ...(p.league ? { league: p.league } : {}),
  }).toString();

export interface ScorecardParams extends RecordParams {
  version: string | null;
}

export interface PickPatch {
  odds?: string | null;
  line?: number | null;
  outcome?: Outcome | null;
  note?: string | null;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** 502/503/504 come from the dev proxy while the API reloads (a few seconds after an update). */
const RELOADING = new Set([502, 503, 504]);
/** Waits between tries, ~6s in all: long enough for the API to come back after a reload. */
export const RETRY_WAITS_MS = [400, 800, 1200, 1600, 2000];

export async function req<T>(path: string, init?: RequestInit, waits = RETRY_WAITS_MS): Promise<T> {
  const opts = {
    ...init,
    headers: init?.body ? { "content-type": "application/json", ...init.headers } : init?.headers,
  };
  let res: Response | null;
  for (let i = 0; ; i++) {
    // POSTs retry too: a 502 or refused connection means the request never reached the API, and the
    // Starred writes are idempotent (saving the list again skips plays already in My record).
    res = await fetch(path, opts).catch(() => null);
    if ((res && !RELOADING.has(res.status)) || i >= waits.length) break;
    await new Promise((r) => setTimeout(r, waits[i]));
  }
  if (!res) throw new ApiError("Can't reach Flow's backend. Is it running?", 0);
  const body = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new ApiError(
      (body as { error?: string }).error ??
        (RELOADING.has(res.status)
          ? "Flow's backend is restarting. Try again in a moment."
          : `Request failed (${res.status})`),
      res.status,
    );
  return body as T;
}

const json = (b: unknown) => JSON.stringify(b);

/** Where a play sat on the Starred page before a bulk change, for Undo. */
export interface StarSnapshot {
  id: string;
  stage: StarStage;
  reason: string | null;
  at: string | null;
}

/** Star, unstar, dismiss, or move a starred play between review, the final list and scratched. */
export type PlayStatePatch = Partial<{
  saved: boolean;
  dismissed: boolean;
  stage: StarStage;
  cutReason: string | null;
}>;

export const api = {
  meta: () => req<Meta>("/api/meta"),
  board: (date: string) => req<Board>(`/api/board?date=${date}`),
  dates: (from: string, to: string) => req<DaySummary[]>(`/api/dates?from=${from}&to=${to}`),
  play: (id: string) => req<PlayDetail>(`/api/plays/${encodeURIComponent(id)}`),
  setState: (id: string, patch: PlayStatePatch) =>
    req<{ ok: true }>(`/api/plays/${encodeURIComponent(id)}/state`, { method: "PATCH", body: json(patch) }),
  setPrice: (id: string, odds: string, line?: number | null) =>
    req<PlayDetail>(`/api/plays/${encodeURIComponent(id)}/price`, {
      method: "PUT",
      body: json({ odds, line }),
    }),
  clearPrice: (id: string) =>
    req<PlayDetail>(`/api/plays/${encodeURIComponent(id)}/price`, { method: "DELETE" }),
  addPlay: (b: {
    date: string;
    league: string;
    player: string;
    stat: string;
    side: string;
    line: number;
    odds: string;
  }) => req<PlayDetail>("/api/plays", { method: "POST", body: json(b) }),
  scan: (date: string) =>
    req<{ id: string | null; date: string }>("/api/scan", { method: "POST", body: json({ date }) }),
  scanStatus: (id: string) => req<ScanStatus>(`/api/scan/${id}`),
  settle: (date: string) =>
    req<{ settled: number; picks: number; history: number }>("/api/settle", {
      method: "POST",
      body: json({ date }),
    }),
  record: (p: RecordParams) => req<RecordReport>(`/api/record?${recordQs(p)}`),
  scorecard: (p: ScorecardParams) =>
    req<ScorecardReport>(
      `/api/scorecard?${recordQs(p)}${p.version ? `&version=${encodeURIComponent(p.version)}` : ""}`,
    ),
  recordCsvUrl: (p: RecordParams) => `/api/record.csv?${recordQs(p)}`,
  pickPlay: (playId: string) => req<{ id: string }>("/api/picks", { method: "POST", body: json({ playId }) }),
  logPick: (b: PickInput) => req<{ id: string }>("/api/picks", { method: "POST", body: json(b) }),
  updatePick: (id: string, patch: PickPatch) =>
    req<{ id: string }>(`/api/picks/${encodeURIComponent(id)}`, { method: "PATCH", body: json(patch) }),
  deletePick: (id: string) => req<{ ok: true }>(`/api/picks/${encodeURIComponent(id)}`, { method: "DELETE" }),
  logFinalList: (date: string) =>
    req<{ logged: number; already: number; picks: string[] }>("/api/starred/log", {
      method: "POST",
      body: json({ date }),
    }),
  moveStarred: (ids: string[], stage: StarStage) =>
    req<{ prev: StarSnapshot[] }>("/api/starred/move", { method: "POST", body: json({ ids, stage }) }),
  clearStarred: (date: string, scope: "rest" | "all") =>
    req<{ prev: StarSnapshot[] }>("/api/starred/clear", { method: "POST", body: json({ date, scope }) }),
  restoreStarred: (prev: StarSnapshot[]) =>
    req<{ ok: true }>("/api/starred/restore", { method: "POST", body: json({ prev }) }),
  saveSettings: (
    s: Partial<{ oddsFormat: "american" | "decimal"; theme: string; book: string; listGoal: number }>,
  ) => req<{ ok: true }>("/api/settings", { method: "PUT", body: json(s) }),
  research: () => req<Research[]>("/api/research"),
  addClaim: (b: { claim: string; sport: string }) =>
    req<{ id: string }>("/api/research", { method: "POST", body: json(b) }),
  removeClaim: (id: string) =>
    req<{ ok: true }>(`/api/research/${encodeURIComponent(id)}`, { method: "DELETE" }),
  addNote: (id: string, text: string) =>
    req<{ id: number }>(`/api/research/${encodeURIComponent(id)}/notes`, {
      method: "POST",
      body: json({ text }),
    }),
  removeNote: (noteId: number) => req<{ ok: true }>(`/api/research/notes/${noteId}`, { method: "DELETE" }),
  climb: () => req<Climb>("/api/climb"),
  addClimbBet: (b: ClimbBet) => req<Climb>("/api/climb/bets", { method: "POST", body: json(b) }),
  updateClimbBet: (id: number, b: ClimbBet) =>
    req<Climb>(`/api/climb/bets/${id}`, { method: "PUT", body: json(b) }),
  settleClimbBet: (id: number, result: ClimbResult) =>
    req<Climb>(`/api/climb/bets/${id}`, { method: "PATCH", body: json({ result }) }),
  moveClimb: (to: "up" | "down") => req<Climb>("/api/climb/moves", { method: "POST", body: json({ to }) }),
  setClimbBalance: (balance: number) =>
    req<Climb>("/api/climb/balance", { method: "PUT", body: json({ balance }) }),
  removeClimbEntry: (id: number) => req<Climb>(`/api/climb/log/${id}`, { method: "DELETE" }),
};
