/**
 * "Open one transfer yourself": the part of the page where the visitor plays
 * the court and two guardians. The cryptography is the product's own, run in
 * the page: these tests check that two parts open the named transfer, that
 * one part or another transfer does not open, and that the page says so.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { verifyDelivery } from "../../packages/core/src/delivery.js";
import { useDocument } from "../src/dom.js";
import { PAGE_PATH } from "../src/paths.js";
import { REAL_WARRANT, RUNS } from "../src/runs.js";
import { loadArchive } from "../src/snapshot-cli.js";
import { newTrial, type Cheat, type Movement, type Trial } from "../src/trial.js";
import { mountTrial } from "../src/trial-view.js";

import { FakeDocument, type FakeElement } from "./fake-dom.js";

const MOVES: Movement[] = [
  { from: "Ana", to: "Bruno", amount: 12_500_000_000n, before: 90_000_000_000n },
  { from: "Clara", to: "Davi", amount: 1n, before: 30_000_000n },
  { from: "Elisa", to: "Ana", amount: 0n, before: 5n },
];

test("any two guardians open exactly the named transfer: its amount and the sender's balance after it", () => {
  for (const [named, pair] of [[0, [1, 2]], [1, [3, 1]], [2, [2, 3]]] as const) {
    const t = newTrial(MOVES);
    t.name(named);
    for (const g of pair) assert.equal(t.deliver(g), true, `guardian ${g}'s proof checks`);
    assert.deepEqual(t.attempt(named), { ok: true, amount: MOVES[named]!.amount, balance: MOVES[named]!.before - MOVES[named]!.amount });
  }
});

test("one part opens nothing, and the two parts of the named transfer open no other", () => {
  const t = newTrial(MOVES);
  t.name(0);
  assert.deepEqual(t.attempt(0), { ok: false }, "no part at all");
  t.deliver(2);
  assert.deepEqual(t.attempt(0), { ok: false }, "one part");
  t.deliver(3);
  assert.equal(t.attempt(0).ok, true);
  assert.deepEqual([t.attempt(1), t.attempt(2)], [{ ok: false }, { ok: false }]);
});

test("a guardian delivers only on a warrant, and only once; a warrant names one transfer", () => {
  const t = newTrial(MOVES);
  assert.throws(() => t.deliver(1), /no warrant/);
  t.name(1);
  assert.throws(() => t.name(0), /already/);
  t.deliver(1);
  assert.throws(() => t.deliver(1), /already/);
  assert.throws(() => t.deliver(4), /no guardian 4/);
  assert.deepEqual(t.delivered(), [1]);
});

test("each cheat of each guardian is refused, nothing is kept, and the same guardian can then approve and open the right amount", () => {
  for (const g of [1, 2, 3]) {
    for (const cheat of ["other", "invented"] as const) {
      const t = newTrial(MOVES);
      assert.throws(() => t.cheat(g, cheat), /no warrant/);
      t.name(0);
      assert.deepEqual(t.cheat(g, cheat), { accepted: false, madeFor: cheat === "other" ? 1 : null }, `guardian ${g}, ${cheat}`);
      assert.deepEqual(t.delivered(), []);
      const second = (g % 3) + 1;
      t.deliver(second);
      assert.equal(t.cheat(g, cheat).accepted, false, "with another guardian's part already in");
      assert.deepEqual(t.delivered(), [second]);
      assert.deepEqual(t.attempt(0), { ok: false }, "a refused part does not make two");
      assert.throws(() => t.cheat(second, cheat), /already/);
      assert.equal(t.deliver(g), true);
      assert.deepEqual(t.attempt(0), { ok: true, amount: MOVES[0]!.amount, balance: MOVES[0]!.before - MOVES[0]!.amount });
    }
  }
});

test("a cheat's answer is the answer of the check an honest part goes through, against the same guardian's key and the same transfer", () => {
  const calls: { args: Parameters<typeof verifyDelivery>; ok: boolean }[] = [];
  const t = newTrial(MOVES, (...args) => {
    const ok = verifyDelivery(...args);
    calls.push({ args, ok });
    return ok;
  });
  t.name(2);
  t.cheat(1, "other");
  t.cheat(1, "invented");
  t.deliver(1);
  // The other transfer's part is checked twice: it is a true part for that transfer, and refused for the named one.
  assert.deepEqual(calls.map((c) => c.ok), [true, false, false, true]);
  const [forOther, other, invented, honest] = calls.map((c) => c.args) as [Parameters<typeof verifyDelivery>, ...Parameters<typeof verifyDelivery>[]];
  assert.equal(forOther[0], other![0], "one part, two checks");
  assert.ok(!forOther[2].equals(honest![2]));
  for (const c of [other!, invented!]) {
    assert.ok(c[1].equals(honest![1]) && c[2].equals(honest![2]) && c[3].equals(honest![3]));
    assert.deepEqual(c[4], honest![4]);
  }
  const lax = newTrial(MOVES, () => true);
  lax.name(0);
  for (const cheat of ["other", "invented"] as const) assert.equal(lax.cheat(1, cheat).accepted, true, "a check that says yes is reported as a yes");
  assert.deepEqual(lax.delivered(), [], "and even then the part is not kept");
});

test("the page walks the visitor through it: name, one part, two parts, the others stay closed, start again", () => {
  const doc = new FakeDocument();
  useDocument(doc as unknown as Document);
  const body = doc.createElement("div");
  doc.body.appendChild(body);
  let made = 0;
  mountTrial(body as unknown as HTMLElement, () => (made++, newTrial(MOVES)));
  const text = () => body.textContent;
  const button = (label: RegExp): FakeElement => {
    const b = body.all().find((e) => e.tagName === "button" && label.test(e.getAttribute("aria-label") ?? e.textContent));
    assert.ok(b, `no button ${label} in: ${text()}`);
    return b;
  };

  assert.match(text(), /Step 1 of 3/);
  assert.doesNotMatch(text(), /1,250\.00/, "no amount is shown before it is opened");
  button(/Name transfer 1/).click();
  assert.match(text(), /Step 2 of 3/);
  button(/Approve as guardian 1/).click();
  assert.match(text(), /opens nothing/);
  assert.doesNotMatch(text(), /1,250\.00/);
  button(/Approve as guardian 3/).click();
  assert.match(text(), /Step 3 of 3/);
  assert.match(text(), /1,250\.00/);
  assert.match(text(), /balance right after it, 7,750\.00/);
  const real = () => body.byClass("try-real").map((x) => x.all().find((y) => y.tagName === "a")!.getAttribute("href"));
  assert.deepEqual(real(), [`#w-${REAL_WARRANT.contract}-2`]);
  button(/Try the other transfers/).click();
  assert.equal(body.byClass("try-still").length, MOVES.length - 1);
  assert.match(text(), /Two guardians who agree to cheat/);
  assert.deepEqual(real(), [`#w-${REAL_WARRANT.contract}-2`]);
  button(/Start again/).click();
  assert.equal(made, 2);
  assert.match(text(), /Step 1 of 3/);
});

/** The section drawn over a trial, with its buttons by label. */
function drawn(make: () => Trial) {
  const doc = new FakeDocument();
  useDocument(doc as unknown as Document);
  const body = doc.createElement("div");
  mountTrial(body as unknown as HTMLElement, make);
  const find = (label: RegExp) => body.all().find((e) => e.tagName === "button" && label.test(e.getAttribute("aria-label") ?? e.textContent));
  const press = (label: RegExp): void => {
    const b = find(label);
    assert.ok(b, `no button ${label} in: ${body.textContent}`);
    b.click();
  };
  return { body, find, press, seal: () => body.byClass("seal")[0]!.textContent, answer: () => body.byClass("try-answer").map((x) => x.textContent) };
}

