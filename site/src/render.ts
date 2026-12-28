/**
 * The page's sections, built from the view model (model.ts) with the small
 * DOM helper (dom.ts). Every row that the chain wrote links to its
 * transaction on stellar.expert, and every instance says where its data
 * came from: the live testnet, the archive in the repository, or both.
 */

import proofsFile from "../../reference/guardian-proofs.json" with { type: "json" };
import { refusedNote } from "../../packages/tools/src/checked-checks.js";
import type { CheckLine } from "../../packages/tools/src/checks.js";
import { namedKeyHex } from "../../packages/tools/src/collect.js";

import type { Archive, InstanceRecord } from "./archive.js";
import type { Comparison } from "./compare.js";
import { h, s, type Child } from "./dom.js";
import { VIOLATION_TEXT, shortHash, utc, type InstanceView, type Step, type Tone, type WarrantView } from "./model.js";
import { keyClosed, type CheckReport } from "./live-check.js";
import { notAsked, type Recheck } from "./recheck.js";
import { REPO_URL, docLink, explorerAccount, explorerContract, explorerTx, type Run } from "./runs.js";

export type Source = "archive" | "live" | "both";

export interface Entry {
  contract: string;
  role: "reference" | "demo";
  run: Run | null;
  archived: InstanceRecord | null;
  live: InstanceRecord | null;
  liveError: string | null;
  comparison: Comparison | null;
  view: InstanceView;
  /** Where each step's event was read, by step key. */
  sources: Map<string, Source>;
  /** The checks made on the record shown, each with where its facts came from. */
  report: CheckReport | null;
  /** The same lines, as the case file counts them. */
  recheck: Recheck | null;
  /** The recheck ran on a live read whose transfers came from the archive. */
  recheckTransfersFromArchive: boolean;
  recheckRunning: boolean;
}

export type LiveState =
  | { state: "off"; reason: string }
  | { state: "reading"; detail: string }
  | { state: "done"; ledger: number; at: string }
  | { state: "failed"; error: string };

// ---------------------------------------------------------------- small pieces

/** A transaction link; `context` says what the transaction did, for screen readers. */
export const tx = (hash: string | null | undefined, label?: string, context?: string): Child => {
  if (!hash) return null;
  const text = label ?? `tx ${hash.slice(0, 8)}`;
  return h("a", { class: "tx", href: explorerTx(hash), rel: "noopener", target: "_blank", "aria-label": context ? `${text}, transaction: ${context}` : `${text}, transaction ${hash.slice(0, 8)}` }, text);
};

export const account = (address: string, label?: string | null): Child =>
  h("a", { class: "addr", href: explorerAccount(address), rel: "noopener", target: "_blank", title: address }, label ? `${label} ` : "", h("span", { class: "mono" }, shortHash(address)));

const contractLink = (id: string): Child => h("a", { class: "addr", href: explorerContract(id), rel: "noopener", target: "_blank", title: id }, h("span", { class: "mono" }, id));

const hash = (value: string | null, title: string): Child => (value ? h("span", { class: "mono hash", title: `${title}: ${value}` }, shortHash(value)) : h("span", { class: "muted" }, "not read"));

export const when = (t: number | null): Child => (t === null ? h("span", { class: "muted" }, "not read") : h("time", { class: "mono", datetime: new Date(t * 1000).toISOString() }, utc(t)));

/**
 * One spelling for the fictional requester of the demonstrations: two runs wrote its label two ways. The reference
 * instance's authority is shown exactly as it declared its name (its hash is on chain).
 */
export const requester = (label: string | null, role: Entry["role"]): string | null =>
  label === null ? null : role === "reference" ? label : label.replace(/^(.+), testnet fiction$/, "$1 (testnet fiction)");

const andList = (xs: (number | string)[]): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const guardiansText = (xs: number[]): string => (xs.length === 0 ? "none yet" : xs.length === 1 ? `guardian ${xs[0]}` : `guardians ${andList(xs)}`);
const Guardians = (xs: number[]): string => (xs.length === 1 ? `Guardian ${xs[0]}` : `Guardians ${andList(xs)}`);

export const STAMP_TEXT: Record<string, string> = {
  Open: "Open",
  Approved: "Approved",
  Delivered: "Delivered",
  Rejected: "Refused",
  Expired: "Expired",
  Late: "Late",
  Revealed: "Revealed",
  Published: "Published",
};

/** What a caught violation means, in plain words (model.ts VIOLATION_TEXT has the full explanation). */
export const VIOLATION_WORDS: Record<string, string> = {
  WrongPoint: "delivered a part for the wrong transfer",
  OutOfScope: "delivered outside the warrant",
  BadProof: "sent an invalid proof",
};
export const violationWords = (kind: string): string => VIOLATION_WORDS[kind] ?? kind;

/** An outcome in words, in the colour of what it says: green published and checked, amber late or a warning, red wrong, ink the rest. */
function stamp(text: string, tone: Tone, title?: string): HTMLElement {
  return h("span", { class: `tag tag-${tone}`, title: title ?? null }, text);
}

const stateTone = (state: string): Tone => (state === "Late" || state === "Revealed" ? "warn" : state === "Published" ? "ok" : "neutral");

/** Revealed is not the end of a trail: it says who has a delivery still to publish. */
function pending(w: WarrantView): string {
  const g = w.state === "Revealed" ? w.guardians.filter((x) => x.delivered && !x.published).map((x) => x.index) : [];
  return g.length === 0 ? "" : `, ${guardiansText(g)} ${g.length === 1 ? "has" : "have"} not published`;
}

/** Every fact of a warrant's outcome, in order: its state, late, the authority's false points, then each guardian the contract caught. */
export function outcomeParts(w: WarrantView): { text: string; tone: Tone; title?: string }[] {
  const out: { text: string; tone: Tone; title?: string }[] = [{ text: `${STAMP_TEXT[w.state] ?? w.state}${pending(w)}`, tone: stateTone(w.state) }];
  if (w.late && w.state !== "Late") out.push({ text: "Was late", tone: "warn" });
  if (w.authorityFaults.length) out.push({ text: `The authority caught: published ${w.authorityFaults.length === 1 ? "a false point" : `${w.authorityFaults.length} false points`}`, tone: "bad", title: w.authorityFaults.map((f) => f.text).join(". ") });
  const byGuardian = new Map<number, string[]>();
  for (const v of w.violations) byGuardian.set(v.guardian, [...(byGuardian.get(v.guardian) ?? []), v.kind]);
  for (const [g, kinds] of [...byGuardian].sort((a, b) => a[0] - b[0]))
    out.push({ text: `Guardian ${g} caught: ${kinds.map(violationWords).join("; ")}`, tone: "bad", title: kinds.map((k) => `${k}: ${VIOLATION_TEXT[k] ?? k}`).join(". ") });
  return out;
}

function stamps(w: WarrantView): Child[] {
  return outcomeParts(w).map((p, i) => [i ? " " : "", stamp(`${p.text}.`, p.tone, p.title)]);
}

const SOURCE_TEXT: Record<Source, string> = { archive: "archive only", live: "new, live", both: "archive and live agree" };

/**
 * The steps worth a mark: once the chain was read live, the ones only the
 * archive holds (past the RPC's window) and the ones newer than the archive.
 * Steps both hold, and every step of a page shown from the archive alone,
 * carry no mark: the case file's provenance line says it once.
 */
function marked(e: Entry): Map<string, Source> {
  if (!e.live) return new Map();
  return new Map([...e.sources].filter(([, s]) => s !== "both"));
}

