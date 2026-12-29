/**
 * npm run verify on the parts of one request by account and period
 * (src/request-checks.ts), live and from a recorded snapshot, and the
 * account's transfers read from the network's history archives
 * (src/request-history.ts). In-memory contract, fake archives, no network.
 */

import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { gzipSync } from "node:zlib";

import { Account, Address, Keypair, Operation, SorobanDataBuilder, StrKey, TransactionBuilder, nativeToScVal, xdr, type Transaction } from "@stellar/stellar-sdk";
import { TESTNET } from "@warrant/chain";
import { orderCommitment, pointFromBytes, pointToBytes, renderStatement, fromHex, toHex, type RequestRead } from "@warrant/core";

import { syntheticTransfer, type SyntheticTransfer } from "../../chain/testing/memory.js";
import { openWarrant, publishTrail, publishableOrders } from "../../cli/src/authority-core.js";
import { openRequest, prepareRequest } from "../../cli/src/request.js";
import { approveAndDeliver } from "../../guardian/src/guardian.js";
import { runHolder } from "../src/holder-cli.js";
import { HISTORY_ARCHIVES, streamOf, type HistoryFetch } from "../src/history.js";
import { REPO_ROOT } from "../src/infra.js";
import { readAccountHistory } from "../src/request-history.js";
import { requestChecks, requestsOf, statementChecks } from "../src/request-checks.js";
import { parseSnapshot, toJsonText } from "../src/snapshot.js";
import { parseVerifyArgs, runVerify, type VerifyDeps } from "../src/verify.js";
import { LEGAL, quorumOnly, scenario, transferJson, type Scenario } from "./helpers.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-request-"));
  made.push(d);
  return d;
};
function pinnedRoot(): string {
  const d = tmp();
  for (const f of ["deployments/warrant-wasm.json", "deployments/confidential-token.json", "wasm/SHA256SUMS", ...["register", "withdraw", "transfer", "spender_transfer", "set_spender"].map((c) => `vendor/confidential-sdk/circuits/vks/${c}.vk.bin`)]) {
    mkdirSync(dirname(join(d, f)), { recursive: true });
    copyFileSync(join(REPO_ROOT, f), join(d, f));
  }
  return d;
}

const [ALICE, BOB, CAROL] = [1, 2, 3].map((n) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)).publicKey()) as [string, string, string];
const T0 = 1_799_000_000;
const closeOf = (ledger: number) => T0 + ledger * 5;

interface World {
  sc: Scenario;
  list: SyntheticTransfer[];
  /** The transactions behind the list, by ledger, for a fake history archive. */
  ledgers: Record<number, Entry[]>;
  query: { contract: string; token: string; account: string; from: number; to: number };
  /** The oldest ledger the RPC still has. */
  rpc: { oldest: number };
  network(): RequestRead;
}

/** The scenario of helpers.ts (warrant 1 is an ordinary order) and nine transfers of Alice in the period, one after it, one of Carol to Bob in it. */
async function world(): Promise<World> {
  const sc = await scenario();
  const K = pointFromBytes((await sc.chain.groupKey())!.key);
  const list: SyntheticTransfer[] = [];
  const ledgers: Record<number, Entry[]> = {};
  const add = (from: string, to: string, ledger: number) => {
    const t = syntheticTransfer(K, 10_000_000n);
    const tx = call("confidential_transfer", [from, to], { contract: sc.info.token, token: sc.info.token });
    (ledgers[ledger] ??= []).push({ tx });
    t.ledger = ledger;
    t.event.txHash = new Uint8Array(tx.hash());
    Object.assign(t.transfer, { from, to, ledger, txHash: toHex(t.event.txHash) });
    sc.transfers.add(t);
    list.push(t);
  };
  for (let i = 0; i < 9; i += 1) add(i % 3 === 2 ? BOB : ALICE, i % 3 === 2 ? ALICE : BOB, 110 + i);
  add(ALICE, BOB, 210);
  add(CAROL, BOB, 112);
  const rpc = { oldest: 1 };
  const query = { contract: sc.chain.contractId, token: sc.info.token, account: ALICE, from: closeOf(100), to: closeOf(200) };
  const network = (): RequestRead => ({
    source: "rpc",
    firstLedger: Math.max(100, rpc.oldest),
    lastLedger: 199,
    startKnown: rpc.oldest <= 100,
    endKnown: true,
    transfers: list.filter((t) => [t.transfer.from, t.transfer.to].includes(ALICE) && t.ledger >= Math.max(100, rpc.oldest) && t.ledger < 200).map((t) => ({ txHash: toHex(t.event.txHash), eventIndex: t.event.eventIndex, ledger: t.ledger, closedAt: closeOf(t.ledger), from: t.transfer.from, to: t.transfer.to, rE: toHex(pointToBytes(t.transfer.rE)) })),
    bySpender: [],
    undecided: [],
  });
  const before = sc.reader.transfer;
  sc.reader.transfer = async (ref) => {
    const t = list.find((x) => toHex(x.event.txHash) === toHex(ref.txHash));
    return t ? transferJson(t, "") : before(ref);
  };
  sc.reader.accountTransfers = async (q) => {
    assert.deepEqual([q.token, q.account, q.from, q.to], [query.token, ALICE, query.from, query.to]);
    return network();
  };
  return { sc, list, ledgers, query, rpc, network };
}

