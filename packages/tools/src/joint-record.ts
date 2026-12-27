/**
 * The recorded run of `npm run demo:joint` (reference/joint-testnet.json) and
 * its checks: an authority account that needs its requester and a court, and
 * a guardian seat whose account needs two of an organisation's three
 * officers.
 *
 *   jointRecordChecks   from the file alone, no network: each recorded
 *                       envelope hashes to its transaction hash, and whose
 *                       signatures it carries is recomputed here
 *   jointLiveChecks     the same accounts' signers and thresholds read from
 *                       the ledger, and the warrant from the contract
 *
 * A refused attempt never entered a ledger: the record holds its envelope and
 * the network's answer, and nothing on chain can confirm that answer. What
 * the chain confirms is the reason: the signer configuration.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { FeeBumpTransaction, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { TESTNET, WarrantClient, actsAlone, describeCall, readAccountSigners, rpcServer, signedBy, weightsOf, type AccountSigners, type Warrant } from "@warrant/chain";
import { toHex } from "@warrant/core";

import type { CheckLine } from "./checks.js";
import { recordedCodeLine } from "./facts.js";
import type { RecordedTx } from "./history.js";
import { REPO_ROOT } from "./infra.js";
import { shortAddr, xlm } from "./ui.js";

export const jointRecordPath = (root = REPO_ROOT): string => join(root, "reference", "joint-testnet.json");

export interface JointAccount extends AccountSigners {
  /** Who holds each key, by key. */
  names: Record<string, string>;
  /** The set_options transaction. */
  setupTx: string;
}

export interface JointTx {
  what: string;
  hash: string;
  ledger: number;
  /** Base64 XDR, for the transactions of a joint account. */
  envelope?: string;
}

export interface RefusedAttempt {
  what: string;
  account: "authority" | "organisation";
  method: string;
  /** The only key that signed. */
  signedBy: string;
  hash: string;
  envelope: string;
  /** The network's answer to sendTransaction. */
  status: string;
  code: string;
  errorResultXdr: string;
  /** The account's sequence number before and after: a refused transaction does not use one. */
  sequenceBefore: string;
  sequenceAfter: string;
}

export interface JointRecord {
  kind: "warrant-joint-run";
  version: 1;
  network: "testnet";
  recordedAt: string;
  note: string;
  contract: string;
  deployedLedger: number;
  wasmSha256: string;
  registry: string;
  token: string;
  groupKey: string;
  authority: JointAccount;
  organisation: JointAccount & { seat: number };
  refused: RefusedAttempt[];
  warrant: {
    id: number;
    transferTx: string;
    openTx: string;
    organisationApproveTx: string;
    approvals: number[];
    delivered: number[];
    openedBy: number[];
    /** Stroops, as strings. */
    openedAmount: string;
    sentAmount: string;
    openedSenderBalance: string;
    walletBalance: string;
  };
  transactions: JointTx[];
}

export function readJointRecord(path: string): JointRecord {
  const r = JSON.parse(readFileSync(path, "utf8")) as JointRecord;
  if (r.kind !== "warrant-joint-run" || r.version !== 1 || r.network !== "testnet") throw new Error(`${path}: not a recorded run of npm run demo:joint`);
  return r;
}

/** Every recorded transaction, for the network's history archives (history.ts); the refused attempts are in no ledger. */
export function jointTransactions(r: JointRecord): RecordedTx[] {
  const callOf = (t: JointTx): { contract?: string; fn?: string } => {
    if (t.ledger === r.deployedLedger) return { contract: r.contract, fn: "create contract" };
    if (!t.envelope) return {};
    const tx = TransactionBuilder.fromXDR(t.envelope, TESTNET.passphrase);
    const call = describeCall(tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx);
    return { contract: call.contract, fn: call.method };
  };
  return r.transactions.map((t) => ({ hash: t.hash, ledger: t.ledger, ...callOf(t), label: t.what }));
}

const line = (ok: boolean, text: string): CheckLine => ({ verdict: ok ? "ok" : "fail", text });
const nameOf = (a: JointAccount, key: string) => a.names[key] ?? shortAddr(key);

