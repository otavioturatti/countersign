/**
 * npm run cosign -- <file>: the second signature of a joint account, on its
 * own computer.
 *
 *   npm run cosign -- init [--identity <folder>]        make this party's key
 *   npm run cosign -- <file> [--identity <folder|file>] show the call, ask, sign, and send it
 *                     [--show] [--yes]
 *
 * The file comes from `npm run authority -- <command> --handoff <file>`. What
 * is shown is read from the transaction inside it, never from its note. A new
 * warrant and an extension commit to their transfers and order by hash: the
 * file carries both with their salts, the hashes are recomputed here
 * (committedLines), and a file whose list or order is not what the call
 * commits to, or that carries none, is not signed.
 */

import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Keypair } from "@stellar/stellar-sdk";
import {
  addSignature,
  cosignFileText,
  describeCall,
  errorMessage,
  explorerTx,
  instancePath,
  loadInstance,
  parseCosignFile,
  parseCosignSealed,
  readAccountSigners,
  rpcServer,
  signedBy,
  submitCosigned,
  waitForCosigned,
  type AccountSigners,
  type CosignCall,
  type CosignSealed,
  type HandOff,
  type TxPort,
} from "@warrant/chain";

import { MAX_ITEMS, fromHex, publishedOrderMatches, scopeHash, statementIn, toHex, utcText, wrongPoints } from "@warrant/core";

import { terminalText } from "../../guardian/src/ui.js";
import { one, parseCommandLine } from "./args.js";
import { readSecretJson, warrantHome, writeSecretJson } from "./store.js";

export const HANDOFF_LIMITS = `Limits of a hand-off:
  - The transaction holds the account's next sequence number: any other transaction the
    account sends meanwhile makes the file useless, and the command must be run again.
  - Its resources and fee were simulated when the file was made. If the contract's state
    changes before it is sent, it can fail in a ledger: the fee is paid, the sequence
    number is used, and the command must be run again.
  - It has a time bound (--handoff-for, 1 hour by default). After it the network refuses it.
  - For open, the notice and expiry dates are fixed when the file is made: choose them
    longer than the hand-off.`;

const HELP = `Countersign co-signing (testnet only): the other signature of a joint account
  npm run cosign -- init [--identity <folder>]
                        make this party's key, in <folder>/cosigner.json (default: WARRANT_HOME or
                        ~/.warrant, mode 600), and print its public half. The key needs no funded account
  npm run cosign -- <file> [--identity <folder or JSON file with stellarSecret>] [--show] [--yes]
                        show what the transaction does, ask, add this signature and send it;
                        --show stops before signing, --yes answers the question
With more signatures still needed, the file is updated for the next party. It holds no secret key.
A call that opens a warrant or asks for an extension holds only the hashes of its transfers and of
its order: the file carries both with their salts, this command recomputes the hashes, shows the
transfers and the order, and refuses to sign when they are not what the call commits to or when the
file does not carry them. They are sealed on chain until the notice date: send the file by a
private channel, and delete it afterwards. The account and the period of a request are what its
order says: the guardians hold them against the network, this command does not.
${HANDOFF_LIMITS}`;

type Say = (line: string) => void;

/**
 * What a call that commits by hash does, in words: its transfers and its
 * order, recomputed from what the file carries. Throws when they are not what
 * the call commits to; null when the file does not carry them; no lines for a
 * call that hides nothing.
 */
