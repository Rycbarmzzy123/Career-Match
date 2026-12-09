// Downloads a multilingual sentence-embedding model used for AI matching into
// public/models/, pinned to one Hugging Face revision and checked by SHA-256.
// The app then loads it from its own origin: no request to a third party at run time.
// Usage: node scripts/fetch-model.mjs [model-id]   (default: the model the app uses)
import {createHash} from "node:crypto";
import {mkdir, readFile, writeFile, stat} from "node:fs/promises";
import {dirname, join} from "node:path";

const MODELS = {
  "Xenova/multilingual-e5-small": {
    revision: "761b726dd34fb83930e26aab4e9ac3899aa1fa78", base: "intfloat/multilingual-e5-small", license: "MIT",
    files: {"config.json": null, "special_tokens_map.json": null, "tokenizer_config.json": null,
      "tokenizer.json": "0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39",
      "onnx/model_quantized.onnx": "f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193"},
  },
  "Xenova/paraphrase-multilingual-MiniLM-L12-v2": {
    revision: "2c4055b12046f11709e9df2c122e59ffbdc2f900", base: "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2", license: "Apache-2.0",
    files: {"config.json": null, "special_tokens_map.json": null, "tokenizer_config.json": null,
      "tokenizer.json": "b60b6b43406a48bf3638526314f3d232d97058bc93472ff2de930d43686fa441",
      "onnx/model_quantized.onnx": "66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc"},
  },
};
const id = process.argv[2] ?? "Xenova/multilingual-e5-small", model = MODELS[id];
if (!model) throw new Error(`Unknown model ${id}; choose one of ${Object.keys(MODELS).join(", ")}`);
const root = join(process.cwd(), "public", "models", id);
const sha = buf => createHash("sha256").update(buf).digest("hex");

for (const [file, expected] of Object.entries(model.files)) {
  const target = join(root, file);
  try {
    if ((await stat(target)).size > 0 && (!expected || sha(await readFile(target)) === expected)) { console.log(`ok      ${file}`); continue; }
  } catch {}
  const res = await fetch(`https://huggingface.co/${id}/resolve/${model.revision}/${file}`, {headers: {"user-agent": "careermatch-local-build"}});
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (expected && sha(buf) !== expected) throw new Error(`${file}: SHA-256 mismatch`);
  await mkdir(dirname(target), {recursive: true});
  await writeFile(target, buf);
  console.log(`fetched ${file} (${buf.length} bytes)`);
}
await writeFile(join(root, "SOURCE.json"), JSON.stringify({model: id, revision: model.revision, base_model: model.base, license: model.license, files: model.files}, null, 2));
