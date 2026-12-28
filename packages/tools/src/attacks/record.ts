/**
 * The record of npm run attacks (contracts/warrant/evidence/testnet-attacks.json;
 * testnet-attacks-dec20.json is the run on the earlier build) and its two checks. recordChecks needs no network: each envelope hashes to
 * the recorded transaction hash under the testnet passphrase, is signed by the
 * account named as the attacker, and calls the function the description names
 * on the recorded contract. chainChecks asks the RPC for each transaction: a
 * transaction the RPC no longer keeps is not passed, it is returned apart, for
 * npm run verify to look up in the network's history archives.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Address, FeeBumpTransaction, Keypair, Transaction, TransactionBuilder, hash, xdr } from "@stellar/stellar-sdk";
import { TESTNET, chainFailure, explorerTx, resultName, type RawRpc } from "@warrant/chain";

import type { CheckLine } from "../checks.js";
import { recordedCodeLine } from "../facts.js";
import type { RecordedTx as HistoryTx } from "../history.js";
import { REPO_ROOT } from "../infra.js";
import { ALL_ATTACKS, CHECKED_REFUSALS } from "./checked-plan.js";
import { ATTACKS, errorCode, type Attack, type Role } from "./plan.js";

export const ATTACKS_RECORD = join(REPO_ROOT, "contracts", "warrant", "evidence", "testnet-attacks.json");
/** What a recorded deployment is called, where the others name a contract function. */
export const DEPLOY = "(deploy)";

export interface RecordedTx {
  hash: string;
  ledger: number;
  at: string;
  /** The signed envelope, base64 XDR. */
  envelope: string;
  resultXdr: string;
  result: string;
  link: string;
}

export interface RecordedAttack extends RecordedTx {
  id: string;
  what: string;
  attacker: { role: Role; address: string };
  contract: string;
  function: string;
  expected: { name: string; code: number };
  /** From the diagnostic events the RPC returned for this transaction; nulls when it returned none. */
  onChain: { error: string | null; code: number | null; diagnosticEvents: string[] };
  /** The same call simulated just before it was sent. Not evidence of what the chain did. */
  simulation: { error: string; code: number | null };
}

export interface HonestStep extends RecordedTx {
  what: string;
  who: string;
  contract: string;
  function: string;
}

export interface AttackRecord {
  version: 1;
  /** The list its attacks come from: plan.ts when absent (the run on warrant-dec20), the refusals of npm run checked-run when "checked", ALL_ATTACKS when "all". */
  plan?: "checked" | "all";
  run: string;
  network: "testnet";
  note: string;
  contract: string;
  wasmSha256: string;
  registry: string;
  token: string;
  accounts: Record<Role | "issuer", string>;
  attacks: RecordedAttack[];
  /** The same instance doing its job, in the same run. */
  honest: HonestStep[];
  /** Read from the chain after the last attack. */
  after: Record<string, unknown>;
}

export function loadAttackRecord(path = ATTACKS_RECORD): AttackRecord {
  const r = JSON.parse(readFileSync(path, "utf8")) as AttackRecord;
  if (r.version !== 1 || r.network !== "testnet" || !Array.isArray(r.attacks) || !Array.isArray(r.honest)) throw new Error(`${path} is not a record of npm run attacks`);
  return r;
}

const planOf = (r: AttackRecord): readonly Attack[] => (r.plan === "all" ? ALL_ATTACKS : r.plan === "checked" ? CHECKED_REFUSALS : ATTACKS);

export interface ExpectedTx {
  hash: string;
  ledger: number;
  expected: "failed" | "success";
  what: string;
  contract: string;
  /** As history.ts names it: "create contract" for a deployment. */
  fn: string;
}

/** Every transaction of the record with what its ledger must say: the attacks failed, the honest steps succeeded. */
export function attackTransactions(r: AttackRecord): ExpectedTx[] {
  const of = <E extends "failed" | "success">(t: RecordedAttack | HonestStep, expected: E) => ({ hash: t.hash, ledger: t.ledger, expected, what: t.what, contract: t.contract, fn: t.function === DEPLOY ? "create contract" : t.function });
  return [...r.attacks.map((a) => of(a, "failed")), ...r.honest.map((h) => of(h, "success"))];
}

/** The same, for the network's history archives (history.ts). */
export const attackHistory = (r: AttackRecord): HistoryTx[] => attackTransactions(r).map(({ what, ...t }) => ({ ...t, label: what.replace(/\.$/, "") }));

const ok = (text: string, tx?: string): CheckLine => ({ verdict: "ok", text, ...(tx ? { tx } : {}) });
const fail = (text: string, tx?: string): CheckLine => ({ verdict: "fail", text, ...(tx ? { tx } : {}) });
const info = (text: string, tx?: string): CheckLine => ({ verdict: "info", text, ...(tx ? { tx } : {}) });
const codeText = (name: string, code: number) => `${name} (${code})`;

