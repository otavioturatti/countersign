/** The three-machines run (src/machines): the rendezvous, the waits, the record and its check, with no network. */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";

import { REPO_ROOT } from "../src/infra.js";
import { blobBatches, boardKeypair, dataOps, decodeBlob, encodeBlob, plain, readBlob, readSlot, readStatus, runLabel, type DataReader } from "../src/machines/board.js";
import { confirmCode, hashesIn, holdsSecret } from "../src/machines/command.js";
import { noteProblem, setupProblem } from "../src/machines/guardian-machine.js";
import { checkMachines, exitCode, machinesRecordChecks, machinesRecordPath, parseExpected, parseRecord, readMachinesRecord, recordPlace, summaryMarkdown, wholeRun, type MachinesPort, type MachinesRecord } from "../src/machines/record.js";
import { ADVICE, ARRIVAL_MINUTES, allArrived, arrivalMs } from "../src/machines/arrivals.js";
import { Stop, again, until } from "../src/machines/wait.js";

const G = [1, 2, 3].map((n) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)).publicKey());
const COORDINATOR = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)).publicKey();
const RUN = runLabel({ repository: "someone/warrant", runId: "123", attempt: "1" });
const BOARD = boardKeypair(RUN).publicKey();

/** Data entries by account and name. */
type Ledger = Record<string, Record<string, Uint8Array>>;
const readerOf = (l: Ledger): DataReader => async (account, names) => names.map((n) => (l[account]?.[n] ? Buffer.from(l[account]![n]!) : null));
const raw = (address: string) => Keypair.fromPublicKey(address).rawPublicKey();
/** Hex that gzip cannot shorten: 32 bytes of it per count. */
const noise = (n: number) => Array.from({ length: n }, (_, i) => createHash("sha256").update(String(i)).digest("hex")).join("");
const announced = (address: string, role: string): Record<string, Uint8Array> => ({ run: raw(BOARD), role: Buffer.from(role), os: Buffer.from("Linux X64"), x25519: Buffer.alloc(32, 7), status: Buffer.from("ready") });

test("machines: anyone derives the same board from the public run id and attempt, and each run has its own", () => {
  assert.equal(boardKeypair(RUN).publicKey(), boardKeypair(runLabel({ repository: "someone/warrant", runId: "123", attempt: "1" })).publicKey());
  const others = [{ repository: "someone/warrant", runId: "123", attempt: "2" }, { repository: "someone/warrant", runId: "124", attempt: "1" }, { repository: "other/warrant", runId: "123", attempt: "1" }];
  for (const o of others) assert.notEqual(boardKeypair(runLabel(o)).publicKey(), BOARD);
  assert.throws(() => runLabel({ repository: "a b", runId: "1", attempt: "1" }), /run/);
});

test("machines: text from the board is reduced to one plain line before it is printed", () => {
  assert.equal(plain("::error::x\n::add-mask::y"), "error x add-mask y");
  assert.equal(plain("[a](http://b) `c` <d> | e"), "a http b c d e");
  assert.equal(plain("x".repeat(200)).length, 64);
});

test("machines: a slot counts only when the account it names points back at this board and role", async () => {
  const slot = "guardian-1";
  const at = (own: Record<string, Uint8Array>, value: Uint8Array = raw(G[0]!)) => readSlot(readerOf({ [BOARD]: { [slot]: value }, [G[0]!]: own }), BOARD, slot);
  assert.equal((await readSlot(readerOf({}), BOARD, slot)).kind, "empty");
  assert.equal((await at(announced(G[0]!, slot), Buffer.from("garbage"))).kind, "invalid");
  assert.equal((await at({})).kind, "invalid", "an account that never announced itself");
  assert.equal((await at(announced(G[0]!, "guardian-2"))).kind, "invalid", "announced for another role");
  assert.equal((await at({ ...announced(G[0]!, slot), run: raw(G[1]!) })).kind, "invalid", "announced for another run");
  assert.equal((await at({ ...announced(G[0]!, slot), x25519: Buffer.alloc(32) })).kind, "invalid", "a zero key");
  const ok = await at(announced(G[0]!, slot));
  assert.ok(ok.kind === "ok");
  assert.equal(ok.address, G[0]);
  assert.equal(ok.os, "Linux X64");
});

