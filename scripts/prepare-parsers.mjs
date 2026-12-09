// Serve pinned parser code from our own origin. No CDN or CV transmission.
import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
const require = createRequire(import.meta.url);
const target = new URL("../public/parsers/", import.meta.url);
await mkdir(target, { recursive: true });
await copyFile(join(dirname(require.resolve("pdfjs-dist/package.json")), "build/pdf.worker.min.mjs"), new URL("pdf.worker.mjs", target));
await copyFile(join(dirname(require.resolve("mammoth/package.json")), "mammoth.browser.min.js"), new URL("mammoth.browser.min.js", target));
// The map renderer's worker must come from our own origin so the CSP needs no blob:/worker exceptions.
const mapTarget = new URL("../public/maplibre/", import.meta.url);
await mkdir(mapTarget, { recursive: true });
await copyFile(join(dirname(require.resolve("maplibre-gl/package.json")), "dist/maplibre-gl-worker.mjs"), new URL("maplibre-gl-worker.mjs", mapTarget));
// In-browser AI matching: transformers.js (self-contained build) plus the plain WASM runtime, served same-origin.
const aiTarget = new URL("../public/ai/", import.meta.url);
await mkdir(aiTarget, { recursive: true });
const transformersDist = dirname(require.resolve("@huggingface/transformers")); // .../dist (Node entry)
await copyFile(join(transformersDist, "transformers.min.js"), new URL("transformers.min.js", aiTarget));
const ortDist = dirname(createRequire(join(transformersDist, "transformers.node.cjs")).resolve("onnxruntime-web"));
for (const f of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) await copyFile(join(ortDist, f), new URL(f, aiTarget));
console.log("Prepared same-origin PDF/DOCX parser workers, the map worker and the AI runtime.");
