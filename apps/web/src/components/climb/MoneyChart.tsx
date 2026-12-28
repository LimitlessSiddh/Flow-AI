import type { Climb } from "@flow/core";
import { useEffect, useRef, useState } from "react";
import { fmtCents, fmtDay } from "../../lib/format";

const H = 236;
const TOP = 30;
const FLOOR = H - 28;

/** Money after every bet, cash-outs included, against where this level ends. */
export function MoneyChart({ climb }: { climb: Climb }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const goal = climb.levels[climb.level - 1]!.reach + climb.cashedOut;
  const pts = [{ date: null, value: climb.start, result: null }, ...climb.points];
  const max = Math.max(goal, ...pts.map((p) => p.value)) * 1.06;
  // a short log keeps to the left, so the room still to climb is easy to see
  const right = w * Math.min(1, 0.42 + pts.length * 0.03) - 10;
  const x = (i: number) => 6 + (pts.length > 1 ? (i / (pts.length - 1)) * (right - 6) : 0);
  const y = (v: number) => FLOOR - (Math.max(0, v) / max) * (FLOOR - TOP);
  const line = `M${pts.map((p, i) => `${x(i)} ${y(p.value)}`).join("L")}`;
  const last = pts.length - 1;
  const at = hover ?? last;
  const shown = pts[at]!;
  const flip = x(at) > w - 104;

  return (
    <div
      ref={box}
      className="cl-chart"
      onPointerMove={(e) => {
        const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
        const near = last ? Math.round(((px - 6) / (right - 6)) * last) : 0;
        setHover(Math.max(0, Math.min(last, near)));
      }}
      onPointerLeave={() => setHover(null)}
    >
      {w > 0 && (
        <>
          <svg
            width={w}
            height={H}
            role="img"
            aria-label={`Money after each bet. Started at ${fmtCents(climb.start)}, now ${fmtCents(pts[last]!.value)}. This level ends at ${fmtCents(goal)}.`}
          >
            <path className="floor" d={`M0 ${FLOOR}H${w}`} />
            <path className="goal" d={`M0 ${y(goal)}H${w}`} />
            <text className="goal-t" x={w} y={y(goal) - 9} textAnchor="end">
              Level {climb.level} ends at {fmtCents(goal)}
            </text>
            <path className="area" d={`${line}L${x(last)} ${FLOOR}L${x(0)} ${FLOOR}Z`} />
            <path className="line" d={line} />
            {hover != null && <path className="rule" d={`M${x(at)} ${TOP}V${FLOOR}`} />}
            {pts.map(
              (p, i) =>
                (pts.length <= 40 || i === at) && (
                  <circle
                    key={i}
                    className={p.result ?? ""}
                    cx={x(i)}
                    cy={y(p.value)}
                    r={i === at ? 6 : 3.5}
                  />
                ),
            )}
            <text x={0} y={H - 6}>
              Start {fmtCents(climb.start)}
            </text>
          </svg>
          <div
            className={`cl-tip${flip ? " flip" : ""}`}
            style={{
              left: x(at),
              top: flip ? Math.max(0, y(shown.value) - 52) : Math.min(FLOOR - 44, y(shown.value) - 10),
            }}
          >
            <b>{fmtCents(shown.value)}</b>
            <span>{shown.date ? fmtDay(shown.date) : "Start"}</span>
          </div>
        </>
      )}
    </div>
  );
}
