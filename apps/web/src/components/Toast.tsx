import { createPortal } from "react-dom";

export interface ToastMsg {
  text: string;
  undo?: () => void;
}

/** `host` is an open modal dialog: the page behind it can't be clicked, so Undo has to live inside. */
export function Toast({
  t,
  host,
  onDone,
}: {
  t: ToastMsg | null;
  host?: HTMLElement | null;
  onDone: () => void;
}) {
  if (!t) return null;
  const el = (
    <div className="toast" role="status">
      <span>{t.text}</span>
      {t.undo && (
        <button
          onClick={() => {
            t.undo!();
            onDone();
          }}
        >
          Undo
        </button>
      )}
    </div>
  );
  return host ? createPortal(el, host) : el;
}
