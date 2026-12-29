/**
 * The page's "Check any confidential token" (site/src/inspect-view.ts): the
 * verdict of npm run inspect in a sentence with links, and plain words when
 * there is no verdict. The testnet's answers are recorded (record.ts --inspect).
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { Keypair, xdr } from "@stellar/stellar-sdk";

import { useDocument } from "../src/dom.js";
import { inspect } from "../src/inspect.js";
import { EXAMPLES, mountInspect } from "../src/inspect-view.js";
import { PAGE_PATH, REPO_ROOT } from "../src/paths.js";
import { makeRpc, type Rpc } from "../src/rpc.js";
import { accountKey, decodeAccount } from "../src/xdr.js";

import { FakeDocument, type FakeElement } from "./fake-dom.js";
import { loadRecording, replay } from "./rpc-fixture.js";

const recorded = replay(loadRecording("rpc-inspect.json"));
const [PEOPLE, DEMO] = EXAMPLES.map((x) => x.token) as [string, string];
const REFERENCE = "CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO";
const NOT_A_TOKEN = "CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU";
const NOTHING_THERE = "CBMEYDHUGZRLMDI5H6URYGZ2XNBBQDQG7C6Z3JXYRMTADX6F24RXVDW4";
const instance = (name: string) => JSON.parse(readFileSync(join(REPO_ROOT, `reference/${name}.json`), "utf8")) as { contract: string; token: string };

function open(rpc: Rpc | null) {
  const doc = new FakeDocument();
  useDocument(doc as unknown as Document);
  const body = doc.createElement("div");
  doc.body.appendChild(body);
  const view = mountInspect(body as unknown as HTMLElement, rpc && (() => rpc));
  const input = doc.getElementById("inspect-token")!;
  const submit = () => body.all().find((e) => e.tagName === "form")!.dispatch("submit", { preventDefault: () => undefined });
  return {
    body,
    input,
    view,
    submit,
    status: () => doc.getElementById("inspect-status")!,
    answer: () => doc.getElementById("inspect-answer")!,
    ask: async (token: string) => {
      input.value = token;
      submit();
      await view.settled();
    },
  };
}
const hrefs = (e: FakeElement) => e.all().filter((x) => x.tagName === "a").map((x) => x.getAttribute("href"));

test("the section is in the page, with a label, a hint and a live region, and the examples are this repository's tokens", () => {
  const html = readFileSync(PAGE_PATH, "utf8");
  assert.match(html, /<section id="inspect" aria-labelledby="inspect-title">/);
  assert.match(html, /<a href="#inspect">/);
  assert.deepEqual([PEOPLE, DEMO, REFERENCE], [instance("three-people").token, instance("checked").token, instance("testnet").token]);
  const { body, input, status } = open(recorded);
  assert.equal(body.all().find((e) => e.tagName === "label")!.getAttribute("for"), input.id);
  assert.ok(body.all().some((e) => e.id === input.getAttribute("aria-describedby")));
  assert.deepEqual([status().getAttribute("role"), status().getAttribute("aria-live"), status().textContent], ["status", "polite", ""]);
});

test("each example answers in one click with the command's verdict and links to the addresses", async () => {
  const s = open(recorded);
  const [people, demo] = s.body.all().filter((e) => e.tagName === "button" && e.getAttribute("type") === "button");
  people!.click();
  await s.view.settled();
  assert.equal(s.input.value, PEOPLE);
  const { contract } = instance("three-people");
  assert.equal(s.status().textContent, `Nobody can replace the key that reads this token's transfers: no account may write it, and contract ${contract}, which may, writes a key only once and already has (the only key found at ids 0 to 199).`);
  assert.deepEqual(hrefs(s.status()), [`https://stellar.expert/explorer/testnet/contract/${contract}`]);
  demo!.click();
  await s.view.settled();
  const verdict = (await inspect(recorded, DEMO)).verdict.text;
  assert.equal(s.status().textContent, `O${verdict.slice(1)}.`);
  assert.match(s.status().textContent, /^One account can replace the key that reads this token's transfers: G\w{55} \(the only key found at ids 0 to 199\)\.$/);
  assert.match(hrefs(s.status())[0]!, /^https:\/\/stellar\.expert\/explorer\/testnet\/account\/G\w{55}$/);
  assert.match(s.answer().textContent, /ledger \d+/);
});

test("a registry with several keys gets a verdict true of each, and no word on who controls a contract that is not an instance build", async () => {
  const s = open(recorded);
  await s.ask(REFERENCE);
  assert.match(s.status().textContent, /^Of the 13 auditor keys found in this token's registry \(ids 0 to 199\), nobody can replace 11; .*; could not tell for id 2: contract CDQSZRJL\w+ may write it/);
  assert.ok(hrefs(s.answer()).includes(`https://stellar.expert/explorer/testnet/contract/${instance("testnet").contract}`));
});

test("an account with the right that is not on the ledger is said not to be there, in the sentence and in the list", async () => {
  const admin = "GCUF53MTL6YIMSN26F3PFFEDP3GQW37T67OQUBTBWMJFWM2H2GRYF7ED";
  const s = open(async (method, params) => (method === "getLedgerEntries" && (params!.keys as string[])[0] === accountKey(admin) ? { entries: [] } : recorded(method, params)));
  await s.ask(DEMO);
  assert.equal(s.status().textContent, `The only account with the right to replace the key that reads this token's transfers is not on the ledger, and cannot sign until someone creates it: ${admin} (the only key found at ids 0 to 199).`);
  assert.match(s.answer().textContent, new RegExp(`${admin} \\(cannot sign now\\)`));
});

test("a contract that is not this kind of token, and an address with nothing there, are said in plain words", async () => {
  const s = open(recorded);
  await s.ask(NOT_A_TOKEN);
  assert.equal(s.status().textContent, "This contract is not an OpenZeppelin confidential token.");
  await s.ask(` ${NOTHING_THERE.toLowerCase()} `);
  assert.equal(s.status().textContent, "There is no contract at this address on this network.");
});

test("an address that cannot be a token is refused before the network is asked", async () => {
  const s = open(async () => assert.fail("nothing to ask"));
  for (const bad of ["", "CABC", `${REFERENCE.slice(0, -1)}A`]) {
    await s.ask(bad);
    assert.match(s.status().textContent, /^This is not a token's address/);
    assert.equal(s.input.getAttribute("aria-invalid"), "true");
  }
  await s.ask("GCUF53MTL6YIMSN26F3PFFEDP3GQW37T67OQUBTBWMJFWM2H2GRYF7ED");
  assert.match(s.status().textContent, /^This is an account\./);
});

test("a testnet that does not answer, or stops halfway, gives no verdict; a page with no network says so", async () => {
  const down = open(makeRpc({ fetch: async () => Promise.reject(new TypeError("Failed to fetch")), attempts: 2, sleep: async () => undefined }));
  await down.ask(DEMO);
  assert.match(down.status().textContent, /^The testnet did not give a full answer, so nothing is said about this token\./);
  assert.equal(down.answer().textContent, "");
  const half = open(async (method, params) => (method === "simulateTransaction" ? Promise.reject(new Error("HTTP 503")) : recorded(method, params)));
  await half.ask(DEMO);
  assert.match(half.status().textContent, /did not give a full answer/);
  const off = open(null);
  await off.ask(DEMO);
  assert.match(off.status().textContent, /without the network/);
});

test("the answer shown is the one to the last question", async () => {
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  let first = true;
  const s = open(async (method, params) => {
    if (first) {
      first = false;
      await gate;
    }
    return recorded(method, params);
  });
  s.input.value = DEMO;
  s.submit();
  const slow = s.view.settled();
  await s.ask(NOTHING_THERE);
  release();
  await slow;
  assert.equal(s.status().textContent, "There is no contract at this address on this network.");
});

test("an account's signers are read as the Stellar SDK writes them", () => {
  const [a, b] = [Keypair.random(), Keypair.random()];
  assert.equal(accountKey(a.publicKey()), xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: a.xdrAccountId() })).toXDR("base64"));
  const entry = xdr.LedgerEntryData.account(new xdr.AccountEntry({
    accountId: a.xdrAccountId(), balance: xdr.Int64.fromString("5"), seqNum: xdr.Int64.fromString("9") as unknown as xdr.SequenceNumber, numSubEntries: 1, inflationDest: b.xdrAccountId(), flags: 0, homeDomain: "a.example",
    thresholds: Buffer.from([1, 0, 2, 3]), signers: [new xdr.Signer({ key: xdr.SignerKey.signerKeyTypeEd25519(b.rawPublicKey()), weight: 7 })], ext: xdr.AccountEntryExt.fromXDR(Buffer.alloc(4)),
  })).toXDR("base64");
  assert.deepEqual(decodeAccount(entry), { address: a.publicKey(), thresholds: [1, 0, 2, 3], weights: [1, 7] });
});
