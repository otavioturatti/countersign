/**
 * npm run authority, operator, cosign and guardian refuse an option they do
 * not know, with or without a value, before they do anything: `open --expire 5m`
 * must not open a warrant with the default expiry. The last tests read every
 * call of the authority's and the operator's commands in the repository
 * (scripts, end-to-end tests, documents, their own help) against what they accept.
 */

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { nearestOption } from "@warrant/chain";

import { parseCommandLine, type Known } from "../../cli/src/args.js";
import { AUTHORITY, COSIGN, OPERATOR } from "../../cli/src/commands.js";
import { parseArgs } from "../../guardian/src/args.js";
import { errorText } from "../../guardian/src/messages.js";
import { REPO_ROOT } from "../src/infra.js";

const read = (path: string) => readFileSync(join(REPO_ROOT, path), "utf8");
const parse = (known: Known, ...argv: string[]) => parseCommandLine(argv, [], known);
/** A subcommand with the plain words it needs. */
const line = (known: Known, name: string) => [name, ...Array.from({ length: known.commands[name]!.words ?? 0 }, () => "1")];

for (const known of [AUTHORITY, OPERATOR]) {
  test(`${known.npm}: every subcommand refuses an unknown option, with a value, without one, or as --name=value`, () => {
    for (const name of Object.keys(known.commands)) {
      const at = new RegExp(`^Error: unknown option --bogus for ${name} \\(npm run ${known.npm} -- --help\\)$`);
      for (const rest of [["--bogus", "5m"], ["--bogus"], ["--bogus=5m"]]) assert.throws(() => parse(known, ...line(known, name), ...rest), at, `${name} ${rest.join(" ")}`);
      assert.throws(() => parse(known, ...line(known, name), "stray"), new RegExp(`unexpected argument stray for ${name}`));
      assert.doesNotThrow(() => parse(known, ...line(known, name)));
    }
  });

  test(`${known.npm}: a slip in any option of any subcommand is refused and the right one suggested`, () => {
    for (const [name, c] of Object.entries(known.commands))
      for (const o of [...(c.flags ?? []), ...(c.values ?? [])]) {
        if (o.length < 3) continue;
        const slip = `${o.slice(0, -2)}${o.at(-1)}${o.at(-2)}`;
        if (slip === o) continue;
        assert.throws(() => parse(known, ...line(known, name), `--${slip}`, "1"), new RegExp(`unknown option --${slip} for ${name}: did you mean --${o}\\?`), `${name} --${slip}`);
      }
  });
}