function sourceTag(s: Source | undefined): Child {
  if (!s) return null;
  return h("span", { class: `src src-${s}`, title: s === "archive" ? "Read from the archive in the repository; older than what the RPC still serves, or the page is offline" : s === "live" ? "Read live from the testnet; newer than the archive" : "In the archive and on the live testnet, identical" }, SOURCE_TEXT[s]);
}

function custody(steps: Step[], sources: Map<string, Source>): HTMLElement {
  return h(
    "ol",
    { class: "custody" },
    steps.map((s) =>
      h(
        "li",
        { class: `step step-${s.tone}` },
        h("time", { class: "mono step-time", datetime: s.at }, s.at.replace("T", " ").replace(/Z$/, " UTC")),
        h("span", { class: "step-text" }, s.text, " ", h("span", { class: "step-links" }, tx(s.txHash, undefined, s.text), sourceTag(sources.get(s.key)))),
      ),
    ),
  );
}

// ---------------------------------------------------------------- sources bar

const dayTime = (iso: string): string => iso.replace("T", " ").replace(/\.\d+Z$|Z$/, " UTC");
export function renderSources(archive: Archive | null, live: LiveState): HTMLElement {
  const arch = archive
    ? h("p", null, h("strong", null, "Archive: "), `${archive.reference.record ? `the reference instance read from the testnet on ${dayTime(archive.reference.record.readAt.iso)} at ledger ${archive.reference.record.readAt.ledger}, and the demonstrations` : `read from the testnet on ${dayTime(archive.takenAt)} at ledger ${archive.ledger}`}, kept in the repository as `, h("span", { class: "mono" }, "site/data/archive.js"), ". The public RPC keeps events for about 7 days; the archive keeps them after that.")
    : h("p", null, h("strong", null, "Archive: "), "not found next to this page (site/data/archive.js). Only the live testnet can be shown.");
  let liveLine: HTMLElement;
  switch (live.state) {
    case "off":
      liveLine = h("p", null, h("strong", null, "Live: "), live.reason);
      break;
    case "reading":
      liveLine = h("p", { "aria-live": "polite" }, h("strong", null, "Live: "), `reading the testnet from your browser (${live.detail})...`);
      break;
    case "done":
      liveLine = h("p", { "aria-live": "polite" }, h("strong", null, "Live: "), `read from the testnet RPC by your browser at ledger ${live.ledger} (${live.at.replace("T", " ").replace(/\.\d+Z$|Z$/, " UTC")}). Each case file says whether the archive and the chain agree.`);
      break;
    case "failed":
      liveLine = h("p", { "aria-live": "polite" }, h("strong", null, "Live: "), `the testnet could not be read (${live.error}). Showing the archive only.`);
      break;
  }
  return h("div", { class: "sources-inner" }, arch, liveLine);
}

// ---------------------------------------------------------------- summary sentence

/**
 * What the page knows about the reference instance: shown; not deployed, which only a reference file read and naming no
 * contract says; or not loaded, when the archive or the file did not arrive.
 */
export type ReferenceState = "shown" | "not deployed" | "not loaded";

const REFERENCE_NOT_LOADED = "The reference instance could not be loaded: reload the page, or read reference/testnet.json in the repository.";

/** Every recorded transaction of the reference instance, held against the network's history archives: more than a browser can read. */
export const HISTORY_COMMAND = "npm run verify -- --reference --history";

/** The register in one line: the reference instance's warrants apart from the demonstrations', whose violations and delays are the rules at work. */
export function registerLine(entries: Entry[]): string {
  const of = (role: Entry["role"]) => entries.filter((e) => e.role === role).flatMap((e) => e.view.warrants);
  const [ref, demo] = [of("reference"), of("demo")];
  const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;
  const violations = (ws: WarrantView[]) => ws.reduce((a, w) => a + w.violations.length + w.authorityFaults.length, 0);
  const byAuthority = demo.reduce((a, w) => a + w.authorityFaults.length, 0);
  const late = (ws: WarrantView[]) => ws.filter((w) => w.late).length;
  if (ref.length + demo.length === 0) return "No warrant could be loaded yet.";
  const own = `${violations(ref) ? n(violations(ref), "violation") : "no violation"}, ${late(ref) || "none"} late`;
  return [
    `${n(ref.length + demo.length, "warrant")}.`,
    ref.length ? `The reference instance's ${ref.length}: ${own}.` : "",
    demo.length ? `The demonstrations' ${demo.length} exercise the rules: ${n(violations(demo), "violation")} caught, ${byAuthority ? `${byAuthority} of them by the authority, ` : ""}${n(late(demo), "warrant")} recorded late, ${demo.filter((w) => w.state === "Rejected").length} refused.` : "",
  ].filter(Boolean).join(" ");
}

/** The case files in one line. */
export function caseLine(entries: Entry[], reference: ReferenceState): string {
  const n = entries.filter((e) => e.role === "demo").length;
  const older = entries.filter((e) => e.role === "demo" && e.view.format === "older").length;
  const demos = `${n} demonstration${n === 1 ? "" : "s"}${older ? `, ${older} of them on an older build that the checks at the top do not read or count` : ""}`;
  return reference === "shown" ? `The reference instance, named in reference/testnet.json, is listed first, then ${demos}.` : `${reference === "not deployed" ? "The reference instance is not deployed yet: reference/testnet.json names no contract." : REFERENCE_NOT_LOADED} Listed: ${demos}.`;
}

// ---------------------------------------------------------------- the people

/**
 * Who holds the reference key: the guardians the chain has now whose name the reference file gives, each linked to the
 * note they signed and posted (reference/guardian-proofs.json). Nothing is said unless all three have one.
 */
export function renderPeople(entries: Entry[], archive: Archive | null): Child {
  const e = entries.find((x) => x.role === "reference");
  if (!e) return null;
  const labels = referenceLabels(e, archive);
  const people = e.view.guardians.map((g) => {
    const url = proofsFile.proofs.find((p) => p.text.includes(`contract: ${e.contract}\n`) && p.text.includes(`account: ${g.address}\n`))?.url;
    // The record keeps the address the notes were posted at, under the repository's earlier name.
    const note = url ? `${REPO_URL}${url.slice(url.indexOf("/issues/"))}` : null;
    const name = labels[g.address];
    return note && name ? h("a", { href: note, rel: "noopener", target: "_blank" }, name) : null;
  });
  if (people.length !== 3 || people.some((p) => p === null)) return null;
  return [h("strong", null, "Three people hold the reference key"), ": ", people[0], ", ", people[1], " and ", people[2], ". Each name opens a note signed with that guardian's key and posted from their own GitHub account.", secondKey(entries, e)];
}

/** The three people's second contract, said only when the chain gives it the accounts of the reference instance and its registry holds their key. */
function secondKey(entries: Entry[], ref: Entry): Child {
  const e = entries.find((x) => x.run?.people);
  if (!e || !sameAccounts(e.view.guardians, ref.view.guardians) || e.view.registryHoldsGroupKey !== true) return null;
  const ws = e.view.warrants;
  return [
    " They also hold the key of ",
    h("a", { href: `#case-${e.contract}` }, "a second contract"),
    ws.length && ws.every((w) => w.checked) ? ", with the same accounts: there each part is checked as it is posted." : ", with the same accounts.",
  ];
}

const sameAccounts = (a: { address: string }[], b: { address: string }[]): boolean => a.length === 3 && b.length === 3 && a.every((x) => b.some((y) => y.address === x.address));

// ---------------------------------------------------------------- order and numbering

/**
 * Every warrant on the page in the order in which they were opened, the oldest first. `no` is only that order: the page
 * names each warrant by its id on chain within its instance (warrant 1 of the reference instance), as the contract does.
 */
