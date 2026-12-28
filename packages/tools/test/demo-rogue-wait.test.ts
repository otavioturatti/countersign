/**
 * Guardian 2 of `npm run demo` (src/demo/rogue-guardian.ts) waits for the
 * second approval before it delivers. It waits no longer than the warrant
 * allows: once the ledger clock passes expires_at the contract takes no vote
 * and no delivery, so the process stops with an error instead of hanging for
 * the rest of its --wait (a judge's run on a slow computer, Dec 23).
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { blindedPoints, instanceCtx, mul, networkId, pointFromBytes, pointToBytes, openDelivery, deliveryProofFromBytes, H, makePart, verifyPart } from "@warrant/core";

import { syntheticTransfer } from "../../chain/testing/memory.js";
import { rogueWaitStep, wrongPart } from "../src/demo/rogue.js";

const w = (o: Partial<{ decision: "Pending" | "Approved" | "Rejected"; delivered: number[]; expiresAt: number }> = {}) => ({ decision: "Pending" as const, delivered: [], expiresAt: 1_000, ...o });

test("guardian 2 waits while the warrant is pending and in its window, delivers once it is approved", () => {
  assert.equal(rogueWaitStep(7, w(), 2, 900, false), "wait");
  assert.equal(rogueWaitStep(7, w({ decision: "Approved" }), 2, 1_000, false), "approved");
  assert.equal(rogueWaitStep(7, w({ decision: "Approved", delivered: [2] }), 2, 5_000, true), "delivered");
});

test("guardian 2 stops waiting when the ledger clock passes expires_at, with an error that says so", () => {
  assert.throws(() => rogueWaitStep(7, w(), 2, 1_001, false), /warrant 7 expired at 1970-01-01 00:16:40 UTC \(ledger clock\)/);
  assert.throws(() => rogueWaitStep(7, w({ decision: "Approved", delivered: [1] }), 2, 1_001, false), /warrant 7 expired/, "approved, but too late to deliver");
});

test("guardian 2 stops on a rejection and at the end of its own --wait", () => {
  assert.throws(() => rogueWaitStep(7, w({ decision: "Rejected" }), 2, 900, false), /warrant 7 was rejected/);
  assert.throws(() => rogueWaitStep(7, w(), 2, 900, true), /warrant 7 was not approved within --wait/);
});

test("the wrong part guardian 2 posts on a checked warrant is a real partial of the other transfer, and the check of the contract refuses it", () => {
  const K = mul(777n, H);
  const [t1, t2] = [syntheticTransfer(K, 1n, 5n), syntheticTransfer(K, 2n, 5n)];
  const share = 123_456_789n;
  const a = 987_654_321n;
  const A = mul(a, H);
  const inst = instanceCtx(networkId("Test SDF Network ; September 2015"), "CDIHT3EWGS3M2MQBHK4P2DOPKQBUTIB3Q4TYN5QMJPPEELPBTWX3OMVQ");
  const point = blindedPoints([{ event: t1.event, rE: pointToBytes(t1.transfer.rE) }], new Uint8Array(32).fill(7))[0]!;
  const Ki = pointToBytes(mul(share, H));
  const check = (p: ReturnType<typeof makePart>) => verifyPart(p, 2, Ki, point, pointToBytes(A), inst, 1, 0);
  const wrong = wrongPart({ index: 2, share, authorityKey: A, instanceBytes: inst, warrant: 1, smuggle: t2 }, 0);
  assert.equal(check(makePart(2, share, point, pointToBytes(A), inst, 1, 0)), true, "its right part passes");
  assert.equal(check(wrong), false);
  const opened = openDelivery(a, { index: 2, U: pointFromBytes(wrong.u), V: pointFromBytes(wrong.v), proof: deliveryProofFromBytes(wrong.proof) });
  assert.ok(opened.equals(mul(share, t2.transfer.rE)), "it is what the authority would need of transfer 2 from this guardian");
});
