import type { Climb, ClimbEntry } from "@flow/core";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { useState } from "react";
import { useClimb, useMeta } from "../../hooks/queries";
import { fmtCents } from "../../lib/format";
import { IconButton, LargeTitle } from "../../mobile/phone-ui";
import { PageHead } from "../PageHead";
import { BetLog, type BetEntry } from "./BetLog";
import { BalanceDialog, BetDialog } from "./dialogs";
import { MoneyChart } from "./MoneyChart";
import { Mountain } from "./Mountain";
import { nowText } from "./words";

type Toast = (text: string, undo?: () => void) => void;
type Actions = ReturnType<typeof useClimb>;

/** The climb to $1M: where you are, the one thing to do now, and every parlay behind it. */
export function ClimbPage({ phone, toast }: { phone?: boolean; toast: Toast }) {
  const climb = useClimb();
  const { data: meta } = useMeta();
  if (climb.data && meta)
    return (
      <Loaded
        c={climb.data}
        actions={climb}
        today={meta.today}
        book={meta.preferredBook}
        phone={phone}
        toast={toast}
      />
    );
  return (
    <div className="empty" role={climb.error ? "alert" : "status"}>
      {climb.error ? (
        <>
          <b>Couldn't load your climb.</b>
          {climb.error.message}{" "}
          <button type="button" className="linkbtn" onClick={() => void climb.refetch()}>
            Try again
          </button>
        </>
      ) : (
        "Loading your climb…"
      )}
    </div>
  );
}

