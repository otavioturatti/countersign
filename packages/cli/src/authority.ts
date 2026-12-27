/**
 * npm run authority -- <command>
 *
 *   init --label "Example Court, testnet fiction"
 *   register                       propose_authority with the proof of possession
 *   open --tx <hash>[:<index>] [--tx ...] --legal-file <path> [--notice 5m] [--expires 4m] [--record]
 *                                  the order text (from the file) is sealed to each guardian;
 *                                  --record files the sealed copies (never the text) in the
 *                                  instance file. --legal "<text>" also works, for demos: it puts
 *                                  the secret text in the shell history and the process list
 *   request --account <G...> --from <2026-12-20 | 2026-12-20T10:00Z> --until <...> --legal-file <path>
 *           [--notice 5m] [--expires 4m] [--record] [--dry-run] [--partial] | --resume <file>
 *                                  every confidential transfer the network shows for that account from
 *                                  the first moment (included) until the second (not included): as many
 *                                  warrants of at most 8 transfers as it takes, bound to one statement at
 *                                  the end of each one's order text (src/request.ts)
 *   open and request open a checked warrant where the instance's build has them: the contract verifies
 *   every part when a guardian posts it. --ordinary opens one whose sealed bundles are checked once
 *   they are published (one transaction per guardian instead of eight)
 *   extend <id> --notice <5m | 2026-12-30T12:00Z> --order-file <path> [--record]
 *                                  ask to move the notice date; two guardians approve it
 *                                  (--order "<text>" for demos, as above)
 *   result <id>                    open the deliveries, combine, check against C_transfer
 *   publish <id> [--record] [--unapproved]
 *                                  at the notice date: reveal the scope, publish the bundles, and
 *                                  (--record) publish the order texts with their salts; the text of
 *                                  a warrant never approved stays sealed unless --unapproved
 *   joint [--cosigner G... ...] [--threshold 2]
 *                                  make this account a joint one (or show its signers): from then on
 *                                  every transaction of it needs the other party too, handed over
 *                                  with --handoff <file> and completed by npm run cosign
 *   status [<id>]
 *
 * Identity in WARRANT_HOME (default ~/.warrant)/authority.json, mode 600.
 * Instance from WARRANT_INSTANCE or reference/testnet.json.
 */

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { StrKey } from "@stellar/stellar-sdk";
import { HandoffSigner, RpcTransferLookup, WarrantClient, errorMessage, explorerTx, fundWithFriendbot, instancePath, loadInstance, makeJoint, readAccountSigners, readAccountTransfers, saveInstance, withPublishedDocuments, type DeployedInstance } from "@warrant/chain";
import { fromHex, pointToBytes, renderStatement, toHex } from "@warrant/core";

import { idArg, one, orderTextOption, parseCommandLine, required, type Parsed } from "./args.js";
import {
  createAuthority,
  loadAuthority,
  openResult,
  openWarrant,
  publishTrail,
  publishableOrders,
  recordOpened,
  recordSealed,
  registerAuthority,
  requestExtension,
  scopeFromTransfers,
  type AuthorityIdentity,
} from "./authority-core.js";
import { HANDOFF_LIMITS, fileHandOff } from "./cosign.js";
import { dateUtc, openRequest, prepareRequest, preparedFromJson, preparedToJson, type PreparedRequest } from "./request.js";
import { readSecretJson, warrantHome, writeSecretJson } from "./store.js";

/** --ordinary: an ordinary warrant; otherwise checked wherever the instance's build has it. */
const kind = (p: Parsed): { checked?: boolean } => (one(p, "ordinary") !== undefined ? { checked: false } : {});

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const say = (s = "") => process.stdout.write(`${s}\n`);

