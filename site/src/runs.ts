/**
 * The instances the page lists. The reference instance comes from
 * reference/testnet.json (no contract until its three guardians, three
 * different people, run it). Every other instance is a recorded
 * demonstration from docs/EVIDENCE.md: its three guardians were three
 * accounts on one computer, so it shows the protocol, not separate
 * operators. The page says so on every one of them.
 */

import type { PublishedDocument, SealedDocument } from "../../packages/chain/src/instance.js";

export const REPO_URL = "https://github.com/otavioturatti/countersign";
const doc = (path: string, anchor = ""): string => `${REPO_URL}/blob/main/${path}${anchor ? `#${anchor}` : ""}`;

/** A transaction a run recorded that is not an event of the Countersign contract (its deployment, the registry's grant or binding). */
export interface RecordedTx {
  hash: string;
  what: string;
}

export interface Run {
  contract: string;
  /** Short name, for the docket. */
  name: string;
  title: string;
  /** What the run shows, as recorded in docs/EVIDENCE.md. */
  summary: string;
  date: string;
  /** How the guardians ran. */
  guardians: string;
  evidence: { label: string; href: string }[];
  /** Labels known off chain (the contract stores only hashes): authority labels by address, transfer labels by "txhash#index". */
  labels?: Record<string, string>;
  transferLabels?: Record<string, string>;
  /** The run's confidential token (from its evidence): the transfers are read from it, and a scope R_e counts as checked only against it. */
  token?: string;
  /** Older runs: legal basis texts by their plain SHA-256, when the run recorded them. */
  documents?: Record<string, string>;
  /** Court orders sealed to the guardians, by their commitment: what the run's instance file holds before the notice date. */
  sealedDocuments?: Record<string, SealedDocument>;
  /** Court order texts the authority published at the notice date, with their salts, by their commitment. */
  publishedDocuments?: Record<string, PublishedDocument>;
  recordedTxs: RecordedTx[];
  /** Calls the run sent on purpose and the contract refused: failed transactions, which leave no event. */
  refused?: { hash: string; what: string; error: string }[];
}

const ONE_COMPUTER = "Three guardian accounts on one computer";