/** Whether an account is a joint one: no key alone, the master key included, and the keys together enough. `from`: where the numbers were read. */
function configurationLines(what: string, a: AccountSigners, names: JointAccount, from: string): CheckLine[] {
  const { medium, high } = a.thresholds;
  const alone = actsAlone(a);
  const weights = weightsOf(a);
  const holders = weights.map((w) => `${nameOf(names, w.key)} ${w.weight}`).join(", ");
  const total = weights.reduce((s, w) => s + w.weight, 0);
  return [
    line(
      alone.length === 0 && total >= Math.max(medium, high),
      alone.length === 0
        ? `${what} account ${shortAddr(a.account)}, ${from}: no signer alone reaches the medium threshold ${medium} or the high one ${high} (weights: ${holders})`
        : `${what} account ${shortAddr(a.account)}, ${from}: ${alone.map((k) => nameOf(names, k)).join(", ")} alone reaches the medium threshold ${medium} or the high one ${high}`,
    ),
    line(a.masterWeight < Math.min(medium, high), `${what} account, ${from}: its master key weighs ${a.masterWeight} and ${a.masterWeight === 0 ? "signs nothing" : "cannot act alone"}`),
  ];
}

interface Envelope {
  hash: string;
  call: ReturnType<typeof describeCall>;
  signers: ReturnType<typeof signedBy>;
}

/** A recorded envelope, read back: its hash, its call and whose signatures it carries (for a fee bump, those of the inner transaction, and the outer ones must be as many). */
function readEnvelope(envelope: string, a: AccountSigners): Envelope {
  const tx = TransactionBuilder.fromXDR(envelope, TESTNET.passphrase);
  const inner = tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx;
  const signers = signedBy(inner, a);
  if (tx instanceof FeeBumpTransaction) {
    const outer = signedBy(tx, a);
    if (outer.weight < signers.weight || outer.unknown > 0) return { hash: tx.hash().toString("hex"), call: describeCall(inner), signers: outer };
  }
  return { hash: tx.hash().toString("hex"), call: describeCall(inner), signers };
}

/** `f`, or a failed line with what it threw: a damaged record fails its check, it does not stop the others. */
function guarded(what: string, f: () => CheckLine[]): CheckLine[] {
  try {
    return f();
  } catch (err) {
    return [line(false, `${what}: ${err instanceof Error ? err.message : String(err)}`)];
  }
}

function coSignedLine(r: JointRecord, a: JointAccount, hash: string, method: string, label: string): CheckLine[] {
  return guarded(label, () => {
    const t = r.transactions.find((x) => x.hash === hash);
    if (!t?.envelope) return [line(false, `${label}: the record has no envelope for ${hash}`)];
    const e = readEnvelope(t.envelope, a);
    const right = e.hash === hash && e.call.account === a.account && e.call.contract === r.contract && e.call.method === method;
    const ok = right && e.signers.unknown === 0 && e.signers.keys.length >= 2 && e.signers.weight >= a.thresholds.medium;
    return [line(ok, `${label} (${hash.slice(0, 8)}...): the envelope ${right ? "hashes to that transaction" : "is NOT that transaction"} and carries ${e.signers.keys.length} valid signature(s): ${e.signers.keys.map((k) => nameOf(a, k)).join(", ") || "none"}`)];
  });
}

/** What the file alone shows. */
export function jointRecordChecks(r: JointRecord): CheckLine[] {
  const out: CheckLine[] = [];
  const accounts = { authority: r.authority, organisation: r.organisation };
  out.push(recordedCodeLine(r.wasmSha256));
  out.push(...configurationLines("authority", r.authority, r.authority, "as recorded"));
  out.push(...configurationLines("organisation", r.organisation, r.organisation, "as recorded"));
  for (const [who, account] of Object.entries(accounts)) if (!r.refused.some((x) => x.account === who)) out.push(line(false, `the record has no refused attempt on the ${who} account ${shortAddr(account.account)}`));
  for (const x of r.refused) {
    out.push(
      ...guarded(x.what, () => {
        const a = accounts[x.account];
        const e = readEnvelope(x.envelope, a);
        const one = e.signers.unknown === 0 && e.signers.keys.length === 1 && e.signers.keys[0] === x.signedBy && e.signers.weight < a.thresholds.medium;
        const answer = xdr.TransactionResult.fromXDR(x.errorResultXdr, "base64").result().switch().name;
        const ok = e.hash === x.hash && e.call.account === a.account && e.call.contract === r.contract && e.call.method === x.method && one && x.status === "ERROR" && answer === "txBadAuth" && x.code === answer && x.sequenceBefore === x.sequenceAfter;
        return [line(ok, `${x.what}: signed by ${one ? `${nameOf(a, x.signedBy)} only` : "NOT that one key only"}, recorded answer ${x.status} ${answer}, sequence number ${x.sequenceBefore === x.sequenceAfter ? "not used" : "USED"} (no transaction on chain)`)];
      }),
    );
  }
  out.push(...coSignedLine(r, r.authority, r.warrant.openTx, "open_warrant", `open_warrant of warrant ${r.warrant.id}`));
  out.push(...coSignedLine(r, r.organisation, r.warrant.organisationApproveTx, "approve", `approve by the organisation (guardian ${r.organisation.seat})`));
  const w = r.warrant;
  out.push(line(w.openedAmount === w.sentAmount && w.openedSenderBalance === w.walletBalance, `recorded opening by guardians ${w.openedBy.join(" and ")}: ${xlm(w.openedAmount)} XLM, the sender's wallet sent ${xlm(w.sentAmount)} XLM; balance after ${xlm(w.openedSenderBalance)} and ${xlm(w.walletBalance)} XLM`));
  return out;
}

