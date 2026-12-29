/**
 * The page's four recorded sections, "Attacks the contract refused", "Two
 * keys to ask, two officers to answer", "One request, two warrants" and "Three
 * machines, three operating systems": everything they show is read
 * from the committed records, in the sources and in the bundle a visitor
 * runs, and the page says what the records do not show.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import vm from "node:vm";

import { FeeBumpTransaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { TESTNET, describeCall, signedBy } from "@warrant/chain";

import { loadAttackRecord, recordChecks } from "../../packages/tools/src/attacks/record.js";
import { jointRecordChecks, jointRecordPath, readJointRecord } from "../../packages/tools/src/joint-record.js";
import { machinesRecordPath, readMachinesRecord } from "../../packages/tools/src/machines/record.js";
import { boot } from "../src/main.js";
import { APP_PATH, PAGE_PATH, REPO_ROOT } from "../src/paths.js";
import { JOINT_SIGNERS } from "../src/recorded-view.js";
import { REQUEST_RECORD, loadRequestRecord, loadRequestSnapshot, trimAttacks, trimJoint, trimMachines, trimRequest } from "../src/recorded.js";

import { FakeDocument, type FakeElement } from "./fake-dom.js";

const attacks = loadAttackRecord();
const joint = readJointRecord(jointRecordPath());
const request = loadRequestRecord();
const publicRun = readMachinesRecord(machinesRecordPath());
const html = readFileSync(PAGE_PATH, "utf8");
const text = (s: string) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
const section = (id: string) => new RegExp(`<section id="${id}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? "";
const txUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
const accountUrl = (a: string) => `https://stellar.expert/explorer/testnet/account/${a}`;
const hrefs = (el: FakeElement) => el.all().filter((e) => e.tagName === "a").map((e) => e.getAttribute("href")!);

function pageDocument(): FakeDocument {
  const doc = new FakeDocument();
  for (const id of ["attacks-body", "joint-body", "request-body", "machines-body", "cases"]) {
    const el = doc.createElement("div");
    el.setAttribute("id", id);
    doc.body.appendChild(el);
  }
  return doc;
}

/** The three sections drawn by the sources, with no archive and no network: they need neither. */
function drawn(): FakeDocument {
  const doc = pageDocument();
  boot({ document: doc as unknown as Document, archive: undefined, href: "file:///x/site/index.html", fetch: undefined, offline: true, defer: (f) => f() });
  return doc;
}

/** The same, drawn by the committed site/app.js, as a browser runs it. */
function drawnByBundle(): FakeDocument {
  const doc = pageDocument();
  const document = Object.assign(doc, { addEventListener: () => {} });
  const window = { location: { search: "?offline", href: "file:///x/site/index.html?offline", hash: "" }, addEventListener: () => {} };
  vm.runInNewContext(readFileSync(APP_PATH, "utf8"), { window, document, setTimeout, TextEncoder, TextDecoder, URL, crypto: globalThis.crypto, console });
  return doc;
}

function assertAttacks(doc: FakeDocument): void {
  const body = doc.getElementById("attacks-body")!;
  const rows = body.byClass("attack");
  assert.equal(rows.length, attacks.attacks.length);
  for (const a of attacks.attacks) {
    const mine = rows.filter((r) => hrefs(r).includes(txUrl(a.hash)));
    assert.equal(mine.length, 1, `${a.id} is shown once`);
    assert.equal(mine[0]!.byClass("attack-what")[0]!.textContent, a.what);
    assert.equal(mine[0]!.byClass("attack-answer")[0]!.textContent, `${a.expected.name} (${a.onChain.code})`);
  }
  assert.ok(body.textContent.includes(`${attacks.honest.length} honest transactions`), "the honest steps of the same run are counted");
  assert.ok(hrefs(body).includes(`https://stellar.expert/explorer/testnet/contract/${attacks.contract}`));
}

