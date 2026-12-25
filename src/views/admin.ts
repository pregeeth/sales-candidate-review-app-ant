import type { Application, Decision, Evaluation, Outcome, Shared, User } from "../db.ts";
import { SCORED_QUESTIONS } from "../questions.ts";
import { NOT_SCORED, RUBRIC, RUBRIC_VERSION, SOURCES, TIER_LABEL, TIER_RULES, type Tier } from "../rubric.ts";
import type { CriterionResult } from "../scoring.ts";
import { html, time, type Safe } from "./html.ts";
import { errorBox, page } from "./layout.ts";

export type Group = Tier | "none";
export interface Row {
  app: Application;
  evaluation?: Evaluation;
  decision?: Decision;
  shared?: Shared;
  tier: Group;
}
export const GROUPS: { id: Group; label: string }[] = [
  { id: "A", label: "Top A tier" },
  { id: "B", label: "B tier" },
  { id: "NR", label: "Not recommended" },
  { id: "none", label: "Not scored" },
];
const OUTCOME: Record<Outcome, string> = { connect: "Connect", hold: "Hold", decline: "Decline" };
const INTRO: Record<Group, string> = {
  A: "Connect with these candidates first.",
  B: "Consider these after you have worked through the A tier.",
  NR: "Below the bar on the rubric. Nobody here is rejected until you decide.",
  none: "Waiting for a score, failed to score, or the candidate asked for human review only.",
};

const badge = (tier: Tier) => html`<span class="badge t-${tier}">${TIER_LABEL[tier]}</span>`;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function evaluationState(row: Pick<Row, "app" | "evaluation">, scoringOn: boolean): string {
  if (row.app.review_mode === "human") return "Human review only";
  switch (row.evaluation?.status) {
    case "done": return "";
    case "failed": return "Scoring failed";
    case "running": return "Scoring now";
    default: return scoringOn ? "In line for scoring" : "Waiting for scoring to be turned on";
  }
}

const meter = (c: Pick<CriterionResult, "score">, label: string) => html`<span class="meter" role="img" aria-label="${label}: ${fmt(c.score)} out of 4">${[0, 1, 2, 3].map((i) => html`<i class="f${Math.round(Math.max(0, Math.min(1, c.score - i)) * 2)}"></i>`)}</span>`;

const setupNotice = html`<p class="notice warn"><strong>AI scoring is off.</strong> Applications are being collected, but nothing is scored until <code>ANTHROPIC_API_KEY</code> is set and the app is restarted. Waiting applications are then scored automatically.</p>`;

export function dashboard(o: { user: User; rows: Row[]; group: Group; scoringOn: boolean }) {
  const count = (g: Group) => o.rows.filter((r) => r.tier === g).length;
  const list = o.rows.filter((r) => r.tier === o.group);
  const undecidedA = o.rows.filter((r) => r.tier === "A" && !r.decision?.outcome).length;
  return page({
    title: "Candidates",
    user: o.user,
    wide: true,
    body: html`
<h1>Candidates</h1>
${!o.scoringOn && setupNotice}
<nav class="tabs" aria-label="Tiers">${GROUPS.map((g) => html`<a href="/admin?tier=${g.id}" ${g.id === o.group && html`aria-current="page"`}>${g.label} <b>${count(g.id)}</b></a>`)}</nav>
<p>${INTRO[o.group]}${o.group === "B" && undecidedA > 0 && html` <a href="/admin?tier=A">${undecidedA} in the A tier still ${undecidedA === 1 ? "needs" : "need"} your decision.</a>`}</p>
${list.length === 0
  ? html`<p class="empty">${o.rows.length === 0 ? "No applications yet. Share your site's home page with candidates to get started." : "No candidates here."}</p>`
  : html`<div class="scroll"><table class="list"><thead><tr><th>Score</th><th>Candidate</th><th>Results</th><th>District knowledge</th><th>To check</th><th>Your decision</th></tr></thead><tbody>
${list.map((r) => {
  const res = r.evaluation?.result;
  const get = (id: string) => res?.criteria.find((c) => c.id === id);
  const state = evaluationState(r, o.scoringOn);
  const results = get("results"), know = get("district_knowledge");
  return html`<tr>
<td class="score">${res ? Math.round(res.score) : "–"}</td>
<td><a class="name" href="/admin/candidates/${r.app.id}">${r.app.data.full_name}</a><small>${r.app.data.state}, applied ${time(r.app.submitted_at!)}</small></td>
<td>${results && meter(results, "Sales results")}</td><td>${know && meter(know, "District knowledge")}</td>
<td>${state || (res!.flags.length ? `${res!.flags.length} ${res!.flags.length === 1 ? "thing" : "things"}` : "Nothing")}${r.decision?.tier && res && r.decision.tier !== res.tier && html`<small>Moved by you from ${TIER_LABEL[res.tier]}</small>`}</td>
<td>${r.decision?.outcome ? html`<strong>${OUTCOME[r.decision.outcome]}</strong>` : html`<span class="todo">Needs review</span>`}${r.shared && html`<small>Candidate told</small>`}</td></tr>`;
})}</tbody></table></div>`}`,
  });
}

