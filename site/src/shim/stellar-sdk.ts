/**
 * Stands in for @stellar/stellar-sdk in the page's bundle. The page reads
 * the chain with site/src/xdr.ts; it imports packages/chain/src/scval.ts only
 * for the conversions from decoded values to the contract's records, which
 * never call the SDK. The value builders of that file, which do, are not
 * used by the page and fail loudly if anything calls them. The one builder it
 * uses, a symbol for the registry's reads (packages/tools/src/registry-access.ts),
 * gives the page's own ScVal.
 */

import { sym } from "../xdr.js";

const unavailable = (what: string) => (): never => {
  throw new Error(`${what} is not part of the transparency page`);
};

export const Address = new Proxy(unavailable("Address"), { get: () => unavailable("Address") });
export const nativeToScVal = unavailable("nativeToScVal");
export const scValToNative = unavailable("scValToNative");
const ScVal = new Proxy({ scvSymbol: sym }, { get: (t, k) => (k === "scvSymbol" ? t.scvSymbol : unavailable(`xdr.ScVal.${String(k)}`)) });
export const xdr = new Proxy({}, { get: (_t, k) => (k === "ScVal" ? ScVal : new Proxy(unavailable("xdr"), { get: () => unavailable("xdr") })) });