test("machines: a document survives the trip through 64-byte entries, and a changed or missing piece is refused", async () => {
  const doc = { contract: "C", text: "é".repeat(700), list: [1, 2, 3], noise: noise(30) };
  const b = encodeBlob("setup", doc);
  const entries = Object.fromEntries(b.map((e) => [e.name, e.value]));
  assert.ok(b.length > 10 && b.every((e) => e.value.length > 0 && e.value.length <= 64));
  assert.deepEqual(await readBlob(readerOf({ [COORDINATOR]: entries }), COORDINATOR, "setup"), doc);
  assert.equal(await readBlob(readerOf({}), COORDINATOR, "setup"), null);
  const first = entries["setup.0"]!;
  const changed = { ...entries, "setup.0": Buffer.from(first.map((x, i) => (i === 20 ? x ^ 1 : x))) };
  await assert.rejects(readBlob(readerOf({ [COORDINATOR]: changed }), COORDINATOR, "setup"), /SHA-256/);
  const { "setup.1": _gone, ...missing } = entries;
  await assert.rejects(readBlob(readerOf({ [COORDINATOR]: missing }), COORDINATOR, "setup"), /missing/);
  assert.throws(() => decodeBlob(Buffer.alloc(36, 255), []), /length/);
  assert.throws(() => encodeBlob("setup", { x: noise(1200) }), /too large/);

  // The sealed order of a checked warrant: four boxes of the largest order text, which no single transaction carries.
  const order = { boxes: noise(4 * 138).match(/.{8832}/g) };
  const batches = blobBatches(encodeBlob("warrant", order));
  assert.ok(batches.length > 1 && batches.every((x) => x.length <= 100), "the network takes 100 operations in a transaction");
  const seen: Record<string, Uint8Array> = {};
  for (const [i, batch] of batches.entries()) {
    for (const e of batch) seen[e.name] = e.value;
    const read = await readBlob(readerOf({ [COORDINATOR]: seen }), COORDINATOR, "warrant");
    assert.deepEqual(read, i < batches.length - 1 ? null : order, "nothing to read until the last transaction is in");
  }
});

test("machines: data operations name the account they write to", () => {
  const ops = dataOps([{ name: "role", value: Buffer.from("guardian-1") }], BOARD);
  assert.equal(ops.length, 1);
  assert.ok(ops[0]!.sourceAccount());
  assert.equal(dataOps([{ name: "role", value: Buffer.from("x") }])[0]!.sourceAccount() ?? null, null);
});

test("machines: a role that failed says why on its own account", async () => {
  const l = { [G[0]!]: { status: Buffer.from("failed: Friendbot ::error:: 503") } };
  assert.equal(await readStatus(readerOf(l), G[0]!), "failed: Friendbot error 503");
  assert.equal(await readStatus(readerOf({}), G[0]!), null);
});

