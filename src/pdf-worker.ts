import { parentPort, workerData } from "node:worker_threads";
import { extractText, getDocumentProxy } from "unpdf";

const { pdf, maxPages } = workerData as { pdf: Uint8Array; maxPages: number };
const doc = await getDocumentProxy(pdf);
if (doc.numPages > maxPages) {
  parentPort!.postMessage({ error: `That PDF has ${doc.numPages} pages. Upload one with ${maxPages} or fewer.` });
} else {
  const { text } = await extractText(doc, { mergePages: false });
  parentPort!.postMessage({ text: text.join("\n\n") });
}
