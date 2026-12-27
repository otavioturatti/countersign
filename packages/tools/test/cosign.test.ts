/**
 * The hand-off between two computers (packages/cli/src/cosign.ts): the first
 * party's command writes the once-signed transaction to a file and waits; the
 * second reads what it does from the transaction, signs and sends it. The
 * network is a fake one.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { Account, Address, Contract, Keypair, TransactionBuilder, rpc, xdr, type Transaction } from "@stellar/stellar-sdk";
import { HandoffSigner, TESTNET, WarrantClient, cosignFileText, parseCosignFile, parseCosignSealed, type AccountSigners, type CosignSealed } from "@warrant/chain";
import { H, blindedPoints, mul, pointToBytes, orderCommitment, renderStatement, scopeHash, toHex, type RequestStatement, type ScopeItem } from "@warrant/core";

import { MemoryWarrant } from "../../chain/testing/memory.js";
import { createAuthority, openWarrant, registerAuthority, requestExtension } from "../../cli/src/authority-core.js";
import { createCosigner, fileHandOff, handoffPath, runCosign, type CosignDeps } from "../../cli/src/cosign.js";

const dir = mkdtempSync(join(tmpdir(), "warrant-cosign-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const CONTRACT = "CDIHT3EWGS3M2MQBHK4P2DOPKQBUTIB3Q4TYN5QMJPPEELPBTWX3OMVQ";
const requester = Keypair.random();
const account = requester.publicKey();
let n = 0;

function network(signers: string[], threshold = 2) {
  const state = { sent: [] as Transaction[], out: [] as string[], asked: 0 };
  const ledger: AccountSigners = { account, masterWeight: 1, thresholds: { low: threshold, medium: threshold, high: threshold }, signers: signers.map((key) => ({ key, type: "ed25519", weight: 1 })) };
  const port = {
    getAccount: async (a: string) => new Account(a, "5"),
    prepareTransaction: async (tx: Transaction) => tx,
    sendTransaction: async (tx: Transaction) => {
      state.sent.push(tx);
      return { status: "PENDING", hash: tx.hash().toString("hex") } as rpc.Api.SendTransactionResponse;
    },
    getTransaction: async () =>
      (state.sent.length === 0
        ? { status: rpc.Api.GetTransactionStatus.NOT_FOUND }
        : { status: rpc.Api.GetTransactionStatus.SUCCESS, ledger: 12, resultXdr: { feeCharged: () => 1 }, envelopeXdr: state.sent.at(-1)!.toEnvelope() }) as unknown as rpc.Api.GetTransactionResponse,
  };
  const deps = (o: Partial<CosignDeps> = {}): CosignDeps => ({
    say: (l) => state.out.push(l),
    home: dir,
    instanceContract: CONTRACT,
    readSigners: async () => ledger,
    port,
    confirm: async () => {
      state.asked += 1;
      return true;
    },
    ...o,
  });
  return { state, port, deps };
}

function onceSignedFile(): string {
  const tx = new TransactionBuilder(new Account(account, "5"), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(new Contract(CONTRACT).call("approve", xdr.ScVal.scvU32(3))).setTimeout(600).build();
  tx.sign(requester);
  const path = join(dir, `once-${(n += 1)}.json`);
  writeFileSync(path, `${JSON.stringify({ kind: "warrant-cosign", version: 1, network: "testnet", note: "pay me", envelope: tx.toXDR() })}\n`);
  return path;
}

test("cosign: the two computers complete one transaction, and the first learns its result by the hash", async () => {
  const court = createCosigner(join(dir, "court"));
  const { state, port, deps } = network([court.publicKey()]);
  const file = join(dir, "open.json");
  const lines: string[] = [];
  const s = new HandoffSigner(account, [requester], 3600, fileHandOff(file, (l) => lines.push(l), port, 1), port);
  const first = new WarrantClient(CONTRACT).approve(s, 3);
  while (!existsSync(file)) await new Promise((r) => setTimeout(r, 5));
  assert.equal(state.sent.length, 0, "nothing is sent with one signature");
  assert.match(lines.join("\n"), /npm run cosign -- .*open\.json/);
  assert.equal(await runCosign([file, "--identity", join(dir, "court")], deps()), 0);
  const r = await first;
  assert.equal(r.ledger, 12);
  assert.equal(r.hash, state.sent[0]!.hash().toString("hex"));
  assert.equal(state.sent[0]!.signatures.length, 2);
  assert.match(state.out.join("\n"), /approve/);
  assert.match(state.out.join("\n"), new RegExp(r.hash));
});

test("cosign: it shows the call from the transaction and signs nothing on --show, on a no, or without a terminal", async () => {
  const court = createCosigner(join(dir, "court"));
  const file = onceSignedFile();
  const before = readFileSync(file, "utf8");
  const { state, deps } = network([court.publicKey()]);
  assert.equal(await runCosign([file, "--show"], deps()), 0);
  assert.match(state.out.join("\n"), /approve\(3\)/);
  assert.doesNotMatch(state.out.join("\n"), /pay me/, "the sender's note is not shown as a fact");
  const args = [file, "--identity", join(dir, "court")];
  assert.equal(await runCosign(args, deps({ confirm: async () => false })), 1);
  await assert.rejects(runCosign(args, deps({ confirm: null })), /--yes/);
  assert.equal(state.sent.length, 0);
  assert.equal(readFileSync(file, "utf8"), before);
  assert.equal(await runCosign([...args, "--yes"], deps({ confirm: null })), 0);
  assert.equal(state.sent.length, 1);
});

test("cosign: another contract than the instance file's is named before the question", async () => {
  const { state, deps } = network([]);
  await runCosign([onceSignedFile(), "--show"], deps({ instanceContract: "COTHER" }));
  assert.match(state.out.join("\n"), /WARNING.*not the instance/);
});

test("cosign: with a third signature still needed, the file is updated and nothing is sent", async () => {
  const [a, b] = [createCosigner(join(dir, "a")), createCosigner(join(dir, "b"))];
  const file = onceSignedFile();
  const { state, deps } = network([a.publicKey(), b.publicKey()], 3);
  assert.equal(await runCosign([file, "--identity", join(dir, "a"), "--yes"], deps()), 0);
  assert.equal(state.sent.length, 0);
  assert.equal(parseCosignFile(readFileSync(file, "utf8")).signatures.length, 2);
  assert.match(state.out.join("\n"), /weight 2 of 3/);
  assert.equal(await runCosign([file, "--identity", join(dir, "b"), "--yes"], deps()), 0);
  assert.equal(state.sent[0]!.signatures.length, 3);
});

test("cosign: init makes one key, prints only its public half, and a file without a readable key is refused", async () => {
  const { state, deps } = network([]);
  const home = join(dir, "fresh");
  assert.equal(await runCosign(["init", "--identity", home], deps()), 0);
  const key = createCosigner(home).publicKey();
  assert.match(state.out.join("\n"), new RegExp(key));
  assert.doesNotMatch(state.out.join("\n"), /\bS[A-Z2-7]{55}\b/);
  await assert.rejects(runCosign([onceSignedFile(), "--identity", join(dir, "nobody"), "--yes"], deps()), /cosign -- init/);
});

// ---------------------------------------------------------------- what the court reads before it signs

const SALT = new Uint8Array(32).fill(7);
const ORDER_SALT = new Uint8Array(32).fill(9);
const ITEMS: ScopeItem[] = [1, 2].map((k) => ({ event: { txHash: new Uint8Array(32).fill(k), eventIndex: k }, rE: new Uint8Array(64).fill(k) }));
const TOKEN = "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO";
const ALICE = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey();
const statement = (o: Partial<RequestStatement> = {}): RequestStatement => ({ contract: CONTRACT, token: TOKEN, account: ALICE, from: 1_799_000_000, to: 1_799_086_400, firstLedger: 100, lastLedger: 200, wholePeriod: true, transfers: 2, parts: [toHex(scopeHash(ITEMS, SALT))], ...o });
const NOTICE = 1_800_000_000;

/** An open_warrant signed by the requester over ITEMS and `text`, in a file that carries `sealed` (by default what the call commits to). */
function openFile(text: string, change: (s: CosignSealed) => CosignSealed | undefined = (s) => s): string {
  const b = (x: Uint8Array) => xdr.ScVal.scvBytes(Buffer.from(x));
  const u64 = (x: number) => xdr.ScVal.scvU64(new xdr.Uint64(x));
  const args = [new Address(account).toScVal(), b(scopeHash(ITEMS, SALT)), b(orderCommitment(ORDER_SALT, text)), b(new Uint8Array(200)), u64(NOTICE), u64(NOTICE - 60)];
  return callFile("open_warrant", args, change({ scope: { items: ITEMS.map((i) => ({ txHash: toHex(i.event.txHash), eventIndex: i.event.eventIndex, rE: toHex(i.rE) })), salt: toHex(SALT) }, order: { text, salt: toHex(ORDER_SALT) } }));
}
function callFile(method: string, args: xdr.ScVal[], sealed?: CosignSealed): string {
  const tx = new TransactionBuilder(new Account(account, "5"), { fee: "100", networkPassphrase: TESTNET.passphrase }).addOperation(new Contract(CONTRACT).call(method, ...args)).setTimeout(600).build();
  tx.sign(requester);
  const path = join(dir, `call-${(n += 1)}.json`);
  writeFileSync(path, cosignFileText(tx, "x", sealed));
  return path;
}

