import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  CircleCheckBig,
  CircleSlash2,
  FlaskConical,
  Lightbulb,
  MessageSquare,
  Minus,
  Plus,
  Sprout,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fmtDay } from "../../lib/format";
import { IconButton, LargeTitle, NavBar } from "../../mobile/phone-ui";
import { PageHead } from "../PageHead";
import { MiniMeter, ProgressTrack, Readout, Visual } from "./charts";
import type { Research, ResearchVerdict } from "@flow/core";

const VERDICT: Record<ResearchVerdict, { label: string; Icon: LucideIcon }> = {
  testing: { label: "Testing", Icon: FlaskConical },
  works: { label: "Works", Icon: CircleCheckBig },
  promising: { label: "Promising", Icon: Sprout },
  no_edge: { label: "No edge", Icon: CircleSlash2 },
  idea: { label: "Idea", Icon: Lightbulb },
};
const ORDER: ResearchVerdict[] = ["testing", "promising", "works", "no_edge", "idea"];

function Verdict({ v }: { v: ResearchVerdict }) {
  const { label, Icon } = VERDICT[v];
  return (
    <span className={`rs-v ${v}`}>
      <Icon className="ico" aria-hidden="true" />
      {label}
    </span>
  );
}

const lastUpdate = (...rs: Research[]) =>
  rs.flatMap((r) => [r.started, ...r.updates.map((u) => u.date)]).reduce((a, d) => (d > a ? d : a));
const byVerdict = (a: Research, b: Research) =>
  ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) || lastUpdate(b).localeCompare(lastUpdate(a));
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const hashId = () => /^#research-(.+)$/.exec(location.hash)?.[1] ?? null;

export interface ResearchPageProps {
  items: Research[];
  phone?: boolean;
  onNote: (id: string, text: string) => Promise<unknown>;
  /** saves the claim and resolves with its id */
  onClaim: (c: { claim: string; sport: string }) => Promise<string>;
}

