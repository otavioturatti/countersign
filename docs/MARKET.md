# Who would adopt Countersign, why now, and at what cost

The evidence behind the README's market sections, with what counts against it. Not legal advice.
No issuer has adopted Countersign and none has told us it would.

## The first customer we have in mind

The issuer of a tokenized real-world asset (a fund share, a bond) on Stellar whose holders are served by
regulated intermediaries, and that wants transfer amounts hidden from the public. The intermediary builds each
of its customers' transfers, so it knows the amounts and monitors them; the issuer needs an amount only when a
court, a supervisor or an auditor asks for one. That is the case Countersign fits. It fits worse:

- **A payment stablecoin offered in the US**, which cannot adopt it as it stands (below).
- **A stablecoin elsewhere.** The FATF's report of Mar 3, 2026 on stablecoins and unhosted wallets lists, among good
  practices, issuers being able "to freeze, burn or withdraw stablecoins in the secondary market"
  ([summary by A&O Shearman](https://finreg.aoshearman.com/fatf-targeted-report-on-stablecoins-and-unhosted-wallets); we
  read summaries, not the report). Freezing works under a Countersign key; burning from one account does not.
- <a id="eu-2027"></a>**An issuer served by intermediaries in the European Union, from July 10, 2027: an open question.** From that date,
  [Regulation (EU) 2024/1624](https://eur-lex.europa.eu/eli/reg/2024/1624/oj), article 79, prohibits crypto-asset service
  providers from keeping accounts that allow "the anonymisation or increased obfuscation of transactions, including through
  anonymity-enhancing coins". Whether a token with hidden amounts, public addresses and an auditor key falls under it, we do
  not know, and it is a question for the token itself before it is one for Countersign. A lawyer should answer it first.
- **Self-custodied accounts**, which nobody but the issuer monitors: those stay under the issuer's own key.

## Why not ask the intermediary

If the bank, exchange or custodian already knows its customers' amounts, a court can simply order it to answer. Usually it
should, and then nothing needs to be opened. Three reasons to split the key remain, the main one first:

- **The key exists either way.** Every transfer of the token is encrypted to an auditor key, whether or not anyone ever uses
  it. An issuer that says "we never look" still holds, or pays someone to hold, a key that reads every holder. Countersign
  decides who holds it; that matters most when it is almost never used.
- **The intermediary may not be able to answer, or may be the one under investigation**: it is insolvent, it sits in a
  country where the order does not bind it, or its own records are what is in doubt.
- **An answer can be checked.** The intermediary's reply is its own statement. An opening gives the amount the transfer
  itself carries on the ledger, so the authority can compare the two.

What this does not solve: an opening gives an amount for an address, and who is behind the address is still the
intermediary's to say. And since most orders can go to the intermediary, openings should be rare. We have no data on how
many an issuer would receive in a year; the ten used below are an assumption.

## Where OpenZeppelin points the other way

For regulated assets, OpenZeppelin also ships a "permissioned profile": "the configuration for regulated assets whose
issuer must see every balance and may have to enforce rules on them" ([compliance.md, "Permissioned Profile"](https://github.com/OpenZeppelin/stellar-contracts/blob/89e8dc88342989156c62485611f6f27ed7c173b1/packages/confidential/docs/compliance.md#permissioned-profile)).
Its compliance service "holds the designated auditor key and therefore decrypts every operation", every account is bound
to that one auditor, and it requires clawback. That is the opposite of Countersign, and an issuer that needs it should use it.
Countersign is for the issuer that does not want, or may not have, that sight. What such an issuer gives up:

- **Seizing** from one account, and **recovery** of the balance of a holder who lost its key: in that profile the auditor
  builds both proofs with the whole key.
- **Rules on hidden balances** (a holding limit, a payout in proportion to holdings). Addresses stay public, balances do
  not: the intermediaries would have to report them. We have not built or tested that.

How many issuers of real-world assets accept this, we do not know. On Dec 26, 2026 we asked four companies that tokenize assets; none has answered yet.

## Who keeps the register of holders

The first question of a fund or bond issuer: who owns how much, for payouts, votes, holding limits and taxes. Under a
Countersign key the issuer does not see it on the ledger. It works when ownership runs through intermediaries: each one
is a holder of record, keeps the register of its own customers and reports to the issuer or its transfer agent, off
the ledger, as with shares held in a broker's name. **Do not use Countersign** when the issuer or its transfer agent must read the register from the
ledger itself, or when holders keep their own wallets with nobody reporting for them: the permissioned profile above,
or the issuer's own key for those accounts, fits. We have not tested this arrangement with a transfer agent.

## What Remura's pilot would gain and give up

Remura's confidential USDC pilot is the only public mainnet deployment of these contracts we found. Read in
[its README](https://github.com/Remi-FZC-LLC/stellar-confidential-token/blob/a86d10a/README.md) at commit `a86d10a`; Remi has not
adopted Countersign and has no relationship with it.

| | Today | Under a Countersign key on auditor id 0 |
|---|---|---|
| Reading amounts at will | Remura holds the secret of auditor key 0 | Given up, for every account at once: all are under id 0 |
| Seizing a confidential balance | Not possible: the clawback verification key "was never registered, and now cannot be", so "confidential balances cannot be seized" | The same: nothing is lost |
| Freezing an account | Yes, a separate `freezer` key | Kept |
| One stolen or misused key | Reads every transfer made under it, past and future | One share opens nothing; two are needed |
| Transfers made before | Readable by the old key | Still readable by the old key |

The contracts have no upgrade entry point, so a rule on which accounts may pick a second auditor id cannot be
added there: it is every account by rotating id 0, or new accounts only, under a new id.

## Why now, in full

- **SDF and OpenZeppelin describe the custody.** SDF's meeting notes summarize Alex Voto's view (narration, not verbatim), SDF's senior product manager of privacy, at its developer meeting of Aug 6, 2026 ([notes](https://developers.stellar.org/meetings/2026/08/06)): the auditor key "should sit unused inside an MPC or TEE custody setup" and "only answer scoped requests when a regulator compels one"; "A single auditor address does not mean a single person; put real key management on it." The notes list "scoped audit requests, monitoring, and selective-disclosure tooling" as "wide-open design space"; Countersign answers the first only. OpenZeppelin's compliance guide, on the approval gate of its permissioned profile ([above](#where-openzeppelin-points-the-other-way), where one service reads everything), says "the designated auditor's decryption key and the admin roles belong in separate custody" ([compliance.md, line 363](https://github.com/OpenZeppelin/stellar-contracts/blob/89e8dc88342989156c62485611f6f27ed7c173b1/packages/confidential/docs/compliance.md#L363)); a separate holder still reads every transfer, and none of the 45 Markdown files under its `packages/confidential` (commit `89e8dc8`) describes splitting the key.
- **The first deployment plans per-transfer opening, and a dashboard that reads with the same key.** Remura's confidential USDC pilot, the only public mainnet deployment we found of these contracts ([README](https://github.com/Remi-FZC-LLC/stellar-confidential-token), commit `a86d10a`): "Whoever holds its secret (Remura) can decrypt transfer amounts and the sender's resulting balance, for all past and future transfers made under that key." Two confidential transfers so far, both on Dec 11, 2026 (measured with `getEvents`). Remi's SCF #44 submission ([submission](https://communityfund.stellar.org/submissions/recCJsvZpqeNpRztT)) lists among its tranche 2 completion criteria: "Selective disclosure decrypts a chosen transfer for an authorized auditor while all other transfers remain hidden"; the submission does not say how the auditor key is held. Its item 2.5 is a way for an auditor or regulator to reveal "one specific transfer, and only that one". Against us: the same submission, marked as awarded, promises "full regulatory visibility through auditor viewing keys", and its item 2.2 is a dashboard where a compliance officer uses "the auditor's viewing key" to "decrypt specific transactions". A completion criterion like the one above can be met by software over a single key. Countersign fits as the custody behind item 2.5; it is at odds with an officer who reads at will. And Remi runs remittances: it is an operator, not the issuer of a real-world asset we describe above. On Dec 13, 2026 the pilot's admin account moved to 2-of-3 signing ([transaction](https://stellar.expert/explorer/public/tx/f9bcdd2ba7847c7b2353ddcc289f50846c230ca75b5a06243b1057a1d03cf29b)). Countersign brings 2 of 3 to the auditor key and opens only the transfers a warrant names.
- **Earlier is cheaper.** Transfers made before adoption stay readable by the old key ([ADOPTION.md](ADOPTION.md)), so a quorum key adopted before the token's first transfer leaves none under an old key, and one adopted before volume arrives leaves few.
- **Context, not the market.** About US$5 billion of tokenized real-world assets is distributed on Stellar ([rwa.xyz](https://app.rwa.xyz/networks/stellar), read Dec 22, 2026), and about 427 million [USDC](https://horizon.stellar.org/assets?asset_code=USDC&asset_issuer=GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN) and 102 million [PYUSD](https://horizon.stellar.org/assets?asset_code=PYUSD&asset_issuer=GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5) circulate there (Horizon's balance, contract, pool and claimable totals, read Dec 22, 2026). None of that is Countersign's market: only a confidential version of an asset has an auditor key. Today's market is the issuers of OpenZeppelin's Confidential Tokens on Stellar, and the one we found on mainnet is Remura's pilot, with the two transfers above. `npm run market-reads` reads these amounts and the Dec 13 transaction again and compares them with [the recorded read](../contracts/warrant/evidence/market-mainnet-dec22.json).

- **The rules around it are settling.** The US GENIUS Act takes effect no later than Jan 18, 2027 (18 months after enactment,
  [12 USC 5901, note](https://www.law.cornell.edu/uscode/text/12/5901)), the date on which the final rules of the
  [OCC](https://www.federalregister.gov/d/2026-21706)
  and the [FDIC](https://www.federalregister.gov/d/2026-25361) for payment stablecoin issuers do too.

## The same key in other projects built this month

On Dec 28 and 29, 2026 we read ten other projects built on Stellar this month where one auditor key opens
everything sealed to it, in its scope. Seven use OpenZeppelin's confidential token. We found none that splits the key. Each link goes to the line we read, at the commit
we read; the words here are ours, but for one quote. Eight of the ten name this event in their repository, its description or their video; for confi-trade and private-payday we did not confirm a link to it. One more repository, read on Dec 28, was no longer online on Dec 29 and is not counted. We searched public READMEs, so there may be more.

**On OpenZeppelin's confidential token:**

| Project, and the line we read | What the key opens, at least | Who holds it, by their account | Do they mention the risk? |
|---|---|---|---|
| [stubseal](https://github.com/QuyTu9868/stubseal/blob/664b63fc482344f126a42cd9452583edd7d3fda9/README.md#L68) | All its accounts | The company's auditor | Not that we saw |
| [confidential-issuer-wizard](https://github.com/farhanqaz/confidential-issuer-wizard/blob/1a1e762c66fc8aba5cb50ec9f741bdd86785b888/README.md#L133) | Every holder of the issued token | The regulator or auditor the issuer names | In part: it says production would keep the key in secure hardware or on the auditor's machine |
| [ledgerline](https://github.com/growthmindsetgg/ledgerline/blob/69e6490d0bb8f02bd69e3879e2ca857b45366b36/docs/ARCHITECTURE.md#L46) | One company's token | The owner, whose browser makes it, and the auditor, who gets a copy | Yes: [a leaked key](https://github.com/growthmindsetgg/ledgerline/blob/69e6490d0bb8f02bd69e3879e2ca857b45366b36/docs/SECURITY.md#L61) is in its security notes |
| [Opal](https://github.com/eugenennamdi/Opal/blob/dbaf7ab0e529e4e2eff14b8931050f36832419d0/README.md#L68) | The demo's payroll | The auditor | Not that we saw |
| [Hushfold](https://github.com/Shanks-btc/Hushfold/blob/cf1f4549ec39f896136d22f07f9976a7009c98dd/README.md#L230) | Accounts that keep the default auditor | Its operator; a company can register a key of its own instead | In part: the company's own key is the way out |
| [confi-trade](https://github.com/0xVida/confi-trade/blob/e63af94fdb0963b490fc643255297a6d652bf552/README.md#L94) | Every transfer of its two test tokens, whose auditor contract holds [one fixed key](https://github.com/0xVida/confi-trade/blob/e63af94fdb0963b490fc643255297a6d652bf552/contracts/confi-auditor/src/lib.rs#L20) | The auditor; in the demo, its server | Not as a risk; it says threshold decryption, for example 2 of 3, could replace the single key |
| [private-payday](https://github.com/sarinr/private-payday/blob/1b047a3329c7cf93145616f047b0e5b402f52d3f/docs/PRIVACY.md#L19) | One company's vault; a worker can register a key of their own | The company's auditor | It asks for the key to be kept secret |

**The same pattern, on other technology:**

| Project, and the line we read | What the key opens, at least | Who holds it, by their account | Do they mention the risk? |
|---|---|---|---|
| [terna](https://github.com/JaDi03/terna/blob/76e2cc2539bc1fad9177fb29e3e1370d02f83fef/README.md#L217) | One pool, on Stellar Private Payments | An independent auditor; on testnet, its team | Yes: "choosing who holds that key matters" |
| [tranche](https://github.com/kaizen-builds/tranche/blob/5032db9b503deddcbd38795942b24691d0b6422d/docs/threat-model.md#L70) | One order book, with a circuit of its own | The auditor the book names | Yes, in its threat model |
| [stellar-zk-agent-payment-hackathon](https://github.com/ghost-cy829/stellar-zk-agent-payment-hackathon/blob/8be3ed15b3616427a4fea503628fa2454cee49c4/HOW_IT_WORKS.md#L105) | The payments of its contract, in sealed notes | Whoever runs the auditor key | Yes, on the same line |

**How to read this.** A single auditor key is how OpenZeppelin's library works by default, and all ten are testnet projects: it is not a mistake of theirs. It shows that the question of who holds the key comes up in practice. It does not show that any of them wants, or would pay for, another answer.

**What Countersign would add.** For the seven on OpenZeppelin's token, the auditor key could be made by three guardians: two would have to agree to open
named transfers, each request and vote would be on the ledger, and no single holder could read alone. That is also a cost: some of them offer
an auditor a live view of every payment, which a Countersign key does not give. The other three use other technology, so Countersign does not apply to them directly.

## What a practitioner told us

On Dec 22, 2026 we asked Leonardo Grilo, owner of [GCSI](https://www.gcsi.com.br) (Grilo Consultoria em Segurança da Informação, an information security and data protection consultancy in Brazil), who should hold the key and whether compliance could do without reading every transfer. On the key: a split custody, enforced like a smart contract, and not the holder's own wallet. On compliance: "It doesn't need to see everything all the time. It looks by sampling and checks that you are following good practice." (translated from Portuguese, cited with his permission). He has no part in building Countersign.

On Dec 26, 2026 he [commented in public on LinkedIn](https://www.linkedin.com/feed/update/urn:li:ugcPost:7541551269056970752?commentUrn=urn%3Ali%3Acomment%3A%28ugcPost%3A7541551269056970752%2C7542563013699014656%29), in Portuguese. Translated in full:

> Talking with Otávio about Warrant [this project's name then], we got to the central point: who guards this key. From a risk standpoint, it makes much more sense to work with shared custody than to concentrate this power in a single person. Compliance, in turn, does not need continuous monitoring of everything; it works by sampling. To take this into operation, what I would need to validate in practice is the real segregation of duties, the process for revoking and rotating the key, and how the audit records are protected against alteration. GCSI makes itself available for the development of the project, as guardian of one of the ends of the key, as a security arm in the process.

It is an offer in a comment: no agreement is signed, nobody is paid, and GCSI holds no share today. It speaks to the guardian's side. It is not a statement from an issuer or from an anti-money-laundering officer. What we can show him on each condition, and what is missing:

| He would validate | What exists | What is missing |
|---|---|---|
| Real segregation of duties | One guardian opens nothing; the authority that asks must be endorsed by two guardians, and two must approve each warrant. The authority's account can need two keys, a requester's and a court's, and a guardian's seat two officers of an organisation ([EVIDENCE.md](EVIDENCE.md), section 23) | The contract does not refuse an authority that is also a guardian, and it cannot tell whether two guardians are related: only the agreement can ([GUARDIAN-TERMS.md](GUARDIAN-TERMS.md)). In the reference instance the author chose the three, and two are friends |
| Revoking and rotating the key | Two guardians replace the third and the key stays the same; it ran on the reference instance on Dec 23, 2026 ([EVIDENCE.md](EVIDENCE.md), section 21) | A replaced guardian's old share cannot be revoked: with another old share it still opens everything. A new key needs a new instance and the registry's admin ([KEY_LIFECYCLE.md](KEY_LIFECYCLE.md)); the reference instance's registry has had none since Dec 28, 2026, so its key can no longer be replaced |
| Audit records protected against alteration | Requests, votes and deliveries are transactions on the ledger, and the contract has no admin and no upgrade; `npm run verify` rechecks them, and with `--history` it finds the recorded transactions in two of the network's history archives | The public RPC forgets events after about 7 days and the history archives hold no events, so someone must run `npm run archive` daily; the testnet itself can be reset |

## What a year costs

The fees on the ledger are small; the guardians are the cost. From the ranges we propose in
[GUARDIAN-TERMS.md](GUARDIAN-TERMS.md), which nobody has signed and which are not measured market prices:

| Per year | Low | High |
|---|---|---|
| Readiness of three seats (US$500 to 2,000 a month each) | US$18,000 | US$72,000 |
| Ten court orders, each reviewed by three guardians (US$200 to 1,000 per review) | US$6,000 | US$30,000 |
| Total for a year with ten orders | US$24,000 | US$102,000 |

The review is priced per order, not per warrant, because real orders name an account and a period: 200 transfers are
25 warrants (`npm run authority -- request` splits it), and at the same fee per warrant that one order would cost US$15,000 to 75,000 in reviews.

The network adds little: on mainnet, an estimated 2 to 4 XLM per warrant, about 110 XLM once to upload the wasm and about 28 XLM a month to keep
it alive, shared by every instance ([COSTS.md](COSTS.md)). Rent moves with the network's state: on Dec 22, 2026 one transaction of the
reference instance's key ceremony paid about 707 XLM on the testnet, where the others paid about 3, so budget a ceiling. For two transfers a month, as in today's pilot, this does not pay.

## Who hires the guardians, and who answers for them

Nobody has contracted a guardian yet, so this is a proposal and an assumption, not a practice.

- **Three contracts, one per seat.** The issuer hires and pays each guardian separately, as it does a custodian or an
  auditor. Each answers for its own seat: for the share, for answering in time, for confidentiality
  ([proposed terms](GUARDIAN-TERMS.md), with a liability cap and insurance still to be negotiated).
- **Why not one provider for all three.** It would be simpler to buy, and it would bring back the single holder: two seats under one
  company's control open everything. One provider could coordinate the contracts and the response times; it must not control two seats.
- **Who answers when something goes wrong.** Towards its holders and its supervisor, we assume the issuer still does, and claims from the
  guardian under the contract; a lawyer should confirm it. The ledger helps with some failures only: on an
  ordinary warrant it records a guardian that handed over more than the warrant names, or that did not publish in time. It does not show a leak outside the contract.
- **The project is open-source software:** it is not a party to these contracts, and it insures nothing.

## The alternative: one independent holder

A trustee or a law firm could hold the whole key. It is simpler and should cost less than three seats (an assumption: we asked for no quote), and it already
takes the key away from the issuer. What remains is one point of failure: one person deceived, one stolen computer or one order served on that firm can reach
every transfer, with no trace on the ledger. If that holder is lost, nothing can be opened. With three, one guardian opens nothing, two can still act when the third is
gone, and each request and vote is public. An issuer that trusts one holder with all of that does not need Countersign.

## The alternative: the issuer proves one amount

An issuer that holds the auditor key can already answer an order with a single amount. OpenZeppelin specifies a proof
for it, [D-auditor](https://github.com/OpenZeppelin/stellar-contracts/blob/a3725b841f2209cb686e7597258b71e852c928f1/packages/confidential/docs/selective-disclosure/circuits/d-auditor.md) (a specification today), and the holder can prove its own transfer with D-sender or
D-recipient. That limits what the court receives. It does not limit what the issuer can read: the key still opens every
transfer, and no reading leaves a trace. Countersign takes that power away. If the court only needs one proven amount and the
holders trust the issuer with the rest, D-auditor is the simpler answer.

## The alternative: one key in MPC or TEE custody

SDF's notes suggest exactly that: "an MPC or TEE custody setup (think Utila or Fireblocks, not a Freighter wallet)".
It protects the key from theft and is a product on sale. We did not price it. What differs:

| | One auditor key in MPC or TEE custody | Countersign |
|---|---|---|
| Who decides an opening | Whoever controls the custody policy, usually the issuer | Two of three guardians outside the issuer's team |
| What one decision opens | Set by the custody policy; the key itself reads every transfer | The transfers the warrant names, enforced by the guardians' partials |
| What the public can check | Nothing on the ledger | Each request, vote and delivery, on the token's ledger |
| Ready for this key | Fireblocks and Utila document signing, not decryption on Grumpkin ([PRIOR_ART.md](PRIOR_ART.md)) | Runs on testnet; no external audit |

An issuer that only fears theft should buy custody. Countersign is for one that must show its holders and its
supervisor that it cannot read them at will.
