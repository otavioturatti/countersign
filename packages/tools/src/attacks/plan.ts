/**
 * The attacks of npm run attacks: who tries what, by which call, and the
 * error the contract must answer. The record of a run is checked against this
 * list, so a record cannot say that another error was the expected one.
 */

import { ERROR_NAMES } from "@warrant/chain";

export type Role = "guardian 1" | "guardian 2" | "guardian 3" | "outsider" | "court" | "second court";

export interface Attack {
  id: string;
  attacker: Role;
  fn: string;
  error: string;
  /** One sentence for a reader who does not know the contract. */
  what: string;
}

export const ATTACKS: readonly Attack[] = [
  { id: "ceremony-repeat", attacker: "guardian 1", fn: "post_dkg", error: "AlreadyPosted", what: "During the key ceremony, guardian 1 posts its part a second time." },
  { id: "ceremony-copy", attacker: "guardian 3", fn: "post_dkg", error: "BadProof", what: "During the key ceremony, guardian 3 posts a copy of guardian 1's part as its own, without knowing the secret behind it." },
  { id: "outsider-votes", attacker: "outsider", fn: "approve", error: "NotGuardian", what: "Someone who is not a guardian approves a warrant." },
  { id: "deliver-unapproved", attacker: "guardian 1", fn: "deliver", error: "NotApproved", what: "A guardian delivers its part before the warrant has two approvals." },
  { id: "vote-twice", attacker: "guardian 1", fn: "approve", error: "AlreadyVoted", what: "One guardian approves the same warrant twice, to stand in for the second vote." },
  { id: "deliver-without-vote", attacker: "guardian 3", fn: "deliver", error: "NotApprover", what: "A guardian that did not approve the warrant delivers its part." },
  { id: "deliver-twice", attacker: "guardian 1", fn: "deliver", error: "AlreadyDelivered", what: "A guardian delivers a second time, to replace what it delivered." },
  { id: "reveal-early", attacker: "guardian 1", fn: "reveal_scope", error: "NoticeNotReached", what: "A guardian reveals the sealed scope before the notice date, which would warn the target." },
  { id: "publish-early", attacker: "guardian 2", fn: "publish_delivery", error: "ScopeNotRevealed", what: "A guardian publishes its delivery before the notice date, while the scope is still sealed." },
  { id: "unknown-court", attacker: "outsider", fn: "open_warrant", error: "UnknownAuthority", what: "Someone who never registered as an authority opens a warrant." },
  { id: "unendorsed-court", attacker: "guardian 1", fn: "approve", error: "AuthorityNotApproved", what: "A guardian approves a warrant of a court that registered itself and that no guardian endorsed." },
  { id: "scope-other-salt", attacker: "outsider", fn: "reveal_scope", error: "ScopeMismatch", what: "After the notice date, an outsider that guessed the right transfer reveals it without knowing the salt of the commitment." },
  { id: "scope-other-transfer", attacker: "court", fn: "reveal_scope", error: "ScopeMismatch", what: "After the notice date, the court reveals another transfer than the one its warrant committed to." },
  { id: "scope-too-large", attacker: "court", fn: "reveal_scope", error: "TooManyItems", what: "The court reveals a scope of 9 transfers; a warrant covers at most 8." },
  { id: "hide-smuggled-item", attacker: "guardian 2", fn: "publish_delivery", error: "BundleMismatch", what: "Guardian 2, which slipped an extra transfer into its delivery, publishes a clean version without it." },
  { id: "suspended-votes", attacker: "guardian 2", fn: "approve", error: "Suspended", what: "Guardian 2, suspended when that extra transfer was recorded, votes on the next warrant." },
  { id: "seat-without-vote", attacker: "outsider", fn: "confirm_reshare", error: "ReshareNotApproved", what: "An outsider that one guardian proposed as a replacement takes the seat before a second guardian agrees." },
  { id: "deal-other-key", attacker: "guardian 1", fn: "post_reshare_dealing", error: "BadDealing", what: "In an approved replacement, a guardian deals shares of a key of its own choice instead of its part of the group key." },
];

/** The number of a contract error. */
export function errorCode(name: string): number {
  const e = Object.entries(ERROR_NAMES).find(([, n]) => n === name);
  if (!e) throw new Error(`the contract has no error ${name}`);
  return Number(e[0]);
}
