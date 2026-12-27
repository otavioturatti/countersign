/**
 * The page's entry point (bundled into site/app.js). It shows the archive at
 * once, checks the reference instance on the testnet with nobody asking, then
 * reads every instance live, compares it with the archive, checks it and
 * shows what the chain says now. Opened from disk with
 * no network, the archive alone fills the page.
 */

import type { PublishedDocument, SealedDocument } from "../../packages/chain/src/instance.js";

import { eventsOf, parseArchive, type Archive, type InstanceRecord, type Pin } from "./archive.js";
import { compareRecords, eventIdentity } from "./compare.js";
import { replace, useDocument } from "./dom.js";
import { askAhead, countOf, liveCheck, onceEach, readCheck, recheckOf, recordedCheck, transferSource, type CheckReport, type DemoResult } from "./live-check.js";
import { mountCheck, type CheckView } from "./live-check-view.js";
import { mountHolder, type HolderView } from "./holder-view.js";
import { mergeRecord } from "./merge.js";
import { instanceView, type ViewOptions } from "./model.js";
import { namedGuardians } from "../../packages/tools/src/collect.js";
import { readInstances, type ReadOptions } from "./reader.js";
import { PAGE_PINS } from "./recheck.js";
import { accessLines, askRegistryAhead } from "./registry.js";
import { renderAttacks, renderJoint, renderMachines, renderRequest } from "./recorded-view.js";
import { caseOrder, renderCase, renderCaseIndex, renderDocket, renderHero, renderSources, caseLine, heroTitle, registerLine, renderPeople, type Entry, type LiveState, type ReferenceState, type Source } from "./render.js";
import { makeRpc, type Rpc } from "./rpc.js";
import { RUNS } from "./runs.js";
import { mountTrial } from "./trial-view.js";

export interface BootOptions {
  document: Document;
  archive: unknown;
  /** The page's own URL (live reads of the reference file need http or https). */
  href: string;
  fetch: typeof fetch | undefined;
  /** Skip the live read (the URL has ?offline, or no fetch). */
  offline: boolean;
  /** Yields between rechecks so the page stays responsive. */
  defer?: (f: () => void) => void;
  /** The wait between tries of a failed RPC call (tests make it instant). */
  sleep?: (ms: number) => Promise<void>;
  /** The URL's fragment now (the browser's location.hash); by default the one of `href`. */
  hash?: () => string;
}

export interface Page {
  entries: Entry[];
  live: LiveState;
  archive: Archive | null;
  /** Resolves when the live read and every recheck are done. */
  done: Promise<void>;
  /** Resolves when the check at the top, if one is running, ends. */
  checked: () => Promise<void>;
  /** Opens the collapsed parts that hold the URL's fragment; returns the element it names, if any. */
  reveal: () => Element | null;
}

function sourcesOf(archived: InstanceRecord | null, live: InstanceRecord | null): Map<string, Source> {
  const a = new Set(archived ? eventsOf(archived).map(eventIdentity) : []);
  const l = new Set(live ? eventsOf(live).map(eventIdentity) : []);
  const out = new Map<string, Source>();
  for (const k of a) out.set(k, l.has(k) ? "both" : "archive");
  for (const k of l) if (!a.has(k)) out.set(k, "live");
  return out;
}

/** What reference/testnet.json says about its instance, for the reader. `deployedLedger` is left out: the page's shared scan starts where the archive does. */
export function referenceOptions(file: Record<string, unknown>): ReadOptions {
  const guardians = (v: unknown) => namedGuardians(v as { index: number; address: string; x25519: string; label?: string }[])!;
  return {
    ...(typeof file.registry === "string" ? { registry: file.registry } : {}),
    ...(typeof file.auditorId === "number" ? { auditorId: file.auditorId } : {}),
    ...(typeof file.token === "string" ? { token: file.token } : {}),
    ...(Array.isArray(file.guardians) ? { guardians: guardians(file.guardians) } : {}),
    ...(Array.isArray(file.previousGuardians) ? { previousGuardians: guardians(file.previousGuardians) } : {}),
    ...(file.labels ? { labels: file.labels as Record<string, string> } : {}),
    ...(file.documents ? { documents: file.documents as Record<string, string> } : {}),
    ...(file.sealedDocuments ? { sealedDocuments: file.sealedDocuments as Record<string, SealedDocument> } : {}),
    ...(file.publishedDocuments ? { publishedDocuments: file.publishedDocuments as Record<string, PublishedDocument> } : {}),
  };
}

