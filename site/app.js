/* Countersign transparency page: built by npm run site:build from site/src (MIT). Third-party code keeps its license comments. */
"use strict";
(() => {
  // site/src/shim/buffer.ts
  var HexBuffer = class _HexBuffer extends Uint8Array {
    static from(value, encoding) {
      if (typeof value === "string") {
        if (encoding !== "hex") throw new Error("only hex strings are supported here");
        const out2 = new _HexBuffer(value.length / 2);
        for (let i = 0; i < out2.length; i += 1) out2[i] = parseInt(value.slice(2 * i, 2 * i + 2), 16);
        return out2;
      }
      const bytes2 = value;
      const out = new _HexBuffer(bytes2.length);
      out.set(bytes2);
      return out;
    }
    static isBuffer(v) {
      return v instanceof _HexBuffer;
    }
    toString(encoding) {
      if (encoding === "hex") return Array.from(this, (x) => x.toString(16).padStart(2, "0")).join("");
      return super.toString();
    }
  };

  // site/src/archive.ts
  var ARCHIVE_KIND = "warrant-transparency-archive";
  var ARCHIVE_VERSION = 1;
  function notReady(record, registryClosed2) {
    const s2 = record.snapshot;
    if (!s2) return "its state could not be read";
    if (!s2.groupKey?.key) return "its guardians have not made their key yet";
    if (s2.registryKey !== s2.groupKey.key) return "its registry does not hold its guardians' key";
    return registryClosed2?.startsWith("nobody but the quorum's contract can replace") ? null : "its registry was not read as closed: an account can still replace the key, or the read failed";
  }
  function eventsOf(r) {
    return r.snapshot?.events ?? r.events ?? [];
  }
  function parseArchive(value) {
    const a = value;
    if (!a || typeof a !== "object" || a.kind !== ARCHIVE_KIND) throw new Error("not a Countersign transparency archive");
    if (a.version !== ARCHIVE_VERSION) throw new Error(`archive version ${String(a.version)}, expected ${ARCHIVE_VERSION}`);
    if (a.network !== "testnet") throw new Error("not a testnet archive");
    if (!a.records || typeof a.records !== "object" || !a.reference) throw new Error("archive without records");
    return a;
  }

  // site/src/compare.ts
  function canonical(v) {
    if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
    if (v !== null && typeof v === "object") {
      const o = v;
      return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
    }
    return JSON.stringify(v) ?? "null";
  }
  var eventIdentity = (e) => `${e.txHash}|${e.name}|${canonical(e.topics)}|${canonical(e.data)}`;
  function compareEvents(archived, archivedFrom, archivedTo, live, liveFrom) {
    const lo = Math.max(archivedFrom, liveFrom);
    const liveCount = /* @__PURE__ */ new Map();
    for (const e of live) if (e.ledger >= lo && e.ledger <= archivedTo) liveCount.set(eventIdentity(e), (liveCount.get(eventIdentity(e)) ?? 0) + 1);
    const archCount = /* @__PURE__ */ new Map();
    for (const e of archived) if (e.ledger >= lo && e.ledger <= archivedTo) archCount.set(eventIdentity(e), (archCount.get(eventIdentity(e)) ?? 0) + 1);
    let matched = 0;
    let archiveOnly = 0;
    const missingOnChain = [];
    const left = new Map(liveCount);
    for (const e of archived) {
      if (e.ledger < liveFrom) {
        archiveOnly += 1;
        continue;
      }
      if (e.ledger > archivedTo) continue;
      const k = eventIdentity(e);
      const n2 = left.get(k) ?? 0;
      if (n2 > 0) {
        left.set(k, n2 - 1);
        matched += 1;
      } else missingOnChain.push(e);
    }
    const archLeft = new Map(archCount);
    const missingInArchive = [];
    for (const e of live) {
      if (e.ledger < lo || e.ledger > archivedTo) continue;
      const k = eventIdentity(e);
      const n2 = archLeft.get(k) ?? 0;
      if (n2 > 0) archLeft.set(k, n2 - 1);
      else missingInArchive.push(e);
    }
    return { matched, archiveOnly, newSinceArchive: live.filter((e) => e.ledger > archivedTo).length, missingOnChain, missingInArchive };
  }
  function permanentFacts(r) {
    const f = /* @__PURE__ */ new Map();
    const put = (k, v) => {
      if (v !== null && v !== void 0) f.set(k, typeof v === "string" ? v : canonical(v));
    };
    put("wasm", r.wasmSha256);
    put("mode", r.mode);
    if (r.boundTo !== void 0) put("registry binds the auditor id to", r.boundTo);
    const s2 = r.snapshot;
    if (s2) {
      put("registry", s2.registry);
      put("auditor id", s2.auditorId);
      put("profile", { ...s2.profile, sunset: void 0 });
      const current = s2.generations?.at(-1)?.generation ?? 1;
      const shares2 = (generation, guardians2, verification) => {
        const of = generation === 1 ? "" : `generation ${generation} `;
        for (const g of guardians2) {
          put(`${of}guardian ${g.index} address`, g.address);
          put(`${of}guardian ${g.index} X25519 key`, g.x25519);
          if (g.suspended) put(`${of}guardian ${g.index} suspended in warrant`, g.suspendedIn);
        }
        verification.forEach((k, i) => put(`${of}verification key K_${i + 1}`, k));
      };
      for (const g of s2.generations ?? []) shares2(g.generation, g.guardians, g.verification);
      shares2(current, s2.guardians, s2.groupKey?.verification ?? []);
      for (const d2 of s2.dkg) {
        put(`key ceremony epoch ${d2.epoch} disqualified`, d2.phase === "Collecting" ? null : d2.disqualified);
        for (const x of d2.dealings) put(`key ceremony epoch ${d2.epoch} dealer ${x.dealer}`, { a0: x.a0, a1: x.a1, pok: x.pok });
        if (d2.phase !== "Collecting") put(`key ceremony epoch ${d2.epoch} outcome`, d2.phase);
      }
      if (s2.groupKey) put("group key", { epoch: s2.groupKey.epoch, key: s2.groupKey.key });
      for (const a of s2.authorities) {
        put(`authority ${a.address} key`, { key: a.key, x25519: a.x25519, labelHash: a.labelHash });
        if (a.state === "Active") put(`authority ${a.address} active`, true);
        for (const g of a.approvals) put(`authority ${a.address} endorsed by guardian ${g}`, true);
      }
      for (const wj of s2.warrants) {
        const w = wj.warrant;
        const p = `warrant ${wj.id}`;
        put(`${p} request`, { authority: w.authority, epoch: w.epoch, scopeHash: w.scopeHash, legalBasisHash: w.legalBasisHash, openedAt: w.openedAt, expiresAt: w.expiresAt, originalNoticeAt: w.originalNoticeAt });
        for (const g of w.approvals) put(`${p} approved by guardian ${g}`, true);
        for (const g of w.rejections) put(`${p} rejected by guardian ${g}`, true);
        if (w.decision !== "Pending") put(`${p} decision`, w.decision);
        for (const d2 of wj.deliveries) put(`${p} delivery of guardian ${d2.guardian}`, { bundleHash: d2.bundleHash, deliveredAt: d2.deliveredAt });
        for (const pub of wj.published) put(`${p} published bundle of guardian ${pub.guardian}`, pub.items);
        if (wj.scope) put(`${p} revealed scope`, wj.scope);
        if (w.lateFlaggedAt !== null) put(`${p} LATE recorded at`, w.lateFlaggedAt);
        wj.violations.forEach((v, i) => put(`${p} violation ${i + 1}`, v));
        wj.extensions.forEach((e, i) => put(`${p} extension ${i + 1}`, { orderHash: e.orderHash, previousNoticeAt: e.previousNoticeAt, newNoticeAt: e.newNoticeAt, approvers: e.approvers, recordedAt: e.recordedAt }));
      }
    } else if (r.older) {
      const o = r.older;
      put("registry", o.registry);
      put("auditor id", o.auditorId);
      put("public trail", o.publicTrail);
      for (const g of o.guardians) {
        put(`guardian ${g.index} address`, g.address);
        if (g.suspended) put(`guardian ${g.index} suspended in warrant`, g.suspendedIn);
      }
      put("group key", o.groupKey);
      for (const w of o.warrants) {
        const p = `warrant ${w.id}`;
        put(`${p} request`, { authority: w.authority, scopeHash: w.scopeHash, legalBasisHash: w.legalBasisHash, openedAt: w.openedAt, expiresAt: w.expiresAt, originalNoticeAt: w.originalNoticeAt });
        for (const g of w.approvals) put(`${p} approved by guardian ${g}`, true);
        for (const g of w.rejections) put(`${p} rejected by guardian ${g}`, true);
        if (w.decision && w.decision !== "Pending") put(`${p} decision`, w.decision);
        for (const g of w.delivered) put(`${p} delivery of guardian ${g}`, true);
        for (const g of w.published) put(`${p} published bundle of guardian ${g}`, true);
        if (w.revealedAt !== null) put(`${p} revealed at`, w.revealedAt);
        if (w.lateFlaggedAt !== null) put(`${p} LATE recorded at`, w.lateFlaggedAt);
        w.violations.forEach((v, i) => put(`${p} violation ${i + 1}`, v));
      }
    }
    return f;
  }
  var shortValue = (v) => v.length > 40 ? `${v.slice(0, 18)}...${v.slice(-12)}` : v;
  function compareRecords(archived, live) {
    const events = compareEvents(eventsOf(archived), archived.eventsFrom, archived.readAt.ledger, eventsOf(live), live.eventsFrom);
    const differences = [];
    for (const e of events.missingOnChain) differences.push(`event ${e.name} in transaction ${e.txHash.slice(0, 8)}... (ledger ${e.ledger}) is archived but not on chain`);
    for (const e of events.missingInArchive) differences.push(`event ${e.name} in transaction ${e.txHash.slice(0, 8)}... (ledger ${e.ledger}) is on chain but not in the archive`);
    const newFacts = [];
    const changed = [];
    let factsCompared = 0;
    let factsMatched = 0;
    const stateLive = live.format !== "unreadable";
    if (stateLive && archived.format !== "unreadable") {
      const a = permanentFacts(archived);
      const l = permanentFacts(live);
      for (const [k, v] of a) {
        factsCompared += 1;
        const w = l.get(k);
        if (w === v) factsMatched += 1;
        else differences.push(w === void 0 ? `${k}: archived as ${shortValue(v)}, missing on chain` : `${k}: archived as ${shortValue(v)}, chain says ${shortValue(w)}`);
      }
      for (const k of l.keys()) if (!a.has(k)) newFacts.push(k);
      const ak = archived.snapshot?.registryKey ?? archived.older?.registryKey ?? null;
      const lk = live.snapshot?.registryKey ?? live.older?.registryKey ?? null;
      if (ak !== lk) changed.push(`registry key: ${ak ? shortValue(ak) : "none"} in the archive, ${lk ? shortValue(lk) : "none"} now`);
      const states = (r) => new Map(r.snapshot?.warrants.map((w) => [w.id, w.status.state]) ?? r.older?.warrants.map((w) => [w.id, w.state ?? "?"]) ?? []);
      const as = states(archived);
      for (const [id, st] of states(live)) if (as.has(id) && as.get(id) !== st) changed.push(`warrant ${id}: ${as.get(id)} in the archive, ${st} now`);
    }
    const agreement = differences.length > 0 ? "differs" : stateLive && archived.format !== "unreadable" ? "match" : "events-only";
    return { agreement, factsCompared, factsMatched, differences, newFacts, changed, events };
  }

  // site/src/dom.ts
  var doc = null;
  function useDocument(d2) {
    doc = d2;
  }
  function d() {
    if (!doc) throw new Error("no document");
    return doc;
  }
  function append(parent, children) {
    if (children === null || children === void 0 || children === false) return;
    if (Array.isArray(children)) {
      for (const c of children) append(parent, c);
      return;
    }
    parent.appendChild(typeof children === "string" || typeof children === "number" ? d().createTextNode(String(children)) : children);
  }
  function h(tag, attrs = null, ...children) {
    const el = d().createElement(tag);
    for (const [k, v] of Object.entries(attrs ?? {})) {
      if (v === null || v === void 0 || v === false) continue;
      if (typeof v === "function") el.addEventListener(k.replace(/^on/, ""), v);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    append(el, children);
    return el;
  }
  var SVG_NS = "http://www.w3.org/2000/svg";
  function s(tag, attrs = null, ...children) {
    const el = d().createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs ?? {})) {
      if (v === null || v === void 0 || v === false || typeof v === "function") continue;
      el.setAttribute(k, v === true ? "" : String(v));
    }
    append(el, children);
    return el;
  }
  function replace(parent, ...children) {
    while (parent.firstChild) parent.removeChild(parent.firstChild);
    append(parent, children);
  }

  // site/src/shim/node-crypto.ts
  function randomBytes(n2) {
    const out = new Uint8Array(n2);
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  var unavailable = (what) => () => {
    throw new Error(`${what} is not part of the transparency page`);
  };
  var createCipheriv = unavailable("createCipheriv");
  var createDecipheriv = unavailable("createDecipheriv");
  var hkdfSync = unavailable("hkdfSync");
  var createHash = unavailable("createHash");

  // vendor/confidential-sdk/dist/crypto/constants.js
  var FR_MODULUS = 0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001n;
  var FP_MODULUS = 0x30644e72e131a029b85045b68181585d97816a916871ca8d3c208c16d87cfd47n;
  var G_X = 0x083e7911d835097629f0067531fc15cafd79a89beecb39903f69572c636f4a5an;
  var G_Y = 0x1a7f5efaad7f315c25a918f30cc8d7333fccab7ad7c90f14de81bcc528f9935dn;
  var H_X = 0x054aa86a73cb8a34525e5bbed6e43ba1198e860f5f3950268f71df4591bde402n;
  var H_Y = 0x209dcfbf2cfb57f9f6046f44d71ac6faf87254afc7407c04eb621a6287cac126n;
  var POSEIDON2_IV_BASE = 1n << 64n;
  var DOMAIN = {
    /** address_to_field(a) = Poseidon2(ADDRESS, lo, hi). */
    ADDRESS: 1n,
    /** vk = Poseidon2(VIEWING_KEY, sk, addr_f). */
    VIEWING_KEY: 2n,
    /** dvk = Poseidon2(DELEGATION_VIEWING_KEY, vk, op_i). */
    DELEGATION_VIEWING_KEY: 3n,
    /** r' = Poseidon2(SPEND_RANDOMNESS, vk, sigma). */
    SPEND_RANDOMNESS: 4n,
    /** r_transfer = Poseidon2(TRANSFER_BLINDING, s, sigma). */
    TRANSFER_BLINDING: 5n,
    /** v_tilde = v_transfer + Poseidon2(TRANSFER_AMOUNT, s, sigma). */
    TRANSFER_AMOUNT: 6n,
    /** b_tilde = v_new + Poseidon2(ENCRYPTED_BALANCE, vk, sigma). */
    ENCRYPTED_BALANCE: 7n,
    /** a_tilde = v_a + Poseidon2(ENCRYPTED_ALLOWANCE, dvk, sigma_a). */
    ENCRYPTED_ALLOWANCE: 8n,
    /** r_a = Poseidon2(ALLOWANCE_RANDOMNESS, dvk, sigma_a). */
    ALLOWANCE_RANDOMNESS: 9n,
    /** escrowed_dvk = dvk + Poseidon2(ESCROWED_DELEGATION_VIEWING_KEY, s, op_i). */
    ESCROWED_DELEGATION_VIEWING_KEY: 10n,
    /**
     * Sender / owner-auditor channel tag - the only tag squeezed three-wide:
     * lane 0 amount mask, lane 1 balance/allowance checkpoint mask, lane 2 the
     * escrow of the blinding the operation writes (W_a3 / T_a6 / S_a3 / O_a6).
     */
    AUDITOR_SENDER: 11n,
    /** Recipient-auditor channel tag, squeezed two-wide (T_a2 / O_a2). */
    AUDITOR_RECIPIENT: 12n,
    /**
     * ECDH shared-secret scalar extraction: `s = Poseidon2(ECDH_SHARED_SECRET,
     * S.x, S.y)` where `S = scalar · P`.
     *
     * Absorbing `S.y` (rather than taking `S.x` alone, as the previous revision
     * did) removes the negation invariance of an x-only extraction: `P` and
     * `-P = (P.x, -P.y)` share an x-coordinate, so `(scalar · P).x` mapped a key
     * and its negation - itself a valid, canonical registration - to the same
     * shared secret for every scalar. See {@link ecdh}.
     */
    ECDH_SHARED_SECRET: 13n,
    /**
     * Wallet-side deterministic ephemeral scalar:
     * `r_e = Poseidon2(EPHEMERAL_KEY, vk, sigma)` (`delta_eph`).
     *
     * Absorbed neither in a circuit nor on-chain - `r_e` is a free private
     * witness there (only `R_e = r_e·H` and `r_e ≠ 0` are constrained) - so this
     * is not part of the on-chain wire contract. It IS part of the CROSS-CLIENT
     * contract: two wallets serving the same account must derive the same `r_e`
     * or transfers sent from one are not disclosable from the other. The value
     * is therefore fixed by the protocol, not chosen locally.
     */
    EPHEMERAL_KEY: 14n,
    /**
     * Disclosure ciphertext to the disclosure recipient, aggregate variant
     * (`delta_disc_bind`, selective-disclosure/circuits/aggregate.md). Not yet
     * used: this SDK implements no aggregate disclosure.
     */
    DISCLOSURE_BIND: 15n,
    /**
     * Off-chain selective-disclosure ciphertext to a disclosure recipient:
     * `v_tilde_disc = v_transfer + Poseidon2(DISCLOSURE, s_disc, nu)` with
     * `s_disc = ecdh(r_disc, P_R)` (`delta_disc`). Value fixed by
     * docs/protocol/domain-separators.md; absorbed by
     * `circuits/disclosure/noir/*` (`DISCLOSURE`).
     *
     * 16 rather than 13: the circuit library uses 13 for {@link DOMAIN.ECDH_SHARED_SECRET},
     * and the disclosure circuits call `ecdh()` themselves - a shared tag would put
     * two unrelated two-input Poseidon calls on one domain inside a single circuit,
     * making a disclosure pad collide with an ECDH scalar.
     */
    DISCLOSURE: 16n,
    /**
     * Allowance-blinding escrow to the owner's auditor (S14):
     * `r_a_tilde_aud_s = r_a + Poseidon2(ESCROWED_ALLOWANCE_BLINDING_AUDITOR,
     * s_a_s, op_i)`. Absorbed inside the set_spender circuit, so it is on-chain
     * wire format.
     */
    ESCROWED_ALLOWANCE_BLINDING_AUDITOR: 17n
  };

  // vendor/confidential-sdk/dist/crypto/field.js
  function frMod(x) {
    const m = x % FR_MODULUS;
    return m < 0n ? m + FR_MODULUS : m;
  }
  function frAdd(a, b) {
    return frMod(a + b);
  }
  function toBytes32BE(x) {
    if (x < 0n || x >= 1n << 256n) {
      throw new RangeError(`value out of 256-bit range: ${x}`);
    }
    const out = new Uint8Array(32);
    let v = x;
    for (let i = 31; i >= 0; i--) {
      out[i] = Number(v & 0xffn);
      v >>= 8n;
    }
    return out;
  }
  function fromBytesBE(b) {
    let v = 0n;
    for (const byte of b)
      v = v << 8n | BigInt(byte);
    return v;
  }
  function toHex32(x) {
    return "0x" + frMod(x).toString(16).padStart(64, "0");
  }
  function rejectionSample(bytes32, nonzero = true) {
    if (bytes32.length !== 32) {
      throw new Error(`rejectionSample expects 32 bytes, got ${bytes32.length}`);
    }
    const masked = new Uint8Array(bytes32);
    masked[0] &= 63;
    const v = fromBytesBE(masked);
    if (v >= FR_MODULUS)
      return null;
    if (nonzero && v === 0n)
      return null;
    return v;
  }
  function randomScalar() {
    for (; ; ) {
      const bytes2 = new Uint8Array(32);
      crypto.getRandomValues(bytes2);
      const v = rejectionSample(bytes2);
      if (v !== null)
        return v;
    }
  }

  // node_modules/@noble/curves/node_modules/@noble/hashes/esm/utils.js
  /*! noble-hashes - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  function isBytes(a) {
    return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
  }
  function anumber(n2) {
    if (!Number.isSafeInteger(n2) || n2 < 0)
      throw new Error("positive integer expected, got " + n2);
  }
  function abytes(b, ...lengths) {
    if (!isBytes(b))
      throw new Error("Uint8Array expected");
    if (lengths.length > 0 && !lengths.includes(b.length))
      throw new Error("Uint8Array expected of length " + lengths + ", got length=" + b.length);
  }
  var hasHexBuiltin = /* @__PURE__ */ (() => (
    // @ts-ignore
    typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
  ))();
  var hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
  function bytesToHex(bytes2) {
    abytes(bytes2);
    if (hasHexBuiltin)
      return bytes2.toHex();
    let hex3 = "";
    for (let i = 0; i < bytes2.length; i++) {
      hex3 += hexes[bytes2[i]];
    }
    return hex3;
  }
  var asciis = { _0: 48, _9: 57, A: 65, F: 70, a: 97, f: 102 };
  function asciiToBase16(ch) {
    if (ch >= asciis._0 && ch <= asciis._9)
      return ch - asciis._0;
    if (ch >= asciis.A && ch <= asciis.F)
      return ch - (asciis.A - 10);
    if (ch >= asciis.a && ch <= asciis.f)
      return ch - (asciis.a - 10);
    return;
  }
  function hexToBytes(hex3) {
    if (typeof hex3 !== "string")
      throw new Error("hex string expected, got " + typeof hex3);
    if (hasHexBuiltin)
      return Uint8Array.fromHex(hex3);
    const hl = hex3.length;
    const al = hl / 2;
    if (hl % 2)
      throw new Error("hex string expected, got unpadded hex of length " + hl);
    const array = new Uint8Array(al);
    for (let ai = 0, hi = 0; ai < al; ai++, hi += 2) {
      const n1 = asciiToBase16(hex3.charCodeAt(hi));
      const n2 = asciiToBase16(hex3.charCodeAt(hi + 1));
      if (n1 === void 0 || n2 === void 0) {
        const char = hex3[hi] + hex3[hi + 1];
        throw new Error('hex string expected, got non-hex character "' + char + '" at index ' + hi);
      }
      array[ai] = n1 * 16 + n2;
    }
    return array;
  }
  function utf8ToBytes(str) {
    if (typeof str !== "string")
      throw new Error("string expected");
    return new Uint8Array(new TextEncoder().encode(str));
  }
  function concatBytes(...arrays) {
    let sum = 0;
    for (let i = 0; i < arrays.length; i++) {
      const a = arrays[i];
      abytes(a);
      sum += a.length;
    }
    const res = new Uint8Array(sum);
    for (let i = 0, pad = 0; i < arrays.length; i++) {
      const a = arrays[i];
      res.set(a, pad);
      pad += a.length;
    }
    return res;
  }

  // node_modules/@noble/curves/esm/utils.js
  /*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  var _0n = /* @__PURE__ */ BigInt(0);
  var _1n = /* @__PURE__ */ BigInt(1);
  function _abool2(value, title = "") {
    if (typeof value !== "boolean") {
      const prefix = title && `"${title}"`;
      throw new Error(prefix + "expected boolean, got type=" + typeof value);
    }
    return value;
  }
  function _abytes2(value, length, title = "") {
    const bytes2 = isBytes(value);
    const len = value?.length;
    const needsLen = length !== void 0;
    if (!bytes2 || needsLen && len !== length) {
      const prefix = title && `"${title}" `;
      const ofLen = needsLen ? ` of length ${length}` : "";
      const got = bytes2 ? `length=${len}` : `type=${typeof value}`;
      throw new Error(prefix + "expected Uint8Array" + ofLen + ", got " + got);
    }
    return value;
  }
  function hexToNumber(hex3) {
    if (typeof hex3 !== "string")
      throw new Error("hex string expected, got " + typeof hex3);
    return hex3 === "" ? _0n : BigInt("0x" + hex3);
  }
  function bytesToNumberBE(bytes2) {
    return hexToNumber(bytesToHex(bytes2));
  }
  function bytesToNumberLE(bytes2) {
    abytes(bytes2);
    return hexToNumber(bytesToHex(Uint8Array.from(bytes2).reverse()));
  }
  function numberToBytesBE(n2, len) {
    return hexToBytes(n2.toString(16).padStart(len * 2, "0"));
  }
  function numberToBytesLE(n2, len) {
    return numberToBytesBE(n2, len).reverse();
  }
  function ensureBytes(title, hex3, expectedLength) {
    let res;
    if (typeof hex3 === "string") {
      try {
        res = hexToBytes(hex3);
      } catch (e) {
        throw new Error(title + " must be hex string or Uint8Array, cause: " + e);
      }
    } else if (isBytes(hex3)) {
      res = Uint8Array.from(hex3);
    } else {
      throw new Error(title + " must be hex string or Uint8Array");
    }
    const len = res.length;
    if (typeof expectedLength === "number" && len !== expectedLength)
      throw new Error(title + " of length " + expectedLength + " expected, got " + len);
    return res;
  }
  function bitLen(n2) {
    let len;
    for (len = 0; n2 > _0n; n2 >>= _1n, len += 1)
      ;
    return len;
  }
  var bitMask = (n2) => (_1n << BigInt(n2)) - _1n;
  function isHash(val) {
    return typeof val === "function" && Number.isSafeInteger(val.outputLen);
  }
  function _validateObject(object, fields, optFields = {}) {
    if (!object || typeof object !== "object")
      throw new Error("expected valid options object");
    function checkField(fieldName, expectedType, isOpt) {
      const val = object[fieldName];
      if (isOpt && val === void 0)
        return;
      const current = typeof val;
      if (current !== expectedType || val === null)
        throw new Error(`param "${fieldName}" is invalid: expected ${expectedType}, got ${current}`);
    }
    Object.entries(fields).forEach(([k, v]) => checkField(k, v, false));
    Object.entries(optFields).forEach(([k, v]) => checkField(k, v, true));
  }
  function memoized(fn) {
    const map = /* @__PURE__ */ new WeakMap();
    return (arg, ...args) => {
      const val = map.get(arg);
      if (val !== void 0)
        return val;
      const computed = fn(arg, ...args);
      map.set(arg, computed);
      return computed;
    };
  }

  // node_modules/@noble/curves/esm/abstract/modular.js
  /*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  var _0n2 = BigInt(0);
  var _1n2 = BigInt(1);
  var _2n = /* @__PURE__ */ BigInt(2);
  var _3n = /* @__PURE__ */ BigInt(3);
  var _4n = /* @__PURE__ */ BigInt(4);
  var _5n = /* @__PURE__ */ BigInt(5);
  var _7n = /* @__PURE__ */ BigInt(7);
  var _8n = /* @__PURE__ */ BigInt(8);
  var _9n = /* @__PURE__ */ BigInt(9);
  var _16n = /* @__PURE__ */ BigInt(16);
  function mod(a, b) {
    const result = a % b;
    return result >= _0n2 ? result : b + result;
  }
  function invert(number, modulo) {
    if (number === _0n2)
      throw new Error("invert: expected non-zero number");
    if (modulo <= _0n2)
      throw new Error("invert: expected positive modulus, got " + modulo);
    let a = mod(number, modulo);
    let b = modulo;
    let x = _0n2, y = _1n2, u = _1n2, v = _0n2;
    while (a !== _0n2) {
      const q = b / a;
      const r = b % a;
      const m = x - u * q;
      const n2 = y - v * q;
      b = a, a = r, x = u, y = v, u = m, v = n2;
    }
    const gcd = b;
    if (gcd !== _1n2)
      throw new Error("invert: does not exist");
    return mod(x, modulo);
  }
  function assertIsSquare(Fp2, root, n2) {
    if (!Fp2.eql(Fp2.sqr(root), n2))
      throw new Error("Cannot find square root");
  }
  function sqrt3mod4(Fp2, n2) {
    const p1div4 = (Fp2.ORDER + _1n2) / _4n;
    const root = Fp2.pow(n2, p1div4);
    assertIsSquare(Fp2, root, n2);
    return root;
  }
  function sqrt5mod8(Fp2, n2) {
    const p5div8 = (Fp2.ORDER - _5n) / _8n;
    const n22 = Fp2.mul(n2, _2n);
    const v = Fp2.pow(n22, p5div8);
    const nv = Fp2.mul(n2, v);
    const i = Fp2.mul(Fp2.mul(nv, _2n), v);
    const root = Fp2.mul(nv, Fp2.sub(i, Fp2.ONE));
    assertIsSquare(Fp2, root, n2);
    return root;
  }
  function sqrt9mod16(P) {
    const Fp_ = Field(P);
    const tn = tonelliShanks(P);
    const c1 = tn(Fp_, Fp_.neg(Fp_.ONE));
    const c2 = tn(Fp_, c1);
    const c3 = tn(Fp_, Fp_.neg(c1));
    const c4 = (P + _7n) / _16n;
    return (Fp2, n2) => {
      let tv1 = Fp2.pow(n2, c4);
      let tv2 = Fp2.mul(tv1, c1);
      const tv3 = Fp2.mul(tv1, c2);
      const tv4 = Fp2.mul(tv1, c3);
      const e1 = Fp2.eql(Fp2.sqr(tv2), n2);
      const e2 = Fp2.eql(Fp2.sqr(tv3), n2);
      tv1 = Fp2.cmov(tv1, tv2, e1);
      tv2 = Fp2.cmov(tv4, tv3, e2);
      const e3 = Fp2.eql(Fp2.sqr(tv2), n2);
      const root = Fp2.cmov(tv1, tv2, e3);
      assertIsSquare(Fp2, root, n2);
      return root;
    };
  }
  function tonelliShanks(P) {
    if (P < _3n)
      throw new Error("sqrt is not defined for small field");
    let Q = P - _1n2;
    let S = 0;
    while (Q % _2n === _0n2) {
      Q /= _2n;
      S++;
    }
    let Z = _2n;
    const _Fp = Field(P);
    while (FpLegendre(_Fp, Z) === 1) {
      if (Z++ > 1e3)
        throw new Error("Cannot find square root: probably non-prime P");
    }
    if (S === 1)
      return sqrt3mod4;
    let cc = _Fp.pow(Z, Q);
    const Q1div2 = (Q + _1n2) / _2n;
    return function tonelliSlow(Fp2, n2) {
      if (Fp2.is0(n2))
        return n2;
      if (FpLegendre(Fp2, n2) !== 1)
        throw new Error("Cannot find square root");
      let M = S;
      let c = Fp2.mul(Fp2.ONE, cc);
      let t = Fp2.pow(n2, Q);
      let R = Fp2.pow(n2, Q1div2);
      while (!Fp2.eql(t, Fp2.ONE)) {
        if (Fp2.is0(t))
          return Fp2.ZERO;
        let i = 1;
        let t_tmp = Fp2.sqr(t);
        while (!Fp2.eql(t_tmp, Fp2.ONE)) {
          i++;
          t_tmp = Fp2.sqr(t_tmp);
          if (i === M)
            throw new Error("Cannot find square root");
        }
        const exponent = _1n2 << BigInt(M - i - 1);
        const b = Fp2.pow(c, exponent);
        M = i;
        c = Fp2.sqr(b);
        t = Fp2.mul(t, c);
        R = Fp2.mul(R, b);
      }
      return R;
    };
  }
  function FpSqrt(P) {
    if (P % _4n === _3n)
      return sqrt3mod4;
    if (P % _8n === _5n)
      return sqrt5mod8;
    if (P % _16n === _9n)
      return sqrt9mod16(P);
    return tonelliShanks(P);
  }
  var FIELD_FIELDS = [
    "create",
    "isValid",
    "is0",
    "neg",
    "inv",
    "sqrt",
    "sqr",
    "eql",
    "add",
    "sub",
    "mul",
    "pow",
    "div",
    "addN",
    "subN",
    "mulN",
    "sqrN"
  ];
  function validateField(field2) {
    const initial = {
      ORDER: "bigint",
      MASK: "bigint",
      BYTES: "number",
      BITS: "number"
    };
    const opts = FIELD_FIELDS.reduce((map, val) => {
      map[val] = "function";
      return map;
    }, initial);
    _validateObject(field2, opts);
    return field2;
  }
  function FpPow(Fp2, num2, power) {
    if (power < _0n2)
      throw new Error("invalid exponent, negatives unsupported");
    if (power === _0n2)
      return Fp2.ONE;
    if (power === _1n2)
      return num2;
    let p = Fp2.ONE;
    let d2 = num2;
    while (power > _0n2) {
      if (power & _1n2)
        p = Fp2.mul(p, d2);
      d2 = Fp2.sqr(d2);
      power >>= _1n2;
    }
    return p;
  }
  function FpInvertBatch(Fp2, nums2, passZero = false) {
    const inverted = new Array(nums2.length).fill(passZero ? Fp2.ZERO : void 0);
    const multipliedAcc = nums2.reduce((acc, num2, i) => {
      if (Fp2.is0(num2))
        return acc;
      inverted[i] = acc;
      return Fp2.mul(acc, num2);
    }, Fp2.ONE);
    const invertedAcc = Fp2.inv(multipliedAcc);
    nums2.reduceRight((acc, num2, i) => {
      if (Fp2.is0(num2))
        return acc;
      inverted[i] = Fp2.mul(acc, inverted[i]);
      return Fp2.mul(acc, num2);
    }, invertedAcc);
    return inverted;
  }
  function FpLegendre(Fp2, n2) {
    const p1mod2 = (Fp2.ORDER - _1n2) / _2n;
    const powered = Fp2.pow(n2, p1mod2);
    const yes = Fp2.eql(powered, Fp2.ONE);
    const zero = Fp2.eql(powered, Fp2.ZERO);
    const no = Fp2.eql(powered, Fp2.neg(Fp2.ONE));
    if (!yes && !zero && !no)
      throw new Error("invalid Legendre symbol result");
    return yes ? 1 : zero ? 0 : -1;
  }
  function nLength(n2, nBitLength) {
    if (nBitLength !== void 0)
      anumber(nBitLength);
    const _nBitLength = nBitLength !== void 0 ? nBitLength : n2.toString(2).length;
    const nByteLength = Math.ceil(_nBitLength / 8);
    return { nBitLength: _nBitLength, nByteLength };
  }
  function Field(ORDER, bitLenOrOpts, isLE = false, opts = {}) {
    if (ORDER <= _0n2)
      throw new Error("invalid field: expected ORDER > 0, got " + ORDER);
    let _nbitLength = void 0;
    let _sqrt = void 0;
    let modFromBytes = false;
    let allowedLengths = void 0;
    if (typeof bitLenOrOpts === "object" && bitLenOrOpts != null) {
      if (opts.sqrt || isLE)
        throw new Error("cannot specify opts in two arguments");
      const _opts = bitLenOrOpts;
      if (_opts.BITS)
        _nbitLength = _opts.BITS;
      if (_opts.sqrt)
        _sqrt = _opts.sqrt;
      if (typeof _opts.isLE === "boolean")
        isLE = _opts.isLE;
      if (typeof _opts.modFromBytes === "boolean")
        modFromBytes = _opts.modFromBytes;
      allowedLengths = _opts.allowedLengths;
    } else {
      if (typeof bitLenOrOpts === "number")
        _nbitLength = bitLenOrOpts;
      if (opts.sqrt)
        _sqrt = opts.sqrt;
    }
    const { nBitLength: BITS, nByteLength: BYTES } = nLength(ORDER, _nbitLength);
    if (BYTES > 2048)
      throw new Error("invalid field: expected ORDER of <= 2048 bytes");
    let sqrtP;
    const f = Object.freeze({
      ORDER,
      isLE,
      BITS,
      BYTES,
      MASK: bitMask(BITS),
      ZERO: _0n2,
      ONE: _1n2,
      allowedLengths,
      create: (num2) => mod(num2, ORDER),
      isValid: (num2) => {
        if (typeof num2 !== "bigint")
          throw new Error("invalid field element: expected bigint, got " + typeof num2);
        return _0n2 <= num2 && num2 < ORDER;
      },
      is0: (num2) => num2 === _0n2,
      // is valid and invertible
      isValidNot0: (num2) => !f.is0(num2) && f.isValid(num2),
      isOdd: (num2) => (num2 & _1n2) === _1n2,
      neg: (num2) => mod(-num2, ORDER),
      eql: (lhs, rhs) => lhs === rhs,
      sqr: (num2) => mod(num2 * num2, ORDER),
      add: (lhs, rhs) => mod(lhs + rhs, ORDER),
      sub: (lhs, rhs) => mod(lhs - rhs, ORDER),
      mul: (lhs, rhs) => mod(lhs * rhs, ORDER),
      pow: (num2, power) => FpPow(f, num2, power),
      div: (lhs, rhs) => mod(lhs * invert(rhs, ORDER), ORDER),
      // Same as above, but doesn't normalize
      sqrN: (num2) => num2 * num2,
      addN: (lhs, rhs) => lhs + rhs,
      subN: (lhs, rhs) => lhs - rhs,
      mulN: (lhs, rhs) => lhs * rhs,
      inv: (num2) => invert(num2, ORDER),
      sqrt: _sqrt || ((n2) => {
        if (!sqrtP)
          sqrtP = FpSqrt(ORDER);
        return sqrtP(f, n2);
      }),
      toBytes: (num2) => isLE ? numberToBytesLE(num2, BYTES) : numberToBytesBE(num2, BYTES),
      fromBytes: (bytes2, skipValidation = true) => {
        if (allowedLengths) {
          if (!allowedLengths.includes(bytes2.length) || bytes2.length > BYTES) {
            throw new Error("Field.fromBytes: expected " + allowedLengths + " bytes, got " + bytes2.length);
          }
          const padded = new Uint8Array(BYTES);
          padded.set(bytes2, isLE ? 0 : padded.length - bytes2.length);
          bytes2 = padded;
        }
        if (bytes2.length !== BYTES)
          throw new Error("Field.fromBytes: expected " + BYTES + " bytes, got " + bytes2.length);
        let scalar = isLE ? bytesToNumberLE(bytes2) : bytesToNumberBE(bytes2);
        if (modFromBytes)
          scalar = mod(scalar, ORDER);
        if (!skipValidation) {
          if (!f.isValid(scalar))
            throw new Error("invalid field element: outside of range 0..ORDER");
        }
        return scalar;
      },
      // TODO: we don't need it here, move out to separate fn
      invertBatch: (lst) => FpInvertBatch(f, lst),
      // We can't move this out because Fp6, Fp12 implement it
      // and it's unclear what to return in there.
      cmov: (a, b, c) => c ? b : a
    });
    return Object.freeze(f);
  }

  // node_modules/@noble/curves/esm/abstract/curve.js
  /*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  var _0n3 = BigInt(0);
  var _1n3 = BigInt(1);
  function negateCt(condition, item) {
    const neg = item.negate();
    return condition ? neg : item;
  }
  function normalizeZ(c, points) {
    const invertedZs = FpInvertBatch(c.Fp, points.map((p) => p.Z));
    return points.map((p, i) => c.fromAffine(p.toAffine(invertedZs[i])));
  }
  function validateW(W, bits) {
    if (!Number.isSafeInteger(W) || W <= 0 || W > bits)
      throw new Error("invalid window size, expected [1.." + bits + "], got W=" + W);
  }
  function calcWOpts(W, scalarBits) {
    validateW(W, scalarBits);
    const windows = Math.ceil(scalarBits / W) + 1;
    const windowSize = 2 ** (W - 1);
    const maxNumber = 2 ** W;
    const mask = bitMask(W);
    const shiftBy = BigInt(W);
    return { windows, windowSize, mask, maxNumber, shiftBy };
  }
  function calcOffsets(n2, window2, wOpts) {
    const { windowSize, mask, maxNumber, shiftBy } = wOpts;
    let wbits = Number(n2 & mask);
    let nextN = n2 >> shiftBy;
    if (wbits > windowSize) {
      wbits -= maxNumber;
      nextN += _1n3;
    }
    const offsetStart = window2 * windowSize;
    const offset = offsetStart + Math.abs(wbits) - 1;
    const isZero = wbits === 0;
    const isNeg = wbits < 0;
    const isNegF = window2 % 2 !== 0;
    const offsetF = offsetStart;
    return { nextN, offset, isZero, isNeg, isNegF, offsetF };
  }
  function validateMSMPoints(points, c) {
    if (!Array.isArray(points))
      throw new Error("array expected");
    points.forEach((p, i) => {
      if (!(p instanceof c))
        throw new Error("invalid point at index " + i);
    });
  }
  function validateMSMScalars(scalars, field2) {
    if (!Array.isArray(scalars))
      throw new Error("array of scalars expected");
    scalars.forEach((s2, i) => {
      if (!field2.isValid(s2))
        throw new Error("invalid scalar at index " + i);
    });
  }
  var pointPrecomputes = /* @__PURE__ */ new WeakMap();
  var pointWindowSizes = /* @__PURE__ */ new WeakMap();
  function getW(P) {
    return pointWindowSizes.get(P) || 1;
  }
  function assert0(n2) {
    if (n2 !== _0n3)
      throw new Error("invalid wNAF");
  }
  var wNAF = class {
    // Parametrized with a given Point class (not individual point)
    constructor(Point, bits) {
      this.BASE = Point.BASE;
      this.ZERO = Point.ZERO;
      this.Fn = Point.Fn;
      this.bits = bits;
    }
    // non-const time multiplication ladder
    _unsafeLadder(elm, n2, p = this.ZERO) {
      let d2 = elm;
      while (n2 > _0n3) {
        if (n2 & _1n3)
          p = p.add(d2);
        d2 = d2.double();
        n2 >>= _1n3;
      }
      return p;
    }
    /**
     * Creates a wNAF precomputation window. Used for caching.
     * Default window size is set by `utils.precompute()` and is equal to 8.
     * Number of precomputed points depends on the curve size:
     * 2^(𝑊−1) * (Math.ceil(𝑛 / 𝑊) + 1), where:
     * - 𝑊 is the window size
     * - 𝑛 is the bitlength of the curve order.
     * For a 256-bit curve and window size 8, the number of precomputed points is 128 * 33 = 4224.
     * @param point Point instance
     * @param W window size
     * @returns precomputed point tables flattened to a single array
     */
    precomputeWindow(point, W) {
      const { windows, windowSize } = calcWOpts(W, this.bits);
      const points = [];
      let p = point;
      let base = p;
      for (let window2 = 0; window2 < windows; window2++) {
        base = p;
        points.push(base);
        for (let i = 1; i < windowSize; i++) {
          base = base.add(p);
          points.push(base);
        }
        p = base.double();
      }
      return points;
    }
    /**
     * Implements ec multiplication using precomputed tables and w-ary non-adjacent form.
     * More compact implementation:
     * https://github.com/paulmillr/noble-secp256k1/blob/47cb1669b6e506ad66b35fe7d76132ae97465da2/index.ts#L502-L541
     * @returns real and fake (for const-time) points
     */
    wNAF(W, precomputes, n2) {
      if (!this.Fn.isValid(n2))
        throw new Error("invalid scalar");
      let p = this.ZERO;
      let f = this.BASE;
      const wo = calcWOpts(W, this.bits);
      for (let window2 = 0; window2 < wo.windows; window2++) {
        const { nextN, offset, isZero, isNeg, isNegF, offsetF } = calcOffsets(n2, window2, wo);
        n2 = nextN;
        if (isZero) {
          f = f.add(negateCt(isNegF, precomputes[offsetF]));
        } else {
          p = p.add(negateCt(isNeg, precomputes[offset]));
        }
      }
      assert0(n2);
      return { p, f };
    }
    /**
     * Implements ec unsafe (non const-time) multiplication using precomputed tables and w-ary non-adjacent form.
     * @param acc accumulator point to add result of multiplication
     * @returns point
     */
    wNAFUnsafe(W, precomputes, n2, acc = this.ZERO) {
      const wo = calcWOpts(W, this.bits);
      for (let window2 = 0; window2 < wo.windows; window2++) {
        if (n2 === _0n3)
          break;
        const { nextN, offset, isZero, isNeg } = calcOffsets(n2, window2, wo);
        n2 = nextN;
        if (isZero) {
          continue;
        } else {
          const item = precomputes[offset];
          acc = acc.add(isNeg ? item.negate() : item);
        }
      }
      assert0(n2);
      return acc;
    }
    getPrecomputes(W, point, transform) {
      let comp = pointPrecomputes.get(point);
      if (!comp) {
        comp = this.precomputeWindow(point, W);
        if (W !== 1) {
          if (typeof transform === "function")
            comp = transform(comp);
          pointPrecomputes.set(point, comp);
        }
      }
      return comp;
    }
    cached(point, scalar, transform) {
      const W = getW(point);
      return this.wNAF(W, this.getPrecomputes(W, point, transform), scalar);
    }
    unsafe(point, scalar, transform, prev) {
      const W = getW(point);
      if (W === 1)
        return this._unsafeLadder(point, scalar, prev);
      return this.wNAFUnsafe(W, this.getPrecomputes(W, point, transform), scalar, prev);
    }
    // We calculate precomputes for elliptic curve point multiplication
    // using windowed method. This specifies window size and
    // stores precomputed values. Usually only base point would be precomputed.
    createCache(P, W) {
      validateW(W, this.bits);
      pointWindowSizes.set(P, W);
      pointPrecomputes.delete(P);
    }
    hasCache(elm) {
      return getW(elm) !== 1;
    }
  };
  function mulEndoUnsafe(Point, point, k1, k2) {
    let acc = point;
    let p1 = Point.ZERO;
    let p2 = Point.ZERO;
    while (k1 > _0n3 || k2 > _0n3) {
      if (k1 & _1n3)
        p1 = p1.add(acc);
      if (k2 & _1n3)
        p2 = p2.add(acc);
      acc = acc.double();
      k1 >>= _1n3;
      k2 >>= _1n3;
    }
    return { p1, p2 };
  }
  function pippenger(c, fieldN, points, scalars) {
    validateMSMPoints(points, c);
    validateMSMScalars(scalars, fieldN);
    const plength = points.length;
    const slength = scalars.length;
    if (plength !== slength)
      throw new Error("arrays of points and scalars must have equal length");
    const zero = c.ZERO;
    const wbits = bitLen(BigInt(plength));
    let windowSize = 1;
    if (wbits > 12)
      windowSize = wbits - 3;
    else if (wbits > 4)
      windowSize = wbits - 2;
    else if (wbits > 0)
      windowSize = 2;
    const MASK = bitMask(windowSize);
    const buckets = new Array(Number(MASK) + 1).fill(zero);
    const lastBits = Math.floor((fieldN.BITS - 1) / windowSize) * windowSize;
    let sum = zero;
    for (let i = lastBits; i >= 0; i -= windowSize) {
      buckets.fill(zero);
      for (let j = 0; j < slength; j++) {
        const scalar = scalars[j];
        const wbits2 = Number(scalar >> BigInt(i) & MASK);
        buckets[wbits2] = buckets[wbits2].add(points[j]);
      }
      let resI = zero;
      for (let j = buckets.length - 1, sumI = zero; j > 0; j--) {
        sumI = sumI.add(buckets[j]);
        resI = resI.add(sumI);
      }
      sum = sum.add(resI);
      if (i !== 0)
        for (let j = 0; j < windowSize; j++)
          sum = sum.double();
    }
    return sum;
  }
  function createField(order, field2, isLE) {
    if (field2) {
      if (field2.ORDER !== order)
        throw new Error("Field.ORDER must match order: Fp == p, Fn == n");
      validateField(field2);
      return field2;
    } else {
      return Field(order, { isLE });
    }
  }
  function _createCurveFields(type, CURVE, curveOpts = {}, FpFnLE) {
    if (FpFnLE === void 0)
      FpFnLE = type === "edwards";
    if (!CURVE || typeof CURVE !== "object")
      throw new Error(`expected valid ${type} CURVE object`);
    for (const p of ["p", "n", "h"]) {
      const val = CURVE[p];
      if (!(typeof val === "bigint" && val > _0n3))
        throw new Error(`CURVE.${p} must be positive bigint`);
    }
    const Fp2 = createField(CURVE.p, curveOpts.Fp, FpFnLE);
    const Fn = createField(CURVE.n, curveOpts.Fn, FpFnLE);
    const _b = type === "weierstrass" ? "b" : "d";
    const params = ["Gx", "Gy", "a", _b];
    for (const p of params) {
      if (!Fp2.isValid(CURVE[p]))
        throw new Error(`CURVE.${p} must be valid field element of CURVE.Fp`);
    }
    CURVE = Object.freeze(Object.assign({}, CURVE));
    return { CURVE, Fp: Fp2, Fn };
  }

  // node_modules/@noble/curves/esm/abstract/weierstrass.js
  /*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  var divNearest = (num2, den) => (num2 + (num2 >= 0 ? den : -den) / _2n2) / den;
  function _splitEndoScalar(k, basis, n2) {
    const [[a1, b1], [a2, b2]] = basis;
    const c1 = divNearest(b2 * k, n2);
    const c2 = divNearest(-b1 * k, n2);
    let k1 = k - c1 * a1 - c2 * a2;
    let k2 = -c1 * b1 - c2 * b2;
    const k1neg = k1 < _0n4;
    const k2neg = k2 < _0n4;
    if (k1neg)
      k1 = -k1;
    if (k2neg)
      k2 = -k2;
    const MAX_NUM = bitMask(Math.ceil(bitLen(n2) / 2)) + _1n4;
    if (k1 < _0n4 || k1 >= MAX_NUM || k2 < _0n4 || k2 >= MAX_NUM) {
      throw new Error("splitScalar (endomorphism): failed, k=" + k);
    }
    return { k1neg, k1, k2neg, k2 };
  }
  var _0n4 = BigInt(0);
  var _1n4 = BigInt(1);
  var _2n2 = BigInt(2);
  var _3n2 = BigInt(3);
  var _4n2 = BigInt(4);
  function _normFnElement(Fn, key) {
    const { BYTES: expected } = Fn;
    let num2;
    if (typeof key === "bigint") {
      num2 = key;
    } else {
      let bytes2 = ensureBytes("private key", key);
      try {
        num2 = Fn.fromBytes(bytes2);
      } catch (error) {
        throw new Error(`invalid private key: expected ui8a of size ${expected}, got ${typeof key}`);
      }
    }
    if (!Fn.isValidNot0(num2))
      throw new Error("invalid private key: out of range [1..N-1]");
    return num2;
  }
  function weierstrassN(params, extraOpts = {}) {
    const validated = _createCurveFields("weierstrass", params, extraOpts);
    const { Fp: Fp2, Fn } = validated;
    let CURVE = validated.CURVE;
    const { h: cofactor, n: CURVE_ORDER } = CURVE;
    _validateObject(extraOpts, {}, {
      allowInfinityPoint: "boolean",
      clearCofactor: "function",
      isTorsionFree: "function",
      fromBytes: "function",
      toBytes: "function",
      endo: "object",
      wrapPrivateKey: "boolean"
    });
    const { endo } = extraOpts;
    if (endo) {
      if (!Fp2.is0(CURVE.a) || typeof endo.beta !== "bigint" || !Array.isArray(endo.basises)) {
        throw new Error('invalid endo: expected "beta": bigint and "basises": array');
      }
    }
    const lengths = getWLengths(Fp2, Fn);
    function assertCompressionIsSupported() {
      if (!Fp2.isOdd)
        throw new Error("compression is not supported: Field does not have .isOdd()");
    }
    function pointToBytes2(_c, point, isCompressed) {
      const { x, y } = point.toAffine();
      const bx = Fp2.toBytes(x);
      _abool2(isCompressed, "isCompressed");
      if (isCompressed) {
        assertCompressionIsSupported();
        const hasEvenY = !Fp2.isOdd(y);
        return concatBytes(pprefix(hasEvenY), bx);
      } else {
        return concatBytes(Uint8Array.of(4), bx, Fp2.toBytes(y));
      }
    }
    function pointFromBytes2(bytes2) {
      _abytes2(bytes2, void 0, "Point");
      const { publicKey: comp, publicKeyUncompressed: uncomp } = lengths;
      const length = bytes2.length;
      const head = bytes2[0];
      const tail = bytes2.subarray(1);
      if (length === comp && (head === 2 || head === 3)) {
        const x = Fp2.fromBytes(tail);
        if (!Fp2.isValid(x))
          throw new Error("bad point: is not on curve, wrong x");
        const y2 = weierstrassEquation(x);
        let y;
        try {
          y = Fp2.sqrt(y2);
        } catch (sqrtError) {
          const err = sqrtError instanceof Error ? ": " + sqrtError.message : "";
          throw new Error("bad point: is not on curve, sqrt error" + err);
        }
        assertCompressionIsSupported();
        const isYOdd = Fp2.isOdd(y);
        const isHeadOdd = (head & 1) === 1;
        if (isHeadOdd !== isYOdd)
          y = Fp2.neg(y);
        return { x, y };
      } else if (length === uncomp && head === 4) {
        const L = Fp2.BYTES;
        const x = Fp2.fromBytes(tail.subarray(0, L));
        const y = Fp2.fromBytes(tail.subarray(L, L * 2));
        if (!isValidXY(x, y))
          throw new Error("bad point: is not on curve");
        return { x, y };
      } else {
        throw new Error(`bad point: got length ${length}, expected compressed=${comp} or uncompressed=${uncomp}`);
      }
    }
    const encodePoint = extraOpts.toBytes || pointToBytes2;
    const decodePoint = extraOpts.fromBytes || pointFromBytes2;
    function weierstrassEquation(x) {
      const x2 = Fp2.sqr(x);
      const x3 = Fp2.mul(x2, x);
      return Fp2.add(Fp2.add(x3, Fp2.mul(x, CURVE.a)), CURVE.b);
    }
    function isValidXY(x, y) {
      const left = Fp2.sqr(y);
      const right = weierstrassEquation(x);
      return Fp2.eql(left, right);
    }
    if (!isValidXY(CURVE.Gx, CURVE.Gy))
      throw new Error("bad curve params: generator point");
    const _4a3 = Fp2.mul(Fp2.pow(CURVE.a, _3n2), _4n2);
    const _27b2 = Fp2.mul(Fp2.sqr(CURVE.b), BigInt(27));
    if (Fp2.is0(Fp2.add(_4a3, _27b2)))
      throw new Error("bad curve params: a or b");
    function acoord(title, n2, banZero = false) {
      if (!Fp2.isValid(n2) || banZero && Fp2.is0(n2))
        throw new Error(`bad point coordinate ${title}`);
      return n2;
    }
    function aprjpoint(other) {
      if (!(other instanceof Point))
        throw new Error("ProjectivePoint expected");
    }
    function splitEndoScalarN(k) {
      if (!endo || !endo.basises)
        throw new Error("no endo");
      return _splitEndoScalar(k, endo.basises, Fn.ORDER);
    }
    const toAffineMemo = memoized((p, iz) => {
      const { X, Y, Z } = p;
      if (Fp2.eql(Z, Fp2.ONE))
        return { x: X, y: Y };
      const is0 = p.is0();
      if (iz == null)
        iz = is0 ? Fp2.ONE : Fp2.inv(Z);
      const x = Fp2.mul(X, iz);
      const y = Fp2.mul(Y, iz);
      const zz = Fp2.mul(Z, iz);
      if (is0)
        return { x: Fp2.ZERO, y: Fp2.ZERO };
      if (!Fp2.eql(zz, Fp2.ONE))
        throw new Error("invZ was invalid");
      return { x, y };
    });
    const assertValidMemo = memoized((p) => {
      if (p.is0()) {
        if (extraOpts.allowInfinityPoint && !Fp2.is0(p.Y))
          return;
        throw new Error("bad point: ZERO");
      }
      const { x, y } = p.toAffine();
      if (!Fp2.isValid(x) || !Fp2.isValid(y))
        throw new Error("bad point: x or y not field elements");
      if (!isValidXY(x, y))
        throw new Error("bad point: equation left != right");
      if (!p.isTorsionFree())
        throw new Error("bad point: not in prime-order subgroup");
      return true;
    });
    function finishEndo(endoBeta, k1p, k2p, k1neg, k2neg) {
      k2p = new Point(Fp2.mul(k2p.X, endoBeta), k2p.Y, k2p.Z);
      k1p = negateCt(k1neg, k1p);
      k2p = negateCt(k2neg, k2p);
      return k1p.add(k2p);
    }
    class Point {
      /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
      constructor(X, Y, Z) {
        this.X = acoord("x", X);
        this.Y = acoord("y", Y, true);
        this.Z = acoord("z", Z);
        Object.freeze(this);
      }
      static CURVE() {
        return CURVE;
      }
      /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
      static fromAffine(p) {
        const { x, y } = p || {};
        if (!p || !Fp2.isValid(x) || !Fp2.isValid(y))
          throw new Error("invalid affine point");
        if (p instanceof Point)
          throw new Error("projective point not allowed");
        if (Fp2.is0(x) && Fp2.is0(y))
          return Point.ZERO;
        return new Point(x, y, Fp2.ONE);
      }
      static fromBytes(bytes2) {
        const P = Point.fromAffine(decodePoint(_abytes2(bytes2, void 0, "point")));
        P.assertValidity();
        return P;
      }
      static fromHex(hex3) {
        return Point.fromBytes(ensureBytes("pointHex", hex3));
      }
      get x() {
        return this.toAffine().x;
      }
      get y() {
        return this.toAffine().y;
      }
      /**
       *
       * @param windowSize
       * @param isLazy true will defer table computation until the first multiplication
       * @returns
       */
      precompute(windowSize = 8, isLazy = true) {
        wnaf.createCache(this, windowSize);
        if (!isLazy)
          this.multiply(_3n2);
        return this;
      }
      // TODO: return `this`
      /** A point on curve is valid if it conforms to equation. */
      assertValidity() {
        assertValidMemo(this);
      }
      hasEvenY() {
        const { y } = this.toAffine();
        if (!Fp2.isOdd)
          throw new Error("Field doesn't support isOdd");
        return !Fp2.isOdd(y);
      }
      /** Compare one point to another. */
      equals(other) {
        aprjpoint(other);
        const { X: X1, Y: Y1, Z: Z1 } = this;
        const { X: X2, Y: Y2, Z: Z2 } = other;
        const U1 = Fp2.eql(Fp2.mul(X1, Z2), Fp2.mul(X2, Z1));
        const U2 = Fp2.eql(Fp2.mul(Y1, Z2), Fp2.mul(Y2, Z1));
        return U1 && U2;
      }
      /** Flips point to one corresponding to (x, -y) in Affine coordinates. */
      negate() {
        return new Point(this.X, Fp2.neg(this.Y), this.Z);
      }
      // Renes-Costello-Batina exception-free doubling formula.
      // There is 30% faster Jacobian formula, but it is not complete.
      // https://eprint.iacr.org/2015/1060, algorithm 3
      // Cost: 8M + 3S + 3*a + 2*b3 + 15add.
      double() {
        const { a, b } = CURVE;
        const b3 = Fp2.mul(b, _3n2);
        const { X: X1, Y: Y1, Z: Z1 } = this;
        let X3 = Fp2.ZERO, Y3 = Fp2.ZERO, Z3 = Fp2.ZERO;
        let t0 = Fp2.mul(X1, X1);
        let t1 = Fp2.mul(Y1, Y1);
        let t2 = Fp2.mul(Z1, Z1);
        let t3 = Fp2.mul(X1, Y1);
        t3 = Fp2.add(t3, t3);
        Z3 = Fp2.mul(X1, Z1);
        Z3 = Fp2.add(Z3, Z3);
        X3 = Fp2.mul(a, Z3);
        Y3 = Fp2.mul(b3, t2);
        Y3 = Fp2.add(X3, Y3);
        X3 = Fp2.sub(t1, Y3);
        Y3 = Fp2.add(t1, Y3);
        Y3 = Fp2.mul(X3, Y3);
        X3 = Fp2.mul(t3, X3);
        Z3 = Fp2.mul(b3, Z3);
        t2 = Fp2.mul(a, t2);
        t3 = Fp2.sub(t0, t2);
        t3 = Fp2.mul(a, t3);
        t3 = Fp2.add(t3, Z3);
        Z3 = Fp2.add(t0, t0);
        t0 = Fp2.add(Z3, t0);
        t0 = Fp2.add(t0, t2);
        t0 = Fp2.mul(t0, t3);
        Y3 = Fp2.add(Y3, t0);
        t2 = Fp2.mul(Y1, Z1);
        t2 = Fp2.add(t2, t2);
        t0 = Fp2.mul(t2, t3);
        X3 = Fp2.sub(X3, t0);
        Z3 = Fp2.mul(t2, t1);
        Z3 = Fp2.add(Z3, Z3);
        Z3 = Fp2.add(Z3, Z3);
        return new Point(X3, Y3, Z3);
      }
      // Renes-Costello-Batina exception-free addition formula.
      // There is 30% faster Jacobian formula, but it is not complete.
      // https://eprint.iacr.org/2015/1060, algorithm 1
      // Cost: 12M + 0S + 3*a + 3*b3 + 23add.
      add(other) {
        aprjpoint(other);
        const { X: X1, Y: Y1, Z: Z1 } = this;
        const { X: X2, Y: Y2, Z: Z2 } = other;
        let X3 = Fp2.ZERO, Y3 = Fp2.ZERO, Z3 = Fp2.ZERO;
        const a = CURVE.a;
        const b3 = Fp2.mul(CURVE.b, _3n2);
        let t0 = Fp2.mul(X1, X2);
        let t1 = Fp2.mul(Y1, Y2);
        let t2 = Fp2.mul(Z1, Z2);
        let t3 = Fp2.add(X1, Y1);
        let t4 = Fp2.add(X2, Y2);
        t3 = Fp2.mul(t3, t4);
        t4 = Fp2.add(t0, t1);
        t3 = Fp2.sub(t3, t4);
        t4 = Fp2.add(X1, Z1);
        let t5 = Fp2.add(X2, Z2);
        t4 = Fp2.mul(t4, t5);
        t5 = Fp2.add(t0, t2);
        t4 = Fp2.sub(t4, t5);
        t5 = Fp2.add(Y1, Z1);
        X3 = Fp2.add(Y2, Z2);
        t5 = Fp2.mul(t5, X3);
        X3 = Fp2.add(t1, t2);
        t5 = Fp2.sub(t5, X3);
        Z3 = Fp2.mul(a, t4);
        X3 = Fp2.mul(b3, t2);
        Z3 = Fp2.add(X3, Z3);
        X3 = Fp2.sub(t1, Z3);
        Z3 = Fp2.add(t1, Z3);
        Y3 = Fp2.mul(X3, Z3);
        t1 = Fp2.add(t0, t0);
        t1 = Fp2.add(t1, t0);
        t2 = Fp2.mul(a, t2);
        t4 = Fp2.mul(b3, t4);
        t1 = Fp2.add(t1, t2);
        t2 = Fp2.sub(t0, t2);
        t2 = Fp2.mul(a, t2);
        t4 = Fp2.add(t4, t2);
        t0 = Fp2.mul(t1, t4);
        Y3 = Fp2.add(Y3, t0);
        t0 = Fp2.mul(t5, t4);
        X3 = Fp2.mul(t3, X3);
        X3 = Fp2.sub(X3, t0);
        t0 = Fp2.mul(t3, t1);
        Z3 = Fp2.mul(t5, Z3);
        Z3 = Fp2.add(Z3, t0);
        return new Point(X3, Y3, Z3);
      }
      subtract(other) {
        return this.add(other.negate());
      }
      is0() {
        return this.equals(Point.ZERO);
      }
      /**
       * Constant time multiplication.
       * Uses wNAF method. Windowed method may be 10% faster,
       * but takes 2x longer to generate and consumes 2x memory.
       * Uses precomputes when available.
       * Uses endomorphism for Koblitz curves.
       * @param scalar by which the point would be multiplied
       * @returns New point
       */
      multiply(scalar) {
        const { endo: endo2 } = extraOpts;
        if (!Fn.isValidNot0(scalar))
          throw new Error("invalid scalar: out of range");
        let point, fake;
        const mul2 = (n2) => wnaf.cached(this, n2, (p) => normalizeZ(Point, p));
        if (endo2) {
          const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(scalar);
          const { p: k1p, f: k1f } = mul2(k1);
          const { p: k2p, f: k2f } = mul2(k2);
          fake = k1f.add(k2f);
          point = finishEndo(endo2.beta, k1p, k2p, k1neg, k2neg);
        } else {
          const { p, f } = mul2(scalar);
          point = p;
          fake = f;
        }
        return normalizeZ(Point, [point, fake])[0];
      }
      /**
       * Non-constant-time multiplication. Uses double-and-add algorithm.
       * It's faster, but should only be used when you don't care about
       * an exposed secret key e.g. sig verification, which works over *public* keys.
       */
      multiplyUnsafe(sc) {
        const { endo: endo2 } = extraOpts;
        const p = this;
        if (!Fn.isValid(sc))
          throw new Error("invalid scalar: out of range");
        if (sc === _0n4 || p.is0())
          return Point.ZERO;
        if (sc === _1n4)
          return p;
        if (wnaf.hasCache(this))
          return this.multiply(sc);
        if (endo2) {
          const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(sc);
          const { p1, p2 } = mulEndoUnsafe(Point, p, k1, k2);
          return finishEndo(endo2.beta, p1, p2, k1neg, k2neg);
        } else {
          return wnaf.unsafe(p, sc);
        }
      }
      multiplyAndAddUnsafe(Q, a, b) {
        const sum = this.multiplyUnsafe(a).add(Q.multiplyUnsafe(b));
        return sum.is0() ? void 0 : sum;
      }
      /**
       * Converts Projective point to affine (x, y) coordinates.
       * @param invertedZ Z^-1 (inverted zero) - optional, precomputation is useful for invertBatch
       */
      toAffine(invertedZ) {
        return toAffineMemo(this, invertedZ);
      }
      /**
       * Checks whether Point is free of torsion elements (is in prime subgroup).
       * Always torsion-free for cofactor=1 curves.
       */
      isTorsionFree() {
        const { isTorsionFree } = extraOpts;
        if (cofactor === _1n4)
          return true;
        if (isTorsionFree)
          return isTorsionFree(Point, this);
        return wnaf.unsafe(this, CURVE_ORDER).is0();
      }
      clearCofactor() {
        const { clearCofactor } = extraOpts;
        if (cofactor === _1n4)
          return this;
        if (clearCofactor)
          return clearCofactor(Point, this);
        return this.multiplyUnsafe(cofactor);
      }
      isSmallOrder() {
        return this.multiplyUnsafe(cofactor).is0();
      }
      toBytes(isCompressed = true) {
        _abool2(isCompressed, "isCompressed");
        this.assertValidity();
        return encodePoint(Point, this, isCompressed);
      }
      toHex(isCompressed = true) {
        return bytesToHex(this.toBytes(isCompressed));
      }
      toString() {
        return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
      }
      // TODO: remove
      get px() {
        return this.X;
      }
      get py() {
        return this.X;
      }
      get pz() {
        return this.Z;
      }
      toRawBytes(isCompressed = true) {
        return this.toBytes(isCompressed);
      }
      _setWindowSize(windowSize) {
        this.precompute(windowSize);
      }
      static normalizeZ(points) {
        return normalizeZ(Point, points);
      }
      static msm(points, scalars) {
        return pippenger(Point, Fn, points, scalars);
      }
      static fromPrivateKey(privateKey) {
        return Point.BASE.multiply(_normFnElement(Fn, privateKey));
      }
    }
    Point.BASE = new Point(CURVE.Gx, CURVE.Gy, Fp2.ONE);
    Point.ZERO = new Point(Fp2.ZERO, Fp2.ONE, Fp2.ZERO);
    Point.Fp = Fp2;
    Point.Fn = Fn;
    const bits = Fn.BITS;
    const wnaf = new wNAF(Point, extraOpts.endo ? Math.ceil(bits / 2) : bits);
    Point.BASE.precompute(8);
    return Point;
  }
  function pprefix(hasEvenY) {
    return Uint8Array.of(hasEvenY ? 2 : 3);
  }
  function getWLengths(Fp2, Fn) {
    return {
      secretKey: Fn.BYTES,
      publicKey: 1 + Fp2.BYTES,
      publicKeyUncompressed: 1 + 2 * Fp2.BYTES,
      publicKeyHasPrefix: true,
      signature: 2 * Fn.BYTES
    };
  }

  // node_modules/@zkpassport/poseidon2/dist/esm/core/field.js
  var F1Field = class {
    constructor(prime) {
      this.zero = BigInt(0);
      this.one = BigInt(1);
      this.prime = prime;
    }
    e(x) {
      if (typeof x === "bigint") {
        return x % this.prime;
      } else {
        return BigInt(x) % this.prime;
      }
    }
    add(x, y) {
      return (x + y) % this.prime;
    }
    sub(x, y) {
      return (this.prime + x - y) % this.prime;
    }
    mul(x, y) {
      return x * y % this.prime;
    }
    square(x) {
      return x * x % this.prime;
    }
    div(x, y) {
      return x / y % this.prime;
    }
  };

  // node_modules/@zkpassport/poseidon2/dist/esm/core/poseidon2.js
  var Poseidon2 = class {
    constructor(params, primeField) {
      this.params = params;
      this.primeField = primeField;
    }
    getT() {
      return this.params.t;
    }
    sbox(input) {
      return input.map((x) => this.sboxP(x));
    }
    sboxP(input) {
      const input2 = this.primeField.square(input);
      if (this.params.d == 3) {
        return this.primeField.mul(input2, input);
      } else if (this.params.d == 5) {
        return this.primeField.mul(this.primeField.square(input2), input);
      } else if (this.params.d == 7) {
        return this.primeField.mul(this.primeField.square(input2), this.primeField.mul(input2, input));
      } else {
        throw new Error("Invalid d paramter, must be 3, 5 or 7");
      }
    }
    matmulExternal(input) {
      const t = this.params.t;
      if (t == 2) {
        const sum = this.primeField.add(input[0], input[1]);
        input[0] = this.primeField.add(input[0], sum);
        input[1] = this.primeField.add(input[1], sum);
      } else if (t == 3) {
        const sum = this.primeField.add(this.primeField.add(input[0], input[1]), input[2]);
        input[0] = this.primeField.add(input[0], sum);
        input[1] = this.primeField.add(input[1], sum);
        input[2] = this.primeField.add(input[2], sum);
      } else if (t == 4 || t == 8 || t == 12 || t == 16 || t == 20 || t == 24) {
        const t4 = t / 4;
        for (let i = 0; i < t4; i++) {
          const startIndex = i * 4;
          let t_0 = input[startIndex];
          t_0 = this.primeField.add(t_0, input[startIndex + 1]);
          let t_1 = input[startIndex + 2];
          t_1 = this.primeField.add(t_1, input[startIndex + 3]);
          let t_2 = input[startIndex + 1];
          t_2 = this.primeField.add(t_2, t_2);
          t_2 = this.primeField.add(t_2, t_1);
          let t_3 = input[startIndex + 3];
          t_3 = this.primeField.add(t_3, t_3);
          t_3 = this.primeField.add(t_3, t_0);
          let t_4 = t_1;
          t_4 = this.primeField.add(t_4, t_4);
          t_4 = this.primeField.add(t_4, t_4);
          t_4 = this.primeField.add(t_4, t_3);
          let t_5 = t_0;
          t_5 = this.primeField.add(t_5, t_5);
          t_5 = this.primeField.add(t_5, t_5);
          t_5 = this.primeField.add(t_5, t_2);
          let t_6 = t_3;
          t_6 = this.primeField.add(t_6, t_5);
          let t_7 = t_2;
          t_7 = this.primeField.add(t_7, t_4);
          input[startIndex] = t_6;
          input[startIndex + 1] = t_5;
          input[startIndex + 2] = t_7;
          input[startIndex + 3] = t_4;
        }
        if (t > 4) {
          const stored = [
            this.primeField.zero,
            this.primeField.zero,
            this.primeField.zero,
            this.primeField.zero
          ];
          for (let l = 0; l < 4; l++) {
            stored[l] = input[l];
            for (let j = 1; j < t4; j++) {
              stored[l] = this.primeField.add(stored[l], input[4 * j + l]);
            }
          }
          for (let i = 0; i < input.length; i++) {
            input[i] = this.primeField.add(input[i], stored[i % 4]);
          }
        }
      } else {
        throw new Error("Invalid t parameter, must be 2, 3, 4, 8, 12, 16, 20 or 24");
      }
      return input;
    }
    matmulInternal(input) {
      const t = this.params.t;
      if (t == 2) {
        const sum = this.primeField.add(input[0], input[1]);
        input[0] = this.primeField.add(input[0], sum);
        input[1] = this.primeField.add(this.primeField.add(input[1], input[1]), sum);
      } else if (t == 3) {
        const sum = this.primeField.add(this.primeField.add(input[0], input[1]), input[2]);
        input[0] = this.primeField.add(input[0], sum);
        input[1] = this.primeField.add(input[1], sum);
        input[2] = this.primeField.add(this.primeField.add(input[2], input[2]), sum);
      } else if (t == 4 || t == 8 || t == 12 || t == 16 || t == 20 || t == 24) {
        let sum = input[0];
        for (let i = 1; i < t; i++) {
          sum = this.primeField.add(sum, input[i]);
        }
        for (let i = 0; i < input.length; i++) {
          input[i] = this.primeField.add(this.primeField.mul(this.params.mat_internal_diag_m_1[i], input[i]), sum);
        }
      } else {
        throw new Error("Invalid t parameter, must be 2, 3, 4, 8, 12, 16, 20 or 24");
      }
      return input;
    }
    permute(input) {
      const t = this.params.t;
      if (input.length != t) {
        throw new Error("Invalid input length");
      }
      let current_state = input;
      this.matmulExternal(current_state);
      for (let r = 0; r < this.params.rounds_f_beginning; r++) {
        current_state = this.addRc(current_state, this.params.round_constants[r]);
        current_state = this.sbox(current_state);
        this.matmulExternal(current_state);
      }
      const p_end = this.params.rounds_f_beginning + this.params.rounds_p;
      for (let r = this.params.rounds_f_beginning; r < p_end; r++) {
        current_state[0] = this.primeField.add(current_state[0], this.params.round_constants[r][0]);
        current_state[0] = this.sboxP(current_state[0]);
        this.matmulInternal(current_state);
      }
      for (let r = p_end; r < this.params.rounds; r++) {
        current_state = this.addRc(current_state, this.params.round_constants[r]);
        current_state = this.sbox(current_state);
        this.matmulExternal(current_state);
      }
      return current_state;
    }
    addRc(input, rc) {
      return input.map((a, i) => this.primeField.add(a, rc[i]));
    }
  };

  // node_modules/@zkpassport/poseidon2/dist/esm/core/poseidon2params.js
  function getPoseidon2Params(t, d2, rounds_f, rounds_p, mat_internal_diag_m_1, mat_internal, round_constants) {
    const r = rounds_f / 2;
    const rounds = rounds_f + rounds_p;
    return {
      t,
      d: d2,
      rounds_f_beginning: r,
      rounds_p,
      rounds_f_end: r,
      rounds,
      mat_internal_diag_m_1,
      _mat_internal: mat_internal,
      round_constants
    };
  }

  // node_modules/@zkpassport/poseidon2/dist/esm/bn254/constants.js
  var MAT_DIAG4_M_1 = [
    BigInt("0x10dc6e9c006ea38b04b1e03b4bd9490c0d03f98929ca1d7fb56821fd19d3b6e7"),
    BigInt("0x0c28145b6a44df3e0149b3d0a30b3bb599df9756d4dd9b84a86b38cfb45a740b"),
    BigInt("0x00544b8338791518b2c7645a50392798b21f75bb60e3596170067d00141cac15"),
    BigInt("0x222c01175718386f2e2e82eb122789e352e105a3b8fa852613bc534433ee428b")
  ];
  var MAT_INTERNAL4 = [
    [
      BigInt("0x10dc6e9c006ea38b04b1e03b4bd9490c0d03f98929ca1d7fb56821fd19d3b6e8"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001")
    ],
    [
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0c28145b6a44df3e0149b3d0a30b3bb599df9756d4dd9b84a86b38cfb45a740c"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001")
    ],
    [
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x00544b8338791518b2c7645a50392798b21f75bb60e3596170067d00141cac16"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001")
    ],
    [
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000001"),
      BigInt("0x222c01175718386f2e2e82eb122789e352e105a3b8fa852613bc534433ee428c")
    ]
  ];
  var RC4 = [
    [
      BigInt("0x19b849f69450b06848da1d39bd5e4a4302bb86744edc26238b0878e269ed23e5"),
      BigInt("0x265ddfe127dd51bd7239347b758f0a1320eb2cc7450acc1dad47f80c8dcf34d6"),
      BigInt("0x199750ec472f1809e0f66a545e1e51624108ac845015c2aa3dfc36bab497d8aa"),
      BigInt("0x157ff3fe65ac7208110f06a5f74302b14d743ea25067f0ffd032f787c7f1cdf8")
    ],
    [
      BigInt("0x2e49c43c4569dd9c5fd35ac45fca33f10b15c590692f8beefe18f4896ac94902"),
      BigInt("0x0e35fb89981890520d4aef2b6d6506c3cb2f0b6973c24fa82731345ffa2d1f1e"),
      BigInt("0x251ad47cb15c4f1105f109ae5e944f1ba9d9e7806d667ffec6fe723002e0b996"),
      BigInt("0x13da07dc64d428369873e97160234641f8beb56fdd05e5f3563fa39d9c22df4e")
    ],
    [
      BigInt("0x0c009b84e650e6d23dc00c7dccef7483a553939689d350cd46e7b89055fd4738"),
      BigInt("0x011f16b1c63a854f01992e3956f42d8b04eb650c6d535eb0203dec74befdca06"),
      BigInt("0x0ed69e5e383a688f209d9a561daa79612f3f78d0467ad45485df07093f367549"),
      BigInt("0x04dba94a7b0ce9e221acad41472b6bbe3aec507f5eb3d33f463672264c9f789b")
    ],
    [
      BigInt("0x0a3f2637d840f3a16eb094271c9d237b6036757d4bb50bf7ce732ff1d4fa28e8"),
      BigInt("0x259a666f129eea198f8a1c502fdb38fa39b1f075569564b6e54a485d1182323f"),
      BigInt("0x28bf7459c9b2f4c6d8e7d06a4ee3a47f7745d4271038e5157a32fdf7ede0d6a1"),
      BigInt("0x0a1ca941f057037526ea200f489be8d4c37c85bbcce6a2aeec91bd6941432447")
    ],
    [
      BigInt("0x0c6f8f958be0e93053d7fd4fc54512855535ed1539f051dcb43a26fd926361cf"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x123106a93cd17578d426e8128ac9d90aa9e8a00708e296e084dd57e69caaf811"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x26e1ba52ad9285d97dd3ab52f8e840085e8fa83ff1e8f1877b074867cd2dee75"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1cb55cad7bd133de18a64c5c47b9c97cbe4d8b7bf9e095864471537e6a4ae2c5"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1dcd73e46acd8f8e0e2c7ce04bde7f6d2a53043d5060a41c7143f08e6e9055d0"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x011003e32f6d9c66f5852f05474a4def0cda294a0eb4e9b9b12b9bb4512e5574"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2b1e809ac1d10ab29ad5f20d03a57dfebadfe5903f58bafed7c508dd2287ae8c"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2539de1785b735999fb4dac35ee17ed0ef995d05ab2fc5faeaa69ae87bcec0a5"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0c246c5a2ef8ee0126497f222b3e0a0ef4e1c3d41c86d46e43982cb11d77951d"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x192089c4974f68e95408148f7c0632edbb09e6a6ad1a1c2f3f0305f5d03b527b"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1eae0ad8ab68b2f06a0ee36eeb0d0c058529097d91096b756d8fdc2fb5a60d85"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x179190e5d0e22179e46f8282872abc88db6e2fdc0dee99e69768bd98c5d06bfb"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x29bb9e2c9076732576e9a81c7ac4b83214528f7db00f31bf6cafe794a9b3cd1c"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x225d394e42207599403efd0c2464a90d52652645882aac35b10e590e6e691e08"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x064760623c25c8cf753d238055b444532be13557451c087de09efd454b23fd59"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x10ba3a0e01df92e87f301c4b716d8a394d67f4bf42a75c10922910a78f6b5b87"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0e070bf53f8451b24f9c6e96b0c2a801cb511bc0c242eb9d361b77693f21471c"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1b94cd61b051b04dd39755ff93821a73ccd6cb11d2491d8aa7f921014de252fb"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1d7cb39bafb8c744e148787a2e70230f9d4e917d5713bb050487b5aa7d74070b"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2ec93189bd1ab4f69117d0fe980c80ff8785c2961829f701bb74ac1f303b17db"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2db366bfdd36d277a692bb825b86275beac404a19ae07a9082ea46bd83517926"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x062100eb485db06269655cf186a68532985275428450359adc99cec6960711b8"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0761d33c66614aaa570e7f1e8244ca1120243f92fa59e4f900c567bf41f5a59b"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x20fc411a114d13992c2705aa034e3f315d78608a0f7de4ccf7a72e494855ad0d"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x25b5c004a4bdfcb5add9ec4e9ab219ba102c67e8b3effb5fc3a30f317250bc5a"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x23b1822d278ed632a494e58f6df6f5ed038b186d8474155ad87e7dff62b37f4b"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x22734b4c5c3f9493606c4ba9012499bf0f14d13bfcfcccaa16102a29cc2f69e0"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x26c0c8fe09eb30b7e27a74dc33492347e5bdff409aa3610254413d3fad795ce5"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x070dd0ccb6bd7bbae88eac03fa1fbb26196be3083a809829bbd626df348ccad9"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x12b6595bdb329b6fb043ba78bb28c3bec2c0a6de46d8c5ad6067c4ebfd4250da"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x248d97d7f76283d63bec30e7a5876c11c06fca9b275c671c5e33d95bb7e8d729"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1a306d439d463b0816fc6fd64cc939318b45eb759ddde4aa106d15d9bd9baaaa"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x28a8f8372e3c38daced7c00421cb4621f4f1b54ddc27821b0d62d3d6ec7c56cf"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0094975717f9a8a8bb35152f24d43294071ce320c829f388bc852183e1e2ce7e"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x04d5ee4c3aa78f7d80fde60d716480d3593f74d4f653ae83f4103246db2e8d65"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2a6cf5e9aa03d4336349ad6fb8ed2269c7bef54b8822cc76d08495c12efde187"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2304d31eaab960ba9274da43e19ddeb7f792180808fd6e43baae48d7efcba3f3"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x03fd9ac865a4b2a6d5e7009785817249bff08a7e0726fcb4e1c11d39d199f0b0"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x00b7258ded52bbda2248404d55ee5044798afc3a209193073f7954d4d63b0b64"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x159f81ada0771799ec38fca2d4bf65ebb13d3a74f3298db36272c5ca65e92d9a"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1ef90e67437fbc8550237a75bc28e3bb9000130ea25f0c5471e144cf4264431f"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1e65f838515e5ff0196b49aa41a2d2568df739bc176b08ec95a79ed82932e30d"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2b1b045def3a166cec6ce768d079ba74b18c844e570e1f826575c1068c94c33f"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0832e5753ceb0ff6402543b1109229c165dc2d73bef715e3f1c6e07c168bb173"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x02f614e9cedfb3dc6b762ae0a37d41bab1b841c2e8b6451bc5a8e3c390b6ad16"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0e2427d38bd46a60dd640b8e362cad967370ebb777bedff40f6a0be27e7ed705"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0493630b7c670b6deb7c84d414e7ce79049f0ec098c3c7c50768bbe29214a53a"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x22ead100e8e482674decdab17066c5a26bb1515355d5461a3dc06cc85327cea9"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x25b3e56e655b42cdaae2626ed2554d48583f1ae35626d04de5084e0b6d2a6f16"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1e32752ada8836ef5837a6cde8ff13dbb599c336349e4c584b4fdc0a0cf6f9d0"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2fa2a871c15a387cc50f68f6f3c3455b23c00995f05078f672a9864074d412e5"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x2f569b8a9a4424c9278e1db7311e889f54ccbf10661bab7fcd18e7c7a7d83505"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x044cb455110a8fdd531ade530234c518a7df93f7332ffd2144165374b246b43d"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x227808de93906d5d420246157f2e42b191fe8c90adfe118178ddc723a5319025"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x02fcca2934e046bc623adead873579865d03781ae090ad4a8579d2e7a6800355"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x0ef915f0ac120b876abccceb344a1d36bad3f3c5ab91a8ddcbec2e060d8befac"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000"),
      BigInt("0x0000000000000000000000000000000000000000000000000000000000000000")
    ],
    [
      BigInt("0x1797130f4b7a3e1777eb757bc6f287f6ab0fb85f6be63b09f3b16ef2b1405d38"),
      BigInt("0x0a76225dc04170ae3306c85abab59e608c7f497c20156d4d36c668555decc6e5"),
      BigInt("0x1fffb9ec1992d66ba1e77a7b93209af6f8fa76d48acb664796174b5326a31a5c"),
      BigInt("0x25721c4fc15a3f2853b57c338fa538d85f8fbba6c6b9c6090611889b797b9c5f")
    ],
    [
      BigInt("0x0c817fd42d5f7a41215e3d07ba197216adb4c3790705da95eb63b982bfcaf75a"),
      BigInt("0x13abe3f5239915d39f7e13c2c24970b6df8cf86ce00a22002bc15866e52b5a96"),
      BigInt("0x2106feea546224ea12ef7f39987a46c85c1bc3dc29bdbd7a92cd60acb4d391ce"),
      BigInt("0x21ca859468a746b6aaa79474a37dab49f1ca5a28c748bc7157e1b3345bb0f959")
    ],
    [
      BigInt("0x05ccd6255c1e6f0c5cf1f0df934194c62911d14d0321662a8f1a48999e34185b"),
      BigInt("0x0f0e34a64b70a626e464d846674c4c8816c4fb267fe44fe6ea28678cb09490a4"),
      BigInt("0x0558531a4e25470c6157794ca36d0e9647dbfcfe350d64838f5b1a8a2de0d4bf"),
      BigInt("0x09d3dca9173ed2faceea125157683d18924cadad3f655a60b72f5864961f1455")
    ],
    [
      BigInt("0x0328cbd54e8c0913493f866ed03d218bf23f92d68aaec48617d4c722e5bd4335"),
      BigInt("0x2bf07216e2aff0a223a487b1a7094e07e79e7bcc9798c648ee3347dd5329d34b"),
      BigInt("0x1daf345a58006b736499c583cb76c316d6f78ed6a6dffc82111e11a63fe412df"),
      BigInt("0x176563472456aaa746b694c60e1823611ef39039b2edc7ff391e6f2293d2c404")
    ]
  ];

  // node_modules/@zkpassport/poseidon2/dist/esm/bn254/instance.js
  var bn254Field = new F1Field(BigInt("21888242871839275222246405745257275088548364400416034343698204186575808495617"));
  var instance = null;
  function getPoseidon2BN254() {
    if (!instance) {
      instance = new Poseidon2(getPoseidon2Params(4, 5, 8, 56, MAT_DIAG4_M_1, MAT_INTERNAL4, RC4), bn254Field);
    }
    return instance;
  }

  // node_modules/@zkpassport/poseidon2/dist/esm/bn254/hash.js
  var F = getPoseidon2BN254().primeField;
  var permute = getPoseidon2BN254().permute.bind(getPoseidon2BN254());
  var Mode;
  (function(Mode3) {
    Mode3[Mode3["ABSORB"] = 0] = "ABSORB";
    Mode3[Mode3["SQUEEZE"] = 1] = "SQUEEZE";
  })(Mode || (Mode = {}));

  // node_modules/@zkpassport/poseidon2/dist/esm/bn254/hash-async.js
  var F2 = getPoseidon2BN254().primeField;
  var permute2 = getPoseidon2BN254().permute.bind(getPoseidon2BN254());
  var Mode2;
  (function(Mode3) {
    Mode3[Mode3["ABSORB"] = 0] = "ABSORB";
    Mode3[Mode3["SQUEEZE"] = 1] = "SQUEEZE";
  })(Mode2 || (Mode2 = {}));

  // node_modules/@zkpassport/poseidon2/dist/esm/bn254/index.js
  var permute3 = (input) => getPoseidon2BN254().permute(input);
  var F3 = getPoseidon2BN254().primeField;

  // vendor/confidential-sdk/dist/crypto/poseidon2.js
  function sponge(inputs) {
    const m = inputs.length;
    const iv = frMod(BigInt(m) * POSEIDON2_IV_BASE);
    let state = [0n, 0n, 0n, iv];
    const full = Math.floor(m / 3);
    for (let i = 0; i < full; i++) {
      state[0] = frAdd(state[0], inputs[i * 3]);
      state[1] = frAdd(state[1], inputs[i * 3 + 1]);
      state[2] = frAdd(state[2], inputs[i * 3 + 2]);
      state = permute3(state);
    }
    const remainder = m - full * 3;
    if (remainder !== 0 || m === 0) {
      for (let i = 0; i < remainder; i++) {
        state[i] = frAdd(state[i], inputs[full * 3 + i]);
      }
      state = permute3(state);
    }
    return state[0];
  }
  function poseidonWithDomain(d2, inputs) {
    return sponge([d2, ...inputs]);
  }
  function spongeSqueeze3(d2, sx, sigma) {
    const iv = frMod(3n * POSEIDON2_IV_BASE);
    const state = permute3([d2, sx, sigma, iv]);
    return [state[0], state[1], state[2]];
  }
  function spongeSqueeze2(d2, sx, sigma) {
    const [m0, m1] = spongeSqueeze3(d2, sx, sigma);
    return [m0, m1];
  }
  var vkFromSk = (sk, addrF) => poseidonWithDomain(DOMAIN.VIEWING_KEY, [sk, addrF]);
  var deriveSpendR = (vk, sigma) => poseidonWithDomain(DOMAIN.SPEND_RANDOMNESS, [vk, sigma]);
  var deriveTransferBlind = (s2, sigma) => poseidonWithDomain(DOMAIN.TRANSFER_BLINDING, [s2, sigma]);
  var deriveEphemeralRE = (vk, sigma) => {
    const rE = poseidonWithDomain(DOMAIN.EPHEMERAL_KEY, [vk, sigma]);
    if (rE === 0n)
      throw new ZeroEphemeralScalarError();
    return rE;
  };
  var ZeroEphemeralScalarError = class extends Error {
    constructor() {
      super("derived r_e is zero - resample sigma");
      this.name = "ZeroEphemeralScalarError";
    }
  };
  var encryptAmount = (vTransfer, s2, sigma) => frAdd(vTransfer, poseidonWithDomain(DOMAIN.TRANSFER_AMOUNT, [s2, sigma]));
  var encryptBalance = (vNew, vk, sigma) => frAdd(vNew, poseidonWithDomain(DOMAIN.ENCRYPTED_BALANCE, [vk, sigma]));
  function encryptAuditorSender(sAs, sigma, plain2) {
    const [m0, m1, m2] = spongeSqueeze3(DOMAIN.AUDITOR_SENDER, sAs, sigma);
    return {
      vAudS: frAdd(plain2.amount, m0),
      bAudS: frAdd(plain2.vNew, m1),
      rAudS: frAdd(plain2.rNew, m2)
    };
  }

  // vendor/confidential-sdk/dist/crypto/grumpkin.js
  var Fr = Field(FR_MODULUS);
  var Fp = Field(FP_MODULUS);
  var Grumpkin = weierstrassN({
    p: FR_MODULUS,
    n: FP_MODULUS,
    h: 1n,
    a: 0n,
    b: Fr.create(-17n),
    Gx: G_X,
    Gy: G_Y
  }, {
    Fp: Fr,
    Fn: Fp,
    allowInfinityPoint: true
  });
  var G = Grumpkin.BASE;
  var H = Grumpkin.fromAffine({ x: H_X, y: H_Y });
  var IDENTITY = Grumpkin.ZERO;
  function scalarMul(scalar, p) {
    let s2 = scalar % FP_MODULUS;
    if (s2 < 0n)
      s2 += FP_MODULUS;
    if (s2 === 0n)
      return Grumpkin.ZERO;
    return p.multiply(s2);
  }
  function commit(value, randomness) {
    return scalarMul(value, G).add(scalarMul(randomness, H));
  }
  function ecdh(scalar, p) {
    const s2 = scalarMul(scalar, p);
    if (s2.is0())
      throw new Error("ecdh produced the identity (degenerate key)");
    const { x, y } = s2.toAffine();
    return poseidonWithDomain(DOMAIN.ECDH_SHARED_SECRET, [x, y]);
  }
  function pointCoords(p) {
    if (p.is0())
      return { x: 0n, y: 0n };
    return p.toAffine();
  }
  function pointToBytes(p) {
    const out = new Uint8Array(64);
    if (p.is0())
      return out;
    const { x, y } = p.toAffine();
    out.set(toBytes32BE(x), 0);
    out.set(toBytes32BE(y), 32);
    return out;
  }
  function pointFromBytes(b) {
    if (b.length !== 64)
      throw new Error(`expected 64 bytes, got ${b.length}`);
    let allZero = true;
    for (const byte of b) {
      if (byte !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero)
      return Grumpkin.ZERO;
    const x = fromBytesBE(b.subarray(0, 32));
    const y = fromBytesBE(b.subarray(32, 64));
    return Grumpkin.fromAffine({ x, y });
  }

  // vendor/confidential-sdk/dist/crypto/keys.js
  function deriveKeys(sk, addrF) {
    const vk = vkFromSk(sk, addrF);
    const Y = scalarMul(sk, H);
    const PVK = scalarMul(vk, H);
    return { sk, vk, Y, PVK, addrF };
  }
  function generateKeys(addrF) {
    return deriveKeys(randomScalar(), addrF);
  }

  // node_modules/@noble/hashes/esm/utils.js
  /*! noble-hashes - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  function isBytes2(a) {
    return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
  }
  function abytes2(b, ...lengths) {
    if (!isBytes2(b))
      throw new Error("Uint8Array expected");
    if (lengths.length > 0 && !lengths.includes(b.length))
      throw new Error("Uint8Array expected of length " + lengths + ", got length=" + b.length);
  }
  function aexists(instance2, checkFinished = true) {
    if (instance2.destroyed)
      throw new Error("Hash instance has been destroyed");
    if (checkFinished && instance2.finished)
      throw new Error("Hash#digest() has already been called");
  }
  function aoutput(out, instance2) {
    abytes2(out);
    const min = instance2.outputLen;
    if (out.length < min) {
      throw new Error("digestInto() expects output buffer of length at least " + min);
    }
  }
  function clean(...arrays) {
    for (let i = 0; i < arrays.length; i++) {
      arrays[i].fill(0);
    }
  }
  function createView(arr) {
    return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
  }
  function rotr(word, shift) {
    return word << 32 - shift | word >>> shift;
  }
  function utf8ToBytes2(str) {
    if (typeof str !== "string")
      throw new Error("string expected");
    return new Uint8Array(new TextEncoder().encode(str));
  }
  function toBytes(data2) {
    if (typeof data2 === "string")
      data2 = utf8ToBytes2(data2);
    abytes2(data2);
    return data2;
  }
  var Hash = class {
  };
  function createHasher(hashCons) {
    const hashC = (msg) => hashCons().update(toBytes(msg)).digest();
    const tmp = hashCons();
    hashC.outputLen = tmp.outputLen;
    hashC.blockLen = tmp.blockLen;
    hashC.create = () => hashCons();
    return hashC;
  }

  // node_modules/@noble/hashes/esm/_md.js
  function setBigUint64(view, byteOffset, value, isLE) {
    if (typeof view.setBigUint64 === "function")
      return view.setBigUint64(byteOffset, value, isLE);
    const _32n = BigInt(32);
    const _u32_max = BigInt(4294967295);
    const wh = Number(value >> _32n & _u32_max);
    const wl = Number(value & _u32_max);
    const h2 = isLE ? 4 : 0;
    const l = isLE ? 0 : 4;
    view.setUint32(byteOffset + h2, wh, isLE);
    view.setUint32(byteOffset + l, wl, isLE);
  }
  function Chi(a, b, c) {
    return a & b ^ ~a & c;
  }
  function Maj(a, b, c) {
    return a & b ^ a & c ^ b & c;
  }
  var HashMD = class extends Hash {
    constructor(blockLen, outputLen, padOffset, isLE) {
      super();
      this.finished = false;
      this.length = 0;
      this.pos = 0;
      this.destroyed = false;
      this.blockLen = blockLen;
      this.outputLen = outputLen;
      this.padOffset = padOffset;
      this.isLE = isLE;
      this.buffer = new Uint8Array(blockLen);
      this.view = createView(this.buffer);
    }
    update(data2) {
      aexists(this);
      data2 = toBytes(data2);
      abytes2(data2);
      const { view, buffer, blockLen } = this;
      const len = data2.length;
      for (let pos = 0; pos < len; ) {
        const take = Math.min(blockLen - this.pos, len - pos);
        if (take === blockLen) {
          const dataView = createView(data2);
          for (; blockLen <= len - pos; pos += blockLen)
            this.process(dataView, pos);
          continue;
        }
        buffer.set(data2.subarray(pos, pos + take), this.pos);
        this.pos += take;
        pos += take;
        if (this.pos === blockLen) {
          this.process(view, 0);
          this.pos = 0;
        }
      }
      this.length += data2.length;
      this.roundClean();
      return this;
    }
    digestInto(out) {
      aexists(this);
      aoutput(out, this);
      this.finished = true;
      const { buffer, view, blockLen, isLE } = this;
      let { pos } = this;
      buffer[pos++] = 128;
      clean(this.buffer.subarray(pos));
      if (this.padOffset > blockLen - pos) {
        this.process(view, 0);
        pos = 0;
      }
      for (let i = pos; i < blockLen; i++)
        buffer[i] = 0;
      setBigUint64(view, blockLen - 8, BigInt(this.length * 8), isLE);
      this.process(view, 0);
      const oview = createView(out);
      const len = this.outputLen;
      if (len % 4)
        throw new Error("_sha2: outputLen should be aligned to 32bit");
      const outLen = len / 4;
      const state = this.get();
      if (outLen > state.length)
        throw new Error("_sha2: outputLen bigger than state");
      for (let i = 0; i < outLen; i++)
        oview.setUint32(4 * i, state[i], isLE);
    }
    digest() {
      const { buffer, outputLen } = this;
      this.digestInto(buffer);
      const res = buffer.slice(0, outputLen);
      this.destroy();
      return res;
    }
    _cloneInto(to) {
      to || (to = new this.constructor());
      to.set(...this.get());
      const { blockLen, buffer, length, finished, destroyed, pos } = this;
      to.destroyed = destroyed;
      to.finished = finished;
      to.length = length;
      to.pos = pos;
      if (length % blockLen)
        to.buffer.set(buffer);
      return to;
    }
    clone() {
      return this._cloneInto();
    }
  };
  var SHA256_IV = /* @__PURE__ */ Uint32Array.from([
    1779033703,
    3144134277,
    1013904242,
    2773480762,
    1359893119,
    2600822924,
    528734635,
    1541459225
  ]);

  // node_modules/@noble/hashes/esm/sha2.js
  var SHA256_K = /* @__PURE__ */ Uint32Array.from([
    1116352408,
    1899447441,
    3049323471,
    3921009573,
    961987163,
    1508970993,
    2453635748,
    2870763221,
    3624381080,
    310598401,
    607225278,
    1426881987,
    1925078388,
    2162078206,
    2614888103,
    3248222580,
    3835390401,
    4022224774,
    264347078,
    604807628,
    770255983,
    1249150122,
    1555081692,
    1996064986,
    2554220882,
    2821834349,
    2952996808,
    3210313671,
    3336571891,
    3584528711,
    113926993,
    338241895,
    666307205,
    773529912,
    1294757372,
    1396182291,
    1695183700,
    1986661051,
    2177026350,
    2456956037,
    2730485921,
    2820302411,
    3259730800,
    3345764771,
    3516065817,
    3600352804,
    4094571909,
    275423344,
    430227734,
    506948616,
    659060556,
    883997877,
    958139571,
    1322822218,
    1537002063,
    1747873779,
    1955562222,
    2024104815,
    2227730452,
    2361852424,
    2428436474,
    2756734187,
    3204031479,
    3329325298
  ]);
  var SHA256_W = /* @__PURE__ */ new Uint32Array(64);
  var SHA256 = class extends HashMD {
    constructor(outputLen = 32) {
      super(64, outputLen, 8, false);
      this.A = SHA256_IV[0] | 0;
      this.B = SHA256_IV[1] | 0;
      this.C = SHA256_IV[2] | 0;
      this.D = SHA256_IV[3] | 0;
      this.E = SHA256_IV[4] | 0;
      this.F = SHA256_IV[5] | 0;
      this.G = SHA256_IV[6] | 0;
      this.H = SHA256_IV[7] | 0;
    }
    get() {
      const { A, B, C, D, E, F: F4, G: G2, H: H2 } = this;
      return [A, B, C, D, E, F4, G2, H2];
    }
    // prettier-ignore
    set(A, B, C, D, E, F4, G2, H2) {
      this.A = A | 0;
      this.B = B | 0;
      this.C = C | 0;
      this.D = D | 0;
      this.E = E | 0;
      this.F = F4 | 0;
      this.G = G2 | 0;
      this.H = H2 | 0;
    }
    process(view, offset) {
      for (let i = 0; i < 16; i++, offset += 4)
        SHA256_W[i] = view.getUint32(offset, false);
      for (let i = 16; i < 64; i++) {
        const W15 = SHA256_W[i - 15];
        const W2 = SHA256_W[i - 2];
        const s0 = rotr(W15, 7) ^ rotr(W15, 18) ^ W15 >>> 3;
        const s1 = rotr(W2, 17) ^ rotr(W2, 19) ^ W2 >>> 10;
        SHA256_W[i] = s1 + SHA256_W[i - 7] + s0 + SHA256_W[i - 16] | 0;
      }
      let { A, B, C, D, E, F: F4, G: G2, H: H2 } = this;
      for (let i = 0; i < 64; i++) {
        const sigma1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
        const T1 = H2 + sigma1 + Chi(E, F4, G2) + SHA256_K[i] + SHA256_W[i] | 0;
        const sigma0 = rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22);
        const T2 = sigma0 + Maj(A, B, C) | 0;
        H2 = G2;
        G2 = F4;
        F4 = E;
        E = D + T1 | 0;
        D = C;
        C = B;
        B = A;
        A = T1 + T2 | 0;
      }
      A = A + this.A | 0;
      B = B + this.B | 0;
      C = C + this.C | 0;
      D = D + this.D | 0;
      E = E + this.E | 0;
      F4 = F4 + this.F | 0;
      G2 = G2 + this.G | 0;
      H2 = H2 + this.H | 0;
      this.set(A, B, C, D, E, F4, G2, H2);
    }
    roundClean() {
      clean(SHA256_W);
    }
    destroy() {
      this.set(0, 0, 0, 0, 0, 0, 0, 0);
      clean(this.buffer);
    }
  };
  var sha256 = /* @__PURE__ */ createHasher(() => new SHA256());

  // packages/core/src/group.ts
  var N = FP_MODULUS;
  var ScalarField = Fp;
  function modN(x) {
    const r = x % N;
    return r < 0n ? r + N : r;
  }
  var secureScalar = () => {
    for (; ; ) {
      const s2 = modN(bytesToBigInt(randomBytes(64)));
      if (s2 !== 0n) return s2;
    }
  };
  function mul(scalar, p) {
    if (p.is0()) return IDENTITY;
    return scalarMul(modN(scalar), p);
  }
  function bytesToBigInt(b) {
    let x = 0n;
    for (const byte of b) x = x << 8n | BigInt(byte);
    return x;
  }
  function toHex(b) {
    return HexBuffer.from(b).toString("hex");
  }
  function fromHex(h2) {
    const clean2 = h2.startsWith("0x") ? h2.slice(2) : h2;
    const bad = clean2.search(/[^0-9a-fA-F]/);
    if (bad !== -1) throw new Error(`bad hex: a character that is not hex at position ${bad} of ${clean2.length}`);
    if (clean2.length % 2 !== 0) throw new Error(`bad hex: an odd number of characters (${clean2.length})`);
    return new Uint8Array(HexBuffer.from(clean2, "hex"));
  }

  // packages/core/src/proofs.ts
  var POK_DOMAIN = "WARRANT_DKG_POK_V1";
  var TWO_128 = 1n << 128n;
  function be32(n2) {
    const out = new Uint8Array(4);
    new DataView(out.buffer).setUint32(0, n2, false);
    return out;
  }
  function challenge(domain, ctx, points) {
    const d2 = new TextEncoder().encode(domain);
    const parts = [be32(d2.length), d2, be32(ctx.length), ctx, ...points.map((p) => pointToBytes(p))];
    const total = parts.reduce((s2, p) => s2 + p.length, 0);
    const buf = new Uint8Array(total);
    let off = 0;
    for (const p of parts) {
      buf.set(p, off);
      off += p.length;
    }
    const digest = sha256(buf);
    let c = 0n;
    for (let i = 0; i < 16; i += 1) c = c << 8n | BigInt(digest[i]);
    return c;
  }
  function proofFromBytes(b) {
    if (b.length !== 48) throw new Error(`expected 48 bytes, got ${b.length}`);
    let c = 0n;
    for (let i = 0; i < 16; i += 1) c = c << 8n | BigInt(b[i]);
    let z = 0n;
    for (let i = 16; i < 48; i += 1) z = z << 8n | BigInt(b[i]);
    return { c, z };
  }
  function wellFormed(p) {
    return p.c >= 0n && p.c < TWO_128 && p.z >= 0n && p.z < N;
  }
  function isUsablePoint(p) {
    try {
      p.assertValidity();
    } catch {
      return false;
    }
    return !p.is0();
  }
  function proveSchnorr(domain, x, X, ctx, rng = secureScalar) {
    const t = rng();
    const T = mul(t, H);
    const c = challenge(domain, ctx, [H, X, T]);
    return { c, z: modN(t + c * x) };
  }
  function verifySchnorr(domain, proof, X, ctx) {
    if (!wellFormed(proof) || !isUsablePoint(X)) return false;
    const T = mul(proof.z, H).subtract(mul(proof.c, X));
    return challenge(domain, ctx, [H, X, T]) === proof.c;
  }
  function provePok(x, X, ctx, rng = secureScalar) {
    return proveSchnorr(POK_DOMAIN, x, X, ctx, rng);
  }
  function verifyPok(proof, X, ctx) {
    return verifySchnorr(POK_DOMAIN, proof, X, ctx);
  }

  // packages/core/src/dkg.ts
  function checkParams(p) {
    if (!Number.isInteger(p.n) || !Number.isInteger(p.t) || p.t < 2 || p.t > p.n || p.n > 255) {
      throw new Error(`bad DKG parameters t=${p.t} n=${p.n}`);
    }
  }
  function pokCtx(ctx, dealer) {
    const out = new Uint8Array(ctx.length + 4);
    out.set(ctx, 0);
    new DataView(out.buffer).setUint32(ctx.length, dealer, false);
    return out;
  }
  function evalPoly(coeffs, x) {
    let acc = 0n;
    for (let k = coeffs.length - 1; k >= 0; k -= 1) acc = modN(acc * x + coeffs[k]);
    return acc;
  }
  function evalCommitments(commitments, x) {
    let acc = IDENTITY;
    for (let k = commitments.length - 1; k >= 0; k -= 1) acc = mul(x, acc).add(commitments[k]);
    return acc;
  }
  function deal(dealer, params, rng = secureScalar) {
    checkParams(params);
    if (!Number.isInteger(dealer) || dealer < 1 || dealer > params.n) throw new Error(`bad dealer index ${dealer}`);
    const coeffs = Array.from({ length: params.t }, () => rng());
    const commitments = coeffs.map((a) => mul(a, H));
    const pok = provePok(coeffs[0], commitments[0], pokCtx(params.ctx, dealer), rng);
    const shares2 = /* @__PURE__ */ new Map();
    for (let i = 1; i <= params.n; i += 1) shares2.set(i, evalPoly(coeffs, BigInt(i)));
    return { dealer, commitments, pok, shares: shares2 };
  }
  function publicPart(d2) {
    return { dealer: d2.dealer, commitments: d2.commitments, pok: d2.pok };
  }
  function verifyDealing(pub, params) {
    if (pub.commitments.length !== params.t) return false;
    for (const c of pub.commitments) {
      try {
        c.assertValidity();
      } catch {
        return false;
      }
      if (c.is0()) return false;
    }
    return verifyPok(pub.pok, pub.commitments[0], pokCtx(params.ctx, pub.dealer));
  }
  function verifyShare(pub, recipient, share) {
    if (share < 0n || share >= N) return false;
    return mul(share, H).equals(evalCommitments(pub.commitments, BigInt(recipient)));
  }
  function finalShare(recipient, params, dealings, received) {
    checkParams(params);
    if (dealings.length !== params.n || received.size !== params.n) throw new Error("need one dealing and one share from every dealer");
    let k = 0n;
    for (const pub of dealings) {
      const share = received.get(pub.dealer);
      if (share === void 0) throw new Error(`no share from dealer ${pub.dealer}`);
      if (!verifyDealing(pub, params)) throw new Error(`dealing ${pub.dealer} is invalid`);
      if (!verifyShare(pub, recipient, share)) throw new Error(`share from dealer ${pub.dealer} to guardian ${recipient} does not match the commitments`);
      k = modN(k + share);
    }
    return k;
  }
  function groupKey(dealings) {
    return dealings.reduce((acc, d2) => acc.add(d2.commitments[0]), IDENTITY);
  }
  function verificationKey(index, dealings) {
    return dealings.reduce((acc, d2) => acc.add(evalCommitments(d2.commitments, BigInt(index))), IDENTITY);
  }

  // packages/core/src/threshold.ts
  function lagrangeAtZero(indices) {
    const set = new Set(indices);
    if (set.size !== indices.length) throw new Error("indices must be distinct");
    const out = /* @__PURE__ */ new Map();
    for (const i of indices) {
      let num2 = 1n;
      let den = 1n;
      for (const j of indices) {
        if (j === i) continue;
        num2 = ScalarField.mul(num2, BigInt(j));
        den = ScalarField.mul(den, ScalarField.sub(BigInt(j), BigInt(i)));
      }
      out.set(i, ScalarField.mul(num2, ScalarField.inv(den)));
    }
    return out;
  }

  // packages/core/src/delivery.ts
  var DELIVERY_DOMAIN = "WARRANT_DELIVERY_V1";
  var TWO_1282 = 1n << 128n;
  function indexedCtx(ctx, index) {
    const out = new Uint8Array(ctx.length + 4);
    out.set(ctx, 0);
    new DataView(out.buffer).setUint32(ctx.length, index, false);
    return out;
  }
  function deliverPartial(index, share, rE, A, ctx, rng = secureScalar, domain = DELIVERY_DOMAIN) {
    if (!isUsablePoint(rE) || !isUsablePoint(A)) throw new Error("R_e and A must be valid, non-identity points");
    const Ki = mul(share, H);
    const t = rng();
    const U = mul(t, H);
    const V = mul(share, rE).add(mul(t, A));
    const w1 = rng();
    const w2 = rng();
    const T1 = mul(w1, H);
    const T2 = mul(w2, H);
    const T3 = mul(w1, rE).add(mul(w2, A));
    const c = challenge(domain, indexedCtx(ctx, index), [H, Ki, U, V, rE, A, T1, T2, T3]);
    return { index, U, V, proof: { c, z1: modN(w1 + c * share), z2: modN(w2 + c * t) } };
  }
  function verifyDelivery(d2, Ki, rE, A, ctx, domain = DELIVERY_DOMAIN) {
    const { c, z1, z2 } = d2.proof;
    if (c < 0n || c >= TWO_1282 || z1 < 0n || z1 >= N || z2 < 0n || z2 >= N) return false;
    if (![Ki, rE, A, d2.U, d2.V].every(isUsablePoint)) return false;
    const T1 = mul(z1, H).subtract(mul(c, Ki));
    const T2 = mul(z2, H).subtract(mul(c, d2.U));
    const T3 = mul(z1, rE).add(mul(z2, A)).subtract(mul(c, d2.V));
    return challenge(domain, indexedCtx(ctx, d2.index), [H, Ki, d2.U, d2.V, rE, A, T1, T2, T3]) === c;
  }
  function openDelivery(a, d2) {
    return d2.V.subtract(mul(a, d2.U));
  }
  function deliveryProofFromBytes(b) {
    if (b.length !== 80) throw new Error(`expected 80 bytes, got ${b.length}`);
    const read = (from, to) => {
      let x = 0n;
      for (let i = from; i < to; i += 1) x = x << 8n | BigInt(b[i]);
      return x;
    };
    return { c: read(0, 16), z1: read(16, 48), z2: read(48, 80) };
  }

  // node_modules/@noble/curves/esm/abstract/hash-to-curve.js
  var os2ip = bytesToNumberBE;
  function i2osp(value, length) {
    anum(value);
    anum(length);
    if (value < 0 || value >= 1 << 8 * length)
      throw new Error("invalid I2OSP input: " + value);
    const res = Array.from({ length }).fill(0);
    for (let i = length - 1; i >= 0; i--) {
      res[i] = value & 255;
      value >>>= 8;
    }
    return new Uint8Array(res);
  }
  function strxor(a, b) {
    const arr = new Uint8Array(a.length);
    for (let i = 0; i < a.length; i++) {
      arr[i] = a[i] ^ b[i];
    }
    return arr;
  }
  function anum(item) {
    if (!Number.isSafeInteger(item))
      throw new Error("number expected");
  }
  function normDST(DST) {
    if (!isBytes(DST) && typeof DST !== "string")
      throw new Error("DST must be Uint8Array or string");
    return typeof DST === "string" ? utf8ToBytes(DST) : DST;
  }
  function expand_message_xmd(msg, DST, lenInBytes, H2) {
    abytes(msg);
    anum(lenInBytes);
    DST = normDST(DST);
    if (DST.length > 255)
      DST = H2(concatBytes(utf8ToBytes("H2C-OVERSIZE-DST-"), DST));
    const { outputLen: b_in_bytes, blockLen: r_in_bytes } = H2;
    const ell = Math.ceil(lenInBytes / b_in_bytes);
    if (lenInBytes > 65535 || ell > 255)
      throw new Error("expand_message_xmd: invalid lenInBytes");
    const DST_prime = concatBytes(DST, i2osp(DST.length, 1));
    const Z_pad = i2osp(0, r_in_bytes);
    const l_i_b_str = i2osp(lenInBytes, 2);
    const b = new Array(ell);
    const b_0 = H2(concatBytes(Z_pad, msg, l_i_b_str, i2osp(0, 1), DST_prime));
    b[0] = H2(concatBytes(b_0, i2osp(1, 1), DST_prime));
    for (let i = 1; i <= ell; i++) {
      const args = [strxor(b_0, b[i - 1]), i2osp(i + 1, 1), DST_prime];
      b[i] = H2(concatBytes(...args));
    }
    const pseudo_random_bytes = concatBytes(...b);
    return pseudo_random_bytes.slice(0, lenInBytes);
  }
  function expand_message_xof(msg, DST, lenInBytes, k, H2) {
    abytes(msg);
    anum(lenInBytes);
    DST = normDST(DST);
    if (DST.length > 255) {
      const dkLen = Math.ceil(2 * k / 8);
      DST = H2.create({ dkLen }).update(utf8ToBytes("H2C-OVERSIZE-DST-")).update(DST).digest();
    }
    if (lenInBytes > 65535 || DST.length > 255)
      throw new Error("expand_message_xof: invalid lenInBytes");
    return H2.create({ dkLen: lenInBytes }).update(msg).update(i2osp(lenInBytes, 2)).update(DST).update(i2osp(DST.length, 1)).digest();
  }
  function hash_to_field(msg, count2, options) {
    _validateObject(options, {
      p: "bigint",
      m: "number",
      k: "number",
      hash: "function"
    });
    const { p, k, m, hash: hash2, expand, DST } = options;
    if (!isHash(options.hash))
      throw new Error("expected valid hash");
    abytes(msg);
    anum(count2);
    const log2p = p.toString(2).length;
    const L = Math.ceil((log2p + k) / 8);
    const len_in_bytes = count2 * m * L;
    let prb;
    if (expand === "xmd") {
      prb = expand_message_xmd(msg, DST, len_in_bytes, hash2);
    } else if (expand === "xof") {
      prb = expand_message_xof(msg, DST, len_in_bytes, k, hash2);
    } else if (expand === "_internal_pass") {
      prb = msg;
    } else {
      throw new Error('expand must be "xmd" or "xof"');
    }
    const u = new Array(count2);
    for (let i = 0; i < count2; i++) {
      const e = new Array(m);
      for (let j = 0; j < m; j++) {
        const elm_offset = L * (j + i * m);
        const tv = prb.subarray(elm_offset, elm_offset + L);
        e[j] = mod(os2ip(tv), p);
      }
      u[i] = e;
    }
    return u;
  }
  var _DST_scalar = utf8ToBytes("HashToScalar-");

  // packages/core/src/wire.ts
  var MAX_ITEMS = 8;
  var SCOPE_TAG = "WARRANT_SCOPE_V1";
  var BUNDLE_TAG = "WARRANT_BUNDLE_V1";
  var utf8 = (s2) => new TextEncoder().encode(s2);
  function be322(n2) {
    if (!Number.isInteger(n2) || n2 < 0 || n2 > 4294967295) throw new Error(`not a u32: ${n2}`);
    const out = new Uint8Array(4);
    new DataView(out.buffer).setUint32(0, n2, false);
    return out;
  }
  function concat(...parts) {
    const out = new Uint8Array(parts.reduce((s2, p) => s2 + p.length, 0));
    let off = 0;
    for (const p of parts) {
      out.set(p, off);
      off += p.length;
    }
    return out;
  }
  function fixed(b, len, what) {
    if (b.length !== len) throw new Error(`${what}: expected ${len} bytes, got ${b.length}`);
    return b;
  }
  function strkey(address) {
    if (!/^[GC][A-Z2-7]{55}$/.test(address)) throw new Error(`not a G or C strkey: ${address}`);
    return utf8(address);
  }
  function networkId(passphrase) {
    return sha256(utf8(passphrase));
  }
  function instanceCtx(netId, contractId) {
    return concat(fixed(netId, 32, "network id"), strkey(contractId));
  }
  function dkgCtx(instance2, epoch) {
    return concat(instance2, be322(epoch));
  }
  function deliveryCtx(instance2, warrant, event, rE) {
    return concat(instance2, be322(warrant), fixed(event.txHash, 32, "tx hash"), be322(event.eventIndex), fixed(rE, 64, "R_e"));
  }
  function scopeItemBytes(it) {
    return concat(fixed(it.event.txHash, 32, "tx hash"), be322(it.event.eventIndex), fixed(it.rE, 64, "R_e"));
  }
  function deliveryItemBytes(it) {
    return concat(scopeItemBytes(it), fixed(it.u, 64, "U"), fixed(it.v, 64, "V"), fixed(it.proof, 80, "proof"));
  }
  function scopeHash(items, salt) {
    return sha256(concat(utf8(SCOPE_TAG), fixed(salt, 32, "salt"), be322(items.length), ...items.map(scopeItemBytes)));
  }
  function bundleHash(warrant, guardian, items) {
    return sha256(concat(utf8(BUNDLE_TAG), be322(warrant), be322(guardian), be322(items.length), ...items.map(deliveryItemBytes)));
  }

  // packages/core/src/checked.ts
  var BLIND_DST = "WARRANT-BLIND-grumpkin-SHA256-v1";
  var CHECKED_DELIVERY_DOMAIN = "WARRANT_CHECKED_DELIVERY_V1";
  function blindingScalar(salt, slot) {
    if (salt.length !== 32) throw new Error("the salt of a scope is 32 bytes");
    return hash_to_field(concat(salt, be322(slot)), 1, { DST: BLIND_DST, p: N, m: 1, k: 128, expand: "xmd", hash: sha256 })[0][0];
  }
  function curvePoint(b) {
    const p = pointFromBytes(b);
    try {
      p.assertValidity();
    } catch {
      throw new Error("not a point of the curve, or the identity");
    }
    return p;
  }
  function blinded(item, salt, slot) {
    return pointToBytes(mul(blindingScalar(salt, slot), item ? curvePoint(item.rE) : H));
  }
  function wrongPoints(items, salt, points) {
    const out = [];
    for (let j = 0; j < Math.max(MAX_ITEMS, items.length, points.length); j += 1) {
      let want = null;
      try {
        if (j < MAX_ITEMS) want = blinded(items[j], salt, j);
      } catch {
        want = null;
      }
      const have = points[j];
      if (!want || !have || have.length !== want.length || !want.every((x, i) => x === have[i])) out.push(j);
    }
    return out;
  }
  function checkedPartCtx(instance2, warrant, slot, b) {
    return concat(instance2, be322(warrant), be322(slot), b);
  }
  function verifyPart(p, index, Ki, b, A, instance2, warrant, slot) {
    try {
      const d2 = { index, U: curvePoint(p.u), V: curvePoint(p.v), proof: deliveryProofFromBytes(p.proof) };
      return verifyDelivery(d2, curvePoint(Ki), curvePoint(b), curvePoint(A), checkedPartCtx(instance2, warrant, slot, b), CHECKED_DELIVERY_DOMAIN);
    } catch {
      return false;
    }
  }

  // packages/core/src/open.ts
  function sharedSecretFromPoint(S) {
    if (S.is0()) throw new Error("shared point is the identity (degenerate key)");
    const { x, y } = S.toAffine();
    return poseidonWithDomain(DOMAIN.ECDH_SHARED_SECRET, [x, y]);
  }
  function openSenderChannel(S, ev) {
    const s2 = sharedSecretFromPoint(S);
    const [mV, mB, mR] = spongeSqueeze3(DOMAIN.AUDITOR_SENDER, s2, ev.sigma);
    return {
      amount: frMod(ev.vAudS - mV),
      senderBalance: frMod(ev.bAudS - mB),
      senderBlinding: frMod(ev.rAudS - mR)
    };
  }
  function openRecipientChannel(S, ev) {
    const s2 = sharedSecretFromPoint(S);
    const [mV, mR] = spongeSqueeze2(DOMAIN.AUDITOR_RECIPIENT, s2, ev.sigma);
    return { amount: frMod(ev.vAudR - mV), rTransfer: frMod(ev.rAudR - mR) };
  }
  function openTransfer(S, ev) {
    const snd = openSenderChannel(S, ev);
    const rcp = openRecipientChannel(S, ev);
    return {
      amount: snd.amount,
      senderBalance: snd.senderBalance,
      senderBlinding: snd.senderBlinding,
      rTransfer: rcp.rTransfer,
      channelsAgree: snd.amount === rcp.amount
    };
  }
  function opensCommitment(amount, rTransfer, cTransfer) {
    return commit(amount, rTransfer).equals(cTransfer);
  }

  // packages/core/src/sealing.ts
  var TAG = 16;
  var NONCE = 12;
  var BOX_OVERHEAD = 32 + NONCE + TAG;

  // packages/core/src/orders.ts
  var ORDER_TEXT_TAG = "WARRANT_ORDER_TEXT_V1";
  var MAX_ORDER_TEXT = 4096;
  var PAD = 256;
  var MAX_ORDER_PAYLOAD = Math.ceil((36 + MAX_ORDER_TEXT) / PAD) * PAD;
  var utf82 = (s2) => new TextEncoder().encode(s2);
  var sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  function salt32(salt) {
    if (salt.length !== 32) throw new Error(`salt: expected 32 bytes, got ${salt.length}`);
    return salt;
  }
  function orderCommitment(salt, text) {
    return sha256(concat(utf82(ORDER_TEXT_TAG), salt32(salt), utf82(text)));
  }
  function publishedOrderMatches(commitment, text, salt) {
    return salt.length === 32 && sameBytes(orderCommitment(salt, text), commitment);
  }

  // packages/core/src/request.ts
  var REQUEST_HEADER = "WARRANT REQUEST BY ACCOUNT AND PERIOD";
  var VERSION = " V1";
  var END = "END OF REQUEST";
  var utcText = (t) => new Date(t * 1e3).toISOString().replace(".000Z", "Z");
  function renderStatement(s2) {
    const need = (ok2, what) => {
      if (!ok2) throw new Error(`request statement: ${what}`);
    };
    const whole = (n2) => Number.isSafeInteger(n2) && n2 >= 0;
    need(/^C[A-Z2-7]{55}$/.test(s2.contract) && /^C[A-Z2-7]{55}$/.test(s2.token), "the contract and the token are C... addresses");
    need(/^[GC][A-Z2-7]{55}$/.test(s2.account), "the account is a G... or C... address");
    need(whole(s2.from) && whole(s2.to) && s2.from < s2.to, "the period ends after it starts");
    need(whole(s2.firstLedger) && whole(s2.lastLedger) && s2.firstLedger <= s2.lastLedger, "the ledger range is not a range");
    need(whole(s2.transfers) && s2.transfers > 0 && s2.parts.length === Math.ceil(s2.transfers / MAX_ITEMS), `${s2.transfers} transfers are not ${s2.parts.length} part(s) of at most ${MAX_ITEMS}`);
    need(s2.parts.every((p) => /^[0-9a-f]{64}$/.test(p)) && new Set(s2.parts).size === s2.parts.length, "each part has its own scope hash");
    return [
      `${REQUEST_HEADER}${VERSION}`,
      `contract ${s2.contract}`,
      `token ${s2.token}`,
      `account ${s2.account}`,
      `from ${utcText(s2.from)}`,
      `until ${utcText(s2.to)}`,
      `ledgers ${s2.firstLedger} to ${s2.lastLedger}`,
      `whole period read ${s2.wholePeriod ? "yes" : "no"}`,
      `transfers ${s2.transfers}`,
      `parts ${s2.parts.length}`,
      ...s2.parts.map((p, i) => `part ${i + 1} ${p}`),
      END
    ].join("\n");
  }
  function parseStatement(text) {
    const lines = text.split("\n");
    const value = (i, name) => lines[i]?.startsWith(`${name} `) ? lines[i].slice(name.length + 1) : "";
    const [first, last] = value(6, "ledgers").split(" to ");
    const s2 = {
      contract: value(1, "contract"),
      token: value(2, "token"),
      account: value(3, "account"),
      from: Date.parse(value(4, "from")) / 1e3,
      to: Date.parse(value(5, "until")) / 1e3,
      firstLedger: Number(first),
      lastLedger: Number(last ?? "x"),
      wholePeriod: value(7, "whole period read") === "yes",
      transfers: Number(value(8, "transfers")),
      parts: lines.slice(10, -1).map((l) => l.split(" ")[2] ?? "")
    };
    if (renderStatement(s2) !== text) throw new Error("request statement: not in the form this version writes");
    return s2;
  }
  function statementIn(orderText) {
    const at2 = orderText.indexOf(REQUEST_HEADER);
    if (at2 < 0) return null;
    if (at2 > 0 && orderText[at2 - 1] !== "\n") throw new Error("request statement: it does not start on a line of its own");
    const text = orderText.slice(at2);
    return { statement: parseStatement(text), text };
  }

  // packages/core/src/reshare.ts
  function dealerSet(dealings) {
    const d2 = dealings.map((x) => x.dealer);
    if (d2.length < 2 || new Set(d2).size !== d2.length) throw new Error("need at least two distinct dealers");
    return d2;
  }
  function reshareVerification(K, dealings, n2 = 3) {
    const d2 = dealerSet(dealings);
    const lambda = lagrangeAtZero(d2);
    let b0 = IDENTITY;
    let b1 = IDENTITY;
    for (const x of dealings) {
      b0 = b0.add(mul(lambda.get(x.dealer), x.b0));
      b1 = b1.add(mul(lambda.get(x.dealer), x.b1));
    }
    if (!b0.equals(K)) throw new Error("the dealings do not interpolate to the group key K");
    if (b1.equals(IDENTITY)) throw new Error("B1 is the identity: every new share would be k");
    const out = Array.from({ length: n2 }, (_, k) => K.add(mul(BigInt(k + 1), b1)));
    if (out.some((p) => p.equals(IDENTITY))) throw new Error("a new verification share is the identity");
    return out;
  }

  // packages/tools/src/snapshot.ts
  var SNAPSHOT_VERSION = 1;
  var hex = (b) => toHex(b);
  var unhex = (h2) => fromHex(h2);
  var eventRefJson = (e) => ({ txHash: hex(e.txHash), eventIndex: e.eventIndex });
  var eventRefOf = (e) => ({ txHash: unhex(e.txHash), eventIndex: e.eventIndex });
  var eventKey = (e) => `${e.txHash}#${e.eventIndex}`;
  var scopeItemJson = (s2) => ({ event: eventRefJson(s2.event), rE: hex(s2.rE) });
  var scopeItemOf = (s2) => ({ event: eventRefOf(s2.event), rE: unhex(s2.rE) });
  var deliveryItemJson = (d2) => ({ event: eventRefJson(d2.event), rE: hex(d2.rE), u: hex(d2.u), v: hex(d2.v), proof: hex(d2.proof) });
  var deliveryItemOf = (d2) => ({ event: eventRefOf(d2.event), rE: unhex(d2.rE), u: unhex(d2.u), v: unhex(d2.v), proof: unhex(d2.proof) });
  var guardianJson = (g, label) => ({
    index: g.index,
    address: g.address,
    x25519: hex(g.x25519),
    suspended: g.suspended,
    suspendedIn: g.suspendedIn,
    ...label ? { label } : {}
  });
  var dealingJson = (dealer, d2) => ({ dealer, a0: hex(d2.a0), a1: hex(d2.a1), pok: hex(d2.pok), shares: d2.shares.length });
  var groupKeyJson = (g) => ({ epoch: g.epoch, key: hex(g.key), verification: g.verification.map(hex), inRegistry: g.inRegistry, rotated: g.rotated });
  var authorityJson = (address, a, label) => ({
    address,
    key: hex(a.key),
    x25519: hex(a.x25519),
    labelHash: hex(a.labelHash),
    state: a.state,
    approvals: [...a.approvals],
    ...label ? { label } : {}
  });
  var warrantRecordJson = (w) => ({ ...w, scopeHash: hex(w.scopeHash), legalBasisHash: hex(w.legalBasisHash) });
  var revealedScopeJson = (s2) => ({ items: s2.items.map(scopeItemJson), salt: hex(s2.salt), revealedAt: s2.revealedAt });
  var violationJson = (v) => ({ guardian: v.guardian, kind: v.kind, event: eventRefJson(v.event), slot: v.slot, recordedAt: v.recordedAt });

  // packages/tools/src/checked-checks.ts
  var line = (verdict, text, tx2) => ({ verdict, text, ...tx2 ? { tx: tx2 } : {} });
  var partialOf = (wj) => wj.warrant.approvals.filter((g) => !wj.warrant.delivered.includes(g) && wj.checked?.parts.some((d2) => d2.guardian === g && d2.parts.length > 0));
  function partLines(o) {
    const { warrant: w, id, checked } = o.wj;
    if (!checked) return [];
    const out = [];
    out.push(
      checked.points.length === MAX_ITEMS ? line("ok", `checked warrant: its ${MAX_ITEMS} blinded points were published when it was opened; until the scope is revealed they show neither its transfers nor how many it names`, o.tx("points_sealed")) : line("fail", `checked warrant with ${checked.points.length} blinded points instead of ${MAX_ITEMS}`)
    );
    for (const d2 of checked.parts) {
      const g = d2.guardian;
      const Ki = o.keyOf(g);
      const slots = new Set(d2.parts.map((p) => p.slot));
      const bad = d2.parts.filter((p) => {
        const b = checked.points[p.slot];
        return !b || !Ki || !o.authorityKey || !verifyPart({ u: unhex(p.u), v: unhex(p.v), proof: unhex(p.proof) }, g, Ki, unhex(b), o.authorityKey, o.instance, id, p.slot);
      });
      const whole = slots.size === MAX_ITEMS && d2.parts.length === MAX_ITEMS;
      const tx2 = o.tx("delivery_completed", (x) => Number(x.guardian) === g);
      if (!w.approvals.includes(g)) out.push(line("fail", `guardian ${g} posted parts without approving`));
      else if (bad.length > 0) out.push(line("fail", `guardian ${g}: the contract holds part(s) that do NOT verify here: slot ${bad.map((p) => p.slot).join(", ")}`));
      else if (whole !== w.delivered.includes(g) || whole !== (d2.completedAt !== null)) out.push(line("fail", `guardian ${g}: ${slots.size} of ${MAX_ITEMS} parts on chain, but the contract lists it as ${w.delivered.includes(g) ? "delivered" : "not delivered"}`));
      else if (d2.completedAt !== null && d2.completedAt > w.expiresAt) out.push(line("fail", `guardian ${g} delivered after expiry`));
      else if (whole) out.push(line("ok", `guardian ${g} delivered (it approved; before expiry): the contract accepted its ${MAX_ITEMS} parts when they were posted, and each verifies again here against K_${g}, the blinded point and the authority's key`, tx2));
      else out.push(line("info", `guardian ${g} posted ${slots.size} of ${MAX_ITEMS} parts; each verifies here`));
    }
    const missing = w.delivered.filter((g) => !checked.parts.some((d2) => d2.guardian === g));
    if (missing.length > 0) out.push(line("fail", `guardian(s) ${missing.join(", ")} delivered, but their parts could not be read: they were NOT checked`));
    const partial = partialOf(o.wj);
    const listed = o.wj.status.partial;
    if (listed && [...listed].sort().join() !== [...partial].sort().join()) out.push(line("fail", `the contract lists [${listed.join(",")}] as partly delivered, but guardians [${partial.join(",")}] posted some of their parts`));
    const met = w.delivered.length >= 2 ? [] : checked.points.map((_, slot) => slot).filter((slot) => checked.parts.filter((d2) => d2.parts.some((p) => p.slot === slot)).length >= 2);
    if (met.length > 0) {
      const { scope } = o.wj;
      const said = (slots, what) => `slot(s) ${slots.join(", ")}: the parts of two guardians are on chain, ${what}`;
      const listed2 = `while the contract lists ${w.delivered.length} guardian(s) as delivered`;
      if (!scope) out.push(line("warn", said(met, `so the authority can already open the transfer there if the sealed scope names one, ${listed2}. The scope is owed at the notice date as after two whole deliveries`)));
      else {
        const wrong = wrongPoints(scope.items.map(scopeItemOf), unhex(scope.salt), checked.points.map(unhex));
        const named2 = met.filter((slot) => slot < scope.items.length && !wrong.includes(slot));
        const empty = met.filter((slot) => slot >= scope.items.length && !wrong.includes(slot));
        const fault = met.filter((slot) => wrong.includes(slot));
        if (named2.length > 0) out.push(line("info", said(named2, `so the authority can open the transfer the scope names there, ${listed2}; the scope was revealed all the same`)));
        if (empty.length > 0) out.push(line("info", said(empty, "but the scope names no transfer there: they open nothing")));
        if (fault.length > 0) out.push(line("info", said(fault, "and the blinded point there is not the one the scope gives: they open whatever that point stands for")));
      }
    }
    return out;
  }
  var HORIZON_LAG = 120;
  function doubtOf(s2, p) {
    if (!p.signed)
      return `Horizon lists a failed deliver_item under the guardian's account ${p.account} with no signature of that account's own key, so it is NOT laid to the guardian: the account may sign with other keys (a joint account) or only have paid the fee, or the transaction is not of that account at all`;
    const settle = "npm run verify -- --history asks the network's archives";
    const event = s2.events.find((e) => e.txHash === p.tx);
    if (event) return `Horizon lists a deliver_item of the guardian's account ${p.account} as failed, and the contract emitted ${event.name} in that very transaction (ledger ${event.ledger}): Horizon contradicts the contract, so it is NOT taken for a refusal; ${settle}`;
    const wj = s2.warrants.find((w) => w.id === p.warrant);
    const held = wj?.checked?.parts.find((d2) => d2.parts.some((x) => x.slot === p.slot && x.u === p.u && x.v === p.v && x.proof === p.proof));
    const after = held?.completedAt != null && held.completedAt * 1e3 < Date.parse(p.closedAt);
    if (held && !after && !acceptedEvent(s2, p.warrant, held.guardian, p.slot))
      return `Horizon lists a deliver_item of the guardian's account ${p.account} as failed, with the very bytes the contract holds as guardian ${held.guardian}'s part for slot ${p.slot}: it may be the delivery the contract accepted, whose event is not in this reading, so it is NOT taken for a refusal; ${settle}`;
    return null;
  }
  var acceptedEvent = (s2, id, g, slot) => s2.events.find((e) => e.name === "part_accepted" && e.topics[0] === id && Number(e.data?.guardian) === g && Number(e.data?.slot) === slot);
  var NONE_LISTED = "Horizon lists no refused part from the guardians' accounts for this warrant";
  var doubts = (s2, id) => (s2.refused?.read?.parts ?? []).filter((p) => p.warrant === id).flatMap((p) => {
    const why = doubtOf(s2, p);
    return why === null ? [] : [{ text: `refused parts, one NOT checked: ${why}`, tx: p.tx }];
  });
  function refusedOf(s2, o) {
    const { id, checked, warrant: w } = o.wj;
    const guardians2 = s2.generations?.find((g) => g.generation === (w.generation ?? 1))?.guardians ?? s2.guardians;
    const seatOf = (address) => guardians2.find((g) => g.address === address)?.index ?? null;
    return (s2.refused?.read?.parts ?? []).filter((p) => p.warrant === id && doubtOf(s2, p) === null).map((part) => {
      const [seat, author] = [seatOf(part.account), seatOf(part.caller)];
      const b = part.slot === null ? void 0 : checked?.points[part.slot];
      const Ki = author === null ? null : o.keyOf(author);
      const right = b !== void 0 && Ki !== null && author !== null && o.authorityKey !== null && verifyPart({ u: unhex(part.u), v: unhex(part.v), proof: unhex(part.proof) }, author, Ki, unhex(b), o.authorityKey, o.instance, id, part.slot);
      const delivery = checked?.parts.find((d2) => d2.guardian === author && d2.parts.some((x) => x.slot === part.slot));
      const event = acceptedEvent(s2, id, author, part.slot);
      const before = event ? event.ledger < part.ledger : delivery !== void 0 && delivery.completedAt !== null && delivery.completedAt * 1e3 < Date.parse(part.closedAt);
      const again = delivery !== void 0 && before;
      const taken = delivery !== void 0 && !before ? { ledger: event?.ledger ?? null } : null;
      return { part, seat, right, again, taken, ...part.caller !== null && part.caller !== part.account ? { as: author === null ? part.caller : `guardian ${author}` } : {} };
    });
  }
  function refusedGaps(s2, id) {
    const { refused } = s2;
    if (!refused) return [];
    if (!refused.read) return [{ text: `refused parts were NOT looked for: the failed transactions of the guardians' accounts could not be read (${refused.why ?? "no reason recorded"})` }];
    const r = refused.read;
    const out = doubts(s2, id);
    if (r.oldestLedger > (s2.deployedLedger ?? 0) && s2.deployedLedger !== void 0) out.push({ text: `refused parts before ledger ${r.oldestLedger} were NOT looked for: Horizon no longer has them, and the instance is of ledger ${s2.deployedLedger}` });
    if (s2.ledger - r.toLedger > HORIZON_LAG) out.push({ text: `refused parts after ledger ${r.toLedger} were NOT looked for: the list read of the guardians' failed transactions ends there, ${s2.ledger - r.toLedger} ledgers before this reading; npm run verify reads it from Horizon again` });
    return out;
  }
  function refusedLines(s2, o) {
    const { id } = o.wj;
    const found = refusedOf(s2, o);
    const lines = found.map((r2) => {
      const { part: p } = r2;
      const who = r2.seat === null ? `account ${p.account}, a guardian of another generation of shares` : `guardian ${r2.seat}`;
      const where = `${who}, warrant ${id}, ${p.slot === null ? "no slot (the call is malformed)" : `slot ${p.slot}`}${r2.as ? `, in ${r2.as}'s name` : ""}`;
      if (r2.right && r2.again) return line("info", `refused again: ${where}: a right part for a slot the contract had one for already; it leaves nothing new`, p.tx);
      const left = "the failed transaction signed by the guardian's account";
      if (r2.right) {
        const why = !r2.taken ? "it is the right one, sent when the contract would not take it (no vote, or too late); the contract kept nothing, but the part is" : r2.taken.ledger === p.ledger ? `it is the right one, refused and accepted in the same ledger, ${p.ledger}, and the order of the two within it is not known here. If the refusal came before, from then on the part was` : r2.taken.ledger !== null ? `it is the right one, sent before the contract would take it: refused in ledger ${p.ledger}, accepted in ledger ${r2.taken.ledger}. From the refusal on the part was` : "it is the right one, and the contract holds one for that slot, but nothing read here shows that it had it before this refusal. From the refusal on the part was";
        return line("warn", `REFUSED PART: ${where}: ${why} public in ${left}, and the authority can decrypt it: with another guardian's part for slot ${p.slot}, refused or accepted, it opens the transfer there if the scope names one`, p.tx);
      }
      return line("warn", `REFUSED PART: ${where}: it does not verify against the warrant's blinded point there, so the contract kept nothing and suspended nobody; its bytes stay public in ${left}, and the authority can decrypt them. What it is a part of cannot be told from here; one guardian's part opens nothing by itself, the parts of two guardians for the same transfer open it`, p.tx);
    });
    if (!o.wj.checked) return [...lines, ...doubts(s2, id).map((g) => line("unchecked", g.text, g.tx))];
    const { refused } = s2;
    if (!refused) return [line("info", "this reading did not look for refused parts (the failed transactions of the guardians' accounts)")];
    const r = refused.read;
    const n2 = found.length;
    const doubted = doubts(s2, id).length;
    if (r) lines.push(line("info", `failed transactions of the guardians' accounts, ledgers ${r.fromLedger} to ${r.toLedger}: ${n2 === 0 ? NONE_LISTED : `Horizon lists ${n2} refused ${n2 === 1 ? "part" : "parts"} from the guardians' accounts for this warrant`}${doubted === 0 ? "" : `, apart from ${doubted} not checked below`}. Only calls to deliver_item from those accounts are looked at: what a guardian sends in another call, from another account or outside the network does not show. That the list is whole, that each transaction failed and in which ledger is Horizon's word: a refused part it left out would not show here; npm run verify -- --history holds the transactions in it against the network's archives`));
    return [...lines, ...refusedGaps(s2, id).map((g) => line("unchecked", g.text, g.tx))];
  }
  var isRefusedPart = (l) => l.verdict === "warn" && l.text.startsWith("REFUSED PART");
  var refusedNote = (lines) => lines.some(isRefusedPart) ? ", a part it refused" : "";
  function authorityFaults(wj) {
    const { scope, checked } = wj;
    if (!checked) return [];
    const recorded = checked.faults.map((f) => ({ slot: f.slot, guardians: [...f.guardians], recordedAt: f.recordedAt }));
    const wrong = scope ? wrongPoints(scope.items.map(scopeItemOf), unhex(scope.salt), checked.points.map(unhex)) : [];
    return [...recorded, ...wrong.filter((slot) => !recorded.some((f) => f.slot === slot)).map((slot) => ({ slot, guardians: [], recordedAt: null }))].sort((a, b) => a.slot - b.slot);
  }
  function pointLines(o) {
    const { id, scope, checked } = o.wj;
    if (!scope || !checked) return { lines: [], violations: [] };
    const n2 = scope.items.length;
    const wrong = wrongPoints(scope.items.map(scopeItemOf), unhex(scope.salt), checked.points.map(unhex));
    const lines = [];
    const violations = [];
    if (wrong.length === 0) lines.push(line("ok", `the ${MAX_ITEMS} blinded points, recomputed here from the revealed salt and scope, are the published ones: ${n2} for the transfers named, ${MAX_ITEMS - n2} that stand for none`));
    for (const slot of wrong) {
      const fault = checked.faults.find((f) => f.slot === slot);
      const what = `VIOLATION of the authority: blinded point ${slot} is not the one the revealed scope and salt give${slot < n2 ? "" : " (a slot past the transfers it names)"}`;
      lines.push(line("warn", fault ? `${what}, recorded by the contract${fault.guardians.length ? `; guardian(s) ${fault.guardians.join(", ")} had given a part for it` : "; no guardian gave a part for it"}` : `${what}; anyone can have the contract record it (challenge_point ${id} ${slot})`, o.tx("point_checked", (x) => Number(x.slot) === slot)));
      if (!fault) continue;
      const item = scope.items[slot];
      const event = item ? eventKey(item.event) : eventKey({ txHash: toHex(new Uint8Array(32)), eventIndex: slot });
      for (const guardian of fault.guardians) violations.push({ guardian, kind: item ? "WrongPoint" : "OutOfScope", event, slot });
    }
    const untrue = checked.faults.filter((f) => !wrong.includes(f.slot));
    if (untrue.length > 0) lines.push(line("fail", `the contract records blinded point(s) ${untrue.map((f) => f.slot).join(", ")} as wrong, but they are right here`));
    return { lines, violations };
  }

  // packages/chain/src/network.ts
  var TESTNET = {
    name: "testnet",
    passphrase: "Test SDF Network ; September 2015",
    rpcUrl: "https://soroban-testnet.stellar.org",
    horizonUrl: "https://horizon-testnet.stellar.org",
    friendbotUrl: "https://friendbot.stellar.org"
  };

  // packages/chain/src/executable.ts
  var NOT_PLAIN_WASM = "is not a plain Wasm hash (a CAP-85 external reference can be repointed by its owner)";
  var hex2 = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  function executableOf(entry, contractId) {
    const v = new DataView(entry.buffer, entry.byteOffset, entry.byteLength);
    const at2 = (o) => o + 4 <= entry.length ? v.getInt32(o) : null;
    if (at2(0) !== 6 || at2(4) !== 0 || at2(8) !== 1 || at2(44) !== 20 || at2(52) !== 19) return { kind: "unknown", detail: "the ledger entry is not a contract instance entry" };
    if (at2(48) !== 1) return { kind: "unknown", detail: "the instance entry is not persistent" };
    if (contractId.length !== 32 || entry.subarray(12, 44).some((b, i) => b !== contractId[i])) return { kind: "unknown", detail: "the ledger entry returned is the instance of another contract" };
    const type = at2(56);
    switch (type) {
      case 0:
        return entry.length >= 92 ? { kind: "wasm", sha256: hex2(entry.subarray(60, 92)) } : { kind: "unknown", detail: "the Wasm hash is cut short" };
      case 1:
        return { kind: "stellar-asset" };
      case 2:
        return { kind: "external-ref" };
      case null:
        return { kind: "unknown", detail: "the entry ends before the executable" };
      default:
        return { kind: "unknown", detail: `executable type ${type}` };
    }
  }
  function wasmOf(x) {
    return x.kind === "wasm" ? x.sha256 : null;
  }
  function notPlainWasm(x) {
    switch (x.kind) {
      case "wasm":
        return `the plain Wasm hash ${x.sha256}`;
      case "stellar-asset":
        return "a Stellar asset contract (built into the network, not Wasm)";
      case "external-ref":
        return "a CAP-85 external reference, which its owner can repoint to other code";
      case "unknown":
        return `of a type this reader does not know (${x.detail})`;
      case "not-live":
        return "missing from the ledger (archived, expired or never deployed)";
      case "not-read":
        return "not read (an in-memory contract has no ledger entry)";
    }
  }

  // packages/chain/src/token-rules.ts
  function tokenProblem(w, registry, pins) {
    const tw = wasmOf(w.token);
    if (tw === null || !pins.tokenWasm.includes(tw)) return { kind: "token-code", found: w.token };
    if (w.auditor !== registry) return { kind: "token-registry", found: w.auditor };
    const vw = w.verifierExecutable ? wasmOf(w.verifierExecutable) : null;
    if (w.verifier === null || vw === null || !pins.verifierWasm.includes(vw)) return { kind: "verifier-code", verifier: w.verifier, found: w.verifierExecutable };
    if (!pins.verifiers.includes(w.verifier)) return { kind: "verifier-unpinned", verifier: w.verifier };
    if (w.verifierHasAdmin) return { kind: "verifier-admin", verifier: w.verifier };
    if (!Array.isArray(w.verifierRoles) || w.verifierRoles.length > 0) return { kind: "verifier-roles", verifier: w.verifier, roles: Array.isArray(w.verifierRoles) ? w.verifierRoles : null };
    const wanted = Object.keys(pins.verificationKeys);
    const bad = wanted.filter((c) => w.verificationKeys[c] !== pins.verificationKeys[c]);
    if (wanted.length === 0 || bad.length > 0) return { kind: "verifier-keys", verifier: w.verifier, circuits: wanted.length === 0 ? ["(no pinned key)"] : bad };
    return null;
  }
  function tokenProblemText(problem, t, registry) {
    switch (problem.kind) {
      case "token-code": {
        const what = problem.found.kind === "wasm" ? `wasm ${problem.found.sha256}` : notPlainWasm(problem.found);
        return {
          en: `the instance file's token ${t} runs ${what}, not the pinned code of OpenZeppelin's confidential token (wasm/SHA256SUMS): its "transfers" prove nothing`,
          pt: `o token ${t} do arquivo da instância roda ${what}, não o código fixado do token confidencial da OpenZeppelin (wasm/SHA256SUMS): as "transferências" dele não provam nada`
        };
      }
      case "token-registry":
        return {
          en: `the token ${t} is wired to the registry ${problem.found ?? "(none)"}, not to this contract's registry ${registry}: this key does not audit it`,
          pt: `o token ${t} está ligado ao registro ${problem.found ?? "(nenhum)"}, não ao registro deste contrato, ${registry}: esta chave não o audita`
        };
      case "verifier-code":
        return {
          en: `the verifier of the token ${t} (${problem.verifier ?? "none"}) does not run the pinned verifier code of OpenZeppelin (wasm/SHA256SUMS): its proofs prove nothing`,
          pt: `o verificador do token ${t} (${problem.verifier ?? "nenhum"}) não roda o código fixado do verificador da OpenZeppelin (wasm/SHA256SUMS): as provas dele não provam nada`
        };
      case "verifier-unpinned":
        return {
          en: `the verifier ${problem.verifier} of the token ${t} is not one this repository pins (deployments/confidential-token.json): it is read only as it is today, so nothing shows which keys it held when the transfers were made`,
          pt: `o verificador ${problem.verifier} do token ${t} não é um dos fixados neste repositório (deployments/confidential-token.json): ele só é lido como está hoje, então nada mostra que chaves ele tinha quando as transferências foram feitas`
        };
      case "verifier-admin":
        return {
          en: `the verifier ${problem.verifier} of the token ${t} still has an admin, who can change its verification keys`,
          pt: `o verificador ${problem.verifier} do token ${t} ainda tem um administrador, que pode trocar as chaves de verificação`
        };
      case "verifier-roles":
        return problem.roles === null ? {
          en: `the list of roles of the verifier ${problem.verifier} of the token ${t} could not be read: nothing shows that no account can change its verification keys`,
          pt: `não deu para ler a lista de papéis do verificador ${problem.verifier} do token ${t}: nada mostra que nenhuma conta pode trocar as chaves de verificação`
        } : {
          en: `the verifier ${problem.verifier} of the token ${t} holds accounts in the roles ${problem.roles.join(", ")}, which can change its verification keys`,
          pt: `o verificador ${problem.verifier} do token ${t} tem contas nos papéis ${problem.roles.join(", ")}, que podem trocar as chaves de verificação`
        };
      case "verifier-keys":
        return {
          en: `the verifier ${problem.verifier} of the token ${t} does not hold the SDK's verification keys (circuits ${problem.circuits.join(", ")}): its proofs prove nothing`,
          pt: `o verificador ${problem.verifier} do token ${t} não guarda as chaves de verificação do SDK (circuitos ${problem.circuits.join(", ")}): as provas dele não provam nada`
        };
    }
  }

  // packages/chain/src/errors.ts
  var ERROR_NAMES = {
    1: "NotGuardian",
    2: "AlreadyPosted",
    3: "DkgIncomplete",
    4: "InvalidPoint",
    5: "KeyNotSet",
    6: "UnknownWarrant",
    7: "AlreadyVoted",
    8: "NotApproved",
    9: "NotApprover",
    10: "AlreadyDelivered",
    11: "BadProof",
    12: "KeyAlreadySet",
    13: "BadGuardians",
    14: "WrongEpoch",
    15: "DkgClosed",
    16: "NotPosted",
    17: "AlreadyConfirmed",
    18: "BadShares",
    19: "UnknownAuthority",
    20: "AuthorityExists",
    21: "AuthorityNotApproved",
    22: "Suspended",
    23: "BadTimes",
    24: "Expired",
    25: "AlreadyDecided",
    26: "NoticeNotReached",
    27: "ExtensionNotAllowed",
    28: "AlreadyRevealed",
    29: "ScopeMismatch",
    30: "TooManyItems",
    31: "ScopeNotRevealed",
    32: "NoDelivery",
    33: "AlreadyPublished",
    34: "BundleMismatch",
    35: "NoPublicTrail",
    36: "EnvelopeTooLarge",
    37: "NotLate",
    38: "BadProfile",
    39: "AuthorityActive",
    40: "AlreadyFlagged",
    41: "ExtensionNotRequested",
    42: "NoSuchItem",
    43: "AlreadyChallenged",
    44: "BadTtl",
    45: "AlreadyComplained",
    46: "NoComplaint",
    47: "AnswerWindowOpen",
    48: "ComplaintOpen",
    49: "WrongMode",
    50: "PopNotOpen",
    51: "NotSigner",
    52: "NonceReused",
    53: "Blamed",
    54: "PopSessionActive",
    55: "NoPopProof",
    56: "DkgActive",
    57: "Disqualified",
    58: "BadX25519",
    63: "UnknownGeneration",
    64: "ReshareActive",
    65: "WarrantsPending",
    66: "UnknownReshare",
    67: "ReshareClosed",
    68: "BadDealing",
    69: "BadDealerSet",
    70: "NotNewGuardian",
    71: "ReshareWindowOpen",
    72: "KeyMismatch",
    73: "ReshareNotApproved",
    74: "EarlierGeneration",
    75: "ReshareCooldown",
    76: "CardsMismatch",
    77: "BadPoints",
    78: "NotChecked",
    79: "CheckedWarrant"
  };
  var ContractError = class extends Error {
    constructor(code, method) {
      super(`${method}: contract error ${code} (${ERROR_NAMES[code] ?? "unknown"})`);
      this.code = code;
      this.method = method;
      this.name = "ContractError";
    }
    code;
    method;
    get errorName() {
      return ERROR_NAMES[this.code] ?? "unknown";
    }
  };
  var SimulationError = class extends Error {
    constructor(message) {
      super(message);
      this.name = "SimulationError";
    }
  };
  var MAX_JSON = 300;
  function shortJson(v) {
    const seen = /* @__PURE__ */ new WeakSet();
    let text;
    try {
      text = JSON.stringify(v, (_k, x) => {
        if (typeof x === "bigint") return x.toString();
        if (x !== null && typeof x === "object") {
          if (seen.has(x)) return "[circular]";
          seen.add(x);
        }
        return x;
      });
    } catch {
      text = void 0;
    }
    if (text === void 0) return "";
    return text.length > MAX_JSON ? `${text.slice(0, MAX_JSON)}...` : text;
  }
  function describeObject(o, depth) {
    const r = o;
    if (typeof r.message === "string" && r.message.length > 0) {
      const data2 = r.data === void 0 ? "" : ` (${typeof r.data === "string" ? r.data : shortJson(r.data)})`;
      return `${typeof r.code === "number" ? `RPC error ${r.code}: ` : ""}${r.message}${data2}`;
    }
    if (r.error !== void 0 && depth < 3) return errorText(r.error, depth + 1);
    const json = shortJson(o);
    if (json && json !== "{}") return json;
    const name = Object.getPrototypeOf(o)?.constructor?.name;
    return `${name || "object"} without a message`;
  }
  function errorText(err, depth) {
    if (err instanceof Error) {
      let m = err.message || err.name || "Error without a message";
      const answer = err.response?.data?.error;
      if (answer !== void 0 && depth < 3) {
        const inner = errorText(answer, depth + 1);
        if (!m.includes(inner)) m += `: ${inner}`;
      }
      const cause = err.cause;
      if (cause !== void 0 && cause !== err && depth < 3) {
        const c = errorText(cause, depth + 1);
        if (!m.includes(c)) m += ` (${c})`;
      }
      return m;
    }
    if (typeof err === "string") return err || "empty error text";
    if (err === null || err === void 0) return `unknown error (${String(err)})`;
    if (typeof err === "object") return describeObject(err, depth);
    return String(err);
  }
  function errorMessage(err) {
    return errorText(err, 0);
  }

  // site/src/xdr.ts
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var B64_INDEX = new Map([...B64].map((c, i) => [c, i]));
  function fromBase64(s2) {
    const clean2 = s2.replace(/[\s=]/g, "");
    const out = new Uint8Array(Math.floor(clean2.length * 3 / 4));
    let bits = 0;
    let acc = 0;
    let o = 0;
    for (const c of clean2) {
      const v = B64_INDEX.get(c);
      if (v === void 0) throw new Error(`not base64: ${c}`);
      acc = acc << 6 | v;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out[o++] = acc >> bits & 255;
      }
    }
    return out.subarray(0, o);
  }
  function toBase64(b) {
    let s2 = "";
    for (let i = 0; i < b.length; i += 3) {
      const n2 = b[i] << 16 | (b[i + 1] ?? 0) << 8 | (b[i + 2] ?? 0);
      s2 += B64[n2 >> 18 & 63] + B64[n2 >> 12 & 63];
      s2 += i + 1 < b.length ? B64[n2 >> 6 & 63] : "=";
      s2 += i + 2 < b.length ? B64[n2 & 63] : "=";
    }
    return s2;
  }
  var toHex2 = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  var B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  function crc16xmodem(data2) {
    let crc = 0;
    for (const byte of data2) {
      crc ^= byte << 8;
      for (let i = 0; i < 8; i += 1) crc = crc & 32768 ? (crc << 1 ^ 4129) & 65535 : crc << 1 & 65535;
    }
    return crc;
  }
  function base32(data2) {
    let out = "";
    let bits = 0;
    let acc = 0;
    for (const byte of data2) {
      acc = acc << 8 | byte;
      bits += 8;
      while (bits >= 5) {
        bits -= 5;
        out += B32[acc >> bits & 31];
      }
      acc &= (1 << bits) - 1;
    }
    if (bits > 0) out += B32[acc << 5 - bits & 31];
    return out;
  }
  function unbase32(s2) {
    const out = [];
    let bits = 0;
    let acc = 0;
    for (const c of s2) {
      const v = B32.indexOf(c);
      if (v < 0) throw new Error(`not base32: ${c}`);
      acc = acc << 5 | v;
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        out.push(acc >> bits & 255);
      }
      acc &= (1 << bits) - 1;
    }
    return new Uint8Array(out);
  }
  var VERSION2 = { G: 6 << 3, C: 2 << 3, M: 12 << 3, B: 1 << 3, L: 11 << 3 };
  function encodeStrKey(version, payload) {
    const body = new Uint8Array(1 + payload.length);
    body[0] = version;
    body.set(payload, 1);
    const crc = crc16xmodem(body);
    const full = new Uint8Array(body.length + 2);
    full.set(body);
    full[body.length] = crc & 255;
    full[body.length + 1] = crc >> 8;
    return base32(full);
  }
  function decodeStrKey(s2) {
    const raw = unbase32(s2);
    if (raw.length < 3) throw new Error(`not a strkey: ${s2}`);
    const body = raw.subarray(0, raw.length - 2);
    const crc = crc16xmodem(body);
    if (raw[raw.length - 2] !== (crc & 255) || raw[raw.length - 1] !== crc >> 8) throw new Error(`bad strkey checksum: ${s2}`);
    if (encodeStrKey(body[0], body.subarray(1)) !== s2) throw new Error(`not a canonical strkey: ${s2}`);
    return { version: body[0], payload: body.slice(1) };
  }
  var isContractId = (s2) => {
    try {
      const k = decodeStrKey(s2);
      return k.version === VERSION2.C && k.payload.length === 32;
    } catch {
      return false;
    }
  };
  var isAccountId = (s2) => {
    try {
      const k = decodeStrKey(s2);
      return k.version === VERSION2.G && k.payload.length === 32;
    } catch {
      return false;
    }
  };
  var TAGS = ["bool", "void", "error", "u32", "i32", "u64", "i64", "timepoint", "duration", "u128", "i128", "u256", "i256", "bytes", "string", "symbol", "vec", "map", "address", "instance", "instanceKey", "nonceKey"];
  var XdrReader = class {
    constructor(b) {
      this.b = b;
      this.view = new DataView(b.buffer, b.byteOffset, b.byteLength);
    }
    b;
    o = 0;
    view;
    get done() {
      return this.o === this.b.length;
    }
    need(n2) {
      if (this.o + n2 > this.b.length) throw new Error("XDR ends too early");
    }
    u32() {
      this.need(4);
      const v = this.view.getUint32(this.o);
      this.o += 4;
      return v;
    }
    i32() {
      this.need(4);
      const v = this.view.getInt32(this.o);
      this.o += 4;
      return v;
    }
    u64() {
      this.need(8);
      const v = this.view.getBigUint64(this.o);
      this.o += 8;
      return v;
    }
    i64() {
      this.need(8);
      const v = this.view.getBigInt64(this.o);
      this.o += 8;
      return v;
    }
    bool() {
      const v = this.u32();
      if (v > 1) throw new Error(`bad XDR bool ${v}`);
      return v === 1;
    }
    fixed(n2) {
      this.need(n2);
      const v = this.b.slice(this.o, this.o + n2);
      this.o += n2 + (4 - n2 % 4) % 4;
      return v;
    }
    varBytes() {
      return this.fixed(this.u32());
    }
  };
  function readAddress(r) {
    const kind = r.i32();
    switch (kind) {
      case 0: {
        const keyType = r.i32();
        if (keyType !== 0) throw new Error(`unsupported public key type ${keyType}`);
        return encodeStrKey(VERSION2.G, r.fixed(32));
      }
      case 1:
        return encodeStrKey(VERSION2.C, r.fixed(32));
      case 2: {
        const id = r.u64();
        const key = r.fixed(32);
        const idBytes = new Uint8Array(8);
        new DataView(idBytes.buffer).setBigUint64(0, id);
        const payload = new Uint8Array(40);
        payload.set(key);
        payload.set(idBytes, 32);
        return encodeStrKey(VERSION2.M, payload);
      }
      case 3: {
        const t = r.i32();
        const h2 = r.fixed(32);
        const payload = new Uint8Array(33);
        payload[0] = t;
        payload.set(h2, 1);
        return encodeStrKey(VERSION2.B, payload);
      }
      case 4:
        return encodeStrKey(VERSION2.L, r.fixed(32));
      default:
        throw new Error(`unknown ScAddress type ${kind}`);
    }
  }
  function readMap(r) {
    const n2 = r.u32();
    const out = [];
    for (let i = 0; i < n2; i += 1) out.push({ key: readScVal(r), val: readScVal(r) });
    return out;
  }
  function readScVal(r) {
    const code = r.i32();
    const t = TAGS[code];
    switch (t) {
      case "bool":
        return { t, v: r.bool() };
      case "void":
      case "instanceKey":
        return { t };
      case "error": {
        const kind = r.i32();
        return { t, kind, code: kind === 0 ? r.u32() : r.i32() };
      }
      case "u32":
        return { t, v: r.u32() };
      case "i32":
        return { t, v: r.i32() };
      case "u64":
      case "timepoint":
      case "duration":
        return { t, v: r.u64() };
      case "i64":
        return { t, v: r.i64() };
      case "u128": {
        const hi = r.u64();
        return { t, v: hi << 64n | r.u64() };
      }
      case "i128": {
        const hi = r.i64();
        return { t, v: hi << 64n | r.u64() };
      }
      case "u256":
      case "i256": {
        const a = t === "u256" ? r.u64() : r.i64();
        const b = r.u64();
        const c = r.u64();
        const d2 = r.u64();
        return { t, v: a << 192n | b << 128n | c << 64n | d2 };
      }
      case "bytes":
        return { t, v: r.varBytes() };
      case "string":
      case "symbol":
        return { t, v: r.varBytes() };
      case "vec": {
        if (!r.bool()) return { t, v: null };
        const n2 = r.u32();
        const v = [];
        for (let i = 0; i < n2; i += 1) v.push(readScVal(r));
        return { t, v };
      }
      case "map":
        return { t, v: r.bool() ? readMap(r) : null };
      case "address":
        return { t, v: readAddress(r) };
      case "instance": {
        const exe = r.i32();
        if (exe !== 0 && exe !== 1) throw new Error(`contract executable type ${exe} is not one this reader decodes: not a plain Wasm hash`);
        const wasm = exe === 0 ? r.fixed(32) : null;
        return { t, wasm, storage: r.bool() ? readMap(r) : null };
      }
      case "nonceKey":
        return { t, v: r.i64() };
      default:
        throw new Error(`unknown ScVal type ${code}`);
    }
  }
  function decodeScVal(base64) {
    const r = new XdrReader(fromBase64(base64));
    const v = readScVal(r);
    if (!r.done) throw new Error("trailing bytes after an ScVal");
    return v;
  }
  var utf83 = new TextDecoder("utf-8", { fatal: true });
  function toNative(v) {
    switch (v.t) {
      case "void":
        return null;
      case "bool":
      case "u32":
      case "i32":
      case "address":
        return v.v;
      case "u64":
      case "i64":
      case "timepoint":
      case "duration":
      case "u128":
      case "i128":
      case "u256":
      case "i256":
        return v.v;
      case "bytes":
        return v.v;
      case "string":
      case "symbol":
        try {
          return utf83.decode(v.v);
        } catch {
          return v.v;
        }
      case "vec":
        return (v.v ?? []).map(toNative);
      case "map":
        return Object.fromEntries((v.v ?? []).map((e) => [toNative(e.key), toNative(e.val)]));
      case "error":
        return v.kind === 0 ? { type: "contract", code: v.code } : { type: "system", code: v.code };
      case "instance":
        return { wasm: v.wasm, storage: v.storage };
      case "instanceKey":
        return null;
      case "nonceKey":
        return v.v;
    }
  }
  function jsonSafe(v) {
    if (v instanceof Uint8Array) return toHex2(v);
    if (typeof v === "bigint") return v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= -BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString();
    if (Array.isArray(v)) return v.map(jsonSafe);
    if (v !== null && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, jsonSafe(x)]));
    return v;
  }
  var XdrWriter = class {
    parts = [];
    u32(v) {
      this.parts.push(v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255);
      return this;
    }
    i32(v) {
      return this.u32(v >>> 0);
    }
    u64(v) {
      for (let s2 = 56n; s2 >= 0n; s2 -= 8n) this.parts.push(Number(v >> s2 & 0xffn));
      return this;
    }
    bool(v) {
      return this.u32(v ? 1 : 0);
    }
    fixed(b) {
      for (const x of b) this.parts.push(x);
      for (let i = 0; i < (4 - b.length % 4) % 4; i += 1) this.parts.push(0);
      return this;
    }
    varBytes(b) {
      return this.u32(b.length).fixed(b);
    }
    bytes() {
      return new Uint8Array(this.parts);
    }
  };
  function writeAddress(w, address) {
    const k = decodeStrKey(address);
    if (k.version === VERSION2.G) w.i32(0).i32(0).fixed(k.payload);
    else if (k.version === VERSION2.C) w.i32(1).fixed(k.payload);
    else throw new Error(`only G... and C... addresses are written here: ${address}`);
  }
  var ascii = new TextEncoder();
  function writeScVal(w, v) {
    w.i32(TAGS.indexOf(v.t));
    switch (v.t) {
      case "bool":
        w.bool(v.v);
        return;
      case "void":
      case "instanceKey":
        return;
      case "u32":
        w.u32(v.v);
        return;
      case "i32":
        w.i32(v.v);
        return;
      case "u64":
      case "timepoint":
      case "duration":
      case "i64":
        w.u64(BigInt.asUintN(64, v.v));
        return;
      case "bytes":
      case "string":
      case "symbol":
        w.varBytes(v.v);
        return;
      case "vec":
        w.bool(v.v !== null);
        if (v.v) {
          w.u32(v.v.length);
          for (const x of v.v) writeScVal(w, x);
        }
        return;
      case "map":
        w.bool(v.v !== null);
        if (v.v) {
          w.u32(v.v.length);
          for (const e of v.v) {
            writeScVal(w, e.key);
            writeScVal(w, e.val);
          }
        }
        return;
      case "address":
        writeAddress(w, v.v);
        return;
      default:
        throw new Error(`writing ScVal ${v.t} is not supported here`);
    }
  }
  var u32 = (v) => ({ t: "u32", v });
  var sym = (s2) => ({ t: "symbol", v: ascii.encode(s2) });
  var addr = (a) => ({ t: "address", v: a });
  function encodeScVal(v) {
    const w = new XdrWriter();
    writeScVal(w, v);
    return toBase64(w.bytes());
  }
  function contractInstanceKey(contract) {
    return contractDataKey(contract, { t: "instanceKey" });
  }
  function contractDataKey(contract, key) {
    const w = new XdrWriter();
    w.i32(6);
    writeAddress(w, contract);
    writeScVal(w, key);
    w.i32(1);
    return toBase64(w.bytes());
  }
  function decodeContractData(base64) {
    const r = new XdrReader(fromBase64(base64));
    const type = r.i32();
    if (type !== 6) throw new Error(`ledger entry type ${type} is not CONTRACT_DATA`);
    const ext = r.i32();
    if (ext !== 0) throw new Error(`unsupported contract data extension ${ext}`);
    const contract = readAddress(r);
    const key = readScVal(r);
    const durability = r.i32();
    const val = readScVal(r);
    return { contract, key, durability, val };
  }
  function accountKey(address) {
    const k = decodeStrKey(address);
    if (k.version !== VERSION2.G) throw new Error(`not an account: ${address}`);
    return toBase64(new XdrWriter().i32(0).i32(0).fixed(k.payload).bytes());
  }
  function decodeAccount(base64) {
    const r = new XdrReader(fromBase64(base64));
    const type = r.i32();
    if (type !== 0) throw new Error(`ledger entry type ${type} is not ACCOUNT`);
    const publicKey = () => {
      const t = r.i32();
      if (t !== 0) throw new Error(`unsupported public key type ${t}`);
      return r.fixed(32);
    };
    const address = encodeStrKey(VERSION2.G, publicKey());
    r.i64();
    r.i64();
    r.u32();
    if (r.bool()) publicKey();
    r.u32();
    r.varBytes();
    const thresholds = [...r.fixed(4)];
    const weights = [thresholds[0]];
    const signers = r.u32();
    for (let i = 0; i < signers; i += 1) {
      const kind = r.i32();
      if (kind < 0 || kind > 3) throw new Error(`unknown signer type ${kind}`);
      r.fixed(32);
      if (kind === 3) r.varBytes();
      weights.push(r.u32());
    }
    return { address, thresholds, weights };
  }
  var NULL_ACCOUNT = encodeStrKey(VERSION2.G, new Uint8Array(32));
  function invokeEnvelope(contract, fn, args) {
    const w = new XdrWriter();
    w.i32(2);
    w.i32(0).fixed(new Uint8Array(32));
    w.u32(100);
    w.u64(0n);
    w.i32(0);
    w.i32(0);
    w.u32(1);
    w.bool(false);
    w.i32(24);
    w.i32(0);
    writeAddress(w, contract);
    w.varBytes(ascii.encode(fn));
    w.u32(args.length);
    for (const a of args) writeScVal(w, a);
    w.u32(0);
    w.i32(0);
    w.u32(0);
    return toBase64(w.bytes());
  }

  // site/src/shim/chain.ts
  var unavailable2 = (what) => () => {
    throw new Error(`${what} is not part of the transparency page`);
  };
  var readContractInstance = unavailable2("readContractInstance");
  var rpcServer = unavailable2("rpcServer");
  var simulateRead = unavailable2("simulateRead");

  // packages/tools/src/checks.ts
  var ok = (text, tx2) => ({ verdict: "ok", text, ...tx2 ? { tx: tx2 } : {} });
  var fail = (text, tx2) => ({ verdict: "fail", text, ...tx2 ? { tx: tx2 } : {} });
  var warn = (text, tx2) => ({ verdict: "warn", text, ...tx2 ? { tx: tx2 } : {} });
  var info = (text, tx2) => ({ verdict: "info", text, ...tx2 ? { tx: tx2 } : {} });
  var unchecked = (text, tx2) => ({ verdict: "unchecked", text, ...tx2 ? { tx: tx2 } : {} });
  var short = (h2) => h2.length > 16 ? `${h2.slice(0, 8)}...${h2.slice(-6)}` : h2;
  var eventName = (s2, e) => {
    const t = s2.transfers.find((x) => eventKey(x.event) === eventKey(e));
    return t?.label ?? `event ${short(e.txHash)}#${e.eventIndex}`;
  };
  var isoTime = (t) => new Date(t * 1e3).toISOString().replace(".000Z", "Z");
  var instanceBytes = (s2) => instanceCtx(networkId(TESTNET.passphrase), s2.contract);
  function tryPoint(b) {
    try {
      return pointFromBytes(b);
    } catch {
      return null;
    }
  }
  function tryDelivery(index, it) {
    try {
      return { index, U: pointFromBytes(it.u), V: pointFromBytes(it.v), proof: deliveryProofFromBytes(it.proof) };
    } catch {
      return null;
    }
  }
  function publicDealings(s2, epoch) {
    const d2 = s2.dkg.find((x) => x.epoch === epoch);
    if (!d2) return null;
    const out = d2.disqualified ?? [];
    const qual = [1, 2, 3].filter((j) => !out.includes(j));
    const used = d2.dealings.filter((x) => qual.includes(x.dealer));
    if (qual.length < 2 || used.length !== qual.length) return null;
    return used.map((x) => ({ dealer: x.dealer, commitments: [pointFromBytes(unhex(x.a0)), pointFromBytes(unhex(x.a1))], pok: proofFromBytes(unhex(x.pok)) }));
  }
  function verificationKeyOf(s2, epoch, index, generation = 1) {
    if (generation <= 1) {
      const d2 = publicDealings(s2, epoch);
      return d2 ? verificationKey(index, d2) : null;
    }
    return recomputedGeneration(s2, epoch, generation)?.[index - 1] ?? null;
  }
  function recomputedGeneration(s2, epoch, g) {
    const gen = s2.generations?.find((x) => x.generation === g);
    const r = gen?.reshare != null ? s2.reshares?.find((x) => x.id === gen.reshare) : void 0;
    const dealings = publicDealings(s2, epoch);
    if (!gen || !r || !dealings || gen.dealers.length < 2) return null;
    const before = [1, 2, 3].map((i) => verificationKeyOf(s2, epoch, i, g - 1));
    const used = gen.dealers.map((j) => r.dealings.find((d2) => d2.dealer === j));
    if (used.some((d2) => d2 === void 0) || before.some((p) => p === null)) return null;
    if (used.some((d2) => !pointFromBytes(unhex(d2.b0)).equals(before[d2.dealer - 1]))) return null;
    try {
      return reshareVerification(groupKey(dealings), used.map((d2) => ({ dealer: d2.dealer, b0: pointFromBytes(unhex(d2.b0)), b1: pointFromBytes(unhex(d2.b1)) })));
    } catch {
      return null;
    }
  }
  function generationChecks(s2, epoch, K) {
    const gens = s2.generations ?? [];
    if (gens.length <= 1) return [];
    const out = [];
    const hexOf = (p) => HexBuffer.from(pointToBytes(p)).toString("hex");
    for (const gen of gens.slice(1)) {
      const g = gen.generation;
      const r = s2.reshares?.find((x) => x.id === gen.reshare);
      const tx2 = s2.events.find((e) => e.name === "reshare_completed" && e.topics[0] === gen.reshare)?.txHash;
      if (!r || r.phase !== "Completed") {
        out.push(fail(`generation ${g}: the redistribution that made it (${gen.reshare ?? "none"}) is not a completed one`, tx2));
        continue;
      }
      const prev = gens.find((x) => x.generation === g - 1);
      const left = (prev?.guardians ?? []).filter((o) => !gen.guardians.some((n2) => n2.address === o.address));
      const joined = gen.guardians.filter((n2) => !(prev?.guardians ?? []).some((o) => o.address === n2.address));
      out.push(
        info(
          `generation ${g}: redistribution ${r.id} approved by guardians [${r.approvals.join(",")}], dealt by [${gen.dealers.join(",")}], confirmed by all three new guardians${left.length === 0 ? " (the same guardians: a refresh of the shares)" : `: ${left.map((x) => short(x.address)).join(", ")} left, ${joined.map((x) => short(x.address)).join(", ")} joined`}`,
          tx2
        )
      );
      for (const j of gen.dealers) {
        const d2 = r.dealings.find((x) => x.dealer === j);
        const Kj = verificationKeyOf(s2, epoch, j, g - 1);
        const good = d2 !== void 0 && Kj !== null && pointFromBytes(unhex(d2.b0)).equals(Kj);
        out.push(
          good ? ok(`generation ${g}: dealer ${j} dealt b0 = K_${j} of generation ${g - 1}: it redistributed its own share, not a value of its choosing`) : fail(`generation ${g}: dealer ${j}'s b0 is not K_${j} of generation ${g - 1}`)
        );
      }
      const Kp = recomputedGeneration(s2, epoch, g);
      for (let i = 1; i <= 3; i += 1) {
        const mine = Kp?.[i - 1];
        out.push(
          mine && hexOf(mine) === gen.verification[i - 1] ? ok(`generation ${g}: K'_${i} = K + ${i}·sum(lambda_j b1_j) recomputed from the dealings equals the contract's`) : fail(`generation ${g}: K'_${i} recomputed from the dealings differs from the contract's`)
        );
      }
    }
    const last = gens[gens.length - 1];
    const gk = s2.groupKey;
    out.push(
      last.verification.every((v, k) => v === gk.verification[k]) ? ok(`group_key() reports the K_i of generation ${last.generation}, the current one`) : fail(`group_key() does not report the K_i of the current generation ${last.generation}`)
    );
    const completed = s2.events.filter((e) => e.name === "reshare_completed").map((e) => e.ledger);
    const writes = s2.lastWrites;
    if (completed.length === 0 && writes) {
      if (hexOf(K) !== gk.key) out.push(fail(`the key changed across the generations of shares`));
      else if (writes.registryKey >= writes.firstReshare) out.push(fail(`the registry's entry was written again at ledger ${writes.registryKey}, after the first redistribution (ledger ${writes.firstReshare})`));
      else out.push(ok(`guardians replaced, same key: ${gens.length - 1} redistribution(s) kept K = ${short(gk.key)}, and the registry was not written again (its entry was last written at ledger ${writes.registryKey}, before the first redistribution, ledger ${writes.firstReshare})`));
      return out;
    }
    if (completed.length === 0) {
      out.push(hexOf(K) === gk.key ? ok(`guardians replaced, same key: ${gens.length - 1} redistribution(s) kept K = ${short(gk.key)}`) : fail(`the key changed across the generations of shares`));
      out.push(unchecked("that the registry was not written again after the redistributions is NOT checked: no reshare_completed event in this snapshot to date them"));
      return out;
    }
    const firstReshare = Math.min(...completed);
    const keyWrittenAfter = s2.events.some((e) => e.name === "key_set" && e.ledger >= firstReshare);
    out.push(
      hexOf(K) === gk.key && !keyWrittenAfter ? ok(`guardians replaced, same key: ${gens.length - 1} redistribution(s) kept K = ${short(gk.key)}, and the registry was not written again`) : fail(`the key changed across the generations of shares`)
    );
    return out;
  }
  function revealedScalar(share) {
    if (share === null || share === void 0) return null;
    return bytesToBigInt(typeof share === "string" ? unhex(share) : share);
  }
  function loneKeyHolders(d2) {
    const qual = [1, 2, 3].filter((j) => !(d2.disqualified ?? []).includes(j));
    return [1, 2, 3].filter((m) => qual.filter((j) => j !== m).every((j) => d2.complaints.some((c) => c.against === j && c.by !== m && c.outcome === "ShareRevealed")));
  }
  function revealedShareChecks(d2, verification) {
    const revealed = d2.complaints.filter((c) => c.outcome === "ShareRevealed");
    if (revealed.length === 0) return [];
    const out = [];
    const value = /* @__PURE__ */ new Map();
    for (const c of revealed) {
      const x = d2.dealings.find((y) => y.dealer === c.against);
      const s2 = revealedScalar(c.share);
      const pub = x ? { dealer: x.dealer, commitments: [pointFromBytes(unhex(x.a0)), pointFromBytes(unhex(x.a1))], pok: proofFromBytes(unhex(x.pok)) } : null;
      if (s2 === null || !pub || !verifyShare(pub, c.by, s2)) out.push(fail(`complaint of guardian ${c.by} against dealer ${c.against}: decided ShareRevealed, but the revealed share does not match the dealer's commitments`));
      else value.set(`${c.by}/${c.against}`, s2);
    }
    const qual = [1, 2, 3].filter((j) => !(d2.disqualified ?? []).includes(j));
    for (const g of d2.disqualified ?? []) {
      const parts = qual.map((j) => value.get(`${g}/${j}`));
      if (parts.some((p) => p === void 0)) continue;
      const kg = parts.reduce((acc, p) => modN(acc + p), 0n);
      const same = toHex(pointToBytes(mul(kg, H))) === verification[g - 1];
      out.push(
        fail(
          `the share k_${g} of disqualified guardian ${g} is public: every dealer in the key revealed f_j(${g}) on chain, and k_${g}·H ${same ? "equals" : "does NOT equal"} K_${g}; any one other guardian adds its own share and computes k`
        )
      );
    }
    const lone = loneKeyHolders(d2);
    const list5 = revealed.map((c) => `${c.by} against ${c.against}`).join(", ");
    out.push(
      lone.length > 0 ? fail(`the key of epoch ${d2.epoch} is not 2-of-3: guardian(s) [${lone.join(",")}] can compute k alone from their own share and the shares revealed on chain (complaints ${list5})`) : ok(`no guardian can compute k alone from the shares revealed on chain in answer to complaints (${list5})`)
    );
    return out;
  }
  function supersededText(pin, pins) {
    const lacks = [];
    let cur = pin;
    const seen = /* @__PURE__ */ new Set();
    while (cur.supersededBy && !seen.has(cur.supersededBy)) {
      seen.add(cur.supersededBy);
      lacks.push(cur.lacks ?? `the security fixes of ${cur.supersededBy}`);
      const next = pins.find((p) => p.name === cur.supersededBy);
      if (!next) {
        cur = { name: cur.supersededBy };
        break;
      }
      cur = next;
    }
    return `superseded (by ${cur.name}): it lacks ${lacks.join("; and ")}`;
  }
  function codeLine(w, pins, file) {
    const pin = pins.find((p) => p.sha256 === w);
    if (!pin) return fail(`the instance runs wasm ${short(w)}${file}, which is not a pinned build of deployments/warrant-wasm.json: its code is not this repository's`);
    const which = pin.name ? ` (${pin.name}${pin.commit ? `, built from commit ${pin.commit.slice(0, 7)} of this repository` : ""})` : " (built from a commit of this repository)";
    if (pin.role === "gate" || pin.role === "bench")
      return fail(`the instance runs wasm ${short(w)}${file}, the pinned build ${pin.name ?? short(w)}, which is ${pin.role === "gate" ? "the gate skeleton" : "a cost bench"} and not a build for a Countersign instance: it does not hold the protocol's checks`);
    if (pin.supersededBy)
      return warn(`the instance runs wasm ${short(w)}${file}, the pinned build ${pin.name ?? short(w)}, ${supersededText(pin, pins)}`);
    if (file) return warn(`the instance runs wasm ${short(w)}${file}, a pinned build of deployments/warrant-wasm.json${which}: no ledger entry was read, so the code it runs now is not checked`);
    return ok(`the instance runs wasm ${short(w)}, a pinned build of deployments/warrant-wasm.json${which}`);
  }
  function tokenVerdict(s2, pins) {
    if (!s2.token) return null;
    const t = short(s2.token);
    if (s2.tokenWiringError !== void 0) return { verdict: "unchecked", text: `the token ${t} could not be read on the network (${s2.tokenWiringError}), so that it is the instance's confidential token is NOT checked` };
    if (!s2.tokenWiring) return { verdict: "unchecked", text: `this snapshot has no reading of the token ${t} (taken before Dec 20, 2026, or by a reader that does not read it), so that it is the instance's confidential token is NOT checked` };
    if (!pins || pins.tokenWasm.length === 0 || pins.verifierWasm.length === 0 || Object.keys(pins.verificationKeys).length === 0 || pins.verifiers.length === 0)
      return { verdict: "unchecked", text: `the token ${t} was compared with no pin (wasm/SHA256SUMS, the SDK's verification keys and deployments/confidential-token.json are not here: run from a checkout of the repository)` };
    const problem = tokenProblem(s2.tokenWiring, s2.registry, pins);
    if (problem) return { verdict: "fail", text: tokenProblemText(problem, s2.token, s2.registry).en };
    const at2 = s2.tokenWiringLedger !== void 0 ? ` (read at ledger ${s2.tokenWiringLedger}; none of it can change)` : "";
    return {
      verdict: "ok",
      text: `token ${t}: the pinned code of OpenZeppelin's confidential token, wired to this contract's registry ${short(s2.registry)} and to a pinned verifier (deployments/confidential-token.json) with the SDK's verification keys, no admin and no account in any role${at2}`
    };
  }
  var lineOf = (v, tx2) => ({ verdict: v.verdict, text: v.text, ...tx2 ? { tx: tx2 } : {} });
  function setupChecks(s2, pinned, token) {
    const out = [];
    const addrs = new Set(s2.guardians.map((g) => g.address));
    out.push(
      s2.guardians.length === 3 && addrs.size === 3 ? ok(`3 distinct guardians: ${s2.guardians.map((g) => `${g.index} ${short(g.address)}${g.label ? ` (${g.label})` : ""}`).join(", ")}`) : fail(`expected 3 distinct guardians, found ${s2.guardians.length}`)
    );
    for (const g of s2.guardians.filter((x) => x.suspended)) out.push(warn(`guardian ${g.index} is suspended (violation in warrant ${g.suspendedIn ?? "?"})`));
    const listsSet = (list5, set) => !!list5 && list5.length === set.length && set.every((g, k) => list5.some((n2) => n2.index === k + 1 && n2.address === g.address && n2.x25519 === g.x25519));
    const chainSet = [...s2.guardians].sort((a, b) => a.index - b.index);
    const previous = s2.named?.previousGuardians;
    const live = s2.reshares?.find((r) => r.phase === "Voting" || r.phase === "Dealing");
    const latest = s2.reshares?.reduce((a, r) => !a || r.id > a.id ? r : a, void 0);
    let compared = s2.named?.guardians ?? [];
    if (previous && !listsSet(compared, chainSet)) {
      if (live && listsSet(compared, live.newGuardians)) {
        if (listsSet(previous, chainSet)) {
          out.push(info(`the instance file names the new guardians of redistribution ${live.id} (${live.phase}), and the chain's current guardians in previousGuardians: both match; until it completes, the labels shown are those of previousGuardians`));
          compared = [];
        } else compared = previous;
      } else if (!live && latest?.phase === "Cancelled" && listsSet(compared, latest.newGuardians) && listsSet(previous, chainSet)) {
        out.push(warn(`the instance file still names the new guardians of redistribution ${latest.id}, which was cancelled; its previousGuardians are the chain's current guardians: the operator runs npm run operator -- update-guardians and publishes the file`));
        compared = [];
      }
    }
    const unmatched = previous && listsSet(previous, chainSet) ? "; its previousGuardians are the chain's guardians, but no redistribution to the guardians it names is in progress" : "";
    for (const n2 of compared) {
      const g = s2.guardians.find((x) => x.index === n2.index);
      const pending2 = s2.reshares?.find((r) => (r.phase === "Voting" || r.phase === "Dealing") && r.newGuardians[n2.index - 1]?.address === n2.address);
      const pendingKey = pending2?.newGuardians[n2.index - 1]?.x25519;
      if (!g) out.push(fail(`the instance file names guardian ${n2.index} as ${short(n2.address)}, but the chain has no guardian ${n2.index}`));
      else if (g.address !== n2.address && pending2 && pendingKey !== n2.x25519)
        out.push(fail(`the instance file names guardian ${n2.index} as ${short(n2.address)}, the new guardian of redistribution ${pending2.id}, with X25519 key ${short(n2.x25519)}, but the redistribution has ${short(pendingKey ?? "")} (no label is shown for it)`));
      else if (g.address !== n2.address && pending2)
        out.push(
          warn(`the instance file names guardian ${n2.index} as ${short(n2.address)}, the new guardian of redistribution ${pending2.id} (${pending2.phase}); until it completes, the chain's guardian ${n2.index} is ${short(g.address)}, shown with no label`)
        );
      else if (g.address !== n2.address) out.push(fail(`the instance file names guardian ${n2.index} as ${short(n2.address)}, but the chain's guardian ${n2.index} is ${short(g.address)}: the file does not describe this instance${unmatched} (no label is shown for it)`));
      else if (g.x25519 !== n2.x25519) out.push(fail(`the instance file names guardian ${n2.index} with X25519 key ${short(n2.x25519)}, but the chain has ${short(g.x25519)} for ${short(g.address)} (no label is shown for it)`));
    }
    const tv = tokenVerdict(s2, token);
    if (tv) out.push(lineOf(tv));
    if (s2.named?.registry !== void 0 && (s2.named.registry !== s2.registry || s2.named.auditorId !== s2.auditorId)) {
      out.push(
        fail(
          `the instance file names registry ${short(s2.named.registry)} and auditor id ${s2.named.auditorId}, but the contract's config() is registry ${short(s2.registry)}, auditor id ${s2.auditorId}: the file does not describe this instance (the registry key below is read where the contract points)`
        )
      );
    }
    if (s2.executable !== void 0) {
      out.push(fail(`the instance's executable ${NOT_PLAIN_WASM}: it is ${s2.executable}`));
    } else if (pinned && pinned.length === 0) {
      out.push(unchecked("the code the instance runs was not compared with any pinned build: no deployments/warrant-wasm.json here (run npm run verify from a checkout of the repository)"));
    } else if (pinned) {
      const w = s2.wasmSha256;
      const file = s2.wasmFrom === "instance-file" ? " (from the instance file, not read from the ledger)" : "";
      const pins = pinned.map((p) => typeof p === "string" ? { sha256: p } : p);
      out.push(w === void 0 ? fail("the wasm the instance runs could not be read") : codeLine(w, pins, file));
    }
    const gk = s2.groupKey;
    if (!gk) {
      const cur = s2.dkg.find((d2) => d2.epoch === s2.epoch);
      out.push(fail(`no group key yet: DKG epoch ${s2.epoch} is ${cur?.phase ?? "unknown"} (round 1 [${cur?.posted.join(",") ?? ""}], round 2 [${cur?.shared.join(",") ?? ""}], confirmed [${cur?.confirmed.join(",") ?? ""}])`));
      return out;
    }
    const epoch = s2.dkg.find((d2) => d2.epoch === gk.epoch);
    out.push(epoch?.phase === "Confirmed" ? ok(`DKG epoch ${gk.epoch} confirmed by guardians [${epoch.confirmed.join(",")}]`) : fail(`DKG epoch ${gk.epoch} is not confirmed`));
    for (const d2 of s2.dkg.filter((x) => x.phase === "Failed")) {
      const qualified = [1, 2, 3].filter((j) => !(d2.disqualified ?? []).includes(j)).length;
      const lone = qualified >= 2 ? loneKeyHolders(d2) : [];
      const why = lone.length > 0 ? `: the shares revealed on chain would have let guardian(s) [${lone.join(",")}] compute k alone` : "";
      out.push(info(`DKG epoch ${d2.epoch} failed (complaints ${d2.complaints.map((c) => `${c.by} against ${c.against}`).join(", ")})${why} and was restarted`));
    }
    const dealings = publicDealings(s2, gk.epoch);
    if (!dealings) {
      out.push(fail(`the dealings of epoch ${gk.epoch} (every dealer not disqualified) are not all readable`));
      return out;
    }
    const params = { n: 3, t: 2, ctx: dkgCtx(instanceBytes(s2), gk.epoch) };
    for (const d2 of dealings) {
      const tx2 = s2.events.find((e) => e.name === "dkg_round1" && e.topics[0] === gk.epoch && e.topics[1] === d2.dealer)?.txHash;
      out.push(
        verifyDealing(d2, params) ? ok(`dealer ${d2.dealer}: proof of knowledge of a_${d2.dealer}0 verifies here (the contract also checked it in post_dkg)`, tx2) : fail(`dealer ${d2.dealer}: proof of knowledge does NOT verify`, tx2)
      );
    }
    for (const j of epoch?.disqualified ?? []) out.push(info(`dealer ${j} left the key of epoch ${gk.epoch} (a complaint decided against it, or silent past the DKG deadline): K and every K_i are sums over the other dealers`));
    const K = groupKey(dealings);
    const Khex = HexBuffer.from(pointToBytes(K)).toString("hex");
    const sum = dealings.map((d2) => `A_${d2.dealer}0`).join(" + ");
    out.push(Khex === gk.key ? ok(`group key K = ${sum} = ${short(gk.key)}, equal to the contract's group_key()`) : fail(`sum of A_j0 ${short(Khex)} differs from the contract's group key ${short(gk.key)}`));
    const first = (s2.generations?.length ?? 0) > 1 ? s2.generations[0].verification : gk.verification;
    for (let i = 1; i <= 3; i += 1) {
      const Ki = HexBuffer.from(pointToBytes(verificationKey(i, dealings))).toString("hex");
      out.push(Ki === first[i - 1] ? ok(`K_${i} recomputed from the commitments equals the contract's`) : fail(`K_${i} differs from the contract's`));
    }
    if (epoch) out.push(...revealedShareChecks(epoch, first));
    out.push(...generationChecks(s2, gk.epoch, K));
    const keyTx = s2.events.filter((e) => e.name === "key_set").pop()?.txHash;
    const from = s2.registryFrom === "config" ? "; registry and auditor id read from the contract's config()" : " (registry and auditor id as this snapshot recorded them, before verify compared them with the contract's config())";
    if (s2.registryKey === null) out.push(fail(`registry ${short(s2.registry)} has no key for auditor id ${s2.auditorId}`));
    else if (s2.registryKey === gk.key) out.push(ok(`registry get_key(${s2.auditorId}) == K: every new transfer under auditor id ${s2.auditorId} is encrypted to the quorum${from}`, keyTx));
    else out.push(fail(`registry get_key(${s2.auditorId}) = ${short(s2.registryKey)} is NOT the group key: the registry's manager rotated it after the DKG (drift)`, keyTx));
    for (const p of s2.refused?.read?.parts ?? []) if (!s2.warrants.some((w) => w.id === p.warrant)) out.push(doubtOf(s2, p) !== null ? { verdict: "unchecked", text: `refused parts, one NOT checked: ${doubtOf(s2, p)}`, tx: p.tx } : warn(`REFUSED PART: guardian's account ${p.account} called deliver_item for ${p.warrant === null ? "no warrant (the call is malformed)" : `warrant ${p.warrant}, which does not exist`}; the contract kept nothing, and what it sent is public in the failed transaction`, p.tx));
    out.push(info("Nobody ever held the whole key: not provable from outside. The protocol never needs the key, but public data cannot show it was never assembled."));
    return out;
  }
  function computeState(w, profile, now, partial = []) {
    if (w.decision === "Rejected") return "Rejected";
    if (w.decision === "Pending") return now > w.expiresAt ? "Expired" : "Open";
    const unpublished = w.delivered.filter((g) => !w.published.includes(g));
    if (w.revealedAt !== null) return w.delivered.length + partial.length > 0 && unpublished.length === 0 ? "Published" : "Revealed";
    if (profile.publicTrail && now > w.noticeAt + profile.grace) return "Late";
    return w.delivered.length >= 2 ? "Delivered" : "Approved";
  }
  function classifyItem(scope, it) {
    const s2 = scope.find((x) => eventKey(x.event) === eventKey(it.event));
    if (!s2) return "OutOfScope";
    return s2.rE === it.rE ? "in-scope" : "WrongPoint";
  }
  function eventTx(s2, name, id, extra) {
    return s2.events.find((e) => e.name === name && e.topics[0] === id && (!extra || extra(e.data ?? {})))?.txHash;
  }
  function transferOf(s2, e) {
    return s2.transfers.find((t) => eventKey(t.event) === eventKey(e));
  }
  function pointOwner(s2, rE) {
    return s2.transfers.find((t) => t.transfer.rE === rE);
  }
  function orderTextLine(what, commitment, o, noticeAt, now, a) {
    if (o.text !== void 0) {
      let matches = false;
      try {
        matches = o.salt !== void 0 ? publishedOrderMatches(unhex(commitment), o.text, unhex(o.salt)) : toHex(sha256(new TextEncoder().encode(o.text))) === commitment;
      } catch {
        matches = false;
      }
      if (!matches) return fail(`${what}: the published text does NOT match the commitment on chain ${short(commitment)}`);
      if (now < noticeAt) return warn(`${what} is public before the notice date ${isoTime(noticeAt)}: the text tips off the target (it opens the commitment ${short(commitment)})`);
      if (o.salt === void 0) return info(`${what}: kept in the clear by an older run (before order texts were sealed); it matches its plain SHA-256 ${short(commitment)} on chain`);
      return ok(`${what}: the text published at the notice date, with its salt, opens the commitment made when the warrant was opened (${short(commitment)})`);
    }
    const sealed = (o.sealedFor?.length ?? 0) > 0;
    if (!a.approved && a.unapproved !== null && sealed) {
      return ok(`${what}: stays sealed, as it should: warrant ${a.warrant} was ${a.unapproved}; only its salted commitment ${short(commitment)} is public, and the authority keeps its own sealed copy to show it to whoever must check it`);
    }
    if (now < noticeAt) {
      return sealed ? info(`${what}: sealed until the notice date ${isoTime(noticeAt)}; only its salted commitment ${short(commitment)} is public, with one sealed copy for each of guardians ${o.sealedFor.join(", ")}`) : info(`${what}: not public before the notice date ${isoTime(noticeAt)}; only its commitment ${short(commitment)} is on chain`);
    }
    if (!a.approved || !sealed && !a.sealedFormat) return null;
    const why = what === "legal basis" ? `warrant ${a.warrant} was approved and its notice date passed` : "the extension was applied and the notice date passed";
    return sealed ? warn(`${what}: ${why}, but the authority has not published the text (npm run authority -- publish ${a.warrant} --record); only its commitment ${short(commitment)} is public`) : warn(`${what}: ${why}, but the instance file has neither a sealed copy nor the published text (only its commitment ${short(commitment)} is public); the authority files and publishes it with npm run authority -- publish ${a.warrant} --record`);
  }
  function checkedInput(s2, wj) {
    const { warrant: w, id } = wj;
    const auth = s2.authorities.find((a) => a.address === w.authority);
    return {
      wj,
      keyOf: (g) => {
        const Ki = verificationKeyOf(s2, w.epoch, g, w.generation ?? 1);
        return Ki ? pointToBytes(Ki) : null;
      },
      authorityKey: auth ? unhex(auth.key) : null,
      instance: instanceBytes(s2),
      tx: (name, match) => eventTx(s2, name, id, match)
    };
  }
  var refusedPartsOf = (s2, wj) => s2.refused?.read?.parts.length ? refusedOf(s2, checkedInput(s2, wj)) : [];
  function warrantChecks(s2, id, token) {
    const wj = s2.warrants.find((x) => x.id === id);
    if (!wj) return [fail(`warrant ${id} does not exist in ${short(s2.contract)} (there are ${s2.warrants.length})`)];
    const w = wj.warrant;
    const out = [];
    const auth = s2.authorities.find((a) => a.address === w.authority);
    out.push(info(`warrant ${id}: authority ${auth?.label ?? short(w.authority)}, legal basis commitment ${short(w.legalBasisHash)}, opened ${isoTime(w.openedAt)}, expires ${isoTime(w.expiresAt)}, notice ${isoTime(w.noticeAt)}`, eventTx(s2, "warrant_opened", id)));
    out.push(auth ? ok(`authority registered with a proof of possession of its key ${short(auth.key)} (checked on chain at registration), state ${auth.state}`) : fail("the warrant's authority is not registered"));
    const approval = {
      approved: w.decision === "Approved",
      unapproved: w.decision === "Rejected" ? "rejected" : w.decision === "Pending" && s2.ledgerTime > w.expiresAt ? "never approved (it expired)" : null,
      warrant: id,
      sealedFormat: s2.sealedOrders === true
    };
    const legal = orderTextLine("legal basis", w.legalBasisHash, { ...wj.legalText !== void 0 ? { text: wj.legalText } : {}, ...wj.legalSalt ? { salt: wj.legalSalt } : {}, ...wj.legalSealedFor ? { sealedFor: wj.legalSealedFor } : {} }, w.noticeAt, s2.ledgerTime, approval);
    if (legal) out.push(legal);
    const partial = partialOf(wj);
    const st = computeState(w, s2.profile, s2.ledgerTime, partial);
    const near = [-15, 15].some((d2) => computeState(w, s2.profile, s2.ledgerTime + d2, partial) === wj.status.state);
    out.push(st === wj.status.state ? ok(`state ${st}, recomputed from the record and the ledger clock`) : near ? info(`state ${wj.status.state} (a ledger boundary: recomputed ${st} at the snapshot time)`) : fail(`contract says ${wj.status.state}, recomputed ${st}`));
    const votesOk = w.approvals.every((g) => !w.rejections.includes(g));
    const counted2 = (votes) => votes.filter((g) => !s2.guardians.find((x) => x.index === g)?.suspended).length;
    const decided = w.decision === "Approved" ? w.approvals.length >= 2 : w.decision === "Rejected" ? w.rejections.length >= 2 : counted2(w.approvals) < 2 && counted2(w.rejections) < 2;
    out.push(
      votesOk && decided ? ok(`votes: approvals [${w.approvals.join(",")}], rejections [${w.rejections.join(",")}], decision ${w.decision} (2 of 3 needed)`, eventTx(s2, "warrant_approved", id) ?? eventTx(s2, "warrant_rejected", id)) : fail(`votes inconsistent with the decision ${w.decision}: approvals [${w.approvals.join(",")}], rejections [${w.rejections.join(",")}]`)
    );
    for (const d2 of wj.deliveries) {
      const okD = w.approvals.includes(d2.guardian) && d2.deliveredAt <= w.expiresAt;
      const tx2 = eventTx(s2, "delivery_committed", id, (x) => Number(x.guardian) === d2.guardian);
      out.push(okD ? ok(`guardian ${d2.guardian} delivered (it approved; before expiry): commitment ${short(d2.bundleHash)}, envelope ${unhex(d2.envelope).length} bytes`, tx2) : fail(`guardian ${d2.guardian} delivered without approving or after expiry`, tx2));
    }
    if (wj.checked) out.push(...partLines(checkedInput(s2, wj)));
    else if (w.delivered.length !== wj.deliveries.length) out.push(fail(`delivered [${w.delivered.join(",")}] but ${wj.deliveries.length} delivery records readable`));
    if (s2.refused || wj.checked) out.push(...refusedLines(s2, checkedInput(s2, wj)));
    for (const e of wj.extensions) {
      const inLimit = e.newNoticeAt <= w.originalNoticeAt + s2.profile.maxExtension && (w.sunsetAt === null || e.newNoticeAt <= w.sunsetAt);
      out.push(inLimit ? ok(`notice extended from ${isoTime(e.previousNoticeAt)} to ${isoTime(e.newNoticeAt)} under order ${short(e.orderHash)}, approved by [${e.approvers.join(",")}], within the profile`) : fail(`extension to ${isoTime(e.newNoticeAt)} is beyond the profile's limit`));
      const order = orderTextLine(`extension order ${short(e.orderHash)}`, e.orderHash, { ...e.orderText !== void 0 ? { text: e.orderText } : {}, ...e.orderSalt ? { salt: e.orderSalt } : {}, ...e.orderSealedFor ? { sealedFor: e.orderSealedFor } : {} }, w.noticeAt, s2.ledgerTime, approval);
      if (order) out.push(order);
    }
    if (w.decision !== "Approved") {
      if (wj.checked && wj.scope) out.push(...pointLines(checkedInput(s2, wj)).lines);
      return out;
    }
    if (!s2.profile.publicTrail) {
      out.push(info("profile without public trail: nothing is revealed on chain"));
      return out;
    }
    if (!wj.scope) {
      if (s2.ledgerTime < w.noticeAt) out.push(info(`scope and bundles sealed until the notice date ${isoTime(w.noticeAt)}`));
      else if (st === "Late") {
        const unpublished = w.delivered.filter((g) => !w.published.includes(g));
        out.push(warn(`LATE: notice was ${isoTime(w.noticeAt)} (grace ${s2.profile.grace} s); scope not revealed${unpublished.length > 0 ? `; unpublished deliveries of guardians ${unpublished.join(" and ")}` : ""}${partial.length > 0 ? `; guardians ${partial.join(" and ")} posted only some of their parts` : ""}`));
      } else out.push(info(`notice date passed at ${isoTime(w.noticeAt)}; within the grace period`));
      if (w.lateFlaggedAt !== null) out.push(info(`LATE recorded on chain at ${isoTime(w.lateFlaggedAt)}`, eventTx(s2, "warrant_late", id)));
      return out;
    }
    const scope = wj.scope;
    const sh = HexBuffer.from(scopeHash(scope.items.map(scopeItemOf), unhex(scope.salt))).toString("hex");
    out.push(sh === w.scopeHash ? ok(`revealed scope (${scope.items.length} event(s)) hashes to the scope_hash committed when the warrant was opened`, eventTx(s2, "scope_revealed", id)) : fail("revealed scope does NOT match scope_hash"));
    out.push(scope.revealedAt >= w.noticeAt ? ok(`revealed at ${isoTime(scope.revealedAt)}, not before the notice date`) : fail("revealed before the notice date"));
    if (w.lateFlaggedAt !== null) out.push(info(`it had been flagged LATE on chain at ${isoTime(w.lateFlaggedAt)}`, eventTx(s2, "warrant_late", id)));
    for (const it of scope.items) {
      const t = transferOf(s2, it.event);
      if (!t)
        out.push(
          unchecked(`${eventName(s2, it.event)}: transfer not in this snapshot (older than the RPC window? npm run verify -- --archive <file> reads it from the token's event archive), R_e not checkable here: the scope's point was NOT compared with the transfer it names`)
        );
      else if (t.transfer.rE !== it.rE) out.push(fail(`${eventName(s2, it.event)}: the scope's R_e is NOT the transfer's on chain (a false scope)`));
      else if (!s2.token)
        out.push(
          unchecked(`${eventName(s2, it.event)}: the scope's R_e is the R_e of that transaction's event, but no token was named (--contract without --token), so that it is a transfer of the instance's confidential token is NOT checked: run with --token C... or --instance <file>`)
        );
      else {
        const tv = tokenVerdict(s2, token);
        out.push(tv.verdict === "ok" ? ok(`${eventName(s2, it.event)}: the scope's R_e is the transfer's R_e on chain`) : lineOf({ verdict: tv.verdict, text: `${eventName(s2, it.event)}: the scope's R_e is the R_e of that event, but ${tv.text}` }));
      }
    }
    const A = auth ? pointFromBytes(unhex(auth.key)) : null;
    const recomputed = [];
    const proofs = /* @__PURE__ */ new Map();
    const badOnChain = new Set(wj.violations.filter((v) => v.kind === "BadProof").map((v) => `${v.guardian}/${v.slot}`));
    const inst = instanceBytes(s2);
    let unread = 0;
    let incomplete = 0;
    if (wj.checked) {
      const points = pointLines(checkedInput(s2, wj));
      out.push(...points.lines);
      recomputed.push(...points.violations);
    }
    for (const d2 of wj.deliveries) {
      const pub = wj.published.find((p) => p.guardian === d2.guardian);
      if (!pub && w.published.includes(d2.guardian)) {
        unread += 1;
        out.push(fail(`guardian ${d2.guardian}: its bundle is published on chain, but its items could not be read (published(${id}, ${d2.guardian}) returned none): its points and delivery proofs were NOT checked`));
        continue;
      }
      if (!pub) {
        out.push(st === "Revealed" ? warn(`guardian ${d2.guardian}: bundle not published yet`) : info(`guardian ${d2.guardian}: bundle not published`));
        continue;
      }
      const bh = HexBuffer.from(bundleHash(id, d2.guardian, pub.items.map(deliveryItemOf))).toString("hex");
      out.push(bh === d2.bundleHash ? ok(`guardian ${d2.guardian}: published bundle (${pub.items.length} item(s)) matches the commitment made at delivery`, eventTx(s2, "delivery_published", id, (x) => Number(x.guardian) === d2.guardian)) : fail(`guardian ${d2.guardian}: published bundle does NOT match its commitment`));
      const missing = scope.items.filter((x) => !pub.items.some((it) => eventKey(it.event) === eventKey(x.event) && classifyItem(scope.items, it) === "in-scope"));
      if (missing.length > 0) {
        incomplete += 1;
        out.push(warn(`guardian ${d2.guardian}: its published delivery lacks ${missing.length} of the ${scope.items.length} transfers of the scope (${missing.map((x) => eventName(s2, x.event)).join(", ")}); the contract records no violation for a missing one`));
      }
      const Ki = verificationKeyOf(s2, w.epoch, d2.guardian, w.generation ?? 1);
      pub.items.forEach((it, slot) => {
        const cls = classifyItem(scope.items, it);
        if (cls !== "in-scope") recomputed.push({ guardian: d2.guardian, kind: cls, event: eventKey(it.event), slot });
        const item = deliveryItemOf(it);
        const del = tryDelivery(d2.guardian, item);
        const rE = tryPoint(item.rE);
        const proofOk = Ki !== null && A !== null && del !== null && rE !== null && verifyDelivery(del, Ki, rE, A, deliveryCtx(inst, id, item.event, item.rE));
        proofs.set(`${d2.guardian}/${slot}`, proofOk);
        const label = eventName(s2, it.event);
        if (cls === "in-scope") {
          const recorded = badOnChain.has(`${d2.guardian}/${slot}`);
          out.push(proofOk ? ok(`guardian ${d2.guardian}, slot ${slot}: ${label}, in scope, correct point, delivery proof verifies against K_${d2.guardian}, R_e and the authority's key`) : warn(`VIOLATION guardian ${d2.guardian}, slot ${slot}: ${label}: delivery proof does NOT verify (BadProof${recorded ? ", recorded by the contract" : ": the authority's opening fails for it; a contract with challenge_item records it when anyone asks"})`));
        } else if (cls === "WrongPoint") {
          const owner = pointOwner(s2, it.rE);
          out.push(warn(`VIOLATION guardian ${d2.guardian}, slot ${slot}: labelled ${label} but carries ${owner ? `the R_e of ${owner.label ?? eventName(s2, owner.event)}` : "another event's R_e"}: WrongPoint${proofOk ? " (its proof verifies for the point it carries: a real share of another event, smuggled out)" : ""}`));
        } else {
          out.push(warn(`VIOLATION guardian ${d2.guardian}, slot ${slot}: ${label} is not in the scope: OutOfScope${proofOk ? " (a real share of an event outside the warrant)" : ""}`));
        }
      });
    }
    const all = wj.violations.map((v) => ({ guardian: v.guardian, kind: v.kind, event: eventKey(v.event), slot: v.slot }));
    const onChain2 = all.filter((v) => v.kind !== "BadProof");
    const key = (v) => `${v.guardian}/${v.kind}/${v.event}/${v.slot}`;
    const falseBad = all.filter((v) => v.kind === "BadProof" && proofs.get(`${v.guardian}/${v.slot}`) !== false);
    const same = recomputed.length === onChain2.length && recomputed.map(key).sort().join() === onChain2.map(key).sort().join() && falseBad.length === 0;
    const summary = all.length === 0 ? "none" : all.map((v) => `${v.kind} by guardian ${v.guardian}`).join(", ");
    if (same) out.push(ok(`violations recomputed here equal the contract's: ${summary}`, eventTx(s2, "scope_violation", id)));
    else if (falseBad.length > 0) out.push(fail(`the contract records BadProof for ${falseBad.map((v) => `guardian ${v.guardian}, slot ${v.slot}`).join("; ")}, but that proof verifies here (or the item is not published)`));
    else out.push(fail(`violations differ: recomputed ${recomputed.map(key).join(" ")}, contract ${onChain2.map(key).join(" ")}`));
    const gen = w.generation ?? 1;
    const many = (s2.generations?.length ?? 0) > 1;
    for (const g of new Set(all.map((v) => v.guardian))) {
      const addr2 = s2.generations?.find((x) => x.generation === gen)?.guardians.find((x) => x.index === g)?.address ?? s2.guardians.find((x) => x.index === g)?.address;
      const who = many ? `guardian ${g} of generation ${gen} (${addr2 ? short(addr2) : "?"})` : `guardian ${g}`;
      const now = s2.guardians.find((x) => x.address === addr2);
      const ev = s2.events.find((e) => e.name === "guardian_suspended" && e.data?.address === addr2);
      if (now?.suspended) out.push(ok(`${who} is suspended on chain (suspended in warrant ${now.suspendedIn})`));
      else if (!now && ev) out.push(ok(`${who} left the guardians, and its address is suspended on chain (warrant ${String(ev.data.warrant)})`, ev.txHash));
      else if (!now && s2.gaps.length > 0) out.push(warn(`${who} left the guardians; its suspension, kept by address, shows only in the guardian_suspended event, which is not among the events read (${s2.gaps.join("; ")})`));
      else out.push(fail(`${who} has a violation but its address is not suspended`));
    }
    if (st === "Published" && unread === 0 && incomplete === 0) out.push(ok(wj.checked ? `trail published: scope revealed; every part was checked by the contract when it was posted, and the blinded points can be recomputed by anyone` : `trail published: scope revealed and every delivered bundle published, read and checked`));
    return out;
  }

  // site/src/shim/stellar-sdk.ts
  var unavailable3 = (what) => () => {
    throw new Error(`${what} is not part of the transparency page`);
  };
  var Address = new Proxy(unavailable3("Address"), { get: () => unavailable3("Address") });
  var nativeToScVal = unavailable3("nativeToScVal");
  var scValToNative = unavailable3("scValToNative");
  var ScVal = new Proxy({ scvSymbol: sym }, { get: (t, k) => k === "scvSymbol" ? t.scvSymbol : unavailable3(`xdr.ScVal.${String(k)}`) });
  var xdr = new Proxy({}, { get: (_t, k) => k === "ScVal" ? ScVal : new Proxy(unavailable3("xdr"), { get: () => unavailable3("xdr") }) });

  // packages/chain/src/scval.ts
  var QUICKNET = {
    chainHash: new Uint8Array(HexBuffer.from("52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971", "hex")),
    genesis: 1692803367,
    period: 3
  };
  var bytes = (v) => {
    if (v instanceof Uint8Array) return new Uint8Array(v);
    throw new Error(`expected bytes, got ${typeof v}`);
  };
  var num = (v) => {
    if (typeof v === "number") return v;
    if (typeof v === "bigint") return Number(v);
    throw new Error(`expected a number, got ${typeof v}`);
  };
  var opt = (v, f) => v === null || v === void 0 ? null : f(v);
  var nums = (v) => v.map(num);
  var enumName = (v) => {
    if (Array.isArray(v) && typeof v[0] === "string") return v[0];
    if (typeof v === "string") return v;
    throw new Error(`expected an enum, got ${JSON.stringify(v)}`);
  };
  var obj = (v) => {
    if (v === null || typeof v !== "object") throw new Error("expected a struct");
    return v;
  };
  var toEventRef = (v) => {
    const o = obj(v);
    return { txHash: bytes(o.tx_hash), eventIndex: num(o.event_index) };
  };
  var toScopeItem = (v) => {
    const o = obj(v);
    return { event: toEventRef(o.event), rE: bytes(o.r_e) };
  };
  var toDeliveryItem = (v) => {
    const o = obj(v);
    return { event: toEventRef(o.event), rE: bytes(o.r_e), u: bytes(o.u), v: bytes(o.v), proof: bytes(o.proof) };
  };
  var generationOf = (o) => o.generation === void 0 ? 1 : num(o.generation);
  function toGuardians(v) {
    return v.map((g, i) => {
      const o = obj(g);
      return { index: i + 1, address: String(o.address), x25519: bytes(o.x25519), suspended: Boolean(o.suspended), suspendedIn: opt(o.suspended_in, num) };
    });
  }
  function toConfig(v) {
    const o = obj(v);
    const p = obj(o.profile);
    const t = obj(o.ttl);
    return {
      registry: String(o.registry),
      auditorId: num(o.auditor_id),
      profile: {
        name: String(p.name),
        minNotice: num(p.min_notice),
        maxNotice: num(p.max_notice),
        maxExtension: num(p.max_extension),
        grace: num(p.grace),
        sunset: "Forbidden",
        publicTrail: Boolean(p.public_trail)
      },
      mode: enumName(o.mode),
      ttl: { trail: num(t.trail), working: num(t.working) }
    };
  }
  function toDkgStatus(v) {
    const o = obj(v);
    return {
      epoch: num(o.epoch),
      phase: enumName(o.phase),
      posted: nums(o.posted),
      shared: nums(o.shared),
      confirmed: nums(o.confirmed),
      complaints: o.complaints.map(toComplaint),
      disqualified: nums(o.disqualified),
      updatedAt: num(o.updated_at)
    };
  }
  function toComplaint(v) {
    const o = obj(v);
    return { by: num(o.by), against: num(o.against), filedAt: num(o.filed_at), outcome: enumName(o.outcome), share: opt(o.share, bytes) };
  }
  function toDealing(v) {
    const o = obj(v);
    return {
      a0: bytes(o.a0),
      a1: bytes(o.a1),
      pok: bytes(o.pok),
      shares: o.shares.map((s2) => ({ to: num(obj(s2).to), ciphertext: bytes(obj(s2).ciphertext) }))
    };
  }
  function toGroupKey(v) {
    const o = obj(v);
    return { epoch: num(o.epoch), key: bytes(o.key), verification: o.verification.map(bytes), inRegistry: Boolean(o.in_registry), rotated: Boolean(o.rotated) };
  }
  function toAuthority(v) {
    const o = obj(v);
    return { key: bytes(o.key), x25519: bytes(o.x25519), labelHash: bytes(o.label_hash), state: enumName(o.state), approvals: nums(o.approvals), generation: generationOf(o) };
  }
  function toWarrant(v) {
    const o = obj(v);
    return {
      authority: String(o.authority),
      epoch: num(o.epoch),
      generation: generationOf(o),
      scopeHash: bytes(o.scope_hash),
      legalBasisHash: bytes(o.legal_basis_hash),
      openedAt: num(o.opened_at),
      expiresAt: num(o.expires_at),
      originalNoticeAt: num(o.original_notice_at),
      noticeAt: num(o.notice_at),
      sunsetAt: opt(o.sunset_at, num),
      approvals: nums(o.approvals),
      rejections: nums(o.rejections),
      decision: enumName(o.decision),
      delivered: nums(o.delivered),
      published: nums(o.published),
      revealedAt: opt(o.revealed_at, num),
      lateFlaggedAt: opt(o.late_flagged_at, num)
    };
  }
  function toWarrantStatus(v) {
    const o = obj(v);
    return {
      id: num(o.id),
      state: enumName(o.state),
      decision: enumName(o.decision),
      noticeAt: num(o.notice_at),
      lateAfter: opt(o.late_after, num),
      sunsetAt: opt(o.sunset_at, num),
      approvals: nums(o.approvals),
      rejections: nums(o.rejections),
      delivered: nums(o.delivered),
      published: nums(o.published),
      unpublished: nums(o.unpublished),
      ...o.partial === void 0 ? {} : { partial: nums(o.partial) },
      extensions: num(o.extensions),
      violations: num(o.violations)
    };
  }
  function toDelivery(v) {
    const o = obj(v);
    return { bundleHash: bytes(o.bundle_hash), envelope: bytes(o.envelope), deliveredAt: num(o.delivered_at) };
  }
  function toRevealedScope(v) {
    const o = obj(v);
    return { items: o.items.map(toScopeItem), salt: bytes(o.salt), revealedAt: num(o.revealed_at) };
  }
  var toDeliveryItems = (v) => v.map(toDeliveryItem);
  function toViolations(v) {
    return v.map((x) => {
      const o = obj(x);
      return { guardian: num(o.guardian), kind: enumName(o.kind), event: toEventRef(o.event), slot: num(o.slot), recordedAt: num(o.recorded_at) };
    });
  }
  function toPoints(v) {
    return v === null || v === void 0 ? null : v.map(bytes);
  }
  function toCheckedDelivery(v) {
    const o = obj(v);
    const parts = Object.entries(obj(o.parts)).map(([slot, x]) => {
      const p = obj(x);
      return { slot: Number(slot), u: bytes(p.u), v: bytes(p.v), proof: bytes(p.proof) };
    });
    return { parts: parts.sort((a, b) => a.slot - b.slot), completedAt: opt(o.completed_at, num) };
  }
  function toPointFaults(v) {
    return v.map((x) => {
      const o = obj(x);
      return { slot: num(o.slot), guardians: nums(o.guardians), recordedAt: num(o.recorded_at) };
    });
  }
  function toGenerationInfo(v) {
    const o = obj(v);
    return {
      generation: num(o.generation),
      guardians: toGuardians(o.guardians),
      verification: o.verification.map(bytes),
      startedAt: num(o.started_at),
      endedAt: opt(o.ended_at, num),
      reshare: opt(o.reshare, num),
      dealers: nums(o.dealers)
    };
  }
  function toReshareState(v) {
    const o = obj(v);
    return {
      id: num(o.id),
      generation: num(o.generation),
      newGuardians: o.new_guardians.map((c) => ({ address: String(obj(c).address), x25519: bytes(obj(c).x25519) })),
      phase: enumName(o.phase),
      approvals: nums(o.approvals),
      held: o.held === true,
      dealt: nums(o.dealt),
      dealers: nums(o.dealers),
      confirmed: nums(o.confirmed),
      proposedAt: num(o.proposed_at),
      updatedAt: num(o.updated_at),
      verification: o.verification === void 0 ? [] : o.verification.map(bytes)
    };
  }
  function toReshareDealing(v) {
    const o = obj(v);
    return { b0: bytes(o.b0), b1: bytes(o.b1), shares: o.shares.map((s2) => ({ to: num(obj(s2).to), ciphertext: bytes(obj(s2).ciphertext) })) };
  }

  // packages/tools/src/request-checks.ts
  var errorMessage2 = (err) => err instanceof Error ? err.message : String(err);
  function committedText(w) {
    if (w.legalText === void 0 || !w.legalSalt || !/^[0-9a-f]{64}$/.test(w.legalSalt)) return null;
    return publishedOrderMatches(fromHex(w.warrant.legalBasisHash), w.legalText, fromHex(w.legalSalt)) ? w.legalText : null;
  }
  function partsOf(warrants, s2, authority) {
    return s2.parts.map((hash2) => {
      const same = warrants.filter((w) => w.warrant.authority === authority && w.warrant.scopeHash === hash2);
      return same.find((w) => w.scope !== null) ?? same.at(-1) ?? null;
    });
  }
  function requestsOf(warrants) {
    const groups = /* @__PURE__ */ new Map();
    const damaged = [];
    for (const w of warrants) {
      const text = committedText(w);
      if (text === null) continue;
      try {
        const found = statementIn(text);
        if (!found) continue;
        const key = `${w.warrant.authority} ${found.text}`;
        const g = groups.get(key) ?? { ...found, authority: w.warrant.authority, warrants: partsOf(warrants, found.statement, w.warrant.authority), carriers: [] };
        g.carriers.push(w.id);
        groups.set(key, g);
      } catch (err) {
        damaged.push({ id: w.id, why: errorMessage2(err) });
      }
    }
    return { groups: [...groups.values()], damaged };
  }

  // packages/tools/src/collect.ts
  var namedKeyHex = (text) => typeof text === "string" ? text.trim().replace(/^x25519:/, "").toLowerCase() : "";
  function namedGuardians(gs) {
    return gs?.map((g) => ({ index: g.index, address: g.address, x25519: namedKeyHex(g.x25519), ...g.label ? { label: g.label } : {} }));
  }
  function labelOf(info2, index, address, x25519) {
    for (const list5 of [info2.guardians, info2.previousGuardians]) {
      const n2 = list5?.find((g) => g.index === index);
      if (n2?.label && n2.address === address && (x25519 === void 0 || namedKeyHex(n2.x25519) === x25519)) return n2.label;
    }
    return void 0;
  }
  function orderTextOf(info2, commitment) {
    const pub = info2.publishedDocuments?.[commitment];
    const legacy = info2.documents?.[commitment];
    const sealed = info2.sealedDocuments?.[commitment];
    const sealedFor = sealed ? Object.keys(sealed.boxes).map(Number).filter((r) => r >= 1).sort((a, b) => a - b) : void 0;
    return {
      ...pub ? { text: pub.text, salt: pub.salt } : legacy !== void 0 ? { text: legacy } : {},
      ...sealedFor ? { sealedFor } : {}
    };
  }
  var legalFields = (o) => ({
    ...o.text !== void 0 ? { legalText: o.text } : {},
    ...o.salt ? { legalSalt: o.salt } : {},
    ...o.sealedFor ? { legalSealedFor: o.sealedFor } : {}
  });
  async function collectChecked(chain, id, approvers) {
    const points = await chain.blindedPoints(id);
    if (!points) return null;
    const parts = [];
    for (const guardian of approvers) {
      const d2 = await chain.checkedDelivery(id, guardian);
      if (d2) parts.push({ guardian, completedAt: d2.completedAt, parts: d2.parts.map((p) => ({ slot: p.slot, u: hex(p.u), v: hex(p.v), proof: hex(p.proof) })) });
    }
    return { points: points.map(hex), parts, faults: await chain.pointFaults(id) };
  }
  async function collect(reader, info2, opts = {}) {
    const chain = reader.chain;
    const gaps = [];
    const { sequence, closeTime } = await reader.ledger();
    const exe = await chain.executable();
    const fromFile = exe.kind === "not-read" && info2.wasmSha256 !== void 0;
    const wasm = exe.kind === "wasm" ? exe.sha256 : fromFile ? info2.wasmSha256 : void 0;
    const config = await chain.config();
    const named2 = info2.registry !== "" || info2.auditorId >= 0 || info2.guardians ? {
      ...info2.registry !== "" || info2.auditorId >= 0 ? { registry: info2.registry, auditorId: info2.auditorId } : {},
      ...info2.guardians ? { guardians: info2.guardians.map((g) => ({ index: g.index, address: g.address, x25519: namedKeyHex(g.x25519) })) } : {},
      ...info2.previousGuardians ? { previousGuardians: info2.previousGuardians.map((g) => ({ index: g.index, address: g.address, x25519: namedKeyHex(g.x25519) })) } : {}
    } : void 0;
    const guardians2 = (await chain.guardians()).map((g) => guardianJson(g, labelOf(info2, g.index, g.address, hex(g.x25519))));
    const epoch = await chain.epoch();
    const dkg = [];
    for (let e = 1; e <= epoch; e += 1) {
      const st = await chain.dkgStatus(e);
      const dealings = [];
      for (let j = 1; j <= 3; j += 1) {
        const d2 = await chain.dealing(e, j);
        if (d2) dealings.push(dealingJson(j, d2));
      }
      dkg.push({ ...st, dealings });
    }
    const gk = await chain.groupKey();
    const registryKey = await reader.registryKey(config.registry, config.auditorId);
    let tokenRead = {};
    if (info2.token && reader.tokenWiring) {
      try {
        tokenRead = { tokenWiring: await reader.tokenWiring(info2.token) };
      } catch (err) {
        tokenRead = { tokenWiringError: err instanceof Error ? err.message : String(err) };
      }
    }
    const reshareFields = await collectGenerations(chain, (i, address) => labelOf(info2, i, address));
    const lastWrites = (reshareFields.generations?.length ?? 0) > 1 ? await reader.lastWrites?.(config.registry, config.auditorId) : void 0;
    const { events, gaps: eventGaps } = await reader.events(info2.deployedLedger);
    gaps.push(...eventGaps);
    const count2 = await chain.warrantCount();
    const warrants = [];
    const authorityAddrs = new Set(events.filter((e) => e.name === "authority_proposed").map((e) => String(e.topics[0])));
    const wantTransfers = /* @__PURE__ */ new Map();
    for (const t of opts.transfers ?? []) wantTransfers.set(eventKey(t.event), t);
    const checkedBuild = count2 > 0 && await chain.supportsChecked();
    for (let id = 1; id <= count2; id += 1) {
      const w = await chain.warrant(id);
      const checked = checkedBuild ? await collectChecked(chain, id, w.approvals) : null;
      authorityAddrs.add(w.authority);
      const status = await chain.status(id);
      const deliveries = [];
      for (const g of w.delivered) {
        const d2 = await chain.delivery(id, g);
        if (d2) deliveries.push({ guardian: g, bundleHash: hex(d2.bundleHash), envelope: hex(d2.envelope), deliveredAt: d2.deliveredAt });
      }
      const scope = await chain.scope(id);
      const published = [];
      for (const g of checked ? [] : w.published) {
        const items = await reader.published(id, g);
        if (items) published.push({ guardian: g, items: items.map(deliveryItemJson) });
      }
      for (const it of scope?.items ?? []) if (!wantTransfers.has(eventKey(eventRefJson(it.event)))) wantTransfers.set(eventKey(eventRefJson(it.event)), { event: eventRefJson(it.event) });
      for (const p of published) for (const it of p.items) if (!wantTransfers.has(eventKey(it.event))) wantTransfers.set(eventKey(it.event), { event: it.event });
      const legalHash = hex(w.legalBasisHash);
      warrants.push({
        id,
        warrant: warrantRecordJson(w),
        status,
        deliveries,
        scope: scope ? revealedScopeJson(scope) : null,
        published,
        violations: (await chain.violations(id)).map(violationJson),
        extensions: (await reader.extensions(id)).map((x) => {
          const o = orderTextOf(info2, x.orderHash);
          return { ...x, ...o.text !== void 0 ? { orderText: o.text } : {}, ...o.salt ? { orderSalt: o.salt } : {}, ...o.sealedFor ? { orderSealedFor: o.sealedFor } : {} };
        }),
        ...legalFields(orderTextOf(info2, legalHash)),
        ...checked ? { checked } : {}
      });
    }
    const authorities = [];
    for (const a of authorityAddrs) {
      const rec = await chain.authority(a);
      if (rec) authorities.push(authorityJson(a, rec, info2.labels?.[a]));
    }
    const transfers = [];
    for (const t of wantTransfers.values()) {
      const found = await reader.transfer(eventRefOf(t.event));
      if (found) transfers.push({ ...found, ...t.label ? { label: t.label } : {} });
      else {
        const why = reader.whyNot?.(eventRefOf(t.event));
        gaps.push(`transfer ${t.event.txHash}#${t.event.eventIndex} not readable (${why ?? "older than the RPC window?"})`);
      }
    }
    const requests = [];
    for (const { statement: r, text } of requestsOf(warrants).groups) {
      if (r.contract !== info2.contract || r.token !== info2.token || requests.some((x) => x.statement === text)) continue;
      try {
        const read = await reader.accountTransfers?.({ token: r.token, account: r.account, from: r.from, to: r.to });
        requests.push({ statement: text, read: read ?? null });
      } catch (err) {
        requests.push({ statement: text, read: null, why: `the network did not answer for the account's transfers (${err instanceof Error ? err.message : String(err)})` });
      }
    }
    let refused;
    if (checkedBuild && reader.refusedParts) {
      const accounts = [.../* @__PURE__ */ new Set([...(reshareFields.generations ?? []).flatMap((g) => g.guardians.map((x) => x.address)), ...guardians2.map((g) => g.address)])];
      try {
        refused = { read: await reader.refusedParts(accounts, info2.deployedLedger) };
      } catch (err) {
        refused = { read: null, why: err instanceof Error ? err.message : String(err) };
      }
    }
    const known = new Map((opts.knownTxs ?? []).map((t) => [t.hash, t]));
    const hashes = /* @__PURE__ */ new Set([...events.map((e) => e.txHash), ...known.keys(), ...info2.deployTx ? [info2.deployTx] : []]);
    let txs = [];
    if (opts.readTxs !== false) {
      const read = await reader.txs([...hashes]);
      const byHash = new Map(read.map((t) => [t.hash, t]));
      txs = [...hashes].map((h2) => {
        const r = byHash.get(h2);
        const k = known.get(h2);
        return r ? { ...r, ...k?.who ? { who: k.who } : {}, ...k?.label ? { label: k.label } : {} } : void 0;
      }).filter((t) => t !== void 0);
      for (const h2 of hashes) if (!byHash.has(h2)) gaps.push(`transaction ${h2} not readable (older than the RPC window?)`);
    }
    txs.sort((a, b) => a.ledger - b.ledger || a.hash.localeCompare(b.hash));
    return {
      version: SNAPSHOT_VERSION,
      network: "testnet",
      takenAt: new Date(closeTime * 1e3).toISOString(),
      ledger: sequence,
      ledgerTime: closeTime,
      contract: info2.contract,
      ...info2.deployedLedger !== void 0 ? { deployedLedger: info2.deployedLedger } : {},
      ...info2.deployTx ? { deployTx: info2.deployTx } : {},
      ...wasm ? { wasmSha256: wasm } : {},
      ...fromFile ? { wasmFrom: "instance-file" } : {},
      ...exe.kind !== "wasm" && exe.kind !== "not-read" ? { executable: notPlainWasm(exe) } : {},
      ...info2.sealedDocuments !== void 0 ? { sealedOrders: true } : {},
      registry: config.registry,
      auditorId: config.auditorId,
      registryFrom: "config",
      ...named2 ? { named: named2 } : {},
      token: info2.token,
      ...tokenRead,
      profile: config.profile,
      guardians: guardians2,
      epoch,
      dkg,
      groupKey: gk ? groupKeyJson(gk) : null,
      ...reshareFields,
      ...lastWrites ? { lastWrites } : {},
      registryKey: registryKey ? hex(registryKey) : null,
      authorities,
      warrants,
      transfers,
      events,
      txs,
      ...requests.length ? { requests } : {},
      ...refused ? { refused } : {},
      ...info2.labels && Object.keys(info2.labels).length > 0 ? { labels: { ...info2.labels } } : {},
      gaps
    };
  }
  async function collectGenerations(chain, label) {
    const current = await chain.generation();
    const generations = [];
    for (let g = 1; g <= current; g += 1) {
      const r = await chain.generationInfo(g);
      if (!r) return {};
      generations.push({
        generation: r.generation,
        guardians: r.guardians.map((x) => guardianJson(x, g === current ? label(x.index, x.address) : void 0)),
        verification: r.verification.map(hex),
        startedAt: r.startedAt,
        endedAt: r.endedAt,
        reshare: r.reshare,
        dealers: [...r.dealers]
      });
    }
    if (generations.length === 0) return {};
    const reshares = [];
    for (let id = 1; ; id += 1) {
      const r = await chain.reshareState(id);
      if (!r) break;
      const dealings = [];
      for (const j of r.dealt) {
        const d2 = await chain.reshareDealing(id, j);
        if (d2) dealings.push({ dealer: j, b0: hex(d2.b0), b1: hex(d2.b1), shares: d2.shares.length });
      }
      reshares.push({ ...r, newGuardians: r.newGuardians.map((c) => ({ address: c.address, x25519: hex(c.x25519) })), dealings });
    }
    const departed = {};
    for (const g of generations.slice(0, -1)) {
      for (const x of g.guardians) {
        const t = await chain.departedAt(x.address);
        if (t !== null) departed[x.address] = t;
      }
    }
    return { generations, reshares, ...Object.keys(departed).length > 0 ? { departed } : {} };
  }

  // site/src/rpc.ts
  var TESTNET_RPC = "https://soroban-testnet.stellar.org";
  var RpcError = class extends Error {
    constructor(message, code = null, transient = false) {
      super(message);
      this.code = code;
      this.transient = transient;
      this.name = "RpcError";
    }
    code;
    transient;
  };
  var BUSY = /queue (is )?full|busy|try again|retry later|timed? ?out|rate limit|too many/i;
  function within(p, ms, late) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(late()), ms);
      p.then(resolve, reject).finally(() => clearTimeout(timer));
    });
  }
  function withDeadline(rpc, ms) {
    const step2 = Math.min(250, ms / 4);
    let left = ms;
    let last = 0;
    let running = false;
    const waiting = /* @__PURE__ */ new Set();
    const tick = () => {
      const now = Date.now();
      left -= Math.min(now - last, 2 * step2);
      last = now;
      if (left <= 0) for (const give of [...waiting]) give();
      running = left > 0 && waiting.size > 0;
      if (running) setTimeout(tick, step2);
    };
    return (method, params) => new Promise((resolve, reject) => {
      const give = () => {
        waiting.delete(give);
        reject(new RpcError(`${method}: the testnet took longer than ${ms / 1e3} s to answer`));
      };
      if (left <= 0) return give();
      waiting.add(give);
      if (!running) {
        running = true;
        last = Date.now();
        setTimeout(tick, step2);
      }
      rpc(method, params).then(resolve, reject).finally(() => waiting.delete(give));
    });
  }
  function makeRpc(o = {}) {
    const url = o.url ?? TESTNET_RPC;
    const doFetch = o.fetch ?? ((...a) => fetch(...a));
    const attempts = o.attempts ?? 4;
    const timeoutMs = o.timeoutMs ?? 2e4;
    const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    let id = 0;
    const once = async (method, params) => {
      const ctl = typeof AbortController === "function" ? new AbortController() : null;
      const ask = async () => {
        let res;
        let body;
        try {
          res = await doFetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: id += 1, method, ...params ? { params } : {} }),
            ...ctl ? { signal: ctl.signal } : {}
          });
          if (!res.ok) throw new RpcError(`${method}: the RPC answered HTTP ${res.status}`, res.status, res.status === 429 || res.status >= 500);
          body = await res.json();
        } catch (err) {
          if (err instanceof RpcError) throw err;
          throw new RpcError(`${method}: the RPC could not be reached (${err instanceof Error ? err.message : String(err)})`, null, true);
        }
        if (body.error !== void 0) {
          const msg = body.error.message ?? JSON.stringify(body.error);
          throw new RpcError(`${method}: ${msg}`, body.error.code ?? null, BUSY.test(msg));
        }
        return body.result;
      };
      return within(ask(), timeoutMs, () => {
        ctl?.abort();
        return new RpcError(`${method}: no answer from the testnet in ${timeoutMs / 1e3} s`, null, true);
      });
    };
    return async (method, params) => {
      let last;
      for (let a = 1; a <= attempts; a += 1) {
        try {
          return await once(method, params);
        } catch (err) {
          last = err;
          if (!(err instanceof RpcError) || !err.transient || a === attempts) throw err;
          await sleep(Math.min(8e3, 500 * 2 ** (a - 1)));
        }
      }
      throw last;
    };
  }
  async function pool(tasks, limit) {
    const out = new Array(tasks.length);
    let next = 0;
    const worker = async () => {
      while (next < tasks.length) {
        const i = next++;
        out[i] = await tasks[i]();
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
    return out;
  }

  // site/src/reader.ts
  var ContractFailure = class extends Error {
    constructor(fn, code) {
      super(`${fn}: Error(Contract, #${code}) ${ERROR_NAMES[code] ?? ""}`.trim());
      this.fn = fn;
      this.code = code;
      this.name = "ContractFailure";
    }
    fn;
    code;
    get errorName() {
      return ERROR_NAMES[this.code] ?? `#${this.code}`;
    }
  };
  var HostFailure = class extends Error {
    constructor(fn, detail) {
      super(`${fn}: ${detail}`);
      this.fn = fn;
      this.detail = detail;
      this.name = "HostFailure";
    }
    fn;
    detail;
  };
  async function simulateRead2(rpc, contract, fn, args = []) {
    const res = await rpc("simulateTransaction", { transaction: invokeEnvelope(contract, fn, args) });
    if (res.error) {
      const m = /Error\(Contract, #(\d+)\)/.exec(res.error);
      if (m) throw new ContractFailure(fn, Number(m[1]));
      throw new HostFailure(fn, res.error.split("\n")[0]);
    }
    const x = res.results?.[0]?.xdr;
    if (!x) throw new HostFailure(fn, "the simulation returned no result");
    return toNative(decodeScVal(x));
  }
  async function orNull(p, notFound) {
    try {
      return await p;
    } catch (err) {
      if (err instanceof ContractFailure && notFound.includes(err.errorName)) return null;
      throw err;
    }
  }
  async function instanceEntry(rpc, contract) {
    const res = await rpc("getLedgerEntries", { keys: [contractInstanceKey(contract)] });
    const e = res.entries?.[0];
    if (!e) return null;
    if (e.liveUntilLedgerSeq !== void 0 && e.liveUntilLedgerSeq < res.latestLedger) return null;
    const executable = executableOf(fromBase64(e.xdr), decodeStrKey(contract).payload);
    return { wasm: wasmOf(executable), executable, liveUntil: e.liveUntilLedgerSeq ?? null, latest: res.latestLedger };
  }
  async function latestLedger(rpc) {
    const l = await rpc("getLatestLedger");
    if (l.closeTime !== void 0) {
      const t = /^\d+$/.test(String(l.closeTime)) ? Number(l.closeTime) : NaN;
      if (!Number.isSafeInteger(t) || t <= 0) throw new Error(`getLatestLedger returned the close time ${JSON.stringify(l.closeTime)} for ledger ${l.sequence}, not a time: the time of the chain is unknown, read again`);
      return { sequence: l.sequence, closeTime: t };
    }
    const res = await rpc("getLedgers", { startLedger: l.sequence, pagination: { limit: 1 } });
    const closeTime = Number(res.ledgers?.[0]?.ledgerCloseTime);
    if (!Number.isSafeInteger(closeTime) || closeTime <= 0) throw new Error(`getLedgers returned no close time for ledger ${l.sequence}: the time of the chain is unknown, read again`);
    return { sequence: l.sequence, closeTime };
  }
  function eventJson(e) {
    const [name, ...rest] = e.topic.map((t) => toNative(decodeScVal(t)));
    return {
      name: name === void 0 ? "" : String(name),
      txHash: e.txHash,
      ledger: e.ledger,
      closedAt: e.ledgerClosedAt,
      topics: rest.map(jsonSafe),
      data: jsonSafe(toNative(decodeScVal(e.value)))
    };
  }
  var WINDOW_MARGIN = 12;
  var WINDOW_RETRIES = 3;
  var OUT_OF_RANGE = /startLedger must be within the ledger range/i;
  function cursorLedger(cursor) {
    const toid = /^(\d+)/.exec(cursor)?.[1];
    return toid ? Number(BigInt(toid) >> 32n) : Number.MAX_SAFE_INTEGER;
  }
  async function scanEvents(rpc, contracts, fromLedger) {
    for (let attempt2 = 0; ; attempt2++) {
      try {
        return await scanOnce(rpc, contracts, fromLedger);
      } catch (err) {
        if (attempt2 + 1 >= WINDOW_RETRIES || !OUT_OF_RANGE.test(err instanceof Error ? err.message : String(err))) throw err;
      }
    }
  }
  async function scanOnce(rpc, contracts, fromLedger) {
    const byContract = new Map(contracts.map((c) => [c, []]));
    const health = await rpc("getHealth");
    const floor = health.oldestLedger + WINDOW_MARGIN;
    let from = Math.max(fromLedger ?? floor, floor);
    if (from > health.latestLedger) from = health.latestLedger;
    const groups = [];
    for (let i = 0; i < contracts.length; i += 5) groups.push(contracts.slice(i, i + 5));
    const batches = [];
    for (let i = 0; i < groups.length; i += 5) batches.push(groups.slice(i, i + 5));
    let to = health.latestLedger;
    let oldest = health.oldestLedger;
    for (const batch of batches) {
      const filters = batch.map((ids) => ({ type: "contract", contractIds: ids }));
      let page = await rpc("getEvents", { startLedger: from, filters, pagination: { limit: 1e3 } });
      const push = (evs) => {
        for (const e of evs) byContract.get(e.contractId)?.push(eventJson(e));
      };
      push(page.events);
      const end = page.latestLedger;
      oldest = page.oldestLedger ?? oldest;
      for (let guard = 0; guard < 2e3 && cursorLedger(page.cursor) < end; guard += 1) {
        page = await rpc("getEvents", { filters, pagination: { cursor: page.cursor, limit: 1e3 } });
        push(page.events);
      }
      to = Math.max(to, end);
    }
    return { byContract, from, to, oldestLedger: oldest };
  }
  async function orOlder(p, older, notFound = []) {
    try {
      return await p;
    } catch (err) {
      if (err instanceof HostFailure && /non-existent contract function|MissingValue/.test(err.detail)) return older();
      if (err instanceof ContractFailure && notFound.includes(err.errorName)) return older();
      throw err;
    }
  }
  var SimChain = class {
    constructor(rpc, contractId) {
      this.rpc = rpc;
      this.contractId = contractId;
    }
    rpc;
    contractId;
    read(fn, args = []) {
      return simulateRead2(this.rpc, this.contractId, fn, args);
    }
    async executable() {
      return (await instanceEntry(this.rpc, this.contractId))?.executable ?? { kind: "not-live" };
    }
    async now() {
      return (await latestLedger(this.rpc)).closeTime;
    }
    async config() {
      return toConfig(await this.read("config"));
    }
    async guardians() {
      return toGuardians(await this.read("guardians"));
    }
    async epoch() {
      return Number(await this.read("epoch"));
    }
    async dkgStatus(epoch) {
      return toDkgStatus(await this.read("dkg_status", [u32(epoch)]));
    }
    dealing(epoch, dealer) {
      return orNull(this.read("dealing", [u32(epoch), u32(dealer)]).then(toDealing), ["NotPosted"]);
    }
    groupKey() {
      return orNull(this.read("group_key").then(toGroupKey), ["KeyNotSet"]);
    }
    authority(address) {
      return orNull(this.read("authority", [addr(address)]).then(toAuthority), ["UnknownAuthority"]);
    }
    async warrantCount() {
      return Number(await this.read("warrant_count"));
    }
    warrant(id) {
      return orNull(this.read("warrant", [u32(id)]).then(toWarrant), ["UnknownWarrant"]);
    }
    async status(id) {
      return toWarrantStatus(await this.read("status", [u32(id)]));
    }
    delivery(id, guardian) {
      return orNull(this.read("delivery", [u32(id), u32(guardian)]).then(toDelivery), ["NoDelivery"]);
    }
    scope(id) {
      return orNull(this.read("scope", [u32(id)]).then(toRevealedScope), ["ScopeNotRevealed"]);
    }
    async violations(id) {
      return toViolations(await this.read("violations", [u32(id)]));
    }
    /** Whether the build has checked deliveries (contracts/warrant/src/checked.rs). */
    supportsChecked() {
      return orOlder(
        this.read("blinded_points", [u32(0)]).then(
          () => true,
          (err) => {
            if (err instanceof ContractFailure && err.errorName === "UnknownWarrant") return true;
            throw err;
          }
        ),
        () => false
      );
    }
    blindedPoints(id) {
      return orOlder(this.read("blinded_points", [u32(id)]).then(toPoints), () => null);
    }
    checkedDelivery(id, guardian) {
      return orOlder(this.read("checked_delivery", [u32(id), u32(guardian)]).then(toCheckedDelivery), () => null, ["NoDelivery"]);
    }
    pointFaults(id) {
      return orOlder(this.read("point_faults", [u32(id)]).then(toPointFaults), () => []);
    }
    generation() {
      return orOlder(
        this.read("generation").then((v) => Number(v)),
        async () => await this.groupKey() ? 1 : 0
      );
    }
    generationInfo(g) {
      return orOlder(this.read("generation_info", [u32(g)]).then(toGenerationInfo), () => null, ["UnknownGeneration"]);
    }
    reshareState(id) {
      return orOlder(this.read("reshare_state", [u32(id)]).then(toReshareState), () => null, ["UnknownReshare"]);
    }
    reshareDealing(id, dealer) {
      return orOlder(this.read("reshare_dealing", [u32(id), u32(dealer)]).then(toReshareDealing), () => null, ["NotPosted", "UnknownReshare"]);
    }
    departedAt(address) {
      return orOlder(
        this.read("departed_at", [addr(address)]).then((v) => v === null || v === void 0 ? null : Number(v)),
        () => null
      );
    }
  };
  var FetchReader = class {
    constructor(rpc, info2, scanned = null, transfers = null, refusedParts) {
      this.rpc = rpc;
      this.info = info2;
      this.scanned = scanned;
      this.transfers = transfers;
      if (refusedParts) this.refusedParts = refusedParts;
      this.sim = new SimChain(rpc, info2.contract);
      this.chain = this.sim;
    }
    rpc;
    info;
    scanned;
    transfers;
    /** Only the reads of CollectReads exist: collect() calls no other. */
    chain;
    refusedParts;
    sim;
    ledger() {
      return latestLedger(this.rpc);
    }
    async registryKey(registry, auditorId) {
      try {
        const v = await simulateRead2(this.rpc, registry, "get_key", [u32(auditorId)]);
        return v instanceof Uint8Array ? v : null;
      } catch (err) {
        if (err instanceof ContractFailure || err instanceof HostFailure) return null;
        throw err;
      }
    }
    /** When the registry's key and the contract's generation 1 were last written: it dates the redistributions once the RPC forgot their events, as live.ts does. */
    async lastWrites(registry, auditorId) {
      const [written, closed] = await Promise.all([lastWrittenAt(this.rpc, registry, "Key", auditorId), lastWrittenAt(this.rpc, this.info.contract, "Generation", 1)]);
      return written !== null && closed !== null ? { registryKey: written, firstReshare: closed } : null;
    }
    published(id, guardian) {
      return orNull(this.sim.read("published", [u32(id), u32(guardian)]).then(toDeliveryItems), ["NoDelivery"]);
    }
    async extensions(id) {
      const v = await this.sim.read("extensions", [u32(id)]);
      return v.map((e) => ({
        orderHash: toHex2(e.order_hash),
        previousNoticeAt: Number(e.previous_notice_at),
        newNoticeAt: Number(e.new_notice_at),
        approvers: e.approvers.map(Number),
        recordedAt: Number(e.recorded_at)
      }));
    }
    transfer(ref) {
      return this.transfers ? this.transfers(ref) : Promise.resolve(null);
    }
    whyNot(ref) {
      return this.transfers?.whyNot?.(ref);
    }
    async events(fromLedger) {
      if (this.scanned) return { events: this.scanned.events, gaps: [] };
      const scan = await scanEvents(this.rpc, [this.info.contract], fromLedger ?? null);
      return { events: scan.byContract.get(this.info.contract) ?? [], gaps: [] };
    }
    async txs() {
      return [];
    }
    /** The named token's wiring, read as chain/token.ts reads it (judged by the checks with the pins built into the page). */
    tokenWiring(token) {
      return readTokenWiring(this.rpc, token);
    }
  };
  var ascii2 = new TextDecoder();
  function keyName(k) {
    const one = (v) => v.t === "symbol" || v.t === "string" ? ascii2.decode(v.v) : v.t === "u32" ? String(v.v) : `<${v.t}>`;
    return k.t === "vec" ? (k.v ?? []).map(one).join(":") : one(k);
  }
  async function contractRead(rpc, contract) {
    const res = await rpc("getLedgerEntries", { keys: [contractInstanceKey(contract)] });
    const e = res.entries?.[0];
    if (!e) return { executable: { kind: "not-live" }, storage: /* @__PURE__ */ new Map(), roles: null };
    const executable = executableOf(fromBase64(e.xdr), decodeStrKey(contract).payload);
    const storage = /* @__PURE__ */ new Map();
    if (executable.kind !== "wasm") return { executable, storage, roles: null };
    const d2 = decodeContractData(e.xdr);
    if (d2.val.t === "instance") for (const kv of d2.val.storage ?? []) storage.set(keyName(kv.key), kv.val);
    return { executable, storage, roles: await rolesOf(rpc, contract) };
  }
  async function rolesOf(rpc, contract) {
    const key = { t: "vec", v: [sym("ExistingRoles")] };
    const res = await rpc("getLedgerEntries", { keys: [contractDataKey(contract, key)] });
    const e = res.entries?.[0];
    if (!e) return null;
    try {
      const d2 = decodeContractData(e.xdr);
      const same = d2.contract === contract && d2.durability === 1 && keyName(d2.key) === "ExistingRoles" && d2.key.t === "vec";
      if (!same || d2.val.t !== "vec") return null;
      const roles = (d2.val.v ?? []).map((r) => r.t === "symbol" ? ascii2.decode(r.v) : null);
      return roles.every((r) => r !== null) ? roles : null;
    } catch {
      return null;
    }
  }
  async function lastWrittenAt(rpc, contract, name, n2) {
    const res = await rpc("getLedgerEntries", { keys: [contractDataKey(contract, { t: "vec", v: [sym(name), u32(n2)] })] });
    const e = res.entries?.[0];
    if (!e || !Number.isSafeInteger(e.lastModifiedLedgerSeq)) return null;
    const d2 = decodeContractData(e.xdr);
    return d2.contract === contract && d2.durability === 1 && d2.key.t === "vec" && keyName(d2.key) === `${name}:${n2}` ? e.lastModifiedLedgerSeq : null;
  }
  var TRANSFER_FIELDS = { vTilde: "v_tilde", sigma: "sigma", bTilde: "b_tilde", vAudR: "v_tilde_aud_r", rAudR: "r_tilde_aud_r", vAudS: "v_tilde_aud_s", bAudS: "b_tilde_aud_s", rAudS: "r_tilde_aud_s" };
  function bytes64Under(envelope, name) {
    const hex3 = toHex2(envelope);
    const len = (n2) => n2.toString(16).padStart(8, "0");
    const key = `0000000f${len(name.length)}${toHex2(new TextEncoder().encode(name))}${"00".repeat((4 - name.length % 4) % 4)}0000000d${len(64)}`;
    for (let at2 = hex3.indexOf(key); at2 >= 0; at2 = hex3.indexOf(key, at2 + 1)) if (at2 % 8 === 0) return hex3.slice(at2 + key.length, at2 + key.length + 128);
    return null;
  }
  async function readTransfer(rpc, token, ref) {
    const txHash = toHex2(ref.txHash);
    const t = await rpc("getTransaction", { hash: txHash });
    if (t.status !== "SUCCESS" || t.ledger === void 0 || !t.envelopeXdr) return null;
    const res = await rpc("getEvents", { startLedger: t.ledger, endLedger: t.ledger + 1, filters: [{ type: "contract", contractIds: [token] }], pagination: { limit: 200 } });
    const raw = res.events.find((e2) => e2.contractId === token && e2.txHash === txHash && Number(e2.id.split("-")[1]) === ref.eventIndex);
    const e = raw ? eventJson(raw) : null;
    if (e?.name !== "transfer") return null;
    const data2 = e.data;
    const field2 = (name, bytes2) => {
      const v = data2[name];
      if (typeof v !== "string" || v.length !== 2 * bytes2) throw new Error(`the transfer event of ${txHash.slice(0, 8)} has no ${name} of ${bytes2} bytes`);
      return v;
    };
    const cTransfer = bytes64Under(fromBase64(t.envelopeXdr), "c_transfer");
    if (cTransfer === null) throw new Error(`the envelope of ${txHash.slice(0, 8)} carries no c_transfer`);
    const fields = Object.fromEntries(Object.entries(TRANSFER_FIELDS).map(([k, name]) => [k, field2(name, 32)]));
    return { event: { txHash, eventIndex: ref.eventIndex }, ledger: t.ledger, transfer: { ledger: t.ledger, txHash, from: String(e.topics[0]), to: String(e.topics[1]), rE: field2("r_e_point", 64), ...fields }, cTransfer };
  }
  async function readTokenWiring(rpc, token) {
    const t = await contractRead(rpc, token);
    const addressOf = (v2) => v2?.t === "address" ? v2.v : null;
    const auditor = addressOf(t.storage.get("Auditor"));
    const verifier = addressOf(t.storage.get("Verifier"));
    const v = verifier ? await contractRead(rpc, verifier) : null;
    const verificationKeys = {};
    for (const [k, val] of v?.storage ?? []) {
      const m = /^VerificationKey:(\d+)$/.exec(k);
      if (m && val.t === "bytes") verificationKeys[m[1]] = toHex2(sha256(val.v));
    }
    return {
      token: t.executable,
      auditor,
      verifier,
      verifierExecutable: v ? v.executable : null,
      verifierHasAdmin: v ? v.storage.has("Admin") : false,
      verifierRoles: v ? v.roles : null,
      verificationKeys
    };
  }
  var numOr = (v) => typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : null;
  var strOr = (v) => typeof v === "string" ? v : null;
  var hexOr = (v) => v instanceof Uint8Array ? toHex2(v) : null;
  var numsOr = (v) => Array.isArray(v) ? v.map((x) => numOr(x)).filter((x) => x !== null) : [];
  var enumOr = (v) => Array.isArray(v) && typeof v[0] === "string" ? v[0] : typeof v === "string" ? v : null;
  var objOr = (v) => v !== null && typeof v === "object" && !(v instanceof Uint8Array) ? v : {};
  async function tryRead(chain, fn, args = []) {
    try {
      return await chain.read(fn, args);
    } catch (err) {
      if (err instanceof ContractFailure || err instanceof HostFailure) return void 0;
      throw err;
    }
  }
  async function readOlder(rpc, contract) {
    const chain = new SimChain(rpc, contract);
    const cfg = objOr(await tryRead(chain, "config"));
    const profile = objOr(cfg.profile);
    const guardians2 = await tryRead(chain, "guardians") ?? [];
    const gk = objOr(await tryRead(chain, "group_key"));
    const registry = strOr(cfg.registry);
    const auditorId = numOr(cfg.auditor_id);
    let registryKey = null;
    if (registry && auditorId !== null) registryKey = hexOr(await tryRead(new SimChain(rpc, registry), "get_key", [u32(auditorId)]));
    const count2 = numOr(await tryRead(chain, "warrant_count")) ?? 0;
    const warrants = [];
    for (let id = 1; id <= count2; id += 1) {
      const w = objOr(await tryRead(chain, "warrant", [u32(id)]));
      const st = objOr(await tryRead(chain, "status", [u32(id)]));
      const vs = await tryRead(chain, "violations", [u32(id)]) ?? [];
      warrants.push({
        id,
        authority: strOr(w.authority),
        scopeHash: hexOr(w.scope_hash),
        legalBasisHash: hexOr(w.legal_basis_hash),
        openedAt: numOr(w.opened_at),
        expiresAt: numOr(w.expires_at),
        noticeAt: numOr(w.notice_at),
        originalNoticeAt: numOr(w.original_notice_at),
        approvals: numsOr(w.approvals),
        rejections: numsOr(w.rejections),
        decision: enumOr(w.decision),
        delivered: numsOr(w.delivered),
        published: numsOr(w.published),
        revealedAt: numOr(w.revealed_at),
        lateFlaggedAt: numOr(w.late_flagged_at),
        state: enumOr(st.state),
        partial: numsOr(st.partial),
        violations: vs.map((x) => {
          const o = objOr(x);
          const ev = objOr(o.event);
          return {
            guardian: numOr(o.guardian) ?? 0,
            kind: enumOr(o.kind) ?? "OutOfScope",
            event: { txHash: hexOr(ev.tx_hash) ?? "", eventIndex: numOr(ev.event_index) ?? 0 },
            slot: numOr(o.slot) ?? 0,
            recordedAt: numOr(o.recorded_at) ?? 0
          };
        })
      });
    }
    return {
      registry,
      auditorId,
      profileName: strOr(profile.name),
      publicTrail: typeof profile.public_trail === "boolean" ? profile.public_trail : null,
      grace: numOr(profile.grace),
      guardians: guardians2.map((g, i) => {
        const o = objOr(g);
        return { index: i + 1, address: strOr(o.address) ?? "", suspended: o.suspended === true, suspendedIn: numOr(o.suspended_in) };
      }),
      groupKey: hexOr(gk.key),
      registryKey,
      warrants
    };
  }
  async function readInstance(rpc, contract, o = {}) {
    const head = await latestLedger(rpc);
    const readAt = { ledger: head.sequence, ledgerTime: head.closeTime, iso: new Date(head.closeTime * 1e3).toISOString() };
    const scan = o.scan ?? await scanEvents(rpc, [contract], o.deployedLedger ?? null);
    const events = scan.byContract.get(contract) ?? [];
    const eventsFrom = scan.from;
    const gaps = [];
    if (o.deployedLedger !== void 0 && scan.from > o.deployedLedger) gaps.push(`events before ledger ${scan.from} are outside the RPC window (about 7 days)`);
    const entry = await instanceEntry(rpc, contract);
    if (!entry) {
      return { contract, readAt, format: "unreadable", wasmSha256: null, liveUntilLedger: null, mode: null, events, eventsFrom, gaps: [...gaps, "the instance entry is not live on the ledger (archived or expired): its state cannot be read now"] };
    }
    if (entry.executable.kind !== "wasm") gaps.push(`the instance's executable ${NOT_PLAIN_WASM}: it is ${notPlainWasm(entry.executable)}`);
    const base = { contract, readAt, wasmSha256: entry.wasm, liveUntilLedger: entry.liveUntil, eventsFrom };
    try {
      const config = await new SimChain(rpc, contract).config();
      const info2 = {
        contract,
        // What the instance file names: collect() reads the contract's config() and fails a file that names another registry or id.
        registry: o.registry ?? "",
        auditorId: o.auditorId ?? -1,
        token: o.token ?? "",
        ...o.deployedLedger !== void 0 ? { deployedLedger: o.deployedLedger } : {},
        ...o.guardians ? { guardians: o.guardians } : {},
        ...o.previousGuardians ? { previousGuardians: o.previousGuardians } : {},
        ...o.labels ? { labels: o.labels } : {},
        ...o.documents ? { documents: o.documents } : {},
        ...o.sealedDocuments ? { sealedDocuments: o.sealedDocuments } : {},
        ...o.publishedDocuments ? { publishedDocuments: o.publishedDocuments } : {}
      };
      const reader = new FetchReader(rpc, info2, { events }, o.transfers ?? null, o.refusedParts);
      const snapshot = await collect(reader, info2, { readTxs: false });
      snapshot.gaps.push(...gaps);
      let boundTo;
      if (config.mode === "Bound") {
        try {
          const v = await simulateRead2(rpc, config.registry, "get_auditor", [u32(config.auditorId)]);
          boundTo = typeof v === "string" ? v : null;
        } catch (err) {
          if (!(err instanceof ContractFailure || err instanceof HostFailure)) throw err;
          boundTo = null;
        }
      }
      return { ...base, readAt: { ledger: snapshot.ledger, ledgerTime: snapshot.ledgerTime, iso: snapshot.takenAt }, format: "current", mode: config.mode, ...boundTo !== void 0 ? { boundTo } : {}, snapshot, gaps: [] };
    } catch (err) {
      if (err instanceof RpcError) throw err;
      gaps.push(`the reads of this build have older shapes than the verifier's (${err instanceof Error ? err.message : String(err)}): the page shows its trail and the fields it can pick`);
    }
    const older = await readOlder(rpc, contract);
    const mode = events.some((e) => e.name.startsWith("pop_")) ? "Bound" : "V080";
    return { ...base, format: "older", mode, older, events, gaps };
  }
  async function readInstances(rpc, items, fromLedger, concurrency = 2, arrived, scanRpc = rpc) {
    const scan = await scanEvents(scanRpc, items.map((i) => i.contract), fromLedger);
    let failure = null;
    const read = await pool(
      items.map((i) => async () => {
        try {
          const own2 = i.start?.() ?? { rpc, options: i.options };
          const r = await readInstance(own2.rpc, i.contract, { ...own2.options, scan });
          arrived?.(i.contract, r);
          return r;
        } catch (err) {
          if (!arrived) throw err;
          failure ??= err instanceof Error ? err : new Error(String(err));
          arrived(i.contract, err instanceof Error ? err : new Error(String(err)));
          return null;
        }
      }),
      concurrency
    );
    const records = read.filter((r) => r !== null);
    if (records.length === 0 && failure) throw failure;
    return { records, scan };
  }

  // deployments/confidential-token.json
  var confidential_token_default = {
    what: "The confidential token a Warrant instance names must run OpenZeppelin's code and be wired to one of these verifiers (packages/chain/src/token.ts, the guardian's review and npm run verify). A verifier is read only as it is today, so its address is pinned here with its whole history: who deployed it and with what arguments, the five verification keys it registered (the SDK bundle's, vendor/confidential-sdk/circuits/vks), and the renunciation of the manager role and of the admin, after which the pinned verifier code lets no one change a key. Add a verifier only with the same record, read from the network while its deployment is in the RPC's window (about seven days); packages/chain/test/token.test.ts checks every record.",
    read: {
      at: "2026-12-20T03:05:00Z",
      rpc: "https://soroban-testnet.stellar.org",
      ledgers: [
        6221390,
        6342299
      ],
      how: "getEvents of each address over the RPC's whole window (from 50 ledgers after its oldest), getTransaction of the deployment and of each key registration (the key bytes are the call's second argument)"
    },
    code: {
      what: "Copies, for the transparency page (which reads no file): the SHA-256 of the token's and of the verifier's code (wasm/SHA256SUMS) and of the five verification keys of the SDK bundle (vendor/confidential-sdk/circuits/vks). site/test checks that they equal those files.",
      tokenWasm: "c8464491d0a9e1d3f0b26ec2d1a7d1fa8aae4601cacad8b732c935711a136cd3",
      verifierWasm: "f6ca9bcf48d84f421bb487f0b521e3b091c608a1077662423ec951eff239f628",
      verificationKeys: {
        "0": "f994f89b761fac6905926971ab43a60928e39449dbabe934c32d3e13540c3f51",
        "1": "9af904154ad8a92861cb2064e499d777ef571a3144636f549263fe8f5a28af74",
        "2": "cd77164631a37072d9ef85413b63f12dbaf7720a7c9069afc07277b02932b963",
        "3": "c979e925ba265e207dd0de919dc29577e270bf7f75340a487e0d1b6396394ddc",
        "4": "8e5fc7db817e6ba1a536f9b1f98bc75e64ce14e35f636d7f05ca22ed7a8fd656"
      }
    },
    verifiers: [
      {
        network: "testnet",
        address: "CAEYQ5TWWCWHX74KDVMBLUVQY3ZHT7SYXKYVGXWKUQ6VI2FDDAS5HZXS",
        use: "the shared testnet verifier: the gate stack (gate/logs/1-deploy-stack.log, gate/deployments/testnet.json) and every token of the guides, the demo and the reference instance",
        deployedBy: "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5",
        deploy: {
          tx: "49cdefe86d421568e41ea503f672132f231f791c38aabf8526f427875db6ec92",
          ledger: 6266433,
          wasm: "f6ca9bcf48d84f421bb487f0b521e3b091c608a1077662423ec951eff239f628",
          args: {
            admin: "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5",
            manager: "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5"
          }
        },
        keys: [
          {
            circuit: 0,
            name: "register",
            tx: "0c55fde311529d9872af56c9db1c45f9a6134d745ae6b37346d175813b20fb55",
            ledger: 6266434,
            sha256: "f994f89b761fac6905926971ab43a60928e39449dbabe934c32d3e13540c3f51"
          },
          {
            circuit: 1,
            name: "withdraw",
            tx: "d33a1f9bf746cc5c2a379d7753790d6282e90f112ca030887619e3e707b47730",
            ledger: 6266435,
            sha256: "9af904154ad8a92861cb2064e499d777ef571a3144636f549263fe8f5a28af74"
          },
          {
            circuit: 2,
            name: "transfer",
            tx: "c68e391d0994a5d369978ba4adb256fed86a43bf702e6c4e5259b7b499adf777",
            ledger: 6266436,
            sha256: "cd77164631a37072d9ef85413b63f12dbaf7720a7c9069afc07277b02932b963"
          },
          {
            circuit: 3,
            name: "spender_transfer",
            tx: "5ede307ee8fc060e7cbf45f3fcdf21e9bbe6b5e329b66cfbdd295942556b918d",
            ledger: 6266437,
            sha256: "c979e925ba265e207dd0de919dc29577e270bf7f75340a487e0d1b6396394ddc"
          },
          {
            circuit: 4,
            name: "set_spender",
            tx: "7e424be5a7639384be48e52009cb448ba2b3bcff12ebbb4ce3b3928571b4df46",
            ledger: 6266438,
            sha256: "8e5fc7db817e6ba1a536f9b1f98bc75e64ce14e35f636d7f05ca22ed7a8fd656"
          }
        ],
        renounced: {
          manager: {
            tx: "af3f940e68e7f0bff94d2c72920670f9ebc282b178ef01c9f5c414f45e7bdadf",
            ledger: 6266439
          },
          admin: {
            tx: "c996dcdacc2475782af6b7aa142d4b1da4d8c54af3e770bf9efbf07835d0ba25",
            ledger: 6266440
          }
        },
        events: [
          {
            ledger: 6266433,
            tx: "49cdefe86d421568e41ea503f672132f231f791c38aabf8526f427875db6ec92",
            name: "role_granted",
            topics: [
              "manager",
              "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5"
            ]
          },
          {
            ledger: 6266434,
            tx: "0c55fde311529d9872af56c9db1c45f9a6134d745ae6b37346d175813b20fb55",
            name: "verification_key_registered",
            topics: [
              "0"
            ]
          },
          {
            ledger: 6266435,
            tx: "d33a1f9bf746cc5c2a379d7753790d6282e90f112ca030887619e3e707b47730",
            name: "verification_key_registered",
            topics: [
              "1"
            ]
          },
          {
            ledger: 6266436,
            tx: "c68e391d0994a5d369978ba4adb256fed86a43bf702e6c4e5259b7b499adf777",
            name: "verification_key_registered",
            topics: [
              "2"
            ]
          },
          {
            ledger: 6266437,
            tx: "5ede307ee8fc060e7cbf45f3fcdf21e9bbe6b5e329b66cfbdd295942556b918d",
            name: "verification_key_registered",
            topics: [
              "3"
            ]
          },
          {
            ledger: 6266438,
            tx: "7e424be5a7639384be48e52009cb448ba2b3bcff12ebbb4ce3b3928571b4df46",
            name: "verification_key_registered",
            topics: [
              "4"
            ]
          },
          {
            ledger: 6266439,
            tx: "af3f940e68e7f0bff94d2c72920670f9ebc282b178ef01c9f5c414f45e7bdadf",
            name: "role_revoked",
            topics: [
              "manager",
              "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5"
            ]
          },
          {
            ledger: 6266440,
            tx: "c996dcdacc2475782af6b7aa142d4b1da4d8c54af3e770bf9efbf07835d0ba25",
            name: "admin_renounced",
            topics: [
              "GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5"
            ]
          }
        ]
      },
      {
        network: "testnet",
        address: "CARPYMPYEJSOVQHLQZKXEEUFDOXTGXPF2IGNR4Q626FPXKEFDUAFONJR",
        use: "the verifier of the pop run's own stack (contracts/warrant/evidence/testnet-pop.log, token CAUGUB5UEGBJD3AZTLT6F6VEN5E6FQC2LVRR7BDQKJO2YM4ZV4RIFHPG)",
        deployedBy: "GAOLQ5PHBWMVQALLP4BFF56O35UCCKL5IKXENT6LODMC2DPPV4GKCBPR",
        deploy: {
          tx: "eb65ba57342752285ce2599cdbb4cffc7118c178bb3bc2d4e9843b60192a82ac",
          ledger: 6276327,
          wasm: "f6ca9bcf48d84f421bb487f0b521e3b091c608a1077662423ec951eff239f628",
          args: {
            admin: "GAOLQ5PHBWMVQALLP4BFF56O35UCCKL5IKXENT6LODMC2DPPV4GKCBPR",
            manager: "GAOLQ5PHBWMVQALLP4BFF56O35UCCKL5IKXENT6LODMC2DPPV4GKCBPR"
          }
        },
        keys: [
          {
            circuit: 0,
            name: "register",
            tx: "230cb76e581c012e08d3d1cd3beb163552bc63fea74197a31d1d0ca0b6c90bd0",
            ledger: 6276328,
            sha256: "f994f89b761fac6905926971ab43a60928e39449dbabe934c32d3e13540c3f51"
          },
          {
            circuit: 1,
            name: "withdraw",
            tx: "ca483aa58262df03e7670bd7bf1cdd2dc08e020a475bb87c00d8909c870fc2cb",
            ledger: 6276329,
            sha256: "9af904154ad8a92861cb2064e499d777ef571a3144636f549263fe8f5a28af74"
          },
          {
            circuit: 2,
            name: "transfer",
            tx: "b271e7ce6c44e20d7195815fef30b965f81c5d58a0d45259e3ebd2508af426df",
            ledger: 6276330,
            sha256: "cd77164631a37072d9ef85413b63f12dbaf7720a7c9069afc07277b02932b963"
          },
          {
            circuit: 3,
            name: "spender_transfer",
            tx: "ba82d75d2cd58e8bf2652a1b3fe53b2889d42e6a2063e13ebff24f29e8bf0766",
            ledger: 6276331,
            sha256: "c979e925ba265e207dd0de919dc29577e270bf7f75340a487e0d1b6396394ddc"
          },
          {
            circuit: 4,
            name: "set_spender",
            tx: "5cbd9645787c39fccf5dbbe4ce45a3c3f07f595752228709ca08b46c1cf169cb",
            ledger: 6276332,
            sha256: "8e5fc7db817e6ba1a536f9b1f98bc75e64ce14e35f636d7f05ca22ed7a8fd656"
          }
        ],
        renounced: {
          manager: {
            tx: "e315fac71566af7ee6e6ec01a7bed0bb6366fd3ad8a2c9ce7804d6cccf8dbb21",
            ledger: 6276333
          },
          admin: {
            tx: "c6ca505917d5ee204057ab6cf40d3e7a14bf5c1694944d38bb43578cac9185eb",
            ledger: 6276334
          }
        },
        events: [
          {
            ledger: 6276327,
            tx: "eb65ba57342752285ce2599cdbb4cffc7118c178bb3bc2d4e9843b60192a82ac",
            name: "role_granted",
            topics: [
              "manager",
              "GAOLQ5PHBWMVQALLP4BFF56O35UCCKL5IKXENT6LODMC2DPPV4GKCBPR"
            ]
          },
          {
            ledger: 6276328,
            tx: "230cb76e581c012e08d3d1cd3beb163552bc63fea74197a31d1d0ca0b6c90bd0",
            name: "verification_key_registered",
            topics: [
              "0"
            ]
          },
          {
            ledger: 6276329,
            tx: "ca483aa58262df03e7670bd7bf1cdd2dc08e020a475bb87c00d8909c870fc2cb",
            name: "verification_key_registered",
            topics: [
              "1"
            ]
          },
          {
            ledger: 6276330,
            tx: "b271e7ce6c44e20d7195815fef30b965f81c5d58a0d45259e3ebd2508af426df",
            name: "verification_key_registered",
            topics: [
              "2"
            ]
          },
          {
            ledger: 6276331,
            tx: "ba82d75d2cd58e8bf2652a1b3fe53b2889d42e6a2063e13ebff24f29e8bf0766",
            name: "verification_key_registered",
            topics: [
              "3"
            ]
          },
          {
            ledger: 6276332,
            tx: "5cbd9645787c39fccf5dbbe4ce45a3c3f07f595752228709ca08b46c1cf169cb",
            name: "verification_key_registered",
            topics: [
              "4"
            ]
          },
          {
            ledger: 6276333,
            tx: "e315fac71566af7ee6e6ec01a7bed0bb6366fd3ad8a2c9ce7804d6cccf8dbb21",
            name: "role_revoked",
            topics: [
              "manager",
              "GAOLQ5PHBWMVQALLP4BFF56O35UCCKL5IKXENT6LODMC2DPPV4GKCBPR"
            ]
          },
          {
            ledger: 6276334,
            tx: "c6ca505917d5ee204057ab6cf40d3e7a14bf5c1694944d38bb43578cac9185eb",
            name: "admin_renounced",
            topics: [
              "GAOLQ5PHBWMVQALLP4BFF56O35UCCKL5IKXENT6LODMC2DPPV4GKCBPR"
            ]
          }
        ]
      },
      {
        network: "testnet",
        address: "CDAAY7YX2W5FAYFEBLJ27BH5VSYH3OEYNCYYXP5G7FST4AKJE4PDCZ6R",
        use: "the verifier of the pop-rfc9591 run's own stack (contracts/warrant/evidence/testnet-pop-rfc9591.log, token CASQE3K3UGDO7Z3PERLGIFSECVGPZQYJQI6F7W57PC6QY4BFZKENOBGD)",
        deployedBy: "GA5QVPEK2622NKRSOSWQY5BJCBUNK64VOJ24ZQHRU2XIX62J6RURFE5G",
        deploy: {
          tx: "cb6dbf590fae9a7ceac3463200313ec66d3e99a987105bb811ee0c260bc18bf2",
          ledger: 6286360,
          wasm: "f6ca9bcf48d84f421bb487f0b521e3b091c608a1077662423ec951eff239f628",
          args: {
            admin: "GA5QVPEK2622NKRSOSWQY5BJCBUNK64VOJ24ZQHRU2XIX62J6RURFE5G",
            manager: "GA5QVPEK2622NKRSOSWQY5BJCBUNK64VOJ24ZQHRU2XIX62J6RURFE5G"
          }
        },
        keys: [
          {
            circuit: 0,
            name: "register",
            tx: "af32a6ce755026e3fe0390dcdc703bb41bfb00d08695c9b6fe8686d1918df3d3",
            ledger: 6286361,
            sha256: "f994f89b761fac6905926971ab43a60928e39449dbabe934c32d3e13540c3f51"
          },
          {
            circuit: 1,
            name: "withdraw",
            tx: "41b6e97a41363d8d3f3538aaad0489cfc076ac23bac1c7fa74df05c6f750827b",
            ledger: 6286362,
            sha256: "9af904154ad8a92861cb2064e499d777ef571a3144636f549263fe8f5a28af74"
          },
          {
            circuit: 2,
            name: "transfer",
            tx: "db3352834a8f11779d453f8cbb2b6a26bf1f03f36ef5191aee90a42ae4719577",
            ledger: 6286363,
            sha256: "cd77164631a37072d9ef85413b63f12dbaf7720a7c9069afc07277b02932b963"
          },
          {
            circuit: 3,
            name: "spender_transfer",
            tx: "d830fa2ded111b35c3c48f0458d4b3c4e839477cc54a6241966ea880949ccb67",
            ledger: 6286364,
            sha256: "c979e925ba265e207dd0de919dc29577e270bf7f75340a487e0d1b6396394ddc"
          },
          {
            circuit: 4,
            name: "set_spender",
            tx: "d6e94995c962f3653291f37ba84d31a3996902bd83da057f617e07f765feff1d",
            ledger: 6286365,
            sha256: "8e5fc7db817e6ba1a536f9b1f98bc75e64ce14e35f636d7f05ca22ed7a8fd656"
          }
        ],
        renounced: {
          manager: {
            tx: "b6e17eff30bde3f2ad8cac72fc1b5e0247e769d8c6c34e7d79479ea816b915ec",
            ledger: 6286366
          },
          admin: {
            tx: "1da1122cc36f610fc5afb103ec37f2056cebf013a9c280828e377b051c4a2277",
            ledger: 6286367
          }
        },
        events: [
          {
            ledger: 6286360,
            tx: "cb6dbf590fae9a7ceac3463200313ec66d3e99a987105bb811ee0c260bc18bf2",
            name: "role_granted",
            topics: [
              "manager",
              "GA5QVPEK2622NKRSOSWQY5BJCBUNK64VOJ24ZQHRU2XIX62J6RURFE5G"
            ]
          },
          {
            ledger: 6286361,
            tx: "af32a6ce755026e3fe0390dcdc703bb41bfb00d08695c9b6fe8686d1918df3d3",
            name: "verification_key_registered",
            topics: [
              "0"
            ]
          },
          {
            ledger: 6286362,
            tx: "41b6e97a41363d8d3f3538aaad0489cfc076ac23bac1c7fa74df05c6f750827b",
            name: "verification_key_registered",
            topics: [
              "1"
            ]
          },
          {
            ledger: 6286363,
            tx: "db3352834a8f11779d453f8cbb2b6a26bf1f03f36ef5191aee90a42ae4719577",
            name: "verification_key_registered",
            topics: [
              "2"
            ]
          },
          {
            ledger: 6286364,
            tx: "d830fa2ded111b35c3c48f0458d4b3c4e839477cc54a6241966ea880949ccb67",
            name: "verification_key_registered",
            topics: [
              "3"
            ]
          },
          {
            ledger: 6286365,
            tx: "d6e94995c962f3653291f37ba84d31a3996902bd83da057f617e07f765feff1d",
            name: "verification_key_registered",
            topics: [
              "4"
            ]
          },
          {
            ledger: 6286366,
            tx: "b6e17eff30bde3f2ad8cac72fc1b5e0247e769d8c6c34e7d79479ea816b915ec",
            name: "role_revoked",
            topics: [
              "manager",
              "GA5QVPEK2622NKRSOSWQY5BJCBUNK64VOJ24ZQHRU2XIX62J6RURFE5G"
            ]
          },
          {
            ledger: 6286367,
            tx: "1da1122cc36f610fc5afb103ec37f2056cebf013a9c280828e377b051c4a2277",
            name: "admin_renounced",
            topics: [
              "GA5QVPEK2622NKRSOSWQY5BJCBUNK64VOJ24ZQHRU2XIX62J6RURFE5G"
            ]
          }
        ]
      },
      {
        network: "testnet",
        address: "CBZZ65BU3LNMPJUDBGM3UUAZLALKXHXVGDMYBTEHKNKRPJIA43TKFEL4",
        use: "the verifier of the pop-phase3 run's own stack (contracts/warrant/evidence/testnet-pop-phase3.log, token CDEG5MAMCSJINOKACGLWFX3S2VKKMWIUIYSQI7ZPVVPSLOJ4KL7A4UTC)",
        deployedBy: "GASWCNAVBC42ZTQ6KIHD7KAPFG3MUI6VMSYAMTLZTMK5XUUSECZG7PLB",
        deploy: {
          tx: "36fe423378811d32214ce0e5235ce39b62ff9fbac421da262633908af484fbf8",
          ledger: 6274561,
          wasm: "f6ca9bcf48d84f421bb487f0b521e3b091c608a1077662423ec951eff239f628",
          args: {
            admin: "GASWCNAVBC42ZTQ6KIHD7KAPFG3MUI6VMSYAMTLZTMK5XUUSECZG7PLB",
            manager: "GASWCNAVBC42ZTQ6KIHD7KAPFG3MUI6VMSYAMTLZTMK5XUUSECZG7PLB"
          }
        },
        keys: [
          {
            circuit: 0,
            name: "register",
            tx: "15986f6a366f95ba1a7278966bb2832e5893e160296f1ca637b5b815d3d1be1a",
            ledger: 6274562,
            sha256: "f994f89b761fac6905926971ab43a60928e39449dbabe934c32d3e13540c3f51"
          },
          {
            circuit: 1,
            name: "withdraw",
            tx: "c2c1c2396ab3c2a6c2abed90021431d0a36c5600ff8c4a925420c0e15d5a2a4b",
            ledger: 6274563,
            sha256: "9af904154ad8a92861cb2064e499d777ef571a3144636f549263fe8f5a28af74"
          },
          {
            circuit: 2,
            name: "transfer",
            tx: "7050467e39846a482a414cb8e43166877442512105983221f434dbceedf80e8f",
            ledger: 6274564,
            sha256: "cd77164631a37072d9ef85413b63f12dbaf7720a7c9069afc07277b02932b963"
          },
          {
            circuit: 3,
            name: "spender_transfer",
            tx: "b39326117ee6b32a2d6b3961b4d70d5490887e890758e194b12598eeebfb7aba",
            ledger: 6274565,
            sha256: "c979e925ba265e207dd0de919dc29577e270bf7f75340a487e0d1b6396394ddc"
          },
          {
            circuit: 4,
            name: "set_spender",
            tx: "da7c340bd9a494172b30f87e9e2ac7e85407736caa5fee11cb4290d4fcd4b19a",
            ledger: 6274566,
            sha256: "8e5fc7db817e6ba1a536f9b1f98bc75e64ce14e35f636d7f05ca22ed7a8fd656"
          }
        ],
        renounced: {
          manager: {
            tx: "e4e6cf9f7ca2d7faa7703fa95c8b6b599ad93f60412837e96f308a24afe8a9a6",
            ledger: 6274567
          },
          admin: {
            tx: "c97eecc4c3e9b052ebf0c0e18b43317f2b7ff8d4f110583de0b3459d35e18820",
            ledger: 6274568
          }
        },
        events: [
          {
            ledger: 6274561,
            tx: "36fe423378811d32214ce0e5235ce39b62ff9fbac421da262633908af484fbf8",
            name: "role_granted",
            topics: [
              "manager",
              "GASWCNAVBC42ZTQ6KIHD7KAPFG3MUI6VMSYAMTLZTMK5XUUSECZG7PLB"
            ]
          },
          {
            ledger: 6274562,
            tx: "15986f6a366f95ba1a7278966bb2832e5893e160296f1ca637b5b815d3d1be1a",
            name: "verification_key_registered",
            topics: [
              "0"
            ]
          },
          {
            ledger: 6274563,
            tx: "c2c1c2396ab3c2a6c2abed90021431d0a36c5600ff8c4a925420c0e15d5a2a4b",
            name: "verification_key_registered",
            topics: [
              "1"
            ]
          },
          {
            ledger: 6274564,
            tx: "7050467e39846a482a414cb8e43166877442512105983221f434dbceedf80e8f",
            name: "verification_key_registered",
            topics: [
              "2"
            ]
          },
          {
            ledger: 6274565,
            tx: "b39326117ee6b32a2d6b3961b4d70d5490887e890758e194b12598eeebfb7aba",
            name: "verification_key_registered",
            topics: [
              "3"
            ]
          },
          {
            ledger: 6274566,
            tx: "da7c340bd9a494172b30f87e9e2ac7e85407736caa5fee11cb4290d4fcd4b19a",
            name: "verification_key_registered",
            topics: [
              "4"
            ]
          },
          {
            ledger: 6274567,
            tx: "e4e6cf9f7ca2d7faa7703fa95c8b6b599ad93f60412837e96f308a24afe8a9a6",
            name: "role_revoked",
            topics: [
              "manager",
              "GASWCNAVBC42ZTQ6KIHD7KAPFG3MUI6VMSYAMTLZTMK5XUUSECZG7PLB"
            ]
          },
          {
            ledger: 6274568,
            tx: "c97eecc4c3e9b052ebf0c0e18b43317f2b7ff8d4f110583de0b3459d35e18820",
            name: "admin_renounced",
            topics: [
              "GASWCNAVBC42ZTQ6KIHD7KAPFG3MUI6VMSYAMTLZTMK5XUUSECZG7PLB"
            ]
          }
        ]
      }
    ]
  };

  // deployments/warrant-wasm.json
  var warrant_wasm_default = {
    what: "Every contract wasm we deployed, pinned to the commit it was built from. CI rebuilds each pin with `stellar contract build` from `git archive <commit>` and compares the SHA-256 (scripts/check-wasm-pins.mjs). Add a pin for every new deployment.",
    toolchain: "rustc 1.100.1, target wasm32v1-none; stellar-cli as recorded per pin",
    pins: [
      {
        name: "warrant-skeleton",
        role: "gate",
        commit: "60c8019df0211f54ce74ce5b90d9beaa403a5259",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "d2444136fff4f37c5adcce48010320c2b49e75022ed69bafd9cd13c0cdd69d8b",
        bytes: 14958,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CDQSZRJLUIHVSVQPTXSKE6BVWEVHGKHPEB5B37NDQFN24EHPIUO4MDYY"],
        note: "Gate skeleton (npm run gate:warrant). Hash read back from testnet on 2026-12-15."
      },
      {
        name: "warrant-proof-bench",
        role: "bench",
        commit: "2658744c67e7ae69a64260d43f7b7e3c477cfa88",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "00180c9a235e9fc74ed9d141bdcbf26243a8ac730d95dddb0f9331285cc7bdaa",
        bytes: 16944,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CA3GHMIO2ZXWSPHYXCSAW5KX27WZYAFWIAOIWCFDKG62ZFFLZH42UXUH"],
        note: "Stateless instance for proof-check costs (npm run gate:proof-costs); build log gate/logs/5b-warrant-build.log."
      },
      {
        name: "warrant-cycle-1",
        role: "instance",
        supersededBy: "warrant-phase4",
        lacks: "the fixes of the internal review (docs/INTERNAL_REVIEW.md): dkg_timeout, blame of a silent signer in pop_restart, votes of suspended guardians not counted, low-order X25519 keys refused, ShareRevealed; and every feature of the phases after it",
        commit: "153b7688cb8c535b45c186fabc93207ab1b09846",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "eef33ea7ccdb876be45b8d78b7cbbb285faf74151ab37109a2f4036fce803039",
        bytes: 53097,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CA6DZGWFBRY36APSBB7SYZJY2M2ZKQEC26CGB2EFY4OH7LTG3PGSDPMQ"],
        note: "First full cycle (npm run gate:cycle); gate/logs/7-warrant-cycle.log."
      },
      {
        name: "warrant-cycle-2",
        role: "instance",
        supersededBy: "warrant-phase4",
        lacks: "the fixes of the internal review (docs/INTERNAL_REVIEW.md): dkg_timeout, blame of a silent signer in pop_restart, votes of suspended guardians not counted, low-order X25519 keys refused, ShareRevealed; and every feature of the phases after it",
        commit: "a20133f923e78f8f150aa1179671be76d52fac66",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "7b53113901c88d7514cd7c92a3801deb8e81164e1bbe68bc0f277072d95eabc2",
        bytes: 53128,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CAN3VAOH5HXDZZVJRDNJLRWC3G6THOFPAULBQTFYJYUKEGF75KP36TLF", "CA5DGMUEXROFKU52SPAPXDVHXDPEBXM6EJW27MWNCZGIHNLB6P5WNFFN"],
        note: "Second full cycle (npm run gate:cycle); gate/deployments/testnet-cycle.json. The contract source is unchanged since this commit; the same wasm was deployed by npm run operator in the guardian command run (npm run test:e2e), gate/deployments/testnet-guardian-e2e.json."
      },
      {
        name: "warrant-phase2",
        role: "instance",
        supersededBy: "warrant-phase4",
        lacks: "the fixes of the internal review (docs/INTERNAL_REVIEW.md): dkg_timeout, blame of a silent signer in pop_restart, votes of suspended guardians not counted, low-order X25519 keys refused, ShareRevealed; and the phase 3 changes (threshold proof of possession, verifiable DKG blame, storage lifetimes per instance)",
        commit: "cec059a2d14708ebb6493cc3e95e179ef35912ca",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "cde12b2eacc37868ae4a33d21f728cc993bb83625f572735e1415f41efe62623",
        bytes: 63077,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC"],
        note: "Extension requested by the authority, challenge_item with GLV, sunsets refused by new instances. Phase 2 test instance (auditor id 13): contracts/warrant/evidence/testnet-phase2.json. Its recorded demo (instance CDS7SK34B43VMABOLIOEKWRJ4CC5Z4ZVLBXTMJ5QPG3RW2KS6BN35ZSQ) is in fixtures/demo at commit 251e26f; since phase 3, npm run demo deploys warrant-phase3."
      },
      {
        name: "warrant-phase3",
        role: "instance",
        supersededBy: "warrant-phase4",
        lacks: "the fixes of the internal review (docs/INTERNAL_REVIEW.md): dkg_timeout, blame of a silent signer in pop_restart, votes of suspended guardians not counted, low-order X25519 keys refused, ShareRevealed",
        commit: "e48f51cd3ec0daacfe9cc52497405e88974c1f6a",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "255e29956efe2322f34d4284af3f49276207ab3b9bdf4fc0e1d02d3fb7308438",
        bytes: 84933,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CDL4NEF3YPGJB3T6IIATMAWTJMKKNCTY6H6I4SFGFVTEG53XZ3FKLGXQ", "CAPHWCUSJBL4BNQVIHWWUEF2B4KIU3VVFQQSNZXDSKYGNA2RLAC2TXBW", "CAWNY2Q3EYZ4LGOGQVPYUIP4H4T5JSL556DSKX65BBGBESE445Z6GNFV"],
        popBinding: "v1",
        note: "Threshold proof of possession for the #983 registry (bound mode), verifiable DKG blame, storage lifetimes per instance, no sunset. The first contract is the npm run demo:pop instance (bound to the #983 registry CBU6XIRXLI444I5REDF7LCJBHAW32C3CIWB3XGGJVUU4CMDCZFYQHXYH), the second a V080 instance deployed only to measure the deploy cost (both in contracts/warrant/evidence/testnet-pop-phase3.json), the third a full npm run demo on this build (10 steps, 25 facts ok and the 2 expected warnings, evidence package ACCEPTED). Its npm run demo -- --full run (instance CDDFHVSCXTJGKJ5TV2CL3FJGGQEWSYRTGFTMBBF2VEK2RHUDOFWEKOJ5, 28 facts: 26 ok and the 2 expected warnings, ACCEPTED) is in fixtures/demo at commit 58b242e; since phase 4, npm run demo deploys warrant-phase4."
      },
      {
        name: "warrant-phase4",
        role: "instance",
        commit: "ed0f3bf43973ee8f8f0c4b3182c54bbb88d7887f",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "a165917f1c39594b6aa1a4d1b2fbd260b37e1bc09d4dbb7babd01101fde5306e",
        bytes: 89194,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT", "CC7GFYBO5X7FABCQX3SANOZJLTLEV23VCH7O3ZADV4QGXHI65XXXZJ63", "CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW"],
        popBinding: "v1",
        note: "The phase 3 build with the fixes of the internal review (docs/INTERNAL_REVIEW.md): dkg_timeout, blame of a silent signer in pop_restart, votes of suspended guardians not counted, low-order X25519 keys refused, ShareRevealed. Rebuilt from git archive of this commit with the same hash. The first contract is the npm run demo:pop instance (bound to the #983 registry CCJTDHO3VZ6MXF7L3DZCOCDX7GABC73BGSZBB3MARMPWJSNP6B7VSWSV), the second a V080 instance deployed only to measure the deploy cost (both in contracts/warrant/evidence/testnet-pop.json), the third the npm run demo -- --full run recorded in fixtures/demo (28 facts: 26 ok and the 2 expected warnings, ACCEPTED). Until warrant-rfc9591, npm run demo, npm run doctor and npm run operator -- deploy deployed this build from wasm/warrant/; npm run operator -- deploy --wasm wasm/warrant/warrant-a165917f.wasm still does.",
        supersededBy: "warrant-dec18",
        lacks: "the fixes of the reviews of Dec 17 and Dec 18 in the contract: a key that one guardian could compute alone from the shares revealed in answer to complaints is refused (dkg_failed, review of Dec 17); silence in the proof of possession keeps a signer out of the next session only, and a wrong partial stays on record in PopState.faulted (audit of Dec 18, C1); a guardian that has not voted joins an approved warrant until two guardians delivered, two deliveries serve a warrant, and warrant_late names the approvers that never delivered (C2); dkg_timeout disqualifies every silent guardian at once (C3); publish_delivery takes a bundle up to MAX_BUNDLE_ITEMS and checks it item by item (C5); and the redistribution of the shares with the same key, with an event for every redistribution vote (reshare_vote), and no RESHARE_COOLDOWN for a proposal that a pending warrant held"
      },
      {
        name: "warrant-rfc9591",
        role: "instance",
        commit: "9bf33ffe1c6a897959fa6ee918e4abb05924e71d",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "088fd0054f916a82dfc1528abd29fbfae8daa8d65dc0b5fea411791745c4e208",
        bytes: 90320,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CANLSU7QNENSVI3XRHEHPQOCLBGB4FWZXYX2WMZ2XOTRQHDZ2QLXZMPQ", "CA272R7J33WYUKMEDFUHY4ZQK36XF7ZSM3X7CJIXFX7EZPNKR3KSJMOI", "CDHOTIGSIWEIR6DKYYEJYCCKBAKCMZK4Y3XTAYQUOXPEDUNKPDWPOPVF"],
        popBinding: "rfc9591",
        note: "The warrant-phase4 build with the binding factors of RFC 9591 (section 4.4) in the threshold proof of possession, full size instead of 128 bits, and lib.rs split into modules (dkg, pop, warrants, trail) with no other change of behavior. The first contract is the npm run demo:pop instance (contracts/warrant/evidence/testnet-pop-rfc9591.json), the second the three guardian processes of packages/guardian/test/e2e/pop.e2e.ts (testnet-pop-guardians-rfc9591.json), the third the commands of both guardian guides in Portuguese, from init to the published trail (testnet-guide-cycle-rfc9591.json). Until warrant-dec18, npm run demo, npm run doctor and npm run operator -- deploy deployed this build from wasm/warrant/.",
        supersededBy: "warrant-dec18",
        lacks: "the fixes of the reviews of Dec 17 and Dec 18 in the contract: a key that one guardian could compute alone from the shares revealed in answer to complaints is refused (dkg_failed, review of Dec 17); silence in the proof of possession keeps a signer out of the next session only, and a wrong partial stays on record in PopState.faulted (audit of Dec 18, C1); a guardian that has not voted joins an approved warrant until two guardians delivered, two deliveries serve a warrant, and warrant_late names the approvers that never delivered (C2); dkg_timeout disqualifies every silent guardian at once (C3); publish_delivery takes a bundle up to MAX_BUNDLE_ITEMS and checks it item by item (C5); and the redistribution of the shares with the same key, with an event for every redistribution vote (reshare_vote), and no RESHARE_COOLDOWN for a proposal that a pending warrant held"
      },
      {
        name: "warrant-reshare",
        role: "instance",
        supersededBy: "warrant-dec18",
        lacks: "the fixes of the reviews of Dec 17 and Dec 18 in the contract: a key that one guardian could compute alone from the shares revealed in answer to complaints is refused (dkg_failed, review of Dec 17); silence in the proof of possession keeps a signer out of the next session only, and a wrong partial stays on record in PopState.faulted (audit of Dec 18, C1); a guardian that has not voted joins an approved warrant until two guardians delivered, two deliveries serve a warrant, and warrant_late names the approvers that never delivered (C2); dkg_timeout disqualifies every silent guardian at once (C3); publish_delivery takes a bundle up to MAX_BUNDLE_ITEMS and checks it item by item (C5); and, in the redistribution, an event for every redistribution vote (reshare_vote), and no RESHARE_COOLDOWN for a proposal that a pending warrant held",
        commit: "ae406d7eb38a10093ed171889aafffe9d22a7959",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "36a86125cd2ed18c6ccacd84df038fdeac3d9ebc290f606a1e725be09f7a477a",
        bytes: 114573,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CBDJIMI5VROWOYCUO4O3LXUXC53TD5ADGGWRULPT7D3FCAHZWI2UZVP7"],
        popBinding: "rfc9591",
        note: "The first build with the redistribution of the shares (branch f10-reshare): the local build that packages/guardian/test/e2e/reshare.ts deployed on Dec 18 for contracts/warrant/evidence/testnet-reshare.json, not pinned then (the evidence says so). Rebuilt on Dec 20 from git archive of this commit with rustc 1.100.1 and stellar-cli 30.0.1: the same hash, and the same as the wasm the contract runs on testnet (stellar contract fetch)."
      },
      {
        name: "warrant-dec18",
        role: "instance",
        supersededBy: "warrant-dec20",
        lacks: "the fixes of the verification of Dec 20 in the contract: a guardian that has not voted joins an approved warrant until it expires, also after two deliveries, so a junk delivery from the first voter does not keep the warrant from being served (verification of Dec 20, N1); a second redistribution approval that a pending warrant holds is marked on the proposal (Reshare.held, the reshare_held event), vote_reshare returns whether it counted, and only such a proposal spares its proposer RESHARE_COOLDOWN (N2); and vote_reshare names the cards it approves (cards_hash) and is refused for any other cards (CardsMismatch, 76)",
        commit: "fd93135e4311e846aecca17b6d95d5a77ef8c035",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "01ec874a029f5d400e4187913d916d55e6c813a35456357c7445141bdd44abe4",
        bytes: 117890,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CDQMVWYQCDACMVXZO2RMDCGYVEZAJCLQA5L7ASRFA22AWN2KW2JNU7YW", "CBXHHPQKYB63DKMTTORBULL4TCRIYJPGMGG7UOK6RBN23UGNPR4R3HZH", "CCWK5AW5DHHPDXH2F34D5V4GA7IWIOJX2OPYSTAVTZBG6JTSBV4EVXTK", "CBCOLN72LMN356VRRTLCJ6GOTVJKFYEJWU4UXC7GURJT76TENNXRDGCW", "CBWYT4Q5KBRLVVYYIQKRBMKGXMIG4CTKAM6OQSG3GXPWMNLKOEKRKMV4", "CDXGF776ZPWNQEXSA2WJSO5DCGFZSAI6C7QVTDWT2NBVMHWWVKA6UOOH"],
        popBinding: "rfc9591",
        note: "The contract of warrant-rfc9591 with the redistribution of the shares with the same key and the fixes of the reviews of Dec 17 and Dec 18: a key that one guardian could compute alone from the shares revealed in answer to complaints is refused (dkg_failed, review of Dec 17); silence in the proof of possession keeps a signer out of the next session only, and a wrong partial stays on record in PopState.faulted (audit of Dec 18, C1); a guardian that has not voted joins an approved warrant until two guardians delivered, two deliveries serve a warrant, and warrant_late names the approvers that never delivered (C2); dkg_timeout disqualifies every silent guardian at once (C3); publish_delivery takes a bundle up to MAX_BUNDLE_ITEMS and checks it item by item (C5); and an event for every redistribution vote (reshare_vote), and no RESHARE_COOLDOWN for a proposal that a pending warrant held. Built twice from git archive of this commit, in two folders, with rustc 1.100.1 (wasm32v1-none) and stellar-cli 30.0.1: the same hash both times. The first contract is the three guardian processes of packages/guardian/test/e2e/pop.e2e.ts (contracts/warrant/evidence/testnet-pop-guardians-dec18.json); the second the live npm run demo -- --fresh --full (recorded in fixtures/demo until the warrant-dec20 demo replaced it; its run record is contracts/warrant/evidence/testnet-demo-live-dec18.json, from commit 053ebf2); the third the redistribution of packages/guardian/test/e2e/reshare.ts (contracts/warrant/evidence/testnet-reshare-dec18.json); the fourth the complaint of npm run dkg-failures -- complaint (contracts/warrant/evidence/testnet-dkg-complaint-dec18.json); the fifth and sixth instances T and R of npm run dkg-failures -- setup (contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec18.json), whose finish runs once both one-day windows closed. npm run demo, npm run doctor and npm run operator -- deploy deploy this build from wasm/warrant/."
      },
      {
        name: "warrant-dec20",
        role: "instance",
        commit: "892ad3b98304b891a829207dd5eeec6608b63d3f",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "a5717a3635d6e7a557902ba7db95d5293c50e7622ebeca2cb332845fc6d5a880",
        bytes: 119638,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CD6CRFCHYCZ7RZQJD5GC3PI454XG372UR3RYSSWCCTAFNTFCXM2JRRBK", "CBAB4GGTDGZOZB4IL6H2KJSLMTGANRE63BEZHMPY7SB76IRACVLRRHUU", "CCUFKFGS54WUQPI6SELBASTU75HXRBUU3IM7O3FVRNXV4JO55NQNZ25A", "CAEXZCEK3N6LSLR4NU3VPFDXWDEYD5MAL553S2CDB7HTSVLRQWSGHLMU", "CDSJNC4N2YXKYRY7CKSC5J472XKIXQ4B6SW4R2HJ3SK2U2GW6YMRJ55Q", "CBQHVVA62UN5WP4BGQVYJ3RCEMDJGF6E2WOXPBP7IEFCSMHCS6SHKVEE", "CAKE7VMJXFQOQJYHXGU4ICI7NWP6HHRTBYXSYO2XGW22BTQNZD6EZVK5", "CDNW2TJW7ML4FDCEJV5223DEJMJ5CM4J2G4T2JEU2VRFVUS2DA55PPF5", "CDDGXVDYNTC35KTL4EIX2WAN7YO4V3PT7YH74QZRWWNKE2RY6PYHYWVU", "CBGXXY7MPUQGP4NRSAMT2FUYLYK6DF6WW44ZJG7W2N553IKEWOGFLC2Z", "CC4RTSSTJIQ2LXXJAB3YBPUPIDFVG2TKT7GRRX3SHPPQR433HVNMRXKQ", "CAFQOGPQKTZZAIHSIFAVLP3PVNNZRDN3UUVXEIYNZN2PDPDDXNOQLRN4", "CBKEBEFBST7EUXEHB7LH2KEBD562YTZMGDB6NYI2EAGVFNX5LWNZ2NBQ", "CAN5N2NQ2PRRLRYGJHPOQ3RXD4P2FMJVHSRKZFS52NRCCHTXV7RURGKF", "CAZGCHWEPMA6OCZCUJSAEUNOMCYKCBVIUIBOWWRSFFVPTY3YWYDCKCEI", "CC4Z5TPJCELRBRNVXBUAVAFORL2EPVYGRFVQQKACGZBAHG2G4UJAFV3X", "CDZVGVVC4FDV5UMDJYEV6I6DZNV2DF7AKRERYXA7AW6Q25RRNLMNNBKU", "CDCL4I34BJ4AG3ZLMRTJS4LT2WW3IOIGSFKOWHEVKBF33GQMVFBBP2TP", "CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX", "CCCHTUASTELEJZ57LYSBAZFKOGPQCVA7CYC5DHLGEAANCTUPGRSBOSMO", "CBUCLHFYP3X263RQBT3HLCZ3L6NFJBO4YMA2V4NZPIEWDBXTXYU6MGRD", "CAWHKSHJI42CXJVA2SDGBJ2CBIMEX7TXJKD7BPMZE2HW7E67MGSY3Q7Y"],
        popBinding: "rfc9591",
        note: "The contract of warrant-dec18 with the fixes of the verification of Dec 20: a guardian that has not voted joins an approved warrant until it expires, also after two deliveries, so a junk delivery from the first voter does not keep the warrant from being served (verification of Dec 20, N1); a second redistribution approval that a pending warrant holds is marked on the proposal (Reshare.held, the reshare_held event), vote_reshare returns whether it counted, and only such a proposal spares its proposer RESHARE_COOLDOWN (N2); and vote_reshare names the cards it approves (cards_hash) and is refused for any other cards (CardsMismatch, 76). Built twice from git archive of this commit, in two folders, with rustc 1.100.1 (wasm32v1-none) and stellar-cli 30.0.1: the same hash both times. npm run demo, npm run doctor and npm run operator -- deploy deploy this build from wasm/warrant/. The first six contracts are the runs of the morning of Dec 20, with the guardian client before round 3 of the verification of Dec 20: the three guardian processes of packages/guardian/test/e2e/pop.e2e.ts (contracts/warrant/evidence/testnet-pop-guardians-dec20-first.json), the live npm run demo -- --fresh --full (contracts/warrant/evidence/testnet-demo-live-dec20-first.json, its run record, which fixtures/demo held until the final run), the redistribution of packages/guardian/test/e2e/reshare.ts (contracts/warrant/evidence/testnet-reshare-dec20-first.json), the complaint of npm run dkg-failures -- complaint (contracts/warrant/evidence/testnet-dkg-complaint-dec20-first.json), and instances T and R of npm run dkg-failures -- setup (contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20-first.json). The next six are the same runs with the client of round 3 (14967a4), kept as records under -dec20-second: contracts/warrant/evidence/testnet-pop-guardians-dec20-second.json, contracts/warrant/evidence/testnet-demo-live-dec20-second.json (the run record, which fixtures/demo held until the last run), contracts/warrant/evidence/testnet-reshare-dec20-second.json, contracts/warrant/evidence/testnet-dkg-complaint-dec20-second.json and instances T and R of contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20-second.json. The last six are the same runs with the final client (e4424f7: round 3 with update-guardians keeping previousGuardians, approve and extend voting only what a screen showed, and a complaint signed in an authorization entry counted as signed): contracts/warrant/evidence/testnet-pop-guardians-dec20.json, fixtures/demo, contracts/warrant/evidence/testnet-reshare-dec20.json, contracts/warrant/evidence/testnet-dkg-complaint-dec20.json and instances T and R of contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20.json, whose finish ran on Dec 22, 2026 (contracts/warrant/evidence/testnet-dkg-deadlines-dec20.json). The next contract is the reference instance that reference/testnet.json names since Dec 22: three people made its key, each on their own computer (contracts/warrant/evidence/testnet-reference-ceremony-dec22.json). The last three are the runs of Dec 27: joint accounts (npm run demo:joint, reference/joint-testnet.json), the joint authority's commands in separate processes (npm run demo:joint -- --separate, the separate part of the same record) and the attacks (npm run attacks, contracts/warrant/evidence/testnet-attacks-dec20.json)."
      },
      {
        name: "warrant-dec27",
        role: "instance",
        commit: "7ae7beca8237c8e4fef7fb9c121ebb21a36071a8",
        crate: "contracts/warrant",
        artifact: "target/wasm32v1-none/release/warrant.wasm",
        sha256: "6420e59cbe97a02e0437ac691eb31741609414b6c6ed62abff50ecd558fca6be",
        bytes: 129528,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CCYSFRUHWMO5GJ7ADFNJI6FDG4NRHI7WXF7P5SSZVYZYE7B3YU3P5E2Z", "CDMBVEJWLMI4U4CDWL5VUREZVIU2X42JTLNHKCIKPTJANAHROZTYNK5B", "CBQ47E7RIHAG2JBL6YA6RVQ2OSDA62CK4BZNX3ACBDUX4QCPD3BIEGIT", "CC7W7T7SK2BCPSHUEXR57XHRMWQCTNNRNJ5QFZNVBO3NTPNGV77G3IZE", "CCFOOMWAZMOJJWK3ITT7EL6LVHENKURO7EBPOFEZIXSU5E6NAU2UYDTC", "CAD6Q5BEJDAHXAETHD4QOITA4I3T7XL2CRFHRVNW7PNLH3PRPEHD3YSM"],
        popBinding: "rfc9591",
        note: "The contract of warrant-dec20 plus checked deliveries (contracts/warrant/src/checked.rs): open_checked_warrant, deliver_item, challenge_point and their reads. The contract verifies every guardian's part when it is posted, over blinded points that show neither the transfers nor how many, refuses a part once the scope is revealed, and lists as partial a guardian with only some of its parts in. Every function of warrant-dec20 is there with the same arguments; what status returns and the event warrant_late gained the field partial, and deliver refuses a checked warrant. warrant-dec20 stays a current build: it checks the parts once they are published. Built twice from git archive of this commit, in two folders, with rustc 1.100.1 and stellar-cli 30.0.1: the same hash. The last two contracts are the public run on three machines (.github/workflows/machines.yml, reference/machines-testnet.json) and the attacks (npm run attacks, contracts/warrant/evidence/testnet-attacks.json)."
      },
      {
        name: "grumpkin-bench",
        commit: "0e548d1621d9a53b822361fd8ac75ce2c6670c38",
        crate: "contracts/grumpkin-bench",
        artifact: "target/wasm32v1-none/release/grumpkin_bench.wasm",
        sha256: "b9c4f0fd26f989527c2a30dd63073791d7e674682bb49aeade9c31c1f15c9b51",
        bytes: 6625,
        stellarCli: "30.0.1",
        network: "testnet",
        contracts: ["CDNZA6TCYLWPUV72MAKCQNBUM6ZX3WW6SVZOJGGQCR5NPH65U4CXVHBW"],
        note: "Cost bench with OpenZeppelin v0.8.0 arithmetic (npm run gate:bench); build log gate/logs/5-grumpkin-bench-build.log."
      }
    ]
  };

  // site/src/recheck.ts
  var PAGE_PINS = warrant_wasm_default.pins.filter((p) => p.crate === "contracts/warrant").map((p) => ({ sha256: p.sha256, name: p.name, commit: p.commit, ...p.role ? { role: p.role } : {}, ...p.supersededBy ? { supersededBy: p.supersededBy } : {}, ...p.lacks ? { lacks: p.lacks } : {} }));
  var PAGE_TOKEN_PINS = {
    tokenWasm: [confidential_token_default.code.tokenWasm],
    verifierWasm: [confidential_token_default.code.verifierWasm],
    verificationKeys: { ...confidential_token_default.code.verificationKeys },
    verifiers: confidential_token_default.verifiers.filter((v) => v.network === "testnet").map((v) => v.address)
  };
  var notAsked = (l) => l.verdict === "unchecked" && /^refused parts after ledger \d+ were NOT looked for/.test(l.text);
  function checkGroups(s2, pinned) {
    return [
      { title: "Guardians, key creation, registry", lines: setupChecks(s2, pinned && pinned.length > 0 ? pinned : PAGE_PINS, PAGE_TOKEN_PINS) },
      ...s2.warrants.map((w) => ({ title: `Warrant ${w.id}`, lines: warrantChecks(s2, w.id, PAGE_TOKEN_PINS) }))
    ];
  }

  // packages/tools/src/registry-access.ts
  var REGISTRY_BUILDS = {
    b8b247677b7d8148a4f82fabebf787eb0a43f995373adb6cc6e9d3564952c137: "v0.8.0",
    "26551acce3d4dfcbe8273dcb8a00867d141e954ba14e21d461d64d6430af5185": "#983"
  };
  var registryPortAt = (server) => ({
    call: async (contract, fn, args) => scValToNative(await simulateRead(contract, fn, args, server())),
    contract: async (id) => {
      const c = await readContractInstance(server(), id);
      const config = c.storage.get("Config");
      const v = config ? scValToNative(config) : null;
      return { wasm: wasmOf(c.executable), registry: typeof v?.registry === "string" ? v.registry : null, auditorId: typeof v?.auditor_id === "number" ? v.auditor_id : null };
    }
  });
  var liveRegistryPort = registryPortAt(() => rpcServer());
  async function readBound(registry, auditorId, port) {
    try {
      return await port.call(registry, "get_auditor", [u32(auditorId)]) ?? null;
    } catch (err) {
      if (!(err instanceof ContractError || err instanceof SimulationError)) throw err;
      return null;
    }
  }
  async function readRegistryAccess(registry, auditorId, port = liveRegistryPort) {
    const role = (name) => xdr.ScVal.scvSymbol(name);
    const members = async (name) => {
      const n2 = Number(await port.call(registry, "get_role_member_count", [role(name)]));
      if (!Number.isSafeInteger(n2) || n2 < 0) throw new Error(`the registry gave no number of holders of ${name}`);
      const out = [];
      for (let i = 0; i < n2; i += 1) out.push(String(await port.call(registry, "get_role_member", [role(name), u32(i)])));
      return out;
    };
    const { wasm } = await port.contract(registry);
    const admin = await port.call(registry, "get_admin", []);
    const managers = await members("manager");
    const over = await port.call(registry, "get_role_admin", [role("manager")]);
    const granters = over ? await members(over) : [];
    const bound = wasm !== null && REGISTRY_BUILDS[wasm] === "#983" ? await readBound(registry, auditorId, port) : null;
    const contracts = {};
    for (const id of /* @__PURE__ */ new Set([admin, ...managers, ...granters])) if (id?.startsWith("C")) contracts[id] = await port.contract(id);
    return { registry, auditorId, wasm, admin: admin ?? null, managers, roleAdmin: over ?? null, granters, bound, contracts };
  }
  var list = (xs) => xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;
  function registryAccessLines(a, contract, builds, label = "") {
    const at2 = label ? `${label}: ` : "";
    const id = a.auditorId;
    const build = a.wasm === null ? void 0 : REGISTRY_BUILDS[a.wasm];
    if (!build) return [{ verdict: "unchecked", text: `${at2}who can replace the registry's key was NOT checked: the registry ${a.registry} runs ${a.wasm === null ? "no plain Wasm" : `wasm ${a.wasm}`}, not a build whose roles are known here` }];
    if (a.bound !== null) {
      return [
        a.bound === contract ? { verdict: "ok", text: `${at2}nobody but the quorum's contract can replace the key of auditor id ${id}: the #983 registry bound the id to it, for good, and takes a key for it from no manager and no admin` } : { verdict: "fail", text: `${at2}the registry bound auditor id ${id} to ${a.bound}, not to the quorum's contract ${contract}: only that address can replace its key` }
      ];
    }
    const how = build === "#983" ? `bind auditor id ${id}, which is not bound yet, to an address of its choice` : `replace the registry's key of auditor id ${id}`;
    const lines = [];
    const powers = /* @__PURE__ */ new Map();
    const add = (who, what) => powers.set(who, [...powers.get(who) ?? [], what]);
    if (a.admin !== null) add(a.admin, "the registry's admin, which grants the manager role");
    for (const g of a.granters) add(g, "a holder of the role that grants manager");
    for (const m of a.managers) add(m, "a manager");
    powers.delete(contract);
    const own2 = [];
    for (const [who, what] of powers) {
      const c = a.contracts[who];
      if (c && c.wasm !== null && builds.has(c.wasm) && c.registry !== null && c.auditorId !== null && (c.registry !== a.registry || c.auditorId !== id)) {
        own2.push(c.auditorId);
        continue;
      }
      lines.push({
        verdict: "warn",
        text: c ? `${at2}the contract ${who} is ${list(what)}, and nothing here shows that its code cannot ${how}` : `${at2}the account ${who} can still ${how} without the quorum: it is ${list(what)}. Transfers made after that would be encrypted to a key of its choice; those already made stay under the quorum's key`
      });
    }
    if (a.roleAdmin) lines.push({ verdict: "warn", text: `${at2}the registry lets the holders of the role ${a.roleAdmin} grant the manager role (set_role_admin), with or without an admin: whoever holds it, or comes to hold it through a role that administers it in turn, can ${how} without the quorum` });
    if (a.roleAdmin === void 0) lines.push({ verdict: "unchecked", text: `${at2}whether a role of the registry grants the manager role was NOT checked: this record does not say` });
    if (own2.length) lines.push({ verdict: "info", text: `${at2}${own2.length} other ${own2.length === 1 ? "contract holds" : "contracts hold"} the manager role and cannot replace this key: each runs a Countersign build of this repository, which writes only its own auditor id (${[...new Set(own2)].sort((x, y) => x - y).join(", ")})` });
    if (!lines.some((l) => l.verdict !== "info")) lines.unshift({ verdict: "ok", text: `${at2}nobody but the quorum's contract can replace the registry's key of auditor id ${id}: the registry has no admin, no account holds a role that writes it, and no role grants that one` });
    return lines;
  }
  var readAccessOf = async (contract, port = liveRegistryPort) => {
    const c = await port.contract(contract);
    if (c.registry === null || c.auditorId === null) throw new Error(`the registry and the auditor id in the configuration of ${contract} could not be read`);
    return readRegistryAccess(c.registry, c.auditorId, port);
  };
  async function registryLines(where, builds, read = (c) => readAccessOf(c)) {
    try {
      return registryAccessLines(await read(where.contract), where.contract, builds, where.label);
    } catch (err) {
      return [{ verdict: "unchecked", text: `${where.label ? `${where.label}: ` : ""}who can replace the registry's key was NOT checked: ${errorMessage(err)}` }];
    }
  }

  // site/src/registry.ts
  var own = (v) => typeof v.toXDR === "function" ? decodeScVal(v.toXDR("base64")) : v;
  function isConfig(k) {
    const v = toNative(k);
    return v === "Config" || Array.isArray(v) && v.length === 1 && v[0] === "Config";
  }
  function registryPort(rpc) {
    return {
      call: async (contract, fn, args) => {
        try {
          return await simulateRead2(rpc, contract, fn, args.map(own));
        } catch (err) {
          if (err instanceof ContractFailure) throw new ContractError(err.code, fn);
          if (err instanceof HostFailure) throw new SimulationError(err.message);
          throw err;
        }
      },
      contract: async (id) => {
        const e = (await rpc("getLedgerEntries", { keys: [contractInstanceKey(id)] })).entries?.[0];
        if (!e) return { wasm: null, registry: null, auditorId: null };
        const wasm = wasmOf(executableOf(fromBase64(e.xdr), decodeStrKey(id).payload));
        if (wasm === null || wasm === NOT_PLAIN_WASM) return { wasm, registry: null, auditorId: null };
        const { val } = decodeContractData(e.xdr);
        const config = val.t === "instance" ? val.storage?.find((x) => isConfig(x.key)) : void 0;
        const v = config ? toNative(config.val) : null;
        return { wasm, registry: typeof v?.registry === "string" ? v.registry : null, auditorId: typeof v?.auditor_id === "number" ? v.auditor_id : null };
      }
    };
  }
  async function askRegistryAhead(rpc, registry) {
    const port = registryPort(rpc);
    const read = (fn, args = []) => simulateRead2(rpc, registry, fn, args);
    try {
      const manager = sym("manager");
      const [count2] = await Promise.all([read("get_role_member_count", [manager]), read("get_admin"), read("get_role_admin", [manager]), port.contract(registry)]);
      await pool(
        Array.from({ length: Math.min(Number(count2), 100) }, (_, i) => async () => {
          const who = String(await read("get_role_member", [manager, u32(i)]));
          if (who.startsWith("C")) await port.contract(who);
        }),
        8
      );
    } catch {
    }
  }
  var accessLines = (rpc, contract, pins) => registryLines({ contract }, new Set(pins.map((p) => typeof p === "string" ? p : p.sha256)), (c) => readAccessOf(c, registryPort(rpc)));

  // site/src/live-check.ts
  function transferSource(rpc, token, archived, onArchive = () => {
  }) {
    const why = /* @__PURE__ */ new Map();
    const read = async (ref) => {
      const key = eventKey(eventRefJson(ref));
      try {
        const found = await readTransfer(rpc, token, ref);
        if (found) return found;
        const kept = archived.find((t) => eventKey(t.event) === key);
        if (!kept) return null;
        const { oldestLedger } = await rpc("getHealth");
        if (kept.ledger >= oldestLedger) {
          why.set(key, "the archive has it, but it is inside the RPC's window and the RPC does not know it: not used");
          return null;
        }
        onArchive(key);
        return kept;
      } catch (err) {
        why.set(key, err instanceof Error ? err.message : String(err));
        return null;
      }
    };
    read.whyNot = (ref) => why.get(eventKey(eventRefJson(ref)));
    return read;
  }
  function textLines(s2) {
    const bare = withoutTexts(s2);
    const lean = ({ refused: _r, ...x }) => ({ ...x, warrants: x.warrants.map(({ checked: _c, ...w }) => ({ ...w, deliveries: [], published: [] })) });
    const [full, without] = [lean(s2), lean(bare)];
    return new Map(
      s2.warrants.map((w) => {
        const same = new Set(warrantChecks(without, w.id).map((l) => l.text));
        return [`Warrant ${w.id}`, new Set(warrantChecks(full, w.id).map((l) => l.text).filter((t) => !same.has(t)))];
      })
    );
  }
  var withoutTexts = (s2) => ({
    ...s2,
    warrants: s2.warrants.map((w) => {
      const { legalText: _t, legalSalt: _s, ...rest } = w;
      return { ...rest, extensions: w.extensions.map(({ orderText: _o, orderSalt: _p, ...x }) => x) };
    })
  });
  function withAccess(groups, lines, from) {
    return groups.map((g, i) => i === 0 ? { ...g, items: [...g.items, ...lines.map((l) => ({ ...l, from, repositoryText: false }))] } : g);
  }
  var ACCESS_NOT_RECORDED = { verdict: "info", text: "who can still replace the registry's key is not in the archive: only a live read says" };
  var withoutTransfers = (s2, keys) => ({ ...s2, transfers: s2.transfers.filter((t) => !keys.has(eventKey(t.event))) });
  function marked(s2, pins, onChain2, links2) {
    const id = (l) => `${l.verdict} ${l.text}`;
    const linesOf = (x) => checkGroups(x, pins).map((g) => new Set(g.lines.map(id)));
    const bare = onChain2 ? linesOf(onChain2) : null;
    const texts = textLines(s2);
    const known = links2 && links2.events.length > s2.events.length ? checkGroups(links2, pins).flatMap((g) => g.lines.map((l) => [`${g.title} ${id(l)}`, l.tx])) : [];
    const txOf = new Map(known.filter(([, tx2]) => tx2 !== void 0));
    return checkGroups(s2, pins).map((g, i) => ({
      title: g.title,
      items: g.lines.map((l) => {
        const tx2 = l.tx ?? txOf.get(`${g.title} ${id(l)}`);
        return { ...l, ...tx2 ? { tx: tx2 } : {}, from: bare && !bare[i]?.has(id(l)) ? "archive" : "live", repositoryText: texts.get(g.title)?.has(l.text) ?? false };
      })
    }));
  }
  async function liveCheck(o) {
    const t0 = Date.now();
    let answers = 0;
    const rpc = onceEach(async (method, params) => {
      const r = await o.rpc(method, params);
      o.onAnswer?.(answers += 1);
      return r;
    });
    const old = o.archived?.snapshot ?? null;
    if (old) void askAhead(rpc, old, o.options);
    if (old) void askRegistryAhead(rpc, old.registry);
    const used = /* @__PURE__ */ new Set();
    const token = o.options.token ?? "";
    const kept = old && old.token === token ? old.transfers : [];
    const rec = await readInstance(rpc, o.contract, { ...o.options, ...o.archived?.snapshot?.events[0] ? { deployedLedger: o.archived.snapshot.events[0].ledger } : {}, ...token ? { transfers: transferSource(rpc, token, kept, (k) => used.add(k)) } : {} });
    const s2 = rec.snapshot;
    if (!s2) throw new Error(rec.gaps.join("; ") || "the instance could not be read");
    const access = await accessLines(rpc, o.contract, o.pins);
    const groups = withAccess(marked(s2, o.pins, used.size > 0 ? withoutTransfers(s2, used) : null, old), access, "live");
    return { live: true, contract: o.contract, ledger: s2.ledger, at: s2.takenAt, ms: Date.now() - t0, answers, groups };
  }
  function recordedCheck(r, pins) {
    const s2 = r?.snapshot;
    if (!s2) return null;
    const t0 = Date.now();
    const groups = marked(s2, pins, null, null).map((g) => ({ ...g, items: g.items.map((x) => ({ ...x, from: "archive" })) }));
    return { live: false, contract: s2.contract, ledger: s2.ledger, at: s2.takenAt, ms: Date.now() - t0, answers: 0, groups: withAccess(groups, [ACCESS_NOT_RECORDED], "archive") };
  }
  function readCheck(shown, live, used, pins, access) {
    if (live.format === "unreadable") return recordedCheck(shown, pins);
    const [s2, l] = [shown.snapshot, live.snapshot];
    if (!s2 || !l) return null;
    const t0 = Date.now();
    const whole = { ...s2, transfers: l.transfers, gaps: l.gaps };
    const archived = used.size > 0 || s2.events.length > l.events.length || s2.refused !== void 0 && l.refused === void 0;
    return { live: true, contract: l.contract, ledger: l.ledger, at: l.takenAt, groups: withAccess(marked(whole, pins, archived ? withoutTransfers(l, used) : null, null), access, "live"), answers: 0, ms: Date.now() - t0 };
  }
  function recheckOf(r) {
    const lines = r.groups.flatMap((g) => g.items);
    const count2 = (v) => lines.filter((l) => l.verdict === v).length;
    return { lines, ok: count2("ok"), warn: count2("warn"), fail: count2("fail"), unchecked: count2("unchecked"), info: count2("info"), ms: r.ms };
  }
  function countOf(r) {
    const all = r.groups.flatMap((g) => g.items);
    const tally = (from) => {
      const of = (v) => all.filter((x) => x.from === from && x.verdict === v);
      const [passed, warned, failed] = [of("ok"), of("warn"), of("fail")];
      return { made: passed.length + warned.length + failed.length, passed: passed.length, warned, failed };
    };
    return { live: tally("live"), archive: tally("archive"), skipped: all.filter((x) => x.verdict === "unchecked") };
  }
  var tallied = (t) => `${t.passed} ok, ${t.warned.length} ${t.warned.length === 1 ? "warning" : "warnings"}, ${t.failed.length} failed`;
  var checks = (n2) => `${n2} ${n2 === 1 ? "check" : "checks"}`;
  var KEY_AT_RISK = /^the account (\S+) can still (?:replace the registry's key|bind auditor id) /;
  var keyAtRisk = (x) => x.verdict === "warn" && KEY_AT_RISK.test(x.text);
  var keyClosed = (x) => x.from === "live" && x.verdict === "ok" && x.text.startsWith("nobody but the quorum's contract can replace");
  function riskSentence(at2) {
    const who = at2.length > 1 ? `${at2.length} accounts` : at2[0].text.includes("the registry's admin") ? "the registry's admin" : "a manager of the registry";
    return `The warning: ${who}, outside the quorum, can still replace the key for future transfers. Transfers already made stay under the guardians' key.`;
  }
  function verdictOf(r) {
    const c = countOf(r);
    const bad = c.live.failed.length + c.archive.failed.length;
    const tone = bad > 0 ? "bad" : !r.live || c.skipped.length > 0 ? "warn" : "ok";
    const more = [];
    const notes = [];
    const risk = c.live.warned.filter(keyAtRisk);
    if (risk.length > 0) more.push(riskSentence(risk));
    if (r.live && c.archive.made > 0) (c.archive.failed.length > 0 ? more : notes).push(`${c.archive.made} more ${c.archive.made === 1 ? "compares" : "compare"} the ledger with a transfer from the repository's archive, older than the RPC's 7 days: ${tallied(c.archive)}.`);
    if (c.skipped.length > 0) more.push(`${checks(c.skipped.length)} could not be made, so this run is not complete.`);
    const head = r.live ? `${checks(c.live.made)} against the Stellar testnet, just now: ${tallied(c.live)}.` : `The same checks on the recorded state: ${checks(c.archive.made)}, ${tallied(c.archive)}.`;
    if (!r.live) more.push("Who can still replace the registry's key was not recorded: only a live read says.");
    return { tone, head, more, notes };
  }
  var names = (xs) => xs.map((r) => r.name).join("; ");
  var isAre = (n2) => `${n2} ${n2 === 1 ? "is" : "are"}`;
  var replacedBuild = (x) => x.verdict === "warn" && /, superseded \(by /.test(x.text);
  function warningsSentence(warned) {
    const recorded = warned.filter((x) => /^VIOLATION |^LATE: |is suspended \(violation/.test(x.text)).length;
    const older = warned.filter(replacedBuild).length;
    const risk = warned.filter(keyAtRisk).length;
    const refused = warned.filter(isRefusedPart).length;
    const other = warned.length - recorded - older - risk - refused;
    const kinds = [recorded ? "misbehaviour or lateness provoked here and recorded" : "", refused ? "a refused part" : "", older ? "a build since replaced" : "", risk ? "an account that can still replace the registry's key" : "", other ? `of another kind (${other}, named below)` : ""].filter(Boolean);
    return `Warnings: ${kinds.length < 2 ? kinds.join("") : `${kinds.slice(0, -1).join(", ")}, or ${kinds[kinds.length - 1]}`}.`;
  }
  function demosVerdict(results, total, done) {
    if (results.length === 0 && !done) return { tone: "ok", head: "And the demonstrations: reading them now.", more: [], notes: [] };
    const checked = results.filter((r) => r.report);
    const counts = checked.map((r) => countOf(r.report));
    const sum = (of) => ({ made: counts.reduce((n2, c) => n2 + of(c).made, 0), passed: counts.reduce((n2, c) => n2 + of(c).passed, 0), warned: counts.flatMap((c) => of(c).warned), failed: counts.flatMap((c) => of(c).failed) });
    const [live, archive] = [sum((c) => c.live), sum((c) => c.archive)];
    const skippedItems = counts.flatMap((c) => c.skipped);
    const skipped = skippedItems.length;
    const read = checked.filter((r) => r.report.live).length;
    const demonstrations = (n2) => `${n2} ${n2 === 1 ? "demonstration" : "demonstrations"}`;
    const recordedOnly = done && read === 0;
    const head = !done && live.failed.length === 0 ? `And the demonstrations: reading them now, ${results.length} of ${total} done.` : recordedOnly ? `The recorded state of ${demonstrations(checked.length)}: ${checks(archive.made)}, ${tallied(archive)}.` : `And ${checks(live.made)} on ${demonstrations(read)}${done ? "" : " so far"}: ${tallied(live)}.`;
    const more = [];
    const notes = [];
    const warned = [...live.warned, ...archive.warned];
    if (warned.length > 0) notes.push(warningsSentence(warned));
    if (!recordedOnly && archive.made > 0) (archive.failed.length > 0 ? more : notes).push(`${archive.made} more ${archive.made === 1 ? "check rests" : "checks rest"} on the archive kept in the repository: ${tallied(archive)}.`);
    if (skipped > 0) notes.push(`${checks(skipped)} could not be made (${names(checked.filter((_, i) => counts[i].skipped.length > 0))}): the reason is in its result below.`);
    const unread = checked.filter((r) => r.why);
    const again = unread.filter((r) => r.again);
    if (again.length > 0) more.push(`Reading ${again.length === 1 ? again[0].name : demonstrations(again.length)} from the testnet again now.`);
    const missed = unread.filter((r) => !r.again);
    if (missed.length > 0) {
      const n2 = missed.reduce((t, r) => t + countOf(r.report).archive.made, 0);
      more.push(`${demonstrations(missed.length)} could not be read from the testnet just now${missed.length > 3 ? "" : ` (${names(missed)})`}; the ${checks(n2)} on ${missed.length === 1 ? "its" : "their"} recorded state ${n2 === 1 ? "stands" : "stand"} in, counted with the archive. Press Check again to try once more.`);
      notes.push(...missed.map((r) => `${r.name}: ${r.why}.`));
    }
    const left = results.filter((r) => !r.report);
    for (const why of new Set(left.map((r) => r.why ?? "no reason given"))) {
      const those = left.filter((r) => (r.why ?? "no reason given") === why);
      notes.push(`${isAre(those.length)} not counted (${names(those)}): ${why}.`);
    }
    const builds = warned.filter(replacedBuild);
    if (builds.length > 0) notes.push(`${isAre(builds.length)} on a build since replaced by ${/superseded \(by ([^)]+)\)/.exec(builds[0].text)[1]}; what each lacks is in its case file.`);
    const risk = warned.filter(keyAtRisk).length;
    if (risk > 0) notes.push(`In ${demonstrations(risk)} an account outside the quorum can still replace the registry's key, which transfers made later would use; those already made stay under the quorum's key.`);
    const old = skippedItems.filter((x) => /older than the RPC window/.test(x.text)).length;
    const refusals2 = skippedItems.filter(notAsked).length;
    const reason = [old === 0 ? "" : old === 1 ? "a transfer is older than the RPC keeps" : `${old} transfers are older than the RPC keeps`, refusals2 ? "newer refusals need npm run verify" : "", skipped > old + refusals2 ? "another reason is inside" : ""].filter(Boolean).join("; ");
    const leftOut = [left.length ? `${left.length} of the ${total} demonstrations not counted` : "", skipped ? `${checks(skipped)} not made: ${reason}` : ""].filter(Boolean).join(", ");
    if (leftOut) notes.unshift(`Not in the count above: ${leftOut}.`);
    const bad = live.failed.length + archive.failed.length > 0;
    return { tone: bad ? "bad" : recordedOnly || unread.length > 0 ? "warn" : "ok", head, more, notes };
  }
  function shortLine(x) {
    if (replacedBuild(x)) return { ...x, text: x.text.replace(/, superseded \(by [\s\S]*$/, ", since replaced") };
    if (keyAtRisk(x)) return { ...x, text: x.text.replace(/ without the quorum: [\s\S]*$/, " without the quorum") };
    return x;
  }
  function demoLine(d2) {
    if (!d2.report) return `not counted: ${d2.why ?? "no reason given"}`;
    const c = countOf(d2.report);
    return [c.live.made ? `${checks(c.live.made)} read live: ${tallied(c.live)}` : "", c.archive.made ? `${checks(c.archive.made)} from the archive: ${tallied(c.archive)}` : "", c.skipped.length ? `${c.skipped.length} not made` : ""].filter(Boolean).join("; ");
  }
  function onceEach(rpc) {
    const asked = /* @__PURE__ */ new Map();
    return (method, params) => {
      if (method !== "simulateTransaction" && method !== "getLedgerEntries") return rpc(method, params);
      const key = `${method} ${JSON.stringify(params)}`;
      let p = asked.get(key);
      if (!p) {
        p = rpc(method, params);
        asked.set(key, p);
        p.catch(() => asked.delete(key));
      }
      return p;
    };
  }
  async function askAhead(rpc, s2, o) {
    const c = s2.contract;
    const ask = (fn, ...args) => () => simulateRead2(rpc, c, fn, args);
    const tasks = [
      () => instanceEntry(rpc, c),
      ...["config", "guardians", "epoch", "group_key", "generation", "warrant_count"].map((fn) => ask(fn)),
      ...s2.dkg.flatMap((d2) => [ask("dkg_status", u32(d2.epoch)), ...[1, 2, 3].map((j) => ask("dealing", u32(d2.epoch), u32(j)))]),
      () => simulateRead2(rpc, s2.registry, "get_key", [u32(s2.auditorId)]),
      ...o.token ? [() => readTokenWiring(rpc, o.token)] : [],
      ...(s2.generations ?? []).map((g) => ask("generation_info", u32(g.generation))),
      ...(s2.reshares ?? []).flatMap((r) => [ask("reshare_state", u32(r.id)), ...r.dealings.map((d2) => ask("reshare_dealing", u32(r.id), u32(d2.dealer)))]),
      ask("reshare_state", u32((s2.reshares?.length ?? 0) + 1)),
      ...(s2.generations ?? []).slice(0, -1).flatMap((g) => g.guardians.map((x) => ask("departed_at", addr(x.address)))),
      ...(s2.generations?.length ?? 0) > 1 ? [() => lastWrittenAt(rpc, s2.registry, "Key", s2.auditorId), () => lastWrittenAt(rpc, c, "Generation", 1)] : [],
      ...s2.warrants.flatMap((w) => [
        ...["warrant", "status", "scope", "violations", "extensions"].map((fn) => ask(fn, u32(w.id))),
        ...w.deliveries.map((d2) => ask("delivery", u32(w.id), u32(d2.guardian))),
        ...w.published.map((p) => ask("published", u32(w.id), u32(p.guardian))),
        ...w.checked ? [ask("blinded_points", u32(w.id)), ask("point_faults", u32(w.id)), ...w.checked.parts.map((p) => ask("checked_delivery", u32(w.id), u32(p.guardian)))] : []
      ]),
      ...s2.authorities.map((a) => ask("authority", addr(a.address)))
    ];
    await pool(
      tasks.map((t) => () => t().catch(() => null)),
      8
    );
  }

  // reference/guardian-proofs.json
  var guardian_proofs_default = {
    proofs: [
      {
        url: "https://github.com/otavioturatti/warrant/issues/1#issuecomment-8011567244",
        text: "Warrant guardian proof\nnetwork: testnet\ncontract: CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX\nguardian: 1 of 3\naccount: GDWOAWXZPZG3O3YBUK2364Q2CZILE4NRXXGYXWJGFHUMC7APXKZSIJSP\ngithub: Tiagueira-fr\nsignature: PVjubzR0uRzKRJ7XfV8c1M4JuszzbeApinc8N4yyBZZN5v5NYBTfNNMknG2w3XATuwDKd/FsP3nrT1tuRR9XDg=="
      },
      {
        url: "https://github.com/otavioturatti/warrant/issues/1#issuecomment-8011681913",
        text: "Warrant guardian proof\nnetwork: testnet\ncontract: CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX\nguardian: 2 of 3\naccount: GDPGISGUE772WJLZNFEH4CP2TF4P7WTMLI7UVGWMO26AZGVH3VIR5O2E\ngithub: pavarinekristen\nsignature: +WQp0TH44OodRMslVwNlad5GwqQggR/RaPX6YTToWZmooLUAwDsj8hMzmEQXvuKaCUxnEdQfTOzRP3tU380YCA=="
      },
      {
        url: "https://github.com/otavioturatti/warrant/issues/1#issuecomment-8011396983",
        text: "Warrant guardian proof\nnetwork: testnet\ncontract: CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX\nguardian: 3 of 3\naccount: GDLRM2VCDXQQCKWQQIXSPA43NRYX7M5JFDXK3PPK3R767NQJA4YIHWGJ\ngithub: arthurr-arauj\nsignature: XoVwse087A3KHqjNjxWAOnl+IKe8HYhotKDsJJGEvlGbLk5U+IhMGD94jAR74n5idKlBv4CdNI+dDPUQmPzmDg=="
      }
    ]
  };

  // packages/tools/src/holder.ts
  function seats(s2, w) {
    const generation = s2.generations?.find((g) => g.generation === (w.warrant.generation ?? 1));
    const list5 = s2.generations ? generation?.guardians ?? [] : s2.guardians;
    const labels = /* @__PURE__ */ new Map();
    for (const g of [...s2.guardians, ...list5]) if (g.label) labels.set(g.address, g.label);
    return (index) => {
      const g = list5.find((x) => x.index === index);
      return { index, address: g?.address ?? null, label: g ? labels.get(g.address) ?? null : null };
    };
  }
  function sealedWhy(s2, w) {
    if (w.status.state === "Rejected") return "refused";
    if (w.status.state === "Expired") return "expired";
    return s2.ledgerTime < w.warrant.noticeAt ? "before-notice" : "after-notice";
  }
  function holderLookup(s2, account2) {
    const a = { account: account2, contract: s2.contract, token: s2.token, ledger: s2.ledger, ledgerTime: s2.ledgerTime, takenAt: s2.takenAt, warrants: s2.warrants.length, revealed: 0, named: [], sealed: [], unread: [], notNamed: [] };
    const transfers = new Map(s2.transfers.map((t) => [eventKey(t.event), t]));
    const authorityLabel = (address) => s2.authorities.find((x) => x.address === address)?.label ?? s2.labels?.[address] ?? null;
    for (const w of s2.warrants) {
      if (!w.scope) {
        a.sealed.push({ id: w.id, state: w.status.state, why: sealedWhy(s2, w), authority: w.warrant.authority, openedAt: w.warrant.openedAt, noticeAt: w.warrant.noticeAt, delivered: [...w.warrant.delivered] });
        continue;
      }
      a.revealed += 1;
      const mine = [];
      const missing = [];
      for (const item of w.scope.items) {
        const t = transfers.get(eventKey(item.event));
        if (!t) {
          missing.push(eventKey(item.event));
          continue;
        }
        const { from, to } = t.transfer;
        if (from !== account2 && to !== account2) continue;
        const role = from === account2 && to === account2 ? "sender and receiver" : from === account2 ? "sender" : "receiver";
        mine.push({ txHash: item.event.txHash, eventIndex: item.event.eventIndex, ledger: t.ledger, role, from, to, counterpartLabel: s2.labels?.[from === account2 ? to : from] ?? null, rEMatches: t.transfer.rE === item.rE });
      }
      if (mine.length === 0) {
        if (missing.length > 0) a.unread.push({ id: w.id, state: w.status.state, items: w.scope.items.length, missing });
        else a.notNamed.push(w.id);
        continue;
      }
      const seat = seats(s2, w);
      a.named.push({
        id: w.id,
        state: w.status.state,
        authority: w.warrant.authority,
        authorityLabel: authorityLabel(w.warrant.authority),
        openedAt: w.warrant.openedAt,
        noticeAt: w.warrant.noticeAt,
        originalNoticeAt: w.warrant.originalNoticeAt,
        revealedAt: w.scope.revealedAt,
        scopeItems: w.scope.items.length,
        unreadItems: missing.length,
        transfers: mine,
        approvals: w.warrant.approvals.map(seat),
        rejections: w.warrant.rejections.map(seat),
        delivered: w.warrant.delivered.map(seat),
        published: w.warrant.published.map(seat),
        partial: partialOf(w).map(seat),
        partsPublic: w.checked?.parts.some((d2) => d2.parts.length > 0) ?? false,
        lateFlaggedAt: w.warrant.lateFlaggedAt,
        late: w.warrant.lateFlaggedAt !== null || w.status.state === "Late",
        violations: w.violations.map((v) => ({ guardian: v.guardian, kind: v.kind, slot: v.slot, recordedAt: v.recordedAt })),
        refusedParts: s2.refused?.read ? refusedPartsOf(s2, w).filter((r) => !(r.right && r.again)).map((r) => ({ guardian: r.seat, slot: r.part.slot, tx: r.part.tx, right: r.right, takenLater: r.right && r.taken !== null })) : null,
        refusedNone: w.checked ? noneText(s2, w) : null,
        refusedGaps: w.checked ? refusedGaps(s2, w.id) : [],
        authorityFaults: authorityFaults(w)
      });
    }
    return a;
  }
  var utc = (t) => new Date(t * 1e3).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
  var shortAccount = (a) => a.length > 16 ? `${a.slice(0, 8)}...${a.slice(-6)}` : a;
  var and = (xs) => xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
  var plural = (n2, one, many) => n2 === 1 ? one : many;
  var seatText = (g) => `${g.index}${g.label ? ` (${g.label})` : g.address ? ` (${shortAccount(g.address)})` : ""}`;
  var guardiansText = (gs) => gs.length === 0 ? "no guardian" : `${plural(gs.length, "guardian", "guardians")} ${and(gs.map(seatText))}`;
  function transferSentence(t) {
    const other = (address) => `${address}${t.counterpartLabel ? ` (${t.counterpartLabel})` : ""}`;
    if (t.role === "sender and receiver") return "this account is the sender and the receiver";
    return t.role === "sender" ? `this account is the sender; the receiver is ${other(t.to)}` : `this account is the receiver; the sender is ${other(t.from)}`;
  }
  var R_E_CAUTION = "the R_e in the scope is not this transfer's: npm run verify reports it";
  function lateText(w) {
    if (!w.late) return "no LATE recorded";
    const what = `the scope was not revealed by the notice date plus its grace${w.partsPublic ? "; the guardians' parts had been public since they were posted" : ""}`;
    return w.lateFlaggedAt !== null ? `LATE recorded on ${utc(w.lateFlaggedAt)}: ${what}` : `LATE: ${what}`;
  }
  function deliveredText(w) {
    const some = w.partial.length > 0 ? `${guardiansText(w.partial)} gave only some parts, public since they were posted: with another guardian's parts they may be enough to open a transfer` : "";
    if (w.delivered.length === 0) return some || "no guardian: nothing can be opened";
    const enough = w.delivered.length >= 2 ? "two deliveries are enough for the authority to open the amount of each transfer the warrant names" : "one delivery alone opens nothing";
    return `${guardiansText(w.delivered)}; ${enough}; published by ${guardiansText(w.published)}${some ? `; ${some}` : ""}`;
  }
  function authorityFaultText(f) {
    const given = f.guardians.length === 0 ? "no guardian gave a part for it" : `${plural(f.guardians.length, "guardian", "guardians")} ${and(f.guardians)} had given a part for it`;
    return `by the authority: blinded point ${f.slot} stands for something its revealed scope does not name; ${f.recordedAt === null ? "the contract has not been asked to record it yet (challenge_point)" : `recorded by the contract on ${utc(f.recordedAt)}, ${given}`}`;
  }
  function refusedPartText(r) {
    const who = r.guardian === null ? "a former or later guardian" : `guardian ${r.guardian}`;
    return `${who} sent ${r.right ? "its" : "a"} part${r.slot === null ? "" : ` for slot ${r.slot}`}, which the contract refused${r.takenLater ? " before it took one for that slot, or at a time not known here; no" : `${r.right ? " (no vote, or too late)" : ""}; the contract kept nothing, no`} violation was recorded, and the authority can read it in the failed transaction`;
  }
  var NOT_RECORDED = "not recorded: this reading did not look for parts the contract refused, so it does not say whether there were any";
  function noneText(s2, w) {
    if (!s2.refused) return NOT_RECORDED;
    if (refusedGaps(s2, w.id).length > 0) return null;
    const found = refusedPartsOf(s2, w);
    if (found.length === 0) return NONE_LISTED;
    return found.every((r) => r.right && r.again) ? "Horizon lists refused parts for this warrant, each a repetition of one the contract had already" : null;
  }

  // site/src/model.ts
  var data = (e) => e.data !== null && typeof e.data === "object" && !Array.isArray(e.data) ? e.data : {};
  var n = (v) => typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : null;
  var list2 = (v) => Array.isArray(v) ? v.map(n).filter((x) => x !== null) : [];
  var enumName2 = (v) => Array.isArray(v) && typeof v[0] === "string" ? v[0] : typeof v === "string" ? v : null;
  var topicId = (e) => n(e.topics[0]);
  var shortHash = (h2) => h2.length > 16 ? `${h2.slice(0, 8)}...${h2.slice(-6)}` : h2;
  var utc2 = (t) => new Date(t * 1e3).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
  var and2 = (xs) => xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
  var guardians = (xs) => xs.length === 1 ? `guardian ${xs[0]}` : `guardians ${and2(xs)}`;
  var VIOLATION_TEXT = {
    WrongPoint: "an item labelled as a transfer of the scope but computed on another transfer's point: a partial of a transfer the warrant does not name",
    OutOfScope: "an item for a transfer outside the warrant's scope",
    BadProof: "an item whose delivery proof does not verify"
  };
  function describe(e, names2) {
    const d2 = data(e);
    const id = topicId(e);
    const g = n(d2.guardian);
    switch (e.name) {
      case "dkg_round1":
        return { text: `Guardian ${n(e.topics[1]) ?? "?"} posts its key-ceremony commitments; the contract checks its proof of knowledge (epoch ${id ?? "?"})`, tone: "neutral" };
      case "dkg_round2":
        return { text: `Guardian ${n(e.topics[1]) ?? "?"} posts its shares, each sealed to one other guardian (epoch ${id ?? "?"})`, tone: "neutral" };
      case "dkg_confirmed":
        return { text: `Guardian ${n(e.topics[1]) ?? "?"} checks its shares against the commitments and confirms (epoch ${id ?? "?"})`, tone: "neutral" };
      case "dkg_complaint":
        return { text: `Guardian ${n(d2.by) ?? "?"} complains on chain: the share from guardian ${n(d2.against) ?? "?"} does not verify`, tone: "warn" };
      case "dkg_blame": {
        const outcome = enumName2(d2.outcome);
        return outcome === "DealerFault" ? { text: `Guardian ${n(d2.against) ?? "?"} is disqualified: its revealed share does not match its commitments`, tone: "bad" } : { text: `Guardian ${n(d2.against) ?? "?"} reveals the share in question; it matches its commitments, so nobody is blamed`, tone: "neutral" };
      }
      case "dkg_failed":
        return { text: `Key ceremony epoch ${id ?? "?"} fails${list2(d2.disqualified).length ? ` (${guardians(list2(d2.disqualified))} disqualified)` : ""}; epoch ${n(d2.next_epoch) ?? "?"} starts`, tone: "warn" };
      case "dkg_timeout":
        return { text: `Silent past the deadline: ${guardians(list2(d2.silent))} disqualified${d2.key_made === true ? "; the key is made from the confirmations there are" : ""}`, tone: "warn" };
      case "key_set":
        return { text: `The group key goes into the registry for auditor id ${n(d2.auditor_id) ?? "?"}${d2.rotated === true ? ", replacing the previous key" : ""}: new transfers are encrypted to the quorum`, tone: "ok" };
      case "key_pending":
        return { text: "Key ceremony complete; the registry does not accept the key yet (the contract is not its manager yet), and anyone can write it later", tone: "neutral" };
      case "pop_session":
        return { text: `Proof of possession: session ${n(d2.session) ?? "?"} opens`, tone: "neutral" };
      case "pop_commit":
        return { text: `Guardian ${g ?? "?"} commits its nonces (session ${n(d2.session) ?? "?"})`, tone: "neutral" };
      case "pop_challenge":
        return { text: `Signers fixed: ${guardians(list2(d2.signers))}; the registry's challenge is computed (session ${n(d2.session) ?? "?"})`, tone: "neutral" };
      case "pop_response":
        return { text: `Guardian ${g ?? "?"}'s partial response checks out (session ${n(d2.session) ?? "?"})`, tone: "neutral" };
      case "pop_fault":
        return { text: `Guardian ${g ?? "?"}'s partial response is wrong: refused, the guardian is blamed, and a new session opens without it`, tone: "bad" };
      case "pop_complete":
        return { text: "The two partial responses add up to a valid proof of possession; the registry accepts the key with it", tone: "ok" };
      case "pop_silent":
        return { text: `Guardian ${g ?? "?"} committed and never responded: blamed, and a new session opens without it`, tone: "bad" };
      case "authority_proposed":
        return { text: `${names2.authority(String(e.topics[0]))} registers as an authority; the contract checks its proof of possession of its key`, tone: "neutral" };
      case "authority_approval":
        return { text: `Guardian ${g ?? "?"} endorses ${names2.authority(String(e.topics[0]))}`, tone: "neutral" };
      case "authority_active":
        return { text: `${names2.authority(String(e.topics[0]))} is active: endorsed by ${guardians(list2(d2.approvers))}`, tone: "neutral" };
      case "warrant_opened":
        return { text: `${typeof d2.authority === "string" ? names2.authority(d2.authority) : "An authority"} opens warrant ${id ?? "?"}: the scope is sealed under its hash; notice date ${n(d2.notice_at) !== null ? utc2(n(d2.notice_at)) : "?"}`, tone: "neutral" };
      case "warrant_vote":
        return d2.approve === false ? { text: `Guardian ${g ?? "?"} votes to reject`, tone: "neutral" } : { text: `Guardian ${g ?? "?"} votes to approve`, tone: "neutral" };
      case "warrant_approved":
        return { text: `Approved by ${guardians(list2(d2.approvers))}: two of three`, tone: "neutral" };
      case "reshare_proposed":
        return { text: `Guardian ${n(d2.proposer) ?? "?"} proposes to replace the guardians (redistribution ${id ?? "?"}); the key stays the same`, tone: "neutral" };
      case "reshare_vote":
        return { text: `Guardian ${g ?? "?"} approves redistribution ${id ?? "?"}`, tone: "neutral" };
      case "reshare_held":
        return { text: `Guardian ${g ?? "?"} approves redistribution ${id ?? "?"}, but an approved warrant still waits for a delivery: the approval is not counted, and the proposer is spared the cooldown`, tone: "neutral" };
      case "reshare_approved":
        return { text: `Redistribution ${id ?? "?"} approved by ${guardians(list2(d2.approvers))}: the current guardians deal their shares`, tone: "neutral" };
      case "reshare_dealing":
        return { text: `Guardian ${n(d2.dealer) ?? "?"} deals its share to the new guardians; the contract checks that its b0 is its K_${n(d2.dealer) ?? "i"}`, tone: "neutral" };
      case "reshare_confirmed":
        return { text: `New guardian ${n(d2.guardian) ?? "?"} checks its subshares and confirms over dealers ${list2(d2.dealers).join(", ")}`, tone: "neutral" };
      case "reshare_completed":
        return { text: `Guardians replaced, same key: generation ${n(d2.generation) ?? "?"} starts with new verification shares; the registry is not written`, tone: "ok" };
      case "reshare_cancelled":
        return { text: `Redistribution ${id ?? "?"} stood still for a day and was cancelled; the guardians stay as they were`, tone: "warn" };
      case "warrant_rejected":
        return { text: `Rejected by ${guardians(list2(d2.rejecters))}: two of three`, tone: "neutral" };
      case "delivery_committed":
        return { text: `Guardian ${g ?? "?"} delivers its encrypted partial and commits to it (commitment ${typeof d2.bundle_hash === "string" ? shortHash(d2.bundle_hash) : "?"})`, tone: "neutral" };
      case "extension_requested":
        return { text: `The authority asks to move the notice date to ${n(d2.new_notice_at) !== null ? utc2(n(d2.new_notice_at)) : "?"} under a new order (its hash is on chain)`, tone: "neutral" };
      case "extension_vote":
        return { text: `Guardian ${g ?? "?"} votes to move the notice date`, tone: "neutral" };
      case "notice_extended":
        return { text: `Notice date moved from ${n(d2.previous_notice_at) !== null ? utc2(n(d2.previous_notice_at)) : "?"} to ${n(d2.new_notice_at) !== null ? utc2(n(d2.new_notice_at)) : "?"}, approved by ${guardians(list2(d2.approvers))}`, tone: "neutral" };
      case "warrant_late": {
        const un = list2(d2.unpublished);
        const nd = list2(d2.undelivered);
        const never = nd.length ? `; ${guardians(nd)} approved and never delivered` : "";
        const some = list2(d2.partial);
        const part = some.length ? `; ${guardians(some)} posted only some of the parts` : "";
        return { text: `LATE recorded: the scope was not revealed by the notice date plus its grace${un.length ? `; unpublished deliveries of ${guardians(un)}` : ""}${part}${never}`, tone: "warn" };
      }
      case "scope_revealed":
        return { text: `Scope revealed: ${n(d2.items) ?? "?"} transfer(s), accepted because it hashes to the scope hash committed at opening`, tone: "ok" };
      case "delivery_published": {
        const v = n(d2.violations) ?? 0;
        return { text: `Guardian ${g ?? "?"}'s delivery published: ${n(d2.items) ?? "?"} item(s), checked against its commitment; ${v === 0 ? "no violation" : `${v} violation(s)`}`, tone: v === 0 ? "ok" : "bad" };
      }
      case "scope_violation": {
        const kind = enumName2(d2.kind) ?? "violation";
        return { text: `Violation recorded: ${kind} by guardian ${g ?? "?"}, item ${n(d2.slot) ?? "?"}: ${VIOLATION_TEXT[kind] ?? "see the contract's interface"}`, tone: "bad" };
      }
      case "item_checked":
        return d2.valid === true ? { text: `On request, the contract checks guardian ${g ?? "?"}'s delivery proof for item ${n(d2.slot) ?? "?"}: valid`, tone: "ok" } : { text: `On request, the contract checks guardian ${g ?? "?"}'s delivery proof for item ${n(d2.slot) ?? "?"}: invalid, recorded as BadProof`, tone: "bad" };
      case "points_sealed":
        return { text: `The authority publishes ${Array.isArray(d2.points) ? d2.points.length : "?"} blinded points, on which the contract will check each guardian's part; they show neither the transfers nor how many there are`, tone: "neutral" };
      case "part_accepted":
        return { text: `Guardian ${g ?? "?"} posts its part for slot ${n(d2.slot) ?? "?"}; the contract verifies the proof and accepts it`, tone: "ok" };
      case "delivery_completed":
        return { text: `Guardian ${g ?? "?"} has delivered: the contract verified a part for every slot`, tone: "ok" };
      case "point_checked":
        return d2.valid === true ? { text: `On request, the contract recomputes blinded point ${n(d2.slot) ?? "?"} from the revealed scope: it is the published one`, tone: "ok" } : { text: `On request, the contract recomputes blinded point ${n(d2.slot) ?? "?"} from the revealed scope: the authority published another point, recorded`, tone: "bad" };
      case "guardian_suspended":
        if (id === 0) return { text: `A guardian that left, ${typeof d2.address === "string" ? shortHash(d2.address) : "?"}, is suspended by address for its violation in warrant ${n(d2.warrant) ?? "?"}: if it is named again, it comes back suspended`, tone: "bad" };
        return { text: `Guardian ${id ?? "?"} is suspended for its violation in warrant ${n(d2.warrant) ?? "?"}: it can no longer vote, endorse, extend or deliver`, tone: "bad" };
      default:
        return { text: `Contract event ${e.name}`, tone: "neutral" };
    }
  }
  var WARRANT_EVENTS = /* @__PURE__ */ new Set(["warrant_opened", "warrant_vote", "warrant_approved", "warrant_rejected", "delivery_committed", "extension_requested", "extension_vote", "notice_extended", "warrant_late", "scope_revealed", "delivery_published", "scope_violation", "item_checked", "points_sealed", "part_accepted", "delivery_completed", "point_checked"]);
  function warrantOf(e) {
    if (WARRANT_EVENTS.has(e.name)) return topicId(e);
    if (e.name === "guardian_suspended") return n(data(e).warrant);
    return null;
  }
  function step(e, names2) {
    const d2 = describe(e, names2);
    return { key: eventIdentity(e), at: e.closedAt, ledger: e.ledger, txHash: e.txHash, text: d2.text, tone: d2.tone, event: e.name };
  }
  function normalize(r) {
    const s2 = r.snapshot;
    if (s2) {
      return {
        registry: s2.registry,
        auditorId: s2.auditorId,
        publicTrail: s2.profile.publicTrail,
        profileName: s2.profile.name,
        grace: s2.profile.grace,
        guardians: s2.guardians.map((g) => ({ index: g.index, address: g.address, x25519: g.x25519, label: g.label ?? null, suspended: g.suspended, suspendedIn: g.suspendedIn })),
        groupKey: s2.groupKey?.key ?? null,
        keyEpoch: s2.groupKey?.epoch ?? null,
        confirmedBy: s2.dkg.find((d2) => d2.epoch === s2.groupKey?.epoch)?.confirmed ?? [],
        generations: s2.generations ?? [],
        registryKey: s2.registryKey,
        labels: { ...s2.labels ?? {}, ...Object.fromEntries(s2.authorities.filter((a) => a.label).map((a) => [a.address, a.label])) },
        warrants: s2.warrants.map(
          (w) => ({
            id: w.id,
            authority: w.warrant.authority,
            scopeHash: w.warrant.scopeHash,
            legalBasisHash: w.warrant.legalBasisHash,
            legalText: w.legalText ?? null,
            legalSalt: w.legalSalt ?? null,
            legalSealedFor: w.legalSealedFor ?? null,
            openedAt: w.warrant.openedAt,
            expiresAt: w.warrant.expiresAt,
            noticeAt: w.warrant.noticeAt,
            originalNoticeAt: w.warrant.originalNoticeAt,
            approvals: w.warrant.approvals,
            rejections: w.warrant.rejections,
            delivered: w.warrant.delivered,
            published: w.warrant.published,
            partial: w.status.partial ?? [],
            revealedAt: w.warrant.revealedAt,
            lateFlaggedAt: w.warrant.lateFlaggedAt,
            state: w.status.state,
            lateAfter: w.status.lateAfter,
            violations: w.violations,
            extensions: w.extensions,
            scopeItems: w.scope ? w.scope.items.length : null
          })
        )
      };
    }
    const o = r.older;
    return {
      registry: o?.registry ?? null,
      auditorId: o?.auditorId ?? null,
      publicTrail: o?.publicTrail ?? null,
      profileName: o?.profileName ?? null,
      grace: o?.grace ?? null,
      guardians: (o?.guardians ?? []).map((g) => ({ ...g, x25519: null, label: null })),
      groupKey: o?.groupKey ?? null,
      keyEpoch: null,
      confirmedBy: [],
      generations: [],
      registryKey: o?.registryKey ?? null,
      labels: {},
      warrants: (o?.warrants ?? []).map(
        (w) => ({
          ...w,
          partial: w.partial ?? [],
          legalText: null,
          legalSalt: null,
          legalSealedFor: null,
          lateAfter: w.noticeAt !== null && o?.grace !== null && o?.grace !== void 0 && o.publicTrail ? w.noticeAt + o.grace : null,
          extensions: null,
          scopeItems: null
        })
      )
    };
  }
  var TONE_OF_STATE = { Open: "neutral", Approved: "neutral", Delivered: "neutral", Rejected: "neutral", Expired: "neutral", Late: "warn", Revealed: "warn", Published: "ok" };
  function legalBasisState(commitment, text, salt, sealedFor, noticeAt, now, unapproved = false, sealedFormat = false) {
    if (!commitment) return { state: null, text: null };
    if (text !== null) {
      let matches = false;
      try {
        matches = salt !== null ? publishedOrderMatches(fromHex(commitment), text, fromHex(salt)) : toHex(sha256(new TextEncoder().encode(text))) === commitment;
      } catch {
        matches = false;
      }
      if (!matches) return { state: "mismatch", text };
      if (noticeAt !== null && now < noticeAt) return { state: "early", text };
      return { state: salt === null ? "legacy" : "published", text };
    }
    const sealed = (sealedFor?.length ?? 0) > 0;
    if (unapproved && sealed) return { state: "unapproved", text: null };
    if (noticeAt !== null && now < noticeAt) return { state: "sealed", text: null };
    if (unapproved) return { state: null, text: null };
    return { state: sealed || sealedFormat ? "unpublished" : null, text: null };
  }
  function legalOf(w, commitment, noticeAt, now, o, unapproved, sealedFormat) {
    const pub = commitment ? o.publishedDocuments?.[commitment] : void 0;
    const legacy = commitment ? o.documents?.[commitment] : void 0;
    const text = w?.legalText ?? pub?.text ?? legacy ?? null;
    const salt = w?.legalText != null ? w.legalSalt : pub?.salt ?? null;
    const sealed = commitment ? o.sealedDocuments?.[commitment] : void 0;
    const sealedFor = w?.legalSealedFor ?? (sealed ? Object.keys(sealed.boxes).map(Number).filter((x) => x >= 1) : null);
    const r = legalBasisState(commitment, text, salt, sealedFor, noticeAt, now, unapproved, sealedFormat || o.sealedDocuments !== void 0);
    return { legalText: r.text, legalState: r.state };
  }
  function instanceView(r, o) {
    const s2 = normalize(r);
    const labels = { ...s2.labels, ...o.labels ?? {} };
    const names2 = { authority: (a) => labels[a] ? `${labels[a]} (${shortHash(a)})` : `Authority ${shortHash(a)}` };
    const events = eventsOf(r);
    const pin = r.wasmSha256 ? o.pins.find((p) => p.sha256 === r.wasmSha256) : void 0;
    const blamed = new Set(events.filter((e) => e.name === "pop_fault" || e.name === "pop_silent").map((e) => n(data(e).guardian)));
    const ceremony = events.filter((e) => warrantOf(e) === null).map((e) => step(e, names2));
    const keySet = [...events].reverse().find((e) => e.name === "key_set");
    const keyEpoch = s2.keyEpoch ?? (keySet ? topicId(keySet) : null);
    const confirmedBy = [...s2.confirmedBy.length ? s2.confirmedBy : events.filter((e) => e.name === "dkg_confirmed" && keyEpoch !== null && topicId(e) === keyEpoch).map((e) => n(e.topics[1])).filter((x) => x !== null)].sort((a, b) => a - b);
    const warrantIds = /* @__PURE__ */ new Set([...s2.warrants.map((w) => w.id), ...events.map(warrantOf).filter((x) => x !== null)]);
    const warrants = [...warrantIds].sort((a, b) => a - b).map((id) => {
      const w = s2.warrants.find((x) => x.id === id);
      const evs = events.filter((e) => warrantOf(e) === id);
      const opened = evs.find((e) => e.name === "warrant_opened");
      const od = opened ? data(opened) : {};
      const approvals = w?.approvals ?? evs.filter((e) => e.name === "warrant_vote" && data(e).approve !== false).map((e) => n(data(e).guardian));
      const rejections = w?.rejections ?? evs.filter((e) => e.name === "warrant_vote" && data(e).approve === false).map((e) => n(data(e).guardian));
      const delivered = w?.delivered ?? evs.filter((e) => e.name === "delivery_committed").map((e) => n(data(e).guardian));
      const published = w?.published ?? evs.filter((e) => e.name === "delivery_published").map((e) => n(data(e).guardian));
      const violationEvents = evs.filter((e) => e.name === "scope_violation");
      const violations = (w?.violations.length ? w.violations.map((v) => ({ guardian: v.guardian, kind: v.kind, slot: v.slot })) : violationEvents.map((e) => ({ guardian: n(data(e).guardian) ?? 0, kind: enumName2(data(e).kind) ?? "?", slot: n(data(e).slot) ?? 0 }))).map((v) => ({
        ...v,
        explanation: VIOLATION_TEXT[v.kind] ?? "",
        txHash: violationEvents.find((e) => n(data(e).guardian) === v.guardian && n(data(e).slot) === v.slot && enumName2(data(e).kind) === v.kind)?.txHash ?? null
      }));
      const lateEvent = evs.find((e) => e.name === "warrant_late");
      const lateFlaggedAt = w?.lateFlaggedAt ?? null;
      const state = w?.state ?? (rejections.length >= 2 ? "Rejected" : published.length > 0 && delivered.every((g) => published.includes(g)) ? "Published" : evs.some((e) => e.name === "scope_revealed") ? "Revealed" : lateEvent ? "Late" : delivered.length >= 2 ? "Delivered" : approvals.length >= 2 ? "Approved" : "Open");
      const revealed = evs.find((e) => e.name === "scope_revealed");
      const extensionEvents = evs.filter((e) => e.name === "notice_extended");
      const extensions = (w?.extensions ?? extensionEvents.map((e) => ({ previousNoticeAt: n(data(e).previous_notice_at) ?? 0, newNoticeAt: n(data(e).new_notice_at) ?? 0, approvers: list2(data(e).approvers), orderHash: "", recordedAt: 0 }))).map((x) => ({
        from: x.previousNoticeAt,
        to: x.newNoticeAt,
        approvers: x.approvers,
        txHash: extensionEvents.find((e) => n(data(e).new_notice_at) === x.newNoticeAt)?.txHash ?? null
      }));
      const authority = w?.authority ?? (typeof od.authority === "string" ? od.authority : null);
      const legalBasisHash = w?.legalBasisHash ?? (typeof od.legal_basis_hash === "string" ? od.legal_basis_hash : null);
      const rows = [1, 2, 3].map((i) => ({
        index: i,
        vote: approvals.includes(i) ? "approved" : rejections.includes(i) ? "rejected" : null,
        delivered: delivered.includes(i),
        published: published.includes(i),
        ...w?.partial?.includes(i) ? { partial: true } : {},
        violations: violations.filter((v) => v.guardian === i).map((v) => v.kind)
      }));
      const raw = r.snapshot?.warrants.find((x) => x.id === id);
      const authorityFaults2 = (raw?.checked?.faults ?? []).map((f) => ({
        slot: f.slot,
        text: authorityFaultText(f).replace(/^b/, "B"),
        txHash: evs.find((e) => e.name === "point_checked" && data(e).valid === false && n(data(e).slot) === f.slot)?.txHash ?? null
      }));
      const tone = violations.length + authorityFaults2.length > 0 ? "bad" : TONE_OF_STATE[state] ?? "neutral";
      return {
        id,
        state,
        tone,
        authority,
        authorityLabel: authority ? labels[authority] ?? null : null,
        legalBasisHash,
        ...legalOf(w, legalBasisHash, w?.noticeAt ?? n(od.notice_at), r.readAt.ledgerTime, o, state === "Rejected" || state === "Expired", r.snapshot?.sealedOrders === true),
        checked: Boolean(raw?.checked),
        authorityFaults: authorityFaults2,
        scopeHash: w?.scopeHash ?? (typeof od.scope_hash === "string" ? od.scope_hash : null),
        openedAt: w?.openedAt ?? (opened ? Math.floor(Date.parse(opened.closedAt) / 1e3) : null),
        expiresAt: w?.expiresAt ?? n(od.expires_at),
        noticeAt: w?.noticeAt ?? n(od.notice_at),
        originalNoticeAt: w?.originalNoticeAt ?? n(od.notice_at),
        lateAfter: w?.lateAfter ?? null,
        guardians: rows,
        openable: delivered.length >= 2,
        scopeItems: w?.scopeItems ?? (revealed ? n(data(revealed).items) : null),
        revealedAt: w?.revealedAt ?? (revealed ? Math.floor(Date.parse(revealed.closedAt) / 1e3) : null),
        violations,
        checks: evs.filter((e) => e.name === "item_checked").map((e) => ({ guardian: n(data(e).guardian) ?? 0, slot: n(data(e).slot) ?? 0, valid: data(e).valid === true, txHash: e.txHash })),
        extensions,
        late: lateFlaggedAt !== null || lateEvent || state === "Late" ? { flaggedAt: lateFlaggedAt ?? (lateEvent ? Math.floor(Date.parse(lateEvent.closedAt) / 1e3) : null), txHash: lateEvent?.txHash ?? null } : null,
        steps: evs.map((e) => step(e, names2))
      };
    });
    return {
      contract: r.contract,
      format: r.format,
      readAt: r.readAt,
      stateFrom: r.stateFrom ?? null,
      build: {
        name: pin?.name ?? null,
        commit: pin?.commit ?? null,
        sha256: r.wasmSha256,
        caveat: pin?.role === "gate" || pin?.role === "bench" ? `not a build for an instance (${pin.role === "gate" ? "the gate skeleton" : "a cost bench"})` : pin?.supersededBy ? supersededText(pin, o.pins) : null
      },
      mode: r.mode,
      registry: s2.registry,
      auditorId: s2.auditorId,
      registryHoldsGroupKey: s2.groupKey && s2.registryKey !== void 0 ? s2.registryKey === s2.groupKey : null,
      boundToThis: r.mode === "Bound" && r.boundTo !== void 0 ? r.boundTo === r.contract : null,
      publicTrail: s2.publicTrail,
      profileName: s2.profileName,
      grace: s2.grace,
      guardians: s2.guardians.map((g) => ({ ...g, popBlamed: blamed.has(g.index) })),
      keyEpoch,
      confirmedBy,
      keySetTx: keySet?.txHash ?? null,
      generations: s2.generations.slice(1).map((g, k) => {
        const before = s2.generations[k].guardians.map((x) => x.address);
        const after = g.guardians.map((x) => x.address);
        return {
          generation: g.generation,
          reshare: g.reshare,
          dealers: g.dealers,
          left: before.filter((a) => !after.includes(a)),
          joined: after.filter((a) => !before.includes(a)),
          startedAt: g.startedAt,
          txHash: events.find((e) => e.name === "reshare_completed" && topicId(e) === g.reshare)?.txHash ?? null
        };
      }),
      ceremony,
      warrants,
      liveUntilLedger: r.liveUntilLedger,
      gaps: [...r.gaps, ...r.snapshot?.gaps ?? []]
    };
  }

  // site/src/runs.ts
  var REPO_URL = "https://github.com/otavioturatti/countersign";
  var doc2 = (path, anchor = "") => `${REPO_URL}/blob/main/${path}${anchor ? `#${anchor}` : ""}`;
  var REAL_WARRANT = { contract: "CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX", id: 2, guardians: [1, 2] };
  var ONE_COMPUTER = "Three guardian accounts on one computer";
  var RENOUNCED = { hash: "cd086e8dc30e4f8d354757159615d2cec353889d7d9bea6b9d10b249db7a6947", day: "Dec 28" };
  var RUNS = [
    {
      contract: "CAN5N2NQ2PRRLRYGJHPOQ3RXD4P2FMJVHSRKZFS52NRCCHTXV7RURGKF",
      token: "CAOPNE72G5FWYVXKYCDZSMLBNDOYOWNA5TOWIJQ2DBIB27LWUOSUH7M4",
      name: "Full demo, Dec 20",
      title: "The recorded npm run demo -- --full, on the build warrant-dec20",
      summary: "One warrant for one real confidential transfer, with the text of each court order sealed to the guardians until its notice date. Guardians 1 and 2 approve and deliver; guardian 2 slips in a partial of another transfer on purpose. The notice date moves under a new order two guardians approve, nobody publishes in time and anyone records LATE while the scope is still sealed; at publication the contract records guardian 2's WrongPoint violation and suspends it, then checks one published proof on request.",
      date: "2026-12-20",
      guardians: `${ONE_COMPUTER}, three separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 17", href: doc2("docs/EVIDENCE.md", "17-dec-20-the-build-warrant-dec20") },
        { label: "fixtures/demo", href: doc2("fixtures/demo/README.md") }
      ],
      labels: { GAY6IQVAWMD4YKFOL36YGMP75OIRBAXD2X676TG5GYFTMWT4L664CPS2: "Example Court (testnet fiction)" },
      transferLabels: {
        "07470316cf2d37303432795068f1bd716d9cf1d6b60247e6e4670dc02ed36beb#0": "transfer 1 (Alice to Bob, 25 XLM)",
        "4bc7474d35a3e4e6ecaab13afa776699c6106d46b3e411bf09460677dd563f3c#0": "transfer 2 (Alice to Bob, 17.5 XLM)",
        "38b647d70acbd7f5913af862d7e98d2468198b8860b4e79fef65d91a0b0dad92#0": "transfer 3 (Carol, institutional, to Bob, 9.9 XLM)"
      },
      sealedDocuments: {
        "ddae68b0a409cb8515671c837f2c28bdea19c1fd994c567afb8e58d2045a02e8": {
          "kind": "legal-basis",
          "authority": "GAY6IQVAWMD4YKFOL36YGMP75OIRBAXD2X676TG5GYFTMWT4L664CPS2",
          "boxes": {
            "0": "3a57737ee32484c8f1510b1b4380cbb508903f621c721464a2af0681faddd5211aae6bb83ddec5cc757a75e0ee3b8fae17390a3f0c1e760a0ab7911136b43d34dc16cbacd3360556e11668a58ecc9e769ea5c2a2cb352bb26c623aa643e1889312258af8eda9c071e51093ab3a6691569bd7487cff95fe839eb0b4a2db9d36eb256efbc9d9bc8e56c8367d8c4e6bcbcd103e4ac24e5506667aae18b7dd30ea95a1c2db4e1f81c65e4bf38dc34b8fd8aa579a346b5d8f2f570b86093afa4925ee9414f6a72cfd9c9b5cc8a83b93fd83b6c42ff940b1818faa3afacf8b1d6738281e4ce87e943de741e33ec08c709a3c7a349f9eaa9054d5d53fc42ba1c274a02e9956d96f084e81c649ba448e0520abc180c6131e3f0dab819f2e437ee30ccad0a30ee863e5fd35c87f5c3482ff5f86ffdd4788bd44431c500d578650",
            "1": "c25071a262929c31729dfe79924a63d6834c57e23ee5e4e8d6bdacd9bacb7728c48b1e669cb2e260f485d6300c58c641c1f11a82bc96f0cdef5766c4b9412032b180f68cba5371c0cb40ee1663c0418d4c6f3df9fd4ae5b33e5d8ecb544fe2b3af17869881c411c63607c0b91a2a38e75a293b168b65a56b2553f5ab6e3fc3a31f3f18c1d90434e14a08c32fe39a67859d5861e3e2f0af3517acf9f9707fc5f66eb96198652d767db3a2149a8bfcf9972cfe322fd6dbf3f29257e6b7270c4d54a4aefb809596c64ae5462d24993e45bba0cf0cf66c9e7cf487e3617c0a48067039f4a7b4fd8d3e1ef5812a0c7bb86949462fdadc2f64da5922ca1b7b35dde19e2b34bbfb601b4a3b64671cb8d4217d64d566886c40e98cdbc0d8876631d13c941a52dfe8218c8b5efc30af965c7cd1846d381594a5d676cad3ef2690",
            "2": "04c82f92127e8f0869a8efa8f8dde68c9b6b45f6a287b34100ac9dcbf8089a2a42abab32b19f0303a98d1d7613dba54155bd9aab9f4610cb188bd7685bfba2be05fd92c58dcfe77f221b91ebdacbe265e63a64e7ede6edde56968cb96aebd1eb5db5cdba862659566d9d9fac377742576c26d8c4e0cfb0d750550156c1e33a803489d64796c543c5d56b7d8ec4c04d2d040f41386aec24c8143ce30e07d1dde95906bda8567b97b0edecf8cd1ccd03b7d2160b3b73e3f04f6cca5454ea075a2af593016eaaab1cc2aeee634139f993f91e7a33e11717b9ff6f29b601ab98470d16b95d8dab1246e015bdc3c0f9675cb9a5fc0327b6d720964e24fe675ef0c5e684261cd2145c3276ea231a40d662ace609c3df7392ae794aadaf0a475e8d2924b1cf415753741ace17250aff672337a9facb90ffa421229655d227aa",
            "3": "e3095f420375844c69e2c6dfa307800b56a0cb2175d90b246bade2c366005d72ede8c083e1485ec97b2ea487abb40459b63c6762a170ccafc32cf6864b8405bf8e74ab2b0b239a2ef3437e5e66badddddab766ffef97e5b69bfad433dca3cdee7f2a889c5faaf3c18bcbd29f3800c523161fc09bbda3cc9905b475569a5362b34879e41382fcc37c38a1f7507266c0a22ceb274d26c298629f1300b06dbd4774ed6c1de84a2b26e6217970048c97431e8e773e3e662833e6c07351941ba22d73b383d41a9d42bdff3112f1f82759207a7e3878623b021ecb41b6d2b5ec11a5b5c7e78966cb50be8f0e9a258b42c187dfa774da25ec968641fcdfd745092a6b1a523c0a2e11973ab969ee73070be7e69469525a7d3a9f5401ddeff5774e8bb1dcb7c6660cc02f5c517a39471614160284e75e929e016588be25f144d2"
          }
        },
        "1f8c86377a6c868d8a7b8cc9bb074eac36c47490c282901e50f729f9c3f619bd": {
          "kind": "extension-order",
          "authority": "GAY6IQVAWMD4YKFOL36YGMP75OIRBAXD2X676TG5GYFTMWT4L664CPS2",
          "boxes": {
            "0": "8594fb56a8575457e44ed2a0e9adccf1d838edfd8161e65a1032e2fdefe9ba2fcb721e4ff3735d6fb9457501b35b0972bbb2406e7ecf5394ab3b5b1e60b9c787913db799ba33c7ce534478087217689bdc3ff238f16a2b6fefaa5a259990cbd57b989c8cd8a113a1f2694747dfca530112627100a89a04ebe5e6dba697409c62dd4fe432cef7065a6b0b79d26bf385d3eea5186893becbd4faddd5a3d31ebd860e03116eb6575f833458da5a61724ca65b9e776c328238a6d827bfc569fdd890458b258bd38bbb0093780c6fefad44e87736e0e979cccf79179fccad30c40c47a9cba579a9bcf63341005f121ce453461762ba860df3372e7040bca3bd6166dee8f8118fbb172a9473417a0497081da00349eeb41505872fbafacc9164e90322a1683700ffb011a02bec0a7555202fa8be4f870f3a098dcf802f1f11",
            "1": "d18ec90490d1f18767354b64b189a8e374ca7c76df7ebae09ff980d47beeb005b8065feea40ec10779a92dd3b4b47bdf43596aa43133ea9ae92d019d856abf0093d2f99d2dde4044f5c4ca9508fbdb90f3228e3b107bc5fcbd3a763036fdccddfd5fb6d63034632af512e23b50a51aefb30f03abfb3aea6a19131e2458d18a9333e939560dcc4604bc99dbb2fac5bcd5de55a7af4fd9c6ea784ac39eb8144640bd8a71337e0443936c6434f51b47dbb59e34569e50409cecb39879c21742f7c68cba6446b6997e5c178c3ec5d0e51799d28a4eea8e9058caccb511617cf330be0fe3e47ec3d37b98c89fd26ede163efec105c33c357b34fc1d1e24e66d2a59613b2242691d75c4254243ee17f3541a8b39a3d070b7fb164f94efa951bd7a16d686c1b4eba494a262c7317a3d43ac78d0b762ac524b6205d30289a78a",
            "2": "ddfd673d19eb1982bf9ba57def6427921910fe00bb7c9fd457b6126e76574c4b37d7405945a1ff6508ac60a8ebe22999c2798792c53a43deb51a5078107a759b893355444d1ad5cfcc3f8aeb35159770ad7e2741f433b034dbc57de3312d74196184aa0659c6835a568b0ba4aee3d0ebf4ba17f403ac3bb385c034dd79213f8b3b7bdf958ff8f900f2df2e46477970da325205ecd70a3a601027c0979bffd0e7c93f62d015d5f2c8697f2270cf1ea6bbcbf6e40e281d6775b4b89d3e5d20b69a4cb904a6ebc7a674b1d57bfc63c2d0a1eb5ff72e9b9e3df5a7d5d216558027e567485113d3f65ff7836a439e18b91024c67a72723cde5d4353aacf22f6134e6ee3de2a7be8489ea2a8c5c56c83babf8f9b95e9df8fab2ba1a0f23db408fcc1b84da1a52b34f84794808af0ee5d57577882398ee44fca6831366aaf73",
            "3": "ea0a11a1b7a09d8424bd5a4bc03144a4f46b2c0be7bf8cd3ab64f2287957102b2dff15e8249128f39a47b0299c5e26b602f18f6ae1ef303e862786e8a5fe8247717e49dcadcb102d41955c4375938651024b8676409ae6901fcf4fb7a19a791f2f65ed69257b098d086b5e85697ebe6fce3a04bd2f25285a20184bf476c866fb74a2c605d875120fe360034244463f2747cc18b4c151790c8ff4b10637370a26fe57e6ead55468bd4e1aea91763dd42b6bcd40459c8c31bbfeb0fbe332009bc6c8eb94085ac32ae3df6b3b628567e015ad08f04d28bca5c6e21d03725efb9a864ef00d994cdea26a1264883b83e7c4c72eb5bfda6934fb03cbdbf5464d656d1ac9a1e9d2289c0ac8767f3efc5c59ac4143fbdb62f4235241325e8ebd6f9258cdbc6884b230cc9e73d3709d095ce97c76cc1f068bc7c095a8dc451689"
          }
        }
      },
      publishedDocuments: {
        "ddae68b0a409cb8515671c837f2c28bdea19c1fd994c567afb8e58d2045a02e8": {
          "text": "Example Court (testnet fiction), order 0001/2026: disclose the amount of transfer 1 between Alice and Bob. Demo only, not a real order.",
          "salt": "7328850ac911bed552fb6d1f9cc8297fac2f12c4779765829a711f2e84408686"
        },
        "1f8c86377a6c868d8a7b8cc9bb074eac36c47490c282901e50f729f9c3f619bd": {
          "text": "Example Court (testnet fiction), order 0002/2026: the investigation continues; the notice date of warrant 1 moves later. Demo only, not a real order.",
          "salt": "3836622cc87c1d95fa9b9a015326f7dc490fc13136afee70793c444991e99a71"
        }
      },
      recordedTxs: [
        { hash: "1c629217640192ef8da57b580f0a74492590f5e8e2536bede4deee56cd37ae01", what: "The issuer deploys the Countersign contract (no admin; three guardians, two needed)" },
        { hash: "d4382bba81bd31c9c5babd8e922db08879798268fb6188fc89a2b4616fbf54c7", what: "The issuer grants the contract the registry's manager role, its only signature" }
      ]
    },
    {
      contract: "CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW",
      token: "CBUXL5PPMPQFK43P3EDYLGNNFZZ62BCARPITCNEVTBT62WHZLUEBOI3M",
      name: "Full demo, Dec 16",
      title: "The npm run demo -- --full recorded on Dec 16, on the build warrant-phase4",
      summary: "One warrant for one real confidential transfer. Guardians 1 and 2 approve and deliver; guardian 2 slips in a partial of another transfer on purpose. The notice date moves under a new order two guardians approve, nobody publishes in time and anyone records LATE; at publication the contract records guardian 2's WrongPoint violation and suspends it, then checks one published proof on request.",
      date: "2026-12-16",
      guardians: `${ONE_COMPUTER}, three separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 5", href: doc2("docs/EVIDENCE.md", "5-dec-16-the-recorded-npm-run-demo------full-on-warrant-phase4") },
        { label: "contracts/warrant/evidence/testnet-demo-live-dec16.json", href: doc2("contracts/warrant/evidence/testnet-demo-live-dec16.json") }
      ],
      labels: { GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ: "Example Court (testnet fiction)" },
      transferLabels: {
        "4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053#0": "transfer 1 (Alice to Bob, 25 XLM)",
        "ba4a02b1a94bfdbd40393e2adf0ee568f7f81774760a8d20b152c4e40a190174#0": "transfer 2 (Alice to Bob, 17.5 XLM)",
        "bb90b5742e6f978eb7eda44523e665fb37b0021eb27f26116a265721db599a7c#0": "transfer 3 (Carol, institutional, to Bob, 9.9 XLM)"
      },
      documents: {
        "23737ec6b67edbcd2235dc4f7ee955d4745a56dec87e5504e52545ff1d67d25f": "Example Court (testnet fiction), order 0001/2026: disclose the amount of transfer 1 between Alice and Bob. Demo only, not a real order."
      },
      recordedTxs: [
        { hash: "fe30b87cd29fdf90ff6d058118e04010778ae32cf741010515c6834b4a2b8b54", what: "The issuer deploys the Countersign contract (no admin; three guardians, two needed)" },
        { hash: "62ecb027a7175e8a57cbec55cea8656d6750151cc6c5e198bd90673c5e0d054c", what: "The issuer grants the contract the registry's manager role, its only signature" }
      ]
    },
    {
      contract: "CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT",
      name: "Proof of possession",
      title: "npm run demo:pop on the registry of the #983 fix",
      summary: "The registry binds auditor id 0 to this contract. In the threshold proof of possession guardian 2 sends a wrong partial on purpose and is blamed; guardians 1 and 3 finish and the registry accepts the key. The registry's manager then fails to rotate the key on its own. One warrant follows, with a synthetic scope.",
      date: "2026-12-16",
      guardians: `${ONE_COMPUTER}, driven by one script`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 4", href: doc2("docs/EVIDENCE.md", "4-dec-16-warrant-phase4-with-the-983-registry-npm-run-demopop") },
        { label: "contracts/warrant/evidence/testnet-pop.json", href: doc2("contracts/warrant/evidence/testnet-pop.json") }
      ],
      recordedTxs: [
        { hash: "cdf4b2971027c5da0961de7c5ebd2c6da96f103df40b5502bc1559a9cb35f022", what: "The issuer deploys the Countersign contract in Bound mode" },
        { hash: "d1b3f9c726c888ef5fb112278a5b73060db815dc16d52a391894eb474eca5d0c", what: "The registry's manager binds auditor id 0 to the contract (bind_auditor)" },
        { hash: "f13099c0a51324b7d28ae2eca0493d876cc12ca1232e2ebf9147be6de4d57b73", what: "The registry's manager tries rotate_key on id 0 with a key of its own: fails on chain" }
      ]
    },
    {
      contract: "CDHOTIGSIWEIR6DKYYEJYCCKBAKCMZK4Y3XTAYQUOXPEDUNKPDWPOPVF",
      token: "CCTVBSRX6M7BVNA3WSKWOZPXT2X5LKLOJNMJZ7QDK7YILGHOSZ35Z52F",
      name: "Guardian guides",
      title: "The guardian guides in Portuguese on the build with the binding factors of RFC 9591",
      summary: "The build warrant-rfc9591, whose threshold proof of possession uses the binding factors of RFC 9591. Three guardian processes, each with its own state folder, run the commands of both guardian guides in Portuguese: the key ceremony and the proof of possession on the registry of the #983 fix, a real confidential transfer under the key, warrant 1 approved and delivered by guardians 1 and 2, warrant 2 rejected by guardians 2 and 3, and the trail of warrant 1 published at its notice date.",
      date: "2026-12-16",
      guardians: `${ONE_COMPUTER}, three separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 8", href: doc2("docs/EVIDENCE.md", "8-dec-16-the-build-with-the-binding-factors-of-rfc-9591") },
        { label: "contracts/warrant/evidence/testnet-guide-cycle-rfc9591.json", href: doc2("contracts/warrant/evidence/testnet-guide-cycle-rfc9591.json") }
      ],
      labels: { GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL: "Example Court, testnet fiction" },
      transferLabels: { "d925ba72d0724792fa881b53014d199e7dc9baa34f5ebe66c5d5237a7911d147#0": "the guide cycle transfer (5.5 XLM)" },
      documents: {
        "44b8df805e7dbd5e52fca2e2fe7546ed559306d0d16420ba24ebde9966e85c9f": "Example Court, testnet fiction: order 2026-12-16/guide-1",
        "5e88d0a23cf3fff48e0e7a448ef9cb5ef145694b21a52e334b10ae60bb48b474": "Example Court, testnet fiction: order 2026-12-16/guide-2"
      },
      recordedTxs: [
        { hash: "2152a8c561cdf14a056c9ffad0c0f1d99c69dadaa0777483d0ea06a7a9ab6bb1", what: "npm run operator -- deploy --mode bound deploys the contract" },
        { hash: "177792f9bc931914567eb00b317cbb861bd4406bbe7e2989d6ab539b30fcce50", what: "The registry binds auditor id 0 to the contract (bind_auditor)" }
      ]
    },
    {
      contract: "CBTVBT2POW5IV336XCRMRYRUPDJI5MJKUZ6FO45AKUJ4YEJCOI65GOC2",
      token: "CAJLRWHX4RVEHITRZZ6KEUF7DEPQ2J4MDKH3DMOD4K5JTLWE5CNSBUAF",
      name: "Sealed orders",
      title: "The guardian guides with each court order sealed to the guardians until its notice date",
      summary: "The build warrant-rfc9591, with the text of each court order sealed to each guardian: on chain and in the instance file only a salted commitment and the sealed copies. The authority reads each text from a file. Three guardian processes run the commands of both guardian guides in Portuguese; a leaked copy of the text is refused, and an entry that does not open its commitment is set aside. Warrant 1 is approved, delivered and extended under a new sealed order; at the notice date its trail is published, and the authority publishes its texts with their salts, checked against the commitments. Warrant 2 is refused: its text stays sealed after its notice date. Warrant 3 is opened with a notice date 30 days away: its text stays sealed.",
      date: "2026-12-17",
      guardians: `${ONE_COMPUTER}, three separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 11", href: doc2("docs/EVIDENCE.md", "11-dec-17-the-court-order-texts-sealed-to-each-guardian") },
        { label: "contracts/warrant/evidence/testnet-guide-cycle-tipoff.json", href: doc2("contracts/warrant/evidence/testnet-guide-cycle-tipoff.json") }
      ],
      labels: { GCEH5NIDX77ZT7CTLBJVQB7KYWLUOBIH2PTQONTIEHMM5KQHOSAZUBKK: "Example Court, testnet fiction" },
      transferLabels: { "ec0b566870a1dd0961289bcc2fa22a804520f94e3b8608ddc52de4b75984862f#0": "the sealed-orders cycle transfer (5.5 XLM)" },
      sealedDocuments: {
        "4a24c20506a2a6a427ab937ffa5f8d125ac980bc19db4502053623143c388842": {
          "kind": "legal-basis",
          "authority": "GCEH5NIDX77ZT7CTLBJVQB7KYWLUOBIH2PTQONTIEHMM5KQHOSAZUBKK",
          "boxes": {
            "0": "1fda54e29712a06dc9fda9f148949a82350f2251570517f7cbd58176aa0d9a54bf7fbc5a8ce5cb9f229f5d3eefa01a91bd13f159ebcb73233197dcdbf83e749d8df435fa489547d1f6e9165a84f862181c84f4975db264a33c3ae0adf9b41752eed47d88d3584439c57f04859b58b5194a9b62914249fd4e1a853ad707b71c48987c763a681e610ae6d322067e30973ec6eb008d9df0aa3594a80acf8d33c1ca06583bf7ebc84f5b7851ce1dd006bd6d63399119c032bed24b62eaaee822ff2a8a06357f1000b17bbe3c4ea615fad9d9b12eab65a0004108c728bfb955aafedebfa78f70a184c5e6e9699be3a9ed026d6e64eabc5d2e7090308eb4bffdc8c658ad4ae43f15a39e0b3639d02252653f3316d090747c9d336d47006296a89f9a1549b92d2b8c6797c7cb63e00333a6449d200e462c4a7a352211ea7f80",
            "1": "634e77d1f1fab7dd3d9197843e209802095ccc3d09247fada8f6d9621245cb40ac7df5a106c9e92e4240cd6edbbb3aa3c6824f0c1ab1add2c521b036c74dffee072ce508f26dbbdd03bda117345a08514453d8431659795fc64299f16ae3d10f99b62b14b9969064bd328d3dc614fb25669921c7db01befa00804735236bdba15d8b09230c872ac4dad589873c86b261f98ab3fef1dae23b28156250badfe1822e3e0544e5eb80874ab4bf49036a17905b3d31b849b2dc38dcc991ce65bdde1233a0ad393e6b407b3e2231fea79d490e40b1b97b9138a4da78516960a8bd15a76b820be8241c6f0a5a47df78fe78c746a8abe622b25353581a11550fcd5000e72170f4cfeb0e96a33a88b6774c64c424d363f08bf47fe356b4a22071c0a2834a106cb378c995f3368a427486d279d89bc543279c69aa7a9b31289a61",
            "2": "2a58f7fde349140f8cb63f8be536b99d633b652b47d370342e200d406e078722142ad8048155d282cb728494783d13ecf6ba047018281e8bb42d66a072ef3f4b2fc609d706f2b33efb56a1541119b5782ae8fb729901b96e41caee4463583aa1ccca5e1e2c4363ea0ed9818339227710ce399c941f92203b02a0d2d7b7b3791a4f8545e81458280292dcf34aa843d176c7cb3d6d448b7b7fd0c4ea71d812b2daf888eaeed558b8475fe1c0bd22278a3dec68ea9e9fa9a35f389667cdfcd267c542c6e104c693dbdaed683adc3a73bf20124e80ae3979d115509c8ab721a8ad538266e4c5311b38100e46e88e6f71512be5a8a6149b41e0b145febab5a1c04ba4d3f0946773f7b0ce0e79b0a1fa012e5ea837bef8ed95b436dce703d01de5d5ed376f3eab8150de0683ffaf1815301722c6d607134e2bf992d36980ac",
            "3": "782ee75ebe3b36374a56b8ae42068147a50db4b66f1104300f25b6bde46dea25cf84825ab5dece5898e322aae3c05f01c400e831134e431009ddbd0a11457f94ad976f18fa6225adabfe5060cb071566723a6c3ba187fc1de9ecb9a3d5b84ee3d918a664ed8037b071a56c1db22c564b1e152d7fafadc2054f6b75b39fa2710b1944d84cce307565e18fc40686c861245410296c14fd2157471f71ff0f1e582603ae4d4e2edce4280c4ea7a9ab502e6141f9bf130da83db2a1f65f9ae2297254187dd7b0fb319146cfb24981814db791d15face2fae988040ef055c4395f50d82366450816e17e4ca0ec41ddf7097932d550ce495aabdf027b27f73cd68b0b1cc7f49c0cb17fa7687595cc6c928acd73990e0874ac5130e4aff36f99cf82f739f350bcd103c145190efb04782dbd2a8500946b4ce983f556a3a30e86"
          }
        },
        "531bac4831eb9c0a5e60594e339fcc13222b0b4f0c87039a7df7d3b932f69f2d": {
          "kind": "legal-basis",
          "authority": "GCEH5NIDX77ZT7CTLBJVQB7KYWLUOBIH2PTQONTIEHMM5KQHOSAZUBKK",
          "boxes": {
            "0": "71331faa5066754ab0cf6156ae2ca1ad992635bef0c0af247c85fcfa68bf816fd584ef5dfbf67db0621ed0b1667ba1a00822acf9d36b73a1cf1d87756b1ddb22fa5d96e8d5d08dbdac16e19e57bd1c340da9311a4005c8d93826610bcd181912dd1be0a3d3ed6f77fc796bdf1f1f0e37bb69521cfaeaa2c82bcc79fbed05739b077c2dd2cda02444ee44b631bb071aed836d2944466bf7063a43d174c46e5532edca57224c871375566dc8b6878fdc18d802aeaa27a88385c8166b44d921eca8fc1c097c6ce1e309ddb57ea6c0dabb5a89d9b1f2c030255373ee28af7204effed4b0e5057da84d38bed972619938bc834e524e30bcc189df59dc4934a0872b5c7235f2e020f2f1e1fe369dd97fb9a6695ff30ee8b27f1b82a1a5d60e1ccfe4c6930e44fe462425c645174cdd59f1a24ef01ab4d8a500bb898682cc22",
            "1": "c6ab8c875c8418c5d67c714b8e0bdfbf5137f505027ebc911f1d1b6a2f7f795dd9b6aaf215def1913a10f92792457fc8202f5557d7fa1bb127dbaf5c7204c680a32210e15cc1a55aaca1f5e97444d53b2794f3c772d71271fa3805643ddd41d74073c212b71c92854bfc5df512f5081f6ad4625ca9064d8ac44c592b28831708d94fdea67276135b6eb3c8c1cafda1cfa88a996766f9154b48a2433377d06d1c070c9d8408ff9c6c45feb9cb1c365d8a009c586425f550aa82a573d6f52a3da5ee38dbbc9f9cd2be600f122e727ff4cb759bf02dc0d94662fb48ce5661196014eda0f7839426c996135d11031954a4896941c8f7bea973a62c8a4e9f80dd40b02ea9c2fd729a265d85fbd5ff5bd5182e990ea01b2a2d5efd4389f0055b458fb12de54a2a14acf9c6d447047a8fc960d900b01734c599614432049aec",
            "2": "5b2d5e18fddeb679c03a3f487f6ebb7d4cf09fe1e8003dcbd99b1c8c4029c0161093372dbf970099a6362a99e05fe449593526f6fc74d2a915b480b7b779eccf5b4777bcb8875e65b88d73956ff00d704fee211fa9913311982c506d13fa94397d34f984ac04c6f33f02b95afd07be2be691b431168de7c6048a71cd275d3261c2913f81f43de6677b959434b590e30274de50c7dca663d9c77afc735fc6c9ef80d9f504fa7953f8a5b8078dfe2fd04d4b47b0edc34e4d57628bdd3e760de6f75f5faac1c4f88c4422d5ff845f50ecd3c2e4ede70ab84f1ff46a048522097e70de3f6303d5b35c4f5405a4e3f0cd74c909d40144e6c69ef20b8847e89d05ef0fe5520c957f055048cb0cd787e782450d59aa0604aeeaeb0c9b0620196b65f95c4d43477791dbae873309c20b3a9f66e80cb7deddf490715af3b80c00",
            "3": "dc2c530a037bfe7764ffe9239d1398bc09e254de19851cf6bdb301f99f99de2993bc5ad59a6f9c1f9d560aef798f8f2950bb9c1a26be105e491e04927b6865d734e8ca0cc708914abd6c3e70fa0773ef356cdc82be41e0633c38d0164800afa6964dede6992ee4191711d41808c4e9f1dae0c69ee06628e575270b10727f4b270f7ca1318ef2885e8ebde24913d9dc80e07bb8671c1a976453b2739c0737226cb3614a347b2f8eddf18452bf8a413b0a2649740aa08c78988637dd4c05843999a1947842ece50d1e036efb06c1d612d9cbdc21d71764d76a6a031eccd4b69c54b3fbf37153d82bf10029ca238acf59883811ec432085f95c1953ddb14459fa7b032d01dd511765c7297c1f6b9bd284a34d11bb1e16355583f5314279a7862d1490024dd37f5a945a75fd1a8a3b3a2c7a82ce356144e4ea7d00e6d3ea"
          }
        },
        "9096f3188a40612c01dd7efbf740794e32ac4ca0e7cf4be501d5bf9746a72257": {
          "kind": "extension-order",
          "authority": "GCEH5NIDX77ZT7CTLBJVQB7KYWLUOBIH2PTQONTIEHMM5KQHOSAZUBKK",
          "boxes": {
            "0": "63d937cf27898f3a85651cf27033c56a20f26d4e07c8ff354623f17126c24f5d36a07ce045566d31af362c03adf00b43967fcabbf34ad4bfc174e6c4c0107b2bb1406faa02f349abe4cdd6347eedcfa294d048a9e376564beb0e938d1fd18c94096bef6c96807cdcdc08e90ece0cbe38e9823546faa80cef1e96eac5f503d6fae918885d8481f2682b9c3fae06b930cea0d72842dfc664986e5ec84ad3d9e4478fd4c6d3932811e20ba077463ef6cb6ca671b3620d4389e2b706c812eb15f308a7b09cf0d50ddb29a908cbfaefc8c91725e21d2be5f6f55d668697ba805879da11d5432e4f2d6c70640be9c9d1b9bdeba1bf3b6fa24066e8376f99e8e34ad54351471262d385001dbcf79ee914bb6757eb9f7f70dab6f1fe97fc331eb2d4768956e567cb604627ea964f580fee6e3c8487daed88cd0cdc2269286215",
            "1": "86fb15da4d865ede85c56b0d975590674c4c58cb88de94d2eb0d5a298be34a6eddc029db6546d776d0a613904068678ed7a3420346b565b6cf358ab731ccfabcf3a1359e311d13efe82c4fe341ab664c06437517f9bb018fc93ccac3a539d4ebb505afc8d4478063c73e4d6236e18722dc0d9ab6349796e09134673e54df329df9150c57495b58aa5b531581a8d4d816adf340eda73c1abd08265c6bbebd755173f9ec81b5774f07c4460d3dc41d1c34a00d887ea91992e02d661cc5062a07650ba9875497d9c61b0ae3d7bf0bc652cc8bb83deb25a302b5385ab9dea1fbc777e15afab233888e8d3cb14d40329493186f6b80899eaf6ec6a17993c331220bb7772962afd7f4583e9b3328fbf842c4988602bfc3778da3d61a7ce1d460f33d4bf8660419b31a457a05483c83ee6dac2cb0fb905f79c4eb1a25ec1244",
            "2": "bf6921db1569057c9cab952420408bc5551fc5d2b9738c61dae1b5738d5cc81f6bf1464bf53346a432a7d563e6c795b1508e1616251c0e3faf91a322fbbcd6c39d8de250c6d2b6907c0253085b736425de3d68b27f464b1a4638c7e083ee7e91814369508a4e6c0347a68a7e83daa403bbf8bc94ae6d8caae01f3d6f38a45256c442b2407d555c6d7fb7c099da3ece5db589e33c664de53adca951bebec31769eac0fb9780cf9b3f873224fa3e59778a54511881b69e0b3b18b66af4bc49a24a11524a7bda222b040a7a06e90628b290d1b7587d2f106d75606522eff0cde6b8951a9ab605b99ccaff33d2b41041b4622491dc6e57c4c9c249c0bf79a5ae23579c30f38f912fabe35d5dcbcaf0349828515b6bc78b3b30311c4ceb9cf49157d8a57d291135b283a05dd461731c42c568ff8298ac12fd024355b0e9fa",
            "3": "4180de2c973c53050b5efbdcc7530d1276cefc073c689098e2d6fecc0ff5af35e2790262e77dfe9c3de2b77a873f65fa8a8a09f3ed70a4e22f853bea655bad2e96dede2b4fa168f2bca7a4acc14e77578ac5af2706567665f2b56842a7778021c19845f51d42614507d88260d479585828f943d1eab51ab3dd0173011b6413709e0bd264d93d59b77c1fd5f592f3a9ba9648f9711b6a0b09ba953111c22e3e9c901b6eee87dd19e5e46445b2806c5720265dfeff50f4262dc2346714fed568673a27754e71f0a074afaa73d6b16a6263909f08e32da0e8d0f7b3f064b684a43bcbe9a5694b83e309141dc477f7986659220051880fb76f0929e06e76dfec5a4461061c20f105caf7886b5115a32435d79707bb6bc9fb51b90c3238f8bec84ebbd4da0657d50ede8ae8418d72cf901b5410e3de961e957272a07e3f47"
          }
        },
        "330f4a59cc362c6d97d6100618b975c91af6f710e17a1cff25c0b8dd5b524702": {
          "kind": "legal-basis",
          "authority": "GCEH5NIDX77ZT7CTLBJVQB7KYWLUOBIH2PTQONTIEHMM5KQHOSAZUBKK",
          "boxes": {
            "0": "bca9ab941accf6e8011b3635e5c9fc5a941a67e2b8c4846ac6069d4f1544131a8d0ec18f22d253a815b7a3b8f1f1c1839659d393d449495646ed87505c7cb38d3ecfac24139484d4c11ba4a90440efb9e14e8a4cbe9bdccb85aaad42b24ae386fd3015781f9bb5aa18d823b024d0e1b2c7d07d32bb0783e998f066380bb142a254e092c10d9fb5fcbd789c4c4699aeb5e3dbfc840f8ac9f0d70fe1878e4d86bff5aa8867091687de21e16330330ac079f21412483bcc81aae3928baab582a9fa82b1722142e7a3f1f3a9a5c51fcebccfd9257a22d1276ed792b975ce2ad281156b28859634cc44823451956831d06cc4567282e489b44789d242195805c92da8ef8e20cb24be99a3849d082bb001e037a8d819d281d4f63eaad3bf39ae708c1f7800929afefef9023b6e35154dfa1382eb1782b551d049a3f5ecf01c",
            "1": "5a7aa973c2b238d429ddf36eed582e48530999a212ecf27fdb797f3736d3700c0279ac24b3006f5bc26d521459d55550342504af0979b575f999a5877a312b1c8cb9f99eb8d6903fdabeb330073db54178104db27adb455904e74ea5e7bb744bc7c2c94832a968588f5c8a5fe4ae7a14c7181e010178ed53e871d64fc3661e66d7cdd9f3c44613bf8b552aa028130f93da0bf60ed32275b7d14dac5ac5fac137cb0643b3c652516de9114005fe4b2f0b2de3def59359446955efbd478a43afd28c08151ff14d90be1500ca9a00ef2fb7e9c7a55a06de862e3135a8bcfbcea75ddc4c48affbecfa3ff3d7288563bfbb8b16b2854462e2bbe1f7ac2829f7a999dbe7abeca6d8bce5c17582ebd8b09743d54b9f405f79d7ddd6170e005178990f1e2c7d5cd4f1236104a8a0d4a734a3227864394b9d48d94e2e0b42c595",
            "2": "2063ebf46cc4bf7c6788875174fb596aced52e5b57a5e39a0b94651344f8805334dd279971676b442b5409fa462d8d3d418aca162a67113e4838cdb5399524934b25e648d83015d5b4b3bb2933eb06d142af23cc21bc45183ed80b54552c0e5956a0bafc23e4a7c4edfb768a256a3f76c5386b56026f5b4927db9b49a1f23dbbb2354bc4c58b616f0b0291c3fc5dc19be78ce5c6b73b1ad80fb668b5a7d2bedfc80c6617325e59595af907d5c628f20b7920ae056f3c93073110cff1f3cadb50f50a3aaa87ec13a7969ce3fb3954d94eaf6fd0e4697bb6398df0d54841e751d1f463fd8300e228cfef60f6b1a0a2562b8a34bcd7f3beb3a3e5c2a4d80c674db30b7a49c6b21ed93f7da367fdeaad80c84fbcd6d9506a6a1dcb6d6d89261248d89426ed192bc2b6c24302640909e7e6d6c61903124bbf89007e0f7e32",
            "3": "518643eb607dc300ca251ec4ede3b4a94a1aa2df42439503f132b4b94cf8a63697ed10b84ddf7173d9fd3ff3e193d9ca267f49c1efbb89bdf98a82c5c5ee37c40f8ef3352f201e05f864d88dee7c7d68109ac52cbc5bdfa7f78d5dcf657aeddf340e1db9711ef7d912ebc95982af639ff08c851d20ccb27ed4bbdf26ce157907da928bfd0dc26dac4767919b2c8f37e638a3980903fdadf63101fc6f0163f583663870c1a1137dada09d836ad61de1b4980a6162435df79dd2b30322063c53020d1c4b808ce08ead5631a5393aff9b02334ef9a227fff4b77848c34b8ac85bd4bb41eb65b27cf1a7dbd6821a62a861de224d0455cd036abfed9073cb9df5d4218e461d0aaf1cbdaff94b389006446bb37843963e71822edf44e7cb30fb56188550a7d802ee609187cbbbc0ab05f9bfcb7964155e094bb2c4d3114102"
          }
        }
      },
      publishedDocuments: {
        "4a24c20506a2a6a427ab937ffa5f8d125ac980bc19db4502053623143c388842": {
          "text": "Example Court, testnet fiction: order 2026-12-17/tipoff-1",
          "salt": "ca899fbec955ad40f92add581864ed724a58e8c28a3230e879adf332f7d785dd"
        },
        "9096f3188a40612c01dd7efbf740794e32ac4ca0e7cf4be501d5bf9746a72257": {
          "text": "Example Court, testnet fiction: order 2026-12-17/tipoff-1, extension of the notice date",
          "salt": "cd5b1fb7272afa393c967c04a80c79c6f8a1f43f137113edb31cfefcada5bd72"
        }
      },
      recordedTxs: [
        { hash: "240298c1cce1d38e2fb1f5e6e9af592878013f6014dce8bf7e73283b529c5a31", what: "npm run operator -- deploy --mode bound deploys the contract" },
        { hash: "8559db2a67ba5167866c415f9f9914d037608580a97678e1babe73ef63f19f6b", what: "The registry binds auditor id 0 to the contract (bind_auditor)" }
      ]
    },
    {
      contract: "CAZGCHWEPMA6OCZCUJSAEUNOMCYKCBVIUIBOWWRSFFVPTY3YWYDCKCEI",
      token: "CCWVFUQLU3BX3ENLGOYTDLH5MU6D3TWVD45BSVHKARBHQ4ZF5FIHDEJ2",
      name: "Guardians replaced, Dec 20",
      title: "Guardians replaced, same key, on the build warrant-dec20",
      summary: "Three guardian processes make the key with the commands of the guides and prove possession of it to the registry of the #983 fix; a confidential transfer of 6.6 XLM goes under the key. Guardian 1 proposes replacing guardian 3 by guardian 4, guardian 2 approves in Portuguese, its vote naming the new guardians' cards, guardians 1 and 2 deal their shares, and guardians 1, 2 and 4 confirm, each proving it holds its new share: generation 2 starts with the same key and the registry unchanged. A warrant on the transfer from before is approved and delivered by guardians 1 and 4 (indices 1 and 3 of generation 2), and the authority opens it; the run ends there and nobody publishes the trail, so the warrant shows LATE.",
      date: "2026-12-20",
      guardians: `${ONE_COMPUTER}, four separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 17", href: doc2("docs/EVIDENCE.md", "17-dec-20-the-build-warrant-dec20") },
        { label: "contracts/warrant/evidence/testnet-reshare-dec20.json", href: doc2("contracts/warrant/evidence/testnet-reshare-dec20.json") }
      ],
      transferLabels: { "b0009a39565f43f91d25d08564f202bddcd61396a89838f9bad818eb0dda7d3d#0": "the transfer made before the replacement (6.6 XLM)" },
      recordedTxs: [
        { hash: "910998dee11237a91bbcf89d0e89273312a77803d399de340806c75268af1699", what: "The operator deploys the contract in Bound mode" },
        { hash: "c6977445b9e63a2eb873093764a8e4afd320712a94f543ed1ed16f85c946306e", what: "The registry binds auditor id 0 to the contract (bind_auditor)" }
      ]
    },
    {
      contract: "CBDJIMI5VROWOYCUO4O3LXUXC53TD5ADGGWRULPT7D3FCAHZWI2UZVP7",
      token: "CCGKGCFCJ5AXPOLOYILH37VIXPOLW33J42RKEGXPYTFFRBKIOFZT3NQI",
      name: "Guardians replaced, Dec 18",
      title: "Guardians replaced, same key, on the build pinned as warrant-reshare",
      summary: "Three guardian processes make the key with the commands of the guides and prove possession of it to the registry of the #983 fix; a confidential transfer of 6.6 XLM goes under the key. Guardian 1 proposes replacing guardian 3 by guardian 4, guardian 2 approves in Portuguese, guardians 1 and 2 deal their shares, and guardians 1, 2 and 4 confirm, each proving it holds its new share: generation 2 starts with the same key and the registry unchanged. A warrant on the transfer from before is approved and delivered by guardians 1 and 4 (indices 1 and 3 of generation 2), and the authority opens it; the run ends there and nobody publishes the trail, so the warrant shows LATE.",
      date: "2026-12-18",
      guardians: `${ONE_COMPUTER}, four separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 14", href: doc2("docs/EVIDENCE.md", "14-dec-18-guardians-replaced-same-key") },
        { label: "contracts/warrant/evidence/testnet-reshare.json", href: doc2("contracts/warrant/evidence/testnet-reshare.json") }
      ],
      transferLabels: { "a6a8eaca9983a4babec72ff12bdef0193cfabac81a0e2e8d6c83ad4d46b647d5#0": "the transfer made before the replacement (6.6 XLM)" },
      recordedTxs: [
        { hash: "596727f3e47412334b51d139ab5c089e9f778d9d01c763a3ccc35f19fc82251a", what: "The operator deploys the contract in Bound mode" },
        { hash: "d6e2a51820d0f522520f0d6f172712c38891714fd4b640cf93f34316404c01d9", what: "The registry binds auditor id 0 to the contract (bind_auditor)" }
      ]
    },
    {
      contract: "CBFDC27WDCVCTC62QDWIEKT4CNKBZ7YF6VGW2LWWLS3GPYPQVWJXVACW",
      name: "Guardian processes",
      title: "The proof of possession inside the guardian command",
      summary: "Three guardian processes, each with its own state folder, run the key ceremony and the threshold proof of possession with the commands of the guardian guides; the key is in the registry 101 s after the start. No warrant.",
      date: "2026-12-16",
      guardians: `${ONE_COMPUTER}, three separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 6", href: doc2("docs/EVIDENCE.md", "6-dec-16-the-proof-of-possession-inside-the-guardian-command") },
        { label: "contracts/warrant/evidence/testnet-pop-guardians.json", href: doc2("contracts/warrant/evidence/testnet-pop-guardians.json") }
      ],
      recordedTxs: [
        { hash: "73dab67e74aace2ca9c9aaf15354cc681b79fc56b5ce0a740d31ab235ccc37cf", what: "npm run operator -- deploy --mode bound deploys the contract" },
        { hash: "42d1e8e1e26b17500aa1c34459e9706f81cd7f7b948ac94c86b0abcc1f03129e", what: "The registry binds auditor id 0 to the contract (bind_auditor)" }
      ]
    },
    {
      contract: "CAUKTL2VEDPLQUAEFMOFKVTV54PRS2MGT2ZGYSODKMS53EVHFE5NUZ3I",
      name: "Silent guardian",
      title: "A guardian goes silent during the proof of possession",
      summary: "Guardian 2's process commits and is killed. An hour later pop_restart blames it (pop_silent) and guardians 1 and 3 finish. A short-lived instance: its records were set to live about a day on the ledger, so later reads of its state come from this archive. No warrant.",
      date: "2026-12-16",
      guardians: `${ONE_COMPUTER}, the proof of possession as separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 7", href: doc2("docs/EVIDENCE.md", "7-dec-16-a-guardian-goes-silent-during-the-proof-of-possession") },
        { label: "contracts/warrant/evidence/testnet-pop-silent.json", href: doc2("contracts/warrant/evidence/testnet-pop-silent.json") }
      ],
      recordedTxs: [{ hash: "974f8a729b436da37c6c04a756c18ff67917e5fb878bb4df66f1a98690602b71", what: "The operator deploys the short-lived contract in Bound mode" }]
    },
    {
      contract: "CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC",
      name: "Phase 2 build",
      title: "The warrant-phase2 build: the paths the first runs had not reached",
      summary: "A complaint in the key ceremony, a key written later with finalize_key, a notice date moved by two guardians, an OutOfScope violation at publication, a BadProof violation found by challenge_item, a warrant rejected by two guardians and a LATE flag. The scoped transfers were synthetic.",
      date: "2026-12-16",
      guardians: `${ONE_COMPUTER}, the real guardian, authority and operator commands`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 3", href: doc2("docs/EVIDENCE.md", "3-dec-16-the-warrant-phase2-build") },
        { label: "contracts/warrant/evidence/testnet-phase2.json", href: doc2("contracts/warrant/evidence/testnet-phase2.json") }
      ],
      recordedTxs: [
        { hash: "08f3027483f099e4038f9dda607bb3ee05ce177069d541a95d6e121e7fb01df7", what: "The operator deploys the contract" },
        { hash: "8464ee82a9139a54c34e0b97cf9bbb72191ee15f8eab198a3a32eb8c1488fb22", what: "The registry admin grants the contract the manager role, after the key ceremony" }
      ]
    },
    {
      contract: "CA5DGMUEXROFKU52SPAPXDVHXDPEBXM6EJW27MWNCZGIHNLB6P5WNFFN",
      name: "Guardian command",
      title: "The guardian command, three processes",
      summary: "Each guardian is a separate process with its own state folder. Warrant 1 is approved, delivered and published at its notice date; warrant 2 is published only after anyone flagged it LATE; warrant 3 is rejected by two guardians; warrant 4 expires with one approval; for warrant 5 two guardians approve in the command's interactive mode, in Portuguese, and the trail is published.",
      date: "2026-12-15",
      guardians: `${ONE_COMPUTER}, three separate guardian processes`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 2", href: doc2("docs/EVIDENCE.md", "2-dec-15-the-guardian-command-three-processes") },
        { label: "gate/deployments/testnet-guardian-e2e.json", href: doc2("gate/deployments/testnet-guardian-e2e.json") }
      ],
      recordedTxs: [{ hash: "361d050fdbef53f78af0095913c58dfdbca9c636dcf4979a98a94c7c61faa24d", what: "npm run operator -- deploy, from three guardian cards" }]
    },
    {
      contract: "CAN3VAOH5HXDZZVJRDNJLRWC3G6THOFPAULBQTFYJYUKEGF75KP36TLF",
      name: "Gate cycle",
      title: "The gate run on the OpenZeppelin contracts",
      summary: "The first full cycle: a key ceremony with every proof of knowledge checked on chain, a warrant opened, delivered and published, a second warrant flagged LATE, and guardian 2's WrongPoint violation recorded at publication.",
      date: "2026-12-15",
      guardians: `${ONE_COMPUTER}, driven by one script`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 1", href: doc2("docs/EVIDENCE.md", "1-dec-15-the-gate-runs-on-the-openzeppelin-contracts") },
        { label: "gate/deployments/testnet-cycle.json", href: doc2("gate/deployments/testnet-cycle.json") }
      ],
      recordedTxs: []
    },
    {
      contract: "CCYSFRUHWMO5GJ7ADFNJI6FDG4NRHI7WXF7P5SSZVYZYE7B3YU3P5E2Z",
      token: "CABV7N2ATSCQUTLPJOBIKZN2ROD6YX6W7LDOT2QEPCWOIXBWCXWMTPWR",
      name: "Checked delivery",
      title: "Parts the contract verified when they were posted, on the build warrant-dec27",
      summary: "Two checked warrants. In the first, two guardians post eight parts each and the contract verifies every one as it arrives; one guardian is stopped halfway and goes on, and eight wrong calls sent meanwhile are refused on chain. The authority opens both amounts. In the second the authority publishes a false blinded point on purpose: the guardians' review shows it, both reject the warrant, and after the notice date the contract records the fault.",
      date: "2026-12-27",
      guardians: `${ONE_COMPUTER}, their commands started by one script`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 27", href: doc2("docs/EVIDENCE.md", "27-dec-27-parts-checked-by-the-contract-when-they-are-posted") },
        { label: "testnet-checked-dec27.json", href: doc2("contracts/warrant/evidence/testnet-checked-dec27.json") }
      ],
      labels: { GBSQTXO7PJU5NMRWGPYAFV7DAWSFRCNEPRU7VPVROBYZWDSWSTVDY74V: "Example Court (testnet fiction)" },
      transferLabels: {
        "d436a7fbe4445be79347bb4ce35d56ab4e291c6fad3d99c31d1074ab3c8e2fac#0": "transfer 1 (Alice to Bob, 12.5 XLM)",
        "220957b9852e4a7f103f6fc9f3d9f007bc5a24bbb6cb6a03a5436a076b960d2f#0": "transfer 2 (Alice to Bob, 7.25 XLM)"
      },
      // The order of the second warrant, which was rejected: its text stays sealed.
      sealedDocuments: {
        "021fd4ab4832f57125a0bb3d9e1b57a96d7888ceca3cb4509e5faa1b2a2fc0bf": {
          kind: "legal-basis",
          authority: "GBSQTXO7PJU5NMRWGPYAFV7DAWSFRCNEPRU7VPVROBYZWDSWSTVDY74V",
          boxes: {
            "0": "a3b4f3b0527104395ccf51a2eceebcef31da2a209f35332ab431555fc5dbff46b7ce4092d87b93497e81321639445dde13480368313b2187207589c44df5b25ef820419fb3d674da16aa69d06dcfc15866cb13ecc587c32814cc61013a90842ce19e01903afd1d1d1f5e188861c73b005e84e74994b3295d1adac5613e6098a56352e727bda944a1639175efb00babdda4a8ed1379cd056caa6875e24de1b2864dd09ac248ce18fea790ef322b276630794069870a148b9251b854346b933ee316e2e92043c98753ca13d32ef3e5e5814004f3a2d7cbe8720dda15a9a629711134485e0ec46502b77a2e42e6850b30320dfb69a4517da94b99429d0c3e50b8981acbdc5b4e9c1e4d50781817a5a7fb7372382c122e3f9c479009e03c273e3bb4f13bf143ef476f56015dc6ca204650b19634565139b7ad1e9345a2264810e186221ca384f11ca833b80d73588cce2d3b4a5eb7544f7fa433d6436f0f9b24c18250ab8bd579b6a513489d5b9f46526d17fb919c1651594241a906a3eefd1a34b935afff958e2540b95795adeb74bbd081aeeb18c616684addf0e9b97cee6cc73c2bc1ac3f0110134cff22ce120815d97077cb9f7f76df31adaafb619bcc784600163f521a4320dc76d2a11ff724520fd9f974899f03543ccae769d7ccb190cb8382be5907a21ebd220b552102b5cc39a3820662c020fa11b282caa7ff8e4fe8f2d2b9b06eddd11a5c53d96dccc4cd1061eb9a071e1581bc8b4b419f35b9d0e7b191c4815f4a64d3dbb49ff078e8702a2642b196e7324bf9d35020eaa579e7ecbe2aaafa3f2e098d3589b35c53b869adf18cba94c961bbcbc7b51c40159976e244ef78f7d819bd1539a835426bc182551e525348a3fb2ed03caa8866ac06d30259b98297bf484fbc08fb6a814f3fa2af6dc93d0a6fae6c681c1aff9ee62ea06737b7ff206ab34ec75c1c0e95a444116380aa0a66a460bafe3b1847575632f8a1f183b1b17374dbb3f4494794e7f082eca32d1794bd3a0eb5a58835d65eca51dcec4b028c95323d4ce8186bf72988078e45cfb0268ec087744acda6a9bb599baebd27ff0b7ec967ccef51b0d3a69b16c832303cece1fb76613d6066144a4b7ebaacd95cfa4f774d4fc2638bab1520e4f349c287c51044591c63af107c3da770e7ea3da08264228739b35e337a7330c529500135f3139363d04dcee9634c4f89cac14a285ab4b394c80ea54d7218fd69d94fcb66f2d522bd59fe48319e3151e1006972aa4e8915f90522cd9abd14c4695f146b78427c9b246cf1f2d2249ab657c69cd1fd7b5822905fd922e611a255dddb0127320d7449e3b01de83603e205926d10489c00a00041ad9f12fb384080a5a1cf8980d5593f0c9dd638a55308725cf98147477c27763c96db7f27b9ee30d3138fde90d101a42010c78f17c0941a47851a46cd96fb54c0dcbd30c69e0c32874455bf35ea6ca300edd37474d2edf9f84d6832b45b2d654f2265a19f759f10f0a0b70519a6697d6b45cef087d40560da2b094490cc39d7d4dc8d4564bd52a1970a5b055b667704faf608089b7082c63c605b971f7902bce4ede08479e288dddea0b81a56041367956bfe496fd4a6ca0c6b2048840f5369afb82afb36d22e09c4ebbb98276167af9ae22698e0162188ca239913c6303b4b1f9d2b69a3d927f46c4a03f893ee5701d772a615280037437fc963964b813edb4ac0e605620f68af29b9435a741c6534bc877d44401f92c3e7bf114750b98ad3906ef991ff163716dcce6f0e72654d3cc4b395c2da14e3ca71533dc0c9bf302a312c877c7a2df0cec298360659f663df153d6d9c88e2d482af71cae6c0de79a83bcf42f307ab2bfea452f7487e274f584d4c0b9b3f0d194f43449ab7e2cdddbbcaefa9d32996b3d6a0542dab1609c5e5cfd3007513d011225cd8871805d61c1186c84eff2f91c8d334a3b121c55291d329e01bd0cca7c9bdc04198bb84241623d52fd1d0b228e05a109ee951a5de093f1feb013bc2cdfd7be8f7a119bf2ea55ab99ddd61f045c80b8fc0c59aa8c10ca904a9fa951393e2db3583950f1a32a21b55a8b68d2940cfd5d265981a6679feba788dcdc661dbf6edb0d54a601092d413ad5bc3dbebb79a9d5a6b501f5b75a1d23f9b02c082bc8596d7a681c1ef24c671c0e77348c02cf89eebe100c82de5045e42792972c4cbf6025efe148f646c5a2389474d479618169d5d5e0ec4e958ae20d97227a90f473c54666032dbdc86d215b4be1dda770f0e4169fe841b47b2dc0fb4699904271ecb5a893e582d9d40fff11b078e7fcaf9737bf5e0e117fad6dffbd03041c8d0aa890785fce3713fc362f03a61f555103840c4b8fb3cc5591afe20bb5075e4f275e550b2cda6c79a58c4d3fdae1b0a6c4f6b4acf09bb12943b401da025be5ae873ff59ed8aac9a931e1752f4e338f47c1a22b44b8cf0fd07c8decdd494237fe1a8bd390f5a209d989da57092fb1cfd7500236898c1fa4494ae4c8419fd82ae3844b8b3c31257031d03a1c5ae34c12b87b666ed5aa58f249e40d00b3825e3caa0a0b31e851255b409524ded45eef3ec94b49bfdc26edfc45c3ba9cf554941f697a683056bd75a763226a3817d60b709fda157e92bbe7ee314b354fdd35fe18a62ee36923a25cf5078a11a7c15fdf12d684a6927debe8d20ee9975687cf6a6b373513be3d50bac54db37ccfc435d9b060c360ba5f22ca2408057b34bacf8a47198110eca1b43cb8c21bbd9ff9b13ce20ffd9c48e942083053443bf2407047686837e748886c23b5013f9f57e9e6699603c48271e350c3cdd8f833f38d10d9c87e9b73c8eec78158d7bfb1f320451e56c1d5676e2a25e02f743df832f0c20e048acd0399959727c1651fccf1546c33ca1155e153b1f32f8ae293788d4e51f8340d12c041d943e3ead36cffeb1ee3f8221e496c19c72973c3b1c8330f77a6a18474b5108989b048198806ab5a4c53f2676db63ace5a0c8514381e5a84bc7a33c4c4775effbbb100ec02cbffbca7bb47501086724f6c0e677aba5b163c9d081d77ac828737d934bd0fe22772743751767630fe72fb65efa4876cb924f214cc61bdca6727d8a10bd1c5cdf0239a463e14d3fae64830a554034e92781568eab976fcc393730fa3018a6b321c2ca533c74e534339800a52c7c04996956ae12fc38f56274f751bc6c057c33f897b01bd55d4aad7e2cbe43fbbb98c5caf786892751303cb555e90e53bfef2e89e16fdf6b5ab86013e8bd6f411a88fa153405fd4fde61eca712452a0d7cbe4c6f5047d2c1ff50eb72d129233e535ac027b3c73c563ea7f4b243ff81907e9034eb002a9c7b779d64a3db53c10990dee0f0a73fb6641b73b967f4f74023c15c55b76ecf5da1d4f2e5d764e6094ec66056c9cbf7467aac1f8150af71dcaf82458c247cf8e171a91551c1c1ac6a355fdd3b04dd4f17e7a5a6c38a922651e2b248c5284f0b2c4cc73f20a96b1345d12f282070f3d28d0900e6a08db84639b9ff09a324478b93878ecd56b89186afd1e509d6413f1502005928f50a2bfb0c6fb515530cd64913d11cc66e98f31c96069e4c3aceda1fa99a752a0040c8ce0da43db3d959a044625f788575afd4bb13c38a3275a8262ba33884dbe6ddd14d10b91b77fb5250364a2e154c737ed11949d063b89b0149fb50bf44d34954bcc9d69a80056090a92afef55540695855ab13aff7fc0f171a1e9f35ddf222865f64123ebad6c1f73742a355f7ba44f270d0d0d496607d35de12d867050f027a56581a3a965b72c452e995e7bbaec2a7575f4587a338b7b53861b616545905d534d3e53d5a5bd882711146139caced7ecf8334a8288573841686887cb258194d2620e0c6723b14bbc82ad93e537e37ce8d529b20736da05ddc1317a5e0441e02828e5f23944e8d01b8eb05e401a3941977717a7def946fc29a7bee5d86716b45f5e48dcdc173db75e8dd92c788d84a40578d52ad457fcad76c46f1aa2b3d26027a25614e989a70341cda0e0963ca188689f9089fc418be23bb6171509495c4708838afe28114c0efb26946597ae54489f35a8de272e9123b3b64ca0c45812aaa5ac877393c4b812896ba097a58411b48d34b20a3661f6f04477174aef6a94d40254efcf02a076317c3ca0af7808e415a2dcbdac5affc1894e803237a45cf08b180e0aaf8e98c031e8732cc5b21f1ceda54148fecfa86a8a503da8f62c8f8e87f1280b1ae6aed068bb3349444fbfca45a248e50175961166b9d57df69a5c9f3308c3612b4cb7c541717576a9c0d7a9f25f777d9890fc5b02623ee0284fb9188799711e2da519e81f29acc77d069bf950669b87588df5f986a90232f321c6a73d87764e09272c01fbaedebf47ccac67b4715695eaefda41ecd2db299cfba3f7dfb8728303c24a553e69af20e2391e85b1eaea14686f43136e4ce235ce4d4d1da16be907e5548412f001bd1290bff0e9fa83212ee81eb2755854e57b7bc4ddf337ddc0f957f3d9b7c69cadbf6f9d9e12fed6e148fbca71a23e41a7a4d161d8d409a1e8eef0409f0064b2a1e07f668ebd2fe361f61b9fb77dd21aac6887ead5ab7799df700f9c3c9a1ccfdc9fc31e417991fef5362cf333de38e0ff20245748f963c970bda901aba06f9eaf4b12694c0872fc5b500647279fef078ecc95fb9a9ee5665f2792aba01c25443cd9c2476b32d38650d00444d546c3eec059323d5f6f3238cc03c9220d5c983ee33740b15618edc73dbf32a363737ae4c6d5eb54089fc8b4ea606a6704cb28e5b64bed9f077671b2158189db1c1dcffd71006e22ccbef4839ebb390d921e9fb17ada81a44b3c5c5bb1d3d8cb61990e775dd41ca49fc60d85cf027d9b96936bf756407b5f304bc90a8c280a801e049055e5bae539d5176ecf2ab8d4cc45ca59975b8d9ca353f5aaa5212ee986b25f20ec4d663aaf41212fa31661ea52ebf5ca56c162bdd3d137239ef6fa6d21f35231df11bb71aa82043f04b05b38a167e26848b0a7d80bda0e9c75fcd8e837ed2088d6281a9bb07358d18658e5011d15f1a187a944295b98f5236563497f950c7154529081254a5e77a2413d6c9017ce54a01b98159fe762ff30ed72deef4d2376124f43fd0719ecde852b317a697274dcb72440793aecc65bdce6b9354c464750f3158a2034237b6f6b72f551026f8ef498a2df20e151a2c33620327a2e60783ea14decef329c73388d2586010547b209d18c587ecb2879e93c58665624f3689963a4fd88c27aad6ab13cc5aa678c553dbb9b5d0dcf4e0971bfbf02112048eb76540b724458308d68285a5d1600a6badf656cda73fe253ca8c206814f7b92406b08881335bf7f25926f93449fa10d1f28ce05bd7604b702335e58b551bf9d271e4ab324e1ad1fbb9473a2d8ae14fc4deeaa282a417e868f04f471c2c454f105c0fef386d8e166480be7e79e1141b44690d7b786ec05a7113321fafb8782da279e3745453a30f29e5340a62ab1b9ea9b0a45832836e0bf4cebcf4b29facfd9b755b79bd4ef0c8c4259a080a7e555cf7ef26be658cbc350efb2587e75ad10101c5488598840715211689527693bf807cc52ebd98d47b92425e1e806437d48ccacb5d2bdd7dad21b87def2a316e0c95771e9d2229861d54b56b69887b3b7b92ac481c76dc7b880106dcdd2850f6f8ec67a549b5b7358b87aaffdce7f7ce6f417f3c266cb0b9ab7016d5311ced96413ce5bcee45c1119160ffa841f3d8d2b82d182e7b358124411a59b765e1f59c3bea402d31d1ef6ab962c0d3f225ae6ae390ea04699886cf276ce5ec3935ffc3c5524029c281b4ad06c883801a5482dce687e9aa3ee21f397f75f6ba2af50e4579998b430c3fea4bed226482158523008f71ed56ea6a3ad167ca344e9ad051d21b8c1476da4f9e7ef0b888b98d61400f9acb15e94db960ac298e2057b7fbc5e4b0d974519f648dc18794c4a8f61e727a078037b818c8ce6cfa46681fc41904f1e5a74a91643574967a46c36aae38d44c1187ed0741646f19c1aa2e53ab58a78a37669aec69075378f271f6e65204008132c63d208b366591764563b8a7e08d4f428203412a14dda35767ff6706c1a9af428033c34e851f38c1e5ae1f69f3dca49abddb80d87b4e15adae05a334261a939964fda98d092760e89e6c5e7726b8ac8bf302c654e8ffe8e4d6ec96a376550f7899e9bae7eb68a3ca289aca6c52da2f",
            "1": "88ade79fd4a9abad9c25940e76299c40d784717a1ab5b5c6c4b2e63e675aa108807a2f8de12b4fde0263071b8c9eb7414ce12686a1fe186ab99b83899faac5c95121d690cd66d4fbcc2fc24a9268383a63eda26a6b2673423a6f4e8c89b81057eb9ff803d5fc3ee36416625684c0ab58c140b8f042f79811dd90a341d5f3e966a7751d170cec94e2728f35c8dbfdd8a147bf450ed1e17e01f8c77b54b0770941c716bb554fc05d746272eab3082a6572cbb92bf094e9d3eeab7159537dd0fe5f62e2b2ac8ff3d00a4970dd0f08703ffcb8634e746470e81a811bef6fb2d889fe62cefc96c08f879023da73cb4acba9b8ab4d5d2b387db5a939f66af271a06b6d5049302b97f4bbd1e11e4f1a7af1dc5aabc6981fd696a63c561936050971a36272f52c8da614fe0aa9abb003e036c00ea083e0c3573106dc11ceba71d3168f5a7f06893ea5cf36b41e6ebd01303662b8b5223dfdba009c192560d2857880369611339647ab561e654b7d5934de11edc8deeb1e11c30a1823525b90961b3a17f8de3b5ead6d8bfbdbede908393b9e0265acacd657e7b0047e0f20d8669ae50e1db8e1b4224f2c9f612924ba0f3a54932cb356c076fd77f8cdda0118258f2a26694cd9438a6c9617ae0ade4bf986ea655c4d67bcbb4328af9cd0212d403bedfaa2e3fcdcdc4f185aa3b495a4872da18c28fdf34ae4561215ca90ee3fa68a70520afe1c6093983c99959abe139b48bd2cd92791babbb4e368e559c266c7c46055b1bd2f31c28ace6ab14598260554ffec2468c5c508b2e1bcb4927d2ca8e9e255bdd5fbb72600d0612cf98e0f902beaea13ff3a25e9d7c1d7b3f3ea65b86b5a64b6c9e0724ce9d4a8bb338b73834f68122f62dbcc951333eee67594f092437b2340497dc088273c3bb07674c4bc4032a894a9da8456b0772a95a32de799b82ec62083ee00be6118aa73922ac934b7b55c4a311739e9bec4d0f29b0322549aff427a3292c8ecf9c2074dd77c9dbbec8ac9e701e371203a8c6c127e1bceef6f0e2ba8853e27c4e296ce3121c6cf779e5dd228f327f83c34485399f079c5f5ff2e1acd363ea0adc6a049c68cde62f3f6b88fd0df7ecc1e8d16425ae87bcdec12fca7a5b8c42526206634f3864e6573c01522b5f2ba4a5616febd2b94aa2432a7df5e3cab99f9de0435f4419aa2696be15fff9b0697554083f2fb8c896d8bd06e49207b0ae33571034de80b32181e7e06d05def17f3281a9a25738d428d7722c5ad6edfaf0c892bffaea3c9f1aff8a2856ae1c80c3dfb4555af8b8f7aa4973c2690e4b2de5128ce6d203203f1b3ed3f8884baa6b9683585200d08f74a35f1f82a63f25b6f3d993a9482cba56128ce5b452f21674a20383a95daefdbd6a72bfb018b7d327e6c2ed5593418e9a9d9c5104e639946bdc34fd3d3528cf31e93edd07de7ed7bab35b72e76802c36df9ce024f911911b3b22f4c02b24affe5f37abd81a8d5cf3751082d4b76d34e8a87f01f7bff1ffc48a1d01c473c65c4e772a6a5272f511b81caebc036edff90b2ae3dc95fe755537821ba601be2cbf5cee534b858d6df7544d5f9e1768e605f0e52a26634b2e93fa7a23d372de3a791d3577688237a476828698abcdf7592c657b92552891c5b28eeed50b85becc9fe8d04342f765b1847871f0fc99906b98bac91e854ee65b6e286dd1ee9884504db508307f0a75e47eb0b9deab2db48a2307e02a43b976b07849c64d30300093ebceca0e84f0f7b2f5f33e866aeb20071cdf4a472c9bc13170ce7f8dcf05beebd1ab0a79094d13894cb4b129a4fb77c88c1a5ada0051cc17480d70e610a7629df26d884c77062a1ce25ab9af43bff8ec7e61a84e406f20498b868d9cb4aa640e7b1f735e09fafc6937a883378c8e02861d51b3f5f4438af29f99541b0e818e0eb43cf6856c450f3eebf30592cfbcf318b4c9e2912dc948497a968426838342aba8bbc31e0b257b0b6529d204c52281c4315f4ac917616001b9aef22914a5abb34af6b268c78c70ea5a5cdc0feb3f82026e7334fef7f906426d35bd355cb9161dca402781d4ed74af856d5507079185da63386efe0b26abe757188e528e38a32f3119c4e1b710afd176f7e5950dbe1a73809612d408bc842465de8c405432c9922f5bdaf533326c0083bfb97e24f3dfb53bc10447d982cb7332512f532f9be218bbb54650d0d943c04e71dba854856619b334681ee835db73d29c36ce3822fced0373b2ae180b6c6e921e52f5297f5a9379c3707e6109b8e21f0480c1f546a2c5ae563c093db418a2359deec972b7dc88bd70fb608828ef009516398e24a67c49c6874159f09a04382e2308042ee897e22cbd4e896e70a5260354096b6ebf681bef138f5d2efb2452b6afc0c1e1f6f1a8b8d34e236cfea1e85ababca10ebdddce757eb9fffc97666d6a53a9bca4b2bd49fda47b80b04006160143e9f12709f8f69cad2c39dbde3e86a6dbe08dbfb910db26656f82293b2b8a2d61dd5621c532ac852a6d433b236c1a5278c886ad0f1bf9138e756ae7020bf6153b0824fb65b4231695b5c616695afc41e124a10395dcdf584b4961d2b21d6357ad0e1d6b823d9a1ab3b85a129eae2db3af97846408c60c390777b5120c023904b353aa1b0d171d0a1636960b77ee5c28ccf42fb43d95fafeea6c94f6f486d1264c72150df202a6a2a6167f8182cadb2a84ea58f6fbd6bcfcd14b5cb8d788acdf2d0655416524aa396c9683acb27892a92e53c7a379847542b66905f6d7940c120faeba2868f894b5057ef39c21f7ebedfb968017ce30b385dd25c7f0852caaa9d362cec373c2f9502f213c0e3eb5705de55990c1693213abaa4a41b3fa9970bd6b6ab07a628d7224b59caff22131b892f655a454c6fbed1f6b8e7fe50391dbfc18353cc364c8f841581dce5a9cfdc915914753ade95ff3393bb48b5e8151fed675b86bb194fea3be7b3600b762895989ac9501d4687911b4e82a61284f5ac54a835a529542518db9d1995be78d104b21c1b6fa80f3c978dfd829ea30e53ea9d343fdfb540e0c451952c6386046cfe8c00ed049e8275cc25728a2a7d9a847bdf2968f813def31a6bed18cd80a993823a03290cd214a4322b0109a6a8e957b3087480e4655ea5443d5c82a1e12a54e1bcba5c679c0b33bebc2370297d34bf1635fd84c1dfebb6e80e379295274e34ec0cdf02a9f5b0b0ad3f1cea3d142f212150ef201189740f38588ccfe54a5e16e9592a88c256b7fdcd80ec7a9a5d37b03963fd3584b97a39e8102a6c4cf04c186b121c623475e560c005b963f6935d820adef46b274f7392ef8493c1a4f9c4bdea24d18c39352981d77f5fd61c3e7d04d1de8901a05c094a4bb5a9b503b08c6694072da5846f1954a54ffe458cef3d1439c51801b816070bf38766b61c5a54063757ff2298a00c31094c5a638782c20e45a3f284bea4a55fee71426bd04d74320e36fe9c7745a754f102ca240205ef174ca49c5a3f34a7476c3b8d4b2ed40400e8ca692fd70d509cff17f44460a4a75d2e0a56b49214f4e6185a59a5a76f327fb76a2f42081c777ef08803390c0e28d3c8ea856b2ce87e218c1a4bac7c6a482cbd7083e58dee62516e84b7730c8b4408ad167146d9739ccaad4f9c3826e5d27c90fe582d849e2a23f375fdff4329ea14ee2b9318aa4d6e28bbef864183add6095803823b882e5ca0292af82c73942aea0665a5e582512df0df962463976bba2154bcb247e6e69315fd57b6a4be998d66e13967fab88f56b061f5a567e2ae3884ce56dba27f3962af78198a991e296b0d8026e3d331ba2f2428229750b072d2ac80ba08e48d00e412b4b3137ac73b12458c336494d46ca312f0073c6e419dbf66aa987c554f53bf2d7e3d9762d87297fc6ea8f4c63ab4316df01a4656224cd22d61022dbea31488c4de3b477f9f5eb473dc6abcdbeba7b1515688b93333a7a91a179e74dd474efec8f00e7296ff3d665ba1c33c1572e1bf8bd5e876d8e731d2427d8381910f3a5e21667748ab43e990e4f1a32652bfa2eaa56f540108e7d30b9c7e4c27f86e78589b73e15139d3182d7e1db63a94c9ccd2fa44d40cacc79e289e79cbc7488f1f57cd4289384a16cc256a4fed1ee2f55b420e2fdcb3500a99bac81237766e8470fcac063d19e7307bceca804f449bedb66a5e10e962f47bdca33d074dc7a8bbbb83b979cc10fa899b548d16b63eef00cc46c5c903998b0cc7ae8eb4f95e6f85910420726285d69716599d3480d8f36c52d79fe28764d76aafda6df047cbca51be8723ca3d1190683658ddcf07ee2e0838deb35d9d834f41781d035f28ce73367d4ba143ca401f219667cf9afaca6a90a46013b4bfe5df5e5dd9306067b8b89d4eb6c569e57fa4c5330e5f6c2282463a28c571af688deb6f071b2a76ed411e66fe6ca6e20d65b1007a7fc21a42500aa42759bf248ff207ac05867ff8ad5493a63bf057bd97bba0984021729b89fdde5ae30792d64df11b816a681604ff128ceeebb687a395ecf3d2a21b2d29c0ea3e636df70706def8081a38c76246ef84878b7abbbaa2e53a4a3446b2d6c303213b864b9b3ba322b03aeac5ec64795e0ad53762025592e2fe76f7dd302a8a3ef7e2907f41bab356908eb552101bc37b107be4815be48d7bb9f761bc1afaf6aa916c4925a8164e7d7b8331e61a6d9439ddaa00e8aba190b34343141a8f1fae2ae6effffc52ed7452e8492ae867a51da78af2a2980bcd0a1c7cfed2abe110360d88d8622d8fbbe080c6494f7db5a00207c2d73bfcb1461d77b0d71d9f7c1111e74578d1cf91824f4063ea8bc6462a3eeebd46a33fa6ef97992baf303ce2c18b3bcfe7f4797c196312adf9803fa07dd856ae37751242fbdccf6581c2d5f98531912b71b07ec90cb10d26fa62f37ca1bb117d9109c0f182957daf6cdd2acadb12ff7d61a8af93ef4dafe4d2667d3a16611be2a128a604d38be66e9b353986f70fb9958f4b17036f38c26ab31273e899d307206b73ccae5abad5931aa18587f5aaaf43969d800572e765e391f411fa7c319d41545c68fe651d3cb3b70045f983d58297d277ee4f9c519ed389076eaae0c5bf1da7d892a5db3ca9d92f9b901627e2bba0989d78ff5f78c1760bff134df5ae8428f621ddb0a1d7593add16c0e06e48f3b9f88574c6689ce51f1e0b0c653a4f8338f5fc9de76e79dc98b08b31f4bbfa19bd6b8d711c6ec10b96e54c575241213efe88a219dfea0827885e377b5dbec2bbacdf6a6d368483e9bc01e61ea77a46aac98d092274615006ef89574ae08d6167393f390106198fc59d5b9a7b31c4d150e7223441f9c6943c7375207ce558b59d3e80ba14d9b3b630ba73a28fa63911281cdcb715d86d44ee4f67cccea98734ad3ba3cd2384dcd0ce0e9f7405c11fce4e3d34019bc6f8e23caf980f5f8a00154312b6624f995e6ddd10a2892dd906283901b46c2c5df7068ce83cfa943d58d9c3b9acc9e12f1f1c1d4b81ff660888d949d4a283c0f664b55aeeddb8c410557836f49e118e6d7658320720f09acee4bd0326eea26a950f55b4aaaa551fed9fbc8f6175b99b4a105e7ddd0059d8012da7ece8294f883e2e0f029268468ac0153d74c464961a5b6735b7c660045c60eb48ac84992ecedadbcd1f93ca037d6d94b7fe309cbdf33e9c0b6293aa9f16bded6fa475ee02704b7335944a04b7929cc51a3cd84cf9f1b24f24bf458e1161090b95bc0463c34e37162fc377e3aed32db1934062c2e36198c0987b1616875ccc01279986dcb7d74c749cdecc0f4ef1c4e7ff4aec157ccbbc9781517b9829cd0c358a3f14ae054c55b94daa3ddec31e7e09947cfcc749c31382bc982dd785d38faf54865e990794bce27d5e2b951f37982b48371c07a66ff9fd741eae84310da4e1bc099a532b265416c091b87ba5304f946794538d3be1a08877543ef809ee5c7271e69b6ba62b20aa9f5a47fe489a9d48b1858586f09e20e4a862d70b387bc1126e0358a384c1d0058d24dfb0cae126c43dcc7207793ea99395289d6b99221debff703daedef53f327dfaaa699f951da217150891fa6a3b54f9aa3a8cabaf318ad5c15d695314879dc47de4d285db49d80f70fa7be5e904b707ffb6c8b0d96fb8e4006cca1716b3ee8f5c7dd57771492901a76c4bd9e891481fd7c579d0ead8beabf5154397f2bd0cf52d8fc5456c41fa70cd55d31c0b536d19796373a365aed",
            "2": "200e157164ce28ae7fc39c1f7df80fd921d70511e70f3f38692923ba781a2a679a3f7e73a2e75221f0bf8e99d19baf04eda76278536dddeca5124461e93a4415b63f119bc552d619d0891cd0fcadc63f893a1e3b4bc632218da3501e5c206ddbdabcdc7c7578a7e3eb84a2e708b59cf70b53f85924c0305fe5f22920fcb1b123155d0bcec331f5482c2334aebcd0e445f2c851084b2e9747d0270a3420310e15a47769fdba31509c3e9e959a4b1bc00fe3e9158175f9ff982b32775aa41898df7ba04ee4cb9684d6a3049b162e40370d7a297b2c03a92d1e0ea05e31c0c24decd42d61710d56729c2feade20867676db66f06d2905525809e2dbb0dab428d10558cdb0c48c7d63f3507879d26115c1cbf3c9ec07b9b16b2bbda962c1068b5f1889cfec8344769051e7386a3c0311362186df736974ae1f583b3f8376dfdb4aac14e8d63cf84e9273d0161bff0726d26efbeb1f5d59cad0af144b486c34791d0f2c9586c5f318c5e968d94c39becf99e9e10e0819aee54f1099d0cf5fce8dd32268e6b25eb80a7ba0060a71fb750d5ddac1f3f85dd88157f82440bde2c4b6c3ef79c3de5281f59aa27c90ad7c73e2da5225b1dd5be8e0f3868682ac6163a80aa2a6994b62359f54fe679c6f556c7560156a8470f480584b22ec8af8b3d22caedf92c125be4ded89f813fd920f1f9825d56bd5d1ede41146552d57ed7ce1cbe4ab86c0dc6a07c1fc3358f96a9fce3669887f95740a56701310535d012798886724a4c4a9b4deb0d2785afcee3e31490a679670edbc3fc5c0cc5e8202e35e5a8751ce9201a14d6403ac8582194002b54aa0a28f2e54869067ce0fcb9c6d0d997a509f71b736e98474075d2b76825c94fe3db84ad187f984c9829635bfb93a95fb1a44c20ffdfc49a545acdd793ae68e22bddd56639e1d93b3a2a180ba9f8bf583e8c059a9407d92133d1ab2508ffc450ac2c6c87f2cbfd23972d4f98c7ef9ecac23b88535ba3f80b236752cdb3b421ac55d834820a6f6305e6783c37e713d12d6911562f48611aa0d8eb822c771d885bb6d90e4ef8f653aed0b95e6cbccc32c155bd0eab5d18dd63ac9b0c6189607478dc16fff0e9e7cb382e15ea285a5e90693cdad9770730b66426da30d0da35390eefd7c74db80c6a42a5d7ebb21d3e02daf216113cf4845d722de636467f5157707964c04151ffb3b9d7bdffb6fceb964ef88f1df63960e61f768f425199b4c1253aba872ddf3d0a100bfa9816ff82a06f60266c0d21ff00c228f54b0086adedba757359bb4036bd0a16b1b29e9a8ee11deae910eff00d4272d8ec2db05f2fb86170d3780c6f62a5b3dccebc7c830f0d0a23fa742202f7890cf85132ed7fa3c018eddd15efb062b72473b86ac2e0788bb3ee77a05d81c05b32ad03b1ecec2952550dc8f9cd21509973cd25b8a744e4de6ca34982e7c2bed840dea1cedef0647a5a4173bc50f7de581d2a26fd8767297d329153735fef5a0047ec4e852943a6e7389b6b0fdfbef1a7bd79ebcb46699c7fad9094674985b8f5163fee37edeb02ce4c80d18cb6b230f4a64c64d43d0aadf45c559aff010da88d12f6ed68f005728739b18955c89271db8194d39b8a8b941267569d9e01cefd0893e83ac919d9ebacd442a815d749e65f61d8f9cb21a8916b62f10551cf7110c6a02c3b87ad7412af3ce171f96d7bffa08bcba156ff64bbafb7fc81515d7309538ecf0a64a8f79a8cebd5651a56cdc0ea1c0bb7969d605defe675ca33d8229c8c146a31957ea52246956f621fba1eed36e02412d34310518b2e23307bdb8b9b6713adc3c29fe9ffc50ecbe64e0e5595a9b5fafc4df8ab94321a1bcd40f9e2da6ba824a8681ceb32c990585abf4edce1d8572d4f1160acbff346a59cea73870ca4cc9bfeabaea52bd1402898ac4075868cacbcae7f5f87e1931dda2201849e5648507d1ae18dc9027325440eefd6bfd376579b6d27fcbc0abac389d7ab971e45b712ab1fcbb757cdc5745137c5999673356979b297a50767a4175e3a08a0b4a5c2b23a84fae949a6820dc96b46cc20dc42425979798c62561984c20614e132c5f52e6e2b1ccfdd00da9579c2f5edd49606dce32fdbdb81eb4d97f913b975965cb06a8f262e92ad02516a2d2c75e2f2a29db25b2580bbd49a5b5759dc6a455f9da302d162786ef7dae8deb9047d7c962f160de54afa1b8f7aabb352991c6161ff018f62b8b9dd28d50f720f346eebe9f0f176e48af8e5c8d0a0bdb72d4fa0d1e42150a89175bd8c4c4ec33f089c433548b79c70cfb2a13955a179b7f6228288dfa45286125933822a0be0f5033129af6bbaaf5e77a79dd4a409dcfabc21ef2ecab79e926a381fc0549337b7549920e190f75b6dc9bb04ed961549c53e9b3929703e0df7906bf8f08e6226358aadb41a1bf584f6fb386b71024b23923350d2fb775174aef34d2b36569ce94164c663a2c18a92764a8d2990f66b30b35c3d0e9149085777d368625f1d9dfc3d9cc5aae2593c401f914a293b704258b4449978243fda92ae2d36621dc46703aa3a91a607465a46ef6e15b02893ce9005d81dcc2a5d9c36b65bb5f895f193242cfea9e0a859710eaa2ea5221302e89bce4860087f619b4024660abcac9c100a943b2c274bc7dbece21a97cb2f72a1159881e22b02da273de230b4763b24b1f6eeb882f34e1a83969e0149641a482fbfbc7df32615c97e38358b5f767750bf3e594b7a0250d7585cdf1e09062807dba04fcabadd71e679b8c04d6e91141255c485d52854893ac6a82b0744473c9e400bbe1d570df2a0ebd2b509ba4f3db406120be397bf81431d1fea332cf40770f3dedc2f81a0e97f8f09efb6c9cd0b55fc8a9d94d57489c1dbb9bc4e8a0e680c620b383de6f90de6d793f060039aeff33010cfa3ceef618bfad17455fdb882ee5f70b826c1e91c5370e8e4221dfe7449bc0373878368fd0e3a2b71983b1345b28ebdcb3cce2d3bdf6e736354972bdd9ff8e734beeb16ba07d876d380e22cc711474c6e959159ab87c3a3115963cc01b213dc869790720b4b2750ba94a5c361aeb5cd66997afa1aa1f1323469a27a29adb4f4c774ecc26cefbe882f3a689a8daff3aaa1279182d6f31aa63328555776ec48a3e09d2cbd091fea8545b8d2e27964f6b12fb644eacf28e8be3c6ac532564b00cfda946c9d9c39e47d45e23a0629d28c52f3c15978242817ed02de6d07e8a0f735f076e2cd0f7cfd996aa46dc25d1f3056d32be72f1b38433f6058c08f841048650804e1f9712fde690bda4c1bd75897e0fdaafc3364f65749ae6a4746800815f8d19edfe168168276359529bcba63ec77fe420335b8a61b65bf58e02344ce4280039118ec747868e0dd818410de0af6d7b0cbee405e33514e135eef4e6602b3a296573e979d5f0a59ed7326be371627cd614121513daaf5645ec060cac96d97033ca78f1f8afec7d66f04f46fcaa28964deaf47140cef3ac128ca0ecdea348accc43ace7de11b6420fd014a276d16013d941c3b5001b513f8d53dabe129f5049080e378151c34f957f898e45fb55c13f901c29a6b867ba84f77ba77265e86419b5adc6c58b66cb13c09ace5240558a6ae58b9550f04e7a4943b2c8181061930931cdbd2cb7f7929b370b1c399029322bb33054046b37474afe9c8aa926497ddbe5efbfe52d0203281a914f75a2795bce856a16326406552e4eb8a2257646e28c15107f24dbcf8153186c726de221e339226a2e5a97ddc813b50ef7513c33655a455c2c8afbece169273da1c4d3df543edb1b32e1d04130b91384f06b48cbad14bb9ec0de24c409a5b781fb00339ec55d33b9cb1acb802d7b63b95083628bac5da4304667b275e19c115d870e906de7de285208c889d07dcc92b98d73c4c481df030e713688f3b9b5d63946768aa22573f15e22fe11f949dcfdb0e807f3730508357dca5bb0bbe66a3a30de6c968d5045a92155154d09993f78201b0494f244cd6b13a140154192571f95d3d860658be87ea46eb808061482dbc358f0237bc906efaf2dfb5b7314f8d82d501ac61830360bd5f92d89a267dd0e1e5d7789a3ba50654c1e7c330549ed3bb2603cd17f5edb0e4684a4e33dae5491862dcf69b670c07b5590d44ed834ff54cd7b634dcaa121ea126239aeabcbaeb651a44aa920ce897d71e322c3cc25f50f8b4b313cf6d72505ea3150fe6e94fee027514493601754e537c8ececdafad9989278261d3dbbc452d28751371ced29d110497731c568c8a1c4f96b0e8d75ec98799da4c9b380df71b9f3bacf57a07fd7e2b40e72a1215d696721371c93e147e7ad704699c7529a40839e7c4631847356fcd136a9c840736110cad84b6b8664e5ad919619ef4e83d36420234ac7c948cee00296bc32410a0b798b3baec68375530e938a2e98efe7b1c0d531c1afc7115a7d4997faa855f8425353c9354586765404277a63a443b9296eb74d600b077eb0e2ef0dedd109a22f72b33c4cc55d1fe5a2d324c851bc4c8945405c902c47ad47dd7772502edcd7ea5177913948e50eb2b1bf0069ca5704af3a9359225ca51a0817eabb399ba80703e803c5ac182f36b9ecc731ab1e2c39096057a3a33d2189374bc4586a82525341ec7e88ac7f2d68c835c8ed5088001e10ff1ea8ceaf4cafdc0f4e4d7a5cd75b657ad3de7ef476f0d8f6c6b06ddaca80b13e75b2461c3a35c633fdc9b197111b767273f5237e0c404e53536d6f9153df30e23adf7897c88c53ce00861f701ec7e0ac831d732eef5634a419865a4052dcfccaa5a90df26330edad11cbc2c286b34d532e40df37ea4a8dec2ed2c0a2cc8fd6d426107d4e29bdd6052912fee9f9facd40b2bd0baf7992b0d94bacd38627cf256b3c193eabd46a9d781c4a03cce531a3e578900bcbb8ceef764632ebdfcda462d16a0cc91df3ce52168f1f60cd72ce6bd504a43e053f28793154e4d8110250985e518ff7fe0b21d2642fa86f0bcb738866306f843aac382c43bd8e39872a184a32eb646db82f06d9e9d7ede596d47902b7f93dc566c84fe98e6dce24263017ca4e8dfa053ae41744d52199304bbce356437c4feb2091049232d4120d6b5e0baa13da54006fd38fa8f786ddda438ca12413718631042acc8d0a1f6c1b0ebea8a5b5e3b7d41224454ae38e8a0bf3ff575c4bbf829a89e4ae0c41c343fb53a4d30fb15c73266f6dae78df64ea7ee616225887f33ba3ca23070fd0b7926b5eec7b32d1f8874a4bdae9866c1d25830a8f7e38c73697d1183c732ee64eb97b7d173593ff32946b6cb4bb359d049c65cad47729d7b2fee1c788467da85d6f5370d373c80e3023d3027bb42917d40bd8585234cf8f1a183080d8d6b7a14a4b5e41ddba580c6b2f9a7e34d3c2f0c1cc7e1f45aaeb457a7eff593e83214e6c7f522eb2ab78939b157d9b2822e3c339d675a1982aea761397e98d12d271ef77f94e24098c19ba4ed257509caa631bd9c383e2c78ab5c897bc0ff466f305db8661a58430f8f97ff9e0af6f0f7f60e80c4bce5faa3d337ca29cff610c5af0693f409c9bff6835822355418f4c8bd5e4e0b547aa350b4d700f807afa90c79976c0f060b1f1938c1bf320756c009ecfb893aa8387722a3373f7194678d32da88a5d56dd812ee89973bbd161ea64967a81efa49d6ab37146a5db7521857875eea0d04d17be40dd6316df5ddeba7fa4dd2b0a69916940c74e45f83f7b10b4c0b24cc057a0e434f8d76c17598b1115173048a573a1a4eb8b02bd560429bd8ec369c86e80f2f0cba5e5015b2dccfefcbdbc6073df2c9bb828574642ca6c89d72cf3249f75b0cce0dc11a9b30b7e99a099146035cfd11f67014afa4fb7cff2eb7946bc0b9de1eacbe29255f5ac5ece9ceb9b507d0986e6882d1f5e1ccaad489c76c63801c85b0dd3f66ee7b9f945829935fdbf98de5e31bd8e3e713f6ae20fbdb4a553485b0678285ffd673d5a98a255f389ac5dea77055a749f642eea89d27a31ea3e04d8d0851bef3e96ccc3f55a0a862c26a683eb146a9a3d1a86854bd4422b70397a3e47f8e5e65e4ee507f91fed56efcac88e129786105bfd794a0c9c129f398e9a1bd8ff494d122581b280546746b19a932cd1070d1c5d188e824c86eb723a24194b685281bc33213e44d59a86ff3eb2ff1af0c5305eb61a11b2c10f468c4e8dad5a19029a687eeebc7f21ac4e62c3ba25c0c12f8eb3b648532871877a5b1e83948cb204",
            "3": "815e3dbc0191151d691499d4c5d053e9118457f7b8cddb19b0967bcd0292bc3abc4d03052b9ab2e2e0d31b2c2dc61485b88be5b1aa877953a090c344c8dec24737572f2cb6be0c0070bd310a6e3a66ea78ae7a890a3a561de1057441c42ea35c8012ff7e15c0ba1ba55eccdb28d0a1252eb2cac17b4c67192fda5d38f915807277d10e3d8fa4d046d80bf7e1992cdf7e1fe9c52e882e607592e3ee02c169156d9a1887acd1f080b832a0e8a4e595090bbe90a23a57aeaaf3723cefeaaf9f423ee307f53fdfe9f19820aed262b7b52f24364332580aeaba77c0d9b642a7ed5f6893709982f7d2fc56b3de3f65e3938983375ee97ae90b7242ba2b46b9f8bf9f9cbc45ea3c6a216ef1daccf1252d33053434329c117ffde8ff0ec9b6386258bbe695dc522f96897d6c28042397ff9cb1fa05058f943f53edf68e3d085d2e5294a0a87ca21f509c15028b06e0eed4b4c41fe1fc702f7ab5d9213f1193d90f3bba7a6c50e8f42b8b7edeadbfd1fed2ab92654f4e5c656edd3673ced16eadb1cf91017ff2d7022f138c8a75b11b7541f50fbc1726efb7e2757ebb7c53b05995ee4e0bf32d8b80484b12e1bcc719c1cc13ecbb14eda0dfc09b2d71d01cb98b7ec6f8c1e36c8642a976bae7133ad2f7f18f0eb8201b9e18946954f771fc23f88f7f7faa94ed932357383d086abc62ffbd56d75a186fb8d8c5c001b61b5c40da919a3f128d5afd4471e159dbf731acd3c301a4350fbe287fd8acf386a6a23183f1192f9db2a46c743169ee6d8fdbfb3bbdd081bcf9e3763a34649523a4b1f099fabd70ce7e150bf3daa2e6dc8920f7dc8f456eaa976de99559bd3a98b2e9e589bbbb783361a738356fb4a524e0dc8cbdfae40fb6b97b5fc25ad10cb70205d8df9baa116e926e1420da368005497f0fc3c5f1e214edf79a905427035030863132da440471ecdc05725c1fc4d1b2fa3350466d0d8c4c8c74df195919d5251233ddcffcd67bd5062a8ffbd1da2d2884ebdbccabbf41577dfa351a2111a339d238876fafba0d8d3dbe78347aa96fad6cbd841e57ec2424d4f9d658494a4f9d91948f51910cbebb46ef561045f1e747d3600413bfd9d456633d16a3067c641eafbe3d56bdb366259e029799e536f36d0532f68c7884ef8b61dc29430ec8ac649ba37cecd5788cc095cecf95a11a0c96686aa98a5bc944a18489e02dad4c194e152d2a166c0587c6bb3a4bd4bd097890ada3703ed70d75e4fe785a9bc6a62e39c5220897497da9a3f08cfaec68b258619bd2afa6feb14ac18c877a5c28e09af532b0cb85c1e5bc6f9a11f866bcdc8f016d4e72fdbbd561d7f681c1858af95e38ebaa511d590ff097471db48cf2741abc0a0d0182112566cd6986aef32436abd1502bea6919dfd47b3bcdbc66bb0ef41c97d12dc08942d0b04b91de1be0d6f5b55df443f51bbc6661d101e4010157934711f7fd29f023cc72fce761c7e0f833d143da5d4cbe13470014f5f3ba8bff77f52f0d7c75330eecf2f58bc0ccbf438bc7340c42b3882acc7e231f570f988462b5cbe8526998b862eecfa8a9b535fc185dcd46603e59a00a4a7368a15f04f909da023a5258d6a7c57e0ae174d6b3468ceb82d21341b6908a6bfed82ceb22860020442bb39dfc4ac647c4c410887e385d5ff182c60710bec67bb5711120af635f682d4138e5fe288b63e54a7f804ad48c9955505658ef6cd3998dc26ab4f04294cc752c2d6d073dd77bb3e624a1a85fd1153dcc328fb485eefe0923788385bb57d8b2a81d8747b14da543cc51e392208bb5bb77465f7c1fe8f7564a4840439c125777b2445882e29772700f532cf89c25a993d71d77c154a3f2f58cc1c7b02ed8c41b3106cea67e64461c7775b85f202ca12f6f67d27baf78feed0b7c01b612c82f609d8e5e3d2bb14ef7f5c6bd8fce37b820260ce42bbd0a8ba81bbdcb3ffa792c01ebbb57dfd5c54703badb6b37b68af12e336fccf6ce1800a0faaf630607b9990754b30b681f8f4c15a9c00a9c72c88aa6c8e206166a0f239fcd3db7d5fb9250178b63a3381fe7aff18c8b751920b5d0fdb4a0eb35223107b4c403519c0a8e52a041cf5477f3c925287631601b5ae37afecd7ff0655870d328027985a108707833d48488c5f24aa441c805c02af06758398928f40c0f3b502caa6666e7f5fe8c645b3fb0667a766c19588aa20dbeda58092e69e07b70bf1c534a31159afd150eec4f34c56c303c31feaa50890e1907520e57a2b8482128df5daecd9c3db9627876cefcb6ba7417ade2d4d71f0a6b3d1c0caa6cf405b536e70ee52a72ccd36633451635c1669ee0d18d4948e14756c405dfd81439c46a0e8250727a0898f9eb9231fcc268013c4b2458f4851b22a0476a5a3019465d86354422a74893af049a0bdeb044b25aeee77619d34339fc185f4b3f4a2601a40a64054c4b8d9f529477e724348ec9f0a037c2708f8dcb23c323b0943771c1527a389b6ff2a55b219919289418102c14a48a6bc4e87dfa68a8fc485404d819c17cd6ac435a76662f3603d4c3e79b25d2e9d80d5a96d7763df3550b85393ae80641659e1e6ae86a1d995ec000d8a16ba7d872d9f012d7708e3a7ff485e382c24ad3e7260122984184d7bca57b8565cda8c036b2286d6ccfdd8eb66f895233706a9d80992b20b59aa6308e30f27152b79eb97532b1d6d1deb3a5f41a00b293bbabcdbd19e1872a2147a4c12cb22f4a53fb30a7059d8770d368d48fca73217bda3bea0b220dbf50537aa3c4f8e677e9fc545b8691965ea9de128a3977b9a343a337a4d45332afbe7853647a2beddb763581a9067b3482c74dc7feb9f31c94294b721b7efab326b5f24a6863024ca1b0cc3d15ae07e21a21e36d42c23711cfa0ef4518eba5d88caddb8b01eb5dbbdb769942e23ef96f354ba35f7390a080d40d2257688ec8d95225f608fe154f32c651c794637b5d3cf51961db58ab519762311f3d8443c5bad05a8d314d58106bdeff4b98247091d4270f852e21439fa9593926cd1b30533296b4e81af4ed004e030dccc72690deceff730555674d613072ba9364b525db497b9a4892c0770d0b7c51e400f136e94ff8321aa6be21a1419efbbbbf0fc887aca538027aaea4ad3d0f460d768a535e4b6c76f505374d7ade56e4f173c4b7ec09379af391ee553d77c5b754b20406f4a1e89e5edaa6db63a85aae0cb72092f0c803f2f1f0145ea804e37b24ed0c9ea9839911c95cd44afa0a0cd26f30de12e174ee2ea7e72e74153e90c622c08d406b77c7f6b2066b7b9026d0ccdb8bdf8df3b2e15dc3cb5e609fbb748d44edda04fad51de86cfc0dd94dd0494a04194766049bcd9ee0450c1fa64acbefae7ae5f337ed2ff6955a7a08a877b363d6a9001c41b72b29202070d9533c8004a366b3edff6c40524da8022bd021067a0680a7bd1b49d52a122edf9167c997fd3fb9d114799392ffde5ae9b75cc953902e2d73aac55d69b662e50fa5e7a15422a6a6b9e62c9f629d42dd30d4104d68aaea486d95547b13c078a917283b898846a36be53cdc89bbc4579f4f9f937bb89568f49a0f87bd4ebc5d11dcb50de32978a204a4e3948d3918164220f37a5baf77111ceddd96692f32b56fc6f6364068153302290441a87ed99feb0ab8578b8e34b35d6569706701055675a6df13c6905edca371e646d5c45394d83a6a7c410a27046d098a2351c39153ed6894b45254d4d7ba7b5100e01b132568716d8758075494ee1d5846ddebb2f9121d93bad8f1923da63ffabb19d275852bda974ef5de555ba9f31e7b4b6fb495ccea17f3856f81d51537067e8d7b97d940c52264aba4b3a82a94746c0a1da556f707bd810d026e022b6d0904a8d2078095b767465c69c4489afb8adad1b0326f36b4d47392682fe0a9c8e6483ffa9c8635142dd467cdb584b2f189cebae00dfa15ede8239dec62a42471bad26632bbd0a937621ad3d97d6aaae73aa2a50456bcdf0afc52e72cfcdef90380545ecdfa63bf5779f047f6d7f0715c00a1ade93e8e7513aa6a1bb29b6a56beac15e3b91fe1d30afdfd2fdd6324706a860f14792e9412f46b2d2b59e808b7f4356e885d100aa0c050efb3598d90f6f7d667231816e1c858f3a2d6eafb4b2fbf44ecc2799661663d255a0b2b185c55afb1d76cb7243bb74a627f8ac931f9668b6b47a8f9d7fd635ca037e8bc4b85eda9f621e35bb62423d2a9230a78f693e7255a2f7b071fd857495313c96686cf844c9a2213f7627c924cd92052c7532d1c5e2ad60387b1bca56b67553b7d573a2afb7e8847515c5ae2623ccb2d8abe8bfac6484eb9a2833c6c2c881e74d2bbb168287d4aea43599d5d9b4392f2e49303567ffbfd20015da2e1b0bff3378a948db2422c4399d00c04ee486ac6e4f4c9543450ed7528008fc7a36a094ae450a7a14dbb829f169baa635434930551228bf9471b841e6bc31dfb37555b86b25109da919336ffe651ca515f196cd68743eb66160e0dcab29d8950a84f99efd9201f4474de64eedfd9bb624d98dfe6a5b8049edc8b8b9c2c7306f1024f710100993b4887674c61b7cbf79a24939933363673ec86551da8a38ae90e244c5145a1a6e7f6e59184760deacb88834b273ec80a9a8b94caa6c3654d7dcb23db96b95326dc35c2c5ec7a269bd8347788ca8ed798f9c7ccaf824075b71af6d869ceaf376e636c353a30d9939c1024ad7c27cbaf729611549ef6349c43ada4f1adbbd374345d3795a5d2ec23024e42d3310addc1fc040af03ecf5fa5d8d6a46787b315fd64589734beb3a86fb4800171d84f26909e0f2e824b6691224a2ad439e74290cc69627d61f66fc7da6d8c71b2bb93614bb596d40c33561f150594f964aaaaa45d12718c27113e76750b15b721563df141f2a0273e8b2c85f7301735fc867cd77cfadc0c600f0ea08828821cf96adca668f1f95ad1420b5aed54722aa45d7ae461ec8c24ad0a953431c990abc97ddcea0758f0d42180e505d77f29c326b7b0aa0e3f78f1b70a64440299dd78d43c6ac5e4b4065bae7ef01a097d9376f77937dd6efaedb2eaed7dac5e3114ed2de44e800ed27f487103a2a13f8b3c6c029ff0483bca8701658faa62646d9945ffe6382ec5aad63fb49b10aeabbc5bec6dc3c0cbb286589bb237120e44e469fcf498cce4bc15214ee0646841bcaafc710fe236e6aa75199b251760e3292d6e8f63df49f7169b7dc745c8bae5b20f1470af2f06ad62dc00c9370bc312450c2b34b285281c57b9e6740ba8729b38fc1a17ffc9c61eba1c822bd2bad8c5871585149fa0c2d88f7628fa1a9f1c58d852d1bff7752e58550fee73bc11e06e7ef4033b8a98579061727f70fd6fc95bdffd8837b71f8a5332fc1097b7dda2170abdc89410d4a9a1bfe3f8ca08900d567c579aee36f3fbcbb30824fefb7f3c1db899df5e7db310353db6490123baa3e55e6875e23b7346872ef184a2fe160b44c0671ddee8fa4d73fc0162bfd9703a636a44fbfb71dd0fe400da5e2b12cef20265c1f6473772a34979650c0dfd7adada9e85dc3876a260610b9c4511ab66d7acb64dd59891307a1b5f1fc049a1c33b03ed898a6460e0a83f01e0732ce59ac245c43e83fa6d290e8183a7ae90fb9cae8f7d646f00d0f017fb1b6624299ecfc3ec1744b6fdbb8d3d75f6c242914718456a599448244fce67582606f4dee35c0b922c6797eef40dc322baf6baec8b104636c9e124aeb7b8b213f2fc870e651a928493ad702ae51397630aa5d43b9e1010f934da8abc4ecbc9f22c19d181a1a78dd5407b7bc96f85bdd3845a7d08e4dd8fd66a549024746557db01b6b437d46b67c472e707dc28400402d15e245104fe88abaafef9357af5a7d9cadf8d03dc35510995bc41253d664479aa6f88ff40472809f8648d290b599e4fe58ae9d42687a5d06daac66064d23d4da043ffb675e1b2a411447a382f433f87b3e17c8febe6575c18cbebcd42a28ee17c8b8b69d62e06438ec860c1dfab2f57d004de5c3d60880d76a9f83f5dc811274fe877386e32cefbf17b145778dcddbb1ab85932dd9b847fd4ccd87014ccdd2991c8f957965fdd625106f79998b76df0e3a9b59eeabf70d4fbb4669760098e890a323f6ad98dbe4e0f3dc0dc49cd90561fca21a12fe0f69ff79380e006cbd0ebfa17bb312ccbfef76c900e145772b883782183f932ebd3edd22b929ece0e2005eea0a4b9bd04311e1a6b8b1b49bd23edc111f7"
          }
        }
      },
      publishedDocuments: {
        f831e7fd48a6e2f0d00dc9642b784a1f1b6e0fc5c43a692a8a31883c76cf1dd8: {
          text: "Example Court (testnet fiction), order 0201/2026: disclose the amounts of the two transfers named in the sealed scope. Test only, not a real order.",
          salt: "6433c36dc2cf9d71430ee66e293287bc16fc2b7b1b87fb31eb20ca22f1584fa4"
        }
      },
      recordedTxs: [
        { hash: "c55bc8ae723514e91b2d3908650e921a6e83f215756b5e51eaef6e7cdb157206", what: "The Countersign contract is deployed" },
        { hash: "ebb223de9224c40e2f684b0eeb33fbd2f08406547b8bd646fbe292a9c624d3ef", what: "The issuer makes it a manager of the auditor registry" }
      ],
      refusedCase: {
        hash: "67c865da64ae83414e071fc64cfd6a2999ef52685acd3c66fdf54b67ab8acbcb",
        sent: "Guardian 2 posted, for one slot of the warrant, its part for another slot. It did so on purpose, in this demonstration.",
        answer: "the part's proof does not fit that slot.",
        later: "18c5f21230340ed7881784e2c910d456d577061959ad97f11fbd0b6bdc46dc34"
      },
      refused: [
        { hash: "527718cc966a0d1675bbc8c6cd78d56e70331481a224ea0aacda802301fdbe7e", what: "Before the notice date, someone asks the contract to compare a blinded point with the scope, which is still sealed.", error: "ScopeNotRevealed" },
        { hash: "115f046e914d9870166a0a24884051a756bf448822a917cb808963637162ce97", what: "Guardian 2 posts its part with one bit of the proof changed.", error: "BadProof" },
        { hash: "3aad4443666cd6dc9eed81a535eb037c9b463669b1a76d50a3d3bfb54f4a36b8", what: "Guardian 2 posts the part guardian 1 already posted for the same slot, proof included, as its own.", error: "BadProof" },
        { hash: "67c865da64ae83414e071fc64cfd6a2999ef52685acd3c66fdf54b67ab8acbcb", what: "Guardian 2 posts, for one slot, the right part of another slot.", error: "BadProof" },
        { hash: "1782475063df1fab84e04b999b9571cec910e27b81fee31fa6f9abab2dfa1459", what: "Guardian 2 posts a part made with a number of its choice instead of its share, with a proof that is right for that number.", error: "BadProof" },
        { hash: "2e55c66c644c10ea94ee78603c3351f4e0de85e5b73a9de7b05af2026177a2d5", what: "Guardian 2 posts a second part for a slot the contract already accepted from it.", error: "AlreadyDelivered" },
        { hash: "973611aa085bb5be73401ae356b0bde7a89d51d3959b4a17b4c5d8696a582734", what: "Guardian 3, which did not approve the warrant, posts a right part.", error: "NotApprover" },
        { hash: "6278438aa1051feda7fb029ad20a04fc8d7f40be2b5f39d69a372741da0eaaaf", what: "Guardian 2 commits to a sealed bundle, which nobody could check, instead of posting its parts.", error: "CheckedWarrant" }
      ]
    },
    {
      contract: "CCNLPV7J3GDZUZWFIP6KRTJU6SZQGM4WMKUMN65IMQQJ7PMMUW2AUJK6",
      token: "CCZROFBUKENAPMPLVTMBZZ5U4GL523QOWTYBPQNMKAVKLO75OLWZK3OY",
      name: "Registry without an admin",
      title: "The operator gives up the registry after the key ceremony, on the build warrant-dec27",
      summary: "The three guardians make their key and the contract writes it to the registry. Then the operator gives up its two roles there, manager and admin, with npm run operator -- renounce, before the first account registers. One checked warrant over two transfers follows: guardians 1 and 2 approve, each posts its parts, the authority opens both amounts, and the scope is revealed at the notice date. What is given up is recovery: with two shares lost, no new key can take this one's place.",
      date: "2026-12-28",
      guardians: `${ONE_COMPUTER}, their commands started by one script`,
      evidence: [
        { label: "docs/EVIDENCE.md, section 28", href: doc2("docs/EVIDENCE.md", "28-dec-28-a-registry-with-no-admin-and-no-manager-but-the-contract") },
        { label: "testnet-no-admin-dec28.json", href: doc2("contracts/warrant/evidence/testnet-no-admin-dec28.json") }
      ],
      labels: { "GDBSWHOIPKDX4N4RA75TEUXJ4CE5TCKJDNZX3AQBKCHA24WZWDABRRRJ": "Example Court (testnet fiction)" },
      transferLabels: {
        "0162cbd07ac8ebf37bbd1dce1c9e0e5000e8b09d70b0cdd65b1d80891daa4ed6#0": "transfer 1 (Alice to Bob, 18 XLM)",
        "a568d528ec332380a6dd8d6ecac0b2e595820139a07209290b01134b8cf00190#0": "transfer 2 (Alice to Bob, 6.4 XLM)"
      },
      sealedDocuments: {
        "81b16a3b39e8be78b25894ca0f54a998dbec88452365a2d4af89f9f659bf5908": {
          "kind": "legal-basis",
          "authority": "GDBSWHOIPKDX4N4RA75TEUXJ4CE5TCKJDNZX3AQBKCHA24WZWDABRRRJ",
          "boxes": {
            "0": "06bc0dcaaabfc9ce985e80d4b4ecf648ae9002c3f0f0a17428642760bb287d4e9aeb58b080fda80da3e548b9b0cf5b791f32058f137b22a3751354aedce1ba217fc6a2a6b9419c283d901a6d7a3a8850437cadb1747a3caebfb3c49c42fd492f105b17c1deeb169709ffbde6d543c346ac8cd593dfa5534c92e658d41882b9dd82a5670b534cbb1e878aaa72def7ae61ff50e29848e791dba673bf1734ea115ff09ec91eb8216da7e4650892a18cdbe4faf5fb320e65b6ac0f9b199f8c925ac8f11dc5230231fe8795b94d9100bbbd6d381dea287c3300d34b21abbce50e9e1dfb8e32920d8be78d083cae6fe26311340f319760088b0795c26cbd9fcb671eed1133782312e8a6f208761f26f3610b948392dac0cda7cfe8a16825315d567b4fdd430af1e76039c255f5da7fc1747eca683c0bec67b6a84d83ce1a4bc9c88f449ce54184045470f5086051f6bc303a1cef1894793c7e1db20b1edf6c0a0eec768f725445fcfc863fd8c86c1bc18eb57cf60f0b291a75515a068e9f9ff5391793dcf1a426025bf262cff11112a346d234498b6cfb59354f103130d114a5c95e8cb8ac04f17ab3e18293ef9ed46e19af0988a02e1907e6e83deed361e6241ff3f02d939de5b7919e854c2812a5ea17e4d777b346b1cccb4350b0cf6b28f0c7170bb64a195aefa2a3b23a2219fe6efcd83667b465c5ad11c9474cf494273cd154e018959193793703aeedc3dc962474f41a1525c3aa878cc9a8cc0b85c283fb03cbcee72ef51cabcc368cdb00b5547381087961f6a7f6c73bbb08e3df7b07396a08d2a4e95210528fd07385d261901d2d0d957788834590f89b0d430597abd77b0b3ea2c3d98a3129b030d84c9a5ba777df82da4845f720eff49efde24a75dfc173375ce4e93894953a464f52987fd8483d9b53c1e4ebd60e43e1e9b6f995ba095a920e3365c5556e773310a8d731a1b786cf0754b042e5c89c8286b559cb9c9017c7f357621f02d342939e06a16b9996bf2388ef5be24038efa58f069cfd143de50582551a67f9e50c9fcd69b4e2c4e68b5a493adb8316793694066b2fc6cd5217a1ce46ba4ff4b103630ff6b158d8e43771f4449497f04cc3267696b2bc82fd258a3b2a717c3ec0abf3af218f57fe8a7d91c6ae43c0c30a1e4d9ef6e9385f1bfe3b4f89951fe8ef77cd17ceb422ba8999d537fc2df144e2ff8476bfe53c4ca2a5f859205e6f84bc476d57fa80069583d0c4154c67c674006ae3be177ccd4dd5f6343ba0999f43a6fbe46bcd738cc500fa575d6d1e0880e7de61cfdd5734e908979d5f2601bcb43744850f3d33ed0713cf40be37c492ab3217b2469f18a1d3c724e0b249fa0b669aaea684f11e2b3ff89e80d68c77cea1e20b1f542f55accb78adb626cb27cf85f7616a009f24c94afa2949fad1ba65d907a1746afcd5772a51fe345a83e2a1f333ff7a15f624cd3f6a1caeac44225309748a544c7eb2e275dad103dc9857ed91293ed351e3967a26b5b3d91cd5850b98611d016ebdd8c7cceaaa9cf7b86b2945ac81a68ab6e8bcc30ae0d90f5f77d09d369f0c38fe1caa715f9d116e1e73af54690cc0274d073a0ad0c70bc10cd13699d577c01ef1801298e7bb4dffa7b53896209364d248269afda3432aa7b624e280f97304c8dcb7d8199334c33a09ede4c1196ebb8549a13f6e1b9e3203e6c44cb2f2c0fdf8ab2544bff3db9247b9ad8e7a0274b9ead42512a5fb2112a253c0af352ed563381a85b6eda6e80f80912fb16224693b3b8c47dbff667a2f2b3b07a2c06cb6c434cfe3b5a8a850f133f3b10c1ce031aaa92f63143a1f571c827df709e755b937e6609571ebd10a6d40cd4fee14738e8a7b769874a69dd6fc7292701f9b2d169b09bc4a547c3febe55e4e98cd802171cbd07453358666e71cc1477f7d0b86985ce8d27a668da957469a267ef4bf0799143e1c814339ed01c3a03b7925f15c3e4cb362f7b8220edc3a67c93f33810e590dd4853bf23399786acb85f79f1ef6c62f84ab85fbb89cb03cfe7192c7724083a46ac3d5fba2c5fc6f9b3aba2af23b3b634c3b19d101ec307a90dc1b2009d975eafcb8fe1cb740215381b65791b781751db98186c93fe6e9ef1b89ba3c2dfaf4e81c16f3ce2ec22f0818b4c738ac1bfd5612c73397a9b79df181fc332c9d9e6a954a74560d12de70a9ef4f7c1dd590050ef6c5daa6a62f17ae2c62c4f092f8d247c164bfc08d2264f71bb552a7d7cd8e42ffbb985008944ff0d4e66681faa4b308f2d301fc4d74468b8c03818a15e7633e48616ec3469488a999278beaf9cb3e800d890fb3c4a258253cd820bb15e0c6f1b27f1a768532ab577bfa1e9190e2ad3b7b0e8cc7b52fa798680f708748b5e8ba4fc1f0cd72ab7feaf2c5bdfdcfd218625a31adcae231307fcc9d2083e188903f09f57fd478ff38cc6bc6848fcf0d2ef200d9d8e5b2b96e1e62d605a322fe15a2ac854a4a901fc48ba1c4910706a46422b40cfad31c69033ac0b6cbaa38bb1e7ca83b2e724200f292a768685fe64f21ba56aff023521f28104889e500d9237a29fb4d7681b18481b74fa740b53156fa97290b247a06d4e16cb3ec5ccd20e0aaa9437fd3c19b136d7bc5d0d910687198b2b056c3ed54b8253ab496937e961ea701f1a7e102f8c0a5a4e78900a53fe3ce40a30d9f79e8222ee7a8eff0c9f2774668c491d6a8b7eb3782f5664236bb723abdd28d23e1bee0f47f433f9edad79e04291f0faefb0bdea208d24dbf866739dbbde1b7abf2c874a028766ca154c24a1eea885a4aa42ec130ad76e0fbc5e2eeead7c2e92c72eccfdbe919e901583d66b583a350ffa9c2840cff0c862c5f8c567572c2dca6434aa91645a350d5db7d49385ef09f261b3c3f5f82a77c4e20a32327a4a02f46cdd2773c82d51a4516de5644dcbe30c3291e5ccd0a00e667433fc3e7fc47c0b417136f53802d774905ba6693e159e07f2d58ad67249edff1cfa462970a1d408f9b8945d03b6ecd8e2aa9cfc37e1bde0cebeb72bc5516559a4847f515fa64404e6a1f7fec0512397b83674e3c3f03f18bb4acf10c0b3a4154f11fca67509d99110c772d61010e27189e21ed590bb6713db734dbc8c180e6396576394f281ba5ae7b0ab24f1dec31504b71f56d61b0b4209c424d30e82aaccb9e1be43e08dfc30964f3787f5e7d9a109d3c9ce49dea326a9611000a4ebdb2df8734003c18f1ee1d263ae64cc91590180603eaaf023d4b3b716edd522d1fb71b3d1cb6998fb55edb78cd4b823f63dcabd49778cf503e8335d1238130252a43f4e64dc13b3902086bfc65e97a8eb1ab3aa2ea064a5bd7d80311bb97848ba31ef0b30b4dc9cf95f91fecba1e274f5dff5bb98fb93e4e3dcad403cdbdc2418c0e16e1951a8401426eaf77360b83e762592ca6be3923b533376e303bcc2b6357cbd91bef4329cba6562855cf0e81e24beb6457a8fc95a7db5373622b926e3b4abc65e662bef27871d70756d7caa4644f89140e7c7f33f4bbaef60854909df633b0e8dd702876ecaab555b263020b19d1b1118e6a7915562b7c21898896c11f82821a053e9990e62bb028b8971aac93f64445ba056d8568bdb6db5bea3f79a4480952253a1bc0caf4697701b8136d2e259a654bd7a1cd9182f4909348b3fc6b7977ba8150a9877e76040aacd3868611d3e27204690ccaabc61f648f0a067b0574c8838a4589e4162914d671ad72ec3539183a509c599e04d453f306ef8c4ef790aca1612936b90458de1a51deb859b9e94bdee003ebdba84708b59f658dd2d1eec43195d8e848e4d0237ff91deda9dc339862545b6769bc0d15169d37339c10c5180565681eac4a29a7c2e613301bebe6b470c9f9b30445d6b7913483098abaf913fcc845bf5cec6b5a01947ba4c609aa16893fb77930a7245d035159d235caf884999de66720106af28a549794ce90732ebe7ec81fcdcbdc06a467c3c3237ba49cd1ad25383f2737c2c1417fbe3a5cad243d97b04a1c7445bef3422dc7cf6f27f7d640000528daf8642c0ab32eedc9214b77dbda26749ceda030a4e238d186b67eb4997e19396b9aa59094f8b3d5309dc63bcee76369cc1e7998b12cc43a7d4e62a501474829c2d82003db00858730e029f941e0c7f0e3172666daf47305d674c4cad855274d15a00b5344cf1367ce123ba5134e6c1de9731ac9bc33232f3a7468be7f776f0f2dc8b3b82e4afda594ac62c622f2e2676c8aec25f40844a03c96db821023edb9cb00e5bcd3115875420fd7aa0b7d350f2e0a6ed245f121ced571247a82c01ae0b9e8c8789e62a236dd23bf5d6cd0837920f777091aabb32ece8657ccd3e86317d21191f63e9ce047f48e615d750e88a670d7f27cd2e672a204b29effa7b3c603b1e2c3d20b37565053643ddcf4768fceebeabb1a192ed4746ffbb967272486a986061eaad2069b9502305c9510d5807662836b944df09902d5c046d2935ad62b1038b6cc0c7550af853f754e3f197b158d73abf222927ece2adc997533be6b218d3793b06ac0b924162f07de2b6f5379840729cb1a1b789094ce6f58c8e383f72c8cf9c2218cd2b59a8a239982f9d80e05df6b1548d564ba1b53ca6d73133e87b64d779cacd11de15a42e761c34cc7181278e1d1e9ef2828ea7331c4ea53c973c6a3115eb0132dd1d346c06c5f9051e059721d3773c2212ab9f5beee8f83b1b3374ce7cfa01a8a38c7c5e19f3cbee775124e1498911d9bd076579940787f3681a8492acbe797131a09e9975966d71d505ccfde4ed1c212f4395fe32f5cd22e7c8ffb5c025eaca95328a109b15e55dda5f1763d65db660d49a3a5d5ede40346ce9e757520c0bda1bb252ce7801fd72eab9d961f400b153620fece92956fe75c060cc95b524447d74336650f03fd683878bfa270bc2fcf1a942b58afe4009a1218867f243ac77800944bc4b19ed02390bb6b455cbde4b36a29de07f424ee4f82b52b3cab0f903a7ea2a4c4c026ef3d4fa8cab19d6a829ebf420c46a70877a18e4e11936a39b950b9760794bc5fc74ec2b6ffe286c0fe5c53fb2b08ed11f1e7047379b5d485329affa65fc9454fc7e43ea8f59b01401560373a5ac18986f5391a0468da23ae63bbf44c816d48b4f1e751a9a18bfe2931cfa887db8cf745f7b0521a964019e68c9d1b8f67b6c7a894865b4cb816e52c54135fcdecec941b72d0c760e13e6b2cfb0df40be2c6e2c3dc61974fc0adde9264ac54580e6d8de3f876d52fe6e2e96aa09004e8abdf43fcfa74f2b21224bfe96bfaf868c73a53fb0ed100829c0798850f0b146179c4bf1d9903cfc16610258349a502eb745c38cf5d63c89f70d8f6c85f32fb9a4517345b1e48a8c96a728b360816133e920d94faf4e1c808ec29f16c993b47632ce028b0f430ca72705214fb1990020763b7946008177ef1be9f6d07b57a9ea684460b377c837d23963d0885219e87d2eb539c464d4bb217d58b737ed2ab47ddf2a699714069b9a2a459a47a37f1f4978311b980bfef9d5cbed33c86201e89f2b73b3a96362e79925068605bc7c79148fd9a1624d06d93a1f48f09fcd8d06eeed46b502e0bb0be1f033fdfabadfb16598510bfdbb23a1ddaa4dc06a4690bdede6fcb274d3c9b23ac436d5c09fe904540d7384ad7e0d07135f6e921e2a9daee827703d9b64dcc8643a064563343ea44c577767daded458ae9ec1039d8df19ab207d2d338eb4fe7dcdbe819410ceaee1d02140da58b6419454eee72f4eb6abe382497cd4983d5f7b32edf111c5493ec893b7f6dceaaff20d3ca790cc8904761eea6712cdc688f4971997f42fe4b0b68e8cc385d9166504128fb037f13bed585d87d0b5487e70fdc848f8ab11758bcdf254d29168ec02c21a382862e5e120cc91abbe77bb8bdd863d37aca2c9959ac3dfff69ffd21104c27f8a66461a46ff12ec19624fa294beca8c459593688353e3c172951e7e1e9dec80efd9f2d9fee718065d158db44f4b88cd76a21e19af4d24828e5dd6b31764dfff3629d5d88a095baab3e9aa03bb78d0e7e681219a7e194adb034f12600285fa4fe6cf7431230f7b7077752ec8f9d56cc0978c77961c4f01fdcd36cf32faf60163af42adde4979b3396ea5a5ff5628d276b1c3d0d1cd20e8eb4bffa08581f0e6403668bd92cdd2df7e90c3e4a667d904e00db678c3d613b0bb74c7ba70c7077d1fdf99ec98b8ca8750ce6ecd82ca4f1ce9ea68a30386",
            "1": "473698a8adc6168b7bca11c9894b182cc75831e0abe9db58bcf23bfb46c1742974e51307700efd3c83fc487978f0095914d06ccf0899f2cf5a600a65bd068b075d2f5154c2595f50a10ff50a29fc0dcf307ee2a595f59809538dd7c913ed7b695dea59bdb5df41111d3a0aa8eb1ea77db8e80402c39ac91bebf70a4a959dcb990cc7989e651ce1d7f788c1132e720298b47243108edd05fdbda1f3c868e36f8658e9cbbe6194ad1ed371795c649a821022c2ae6ed025a848f514c17f60d375227a14ccfa07aec673d8279fc80bce580ee9ccc04a70d706ba8f4765540c2cd324d0620fe3214f989a5ef303199228830a1c4a5afa714cf47b7e58362be7f2c9995c5ef8ea70e71f14c5b21e6fd36f556b8941f913dc0ebd4b9ded40ad557e403ad082f09300f089b388efedee8742ae2114053a0d04244d6e49a90a7898e8d80a3eca4ea4b2995079b62616cdb570f81a88d9cec47167d2dc6af5cb43a22f5e1573da751dd717bcdc80927390e2d6bbb5fd3cef6e0ec96693039ab9ba4d2163bcb578dcd24eee5e85af521ee887b661795d0755a3060213263b68a7bf7d48ee620bd9eeac0ec9e812f1d4f62e2d59edaaa31ef281dffa5f7375e2225c6dc1bad58d1fefe720139bbda1b6b3b6354997ffb647d5b6a744873f02e6f3504012c2796747d634b28c2525793ccf0315dcd8f5d4f49496f99e32c0308f4ee31e5b0c3d53268801a78db8c806de022462e2bae17e70b4173f32944bec1f75d0cd878931d06c7cc4484f3092a849b38385a9fd944df2a259113644842516903df643e8365436351fb7cd80e4154a20dff5dd10ea6ac241759209de6f9451f8438f4374d448a55b48530e2fd06684a05d2029186f1fe9ba16a3a24019efd5c3d9c93645c95f43fdd6580335960103907b2e6dedb837a0c9f26003d3e840fb0a933494b13696ebbf9c947c56abb9a7348286784ebdc2ad9bff2a522aab97ba5b2b34801f41d391883cdb0dabd66ea22fe6c5c8eab6005e1e510f7184deee7a969d2e5830a61d88e8a8f883ce45b0cb43efbc1eac2104bc38f5a78f91e8b6f738c13db57c0ffd454a7124bafb2e590f9e842689f17349a636769fd48d0e5518b0b2b45d6d18bd960e8a39f0ccb2807c827ff014bbb5dc74b41baba4c1b6d68416a78a9f1757b2722c2a5740736909a47acb44389ef84c6d1f90cae11e1f468d596cc3694bdbf39d2ad07e5f52870b3c1d33f7185f2d790bef9d0fa8350948349e17c56349bdc62cb85f4ae9d55e562bcfaf9ed36d7fc094e11229b8021f1b06b08aaeebbe1c280516947b81c97a2bca843d8306249a0ebadc98f0cb65ad6b4fb1ab07da139c0fb3a4c840f390c697f960c0799a807e00b10fe7ab45f7c5724e236ff9480d68a6c812bd4e4207106312faab03c80f05c1e420db8eec865d100116e81629bea98ddf2d95ba24d808350f2b64e688da690df1cbdc621f3d85487d0c9a931ba61bce73b4d22172b96f915c4d0bfabdb07dcb8357b85e697904e9f943989bf5bdf5461d34f3833e65ffa201d30d351a502b55fc8080330ba0fcf5d733001c2df44c8572a3d4bb3f07b7eeaa3aee88453451176c3c21ceab7e7191aafe247fd81a7ebc169f3ef0a23cfbb2edeeacbf17d25583172a9d8bc206631f006ced911f3779b9a061975082f8e93acadf1e5bb2cc4d171bca2058b90b8d3a393ecf4b433b3d93a3607fc68dd4917d0f39ffdf2206675fb020e2820f44af865aa60a92b9341b5d8270c7666379c7e923d7f6382829108de679e24ed0f029fe96e28fe36cd176c3322f2f6e514cd4a3d3b97852803a5d513a228f7b81029edf4010eb4bece74f290e3432fc7c4b6b94638e81bb83b022ab1212d165562825d62567ee605c393338ec49f5322a3b1e7a7737b07dc7ef65ee8f315fd08b2553ec6279e44256f26a08d4cb8d70f6bc91c8aa9243ff7769a92224e0a48b732d17f168c051863cd622a16ce682d4aab112dea2ed0181a1ccd9129a507d07cdfde9daa38ea7141a89c8ab6b84933176c04d0865a90f895824e8796b1462cb47d7ebe599e18021cba0cddf3284c625e0ae80ce198d8d5b3e2721936affa477d9fa913c42e25b615ee0b60af7c6e6c8cc6719dee52d97d9d0d6fb286d5fe627650fc02ba88986abb940102b5833471a9e8c0b1dda46f07fd290397b4621caa84e211cab462d46a8d9ac337c47a2f0cd0b3d4ffce798a0bd24ef265e2021fb57e334114c16fc667f70b03021be8be77de7b97ae397444b2c8a277bfec17cb3de23ffea03620f0c773aae1820556d99a5aeb0b5adde27c652093fd2e16d37fa617d2db08555bf3723d94c1f3ffc083b5515c7060cf1db60660d17d436b534274fe3ca606869e95ea8b7869fd5bd9b9f58289e872e0c59e9d0ab688e61aedf2b03f26cb763fb0f3d43d65b98bb4a52e8913b7dc760e690d04476d63973253fc6f893f2e8e2ee8fe64fc866affb583e3a04f9fbbaa232b5de7c7f38e1492c2ffed92ce5d58ff7380abc26c1388911ef8ec490dcdf20e883218519ca697bfe8163aa3305e8cc432c63ad2d0effd6d155aae181b1f2178ce55fa261ce2afa213280ce8ae0001800c6213d6cef1f3b157df82f2745f8cd17f889768c371625b06addb057dac9a3fb774ee9bbdf1c00fd3d9c35d15c73872d885459b4cd858634f7ad7418e7616c040a0711eca6de9fe435b0873ccc41cca981c93b1a2e0d9de13fcb95e2c3daa9dab984b79bb89b175ea9b03bd590275ed8a85fceb661c375e138a25cc2ddde4a64f3e464e7b4ecb4ae456fd91cbbda2321865f0ab9088e8fce4a0304de8df879d6700c4124de1ee41261bf4ee986ebe9380838f6953f8dc639878b1dbad706d23dfb9fd03c72b47490ba180043faa04a6b6a27a345cf80482c99f2ece7bdc2ddecc03872b03a272b41113e394dac97a7fc801c84cf4b886516fc913d4b35677a05c2a61a0f5e9896c17583b7ffca2fe79e23269c12efc8f06950ad71e140992b68884983bbed3b31d5dc0c21fc2e2f9aaa7075dbfeaf87362bf45d7f9f145acbee75a30df798cffb160000326b814458419264ad35209213f697f0aff833e58a19678e02047638ee65a331768c56db1e3de40c6506fe972da5587851a4b286dd441cec12daca170e9dbc9de1afa81ded8df111c5999f4706c7f99c8cb375b9b6853f96a0fa9b7c15c3ecea968e8b3d2ecbbc7e442dc5b18ce3a0b1619568b131fec7e2e9e5b7d6bd1ddf95a02149e061a6a043a37cd863b65492785231a4a2605835bc27511b20b26591d9873ebff7ff0267970ed4960c687cb176510e09ef59f2b052d0d066adf021fed4d24d1ce096fb78b7d9304b9b4cb811c2dbc10c09ec5d924dc39846a51642ecfe258bbfe405edafb18d09599217b5875dac2f1b2a51a20fc250b92ea9ed423f331c6f15f8a2f5a2150be88eccb345c1328167293947c0c7ec0a247eeb0a1e96f88c13a532edecc24645ca5fa8d693f403bf68e35e197344121ccf14b26acf7ac3c1a1358d173549d55e695a4be8ad23b1df918f0d69ab7fec76a1b661e08abd576bdb9afbb75b4561678fabcc8064a50e2144a3cfeaf028d8279c1cc7973d5219c642a1f8c1474dbcc0c1d8ddaf21a9e35477256cae3ce70f17f0ceffbc572f3404673538603c4fe214636cd093134ae41de6bcb53e2f05537c5231742f4aeec4205034fb4be6774f589297fac5676c1af4eb5e366e115e3e58c1cfa1cdca2adde34de3d1995cfa6ba73782711fdece314e93481bc4af78c642e2379340cb228b43ae7a12278b502c2a8fb122a750869a8f18b0ec3c5c17bc15459dda9d0b837dc9f0fcc8bd488be460ce5feb3c7deb16084848a76c0d2c40831a1f1ae80329576125ae8927a4fdead5ea21c99e0582b02cd59839df52995ec13a0fbdb7329d9357eff303c3397e2bc84456241b8338d21d985f5f4cf5c8d7104a02b236298ba9e10f86aecddab9b88798e8ca46342aec17121c6cc83340074f7b17c59d215228124a433b976928a76eec62a17fbe7e6db3653544238245268c72a44f31ed3fbe20ea0a9d940dfcc43ab5e59f7d5efc04149488688503dd4830d8e7c57c118c183190151d2a24638d9a3431c06b9306f4b8d8918e6ec28c95423a71de7a37cf5c753ebe24d49e4f9611c7445661c47d9fecbe038581bb777dbab979a5b46e4d22d0fb35be20893b4fc51c413d24f62d337f2b75b32a2fbed565fc758cced1775ec1a4ee023ed5171d2ef3a45b82c248dbe89aedb735b21569c25057ff394c1cb5cdf5c83153620089c350ba562702280d7569744699b33d028f18840285cf9906321800578151fa02e42a2ffa11e53f41fd6465383b6ba02fd25bd5495a9def96d5f24dd01c36e064c20ea8e823463d016113127f1c5ce51e0c8f1a8272a1c1e944024d3e8144d77137df4c29f02dbe3d557b353ea80785a8a331fed857de7812c8827d9b6a0e9797c0c9abe2e582464189a4126b94b3ab874741174af42c40b49a78328336e8759a3900d8a4db974bbcbb4c7988f55c14677145d45cd125c8b6816a5fbc9eb3f457c38c4c4e3223fa191f3040aa81af44de5460ee1efdb3326e531d9b35ffbfa9b25c92c1f95681a9dfb34074c1096b8a64e7cd3f135c17fa08c8c8df180c63baef52ca05538641a1202daf37e7a1bf4c2dad59029acfe4d21db5fa2caae51a2eda576d6ba36fbff070797e2b126ad92ab284c83f7f27a2722d2d2c51e82e0db02e3dbeb84dcbd384c6818b090f0bc275ba68553aac793848e1623cde234bc319ac5ccabfced7cd53801ff279f8fb9286b2fb955a17be5c453ae1fa9be84bab9befa3450caa4eeff38d45c6c084000a08c7e60e0774646c46ce9fe3eb68a0f844a4f8a03307b0cb0a84f3015c4db040ceeb3d1e998f98b9c0d3a6320b28939247f1e33b665433e04a6c00e047df6092ade4c0d8896fda11de3e29c1e7c2aabcbb914d95868dc3c82d56675d74555ec4ce472a6000a1d6215a83f27eef64f4a169ad4d5df5593fd920e862afb3c749c4f66618124c97506d076f49197568288a0b7403e9ee789066ef81f9ee0acebc0aaf140e9f16e52ce4abd60aa7cac8a3bdbab2b8c27c9f295b8623d116f86f8026ed4f6329acc1cf60a6a9e799a4f53dde612ccf5de27d54d876c8b4ecf274dfa8723685c64251cabf84f432ff873a5acab33e05321a9e3ba38358db7bbef28573ca4b61d6d6b1cd212204c8047885fdb0b0d2425fa89a7bbabace7853ed905e72003a3ba36821c6e854f7a02c7550afeca645f16766b78190185277968532b0b26ce5f46a4634fe3904e74ed77dcbae23d6305b63ca6f3a907e943f3360d99dde9bb22d45ddfc3a3c2afdb1582402571ef7653017e49633ba2f3e45aa57b666f1f95e0016bccaf15541d603b792af21974b0535b2aaa0ef55ee0c52051ad408cfba5a0f025f884007558779780e9f55178698ceff4af68cf0d09250fcd81e764441010ec29cf6362af32207f293b7d3ce8e60740d07648d537d6501477c8a2eaa4783506b22aebcfda47f68edb3c62e6451909ea838535683a6f3b36c460e292dbab68014a16c85c56586fdf9ee052fb176dc0bd9f168d0a27f3b70fb91d9f5f36fe72ef182bebd2f27fbe26e6192cd9fd18ea39d0aa83175a0db0137d11cd5dae3bd1495ed055f3e55bce322f24631b829e4cb3d3b36e8af202b0b3815f8c20f4f21fe9fcac0e1b40e55889329a208fc1157b0570c978ad95eb005a99081b48c217f913d40a136ec530dc3bfec89860ba7aa75516ae80a10c421239af2fda918d05524bfcc2d96888624fef9ddd769b20cb871fa9306e9a462ae9f969166a8d4a1f432dd5c5cdc4e9403f8f13d2344e0b8b7e60bf583eb10a5db4333dd5c9cdb151722ddcbbb9b46f9aaa5f621c153736a0071e8d820c182f2cd31336ca9206cafe1661d576948c3493cd7c00bb76c1529019212e9cf9d9f0d2dcb722cc8bae13f0bcb83ce5199248f3935808e2e514831de212c10e8f0f4504be60c641f7e034bdb0ea36b3fcc289f79188edbeefaa9bde36fba023afa98ad9fe7389dd958c00b643b64aac1ae6e6966c1346630d0b6dc55381f0e9b9acab8de176fe604842fc521335f1810b5e7c74eed042185e75be1c42a5eb4e46415b3e1f66263ce0d028d42c7cb60b0b1406656eb0ac6fe45fbcd11646288fb6a8d23c88e876b6f4c4e31bd",
            "2": "1fa4de33d72d1bb39bc78573a444e5ce3bd149a58235854a4e37767db2813759880caa4e297850e0461023cf178e165db7eb389d2ada41a45b7ea039e44a43f2846b6cd2d5dbd163261e17d325a1e343efbae3de32ea3ce565dda8030085d9b310c949953131a904cdbb1f936c881143d302f2af9f076e306b56347b144ca5a71e35d0d4d4c6f7edecb2136f7615b0064dc4d52ba1ead039b45c124167d3a3f16dc59ad79d7d13c7a74adb3975bdf69bd64cbe2e9cc805bd74ffd0a828be5e477d54ec305d010f27926adb9f879c72ddc1aa91dd31f71474dbde33aacbd3669e9f212d0cf271d7933fc80937c5b5509a0cc801a70715e8489d0dc2461d04b95644628bcb5781ccaa6f36cc31a5b1df9264c512b89a5bf071ec8279e689788cb39253ab53738a5914d133fc982bb94388f2bbd65c6d82a173be00780c6068d8bfdbca215229553be16a8ec400495ceb30f15cecc1093a98545afb4e1499733e8e567ea038e8ee2098e42b946d24dd943c20dc4afdb847a76242f195e31adfc164bfcbe16757c4e5e3638984c8b31961c96c04694b20d7cb17fe9f3357fc288a0633d216b9d05120d9f7eaeefb03743fa318f3f8c3e1ece24a3252a89924f8926e177c7cf49159215b76f6c565e02db7b8f5e98fcb7e284e35ef9ab5f86b0f546d339b7d78c3aac4a8b15982626f1b57a55869e4ab5a52ed49b53affeff997e892c9a513e19f2a37a123b391438dac2df2699dee39f8583f086ebf7bb6522263c9fa81a819ff05779eb5dc88803ee78c982a21e623dbdf8b15242ed394f4f4f6d1a94d5ebe56bf0d65d793d98d6304644089e3817b889b17e4a42d494bc8d87a48521c9b639a1ff92d76eb7354a05aca35cf6beedd18aeb02ad95de0f71ac74a0ecc4aed6e6f4abaee57fcd074251dd1ad415b3ec34ee37b91a1188f61fe4057cf88f3d45a2fd3a07de3f2051790102a5588352d9e7e29423788738c5ac238f827bca987fb4d403bb7fd970a6548cb766871f436b6e711b617ce7080fa820019c0e5c89d164f17aec67c90c3ef9fee83634a2d81d760fcb7bbc27115cf049c09a45a6bd58cabd6bc4aa4da2ba83f4c9e5a6641b6c6f955787fa55c7842ee9d821bb8f3c36d815c12a733e869046efd7bfd173a151d9d894749721690749f1b48f2658d1096f003ba2327d2ce6b85f26fa2d880b7a5d3a4bd674c8d2844f46a14a0a31b72fbc27a969bd06725e1c183dee3db31f322783a02dac6962d384d0644b4926eff1d8d07706fb636125c814573667971e61f00752cd40775ffe931eb8a158b5d8ac52dc00ecd858456be6b9d81142f263673a0a74ad153f253b0b8e0880637d19bf3debbfa65f500decd9e511201c1ba369b738b8f85ba410fe96863e5925d53644f60dc0620c0137302cff24f7d2f16c17e55f129fe3ec4b1a9d6bb6fa6cf41ae6e498aeeca3bd9f8f761dd26effe24d332390b10223d9c64200bdd6291586cd089b25bb11c17a40d4d9c9bb4ddc076990f7a6bb76010ff8e73519a87563e885ff22091e3de853e823556a9c8f1e8bbbdb7ebe1d3e181aee31f0b04ec640f5778cc052d6a787a575df8b2b09d806db59714161c4cc6ea79b49dcdbdbc708b9ad83febd1198391e9df0c24f014af420afc01130ee9dcb011c62a072b5d57e0c02732f7db33abb2df04682be6bf706244bc3471d3eac6dccbeacc2026104650e29ff2e4b38199efbe50ee803d108328da32b9297917e4e3cecbf668df54563b112f6dfde1575c777b9ee76a5f0196e71e437814c01b7f04ed66af99a885b1d4ee1a4a17985d36fd3e650997d9696a1bd07de74f9194754a1610fe4ad7731f5c158f67fc02c6db92e05ff8a612c9a9502c5cdd719770191945558a92d56eee89fa800ffe8f8bb82ec769c9d5fbf30610e19db5e2332a752fbf612405f7e1d28a8267e5271ca18a387666425218176991a11911c7a8af6e58e995d809f17c0dd2f45277d8ac53fd2946af8e23691dee5fbb8dfd18987aea993f6bdd56774e5897716676926c0d8309f11c177e45ed2b7dab1df54700790b8543326e74af47f3bc0580df7c5ef0fe74d6a9c3bf1c0f43de84a03745f51142644115a412f39a06f2071d71f6bb001e9c88413abfa0926490f05a99bff4ff2d4b0ad30271468595c25a1a9dfb310d33fb6a405d6a7c9be2bbc80e3ef5f064821c7da98f304c4c63b16a6c3a695863ae505a15997f2ce4a6878a01aab380f892f21764a8828c05491741219ab6d3ffc3041202dd359b5fb8f9820bf23375854d7f30ef03f03b063abc849f753a4f7ae5ef4d660733e1525fa8cb474b7193884d40f6044e606c1b752d69157f3f729517352991bc9cea5d4ea3f3ffc17e784cafb4128b83ed5fca874efecf83dc7c60ea2ec94b5eb11829e5ebf77bd31544bd22305cf4bc71359eac2a784c0556e341b70c97d47113c8e8c59f0d13a9d91dd8c51dbb0fcc55b4674c7491c64b55594cbd0288e1be223dd2ee99c4006b5a0bb5aff99b62b9e8a648a0ca27fd1fcd04c4c081d2c28e21462ed20e5d0c5fc603858f4692b9f3dfdb33838a0d0ef686431c7b55abb94ec65848e0d11c3a915e0a4ac780b071caa88ae68230565e7665e78b19db83ab1da6a3db47594b501a36b322f2109b28c628a31d2113268c55c17f5d4a69c3cbed8b4962b4068fdec9f3ad5316a0df6d30a923a1fbc1076844ba68828f81a605e33fe265d58cb51c344fd673b20e9340e18d0690e81d0fa35a5658b5aebf7187a8f864e766ce8e8425e913ee92886133c39d9b385e65395c5d09aecaea95be2bb0c65f14b20e9d080ec234bd48331caa052e2ad9d04ece19cf30eebf928037c47f62047109ed52e705b45430bf6f99e7dd9aaf2a8a273979c8bf3d04d24d0ba41f62dc3e1ab41849caa47722a853146992a9137c475aab94d8f4f3b20a0430d0ba46078b0c1ff8efdda5bf15e4c64c5f4107c1e2af2121a91e5ae586232bda1aedd02689a758c523a959166844abd8580efb305362d8fa4dcae1caa78ac076c1052f4cf995b189d4b6638e095d24f2029f0955e31e794ec079500ea52be8709ecfcfb139107a82d3d1532da0caa5926414294a88b85d563fabf074fb48dd6a6014ce6d2a315c2dca574e238438115b690a775735c42fc396215759e310f6b48d66237a67fa2cd6bb649291b9832eee9f4cdaa729eca5400338dce03e6881eddeabd0f30257d47c1cecf417ed2bcecad262dee33e541075a37af8f1c3723b96af39146c15798f5acf0d8c9f501bdc4dab32b5dc30e8c45f6c56499f1e212fd57967e5f5bc6711d37c521df6c24bfee282742ab3efc4818794508ec99d49245908a10d358ee81993326a3480d0e92df9fac794b58ecbced9f3b40631c4a2609f3b633a45cf6082e003844fdb49cc54869a43b35a4df683da675c700518601556e06435805d6d9b97896663ba8b2346ca97e43b0fed9a1011ea4ae56fba2a286730df9d1b3b948e0e30293f664907f526378b5d14e2a0f0211d11cbf3d648e01df10a5add535ea380e892aa27d0f47d4f16e1520decd32d1af037efd4863be2fe9ce996bdce758e6d764e67285c28af6ed22e32ea6799c7304bb0ac136886f7df25931c78e38e64ed3df57ba12c456eb86fb5b25b559e1b76607fc27b9f603c572a638ec63586481da4aaf6ea806e3ae7ecbdf3f2756315bd3ba6fbb2011b4b2d31f45a5a7e5c52db5abe57eed287660cdd81a1f0321776ad80f3b01d2b08252e3bfa30ecc1f7b78c8e6012c6134cad27b241cee835c2c2aea9b89a1f936c23bd90fcf195a0f4535a993f6c0034448d6662327977c909202e0548eee0dd9eacc5501f2f4be90a3c48dda1e9903acccac84369a1d44846b238ca57960602129c6f541e4a144ce2701cb01e2077f1f0cf7e57f6ba1e660109e6caddb8aabe986af68241ddbaaa182defcc50e79a1e5e289b82fc6260834144bef3bd821e3ff30a68039a8b23829410a3785fbefdd13d0656fb3631dff094830be79ac42c794808c7ad842bbf99c41182b92273036114d003a77f96ce85ded563d4dd42bbf403ace664ad4dc8a7dfd6368b65c7ded2db74feedb5c57190c3547c9e034c25d015e9ab9bf2fee88ada9b343b5b880f02327425839640c3736f06c1fac03fd83a9b792517b4670d580e8c6849a68f5dfdf43306477d192c3e88423083ff0ad58ea43f13ae4065a107c9940fe91bad50c74f43f46a78c28ad85ed99a2bce381732327c3b8094ddc3fa25668150e38cb21fd784eb4e739a19305d755d4262f84e2676dc5655f519128b3596c4626b5660a87c8344730dd473a4271dbaf1e469d934b2dd21ccd063b38ff2994f2f4f52f927ff5ce9e9c0689dc4ef4ecdf71a4c75c7a44ca6e33fd201ffe8f3357ecea53d7ca35325945f73a94ced4ede228de3c91339a0f78427268e7a65ad358dc0401c028441865dd36b84d7683f9a39235ba396a224dcc36e56a23303a4bd5a5030f28ae46e98b63ebd0aecbee1a968ac7f70fe837d728eaeac95296523f83aa805a957ce1b72638d3ccf567bdda42153a7d3677f9e7edb99a65239c6ac559fb5a41880398a3c0745fe0169be5ccee060c7b444d118e66a7af8d8e94f8cf884df1036e1799ce8d9d00b113ccd91681dbdb0964b888fa119b5a84535d3baa45cd054646dab062ec38f1256295eadd997a1ae2258283893de60041c8bfeb44de71d85958b191f87c74a7afb9aeeebdbaa515d5b3871f50f043e7aead0c119ef12c2ac7c2dbd3646046100491a67a1b4f57c9ca127378434b24a958c756d18c695f7c3e263dee43ca7538386e96dd35528eb5d06af3c959d85adba1986c0a30fba7670217b2a604a58002090eb38a9c49e7782ca844f268fbd793c348e4012d8561ba149edddc8a9dc7098c49da8b0370e9d650be716c9b70489edf806c28bff6fcaa2e2d3f52d42d3d2f29241424e7fc60671036158a49c2f7f5e0f56bf6e22d6f5ce53468cf24c0d253cabc8d0f6921e634197c5635bbe8c2e45a514afc86135af550825e365acb01b792a92606d66c9422adfda8b70fe1c606bbc866638d7d1eebf09687d9fd44c74b8ce4b1b39b2085c24d5e77ea2139f4664671d77b9dab4a33e635671b3f72e0823f877c9038cab40423963fc4df62b9bf56a1eb38861fc755914a46449555e3ee035496c3eb2f0f3c9c9b50a0010c500b2f84b077f49f0f2a7e0c201186194a49af40702f88d614cda4fa96be73e97ce17152d560d772ed7f5ae46780a9f2718361041574597a65c6af1699d803e56f17d6c628aec5eb255ee27d10559ed512423bc35540e170ad83eb66193b228b0f2ecb02f6259a60e80f56ef77725e3dabd5697ef5218762a791ca3285dbdd06eefc2cf7ed8da6fbef356a0bb7824de53f86fa00cc60b92e8b5cf733e29abef08be26b9142ef7a2684e525c6d05d6754f2d2c678db47bd040f960f742a62d5a53ad576d8766055755c5cb1a2fb735fddb08be5616260f7956078b0f82e40b077f7025476d9a3e34aeae9bb2718ff2818d8f1c3608fdec2313a4f4dbad71ea10d3253f94244178da94bdad7a706fec4c2b01bc32e8712fca134f8d9b6d833ff0656acf1b7f531743e72edaecf32ea6bba54e51880d4ce9e915627caf9f31d68f80421c79164657ce1fabb807c60a64f1ee5d3cc4166c6e5d60a19c35ac7fa26ca1d8ff9f1a4202843536eb91b1b40527b5943a0846d0d7cff524e057c2d9b88e71af4bfb23f1838c97f47ea7be52661ecc226919e82ac5654b4554ee3607edaa7add322ec50d86f9d39e967067b58d81ff775367357913166fd7cdbbe5503a609db67ca512057b01c5e6aac6161d37fda2b4ea1150fbeec9387e2ac63b290e294f2be14d5865f5d0b65bfae1dabeb5ffcbe0819df71c927f14aa7436898d33537d713bfee88514033663b54bd808983c4c8f36ecca67e0a739cfa3618b2056c0ff843e9f79608d5c1664e3580b9e471af35139781ff2c668b84394beccc92e1b1ce46de18767a2d6d5ddab0e238cf367de6ba27e3edd3d7381cb38954fdbd91860f6b255fc1719ce429f120380c9a09b369a078ac8d175fbde85fcd45654854b7d3a6a71db3b97ebf0c3f4100a301f5145fe9806223521850e08dfb58e3f9cbc8e0ea8521499b6eebeebb0fc699056c90e579a2338c7523545d65e027a55de17ab58c4fb56530a40b4bad85086329eb36bae",
            "3": "7604b1f6310c977a9761e8b1fb6beea2dd453ed3451b3513cecdad9a27f1e16c68b0205b0adb1411552888b91e25eaf40c0ccf74e85d1c11aacbbf7feecc82b8f7190e538e6164290df52c752470e8f79352bd2d9f75dc6097abd2963fd71ab55d84426f08b637c10c5a379aee02f91a764a06afc603fb95cdf066753a3894e39fc8b4da84e7ab4aee729d7e4e1d6c9e99bbca9d00690caadbb29b36d60daa8fa3ccdc500722551a0477cebc0e6eeeacadc12243d3fba692fbd36f7d4f35199d3fc5a2f1aada71e264d54123f7e4f50c47e436c2b4d53a71ab48af9a4776aebc9a68c52604c763c4086e6fa4d439aaccff93a31ad52df14bed76cd97e316b4b1c40b6ea1d274b5f72c0c1d265b89da10689b3d70e776b75fd0dad6e15689b224dae507f5a7b6a1b80594cea1fd7eefee8cc6ec85ff317dee530cc54427b4ea4e5ee9a43907e0dd9e82b6c2509886f0b83817e713ac7de702f70ed86adffe97107101be80daff7dd7df1076303960fb2a96d47866cf8ca3e14abdbf8915c76c5af05f6e0fb6d5a7ffd2db0db26c39a40fd61046859c893085d38308f288da895f2508a80d60adafc9b41caaa59790419945f3152e18fa0a58e3e7ccfe642716957976fe1bda22c21d058f8f322fd7322231dc0d7b99327f4ad5e0e089f4bf9cc8934e6e133f06057af123d6e78468c987149d598d74f7934fce63a9407d4c70eab3d812f7f1ba44bf3fe98a6aa004ba0d47b5bd9e1c5b6949fb4474e15991ca5322d5f14105363c34891197b0a8ad16a86f51fed51825b90237ac7567fbe0dc2a6356b029324ec76644addf57e658b64a8827f4262595d86fb45b68bd9010abfa0d2d41cb2811a3f2030a166771d4485b0c0b3082aaa0d410534a83af49ba33842a4f54483f65a7e087793ab28a243155c653f0e4ee52b084ea5b926b410635567fb1b4763df8f2f9e180617b25114d8c06009a3c74f60c5be5aa9dcac09d57016c74aa2968cecf646a94d70775046c9cbc9d848dbd5d9a9d3dc3da6e073f371bc0a82f0fd9f73740f98da6fd8706fd577520ac2f74e9d6d2ec22e59042feabe07667dcc2781b0be91b0092d8cd20eef234d15a5a5f4ddac7f7c91b87b39a53139c48d3a16bba37d6ea3b1a9f7e04d80987a50e59f0f8a89d41c7e22147a9de4226c9a08e4b5445ad23db95c556a5db912e84df7aad79afcd6d5f3878d3b7a89b6664173657d508d6420cbf302422216eff8ad37879c03b6e2640019631b503a84d0096f0e0f157a3bb11af8b3552d45cb9f2de5197dfa2dfca636f2eb9afec3aee45dcdf106c6be2a1c5be0654a11e68fb94ec9f51cfdcbc4a4ae212ee24d5ffc2c70c783719d5c3a6168d27cbb89208eec6fd17f120d7e79f66e0803b16e4a7fe6607f46ada5b38c352a226965479e8c88065c908d80c7289f0f711d2c87a27926a19db624ea78c487eafb6bc0f52fa1f08b996d9eb1d8e9d4ee4ed2576fb0f13b020f4ef71d29768eb0f7ef79db00bd895b0f9b936aec155387a187d0450772dff8f216420ef826459be8539bfdd1ff1e4fafbd415e8a9994e04adec26589aa8f8d851343fbb5f6c8cbee2af9f86f4e716ad093ad0cea3e3eb8752515de3f16cc6e7bdf7b19fe1811fca186c10bfeaa9699374fbb4fcb4cfde98da3a899de4a652834d6368f2a69c60ea41cf95f135e23f7b60fc5e1e34c5e760a13e5d41560ec89458f3e71e83ed094de2709553c84877f72cfeddfefa1fc0c2e8306b9a1f649649aca5609a6d6467e6b08ce6903f9c51c313a865fa85f15a9cde48adf1b3541b4204bcc1ab97968ff0d1c1a92ae2cd35b66e1192d333edad65b24b290b1732f347edd27b8624aadbad62c3c957c4b810859025685543e92fb6801540481f1874338f59ffca978e04a5a5585d4129c48cceb64fea9f4e083ebbf9990b7f6d9db50921db330f8b6cb6127f5aed5a8ea5730e1db17d3f97a11d4d81745a27f8d8792d2e3990e66d9cdac3981a68d1b13e3ea11167b1a5861580e3c3b5bee2110c3012b5a8bbfea967edbd8fbe848f09f88428431a9172bccde4b60e0979beac51f8230e7b0a245c6810cc9bf5fb138b80cd3d2e2bf4e6e915828c680d377db37b6d27648847c93fae5f4540f11e2d9b9cde5a4d4a7a69f7d61dcc52ba6e74e271743f0f616c8dfd9cd1271b07d30b584f56e99277f4a755583e558bc2a09877064d2997fbf93b536410b6fdc5c2641a62a7327dfd6449760106667eb4549c334a447f13c71efb618f593fcc4cff71a3bcc4958f19723711bae85530dc01564c5429dd19f1b333d19d741b774e732c049f91b07b63e4abddbebfbe999c5d24b83f07ab635656071553b904a7019e268d1e7748d91281a08fdcebe5e1f185484d842ea8884ec6e8e93bbe56580d3daac6ec7bc64c384dcf89f9ee0ae21f77ff10aea90866bba15722071b06a778203135a6905ea5daa5d9ae5951ac6d0674551bb1ec96023f4668252ddc8fd9cab98b1b0961da61d7af19ab64577c33488d418d8634dd35798751feeabfce8eae509e40c861eeaf6e3aecd0e39158d91d69b0cf68e427dbeb4a89771b330abe1956f7b3406af9c0e7542a41492de3b1b0e426960916bad1b788153288cd3980a49ac4c0076b6753eb454756f61ca023e787f7d543b3ae7824526c7e309b4d359dae0b24fe341ad541fd0f6bfd81f0a9488e755f460cb52f28901a90869b3ebd4a956f47e69408aa489e275eaa750a64c9ed969e57cce1582ba28d7ce248c28f6e0c07b539316cb6a3c90b7e8b3d467eb56873ce9c97b55f0c12bb6562d1c38ef3b0ab5d3cac28bc10f3130b3e311eb5a4cc815d20dd54c0f0600aaccb5777997e0767e948781f8939cbf37eb9e28dfced1f6b2b157dea954d8fee16eefd2445222330f0614c037b3f281b5b690b36b54d413d9afe25fe1f963e2e8a06fc90fc972d5c4c1aa8c3d932b5a1bdd864dc955334e8bd565eb5bf78a781f8966f0105c0264ba3db2102583ae7930b591173fd8c622fde5e090b959cd808d67653cc112a816c55f43e60554d8dd7e3e9bbdaf9845349d3cc8aba1dd5f7447b35bbc4727857dfd5ed659bdda78d681503d84d89567444f1031b40483889d28c61fdc33ec3d9566169456a0d821241dd42afee0470f9aba4f2210e25a108afe922fc203ac85ff692ef0c57bd537453c8c7173ccd52703217cb8639b638cd6c3a1ba606fd120c81ab51220371fa7bad86a9ac0f5df78958a39a11a01a14efc32c0455fc60d35b388daac3ebeee8b665f0935d89f7bd773fb52b70568334377654d8ebcf91fed11be0b75498e32a90e1a5ee6e28aed4246db0889a6263852acf4df00e81ef1dac678ac0831c9c9cfa7762e67307c9bd635ae845f42c32fcf7e5024f2117548d8882f410445563948bf9470515666b13ccbab012b4773432c4d53ebade208aa8559caf3aa0e98be214a5ae3c0e49842dcb477a04d226a4eb815e87ab4f878d3988a9d858e67a7b84a093329a5721de1a9c4bbbebbc0cc1a7f1d6a33b9a3028acdd0e2f6d41b12c47aa6d89b6cfedf7937cb3a68f388904ca2c7687bceb49bb9aa7109a1b9236e7835cacf5dae84b0f0a6e36fdc13b5d1648d9c819ebb54448c69c4abfa96faf3ceae60417f3c6cd47f91c02d91dbb6583d02d39fa0a4eb2b87dcdd751b85b673c36069002404406b2b66a0e2db0bd0e34c0798b682d92477cbba5512f64a17bcf842efe82794925e67efda957ce66b55004016c37ed16135e0dcb3fe8eb940efe829ae5e3f3ed11fb19592c8dad031c5d7dde8c89fd302e85f54b9175617fc743133e6ebd1e88e7e24fa9306fd8a9dfd7214771bb93790fabce419c2894c0304ba195afef83230786f664db29789ba23135996a70810202f0cc437aafaabdb568a2155d100b58e4ca9b697361505b30677a7691fa88c610ba44b5676a10421fae814e3ddabb8d529fbe198e5fecaf4ab697b42845c0c6d06feb07b7326f42b15c6d4e8f9b59d95defe7c615495b1ecaae20448065650256f9576e857c8f81b2b2202f0aaf81a6d8591baef62480e55ff6a93ad2b904731a591e5e5414541f2ff8003420ebbcde9fd834d4740f7a99531532f65215a4a9fd2f1f7cee6dde7e2a99b01cc5957cf670451ac83cf780161c50f31dd01fc0ce636dc44d9f436bb2ac69f8b100f6efd11df87674871b2a01d7dd216ba27eb444cb3ecd28be7a1f42792a3c1b08fd596795f1568447ebecb537a1c9e046f5fd6febb5c9beb0d168559baf1b624203a44ecce19b81188fdb7ad1d271ea1b0b47fdec4610be5d3d8af228cafb0792503f5efd0430a3746ad75059f2607f20aaeb7703a07c2bf211bb142cb30283779caefeb9cdec3e0e92a668f5484d2345649089e014fd5ffbdd1d69ad509fe60733ff36df550f4e97871f1b15ea4f7ddaf0fc6ae4f92605eee255353335a4ac433c81677f056a140e803f3b927258460d69f416aa8181a02922aa7718a86806b6adcaf42699bf26c7871ad3ff5bc279cd821f3e91ae34fd5ae1c987ca8c4b6a3139d63fb750e5cb852a1b040adb2aaecadfc124e3bceee5e85aadca8d371f8056ccdde298136ce237442cee760c8e26ebddd8a763000987436a0adddf7d43ccdd919ca2a8ae84d73caee967be18f37f331de80d83718bb51a004d065fb28debae869a96bf6de92f3baf82f1d9d150cc35263b47120b57e56439d63caabae90dd0786ba9718f4dedc058e4f0ecb5c19d8765d9b70567f44cf0813e8d43b3ecbb868afa8e5399a4d63bab18fbe0add0d9ffd9f1b94e036f7bba2f96d24271ab7f500810e2ee59644d620af70fb55728fa643263bf8717de4d788d32cd9c171a1d81036b4904f89ebd5120ceb32fc96f053731552aa8a5be52f8c43bfb143abdd1abeaf90437e6acb77fc8aca4d7f2dc5be404b7230ff36a9747706dacaa629475c4caebf3ba8d30cef04e17051fda348e27e7ac236abcc2c9ff0c8178b4bf2e994491762b0471cc8e405d4d963505d3c14d44aa3b85e176adecd35dc83871fb14fa3bc89bd32af6f3e2b7d2d0cb2772f4756efc839a6ec3ac185e3482ced4a86d5d14a68fc9018208268c4bfc5def5965dcc9d3b81c9792da382a48634a65ccb2cbcf3de73881ce30c89ece1979f35c8e5e4ab51e1ca3ba780393bc2521fc6242f18511d810562a734b629fbfe9d452a5226f7ba447d0693831fd6038473d94a4ded7ed4eb04e1d8c800619d1ab567172b7301383cdb206f8ce1f52e88e49e6355e01647bc06f255607d61b858d1e451996b365ce6696e220609f160d828cdf0bd000778972b97bf05b4cbb091cbd2ed9d234c07ab293e32292616f5372d3e5b3cd38cf1594a38d4cce472d0e3f93dced673ccac9f06cc43244f4373577eb070d03569e80557a213f57b4e2dac8a81886e3882306516b29a311faec6bd9ffafcaa0fdf321b95d5d4a5d931130f39ce6d5d6a0c2c2b3808eeda4f892e8113152c19ac1ad2287fe18fed743547a428576f59ae29a08676a3c06b2fee2ad33e5d72411abf2c8ccb8a2e024a97c34060199ebebba65a451794d0cef0506c3808449075cfa02b23f8fd7d60250aaf25f59ab540280bdf067d30197eb0a1827ccd22a23e152c608579191e3fe65d962f841b199db19fe2ef5757f2a014a12d55fbebb0a35d1dae6232ab63f2060eb5f64d1fad122f13faa6fe75674e8c2887ddb347dfdaad1e2d1a3a74201b4e2e56cbef2a9ef564acc062e9e7d05373561062827660ea70e318e5ab63cd3712bc4d0d6b55c6e80531a6c73a0c3a0124478acd5f8fc43c14fe82a4e84d4a733fbb263b2249afea04e200fb936d240d9649bb6b1adee1f80781e58bfecfe13b3a109fd91c6c05c6fc00b44fca26f4663ce21b26f8ab048d039cf3fe00714d9f98f2f1210625f989cdee2aadea00c849fd11f23fc41ec2f1d6f9b623660c3ac2ec20726a0009eaacba6f596b069df65967229f79a7a768a2678c7cfc5d87f15738e13d0e56004c0b01f7146d7daa58ec88d0b8bb684adde465f93e715eec0aa7851d27cb110d9a33360a4a8525be3e22be5ecbf5ae0c83a26c636cbfdfe66388bd7503071d3b496c19e2cf384ccd0ee7214616f844dee91f91debf872629d41bd550c0a51a0514d38436300c8b20606d033f1a07e11f86b1fa6655a4185327d173adaa485a05bb83f95f2f5f524f5079fee48aceb3d896c2c1e57f1bfa2"
          }
        }
      },
      publishedDocuments: {
        "81b16a3b39e8be78b25894ca0f54a998dbec88452365a2d4af89f9f659bf5908": {
          "text": "Example Court (testnet fiction), order 0301/2026: disclose the amounts of the two transfers named in the sealed scope. Test only, not a real order.",
          "salt": "26d0666c9948f0043002c6e09a7d3df24a3dc1a01a9e81dfa895534c7ec73d50"
        }
      },
      recordedTxs: [
        { hash: "7e67ae833e88ef33d11f894fe058a1c3873d806ca07b77b28667084d6e174cf9", what: "The operator deploys the auditor registry, as its admin and its only manager" },
        { hash: "c9f6d9aa27ac98571507516d39ee4b5441a34cafd27c7a60d5faea09eb195162", what: "The operator deploys the Countersign contract" },
        { hash: "7e1f1d8fc3abb8a6be59e35f1bbd13d8eb300359b4f87190221528b21f64c7ef", what: "The operator makes the contract a manager of the registry" },
        { hash: "f33633f7a6a70978a2301018d2ff2c96eb8e606d30b38553255a2fd3db6da30e", what: "The operator gives up its manager role" },
        { hash: "03a8db0eb0c5f9d0539f05a57aadaee7726dbb5f91b9180fdef1c928de394892", what: "The operator gives up the admin role: the registry has no admin" }
      ]
    }
  ];
  function peopleRun(p, pins) {
    const f = p.file;
    const build = pins.find((x) => x.sha256 === p.record.wasmSha256)?.name;
    const warrants = p.record.snapshot?.warrants ?? [];
    const did = (what) => p.recordedTxs.some((t) => t.what === what);
    return {
      contract: p.record.contract,
      name: "Second instance",
      title: `A second instance${build ? `, on the build ${build}` : ""}`,
      summary: [
        "A second contract with a key of its own, named in reference/three-people.json.",
        did(REGISTRY_CALLS.renounce_role) && did(REGISTRY_CALLS.renounce_admin) ? "The operator gave up its two roles in the registry, manager and admin, with npm run operator -- renounce." : "",
        warrants.length > 0 && warrants.every((w) => w.checked) ? "The contract checks each part as a guardian posts it, against a point the authority published at opening." : ""
      ].filter(Boolean).join(" "),
      date: (p.record.snapshot?.events[0]?.closedAt ?? p.record.readAt.iso).slice(0, 10),
      guardians: "",
      people: f.guardians ?? [],
      evidence: [{ label: "reference/three-people.json", href: doc2("reference/three-people.json") }, ...p.evidence ? [{ label: p.evidence, href: doc2(`contracts/warrant/evidence/${p.evidence}`) }] : []],
      recordedTxs: p.recordedTxs,
      ...f.labels ? { labels: f.labels } : {},
      ...typeof f.token === "string" ? { token: f.token } : {},
      ...f.sealedDocuments ? { sealedDocuments: f.sealedDocuments } : {},
      ...f.publishedDocuments ? { publishedDocuments: f.publishedDocuments } : {}
    };
  }
  function runsOf(people, pins) {
    return people && notReady(people.record, people.registryClosed) === null ? [peopleRun(people, pins), ...RUNS.filter((r) => r.contract !== people.record.contract)] : RUNS;
  }
  var REGISTRY_CALLS = {
    deploy: "The operator deploys the auditor registry, as its admin and its only manager",
    grant_role: "The operator makes the contract a manager of the registry",
    renounce_role: "The operator gives up its manager role",
    renounce_admin: "The operator gives up the admin role: the registry has no admin"
  };
  var explorerTx2 = (hash2) => `https://stellar.expert/explorer/testnet/tx/${hash2}`;
  var explorerContract2 = (id) => `https://stellar.expert/explorer/testnet/contract/${id}`;
  var explorerAccount2 = (id) => `https://stellar.expert/explorer/testnet/account/${id}`;
  var docLink = doc2;

  // site/src/render.ts
  var tx = (hash2, label, context) => {
    if (!hash2) return null;
    const text = label ?? `tx ${hash2.slice(0, 8)}`;
    return h("a", { class: "tx", href: explorerTx2(hash2), rel: "noopener", target: "_blank", "aria-label": context ? `${text}, transaction: ${context}` : `${text}, transaction ${hash2.slice(0, 8)}` }, text);
  };
  var account = (address, label) => h("a", { class: "addr", href: explorerAccount2(address), rel: "noopener", target: "_blank", title: address }, label ? `${label} ` : "", h("span", { class: "mono" }, shortHash(address)));
  var contractLink = (id) => h("a", { class: "addr", href: explorerContract2(id), rel: "noopener", target: "_blank", title: id }, h("span", { class: "mono" }, id));
  var hash = (value, title) => value ? h("span", { class: "mono hash", title: `${title}: ${value}` }, shortHash(value)) : h("span", { class: "muted" }, "not read");
  var when = (t) => t === null ? h("span", { class: "muted" }, "not read") : h("time", { class: "mono", datetime: new Date(t * 1e3).toISOString() }, utc2(t));
  var requester = (label, role) => label === null ? null : role === "reference" ? label : label.replace(/^(.+), testnet fiction$/, "$1 (testnet fiction)");
  var andList = (xs) => xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
  var guardiansText2 = (xs) => xs.length === 0 ? "none yet" : xs.length === 1 ? `guardian ${xs[0]}` : `guardians ${andList(xs)}`;
  var Guardians = (xs) => xs.length === 1 ? `Guardian ${xs[0]}` : `Guardians ${andList(xs)}`;
  var STAMP_TEXT = {
    Open: "Open",
    Approved: "Approved",
    Delivered: "Delivered",
    Rejected: "Refused",
    Expired: "Expired",
    Late: "Late",
    Revealed: "Revealed",
    Published: "Published"
  };
  var VIOLATION_WORDS = {
    WrongPoint: "delivered a part for the wrong transfer",
    OutOfScope: "delivered outside the warrant",
    BadProof: "sent an invalid proof"
  };
  var violationWords = (kind) => VIOLATION_WORDS[kind] ?? kind;
  function stamp(text, tone, title) {
    return h("span", { class: `tag tag-${tone}`, title: title ?? null }, text);
  }
  var stateTone = (state) => state === "Late" || state === "Revealed" ? "warn" : state === "Published" ? "ok" : "neutral";
  function pending(w) {
    const g = w.state === "Revealed" ? w.guardians.filter((x) => x.delivered && !x.published).map((x) => x.index) : [];
    return g.length === 0 ? "" : `, ${guardiansText2(g)} ${g.length === 1 ? "has" : "have"} not published`;
  }
  function outcomeParts(w) {
    const out = [{ text: `${STAMP_TEXT[w.state] ?? w.state}${pending(w)}`, tone: stateTone(w.state) }];
    if (w.late && w.state !== "Late") out.push({ text: "Was late", tone: "warn" });
    if (w.authorityFaults.length) out.push({ text: `The authority caught: published ${w.authorityFaults.length === 1 ? "a false point" : `${w.authorityFaults.length} false points`}`, tone: "bad", title: w.authorityFaults.map((f) => f.text).join(". ") });
    const byGuardian = /* @__PURE__ */ new Map();
    for (const v of w.violations) byGuardian.set(v.guardian, [...byGuardian.get(v.guardian) ?? [], v.kind]);
    for (const [g, kinds] of [...byGuardian].sort((a, b) => a[0] - b[0]))
      out.push({ text: `Guardian ${g} caught: ${kinds.map(violationWords).join("; ")}`, tone: "bad", title: kinds.map((k) => `${k}: ${VIOLATION_TEXT[k] ?? k}`).join(". ") });
    return out;
  }
  function stamps(w) {
    return outcomeParts(w).map((p, i) => [i ? " " : "", stamp(`${p.text}.`, p.tone, p.title)]);
  }
  var SOURCE_TEXT = { archive: "archive only", live: "new, live", both: "archive and live agree" };
  function marked2(e) {
    if (!e.live) return /* @__PURE__ */ new Map();
    return new Map([...e.sources].filter(([, s2]) => s2 !== "both"));
  }
  function sourceTag(s2) {
    if (!s2) return null;
    return h("span", { class: `src src-${s2}`, title: s2 === "archive" ? "Read from the archive in the repository; older than what the RPC still serves, or the page is offline" : s2 === "live" ? "Read live from the testnet; newer than the archive" : "In the archive and on the live testnet, identical" }, SOURCE_TEXT[s2]);
  }
  function custody(steps, sources) {
    return h(
      "ol",
      { class: "custody" },
      steps.map(
        (s2) => h(
          "li",
          { class: `step step-${s2.tone}` },
          h("time", { class: "mono step-time", datetime: s2.at }, s2.at.replace("T", " ").replace(/Z$/, " UTC")),
          h("span", { class: "step-text" }, s2.text, " ", h("span", { class: "step-links" }, tx(s2.txHash, void 0, s2.text), sourceTag(sources.get(s2.key))))
        )
      )
    );
  }
  var dayTime = (iso) => iso.replace("T", " ").replace(/\.\d+Z$|Z$/, " UTC");
  function renderSources(archive, live) {
    const arch = archive ? h("p", null, h("strong", null, "Archive: "), `${archive.reference.record ? `the reference instance read from the testnet on ${dayTime(archive.reference.record.readAt.iso)} at ledger ${archive.reference.record.readAt.ledger}, and the demonstrations` : `read from the testnet on ${dayTime(archive.takenAt)} at ledger ${archive.ledger}`}, kept in the repository as `, h("span", { class: "mono" }, "site/data/archive.js"), ". The public RPC keeps events for about 7 days; the archive keeps them after that.") : h("p", null, h("strong", null, "Archive: "), "not found next to this page (site/data/archive.js). Only the live testnet can be shown.");
    let liveLine;
    switch (live.state) {
      case "off":
        liveLine = h("p", null, h("strong", null, "Live: "), live.reason);
        break;
      case "reading":
        liveLine = h("p", { "aria-live": "polite" }, h("strong", null, "Live: "), `reading the testnet from your browser (${live.detail})...`);
        break;
      case "done":
        liveLine = h("p", { "aria-live": "polite" }, h("strong", null, "Live: "), `read from the testnet RPC by your browser at ledger ${live.ledger} (${live.at.replace("T", " ").replace(/\.\d+Z$|Z$/, " UTC")}). Each case file says whether the archive and the chain agree.`);
        break;
      case "failed":
        liveLine = h("p", { "aria-live": "polite" }, h("strong", null, "Live: "), `the testnet could not be read (${live.error}). Showing the archive only.`);
        break;
    }
    return h("div", { class: "sources-inner" }, arch, liveLine);
  }
  var REFERENCE_NOT_LOADED = "The reference instance could not be loaded: reload the page, or read reference/testnet.json in the repository.";
  var HISTORY_COMMAND = "npm run verify -- --reference --history";
  function registerLine(entries2) {
    const of = (role) => entries2.filter((e) => e.role === role).flatMap((e) => e.view.warrants);
    const [ref, demo] = [of("reference"), of("demo")];
    const n2 = (x, one, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;
    const violations = (ws) => ws.reduce((a, w) => a + w.violations.length + w.authorityFaults.length, 0);
    const byAuthority = demo.reduce((a, w) => a + w.authorityFaults.length, 0);
    const late = (ws) => ws.filter((w) => w.late).length;
    if (ref.length + demo.length === 0) return "No warrant could be loaded yet.";
    const own2 = `${violations(ref) ? n2(violations(ref), "violation") : "no violation"}, ${late(ref) || "none"} late`;
    return [
      `${n2(ref.length + demo.length, "warrant")}.`,
      ref.length ? `The reference instance's ${ref.length}: ${own2}.` : "",
      demo.length ? `The demonstrations' ${demo.length} exercise the rules: ${n2(violations(demo), "violation")} caught, ${byAuthority ? `${byAuthority} of them by the authority, ` : ""}${n2(late(demo), "warrant")} recorded late, ${demo.filter((w) => w.state === "Rejected").length} refused.` : ""
    ].filter(Boolean).join(" ");
  }
  function caseLine(entries2, reference) {
    const n2 = entries2.filter((e) => e.role === "demo").length;
    const older = entries2.filter((e) => e.role === "demo" && e.view.format === "older").length;
    const demos = `${n2} demonstration${n2 === 1 ? "" : "s"}${older ? `, ${older} of them on an older build that the checks at the top do not read or count` : ""}`;
    return reference === "shown" ? `The reference instance, named in reference/testnet.json, is listed first, then ${demos}.` : `${reference === "not deployed" ? "The reference instance is not deployed yet: reference/testnet.json names no contract." : REFERENCE_NOT_LOADED} Listed: ${demos}.`;
  }
  function renderPeople(entries2, archive) {
    const e = entries2.find((x) => x.role === "reference");
    if (!e) return null;
    const labels = referenceLabels(e, archive);
    const people = e.view.guardians.map((g) => {
      const url = guardian_proofs_default.proofs.find((p) => p.text.includes(`contract: ${e.contract}
`) && p.text.includes(`account: ${g.address}
`))?.url;
      const note = url ? `${REPO_URL}${url.slice(url.indexOf("/issues/"))}` : null;
      const name = labels[g.address];
      return note && name ? h("a", { href: note, rel: "noopener", target: "_blank" }, name) : null;
    });
    if (people.length !== 3 || people.some((p) => p === null)) return null;
    return [h("strong", null, "Three people hold the reference key"), ": ", people[0], ", ", people[1], " and ", people[2], ". Each name opens a note signed with that guardian's key and posted from their own GitHub account.", secondKey(entries2, e)];
  }
  function secondKey(entries2, ref) {
    const e = entries2.find((x) => x.run?.people);
    if (!e || !sameAccounts(e.view.guardians, ref.view.guardians) || e.view.registryHoldsGroupKey !== true) return null;
    const ws = e.view.warrants;
    return [
      " They also hold the key of ",
      h("a", { href: `#case-${e.contract}` }, "a second contract"),
      ws.length && ws.every((w) => w.checked) ? ", with the same accounts: there each part is checked as it is posted." : ", with the same accounts."
    ];
  }
  var sameAccounts = (a, b) => a.length === 3 && b.length === 3 && a.every((x) => b.some((y) => y.address === x.address));
  function numbered(entries2) {
    const all = entries2.flatMap((e, order) => e.view.warrants.map((w) => ({ e, order, w })));
    all.sort((a, b) => (a.w.openedAt ?? Infinity) - (b.w.openedAt ?? Infinity) || a.order - b.order || a.w.id - b.w.id);
    return all.map(({ e, w }, i) => ({ e, w, no: i + 1 }));
  }
  function caseOrder(entries2, firstRun) {
    const rank = (e) => e.role === "reference" ? 0 : e.run?.people ? 1 : e.contract === firstRun ? 2 : 3;
    return entries2.map((e, i) => ({ e, i })).sort((a, b) => rank(a.e) - rank(b.e) || (b.e.run?.date ?? "").localeCompare(a.e.run?.date ?? "") || a.i - b.i).map((x) => x.e);
  }
  function referenceLabels(e, archive) {
    const out = {};
    const gs = (e.role === "reference" ? archive?.reference.file.guardians : e.run?.people) ?? [];
    for (const g of gs) {
      const key = namedKeyHex(g.x25519);
      if (g.label && g.address && key !== "" && e.view.guardians.some((x) => x.index === g.index && x.address === g.address && x.x25519 === key)) out[g.address] = g.label;
    }
    return out;
  }
  var nameOf = (e, index, labels) => {
    const g = e.view.guardians.find((x) => x.index === index);
    return g && labels[g.address] || `Guardian ${index}`;
  };
  var xy = (deg, r) => {
    const a = (deg - 90) * Math.PI / 180;
    return [Number((150 + r * Math.cos(a)).toFixed(1)), Number((150 + r * Math.sin(a)).toFixed(1))];
  };
  var at = (deg, r) => xy(deg, r).join(" ");
  function drawSeal(id, desc, parts, small, extra = "") {
    const R = 126;
    const hatch = `${id}-hatch`;
    return s(
      "svg",
      { class: `seal${small ? " seal-small" : ""}${extra ? ` ${extra}` : ""}`, viewBox: "0 0 300 300", role: "img", "aria-labelledby": `${id}-t` },
      s("title", { id: `${id}-t` }, desc),
      s("defs", null, s("pattern", { id: hatch, width: 9, height: 9, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, s("rect", { width: 9, height: 9, class: "hatch-bg" }), s("rect", { width: 4, height: 9, class: "hatch-line" }))),
      s("circle", { class: "seal-ring", cx: 150, cy: 150, r: 140 }),
      parts.map((p, i) => {
        const a0 = i * 120;
        const [lx, ly] = xy(a0 + 60, R * 0.58);
        const [bx, by] = xy(a0 + 60, R * 0.92);
        return s(
          "g",
          { class: `seal-part is-${p.look}${p.look === "filled" && i === 1 ? " is-second" : ""}`, style: `--i: ${i}` },
          s("path", { d: `M150 150 L${at(a0, R)} A${R} ${R} 0 0 1 ${at(a0 + 120, R)} Z`, fill: p.look === "partial" ? `url(#${hatch})` : null }),
          small ? null : s(
            "text",
            { x: lx, y: ly - (p.lines.length - 1) * 7, "text-anchor": "middle" },
            p.lines.map((line2, j) => s("tspan", { class: j === 0 ? "seal-name" : "seal-why", x: lx, dy: j === 0 ? 0 : 14 }, line2))
          ),
          p.caught ? s(
            "g",
            { class: "seal-caught" },
            s("circle", { cx: bx, cy: by, r: small ? 22 : 12 }),
            s("path", { d: small ? `M${bx - 9} ${by - 9} L${bx + 9} ${by + 9} M${bx + 9} ${by - 9} L${bx - 9} ${by + 9}` : `M${bx - 5} ${by - 5} L${bx + 5} ${by + 5} M${bx + 5} ${by - 5} L${bx - 5} ${by + 5}` })
          ) : null
        );
      }),
      [0, 120, 240].map((deg) => {
        const [x2, y2] = xy(deg, R + 2);
        return s("line", { class: "seal-crack", x1: 150, y1: 150, x2, y2 });
      }),
      s("circle", { class: "seal-hub", cx: 150, cy: 150, r: 28 }),
      s("circle", { class: "seal-key", cx: 150, cy: 144, r: 6.5 }),
      s("path", { class: "seal-key", d: "M147 147 h6 l2 14 h-10 z" })
    );
  }
  function currentEpoch(e) {
    const dkg = (e.live?.snapshot ?? e.archived?.snapshot)?.dkg ?? [];
    return dkg.reduce((a, d2) => a && a.epoch >= d2.epoch ? a : d2, null);
  }
  function keyBeingMade(e) {
    const cur = currentEpoch(e);
    return cur !== null && cur.phase === "Collecting" && (e.view.keyEpoch === null || cur.epoch > e.view.keyEpoch);
  }
  function keySeal(e, labels, small = false) {
    const v = e.view;
    const cur = currentEpoch(e);
    const parts = [1, 2, 3].map((index) => {
      const g = v.guardians.find((x) => x.index === index);
      const name = nameOf(e, index, labels);
      if (g?.suspended) return { look: "suspended", lines: [name, "suspended"] };
      if (v.keyEpoch !== null && v.confirmedBy.includes(index)) return { look: "filled", lines: g?.popBlamed ? [name, "proof of possession", "blamed"] : [name, "key confirmed"] };
      if (g?.popBlamed) return { look: "hollow", lines: [name, "proof of possession", "blamed"] };
      if (cur?.disqualified.includes(index)) return { look: "hollow", lines: [name, "disqualified"] };
      if (keyBeingMade(e)) return { look: "waiting", lines: [name, "key being made"] };
      return { look: "hollow", lines: [name, "not confirmed"] };
    });
    const desc = `Key of the reference instance, held in three parts: ${parts.map((p, i) => `${p.lines[0] !== `Guardian ${i + 1}` ? `Guardian ${i + 1}, ` : ""}${p.lines.join(", ")}`).join("; ")}.`;
    return drawSeal(`key-${small ? "s" : "l"}-${e.contract.slice(0, 8)}`, desc, parts, small);
  }
  function warrantPart(w, g, name) {
    const caught = g.violations.length > 0;
    const tail = caught ? ["caught by the contract"] : [];
    if (g.vote === "approved" && g.delivered) return { look: "filled", lines: [name, "delivered its part", ...tail], caught };
    if (g.vote === "approved" && g.partial) return { look: "partial", lines: [name, "gave only some", "of its parts", ...tail], caught };
    if (g.vote === "approved") return { look: "partial", lines: [name, "approved, did not", "deliver", ...tail], caught };
    if (g.vote === "rejected") return { look: "hollow", lines: [name, "refused", ...tail], caught };
    return { look: "waiting", lines: [name, w.state === "Open" ? "has not voted" : "did not take part", ...tail], caught };
  }
  function warrantCaption(w) {
    const pick = (f) => w.guardians.filter(f).map((g) => g.index);
    const delivered = pick((g) => g.vote === "approved" && g.delivered);
    const approved = pick((g) => g.vote === "approved");
    const onlyApproved = pick((g) => g.vote === "approved" && !g.delivered && !g.partial);
    const partly = pick((g) => g.partial === true);
    const refused = pick((g) => g.vote === "rejected");
    const none = pick((g) => g.vote === null);
    const out = [];
    if (w.openable) {
      out.push(`opened by ${guardiansText2(delivered)}.`);
      if (onlyApproved.length) out.push(`${Guardians(onlyApproved)} approved but did not deliver.`);
      if (refused.length) out.push(`${Guardians(refused)} refused.`);
    } else if (w.state === "Rejected") {
      out.push(`refused by ${guardiansText2(refused)}, so nothing can be opened.`);
      if (approved.length) out.push(`${Guardians(approved)} approved.`);
    } else {
      out.push(approved.length ? `approved by ${guardiansText2(approved)}${delivered.length ? `, delivered by ${guardiansText2(delivered)}` : partly.length ? "" : ", with no part delivered"}${partly.length ? `; ${guardiansText2(partly)} gave only some of the parts, which with another guardian's may open a transfer.` : "; not opened."}` : "no guardian has approved it; not opened.");
      if (refused.length) out.push(`${Guardians(refused)} refused.`);
    }
    if (none.length) out.push(`${Guardians(none)} ${w.state === "Open" ? `${none.length === 1 ? "has" : "have"} not voted yet` : "did not take part"}.`);
    for (const g of w.guardians) if (g.violations.length) out.push(`The contract caught guardian ${g.index}: ${g.violations.map(violationWords).join("; ")}.`);
    return out.join(" ");
  }
  function warrantSeal(e, w, labels) {
    const parts = [1, 2, 3].map((i) => warrantPart(w, w.guardians.find((g) => g.index === i) ?? { index: i, vote: null, delivered: false, published: false, violations: [] }, nameOf(e, i, labels)));
    const desc = `Warrant ${w.id}, one part per guardian: ${parts.map((p) => p.lines.join(", ")).join("; ")}.`;
    return drawSeal(`warrant-${e.contract.slice(0, 8)}-${w.id}`, desc, parts, false);
  }
  function keyLine(e) {
    const v = e.view;
    const cur = currentEpoch(e);
    if (keyBeingMade(e) && cur) {
      const [n2, what] = cur.confirmed.length ? [cur.confirmed.length, "confirmed the key"] : cur.shared.length ? [cur.shared.length, "sent their sealed shares"] : [cur.posted.length, "posted their part"];
      return `On the reference instance the key ceremony is under way: ${n2} of 3 guardians have ${what}.`;
    }
    if (v.keyEpoch !== null) {
      const made = [...v.ceremony].reverse().find((x) => x.event === "key_set" || x.event === "key_pending") ?? [...v.ceremony].reverse().find((x) => x.event === "dkg_confirmed");
      return `On the reference instance the group key was made${made ? ` on ${made.at.slice(0, 10)}` : ""}${v.confirmedBy.length ? `, confirmed by ${guardiansText2(v.confirmedBy)}` : ""}.`;
    }
    return "The reference instance has no group key yet.";
  }
  function heroTitle(entries2) {
    const list5 = numbered(entries2);
    const pick = list5.filter((x) => x.e.role === "reference").pop() ?? list5.pop();
    if (!pick) return "The latest warrant";
    return `${pick.e.role === "reference" ? "The reference instance's latest warrant" : "A demonstration's warrant"}${pick.w.openedAt !== null ? `, opened ${utc2(pick.w.openedAt).slice(0, 10)}` : ""}`;
  }
  function renderHero(entries2, archive, reference) {
    const ref = entries2.find((e2) => e2.role === "reference") ?? null;
    const list5 = numbered(entries2);
    const newest = (xs) => xs[xs.length - 1] ?? null;
    const pickRef = newest(list5.filter((x) => x.e.role === "reference"));
    const pick = pickRef ?? newest(list5);
    const rule = h("p", { class: "seal-rule" }, "Two of the three must deliver their parts to open one named transfer, and the chain records every step.");
    const checked = entries2.find((x) => x.role === "demo" && x.run?.refused && x.view.warrants.some((w2) => w2.checked && w2.openable));
    const checkedLine = checked ? h("p", { class: "seal-key-line" }, "On a checked warrant, the contract refuses a wrong part as a guardian posts it, without seeing which transfer it opens. The refused part stays readable in the guardian's failed transaction. ", h("a", { href: `#refused-${checked.contract}` }, "See the refusals")) : null;
    const refLine = ref ? h("p", { class: "seal-key-line" }, keyLine(ref), " ", h("a", { href: `#case-${ref.contract}` }, "Open the reference case file")) : reference === "not deployed" ? h("p", { class: "seal-key-line" }, "The reference instance is not deployed yet: ", h("span", { class: "mono" }, "reference/testnet.json"), " names no contract.") : h("p", { class: "seal-key-line" }, REFERENCE_NOT_LOADED);
    if (!pick) {
      return h("div", { class: "reference-inner" }, h("p", { class: "seal-caption" }, archive || entries2.length ? "No warrant has been opened yet." : "No warrant could be loaded yet."), rule, refLine);
    }
    const { e, w } = pick;
    return h(
      "div",
      { class: "reference-inner" },
      warrantSeal(e, w, referenceLabels(e, archive)),
      h("p", { class: "seal-caption" }, h("a", { href: `#w-${e.contract}-${w.id}` }, `Warrant ${w.id} of ${e.role === "reference" ? "the reference instance" : e.run?.name ?? "a demonstration"}`), `: ${warrantCaption(w)}`),
      e.role === "demo" ? h("p", { class: "seal-note" }, `This is a demonstration warrant on a test instance (${e.run?.name ?? "demonstration"}${e.run?.people ? "" : ", three guardian accounts on one computer"}). ${ref ? "The reference instance has no warrant yet." : reference === "not deployed" ? "The reference instance is not deployed yet." : "The reference instance could not be loaded."}`) : null,
      rule,
      checkedLine,
      refLine
    );
  }
  var VOTE_TEXT = { approved: "approved", rejected: "refused" };
  function guardianWords(g) {
    const did = [g.vote ? VOTE_TEXT[g.vote] : "no vote", g.delivered ? "delivered" : g.partial ? "delivered only some parts" : "", g.published ? "published" : ""].filter(Boolean);
    return `Guardian ${g.index}: ${did.join(", ")}${g.violations.length ? `; caught: ${g.violations.map(violationWords).join("; ")}` : ""}`;
  }
  function dots(w) {
    return h(
      "span",
      { class: "dots", "aria-hidden": "true" },
      w.guardians.map((g) => h("span", { class: `dot dot-${g.vote ?? "none"}${g.violations.length ? " dot-caught" : ""}`, title: guardianWords(g) }))
    );
  }
  function voteCount(w) {
    if (w.state === "Rejected") return "refused";
    const yes = w.guardians.filter((g) => g.vote === "approved").length;
    const no = w.guardians.filter((g) => g.vote === "rejected").length;
    return `${yes} of 3 approved${no ? `, ${no} refused` : ""}`;
  }
  function renderDocket(entries2, archive) {
    const list5 = numbered(entries2);
    if (list5.length === 0) return h("p", { class: "muted register-empty" }, archive || entries2.length ? "No warrant has been opened on any listed instance yet." : "No warrant could be loaded: the archive did not arrive and the testnet was not read.");
    const allDemo = list5.every((x) => x.e.role === "demo");
    const rows = list5.map(
      ({ e, w }) => h(
        "li",
        { class: `docket-row state-${w.state.toLowerCase()}` },
        h("span", { class: "reg-no", title: `warrant ${w.id} of its instance` }, `${w.id}`),
        h(
          "div",
          { class: "reg-case" },
          h("a", { href: `#w-${e.contract}-${w.id}` }, e.run?.name ?? "Reference", " ", h("span", { class: "nowrap" }, `warrant ${w.id}`)),
          e.role === "demo" && !allDemo ? h("span", { class: "demo-chip" }, "demo") : null,
          h("span", { class: "reg-who" }, "Requested by ", requester(w.authorityLabel, e.role) ?? (w.authority ? h("span", { class: "mono" }, shortHash(w.authority)) : "not read"))
        ),
        h("div", { class: "reg-votes" }, dots(w), h("span", { class: "reg-count" }, voteCount(w)), h("span", { class: "visually-hidden" }, `. ${w.guardians.map(guardianWords).join(". ")}.`)),
        w.openedAt !== null ? h("time", { class: "reg-date", datetime: new Date(w.openedAt * 1e3).toISOString() }, `${utc2(w.openedAt).slice(0, 16)} UTC`) : h("span", { class: "reg-date muted" }, "not read"),
        h("p", { class: "reg-outcome" }, stamps(w))
      )
    ).reverse();
    return h(
      "div",
      { class: "register-box" },
      allDemo ? h("p", { class: "register-note" }, `All warrants below are demonstrations${entries2.some((x) => x.run?.people) ? "" : ": three guardian accounts on one computer"}.`) : null,
      h("div", { class: "register-head", "aria-hidden": "true" }, h("span", null, "Warrant"), h("span", null, "Case"), h("span", null, "Votes"), h("span", null, "Opened"), h("span", null, "Outcome")),
      h("ol", { class: "register", "aria-label": "Every warrant on this page, the newest first; each numbered by its id on its own instance" }, rows)
    );
  }
  function renderCaseIndex(ordered) {
    return h(
      "ol",
      { class: "case-index" },
      ordered.map(
        (e, i) => h(
          "li",
          null,
          h("a", { href: `#case-${e.contract}` }, h("span", { class: "ci-no" }, `${i + 1}`), " ", e.run?.title ?? "The reference instance"),
          h("span", { class: "ci-meta" }, `${e.role === "reference" ? "Reference instance" : `Demonstration, ${e.run?.date ?? ""}`}; ${e.view.warrants.length ? `${e.view.warrants.length} warrant${e.view.warrants.length === 1 ? "" : "s"}` : "no warrant"}`)
        )
      )
    );
  }
  function field(label, ...value) {
    return [h("dt", null, label), h("dd", null, ...value)];
  }
  function modeText(v) {
    if (v.mode === "Bound")
      return [
        "Bound: the registry of the OpenZeppelin #983 fix binds auditor id ",
        String(v.auditorId ?? "?"),
        " to this contract, which sets the key only with a proof of possession. ",
        v.boundToThis === true ? h("span", { class: "yes" }, "Read on chain: the registry binds the id to this contract.") : v.boundToThis === false ? h("span", { class: "no" }, "Read on chain: the registry binds the id to another address.") : null
      ];
    if (v.mode === "V080") return ["V080: the contract is a manager of OpenZeppelin's unmodified v0.8.0 auditor registry and writes the key itself (auditor id ", String(v.auditorId ?? "?"), ")."];
    return h("span", { class: "muted" }, "not read");
  }
  function buildCaveat(caveat) {
    const current = /superseded \(by ([\w.-]+)\)/.exec(caveat)?.[1];
    return h("details", { class: "caveat" }, h("summary", null, h("span", { class: "o-warn" }, current ? `Older build, superseded by ${current}` : "Not a current build")), h("p", null, caveat));
  }
  function checkRow(l, shown, after) {
    const word = { ok: "ok", warn: "warning", fail: "failed", wait: "waiting", unchecked: "not checked", info: "note" }[shown];
    return h("li", { class: `check check-${shown}` }, h("span", { class: "verdict" }, word), " ", l.text, " ", l.tx && /^[0-9a-f]{64}$/.test(l.tx) ? tx(l.tx, void 0, l.text) : null, after ? [" ", after] : null);
  }
  function recheckBlock(e, r) {
    const fails = r.lines.filter((l) => l.verdict === "fail");
    const waiting = fails.length > 0 && fails.every((l) => /^no group key yet/.test(l.text));
    const byDesign = r.lines.filter(notAsked).length;
    const unread = r.unchecked - byDesign;
    const counts = `${r.ok} ok, ${r.warn} warning(s) (misbehaviour or lateness the contract recorded${refusedNote(r.lines)}, a superseded build, or someone who can replace the registry's key)${waiting ? "" : `, ${r.fail} failed`}${unread ? `, ${unread} not checked (data the page could not read: each line says why)` : ""}, in ${r.ms} ms.${byDesign ? ` ${byDesign} ${byDesign === 1 ? "check" : "checks"} this page does not make: parts refused after this record; npm run verify asks Horizon for them.` : ""}`;
    const head = waiting ? [stamp("Waiting for the key ceremony", "warn"), ` The ceremony is still collecting its rounds, so there is no group key to check yet. In your browser, the other checks of npm run verify: ${counts}`] : r.fail ? [stamp("Check failed", "bad"), ` Failed: ${fails.map((l) => l.text).join("; ")}. In your browser, the checks of npm run verify: ${counts}`] : [stamp(unread ? "Not fully checked" : "Rechecked here", unread ? "warn" : "ok"), ` In your browser, the checks of npm run verify: ${counts}`];
    return h(
      "details",
      { class: "recheck" },
      h("summary", null, head, e.recheckTransfersFromArchive ? " Some transfers' points come from the archive: the RPC no longer has those transfers." : ""),
      h(
        "ul",
        { class: "check-lines" },
        r.lines.map((l) => checkRow(l, waiting && l.verdict === "fail" ? "wait" : l.verdict, null))
      )
    );
  }
  function provenance(e) {
    const v = e.view;
    const lines = [];
    if (e.live && e.archived && e.comparison) {
      const c = e.comparison;
      if (c.agreement === "differs") {
        lines.push(h("p", { class: "agree agree-bad" }, stamp("Differs", "bad"), ` The live chain contradicts the archive on ${c.differences.length} point(s):`), h("ul", { class: "diffs" }, c.differences.map((d2) => h("li", null, d2))));
      } else {
        const facts2 = c.factsCompared ? `${c.factsMatched} of ${c.factsCompared} permanent facts` : "no state (the instance entry cannot be read now)";
        lines.push(
          h(
            "p",
            { class: "agree agree-ok" },
            stamp("Archive = chain", "ok"),
            ` ${facts2}${c.events.matched || !c.events.archiveOnly ? ` and ${c.events.matched} event(s)` : ""} read the same live as in the archive`,
            c.events.archiveOnly ? `; ${c.events.archiveOnly} event(s) are older than the RPC's 7 days and come from the repository's archive` : "",
            c.events.newSinceArchive ? `; ${c.events.newSinceArchive} event(s) are newer than the archive` : "",
            ".",
            c.events.archiveOnly && e.role === "reference" ? [" From a clone, ", h("span", { class: "mono" }, HISTORY_COMMAND), " looks for the recorded transactions in the network's history archives."] : ""
          )
        );
      }
      if (c.changed.length) lines.push(h("p", { class: "muted" }, "Changed since the archive: ", c.changed.join("; "), "."));
    } else if (e.live && !e.archived) {
      lines.push(h("p", null, "Read live only: the archive does not hold this instance yet."));
    } else if (e.archived) {
      lines.push(h("p", null, `From the archive (state read at ledger ${e.archived.readAt.ledger}, ${e.archived.readAt.iso.replace("T", " ").replace(/\.\d+Z$|Z$/, " UTC")}).`, e.liveError ? ` Live read failed: ${e.liveError}.` : ""));
    }
    if (v.stateFrom) lines.push(h("p", { class: "muted" }, `The instance's entries are no longer live on the ledger; its state is the one read on ${v.stateFrom.slice(0, 10)}. The trail of events and the links stay.`));
    let check;
    if (e.recheckRunning) check = h("p", { "aria-live": "polite" }, "Rechecking the proofs in your browser...");
    else if (e.recheck) check = recheckBlock(e, e.recheck);
    else if (v.format === "older")
      check = h("p", { class: "muted" }, "The checks of npm run verify read the current contract format, and this build predates it: the page shows its trail and the fields it can read. The run is in docs/EVIDENCE.md.");
    else check = null;
    return h("div", { class: "provenance" }, lines, check);
  }
  function guardianCopies(v, labels, refused) {
    return h(
      "ol",
      { class: "seats", "aria-label": "Guardians" },
      v.guardians.map(
        (g) => h(
          "li",
          { class: `seat${g.suspended ? " is-suspended" : ""}` },
          h("span", { class: "seat-no", "aria-hidden": "true" }, String(g.index)),
          h(
            "div",
            { class: "seat-body" },
            h("span", { class: "seat-name" }, `Guardian ${g.index}`, labels[g.address] || g.label ? h("span", { class: "seat-label" }, ` ${labels[g.address] ?? g.label}`) : null),
            account(g.address),
            g.suspended ? stamp(`Suspended in warrant ${g.suspendedIn ?? "?"}`, "bad") : null,
            g.popBlamed ? stamp("Blamed in the proof of possession", "warn") : null,
            !g.suspended && !g.popBlamed ? h("span", { class: "seat-state" }, refused.has(g.address) ? "not suspended: a refused part is not a violation" : "in good standing") : null
          )
        )
      )
    );
  }
  function legalBasis(w) {
    const commitment = hash(w.legalBasisHash, w.legalState === "legacy" ? "SHA-256 of the legal basis (an older run)" : "Salted commitment to the legal basis");
    const quote = w.legalText !== null ? h("span", { class: "legal-text" }, ` "${w.legalText}"`) : null;
    switch (w.legalState) {
      case "sealed":
        return [commitment, h("span", { class: "muted" }, " (sealed: the text is encrypted to each guardian until the notice date; only this salted commitment is public)")];
      case "published":
        return [commitment, quote, h("span", { class: "muted" }, " (published at the notice date; with its salt it opens the commitment made at opening)")];
      case "mismatch":
        return [commitment, quote, h("span", { class: "o-bad" }, " (this published text does NOT open the commitment on chain)")];
      case "early":
        return [commitment, quote, h("span", { class: "o-warn" }, " (public before the notice date: it tips off the target)")];
      case "legacy":
        return [commitment, quote, h("span", { class: "muted" }, " (an older run kept the text in the clear; it matches the SHA-256 on chain)")];
      case "unpublished":
        return [commitment, h("span", { class: "o-warn" }, " (the warrant was approved and the notice date passed, but the authority has not published the text)")];
      case "unapproved":
        return [commitment, h("span", { class: "muted" }, " (the warrant was not approved: its text stays sealed; only this salted commitment is public)")];
      default:
        return [commitment, h("span", { class: "muted" }, " (only its hash is on chain; the text stays off chain)")];
    }
  }
  function warrantSection(e, w) {
    const notice = [when(w.noticeAt)];
    if (w.originalNoticeAt !== null && w.noticeAt !== null && w.originalNoticeAt !== w.noticeAt) notice.push(h("span", { class: "muted" }, ` (first set to ${utc2(w.originalNoticeAt)})`));
    const outcome = [];
    if (w.state === "Rejected") outcome.push(h("li", null, "Two guardians refused it: nothing was delivered, nothing can be opened."));
    if (w.openable) outcome.push(h("li", null, `Two guardians delivered their encrypted parts${w.checked ? ", and the contract verified each part as it was posted" : ""}: enough for the authority to open the named transfer${(w.scopeItems ?? 1) > 1 ? "s" : ""}. The opening itself happens off chain; the chain records the deliveries.`));
    else if (w.state !== "Rejected") outcome.push(h("li", null, w.guardians.filter((g) => g.delivered || g.partial).length >= 2 ? "Fewer than two complete deliveries, but the parts already given may be enough to open a transfer." : "Fewer than two deliveries: the transfer cannot be opened."));
    for (const x of w.extensions) outcome.push(h("li", null, `Notice date moved from ${utc2(x.from)} to ${utc2(x.to)} under a new order, approved by guardians ${x.approvers.join(" and ")}. `, tx(x.txHash, void 0, "notice date moved")));
    if (w.late) outcome.push(h("li", { class: "o-warn" }, `Late${w.late.flaggedAt !== null ? `, recorded on ${utc2(w.late.flaggedAt)}` : ""}: the scope was not revealed by the notice date plus its grace. `, tx(w.late.txHash, void 0, "late recorded")));
    if (w.revealedAt !== null) outcome.push(h("li", null, `Scope revealed on ${utc2(w.revealedAt)}${w.scopeItems !== null ? `: ${w.scopeItems} transfer(s)` : ""}, checked by the contract against the hash committed at opening.`));
    for (const f of w.authorityFaults) outcome.push(h("li", { class: "o-bad" }, `${f.text}. `, tx(f.txHash, void 0, "the authority's false point recorded")));
    for (const v of w.violations)
      outcome.push(h("li", { class: "o-bad" }, `Guardian ${v.guardian} caught (${v.kind}), item ${v.slot}: ${v.explanation}. The guardian was suspended. `, tx(v.txHash, void 0, `guardian ${v.guardian} caught, ${v.kind}`)));
    for (const c of w.checks) outcome.push(h("li", { class: c.valid ? "" : "o-bad" }, `Anyone may ask the contract to check a published delivery proof: guardian ${c.guardian}'s item ${c.slot} was ${c.valid ? "valid" : "invalid (BadProof)"}. `, tx(c.txHash, void 0, `proof of guardian ${c.guardian} checked`)));
    return h(
      "section",
      { class: `warrant tone-${w.tone}`, id: `w-${e.contract}-${w.id}`, "aria-labelledby": `wh-${e.contract}-${w.id}` },
      h("header", { class: "warrant-head" }, h("h4", { id: `wh-${e.contract}-${w.id}` }, `Warrant ${w.id}`), h("div", { class: "stamps" }, stamps(w))),
      h(
        "dl",
        { class: "fields" },
        field("Requested by", w.authority ? account(w.authority, requester(w.authorityLabel, e.role)) : h("span", { class: "muted" }, "not read")),
        field("Legal basis", ...legalBasis(w)),
        field(
          "Scope",
          hash(w.scopeHash, "Scope hash committed at opening"),
          h("span", { class: "muted" }, w.revealedAt !== null ? ` (hash committed at opening; the scope was revealed on ${utc2(w.revealedAt)})` : " (hash committed at opening; the transfers stay sealed until the notice date)")
        ),
        w.checked ? field("Delivery check", "When a guardian posts a part, the contract verifies it against a point the authority published at opening, and refuses a wrong one. A refused part stays readable in the guardian's failed transaction. Until the notice date the chain shows neither which transfer it opens nor how many there are.") : null,
        field("Opened", when(w.openedAt)),
        field("Votes and deliveries close", when(w.expiresAt)),
        field("Notice date", ...notice),
        w.lateAfter !== null ? field("Late after", when(w.lateAfter)) : null
      ),
      h(
        "table",
        { class: "votes" },
        h("caption", { class: "visually-hidden" }, `What each guardian did on warrant ${w.id}`),
        h("thead", null, h("tr", null, h("th", { scope: "col" }, "Guardian"), h("th", { scope: "col" }, "Vote"), h("th", { scope: "col" }, "Delivered"), h("th", { scope: "col" }, "Published"), h("th", { scope: "col" }, "Violation"))),
        h(
          "tbody",
          null,
          w.guardians.map(
            (g) => h(
              "tr",
              null,
              h("th", { scope: "row" }, `Guardian ${g.index}`),
              h("td", null, g.vote ? VOTE_TEXT[g.vote] : "no vote"),
              h("td", null, g.delivered ? "yes" : g.partial ? "some parts" : "no"),
              h("td", null, g.published ? "yes" : "no"),
              h("td", { class: g.violations.length ? "no" : "", title: g.violations.length ? g.violations.map((k) => VIOLATION_TEXT[k] ?? k).join(". ") : null }, g.violations.length ? g.violations.join(", ") : "none")
            )
          )
        )
      ),
      h("ul", { class: "votes-lines", "aria-hidden": "true" }, w.guardians.map((g) => h("li", { class: g.violations.length ? "o-bad" : null }, guardianWords(g)))),
      h("ul", { class: "outcome-list" }, outcome),
      h("details", { class: "custody-box", open: w.violations.length + w.authorityFaults.length > 0 }, h("summary", null, `Chain of custody: ${w.steps.length} step(s), each with its transaction`), custody(w.steps, marked2(e)))
    );
  }
  function registryClosed(e) {
    const l = e.report?.live ? e.report.groups.flatMap((g) => g.items).find(keyClosed) : void 0;
    return l ? h("p", { class: "registry-closed" }, stamp("Registry, read live", "ok"), ` ${l.text[0].toUpperCase()}${l.text.slice(1)}.`) : null;
  }
  var peopleBanner = (guardians2, archive) => sameAccounts(guardians2, archive?.reference.record?.snapshot?.guardians ?? []) ? "Its guardians are the same three accounts as on the reference instance. The notes they posted on GitHub name that contract, not this one." : "Its guardians are the accounts named in reference/three-people.json. They are not the three of the reference instance.";
  var refusalsOpen = /* @__PURE__ */ new Set();
  function refusals(e, refused, lead) {
    const { contract } = e;
    const s2 = e.archived?.snapshot;
    const parts = s2?.refused?.read?.parts.filter((p) => refused.some((r) => r.hash === p.tx)) ?? [];
    const held = parts.filter((p) => refused.some((r) => r.hash === p.tx && r.error === "AlreadyDelivered")).length;
    const wrong = (r) => r.error === "BadProof";
    const told = refused.find((r) => r.hash === lead.hash);
    const others = refused.filter((r) => r !== told);
    const listed = [...others.filter(wrong), ...others.filter((r) => !wrong(r))];
    const row2 = (term, ...what) => h("div", null, h("dt", null, term), h("dd", null, ...what));
    return h(
      "section",
      { class: "refusals", id: `refused-${contract}`, "aria-labelledby": `rh-${contract}` },
      h("h4", { id: `rh-${contract}` }, "A guardian sends a wrong part, and the contract refuses it"),
      h(
        "dl",
        { class: "refusal" },
        row2("Sent", lead.sent),
        row2("Answer", h("strong", { class: "mono" }, told.error), `: ${lead.answer}`),
        row2("On the testnet", "a failed transaction, ", tx(told.hash, void 0, `refused with ${told.error}`))
      ),
      h("p", { class: "refusal-after" }, "The contract recorded nothing and suspended nobody. A minute later it accepted the same guardian's right part for that slot, ", tx(lead.later, void 0, "the right part, accepted"), "."),
      // In a div: a link to this section opens the closed parts right under its target (main.ts, reveal), and this one stays closed.
      h(
        "div",
        null,
        h(
          "details",
          { class: "refusals-rest", open: refusalsOpen.has(contract), ontoggle: (ev) => void (ev.currentTarget.open ? refusalsOpen.add(contract) : refusalsOpen.delete(contract)) },
          h("summary", null, `The other ${others.length} calls the contract refused in this run, ${others.filter(wrong).length} of them a wrong part`),
          h("p", null, "Sent on purpose in this run, each a failed transaction on the testnet. The contract keeps nothing of a refused call and suspends nobody for it. The bytes stay public in the guardian's failed transaction, and the authority can decrypt them. One guardian's part alone opens nothing; the parts of two guardians for the same transfer open it, refused or not."),
          h("p", null, parts.length ? `${parts.length} of the ${refused.length} refused calls carried a part, and the checks in this case file list those again, from the archive: ${parts.length - held} as warnings and ${held} as a note, because the contract already held that part. ` : null, "It is what this run sent, not everything a guardian could leak. The same kinds of call, sent again to another instance, are among the ", h("a", { href: "#attacks" }, "attacks listed above"), "."),
          h("ul", { class: "recorded" }, listed.map((r) => h("li", null, r.what, " ", h("span", { class: "mono" }, r.error), " ", tx(r.hash, void 0, `refused with ${r.error}`))))
        )
      )
    );
  }
  function renderCase(e, archive, no = null) {
    const v = e.view;
    const run = e.run;
    const guardianLabels = referenceLabels(e, archive);
    const liveUntil = v.liveUntilLedger !== null ? `ledger ${v.liveUntilLedger} (around ${new Date((v.readAt.ledgerTime + (v.liveUntilLedger - v.readAt.ledger) * 5) * 1e3).toISOString().slice(0, 10)}), extended by every write` : "not live now";
    const ws = v.warrants.length;
    return h(
      "article",
      { class: `case case-${e.role}`, id: `case-${e.contract}`, "aria-labelledby": `ch-${e.contract}` },
      h("p", { class: "case-tab" }, no !== null ? h("span", { class: "case-no" }, `Case file ${no}`) : null, e.role === "reference" ? "Reference instance" : `Demonstration, ${run?.date ?? ""}`),
      h(
        "header",
        { class: "case-head" },
        e.role === "reference" ? keySeal(e, guardianLabels, true) : null,
        h("h3", { id: `ch-${e.contract}` }, run?.title ?? "The reference instance"),
        e.role === "demo" ? h("p", { class: "demo-banner" }, h("strong", null, "Demonstration. "), run?.people ? peopleBanner(v.guardians, archive) : `${run?.guardians ?? "Three guardian accounts on one computer"}. It shows the protocol at work, not three independent operators.`) : h("p", { class: "ref-banner" }, h("strong", null, "Reference instance. "), "Named in reference/testnet.json; meant for guardians who are different people, each on their own computer."),
        run ? h("p", { class: "case-summary" }, run.summary) : null
      ),
      run?.refused && run.refusedCase ? refusals(e, run.refused, run.refusedCase) : null,
      guardianCopies(v, guardianLabels, new Set(e.archived?.snapshot?.refused?.read?.parts.map((p) => p.account))),
      provenance(e),
      registryClosed(e),
      h(
        "details",
        { class: "case-more" },
        h("summary", null, `The full case file: contract, rules, ${ws ? `${ws} warrant${ws === 1 ? "" : "s"}` : "the key ceremony"} and every step on chain`),
        h(
          "dl",
          { class: "fields" },
          field("Contract", contractLink(v.contract)),
          field(
            "Code",
            v.build.name ? [`pinned build ${v.build.name}`, h("span", { class: "muted" }, ` (built from commit ${v.build.commit?.slice(0, 7)}; wasm `), hash(v.build.sha256, "SHA-256 of the wasm the instance runs"), h("span", { class: "muted" }, ")"), v.build.caveat ? buildCaveat(v.build.caveat) : null] : v.build.sha256 ? ["wasm ", hash(v.build.sha256, "SHA-256"), h("span", { class: "no" }, " (not a build pinned in deployments/warrant-wasm.json)")] : h("span", { class: "muted" }, "not read")
          ),
          field("Threshold", "2 of 3 guardians, fixed in the contract"),
          field("Registry", modeText(v)),
          field(
            "Auditor key",
            v.registryHoldsGroupKey === true ? h("span", { class: "yes" }, `The registry's key for auditor id ${v.auditorId} is the guardians' group key${v.keyEpoch !== null ? ` (key ceremony epoch ${v.keyEpoch}${v.confirmedBy.length ? `, confirmed by guardians ${v.confirmedBy.join(", ")}` : ""})` : ""}. `) : v.registryHoldsGroupKey === false ? h("span", { class: "no" }, "The registry's key is not the guardians' group key. ") : h("span", { class: "muted" }, "not read. "),
            tx(v.keySetTx, "key written", "the group key written to the registry")
          ),
          v.generations.length ? field(
            "Guardians",
            v.generations.map((g) => [
              h("span", { class: "yes" }, `guardians replaced, same key: generation ${g.generation}`),
              ` (redistribution ${g.reshare ?? "?"}, dealt by guardians ${g.dealers.join(" and ")}${g.left.length ? `; left: ${g.left.map((a) => `${a.slice(0, 6)}...${a.slice(-4)}`).join(", ")}; joined: ${g.joined.map((a) => `${a.slice(0, 6)}...${a.slice(-4)}`).join(", ")}` : "; the same guardians, shares refreshed"}). The group key and the registry's key did not change; earlier transfers stay openable by the new guardians. `,
              tx(g.txHash, "completed", `redistribution ${g.reshare ?? "?"} completed`)
            ])
          ) : null,
          field(
            "Public trail",
            v.publicTrail === true ? `On (profile ${v.profileName ?? "?"}): at the notice date the scope and the deliveries become public, and violations are recorded on chain${v.grace !== null ? `; late after ${v.grace} s of grace` : ""}.` : v.publicTrail === false ? `Off (profile ${v.profileName ?? "?"}): nothing is revealed on chain; deviations are seen only by the guardians and the authority.` : h("span", { class: "muted" }, "not read")
          ),
          field("Record", `instance entry live until ${liveUntil}.`)
        ),
        ws ? h("div", { class: "warrants" }, v.warrants.map((w) => warrantSection(e, w))) : h("p", { class: "no-warrants" }, "No warrant on this instance: it shows the key ceremony and the proof of possession."),
        h("details", { class: "custody-box" }, h("summary", null, `Key ceremony, proof of possession and authorities: ${v.ceremony.length} step(s)`), custody(v.ceremony, marked2(e))),
        run && run.recordedTxs.length ? h("details", { class: "custody-box" }, h("summary", null, `Transactions the run recorded outside the contract's events: ${run.recordedTxs.length}`), h("ul", { class: "recorded" }, run.recordedTxs.map((t) => h("li", null, t.what, " ", tx(t.hash, void 0, t.what))))) : null,
        v.gaps.length ? h("p", { class: "muted gaps" }, "Not available: ", v.gaps.join("; "), ".") : null,
        run ? h("p", { class: "evidence" }, "Recorded in ", run.evidence.map((x, i) => [i ? " and " : "", h("a", { href: x.href, rel: "noopener", target: "_blank" }, x.label)]), ".") : null
      )
    );
  }
  var footerLinks = { repo: REPO_URL, evidence: docLink("docs/EVIDENCE.md"), verify: docLink("docs/REFERENCE.md", "claims-and-how-to-check-each-one") };

  // site/src/live-check-view.ts
  var utcOf = (iso) => iso.replace("T", " ").replace(/(\.\d+)?Z$/, " UTC");
  var counted = (x) => x.verdict !== "info" && x.verdict !== "unchecked";
  function chip(x, live) {
    if (!counted(x)) return null;
    const file = x.repositoryText ? " and the repository's text" : "";
    return x.from === "live" ? h("span", { class: "src src-live", title: "Your browser read the chain's side of this check from the testnet, in this run" }, `read live${file}`) : h("span", { class: "src src-archive", title: live ? "The RPC no longer has the transfer this check needs: it came from the archive kept in the repository" : "Read from the archive kept in the repository" }, `archive${file}`);
  }
  function list3(r, about) {
    return h(
      "details",
      { class: "check-all" },
      h("summary", null, "See every check, one by one"),
      about.map((a) => h("p", { class: "check-when" }, a)),
      r.groups.map((g) => [h("h3", null, g.title), h("ul", { class: "check-lines" }, g.items.map((x) => checkRow(x, x.verdict, chip(x, r.live))))]),
      h(
        "p",
        { class: "check-foot" },
        "These are the functions ",
        h("span", { class: "mono" }, "npm run verify -- --reference"),
        " runs. From the repository, not from the chain, come the guardians' names, the pinned builds and the published text of each court order. A browser cannot read the network's history archives; the same command with ",
        h("span", { class: "mono" }, "--history"),
        " does."
      )
    );
  }
  function named(r, only = () => true, short2 = false) {
    const c = countOf(r);
    const all = [...c.live.failed, ...c.archive.failed, ...c.skipped, ...c.live.warned, ...c.archive.warned].filter(only);
    return all.length ? h("ul", { class: "check-lines check-named" }, all.map((x) => checkRow(short2 ? shortLine(x) : x, x.verdict, null))) : null;
  }
  var closedLine = () => h(
    "p",
    { class: "check-key" },
    h("strong", null, "No account can replace the guardians' key"),
    ", only the quorum's contract. The author's account ",
    h("a", { href: explorerTx2(RENOUNCED.hash), rel: "noopener", target: "_blank" }, "gave up its last role over it"),
    ` on ${RENOUNCED.day}.`
  );
  var plain = (why) => why.replace(/^[a-z][A-Za-z]+: /, "").replace(/^[a-z]/, (c) => c.toUpperCase()).replace(/\.$/, "");
  function mountCheck(body, o) {
    let running = null;
    const button = h("button", { type: "button", class: "btn", onclick: () => (void start(), o.pressed?.()) }, "Check it now");
    const status = h("div", { class: "check-status", role: "status", "aria-live": "polite" }, h("p", null, "Your browser reads the key and every warrant of the reference instance from the Stellar testnet, and checks them here: no install, no account."));
    const progress = h("p", { class: "check-progress", "aria-hidden": "true" });
    const rest = h("div", { class: "check-rest" });
    const start = () => running ??= once().finally(() => running = null);
    const once = async () => {
      button.setAttribute("aria-disabled", "true");
      replace(button, "Checking...");
      replace(status, h("p", null, "Reading the testnet from your browser."));
      replace(progress);
      replace(rest);
      try {
        let r = null;
        let why = "";
        try {
          r = await o.run((n2) => replace(progress, `${n2} answers from the testnet so far`));
        } catch (err) {
          why = err instanceof Error ? err.message : String(err);
        }
        replace(progress);
        if (r) show(r);
        else offline(why, o.recorded());
      } finally {
        button.setAttribute("aria-disabled", "false");
        replace(button, "Check again");
      }
    };
    const show = (r) => {
      const v = verdictOf(r);
      const c = countOf(r);
      const where = `ledger ${r.ledger}, ${utcOf(r.at)}`;
      const sources = c.archive.made === 0 && c.skipped.length === 0 ? `All ${c.live.made} read live from the testnet at ${where}, in ${(r.ms / 1e3).toFixed(1)} s.` : `Read at ${where}, in ${(r.ms / 1e3).toFixed(1)} s.`;
      replace(status, h("p", { class: `check-head tag-${v.tone}` }, v.head), v.more.map((m) => h("p", { class: "check-why" }, m)), r.groups.some((g) => g.items.some(keyClosed)) ? closedLine() : null);
      replace(rest, named(r, (x) => !keyAtRisk(x)), list3(r, [sources, ...v.notes]));
    };
    const offline = (why, r) => {
      replace(
        status,
        h("p", { class: "check-head tag-warn" }, "The testnet could not be read just now."),
        h("p", null, `${plain(why)}. Nothing was checked against the network.${o.pressed ? " Press Check again to try once more." : ""}`),
        r ? h("p", null, `${verdictOf(r).head} That state was recorded on ${r.at.slice(0, 10)} at ledger ${r.ledger} and is kept in the repository. ${verdictOf(r).more.join(" ")}`) : h("p", null, "There is no recorded result to show either: the archive did not load.")
      );
      replace(rest, r ? [named(r), list3(r, verdictOf(r).notes)] : null);
    };
    const demoText = h("div", null);
    const demoList = h("ul", { class: "demo-list" });
    const demoLabel = h("summary", null);
    const demoNotes = h("div", null);
    const demoAll = h("details", { class: "check-all" }, demoLabel, demoNotes, demoList);
    const demoBox = h("div", { class: "check-demos" });
    const demos = (results, total, done) => {
      const v = demosVerdict(results, total, done);
      const open = results.map((r) => {
        const lines = r.report && named(r.report, (x) => x.verdict === "fail");
        return lines ? [h("p", { class: "demo-more" }, `In ${r.name}:`), lines] : null;
      });
      replace(demoText, h("p", { class: `demo-head tag-${v.tone}` }, v.head), v.more.map((m) => h("p", { class: "demo-more" }, m)), open);
      replace(demoLabel, "See each demonstration's result");
      replace(demoNotes, v.notes.map((m) => h("p", { class: "demo-more" }, m)));
      replace(
        demoList,
        results.map((r) => h("li", { class: "demo-result" }, h("a", { href: `#case-${r.contract}` }, r.name), `: ${demoLine(r)}.`, r.report ? named(r.report, void 0, true) : null))
      );
      replace(demoBox, demoText, results.length ? demoAll : null);
    };
    replace(body, h("p", { class: "check-ask" }, button), status, progress, rest, demoBox);
    return { start, settled: () => running ?? Promise.resolve(), demos };
  }

  // site/src/hold.ts
  var INPUTS = ["wheel", "touchstart", "keydown", "pointerdown"];
  var SAME = 2;
  function hold(v) {
    let target = null;
    let top = 0;
    let at2 = 0;
    let held = true;
    const show = () => {
      target = v.show();
      if (!target) return;
      top = target.getBoundingClientRect().top;
      at2 = top + v.scrollY();
    };
    const scrolled = () => {
      if (!target) return;
      const now = target.getBoundingClientRect().top;
      if (Math.abs(now - top) <= SAME) return;
      if (Math.abs(now + v.scrollY() - at2) > SAME) show();
      else stop();
    };
    const stop = () => {
      held = false;
      unwatch();
      v.events.removeEventListener("scroll", scrolled);
      for (const i of INPUTS) v.events.removeEventListener(i, stop, true);
    };
    show();
    const unwatch = v.onResize(show);
    v.events.addEventListener("scroll", scrolled);
    for (const i of INPUTS) v.events.addEventListener(i, stop, { capture: true, passive: true });
    return {
      end: () => {
        if (held) show();
        stop();
      },
      stop
    };
  }

  // site/src/holder-view.ts
  var count = (n2, one, many) => `${n2} ${n2 === 1 ? one : many}`;
  var nameOf2 = (e) => e.run?.name ?? "Reference";
  var warrantLink = (e, id) => h("a", { href: `#w-${e.contract}-${id}` }, `${nameOf2(e)}, warrant ${id}`);
  function lookup(src, account2) {
    const out = { named: [], readInFull: 0, unknown: { sealed: { "before-notice": 0, "after-notice": 0, refused: 0, expired: 0 }, unread: 0, older: 0 }, oldest: null };
    for (const e of src.entries()) {
      const s2 = src.record(e)?.snapshot;
      if (!s2) {
        out.unknown.older += e.view.warrants.length;
        continue;
      }
      const a = holderLookup(s2, account2);
      const labels = referenceLabels(e, src.archive);
      const named2 = (gs) => gs.map((g) => ({ ...g, label: g.address && labels[g.address] || null }));
      for (const w of a.named) out.named.push({ e, w: { ...w, approvals: named2(w.approvals), rejections: named2(w.rejections), delivered: named2(w.delivered), published: named2(w.published) } });
      out.readInFull += a.notNamed.length;
      for (const x of a.sealed) out.unknown.sealed[x.why] += 1;
      out.unknown.unread += a.unread.length;
      if (a.warrants > 0) out.oldest = Math.min(out.oldest ?? Infinity, Date.parse(a.takenAt) / 1e3);
    }
    out.named.sort((a, b) => b.w.openedAt - a.w.openedAt);
    return out;
  }
  var sealedCount = (u) => Object.values(u.sealed).reduce((n2, x) => n2 + x, 0);
  var unknownCount = (u) => sealedCount(u) + u.unread + u.older;
  function unknownLine(u) {
    const s2 = u.sealed;
    const why = [s2["before-notice"] ? `${s2["before-notice"]} before the notice date` : "", s2["after-notice"] ? `${s2["after-notice"]} past it` : "", s2.refused ? `${s2.refused} refused` : "", s2.expired ? `${s2.expired} expired` : ""].filter(Boolean).join(", ");
    const parts = [
      sealedCount(u) ? `${count(sealedCount(u), "has a scope", "have scopes")} not revealed (${why})` : "",
      u.unread ? `${count(u.unread, "is", "are")} revealed, but the page does not hold every transfer named` : "",
      u.older ? `${count(u.older, "is", "are")} on older builds, kept here without the transfers` : ""
    ].filter(Boolean);
    return `Not a no: of the ${count(unknownCount(u), "warrant", "warrants")} this lookup cannot tell about, ${parts.join("; ")}.`;
  }
  function headline(a) {
    const unknown = unknownCount(a.unknown);
    const cannot = unknown ? ` For ${count(unknown, "other warrant", "other warrants")} this lookup cannot tell.` : "";
    if (a.named.length) return `${count(a.named.length, "warrant names", "warrants name")} a transfer of this account.${cannot}`;
    if (a.readInFull === 0) return `This page has no revealed scope it could read, so it has no answer for this account.${cannot}`;
    return `No warrant whose scope this page could read names a transfer of this account (${count(a.readInFull, "scope", "scopes")} read in full).${cannot}`;
  }
  var row = (name, ...value) => [h("dt", null, name), h("dd", null, value)];
  function warrantCard(e, w) {
    return h(
      "li",
      { class: "holder-warrant" },
      h("h3", null, warrantLink(e, w.id), e.role === "demo" ? h("span", { class: "demo-chip" }, "demo") : null),
      h(
        "dl",
        { class: "fields" },
        row("State", STAMP_TEXT[w.state] ?? w.state),
        w.transfers.map((t) => {
          const text = transferSentence(t);
          return row("Transfer", `${text[0].toUpperCase()}${text.slice(1)}. `, tx(t.txHash, void 0, "the transfer the warrant names"), t.rEMatches ? null : h("span", { class: "no" }, ` Caution: ${R_E_CAUTION}.`));
        }),
        row("Requested by", account(w.authority, requester(w.authorityLabel, e.role))),
        row("Opened", when(w.openedAt)),
        row("Notice date", when(w.noticeAt), w.originalNoticeAt !== w.noticeAt ? ` (first set to ${utc2(w.originalNoticeAt)})` : null),
        row("Scope revealed", when(w.revealedAt), ` (${count(w.scopeItems, "transfer", "transfers")} in the scope${w.unreadItems ? `, ${w.unreadItems} of them not read` : ""})`),
        row("Approved", guardiansText(w.approvals)),
        w.rejections.length ? row("Refused", guardiansText(w.rejections)) : null,
        row("Delivered", deliveredText(w)),
        row("Late", h("span", { class: w.late ? "o-warn" : null }, lateText(w))),
        row("Violations", w.violations.length + w.authorityFaults.length === 0 ? "none recorded" : [
          ...w.authorityFaults.map((f) => h("span", { class: "o-bad holder-violation" }, authorityFaultText(f).replace(/^b/, "B"))),
          ...w.violations.map((v) => h("span", { class: "o-bad holder-violation" }, `Guardian ${v.guardian} ${violationWords(v.kind)} (${v.kind}), recorded on ${utc2(v.recordedAt)}`))
        ]),
        w.refusedParts?.length ? row("Not kept", w.refusedParts.map((r) => h("span", { class: "o-warn holder-violation" }, `${refusedPartText(r).replace(/^[ag]/, (c) => c.toUpperCase())} `, tx(r.tx, void 0, "the failed transaction with the refused part")))) : null,
        w.refusedNone !== null ? row("Not kept", `${w.refusedNone[0].toUpperCase()}${w.refusedNone.slice(1)}.`) : null,
        w.refusedGaps.length ? row("Not checked", w.refusedGaps.map((g) => h("span", { class: "holder-violation" }, `${g.text[0].toUpperCase()}${g.text.slice(1)}. `, g.tx ? tx(g.tx, void 0, "the transaction not laid to the guardian") : null))) : null
      )
    );
  }
  function details(a) {
    return [
      a.named.length ? h("ol", { class: "holder-list", "aria-label": "Warrants that name a transfer of this account, the newest first" }, a.named.map(({ e, w }) => warrantCard(e, w))) : null,
      unknownCount(a.unknown) ? h("p", { class: "holder-unknown" }, unknownLine(a.unknown)) : null,
      a.oldest !== null ? h("p", { class: "holder-asof" }, `The oldest reading used is of ${utc2(a.oldest)}. A warrant opened, or a scope revealed, after an instance was read is not in this answer.`) : null
    ];
  }
  function exampleAccount(src) {
    for (const e of src.entries()) {
      const s2 = src.record(e)?.snapshot;
      const items = new Set(s2?.warrants.flatMap((w) => w.scope?.items.map((i) => eventKey(i.event)) ?? []));
      const t = s2?.transfers.find((x) => items.has(eventKey(x.event)));
      if (t) return t.transfer.from;
    }
    return null;
  }
  function mountHolder(body, src) {
    let asked = null;
    let shown = "";
    const input = h("input", { id: "holder-account", name: "account", type: "text", class: "mono", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", "aria-describedby": "holder-hint" });
    const status = h("p", { id: "holder-status", class: "holder-status", role: "status", "aria-live": "polite" });
    const answer = h("div", { id: "holder-answer" });
    const show = () => {
      if (asked === null) return;
      const a = lookup(src, asked);
      const key = JSON.stringify([asked, a.named.map(({ e, w }) => [e.contract, w]), a.unknown, a.readInFull, a.oldest]);
      if (key === shown) return;
      shown = key;
      const text = headline(a);
      if (status.textContent !== text) replace(status, text);
      replace(answer, details(a));
    };
    const ask = () => {
      const typed = input.value.trim().toUpperCase();
      const valid = isAccountId(typed) || isContractId(typed);
      input.setAttribute("aria-invalid", String(!valid));
      if (valid) {
        asked = typed;
        show();
        return;
      }
      asked = null;
      shown = "";
      replace(status, "This is not a Stellar account: it has 56 characters, starts with G (or C, for a contract), and its last characters check the others.");
      replace(answer);
    };
    const example = exampleAccount(src);
    replace(
      body,
      h(
        "form",
        { class: "holder-form", novalidate: true, onsubmit: (ev) => {
          ev.preventDefault();
          ask();
        } },
        h("label", { for: "holder-account" }, "Stellar account"),
        h(
          "div",
          { class: "holder-ask" },
          input,
          h("button", { type: "submit", class: "btn" }, "Look it up"),
          example ? h("button", { type: "button", class: "btn btn-quiet", onclick: () => {
            input.value = example;
            ask();
          } }, "Try an account from the record") : null
        ),
        h("p", { id: "holder-hint", class: "holder-hint" }, "56 characters, starting with G. What you type stays in this browser: the answer comes from the data this page already holds.")
      ),
      status,
      answer
    );
    return { refresh: show };
  }

  // packages/tools/src/inspect.ts
  var IDS = 200;
  var list4 = (xs, or = "and") => xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ${or} ${xs.at(-1)}`;
  var plural2 = (n2, one) => n2 === 1 ? one : `${one}s`;
  function recognise(t, pins) {
    const x = t.executable;
    const wasm = wasmOf(x);
    if (wasm !== null && pins.tokenWasm.includes(wasm)) return { recognised: "yes", how: `its code is byte for byte the OpenZeppelin v0.8.0 token of wasm/SHA256SUMS (sha256 ${wasm})` };
    if (wasm !== null && t.auditor !== null && t.verifier !== null) {
      return { recognised: "unknown", how: `it names an auditor registry and a proof verifier, as that token does, but its code (sha256 ${wasm}) is not one this repository knows` };
    }
    if (wasm !== null) return { recognised: "no", how: `its code (sha256 ${wasm}) is not that token's, and it names no auditor registry and proof verifier` };
    if (x.kind === "not-live") return { recognised: "no", how: "no contract was found at this address on this network: never deployed here, or archived" };
    if (x.kind === "stellar-asset") return { recognised: "no", how: `it is ${notPlainWasm(x)}` };
    return { recognised: "unknown", how: `its code is ${notPlainWasm(x)}` };
  }
  async function inspectToken(token, port, pins) {
    const ledger = await port.ledger();
    const t = await port.token(token);
    const r = { token, ledger, ...recognise(t, pins), registry: t.auditor, registryBuild: null, admin: null, roleAdmin: null, holders: [], keys: [], idsRead: 0, verdict: { kind: "unknown", text: "" } };
    const say = (kind, text) => ({ ...r, verdict: { kind, text } });
    const unsure = (why) => say("unknown", `could not tell who can replace the key that reads the transfers of this token: ${why}`);
    if (r.recognised === "no") {
      r.registry = null;
      return say("not-a-token", t.executable.kind === "not-live" ? "there is no contract at this address on this network" : "this contract is not an OpenZeppelin confidential token");
    }
    if (t.auditor === null) return unsure(r.recognised === "yes" ? "its registry could not be read" : "its code is not known here");
    const registry = t.auditor;
    const { wasm } = await port.contract(registry);
    r.registryBuild = wasm !== null && REGISTRY_BUILDS[wasm] || null;
    if (r.registryBuild === null) return unsure(`its registry ${registry} runs code that is not known here`);
    const access = await readRegistryAccess(registry, 0, port);
    r.admin = access.admin;
    r.roleAdmin = access.roleAdmin ?? null;
    const contracts = { ...access.contracts };
    const configured = Object.values(contracts).flatMap((c) => c.registry === registry && c.auditorId !== null ? [c.auditorId] : []);
    r.idsRead = IDS;
    const ids = [.../* @__PURE__ */ new Set([...Array.from({ length: IDS }, (_, i) => i), ...configured])];
    const found = (await port.keys(registry, ids)).sort((a, b) => a.id - b.id);
    const pinned = (c) => c && c.wasm !== null && c.registry !== null && c.auditorId !== null ? pins.builds.find((b) => b.sha256 === c.wasm) : void 0;
    const isInstance = (b) => b !== void 0 && (b.role ?? "instance") === "instance";
    const powers = /* @__PURE__ */ new Map();
    const add = (who, what) => powers.set(who, [...powers.get(who) ?? [], what]);
    if (access.admin !== null) add(access.admin, "admin");
    for (const m of access.managers) add(m, "manager");
    for (const g of access.granters) add(g, `holder of the role ${access.roleAdmin}, which grants manager`);
    const roleHolders = [...powers.keys()];
    for (const k of found) {
      const bound = r.registryBuild === "#983" ? k.id === 0 ? access.bound : await readBound(registry, k.id, port) : null;
      if (bound !== null) {
        add(bound, `the only address that writes auditor id ${k.id}, bound to it for good`);
        if (bound.startsWith("C")) contracts[bound] ??= await port.contract(bound);
      }
      r.keys.push({ ...k, bound, writers: [], spent: [] });
    }
    const own2 = Object.fromEntries(
      await Promise.all(Object.entries(contracts).filter(([, c]) => isInstance(pinned(c))).map(async ([id]) => [id, await ownKey(id, port)]))
    );
    const writes = (who, id) => {
      const c = contracts[who];
      return !pinned(c) || c.registry === registry && c.auditorId === id;
    };
    for (const k of r.keys) {
      const holders = k.bound !== null ? [k.bound] : roleHolders.filter((who) => writes(who, k.id));
      k.writers = holders.filter((who) => own2[who] !== "written");
      k.spent = holders.filter((who) => own2[who] === "written");
    }
    for (const [address, roles] of powers) {
      if (address.startsWith("G")) r.holders.push({ address, kind: "account", roles, ...port.account ? { signers: await port.account(address) } : {} });
      else {
        const c = contracts[address];
        const b = pinned(c);
        const name = b && (b.name ?? b.sha256);
        r.holders.push({ address, kind: "contract", roles, wasm: c?.wasm ?? null, ...b ? { auditorId: c.auditorId, ...isInstance(b) ? { build: name, ownKey: own2[address] } : { notInstance: name }, ...b.supersededBy ? { supersededBy: b.supersededBy } : {} } : {} });
      }
    }
    if (r.recognised !== "yes") return unsure("the token's own code is not known here");
    if (r.keys.length === 0) return unsure(`no auditor key was found in its registry at ${idsText(r)}`);
    return { ...r, verdict: judge(r) };
  }
  async function ownKey(contract, port) {
    try {
      const k = await port.call(contract, "group_key", []);
      return k?.in_registry === true ? "written" : k?.in_registry === false ? "confirmed" : "unread";
    } catch (err) {
      if (err instanceof ContractError && err.code === 5) return "not-made";
      if (err instanceof ContractError || err instanceof SimulationError) return "unread";
      throw err;
    }
  }
  var idsText = (r) => {
    const more = [...new Set(r.holders.flatMap((h2) => h2.auditorId !== void 0 && h2.auditorId >= r.idsRead ? [h2.auditorId] : []))].sort((a, b) => a - b);
    return `ids 0 to ${r.idsRead - 1}${more.length ? ` and ${list4(more.map(String))}` : ""}`;
  };
  function judge(r) {
    const holder = (a) => r.holders.find((h2) => h2.address === a);
    const isAccount = (a) => holder(a)?.kind === "account";
    const mute = (a) => isAccount(a) && cannotSign(holder(a)?.signers) !== null;
    const signs = (a) => isAccount(a) && !mute(a);
    const strange = (a) => !isAccount(a) && (holder(a)?.ownKey ?? "unread") === "unread";
    const openRole = (k) => r.roleAdmin !== null && k.bound === null;
    const fate = (k) => k.writers.some(signs) ? "accounts" : k.writers.some((w) => holder(w)?.ownKey === "confirmed") ? "anyone" : k.writers.some((w) => strange(w) || mute(w)) || openRole(k) ? "unknown" : k.writers.length ? "contracts" : "nobody";
    const named2 = (addresses, or = "and") => `${plural2(addresses.length, "contract")} ${list4(addresses.map((a) => `${a}${holder(a)?.supersededBy ? " (a superseded build)" : ""}`), or)}`;
    const from = (ks, pick) => [...new Set(ks.flatMap((k) => k.writers.filter(pick)))];
    const clause = (kind2, ks, what, alone) => {
      switch (kind2) {
        case "accounts": {
          const who = from(ks, signs);
          return `${who.length === 1 ? "one account" : `any of ${who.length} accounts`} can replace ${what}: ${list4(who.map((a) => a + quorumText(holder(a)?.signers)), "or")}`;
        }
        case "anyone":
          return `anyone can make ${named2(from(ks, (w) => holder(w)?.ownKey === "confirmed"), "or")} replace ${what} with the key its guardians confirmed`;
        case "nobody": {
          const spent = [...new Set(ks.flatMap((k) => k.spent))];
          const why = spent.length === 0 ? "no admin, no manager and no contract may write it" : spent.length === 1 ? `no account may write it, and contract ${spent[0]}, which may, writes a key only once and already has` : "no account may write one, and each contract that may writes a key only once and already has";
          return `nobody can replace ${what}${alone ? `: ${why}` : ""}`;
        }
        case "contracts": {
          const who = from(ks, () => true);
          return `only ${named2(who, "or")} can replace ${what}, once, when its guardians complete a key`;
        }
        case "unknown": {
          const who = from(ks, strange);
          const silent = from(ks, mute);
          const pending2 = from(ks, (w) => holder(w)?.ownKey === "not-made");
          if (silent.length === 1 && who.length + pending2.length === 0 && !ks.some(openRole)) return `the only account with the right to replace ${what} ${cannotSign(holder(silent[0]).signers)}: ${silent[0]}`;
          const why = [
            ...silent.map((a) => `account ${a} has the right and ${cannotSign(holder(a).signers)}`),
            silent.length && pending2.length ? `${named2(pending2, "or")} can write it once, when its guardians complete a key` : "",
            who.length ? `${named2(who)} may write it, and what ${who.length === 1 ? "its" : "their"} code allows is not judged here` : "",
            ks.some(openRole) ? `the role ${r.roleAdmin} may appoint managers, and who can come to hold it was not followed` : ""
          ].filter(Boolean);
          return `could not tell ${alone ? `who can replace ${what}` : `for ${what}`}: ${why.join("; ")}`;
        }
      }
    };
    const groups = ["accounts", "anyone", "nobody", "contracts", "unknown"].map((kind2) => ({ kind: kind2, ks: r.keys.filter((k) => fate(k) === kind2) })).filter((g) => g.ks.length > 0);
    const kind = ["accounts", "anyone", "unknown", "contracts", "nobody"].find((k) => groups.some((g) => g.kind === k));
    const n2 = r.keys.length;
    const ids = idsText(r);
    if (groups.length === 1) {
      return { kind, text: n2 === 1 ? `${clause(kind, r.keys, "the key that reads this token's transfers", true)} (the only key found at ${ids})` : clause(kind, r.keys, `any of the ${n2} auditor keys found in this token's registry (${ids})`, true) };
    }
    const some = (ks) => ks.length > 3 ? String(ks.length) : `${plural2(ks.length, "id")} ${list4(ks.map((k) => String(k.id)))}`;
    return { kind, text: `of the ${n2} auditor keys found in this token's registry (${ids}), ${groups.map((g) => clause(g.kind, g.ks, some(g.ks), false)).join("; ")}` };
  }
  function cannotSign(s2) {
    if (s2 === void 0) return null;
    if (s2 === null) return "is not on the ledger, and cannot sign until someone creates it";
    return s2.weights.reduce((a, b) => a + b, 0) < Math.max(1, s2.needs) ? "cannot sign now, because its signers cannot reach the weight it asks for" : null;
  }
  var quorumText = (s2) => s2 && !s2.weights.some((w) => w >= Math.max(1, s2.needs)) ? ` (${signersText(s2).slice(2)})` : "";
  function signersText(s2) {
    if (s2 === void 0) return "";
    if (s2 === null) return "; not on the ledger now";
    const live = s2.weights.filter((w) => w > 0);
    const total = live.reduce((a, b) => a + b, 0);
    const needs = Math.max(1, s2.needs);
    if (cannotSign(s2) !== null) return "; its signers cannot reach the weight it asks for, so it cannot sign now";
    if (live.some((w) => w >= needs)) return live.length === 1 ? "; one signer" : `; ${live.length} signers, and one of them is enough`;
    return live.every((w) => w === 1) ? `; needs ${needs} of its ${live.length} signers` : `; ${live.length} signers, needs a weight of ${needs} of ${total}`;
  }

  // site/src/inspect.ts
  var keyOf = (id) => ({ t: "vec", v: [sym("Key"), u32(id)] });
  var entries = async (rpc, keys) => (await rpc("getLedgerEntries", { keys })).entries ?? [];
  function inspectPort(rpc) {
    return {
      ...registryPort(rpc),
      ledger: async () => (await latestLedger(rpc)).sequence,
      token: async (id) => {
        const c = await contractRead(rpc, id);
        const named2 = (key) => {
          const v = c.storage.get(key);
          return v?.t === "address" ? v.v : null;
        };
        return { executable: c.executable, auditor: named2("Auditor"), verifier: named2("Verifier") };
      },
      keys: async (registry, ids) => {
        const out = [];
        for (let i = 0; i < ids.length; i += 200) {
          const some = ids.slice(i, i + 200);
          const asked = new Map(some.map((id) => [encodeScVal(keyOf(id)), id]));
          for (const e of await entries(rpc, some.map((id) => contractDataKey(registry, keyOf(id))))) {
            const d2 = decodeContractData(e.xdr);
            const id = d2.contract === registry ? asked.get(encodeScVal(d2.key)) : void 0;
            if (id === void 0 || d2.val.t !== "bytes") throw new Error("the RPC answered with an entry that is not an auditor key of this registry");
            out.push({ id, key: toHex2(d2.val.v) });
          }
        }
        return out;
      },
      account: async (id) => {
        const e = (await entries(rpc, [accountKey(id)]))[0];
        if (!e) return null;
        const a = decodeAccount(e.xdr);
        if (a.address !== id) throw new Error("the RPC answered with another account");
        return { weights: a.weights, needs: a.thresholds[2] };
      }
    };
  }
  async function inspect(rpc, token) {
    const port = inspectPort(rpc);
    return inspectToken(token, { ...port, token: async (id) => {
      const t = await port.token(id);
      if (t.auditor) void askRegistryAhead(rpc, t.auditor);
      return t;
    } }, { tokenWasm: PAGE_TOKEN_PINS.tokenWasm, builds: PAGE_PINS });
  }

  // site/src/inspect-view.ts
  var EXAMPLES = [
    { label: "Try a key three people hold", token: "CC73TZ2FUUNRK3ONEIXNTICNTODEIS6K6JZLXVMGCFKAGVYRQ6VTV7DX" },
    { label: "Try a demo token of ours", token: "CABV7N2ATSCQUTLPJOBIKZN2ROD6YX6W7LDOT2QEPCWOIXBWCXWMTPWR" }
  ];
  var link = (id) => h("a", { class: "addr", href: id.startsWith("G") ? explorerAccount2(id) : explorerContract2(id), rel: "noopener", target: "_blank" }, h("span", { class: "mono" }, id));
  var linked = (text) => text.split(/\b([CG][A-Z2-7]{55})\b/).map((part, i) => i % 2 ? link(part) : part);
  var sentence = (text) => linked(`${text[0].toUpperCase()}${text.slice(1)}.`);
  var TONE = { accounts: "tag-warn", anyone: "tag-warn", contracts: "tag-ok", nobody: "tag-ok", unknown: "tag-neutral", "not-a-token": "tag-neutral" };
  var links = (xs, note = () => null) => xs.length ? xs.map((x, i) => [i ? ", " : null, link(x), note(x)]) : "nobody";
  function facts(r) {
    const asof = h("p", { class: "holder-asof" }, `Read from the testnet by your browser at ledger ${r.ledger}.`, r.keys.length ? " A replaced key reads the transfers made after the change; earlier ones stay readable with the key they were made under." : null);
    const mute = (a) => cannotSign(r.holders.find((x) => x.address === a)?.signers) !== null ? " (cannot sign now)" : null;
    if (r.recognised !== "yes") return [h("p", { class: "holder-unknown" }, sentence(r.how)), asof];
    return [
      r.registry ? h("p", { class: "holder-unknown" }, "Its auditor registry is ", link(r.registry), ".") : null,
      asof,
      r.keys.length ? h(
        "details",
        { class: "check-all" },
        h("summary", null, r.keys.length === 1 ? "See the key and who can replace it" : `See the ${r.keys.length} keys and who can replace each`),
        h("ul", { class: "demo-list" }, r.keys.map((k) => h("li", { class: "demo-result" }, `Auditor id ${k.id}, key `, h("span", { class: "mono" }, `${k.key.slice(0, 16)}...`), ": ", links(k.writers, mute), k.spent.length ? ["; already written once by ", links(k.spent)] : null, ".")))
      ) : null
    ];
  }
  function mountInspect(body, rpc) {
    let last = 0;
    let running = Promise.resolve();
    const input = h("input", { id: "inspect-token", name: "token", type: "text", class: "mono", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", "aria-describedby": "inspect-hint" });
    const status = h("p", { id: "inspect-status", class: "holder-status", role: "status", "aria-live": "polite" });
    const answer = h("div", { id: "inspect-answer" });
    const say = (tone, ...text) => replace(status, h("span", { class: tone }, text));
    const ask = async () => {
      const mine = last += 1;
      const token = input.value.trim().toUpperCase();
      const valid = isContractId(token);
      input.setAttribute("aria-invalid", String(!valid));
      replace(answer);
      if (!valid) return say(null, isAccountId(token) ? "This is an account. A token is a contract, and its address starts with C." : "This is not a token's address: it has 56 characters, starts with C, and its last characters check the others.");
      if (!rpc) return say(null, "This page was opened without the network, so it cannot read a token.");
      say(null, "Reading the testnet...");
      let r;
      try {
        r = await inspect(onceEach(rpc()), token);
      } catch {
        if (mine === last) say("tag-warn", "The testnet did not give a full answer, so nothing is said about this token. Try again in a minute.");
        return;
      }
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
          } }, x.label))
        ),
        h("p", { id: "inspect-hint", class: "holder-hint" }, "56 characters, starting with C. Your browser asks the Stellar testnet's public RPC about this address, and nobody else.")
      ),
      status,
      answer
    );
    return { settled: () => running };
  }

  // site/src/merge.ts
  function withEvents(r, events, eventsFrom) {
    if (r.snapshot) return { ...r, eventsFrom, snapshot: { ...r.snapshot, events } };
    return { ...r, eventsFrom, events };
  }
  function mergeRecord(prev, fresh) {
    if (!prev) return { record: fresh, conflicts: [] };
    const cmp = compareRecords(prev, fresh);
    const conflicts = [...cmp.differences];
    const older = eventsOf(prev).filter((e) => e.ledger < fresh.eventsFrom);
    const events = [...older, ...eventsOf(fresh)];
    const eventsFrom = older.length > 0 || prev.eventsFrom < fresh.eventsFrom ? Math.min(prev.eventsFrom, fresh.eventsFrom) : fresh.eventsFrom;
    if (fresh.format === "unreadable" && prev.format !== "unreadable") {
      const kept = {
        ...prev,
        readAt: fresh.readAt,
        liveUntilLedger: null,
        stateFrom: prev.stateFrom ?? prev.readAt.iso,
        gaps: [.../* @__PURE__ */ new Set([...prev.gaps.filter((g) => !g.startsWith("the instance entry")), `the instance entry is no longer live on the ledger; its state is the one read on ${prev.stateFrom ?? prev.readAt.iso}`])]
      };
      return { record: withEvents(kept, events, eventsFrom), conflicts };
    }
    let record = withEvents(fresh, events, eventsFrom);
    if (record.snapshot && prev.snapshot && prev.snapshot.token === record.snapshot.token) {
      const have = new Set(record.snapshot.transfers.map((t) => eventKey(t.event)));
      const keep = prev.snapshot.transfers.filter((t) => !have.has(eventKey(t.event)));
      if (keep.length > 0) {
        const transfers = [...record.snapshot.transfers, ...keep];
        const kept = new Set(keep.map((t) => eventKey(t.event)));
        const gaps = record.snapshot.gaps.filter((g) => ![...kept].some((k) => g.includes(k)));
        record = { ...record, snapshot: { ...record.snapshot, transfers, gaps } };
      }
    }
    if (record.snapshot && prev.snapshot?.refused?.read && !record.snapshot.refused?.read) record = { ...record, snapshot: { ...record.snapshot, refused: prev.snapshot.refused } };
    return { record, conflicts };
  }

  // contracts/warrant/evidence/testnet-attacks.json
  var testnet_attacks_default = { run: "2026-12-28T02:15:07Z", contract: "CAD6Q5BEJDAHXAETHD4QOITA4I3T7XL2CRFHRVNW7PNLH3PRPEHD3YSM", attacks: [{ id: "ceremony-repeat", what: "During the key ceremony, guardian 1 posts its part a second time.", expected: { name: "AlreadyPosted", code: 2 }, onChain: { code: 2 }, hash: "df8af162fcfd2bf91454817ea7a30ebc025c2cc4b57e6df6ba6184fbc19eb6bd" }, { id: "ceremony-copy", what: "During the key ceremony, guardian 3 posts a copy of guardian 1's part as its own, without knowing the secret behind it.", expected: { name: "BadProof", code: 11 }, onChain: { code: 11 }, hash: "d9c33feb9a6499ed2db2d1c1dec9c07df5f1e0a900d8543bce85cb57781cc98b" }, { id: "outsider-votes", what: "Someone who is not a guardian approves a warrant.", expected: { name: "NotGuardian", code: 1 }, onChain: { code: 1 }, hash: "d6d84bd1bfe9c36816cdab814f3241d6ecddfbd16a6e9085299d4694037d2fcd" }, { id: "deliver-unapproved", what: "A guardian delivers its part before the warrant has two approvals.", expected: { name: "NotApproved", code: 8 }, onChain: { code: 8 }, hash: "7b63512b7efd7fef4d3fb2e59ac178089bd2a2a775ff7004d27c390f9dd44395" }, { id: "vote-twice", what: "One guardian approves the same warrant twice, to stand in for the second vote.", expected: { name: "AlreadyVoted", code: 7 }, onChain: { code: 7 }, hash: "d68fd32613f73a6fef86532b0250f56d4329baa0d7a8105027cbf3e56ee9ef39" }, { id: "deliver-without-vote", what: "A guardian that did not approve the warrant delivers its part.", expected: { name: "NotApprover", code: 9 }, onChain: { code: 9 }, hash: "c57d3554c0b794cd71bd0723ca2ff046779b9b9e2f0d02f7543c51df10487efb" }, { id: "deliver-twice", what: "A guardian delivers a second time, to replace what it delivered.", expected: { name: "AlreadyDelivered", code: 10 }, onChain: { code: 10 }, hash: "ddd35774871455f42e33027c58578723578fdc514ee445be8106adcc3c1bbfb7" }, { id: "reveal-early", what: "A guardian reveals the sealed scope before the notice date, which would warn the target.", expected: { name: "NoticeNotReached", code: 26 }, onChain: { code: 26 }, hash: "1edf6ff6917ae7ae71b6c119a85fe1bc0021370083156f53065a04a65148798a" }, { id: "publish-early", what: "A guardian publishes its delivery before the notice date, while the scope is still sealed.", expected: { name: "ScopeNotRevealed", code: 31 }, onChain: { code: 31 }, hash: "dd0dc3bda0c33595df7504475fc9c26cf0b31df764e3aecf9036e472ea8caf5f" }, { id: "unknown-court", what: "Someone who never registered as an authority opens a warrant.", expected: { name: "UnknownAuthority", code: 19 }, onChain: { code: 19 }, hash: "6964c46ddb3a453336dceb651c5d033912468e3ab2ad9711bf8363fdf05be357" }, { id: "unendorsed-court", what: "A guardian approves a warrant of a court that registered itself and that no guardian endorsed.", expected: { name: "AuthorityNotApproved", code: 21 }, onChain: { code: 21 }, hash: "7cd981a366ec3397fb6a5d63f6f24130c388b955ffbac05053ecb2def2e4aa2f" }, { id: "point-before-reveal", what: "Before the notice date, someone asks the contract to compare a blinded point with the scope, which is still sealed.", expected: { name: "ScopeNotRevealed", code: 31 }, onChain: { code: 31 }, hash: "97f3b7bdbf2c596babdbbaae816393286d7d4811ae0274ff49789df5c45d2f6f" }, { id: "part-altered-proof", what: "Guardian 2 posts its part with one bit of the proof changed.", expected: { name: "BadProof", code: 11 }, onChain: { code: 11 }, hash: "c2f69348353b8858e182b71a925e6557af362af0c9a27e4c263d21012a7e8d8e" }, { id: "part-of-another-guardian", what: "Guardian 2 posts the part guardian 1 already posted for the same slot, proof included, as its own.", expected: { name: "BadProof", code: 11 }, onChain: { code: 11 }, hash: "aa6b149e006b3ef59bd2b85514702d89385df7b3eb5559653f02aacdf0a9c321" }, { id: "part-of-another-slot", what: "Guardian 2 posts, for one slot, the right part of another slot.", expected: { name: "BadProof", code: 11 }, onChain: { code: 11 }, hash: "c38d6c8618e99ee5e0dc18dd8a1edad4459dcee5fe2b412450634afddd29406d" }, { id: "part-of-another-share", what: "Guardian 2 posts a part made with a number of its choice instead of its share, with a proof that is right for that number.", expected: { name: "BadProof", code: 11 }, onChain: { code: 11 }, hash: "bd46f60dd5aa8e4d88fb865ba56cf64c4a3aced78cfaa6949c633b2959a88616" }, { id: "part-repeated", what: "Guardian 2 posts a second part for a slot the contract already accepted from it.", expected: { name: "AlreadyDelivered", code: 10 }, onChain: { code: 10 }, hash: "62ed75ac0989885d8fa9c3c8656f7ebb0c090e482cbddcf9da710bedfba37b9b" }, { id: "part-without-vote", what: "Guardian 3, which did not approve the warrant, posts a right part.", expected: { name: "NotApprover", code: 9 }, onChain: { code: 9 }, hash: "0178d000586148a3e0a62c6c468ca8bc0c8f8f1dcd450e2f821fc6c863dcdd15" }, { id: "bundle-instead-of-parts", what: "Guardian 2 commits to a sealed bundle, which nobody could check, instead of posting its parts.", expected: { name: "CheckedWarrant", code: 79 }, onChain: { code: 79 }, hash: "f6a106b0a86bc1a58e0301e1c220042d6c4bfb606861b195c00695837a15efad" }, { id: "part-after-reveal", what: "After the warrant expired and its scope was revealed, guardian 2 posts a right part it had not given.", expected: { name: "Expired", code: 24 }, onChain: { code: 24 }, hash: "b75a021dd323eb57a5a9fde7dc9bd8436d1729f352f80c7fed2b9717cd48ddcf" }, { id: "scope-other-salt", what: "After the notice date, an outsider that guessed the right transfer reveals it without knowing the salt of the commitment.", expected: { name: "ScopeMismatch", code: 29 }, onChain: { code: 29 }, hash: "4618f8d8afbeba0dcdb4e9497b6c331e83a71e0ad0db5d7d35e33d9fdbf0f232" }, { id: "scope-other-transfer", what: "After the notice date, the court reveals another transfer than the one its warrant committed to.", expected: { name: "ScopeMismatch", code: 29 }, onChain: { code: 29 }, hash: "834cab7e47fd3020b2f66639f909cf8ddb2c0b1199dc5f36e319de37cde4a1a6" }, { id: "scope-too-large", what: "The court reveals a scope of 9 transfers; a warrant covers at most 8.", expected: { name: "TooManyItems", code: 30 }, onChain: { code: 30 }, hash: "472cf2624ab9e4b0eed5ae36e734cd2795bb42b6b99e8da451155a3b79dfd0c1" }, { id: "hide-smuggled-item", what: "Guardian 2, which slipped an extra transfer into its delivery, publishes a clean version without it.", expected: { name: "BundleMismatch", code: 34 }, onChain: { code: 34 }, hash: "804fd14dfae35e8ec373f69678b4030a6bce1c4300d1a71176cc8e94083135da" }, { id: "suspended-votes", what: "Guardian 2, suspended when that extra transfer was recorded, votes on the next warrant.", expected: { name: "Suspended", code: 22 }, onChain: { code: 22 }, hash: "362991b5860572b95714d4bdc3ddbc1b1ee7887c0147c3c8636c408966f40106" }, { id: "seat-without-vote", what: "An outsider that one guardian proposed as a replacement takes the seat before a second guardian agrees.", expected: { name: "ReshareNotApproved", code: 73 }, onChain: { code: 73 }, hash: "52772fc6a937e260e4025bb6ec88530664c40a56ad6c565303ea47367b0eca44" }, { id: "deal-other-key", what: "In an approved replacement, a guardian deals shares of a key of its own choice instead of its part of the group key.", expected: { name: "BadDealing", code: 68 }, onChain: { code: 68 }, hash: "33be275857386a7cf0eb78e9fef596ed5de02e95a31ce8791bdc8adee12b4b07" }], honest: [{ hash: "2db08e2b4e7603477d82b074993360675c207da8b190009bc1152b9c58940139" }, { hash: "e3870753e6d457a1e4eafecb10f36e47f2001473d3ecc28cadc65dc68ad4f9a4" }, { hash: "3b494f73ecb22b07c90a7fe7b1ba08b4472db795330d622205847342d06fa85c" }, { hash: "0b14c957737885fc65c50491cd031b49b32031630a7823802b4e2c22127de03e" }, { hash: "138cda99390a46eab8c3dd3b33eaffdedb776ddd094729d7e0786e8e04d64cf2" }, { hash: "ee5bc28d48aacfbdad2089c757d5855f99eadf4bb3ee7008354233f878d7b66c" }, { hash: "3f6029e3d40075068e16f0fb35b830f2647a3429297c188e275c9c5a77e4f860" }, { hash: "b563cc83357bdc95a2f2f056fa6139f354a2004d5d6c39c3da94ffebb3819afb" }, { hash: "d43ac413325da5f4f0535780f236443dc3a1ab79fb219246b3acf8c433d10f4c" }, { hash: "dbbcc68ea3c14d94c6484ef8a8facbff574becf656dfe5ac9acb0f18edeef2bf" }, { hash: "c1348366d9ab75bfc9406322711371000079542d1b19ed2026805d3c8144363e" }, { hash: "274e99b674ca5d65f9d485e6ef6917004640bcbae9409142ca4bdbc0387ab09e" }, { hash: "d42a33e37dcc08e00043bbd9496400bbd40cbc22216190a40ff0ed0dffa12096" }, { hash: "270a3287126f37f715b3b7b7349a712636ce7516469a898fb71cd354b1f99989" }, { hash: "ceb3d93b4517d985dcfe18f21f63fa3a7efa611d3c520eae6fe07b8cdfef10ab" }, { hash: "5ada488749ed836cf0b5481070bf7232d34ab13ccadd4d4477be7409e854613e" }, { hash: "024efe24dcf38926a5969c90a13df414d4591c750d9c6238a0390fcd1aa9cfab" }, { hash: "dea573b97deeab3c8690a833029f8c698c3c74e30cf10f3952d9eaac890ae469" }, { hash: "4b01e02ce4e4529e8dfbddfef2e7d63b95f0de97c6c70eb22557c8e19cb70f94" }, { hash: "c7e1d9ae9d18873d248951054303387a73e834dbf116b6830934df777a8121a1" }, { hash: "f432eb32283ac3042b6530ee902b0f45e5e62f95a78f5d64c1fb18fad54812dd" }, { hash: "85e531c92df99d84ed39e880f5ea7487ce5ac1c83ecf7c153ff6d1f1ead597eb" }, { hash: "644be9b4f64462235f6ce9a8e9c27b9e30d6c64286ddc9defc092de2626ca775" }, { hash: "5eb0e46297dafbf3030a77516811a124c469d73dd5665fe907b79364a79b4d2c" }, { hash: "19ff984ce7f2acc46ca937d14d649e59879bfda169a71db8dc65448dde77233c" }, { hash: "cfc83eeb015ba99bf1d48d4cdc4225cd5ca9c7fea3ae3d6e4b62157ddaf28b23" }, { hash: "5e8582ea2ccae22c38231a23bd8e6781280e70b1a872363540202d5138538298" }, { hash: "1323a9ad2f0bb914104666ce0d694074c8bef069be11a1e6674f6a686db19800" }, { hash: "99a1f9f091b85ee1e5bf9a425157ff0f6f438dce84a78982abc1636834b32b3c" }, { hash: "2836402dd8669f5765fa242f11445dd53eb264b7f94e888ac2b6fef0a34b8d6d" }, { hash: "5ff1f0e63c0c44d59746ffc02972d390e502cf07374baa0abfab414773d53284" }, { hash: "d617604a20a0998161d64e0128d85c1dd363376f43c9812affd729fedf3fe825" }, { hash: "954ea845fbd8953ec5cc69bc4e10290c0c049350f2bed4e95d5ebf5faa77075e" }, { hash: "b7eda133896a8658410c9910562a18cc03b8465d631859c5170f43cdff54cc77" }, { hash: "39c7ad8b8f43f4b0d545979958dda223a466818999e2cf0a4b32d7339f86560a" }, { hash: "ee429dff08623cca11bcf226be7c7faeff9c412f1f22c6183ab7e8c31644cb10" }, { hash: "1dd29f51c75df7c071a2bf4cc6ddecd1134257f8965e210ba5b4ec95c5f8b0e0" }, { hash: "b74a12dfdbf3c3fa4d3031d125ce3726474b7cbbf3018e6abf2eed8a12d2cd97" }, { hash: "76fdaf5558f7ba2080df25938ccae7c4ebbe94d2c436a0c01686ec9f920dfa5d" }, { hash: "cf9e6cd6855c61640eb90d9f3c443c632f6d9f8c66336dd6c02fd5d1e0563625" }, { hash: "e3eccac83c484fa81048987489154e0b55b98e86f005f8b3fb04e4efdbb8a473" }, { hash: "6087bd1b5e38792d125356b9bc89ae5003b7f759ba0d2857a15edb5bbf383b76" }, { hash: "a79840fa0d7fb2ec03c8d24a36767ac69ed0f029dcb9556ebe9ef10d0f0cd166" }, { hash: "319bd0bc341bb1c9325c88cc85348db71945dcd31a9a9f4c391585913b2779cd" }, { hash: "b94f433e0206ff7e0abb831b38c47a3c221280bbba10758f2b68e0368c49ba56" }, { hash: "4e69ad0e1a06b409ab049f5b9f786daa2251a4732ea6103fc85d2530b7308643" }, { hash: "790d06e1bdff4f9c0add0d17c025eb2b7269f0d9adffc26fcc343b771faf24b7" }, { hash: "d31cfa6ae54993d0bc100718fde147cbc0831f1b4d9a069ea8e43460627cf341" }, { hash: "5f1f72f5d665fc462f86c97b084fca2d1f2ada424a7e63e6125bb5e8f9caa2d4" }, { hash: "197b55c22a68fa81f7239eb3169a50fc604d9c88bf79f2471424bf14b8c28e9c" }, { hash: "a29f312452d7253e8eabbeeb7477c0cbc051f08f7c1e10baa8a1d69d50c90bd9" }, { hash: "816a039db19477e6e3588286bd1c28330a5fd7dd3b9725a37f75452fa8d29bab" }] };

  // contracts/warrant/evidence/testnet-request-dec27.json
  var testnet_request_dec27_default = { date: "2026-12-27", contract: "CAJ3XNVCFIAAOM4IBE2MXR75IHU7JVSHNBSLCIRYSZ3X7M6ES5QLZ6J6", request: { account: "GCVRROIAXIYE36GRWDUZ2QHREVLSGAIFIFVCEYTHPDGZKVBJRUI7WMWG", from: "2026-12-27T18:11:31Z", until: "2026-12-27T18:12:56Z" }, transfers: { count: 13, list: [{ named: false }, { named: true }, { named: false }, { named: true }, { named: true }, { named: true }, { named: false }, { named: true }, { named: true }, { named: true }, { named: true }, { named: true }, { named: false }] }, transactions: [{ what: "warrant 1 opened: part 1 of 2, 8 event(s), notice at 2026-12-27T18:28:45.000Z", hash: "67b84b304f983586bb1ed200d99515ceded37dc247b7924d5d787a66ca204611" }, { what: "warrant 2 opened: part 2 of 2, 1 event(s), notice at 2026-12-27T18:28:50.000Z", hash: "414a0da05f4b6747cebaedc1e227bfe0396e05777550293792e79df5b0409ee1" }, { what: "warrant 3 opened: a request that leaves out transfer eda75249dc724e6f3d2cbf171e6ff7f7b7170c06cb3f99adf4fd6cdc9329b886", hash: "603d8f91710785254aeae497da9e20d49e0c2fcddb0c44ea579187821ede136e" }] };

  // reference/joint-testnet.json
  var joint_testnet_default = { recordedAt: "2026-12-27T16:00:23.524Z", contract: "CCCHTUASTELEJZ57LYSBAZFKOGPQCVA7CYC5DHLGEAANCTUPGRSBOSMO", authority: { account: "GCZ6FSG6C4RDGSZINWS4CCCPD5SNQ5GZPOL4QCEPYBSIZF7CL72PLVPV", masterWeight: 1, thresholds: { medium: 2 }, signers: [{ key: "GCVE4CY5GS4X647QLYFVQHRSNI2FIP3BQL6R3VB6YFLYDSVF5NL5ZTWC", weight: 1 }], names: { GCZ6FSG6C4RDGSZINWS4CCCPD5SNQ5GZPOL4QCEPYBSIZF7CL72PLVPV: "requester (the account's own key)", GCVE4CY5GS4X647QLYFVQHRSNI2FIP3BQL6R3VB6YFLYDSVF5NL5ZTWC: "court" }, setupTx: "8697d4840be03a259511dbc31164f6e09e90312dfcf8df20b5292c0274b05861" }, organisation: { account: "GDB3VBRIHWS3MOKX4THW7A3G636UNQARNJUCSS5USHZ6YLFEJASJ672A", masterWeight: 0, thresholds: { medium: 2 }, signers: [{ key: "GAWRZNQAI6BMKAXIFSVG4T4RFCWQNTAYQYX7NZTPAQ377V3ESOU5NB2U", weight: 1 }, { key: "GCSKCFNREBPYQKG2TH3TVPMPG44CL5MFHQRBZ3L4FROM55PLR5WL44HD", weight: 1 }, { key: "GDQPRA5HNZXGPCEUESSZZK73LZT4TLBHCCOVFCQI44V3VACED7SSFSKY", weight: 1 }], names: { GDB3VBRIHWS3MOKX4THW7A3G636UNQARNJUCSS5USHZ6YLFEJASJ672A: "the account's own key", GDQPRA5HNZXGPCEUESSZZK73LZT4TLBHCCOVFCQI44V3VACED7SSFSKY: "officer 1", GAWRZNQAI6BMKAXIFSVG4T4RFCWQNTAYQYX7NZTPAQ377V3ESOU5NB2U: "officer 2", GCSKCFNREBPYQKG2TH3TVPMPG44CL5MFHQRBZ3L4FROM55PLR5WL44HD: "officer 3" }, setupTx: "b9d016e6cf4e1843a13073308c68b8f48d391f81d4ae2f4496098cdb78391847", seat: 3 }, refused: [{ what: "open_warrant by the requester alone", account: "authority", code: "txBadAuth" }, { what: "approve by one officer alone", account: "organisation", code: "txBadAuth" }], warrant: { id: 1, openTx: "deb784b3a2f0be36f4c5b9237beac08de59dce0687b6cddaebf0b6182f56e8ed", organisationApproveTx: "00045bafbcbb879c88f2043ca33b47b36198caf515f6ecac593551fa746d56da" }, separate: { recordedAt: "2026-12-27T23:32:18.807Z", contract: "CDMBVEJWLMI4U4CDWL5VUREZVIU2X42JTLNHKCIKPTJANAHROZTYNK5B", warrant: { openTx: "aa88293fe1ebdee0c763b2bcd438c638a2a43b8a78a9e416d78e6125b58b0974" } } };

  // reference/machines-testnet.json
  var machines_testnet_default = { contract: "CCFOOMWAZMOJJWK3ITT7EL6LVHENKURO7EBPOFEZIXSU5E6NAU2UYDTC", machines: { run: { url: "https://github.com/otavioturatti/countersign/actions/runs/52198428315/attempts/1", jobs: [{ name: "guardian 1", url: "https://github.com/otavioturatti/countersign/actions/runs/52198428315/job/161414342690" }, { name: "guardian 2", url: "https://github.com/otavioturatti/countersign/actions/runs/52198428315/job/161414342654" }, { name: "guardian 3", url: "https://github.com/otavioturatti/countersign/actions/runs/52198428315/job/161414342565" }, { name: "coordinator and authority", url: "https://github.com/otavioturatti/countersign/actions/runs/52198428315/job/161414342405" }, { name: "verify", url: "https://github.com/otavioturatti/countersign/actions/runs/52198428315/job/161422531519" }] }, finishedAt: "2026-12-28T01:16:16.723Z", systems: [{ index: 1, address: "GDMU6BQMIFE53O7VGRRSY3TRWOMJ7N6KDHTLHLQO7KIAHCJETVA6G77K", os: "Linux X64 image ubuntu26 20261214.36.1" }, { index: 2, address: "GAOX3J6VDMSSFK5XQMIIQ44NEJFNRDWRFORAN22OMY6ALSEWZCUG6QJ2", os: "macOS ARM64 image macos15 20261215.0602.1" }, { index: 3, address: "GDEPCULIOVCCVX2HDHSBRJAAWRUUDFU6L7UV32AUILTGDOVETLRK222N", os: "Windows X64 image win25-vs2026 20261213.340.1" }], warrant: 1, opened: { transfer: "57b4ee3999fc18d83b536022ac28900b0ac7fc9f78465100c5c761adc35ae797", amount: "175000000", walletAmount: "175000000" }, transactions: [{ hash: "121d5abba9d05e3b7f7c7d60af48bf3054ba7be1bacd3673873757b32b8428c4", source: "GAOX3J6VDMSSFK5XQMIIQ44NEJFNRDWRFORAN22OMY6ALSEWZCUG6QJ2", fn: "deliver_item" }, { hash: "46c3850be59b6474e80efb4df661ed04704149086df392d63c933c01e3382181", source: "GAOX3J6VDMSSFK5XQMIIQ44NEJFNRDWRFORAN22OMY6ALSEWZCUG6QJ2", fn: "deliver_item" }, { hash: "7412585284c027066fbc6bbc549fc3463e98aab994568701f267c3d6c6fe66ba", source: "GAOX3J6VDMSSFK5XQMIIQ44NEJFNRDWRFORAN22OMY6ALSEWZCUG6QJ2", fn: "deliver_item" }, { hash: "655ff8390eb57c31bff06b6a3bcdf0be41f54533423fca05bbfc3c4fb312b0a2", source: "GAOX3J6VDMSSFK5XQMIIQ44NEJFNRDWRFORAN22OMY6ALSEWZCUG6QJ2", fn: "deliver_item" }, { hash: "3b7843cba585962c6028a413b38b6be1110d7dd857b0a922a8156dd3fa10524a", source: "GAOX3J6VDMSSFK5XQMIIQ44NEJFNRDWRFORAN22OMY6ALSEWZCUG6QJ2", fn: "deliver_item" }, { hash: "e695b69c3e92f3d4cc526836b5ea623b9fa867939cc9e197791173c50fdd1583", source: "GAOX3J6VDMSSFK5XQMIIQ44NEJFNRDWRFORAN22OMY6ALSEWZCUG6QJ2", fn: "deliver_item" }, { hash: "53285adf58e7ff3eba69c43f9aad497e49abc98d4bb3124f6715d5e599ff7b4c", source: "GAOX3J6VDMSSFK5XQMIIQ44NEJFNRDWRFORAN22OMY6ALSEWZCUG6QJ2", fn: "deliver_item" }, { hash: "97179f7fad08865d7cf08b7ef2b09794ab058ec23ede6e51de821d8b6a334d3b", source: "GAOX3J6VDMSSFK5XQMIIQ44NEJFNRDWRFORAN22OMY6ALSEWZCUG6QJ2", fn: "deliver_item" }, { hash: "6e89dedad9d3c50d08e09c527b25cd96f1ce49172cae580d76aae64ac43be364", source: "GDEPCULIOVCCVX2HDHSBRJAAWRUUDFU6L7UV32AUILTGDOVETLRK222N", fn: "deliver_item" }, { hash: "1ba5b76e18b9eca68bcc56fc7f4fe9c0642196a7e8c58daffa67a157b08ecb4b", source: "GDEPCULIOVCCVX2HDHSBRJAAWRUUDFU6L7UV32AUILTGDOVETLRK222N", fn: "deliver_item" }, { hash: "d3ca5610e44114355dad5f5f8c6306757703e4c54a0bcbbc5a2467dd46bf216c", source: "GDEPCULIOVCCVX2HDHSBRJAAWRUUDFU6L7UV32AUILTGDOVETLRK222N", fn: "deliver_item" }, { hash: "61743eeac35ce854522a686c1a9479a5b7ae85acd5c289ffc83f8bce68b70b73", source: "GDEPCULIOVCCVX2HDHSBRJAAWRUUDFU6L7UV32AUILTGDOVETLRK222N", fn: "deliver_item" }, { hash: "02bee881c14e193dcd71066734970434622c2f66f0bdba855308097354226470", source: "GDEPCULIOVCCVX2HDHSBRJAAWRUUDFU6L7UV32AUILTGDOVETLRK222N", fn: "deliver_item" }, { hash: "611700217ffdb756cc2afb6aa7da80fabb4e8b51df3e9dcaf842e77e176c3cca", source: "GDEPCULIOVCCVX2HDHSBRJAAWRUUDFU6L7UV32AUILTGDOVETLRK222N", fn: "deliver_item" }, { hash: "a2b34664acf800ac11cc53d87668eb020168cc58bd1cc4f9fa41040806ecbe82", source: "GDEPCULIOVCCVX2HDHSBRJAAWRUUDFU6L7UV32AUILTGDOVETLRK222N", fn: "deliver_item" }, { hash: "5df12fe2fa7473f66cb56ade34055b93c7abd005d06c96e08bdbc92b051a24e4", source: "GDEPCULIOVCCVX2HDHSBRJAAWRUUDFU6L7UV32AUILTGDOVETLRK222N", fn: "deliver_item" }] } };

  // site/src/recorded-view.ts
  var attacks = testnet_attacks_default;
  var joint = joint_testnet_default;
  var request = testnet_request_dec27_default;
  var publicRun = machines_testnet_default;
  var ATTACK_GROUPS = [
    { title: "Making the key", ids: ["ceremony-repeat", "ceremony-copy"] },
    { title: "Asking without standing", ids: ["unknown-court", "unendorsed-court"] },
    { title: "Voting and delivering", ids: ["outsider-votes", "vote-twice", "deliver-unapproved", "deliver-without-vote", "deliver-twice"] },
    { title: "Before the notice date", ids: ["reveal-early", "publish-early", "point-before-reveal"] },
    { title: "Posting a part the contract checks", ids: ["part-altered-proof", "part-of-another-guardian", "part-of-another-slot", "part-of-another-share", "part-repeated", "part-without-vote", "bundle-instead-of-parts", "part-after-reveal"] },
    { title: "Revealing another scope", ids: ["scope-other-salt", "scope-other-transfer", "scope-too-large"] },
    { title: "After a violation", ids: ["hide-smuggled-item", "suspended-votes"] },
    { title: "Replacing a guardian", ids: ["seat-without-vote", "deal-other-key"] }
  ];
  var day = (iso) => h("time", { class: "nowrap", datetime: iso }, iso.slice(0, 10));
  var contractLink2 = (id, label) => h("a", { href: explorerContract2(id), rel: "noopener", target: "_blank", title: id }, label);
  function renderAttacks() {
    return h(
      "div",
      { class: "register-box" },
      h("div", { class: "attack-head", "aria-hidden": "true" }, h("span", null, "What was tried"), h("span", null, "The contract's answer"), h("span", null, "Transaction")),
      ATTACK_GROUPS.map(
        (g, i) => h(
          "section",
          { class: "attack-group", "aria-labelledby": `attack-group-${i}` },
          h("h3", { id: `attack-group-${i}` }, g.title),
          h(
            "ul",
            { class: "attack-list" },
            attacks.attacks.filter((a) => g.ids.includes(a.id)).map(
              (a) => h(
                "li",
                { class: "attack" },
                h("span", { class: "attack-what" }, a.what),
                h("span", { class: "attack-answer" }, h("span", { class: "mono" }, a.expected.name), ` (${a.onChain.code})`),
                tx(a.hash, void 0, `failed. ${a.what}`)
              )
            )
          )
        )
      ),
      h("p", { class: "attack-foot" }, "All on ", day(attacks.run), ", against ", contractLink2(attacks.contract, "one instance made for the run"), `. In the same run ${attacks.honest.length} honest transactions succeeded, so it was not refusing everything.`)
    );
  }
  var JOINT_SIGNERS = {
    authority: { refused: ["requester"], accepted: ["requester", "court"] },
    organisation: { refused: ["officer 1"], accepted: ["officer 1", "officer 2"] }
  };
  function signersOf(a) {
    const names2 = a.names;
    const keys = [...a.masterWeight > 0 ? [a.account] : [], ...a.signers.filter((s2) => s2.weight > 0).map((s2) => s2.key)];
    const named2 = keys.map((k) => (names2[k] ?? k).replace(/ \(.*\)$/, ""));
    return a.masterWeight > 0 ? named2 : named2.sort();
  }
  function attempt(who, signed, what, outcome) {
    const a = joint[who];
    return h(
      "li",
      { class: "attempt" },
      h("span", { class: "dots", "aria-hidden": "true" }, signersOf(a).map((n2) => h("span", { class: `dot dot-${signed.includes(n2) ? "approved" : "none"}`, title: `${n2}: ${signed.includes(n2) ? "signed" : "did not sign"}` }))),
      h("div", null, h("p", { class: "attempt-what" }, what), h("p", { class: "attempt-count" }, `${signed.length} of the ${a.thresholds.medium} signatures needed`), h("p", { class: "attempt-outcome" }, outcome))
    );
  }
  function panel(who, title, rule, refusedWhat, accepted) {
    const a = joint[who];
    const no = joint.refused.find((x) => x.account === who);
    return h(
      "section",
      { class: `joint-panel joint-${who}`, "aria-labelledby": `joint-${who}-title` },
      h("h3", { id: `joint-${who}-title` }, title),
      h("p", { class: "joint-rule" }, rule),
      h("p", { class: "joint-account" }, "Read its signers and thresholds: ", account(a.account, "account"), ", set in ", tx(a.setupTx, void 0, `sets the signers of the ${who}'s account`)),
      h(
        "ul",
        { class: "attempts" },
        no ? attempt(who, JOINT_SIGNERS[who].refused, refusedWhat, [h("span", { class: "tag tag-bad" }, "Refused by the network"), ` with ${no.code}. It entered no ledger.`]) : null,
        attempt(who, JOINT_SIGNERS[who].accepted, accepted.what, [h("span", { class: "tag tag-ok" }, "Accepted"), `: ${accepted.outcome} `, tx(accepted.hash, void 0, accepted.what)])
      )
    );
  }
  function renderJoint() {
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
          hash: w.openTx
        }),
        panel("organisation", `Guardian ${organisation.seat}: two officers to answer`, "An organisation's account with three officers' keys. It needs any two; its own key signs nothing.", "Officer 1 alone approves a warrant.", {
          what: `Officers 1 and 2 approve warrant ${w.id}.`,
          outcome: `guardian ${organisation.seat}'s vote was counted.`,
          hash: w.organisationApproveTx
        })
      ),
      h("p", { class: "attack-foot" }, "A filled dot is a key that signed. Recorded on ", day(joint.recordedAt), ", on ", contractLink2(joint.contract, "an instance made for the run"), "."),
      h(
        "p",
        { class: "joint-separate" },
        "In a second run, on ",
        day(separate.recordedAt),
        " and on ",
        contractLink2(separate.contract, "another instance"),
        ", the requester and the court signed every call the authority made to the contract (register, open, extend, publish) in separate processes, each holding only its own key, passing a file between them. Both processes ran on one computer. The request it opened: ",
        tx(separate.warrant.openTx, void 0, "the requester and the court open a warrant from separate processes"),
        "."
      )
    );
  }
  function renderRequest() {
    const { account: who, from, until } = request.request;
    const when2 = (t) => h("time", { class: "nowrap", datetime: t }, t.replace("T", " ").replace("Z", " UTC"));
    const named2 = request.transfers.list.filter((t) => t.named).length;
    const row2 = (id, what, verdict) => {
      const opened = request.transactions.find((t) => t.what.startsWith(`warrant ${id} opened`));
      return h("li", { class: "attack" }, h("span", { class: "attack-what" }, `Warrant ${id}: ${what}`), h("span", null, verdict), tx(opened.hash, void 0, `opens warrant ${id}`));
    };
    const part = (id) => {
      const n2 = Number(/, (\d+) event/.exec(request.transactions.find((t) => t.what.startsWith(`warrant ${id} opened`)).what)[1]);
      return row2(id, `part ${id} of 2, ${n2} transfer${n2 === 1 ? "" : "s"}.`, h("span", { class: "tag tag-ok" }, "Opened by two guardians"));
    };
    return h(
      "div",
      { class: "register-box" },
      h("p", { class: "request-asked" }, "Asked: every transfer of ", account(who, "one account"), " from ", when2(from), " until ", when2(until), "."),
      h("section", { class: "attack-group", "aria-labelledby": "request-parts" }, h("h3", { id: "request-parts" }, "The request"), h("ul", { class: "attack-list" }, part(1), part(2))),
      h(
        "section",
        { class: "attack-group", "aria-labelledby": "request-short" },
        h("h3", { id: "request-short" }, "One that hid a transfer"),
        h("ul", { class: "attack-list" }, row2(3, "the same question, but its list left one transfer out.", h("span", { class: "tag tag-neutral" }, "Refused by two guardians")))
      ),
      h("p", { class: "attack-foot" }, h("strong", null, `Warrants 1 and 2 together name exactly the ${named2} transfers the network shows for this account in this period`), `, each once. The run made ${request.transfers.count}; the other ${request.transfers.count - named2} were of other accounts or outside the period. Recorded on `, day(request.date), ", on ", contractLink2(request.contract, "an instance made for the run"), ".")
    );
  }
  var xlm = (stroops) => String(Number(stroops) / 1e7);
  var pageLink = (href, label, context) => h("a", { href, rel: "noopener", target: "_blank", ...context ? { "aria-label": `${label}: ${context}` } : {} }, label);
  function renderMachines() {
    const { contract, machines: m } = publicRun;
    const job = (name) => m.run.jobs.find((j) => j.name === name).url;
    const deliveries = (address) => m.transactions.filter((t) => /^deliver(_item)?$/.test(t.fn) && t.source === address);
    const delivery = (address) => deliveries(address).at(-1);
    const answered = m.systems.filter((s2) => delivery(s2.address)).map((s2) => s2.index);
    return h(
      "div",
      { class: "register-box" },
      h("div", { class: "machine-head", "aria-hidden": "true" }, h("span", null, "Machine"), h("span", null, "Account it made"), h("span", null, `Warrant ${m.warrant}`), h("span", null, "Job log")),
      h(
        "ul",
        { class: "machine-list" },
        m.systems.map((s2) => {
          const [system, image] = s2.os.split(" image ");
          const sent = delivery(s2.address);
          return h(
            "li",
            { class: "machine" },
            h("div", null, h("h3", null, system), h("p", { class: "machine-image" }, `Guardian ${s2.index}${image ? `, image ${image}` : ""}`)),
            h("p", { class: "machine-account" }, account(s2.address)),
            h("p", { class: "machine-answer" }, sent ? [h("span", { class: "tag tag-ok" }, "Approved and delivered"), " ", tx(sent.hash, void 0, `guardian ${s2.index} completes its delivery`), sent.fn === "deliver_item" ? h("span", { class: "machine-image" }, ` last of its ${deliveries(s2.address).length} parts, each verified by the contract when posted`) : null] : "Did not answer: two of three are enough"),
            h("p", { class: "machine-log" }, pageLink(job(`guardian ${s2.index}`), "Job log", `guardian ${s2.index}, ${system}`))
          );
        })
      ),
      h(
        "p",
        { class: "machine-opened" },
        `With the parts of guardians ${answered.join(" and ")} the authority opened ${xlm(m.opened.amount)} XLM. The sender's own wallet says it sent ${xlm(m.opened.walletAmount)} XLM. `,
        pageLink(explorerTx2(m.opened.transfer), "The transfer", "the confidential transfer the warrant names"),
        " on chain shows no amount."
      ),
      h("p", { class: "attack-foot" }, "Run on ", day(m.finishedAt), ", on ", contractLink2(contract, "an instance made for the run"), ". On GitHub: ", pageLink(m.run.url, "the whole run"), ", ", pageLink(job("coordinator and authority"), "the coordinator and authority's log"), " and ", pageLink(job("verify"), "the check that followed"), ".")
    );
  }

  // vendor/confidential-sdk/dist/witness/common.js
  function fieldIn(x) {
    return toHex32(x);
  }
  function pointIn(prefix, p) {
    const { x, y } = pointCoords(p);
    return { [`${prefix}_x`]: toHex32(x), [`${prefix}_y`]: toHex32(y) };
  }

  // vendor/confidential-sdk/dist/witness/transfer.js
  function buildTransferWitness(p) {
    const { keys, v, r, amount, pvkB, kAudR, kAudS } = p;
    if (amount < 0n)
      throw new Error("transfer amount must be non-negative");
    const vNew = v - amount;
    if (vNew < 0n)
      throw new Error("transfer amount exceeds spendable balance");
    const sigma = p.sigma ?? randomScalar();
    const rE = p.rE ?? deriveEphemeralRE(keys.vk, sigma);
    const cSpend = commit(v, r);
    const rNew = deriveSpendR(keys.vk, sigma);
    const cSpendNew = commit(vNew, rNew);
    const bTilde = encryptBalance(vNew, keys.vk, sigma);
    const rePoint = scalarMul(rE, H);
    const sX = ecdh(rE, pvkB);
    const rTransfer = deriveTransferBlind(sX, sigma);
    const cTransfer = commit(amount, rTransfer);
    const vTilde = encryptAmount(amount, sX, sigma);
    const sArX = ecdh(rE, kAudR);
    const mR = spongeSqueeze2(DOMAIN.AUDITOR_RECIPIENT, sArX, sigma);
    const vAudR = frAdd(amount, mR[0]);
    const rAudR = frAdd(rTransfer, mR[1]);
    const sAsX = ecdh(rE, kAudS);
    const { vAudS, bAudS, rAudS } = encryptAuditorSender(sAsX, sigma, { amount, vNew, rNew });
    const inputs = {
      sk: fieldIn(keys.sk),
      v: fieldIn(v),
      r: fieldIn(r),
      v_transfer: fieldIn(amount),
      r_e: fieldIn(rE),
      ...pointIn("c_spend", cSpend),
      ...pointIn("y", keys.Y),
      ...pointIn("pvk_b", pvkB),
      addr_f: fieldIn(keys.addrF),
      ...pointIn("k_aud_r", kAudR),
      ...pointIn("k_aud_s", kAudS),
      ...pointIn("c_spend_new", cSpendNew),
      ...pointIn("c_transfer", cTransfer),
      ...pointIn("r_e", rePoint),
      v_tilde: fieldIn(vTilde),
      b_tilde: fieldIn(bTilde),
      sigma: fieldIn(sigma),
      v_tilde_aud_r: fieldIn(vAudR),
      r_tilde_aud_r: fieldIn(rAudR),
      v_tilde_aud_s: fieldIn(vAudS),
      b_tilde_aud_s: fieldIn(bAudS),
      r_tilde_aud_s: fieldIn(rAudS)
    };
    return {
      inputs,
      payload: {
        cSpendNew,
        cTransfer,
        rE: rePoint,
        vTilde,
        bTilde,
        sigma,
        vAudR,
        rAudR,
        vAudS,
        bAudS,
        rAudS
      },
      next: { v: vNew, r: rNew, cSpend: cSpendNew },
      recipientView: { vTransfer: amount, rTransfer, cTransfer },
      rEScalar: rE
    };
  }

  // site/src/trial.ts
  var GUARDIANS = [1, 2, 3];
  var THRESHOLD = 2;
  function newTrial(movements, verify = verifyDelivery) {
    const instance2 = crypto.getRandomValues(new Uint8Array(64));
    const params = { n: GUARDIANS.length, t: THRESHOLD, ctx: instance2 };
    const dealings = GUARDIANS.map((j) => deal(j, params));
    const pub = dealings.map(publicPart);
    const shares2 = new Map(GUARDIANS.map((i) => [i, finalShare(i, params, pub, new Map(dealings.map((d2) => [d2.dealer, d2.shares.get(i)])))]));
    const K = groupKey(pub);
    const a = secureScalar();
    const A = mul(a, H);
    const events = movements.map((m, i) => {
      const w = buildTransferWitness({ keys: generateKeys(randomScalar()), v: m.before, r: randomScalar(), amount: m.amount, pvkB: generateKeys(randomScalar()).PVK, kAudR: K, kAudS: K }).payload;
      const txHash = crypto.getRandomValues(new Uint8Array(32));
      return {
        event: { type: "transfer", ledger: 0, txHash: "", cursor: "", from: m.from, to: m.to, rE: w.rE, vTilde: w.vTilde, sigma: w.sigma, bTilde: w.bTilde, vAudR: w.vAudR, rAudR: w.rAudR, vAudS: w.vAudS, bAudS: w.bAudS, rAudS: w.rAudS },
        cTransfer: w.cTransfer,
        ref: { txHash, eventIndex: i }
      };
    });
    let named2 = null;
    const parts = /* @__PURE__ */ new Map();
    const turn = (g) => {
      const share = shares2.get(g);
      if (share === void 0) throw new Error(`no guardian ${g}`);
      if (named2 === null) throw new Error("no warrant to deliver on");
      if (parts.has(g)) throw new Error(`guardian ${g} already delivered`);
      const e = events[named2];
      return { share, named: named2, rE: e.event.rE, ctx: deliveryCtx(instance2, 1, e.ref, pointToBytes(e.event.rE)) };
    };
    const checks2 = (g, part, rE, ctx) => verify(part, verificationKey(g, pub), rE, A, ctx);
    return {
      transfers: events.map((e) => ({ from: e.event.from, to: e.event.to, sealed: toHex32(e.event.vAudS).replace(/^0x/, "") })),
      name(i) {
        if (named2 !== null) throw new Error("the warrant already names a transfer");
        if (!events[i]) throw new Error(`no transfer ${i}`);
        named2 = i;
      },
      named: () => named2,
      deliver(g) {
        const { share, rE, ctx } = turn(g);
        const sealed = deliverPartial(g, share, rE, A, ctx);
        if (!checks2(g, sealed, rE, ctx)) return false;
        parts.set(g, openDelivery(a, sealed));
        return true;
      },
      cheat(g, how) {
        const { share, named: target, rE, ctx } = turn(g);
        if (how === "invented") return { accepted: checks2(g, deliverPartial(g, secureScalar(), rE, A, ctx), rE, ctx), madeFor: null };
        const other = target === 0 ? 1 : 0;
        const otherRE = events[other].event.rE;
        const part = deliverPartial(g, share, otherRE, A, ctx);
        if (!checks2(g, part, otherRE, ctx)) throw new Error(`the part made for transfer ${other} does not check there`);
        return { accepted: checks2(g, part, rE, ctx), madeFor: other };
      },
      delivered: () => [...parts.keys()],
      attempt(i) {
        const e = events[i];
        if (!e || parts.size === 0) return { ok: false };
        const used = [...parts.keys()].slice(0, THRESHOLD);
        const lambda = lagrangeAtZero(used);
        const S = used.reduce((acc, g) => acc.add(mul(lambda.get(g), parts.get(g))), IDENTITY);
        const o = openTransfer(S, e.event);
        return o.channelsAgree && opensCommitment(o.amount, o.rTransfer, e.cTransfer) ? { ok: true, amount: o.amount, balance: o.senderBalance } : { ok: false };
      }
    };
  }

  // site/src/trial-view.ts
  var PEOPLE = [["Ana", "Bruno"], ["Clara", "Davi"], ["Elisa", "Fabio"], ["Gil", "Helena"]];
  var WHO = { 1: "Law firm", 2: "Audit firm", 3: "University lab" };
  var UNIT = 10000000n;
  function randomMovements() {
    const pick = (max) => BigInt(crypto.getRandomValues(new Uint32Array(1))[0] % max);
    return PEOPLE.map(([from, to]) => {
      const amount = (1000n + pick(5e5)) * (UNIT / 100n);
      return { from, to, amount, before: amount + (1000n + pick(9e5)) * (UNIT / 100n) };
    });
  }
  function shares(x) {
    const whole = (x / UNIT).toString().replace(/\B(?=(\d{3})+$)/g, ",");
    return `${whole}.${(x % UNIT).toString().padStart(7, "0").replace(/0{1,5}$/, "")}`;
  }
  var onChain = () => {
    const { contract, id, guardians: guardians2 } = REAL_WARRANT;
    return h("p", { class: "try-real" }, `This was a rehearsal. On the testnet, guardians ${guardians2.join(" and ")} of the reference instance, two of the three people who hold its key, each delivered a part, and those parts opened one transfer: `, h("a", { href: `#w-${contract}-${id}` }, h("span", { class: "nowrap" }, `see warrant ${id}`)), ".");
  };
  var REFUSED = RUNS.find((r) => r.refusedCase).contract;
  var cheatAnswer = (g, named2, a) => {
    if (a.accepted) return h("p", null, h("strong", null, "Accepted."), " The check let this wrong part through, which should never happen: please report it. The page did not keep the part.");
    return [
      h(
        "p",
        null,
        h("strong", null, "Refused."),
        a.madeFor === null ? ` Guardian ${g} made this part from a random number, not from its share, so the proof does not match guardian ${g}'s public key.` : ` Guardian ${g} sent its true part for transfer ${a.madeFor + 1}. The proof holds for that transfer, not for transfer ${named2 + 1}, the one the warrant names.`,
        ` Nothing was kept, and guardian ${g} can still approve.`
      ),
      h("p", null, "Your browser ran this check. On a checked warrant, the contract runs its own when a guardian posts a part: ", h("a", { href: `#refused-${REFUSED}` }, "see it refuse one on the testnet"), ".")
    ];
  };
  function mountTrial(body, make = () => newTrial(randomMovements()), defer = (f) => f()) {
    let trial;
    let opened = { ok: false };
    let others = null;
    let cheated = null;
    const start = (focus) => {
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
    const act = (f) => () => {
      cheated = null;
      f();
      draw(true);
    };
    const row2 = (t, i) => {
      const named2 = trial.named();
      const result = named2 === i ? opened : others?.get(i);
      const amount = result?.ok ? h("strong", { class: "try-open" }, shares(result.amount)) : result && others ? h("span", { class: "try-still" }, "Still closed") : h("span", { class: "try-sealed mono", title: "The encrypted amount" }, `${t.sealed.slice(0, 12)}...`);
      return h(
        "li",
        { class: `try-row${named2 === i ? " is-named" : ""}` },
        h("span", { class: "try-no" }, i + 1),
        h("span", { class: "try-who" }, `${t.from} to ${t.to}`),
        h("span", { class: "try-amount" }, amount),
        h("span", { class: "try-pick" }, named2 === null ? h("button", { type: "button", class: "btn", "aria-label": `Name transfer ${i + 1}, ${t.from} to ${t.to}, in the warrant`, onclick: act(() => trial.name(i)) }, "Name it") : named2 === i ? "Named in the warrant" : null)
      );
    };
    const seal = () => {
      const done = trial.delivered();
      const parts = [1, 2, 3].map((g) => {
        const name = `Guardian ${g}`;
        if (done.includes(g)) return { look: "filled", lines: [name, "part delivered"] };
        return opened.ok ? { look: "hollow", lines: [name, "not needed"] } : { look: "waiting", lines: [name, trial.named() === null ? "holds a share" : "no part yet"] };
      });
      return drawSeal("try-seal", `${done.length} of the 2 parts needed have been delivered.`, parts, false, "seal-still");
    };
    const cheats = (named2) => {
      const g = [1, 2, 3].find((i) => !trial.delivered().includes(i));
      const button = (how, label) => h("button", { type: "button", class: "btn btn-quiet", onclick: act(() => {
        const a = trial.cheat(g, how);
        cheated = h("div", { class: `try-answer${a.accepted ? "" : " is-refused"}`, tabindex: "-1" }, cheatAnswer(g, named2, a));
      }) }, label);
      return h(
        "div",
        { class: "try-cheat" },
        h("h4", null, "Or try to cheat"),
        h("p", null, `As guardian ${g}, send a wrong part. It goes through the same check as an honest one.`),
        h("div", { class: "try-actions" }, button("other", "Send the part of another transfer"), button("invented", "Make a part up")),
        cheated
      );
    };
    const guide = () => {
      const named2 = trial.named();
      if (named2 === null) {
        return [h("h3", null, "Step 1 of 3: you are the court"), h("p", null, "Name one transfer. The public sees who paid whom, never the amount: the grey code is the amount, encrypted.")];
      }
      const done = trial.delivered();
      if (!opened.ok) {
        return [
          h("h3", null, "Step 2 of 3: you are the guardians"),
          done.length === 0 ? h("p", null, `The warrant names transfer ${named2 + 1}. Each guardian holds one share of the key. Approve as any two.`) : h("p", null, `Guardian ${done[0]}'s part arrived and its proof checks. Alone it opens nothing: the page just tried, and the result does not match the transfer. Approve as one more.`),
          h(
            "div",
            { class: "try-actions try-votes" },
            [1, 2, 3].map(
              (g) => h(
                "button",
                { type: "button", class: "btn", disabled: done.includes(g), "aria-label": `Approve as guardian ${g}, the ${WHO[g].toLowerCase()}`, onclick: act(() => {
                  if (trial.deliver(g)) opened = trial.attempt(named2);
                }) },
                done.includes(g) ? "Approved" : "Approve",
                h("small", null, `Guardian ${g}, ${WHO[g].toLowerCase()}`)
              )
            )
          ),
          cheats(named2)
        ];
      }
      const t = trial.transfers[named2];
      const again = h("button", { type: "button", class: others ? "btn" : "btn btn-quiet", onclick: () => start(true) }, "Start again with new amounts");
      const result = h("p", null, `Transfer ${named2 + 1} is open: `, h("strong", null, `${shares(opened.amount)} shares`), `, and ${t.from}'s balance right after it, ${shares(opened.balance)}. The amount matches the commitment inside the transfer.`);
      if (!others) {
        return [
          h("h3", null, "Step 3 of 3: the court has its answer"),
          result,
          onChain(),
          h(
            "div",
            { class: "try-actions" },
            h("button", { type: "button", class: "btn", onclick: act(() => {
              others = new Map(trial.transfers.map((_, i) => [i, trial.attempt(i)]).filter(([i]) => i !== named2));
            }) }, "Try the other transfers with the same two parts"),
            again
          )
        ];
      }
      return [
        h("h3", null, "The others stay closed"),
        result,
        h("p", null, "The page tried the same two parts on the other three, and none matched. A part works for one transfer only."),
        h("p", null, "Two guardians who agree to cheat could make parts for the others: no 2 of 3 key prevents that. On the chain, a published delivery that goes beyond its warrant is ", h("a", { href: "#docket" }, "recorded as a violation"), "."),
        onChain(),
        h("div", { class: "try-actions" }, again)
      ];
    };
    const draw = (focus) => {
      const steps = h("div", { class: "try-guide", role: "status", tabindex: "-1" }, guide());
      replace(
        body,
        h(
          "div",
          { class: "try-grid" },
          h("ol", { class: "try-list", "aria-label": "Four made-up transfers of a fund's shares" }, trial.transfers.map(row2)),
          h("div", { class: "try-desk" }, seal(), steps)
        )
      );
      if (focus) {
        const news = cheated ?? steps;
        news.focus?.({ preventScroll: true });
        news.scrollIntoView?.({ block: "nearest" });
      }
    };
    start(false);
  }

  // site/src/main.ts
  var LIMITS = { request: 1e4, first: 3e4, instance: 45e3, all: 12e4 };
  function sourcesOf(archived, live) {
    const a = new Set(archived ? eventsOf(archived).map(eventIdentity) : []);
    const l = new Set(live ? eventsOf(live).map(eventIdentity) : []);
    const out = /* @__PURE__ */ new Map();
    for (const k of a) out.set(k, l.has(k) ? "both" : "archive");
    for (const k of l) if (!a.has(k)) out.set(k, "live");
    return out;
  }
  function referenceOptions(file) {
    const guardians2 = (v) => namedGuardians(v);
    return {
      ...typeof file.registry === "string" ? { registry: file.registry } : {},
      ...typeof file.auditorId === "number" ? { auditorId: file.auditorId } : {},
      ...typeof file.token === "string" ? { token: file.token } : {},
      ...Array.isArray(file.guardians) ? { guardians: guardians2(file.guardians) } : {},
      ...Array.isArray(file.previousGuardians) ? { previousGuardians: guardians2(file.previousGuardians) } : {},
      ...file.labels ? { labels: file.labels } : {},
      ...file.documents ? { documents: file.documents } : {},
      ...file.sealedDocuments ? { sealedDocuments: file.sealedDocuments } : {},
      ...file.publishedDocuments ? { publishedDocuments: file.publishedDocuments } : {}
    };
  }
  function readOptions(run) {
    return {
      ...run?.token ? { token: run.token } : {},
      ...run?.labels ? { labels: run.labels } : {},
      ...run?.documents ? { documents: run.documents } : {},
      ...run?.sealedDocuments ? { sealedDocuments: run.sealedDocuments } : {},
      ...run?.publishedDocuments ? { publishedDocuments: run.publishedDocuments } : {}
    };
  }
  function viewOptions(pins, opts) {
    return {
      pins,
      ...opts.labels ? { labels: opts.labels } : {},
      ...opts.documents ? { documents: opts.documents } : {},
      ...opts.sealedDocuments ? { sealedDocuments: opts.sealedDocuments } : {},
      ...opts.publishedDocuments ? { publishedDocuments: opts.publishedDocuments } : {}
    };
  }
  function boot(o) {
    useDocument(o.document);
    const limits = { ...LIMITS, ...o.limits };
    const defer = o.defer ?? ((f) => setTimeout(f, 0));
    let archive = null;
    let archiveError = null;
    try {
      archive = o.archive === void 0 ? null : parseArchive(o.archive);
    } catch (err) {
      archiveError = err instanceof Error ? err.message : String(err);
    }
    const pins = [...PAGE_PINS];
    let referenceFile = archive?.reference.file ?? null;
    const runs = runsOf(archive?.people, pins);
    const people = runs.some((r) => r.people) ? archive?.people : void 0;
    const runOf = (contract) => runs.find((r) => r.contract === contract);
    const readOptionsFor = (role, contract, file) => role === "reference" && file ? referenceOptions(file) : people?.record.contract === contract ? referenceOptions(people.file) : readOptions(runOf(contract));
    const entries2 = [];
    const makeEntry = (role, contract, archived) => {
      const run = runOf(contract) ?? null;
      if (!archived) return null;
      const opts = readOptionsFor(role, contract, referenceFile);
      return {
        contract,
        role,
        run,
        archived,
        live: null,
        liveError: null,
        comparison: null,
        view: instanceView(archived, viewOptions(pins, opts)),
        sources: sourcesOf(archived, null),
        report: null,
        recheck: null,
        recheckTransfersFromArchive: false,
        recheckRunning: false
      };
    };
    if (archive?.reference.record) {
      const e = makeEntry("reference", archive.reference.record.contract, archive.reference.record);
      if (e) entries2.push(e);
    }
    for (const run of runs) {
      const e = makeEntry("demo", run.contract, (run.people ? people?.record : archive?.records[run.contract]) ?? null);
      if (e) entries2.push(e);
    }
    let live = o.offline || !o.fetch ? { state: "off", reason: o.fetch ? "not read (the page was opened with ?offline). Showing the archive." : "this browser offers no fetch. Showing the archive." } : { state: "reading", detail: "starting" };
    const el = (id) => o.document.getElementById(id);
    const ordered = () => caseOrder(entries2, RUNS[0]?.contract ?? null);
    const hashNow = () => o.hash ? o.hash() : /#.*$/.exec(o.href)?.[0] ?? "";
    const reveal = () => {
      let id = hashNow().replace(/^#/, "");
      try {
        id = decodeURIComponent(id);
      } catch {
      }
      const target = id ? el(id) : null;
      if (!target) return null;
      const isDetails = (n2) => n2.tagName?.toLowerCase() === "details";
      for (let n2 = target; n2; n2 = n2.parentNode) if (isDetails(n2)) n2.setAttribute("open", "");
      for (const c of Array.from(target.childNodes)) if (isDetails(c)) c.setAttribute("open", "");
      return target;
    };
    const renderCaseOf = (e) => {
      const old = el(`case-${e.contract}`);
      const fresh = renderCase(e, archive, ordered().indexOf(e) + 1);
      if (old?.parentNode) old.parentNode.replaceChild(fresh, old);
      reveal();
    };
    let holder = null;
    let drawn = false;
    const renderAll = () => {
      const state = entries2.some((e) => e.role === "reference") ? "shown" : referenceFile && typeof referenceFile.contract !== "string" ? "not deployed" : "not loaded";
      const sources = el("sources");
      if (sources) replace(sources, renderSources(archive, live), archiveError ? `The archive could not be read: ${archiveError}.` : null);
      const summary = el("summary");
      if (summary) replace(summary, registerLine(entries2));
      const casesLine = el("cases-line");
      if (casesLine) replace(casesLine, caseLine(entries2, state));
      const people2 = el("people");
      if (people2) replace(people2, renderPeople(entries2, archive));
      const title = el("reference-title");
      if (title) replace(title, heroTitle(entries2));
      const reference = el("reference-body");
      if (reference) {
        if (drawn) reference.setAttribute("class", "seal-still");
        replace(reference, renderHero(entries2, archive, state));
      }
      drawn = true;
      const docket = el("docket-body");
      if (docket) replace(docket, renderDocket(entries2, archive));
      const index = el("case-index");
      if (index) replace(index, renderCaseIndex(ordered()));
      const cases = el("cases");
      if (cases) replace(cases, ordered().map((e, i) => renderCase(e, archive, i + 1)));
      holder?.refresh();
      reveal();
    };
    const checkEntry = (e, make) => new Promise((resolve) => {
      defer(() => {
        try {
          e.report = make();
        } catch (err) {
          e.report = null;
          e.liveError = e.liveError ?? `the recheck stopped: ${err instanceof Error ? err.message : String(err)}`;
        }
        try {
          e.recheck = e.report ? recheckOf(e.report) : null;
          e.recheckTransfersFromArchive = Boolean(e.report?.live && countOf(e.report).archive.made > 0);
          e.recheckRunning = false;
          renderCaseOf(e);
        } finally {
          resolve();
        }
      });
    });
    const recordedChecks = async () => {
      const todo = entries2.filter((e) => e.archived?.snapshot);
      for (const e of todo) e.recheckRunning = true;
      for (const e of todo) renderCaseOf(e);
      for (const e of todo) await checkEntry(e, () => recordedCheck(e.archived, pins));
    };
    const displayedRecords = /* @__PURE__ */ new Map();
    const displayed = (e) => displayedRecords.get(e.contract) ?? e.archived;
    const rereading = /* @__PURE__ */ new Set();
    const demoResult = (contract) => {
      const e = entries2.find((x) => x.contract === contract);
      const name = runOf(contract)?.name ?? contract;
      if (e?.report) return { name, contract, report: e.report, ...e.liveError ? { why: `could not be read just now (${e.liveError})`, ...rereading.has(contract) ? { again: true } : {} } : {} };
      const format = e ? displayed(e)?.format : void 0;
      const why = format === "older" ? "an older build, whose state has other shapes than these checks read; the case file shows its trail" : e?.liveError ?? (e ? "its state could not be read" : "the archive did not load and the testnet was not read");
      return { name, contract, report: null, why };
    };
    const allDemos = () => check?.demos(runs.map((r) => demoResult(r.contract)), runs.length, true);
    const attacksBody = el("attacks-body");
    if (attacksBody) replace(attacksBody, renderAttacks());
    const jointBody = el("joint-body");
    if (jointBody) replace(jointBody, renderJoint());
    const requestBody = el("request-body");
    if (requestBody) replace(requestBody, renderRequest());
    const machinesBody = el("machines-body");
    if (machinesBody) replace(machinesBody, renderMachines());
    renderAll();
    const holderBody = el("holder-body");
    if (holderBody) holder = mountHolder(holderBody, { entries: ordered, record: displayed, archive });
    const inspectBody = el("inspect-body");
    const { fetch: ownFetch } = o;
    if (inspectBody) mountInspect(inspectBody, o.offline || !ownFetch ? null : () => withDeadline(makeRpc({ fetch: ownFetch, attempts: 3, timeoutMs: limits.request, ...o.sleep ? { sleep: o.sleep } : {} }), limits.instance));
    const referenceReady = (async () => {
      if (o.offline || !o.fetch || !/^https?:/.test(o.href)) return;
      try {
        const inRepository = /\/site\/[^/]*$/.test(new URL(o.href).pathname);
        const get = async (f) => {
          const res = await f(new URL(inRepository ? "../reference/testnet.json" : "reference/testnet.json", o.href).toString());
          return res.ok ? await res.json() : null;
        };
        referenceFile = await within(get(o.fetch), limits.request, () => new Error("reference/testnet.json did not arrive")) ?? referenceFile;
      } catch {
      }
    })();
    let check = null;
    let answered = false;
    const checkBody = el("check-body");
    if (checkBody) {
      const recorded = () => archive?.reference.record && archive.reference.record.contract === referenceFile?.contract ? archive.reference.record : null;
      check = mountCheck(checkBody, {
        run: async (onAnswer) => {
          answered = false;
          if (o.offline) throw new Error("The page was opened with ?offline");
          if (!o.fetch) throw new Error("This browser offers no fetch");
          await referenceReady;
          if (!referenceFile || typeof referenceFile.contract !== "string") throw new Error("The reference instance's file, reference/testnet.json, did not load");
          const rpc = withDeadline(makeRpc({ fetch: o.fetch, attempts: 3, timeoutMs: limits.request, ...o.sleep ? { sleep: o.sleep } : {} }), limits.first);
          return liveCheck({ rpc, contract: referenceFile.contract, options: referenceOptions(referenceFile), archived: recorded(), pins, onAnswer: (n2) => (answered = true, onAnswer(n2)) });
        },
        recorded: () => recordedCheck(recorded(), pins),
        ...o.fetch && !o.offline ? { pressed: () => void (page.done = page.done.then(tryAgain)) } : {}
      });
      if (live.state === "reading") check.demos([], runs.length, false);
    }
    const page = { entries: entries2, live, archive, done: Promise.resolve(), checked: () => check?.settled() ?? Promise.resolve(), reveal };
    const goLive = async (fetchImpl) => {
      const silent = !answered;
      const retry = rereading.size > 0;
      const rpc = onceEach(withDeadline(makeRpc({ fetch: fetchImpl, attempts: 3, timeoutMs: limits.request, ...o.sleep ? { sleep: o.sleep } : {} }), limits.all));
      const refContract = typeof referenceFile?.contract === "string" ? referenceFile.contract : null;
      const items = [...refContract ? [{ role: "reference", contract: refContract }] : [], ...runs.map((r) => ({ role: "demo", contract: r.contract }))].filter((i) => !retry || rereading.has(i.contract));
      const firstLedgers = entries2.filter((e) => items.some((i) => i.contract === e.contract)).map((e) => e.archived ? eventsOf(e.archived)[0]?.ledger : void 0).filter((x) => x !== void 0);
      live = { state: "reading", detail: `${items.length} instance(s)` };
      renderAll();
      const used = new Map(items.map((i) => [i.contract, /* @__PURE__ */ new Set()]));
      const settled = [];
      let checking = Promise.resolve();
      const arrived = (item, got) => {
        let e = entries2.find((x) => x.contract === item.contract);
        if (got instanceof Error) {
          if (e) e.liveError = got.message;
        } else {
          const opts = readOptionsFor(item.role, item.contract, referenceFile);
          if (!e) {
            e = { contract: item.contract, role: item.role, run: runOf(item.contract) ?? null, archived: null, live: null, liveError: null, comparison: null, view: instanceView(got, viewOptions(pins, opts)), sources: /* @__PURE__ */ new Map(), report: null, recheck: null, recheckTransfersFromArchive: false, recheckRunning: false };
            if (item.role === "reference") entries2.unshift(e);
            else entries2.push(e);
          }
          e.live = got;
          e.liveError = null;
          const shown = e.archived ? mergeRecord(e.archived, got).record : got;
          displayedRecords.set(e.contract, shown);
          e.comparison = e.archived ? compareRecords(e.archived, got) : null;
          e.view = instanceView(shown, viewOptions(pins, opts));
          e.sources = sourcesOf(e.archived, got);
        }
        const entry = e;
        const access = !(got instanceof Error) && got.snapshot ? accessLines(withDeadline(rpc, limits.instance), item.contract, pins) : Promise.resolve([]);
        checking = checking.then(async () => {
          const roles = await access;
          if (entry && !(got instanceof Error)) await checkEntry(entry, () => readCheck(displayed(entry), got, used.get(item.contract), pins, roles));
          rereading.delete(item.contract);
          if (item.role !== "demo") return;
          if (retry) return allDemos();
          settled.push(demoResult(item.contract));
          if (settled.length < runs.length) check?.demos(settled, runs.length, false);
        });
      };
      void (async () => {
        for (const i of items) {
          const s2 = entries2.find((e) => e.contract === i.contract)?.archived?.snapshot;
          if (s2) await Promise.all([askAhead(rpc, s2, readOptionsFor(i.role, i.contract, referenceFile)), askRegistryAhead(rpc, s2.registry)]);
        }
      })();
      const { records, scan } = await readInstances(
        rpc,
        items.map((i) => {
          const opts = readOptionsFor(i.role, i.contract, referenceFile);
          const kept = entries2.find((e) => e.contract === i.contract)?.archived?.snapshot;
          const start = () => {
            const own2 = withDeadline(rpc, limits.instance);
            return { rpc: own2, options: { ...opts, ...opts.token ? { transfers: transferSource(own2, opts.token, kept?.token === opts.token ? kept.transfers : [], (k) => used.get(i.contract).add(k)) } : {} } };
          };
          return { contract: i.contract, start };
        }),
        firstLedgers.length ? Math.min(...firstLedgers) : null,
        3,
        (contract, got) => arrived(items.find((i) => i.contract === contract), got),
        // The scan comes before every instance: a testnet that gave the first line no answer gets one more request's time, not the full wait again.
        withDeadline(rpc, silent ? limits.request : limits.first)
      ).catch(async (err) => {
        await checking;
        for (const i of items) {
          const e = entries2.find((x) => x.contract === i.contract);
          if (e) e.liveError ??= err instanceof Error ? err.message : String(err);
        }
        throw err;
      });
      await checking;
      live = { state: "done", ledger: scan.to, at: records[0]?.readAt.iso ?? (/* @__PURE__ */ new Date()).toISOString() };
      page.live = live;
      renderAll();
      allDemos();
    };
    const failed = (err) => {
      live = { state: "failed", error: err instanceof Error ? err.message : String(err) };
      page.live = live;
      renderAll();
    };
    const tryAgain = async () => {
      await check?.settled();
      for (const e of entries2) if (e.liveError) rereading.add(e.contract);
      if (rereading.size === 0 || !o.fetch) return;
      allDemos();
      try {
        await goLive(o.fetch);
      } catch (err) {
        failed(err);
      }
      rereading.clear();
      allDemos();
    };
    const first = check?.start();
    page.done = (async () => {
      await Promise.all([first, referenceReady]);
      await recordedChecks();
      if (live.state === "reading" && o.fetch) {
        try {
          await goLive(o.fetch);
          return;
        } catch (err) {
          failed(err);
        }
      }
      allDemos();
    })();
    return page;
  }
  if (typeof window !== "undefined" && typeof document !== "undefined" && document.getElementById("cases")) {
    const offline = /[?&]offline\b/.test(window.location.search);
    const page = boot({
      document,
      archive: window.WARRANT_ARCHIVE,
      href: window.location.href,
      fetch: typeof window.fetch === "function" ? window.fetch.bind(window) : void 0,
      offline,
      // A message, not a timer: browsers hold back the timers of a tab that is not in front.
      defer: (f) => {
        const c = new MessageChannel();
        c.port1.onmessage = () => (c.port1.close(), f());
        c.port2.postMessage(null);
      },
      hash: () => window.location.hash
    });
    window.warrantPage = page;
    const tryBody = document.getElementById("try-body");
    if (tryBody) {
      const mount = () => mountTrial(tryBody, void 0, (f) => void setTimeout(f, 50));
      if (typeof IntersectionObserver === "function") {
        const seen = new IntersectionObserver((es) => {
          if (!es.some((x) => x.isIntersecting)) return;
          seen.disconnect();
          mount();
        }, { rootMargin: "300px" });
        seen.observe(tryBody);
      } else mount();
    }
    let held = null;
    let reading = true;
    const show = () => {
      const target = page.reveal();
      target?.scrollIntoView();
      return target;
    };
    const onResize = (f) => {
      if (typeof ResizeObserver !== "function") return () => {
      };
      const seen = new ResizeObserver(f);
      seen.observe(document.body);
      return () => seen.disconnect();
    };
    const go = () => {
      held?.stop();
      if (reading) held = hold({ events: window, scrollY: () => window.scrollY, show, onResize });
      else show();
    };
    window.addEventListener("hashchange", go);
    document.addEventListener("click", (ev) => {
      const a = ev.target?.closest?.("a[href^='#']");
      if (a && a.getAttribute("href") === window.location.hash) setTimeout(go, 0);
    });
    if (window.location.hash) go();
    void page.done.finally(() => {
      reading = false;
      held?.end();
    });
  }
})();