/** What the live checks read. */
export interface JointReader {
  signers(account: string): Promise<AccountSigners>;
  warrant(contract: string, id: number): Promise<Pick<Warrant, "authority" | "scopeHash" | "approvals" | "delivered"> | null>;
  /** The transaction's envelope (base64) when it succeeded; null when the RPC does not have it (it keeps about 7 days). */
  envelope(hash: string): Promise<string | null>;
}

export const liveJointReader: JointReader = {
  signers: (a) => readAccountSigners(a),
  warrant: (contract, id) => new WarrantClient(contract).warrant(id),
  envelope: async (hash) => {
    const t = await rpcServer().getTransaction(hash);
    return t.status === "SUCCESS" ? t.envelopeXdr.toXDR("base64") : null;
  },
};

const sameSigners = (a: AccountSigners, b: AccountSigners) => {
  const flat = (x: AccountSigners) => JSON.stringify([x.masterWeight, x.thresholds.low, x.thresholds.medium, x.thresholds.high, ...x.signers.map((s) => `${s.type} ${s.key} ${s.weight}`).sort()]);
  return flat(a) === flat(b);
};

/** What the ledger says now of the recorded accounts, transactions and warrant. `gone`: the hashes the RPC does not return as a success. */
export async function jointLiveChecks(r: JointRecord, reader: JointReader): Promise<{ lines: CheckLine[]; gone: string[] }> {
  const out: CheckLine[] = [];
  const gone: string[] = [];
  for (const [what, a] of [["authority", r.authority], ["organisation", r.organisation]] as const) {
    const now = await reader.signers(a.account);
    out.push(...configurationLines(what, now, a, "on the ledger now"));
    out.push(line(sameSigners(now, a), `${what} account: the ledger's signers and thresholds ${sameSigners(now, a) ? "are" : "are NOT"} the recorded ones`));
  }
  const w = await reader.warrant(r.contract, r.warrant.id);
  const open = r.transactions.find((t) => t.hash === r.warrant.openTx)?.envelope;
  out.push(
    ...guarded(`warrant ${r.warrant.id}`, () => {
      if (!w) return [line(false, `warrant ${r.warrant.id} is not on the contract ${r.contract}`)];
      const signedScope = open ? readEnvelope(open, r.authority).call.args[1] : undefined;
      return [
        line(w.authority === r.authority.account && toHex(w.scopeHash) === signedScope, `warrant ${r.warrant.id} on the contract: opened by the joint authority account, with the scope_hash both parties signed`),
        line(w.approvals.includes(r.organisation.seat) && w.delivered.includes(r.organisation.seat), `warrant ${r.warrant.id} on the contract: approved by guardians [${w.approvals.join(", ")}] and delivered by [${w.delivered.join(", ")}], the organisation's seat ${r.organisation.seat} among them`),
      ];
    }),
  );
  for (const [label, hash] of [["open_warrant", r.warrant.openTx], ["the organisation's approve", r.warrant.organisationApproveTx]] as const) {
    const env = await reader.envelope(hash);
    const recorded = r.transactions.find((t) => t.hash === hash)?.envelope;
    if (env === null) {
      gone.push(hash);
      out.push({ verdict: "info", text: `${label} (${hash.slice(0, 8)}...): the RPC no longer has it (it keeps about 7 days); its signatures were checked on the recorded envelope, which hashes to it` });
    } else out.push(line(env === recorded, `${label} (${hash.slice(0, 8)}...): the envelope in the ledger ${env === recorded ? "is" : "is NOT"} the recorded one, with its two signatures`));
  }
  return { lines: out, gone };
}