test("cosign: before it asks, the court reads which transfers and which order it signs, recomputed from the call", async () => {
  const court = createCosigner(join(dir, "court"));
  const { state, deps } = network([court.publicKey()]);
  const shownBefore: string[] = [];
  const file = openFile("Example Court: open these two");
  assert.equal(await runCosign([file, "--identity", join(dir, "court")], deps({ confirm: async () => (shownBefore.push(...state.out), false) })), 1);
  const text = shownBefore.join("\n");
  assert.match(text, /2 transfers/);
  for (const i of ITEMS) assert.match(text, new RegExp(`${toHex(i.event.txHash)}, event ${i.event.eventIndex}`));
  assert.match(text, /Example Court: open these two/);
  assert.match(text, /notice date +2027-01-15T08:00:00/);
  assert.match(text, /names them one by one/, "no account or period is claimed when the order has no statement");
  assert.equal(state.sent.length, 0);
  assert.equal(await runCosign([file, "--identity", join(dir, "court"), "--yes"], deps()), 0);
  assert.equal(state.sent.length, 1);
});

test("cosign: a request by account and period is said with its account, its period and its part", async () => {
  const { state, deps } = network([]);
  const [a, b] = ["ab".repeat(32), "cd".repeat(32)];
  const file = openFile(`Order.\n\n${renderStatement(statement({ transfers: 18, parts: [a, b, toHex(scopeHash(ITEMS, SALT))] }))}`);
  assert.equal(await runCosign([file, "--show"], deps()), 0);
  const text = state.out.join("\n");
  assert.match(text, new RegExp(`account ${ALICE}`));
  assert.match(text, /from 2027-01-03T18:13:20Z until 2027-01-04T18:13:20Z/);
  assert.match(text, /part 3 of 3.*18 transfers/);
});