/** The contract a createContract operation makes: its address follows from the network, the deployer and the salt. */
function createdContract(preimage: xdr.ContractIdPreimage): string {
  const id = xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({ networkId: hash(Buffer.from(TESTNET.passphrase)), contractIdPreimage: preimage }));
  return Address.contract(hash(id.toXDR())).toString();
}

/** What an envelope calls, read from the envelope alone. */
export function decodeCall(envelope: string): { hash: string; source: string; signed: boolean; contract: string; function: string; wasm: string | null } {
  const outer = TransactionBuilder.fromXDR(envelope, TESTNET.passphrase);
  const tx: Transaction = outer instanceof FeeBumpTransaction ? outer.innerTransaction : outer;
  if (tx.operations.length !== 1) throw new Error("not a single operation");
  const op = tx.operations[0]!;
  if (op.type !== "invokeHostFunction") throw new Error(`the operation is ${op.type}`);
  const h = outer.hash();
  const payer = outer instanceof FeeBumpTransaction ? outer.feeSource : outer.source;
  const signed = outer.signatures.some((s) => Keypair.fromPublicKey(payer).verify(h, s.signature()));
  const base = { hash: h.toString("hex"), source: op.source ?? tx.source, signed };
  const f = op.func;
  if (f.switch().name === "hostFunctionTypeInvokeContract") {
    const c = f.invokeContract();
    return { ...base, contract: Address.fromScAddress(c.contractAddress()).toString(), function: c.functionName().toString(), wasm: null };
  }
  if (f.switch().name === "hostFunctionTypeCreateContractV2") {
    const c = f.createContractV2();
    return { ...base, contract: createdContract(c.contractIdPreimage()), function: DEPLOY, wasm: Buffer.from(c.executable().wasmHash()).toString("hex") };
  }
  throw new Error(`the operation is ${f.switch().name}`);
}

/** Why a recorded transaction does not agree with itself; empty when it does. */
function txProblems(t: RecordedTx, claim: { source?: string; contract: string; function: string }, wants: "failed" | "success"): string[] {
  const out: string[] = [];
  try {
    const d = decodeCall(t.envelope);
    if (d.hash !== t.hash) out.push(`its envelope hashes to ${d.hash}, not to the recorded hash`);
    if (!d.signed) out.push("its envelope is not signed by its source account");
    if (claim.source !== undefined && d.source !== claim.source) out.push(`its source is ${d.source}, not ${claim.source}`);
    if (d.contract !== claim.contract) out.push(`it calls contract ${d.contract}, not ${claim.contract}`);
    if (d.function !== claim.function) out.push(`it calls ${d.function}, not ${claim.function}`);
  } catch (err) {
    out.push(`its envelope does not decode (${err instanceof Error ? err.message : String(err)})`);
  }
  try {
    const name = resultName(t.resultXdr);
    if (name !== t.result) out.push(`its result is ${name}, not ${t.result}`);
    if (wants === "failed" ? name !== "txFailed: invokeHostFunctionTrapped" : !/^tx(FeeBumpInner)?Success/.test(name)) out.push(`its result is ${name}`);
  } catch {
    out.push("its result does not decode");
  }
  if (t.link !== explorerTx(t.hash)) out.push("its link is for another transaction");
  return out;
}

