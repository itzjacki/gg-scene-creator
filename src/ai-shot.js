/*
 * "AI shot": describe a shot in words, get its dials filled in.
 *
 * Two engines, both on-device:
 *  - Chrome's built-in Prompt API (`LanguageModel`, Gemini Nano; stable on
 *    the web from Chrome 148). Structured output via `responseConstraint`.
 *  - Fallback for other browsers (Firefox): WebLLM, a small open model
 *    (Qwen2.5 1.5B) downloaded once into the browser cache and run on
 *    WebGPU. Weaker, but also schema-constrained.
 *
 * Small models are bad at raw 3D coordinates, so the model picks the camera
 * in words (subject, angle, height, distance, move) and `solveCamera` turns
 * that into start/end positions. Every other dial is a number or a choice
 * from the shot schema (src/shots.js), clamped here before it's applied.
 */
import { DATE_POINT, defaultShot } from './shots.js';

// ---- the answer's schema -------------------------------------------------
const SUBJECTS = ['whole trophy', 'wreath', 'controller', 'base', 'date'];
const ANGLES = ['front', 'front-left', 'left', 'behind', 'right', 'front-right'];
const HEIGHTS = ['low', 'level', 'high'];
const DISTANCES = ['extreme close-up', 'close-up', 'medium', 'wide', 'extreme wide'];
const MOVES = [
  'static',
  'push in',
  'pull out',
  'orbit left',
  'orbit right',
  'crane up',
  'crane down',
  'slide left',
  'slide right',
  'tilt up',
  'tilt down',
];
const AMOUNTS = ['small', 'medium', 'large'];

const num = { type: 'number' };
const pick = (values) => ({ type: 'string', enum: values });

// All fields required: simpler for small models than "optional".
const CAMERA = {
  type: 'object',
  properties: {
    keep: { type: 'boolean' },
    subject: pick(SUBJECTS),
    angle: pick(ANGLES),
    height: pick(HEIGHTS),
    distance: pick(DISTANCES),
    move: pick(MOVES),
    moveAmount: pick(AMOUNTS),
    lensStart: num,
    lensEnd: num,
  },
  required: ['keep', 'subject', 'angle', 'height', 'distance', 'move', 'moveAmount', 'lensStart', 'lensEnd'],
  additionalProperties: false,
};

const FIELDS = {
  name: { type: 'string' },
  duration: num,
  ease: pick(['linear', 'inOut', 'out', 'in']),
  camera: CAMERA,
  key: num,
  rim: num,
  glow: num,
  sweep: num,
  sweepDirection: pick(['left to right', 'right to left']),
  clips: num,
  reflections: num,
  cutEvery: num,
  aperture: num,
  focus: pick(['look', 'date', 'rack']),
  rackStart: num,
  rackEnd: num,
  bloom: num,
  dust: num,
  fadeIn: num,
  fadeOut: num,
  flashes: { type: 'string' },
  reveal: pick(['off', 'on', 'type']),
  revealStart: num,
};
export const AI_SCHEMA = {
  type: 'object',
  properties: FIELDS,
  required: Object.keys(FIELDS),
  additionalProperties: false,
};

// Ranges match the sliders in main.js.
const RANGES = {
  duration: [0.5, 30],
  key: [0, 3],
  rim: [0, 3],
  glow: [0, 3],
  sweep: [0, 3],
  clips: [0, 2],
  reflections: [0, 3],
  cutEvery: [0, 10],
  aperture: [0, 10],
  rackStart: [0, 30],
  rackEnd: [0, 30],
  bloom: [0, 3],
  dust: [0, 3],
  fadeIn: [0, 10],
  fadeOut: [0, 10],
  revealStart: [0, 30],
};

