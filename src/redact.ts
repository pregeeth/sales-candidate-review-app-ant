import { SCORED_QUESTIONS, type ApplicationData } from "./questions.ts";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Removes the obvious identifiers before anything is sent for scoring. This is
 * best effort: a resume can still hint at who someone is, so the evaluator is
 * also told to ignore such hints.
 */
export function redact(text: string, fullName: string): string {
  let out = text
    .replace(/[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g, "[email]")
    .replace(/(?:https?:\/\/|www\.)\S+|\b(?:linkedin|facebook|instagram|github)\.com\/\S*/gi, "[link]")
    .replace(/(?<![\d$])(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}\b/g, "[phone]")
    .replace(/\b(?:she|he|they)\s*\/\s*(?:her|him|them)(?:\s*\/\s*(?:hers|his|theirs))?\b/gi, "[pronouns]")
    .replace(/\b\d{1,6}\s+(?:[NSEW]\.?\s+)?(?:[A-Z][\w'.-]*\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Boulevard|Blvd|Court|Ct|Way|Place|Pl)\b\.?/g, "[address]")
    .replace(/\b([A-Z]{2}),?\s+\d{5}(?:-\d{4})?\b/g, "[zip]");

  const name = fullName.trim().replace(/\s+/g, " ");
  if (name) {
    out = out.replace(new RegExp(name.split(" ").map(escape).join("\\s+"), "gi"), "[candidate]");
    // Single name parts are matched only when capitalised, so "will" survives when the name is Will.
    for (const part of name.split(" ").filter((p) => p.replace(/\W/g, "").length >= 3)) {
      const cap = part[0]!.toUpperCase() + part.slice(1);
      for (const form of new Set([cap, part.toUpperCase()])) {
        out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(form)}(?![\\p{L}\\p{N}])`, "gu"), "[candidate]");
      }
    }
  }
  return out;
}

/** Everything the evaluator sees about a candidate. No contact details, location or work authorization. */
export function blindApplication(data: ApplicationData, resumeText: string): string {
  const answers = SCORED_QUESTIONS.map((q) => `## ${q.label}\nQuestion: ${q.prompt}\nAnswer: ${data.answers[q.key]}`);
  return redact(`# Written answers\n\n${answers.join("\n\n")}\n\n# Resume text\n\n${resumeText}`, data.full_name);
}

/** The candidate's own words only, so a quote of our question can't count as evidence. */
export function blindEvidence(data: ApplicationData, resumeText: string): string {
  return redact([...SCORED_QUESTIONS.map((q) => data.answers[q.key]), resumeText].join("\n\n"), data.full_name);
}
