/**
 * The page's "Open one transfer yourself" (site/src/trial.ts runs it): the
 * visitor names a transfer as the court, approves as two guardians, sees it
 * open, and tries the same two parts on the others. As a guardian the visitor
 * can also send a wrong part. Every number shown comes from a decryption the
 * page just did, and every refusal from the check of the part.
 */

import { h, replace, type Child } from "./dom.js";
import { drawSeal, type Part } from "./render.js";
import { REAL_WARRANT, RUNS } from "./runs.js";
import { newTrial, type Attempt, type Cheat, type CheatAnswer, type Movement, type Trial } from "./trial.js";

const PEOPLE = [["Ana", "Bruno"], ["Clara", "Davi"], ["Elisa", "Fabio"], ["Gil", "Helena"]] as const;
const WHO = { 1: "Law firm", 2: "Audit firm", 3: "University lab" } as const;
const UNIT = 10_000_000n;

/** Four transfers with amounts drawn at random, whole hundredths, always within the sender's balance. */
export function randomMovements(): Movement[] {
  const pick = (max: number) => BigInt(crypto.getRandomValues(new Uint32Array(1))[0]! % max);
  return PEOPLE.map(([from, to]) => {
    const amount = (1_000n + pick(500_000)) * (UNIT / 100n);
    return { from, to, amount, before: amount + (1_000n + pick(900_000)) * (UNIT / 100n) };
  });
}

/** 12500000000n is 1,250.00: at least two decimals, more only when the amount has them. */
export function shares(x: bigint): string {
  const whole = (x / UNIT).toString().replace(/\B(?=(\d{3})+$)/g, ",");
  return `${whole}.${(x % UNIT).toString().padStart(7, "0").replace(/0{1,5}$/, "")}`;
}

/** From the rehearsal to the chain: the warrant in which two people did the same on the testnet. */
const onChain = (): Child => {
  const { contract, id, guardians } = REAL_WARRANT;
  return h("p", { class: "try-real" }, `This was a rehearsal. On the testnet, guardians ${guardians.join(" and ")} of the reference instance, two of the three people who hold its key, each delivered a part, and those parts opened one transfer: `, h("a", { href: `#w-${contract}-${id}` }, h("span", { class: "nowrap" }, `see warrant ${id}`)), ".");
};

/** The run whose case file tells of a wrong part the contract refused; the top of the page links to it too. */
const REFUSED = RUNS.find((r) => r.refusedCase)!.contract;

/** What the check answered to a wrong part. "Refused" is written only when it said no. */
const cheatAnswer = (g: number, named: number, a: CheatAnswer): Child => {
  if (a.accepted) return h("p", null, h("strong", null, "Accepted."), " The check let this wrong part through, which should never happen: please report it. The page did not keep the part.");
  return [
    h(
      "p",
      null,
      h("strong", null, "Refused."),
      a.madeFor === null
        ? ` Guardian ${g} made this part from a random number, not from its share, so the proof does not match guardian ${g}'s public key.`
        : ` Guardian ${g} sent its true part for transfer ${a.madeFor + 1}. The proof holds for that transfer, not for transfer ${named + 1}, the one the warrant names.`,
      ` Nothing was kept, and guardian ${g} can still approve.`,
    ),
    h("p", null, "Your browser ran this check. On a checked warrant, the contract runs its own when a guardian posts a part: ", h("a", { href: `#refused-${REFUSED}` }, "see it refuse one on the testnet"), "."),
  ];
};

