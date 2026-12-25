import { hashPassword, MIN_PASSWORD } from "./auth.ts";
import type { Store } from "./db.ts";

export async function createAdmin(store: Store, username: string, password: string) {
  if (password.length < MIN_PASSWORD) throw new Error(`ADMIN_PASSWORD needs at least ${MIN_PASSWORD} characters.`);
  if (store.passwordUser(username)) throw new Error(`The username ${username} is already in use.`);
  store.createUser(username, "admin", await hashPassword(password));
}
