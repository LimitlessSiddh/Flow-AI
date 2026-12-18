import { useId } from "react";

/**
 * A small hover card that says why a control is off or what it does. Shows on hover and on keyboard focus,
 * and works on disabled controls (the wrapper takes the hover). Replaces browser tooltips.
 */
export function Hint({
  text,
  children,
  on = true,
}: {
  text: string;
  children: React.ReactNode;
  on?: boolean;
}) {
  const id = useId();
  if (!on) return <>{children}</>;
  return (
    <span className="hint" aria-describedby={id}>
      {children}
      <span className="hint-card" role="tooltip" id={id}>
        {text}
      </span>
    </span>
  );
}
