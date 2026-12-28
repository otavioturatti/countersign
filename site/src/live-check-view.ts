/**
 * The control at the top of the page (live-check.ts makes the checks): one
 * button, the count in a sentence, every failed or skipped check named next
 * to it, and the whole list one click away. The page starts it when it opens;
 * before that it claims nothing, and with no network it says so and shows the
 * recorded result, dated. Under it, a second line counts the demonstrations.
 */

import { countOf, demoLine, demosVerdict, keyAtRisk, shortLine, verdictOf, type CheckItem, type CheckReport, type DemoResult } from "./live-check.js";
import { h, replace, type Child } from "./dom.js";
import { checkRow } from "./render.js";
import { NO_ADMIN } from "./runs.js";

export interface CheckViewOptions {
  /** Reads the testnet and makes the checks; rejects when it cannot be read. */
  run: (onAnswer: (answers: number) => void) => Promise<CheckReport>;
  /** The same checks on the archived state, or null when the page has no archive. */
  recorded: () => CheckReport | null;
  /** The visitor pressed the button: what the page could not read is tried again too. Absent when there is no network to try. */
  pressed?: () => void;
}

export interface CheckView {
  /** Starts a run, or joins the one under way; resolves when it ends. */
  start: () => Promise<void>;
  /** Resolves when the run under way, if any, ends. */
  settled: () => Promise<void>;
  /** Draws the demonstrations' line from the ones read so far. */
  demos: (results: DemoResult[], total: number, done: boolean) => void;
}

const utcOf = (iso: string): string => iso.replace("T", " ").replace(/(\.\d+)?Z$/, " UTC");
const counted = (x: CheckItem): boolean => x.verdict !== "info" && x.verdict !== "unchecked";

function chip(x: CheckItem, live: boolean): Child {
  if (!counted(x)) return null;
  const file = x.repositoryText ? " and the repository's text" : "";
  return x.from === "live"
    ? h("span", { class: "src src-live", title: "Your browser read the chain's side of this check from the testnet, in this run" }, `read live${file}`)
    : h("span", { class: "src src-archive", title: live ? "The RPC no longer has the transfer this check needs: it came from the archive kept in the repository" : "Read from the archive kept in the repository" }, `archive${file}`);
}

/** `about`: when and where it was read, and what else the count needs said. */
function list(r: CheckReport, about: string[]): HTMLElement {
  return h(
    "details",
    { class: "check-all" },
    h("summary", null, "See every check, one by one"),
    about.map((a) => h("p", { class: "check-when" }, a)),
    r.groups.map((g) => [h("h3", null, g.title), h("ul", { class: "check-lines" }, g.items.map((x) => checkRow(x, x.verdict, chip(x, r.live))))]),
    h(
      "p",
      { class: "check-foot" },
      "These are the functions ",
      h("span", { class: "mono" }, "npm run verify -- --reference"),
      " runs. From the repository, not from the chain, come the guardians' names, the pinned builds and the published text of each court order. A browser cannot read the network's history archives; the same command with ",
      h("span", { class: "mono" }, "--history"),
      " does.",
    ),
  );
}

/** What went wrong, in full and in the open: failed, then skipped, then warnings. */
function named(r: CheckReport, only: (x: CheckItem) => boolean = () => true, short = false): Child {
  const c = countOf(r);
  const all = [...c.live.failed, ...c.archive.failed, ...c.skipped, ...c.live.warned, ...c.archive.warned].filter(only);
  return all.length ? h("ul", { class: "check-lines check-named" }, all.map((x) => checkRow(short ? shortLine(x) : x, x.verdict, null))) : null;
}

/** An error of a read for a visitor: without the RPC method it names first. */
const plain = (why: string): string => why.replace(/^[a-z][A-Za-z]+: /, "").replace(/^[a-z]/, (c) => c.toUpperCase()).replace(/\.$/, "");

