import { playAtBook, type BoardBook, type BoardGame, type OddsFormat, type PlayDetail } from "@flow/core";
import { ChartLine, Check, Star, X } from "lucide-react";
import { DetailBody, DetailNotes, playHead, usePlayActions } from "../../components/detail/PlayDetailPanel";
import { RatingTag } from "../../components/detail/RatingTag";
import { TeamLogo, TeamPair } from "../../components/TeamLogo";
import { usePlay, usePlayState } from "../../hooks/queries";
import { marketShort } from "../../lib/format";
import { Ico, IconButton, NavBar, Pushed } from "../phone-ui";

interface Props {
  id: string | null;
  /** the page it was opened from, for the back button */
  back: string;
  onBack: () => void;
  game: (id: string) => BoardGame | undefined;
  past: boolean;
  fmt: OddsFormat;
  tz: string;
  preferredBook: string;
  book?: BoardBook;
  toast: (msg: string, undo?: () => void) => void;
}

/** One play's evidence as a pushed screen: the desktop detail panel's content, laid out for a thumb. */
export function PlayScreen(props: Props) {
  const { data: p, isLoading, error } = usePlay(props.id);
  const ready = !!p && p.id === props.id;
  return (
    <Pushed
      open={!!props.id}
      onBack={props.onBack}
      footer={
        ready ? (
          <Actions {...props} p={playAtBook(p, props.book, props.game(p.gameId)?.startTime)} />
        ) : undefined
      }
    >
      {ready ? (
        <Screen {...props} p={playAtBook(p, props.book, props.game(p.gameId)?.startTime)} />
      ) : (
        <>
          <NavBar back={props.back} onBack={props.onBack} />
          {isLoading || !error ? (
            <div className="m-skel" aria-busy="true" aria-label="Loading the evidence">
              <i />
              <i />
              <i />
            </div>
          ) : (
            <p className="m-err">
              <b>Couldn't load this play.</b>
              {error.message}
            </p>
          )}
        </>
      )}
    </Pushed>
  );
}

function Screen({
  p,
  back,
  onBack,
  game,
  past,
  fmt,
  tz,
  preferredBook,
  book,
  toast,
}: Props & { p: PlayDetail }) {
  const g = game(p.gameId);
  const { team, name, sub } = playHead(p, g, tz);
  const { toggleStar } = usePlayActions(p, fmt, toast);
  return (
    <>
      <NavBar
        back={back}
        onBack={onBack}
        trailing={
          <IconButton I={Star} label={p.saved ? "Unstar" : "Star"} on={p.saved} onClick={toggleStar} />
        }
      />
      <div className="d-in m-play">
        <div className="m-play-head">
          <div className="m-play-id">
            {team ? <TeamLogo team={team} size={48} /> : <TeamPair away={g?.away} home={g?.home} size={32} />}
            <div className="m-play-name">
              <h1>{name}</h1>
              <small>{sub}</small>
            </div>
          </div>
          <div className="m-play-market">
            <span className="d-market">{marketShort(p)}</span>
            {p.kind === "prop" && <RatingTag rating={p.rating} league={p.league} />}
          </div>
          <DetailNotes
            p={p}
            past={past}
            fmt={fmt}
            tz={tz}
            preferredBook={preferredBook}
            bookTitle={book?.title}
          />
        </div>
        <DetailBody
          p={p}
          fmt={fmt}
          tz={tz}
          past={past}
          preferredBook={preferredBook}
          bookTitle={book?.title}
        />
        <p className="m-fine">
          Flow doesn't place bets. "I bet this" saves the play and your {book?.title ?? preferredBook} price
          to My record, so Flow can grade it.
        </p>
      </div>
    </>
  );
}

/** Pinned to the bottom, in thumb reach: log it as your bet, or dismiss it from this board. */
function Actions({ p, past, fmt, onBack, toast }: Props & { p: PlayDetail }) {
  const { logBet, logging } = usePlayActions(p, fmt, toast);
  const st = usePlayState();
  const dismiss = () => {
    st.mutate({ id: p.id, patch: { dismissed: true } });
    onBack();
    toast("Dismissed. It won't show on this board again.", () =>
      st.mutate({ id: p.id, patch: { dismissed: false } }),
    );
  };
  const graded = !!p.pick?.outcome;
  return (
    <div className="m-play-actions">
      {(!past || p.pick) && (
        <button
          className={`m-big${p.pick ? " quiet" : ""}`}
          aria-pressed={!!p.pick}
          disabled={logging || graded}
          onClick={logBet}
        >
          <Ico I={p.pick ? Check : ChartLine} small />
          {graded ? "Graded in My record" : p.pick ? "In My record" : "I bet this"}
        </button>
      )}
      {!past && (
        <button className="m-big quiet m-dismiss" aria-label="Dismiss" onClick={dismiss}>
          <Ico I={X} small />
        </button>
      )}
    </div>
  );
}
