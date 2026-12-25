import { createAdmin } from "./accounts.ts";
import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { openStore } from "./db.ts";
import { claudeEvaluator } from "./evaluator.ts";
import { createQueue } from "./queue.ts";

const store = openStore(config.dataDir);
if (!store.hasAdmin()) {
  if (config.adminUsername && config.adminPassword) {
    await createAdmin(store, config.adminUsername, config.adminPassword);
    console.log(`Created admin account "${config.adminUsername}".`);
  } else {
    console.warn("No admin account yet. Set ADMIN_USERNAME and ADMIN_PASSWORD, then restart.");
  }
}

store.requeueInterrupted();
const queue = createQueue(store, config.hasApiKey ? claudeEvaluator() : null);
if (!queue.enabled) console.warn("ANTHROPIC_API_KEY is not set. Applications will wait to be scored.");
void queue.start();

createApp(store, queue).listen(config.port, () => console.log(`Listening on http://localhost:${config.port}`));
