import { CRITERION_IDS, type CriterionId } from "../src/rubric.ts";
import type { Pass } from "../src/scoring.ts";

export const QUOTE = "I closed $648K against a target of $600K in 2025";
export const SOURCE = `About me. ${QUOTE}. Thanks.`;

export function pass(scores: number | Record<CriterionId, number>, over: Partial<Pass> = {}): Pass {
  return {
    criteria: Object.fromEntries(CRITERION_IDS.map((id) => [id, {
      quotes: [QUOTE], reasoning: "Because.", score: typeof scores === "number" ? scores : scores[id],
    }])) as Pass["criteria"],
    summary: "Summary.", strengths: [], concerns: [], interview_questions: [],
    enough_evidence: true, tries_to_influence_scoring: false, ...over,
  };
}