export function committedLines(call: CosignCall, sealed: CosignSealed | null): string[] | null {
  const checked = call.method === "open_checked_warrant";
  const opens = checked || call.method === "open_warrant";
  if (!opens && call.method !== "request_extension") return [];
  if (!sealed || (opens && !sealed.scope)) return null;
  const [text, salt] = [sealed.order.text, fromHex(sealed.order.salt)];
  const order = (hash: string, name: string) => {
    if (!publishedOrderMatches(fromHex(hash), text, salt)) throw new Error(`the order text in this file is NOT the one the call commits to (${name}): do not sign it, and ask the requester why`);
    return ["order     (its salted hash is the call's)", ...terminalText(text).split("\n").map((l) => `  | ${l}`)];
  };
  if (!opens) {
    const [id, noticeAt, hash] = call.args as [string, string, string];
    return [`YOU SIGN  a request to move the notice date of warrant ${id} to ${utcText(Number(noticeAt))}`, ...order(hash, "order_hash")];
  }
  const [, scope, legal] = call.args as [string, string, string];
  const [noticeAt, expiresAt] = call.args.slice(-2) as [string, string];
  const items = sealed.scope!.items;
  const scopeItems = items.map((i) => ({ event: { txHash: fromHex(i.txHash), eventIndex: i.eventIndex }, rE: fromHex(i.rE) }));
  const scopeSalt = fromHex(sealed.scope!.salt);
  if (toHex(scopeHash(scopeItems, scopeSalt)) !== scope) {
    throw new Error("the transfers in this file do NOT hash to the scope_hash of the call: the warrant would open something else. Do not sign it, and ask the requester why");
  }
  if (checked) {
    // The points the guardians' parts are made on: a false one would open something the list does not name.
    const points = call.args[4]!.slice(1, -1).split(", ").map((x) => fromHex(x));
    const wrong = wrongPoints(scopeItems, scopeSalt, points);
    if (wrong.length > 0) throw new Error(`blinded ${wrong.length === 1 ? "point" : "points"} ${wrong.join(", ")} of the call ${wrong.length === 1 ? "is" : "are"} NOT what these transfers give: the warrant would open something else. Do not sign it, and ask the requester why`);
  }
  const orderLines = order(legal, "legal_basis_hash");
  const many = `${items.length} ${items.length === 1 ? "transfer" : "transfers"}`;
  const out = [`YOU SIGN  a warrant to open ${many} (recomputed here: the list below is what the call commits to)`];
  let found: ReturnType<typeof statementIn>;
  try {
    found = statementIn(text);
  } catch (err) {
    throw new Error(`the order carries a request by account and period that cannot be read (${errorMessage(err)}): do not sign it`);
  }
  if (found) {
    const s = found.statement;
    if (s.contract !== call.contract) throw new Error(`the order's request is about another instance (${s.contract}): do not sign it`);
    const part = s.parts.indexOf(scope) + 1;
    if (part === 0) throw new Error("the order's request does not list this warrant among its parts: do not sign it");
    const expected = Math.min(MAX_ITEMS, s.transfers - MAX_ITEMS * (part - 1));
    if (items.length !== expected) throw new Error(`the order's request says ${s.transfers} transfers in all, so this part would name ${expected}, and it names ${items.length}: do not sign it`);
    out.push(
      `request   every transfer of account ${s.account}`,
      `  from ${utcText(s.from)} until ${utcText(s.to)} (not included), token ${s.token}`,
      `  part ${part} of ${s.parts.length}, ${s.transfers} transfers in all${s.wholePeriod ? "" : "; the requester did NOT read the whole period"}`,
      "  these are the order's words: that the transfers are of this account and period is not checked here",
    );
  } else out.push("request   for no account or period: the order names them one by one");
  out.push("transfers", ...items.map((i, k) => `  ${k + 1}. ${i.txHash}, event ${i.eventIndex}\n     ${explorerTx(i.txHash)}`));
  if (checked) out.push(`blinded points  the ${MAX_ITEMS} of the call are the ones of these transfers, recomputed here`);
  out.push(...orderLines, `notice date  ${utcText(Number(noticeAt))}: from then on anyone can see the transfers and the order`, `expires      ${utcText(Number(expiresAt))}: no vote and no delivery after it`);
  return out;
}

interface CosignerFile {
  version: 1;
  stellarSecret: string;
  createdAt: string;
}

/** This party's signing key, made once in <home>/cosigner.json; later calls return the same one. */
export function createCosigner(home: string): Keypair {
  const path = join(home, "cosigner.json");
  const have = readSecretJson<CosignerFile>(path);
  if (have) return Keypair.fromSecret(have.stellarSecret);
  const f: CosignerFile = { version: 1, stellarSecret: Keypair.random().secret(), createdAt: new Date().toISOString() };
  writeSecretJson(path, f);
  return Keypair.fromSecret(f.stellarSecret);
}

function loadKey(where: string): Keypair {
  const path = existsSync(where) && statSync(where).isFile() ? where : join(where, "cosigner.json");
  const f = readSecretJson<{ stellarSecret?: unknown }>(path);
  if (!f) throw new Error(`no signing key in ${path}: run npm run cosign -- init --identity <folder>`);
  if (typeof f.stellarSecret !== "string") throw new Error(`${path} holds no readable stellarSecret`);
  return Keypair.fromSecret(f.stellarSecret);
}

/** trail.json, trail-2.json, trail-3.json: a command that sends several transactions hands off one file for each. */
export function handoffPath(path: string, n: number): string {
  if (n === 1) return path;
  const ext = extname(path);
  return `${path.slice(0, path.length - ext.length)}-${n}${ext}`;
}

/** The first party's side: writes the signed transaction to `path`, says what to do with it, and waits until it is in a ledger. */
export function fileHandOff(path: string, say: Say, port: Pick<TxPort, "getTransaction"> = rpcServer(), pollMs?: number): HandOff {
  let n = 0;
  return async (tx, method, sealed) => {
    const file = handoffPath(path, (n += 1));
    writeFileSync(file, cosignFileText(tx, `${method}: signed by one party, waiting for the other`, sealed), { mode: 0o600 });
    say(`${method}: signed here and written to ${file}, not sent. Send the file to the other party, who runs:`);
    say(`  npm run cosign -- ${file} --identity <their folder>`);
    if (sealed) say("  it shows the order and what it opens, sealed on chain until the notice date: use a private channel, and delete it afterwards");
    say(`  waiting for it until ${new Date(Number(tx.timeBounds!.maxTime) * 1000).toISOString()}; keep this command running, it finishes the work afterwards`);
    return waitForCosigned(tx, port, pollMs);
  };
}

