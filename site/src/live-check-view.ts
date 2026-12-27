/**
 * The control at the top of the page (live-check.ts makes the checks): one
 * button, the count in a sentence, every failed or skipped check named next
 * to it, and the whole list one click away. Before it is pressed it claims
 * nothing; with no network it says so and shows the recorded result, dated.
 */

import { countOf, verdictOf, type CheckItem, type CheckReport } from "./live-check.js";
import { h, replace, type Child } from "./dom.js";
import { checkRow } from "./render.js";

export interface CheckViewOptions {
  /** Reads the testnet and makes the checks; rejects when it cannot be read. */
  run: (onAnswer: (answers: number) => void) => Promise<CheckReport>;
  /** The same checks on the archived state, or null when the page has no archive. */
  recorded: () => CheckReport | null;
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

function list(r: CheckReport): HTMLElement {
  const n = r.groups.flatMap((g) => g.items).filter(counted).length;
  return h(
    "details",
    { class: "check-all" },
    h("summary", null, `See the ${n} checks one by one`),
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
function named(r: CheckReport): Child {
  const c = countOf(r);
  const all = [...c.live.failed, ...c.archive.failed, ...c.skipped, ...c.live.warned, ...c.archive.warned];
  return all.length ? h("ul", { class: "check-lines check-named" }, all.map((x) => checkRow(x, x.verdict, null))) : null;
}

export function mountCheck(body: HTMLElement, o: CheckViewOptions): void {
  let running = false;
  const button = h("button", { type: "button", class: "btn", onclick: () => void start() }, "Check it now");
  const status = h("div", { class: "check-status", role: "status", "aria-live": "polite" }, h("p", null, "Your browser reads the key and every warrant of the reference instance from the Stellar testnet, and checks them here: no install, no account."));
  // Changes with every answer, so it is kept out of what a screen reader announces.
  const progress = h("p", { class: "check-progress", "aria-hidden": "true" });
  const rest = h("div", { class: "check-rest" });

  const start = async (): Promise<void> => {
    if (running) return;
    running = true;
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
      running = false;
      button.setAttribute("aria-disabled", "false");
      replace(button, "Check again");
    }
  };

  const show = (r: CheckReport): void => {
    const v = verdictOf(r);
    const c = countOf(r);
    const where = `ledger ${r.ledger}, ${utcOf(r.at)}`;
    const sources = c.archive.made === 0 && c.skipped.length === 0 ? `All ${c.live.made} read live from the testnet at ${where}, in ${(r.ms / 1000).toFixed(1)} s.` : `Read at ${where}, in ${(r.ms / 1000).toFixed(1)} s.`;
    replace(status, h("p", { class: `check-head tag-${v.tone}` }, v.head), v.more.map((m) => h("p", null, m)), h("p", { class: "check-when" }, sources));
    replace(rest, named(r), list(r));
  };

  const offline = (why: string, r: CheckReport | null): void => {
    replace(
      status,
      h("p", { class: "check-head tag-warn" }, "The testnet could not be read just now."),
      h("p", null, `${why.replace(/\.$/, "")}. Nothing was checked against the network.`),
      r ? h("p", null, `${verdictOf(r).head} That state was recorded on ${r.at.slice(0, 10)} at ledger ${r.ledger} and is kept in the repository.`) : h("p", null, "There is no recorded result to show either: the archive did not load."),
    );
    replace(rest, r ? [named(r), list(r)] : null);
  };

  replace(body, h("p", { class: "check-ask" }, button), status, progress, rest);
}
