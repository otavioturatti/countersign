/**
 * Joint accounts: one Stellar account whose transactions need several keys.
 *
 * The Warrant contract has no notion of them and needs none. Every contract
 * call of this repository is sent by the caller's own account as the
 * transaction's source, and the contract calls `require_auth()` on it: the
 * host then takes the transaction's own signatures, and the network lets a
 * contract call in only when their weights reach the source account's medium
 * threshold. So an authority or a guardian seat whose account needs two keys
 * acts only when two keys signed.
 *
 *   JointSigner     stands wherever a Keypair signs a transaction: the
 *                   account, and the keys that sign for it on this computer
 *   HandoffSigner   the same with too few keys here: each write becomes a
 *                   signed transaction handed to someone else, not sent
 *   makeJoint       turns an account into a joint one (set_options)
 *   readAccountSigners   its signers and thresholds, from the ledger
 *
 * What this does not do: a transaction with too few signatures is refused
 * before it enters a ledger (txBadAuth), so a refused attempt leaves nothing
 * on chain; what anyone can read there is the account's configuration. And
 * the keys authorize an account's transactions, nothing else: a guardian
 * seat's key share stays whole on the one computer that holds it.
 */

import { Address, Keypair, Operation, StrKey, Transaction, TransactionBuilder, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";

import { asContractError, toError } from "./errors.js";
import { inclusionFee } from "./fee.js";
import { TESTNET } from "./network.js";
import { feeTooLargeForTransaction, rpcServer, submitClassic, waitForTx, type SentTx, type TxPort } from "./tx.js";

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

/**
 * An account and the keys that sign its transactions. As a Keypair it is the
 * account's public half: publicKey() is the account, and sign() throws, so
 * code that forgets the keys fails instead of signing with one of them.
 * Give exactly the keys the threshold needs: the network refuses a
 * transaction with a signature it did not need (txBadAuthExtra).
 */
export class JointSigner extends Keypair {
  readonly keys: readonly Keypair[];

  constructor(account: string, keys: readonly Keypair[]) {
    super({ type: "ed25519", publicKey: StrKey.decodeEd25519PublicKey(account) });
    if (keys.length === 0) throw new Error("a joint signer needs at least one key");
    if (new Set(keys.map((k) => k.publicKey())).size !== keys.length) throw new Error("the same key is given twice");
    this.keys = [...keys];
  }
}

/** The keys that sign a transaction for `signer`: a joint signer's keys, or the Keypair itself. */
export function signingKeys(signer: Keypair): Keypair[] {
  return signer instanceof JointSigner ? [...signer.keys] : [signer];
}

/**
 * What a call commits to by hash only, for whoever is asked to sign it: the
 * transfers of a new warrant with the salt of scope_hash, and the order text
 * with the salt of its commitment. Sealed on chain until the notice date.
 */
export interface CosignSealed {
  scope?: { items: { txHash: string; eventIndex: number; rE: string }[]; salt: string };
  order: { text: string; salt: string };
}

/** Takes a prepared transaction signed by the keys present, with what it commits to by hash, and returns it once it is in a ledger. */
export type HandOff = (tx: Transaction, method: string, sealed?: CosignSealed) => Promise<SentTx>;

/**
 * A joint signer whose other keys are elsewhere. WarrantClient gives it each
 * write: the call is simulated and signed with the keys present, with a time
 * bound of `seconds`, and `finish` gets the transaction. There is no second
 * attempt here: a new one would need the other party's signature again.
 */
export class HandoffSigner extends JointSigner {
  private sealed: CosignSealed | undefined;

  constructor(
    account: string,
    keys: readonly Keypair[],
    readonly seconds: number,
    private readonly finish: HandOff,
    private readonly port?: Pick<TxPort, "getAccount" | "prepareTransaction">,
  ) {
    super(account, keys);
  }

  /** What the next write commits to by hash: it goes with that transaction, and with no other. */
  carry(sealed: CosignSealed): void {
    this.sealed = sealed;
  }

  async handOff(op: xdr.Operation, method: string): Promise<SentTx> {
    const sealed = this.sealed;
    this.sealed = undefined;
    const port = this.port ?? rpcServer();
    let tx: Transaction;
    try {
      const account = await port.getAccount(this.publicKey());
      const raw = new TransactionBuilder(account, { fee: inclusionFee(), networkPassphrase: TESTNET.passphrase }).addOperation(op).setTimeout(this.seconds).build();
      tx = (await port.prepareTransaction(raw)) as Transaction;
    } catch (err) {
      if (feeTooLargeForTransaction(err)) throw new Error(`${method}: its resource fee needs a fee bump, which a hand-off cannot carry; sign it with every key on one computer`);
      const mapped = asContractError(err, method);
      throw mapped === err ? toError(err, method) : mapped;
    }
    tx.sign(...this.keys);
    return this.finish(tx, method, sealed);
  }
}

// ---------------------------------------------------------------- the account

export interface JointPlan {
  cosigners: { key: string; weight: number }[];
  /** Weight of the account's own key; 0 turns it off. */
  masterWeight: number;
  /** The low, medium and high thresholds, all the same: whoever may act may also change the signers, and nobody else. */
  threshold: number;
}

/** The set_options operations of `plan`: the signers, then the weights and thresholds. Refuses a plan that locks the account or lets one key act alone. */
export function jointOps(account: string, plan: JointPlan): xdr.Operation[] {
  const { cosigners, masterWeight, threshold } = plan;
  const keys = cosigners.map((c) => c.key);
  for (const k of keys) if (!StrKey.isValidEd25519PublicKey(k)) throw new Error(`${k} is not an account key (G...)`);
  if (keys.includes(account)) throw new Error("the account's own key is its master key: give it a weight, do not add it as a signer");
  if (new Set(keys).size !== keys.length) throw new Error("the same signer is given twice");
  const weights = [masterWeight, ...cosigners.map((c) => c.weight)];
  for (const n of [...weights, threshold]) if (!Number.isInteger(n) || n < 0 || n > 255) throw new Error("weights and the threshold are whole numbers from 0 to 255");
  if (cosigners.some((c) => c.weight === 0) || threshold === 0) throw new Error("a signer's weight and the threshold are at least 1");
  if (weights.reduce((a, b) => a + b, 0) < threshold) throw new Error("all the keys together do not reach the threshold: nobody could ever sign for this account again");
  if (weights.some((w) => w >= threshold)) throw new Error("one of the keys reaches the threshold alone: the account would not be a joint one");
  return [
    ...cosigners.map((c) => Operation.setOptions({ signer: { ed25519PublicKey: c.key, weight: c.weight } })),
    Operation.setOptions({ masterWeight, lowThreshold: threshold, medThreshold: threshold, highThreshold: threshold }),
  ];
}

/** Turns `master`'s account into a joint one, in one transaction signed by its own key for the last time alone. */
export async function makeJoint(master: Keypair, plan: JointPlan, port?: Pick<TxPort, "getAccount" | "sendTransaction" | "getTransaction">): Promise<SentTx> {
  return submitClassic(master, jointOps(master.publicKey(), plan), "set the joint signers", port ?? rpcServer());
}

export interface AccountSigners {
  account: string;
  masterWeight: number;
  thresholds: { low: number; medium: number; high: number };
  /** `type` is "ed25519" for a key; a signer of another type (a hash, a pre-authorized transaction) is listed too, since it has a weight. */
  signers: { key: string; type: string; weight: number }[];
}

/** The signers and thresholds of an account, from its ledger entry (getLedgerEntries of the RPC). */
export async function readAccountSigners(address: string, port: Pick<rpc.Server, "getLedgerEntries"> = rpcServer()): Promise<AccountSigners> {
  const id = Keypair.fromPublicKey(address).xdrAccountId();
  const res = await port.getLedgerEntries(xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: id })));
  const entry = res.entries[0]?.val.account();
  if (!entry) throw new Error(`the account ${address} does not exist on the testnet`);
  const [master, low, medium, high] = [...entry.thresholds()] as [number, number, number, number];
  return {
    account: address,
    masterWeight: master,
    thresholds: { low, medium, high },
    signers: entry.signers().map((s) => {
      const k = s.key();
      const type = k.switch().name.replace(/^signerKeyType/, "").replace(/^./, (c) => c.toLowerCase());
      return { key: type === "ed25519" ? StrKey.encodeEd25519PublicKey(k.ed25519()) : k.toXDR("hex"), type, weight: s.weight() };
    }),
  };
}

