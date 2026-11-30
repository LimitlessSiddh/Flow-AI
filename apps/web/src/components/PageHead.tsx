import type { ReactNode } from "react";

export interface HeadTile {
  label: string;
  value: ReactNode;
  /** colour role of the number: cyan = action, mint/rose = up/down, lemon = needs a look */
  tone?: "accent" | "pos" | "neg" | "watch";
  /** makes the tile a toggle button (a quick filter) */
  onClick?: () => void;
  pressed?: boolean;
  /** what the click does, shown as the tooltip */
  hint?: string;
}

/** The header at the top of Board, Starred and My record: title, one plain line, stat tiles. */
export function PageHead({
  title,
  sub,
  tiles,
  label,
}: {
  title: string;
  sub: ReactNode;
  tiles: HeadTile[];
  /** names the tile group for screen readers */
  label: string;
}) {
  return (
    <div className="ph">
      <div className="ph-t">
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      <div className="ph-tiles" role="group" aria-label={label}>
        {tiles.map((t) => {
          const cls = `ph-tile${t.tone ? ` ${t.tone}` : ""}`;
          const body = (
            <>
              <span className="v">{t.value}</span>
              <span className="l">{t.label}</span>
            </>
          );
          return t.onClick ? (
            <button
              key={t.label}
              type="button"
              className={cls}
              aria-pressed={!!t.pressed}
              title={t.hint}
              onClick={t.onClick}
            >
              {body}
            </button>
          ) : (
            <div key={t.label} className={cls}>
              {body}
            </div>
          );
        })}
      </div>
    </div>
  );
}