function defaultMessage(app: Application, outcome: Outcome, contactEmail: string): string {
  if (outcome === "connect")
    return "Thank you for applying to StoryBridge. We read your application and would like to talk with you. We will contact you by email to find a time.";
  const how =
    app.review_mode === "ai"
      ? "An AI tool rated your answers and resume against our criteria. A person then reviewed your application and made this decision."
      : "A person reviewed your application and made this decision. No AI rated it.";
  return `Thank you for applying to StoryBridge and for the time you put into your answers. We are not moving forward with your application.\n\nThe main reason: [add one or two plain sentences]\n\n${how}${contactEmail ? `\n\nIf something in your application was wrong, or you would like a person to reconsider this decision, write to ${contactEmail}.` : ""}`;
}

export function candidate(o: {
  user: User; row: Row; decisions: Decision[]; resume?: string; scoringOn: boolean; contactEmail: string; error?: string; saved?: boolean;
}) {
  const { app, evaluation, decision, shared, tier } = o.row;
  const res = evaluation?.result;
  const state = evaluationState(o.row, o.scoringOn);
  const d = app.data;
  const listOf = (title: string, items: string[]) => items.length > 0 && html`<div><h3>${title}</h3><ul>${items.map((s) => html`<li>${s}</li>`)}</ul></div>`;

  const criterion = (c: CriterionResult): Safe => {
    const def = RUBRIC.find((r) => r.id === c.id)!;
    const split = new Set(c.passScores).size > 1;
    return html`<details class="crit"><summary><span class="cname">${def.name}</span>${meter(c, def.name)}<span class="pts">${fmt(c.points)} <small>of ${def.weight}</small></span></summary>
<p>${c.reasoning}</p>
${c.quotes.length > 0 ? html`<p class="hint">From the application:</p>${c.quotes.map((q) => html`<blockquote>${q}</blockquote>`)}` : html`<p class="hint">No supporting quote found.</p>`}
<p class="hint">The two reads scored ${c.passScores.join(" and ")} out of 4${split ? ". The average is used, and the explanation is from the lower one" : ""}.${c.capped && " One was reduced to 2 because its quote was not in the application."}</p></details>`;
  };

  return page({
    title: d.full_name,
    user: o.user,
    wide: true,
    body: html`
<p><a href="/admin?tier=${tier}">Back to ${GROUPS.find((g) => g.id === tier)!.label.toLowerCase().replace("a tier", "A tier").replace("b tier", "B tier")}</a></p>
<div class="head"><div><h1>${d.full_name}</h1><p class="contact"><a href="mailto:${d.email}">${d.email}</a>${d.phone && html` <span>${d.phone}</span>`} <span>${d.state}</span>${/^https?:\/\//i.test(d.linkedin) && html` <a href="${d.linkedin}" rel="noopener noreferrer" target="_blank">LinkedIn</a>`}</p>
<p class="hint">Applied ${time(app.submitted_at!)}. Authorized to work in the US: ${d.authorized}.</p></div>
<div class="verdict">${tier !== "none" && badge(tier)}${res && html`<p class="big">${Math.round(res.score)}<small> of 100</small></p>`}</div></div>
${o.saved && html`<p class="notice good" role="status">Saved.</p>`}${errorBox(o.error)}
<div class="cols"><div>
${state && html`<section class="notice warn"><strong>${state}.</strong> ${app.review_mode === "human" ? "The candidate asked that no AI rate this application. Read the answers and set a tier yourself." : evaluation?.error}
${evaluation?.status === "failed" && o.scoringOn && html`<form method="post" action="/admin/candidates/${app.id}/rescore"><button class="button quiet">Try scoring again</button></form>`}</section>`}
${res && html`<section><p class="lead">${res.summary}</p>
${decision?.tier && decision.tier !== res.tier ? html`<p>You moved this candidate to ${TIER_LABEL[decision.tier]}. The rubric suggested ${TIER_LABEL[res.tier]}: ${res.tierReason}</p>` : html`<p>${res.tierReason}</p>`}
${res.flags.length > 0 && html`<div class="notice warn"><strong>Check before deciding</strong><ul>${res.flags.map((f) => html`<li>${f}</li>`)}</ul></div>`}
<h2>Score by criterion</h2>${res.criteria.map(criterion)}
<div class="split">${listOf("Strengths", res.strengths)}${listOf("Concerns", res.concerns)}</div>
${listOf("Ask in the interview", res.interviewQuestions)}
<p class="hint">Scored ${time(evaluation!.finished_at!)} by ${evaluation!.model} with rubric ${evaluation!.rubric_version}. The AI did not see the name, contact details or state. Claims have not been checked with anyone.</p></section>`}
<section><h2>Application</h2>${o.resume && html`<p><a class="button quiet" href="/admin/candidates/${app.id}/resume" target="_blank">Open resume (PDF)</a></p>`}
${SCORED_QUESTIONS.map((q) => html`<h3>${q.label}</h3><p class="hint">${q.prompt}</p><div class="answer">${d.answers[q.key]}</div>`)}</section>
</div>
<aside><section class="panel"><h2>Your decision</h2>
<form method="post" action="/admin/candidates/${app.id}/decision" class="stack">
<div role="radiogroup" aria-label="Next step">${(["connect", "hold", "decline"] as const).map((v) => html`<label class="choice block"><input type="radio" name="outcome" value="${v}" ${decision?.outcome === v && html`checked`}> <span><strong>${OUTCOME[v]}</strong> ${{ connect: "Set up a conversation", hold: "Keep in reserve", decline: "Do not move forward" }[v]}</span></label>`)}</div>
<div class="field"><label for="tier">Tier</label><select id="tier" name="tier"><option value="">${res ? `Keep ${TIER_LABEL[res.tier]} (from rubric)` : "Not set"}</option>${(["A", "B", "NR"] as const).map((t) => html`<option value="${t}" ${decision?.tier === t && html`selected`}>${TIER_LABEL[t]}</option>`)}</select></div>
<div class="field"><label for="note">Private note</label><p class="hint">Required if you change the tier. Write job-related reasons.</p><textarea id="note" name="note" rows="4" maxlength="4000">
${decision?.note}</textarea></div>
<button class="button">Save decision</button></form></section>
${decision?.outcome && decision.outcome !== "hold" && html`<section class="panel"><h2>Tell the candidate</h2>
<p class="hint">They see this when they log in. No email is sent.</p>
<form method="post" action="/admin/candidates/${app.id}/share" class="stack"><input type="hidden" name="outcome" value="${decision.outcome}">
<div class="field"><label for="message">Message</label><textarea id="message" name="message" rows="9" maxlength="4000">
${shared?.outcome === decision.outcome ? shared.message : defaultMessage(app, decision.outcome, o.contactEmail)}</textarea></div>
<button class="button quiet">${shared ? "Replace message" : "Show to candidate"}</button></form></section>`}
${shared && html`<p class="hint">The candidate was told "${OUTCOME[shared.outcome]}" on ${time(shared.created_at)}.</p>`}
${o.decisions.length > 0 && html`<section><h3>History</h3><ol class="history">${o.decisions.map((x) => html`<li>${time(x.created_at)}, ${x.reviewer}: ${x.outcome ? OUTCOME[x.outcome] : "no decision"}${x.tier && `, tier set to ${TIER_LABEL[x.tier]}`}${x.note && html`<br><q>${x.note}</q>`}</li>`)}</ol></section>`}
</aside></div>`,
  });
}