/** Every key with a weight, the master key first. */
export const weightsOf = (a: AccountSigners): { key: string; weight: number }[] => [{ key: a.account, weight: a.masterWeight }, ...a.signers].filter((s) => s.weight > 0).map(({ key, weight }) => ({ key, weight }));

/** The keys that alone reach the medium threshold (a contract call) or the high one (changing the signers): none, for a joint account. */
export function actsAlone(a: AccountSigners): string[] {
  const bar = Math.min(a.thresholds.medium, a.thresholds.high);
  return weightsOf(a).filter((s) => s.weight >= bar).map((s) => s.key);
}

// ---------------------------------------------------------------- the hand-off between two computers

const KIND = "warrant-cosign";

/**
 * The file the first party sends: the signed transaction, and what it commits
 * to by hash (version 1 had no such part). It holds no secret key; with
 * `sealed` it holds what stays sealed on chain until the notice date. Whoever
 * reads it takes nothing from `note`, and `sealed` only after recomputing the
 * call's hashes from it.
 */
export function cosignFileText(tx: Transaction, note: string, sealed?: CosignSealed): string {
  return `${JSON.stringify({ kind: KIND, version: 2, network: "testnet", note, ...(sealed ? { sealed } : {}), envelope: tx.toXDR() }, null, 2)}\n`;
}