/** Opens the parts over what `change` makes of the network's list; with `finish`, two guardians deliver, the notice date passes, and the scopes and order texts are published. */
async function request(w: World, change: (ts: RequestRead["transfers"]) => RequestRead["transfers"] = (ts) => ts, opts: { finish?: boolean; only?: number } = {}) {
  const { sc } = w;
  const read = w.network();
  const p = prepareRequest(w.query, { ...read, transfers: change(read.transfers) });
  const o = { legalText: LEGAL, noticeIn: 120, expiresIn: 100 };
  const file = (x: { legalHash: Uint8Array; legalDocument: never }) => ((sc.info.sealedDocuments ??= {})[toHex(x.legalHash)] = sc.instance.sealedDocuments[toHex(x.legalHash)] = x.legalDocument);
  if (opts.only !== undefined) p.parts.length = opts.only;
  const parts = await openRequest(sc.chain, sc.auth, p, o, (x) => file(x as never));
  if (opts.finish !== false) {
    for (const part of parts) for (const g of [1, 0, 1]) await approveAndDeliver(sc.ctxs[g]!, part.id, { waitSeconds: 0, emit: () => undefined, recordFromReading: true });
    sc.chain.clock += 200;
    for (const part of parts) await reveal(sc, part.id);
  }
  return { ...p, ids: parts.map((x) => x.id) };
}

async function reveal(sc: Scenario, id: number): Promise<void> {
  await publishTrail(sc.chain, sc.auth, id);
  const out = await publishableOrders(sc.chain, sc.auth, { sealedDocuments: sc.info.sealedDocuments ?? {} }, id, {});
  sc.info.publishedDocuments = { ...(sc.info.publishedDocuments ?? {}), ...Object.fromEntries(out.documents.map((d) => [d.hash, d.document])) };
}