test("machines: a wait goes through failed reads, stops at once on a refusal, and names what or which machine never came", async () => {
  let t = 0;
  const o = { timeoutMs: 100_000, everyMs: 5000, say: () => {}, now: () => t, sleep: async (ms: number) => void (t += ms) };
  let n = 0;
  assert.equal(await until("the contract", async () => { n += 1; if (n < 3) throw new Error("fetch failed"); return n < 5 ? null : "C"; }, o), "C");
  await assert.rejects(until("the contract", async () => { throw new Stop("not our contract"); }, o), /not our contract/);
  await assert.rejects(until("the contract", async () => null, o), /waited .*the contract/);
  await assert.rejects(until("the contract", async () => { throw new Error("HTTP 503"); }, o), /HTTP 503/, "the last failure is in the message");

  // A machine that never announces itself stops the others at a deadline counted from their own start.
  const clock = (t: number) => ({ timeoutMs: 22 * 60_000, startedAt: 0, say: () => {}, now: () => t, sleep: async (ms: number) => void (t += ms) });
  const late = clock(0);
  const at = (role: string, ms: number) => late.now() >= ms ? role.toUpperCase() : null;
  const all = await allArrived(["guardian 1", "guardian 2"], async (r) => at(r, r === "guardian 2" ? 21 * 60_000 : 0), late);
  assert.deepEqual([...all], [["guardian 1", "GUARDIAN 1"], ["guardian 2", "GUARDIAN 2"]], "a slow one is waited for");

  const early = clock(5 * 60_000);
  await assert.rejects(allArrived(["coordinator", "guardian 2", "guardian 3"], async (r) => (r === "coordinator" ? r : null), early), (e: Error) => e instanceof Stop && /^guardian 2 and guardian 3 never arrived/.test(e.message) && /22 min/.test(e.message));
  assert.ok(early.now() >= 22 * 60_000 && early.now() < 23 * 60_000, "the time before the wait counts too");

  await assert.rejects(allArrived(["guardian 2"], async () => { throw new Error("HTTP 503"); }, clock(0)), (e: Error) => /could not be read/.test(e.message) && /HTTP 503/.test(e.message) && !/never arrived/.test(e.message), "an RPC that is down is not a missing machine");
  await assert.rejects(allArrived(["guardian 2"], async () => null, { ...clock(0), check: async () => { throw new Stop("the coordinator stopped"); } }), /the coordinator stopped/);
  assert.match(ADVICE, /re-run all jobs/);
  assert.equal(arrivalMs({}), ARRIVAL_MINUTES * 60_000);
  assert.equal(arrivalMs({ WARRANT_ARRIVAL_MINUTES: "2" }), 120_000);
  assert.throws(() => arrivalMs({ WARRANT_ARRIVAL_MINUTES: "x" }), /WARRANT_ARRIVAL_MINUTES/);
});

test("machines: the guardian's output gives the confirmation code and the transactions; a line with a secret key is caught", () => {
  assert.equal(confirmCode("To approve this warrant after reading this screen, run: npm run guardian -- approve 1 --confirm 0a1b2c3d (the code changes if the warrant does)", 1), "0a1b2c3d");
  assert.equal(confirmCode("npm run guardian -- approve 2 --confirm 0a1b2c3d", 1), undefined);
  const h = "ab".repeat(32);
  assert.deepEqual(hashesIn(`  https://stellar.expert/explorer/testnet/tx/${h}`), [h]);
  assert.equal(holdsSecret(`x ${Keypair.random().secret()} y`), true);
  assert.equal(holdsSecret(`x ${G[0]} y`), false);
});

test("machines: a guardian takes part only in a contract that has it, and a warrant only on that contract", () => {
  const r = record();
  const me = { index: 1, address: G[0]!, x25519: r.guardians[0]!.x25519 };
  const slots = new Map(G.map((g, i) => [i + 1, g]));
  assert.equal(setupProblem(r, me, slots), null);
  assert.match(setupProblem({ guardians: [r.guardians[1]!, r.guardians[1]!, r.guardians[2]!] }, me, slots)!, /does not have this machine/);
  assert.match(setupProblem(r, { ...me, x25519: `x25519:${"08".repeat(32)}` }, slots)!, /does not have this machine/, "another encryption key for its address");
  assert.match(setupProblem(r, me, new Map([[3, COORDINATOR]]))!, /which the board names/);
  const file = { ...r, labels: { [COORDINATOR]: "Court" } };
  assert.equal(noteProblem(r, { id: 1, authority: COORDINATOR, file }), null);
  assert.match(noteProblem(r, { id: 1, authority: COORDINATOR, file: { ...file, token: r.registry } })!, /another instance/);
  assert.match(noteProblem(r, { id: 0, authority: COORDINATOR, file })!, /warrant id/);
});