export function numbered(entries: Entry[]): { e: Entry; w: WarrantView; no: number }[] {
  const all = entries.flatMap((e, order) => e.view.warrants.map((w) => ({ e, order, w })));
  all.sort((a, b) => (a.w.openedAt ?? Infinity) - (b.w.openedAt ?? Infinity) || a.order - b.order || a.w.id - b.w.id);
  return all.map(({ e, w }, i) => ({ e, w, no: i + 1 }));
}

/**
 * The case files by importance: the reference instance, the second one of the same people, then the first run of runs.ts (the recorded full demo of
 * Dec 20), then the rest by date, the newest first.
 */
export function caseOrder(entries: Entry[], firstRun: string | null): Entry[] {
  const rank = (e: Entry) => (e.role === "reference" ? 0 : e.run?.people ? 1 : e.contract === firstRun ? 2 : 3);
  return entries
    .map((e, i) => ({ e, i }))
    .sort((a, b) => rank(a.e) - rank(b.e) || (b.e.run?.date ?? "").localeCompare(a.e.run?.date ?? "") || a.i - b.i)
    .map((x) => x.e);
}

// ---------------------------------------------------------------- seals

/**
 * The reference file's labels, by address. The file's label for guardian i shows only if the chain's guardian i has the
 * address and the X25519 key the file names, the two things npm run verify compares (verification of Dec 20, N12).
 */
export function referenceLabels(e: Entry, archive: Archive | null): Record<string, string> {
  const out: Record<string, string> = {};
  const gs = ((e.role === "reference" ? archive?.reference.file.guardians : e.run?.people) as { index: number; address?: string; x25519?: string; label?: string }[] | undefined) ?? [];
  for (const g of gs) {
    const key = namedKeyHex(g.x25519);
    if (g.label && g.address && key !== "" && e.view.guardians.some((x) => x.index === g.index && x.address === g.address && x.x25519 === key)) out[g.address] = g.label;
  }
  return out;
}

const nameOf = (e: Entry, index: number, labels: Record<string, string>): string => {
  const g = e.view.guardians.find((x) => x.index === index);
  return (g && labels[g.address]) || `Guardian ${index}`;
};

export interface Part {
  /** filled, partial (hatched), hollow, waiting (dashed), suspended (grey). */
  look: "filled" | "partial" | "hollow" | "waiting" | "suspended";
  lines: string[];
  /** The contract caught this guardian. */
  caught?: boolean;
}

/** A point on the seal's circle; 0 degrees is the top, clockwise. */
const xy = (deg: number, r: number): [number, number] => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [Number((150 + r * Math.cos(a)).toFixed(1)), Number((150 + r * Math.sin(a)).toFixed(1))];
};
const at = (deg: number, r: number): string => xy(deg, r).join(" ");

