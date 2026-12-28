/**
 * The refusals of npm run checked-run: wrong parts for a checked warrant, each
 * sent to the testnet as a transaction the contract must refuse. The record of
 * a run is checked against this list, as the one of npm run attacks is against
 * plan.ts. npm run attacks sends these too, with one more, after its own.
 */

import { ATTACKS, type Attack } from "./plan.js";

export const CHECKED_REFUSALS: readonly Attack[] = [
  { id: "point-before-reveal", attacker: "outsider", fn: "challenge_point", error: "ScopeNotRevealed", what: "Before the notice date, someone asks the contract to compare a blinded point with the scope, which is still sealed." },
  { id: "part-altered-proof", attacker: "guardian 2", fn: "deliver_item", error: "BadProof", what: "Guardian 2 posts its part with one bit of the proof changed." },
  { id: "part-of-another-guardian", attacker: "guardian 2", fn: "deliver_item", error: "BadProof", what: "Guardian 2 posts the part guardian 1 already posted for the same slot, proof included, as its own." },
  { id: "part-of-another-slot", attacker: "guardian 2", fn: "deliver_item", error: "BadProof", what: "Guardian 2 posts, for one slot, the right part of another slot." },
  { id: "part-of-another-share", attacker: "guardian 2", fn: "deliver_item", error: "BadProof", what: "Guardian 2 posts a part made with a number of its choice instead of its share, with a proof that is right for that number." },
  { id: "part-repeated", attacker: "guardian 2", fn: "deliver_item", error: "AlreadyDelivered", what: "Guardian 2 posts a second part for a slot the contract already accepted from it." },
  { id: "part-without-vote", attacker: "guardian 3", fn: "deliver_item", error: "NotApprover", what: "Guardian 3, which did not approve the warrant, posts a right part." },
  { id: "bundle-instead-of-parts", attacker: "guardian 2", fn: "deliver", error: "CheckedWarrant", what: "Guardian 2 commits to a sealed bundle, which nobody could check, instead of posting its parts." },
];

/** Every attack of npm run attacks since the build with checked deliveries: the 18 of plan.ts, the 8 above and a part that comes too late. */
export const ALL_ATTACKS: readonly Attack[] = [
  ...ATTACKS,
  ...CHECKED_REFUSALS,
  // A warrant expires no later than its notice date, so the contract answers with the expiry before it looks at the reveal.
  { id: "part-after-reveal", attacker: "guardian 2", fn: "deliver_item", error: "Expired", what: "After the warrant expired and its scope was revealed, guardian 2 posts a right part it had not given." },
];
