/**
 * The live check at the top of the page: the checks npm run verify -- --reference makes, made in the
 * visitor's browser on what it reads from the testnet RPC at that moment.
 * The reads are the page's reader (reader.ts), the checks are the verifier's
 * own functions (recheck.ts), so the lines and the count are the command
 * line's.
 *
 * Every check says where the chain's side of it came from. The contract's
 * own state (guardians, dealings, votes, deliveries, scope, published parts)
 * does not expire with the RPC's 7 days of events. The transfers a scope
 * names do: once the RPC no longer has one, the copy in the page's archive
 * stands in, and the checks that needed it are the ones that change when it
 * is taken away. Nothing else from the archive enters a live run.
 */

import { eventKey, eventRefJson, type Snapshot, type TransferJson } from "../../packages/tools/src/snapshot.js";
import { isRefusedPart } from "../../packages/tools/src/checked-checks.js";
import { warrantChecks, type CheckLine, type Pinned } from "../../packages/tools/src/checks.js";

import type { InstanceRecord } from "./archive.js";
import { instanceEntry, lastWrittenAt, readInstance, readTokenWiring, readTransfer, simulateRead, type ReadOptions, type TransferSource } from "./reader.js";
import { checkGroups, notAsked, type Recheck } from "./recheck.js";
import { accessLines, askRegistryAhead } from "./registry.js";
import { pool, type Rpc } from "./rpc.js";
import { addr, u32, type ScVal } from "./xdr.js";

export interface CheckItem extends CheckLine {
  /** Where what the chain says came from: the testnet a moment ago, or the archive kept in the repository. */
  from: "live" | "archive";
  /** The line compares the chain with a text the repository publishes (a court order's). */
  repositoryText: boolean;
}

export interface CheckReport {
  /** Whether the instance was read from the testnet for this report. */
  live: boolean;
  contract: string;
  ledger: number;
  /** The close time of that ledger. */
  at: string;
  ms: number;
  /** Answers the RPC gave. */
  answers: number;
  groups: { title: string; items: CheckItem[] }[];
}

/** The transfers of `token`: from the RPC, or from the archived ones when the RPC's window has moved past them. An archived transfer inside the window that the RPC does not know is refused, as npm run verify does. */
export function transferSource(rpc: Rpc, token: string, archived: readonly TransferJson[], onArchive: (key: string) => void = () => {}): TransferSource {
  const why = new Map<string, string>();
  const read: TransferSource = async (ref) => {
    const key = eventKey(eventRefJson(ref));
    try {
      const found = await readTransfer(rpc, token, ref);
      if (found) return found;
      const kept = archived.find((t) => eventKey(t.event) === key);
      if (!kept) return null;
      const { oldestLedger } = (await rpc("getHealth")) as { oldestLedger: number };
      if (kept.ledger >= oldestLedger) {
        why.set(key, "the archive has it, but it is inside the RPC's window and the RPC does not know it: not used");
        return null;
      }
      onArchive(key);
      return kept;
    } catch (err) {
      why.set(key, err instanceof Error ? err.message : String(err));
      return null;
    }
  };
  read.whyNot = (ref) => why.get(eventKey(eventRefJson(ref)));
  return read;
}

/** The lines about a court order's text, by warrant: those that change when the texts the repository publishes are taken away (without the deliveries, the checked parts and the refused ones, whose proofs take the time). */
function textLines(s: Snapshot): Map<string, Set<string>> {
  const bare = withoutTexts(s);
  const lean = ({ refused: _r, ...x }: Snapshot): Snapshot => ({ ...x, warrants: x.warrants.map(({ checked: _c, ...w }) => ({ ...w, deliveries: [], published: [] })) });
  const [full, without] = [lean(s), lean(bare)];
  return new Map(
    s.warrants.map((w) => {
      const same = new Set(warrantChecks(without, w.id).map((l) => l.text));
      return [`Warrant ${w.id}`, new Set(warrantChecks(full, w.id).map((l) => l.text).filter((t) => !same.has(t)))];
    }),
  );
}