// ---------------------------------------------------------------- the record

const CONTRACT = "CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX";
const FNS: [number, string][] = [
  ...[1, 2, 3].flatMap((i) => ["post_dkg", "post_dkg_shares", "confirm_dkg"].map((f): [number, string] => [i, f])),
  ...[1, 3].flatMap((i) => ["pop_commit", "pop_respond"].map((f): [number, string] => [i, f])),
  ...[2, 3].flatMap((i) => ["approve_authority", "approve", "deliver"].map((f): [number, string] => [i, f])),
];

function record(): MachinesRecord {
  return {
    network: "testnet",
    networkPassphrase: "Test SDF Network ; September 2015",
    contract: CONTRACT,
    deployedLedger: 100,
    deployTx: "0".repeat(63) + "1",
    registry: "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU",
    auditorId: 0,
    token: "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO",
    guardians: G.map((address, i) => ({ index: i + 1, address, x25519: `x25519:${"07".repeat(32)}`, label: `runner ${i + 1}` })),
    machines: {
      version: 1,
      run: { repository: "someone/warrant", id: "123", attempt: "1", url: "https://github.com/someone/warrant/actions/runs/123/attempts/1", commit: "a".repeat(40) },
      board: BOARD,
      startedAt: "2026-12-27T00:00:00.000Z",
      finishedAt: "2026-12-27T00:20:00.000Z",
      systems: ["Linux X64", "macOS ARM64", "Windows X64"].map((os, i) => ({ index: i + 1, address: G[i]!, os })),
      coordinator: COORDINATOR,
      authority: COORDINATOR,
      warrant: 1,
      opened: { transfer: "c".repeat(64), amount: "250000000", senderBalance: "250000000", walletAmount: "250000000", walletBalance: "250000000" },
      transactions: FNS.map(([i, fn], k) => ({ hash: (k + 16).toString(16).padStart(64, "0"), ledger: 110 + k, who: `guardian ${i}`, source: G[i - 1]!, fn })),
    },
  };
}

function port(r: MachinesRecord, o: Partial<MachinesPort> = {}): MachinesPort {
  return {
    guardians: async () => r.guardians.map((g) => ({ index: g.index, address: g.address })),
    warrant: async () => ({ approvals: [2, 3], delivered: [2, 3] }),
    tx: async (hash) => {
      const t = r.machines.transactions.find((x) => x.hash === hash);
      return t ? { source: t.source, fn: t.fn, contract: r.contract, ledger: t.ledger } : null;
    },
    history: async () => { throw new Error("not asked"); },
    ...o,
  };
}
const failsOf = async (r: MachinesRecord, p: MachinesPort, e?: Map<number, string>) => (await checkMachines(r, p, e)).filter((l) => l.verdict === "fail").map((l) => l.text);

test("machines: the check passes a run whose transactions each guardian's own account sent", async () => {
  const r = record();
  assert.deepEqual(parseRecord(JSON.parse(JSON.stringify(r)), "x"), r);
  const lines = await checkMachines(r, port(r), new Map(G.map((g, i) => [i + 1, g])));
  assert.equal(exitCode(lines), 0, lines.map((l) => `${l.verdict} ${l.text}`).join("\n"));
});