export const RUNS: Run[] = [
  {
    contract: "CAN5N2NQ2PRRLRYGJHPOQ3RXD4P2FMJVHSRKZFS52NRCCHTXV7RURGKF",
    token: "CAOPNE72G5FWYVXKYCDZSMLBNDOYOWNA5TOWIJQ2DBIB27LWUOSUH7M4",
    name: "Full demo, Dec 20",
    title: "The recorded npm run demo -- --full, on the build warrant-dec20",
    summary:
      "One warrant for one real confidential transfer, with the text of each court order sealed to the guardians until its notice date. Guardians 1 and 2 approve and deliver; guardian 2 slips in a partial of another transfer on purpose. The notice date moves under a new order two guardians approve, nobody publishes in time and anyone records LATE while the scope is still sealed; at publication the contract records guardian 2's WrongPoint violation and suspends it, then checks one published proof on request.",
    date: "2026-12-20",
    guardians: `${ONE_COMPUTER}, three separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 17", href: doc("docs/EVIDENCE.md", "17-dec-20-the-build-warrant-dec20") },
      { label: "fixtures/demo", href: doc("fixtures/demo/README.md") },
    ],
    labels: { GAY6IQVAWMD4YKFOL36YGMP75OIRBAXD2X676TG5GYFTMWT4L664CPS2: "Example Court (testnet fiction)" },
    transferLabels: {
      "07470316cf2d37303432795068f1bd716d9cf1d6b60247e6e4670dc02ed36beb#0": "transfer 1 (Alice to Bob, 25 XLM)",
      "4bc7474d35a3e4e6ecaab13afa776699c6106d46b3e411bf09460677dd563f3c#0": "transfer 2 (Alice to Bob, 17.5 XLM)",
      "38b647d70acbd7f5913af862d7e98d2468198b8860b4e79fef65d91a0b0dad92#0": "transfer 3 (Carol, institutional, to Bob, 9.9 XLM)",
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
      { hash: "d4382bba81bd31c9c5babd8e922db08879798268fb6188fc89a2b4616fbf54c7", what: "The issuer grants the contract the registry's manager role, its only signature" },
    ],
  },
  {
    contract: "CBIVJ4Q4LIM7O74YQCPVZYXDY6JXA6IUPCHCT6U7KBUH3EP4LWN7TMBW",
    token: "CBUXL5PPMPQFK43P3EDYLGNNFZZ62BCARPITCNEVTBT62WHZLUEBOI3M",
    name: "Full demo, Dec 16",
    title: "The npm run demo -- --full recorded on Dec 16, on the build warrant-phase4",
    summary:
      "One warrant for one real confidential transfer. Guardians 1 and 2 approve and deliver; guardian 2 slips in a partial of another transfer on purpose. The notice date moves under a new order two guardians approve, nobody publishes in time and anyone records LATE; at publication the contract records guardian 2's WrongPoint violation and suspends it, then checks one published proof on request.",
    date: "2026-12-16",
    guardians: `${ONE_COMPUTER}, three separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 5", href: doc("docs/EVIDENCE.md", "5-dec-16-the-recorded-npm-run-demo------full-on-warrant-phase4") },
      { label: "contracts/warrant/evidence/testnet-demo-live-dec16.json", href: doc("contracts/warrant/evidence/testnet-demo-live-dec16.json") },
    ],
    labels: { GCLQL24F55WG2AUXJEAYY76EQ5DLZTK2OUTHK367DTJL43C66AUOPVBZ: "Example Court (testnet fiction)" },
    transferLabels: {
      "4d5e71ebb2819512c9d5db99eb5d90dff255334e7c356e0862b964fd5fc1b053#0": "transfer 1 (Alice to Bob, 25 XLM)",
      "ba4a02b1a94bfdbd40393e2adf0ee568f7f81774760a8d20b152c4e40a190174#0": "transfer 2 (Alice to Bob, 17.5 XLM)",
      "bb90b5742e6f978eb7eda44523e665fb37b0021eb27f26116a265721db599a7c#0": "transfer 3 (Carol, institutional, to Bob, 9.9 XLM)",
    },
    documents: {
      "23737ec6b67edbcd2235dc4f7ee955d4745a56dec87e5504e52545ff1d67d25f": "Example Court (testnet fiction), order 0001/2026: disclose the amount of transfer 1 between Alice and Bob. Demo only, not a real order.",
    },
    recordedTxs: [
      { hash: "fe30b87cd29fdf90ff6d058118e04010778ae32cf741010515c6834b4a2b8b54", what: "The issuer deploys the Countersign contract (no admin; three guardians, two needed)" },
      { hash: "62ecb027a7175e8a57cbec55cea8656d6750151cc6c5e198bd90673c5e0d054c", what: "The issuer grants the contract the registry's manager role, its only signature" },
    ],
  },
  {
    contract: "CAX2FGFYRCEFF7M3OW6QZA3UMWXVTHPDMHXKURM6SQXKXMZ2EOFXIBMT",
    name: "Proof of possession",
    title: "npm run demo:pop on the registry of the #983 fix",
    summary:
      "The registry binds auditor id 0 to this contract. In the threshold proof of possession guardian 2 sends a wrong partial on purpose and is blamed; guardians 1 and 3 finish and the registry accepts the key. The registry's manager then fails to rotate the key on its own. One warrant follows, with a synthetic scope.",
    date: "2026-12-16",
    guardians: `${ONE_COMPUTER}, driven by one script`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 4", href: doc("docs/EVIDENCE.md", "4-dec-16-warrant-phase4-with-the-983-registry-npm-run-demopop") },
      { label: "contracts/warrant/evidence/testnet-pop.json", href: doc("contracts/warrant/evidence/testnet-pop.json") },
    ],
    recordedTxs: [
      { hash: "cdf4b2971027c5da0961de7c5ebd2c6da96f103df40b5502bc1559a9cb35f022", what: "The issuer deploys the Countersign contract in Bound mode" },
      { hash: "d1b3f9c726c888ef5fb112278a5b73060db815dc16d52a391894eb474eca5d0c", what: "The registry's manager binds auditor id 0 to the contract (bind_auditor)" },
      { hash: "f13099c0a51324b7d28ae2eca0493d876cc12ca1232e2ebf9147be6de4d57b73", what: "The registry's manager tries rotate_key on id 0 with a key of its own: fails on chain" },
    ],
  },
  {
    contract: "CDHOTIGSIWEIR6DKYYEJYCCKBAKCMZK4Y3XTAYQUOXPEDUNKPDWPOPVF",
    token: "CCTVBSRX6M7BVNA3WSKWOZPXT2X5LKLOJNMJZ7QDK7YILGHOSZ35Z52F",
    name: "Guardian guides",
    title: "The guardian guides in Portuguese on the build with the binding factors of RFC 9591",
    summary:
      "The build warrant-rfc9591, whose threshold proof of possession uses the binding factors of RFC 9591. Three guardian processes, each with its own state folder, run the commands of both guardian guides in Portuguese: the key ceremony and the proof of possession on the registry of the #983 fix, a real confidential transfer under the key, warrant 1 approved and delivered by guardians 1 and 2, warrant 2 rejected by guardians 2 and 3, and the trail of warrant 1 published at its notice date.",
    date: "2026-12-16",
    guardians: `${ONE_COMPUTER}, three separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 8", href: doc("docs/EVIDENCE.md", "8-dec-16-the-build-with-the-binding-factors-of-rfc-9591") },
      { label: "contracts/warrant/evidence/testnet-guide-cycle-rfc9591.json", href: doc("contracts/warrant/evidence/testnet-guide-cycle-rfc9591.json") },
    ],
    labels: { GAYE5AJ7Q5CR2KC2PEW6HV2EONKU4ZYPTX77KGI5FJ7O4GZOABU4I6RL: "Example Court, testnet fiction" },
    transferLabels: { "d925ba72d0724792fa881b53014d199e7dc9baa34f5ebe66c5d5237a7911d147#0": "the guide cycle transfer (5.5 XLM)" },
    documents: {
      "44b8df805e7dbd5e52fca2e2fe7546ed559306d0d16420ba24ebde9966e85c9f": "Example Court, testnet fiction: order 2026-12-16/guide-1",
      "5e88d0a23cf3fff48e0e7a448ef9cb5ef145694b21a52e334b10ae60bb48b474": "Example Court, testnet fiction: order 2026-12-16/guide-2",
    },
    recordedTxs: [
      { hash: "2152a8c561cdf14a056c9ffad0c0f1d99c69dadaa0777483d0ea06a7a9ab6bb1", what: "npm run operator -- deploy --mode bound deploys the contract" },
      { hash: "177792f9bc931914567eb00b317cbb861bd4406bbe7e2989d6ab539b30fcce50", what: "The registry binds auditor id 0 to the contract (bind_auditor)" },
    ],
  },
  {
    contract: "CBTVBT2POW5IV336XCRMRYRUPDJI5MJKUZ6FO45AKUJ4YEJCOI65GOC2",
    token: "CAJLRWHX4RVEHITRZZ6KEUF7DEPQ2J4MDKH3DMOD4K5JTLWE5CNSBUAF",
    name: "Sealed orders",
    title: "The guardian guides with each court order sealed to the guardians until its notice date",
    summary:
      "The build warrant-rfc9591, with the text of each court order sealed to each guardian: on chain and in the instance file only a salted commitment and the sealed copies. The authority reads each text from a file. Three guardian processes run the commands of both guardian guides in Portuguese; a leaked copy of the text is refused, and an entry that does not open its commitment is set aside. Warrant 1 is approved, delivered and extended under a new sealed order; at the notice date its trail is published, and the authority publishes its texts with their salts, checked against the commitments. Warrant 2 is refused: its text stays sealed after its notice date. Warrant 3 is opened with a notice date 30 days away: its text stays sealed.",
    date: "2026-12-17",
    guardians: `${ONE_COMPUTER}, three separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 11", href: doc("docs/EVIDENCE.md", "11-dec-17-the-court-order-texts-sealed-to-each-guardian") },
      { label: "contracts/warrant/evidence/testnet-guide-cycle-tipoff.json", href: doc("contracts/warrant/evidence/testnet-guide-cycle-tipoff.json") },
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
      { hash: "8559db2a67ba5167866c415f9f9914d037608580a97678e1babe73ef63f19f6b", what: "The registry binds auditor id 0 to the contract (bind_auditor)" },
    ],
  },
  {
    contract: "CAZGCHWEPMA6OCZCUJSAEUNOMCYKCBVIUIBOWWRSFFVPTY3YWYDCKCEI",
    token: "CCWVFUQLU3BX3ENLGOYTDLH5MU6D3TWVD45BSVHKARBHQ4ZF5FIHDEJ2",
    name: "Guardians replaced, Dec 20",
    title: "Guardians replaced, same key, on the build warrant-dec20",
    summary:
      "Three guardian processes make the key with the commands of the guides and prove possession of it to the registry of the #983 fix; a confidential transfer of 6.6 XLM goes under the key. Guardian 1 proposes replacing guardian 3 by guardian 4, guardian 2 approves in Portuguese, its vote naming the new guardians' cards, guardians 1 and 2 deal their shares, and guardians 1, 2 and 4 confirm, each proving it holds its new share: generation 2 starts with the same key and the registry unchanged. A warrant on the transfer from before is approved and delivered by guardians 1 and 4 (indices 1 and 3 of generation 2), and the authority opens it; the run ends there and nobody publishes the trail, so the warrant shows LATE.",
    date: "2026-12-20",
    guardians: `${ONE_COMPUTER}, four separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 17", href: doc("docs/EVIDENCE.md", "17-dec-20-the-build-warrant-dec20") },
      { label: "contracts/warrant/evidence/testnet-reshare-dec20.json", href: doc("contracts/warrant/evidence/testnet-reshare-dec20.json") },
    ],
    transferLabels: { "b0009a39565f43f91d25d08564f202bddcd61396a89838f9bad818eb0dda7d3d#0": "the transfer made before the replacement (6.6 XLM)" },
    recordedTxs: [
      { hash: "910998dee11237a91bbcf89d0e89273312a77803d399de340806c75268af1699", what: "The operator deploys the contract in Bound mode" },
      { hash: "c6977445b9e63a2eb873093764a8e4afd320712a94f543ed1ed16f85c946306e", what: "The registry binds auditor id 0 to the contract (bind_auditor)" },
    ],
  },
  {
    contract: "CBDJIMI5VROWOYCUO4O3LXUXC53TD5ADGGWRULPT7D3FCAHZWI2UZVP7",
    token: "CCGKGCFCJ5AXPOLOYILH37VIXPOLW33J42RKEGXPYTFFRBKIOFZT3NQI",
    name: "Guardians replaced, Dec 18",
    title: "Guardians replaced, same key, on the build pinned as warrant-reshare",
    summary:
      "Three guardian processes make the key with the commands of the guides and prove possession of it to the registry of the #983 fix; a confidential transfer of 6.6 XLM goes under the key. Guardian 1 proposes replacing guardian 3 by guardian 4, guardian 2 approves in Portuguese, guardians 1 and 2 deal their shares, and guardians 1, 2 and 4 confirm, each proving it holds its new share: generation 2 starts with the same key and the registry unchanged. A warrant on the transfer from before is approved and delivered by guardians 1 and 4 (indices 1 and 3 of generation 2), and the authority opens it; the run ends there and nobody publishes the trail, so the warrant shows LATE.",
    date: "2026-12-18",
    guardians: `${ONE_COMPUTER}, four separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 14", href: doc("docs/EVIDENCE.md", "14-dec-18-guardians-replaced-same-key") },
      { label: "contracts/warrant/evidence/testnet-reshare.json", href: doc("contracts/warrant/evidence/testnet-reshare.json") },
    ],
    transferLabels: { "a6a8eaca9983a4babec72ff12bdef0193cfabac81a0e2e8d6c83ad4d46b647d5#0": "the transfer made before the replacement (6.6 XLM)" },
    recordedTxs: [
      { hash: "596727f3e47412334b51d139ab5c089e9f778d9d01c763a3ccc35f19fc82251a", what: "The operator deploys the contract in Bound mode" },
      { hash: "d6e2a51820d0f522520f0d6f172712c38891714fd4b640cf93f34316404c01d9", what: "The registry binds auditor id 0 to the contract (bind_auditor)" },
    ],
  },
  {
    contract: "CBFDC27WDCVCTC62QDWIEKT4CNKBZ7YF6VGW2LWWLS3GPYPQVWJXVACW",
    name: "Guardian processes",
    title: "The proof of possession inside the guardian command",
    summary:
      "Three guardian processes, each with its own state folder, run the key ceremony and the threshold proof of possession with the commands of the guardian guides; the key is in the registry 101 s after the start. No warrant.",
    date: "2026-12-16",
    guardians: `${ONE_COMPUTER}, three separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 6", href: doc("docs/EVIDENCE.md", "6-dec-16-the-proof-of-possession-inside-the-guardian-command") },
      { label: "contracts/warrant/evidence/testnet-pop-guardians.json", href: doc("contracts/warrant/evidence/testnet-pop-guardians.json") },
    ],
    recordedTxs: [
      { hash: "73dab67e74aace2ca9c9aaf15354cc681b79fc56b5ce0a740d31ab235ccc37cf", what: "npm run operator -- deploy --mode bound deploys the contract" },
      { hash: "42d1e8e1e26b17500aa1c34459e9706f81cd7f7b948ac94c86b0abcc1f03129e", what: "The registry binds auditor id 0 to the contract (bind_auditor)" },
    ],
  },
  {
    contract: "CAUKTL2VEDPLQUAEFMOFKVTV54PRS2MGT2ZGYSODKMS53EVHFE5NUZ3I",
    name: "Silent guardian",
    title: "A guardian goes silent during the proof of possession",
    summary:
      "Guardian 2's process commits and is killed. An hour later pop_restart blames it (pop_silent) and guardians 1 and 3 finish. A short-lived instance: its records were set to live about a day on the ledger, so later reads of its state come from this archive. No warrant.",
    date: "2026-12-16",
    guardians: `${ONE_COMPUTER}, the proof of possession as separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 7", href: doc("docs/EVIDENCE.md", "7-dec-16-a-guardian-goes-silent-during-the-proof-of-possession") },
      { label: "contracts/warrant/evidence/testnet-pop-silent.json", href: doc("contracts/warrant/evidence/testnet-pop-silent.json") },
    ],
    recordedTxs: [{ hash: "974f8a729b436da37c6c04a756c18ff67917e5fb878bb4df66f1a98690602b71", what: "The operator deploys the short-lived contract in Bound mode" }],
  },
  {
    contract: "CCZYXO4H2QNSSOHCOZ3PMCNP7HUJ7QAJMSE5PNGSZSFZGNJVCAINVVJC",
    name: "Phase 2 build",
    title: "The warrant-phase2 build: the paths the first runs had not reached",
    summary:
      "A complaint in the key ceremony, a key written later with finalize_key, a notice date moved by two guardians, an OutOfScope violation at publication, a BadProof violation found by challenge_item, a warrant rejected by two guardians and a LATE flag. The scoped transfers were synthetic.",
    date: "2026-12-16",
    guardians: `${ONE_COMPUTER}, the real guardian, authority and operator commands`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 3", href: doc("docs/EVIDENCE.md", "3-dec-16-the-warrant-phase2-build") },
      { label: "contracts/warrant/evidence/testnet-phase2.json", href: doc("contracts/warrant/evidence/testnet-phase2.json") },
    ],
    recordedTxs: [
      { hash: "08f3027483f099e4038f9dda607bb3ee05ce177069d541a95d6e121e7fb01df7", what: "The operator deploys the contract" },
      { hash: "8464ee82a9139a54c34e0b97cf9bbb72191ee15f8eab198a3a32eb8c1488fb22", what: "The registry admin grants the contract the manager role, after the key ceremony" },
    ],
  },
  {
    contract: "CA5DGMUEXROFKU52SPAPXDVHXDPEBXM6EJW27MWNCZGIHNLB6P5WNFFN",
    name: "Guardian command",
    title: "The guardian command, three processes",
    summary:
      "Each guardian is a separate process with its own state folder. Warrant 1 is approved, delivered and published at its notice date; warrant 2 is published only after anyone flagged it LATE; warrant 3 is rejected by two guardians; warrant 4 expires with one approval; for warrant 5 two guardians approve in the command's interactive mode, in Portuguese, and the trail is published.",
    date: "2026-12-15",
    guardians: `${ONE_COMPUTER}, three separate guardian processes`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 2", href: doc("docs/EVIDENCE.md", "2-dec-15-the-guardian-command-three-processes") },
      { label: "gate/deployments/testnet-guardian-e2e.json", href: doc("gate/deployments/testnet-guardian-e2e.json") },
    ],
    recordedTxs: [{ hash: "361d050fdbef53f78af0095913c58dfdbca9c636dcf4979a98a94c7c61faa24d", what: "npm run operator -- deploy, from three guardian cards" }],
  },
  {
    contract: "CAN3VAOH5HXDZZVJRDNJLRWC3G6THOFPAULBQTFYJYUKEGF75KP36TLF",
    name: "Gate cycle",
    title: "The gate run on the OpenZeppelin contracts",
    summary:
      "The first full cycle: a key ceremony with every proof of knowledge checked on chain, a warrant opened, delivered and published, a second warrant flagged LATE, and guardian 2's WrongPoint violation recorded at publication.",
    date: "2026-12-15",
    guardians: `${ONE_COMPUTER}, driven by one script`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 1", href: doc("docs/EVIDENCE.md", "1-dec-15-the-gate-runs-on-the-openzeppelin-contracts") },
      { label: "gate/deployments/testnet-cycle.json", href: doc("gate/deployments/testnet-cycle.json") },
    ],
    recordedTxs: [],
  },
  {
    contract: "CCYSFRUHWMO5GJ7ADFNJI6FDG4NRHI7WXF7P5SSZVYZYE7B3YU3P5E2Z",
    token: "CABV7N2ATSCQUTLPJOBIKZN2ROD6YX6W7LDOT2QEPCWOIXBWCXWMTPWR",
    name: "Checked delivery",
    title: "Parts the contract verified when they were posted, on the build warrant-dec27",
    summary:
      "Two checked warrants. In the first, two guardians post eight parts each and the contract verifies every one as it arrives; one guardian is stopped halfway and goes on, and eight wrong calls sent meanwhile are refused on chain. The authority opens both amounts. In the second the authority publishes a false blinded point on purpose: the guardians' review shows it, both reject the warrant, and after the notice date the contract records the fault.",
    date: "2026-12-27",
    guardians: `${ONE_COMPUTER}, their commands started by one script`,
    evidence: [
      { label: "docs/EVIDENCE.md, section 27", href: doc("docs/EVIDENCE.md", "27-dec-27-parts-checked-by-the-contract-when-they-are-posted") },
      { label: "testnet-checked-dec27.json", href: doc("contracts/warrant/evidence/testnet-checked-dec27.json") },
    ],
    labels: { GBSQTXO7PJU5NMRWGPYAFV7DAWSFRCNEPRU7VPVROBYZWDSWSTVDY74V: "Example Court (testnet fiction)" },
    transferLabels: {
      "d436a7fbe4445be79347bb4ce35d56ab4e291c6fad3d99c31d1074ab3c8e2fac#0": "transfer 1 (Alice to Bob, 12.5 XLM)",
      "220957b9852e4a7f103f6fc9f3d9f007bc5a24bbb6cb6a03a5436a076b960d2f#0": "transfer 2 (Alice to Bob, 7.25 XLM)",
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
          "3": "815e3dbc0191151d691499d4c5d053e9118457f7b8cddb19b0967bcd0292bc3abc4d03052b9ab2e2e0d31b2c2dc61485b88be5b1aa877953a090c344c8dec24737572f2cb6be0c0070bd310a6e3a66ea78ae7a890a3a561de1057441c42ea35c8012ff7e15c0ba1ba55eccdb28d0a1252eb2cac17b4c67192fda5d38f915807277d10e3d8fa4d046d80bf7e1992cdf7e1fe9c52e882e607592e3ee02c169156d9a1887acd1f080b832a0e8a4e595090bbe90a23a57aeaaf3723cefeaaf9f423ee307f53fdfe9f19820aed262b7b52f24364332580aeaba77c0d9b642a7ed5f6893709982f7d2fc56b3de3f65e3938983375ee97ae90b7242ba2b46b9f8bf9f9cbc45ea3c6a216ef1daccf1252d33053434329c117ffde8ff0ec9b6386258bbe695dc522f96897d6c28042397ff9cb1fa05058f943f53edf68e3d085d2e5294a0a87ca21f509c15028b06e0eed4b4c41fe1fc702f7ab5d9213f1193d90f3bba7a6c50e8f42b8b7edeadbfd1fed2ab92654f4e5c656edd3673ced16eadb1cf91017ff2d7022f138c8a75b11b7541f50fbc1726efb7e2757ebb7c53b05995ee4e0bf32d8b80484b12e1bcc719c1cc13ecbb14eda0dfc09b2d71d01cb98b7ec6f8c1e36c8642a976bae7133ad2f7f18f0eb8201b9e18946954f771fc23f88f7f7faa94ed932357383d086abc62ffbd56d75a186fb8d8c5c001b61b5c40da919a3f128d5afd4471e159dbf731acd3c301a4350fbe287fd8acf386a6a23183f1192f9db2a46c743169ee6d8fdbfb3bbdd081bcf9e3763a34649523a4b1f099fabd70ce7e150bf3daa2e6dc8920f7dc8f456eaa976de99559bd3a98b2e9e589bbbb783361a738356fb4a524e0dc8cbdfae40fb6b97b5fc25ad10cb70205d8df9baa116e926e1420da368005497f0fc3c5f1e214edf79a905427035030863132da440471ecdc05725c1fc4d1b2fa3350466d0d8c4c8c74df195919d5251233ddcffcd67bd5062a8ffbd1da2d2884ebdbccabbf41577dfa351a2111a339d238876fafba0d8d3dbe78347aa96fad6cbd841e57ec2424d4f9d658494a4f9d91948f51910cbebb46ef561045f1e747d3600413bfd9d456633d16a3067c641eafbe3d56bdb366259e029799e536f36d0532f68c7884ef8b61dc29430ec8ac649ba37cecd5788cc095cecf95a11a0c96686aa98a5bc944a18489e02dad4c194e152d2a166c0587c6bb3a4bd4bd097890ada3703ed70d75e4fe785a9bc6a62e39c5220897497da9a3f08cfaec68b258619bd2afa6feb14ac18c877a5c28e09af532b0cb85c1e5bc6f9a11f866bcdc8f016d4e72fdbbd561d7f681c1858af95e38ebaa511d590ff097471db48cf2741abc0a0d0182112566cd6986aef32436abd1502bea6919dfd47b3bcdbc66bb0ef41c97d12dc08942d0b04b91de1be0d6f5b55df443f51bbc6661d101e4010157934711f7fd29f023cc72fce761c7e0f833d143da5d4cbe13470014f5f3ba8bff77f52f0d7c75330eecf2f58bc0ccbf438bc7340c42b3882acc7e231f570f988462b5cbe8526998b862eecfa8a9b535fc185dcd46603e59a00a4a7368a15f04f909da023a5258d6a7c57e0ae174d6b3468ceb82d21341b6908a6bfed82ceb22860020442bb39dfc4ac647c4c410887e385d5ff182c60710bec67bb5711120af635f682d4138e5fe288b63e54a7f804ad48c9955505658ef6cd3998dc26ab4f04294cc752c2d6d073dd77bb3e624a1a85fd1153dcc328fb485eefe0923788385bb57d8b2a81d8747b14da543cc51e392208bb5bb77465f7c1fe8f7564a4840439c125777b2445882e29772700f532cf89c25a993d71d77c154a3f2f58cc1c7b02ed8c41b3106cea67e64461c7775b85f202ca12f6f67d27baf78feed0b7c01b612c82f609d8e5e3d2bb14ef7f5c6bd8fce37b820260ce42bbd0a8ba81bbdcb3ffa792c01ebbb57dfd5c54703badb6b37b68af12e336fccf6ce1800a0faaf630607b9990754b30b681f8f4c15a9c00a9c72c88aa6c8e206166a0f239fcd3db7d5fb9250178b63a3381fe7aff18c8b751920b5d0fdb4a0eb35223107b4c403519c0a8e52a041cf5477f3c925287631601b5ae37afecd7ff0655870d328027985a108707833d48488c5f24aa441c805c02af06758398928f40c0f3b502caa6666e7f5fe8c645b3fb0667a766c19588aa20dbeda58092e69e07b70bf1c534a31159afd150eec4f34c56c303c31feaa50890e1907520e57a2b8482128df5daecd9c3db9627876cefcb6ba7417ade2d4d71f0a6b3d1c0caa6cf405b536e70ee52a72ccd36633451635c1669ee0d18d4948e14756c405dfd81439c46a0e8250727a0898f9eb9231fcc268013c4b2458f4851b22a0476a5a3019465d86354422a74893af049a0bdeb044b25aeee77619d34339fc185f4b3f4a2601a40a64054c4b8d9f529477e724348ec9f0a037c2708f8dcb23c323b0943771c1527a389b6ff2a55b219919289418102c14a48a6bc4e87dfa68a8fc485404d819c17cd6ac435a76662f3603d4c3e79b25d2e9d80d5a96d7763df3550b85393ae80641659e1e6ae86a1d995ec000d8a16ba7d872d9f012d7708e3a7ff485e382c24ad3e7260122984184d7bca57b8565cda8c036b2286d6ccfdd8eb66f895233706a9d80992b20b59aa6308e30f27152b79eb97532b1d6d1deb3a5f41a00b293bbabcdbd19e1872a2147a4c12cb22f4a53fb30a7059d8770d368d48fca73217bda3bea0b220dbf50537aa3c4f8e677e9fc545b8691965ea9de128a3977b9a343a337a4d45332afbe7853647a2beddb763581a9067b3482c74dc7feb9f31c94294b721b7efab326b5f24a6863024ca1b0cc3d15ae07e21a21e36d42c23711cfa0ef4518eba5d88caddb8b01eb5dbbdb769942e23ef96f354ba35f7390a080d40d2257688ec8d95225f608fe154f32c651c794637b5d3cf51961db58ab519762311f3d8443c5bad05a8d314d58106bdeff4b98247091d4270f852e21439fa9593926cd1b30533296b4e81af4ed004e030dccc72690deceff730555674d613072ba9364b525db497b9a4892c0770d0b7c51e400f136e94ff8321aa6be21a1419efbbbbf0fc887aca538027aaea4ad3d0f460d768a535e4b6c76f505374d7ade56e4f173c4b7ec09379af391ee553d77c5b754b20406f4a1e89e5edaa6db63a85aae0cb72092f0c803f2f1f0145ea804e37b24ed0c9ea9839911c95cd44afa0a0cd26f30de12e174ee2ea7e72e74153e90c622c08d406b77c7f6b2066b7b9026d0ccdb8bdf8df3b2e15dc3cb5e609fbb748d44edda04fad51de86cfc0dd94dd0494a04194766049bcd9ee0450c1fa64acbefae7ae5f337ed2ff6955a7a08a877b363d6a9001c41b72b29202070d9533c8004a366b3edff6c40524da8022bd021067a0680a7bd1b49d52a122edf9167c997fd3fb9d114799392ffde5ae9b75cc953902e2d73aac55d69b662e50fa5e7a15422a6a6b9e62c9f629d42dd30d4104d68aaea486d95547b13c078a917283b898846a36be53cdc89bbc4579f4f9f937bb89568f49a0f87bd4ebc5d11dcb50de32978a204a4e3948d3918164220f37a5baf77111ceddd96692f32b56fc6f6364068153302290441a87ed99feb0ab8578b8e34b35d6569706701055675a6df13c6905edca371e646d5c45394d83a6a7c410a27046d098a2351c39153ed6894b45254d4d7ba7b5100e01b132568716d8758075494ee1d5846ddebb2f9121d93bad8f1923da63ffabb19d275852bda974ef5de555ba9f31e7b4b6fb495ccea17f3856f81d51537067e8d7b97d940c52264aba4b3a82a94746c0a1da556f707bd810d026e022b6d0904a8d2078095b767465c69c4489afb8adad1b0326f36b4d47392682fe0a9c8e6483ffa9c8635142dd467cdb584b2f189cebae00dfa15ede8239dec62a42471bad26632bbd0a937621ad3d97d6aaae73aa2a50456bcdf0afc52e72cfcdef90380545ecdfa63bf5779f047f6d7f0715c00a1ade93e8e7513aa6a1bb29b6a56beac15e3b91fe1d30afdfd2fdd6324706a860f14792e9412f46b2d2b59e808b7f4356e885d100aa0c050efb3598d90f6f7d667231816e1c858f3a2d6eafb4b2fbf44ecc2799661663d255a0b2b185c55afb1d76cb7243bb74a627f8ac931f9668b6b47a8f9d7fd635ca037e8bc4b85eda9f621e35bb62423d2a9230a78f693e7255a2f7b071fd857495313c96686cf844c9a2213f7627c924cd92052c7532d1c5e2ad60387b1bca56b67553b7d573a2afb7e8847515c5ae2623ccb2d8abe8bfac6484eb9a2833c6c2c881e74d2bbb168287d4aea43599d5d9b4392f2e49303567ffbfd20015da2e1b0bff3378a948db2422c4399d00c04ee486ac6e4f4c9543450ed7528008fc7a36a094ae450a7a14dbb829f169baa635434930551228bf9471b841e6bc31dfb37555b86b25109da919336ffe651ca515f196cd68743eb66160e0dcab29d8950a84f99efd9201f4474de64eedfd9bb624d98dfe6a5b8049edc8b8b9c2c7306f1024f710100993b4887674c61b7cbf79a24939933363673ec86551da8a38ae90e244c5145a1a6e7f6e59184760deacb88834b273ec80a9a8b94caa6c3654d7dcb23db96b95326dc35c2c5ec7a269bd8347788ca8ed798f9c7ccaf824075b71af6d869ceaf376e636c353a30d9939c1024ad7c27cbaf729611549ef6349c43ada4f1adbbd374345d3795a5d2ec23024e42d3310addc1fc040af03ecf5fa5d8d6a46787b315fd64589734beb3a86fb4800171d84f26909e0f2e824b6691224a2ad439e74290cc69627d61f66fc7da6d8c71b2bb93614bb596d40c33561f150594f964aaaaa45d12718c27113e76750b15b721563df141f2a0273e8b2c85f7301735fc867cd77cfadc0c600f0ea08828821cf96adca668f1f95ad1420b5aed54722aa45d7ae461ec8c24ad0a953431c990abc97ddcea0758f0d42180e505d77f29c326b7b0aa0e3f78f1b70a64440299dd78d43c6ac5e4b4065bae7ef01a097d9376f77937dd6efaedb2eaed7dac5e3114ed2de44e800ed27f487103a2a13f8b3c6c029ff0483bca8701658faa62646d9945ffe6382ec5aad63fb49b10aeabbc5bec6dc3c0cbb286589bb237120e44e469fcf498cce4bc15214ee0646841bcaafc710fe236e6aa75199b251760e3292d6e8f63df49f7169b7dc745c8bae5b20f1470af2f06ad62dc00c9370bc312450c2b34b285281c57b9e6740ba8729b38fc1a17ffc9c61eba1c822bd2bad8c5871585149fa0c2d88f7628fa1a9f1c58d852d1bff7752e58550fee73bc11e06e7ef4033b8a98579061727f70fd6fc95bdffd8837b71f8a5332fc1097b7dda2170abdc89410d4a9a1bfe3f8ca08900d567c579aee36f3fbcbb30824fefb7f3c1db899df5e7db310353db6490123baa3e55e6875e23b7346872ef184a2fe160b44c0671ddee8fa4d73fc0162bfd9703a636a44fbfb71dd0fe400da5e2b12cef20265c1f6473772a34979650c0dfd7adada9e85dc3876a260610b9c4511ab66d7acb64dd59891307a1b5f1fc049a1c33b03ed898a6460e0a83f01e0732ce59ac245c43e83fa6d290e8183a7ae90fb9cae8f7d646f00d0f017fb1b6624299ecfc3ec1744b6fdbb8d3d75f6c242914718456a599448244fce67582606f4dee35c0b922c6797eef40dc322baf6baec8b104636c9e124aeb7b8b213f2fc870e651a928493ad702ae51397630aa5d43b9e1010f934da8abc4ecbc9f22c19d181a1a78dd5407b7bc96f85bdd3845a7d08e4dd8fd66a549024746557db01b6b437d46b67c472e707dc28400402d15e245104fe88abaafef9357af5a7d9cadf8d03dc35510995bc41253d664479aa6f88ff40472809f8648d290b599e4fe58ae9d42687a5d06daac66064d23d4da043ffb675e1b2a411447a382f433f87b3e17c8febe6575c18cbebcd42a28ee17c8b8b69d62e06438ec860c1dfab2f57d004de5c3d60880d76a9f83f5dc811274fe877386e32cefbf17b145778dcddbb1ab85932dd9b847fd4ccd87014ccdd2991c8f957965fdd625106f79998b76df0e3a9b59eeabf70d4fbb4669760098e890a323f6ad98dbe4e0f3dc0dc49cd90561fca21a12fe0f69ff79380e006cbd0ebfa17bb312ccbfef76c900e145772b883782183f932ebd3edd22b929ece0e2005eea0a4b9bd04311e1a6b8b1b49bd23edc111f7",
        },
      },
    },
    publishedDocuments: {
      f831e7fd48a6e2f0d00dc9642b784a1f1b6e0fc5c43a692a8a31883c76cf1dd8: {
        text: "Example Court (testnet fiction), order 0201/2026: disclose the amounts of the two transfers named in the sealed scope. Test only, not a real order.",
        salt: "6433c36dc2cf9d71430ee66e293287bc16fc2b7b1b87fb31eb20ca22f1584fa4",
      },
    },
    recordedTxs: [
      { hash: "c55bc8ae723514e91b2d3908650e921a6e83f215756b5e51eaef6e7cdb157206", what: "The Countersign contract is deployed" },
      { hash: "ebb223de9224c40e2f684b0eeb33fbd2f08406547b8bd646fbe292a9c624d3ef", what: "The issuer makes it a manager of the auditor registry" },
    ],
    refused: [
      { hash: "527718cc966a0d1675bbc8c6cd78d56e70331481a224ea0aacda802301fdbe7e", what: "Before the notice date, someone asks the contract to compare a blinded point with the scope, which is still sealed.", error: "ScopeNotRevealed" },
      { hash: "115f046e914d9870166a0a24884051a756bf448822a917cb808963637162ce97", what: "Guardian 2 posts its part with one bit of the proof changed.", error: "BadProof" },
      { hash: "3aad4443666cd6dc9eed81a535eb037c9b463669b1a76d50a3d3bfb54f4a36b8", what: "Guardian 2 posts the part guardian 1 already posted for the same slot, proof included, as its own.", error: "BadProof" },
      { hash: "67c865da64ae83414e071fc64cfd6a2999ef52685acd3c66fdf54b67ab8acbcb", what: "Guardian 2 posts, for one slot, the right part of another slot.", error: "BadProof" },
      { hash: "1782475063df1fab84e04b999b9571cec910e27b81fee31fa6f9abab2dfa1459", what: "Guardian 2 posts a part made with a number of its choice instead of its share, with a proof that is right for that number.", error: "BadProof" },
      { hash: "2e55c66c644c10ea94ee78603c3351f4e0de85e5b73a9de7b05af2026177a2d5", what: "Guardian 2 posts a second part for a slot the contract already accepted from it.", error: "AlreadyDelivered" },
      { hash: "973611aa085bb5be73401ae356b0bde7a89d51d3959b4a17b4c5d8696a582734", what: "Guardian 3, which did not approve the warrant, posts a right part.", error: "NotApprover" },
      { hash: "6278438aa1051feda7fb029ad20a04fc8d7f40be2b5f39d69a372741da0eaaaf", what: "Guardian 2 commits to a sealed bundle, which nobody could check, instead of posting its parts.", error: "CheckedWarrant" },
    ],
  },
];

export const explorerTx = (hash: string): string => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const explorerContract = (id: string): string => `https://stellar.expert/explorer/testnet/contract/${id}`;
export const explorerAccount = (id: string): string => `https://stellar.expert/explorer/testnet/account/${id}`;
export const docLink = doc;
