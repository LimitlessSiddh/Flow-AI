import type { PickView } from "@flow/core";
import { CircleAlert, Download, Eye, Plus } from "lucide-react";
import { useState } from "react";
import { api } from "../../api/client";
import {
  RANGES,
  recordStats,
  sampleText,
  tuningText,
  useRecordOptions,
} from "../../components/record/RecordPage";
import { useRecord } from "../../hooks/queries";
import type { PageProps } from "../PhoneApp";
import { Ico, IconButton, LargeTitle, Segmented } from "../phone-ui";
import { HitCard, ProfitCard } from "./record/Charts";
import { Bets, Splits } from "./record/Lists";
import { rangeText } from "./record/logic";
import { PickSheet } from "./record/PickSheet";

/** My record on a phone: whose record and how far back, four headline numbers, the two charts, then your bets. */
export function PhoneRecord({ meta, fmt, toast }: PageProps) {
  const { opts, set, params } = useRecordOptions(meta.today);
  const { data: r, error } = useRecord(params);
  const [sheet, setSheet] = useState<{ pick?: PickView; n: number; open: boolean }>({ n: 0, open: false });
  const mine = opts.view === "picks";
  const unit = mine ? "bet" : "play";
  const openSheet = (pick?: PickView) => setSheet((s) => ({ pick, n: s.n + 1, open: true }));

  return (
    <>
      <LargeTitle
        title="My record"
        actions={
          <>
            <a
              className="m-iconbtn"
              href={api.recordCsvUrl(params)}
              download
              aria-label="Download as a spreadsheet"
            >
              <Ico I={Download} />
            </a>
            <IconButton I={Plus} label="Log a bet" onClick={() => openSheet()} />
          </>
        }
        sub={
          <>
            <b>{mine ? "Your bets" : "Every Flow play"}</b>
            {opts.league ? ` in ${opts.league}` : ""}, {rangeText(opts.range)}. Graded every night.
          </>
        }
      />

      <Segmented
        label="Whose record"
        options={[
          { id: "picks", name: "Your bets" },
          { id: "all", name: "Every Flow play" },
        ]}
        value={opts.view}
        onChange={(view) => set({ view })}
      />
      <div className="m-chips m-rec-chips" role="group" aria-label="Time range and league">
        {RANGES.map((x) => (
          <button
            key={x.key}
            className="m-chip"
            aria-pressed={opts.range === x.key}
            onClick={() => set({ range: x.key })}
          >
            {x.label}
          </button>
        ))}
        <span className="m-chip-gap" aria-hidden />
        {[null, ...meta.leagues].map((l) => (
          <button
            key={l ?? "all"}
            className="m-chip"
            aria-pressed={opts.league === l}
            onClick={() => set({ league: l })}
          >
            {l ?? "All sports"}
          </button>
        ))}
      </div>

      {error && (
        <p className="m-err" role="alert">
          <b>Couldn't load your record.</b>
          {error.message}
        </p>
      )}
      {!r && !error && (
        <div className="m-rskel" aria-busy="true" aria-label="Loading your record">
          <i />
          <i />
          <i />
        </div>
      )}
      {r && (
        <>
          <div className="m-rec-notes">
            {r.ungraded > 0 && (
              <p className="m-rec-note watch">
                <Ico I={CircleAlert} small />
                <span>
                  <b>{r.ungraded} couldn't be graded.</b> The game ended but the stats source had no result.
                  {mine ? " Tap the bet below to set it by hand." : " Check them by hand."}
                </span>
              </p>
            )}
            <p className={`m-rec-note${r.stage === "early" || r.stage === "none" ? " watch" : ""}`}>
              <Ico I={Eye} small />
              <span>{sampleText(r, mine).replace("Log a bet here", "tap + to log one")}</span>
            </p>
          </div>

          <section className="m-rec-stats" aria-label="Summary">
            {recordStats(r, mine).map((x, i) => (
              <div key={x.label} className={`m-rec-stat${i === 0 ? " lead" : ""}`}>
                <span className="lbl">{x.label}</span>
                <span className={`big ${x.tone ?? ""}${i > 0 && x.big.length > 9 ? " long" : ""}`}>
                  {x.big}
                </span>
                <span className="sub">{x.sub}</span>
              </div>
            ))}
          </section>

          <HitCard r={r} />
          <ProfitCard r={r} unit={unit} />
          {!mine && (
            <p className="m-rec-note m-rgap">
              <span>
                <b>Tuning Flow.</b> {tuningText(r)}
              </span>
            </p>
          )}
          <Splits r={r} unit={unit} />
          {mine && r.picks.length > 0 && <Bets r={r} fmt={fmt} onEdit={openSheet} />}
        </>
      )}

      <PickSheet
        key={sheet.n}
        open={sheet.open}
        meta={meta}
        pick={sheet.pick}
        onClose={() => setSheet((s) => ({ ...s, open: false }))}
        onDone={(msg) => {
          setSheet((s) => ({ ...s, open: false }));
          toast(msg);
        }}
      />
    </>
  );
}