export function mountCheck(body: HTMLElement, o: CheckViewOptions): CheckView {
  let running: Promise<void> | null = null;
  const button = h("button", { type: "button", class: "btn", onclick: () => (void start(), o.pressed?.()) }, "Check it now");
  const status = h("div", { class: "check-status", role: "status", "aria-live": "polite" }, h("p", null, "Your browser reads the key and every warrant of the reference instance from the Stellar testnet, and checks them here: no install, no account."));
  // Changes with every answer, so it is kept out of what a screen reader announces.
  const progress = h("p", { class: "check-progress", "aria-hidden": "true" });
  const rest = h("div", { class: "check-rest" });

  const start = (): Promise<void> => (running ??= once().finally(() => (running = null)));

  const once = async (): Promise<void> => {
    button.setAttribute("aria-disabled", "true");
    replace(button, "Checking...");
    replace(status, h("p", null, "Reading the testnet from your browser."));
    replace(progress);
    replace(rest);
    try {
      let r: CheckReport | null = null;
      let why = "";
      try {
        r = await o.run((n) => replace(progress, `${n} answers from the testnet so far`));
      } catch (err) {
        why = err instanceof Error ? err.message : String(err);
      }
      replace(progress);
      if (r) show(r);
      else offline(why, o.recorded());
    } finally {
      button.setAttribute("aria-disabled", "false");
      replace(button, "Check again");
    }
  };

  // The answer to the reference instance's one warning: an instance where nobody kept that role. What its own check says is added once this page has made it.
  const answerResult = h("span", null);
  const answer = h("p", { class: "check-why" }, "On ", h("a", { href: `#case-${NO_ADMIN}` }, "an instance recorded on Dec 28"), " the operator gave up that role after the key ceremony", answerResult, " (scripted guardians on one computer).");
  const answered = (results: DemoResult[]): void => {
    const r = results.find((x) => x.contract === NO_ADMIN)?.report;
    const c = r?.live ? countOf(r) : null;
    replace(answerResult, c && c.live.made > 0 && c.live.warned.length + c.archive.warned.length + c.live.failed.length + c.archive.failed.length === 0 ? "; its check has no warning" : null);
  };

  const show = (r: CheckReport): void => {
    const v = verdictOf(r);
    const c = countOf(r);
    const where = `ledger ${r.ledger}, ${utcOf(r.at)}`;
    const sources = c.archive.made === 0 && c.skipped.length === 0 ? `All ${c.live.made} read live from the testnet at ${where}, in ${(r.ms / 1000).toFixed(1)} s.` : `Read at ${where}, in ${(r.ms / 1000).toFixed(1)} s.`;
    replace(status, h("p", { class: `check-head tag-${v.tone}` }, v.head), v.more.map((m) => h("p", { class: "check-why" }, m)), c.live.warned.some(keyAtRisk) ? answer : null);
    replace(rest, named(r, (x) => !keyAtRisk(x)), list(r, [sources, ...v.notes])); // that warning is said in plain words above, and in full in the list
  };

  const offline = (why: string, r: CheckReport | null): void => {
    replace(
      status,
      h("p", { class: "check-head tag-warn" }, "The testnet could not be read just now."),
      h("p", null, `${plain(why)}. Nothing was checked against the network.${o.pressed ? " Press Check again to try once more." : ""}`),
      r ? h("p", null, `${verdictOf(r).head} That state was recorded on ${r.at.slice(0, 10)} at ledger ${r.ledger} and is kept in the repository. ${verdictOf(r).more.join(" ")}`) : h("p", null, "There is no recorded result to show either: the archive did not load."),
    );
    replace(rest, r ? [named(r), list(r, verdictOf(r).notes)] : null);
  };

  // Drawn once and refilled, so a list the visitor opened stays open while the others arrive.
  const demoText = h("div", null);
  const demoList = h("ul", { class: "demo-list" });
  const demoLabel = h("summary", null);
  const demoNotes = h("div", null);
  const demoAll = h("details", { class: "check-all" }, demoLabel, demoNotes, demoList);
  const demoBox = h("div", { class: "check-demos" });
  const demos = (results: DemoResult[], total: number, done: boolean): void => {
    const v = demosVerdict(results, total, done);
    answered(results);
    const open = results.map((r) => {
      const lines = r.report && named(r.report, (x) => x.verdict === "fail");
      return lines ? [h("p", { class: "demo-more" }, `In ${r.name}:`), lines] : null;
    });
    replace(demoText, h("p", { class: `demo-head tag-${v.tone}` }, v.head), v.more.map((m) => h("p", { class: "demo-more" }, m)), open);
    replace(demoLabel, "See each demonstration's result");
    replace(demoNotes, v.notes.map((m) => h("p", { class: "demo-more" }, m)));
    replace(
      demoList,
      results.map((r) => h("li", { class: "demo-result" }, h("a", { href: `#case-${r.contract}` }, r.name), `: ${demoLine(r)}.`, r.report ? named(r.report, undefined, true) : null)),
    );
    replace(demoBox, demoText, results.length ? demoAll : null);
  };

  replace(body, h("p", { class: "check-ask" }, button), status, progress, rest, demoBox);
  return { start, settled: () => running ?? Promise.resolve(), demos };
}