/** A circle in three parts, one per guardian seat, with a lock in the middle. */
export function drawSeal(id: string, desc: string, parts: Part[], small: boolean, extra = ""): Element {
  const R = 126;
  const hatch = `${id}-hatch`;
  return s(
    "svg",
    { class: `seal${small ? " seal-small" : ""}${extra ? ` ${extra}` : ""}`, viewBox: "0 0 300 300", role: "img", "aria-labelledby": `${id}-t` },
    s("title", { id: `${id}-t` }, desc),
    s("defs", null, s("pattern", { id: hatch, width: 9, height: 9, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, s("rect", { width: 9, height: 9, class: "hatch-bg" }), s("rect", { width: 4, height: 9, class: "hatch-line" }))),
    s("circle", { class: "seal-ring", cx: 150, cy: 150, r: 140 }),
    parts.map((p, i) => {
      const a0 = i * 120;
      const [lx, ly] = xy(a0 + 60, R * 0.58);
      const [bx, by] = xy(a0 + 60, R * 0.92);
      return s(
        "g",
        { class: `seal-part is-${p.look}${p.look === "filled" && i === 1 ? " is-second" : ""}`, style: `--i: ${i}` },
        s("path", { d: `M150 150 L${at(a0, R)} A${R} ${R} 0 0 1 ${at(a0 + 120, R)} Z`, fill: p.look === "partial" ? `url(#${hatch})` : null }),
        small
          ? null
          : s(
              "text",
              { x: lx, y: ly - (p.lines.length - 1) * 7, "text-anchor": "middle" },
              p.lines.map((line, j) => s("tspan", { class: j === 0 ? "seal-name" : "seal-why", x: lx, dy: j === 0 ? 0 : 14 }, line)),
            ),
        p.caught
          ? s(
              "g",
              { class: "seal-caught" },
              s("circle", { cx: bx, cy: by, r: small ? 22 : 12 }),
              s("path", { d: small ? `M${bx - 9} ${by - 9} L${bx + 9} ${by + 9} M${bx + 9} ${by - 9} L${bx - 9} ${by + 9}` : `M${bx - 5} ${by - 5} L${bx + 5} ${by + 5} M${bx + 5} ${by - 5} L${bx - 5} ${by + 5}` }),
            )
          : null,
      );
    }),
    [0, 120, 240].map((deg) => {
      const [x2, y2] = xy(deg, R + 2);
      return s("line", { class: "seal-crack", x1: 150, y1: 150, x2, y2 });
    }),
    s("circle", { class: "seal-hub", cx: 150, cy: 150, r: 28 }),
    s("circle", { class: "seal-key", cx: 150, cy: 144, r: 6.5 }),
    s("path", { class: "seal-key", d: "M147 147 h6 l2 14 h-10 z" }),
  );
}

/** The key ceremony epoch the instance is in now: the newest one on record. */
function currentEpoch(e: Entry) {
  const dkg = (e.live?.snapshot ?? e.archived?.snapshot)?.dkg ?? [];
  return dkg.reduce<(typeof dkg)[number] | null>((a, d) => (a && a.epoch >= d.epoch ? a : d), null);
}

/** The ceremony is collecting rounds and no key of that epoch exists yet. */
function keyBeingMade(e: Entry): boolean {
  const cur = currentEpoch(e);
  return cur !== null && cur.phase === "Collecting" && (e.view.keyEpoch === null || cur.epoch > e.view.keyEpoch);
}

/**
 * The key seal of an instance: a part is filled only when the chain says its guardian confirmed the group key and is
 * not suspended; otherwise it says why not.
 */
export function keySeal(e: Entry, labels: Record<string, string>, small = false): Element {
  const v = e.view;
  const cur = currentEpoch(e);
  const parts: Part[] = [1, 2, 3].map((index) => {
    const g = v.guardians.find((x) => x.index === index);
    const name = nameOf(e, index, labels);
    if (g?.suspended) return { look: "suspended", lines: [name, "suspended"] };
    if (v.keyEpoch !== null && v.confirmedBy.includes(index)) return { look: "filled", lines: g?.popBlamed ? [name, "proof of possession", "blamed"] : [name, "key confirmed"] };
    if (g?.popBlamed) return { look: "hollow", lines: [name, "proof of possession", "blamed"] };
    if (cur?.disqualified.includes(index)) return { look: "hollow", lines: [name, "disqualified"] };
    if (keyBeingMade(e)) return { look: "waiting", lines: [name, "key being made"] };
    return { look: "hollow", lines: [name, "not confirmed"] };
  });
  const desc = `Key of the reference instance, held in three parts: ${parts.map((p, i) => `${p.lines[0] !== `Guardian ${i + 1}` ? `Guardian ${i + 1}, ` : ""}${p.lines.join(", ")}`).join("; ")}.`;
  return drawSeal(`key-${small ? "s" : "l"}-${e.contract.slice(0, 8)}`, desc, parts, small);
}

/** One guardian on a warrant, as a part of the seal. */
function warrantPart(w: WarrantView, g: WarrantView["guardians"][number], name: string): Part {
  const caught = g.violations.length > 0;
  const tail = caught ? ["caught by the contract"] : [];
  if (g.vote === "approved" && g.delivered) return { look: "filled", lines: [name, "delivered its part", ...tail], caught };
  if (g.vote === "approved" && g.partial) return { look: "partial", lines: [name, "gave only some", "of its parts", ...tail], caught };
  if (g.vote === "approved") return { look: "partial", lines: [name, "approved, did not", "deliver", ...tail], caught };
  if (g.vote === "rejected") return { look: "hollow", lines: [name, "refused", ...tail], caught };
  return { look: "waiting", lines: [name, w.state === "Open" ? "has not voted" : "did not take part", ...tail], caught };
}

/** The warrant in one or two plain sentences: who opened it (only when two deliveries happened), who refused, who stayed out, who was caught. */
function warrantCaption(w: WarrantView): string {
  const pick = (f: (g: WarrantView["guardians"][number]) => boolean) => w.guardians.filter(f).map((g) => g.index);
  const delivered = pick((g) => g.vote === "approved" && g.delivered);
  const approved = pick((g) => g.vote === "approved");
  const onlyApproved = pick((g) => g.vote === "approved" && !g.delivered && !g.partial);
  const partly = pick((g) => g.partial === true);
  const refused = pick((g) => g.vote === "rejected");
  const none = pick((g) => g.vote === null);
  const out: string[] = [];
  if (w.openable) {
    out.push(`opened by ${guardiansText(delivered)}.`);
    if (onlyApproved.length) out.push(`${Guardians(onlyApproved)} approved but did not deliver.`);
    if (refused.length) out.push(`${Guardians(refused)} refused.`);
  } else if (w.state === "Rejected") {
    out.push(`refused by ${guardiansText(refused)}, so nothing can be opened.`);
    if (approved.length) out.push(`${Guardians(approved)} approved.`);
  } else {
    out.push(approved.length ? `approved by ${guardiansText(approved)}${delivered.length ? `, delivered by ${guardiansText(delivered)}` : partly.length ? "" : ", with no part delivered"}${partly.length ? `; ${guardiansText(partly)} gave only some of the parts, which with another guardian's may open a transfer.` : "; not opened."}` : "no guardian has approved it; not opened.");
    if (refused.length) out.push(`${Guardians(refused)} refused.`);
  }
  if (none.length) out.push(`${Guardians(none)} ${w.state === "Open" ? `${none.length === 1 ? "has" : "have"} not voted yet` : "did not take part"}.`);
  for (const g of w.guardians) if (g.violations.length) out.push(`The contract caught guardian ${g.index}: ${g.violations.map(violationWords).join("; ")}.`);
  return out.join(" ");
}

export function warrantSeal(e: Entry, w: WarrantView, labels: Record<string, string>): Element {
  const parts = [1, 2, 3].map((i) => warrantPart(w, w.guardians.find((g) => g.index === i) ?? { index: i, vote: null, delivered: false, published: false, violations: [] }, nameOf(e, i, labels)));
  const desc = `Warrant ${w.id}, one part per guardian: ${parts.map((p) => p.lines.join(", ")).join("; ")}.`;
  return drawSeal(`warrant-${e.contract.slice(0, 8)}-${w.id}`, desc, parts, false);
}

/** The reference instance's key in one plain line. */
function keyLine(e: Entry): string {
  const v = e.view;
  const cur = currentEpoch(e);
  if (keyBeingMade(e) && cur) {
    const [n, what] = cur.confirmed.length ? [cur.confirmed.length, "confirmed the key"] : cur.shared.length ? [cur.shared.length, "sent their sealed shares"] : [cur.posted.length, "posted their part"];
    return `On the reference instance the key ceremony is under way: ${n} of 3 guardians have ${what}.`;
  }
  if (v.keyEpoch !== null) {
    const made = [...v.ceremony].reverse().find((x) => x.event === "key_set" || x.event === "key_pending") ?? [...v.ceremony].reverse().find((x) => x.event === "dkg_confirmed");
    return `On the reference instance the group key was made${made ? ` on ${made.at.slice(0, 10)}` : ""}${v.confirmedBy.length ? `, confirmed by ${guardiansText(v.confirmedBy)}` : ""}.`;
  }
  return "The reference instance has no group key yet.";
}

// ---------------------------------------------------------------- the hero: the newest warrant

/** The title over the seal: whose latest warrant it is, and when it was opened. */
export function heroTitle(entries: Entry[]): string {
  const list = numbered(entries);
  const pick = list.filter((x) => x.e.role === "reference").pop() ?? list.pop();
  if (!pick) return "The latest warrant";
  return `${pick.e.role === "reference" ? "The reference instance's latest warrant" : "A demonstration's warrant"}${pick.w.openedAt !== null ? `, opened ${utc(pick.w.openedAt).slice(0, 10)}` : ""}`;
}

/**
 * The top of the page: the newest warrant of the reference instance, or, while it has none, the newest warrant on the
 * page, said plainly to be a demonstration. Under it, the reference instance's key in one line.
 */
export function renderHero(entries: Entry[], archive: Archive | null, reference: ReferenceState): HTMLElement {
  const ref = entries.find((e) => e.role === "reference") ?? null;
  const list = numbered(entries);
  const newest = (xs: typeof list) => xs[xs.length - 1] ?? null;
  const pickRef = newest(list.filter((x) => x.e.role === "reference"));
  const pick = pickRef ?? newest(list);
  const rule = h("p", { class: "seal-rule" }, "Two of the three must deliver their parts to open one named transfer, and the chain records every step.");
  const checked = entries.find((x) => x.role === "demo" && x.run?.refused && x.view.warrants.some((w) => w.checked && w.openable));
  const checkedLine = checked
    ? h("p", { class: "seal-key-line" }, "On a checked warrant, the contract refuses a wrong part as a guardian posts it, without seeing which transfer it opens. The refused part stays readable in the guardian's failed transaction. ", h("a", { href: `#refused-${checked.contract}` }, "See the refusals"))
    : null;
  const refLine = ref
    ? h("p", { class: "seal-key-line" }, keyLine(ref), " ", h("a", { href: `#case-${ref.contract}` }, "Open the reference case file"))
    : reference === "not deployed"
      ? h("p", { class: "seal-key-line" }, "The reference instance is not deployed yet: ", h("span", { class: "mono" }, "reference/testnet.json"), " names no contract.")
      : h("p", { class: "seal-key-line" }, REFERENCE_NOT_LOADED);
  if (!pick) {
    return h("div", { class: "reference-inner" }, h("p", { class: "seal-caption" }, archive || entries.length ? "No warrant has been opened yet." : "No warrant could be loaded yet."), rule, refLine);
  }
  const { e, w } = pick;
  return h(
    "div",
    { class: "reference-inner" },
    warrantSeal(e, w, referenceLabels(e, archive)),
    h("p", { class: "seal-caption" }, h("a", { href: `#w-${e.contract}-${w.id}` }, `Warrant ${w.id} of ${e.role === "reference" ? "the reference instance" : (e.run?.name ?? "a demonstration")}`), `: ${warrantCaption(w)}`),
    e.role === "demo"
      ? h("p", { class: "seal-note" }, `This is a demonstration warrant on a test instance (${e.run?.name ?? "demonstration"}${e.run?.people ? "" : ", three guardian accounts on one computer"}). ${ref ? "The reference instance has no warrant yet." : reference === "not deployed" ? "The reference instance is not deployed yet." : "The reference instance could not be loaded."}`)
      : null,
    rule,
    checkedLine,
    refLine,
  );
}

// ---------------------------------------------------------------- register

const VOTE_TEXT = { approved: "approved", rejected: "refused" } as const;

/** One guardian on one warrant, in words: its vote, what it delivered and published, what it was caught at. */
function guardianWords(g: WarrantView["guardians"][number]): string {
  const did = [g.vote ? VOTE_TEXT[g.vote] : "no vote", g.delivered ? "delivered" : g.partial ? "delivered only some parts" : "", g.published ? "published" : ""].filter(Boolean);
  return `Guardian ${g.index}: ${did.join(", ")}${g.violations.length ? `; caught: ${g.violations.map(violationWords).join("; ")}` : ""}`;
}

/** The three votes as dots: filled approved, empty no vote, struck through refused (a legitimate vote, not an error). */
function dots(w: WarrantView): Child {
  return h(
    "span",
    { class: "dots", "aria-hidden": "true" },
    w.guardians.map((g) => h("span", { class: `dot dot-${g.vote ?? "none"}${g.violations.length ? " dot-caught" : ""}`, title: guardianWords(g) })),
  );
}

function voteCount(w: WarrantView): string {
  if (w.state === "Rejected") return "refused";
  const yes = w.guardians.filter((g) => g.vote === "approved").length;
  const no = w.guardians.filter((g) => g.vote === "rejected").length;
  return `${yes} of 3 approved${no ? `, ${no} refused` : ""}`;
}

/**
 * The register: one line per warrant on the page, the newest on top in the order in which they were opened, each
 * shown by its id on chain within its instance.
 */
export function renderDocket(entries: Entry[], archive: Archive | null): HTMLElement {
  const list = numbered(entries);
  if (list.length === 0) return h("p", { class: "muted register-empty" }, archive || entries.length ? "No warrant has been opened on any listed instance yet." : "No warrant could be loaded: the archive did not arrive and the testnet was not read.");
  const allDemo = list.every((x) => x.e.role === "demo");
  const rows = list
    .map(({ e, w }) =>
      h(
        "li",
        { class: `docket-row state-${w.state.toLowerCase()}` },
        h("span", { class: "reg-no", title: `warrant ${w.id} of its instance` }, `${w.id}`),
        h(
          "div",
          { class: "reg-case" },
          h("a", { href: `#w-${e.contract}-${w.id}` }, e.run?.name ?? "Reference", " ", h("span", { class: "nowrap" }, `warrant ${w.id}`)),
          e.role === "demo" && !allDemo ? h("span", { class: "demo-chip" }, "demo") : null,
          h("span", { class: "reg-who" }, "Requested by ", requester(w.authorityLabel, e.role) ?? (w.authority ? h("span", { class: "mono" }, shortHash(w.authority)) : "not read")),
        ),
        h("div", { class: "reg-votes" }, dots(w), h("span", { class: "reg-count" }, voteCount(w)), h("span", { class: "visually-hidden" }, `. ${w.guardians.map(guardianWords).join(". ")}.`)),
        w.openedAt !== null ? h("time", { class: "reg-date", datetime: new Date(w.openedAt * 1000).toISOString() }, `${utc(w.openedAt).slice(0, 16)} UTC`) : h("span", { class: "reg-date muted" }, "not read"),
        h("p", { class: "reg-outcome" }, stamps(w)),
      ),
    )
    .reverse();
  return h(
    "div",
    { class: "register-box" },
    allDemo ? h("p", { class: "register-note" }, `All warrants below are demonstrations${entries.some((x) => x.run?.people) ? "" : ": three guardian accounts on one computer"}.`) : null,
    h("div", { class: "register-head", "aria-hidden": "true" }, h("span", null, "Warrant"), h("span", null, "Case"), h("span", null, "Votes"), h("span", null, "Opened"), h("span", null, "Outcome")),
    h("ol", { class: "register", "aria-label": "Every warrant on this page, the newest first; each numbered by its id on its own instance" }, rows),
  );
}

// ---------------------------------------------------------------- case index

export function renderCaseIndex(ordered: Entry[]): HTMLElement {
  return h(
    "ol",
    { class: "case-index" },
    ordered.map((e, i) =>
      h(
        "li",
        null,
        h("a", { href: `#case-${e.contract}` }, h("span", { class: "ci-no" }, `${i + 1}`), " ", e.run?.title ?? "The reference instance"),
        h("span", { class: "ci-meta" }, `${e.role === "reference" ? "Reference instance" : `Demonstration, ${e.run?.date ?? ""}`}; ${e.view.warrants.length ? `${e.view.warrants.length} warrant${e.view.warrants.length === 1 ? "" : "s"}` : "no warrant"}`),
      ),
    ),
  );
}

// ---------------------------------------------------------------- case file

function field(label: string, ...value: Child[]): Child[] {
  return [h("dt", null, label), h("dd", null, ...value)];
}

function modeText(v: InstanceView): Child {
  if (v.mode === "Bound")
    return [
      "Bound: the registry of the OpenZeppelin #983 fix binds auditor id ",
      String(v.auditorId ?? "?"),
      " to this contract, which sets the key only with a proof of possession. ",
      v.boundToThis === true ? h("span", { class: "yes" }, "Read on chain: the registry binds the id to this contract.") : v.boundToThis === false ? h("span", { class: "no" }, "Read on chain: the registry binds the id to another address.") : null,
    ];
  if (v.mode === "V080") return ["V080: the contract is a manager of OpenZeppelin's unmodified v0.8.0 auditor registry and writes the key itself (auditor id ", String(v.auditorId ?? "?"), ")."];
  return h("span", { class: "muted" }, "not read");
}

/** An older pinned build is not an error: one short amber line, the full caveat on demand. */
function buildCaveat(caveat: string): Child {
  const current = /superseded \(by ([\w.-]+)\)/.exec(caveat)?.[1];
  return h("details", { class: "caveat" }, h("summary", null, h("span", { class: "o-warn" }, current ? `Older build, superseded by ${current}` : "Not a current build")), h("p", null, caveat));
}

/** One line of the verifier: its verdict, what it checked and the transaction it is about. `shown`: "wait" for a ceremony still under way. */
export function checkRow(l: CheckLine, shown: CheckLine["verdict"] | "wait", after: Child): HTMLElement {
  const word = { ok: "ok", warn: "warning", fail: "failed", wait: "waiting", unchecked: "not checked", info: "note" }[shown];
  return h("li", { class: `check check-${shown}` }, h("span", { class: "verdict" }, word), " ", l.text, " ", l.tx && /^[0-9a-f]{64}$/.test(l.tx) ? tx(l.tx, undefined, l.text) : null, after ? [" ", after] : null);
}

/** The recheck line: what the browser checked. A ceremony still collecting its rounds is waiting, not failing. */
function recheckBlock(e: Entry, r: Recheck): HTMLElement {
  const fails = r.lines.filter((l) => l.verdict === "fail");
  const waiting = fails.length > 0 && fails.every((l) => /^no group key yet/.test(l.text));
  const byDesign = r.lines.filter(notAsked).length;
  const unread = r.unchecked - byDesign;
  const counts = `${r.ok} ok, ${r.warn} warning(s) (misbehaviour or lateness the contract recorded${refusedNote(r.lines)}, a superseded build, or someone who can replace the registry's key)${waiting ? "" : `, ${r.fail} failed`}${unread ? `, ${unread} not checked (data the page could not read: each line says why)` : ""}, in ${r.ms} ms.${byDesign ? ` ${byDesign} ${byDesign === 1 ? "check" : "checks"} this page does not make: parts refused after this record; npm run verify asks Horizon for them.` : ""}`;
  const head = waiting
    ? [stamp("Waiting for the key ceremony", "warn"), ` The ceremony is still collecting its rounds, so there is no group key to check yet. In your browser, the other checks of npm run verify: ${counts}`]
    : r.fail
      ? [stamp("Check failed", "bad"), ` Failed: ${fails.map((l) => l.text).join("; ")}. In your browser, the checks of npm run verify: ${counts}`]
      : [stamp(unread ? "Not fully checked" : "Rechecked here", unread ? "warn" : "ok"), ` In your browser, the checks of npm run verify: ${counts}`];
  return h(
    "details",
    { class: "recheck" },
    h("summary", null, head, e.recheckTransfersFromArchive ? " Some transfers' points come from the archive: the RPC no longer has those transfers." : ""),
    h(
      "ul",
      { class: "check-lines" },
      r.lines.map((l) => checkRow(l, waiting && l.verdict === "fail" ? "wait" : l.verdict, null)),
    ),
  );
}

function provenance(e: Entry): HTMLElement {
  const v = e.view;
  const lines: Child[] = [];
  if (e.live && e.archived && e.comparison) {
    const c = e.comparison;
    if (c.agreement === "differs") {
      lines.push(h("p", { class: "agree agree-bad" }, stamp("Differs", "bad"), ` The live chain contradicts the archive on ${c.differences.length} point(s):`), h("ul", { class: "diffs" }, c.differences.map((d) => h("li", null, d))));
    } else {
      const facts = c.factsCompared ? `${c.factsMatched} of ${c.factsCompared} permanent facts` : "no state (the instance entry cannot be read now)";
      lines.push(
        h(
          "p",
          { class: "agree agree-ok" },
          stamp("Archive = chain", "ok"),
          ` ${facts}${c.events.matched || !c.events.archiveOnly ? ` and ${c.events.matched} event(s)` : ""} read the same live as in the archive`,
          c.events.archiveOnly ? `; ${c.events.archiveOnly} event(s) are older than the RPC's 7 days and come from the repository's archive` : "",
          c.events.newSinceArchive ? `; ${c.events.newSinceArchive} event(s) are newer than the archive` : "",
          ".",
          c.events.archiveOnly && e.role === "reference" ? [" From a clone, ", h("span", { class: "mono" }, HISTORY_COMMAND), " looks for the recorded transactions in the network's history archives."] : "",
        ),
      );
    }
    if (c.changed.length) lines.push(h("p", { class: "muted" }, "Changed since the archive: ", c.changed.join("; "), "."));
  } else if (e.live && !e.archived) {
    lines.push(h("p", null, "Read live only: the archive does not hold this instance yet."));
  } else if (e.archived) {
    lines.push(h("p", null, `From the archive (state read at ledger ${e.archived.readAt.ledger}, ${e.archived.readAt.iso.replace("T", " ").replace(/\.\d+Z$|Z$/, " UTC")}).`, e.liveError ? ` Live read failed: ${e.liveError}.` : ""));
  }
  if (v.stateFrom) lines.push(h("p", { class: "muted" }, `The instance's entries are no longer live on the ledger; its state is the one read on ${v.stateFrom.slice(0, 10)}. The trail of events and the links stay.`));

  let check: Child;
  if (e.recheckRunning) check = h("p", { "aria-live": "polite" }, "Rechecking the proofs in your browser...");
  else if (e.recheck) check = recheckBlock(e, e.recheck);
  else if (v.format === "older")
    check = h("p", { class: "muted" }, "The checks of npm run verify read the current contract format, and this build predates it: the page shows its trail and the fields it can read. The run is in docs/EVIDENCE.md.");
  else check = null;
  return h("div", { class: "provenance" }, lines, check);
}

/** `labels`: by address, from the reference file; a label goes only on the address the file names for it. `refused`: the accounts whose refused parts the case file lists. */
function guardianCopies(v: InstanceView, labels: Record<string, string>, refused: ReadonlySet<string>): HTMLElement {
  return h(
    "ol",
    { class: "seats", "aria-label": "Guardians" },
    v.guardians.map((g) =>
      h(
        "li",
        { class: `seat${g.suspended ? " is-suspended" : ""}` },
        h("span", { class: "seat-no", "aria-hidden": "true" }, String(g.index)),
        h(
          "div",
          { class: "seat-body" },
          h("span", { class: "seat-name" }, `Guardian ${g.index}`, labels[g.address] || g.label ? h("span", { class: "seat-label" }, ` ${labels[g.address] ?? g.label}`) : null),
          account(g.address),
          g.suspended ? stamp(`Suspended in warrant ${g.suspendedIn ?? "?"}`, "bad") : null,
          g.popBlamed ? stamp("Blamed in the proof of possession", "warn") : null,
          !g.suspended && !g.popBlamed ? h("span", { class: "seat-state" }, refused.has(g.address) ? "not suspended: a refused part is not a violation" : "in good standing") : null,
        ),
      ),
    ),
  );
}

/** The legal basis: its commitment on chain, and its text only once public, checked against that commitment. */
function legalBasis(w: WarrantView): Child[] {
  const commitment = hash(w.legalBasisHash, w.legalState === "legacy" ? "SHA-256 of the legal basis (an older run)" : "Salted commitment to the legal basis");
  const quote = w.legalText !== null ? h("span", { class: "legal-text" }, ` "${w.legalText}"`) : null;
  switch (w.legalState) {
    case "sealed":
      return [commitment, h("span", { class: "muted" }, " (sealed: the text is encrypted to each guardian until the notice date; only this salted commitment is public)")];
    case "published":
      return [commitment, quote, h("span", { class: "muted" }, " (published at the notice date; with its salt it opens the commitment made at opening)")];
    case "mismatch":
      return [commitment, quote, h("span", { class: "o-bad" }, " (this published text does NOT open the commitment on chain)")];
    case "early":
      return [commitment, quote, h("span", { class: "o-warn" }, " (public before the notice date: it tips off the target)")];
    case "legacy":
      return [commitment, quote, h("span", { class: "muted" }, " (an older run kept the text in the clear; it matches the SHA-256 on chain)")];
    case "unpublished":
      return [commitment, h("span", { class: "o-warn" }, " (the warrant was approved and the notice date passed, but the authority has not published the text)")];
    case "unapproved":
      return [commitment, h("span", { class: "muted" }, " (the warrant was not approved: its text stays sealed; only this salted commitment is public)")];
    default:
      return [commitment, h("span", { class: "muted" }, " (only its hash is on chain; the text stays off chain)")];
  }
}

function warrantSection(e: Entry, w: WarrantView): HTMLElement {
  const notice: Child[] = [when(w.noticeAt)];
  if (w.originalNoticeAt !== null && w.noticeAt !== null && w.originalNoticeAt !== w.noticeAt) notice.push(h("span", { class: "muted" }, ` (first set to ${utc(w.originalNoticeAt)})`));
  const outcome: Child[] = [];
  if (w.state === "Rejected") outcome.push(h("li", null, "Two guardians refused it: nothing was delivered, nothing can be opened."));
  if (w.openable) outcome.push(h("li", null, `Two guardians delivered their encrypted parts${w.checked ? ", and the contract verified each part as it was posted" : ""}: enough for the authority to open the named transfer${(w.scopeItems ?? 1) > 1 ? "s" : ""}. The opening itself happens off chain; the chain records the deliveries.`));
  else if (w.state !== "Rejected") outcome.push(h("li", null, w.guardians.filter((g) => g.delivered || g.partial).length >= 2 ? "Fewer than two complete deliveries, but the parts already given may be enough to open a transfer." : "Fewer than two deliveries: the transfer cannot be opened."));
  for (const x of w.extensions) outcome.push(h("li", null, `Notice date moved from ${utc(x.from)} to ${utc(x.to)} under a new order, approved by guardians ${x.approvers.join(" and ")}. `, tx(x.txHash, undefined, "notice date moved")));
  if (w.late) outcome.push(h("li", { class: "o-warn" }, `Late${w.late.flaggedAt !== null ? `, recorded on ${utc(w.late.flaggedAt)}` : ""}: the scope was not revealed by the notice date plus its grace. `, tx(w.late.txHash, undefined, "late recorded")));
  if (w.revealedAt !== null) outcome.push(h("li", null, `Scope revealed on ${utc(w.revealedAt)}${w.scopeItems !== null ? `: ${w.scopeItems} transfer(s)` : ""}, checked by the contract against the hash committed at opening.`));
  for (const f of w.authorityFaults) outcome.push(h("li", { class: "o-bad" }, `${f.text}. `, tx(f.txHash, undefined, "the authority's false point recorded")));
  for (const v of w.violations)
    outcome.push(h("li", { class: "o-bad" }, `Guardian ${v.guardian} caught (${v.kind}), item ${v.slot}: ${v.explanation}. The guardian was suspended. `, tx(v.txHash, undefined, `guardian ${v.guardian} caught, ${v.kind}`)));
  for (const c of w.checks) outcome.push(h("li", { class: c.valid ? "" : "o-bad" }, `Anyone may ask the contract to check a published delivery proof: guardian ${c.guardian}'s item ${c.slot} was ${c.valid ? "valid" : "invalid (BadProof)"}. `, tx(c.txHash, undefined, `proof of guardian ${c.guardian} checked`)));

  return h(
    "section",
    { class: `warrant tone-${w.tone}`, id: `w-${e.contract}-${w.id}`, "aria-labelledby": `wh-${e.contract}-${w.id}` },
    h("header", { class: "warrant-head" }, h("h4", { id: `wh-${e.contract}-${w.id}` }, `Warrant ${w.id}`), h("div", { class: "stamps" }, stamps(w))),
    h(
      "dl",
      { class: "fields" },
      field("Requested by", w.authority ? account(w.authority, requester(w.authorityLabel, e.role)) : h("span", { class: "muted" }, "not read")),
      field("Legal basis", ...legalBasis(w)),
      field(
        "Scope",
        hash(w.scopeHash, "Scope hash committed at opening"),
        h("span", { class: "muted" }, w.revealedAt !== null ? ` (hash committed at opening; the scope was revealed on ${utc(w.revealedAt)})` : " (hash committed at opening; the transfers stay sealed until the notice date)"),
      ),
      w.checked ? field("Delivery check", "When a guardian posts a part, the contract verifies it against a point the authority published at opening, and refuses a wrong one. A refused part stays readable in the guardian's failed transaction. Until the notice date the chain shows neither which transfer it opens nor how many there are.") : null,
      field("Opened", when(w.openedAt)),
      field("Votes and deliveries close", when(w.expiresAt)),
      field("Notice date", ...notice),
      w.lateAfter !== null ? field("Late after", when(w.lateAfter)) : null,
    ),
    h(
      "table",
      { class: "votes" },
      h("caption", { class: "visually-hidden" }, `What each guardian did on warrant ${w.id}`),
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "Guardian"), h("th", { scope: "col" }, "Vote"), h("th", { scope: "col" }, "Delivered"), h("th", { scope: "col" }, "Published"), h("th", { scope: "col" }, "Violation"))),
      h(
        "tbody",
        null,
        w.guardians.map((g) =>
          h(
            "tr",
            null,
            h("th", { scope: "row" }, `Guardian ${g.index}`),
            h("td", null, g.vote ? VOTE_TEXT[g.vote] : "no vote"),
            h("td", null, g.delivered ? "yes" : g.partial ? "some parts" : "no"),
            h("td", null, g.published ? "yes" : "no"),
            h("td", { class: g.violations.length ? "no" : "", title: g.violations.length ? g.violations.map((k) => VIOLATION_TEXT[k] ?? k).join(". ") : null }, g.violations.length ? g.violations.join(", ") : "none"),
          ),
        ),
      ),
    ),
    h("ul", { class: "votes-lines", "aria-hidden": "true" }, w.guardians.map((g) => h("li", { class: g.violations.length ? "o-bad" : null }, guardianWords(g)))),
    h("ul", { class: "outcome-list" }, outcome),
    h("details", { class: "custody-box", open: w.violations.length + w.authorityFaults.length > 0 }, h("summary", null, `Chain of custody: ${w.steps.length} step(s), each with its transaction`), custody(w.steps, marked(e))),
  );
}

