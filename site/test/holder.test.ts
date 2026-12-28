/**
 * The page's "Did a warrant name a transfer of yours?" (site/src/holder-view.ts):
 * a labelled input, the answer computed from the records the page holds, and
 * the warrants it cannot speak for said apart.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { mountHolder } from "../src/holder-view.js";
import { boot } from "../src/main.js";
import { PAGE_PATH } from "../src/paths.js";
import { loadArchive } from "../src/snapshot-cli.js";

import { FakeDocument, type FakeElement } from "./fake-dom.js";
import { withoutPeople } from "./people.js";

const archive = withoutPeople(loadArchive()!);
const REFERENCE = archive.reference.record!.contract;
// The sender and the receiver of the one transfer both warrants of the reference instance name.
const REF_SENDER = "GCB23JZCDGRFC7RWKOCIEAIZCGNI2DXE24S7PCAGF7LWDGUDSETMWKYB";
const REF_RECEIVER = "GBOV3N6ZPWOROVEPJJF2HL7P7OLPNA3M4GGXU26UIY4YPRAWDWUJQ4IH";
// The recorded demo of Dec 20: Alice sends the transfer its warrant names, and that warrant was late and caught guardian 2.
const ALICE = "GBGZ2IKY2IDUDU3MWCJVVDNDLHZWVW7W73C4GJ5IMN4NSWJ3QOAGI2BJ";
// A guardian's account: valid, and in no named transfer.
const STRANGER = "GDLRM2VCDXQQCKWQQIXSPA43NRYX7M5JFDXK3PPK3R767NQJA4YIHWGJ";

interface Section {
  body: FakeElement;
  input: FakeElement;
  status: () => string;
  details: () => string;
  ask: (account: string) => void;
}

function open(a: unknown = archive): Section {
  const doc = new FakeDocument();
  const body = doc.createElement("div");
  body.setAttribute("id", "holder-body");
  doc.body.appendChild(body);
  boot({ document: doc as unknown as Document, archive: a, href: "file:///x/site/index.html", fetch: undefined, offline: true, defer: (f) => f() });
  const input = doc.getElementById("holder-account")!;
  return {
    body,
    input,
    status: () => doc.getElementById("holder-status")!.textContent,
    details: () => doc.getElementById("holder-answer")!.textContent,
    ask: (account) => {
      input.value = account;
      let prevented = false;
      body.all().find((e) => e.tagName === "form")!.dispatch("submit", { preventDefault: () => (prevented = true) });
      assert.ok(prevented, "the form must not leave the page");
    },
  };
}

test("the section is in the page, with a real label, a hint, a submit button and a live region", () => {
  const html = readFileSync(PAGE_PATH, "utf8");
  assert.match(html, /<section id="holder" aria-labelledby="holder-title">/);
  assert.match(html, /<h2 id="holder-title">/);
  assert.match(html, /<div id="holder-body">/);
  assert.match(html, /<a [^>]*href="#holder">/, "the top of the page links to the section");
  const { body, input } = open();
  assert.equal(input.tagName, "input");
  const label = body.all().find((e) => e.tagName === "label")!;
  assert.equal(label.getAttribute("for"), input.id);
  assert.ok(label.textContent.length > 0);
  const hint = body.all().find((e) => e.id === input.getAttribute("aria-describedby"))!;
  assert.match(hint.textContent, /stays in this browser/);
  assert.ok(body.all().some((e) => e.tagName === "button" && e.getAttribute("type") === "submit"));
  const status = body.all().find((e) => e.id === "holder-status")!;
  assert.deepEqual([status.getAttribute("role"), status.getAttribute("aria-live")], ["status", "polite"]);
  assert.equal(status.textContent, "");
});

test("the example button fills the input with a recorded account and answers at once", () => {
  const s = open();
  const example = s.body.all().find((e) => e.tagName === "button" && e.getAttribute("type") === "button")!;
  example.click();
  assert.equal(s.input.value, REF_SENDER);
  assert.match(s.status(), /^2 warrants name a transfer of this account\./);
  const cards = s.body.byClass("holder-warrant");
  assert.equal(cards.length, 2);
  // The newest on top, as in the register, each linked to its case file.
  assert.deepEqual(cards.map((c) => c.all().find((e) => e.tagName === "a")!.getAttribute("href")), [`#w-${REFERENCE}-2`, `#w-${REFERENCE}-1`]);
  const second = cards[1]!.textContent;
  assert.match(second, /Published/);
  assert.match(second, /Example Court, testnet fiction/);
  assert.match(second, /This account is the sender; the receiver is GBOV3N6Z/);
  assert.match(second, /Opened2026-12-23 01:43:52 UTC/);
  assert.match(second, /Notice date2026-12-23 03:43:42 UTC/);
  assert.match(second, /Scope revealed2026-12-23 03:43:52 UTC/);
  // Guardian 1 was replaced after warrant 1: the seat is the address that held it then, never today's name.
  assert.match(second, /Approvedguardians 1 \(GAZIZCWM\.\.\.NUCKY4\) and 3 \(Arthur\)/);
  assert.match(cards[0]!.textContent, /Approvedguardians 1 \(Sec\.Esp\) and 2 \(kristen\)/);
  assert.match(second, /Lateno LATE recorded/);
  assert.match(second, /Violationsnone recorded/);
});

test("the receiver is found too, and lower case or spaces around the account do not matter", () => {
  const s = open();
  s.ask(`  ${REF_RECEIVER.toLowerCase()} `);
  assert.match(s.status(), /^2 warrants name a transfer of this account\./);
  assert.match(s.details(), /This account is the receiver; the sender is GCB23JZC/);
});

test("LATE and a violation are shown on the warrant that has them", () => {
  const s = open();
  s.ask(ALICE);
  assert.match(s.status(), /^1 warrant names a transfer of this account\./);
  assert.match(s.details(), /LATE recorded on 2026-12-20/);
  assert.match(s.details(), /Guardian 2 delivered a part for the wrong transfer \(WrongPoint\)/);
});

test("a false blinded point is shown as the authority's, on the warrant that has it", () => {
  const s = open();
  s.ask("GARR35SMC2CESS6P5GXGNPI6BCBI3RGCD3WXTIDLS2XQTFECRJZ7IV44");
  assert.match(s.status(), /^2 warrants name a transfer of this account\./);
  const [second, first] = s.body.byClass("holder-warrant").map((c) => c.textContent);
  assert.match(second!, /ViolationsBy the authority: blinded point 0 stands for something its revealed scope does not name; recorded by the contract on 2026-12-27/);
  assert.match(first!, /Violationsnone recorded/);
});

test("a no covers only the scopes that were read, and the warrants it cannot speak for are counted in one line, by reason", () => {
  const s = open();
  s.ask(STRANGER);
  assert.match(s.status(), /^No warrant whose scope this page could read names a transfer of this account \(9 scopes read in full\)\. For 16 other warrants this lookup cannot tell\.$/);
  assert.equal(s.body.byClass("holder-warrant").length, 0);
  const text = s.details();
  assert.match(
    text,
    /^Not a no: of the 16 warrants this lookup cannot tell about, 5 have scopes not revealed \(1 before the notice date, 2 past it, 2 refused\); 1 is revealed, but the page does not hold every transfer named; 10 are on older builds, kept here without the transfers\./,
  );
  assert.match(text, /The oldest reading used is of 2026-12-24 00:01:\d\d UTC/);
  // One line, not an entry for each warrant. Every warrant of the page is accounted for: 8 read, 16 not.
  assert.equal(s.body.byClass("holder-unknown").length, 1);
  assert.equal(s.body.byClass("holder-unknown")[0]!.all().filter((e) => e.tagName === "li" || e.tagName === "a").length, 0);
});

test("something that is not an account gets an error on the field, not an answer", () => {
  const s = open();
  for (const bad of ["", "GABC", `${REF_SENDER.slice(0, -1)}A`]) {
    s.ask(bad);
    assert.match(s.status(), /not a Stellar account/);
    assert.equal(s.input.getAttribute("aria-invalid"), "true");
    assert.equal(s.details(), "");
  }
  s.ask(REF_SENDER);
  assert.equal(s.input.getAttribute("aria-invalid"), "false");
});

test("without the archive there is no example and no false no", () => {
  const s = open(null);
  assert.equal(s.body.all().filter((e) => e.tagName === "button").length, 1);
  s.ask(REF_SENDER);
  assert.match(s.status(), /^This page has no revealed scope it could read, so it has no answer for this account\.$/);
});

test("when the page reads the chain after the question, the answer follows and the input is left alone", () => {
  const before = structuredClone(archive);
  for (const w of before.reference.record!.snapshot!.warrants) w.scope = null;
  const doc = new FakeDocument();
  const page = boot({ document: doc as unknown as Document, archive: before, href: "file:///x/site/index.html", fetch: undefined, offline: true, defer: (f) => f() });
  const reference = page.entries.filter((e) => e.role === "reference");
  let record = before.reference.record!;
  const body = doc.createElement("div");
  doc.body.appendChild(body);
  const view = mountHolder(body as unknown as HTMLElement, { entries: () => reference, record: () => record, archive });
  const input = doc.getElementById("holder-account")!;
  input.value = REF_SENDER;
  body.all().find((e) => e.tagName === "form")!.dispatch("submit", { preventDefault: () => undefined });
  assert.match(doc.getElementById("holder-status")!.textContent, /no answer for this account\. For 2 other warrants this lookup cannot tell\.$/);
  record = archive.reference.record!;
  view.refresh();
  assert.equal(doc.getElementById("holder-status")!.textContent, "2 warrants name a transfer of this account.");
  assert.equal(doc.getElementById("holder-account"), input);
  assert.equal(input.value, REF_SENDER);
});
