/**
 * Every confidential transfer of a token that one account sent or received in
 * a period, read from the testnet RPC, with how far the RPC could look.
 *
 * The period is by ledger close time: `from` included, `to` not. The RPC
 * keeps about 7 days: a period that starts earlier, or has not ended, is
 * reported as not known there (startKnown, endKnown), never as empty.
 * It trusts the RPC for what it shows, as every read of these commands does.
 */

import { Address, scValToNative, xdr, type rpc } from "@stellar/stellar-sdk";
import { cursorLedger } from "@warrant/confidential-token-sdk";
import { toHex, type RequestRead } from "@warrant/core";

import { rawRpc, rpcServer, type RawRpc } from "./tx.js";

export interface AccountQuery {
  token: string;
  account: string;
  /** Unix seconds: from included, to not included. */
  from: number;
  to: number;
}

type EventsPage = Pick<rpc.Api.GetEventsResponse, "events" | "cursor" | "latestLedger">;

/** The RPC calls it makes: the shared testnet client by default, a fake one in tests. */
export interface AccountPorts {
  raw: RawRpc;
  events: (req: { filters: rpc.Api.EventFilter[]; limit: number; startLedger?: number; cursor?: string }) => Promise<EventsPage>;
  /** The pause before asking again a node that is behind. */
  pauseMs?: number;
}

const livePorts = (): AccountPorts => ({ raw: rawRpc, events: (req) => rpcServer().getEvents(req as rpc.Api.GetEventsRequest) });

/** Ledgers kept clear of the RPC's oldest one, which moves while this reads. */
const WINDOW_MARGIN = 12;
const PAGE = 1000;
/** Times a node that is behind is asked again before its last ledger is taken as the end of what can be read. */
const STALLED = 5;

export async function readAccountTransfers(q: AccountQuery, ports: AccountPorts = livePorts()): Promise<RequestRead> {
  const health = (await ports.raw("getHealth")) as { oldestLedger: number; latestLedger: number };
  const oldest = health.oldestLedger <= 1 ? health.oldestLedger : health.oldestLedger + WINDOW_MARGIN;
  const latest = health.latestLedger;
  const closeOf = async (seq: number): Promise<number> => {
    const r = (await ports.raw("getLedgers", { startLedger: seq, pagination: { limit: 1 } })) as { ledgers?: { ledgerCloseTime: string }[] };
    const t = Number(r.ledgers?.[0]?.ledgerCloseTime);
    if (!Number.isSafeInteger(t) || t <= 0) throw new Error(`the RPC gave no close time for ledger ${seq}`);
    return t;
  };
  /** The first ledger that closed at `t` or later: known when the one before it was seen to close earlier. */
  const firstAt = async (t: number): Promise<{ ledger: number; known: boolean }> => {
    if ((await closeOf(oldest)) >= t) return { ledger: oldest, known: false };
    if ((await closeOf(latest)) < t) return { ledger: latest + 1, known: false };
    let [before, at] = [oldest, latest];
    while (at - before > 1) {
      const mid = Math.floor((before + at) / 2);
      if ((await closeOf(mid)) >= t) at = mid;
      else before = mid;
    }
    return { ledger: at, known: true };
  };
  const start = await firstAt(q.from);
  const stop = await firstAt(q.to);
  const read: RequestRead = { source: "rpc", firstLedger: start.ledger, lastLedger: stop.ledger - 1, startKnown: start.known, endKnown: stop.known, transfers: [], bySpender: [], undecided: [] };
  // A period that ended before the window: its end is known to be earlier, and nothing of it is left to read.
  if (!stop.known && stop.ledger === oldest) read.endKnown = true;
  if (read.lastLedger < read.firstLedger) return read;

  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [q.token] }];
  let page = await ports.events({ filters, limit: PAGE, startLedger: read.firstLedger });
  for (let stalled = 0; ; ) {
    for (const e of page.events) if (e.ledger <= read.lastLedger) take(read, q.account, e);
    const reached = cursorLedger(page.cursor);
    // A full page ends at its last event, which may not be the last one of its ledger.
    if (reached > read.lastLedger || (reached === read.lastLedger && page.events.length < PAGE)) return read;
    const next = await ports.events({ filters, limit: PAGE, cursor: page.cursor });
    if (next.cursor === page.cursor && next.events.length === 0) {
      stalled += 1;
      if (stalled >= STALLED) return { ...read, lastLedger: reached, endKnown: false };
      await new Promise((r) => setTimeout(r, ports.pauseMs ?? 3_000));
    } else stalled = 0;
    page = next;
  }
}

/** Adds an event of the token to the read when it is a transfer with the account as sender or receiver. */
function take(read: RequestRead, account: string, e: rpc.Api.EventResponse): void {
  const name = String(scValToNative(e.topic[0]!));
  if (name !== "transfer" && name !== "spender_transfer") return;
  const [from, to] = e.topic.slice(-2).map((t) => Address.fromScVal(t).toString()) as [string, string];
  if (from !== account && to !== account) return;
  if (name === "spender_transfer") {
    read.bySpender.push(e.txHash);
    return;
  }
  const rE = (e.value.map() ?? []).find((m: xdr.ScMapEntry) => m.key().sym().toString() === "r_e_point")?.val().bytes();
  if (!rE) throw new Error(`transfer event ${e.id} has no r_e_point`);
  read.transfers.push({ txHash: e.txHash, eventIndex: Number(e.id.split("-")[1] ?? "0"), ledger: e.ledger, closedAt: Math.floor(Date.parse(e.ledgerClosedAt) / 1000), from, to, rE: toHex(new Uint8Array(rE)) });
}
