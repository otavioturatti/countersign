/**
 * Offline: a request by account and period, from the authority's side to the
 * guardian's review. The authority builds the parts from what the network
 * shows; the guardian holds the statement and every part against the network
 * and refuses the ones that name too much, too little or the same transfer
 * twice. In-memory contract; the network's answer is a list built here.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { Keypair } from "@stellar/stellar-sdk";
import { parseInstance, type AccountQuery, type DeployedInstance, type FoundTransfer } from "@warrant/chain";
import { pointFromBytes, pointToBytes, renderStatement, toHex, type RequestRead } from "@warrant/core";

import { MemoryTransfers, MemoryWarrant, syntheticTransfer } from "../../chain/testing/memory.js";
import { createAuthority, openWarrant, recordOpened, registerAuthority, type OpenedWarrant } from "../../cli/src/authority-core.js";
import { dateUtc, openRequest, prepareRequest, preparedFromJson, preparedToJson, type PreparedRequest } from "../../cli/src/request.js";
import { approvalCode, decideApproval, reviewFooter } from "../src/decide.js";
import { approveAndDeliver, dkgStep, guardianContext, reviewWarrant, type GuardianContext } from "../src/guardian.js";
import { initIdentity } from "../src/identity.js";
import { printReview } from "../src/screens.js";

const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), "warrant-request-"));
  made.push(d);
  return join(d, "home");
};

const [ALICE, BOB, CAROL] = [1, 2, 3].map((n) => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)).publicKey()) as [string, string, string];
const TOKEN = "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO";
const T0 = 1_799_000_000;
const closeOf = (ledger: number) => T0 + ledger * 5;
const PERIOD = { from: closeOf(100), to: closeOf(200) };
const LEGAL = "Example Court, testnet fiction: every transfer of the account in the period";

/** An instance with its key, and the token's transfers: nine of Alice in the period, one of hers after it, one of Carol to Bob in it. */
async function setup(opts: { oldest?: number } = {}) {
  const homes = [fresh(), fresh(), fresh()];
  const ids = await Promise.all(homes.map((h, i) => initIdentity(h, { label: `g${i + 1}`, fund: async () => "funded" })));
  const chain = new MemoryWarrant(ids.map((r) => ({ address: r.identity.address, x25519: r.identity.box.publicKey })));
  const lookup = new MemoryTransfers();
  const list: FoundTransfer[] = [];
  const instance = parseInstance(
    { network: "testnet", contract: chain.contractId, registry: chain.registryId, auditorId: 0, token: TOKEN, guardians: ids.map((r, i) => ({ index: i + 1, address: r.identity.address, x25519: `x25519:${toHex(r.identity.box.publicKey)}` })) },
    "memory",
  ) as DeployedInstance;
  const oldest = opts.oldest ?? 1;
  const network = async (q: AccountQuery): Promise<RequestRead> => {
    assert.equal(q.token, TOKEN);
    const [a, b] = [(q.from - T0) / 5, (q.to - T0) / 5];
    const mine = list.filter((t) => [t.transfer.from, t.transfer.to].includes(q.account) && t.ledger >= Math.max(a, oldest) && t.ledger < b);
    return {
      source: "rpc",
      firstLedger: Math.max(a, oldest),
      lastLedger: b - 1,
      startKnown: a >= oldest,
      endKnown: true,
      transfers: mine.map((t) => ({ txHash: toHex(t.event.txHash), eventIndex: t.event.eventIndex, ledger: t.ledger, closedAt: closeOf(t.ledger), from: t.transfer.from, to: t.transfer.to, rE: toHex(pointToBytes(t.transfer.rE)) })),
      bySpender: [],
      undecided: [],
    };
  };
  const ctxs: GuardianContext[] = [];
  for (const [i, r] of ids.entries()) ctxs.push(await guardianContext({ home: homes[i]!, identity: r.identity, instance, chain, transfers: lookup, accountTransfers: network }));
  for (let round = 0; round < 12; round += 1) {
    const outs = [];
    for (const c of ctxs) outs.push(await dkgStep(c));
    if (outs.every((o) => o.kind === "done")) break;
  }
  const K = pointFromBytes((await chain.groupKey())!.key);
  const add = (from: string, to: string, ledger: number) => {
    const t = syntheticTransfer(K, 10_000_000n);
    t.ledger = ledger;
    Object.assign(t.transfer, { from, to, ledger });
    lookup.add(t);
    list.push(t);
  };
  for (let i = 0; i < 9; i += 1) add(i % 3 === 2 ? BOB : ALICE, i % 3 === 2 ? ALICE : BOB, 110 + i);
  add(ALICE, BOB, 210);
  add(CAROL, BOB, 112);
  const auth = createAuthority(fresh(), "Example Court, testnet fiction");
  await registerAuthority(chain, auth);
  const file = (w: OpenedWarrant) => {
    const again = parseInstance(recordOpened(instance.file, auth, w), "memory") as DeployedInstance;
    Object.assign(instance, { labels: again.labels, sealedDocuments: again.sealedDocuments, file: again.file });
  };
  const query = { contract: chain.contractId, token: TOKEN, account: ALICE, ...PERIOD };
  const open = (p: PreparedRequest) => openRequest(chain, auth, p, { legalText: LEGAL, noticeIn: 240, expiresIn: 200 }, file);
  /** What the network shows, as a dishonest or careless authority would have it. */
  const claimed = async (change: (ts: RequestRead["transfers"]) => RequestRead["transfers"]) => {
    const r = await network(query);
    return prepareRequest(query, { ...r, transfers: change(r.transfers) });
  };
  const readOf = async (account: string, from: number, to: number) => (await network({ token: TOKEN, account, from: closeOf(from), to: closeOf(to) })).transfers;
  return { chain, instance, ctxs, auth, query, network, open, claimed, readOf, file };
}

