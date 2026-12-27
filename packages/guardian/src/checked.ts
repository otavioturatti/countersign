/**
 * A guardian's side of a checked warrant (contracts/warrant/src/checked.rs).
 *
 * The contract verifies each part against a blinded point the authority
 * published, and cannot tell which transfer the point stands for. Guardians
 * can: they hold the scope and its salt. So before approving, and again
 * before delivering, this computer recomputes the eight points and refuses
 * any difference. A part for a wrong point would be a partial of something
 * outside the warrant.
 *
 * The parts are made over the points computed here, never over the bytes the
 * RPC returned, and always for the eight slots: fewer would show how many
 * transfers the warrant names.
 */

import { ContractError, type TxResult, type WarrantApi } from "@warrant/chain";
import { H, MAX_ITEMS, blindedPoints, makePart, mul, pointToBytes, verifyPart, wrongPoints, type ScopeItem } from "@warrant/core";
import type { Keypair } from "@stellar/stellar-sdk";

import type { GuardianEvent } from "./messages.js";

export interface Scope {
  items: ScopeItem[];
  salt: Uint8Array;
}

/** The review's line on the blinded points: null for an ordinary warrant. `ok` only when all eight are the ones of the scope. */
export function pointsLine(points: Uint8Array[] | null, scope: Scope | null): { id: "points"; ok: boolean; en: string; pt: string } | null {
  if (!points) return null;
  if (!scope) {
    return {
      id: "points",
      ok: false,
      en: "blinded points: cannot be checked, because the sealed scope does not open",
      pt: "pontos cegados: não dá para conferir, porque o escopo lacrado não abre",
    };
  }
  const wrong = wrongPoints(scope.items, scope.salt, points);
  const list = wrong.map((j) => j + 1).join(", ");
  return wrong.length === 0
    ? {
        id: "points",
        ok: true,
        en: `blinded points: the ${MAX_ITEMS} the authority published are the ones of this scope; the contract checks your part against them when you deliver`,
        pt: `pontos cegados: os ${MAX_ITEMS} que a autoridade publicou são os deste escopo; o contrato confere a sua parte contra eles na hora da entrega`,
      }
    : {
        id: "points",
        ok: false,
        en: `blinded points: ${list} of ${MAX_ITEMS} do NOT match the sealed scope: a part for them would open something this warrant does not name. Reject it`,
        pt: `pontos cegados: ${list} de ${MAX_ITEMS} NÃO conferem com o escopo lacrado: uma parte para eles abriria algo que esta ordem não nomeia. Recuse`,
      };
}

export interface PartsInput {
  id: number;
  index: number;
  share: bigint;
  signer: Keypair;
  /** The authority's key of the review on this computer. */
  authorityKey: Uint8Array;
  instanceBytes: Uint8Array;
  scope: Scope;
  /** What the network shows for the warrant now. */
  points: Uint8Array[];
  link: (tx: TxResult) => string;
  emit: (e: GuardianEvent) => void;
}

/**
 * Posts this guardian's part for every slot the contract does not have yet,
 * one transaction each. A run that stopped midway goes on from there: the
 * contract keeps the accepted slots. Returns the last transaction, or null
 * when nothing was left to post.
 */
export async function deliverParts(chain: Pick<WarrantApi, "checkedDelivery" | "deliverItem">, o: PartsInput): Promise<TxResult | null> {
  const wrong = wrongPoints(o.scope.items, o.scope.salt, o.points);
  if (wrong.length > 0) {
    throw new Error(`refusing to deliver warrant ${o.id}: blinded point(s) ${wrong.map((j) => j + 1).join(", ")} on the network are not the ones of the sealed scope. Nothing was delivered. Tell the operator`);
  }
  const mine = blindedPoints(o.scope.items, o.scope.salt);
  const Ki = pointToBytes(mul(o.share, H));
  const have = new Set(((await chain.checkedDelivery(o.id, o.index))?.parts ?? []).map((p) => p.slot));
  let last: TxResult | null = null;
  for (const [slot, b] of mine.entries()) {
    if (have.has(slot)) continue;
    const part = makePart(o.index, o.share, b, o.authorityKey, o.instanceBytes, o.id, slot);
    if (!verifyPart(part, o.index, Ki, b, o.authorityKey, o.instanceBytes, o.id, slot)) throw new Error("internal error: a delivery proof did not verify");
    try {
      last = await chain.deliverItem(o.signer, o.id, slot, part);
    } catch (err) {
      // Accepted before, by a transaction whose answer did not reach this computer.
      if (!(err instanceof ContractError && err.errorName === "AlreadyDelivered")) throw err;
    }
    have.add(slot);
    if (last) o.emit({ kind: "part-accepted", id: o.id, done: have.size, of: MAX_ITEMS, link: o.link(last) });
  }
  return last;
}