function assertJoint(doc: FakeDocument): void {
  const body = doc.getElementById("joint-body")!;
  for (const [who, a, accepted] of [["authority", joint.authority, joint.warrant.openTx], ["organisation", joint.organisation, joint.warrant.organisationApproveTx]] as const) {
    const panel = body.byClass(`joint-${who}`)[0];
    assert.ok(panel, `the ${who} is shown`);
    assert.ok(hrefs(panel).includes(accountUrl(a.account)));
    assert.ok(hrefs(panel).includes(txUrl(a.setupTx)));
    const refused = joint.refused.find((x) => x.account === who)!;
    const [no, yes] = panel.byClass("attempt");
    assert.match(no!.textContent, new RegExp(`Refused.*${refused.code}`));
    assert.deepEqual(hrefs(no!), [], "a refused attempt is in no ledger: nothing to link");
    assert.match(yes!.textContent, /Accepted/);
    assert.deepEqual(hrefs(yes!), [txUrl(accepted)]);
    // The dots are the account's keys that sign, filled for those that signed.
    const signers = a.signers.filter((s) => s.weight > 0).length + (a.masterWeight > 0 ? 1 : 0);
    for (const [row, signed] of [[no!, 1], [yes!, 2]] as const) {
      assert.equal(row.byClass("dot").length, signers);
      assert.equal(row.byClass("dot-approved").length, signed);
      assert.ok(row.textContent.includes(`${signed} of the ${a.thresholds.medium} signatures needed`));
    }
  }
  const s = joint.separate!;
  const second = body.byClass("joint-separate")[0]!;
  assert.match(second.textContent, /in separate processes, each holding only its own key.*Both processes ran on one computer/);
  assert.deepEqual(hrefs(second), [`https://stellar.expert/explorer/testnet/contract/${s.contract}`, txUrl(s.warrant.openTx)]);
  for (const x of joint.refused) assert.ok(!hrefs(body).includes(txUrl(x.hash)), "a refused attempt is never linked as a transaction");
}

/** The request, its two warrants and the one refused. */
function assertRequest(doc: FakeDocument): void {
  const body = doc.getElementById("request-body")!;
  const s = loadRequestSnapshot();
  assert.ok(hrefs(body).includes(accountUrl(request.request.account)));
  for (const t of [request.request.from, request.request.until]) assert.ok(body.textContent.includes(t.replace("T", " ").replace("Z", " UTC")), t);
  const rows = body.byClass("attack");
  assert.equal(rows.length, 3);
  for (const id of [1, 2, 3]) {
    const opened = s.events.find((e) => e.name === "warrant_opened" && e.topics[0] === id)!;
    assert.deepEqual(hrefs(rows[id - 1]!), [txUrl(opened.txHash)]);
    assert.ok(rows[id - 1]!.textContent.includes(`Warrant ${id}`));
  }
  for (const id of [1, 2]) assert.ok(rows[id - 1]!.textContent.includes(`${s.warrants[id - 1]!.scope!.items.length} transfer`));
  assert.match(rows[2]!.textContent, /left one transfer out.*Refused by two guardians/);
  assert.match(body.textContent, /Warrants 1 and 2 together name exactly the 9 transfers the network shows for this account in this period/);
}

test("the page shows that two warrants are the parts of one request, and complete, as recorded", () => {
  assertRequest(drawn());
  const t = text(section("request"));
  assert.match(t, /one token/);
  assert.match(t, /npm run verify -- --request --history/);
});

test("the build refuses a record of the request that its own snapshot does not call complete", () => {
  assert.equal(trimRequest(request, loadRequestSnapshot()).transfers.count, request.transfers.count);
  const less = loadRequestSnapshot();
  less.requests![0]!.read!.transfers.push({ ...less.requests![0]!.read!.transfers[0]!, txHash: "ab".repeat(32) });
  assert.throws(() => trimRequest(request, less), /MISSING/);
  assert.throws(() => trimRequest({ ...request, contract: joint.contract }, loadRequestSnapshot()), /another instance/);
  assert.ok(REQUEST_RECORD.endsWith(".json"));
});

