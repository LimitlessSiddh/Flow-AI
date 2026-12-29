import type { Climb } from "@flow/core";
import { Check, Flag, PersonStanding } from "lucide-react";
import { useId, useMemo } from "react";
import { fmtCents } from "../../lib/format";
import { PEAK, pathOf, routeFor, spotAt } from "./route";

/** The setting sun, cut into slats like Flow's segment meters. Each one is thinner than the last. */
const SLATS = Array.from({ length: 9 }, (_, i) => ({ y: 84 + i * 35, h: 31 - i * 2.6 }));

/** Towers on the skyline: distance from the left of the run, width, height. */
const TOWERS = [
  [0, 34, 62],
  [40, 22, 104],
  [68, 44, 46],
  [118, 18, 132],
  [142, 30, 78],
  [178, 52, 38],
  [236, 26, 116],
  [268, 20, 70],
  [294, 40, 92],
  [340, 28, 54],
] as const;

/** One run of towers with a few lit windows, drawn from x to the right. */
const Skyline = ({ x }: { x: number }) =>
  TOWERS.map(([dx, w, h]) => (
    <g key={dx} transform={`translate(${x + dx} ${560 - h})`}>
      <rect className="cl-tower" width={w} height={h + 80} />
      {h > 60 && <rect className="cl-lit" x="6" y="12" width="5" height="7" />}
      {h > 90 && <rect className="cl-lit" x={w - 11} y="34" width="5" height="7" />}
    </g>
  ));

/** Thirteen camps up one mountain. The bright line is what's climbed, the climber is where the money is now. */
export function Mountain({
  climb,
  selected,
  onSelect,
}: {
  climb: Climb;
  /** the level whose details are showing */
  selected: number;
  onSelect: (level: number) => void;
}) {
  const id = useId();
  const route = useMemo(() => routeFor(climb.levels.length), [climb.levels.length]);
  const me = spotAt(route, climb.level, climb.levelProgress);
  const tag = fmtCents(climb.balance);
  const tagW = tag.length * 11.5 + 22;
  return (
    <svg
      className="cl-scene"
      viewBox="-200 0 1600 640"
      preserveAspectRatio="xMidYMax slice"
      role="group"
      aria-label={`Mountain with ${climb.levels.length} levels. You are on level ${climb.level} with ${tag}.`}
    >
      <defs>
        <clipPath id={`${id}sun`}>
          <circle cx="770" cy="236" r="150" />
        </clipPath>
        <linearGradient id={`${id}haze`} x2="0" y2="1">
          <stop offset="0" className="cl-haze-0" />
          <stop offset="1" className="cl-haze-1" />
        </linearGradient>
      </defs>
      <g aria-hidden="true">
        <g clipPath={`url(#${id}sun)`} className="cl-sun">
          {SLATS.map((s) => (
            <rect key={s.y} x="610" y={s.y} width="320" height={s.h} />
          ))}
        </g>
        <path
          className="cl-far"
          d="M-200 470L-90 400L10 452L130 372L230 448L350 392L520 470L700 440L860 352L960 420L1080 340L1190 412L1290 366L1400 440V640H-200Z"
        />
        <Skyline x={-196} />
        <Skyline x={1010} />
        <rect x="-200" y="430" width="1600" height="210" fill={`url(#${id}haze)`} />
        <path
          className="cl-shade"
          d="M600 78L640 126L670 168L730 244L760 295L830 379L870 438L980 539L1080 640H640L595 455L625 337L590 240L615 152Z"
        />
        <path
          className="cl-face"
          d="M600 78L560 135L530 160L480 244L440 278L380 379L330 421L230 539L140 640H640L595 455L625 337L590 240L615 152Z"
        />
        <path
          className="cl-cut hi"
          d="M530 160L480 244L520 278L565 194ZM440 278L380 379L450 438L520 337ZM330 421L230 539L330 590L420 488ZM470 470L560 400L590 520L520 600Z"
        />
        <path
          className="cl-cut lo"
          d="M670 168L730 244L690 286L645 211ZM760 295L830 379L770 455L700 354ZM870 438L980 539L900 640L800 522ZM660 400L730 470L700 590L640 520Z"
        />
        <path className="cl-snow" d="M600 78L560 135L540 152L566 148L576 168L596 150L615 152L612 118Z" />
        <path className="cl-snow far" d="M600 78L612 118L615 152L630 165L640 145L662 158L640 126Z" />
        <path className="cl-ground" d="M-200 622Q200 604 600 620T1400 616V640H-200Z" />
        <path className="cl-way" d={pathOf(route)} />
        <path className="cl-done" d={pathOf([...route.slice(0, climb.level), me])} pathLength={1} />
        <path className="cl-pole" d={`M${PEAK.x} ${PEAK.y}V34`} />
        <path className="cl-flag" d={`M${PEAK.x + 2} 34h44l-9 11 9 11h-44Z`} />
        <text className="cl-goal" x={PEAK.x - 12} y={54} textAnchor="end">
          $1M
        </text>
      </g>
      {climb.levels.slice(0, -1).map((l, i) => {
        const n = i + 1;
        const { x, y } = route[n]!;
        const right = n % 2 === 1;
        const on = n === selected;
        return (
          <g
            key={n}
            className={`cl-camp${n < climb.level ? " past" : ""}${n === climb.level ? " next" : ""}`}
            role="button"
            tabIndex={0}
            aria-pressed={on}
            aria-label={`Level ${n}: bet ${fmtCents(l.bet)}, reach ${fmtCents(l.reach)}, take out ${fmtCents(l.cashOut)}`}
            onClick={() => onSelect(n)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              onSelect(n);
            }}
          >
            <circle className="hit" cx={x} cy={y} r="22" />
            <circle className="dot" cx={x} cy={y} r="13" />
            {n < climb.level ? (
              <Check x={x - 8} y={y - 8} width={16} height={16} strokeWidth={3} />
            ) : (
              <text x={x} y={y + 5} textAnchor="middle">
                {n}
              </text>
            )}
            {on && (
              <text
                className="cl-reach"
                x={x + (right ? 24 : -24)}
                y={y + 6}
                textAnchor={right ? "start" : "end"}
              >
                {fmtCents(l.reach)}
              </text>
            )}
          </g>
        );
      })}
      <g className="cl-me" transform={`translate(${me.x} ${me.y})`} aria-hidden="true">
        <circle className="pulse" r="21" />
        <circle className="body" r="19" />
        {climb.state === "summit" ? (
          <Flag x={-12} y={-12} width={24} height={24} strokeWidth={2.4} />
        ) : (
          <PersonStanding x={-13} y={-13} width={26} height={26} strokeWidth={2.4} />
        )}
        <rect className="tag" x={-tagW / 2} y="25" width={tagW} height="28" rx="7" />
        <text className="tag-t" y="45" textAnchor="middle">
          {tag}
        </text>
      </g>
    </svg>
  );
}