/** Who can write the registry's key, in the words of verify, when the live read says nobody but the contract. It is not in the archive, so without that read nothing is said. */
function registryClosed(e: Entry): HTMLElement | null {
  const l = e.report?.live ? e.report.groups.flatMap((g) => g.items).find(keyClosed) : undefined;
  return l ? h("p", { class: "registry-closed" }, stamp("Registry, read live", "ok"), ` ${l.text[0]!.toUpperCase()}${l.text.slice(1)}.`) : null;
}

/** Who guards an instance named by its own file: compared with the reference instance, address by address. The notes on GitHub are about the other contract. */
const peopleBanner = (guardians: { address: string }[], archive: Archive | null): string =>
  sameAccounts(guardians, archive?.reference.record?.snapshot?.guardians ?? [])
    ? "Its guardians are the same three accounts as on the reference instance. The notes they posted on GitHub name that contract, not this one."
    : "Its guardians are the accounts named in reference/three-people.json. They are not the three of the reference instance.";

/** The case files whose other refusals the reader has opened: a case file is drawn again when its live read arrives, and must not close them. */
const refusalsOpen = new Set<string>();

/** One wrong part, told whole: what was sent, the answer, the transaction. The run's other refusals, and how the checks count them, are closed under it. */
function refusals(e: Entry, refused: NonNullable<Run["refused"]>, lead: NonNullable<Run["refusedCase"]>): HTMLElement {
  const { contract } = e;
  // The checks list the refused calls that carried a part (packages/tools/src/checked-checks.ts), as the archive found them.
  const s = e.archived?.snapshot;
  const parts = s?.refused?.read?.parts.filter((p) => refused.some((r) => r.hash === p.tx)) ?? [];
  const held = parts.filter((p) => refused.some((r) => r.hash === p.tx && r.error === "AlreadyDelivered")).length;
  const wrong = (r: { error: string }) => r.error === "BadProof";
  const told = refused.find((r) => r.hash === lead.hash)!;
  const others = refused.filter((r) => r !== told);
  const listed = [...others.filter(wrong), ...others.filter((r) => !wrong(r))];
  const row = (term: string, ...what: Child[]) => h("div", null, h("dt", null, term), h("dd", null, ...what));
  return h(
    "section",
    { class: "refusals", id: `refused-${contract}`, "aria-labelledby": `rh-${contract}` },
    h("h4", { id: `rh-${contract}` }, "A guardian sends a wrong part, and the contract refuses it"),
    h(
      "dl",
      { class: "refusal" },
      row("Sent", lead.sent),
      row("Answer", h("strong", { class: "mono" }, told.error), `: ${lead.answer}`),
      row("On the testnet", "a failed transaction, ", tx(told.hash, undefined, `refused with ${told.error}`)),
    ),
    h("p", { class: "refusal-after" }, "The contract recorded nothing and suspended nobody. A minute later it accepted the same guardian's right part for that slot, ", tx(lead.later, undefined, "the right part, accepted"), "."),
    // In a div: a link to this section opens the closed parts right under its target (main.ts, reveal), and this one stays closed.
    h(
      "div",
      null,
      h(
        "details",
        { class: "refusals-rest", open: refusalsOpen.has(contract), ontoggle: (ev: Event) => void ((ev.currentTarget as HTMLDetailsElement).open ? refusalsOpen.add(contract) : refusalsOpen.delete(contract)) },
        h("summary", null, `The other ${others.length} calls the contract refused in this run, ${others.filter(wrong).length} of them a wrong part`),
        h("p", null, "Sent on purpose in this run, each a failed transaction on the testnet. The contract keeps nothing of a refused call and suspends nobody for it. The bytes stay public in the guardian's failed transaction, and the authority can decrypt them. One guardian's part alone opens nothing; the parts of two guardians for the same transfer open it, refused or not."),
        h("p", null, parts.length ? `${parts.length} of the ${refused.length} refused calls carried a part, and the checks in this case file list those again, from the archive: ${parts.length - held} as warnings and ${held} as a note, because the contract already held that part. ` : null, "It is what this run sent, not everything a guardian could leak. The same kinds of call, sent again to another instance, are among the ", h("a", { href: "#attacks" }, "attacks listed above"), "."),
        h("ul", { class: "recorded" }, listed.map((r) => h("li", null, r.what, " ", h("span", { class: "mono" }, r.error), " ", tx(r.hash, undefined, `refused with ${r.error}`)))),
      ),
    ),
  );
}