function assertMachines(doc: FakeDocument): void {
  const body = doc.getElementById("machines-body")!;
  const m = publicRun.machines;
  const rows = body.byClass("machine");
  assert.equal(rows.length, 3);
  for (const [i, s] of m.systems.entries()) {
    const row = rows[i]!;
    const deliver = m.transactions.filter((t) => t.fn === "deliver_item" && t.source === s.address).at(-1);
    assert.ok(row.textContent.startsWith(s.os.split(" image ")[0]!), row.textContent);
    assert.ok(row.textContent.includes(s.os.split(" image ")[1]!));
    assert.deepEqual(hrefs(row), [accountUrl(s.address), ...(deliver ? [txUrl(deliver.hash)] : []), m.run.jobs![i]!.url]);
    assert.match(row.textContent, deliver ? /Approved and delivered.*last of its 8 parts, each verified by the contract when posted/ : /Did not answer/);
    assert.equal(m.transactions.filter((t) => t.fn === "deliver_item" && t.source === s.address).length, deliver ? 8 : 0);
  }
  assert.equal(rows.filter((r) => /Approved and delivered/.test(r.textContent)).length, 2);
  assert.match(body.textContent, /parts of guardians 2 and 3 the authority opened 17\.5 XLM\. The sender's own wallet says it sent 17\.5 XLM/);
  assert.equal(m.opened.amount, "175000000");
  assert.equal(m.opened.walletAmount, "175000000");
  for (const url of [m.run.url!, ...m.run.jobs!.map((j) => j.url), txUrl(m.opened.transfer), `https://stellar.expert/explorer/testnet/contract/${publicRun.contract}`]) assert.ok(hrefs(body).includes(url), url);
}

test("the page shows the three machines, their accounts, who answered, the opened amount and every job, as recorded", () => assertMachines(drawn()));

test("the page shows every recorded attack once: what was tried, the contract's error and the transaction", () => assertAttacks(drawn()));

test("the page shows the two joint accounts, the two attempts refused and the two accepted, as recorded", () => assertJoint(drawn()));

test("the committed bundle draws the same three sections from the records as they are now (run npm run site:build after a change)", () => {
  const doc = drawnByBundle();
  assertAttacks(doc);
  assertJoint(doc);
  assertRequest(doc);
  assertMachines(doc);
  const fresh = drawn();
  for (const id of ["attacks-body", "joint-body", "request-body", "machines-body"]) assert.equal(doc.getElementById(id)!.textContent, fresh.getElementById(id)!.textContent);
});

test("who signed the accepted transactions and the refused attempts is what their envelopes carry", () => {
  const signers = (envelope: string, a: typeof joint.authority) => {
    const tx = TransactionBuilder.fromXDR(envelope, TESTNET.passphrase);
    const inner = tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx;
    return { method: describeCall(inner).method, names: signedBy(inner, a).keys.map((k) => a.names[k]!.replace(/ \(.*\)$/, "")).sort() };
  };
  for (const [who, accepted, method] of [["authority", joint.warrant.openTx, "open_warrant"], ["organisation", joint.warrant.organisationApproveTx, "approve"]] as const) {
    const a = joint[who];
    const refused = joint.refused.find((x) => x.account === who)!;
    assert.deepEqual(signers(refused.envelope, a), { method, names: [...JOINT_SIGNERS[who].refused].sort() });
    assert.deepEqual(signers(joint.transactions.find((t) => t.hash === accepted)!.envelope!, a), { method, names: [...JOINT_SIGNERS[who].accepted].sort() });
  }
});

test("the build embeds only what the page shows, and refuses a record that does not agree with itself", () => {
  assert.deepEqual(recordChecks(attacks).filter((l) => l.verdict === "fail"), []);
  assert.deepEqual(jointRecordChecks(joint).filter((l) => l.verdict === "fail"), []);
  assert.ok(!/envelope|diagnosticEvents|Xdr/.test(JSON.stringify([trimAttacks(attacks), trimJoint(joint), trimMachines(publicRun)])), "the page needs neither envelopes nor events");
  const wrongCode = structuredClone(attacks);
  wrongCode.attacks[0]!.onChain.code = 3;
  assert.throws(() => trimAttacks(wrongCode), /ceremony-repeat/);
  const wrongAnswer = structuredClone(joint);
  wrongAnswer.refused[0]!.code = "txSuccess";
  assert.throws(() => trimJoint(wrongAnswer), /open_warrant by the requester alone/);
  const wrongSender = structuredClone(publicRun);
  wrongSender.machines.transactions[0]!.source = publicRun.machines.coordinator;
  assert.throws(() => trimMachines(wrongSender), /three machines does not agree/);
});

test("the attacks' introduction gives the record's count and says what the ledger does not keep", () => {
  const t = text(section("attacks"));
  assert.ok(t.includes(`${attacks.attacks.length} attacks`), t);
  // Nine of them are against a checked warrant; eight are the calls of the recorded checked run, sent again elsewhere.
  const checkedRun = JSON.parse(readFileSync(join(REPO_ROOT, "contracts/warrant/evidence/testnet-checked-dec27.json"), "utf8")) as { contract: string; attacks: { id: string; hash: string }[] };
  const again = attacks.attacks.filter((a) => checkedRun.attacks.some((c) => c.id === a.id));
  assert.deepEqual([checkedRun.attacks.length, again.length], [8, 8]);
  assert.ok(checkedRun.contract !== attacks.contract && again.every((a) => !checkedRun.attacks.some((c) => c.hash === a.hash)));
  assert.match(t, /Nine are against a checked warrant\. Eight of those repeat, on another instance, the calls refused in the recorded checked run; the ninth, a part sent after the warrant expired, is only here\./);
  assert.match(t, /real transactions/);
  assert.match(t, /about a week/);
  assert.match(t, /the ledger itself keeps only that the call failed/);
  assert.match(t, /synthetic/);
  assert.match(t, /npm run verify -- --attacks --history/);
  assert.ok(section("attacks").includes("https://github.com/otavioturatti/countersign/blob/main/contracts/warrant/evidence/testnet-attacks.json"));
});

test("the closed lines of the recorded sections say what the records say", () => {
  const line = (id: string) => /<span class="ev-line">([^<]*)</.exec(section(id))![1]!;
  assert.equal(line("attacks"), `${attacks.attacks.length} of ${attacks.attacks.length} refused, each a real transaction on the testnet that failed.`);
  assert.ok(attacks.attacks.every((a) => a.onChain.code === a.expected.code));
  assert.match(line("joint"), /^One signature was refused, two were accepted, for the authority and for a guardian's seat\.$/);
  assert.equal(line("request"), `One account's ${request.transfers.list.filter((t) => t.named).length} transfers in a period, all named across two warrants. A third that hid one was refused.`);
  assert.equal(line("machines"), "Linux, macOS and Windows held one part each. Two answered, and the 17.5 XLM opened is what the sender's wallet says.");
  assert.deepEqual(publicRun.machines.systems.map((s) => /ubuntu|linux/i.test(s.os) ? "Linux" : /mac/i.test(s.os) ? "macOS" : "Windows"), ["Linux", "macOS", "Windows"]);
});

test("the joint accounts' section states its limits", () => {
  const t = text(section("joint"));
  assert.match(t, /before it enters a ledger/);
  assert.match(t, /one computer still holds the seat's whole key share/);
  assert.match(t, /The contract is unchanged/);
  assert.match(t, /One computer played every part/);
  assert.match(t, /npm run verify -- --joint --history/);
});

test("the register says which instances the same three people hold, and the three machines' section states its limits", () => {
  const register = text(section("docket"));
  assert.match(register, /The reference instance is held by three different people, and the second instance by the same three accounts/);
  assert.doesNotMatch(register, /Only the reference instance/);
  const t = text(section("machines"));
  assert.match(t, /three accounts, not three machines/);
  assert.match(t, /GitHub keeps them for a limited time/);
  assert.match(t, /one script from one repository and belong to one company, so this is not three independent people/);
  assert.match(t, /npm run machines -- check --history/);
});

test("the sections are linked at the top, and their links into the repository name real files and headings", () => {
  assert.match(/<p class="hero-try">[\s\S]*?<\/p>/.exec(html)![0], /class="btn btn-quiet" href="#try"/, "the main action is the check above it");
  const nav = /<nav class="hero-links"[\s\S]*?<\/nav>/.exec(html)![0];
  for (const id of ["holder", "attacks", "joint", "request", "machines"]) assert.ok(nav.includes(`href="#${id}"`), id);
  const headings = new Set([...readFileSync(join(REPO_ROOT, "docs/EVIDENCE.md"), "utf8").matchAll(/^#{1,6} (.+)$/gm)].map((m) => m[1]!.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ /g, "-")));
  const links = [...(section("attacks") + section("joint") + section("request") + section("machines")).matchAll(/href="https:\/\/github\.com\/otavioturatti\/countersign\/blob\/main\/([^"#]+)(?:#([^"]+))?"/g)];
  assert.ok(links.length >= 4);
  for (const [, path, anchor] of links) {
    assert.ok(existsSync(join(REPO_ROOT, path!)), path);
    if (anchor) assert.ok(headings.has(anchor), anchor);
  }
});
