import type { Climb } from "@flow/core";
import { fmtCents } from "../../lib/format";

export interface Now {
  title: string;
  text: string;
  tone?: "pos" | "neg" | "watch";
  /** the level change to confirm, when there is one */
  move?: { to: "up" | "down"; label: string };
}

/** One saved bet, named by its size: "3-leg parlay" */
export const parlayName = (legs: number) => (legs === 1 ? "Single bet" : `${legs}-leg parlay`);

/** The one thing to know right now, in a few plain words. */
export function nowText(c: Climb): Now {
  const at = c.levels[c.level - 1]!;
  switch (c.state) {
    case "keep":
      return {
        title: `Keep betting ${fmtCents(at.bet)}`,
        text: `About ${c.hitsAway} ${c.hitsAway === 1 ? "hit" : "hits"} from ${
          c.level === c.levels.length ? "the summit" : `level ${c.level + 1}`
        }. Misses add more.`,
      };
    case "locked":
      return {
        title: `Keep betting ${fmtCents(at.bet)}`,
        text: `Level ${c.level + 1} opens after 100 parlays with at least 27% hitting. You're at ${c.hits} of ${c.settled}.`,
        tone: "watch",
      };
    case "up":
      return {
        title: `Take out ${fmtCents(at.cashOut)}`,
        text: `Level ${c.level} is done. The next bet size is ${fmtCents(c.levels[c.level]!.bet)}.`,
        tone: "pos",
        move: { to: "up", label: "Done, level up" },
      };
    case "down":
      return {
        title: `Drop to ${fmtCents(c.levels[c.level - 2]!.bet)}`,
        text: "Half of this level's money is gone. Go smaller and climb back.",
        tone: "neg",
        move: { to: "down", label: `Back to level ${c.level - 1}` },
      };
    case "stop":
      return {
        title: "Stop here",
        text: "The money for this climb is gone. Don't add more. Go back to paper bets.",
        tone: "neg",
      };
    case "summit":
      return { title: "You made it", text: "$1M, counting everything you took out.", tone: "pos" };
  }
}
