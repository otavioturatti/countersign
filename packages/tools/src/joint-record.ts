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
  /** npm run demo:joint -- --separate: another instance, where the requester and the court ran the CLI in two processes. */
  separate?: SeparateRun;
}

/** The authority's commands run with --handoff, each completed by npm run cosign in the court's own process and home folder. */
export interface SeparateRun {
  recordedAt: string;
  note: string;
  contract: string;
  /** The build of this part's instance; absent when it is the record's own (parts are recorded on different days). */
  wasmSha256?: string;
  deployedLedger: number;
  token: string;
  authority: JointAccount;
  warrant: { id: number; openTx: string; extensionTx: string; newNoticeAt: number; openedAmount: string; sentAmount: string };
  /** `method`: the contract function; every one carries its envelope. */
  transactions: (JointTx & { method: string; command: string })[];
}

/** What the separate run must have handed off, in this order. A checked warrant leaves no delivery to publish: its parts are public since they were posted. */
const HANDED_OFF = {
  open_warrant: ["propose_authority", "open_warrant", "request_extension", "reveal_scope", "publish_delivery", "publish_delivery"],
  open_checked_warrant: ["propose_authority", "open_checked_warrant", "request_extension", "reveal_scope"],
};

/** How many transactions `authority -- publish` hands off for a warrant: the reveal, and one per sealed delivery. */
export const publishHandOffs = (checked: boolean, delivered: number): number => (checked ? 1 : 1 + delivered);

/** The build the instance of the separate part runs. */
export const separateWasm = (r: JointRecord): string => r.separate?.wasmSha256 ?? r.wasmSha256;

export function readJointRecord(path: string): JointRecord {
  const r = JSON.parse(readFileSync(path, "utf8")) as JointRecord;
  if (r.kind !== "warrant-joint-run" || r.version !== 1 || r.network !== "testnet") throw new Error(`${path}: not a recorded run of npm run demo:joint`);
  return r;
}

/**
 * What recording the first run again keeps of the committed record: its
 * `separate` part (npm run demo:joint -- --separate), which that run does not
 * play and the page's build needs. A part recorded with another build keeps
 * that build's hash as its own.
 */
export function keepSeparate(committed: JointRecord | null): (run: JointRecord) => JointRecord {
  const separate = committed?.separate;
  if (!separate) return (run) => run;
  const wasmSha256 = separateWasm(committed);
  return (run) => ({ ...run, separate: wasmSha256 === run.wasmSha256 ? separate : { ...separate, wasmSha256 } });
}

