import { describeError, type Evaluator } from "./evaluator.ts";
import { blindApplication, blindEvidence } from "./redact.ts";
import { RUBRIC_VERSION } from "./rubric.ts";
import { combinePasses } from "./scoring.ts";
import type { Store } from "./db.ts";

const READS = 2; // Two independent reads per application, averaged.

/** Scores queued applications one at a time, in this process. */
export function createQueue(store: Store, evaluator: Evaluator | null) {
  let running: Promise<void> | null = null;

  async function drain() {
    for (let job; (job = store.nextEvaluation()); ) {
      try {
        const app = store.application(job.application_id);
        const resume = store.resumeInfo(job.application_id);
        if (!app || !resume) throw new Error("The application or resume is missing.");
        const text = blindApplication(app.data, resume.text);
        const reads = await Promise.all(Array.from({ length: READS }, () => evaluator!(text)));
        const passes = reads.map((r) => r.pass);
        const result = combinePasses(passes, blindEvidence(app.data, resume.text));
        const models = [...new Set(reads.map((r) => r.model))].join(", ");
        store.finishEvaluation(job.id, models, RUBRIC_VERSION, passes, result);
      } catch (err) {
        console.error(`Evaluation ${job.id} failed: ${describeError(err)}`);
        store.failEvaluation(job.id, describeError(err));
      }
    }
  }

  return {
    enabled: evaluator !== null,
    add(appId: number) {
      store.queueEvaluation(appId, RUBRIC_VERSION);
      return this.start();
    },
    start(): Promise<void> {
      if (!evaluator) return Promise.resolve();
      running ??= drain().finally(() => (running = null));
      return running;
    },
  };
}
export type Queue = ReturnType<typeof createQueue>;