const HELP = `Countersign authority (testnet only)
  npm run authority -- init --label "<name>"     identity in ~/.warrant/authority.json (WARRANT_HOME)
  npm run authority -- register                  register the key with its proof of possession
  npm run authority -- open --tx <hash>[:<event index>] [--tx ...] --legal-file <path>
                        [--notice 5m] [--expires 4m] [--record]
                                                 open a warrant scoped to those transfers; the order
                                                 text, read from the file, is sealed to each guardian,
                                                 and --record files the sealed copies (never the text)
                                                 in the instance file. --legal "<text>" also works, for
                                                 demos: it leaves the secret text in the shell history
                                                 and the process list
  npm run authority -- request --account <G...> --from <2026-12-20 | 2026-12-20T10:00Z> --until <...>
                        --legal-file <path> [--notice 5m] [--expires 4m] [--record] [--dry-run] [--partial]
                                                 ask for a person and a period instead of transactions:
                                                 finds every confidential transfer the account sent or
                                                 received (from included, until not included, UTC) and
                                                 opens one warrant per 8 of them, bound to one statement.
                                                 --dry-run only shows it. The testnet RPC keeps about 7
                                                 days: an older start is refused unless --partial, and the
                                                 statement then says so. --resume <file> goes on with a
                                                 request that stopped before every part was open
  open and request open a checked warrant where the instance's build has them: the contract verifies every
  part when a guardian posts it (eight transactions per guardian). --ordinary: sealed bundles instead (one
  transaction per guardian), checked once they are published
  npm run authority -- extend <id> --notice <5m | 2026-12-30T12:00Z> --order-file <path> [--record]
                                                 ask to move the notice date under a new order;
                                                 two guardians approve it (npm run guardian -- extend <id>);
                                                 --order "<text>" for demos, as above
  npm run authority -- result <id>               open what the guardians delivered, check C_transfer
  npm run authority -- publish <id> [--record] [--unapproved]
                                                 at the notice date, publish the trail; --record
                                                 publishes the order texts with their salts. The text
                                                 of a warrant never approved (rejected or expired)
                                                 stays sealed; --unapproved publishes it anyway
  npm run authority -- joint [--cosigner <G...> [--cosigner ...]] [--threshold 2]
                                                 make this account a joint one: its own key and each
                                                 cosigner (npm run cosign -- init, on their computer)
                                                 weigh 1, and every transaction needs --threshold of
                                                 them. Undoing it, or replacing a lost key, needs as
                                                 many: with 2 keys and threshold 2, losing one key
                                                 locks the account for good. Without --cosigner it
                                                 shows the signers on the ledger
  npm run authority -- status [<id>]

register, open, request, extend and publish of a joint account take --handoff <file> [--handoff-for 1h]:
the transaction is signed here, written to the file, and the command waits until the other party
completes it with npm run cosign -- <file>. publish and request hand off one file for each transaction, one after the other.
${HANDOFF_LIMITS}`;

function seconds(text: string): number {
  const m = /^(\d+)([smhd]?)$/.exec(text.trim());
  if (!m) throw new Error(`not a duration: ${text}`);
  return Number(m[1]) * ({ "": 1, s: 1, m: 60, h: 3600, d: 86400 } as Record<string, number>)[m[2]!]!;
}

function dateSeconds(text: string): number {
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) throw new Error(`not a duration (5m, 2h, 3d) nor a date (2026-12-30T12:00Z): ${text}`);
  return Math.floor(ms / 1000);
}

function deployed(): DeployedInstance {
  const path = instancePath(process.env, REPO_ROOT);
  const inst = loadInstance(path);
  if (!inst.deployed) throw new Error(`no deployed instance in ${path}`);
  return inst;
}

function me(): AuthorityIdentity {
  const a = loadAuthority(warrantHome());
  if (!a) throw new Error(`no authority identity in ${warrantHome()}: run npm run authority -- init --label "<name>"`);
  return a;
}

const handoffSeconds = (p: Parsed): number => seconds(one(p, "handoff-for") ?? "1h");

/** The identity whose writes go to a file for the other party with --handoff, and are sent as usual without it. */
function signing(p: Parsed): AuthorityIdentity {
  const a = me();
  const file = one(p, "handoff");
  if (file === undefined) return a;
  return { ...a, keypair: new HandoffSigner(a.address, [a.keypair], handoffSeconds(p), fileHandOff(file, say)) };
}

