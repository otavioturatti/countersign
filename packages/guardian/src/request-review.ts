/**
 * The guardian's check of a request by account and period
 * (packages/core/src/request.ts), when the order of the warrant under review
 * ends with a request statement: this part's transfers and the whole request,
 * held against what the RPC shows for that account and period.
 *
 * What is certainly wrong (a transfer of another account or outside the
 * period, one named twice, one left out, a statement that is not about this
 * warrant) is a failed check: the approval is refused. What cannot be told (a
 * period older than the RPC's window, a part not open yet, no answer) is a
 * note and a verdict of CANNOT TELL, never COMPLETE; approving is then the
 * guardian's judgment, as for any warrant. With --history (`history` below) a
 * period the RPC does not cover is read from the network's history archives,
 * as npm run verify does, over the ledgers the statement names: their headers
 * say whether those are the whole period. The review then says whom it trusts.
 */

import { errorMessage, type AccountQuery, type TransferLookup, type Warrant, type WarrantApi } from "@warrant/chain";
import { compareRequest, fromHex, reachOf, statementIn, toHex, transferKey, utcText, type NamedTransfer, type RequestFindings, type RequestRead, type RequestStatement, type ScopeItem } from "@warrant/core";

import type { Check, Note } from "./guardian.js";

export type AccountReader = (q: AccountQuery) => Promise<RequestRead>;
/** The same from the history archives, over the ledgers given (packages/tools/src/request-history.ts): two archives that agree. */
export type AccountHistoryReader = (q: AccountQuery & { firstLedger: number; lastLedger: number }) => Promise<{ read: RequestRead; archives: string[] }>;

export interface RequestReview {
  statement: RequestStatement;
  /** This warrant's place among the parts (from 1). */
  part: number;
  /** The warrant of each part; null: none is open yet. */
  warrants: (number | null)[];
  verdict: RequestFindings["verdict"];
}

export interface RequestInput {
  id: number;
  warrant: Warrant;
  chain: WarrantApi;
  token: string;
  transfers: TransferLookup;
  /** Reads an account's transfers on the network; without it nothing can be called complete. */
  read: AccountReader | undefined;
  /** Asked only when `read` does not cover the period, and only when the guardian gave --history. */
  history?: AccountHistoryReader;
  /** The order text of this warrant, already checked against its commitment. */
  orderText: string | null;
  /** This guardian's reading of a warrant: its transfers, and its order text; null when they do not open. */
  open: (id: number, w: Warrant) => Promise<{ items: ScopeItem[] | null; orderText: string | null }>;
}

type Two = { en: string; pt: string };
/** At most this many transfers are listed one by one. */
const LISTED = 5;

function list(keys: string[], two: (n: number) => Two): Two {
  const more = keys.length > LISTED ? two(keys.length - LISTED) : { en: "", pt: "" };
  const head = keys.slice(0, LISTED).join(", ");
  return { en: `${head}${more.en}`, pt: `${head}${more.pt}` };
}
const more = (n: number): Two => ({ en: ` and ${n} more`, pt: ` e mais ${n}` });

