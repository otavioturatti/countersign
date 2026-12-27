/**
 * The confidential transfers of one account over a range of ledgers, from the
 * network's history archives (history.ts), for a request by account and period
 * that the RPC no longer covers.
 *
 * The archives hold transactions and results, not events, so a transfer is
 * read from the transaction that made it:
 *   - a successful transaction whose declared footprint does not hold an entry
 *     of the token with the account in its key did not move the account's
 *     confidential balance (every transfer writes the sender's entry and the
 *     receiver's);
 *   - a direct call of confidential_transfer is a transfer, with its sender
 *     and receiver in the arguments;
 *   - confidential_transfer_from is a spender's transfer (bySpender);
 *   - the token's other known functions make no transfer;
 *   - anything else (the token called by another contract, a function not
 *     known here) is "undecided", and the request is then not called complete.
 *
 * The ledger headers say when each ledger closed: they confirm that the range
 * asked for is the whole period, or that it is not. Two archives must hold the
 * same records. What this trusts is said in history.ts.
 */

import { createHash } from "node:crypto";

import { StrKey, scValToNative, xdr } from "@stellar/stellar-sdk";
import { errorMessage, transferPayloadOf, type AccountQuery } from "@warrant/chain";
import { toHex, type ReadTransfer, type RequestRead } from "@warrant/core";

import { HISTORY_ARCHIVES, checkpointOf, envelopesByHash, historyUrl, outcomeOf, streamOf, type HistoryArchive, type HistoryOptions } from "./history.js";
import { describeEnvelope } from "./live.js";

/** The most checkpoints (64 ledgers, about 5 minutes and 1 MB each) one request may read: about 26 hours. */
export const MAX_CHECKPOINTS = 300;
const REQUIRED = 2;
const AT_ONCE = 4;

/** The token's functions that make no transfer between two accounts. */
const NO_TRANSFER = new Set(["register", "deposit", "merge", "withdraw", "set_spender", "revoke_spender", "force_revoke_spender", "freeze", "unfreeze", "clawback"]);

/** Sequence and close time of a LedgerHeaderHistoryEntry, read by offset (the SDK's typings do not decode the current header). */
export function headerOf(b: Buffer): { sequence: number; closedAt: number } {
  // hash, ledgerVersion, previousLedgerHash, txSetHash, then the close time.
  let at = 32 + 4 + 32 + 32;
  const closedAt = Number(b.readBigUInt64BE(at));
  at += 8;
  const upgrades = b.readUInt32BE(at);
  at += 4;
  const opaque = () => {
    const n = b.readUInt32BE(at);
    at += 4 + n + ((4 - (n % 4)) % 4);
  };
  for (let i = 0; i < upgrades; i += 1) opaque();
  // The close value's form: 0 plain, 1 signed by its node, 3 signed after the time in milliseconds.
  const form = b.readUInt32BE(at);
  at += 4;
  if (form !== 0 && form !== 1 && form !== 3) throw new Error(`a ledger header of a form not known here (close value ${form})`);
  if (form === 3) at += 8;
  if (form !== 0) {
    at += 4 + 32; // the node's key type and key
    opaque();
  }
  at += 32 + 32; // txSetResultHash, bucketListHash
  return { sequence: b.readUInt32BE(at), closedAt };
}

interface CheckpointFiles {
  transactions: Buffer[];
  results: Buffer[];
  ledger: Buffer[];
}

export interface AccountHistory {
  read: RequestRead;
  /** The archives that agreed, and the bytes downloaded. */
  archives: string[];
  bytes: number;
}

