/**
 * The authority's side of a checked warrant: the partials of every part the
 * contract accepted, decrypted and unblinded. The parts are public and were
 * verified on chain when they were posted; each is verified again here,
 * against the blinded points this authority's own scope and salt give.
 */

import type { WarrantApi } from "@warrant/chain";
import { blindedPoints, openPart, toHex, verifyPart, type Point, type ScopeItem } from "@warrant/core";

export interface OpenedParts {
  /** By guardian: how many transfers of the scope it gave a valid part for, and whether every part of it verifies. */
  deliveries: { guardian: number; items: number; proofsOk: boolean }[];
  /** partials[j]: k_i*R_e of the scope's item j, by guardian. */
  partials: Map<number, Point>[];
  /** invalid[j]: guardians whose part for item j does not verify here. */
  invalid: number[][];
}

export async function openParts(
  chain: Pick<WarrantApi, "checkedDelivery">,
  o: { id: number; guardians: readonly number[]; verification: readonly Uint8Array[]; instance: Uint8Array; a: bigint; A: Uint8Array; scope: { items: ScopeItem[]; salt: Uint8Array } },
): Promise<OpenedParts> {
  const mine = blindedPoints(o.scope.items, o.scope.salt);
  const out: OpenedParts = { deliveries: [], partials: o.scope.items.map(() => new Map<number, Point>()), invalid: o.scope.items.map(() => []) };
  for (const g of o.guardians) {
    const d = await chain.checkedDelivery(o.id, g);
    if (!d) continue;
    let items = 0;
    let proofsOk = true;
    for (const p of d.parts) {
      const b = mine[p.slot];
      const ok = b !== undefined && verifyPart(p, g, o.verification[g - 1]!, b, o.A, o.instance, o.id, p.slot);
      proofsOk &&= ok;
      if (p.slot >= o.scope.items.length) continue; // a dummy slot: it opens nothing
      if (!ok) {
        out.invalid[p.slot]!.push(g);
        continue;
      }
      items += 1;
      out.partials[p.slot]!.set(g, openPart(o.a, p, o.scope.salt, p.slot));
    }
    out.deliveries.push({ guardian: g, items, proofsOk });
  }
  return out;
}

/** What each guardian that delivered gave, for the evidence file: the bundle's commitment, or nothing for a checked warrant (its parts are on chain). */
export async function deliveryCommitments(chain: Pick<WarrantApi, "delivery">, id: number, guardians: readonly number[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const g of guardians) {
    const d = await chain.delivery(id, g);
    if (d) out[String(g)] = toHex(d.bundleHash);
  }
  return out;
}
