import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { emptyData } from "../src/questions.ts";
import { blindApplication, blindEvidence, redact } from "../src/redact.ts";
import { rubricMarkdown } from "../src/rubric-doc.ts";
import { CRITERION_IDS, RUBRIC, type CriterionId } from "../src/rubric.ts";
import { combinePasses, isRealQuote } from "../src/scoring.ts";
import { pass, QUOTE, SOURCE } from "./helpers.ts";

const only = (base: number, over: Partial<Record<CriterionId, number>>) =>
  Object.fromEntries(CRITERION_IDS.map((id) => [id, over[id] ?? base])) as Record<CriterionId, number>;

test("weights add up to 100", () => assert.equal(RUBRIC.reduce((t, c) => t + c.weight, 0), 100));

test("the written rubric matches the code", () =>
  assert.equal(fs.readFileSync(new URL("../docs/RUBRIC.md", import.meta.url), "utf8"), rubricMarkdown()));

test("tiers follow the score", () => {
  assert.deepEqual([4, 3, 2, 1].map((s) => combinePasses([pass(s)], SOURCE).tier), ["A", "A", "NR", "NR"]);
  assert.equal(combinePasses([pass(only(2, { results: 3, discovery: 3 }))], SOURCE).tier, "B");
});

test("a weak area keeps a high score out of A tier", () => {
  const r = combinePasses([pass(only(4, { startup: 1 }))], SOURCE);
  assert.equal(r.score, 94);
  assert.equal(r.tier, "B");
  assert.match(r.tierReason, /working without a playbook/);
});

test("A tier needs strong results and B tier needs some", () => {
  assert.equal(combinePasses([pass(only(4, { results: 2 }))], SOURCE).tier, "B");
  assert.equal(combinePasses([pass(only(4, { results: 1 }))], SOURCE).tier, "NR");
});

test("thin evidence keeps a candidate out of A tier", () =>
  assert.equal(combinePasses([pass(4, { enough_evidence: false })], SOURCE).tier, "B"));

test("a high score without a real quote is reduced to 2 and flagged", () => {
  const p = pass(4);
  p.criteria.results.quotes = ["I tripled revenue in a single quarter"];
  const r = combinePasses([p], SOURCE);
  const results = r.criteria.find((c) => c.id === "results")!;
  assert.equal(results.score, 2);
  assert.deepEqual(results.quotes, []);
  assert.equal(r.tier, "B");
  assert.ok(r.flags.some((f) => /quote was not found/.test(f)));
});

test("quotes match despite case, spacing and punctuation, but trivial ones do not count", () => {
  assert.ok(isRealQuote("closed  $648K — Against a target", "In 2025 I closed $648K, against a target of $600K"));
  assert.ok(!isRealQuote("the", "the whole thing"));
});

test("two reads are averaged, and disagreement is flagged", () => {
  const r = combinePasses([pass(4), pass(2)], SOURCE);
  assert.equal(r.score, 75);
  assert.ok(r.flags.some((f) => /different tiers/.test(f)));
  assert.ok(r.flags.some((f) => /Close call/.test(f)));
});

test("identifiers are removed before scoring", () => {
  const out = redact(
    "WILL O'Neil (they/them)\nwill@oneil.com | (415) 555-0133 | linkedin.com/in/willo\n12 Oak Hill Road, Austin, TX 78701\nI will call. O'Neil closed $1,200,000 in 2024-2025 against 100 100 1000 calls.",
    "Will O'Neil",
  );
  for (const leak of ["O'Neil", "oneil", "WILL", "555", "willo", "Oak", "78701", "they/them"]) assert.ok(!out.includes(leak), `${leak} in: ${out}`);
  assert.match(out, /I will call/);
  assert.match(out, /\$1,200,000 in 2024-2025/);
});

test("the evaluator never sees contact details, and our questions are not evidence", () => {
  const data = { ...emptyData(), full_name: "Pat Doe", email: "pat@x.org", state: "Idaho", authorized: "no" as const };
  const text = blindApplication(data, `Pat Doe\n${QUOTE}`);
  for (const leak of ["Pat", "Idaho", "x.org"]) assert.ok(!text.includes(leak));
  assert.match(text, /It is February/);
  assert.doesNotMatch(blindEvidence(data, QUOTE), /It is February/);
});
