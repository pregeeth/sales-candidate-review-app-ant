import { config } from "../config.ts";
import type { Application, Outcome, Shared, User } from "../db.ts";
import { MAX_ANSWER, SCORED_QUESTIONS, STATES, type ApplicationData } from "../questions.ts";
import { RUBRIC } from "../rubric.ts";
import { MIN_PASSWORD } from "../auth.ts";
import { html, time } from "./html.ts";
import { errorBox, page } from "./layout.ts";

const contact = () => config.contactEmail && html`<a href="mailto:${config.contactEmail}">${config.contactEmail}</a>`;

export const home = (user?: User) =>
  page({
    title: "Sales roles",
    user,
    body: html`
<section class="hero">
  <h1>Help school counselors reach the students who need them</h1>
  <p class="lead">StoryBridge gives K-8 districts personalized Tier 2 social emotional learning content, and gives counselors back time to use it. We are a small, pre-revenue team hiring our first two to three salespeople to sell to districts nationwide.</p>
  <p><a class="button" href="${user ? "/apply" : "/register"}">${user ? "Go to my application" : "Start an application"}</a></p>
  ${config.payRange && html`<p><strong>Pay:</strong> ${config.payRange}</p>`}
</section>
<section class="split">
  <div><h2>What we look for</h2>
    <ul class="plain">${RUBRIC.map((c) => html`<li>${c.name}</li>`)}</ul>
    <p>We do not score years of experience, degrees or past employers' names.</p></div>
  <div><h2>What you will need</h2>
    <ul><li>Your resume as a PDF</li><li>Your sales targets and results for recent years</li><li>30 to 45 minutes for seven short written answers. You can save and come back.</li></ul></div>
</section>`,
  });

export const authForm = (kind: "login" | "register", o: { error?: string; username?: string } = {}) => {
  const reg = kind === "register";
  return page({
    title: reg ? "Create an account" : "Log in",
    body: html`<div class="narrow">
<h1>${reg ? "Create an account" : "Log in"}</h1>
${reg && html`<p>You will use this to save your application and check on it later.</p>`}
${errorBox(o.error)}
<form method="post" action="/${kind}" class="stack">
  <div class="field"><label for="username">Username</label>
    ${reg && html`<p class="hint" id="uh">3 to 40 letters, numbers, dots, dashes or underscores.</p>`}
    <input id="username" name="username" value="${o.username}" autocomplete="username" autocapitalize="none" required ${reg && html`aria-describedby="uh"`}></div>
  <div class="field"><label for="password">Password</label>
    ${reg && html`<p class="hint" id="ph">At least ${MIN_PASSWORD} characters. Keep it safe: only our team can reset it.</p>`}
    <input id="password" name="password" type="password" autocomplete="${reg ? "new-password" : "current-password"}" required ${reg && html`minlength="${MIN_PASSWORD}" aria-describedby="ph"`}></div>
  <button class="button">${reg ? "Create account" : "Log in"}</button>
</form>
<p>${reg ? html`Already have an account? <a href="/login">Log in</a>` : html`New here? <a href="/register">Create an account</a>`}</p>
${!reg && config.contactEmail && html`<p>Forgot your password? Write to ${contact()} from the email address on your application.</p>`}
</div>`,
  });
};

export const accountPage = (user: User, o: { error?: string; saved?: boolean } = {}) =>
  page({
    title: "Account",
    user,
    body: html`<div class="narrow"><h1>Change your password</h1><p>You are logged in as <strong>${user.username}</strong>.</p>
${o.saved && html`<p class="notice good" role="status">Password changed. Other devices have been logged out.</p>`}${errorBox(o.error)}
<form method="post" action="/account" class="stack">
  <div class="field"><label for="current">Current password</label><input id="current" name="current" type="password" autocomplete="current-password" required></div>
  <div class="field"><label for="password">New password</label><p class="hint" id="ph">At least ${MIN_PASSWORD} characters.</p><input id="password" name="password" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD}" aria-describedby="ph" required></div>
  <button class="button">Change password</button>
</form></div>`,
  });

