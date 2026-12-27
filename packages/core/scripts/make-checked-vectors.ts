/**
 * Writes test/vectors/checked-v1.json: deterministic checked deliveries,
 * checked by the TypeScript tests and by contracts/warrant (vectors.rs).
 *
 *   npx tsx packages/core/scripts/make-checked-vectors.ts
 */
import { writeFileSync } from "node:fs";

import { H, MAX_ITEMS, blindedPoints, blindingScalar, makePart, mul, pointFromBytes, pointHex, pointToBytes, scalarHex, scalarToBytes, toHex } from "../src/index.js";
import { seededScalars } from "../test/helpers.js";

const rng = seededScalars("warrant/checked-v1");
const salt = scalarToBytes(rng());
const rE = Array.from({ length: 3 }, () => pointToBytes(mul(rng(), H)));
const points = blindedPoints(rE.map((r, i) => ({ event: { txHash: new Uint8Array(32), eventIndex: i }, rE: r })), salt);
const instance = new Uint8Array(88).map((_, i) => i);
const share = rng();
const Ki = mul(share, H);
const A = mul(rng(), H);
const warrant = 5;
const index = 2;
const flip = (h: string, at: number) => h.slice(0, at) + (parseInt(h[at]!, 16) ^ 1).toString(16) + h.slice(at + 1);
const part = (slot: number) => {
  const p = makePart(index, share, points[slot]!, pointToBytes(A), instance, warrant, slot, rng);
  return { warrant, slot, index, Ki: pointHex(Ki), B: toHex(points[slot]!), A: pointHex(A), u: toHex(p.u), v: toHex(p.v), proof: toHex(p.proof) };
};
const real = part(1);
const dummy = part(MAX_ITEMS - 1);
const cases = [
  { name: "valid, a real slot", valid: true, ...real },
  { name: "valid, a dummy slot", valid: true, ...dummy },
  { name: "another slot", valid: false, ...real, slot: 0 },
  { name: "another slot's point", valid: false, ...real, B: dummy.B },
  { name: "another warrant", valid: false, ...real, warrant: 6 },
  { name: "another guardian index", valid: false, ...real, index: 3 },
  { name: "another authority", valid: false, ...real, A: pointHex(A.add(H)) },
  { name: "V + H", valid: false, ...real, v: pointHex(pointFromBytes(Buffer.from(real.v, "hex")).add(H)) },
  { name: "flipped z1 bit", valid: false, ...real, proof: flip(real.proof, 95) },
];
const out = {
  note: "Deterministic vectors (seed warrant/checked-v1). blinding[j] = hash_to_field(salt || be32(j)), DST WARRANT-BLIND-grumpkin-SHA256-v1; points[j] = blinding[j] * rE[j], or * H past the items. The proof's context is instance || be32(warrant) || be32(slot) || B || be32(index).",
  salt: toHex(salt),
  rE: rE.map(toHex),
  blinding: points.map((_, j) => scalarHex(blindingScalar(salt, j))),
  points: points.map(toHex),
  instance: toHex(instance),
  cases,
};
writeFileSync(new URL("../test/vectors/checked-v1.json", import.meta.url), `${JSON.stringify(out, null, 2)}\n`);
console.log(`wrote ${cases.length} checked delivery vectors`);
