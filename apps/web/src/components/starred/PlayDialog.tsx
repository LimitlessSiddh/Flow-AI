import { playAtBook, type BoardBook, type BoardGame, type OddsFormat, type PlaySummary } from "@flow/core";
import { ChartLine, ChevronLeft, ChevronRight, ListPlus, RotateCcw, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { usePlay } from "../../hooks/queries";
import { marketShort } from "../../lib/format";
import { DetailBody, DetailNotes, playHead, usePlayActions } from "../detail/PlayDetailPanel";
import { RatingTag } from "../detail/RatingTag";
import { TeamLogo, TeamPair } from "../TeamLogo";

type Stage = "review" | "list" | "cut";

/** The Board's play details in the middle of the Starred page, with Keep and Scratch in reach. */
export function PlayDialog({
  play,
  ids,
  game: g,
  past,
  fmt,
  tz,
  preferredBook,
  book,
  onOpen,
  onClose,
  onMove,
  onToastHost,
  toast,
}: {
  play: PlaySummary;
  /** the plays in the same group, in on-screen order, for the arrows */
  ids: string[];
  game: BoardGame | undefined;
  past: boolean;
  fmt: OddsFormat;
  tz: string;
  preferredBook: string;
  book?: BoardBook;
  onOpen: (id: string) => void;
  onClose: () => void;
  onMove: (p: PlaySummary, stage: Stage) => void;
  /** a modal blocks the page behind it, so toasts (and their Undo) render in here while it is open */
  onToastHost: (el: HTMLElement | null) => void;
  toast: (msg: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  /** the press started on the backdrop, so dragging out of a price box doesn't close it */
  const pressedOut = useRef(false);
  const { data, error } = usePlay(play.id);
  const detail = data && playAtBook(data, book, g?.startTime);
  const { logBet, logging } = usePlayActions(play, fmt, toast);
  const { team, name, sub } = playHead(play, g, tz);
  const stage = play.star!.stage;
  const at = ids.indexOf(play.id);

  // layout effect: its cleanup runs while the dialog is still on the page, so focus can go back
  useLayoutEffect(() => {
    const el = ref.current!;
    const page = document.documentElement;
    // hold the page still behind it, keeping the scrollbar's space if there is one so nothing shifts
    const bar = window.innerWidth > page.clientWidth;
    page.style.overflow = "hidden";
    if (bar) page.style.scrollbarGutter = "stable";
    el.showModal();
    body.current?.focus();
    onToastHost(el);
    return () => {
      onToastHost(null);
      page.style.overflow = page.style.scrollbarGutter = "";
      el.close(); // hands focus back to the play that opened it
    };
  }, [onToastHost]);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [play.id]);

  const step = (by: 1 | -1) => onOpen(ids[(at + by + ids.length) % ids.length]!);
  /** Move this play, then show the next one in the group so a whole list can be reviewed in one go. */
  const moveOn = (to: Stage) => {
    const next = ids[at + 1] ?? ids[at - 1];
    onMove(play, to);
    if (next) onOpen(next);
    else onClose();
  };

  return (
    <dialog
      ref={ref}
      className="pd"
      aria-labelledby="pd-name"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => (pressedOut.current = e.target === e.currentTarget)}
      onClick={(e) => pressedOut.current && e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        if (ids.length < 2 || e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement)
          return;
        e.preventDefault();
        step(e.key === "ArrowLeft" ? -1 : 1);
      }}
    >
      <div className="pd-in">
        <header className="pd-head">
          {team ? <TeamLogo team={team} size={44} /> : <TeamPair away={g?.away} home={g?.home} size={32} />}
          <div className="pd-id">
            <h2 id="pd-name">
              <span className="pd-name">{name}</span>
              {detail?.kind === "prop" && <RatingTag rating={detail.rating} league={detail.league} />}
            </h2>
            <p>{sub}</p>
          </div>
          <div className="pd-nav">
            {ids.length > 1 && (
              <>
                <button className="tb icon" aria-label="Previous play" onClick={() => step(-1)}>
                  <ChevronLeft className="ico" />
                </button>
                <span className="pd-count">
                  {at + 1} of {ids.length}
                </span>
                <button className="tb icon" aria-label="Next play" onClick={() => step(1)}>
                  <ChevronRight className="ico" />
                </button>
              </>
            )}
            <button className="tb icon" aria-label="Close details" onClick={onClose}>
              <X className="ico" />
            </button>
          </div>
        </header>

        <div className="pd-body" ref={body} tabIndex={0} role="group" aria-label="Play details">
          {detail ? (
            // keyed, so a half-typed price never carries over to the next play
            <div className="d-in" key={detail.id}>
              <div className="pd-lead">
                <div className="d-market">{marketShort(detail)}</div>
                <DetailNotes
                  p={detail}
                  past={past}
                  fmt={fmt}
                  tz={tz}
                  preferredBook={preferredBook}
                  bookTitle={book?.title}
                />
              </div>
              <DetailBody
                p={detail}
                fmt={fmt}
                tz={tz}
                past={past}
                preferredBook={preferredBook}
                bookTitle={book?.title}
              />
              <p className="fine">
                Flow doesn't place bets. "I bet this" saves the play and your {book?.title ?? preferredBook}{" "}
                price to My Record, so Flow can grade it.
              </p>
            </div>
          ) : (
            <div className="empty">
              {error ? (
                <>
                  <b>Couldn't load this play.</b>
                  {error.message}
                </>
              ) : (
                "Loading the evidence…"
              )}
            </div>
          )}
        </div>

        <footer className="pd-foot">
          {stage === "review" ? (
            <button className="btn keep" onClick={() => moveOn("list")}>
              <ListPlus className="ico" />
              Keep
            </button>
          ) : (
            <button className="btn" onClick={() => moveOn("review")}>
              <RotateCcw className="ico" />
              Back to review
            </button>
          )}
          {stage !== "cut" && (
            <button className="btn cut" onClick={() => moveOn("cut")}>
              <X className="ico" />
              Scratch
            </button>
          )}
          <span className="sp" />
          {play.pick?.outcome ? (
            <span className="muted">Graded in My Record</span>
          ) : (
            (!past || play.pick) && (
              <button className="btn" aria-pressed={!!play.pick} disabled={logging} onClick={logBet}>
                <ChartLine className="ico" />
                {play.pick ? "In My Record" : "I bet this"}
              </button>
            )
          )}
        </footer>
      </div>
    </dialog>
  );
}
