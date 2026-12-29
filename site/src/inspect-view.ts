/**
 * The page's "Check any confidential token": the address of a token, and in
 * one sentence who can replace the auditor key that reads its transfers. The
 * verdict is the one of npm run inspect, word for word (inspect.ts).
 */

import { cannotSign, type Inspection } from "../../packages/tools/src/inspect.js";

import { h, replace, type Child } from "./dom.js";
import { inspect } from "./inspect.js";
import { onceEach } from "./live-check.js";
import type { Rpc } from "./rpc.js";
import { explorerAccount, explorerContract } from "./runs.js";
import { isAccountId, isContractId } from "./xdr.js";

/** Two tokens of this repository: reference/three-people.json, and reference/checked.json, whose operator still administers the registry. */
export const EXAMPLES = [
  { label: "Try a key three people hold", token: "CC73TZ2FUUNRK3ONEIXNTICNTODEIS6K6JZLXVMGCFKAGVYRQ6VTV7DX" },
  { label: "Try a demo token of ours", token: "CABV7N2ATSCQUTLPJOBIKZN2ROD6YX6W7LDOT2QEPCWOIXBWCXWMTPWR" },
] as const;

const link = (id: string): Child => h("a", { class: "addr", href: id.startsWith("G") ? explorerAccount(id) : explorerContract(id), rel: "noopener", target: "_blank" }, h("span", { class: "mono" }, id));
/** A sentence of the command, with each address in it as a link. */
const linked = (text: string): Child[] => text.split(/\b([CG][A-Z2-7]{55})\b/).map((part, i) => (i % 2 ? link(part) : part));
const sentence = (text: string): Child[] => linked(`${text[0]!.toUpperCase()}${text.slice(1)}.`);

const TONE: Record<Inspection["verdict"]["kind"], string> = { accounts: "tag-warn", anyone: "tag-warn", contracts: "tag-ok", nobody: "tag-ok", unknown: "tag-neutral", "not-a-token": "tag-neutral" };

const links = (xs: string[], note: (x: string) => Child = () => null): Child => (xs.length ? xs.map((x, i) => [i ? ", " : null, link(x), note(x)]) : "nobody");

function facts(r: Inspection): Child[] {
  const asof = h("p", { class: "holder-asof" }, `Read from the testnet by your browser at ledger ${r.ledger}.`, r.keys.length ? " A replaced key reads the transfers made after the change; earlier ones stay readable with the key they were made under." : null);
  const mute = (a: string): Child => (cannotSign(r.holders.find((x) => x.address === a)?.signers) !== null ? " (cannot sign now)" : null);
  if (r.recognised !== "yes") return [h("p", { class: "holder-unknown" }, sentence(r.how)), asof];
  return [
    r.registry ? h("p", { class: "holder-unknown" }, "Its auditor registry is ", link(r.registry), ".") : null,
    asof,
    r.keys.length
      ? h(
          "details",
          { class: "check-all" },
          h("summary", null, r.keys.length === 1 ? "See the key and who can replace it" : `See the ${r.keys.length} keys and who can replace each`),
          h("ul", { class: "demo-list" }, r.keys.map((k) => h("li", { class: "demo-result" }, `Auditor id ${k.id}, key `, h("span", { class: "mono" }, `${k.key.slice(0, 16)}...`), ": ", links(k.writers, mute), k.spent.length ? ["; already written once by ", links(k.spent)] : null, "."))),
        )
      : null,
  ];
}

/** `rpc`: a new one for each question, with its own time limit; null when the page has no network to ask. */
export function mountInspect(body: HTMLElement, rpc: (() => Rpc) | null): { settled: () => Promise<void> } {
  let last = 0;
  let running: Promise<void> = Promise.resolve();
  const input = h("input", { id: "inspect-token", name: "token", type: "text", class: "mono", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", "aria-describedby": "inspect-hint" }) as HTMLInputElement;
  const status = h("p", { id: "inspect-status", class: "holder-status", role: "status", "aria-live": "polite" });
  const answer = h("div", { id: "inspect-answer" });
  const say = (tone: string | null, ...text: Child[]) => replace(status, h("span", { class: tone }, text));

  const ask = async (): Promise<void> => {
    const mine = (last += 1);
    const token = input.value.trim().toUpperCase();
    const valid = isContractId(token);
    input.setAttribute("aria-invalid", String(!valid));
    replace(answer);
    if (!valid) return say(null, isAccountId(token) ? "This is an account. A token is a contract, and its address starts with C." : "This is not a token's address: it has 56 characters, starts with C, and its last characters check the others.");
    if (!rpc) return say(null, "This page was opened without the network, so it cannot read a token.");
    say(null, "Reading the testnet...");
    let r: Inspection;
    try {
      r = await inspect(onceEach(rpc()), token);
    } catch {
      if (mine === last) say("tag-warn", "The testnet did not give a full answer, so nothing is said about this token. Try again in a minute.");
      return;
    }
    // Another address was asked for while this one was read.
    if (mine !== last) return;
    say(TONE[r.verdict.kind], sentence(r.verdict.text));
    replace(answer, facts(r));
  };
  const start = () => void (running = ask());

  replace(
    body,
    h(
      "form",
      { class: "holder-form", novalidate: true, onsubmit: (ev) => {
        ev.preventDefault();
        start();
      } },
      h("label", { for: "inspect-token" }, "Token address"),
      h(
        "div",
        { class: "holder-ask" },
        input,
        h("button", { type: "submit", class: "btn" }, "Check it"),
        EXAMPLES.map((x) => h("button", { type: "button", class: "btn btn-quiet", onclick: () => {
          input.value = x.token;
          start();
        } }, x.label)),
      ),
      h("p", { id: "inspect-hint", class: "holder-hint" }, "56 characters, starting with C. Your browser asks the Stellar testnet's public RPC about this address, and nobody else."),
    ),
    status,
    answer,
  );
  return { settled: () => running };
}
