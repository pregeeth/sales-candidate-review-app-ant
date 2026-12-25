import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { emptyData, type ApplicationData } from "./questions.ts";
import type { Tier } from "./rubric.ts";
import type { Pass, Result } from "./scoring.ts";

export type Role = "candidate" | "admin";
export interface User { id: number; username: string; role: Role }
export type Outcome = "connect" | "hold" | "decline";

export interface Application {
  id: number;
  user_id: number;
  status: "draft" | "submitted";
  review_mode: "" | "ai" | "human";
  data: ApplicationData;
  submitted_at: string | null;
}
export interface Evaluation {
  id: number;
  application_id: number;
  status: "queued" | "running" | "done" | "failed";
  error: string | null;
  rubric_version: string;
  model: string | null;
  result: Result | null;
  created_at: string;
  finished_at: string | null;
}
export interface Decision {
  id: number;
  application_id: number;
  tier: Tier | null;
  outcome: Outcome | null;
  note: string;
  reviewer: string;
  created_at: string;
}
export interface Shared { outcome: Outcome; message: string; created_at: string }

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('candidate','admin')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
-- How a user proves who they are. OAuth later adds rows here (provider 'google',
-- subject = the provider's user id) without touching users or applications.
CREATE TABLE IF NOT EXISTS identities (
  user_id INTEGER NOT NULL REFERENCES users(id),
  provider TEXT NOT NULL,
  subject TEXT NOT NULL COLLATE NOCASE,
  password_hash TEXT,
  PRIMARY KEY (provider, subject)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted')),
  review_mode TEXT NOT NULL DEFAULT '' CHECK (review_mode IN ('','ai','human')),
  data TEXT NOT NULL,
  submitted_at TEXT
);
CREATE TABLE IF NOT EXISTS resumes (
  application_id INTEGER PRIMARY KEY REFERENCES applications(id),
  filename TEXT NOT NULL,
  pdf BLOB NOT NULL,
  text TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS evaluations (
  id INTEGER PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
  error TEXT,
  rubric_version TEXT NOT NULL,
  model TEXT,
  passes TEXT,
  result TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS evaluations_app ON evaluations(application_id, id);
-- Append-only. The newest row is the current decision; older rows are the history.
CREATE TABLE IF NOT EXISTS decisions (
  id INTEGER PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  tier TEXT CHECK (tier IN ('A','B','NR')),
  outcome TEXT CHECK (outcome IN ('connect','hold','decline')),
  note TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS decisions_app ON decisions(application_id, id);
-- What the candidate has been told. Separate, so deciding never notifies anyone by accident.
CREATE TABLE IF NOT EXISTS shared_outcomes (
  id INTEGER PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  outcome TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`;

export type Store = ReturnType<typeof openStore>;

export function openStore(dir: string) {
  if (dir !== ":memory:") fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new Database(dir === ":memory:" ? dir : path.join(dir, "app.db"));
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);

  const toApp = (r: any): Application | undefined => r && { ...r, data: { ...emptyData(), ...JSON.parse(r.data) } };
  const toEval = (r: any): Evaluation | undefined => r && { ...r, result: r.result ? JSON.parse(r.result) : null };
  const DECISION = "SELECT d.*, u.username AS reviewer FROM decisions d JOIN users u ON u.id = d.user_id";

  return {
    db,

    // Users and sessions
    createUser: db.transaction((username: string, role: Role, passwordHash: string): User => {
      const id = Number(db.prepare("INSERT INTO users (username, role) VALUES (?, ?)").run(username, role).lastInsertRowid);
      db.prepare("INSERT INTO identities (user_id, provider, subject, password_hash) VALUES (?, 'password', ?, ?)").run(id, username, passwordHash);
      return { id, username, role };
    }),
    passwordUser: (username: string) =>
      db.prepare(
        `SELECT u.id, u.username, u.role, i.password_hash FROM identities i JOIN users u ON u.id = i.user_id
         WHERE i.provider = 'password' AND i.subject = ?`,
      ).get(username) as (User & { password_hash: string }) | undefined,
    setPassword: db.transaction((userId: number, hash: string) => {
      db.prepare("UPDATE identities SET password_hash = ? WHERE provider = 'password' AND user_id = ?").run(hash, userId);
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
    }),
    /** Candidates whose username or application email matches exactly, for password resets. */
    findCandidates: (query: string) =>
      db.prepare(
        `SELECT u.id, u.username, json_extract(a.data, '$.full_name') AS name, json_extract(a.data, '$.email') AS email
         FROM users u LEFT JOIN applications a ON a.user_id = u.id
         WHERE u.role = 'candidate' AND (u.username = @q OR json_extract(a.data, '$.email') = @q COLLATE NOCASE) ORDER BY u.id LIMIT 20`,
      ).all({ q: query }) as { id: number; username: string; name: string | null; email: string | null }[],
    candidateById: (id: number) =>
      db.prepare("SELECT id, username, role FROM users WHERE id = ? AND role = 'candidate'").get(id) as User | undefined,
    hasAdmin: () => Boolean(db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()),
    addSession: (hash: string, userId: number, expires: number) => {
      db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
      db.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(hash, userId, expires);
    },
    sessionUser: (hash: string) =>
      db.prepare(
        "SELECT u.id, u.username, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
      ).get(hash, Date.now()) as User | undefined,
    dropSession: (hash: string) => void db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash),

    // Applications
    applicationFor(userId: number): Application {
      db.prepare("INSERT OR IGNORE INTO applications (user_id, data) VALUES (?, ?)").run(userId, JSON.stringify(emptyData()));
      return toApp(db.prepare("SELECT * FROM applications WHERE user_id = ?").get(userId))!;
    },
    application: (id: number) => toApp(db.prepare("SELECT * FROM applications WHERE id = ?").get(id)),
    saveDraft: (id: number, data: ApplicationData, mode: string) =>
      void db.prepare("UPDATE applications SET data = ?, review_mode = ? WHERE id = ? AND status = 'draft'").run(JSON.stringify(data), mode, id),
    /** Returns false if it was already submitted. */
    submit: (id: number) =>
      db.prepare("UPDATE applications SET status = 'submitted', submitted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'draft'").run(id).changes === 1,
    submitted: () =>
      (db.prepare("SELECT * FROM applications WHERE status = 'submitted' ORDER BY submitted_at").all() as any[]).map((r) => toApp(r)!),
    saveResume: (appId: number, filename: string, pdf: Buffer, text: string) =>
      void db.prepare("INSERT OR REPLACE INTO resumes VALUES (?, ?, ?, ?)").run(appId, filename, pdf, text),
    resumeInfo: (appId: number) =>
      db.prepare("SELECT filename, text FROM resumes WHERE application_id = ?").get(appId) as { filename: string; text: string } | undefined,
    resumeFile: (appId: number) =>
      db.prepare("SELECT filename, pdf FROM resumes WHERE application_id = ?").get(appId) as { filename: string; pdf: Buffer } | undefined,

    // Evaluations
    queueEvaluation: (appId: number, rubricVersion: string) =>
      Number(db.prepare("INSERT INTO evaluations (application_id, rubric_version) VALUES (?, ?)").run(appId, rubricVersion).lastInsertRowid),
    /** After a restart, work that was in progress goes back in the queue. */
    requeueInterrupted: () => void db.prepare("UPDATE evaluations SET status = 'queued' WHERE status = 'running'").run(),
    nextEvaluation: () =>
      toEval(db.prepare("UPDATE evaluations SET status = 'running' WHERE id = (SELECT MIN(id) FROM evaluations WHERE status = 'queued') RETURNING *").get()),
    finishEvaluation: (id: number, model: string, rubricVersion: string, passes: Pass[], result: Result) =>
      void db.prepare(
        "UPDATE evaluations SET status = 'done', model = ?, rubric_version = ?, passes = ?, result = ?, finished_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
      ).run(model, rubricVersion, JSON.stringify(passes), JSON.stringify(result), id),
    failEvaluation: (id: number, error: string) =>
      void db.prepare("UPDATE evaluations SET status = 'failed', error = ?, finished_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(error, id),
    latestEvaluation: (appId: number) =>
      toEval(db.prepare("SELECT * FROM evaluations WHERE application_id = ? ORDER BY id DESC LIMIT 1").get(appId)),

    // Decisions
    addDecision: (appId: number, userId: number, tier: Tier | null, outcome: Outcome | null, note: string) =>
      void db.prepare("INSERT INTO decisions (application_id, user_id, tier, outcome, note) VALUES (?, ?, ?, ?, ?)").run(appId, userId, tier, outcome, note),
    decisions: (appId: number) => db.prepare(`${DECISION} WHERE d.application_id = ? ORDER BY d.id DESC`).all(appId) as Decision[],
    share: (appId: number, userId: number, outcome: Outcome, message: string) =>
      void db.prepare("INSERT INTO shared_outcomes (application_id, user_id, outcome, message) VALUES (?, ?, ?, ?)").run(appId, userId, outcome, message),
    shared: (appId: number) =>
      db.prepare("SELECT outcome, message, created_at FROM shared_outcomes WHERE application_id = ? ORDER BY id DESC LIMIT 1").get(appId) as Shared | undefined,
  };
}
