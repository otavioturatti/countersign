/**
 * The rendezvous of the three-machines run: how four computers that share
 * nothing but the public testnet find each other.
 *
 *   the board      one account per run. Its key comes from the public run id
 *                  and attempt, so anyone can derive it, and anyone can write
 *                  to it. It holds four data entries, one per role, each the
 *                  32 bytes of an address, and nothing else.
 *   own accounts   everything a role says is in data entries of its own
 *                  account, which only its own key can write: which board and
 *                  role it stands for, its operating system, its X25519 key,
 *                  its status, and, for the coordinator, the instance file.
 *
 * A slot of the board counts only when the account it names points back at
 * that board and role, so nobody can put someone else's account there. An
 * outsider can still put an account of their own, or garbage: the machine
 * whose slot was taken finds the contract without its address and stops, and
 * the last job compares the contract with what the jobs themselves printed.
 * The worst outcome is a failed run. Nothing here is secret or trusted.
 */

import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

import { Keypair, Operation, xdr } from "@stellar/stellar-sdk";
import { rpcServer, submitClassic, type SentTx } from "@warrant/chain";

export const GUARDIANS = [1, 2, 3] as const;
export const guardianSlot = (i: number): string => `guardian-${i}`;
export const COORDINATOR_SLOT = "coordinator";

export interface RunId {
  repository: string;
  runId: string;
  attempt: string;
}

/** The public name of a run, from which its board is derived. */
export function runLabel(r: RunId): string {
  const label = `${r.repository}/${r.runId}/${r.attempt}`;
  if (!/^[\w.-]+\/[\w.-]+\/[\w-]+\/\d+$/.test(label)) throw new Error(`not a run: ${JSON.stringify(label)} (owner/repository, run id, attempt)`);
  return label;
}

/** The board's key. Public by construction: it protects nothing. */
export function boardKeypair(label: string): Keypair {
  return Keypair.fromRawEd25519Seed(createHash("sha256").update(`warrant machines board v1\n${label}`).digest());
}