test("machines: a run with a checked warrant is whole with eight parts from each of two guardians, and its check says who checked them", async () => {
  const ceremony = ["confirm_dkg", "confirm_dkg", "confirm_dkg"];
  const parts = Array.from({ length: 16 }, () => "deliver_item");
  const checked = [...ceremony, "open_checked_warrant", ...parts, "reveal_scope"];
  assert.equal(wholeRun(checked), true);
  assert.equal(wholeRun(checked.slice(0, -1)), false, "the scope is not revealed yet");
  assert.equal(wholeRun([...ceremony, "open_checked_warrant", ...parts.slice(1), "reveal_scope"]), false, "a part is not in the events yet");
  const ordinary = [...ceremony, "open_warrant", "deliver", "deliver", "reveal_scope", "publish_delivery", "publish_delivery"];
  assert.equal(wholeRun(ordinary), true);
  assert.equal(wholeRun(ordinary.slice(0, -1)), false);

  const r = record();
  r.machines.transactions = r.machines.transactions.flatMap((t) => (t.fn === "deliver" ? Array.from({ length: 8 }, (_, i) => ({ ...t, fn: "deliver_item", hash: `${i}${t.hash.slice(1)}` })) : [t]));
  assert.deepEqual(await failsOf(r, port(r)), []);
  assert.match((await checkMachines(r, port(r))).map((l) => l.text).join("\n"), /deliver_item came from guardians 2 and 3/);
  assert.match(machinesRecordChecks(r).map((l) => l.text).join("\n"), /approved warrant 1 and delivered, each part checked by the contract when it was posted/);
  r.machines.transactions = r.machines.transactions.filter((t) => !(t.fn === "deliver_item" && t.who === "guardian 3"));
  assert.match((await failsOf(r, port(r))).join(), /deliver_item/);
});

