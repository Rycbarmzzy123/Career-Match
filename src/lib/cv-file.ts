import { validateCV, validateFile } from "./baseline";
import { pdfItemsToText, type PdfTextItem } from "./pdf-text";

export type CVReadResult = { text: string; notice: string };
/** Selection and drag/drop share the single-file contract before any bytes are read. */
export function singleCVFile(files: ArrayLike<File>): File {
  if (files.length !== 1) throw new Error(files.length ? "Choose one CV file at a time. Multiple files were not loaded." : "Drop one CV file; folders and non-file items are not supported.");
  return files[0];
}
function aborted(signal: AbortSignal) { if (signal.aborted) throw new DOMException("Cancelled", "AbortError"); }

async function readDocx(buffer: ArrayBuffer, signal: AbortSignal): Promise<CVReadResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker("/parsers/docx.worker.js");
    const finish = () => { clearTimeout(timer); signal.removeEventListener("abort", cancel); worker.terminate(); };
    const cancel = () => { finish(); reject(new DOMException("Cancelled", "AbortError")); };
    const timer = setTimeout(() => { finish(); reject(new Error("DOCX parsing timed out after 15 seconds. Use a simpler document or paste text.")); }, 15000);
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = () => { finish(); reject(new Error("Local DOCX parser unavailable. Reload or paste CV text.")); };
    worker.onmessage = ({ data }) => {
      finish();
      if (data.error) { reject(new Error(data.error)); return; }
      try {
        if (!data.text?.trim()) throw new Error("No readable DOCX text found. Images/scans need OCR, which is not supported. Paste selectable text instead.");
        // Tab stops separate columns in Word CV templates (role ⇥ company ⇥ dates).
        resolve({ text: validateCV(String(data.text).replace(/[  ]*\t+[  ]*/g, " | ")), notice: `DOCX text extracted locally.${data.warnings ? " Some document elements could not be interpreted; check the extracted text." : ""} Review reading order and missing content.` });
      } catch (e) { reject(e); }
    };
    if (signal.aborted) { cancel(); return; }
    worker.postMessage(buffer, [buffer]);
  });
}

async function readPdf(buffer: ArrayBuffer, signal: AbortSignal): Promise<CVReadResult> {
  const pdfjs = await import("pdfjs-dist");
  aborted(signal);
  pdfjs.GlobalWorkerOptions.workerSrc = "/parsers/pdf.worker.mjs";
  const task = pdfjs.getDocument({ data: buffer, useWorkerFetch: false, useWasm: false, disableFontFace: true, verbosity: 0, stopAtErrors: true });
  const cancel = () => { void task.destroy(); };
  signal.addEventListener("abort", cancel, { once: true });
  let timeout = false;
  const timer = setTimeout(() => { timeout = true; void task.destroy(); }, 15000);
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 20) throw new Error("PDF exceeds the 20-page preview limit. Use a shorter CV or paste an excerpt.");
    const pages: string[] = [];
    let blank = 0;
    for (let i=1; i<=pdf.numPages; i++) {
      aborted(signal);
      const page = await pdf.getPage(i), content = await page.getTextContent();
      const text = pdfItemsToText(content.items.filter(item => "str" in item) as PdfTextItem[]);
      if (!text.trim()) blank++;
      pages.push(text);
      if (new TextEncoder().encode(pages.join("\n")).length > 100000) throw new Error("Extracted CV text exceeds 100 KB. Use a shorter document.");
      page.cleanup();
    }
    const text = pages.join("\n");
    if (!text.trim()) throw new Error("No selectable PDF text found. This may be a scanned/image-only PDF; OCR is not supported. Paste text or use a text PDF/DOCX.");
    return { text: validateCV(text), notice: `PDF text extracted locally from ${pdf.numPages} page(s).${blank ? ` ${blank} page(s) had no selectable text and may contain unread images.` : ""} Review reading order and missing content.` };
  } catch (e) {
    aborted(signal);
    if (timeout) throw new Error("PDF parsing timed out after 15 seconds. Use a simpler document or paste text.");
    if (e instanceof Error && e.name === "PasswordException") throw new Error("Password-protected PDF. Provide an unlocked synthetic copy or paste text.");
    if (e instanceof Error && /^(PDF exceeds|Extracted CV text|No selectable PDF text)/.test(e.message)) throw e;
    throw new Error("PDF could not be read. It may be corrupt or use unsupported encoding. Try another file or paste text.");
  } finally {
    clearTimeout(timer); signal.removeEventListener("abort", cancel); await task.destroy();
  }
}

/** Called by browser file selection or drop only. Bytes never leave this tab/workers. */
export async function readCVFile(file: File, signal: AbortSignal): Promise<CVReadResult> {
  validateFile(file.name, file.size); aborted(signal);
  if (/\.txt$/i.test(file.name)) return { text: validateCV(await file.text()), notice: "TXT text loaded locally. Review and extract the editable profile." };
  const buffer = await file.arrayBuffer(); aborted(signal);
  const bytes = new Uint8Array(buffer);
  if (/\.pdf$/i.test(file.name)) {
    if (new TextDecoder("ascii").decode(bytes.slice(0,5)) !== "%PDF-") throw new Error("File does not have a valid PDF header. Renaming a file does not convert its format.");
    return readPdf(buffer, signal);
  }
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 3 || bytes[3] !== 4) throw new Error("File is not a DOCX archive. Use an actual DOCX, not a renamed DOC/TXT file.");
  return readDocx(buffer, signal);
}
