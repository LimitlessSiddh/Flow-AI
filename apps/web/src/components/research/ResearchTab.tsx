import { useState } from "react";
import { load, save } from "../../lib/store";
import { Segmented } from "../../mobile/phone-ui";
import { ClimbPage } from "../climb/ClimbPage";
import { ResearchView } from "./ResearchView";

type Section = "claims" | "climb";
const SECTIONS: { id: Section; name: string }[] = [
  { id: "claims", name: "Claims" },
  { id: "climb", name: "Climb to $1M" },
];

/** The Research page has two sides: claims being tested, and the climb that puts them to work. */
export function ResearchTab({
  phone,
  toast,
}: {
  phone?: boolean;
  toast: (text: string, undo?: () => void) => void;
}) {
  const [section, setSection] = useState<Section>(() =>
    // a link to one claim always opens the claims
    location.hash.startsWith("#research-") || load<string>("flow-research", "claims") !== "climb"
      ? "claims"
      : "climb",
  );
  const pick = (s: Section) => {
    setSection(s);
    save("flow-research", s);
    history.replaceState(null, "", location.pathname + location.search);
    scrollTo({ top: 0 });
  };
  const Shell = phone ? "div" : "main";
  return (
    <Shell className={phone ? "rt phone" : "wrap rt"}>
      {phone ? (
        <Segmented label="Research" options={SECTIONS} value={section} onChange={pick} />
      ) : (
        <div className="tabs rt-switch" role="group" aria-label="Research">
          {SECTIONS.map((s) => (
            <button key={s.id} aria-pressed={section === s.id} onClick={() => pick(s.id)}>
              {s.name}
            </button>
          ))}
        </div>
      )}
      {section === "climb" ? (
        <ClimbPage phone={phone} toast={toast} />
      ) : (
        <ResearchView phone={phone} toast={toast} />
      )}
    </Shell>
  );
}
