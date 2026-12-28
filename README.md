# Countersign

A confidential token on Stellar hides every amount, but one auditor key reads them all. **Countersign splits that key among three guardians: when a court orders a transfer revealed, two of them open that one, and the others stay closed.** One order can name up to eight transfers; on a checked warrant, even their number stays sealed until a notice date.

**Three people hold the key.** The testnet [reference instance](https://stellar.expert/explorer/testnet/contract/CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX) is held by three people, each on their own computer. The author's seat then [passed to an outsider the author invited](https://stellar.expert/explorer/testnet/tx/7a90aa3757e737237b8bd6d8512a67aa14dee829658e0b61629e7dbb2d6330c1), who [helped open a transfer](https://stellar.expert/explorer/testnet/tx/6bd1df2cfc438ae1ecb41b4d2e966edd02370b83f86c8549c339de3b78368b77) sent before they joined, with the same key. The other two are friends of the author ([who they are, and what is unproven](#guardians)). No single instance shows everything:

|Where|What it shows|What it does not|
|---|---|---|
|[Three people](#guardians), `warrant-dec20`|Shares on three people's own computers; a seat that changed hands; two warrants opened; a key only the contract can write|Parts checked as posted|
|[Three machines](docs/EVIDENCE.md#26-dec-27-three-guardians-on-three-operating-systems-in-public) in public CI, `warrant-dec27`|Linux, macOS and Windows guardians; every part checked as posted|Three people: one script|
|[No registry admin](docs/EVIDENCE.md#28-dec-28-a-registry-with-no-admin-and-no-manager-but-the-contract), `warrant-dec27`|Registry given up before any account registered|Three people: one script, one computer|
|[27 attacks](docs/EVIDENCE.md#24-dec-27-and-28-attacks-sent-to-the-testnet), `warrant-dec27`|All refused; nine against checked delivery|That no other attack works|

**Who it is for, and why they would pay.** Someone must hold the auditor key; the issuer's question is who. Countersign is for issuers of tokenized funds and bonds, held through banks and brokers, that do not want, or may not have, sight of balances. Today one stolen key exposes every holder's transfers. For a proposed US$18,000 to 72,000 a year for three guardian seats, no single key does. That price is a hypothesis: no issuer has validated it or adopted Countersign, and two guardians who collude could still open everything ([limits](#limits-stated-plainly)).

## Check it in a minute

**In your browser:** [the page](https://otavioturatti.github.io/countersign/) checks the reference instance on testnet. [Open one transfer yourself](https://otavioturatti.github.io/countersign/#try) (real cryptography, no chain). [Video](https://youtu.be/2mzx0N8ev48) (2:37).

**From a clone:** Node 22.12+, npm and git; no wallet.

```
git clone https://github.com/otavioturatti/countersign.git && cd countersign
npm ci
npm run judge             # one to two minutes, no network: rechecks the recorded runs
npm run demo              # about 8 minutes, on testnet, with a cheating guardian
npm run verify -- --reference   # the three people's instance
```

`npm test` runs 1117 tests (1160 with subtests), `npm run test:repo` runs 69 repository checks and `cargo test --release` runs 150 contract tests. [Commands](docs/REFERENCE.md), [all documents](docs/README.md).

Built for Stellar Hacks: Full Orbit. The project was named Warrant until Dec 27, 2026; commands and folders keep that name. [Another entry](docs/PRIOR_ART.md#the-other-warrant) has that name and goal: [what we added after reading it](docs/PRIOR_ART.md).

## Who it is for

**The issuer of a tokenized real-world asset whose holders are served by regulated intermediaries** ([why not just ask them](docs/MARKET.md#why-not-ask-the-intermediary)).

- **What it gives up.** Reading those accounts at will, and seizing their funds (freezing still works). An issuer that must see every balance should use [OpenZeppelin's permissioned profile](docs/MARKET.md#where-openzeppelin-points-the-other-way).
- **To adopt it:** one role grant on the auditor registry, no change to the token's contracts, and three guardians outside the issuer's team ([docs/ADOPTION.md](docs/ADOPTION.md), [proposed terms](docs/GUARDIAN-TERMS.md), signed by nobody yet). With auditor ids, an account cannot change id later, and a rule on who may pick which id needs a hook that Countersign does not ship.
- **What it costs:** the seats, plus a proposed US$600 to 3,000 per court order ([itemized](docs/MARKET.md#what-a-year-costs)). [Network fees](docs/COSTS.md).

**Why now.** SDF's meeting notes summarize Alex Voto's view, SDF's senior product manager of privacy ([Aug 6, 2026](https://developers.stellar.org/meetings/2026/08/06)): the auditor key should "only answer scoped requests when a regulator compels one". Today's market is small: Remura's pilot, the only public mainnet deployment we found, had two confidential transfers on Dec 11, 2026.

**Interest so far.** No issuer yet, but at least [seven other projects](docs/MARKET.md#the-same-key-in-other-projects-built-this-month) built on Stellar this month put OpenZeppelin's confidential token under one auditor key; another, on other technology, writes that ["choosing who holds that key matters"](https://github.com/JaDi03/terna/blob/76e2cc2539bc1fad9177fb29e3e1370d02f83fef/README.md#L217). Leonardo Grilo, owner of [GCSI](https://www.gcsi.com.br), [commented in public](https://www.linkedin.com/feed/update/urn:li:ugcPost:7541551269056970752?commentUrn=urn%3Ali%3Acomment%3A%28ugcPost%3A7541551269056970752%2C7542563013699014656%29) that shared custody "makes much more sense" than one person holding the key, and that GCSI is available as a guardian: an offer, not a contract. [His conditions](docs/MARKET.md#what-a-practitioner-told-us); [what counts against us](docs/MARKET.md).

## What is new

The cryptography is standard and [cited](docs/PRIOR_ART.md#where-the-techniques-come-from). What this project contributes is the protocol around it, for OpenZeppelin's unchanged Confidential Tokens:

- **Up to eight transfers under one seal** until a notice date. On a checked warrant, the default on new instances, their number stays hidden (since Dec 27).
- **Three people, and a seat that changed hands, same key.** The contract checks each new guardian's proof.
- **Violations on chain.** On an ordinary warrant, a guardian that slips another transfer into its delivery is recorded and suspended once it is published. A delivery nobody can publish escapes this.
- **Reusable.** A draft [Stellar Ecosystem Proposal](docs/sep/sep-draft-quorum-auditor-key.md), and a [second use](examples/sealed-records/README.md).

**Added on Dec 27, after reading [another entry](docs/PRIOR_ART.md#the-other-warrant) that already had its own version of each;** code and design are ours:

- **Parts checked as posted.** On a checked warrant, the contract refuses a wrong part, over blinded points ([run](docs/EVIDENCE.md#27-dec-27-parts-checked-by-the-contract-when-they-are-posted)). It [cannot tell](docs/PROTOCOL.md#16-checked-deliveries-implemented-run-on-testnet) if a point belongs to the order: guardians check that before voting, anyone after the reveal. A refused part suspends nobody and stays readable by the authority: alone it opens nothing, two guardians' can.
- **Requests by account and period.** Guardians check that nothing is missing ([about 7 days back](docs/ISSUERS.md#orders-name-an-account-and-a-period)); then [anyone can](docs/EVIDENCE.md#25-dec-27-a-request-by-account-and-period-in-two-warrants).
- **Joint accounts.** The authority can need a requester's and a court's key; a seat, two officers ([run](docs/EVIDENCE.md#23-dec-27-a-two-key-authority-and-an-organisations-seat)).
- **Holder lookup.** `npm run holder -- <G...> --reference` tells a holder which warrants name their transfers.
- **History archives.** `npm run verify -- --reference --history` rechecks recorded transactions there.

## How it works

```mermaid
sequenceDiagram
    participant G as Guardians 1, 2, 3
    participant W as Countersign contract
    participant R as OpenZeppelin registry
    participant A as Authority
    participant X as Anyone
    Note over G,W: Key ceremony, once
    G->>W: post_dkg: commitments
    G->>W: post_dkg_shares: sealed shares
    G->>W: confirm_dkg
    W->>R: rotate_key: group key
    Note over A,W: One warrant
    A->>W: propose_authority
    A->>W: open_checked_warrant or open_warrant
    G->>W: approve (two of three)
    G->>W: deliver_item (checked) or deliver (sealed)
    A->>A: two parts open the transfer
    Note over W,X: At the notice date
    A->>W: reveal_scope
    G->>W: publish_delivery: sealed ones checked
    X->>W: challenge_item, flag_late
```

**What an opening reveals:** the amount, the sender's balance after the transfer and the blinding factors. Transfers made before adoption stay readable by the old key.

**What the violations deter:** an official delivery that hands over more than the warrant names (`WrongPoint`). Leaks through a side channel are undetectable.

[Step by step](docs/REFERENCE.md#how-each-step-works), [what is proven](docs/PROTOCOL.md), [what is not](docs/THREAT_MODEL.md).

## What runs on testnet today

The demo recorded on Dec 20, 2026, on `warrant-dec20`, with contracts byte-identical to Remura's on mainnet, which Remura identifies as OpenZeppelin v0.8.0:

| What | Transaction |
|---|---|
| The key ceremony writes the group key into the unmodified registry | [05e0b422...](https://stellar.expert/explorer/testnet/tx/05e0b422cefe67c9a4665767f139741ac24a798b6f49bbb7e519e5138ee5868c) |
| A warrant for 25 XLM; two guardians deliver, and the amount matches the sender's wallet | [6a41a474...](https://stellar.expert/explorer/testnet/tx/6a41a474aebfb068e75665aee1c073489cbf7e21ba6f1c72bedfa9586236bde7) |
| A cheating guardian's extra item: recorded, suspended | [c1c6a893...](https://stellar.expert/explorer/testnet/tx/c1c6a8935654c87292359763955d74b734d0758b298168cfe97a9b638d41c911) |

[Every step](docs/REFERENCE.md#the-recorded-run-of-dec-20), [every run](docs/EVIDENCE.md).

## Guardians

The [reference instance](reference/testnet.json) is held by three different people, each running `npm run guardian` on their own computer with their own testnet account: Sec.Esp, an outsider the author invited, and kristen and Arthur, two friends of the author. The three wrote no code for Countersign and are not team members; this is a solo entry. Each posted a signed proof from their GitHub account ([issue 1](https://github.com/otavioturatti/countersign/issues/1), checked by `npm run guardian-proofs`). That proves neither separate computers nor that they are strangers.

**No account can replace the key.** The author's, admin and manager of its registry until Dec 28, 2026, gave up both roles for good ([3eb22b87...](https://stellar.expert/explorer/testnet/tx/3eb22b8730bd695e9963deeafb52eb6389a7fd3a6c1f2b9cf60287d1264b39a1), [cd086e8d...](https://stellar.expert/explorer/testnet/tx/cd086e8dc30e4f8d354757159615d2cec353889d7d9bea6b9d10b249db7a6947)). With two shares lost, nothing recovers it.

| What they did, Dec 22 and 23, 2026 | Transaction |
|---|---|
| Key ceremony between the author, kristen and Arthur | [7031d319...](https://stellar.expert/explorer/testnet/tx/7031d3198cb586676cc36e4bf53b6baf53069c75b52c11d38a87b50b7d4001f9) |
| Warrant 1: two guardians opened one transfer of 42.5 XLM | [docs/EVIDENCE.md](docs/EVIDENCE.md), section 19 |
| The author left the seat to Sec.Esp; same key | [7a90aa37...](https://stellar.expert/explorer/testnet/tx/7a90aa3757e737237b8bd6d8512a67aa14dee829658e0b61629e7dbb2d6330c1) |
| Warrant 2: Sec.Esp and one other opened that same transfer | [6bd1df2c...](https://stellar.expert/explorer/testnet/tx/6bd1df2cfc438ae1ecb41b4d2e966edd02370b83f86c8549c339de3b78368b77) |

[Setup](packages/guardian/README.md).

## For a regulated issuer

- **Mixed mode.** Accounts an intermediary serves go under the Countersign key; self-custodied accounts stay under the issuer's own key. When both sides are under Countersign the issuer reads no amount without a warrant; when one side is under its own key, it still reads that transfer. Sender, receiver and time are always public.
- **US payment stablecoins: not today.** The GENIUS Act asks for the capability to seize, which needs a proof made with the whole key.
- **Tipping off.** A guardian must read the sealed order, so a dishonest one can warn the target before the notice date. The public trail (`public_trail`) is optional.

[Duties, personal data, unresponsive guardians](docs/ISSUERS.md).

## Limits, stated plainly

1. **Testnet only**, a fictional authority, **no external audit** ([internal reviews](docs/INTERNAL_REVIEW.md)).
2. **Two colluding guardians open anything**, without a trace. The key is designed never to be assembled; that cannot be proven from outside.
3. **A guardian that left keeps an old share**, which still works with another old one ([docs/KEY_LIFECYCLE.md](docs/KEY_LIFECYCLE.md)).
4. **No clawback or continuous monitoring** under a Countersign key.
5. **With the v0.8.0 registry, its admin can take the key back** unless it renounces, for good. Our [fix](upstream/openzeppelin-983/README.md) is an unreviewed [draft pull request](https://github.com/OpenZeppelin/stellar-contracts/pull/1066).

[All 14, in full](docs/REFERENCE.md#limits-stated-plainly).

## Prior work and pre-existing code

All code and documentation was written from Dec 15, 2026, inside the event's build period. Not ours: the confidential-token SDK, vendored unmodified from `brozorec/stellar-confidential-token-sdk` (MIT, a personal repository marked not audited); the OpenZeppelin v0.8.0 wasm, read from Remura's mainnet contracts; what [REUSE.md](REUSE.md) lists.

Built with an AI coding assistant (Claude), directed and reviewed by the author.

[Mandacaru](https://github.com/otavioturatti/mandacaru/tree/0bb5e4031e8e06ebc8bd5c65eab7b78a3d9479ba), the author's earlier project, won the Zero-Knowledge & Privacy track of the Latam Caatinga Bounties: the [escrow](https://stellar.expert/explorer/public/contract/CC7XCUXD2NHDEAFMQ3NPC5346G25HF6RVR2DZHLB6CUFL33XMQAK23XF) [released the prize](https://stellar.expert/explorer/public/tx/5e65ff24fa5a57e217a99ec38c83a2f359821ada3cf3eef057a4e93c9b52075b) to the author's wallet `GAXU7BFY5HDIBEBUS2E5C3ZXJYMJMOISVDCMGLXTCHK5QZEHMTRWCRW4` (`npm run prior-work-prize`). No code from it is reused (`npm run prior-work-check`).

## License and security

MIT: [LICENSE](LICENSE). Vulnerabilities: [SECURITY.md](SECURITY.md).
