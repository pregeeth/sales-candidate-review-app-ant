// Sets (or resets) the admin login from ADMIN_USERNAME and ADMIN_PASSWORD, and signs out old sessions.
import { createAdmin } from "./accounts.ts";
import { hashPassword, MIN_PASSWORD } from "./auth.ts";
import { config } from "./config.ts";
import { openStore } from "./db.ts";

const { adminUsername: username, adminPassword: password } = config;
if (!username || password.length < MIN_PASSWORD) {
  console.error(`Set ADMIN_USERNAME and an ADMIN_PASSWORD of at least ${MIN_PASSWORD} characters.`);
  process.exit(1);
}
const store = openStore(config.dataDir);
const existing = store.passwordUser(username);
if (existing && existing.role !== "admin") {
  console.error("That username belongs to a candidate. Choose another.");
  process.exit(1);
}
if (existing) store.setPassword(existing.id, await hashPassword(password));
else await createAdmin(store, username, password);
console.log(`Admin "${username}" is ready.`);
