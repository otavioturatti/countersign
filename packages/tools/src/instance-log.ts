/**
 * The transactions of a Warrant instance, recorded before the RPC forgets them.
 *
 * npm run archive writes them next to the token's event archive, for the
 * reference instance, as reference/archive/<contract>.json: the hash, the
 * ledger, the outcome, and the contract and function its envelope calls, of
 * every transaction that emitted an event of the contract. A transaction that
 * failed emits none, so it is recorded only when it is named (--tx <hash>).
 * npm run verify -- --reference --history checks each of them against the
 * network's history archives (history.ts).
 *
 * The file carries the SHA-256 of its content and of its previous version,
 * which catches a broken copy, not a forged one: the history archives are what
 * confirms it.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { StrKey, scValToNative, xdr } from "@stellar/stellar-sdk";
import { TESTNET } from "@warrant/chain";

import { archiveDigest } from "../../guardian/src/archive.js";
import { ENVELOPE_PAUSE_MS, ENVELOPE_RETRIES, WINDOW_MARGIN, fetchTokenEvents, type ArchiveRpc } from "./archive-cli.js";
import { describeEnvelope } from "./live.js";
import type { Sink } from "./ui.js";

export interface LoggedTx {
  hash: string;
  ledger: number;
  outcome: "success" | "failed";
  /** What its envelope calls; absent when the RPC did not return the transaction. */
  contract?: string;
  fn?: string;
  /** The events of the instance it emitted, by name, in order. */
  events: string[];
}

export interface InstanceLog {
  version: 1;
  kind: "warrant-instance-transactions";
  network: "testnet";
  networkPassphrase: string;
  contract: string;
  /** First and last ledger whose events were read (inclusive). */
  fromLedger: number;
  toLedger: number;
  updatedAt: string;
  previousSha256: string | null;
  transactions: LoggedTx[];
  /** SHA-256 of every field above, as canonical JSON. */
  sha256: string;
}

export const instanceLogPath = (root: string, contract: string): string => join(root, "reference", "archive", `${contract}.json`);

export function sealInstanceLog(body: Omit<InstanceLog, "sha256">): InstanceLog {
  return { ...body, sha256: archiveDigest(body) };
}

export function parseInstanceLog(text: string, source: string): InstanceLog {
  const f = JSON.parse(text) as InstanceLog;
  if (f.kind !== "warrant-instance-transactions" || f.version !== 1) throw new Error(`${source}: not a record of an instance's transactions`);
  if (f.network !== "testnet" || f.networkPassphrase !== TESTNET.passphrase) throw new Error(`${source}: the record is not of the testnet`);
  if (archiveDigest(f) !== f.sha256) throw new Error(`${source}: the content does not match its sha256 (the record was changed)`);
  const ledger = (n: unknown): boolean => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  const tx = (t: Partial<LoggedTx>): boolean =>
    typeof t.hash === "string" && /^[0-9a-f]{64}$/.test(t.hash) && ledger(t.ledger) && (t.outcome === "success" || t.outcome === "failed") && Array.isArray(t.events) &&
    (t.contract === undefined || StrKey.isValidContract(t.contract)) && (t.fn === undefined || typeof t.fn === "string");
  if (!ledger(f.fromLedger) || !ledger(f.toLedger) || !Array.isArray(f.transactions) || !f.transactions.every(tx)) throw new Error(`${source}: a transaction is not in the form npm run archive writes (the record was changed)`);
  return f;
}

/** The record of an instance's transactions in the repository, or null when it has none. */
export function loadInstanceLog(root: string, contract: string): InstanceLog | null {
  const path = instanceLogPath(root, contract);
  if (!existsSync(path)) return null;
  const f = parseInstanceLog(readFileSync(path, "utf8"), path);
  if (f.contract !== contract) throw new Error(`${path}: the record is of ${f.contract}, not of ${contract}`);
  return f;
}

/** Hashes asked of getTransaction, again after a pause for those it did not return; what it answered of each. */
async function answers(server: ArchiveRpc, hashes: string[], pauseMs: number): Promise<Map<string, Pick<LoggedTx, "outcome" | "contract" | "fn"> & { ledger?: number }>> {
  const out = new Map<string, Pick<LoggedTx, "outcome" | "contract" | "fn"> & { ledger?: number }>();
  let left = [...new Set(hashes)];
  for (let attempt = 0; left.length > 0 && attempt <= ENVELOPE_RETRIES; attempt += 1) {
    if (attempt > 0 && pauseMs > 0) await new Promise((r) => setTimeout(r, pauseMs));
    for (const h of left) {
      const t = await server.getTransaction(h);
      if ((t.status !== "SUCCESS" && t.status !== "FAILED") || !t.envelopeXdr) continue;
      const d = describeEnvelope(xdr.TransactionEnvelope.fromXDR(t.envelopeXdr.toXDR("base64"), "base64"));
      out.set(h, { outcome: t.status === "SUCCESS" ? "success" : "failed", fn: d.fn, ...(d.contract ? { contract: d.contract } : {}), ...(t.ledger !== undefined ? { ledger: t.ledger } : {}) });
    }
    left = left.filter((h) => !out.has(h));
  }
  return out;
}

