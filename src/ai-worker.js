/*
 * The fallback model (browsers without Chrome's built-in AI), in a worker so
 * the preview keeps running while it thinks. transformers.js (ONNX Runtime
 * Web) on WebGPU. No CPU fallback: ONNX Runtime's CPU backend lacks an
 * operation this Gemma build uses (GatherBlockQuantized).
 *
 * Messages in:  { type: 'generate', messages } | { type: 'stop' }
 * Messages out: { type: 'progress', phase, fraction?, tokens?, fromNetwork? }
 *               | { type: 'done', text } | { type: 'error', message }
 * Phases: 'download' (fraction 0–1), 'load', 'think' (reading the prompt), 'write' (tokens).
 */
import { pipeline, TextStreamer, InterruptableStoppingCriteria } from '@huggingface/transformers';
import { firstObject } from './ai-shot.js';

// Gemma 3 1B Instruct, 4-bit weights (~860 MB). Tried and dropped: Qwen2.5
// 1.5B q4f16 overflows on WebGPU ("!!!!…"), and its q4 file (1.8 GB) is too
// big for ONNX Runtime's WebAssembly memory (std::bad_alloc).
const MODEL = 'onnx-community/gemma-3-1b-it-ONNX-GQA';
const MAX_TOKENS = 700;

let generator = null;
const stopper = new InterruptableStoppingCriteria();
const progress = (phase, extra = {}) => postMessage({ type: 'progress', phase, ...extra });

async function webgpu() {
  return Boolean(await navigator.gpu?.requestAdapter().catch(() => null));
}

async function load(dev) {
  // q4: 4-bit weights, 32-bit maths (16-bit maths can overflow).
  const dtype = 'q4';
  progress('load');
  // Files come from the cache after the first time; a 'download' status
  // means at least one really comes over the network.
  let fromNetwork = false;
  generator = await pipeline('text-generation', MODEL, {
    device: dev,
    dtype,
    progress_callback: (p) => {
      if (p.status === 'download') fromNetwork = true;
      if (p.status === 'progress_total' && p.total) {
        if (p.loaded < p.total) progress('download', { fraction: p.loaded / p.total, total: p.total, fromNetwork });
        else progress('load');
      }
    },
  });
}

async function run(messages) {
  let tokens = 0;
  let written = '';
  let finished = false; // stopped because the answer was complete, not by the user
  const streamer = new TextStreamer(generator.tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (chunk) => {
      tokens++;
      if (tokens === 1 || tokens % 5 === 0) progress('write', { tokens });
      // Stop once the JSON object is complete: anything after is noise.
      written += chunk;
      if (!finished && firstObject(written)) {
        finished = true;
        stopper.interrupt();
      }
    },
  });
  stopper.reset();
  progress('think');
  const out = await generator(messages, {
    max_new_tokens: MAX_TOKENS,
    do_sample: false,
    streamer,
    stopping_criteria: stopper,
  });
  if (stopper.interrupted && !finished) throw Object.assign(new Error('Stopped'), { name: 'AbortError' });
  const text = out[0].generated_text.at(-1).content;
  // A model whose numbers broke down repeats one token ("!!!!…"); say so
  // rather than "not JSON".
  if (!text.includes('{') && /(.)\1{30,}/.test(text))
    throw new Error('The model produced garbage. Try again.');
  return text;
}

async function generate(messages) {
  if (!generator) {
    if (!(await webgpu())) throw new Error('This browser has no WebGPU, which the in-browser model needs.');
    try {
      await load('webgpu');
    } catch (err) {
      generator = null;
      throw err;
    }
  }
  return run(messages);
}

onmessage = async ({ data }) => {
  if (data.type === 'stop') {
    stopper.interrupt();
    return;
  }
  if (data.type !== 'generate') return;
  try {
    postMessage({ type: 'done', text: await generate(data.messages) });
  } catch (err) {
    postMessage({ type: 'error', message: err.message ?? String(err), name: err.name });
  }
};
