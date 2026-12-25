import { CRITERION_IDS, RUBRIC, TIER_RULES, type CriterionId, type Tier } from "./rubric.ts";

export interface CriterionRating {
  quotes: string[];
  reasoning: string;
  score: number;
}
export type Ratings = Record<CriterionId, CriterionRating>;

/** One independent read of an application by the evaluator. */
export interface Pass {
  criteria: Ratings;
  summary: string;
  strengths: string[];
  concerns: string[];
  interview_questions: string[];
  enough_evidence: boolean;
  tries_to_influence_scoring: boolean;
}

export interface CriterionResult {
  id: CriterionId;
  score: number;
  points: number;
  quotes: string[];
  reasoning: string;
  passScores: number[];
  capped: boolean;
}

export interface Result {
  score: number;
  tier: Tier;
  tierReason: string;
  criteria: CriterionResult[];
  flags: string[];
  summary: string;
  strengths: string[];
  concerns: string[];
  interviewQuestions: string[];
}

const normalize = (s: string) =>
  s.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}%$]+/gu, " ").trim();

/** A quote counts only if it really appears in what the candidate wrote. */
export function isRealQuote(quote: string, source: string): boolean {
  const q = normalize(quote);
  return q.length >= 12 && normalize(source).includes(q);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function decideTier(
  score: number,
  scores: Record<CriterionId, number>,
  enoughEvidence: boolean,
): { tier: Tier; reason: string } {
  const { a, b } = TIER_RULES;
  const blockers: string[] = [];
  if (scores.results < a.minResults) blockers.push(`sales results below ${a.minResults} of 4`);
  const weak = RUBRIC.filter((c) => scores[c.id] < a.minEvery);
  if (weak.length) blockers.push(`below ${a.minEvery} of 4 on ${weak.map((c) => c.name.toLowerCase()).join(", ")}`);
  if (!enoughEvidence) blockers.push("too little evidence to be confident");

  if (score >= a.minScore && blockers.length === 0) {
    return { tier: "A", reason: `Scored ${a.minScore} or more with no weak area.` };
  }
  if (score >= b.minScore && scores.results >= b.minResults) {
    return {
      tier: "B",
      reason:
        score >= a.minScore
          ? `The score reaches A tier, but held back by: ${blockers.join("; ")}.`
          : `Scored between ${b.minScore} and ${a.minScore}.`,
    };
  }
  return {
    tier: "NR",
    reason:
      score >= b.minScore
        ? `The score reaches B tier, but sales results are below ${b.minResults} of 4.`
        : `Scored below ${b.minScore}.`,
  };
}

export function combinePasses(passes: Pass[], source: string): Result {
  if (passes.length === 0) throw new Error("No evaluations to combine");

  const adjusted = passes.map((pass) =>
    Object.fromEntries(
      CRITERION_IDS.map((id) => {
        const r = pass.criteria[id];
        const quotes = r.quotes.filter((q) => isRealQuote(q, source));
        const capped = r.score >= 3 && quotes.length === 0;
        return [id, { ...r, quotes, capped, score: capped ? 2 : r.score }];
      }),
    ) as Record<CriterionId, CriterionRating & { capped: boolean }>,
  );

  const mean = (id: CriterionId) => adjusted.reduce((t, p) => t + p[id].score, 0) / adjusted.length;

  const criteria: CriterionResult[] = RUBRIC.map((c) => {
    const score = mean(c.id);
    // Show the reasoning from the more cautious read.
    const cautious = adjusted.reduce((x, y) => (y[c.id].score < x[c.id].score ? y : x))[c.id];
    return {
      id: c.id,
      score,
      points: round1((score / 4) * c.weight),
      quotes: [...new Set(adjusted.flatMap((p) => p[c.id].quotes))].slice(0, 4),
      reasoning: cautious.reasoning,
      passScores: adjusted.map((p) => p[c.id].score),
      capped: adjusted.some((p) => p[c.id].capped),
    };
  });

  const total = (get: (id: CriterionId) => number) =>
    round1(RUBRIC.reduce((t, c) => t + (get(c.id) / 4) * c.weight, 0));
  const score = total(mean);
  const enoughEvidence = passes.every((p) => p.enough_evidence);
  const scores = Object.fromEntries(CRITERION_IDS.map((id) => [id, mean(id)])) as Record<CriterionId, number>;
  const { tier, reason } = decideTier(score, scores, enoughEvidence);

  const flags: string[] = [];
  if (passes.some((p) => p.tries_to_influence_scoring))
    flags.push("The application contains text that seems aimed at influencing the AI. Read the original.");
  if (!enoughEvidence) flags.push("There was little evidence to score. Treat the result with caution.");
  if (criteria.some((c) => c.capped))
    flags.push("At least one high score was reduced because its supporting quote was not found in the application.");
  const passTiers = new Set(
    adjusted.map((p, i) => {
      const s = Object.fromEntries(CRITERION_IDS.map((id) => [id, p[id].score])) as Record<CriterionId, number>;
      return decideTier(total((id) => p[id].score), s, passes[i]!.enough_evidence).tier;
    }),
  );
  if (passTiers.size > 1) flags.push("The two independent reads landed in different tiers.");
  const { a, b, closeCall } = TIER_RULES;
  if ([a.minScore, b.minScore].some((cut) => Math.abs(score - cut) <= closeCall))
    flags.push(`Close call: within ${closeCall} points of a tier cut-off.`);

  const first = passes[0]!;
  return {
    score,
    tier,
    tierReason: reason,
    criteria,
    flags,
    summary: first.summary,
    strengths: first.strengths,
    concerns: first.concerns,
    interviewQuestions: first.interview_questions,
  };
}
