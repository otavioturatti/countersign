/**
 * Checked deliveries (contracts/warrant/src/checked.rs): the contract
 * verifies a guardian's part when it is posted, and the transfers the warrant
 * names stay sealed until the notice date.
 *
 * The authority publishes MAX_ITEMS blinded points with the warrant:
 *
 *   B_j = b_j·R_e,j  for item j of the scope,   B_j = b_j·H  past them,
 *   b_j = hash_to_field(salt || be32(j))   (RFC 9380, section 5.2:
 *         expand_message_xmd SHA-256, L = 48, modulo n, DST = BLIND_DST)
 *
 * `salt` is the scope's 32 random bytes, so only who holds the sealed scope
 * tells which transfers, or how many, the points stand for. Guardian i posts
 * U = t·H, V = k_i·B_j + t·A with the proof of delivery.ts over B_j, under its
 * own domain. The authority has k_i·B_j = V − a·U, hence k_i·R_e,j after b_j^-1.
 *
 * A blinded base point and a Chaum-Pedersen style proof are standard tools.
 */

import { hash_to_field } from "@noble/curves/abstract/hash-to-curve";
import { sha256 } from "@noble/hashes/sha2";

import { deliverPartial, deliveryProofFromBytes, deliveryProofToBytes, verifyDelivery } from "./delivery.js";
import { H, N, ScalarField, mul, pointFromBytes, pointToBytes, secureScalar, type Point, type ScalarSource } from "./group.js";
import { MAX_ITEMS, be32, concat, type ScopeItem } from "./wire.js";

export const BLIND_DST = "WARRANT-BLIND-grumpkin-SHA256-v1";
export const CHECKED_DELIVERY_DOMAIN = "WARRANT_CHECKED_DELIVERY_V1";

/** One part as the contract keeps it: the encrypted k_i·B_j and its 80-byte proof. */
export interface CheckedPart {
  u: Uint8Array;
  v: Uint8Array;
  proof: Uint8Array;
}

/** b_j: whoever knows the salt computes it; it stays secret as long as the scope does. */
export function blindingScalar(salt: Uint8Array, slot: number): bigint {
  if (salt.length !== 32) throw new Error("the salt of a scope is 32 bytes");
  return hash_to_field(concat(salt, be32(slot)), 1, { DST: BLIND_DST, p: N, m: 1, k: 128, expand: "xmd", hash: sha256 })[0]![0]!;
}

function blinded(item: ScopeItem | undefined, salt: Uint8Array, slot: number): Uint8Array {
  return pointToBytes(mul(blindingScalar(salt, slot), item ? pointFromBytes(item.rE) : H));
}

/** The MAX_ITEMS points of a warrant over `items`. Throws on more items, or on an R_e that is not a point. */
export function blindedPoints(items: readonly ScopeItem[], salt: Uint8Array): Uint8Array[] {
  if (items.length > MAX_ITEMS) throw new Error(`a warrant covers at most ${MAX_ITEMS} events`);
  return Array.from({ length: MAX_ITEMS }, (_, j) => blinded(items[j], salt, j));
}

/** The slots whose point is not the one the scope and the salt give (missing and extra points included). Never throws on bad points. */
export function wrongPoints(items: readonly ScopeItem[], salt: Uint8Array, points: readonly Uint8Array[]): number[] {
  const out: number[] = [];
  for (let j = 0; j < Math.max(MAX_ITEMS, items.length, points.length); j += 1) {
    let want: Uint8Array | null = null;
    try {
      if (j < MAX_ITEMS) want = blinded(items[j], salt, j);
    } catch {
      want = null;
    }
    const have = points[j];
    if (!want || !have || have.length !== want.length || !want.every((x, i) => x === have[i])) out.push(j);
  }
  return out;
}

/** What a part's proof binds besides its points; delivery.ts appends the guardian's index. */
export function checkedPartCtx(instance: Uint8Array, warrant: number, slot: number, b: Uint8Array): Uint8Array {
  return concat(instance, be32(warrant), be32(slot), b);
}

/** Guardian side: k_i·B_j encrypted to the authority key A, with its proof. */
export function makePart(index: number, share: bigint, b: Uint8Array, A: Uint8Array, instance: Uint8Array, warrant: number, slot: number, rng: ScalarSource = secureScalar): CheckedPart {
  const d = deliverPartial(index, share, pointFromBytes(b), pointFromBytes(A), checkedPartCtx(instance, warrant, slot, b), rng, CHECKED_DELIVERY_DOMAIN);
  return { u: pointToBytes(d.U), v: pointToBytes(d.V), proof: deliveryProofToBytes(d.proof) };
}

/** Anyone: the check the contract makes when the part is posted. Never throws. */
export function verifyPart(p: CheckedPart, index: number, Ki: Uint8Array, b: Uint8Array, A: Uint8Array, instance: Uint8Array, warrant: number, slot: number): boolean {
  try {
    const d = { index, U: pointFromBytes(p.u), V: pointFromBytes(p.v), proof: deliveryProofFromBytes(p.proof) };
    return verifyDelivery(d, pointFromBytes(Ki), pointFromBytes(b), pointFromBytes(A), checkedPartCtx(instance, warrant, slot, b), CHECKED_DELIVERY_DOMAIN);
  } catch {
    return false;
  }
}

/** Authority side: k_i·R_e,j = b_j^-1·(V − a·U). */
export function openPart(a: bigint, p: Pick<CheckedPart, "u" | "v">, salt: Uint8Array, slot: number): Point {
  const blind = pointFromBytes(p.v).subtract(mul(a, pointFromBytes(p.u)));
  return mul(ScalarField.inv(blindingScalar(salt, slot)), blind);
}
