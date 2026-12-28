/**
 * What every transaction of this repository offers for a place in a ledger.
 *
 * A transaction pays its resources plus an inclusion fee, and what it declares
 * for inclusion is a limit, not a price: with room in the ledger the network
 * charges 100 stroops, and in a full one every contract transaction that got in
 * pays the lowest offer among them (Stellar docs, "Fees, Resource Limits, and Metering").
 * Offering only those 100 left us out of full ledgers: on Dec 28, 2026, with
 * half of the testnet's contract transactions paying 1000, ours were left out.
 *
 * So the offer is a fixed, generous limit, with nothing to ask the network
 * first: a figure read from it (getFeeStats) can be old by the time the
 * transaction arrives, and reading it is one more call that can fail.
 */

import { BASE_FEE, TransactionBuilder, type FeeBumpTransaction, type Transaction } from "@stellar/stellar-sdk";

/** 0.01 XLM per operation: 1000 times the network's minimum, 50 times the highest charged on the testnet on Dec 28, 2026. */
export const DEFAULT_INCLUSION_FEE = 100_000;
/** 1 XLM per operation: more than this is taken for a mistake. */
const HIGHEST = 10_000_000;
const NAME = "WARRANT_INCLUSION_FEE";

/** The most a transaction pays for its place in a ledger, in stroops for each of its operations (the SDK multiplies): WARRANT_INCLUSION_FEE, or the default. */
export function inclusionFee(env: Record<string, string | undefined> = process.env): string {
  const set = env[NAME]?.trim();
  if (!set) return String(DEFAULT_INCLUSION_FEE);
  const n = /^\d+$/.test(set) ? Number(set) : Number.NaN;
  if (!(n >= Number(BASE_FEE) && n <= HIGHEST)) throw new Error(`${NAME} must be a whole number of stroops from ${BASE_FEE} to ${HIGHEST} (got "${set}")`);
  return String(n);
}

/** Added to the error of a transaction that no ledger took in time. */
export const notIncludedHint = (): string =>
  `the network may be full. Run the same command again; if it goes on, offer more for a place in the ledger with ${NAME} (in stroops, now ${inclusionFee()})`;

/** The part of the confidential-token SDK's signer used here. */
interface XdrSigner {
  publicKey: string;
  sign(txXdrBase64: string): Promise<string>;
}

/**
 * A signer for the confidential-token SDK, whose client always offers the
 * network's minimum: it puts our offer in the transaction before signing it.
 */
export function offering<S extends XdrSigner>(signer: S, passphrase: string): S {
  return { ...signer, sign: (text: string) => signer.sign(withInclusionFee(TransactionBuilder.fromXDR(text, passphrase), passphrase)) };
}

/** An unsigned contract transaction that offers the network's minimum, offering ours instead (base64). Any other goes unchanged. */
function withInclusionFee(tx: Transaction | FeeBumpTransaction, passphrase: string): string {
  const env = tx.toEnvelope();
  if (env.switch().name !== "envelopeTypeTx" || tx.signatures.length > 0) return tx.toXDR();
  const inner = env.v1().tx();
  if (inner.ext().switch() !== 1) return tx.toXDR();
  const resources = Number(inner.ext().sorobanData().resourceFee().toString());
  const fee = resources + Number(inclusionFee());
  // The fee field has 32 bits: a transaction whose resources nearly fill it keeps the offer it has.
  if (inner.fee() !== resources + Number(BASE_FEE) || fee > 0xffff_ffff) return tx.toXDR();
  inner.fee(fee);
  return TransactionBuilder.fromXDR(env, passphrase).toXDR();
}

/** The error of an SDK call whose transaction no ledger took in time, with what to do about it. */
export async function orNotIncluded<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (err) {
    if (err instanceof Error && /confirmation timed out/.test(err.message)) throw new Error(`${err.message}: ${notIncludedHint()}`, { cause: err });
    throw err;
  }
}