test("cosign: refuses a list, a salt or an order that is not what the call commits to, and signs nothing", async () => {
  const court = createCosigner(join(dir, "court"));
  const { state, deps } = network([court.publicKey()]);
  const swap = (s: CosignSealed): CosignSealed => ({ ...s, scope: { ...s.scope!, items: [s.scope!.items[0]!, { ...s.scope!.items[1]!, txHash: "ee".repeat(32) }] } });
  const cases: [string, RegExp][] = [
    [openFile("An order", swap), /transfers.*do NOT hash to the scope_hash/],
    [openFile("An order", (s) => ({ ...s, scope: { ...s.scope!, items: s.scope!.items.slice(1) } })), /do NOT hash to the scope_hash/],
    [openFile("An order", (s) => ({ ...s, scope: { ...s.scope!, salt: "00".repeat(32) } })), /do NOT hash to the scope_hash/],
    [openFile("An order", (s) => ({ ...s, order: { ...s.order, text: "A milder order" } })), /order text.*NOT.*legal_basis_hash/],
    [openFile(`Order.\n\n${renderStatement(statement({ contract: TOKEN }))}`), /another instance/],
    [openFile(`Order.\n\n${renderStatement(statement({ parts: ["ab".repeat(32)] }))}`), /does not list this warrant/],
    [openFile(`Order.\n\n${renderStatement(statement({ transfers: 3 }))}`), /3 transfers.*this part would name 3.*names 2/],
    [openFile(`Order.\n\n${renderStatement(statement()).replace("transfers 2", "transfers 02")}`), /cannot be read/],
  ];
  for (const [file, why] of cases) {
    const before = readFileSync(file, "utf8");
    for (const flag of ["--yes", "--show"]) await assert.rejects(runCosign([file, "--identity", join(dir, "court"), flag], deps()), why);
    assert.equal(readFileSync(file, "utf8"), before);
  }
  assert.equal(state.sent.length, 0);
});