export function mountTrial(body: HTMLElement, make: () => Trial = () => newTrial(randomMovements()), defer: (f: () => void) => void = (f) => f()): void {
  let trial: Trial;
  let opened: Attempt = { ok: false };
  let others: Map<number, Attempt> | null = null;
  let cheated: HTMLElement | null = null;

  const start = (focus: boolean) => {
    replace(body, h("p", { class: "try-wait" }, "Making a key among three guardians and encrypting four transfers, in your browser..."));
    defer(() => {
      opened = { ok: false };
      others = null;
      cheated = null;
      try {
        trial = make();
      } catch (err) {
        replace(body, h("p", { class: "try-wait" }, `This part could not run in this browser (${err instanceof Error ? err.message : String(err)}). The register below does not need it.`));
        return;
      }
      draw(focus);
    });
  };

  const act = (f: () => void) => () => {
    cheated = null;
    f();
    draw(true);
  };

  const row = (t: Trial["transfers"][number], i: number): Child => {
    const named = trial.named();
    const result = named === i ? opened : others?.get(i);
    const amount: Child = result?.ok
      ? h("strong", { class: "try-open" }, shares(result.amount))
      : result && others
        ? h("span", { class: "try-still" }, "Still closed")
        : h("span", { class: "try-sealed mono", title: "The encrypted amount" }, `${t.sealed.slice(0, 12)}...`);
    return h(
      "li",
      { class: `try-row${named === i ? " is-named" : ""}` },
      h("span", { class: "try-no" }, i + 1),
      h("span", { class: "try-who" }, `${t.from} to ${t.to}`),
      h("span", { class: "try-amount" }, amount),
      h("span", { class: "try-pick" }, named === null ? h("button", { type: "button", class: "btn", "aria-label": `Name transfer ${i + 1}, ${t.from} to ${t.to}, in the warrant`, onclick: act(() => trial.name(i)) }, "Name it") : named === i ? "Named in the warrant" : null),
    );
  };

  const seal = (): Element => {
    const done = trial.delivered();
    const parts: Part[] = [1, 2, 3].map((g) => {
      const name = `Guardian ${g}`;
      if (done.includes(g)) return { look: "filled", lines: [name, "part delivered"] };
      return opened.ok ? { look: "hollow", lines: [name, "not needed"] } : { look: "waiting", lines: [name, trial.named() === null ? "holds a share" : "no part yet"] };
    });
    return drawSeal("try-seal", `${done.length} of the 2 parts needed have been delivered.`, parts, false, "seal-still");
  };

  /** Optional, under the honest buttons: the next guardian that has not approved sends a wrong part. */
  const cheats = (named: number): Child => {
    const g = [1, 2, 3].find((i) => !trial.delivered().includes(i))!;
    const button = (how: Cheat, label: string) =>
      h("button", { type: "button", class: "btn btn-quiet", onclick: act(() => {
        const a = trial.cheat(g, how);
        cheated = h("div", { class: `try-answer${a.accepted ? "" : " is-refused"}`, tabindex: "-1" }, cheatAnswer(g, named, a));
      }) }, label);
    return h(
      "div",
      { class: "try-cheat" },
      h("h4", null, "Or try to cheat"),
      h("p", null, `As guardian ${g}, send a wrong part. It goes through the same check as an honest one.`),
      h("div", { class: "try-actions" }, button("other", "Send the part of another transfer"), button("invented", "Make a part up")),
      cheated,
    );
  };

  const guide = (): Child[] => {
    const named = trial.named();
    if (named === null) {
      return [h("h3", null, "Step 1 of 3: you are the court"), h("p", null, "Name one transfer. The public sees who paid whom, never the amount: the grey code is the amount, encrypted.")];
    }
    const done = trial.delivered();
    if (!opened.ok) {
      return [
        h("h3", null, "Step 2 of 3: you are the guardians"),
        done.length === 0
          ? h("p", null, `The warrant names transfer ${named + 1}. Each guardian holds one share of the key. Approve as any two.`)
          : h("p", null, `Guardian ${done[0]}'s part arrived and its proof checks. Alone it opens nothing: the page just tried, and the result does not match the transfer. Approve as one more.`),
        h(
          "div",
          { class: "try-actions try-votes" },
          ([1, 2, 3] as const).map((g) =>
            h(
              "button",
              { type: "button", class: "btn", disabled: done.includes(g), "aria-label": `Approve as guardian ${g}, the ${WHO[g].toLowerCase()}`, onclick: act(() => {
                if (trial.deliver(g)) opened = trial.attempt(named);
              }) },
              done.includes(g) ? "Approved" : "Approve",
              h("small", null, `Guardian ${g}, ${WHO[g].toLowerCase()}`),
            ),
          ),
        ),
        cheats(named),
      ];
    }
    const t = trial.transfers[named]!;
    const again = h("button", { type: "button", class: others ? "btn" : "btn btn-quiet", onclick: () => start(true) }, "Start again with new amounts");
    const result = h("p", null, `Transfer ${named + 1} is open: `, h("strong", null, `${shares(opened.amount)} shares`), `, and ${t.from}'s balance right after it, ${shares(opened.balance)}. The amount matches the commitment inside the transfer.`);
    if (!others) {
      return [
        h("h3", null, "Step 3 of 3: the court has its answer"),
        result,
        onChain(),
        h(
          "div",
          { class: "try-actions" },
          h("button", { type: "button", class: "btn", onclick: act(() => {
            others = new Map(trial.transfers.map((_, i) => [i, trial.attempt(i)] as const).filter(([i]) => i !== named));
          }) }, "Try the other transfers with the same two parts"),
          again,
        ),
      ];
    }
    return [
      h("h3", null, "The others stay closed"),
      result,
      h("p", null, "The page tried the same two parts on the other three, and none matched. A part works for one transfer only."),
      h("p", null, "Two guardians who agree to cheat could make parts for the others: no 2 of 3 key prevents that. On the chain, a published delivery that goes beyond its warrant is ", h("a", { href: "#docket" }, "recorded as a violation"), "."),
      onChain(),
      h("div", { class: "try-actions" }, again),
    ];
  };

  const draw = (focus: boolean) => {
    const steps = h("div", { class: "try-guide", role: "status", tabindex: "-1" }, guide());
    replace(
      body,
      h(
        "div",
        { class: "try-grid" },
        h("ol", { class: "try-list", "aria-label": "Four made-up transfers of a fund's shares" }, trial.transfers.map(row)),
        h("div", { class: "try-desk" }, seal(), steps),
      ),
    );
    // Every step redraws the section: keyboard and screen reader users land on the new instructions, not at the top of the page.
    // After a cheat the news is the answer, at the end of them.
    if (focus) {
      const news = cheated ?? steps;
      news.focus?.({ preventScroll: true });
      // On a phone the instructions sit below the list: bring them into view, only when they are not.
      news.scrollIntoView?.({ block: "nearest" });
    }
  };

  start(false);
}