async function verify(sc: Scenario | null, argv: string[], extra: Partial<VerifyDeps> = {}) {
  const out: string[] = [];
  const code = await runVerify(parseVerifyArgs(argv), {
    out: (l) => out.push(l),
    root: pinnedRoot(),
    env: {},
    reader: () => {
      if (!sc) throw new Error("no network in this test");
      return { reader: sc.reader, info: sc.info };
    },
    sleep: async () => undefined,
    registry: quorumOnly,
    historyFetch: async () => Promise.reject(new Error("no archive in this test")),
    ...extra,
  });
  const text = out.join("\n").replace(/\u001b\[\d+m/g, "");
  return { code, text, section: text.slice(text.indexOf("\nRequest"), text.includes("facts checked") ? text.lastIndexOf("\n\n") : undefined) };
}
const TARGET = ["--contract", "CABC"];

test("verify: the parts of a request that name exactly what the network shows, live and from the snapshot", async () => {
  const w = await world();
  const r = await request(w);
  assert.deepEqual(r.ids, [2, 3]);
  const v = await verify(w.sc, [...TARGET, "--warrant", "2", "--warrant", "3"]);
  assert.match(v.section, /Request by account and period: warrants 2, 3/);
  assert.match(v.section, new RegExp(`every transfer of account ${ALICE}`));
  assert.match(v.section, /ok +COMPLETE: warrants 2, 3 together name exactly the 9 transfers the network shows for that account and period \(ledgers 100 to 199/);
  assert.equal(v.code, 0, v.text);
  const snapshot = join(tmp(), "snapshot.json");
  writeFileSync(snapshot, toJsonText(await w.sc.snapshot()));
  const offline = await verify(null, ["--snapshot", snapshot, "--warrant", "2", "--warrant", "3"]);
  assert.equal(offline.code, 0, offline.text);
  assert.match(offline.section, /COMPLETE: warrants 2, 3/);
  assert.match(offline.section, /as this snapshot recorded it/);
});

test("verify: a transfer left out, one of another account, one outside the period, and one named twice are each named, and fail", async () => {
  const cases: [string, (w: World) => (ts: RequestRead["transfers"]) => RequestRead["transfers"], RegExp][] = [
    ["missing", () => (ts) => ts.slice(1), /FAIL +MISSING: .*#\d+ in ledger 110/],
    ["foreign", (w) => (ts) => [...ts.slice(0, 8), { ...ts[8]!, ...other(w, 10) }], /FAIL +EXTRA: .*another account/],
    ["outside", (w) => (ts) => [...ts, { ...ts[0]!, ...other(w, 9) }], /FAIL +EXTRA: .*outside the period/],
    ["twice", () => (ts) => [...ts, ts[0]!], /FAIL +REPEATED: .*parts 1 and 2/],
  ];
  for (const [name, change, why] of cases) {
    const w = await world();
    await request(w, change(w), { finish: false });
    // The guardians refuse such a request: the authority reveals it all the same, and anyone sees why.
    w.sc.chain.clock += 200;
    for (const id of [2, 3]) if (await w.sc.chain.warrant(id)) await forceReveal(w.sc, id);
    const v = await verify(w.sc, TARGET);
    assert.match(v.section, why, `${name}: ${v.section}`);
    assert.doesNotMatch(v.section, /\bCOMPLETE:/);
    assert.equal(v.code, 1);
  }
});

const other = (w: World, i: number) => {
  const t = w.list[i]!;
  return { txHash: toHex(t.event.txHash), eventIndex: t.event.eventIndex, ledger: t.ledger, from: t.transfer.from, to: t.transfer.to, rE: toHex(pointToBytes(t.transfer.rE)) };
};

/** The scope and the order text as anyone with the authority's copy could show them, whatever the state of the warrant. */
async function forceReveal(sc: Scenario, id: number): Promise<void> {
  const { decodeScope, instanceCtx, networkId, openEnvelope, openOrderText, scopeEnvelopeInfo } = await import("@warrant/core");
  const w = (await sc.chain.warrant(id))!;
  const inst = instanceCtx(networkId(TESTNET.passphrase), sc.chain.contractId);
  const scope = decodeScope(openEnvelope(sc.auth.box, 3, await sc.chain.envelope(id), scopeEnvelopeInfo(inst, w.authority, w.legalBasisHash, w.scopeHash)));
  const real = sc.chain.scope.bind(sc.chain);
  sc.chain.scope = async (k) => (k === id ? { ...scope, revealedAt: sc.chain.clock } : real(k));
  const hash = toHex(w.legalBasisHash);
  const text = openOrderText(sc.auth.box, 0, fromHex(sc.info.sealedDocuments![hash]!.boxes["0"]!), inst, sc.auth.address, w.legalBasisHash);
  assert.ok(text.ok);
  sc.info.publishedDocuments = { ...(sc.info.publishedDocuments ?? {}), [hash]: { text: text.text, salt: toHex(text.salt) } };
}

test("verify: a part never opened fails; a part still sealed, and a period the network no longer shows, are SKIP lines, never complete", async () => {
  const lone = await world();
  await request(lone, undefined, { only: 1 });
  const a = await verify(lone.sc, TARGET);
  assert.match(a.section, /FAIL +part 2 of 2: no warrant on this instance has the scope hash/);
  assert.equal(a.code, 1);

  const half = await world();
  await request(half, undefined, { finish: false });
  half.sc.chain.clock += 200;
  await forceReveal(half.sc, 2);
  const b = await verify(half.sc, TARGET);
  assert.match(b.section, /SKIP +CANNOT TELL .*part 2 \(warrant 3, \w+\) is still sealed/);
  assert.doesNotMatch(b.section, /\bCOMPLETE:/);

  const old = await world();
  await request(old);
  old.rpc.oldest = 115;
  const c = await verify(old.sc, [...TARGET, "--warrant", "2", "--warrant", "3"]);
  assert.match(c.section, /SKIP +CANNOT TELL .*cannot tell before ledger 115/);
  assert.match(c.section, /no archive in this test/, "the history archives were asked, and why they did not answer is said");
  assert.equal(c.code, 3, c.text);
  // The same warrants with two archives that answer: the period is read from them.
  const files = archive(old.ledgers);
  const d = await verify(old.sc, [...TARGET, "--warrant", "2", "--warrant", "3"], { historyFetch: fetchFrom(files, files) });
  assert.match(d.section, /COMPLETE: warrants 2, 3 .*read from the network's history archives, core_testnet_001 and core_testnet_002 agree/);
  assert.equal(d.code, 0, d.text);
  const more = archive({ ...old.ledgers, 113: [...old.ledgers[113]!, { tx: call("confidential_transfer", [ALICE, CAROL], { contract: old.query.token, token: old.query.token }) }] });
  assert.match((await verify(old.sc, TARGET, { historyFetch: fetchFrom(more, more) })).section, /FAIL +MISSING: transfer [0-9a-f]{64} in ledger 113/);
});

test("verify --statement: the one the chain commits to is found; another one, or one still sealed, is not taken as it", async () => {
  const w = await world();
  const r = await request(w);
  const file = join(tmp(), "statement.txt");
  const run = async (text: string) => {
    writeFileSync(file, text);
    return verify(w.sc, [...TARGET, "--warrant", "2", "--statement", file]);
  };
  const text = renderStatement(r.statement);
  const good = await run(`${text}\n`);
  assert.match(good.section, /ok +the statement in .* is the one in the order text of warrants 2, 3/);
  assert.equal(good.code, 0, good.text);
  const changed = await run(text.replace("until 2027", "until 2028"));
  assert.match(changed.text, /FAIL +the statement in .* is not the one committed on chain: the order text of warrant 2/);
  assert.equal(changed.code, 1);
  assert.match((await run(text.replace("transfers 9", "transfers 09"))).text, /FAIL +the statement in .*not in the form/);
  assert.match((await run(renderStatement({ ...r.statement, parts: ["ab".repeat(32), "cd".repeat(32)] }))).text, /FAIL +the statement in .*no warrant of this instance/);
  const sealed = await world();
  const q = await request(sealed, undefined, { finish: false });
  writeFileSync(file, renderStatement(q.statement));
  const s = await verify(sealed.sc, [...TARGET, "--warrant", "2", "--statement", file]);
  assert.match(s.text, /SKIP +the statement in .*still sealed/);
  assert.notEqual(s.code, 0);
});

test("verify: an order text without a statement adds nothing, and one whose salt does not open the commitment is not read as a request", async () => {
  const plain = await world();
  assert.doesNotMatch((await verify(plain.sc, TARGET)).text, /Request/);
  const w = await world();
  const r = await request(w, undefined, { finish: false });
  const x = await openWarrant(w.sc.chain, w.sc.auth, { items: r.parts[1]!.items, legalText: LEGAL, noticeIn: 120, expiresIn: 100 });
  w.sc.info.publishedDocuments = { [toHex(x.legalHash)]: { text: `${LEGAL}\n\n${renderStatement(r.statement)}`, salt: toHex(x.legalSalt) } };
  assert.doesNotMatch((await verify(w.sc, TARGET)).text, /Request by account/);
});

test("holder: the account of a request sees that its warrants are the parts of one request, and whether it is complete", async () => {
  const w = await world();
  await request(w);
  const out: string[] = [];
  const base = { root: pinnedRoot(), env: {}, sleep: async () => undefined, out: (l: string) => void out.push(l), reader: () => ({ reader: w.sc.reader, info: w.sc.info }) };
  await runHolder({ account: ALICE, reference: false, recorded: false, json: false, contract: w.sc.chain.contractId }, base);
  assert.match(out.join("\n"), /Request by account and period: warrants 2, 3[\s\S]*COMPLETE: warrants 2, 3/);
});

test("the recorded request (reference/request.json, npm run verify -- --request) checks offline from its snapshot, and one transfer less in it is named", async () => {
  const path = join(REPO_ROOT, "reference", "request-snapshot.json");
  const v = await verify(null, ["--snapshot", path], { root: REPO_ROOT });
  assert.equal(v.code, 0, v.text);
  assert.match(v.section, /COMPLETE: warrants 1, 2 together name exactly the 9 transfers/);
  const s = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(JSON.parse(readFileSync(join(REPO_ROOT, "reference", "request.json"), "utf8")).contract, s.contract);
  assert.equal(parseVerifyArgs(["--request"]).request, true);
  assert.throws(() => parseVerifyArgs(["--request", "--reference"]), /one instance/);
  // The network shows one more than the parts name.
  s.requests[0].read.transfers.push({ ...s.requests[0].read.transfers[0], txHash: "ab".repeat(32) });
  const file = join(tmp(), "snapshot.json");
  writeFileSync(file, JSON.stringify(s));
  const less = await verify(null, ["--snapshot", file], { root: REPO_ROOT });
  assert.match(less.section, /FAIL +MISSING: transfer (ab){32}#0/);
  assert.equal(less.code, 1);
});

test("request checks: a statement of another instance or token, a part whose published order is another one, and an order that cannot be opened", () => {
  const load = () => parseSnapshot(readFileSync(join(REPO_ROOT, "reference", "request-snapshot.json"), "utf8"), "request-snapshot.json");
  const s = load();
  const { groups, damaged } = requestsOf(s.warrants);
  assert.deepEqual([groups.length, damaged], [1, []]);
  const g = groups[0]!;
  const read = s.requests!.find((x) => x.statement === g.text)!.read;
  const fails = (t: typeof s, of = g) => requestChecks(t, of, read).filter((l) => l.verdict === "fail").map((l) => l.text);
  assert.deepEqual(fails(s), []);
  for (const over of [{ contract: s.token }, { token: s.contract }]) {
    const l = fails({ ...s, ...over });
    assert.equal(l.length, 1);
    assert.match(l[0]!, /not this instance and its token/);
  }
  // Warrant 2's order opens its commitment and is an ordinary one: it is no damaged request, and part 2 does not carry the statement.
  const plain = load();
  const w = plain.warrants.find((x) => x.id === 2)!;
  w.legalText = "An ordinary order";
  w.warrant.legalBasisHash = toHex(orderCommitment(fromHex(w.legalSalt!), w.legalText));
  const again = requestsOf(plain.warrants);
  assert.ok(!requestChecks(plain, again.groups[0]!, read).some((l) => /^COMPLETE/.test(l.text)), "nothing is complete with a part that fails");
  assert.deepEqual([again.groups.length, again.damaged], [1, []]);
  assert.match(fails(plain, again.groups[0]!).join("\n"), /part 2 of 2: the published order text of warrant 2 does not carry the same statement/);
  // A text without its salt, a salt that is none, and a salt without a text prove nothing, and stop nothing.
  for (const change of [{ legalSalt: undefined }, { legalSalt: "zz" }, { legalText: undefined }]) {
    const t = load();
    for (const x of t.warrants) Object.assign(x, change);
    assert.deepEqual(requestsOf(t.warrants), { groups: [], damaged: [] }, JSON.stringify(change));
  }
});

test("request checks: a wrong count, another range, and each reason that leaves it undecided, are named", () => {
  const s = parseSnapshot(readFileSync(join(REPO_ROOT, "reference", "request-snapshot.json"), "utf8"), "request-snapshot.json");
  const g = requestsOf(s.warrants).groups[0]!;
  const read = s.requests!.find((x) => x.statement === g.text)!.read!;
  const run = (r: RequestRead, statement = g.statement) => requestChecks(s, { ...g, statement }, r).filter((l) => l.verdict !== "ok" && l.verdict !== "info").map((l) => `${l.verdict} ${l.text}`).join("\n");
  assert.match(run(read, { ...g.statement, transfers: 10 }), /fail the statement says 10 transfers, and its parts name 9/);
  assert.match(run(read, { ...g.statement, firstLedger: g.statement.firstLedger + 1 }), /fail the statement says that the whole period is ledgers/);
  const only = (r: RequestRead, why: RegExp) => {
    const text = run(r);
    assert.match(text, /^unchecked CANNOT TELL/);
    assert.match(text, why);
    assert.equal(text.split("; ").length, 1, text);
  };
  only({ ...read, bySpender: ["ab".repeat(32)] }, /1 transfer\(s\) made through a spender/);
  only({ ...read, undecided: ["ab".repeat(32)] }, /1 transaction\(s\) touch the account's entry/);
  only({ ...read, endKnown: false }, /cannot tell after ledger/);
  const first = read.transfers[0]!;
  assert.match(run({ ...read, startKnown: false, firstLedger: first.ledger + 1, transfers: read.transfers.slice(1) }), /1 named transfer\(s\) could not be placed/);
  const many = { ...read, transfers: [...read.transfers, ...Array.from({ length: 25 }, (_, i) => ({ ...first, txHash: i.toString(16).padStart(64, "0") }))] };
  assert.equal(requestChecks(s, g, many).filter((l) => /^MISSING/.test(l.text)).length, 20);
  assert.ok(requestChecks(s, g, many).some((l) => l.text === "and 5 more"));
  assert.match(statementChecks(s, renderStatement({ ...g.statement, contract: s.token }), "x")[0]!.text, /is about contract/);
});

// ---------------------------------------------------------------- the history archives

const TOKEN = StrKey.encodeContract(Buffer.alloc(32, 1));
const POOL = StrKey.encodeContract(Buffer.alloc(32, 2));
const SOURCE = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7));
const addr = (a: string) => Address.fromString(a).toScVal();
let sequence = 1;

/** A Soroban transaction whose footprint holds the token's instance and the balances of `touched`. */
function call(fn: string, args: string[], opts: { contract?: string; touched?: string[]; token?: string } = {}): Transaction {
  const token = new Address(opts.token ?? TOKEN).toScAddress();
  const entry = (key: xdr.ScVal) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: token, key, durability: xdr.ContractDataDurability.persistent() }));
  const data = new SorobanDataBuilder()
    .setReadOnly([entry(xdr.ScVal.scvLedgerKeyContractInstance())])
    .setReadWrite((opts.touched ?? args).map((a) => entry(xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Account"), addr(a)]))))
    .build();
  const t = new TransactionBuilder(new Account(SOURCE.publicKey(), String(sequence++)), { fee: "100", networkPassphrase: TESTNET.passphrase, sorobanData: data })
    .addOperation(Operation.invokeContractFunction({ contract: opts.contract ?? TOKEN, function: fn, args: [...args.map(addr), nativeToScVal(Buffer.alloc(4))] }))
    .setTimeout(0)
    .build();
  t.sign(SOURCE);
  return t;
}

type Entry = { tx: Transaction; failed?: boolean };
const marked = (records: Buffer[]) => gzipSync(Buffer.concat(records.flatMap((r) => [Buffer.from(((r.length | 0x80000000) >>> 0).toString(16).padStart(8, "0"), "hex"), r])));
const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const u64 = (n: number) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
};

/** A LedgerHeaderHistoryEntry as the archives store it, in the three forms of its close value: plain, signed (with one upgrade), and signed with the time in milliseconds (what the testnet writes at protocol 30). */
function header(seq: number): Buffer {
  const upgrades = seq % 3 === 0 ? [u32(1), u32(5), Buffer.from("0102030405000000", "hex")] : [u32(0)];
  const ext = seq % 3 === 0 ? [u32(1), u32(0), Buffer.alloc(32, 9), u32(64), Buffer.alloc(64, 8)] : seq % 3 === 1 ? [u32(3), u64(closeOf(seq) * 1000 + 800), u32(0), Buffer.alloc(32, 9), u32(64), Buffer.alloc(64, 8)] : [u32(0)];
  return Buffer.concat([Buffer.alloc(32, 1), u32(23), Buffer.alloc(32, 2), Buffer.alloc(32, 3), u64(closeOf(seq)), ...upgrades, ...ext, Buffer.alloc(32, 4), Buffer.alloc(32, 5), u32(seq), Buffer.alloc(200, 6)]);
}

function archive(ledgers: Record<number, Entry[]>, skew = 0): (url: string) => Buffer | null {
  return (url) => {
    const m = /\/(transactions|results|ledger)-([0-9a-f]{8})\.xdr\.gz$/.exec(url)!;
    const last = parseInt(m[2]!, 16);
    if (m[1] === "ledger") return marked(Array.from({ length: 64 }, (_, i) => last - 63 + i).filter((n) => n > 0).map((n) => header(n + skew)));
    const mine = Object.entries(ledgers).filter(([n]) => Number(n) > last - 64 && Number(n) <= last);
    return marked(
      mine.map(([n, entries]) => {
        if (m[1] === "results") {
          const pair = (e: Entry) => {
            const r = e.failed ? xdr.InvokeHostFunctionResult.invokeHostFunctionTrapped() : xdr.InvokeHostFunctionResult.invokeHostFunctionSuccess(Buffer.alloc(32));
            const ops = [xdr.OperationResult.opInner(xdr.OperationResultTr.invokeHostFunction(r))];
            return new xdr.TransactionResultPair({ transactionHash: e.tx.hash(), result: new xdr.TransactionResult({ feeCharged: new xdr.Int64(100), result: e.failed ? xdr.TransactionResultResult.txFailed(ops) : xdr.TransactionResultResult.txSuccess(ops), ext: new xdr.TransactionResultExt(0) }) });
          };
          const NoExt = xdr.TransactionHistoryResultEntryExt as unknown as new (s: number) => xdr.TransactionHistoryResultEntryExt;
          return new xdr.TransactionHistoryResultEntry({ ledgerSeq: Number(n), txResultSet: new xdr.TransactionResultSet({ results: entries.map(pair) }), ext: new NoExt(0) }).toXDR();
        }
        const Ext = xdr.TransactionHistoryEntryExt as unknown as new (s: number) => xdr.TransactionHistoryEntryExt;
        return new xdr.TransactionHistoryEntry({ ledgerSeq: Number(n), txSet: new xdr.TransactionSet({ previousLedgerHash: Buffer.alloc(32), txes: entries.map((e) => e.tx.toEnvelope()) }), ext: new Ext(0) } as never).toXDR();
      }),
    );
  };
}
const fetchFrom =
  (...files: ((url: string) => Buffer | null)[]): HistoryFetch =>
  async (url) => {
    const body = files[HISTORY_ARCHIVES.findIndex((a) => url.startsWith(a.base))]?.(url) ?? null;
    return body ? new Response(new Uint8Array(body)) : new Response("no", { status: 404 });
  };
const ask = { token: TOKEN, account: ALICE, from: closeOf(100), to: closeOf(200), firstLedger: 100, lastLedger: 199 };
const ledgers = (): Record<number, Entry[]> => ({
  99: [{ tx: call("confidential_transfer", [ALICE, BOB]) }],
  100: [{ tx: call("confidential_transfer", [ALICE, BOB]) }, { tx: call("confidential_transfer", [CAROL, BOB]) }],
  130: [{ tx: call("confidential_transfer", [BOB, ALICE]) }, { tx: call("merge", [ALICE]) }],
  140: [{ tx: call("confidential_transfer", [ALICE, BOB]), failed: true }],
  150: [{ tx: call("confidential_transfer", [ALICE, BOB], { token: POOL, contract: POOL }) }],
  199: [{ tx: call("confidential_transfer", [ALICE, CAROL]) }],
  200: [{ tx: call("confidential_transfer", [ALICE, BOB]) }],
});

test("history archives: the account's transfers in the period, from the transactions themselves; the period confirmed by the ledgers' close times", async () => {
  const files = archive(ledgers());
  const { read } = await readAccountHistory(ask, { fetch: fetchFrom(files, files) });
  assert.deepEqual(read.transfers.map((t) => [t.ledger, t.from, t.to]), [[100, ALICE, BOB], [130, BOB, ALICE], [199, ALICE, CAROL]]);
  assert.equal(read.transfers[0]!.closedAt, closeOf(100));
  assert.deepEqual([read.source, read.startKnown, read.endKnown, read.undecided, read.bySpender], ["history", true, true, [], []]);
  // A statement whose ledgers are not the whole period is not a whole read.
  const short = await readAccountHistory({ ...ask, firstLedger: 110, lastLedger: 190 }, { fetch: fetchFrom(files, files) });
  assert.deepEqual([short.read.startKnown, short.read.endKnown], [false, false]);
});

test("history archives: a call through another contract that touches the account cannot be judged; one through a spender is listed apart", async () => {
  const l = ledgers();
  l[131] = [{ tx: call("swap", [CAROL], { contract: POOL, touched: [ALICE, POOL] }) }, { tx: call("swap", [CAROL], { contract: POOL, touched: [BOB, POOL] }) }, { tx: call("something_new", [ALICE]) }];
  l[132] = [{ tx: call("confidential_transfer_from", [CAROL, ALICE, BOB]) }, { tx: call("confidential_transfer_from", [ALICE, CAROL, BOB]) }];
  const files = archive(l);
  const { read } = await readAccountHistory(ask, { fetch: fetchFrom(files, files) });
  assert.deepEqual(read.undecided, [l[131]![0]!, l[131]![2]!].map((e) => e.tx.hash().toString("hex")).sort());
  assert.deepEqual(read.bySpender, [l[132]![0]!.tx.hash().toString("hex")]);
});

test("history archives: a ledger with a transaction the SDK cannot decode is still read, and counts as undecided only when those bytes name the token and the account", async () => {
  const plain = archive(ledgers());
  /** Ledger 130 with one more envelope of an unknown type, as 40 bytes and `extra`. */
  const strange = (extra: Buffer) => (url: string) => {
    const file = plain(url)!;
    if (!url.includes("/transactions/")) return file;
    return marked(streamOf(file).map((r) => (r.readUInt32BE(0) !== 130 ? r : Buffer.concat([r.subarray(0, 36), u32(r.readUInt32BE(36) + 1), u32(77), Buffer.alloc(36, 7), extra, r.subarray(40)]))));
  };
  const other = strange(Buffer.alloc(0));
  const { read } = await readAccountHistory(ask, { fetch: fetchFrom(other, other) });
  assert.deepEqual(read.transfers.map((t) => t.ledger), [100, 130, 199]);
  assert.deepEqual(read.undecided, []);
  const ours = strange(Buffer.concat([StrKey.decodeContract(TOKEN), StrKey.decodeEd25519PublicKey(ALICE)].map((x) => Buffer.from(x))));
  assert.equal((await readAccountHistory(ask, { fetch: fetchFrom(ours, ours) })).read.undecided.length, 1);
});

test("history archives: two must agree; too long a range is not downloaded", async () => {
  const files = archive(ledgers());
  const less = archive({ ...ledgers(), 130: [] });
  await assert.rejects(readAccountHistory(ask, { fetch: fetchFrom(files) }), /1 of the 2 archives needed/);
  await assert.rejects(readAccountHistory(ask, { fetch: fetchFrom(files, less) }), /disagree/);
  let asked = 0;
  await assert.rejects(readAccountHistory({ ...ask, lastLedger: 200_000 }, { fetch: async () => ((asked += 1), new Response("no", { status: 404 })) }), /checkpoints/);
  assert.equal(asked, 0);
});

test("history archives: a ledger of the range that closed outside the period adds nothing", async () => {
  const files = archive(ledgers());
  const { read } = await readAccountHistory({ ...ask, firstLedger: 99, lastLedger: 200 }, { fetch: fetchFrom(files, files) });
  assert.deepEqual(read.transfers.map((t) => t.ledger), [100, 130, 199]);
  assert.deepEqual([read.startKnown, read.endKnown], [false, false]);
});

test("history archives: another contract's function of the token's name, with the account's entry of the token, is undecided", async () => {
  const l = ledgers();
  l[131] = [{ tx: call("confidential_transfer", [ALICE, BOB], { contract: POOL }) }, { tx: call("merge", [ALICE], { contract: POOL }) }];
  const files = archive(l);
  const { read } = await readAccountHistory(ask, { fetch: fetchFrom(files, files) });
  assert.deepEqual(read.undecided, l[131].map((e) => e.tx.hash().toString("hex")).sort());
  assert.deepEqual(read.transfers.map((t) => t.ledger), [100, 130, 199]);
});

test("history archives: a missing ledger, a header of another form, a transaction without its result and a server error are errors, not an empty period", async () => {
  const files = archive(ledgers());
  const changed = (kind: string, f: (records: Buffer[]) => Buffer[]) => (url: string) => (url.includes(`/${kind}/`) ? marked(f(streamOf(files(url)!))) : files(url));
  const run = async (f: (url: string) => Buffer | null) => readAccountHistory(ask, { fetch: fetchFrom(f, f) });
  await assert.rejects(run(changed("ledger", (rs) => rs.filter((_, i) => i !== 40))), /no header for ledger/);
  const form = changed("ledger", (rs) => rs.map((r) => {
    const b = Buffer.from(r);
    if (b.readUInt32BE(108) === 0) b.writeUInt32BE(7, 112);
    return b;
  }));
  await assert.rejects(run(form), /a form not known here/);
  const NoExt = xdr.TransactionHistoryResultEntryExt as unknown as new (s: number) => xdr.TransactionHistoryResultEntryExt;
  const unread = changed("results", (rs) => rs.map((r) => {
    const e = xdr.TransactionHistoryResultEntry.fromXDR(r);
    return new xdr.TransactionHistoryResultEntry({ ledgerSeq: e.ledgerSeq(), txResultSet: new xdr.TransactionResultSet({ results: e.txResultSet().results().slice(1) }), ext: new NoExt(0) }).toXDR();
  }));
  // Without its result nobody can say that it failed: it must not pass for a period without that transfer.
  const got = await run(unread).then((x) => x.read, (err: Error) => err);
  assert.ok(got instanceof Error || got.undecided.length > 0, "a transfer without a result is an error or undecided");
  await assert.rejects(readAccountHistory(ask, { fetch: async () => new Response("busy", { status: 503 }) }), /HTTP 503/);
});