/** Reads the account's transfers in ledgers firstLedger to lastLedger. Throws when two archives cannot be read or do not agree. */
export async function readAccountHistory(q: AccountQuery & { firstLedger: number; lastLedger: number }, opts: HistoryOptions & { maxCheckpoints?: number } = {}): Promise<AccountHistory> {
  const get = opts.fetch ?? fetch;
  const archives = opts.archives ?? HISTORY_ARCHIVES;
  const max = opts.maxCheckpoints ?? MAX_CHECKPOINTS;
  // The ledgers just before and just after the range show that it is the whole period.
  const checkpoints: number[] = [];
  for (let c = checkpointOf(Math.max(1, q.firstLedger - 1)); c <= checkpointOf(q.lastLedger + 1); c += 64) {
    checkpoints.push(c);
    if (checkpoints.length > max) throw new Error(`ledgers ${q.firstLedger} to ${q.lastLedger} are more than ${max} checkpoints of the history archives: too much to download here`);
  }
  let bytes = 0;
  const used = new Set<string>();
  const files = async (a: HistoryArchive, checkpoint: number): Promise<{ archive: string; files: CheckpointFiles; digest: string }> => {
    const one = async (category: "transactions" | "results" | "ledger"): Promise<Buffer[]> => {
      const res = await get(historyUrl(a.base, category, checkpoint), { signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000) });
      if (!res.ok) throw new Error(res.status === 404 ? `no ${category} file for checkpoint ${checkpoint} (not published yet, or the testnet was reset)` : `HTTP ${res.status}`);
      const body = Buffer.from(await res.arrayBuffer());
      bytes += body.length;
      return streamOf(body);
    };
    const [transactions, results, ledger] = await Promise.all([one("transactions"), one("results"), one("ledger")]);
    const digest = createHash("sha256");
    for (const list of [transactions, results, ledger]) {
      digest.update(`${list.length}:`);
      for (const r of list) digest.update(`${r.length}:`).update(r);
    }
    return { archive: a.name, files: { transactions, results, ledger }, digest: digest.digest("hex") };
  };
  const agreed = async (checkpoint: number): Promise<CheckpointFiles> => {
    const read: Awaited<ReturnType<typeof files>>[] = [];
    const why: string[] = [];
    const ask = async (a: HistoryArchive) => {
      try {
        read.push(await files(a, checkpoint));
      } catch (err) {
        why.push(`${a.name}: ${errorMessage(err)}`);
      }
    };
    await Promise.all(archives.slice(0, REQUIRED).map(ask));
    for (const a of archives.slice(REQUIRED)) if (read.length < REQUIRED) await ask(a);
    if (read.length < REQUIRED) throw new Error(`${read.length} of the ${REQUIRED} archives needed could be read for checkpoint ${checkpoint} (${why.join("; ")})`);
    if (read.some((r) => r.digest !== read[0]!.digest)) throw new Error(`the archives disagree on checkpoint ${checkpoint} (${read.map((r) => r.archive).join(" and ")})`);
    for (const r of read) used.add(r.archive);
    return read[0]!.files;
  };

  const out: RequestRead = { source: "history", firstLedger: q.firstLedger, lastLedger: q.lastLedger, startKnown: false, endKnown: false, transfers: [], bySpender: [], undecided: [] };
  const closed = new Map<number, number>();
  const found = new Map<number, Found[]>();
  for (let i = 0; i < checkpoints.length; i += AT_ONCE) {
    // A few checkpoints in memory at a time.
    await Promise.all(
      checkpoints.slice(i, i + AT_ONCE).map(async (c) => {
        const f = await agreed(c);
        for (const h of f.ledger) {
          const { sequence, closedAt } = headerOf(h);
          closed.set(sequence, closedAt);
        }
        const results = new Map(f.results.map((r) => [r.readUInt32BE(0), r] as const));
        for (const t of f.transactions) {
          const ledger = t.readUInt32BE(0);
          if (ledger >= q.firstLedger && ledger <= q.lastLedger) found.set(ledger, transfersIn(t, results.get(ledger), q));
        }
      }),
    );
  }
  // Every ledger of the range has a header, or a gap in the files would pass for a ledger without transfers.
  for (let n = q.firstLedger; n <= q.lastLedger; n += 1) if (!closed.has(n)) throw new Error(`the archives have no header for ledger ${n}`);
  const [before, first, last, next] = [q.firstLedger - 1, q.firstLedger, q.lastLedger, q.lastLedger + 1].map((n) => closed.get(n));
  out.startKnown = before !== undefined && before < q.from && first! >= q.from;
  out.endKnown = next !== undefined && next >= q.to && last! < q.to;
  for (const [ledger, list] of [...found].sort((a, b) => a[0] - b[0])) {
    const closedAt = closed.get(ledger)!;
    for (const x of list) {
      if (x.kind === "transfer") {
        // A ledger of the range that closed outside the period holds nothing of the request.
        if (closedAt >= q.from && closedAt < q.to) out.transfers.push({ ...x.transfer, ledger, closedAt });
      } else out[x.kind].push(x.hash);
    }
  }
  return { read: out, archives: [...used].sort(), bytes };
}