export const rubricPage = (user: User) =>
  page({
    title: "Rubric",
    user,
    body: html`<h1>How candidates are scored</h1>
<p class="lead">Seven criteria, each rated 0 to 4 with a written definition for every score. Points add up to 100.</p>
<p>The AI reads each application twice, separately. The two sets of ratings are averaged. A rating of 3 or 4 counts only if it is backed by a quote that really appears in the application. The points and tier are then calculated by fixed rules, not by the AI.</p>
<table><thead><tr><th>Tier</th><th>Rule</th></tr></thead><tbody>
<tr><td>${badge("A")}</td><td>${TIER_RULES.a.minScore} points or more, sales results at least ${TIER_RULES.a.minResults} of 4, nothing below ${TIER_RULES.a.minEvery}, and enough evidence to be confident</td></tr>
<tr><td>${badge("B")}</td><td>${TIER_RULES.b.minScore} points or more, and sales results at least ${TIER_RULES.b.minResults} of 4</td></tr>
<tr><td>${badge("NR")}</td><td>Everyone else. You still make the final decision</td></tr></tbody></table>
${RUBRIC.map((c) => html`<section class="rub"><h2>${c.name} <small>${c.weight} points</small></h2><p><strong>${c.question}</strong></p>
<ol start="0" class="anchors">${c.anchors.map((a) => html`<li>${a}</li>`)}</ol><p>${c.why}</p>
<p class="hint">Sources: ${c.sources.map((s, i) => html`${i > 0 && "; "}<a href="${SOURCES[s].url}">${SOURCES[s].label}</a>`)}</p></section>`)}
<h2>Never scored</h2><ul>${NOT_SCORED.map((n) => html`<li>${n}</li>`)}</ul>
<h2>What the research does and does not settle</h2>
<p>The studies show which qualities relate to sales performance. They do not prescribe exact weights or cut-offs; those are judgment calls informed by the research, and should be revisited once you see how hires perform. Much of that research used tests and interviews, not resumes, so treat a score as a guide to who to talk to first. Structured interviews are the best single predictor in the 2022 review (validity .42), so ask every finalist the same core questions.</p>
<p class="hint">Rubric version ${RUBRIC_VERSION}</p>`,
  });

