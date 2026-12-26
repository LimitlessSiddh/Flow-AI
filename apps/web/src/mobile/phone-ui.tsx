import {
  ChartLine,
  ChevronLeft,
  FlaskConical,
  LayoutList,
  Star,
  Target,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { TABS, type Tab } from "./tabs";

/** A Lucide icon at phone size (22 pt), or 17 pt with `small`. */
export const Ico = ({ I, small, className = "" }: { I: LucideIcon; small?: boolean; className?: string }) => (
  <I className={`m-i${small ? " s" : ""} ${className}`} strokeWidth={1.75} aria-hidden />
);

const TAB_ICON: Record<Tab, LucideIcon> = {
  board: LayoutList,
  starred: Star,
  record: ChartLine,
  research: FlaskConical,
  scorecard: Target,
};

/** The iOS tab bar: five pages, never actions. Starred carries a count, like a badge. */
export function TabBar({ tab, onTab, starred }: { tab: Tab; onTab: (t: Tab) => void; starred: number }) {
  return (
    <nav className="m-tabbar" aria-label="Pages">
      {TABS.map((t) => (
        <button
          key={t.id}
          className={`m-tab${t.id === tab ? " on" : ""}`}
          aria-current={t.id === tab ? "page" : undefined}
          onClick={() => onTab(t.id)}
        >
          <span className="m-tab-ico">
            <Ico I={TAB_ICON[t.id]} />
            {t.id === "starred" && starred > 0 && (
              <span className="m-badge" aria-label={`${starred} starred`}>
                {starred}
              </span>
            )}
          </span>
          <span>{t.name}</span>
        </button>
      ))}
    </nav>
  );
}

/** A top-level page title (Unbounded, like the desktop page heads) with its actions on the same line. */
export function LargeTitle({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="m-head">
      <div className="m-head-row">
        <h1 className="m-title">{title}</h1>
        {actions ? <div className="m-actions">{actions}</div> : null}
      </div>
      {sub ? <div className="m-sub">{sub}</div> : null}
    </header>
  );
}

/** A 44 pt round icon button for title rows and nav bars. */
export function IconButton({
  I,
  label,
  onClick,
  on,
  busy,
  disabled,
}: {
  I: LucideIcon;
  label: string;
  onClick: () => void;
  /** pressed state, e.g. a filled star */
  on?: boolean;
  /** spins the icon, e.g. while a scan runs */
  busy?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      className={`m-iconbtn${on ? " on" : ""}${busy ? " busy" : ""}`}
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
    >
      <Ico I={I} />
    </button>
  );
}

/** The bar on a pushed screen: back on the left, the title in the middle, actions on the right. */
export function NavBar({
  back,
  onBack,
  title,
  trailing,
}: {
  back: string;
  onBack: () => void;
  title?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <div className="m-navbar">
      <button className="m-back" onClick={onBack}>
        <Ico I={ChevronLeft} />
        <span>{back}</span>
      </button>
      <div className="m-navtitle">{title}</div>
      <div className="m-navtrail">{trailing}</div>
    </div>
  );
}

/** iOS segmented control. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  disabled,
}: {
  options: { id: T; name: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div className="m-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={o.id === value}
          disabled={disabled}
          className={o.id === value ? "on" : ""}
          onClick={() => onChange(o.id)}
        >
          {o.name}
        </button>
      ))}
    </div>
  );
}

/** One row in a grouped list: a label on the left, a value or control on the right. */
export function Cell({
  label,
  sub,
  value,
  onClick,
  children,
}: {
  label: ReactNode;
  sub?: ReactNode;
  value?: ReactNode;
  onClick?: () => void;
  children?: ReactNode;
}) {
  const body = (
    <>
      <span className="m-cell-l">
        <span>{label}</span>
        {sub ? <small>{sub}</small> : null}
      </span>
      {value != null ? <span className="m-cell-v">{value}</span> : null}
      {children}
    </>
  );
  return onClick ? (
    <button className="m-cell" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="m-cell">{body}</div>
  );
}

/** An iOS switch, drawn from a checkbox so it stays a real form control. */
export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      className="m-switch"
      aria-label={label}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

/** Keeps a closing layer mounted long enough to animate out. */
export function usePresence(open: boolean, ms: number) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open) {
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(r);
    }
    const r = requestAnimationFrame(() => setShown(false));
    const t = setTimeout(() => setMounted(false), ms);
    return () => {
      cancelAnimationFrame(r);
      clearTimeout(t);
    };
  }, [open, ms]);
  return { mounted, shown };
}

