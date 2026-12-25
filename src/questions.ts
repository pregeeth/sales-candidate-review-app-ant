// What candidates are asked. `scored` answers go to the evaluator; contact details never do.

export const MAX_ANSWER = 3000;

export const SCORED_QUESTIONS = [
  {
    key: "quota",
    label: "Your sales results",
    prompt:
      "For each of your last three full sales years (or as many as you have): what was your target, what did you reach, and what was your typical deal size? Include any year you missed, and why.",
    hint: "Example format: 2025, target $600K, closed $648K, average deal $22K.",
  },
  {
    key: "deal",
    label: "A complex deal",
    prompt:
      "Tell us about one deal that needed several people to agree. Who was involved, what did each care about, what got in the way, and what did you personally do?",
    hint: "A deal you lost is fine if you can say what you learned. Leave out confidential names.",
  },
  {
    key: "pipeline",
    label: "Finding your own customers",
    prompt:
      "Describe a time you built pipeline yourself. Who did you target, how did you reach them, and what came of it in numbers?",
    hint: "",
  },
  {
    key: "purchase",
    label: "From interest to purchase order",
    prompt:
      "It is February. A district's student services director wants your product, but there is no budget line for it. Walk us through how you would get from here to a signed purchase order.",
    hint: "If you have not sold to schools, say so and reason from what you know.",
  },
  {
    key: "firstcall",
    label: "A first call",
    prompt:
      "On a first call, a director says: \"We already have a classroom SEL curriculum, and our counselors have no time for anything new.\" StoryBridge provides personalized Tier 2 support and saves counselors time. What do you say and ask next?",
    hint: "Tier 2 means extra, targeted support for students who need more than whole-class teaching.",
  },
  {
    key: "proof",
    label: "When proof is limited",
    prompt:
      "A superintendent asks for evidence that a new product works, and the company is too young to have much. What do you say, and what do you offer?",
    hint: "",
  },
  {
    key: "startup",
    label: "Working without a playbook",
    prompt:
      "Give an example of making progress at work when there was no process, no materials or no clear role. What did you create, and what happened?",
    hint: "",
  },
] as const;

export type AnswerKey = (typeof SCORED_QUESTIONS)[number]["key"];

export interface ApplicationData {
  full_name: string;
  email: string;
  phone: string;
  state: string;
  linkedin: string;
  authorized: "" | "yes" | "no";
  answers: Record<AnswerKey, string>;
}

export const emptyData = (): ApplicationData => ({
  full_name: "",
  email: "",
  phone: "",
  state: "",
  linkedin: "",
  authorized: "",
  answers: Object.fromEntries(SCORED_QUESTIONS.map((q) => [q.key, ""])) as Record<AnswerKey, string>,
});

export const STATES =
  "Alabama,Alaska,Arizona,Arkansas,California,Colorado,Connecticut,Delaware,District of Columbia,Florida,Georgia,Hawaii,Idaho,Illinois,Indiana,Iowa,Kansas,Kentucky,Louisiana,Maine,Maryland,Massachusetts,Michigan,Minnesota,Mississippi,Missouri,Montana,Nebraska,Nevada,New Hampshire,New Jersey,New Mexico,New York,North Carolina,North Dakota,Ohio,Oklahoma,Oregon,Pennsylvania,Puerto Rico,Rhode Island,South Carolina,South Dakota,Tennessee,Texas,Utah,Vermont,Virginia,Washington,West Virginia,Wisconsin,Wyoming,Outside the US".split(",");

export function validate(d: ApplicationData, hasResume: boolean, reviewMode: string): Record<string, string> {
  const e: Record<string, string> = {};
  if (!d.full_name) e.full_name = "Enter your name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) e.email = "Enter an email address like name@example.com.";
  if (!STATES.includes(d.state)) e.state = "Choose where you live.";
  if (!d.authorized) e.authorized = "Choose yes or no.";
  if (d.linkedin && !/^https?:\/\/\S+$/i.test(d.linkedin)) e.linkedin = "Enter a full link starting with https://, or leave this empty.";
  for (const q of SCORED_QUESTIONS) {
    const n = d.answers[q.key].length;
    if (n === 0) e[q.key] = "Answer this question.";
    else if (n > MAX_ANSWER) e[q.key] = `Shorten this to ${MAX_ANSWER} characters. It is ${n} now.`;
  }
  if (!hasResume) e.resume = "Upload your resume as a PDF.";
  if (reviewMode !== "ai" && reviewMode !== "human") e.review_mode = "Choose how you want your application reviewed.";
  return e;
}