test("the slips this is for: --expire, --notic, --legalfile, --unaproved; an option of another subcommand is unknown too", () => {
  assert.throws(() => parse(AUTHORITY, "open", "--tx", "a", "--legal-file", "f", "--expire", "5m"), /unknown option --expire for open: did you mean --expires\?/);
  assert.throws(() => parse(AUTHORITY, "extend", "1", "--notic", "5m"), /did you mean --notice\?/);
  assert.throws(() => parse(AUTHORITY, "open", "--legalfile", "f"), /did you mean --legal-file\?/);
  assert.throws(() => parse(AUTHORITY, "publish", "1", "--unaproved"), /did you mean --unapproved\?/);
  assert.throws(() => parse(AUTHORITY, "register", "--ordinary"), /unknown option --ordinary for register \(/);
  assert.throws(() => parse(OPERATOR, "update-guardians", "--card", "x"), /did you mean --cards\?/);
});

test("an option without its value does not take the next option for it", () => {
  assert.throws(() => parse(AUTHORITY, "register", "--handoff", "--record"), /--handoff needs a value/);
  assert.throws(() => parse(AUTHORITY, "register", "--handoff"), /--handoff needs a value/);
  assert.deepEqual(parse(AUTHORITY, "open", "--legal=--x").opts, { legal: ["--x"] });
  assert.deepEqual(parse(AUTHORITY, "open", "--tx", "a", "--tx", "b", "--record", "--ordinary").opts, { tx: ["a", "b"], record: ["true"], ordinary: ["true"] });
});

test("cosign and guardian refuse them too, and suggest", () => {
  for (const c of ["init", "file.json"]) for (const rest of [["--bogus", "x"], ["--bogus"]]) assert.throws(() => parse(COSIGN, c, ...rest), /unknown option --bogus/);
  assert.throws(() => parse(COSIGN, "file.json", "--identiy", "x"), /did you mean --identity\?/);
  for (const c of [["init"], ["status"], ["next"], ["review", "1"], ["approve", "1"], ["reject", "1"], ["extend", "1"], ["reshare", "1"], ["prove", "a"], ["backup", "f"], ["restore", "f"]])
    for (const rest of [["--bogus", "x"], ["--bogus"]]) assert.throws(() => parseArgs([...c, ...rest]), /^Error: unknown option --bogus \(see npm run guardian -- --help\)$/, c[0]);
  const slip = (argv: string[]): string => {
    try {
      parseArgs(argv);
    } catch (e) {
      return (e as Error).message;
    }
    return "accepted";
  };
  for (const [argv, right] of [[["next", "--wiat", "5m"], "wait"], [["approve", "1", "--confrim", "ab12cd34"], "confirm"], [["review", "1", "--histroy"], "history"], [["reshare", "1", "--allow-keychange"], "allow-key-change"], [["reshare", "1", "--confrim=ab12cd34"], "confirm"]] as const) {
    const m = slip([...argv]);
    assert.match(m, new RegExp(`: did you mean --${right}\\?`));
    assert.match(errorText("pt", m), new RegExp(`^opção desconhecida --\\S+: você quis dizer --${right}\\? \\(veja`));
  }
});

test("nearestOption: one slip in a short name, a third of a long one; nothing for a word that is not close", () => {
  assert.equal(nearestOption("tw", ["tx", "notice"]), "tx");
  assert.equal(nearestOption("form", ["from", "until"]), "from");
  assert.equal(nearestOption("exp", ["expires", "notice"]), "expires");
  assert.equal(nearestOption("bogus", ["tx", "from", "until", "notice"]), null);
});

test("the commands themselves stop at an unknown option, before the network and any file", () => {
  const home = mkdtempSync(join(tmpdir(), "warrant-options-"));
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, WARRANT_HOME: join(home, "h"), WARRANT_KEYSTORE: "off", NODE_OPTIONS: `--import=${pathToFileURL(join(REPO_ROOT, "packages/tools/test/no-network.mjs")).href}` };
    delete env.NODE_TEST_CONTEXT;
    for (const [file, args, says] of [
      ["authority", ["open", "--tx", "a".repeat(64), "--legal", "x", "--expire", "5m"], /error: unknown option --expire for open: did you mean --expires\?/],
      ["authority", ["init", "--label", "x", "--force"], /error: unknown option --force for init/],
      ["operator", ["init", "--import-secret", "X"], /error: unknown option --import-secret for init: did you mean --import-secret-env\?/],
      ["operator", ["renounce", "--confrim", "ab12cd34"], /error: unknown option --confrim for renounce: did you mean --confirm\?/],
      ["operator", ["grant", "--confirm", "ab12cd34"], /error: unknown option --confirm for grant/],
      ["cosign", ["init", "--identty", home], /error: unknown option --identty.*did you mean --identity\?/],
    ] as const) {
      const r = spawnSync(process.execPath, ["--import", "tsx", `packages/cli/src/${file}.ts`, ...args], { cwd: REPO_ROOT, env, encoding: "utf8" });
      assert.match(r.stderr, says);
      assert.equal(r.status, 1);
    }
    assert.deepEqual(readdirSync(home), []);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

/** Each `--option` the text after a subcommand names. */
const optionsIn = (text: string) => [...text.matchAll(/(?<![\w-])--([a-z][a-z-]*)/g)].map((m) => m[1]!);
const accepts = (known: Known, name: string) => [...(known.commands[name]!.flags ?? []), ...(known.commands[name]!.values ?? [])];

test("the help names every option the authority's and the operator's subcommands accept, and no other", () => {
  for (const [known, file] of [[AUTHORITY, "authority"], [OPERATOR, "operator"]] as const) {
    const help = /const HELP = `([\s\S]*?)`;/.exec(read(`packages/cli/src/${file}.ts`))![1]!;
    const all = new Set(Object.keys(known.commands).flatMap((n) => accepts(known, n)));
    for (const o of all) if (o !== "sunset") assert.match(help, new RegExp(`--${o}\\b`), `${file}: the help must name --${o}`);
    for (const o of optionsIn(help)) assert.ok(all.has(o), `${file}: the help names --${o}, which no subcommand accepts`);
  }
});

test("every call of these commands in the repository gives only options its subcommand accepts", () => {
  const files = execFileSync("git", ["ls-files", "*.ts", "*.md", "*.html", "*.yml", "*.mjs"], { cwd: REPO_ROOT, encoding: "utf8" }).split("\n").filter((f) => f && !/unknown-options|usage\.test|operator-(deploy|bound|profile)\.test|cli\.test|site\/app/.test(f));
  const by: Record<string, Known> = { authority: AUTHORITY, operator: OPERATOR, handOff: AUTHORITY };
  let seen = 0;
  for (const f of files) {
    const text = read(f);
    const calls = f.endsWith(".ts")
      ? // authority(["open", ...]), run("authority", "authority", ["open", ...]), cmd("operator", ["npm", "run", "operator", "--", "deploy", ...]), handOff(["open", ...]
        [...text.matchAll(/\b(authority|operator|handOff)(?:"(?:, "\w+")?, |\()\[(?:"npm", "run", "\w+", "--", )?"(?!npm")([a-z-]+)"([^\n]*)/g)].map((m) => [m[1]!, m[2]!, [...m[3]!.matchAll(/"--([a-z][a-z-]*)/g)].map((x) => x[1]!)] as const)
      : [];
    const written = [...text.matchAll(/npm run (?:-s )?(authority|operator) -- ([a-z-]+)([^`\n#]*)/g)].map((m) => [m[1]!, m[2]!, optionsIn(m[3]!)] as const);
    for (const [who, name, options] of [...calls, ...written]) {
      const known = by[who]!;
      if (!known.commands[name]) {
        assert.ok(["help", "-", "--help"].includes(name), `${f}: npm run ${who} has no ${name}`);
        continue;
      }
      seen += 1;
      for (const o of options) assert.ok(accepts(known, name).includes(o), `${f}: ${who} ${name} does not accept --${o}`);
    }
  }
  assert.ok(seen > 60, `only ${seen} calls found: the patterns above no longer match`);
});