/** Stops the page behind a layer from scrolling (iOS ignores overflow:hidden on body alone). */
function useScrollLock(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const y = scrollY;
    const b = document.body.style;
    const prev = { position: b.position, top: b.top, left: b.left, right: b.right };
    Object.assign(b, { position: "fixed", top: `-${y}px`, left: "0", right: "0" });
    return () => {
      Object.assign(b, prev);
      scrollTo(0, y);
    };
  }, [on]);
}

/**
 * A bottom sheet: grabber, Cancel on the left, an optional action on the right, swipe down to close.
 * Motion follows the 21st.dev drawer we referenced: 500 ms in, 250 ms out, ease cubic-bezier(.23,1,.32,1).
 */
export function Sheet({
  open,
  onClose,
  title,
  right,
  footer,
  children,
  tall,
  cancel = "Cancel",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  right?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  /** full height, for long content or typing */
  tall?: boolean;
  cancel?: string;
}) {
  const { mounted, shown } = usePresence(open, 300);
  const [drag, setDrag] = useState(0);
  const start = useRef<{ y: number; t: number } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  // a ref, so an inline onClose doesn't re-run the effect (and steal focus) on every render
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useScrollLock(open);
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    addEventListener("keydown", on);
    panel.current?.focus();
    return () => removeEventListener("keydown", on);
  }, [open]);
  if (!mounted) return null;
  const down = (e: React.PointerEvent) => {
    start.current = { y: e.clientY, t: e.timeStamp };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    if (start.current) setDrag(Math.max(0, e.clientY - start.current.y));
  };
  const up = (e: React.PointerEvent) => {
    if (!start.current) return;
    // a quick flick closes it too, not just a long drag
    const speed = drag / Math.max(1, e.timeStamp - start.current.t);
    start.current = null;
    if (drag > 110 || (drag > 24 && speed > 0.6)) onClose();
    setDrag(0);
  };
  return (
    <div className={`m-sheet-wrap${shown ? " in" : ""}`}>
      <div className="m-scrim" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        className={`m-sheet${tall ? " tall" : ""}${drag ? " dragging" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
        tabIndex={-1}
        style={drag ? { transform: `translateY(${drag}px)` } : undefined}
      >
        <div
          className="m-sheet-top"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        >
          <span className="m-grabber" aria-hidden />
          <div className="m-sheet-bar">
            <button className="m-textbtn" onClick={onClose}>
              {cancel}
            </button>
            <div className="m-sheet-title">{title}</div>
            <div className="m-sheet-right">{right}</div>
          </div>
        </div>
        <div className="m-sheet-body">{children}</div>
        {footer ? <div className="m-sheet-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

/**
 * A pushed screen that slides in from the right over the page, above the tab bar.
 * A swipe from the left edge goes back, like every iOS app.
 */
export function Pushed({
  open,
  onBack,
  children,
  footer,
}: {
  open: boolean;
  onBack: () => void;
  children: ReactNode;
  /** a bar pinned to the bottom of the screen, e.g. the play's actions */
  footer?: ReactNode;
}) {
  const { mounted, shown } = usePresence(open, 350);
  const [dx, setDx] = useState(0);
  const start = useRef<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useScrollLock(open);
  if (!mounted) return null;
  return (
    <div
      className={`m-pushed${shown ? " in" : ""}${dx ? " dragging" : ""}`}
      style={dx ? { transform: `translateX(${dx}px)` } : undefined}
      onPointerDown={(e) => {
        if (e.pointerType !== "mouse" && e.clientX < 24) start.current = e.clientX;
      }}
      onPointerMove={(e) => {
        if (start.current != null) setDx(Math.max(0, e.clientX - start.current));
      }}
      onPointerUp={() => {
        if (start.current == null) return;
        start.current = null;
        if (dx > 100) onBack();
        setDx(0);
      }}
    >
      <div className="m-scroll" ref={scroller}>
        {children}
      </div>
      {footer ? <div className="m-pushed-foot">{footer}</div> : null}
    </div>
  );
}

/** A full-width button: the one main action on a sheet or screen. Cyan, Flow's action colour. */
export function BigButton({
  children,
  onClick,
  disabled,
  quiet,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  quiet?: boolean;
}) {
  return (
    <button className={`m-big${quiet ? " quiet" : ""}`} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

/** A short confirmation above the tab bar, with Undo when the action can be taken back. */
export function PhoneToast({
  t,
  onDone,
}: {
  t: { text: string; undo?: () => void; n: number } | null;
  onDone: () => void;
}) {
  const [last, setLast] = useState(t);
  if (t && t !== last) setLast(t);
  const shown = last ?? { text: "", n: 0 };
  return (
    <div className={`m-toast${t ? " show" : ""}`} role="status" aria-live="polite">
      <span>{shown.text}</span>
      {last?.undo && (
        <button
          onClick={() => {
            last.undo!();
            onDone();
          }}
        >
          Undo
        </button>
      )}
    </div>
  );
}
