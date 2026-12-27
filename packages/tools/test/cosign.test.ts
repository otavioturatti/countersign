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

import { Account, Contract, Keypair, TransactionBuilder, rpc, xdr, type Transaction } from "@stellar/stellar-sdk";
import { HandoffSigner, TESTNET, WarrantClient, parseCosignFile, type AccountSigners } from "@warrant/chain";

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
