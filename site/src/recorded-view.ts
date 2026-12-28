/**
 * Three sections drawn from committed records, not from the archive or the
 * live testnet: the attacks the contract refused
 * (contracts/warrant/evidence/testnet-attacks.json), the run of the joint
 * accounts (reference/joint-testnet.json), the request by account and period
 * (contracts/warrant/evidence/testnet-request-dec27.json) and the public run on
 * three machines (reference/machines-testnet.json). In the bundle the files are
 * cut to the fields used here (recorded.ts).
 */

import attacksFile from "../../contracts/warrant/evidence/testnet-attacks.json" with { type: "json" };
import requestFile from "../../contracts/warrant/evidence/testnet-request-dec27.json" with { type: "json" };
import jointFile from "../../reference/joint-testnet.json" with { type: "json" };
import machinesFile from "../../reference/machines-testnet.json" with { type: "json" };

import { h, type Child } from "./dom.js";
import type { AttacksShown, JointShown, MachinesShown, RequestRecord } from "./recorded.js";
import { account, tx } from "./render.js";
import { explorerContract, explorerTx } from "./runs.js";

const attacks: AttacksShown = attacksFile;
const joint: JointShown = jointFile;
const request: RequestRecord = requestFile;
const publicRun: MachinesShown = machinesFile;

/** The attacks by the moment of a warrant's life they strike at; a test checks that each recorded attack is in one group. */
const ATTACK_GROUPS: { title: string; ids: string[] }[] = [
  { title: "Making the key", ids: ["ceremony-repeat", "ceremony-copy"] },
  { title: "Asking without standing", ids: ["unknown-court", "unendorsed-court"] },
  { title: "Voting and delivering", ids: ["outsider-votes", "vote-twice", "deliver-unapproved", "deliver-without-vote", "deliver-twice"] },
  { title: "Before the notice date", ids: ["reveal-early", "publish-early", "point-before-reveal"] },
  { title: "Posting a part the contract checks", ids: ["part-altered-proof", "part-of-another-guardian", "part-of-another-slot", "part-of-another-share", "part-repeated", "part-without-vote", "bundle-instead-of-parts", "part-after-reveal"] },
  { title: "Revealing another scope", ids: ["scope-other-salt", "scope-other-transfer", "scope-too-large"] },
  { title: "After a violation", ids: ["hide-smuggled-item", "suspended-votes"] },
  { title: "Replacing a guardian", ids: ["seat-without-vote", "deal-other-key"] },
];

const day = (iso: string): Child => h("time", { class: "nowrap", datetime: iso }, iso.slice(0, 10));
const contractLink = (id: string, label: string): Child => h("a", { href: explorerContract(id), rel: "noopener", target: "_blank", title: id }, label);

export function renderAttacks(): HTMLElement {
  return h(
    "div",
    { class: "register-box" },
    h("div", { class: "attack-head", "aria-hidden": "true" }, h("span", null, "What was tried"), h("span", null, "The contract's answer"), h("span", null, "Transaction")),
    ATTACK_GROUPS.map((g, i) =>
      h(
        "section",
        { class: "attack-group", "aria-labelledby": `attack-group-${i}` },
        h("h3", { id: `attack-group-${i}` }, g.title),
        h(
          "ul",
          { class: "attack-list" },
          attacks.attacks
            .filter((a) => g.ids.includes(a.id))
            .map((a) =>
              h(
                "li",
                { class: "attack" },
                h("span", { class: "attack-what" }, a.what),
                h("span", { class: "attack-answer" }, h("span", { class: "mono" }, a.expected.name), ` (${a.onChain.code})`),
                tx(a.hash, undefined, `failed. ${a.what}`),
              ),
            ),
        ),
      ),
    ),
    h("p", { class: "attack-foot" }, "All on ", day(attacks.run), ", against ", contractLink(attacks.contract, "one instance made for the run"), `. In the same run ${attacks.honest.length} honest transactions succeeded, so it was not refusing everything.`),
  );
}

type Who = "authority" | "organisation";

/** Whose signatures each attempt carried; a test reads them back from the recorded envelopes. */
export const JOINT_SIGNERS: Record<Who, { refused: string[]; accepted: string[] }> = {
  authority: { refused: ["requester"], accepted: ["requester", "court"] },
  organisation: { refused: ["officer 1"], accepted: ["officer 1", "officer 2"] },
};