/** The record against itself and against the list of attacks. No network. */
export function recordChecks(r: AttackRecord): CheckLine[] {
  const lines: CheckLine[] = [];
  const plan = planOf(r);
  const missing = plan.filter((p) => r.attacks.filter((a) => a.id === p.id).length !== 1).map((p) => p.id);
  const unknown = r.attacks.filter((a) => !plan.some((p) => p.id === a.id)).map((a) => a.id);
  const all = attackTransactions(r);
  if (missing.length || unknown.length) lines.push(fail(`the record does not hold each attack once (missing or repeated: ${missing.join(", ") || "none"}; unknown: ${unknown.join(", ") || "none"})`));
  else if (new Set(all.map((t) => t.hash)).size !== all.length) lines.push(fail("the record names one transaction twice"));
  else lines.push(ok(`the record holds each of the ${plan.length} attacks once, against contract ${r.contract}, and ${r.honest.length} honest steps of the same run`));

  for (const a of r.attacks) {
    const p = plan.find((x) => x.id === a.id);
    if (!p) continue;
    const code = errorCode(p.error);
    const why = txProblems(a, { source: r.accounts[p.attacker], contract: r.contract, function: p.fn }, "failed");
    if (a.what !== p.what || a.function !== p.fn || a.contract !== r.contract || a.attacker.role !== p.attacker || a.attacker.address !== r.accounts[p.attacker]) why.push("its description is not the one of this attack");
    if (a.expected.name !== p.error || a.expected.code !== code) why.push(`it expects ${codeText(a.expected.name, a.expected.code)}, not ${codeText(p.error, code)}`);
    const f = chainFailure(a.onChain.diagnosticEvents, r.contract);
    if (f.contractCode !== a.onChain.code || f.error !== a.onChain.error) why.push(`its diagnostic events say ${f.error ?? "nothing"}, not ${a.onChain.error ?? "nothing"}`);
    if (a.onChain.error !== null && a.onChain.code !== code) why.push(`the chain answered ${a.onChain.error}, not ${codeText(p.error, code)}`);
    if (a.simulation.code !== code) why.push(`its simulation says ${a.simulation.error}`);
    const evidence = a.onChain.code === null ? "code from simulation only" : "code from the transaction's diagnostic events";
    lines.push(why.length ? fail(`${a.id}: ${why.join("; ")}`, a.hash) : ok(`${a.id}: ${p.attacker}, ${p.fn}, refused with ${codeText(p.error, code)}, ${evidence}`, a.hash));
  }

  let good = 0;
  for (const h of r.honest) {
    const why = txProblems(h, { contract: h.contract, function: h.function }, "success");
    if (why.length) lines.push(fail(`honest step "${h.what}": ${why.join("; ")}`, h.hash));
    else good += 1;
  }
  const deploy = r.honest.find((h) => h.function === DEPLOY && h.contract === r.contract);
  let wasm: string | null = null;
  try {
    wasm = deploy ? decodeCall(deploy.envelope).wasm : null;
  } catch {
    // reported above
  }
  if (wasm !== r.wasmSha256) lines.push(fail(`the record's deployment does not create contract ${r.contract} with wasm ${r.wasmSha256}`));
  lines.push(recordedCodeLine(r.wasmSha256));
  if (r.honest.length > 0 && good === r.honest.length) lines.push(ok(`honest path of the same run: ${good} successful transactions, each envelope matching its hash and its call, the deployment of this contract included`));
  if (r.honest.length === 0) lines.push(fail("the record has no honest step: nothing shows that the instance was working"));
  return lines;
}

interface RpcTx {
  status: string;
  ledger?: number;
  oldestLedger?: number;
  envelopeXdr?: string;
  diagnosticEventsXdr?: string[];
}

/** Each recorded transaction against the RPC, while it still has it. `gone`: the hashes the RPC no longer keeps, checked nowhere here. */
export async function chainChecks(r: AttackRecord, raw: RawRpc): Promise<{ lines: CheckLine[]; gone: string[] }> {
  const lines: CheckLine[] = [];
  const gone: string[] = [];
  /** Null when the RPC no longer keeps the ledger; otherwise what does not match. */
  const read = async (t: RecordedTx, status: "FAILED" | "SUCCESS"): Promise<{ tx: RpcTx; why: string[] } | null> => {
    const tx = (await raw("getTransaction", { hash: t.hash })) as RpcTx;
    if (tx.status === "NOT_FOUND") {
      if (tx.oldestLedger === undefined || t.ledger < tx.oldestLedger) return null;
      return { tx, why: [`the RPC keeps ledgers from ${tx.oldestLedger} and has no such transaction`] };
    }
    const why: string[] = [];
    if (tx.status !== status) why.push(`the chain says ${tx.status}, the record says ${status}`);
    if (tx.ledger !== t.ledger) why.push(`it is in ledger ${tx.ledger}, not ${t.ledger}`);
    if (tx.envelopeXdr !== t.envelope) why.push("its envelope on chain is not the recorded one");
    return { tx, why };
  };
  for (const a of r.attacks) {
    const got = await read(a, "FAILED");
    if (got === null) {
      gone.push(a.hash);
      lines.push(info(`${a.id}: the RPC no longer keeps ledger ${a.ledger}, nor the error code of this transaction`, a.hash));
      continue;
    }
    const f = chainFailure(got.tx.diagnosticEventsXdr ?? [], r.contract);
    if (got.why.length === 0 && f.error !== null && f.contractCode !== a.expected.code) got.why.push(`the chain answered ${f.error}, not ${codeText(a.expected.name, a.expected.code)}`);
    const code = f.contractCode === null ? "the RPC gave no error code for it" : `with ${codeText(a.expected.name, a.expected.code)}`;
    lines.push(got.why.length ? fail(`${a.id}: ${got.why.join("; ")}`, a.hash) : ok(`${a.id}: FAILED on testnet in ledger ${a.ledger}, ${code}`, a.hash));
  }
  let good = 0;
  let old = 0;
  for (const h of r.honest) {
    const got = await read(h, "SUCCESS");
    if (got === null) {
      gone.push(h.hash);
      old += 1;
    } else if (got.why.length) lines.push(fail(`honest step "${h.what}": ${got.why.join("; ")}`, h.hash));
    else good += 1;
  }
  if (good > 0) lines.push(ok(`honest path: ${good} of ${r.honest.length} transactions succeeded on testnet, as recorded`));
  if (old > 0) lines.push(info(`honest path: the RPC no longer keeps the ledgers of ${old} of ${r.honest.length} transactions`));
  return { lines, gone };
}
