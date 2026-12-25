// The single source of truth for how candidates are judged. The AI scores each
// criterion 0-4 against the anchors below; plain code (scoring.ts) does the maths.
// Change RUBRIC_VERSION whenever criteria, weights or thresholds change, because
// every evaluation is stored with the version it was scored under.

export const RUBRIC_VERSION = "2026-12.1";

export const CRITERION_IDS = [
  "results",
  "district_knowledge",
  "complex_deals",
  "discovery",
  "pipeline",
  "trust",
  "startup",
] as const;
export type CriterionId = (typeof CRITERION_IDS)[number];

export interface Criterion {
  id: CriterionId;
  name: string;
  weight: number;
  question: string;
  why: string;
  sources: SourceId[];
  /** What earns each score, 0 to 4. */
  anchors: [string, string, string, string, string];
}

export const SOURCES = {
  sackett: {
    label: "Sackett, Zhang, Berry & Lievens (2022), Revisiting meta-analytic estimates of validity in personnel selection",
    url: "https://www.gwern.net/doc/statistics/meta-analysis/2021-sackett.pdf",
  },
  verbeke: {
    label: "Verbeke, Dietz & Verwaal (2011), Drivers of sales performance: a contemporary meta-analysis",
    url: "https://pure.eur.nl/en/publications/drivers-of-sales-performance-a-contemporary-meta-analysis-have-sa/",
  },
  vinchur: {
    label: "Vinchur et al. (1998), A meta-analytic review of predictors of job performance for salespeople",
    url: "https://synapsesocial.com/papers/W2081791981",
  },
  iddekinge: {
    label: "Van Iddekinge et al. (2019), Criterion-related validity of prehire work experience",
    url: "https://digitalcommons.unf.edu/unf_faculty_publications/785/",
  },
  techlearning: {
    label: "Tech & Learning, The State of School Purchasing Report (2026), survey of 2,277 education decision-makers",
    url: "https://www.techlearning.com/business/the-state-of-school-purchasing-report-2026",
  },
  edweek: {
    label: "EdWeek, Deal killers in K-12 (June 2026), survey of 107 district leaders and 103 principals",
    url: "https://www.edweek.org/advertise/the-wired-marketer-deal-killers-in-k-12-6-30-26/2026/06",
  },
  rand: {
    label: "RAND, How the Every Student Succeeds Act can support social and emotional learning",
    url: "https://www.rand.org/pubs/research_briefs/RB9988.html",
  },
  harvard: {
    label: "Harvard Innovation Labs, How to sell to schools",
    url: "https://innovationlabs.harvard.edu/how-to/social-impact-workshop-how-to-sell-to-schools",
  },
} as const;
export type SourceId = keyof typeof SOURCES;

