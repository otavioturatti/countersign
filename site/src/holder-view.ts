/**
 * The page's "Did a warrant name a transfer of yours?": an account holder
 * types an account and the page answers from the records it already holds,
 * with the lookup npm run holder uses (packages/tools/src/holder.ts). What
 * is typed is sent nowhere. The warrants whose scope is sealed, or whose
 * transfers the page does not hold, are counted apart, in one line with the
 * reasons: they are never part of a no.
 */

import { authorityFaultText, deliveredText, guardiansText, holderLookup, lateText, refusedPartText, NOT_RECORDED, R_E_CAUTION, transferSentence, type HolderGuardian, type HolderSealed, type HolderWarrant } from "../../packages/tools/src/holder.js";
import { eventKey } from "../../packages/tools/src/snapshot.js";

import type { Archive, InstanceRecord } from "./archive.js";
import { h, replace, type Child } from "./dom.js";
import { utc } from "./model.js";
import { account as accountLink, referenceLabels, requester, STAMP_TEXT, tx, violationWords, when, type Entry } from "./render.js";
import { isAccountId, isContractId } from "./xdr.js";

export interface HolderSource {
  /** The page's instances, the reference first. */
  entries: () => Entry[];
  /** The record an entry shows now: the archive's, or the live one merged with it. */
  record: (e: Entry) => InstanceRecord | null;
  archive: Archive | null;
}

export interface HolderView {
  /** Answers the last question again, after the page read the chain. */
  refresh: () => void;
}

/** Warrants the lookup cannot speak for, by reason. */
interface Unknown {
  sealed: Record<HolderSealed["why"], number>;
  unread: number;
  older: number;
}

