import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { randomBytes } from "node:crypto";
import path from "node:path";
import * as auth from "./auth.ts";
import { config } from "./config.ts";
import type { Outcome, Store, User } from "./db.ts";
import { MAX_PDF_BYTES, readResume, ResumeError } from "./pdf.ts";
import { emptyData, SCORED_QUESTIONS, validate } from "./questions.ts";
import type { Queue } from "./queue.ts";
import type { Tier } from "./rubric.ts";
import * as admin from "./views/admin.ts";
import * as pub from "./views/public.ts";
import { html } from "./views/html.ts";
import { page } from "./views/layout.ts";

const root = path.join(import.meta.dirname, "..");
const HOUR = 60 * 60 * 1000;

export function createApp(store: Store, queue: Queue) {
  const app = express();
  app.set("trust proxy", config.trustProxy);
  app.disable("x-powered-by");

  app.use((_req, res, next) => {
    res.set({
      "Content-Security-Policy": "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
    });
    if (config.secureCookies) res.set("Strict-Transport-Security", "max-age=31536000");
    next();
  });
  app.get("/healthz", (_req, res) => void res.send("ok"));
  app.use(express.static(path.join(root, "public")));
  app.use("/fonts", express.static(path.join(root, "node_modules/@fontsource-variable/figtree/files"), { maxAge: "30d" }));
  app.use((_req, res, next) => (res.set("Cache-Control", "no-store"), next()));
  app.use(auth.sameOrigin, auth.loadUser(store), express.urlencoded({ extended: false, limit: "100kb" }));

  const str = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");
  const me = (res: Response) => res.locals.user as User;
  const homeFor = (u: User) => (u.role === "admin" ? "/admin" : "/apply");

  // ---- Public ----
  app.get("/", (_req, res) => void res.send(pub.home(res.locals.user)));

  const signups = auth.limiter(20, HOUR);
  const failures = auth.limiter(8, HOUR / 4);
  const ipFailures = auth.limiter(50, HOUR / 4);

  app.get(["/login", "/register"], (req, res) => {
    if (res.locals.user) return res.redirect(homeFor(res.locals.user));
    res.send(pub.authForm(req.path === "/login" ? "login" : "register"));
  });

  app.post("/register", async (req, res) => {
    const username = str(req.body.username);
    const password = typeof req.body.password === "string" ? req.body.password : "";
    const fail = (error: string, status = 400) => void res.status(status).send(pub.authForm("register", { error, username }));
    if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) return fail("Choose a username with 3 to 40 letters, numbers, dots, dashes or underscores.");
    if (password.length < auth.MIN_PASSWORD || password.length > 200) return fail(`Choose a password with ${auth.MIN_PASSWORD} to 200 characters.`);
    if (signups.blocked(req.ip!)) return fail("Too many new accounts from your network. Try again in an hour.", 429);
    signups.hit(req.ip!);
    const hash = await auth.hashPassword(password);
    let user: User;
    try {
      user = store.createUser(username, "candidate", hash);
    } catch (err) {
      if ((err as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE") return fail("That username is taken. Choose another.", 409);
      throw err;
    }
    auth.startSession(store, res, user.id);
    res.redirect("/apply");
  });

  app.post("/login", async (req, res) => {
    const username = str(req.body.username);
    const password = typeof req.body.password === "string" ? req.body.password.slice(0, 200) : "";
    const key = `${req.ip} ${username.toLowerCase()}`;
    const fail = (error: string, status: number) => void res.status(status).send(pub.authForm("login", { error, username }));
    if (failures.blocked(key) || ipFailures.blocked(req.ip!)) return fail("Too many attempts. Wait 15 minutes and try again.", 429);
    // Counted before the slow check, so parallel guesses cannot slip past the limit.
    failures.hit(key);
    ipFailures.hit(req.ip!);
    const user = await auth.verifyLogin(store, username, password);
    if (!user) return fail("That username and password do not match.", 401);
    failures.clear(key);
    auth.startSession(store, res, user.id);
    res.redirect(homeFor(user));
  });

  app.post("/logout", (req, res) => {
    auth.endSession(store, req, res);
    res.redirect("/");
  });

  const signedIn = (_req: Request, res: Response, next: NextFunction) => (res.locals.user ? next() : res.redirect("/login"));
  app.get("/account", signedIn, (req, res) => void res.send(pub.accountPage(me(res), { saved: req.query.saved === "1" })));
  app.post("/account", signedIn, async (req, res) => {
    const user = me(res);
    const text = (v: unknown) => (typeof v === "string" ? v : "");
    const [current, password] = [text(req.body.current).slice(0, 200), text(req.body.password)];
    const fail = (error: string, status = 400) => void res.status(status).send(pub.accountPage(user, { error }));
    if (password.length < auth.MIN_PASSWORD || password.length > 200) return fail(`Choose a new password with ${auth.MIN_PASSWORD} to 200 characters.`);
    const key = `account ${user.id}`;
    if (failures.blocked(key)) return fail("Too many attempts. Wait 15 minutes and try again.", 429);
    failures.hit(key);
    if (!(await auth.verifyLogin(store, user.username, current))) return fail("Your current password is not right.");
    failures.clear(key);
    store.setPassword(user.id, await auth.hashPassword(password)); // Also ends every session, so start a new one here.
    auth.startSession(store, res, user.id);
    res.redirect("/account?saved=1");
  });

  // ---- Candidate ----
  const candidate = auth.requireRole("candidate");
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PDF_BYTES, files: 1, fields: 30, fieldSize: 40_000 },
  }).single("resume");
  const uploads = auth.limiter(30, HOUR);

  app.get("/apply", candidate, (req, res) => {
    const application = store.applicationFor(me(res).id);
    if (application.status === "submitted")
      return void res.send(pub.statusPage({ user: me(res), app: application, shared: store.shared(application.id) }));
    res.send(pub.applyForm({ user: me(res), app: application, resume: store.resumeInfo(application.id)?.filename, saved: req.query.saved === "1" }));
  });

  app.post("/apply", candidate, (req, res, next) => {
    upload(req, res, (err: unknown) => {
      if (!err) return next();
      if (!(err instanceof multer.MulterError)) return next(err);
      const tooBig = err.code === "LIMIT_FILE_SIZE";
      res.status(400).send(message(me(res), tooBig ? "That file is too large" : "We could not read that form", tooBig ? "Resumes can be up to 5 MB. Go back in your browser to keep your answers, then choose a smaller PDF." : "Go back in your browser and try again."));
    });
  }, async (req, res) => {
    const user = me(res);
    const application = store.applicationFor(user.id);
    if (application.status === "submitted") return res.redirect("/apply");

    const data = emptyData();
    for (const k of ["full_name", "email", "phone", "state", "linkedin"] as const) data[k] = str(req.body[k]).slice(0, 200);
    if (req.body.authorized === "yes" || req.body.authorized === "no") data.authorized = req.body.authorized;
    for (const q of SCORED_QUESTIONS) data.answers[q.key] = str(req.body[q.key]);
    const mode = req.body.review_mode === "ai" || req.body.review_mode === "human" ? req.body.review_mode : "";
    store.saveDraft(application.id, data, mode); // Save first, so a mistake never loses work.

    let resumeError = "";
    if (req.file) {
      if (uploads.blocked(String(user.id))) resumeError = "Too many uploads. Wait an hour and try again.";
      else {
        uploads.hit(String(user.id));
        try {
          const text = await readResume(req.file.buffer);
          const name = path.basename(Buffer.from(req.file.originalname, "latin1").toString("utf8")).replace(/[\p{C}"\\]/gu, "").slice(-120) || "resume.pdf";
          // Reading takes a moment; make sure the application was not submitted meanwhile.
          if (store.application(application.id)?.status !== "draft") return res.redirect("/apply");
          store.saveResume(application.id, name, req.file.buffer, text);
        } catch (err) {
          if (!(err instanceof ResumeError)) throw err;
          resumeError = err.message;
        }
      }
    }

    const resume = store.resumeInfo(application.id)?.filename;
    const submitting = req.body.action === "submit";
    const errors = submitting ? validate(data, Boolean(resume), mode) : {};
    if (resumeError) errors.resume = resumeError;
    if (Object.keys(errors).length) {
      return void res.status(400).send(pub.applyForm({ user, app: store.applicationFor(user.id), resume, errors, saved: submitting ? false : undefined }));
    }
    if (!submitting) return res.redirect("/apply?saved=1");
    if (store.submit(application.id) && mode === "ai") void queue.add(application.id);
    res.redirect("/apply");
  });

  // ---- Admin ----
  const router = express.Router();
  app.use("/admin", auth.requireRole("admin"), router);

  const toRow = (application: NonNullable<ReturnType<Store["application"]>>): admin.Row => {
    const evaluation = store.latestEvaluation(application.id);
    const decision = store.decisions(application.id)[0];
    return {
      app: application, evaluation, decision,
      shared: store.shared(application.id),
      tier: decision?.tier ?? evaluation?.result?.tier ?? "none",
    };
  };
  const findRow = (req: Request<{ id: string }>) => {
    const application = store.application(Number(req.params.id));
    return application?.status === "submitted" ? toRow(application) : undefined;
  };
  const notFound = (res: Response) => void res.status(404).send(message(res.locals.user, "Page not found", "Check the address, or go back to the start."));

  router.get("/", (req, res) => {
    const rows = store.submitted().map(toRow).sort((a, b) => (b.evaluation?.result?.score ?? -1) - (a.evaluation?.result?.score ?? -1));
    const group = admin.GROUPS.find((g) => g.id === req.query.tier)?.id ?? admin.GROUPS.find((g) => rows.some((r) => r.tier === g.id))?.id ?? "A";
    res.send(admin.dashboard({ user: me(res), rows, group, scoringOn: queue.enabled }));
  });
  router.get("/rubric", (_req, res) => void res.send(admin.rubricPage(me(res))));

  router.get("/reset", (req, res) => {
    const query = str(req.query.q);
    res.send(admin.resetPage({ user: me(res), query, found: query ? store.findCandidates(query) : [] }));
  });
  router.post("/reset", async (req, res) => {
    const target = store.candidateById(Number(req.body.id));
    if (!target) return notFound(res);
    const password = randomBytes(12).toString("base64url");
    store.setPassword(target.id, await auth.hashPassword(password));
    res.send(admin.resetPage({ user: me(res), query: "", found: [], issued: { username: target.username, password } }));
  });

  const showCandidate = (res: Response, row: admin.Row, extra: { error?: string; saved?: boolean } = {}) =>
    void res.status(extra.error ? 400 : 200).send(admin.candidate({
      user: me(res), row, decisions: store.decisions(row.app.id), resume: store.resumeInfo(row.app.id)?.filename,
      scoringOn: queue.enabled, contactEmail: config.contactEmail, ...extra,
    }));

  router.get("/candidates/:id", (req, res) => {
    const row = findRow(req);
    if (!row) return notFound(res);
    showCandidate(res, row, { saved: req.query.saved === "1" });
  });
  router.get("/candidates/:id/resume", (req, res) => {
    const row = findRow(req);
    const file = row && store.resumeFile(row.app.id);
    if (!file) return notFound(res);
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.filename)}` }).send(file.pdf);
  });
  router.post("/candidates/:id/decision", (req, res) => {
    const row = findRow(req);
    if (!row) return notFound(res);
    const tier = (["A", "B", "NR"] as Tier[]).find((t) => t === req.body.tier) ?? null;
    const outcome = (["connect", "hold", "decline"] as Outcome[]).find((x) => x === req.body.outcome) ?? null;
    const note = str(req.body.note).slice(0, 4000);
    if (!tier && !outcome) return showCandidate(res, row, { error: "Choose a next step or a tier before saving." });
    const suggested = row.evaluation?.result?.tier;
    if (tier && suggested && tier !== suggested && !note) return showCandidate(res, row, { error: "Add a note saying why you are changing the tier." });
    store.addDecision(row.app.id, me(res).id, tier, outcome, note);
    res.redirect(`/admin/candidates/${row.app.id}?saved=1`);
  });
  router.post("/candidates/:id/share", (req, res) => {
    const row = findRow(req);
    if (!row) return notFound(res);
    const text = str(req.body.message).slice(0, 4000);
    const outcome = row.decision?.outcome;
    if (!outcome || outcome === "hold" || outcome !== req.body.outcome) return showCandidate(res, row, { error: "Your decision changed. Check the message and share again." });
    if (!text) return showCandidate(res, row, { error: "Write a message before sharing." });
    if (text.includes("[add one or two plain sentences]")) return showCandidate(res, row, { error: "Fill in the main reason before sharing." });
    store.share(row.app.id, me(res).id, outcome, text);
    res.redirect(`/admin/candidates/${row.app.id}?saved=1`);
  });
  router.post("/candidates/:id/rescore", (req, res) => {
    const row = findRow(req);
    if (!row) return notFound(res);
    if (row.app.review_mode === "ai" && row.evaluation?.status === "failed") void queue.add(row.app.id);
    res.redirect(`/admin/candidates/${row.app.id}`);
  });

  app.use((_req, res) => notFound(res));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = (err as { status?: number }).status ?? 500;
    if (status >= 500) console.error(err);
    if (res.headersSent) return void res.end();
    res.status(status).send(message(res.locals.user, "Something went wrong", "Go back and try again. If it keeps happening, let us know."));
  });
  return app;
}

const message = (user: User | undefined, title: string, text: string) =>
  page({ title, user, body: html`<div class="narrow"><h1>${title}</h1><p>${text}</p><p><a href="/">Go to the home page</a></p></div>` });