function cosignFile(text: string): { envelope: string; sealed?: unknown } {
  let f: { kind?: unknown; version?: unknown; network?: unknown; envelope?: unknown; sealed?: unknown };
  try {
    f = JSON.parse(text) as typeof f;
  } catch {
    throw new Error("not a co-signing file (not JSON)");
  }
  if (f?.kind !== KIND || (f.version !== 1 && f.version !== 2) || f.network !== "testnet" || typeof f.envelope !== "string") throw new Error("not a co-signing file of a version known here for the testnet");
  return { envelope: f.envelope, ...(f.version === 2 && f.sealed !== undefined ? { sealed: f.sealed } : {}) };
}

/** What the file says its call commits to; null when it carries nothing (an old file, or a call that hides nothing). Not checked against the call here. */
export function parseCosignSealed(text: string): CosignSealed | null {
  const { sealed } = cosignFile(text);
  if (sealed === undefined) return null;
  const hex = (v: unknown, bytes: number) => typeof v === "string" && v.length === 2 * bytes && /^[0-9a-f]*$/.test(v);
  const s = sealed as { scope?: { items?: unknown; salt?: unknown }; order?: { text?: unknown; salt?: unknown } } | null;
  const itemOk = (i: { txHash?: unknown; eventIndex?: unknown; rE?: unknown } | null) => hex(i?.txHash, 32) && hex(i?.rE, 64) && Number.isInteger(i?.eventIndex) && (i!.eventIndex as number) >= 0 && (i!.eventIndex as number) <= 0xffffffff;
  const scopeOk = s?.scope === undefined || (Array.isArray(s.scope?.items) && s.scope.items.every(itemOk) && hex(s.scope.salt, 32));
  if (typeof s?.order?.text !== "string" || !hex(s.order.salt, 32) || !scopeOk) throw new Error("the transfers and the order that this co-signing file carries cannot be read: ask for a new file");
  return sealed as CosignSealed;
}

export function parseCosignFile(text: string): Transaction {
  const tx = TransactionBuilder.fromXDR(cosignFile(text).envelope, TESTNET.passphrase);
  if (!(tx instanceof Transaction)) throw new Error("a co-signing file holds a plain transaction, not a fee bump");
  return tx;
}

export interface CosignCall {
  account: string;
  contract: string;
  method: string;
  args: string[];
  /** Unix time after which the network refuses the transaction. */
  expiresAt: number;
}

const shown = (v: unknown): string =>
  v instanceof Uint8Array ? Buffer.from(v).toString("hex") : Array.isArray(v) ? `[${v.map(shown).join(", ")}]` : v !== null && typeof v === "object" ? `{${Object.entries(v).map(([k, x]) => `${k}: ${shown(x)}`).join(", ")}}` : String(v);

/** What a transaction does, read from the transaction itself: one contract call by its source account, or an error. */
export function describeCall(tx: Transaction): CosignCall {
  const op = tx.operations[0];
  if (tx.operations.length !== 1 || op?.type !== "invokeHostFunction" || op.func.switch() !== xdr.HostFunctionType.hostFunctionTypeInvokeContract()) throw new Error("the transaction is not one contract call: do not sign it");
  if (op.source !== undefined && op.source !== tx.source) throw new Error("the call is made by another account than the transaction's: do not sign it");
  const call = op.func.invokeContract();
  return {
    account: tx.source,
    contract: Address.fromScAddress(call.contractAddress()).toString(),
    method: call.functionName().toString(),
    args: call.args().map((a) => shown(scValToNative(a))),
    expiresAt: Number(tx.timeBounds?.maxTime ?? 0),
  };
}

/** Whose signatures `tx` carries, among the keys of `a`: their weight together, and how many signatures are nobody's. */
export function signedBy(tx: Pick<Transaction, "hash" | "signatures">, a: AccountSigners): { keys: string[]; weight: number; unknown: number } {
  const hash = tx.hash();
  const left = weightsOf(a).filter((s) => StrKey.isValidEd25519PublicKey(s.key));
  const keys: string[] = [];
  let weight = 0;
  let unknown = 0;
  for (const s of tx.signatures) {
    const i = left.findIndex((w) => Keypair.fromPublicKey(w.key).verify(hash, s.signature()));
    if (i < 0) {
      unknown += 1;
      continue;
    }
    const [w] = left.splice(i, 1);
    keys.push(w!.key);
    weight += w!.weight;
  }
  return { keys, weight, unknown };
}