export interface CosignDeps {
  say: Say;
  /** Where the key is without --identity. */
  home: string;
  /** The contract of this computer's instance file, when it has one. */
  instanceContract: string | null;
  readSigners: (account: string) => Promise<AccountSigners>;
  port: Pick<TxPort, "sendTransaction" | "getTransaction">;
  /** Asks a yes/no question; null without a terminal. */
  confirm: ((question: string) => Promise<boolean>) | null;
}

export async function runCosign(argv: string[], d: CosignDeps): Promise<number> {
  const p = parseCommandLine(argv, ["show", "yes"]);
  if (p.command === "help") {
    d.say(HELP);
    return 0;
  }
  for (const k of Object.keys(p.opts)) if (!["show", "yes", "identity"].includes(k)) throw new Error(`unknown option --${k} (npm run cosign -- --help)`);
  const identity = resolve(one(p, "identity") ?? d.home);
  if (p.command === "init") {
    d.say(`co-signing key (public): ${createCosigner(identity).publicKey()}`);
    d.say("  the account's owner adds it with: npm run authority -- joint --cosigner <that key>");
    return 0;
  }
  const file = p.command;
  if (!existsSync(file)) throw new Error(`no file ${file} (npm run cosign -- --help)`);
  const content = readFileSync(file, "utf8");
  const tx = parseCosignFile(content);
  const sealed = parseCosignSealed(content);
  const call = describeCall(tx);
  const committed = committedLines(call, sealed);
  const a = await d.readSigners(call.account);
  const have = signedBy(tx, a);
  d.say(`account   ${call.account}`);
  d.say(`contract  ${call.contract}`);
  if (d.instanceContract !== null && d.instanceContract !== call.contract) d.say(`  WARNING: this is not the instance of this computer's instance file (${d.instanceContract})`);
  d.say(`call      ${call.method}(${call.args.map((x) => (x.length > 130 ? `${x.slice(0, 64)}... (${x.length} characters)` : x)).join(", ")})`);
  d.say(`valid     until ${new Date(call.expiresAt * 1000).toISOString()}`);
  d.say(`signed    by ${have.keys.join(", ") || "nobody the account knows"}: weight ${have.weight} of ${a.thresholds.medium}`);
  const blind = `this file does not carry the transfers and the order that ${call.method} commits to, only their hashes`;
  for (const l of committed ?? [`  WARNING: ${blind}`]) d.say(l);
  if (p.opts.show) return 0;
  if (committed === null) throw new Error(`${blind}: nothing was signed. Ask the requester for a new file, made by this version`);
  if (Date.now() / 1000 > call.expiresAt) throw new Error("its time bound passed: ask for a new file");
  const key = loadKey(identity);
  if (!p.opts.yes) {
    if (!d.confirm) throw new Error("no terminal to ask on: check the call with --show, then give --yes");
    if (!(await d.confirm(`Sign this as ${key.publicKey()}? [y/N] `))) {
      d.say("nothing was signed");
      return 1;
    }
  }
  const r = addSignature(tx, key, a);
  if (!r.ready) {
    writeFileSync(file, cosignFileText(tx, `${call.method}: more signatures needed`, sealed ?? undefined), { mode: 0o600 });
    d.say(`signed; weight ${r.have} of ${r.needed}: ${file} was updated for the next party, nothing was sent`);
    return 0;
  }
  const sent = await submitCosigned(tx, call.method, d.port);
  d.say(`signed and sent: ${call.method} is in ledger ${sent.ledger}`);
  d.say(`  ${explorerTx(sent.hash)}`);
  return 0;
}

/** The network and this computer's files. */
export function liveCosignDeps(say: Say): CosignDeps {
  let contract: string | null = null;
  try {
    const inst = loadInstance(instancePath(process.env, fileURLToPath(new URL("../../..", import.meta.url))));
    if (inst.deployed) contract = inst.contract;
  } catch {
    // no instance file: nothing to compare with
  }
  return {
    say,
    home: warrantHome(),
    instanceContract: contract,
    readSigners: (account) => readAccountSigners(account),
    port: rpcServer(),
    confirm: process.stdin.isTTY
      ? async (question) => {
          const rl = createInterface({ input: process.stdin, output: process.stdout });
          try {
            return /^y(es)?$/i.test((await rl.question(question)).trim());
          } finally {
            rl.close();
          }
        }
      : null,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCosign(process.argv.slice(2), liveCosignDeps((l) => process.stdout.write(`${l}\n`))).then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      process.stderr.write(`error: ${errorMessage(err)}\n`);
      process.exitCode = 1;
    },
  );
}
