import { useClaims } from "../../hooks/queries";
import { ResearchPage } from "./ResearchPage";

/** Loads the claims and saves notes and new claims. Both can be undone right after. */
export function ResearchView({
  phone,
  toast,
}: {
  phone?: boolean;
  toast: (text: string, undo?: () => void) => void;
}) {
  const { data, error, refetch, addNote, removeNote, addClaim, removeClaim } = useClaims();
  const failed = (e: Error) => {
    toast(e.message);
    throw e;
  };
  if (!data) {
    const Shell = phone ? "div" : "main";
    return (
      <Shell className={phone ? "rs phone" : "wrap rs"}>
        <div className="empty" role={error ? "alert" : "status"}>
          {error ? (
            <>
              <b>Couldn't load your research.</b>
              {error.message}
              <button type="button" className="linkbtn" onClick={() => void refetch()}>
                Try again
              </button>
            </>
          ) : (
            "Loading your research…"
          )}
        </div>
      </Shell>
    );
  }
  return (
    <ResearchPage
      items={data}
      phone={phone}
      onNote={(id, text) =>
        addNote({ id, text }).then(
          (note) => toast("Note added.", () => void removeNote(note.id).catch(() => toast("Couldn't undo."))),
          failed,
        )
      }
      onClaim={(c) =>
        addClaim(c).then(({ id }) => {
          toast("Claim saved as an Idea.", () => void removeClaim(id).catch(() => toast("Couldn't undo.")));
          return id;
        }, failed)
      }
    />
  );
}
