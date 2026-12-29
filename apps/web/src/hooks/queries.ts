import type { Board, Climb, ClimbBet, ClimbResult, PlaySummary, StarStage } from "@flow/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  type PlayStatePatch,
  type RecordParams,
  type ScorecardParams,
  type StarSnapshot,
} from "../api/client";

export const useMeta = () => useQuery({ queryKey: ["meta"], queryFn: api.meta, staleTime: 60_000 });

export const useBoard = (date: string | undefined) =>
  useQuery({
    queryKey: ["board", date],
    queryFn: () => api.board(date!),
    enabled: !!date,
    refetchInterval: 120_000,
  });

export const usePlay = (id: string | null) =>
  useQuery({ queryKey: ["play", id], queryFn: () => api.play(id!), enabled: !!id });

export const useDates = (from: string, to: string, enabled: boolean) =>
  useQuery({ queryKey: ["dates", from, to], queryFn: () => api.dates(from, to), enabled });

export function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["board"] });
    qc.invalidateQueries({ queryKey: ["play"] });
    qc.invalidateQueries({ queryKey: ["dates"] });
    qc.invalidateQueries({ queryKey: ["record"] });
  };
}

/** What a patch does to a play, mirrored from the server so stars and moves show instantly. */
export function applyStatePatch(
  p: PlaySummary,
  patch: PlayStatePatch,
  at = new Date().toISOString(),
): PlaySummary {
  const next = { ...p };
  const active = p.saved && p.star?.stage !== "cut";
  if (patch.dismissed != null) next.dismissed = patch.dismissed;
  if (patch.saved === false) Object.assign(next, { saved: false, star: null });
  if (patch.saved === true && !active)
    Object.assign(next, { saved: true, star: { stage: "review", reason: null, at } });
  if (patch.stage && patch.stage !== next.star?.stage)
    Object.assign(next, { star: { stage: patch.stage, reason: null, at } });
  if (patch.cutReason !== undefined && next.star?.stage === "cut")
    next.star = { ...next.star, reason: patch.cutReason };
  // scratched plays leave the star (and the badge) but stay on the Starred page
  if (next.star) next.saved = next.star.stage !== "cut";
  return next;
}

/** Star, dismiss or move a play. The board updates right away; the server confirms in the background. */
export function usePlayState() {
  const qc = useQueryClient();
  const inv = useInvalidate();
  return useMutation({
    mutationFn: (v: { id: string; patch: PlayStatePatch }) => api.setState(v.id, v.patch),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ["board"] });
      const before = qc.getQueriesData<Board>({ queryKey: ["board"] });
      qc.setQueriesData<Board>({ queryKey: ["board"] }, (b) =>
        b ? { ...b, plays: b.plays.map((p) => (p.id === v.id ? applyStatePatch(p, v.patch) : p)) } : b,
      );
      return { before };
    },
    onError: (_e, _v, ctx) => ctx?.before.forEach(([k, d]) => qc.setQueryData(k, d)),
    onSettled: inv,
  });
}

/** Scratch the rest, or clear the whole Starred page for a day. Resolves with what changed, for Undo. */
export function useClearStarred() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: (v: { date: string; scope: "rest" | "all" }) => api.clearStarred(v.date, v.scope),
    onSettled: inv,
  });
}

/** Keep or scratch every ticked play. Moves them on screen right away; resolves with what changed, for Undo. */
export function useMoveStarred() {
  const qc = useQueryClient();
  const inv = useInvalidate();
  return useMutation({
    mutationFn: (v: { ids: string[]; stage: StarStage }) => api.moveStarred(v.ids, v.stage),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ["board"] });
      const before = qc.getQueriesData<Board>({ queryKey: ["board"] });
      const t = Date.now();
      qc.setQueriesData<Board>({ queryKey: ["board"] }, (b) =>
        b
          ? {
              ...b,
              plays: b.plays.map((p) => {
                const i = v.ids.indexOf(p.id);
                return i < 0 ? p : applyStatePatch(p, { stage: v.stage }, new Date(t + i).toISOString());
              }),
            }
          : b,
      );
      return { before };
    },
    onError: (_e, _v, ctx) => ctx?.before.forEach(([k, d]) => qc.setQueryData(k, d)),
    onSettled: inv,
  });
}

export function useRestoreStarred() {
  const inv = useInvalidate();
  return useMutation({ mutationFn: (prev: StarSnapshot[]) => api.restoreStarred(prev), onSettled: inv });
}

/** Save the day's final list to My Record. */
export function useLogFinalList() {
  const inv = useInvalidate();
  return useMutation({ mutationFn: (date: string) => api.logFinalList(date), onSuccess: inv });
}

export function useSetPrice() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: (v: { id: string; odds: string | null; line?: number | null }) =>
      v.odds == null ? api.clearPrice(v.id) : api.setPrice(v.id, v.odds, v.line),
    onSuccess: inv,
  });
}

export const useRecord = (p: RecordParams) =>
  useQuery({ queryKey: ["record", p], queryFn: () => api.record(p), refetchInterval: 300_000 });

/** Log the bet you placed on a board play, or remove it. */
export function useTogglePick() {
  const inv = useInvalidate();
  return useMutation({
    mutationFn: async (v: { playId: string; pickId: string | null }): Promise<void> => {
      if (v.pickId) await api.deletePick(v.pickId);
      else await api.pickPlay(v.playId);
    },
    onSuccess: inv,
  });
}

export const useScorecard = (p: ScorecardParams) =>
  useQuery({
    queryKey: ["record", "scorecard", p],
    queryFn: () => api.scorecard(p),
    refetchInterval: 300_000,
  });

/** The Research page: every claim, plus saving and undoing notes and claims. Resolves once the list is fresh. */
export function useClaims() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["claims"], queryFn: api.research });
  const fresh = () => qc.invalidateQueries({ queryKey: ["claims"] });
  const addNote = useMutation({
    mutationFn: (v: { id: string; text: string }) => api.addNote(v.id, v.text),
    onSuccess: fresh,
  });
  const removeNote = useMutation({ mutationFn: api.removeNote, onSuccess: fresh });
  const addClaim = useMutation({ mutationFn: api.addClaim, onSuccess: fresh });
  const removeClaim = useMutation({ mutationFn: api.removeClaim, onSuccess: fresh });
  return {
    ...query,
    addNote: addNote.mutateAsync,
    removeNote: removeNote.mutateAsync,
    addClaim: addClaim.mutateAsync,
    removeClaim: removeClaim.mutateAsync,
  };
}

/** The climb. Every change answers with the climb worked out again, so the page updates in one step. */
export function useClimb() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["climb"], queryFn: api.climb });
  const change = useMutation({
    mutationFn: (run: () => Promise<Climb>) => run(),
    onSuccess: (climb) => qc.setQueryData(["climb"], climb),
    onError: () => qc.invalidateQueries({ queryKey: ["climb"] }),
  });
  const run = (f: () => Promise<Climb>) => change.mutateAsync(f);
  return {
    ...query,
    saving: change.isPending,
    saveBet: (bet: ClimbBet, id?: number) =>
      run(() => (id == null ? api.addClimbBet(bet) : api.updateClimbBet(id, bet))),
    settle: (id: number, result: ClimbResult) => run(() => api.settleClimbBet(id, result)),
    move: (to: "up" | "down") => run(() => api.moveClimb(to)),
    setBalance: (balance: number) => run(() => api.setClimbBalance(balance)),
    remove: (id: number) => run(() => api.removeClimbEntry(id)),
  };
}