const requestChecks = (rv: Awaited<ReturnType<typeof reviewWarrant>>) => rv.checks.filter((c) => c.id === "request");
const failures = (rv: Awaited<ReturnType<typeof reviewWarrant>>) => requestChecks(rv).filter((c) => !c.ok).map((c) => c.en).join("\n");
const screen = (rv: Awaited<ReturnType<typeof reviewWarrant>>, lang: "en" | "pt" = "en") => {
  const out: string[] = [];
  printReview(rv, lang, (l = "") => out.push(l));
  return out.join("\n");
};

test("request, authority: nine transfers become two warrants bound to one statement; a run stopped half way opens only what is left", async () => {
  const s = await setup();
  const p = prepareRequest(s.query, await s.network(s.query));
  assert.deepEqual(p.parts.map((x) => x.items.length), [8, 1]);
  assert.equal(p.statement.transfers, 9);
  assert.deepEqual([p.statement.firstLedger, p.statement.lastLedger, p.statement.wholePeriod], [100, 199, true]);
  const saved = preparedFromJson(JSON.parse(JSON.stringify(preparedToJson(p))));
  assert.equal(renderStatement(saved.statement), renderStatement(p.statement));
  // The first try stops after part 1 is filed.
  let filed = 0;
  await assert.rejects(
    openRequest(s.chain, s.auth, p, { legalText: LEGAL, noticeIn: 240, expiresIn: 200 }, (w) => {
      s.file(w);
      filed += 1;
      throw new Error("the computer went to sleep");
    }),
    /sleep/,
  );
  const rest = await openRequest(s.chain, s.auth, saved, { legalText: LEGAL, noticeIn: 240, expiresIn: 200 }, s.file);
  assert.equal(filed, 1);
  assert.deepEqual(rest.map((r) => [r.part, r.id, r.opened !== null]), [[1, 1, false], [2, 2, true]]);
  assert.equal(await s.chain.warrantCount(), 2);
});

test("request, authority: refuses a period without transfers, one it cannot read whole (unless told), and an order text that leaves no room", async () => {
  const s = await setup({ oldest: 112 });
  const read = await s.network(s.query);
  assert.throws(() => prepareRequest(s.query, { ...read, startKnown: true, transfers: [] }), /no confidential transfer/);
  assert.throws(() => prepareRequest(s.query, read), /cannot tell before ledger 112/);
  const p = prepareRequest(s.query, read, { partial: true });
  assert.equal(p.statement.wholePeriod, false);
  assert.match(renderStatement(p.statement), /^whole period read no$/m);
  await assert.rejects(openRequest(s.chain, s.auth, p, { legalText: "x".repeat(4000), noticeIn: 240, expiresIn: 200 }), /4096 bytes/);
  assert.equal(await s.chain.warrantCount(), 0, "nothing was opened");
});