export async function reviewRequest(i: RequestInput): Promise<{ request: RequestReview | null; checks: Check[]; notes: Note[] }> {
  const checks: Check[] = [];
  const notes: Note[] = [];
  const fail = (en: string, pt: string) => checks.push({ id: "request", ok: false, en: `request: ${en}`, pt: `pedido: ${pt}` });
  const ok = (en: string, pt: string) => checks.push({ id: "request", ok: true, en: `request: ${en}`, pt: `pedido: ${pt}` });
  const note = (t: Two) => notes.push({ en: `request: ${t.en}`, pt: `pedido: ${t.pt}` });
  const none = { request: null, checks, notes };
  if (i.orderText === null) return none;
  let found: ReturnType<typeof statementIn>;
  try {
    found = statementIn(i.orderText);
  } catch (err) {
    fail(`the order carries a request by account and period that cannot be read (${errorMessage(err)})`, `a ordem traz um pedido por conta e período que não pode ser lido (${errorMessage(err)})`);
    return none;
  }
  if (!found) return none;
  const s = found.statement;
  if (s.contract !== i.chain.contractId || s.token !== i.token) {
    fail("the statement is about another instance or another token", "o enunciado é de outra instância ou de outro token");
    return none;
  }
  const part = s.parts.indexOf(toHex(i.warrant.scopeHash)) + 1;
  if (part === 0) {
    fail("the statement does not list this warrant among its parts", "o enunciado não lista esta ordem entre as suas partes");
    return none;
  }

  // Every part, as this guardian can open it: same authority, same scope hash, same statement in its order.
  const ids: (number | null)[] = s.parts.map((_, k) => (k + 1 === part ? i.id : null));
  const items: (ScopeItem[] | null)[] = s.parts.map(() => null);
  const count = await i.chain.warrantCount();
  for (let id = 1; id <= count; id += 1) {
    const w = id === i.id ? i.warrant : await i.chain.warrant(id);
    if (!w || w.authority !== i.warrant.authority) continue;
    const k = s.parts.indexOf(toHex(w.scopeHash));
    if (k < 0 || (k + 1 === part && id !== i.id)) continue;
    const o = await i.open(id, w);
    // The same part opened again after an expiry: the one that opens counts.
    if (items[k]) continue;
    ids[k] = id;
    if (id !== i.id && o.orderText !== null && !o.orderText.endsWith(found.text)) {
      fail(`warrant ${id} is part ${k + 1} of this statement, but its own order does not carry the same statement`, `a ordem ${id} é a parte ${k + 1} deste enunciado, mas a ordem dela não traz o mesmo enunciado`);
      continue;
    }
    if (id === i.id || o.orderText !== null) items[k] = o.items;
  }
  ok(
    `this is part ${part} of ${s.parts.length} of one request: every transfer of account ${s.account} from ${utcText(s.from)} until ${utcText(s.to)}; the statement is in the order, whose commitment is on chain`,
    `esta é a parte ${part} de ${s.parts.length} de um pedido: todas as transferências da conta ${s.account} de ${utcText(s.from)} até ${utcText(s.to)}; o enunciado está na ordem, cujo compromisso está na rede`,
  );

  let read: RequestRead | null = null;
  let unread: Two = { en: "the network was not asked for the account's transfers", pt: "a rede não foi consultada sobre as transferências da conta" };
  if (i.read) {
    try {
      read = await i.read({ token: s.token, account: s.account, from: s.from, to: s.to });
    } catch (err) {
      unread = { en: `the network did not answer for the account's transfers (${errorMessage(err)})`, pt: `a rede não respondeu sobre as transferências da conta (${errorMessage(err)})` };
    }
  }
  const short: Two[] = [];
  if (!read || reachOf(read)) {
    if (i.history) {
      try {
        const h = await i.history({ token: s.token, account: s.account, from: s.from, to: s.to, firstLedger: s.firstLedger, lastLedger: s.lastLedger });
        read = h.read;
        note({
          en: `the RPC does not cover the period, so the account's transfers were read from the network's history archives (${h.archives.join(" and ")} agree). That trusts those archives, all run by the Stellar Development Foundation: nothing here checks them against the validators' signatures`,
          pt: `a RPC não cobre o período, então as transferências da conta foram lidas dos arquivos de histórico da rede (${h.archives.join(" e ")} concordam). Isso confia nesses arquivos, todos da Stellar Development Foundation: nada aqui os confere com as assinaturas dos validadores`,
        });
      } catch (err) {
        short.push({ en: `the history archives gave no answer (${errorMessage(err)})`, pt: `os arquivos de histórico não responderam (${errorMessage(err)})` });
      }
    } else {
      short.push({ en: `npm run guardian -- review ${i.id} --history reads up to about a day of the network's history archives instead, and trusts them`, pt: `npm run guardian -- review ${i.id} --history lê até cerca de um dia dos arquivos de histórico da rede, e confia neles` });
    }
  }
  // The archives name a transfer by its transaction only (compareRequest).
  const id = (t: { txHash: string; eventIndex: number }) => (read?.source === "history" ? t.txHash : transferKey(t));
  const shown = new Set(read?.transfers.map(id) ?? []);
  const named: (NamedTransfer[] | null)[] = [];
  for (const list of items) {
    if (list === null) {
      named.push(null);
      continue;
    }
    const part: NamedTransfer[] = [];
    for (const it of list) {
      const ref = { txHash: toHex(it.event.txHash), eventIndex: it.event.eventIndex };
      // One the network lists for the account and period needs no second look.
      const t = shown.has(id(ref)) ? null : await i.transfers.transferAt({ txHash: fromHex(ref.txHash), eventIndex: ref.eventIndex }).catch(() => null);
      part.push({ ...ref, party: t ? { from: t.transfer.from, to: t.transfer.to, ledger: t.ledger } : null });
    }
    named.push(part);
  }
  const f = compareRequest(s, read, named);
  const where = (xs: { part: number; key: string }[]) => list(xs.map((x) => `${x.key} (part ${x.part})`), more);
  if (f.foreign.length) {
    const l = where(f.foreign);
    fail(`it names ${f.foreign.length} transfer(s) of another account, not ${s.account}: ${l.en}`, `ele inclui ${f.foreign.length} transferência(s) de outra conta, não de ${s.account}: ${l.pt}`);
  }
  if (f.outside.length) {
    const l = where(f.outside);
    fail(`it names ${f.outside.length} transfer(s) outside the period: ${l.en}`, `ele inclui ${f.outside.length} transferência(s) fora do período: ${l.pt}`);
  }
  for (const d of f.duplicated.slice(0, LISTED)) fail(`parts ${d.parts.join(" and ")} both name transfer ${d.key}`, `as partes ${d.parts.join(" e ")} incluem a mesma transferência ${d.key}`);
  if (f.missing.length) {
    const l = list(f.missing.map((m) => `${m.key} (ledger ${m.ledger})`), more);
    fail(`it leaves out ${f.missing.length} transfer(s) that the network shows for that account and period: ${l.en}`, `ele deixa de fora ${f.missing.length} transferência(s) que a rede mostra para essa conta e período: ${l.pt}`);
  }
  if (f.count) fail(`the statement says ${f.count.stated} transfers and its parts name ${f.count.named}`, `o enunciado diz ${f.count.stated} transferências e as partes incluem ${f.count.named}`);
  if (f.range) fail(`the statement says that the whole period is ledgers ${f.range.stated.join(" to ")}, and it is ledgers ${f.range.period.join(" to ")}`, `o enunciado diz que o período inteiro são os ledgers ${f.range.stated.join(" a ")}, e são os ledgers ${f.range.period.join(" a ")}`);

  // A sibling that carries another statement failed above, and the parts then do not add up to a complete request.
  const verdict = checks.some((c) => !c.ok) ? "wrong" : f.verdict;
  if (verdict === "complete") {
    ok(
      `COMPLETE: its ${s.parts.length} part(s) name exactly the ${s.transfers} transfers the network shows for that account and period (ledgers ${read!.firstLedger} to ${read!.lastLedger}), each one once`,
      `COMPLETO: as ${s.parts.length} parte(s) incluem exatamente as ${s.transfers} transferências que a rede mostra para essa conta e período (ledgers ${read!.firstLedger} a ${read!.lastLedger}), cada uma uma vez`,
    );
  } else if (verdict === "cannot-tell") {
    const why: Two[] = [];
    const reach = read ? reachOf(read) : unread;
    if (reach) why.push(reach);
    why.push(...short);
    for (const k of f.sealed) why.push(ids[k - 1] === null ? { en: `part ${k} is not open on this instance yet`, pt: `a parte ${k} ainda não foi aberta nesta instância` } : { en: `part ${k} (warrant ${ids[k - 1]}) does not open with your key`, pt: `a parte ${k} (ordem ${ids[k - 1]}) não abre com a sua chave` });
    if (read && f.unread.length) {
      const l = where(f.unread);
      why.push({ en: `${f.unread.length} transfer(s) it names could not be placed in the period: ${l.en}`, pt: `não foi possível situar no período ${f.unread.length} transferência(s) que ele inclui: ${l.pt}` });
    }
    if (read?.bySpender.length) why.push({ en: `the account also has ${read.bySpender.length} transfer(s) made through a spender, which a warrant cannot open`, pt: `a conta também tem ${read.bySpender.length} transferência(s) feitas por um autorizado (spender), que uma ordem não abre` });
    if (read?.undecided.length) why.push({ en: `${read.undecided.length} transaction(s) could not be judged`, pt: `não foi possível julgar ${read.undecided.length} transação(ões)` });
    note({ en: `CANNOT TELL whether it is the whole of what was asked: ${why.map((x) => x.en).join("; ")}. Nothing here says that it is complete`, pt: `NÃO DÁ PARA SABER se é tudo o que foi pedido: ${why.map((x) => x.pt).join("; ")}. Nada aqui diz que está completo` });
  }
  return { request: { statement: s, part, warrants: ids, verdict }, checks, notes };
}

/** The review's row: which part, of which warrants, and the verdict in one word. */
export function requestRow(r: RequestReview): Two {
  const n = r.statement.parts.length;
  const ids = r.warrants.map((x) => x ?? "?").join(", ");
  const word: Record<RequestReview["verdict"], Two> = {
    complete: { en: "COMPLETE", pt: "COMPLETO" },
    wrong: { en: "NOT COMPLETE or not as stated (see FAIL below)", pt: "INCOMPLETO ou diferente do enunciado (veja FALHOU abaixo)" },
    "cannot-tell": { en: "CANNOT TELL (see the note below)", pt: "NÃO DÁ PARA SABER (veja o aviso abaixo)" },
  };
  return {
    en: `part ${r.part} of ${n} (${n === 1 ? "warrant" : "warrants"} ${ids}): ${word[r.verdict].en}`,
    pt: `parte ${r.part} de ${n} (${n === 1 ? "ordem" : "ordens"} ${ids}): ${word[r.verdict].pt}`,
  };
}
