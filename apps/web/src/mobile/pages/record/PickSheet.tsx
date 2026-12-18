import type { Meta, Outcome, PickView } from "@flow/core";
import { Trash2 } from "lucide-react";
import { KINDS, RESULTS, usePickForm } from "../../../components/record/PickDialog";
import { fmtDay } from "../../../lib/format";
import { Ico, Segmented, Sheet } from "../../phone-ui";

const KIND_SHORT: Record<string, string> = {
  prop: "Prop",
  moneyline: "Money",
  spread: "Spread",
  total: "Total",
};

/** Log a bet, or fix one already logged, as a full-height sheet. Same form and saves as the desktop dialog. */
export function PickSheet({
  open,
  meta,
  pick,
  onClose,
  onDone,
}: {
  open: boolean;
  meta: Meta;
  pick?: PickView;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={pick ? "Edit this bet" : "Log a bet"} tall={!pick}>
      {/* keyed by the parent per opening, so each bet starts with its own values */}
      <Form meta={meta} pick={pick} onDone={onDone} />
    </Sheet>
  );
}

function Form({ meta, pick, onDone }: { meta: Meta; pick?: PickView; onDone: (msg: string) => void }) {
  const f = usePickForm(meta, pick, onDone);
  const err = f.save.error ?? f.remove.error;
  const canSave = !f.save.isPending && (!!pick || f.subject.length >= 2) && f.lineOk;
  return (
    <form
      className="m-pf"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) f.save.mutate();
      }}
    >
      {pick ? (
        <div className="m-pf-what">
          <b>
            {pick.kind === "prop" ? `${pick.subject} · ` : ""}
            {pick.market}
          </b>
          <span>
            {pick.league} · {fmtDay(pick.date)}
          </span>
        </div>
      ) : (
        <>
          <p className="m-note">
            Placed a bet Flow didn't list, or one from an earlier day? Type it in. Flow finds the game and
            grades it.
          </p>
          <Segmented
            label="League"
            options={meta.leagues.map((l) => ({ id: l, name: l }))}
            value={f.league}
            onChange={f.pickLeague}
          />
          <div className="m-rgap" />
          <Segmented
            label="Bet type"
            options={KINDS.map((x) => ({ id: x.key, name: KIND_SHORT[x.key] ?? x.label }))}
            value={f.kind}
            onChange={f.setKind}
          />
          <div className="m-group m-rgap">
            <label className="m-cell m-fld">
              <span className="m-cell-l">
                {f.kind === "prop" ? "Player" : f.kind === "total" ? "Either team" : "Team"}
              </span>
              <input
                required
                minLength={2}
                autoComplete="off"
                autoCapitalize="words"
                placeholder={f.kind === "prop" ? "Collin Sexton" : "Knicks or NYK"}
                value={f.subject}
                onChange={(e) => f.setSubject(e.target.value)}
              />
            </label>
            <label className="m-cell m-fld">
              <span className="m-cell-l">Game day</span>
              <input
                type="date"
                required
                max={meta.today}
                value={f.date}
                onChange={(e) => f.setDate(e.target.value)}
              />
            </label>
            {f.kind === "prop" && (
              <label className="m-cell m-fld">
                <span className="m-cell-l">Stat</span>
                <select value={f.stat} onChange={(e) => f.setStat(e.target.value)}>
                  {f.stats.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {(f.kind === "prop" || f.kind === "total") && !f.yesNo && (
            <>
              <div className="m-rgap" />
              <Segmented
                label="Side"
                options={[
                  { id: "Over", name: "Over" },
                  { id: "Under", name: "Under" },
                ]}
                value={f.side}
                onChange={f.setSide}
              />
            </>
          )}
        </>
      )}
      <div className="m-group m-rgap">
        {f.needsLine && !f.yesNo && (
          <label className="m-cell m-fld">
            <span className="m-cell-l">{f.k === "spread" ? "Points" : "Line"}</span>
            <input
              required
              inputMode="decimal"
              placeholder={f.k === "spread" ? "+10.5" : "8.5"}
              value={f.line}
              onChange={(e) => f.setLine(e.target.value.replace(/^\+/, ""))}
            />
          </label>
        )}
        <label className="m-cell m-fld">
          <span className="m-cell-l">Your {meta.preferredBook} price</span>
          <input
            inputMode="text"
            placeholder="-115 or 2.10"
            value={f.odds}
            onChange={(e) => f.setOdds(e.target.value)}
          />
        </label>
        <label className="m-cell m-fld">
          <span className="m-cell-l">Result</span>
          <select value={f.outcome} onChange={(e) => f.setOutcome(e.target.value as Outcome | "")}>
            {RESULTS.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!f.odds.trim() && (
        <p className="m-group-foot">No price? It still counts in your record, but not in profit.</p>
      )}
      {err && (
        <p className="m-err" role="alert">
          <b>That didn't save.</b>
          {err.message}
        </p>
      )}
      <div className="m-pf-foot">
        <button type="submit" className="m-big" disabled={!canSave}>
          {f.save.isPending ? (pick ? "Saving" : "Finding the game") : pick ? "Save" : "Log bet"}
        </button>
        {pick && (
          <button
            type="button"
            className="m-big quiet m-rdanger"
            disabled={f.remove.isPending}
            onClick={() => f.remove.mutate()}
          >
            <Ico I={Trash2} small />
            Remove from My record
          </button>
        )}
      </div>
    </form>
  );
}
