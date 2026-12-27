import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  H,
  MAX_ITEMS,
  N,
  blindedPoints,
  blindingScalar,
  checkedPartCtx,
  deliverPartial,
  deliveryProofToBytes,
  fromHex,
  lagrangeAtZero,
  makePart,
  mul,
  openPart,
  pointFromBytes,
  pointHex,
  pointToBytes,
  scalarHex,
  toHex,
  verifyDelivery,
  verifyPart,
  wrongPoints,
  type ScopeItem,
} from "../src/index.js";
import { seededScalars } from "./helpers.js";

const V = JSON.parse(readFileSync(new URL("./vectors/checked-v1.json", import.meta.url), "utf8")) as {
  salt: string;
  rE: string[];
  blinding: string[];
  points: string[];
  instance: string;
  cases: { name: string; valid: boolean; warrant: number; slot: number; index: number; Ki: string; B: string; A: string; u: string; v: string; proof: string }[];
};

const rng = seededScalars("checked.test");
const instance = new Uint8Array(88).fill(7);
const salt = new Uint8Array(32).fill(9);
const items = (n: number): ScopeItem[] => Array.from({ length: n }, (_, i) => ({ event: { txHash: new Uint8Array(32).fill(i + 1), eventIndex: i }, rE: pointToBytes(mul(rng(), H)) }));

test("the shared vectors (also checked by contracts/warrant): blinding scalars, points and parts", () => {
  const s = fromHex(V.salt);
  const scope = V.rE.map((r, i) => ({ event: { txHash: new Uint8Array(32), eventIndex: i }, rE: fromHex(r) }));
  assert.deepEqual(V.blinding, Array.from({ length: MAX_ITEMS }, (_, j) => scalarHex(blindingScalar(s, j))));
  assert.deepEqual(blindedPoints(scope, s).map(toHex), V.points);
  assert.ok(V.cases.some((c) => c.valid) && V.cases.some((c) => !c.valid));
  for (const c of V.cases) {
    const part = { u: fromHex(c.u), v: fromHex(c.v), proof: fromHex(c.proof) };
    assert.equal(verifyPart(part, c.index, fromHex(c.Ki), fromHex(c.B), fromHex(c.A), fromHex(V.instance), c.warrant, c.slot), c.valid, c.name);
  }
});

test("always eight points: b_j times R_e for an item, b_j times H for a dummy", () => {
  for (const n of [0, 1, 3, MAX_ITEMS]) {
    const its = items(n);
    const ps = blindedPoints(its, salt);
    assert.equal(ps.length, MAX_ITEMS);
    ps.forEach((p, j) => assert.equal(toHex(p), pointHex(mul(blindingScalar(salt, j), its[j] ? pointFromBytes(its[j]!.rE) : H))));
    assert.equal(new Set(ps.map(toHex)).size, MAX_ITEMS);
  }
  assert.throws(() => blindedPoints(items(MAX_ITEMS + 1), salt), /at most 8/);
  assert.throws(() => blindedPoints(items(1), new Uint8Array(31)), /32 bytes/);
});

test("wrongPoints names each slot that the scope and the salt do not give", () => {
  const its = items(2);
  const ps = blindedPoints(its, salt);
  assert.deepEqual(wrongPoints(its, salt, ps), []);
  const other = pointToBytes(mul(5n, H));
  assert.deepEqual(wrongPoints(its, salt, ps.map((p, j) => (j === 1 || j === 6 ? other : p))), [1, 6]);
  assert.deepEqual(wrongPoints(its, salt, [ps[1]!, ps[0]!, ...ps.slice(2)]), [0, 1]);
  assert.deepEqual(wrongPoints(its, salt, ps.slice(0, 7)), [7]);
  assert.deepEqual(wrongPoints(its, salt, [...ps, other]), [8]);
  assert.deepEqual(wrongPoints([{ ...its[0]!, rE: new Uint8Array(64) }, its[1]!], salt, ps), [0], "an R_e that is no point matches nothing");
  // (1, 1) is not on the curve; contracts/warrant/src/test/checked.rs has the same point and finds the same.
  const off = new Uint8Array(64);
  off[31] = 1;
  off[63] = 1;
  const forged = [{ ...its[0]!, rE: off }, its[1]!];
  assert.throws(() => blindedPoints(forged, salt), /curve/);
  const same = pointToBytes(mul(blindingScalar(salt, 0), pointFromBytes(off)));
  assert.deepEqual(wrongPoints(forged, salt, ps.map((p, j) => (j === 0 ? same : p))), [0], "not even the point its own arithmetic gives");
});

test("two guardians' parts open k times R_e; one part, or the blinded sum, does not", () => {
  const k = rng();
  const r = rng();
  const shares = [1, 2, 3].map((i) => (k + BigInt(i) * r) % N);
  const a = rng();
  const A = pointToBytes(mul(a, H));
  const its = items(2);
  const ps = blindedPoints(its, salt);
  for (let j = 0; j < 2; j += 1) {
    const D = [1, 3].map((i) => {
      const part = makePart(i, shares[i - 1]!, ps[j]!, A, instance, 4, j);
      assert.ok(verifyPart(part, i, pointToBytes(mul(shares[i - 1]!, H)), ps[j]!, A, instance, 4, j));
      return openPart(a, part, salt, j);
    });
    const l = lagrangeAtZero([1, 3]);
    const S = mul(l.get(1)!, D[0]!).add(mul(l.get(3)!, D[1]!));
    assert.equal(pointHex(S), pointHex(mul(k, pointFromBytes(its[j]!.rE))));
    assert.notEqual(pointHex(D[0]!), pointHex(S));
  }
});

test("a part is bound to its guardian, slot, point, warrant, instance and authority, and to its own domain", () => {
  const share = rng();
  const Ki = pointToBytes(mul(share, H));
  const A = pointToBytes(mul(rng(), H));
  const ps = blindedPoints(items(1), salt);
  const part = makePart(2, share, ps[0]!, A, instance, 4, 0);
  assert.ok(verifyPart(part, 2, Ki, ps[0]!, A, instance, 4, 0));
  assert.ok(!verifyPart(part, 1, Ki, ps[0]!, A, instance, 4, 0));
  assert.ok(!verifyPart(part, 2, Ki, ps[1]!, A, instance, 4, 0));
  assert.ok(!verifyPart(part, 2, Ki, ps[0]!, A, instance, 5, 0));
  assert.ok(!verifyPart(part, 2, Ki, ps[0]!, A, instance, 4, 1));
  assert.ok(!verifyPart(part, 2, Ki, ps[0]!, Ki, instance, 4, 0));
  assert.ok(!verifyPart(part, 2, Ki, ps[0]!, A, new Uint8Array(88).fill(8), 4, 0));
  assert.ok(!verifyPart({ ...part, u: new Uint8Array(64) }, 2, Ki, ps[0]!, A, instance, 4, 0), "a point that does not decode is refused, not thrown");
  // The proof of an ordinary delivery over the same context does not pass as a part.
  const ctx = checkedPartCtx(instance, 4, 0, ps[0]!);
  const d = deliverPartial(2, share, pointFromBytes(ps[0]!), pointFromBytes(A), ctx);
  assert.ok(verifyDelivery(d, pointFromBytes(Ki), pointFromBytes(ps[0]!), pointFromBytes(A), ctx));
  assert.ok(!verifyPart({ u: pointToBytes(d.U), v: pointToBytes(d.V), proof: deliveryProofToBytes(d.proof) }, 2, Ki, ps[0]!, A, instance, 4, 0));
});