// ---- the instructions ----------------------------------------------------
const SYSTEM = `You set up shots for a 3D shot generator. The scene: a dark, cinematic room. A thin red chrome esports trophy (a wreath around a game controller, on a base) stands in the middle, about 2 units tall. Curved video walls showing gameplay clips surround it and reflect in the chrome. A date text can appear on the floor in front of the trophy. Mood: restrained, motorsport timing sheet, dark, red.

Answer with JSON only. What each field means:
- name: a short shot name.
- duration: seconds (0.5-30). ease: camera ease, "linear" (constant), "inOut" (smooth start and stop), "out" (fast start, slows down), "in" (slow start, speeds up).
- camera.keep: true ONLY when told the current shot is given and the request does not ask to change the camera; then the other camera fields are ignored.
- camera.subject: what the camera looks at. camera.angle: where the camera stands, seen from the front. camera.height: "low" looks up at it, "high" looks down. camera.distance: how tight the framing is. camera.move: the camera move over the shot. camera.moveAmount: how far it moves.
- camera.lensStart / lensEnd: field of view in degrees at start and end (18 = long lens, 32 = normal, 45 = wide). Different values make a zoom.
- key: front key light (0-3, 0 = silhouette, 1 = normal). rim: red backlights (0-3). glow: red glow behind the trophy (0-3).
- sweep: brightness of a spotlight sweeping across (0 = off, 1.2 = clear). sweepDirection: its direction.
- clips: brightness of the video walls (0 = dark, 0.5 = normal, 1 = bright, 2 = max). reflections: brightness of clips seen in the chrome (0-3, 1 = normal).
- cutEvery: seconds between clip changes on the walls (0 = never, 0.5 = frantic, 3 = calm).
- aperture: depth of field (0 = all sharp, 3 = normal, 6+ = very blurry background).
- focus: "look" (on the subject), "date", or "rack" (from subject to date between rackStart and rackEnd seconds).
- bloom: glow around highlights (0-3, 0.9 = normal). dust: dust in the air (0-3, 1 = normal).
- fadeIn / fadeOut: seconds of fade from / to black (0 = none).
- flashes: light hits, seconds from the shot start, comma separated, e.g. "0, 1.5". Empty string for none. Use beats when the user mentions music hits.
- reveal: the date text, "off", "on" (shown all the time) or "type" (types out from revealStart seconds, takes 3 s).
Keep values inside the ranges. Dark, moody shots: key under 0.5, clips under 0.2, higher aperture. Energetic shots: short duration, fast cuts, flashes, bright clips.`;

const EXAMPLE_IN = 'Slow, dark opening: creep in on the wreath, almost black, a light sweeps over it, fade in from black.';
const EXAMPLE_OUT = {
  name: 'Darkness: wreath close-up',
  duration: 7,
  ease: 'linear',
  camera: {
    keep: false,
    subject: 'wreath',
    angle: 'front-left',
    height: 'level',
    distance: 'extreme close-up',
    move: 'push in',
    moveAmount: 'small',
    lensStart: 28,
    lensEnd: 26,
  },
  key: 0,
  rim: 0.5,
  glow: 0.4,
  sweep: 1.4,
  sweepDirection: 'left to right',
  clips: 0.05,
  reflections: 0.6,
  cutEvery: 3,
  aperture: 6,
  focus: 'look',
  rackStart: 1,
  rackEnd: 3,
  bloom: 0.9,
  dust: 0.5,
  fadeIn: 1.5,
  fadeOut: 0,
  flashes: '',
  reveal: 'off',
  revealStart: 0.5,
};

/** The current shot as the model sees it (no raw coordinates). */
function describeCurrent(s) {
  const { from, to, ...rest } = s;
  const o = { ...rest, lensStart: from.fov, lensEnd: to.fov };
  delete o.sweepFrom;
  delete o.sweepTo;
  o.sweepDirection = s.sweepFrom <= s.sweepTo ? 'left to right' : 'right to left';
  return JSON.stringify(o);
}

function userPrompt(text, current) {
  if (!current) return `Describe this new shot as JSON: ${text}`;
  return `The current shot is: ${describeCurrent(current)}
Change it as asked and answer with the whole shot as JSON. Keep everything that is not asked about. Set camera.keep to true unless the request is about the camera, framing, lens or move.
Request: ${text}`;
}

// ---- engines ---------------------------------------------------------------
/** Which engine this browser can use: 'chrome', 'webllm' or null. */
export async function detectEngine() {
  if ('LanguageModel' in self) {
    try {
      const a = await self.LanguageModel.availability(CHROME_OPTIONS);
      if (a !== 'unavailable') return { id: 'chrome', state: a };
    } catch {
      /* fall through */
    }
  }
  if ('gpu' in navigator) {
    const adapter = await navigator.gpu.requestAdapter().catch(() => null);
    if (adapter) return { id: 'webllm', state: 'downloadable', f16: adapter.features.has('shader-f16') };
  }
  return null;
}