/** One short plain line out of text somebody else wrote: no markup, no line break, nothing GitHub reads as a workflow command. */
export function plain(text: string, max = 64): string {
  return text
    .replace(/::+/g, " ")
    .replace(/:(?! )/g, " ")
    .replace(/[^A-Za-z0-9 .,:_-]+/g, " ")
    .replace(/ +/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

// ---------------------------------------------------------------- data entries

export interface Entry {
  name: string;
  value: Uint8Array;
}

/** The values of `names` on an account, null for each it does not have, read in as few calls as the RPC allows. */
export type DataReader = (account: string, names: string[]) => Promise<(Buffer | null)[]>;

export const readData: DataReader = async (account, names) => {
  const keys = names.map((n) => xdr.LedgerKey.data(new xdr.LedgerKeyData({ accountId: Keypair.fromPublicKey(account).xdrAccountId(), dataName: n })));
  const byKey = new Map<string, Buffer>();
  for (let i = 0; i < keys.length; i += READ) {
    const res = await rpcServer().getLedgerEntries(...keys.slice(i, i + READ));
    for (const e of res.entries) byKey.set(e.key.toXDR("base64"), Buffer.from(e.val.data().dataValue()));
  }
  return keys.map((k) => byKey.get(k.toXDR("base64")) ?? null);
};

export const dataOps = (entries: readonly Entry[], source?: string): xdr.Operation[] =>
  entries.map((e) => Operation.manageData({ name: e.name, value: Buffer.from(e.value), ...(source ? { source } : {}) }));

/** Writes entries on the signer's own account and, with `board`, the signer's address into its slot, in one transaction. */
export function announce(signer: Keypair, own: readonly Entry[], board?: { keypair: Keypair; slot: string }): Promise<SentTx> {
  const ops = dataOps(own);
  if (board) ops.push(...dataOps([{ name: board.slot, value: signer.rawPublicKey() }], board.keypair.publicKey()));
  const server = rpcServer();
  // submitClassic signs for the signer; an operation on the board needs the board's signature too.
  const port: Parameters<typeof submitClassic>[3] = {
    getAccount: (a) => server.getAccount(a),
    getTransaction: (h) => server.getTransaction(h),
    sendTransaction: (tx) => {
      if (board) tx.sign(board.keypair);
      return server.sendTransaction(tx);
    },
  };
  return submitClassic(signer, ops, "announce on the board", port);
}

// ---------------------------------------------------------------- documents

const CHUNK = 64;
/** Pieces per transaction (the network takes 100 operations). */
const BATCH = 95;
/** The sealed order of a checked warrant is four boxes of 4.4 KB (one size for every order), so a document takes several transactions. */
const MAX_CHUNKS = 5 * BATCH;
const MAX_JSON = 256 * 1024;
/** Keys the RPC reads in one call. */
const READ = 200;

const sha256 = (b: Uint8Array): Buffer => createHash("sha256").update(b).digest();

/** A document as data entries: `name` holds its length and SHA-256, `name.0`, `name.1`, ... the gzip of its JSON. */
export function encodeBlob(name: string, doc: unknown): Entry[] {
  const body = gzipSync(Buffer.from(JSON.stringify(doc), "utf8"), { level: 9 });
  const n = Math.ceil(body.length / CHUNK);
  if (n > MAX_CHUNKS) throw new Error(`the document ${name} is too large to announce (${body.length} bytes)`);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  return [{ name, value: Buffer.concat([length, sha256(body)]) }, ...Array.from({ length: n }, (_, i) => ({ name: `${name}.${i}`, value: body.subarray(i * CHUNK, (i + 1) * CHUNK) }))];
}

/** The transactions of a document: its pieces first and its header in the last one, so nobody sees a header before the pieces it counts. */
export function blobBatches(entries: readonly Entry[]): Entry[][] {
  const [header, ...pieces] = entries;
  const out: Entry[][] = [];
  for (let i = 0; i < pieces.length; i += BATCH) out.push(pieces.slice(i, i + BATCH));
  out[out.length - 1]!.push(header!);
  return out;
}

/** Writes a document on the signer's own account; the last transaction, which makes it readable. */
export async function announceBlob(signer: Keypair, name: string, doc: unknown): Promise<SentTx> {
  let last: SentTx | undefined;
  for (const batch of blobBatches(encodeBlob(name, doc))) last = await announce(signer, batch);
  return last!;
}

/** How many pieces a header announces. */
function chunksOf(header: Buffer): number {
  const length = header.length === 36 ? header.readUInt32BE(0) : 0;
  const n = Math.ceil(length / CHUNK);
  if (n < 1 || n > MAX_CHUNKS) throw new Error("the document's header has no usable length");
  return n;
}

export function decodeBlob(header: Buffer, chunks: readonly (Buffer | null)[]): unknown {
  chunksOf(header);
  if (chunks.some((c) => c === null)) throw new Error("a piece of the document is missing");
  const body = Buffer.concat(chunks as Buffer[]).subarray(0, header.readUInt32BE(0));
  if (!sha256(body).equals(header.subarray(4))) throw new Error("the document does not match its SHA-256");
  return JSON.parse(gunzipSync(body, { maxOutputLength: MAX_JSON }).toString("utf8"));
}

/** A document on an account, or null when it is not there yet. */
export async function readBlob(read: DataReader, account: string, name: string): Promise<unknown | null> {
  const [header] = await read(account, [name]);
  if (!header) return null;
  return decodeBlob(header, await read(account, Array.from({ length: chunksOf(header) }, (_, i) => `${name}.${i}`)));
}

// ---------------------------------------------------------------- slots and status

export type Slot =
  | { kind: "empty" }
  | { kind: "invalid"; why: string }
  | { kind: "ok"; address: string; os: string; /** The guardian's X25519 key (absent for the coordinator). */ x25519?: Uint8Array };

/** The role a slot names, if the account it names announced itself for this board and this role. */
export async function readSlot(read: DataReader, board: string, slot: string): Promise<Slot> {
  const [value] = await read(board, [slot]);
  if (!value) return { kind: "empty" };
  if (value.length !== 32) return { kind: "invalid", why: `slot ${slot} does not hold an address` };
  const address = new Keypair({ type: "ed25519", publicKey: value }).publicKey();
  const [run, role, os, x25519] = await read(address, ["run", "role", "os", "x25519"]);
  if (!run?.equals(Keypair.fromPublicKey(board).rawPublicKey()) || role?.toString("utf8") !== slot) return { kind: "invalid", why: `slot ${slot} names ${address}, which did not announce itself for it` };
  if (x25519 && (x25519.length !== 32 || x25519.every((b) => b === 0))) return { kind: "invalid", why: `${address} announced no usable X25519 key` };
  return { kind: "ok", address, os: plain(os?.toString("utf8") ?? "") || "not stated", ...(x25519 ? { x25519: new Uint8Array(x25519) } : {}) };
}

export const READY = "ready";
export const DONE = "done";
export const failedStatus = (why: string): Entry => ({ name: "status", value: Buffer.from(plain(`failed: ${why}`)) });
export const statusEntry = (status: typeof READY | typeof DONE): Entry => ({ name: "status", value: Buffer.from(status) });

/** What a role last said of itself, or null. */
export async function readStatus(read: DataReader, address: string): Promise<string | null> {
  const [s] = await read(address, ["status"]);
  return s ? plain(s.toString("utf8")) : null;
}