/** Adds `key`'s signature to `tx`, or throws and leaves it as it was. `ready`: the weight now reaches the account's threshold. */
export function addSignature(tx: Transaction, key: Keypair, a: AccountSigners): { have: number; needed: number; ready: boolean } {
  const me = key.publicKey();
  const mine = weightsOf(a).find((s) => s.key === me);
  if (!mine) throw new Error(`${me} is not a signer of ${a.account}`);
  const now = signedBy(tx, a);
  const needed = Math.max(a.thresholds.low, a.thresholds.medium, 1);
  if (now.keys.includes(me)) throw new Error(`${me} already signed this transaction`);
  if (now.unknown > 0) throw new Error("a signature on this transaction is not by a current signer of the account for the testnet: ask for a new file");
  if (now.weight >= needed) throw new Error("this transaction already has enough signatures, and the network refuses one with a signature it does not need");
  tx.sign(key);
  const have = now.weight + mine.weight;
  return { have, needed, ready: have >= needed };
}

export interface SendAnswer {
  accepted: boolean;
  hash: string;
  /** The RPC's status: PENDING or DUPLICATE when accepted; ERROR when refused. */
  status: string;
  /** The transaction's result code when refused (txBadAuth, txBadSeq, txTooLate, ...). */
  code?: string;
  /** The network's whole answer when refused (TransactionResult, base64 XDR). */
  errorResultXdr?: string;
}

/** Sends a signed transaction as it is and returns the network's answer. TRY_AGAIN_LATER sends the same one again, which is safe: it can enter once. */
export async function sendOnce(tx: Transaction, port: Pick<TxPort, "sendTransaction"> = rpcServer(), waitMs = 3000): Promise<SendAnswer> {
  const hash = tx.hash().toString("hex");
  let status = "";
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    if (attempt > 1) await sleep(waitMs);
    const r = await port.sendTransaction(tx);
    status = r.status;
    if (status === "TRY_AGAIN_LATER") continue;
    if (status !== "ERROR") return { accepted: true, hash, status };
    return { accepted: false, hash, status, code: r.errorResult?.result().switch().name ?? "unknown", ...(r.errorResult ? { errorResultXdr: r.errorResult.toXDR("base64") } : {}) };
  }
  return { accepted: false, hash, status, code: status };
}

const WHY: Record<string, string> = {
  txBadAuth: "the signatures do not reach the account's threshold",
  txBadAuthExtra: "it carries a signature the account did not need",
  txBadSeq: "the account sent another transaction since this one was made: the first party must make it again",
  txTooLate: "its time bound passed: the first party must make it again",
};

/** The network refused a transaction before it entered a ledger: nothing of it is on chain. */
export class RefusedError extends Error {
  constructor(
    readonly answer: SendAnswer,
    method: string,
  ) {
    const code = answer.code ?? "unknown";
    super(`${method}: transaction refused (${code})${WHY[code] ? `: ${WHY[code]}` : ""}`);
    this.name = "RefusedError";
  }

  get code(): string | undefined {
    return this.answer.code;
  }
}

/** Sends a transaction with all its signatures and waits for it; RefusedError when the network does not let it in. */
export async function submitCosigned(tx: Transaction, method: string, port: Pick<TxPort, "sendTransaction" | "getTransaction"> = rpcServer(), waitMs = 3000): Promise<SentTx> {
  const a = await sendOnce(tx, port, waitMs);
  // The same file sent twice: the RPC refuses a transaction it already took, or keeps saying TRY_AGAIN_LATER.
  if (!a.accepted && (await port.getTransaction(a.hash)).status === rpc.Api.GetTransactionStatus.NOT_FOUND) throw new RefusedError(a, method);
  return waitForTx(a.hash, port as TxPort);
}

/** The first party's wait: a signature does not change a transaction's hash, so it is known before the second one is added. */
export async function waitForCosigned(tx: Transaction, port: Pick<TxPort, "getTransaction"> = rpcServer(), pollMs = 5000): Promise<SentTx> {
  const hash = tx.hash().toString("hex");
  // A minute more than the bound: a transaction sent at the last moment is still being confirmed.
  const until = Number(tx.timeBounds?.maxTime ?? 0) * 1000 + 60_000;
  for (;;) {
    const r = await port.getTransaction(hash).catch(() => null);
    if (r && r.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) return waitForTx(hash, port as TxPort);
    if (Date.now() > until) throw new Error(`nobody completed it before its time bound: transaction ${hash} was never in a ledger and no longer can be. Run the command again`);
    await sleep(pollMs);
  }
}
