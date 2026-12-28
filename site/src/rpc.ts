/**
 * JSON-RPC calls to the Soroban RPC of the testnet with the platform's fetch
 * (a browser, or Node 22): no SDK. Transient failures (the network, HTTP 429
 * or 5xx, a busy RPC) are tried again a few times; everything else is thrown
 * as an RpcError with the RPC's message.
 */

export const TESTNET_RPC = "https://soroban-testnet.stellar.org";
export const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";

export class RpcError extends Error {
  constructor(
    message: string,
    readonly code: number | null = null,
    readonly transient = false,
  ) {
    super(message);
    this.name = "RpcError";
  }
}

export type Rpc = (method: string, params?: Record<string, unknown>) => Promise<any>;

export interface RpcOptions {
  url?: string;
  fetch?: typeof fetch;
  attempts?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const BUSY = /queue (is )?full|busy|try again|retry later|timed? ?out|rate limit|too many/i;

/** `p`, or the error `late` makes once `ms` have passed. */
export function within<T>(p: Promise<T>, ms: number, late: () => Error): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(late()), ms);
    p.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/**
 * An `rpc` for one piece of work: once it has waited `ms` in all, the calls under way and every later one fail, so many
 * slow answers cannot add up to an endless wait. Only time spent waiting while the page runs counts: a computer that
 * slept, or a browser that suspended the tab, is not a testnet that did not answer.
 */
export function withDeadline(rpc: Rpc, ms: number): Rpc {
  const step = Math.min(250, ms / 4);
  let left = ms;
  let last = 0;
  let running = false;
  const waiting = new Set<() => void>();
  const tick = () => {
    const now = Date.now();
    left -= Math.min(now - last, 2 * step);
    last = now;
    if (left <= 0) for (const give of [...waiting]) give();
    running = left > 0 && waiting.size > 0;
    if (running) setTimeout(tick, step);
  };
  return (method, params) =>
    new Promise((resolve, reject) => {
      const give = () => {
        waiting.delete(give);
        reject(new RpcError(`${method}: the testnet took longer than ${ms / 1000} s to answer`));
      };
      if (left <= 0) return give();
      waiting.add(give);
      if (!running) {
        running = true;
        last = Date.now();
        setTimeout(tick, step);
      }
      rpc(method, params).then(resolve, reject).finally(() => waiting.delete(give));
    });
}

export function makeRpc(o: RpcOptions = {}): Rpc {
  const url = o.url ?? TESTNET_RPC;
  const doFetch = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const attempts = o.attempts ?? 4;
  const timeoutMs = o.timeoutMs ?? 20_000;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let id = 0;

  const once = async (method: string, params?: Record<string, unknown>): Promise<unknown> => {
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const ask = async (): Promise<unknown> => {
      let res: Response;
      let body: { result?: unknown; error?: { code?: number; message?: string } };
      try {
        res = await doFetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: (id += 1), method, ...(params ? { params } : {}) }),
          ...(ctl ? { signal: ctl.signal } : {}),
        });
        if (!res.ok) throw new RpcError(`${method}: the RPC answered HTTP ${res.status}`, res.status, res.status === 429 || res.status >= 500);
        body = (await res.json()) as typeof body;
      } catch (err) {
        if (err instanceof RpcError) throw err;
        throw new RpcError(`${method}: the RPC could not be reached (${err instanceof Error ? err.message : String(err)})`, null, true);
      }
      if (body.error !== undefined) {
        const msg = body.error.message ?? JSON.stringify(body.error);
        throw new RpcError(`${method}: ${msg}`, body.error.code ?? null, BUSY.test(msg));
      }
      return body.result;
    };
    // The limit covers the body too: an answer can stall after its headers.
    return within(ask(), timeoutMs, () => {
      ctl?.abort();
      return new RpcError(`${method}: no answer from the testnet in ${timeoutMs / 1000} s`, null, true);
    });
  };

  return async (method, params) => {
    let last: unknown;
    for (let a = 1; a <= attempts; a += 1) {
      try {
        return await once(method, params);
      } catch (err) {
        last = err;
        if (!(err instanceof RpcError) || !err.transient || a === attempts) throw err;
        await sleep(Math.min(8000, 500 * 2 ** (a - 1)));
      }
    }
    throw last;
  };
}

/** Runs `tasks` with at most `limit` in flight, keeping their order in the result. */
export async function pool<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const out = new Array<T>(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      out[i] = await tasks[i]!();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return out;
}