export function applyForm(o: { user: User; app: Application; resume?: string; errors?: Record<string, string>; saved?: boolean }) {
  const d = o.app.data;
  const errors = o.errors ?? {};
  const err = (k: string) => errors[k] && html`<p class="err" id="${k}-err">${errors[k]}</p>`;
  const invalid = (k: string) => errors[k] && html`aria-invalid="true" aria-describedby="${k}-err"`;
  const input = (k: keyof ApplicationData, label: string, attrs = html``, hint = "") => html`
    <div class="field"><label for="${k}">${label}</label>${hint && html`<p class="hint">${hint}</p>`}
    <input id="${k}" name="${k}" value="${d[k] as string}" maxlength="200" ${attrs} ${invalid(k)}>${err(k)}</div>`;
  const labels: Record<string, string> = {
    full_name: "Full name", email: "Email", state: "Where you live", linkedin: "LinkedIn", authorized: "Work authorization",
    resume: "Resume", review_mode: "How your application is reviewed",
    ...Object.fromEntries(SCORED_QUESTIONS.map((q) => [q.key, q.label])),
  };
  const keys = Object.keys(errors);

  return page({
    title: "Your application",
    user: o.user,
    body: html`
<h1>Your application</h1>
${o.saved && html`<p class="notice good" role="status">Draft saved. You can leave and come back to finish.</p>`}
${keys.length > 0 && html`<div class="notice bad" role="alert"><strong>${o.saved === false ? "Not submitted yet." : ""} Your work is saved. Please fix:</strong>
  <ul>${keys.map((k) => html`<li><a href="#${k}">${labels[k] ?? k}</a>: ${errors[k]}</li>`)}</ul></div>`}
<form method="post" action="/apply" enctype="multipart/form-data" class="stack" novalidate>
  <fieldset><legend>About you</legend>
    <p class="hint">These details are used only to contact you. They are not scored and are not sent to our AI tool.</p>
    <div class="grid2">
    ${input("full_name", "Full name", html`autocomplete="name"`)}
    ${input("email", "Email", html`type="email" autocomplete="email"`)}
    ${input("phone", "Phone (optional)", html`type="tel" autocomplete="tel"`)}
    <div class="field"><label for="state">State where you live</label>
      <select id="state" name="state" ${invalid("state")}><option value="">Choose</option>${STATES.map((s) => html`<option ${s === d.state && html`selected`}>${s}</option>`)}</select>${err("state")}</div>
    ${input("linkedin", "LinkedIn link (optional)", html`type="url" placeholder="https://"`)}
    <div class="field" id="authorized" role="radiogroup" aria-labelledby="auth-l"><span class="label" id="auth-l">Are you legally authorized to work in the United States?</span>
      <div class="inline">${(["yes", "no"] as const).map((v) => html`<label class="choice"><input type="radio" name="authorized" value="${v}" ${d.authorized === v && html`checked`}> ${v === "yes" ? "Yes" : "No"}</label>`)}</div>${err("authorized")}</div>
    </div>
  </fieldset>
  <fieldset><legend>Resume</legend>
    <div class="field"><label for="resume">${o.resume ? "Replace your resume" : "Upload your resume"}</label>
      <p class="hint">PDF with selectable text, up to 5 MB and 10 pages.</p>
      ${o.resume && html`<p class="file">Saved: <strong>${o.resume}</strong></p>`}
      <input id="resume" name="resume" type="file" accept="application/pdf,.pdf" ${invalid("resume")}>${err("resume")}</div>
  </fieldset>
  <fieldset><legend>Your experience and approach</legend>
    <p>Be specific and use your own words. We care about substance, not polish, and we will ask finalists about these answers in conversation. Up to ${MAX_ANSWER} characters each; most good answers need far fewer.</p>
    ${SCORED_QUESTIONS.map((q) => html`<div class="field"><label for="${q.key}">${q.label}</label>
      <p class="prompt" id="${q.key}-p">${q.prompt}</p>${q.hint && html`<p class="hint">${q.hint}</p>`}
      <textarea id="${q.key}" name="${q.key}" rows="7" data-max="${MAX_ANSWER}" ${errors[q.key] ? html`aria-invalid="true" aria-describedby="${q.key}-p ${q.key}-err"` : html`aria-describedby="${q.key}-p"`}>
${d.answers[q.key]}</textarea>${err(q.key)}</div>`)}
  </fieldset>
  <fieldset id="review_mode"><legend>How your application is reviewed</legend>
    <p>We use an AI tool (Claude, made by Anthropic) to help prioritize applications. It reads your answers and resume text, after we remove your name and contact details, and rates them on: ${RUBRIC.map((c) => c.name.toLowerCase()).join("; ")}. It suggests who we should talk to first. <strong>A person makes every decision.</strong></p>
    <label class="choice block"><input type="radio" name="review_mode" value="ai" ${o.app.review_mode === "ai" && html`checked`}> <span><strong>AI-assisted review.</strong> The AI rates my application, then a person decides.</span></label>
    <label class="choice block"><input type="radio" name="review_mode" value="human" ${o.app.review_mode === "human" && html`checked`}> <span><strong>Human review only.</strong> No AI rates my application. Choosing this does not count against me.</span></label>
    ${err("review_mode")}
    ${config.contactEmail && html`<p class="hint">Need an accommodation, or want to correct something later? Write to ${contact()}.</p>`}
  </fieldset>
  <div class="actions"><button class="button" name="action" value="submit">Submit application</button><button class="button quiet" name="action" value="save">Save draft</button></div>
  <p class="hint">You cannot edit your application after you submit it.</p>
</form>`,
  });
}

const STATUS: Record<Outcome, string> = {
  connect: "We would like to talk with you",
  hold: "Still under consideration",
  decline: "We are not moving forward",
};

export const statusPage = (o: { user: User; app: Application; shared?: Shared }) =>
  page({
    title: "Application status",
    user: o.user,
    body: html`<div class="narrow">
<p class="hint">Submitted ${time(o.app.submitted_at!)}</p>
<h1>${o.shared ? STATUS[o.shared.outcome] : "We have your application"}</h1>
${o.shared
  ? html`<div class="letter">${o.shared.message}</div><p class="hint">Sent ${time(o.shared.created_at)}</p>`
  : html`<p>${o.app.review_mode === "human" ? "A person will read it. As you asked, no AI will rate it." : "It is being reviewed. A person makes the final decision."} Check back here for an update.</p>`}
${config.contactEmail && html`<p>Questions, corrections or an accommodation request? Write to ${contact()}.</p>`}
</div>`,
  });