/** The keys that sign for an account, by name, in the record's own words. */
function signersOf(a: JointShown[Who]): string[] {
  const names: Record<string, string | undefined> = a.names;
  const keys = [...(a.masterWeight > 0 ? [a.account] : []), ...a.signers.filter((s) => s.weight > 0).map((s) => s.key)];
  const named = keys.map((k) => (names[k] ?? k).replace(/ \(.*\)$/, ""));
  return a.masterWeight > 0 ? named : named.sort();
}

function attempt(who: Who, signed: string[], what: string, outcome: Child): HTMLElement {
  const a = joint[who];
  return h(
    "li",
    { class: "attempt" },
    h("span", { class: "dots", "aria-hidden": "true" }, signersOf(a).map((n) => h("span", { class: `dot dot-${signed.includes(n) ? "approved" : "none"}`, title: `${n}: ${signed.includes(n) ? "signed" : "did not sign"}` }))),
    h("div", null, h("p", { class: "attempt-what" }, what), h("p", { class: "attempt-count" }, `${signed.length} of the ${a.thresholds.medium} signatures needed`), h("p", { class: "attempt-outcome" }, outcome)),
  );
}

function panel(who: Who, title: string, rule: string, refusedWhat: string, accepted: { what: string; outcome: string; hash: string }): HTMLElement {
  const a = joint[who];
  const no = joint.refused.find((x) => x.account === who);
  return h(
    "section",
    { class: `joint-panel joint-${who}`, "aria-labelledby": `joint-${who}-title` },
    h("h3", { id: `joint-${who}-title` }, title),
    h("p", { class: "joint-rule" }, rule),
    h("p", { class: "joint-account" }, "Read its signers and thresholds: ", account(a.account, "account"), ", set in ", tx(a.setupTx, undefined, `sets the signers of the ${who}'s account`)),
    h(
      "ul",
      { class: "attempts" },
      no ? attempt(who, JOINT_SIGNERS[who].refused, refusedWhat, [h("span", { class: "tag tag-bad" }, "Refused by the network"), ` with ${no.code}. It entered no ledger.`]) : null,
      attempt(who, JOINT_SIGNERS[who].accepted, accepted.what, [h("span", { class: "tag tag-ok" }, "Accepted"), `: ${accepted.outcome} `, tx(accepted.hash, undefined, accepted.what)]),
    ),
  );
}

export function renderJoint(): HTMLElement {
  const { warrant: w, organisation, separate } = joint;
  return h(
    "div",
    { class: "register-box" },
    h(
      "div",
      { class: "joint-grid" },
      panel("authority", "The authority: two keys to ask", "One account with two keys, a requester's and a court's. It needs both.", "The requester alone asks to open a warrant.", {
        what: "The requester and the court both sign.",
        outcome: `warrant ${w.id} was opened.`,
        hash: w.openTx,
      }),
      panel("organisation", `Guardian ${organisation.seat}: two officers to answer`, "An organisation's account with three officers' keys. It needs any two; its own key signs nothing.", "Officer 1 alone approves a warrant.", {
        what: `Officers 1 and 2 approve warrant ${w.id}.`,
        outcome: `guardian ${organisation.seat}'s vote was counted.`,
        hash: w.organisationApproveTx,
      }),
    ),
    h("p", { class: "attack-foot" }, "A filled dot is a key that signed. Recorded on ", day(joint.recordedAt), ", on ", contractLink(joint.contract, "an instance made for the run"), "."),
    h(
      "p",
      { class: "joint-separate" },
      "In a second run, on ",
      day(separate.recordedAt),
      " and on ",
      contractLink(separate.contract, "another instance"),
      ", the requester and the court signed every call the authority made to the contract (register, open, extend, publish) in separate processes, each holding only its own key, passing a file between them. Both processes ran on one computer. The request it opened: ",
      tx(separate.warrant.openTx, undefined, "the requester and the court open a warrant from separate processes"),
      ".",
    ),
  );
}

