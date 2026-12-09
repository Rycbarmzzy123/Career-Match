/* DOCX plain-text extraction only. No HTML rendering or external file access. */
importScripts("/parsers/mammoth.browser.min.js");
self.onmessage = async ({ data }) => {
  try {
    const result = await mammoth.extractRawText({ arrayBuffer: data });
    if (new TextEncoder().encode(result.value).length > 100000) {
      self.postMessage({ error: "Extracted CV text exceeds 100 KB. Use a shorter document." });
    } else {
      self.postMessage({ text: result.value, warnings: result.messages.length });
    }
  } catch {
    self.postMessage({ error: "DOCX could not be read. It may be corrupt or encrypted. Try a fresh DOCX, text PDF or pasted text." });
  }
};