interface Answer {
  named: { e: Entry; w: HolderWarrant }[];
  readInFull: number;
  unknown: Unknown;
  /** Oldest reading used, Unix seconds. */
  oldest: number | null;
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const nameOf = (e: Entry): string => e.run?.name ?? "Reference";
const warrantLink = (e: Entry, id: number): Child => h("a", { href: `#w-${e.contract}-${id}` }, `${nameOf(e)}, warrant ${id}`);

function lookup(src: HolderSource, account: string): Answer {
  const out: Answer = { named: [], readInFull: 0, unknown: { sealed: { "before-notice": 0, "after-notice": 0, refused: 0, expired: 0 }, unread: 0, older: 0 }, oldest: null };
  for (const e of src.entries()) {
    const s = src.record(e)?.snapshot;
    if (!s) {
      out.unknown.older += e.view.warrants.length;
      continue;
    }
    const a = holderLookup(s, account);
    const labels = referenceLabels(e, src.archive);
    // The page's rule for names (render.ts): only those the reference file gives a guardian it proves to know.
    const named = (gs: HolderGuardian[]) => gs.map((g) => ({ ...g, label: (g.address && labels[g.address]) || null }));
    for (const w of a.named) out.named.push({ e, w: { ...w, approvals: named(w.approvals), rejections: named(w.rejections), delivered: named(w.delivered), published: named(w.published) } });
    out.readInFull += a.notNamed.length;
    for (const x of a.sealed) out.unknown.sealed[x.why] += 1;
    out.unknown.unread += a.unread.length;
    if (a.warrants > 0) out.oldest = Math.min(out.oldest ?? Infinity, Date.parse(a.takenAt) / 1000);
  }
  out.named.sort((a, b) => b.w.openedAt - a.w.openedAt);
  return out;
}

const sealedCount = (u: Unknown): number => Object.values(u.sealed).reduce((n, x) => n + x, 0);
const unknownCount = (u: Unknown): number => sealedCount(u) + u.unread + u.older;

/** One line: why the lookup cannot tell for the warrants it leaves out of the answer, and that this is not a no. */
function unknownLine(u: Unknown): string {
  const s = u.sealed;
  const why = [s["before-notice"] ? `${s["before-notice"]} before the notice date` : "", s["after-notice"] ? `${s["after-notice"]} past it` : "", s.refused ? `${s.refused} refused` : "", s.expired ? `${s.expired} expired` : ""].filter(Boolean).join(", ");
  const parts = [
    sealedCount(u) ? `${count(sealedCount(u), "has a scope", "have scopes")} not revealed (${why})` : "",
    u.unread ? `${count(u.unread, "is", "are")} revealed, but the page does not hold every transfer named` : "",
    u.older ? `${count(u.older, "is", "are")} on older builds, kept here without the transfers` : "",
  ].filter(Boolean);
  return `Not a no: of the ${count(unknownCount(u), "warrant", "warrants")} this lookup cannot tell about, ${parts.join("; ")}.`;
}

function headline(a: Answer): string {
  const unknown = unknownCount(a.unknown);
  const cannot = unknown ? ` For ${count(unknown, "other warrant", "other warrants")} this lookup cannot tell.` : "";
  if (a.named.length) return `${count(a.named.length, "warrant names", "warrants name")} a transfer of this account.${cannot}`;
  if (a.readInFull === 0) return `This page has no revealed scope it could read, so it has no answer for this account.${cannot}`;
  return `No warrant whose scope this page could read names a transfer of this account (${count(a.readInFull, "scope", "scopes")} read in full).${cannot}`;
}

const row = (name: string, ...value: Child[]): Child[] => [h("dt", null, name), h("dd", null, value)];

function warrantCard(e: Entry, w: HolderWarrant): HTMLElement {
  return h(
    "li",
    { class: "holder-warrant" },
    h("h3", null, warrantLink(e, w.id), e.role === "demo" ? h("span", { class: "demo-chip" }, "demo") : null),
    h(
      "dl",
      { class: "fields" },
      row("State", STAMP_TEXT[w.state] ?? w.state),
      w.transfers.map((t) => {
        const text = transferSentence(t);
        return row("Transfer", `${text[0]!.toUpperCase()}${text.slice(1)}. `, tx(t.txHash, undefined, "the transfer the warrant names"), t.rEMatches ? null : h("span", { class: "no" }, ` Caution: ${R_E_CAUTION}.`));
      }),
      row("Requested by", accountLink(w.authority, requester(w.authorityLabel, e.role))),
      row("Opened", when(w.openedAt)),
      row("Notice date", when(w.noticeAt), w.originalNoticeAt !== w.noticeAt ? ` (first set to ${utc(w.originalNoticeAt)})` : null),
      row("Scope revealed", when(w.revealedAt), ` (${count(w.scopeItems, "transfer", "transfers")} in the scope${w.unreadItems ? `, ${w.unreadItems} of them not read` : ""})`),
      row("Approved", guardiansText(w.approvals)),
      w.rejections.length ? row("Refused", guardiansText(w.rejections)) : null,
      row("Delivered", deliveredText(w)),
      row("Late", h("span", { class: w.late ? "o-warn" : null }, lateText(w))),
      row("Violations", w.violations.length + w.authorityFaults.length === 0 ? "none recorded" : [
        ...w.authorityFaults.map((f) => h("span", { class: "o-bad holder-violation" }, authorityFaultText(f).replace(/^b/, "B"))),
        ...w.violations.map((v) => h("span", { class: "o-bad holder-violation" }, `Guardian ${v.guardian} ${violationWords(v.kind)} (${v.kind}), recorded on ${utc(v.recordedAt)}`)),
      ]),
      w.refusedParts?.length ? row("Not kept", w.refusedParts.map((r) => h("span", { class: "o-warn holder-violation" }, `${refusedPartText(r).replace(/^[ag]/, (c) => c.toUpperCase())} `, tx(r.tx, undefined, "the failed transaction with the refused part")))) : null,
      w.refusedNotRecorded ? row("Not kept", `${NOT_RECORDED[0]!.toUpperCase()}${NOT_RECORDED.slice(1)}.`) : null,
      w.refusedGaps.length ? row("Not checked", w.refusedGaps.map((g) => h("span", { class: "holder-violation" }, `${g.text[0]!.toUpperCase()}${g.text.slice(1)}. `, g.tx ? tx(g.tx, undefined, "the transaction not laid to the guardian") : null))) : null,
    ),
  );
}

function details(a: Answer): Child[] {
  return [
    a.named.length ? h("ol", { class: "holder-list", "aria-label": "Warrants that name a transfer of this account, the newest first" }, a.named.map(({ e, w }) => warrantCard(e, w))) : null,
    unknownCount(a.unknown) ? h("p", { class: "holder-unknown" }, unknownLine(a.unknown)) : null,
    a.oldest !== null ? h("p", { class: "holder-asof" }, `The oldest reading used is of ${utc(a.oldest)}. A warrant opened, or a scope revealed, after an instance was read is not in this answer.`) : null,
  ];
}

/** An account the page can answer about: the sender in the first revealed scope it holds the transfer of, the reference instance's when it has one. */
function exampleAccount(src: HolderSource): string | null {
  for (const e of src.entries()) {
    const s = src.record(e)?.snapshot;
    const items = new Set(s?.warrants.flatMap((w) => w.scope?.items.map((i) => eventKey(i.event)) ?? []));
    const t = s?.transfers.find((x) => items.has(eventKey(x.event)));
    if (t) return t.transfer.from;
  }
  return null;
}

export function mountHolder(body: HTMLElement, src: HolderSource): HolderView {
  let asked: string | null = null;
  let shown = "";
  const input = h("input", { id: "holder-account", name: "account", type: "text", class: "mono", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", "aria-describedby": "holder-hint" }) as HTMLInputElement;
  // Only the sentence is announced; the warrants under it are read at the visitor's pace.
  const status = h("p", { id: "holder-status", class: "holder-status", role: "status", "aria-live": "polite" });
  const answer = h("div", { id: "holder-answer" });

  const show = () => {
    if (asked === null) return;
    const a = lookup(src, asked);
    const key = JSON.stringify([asked, a.named.map(({ e, w }) => [e.contract, w]), a.unknown, a.readInFull, a.oldest]);
    if (key === shown) return;
    shown = key;
    const text = headline(a);
    if (status.textContent !== text) replace(status, text);
    replace(answer, details(a));
  };

  const ask = () => {
    const typed = input.value.trim().toUpperCase();
    const valid = isAccountId(typed) || isContractId(typed);
    input.setAttribute("aria-invalid", String(!valid));
    if (valid) {
      asked = typed;
      show();
      return;
    }
    asked = null;
    shown = "";
    replace(status, "This is not a Stellar account: it has 56 characters, starts with G (or C, for a contract), and its last characters check the others.");
    replace(answer);
  };

  const example = exampleAccount(src);
  replace(
    body,
    h(
      "form",
      { class: "holder-form", novalidate: true, onsubmit: (ev) => {
        ev.preventDefault();
        ask();
      } },
      h("label", { for: "holder-account" }, "Stellar account"),
      h(
        "div",
        { class: "holder-ask" },
        input,
        h("button", { type: "submit", class: "btn" }, "Look it up"),
        example ? h("button", { type: "button", class: "btn btn-quiet", onclick: () => {
          input.value = example;
          ask();
        } }, "Try an account from the record") : null,
      ),
      h("p", { id: "holder-hint", class: "holder-hint" }, "56 characters, starting with G. What you type stays in this browser: the answer comes from the data this page already holds."),
    ),
    status,
    answer,
  );
  return { refresh: show };
}