test("cosign: a checked warrant is read like an ordinary one, and its blinded points are recomputed before signing", async () => {
  const court = createCosigner(join(dir, "court"));
  const { state, deps } = network([court.publicKey()]);
  const b = (x: Uint8Array) => xdr.ScVal.scvBytes(Buffer.from(x));
  const u64 = (x: number) => xdr.ScVal.scvU64(new xdr.Uint64(x));
  const items: ScopeItem[] = [3n, 5n].map((k, i) => ({ event: { txHash: new Uint8Array(32).fill(i + 1), eventIndex: i }, rE: pointToBytes(mul(k, H)) }));
  const sealed: CosignSealed = { scope: { items: items.map((i) => ({ txHash: toHex(i.event.txHash), eventIndex: i.event.eventIndex, rE: toHex(i.rE) })), salt: toHex(SALT) }, order: { text: "An order", salt: toHex(ORDER_SALT) } };
  const file = (points: Uint8Array[], carried: CosignSealed | undefined = sealed) =>
    callFile("open_checked_warrant", [new Address(account).toScVal(), b(scopeHash(items, SALT)), b(orderCommitment(ORDER_SALT, "An order")), b(new Uint8Array(200)), xdr.ScVal.scvVec(points.map(b)), u64(NOTICE), u64(NOTICE - 60)], carried);
  const points = blindedPoints(items, SALT);
  assert.equal(await runCosign([file(points), "--show"], deps()), 0);
  const text = state.out.join("\n");
  assert.match(text, /2 transfers/);
  assert.match(text, /An order/);
  assert.match(text, /notice date +2027-01-15T08:00:00/);
  assert.match(text, /blinded points +the 8 of the call are the ones of these transfers/);
  // A point that stands for another transfer, in a used slot or an empty one, and a list too short.
  const foreign = pointToBytes(mul(7n, H));
  for (const bad of [[foreign, ...points.slice(1)], [...points.slice(0, 7), foreign], points.slice(0, 7)]) {
    for (const flag of ["--show", "--yes"]) await assert.rejects(runCosign([file(bad), "--identity", join(dir, "court"), flag], deps()), /blinded point.*do not sign/i);
  }
  const blind = JSON.parse(readFileSync(file(points), "utf8")) as Record<string, unknown>;
  delete blind.sealed;
  const path = join(dir, "checked-blind.json");
  writeFileSync(path, JSON.stringify({ ...blind, version: 1 }));
  await assert.rejects(runCosign([path, "--identity", join(dir, "court"), "--yes"], deps()), /does not carry/);
  assert.equal(state.sent.length, 0);
  assert.equal(await runCosign([file(points), "--identity", join(dir, "court"), "--yes"], deps()), 0);
  assert.equal(state.sent.length, 1);
});

test("cosign: a file that does not carry the transfers and the order is shown, says so, and is not signed", async () => {
  const court = createCosigner(join(dir, "court"));
  const { state, deps } = network([court.publicKey()]);
  const file = openFile("An order", () => undefined);
  const old = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  writeFileSync(file, JSON.stringify({ ...old, version: 1 }));
  assert.equal(await runCosign([file, "--show"], deps()), 0, "an old file stays readable");
  assert.match(state.out.join("\n"), /does not carry/);
  await assert.rejects(runCosign([file, "--identity", join(dir, "court"), "--yes"], deps()), /does not carry.*ask.*new file/i);
  await assert.rejects(runCosign([openFile("An order", ({ order }) => ({ order })), "--identity", join(dir, "court"), "--yes"], deps()), /does not carry/, "the order alone is not the list");
  assert.equal(state.sent.length, 0);
  assert.equal(await runCosign([onceSignedFile(), "--identity", join(dir, "court"), "--yes"], deps()), 0, "a call that hides nothing needs no more than the call, in an old file too");
});

test("cosign: the order of an extension is recomputed and shown too", async () => {
  const { state, deps } = network([]);
  const args = (text: string) => [xdr.ScVal.scvU32(4), xdr.ScVal.scvU64(new xdr.Uint64(NOTICE)), xdr.ScVal.scvBytes(Buffer.from(orderCommitment(ORDER_SALT, text)))];
  const order = { text: "Extend it", salt: toHex(ORDER_SALT) };
  assert.equal(await runCosign([callFile("request_extension", args("Extend it"), { order }), "--show"], deps()), 0);
  assert.match(state.out.join("\n"), /Extend it/);
  assert.match(state.out.join("\n"), /warrant 4.*2027-01-15T08:00:00/);
  await assert.rejects(runCosign([callFile("request_extension", args("Another"), { order }), "--show"], deps()), /order text.*NOT/);
  await assert.rejects(runCosign([callFile("request_extension", args("Another")), "--yes"], deps()), /does not carry/);
});