/** Research: every betting claim we tested, what the numbers said, and what it changed in Flow. */
export function ResearchPage(props: ResearchPageProps) {
  const { items, phone } = props;
  const [open, setOpenState] = useState<string | null>(hashId);
  const [filter, setFilter] = useState<ResearchVerdict | null>(null);
  const [adding, setAdding] = useState(false);
  const listY = useRef(0);

  const setOpen = (id: string | null) => {
    if (id && !open) listY.current = scrollY;
    setOpenState(id);
    history.replaceState(null, "", id ? `#research-${id}` : location.pathname + location.search);
    requestAnimationFrame(() => scrollTo({ top: id ? 0 : listY.current }));
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]") || !open) return;
      if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "")) return;
      setOpen(null);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  const item = items.find((r) => r.id === open);
  const testsOf = (id: string) => items.filter((r) => r.project === id).sort(byVerdict);
  // a test shows inside its project, not as a claim of its own
  const parentOf = (r: Research) => items.find((p) => p.id === r.project);
  const claims = items.filter((r) => !parentOf(r));
  const dialog = adding && (
    <ClaimDialog
      onClose={() => setAdding(false)}
      onSave={async (c) => {
        const id = await props.onClaim(c);
        setAdding(false);
        setFilter(null);
        setOpen(id);
      }}
    />
  );
  if (item) {
    const parent = parentOf(item);
    return (
      <div className={phone ? "rs phone" : "rs"}>
        <Post
          key={item.id}
          r={item}
          tests={testsOf(item.id)}
          inside={parent?.claim}
          phone={phone}
          onOpen={setOpen}
          onBack={() => setOpen(parent?.id ?? null)}
          onNote={props.onNote}
        />
      </div>
    );
  }

  const count = (v: ResearchVerdict) => claims.filter((r) => r.verdict === v).length;
  const shown = claims.filter((r) => !filter || r.verdict === filter).sort(byVerdict);
  const sub = (
    <>
      <b>{plural(claims.length, "claim")}</b> so far.{" "}
      {claims.some((r) => r.profitable)
        ? `${claims.filter((r) => r.profitable).length} proven to make money.`
        : "None has proven it makes money yet, and that's worth knowing before you bet on it."}
    </>
  );
  const toggle = (v: ResearchVerdict) => () => setFilter(filter === v ? null : v);
  return (
    <div className={phone ? "rs phone" : "rs"}>
      {phone ? (
        <>
          <LargeTitle
            title="Research"
            sub={sub}
            actions={<IconButton I={Plus} label="New claim" onClick={() => setAdding(true)} />}
          />
          <div className="m-chips" role="group" aria-label="Show by verdict">
            {ORDER.map((v) => (
              <button key={v} className="m-chip" aria-pressed={filter === v} onClick={toggle(v)}>
                {VERDICT[v].label} {count(v)}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <PageHead
            title="Research"
            label="Filter by verdict"
            sub={sub}
            tiles={ORDER.map((v) => ({
              label: VERDICT[v].label,
              value: count(v),
              tone: ({ testing: "accent", works: "pos", promising: "watch" } as const)[
                v as "testing" | "works" | "promising"
              ],
              onClick: toggle(v),
              pressed: filter === v,
            }))}
          />
          <div className="rs-tools">
            <span>{filter ? `${VERDICT[filter].label} only` : "Newest activity first in each group"}</span>
            {filter && (
              <button className="tb" onClick={() => setFilter(null)}>
                <X className="ico" />
                Show all
              </button>
            )}
            <span className="spacer" />
            <button className="tb primary" onClick={() => setAdding(true)}>
              <Plus className="ico" />
              New claim
            </button>
          </div>
        </>
      )}
      {shown.length ? (
        <ul className="rs-list">
          {shown.map((r) => (
            <Row key={r.id} r={r} tests={testsOf(r.id)} onOpen={setOpen} />
          ))}
        </ul>
      ) : (
        <div className="empty">
          <b>Nothing here yet.</b>
          {filter ? (
            <button type="button" className="linkbtn" onClick={() => setFilter(null)}>
              Show all claims
            </button>
          ) : (
            <button type="button" className="linkbtn" onClick={() => setAdding(true)}>
              Add your first claim
            </button>
          )}
        </div>
      )}
      {dialog}
    </div>
  );
}

/** One claim in the feed, or one test inside a project. */
function Row({ r, tests = [], onOpen }: { r: Research; tests?: Research[]; onOpen: (id: string) => void }) {
  return (
    <li>
      <button className="rs-row" onClick={() => onOpen(r.id)}>
        <Verdict v={r.verdict} />
        <span className="rs-main">
          <span className="rs-claim">{r.claim}</span>
          <span className="rs-find">{r.finding}</span>
          <span className="rs-meta">
            {!r.project && <span>{r.sport}</span>}
            <span>{fmtDay(lastUpdate(r, ...tests))}</span>
            {tests.length > 0 && (
              <span className="rs-cnt">
                <FlaskConical className="ico" aria-hidden="true" />
                {plural(tests.length, "test")} inside
              </span>
            )}
            <span className="rs-cnt">
              <MessageSquare className="ico" aria-hidden="true" />
              {plural(r.updates.length, "update")}
            </span>
          </span>
        </span>
        <span className={`rs-num ${r.headline.tone ?? ""}`}>
          <b>{r.headline.value}</b>
          <small>{r.headline.label}</small>
          <MiniMeter m={r.mini} p={r.progress} />
        </span>
        <ChevronRight className="ico rs-go" aria-hidden="true" />
      </button>
    </li>
  );
}

function Post({
  r,
  tests,
  inside,
  phone,
  onOpen,
  onBack,
  onNote,
}: {
  r: Research;
  /** the tests inside this project */
  tests: Research[];
  /** the project this test sits in */
  inside?: string;
  phone?: boolean;
  onOpen: (id: string) => void;
  onBack: () => void;
  onNote: ResearchPageProps["onNote"];
}) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const add = async () => {
    if (!note.trim() || saving) return;
    setSaving(true);
    // what you typed stays in the box if it couldn't be saved
    await onNote(r.id, note.trim()).then(
      () => setNote(""),
      () => {},
    );
    setSaving(false);
  };
  return (
    <article className="rs-post">
      {phone ? (
        <NavBar back={inside ? "Project" : "Research"} onBack={onBack} />
      ) : (
        <button className="tb rs-back" onClick={onBack}>
          <ArrowLeft className="ico" />
          {inside ?? "All research"}
        </button>
      )}
      <header className="rs-head">
        <div className="rs-meta">
          <Verdict v={r.verdict} />
          <span>{r.sport}</span>
          <span>Started {fmtDay(r.started)}</span>
        </div>
        <h1>{r.claim}</h1>
        <p>{r.answer}</p>
        {r.progress && <ProgressTrack p={r.progress} />}
      </header>

      <div className="rs-cols">
        <div className="rs-body">
          {tests.length > 0 && (
            <section className="rs-tests">
              <h2>Tests in this project</h2>
              <ul className="rs-list">
                {tests.map((t) => (
                  <Row key={t.id} r={t} onOpen={onOpen} />
                ))}
              </ul>
            </section>
          )}
          {r.proof && (
            <section>
              {r.read && <Readout r={r.read} />}
              <h2>{r.proof.title}</h2>
              <p className="rs-how">{r.proof.how}</p>
              <figure className="rs-fig">
                <Visual v={r.proof.visual} />
              </figure>
              {r.proof.note && <p className="rs-note">{r.proof.note}</p>}
            </section>
          )}
          {(r.support.length > 0 || r.against.length > 0) && (
            <section className="rs-sides">
              <Side title="For the claim" items={r.support} kind="for" />
              <Side title="Against it" items={r.against} kind="against" />
            </section>
          )}
          {r.table && (
            <details className="rs-more">
              <summary>
                All the numbers
                <ChevronDown className="ico" aria-hidden="true" />
              </summary>
              <div className="rs-scroll" tabIndex={0} role="region" aria-label="All the numbers">
                <table>
                  <thead>
                    <tr>
                      {r.table.head.map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {r.table.rows.map((row) => (
                      <tr key={row[0]}>
                        {row.map((c, i) => (
                          <td key={i}>{c}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {r.table.note && <p className="rs-note">{r.table.note}</p>}
            </details>
          )}
        </div>

        <aside className="rs-side" aria-label="About this research">
          <section>
            <h2>What it changed in Flow</h2>
            <p>{r.changed}</p>
          </section>
          {r.next && (
            <section>
              <h2>Next</h2>
              <p>{r.next}</p>
            </section>
          )}
          {r.test.length > 0 && (
            <section>
              <h2>The test</h2>
              <dl>
                {r.test.map((t) => (
                  <div key={t.label}>
                    <dt>{t.label}</dt>
                    <dd>{t.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {r.report && (
            <a className="rs-link" href={r.report.url} target="_blank" rel="noreferrer">
              {r.report.label}
              <ArrowUpRight className="ico" aria-hidden="true" />
            </a>
          )}
        </aside>

        <section className="rs-talk">
          <h2>
            Discussion <span>{r.updates.length}</span>
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <label className="sr-only" htmlFor="rs-note">
              Add a note
            </label>
            <textarea
              id="rs-note"
              rows={1}
              placeholder="Add a note or a new angle to test"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void add();
              }}
            />
            <button className="tb primary" disabled={!note.trim() || saving}>
              Post
            </button>
          </form>
          <ol>
            {r.updates
              .map((u, i) => ({ ...u, i }))
              .sort((a, b) => b.date.localeCompare(a.date) || b.i - a.i)
              .map((u) => (
                <li key={u.i} className={u.key ? "key" : ""}>
                  <span className={`rs-who ${u.who}`} aria-hidden="true">
                    {u.who === "you" ? "S" : <FlaskConical className="ico" />}
                  </span>
                  <div>
                    <div className="rs-by">
                      <b>{u.who === "you" ? "You" : "Flow research"}</b>
                      <span>{fmtDay(u.date)}</span>
                    </div>
                    <p>{u.text}</p>
                  </div>
                </li>
              ))}
          </ol>
        </section>
      </div>
    </article>
  );
}

function Side({ title, items, kind }: { title: string; items: string[]; kind: "for" | "against" }) {
  const Icon = kind === "for" ? Plus : Minus;
  return (
    <div className={kind}>
      <h2>{title}</h2>
      {items.length ? (
        <ul>
          {items.map((t) => (
            <li key={t}>
              <Icon className="ico" aria-hidden="true" />
              {t}
            </li>
          ))}
        </ul>
      ) : (
        <p className="rs-note">Nothing yet.</p>
      )}
    </div>
  );
}

function ClaimDialog({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (c: { claim: string; sport: string }) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [claim, setClaim] = useState("");
  const [sport, setSport] = useState("All sports");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="dlg rs-dlg" onClose={onClose} aria-labelledby="rs-dlg-t">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!claim.trim() || saving) return;
          setSaving(true);
          onSave({ claim: claim.trim(), sport }).catch(() => setSaving(false));
        }}
      >
        <div className="dlg-head">
          <h2 id="rs-dlg-t">New claim</h2>
          <button type="button" className="tb icon" aria-label="Close" onClick={onClose}>
            <X className="ico" />
          </button>
        </div>
        <label className="fld">
          What do you think makes money?
          <textarea
            rows={3}
            maxLength={300}
            value={claim}
            onChange={(e) => setClaim(e.target.value)}
            placeholder="Example: NBA unders on back-to-backs make money"
          />
        </label>
        <div className="tabs" role="group" aria-label="Sport">
          {["NHL", "NBA", "NFL", "All sports"].map((s) => (
            <button key={s} type="button" aria-pressed={sport === s} onClick={() => setSport(s)}>
              {s}
            </button>
          ))}
        </div>
        <p className="rs-note">It's saved as an Idea. The pass and fail rule gets set before any testing.</p>
        <div className="dlg-foot">
          <button type="button" className="tb" onClick={onClose}>
            Cancel
          </button>
          <button className="tb primary" disabled={!claim.trim() || saving}>
            Save claim
          </button>
        </div>
      </form>
    </dialog>
  );
}