export const RUBRIC: Criterion[] = [
  {
    id: "results",
    name: "Sales results in context",
    weight: 20,
    question: "Has this person repeatedly hit demanding sales targets, and can they show it?",
    why: "Achievement orientation has the strongest link to objective sales among the traits reported by Vinchur (r = .41). Track record is judged by results against target, not by years or employer names.",
    sources: ["vinchur", "sackett"],
    anchors: [
      "No sales results given.",
      "Only general claims (\"top performer\", \"exceeded goals\") with no numbers.",
      "At least one concrete result, but no target, period or personal contribution to judge it against; or results mostly below target.",
      "Numbers for two or more periods with targets, at or near target (about 90% or better) in most, and their own contribution is clear.",
      "Three or more periods with targets, above target in most, plus context that makes it credible such as deal size, ranking, territory or an honest account of a miss.",
    ],
  },
  {
    id: "district_knowledge",
    name: "School district buying knowledge",
    weight: 18,
    question: "Do they understand how a district actually gets from interest to a signed purchase order?",
    why: "Selling-related knowledge is the strongest driver of sales performance in Verbeke (β = .28), and job knowledge is among the best predictors in hiring generally (validity .40). District purchasing has its own rules, calendar and funding.",
    sources: ["verbeke", "sackett", "techlearning", "rand"],
    anchors: [
      "No understanding shown, or the approach would not work in a public school district.",
      "Generic business-to-business steps with nothing specific to schools or government.",
      "Understands public-sector buying (fiscal years, purchasing thresholds, bids, boards) from schools or a neighboring field such as government, higher education or healthcare, with gaps on district specifics.",
      "Accurate on district specifics: who approves, fiscal-year timing, and at least one workable route such as a pilot, a cooperative contract, a purchasing threshold or a named funding source.",
      "Lays out a realistic, sequenced route including funding source, approvals, procurement path, student data privacy review and timing, and has evidently done it.",
    ],
  },
  {
    id: "complex_deals",
    name: "Running complex, multi-person deals",
    weight: 15,
    question: "Can they move a slow deal forward with several people who all have a say?",
    why: "Building administrators (61%), teaching staff (59%), technology directors (52%) and superintendents (46%) all influence school purchases, and 22% of surveyed leaders name failure to get agreement as a deal killer.",
    sources: ["techlearning", "edweek", "harvard"],
    anchors: [
      "No deal described.",
      "Describes a simple or one-contact sale, or their own role is unclear.",
      "A real multi-step deal, but thin on who was involved or what the candidate personally did to move it.",
      "Names the roles involved, what each cared about, an obstacle, and the specific steps they took to close or to learn from losing.",
      "As 3, with deliberate deal strategy: built a champion, handled competing interests, set next steps, managed risk, and can say what they would now do differently.",
    ],
  },
  {
    id: "discovery",
    name: "Listening and adapting",
    weight: 15,
    question: "Do they diagnose the customer's situation before pitching, and change approach to fit?",
    why: "Adaptiveness is the second-strongest driver in Verbeke (β = .27). The first-call scenario is a small work sample, a type of evidence with validity of about .33.",
    sources: ["verbeke", "sackett", "edweek"],
    anchors: [
      "Does not answer the scenario.",
      "Pitches features or pushes past the objection.",
      "Acknowledges the objection and asks a question or two, but moves on to a standard pitch.",
      "Asks specific questions about the counselors' workload and what happens to students who need more than Tier 1, then ties the response to the answers.",
      "As 3, and shows judgment: separates Tier 1 from Tier 2 needs, reframes time as the problem to solve, agrees a sensible next step, and is willing to walk away if there is no fit.",
    ],
  },
  {
    id: "pipeline",
    name: "Building pipeline from nothing",
    weight: 14,
    question: "Can they create their own opportunities without a known brand or marketing team?",
    why: "The first sales hires will not be handed leads. Self-directed effort reflects work engagement (β = .23) and achievement (r = .41 with objective sales).",
    sources: ["verbeke", "vinchur"],
    anchors: [
      "No evidence of prospecting.",
      "Relied on inbound leads or existing accounts, or gives only general statements about prospecting.",
      "Did some of their own outreach, but with little detail on method or outcome.",
      "Describes a repeatable method (who they targeted, how, how often) with numbers for meetings, pipeline or revenue.",
      "As 3, in a new territory, new product or little-known company, with evidence of testing and improving the approach.",
    ],
  },
  {
    id: "trust",
    name: "Honest, evidence-based selling",
    weight: 10,
    question: "Will they represent a children's product truthfully when proof is limited?",
    why: "The product serves children and schools ask for proof. Several federal funding streams require research evidence, so overclaiming can cost the deal and the company's reputation.",
    sources: ["rand", "techlearning"],
    anchors: [
      "Would mislead the customer, or does not answer.",
      "Dodges the question or offers vague reassurance.",
      "Honest that proof is limited, but offers little to reduce the customer's risk.",
      "Honest, and offers a concrete way to build confidence such as a pilot with agreed measures, design rationale or references to established research.",
      "As 3, and understands what schools mean by evidence (for example ESSA evidence levels) and student privacy, and says clearly what they would not claim.",
    ],
  },
  {
    id: "startup",
    name: "Working without a playbook",
    weight: 8,
    question: "Have they made progress when the process, materials or role were undefined?",
    why: "Role ambiguity lowers sales performance on average (β = -.25), and a company of five has plenty of it. Look for people who create clarity for themselves.",
    sources: ["verbeke"],
    anchors: [
      "No evidence.",
      "States a preference for startups without an example.",
      "Took on some work outside a defined role.",
      "Built something others used, such as a process, materials, a territory plan or a feedback loop to product, with a clear result.",
      "Did so repeatedly or as an early sales hire, with measurable effect.",
    ],
  },
];

export const TIER_RULES = {
  a: { minScore: 75, minResults: 3, minEvery: 2 },
  b: { minScore: 55, minResults: 2 },
  /** Scores within this many points of a cut-off are flagged as close calls. */
  closeCall: 3,
};

export const NOT_SCORED = [
  "Name, gender, race, age, family status, disability, religion or national origin, or anything hinting at them",
  "Home address or state",
  "Which school or employer someone attended or worked for, or whether they have a degree",
  "Career gaps and graduation dates",
  "Total years of experience. Meta-analyses put its link to performance at only about .06 to .07",
  "Accent, grammar or polish of writing, unless the meaning is unclear",
];

export type Tier = "A" | "B" | "NR";
export const TIER_LABEL: Record<Tier, string> = {
  A: "Top A tier",
  B: "B tier",
  NR: "Not recommended",
};
