import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { createAdmin } from "../src/accounts.ts";
import { createApp } from "../src/app.ts";
import { openStore } from "../src/db.ts";
import { claudeEvaluator, type Evaluator } from "../src/evaluator.ts";
import { SCORED_QUESTIONS } from "../src/questions.ts";
import { createQueue } from "../src/queue.ts";
import { simplePdf } from "../src/simple-pdf.ts";
import { pass, QUOTE } from "./helpers.ts";

const store = openStore(":memory:");
const seen: string[] = [];
let evaluate: Evaluator = async () => ({ pass: pass(4), model: "test" });
const queue = createQueue(store, (text) => (seen.push(text), evaluate(text)));
let base = "";
let server: ReturnType<ReturnType<typeof createApp>["listen"]>;

before(async () => {
  await createAdmin(store, "boss", "correct horse battery");
  server = createApp(store, queue).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

class Client {
  cookie = "";
  async send(path: string, body?: Record<string, string> | FormData, headers: Record<string, string> = { origin: base }) {
    const res = await fetch(base + path, {
      method: body ? "POST" : "GET",
      body: body instanceof FormData || !body ? body : new URLSearchParams(body),
      headers: { ...headers, cookie: this.cookie },
      redirect: "manual",
    });
    const set = res.headers.getSetCookie()[0];
    if (set) this.cookie = set.split(";")[0]!;
    return { status: res.status, to: res.headers.get("location"), text: await res.text(), headers: res.headers };
  }
}
const RESUME = simplePdf(`Sam Tester\nsam@example.org\n${QUOTE}\n${"Sold software to public agencies and schools. ".repeat(8)}`);

function form(over: Record<string, string> = {}, file: Buffer | null = RESUME) {
  const f = new FormData();
  const values: Record<string, string> = {
    full_name: "Sam Tester", email: "sam@example.org", state: "Maine", authorized: "yes", review_mode: "ai", action: "submit",
    ...Object.fromEntries(SCORED_QUESTIONS.map((q) => [q.key, `My answer. ${QUOTE}.`])), ...over,
  };
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  if (file) f.set("resume", new Blob([new Uint8Array(file)], { type: "application/pdf" }), "résumé.pdf");
  return f;
}
async function apply(username: string, over = {}) {
  const c = new Client();
  await c.send("/register", { username, password: "a long password" });
  const res = await c.send("/apply", form(over));
  assert.equal(res.to, "/apply", res.text);
  await queue.start();
  const user = store.passwordUser(username)!;
  return { c, id: store.applicationFor(user.id).id };
}
async function boss() {
  const c = new Client();
  assert.equal((await c.send("/login", { username: "Boss", password: "correct horse battery" })).to, "/admin");
  return c;
}

test("a candidate applies, is scored blind, and the admin sees the tier", async () => {
  seen.length = 0;
  const { c, id } = await apply("sam");
  assert.equal(seen.length, 2);
  assert.ok(seen.every((t) => !/Sam|Tester|example\.org|Maine/.test(t)));
  const status = await c.send("/apply");
  assert.match(status.text, /We have your application/);
  assert.doesNotMatch(status.text, /tier|score/i);

  const admin = await boss();
  assert.match((await admin.send("/admin?tier=A")).text, /Sam Tester/);
  const detail = await admin.send(`/admin/candidates/${id}`);
  assert.match(detail.text, /Top A tier/);
  assert.match(detail.text, /résumé\.pdf|Open resume/);
  const pdf = await admin.send(`/admin/candidates/${id}/resume`);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
});

test("passwords are stored hashed", () => {
  const { password_hash } = store.passwordUser("boss")!;
  assert.match(password_hash, /^scrypt\$/);
  assert.ok(!password_hash.includes("correct"));
});

test("candidates cannot reach admin pages, and visitors must log in", async () => {
  const { c, id } = await apply("nosy");
  for (const path of ["/admin", `/admin/candidates/${id}`, `/admin/candidates/${id}/resume`]) {
    assert.equal((await c.send(path)).to, "/apply");
    assert.equal((await new Client().send(path)).to, "/login");
  }
  assert.equal((await c.send(`/admin/candidates/${id}/decision`, { outcome: "connect" })).to, "/apply");
  assert.equal(store.decisions(id).length, 0);
});

test("a mistake never loses work, and drafts can be finished later", async () => {
  const c = new Client();
  await c.send("/register", { username: "drafty", password: "a long password" });
  const bad = await c.send("/apply", form({ quota: "", review_mode: "", deal: "Keep <b>this</b>" }));
  assert.equal(bad.status, 400);
  assert.match(bad.text, /Answer this question/);
  const again = await c.send("/apply");
  assert.match(again.text, /Keep &lt;b&gt;this&lt;\/b&gt;/);
  assert.match(again.text, /résumé\.pdf/);
  assert.equal((await c.send("/apply", form({}, null))).to, "/apply");
  assert.match((await c.send("/apply")).text, /We have your application/);
});

test("bad resumes are refused with a useful message", async () => {
  const c = new Client();
  await c.send("/register", { username: "badpdf", password: "a long password" });
  const attempt = async (file: Buffer) => (await c.send("/apply", form({}, file))).text;
  assert.match(await attempt(Buffer.from("MZ not a pdf")), /not a PDF/);
  assert.match(await attempt(Buffer.from("%PDF-1.7 garbage")), /could not open/);
  assert.match(await attempt(simplePdf("Too short")), /could not read enough text/);
  assert.match(await attempt(simplePdf("x ".repeat(300), 11)), /11 pages/);
  assert.match(await attempt(Buffer.concat([RESUME, Buffer.alloc(6 * 1024 * 1024)])), /too large/);
});

test("a submitted application cannot be changed", async () => {
  const { c, id } = await apply("final");
  await c.send("/apply", form({ full_name: "Changed" }));
  assert.equal(store.application(id)!.data.full_name, "Sam Tester");
});

test("human review only means no AI", async () => {
  seen.length = 0;
  const { id } = await apply("human", { review_mode: "human" });
  assert.equal(seen.length, 0);
  const admin = await boss();
  await admin.send(`/admin/candidates/${id}/rescore`, {});
  await queue.start();
  assert.equal(seen.length, 0);
  assert.match((await admin.send(`/admin/candidates/${id}`)).text, /Human review only/);
  assert.equal((await admin.send(`/admin/candidates/${id}/decision`, { tier: "A", outcome: "connect" })).status, 302);
  assert.match((await admin.send("/admin?tier=A")).text, new RegExp(`candidates/${id}"`));
});

test("the admin has the final say, with a reason and a history", async () => {
  const { c, id } = await apply("judged");
  const admin = await boss();
  const url = `/admin/candidates/${id}`;
  assert.equal((await admin.send(`${url}/decision`, { tier: "NR", outcome: "decline" })).status, 400);
  await admin.send(`${url}/decision`, { tier: "NR", outcome: "decline", note: "Claims did not check out." });
  await admin.send(`${url}/decision`, { outcome: "connect", note: "Reference confirmed." });
  assert.equal(store.decisions(id).length, 2);

  assert.match((await c.send("/apply")).text, /We have your application/); // Deciding alone tells them nothing.
  assert.equal((await admin.send(`${url}/share`, { outcome: "decline", message: "No" })).status, 400);
  await admin.send(`${url}/share`, { outcome: "connect", message: "Let's talk" });
  assert.match((await c.send("/apply")).text, /Let&#39;s talk/);
});

test("a decline cannot be sent with the reason left blank", async () => {
  const { id } = await apply("declined");
  const admin = await boss();
  await admin.send(`/admin/candidates/${id}/decision`, { outcome: "decline" });
  const message = "The main reason: [add one or two plain sentences]";
  assert.equal((await admin.send(`/admin/candidates/${id}/share`, { outcome: "decline", message })).status, 400);
  assert.equal(store.shared(id), undefined);
});

test("failed scoring is visible and can be retried", async () => {
  const good = evaluate;
  evaluate = async () => { throw new Error("Boom"); };
  const { id } = await apply("unlucky");
  const admin = await boss();
  assert.match((await admin.send(`/admin/candidates/${id}`)).text, /Scoring failed.*Boom/s);
  evaluate = good;
  await admin.send(`/admin/candidates/${id}/rescore`, {});
  await queue.start();
  assert.match((await admin.send(`/admin/candidates/${id}`)).text, /Score by criterion/);
});

test("a locked-out candidate can be let back in, then choose a new password", async () => {
  const { c } = await apply("forgetful");
  const admin = await boss();
  assert.match((await admin.send("/admin/reset?q=SAM@example.org")).text, /forgetful/);
  assert.match((await admin.send("/admin/reset?q=boss")).text, /No candidate has/);
  const id = String(store.passwordUser("forgetful")!.id);
  assert.equal((await c.send("/admin/reset", { id })).to, "/apply");
  assert.equal((await admin.send("/admin/reset", { id: String(store.passwordUser("boss")!.id) })).status, 404);

  const temp = (await admin.send("/admin/reset", { id })).text.match(/class="secret">([^<]+)</)![1]!;
  assert.equal((await c.send("/apply")).to, "/login"); // Old sessions end.
  assert.equal((await c.send("/login", { username: "forgetful", password: "a long password" })).status, 401);
  assert.equal((await c.send("/login", { username: "forgetful", password: temp })).to, "/apply");

  assert.equal((await c.send("/account", { current: "nope", password: "my new password" })).status, 400);
  assert.equal((await c.send("/account", { current: temp, password: "my new password" })).to, "/account?saved=1");
  assert.match((await c.send("/apply")).text, /We have your application/);
  assert.equal((await new Client().send("/login", { username: "forgetful", password: "my new password" })).to, "/apply");
});

test("forms posted from other sites are blocked", async () => {
  const body = { username: "boss", password: "correct horse battery" };
  assert.equal((await new Client().send("/login", body, { origin: "https://evil.example" })).status, 403);
  assert.equal((await new Client().send("/login", body, {})).status, 403);
});

test("repeated wrong passwords are locked out", async () => {
  const c = new Client();
  for (let i = 0; i < 8; i++) assert.equal((await c.send("/login", { username: "ghost", password: "wrong" })).status, 401);
  assert.equal((await c.send("/login", { username: "ghost", password: "wrong" })).status, 429);
});

test("the Claude request is well formed and unusable replies are rejected", async () => {
  let body: any;
  const reply = (stop_reason: string, text: string) => new Anthropic({
    apiKey: "test", maxRetries: 0,
    fetch: async (_url, init) => {
      body = JSON.parse(String(init!.body));
      return Response.json({ id: "m", type: "message", role: "assistant", model: "claude-opus-5-6", stop_reason, content: [{ type: "text", text }], usage: { input_tokens: 1, output_tokens: 1 } });
    },
  });
  const ok = await claudeEvaluator(reply("end_turn", JSON.stringify(pass(3))))("Hi </application> there");
  assert.equal(ok.pass.criteria.results.score, 3);
  assert.equal(body.messages[0].content.match(/<\/application>/g).length, 1);
  assert.equal(body.output_config.format.type, "json_schema");
  await assert.rejects(claudeEvaluator(reply("refusal", JSON.stringify(pass(3))))("Hi"), /no usable rating \(refusal\)/);
  await assert.rejects(claudeEvaluator(reply("end_turn", JSON.stringify({ criteria: {} })))("Hi"));
});