export function renderCase(e: Entry, archive: Archive | null, no: number | null = null): HTMLElement {
  const v = e.view;
  const run = e.run;
  const guardianLabels = referenceLabels(e, archive);
  const liveUntil = v.liveUntilLedger !== null ? `ledger ${v.liveUntilLedger} (around ${new Date((v.readAt.ledgerTime + (v.liveUntilLedger - v.readAt.ledger) * 5) * 1000).toISOString().slice(0, 10)}), extended by every write` : "not live now";
  const ws = v.warrants.length;
  return h(
    "article",
    { class: `case case-${e.role}`, id: `case-${e.contract}`, "aria-labelledby": `ch-${e.contract}` },
    h("p", { class: "case-tab" }, no !== null ? h("span", { class: "case-no" }, `Case file ${no}`) : null, e.role === "reference" ? "Reference instance" : `Demonstration, ${run?.date ?? ""}`),
    h(
      "header",
      { class: "case-head" },
      e.role === "reference" ? keySeal(e, guardianLabels, true) : null,
      h("h3", { id: `ch-${e.contract}` }, run?.title ?? "The reference instance"),
      e.role === "demo"
        ? h("p", { class: "demo-banner" }, h("strong", null, "Demonstration. "), run?.people ? peopleBanner(v.guardians, archive) : `${run?.guardians ?? "Three guardian accounts on one computer"}. It shows the protocol at work, not three independent operators.`)
        : h("p", { class: "ref-banner" }, h("strong", null, "Reference instance. "), "Named in reference/testnet.json; meant for guardians who are different people, each on their own computer."),
      run ? h("p", { class: "case-summary" }, run.summary) : null,
    ),
    run?.refused && run.refusedCase ? refusals(e, run.refused, run.refusedCase) : null,
    guardianCopies(v, guardianLabels, new Set(e.archived?.snapshot?.refused?.read?.parts.map((p) => p.account))),
    provenance(e),
    registryClosed(e),
    h(
      "details",
      { class: "case-more" },
      h("summary", null, `The full case file: contract, rules, ${ws ? `${ws} warrant${ws === 1 ? "" : "s"}` : "the key ceremony"} and every step on chain`),
      h(
        "dl",
        { class: "fields" },
        field("Contract", contractLink(v.contract)),
        field(
          "Code",
          v.build.name
            ? [`pinned build ${v.build.name}`, h("span", { class: "muted" }, ` (built from commit ${v.build.commit?.slice(0, 7)}; wasm `), hash(v.build.sha256, "SHA-256 of the wasm the instance runs"), h("span", { class: "muted" }, ")"), v.build.caveat ? buildCaveat(v.build.caveat) : null]
            : v.build.sha256
              ? ["wasm ", hash(v.build.sha256, "SHA-256"), h("span", { class: "no" }, " (not a build pinned in deployments/warrant-wasm.json)")]
              : h("span", { class: "muted" }, "not read"),
        ),
        field("Threshold", "2 of 3 guardians, fixed in the contract"),
        field("Registry", modeText(v)),
        field(
          "Auditor key",
          v.registryHoldsGroupKey === true
            ? h("span", { class: "yes" }, `The registry's key for auditor id ${v.auditorId} is the guardians' group key${v.keyEpoch !== null ? ` (key ceremony epoch ${v.keyEpoch}${v.confirmedBy.length ? `, confirmed by guardians ${v.confirmedBy.join(", ")}` : ""})` : ""}. `)
            : v.registryHoldsGroupKey === false
              ? h("span", { class: "no" }, "The registry's key is not the guardians' group key. ")
              : h("span", { class: "muted" }, "not read. "),
          tx(v.keySetTx, "key written", "the group key written to the registry"),
        ),
        v.generations.length
          ? field(
              "Guardians",
              v.generations.map((g) => [
                h("span", { class: "yes" }, `guardians replaced, same key: generation ${g.generation}`),
                ` (redistribution ${g.reshare ?? "?"}, dealt by guardians ${g.dealers.join(" and ")}${g.left.length ? `; left: ${g.left.map((a) => `${a.slice(0, 6)}...${a.slice(-4)}`).join(", ")}; joined: ${g.joined.map((a) => `${a.slice(0, 6)}...${a.slice(-4)}`).join(", ")}` : "; the same guardians, shares refreshed"}). The group key and the registry's key did not change; earlier transfers stay openable by the new guardians. `,
                tx(g.txHash, "completed", `redistribution ${g.reshare ?? "?"} completed`),
              ]),
            )
          : null,
        field(
          "Public trail",
          v.publicTrail === true
            ? `On (profile ${v.profileName ?? "?"}): at the notice date the scope and the deliveries become public, and violations are recorded on chain${v.grace !== null ? `; late after ${v.grace} s of grace` : ""}.`
            : v.publicTrail === false
              ? `Off (profile ${v.profileName ?? "?"}): nothing is revealed on chain; deviations are seen only by the guardians and the authority.`
              : h("span", { class: "muted" }, "not read"),
        ),
        field("Record", `instance entry live until ${liveUntil}.`),
      ),
      ws ? h("div", { class: "warrants" }, v.warrants.map((w) => warrantSection(e, w))) : h("p", { class: "no-warrants" }, "No warrant on this instance: it shows the key ceremony and the proof of possession."),
      h("details", { class: "custody-box" }, h("summary", null, `Key ceremony, proof of possession and authorities: ${v.ceremony.length} step(s)`), custody(v.ceremony, marked(e))),
      run && run.recordedTxs.length
        ? h("details", { class: "custody-box" }, h("summary", null, `Transactions the run recorded outside the contract's events: ${run.recordedTxs.length}`), h("ul", { class: "recorded" }, run.recordedTxs.map((t) => h("li", null, t.what, " ", tx(t.hash, undefined, t.what)))))
        : null,
      v.gaps.length ? h("p", { class: "muted gaps" }, "Not available: ", v.gaps.join("; "), ".") : null,
      run ? h("p", { class: "evidence" }, "Recorded in ", run.evidence.map((x, i) => [i ? " and " : "", h("a", { href: x.href, rel: "noopener", target: "_blank" }, x.label)]), ".") : null,
    ),
  );
}

export const footerLinks = { repo: REPO_URL, evidence: docLink("docs/EVIDENCE.md"), verify: docLink("docs/REFERENCE.md", "claims-and-how-to-check-each-one") };