/** One request by account and period: its two warrants, and the one that left a transfer out. */
export function renderRequest(): HTMLElement {
  const { account: who, from, until } = request.request;
  const when = (t: string): Child => h("time", { class: "nowrap", datetime: t }, t.replace("T", " ").replace("Z", " UTC"));
  const named = request.transfers.list.filter((t) => t.named).length;
  const row = (id: number, what: string, verdict: Child) => {
    const opened = request.transactions.find((t) => t.what.startsWith(`warrant ${id} opened`))!;
    return h("li", { class: "attack" }, h("span", { class: "attack-what" }, `Warrant ${id}: ${what}`), h("span", null, verdict), tx(opened.hash, undefined, `opens warrant ${id}`));
  };
  const part = (id: number) => {
    const n = Number(/, (\d+) event/.exec(request.transactions.find((t) => t.what.startsWith(`warrant ${id} opened`))!.what)![1]);
    return row(id, `part ${id} of 2, ${n} transfer${n === 1 ? "" : "s"}.`, h("span", { class: "tag tag-ok" }, "Opened by two guardians"));
  };
  return h(
    "div",
    { class: "register-box" },
    h("p", { class: "request-asked" }, "Asked: every transfer of ", account(who, "one account"), " from ", when(from), " until ", when(until), "."),
    h("section", { class: "attack-group", "aria-labelledby": "request-parts" }, h("h3", { id: "request-parts" }, "The request"), h("ul", { class: "attack-list" }, part(1), part(2))),
    h(
      "section",
      { class: "attack-group", "aria-labelledby": "request-short" },
      h("h3", { id: "request-short" }, "One that hid a transfer"),
      h("ul", { class: "attack-list" }, row(3, "the same question, but its list left one transfer out.", h("span", { class: "tag tag-neutral" }, "Refused by two guardians"))),
    ),
    h("p", { class: "attack-foot" }, h("strong", null, `Warrants 1 and 2 together name exactly the ${named} transfers the network shows for this account in this period`), `, each once. The run made ${request.transfers.count}; the other ${request.transfers.count - named} were of other accounts or outside the period. Recorded on `, day(request.date), ", on ", contractLink(request.contract, "an instance made for the run"), "."),
  );
}

/** Stroops as XLM: 175000000 is 17.5. */
const xlm = (stroops: string): string => String(Number(stroops) / 1e7);
const pageLink = (href: string, label: string, context?: string): Child => h("a", { href, rel: "noopener", target: "_blank", ...(context ? { "aria-label": `${label}: ${context}` } : {}) }, label);

export function renderMachines(): HTMLElement {
  const { contract, machines: m } = publicRun;
  const job = (name: string) => m.run.jobs.find((j) => j.name === name)!.url;
  const deliveries = (address: string) => m.transactions.filter((t) => /^deliver(_item)?$/.test(t.fn) && t.source === address);
  const delivery = (address: string) => deliveries(address).at(-1);
  const answered = m.systems.filter((s) => delivery(s.address)).map((s) => s.index);
  return h(
    "div",
    { class: "register-box" },
    h("div", { class: "machine-head", "aria-hidden": "true" }, h("span", null, "Machine"), h("span", null, "Account it made"), h("span", null, `Warrant ${m.warrant}`), h("span", null, "Job log")),
    h(
      "ul",
      { class: "machine-list" },
      m.systems.map((s) => {
        const [system, image] = s.os.split(" image ");
        const sent = delivery(s.address);
        return h(
          "li",
          { class: "machine" },
          h("div", null, h("h3", null, system), h("p", { class: "machine-image" }, `Guardian ${s.index}${image ? `, image ${image}` : ""}`)),
          h("p", { class: "machine-account" }, account(s.address)),
          h("p", { class: "machine-answer" }, sent ? [h("span", { class: "tag tag-ok" }, "Approved and delivered"), " ", tx(sent.hash, undefined, `guardian ${s.index} completes its delivery`), sent.fn === "deliver_item" ? h("span", { class: "machine-image" }, ` last of its ${deliveries(s.address).length} parts, each verified by the contract when posted`) : null] : "Did not answer: two of three are enough"),
          h("p", { class: "machine-log" }, pageLink(job(`guardian ${s.index}`), "Job log", `guardian ${s.index}, ${system}`)),
        );
      }),
    ),
    h(
      "p",
      { class: "machine-opened" },
      `With the parts of guardians ${answered.join(" and ")} the authority opened ${xlm(m.opened.amount)} XLM. The sender's own wallet says it sent ${xlm(m.opened.walletAmount)} XLM. `,
      pageLink(explorerTx(m.opened.transfer), "The transfer", "the confidential transfer the warrant names"),
      " on chain shows no amount.",
    ),
    h("p", { class: "attack-foot" }, "Run on ", day(m.finishedAt), ", on ", contractLink(contract, "an instance made for the run"), ". On GitHub: ", pageLink(m.run.url, "the whole run"), ", ", pageLink(job("coordinator and authority"), "the coordinator and authority's log"), " and ", pageLink(job("verify"), "the check that followed"), "."),
  );
}
