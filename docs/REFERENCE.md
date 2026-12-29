# Reference

The detail behind the [README](../README.md): how each step works, every claim with the way to check it, every command,
the terms, and the limits in full.

## Claims and how to check each one

| Claim | How to check it alone | Status |
|---|---|---|
| The token, registry and verifier are byte-identical to the wasm of Remura's mainnet pilot, which Remura identifies as OpenZeppelin v0.8.0 | `npm run check-mainnet` prints the wasm hashes on both networks. Nothing here rebuilds them from OpenZeppelin's source | Works (the v0.8.0 label is Remura's) |
| A threshold opening returns exactly what the SDK's `auditTransfer` returns | `npm test`: `threshold_equals_sdk` and three differential tests on real testnet transfers made by the SDK (`brozorec/stellar-confidential-token-sdk`, a personal repository marked not audited) | Works |
| The registry key is the DKG's output, every commitment with a proof of knowledge checked on chain | `npm run verify -- --setup` recomputes the proofs, `K`, each `K_i` and the registry key | Works |
| One opening covers one event; one share opens nothing | Tests `opening_is_per_event`, `single_share_fails` | Works |
| Deliveries are correct without revealing the share | `verifyDelivery`, vectors shared with the Rust code; `npm run verify -- --warrant <id>` | Works |
| Deviations in a published delivery become on-chain violations; a delivery nobody can publish brings none | `WrongPoint` in `npm run demo`; `OutOfScope` and `BadProof` in [docs/EVIDENCE.md](EVIDENCE.md); `npm run demo -- --rogue label`; contract tests | Works |
| A trail left unrevealed past its notice date shows on chain as `LATE`; notice moves only by a new order two guardians approve | Transactions below; `npm run demo -- --full` | Works |
| Until the notice date a court order's text is sealed to each guardian, and only a salted commitment is public | `npm run verify` shows it sealed, then checks the published text and salt against the commitment; `orders.test.ts`, `sealed-order.test.ts`; the guide cycle on testnet ([docs/EVIDENCE.md](EVIDENCE.md)) | Works; a guardian can still warn the target ([docs/THREAT_MODEL.md](THREAT_MODEL.md)) |
| Some accounts keep a standing compliance key while others sit behind warrants, in one token | `npm run demo` (Carol under the compliance desk); `testnet-mixed` test | Works |
| The quorum passes the proof of possession of our #983 fix without assembling the key | `npm run demo:pop`; three `npm run guardian` processes on testnet ([docs/EVIDENCE.md](EVIDENCE.md)); `src/test/pop.rs`, `src/test/rfc9591.rs`, `packages/core/test/pop.test.ts`, `packages/guardian/test/pop.test.ts`, vectors `pop-v2.json`, `pop-v1.json` and RFC 9591's own (`rfc9591-e5.json`) | Works |
| A signer that goes silent in the proof of possession is blamed, and the other two finish | `pop_restart` on testnet ([docs/EVIDENCE.md](EVIDENCE.md)); `src/test/review.rs`, `packages/guardian/test/pop.test.ts` | Works |
| A bad or silent DKG dealer is disqualified; the other two make the key | `src/test/dkg.rs`, `src/test/review.rs`, `complaint.test.ts`, `dkg-timeout.test.ts`, `dkg-deadlines.test.ts`; `npm run dkg-failures` on testnet ([docs/EVIDENCE.md](EVIDENCE.md)) | Works (on testnet: a complaint answered and decided, on `warrant-dec20` too, and both one-day deadlines called on Dec 17 and, on `warrant-dec20`, on Dec 22) |
| The contract's Grumpkin arithmetic agrees with a reference library | `cargo test --release` in `contracts/warrant-diff` (against `ark-grumpkin`) | Works |
| The contract refuses votes, deliveries, reveals, publications and key ceremony messages that break its rules | `npm run attacks -- --check`; `npm run verify -- --attacks`; 27 refused transactions on testnet on `warrant-dec27`, and 18 on `warrant-dec20` ([docs/EVIDENCE.md](EVIDENCE.md), section 24) | Works, for the attacks listed |
| On a checked warrant the contract refuses a wrong part when a guardian posts it, and what it checks shows neither the transfers nor how many there are | `cargo test --release checked` in `contracts/warrant`; `npm run verify -- --instance reference/checked.json`; `npm run attacks -- --check contracts/warrant/evidence/testnet-checked-dec27.json`; refused transactions on testnet ([docs/EVIDENCE.md](EVIDENCE.md), 9 in section 24 and 8 in section 27) | Works; the reference instance runs the earlier build, where parts are checked once published. On a second instance the same three people used it ([docs/EVIDENCE.md](EVIDENCE.md), section 30) |
| An authority that needs a court's key, and a seat that needs two officers, cannot act on one key | `npm run verify -- --joint` reads the accounts' signers from the ledger ([docs/EVIDENCE.md](EVIDENCE.md), section 23) | Works; the refused attempts are in our record, not on the ledger |
| A request by account and period names every transfer, and no other | `npm run verify -- --request --history` compares it with the RPC and with two history archives ([docs/EVIDENCE.md](EVIDENCE.md), section 25) | Works; the programs check it, not the contract; a guardian's review reads the RPC (about 7 days) or, with `--history`, two archives it trusts |
| Three machines with three operating systems made and held the shares of one instance | `npm run machines -- check --history`; the job logs ([docs/EVIDENCE.md](EVIDENCE.md), section 26) | Works; the ledger shows three accounts, and that each was made on one machine is what the logs say |
| Who can replace the auditor key of a confidential token | `npm run inspect -- --token <C...>`, or "Check any confidential token" on the page | Works for OpenZeppelin's v0.8.0 token; for other code it says that it could not tell |
| Nobody ever held the whole key | **Not provable from outside.** The protocol never needs it, but nothing public can show that it was never assembled | Stated, not proven |

## Commands

```
npm run judge -- --live   # the judge's path plus read-only checks of the testnet and of Remura's mainnet contracts
npm run demo              # the whole story on testnet with fresh accounts, about 8 minutes, resumable: a checked warrant whose wrong part the contract refuses, then an ordinary one with a hidden extra item
npm run demo -- --fresh   # starts over from zero in a new folder (the old one is kept)
npm run demo -- --offline # no network: replays the recorded run and recomputes every check
npm run demo -- --full    # adds an extension approved by two guardians, challenge_point and challenge_item, about 10 minutes
npm run demo -- --ordinary   # the story of the recorded demo, with one ordinary warrant only, 6 to 8 minutes (--full works with it)
npm run verify            # read-only: recomputes the setup and every warrant of the demo from chain data
npm run verify -- --reference   # the same for the instance held by three people
npm run guardian -- review <id> --history   # a guardian: a request whose period the RPC no longer covers, read from the history archives (approve takes it too)
npm run verify -- --reference --history   # and its recorded transactions against the network's history archives (about 52 MB)
npm run tamper            # no network, 1 to 3 minutes: alters the records of `reference/*-snapshot.json` and `fixtures/demo/snapshot.json` one fact at a time and runs verify on each copy: 84 chosen kinds of change, 74 caught, 10 listed that a file alone cannot contradict (-- --snapshot <file>, --json)
npm run holder -- <G...> --reference   # read-only: which warrants name a transfer this account sent or received
npm run attacks           # sends 27 attacks to a fresh testnet instance, each refused by the contract, about 15 minutes
npm run attacks -- --check   # no network: the committed record of that run against itself
npm run verify -- --attacks  # read-only: each transaction of that record on the testnet (--history: also in the archives)
npm run demo:joint        # one ordinary warrant with a two-key authority and an organisation's seat, on testnet, 6 to 10 minutes
npm run demo:joint -- --record   # records that run again and keeps the recorded separate one, whatever build each ran on
npm run demo:joint -- --separate --record   # a checked warrant by the authority's commands, requester and court in two processes, about 15 minutes
npm run verify -- --joint    # read-only: both recorded runs of demo:joint and their accounts' signers (--offline, --history)
npm run authority -- request --account <G...> --from <2026-12-20> --until <2026-12-27> --legal-file <path>   # asks for a person and a period (--dry-run shows it, --record files the sealed orders)
npm run verify -- --request --history   # read-only: the recorded request by account and period names every transfer, and no other
npm run verify -- --statement <file>    # the statement someone holds is the one the chain commits to (with --request, --instance or --contract)
npm run request-run       # that request again with fresh accounts on testnet, about 22 minutes (its warrants are ordinary ones, with sealed deliveries; -- --help sends nothing)
npm run authority -- joint --cosigner <G...>     # makes the authority's account need another party's signature too
npm run authority -- register --handoff <file>   # signs into a file for the other party; also open, request, extend and publish
npm run cosign -- <file>  # the other party sees the transfers and the order, checked against the call's hashes, signs and sends it (npm run cosign -- init makes its key)
npm run checked-run       # checked deliveries with fresh accounts on testnet: wrong parts refused, a false blinded point caught, about 20 minutes (-- --help sends nothing)
npm run authority -- open --ordinary ...   # sealed bundles, one transaction per guardian, where the instance's build has checked deliveries
npm run verify -- --instance reference/checked.json   # read-only: the recorded run of checked-run (--snapshot reference/checked-snapshot.json: no network)
npm run operator -- renounce --instance <file>   # after the key ceremony: gives up the operator's manager role and the registry's admin, for good (alone it shows a code and sends nothing; --confirm <code> does it; npm run operator -- grant comes before, if deploy could not grant the role). renounce and grant need the instance named, with --instance <file> or WARRANT_INSTANCE: they have no default
npm run no-admin-run      # an instance whose registry only the quorum's contract can write, with fresh accounts on testnet, about 20 minutes (setup, renounce, open and finish run it step by step with three people's cards)
npm run verify -- --instance reference/no-admin.json   # read-only: the recorded run of no-admin-run, with no warning (--snapshot reference/no-admin-snapshot.json: no network)
npm run verify -- --instance reference/three-people.json   # read-only: the second instance of the reference instance's three guardians, on `warrant-dec27` (--snapshot reference/three-people-snapshot.json: no network)
npm run machines -- local # three guardians and a coordinator as four processes that share only the testnet, with a checked warrant, about 12 minutes
npm run machines -- check # read-only: the public run on three machines with a checked warrant, its guardians and the sender of each transaction (--offline, --history)
npm run guardian-proofs   # each guardian's account signed its GitHub name, and posted it from there
npm test                  # every package, the page and the example, no network
npm run typecheck
npm run doctor            # read-only: Node, testnet RPC, whether the ledgers are full, Friendbot, our verifier, and the time to live (TTL) of every contract the demo uses
npm run check-mainnet     # read-only: Remura's mainnet contracts, who controls their auditor key, the adoption plan
npm run inspect -- --token <C...>   # read-only: who can replace the auditor key of any confidential token, in one line (--network mainnet, --json)
npm run report            # writes warrant-report.html, one file that opens offline
npm run archive           # read-only: saves the token's events, and the reference instance's transactions, beyond the RPC's 7-day window (run it daily)
npm run costs             # read-only: recomputes the recorded testnet fees and estimates the mainnet ones
npm run demo:pop          # the quorum proves possession of its key to the registry of our #983 fix, about 6 minutes
npm run example:records   # the same quorum as the key of a sealed register, no token, about 4 minutes
npm run test:site         # the page's tests, and its archive compared with the testnet live
```

Every command above that can send transactions answers `--help` (`npm run checked-run -- --help`) with what it does and
stops there: it sends nothing and does not touch the network. `authority`, `operator`, `cosign` and `guardian` refuse an
option they do not know, before they touch the network, and suggest a close one when there is one: "unknown option --expire for open: did
you mean --expires?".

On Dec 29, 2026, `npm test` runs 1170 tests (1303 in the runner's count, with subtests) and `npm run test:repo` runs 72
repository checks; a few skip where they need another system's keystore, Unix file modes or a network download (5 on Linux, 10 on Windows).
`cargo test --release` runs 150 contract tests and ignores 8 (the seven cost runs in wasm and the vector writer).
Measured times by system: [docs/EVIDENCE.md](EVIDENCE.md), sections 10 and 20; macOS was not tried by hand.

**When the network is full.** `WARRANT_INCLUSION_FEE` is the most each operation offers for a place in a ledger, in stroops: a whole
number from 100 to 10000000, 100000 (0.01 XLM) when it is not set. The network charges 100 while there is room, and in a full ledger the
lowest offer that got in, never more than ours ([COSTS.md](COSTS.md)). A transaction that no ledger took is sent again one time, once it has
expired and cannot enter any more; after that the error says that the network may be full: run the same command again. `npm run doctor` says when it is.

**A holder's question.** `npm run holder -- <G...> --reference` tells an account holder which warrants name a
transfer they sent or received: state, authority, dates, approvals, deliveries, `LATE`, violations and, on a checked warrant, the parts the contract refused. When those could not all be looked for, a SKIP line says why and the command exits 3. The page answers
the same question from the data it holds. Only revealed scopes can answer. Sealed or unrevealed scopes, and transfers
that could not be read, are reported apart, never as a no. Without network, the command answers from the archive and
names the ledger it stops at; `--recorded` skips the network.

**Any token's auditor key.** `npm run inspect -- --token <C...>` reads one confidential token, on the testnet or with `--network mainnet`, and
ends with one line that says who can replace the auditor keys in its registry. The page's "Check any confidential token" does the same on the testnet.
Limits: it looks for keys under ids 0 to 199 and the ids the registry's contracts are configured with, and does not see which id each account uses. For code it
does not know it says that it could not tell, and exits 3. Who knows a key's secret today is not visible on the network.

**Altered records.** `npm run tamper` tests the verifier on altered copies of the recorded files. It showed that `npm run verify -- --snapshot` let
changes pass when the file held the right value a second time. Since Dec 29 verify also compares facts of the recorded state with the recorded events; without that
comparison, 42 of the 74 kinds it now catches would pass. The 84 are a chosen list, not a proof: other changes can still pass, such as an event's name or the votes of an extension. The 10 it cannot contradict from the file, such as an event left out, a transfer's sender, a fee or a transaction hash changed everywhere, are listed with
the reason: for those, run verify without `--snapshot`, which reads the network while the RPC still has the data.

**A request by account and period.** `npm run authority -- request` takes an account and a period (UTC; the end is not
included), finds on the network every confidential transfer of the token that the account sent or received, and opens
one warrant per 8 of them. The order text of each ends with the same statement: account, period, ledgers read, number
of transfers and every part's scope hash. `legal_basis_hash` commits to it, so it is sealed until the notice date and
anyone can check it afterwards. The guardian's review compares the request with the network before the vote: it fails on
a transfer missing, repeated, of another account or outside the period, and says `COMPLETE` only when it read the whole
period and every part. `npm run verify` and `npm run holder` make the same comparison once the orders are published.
Limits: complete means what the network shows for that token and that account. The RPC keeps about 7 days: for an
older start the command refuses unless `--partial`, and the review says from which ledger it cannot tell. `review` and
`approve` take `--history`: when the RPC no longer covers the period, they read it from the SDF history archives, up to
about a day, and trust them. Each transfer's own event must still be readable, from the RPC or the token's archive
(`npm run archive`). No recorded run used the option. `verify`
reads the history archives, up to about 2 hours of ledgers by itself and about a day with `--history`; a request opened
with `--partial` stays `CANNOT TELL` there. Transfers made through a spender cannot be opened by a warrant, and an
account that has one never reads as complete. About 45 parts fit in one order text
([docs/EVIDENCE.md](EVIDENCE.md), section 25).

**What the contract knows of an order.** It sees an authority that two guardians endorsed and a hash of the legal basis, never whether
the order is genuine or lawful. The guardians judge that, when they read the sealed text before they vote.

**Joint authority.** The authority can be a Stellar account that needs two keys, a requester's and a court's. The
contract is unchanged: the network checks the signatures before the call runs. The requester signs into a file; the
court completes it with `npm run cosign`. For a new warrant or an extension the file carries the transfers and the order
with their salts: before signing, `cosign` recomputes the scope hash and the order's hash, shows both texts, and refuses
a mismatch or a file without them. The account and period of a request are the order's own words, which `cosign` does not
check; the guardians do. The file reveals the sealed scope: send it by a private channel and delete it. Limits: a lone attempt is refused before entering a ledger, so only the
account's signers are on chain; and losing one key of the two locks the
account. On testnet, a requester and a court signed every transaction of a joint authority (register, open, extend,
publish) in separate processes, each holding only its own key, passing a file between them. Both processes ran on one
computer; the commands are made for two. `cosign` ran with `--yes`, so its question to a person was not exercised
([docs/EVIDENCE.md](EVIDENCE.md), section 23).

**Organisation seat.** A guardian's account can belong to an organisation: three officers, any two of whom must sign
what the seat sends, from key ceremony to delivery. Anyone can read the signers and thresholds on the ledger. Limits:
officers authorize transactions, but one computer still holds the seat's whole key share, and whoever controls it can
use the share outside the contract; and `npm run guardian` has no hand-off between officers, so the recorded run
signed for them through the library.

**Attacks.** `npm run attacks` sends 27 attacks to a fresh testnet instance as real transactions, each refused by the
contract ([docs/EVIDENCE.md](EVIDENCE.md), section 24). The committed record is on `warrant-dec27`; the one of 18 of them on
`warrant-dec20` is `contracts/warrant/evidence/testnet-attacks-dec20.json`, which both checks below take as a file. The error codes come from the diagnostic events the RPC
returned; the ledger itself keeps only that the call trapped. `npm run attacks -- --check` checks the committed record
offline; `npm run verify -- --attacks` asks the testnet for each transaction. Those the RPC no longer keeps it says so,
looks up in the history archives, and reports as NOT checked if they cannot be read; their error codes then rest on the
committed record alone. The transfers in the scopes are synthetic.

**Three machines.** `npm run machines -- local` runs three guardians and a coordinator as four processes that share
only the testnet. `.github/workflows/machines.yml`, started by hand from the Actions tab, runs the same roles on Linux,
macOS and Windows runners, without repository secrets; [docs/EVIDENCE.md](EVIDENCE.md), section 26, has two such runs: one with a checked warrant, as both use now, and an earlier one with sealed deliveries (`reference/machines-testnet-sealed.json`).
They find each other through an account whose key anyone can derive from the run's public id: an outsider who writes there can make the run fail, and the run checks what it reads. `npm run machines -- check`
compares its record (or another, given as a file) with the testnet: the contract's guardians, and the account that sent
each transaction; `--history` reads the transactions from the history archives, and `--offline` checks only that each
recorded transaction is signed by its account. The ledger shows three accounts, not three machines, and
runners that follow one script are not three independent people.

**The history archives.** With `--history`, two SDF history archives must agree that each recorded transaction is in its
ledger with the recorded outcome, and that its envelope hashes to the recorded hash and makes the recorded call. They
keep this until the testnet is reset. For the reference instance that covers its deploy and role grant, its token's
events, the key ceremony, warrants 1 and 2 and the guardian replacement, two failed transactions included
(`reference/archive/`); with `--attacks` or `--joint`, every transaction of that record. The archives hold no transaction meta, so contract events, return values and contract error
codes are not confirmed. Right after a new recording, `npm run verify -- --joint --history` can say `NOT checked` and exit with 3,
because the archives have not published those ledgers yet; run again some minutes later, it exits with 0. All the archives are run by the SDF, and the ledger header chain is not recomputed.

[site/index.html](../site/index.html) opens in a browser with no command. When it opens, your browser reads the
reference instance from the testnet and checks it with the functions `npm run verify -- --reference` runs, who can
still replace the registry's key included; then it does the same for the other recorded instances. Each check says
whether it was read live or came from the archive kept in the repository (`site/data/`), which stands in for transfers and events
the RPC no longer has (about 7 days). With no network the page says so and shows the archived result with its date; after 30 seconds without an answer from the testnet its first line says that too. It cannot
read the history archives: `npm run verify -- --reference --history` does.

## How each step works

Each guardian computes its partial `k_i·R_e` from its share and the
transfer's ephemeral point `R_e`, encrypts it to the authority (ElGamal on
Grumpkin) and attaches an 80-byte proof, a Sigma protocol made
non-interactive, that the ciphertext holds `k_i·R_e` for the `k_i` of the
public `K_i`; anyone can check it. Two partials combine, with Lagrange coefficients,
into `k·R_e`, which opens the transfer exactly as the SDK's `auditTransfer`
opens it with the whole key.

**What an opening reveals.** The amount, the sender's balance right after the
transfer with its blinding factor, and the blinding of the transfer
commitment: that is OpenZeppelin's auditor format, and a balance sums up the
sender's whole history. Transfers made before adoption stay readable by the
old key; Countersign cannot change that.

**What the violations deter.** At publication, an item a guardian committed
in its delivery outside the scope (`OutOfScope`) or under another event's
point (`WrongPoint`) becomes a violation on chain and suspends that guardian;
anyone can then have the contract check a delivery proof (`BadProof`). This
deters a guardian from using its official delivery to hand over more than the
warrant names. A partial or a share leaked through a side
channel is undetectable; tracing schemes exist and are not built here ([docs/PRIOR_ART.md](PRIOR_ART.md)).

**Who is blamed in the key ceremony.** A guardian whose share does not verify complains
on chain, and the accused dealer must reveal that share. A dealer whose revealed share does
not match its commitments, or that does not answer within a day, is disqualified and the
other two make the key; a revealed share that matches is used and blames nobody. A key that revealed shares would leave to one guardian is refused, and the epoch restarts (builds from `warrant-dec18` on; `npm run verify` fails on such a key made by an earlier build).

With the registry of our fix for OpenZeppelin #983 (`Bound` mode), the guardians also
prove possession of the key with a two-round threshold Schnorr signature that follows RFC 9591
(FROST), with the registry's challenge in place of RFC 9591's `H2` ([docs/PROTOCOL.md](PROTOCOL.md), section 9), run by `npm run guardian` after the key ceremony.
What is proven and what is not: [docs/PROTOCOL.md](PROTOCOL.md), [docs/THREAT_MODEL.md](THREAT_MODEL.md).

## The recorded run of Dec 20

The build `warrant-dec20`, the one the reference instance runs (see [Terms used here](#terms-used-here)), ran end
to end on Dec 20, 2026 in the recorded `npm run demo -- --full`, contract
`CAN5N2NQ2PRRLRYGJHPOQ3RXD4P2FMJVHSRKZFS52NRCCHTXV7RURGKF`, on a token, registry and verifier whose wasm is byte-identical to Remura's mainnet contracts:

| What | Transaction |
|---|---|
| The issuer grants the Countersign contract the registry's `manager` role, its only signature | [d4382bba...](https://stellar.expert/explorer/testnet/tx/d4382bba81bd31c9c5babd8e922db08879798268fb6188fc89a2b4616fbf54c7) |
| Three guardians run the DKG; the third confirmation writes the group key into the unmodified registry | [05e0b422...](https://stellar.expert/explorer/testnet/tx/05e0b422cefe67c9a4665767f139741ac24a798b6f49bbb7e519e5138ee5868c) |
| A real confidential transfer (25 XLM) under the quorum key | [07470316...](https://stellar.expert/explorer/testnet/tx/07470316cf2d37303432795068f1bd716d9cf1d6b60247e6e4670dc02ed36beb) |
| The warrant for it; two guardians deliver; the authority's opening equals the sender's wallet and `C_transfer` | open [6a41a474...](https://stellar.expert/explorer/testnet/tx/6a41a474aebfb068e75665aee1c073489cbf7e21ba6f1c72bedfa9586236bde7), deliver [359546f2...](https://stellar.expert/explorer/testnet/tx/359546f2905d2b2f26f26f42a6d3edc7d002e3d8a8ec059daf7ce7b75ed94173), [b58bac56...](https://stellar.expert/explorer/testnet/tx/b58bac5637f211b79990cd4974158871ddac37057fd5c1882abffcf9ae60c5f4) |
| The authority asks to move the notice date under a new order; two guardians vote `extend`, and the second vote applies it | request [8991a9e1...](https://stellar.expert/explorer/testnet/tx/8991a9e1d009b54e6761fae7064b768ba6295e2640c022b6795a88a76e23025c), votes [61760520...](https://stellar.expert/explorer/testnet/tx/61760520446fe8810096497bc22e0ac089bcd3b092ff3e84093a09eee6c40934), [bd5e9948...](https://stellar.expert/explorer/testnet/tx/bd5e994850900780229c7c72c27ed3af9e0fbe75f1a18447b215b0d5df77862d) |
| Nobody publishes at the new date: `LATE` recorded by anyone while the scope is still sealed | [eb32427e...](https://stellar.expert/explorer/testnet/tx/eb32427ed961d93f71c046758bafb53157310b554118bdfe9ee90e1e21534298) |
| Scope revealed; guardian 2's extra item becomes a `WrongPoint` violation and suspends it | reveal [d67874d7...](https://stellar.expert/explorer/testnet/tx/d67874d76c62cf64d61d0c691526b5233467f2a6e515075e615de1735eccbdda), publish [c1c6a893...](https://stellar.expert/explorer/testnet/tx/c1c6a8935654c87292359763955d74b734d0758b298168cfe97a9b638d41c911) |
| The contract checks a published delivery proof (`challenge_item`): valid, 250.6M of the 400M instruction limit | [637211be...](https://stellar.expert/explorer/testnet/tx/637211be18453716779c5b148c67ddcccbc470c2a96723b65d14d141b30f2457) |

The key ceremony, the two warrants and the guardian swap of the reference instance ran between three people
([Guardians](../README.md#guardians)), and so did the key ceremony and the warrant of a second instance ([EVIDENCE.md](EVIDENCE.md), section 30); two public runs used three machines of one company; in every other run the three guardians were three accounts on one machine. Those show the
protocol, not separate operators. The proof of possession, complaints and timeouts in the key ceremony, `OutOfScope`,
`BadProof` and every earlier run, oldest first: [docs/EVIDENCE.md](EVIDENCE.md).

**Not in this version:** sunset dates; the
drand time lock for them was cut, and new instances refuse a sunset.

## The guardian command

Set up once (Node 22.12 or newer and git):

```
cd ~
git clone https://github.com/otavioturatti/countersign.git
cd countersign
npm ci
npm run guardian -- init --label "<your name or nickname>"
```

`npm run guardian -- init` also works without `--label`. It creates a testnet
account through Friendbot and an X25519 key, keeps them in `~/.warrant`
encrypted by your system's keystore (Windows DPAPI, the macOS keychain, the
Linux Secret Service, or a passphrase where none answers), and prints your
public guardian card. Details and `backup`: [packages/guardian](../packages/guardian/README.md).

Every later step, when asked:

```
cd ~/countersign
git pull
npm ci
npm run guardian
```

The project was named Warrant until Dec 27, 2026. A clone made before that is in a folder named `warrant`: use `cd ~/warrant`
there, and `git pull` keeps working. The fictional court orders in `reference/testnet.json` still say "the Warrant reference instance": a salted hash of each text is on chain, so the text cannot change.

`npm run guardian` with no arguments shows what is pending and does your part
(on an instance for the #983 registry, that includes the proof of possession).
The same steps, one at a time:

```
npm run guardian -- status                  # the instance, the three guardians, the current stage
npm run guardian -- next --wait 15m         # DKG rounds, then the next step that is due
npm run guardian -- review <warrantId>      # who asked, the legal basis sealed to you, how many transfers, dates, checks
npm run guardian -- approve <warrantId>     # shows the review, asks, then votes and delivers your encrypted partial
npm run guardian -- reject <warrantId>
npm run guardian -- next                    # at the notice date: publish what you delivered
npm run guardian -- --help
```

If the authority asks to move a notice date, `npm run guardian` shows the
request, with the new order (sealed to you) checked against its hash on chain, and asks
"Approve this extension? (y/n)". One step at a time: `npm run guardian -- review <warrantId>`,
then `npm run guardian -- extend <warrantId>`. `approve`, `extend` and `reshare <id>` ask before writing anything;
without a terminal they act only with `--confirm <code>`, the code their screen and `review` (`status` for `reshare`) show, and only on the screen this computer showed it with.

On Windows, if PowerShell refuses to run `npm`, use `npm.cmd` instead of `npm`
in every command; [packages/guardian](../packages/guardian/README.md) explains
what PowerShell does to `--`. Testnet only: nothing asks for money or a wallet.

## Terms used here

- **Remi and Remura.** Remi FZC LLC is the company; Remura is its confidential
  USDC product, whose pilot runs OpenZeppelin's Confidential Tokens on Stellar
  mainnet. Countersign has no relationship with either; it reads their contracts.
- **Guardian card.** The public part of a guardian: its testnet `G...` address
  and X25519 public key, printed by `npm run guardian -- init`.
- **Notice date.** When an approved warrant's scope, deliveries and court order texts become public; a warrant never approved keeps its order text sealed.
- **`LATE`.** What anyone can record when an approved warrant's scope is still unrevealed at its
  notice date plus a grace period. It names the guardians whose deliveries are unpublished, those that gave only some parts of a checked warrant and the approvers that gave nothing,
  not the authority, which also holds the scope; the flag stays on record after the scope is revealed, and `npm run verify` reports it.
- **`V080` mode and `Bound` mode.** In `V080` mode the contract is a `manager`
  of OpenZeppelin's unmodified v0.8.0 registry and writes the key with
  `rotate_key`. In `Bound` mode the registry of our #983 fix binds the auditor
  id to the contract, which writes the key only with a proof of possession.
- **Pinned build.** Each Countersign build we deployed, in [deployments/warrant-wasm.json](../deployments/warrant-wasm.json)
  with its wasm SHA-256 and commit; `npm run verify` passes only `warrant-dec20` (the
  reference instance's) and `warrant-dec27` (the same with checked deliveries, which new instances get), warns on older instance builds, fails the gate skeleton and cost bench; a warning names the fixes that build lacks, and CI rebuilds and compares each.
- **Gate runs.** The first testnet runs, on Dec 15, 2026, by the `gate:*`
  scripts in [examples/gate](../examples/gate/README.md).

## Limits, stated plainly

1. **Testnet only**, with a fictional authority; the legal profiles are
   illustrative, not legal advice. Recorded runs used three accounts on one machine, except the key ceremonies, the warrants and the guardian swap of the reference instance, the key ceremony and the warrant of the second instance of the same three people, and two public runs on three machines.
2. **An opening reveals more than the amount** (the sender's balance after the
   transfer and its blinding), and transfers made before adoption stay
   readable by the old key. Two openings of transfers sent by the same account therefore show the net change of its
   spendable balance between them, which includes transfers no warrant named: the net total, not each amount or how many there were.
3. **In this scheme a side channel is undetectable**, and two colluding guardians can open
   anything. Violations see only what a guardian commits in its delivery, and on a checked warrant a refused part brings none, though the authority can read it in the failed transaction; `npm run verify` lists those that Horizon shows from the guardians' accounts, and exits 3 when it could not read them all ([PROTOCOL.md](PROTOCOL.md), section 16); tracing is future work.
4. **A share is as safe as the guardian's account.** `share.json` and
   `identity.json` are encrypted at rest by default, the data key held by
   Windows DPAPI, the macOS keychain, the Linux Secret Service or a
   passphrase: not against malware running as the guardian's own account.
   The keychain has a real test in the CI matrix; nobody ran it on a Mac by hand.
5. **A guardian that delivers less than the scope brings no violation**: the contract checks each item it
   receives, not that every transfer is there. `npm run verify` warns of it, and the authority's command opens the others and names the one that stays closed.
6. **On an ordinary warrant, delivery proofs are checked on chain only when challenged**, after
   publication; at delivery the scope is still sealed. The authority checks
   them off chain on receipt. On a checked warrant (build `warrant-dec27`) the contract verifies
   every part when it is posted, at eight transactions per guardian ([PROTOCOL.md](PROTOCOL.md), section 16).
   A delivery cut off halfway may already open a transfer: it counts as one, and the command of every guardian that approved, also one that posted nothing, reveals the scope at the notice date.
   The reference instance runs `warrant-dec20`, without it: its four published proofs were
   checked by its contract on Dec 27 ([EVIDENCE.md](EVIDENCE.md), section 27).
7. **A silent DKG guardian costs a day per stalled step** before `dkg_timeout` (it ran on testnet on Dec 17, 2026, and on `warrant-dec20` on Dec 22). Any two guardians can replace the third, keeping the key; that cannot take the old share away: a guardian that left, with another old share, still opens everything under the key, past and future; from generation 2 on, a share also comes back from the chain with the `identity.json` of its guardian, so a refresh that should outlive a stolen `identity.json` moves the guardians to new identities; a stalled redistribution blames nobody; a lost share and the admin's renunciation: [docs/KEY_LIFECYCLE.md](KEY_LIFECYCLE.md).
8. **No clawback, D-auditor or continuous monitoring** under a Countersign key:
   those circuits need one prover with the whole key (use mixed mode, whose choice of accounts needs a hook in the token). Only
   `Transfer` events are opened.
9. **With the v0.8.0 registry, its admin can re-grant `manager`** unless it
   renounces. On the reference instance it has: the author's account that deployed it was admin and `manager` of the registry until Dec 28, 2026, and gave up both ([EVIDENCE.md](EVIDENCE.md), section 29; [docs/THREAT_MODEL.md](THREAT_MODEL.md), "Registry admin"). So it has on the instance of `reference/no-admin.json`, with scripted guardians on one computer (section 28), and on the second instance of the reference instance's guardians, before any account registered (section 30). That cannot be undone, and with two shares lost no new key can take the place of the old one. On a registry whose admin has not, `npm run verify` warns. Our #983 registry prevents it, but it is our proposal ([offered on the issue](https://github.com/OpenZeppelin/stellar-contracts/issues/983#issuecomment-7744959826)
   on Dec 15, 2026; draft pull request [#1066](https://github.com/OpenZeppelin/stellar-contracts/pull/1066) since Dec 22, 2026, not reviewed yet: a maintainer answered that the review waits for the holidays; [upstream/openzeppelin-983](../upstream/openzeppelin-983/README.md)).
10. **The OpenZeppelin stack.** Its diff audit of v0.8.0 covers, per Remura's
   reading, only part of the confidential code; proofs use the non-ZK
   UltraHonk flavour (stellar-contracts#996); the SDK needs `@stellar/stellar-sdk` 14.6.1.
11. **The testnet RPC keeps events for about 7 days**: the issuer runs
    `npm run archive` daily, and a missed day older than a week is a gap. The reference token's archive is committed
    (`reference/archive/`): `npm run verify -- --reference` reads it, each transfer confirmed by Horizon, once the RPC
    has forgotten those ledgers. The hash, ledger, outcome and call of the instance's own transactions are committed
    there too, and `--history` checks them against the network's history archives; what their events said then rests on
    this repository's records. A failed transaction emits no event: the archive records it only when named (`--tx <hash>`).
12. **Publication depends on one honest guardian or the authority**; there is
    no time lock, and `LATE` makes silence visible.
13. **Fees are mostly rent** ([docs/COSTS.md](COSTS.md)), whose rates move
    with each network. An ordinary warrant of one transfer cost 4.12 to 7.80 XLM
    on the testnet on Dec 16 and 20 and 1.02 to 1.11 XLM from Dec 23 to 27, and an estimated 1.85 to 1.98 XLM on the mainnet; a checked one of two transfers cost 2.05 XLM on the testnet, an estimated 2.15 to 2.16 XLM on the mainnet; keeping the
    wasm alive 30 more days, shared by every instance of the build, would cost 213.21 XLM
    on the testnet and about 27.6 XLM on the mainnet.
    The guardians' fees are far larger ([docs/MARKET.md](MARKET.md)).
14. **No external review.** The internal adversarial reviews of Dec 16, Dec 18
    and Dec 20, not an audit, with what each fixed and what stays a stated
    limit, are in [docs/INTERNAL_REVIEW.md](INTERNAL_REVIEW.md); [test-vectors/INSECURE](../test-vectors/INSECURE/README.md)
    publishes test secrets on purpose.
15. **An open legal question in the European Union.** From July 10, 2027, article 79 of Regulation (EU) 2024/1624 prohibits
    crypto-asset service providers from keeping accounts that allow "the anonymisation or increased obfuscation of transactions".
    Whether a token with hidden amounts falls under it, we do not know; a lawyer should answer it first ([docs/MARKET.md](MARKET.md#eu-2027)).
16. <a id="bn254"></a>**The token we build on is being redesigned.** After the Ethereum Foundation warned on Dec 6, 2026 that the BN254 curve should be treated as insecure,
    OpenZeppelin [wrote](https://www.openzeppelin.com/news/bn254-warning-what-to-do-next) that its Stellar Confidential Token uses that curve and is being redesigned, and that no practical attack is public.
    Countersign would have to follow that redesign. Our own contract computes on another curve, Grumpkin, defined over BN254's scalar field, and verifies no BN254 proof itself; no cryptographer has reviewed what the warning means for it.

## Repository

```
contracts/warrant/         the Soroban contract (interface: INTERFACE.md; testnet evidence: evidence/)
contracts/warrant-diff/    the contract's Grumpkin arithmetic tested against arkworks (and grumpkin-bench/, a cost bench)
packages/core/             DKG, proofs, threshold combination, encrypted delivery, sealed boxes, opening
packages/chain/            client of the Countersign contract, transactions, host allowlist, in-memory contract
packages/guardian/         npm run guardian, the command each guardian runs on their own computer
packages/cli/              npm run authority, npm run cosign and npm run operator
packages/tools/            npm run demo, demo:joint, verify, holder, inspect, doctor, check-mainnet, report, archive and costs
examples/gate/, gate/      the gate runs of Dec 15, with their logs and deployment records; examples/pop/: npm run demo:pop
examples/sealed-records/   npm run example:records: a sealed register opened one record per warrant
site/, scripts/            the transparency page, which checks the testnet live, and its archive; the build check, npm run prior-work-check and prior-work-prize
upstream/openzeppelin-983/ our patches for OpenZeppelin issue #983; wasm/oz-983/ the registry built from them
vendor/confidential-sdk/   brozorec/stellar-confidential-token-sdk at aad1706, MIT, not audited (VENDORED.md)
wasm/                      the wasm of Remura's mainnet contracts, with SHA256SUMS; wasm/warrant/ the pinned build
deployments/               every Countersign build we deployed, pinned to its commit
fixtures/, reference/      a recorded demo run and archives; the reference instance, the second instance of its guardians, and the runs with joint accounts
docs/                      REFERENCE, PROTOCOL, THREAT_MODEL, MARKET, PRIOR_ART, ADOPTION, ISSUERS, KEY_LIFECYCLE, COSTS, EVIDENCE, INTERNAL_REVIEW, report/, sep/
```

**Reproducible builds and CI** ([.github/workflows/ci.yml](../.github/workflows/ci.yml)):
every pinned wasm rebuilt from its commit and compared with the deployed hash;
`cargo fmt`, `clippy` and `cargo test`; the Node tests and repository checks
(with the page, the example and the proposal); 85% line coverage on
`packages/core`; the offline replay of the recorded demo. The testnet runs
(`npm run test:e2e`) need Friendbot and run by hand.