const withoutTexts = (s: Snapshot): Snapshot => ({
  ...s,
  warrants: s.warrants.map((w) => {
    const { legalText: _t, legalSalt: _s, ...rest } = w;
    return { ...rest, extensions: w.extensions.map(({ orderText: _o, orderSalt: _p, ...x }) => x) };
  }),
});

/** Adds the lines about who can replace the registry's key where the command line prints them: at the end of the setup. */
function withAccess(groups: CheckReport["groups"], lines: readonly CheckLine[], from: CheckItem["from"]): CheckReport["groups"] {
  return groups.map((g, i) => (i === 0 ? { ...g, items: [...g.items, ...lines.map((l) => ({ ...l, from, repositoryText: false }))] } : g));
}

/** As the command line says of a snapshot: the roles of the registry are read live or not at all. */
const ACCESS_NOT_RECORDED: CheckLine = { verdict: "info", text: "who can still replace the registry's key is not in the archive: only a live read says" };

/** `s` without the transfers named in `keys`. */
const withoutTransfers = (s: Snapshot, keys: ReadonlySet<string>): Snapshot => ({ ...s, transfers: s.transfers.filter((t) => !keys.has(eventKey(t.event))) });

/** The checks on `s`, each marked by what it needed: a line that `bare`, what the testnet alone gave, does not produce needed the archive. `bare` is null when nothing in `s` is the archive's. */
function marked(s: Snapshot, pins: readonly Pinned[], onChain: Snapshot | null, links: Snapshot | null): CheckReport["groups"] {
  const id = (l: CheckLine) => `${l.verdict} ${l.text}`;
  const linesOf = (x: Snapshot) => checkGroups(x, pins).map((g) => new Set(g.lines.map(id)));
  const bare = onChain ? linesOf(onChain) : null;
  const texts = textLines(s);
  // A transaction's link is a pointer, not a fact: past the RPC's window it comes from the archived events.
  const known = links && links.events.length > s.events.length ? checkGroups(links, pins).flatMap((g) => g.lines.map((l) => [`${g.title} ${id(l)}`, l.tx] as const)) : [];
  const txOf = new Map(known.filter(([, tx]) => tx !== undefined));
  return checkGroups(s, pins).map((g, i) => ({
    title: g.title,
    items: g.lines.map((l) => {
      const tx = l.tx ?? txOf.get(`${g.title} ${id(l)}`);
      return { ...l, ...(tx ? { tx } : {}), from: bare && !bare[i]?.has(id(l)) ? "archive" : "live", repositoryText: texts.get(g.title)?.has(l.text) ?? false };
    }),
  }));
}

export interface LiveCheckInput {
  rpc: Rpc;
  contract: string;
  /** What the repository's instance file says (names, token, published texts). */
  options: ReadOptions;
  archived: InstanceRecord | null;
  pins: readonly Pinned[];
  /** Called with the number of answers so far. */
  onAnswer?: (answers: number) => void;
}

/** Reads the instance and makes the checks. Throws when the testnet cannot be read. */
export async function liveCheck(o: LiveCheckInput): Promise<CheckReport> {
  const t0 = Date.now();
  let answers = 0;
  const rpc = onceEach(async (method, params) => {
    const r = await o.rpc(method, params);
    o.onAnswer?.((answers += 1));
    return r;
  });
  const old = o.archived?.snapshot ?? null;
  // Asked ahead and in parallel; whatever collect() asks beyond this it asks itself.
  if (old) void askAhead(rpc, old, o.options);
  if (old) void askRegistryAhead(rpc, old.registry);
  const used = new Set<string>();
  const token = o.options.token ?? "";
  const kept = old && old.token === token ? old.transfers : [];
  const rec = await readInstance(rpc, o.contract, { ...o.options, ...(o.archived?.snapshot?.events[0] ? { deployedLedger: o.archived.snapshot.events[0].ledger } : {}), ...(token ? { transfers: transferSource(rpc, token, kept, (k) => used.add(k)) } : {}) });
  const s = rec.snapshot;
  if (!s) throw new Error(rec.gaps.join("; ") || "the instance could not be read");
  const access = await accessLines(rpc, o.contract, o.pins);
  const groups = withAccess(marked(s, o.pins, used.size > 0 ? withoutTransfers(s, used) : null, old), access, "live");
  return { live: true, contract: o.contract, ledger: s.ledger, at: s.takenAt, ms: Date.now() - t0, answers, groups };
}

