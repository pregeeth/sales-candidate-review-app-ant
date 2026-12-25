import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { config } from "./config.ts";
import type { Role, Store, User } from "./db.ts";

const COOKIE = "sid";
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
export const MIN_PASSWORD = 10;

const derive = (password: string, salt: Buffer, N: number) =>
  new Promise<Buffer>((resolve, reject) => {
    const opts: ScryptOptions = { N, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
    scrypt(password.normalize("NFKC"), salt, 32, opts, (err, key) => (err ? reject(err) : resolve(key)));
  });

export async function hashPassword(password: string): Promise<string> {
  const N = 2 ** 17;
  const salt = randomBytes(16);
  return `scrypt$${N}$${salt.toString("base64")}$${(await derive(password, salt, N)).toString("base64")}`;
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [, n, salt, key] = stored.split("$");
  const expected = Buffer.from(key!, "base64");
  return timingSafeEqual(await derive(password, Buffer.from(salt!, "base64"), Number(n)), expected);
}

// Checked when the username is unknown, so response time does not reveal which usernames exist.
let dummy: Promise<string> | undefined;

/** The one place passwords are verified. An OAuth callback would replace this and then call startSession. */
export async function verifyLogin(store: Store, username: string, password: string): Promise<User | null> {
  const row = store.passwordUser(username);
  dummy ??= hashPassword(randomBytes(16).toString("hex"));
  const ok = await checkPassword(password, row?.password_hash ?? (await dummy));
  return ok && row ? { id: row.id, username: row.username, role: row.role } : null;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const cookieOpts = () => ({ httpOnly: true, sameSite: "lax" as const, secure: config.secureCookies, path: "/" });
const readToken = (req: Request) =>
  req.headers.cookie?.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);

export function startSession(store: Store, res: Response, userId: number) {
  const token = randomBytes(32).toString("base64url");
  store.addSession(sha(token), userId, Date.now() + SESSION_MS);
  res.cookie(COOKIE, token, { ...cookieOpts(), maxAge: SESSION_MS });
}
export function endSession(store: Store, req: Request, res: Response) {
  const token = readToken(req);
  if (token) store.dropSession(sha(token));
  res.clearCookie(COOKIE, cookieOpts());
}

export const loadUser = (store: Store) => (req: Request, res: Response, next: NextFunction) => {
  const token = readToken(req);
  res.locals.user = token ? store.sessionUser(sha(token)) : undefined;
  next();
};
export const requireRole = (role: Role) => (_req: Request, res: Response, next: NextFunction) => {
  const user = res.locals.user as User | undefined;
  if (!user) return res.redirect("/login");
  if (user.role !== role) return res.redirect(user.role === "admin" ? "/admin" : "/apply");
  next();
};

/** Blocks forms posted from other sites. */
export function sameOrigin(req: Request, res: Response, next: NextFunction) {
  if (req.method === "GET" || req.method === "HEAD") return next();
  const site = req.headers["sec-fetch-site"];
  let ok = site === "same-origin";
  if (!site) {
    try {
      ok = new URL(req.headers.origin ?? "").host === req.headers.host;
    } catch {
      ok = false;
    }
  }
  if (ok) return next();
  res.status(403).type("text").send("This request came from another site and was blocked.");
}

/** Counts attempts per key in a sliding window. In memory: fine for one server process. */
export function limiter(max: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  const recent = (key: string) => (hits.get(key) ?? []).filter((t) => t > Date.now() - windowMs);
  return {
    blocked: (key: string) => recent(key).length >= max,
    hit(key: string) {
      if (hits.size > 10_000) for (const k of hits.keys()) if (!recent(k).length) hits.delete(k);
      hits.set(key, [...recent(key), Date.now()]);
    },
    clear: (key: string) => void hits.delete(key),
  };
}
