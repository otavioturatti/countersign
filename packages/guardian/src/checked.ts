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
 *
 * Eight transactions can be cut off midway, and one part is enough: where
 * another guardian gave the part of the same slot, the authority opens that
 * transfer. So a guardian with any part in owes what a delivery owes
 * (gaveParts), above all the reveal at the notice date; the slots go from the
 * last to the first, since the transfers take the first ones; and a guardian
 * does not begin close to the expiry (CHECKED_DELIVERY_MARGIN).
 */

import { ContractError, type TxResult, type Warrant, type WarrantApi } from "@warrant/chain";
import { CHECKED_DELIVERY_MARGIN, H, MAX_ITEMS, blindedPoints, makePart, mul, pointToBytes, verifyPart, wrongPoints, type ScopeItem } from "@warrant/core";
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

/** Whether guardian `g` gave anything of warrant `id`: its delivery, or at least one part the contract accepted. */
export async function gaveParts(chain: Pick<WarrantApi, "checkedDelivery">, id: number, w: Pick<Warrant, "approvals" | "delivered">, g: number): Promise<boolean> {
  return w.delivered.includes(g) || (w.approvals.includes(g) && ((await chain.checkedDelivery(id, g))?.parts.length ?? 0) > 0);
}

/** Whether a checked delivery that has not begun should not begin any more. */
export const tooLateToBegin = (now: number, expiresAt: number): boolean => now > expiresAt - CHECKED_DELIVERY_MARGIN;

export function tooLateError(id: number, expiresAt: number, what: string): Error {
  const at = new Date(expiresAt * 1000).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "");
  return new Error(
    `warrant ${id} expires at ${at} UTC, less than ${CHECKED_DELIVERY_MARGIN} s from now (ledger clock): a checked delivery is ${MAX_ITEMS} transactions, and the expiry could cut it off halfway. Nothing was ${what}. The authority can open the warrant again with a later expiry`,
  );
}

export interface PartsInput {
  id: number;
  expiresAt: number;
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
 * one transaction each, from the last slot to the first. A run that stopped midway goes on from there: the
 * contract keeps the accepted slots. Returns the last transaction, or null
 * when nothing was left to post.
 */
export async function deliverParts(chain: Pick<WarrantApi, "checkedDelivery" | "deliverItem" | "now">, o: PartsInput): Promise<TxResult | null> {
  const wrong = wrongPoints(o.scope.items, o.scope.salt, o.points);
  if (wrong.length > 0) {
    throw new Error(`refusing to deliver warrant ${o.id}: blinded point(s) ${wrong.map((j) => j + 1).join(", ")} on the network are not the ones of the sealed scope. Nothing was delivered. Tell the operator`);
  }
  const mine = blindedPoints(o.scope.items, o.scope.salt);
  const Ki = pointToBytes(mul(o.share, H));
  const have = new Set(((await chain.checkedDelivery(o.id, o.index))?.parts ?? []).map((p) => p.slot));
  if (have.size === 0 && tooLateToBegin(await chain.now(), o.expiresAt)) throw tooLateError(o.id, o.expiresAt, "posted");
  let last: TxResult | null = null;
  for (let slot = MAX_ITEMS - 1; slot >= 0; slot -= 1) {
    if (have.has(slot)) continue;
    const b = mine[slot]!;
    const part = makePart(o.index, o.share, b, o.authorityKey, o.instanceBytes, o.id, slot);
    if (!verifyPart(part, o.index, Ki, b, o.authorityKey, o.instanceBytes, o.id, slot)) throw new Error("internal error: a delivery proof did not verify");
    try {
      last = await chain.deliverItem(o.signer, o.id, slot, part);
    } catch (err) {
      if (err instanceof ContractError && err.errorName === "Expired" && have.size > 0) {
        throw new Error(`warrant ${o.id} expired with ${have.size} of this guardian's ${MAX_ITEMS} parts accepted: the contract takes no more. What is in counts as a delivery: this guardian's npm run guardian -- next reveals the scope at the notice date`);
      }
      // Accepted before, by a transaction whose answer did not reach this computer.
      if (!(err instanceof ContractError && err.errorName === "AlreadyDelivered")) throw err;
    }
    have.add(slot);
    if (last) o.emit({ kind: "part-accepted", id: o.id, done: have.size, of: MAX_ITEMS, link: o.link(last) });
  }
  return last;
}
