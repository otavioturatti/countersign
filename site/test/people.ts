/**
 * The three people's second instance in the tests. The counts the other tests hold are those of the page without it, so
 * recording it changes none of them. Until it exists its place is taken by a rehearsal: the recorded instance of
 * reference/no-admin.json, which comes from the same command and has the same files.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Archive, PeopleArchive } from "../src/archive.js";
import { REPO_ROOT } from "../src/paths.js";
import { NO_ADMIN } from "../src/runs.js";
import { peopleEvidence } from "../src/snapshot-cli.js";

/** As verify said of that registry when the run ended (contracts/warrant/evidence/testnet-no-admin-dec28.json). */
const CLOSED = "nobody but the quorum's contract can replace the registry's key of auditor id 0: the registry has no admin, and no account holds a role that writes it";

export function withoutPeople(a: Archive): Archive {
  const { people, ...rest } = a;
  return rest;
}

/** The instance of reference/no-admin.json as if it were the second one. With `same`, guarded by the reference instance's accounts under the names they have there. */
export function rehearsal(a: Archive, same: boolean): PeopleArchive {
  const file = JSON.parse(readFileSync(join(REPO_ROOT, "reference/no-admin.json"), "utf8")) as Record<string, unknown>;
  const p: PeopleArchive = { file, record: a.records[NO_ADMIN]!, registryClosed: CLOSED, ...peopleEvidence(file) };
  if (!same) return structuredClone(p);
  type Named = { address: string; x25519: string; label: string }[];
  let text = JSON.stringify(p);
  const theirs = a.reference.file.guardians as Named;
  (file.guardians as Named).forEach((g, i) => {
    const hex = (k: string) => k.replace("x25519:", "");
    text = text.replaceAll(g.address, theirs[i]!.address).replaceAll(hex(g.x25519), hex(theirs[i]!.x25519)).replaceAll(g.label, theirs[i]!.label);
  });
  return JSON.parse(text) as PeopleArchive;
}
