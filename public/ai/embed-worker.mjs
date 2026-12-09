// In-browser AI embedding worker. Loads the self-hosted model from this site only and turns
// the user's target-role / background text into vectors. Nothing is sent anywhere.
import {pipeline, env} from "./transformers.min.js";

const MODEL = "Xenova/multilingual-e5-small";
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = "/models/";
env.backends.onnx.wasm.wasmPaths = {mjs: "/ai/ort-wasm-simd-threaded.mjs", wasm: "/ai/ort-wasm-simd-threaded.wasm"};
env.backends.onnx.wasm.numThreads = 1;
// Load the WASM runtime from its own URL; the cached blob: copy would need a CSP exception.
env.useWasmCache = false;

let extractor;
const ready = () => (extractor ??= pipeline("feature-extraction", MODEL, {dtype: "q8", device: "wasm"}));

self.onmessage = async ({data}) => {
  const {id, texts} = data ?? {};
  try {
    const fe = await ready();
    if (!Array.isArray(texts) || !texts.length) { self.postMessage({id, vectors: []}); return; }
    const out = await fe(texts.slice(0, 8).map(t => String(t).slice(0, 500)), {pooling: "mean", normalize: true});
    self.postMessage({id, vectors: out.tolist()});
  } catch (error) {
    self.postMessage({id, error: String(error?.message ?? error).slice(0, 300)});
  }
};