function readOptionsFor(role: "reference" | "demo", contract: string, file: Record<string, unknown> | null): ReadOptions {
  if (role === "reference" && file) return referenceOptions(file);
  const run = RUNS.find((r) => r.contract === contract);
  return {
    ...(run?.token ? { token: run.token } : {}),
    ...(run?.labels ? { labels: run.labels } : {}),
    ...(run?.documents ? { documents: run.documents } : {}),
    ...(run?.sealedDocuments ? { sealedDocuments: run.sealedDocuments } : {}),
    ...(run?.publishedDocuments ? { publishedDocuments: run.publishedDocuments } : {}),
  };
}

/** The view options a record is drawn with: the pins, and what the page knows off chain. */
function viewOptions(pins: Pin[], opts: ReadOptions): ViewOptions {
  return {
    pins,
    ...(opts.labels ? { labels: opts.labels } : {}),
    ...(opts.documents ? { documents: opts.documents } : {}),
    ...(opts.sealedDocuments ? { sealedDocuments: opts.sealedDocuments } : {}),
    ...(opts.publishedDocuments ? { publishedDocuments: opts.publishedDocuments } : {}),
  };
}

export function boot(o: BootOptions): Page {
  useDocument(o.document);
  const defer = o.defer ?? ((f: () => void) => setTimeout(f, 0));
  let archive: Archive | null = null;
  let archiveError: string | null = null;
  try {
    archive = o.archive === undefined ? null : parseArchive(o.archive);
  } catch (err) {
    archiveError = err instanceof Error ? err.message : String(err);
  }
  // The pins built into the page (deployments/warrant-wasm.json at build time), not only those of an archive that may be missing.
  const pins: Pin[] = [...PAGE_PINS];
  let referenceFile: Record<string, unknown> | null = archive?.reference.file ?? null;

  const entries: Entry[] = [];
  const makeEntry = (role: "reference" | "demo", contract: string, archived: InstanceRecord | null): Entry | null => {
    const run = RUNS.find((r) => r.contract === contract) ?? null;
    if (!archived) return null;
    const opts = readOptionsFor(role, contract, referenceFile);
    return {
      contract,
      role,
      run,
      archived,
      live: null,
      liveError: null,
      comparison: null,
      view: instanceView(archived, viewOptions(pins, opts)),
      sources: sourcesOf(archived, null),
      report: null,
      recheck: null,
      recheckTransfersFromArchive: false,
      recheckRunning: false,
    };
  };
  if (archive?.reference.record) {
    const e = makeEntry("reference", archive.reference.record.contract, archive.reference.record);
    if (e) entries.push(e);
  }
  for (const run of RUNS) {
    const e = makeEntry("demo", run.contract, archive?.records[run.contract] ?? null);
    if (e) entries.push(e);
  }

  let live: LiveState = o.offline || !o.fetch ? { state: "off", reason: o.fetch ? "not read (the page was opened with ?offline). Showing the archive." : "this browser offers no fetch. Showing the archive." } : { state: "reading", detail: "starting" };

  const el = (id: string) => o.document.getElementById(id);
  const ordered = () => caseOrder(entries, RUNS[0]?.contract ?? null);
  const hashNow = () => (o.hash ? o.hash() : /#.*$/.exec(o.href)?.[0] ?? "");
  /** A register link or a deep link names a warrant or a case file inside collapsed parts: open them. */
  const reveal = (): Element | null => {
    let id = hashNow().replace(/^#/, "");
    try {
      id = decodeURIComponent(id);
    } catch {
      // A malformed fragment names nothing.
    }
    const target = id ? el(id) : null;
    if (!target) return null;
    const isDetails = (n: Node) => (n as Element).tagName?.toLowerCase() === "details";
    for (let n: Node | null = target; n; n = n.parentNode) if (isDetails(n)) (n as Element).setAttribute("open", "");
    for (const c of Array.from(target.childNodes)) if (isDetails(c)) (c as Element).setAttribute("open", "");
    return target;
  };
  const renderCaseOf = (e: Entry) => {
    const old = el(`case-${e.contract}`);
    const fresh = renderCase(e, archive, ordered().indexOf(e) + 1);
    if (old?.parentNode) old.parentNode.replaceChild(fresh, old);
    reveal();
  };
  let holder: HolderView | null = null;
  let drawn = false;
  const renderAll = () => {
    const state: ReferenceState = entries.some((e) => e.role === "reference") ? "shown" : referenceFile && typeof referenceFile.contract !== "string" ? "not deployed" : "not loaded";
    const sources = el("sources");
    if (sources) replace(sources, renderSources(archive, live), archiveError ? `The archive could not be read: ${archiveError}.` : null);
    const summary = el("summary");
    if (summary) replace(summary, registerLine(entries));
    const casesLine = el("cases-line");
    if (casesLine) replace(casesLine, caseLine(entries, state));
    const people = el("people");
    if (people) replace(people, renderPeople(entries, archive));
    const title = el("reference-title");
    if (title) replace(title, heroTitle(entries));
    const reference = el("reference-body");
    if (reference) {
      // The seal fades in once: redrawn when the live read starts and ends, it stands in full colour.
      if (drawn) reference.setAttribute("class", "seal-still");
      replace(reference, renderHero(entries, archive, state));
    }
    drawn = true;
    const docket = el("docket-body");
    if (docket) replace(docket, renderDocket(entries, archive));
    const index = el("case-index");
    if (index) replace(index, renderCaseIndex(ordered()));
    const cases = el("cases");
    if (cases) replace(cases, ordered().map((e, i) => renderCase(e, archive, i + 1)));
    holder?.refresh();
    reveal();
  };

  /** Makes the checks on an entry and draws its case file with them. Yields first, so the page stays responsive. */
  const checkEntry = (e: Entry, make: () => CheckReport | null) =>
    new Promise<void>((resolve) => {
      defer(() => {
        try {
          e.report = make();
        } catch (err) {
          e.report = null;
          e.liveError = e.liveError ?? `the recheck stopped: ${err instanceof Error ? err.message : String(err)}`;
        }
        e.recheck = e.report ? recheckOf(e.report) : null;
        e.recheckTransfersFromArchive = Boolean(e.report?.live && countOf(e.report).archive.made > 0);
        e.recheckRunning = false;
        renderCaseOf(e);
        resolve();
      });
    });
  /** The checks on the archived state of every entry, one at a time. */
  const recordedChecks = async () => {
    const todo = entries.filter((e) => e.archived?.snapshot);
    for (const e of todo) e.recheckRunning = true;
    for (const e of todo) renderCaseOf(e);
    for (const e of todo) await checkEntry(e, () => recordedCheck(e.archived, pins));
  };

  const displayedRecords = new Map<string, InstanceRecord>();
  const displayed = (e: Entry): InstanceRecord | null => displayedRecords.get(e.contract) ?? e.archived;

  /** What the second line says of a demonstration. */
  const demoResult = (contract: string): DemoResult => {
    const e = entries.find((x) => x.contract === contract);
    const name = RUNS.find((r) => r.contract === contract)?.name ?? contract;
    if (e?.report) return { name, contract, report: e.report, ...(e.liveError ? { why: `could not be read just now (${e.liveError})` } : {}) };
    const format = e ? displayed(e)?.format : undefined;
    const why = format === "older" ? "an older build, whose state has other shapes than these checks read; the case file shows its trail" : e?.liveError ?? (e ? "its state could not be read" : "the archive did not load and the testnet was not read");
    return { name, contract, report: null, why };
  };
  const allDemos = () => check?.demos(RUNS.map((r) => demoResult(r.contract)), RUNS.length, true);

  // Three sections come from records built into the page: they need neither the archive nor the network, and never change.
  const attacksBody = el("attacks-body");
  if (attacksBody) replace(attacksBody, renderAttacks());
  const jointBody = el("joint-body");
  if (jointBody) replace(jointBody, renderJoint());
  const requestBody = el("request-body");
  if (requestBody) replace(requestBody, renderRequest());
  const machinesBody = el("machines-body");
  if (machinesBody) replace(machinesBody, renderMachines());
  renderAll();
  const holderBody = el("holder-body");
  if (holderBody) holder = mountHolder(holderBody, { entries: ordered, record: displayed, archive });
  // Served over the web: from the repository, the reference file is next to the site folder; on GitHub Pages, where the site
  // folder is the root, pages.yml publishes it inside. Everything read live waits for it.
  const referenceReady = (async () => {
    if (o.offline || !o.fetch || !/^https?:/.test(o.href)) return;
    try {
      const inRepository = /\/site\/[^/]*$/.test(new URL(o.href).pathname);
      const res = await o.fetch(new URL(inRepository ? "../reference/testnet.json" : "reference/testnet.json", o.href).toString());
      if (res.ok) referenceFile = (await res.json()) as Record<string, unknown>;
    } catch {
      // Not served from the repository root: the archived copy stands.
    }
  })();
  let check: CheckView | null = null;
  const checkBody = el("check-body");
  if (checkBody) {
    const recorded = () => (archive?.reference.record && archive.reference.record.contract === referenceFile?.contract ? archive.reference.record : null);
    check = mountCheck(checkBody, {
      run: async (onAnswer) => {
        if (o.offline) throw new Error("The page was opened with ?offline");
        if (!o.fetch) throw new Error("This browser offers no fetch");
        await referenceReady;
        if (!referenceFile || typeof referenceFile.contract !== "string") throw new Error("The reference instance's file, reference/testnet.json, did not load");
        const rpc = makeRpc({ fetch: o.fetch, attempts: 3, ...(o.sleep ? { sleep: o.sleep } : {}) });
        return liveCheck({ rpc, contract: referenceFile.contract, options: referenceOptions(referenceFile), archived: recorded(), pins, onAnswer });
      },
      recorded: () => recordedCheck(recorded(), pins),
    });
    if (live.state === "reading") check.demos([], RUNS.length, false);
  }
  const page: Page = { entries, live, archive, done: Promise.resolve(), checked: () => check?.settled() ?? Promise.resolve(), reveal };

  const goLive = async (fetchImpl: typeof fetch) => {
    const rpc: Rpc = onceEach(makeRpc({ fetch: fetchImpl, attempts: 3, ...(o.sleep ? { sleep: o.sleep } : {}) }));
    const refContract = typeof referenceFile?.contract === "string" ? referenceFile.contract : null;
    const items: { role: "reference" | "demo"; contract: string }[] = [...(refContract ? [{ role: "reference" as const, contract: refContract }] : []), ...RUNS.map((r) => ({ role: "demo" as const, contract: r.contract }))];
    const firstLedgers = entries.map((e) => (e.archived ? eventsOf(e.archived)[0]?.ledger : undefined)).filter((x): x is number => x !== undefined);
    live = { state: "reading", detail: `${items.length} instance(s)` };
    renderAll();
    // The archived transfers each read had to use.
    const used = new Map(items.map((i) => [i.contract, new Set<string>()]));
    const settled: DemoResult[] = [];
    let checking = Promise.resolve();
    /** One instance has arrived, or could not be read: its case file and the demonstrations' line follow. */
    const arrived = (item: (typeof items)[number], got: InstanceRecord | Error) => {
      let e = entries.find((x) => x.contract === item.contract);
      if (got instanceof Error) {
        if (e) e.liveError = got.message;
      } else {
        const opts = readOptionsFor(item.role, item.contract, referenceFile);
        if (!e) {
          e = { contract: item.contract, role: item.role, run: RUNS.find((x) => x.contract === item.contract) ?? null, archived: null, live: null, liveError: null, comparison: null, view: instanceView(got, viewOptions(pins, opts)), sources: new Map(), report: null, recheck: null, recheckTransfersFromArchive: false, recheckRunning: false };
          if (item.role === "reference") entries.unshift(e);
          else entries.push(e);
        }
        e.live = got;
        const shown = e.archived ? mergeRecord(e.archived, got).record : got;
        displayedRecords.set(e.contract, shown);
        e.comparison = e.archived ? compareRecords(e.archived, got) : null;
        e.view = instanceView(shown, viewOptions(pins, opts));
        e.sources = sourcesOf(e.archived, got);
      }
      const entry = e;
      const access = !(got instanceof Error) && got.snapshot ? accessLines(rpc, item.contract, pins) : Promise.resolve([]);
      checking = checking.then(async () => {
        const roles = await access;
        if (entry && !(got instanceof Error)) await checkEntry(entry, () => readCheck(displayed(entry)!, got, used.get(item.contract)!, pins, roles));
        if (item.role !== "demo") return;
        settled.push(demoResult(item.contract));
        if (settled.length < RUNS.length) check?.demos(settled, RUNS.length, false);
      });
    };
    // While the shared scan of events runs, the state of each instance is asked for, one instance after the other; the reads below find the answers.
    void (async () => {
      for (const i of items) {
        const s = entries.find((e) => e.contract === i.contract)?.archived?.snapshot;
        if (s) await Promise.all([askAhead(rpc, s, readOptionsFor(i.role, i.contract, referenceFile)), askRegistryAhead(rpc, s.registry)]);
      }
    })();
    const { records, scan } = await readInstances(
      rpc,
      items.map((i) => {
        const opts = readOptionsFor(i.role, i.contract, referenceFile);
        const kept = entries.find((e) => e.contract === i.contract)?.archived?.snapshot;
        return { contract: i.contract, options: { ...opts, ...(opts.token ? { transfers: transferSource(rpc, opts.token, kept?.token === opts.token ? kept.transfers : [], (k) => used.get(i.contract)!.add(k)) } : {}) } };
      }),
      firstLedgers.length ? Math.min(...firstLedgers) : null,
      3,
      (contract, got) => arrived(items.find((i) => i.contract === contract)!, got),
    );
    await checking;
    live = { state: "done", ledger: scan.to, at: records[0]?.readAt.iso ?? new Date().toISOString() };
    page.live = live;
    renderAll();
    allDemos();
  };

  // The check at the top starts by itself, and the other instances are read, and the recorded ones checked, once it has its answer: nothing else competes with the first line.
  const first = check?.start();
  page.done = (async () => {
    await Promise.all([first, referenceReady]);
    await recordedChecks();
    if (live.state === "reading" && o.fetch) {
      try {
        await goLive(o.fetch);
        return;
      } catch (err) {
        live = { state: "failed", error: err instanceof Error ? err.message : String(err) };
        page.live = live;
        renderAll();
      }
    }
    allDemos();
  })();
  return page;
}

declare global {
  interface Window {
    WARRANT_ARCHIVE?: unknown;
    warrantPage?: Page;
  }
}

if (typeof window !== "undefined" && typeof document !== "undefined" && document.getElementById("cases")) {
  const offline = /[?&]offline\b/.test(window.location.search);
  const page = boot({
    document,
    archive: window.WARRANT_ARCHIVE,
    href: window.location.href,
    fetch: typeof window.fetch === "function" ? window.fetch.bind(window) : undefined,
    offline,
    hash: () => window.location.hash,
  });
  window.warrantPage = page;
  // Making the key takes about a second: only when the visitor is about to see it, and after the "making a key" line is painted.
  const tryBody = document.getElementById("try-body");
  if (tryBody) {
    const mount = () => mountTrial(tryBody, undefined, (f) => void setTimeout(f, 50));
    if (typeof IntersectionObserver === "function") {
      const seen = new IntersectionObserver((es) => {
        if (!es.some((x) => x.isIntersecting)) return;
        seen.disconnect();
        mount();
      }, { rootMargin: "300px" });
      seen.observe(tryBody);
    } else mount();
  }
  // Open what the fragment names and bring it into view: on arrival, on every change, and on a click on a link to the
  // fragment already in the address bar (which fires no hashchange).
  const go = () => page.reveal()?.scrollIntoView();
  window.addEventListener("hashchange", go);
  document.addEventListener("click", (ev) => {
    const a = (ev.target as Element | null)?.closest?.("a[href^='#']");
    if (a && a.getAttribute("href") === window.location.hash) setTimeout(go, 0);
  });
  if (window.location.hash) {
    go();
    void page.done.then(go);
  }
}