async function main(): Promise<void> {
  const p = parseCommandLine(process.argv.slice(2), ["record", "unapproved", "dry-run", "partial", "ordinary"]);
  switch (p.command) {
    case "help":
      say(HELP);
      return;
    case "init": {
      const a = createAuthority(warrantHome(), required(p, "label"));
      const funded = await fundWithFriendbot(a.address);
      say(`authority ${a.address} (${a.label}), testnet account ${funded}`);
      say(`  Grumpkin key A (public): ${toHex(pointToBytes(a.A))}`);
      say(`  X25519 key (public): ${toHex(a.box.publicKey)}`);
      return;
    }
    case "register": {
      const inst = deployed();
      const a = signing(p);
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const tx = await registerAuthority(chain, a);
      say(tx ? `propose_authority: proof of possession checked on chain\n  ${explorerTx(tx.hash)}` : "already registered");
      if (one(p, "record") !== undefined || process.env.WARRANT_RECORD === "1") {
        saveInstance(inst.source, { ...inst.file, labels: { ...inst.labels, [a.address]: a.label } });
        say(`label recorded in ${inst.source}`);
      }
      return;
    }
    case "open": {
      const inst = deployed();
      const a = signing(p);
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const transfers = new RpcTransferLookup(inst.token);
      const refs = (p.opts.tx ?? []).map((t) => {
        const [hash, idx] = t.split(":");
        if (!/^[0-9a-fA-F]{64}$/.test(hash ?? "")) throw new Error(`--tx needs a 64-hex transaction hash: ${t}`);
        return idx === undefined ? { txHash: fromHex(hash!) } : { txHash: fromHex(hash!), eventIndex: Number(idx) };
      });
      if (refs.length === 0) throw new Error("open needs at least one --tx <hash>");
      if (one(p, "sunset") !== undefined) throw new Error("this version has no sunset (it makes no drand time-locked copy): open the warrant without --sunset");
      const items = await scopeFromTransfers(transfers, refs);
      const legal = orderTextOption(p, "legal");
      const noticeIn = seconds(one(p, "notice") ?? "5m");
      const expiresIn = seconds(one(p, "expires") ?? String(Math.max(60, noticeIn - 60)));
      if (one(p, "handoff") !== undefined && expiresIn <= handoffSeconds(p)) throw new Error("the warrant would expire during the hand-off: give --expires (and --notice) longer than --handoff-for, 1h by default");
      const w = await openWarrant(chain, a, { items, legalText: legal, noticeIn, expiresIn, ...kind(p) });
      if (w.checked) say("checked warrant: the contract verifies each guardian's part when it is posted (eight transactions per guardian, whatever the number of transfers)");
      say(`warrant ${w.id} opened: ${items.length} event(s), scope_hash ${toHex(w.scopeHash)}, legal basis commitment ${toHex(w.legalHash)}`);
      say(`  notice at ${new Date(w.noticeAt * 1000).toISOString()}, request expires ${new Date(w.expiresAt * 1000).toISOString()}`);
      say(`  ${explorerTx(w.tx.hash)}`);
      writeSecretJson(join(warrantHome(), "warrants", `${inst.contract}-${w.id}.json`), {
        id: w.id,
        contract: inst.contract,
        items: items.map((i) => ({ tx: toHex(i.event.txHash), eventIndex: i.event.eventIndex, rE: toHex(i.rE) })),
        legal,
        legalSalt: toHex(w.legalSalt),
        legalBasisHash: toHex(w.legalHash),
        sealed: w.legalDocument,
        tx: w.tx.hash,
      });
      if (one(p, "record") !== undefined) {
        saveInstance(inst.source, recordOpened(inst.file, a, w));
        say(`legal basis sealed to each guardian and filed in ${inst.source}: its commitment and the sealed copies, not the text (public only at the notice date)`);
      }
      return;
    }
    case "request": {
      const inst = deployed();
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const resume = one(p, "resume");
      let prepared: PreparedRequest;
      if (resume !== undefined) {
        const saved = readSecretJson(resume);
        if (saved === null) throw new Error(`no prepared request at ${resume}`);
        prepared = preparedFromJson(saved);
      } else {
        const query = { contract: inst.contract, token: inst.token, account: required(p, "account"), from: dateUtc(required(p, "from")), to: dateUtc(required(p, "until")) };
        if (!StrKey.isValidEd25519PublicKey(query.account) && !StrKey.isValidContract(query.account)) throw new Error(`--account ${query.account} is not a Stellar account (G...) or a contract address (C...)`);
        const read = await readAccountTransfers(query);
        prepared = prepareRequest(query, read, { partial: one(p, "partial") !== undefined });
        if (read.bySpender.length) say(`caution: the account also has ${read.bySpender.length} transfer(s) made through a spender (confidential_transfer_from), which a warrant cannot open; the request does not name them, and the guardians will not see it as complete: ${read.bySpender.join(", ")}`);
        for (const t of read.transfers) say(`  ${t.txHash}#${t.eventIndex} ledger ${t.ledger} ${new Date(t.closedAt * 1000).toISOString()} ${t.from === query.account ? `sent to ${t.to}` : `received from ${t.from}`}`);
      }
      say(renderStatement(prepared.statement));
      if (one(p, "dry-run") !== undefined) {
        say("dry run: nothing was opened (the scope hashes above are of this run only)");
        return;
      }
      const a = signing(p);
      const legal = orderTextOption(p, "legal");
      const noticeIn = seconds(one(p, "notice") ?? "5m");
      const expiresIn = seconds(one(p, "expires") ?? String(Math.max(60, noticeIn - 60)));
      if (one(p, "handoff") !== undefined && expiresIn <= handoffSeconds(p)) throw new Error("a warrant would expire during its hand-off: give --expires (and --notice) longer than --handoff-for, 1h by default");
      const saved = resume ?? join(warrantHome(), "requests", `${inst.contract}-${prepared.statement.parts[0]!.slice(0, 16)}.json`);
      if (resume === undefined) writeSecretJson(saved, preparedToJson(prepared));
      say(`the request, its scopes and salts are kept in ${saved} (mode 600, secret until the notice date); if this stops: --resume <that file>, with the same order text`);
      let file = inst.file;
      const parts = await openRequest(chain, a, prepared, { legalText: legal, noticeIn, expiresIn, ...kind(p) }, (w, part) => {
        say(`warrant ${w.id} opened: part ${part} of ${prepared.parts.length}, ${prepared.parts[part - 1]!.items.length} event(s), notice at ${new Date(w.noticeAt * 1000).toISOString()}`);
        say(`  ${explorerTx(w.tx.hash)}`);
        writeSecretJson(join(warrantHome(), "warrants", `${inst.contract}-${w.id}.json`), { id: w.id, contract: inst.contract, request: saved, part, legalSalt: toHex(w.legalSalt), legalBasisHash: toHex(w.legalHash), sealed: w.legalDocument, tx: w.tx.hash });
        if (one(p, "record") !== undefined) {
          file = recordOpened(file, a, w);
          saveInstance(inst.source, file);
        }
      });
      for (const x of parts) if (x.opened === null) say(`warrant ${x.id}: part ${x.part}, already open`);
      say(`request: ${prepared.statement.transfers} transfer(s) in ${parts.length} warrant(s): ${parts.map((x) => x.id).join(", ")}`);
      return;
    }
    case "extend": {
      const inst = deployed();
      const a = signing(p);
      const id = idArg(p, "extend");
      const notice = required(p, "notice");
      const order = orderTextOption(p, "order");
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const at = /^\d+[smhd]?$/.test(notice.trim()) ? { noticeIn: seconds(notice) } : { noticeAt: dateSeconds(notice) };
      const r = await requestExtension(chain, a, id, { orderText: order, ...at });
      say(`extension of warrant ${id} requested: new notice date ${new Date(r.newNoticeAt * 1000).toISOString()}, order commitment ${toHex(r.orderHash)}`);
      say(`  ${explorerTx(r.tx.hash)}`);
      say(`  two guardians approve it with: npm run guardian -- extend ${id}`);
      writeSecretJson(join(warrantHome(), "warrants", `${inst.contract}-${id}-extension-${r.newNoticeAt}.json`), { id, contract: inst.contract, order, orderSalt: toHex(r.orderSalt), orderHash: toHex(r.orderHash), sealed: r.orderDocument, tx: r.tx.hash });
      if (one(p, "record") !== undefined) {
        saveInstance(inst.source, recordSealed(inst.file, a, r.orderHash, r.orderDocument));
        say(`order sealed to each guardian and filed in ${inst.source}: its commitment and the sealed copies, not the text (public only at the notice date)`);
      }
      return;
    }
    case "result": {
      const inst = deployed();
      const a = me();
      const id = idArg(p, "result");
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const r = await openResult(chain, a, new RpcTransferLookup(inst.token), id);
      for (const d of r.deliveries) say(d.unreadable ? `guardian ${d.guardian}: its bundle does not open, or does not match its commitment on chain (not used)` : `guardian ${d.guardian}: ${d.items} item(s), proofs ${d.proofsOk ? "valid" : "INVALID"}`);
      for (const e of r.events) {
        say(`OPENED transfer ${e.txHash} event ${e.event.eventIndex}: amount ${e.amount} stroops (${Number(e.amount) / 1e7} XLM), guardians ${e.used.join(" and ")}`);
        say(`  C_transfer check ${e.cTransferOk ? "OK" : "FAILED"}, channels agree ${e.channelsAgree}${e.invalid.length ? `, invalid deliveries from ${e.invalid.join(", ")}` : ""}`);
        say(`  ${explorerTx(e.txHash)}`);
      }
      for (const u of r.unopened)
        say(`NOT OPENED transfer ${u.txHash} event ${u.event.eventIndex}: two valid deliveries are needed, ${u.from.length ? `only guardian ${u.from.join(", ")} sent one` : "no guardian sent one"}${u.invalid.length ? `; invalid deliveries from ${u.invalid.join(", ")}` : ""}. The third guardian can still deliver before the warrant expires`);
      const out = join(warrantHome(), "results", `${inst.contract}-${id}.json`);
      writeSecretJson(out, r);
      say(`result saved to ${out} (mode 600)`);
      if (r.unopened.length > 0 || r.events.some((e) => !e.cTransferOk)) process.exitCode = 2;
      return;
    }
    case "publish": {
      const inst = deployed();
      const id = idArg(p, "publish");
      const a = signing(p);
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const w = await chain.warrant(id);
      if (!w) throw new Error(`warrant ${id} does not exist`);
      // The order texts: from the authority's own sealed copy, checked against the commitments on chain. Before the
      // notice date this refuses, and nothing is published (neither the texts nor the trail).
      const texts = await publishableOrders(chain, a, inst, id, { unapproved: one(p, "unapproved") !== undefined });
      if (w.decision === "Approved") {
        const txs = await publishTrail(chain, a, id);
        for (const t of txs) say(`  ${explorerTx(t.hash)}`);
        say(`trail of warrant ${id}: ${txs.length} transaction(s)`);
        if (txs.unreadable.length) say(`not published: the bundle of guardian ${txs.unreadable.join(", ")} does not open, or does not match its commitment on chain`);
      } else say(`warrant ${id} is ${w.decision.toLowerCase()}: no trail to publish`);
      for (const d of texts.documents) say(`${d.kind === "legal-basis" ? "legal basis" : "extension order"} ${d.hash.slice(0, 8)}...: "${d.document.text}" (text and salt open the commitment on chain)`);
      for (const h of texts.missing) say(`order ${h.slice(0, 8)}...: no sealed copy for the authority in ${inst.source}, nothing to publish`);
      for (const h of texts.unapproved) say(`order ${h.slice(0, 8)}...: stays sealed, because warrant ${id} was never approved; only its commitment is public (--unapproved publishes it anyway)`);
      if (texts.documents.length > 0 && one(p, "record") !== undefined) {
        saveInstance(inst.source, withPublishedDocuments(inst.file, texts.documents));
        say(`order text(s) published in ${inst.source}: anyone checks them against the commitments on chain (npm run verify)`);
      } else if (texts.documents.length > 0) say(`run npm run authority -- publish ${id} --record to publish them in ${inst.source}`);
      return;
    }
    case "joint": {
      const a = me();
      const cosigners = (p.opts.cosigner ?? []).map((key) => ({ key, weight: 1 }));
      if (cosigners.length > 0) {
        const threshold = Number(one(p, "threshold") ?? 2);
        const t = await makeJoint(a.keypair, { cosigners, masterWeight: 1, threshold });
        say(`the account is now a joint one\n  ${explorerTx(t.hash)}`);
      }
      const on = await readAccountSigners(a.address);
      say(`account ${a.address}: thresholds low ${on.thresholds.low}, medium ${on.thresholds.medium}, high ${on.thresholds.high}`);
      say(`  ${a.address} weight ${on.masterWeight} (the account's own key)`);
      for (const s of on.signers) say(`  ${s.key} weight ${s.weight}`);
      return;
    }
    case "status": {
      const inst = deployed();
      const chain = new WarrantClient(inst.contract, inst.deployedLedger);
      const a = loadAuthority(warrantHome());
      if (a) {
        const rec = await chain.authority(a.address);
        say(`authority ${a.address} (${a.label}): ${rec ? `${rec.state}, endorsed by [${rec.approvals.join(",")}]` : "not registered"}`);
      }
      const n = await chain.warrantCount();
      const ids = p.pos[0] ? [idArg(p, "status")] : Array.from({ length: n }, (_, i) => i + 1);
      for (const id of ids) {
        const s = await chain.status(id);
        say(`#${id} ${s.state} approvals [${s.approvals.join(",")}] delivered [${s.delivered.join(",")}]${s.partial?.length ? ` partly [${s.partial.join(",")}]` : ""} published [${s.published.join(",")}] violations ${s.violations}`);
      }
      return;
    }
    default:
      throw new Error(`unknown command ${p.command} (npm run authority -- --help)`);
  }
}

main().catch((err: unknown) => {
  const text = errorMessage(err);
  process.stderr.write(`error: ${text}\n`);
  if (/refused \(txBadAuth\)/.test(text)) process.stderr.write("  this key alone does not reach the account's threshold: for a joint account, give --handoff <file> (npm run authority -- --help)\n");
  process.exitCode = 1;
});