const CHROME_OPTIONS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

let chromeSession = null;
async function chromePrompt(prompt, onProgress, signal) {
  if (!chromeSession) {
    chromeSession = await self.LanguageModel.create({
      ...CHROME_OPTIONS,
      signal,
      initialPrompts: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: `Describe this new shot as JSON: ${EXAMPLE_IN}` },
        { role: 'assistant', content: JSON.stringify(EXAMPLE_OUT) },
      ],
      monitor(m) {
        m.addEventListener('downloadprogress', (e) =>
          onProgress(`Downloading Chrome's built-in model… ${Math.round(e.loaded * 100)}%`),
        );
      },
    });
  }
  // Each request starts from the instructions, not from the last answer.
  const s = await chromeSession.clone({ signal });
  try {
    return await s.prompt(prompt, { responseConstraint: AI_SCHEMA, signal });
  } finally {
    s.destroy();
  }
}

let webllm = null;
async function webllmPrompt(prompt, onProgress, signal, f16) {
  if (!webllm) {
    const { CreateMLCEngine } = await import('@mlc-ai/web-llm');
    const model = `Qwen2.5-1.5B-Instruct-${f16 ? 'q4f16_1' : 'q4f32_1'}-MLC`;
    webllm = await CreateMLCEngine(model, {
      initProgressCallback: (r) => onProgress(`Loading in-browser model (first time ~1 GB)… ${r.text}`),
    });
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const stop = () => webllm.interruptGenerate();
  signal?.addEventListener('abort', stop);
  try {
    const r = await webllm.chat.completions.create({
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: `Describe this new shot as JSON: ${EXAMPLE_IN}` },
        { role: 'assistant', content: JSON.stringify(EXAMPLE_OUT) },
        { role: 'user', content: prompt },
      ],
      temperature: 0.4,
      max_tokens: 700,
      response_format: { type: 'json_object', schema: JSON.stringify(AI_SCHEMA) },
    });
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    return r.choices[0].message.content;
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}

/**
 * Ask the model for a shot. `current` is the shot to change, or null for a
 * new one. Returns a complete shot (see defaultShot).
 */
export async function aiShot(text, { engine, current = null, onProgress = () => {}, signal } = {}) {
  const prompt = userPrompt(text, current);
  const raw =
    engine.id === 'chrome'
      ? await chromePrompt(prompt, onProgress, signal)
      : await webllmPrompt(prompt, onProgress, signal, engine.f16);
  return toShot(parseJson(raw), current);
}

function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    const m = String(raw).match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error('The model did not answer with JSON. Try again or rephrase.');
  }
}

// ---- answer → shot ---------------------------------------------------------
const clampTo = (v, [lo, hi], fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};
const oneOf = (v, values, fallback) => (values.includes(v) ? v : fallback);

export function toShot(a, current = null) {
  const base = current ? JSON.parse(JSON.stringify(current)) : defaultShot();
  const s = { ...base };
  if (typeof a.name === 'string' && a.name.trim()) s.name = a.name.trim().slice(0, 60);
  for (const [k, range] of Object.entries(RANGES)) s[k] = clampTo(a[k], range, base[k]);
  s.duration = Math.round(s.duration * 2) / 2 || base.duration;
  s.ease = oneOf(a.ease, ['linear', 'inOut', 'out', 'in'], base.ease);
  s.focus = oneOf(a.focus, ['look', 'date', 'rack'], base.focus);
  s.reveal = oneOf(a.reveal, ['off', 'on', 'type'], base.reveal);
  if (s.rackEnd < s.rackStart) [s.rackStart, s.rackEnd] = [s.rackEnd, s.rackStart];
  // Flashes: keep only numbers inside the shot.
  s.flashes = String(a.flashes ?? base.flashes)
    .split(',')
    .map((x) => parseFloat(x))
    .filter((x) => Number.isFinite(x) && x >= 0 && x <= s.duration)
    .join(', ');
  const span = Math.max(Math.abs(base.sweepFrom), Math.abs(base.sweepTo), 2.2);
  if (a.sweepDirection === 'right to left') [s.sweepFrom, s.sweepTo] = [span, -span];
  else if (a.sweepDirection === 'left to right') [s.sweepFrom, s.sweepTo] = [-span, span];

  const cam = a.camera ?? {};
  if (current && cam.keep) {
    s.from = { ...s.from, fov: clampTo(cam.lensStart, [8, 90], s.from.fov) };
    s.to = { ...s.to, fov: clampTo(cam.lensEnd, [8, 90], s.to.fov) };
  } else {
    Object.assign(s, solveCamera(cam));
  }
  return s;
}