type Account = { id: number; username: string; name: string | null; email: string | null };
export const resetPage = (o: { user: User; query: string; found: Account[]; issued?: { username: string; password: string } }) =>
  page({
    title: "Reset a password",
    user: o.user,
    body: html`<div class="narrow"><h1>Reset a candidate's password</h1>
${o.issued
  ? html`<div class="notice good" role="status"><p>Temporary password for <strong>${o.issued.username}</strong>:</p><p><code class="secret">${o.issued.password}</code></p><p>It is shown only once. Send it to the email address on their application and ask them to change it under Account.</p></div>`
  : html`<p>Only reset a password when the request came from the email address on the application.</p>`}
<form method="get" action="/admin/reset" class="stack"><div class="field"><label for="q">Candidate's username or email</label><input id="q" name="q" value="${o.query}" autocapitalize="none" required></div><button class="button">Find</button></form>
${o.query && o.found.length === 0 && html`<p class="empty">No candidate has that username or email.</p>`}
${o.found.map((a) => html`<section class="panel found"><p><strong>${a.name || a.username}</strong><br>Username: ${a.username}<br>Email on application: ${a.email || "none yet"}</p>
<form method="post" action="/admin/reset"><input type="hidden" name="id" value="${a.id}"><button class="button quiet">Issue a temporary password</button></form></section>`)}
</div>`,
  });
