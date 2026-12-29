# Testnet evidence, run by run

The README shows the current state of Countersign. This page keeps every recorded
testnet run, oldest first, with a stellar.expert link for each transaction. A
repository test (`npm run test:repo`) checks that every transaction hash and
contract address cited here was written down by a run, in `gate/`,
`contracts/warrant/evidence/`, `fixtures/demo/`, `reference/joint-testnet.json`,
`reference/machines-testnet.json` or `reference/machines-testnet-sealed.json`.

If you check only five things (a clone and `npm ci`; the commands read the testnet and send nothing):

| Check | What it shows |
|---|---|
| `npm run verify -- --reference` | The instance three people hold: its key, both warrants and the seat that changed hands, recomputed from the chain. No warning is expected since Dec 28, 2026 (section 29) |
| The seat [passes to Sec.Esp](https://stellar.expert/explorer/testnet/tx/7a90aa3757e737237b8bd6d8512a67aa14dee829658e0b61629e7dbb2d6330c1), who then [helps open](https://stellar.expert/explorer/testnet/tx/6bd1df2cfc438ae1ecb41b4d2e966edd02370b83f86c8549c339de3b78368b77) a transfer sent before | The key outlives a change of guardian (section 21) |
| `npm run verify -- --attacks` | 27 attacks the contract refused, each a failed transaction on the testnet (section 24). One warning is expected: that instance's test account can still replace its registry's key |
| `npm run machines -- check` | The run on Linux, macOS and Windows machines, with every part checked as it was posted (section 26) |
| `npm run verify -- --instance reference/three-people.json` | A second instance held by the same three accounts: every part checked as it was posted, and a key only the quorum's contract can write. No warning is expected (section 30) |

The runs a reader is most often sent to, and what each does not prove:

| Run | What it shows | What it does not |
|---|---|---|
| The reference instance, Dec 22 and 23 (sections 18, 19, 21, 22), its registry given up on Dec 28, 2026 (section 29) | Three people made a key on their own computers, opened a transfer twice, and passed a seat to another person with the same key; now only the quorum's contract can replace that key | That the three are independent: the author chose them and two are friends. While they did all that, the author's account was the registry's admin and could have replaced the key ([THREAT_MODEL.md](THREAT_MODEL.md), "Registry admin") |
| The same three people, a second instance, Dec 28 and 29 (section 30) | They made a key on the build with checked deliveries, the operator gave up the registry before any account registered, and two of them opened a warrant, every part checked as posted | That the three are independent, as above. No seat changed hands there. The author ran the operator's, the authority's and the senders' commands |
| The full demo, Dec 20 (section 17) | The whole cycle, with a guardian that cheats and is suspended | Separate operators: one machine |
| 27 attacks on `warrant-dec27`, Dec 28, and 18 of them on `warrant-dec20`, Dec 27 (section 24) | The contract refused each one, as a real transaction | That no other attack works |
| A two-key authority and an organisation's seat, Dec 27 (section 23) | One key of a joint account is not enough | Two real computers |
| A request by account and period, Dec 27 (section 25) | Nothing left out and nothing extra, checked by the guardians and by anyone | Enforcement by the contract, which does not know the request |
| Checked deliveries, Dec 27 (section 27) | The contract refused wrong parts as they were posted, with the transfers still sealed; a false blinded point was caught | That the points are right before the notice date: the guardians check that, not the contract |
| A registry with no admin, Dec 28 (section 28) | After the operator renounced, only the quorum's contract can replace the key; `npm run verify` has no warning | Three people: one script. The reference instance's registry was given up later (section 29); with three people, section 30 |
| Three machines, Dec 27 and 28 (section 26): one run with a checked warrant, an earlier one with sealed deliveries | Three operating systems each made and held one share; in the checked run the contract accepted sixteen parts as they were posted | Three independent people: one script, one company |

Two words used below:

- **Pinned build.** Each Countersign contract build we deployed is recorded in
  [deployments/warrant-wasm.json](../deployments/warrant-wasm.json) under a
  name, with the SHA-256 of its wasm and the commit it was built from, and CI
  rebuilds it from that commit. `warrant-phase2` to `warrant-phase4`,
  `warrant-rfc9591`, `warrant-reshare` and `warrant-dec18` are earlier
  builds; `warrant-dec20` is the one the reference instance and the runs
  of Dec 20 use (sections 17 and 18), and `warrant-dec27`, which new instances get, adds
  checked deliveries to it without superseding it (section 27). Each pin also says
  what it is for: `npm run verify` and the page call a build `ok` only when it
  is for an instance and no later build superseded it (today
  `warrant-dec20` and `warrant-dec27`); every superseded instance build gives a warning that
  names the fixes it lacks, and the gate skeleton and the cost bench fail.
- **Gate runs.** The first testnet runs, on Dec 15, 2026, made by the scripts
  in [examples/gate](../examples/gate/README.md) to check, before building the
  rest, that the idea works on the real OpenZeppelin contracts.

In every run below but sections 15, 18, 19, 21, 22, 26 and 30, the three guardians were three accounts on one machine:
driven by one script in the gate runs and in `npm run demo:pop`, and
separate processes with separate state folders in the guardian command runs
(sections 2, 6, 7, 8, 11 to 14, 16 and 17) and in `npm run demo`; in
sections 23 and 24 one script plays every part, and in sections 25, 27 and 28 one
script starts every command. In section 26 they were three machines of one
company, each running the same script. That shows the protocol, not
separate operators. The fees of these runs are in [COSTS.md](COSTS.md):
`npm run costs` recomputes 112 of their transactions and prices them for the
mainnet, in
[contracts/warrant/evidence/costs-mainnet.json](../contracts/warrant/evidence/costs-mainnet.json).
Sections 15 and 18 are the key ceremonies of the reference instance, on
`warrant-rfc9591` and on `warrant-dec20`, whose three guardians are three
people, each on their own computer; section 19 is the first warrant on that
instance, approved and delivered by two of them from their own computers.
Section 30 is a second instance, of the three people who hold the reference instance since Dec 23.

One mainnet read is not about Countersign: the source of what the README says of
Mandacaru, the author's earlier project, in "Prior work and pre-existing
code". `npm run prior-work-prize` reads GrantFox's escrow for the
Zero-Knowledge & Privacy track of the Latam Caatinga Bounties and the
transaction that released its milestone, checks them and records them in
[contracts/warrant/evidence/prior-work-prize.json](../contracts/warrant/evidence/prior-work-prize.json).

The mainnet facts in the README's "Why now" have their read too:
`npm run market-reads` reads from Horizon the Dec 13 transaction that moved the
pilot's admin account to 2-of-3 signing and the USDC and PYUSD totals, and
records them in
[contracts/warrant/evidence/market-mainnet-dec22.json](../contracts/warrant/evidence/market-mainnet-dec22.json).

## How long the testnet keeps this

The testnet archives contract entries whose rent nobody pays, and the judging comes after the deadline. Some entries of the contracts
recorded here were already archived, and others were due from Dec 29, 2026. So on Dec 28, 2026, from 12:30 to 12:50 UTC, a throwaway account funded by
Friendbot, `GCRPRCRSZAJFHGNZIOGGQNG65PQX4YHDABZWUQNLU2HWGZX3WAVUIZOF`, sent 66 transactions: 8 restored 58 entries already archived, and 58 extended
457 entries, those 58 included, to the network's maximum. Any account can pay for this. It changes how long an entry lives, not what it says: 13
read-only checks (11 with `npm run verify`, 2 with `npm run machines -- check`) printed the same facts before and after.

The extended entries live until about Jun 26, 2027. Of everything the commands in these documents and the page read, the next entry to be archived is due about Mar 15, 2027. Both
dates assume 5 seconds per ledger. Older entries that none of them reads stay archived. Each transaction, with the entries it touched:
[testnet-ttl-dec28.json](../contracts/warrant/evidence/testnet-ttl-dec28.json).

## 1. Dec 15: the gate runs on the OpenZeppelin contracts

Every transaction of these runs, with instruction counts, is listed in
[examples/gate/README.md](../examples/gate/README.md); the raw records are in
`gate/deployments/` and `gate/logs/`.

| What | Evidence |
|---|---|
| The verifier, auditor registry and token, **byte-identical to Remura's mainnet contracts** (wasm fetched from mainnet, SHA-256 equal on both networks; Remura identifies them as OpenZeppelin v0.8.0), deployed by us | Uploads [b9025b11...](https://stellar.expert/explorer/testnet/tx/b9025b1159843734c4638a392a5657fcfb0c72a9b335794092e7262c875c4d07), [5b15b6b1...](https://stellar.expert/explorer/testnet/tx/5b15b6b121fb71fa7f1e1a794e9b8db9fb982587ad4533189e0fe46fcc0dfbb6), [9897bc23...](https://stellar.expert/explorer/testnet/tx/9897bc239915312d2f9d10c1c0e7df1b0cbd7f4ff96290ca2ead98175eff6efc); `npm run gate:mainnet` compares, read-only |
| The confidential-token SDK (`brozorec/stellar-confidential-token-sdk`, a personal repository marked not audited, vendored with its source unchanged) sends a confidential transfer from Node 22 | [807172ff...](https://stellar.expert/explorer/testnet/tx/807172ffc7bf755e09c43a9dfa398e5f71ddc06ba5cee1bb44deac2822996689) |
| A 2-of-3 DKG key written into the unmodified registry by a plain `manager`, and a transfer the SDK encrypted to it, opened by every pair of guardians exactly as `auditTransfer` opens it with the whole key | [4588c259...](https://stellar.expert/explorer/testnet/tx/4588c259098ae0f084147d092f4fb3ba0592d5da0f94d912d7eae186c281def0), [c59f4d0a...](https://stellar.expert/explorer/testnet/tx/c59f4d0a38052b5ba6979608ec4ae25c9d5d21bde565aa2cc0228efc35142e74); tests in `packages/core/test/testnet-vectors.test.ts` |
| Mixed mode: a standing compliance key for an institutional account and the quorum for a retail account, in the same token; each reads only its side | [74d0e4ae...](https://stellar.expert/explorer/testnet/tx/74d0e4aecb9af0ffe3360536191889bebaacb8977de19aac962473426cb3d059) |
| The full Countersign contract, `CAN3VAOH5HXDZZVJRDNJLRWC3G6THOFPAULBQTFYJYUKEGF75KP36TLF`: DKG with every proof of knowledge checked on chain | [b099a806...](https://stellar.expert/explorer/testnet/tx/b099a8061fbbb5356f8b7163fba5b12e8a84235df99436f70a6075d021093077), [3d46d0db...](https://stellar.expert/explorer/testnet/tx/3d46d0db29b9dd1b7524e7c066251cbfa27226de7abf6939fffebfae023dd735), [30d2126e...](https://stellar.expert/explorer/testnet/tx/30d2126eef853154bfd4672ea0fb49e9a7b8e2d84dedea99f37b7670f3017240) |
| The third confirmation computes `K` on chain and writes it into the registry | [6e3f87f9...](https://stellar.expert/explorer/testnet/tx/6e3f87f9c117359587e18b8587a60cff57c967811a64259769f008de6a6ef766) |
| A real confidential transfer under the quorum key | [88208ee2...](https://stellar.expert/explorer/testnet/tx/88208ee2795276fa8c33514e1cff47c041e4cae9316cf0dd67f9e9e1aa945801) |
| An authority registers its key with a proof of possession checked on chain | [b55039b4...](https://stellar.expert/explorer/testnet/tx/b55039b43c15392026524d7c4a0bce078d055467c539991222cef51a1ab2d648) |
| A warrant with a sealed scope, two approvals and two encrypted deliveries; the authority opened the transfer (12.3 XLM, channels agree, matches `C_transfer`) | open [24934096...](https://stellar.expert/explorer/testnet/tx/24934096f2638720dce1cf3ad172f3a6687a9a06c53d96605cb44654fb5b19a0); approve [6fdacbef...](https://stellar.expert/explorer/testnet/tx/6fdacbefa7cfc0291b604c97bab50ecbd5c66bf4e99fb75f4dc98c17078f5164), [6cf00518...](https://stellar.expert/explorer/testnet/tx/6cf00518f441cf0fe8033ec40ce53abfe92cb02fe94fd4640dd88e9b7542007a); deliver [e9ae8009...](https://stellar.expert/explorer/testnet/tx/e9ae8009aaa1c48837fec1d64deb80ddc7184675677b3b995c1ea46380f9bda8), [f63d707e...](https://stellar.expert/explorer/testnet/tx/f63d707ef19211e06095fd3c48a8d18b1fc76bfd0e6328fd43f2860e2031cb07) |
| At the notice date, the scope is revealed and the deliveries published | reveal [92c9407c...](https://stellar.expert/explorer/testnet/tx/92c9407cac89b395d87adc953376606096ca8c48281cab6e0d959de42e91705e); publish [87a65984...](https://stellar.expert/explorer/testnet/tx/87a65984a6cd3af993b9a4f7da802db6b3295fe7bc31c06842eeecdc3f0c68b8), [a802b35d...](https://stellar.expert/explorer/testnet/tx/a802b35d2b23e5b177348440381cb05b9816eb1174a61cb278db0df05196f99f) |
| A second warrant left silent past notice plus grace is recorded `LATE` by anyone | [edb1728a...](https://stellar.expert/explorer/testnet/tx/edb1728af83273a016ecc30468621356f6f55c101093d44429e4916a4b6ba695) |
| Guardian 2 had labelled an item as the scoped transfer but computed it on another event's point: published, it became a `WrongPoint` violation on chain and guardian 2 was suspended | [7c1ef7e8...](https://stellar.expert/explorer/testnet/tx/7c1ef7e8578b58f2b2b158c188746b793444dacaaf921335d1cacf83acb5bc12) |

## 2. Dec 15: the guardian command, three processes

The guardian command (`npm run guardian`) ran the same cycle with each
guardian as a separate process with its own state folder (`WARRANT_HOME`),
against a fresh contract,
`CA5DGMUEXROFKU52SPAPXDVHXDPEBXM6EJW27MWNCZGIHNLB6P5WNFFN` (`npm run test:e2e`,
log in `gate/logs/8-guardian-e2e.log`, every hash in
`gate/deployments/testnet-guardian-e2e.json`):

| What | Evidence |
|---|---|
| Deployed by `npm run operator -- deploy` from three guardian cards | [361d050f...](https://stellar.expert/explorer/testnet/tx/361d050fdbef53f78af0095913c58dfdbca9c636dcf4979a98a94c7c61faa24d) |
| Three guardian processes ran the DKG; the third confirmation wrote the group key into the registry (`get_key(5)` returns it) | [f491c153...](https://stellar.expert/explorer/testnet/tx/f491c153ebc2338b5ced823d7ff2769f42a55324d7c0d314022434d6848a1d26) |
| Warrant 1 approved by two guardians, who then delivered; `npm run authority -- result 1` opened 77,000,000 stroops, equal to `auditTransfer`, matching `C_transfer` | deliver [c30e82fa...](https://stellar.expert/explorer/testnet/tx/c30e82fa3cf9bd8b68f212cf3d5e84c1bfd90e593b99e2749c4383d26e120a02), [9a9f7fea...](https://stellar.expert/explorer/testnet/tx/9a9f7fea100ddd4ae204baf6e0bd682570df9a1049bf2e6c0e8458a3168da7b5) |
| Warrant 1 trail published at the notice date | [d37ad4f3...](https://stellar.expert/explorer/testnet/tx/d37ad4f3e324becdd451cd08857280d0c0cfc3874fe2c18ff563722408602cb8) |
| Warrant 2 left silent and flagged `LATE` on chain; warrant 3 rejected by two guardians | [d41541a5...](https://stellar.expert/explorer/testnet/tx/d41541a55f1a55d30fe2fa60df4963da61e6a2459aff61e19359dc05e5ea6fdc) |
| The interactive mode in Portuguese: two guardians answered `s` to "Aprovar esta ordem? (s/n)" for warrant 5 and delivered; later the same command, with no input, published the trail | [0c686db7...](https://stellar.expert/explorer/testnet/tx/0c686db77a13da7dbecce918831ecf711da3e8ad20baa89b58869c68617fb9e6) |

## 3. Dec 16: the `warrant-phase2` build

This build ran the parts the first runs had not reached, on a fresh test
instance, `CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC` (auditor id
13 of the same registry), with the real guardian, authority and operator
commands (`packages/guardian/test/e2e/network-gaps.e2e.ts`; every hash,
instruction count and fee in
[contracts/warrant/evidence/testnet-phase2.json](../contracts/warrant/evidence/testnet-phase2.json)):

| What | Evidence |
|---|---|
| A guardian whose DKG share does not verify is named in a complaint (`complain`); in that build the epoch started again; later builds disqualify a dealer whose revealed share does not match its commitments, and blame nobody when it matches | [7abc484a...](https://stellar.expert/explorer/testnet/tx/7abc484ab4f3588baab147e1ec408dcbf743715d33f22ede991af0f2e4c4015f) |
| The key waits while the contract is not yet a manager of the registry; anyone writes it later (`finalize_key`, `npm run operator -- finalize-key`) | [5584eca3...](https://stellar.expert/explorer/testnet/tx/5584eca3654cf318646ada863d3e9c1547f09d5cf8829b8d5fce9d9130cf917b) |
| The authority asks to move a notice date under a new order (`npm run authority -- extend`); two guardians approve the same date and order hash (`npm run guardian -- extend`), and the second vote applies it | request [a966d71f...](https://stellar.expert/explorer/testnet/tx/a966d71f75b5a4894557cb4a52b848d12b4f10021414f9f2a9ba1503aee844b8); votes [70ea19c6...](https://stellar.expert/explorer/testnet/tx/70ea19c6cb90755a0807b6f5ea30fd8e4c28745a22a8bd08bec2af973f5f265d), [72ed3d54...](https://stellar.expert/explorer/testnet/tx/72ed3d549b58184db3748c2e5d7fdf3212d9e9e347900d879d2bd1240fa6484e) |
| At the new date the scope is revealed; an item outside it becomes an `OutOfScope` violation and that guardian is suspended | reveal [678e6296...](https://stellar.expert/explorer/testnet/tx/678e6296ede0697a8ab462029fdddb6d5ca5ddab6cfc40bde12c76afda713b0d); publish [8662163c...](https://stellar.expert/explorer/testnet/tx/8662163cf7fd79f6d474a5622e38ea7e631864d150660345fcc95417f33c5efa) |
| The contract checks one published delivery proof (`challenge_item`, `npm run operator -- challenge <id>`): 255.2M instructions for a valid proof; an invalid one, 248.0M, is recorded as a `BadProof` violation | [b5dffceb...](https://stellar.expert/explorer/testnet/tx/b5dffceb2ad163f04aa34a20be12301dd1b74ac82a8993f8770ecc6d4371a3d3), [240c0ad3...](https://stellar.expert/explorer/testnet/tx/240c0ad3c8ec132fb9b489d9f74b944a1d70b5b0b8f4f35cd3fb435661e34ed3) |
| Two guardians reject a warrant | [e8433065...](https://stellar.expert/explorer/testnet/tx/e8433065e141cf7c2e6aa072ad188136ef17061614ccb88db0dac3f0901315b5), [4651737e...](https://stellar.expert/explorer/testnet/tx/4651737e38e846484f86a3492dc2034437bf458363351191126a4c7d7209dcfb) |
| A warrant left silent is flagged `LATE` | [f91ecb39...](https://stellar.expert/explorer/testnet/tx/f91ecb39888a1b069cfebd63fa499020ccd4eab939e7aa26d1433a9968c39579) |
| A warrant that asks for a sunset date is refused (`BadTimes`, seen in simulation; new instances forbid sunsets) | no transaction |

In that run the scoped transfers were synthetic: built the way the SDK builds
them, under the group key, but not sent, because the contract never reads the
token. The bad share and the bad bundle were written by the test with the
dishonest guardian's own key. Real transfers are opened in the other runs.

## 4. Dec 16: `warrant-phase4` with the #983 registry (`npm run demo:pop`)

The build `warrant-phase4` (89,194 bytes) is `warrant-phase3`
(threshold proof of possession, blame in the DKG, storage lifetimes per
instance) plus the fixes of the internal review
([INTERNAL_REVIEW.md](INTERNAL_REVIEW.md)): a deadline for the DKG, blame for
a signer that goes silent in the proof of possession, votes of suspended
guardians no longer counted, and checks of X25519 keys. `npm run demo:pop` ran
it against the auditor registry built from our fix for OpenZeppelin #983
([wasm/oz-983](../wasm/oz-983/README.md), patches in
[upstream/openzeppelin-983](../upstream/openzeppelin-983/README.md)), on a
fresh Countersign instance in `Bound` mode,
`CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT` (every hash,
instruction count and fee in
[contracts/warrant/evidence/testnet-pop.json](../contracts/warrant/evidence/testnet-pop.json);
the same run on `warrant-phase3` is kept in
[testnet-pop-phase3.json](../contracts/warrant/evidence/testnet-pop-phase3.json)):

| What | Evidence |
|---|---|
| The registry's manager binds auditor id 0 to the Countersign contract once (`bind_auditor`); from then on only that contract can register or rotate the key, and only with a proof | [d1b3f9c7...](https://stellar.expert/explorer/testnet/tx/d1b3f9c726c888ef5fb112278a5b73060db815dc16d52a391894eb474eca5d0c) |
| In a threshold Schnorr session (two rounds, FROST style, the contract as message board), guardian 2 sends a wrong partial response on purpose: refused, guardian 2 blamed, a new session opens without it | [8eb36d31...](https://stellar.expert/explorer/testnet/tx/8eb36d3151923154b5d635e1717f4c2a148161331ebc1edaddca31c9a873f82b) |
| Guardians 1 and 3 finish: the contract checks the last partial and the aggregate, then calls the registry's `register_key` with the proof (269.8M instructions); `get_key(0)` returns the group key, which the protocol never assembled | [0d944cd0...](https://stellar.expert/explorer/testnet/tx/0d944cd0bc86db807e57397253af2e716ac6e288508cf540ee591ba521c599f4) |
| The registry's manager tries `rotate_key` on id 0 with a valid proof for a key of its own: the transaction fails on chain (`invokeHostFunctionTrapped`; the recorded evidence keeps only that result) | [f13099c0...](https://stellar.expert/explorer/testnet/tx/f13099c0a51324b7d28ae2eca0493d876cc12ca1232e2ebf9147be6de4d57b73) |

In that run one script drove the three guardians, each reading only its own
share from its own folder. Since then `npm run demo:pop` writes its log to
`.warrant-demo/pop`, and only `npm run demo:pop -- --record` replaces this
evidence file; simulated before it is sent, the manager's `rotate_key` stops
at the registry's request for the bound contract's authorization.

## 5. Dec 16: the recorded `npm run demo -- --full` on `warrant-phase4`

Contract `CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW`. The run was
the recording in [fixtures/demo](../fixtures/demo/README.md) until Dec 20,
when the run of `warrant-dec20` replaced it (section 17); every line it
printed is kept in
[contracts/warrant/evidence/testnet-demo-live-dec16.json](../contracts/warrant/evidence/testnet-demo-live-dec16.json):

| What | Evidence |
|---|---|
| The issuer deploys the Countersign contract (no admin; three guardians, two needed) | [fe30b87c...](https://stellar.expert/explorer/testnet/tx/fe30b87cd29fdf90ff6d058118e04010778ae32cf741010515c6834b4a2b8b54) |
| Adoption during the key ceremony: one `grant_role` from the issuer, then the third DKG confirmation writes the group key into the unmodified registry (`rotate_key` of auditor id 0) | [62ecb027...](https://stellar.expert/explorer/testnet/tx/62ecb027a7175e8a57cbec55cea8656d6750151cc6c5e198bd90673c5e0d054c), [5fc4f976...](https://stellar.expert/explorer/testnet/tx/5fc4f976e1c5bb43f37b819d8ceaa985cb475f0357fb54a78c9bdfa6c8fa5883) |
| A real confidential transfer of the token (25 XLM) under the quorum key | [4d5e71eb...](https://stellar.expert/explorer/testnet/tx/4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053) |
| A warrant for that transfer; guardians 1 and 2 approve and deliver (guardian 2 adds, on purpose, a partial of transfer 2 under transfer 1's label); the authority opens transfer 1, equal to the sender's wallet and to `C_transfer` | open [2c92bcf8...](https://stellar.expert/explorer/testnet/tx/2c92bcf842aaf7c6b6c909e341e51d378fc8e3703cb4edb15559759567c491df); deliver [cf737c55...](https://stellar.expert/explorer/testnet/tx/cf737c558852b975bc9cb9051f06e7018b6e8856667595f28c94b1950165f5fc), [8e0be229...](https://stellar.expert/explorer/testnet/tx/8e0be229c25a47948629227bbaf3e59589a509fbaea7be5ab8f9e45fff6dae29) |
| The authority asks to move the notice date under a new order; guardians 3 and 1 approve it with `npm run guardian -- extend` | [769debf9...](https://stellar.expert/explorer/testnet/tx/769debf9cb921d097c9a99ce6e2d95cfe91c80282d760906ab90ba2621c318c4) |
| Nobody publishes at the new date: `LATE` recorded by anyone | [897d34e9...](https://stellar.expert/explorer/testnet/tx/897d34e9cbf19aec6ead40cc8683f0cf7d57fd7355bcefcdea39ab7d9b67e6b9) |
| Publication: the scope is revealed, delivery 1 is published, and guardian 2's smuggled item becomes a `WrongPoint` violation that suspends guardian 2 | reveal [b536ccf3...](https://stellar.expert/explorer/testnet/tx/b536ccf33b2c19ebe837c0f2c14937648d899f0bc2e95d82c4cda7f720edadc9); publish [66a50e50...](https://stellar.expert/explorer/testnet/tx/66a50e501503172508a1a7c698e543025376da90767aaf1e0c2e45a8dd386960), [0eaea068...](https://stellar.expert/explorer/testnet/tx/0eaea068111e35760b6f593a8e0b49a0ffcbdb7bb2b2e17e63dd23661047bb97) |
| Bob has the contract check guardian 1's published delivery proof (`challenge_item`): valid, 253.7M instructions | [f5a4f0a5...](https://stellar.expert/explorer/testnet/tx/f5a4f0a5f6ec7d05491c2126dc641017f0c7f34a30f6830c802a82fdad7f6ccc) |

## 6. Dec 16: the proof of possession inside the guardian command

In `Bound` mode the guardian command runs the threshold proof of possession by
itself, right after the DKG confirms, with the commands of the guides. Three
guardian processes, each with its own `WARRANT_HOME`, ran at the same time on
one machine against a fresh registry of our #983 fix (guardians 1 and 2:
`npm run guardian -- next --wait 15m` in English; guardian 3: plain
`npm run guardian` in Portuguese), on contract
`CBFDC27WDCVCTC62QDWIEKT4CNKBZ7YF6VGW2LWWLS3GPYPQVWJXVACW`
(`packages/guardian/test/e2e/pop.e2e.ts`; every hash, instruction count and fee
in
[contracts/warrant/evidence/testnet-pop-guardians.json](../contracts/warrant/evidence/testnet-pop-guardians.json)):

| What | Evidence |
|---|---|
| `npm run operator -- deploy --mode bound` deploys the instance and binds auditor id 0 of the registry to it (`bind_auditor`) | deploy [73dab67e...](https://stellar.expert/explorer/testnet/tx/73dab67e74aace2ca9c9aaf15354cc681b79fc56b5ce0a740d31ab235ccc37cf); bind [42d1e8e1...](https://stellar.expert/explorer/testnet/tx/42d1e8e1e26b17500aa1c34459e9706f81cd7f7b948ac94c86b0abcc1f03129e) |
| The three processes run the DKG (nine transactions, all in the evidence file); the third confirmation opens the proof of possession | [2d7e9e94...](https://stellar.expert/explorer/testnet/tx/2d7e9e94a4bc5b8e8e55351173d42662d86e3792a267de28fb1b7ef60e1b0705) |
| Guardians 1 and 3 commit their nonces; guardian 2 waits, since two signers are enough | [091ab38a...](https://stellar.expert/explorer/testnet/tx/091ab38a1dd87f1b2d99f3bd2a917eaa7a385b17d24da7b5cf2340267652dd1d), [933e8341...](https://stellar.expert/explorer/testnet/tx/933e834124ec2c3b73cc5f1b8055411bc7552350ee44c79f5b26aea8cd03a039) |
| Guardian 3 responds, then guardian 1: the contract checks both partials and the aggregate and writes the key into the registry, 101 s after the start | [df20999a...](https://stellar.expert/explorer/testnet/tx/df20999a4142875b17a69a744836b8eb8237d24b9085650d703921990b8cd41f), [b56bc37b...](https://stellar.expert/explorer/testnet/tx/b56bc37b68a5d77704773c96db07a7744b58f2847eefed8804c379488241808e) |

The test then read `get_key(0)` (the group key) and the binding of id 0 to the
contract, recomputed the proof off chain, and checked that each guardian's
nonce file was deleted and that `status` shows the proof complete, for the
guardians and for the operator.

## 7. Dec 16: a guardian goes silent during the proof of possession

A proof-of-possession session that nobody finishes within an hour
(`POP_SESSION_TIMEOUT`, a constant of the contract) can be restarted by
anyone, and a signer that committed and did not respond while the other did
is blamed. This ran once, on a short-lived instance (trail and working entries
live 17,280 ledgers), contract
`CAUKTL2VEDPLQUAEFMOFKVTV54PRS2MGT2ZGYSODKMS53EVHFE5NUZ3I`
(`WARRANT_E2E_SLOW=1 node --import tsx --test packages/guardian/test/e2e/pop-silent.e2e.ts`;
every hash in
[contracts/warrant/evidence/testnet-pop-silent.json](../contracts/warrant/evidence/testnet-pop-silent.json)).
The DKG ran with the guardian code inside the test process, each guardian from
its own folder; the proof of possession ran as separate guardian processes:

| What | Evidence |
|---|---|
| Guardian 2's process commits and is killed 6.5 s later | [9f769655...](https://stellar.expert/explorer/testnet/tx/9f7696553f58615a18a399fa348aceb4cba3197f0ee8670a0ddd2027bcbf0bf3) |
| Guardian 1 commits, which fixes the signer set to guardians 1 and 2, and responds; guardian 2 never does | [98a9fa0e...](https://stellar.expert/explorer/testnet/tx/98a9fa0ecdf4c5a4984fad91afe89adab5d7141c5a43f4fbf4e26e82078919e1), [67ccea07...](https://stellar.expert/explorer/testnet/tx/67ccea07871a99d5665418eea7722f2cce0f33e62be61364a5600941476d53e0) |
| An hour of ledger time later, guardian 1's `npm run guardian -- next` calls `pop_restart`: the contract emits `pop_silent` for guardian 2 and opens session 2 | [384bae04...](https://stellar.expert/explorer/testnet/tx/384bae04aeea37afe8f60de4858489f6f2582c23bbedb845916fa110daa843c5) |
| Guardians 1 and 3 commit and respond in session 2; guardian 1's response puts the key in the registry, 44 s after the hour ran out | [1bc69da4...](https://stellar.expert/explorer/testnet/tx/1bc69da4e55e9013747ff649d0925cd2249802b2192ba5de6969b29aea420d24) |
| Guardian 2 comes back: `npm run guardian -- next` tells it that the contract left it out of this proof, and that its share still counts for warrants | no transaction |

The other deadline, `dkg_timeout` for a DKG stalled for a day
(`DKG_STEP_WINDOW`, 86,400 s, also a constant), needed no other build, only a
day of waiting: it ran on testnet on Dec 17, and on `warrant-dec20` on Dec
22, section 13. It is also covered by
`contracts/warrant/src/test/review.rs` and
`packages/guardian/test/dkg-timeout.test.ts`.

## 8. Dec 16: the build with the binding factors of RFC 9591

`warrant-rfc9591` (90,320 bytes, commit `9bf33ffe`) is `warrant-phase4` with
one change in what it computes: the binding factors of the threshold proof of
possession are those of RFC 9591, section 4.4, full-size scalars, instead of
128-bit challenges ([PROTOCOL.md](PROTOCOL.md), section 9). `lib.rs` was also
split into modules, with no change in behavior. Instances of `warrant-phase3`
and `warrant-phase4` keep their 128-bit factors: the guardian command reads
which build an instance runs from its wasm hash and signs with that build's
rule. Three runs on testnet, each on a fresh registry of our #983 fix:

| What | Evidence |
|---|---|
| `npm run demo:pop` on contract `CANLSU7QNENSVI3XRHEHPQOCLBGB4FWZXYX2WMZ2XOTRQHDZ2QLXZMPQ`: guardian 2's wrong partial is refused and blamed (111.7M instructions); guardians 1 and 3 finish in session 2, and the registry accepts the proof (282.9M instructions, 71% of the limit) | [da7a05fa...](https://stellar.expert/explorer/testnet/tx/da7a05fa157f2126396ed81ae6ae389377906d8e77acb3e25926f862fe9627ae), [3c43f56c...](https://stellar.expert/explorer/testnet/tx/3c43f56cdb5f95983ec3fb962a9950b93fadfc67c9fa113a7fe850928450580b); every hash in [testnet-pop-rfc9591.json](../contracts/warrant/evidence/testnet-pop-rfc9591.json) |
| Three guardian processes (`packages/guardian/test/e2e/pop.e2e.ts`, guardians 1 and 2 with `npm run guardian -- next --wait 15m`, guardian 3 with plain `npm run guardian` in Portuguese) on contract `CA272R7J33WYUKMEDFUHY4ZQK36XF7ZSM3X7CJIXFX7EZPNKR3KSJMOI`: guardians 2 and 3 respond, and the key is in the registry 84 s after the start (284.7M instructions for the last response) | [609d36c1...](https://stellar.expert/explorer/testnet/tx/609d36c11a5e0a4d38e10f61333b261f58dc422b409f1752829979ca20d20697), [be0af397...](https://stellar.expert/explorer/testnet/tx/be0af39770a8fb18fc0f700162260b25383c0281c166c1c47e8dd2c64d1138b6); every hash in [testnet-pop-guardians-rfc9591.json](../contracts/warrant/evidence/testnet-pop-guardians-rfc9591.json) |
| The commands of both guardian guides in Portuguese, typed as the guides give them, three `WARRANT_HOME` folders and each command its own process, on contract `CDHOTIGSIWEIR6DKYYEJYCCKBAKCMZK4Y3XTAYQUOXPEDUNKPDWPOPVF`: `init`, the key ceremony and the proof of possession (guardians 1 and 2 sign; the last response took 280.7M instructions), a confidential transfer under the key, warrant 1 approved and delivered by guardians 1 and 2, warrant 2 rejected by guardians 2 and 3 from the plain command, the authority's opening (`C_transfer` check OK), and the trail of warrant 1 published at its notice date with no violation; 13 min 38 s in all | proof [8bfcf731...](https://stellar.expert/explorer/testnet/tx/8bfcf731015b085eed671517ff71bc1b47caff2b21f0d86ab12f00866aeb151b), rejections [feb20d57...](https://stellar.expert/explorer/testnet/tx/feb20d57f9771da23528a5c8b62fa27f87d848fac3febd5815d77f983d9832f7) and [d1082236...](https://stellar.expert/explorer/testnet/tx/d10822365e6364c2ba21221d9137032f022d70b5138ba26dbd221b0b7a3430e1), trail [3233053e...](https://stellar.expert/explorer/testnet/tx/3233053eb7772d21a2232276e1388ee7279db96a8eba0c449ca1c13ab62b39c9); every hash in [testnet-guide-cycle-rfc9591.json](../contracts/warrant/evidence/testnet-guide-cycle-rfc9591.json) |

## 9. Why the delivery proof is checked after publication

Checking one encrypted-delivery proof on chain first asked for 412,693,039
instructions, above the 400M per-transaction limit (Dec 15). Splitting each
scalar with the GLV endomorphism of Grumpkin brought it to the figures above
(`docs/PROTOCOL.md`, section 5). The check runs in `challenge_item`, after the
trail is published, and not in `deliver`: at delivery the scope is still
sealed, and checking there would put the scoped event and its point on chain
before the notice date. Until someone challenges, the authority checks the
proofs off chain when it receives them, and `npm run verify` rechecks every
published one. Since Dec 27 a build checks them at delivery too, over blinded
points (section 27).

## 10. Times measured on Dec 16, 2026

On a Linux VM (Node 22.24, 8 cores), in fresh clones of `main`, on the testnet
with fresh accounts: `npm ci` 7 s (npm's cache was warm), `npm run typecheck`
18 s, `npm test` 27 s, `npm run doctor` 5 s, `npm run demo` 4 min 35 s and
4 min 17 s over two runs, `npm run demo -- --full` 6 min 23 s,
`npm run demo -- --offline` 25 s (it replays the recorded lines at reading
speed; with `--fast`, 6 s), `npm run verify` 10 to 12 s, `npm run report`
10 s, `npm run check-mainnet` 8 s, `npm run costs` 50 s, `npm run archive` 5 s
over the whole 7-day window (the demo token's 15 events and 3 transfers) and
`npm run demo:pop` 6 min 13 s. A finished run started again took 22 s (the
default demo) and 27 s (`--full`) and sent no transaction: it only shows the
result. In the default demo the key ceremony took about 1 min and the
countdown to the notice date plus its grace about 1 min; in `--full`, the
countdown to the moved notice date took about 2 min 05 s. One earlier
`--full` run stopped at the extension vote: the testnet RPC answered
`preflight queue full; retry later`, which the client did not yet count as a
failure worth retrying. It now waits and tries again (commit `230a537`), and
the `--full` run above came after that change.

On Windows 11 (Node 22.17, npm 11.6, a 10-core laptop), in Git Bash, at commit
`230a537`: `npm ci` 25 s, `npm run typecheck` 44 s, `npm test` 4 min 15 s
(288 tests: 286 passed, and the 2 tests of Unix file modes were skipped) and
`npm run test:repo` 15 s (41 checks). An earlier run at commit `f1b402a`, in
Windows PowerShell 5.1 with `npm.cmd` and in Git Bash, also gave
`npm run doctor` 7 s, `npm run demo` 5 min 06 s, `npm run demo -- --offline`
25 s and `npm run verify` 14 s, and three guardians in three folders ran the
commands of the guardian guides there, in Portuguese, on a test instance.
macOS was not tried.

On Linux at commit `230a537`, three guardians in three `WARRANT_HOME` folders,
each command its own process, ran the commands of both guardian guides in
Portuguese on a fresh test instance (auditor id 7 of a demo registry), in
9 min 17 s: `init`, the key ceremony with `next --wait 15m` and with the bare
`npm run guardian`, a real confidential transfer under the new key, `status`,
`review`, `approve` (it waited for the second approval), the bare command
answering `s` at "Aprovar esta ordem? (s/n)", a second warrant refused at the
question, `next` before and after the notice date, `trail published`, and the
authority's opening checked against `C_transfer`. Every phrase the guides
quote appeared as quoted, among them "aguardando a aprovação de outro
guardião para entregar" and "Nada pendente agora. Rode o mesmo comando quando
o operador avisar.", and no output held a secret key.

## 11. Dec 17: the court order texts sealed to each guardian

Before this change the instance file, which is public in the repository,
carried the text of each legal basis in the clear, so a warrant's case could
be read before its notice date (tipping off). Now the authority seals the text
of each court order (the legal basis, and the order behind an extension) to
each guardian and to itself, and the chain and the instance file hold only a
salted commitment and those sealed copies ([PROTOCOL.md](PROTOCOL.md),
section 7). The contract did not change: this ran on the pinned build
`warrant-rfc9591`, with the client code of commit `9315fd90` and the script in
the repository (its SHA-256 is in the evidence).

The commands of both guardian guides, typed as the guides give them, in
Portuguese, three `WARRANT_HOME` folders and each command its own process in a
pseudoterminal, on contract
`CBTVBT2POW5IV336XCRMRYRUPDJI5MJKUZ6FO45AKUJ4YEJCOI65GOC2` (bound mode, a
fresh #983 registry), 16 min 59 s in all. Every hash, check and phrase is in
[contracts/warrant/evidence/testnet-guide-cycle-tipoff.json](../contracts/warrant/evidence/testnet-guide-cycle-tipoff.json),
and every line of output in
[testnet-guide-cycle-tipoff.log](../contracts/warrant/evidence/testnet-guide-cycle-tipoff.log).
The script is
[packages/guardian/test/e2e/guide-cycle-tipoff.ts](../packages/guardian/test/e2e/guide-cycle-tipoff.ts),
run again with `node --import tsx packages/guardian/test/e2e/guide-cycle-tipoff.ts`
from the repository root (`WARRANT_WRITE_EVIDENCE=1` writes the evidence; it
needs the testnet, the stellar CLI and `script`, and deletes its test keys at
the end). An earlier run the same day, on an older client, is replaced by this
one (its files are in the git history).

| What | Evidence |
|---|---|
| `init`, the key ceremony with `next --wait 15m` and the plain `npm run guardian`, the proof of possession, and a confidential transfer of 5.5 XLM under the key | proof of possession [0764c310...](https://stellar.expert/explorer/testnet/tx/0764c310823f4a3fbf1af09f8fc495735437f768dcf9e20e5332dd53a9db39d2), transfer [ec0b5668...](https://stellar.expert/explorer/testnet/tx/ec0b566870a1dd0961289bcc2fa22a804520f94e3b8608ddc52de4b75984862f) |
| `npm run authority -- open ... --legal-file <file> --record` opens warrants 1 and 2, each text read from a file and never on the command line: on chain `legal_basis_hash` is the salted commitment (warrant 1: `4a24c205...`, not the plain SHA-256 of the text, `098f958e...`), and the instance file gets four sealed copies of each text (guardians 1, 2, 3 and the authority) and no text; before the notice date `npm run verify` reports each legal basis as sealed | warrant 1 [854e2a5e...](https://stellar.expert/explorer/testnet/tx/854e2a5ec05880031513ff3035e1cb0da4b261c00b406f66e40ae1cbbf9f3a8e), warrant 2 [232492ae...](https://stellar.expert/explorer/testnet/tx/232492ae8fa8367fafec92d41b3e385f380f6c02dc6ac96ec0acde0f3f66bb6b) |
| Guardian 1's `review 1` opens its copy with its key and shows the text under the hash of the legal basis, with "(lacrado: aberto com a sua chave; só fica público na data de aviso)". On changed copies of the instance file: a copy sealed for guardian 2 in guardian 1's place fails ("não abre com a sua chave"); the text with the authority's real salt, in the clear before the notice date, fails with exit 2 ("isso avisa o alvo antes da hora"); `approve 1` refuses on both, and no vote reaches the chain. A copy whose entry holds the text with a zero salt, which does not open the commitment, is set aside with a note ("aviso ... não abre o compromisso") and the review passes on the guardian's own copy | no transaction |
| Warrant 1 approved and delivered by guardians 1 and 2 (the plain command answers `s`), warrant 2 refused by guardians 2 and 3 (`n`, then `s` to record the refusal), each reading the legal basis from its own sealed copy; the authority opens the transfer and checks `C_transfer` | deliveries [ace9741f...](https://stellar.expert/explorer/testnet/tx/ace9741f20b9375f55eb851a39c2b64df45e6b7019d58343b75f7dbca07c50da), [674b6dfb...](https://stellar.expert/explorer/testnet/tx/674b6dfb109018dedb1c58e75bc499cb8c278138fe19b8281eec20a0ba06e07b); refusals [2dea43a6...](https://stellar.expert/explorer/testnet/tx/2dea43a600b6eed831ce145e7651e0cfa59401d6a575e4e80497d15849fae305), [172de329...](https://stellar.expert/explorer/testnet/tx/172de329ebdb8f7390da4f5a7c4d4be0ec62a206392cd626c2c3873440b94f59) |
| An extension of warrant 1 under a new order read from a file (`--order-file`), sealed the same way (commitment `9096f318...`); guardians 1 and 2 both read it from their own copies, guardian 1 votes with `extend 1`, guardian 2 answers `s` to "Aprovar esta prorrogação? (s/n)", and the notice date moves by 120 s. Before it, `npm run authority -- publish 1` refuses: the texts stay sealed | request [13541aef...](https://stellar.expert/explorer/testnet/tx/13541aefa10ae585fe5e76a3c0ceeb8c72c191c9fd2913043c78344074abda76), applied [cfc97bbf...](https://stellar.expert/explorer/testnet/tx/cfc97bbf18cdc71ebb56ee2fdc8400e96be5563819f33f5e089487c19c9f35ef) |
| At the notice date guardian 1's `next` publishes the trail; `npm run authority -- publish 1 --record` puts the texts and salts of warrant 1's legal basis and extension order in the instance file, and `npm run verify` checks that each opens its commitment (0 failed); a copy with a forged text fails with exit 1 | trail [56f8f245...](https://stellar.expert/explorer/testnet/tx/56f8f245c49c4ac0edf0b786e4aef759b43b435523d9323fac37c4c2435f1480) |
| Warrant 2, refused, after its notice date: `npm run authority -- publish 2 --record` leaves its text sealed ("stays sealed, because warrant 2 was never approved"), and `npm run verify` shows it as a normal state, with no warning. `--unapproved`, tried on a copy of the instance file only, publishes it and the text opens its commitment (`531bac48...`) | no transaction |
| Warrant 3, opened at the end with a notice date 30 days away: nobody reviews it, the instance file holds only its commitment (`330f4a59...`) and sealed copies, and `npm run verify` reports it sealed. Its text is testnet fiction, written in the script, and the log shows a placeholder instead; its salt was deleted with the run's folder, so nobody can confirm the commitment | [e75f045b...](https://stellar.expert/explorer/testnet/tx/e75f045b0eae965b8b83371b0727a6936e08ee504d42d9729ce90a07d51e5c42) |
| The time to live of the warrant contract and of the registry (instance and wasm of each) extended to 841,174 ledgers, so they live until ledger 7,143,271 or later, past 2027-01-31 (about ledger 7,083,269 at 5 s a ledger) | [e44d5694...](https://stellar.expert/explorer/testnet/tx/e44d56945e67485fb766bb2d02a2bb420dce41123b71364a35f8dca01b83b456) |

Every phrase the guides quote appeared as quoted, among them "Aprovar esta
ordem? (s/n)", "Registrar a RECUSA desta ordem na rede? (s/n)", "entrega
gravada", "trilha publicada" and "Nada pendente agora. Rode o mesmo comando
quando o operador avisar."; 41 processes, the 6 that exited with an error
being the refusals above; no output held any of the 15 secrets of the
run's folders (Stellar keys, X25519 and Grumpkin secrets, shares).

## 12. Dec 16: a DKG complaint answered and decided on chain

A guardian whose share from a dealer does not verify complains; the dealer
answers by revealing the share in clear, and the contract checks it against
the dealer's round 1 commitments and decides. This ran on the build `warrant-phase4` in
`Bound` mode, with a fresh #983 registry, on contract
`CAJVPJ4SHX3MADQVHJ7F4WFWNUKDC6V3BUYVPPH2EXA3QBF4UC5BMCHP`
(`npm run dkg-failures -- complaint`,
[packages/guardian/test/e2e/dkg-failures.ts](../packages/guardian/test/e2e/dkg-failures.ts);
every hash, instruction count and fee in
[contracts/warrant/evidence/testnet-dkg-complaint.json](../contracts/warrant/evidence/testnet-dkg-complaint.json)).
Each guardian ran `npm run guardian -- next` as its own process with its own
`WARRANT_HOME`:

| What | Evidence |
|---|---|
| `npm run operator -- deploy --mode bound` deploys the instance and binds auditor id 0 of the registry to it | deploy [8487ce66...](https://stellar.expert/explorer/testnet/tx/8487ce6608d1f345df24c6199f08ae99fe45ea5689c9d2231a8df9ddfe2ed7fd); bind [21e637ff...](https://stellar.expert/explorer/testnet/tx/21e637ff7d8ece2a9a28611249d5a304259b296cfbc3558bff2848608f3385c8) |
| Guardian 3's process posts round 1 and is killed; guardians 1 and 2 post both rounds | guardian 3 [39802abe...](https://stellar.expert/explorer/testnet/tx/39802abe60c85fcc522b32ae617bc82e41a28c02c7ea43d2bf77bfa21a5e62a6); round 2 [d2f8543c...](https://stellar.expert/explorer/testnet/tx/d2f8543cc55943c50b2dc096fc5f38cc4b7ae9bfa9267ef9cbdead2de3758780), [57aba2d5...](https://stellar.expert/explorer/testnet/tx/57aba2d57bba9031bfee3f472776a1c07da5f5ec7e882a57d6569cd89cc01160) |
| Guardian 3's round 2, sent by the script with guardian 3's own key: the share sealed to guardian 1 is f_3(1) + 1, which does not match guardian 3's commitments | [909b9a12...](https://stellar.expert/explorer/testnet/tx/909b9a12451916214032631ea5cf562778ec10d99a0d6ab1bad2ca38fa80e114) |
| Guardian 1's command opens that share, finds that it does not verify, and complains (`complain`) | [af1478db...](https://stellar.expert/explorer/testnet/tx/af1478db324b997b800b315793aac207d67ed70061bad281f31efe945c35c6a4) |
| Guardian 3's command, back, answers by revealing f_3(1) (`answer_complaint`, 118.0M instructions). The share matches guardian 3's commitments, so the contract decides `ShareRevealed`: nobody is disqualified, and guardian 1 uses the revealed share | [cf3bdc9a...](https://stellar.expert/explorer/testnet/tx/cf3bdc9ac42297abeef6bf4c1834497b0e5808186a41e5f62b46ecabc1720e42) |
| The three confirm; the third confirmation computes K over the three dealers and opens the proof of possession | [201a30ae...](https://stellar.expert/explorer/testnet/tx/201a30ae23b4c8896f3d06731d45b3944871bf1a2aa9ac5c1307c2d74c871797), [54de6725...](https://stellar.expert/explorer/testnet/tx/54de67259b858ada0146af8fca3518bb41a56054f6c1c26047186e24d11c5e91), [b0237328...](https://stellar.expert/explorer/testnet/tx/b0237328d175631fe9d84c300a3b9a11b238ea87fe6ae4bf22683eb2d8d27cf9) |
| Guardians 3 and 2 prove possession of K; the second partial puts it in the registry | [2f91225a...](https://stellar.expert/explorer/testnet/tx/2f91225a017f0c9410b96502ad77bd3b2bdec90e3032063dd10cfea71dbf5cc3) |

The script then checked that the revealed share is f_3(1) and that
`share·H == A_30 + A_31` off chain, that K is the sum of the three round 1
commitments, that the registry holds K and the proof of possession recomputes
off chain, and that each guardian's stored share times H is its K_i. The
revealed share is public on chain by design. Writing this run brought up a gap
in the guardian command, closed in the same change: a dealer that had already
confirmed did not answer a complaint filed after its confirmation, and would
have been disqualified a day later; it now answers whenever a complaint
against it is open (`packages/guardian/test/complaint.test.ts`). The same
run was repeated on `warrant-dec18` on Dec 20 (section 16) and on
`warrant-dec20` (section 17).

## 13. Dec 16 and 17: the two one-day deadlines of the DKG

Two windows of the contract last a day and are constants: `DKG_STEP_WINDOW`
for `dkg_timeout` and `DKG_ANSWER_WINDOW` for `resolve_complaint`, 86,400 s
each. They need no other build, only the day. `npm run dkg-failures -- setup`
set up two instances on Dec 16, on one fresh #983 registry (auditor ids 0 and
1), each guardian a separate process with its own `WARRANT_HOME`; the
hashes, the state of each DKG and the second at which each window closes are
in
[contracts/warrant/evidence/testnet-dkg-deadlines-setup.json](../contracts/warrant/evidence/testnet-dkg-deadlines-setup.json),
which `npm run dkg-failures -- finish` reads. The guardians' keys waited outside
the repository for the day, and the finish deleted them.

| What | Evidence |
|---|---|
| Instance T, `CBHKM7L4MVU7PMNPVSKV24IEI4YE7SUHVD7NH2UJN3RWPLHRAXRJFJN6`: guardian 3's process posts round 1 and is killed for good; guardians 1 and 2 post both rounds and wait. The contract accepts `dkg_timeout(1)` once the ledger time is past 2026-12-17 20:26:54 UTC | deploy [fa00b47f...](https://stellar.expert/explorer/testnet/tx/fa00b47fb3c83a36d3681afedcd2db6b508903c2f3afff466f37fc798f97961e); guardian 3's round 1 [036806f1...](https://stellar.expert/explorer/testnet/tx/036806f1e24694d389c8e00de5f80a3813ed8b7640f0b902b31053ce87a0a0ed); the last round 2 [bf5c8f88...](https://stellar.expert/explorer/testnet/tx/bf5c8f888877f2e55f596fe1f1119b3884b9f56937bb760a10fe384d557068c2) |
| Instance R, `CCU75XJQVRRO2PZWGAQ25JQO5TFIOIR7HXMGBF264EO2N5M77X3BVALZ`: as in section 12, guardian 3's round 2 seals a wrong share to guardian 1 and guardian 1's command complains, but guardian 3 never answers. The contract accepts `resolve_complaint(1, 1, 3)` once the ledger time is past 2026-12-17 20:30:59 UTC | deploy [ac03fccc...](https://stellar.expert/explorer/testnet/tx/ac03fccc4dbf4b125db515f2aec0819e569703e9fc05ea467ccf768e2d898614); wrong share [6403a1d4...](https://stellar.expert/explorer/testnet/tx/6403a1d4f477c75353e9370e84a2028f036f62477a2f980d89be40d68d030764); complaint [a63b81ae...](https://stellar.expert/explorer/testnet/tx/a63b81ae1b3d341756aa355db340b93d26d43d0a0a5a03d9d3c263f8417497fa) |

`npm run dkg-failures -- finish` ran on Dec 17 at 20:35 UTC, a few minutes
after both windows closed (before 20:31:00 UTC it says when and sends
nothing). The hashes, both group keys and the checks are in
[contracts/warrant/evidence/testnet-dkg-deadlines.json](../contracts/warrant/evidence/testnet-dkg-deadlines.json),
with its log next to it:

| What | Evidence |
|---|---|
| Instance T: guardian 3 posted round 1 and went silent. A day after the last step (`DKG_STEP_WINDOW`, 86,400 s, a constant of the contract), guardian 1's `npm run guardian -- next` calls `dkg_timeout`: the contract disqualifies guardian 3, and guardians 1 and 2 make the key over their two dealings and prove possession of it to the registry; guardian 3, back, gets its share of K from the boxes of dealers 1 and 2 | [f8d6bdf2...](https://stellar.expert/explorer/testnet/tx/f8d6bdf2a52117764b92b41f85ddb30ca985e99e3c4856494b2fb0ca26d83e79), 495 s after the window closed; key and proof in the registry [b19a0ee5...](https://stellar.expert/explorer/testnet/tx/b19a0ee569065e6f39b8a41197bc9ab4cc15fac64eb4cf639470134d1a9dd807) |
| Instance R: guardian 1 complained against guardian 3, which never answered. A day after the complaint (`DKG_ANSWER_WINDOW`, 86,400 s), guardian 1's `npm run guardian -- next` calls `resolve_complaint`: the contract decides `DealerFault`, disqualifies guardian 3, and guardians 1 and 2 make the key; guardian 3, back, gets its share of K from the boxes of dealers 1 and 2 | [68243afa...](https://stellar.expert/explorer/testnet/tx/68243afa23c87ec99cefcf7a1fd9fa2ea38a5fdec2c0d558199398d9b6c5c8a7), 295 s after the window closed; key and proof in the registry [5c4ea20c...](https://stellar.expert/explorer/testnet/tx/5c4ea20c6ce1962fe2a3f189e3605881b237e12e17647a7bf9725f66cd7b48fa) |

In both instances the key in the registry equals `K` over dealers 1 and 2, the
proof of possession also checks off chain, and every guardian's share matches
its `K_i`, guardian 3's included. The same steps run offline against the
in-memory contract in `packages/guardian/test/dkg-deadlines.test.ts`.

Both deadlines ran again on the build `warrant-dec20`: set up on Dec
20 (section 17; instances T
`CDZVGVVC4FDV5UMDJYEV6I6DZNV2DF7AKRERYXA7AW6Q25RRNLMNNBKU` and R
`CDCL4I34BJ4AG3ZLMRTJS4LT2WW3IOIGSFKOWHEVKBF33GQMVFBBP2TP`, in
[testnet-dkg-deadlines-setup-dec20.json](../contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20.json),
which the finish names by its name before the copy,
`testnet-dkg-deadlines-setup.json`), their windows closed on Dec 21 at
16:25:46 and 16:30:01 UTC, and `npm run dkg-failures -- finish` ran on Dec 22
at 01:15 UTC, on commit `cf07f5d`. The hashes, both group keys and the checks
are in
[testnet-dkg-deadlines-dec20.json](../contracts/warrant/evidence/testnet-dkg-deadlines-dec20.json),
with its log next to it:

| What | Evidence |
|---|---|
| Instance T: guardian 3 went silent in round 2. A day after the last step, guardian 1's `npm run guardian -- next` calls `dkg_timeout`: the contract disqualifies guardian 3, and guardians 1 and 2 make the key over their two dealings and prove possession of it to the registry; guardian 3, back, gets its share of K from the boxes of dealers 1 and 2 | [4615fd38...](https://stellar.expert/explorer/testnet/tx/4615fd38e07c982caea7d67c3bcaeb583e062db4a5533b4e583e99c1de5454fb), 31,811 s after the window closed; key and proof in the registry [eda0c897...](https://stellar.expert/explorer/testnet/tx/eda0c897dcae817216d13245cfd1cd019c8e09293bf2a088cc7f06676824fc7d) |
| Instance R: guardian 1 complained against guardian 3, which never answered. A day after the complaint, guardian 1's `npm run guardian -- next` calls `resolve_complaint`: the contract decides `DealerFault`, disqualifies guardian 3, and guardians 1 and 2 make the key; guardian 3, back, gets its share of K from the boxes of dealers 1 and 2 | [18c75cff...](https://stellar.expert/explorer/testnet/tx/18c75cff56abe254ba30a26bed82559a591c0c615fb87c166a4a6d754b0fa491), 31,616 s after the window closed; key and proof in the registry [5247f2e6...](https://stellar.expert/explorer/testnet/tx/5247f2e6ffd7733531472d370dc135fd97bb6ae6f9318aeaeba28ddc689dc925) |

The same checks hold on both instances: the registry's key equals `K` over
dealers 1 and 2, the proof of possession checks off chain, and every
guardian's share matches its `K_i`.

## 14. Dec 18: guardians replaced, same key

A redistribution of the shares ([PROTOCOL.md](PROTOCOL.md), section 15):
guardian 3 leaves, a guardian 4 joins, and the key, the registry key and every
transfer made before stay as they were. Each new guardian proves on chain
that it holds its new share before the generation starts. It ran on the
local build of the redistribution branch (wasm SHA-256 `36a86125...`, code of
commit `ae406d7e`, after the code review), pinned since as `warrant-reshare`:
rebuilt from that commit, it gives the bytes the instance runs, and
`warrant-dec18` and `warrant-dec20` superseded it. While the run lasted, the
pins file held an entry for it and was put back at the end. Four `WARRANT_HOME` folders, each command
its own process in a pseudoterminal, on contract
`CBDJIMI5VROWOYCUO4O3LXUXC53TD5ADGGWRULPT7D3FCAHZWI2UZVP7` (bound mode, a
fresh #983 registry), 5 min 33 s in all, on Dec 18, 2026 (UTC). Every hash,
check and phrase is in
[contracts/warrant/evidence/testnet-reshare.json](../contracts/warrant/evidence/testnet-reshare.json),
and every line of output in
[testnet-reshare.log](../contracts/warrant/evidence/testnet-reshare.log).
The script is
[packages/guardian/test/e2e/reshare.ts](../packages/guardian/test/e2e/reshare.ts),
run again with `node --import tsx packages/guardian/test/e2e/reshare.ts` from
the repository root after `stellar contract build` in `contracts/warrant`
(`WARRANT_WRITE_EVIDENCE=1` writes the evidence; it deletes its test keys at
the end). The earlier runs (Dec 17, before the proof of possession of the new share,
and Dec 18 before the code review) are replaced by this one (their files are
in the git history).

| What | Evidence |
|---|---|
| Three guardians make the key with the commands of the guides and prove possession of it to the registry; a confidential transfer of 6.6 XLM goes under the key | proof of possession [1ff03acc...](https://stellar.expert/explorer/testnet/tx/1ff03acc5096c166b9aa61797f0434439c42112f7cb154612283f0f59acf8288), transfer [a6a8eaca...](https://stellar.expert/explorer/testnet/tx/a6a8eaca9983a4babec72ff12bdef0193cfabac81a0e2e8d6c83ad4d46b647d5) |
| Guardian 1 proposes replacing guardian 3 by guardian 4 (`npm run guardian -- reshare --cards ... --cards ... --cards ...`); the operator writes the new guardians into the instance file (`npm run operator -- update-guardians`); guardian 4's `status` shows guardian 3 `LEAVES` and guardian 4 `JOINS` | [7631df8e...](https://stellar.expert/explorer/testnet/tx/7631df8eeb28f09033750e19ed0e4f43606311b4ee8dc5a0363a715d3d3a4092) |
| Guardian 2's plain `npm run guardian`, in Portuguese, asks "Aprovar a troca dos guardiões? (s/n)", answered `s`: its approval, then its dealing (the contract checks that its `b0` is its `K_2`) | approval [a83cff77...](https://stellar.expert/explorer/testnet/tx/a83cff77970ef97a61b85ef44b69073289ea7350ad9fc3597d3b8701a004963b), dealing [13483ee3...](https://stellar.expert/explorer/testnet/tx/13483ee35beb4ceb387316835835068a2483ab06338b64d945d5372f0919f16b) |
| Guardian 1's `next` deals; guardians 1, 2 and 4 check their subshares and confirm over dealers 1 and 2, each with a proof of possession of its new share that the contract checks against the `K'_i` it computed: the first confirmation fixes the dealers and computes `K'_i = K + i·B1` (132.1M instructions), the second 129.7M, and the third starts generation 2 (134.0M); each command says "guardians replaced, same key" ("guardiões trocados, mesma chave") | dealing [09950d1a...](https://stellar.expert/explorer/testnet/tx/09950d1a8c8ef0c839e4aa5d0564d846b589d4e14271b9652d24f1b716d8cdf9), confirmations [af7c257f...](https://stellar.expert/explorer/testnet/tx/af7c257f4685ccad62a6ccc3f368cbc8ee6eeed42d492463cb1cee9e55a8d8b2), [286f81dd...](https://stellar.expert/explorer/testnet/tx/286f81dd4228953e9c87ac3a9d400648710b788e004e2e02be93d98a6a37b449), [f5a7bae9...](https://stellar.expert/explorer/testnet/tx/f5a7bae966cf358575585964a5d55e66e4f8e5410e460b5202ef07357ec1363c) |
| `group_key()` keeps `K` and the registry's key for auditor id 0 is unchanged; every `K_i` changed; the new guardians are 1, 2 and 4 and guardian 3 has `departed_at`; guardian 3's next run tells it it left, erases its share and says there is nothing more for it to do, since no trail of its generation is left to publish (exit 3); the new shares of guardians 1 and 4, put together in the test only, give the same `k` | no transaction |
| A warrant on the transfer from before, bound to generation 2, approved and delivered by guardians 1 and 4 (indices 1 and 3 of generation 2); the authority opens the transfer (6.6 XLM, `C_transfer` check OK), exactly as the SDK's `auditTransfer` does with the whole key | deliveries [9f57fc5c...](https://stellar.expert/explorer/testnet/tx/9f57fc5cec20d266c0d6241cc73789238a8a68e2d2fc4105f41a552297905fb4), [e321c588...](https://stellar.expert/explorer/testnet/tx/e321c588f88e7526c18a037a811a9c0f4943535db8bc15cd237d8bf014fc45e6) |
| `npm run verify` checks that dealers 1 and 2 dealt `b0 = K_j` of generation 1, recomputes `K'_1`, `K'_2` and `K'_3` from the dealings, and reports "guardians replaced, same key" with 0 failed | no transaction |

40 checks and 11 phrases, all as expected; 24 processes, the one that exited
with an error being guardian 3's last run (exit 3, as designed); no output
held any of the 23 secrets checked (Stellar keys, X25519 and Grumpkin
secrets, the old and new shares, and `k`). The third confirmation paid
1.86 XLM, almost all of it the rent of the new generation's record, kept for
the trail's lifetime; the proposal and each dealing about 1.2 XLM, the rent
of records also kept with the trail. The redistribution ran again on
`warrant-dec18` on Dec 20 (section 16) and on `warrant-dec20`, whose second
approval names the cards (`cards_hash`) (section 17).

## 15. Dec 18: the key ceremony of the reference instance

The first reference instance, named in [reference/testnet.json](../reference/testnet.json)
until Dec 20, is contract `CAX5XZXMSXRMJ4DKCVSDPFUQ246WFS2UZKYGKOWTOBGVAYSZGMUHMX7Y`, the pinned
build `warrant-rfc9591` in `V080` mode, on auditor id 18 of the registry of the
gate runs (section 1), `CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU`.
Its guardians are three people, each running the commands of the guides on
their own computer with their own testnet account: guardian 1, otavioturatti,
the author (on Windows, its secrets in the DPAPI vault); guardian 2, kristen;
guardian 3, Arthur. The ceremony ran on Dec 18, 2026, from 22:11 to 22:24 UTC,
in epoch 1, with no complaint. After the key was made we read the instance back
from the testnet, read-only, into
[contracts/warrant/evidence/testnet-reference-ceremony.json](../contracts/warrant/evidence/testnet-reference-ceremony.json),
the snapshot that `npm run verify` reads plus the two transactions it does not
read (the grant and the key), with the output of both checks in
[testnet-reference-ceremony.log](../contracts/warrant/evidence/testnet-reference-ceremony.log).

| What | Evidence |
|---|---|
| The operator, also the admin of this registry, deploys the instance with the three guardians' cards and grants it the registry's `manager` role, the only signature the registry needs | deploy [8b59664d...](https://stellar.expert/explorer/testnet/tx/8b59664d841e8fa3fc8defcd597a465e4f55165da8c6ca9f04151470c85d0b25), grant [1d3021c1...](https://stellar.expert/explorer/testnet/tx/1d3021c19c00594ea0141f47425c32d95fb4f446225c0d95823f11299394fdd0) |
| Round 1: each guardian's command posts its commitments with a proof of knowledge, which the contract checks (131M to 136M instructions); guardian 3 first, at 22:11 UTC, then guardian 2 and guardian 1 | guardian 1 [ebfe968b...](https://stellar.expert/explorer/testnet/tx/ebfe968bbb2a4c4f6e3a9faf93defaa48b1efe4a1a31a94da87acbfa7959a441), guardian 2 [f4a367f9...](https://stellar.expert/explorer/testnet/tx/f4a367f91724cda66223e0abc0d0ae4a2fcceab56e290aca62c06a09078f441a), guardian 3 [7431da08...](https://stellar.expert/explorer/testnet/tx/7431da0867b7d4762b6a21263c882686555e228221659497dda55fb274110b65) |
| Round 2: each guardian seals a share to each of the other two | guardian 1 [2d8c753a...](https://stellar.expert/explorer/testnet/tx/2d8c753ae8f82c2310fc8bb8389ae8b50367f71702bbf6dd35d0da1211992898), guardian 2 [45c7fea0...](https://stellar.expert/explorer/testnet/tx/45c7fea043d83670ab6975362bcff2ec27138c5f5990f6d678ddec262cb1f4a5), guardian 3 [c395850f...](https://stellar.expert/explorer/testnet/tx/c395850f1bc56f7831eec1b0fa10f19e9f022ad926b0c026faedada618fc3f24) |
| Each guardian opens its two shares, checks them against the dealers' commitments and confirms, in the order 2, 3, 1. The third confirmation computes `K` over the three dealers and writes it into the registry for auditor id 18 with `rotate_key` (`key_set`, `rotated: true`: the id had a key before) | guardian 2 [5ba55738...](https://stellar.expert/explorer/testnet/tx/5ba55738106f54c89ba2ef6cb6f6fc8bd0c9a42458c6922b17ff8812d45bdb70), guardian 3 [5307d1df...](https://stellar.expert/explorer/testnet/tx/5307d1df11f297ea67ffdb31fe65464f126cc04657f07d3394dad4d34d1060cd), guardian 1, the key [fc629415...](https://stellar.expert/explorer/testnet/tx/fc629415ed25fb0b09d600a971bc71ec970e6e450dfac68cebf3368f0cef8890) |
| `npm run verify -- --reference` and, with no network, `npm run verify -- --snapshot` on the record: 11 facts, 11 ok, 0 warnings, 0 failed. The group key `1405da53...6df94dbc` is `A_10 + A_20 + A_30`, each `K_i` is recomputed from the commitments, and the registry's key for id 18 equals `K` | no transaction |

The third confirmation paid 0.98 XLM, the other steps 0.014 to 0.12 XLM each.
The build `warrant-rfc9591` predates the refusal of a key that revealed
shares would leave to one guardian ([PROTOCOL.md](PROTOCOL.md), section 3).
With no complaint no share was revealed, so that case cannot arise here.
The pins of Dec 20 mark `warrant-rfc9591` as superseded, so, while
reference/testnet.json named this instance, `npm run verify -- --reference`
gave a warning that names what the build lacks, and checked the instance's
token, which it did not read on Dec 18: 12 facts, 11 ok, 1 warning, 0 failed.
On the record of Dec 18, which holds no reading of the token,
`npm run verify -- --snapshot` checks 11 facts (10 ok, the same warning) and
says that the token is not checked. The same three guardians then made a key
on `warrant-dec20` (section 18).

## 16. Dec 20: a rehearsal on `warrant-dec18`

On Dec 20, 2026, from 02:27 to 03:19 UTC, the runs of sections 5, 6, 12, 13
and 14 ran again on the build pinned as `warrant-dec18`, with the fixes of the
audit of Dec 18. The verification of Dec 20 found more to fix the same day,
in the contract and in the clients, and `warrant-dec20` superseded the build
(section 17); these runs stay as the record of `warrant-dec18`. The guardians
were accounts on one machine, each command its own process.

| What | Evidence |
|---|---|
| Three guardian processes make the key and prove possession of it to the registry of the #983 fix, on contract `CDQMVWYQCDACMVXZO2RMDCGYVEZAJCLQA5L7ASRFA22AWN2KW2JNU7YW`; the key is in the registry 79 s after the start | the response that completes the proof [e49f7b6d...](https://stellar.expert/explorer/testnet/tx/e49f7b6de50911956a28eeeba0582f01cff0b666b3b74df2c625ab9265340825); [testnet-pop-guardians-dec18.json](../contracts/warrant/evidence/testnet-pop-guardians-dec18.json) |
| The live `npm run demo -- --full` on contract `CBXHHPQKYB63DKMTTORBULL4TCRIYJPGMGG7UOK6RBN23UGNPR4R3HZH`, the story of section 5: `challenge_item` checks a published proof with 253.7M instructions, and `npm run verify` counts 31 facts, 29 ok and the 2 expected warnings | every line it printed: [testnet-demo-live-dec18.json](../contracts/warrant/evidence/testnet-demo-live-dec18.json) |
| Guardian 3 replaced by guardian 4, same key, on contract `CCWK5AW5DHHPDXH2F34D5V4GA7IWIOJX2OPYSTAVTZBG6JTSBV4EVXTK`; guardians 1 and 4 deliver a warrant on the transfer from before | third confirmation [40741945...](https://stellar.expert/explorer/testnet/tx/407419452ce9553a953b7387e509222590ae03e0c2afb030fb7622914afa8939), deliveries [33d28bad...](https://stellar.expert/explorer/testnet/tx/33d28bada072f2060103e33c02688b0e48f7aebe15772c051945c91d7dbdc697), [41ffb1f7...](https://stellar.expert/explorer/testnet/tx/41ffb1f789f7eb2297612fd0b2d7d583f36476d6458438750dd654d8d2b9f788); [testnet-reshare-dec18.json](../contracts/warrant/evidence/testnet-reshare-dec18.json) |
| A DKG complaint on contract `CBCOLN72LMN356VRRTLCJ6GOTVJKFYEJWU4UXC7GURJT76TENNXRDGCW`: guardian 3 seals a wrong share to guardian 1, guardian 1 complains, guardian 3 reveals the share (119.8M instructions); it matches, no guardian can compute `k` alone from the revealed share, and the key is made | complaint [992772bc...](https://stellar.expert/explorer/testnet/tx/992772bcf9babb5c7b6542781fe9738657fb6a85c8ba557e0d002f70ea2a3cc9), answer [98d8e74d...](https://stellar.expert/explorer/testnet/tx/98d8e74d3c4108cd87a11c18514e6b04e4604acb666d3815f1048dc8d53ed45c); [testnet-dkg-complaint-dec18.json](../contracts/warrant/evidence/testnet-dkg-complaint-dec18.json) |
| The two one-day deadlines set up: on instance T (`CBWYT4Q5KBRLVVYYIQKRBMKGXMIG4CTKAM6OQSG3GXPWMNLKOEKRKMV4`) guardian 3 stays silent in round 2, on instance R (`CDXGF776ZPWNQEXSA2WJSO5DCGFZSAI6C7QVTDWT2NBVMHWWVKA6UOOH`) guardian 1's complaint against guardian 3 stays unanswered; `npm run dkg-failures -- finish` can call `dkg_timeout` and `resolve_complaint` from 2026-12-21T03:02:07Z | the complaint on R [5d310b0f...](https://stellar.expert/explorer/testnet/tx/5d310b0f0bf650350a7299dfdff9095840159a3ef17fc99aa03bdb0d0ec955cf); [testnet-dkg-deadlines-setup-dec18.json](../contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec18.json) |

Every line of output of the guardian runs is in the `.log` file next to each
`.json`.

## 17. Dec 20: the build `warrant-dec20`

On Dec 20, 2026, the runs of sections 5, 6, 12, 13 and 14 ran three times on
the build pinned as `warrant-dec20`, which the reference instance runs too, with the same wasm each
time, as the guardian command changed during the day with the fixes of the
verification of Dec 20 ([INTERNAL_REVIEW.md](INTERNAL_REVIEW.md), "Later
passes"). The guardians were accounts on one machine, each command its own
process. The last runs, from 16:06 to 16:31 UTC, ran on commit
`e4424f7`; the commits after it in this version (`e1caa29`, `241f78b`) change
only what the command does with a dealer round it cannot verify, and its
messages, a path these runs do not take:

| What | Evidence |
|---|---|
| Three guardian processes make the key and prove possession of it to the registry of the #983 fix, on contract `CBKEBEFBST7EUXEHB7LH2KEBD562YTZMGDB6NYI2EAGVFNX5LWNZ2NBQ`; the key is in the registry 80 s after the start | the response that completes the proof [645c1ade...](https://stellar.expert/explorer/testnet/tx/645c1ade0597d8f85553d3d4b555082df5ddd8502b366094617dabb56ee06d9d); [testnet-pop-guardians-dec20.json](../contracts/warrant/evidence/testnet-pop-guardians-dec20.json) |
| The live `npm run demo -- --full` on contract `CAN5N2NQ2PRRLRYGJHPOQ3RXD4P2FMJVHSRKZFS52NRCCHTXV7RURGKF`, the story of section 5, recorded in [fixtures/demo](../fixtures/demo/README.md): `challenge_item` checks a published proof with 250.6M instructions, `npm run verify` counts 32 facts, 30 ok and the 2 expected warnings, and the court's evidence package is accepted | every line it printed: [run.json](../fixtures/demo/run.json); the fee of each transaction: [COSTS.md](COSTS.md) |
| Guardian 3 replaced by guardian 4, same key, on contract `CAZGCHWEPMA6OCZCUJSAEUNOMCYKCBVIUIBOWWRSFFVPTY3YWYDCKCEI`; guardians 1 and 4 deliver a warrant on the transfer from before, and the authority opens it (6.6 XLM); 40 of 40 checks pass | third confirmation [9123f7d7...](https://stellar.expert/explorer/testnet/tx/9123f7d71dd7a613a21b6e39b27d3e4f163892fa2774a75ed78492a6dc72915e), deliveries [69479355...](https://stellar.expert/explorer/testnet/tx/69479355e447ec631febc5a6e9e8e1550ec62efdf7640feb6d2cf85d54f3aae1), [4a08824d...](https://stellar.expert/explorer/testnet/tx/4a08824d91cd4daf06c2c0ec2f039c34378d53bb68e4cd3db94eb4c31c55d234); [testnet-reshare-dec20.json](../contracts/warrant/evidence/testnet-reshare-dec20.json) |
| A DKG complaint on contract `CC4Z5TPJCELRBRNVXBUAVAFORL2EPVYGRFVQQKACGZBAHG2G4UJAFV3X`: guardian 3 seals a wrong share to guardian 1, guardian 1 complains, guardian 3 reveals the share (117.7M instructions); it matches, no guardian can compute `k` alone from the revealed share, and the key is made | complaint [1f7b2351...](https://stellar.expert/explorer/testnet/tx/1f7b2351e72c65288c161de5b5f55483fb50fecfdd33f857c739e08dd79a1f75), answer [b27b1728...](https://stellar.expert/explorer/testnet/tx/b27b1728d99ab10beee808bcdb7fbcce2420307aebcebe66522d4726f89ed420); [testnet-dkg-complaint-dec20.json](../contracts/warrant/evidence/testnet-dkg-complaint-dec20.json) |
| The two one-day deadlines set up: on instance T (`CDZVGVVC4FDV5UMDJYEV6I6DZNV2DF7AKRERYXA7AW6Q25RRNLMNNBKU`) guardian 3 stays silent in round 2, on instance R (`CDCL4I34BJ4AG3ZLMRTJS4LT2WW3IOIGSFKOWHEVKBF33GQMVFBBP2TP`) guardian 1's complaint against guardian 3 stays unanswered; `npm run dkg-failures -- finish` can call `dkg_timeout` and `resolve_complaint` from 2026-12-21T16:30:02Z; it called both on Dec 22 (section 13) | the complaint on R [09abca3e...](https://stellar.expert/explorer/testnet/tx/09abca3e2740f7e492fb01f1d4687a66553592c40d5e481237e4bbccb9e6797c); [testnet-dkg-deadlines-setup-dec20.json](../contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20.json) |

The earlier runs on this build keep their files. From 14:30 to 14:55 UTC,
on commit `14967a4`, before a call authorized in an authorization entry
counted as signed (round 3, S2 and S3):
[testnet-pop-guardians-dec20-second.json](../contracts/warrant/evidence/testnet-pop-guardians-dec20-second.json) (`CAKE7VMJXFQOQJYHXGU4ICI7NWP6HHRTBYXSYO2XGW22BTQNZD6EZVK5`), [testnet-demo-live-dec20-second.json](../contracts/warrant/evidence/testnet-demo-live-dec20-second.json) (`CDNW2TJW7ML4FDCEJV5223DEJMJ5CM4J2G4T2JEU2VRFVUS2DA55PPF5`, 32 facts, 30 ok and 2 expected warnings), [testnet-reshare-dec20-second.json](../contracts/warrant/evidence/testnet-reshare-dec20-second.json) (`CDDGXVDYNTC35KTL4EIX2WAN7YO4V3PT7YH74QZRWWNKE2RY6PYHYWVU`), [testnet-dkg-complaint-dec20-second.json](../contracts/warrant/evidence/testnet-dkg-complaint-dec20-second.json) (`CBGXXY7MPUQGP4NRSAMT2FUYLYK6DF6WW44ZJG7W2N553IKEWOGFLC2Z`) and [testnet-dkg-deadlines-setup-dec20-second.json](../contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20-second.json) (T `CC4RTSSTJIQ2LXXJAB3YBPUPIDFVG2TKT7GRRX3SHPPQR433HVNMRXKQ`, R `CAFQOGPQKTZZAIHSIFAVLP3PVNNZRDN3UUVXEIYNZN2PDPDDXNOQLRN4`).
From 11:14 to 11:45 UTC, before a DKG complaint was answered
only when the accuser signed it, the first of them uploading this build's wasm
([a27fb5bb...](https://stellar.expert/explorer/testnet/tx/a27fb5bbe66fa4159b699e5ab888fb39142419213539fc38fa5b1bab2bc11734)):
[testnet-pop-guardians-dec20-first.json](../contracts/warrant/evidence/testnet-pop-guardians-dec20-first.json) (`CD6CRFCHYCZ7RZQJD5GC3PI454XG372UR3RYSSWCCTAFNTFCXM2JRRBK`), [testnet-demo-live-dec20-first.json](../contracts/warrant/evidence/testnet-demo-live-dec20-first.json) (`CBAB4GGTDGZOZB4IL6H2KJSLMTGANRE63BEZHMPY7SB76IRACVLRRHUU`, 32 facts, 30 ok and 2 expected warnings), [testnet-reshare-dec20-first.json](../contracts/warrant/evidence/testnet-reshare-dec20-first.json) (`CCUFKFGS54WUQPI6SELBASTU75HXRBUU3IM7O3FVRNXV4JO55NQNZ25A`), [testnet-dkg-complaint-dec20-first.json](../contracts/warrant/evidence/testnet-dkg-complaint-dec20-first.json) (`CAEXZCEK3N6LSLR4NU3VPFDXWDEYD5MAL553S2CDB7HTSVLRQWSGHLMU`) and [testnet-dkg-deadlines-setup-dec20-first.json](../contracts/warrant/evidence/testnet-dkg-deadlines-setup-dec20-first.json) (T `CDSJNC4N2YXKYRY7CKSC5J472XKIXQ4B6SW4R2HJ3SK2U2GW6YMRJ55Q`, R `CBQHVVA62UN5WP4BGQVYJ3RCEMDJGF6E2WOXPBP7IEFCSMHCS6SHKVEE`).

On this build's wasm, the largest bundle a publication accepts emits 16,044
of the 16,384 bytes of events a transaction may carry
([INTERFACE.md](../contracts/warrant/INTERFACE.md), section 10). Every line
of output of the guardian runs is in the `.log` file next to each `.json`.

## 18. Dec 22: the key ceremony of the reference instance on `warrant-dec20`

The three guardians of section 15 made a key again on an instance of
`warrant-dec20`, which [reference/testnet.json](../reference/testnet.json) names
since: contract `CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX`,
the pinned build `warrant-dec20` in `V080` mode, on auditor id 21 of the
registry of the gate runs (section 1),
`CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU`. Each guardian ran
the commands of the guides on their own computer with their own testnet
account: guardian 1, otavioturatti, the author; guardian 2, kristen; guardian
3, Arthur. The ceremony ran on Dec 22, 2026, from 01:31 to 12:55 UTC, in epoch
1, with no complaint. After the key was made we read the instance back from
the testnet, read-only, into
[contracts/warrant/evidence/testnet-reference-ceremony-dec22.json](../contracts/warrant/evidence/testnet-reference-ceremony-dec22.json),
the snapshot that `npm run verify` reads plus the transactions it does not
read, with the output of both checks in
[testnet-reference-ceremony-dec22.log](../contracts/warrant/evidence/testnet-reference-ceremony-dec22.log).

| What | Evidence |
|---|---|
| The operator deploys the instance with the three guardians' cards and grants it the registry's `manager` role, the only signature the registry needs | deploy [362808fd...](https://stellar.expert/explorer/testnet/tx/362808fdb6fa151abdfe47f898a429356ead0c03055b2d233085b6729f1a3610), grant [8908283b...](https://stellar.expert/explorer/testnet/tx/8908283bfe327a2dd01f36610c8d7405ac60568d0755f8213a428de5691dcae3) |
| Round 1: each guardian's command posts its commitments with a proof of knowledge, which the contract checks (125.8M to 136.1M instructions); guardian 1 first, at 01:31 UTC, then guardian 2 and guardian 3 | guardian 1 [a3fa7b8a...](https://stellar.expert/explorer/testnet/tx/a3fa7b8aff73448e7402c7b12332d079755f4d52fbdd451a8d10af3480b111e9), guardian 2 [ae6d26af...](https://stellar.expert/explorer/testnet/tx/ae6d26af4e1cca32efbc953f31094b3d9d7b133634ec397e6a2e07b26eb61551), guardian 3 [3bace189...](https://stellar.expert/explorer/testnet/tx/3bace189e1a34dea4a962c8776fa266f16d3bf55dd76496bbf159183ec29d4df) |
| Round 2: each guardian seals a share to each of the other two | guardian 1 [1a5e5fa1...](https://stellar.expert/explorer/testnet/tx/1a5e5fa13782f1cb617c424f031a13400e6fd3774528295149695d0dbd3663a5), guardian 2 [0d969a7e...](https://stellar.expert/explorer/testnet/tx/0d969a7ed77a4b7ec797e01f22139e5b2b48d5f7737de17d35dae68c99a9ff41), guardian 3 [a6bdf775...](https://stellar.expert/explorer/testnet/tx/a6bdf7757e19e11438a7fcebc9d839cb8076da4bea792e3147fb6a59f74c8d5f) |
| Each guardian opens its two shares, checks them against the dealers' commitments and confirms, in the order 2, 1, 3. The third confirmation computes `K` over the three dealers and writes it into the registry for auditor id 21 with `register_key` (`key_set`, `rotated: false`: the id was new) | guardian 2 [3e29fad6...](https://stellar.expert/explorer/testnet/tx/3e29fad6332c241ab6f630e175ee7e86047c7bf4ab148375ed7808e9143a163f), guardian 1 [c77433fb...](https://stellar.expert/explorer/testnet/tx/c77433fbbf5d10f4ccc38dbeb669c12516a45b997b631b70b14c539aaa71958a), guardian 3, the key [7031d319...](https://stellar.expert/explorer/testnet/tx/7031d3198cb586676cc36e4bf53b6baf53069c75b52c11d38a87b50b7d4001f9) |
| `npm run verify -- --reference` and, with no network, `npm run verify -- --snapshot` on the record: 12 facts, 12 ok, 0 warnings, 0 failed. The group key `1fa2029d...7d229362` is `A_10 + A_20 + A_30`, each `K_i` is recomputed from the commitments, and the registry's key for id 21 equals `K` | no transaction |

Those 12 facts are the key ceremony's. Since the warrant of section 19,
`npm run verify -- --reference` checked 27 facts on this instance, all ok
(Dec 23, 2026). On Dec 27, with both warrants and the guardian replacement, it
prints "50 facts checked: 49 ok, 1 warnings (misbehaviour or lateness the contract recorded, a superseded build, or someone who can replace the registry's key), 0 failed", and with `--history`
"94 facts checked: 93 ok, 1 warnings (misbehaviour or lateness the contract recorded, a superseded build, or someone who can replace the registry's key), 0 failed". The warning: the author's
account was then the registry's admin and a manager, so it could replace the key
for future transfers ([THREAT_MODEL.md](THREAT_MODEL.md), "Registry admin"). It
gave up both roles on Dec 28, 2026, and the warning is gone (section 29).

The first five ceremony steps paid 0.17 to 22 XLM each and the first two
confirmations 2.93 XLM each. The third confirmation, which made the key and
wrote it into the registry, charged 707.2455292 XLM of test lumens. Its
simulation asked a resource fee of about 748 XLM, more than the 32-bit fee
field of a Stellar transaction can hold (4,294,967,295 stroops, about 429.5
XLM), so guardian 3's command first stopped with `XDR Write Error: invalid u32
value` before sending anything. Commit `8dd4613` changes
`packages/chain/src/tx.ts`: a call whose resource fee passes that field is
sent as a fee bump signed by the same account, whose fee field is 64 bits
(tests in `packages/chain/test/tx.test.ts`). With it, guardian 3's
confirmation went through as the fee bump
[7031d319...](https://stellar.expert/explorer/testnet/tx/7031d3198cb586676cc36e4bf53b6baf53069c75b52c11d38a87b50b7d4001f9),
on Dec 22, 2026 at 12:55:27 UTC.

Most of such a fee is rent, and on Dec 22, 2026 the testnet's rent for entries
kept for months was very high: that day, simulating an extension of the 117 KB
`warrant-dec20` wasm from 60 to 120 days asked about 98,654 XLM, and extending
the reference instance's entry to 180 days about 360 XLM, so a write kept for
months could cost hundreds of XLM of test lumens. On Dec 23 the same kind of
extension simulated far lower, the wasm to 90 days at 37.9 XLM, because
testnet rent moves with the network's state. These are testnet rates, not
mainnet prices ([COSTS.md](COSTS.md)).

This build refuses a key that revealed shares would leave to one guardian
([PROTOCOL.md](PROTOCOL.md), section 3), which the instance of section 15
predates; it stays on the testnet with its key in auditor id 18.

## 19. Dec 23: the first warrant on the reference instance

The first warrant on the reference instance of section 18 (contract
`CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX`), over a real confidential transfer under auditor id 21,
the guardians' key. Two throwaway accounts made for it (Friendbot) registered
on the instance's token `CCHZWMJRU6TCJ3GJ7OQCZLOIEDQAZ6T6ILRAEPMR5ERSVI56RGSMJHLO` under auditor id 21, and one
sent the other 42.5 XLM confidentially: transaction [8e2ba4f0...](https://stellar.expert/explorer/testnet/tx/8e2ba4f0b6d1970fd6fdb8ad91fe568a89891cbc9053880484712fde88a63bca), event 0,
its amount encrypted to the group key and visible on chain only as
ciphertexts. The authority is a fiction made for the test, "Example Court,
testnet fiction" (`GAOIGWODRUGCITOJKLLEMCZ4JHLUPDCGMJ52OGE7EWHY3ZY4W2LZERAQ`); its order, labelled testnet fiction, names that
one transfer. Guardians 1 (otavioturatti) and 3 (Arthur) each reviewed and
approved it with `npm run guardian` on their own computer; guardian 2 did not
take part, as 2 of 3 is enough. The reads after the notice date are in
[contracts/warrant/evidence/testnet-reference-warrant-dec23.json](../contracts/warrant/evidence/testnet-reference-warrant-dec23.json), the
authority's evidence package (amount, `r_transfer` and the deliveries it
combined, no balance, no secret key) in
[testnet-reference-warrant-dec23-evidence.json](../contracts/warrant/evidence/testnet-reference-warrant-dec23-evidence.json), and the output of the checks in
[testnet-reference-warrant-dec23.log](../contracts/warrant/evidence/testnet-reference-warrant-dec23.log).

| What | Evidence |
|---|---|
| The authority registers with a proof of possession of its key, checked on chain, and opens warrant 1 over the one transfer: the scope is sealed under its hash, and the order text is sealed to each guardian under a salted commitment (`legal_basis_hash` `7cff7019...`) | register [97d0a6d7...](https://stellar.expert/explorer/testnet/tx/97d0a6d784a69bcf33a2d6af314afb7d7033a79d08186991d7020d0b6000aa32); open [a93c8e7d...](https://stellar.expert/explorer/testnet/tx/a93c8e7d51bea6cdfddc689dc192592042258b03f3c4ea9979af8df032303c51) |
| Guardian 1's review opens the order and the scope with its own key and checks them; its approval first endorses the pending authority, then votes | endorse [883e4d8a...](https://stellar.expert/explorer/testnet/tx/883e4d8a43c2e30808c2b2f2a6dab44423580d1e7f7e2eb62f7c79d61092c8b7), vote [e9661a91...](https://stellar.expert/explorer/testnet/tx/e9661a915d70dc8ca2b67b5c931243d29b4dcb2daacf3eef714ab995d7211c02) |
| Guardian 3 does the same; its endorsement is the second, which makes the authority `Active`, and its vote approves the warrant (2 of 3) | endorse [e1cc6176...](https://stellar.expert/explorer/testnet/tx/e1cc6176e3e80da663232d5cbc13953f17fd575d6a8eea46a5238f8981a2e29b), vote and approval [d7130ac5...](https://stellar.expert/explorer/testnet/tx/d7130ac51967db574e97d66b04b963cf361991e413a67717d530653c547114fc) |
| Each guardian delivers its encrypted partial for the event with an 80-byte proof, sealed to the authority and the guardians, and commits to it on chain | guardian 3 [250dc5c9...](https://stellar.expert/explorer/testnet/tx/250dc5c936fe20dc30358335ed3bf70dc1ace7d52b6941141a53d7a0ce4590d8), guardian 1 [c26f1403...](https://stellar.expert/explorer/testnet/tx/c26f1403f201f791c52686333b0e6da0be044264628499ff76325d0f42eec09e) |
| `npm run authority -- result 1` opens both deliveries, both proofs valid, and combines guardians 1 and 3: amount 425,000,000 stroops, the 42.5 XLM sent, and `C_transfer` opens with it | no transaction |
| At the notice date, 03:43:42 UTC (00:43:42 in Brasilia), guardian 1's `npm run guardian -- next`, waiting on its computer, reveals the scope and publishes both delivery bundles, 20 s later; the warrant would have been `LATE` after 03:44:42 UTC. The contract checks each item against the revealed scope: no violation. The authority's `npm run authority -- publish 1 --record`, started at 03:43:51 UTC, found the trail published and published the order text with its salt in [reference/testnet.json](../reference/testnet.json), where it opens the commitment on chain | reveal [f99a7778...](https://stellar.expert/explorer/testnet/tx/f99a7778cbd17709bad496cb05d4b6dfef4a9e5a0c415db76cc6c5a7eab70e33) (guardian 1's `next`, 03:43:52 UTC); bundles [b932f978...](https://stellar.expert/explorer/testnet/tx/b932f978db7cd41a9ce4ebf1f8a129301086c5a0a693a0dfc90e1b7a76d5622d) (guardian 1's `next`, 03:43:57 UTC), [195d4477...](https://stellar.expert/explorer/testnet/tx/195d4477e7626b77d28700f8980ab29811db7cfddd70890c38ac9f8daaad0e0f) (guardian 1's `next`, 03:44:02 UTC) |
| `npm run verify -- --reference --evidence` on the evidence package, and with no network `npm run verify -- --snapshot` on the record with the same package: 35 facts, 35 ok, 0 warnings, 0 failed, state `Published`, 0 violations, evidence `ACCEPTED` (the published scope binds the event to warrant 1, and the opening matches `C_transfer`) | no transaction |

The guardians paid 0.0027 to 0.14 XLM a transaction for the endorsements,
votes and deliveries, and guardian 1 0.12 XLM for the reveal and 0.23 XLM for
each bundle; the authority paid 0.12 XLM to register and 0.24 XLM to open.
The transfer and the accounts' registrations cost less than 0.03 XLM each.

## 20. Dec 23: the demo's window, measured again, and the recorded demo kept alive

A judge who ran `npm run demo` on a loaded Windows 11 computer saw it fail
three times out of three: 65 s to approve and deliver was not enough when
guardian 1's `review` alone took about 40 s, the warrant expired, and a run
started again kept the expired warrant and failed the same way. The demo now
gives the guardians 180 s (240 s with `--full`, and 50 s more before the first
notice date for the extension), a run started again opens a fresh warrant when
the saved one expired without two deliveries, and both demo guardians stop at
the expiry with an error instead of waiting to the end of their `--wait`.
Measured on the Linux VM of section 10 (Node 22.24, 8 cores), on the testnet
with fresh accounts; every line the runs printed is in
[testnet-demo-live-dec23.json](../contracts/warrant/evidence/testnet-demo-live-dec23.json),
[testnet-demo-live-dec23-full.json](../contracts/warrant/evidence/testnet-demo-live-dec23-full.json),
[testnet-demo-resume-dec23-interrupted.log](../contracts/warrant/evidence/testnet-demo-resume-dec23-interrupted.log) and
[testnet-demo-resume-dec23.json](../contracts/warrant/evidence/testnet-demo-resume-dec23.json):

| Run | Time | Contract |
|---|---|---|
| `npm run demo -- --fresh` | 6 min 15 s, of which 2 min 55 s is the countdown to the notice date plus its grace | `CASH4HN5SLKQHUOC55I2XXBTVCA3OULG776QFJOYPMBWYTGTNZ7KV2GN` |
| `npm run demo -- --fresh --full` | 8 min 41 s, of which 4 min 51 s is the countdown to the moved notice date plus its grace; `challenge_item` and the court's evidence package as in section 5 | `CDG4JAGKRSB4LESNBELKM76VVD47C5ZDNFW2SC2UI35TQH572DPPGQCD` |
| A run stopped (its process group killed) right after warrant 1 opened, then `npm run demo` again after its expiry | the second run printed "warrant 1 expired with 0 of 2 deliveries: opening a fresh warrant", opened warrant 2 and finished in 3 min 59 s: 34 facts, 32 ok and the 2 expected warnings, evidence `ACCEPTED` | `CAKZ3JZMXT3BA5SEDQKRSQJZ7NKNG2J5QJZCNY6IOO6OJVZCGKDFBHZE`; warrant 1 [524bcede...](https://stellar.expert/explorer/testnet/tx/524bcede71af46fa9a1ea4daa900255cf674e46838b98da462cf2dffd4573cc6), warrant 2 [1bb058ce...](https://stellar.expert/explorer/testnet/tx/1bb058ced5a06b68b1e8766a93039fee6214c7c89c1f8e80fa9f36280426d1c6) |

The token and the registry of the recorded `npm run demo -- --full` of
section 17 (contract `CAN5N2NQ2PRRLRYGJHPOQ3RXD4P2FMJVHSRKZFS52NRCCHTXV7RURGKF`,
token `CAOPNE72G5FWYVXKYCDZSMLBNDOYOWNA5TOWIJQ2DBIB27LWUOSUH7M4`, registry
`CA4TSNPFLJOIBXFIAQCSV6DHORUUMNKFAQQC2DK6KTPUKQ67PHGILIXX`) had about 4 days
left. One `extend_footprint_ttl` on Dec 23, 2026 at 16:34 UTC extended to
about 90 days the three instances and the 29 other persistent entries of those
contracts that the recorded run's 42 transactions touched and that were still
live: [895c7701...](https://stellar.expert/explorer/testnet/tx/895c7701f4d41d8aba4d0dc4db1cdbf0012f749a55dfd2719bbd27f73471614d),
ledger 6404000, simulated at 1.72 XLM and charged 1.4968 XLM, paid by the
issuer of the default demo above ([testnet-demo-ttl-dec23.json](../contracts/warrant/evidence/testnet-demo-ttl-dec23.json)). Their wasm already had 166 to 169 days.
`npm run doctor` on these contracts then gave "live, about 90 days left" for
each instance.

## 21. Dec 23: a guardian of the reference instance replaced, same key

The first redistribution between different people on different computers. On
the reference instance of sections 18 and 19 (contract
`CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX`), guardian 1,
otavioturatti (the author of Countersign), left, and Sec.Esp, a person from outside
the project whom the author invited, took the seat. Guardians 2 (kristen) and 3 (Arthur)
stayed. The three ran `npm run guardian` on their own computers; the author's
account sent no transaction. The cards had been published first, in
[reference/cards](../reference/cards), and the proposal on chain carries those same three. The state after
the swap is in
[contracts/warrant/evidence/testnet-reference-swap-dec23.json](../contracts/warrant/evidence/testnet-reference-swap-dec23.json).

| Time (UTC) | What | Transaction |
|---|---|---|
| 22:20:53 | Guardian 2 proposes the three cards (`npm run guardian -- reshare --cards ...`) | [b39e8eec...](https://stellar.expert/explorer/testnet/tx/b39e8eecedf068bff905a06abd791f5d36a285eab339ed7fc1df2651bfdd6a13) |
| 22:25:38 | Guardian 3 approves the cards it was shown, the second approval of three | [d4501dd5...](https://stellar.expert/explorer/testnet/tx/d4501dd5a4880fa6862935ed5c561e8808e2e4f27ba8e40e519a88c049497331) |
| 22:25:43 | Guardian 3 deals its share to the three new guardians | [74dc3602...](https://stellar.expert/explorer/testnet/tx/74dc3602d085eace2c00065295eac563c10d4508aad9ef9085433c38a8c4e33a) |
| 22:27:53 | Guardian 2 deals its share | [43350cbb...](https://stellar.expert/explorer/testnet/tx/43350cbbd85aa5bad8c2e11bdad6412a6f9b03757aa4287c034380c6fd5da3c3) |
| 22:27:58 | Guardian 2 confirms its new share with a proof | [f0c75ed0...](https://stellar.expert/explorer/testnet/tx/f0c75ed0fdd35d681ef1ca6987f1ab60c01023104a65f0f166100c8c97a78ad4) |
| 22:28:08 | Guardian 3 confirms | [1ce30445...](https://stellar.expert/explorer/testnet/tx/1ce30445c9c805490fc5080bbe18d95323dfb47eeafed7c1b08c230b0e406823) |
| 22:28:13 | Guardian 1, Sec.Esp, confirms, which starts generation 2. Its first try, in the same seconds as guardian 3's confirmation, failed on chain ([dbc72105...](https://stellar.expert/explorer/testnet/tx/dbc72105661490d254f3c3744a1ff715e1014b94df2069bdacbd7a008b87e808)); its command sent it again | [7a90aa37...](https://stellar.expert/explorer/testnet/tx/7a90aa3757e737237b8bd6d8512a67aa14dee829658e0b61629e7dbb2d6330c1) |

From the proposal to generation 2: 7 min 20 s. The group key and the key in
the registry are the ones of section 18, and the registry was not called.
`npm run verify -- --reference` then checked 34 facts, all ok: among them, that
each dealer redistributed its own share of generation 1, and that the three new
`K_i` recomputed from the dealings equal the contract's.
`npm run verify -- --snapshot contracts/warrant/evidence/testnet-reference-swap-dec23.json`
gives the same 34 with no network.

The three guardians then proved their seats the same evening: each signed, with
the guardian account (`npm run guardian -- prove <github-user>`, SEP-53), a
text naming a GitHub account, and posted it from that account in
[issue 1](https://github.com/otavioturatti/countersign/issues/1): guardian 1 as
[Tiagueira-fr](https://github.com/otavioturatti/countersign/issues/1#issuecomment-8011567244),
guardian 2 as [pavarinekristen](https://github.com/otavioturatti/countersign/issues/1#issuecomment-8011681913),
guardian 3 as [arthurr-arauj](https://github.com/otavioturatti/countersign/issues/1#issuecomment-8011396983).
`npm run guardian-proofs` checks [reference/guardian-proofs.json](../reference/guardian-proofs.json):
the seat on the instance, the signature and who posted it, 9 checks, all ok.
The author's own proof, posted in the same issue before the swap, names the seat the author
has since left, so it is history and not in that file.

What it does not show: that the author's old share is gone. The contract cannot erase it; the guardian command does, with the
instance file that names the author in `previousGuardians`, and nobody outside
can check that. Kept with another old share of generation 1, it would still
open every transfer under this key ([THREAT_MODEL.md](THREAT_MODEL.md)). The
three guardians were all chosen by the author, and two are the author's friends.

## 22. Dec 23: the new guardian opens a transfer from before it joined

The first warrant under generation 2 on the reference instance. The authority
of section 19 (testnet fiction) asked for the transfer of section 19 again,
[8e2ba4f0...](https://stellar.expert/explorer/testnet/tx/8e2ba4f0b6d1970fd6fdb8ad91fe568a89891cbc9053880484712fde88a63bca), sent
when guardian 1 was still the author. Guardians 1 (Sec.Esp, who joined in section 21)
and 2 (kristen) approved it, each with `npm run guardian` on their own computer; guardian 3 did not
take part. The reads after the notice date are in
[contracts/warrant/evidence/testnet-reference-warrant2-dec23.json](../contracts/warrant/evidence/testnet-reference-warrant2-dec23.json)
and the authority's evidence package in
[testnet-reference-warrant2-dec23-evidence.json](../contracts/warrant/evidence/testnet-reference-warrant2-dec23-evidence.json).

| Time (UTC) | What | Transaction |
|---|---|---|
| 22:54:33 | The authority opens warrant 2 over the one transfer | [123e0124...](https://stellar.expert/explorer/testnet/tx/123e012448048c47b18b85d595fd8f3bb747265e531a97b4265c157d4dd1877f) |
| 23:05:33 | Guardian 1 approves | [5e764e1c...](https://stellar.expert/explorer/testnet/tx/5e764e1c22cadfece2254ab4906464b3064671dd464b2dcaa38840224bd8207e) |
| 23:05:38 | Guardian 2 approves, the second approval | [cd93bcbf...](https://stellar.expert/explorer/testnet/tx/cd93bcbf99cd91f19a890c430f32ba75acd57884b42419b8025c77bb18e225e2) |
| 23:05:43 | Guardian 2 delivers its part | [03453a13...](https://stellar.expert/explorer/testnet/tx/03453a13bbd1e2f76312668ae549cb05bc56d81685ea7b192fe60743f160bbf4) |
| 23:05:53 | Guardian 1 delivers its part | [6bd1df2c...](https://stellar.expert/explorer/testnet/tx/6bd1df2cfc438ae1ecb41b4d2e966edd02370b83f86c8549c339de3b78368b77) |
| 23:59:28 | After the notice date (23:59:23) the authority reveals the scope | [422b5495...](https://stellar.expert/explorer/testnet/tx/422b54950f1e56ef057ae6a4c771c7f23ead53fc2e34e6833607026305a78e7d) |
| 23:59:33 | The authority publishes guardian 2's delivery | [9f07fa9b...](https://stellar.expert/explorer/testnet/tx/9f07fa9b8712c8822f8b6890cff5af57816dbc4457b86b44959b9cb3862dc746) |
| 23:59:38 | Guardian 1's command publishes its own; the authority's transaction for the same delivery, at the same second, failed ([20cfa6bb...](https://stellar.expert/explorer/testnet/tx/20cfa6bbd913d004758773a857e0d525a9f4279c271318ab4b2fbf7bd478d650)) | [a33cfac1...](https://stellar.expert/explorer/testnet/tx/a33cfac1ef0c0da4284c8fbb37be731aeb54173fcb4f4b106381f3f9058418d9) |

`npm run authority -- result 2` combined the parts of guardians 1 and 2, both
proofs valid: 425,000,000 stroops, the 42.5 XLM sent, the amount guardians 1
(then the author) and 3 had opened in section 19, and `C_transfer` opens with it. The trail was not
late and has 0 violations. `npm run verify -- --reference` then checked 49
facts, all ok. It is a test between throwaway accounts, not a real order.

## 23. Dec 27: a two-key authority and an organisation's seat

`npm run demo:joint`, with an ordinary warrant on `warrant-dec20`, contract
`CCCHTUASTELEJZ57LYSBAZFKOGPQCVA7CYC5DHLGEAANCTUPGRSBOSMO`. The contract has
no rule about them: each write needs the authorization of the account that sends it,
and these two accounts are set on the ledger to need two signatures. Record:
[reference/joint-testnet.json](../reference/joint-testnet.json). The same file
holds a second run, on another contract, where the requester and the court
signed in separate processes; it is described after this one. We added both accounts after
reading another entry that already had its own version of them ([PRIOR_ART.md](PRIOR_ART.md#another-entry-with-the-same-goal)).

| What | Evidence |
|---|---|
| The authority's account needs two keys, the requester's and the court's | [8697d484...](https://stellar.expert/explorer/testnet/tx/8697d4840be03a259511dbc31164f6e09e90312dfcf8df20b5292c0274b05861) |
| The organisation's account: three officers, any two must sign, its own key signs nothing | [b9d016e6...](https://stellar.expert/explorer/testnet/tx/b9d016e6cf4e1843a13073308c68b8f48d391f81d4ae2f4496098cdb78391847) |
| Countersign deployed, with the organisation as guardian 3 | [67e22a1d...](https://stellar.expert/explorer/testnet/tx/67e22a1dd971710f13e63da9e44f8e558582a0077503dc1ee895570d0764c38e) |
| Key ceremony: what guardian 3 sent, each signed by officers 1 and 2 | [bad3e385...](https://stellar.expert/explorer/testnet/tx/bad3e385577be0599d9d105b20cbecf628a4528b6f30bfab2efb2749abb3657e), [05f79c57...](https://stellar.expert/explorer/testnet/tx/05f79c57fc60728410df3b03b6a281c5c96c1108485ed1672016c95cb800730f), [867ae102...](https://stellar.expert/explorer/testnet/tx/867ae102c24ded5b6bc4f4b034bb595cc2e6761dd6e162feea21cbc896993dfd) |
| A confidential transfer of 25 XLM | [0d80380d...](https://stellar.expert/explorer/testnet/tx/0d80380d8306c1ee7409f21716089cdf54d334abee10cee1df7ca0c2d5f23d72) |
| `open_warrant` signed by the requester alone | Refused with `txBadAuth`; it entered no ledger, so there is no transaction to link |
| The authority registers, and opens warrant 1, both keys signing | [eaa80f0a...](https://stellar.expert/explorer/testnet/tx/eaa80f0a7a1b0aecc112d2f4cbab4db44247867b3292e5844251426acbf5b590), [deb784b3...](https://stellar.expert/explorer/testnet/tx/deb784b3a2f0be36f4c5b9237beac08de59dce0687b6cddaebf0b6182f56e8ed) |
| `approve` signed by one officer alone | Refused with `txBadAuth`; it entered no ledger |
| Guardian 1 approves and delivers | [5f588b28...](https://stellar.expert/explorer/testnet/tx/5f588b285ebb47c35b9c3748f09360a0faa6cf9b1e27494be66548079acaabc2), [eecf56eb...](https://stellar.expert/explorer/testnet/tx/eecf56eb26b24e206f0f54359f97f0b1337ef7866a2c6e3deb2c527aab1b4cd5) |
| The organisation approves and delivers, two officers signing | [00045baf...](https://stellar.expert/explorer/testnet/tx/00045bafbcbb879c88f2043ca33b47b36198caf515f6ecac593551fa746d56da), [5528c4d6...](https://stellar.expert/explorer/testnet/tx/5528c4d6bd50c35f951ffe0f39b684b13ec48589a4d0cac3b701be74cbbc966a) |
| At the notice date the joint authority reveals the scope and publishes both deliveries | [4aed42b5...](https://stellar.expert/explorer/testnet/tx/4aed42b55b342f790e41034d719e7881d7095ad18ddc525a86f6437828557b1b), [a87cdc51...](https://stellar.expert/explorer/testnet/tx/a87cdc519c85c742ad4c2232b61d75e18c96fafddfbf219b4a16d35600fda078), [8e350bcb...](https://stellar.expert/explorer/testnet/tx/8e350bcb2117d9b96f56bb4205abff4810802c2457ac1189b232ed4f038c0339) |

The authority opened 25 XLM, what the sender's wallet had sent, and the same
balance after it as the wallet's. For the two refused attempts the record keeps the signed envelope and
the network's answer: the RPC then said `NOT_FOUND` for them and the
account's sequence number was not used. Nothing on the ledger can confirm
that answer; what the ledger shows is the reason, the accounts' signers and
thresholds.

**The requester and the court in separate processes.**
`npm run demo:joint -- --separate --record`, on a fresh instance, contract
`CDMBVEJWLMI4U4CDWL5VUREZVIU2X42JTLNHKCIKPTJANAHROZTYNK5B`, with a checked warrant on `warrant-dec27`, 12 min 53 s. On testnet, a
requester and a court signed every transaction of a joint authority (register,
open, extend, publish) in separate processes, each holding only its own key,
passing a file between them. Both processes ran on one computer; the commands
are made for two. The requester's process ran `npm run authority` with
`--handoff`, which signs into a file; the court's ran `npm run cosign`, which
signs that file and sends it.

| Command of the requester | What both signed | Evidence |
|---|---|---|
| `joint --cosigner` | Before the hand-offs, by the requester's key alone: the authority's account set to need two keys, the requester's and the court's | [ff7ffd33...](https://stellar.expert/explorer/testnet/tx/ff7ffd33ab8f7ca8a248f36346ea231eb4a8efc90d7eb290d07d8a7ee419c4a9) |
| `register --handoff` | `propose_authority` | [a4543737...](https://stellar.expert/explorer/testnet/tx/a4543737bcdf6d6d2dc98c6f66516947c6d4d2fbf079d5787f2f7a6961f3efb9) |
| `open --handoff` | `open_checked_warrant`, warrant 1 | [aa88293f...](https://stellar.expert/explorer/testnet/tx/aa88293fe1ebdee0c763b2bcd438c638a2a43b8a78a9e416d78e6125b58b0974) |
| `extend --handoff` | `request_extension`, a later notice date | [154d7794...](https://stellar.expert/explorer/testnet/tx/154d7794b02948ab39e3899843a02dd1ec691dcdf1d802daacc9589625541667) |
| `publish --handoff` | `reveal_scope`: the parts have been on chain since they were posted, so there is no delivery left to publish | [959269e8...](https://stellar.expert/explorer/testnet/tx/959269e86459608504bc98e7a5033b820aa48c3b9b07f9d2208de6ed9f006614) |

The contract verified the eight parts of each of guardians 1 and 2 when they were posted. The
requester's process opened 12.5 XLM, what the sender's wallet had sent. An earlier run of the same day, with an ordinary
warrant on `warrant-dec20` (contract `CBUCLHFYP3X263RQBT3HLCZ3L6NFJBO4YMA2V4NZPIEWDBXTXYU6MGRD`), was the record until this one replaced it; it is kept in
[testnet-joint-separate-dec27-first.json](../contracts/warrant/evidence/testnet-joint-separate-dec27-first.json).

**Checking both runs.** `npm run verify -- --joint --offline` checks the record
alone. Without `--offline` it also reads the signers, the warrants and the code
of both contracts from the testnet, and with `--history` it checked 30
transactions, the 26 of the main run and the 4 handed off, in two of the
network's history archives. On Dec 27 it prints "71 facts checked: 69 ok, 2 warnings (misbehaviour or lateness the contract recorded, a superseded build, or someone who can replace the registry's key), 0 failed": in each
of the two instances, the test account that set it up can still replace the registry's key. The second run's
account setup is linked above but is not among those 30, and its record does
not list its deployment, key ceremony, transfer or guardians' transactions.

What they do not show: one computer played every part, each with its own key
and folder; two real computers were not tried. In the second run the script
passed the files and ran `cosign` with `--yes`, so the question it asks a
person was not exercised, and the script played the guardians through the
library. The files of that run carried the transfers and the order too, and `cosign`
recomputed their hashes before it signed; a mismatch, which it refuses, is in the tests only. In the main run the demo signed for the officers in one process,
through the library: `npm run guardian` has no hand-off between officers. After
the main run, a test of the commands registered one more joint authority on
that instance, labelled "CLI check"
([10f39cd8...](https://stellar.expert/explorer/testnet/tx/10f39cd805ee0f920c71bc90acc7634efad1f12790aefeb71b52dd1ece148df9)):
no guardian endorsed it and it opened no warrant. The other limits are in
[THREAT_MODEL.md](THREAT_MODEL.md), "Joint accounts".

<a id="24-dec-27-18-attacks-sent-to-the-testnet"></a>

## 24. Dec 27 and 28: attacks sent to the testnet

`npm run attacks` makes a fresh instance and sends each attack as a real
transaction, which the network applies and which fails because the contract
refuses it. Two runs are recorded: 27 attacks on `warrant-dec27`, the build
new instances get, and before that 18 of them on `warrant-dec20`, the build
of the reference instance.

**On `warrant-dec27`, 27 attacks.** From 02:00 to 02:15 UTC on Dec 28, contract
`CAD6Q5BEJDAHXAETHD4QOITA4I3T7XL2CRFHRVNW7PNLH3PRPEHD3YSM`. Record:
[contracts/warrant/evidence/testnet-attacks.json](../contracts/warrant/evidence/testnet-attacks.json).
These 18 are the ones of the earlier run, and got the same answers:

| What was tried | The contract's answer | Transaction |
|---|---|---|
| During the key ceremony, guardian 1 posts its part a second time | `AlreadyPosted` (2) | [df8af162...](https://stellar.expert/explorer/testnet/tx/df8af162fcfd2bf91454817ea7a30ebc025c2cc4b57e6df6ba6184fbc19eb6bd) |
| During the key ceremony, guardian 3 posts a copy of guardian 1's part as its own, without knowing the secret behind it | `BadProof` (11) | [d9c33feb...](https://stellar.expert/explorer/testnet/tx/d9c33feb9a6499ed2db2d1c1dec9c07df5f1e0a900d8543bce85cb57781cc98b) |
| Someone who is not a guardian approves a warrant | `NotGuardian` (1) | [d6d84bd1...](https://stellar.expert/explorer/testnet/tx/d6d84bd1bfe9c36816cdab814f3241d6ecddfbd16a6e9085299d4694037d2fcd) |
| A guardian delivers its part before the warrant has two approvals | `NotApproved` (8) | [7b63512b...](https://stellar.expert/explorer/testnet/tx/7b63512b7efd7fef4d3fb2e59ac178089bd2a2a775ff7004d27c390f9dd44395) |
| One guardian approves the same warrant twice, to stand in for the second vote | `AlreadyVoted` (7) | [d68fd326...](https://stellar.expert/explorer/testnet/tx/d68fd32613f73a6fef86532b0250f56d4329baa0d7a8105027cbf3e56ee9ef39) |
| A guardian that did not approve the warrant delivers its part | `NotApprover` (9) | [c57d3554...](https://stellar.expert/explorer/testnet/tx/c57d3554c0b794cd71bd0723ca2ff046779b9b9e2f0d02f7543c51df10487efb) |
| A guardian delivers a second time, to replace what it delivered | `AlreadyDelivered` (10) | [ddd35774...](https://stellar.expert/explorer/testnet/tx/ddd35774871455f42e33027c58578723578fdc514ee445be8106adcc3c1bbfb7) |
| A guardian reveals the sealed scope before the notice date, which would warn the target | `NoticeNotReached` (26) | [1edf6ff6...](https://stellar.expert/explorer/testnet/tx/1edf6ff6917ae7ae71b6c119a85fe1bc0021370083156f53065a04a65148798a) |
| A guardian publishes its delivery before the notice date, while the scope is still sealed | `ScopeNotRevealed` (31) | [dd0dc3bd...](https://stellar.expert/explorer/testnet/tx/dd0dc3bda0c33595df7504475fc9c26cf0b31df764e3aecf9036e472ea8caf5f) |
| Someone who never registered as an authority opens a warrant | `UnknownAuthority` (19) | [6964c46d...](https://stellar.expert/explorer/testnet/tx/6964c46ddb3a453336dceb651c5d033912468e3ab2ad9711bf8363fdf05be357) |
| A guardian approves a warrant of a court that registered itself and that no guardian endorsed | `AuthorityNotApproved` (21) | [7cd981a3...](https://stellar.expert/explorer/testnet/tx/7cd981a366ec3397fb6a5d63f6f24130c388b955ffbac05053ecb2def2e4aa2f) |
| After the notice date, an outsider that guessed the right transfer reveals it without knowing the salt of the commitment | `ScopeMismatch` (29) | [4618f8d8...](https://stellar.expert/explorer/testnet/tx/4618f8d8afbeba0dcdb4e9497b6c331e83a71e0ad0db5d7d35e33d9fdbf0f232) |
| After the notice date, the court reveals another transfer than the one its warrant committed to | `ScopeMismatch` (29) | [834cab7e...](https://stellar.expert/explorer/testnet/tx/834cab7e47fd3020b2f66639f909cf8ddb2c0b1199dc5f36e319de37cde4a1a6) |
| The court reveals a scope of 9 transfers; a warrant covers at most 8 | `TooManyItems` (30) | [472cf262...](https://stellar.expert/explorer/testnet/tx/472cf2624ab9e4b0eed5ae36e734cd2795bb42b6b99e8da451155a3b79dfd0c1) |
| Guardian 2, which slipped an extra transfer into its delivery, publishes a clean version without it | `BundleMismatch` (34) | [804fd14d...](https://stellar.expert/explorer/testnet/tx/804fd14dfae35e8ec373f69678b4030a6bce1c4300d1a71176cc8e94083135da) |
| Guardian 2, suspended when that extra transfer was recorded, votes on the next warrant | `Suspended` (22) | [362991b5...](https://stellar.expert/explorer/testnet/tx/362991b5860572b95714d4bdc3ddbc1b1ee7887c0147c3c8636c408966f40106) |
| An outsider that one guardian proposed as a replacement takes the seat before a second guardian agrees | `ReshareNotApproved` (73) | [52772fc6...](https://stellar.expert/explorer/testnet/tx/52772fc6a937e260e4025bb6ec88530664c40a56ad6c565303ea47367b0eca44) |
| In an approved replacement, a guardian deals shares of a key of its own choice instead of its part of the group key | `BadDealing` (68) | [33be2758...](https://stellar.expert/explorer/testnet/tx/33be275857386a7cf0eb78e9fef596ed5de02e95a31ce8791bdc8adee12b4b07) |

These 9 are against a checked warrant, which `warrant-dec20` does not have. The run of section 27 had sent
eight of them; the last one is new here:

| What was tried | The contract's answer | Transaction |
|---|---|---|
| Before the notice date, someone asks the contract to compare a blinded point with the scope, which is still sealed | `ScopeNotRevealed` (31) | [97f3b7bd...](https://stellar.expert/explorer/testnet/tx/97f3b7bdbf2c596babdbbaae816393286d7d4811ae0274ff49789df5c45d2f6f) |
| Guardian 2 posts its part with one bit of the proof changed | `BadProof` (11) | [c2f69348...](https://stellar.expert/explorer/testnet/tx/c2f69348353b8858e182b71a925e6557af362af0c9a27e4c263d21012a7e8d8e) |
| Guardian 2 posts the part guardian 1 already posted for the same slot, proof included, as its own | `BadProof` (11) | [aa6b149e...](https://stellar.expert/explorer/testnet/tx/aa6b149e006b3ef59bd2b85514702d89385df7b3eb5559653f02aacdf0a9c321) |
| Guardian 2 posts, for one slot, the right part of another slot | `BadProof` (11) | [c38d6c86...](https://stellar.expert/explorer/testnet/tx/c38d6c8618e99ee5e0dc18dd8a1edad4459dcee5fe2b412450634afddd29406d) |
| Guardian 2 posts a part made with a number of its choice instead of its share, with a proof that is right for that number | `BadProof` (11) | [bd46f60d...](https://stellar.expert/explorer/testnet/tx/bd46f60dd5aa8e4d88fb865ba56cf64c4a3aced78cfaa6949c633b2959a88616) |
| Guardian 2 posts a second part for a slot the contract already accepted from it | `AlreadyDelivered` (10) | [62ed75ac...](https://stellar.expert/explorer/testnet/tx/62ed75ac0989885d8fa9c3c8656f7ebb0c090e482cbddcf9da710bedfba37b9b) |
| Guardian 3, which did not approve the warrant, posts a right part | `NotApprover` (9) | [0178d000...](https://stellar.expert/explorer/testnet/tx/0178d000586148a3e0a62c6c468ca8bc0c8f8f1dcd450e2f821fc6c863dcdd15) |
| Guardian 2 commits to a sealed bundle, which nobody could check, instead of posting its parts | `CheckedWarrant` (79) | [f6a106b0...](https://stellar.expert/explorer/testnet/tx/f6a106b0a86bc1a58e0301e1c220042d6c4bfb606861b195c00695837a15efad) |
| After the warrant expired and its scope was revealed, guardian 2 posts a right part it had not given | `Expired` (24) | [b75a021d...](https://stellar.expert/explorer/testnet/tx/b75a021dd323eb57a5a9fde7dc9bd8436d1729f352f80c7fed2b9717cd48ddcf) |

A warrant expires no later than its notice date, so a part posted after the
reveal is refused for the expiry, which the contract checks before the reveal.

In the same run 52 honest transactions succeeded, which shows that the instance was
working. Among them: the deployment [3b494f73...](https://stellar.expert/explorer/testnet/tx/3b494f73ecb22b07c90a7fe7b1ba08b4472db795330d622205847342d06fa85c), the last confirmation of the key
ceremony [d42a33e3...](https://stellar.expert/explorer/testnet/tx/d42a33e37dcc08e00043bbd9496400bbd40cbc22216190a40ff0ed0dffa12096), guardian 1's eighth accepted part of the checked warrant [1dd29f51...](https://stellar.expert/explorer/testnet/tx/1dd29f51c75df7c071a2bf4cc6ddecd1134257f8965e210ba5b4ec95c5f8b0e0),
the publication that recorded guardian 2's hidden transfer and suspended it [b94f433e...](https://stellar.expert/explorer/testnet/tx/b94f433e0206ff7e0abb831b38c47a3c221280bbba10758f2b68e0368c49ba56),
and the two deliveries of warrant 5, which the other two guardians served: [5f1f72f5...](https://stellar.expert/explorer/testnet/tx/5f1f72f5d665fc462f86c97b084fca2d1f2ada424a7e63e6125bb5e8f9caa2d4), [197b55c2...](https://stellar.expert/explorer/testnet/tx/197b55c22a68fa81f7239eb3169a50fc604d9c88bf79f2471424bf14b8c28e9c).
A false blinded point is not refused when the warrant opens, since the
contract cannot know it is false. The court opened warrant 4 with one
([19ff984c...](https://stellar.expert/explorer/testnet/tx/19ff984ce7f2acc46ca937d14d649e59879bfda169a71db8dc65448dde77233c)), two guardians rejected it, and after the reveal the contract recomputed the point
for an outsider and recorded the fault ([6087bd1b...](https://stellar.expert/explorer/testnet/tx/6087bd1b5e38792d125356b9bc89ae5003b7f759ba0d2857a15edb5bbf383b76)).

`npm run attacks -- --check` checks the record with no network (30 facts, all ok).
`npm run verify -- --attacks` asks the RPC for each transaction: 60 facts, 59 ok and 1 warning.
With `--history` it also finds all 79 transactions in two of the network's history
archives: 139 facts, 138 ok and the same warning. The warning is that the test account that set the instance up can
still replace the registry's key. We paid, from another account, to keep the
entries of the instance's three contracts on the ledger for about 170 days.

**On `warrant-dec20`, 18 attacks.** On Dec 27, contract
`CAWHKSHJI42CXJVA2SDGBJ2CBIMEX7TXJKD7BPMZE2HW7E67MGSY3Q7Y`, with
fresh accounts. Record:
[contracts/warrant/evidence/testnet-attacks-dec20.json](../contracts/warrant/evidence/testnet-attacks-dec20.json).

| What was tried | The contract's answer | Transaction |
|---|---|---|
| During the key ceremony, guardian 1 posts its part a second time | `AlreadyPosted` (2) | [8127f37b...](https://stellar.expert/explorer/testnet/tx/8127f37bb58c17c9fc39d72792943523242561ff227901c3f932f3288cc6a7f1) |
| During the key ceremony, guardian 3 posts a copy of guardian 1's part as its own, without knowing the secret behind it | `BadProof` (11) | [dd00f77c...](https://stellar.expert/explorer/testnet/tx/dd00f77c97849c4edf2ad2ed6f881e3ad2005ae5999d1cf71cfcd24ebc57f43a) |
| Someone who is not a guardian approves a warrant | `NotGuardian` (1) | [b0df5104...](https://stellar.expert/explorer/testnet/tx/b0df51043c17c82aca40276d31a8e859b2f4410b4a2ad7d3982d7c6a89f6e45d) |
| A guardian delivers its part before the warrant has two approvals | `NotApproved` (8) | [078a7feb...](https://stellar.expert/explorer/testnet/tx/078a7feb100e439844fbb5fba70a90e66bb8e45fd49c4c2059aeba3c00df1485) |
| One guardian approves the same warrant twice, to stand in for the second vote | `AlreadyVoted` (7) | [dfccc0b1...](https://stellar.expert/explorer/testnet/tx/dfccc0b16e4c91654077c754fcc78e971154d9cc627a77d800f45dccbaf98943) |
| A guardian that did not approve the warrant delivers its part | `NotApprover` (9) | [a696ab69...](https://stellar.expert/explorer/testnet/tx/a696ab69c3407898ef48a61a006debd1efd66db3b4ac7a1e50b5599c1265e17b) |
| A guardian delivers a second time, to replace what it delivered | `AlreadyDelivered` (10) | [86b9944c...](https://stellar.expert/explorer/testnet/tx/86b9944c6cbd5ccbf6739a9296ef00bbd6664989976fe0433b7b2d1a898ce3f4) |
| A guardian reveals the sealed scope before the notice date, which would warn the target | `NoticeNotReached` (26) | [18dda52a...](https://stellar.expert/explorer/testnet/tx/18dda52a643726ecde5c4f8a27f5e4e41d782e6fe9d82b10d81d0513b146f290) |
| A guardian publishes its delivery before the notice date, while the scope is still sealed | `ScopeNotRevealed` (31) | [211e319e...](https://stellar.expert/explorer/testnet/tx/211e319eba464285b5b6975f4c8c4b56206627e00dc8b3df995e56b1f07be7b8) |
| Someone who never registered as an authority opens a warrant | `UnknownAuthority` (19) | [0cf4c2d2...](https://stellar.expert/explorer/testnet/tx/0cf4c2d297025f668b156da5d77e7670ee61414004db7049d7e64173f90b9984) |
| A guardian approves a warrant of a court that registered itself and that no guardian endorsed | `AuthorityNotApproved` (21) | [8748f257...](https://stellar.expert/explorer/testnet/tx/8748f257f1c7c93233d31ae65bfb5e00f198d57b9cb37ac2110027ee1149c558) |
| After the notice date, an outsider that guessed the right transfer reveals it without knowing the salt of the commitment | `ScopeMismatch` (29) | [1d657ecf...](https://stellar.expert/explorer/testnet/tx/1d657ecf1fb721451f9a8fc4bc99ae19576ed53bab041aa3fc2f429aafac2802) |
| After the notice date, the court reveals another transfer than the one its warrant committed to | `ScopeMismatch` (29) | [080bf17d...](https://stellar.expert/explorer/testnet/tx/080bf17d69148bfafd211092fff3077b4b350e742879048521a48de3a166150f) |
| The court reveals a scope of 9 transfers; a warrant covers at most 8 | `TooManyItems` (30) | [fd2cfd71...](https://stellar.expert/explorer/testnet/tx/fd2cfd71c4847f4484c58d37eece4027f608719466c86f34113929f232eef5cd) |
| Guardian 2, which slipped an extra transfer into its delivery, publishes a clean version without it | `BundleMismatch` (34) | [781abda1...](https://stellar.expert/explorer/testnet/tx/781abda16eb76d366d97269d0bda43faaead753f55ae258f8932bc99df104a36) |
| Guardian 2, suspended when that extra transfer was recorded, votes on the next warrant | `Suspended` (22) | [558c3313...](https://stellar.expert/explorer/testnet/tx/558c3313ee830190c95b43bf2a88ba22debf9412333037bbd10dabbde0a4fd7a) |
| An outsider that one guardian proposed as a replacement takes the seat before a second guardian agrees | `ReshareNotApproved` (73) | [4d594e27...](https://stellar.expert/explorer/testnet/tx/4d594e273a6ed864d0b6782408f018787523afd67a9b10115963d0c5ee650e1d) |
| In an approved replacement, a guardian deals shares of a key of its own choice instead of its part of the group key | `BadDealing` (68) | [0880ec2a...](https://stellar.expert/explorer/testnet/tx/0880ec2abdeb93f5cd01b3174d185a0aac0b6cb5ebf4b1e367ecb20a4725bdc1) |

In the same run 33 honest transactions succeeded, which shows that the instance was
working. Among them: the deployment [13eb2083...](https://stellar.expert/explorer/testnet/tx/13eb2083f1ff7bf006d3fba50ae9a67f173b29e76ee300f2789baddf280a3a01), the last
confirmation of the key ceremony [1dda9075...](https://stellar.expert/explorer/testnet/tx/1dda9075b5da754d151661eea17e575110b140adacf146d2651115c8b99b7563),
the publication that recorded guardian 2's hidden transfer and suspended it
[c12b6dbc...](https://stellar.expert/explorer/testnet/tx/c12b6dbc051bba01b3941a260a6739700dbdde916fdfa6d96b77f68e42c8cadd), and the two deliveries of warrant 3, which the
other two guardians served: [f4578049...](https://stellar.expert/explorer/testnet/tx/f4578049565b9d4a2093ddab6ac024ac48c8e53301e4bfdc339ad220cddcccec), [70df21a9...](https://stellar.expert/explorer/testnet/tx/70df21a9ea25f0bdc766e3134ec0cb1f0349ba7958a49f59c0294a824e90fc16). The record lists all of them.

`npm run attacks -- --check contracts/warrant/evidence/testnet-attacks-dec20.json` checks this record with no network (21 facts, all ok).
`npm run verify -- --attacks contracts/warrant/evidence/testnet-attacks-dec20.json --history` found all 51 transactions on the RPC and in
two of the network's history archives, with the recorded outcomes. On Dec 27 it prints "93 facts checked: 92 ok, 1 warnings (misbehaviour or lateness the contract recorded, a superseded build, or someone who can replace the registry's key), 0 failed":
the test account that set the instance up can still replace the registry's key.

What neither run shows: that no other attack works. The error codes come from the diagnostic events the
RPC returned, which it keeps about 7 days; the ledger itself keeps only that
the call trapped, so later the codes rest on the committed records alone. The
transfers in the scopes are synthetic, since the contract does not read the
token. After the run on `warrant-dec20` the script that sends the attacks was moved to another
folder (its imports and one comment changed); the run on `warrant-dec27` is by the moved script, with the nine attacks added.

## 25. Dec 27: a request by account and period, in two warrants

`npm run request-run`, on `warrant-dec20`, contract
`CAJ3XNVCFIAAOM4IBE2MXR75IHU7JVSHNBSLCIRYSZ3X7M6ES5QLZ6J6`, with
fresh accounts, 1,325 seconds. The authority named an account and a period, not
transactions. Each guardian, authority and verify command ran as its own process,
all on one computer. Record:
[contracts/warrant/evidence/testnet-request-dec27.json](../contracts/warrant/evidence/testnet-request-dec27.json);
instance [reference/request.json](../reference/request.json), snapshot
[reference/request-snapshot.json](../reference/request-snapshot.json).

We added this kind of request after reading another entry that already had its own version of it ([PRIOR_ART.md](PRIOR_ART.md#another-entry-with-the-same-goal)).

The run made 13 confidential transfers, in 112 seconds. The request, Alice's
account from 2026-12-27 18:11:31 UTC until 18:12:56 UTC, names nine.

| What | Transaction |
|---|---|
| Alice to Bob before the period: left out | [3786834e...](https://stellar.expert/explorer/testnet/tx/3786834ef9402e62583084a169170bbb6b7a850936f8ccaa27df28a51c93c184) |
| Alice to Bob in the period, seven | [67cadd97...](https://stellar.expert/explorer/testnet/tx/67cadd97c96317c5eca96a6a6d1f7a79de078a2fb006b7b55f2bbb51a555b4ed), [43061238...](https://stellar.expert/explorer/testnet/tx/43061238216b1f44798a8388c31ad86690120a9f2618c6d75776806fa56b4762), [eda75249...](https://stellar.expert/explorer/testnet/tx/eda75249dc724e6f3d2cbf171e6ff7f7b7170c06cb3f99adf4fd6cdc9329b886), [1871fec2...](https://stellar.expert/explorer/testnet/tx/1871fec259e4f13607b859c17ea6e657d666e6d34ebf4adad546e9a6fa18ce81), [d699a102...](https://stellar.expert/explorer/testnet/tx/d699a102ed96485494164f99abdc9ed7b3bc8a8ef1998c3ac229d9413feacf01), [cd6292b3...](https://stellar.expert/explorer/testnet/tx/cd6292b33eb7b0d714936ac476ad7b2d6938c08f49144d6b8337e8c9cd1bea67), [82751197...](https://stellar.expert/explorer/testnet/tx/8275119780824f6434b87a6177e4b5e57103e8dc808661ee2ae8f710f88893ff) |
| Bob to Alice in the period, two | [27fa27d2...](https://stellar.expert/explorer/testnet/tx/27fa27d2540dd55f9fc48816bf820cd86e0c62a27e6fcafb9639a9adfd751676), [2678787a...](https://stellar.expert/explorer/testnet/tx/2678787aa4f02720372978ca16e34e46ef855b54a836acafe130f83867dea224) |
| Carol to Bob in the period, two, another account: left out | [e4bda04b...](https://stellar.expert/explorer/testnet/tx/e4bda04bc32aa7cba25ddcde07bbdffb3195cc204a58f9a431cbf9422322cc67), [446f522b...](https://stellar.expert/explorer/testnet/tx/446f522b7a7f1721a027d5d435ce1a4a1774eb9e65590f68234889a2e84f2a2b) |
| Alice to Bob after the period: left out | [de33c18b...](https://stellar.expert/explorer/testnet/tx/de33c18b7b612c60efa5ae309a3567bea34f9278b3be007dcff03bab12cd0152) |
| Warrant 1 opened: part 1 of 2, 8 transfers | [67b84b30...](https://stellar.expert/explorer/testnet/tx/67b84b304f983586bb1ed200d99515ceded37dc247b7924d5d787a66ca204611) |
| Warrant 2 opened: part 2 of 2, 1 transfer | [414a0da0...](https://stellar.expert/explorer/testnet/tx/414a0da05f4b6747cebaedc1e227bfe0396e05777550293792e79df5b0409ee1) |
| Warrant 3 opened by the script: another request for the same account and period, whose statement leaves out eda75249... | [603d8f91...](https://stellar.expert/explorer/testnet/tx/603d8f91710785254aeae497da9e20d49e0c2fcddb0c44ea579187821ede136e) |
| Guardians 2 and 1 reject warrant 3 | [ebcc451c...](https://stellar.expert/explorer/testnet/tx/ebcc451ca1cc9cfc01378a7fae2d042e58c7d429f06e066e3cdbc4daf669d926), [eb60a99b...](https://stellar.expert/explorer/testnet/tx/eb60a99b1a6003279313fe7841e4b3b18c36c634903e6357b30ae296bbd789af) |
| Guardians 2 and 1 approve warrant 1, and deliver | [46a25458...](https://stellar.expert/explorer/testnet/tx/46a254582e8b67b1621ffce8423bb464a413b1aa385b182c0e87e0947966ea25), [ede221c5...](https://stellar.expert/explorer/testnet/tx/ede221c5a19a62b605b8c27ea4eee7535b2c44df706967e537b4ac6c0a1b136a); [75e17d75...](https://stellar.expert/explorer/testnet/tx/75e17d75863f5bc4497d4b280308f4721cb887d831a04bcbd163ca58f6c06ab0), [df1627fb...](https://stellar.expert/explorer/testnet/tx/df1627fb442bd9f62153e9f41cb618d07af4caed6b0888ca35af425020c6c853) |
| Guardians 2 and 1 approve warrant 2, and deliver | [b35f454b...](https://stellar.expert/explorer/testnet/tx/b35f454b741bccbf67eaed1ac86bef04fed7722a874fd565a3f198d23b7c53a2), [081344c4...](https://stellar.expert/explorer/testnet/tx/081344c47bc4be00f1993e11a281a57bdcf944d416368af909db9a30fa05827a); [18fb467a...](https://stellar.expert/explorer/testnet/tx/18fb467a5315df7d7d174c8d82f3e5a764297d537ae08516bb5ceb1145aee9e2), [0766d0be...](https://stellar.expert/explorer/testnet/tx/0766d0be7e36e864e9d2857eb6e7cf88e4ce0100be0c10fad457873f0960c909) |
| Warrant 1 at its notice date: scope revealed, both deliveries published | [c375dd73...](https://stellar.expert/explorer/testnet/tx/c375dd73979f5522e89c720745e07bc297465783128fa4fd679778641fa86179); [3118e787...](https://stellar.expert/explorer/testnet/tx/3118e787482bbb8f59f799d4ae0f0fc554fab7f4b78f243a9ccee09628663107), [3a70f2d6...](https://stellar.expert/explorer/testnet/tx/3a70f2d66347f73effe0288d3022464ce5addf8d078f944d68d1edb67c243c5b) |
| Warrant 2 at its notice date: the same | [bda62321...](https://stellar.expert/explorer/testnet/tx/bda623211c5a9199ce1a541297e6b578a09b51bfff14bc7c8156966abd9af2d4); [26610313...](https://stellar.expert/explorer/testnet/tx/26610313957d0b594ff309fb82da8a57ba948f5e746bbec8d0aa1f3d2976b0b3), [20a9b882...](https://stellar.expert/explorer/testnet/tx/20a9b88213b5e867a68795e2bd63b3bb56d34bf0561023f2e7e6bb7eab2970fb) |

The review of warrants 1 and 2 said `COMPLETE`. For warrant 3 it said
`FAIL request: it leaves out 1 transfer(s) that the network shows for that account and period`
and named it, and `approve` refused. The authority opened the nine amounts.

`npm run verify -- --request --history` found the request complete twice, from the
RPC and from two of the network's history archives. On Dec 27 it prints "97 facts checked: 96 ok, 1 warnings (misbehaviour or lateness the contract recorded, a superseded build, or someone who can replace the registry's key), 0 failed":
the test account that set the instance up can still replace the registry's key.
`npm run verify -- --snapshot reference/request-snapshot.json` repeats the
comparison with no network, against what that file recorded: 70 facts, all ok.

What it does not show: a transfer of another account, one outside the period, one
named twice and a statement that is not the committed one were refused in tests
only (`packages/guardian/test/request-review.test.ts`,
`packages/tools/test/request.test.ts`). A joint authority opened a two-part request
with `--handoff` and `npm run cosign` once on testnet, by hand, without approvals;
that run is not recorded here.

## 26. Dec 27: three guardians on three operating systems, in public

The workflow [machines.yml](../.github/workflows/machines.yml), run by GitHub
Actions, has five jobs. Three are the guardians, each on its own runner; a
fourth is the issuer, the sender's wallet and the authority; the fifth checks
the result. While running, the jobs meet only on the testnet, and the workflow
uses no repository secret. Two runs are recorded here: one whose warrant the
contract checked part by part, and an earlier one with sealed deliveries.

**The run with a checked warrant.** [Run 52198428315](https://github.com/otavioturatti/countersign/actions/runs/52198428315),
at commit `d4be1bd`, attempt 1, all five jobs passed, from 00:55 to 01:16 UTC on Dec 28.
Contract `CCFOOMWAZMOJJWK3ITT7EL6LVHENKURO7EBPOFEZIXSU5E6NAU2UYDTC`, on `warrant-dec27`.
Record: [reference/machines-testnet.json](../reference/machines-testnet.json).

| Guardian | Operating system, as its job printed it | Account it made | Job log |
|---|---|---|---|
| 1 | Linux X64 image ubuntu26 20261214.36.1 | [GDMU6BQMIFE53O7VGRRSY3TRWOMJ7N6KDHTLHLQO7KIAHCJETVA6G77K](https://stellar.expert/explorer/testnet/account/GDMU6BQMIFE53O7VGRRSY3TRWOMJ7N6KDHTLHLQO7KIAHCJETVA6G77K) | [161414342690](https://github.com/otavioturatti/countersign/actions/runs/52198428315/job/161414342690) |
| 2 | macOS ARM64 image macos15 20261215.0602.1 | [GAOX3J6VDMSSFK5XQMIIQ44NEJFNRDWRFORAN22OMY6ALSEWZCUG6QJ2](https://stellar.expert/explorer/testnet/account/GAOX3J6VDMSSFK5XQMIIQ44NEJFNRDWRFORAN22OMY6ALSEWZCUG6QJ2) | [161414342654](https://github.com/otavioturatti/countersign/actions/runs/52198428315/job/161414342654) |
| 3 | Windows X64 image win25-vs2026 20261213.340.1 | [GDEPCULIOVCCVX2HDHSBRJAAWRUUDFU6L7UV32AUILTGDOVETLRK222N](https://stellar.expert/explorer/testnet/account/GDEPCULIOVCCVX2HDHSBRJAAWRUUDFU6L7UV32AUILTGDOVETLRK222N) | [161414342565](https://github.com/otavioturatti/countersign/actions/runs/52198428315/job/161414342565) |

| What | Evidence |
|---|---|
| Countersign deployed, once the three machines had announced themselves | [963d14c3...](https://stellar.expert/explorer/testnet/tx/963d14c32c90b8f3086efc10e8b4463f14710fc53cdd16d162fa5fda7e964a54) |
| The registry with our fix for OpenZeppelin #983 binds its auditor id to it | [999db40b...](https://stellar.expert/explorer/testnet/tx/999db40be51566fc6717fe1073e467b621bb81b6e1fcc9fd2b3386f8b57e2d7d) |
| Key ceremony, guardian 1 | [5aaed55b...](https://stellar.expert/explorer/testnet/tx/5aaed55bd293bc192210190b53b40caa12d5220e5d069af2aa7168ac4374ebbd), [1a9402a7...](https://stellar.expert/explorer/testnet/tx/1a9402a706244fa68fc0c25014f1772cc3bc64c2375d29e099b7423cdd86ac02), [7aa61325...](https://stellar.expert/explorer/testnet/tx/7aa61325489671fb804dd140b62550dcd83518f0e45a1fe2723969b154f4f24e) |
| Key ceremony, guardian 2 | [8626e0d5...](https://stellar.expert/explorer/testnet/tx/8626e0d59100e44ebacf920487efe73e4e24d19523d65483fbc67b8326dab32b), [1bb8af80...](https://stellar.expert/explorer/testnet/tx/1bb8af809f5859cc501d1a02de9c085ba9d657f7123901c4b4cb884a20aadae2), [413fe65e...](https://stellar.expert/explorer/testnet/tx/413fe65ec9e88b9ed181c76b3d41111a958f009072911b6ee8cbefa9721ed177) |
| Key ceremony, guardian 3 | [163a3c3e...](https://stellar.expert/explorer/testnet/tx/163a3c3e4fdabeff8f126a60a819024cdce365c5d175b1df36a2a957d4e17f6e), [a1f2870b...](https://stellar.expert/explorer/testnet/tx/a1f2870bcdc5c9886934d75904b12ba0a5ed11bc46b5ccc4b24d4dc80b0c8b57), [18c0dd62...](https://stellar.expert/explorer/testnet/tx/18c0dd6265058f237d719e8520c81a08d26d3cdec247e0a763e7c5264173e5c1) |
| Guardians 2 and 3 prove possession of the key together | [b9f37085...](https://stellar.expert/explorer/testnet/tx/b9f37085eb57686769b6f8e32f7c5c9884f4e334d53b763a1b85951130c50012), [0fe47313...](https://stellar.expert/explorer/testnet/tx/0fe47313bc8d88f9cb94d124c2c472425ec147a17441fcea343f50dc83a7addd), [eacb5ce8...](https://stellar.expert/explorer/testnet/tx/eacb5ce858f3d5aeea0c81589596c40b2138f74b5d5b02cd76ed7049db8c0e70), [23385436...](https://stellar.expert/explorer/testnet/tx/2338543617b3028fc3872eb11dc11daeba554bd043e837d5fe460b466edf30b2) |
| A confidential transfer | [57b4ee39...](https://stellar.expert/explorer/testnet/tx/57b4ee3999fc18d83b536022ac28900b0ac7fc9f78465100c5c761adc35ae797) |
| The authority registers, and opens warrant 1 with eight blinded points | [7be00701...](https://stellar.expert/explorer/testnet/tx/7be007011efef884a95f9dd8438ed1c9068fec4fec6e4bb818f7f382bdce6a20), [f18a10a0...](https://stellar.expert/explorer/testnet/tx/f18a10a010ea2947af03db2abab72871b5bdb8b732d076a2fafba1464b51ca62) |
| Guardian 2 endorses the authority and approves | [6e7a07a5...](https://stellar.expert/explorer/testnet/tx/6e7a07a538f1a8a3a60022716d3cbee4781463c34410f2fb4cb90d0bb8ad4045), [cd452e38...](https://stellar.expert/explorer/testnet/tx/cd452e38bc4f21c8649341207f997c1c0cd64cd7f3ab7b5468ff04cbafd34138) |
| Guardian 3 endorses the authority and approves | [9bbfe5a4...](https://stellar.expert/explorer/testnet/tx/9bbfe5a4fae1bacb687a187a1507436b0f8fdf937dcae4b724774477ef609901), [cf5db10b...](https://stellar.expert/explorer/testnet/tx/cf5db10bee48167aca5ce04aef663d3b9f11019e1b5482e08f69320f00d0fd90) |
| Guardian 2 posts its eight parts (`deliver_item`); the contract checks and accepts each | [121d5abb...](https://stellar.expert/explorer/testnet/tx/121d5abba9d05e3b7f7c7d60af48bf3054ba7be1bacd3673873757b32b8428c4), [46c3850b...](https://stellar.expert/explorer/testnet/tx/46c3850be59b6474e80efb4df661ed04704149086df392d63c933c01e3382181), [74125852...](https://stellar.expert/explorer/testnet/tx/7412585284c027066fbc6bbc549fc3463e98aab994568701f267c3d6c6fe66ba), [655ff839...](https://stellar.expert/explorer/testnet/tx/655ff8390eb57c31bff06b6a3bcdf0be41f54533423fca05bbfc3c4fb312b0a2), [3b7843cb...](https://stellar.expert/explorer/testnet/tx/3b7843cba585962c6028a413b38b6be1110d7dd857b0a922a8156dd3fa10524a), [e695b69c...](https://stellar.expert/explorer/testnet/tx/e695b69c3e92f3d4cc526836b5ea623b9fa867939cc9e197791173c50fdd1583), [53285adf...](https://stellar.expert/explorer/testnet/tx/53285adf58e7ff3eba69c43f9aad497e49abc98d4bb3124f6715d5e599ff7b4c), [97179f7f...](https://stellar.expert/explorer/testnet/tx/97179f7fad08865d7cf08b7ef2b09794ab058ec23ede6e51de821d8b6a334d3b) |
| Guardian 3 posts its eight parts (`deliver_item`); the contract checks and accepts each | [6e89deda...](https://stellar.expert/explorer/testnet/tx/6e89dedad9d3c50d08e09c527b25cd96f1ce49172cae580d76aae64ac43be364), [1ba5b76e...](https://stellar.expert/explorer/testnet/tx/1ba5b76e18b9eca68bcc56fc7f4fe9c0642196a7e8c58daffa67a157b08ecb4b), [d3ca5610...](https://stellar.expert/explorer/testnet/tx/d3ca5610e44114355dad5f5f8c6306757703e4c54a0bcbbc5a2467dd46bf216c), [61743eea...](https://stellar.expert/explorer/testnet/tx/61743eeac35ce854522a686c1a9479a5b7ae85acd5c289ffc83f8bce68b70b73), [02bee881...](https://stellar.expert/explorer/testnet/tx/02bee881c14e193dcd71066734970434622c2f66f0bdba855308097354226470), [61170021...](https://stellar.expert/explorer/testnet/tx/611700217ffdb756cc2afb6aa7da80fabb4e8b51df3e9dcaf842e77e176c3cca), [a2b34664...](https://stellar.expert/explorer/testnet/tx/a2b34664acf800ac11cc53d87668eb020168cc58bd1cc4f9fa41040806ecbe82), [5df12fe2...](https://stellar.expert/explorer/testnet/tx/5df12fe2fa7473f66cb56ade34055b93c7abd005d06c96e08bdbc92b051a24e4) |
| At the notice date the authority reveals the scope | [50d2fefc...](https://stellar.expert/explorer/testnet/tx/50d2fefcbc4e2eb628c6d5cd211cf2266950b520fa1a44e8a0f4808b9582f512) |

The [authority's job](https://github.com/otavioturatti/countersign/actions/runs/52198428315/job/161414342405)
opened 17.5 XLM, with 32.5 XLM left to the sender, and the sender's wallet
said the same. The [fifth job](https://github.com/otavioturatti/countersign/actions/runs/52198428315/job/161422531519)
compared the contract's guardians with the addresses the three jobs had
printed, and ran `npm run verify` on the instance. No wrong part was posted in this run, so it
shows sixteen parts accepted and none refused; the refusals are in section 27.

`npm run machines -- check --offline` checks this record with no network: each
transaction is signed by the account it names and hashes to its hash (42 facts). Without
`--offline` it asks the testnet for the guardians and for the sender of each
transaction, and `--history` reads the 36 transactions from two of the
network's history archives (46 facts).
`npm run verify -- --instance reference/machines-testnet.json` recomputes the
instance (26 facts). All were ok on Dec 28, UTC.

**The earlier run, with sealed deliveries.** [Run 52151938910](https://github.com/otavioturatti/countersign/actions/runs/52151938910),
at commit `12e06d0`, five jobs, all passed, from 18:23 to 18:40 UTC on Dec 27. Contract
`CDCNDQ5MEPIJL5SPGDATEXPXMQCYCTFYSODEJGPNNNY75HM7RV7C6HMO`, on the build `warrant-dec20`: it did not check
the parts as they were posted, only once they were published.
Record: [reference/machines-testnet-sealed.json](../reference/machines-testnet-sealed.json).

| Guardian | Operating system, as its job printed it | Account it made | Job log |
|---|---|---|---|
| 1 | Linux X64 image ubuntu26 20261214.36.1 | [GABPFNC4PJBTYPEBVDEJPJVYMC7NFQIH4466ZCG5B4EDW76NJUZTZ5ZV](https://stellar.expert/explorer/testnet/account/GABPFNC4PJBTYPEBVDEJPJVYMC7NFQIH4466ZCG5B4EDW76NJUZTZ5ZV) | [161264656444](https://github.com/otavioturatti/countersign/actions/runs/52151938910/job/161264656444) |
| 2 | macOS ARM64 image macos15 20261215.0602.1 | [GABNWBL4K7JECGIQSRRENVSOOZ3O7DNWHWXES5ZH5FE7FNN7I3KQAJ2M](https://stellar.expert/explorer/testnet/account/GABNWBL4K7JECGIQSRRENVSOOZ3O7DNWHWXES5ZH5FE7FNN7I3KQAJ2M) | [161264656213](https://github.com/otavioturatti/countersign/actions/runs/52151938910/job/161264656213) |
| 3 | Windows X64 image win25-vs2026 20261213.340.1 | [GDT7ZO4S7WOVXG4G2LQ7N53TKI3CW2CFSU4MKDU2YKWRURNEEHQX6Y4K](https://stellar.expert/explorer/testnet/account/GDT7ZO4S7WOVXG4G2LQ7N53TKI3CW2CFSU4MKDU2YKWRURNEEHQX6Y4K) | [161264656480](https://github.com/otavioturatti/countersign/actions/runs/52151938910/job/161264656480) |

| What | Evidence |
|---|---|
| Countersign deployed, once the three machines had announced themselves | [803b954c...](https://stellar.expert/explorer/testnet/tx/803b954c1ef1d3931d43c051133c174165c060657e90a98d545397be4e6fd765) |
| The registry with our fix for OpenZeppelin #983 binds its auditor id to it | [cd9c72ca...](https://stellar.expert/explorer/testnet/tx/cd9c72ca56e28ceea7dc332371a8d00657597ff44b68c04e3042600eeec54274) |
| Key ceremony, guardian 1 | [bf24d5ba...](https://stellar.expert/explorer/testnet/tx/bf24d5bae4a54a58985f4294d894c9aef3be3df3866a600616e4cd0786b2e5cb), [e7279345...](https://stellar.expert/explorer/testnet/tx/e727934543422a0e4f3f67ed76d9ee3e59f051e5f960b2a5895beace5cc22b89), [e7ee4e1a...](https://stellar.expert/explorer/testnet/tx/e7ee4e1ae786005eae44c664af9635f34afe9c0eea2e22cd40f8bee69d9a64c1) |
| Key ceremony, guardian 2 | [28eef6d0...](https://stellar.expert/explorer/testnet/tx/28eef6d0f253ba69e9eaace719ce6eb694091e0d0c56ab22c566e8be5d734c37), [26e91d06...](https://stellar.expert/explorer/testnet/tx/26e91d0689db87c977cbd03f0394507ded62b296bf032054b5d1cc2cf5cd65df), [e1dddb0a...](https://stellar.expert/explorer/testnet/tx/e1dddb0a6ab59160e28b1b42dbe9206d89688df57bd6c01ddb8986fec4924243) |
| Key ceremony, guardian 3 | [92d2094b...](https://stellar.expert/explorer/testnet/tx/92d2094b3b31006c4bec7bbac5406e6a26e328b77fd5f6de33b912b82f64fb3d), [21213453...](https://stellar.expert/explorer/testnet/tx/2121345322c08696c5f7327cac00ffbd3ae018c9b24e5dccca703fe1db8de6ef), [9c60569d...](https://stellar.expert/explorer/testnet/tx/9c60569d18dd4f1a7f892d5bf55c784670abc736c133c0ee7bbdd8870cfc97d4) |
| Guardians 1 and 3 prove possession of the key together | [8a0a2e39...](https://stellar.expert/explorer/testnet/tx/8a0a2e39b33d604f54df46b6b03b51efc3f10c7298947f24c8201e84792d2ab0), [20d34f39...](https://stellar.expert/explorer/testnet/tx/20d34f3957605ca91fe14404ecdf4feaa5b1c7d696e8b029b9c68aefd152c3b9), [8de5c566...](https://stellar.expert/explorer/testnet/tx/8de5c566ce5998828a4016f134b3ef33b9636e0d98208c2858c386f26da82e86), [5a2fd676...](https://stellar.expert/explorer/testnet/tx/5a2fd676fd26b6b428a29694f48b55957d1b2813f242f68f1572925d9047a2eb) |
| A confidential transfer | [0fe79e78...](https://stellar.expert/explorer/testnet/tx/0fe79e78b3847b079a027ce27e990f8f15e2302849ad797e41700c34a2ffe6c4) |
| The authority registers, and opens warrant 1 | [7b3da992...](https://stellar.expert/explorer/testnet/tx/7b3da992744e696f3798ff7bc622c4cc21ee56a92549116d49b27ee0fc1b5c3b), [22e9365e...](https://stellar.expert/explorer/testnet/tx/22e9365e15aeeebe26b3e4dc9b85c74b0f604e8ef611d959ef1a3f7ea4601f67) |
| Guardian 2 endorses the authority, approves and delivers | [e0765b16...](https://stellar.expert/explorer/testnet/tx/e0765b16cdc6289fe5353f7e4af077414cd7588df8d223c271e6043057a940cb), [aa03f5dd...](https://stellar.expert/explorer/testnet/tx/aa03f5dd30e3264553a274e22f60d8c3b4777c721b9d260896e19b0d7be207bd), [dad73581...](https://stellar.expert/explorer/testnet/tx/dad7358146e544e2e8aa94417f5f5bb3c9765ec0aeac8e221cd8740460470714) |
| Guardian 3 endorses the authority, approves and delivers | [f409969b...](https://stellar.expert/explorer/testnet/tx/f409969b7438d2ab1d59898a523f2331fe71efc73365f2292022cbfbc295d7b2), [8cd57b71...](https://stellar.expert/explorer/testnet/tx/8cd57b71569b1499b7dad31b39520ee053418781f10d88ef9f8877adb59e7757), [ffe7709f...](https://stellar.expert/explorer/testnet/tx/ffe7709f053c31b18b91375eb436b31ad108844708f3b4181baffc4e4a8610e4) |
| At the notice date the authority reveals the scope and publishes both deliveries | [cb1517b2...](https://stellar.expert/explorer/testnet/tx/cb1517b2bc368004c5f6086dbbe6c9228becdc9f4c11df4729ab9e42761e65e6), [fbe95c28...](https://stellar.expert/explorer/testnet/tx/fbe95c283d85d9dc667ab81e59955bb7a33f257e84aaf972da63a40d7b55a76f), [ee3cb0c9...](https://stellar.expert/explorer/testnet/tx/ee3cb0c9320c4a84cffe2f44111a1ab5c3c24fc6bf847bbb0a6f8c879d43ee19) |

The [authority's job](https://github.com/otavioturatti/countersign/actions/runs/52151938910/job/161264656483)
opened 17.5 XLM, with 32.5 XLM left to the sender, and the sender's wallet
said the same. A [fifth job](https://github.com/otavioturatti/countersign/actions/runs/52151938910/job/161271018400)
then compared the contract's guardians with the addresses the three jobs had
printed (37 facts, all ok) and ran `npm run verify` on the instance (27 facts, all ok; 28 now that it also reads who can replace the registry's key: nobody but the contract, as this registry has our #983 fix).

The same commands check this record when they are given its file:
`npm run machines -- check reference/machines-testnet-sealed.json` (with `--history` too, 24 transactions: 34 facts, all ok) and
`npm run verify -- --instance reference/machines-testnet-sealed.json`.

**Keeping both checkable.** For when the RPC forgets the transfers, the events of both tokens are in
`reference/archive/`. After each run we added the pages of its jobs to its record (to the earlier one, the signed
transactions too), and paid, from another account, to keep the entries of its three contracts on the ledger for about
170 days.

What neither run shows: the ledger shows three accounts, not three machines.
That each account was made on a given runner is what the public job logs say,
and GitHub shows logs only to a signed-in user and for a limited time. The three runners followed one
script from one repository and belong to one company, so they are not three
independent people: the evidence for that is the reference instance (sections
18 and 19). The script answered yes where a guardian would read and decide,
and the coordinator's log shows the order, which is fiction, before the notice date.

## 27. Dec 27: parts checked by the contract when they are posted

`npm run checked-run`, 19 minutes from 22:27 UTC, on the build `warrant-dec27`: `warrant-dec20` plus checked
deliveries, where the contract verifies each guardian's part as it is posted, over blinded points
that show neither the transfers nor how many there are ([PROTOCOL.md](PROTOCOL.md), section 16). Contract
`CCYSFRUHWMO5GJ7ADFNJI6FDG4NRHI7WXF7P5SSZVYZYE7B3YU3P5E2Z`, token `CABV7N2ATSCQUTLPJOBIKZN2ROD6YX6W7LDOT2QEPCWOIXBWCXWMTPWR`,
fresh accounts, real confidential transfers. Record:
[testnet-checked-dec27.json](../contracts/warrant/evidence/testnet-checked-dec27.json). A run twenty minutes
before it made the same calls on another instance and stopped while writing its record; it is where the wasm was
uploaded ([b0b50c46...](https://stellar.expert/explorer/testnet/tx/b0b50c4695ab889c13e5ea99c22c620ebe126ca072804bff8e4ca9705236183e)).
We added checked deliveries after reading another entry whose contract already checked each part as it was posted, on a blinded point ([PRIOR_ART.md](PRIOR_ART.md#another-entry-with-the-same-goal)).

| What | Evidence |
|---|---|
| Alice sends Bob two confidential transfers, and a third no warrant names | [d436a7fb...](https://stellar.expert/explorer/testnet/tx/d436a7fbe4445be79347bb4ce35d56ab4e291c6fad3d99c31d1074ab3c8e2fac), [220957b9...](https://stellar.expert/explorer/testnet/tx/220957b9852e4a7f103f6fc9f3d9f007bc5a24bbb6cb6a03a5436a076b960d2f), [2dc55b4d...](https://stellar.expert/explorer/testnet/tx/2dc55b4db1d360e68307224f1c898ffc77eba1d0a6866aab337cf89523f47324) |
| The authority opens warrant 1 over the first two, with eight blinded points | [0afac571...](https://stellar.expert/explorer/testnet/tx/0afac571369af1910f76eafd3894348117ddf161879e4925b27a015543ae0187) |
| It opens warrant 2 over the first alone, with a false point: slot 0 stands for the third transfer | [20099ce0...](https://stellar.expert/explorer/testnet/tx/20099ce002907ba52241170c4a685efdd507cb541664f9d5725f01362ce6c3ef) |
| Guardians 1 and 2 review warrant 2. The review says that 1 of 8 points does not match the sealed scope, `approve` refuses, and both reject it | [70cf8548...](https://stellar.expert/explorer/testnet/tx/70cf85485beadd5248c0ad26b94a500e96aeb2a9cbdea745c5d2e2efcff4eb40), [3cf19df9...](https://stellar.expert/explorer/testnet/tx/3cf19df93e6c02e732aa4ccf5c080665979d8eb6728175580b5d2c00648b2781) |
| Both review warrant 1, where the eight points match, and approve it | [97e0a64b...](https://stellar.expert/explorer/testnet/tx/97e0a64bb6e56415cb0012f2d1666496b31b58e805f9f075db53fb75507cc4a9), [314ea6d8...](https://stellar.expert/explorer/testnet/tx/314ea6d86cbcabd10d78b81eedcfa4455fb8a9d7e43546055646141aee17bee1) |
| Guardian 1 posts its eight parts, slot 7 down to 0; the contract accepts each | [2a45312a...](https://stellar.expert/explorer/testnet/tx/2a45312abde7b68253b52a6dc46eaeeb9f65a227ca0e52c2f3b8e1d1670408cf), [8d1b1610...](https://stellar.expert/explorer/testnet/tx/8d1b16103d225d54cfbf36b2b82a307eced6eb6be5f0974117fad8632a8f584c), [1a9bd034...](https://stellar.expert/explorer/testnet/tx/1a9bd034a15cd3a1871d5959339b712336445760c2291b9bb519e6cadf944364), [2d76ffbe...](https://stellar.expert/explorer/testnet/tx/2d76ffbe573b98981f54712d92b60c958c88d56fe60d7aef30cd5624b2af8528), [27332fe9...](https://stellar.expert/explorer/testnet/tx/27332fe9eb83f84067ba49ecdf58f62258158e8a5203050ce3ed324a331e2c5b), [c819143b...](https://stellar.expert/explorer/testnet/tx/c819143b4d28277216e29fcf428d31587f5bc10545f8cb64ec7299a4c7a7ced0), [9aa2c3fa...](https://stellar.expert/explorer/testnet/tx/9aa2c3fa3bd3539fb6f56a8148abf58bf854f03a22eb75d9df44512607322457), [4affb4d8...](https://stellar.expert/explorer/testnet/tx/4affb4d87de79e1d1683c33b6c543f21c40af7ed9cd1d414015594c4dbb537d0) |
| Guardian 2's command is stopped after three parts (slots 7, 6 and 5). The contract lists it as `partial`, and the authority, with guardian 1's eight, cannot open either transfer: those are slots 0 and 1 | [7ec1e555...](https://stellar.expert/explorer/testnet/tx/7ec1e5553b97a0d64b622e9662a8d3377cb63f6cb2b0ceac64df170d17909225), [d50f8791...](https://stellar.expert/explorer/testnet/tx/d50f8791d28761d5dc1284398db017be37341fabec21a2f57814a975ee9028ce), [7a417cd2...](https://stellar.expert/explorer/testnet/tx/7a417cd28c11b1fbcf3c64e96565265c4b577c7fcafd2abdf72990838faf0982) |
| Run again, it goes on from slot 4 | [cd6673c0...](https://stellar.expert/explorer/testnet/tx/cd6673c005201039cf5c3a9e5cc4165a39d3f3f9a4e8cc44a31cff1d46207fb7), [0d82aefb...](https://stellar.expert/explorer/testnet/tx/0d82aefbc85cffe8294adc227957654e3437af75b1bbbaf5e5064dd484849df3), [1aedef3a...](https://stellar.expert/explorer/testnet/tx/1aedef3abf1f3d35842b5bfc0b1602198860790a2678ef517a8a9a8b5902dc4e), [da5f7e38...](https://stellar.expert/explorer/testnet/tx/da5f7e38ac1574d38ec0f16a47b4c420f2f44ace550c8f2c729c7d2e0dff7e21), [18c5f212...](https://stellar.expert/explorer/testnet/tx/18c5f21230340ed7881784e2c910d456d577061959ad97f11fbd0b6bdc46dc34) |
| The authority opens 12.5 XLM and 7.25 XLM, the amounts Alice sent | the evidence package of the first, [testnet-checked-dec27-evidence.json](../contracts/warrant/evidence/testnet-checked-dec27-evidence.json), which `npm run verify` accepts |
| At the notice date both scopes are revealed | [370e5538...](https://stellar.expert/explorer/testnet/tx/370e5538c9d7f21d6b9e33e4af18d464a77fe437e84830f6116e0f42c43a4dd0), [604a3f98...](https://stellar.expert/explorer/testnet/tx/604a3f987d5fdbefedb9b9772dac70af3218b9c840b71a4715d232354b87aee0) |
| An outsider has the contract recompute points 0 and 7 of warrant 1 and point 1 of warrant 2: right | [37b1a84b...](https://stellar.expert/explorer/testnet/tx/37b1a84bee9db935f1d3abfdc13b1621c72a26edb5278d14c94f62aede39da46), [f2f2d022...](https://stellar.expert/explorer/testnet/tx/f2f2d022f67dbac801ffe0d3e6843318266219bf4e63606cd9d1e0e26254ba38), [a5ed55c0...](https://stellar.expert/explorer/testnet/tx/a5ed55c04f47e2e34812e567eda7ef678087e7344221d2f00681f3b2f0a6e5ae) |
| And point 0 of warrant 2: false, recorded as a fault of the authority | [1378700e...](https://stellar.expert/explorer/testnet/tx/1378700e1ecf03756b3994d7e4c504655650c2304a189f326727fe331b17b4f5) |

Before guardian 2 went on, these calls were sent as real transactions. Each is on the ledger as
failed, with the contract's error, and none changed what the contract holds:

| What | Function | Error | Transaction |
|---|---|---|---|
| Before the notice date, someone asks the contract to compare a blinded point with the scope, which is still sealed. | `challenge_point` | `ScopeNotRevealed` (31) | [527718cc...](https://stellar.expert/explorer/testnet/tx/527718cc966a0d1675bbc8c6cd78d56e70331481a224ea0aacda802301fdbe7e) |
| Guardian 2 posts its part with one bit of the proof changed. | `deliver_item` | `BadProof` (11) | [115f046e...](https://stellar.expert/explorer/testnet/tx/115f046e914d9870166a0a24884051a756bf448822a917cb808963637162ce97) |
| Guardian 2 posts the part guardian 1 already posted for the same slot, proof included, as its own. | `deliver_item` | `BadProof` (11) | [3aad4443...](https://stellar.expert/explorer/testnet/tx/3aad4443666cd6dc9eed81a535eb037c9b463669b1a76d50a3d3bfb54f4a36b8) |
| Guardian 2 posts, for one slot, the right part of another slot. | `deliver_item` | `BadProof` (11) | [67c865da...](https://stellar.expert/explorer/testnet/tx/67c865da64ae83414e071fc64cfd6a2999ef52685acd3c66fdf54b67ab8acbcb) |
| Guardian 2 posts a part made with a number of its choice instead of its share, with a proof that is right for that number. | `deliver_item` | `BadProof` (11) | [17824750...](https://stellar.expert/explorer/testnet/tx/1782475063df1fab84e04b999b9571cec910e27b81fee31fa6f9abab2dfa1459) |
| Guardian 2 posts a second part for a slot the contract already accepted from it. | `deliver_item` | `AlreadyDelivered` (10) | [2e55c66c...](https://stellar.expert/explorer/testnet/tx/2e55c66c644c10ea94ee78603c3351f4e0de85e5b73a9de7b05af2026177a2d5) |
| Guardian 3, which did not approve the warrant, posts a right part. | `deliver_item` | `NotApprover` (9) | [973611aa...](https://stellar.expert/explorer/testnet/tx/973611aa085bb5be73401ae356b0bde7a89d51d3959b4a17b4c5d8696a582734) |
| Guardian 2 commits to a sealed bundle, which nobody could check, instead of posting its parts. | `deliver` | `CheckedWarrant` (79) | [6278438a...](https://stellar.expert/explorer/testnet/tx/6278438aa1051feda7fb029ad20a04fc8d7f40be2b5f39d69a372741da0eaaaf) |

`npm run verify -- --instance reference/checked.json` recomputes the instance: each part again, and the
eight points of each warrant from the revealed salt and scope. On Dec 28 it counted 38 facts: 31 ok and
7 warnings. Two are the authority's false point and the registry's admin, who can replace the key as in every `V080` run
that has not renounced. The other five are parts in the table above that the contract refused, four from guardian 2 and one from
guardian 3, which had not voted; `npm run verify` reads them from the guardians' failed transactions ([PROTOCOL.md](PROTOCOL.md), section 16).
The repeated part is a sixth, shown as a note, since the contract already had it. With `--history`: 46 facts, 39 ok and the same 7 warnings.
`npm run verify -- --snapshot reference/checked-snapshot.json`
recomputes the recorded state with no network, without the read of the registry's admin: 37 facts, 31 ok and 6 warnings. `npm run attacks -- --check contracts/warrant/evidence/testnet-checked-dec27.json`
checks the record against itself (11 facts, all ok), and `npm run verify -- --attacks` with that file asks the testnet for
each transaction, and with `--history` two of the network's history archives. What it cost, and what it would cost on the
mainnet: [COSTS.md](COSTS.md) and [costs-checked-dec27.json](../contracts/warrant/evidence/costs-checked-dec27.json).

**The demo and the three machines, with checked warrants.** Two more runs of the same evening, on this build:

- `npm run demo -- --fresh`, 7 min 59 s, contract `CC7W7T7SK2BCPSHUEXR57XHRMWQCTNNRNJ5QFZNVBO3NTPNGV77G3IZE`. Warrant 1 is
  a checked one ([6b86eb8c...](https://stellar.expert/explorer/testnet/tx/6b86eb8c16badf2bbc773e9f4d30927765d34764704b88879a7f49faa8162070)). In place of its part for transfer 1, guardian 2 posts one of transfer 2: the contract
  refuses it with `BadProof` ([f526a293...](https://stellar.expert/explorer/testnet/tx/f526a293441751871de046d8fe75ae7aa0b140706260e455ccac78b3f36eb2bb), failed on the ledger). Then both guardians deliver
  ([b288c031...](https://stellar.expert/explorer/testnet/tx/b288c03155fe2e3372076a4d5441e9dae8273d4f633dedee98dda8fecf4e2237), [089df272...](https://stellar.expert/explorer/testnet/tx/089df2729e43f534afa2641310bb9c184db58821905eff7cf4a2c0b39bd32a9f): each one's last part), and the authority opens 25 XLM, what the sender's
  wallet had sent. Warrant 2, an ordinary one over the same transfer
  ([0687b502...](https://stellar.expert/explorer/testnet/tx/0687b50283df2d47384add81222c05230b01eae0469d33e8ca269156aebf51ac)), is where guardian 2 hides that partial in its sealed bundle
  ([ca87b939...](https://stellar.expert/explorer/testnet/tx/ca87b9396a7ddd7ec2950dc27103fd8b115841dd646442446a26ce388c9baa13)): the contract accepts the delivery, and at publication
  records `WrongPoint` and suspends the guardian ([a4c9de1d...](https://stellar.expert/explorer/testnet/tx/a4c9de1d882c7415dd7ea64982b7203ba974f1338e6d4bfba9683b7dfada26dd)). It ends with
  "npm run verify recomputed 43 facts from public chain data: 41 ok, 2 warnings (misbehaviour, correctly recorded), 0 FAIL".
  `npm run verify` now also lists the refused part, so its snapshot below gives 44 facts: 41 ok and 3 warnings.
- `npm run machines -- local`, 11 min 28 s from a clone that had never run it, contract
  `CBQ47E7RIHAG2JBL6YA6RVQ2OSDA62CK4BZNX3ACBDUX4QCPD3BIEGIT`: the four processes of section 26 on one computer, with a
  checked warrant ([3358e715...](https://stellar.expert/explorer/testnet/tx/3358e715585dc7a0591d38a77e394d3e9dfa55b694e300e88d6d8918e6068ba3)) and sixteen parts accepted. Its last line is
  "46 facts checked: 46 ok, 0 warnings, 0 failed". The public run with a checked warrant, a few hours later, is in section 26.

The demo's lines are in [testnet-demo-checked-dec27.json](../contracts/warrant/evidence/testnet-demo-checked-dec27.json) and its
chain data in [testnet-demo-checked-dec27-snapshot.json](../contracts/warrant/evidence/testnet-demo-checked-dec27-snapshot.json), which
`npm run verify -- --snapshot` recomputes with no network; the machines' record is
[testnet-machines-local-dec27.json](../contracts/warrant/evidence/testnet-machines-local-dec27.json). The recorded request
(section 25) and the main run of section 23 used ordinary warrants.

**The reference instance** runs `warrant-dec20`, without checked deliveries. Its two warrants had four published
proofs that its contract had not been asked to verify. On Dec 27 a throwaway account asked for all four with
`challenge_item`, and all are valid: warrant 1, guardian 1 ([b129ea0b...](https://stellar.expert/explorer/testnet/tx/b129ea0bb3126e8e0d9b42c215f2ea440367b3a62f7dfe6fe323dbca2f8cb9c8)), warrant 1, guardian 3 ([528e24a9...](https://stellar.expert/explorer/testnet/tx/528e24a93e66fe28d64804adec225f86f4ce204016b0818360d2732b0f76f2ec)), warrant 2, guardian 1 ([1e8cdd8d...](https://stellar.expert/explorer/testnet/tx/1e8cdd8d6b6f4204b3dae05e08e931426fd1f67c8e5045c1c2c2b3dd133da9e1)), warrant 2, guardian 2 ([d2bd3d04...](https://stellar.expert/explorer/testnet/tx/d2bd3d04b2b1789a38bfefb31179e1bb8ac61a85dd944fd76e8e341f1fff76c7)). Record:
[testnet-reference-challenge-dec27.json](../contracts/warrant/evidence/testnet-reference-challenge-dec27.json).

What it does not show: three independent guardians, since one script started every command on one machine. The
contract did not catch the false point before the notice date: the guardians did, and it could only confirm it after the reveal.
Neither did it bar the authority, for which it has no rule. No delivery was left cut off at the expiry, nor a part sent after the reveal: the run on `warrant-dec27` of
section 24 did both, a few hours later.

## 28. Dec 28: a registry with no admin and no manager but the contract

`npm run no-admin-run`, 18 minutes from 02:31 UTC on Dec 28, on the build `warrant-dec27`: fresh accounts, a new registry and token, and an
instance whose operator gives up the registry as soon as the guardians' key is in it, with
`npm run operator -- renounce`. Contract `CCNLPV7J3GDZUZWFIP6KRTJU6SZQGM4WMKUMN65IMQQJ7PMMUW2AUJK6`, registry
`CDNPFGQ4JGAXSJI5AYGAEO6CTGIFYIOLF7WIBT3HEVAAL7O63G4SLGA6`, token `CCZROFBUKENAPMPLVTMBZZ5U4GL523QOWTYBPQNMKAVKLO75OLWZK3OY`,
instance file [reference/no-admin.json](../reference/no-admin.json), snapshot
[reference/no-admin-snapshot.json](../reference/no-admin-snapshot.json), record
[testnet-no-admin-dec28.json](../contracts/warrant/evidence/testnet-no-admin-dec28.json).

| What | Evidence |
|---|---|
| The operator deploys the registry, as its admin and its only manager, and the token | [7e67ae83...](https://stellar.expert/explorer/testnet/tx/7e67ae833e88ef33d11f894fe058a1c3873d806ca07b77b28667084d6e174cf9), [b70f0a09...](https://stellar.expert/explorer/testnet/tx/b70f0a098b82a4d868ffba96ea699aee45ef4e96fae481693dea8e38ce0d90db) |
| `npm run operator -- deploy` creates the instance and makes its contract a manager | [c9f6d9aa...](https://stellar.expert/explorer/testnet/tx/c9f6d9aa27ac98571507516d39ee4b5441a34cafd27c7a60d5faea09eb195162), [7e1f1d8f...](https://stellar.expert/explorer/testnet/tx/7e1f1d8fc3abb8a6be59e35f1bbd13d8eb300359b4f87190221528b21f64c7ef) |
| Each guardian runs `npm run guardian`, 45 seconds apart, with `WARRANT_INSTANCE` naming the instance. The third confirmation writes their key to the registry, which never held another for this id | [aac7c47d...](https://stellar.expert/explorer/testnet/tx/aac7c47ddacae4c42f20d748e1a0154a198b1c93cc792c3901c6a1c1e8f56f2b), [a4226738...](https://stellar.expert/explorer/testnet/tx/a4226738a8257a3e14dca046de21f9e98a97efb01be38fa9030d26eb01b38cdf), [d1ada64a...](https://stellar.expert/explorer/testnet/tx/d1ada64a7636087df6e3d61c0ace8c5c4f7b6952891b1a296a24268be69cf950) |
| `npm run operator -- renounce`, with `WARRANT_INSTANCE` naming the instance (without a name the command is now refused), shows what it will do and a code, and sends nothing. With `--confirm` and the code it gives up the operator's manager role, reads the registry until it shows that, and then gives up the admin | [f33633f7...](https://stellar.expert/explorer/testnet/tx/f33633f7a6a70978a2301018d2ff2c96eb8e606d30b38553255a2fd3db6da30e), [03a8db0e...](https://stellar.expert/explorer/testnet/tx/03a8db0eb0c5f9d0539f05a57aadaee7726dbb5f91b9180fdef1c928de394892) |
| The operator then asks for `rotate_key`, `register_key`, `grant_role` and `revoke_role`: the registry refuses the four with error 2000, in simulation, so none was sent | the record's `operatorRefusedInSimulation` |
| Only now do Alice and Bob register with the token, and Alice sends two confidential transfers | [a337ad0e...](https://stellar.expert/explorer/testnet/tx/a337ad0e9fbdc484eb59a71d251fa09bde960aafbae6cfc8e053300bbd0893e4), [4b314986...](https://stellar.expert/explorer/testnet/tx/4b3149868baa166cdadce20cec031be1fbd030172f4e73f894f472328f191730), [0162cbd0...](https://stellar.expert/explorer/testnet/tx/0162cbd07ac8ebf37bbd1dce1c9e0e5000e8b09d70b0cdd65b1d80891daa4ed6), [a568d528...](https://stellar.expert/explorer/testnet/tx/a568d528ec332380a6dd8d6ecac0b2e595820139a07209290b01134b8cf00190) |
| The authority opens a checked warrant over the two; guardians 1 and 2 approve it | [ea2cb1f4...](https://stellar.expert/explorer/testnet/tx/ea2cb1f458cd8cedd6aa229f780e9b6e7e94467916019a54a89e87d48f7ebecf), [1dead5ba...](https://stellar.expert/explorer/testnet/tx/1dead5bac1e5affd9621cd02879c8982133d8be8c5d64a4a94cf13ce2c4f3d21), [d7f87490...](https://stellar.expert/explorer/testnet/tx/d7f87490dda09569f2973624626aabc92629f158c44e8a9abbf7d581da36dea0) |
| Each posts eight parts, accepted by the contract one by one (the last of each) | [bef0361f...](https://stellar.expert/explorer/testnet/tx/bef0361f143bb3ec3a2de8c360dc9e26f3cc60e1b817e756a4f685ecd6d5d4a2), [9b1f8009...](https://stellar.expert/explorer/testnet/tx/9b1f8009c1f9162a4f35fa9dcc45bc89cb3517d468007f525d025f3ffcfef54a) |
| The authority opens 18 XLM and 6.4 XLM, the amounts Alice sent, and at the notice date reveals the scope | [29f5fbe2...](https://stellar.expert/explorer/testnet/tx/29f5fbe2b63b062de801efaa157fd280219232740959e34a9081efe67c2a208e) |
| The 14 live entries of the three contracts that the run touched, extended to about 90 days | [f3804839...](https://stellar.expert/explorer/testnet/tx/f38048396ed2fefb3c24493677d45c9c6c44ef70d681962d3c535245e19d982e) |

`npm run verify -- --instance reference/no-admin.json` said on Dec 28 "27 facts checked: 27 ok, 0 warnings", and of the registry:
"nobody but the quorum's contract can replace the registry's key of auditor id 0: the registry has no admin, no account holds a
role that writes it, and no role grants that one". The snapshot, with no network, gives 26 facts, all ok: who holds the registry's roles is read only live.
A test (`packages/tools/test/no-admin.test.ts`) reads the registry's four transactions from their signed envelopes: deployed by the operator,
one grant, to the contract, and the two renunciations, all before the first account registered.

Time of each guardian's commands, on one Windows computer:

| Step | Guardian 1 | Guardian 2 | Guardian 3 |
|---|---|---|---|
| Key ceremony, `npm run guardian`, waiting for the others included | 2 min 19 s | 1 min 36 s | 50 s |
| Review of the warrant | 6 s | 6 s | |
| Approval and eight parts, waiting for the other approval included | 1 min 54 s | 1 min 4 s | |

What it does not show: three people. One script started every command, the guardians' included, on one computer, and approved
with the code its own review had printed. The renunciation holds for this registry only: the reference instance's
is another, given up later (section 29). What is given up is recovery: the key of this id never changes again. Guardians
can still be replaced with the same key, but with two shares lost or stolen no new key can take its place, and a later
build of the contract needs a new registry and token ([KEY_LIFECYCLE.md](KEY_LIFECYCLE.md)). The token keeps its own admin, which cannot change its registry
([THREAT_MODEL.md](THREAT_MODEL.md), "Registry admin"). Whoever holds two shares can still read what is encrypted to the key, as in every instance.

## 29. Dec 28: the reference instance's registry given up

On Dec 28, 2026 the account that deployed the reference instance, the author's
(`GC7NPP34FI2URIZEIIBSIAC4C3FTKDE32VFWM2ZBJTQLSYNUEBDGR7Q5`), gave up its two roles in the auditor registry
`CBO4FRGILGP5BN3IQN2ZHARIPWLK2QUFNHQNDWMK7PWTOLFIKSPN5VJU`, with
`npm run operator -- renounce --instance reference/testnet.json`: alone it showed what it would do and a code, and with
`--confirm` and the code it sent two transactions.
Record: [testnet-reference-renounce-dec28.json](../contracts/warrant/evidence/testnet-reference-renounce-dec28.json).

| What | Evidence |
|---|---|
| The account gives up the `manager` role: it can no longer write a key | [3eb22b87...](https://stellar.expert/explorer/testnet/tx/3eb22b8730bd695e9963deeafb52eb6389a7fd3a6c1f2b9cf60287d1264b39a1), ledger 6488463, 13:52:56 UTC |
| The account gives up the admin: nobody can grant the `manager` role again | [cd086e8d...](https://stellar.expert/explorer/testnet/tx/cd086e8dc30e4f8d354757159615d2cec353889d7d9bea6b9d10b249db7a6947), ledger 6488465, 13:53:06 UTC |

`npm run verify -- --reference` said before "50 facts checked: 49 ok, 1 warnings (misbehaviour or lateness the contract recorded, a superseded build, or someone who can replace the registry's key), 0 failed", and after
"50 facts checked: 50 ok, 0 warnings (misbehaviour or lateness the contract recorded, a superseded build, or someone who can replace the registry's key), 0 failed"; with `--history`, "94 facts checked: 94 ok, 0 warnings (misbehaviour or lateness the contract recorded, a superseded build, or someone who can replace the registry's key), 0 failed". Of the registry it now says "nobody but the quorum's contract can
replace the registry's key of auditor id 21: the registry has no admin, no account holds a role that writes it, and no role grants
that one".

What that rests on, and what it cost:

- **15 other contracts keep the `manager` role**, from earlier runs of this repository on the same registry. That role is for any
  auditor id: the registry would accept a key for id 21 from any of them. What stops them is their code: each runs a build pinned in
  [deployments/warrant-wasm.json](../deployments/warrant-wasm.json), which writes only the auditor id fixed when it was deployed
  (2, 3, 5, 7, 8, 9, 13, 18, 19, 20) and has no upgrade. `npm run verify` reads the code and the configuration of each, and lists them in a line of its own.
- **Recovery is gone.** With two of the three shares lost, transfers under this key can never be read again, and no new key can take
  its place for id 21. A guardian can still be replaced with the same key.
- **The build is fixed.** The reference instance runs `warrant-dec20`, whose deliveries are checked after they are published. A later
  build, `warrant-dec27` with checked deliveries included, can never take over id 21: it would need a new registry and token,
  as the second instance of the same guardians has (section 30).
- **No new contract can join this registry.** The scripts that grant a role or write a key there no longer run on it
  ([examples/gate](../examples/gate/README.md)).
- **It says nothing of the time before.** From Dec 22 to Dec 28 the author's account could have replaced the key. `npm run verify`
  reads that the registry's key is still the one the guardians made.

<a id="same-three-people"></a>

## 30. Dec 28 and 29: the same three people, on the build with checked deliveries

A second instance, on `warrant-dec27`, held by the same three accounts as the reference instance: Sec.Esp, kristen and Arthur. It does not
replace the reference instance, which stays as it was. The seat that changed hands and the two warrants of Dec 23 are of that one
(sections 19, 21 and 22); this one shows a key ceremony, a registry given up before any account registered with the token, and a warrant whose parts the
contract checked as each was posted.

Contract `CD4SIYHGOZDD2HJGFHKZQ2NEXGVQTSIIPGGIB3RYCULZESIWBFUB6JVR`, registry
`CAT7HZ3BZXHA4KLX2NJK3UFDC7Z7DGEI4KXJNZ3CB2VK6PK72VHQJKSA`, token `CC73TZ2FUUNRK3ONEIXNTICNTODEIS6K6JZLXVMGCFKAGVYRQ6VTV7DX`,
instance file [reference/three-people.json](../reference/three-people.json), snapshot
[reference/three-people-snapshot.json](../reference/three-people-snapshot.json), record
[testnet-three-people-dec28.json](../contracts/warrant/evidence/testnet-three-people-dec28.json).
The guardians ran `npm run guardian`; the author ran the other side with `npm run no-admin-run`, one step at a time (`setup`, `renounce`, `open`, `finish`): the operator,
the authority, which is fictional, and the wallets of Alice and Bob. Times are UTC.

| What | Evidence |
|---|---|
| The operator deploys the registry, as its admin and its only manager, and the token | [79fd5f42...](https://stellar.expert/explorer/testnet/tx/79fd5f42381916d04621d97748f87225d0b99d391bd8ef0effd2dac7091bedce), [6a305ae2...](https://stellar.expert/explorer/testnet/tx/6a305ae2d7032679fa572ed37ffd5670a8e0b965b6c58af7e3a179408457137b) |
| It creates the instance from the three guardians' public cards and makes its contract a manager | [cf918954...](https://stellar.expert/explorer/testnet/tx/cf918954a9f101d25f6f5f58f7489cdd408434d54c4025ca8a8d276146add22d), [e84922e4...](https://stellar.expert/explorer/testnet/tx/e84922e4349f8505907ecc7cbf7cca5528eb56546091e3508b7f38db7f5db75b) |
| Each guardian confirms the key; the third confirmation, Dec 29 at 02:46:06, writes it to the registry | [b7e2190b...](https://stellar.expert/explorer/testnet/tx/b7e2190b827cb2b09b67d89c1b37fd11c86cddbc2779798e62d9ac2554f75149) (Sec.Esp), [2193c69f...](https://stellar.expert/explorer/testnet/tx/2193c69feaf225c8b8fe25b0196ad3ade79ddef63d03cf90709ba80088373a0b) (kristen), [7962e237...](https://stellar.expert/explorer/testnet/tx/7962e23720010421dcd92e4d41ce0f4edf1d861a242db69ee9bbab86bf14817e) (Arthur) |
| The operator gives up its manager role, and then the registry's admin, Dec 29 at 02:51:31 | [7e9c2871...](https://stellar.expert/explorer/testnet/tx/7e9c287100e0e3d997c3003de1b9b8b4dc43fa4bc4690deb716938cd8797da4f), [79aff8a5...](https://stellar.expert/explorer/testnet/tx/79aff8a551ca85218666a52b53a0feff6cb0544c8ddc23f092a2624d965bf2a1) |
| The operator then asks for `rotate_key`, `register_key`, `grant_role` and `revoke_role`: the registry refuses the four, in simulation, so none was sent | the record's `operatorRefusedInSimulation` |
| Only now do Alice and Bob register with the token, and Alice sends two confidential transfers | [404c3d64...](https://stellar.expert/explorer/testnet/tx/404c3d64a4c38a73ab90419eb21a2729e8e4575f4d5c89ac920fd92302104326), [9e4e2a1e...](https://stellar.expert/explorer/testnet/tx/9e4e2a1e515256cf31b024abbd868f533340172c11d9cea082b97e2153439d3d), [b04fd8db...](https://stellar.expert/explorer/testnet/tx/b04fd8dbf07a75362377ee78912b33399c69f41f942a595c95d4fd31b06e4413), [dd39f386...](https://stellar.expert/explorer/testnet/tx/dd39f38670bcf5d11748b0ed356669e9a67d4a3c1c340ca951d88473273d652d) |
| The authority opens checked warrant 1 over the two | [be5bf57e...](https://stellar.expert/explorer/testnet/tx/be5bf57e11e1c7a4266dbf459f5c69d4c50b5f7db64e1d6932533b8fec74b8f8) |
| Sec.Esp and kristen approve it; the second vote, Dec 29 at 02:58:41, decides | [61fbc5ce...](https://stellar.expert/explorer/testnet/tx/61fbc5ce08ffbad39c643507c71770e240de1d08af184b6179dba74091eda40d), [47f77aeb...](https://stellar.expert/explorer/testnet/tx/47f77aebff3c07e703d6500d57dc6d3b677b14b83aad6b0b32f993a68ed0e29d) |
| Each posts eight parts, accepted by the contract one by one (the last of each) | [7f39cd69...](https://stellar.expert/explorer/testnet/tx/7f39cd699e277783a8e26e2eb007acb83682b34a5a937a2bb3144837ca7a3b79), [17080056...](https://stellar.expert/explorer/testnet/tx/170800568c427bf9a987b29bdcaeb63564786d4939fed2daf4c53fcfb019905f) |
| The authority opens 18 XLM and 6.4 XLM, the amounts Alice sent, and after the notice date, Dec 29 at 03:53:11, reveals the scope | [444c3cc7...](https://stellar.expert/explorer/testnet/tx/444c3cc7573430bbdfb681af870e2675168bc50a63ce7e9153ff376bc5061191) |
| The 11 live entries of the three contracts that the run touched, extended to about 90 days | [70a18a73...](https://stellar.expert/explorer/testnet/tx/70a18a7329557eedea047955e165eec30c75b13ee7ae6f2741c6de73a7c5245a) |

`npm run verify -- --instance reference/three-people.json` said on Dec 29
"27 facts checked: 27 ok, 0 warnings (misbehaviour or lateness the contract recorded, a superseded build, or someone who can replace the registry's key), 0 failed". The snapshot, with no network, gives
"26 facts checked: 26 ok, 0 warnings (misbehaviour or lateness the contract recorded, a superseded build, or someone who can replace the registry's key), 0 failed".

**Who the three are.** The same three accounts as the reference instance's, whose owners each posted a signed proof on
[issue 1](https://github.com/otavioturatti/countersign/issues/1) for that instance. Those proofs name its contract, not this one: nobody signed one for this
instance. A test (`test/people.test.ts`) fails if the three addresses in the two instance files differ.

What it does not show: that the three are independent. The author chose them and two are friends, and the ledger shows three
accounts, not three computers. Until the operator gave up its roles, during the key ceremony included, it could have replaced the key; no account had
registered with the token yet. No guardian was replaced here, and none posted a wrong part: sections 21, 24 and 27 have those. What is given up is recovery, as in section 28: with two shares
lost, no new key can take the place of this one.
