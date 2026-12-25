import { Worker } from "node:worker_threads";

export const MAX_PDF_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_PAGES = 10;
const TIMEOUT_MS = 15_000;

/** An error whose message can be shown to the candidate. */
export class ResumeError extends Error {}

/** Extracts text in a worker, so a malformed or hostile PDF cannot stall the site. */
export async function readResume(pdf: Buffer): Promise<string> {
  if (!pdf.subarray(0, 1024).includes("%PDF-")) throw new ResumeError("That file is not a PDF. Save your resume as a PDF and try again.");

  const worker = new Worker(new URL("./pdf-worker.ts", import.meta.url), {
    workerData: { pdf: new Uint8Array(pdf), maxPages: MAX_PDF_PAGES },
    resourceLimits: { maxOldGenerationSizeMb: 256 },
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    const out = await new Promise<{ text?: string; error?: string }>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", () => reject(new Error("exited")));
    });
    if (out.error) throw new ResumeError(out.error);
    const text = (out.text ?? "").trim();
    if (text.replace(/\s/g, "").length < 200) {
      throw new ResumeError("We could not read enough text in that PDF. It may be a scan or image. Export it as a PDF from Word or Google Docs and try again.");
    }
    return text;
  } catch (err) {
    if (err instanceof ResumeError) throw err;
    throw new ResumeError("We could not open that PDF. Export a fresh copy, without a password, and try again.");
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}
