import { payoutMultiple, type ClimbBet, type ClimbResult } from "@flow/core";
import { Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { fmtCents, parseCents } from "../../lib/format";
import type { BetEntry } from "./BetLog";
import { parlayName } from "./words";

const typed = (cents: number) => (cents ? fmtCents(cents).replace(/[$,]/g, "") : "");

function Dialog({
  title,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="dlg cl-dlg" onClose={onClose} aria-label={title}>
      <form
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <div className="dlg-head">
          <h2>{title}</h2>
          <button type="button" className="tb icon" aria-label="Close" onClick={onClose}>
            <X className="ico" />
          </button>
        </div>
        {children}
      </form>
    </dialog>
  );
}

const RESULTS: { id: ClimbResult; label: string }[] = [
  { id: "open", label: "Still open" },
  { id: "won", label: "Hit" },
  { id: "lost", label: "Missed" },
];

/** Add a parlay, or fix one already saved. */
export function BetDialog({
  bet,
  stake,
  today,
  onClose,
  onSave,
  onDelete,
}: {
  /** the bet being edited; absent = a new one */
  bet?: BetEntry;
  /** this level's bet size, filled in for a new bet */
  stake: number;
  today: string;
  onClose: () => void;
  onSave: (b: ClimbBet) => Promise<unknown>;
  onDelete: () => Promise<unknown>;
}) {
  const [legs, setLegs] = useState(bet?.legs.join("\n") ?? "");
  const [cost, setCost] = useState(typed(bet?.stake ?? stake));
  const [pays, setPays] = useState(typed(bet?.pays ?? 0));
  const [date, setDate] = useState(bet?.date ?? today);
  const [result, setResult] = useState<ClimbResult>(bet?.result ?? "open");
  const [note, setNote] = useState(bet?.note ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const list = legs
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const multiple = payoutMultiple(parseCents(cost) ?? 0, parseCents(pays) ?? 0);
  const send = (run: () => Promise<unknown>) => {
    setError("");
    setSaving(true);
    run().catch((e: Error) => {
      setError(e.message);
      setSaving(false);
    });
  };
  const submit = () => {
    if (saving) return;
    const s = parseCents(cost);
    const p = pays.trim() ? parseCents(pays) : result === "lost" ? 0 : null;
    if (!list.length) return setError("Add at least one leg.");
    if (!s) return setError("Type how much you bet, like 10.");
    if (p == null) return setError("Type the total it pays, like 45.50.");
    if (result !== "lost" && p <= s) return setError("The total it pays has to be more than the bet.");
    if (!date) return setError("Pick the day.");
    send(() => onSave({ legs: list, stake: s, pays: p, date, result, note: note.trim() || null }));
  };

  return (
    <Dialog title={bet ? "Edit this parlay" : "Add a parlay"} onClose={onClose} onSubmit={submit}>
      <label className="fld">
        <span className="cl-count">
          What's in it? One leg per line
          {list.length > 0 && <b>{parlayName(list.length)}</b>}
        </span>
        <textarea
          rows={3}
          autoFocus={!bet}
          value={legs}
          onChange={(e) => setLegs(e.target.value)}
          placeholder={"Player under 0.5 points\nPlayer over 2.5 shots"}
        />
      </label>
      <div className="fld-row">
        <label className="fld">
          <span>Bet ($)</span>
          <input
            inputMode="decimal"
            autoComplete="off"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
          />
        </label>
        <label className="fld">
          <span className="cl-count">
            Pays in total ($)
            {multiple && <b>{multiple}x</b>}
          </span>
          <input
            inputMode="decimal"
            autoComplete="off"
            value={pays}
            onChange={(e) => setPays(e.target.value)}
          />
        </label>
      </div>
      <div className="fld-row">
        <label className="fld">
          <span>Day</span>
          <input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="fld">
          <span>Note</span>
          <input
            maxLength={280}
            placeholder="Optional"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      </div>
      <div className="tabs" role="group" aria-label="Result">
        {RESULTS.map((r) => (
          <button key={r.id} type="button" aria-pressed={result === r.id} onClick={() => setResult(r.id)}>
            {r.label}
          </button>
        ))}
      </div>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      <div className="dlg-foot">
        {bet && (
          <button type="button" className="tb danger" disabled={saving} onClick={() => send(onDelete)}>
            <Trash2 className="ico" />
            Remove
          </button>
        )}
        <span className="spacer" />
        <button type="button" className="tb" onClick={onClose}>
          Cancel
        </button>
        <button className="tb primary" disabled={saving}>
          {bet ? "Save" : "Add parlay"}
        </button>
      </div>
    </Dialog>
  );
}

/** Match the climb to what the sportsbook really shows. */
export function BalanceDialog({
  book,
  riding,
  onClose,
  onSave,
}: {
  book: string;
  /** staked on open bets, which the sportsbook has already taken off */
  riding: number;
  onClose: () => void;
  onSave: (cents: number) => Promise<unknown>;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = () => {
    const cents = parseCents(value);
    if (cents == null) return setError("Type an amount, like 96.50.");
    if (saving) return;
    setSaving(true);
    onSave(cents).catch((e: Error) => {
      setError(e.message);
      setSaving(false);
    });
  };
  return (
    <Dialog title="Fix the balance" onClose={onClose} onSubmit={submit}>
      <label className="fld">
        <span>What {book} shows right now ($)</span>
        <input
          autoFocus
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      {riding > 0 && <p className="exp">Flow adds back the {fmtCents(riding)} on your open bets.</p>}
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      <div className="dlg-foot">
        <button type="button" className="tb" onClick={onClose}>
          Cancel
        </button>
        <button className="tb primary" disabled={saving}>
          Save
        </button>
      </div>
    </Dialog>
  );
}