type Found = { kind: "transfer"; transfer: Omit<ReadTransfer, "ledger" | "closedAt"> } | { kind: "bySpender" | "undecided"; hash: string };

/** What the successful transactions of one ledger did with the account's confidential balance. */
function transfersIn(record: Buffer, results: Buffer | undefined, q: AccountQuery): Found[] {
  const token = Buffer.from(StrKey.decodeContract(q.token));
  const account = Buffer.from(q.account.startsWith("C") ? StrKey.decodeContract(q.account) : StrKey.decodeEd25519PublicKey(q.account));
  // Decoding a ledger is slow and few of them matter: one that does has the token's id and the account's key in its bytes.
  if (!record.includes(token) || !record.includes(account)) return [];
  const outcome = new Map<string, boolean>();
  if (results) for (const p of xdr.TransactionHistoryResultEntry.fromXDR(results).txResultSet().results()) outcome.set(p.transactionHash().toString("hex"), outcomeOf(p.result()).success);
  const out: Found[] = [];
  const { found: envelopes, rest } = envelopesByHash(record, new Set(outcome.keys()));
  // Bytes that decode as no transaction and name both could be a transfer of the account.
  if (rest.some((b) => b.includes(token) && b.includes(account))) out.push({ kind: "undecided", hash: `one of ledger ${record.readUInt32BE(0)} that does not decode` });
  for (const [hash, env] of envelopes) {
    if (!touches(env, token, account)) continue;
    const success = outcome.get(hash);
    if (success === undefined) throw new Error(`transaction ${hash} has no result in the archives`);
    if (!success) continue;
    const call = describeEnvelope(env);
    if (call.contract === q.token && NO_TRANSFER.has(call.fn)) continue;
    if (call.contract === q.token && (call.fn === "confidential_transfer" || call.fn === "confidential_transfer_from")) {
      const tx = env.switch().name === "envelopeTypeTxFeeBump" ? env.feeBump().tx().innerTx().v1().tx() : env.v1().tx();
      const args = tx.operations()[0]!.body().invokeHostFunctionOp().hostFunction().invokeContract().args();
      const [from, to] = args.slice(-3, -1).map((a) => String(scValToNative(a))) as [string, string];
      // The spender of someone else's allowance: neither side is the account.
      if (from !== q.account && to !== q.account) continue;
      if (call.fn === "confidential_transfer_from") out.push({ kind: "bySpender", hash });
      else out.push({ kind: "transfer", transfer: { txHash: hash, eventIndex: 0, from, to, rE: pointOf(env) } });
      continue;
    }
    out.push({ kind: "undecided", hash });
  }
  // The archives list a ledger's transactions in the order of their set, not in the order they ran.
  return out.sort((a, b) => key(a).localeCompare(key(b)));
}
const key = (f: Found) => (f.kind === "transfer" ? f.transfer.txHash : f.hash);

/** Whether a transaction declares an entry of the token with the account in its key. */
function touches(env: xdr.TransactionEnvelope, token: Buffer, account: Buffer): boolean {
  if (env.switch().name === "envelopeTypeTxV0") return false;
  const tx = env.switch().name === "envelopeTypeTxFeeBump" ? env.feeBump().tx().innerTx().v1().tx() : env.v1().tx();
  if (tx.ext().switch() !== 1) return false;
  const footprint = tx.ext().sorobanData().resources().footprint();
  return [...footprint.readOnly(), ...footprint.readWrite()].some((k) => {
    if (k.switch().name !== "contractData") return false;
    const d = k.contractData();
    return d.contract().switch().name === "scAddressTypeContract" && Buffer.from(d.contract().contractId() as unknown as Uint8Array).equals(token) && d.key().toXDR().includes(account);
  });
}

/** R_e from the proof data; "" when it is not in the form this repository's token takes. */
function pointOf(env: xdr.TransactionEnvelope): string {
  try {
    const p = transferPayloadOf(env)["r_e_point"];
    return p ? toHex(p) : "";
  } catch {
    return "";
  }
}