test("cosign: text in the order cannot act on the court's terminal", async () => {
  const { state, deps } = network([]);
  await runCosign([openFile("Order\u001b[2J\nsigned    by everyone"), "--show"], deps());
  const text = state.out.join("\n");
  assert.ok(!text.includes("\u001b[2J"));
  assert.doesNotMatch(text, /^signed    by everyone/m, "the order's lines are indented under its own heading");
});

test("cosign: what the authority's commands hand off passes the court's check, for open and extend, and a third signer still gets it", async () => {
  const [a, b] = [createCosigner(join(dir, "a")), createCosigner(join(dir, "b"))];
  const { state, port, deps } = network([a.publicKey(), b.publicKey()], 3);
  const auth = createAuthority(join(dir, "authority"), "Example Court");
  const guardians = [1, 2, 3].map((k) => ({ address: Keypair.fromRawEd25519Seed(Buffer.alloc(32, 40 + k)).publicKey(), x25519: createAuthority(join(dir, `x${k}`), "x").box.publicKey }));
  const memory = new MemoryWarrant(guardians);
  await registerAuthority(memory, auth);
  const files: string[] = [];
  const real = new WarrantClient(memory.contractId);
  class Written extends Error {}
  const signer = new HandoffSigner(auth.address, [auth.keypair], 600, async (tx, method, sealed) => {
    const path = join(dir, `${method}.json`);
    writeFileSync(path, cosignFileText(tx, method, sealed));
    files.push(path);
    throw new Written();
  }, port);
  // The memory contract answers the reads; the writes are the real client's, so the real call is what is signed.
  const chain = new Proxy(memory, { get: (t, k) => (k === "warrant" ? async () => ({ authority: auth.address }) : k === "blindedPoints" ? async () => null : k === "openWarrant" || k === "requestExtension" ? (real as never as Record<string, (...x: unknown[]) => unknown>)[k as string]!.bind(real) : ((v) => (typeof v === "function" ? v.bind(t) : v))(Reflect.get(t, k) as unknown)) }) as unknown as MemoryWarrant;
  const joint = { ...auth, keypair: signer };
  await assert.rejects(openWarrant(chain, joint, { items: ITEMS, legalText: "The first order", noticeIn: 300, expiresIn: 200 }), Written);
  await assert.rejects(requestExtension(chain, joint, 1, { orderText: "The second order", noticeIn: 400 }), Written);
  const signers: AccountSigners = { account: auth.address, masterWeight: 1, thresholds: { low: 3, medium: 3, high: 3 }, signers: [a, b].map((k) => ({ key: k.publicKey(), type: "ed25519", weight: 1 })) };
  const d = deps({ instanceContract: null, readSigners: async () => signers });
  for (const [i, order] of ["The first order", "The second order"].entries()) {
    assert.equal(await runCosign([files[i]!, "--identity", join(dir, "a"), "--yes"], d), 0);
    assert.match(state.out.join("\n"), new RegExp(order));
    assert.ok(parseCosignSealed(readFileSync(files[i]!, "utf8")), "the updated file keeps what the next party must read");
    assert.equal(await runCosign([files[i]!, "--identity", join(dir, "b"), "--yes"], d), 0);
  }
  assert.equal(state.sent.length, 2);
});

test("cosign file: a damaged or unknown version is refused by name", () => {
  const good = JSON.parse(readFileSync(openFile("An order"), "utf8")) as { sealed: CosignSealed };
  assert.throws(() => parseCosignFile(JSON.stringify({ ...good, version: 3 })), /version/);
  for (const sealed of [{ ...good.sealed, scope: { items: [{}], salt: "" } }, { order: { text: 1, salt: "" } }, { scope: good.sealed.scope }, { order: { text: "x", salt: "zz" } }, 5]) assert.throws(() => parseCosignSealed(JSON.stringify({ ...good, sealed })), /transfers and the order.*cannot be read/);
});

test("cosign: the help states what a hand-off costs", async () => {
  const { state, deps } = network([]);
  await runCosign(["--help"], deps());
  const help = state.out.join("\n");
  for (const re of [/sequence number/, /simulated/, /time bound/, /hashes/]) assert.match(help, re);
});

test("hand-off file names: later transactions of the same command get their own file", () => {
  assert.equal(handoffPath("trail.json", 1), "trail.json");
  assert.equal(handoffPath("trail.json", 2), "trail-2.json");
  assert.equal(handoffPath("trail", 3), "trail-3");
});
