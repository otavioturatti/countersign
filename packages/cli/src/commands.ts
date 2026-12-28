/**
 * What each subcommand of npm run authority, operator and cosign accepts.
 * parseCommandLine refuses the rest, before anything is read or sent
 * (packages/tools/test/unknown-options.test.ts checks the help, the documents
 * and the scripts of this repository against these lists).
 */

import type { Known } from "./args.js";
import { DEPLOY_FLAGS, DEPLOY_OPTIONS } from "./deploy-plan.js";

/** A joint account's hand-off, on the subcommands that send as the authority. */
const HANDOFF = ["handoff", "handoff-for"];

export const AUTHORITY: Known = {
  npm: "authority",
  commands: {
    init: { values: ["label"] },
    register: { flags: ["record"], values: HANDOFF },
    // sunset: refused by the command itself, which says why.
    open: { flags: ["record", "ordinary"], values: ["tx", "legal", "legal-file", "notice", "expires", "sunset", ...HANDOFF] },
    request: { flags: ["record", "ordinary", "dry-run", "partial"], values: ["account", "from", "until", "legal", "legal-file", "notice", "expires", "resume", ...HANDOFF] },
    extend: { flags: ["record"], values: ["notice", "order", "order-file", ...HANDOFF], words: 1 },
    result: { words: 1 },
    publish: { flags: ["record", "unapproved"], values: HANDOFF, words: 1 },
    joint: { values: ["cosigner", "threshold"] },
    status: { words: 1 },
  },
};

export const OPERATOR: Known = {
  npm: "operator",
  commands: {
    init: { values: ["import-secret-env"] },
    deploy: { flags: [...DEPLOY_FLAGS], values: DEPLOY_OPTIONS.filter((o) => !(DEPLOY_FLAGS as readonly string[]).includes(o)) },
    bind: {},
    grant: { values: ["instance"] },
    renounce: { values: ["confirm", "instance"] },
    "finalize-key": {},
    "flag-late": { words: 1 },
    challenge: { words: 1 },
    "update-guardians": { values: ["cards", "out"] },
    status: {},
  },
};

/** cosign's first word is `init` or a file. */
export const COSIGN: Known = { npm: "cosign", commands: {}, any: { flags: ["show", "yes"], values: ["identity"] } };