// ---- camera words → positions -----------------------------------------------
// The trophy stands at the origin facing +z, about 2 units tall; the video
// walls are a circle of radius 6 (scene.js), so the camera stays inside 5.4.
const LOOK_AT = {
  'whole trophy': [0, 1.05, 0],
  wreath: [0, 1.62, 0],
  controller: [0, 1.22, 0],
  base: [0, 0.3, 0],
  date: DATE_POINT,
};
// Seen from the front, "left" is -x.
const AZIMUTH = { front: 0, 'front-left': -35, left: -80, behind: 180, right: 80, 'front-right': 35 };
const DISTANCE = { 'extreme close-up': 0.95, 'close-up': 1.6, medium: 2.8, wide: 4.2, 'extreme wide': 5.2 };
const AMOUNT = { small: 0.5, medium: 1, large: 1.8 };
const MAX_R = 5.4;
const r3 = (v) => v.map((x) => Math.round(x * 1000) / 1000);

function place(look, az, dist, height) {
  const a = (az * Math.PI) / 180;
  let y = look[1];
  if (height === 'low') y = Math.max(0.18, look[1] - 0.25 - dist * 0.35);
  if (height === 'high') y = look[1] + 0.3 + dist * 0.5;
  let x = look[0] + Math.sin(a) * dist;
  let z = look[2] + Math.cos(a) * dist;
  const r = Math.hypot(x, z);
  if (r > MAX_R) [x, z] = [(x * MAX_R) / r, (z * MAX_R) / r];
  return [x, Math.min(4, y), z];
}

export function solveCamera(c) {
  const subject = oneOf(c.subject, SUBJECTS, 'whole trophy');
  const angle = oneOf(c.angle, ANGLES, 'front');
  const height = oneOf(c.height, HEIGHTS, 'level');
  const distance = oneOf(c.distance, DISTANCES, 'medium');
  const move = oneOf(c.move, MOVES, 'static');
  const k = AMOUNT[c.moveAmount] ?? 1;
  const look = LOOK_AT[subject];
  const az = AZIMUTH[angle];
  const d = DISTANCE[distance];

  let az2 = az;
  let d2 = d;
  let look2 = [...look];
  let dy = 0;
  let side = 0;
  if (move === 'push in') d2 = d * (1 - 0.25 * k);
  if (move === 'pull out') d2 = d * (1 + 0.4 * k);
  if (move === 'orbit left') az2 = az - 40 * k;
  if (move === 'orbit right') az2 = az + 40 * k;
  if (move === 'crane up') dy = 0.6 * k;
  if (move === 'crane down') dy = -0.6 * k;
  if (move === 'slide left') side = -0.8 * k;
  if (move === 'slide right') side = 0.8 * k;
  if (move === 'tilt up') look2[1] += 0.5 * k;
  if (move === 'tilt down') look2[1] = Math.max(0.1, look2[1] - 0.5 * k);

  const fromPos = place(look, az, d, height);
  let toPos = place(look, az2, Math.max(0.5, d2), height);
  toPos[1] = Math.max(0.15, toPos[1] + dy);
  if (side) {
    // Truck sideways: move both camera and target along the camera's right.
    const a = (az * Math.PI) / 180;
    const right = [Math.cos(a), 0, -Math.sin(a)];
    toPos = toPos.map((v, i) => v + right[i] * side);
    look2 = look2.map((v, i) => v + right[i] * side);
  }
  return {
    from: { pos: r3(fromPos), look: r3(look), fov: clampTo(c.lensStart, [8, 90], 32) },
    to: { pos: r3(toPos), look: r3(look2), fov: clampTo(c.lensEnd, [8, 90], clampTo(c.lensStart, [8, 90], 32)) },
  };
}