function Loaded({
  c,
  actions,
  today,
  book,
  phone,
  toast,
}: {
  c: Climb;
  actions: Actions;
  today: string;
  book: string;
  phone?: boolean;
  toast: Toast;
}) {
  const [dialog, setDialog] = useState<{ bet?: BetEntry } | "balance" | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const now = nowText(c);
  const close = () => setDialog(null);
  const failed = (e: Error) => toast(e.message);
  const removeNewest = (after: Climb) => () =>
    void actions.remove(Math.max(...after.entries.map((e) => e.id))).catch(failed);

  const move = (to: "up" | "down") =>
    actions.move(to).then((after) => {
      setPicked(null);
      toast(
        to === "up" ? `Level ${after.level}. Nice.` : `Back on level ${after.level}.`,
        removeNewest(after),
      );
    }, failed);
  const settle = (bet: BetEntry, result: "won" | "lost") =>
    actions
      .settle(bet.id, result)
      .then(
        () =>
          toast(
            result === "won" ? "Marked as hit." : "Marked as missed.",
            () => void actions.settle(bet.id, "open").catch(failed),
          ),
        failed,
      );
  const undo = (e: ClimbEntry) => actions.remove(e.id).then(() => toast("Undone."), failed);

  const add = () => setDialog({});
  const sub = (
    <>
      One parlay a day, 13 levels. <b>{(c.progress * 100).toFixed(1)}% climbed.</b>
    </>
  );
  const profit = `${c.profit > 0 ? "+" : ""}${fmtCents(c.profit)}`;
  const tiles = [
    { label: "Balance", value: fmtCents(c.balance) },
    {
      label: "Profit",
      value: profit,
      tone: c.profit > 0 ? ("pos" as const) : c.profit < 0 ? ("neg" as const) : undefined,
    },
    { label: "Parlays hit", value: `${c.hits} of ${c.settled}` },
    { label: "Taken out", value: fmtCents(c.cashedOut) },
  ];

  return (
    <div className="cl">
      {phone ? (
        <>
          <LargeTitle
            title="Climb to $1M"
            sub={sub}
            actions={<IconButton I={Plus} label="Add a parlay" onClick={add} />}
          />
          <dl className="cl-stats">
            {tiles.map((t) => (
              <div key={t.label}>
                <dt>{t.label}</dt>
                <dd className={t.tone}>{t.value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <PageHead title="Climb to $1M" label="Your climb so far" sub={sub} tiles={tiles} />
      )}

      <section className="cl-hero" aria-label="Where you are">
        <div className="cl-now" aria-live="polite">
          <p className="cl-lvl">
            Level {c.level} of {c.levels.length}
          </p>
          <h2 className={now.tone}>{now.title}</h2>
          <p>{now.text}</p>
          {now.move && (
            <button className="tb primary" disabled={actions.saving} onClick={() => void move(now.move!.to)}>
              {now.move.to === "up" ? <ArrowUp className="ico" /> : <ArrowDown className="ico" />}
              {now.move.label}
            </button>
          )}
        </div>
        <Mountain
          climb={c}
          selected={picked ?? c.level}
          onSelect={(n) => setPicked(n === picked || n === c.level ? null : n)}
        />
      </section>
      <LevelBar c={c} n={picked ?? c.level} />

      <div className="cl-cols">
        <section>
          <div className="cl-h">
            <h2>Your money</h2>
            {c.cashedOut > 0 && <span>Balance plus {fmtCents(c.cashedOut)} taken out</span>}
          </div>
          <MoneyChart climb={c} />
          <button type="button" className="linkbtn cl-fix" onClick={() => setDialog("balance")}>
            Balance looks wrong?
          </button>
        </section>
        <section>
          <div className="cl-h">
            <h2>Every parlay</h2>
            {!phone && (
              <button className="tb primary" onClick={add}>
                <Plus className="ico" />
                Add a parlay
              </button>
            )}
          </div>
          <BetLog
            entries={c.entries}
            busy={actions.saving}
            onEdit={(bet) => setDialog({ bet })}
            onSettle={(bet, r) => void settle(bet, r)}
            onUndo={(e) => void undo(e)}
          />
        </section>
      </div>
      <WaysUp />

      {dialog === "balance" ? (
        <BalanceDialog
          book={book}
          riding={c.riding}
          onClose={close}
          onSave={(cents) =>
            actions.setBalance(cents).then(() => {
              close();
              toast("Balance updated.");
            })
          }
        />
      ) : (
        dialog && (
          <BetDialog
            bet={dialog.bet}
            stake={c.levels[c.level - 1]!.bet}
            today={today}
            onClose={close}
            onSave={(b) =>
              actions.saveBet(b, dialog.bet?.id).then(() => {
                close();
                toast(dialog.bet ? "Saved." : "Parlay added.");
              })
            }
            onDelete={() => {
              const { id: _, type: __, ...bet } = dialog.bet!;
              return actions.remove(dialog.bet!.id).then(() => {
                close();
                toast("Removed.", () => void actions.saveBet(bet).catch(failed));
              });
            }}
          />
        )
      )}
    </div>
  );
}

/** One level in a line: its bet size, how far through it, and what happens at each end. */
function LevelBar({ c, n }: { c: Climb; n: number }) {
  const l = c.levels[n - 1]!;
  const done = n < c.level ? 1 : n === c.level ? c.levelProgress : 0;
  const summit = n === c.levels.length;
  const left =
    n < c.level
      ? "Done"
      : n > c.level
        ? "Not there yet"
        : c.riding
          ? `${fmtCents(c.riding)} riding on open bets`
          : c.dropAt != null
            ? `${fmtCents(c.dropAt)} or less: back to ${fmtCents(c.levels[n - 2]!.bet)} bets`
            : `Under ${fmtCents(l.bet)}: stop, no top-up`;
  return (
    <section className="cl-bar" aria-label={`Level ${n}`}>
      <div className="cl-row">
        <b>
          Level {n}: {fmtCents(l.bet)} a parlay
        </b>
        <b>{fmtCents(l.reach)}</b>
      </div>
      <span
        className="cl-meter"
        role="progressbar"
        aria-label={`Level ${n}`}
        aria-valuenow={Math.round(done * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <i style={{ width: `${done * 100}%` }} />
      </span>
      <div className="cl-row dim">
        <span>{left}</span>
        <span>{summit ? "The summit" : `Then take out ${fmtCents(l.cashOut)}`}</span>
      </div>
    </section>
  );
}

/** The three ways up, side by side. How the odds were worked out is in docs/climb.md. */
const WAYS = [
  {
    name: "13 levels",
    tag: "Your climb",
    time: "About 6 years",
    how: "Bets grow slowly and money comes out at every level.",
    odds: "1 in 21 if 27% of parlays hit. 1 in 10 million with no edge.",
  },
  {
    name: "Perfect run",
    time: "About 3½ months",
    how: "The same levels, and every single parlay hits.",
    odds: "Basically zero.",
  },
  {
    name: "All in",
    time: "8 days",
    how: "Bet everything every day. One miss and it's $0.",
    odds: "1 in 168,000.",
  },
];

function WaysUp() {
  return (
    <section className="cl-ways">
      <h2>Three ways up</h2>
      <div className="cl-table" role="table" aria-label="Three ways to climb to $1M">
        <div role="row" className="head">
          {["Way", "Time", "How", "Odds of $1M"].map((h) => (
            <span key={h} role="columnheader">
              {h}
            </span>
          ))}
        </div>
        {WAYS.map((w) => (
          <div role="row" key={w.name} className={w.tag ? "on" : ""}>
            <span role="cell">
              <b>{w.name}</b>
              {w.tag && <small>{w.tag}</small>}
            </span>
            <b role="cell">{w.time}</b>
            <span role="cell">{w.how}</span>
            <span role="cell">{w.odds}</span>
          </div>
        ))}
      </div>
      <p>Worked out for a $10 start and parlays that pay 4.5 times the bet. Only bet money you can lose.</p>
    </section>
  );
}