test("request, guardian: both parts of an honest request are COMPLETE, and are approved", async () => {
  const s = await setup();
  await s.open(prepareRequest(s.query, await s.network(s.query)));
  for (const id of [1, 2]) {
    const rv = await reviewWarrant(s.ctxs[0]!, id);
    assert.ok(rv.allOk, JSON.stringify(rv.checks.filter((c) => !c.ok)));
    assert.equal(rv.request?.verdict, "complete");
    assert.deepEqual([rv.request?.part, rv.request?.warrants], [id, [1, 2]]);
    const text = screen(rv);
    assert.match(text, new RegExp(`request: +part ${id} of 2 \\(warrants 1, 2\\): COMPLETE`), text);
    assert.match(text, /names? exactly the 9 transfers the network shows/);
    assert.match(screen(rv, "pt"), /COMPLETO/);
  }
  await approveAndDeliver(s.ctxs[0]!, 1, { waitSeconds: 0, emit: () => {}, recordFromReading: true });
});

test("request, guardian: never COMPLETE while a part is not open, or when the network cannot be read back to the start of the period; that alone is not a refusal", async () => {
  const s = await setup();
  const p = prepareRequest(s.query, await s.network(s.query));
  await assert.rejects(openRequest(s.chain, s.auth, p, { legalText: LEGAL, noticeIn: 240, expiresIn: 200 }, (w) => {
    s.file(w);
    throw new Error("stop");
  }));
  const early = await reviewWarrant(s.ctxs[0]!, 1);
  assert.equal(early.request?.verdict, "cannot-tell");
  assert.ok(early.allOk);
  assert.match(screen(early), /CANNOT TELL[\s\S]*part 2 is not open on this instance/);

  const old = await setup({ oldest: 105 });
  await old.open(prepareRequest(old.query, await old.network(old.query), { partial: true }));
  const rv = await reviewWarrant(old.ctxs[0]!, 1);
  assert.equal(rv.request?.verdict, "cannot-tell");
  assert.match(screen(rv), /cannot tell before ledger 105/);
  assert.doesNotMatch(screen(rv), /COMPLETE\b/);
  assert.match(screen(rv, "pt"), /não dá para saber antes do ledger 105/);

  const { accountTransfers: _none, ...blind } = s.ctxs[1]!;
  assert.equal((await reviewWarrant(blind as GuardianContext, 1)).request?.verdict, "cannot-tell");
  const down = { ...s.ctxs[1]!, accountTransfers: async () => Promise.reject(new Error("fetch failed")) };
  assert.match(screen(await reviewWarrant(down, 1)), /CANNOT TELL[\s\S]*fetch failed/);
});

test("request, guardian: a verdict that changes after the screen changes its code", async () => {
  const s = await setup();
  await s.open(prepareRequest(s.query, await s.network(s.query)));
  const ctx = s.ctxs[0]!;
  const seen = approvalCode(ctx, await reviewWarrant(ctx, 1));
  const down = { ...ctx, accountTransfers: async () => Promise.reject(new Error("fetch failed")) };
  assert.notEqual(approvalCode(ctx, await reviewWarrant(down, 1)), seen);
  const said: string[] = [];
  assert.equal((await decideApproval(ctx, 1, "en", { tty: false, ask: async () => false, say: (l = "") => said.push(l) })).act, false);
});

/** The history archives' answer, as readAccountHistory gives it: transactions, no event index. */
const archives = (s: Awaited<ReturnType<typeof setup>>, change: (r: RequestRead) => RequestRead = (r) => r) => {
  const asked: { firstLedger: number; lastLedger: number }[] = [];
  const accountHistory = async (q: AccountQuery & { firstLedger: number; lastLedger: number }) => {
    asked.push({ firstLedger: q.firstLedger, lastLedger: q.lastLedger });
    const list = (await s.readOf(ALICE, 100, 200)).map((t) => ({ ...t, eventIndex: 0 }));
    return { read: change({ source: "history", firstLedger: q.firstLedger, lastLedger: q.lastLedger, startKnown: true, endKnown: true, transfers: list, bySpender: [], undecided: [] }), archives: ["SDF 1", "SDF 2"], bytes: 1 };
  };
  return { asked, accountHistory };
};

