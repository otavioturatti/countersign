/**
 * The parts of checked warrants the contract refused, read from the network.
 *
 * A refused deliver_item writes nothing to the contract and emits no event.
 * What it leaves is the failed transaction, whose arguments hold the part.
 * The RPC cannot list an account's transactions, and forgets them after about
 * 7 days; the testnet's Horizon lists those of an account, failed ones
 * included, back to its oldest ledger (after the testnet's last reset, the
 * whole of it). So this asks Horizon for the transactions of each guardian's
 * account since the instance was deployed, and keeps the failed calls to
 * deliver_item on it.
 *
 * What it trusts: Horizon (the SDF, as the RPC) for the list being whole.
 * Each transaction it does give is held against its own envelope: the hash
 * must be the envelope's, and one without a signature of the account's own key
 * is marked, so that it is not laid at the guardian's door. That a transaction
 * failed, and in which ledger, is Horizon's word until npm run verify --
 * --history holds it against the network's archives. A guardian's account has
 * transactions (it registered), so an account Horizon does not know, or knows
 * with none, is a reading that failed. What it cannot see: a part sent from an account that is no guardian's, in another call, through another
 * contract, or outside the network.
 */

import { Address, FeeBumpTransaction, Keypair, TransactionBuilder, scValToNative, type Transaction, type xdr } from "@stellar/stellar-sdk";
import { TESTNET } from "@warrant/chain";
import { toHex } from "@warrant/core";

import type { RefusedPartJson, RefusedReadJson } from "./snapshot.js";

/** GET on the testnet's Horizon: the decoded answer, or null when it does not know what the path names (404). */
export type HorizonGet = (path: string) => Promise<unknown>;

export interface RefusedQuery {
  contract: string;
  /** The guardians' accounts, of every generation. */
  accounts: readonly string[];
  /** The ledger of the deployment: nothing of the instance is older. */
  fromLedger?: number;
}

const PAGE = 200;
const ATTEMPTS = 3;

export const horizonGet: HorizonGet = async (path) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(`${TESTNET.horizonUrl}${path}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Horizon answered HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt >= ATTEMPTS) throw err;
      await new Promise((r) => setTimeout(r, attempt * 1_500));
    }
  }
};

interface HorizonTx {
  hash: string;
  ledger: number;
  created_at: string;
  successful: boolean;
  envelope_xdr: string;
  paging_token: string;
}

const native = (v: xdr.ScVal | undefined): unknown => {
  try {
    return v && scValToNative(v);
  } catch {
    return undefined;
  }
};
const numberOf = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) ? v : null);
const hexOf = (v: unknown): string => (v instanceof Uint8Array ? toHex(new Uint8Array(v)) : "");

/** The part a failed transaction of `account` carried for `contract`, or null when it is no call to deliver_item on it. */
function refusedPart(t: HorizonTx, account: string, contract: string): RefusedPartJson | null {
  const outer = TransactionBuilder.fromXDR(t.envelope_xdr, TESTNET.passphrase);
  if (outer.hash().toString("hex") !== t.hash) throw new Error(`Horizon's envelope for transaction ${t.hash} does not hash to it`);
  const tx: Transaction = outer instanceof FeeBumpTransaction ? outer.innerTransaction : outer;
  const op = tx.operations[0];
  if (op?.type !== "invokeHostFunction" || op.func.switch().name !== "hostFunctionTypeInvokeContract") return null;
  const call = op.func.invokeContract();
  if (call.functionName().toString() !== "deliver_item" || Address.fromScAddress(call.contractAddress()).toString() !== contract) return null;
  const args = call.args();
  const whole = args.length === 6;
  const caller = whole ? native(args[1]) : null;
  const key = Keypair.fromPublicKey(account);
  return {
    tx: t.hash,
    ledger: t.ledger,
    closedAt: t.created_at,
    account,
    caller: typeof caller === "string" ? caller : null,
    warrant: numberOf(native(args[0])),
    slot: whole ? numberOf(native(args[2])) : null,
    u: whole ? hexOf(native(args[3])) : "",
    v: whole ? hexOf(native(args[4])) : "",
    proof: whole ? hexOf(native(args[5])) : "",
    signed: tx.signatures.some((s) => key.verify(tx.hash(), s.signature())),
  };
}

/** The failed calls to deliver_item the guardians' accounts sent to the instance, the oldest first, and the ledgers looked at. */
export async function readRefusedParts(q: RefusedQuery, get: HorizonGet = horizonGet): Promise<RefusedReadJson> {
  // Its last ledger is asked before the lists: whatever is in them up to it was there to be seen.
  const root = (await get("/")) as { history_elder_ledger?: unknown; history_latest_ledger?: unknown } | null;
  const [oldest, latest] = [numberOf(root?.history_elder_ledger), numberOf(root?.history_latest_ledger)];
  if (oldest === null || latest === null) throw new Error("Horizon did not say which ledgers it has");
  const from = Math.max(oldest, q.fromLedger ?? 0);
  const parts = new Map<string, RefusedPartJson>();
  for (const account of new Set(q.accounts)) {
    const listed = `Horizon's list of the transactions of the guardian's account ${account}`;
    for (let cursor = ""; ; ) {
      const page = (await get(`/accounts/${account}/transactions?include_failed=true&order=desc&limit=${PAGE}${cursor ? `&cursor=${cursor}` : ""}`)) as { _embedded?: { records?: HorizonTx[] } } | null;
      if (page === null) throw new Error(`${listed} answered HTTP 404`);
      const records = page._embedded?.records;
      if (!Array.isArray(records)) throw new Error("Horizon's answer is not a list of transactions");
      for (const t of records) {
        if (t.successful || t.ledger < from || parts.has(t.hash)) continue;
        const p = refusedPart(t, account, q.contract);
        if (p) parts.set(t.hash, p);
      }
      if (records.length === 0 && !cursor) throw new Error(`${listed} is empty, and a guardian's account has some`);
      const last = records.at(-1);
      if (!last || last.ledger < from) break;
      cursor = last.paging_token;
    }
  }
  return { fromLedger: from, toLedger: latest, oldestLedger: oldest, parts: [...parts.values()].sort((a, b) => a.ledger - b.ledger || a.tx.localeCompare(b.tx)) };
}
