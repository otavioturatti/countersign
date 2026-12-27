/**
 * "Check it now": the checks npm run verify -- --reference makes, made in the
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
import { warrantChecks, type CheckLine, type Pinned } from "../../packages/tools/src/checks.js";

import type { InstanceRecord } from "./archive.js";
import { instanceEntry, lastWrittenAt, readInstance, readTokenWiring, readTransfer, simulateRead, type ReadOptions, type TransferSource } from "./reader.js";
import { checkGroups } from "./recheck.js";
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

/** The lines about a court order's text, by warrant: those that change when the texts the repository publishes are taken away (without the deliveries, whose proofs take the time). */
function textLines(s: Snapshot): Map<string, Set<string>> {
  const bare = withoutTexts(s);
  const lean = (x: Snapshot, id: number) => warrantChecks({ ...x, warrants: x.warrants.map((w) => ({ ...w, deliveries: [], published: [] })) }, id).map((l) => l.text);
  return new Map(s.warrants.map((w) => [`Warrant ${w.id}`, new Set(lean(s, w.id).filter((t) => !lean(bare, w.id).includes(t)))]));
}

const withoutTexts = (s: Snapshot): Snapshot => ({
  ...s,
  warrants: s.warrants.map((w) => {
    const { legalText: _t, legalSalt: _s, ...rest } = w;
    return { ...rest, extensions: w.extensions.map(({ orderText: _o, orderSalt: _p, ...x }) => x) };
  }),
});

/** The checks on `s`, each marked by what it needed: a line that changes without the archived transfers needed the archive. */
function marked(s: Snapshot, pins: readonly Pinned[], archivedKeys: ReadonlySet<string>, links: Snapshot | null): CheckReport["groups"] {
  const id = (l: CheckLine) => `${l.verdict} ${l.text}`;
  const linesOf = (x: Snapshot) => checkGroups(x, pins).map((g) => new Set(g.lines.map(id)));
  const bare = archivedKeys.size > 0 ? linesOf({ ...s, transfers: s.transfers.filter((t) => !archivedKeys.has(eventKey(t.event))) }) : null;
  const texts = textLines(s);
  // A transaction's link is a pointer, not a fact: past the RPC's window it comes from the archived events.
  const known = links && links.events.length > s.events.length ? checkGroups(links, pins).flatMap((g) => g.lines.map((l) => [`${g.title} ${id(l)}`, l.tx] as const)) : [];
  const txOf = new Map(known.filter(([, tx]) => tx !== undefined));
  return checkGroups(s, pins).map((g, i) => ({
    title: g.title,
    items: g.lines.map((l) => {
      const tx = l.tx ?? txOf.get(`${g.title} ${id(l)}`);
      return { ...l, ...(tx ? { tx } : {}), from: bare && !bare[i]!.has(id(l)) ? "archive" : "live", repositoryText: texts.get(g.title)?.has(l.text) ?? false };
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
  const used = new Set<string>();
  const token = o.options.token ?? "";
  const kept = old && old.token === token ? old.transfers : [];
  const rec = await readInstance(rpc, o.contract, { ...o.options, ...(o.archived?.snapshot?.events[0] ? { deployedLedger: o.archived.snapshot.events[0].ledger } : {}), ...(token ? { transfers: transferSource(rpc, token, kept, (k) => used.add(k)) } : {}) });
  const s = rec.snapshot;
  if (!s) throw new Error(rec.gaps.join("; ") || "the instance could not be read");
  return { live: true, contract: o.contract, ledger: s.ledger, at: s.takenAt, ms: Date.now() - t0, answers, groups: marked(s, o.pins, used, old) };
}

/** The same checks on the state the archive recorded, with no network. */
export function recordedCheck(r: InstanceRecord | null, pins: readonly Pinned[]): CheckReport | null {
  const s = r?.snapshot;
  if (!s) return null;
  const t0 = Date.now();
  const groups = marked(s, pins, new Set(), null).map((g) => ({ ...g, items: g.items.map((x) => ({ ...x, from: "archive" as const })) }));
  return { live: false, contract: s.contract, ledger: s.ledger, at: s.takenAt, ms: Date.now() - t0, answers: 0, groups };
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

const outcome = (t: Tally): string => [`${t.passed} passed`, t.warned.length ? `${t.warned.length} with a warning` : "", t.failed.length ? `${t.failed.length} failed` : ""].filter(Boolean).join(", ");
const checks = (n: number): string => `${n} ${n === 1 ? "check" : "checks"}`;

/** The result in one sentence, and what must be read next to it. */
export function verdictOf(r: CheckReport): { tone: "ok" | "warn" | "bad"; head: string; more: string[] } {
  const c = countOf(r);
  const bad = c.live.failed.length + c.archive.failed.length;
  const tone = bad > 0 ? "bad" : !r.live || c.skipped.length > 0 || c.live.warned.length + c.archive.warned.length > 0 ? "warn" : "ok";
  const more: string[] = [];
  if (r.live && c.archive.made > 0) more.push(`${c.archive.made} more ${c.archive.made === 1 ? "check" : "checks"} needed a transfer older than the RPC's 7 days, taken from the archive kept in the repository: ${outcome(c.archive)}.`);
  if (c.skipped.length > 0) more.push(`${checks(c.skipped.length)} could not be made, so this run is not complete.`);
  const head = r.live ? `${checks(c.live.made)} against the Stellar testnet, just now: ${outcome(c.live)}.` : `The same checks on the recorded state: ${checks(c.archive.made)}, ${outcome(c.archive)}.`;
  return { tone, head, more };
}

// ---------------------------------------------------------------- asking ahead

/** Within one run, the same question about the ledger is asked once; a question that failed can be asked again. */
function onceEach(rpc: Rpc): Rpc {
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
async function askAhead(rpc: Rpc, s: Snapshot, o: ReadOptions): Promise<void> {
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
    ]),
    ...s.authorities.map((a) => ask("authority", addr(a.address))),
  ];
  await pool(
    tasks.map((t) => () => t().catch(() => null)),
    8,
  );
}