test("request, guardian: with --history a period the RPC no longer covers is read from the history archives, and the screen says whom that trusts", async () => {
  const s = await setup();
  await s.open(prepareRequest(s.query, await s.network(s.query)));
  // The RPC forgot the first ledgers, and the transfers themselves.
  const forgot = async (q: AccountQuery): Promise<RequestRead> => ({ ...(await s.network(q)), firstLedger: 150, startKnown: false, transfers: [] });
  const old = { ...s.ctxs[0]!, accountTransfers: forgot };
  const without = await reviewWarrant(old, 1);
  assert.equal(without.request?.verdict, "cannot-tell");
  assert.match(screen(without), /--history/, "the note names the option");
  const { asked, accountHistory } = archives(s);
  const ctx = { ...old, accountHistory };
  const rv = await reviewWarrant(ctx, 1);
  assert.deepEqual(asked, [{ firstLedger: 100, lastLedger: 199 }]);
  assert.equal(rv.request?.verdict, "complete", JSON.stringify(rv.checks.filter((c) => !c.ok)));
  assert.match(screen(rv), /history archives[\s\S]*trusts/);
  assert.match(screen(rv, "pt"), /arquivos de histórico[\s\S]*confia/);
  // The code belongs to the screen with the option, and its line says so.
  assert.notEqual(approvalCode(ctx, rv), approvalCode(old, without));
  assert.match(reviewFooter(ctx, rv, "en").join("\n"), /approve 1 --history --confirm [0-9a-f]{8}/);
  assert.doesNotMatch(reviewFooter(old, without, "en").join("\n"), /--history/);
});

test("request, guardian: the archives refuse a transfer left out, are not asked while the RPC covers the period, and their failure is no answer", async () => {
  const s = await setup();
  const all = await s.readOf(ALICE, 100, 200);
  await s.open(await s.claimed(() => all.slice(1)));
  const forgot = async (q: AccountQuery): Promise<RequestRead> => ({ ...(await s.network(q)), firstLedger: 150, startKnown: false, transfers: [] });
  const wrong = await reviewWarrant({ ...s.ctxs[0]!, accountTransfers: forgot, accountHistory: archives(s).accountHistory }, 1);
  assert.equal(wrong.allOk, false);
  assert.match(failures(wrong), /leaves out 1 transfer/);
  const h = archives(s);
  await reviewWarrant({ ...s.ctxs[0]!, accountHistory: h.accountHistory }, 1);
  assert.deepEqual(h.asked, []);
  const honest = await setup();
  await honest.open(prepareRequest(honest.query, await honest.network(honest.query)));
  const down = await reviewWarrant({ ...honest.ctxs[0]!, accountTransfers: forgot, accountHistory: async () => Promise.reject(new Error("the archives disagree")) }, 1);
  assert.equal(down.request?.verdict, "cannot-tell");
  assert.match(screen(down), /CANNOT TELL[\s\S]*the archives disagree/);
  const part = await reviewWarrant({ ...honest.ctxs[0]!, accountTransfers: forgot, accountHistory: archives(honest, (r) => ({ ...r, startKnown: false })).accountHistory }, 1);
  assert.equal(part.request?.verdict, "cannot-tell", "a range that is not the whole period is not complete");
});

test("request, guardian: another authority's warrant with a part's scope hash is not that part", async () => {
  const s = await setup();
  const p = prepareRequest(s.query, await s.network(s.query));
  await assert.rejects(openRequest(s.chain, s.auth, p, { legalText: LEGAL, noticeIn: 240, expiresIn: 200 }, (w) => {
    s.file(w);
    throw new Error("stop");
  }));
  // The scope hash is public once it is on chain: anyone registered can open a warrant that carries it.
  const other = createAuthority(fresh(), "Someone else");
  await registerAuthority(s.chain, other);
  const theirs = await openWarrant(s.chain, other, { items: p.parts[1]!.items, scopeSalt: p.parts[1]!.salt, legalText: `${LEGAL}\n\n${renderStatement(p.statement)}`, noticeIn: 240, expiresIn: 200 });
  const again = parseInstance(recordOpened(s.instance.file, other, theirs), "memory") as DeployedInstance;
  Object.assign(s.instance, { labels: again.labels, sealedDocuments: again.sealedDocuments, file: again.file });
  const rv = await reviewWarrant(s.ctxs[0]!, 1);
  assert.deepEqual(rv.request?.warrants, [1, null]);
  assert.equal(rv.request?.verdict, "cannot-tell");
});