/** The same checks on the state the archive recorded, with no network. */
export function recordedCheck(r: InstanceRecord | null, pins: readonly Pinned[]): CheckReport | null {
  const s = r?.snapshot;
  if (!s) return null;
  const t0 = Date.now();
  const groups = marked(s, pins, null, null).map((g) => ({ ...g, items: g.items.map((x) => ({ ...x, from: "archive" as const })) }));
  return { live: false, contract: s.contract, ledger: s.ledger, at: s.takenAt, ms: Date.now() - t0, answers: 0, groups: withAccess(groups, [ACCESS_NOT_RECORDED], "archive") };
}

/**
 * The checks on an instance the page has read with the others. `shown` is the live read completed with the archived
 * events the RPC no longer has (merge.ts); `used` names the archived transfers transferSource gave the read. An
 * instance whose entries expired is all archive. `access`: the lines about its registry (registry.ts). Null when the build's state is not one the checks can read.
 */
export function readCheck(shown: InstanceRecord, live: InstanceRecord, used: ReadonlySet<string>, pins: readonly Pinned[], access: readonly CheckLine[]): CheckReport | null {
  if (live.format === "unreadable") return recordedCheck(shown, pins);
  const [s, l] = [shown.snapshot, live.snapshot];
  if (!s || !l) return null;
  const t0 = Date.now();
  // Only the transfers the read accepted: the merged record also keeps one the RPC should have and does not know.
  const whole: Snapshot = { ...s, transfers: l.transfers, gaps: l.gaps };
  const archived = used.size > 0 || s.events.length > l.events.length || (s.refused !== undefined && l.refused === undefined);
  return { live: true, contract: l.contract, ledger: l.ledger, at: l.takenAt, groups: withAccess(marked(whole, pins, archived ? withoutTransfers(l, used) : null, null), access, "live"), answers: 0, ms: Date.now() - t0 };
}

/** A report as the case file shows it: the same lines, so the two never disagree. */
export function recheckOf(r: CheckReport): Recheck {
  const lines = r.groups.flatMap((g) => g.items);
  const count = (v: CheckLine["verdict"]) => lines.filter((l) => l.verdict === v).length;
  return { lines, ok: count("ok"), warn: count("warn"), fail: count("fail"), unchecked: count("unchecked"), info: count("info"), ms: r.ms };
}

// ---------------------------------------------------------------- the count

export interface Tally {
  /** Checks made: passed, warned or failed. */
  made: number;
  passed: number;
  warned: CheckItem[];
  failed: CheckItem[];
}

export interface Count {
  live: Tally;
  archive: Tally;
  /** Checks that could not be made. Never part of a count of checks made. */
  skipped: CheckItem[];
}

export function countOf(r: CheckReport): Count {
  const all = r.groups.flatMap((g) => g.items);
  const tally = (from: CheckItem["from"]): Tally => {
    const of = (v: CheckLine["verdict"]) => all.filter((x) => x.from === from && x.verdict === v);
    const [passed, warned, failed] = [of("ok"), of("warn"), of("fail")];
    return { made: passed.length + warned.length + failed.length, passed: passed.length, warned, failed };
  };
  return { live: tally("live"), archive: tally("archive"), skipped: all.filter((x) => x.verdict === "unchecked") };
}

/** The verifier's words for a count. */
const tallied = (t: Tally): string => `${t.passed} ok, ${t.warned.length} ${t.warned.length === 1 ? "warning" : "warnings"}, ${t.failed.length} failed`;
const checks = (n: number): string => `${n} ${n === 1 ? "check" : "checks"}`;

