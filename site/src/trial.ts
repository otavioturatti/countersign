/**
 * What runs behind "Open one transfer yourself": the product's cryptography
 * in the visitor's browser. Three guardians run the key generation of
 * packages/core, the vendored SDK for OpenZeppelin's Confidential Tokens encrypts each transfer to that key as a
 * wallet does, each guardian seals its part to the authority with its proof,
 * and the authority combines the parts as `npm run authority -- result` does.
 * There is no contract and no ledger here, and the names are made up.
 *
 * The plaintext amounts are not kept: what the page shows as opened comes
 * from the decryption, and counts as opened only if it matches the
 * commitment inside the transfer.
 */

import { deliverPartial, openDelivery, verifyDelivery, type Delivery } from "../../packages/core/src/delivery.js";
import { deal, finalShare, groupKey, publicPart, verificationKey, type DkgParams } from "../../packages/core/src/dkg.js";
import { H, IDENTITY, mul, pointToBytes, secureScalar, type Point } from "../../packages/core/src/group.js";
import { openTransfer, opensCommitment } from "../../packages/core/src/open.js";
import { lagrangeAtZero } from "../../packages/core/src/threshold.js";
import { deliveryCtx } from "../../packages/core/src/wire.js";
import { buildTransferWitness } from "../../vendor/confidential-sdk/dist/witness/transfer.js";
import { generateKeys } from "../../vendor/confidential-sdk/dist/crypto/keys.js";
import { randomScalar, toHex32 } from "../../vendor/confidential-sdk/dist/crypto/field.js";

/** One made-up transfer, in units of 1e-7 as on Stellar. */
export interface Movement {
  from: string;
  to: string;
  amount: bigint;
  /** The sender's balance before it. */
  before: bigint;
}

export interface SealedTransfer {
  from: string;
  to: string;
  /** The encrypted amount, in hex: what the public sees. */
  sealed: string;
}

export type Attempt = { ok: true; amount: bigint; balance: bigint } | { ok: false };

/** A wrong part a dishonest guardian can send: its true part for another transfer, or one made without its share. */
export type Cheat = "other" | "invented";

export interface CheatAnswer {
  /** What the check answered for the named transfer. */
  accepted: boolean;
  /** "other": the transfer the part is a true part for, which the same check confirmed. */
  madeFor: number | null;
}

export interface Trial {
  transfers: readonly SealedTransfer[];
  /** The court names one transfer in a warrant. */
  name(transfer: number): void;
  named(): number | null;
  /** Guardian 1, 2 or 3 approves and seals its part to the authority; true when the part's proof checks. */
  deliver(guardian: number): boolean;
  /** Guardian 1, 2 or 3 sends a wrong part instead, through the same check as `deliver`. The part is never kept. */
  cheat(guardian: number, how: Cheat): CheatAnswer;
  delivered(): number[];
  /** Decrypts a transfer with the parts delivered so far, and checks the result against its commitment. */
  attempt(transfer: number): Attempt;
}

const GUARDIANS = [1, 2, 3];
const THRESHOLD = 2;

export function newTrial(movements: readonly Movement[], verify: typeof verifyDelivery = verifyDelivery): Trial {
  const instance = crypto.getRandomValues(new Uint8Array(64));
  const params: DkgParams = { n: GUARDIANS.length, t: THRESHOLD, ctx: instance };
  const dealings = GUARDIANS.map((j) => deal(j, params));
  const pub = dealings.map(publicPart);
  const shares = new Map(GUARDIANS.map((i) => [i, finalShare(i, params, pub, new Map(dealings.map((d) => [d.dealer, d.shares.get(i)!])))]));
  const K = groupKey(pub);
  // The authority's own key: the guardians' parts are sealed to it.
  const a = secureScalar();
  const A = mul(a, H);

  const events = movements.map((m, i) => {
    const w = buildTransferWitness({ keys: generateKeys(randomScalar()), v: m.before, r: randomScalar(), amount: m.amount, pvkB: generateKeys(randomScalar()).PVK, kAudR: K, kAudS: K }).payload;
    const txHash = crypto.getRandomValues(new Uint8Array(32));
    return {
      event: { type: "transfer" as const, ledger: 0, txHash: "", cursor: "", from: m.from, to: m.to, rE: w.rE, vTilde: w.vTilde, sigma: w.sigma, bTilde: w.bTilde, vAudR: w.vAudR, rAudR: w.rAudR, vAudS: w.vAudS, bAudS: w.bAudS, rAudS: w.rAudS },
      cTransfer: w.cTransfer,
      ref: { txHash, eventIndex: i },
    };
  });

  let named: number | null = null;
  const parts = new Map<number, Point>();
  /** The share of a guardian that can still send a part, and the transfer the warrant names. */
  const turn = (g: number) => {
    const share = shares.get(g);
    if (share === undefined) throw new Error(`no guardian ${g}`);
    if (named === null) throw new Error("no warrant to deliver on");
    if (parts.has(g)) throw new Error(`guardian ${g} already delivered`);
    const e = events[named]!;
    return { share, named, rE: e.event.rE, ctx: deliveryCtx(instance, 1, e.ref, pointToBytes(e.event.rE)) };
  };
  /** The one check every part goes through, honest or not: is it guardian g's part for this transfer? */
  const checks = (g: number, part: Delivery, rE: Point, ctx: Uint8Array): boolean => verify(part, verificationKey(g, pub), rE, A, ctx);
  return {
    transfers: events.map((e) => ({ from: e.event.from, to: e.event.to, sealed: toHex32(e.event.vAudS).replace(/^0x/, "") })),
    name(i) {
      if (named !== null) throw new Error("the warrant already names a transfer");
      if (!events[i]) throw new Error(`no transfer ${i}`);
      named = i;
    },
    named: () => named,
    deliver(g) {
      const { share, rE, ctx } = turn(g);
      const sealed = deliverPartial(g, share, rE, A, ctx);
      if (!checks(g, sealed, rE, ctx)) return false;
      parts.set(g, openDelivery(a, sealed));
      return true;
    },
    cheat(g, how) {
      const { share, named: target, rE, ctx } = turn(g);
      if (how === "invented") return { accepted: checks(g, deliverPartial(g, secureScalar(), rE, A, ctx), rE, ctx), madeFor: null };
      const other = target === 0 ? 1 : 0;
      const otherRE = events[other]!.event.rE;
      // Labelled for the named transfer: what gives it away is the transfer it was made from, not its label.
      const part = deliverPartial(g, share, otherRE, A, ctx);
      if (!checks(g, part, otherRE, ctx)) throw new Error(`the part made for transfer ${other} does not check there`);
      return { accepted: checks(g, part, rE, ctx), madeFor: other };
    },
    delivered: () => [...parts.keys()],
    attempt(i) {
      const e = events[i];
      if (!e || parts.size === 0) return { ok: false };
      const used = [...parts.keys()].slice(0, THRESHOLD);
      const lambda = lagrangeAtZero(used);
      const S = used.reduce((acc, g) => acc.add(mul(lambda.get(g)!, parts.get(g)!)), IDENTITY);
      const o = openTransfer(S, e.event);
      return o.channelsAgree && opensCommitment(o.amount, o.rTransfer, e.cTransfer) ? { ok: true, amount: o.amount, balance: o.senderBalance } : { ok: false };
    },
  };
}
