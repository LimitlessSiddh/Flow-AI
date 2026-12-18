import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { useInvalidate } from "./queries";

export interface ScanProgress {
  id: string;
  steps: { text: string; level: string }[];
}

/** Rescan and grade for one day, shared by the desktop board and the phone. Progress is polled while it runs. */
export function useScan(date: string | undefined, toast: (msg: string) => void) {
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  const [scan, setScan] = useState<ScanProgress | null>(null);
  const runScan = async () => {
    if (!date || scan) return;
    try {
      const r = await api.scan(date);
      if (r.id) setScan({ id: r.id, steps: [] });
    } catch (e) {
      toast((e as Error).message);
    }
  };
  useEffect(() => {
    if (!scan) return;
    const t = window.setInterval(async () => {
      try {
        const s = await api.scanStatus(scan.id);
        setScan({ id: scan.id, steps: s.steps });
        if (s.status !== "running") {
          clearInterval(t);
          setScan(null);
          invalidate();
          toast(
            s.status === "done"
              ? `Scan finished. ${s.playCount ?? 0} plays on the board.`
              : "The scan failed. Check the server log.",
          );
        } else qc.invalidateQueries({ queryKey: ["board"] });
      } catch {
        /* keep polling */
      }
    }, 1200);
    return () => clearInterval(t);
  }, [scan?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [settling, setSettling] = useState(false);
  const settle = async () => {
    if (!date) return;
    setSettling(true);
    try {
      const r = await api.settle(date);
      invalidate();
      toast(
        r.settled || r.picks
          ? `Graded ${r.settled} plays${r.picks ? ` and ${r.picks} of your bets` : ""}.`
          : "No final games to grade yet.",
      );
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setSettling(false);
    }
  };
  return { scan, runScan, settle, settling };
}