test("request, guardian: a sibling part whose own order does not carry the same statement is refused by name", async () => {
  const s = await setup();
  const p = prepareRequest(s.query, await s.network(s.query));
  await assert.rejects(openRequest(s.chain, s.auth, p, { legalText: LEGAL, noticeIn: 240, expiresIn: 200 }, (w) => {
    s.file(w);
    throw new Error("stop");
  }));
  s.file(await openWarrant(s.chain, s.auth, { items: p.parts[1]!.items, scopeSalt: p.parts[1]!.salt, legalText: LEGAL, noticeIn: 240, expiresIn: 200 }));
  const rv = await reviewWarrant(s.ctxs[0]!, 1);
  assert.equal(rv.allOk, false);
  assert.equal(rv.request?.verdict, "wrong");
  assert.match(failures(rv), /warrant 2 is part 2 of this statement, but its own order does not carry the same statement/);
});

test("request, guardian: a statement about another instance of the same token is refused", async () => {
  const s = await setup();
  const p = prepareRequest(s.query, await s.network(s.query));
  const theirs = renderStatement({ ...p.statement, contract: TOKEN });
  const w = await openWarrant(s.chain, s.auth, { items: p.parts[0]!.items, scopeSalt: p.parts[0]!.salt, legalText: `${LEGAL}\n\n${theirs}`, noticeIn: 240, expiresIn: 200 });
  s.file(w);
  assert.match(failures(await reviewWarrant(s.ctxs[0]!, w.id)), /another instance/);
});

test("request, guardian: the authority's other warrants are not parts, and a part opened twice is the one under review, or the first that opens", async () => {
  const s = await setup();
  const p = prepareRequest(s.query, await s.network(s.query));
  await s.open(p);
  const again = async (k: number) => s.file(await openWarrant(s.chain, s.auth, { items: p.parts[k]!.items, scopeSalt: p.parts[k]!.salt, legalText: `${LEGAL}\n\n${renderStatement(p.statement)}`, noticeIn: 240, expiresIn: 200 }));
  s.file(await openWarrant(s.chain, s.auth, { items: p.parts[1]!.items, legalText: LEGAL, noticeIn: 240, expiresIn: 200 }));
  await again(0);
  await again(1);
  const rv = await reviewWarrant(s.ctxs[0]!, 1);
  assert.equal(failures(rv), "");
  assert.deepEqual([rv.request?.verdict, rv.request?.warrants], ["complete", [1, 2]]);
  assert.deepEqual((await reviewWarrant(s.ctxs[0]!, 4)).request?.warrants, [4, 2]);
  // A warrant the network no longer has is no part either.
  const real = s.chain.warrant.bind(s.chain);
  s.chain.warrant = async (id) => (id === 3 ? null : real(id));
  assert.equal((await reviewWarrant(s.ctxs[0]!, 1)).request?.verdict, "complete");
});

test("request, guardian: a statement whose count or whose ledgers are not the request's own is refused", async () => {
  for (const [change, why] of [[{ transfers: 10 }, /says 10 transfers and its parts name 9/], [{ firstLedger: 101 }, /whole period is ledgers 101 to 199, and it is ledgers 100 to 199/]] as const) {
    const s = await setup();
    const p = prepareRequest(s.query, await s.network(s.query));
    Object.assign(p.statement, change);
    await s.open(p);
    const rv = await reviewWarrant(s.ctxs[0]!, 1);
    assert.match(failures(rv), why);
    assert.equal(rv.allOk, false);
  }
});

test("request, guardian: what keeps a request from being called complete is named: a spender's transfers, a call not judged, a transfer not placed", async () => {
  const s = await setup();
  await s.open(prepareRequest(s.query, await s.network(s.query)));
  const cases: [(r: RequestRead) => RequestRead, RegExp][] = [
    [(r) => ({ ...r, bySpender: ["ab".repeat(32)] }), /1 transfer\(s\) made through a spender/],
    [(r) => ({ ...r, undecided: ["ab".repeat(32)] }), /1 transaction\(s\) could not be judged/],
    [(r) => ({ ...r, startKnown: false, firstLedger: 111, transfers: r.transfers.slice(1) }), /1 transfer\(s\) it names could not be placed in the period/],
  ];
  for (const [change, why] of cases) {
    const rv = await reviewWarrant({ ...s.ctxs[0]!, accountTransfers: async (q) => change(await s.network(q)) }, 1);
    assert.equal(rv.request?.verdict, "cannot-tell");
    assert.match(screen(rv), why);
  }
  assert.doesNotMatch(screen(await reviewWarrant({ ...s.ctxs[0]!, accountTransfers: async (q) => cases[0]![0](await s.network(q)) }, 1)), /could not be (placed|judged)/, "only the reason that holds is named");
});

