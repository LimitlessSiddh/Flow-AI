import { useSyncExternalStore } from "react";

/** The phone app below this width: any iPhone held upright (the widest is 440 pt). */
export const PHONE_QUERY = "(max-width: 640px)";

const subscribe = (cb: () => void) => {
  const m = matchMedia(PHONE_QUERY);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

/** True on a phone-sized screen. Follows rotation and window resizes. */
export function usePhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}