const KEY_AT_RISK = /^the account (\S+) can still (?:replace the registry's key|bind auditor id) /;
/** Someone outside the quorum can replace the key the registry gives for this instance. */
export const keyAtRisk = (x: CheckItem): boolean => x.verdict === "warn" && KEY_AT_RISK.test(x.text);

/** Its opposite, read from the registry just now: no account can. */
export const keyClosed = (x: CheckItem): boolean => x.from === "live" && x.verdict === "ok" && x.text.startsWith("nobody but the quorum's contract can replace");

/** That warning in plain words. The full line, with the account, is in the list. */
function riskSentence(at: CheckItem[]): string {
  const who = at.length > 1 ? `${at.length} accounts` : at[0]!.text.includes("the registry's admin") ? "the registry's admin" : "a manager of the registry";
  return `The warning: ${who}, outside the quorum, can still replace the key for future transfers. Transfers already made stay under the guardians' key.`;
}

/** The result in one sentence, and what must be read next to it. A warning is explained, not coloured: amber is for a check not made or a network not read. */
export function verdictOf(r: CheckReport): { tone: "ok" | "warn" | "bad"; head: string; more: string[]; notes: string[] } {
  const c = countOf(r);
  const bad = c.live.failed.length + c.archive.failed.length;
  const tone = bad > 0 ? "bad" : !r.live || c.skipped.length > 0 ? "warn" : "ok";
  const more: string[] = [];
  // Read at the top of the open list: true and calm, and one number less in the first screen.
  const notes: string[] = [];
  const risk = c.live.warned.filter(keyAtRisk);
  if (risk.length > 0) more.push(riskSentence(risk));
  if (r.live && c.archive.made > 0) (c.archive.failed.length > 0 ? more : notes).push(`${c.archive.made} more ${c.archive.made === 1 ? "compares" : "compare"} the ledger with a transfer from the repository's archive, older than the RPC's 7 days: ${tallied(c.archive)}.`);
  if (c.skipped.length > 0) more.push(`${checks(c.skipped.length)} could not be made, so this run is not complete.`);
  const head = r.live ? `${checks(c.live.made)} against the Stellar testnet, just now: ${tallied(c.live)}.` : `The same checks on the recorded state: ${checks(c.archive.made)}, ${tallied(c.archive)}.`;
  if (!r.live) more.push("Who can still replace the registry's key was not recorded: only a live read says.");
  return { tone, head, more, notes };
}

// ---------------------------------------------------------------- the demonstrations

export interface DemoResult {
  name: string;
  contract: string;
  /** Null when the checks cannot be made on it: `why` says so. */
  report: CheckReport | null;
  /** Why there is no report, or why the report is only the recorded one. */
  why?: string;
  /** It is being read once more now. */
  again?: boolean;
}

/** Some names hold a comma. */
const names = (xs: DemoResult[]): string => xs.map((r) => r.name).join("; ");
const isAre = (n: number): string => `${n} ${n === 1 ? "is" : "are"}`;

const replacedBuild = (x: CheckItem): boolean => x.verdict === "warn" && /, superseded \(by /.test(x.text);
/** What the warnings are, by the verifier's own words. */
function warningsSentence(warned: CheckItem[]): string {
  const recorded = warned.filter((x) => /^VIOLATION |^LATE: |is suspended \(violation/.test(x.text)).length;
  const older = warned.filter(replacedBuild).length;
  const risk = warned.filter(keyAtRisk).length;
  const refused = warned.filter(isRefusedPart).length;
  const other = warned.length - recorded - older - risk - refused;
  const kinds = [recorded ? "misbehaviour or lateness provoked here and recorded" : "", refused ? "a refused part" : "", older ? "a build since replaced" : "", risk ? "an account that can still replace the registry's key" : "", other ? `of another kind (${other}, named below)` : ""].filter(Boolean);
  return `Warnings: ${kinds.length < 2 ? kinds.join("") : `${kinds.slice(0, -1).join(", ")}, or ${kinds[kinds.length - 1]}`}.`;
}

export interface DemosVerdict {
  tone: "ok" | "warn" | "bad";
  head: string;
  /** Read next to the headline. */
  more: string[];
  /** Read at the top of the list of results; what the count leaves out comes first. */
  notes: string[];
}

/** The second line: the demonstrations read so far (`done` false) or all of them. Only what was read live is in the headline of a live run. */
export function demosVerdict(results: DemoResult[], total: number, done: boolean): DemosVerdict {
  if (results.length === 0 && !done) return { tone: "ok", head: "And the demonstrations: reading them now.", more: [], notes: [] };
  const checked = results.filter((r) => r.report);
  const counts = checked.map((r) => countOf(r.report!));
  const sum = (of: (c: Count) => Tally): Tally => ({ made: counts.reduce((n, c) => n + of(c).made, 0), passed: counts.reduce((n, c) => n + of(c).passed, 0), warned: counts.flatMap((c) => of(c).warned), failed: counts.flatMap((c) => of(c).failed) });
  const [live, archive] = [sum((c) => c.live), sum((c) => c.archive)];
  const skippedItems = counts.flatMap((c) => c.skipped);
  const skipped = skippedItems.length;
  const read = checked.filter((r) => r.report!.live).length;
  const demonstrations = (n: number) => `${n} ${n === 1 ? "demonstration" : "demonstrations"}`;
  const recordedOnly = done && read === 0;
  const head = !done && live.failed.length === 0 ? `And the demonstrations: reading them now, ${results.length} of ${total} done.` : recordedOnly ? `The recorded state of ${demonstrations(checked.length)}: ${checks(archive.made)}, ${tallied(archive)}.` : `And ${checks(live.made)} on ${demonstrations(read)}${done ? "" : " so far"}: ${tallied(live)}.`;
  const more: string[] = [];
  const notes: string[] = [];
  const warned = [...live.warned, ...archive.warned];
  if (warned.length > 0) notes.push(warningsSentence(warned));
  // A failure on an archived fact is not in the headline of a live run, so it is said in the open.
  if (!recordedOnly && archive.made > 0) (archive.failed.length > 0 ? more : notes).push(`${archive.made} more ${archive.made === 1 ? "check rests" : "checks rest"} on the archive kept in the repository: ${tallied(archive)}.`);
  if (skipped > 0) notes.push(`${checks(skipped)} could not be made (${names(checked.filter((_, i) => counts[i]!.skipped.length > 0))}): the reason is in its result below.`);
  const unread = checked.filter((r) => r.why);
  const again = unread.filter((r) => r.again);
  if (again.length > 0) more.push(`Reading ${again.length === 1 ? again[0]!.name : demonstrations(again.length)} from the testnet again now.`);
  const missed = unread.filter((r) => !r.again);
  if (missed.length > 0) {
    const n = missed.reduce((t, r) => t + countOf(r.report!).archive.made, 0);
    more.push(`${demonstrations(missed.length)} could not be read from the testnet just now${missed.length > 3 ? "" : ` (${names(missed)})`}; the ${checks(n)} on ${missed.length === 1 ? "its" : "their"} recorded state ${n === 1 ? "stands" : "stand"} in, counted with the archive. Press Check again to try once more.`);
    notes.push(...missed.map((r) => `${r.name}: ${r.why}.`));
  }
  const left = results.filter((r) => !r.report);
  for (const why of new Set(left.map((r) => r.why ?? "no reason given"))) {
    const those = left.filter((r) => (r.why ?? "no reason given") === why);
    notes.push(`${isAre(those.length)} not counted (${names(those)}): ${why}.`);
  }
  const builds = warned.filter(replacedBuild);
  if (builds.length > 0) notes.push(`${isAre(builds.length)} on a build since replaced by ${/superseded \(by ([^)]+)\)/.exec(builds[0]!.text)![1]}; what each lacks is in its case file.`);
  const risk = warned.filter(keyAtRisk).length;
  if (risk > 0) notes.push(`In ${demonstrations(risk)} an account outside the quorum can still replace the registry's key, which transfers made later would use; those already made stay under the quorum's key.`);
  const old = skippedItems.filter((x) => /older than the RPC window/.test(x.text)).length;
  const refusals = skippedItems.filter(notAsked).length;
  const reason = [old === 0 ? "" : old === 1 ? "a transfer is older than the RPC keeps" : `${old} transfers are older than the RPC keeps`, refusals ? "newer refusals need npm run verify" : "", skipped > old + refusals ? "another reason is inside" : ""].filter(Boolean).join("; ");
  const leftOut = [left.length ? `${left.length} of the ${total} demonstrations not counted` : "", skipped ? `${checks(skipped)} not made: ${reason}` : ""].filter(Boolean).join(", ");
  if (leftOut) notes.unshift(`Not in the count above: ${leftOut}.`);
  const bad = live.failed.length + archive.failed.length > 0;
  return { tone: bad ? "bad" : recordedOnly || unread.length > 0 ? "warn" : "ok", head, more, notes };
}

/** A line in the list of demonstrations, without what the notes above it say once. */
export function shortLine(x: CheckItem): CheckItem {
  if (replacedBuild(x)) return { ...x, text: x.text.replace(/, superseded \(by [\s\S]*$/, ", since replaced") };
  if (keyAtRisk(x)) return { ...x, text: x.text.replace(/ without the quorum: [\s\S]*$/, " without the quorum") };
  return x;
}

/** One demonstration's own result, in a sentence. */
export function demoLine(d: DemoResult): string {
  if (!d.report) return `not counted: ${d.why ?? "no reason given"}`;
  const c = countOf(d.report);
  return [c.live.made ? `${checks(c.live.made)} read live: ${tallied(c.live)}` : "", c.archive.made ? `${checks(c.archive.made)} from the archive: ${tallied(c.archive)}` : "", c.skipped.length ? `${c.skipped.length} not made` : ""].filter(Boolean).join("; ");
}

// ---------------------------------------------------------------- asking ahead

/** Within one run, the same question about the ledger is asked once; a question that failed can be asked again. */
export function onceEach(rpc: Rpc): Rpc {
  const asked = new Map<string, Promise<unknown>>();
  return (method, params) => {
    if (method !== "simulateTransaction" && method !== "getLedgerEntries") return rpc(method, params);
    const key = `${method} ${JSON.stringify(params)}`;
    let p = asked.get(key);
    if (!p) {
      p = rpc(method, params);
      asked.set(key, p);
      p.catch(() => asked.delete(key));
    }
    return p;
  };
}

/** The questions collect() will ask about an instance with the shape the archive recorded, eight at a time instead of one by one. Only the time depends on it: an answer missing here is asked for by collect(). */
export async function askAhead(rpc: Rpc, s: Snapshot, o: ReadOptions): Promise<void> {
  const c = s.contract;
  const ask = (fn: string, ...args: ScVal[]) => () => simulateRead(rpc, c, fn, args);
  const tasks: (() => Promise<unknown>)[] = [
    () => instanceEntry(rpc, c),
    ...["config", "guardians", "epoch", "group_key", "generation", "warrant_count"].map((fn) => ask(fn)),
    ...s.dkg.flatMap((d) => [ask("dkg_status", u32(d.epoch)), ...[1, 2, 3].map((j) => ask("dealing", u32(d.epoch), u32(j)))]),
    () => simulateRead(rpc, s.registry, "get_key", [u32(s.auditorId)]),
    ...(o.token ? [() => readTokenWiring(rpc, o.token!)] : []),
    ...(s.generations ?? []).map((g) => ask("generation_info", u32(g.generation))),
    ...(s.reshares ?? []).flatMap((r) => [ask("reshare_state", u32(r.id)), ...r.dealings.map((d) => ask("reshare_dealing", u32(r.id), u32(d.dealer)))]),
    ask("reshare_state", u32((s.reshares?.length ?? 0) + 1)),
    ...(s.generations ?? []).slice(0, -1).flatMap((g) => g.guardians.map((x) => ask("departed_at", addr(x.address)))),
    ...((s.generations?.length ?? 0) > 1 ? [() => lastWrittenAt(rpc, s.registry, "Key", s.auditorId), () => lastWrittenAt(rpc, c, "Generation", 1)] : []),
    ...s.warrants.flatMap((w) => [
      ...["warrant", "status", "scope", "violations", "extensions"].map((fn) => ask(fn, u32(w.id))),
      ...w.deliveries.map((d) => ask("delivery", u32(w.id), u32(d.guardian))),
      ...w.published.map((p) => ask("published", u32(w.id), u32(p.guardian))),
      ...(w.checked ? [ask("blinded_points", u32(w.id)), ask("point_faults", u32(w.id)), ...w.checked.parts.map((p) => ask("checked_delivery", u32(w.id), u32(p.guardian)))] : []),
    ]),
    ...s.authorities.map((a) => ask("authority", addr(a.address))),
  ];
  await pool(
    tasks.map((t) => () => t().catch(() => null)),
    8,
  );
}
