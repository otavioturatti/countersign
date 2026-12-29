# Countersign

A confidential token on Stellar hides every amount, but one auditor key reads them all. **Countersign holds that key 2 of 3 among guardians: when a court orders a transfer revealed, two open that one, and the others stay closed.**

**Try it in a minute, nothing to install:**

1. **[Open one transfer yourself](https://otavioturatti.github.io/countersign/#try).** As the court, name one of four made-up transfers; approve as any two guardians. That amount opens; the others stay closed. Real cryptography, no chain.
2. **[Check the 2-of-3 key on testnet](https://otavioturatti.github.io/countersign/).** The page runs 50 checks in your browser. On Dec 29, 2026: 50 ok.

[![Naming one of four transfers, two guardians approving, and only that amount opening](docs/img/open-one-transfer.gif)](https://otavioturatti.github.io/countersign/#try)

[Video](https://youtu.be/Ag-ulg66l1Q) (2:37). [Ten-minute read](docs/README.md).

**Three people hold the key.** On the testnet [reference instance](https://stellar.expert/explorer/testnet/contract/CAFPJRJYGR6D45QQ7LWYAJKHOA5NOY5OBACZ3GLJEDBH45A2DM6LLKIX), each holds a share on their own computer, with their own account and a signed proof posted from their own GitHub ([who they are](#guardians)). The author's seat [passed to an outsider the author invited](https://stellar.expert/explorer/testnet/tx/7a90aa3757e737237b8bd6d8512a67aa14dee829658e0b61629e7dbb2d6330c1), who [helped open a transfer](https://stellar.expert/explorer/testnet/tx/6bd1df2cfc438ae1ecb41b4d2e966edd02370b83f86c8549c339de3b78368b77) sent before they joined, with the same key. The other two are friends of the author. The same three accounts hold a [second instance](docs/EVIDENCE.md#same-three-people), whose contract checked every part as posted. No account can replace either key.

Testnet only, fictional authority, no external audit: [limits, stated plainly](#limits-stated-plainly).

**Who it is for.** Issuers of tokenized funds and bonds, held through banks and brokers ([why not just ask them](docs/MARKET.md#why-not-ask-the-intermediary)), that do not want, or may not have, sight of balances. Someone must hold the auditor key, and an issuer that holds it can only promise not to look. The ledger shows that three guardians made the key and two must act, not that two never collude: together they could open everything. An issuer would pay its three guardians, together, an estimated US$24,000 to 102,000 a year for ten court orders ([itemized](docs/MARKET.md#what-a-year-costs)), plus [network fees](docs/COSTS.md). No issuer has validated it or adopted Countersign.

## Run it from a clone

Node 22.12+, npm and git; no wallet.

```
git clone https://github.com/otavioturatti/countersign.git && cd countersign
npm ci
npm run judge             # 1-2 minutes, no network: rechecks recorded runs
npm run tamper            # ~1 minute, no network: alters recorded facts; verify catches 48 kinds of 57
npm run demo              # ~8 minutes, testnet, a cheating guardian
npm run verify -- --reference   # the three people's instance
npm run inspect -- --token <C...>   # who can replace a confidential token's auditor key
```

`npm test` runs 1163 tests (1240 with subtests, ten skipped on Windows), `npm run test:repo` runs 72 repository checks, `cargo test --release` 150 contract tests. [Commands](docs/REFERENCE.md).

Built for Stellar Hacks: Full Orbit. The project was named Warrant until Dec 27, 2026, as commands and folders still are. [Another entry](docs/PRIOR_ART.md#the-other-warrant) has that name and goal.

## Who it is for

- **What it gives up.** Reading balances at will; seizing funds (freezing still works). An issuer that must see every balance should use [OpenZeppelin's permissioned profile](docs/MARKET.md#where-openzeppelin-points-the-other-way).
- **To adopt it:** one role grant on the auditor registry, token unchanged, and three guardians outside the issuer's team ([docs/ADOPTION.md](docs/ADOPTION.md), [proposed terms](docs/GUARDIAN-TERMS.md), unsigned). With auditor ids, an account cannot change id later, and a rule on who may pick which id needs a hook that Countersign does not ship.

**Why now.** Transfers made before adoption [stay readable by the old key](docs/MARKET.md#why-now-in-full): adopt before the first. SDF's meeting notes summarize Alex Voto's view (senior product manager of privacy, [Aug 6, 2026](https://developers.stellar.org/meetings/2026/08/06)): the key should "only answer scoped requests when a regulator compels one". Today's market is small: Remura's pilot, the only public mainnet deployment we found, had two confidential transfers on Dec 11.

**Evidence that the question is real.** This shows the problem, not demand. At least [seven other projects](docs/MARKET.md#the-same-key-in-other-projects-built-this-month) built on Stellar this month put OpenZeppelin's confidential token under one auditor key; another, on other technology: ["choosing who holds that key matters"](https://github.com/JaDi03/terna/blob/76e2cc2539bc1fad9177fb29e3e1370d02f83fef/README.md#L217). Leonardo Grilo, owner of [GCSI](https://www.gcsi.com.br), [commented in public](https://www.linkedin.com/feed/update/urn:li:ugcPost:7541551269056970752?commentUrn=urn%3Ali%3Acomment%3A%28ugcPost%3A7541551269056970752%2C7542563013699014656%29) that shared custody "makes much more sense" than one holder, and that GCSI is available as a guardian: an offer, not a contract. [What counts against us](docs/MARKET.md).

## What is new

The cryptography is standard and [cited](docs/PRIOR_ART.md#where-the-techniques-come-from). What this project contributes is the protocol around it, for OpenZeppelin's unchanged Confidential Tokens:

- **Up to eight transfers under one seal.** Since Dec 27, on a *checked warrant* (the contract checks each guardian's part when posted, over blinded points), even their number stays sealed until a notice date.
- **Three people, and a seat that changed hands, same key.** The contract checks each newcomer's proof.
- **Violations on chain.** On an *ordinary warrant* (parts checked once published), a guardian that slips in another transfer is then recorded and suspended. A delivery nobody can publish escapes this.
- **Reusable.** A draft [Stellar Ecosystem Proposal](docs/sep/sep-draft-quorum-auditor-key.md), a [second use](examples/sealed-records/README.md).

**Added from Dec 27 to 29, after reading [another entry](docs/PRIOR_ART.md#the-other-warrant) that already had its own version of each;** code and design are ours ([compared](docs/PRIOR_ART.md)):

- **Parts checked as posted.** On a checked warrant, the contract refuses a wrong part ([run](docs/EVIDENCE.md#27-dec-27-parts-checked-by-the-contract-when-they-are-posted)). It [cannot tell](docs/PROTOCOL.md#16-checked-deliveries-implemented-run-on-testnet) if a point belongs to the order: guardians check before voting, anyone after the reveal. A refused part suspends nobody and stays readable by the authority: alone it opens nothing, two guardians' can.
- **Requests by account and period.** Guardians check that nothing is missing ([about 7 days back](docs/ISSUERS.md#orders-name-an-account-and-a-period)); then [anyone can](docs/EVIDENCE.md#25-dec-27-a-request-by-account-and-period-in-two-warrants).
- **Joint accounts.** The authority can need a requester's and a court's key; a seat, two officers ([run](docs/EVIDENCE.md#23-dec-27-a-two-key-authority-and-an-organisations-seat)).
- **Holder lookup.** `npm run holder -- <G...> --reference` lists the warrants naming a holder's transfers.
- **History archives.** `npm run verify -- --reference --history` rechecks recorded transactions there.
- **Token check, tamper test.** `npm run inspect`, `npm run tamper`: [above](#run-it-from-a-clone).
- **Attacks on testnet**, **a registry with no admin**: [table below](#what-runs-on-testnet-today).

## How it works

```mermaid
sequenceDiagram
    participant G as Guardians 1, 2, 3
    participant W as Countersign contract
    participant R as OpenZeppelin registry
    participant A as Authority
    participant X as Anyone
    Note over G,W: Key ceremony
    G->>W: post_dkg, post_dkg_shares, confirm_dkg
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

**What an opening reveals:** the amount, the sender's balance after the transfer and the blinding factors.

**What the violations deter:** an official delivery that exceeds the warrant (`WrongPoint`). Leaks by side channel are undetectable.

[What is proven](docs/PROTOCOL.md), [what is not](docs/THREAT_MODEL.md).

## What runs on testnet today

No single instance shows everything:

|Where|What it shows|What it does not|
|---|---|---|
|[Three people](#guardians), `warrant-dec20`|A seat that changed hands; two warrants opened; a key only the contract can write|Parts checked as posted|
|The same three, second instance, `warrant-dec27`|No registry admin before any account registered; one warrant opened, every part checked as posted|A seat that changed hands|
|[Three machines](docs/EVIDENCE.md#26-dec-27-three-guardians-on-three-operating-systems-in-public) in public CI, `warrant-dec27`|Linux, macOS and Windows guardians; every part checked as posted|Three people: one script|
|[27 attacks](docs/EVIDENCE.md#24-dec-27-and-28-attacks-sent-to-the-testnet), `warrant-dec27`|All refused, over synthetic transfers; nine against checked delivery|That no other attack works|

The demo of Dec 20, 2026, on `warrant-dec20`, with contracts byte-identical to Remura's on mainnet, which Remura identifies as OpenZeppelin v0.8.0:

|What|Transaction|
|---|---|
|The key ceremony writes the group key into the unmodified registry|[05e0b422...](https://stellar.expert/explorer/testnet/tx/05e0b422cefe67c9a4665767f139741ac24a798b6f49bbb7e519e5138ee5868c)|
|A cheating guardian's extra item: recorded, suspended|[c1c6a893...](https://stellar.expert/explorer/testnet/tx/c1c6a8935654c87292359763955d74b734d0758b298168cfe97a9b638d41c911)|

[Every run](docs/EVIDENCE.md).

## Guardians

The [reference instance](reference/testnet.json) is held by three different people, each running [`npm run guardian`](packages/guardian/README.md) on their own computer with their own testnet account: Sec.Esp, an outsider the author invited; kristen and Arthur, friends of the author. They wrote no code for Countersign and are not team members; this is a solo entry. Each posted a signed proof for this instance from their GitHub account ([issue 1](https://github.com/otavioturatti/countersign/issues/1), checked by `npm run guardian-proofs`). That proves neither separate computers nor that they are strangers.

**No account can replace the key.** The author's, admin and manager of its registry until Dec 28, 2026, gave up both roles for good ([3eb22b87...](https://stellar.expert/explorer/testnet/tx/3eb22b8730bd695e9963deeafb52eb6389a7fd3a6c1f2b9cf60287d1264b39a1), [cd086e8d...](https://stellar.expert/explorer/testnet/tx/cd086e8dc30e4f8d354757159615d2cec353889d7d9bea6b9d10b249db7a6947)). With two shares lost, nothing recovers it.

On Dec 22 and 23, the author, kristen and Arthur [made the key](https://stellar.expert/explorer/testnet/tx/7031d3198cb586676cc36e4bf53b6baf53069c75b52c11d38a87b50b7d4001f9), and two guardians opened a transfer of 42.5 XLM ([section 19](docs/EVIDENCE.md)).

## For a regulated issuer

- **[Mixed mode](docs/ISSUERS.md).** Accounts at intermediaries go under the Countersign key; self-custodied ones stay under the issuer's. When both sides are under Countersign the issuer reads no amount without a warrant; when one side is under its own key, it still reads that transfer. Sender, receiver and time are always public.
- **EU rules from July 10, 2027: an open question.** [Article 79 of Regulation (EU) 2024/1624](docs/MARKET.md#eu-2027) might reach tokens with hidden amounts; ask a lawyer first.
- **US payment stablecoins: not today.** The GENIUS Act asks for the ability to seize, which needs a proof with the whole key.
- **Tipping off.** Guardians read the sealed order, so a dishonest one can warn the target before the notice date. The public trail (`public_trail`) is optional.

## Limits, stated plainly

1. **Testnet only**, a fictional authority, **no external audit** ([internal reviews](docs/INTERNAL_REVIEW.md)).
2. **Two colluding guardians open anything**, without a trace. The key is designed never to be assembled, which outsiders cannot verify.
3. **A guardian that left keeps an old share**, valid with another old one ([docs/KEY_LIFECYCLE.md](docs/KEY_LIFECYCLE.md)).
4. **No clawback or continuous monitoring** under a Countersign key.
5. **With the v0.8.0 registry, its admin can take the key back** unless it renounces, for good. Our [fix](upstream/openzeppelin-983/README.md): an unreviewed [draft pull request](https://github.com/OpenZeppelin/stellar-contracts/pull/1066).
6. **OpenZeppelin is [redesigning the token](docs/REFERENCE.md#bn254).**

[All 16, in full](docs/REFERENCE.md#limits-stated-plainly).

## Prior work and pre-existing code

All code and documentation dates from Dec 15, 2026, inside the event's build period. Not ours: the confidential-token SDK, vendored unmodified from `brozorec/stellar-confidential-token-sdk` (MIT, a personal repository marked not audited); the OpenZeppelin v0.8.0 wasm, read from Remura's mainnet contracts; what [REUSE.md](REUSE.md) lists.

Built with an AI coding assistant (Claude), directed and reviewed by the author.

[Mandacaru](https://github.com/otavioturatti/mandacaru/tree/0bb5e4031e8e06ebc8bd5c65eab7b78a3d9479ba), the author's earlier project, won the Zero-Knowledge & Privacy track of the Latam Caatinga Bounties: the [escrow](https://stellar.expert/explorer/public/contract/CC7XCUXD2NHDEAFMQ3NPC5346G25HF6RVR2DZHLB6CUFL33XMQAK23XF) [released the prize](https://stellar.expert/explorer/public/tx/5e65ff24fa5a57e217a99ec38c83a2f359821ada3cf3eef057a4e93c9b52075b) to the author's wallet `GAXU7BFY5HDIBEBUS2E5C3ZXJYMJMOISVDCMGLXTCHK5QZEHMTRWCRW4` (`npm run prior-work-prize`). No code from it is reused (`npm run prior-work-check`).

## License and security

MIT: [LICENSE](LICENSE). Vulnerabilities: [SECURITY.md](SECURITY.md).