test("the page lets the visitor cheat as a guardian, shows the refusal, and the honest path goes on from there", () => {
  const p = drawn(() => newTrial(MOVES));
  assert.equal(p.find(/another transfer|Make a part up/), undefined, "no cheating before a warrant");
  p.press(/Name transfer 1/);
  assert.match(p.body.textContent, /Or try to cheat/);
  assert.deepEqual(p.answer(), []);
  const before = p.seal();
  p.press(/Send the part of another transfer/);
  assert.match(p.answer()[0]!, /^Refused\. .*true part for transfer 2.*not for transfer 1/);
  p.press(/Make a part up/);
  assert.equal(p.answer().length, 1);
  assert.match(p.answer()[0]!, /^Refused\. .*random number/);
  assert.equal(p.seal(), before, "the seal does not move");
  const link = p.body.byClass("try-answer")[0]!.all().find((x) => x.tagName === "a")!.getAttribute("href");
  assert.equal(link, `#refused-${RUNS.find((r) => r.refusedCase)!.contract}`);
  assert.ok(readFileSync(PAGE_PATH, "utf8").includes(`href="${link}"`), "the refusal the top of the page links to");
  p.press(/Approve as guardian 1/);
  assert.deepEqual(p.answer(), [], "the refusal goes once the visitor moves on");
  p.press(/Make a part up/);
  assert.match(p.answer()[0]!, /Guardian 2/, "guardian 1 has approved: the next one cheats");
  assert.doesNotMatch(p.body.textContent, /1,250\.00/);
  p.press(/Approve as guardian 2/);
  assert.match(p.body.textContent, /1,250\.00/);
  assert.equal(p.find(/another transfer|Make a part up/), undefined);
});

test("the page says refused only when the check refused: a check that accepts a wrong part is shown as accepting it", () => {
  for (const [label, cheat] of [[/Send the part of another transfer/, "other"], [/Make a part up/, "invented"]] as [RegExp, Cheat][]) {
    const p = drawn(() => newTrial(MOVES, () => true));
    p.press(/Name transfer 1/);
    p.press(label);
    assert.match(p.answer()[0]!, /^Accepted\. .*should never happen/, cheat);
    assert.doesNotMatch(p.answer()[0]!, /refused/i);
  }
});

test("the warrant the end of it points to is the archive's: one transfer, opened by the two deliveries it names", () => {
  const w = loadArchive()!.reference.record!;
  assert.equal(w.contract, REAL_WARRANT.contract);
  const real = w.snapshot!.warrants.find((x) => x.id === REAL_WARRANT.id)!;
  assert.deepEqual(real.deliveries.map((d) => d.guardian).sort(), [...REAL_WARRANT.guardians]);
  assert.equal(real.scope!.items.length, 1);
  assert.equal(real.status.state, "Published");
});

test("a browser that cannot run it gets a sentence, not a broken page", () => {
  const doc = new FakeDocument();
  useDocument(doc as unknown as Document);
  const body = doc.createElement("div");
  mountTrial(body as unknown as HTMLElement, () => {
    throw new Error("no random numbers");
  });
  assert.match(body.textContent, /could not run in this browser \(no random numbers\)/);
});

test("site/index.html has the section, says what is real in it, and links to it from the top", () => {
  const html = readFileSync(PAGE_PATH, "utf8");
  assert.match(html, /id="try-body"/);
  assert.match(html, /href="#try"/);
  assert.match(html, /Nothing here touches the chain/);
});
