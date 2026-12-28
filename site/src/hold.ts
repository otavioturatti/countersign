/**
 * Keeps the part of the page a link names in its place while the page is still reading the testnet: what is above it
 * grows, and would push it down. The reader comes first: after any input, or a scroll the page did not make, it moves
 * nothing again.
 */

interface Placed {
  getBoundingClientRect: () => { top: number };
}

export interface View {
  /** Where the reader's input and the page's scrolls are heard: the window. */
  events: EventTarget;
  scrollY: () => number;
  /** Brings the target into view, and returns it: a case file is drawn again when it is read, so it is not always the same element. */
  show: () => Placed | null;
  /** Calls `f` whenever the page's height changes; returns what stops it. */
  onResize: (f: () => void) => () => void;
}

const INPUTS = ["wheel", "touchstart", "keydown", "pointerdown"];
/** Browsers round positions. */
const SAME = 2;

/** Shows the target now and holds it there until `end`, which shows it a last time, or `stop`, which does not. */
export function hold(v: View): { end: () => void; stop: () => void } {
  let target: Placed | null = null;
  /** The target's place in the window, and in the document, when the page last put it there. */
  let top = 0;
  let at = 0;
  let held = true;
  const show = () => {
    target = v.show();
    if (!target) return;
    top = target.getBoundingClientRect().top;
    at = top + v.scrollY();
  };
  const scrolled = () => {
    if (!target) return;
    const now = target.getBoundingClientRect().top;
    if (Math.abs(now - top) <= SAME) return;
    // The target moved in the window. If it also moved in the document, something above it changed size; if not, the reader scrolled.
    if (Math.abs(now + v.scrollY() - at) > SAME) show();
    else stop();
  };
  const stop = () => {
    held = false;
    unwatch();
    v.events.removeEventListener("scroll", scrolled);
    for (const i of INPUTS) v.events.removeEventListener(i, stop, true);
  };
  show();
  const unwatch = v.onResize(show);
  v.events.addEventListener("scroll", scrolled);
  for (const i of INPUTS) v.events.addEventListener(i, stop, { capture: true, passive: true });
  return {
    end: () => {
      if (held) show();
      stop();
    },
    stop,
  };
}
