import path from "node:path";

const env = process.env;

export const config = {
  port: Number(env.PORT || 3000),
  dataDir: path.resolve(env.DATA_DIR || "./data"),
  secureCookies: env.SECURE_COOKIES === "true",
  trustProxy: Number(env.TRUST_PROXY || 0),
  contactEmail: env.CONTACT_EMAIL || "",
  payRange: env.PAY_RANGE || "",
  adminUsername: env.ADMIN_USERNAME || "",
  adminPassword: env.ADMIN_PASSWORD || "",
  hasApiKey: Boolean(env.ANTHROPIC_API_KEY),
  model: "claude-opus-5-6",
};
