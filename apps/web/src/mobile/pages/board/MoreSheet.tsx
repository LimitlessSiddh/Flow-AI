import type { OddsFormat } from "@flow/core";
import { Plus } from "lucide-react";
import { useState } from "react";
import { HelpPanel } from "../../../components/Bars";
import type { Theme } from "../../../hooks/prefs";
import { Cell, Ico, Segmented, Sheet } from "../../phone-ui";

/** The header's smaller controls in one place: odds format, theme, adding a play, and how the scores work. */
export function MoreSheet({
  open,
  onClose,
  fmt,
  setFmt,
  theme,
  toggleTheme,
  onAdd,
  canAdd,
}: {
  open: boolean;
  onClose: () => void;
  fmt: OddsFormat;
  setFmt: (f: OddsFormat) => void;
  theme: Theme;
  toggleTheme: () => void;
  onAdd: () => void;
  canAdd: boolean;
}) {
  const [help, setHelp] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title="Board settings" cancel="Done">
      <p className="m-group-label">Odds</p>
      <Segmented
        label="Odds format"
        options={[
          { id: "american", name: "American  −110" },
          { id: "decimal", name: "Decimal  1.91" },
        ]}
        value={fmt}
        onChange={setFmt}
      />
      <p className="m-group-label">Look</p>
      <Segmented
        label="Theme"
        options={[
          { id: "dark", name: "Dark" },
          { id: "light", name: "Light" },
        ]}
        value={theme}
        onChange={(t) => t !== theme && toggleTheme()}
      />
      <div className="m-group m-gap">
        {canAdd && (
          <Cell
            label={
              <span className="m-cell-ico">
                <Ico I={Plus} small /> Add a play
              </span>
            }
            sub="Found a prop in your Betway app? Flow rates it."
            onClick={() => {
              onClose();
              onAdd();
            }}
          />
        )}
        <Cell label="How the scores work" value={help ? "Hide" : "Show"} onClick={() => setHelp((h) => !h)} />
      </div>
      {help && (
        <div className="m-help">
          <HelpPanel />
        </div>
      )}
    </Sheet>
  );
}