for (const [name, part, change, why] of [
  ["a transfer of another account", 2, async (s) => [...(await s.readOf(ALICE, 100, 200)), ...(await s.readOf(CAROL, 100, 200))], /another account/],
  ["a transfer outside the period", 2, async (s) => s.readOf(ALICE, 100, 300), /outside the period/],
  ["a transfer left out", 1, async (s) => (await s.readOf(ALICE, 100, 200)).slice(1), /leaves out 1 transfer.*ledger 110/],
] as [string, number, (s: Awaited<ReturnType<typeof setup>>) => Promise<RequestRead["transfers"]>, RegExp][]) {
  test(`request, guardian: refuses ${name}`, async () => {
    const s = await setup();
    const transfers = await change(s);
    await s.open(await s.claimed(() => transfers));
    const rv = await reviewWarrant(s.ctxs[0]!, part);
    assert.equal(rv.allOk, false);
    assert.equal(rv.request?.verdict, "wrong");
    assert.match(failures(rv), why);
    assert.match(screen(rv), /request: .*NOT COMPLETE/);
    await assert.rejects(approveAndDeliver(s.ctxs[0]!, part, { waitSeconds: 0, emit: () => {}, recordFromReading: true }), /refusing to approve/);
  });
}

test("request, guardian: refuses two parts that share a transfer", async () => {
  const s = await setup();
  const all = await s.readOf(ALICE, 100, 200);
  await s.open(await s.claimed(() => [...all, all[0]!]));
  for (const id of [1, 2]) assert.match(failures(await reviewWarrant(s.ctxs[0]!, id)), /parts 1 and 2 both name/);
});

test("request, guardian: refuses an order whose statement does not list its warrant, is of another token, or is damaged", async () => {
  const s = await setup();
  const p = prepareRequest(s.query, await s.network(s.query));
  const text = renderStatement(p.statement);
  const cases: [string, RegExp][] = [
    [text, /does not list this warrant/],
    [text.replace(TOKEN, s.chain.registryId), /another token/],
    [text.replace("transfers 9", "transfers 09"), /not in the form/],
  ];
  for (const [i, [statement, why]] of cases.entries()) {
    // Its own salt: a scope hash the statement does not list, except in the last two cases.
    const w = await openWarrant(s.chain, s.auth, { items: p.parts[0]!.items, ...(i > 0 ? { scopeSalt: p.parts[0]!.salt } : {}), legalText: `${LEGAL}\n\n${statement}`, noticeIn: 240, expiresIn: 200 });
    s.file(w);
    const rv = await reviewWarrant(s.ctxs[0]!, w.id);
    assert.match(failures(rv), why);
    assert.equal(rv.allOk, false);
  }
});

test("request, guardian: an ordinary order has no request in its review", async () => {
  const s = await setup();
  const p = prepareRequest(s.query, await s.network(s.query));
  s.file(await openWarrant(s.chain, s.auth, { items: p.parts[1]!.items, legalText: LEGAL, noticeIn: 240, expiresIn: 200 }));
  const rv = await reviewWarrant(s.ctxs[0]!, 1);
  assert.equal(rv.request, null);
  assert.deepEqual(requestChecks(rv), []);
});

test("request, authority: the period is read in UTC, and a date in another form is refused", () => {
  assert.equal(dateUtc("2026-12-20"), Date.UTC(2026, 11, 20) / 1000);
  assert.equal(dateUtc("2026-12-20T10:30Z"), Date.UTC(2026, 11, 20, 10, 30) / 1000);
  for (const bad of ["20/12/2026", "2026-12-20T10:30", "2026-02-30", "2026-12-20 10:30", "yesterday"]) assert.throws(() => dateUtc(bad), /not a date in UTC/, bad);
});