test("machines: the folder of the record is made when the run starts", () => {
  const dir = mkdtempSync(join(tmpdir(), "warrant-machines-test-"));
  try {
    const out = recordPlace(join(dir, ".state", "deep", "machines-local.json"));
    assert.ok(existsSync(join(dir, ".state", "deep")));
    assert.equal(existsSync(out), false, "the file itself is written by the run");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("machines: the check fails on other guardians, another sender, a missing step or a vote with no transaction", async () => {
  const r = record();
  assert.match((await failsOf(r, port(r, { guardians: async () => [G[1]!, G[0]!, G[2]!].map((address, i) => ({ index: i + 1, address })) }))).join(), /guardian 1/);
  const stranger = port(r, { tx: async (h) => ({ ...(await port(r).tx(h))!, source: COORDINATOR }) });
  assert.equal((await failsOf(r, stranger)).filter((t) => /sent by/.test(t)).length, r.machines.transactions.length);
  const elsewhere = port(r, { tx: async (h) => ({ ...(await port(r).tx(h))!, contract: r.token }) });
  assert.ok((await failsOf(r, elsewhere)).length > 0, "a call to another contract");
  const short = record();
  short.machines.transactions = short.machines.transactions.filter((t) => !(t.fn === "confirm_dkg" && t.who === "guardian 3"));
  assert.match((await failsOf(short, port(short))).join(), /guardian 3.*confirm_dkg/);
  assert.match((await failsOf(r, port(r, { warrant: async () => ({ approvals: [1, 2], delivered: [2, 3] }) }))).join(), /approve/);
  assert.match((await failsOf(r, port(r), new Map([[1, G[0]!], [2, G[2]!], [3, G[1]!]]))).join(), /job/);
});

test("machines: transactions the RPC forgot are asked of the history archives, and never pass unread", async () => {
  const r = record();
  const gone = { tx: async () => null };
  const confirmed = port(r, { ...gone, history: async (txs) => ({ bytes: 1, results: txs.map((tx) => ({ tx, status: "confirmed" as const, why: "", ledger: tx.ledger, archives: ["a", "b"], unavailable: [] })) }) });
  assert.equal(exitCode(await checkMachines(r, confirmed)), 0);
  const seen: (string | undefined)[] = [];
  await checkMachines(r, port(r, { ...gone, history: async (txs) => { seen.push(...txs.map((t) => t.source)); return { bytes: 0, results: [] }; } }));
  assert.deepEqual(seen, r.machines.transactions.map((t) => t.source), "the archives are asked for the sender");
  assert.equal(exitCode(await checkMachines(r, port(r, { ...gone, history: async () => { throw new Error("down"); } }))), 3);
  const wrong = port(r, { ...gone, history: async (txs) => ({ bytes: 1, results: txs.map((tx) => ({ tx, status: "contradicted" as const, why: "sent by another", archives: ["a", "b"], unavailable: [] })) }) });
  assert.equal(exitCode(await checkMachines(r, wrong)), 1);
});

test("machines: each field of a record that is not in its form is refused by what is wrong with it", () => {
  const cases: [(r: any) => void, RegExp][] = [
    [(r) => (r.machines.version = 2), /not a record of a three-machines run/],
    [(r) => delete r.machines, /not a record of a three-machines run/],
    [(r) => (r.machines.run.jobs = [{ name: "<b>", url: `${r.machines.run.url.replace(/\/attempts.*/, "")}/job/1` }]), /a job is not one/],
    [(r) => (r.machines.run.jobs = [{ name: "verify", url: `${r.machines.run.url.replace(/\/attempts.*/, "")}/job/1?x` }]), /a job is not one/],
    [(r) => Object.assign(r.machines.run, { url: null, jobs: [{ name: "verify", url: "/job/1" }] }), /a job is not one/],
    [(r) => (r.machines.systems = { length: 3 }), /not three machines/],
    [(r) => (r.machines.systems[1].index = 3), /machine 2 is not guardian 2/],
    [(r) => (r.machines.systems[1].os = 5), /machine 2 has no plain/],
    [(r) => (r.machines.systems[1].os = ""), /machine 2 has no plain/],
    [(r) => (r.machines.warrant = 1.5), /no warrant id/],
    [(r) => (r.machines.warrant = 0), /no warrant id/],
    [(r) => (r.machines.coordinator = "x"), /coordinator or the authority/],
    [(r) => (r.machines.authority = "x"), /coordinator or the authority/],
    [(r) => (r.machines.transactions = "x"), /no transactions/],
    [(r) => (r.machines.transactions = []), /no transactions/],
    ...([["ledger", 1.5], ["source", "x"], ["fn", "a<b>"], ["who", "a<b>"], ["envelope", "a b"]] as const).map(([k, v]): [(r: any) => void, RegExp] => [(r) => (r.machines.transactions[0][k] = v), /not in the form the run writes/]),
  ];
  for (const [change, why] of cases) {
    const r = record();
    change(r);
    assert.throws(() => parseRecord(r, "x"), why, String(change));
  }
  assert.throws(() => parseRecord({ deployed: false, network: "testnet", contract: null, note: "x", machines: record().machines }, "x"), /x: /);
});

test("machines: two guardians, no more and no fewer, prove possession and decide, and the opening is the wallet's", () => {
  const fails = (change: (r: MachinesRecord) => unknown) => {
    const r = record();
    change(r);
    return machinesRecordChecks(r).filter((l) => l.verdict === "fail").map((l) => l.text).join("\n");
  };
  const add = (r: MachinesRecord, i: number, ...fns: string[]) => fns.forEach((fn) => r.machines.transactions.push({ ...r.machines.transactions[0]!, who: `guardian ${i}`, source: G[i - 1]!, fn }));
  const drop = (r: MachinesRecord, who: string, ...fns: string[]) => (r.machines.transactions = r.machines.transactions.filter((t) => t.who !== who || !fns.includes(t.fn)));
  const POP = /does not show two guardians proving possession/;
  assert.doesNotMatch(fails(() => undefined), POP);
  assert.match(fails((r) => add(r, 2, "pop_commit", "pop_respond")), POP);
  assert.match(fails((r) => drop(r, "guardian 3", "pop_respond")), POP);
  assert.match(fails((r) => add(r, 1, "approve", "deliver")), /not two guardians that did both/);
  assert.match(fails((r) => (r.machines.opened.senderBalance = "1")), /not what the sender's wallet says/);
});

test("machines: a transaction the RPC shows as another call is refused; four addresses are not three", async () => {
  const r = record();
  const p = port(r, { tx: async (h) => ({ ...(await port(r).tx(h))!, fn: "reject" }) });
  assert.equal((await failsOf(r, p)).filter((t) => /is reject on/.test(t)).length, r.machines.transactions.length);
  assert.throws(() => parseExpected([...G, G[0]].join(",")), /three/);
});

test("machines: a step is tried again after a failure, never after a refusal, and not for ever", async () => {
  const run = async (fail: (n: number) => Error | null, attempts = 3) => {
    let n = 0;
    try {
      return { value: await again("the step", async () => { const e = fail((n += 1)); if (e) throw e; return "done"; }, () => {}, attempts, 0), n };
    } catch (err) {
      return { err: err as Error, n };
    }
  };
  const refused = await run(() => new Stop("not ours"));
  assert.deepEqual([refused.n, refused.err instanceof Stop], [1, true]);
  const down = await run(() => new Error("HTTP 503"), 1);
  assert.equal(down.n, 1);
  assert.match(down.err!.message, /the step: HTTP 503 \(after 1 attempts\)/);
  assert.equal((await run((n) => (n === 1 ? new Error("HTTP 503") : null))).value, "done");
});

test("machines: a machine that arrived is not asked for again, and a refusal while looking stops the wait at once", async () => {
  let t = 0;
  const o = { timeoutMs: 600_000, startedAt: 0, everyMs: 5000, say: () => {}, now: () => t, sleep: async (ms: number) => void (t += ms) };
  const asked: string[] = [];
  await allArrived(["guardian 1", "guardian 2"], async (r) => (asked.push(r), r === "guardian 1" || t >= 10_000 ? r : null), o);
  assert.equal(asked.filter((r) => r === "guardian 1").length, 1);
  t = 0;
  await assert.rejects(allArrived(["guardian 1"], async () => { throw new Stop("announced for another run"); }, o), /announced for another run/);
  assert.equal(t, 0);
  assert.throws(() => decodeBlob(Buffer.alloc(36), []), /no usable length/);
});

test("machines: a record that is not one is refused", () => {
  const bad: [string, (r: any) => void][] = [
    ["mainnet", (r) => (r.network = "public")],
    ["two machines", (r) => r.machines.systems.pop()],
    ["another address", (r) => (r.machines.systems[0].address = COORDINATOR)],
    ["a run url elsewhere", (r) => (r.machines.run.url = "https://evil.example/runs/1")],
    ["a hash cut short", (r) => (r.machines.transactions[0].hash = "ab")],
    ["a job of another run", (r) => (r.machines.run.jobs = [{ name: "guardian 1", url: "https://github.com/someone/warrant/actions/runs/124/job/1" }])],
    ["markup in a system", (r) => (r.machines.systems[0].os = "<b>Linux</b>")],
  ];
  for (const [name, change] of bad) {
    const r = record();
    change(r);
    assert.throws(() => parseRecord(r, "x"), Error, name);
  }
});

const committed = (): MachinesRecord => readMachinesRecord(machinesRecordPath());
/** The earlier public run, whose deliveries were sealed. */
const sealed = (): MachinesRecord => readMachinesRecord(join(REPO_ROOT, "reference", "machines-testnet-sealed.json"));

test("machines: each committed record is of a public run and agrees with its own signed transactions", () => {
  for (const [r, run, parts, sealedOnes] of [[committed(), "52198428315", 16, 0], [sealed(), "52151938910", 0, 2]] as const) {
    const lines = machinesRecordChecks(r);
    assert.equal(exitCode(lines), 0, lines.filter((l) => l.verdict !== "ok").map((l) => l.text).join("\n"));
    assert.equal(r.machines.run.id, run);
    assert.deepEqual(["deliver_item", "deliver"].map((fn) => r.machines.transactions.filter((t) => t.fn === fn).length), [parts, sealedOnes]);
    assert.deepEqual(r.machines.systems.map((s) => s.os.split(" ")[0]), ["Linux", "macOS", "Windows"]);
    assert.deepEqual(r.machines.run.jobs?.map((j) => j.name), ["guardian 1", "guardian 2", "guardian 3", "coordinator and authority", "verify"]);
  }
});

test("machines: with no network, a changed hash, sender, call, signature or a missing envelope fails the record", () => {
  const fails = (change: (r: MachinesRecord) => unknown) => {
    const r = committed();
    change(r);
    return machinesRecordChecks(r).filter((l) => l.verdict === "fail").map((l) => l.text).join("\n");
  };
  const deliver = (r: MachinesRecord) => r.machines.transactions.find((t) => t.fn === "deliver_item")!;
  assert.match(fails((r) => (deliver(r).hash = "ab".repeat(32))), /hashes to another transaction/);
  assert.match(fails((r) => (deliver(r).source = r.guardians[0]!.address)), /not two guardians that did both[\s\S]*its envelope is deliver/);
  assert.match(fails((r) => (deliver(r).fn = "approve")), /its envelope is deliver/);
  assert.match(fails((r) => (r.contract = r.registry!)), /its envelope is post_dkg on/);
  assert.match(fails((r) => { delete deliver(r).envelope; }), /no envelope/);
  assert.match(fails((r) => {
    const tx = TransactionBuilder.fromXDR(deliver(r).envelope!, r.networkPassphrase!);
    tx.signatures.length = 0;
    tx.sign(Keypair.random());
    deliver(r).envelope = tx.toXDR();
  }), /no signature of/);
  assert.match(fails((r) => (r.machines.opened.walletAmount = "1")), /not what the sender's wallet says/);
});

test("machines: the addresses the jobs printed are read from the workflow, all three or none", () => {
  assert.deepEqual([...parseExpected(G.join(","))], G.map((g, i) => [i + 1, g]));
  assert.throws(() => parseExpected(`${G[0]},,${G[2]}`), /three/);
});

test("machines: the summary carries the contract, the machines, the hashes and what the run does not show", () => {
  const r = record();
  const md = summaryMarkdown(r).join("\n");
  for (const s of [r.contract, ...G, "Windows X64", "macOS ARM64", "Linux X64", r.machines.run.url!, ...r.machines.transactions.map((t) => t.hash)]) assert.ok(md.includes(s), s);
  assert.match(md, /three accounts, not three machines/);
  assert.match(md, /not three independent people/);
});

test("machines: the workflow uses no secret, hands over only public files, and its jobs outlive the arrival deadline and end within the hour", () => {
  const y = readFileSync(join(REPO_ROOT, ".github/workflows/machines.yml"), "utf8");
  assert.match(y, /\non:\n  workflow_dispatch:\n\n/, "started by hand only");
  assert.doesNotMatch(y, /secrets\.|github\.token|GITHUB_TOKEN|actions\/cache@/);
  assert.match(y, /permissions:\n  contents: read\n/);
  for (const os of ["ubuntu-latest", "macos-", "windows-latest"]) assert.ok(y.includes(os), os);
  const uploads = [...y.matchAll(/upload-artifact@v4\n([\s\S]*?)(?=\n      - |\n\n|$)/g)].map((m) => m[1]!);
  assert.equal(uploads.length, 1);
  assert.match(uploads[0]!, /path: machines-testnet\.json\n/);
  assert.equal((y.match(/actions\/checkout@v4/g) ?? []).length, (y.match(/persist-credentials: false/g) ?? []).length);

  const [guardian, coordinator, verify] = [...y.matchAll(/timeout-minutes: (\d+)/g)].map((m) => Number(m[1]));
  for (const t of [guardian!, coordinator!]) assert.ok(t >= ARRIVAL_MINUTES + 15 && t <= 50, String(t));
  assert.ok(verify! <= 15);
});
