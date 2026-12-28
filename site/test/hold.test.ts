/**
 * A link straight to a part of the page: the part stays where the reader
 * found it while what is above it grows, and a reader who has moved on is
 * never taken back. The window here is a fake with one target in it.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { hold } from "../src/hold.js";

/** A window whose target is at `at` in the document; `scrolled` and `grown` tell the page, as a browser does. */
function fakeWindow() {
  const events = new EventTarget();
  const w = { at: 1000, y: 0, jumps: 0, resize: () => {}, watching: true };
  const target = { getBoundingClientRect: () => ({ top: w.at - w.y }) };
  const scrolled = () => void events.dispatchEvent(new Event("scroll"));
  return {
    w,
    fire: (type: string) => void events.dispatchEvent(new Event(type)),
    /** The browser moves the page, with no other event: a scroll bar, or the search in the page. */
    scrollTo: (y: number) => ((w.y = y), scrolled()),
    /** What is above the target grows by `by`. */
    grow: (by: number) => ((w.at += by), w.watching && w.resize()),
    scrolled,
    view: {
      events,
      scrollY: () => w.y,
      show: () => ((w.y = w.at - 16), (w.jumps += 1), target),
      onResize: (f: () => void) => ((w.resize = f), () => void (w.watching = false)),
    },
  };
}
const top = (w: { at: number; y: number }) => w.at - w.y;

for (const input of ["wheel", "touchstart", "keydown", "pointerdown"]) {
  test(`a reader who has moved on is not taken back when the reading ends: ${input}`, () => {
    const f = fakeWindow();
    const held = hold(f.view);
    f.scrolled(); // the page's own scroll, told late
    f.fire(input);
    f.scrollTo(3000);
    f.grow(200);
    held.end();
    assert.deepEqual([f.w.y, f.w.jumps], [3000, 1]);
  });
}

test("a scroll with no input the page can see, a scroll bar's, counts as the reader's", () => {
  const f = fakeWindow();
  const held = hold(f.view);
  f.scrollTo(3000);
  f.grow(200);
  held.end();
  assert.deepEqual([f.w.y, f.w.jumps], [3000, 1]);
});

test("while nobody touches the page the target stays in its place, and the page's own scrolls are not taken for the reader's", () => {
  const f = fakeWindow();
  const held = hold(f.view);
  f.scrolled();
  for (const by of [86, 101, 418]) {
    f.grow(by);
    assert.equal(top(f.w), 16);
    f.scrolled();
  }
  // The browser moves the page itself when something above changes size: that is not the reader either.
  f.w.at += 50;
  f.scrollTo(f.w.y + 40);
  assert.equal(top(f.w), 16);
  f.w.at += 30; // grown and not told
  held.end();
  assert.equal(top(f.w), 16);
});

test("once the reading has ended, or another link was followed, nothing moves the page any more", () => {
  const f = fakeWindow();
  hold(f.view).end();
  const { y, jumps } = f.w;
  f.grow(500);
  f.scrolled();
  assert.deepEqual([f.w.y, f.w.jumps], [y, jumps]);
  const g = fakeWindow();
  const held = hold(g.view);
  held.stop();
  g.grow(500);
  held.end();
  assert.equal(g.w.jumps, 1);
});