/** Every recorded transaction of both runs, for the network's history archives (history.ts); the refused attempts are in no ledger. */
export function jointTransactions(r: JointRecord): RecordedTx[] {
  const callOf = (t: JointTx): { contract?: string; fn?: string } => {
    if (t.ledger === r.deployedLedger) return { contract: r.contract, fn: "create contract" };
    if (!t.envelope) return {};
    const tx = TransactionBuilder.fromXDR(t.envelope, TESTNET.passphrase);
    const call = describeCall(tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx);
    return { contract: call.contract, fn: call.method };
  };
  return [...r.transactions, ...(r.separate?.transactions ?? [])].map((t) => ({ hash: t.hash, ledger: t.ledger, ...callOf(t), label: t.what }));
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

function coSignedLine(r: { contract: string; transactions: JointTx[] }, a: JointAccount, hash: string, method: string, label: string): CheckLine[] {
  return guarded(label, () => {
    const t = r.transactions.find((x) => x.hash === hash);
    if (!t?.envelope) return [line(false, `${label}: the record has no envelope for ${hash}`)];
    const e = readEnvelope(t.envelope, a);
    const right = e.hash === hash && e.call.account === a.account && e.call.contract === r.contract && e.call.method === method;
    const ok = right && e.signers.unknown === 0 && e.signers.keys.length >= 2 && e.signers.weight >= a.thresholds.medium;
    return [line(ok, `${label} (${hash.slice(0, 8)}...): the envelope ${right ? "hashes to that transaction" : "is NOT that transaction"} and carries ${e.signers.keys.length} valid signature(s): ${e.signers.keys.map((k) => nameOf(a, k)).join(", ") || "none"}`)];
  });
}

/** The separate run from the file alone: every hand-off, in order, signed by both of the authority's keys. */
function separateLines(s: SeparateRun): CheckLine[] {
  const at = "separate processes";
  const methods = s.transactions.map((t) => t.method);
  const expected = methods[1] === "open_checked_warrant" ? HANDED_OFF.open_checked_warrant : HANDED_OFF.open_warrant;
  return [
    ...configurationLines(`${at}: authority`, s.authority, s.authority, "as recorded"),
    line(methods.join() === expected.join() && s.warrant.openTx === s.transactions[1]?.hash && s.warrant.extensionTx === s.transactions[2]?.hash, `${at}: the record holds the hand-offs of register, open, extend and publish (${methods.join(", ")})`),
    ...s.transactions.flatMap((t) => coSignedLine(s, s.authority, t.hash, t.method, `${at}: ${t.method}, from authority -- ${t.command}`)),
    line(s.warrant.openedAmount === s.warrant.sentAmount, `${at}: recorded opening ${xlm(s.warrant.openedAmount)} XLM, the sender's wallet sent ${xlm(s.warrant.sentAmount)} XLM`),
  ];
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
  if (r.separate) {
    if (r.separate.wasmSha256 && r.separate.wasmSha256 !== r.wasmSha256) {
      const code = recordedCodeLine(r.separate.wasmSha256);
      out.push({ ...code, text: `separate processes: ${code.text}` });
    }
    out.push(...separateLines(r.separate));
  }
  return out;
}

/** What the live checks read. */
export interface JointReader {
  signers(account: string): Promise<AccountSigners>;
  warrant(contract: string, id: number): Promise<Pick<Warrant, "authority" | "scopeHash" | "approvals" | "delivered" | "published" | "revealedAt" | "noticeAt"> | null>;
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

/** One recorded envelope against the ledger's, while the RPC keeps it; a hash it does not return as a success is added to `gone`. */
async function inLedger(label: string, hash: string, recorded: string | undefined, reader: JointReader, gone: string[]): Promise<CheckLine> {
  const env = await reader.envelope(hash);
  if (env === null) gone.push(hash);
  if (env === null) return { verdict: "info", text: `${label} (${hash.slice(0, 8)}...): the RPC no longer has it (it keeps about 7 days); its signatures were checked on the recorded envelope, which hashes to it` };
  return line(env === recorded, `${label} (${hash.slice(0, 8)}...): the envelope in the ledger ${env === recorded ? "is" : "is NOT"} the recorded one, with its two signatures`);
}

async function separateLiveLines(s: SeparateRun, reader: JointReader, gone: string[]): Promise<CheckLine[]> {
  const at = "separate processes";
  const now = await reader.signers(s.authority.account);
  const w = await reader.warrant(s.contract, s.warrant.id);
  const out = configurationLines(`${at}: authority`, now, s.authority, "on the ledger now");
  out.push(
    ...guarded(`${at}: warrant ${s.warrant.id}`, () => {
      const args = (hash: string) => readEnvelope(s.transactions.find((t) => t.hash === hash)!.envelope!, s.authority).call.args;
      const ok = w !== null && w.authority === s.authority.account && toHex(w.scopeHash) === args(s.warrant.openTx)[1];
      const moved = w !== null && String(w.noticeAt) === args(s.warrant.extensionTx)[1] && w.noticeAt === s.warrant.newNoticeAt;
      const published = w !== null && w.revealedAt !== null && w.delivered.length === 2 && w.delivered.every((g) => w.published.includes(g));
      return [
        line(ok, `${at}: warrant ${s.warrant.id} on the contract ${shortAddr(s.contract)} was opened by that account, with the scope_hash both parties signed`),
        line(moved && published, `${at}: its notice date is ${moved ? "" : "NOT "}the one both parties asked for, and its trail is ${published ? "" : "NOT "}published`),
      ];
    }),
  );
  for (const t of s.transactions) out.push(await inLedger(`${at}: ${t.method}`, t.hash, t.envelope, reader, gone));
  return out;
}

/** What the ledger says now of the recorded accounts, transactions and warrants. `gone`: the hashes the RPC does not return as a success. */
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
    out.push(await inLedger(label, hash, r.transactions.find((t) => t.hash === hash)?.envelope, reader, gone));
  }
  if (r.separate) out.push(...(await separateLiveLines(r.separate, reader, gone)));
  return { lines: out, gone };
}