/** One run: reads the previous record if any, adds the transactions since, and those named in `named`. `stillMissing`: those the RPC did not return. */
export async function logInstanceOnce(o: { server: ArchiveRpc; contract: string; out: string; from?: number; named?: string[]; now?: string; log: Sink; pauseMs?: number }): Promise<InstanceLog & { stillMissing: string[] }> {
  const pause = o.pauseMs ?? ENVELOPE_PAUSE_MS;
  const prev = existsSync(o.out) ? parseInstanceLog(readFileSync(o.out, "utf8"), o.out) : null;
  if (prev && prev.contract !== o.contract) throw new Error(`the record is of another instance (${prev.contract}, not ${o.contract})`);
  const f = await fetchTokenEvents(o.server, o.contract, prev ? prev.toLedger + 1 : (o.from ?? null), pause);
  if (f.gap) o.log(`WARNING: ledgers ${f.gap.from} to ${f.gap.to} are already outside the RPC window, or within ${WINDOW_MARGIN} ledgers of its edge; the instance's transactions in them are not recorded`);
  const all = new Map<string, LoggedTx>((prev?.transactions ?? []).map((t) => [t.hash, t]));
  const added = new Map<string, LoggedTx>();
  for (const e of f.events) {
    const t = added.get(e.txHash) ?? { hash: e.txHash, ledger: e.ledger, outcome: "success" as const, events: [] };
    t.events.push(String(scValToNative(xdr.ScVal.fromXDR(e.topic[0]!, "base64"))));
    added.set(e.txHash, t);
  }
  for (const [h, t] of added) all.set(h, t);
  const named = (o.named ?? []).filter((h) => !all.has(h));
  // Those an earlier run could not read are asked again while the RPC may still have them.
  const open = [...all.values()].filter((t) => t.fn === undefined && t.ledger >= f.oldestLedger).map((t) => t.hash);
  const got = await answers(o.server, [...open, ...named], pause);
  for (const [h, a] of got) {
    const known = all.get(h);
    const ledger = known?.ledger ?? a.ledger;
    if (ledger === undefined) throw new Error(`the RPC gave no ledger for transaction ${h}`);
    if (!known && a.contract !== o.contract) throw new Error(`transaction ${h} does not call ${o.contract}: it is not one of this instance`);
    all.set(h, { hash: h, ledger, outcome: a.outcome, ...(a.contract ? { contract: a.contract } : {}), ...(a.fn ? { fn: a.fn } : {}), events: known?.events ?? [] });
  }
  const order = (t: LoggedTx) => f.events.findIndex((e) => e.txHash === t.hash);
  const log = sealInstanceLog({
    version: 1,
    kind: "warrant-instance-transactions",
    network: "testnet",
    networkPassphrase: TESTNET.passphrase,
    contract: o.contract,
    fromLedger: prev ? Math.min(prev.fromLedger, f.fromLedger) : f.fromLedger,
    toLedger: prev ? Math.max(prev.toLedger, f.toLedger) : f.toLedger,
    updatedAt: o.now ?? new Date().toISOString(),
    previousSha256: prev?.sha256 ?? null,
    transactions: [...all.values()].sort((a, b) => a.ledger - b.ledger || order(a) - order(b)),
  });
  mkdirSync(dirname(o.out), { recursive: true });
  writeFileSync(o.out, `${JSON.stringify(log, null, 1)}\n`);
  o.log(`${all.size - (prev?.transactions.length ?? 0)} new transaction(s) of ${o.contract}; the record now holds ${all.size}, ledgers ${log.fromLedger} to ${log.toLedger}`);
  const stillMissing = [...open, ...named].filter((h) => !got.has(h));
  if (stillMissing.length > 0) o.log(`WARNING: the RPC did not return ${stillMissing.length} transaction(s): ${stillMissing.map((h) => `${h.slice(0, 12)}...`).join(", ")}. What they call is not recorded.`);
  return { ...log, stillMissing };
}
