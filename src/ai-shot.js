/*
 * "AI shot": describe a shot in words, get its dials filled in.
 *
 * Chrome only: its built-in Prompt API (`LanguageModel`, Gemini Nano;
 * stable on the web from Chrome 148), on this computer. The answer is held
 * to a JSON schema (`responseConstraint`); src/ai-parse.js adds what the
 * request states outright (durations, flash times, camera words), and
 * everything is clamped. (For bigger jobs, ask Claude in a chat: see
 * .claude/skills/make-shots.)
 *
 * Small models are bad at raw 3D coordinates, so the model picks the camera
 * in words (subject, angle, height, distance, move) and `solveCamera` turns
 * that into start/end positions. Every other dial is a number or a choice
 * from the shot schema (src/shots.js), clamped here before it's applied.
 */
import { DATE_POINT, defaultShot } from './shots.js';
import { applyExplicit, parseRelative } from './ai-parse.js';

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
    subject: pick(SUBJECTS),
    angle: pick(ANGLES),
    height: pick(HEIGHTS),
    distance: pick(DISTANCES),
    move: pick(MOVES),
    moveAmount: pick(AMOUNTS),
    lensStart: num,
    lensEnd: num,
  },
  required: ['subject', 'angle', 'height', 'distance', 'move', 'moveAmount', 'lensStart', 'lensEnd'],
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
  floor: { type: 'boolean' },
};
export const AI_SCHEMA = {
  type: 'object',
  properties: FIELDS,
  required: Object.keys(FIELDS),
  additionalProperties: false,
};
// Changing a shot: only the fields that change, so copying the shot back
// (what small models like to do) shows up as "no change".
const EDIT_SCHEMA = {
  type: 'object',
  properties: { ...FIELDS, camera: { ...CAMERA, required: [] } },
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
const one = (values) => values.join('|');
const SYSTEM = `You are the camera and lighting director for a 3D shot generator. The scene: a dark room; in the middle, a thin red chrome esports trophy (a laurel wreath around a game controller, standing on a stepped base); around it, curved video walls playing gameplay clips, which the chrome reflects. A line of text (the event date) can appear in front of the trophy. The film is a short teaser: restrained, dark, red, with a few hard beats.

Answer with one JSON object holding every key, shaped like the examples.

Shot:
- name: a short name for the shot list.
- duration: seconds, 0.5-30. Openers and finales are long (7-10), energetic beats short (2-4).
- ease: how the camera moves from start to end. ${one(['linear', 'inOut', 'out', 'in'])}. linear = constant creep (slow, tense moves); inOut = smooth start and stop (the normal choice); out = fast then settling (reveals, finales); in = slow then speeding up (build-ups).

Camera (in words; the tool turns them into positions):
- camera.subject: what the camera looks at. ${one(SUBJECTS)}. wreath = the top ring; controller = the middle; base = the plinth with its plaque; date = the text in front.
- camera.angle: where the camera stands, seen from the front of the trophy. ${one(ANGLES)}. behind = looking at the trophy's back, against the glow (silhouettes).
- camera.height: ${one(HEIGHTS)}. low = looking up (heroic), high = looking down (overview).
- camera.distance: ${one(DISTANCES)}. extreme close-up = a detail fills the frame; close-up = the subject fills it; medium = the whole trophy with some room; wide = trophy and walls; extreme wide = the whole room.
- camera.move: ${one(MOVES)}. push in / pull out = towards / away; orbit = circle around; crane = rise / sink; slide = move sideways; tilt = turn the view up / down.
- camera.moveAmount: ${one(AMOUNTS)}.
- camera.lensStart, camera.lensEnd: field of view in degrees. 18 = long lens (flat, compressed), 32 = normal, 45 = wide. Different start and end = a zoom.

Light (0 = off, 1 = normal):
- key: the white front light, 0-3. 0 = silhouette, 0.3 = dark and moody, 1 = clearly lit, 1.5+ = bright.
- rim: the red backlights that outline the trophy, 0-3.
- glow: the soft red glow behind the trophy, 0-3.
- sweep: a spotlight that moves across during the shot, 0-3 (0 = none). sweepDirection: left to right|right to left.
- flashes: light hits at these seconds, e.g. "0, 1.5"; "" = none. Only when asked for, or for hard beats.

Room:
- clips: brightness of the video walls, 0-2. 0 = dark, 0.1 = barely there, 0.5 = normal, 1 = bright.
- reflections: the clips seen in the chrome, 0-3.
- cutEvery: seconds between clip changes on the walls, 0-10 (0 = never). 3 = calm, 1 = lively, 0.5 = frantic.
- floor: true = a dark, faintly mirrored floor; false = no floor, the trophy floats in a void of walls.

Finish:
- aperture: depth of field, 0-10. 0 = all sharp, 1.4 = gentle, 3 = normal, 6 = very soft background.
- focus: look|date|rack. look = what the camera looks at; date = the text; rack = pull focus from the subject to the text between rackStart and rackEnd (seconds).
- bloom: glow around highlights, 0-3 (0.9 normal). dust: dust in the light, 0-3 (1 normal).
- fadeIn / fadeOut: seconds of fade from / to black (0 = none). Only when asked, or for the first and last shot.
- reveal: the text. off|on|type (type = it types out, starting at revealStart seconds).

Rules: use exactly what the request says (numbers, times, directions). Choose the rest to fit the mood: dark or tense = key under 0.5, clips under 0.2, slow; energetic = short, fast cuts, bright clips, flashes; reveal or finale = the text, a slow pull out, ease out. Keep values inside their ranges.
When changing a given shot, answer with only the fields that change.`;

// ---- examples ----------------------------------------------------------------
// Different kinds of shot, so the model learns the mapping instead of
// copying one answer. `ex` fills unmentioned fields with the normal values.
const NORMAL = {
  name: '',
  duration: 5,
  ease: 'inOut',
  camera: {
    subject: 'whole trophy',
    angle: 'front',
    height: 'level',
    distance: 'medium',
    move: 'push in',
    moveAmount: 'medium',
    lensStart: 32,
    lensEnd: 32,
  },
  key: 0.8,
  rim: 1.1,
  glow: 1,
  sweep: 0,
  sweepDirection: 'left to right',
  clips: 0.5,
  reflections: 1,
  cutEvery: 2,
  aperture: 3,
  focus: 'look',
  rackStart: 1,
  rackEnd: 3,
  bloom: 0.9,
  dust: 1,
  fadeIn: 0,
  fadeOut: 0,
  flashes: '',
  reveal: 'off',
  revealStart: 0.5,
  floor: true,
};
const ex = ({ camera, ...o }) => ({ ...NORMAL, ...o, camera: { ...NORMAL.camera, ...camera } });

const EXAMPLES = [
  [
    'Slow, dark opening: creep in on the wreath, almost black, a light sweeps over it, fade in from black.',
    ex({
      name: 'Darkness: wreath close-up',
      duration: 7,
      ease: 'linear',
      camera: { subject: 'wreath', angle: 'front-left', distance: 'extreme close-up', moveAmount: 'small', lensStart: 28, lensEnd: 26 },
      key: 0,
      rim: 0.5,
      glow: 0.4,
      sweep: 1.4,
      clips: 0.05,
      reflections: 0.6,
      cutEvery: 3,
      aperture: 6,
      dust: 0.5,
      fadeIn: 1.5,
    }),
  ],
  [
    'Fast orbit right around the whole trophy, walls bright and cutting every half second, flashes at 0, 1 and 2 s, 3 seconds.',
    ex({
      name: 'Fast orbit',
      duration: 3,
      camera: { angle: 'front-left', move: 'orbit right', moveAmount: 'large', lensStart: 36, lensEnd: 36 },
      key: 1.2,
      rim: 1.5,
      clips: 1,
      reflections: 1.4,
      cutEvery: 0.5,
      aperture: 0.8,
      flashes: '0, 1, 2',
    }),
  ],
  [
    'Low angle crane up past the controller to the wreath, red rim only, walls dark, 5 seconds.',
    ex({
      name: 'Low crane up',
      duration: 5,
      camera: { subject: 'controller', height: 'low', distance: 'close-up', move: 'crane up', moveAmount: 'medium' },
      key: 0.2,
      rim: 1.6,
      glow: 0.8,
      clips: 0.1,
      reflections: 0.8,
      cutEvery: 3,
      aperture: 3.5,
    }),
  ],
  [
    'Silhouette from behind against the glow, no floor, floating in the void, slow orbit left, 6 s.',
    ex({
      name: 'Silhouette in the void',
      duration: 6,
      ease: 'linear',
      camera: { angle: 'behind', move: 'orbit left', moveAmount: 'small' },
      key: 0,
      rim: 1.4,
      glow: 2,
      clips: 0.3,
      reflections: 0.6,
      cutEvery: 2,
      aperture: 2,
      floor: false,
    }),
  ],
  [
    'Final shot, 10 s: wide on the whole trophy from the front, slow pull out, the date types out at 2.5 s and focus racks to it from 3 to 5 s, fade out the last 2 seconds.',
    ex({
      name: 'Final: trophy + date',
      duration: 10,
      ease: 'out',
      camera: { distance: 'wide', move: 'pull out', moveAmount: 'small', lensStart: 30, lensEnd: 30 },
      key: 1,
      rim: 1.3,
      glow: 1.4,
      clips: 0.1,
      reflections: 0.4,
      cutEvery: 3,
      aperture: 1.4,
      focus: 'rack',
      rackStart: 3,
      rackEnd: 5,
      fadeOut: 2,
      reveal: 'type',
      revealStart: 2.5,
    }),
  ],
];
/**
 * Camera words for a shot's actual camera (for shots that weren't made by
 * the AI, or were moved by hand since): the inverse of solveCamera, roughly.
 */
export function inferCamera(s) {
  const nearest = (table, value, dist = (a, b) => Math.abs(a - b)) =>
    Object.entries(table).reduce((best, [k, v]) => (dist(v, value) < dist(best[1], value) ? [k, v] : best))[0];
  const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const angleDist = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  const view = (v) => {
    const [dx, dy, dz] = [0, 1, 2].map((i) => v.pos[i] - v.look[i]);
    const flat = Math.hypot(dx, dz);
    return { flat, dy, az: (Math.atan2(dx, dz) * 180) / Math.PI, elev: (Math.atan2(dy, flat) * 180) / Math.PI };
  };
  const a = view(s.from);
  const b = view(s.to);
  const subject = nearest(LOOK_AT, s.from.look, d3);
  const angle = nearest(AZIMUTH, a.az, angleDist);
  const height = a.elev < -8 ? 'low' : a.elev > 15 ? 'high' : 'level';
  const distance = nearest(DISTANCE, a.flat);
  // The biggest change from start to end names the move.
  const lookShift = Math.hypot(s.to.look[0] - s.from.look[0], s.to.look[2] - s.from.look[2]);
  const candidates = [
    [b.flat / a.flat < 1 ? 'push in' : 'pull out', Math.abs(Math.log(b.flat / a.flat)) / 0.25],
    [((b.az - a.az + 540) % 360) - 180 > 0 ? 'orbit right' : 'orbit left', angleDist(b.az, a.az) / 40],
    [s.to.pos[1] > s.from.pos[1] ? 'crane up' : 'crane down', Math.abs(s.to.pos[1] - s.from.pos[1]) / 0.6],
    [s.to.look[0] > s.from.look[0] ? 'slide right' : 'slide left', lookShift / 0.8],
    [s.to.look[1] > s.from.look[1] ? 'tilt up' : 'tilt down', Math.abs(s.to.look[1] - s.from.look[1]) / 0.5],
  ];
  const [move, size] = candidates.reduce((best, c) => (c[1] > best[1] ? c : best), ['static', 0.2]);
  const moveAmount = size < 0.75 ? 'small' : size < 1.4 ? 'medium' : 'large';
  return { subject, angle, height, distance, move, moveAmount };
}

/** The current shot in the answer's shape (no raw coordinates). */
function describeCurrent(s) {
  const o = {};
  for (const k of Object.keys(FIELDS)) o[k] = s[k] ?? NORMAL[k];
  o.camera = { ...inferCamera(s), ...(s.aiCamera ?? {}), lensStart: s.from.fov, lensEnd: s.to.fov };
  o.sweepDirection = s.sweepFrom <= s.sweepTo ? 'left to right' : 'right to left';
  return o;
}

const newPrompt = (text) => `Describe this new shot as JSON: ${text}`;
const editPrompt = (currentJson, text) => `The current shot is: ${JSON.stringify(currentJson)}
Request: ${text}
Answer with a JSON object holding only the fields that change, with their new values. Leave out everything that stays the same. For a camera change, give "camera" with just the camera fields that change.`;

function userPrompt(text, current) {
  return current ? editPrompt(describeCurrent(current), text) : newPrompt(text);
}

// Edits: a current shot, a request, and only what changes. (Edit prompts
// carry the whole current shot, so these replace the new-shot examples to
// keep the prompt short.)
const EDIT_EXAMPLES = [
  [
    ex({
      name: 'Plinth slide',
      duration: 6,
      camera: { subject: 'base', distance: 'close-up', move: 'slide left' },
      key: 1,
      rim: 1.3,
      clips: 0.8,
      reflections: 1.3,
      aperture: 1.2,
    }),
    'Make it darker and moodier, and add flashes at 2 and 4.5 s.',
    { key: 0.3, glow: 0.6, clips: 0.2, reflections: 0.8, flashes: '2, 4.5' },
  ],
  [
    EXAMPLES[0][1],
    'Tighter framing from a low angle, faster cuts and a bit sharper.',
    { camera: { distance: 'close-up', height: 'low' }, cutEvery: 1.5, aperture: 3.5 },
  ],
];

/** The examples as chat turns, after the system prompt. */
const exampleTurns = (mode) =>
  mode === 'edit'
    ? EDIT_EXAMPLES.flatMap(([cur, q, a]) => [
        { role: 'user', content: editPrompt(cur, q) },
        { role: 'assistant', content: JSON.stringify(a) },
      ])
    : EXAMPLES.flatMap(([q, a]) => [
        { role: 'user', content: newPrompt(q) },
        { role: 'assistant', content: JSON.stringify(a) },
      ]);

// ---- the engine: Chrome's built-in model -----------------------------------
/**
 * Whether Chrome's built-in model can run here: { id: 'chrome', state } with
 * state 'available' | 'downloadable' | 'downloading', or null.
 */
export async function detectEngine() {
  if (!('LanguageModel' in self)) return null;
  try {
    const state = await self.LanguageModel.availability(CHROME_OPTIONS);
    return state === 'unavailable' ? null : { id: 'chrome', state };
  } catch {
    return null;
  }
}

const CHROME_OPTIONS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

// One session per mode (new / edit) holding the instructions and examples;
// each request runs on a clone, so it starts from the instructions, not
// from the last answer.
const chromeSessions = {};
async function chromePrompt(prompt, mode, onProgress, signal) {
  if (!chromeSessions[mode]) {
    chromeSessions[mode] = await self.LanguageModel.create({
      ...CHROME_OPTIONS,
      signal,
      initialPrompts: [{ role: 'system', content: SYSTEM }, ...exampleTurns(mode)],
      monitor(m) {
        m.addEventListener('downloadprogress', (e) =>
          onProgress(e.loaded < 1 ? { phase: 'download', fraction: e.loaded, fromNetwork: true } : { phase: 'load' }),
        );
      },
    });
  }
  onProgress({ phase: 'think' });
  const s = await chromeSessions[mode].clone({ signal });
  try {
    return await s.prompt(prompt, { responseConstraint: mode === 'edit' ? EDIT_SCHEMA : AI_SCHEMA, signal });
  } finally {
    s.destroy();
  }
}

/**
 * Ask the model for a shot. `current` is the shot to change, or null for a
 * new one. Returns a complete shot (see defaultShot). `onProgress` gets
 * { phase: 'download' | 'load' | 'think' | 'write', fraction?, tokens? }.
 */
export async function aiShot(text, { engine, current = null, onProgress = () => {}, signal } = {}) {
  const mode = current ? 'edit' : 'new';
  const prompt = userPrompt(text, current);
  if (engine?.id !== 'chrome') throw new Error('The AI Director needs Chrome 148 or later.');
  const raw = await chromePrompt(prompt, mode, onProgress, signal);
  console.debug('AI shot, raw answer:', raw);
  const answer = current ? mergeEdit(describeCurrent(current), parseJson(raw), text) : applyExplicit(parseJson(raw), text);
  // Small models sprinkle in fades and flashes nobody asked for: only take
  // them when the request mentions them.
  if (!/fade|black/i.test(text)) {
    answer.fadeIn = current?.fadeIn ?? 0;
    answer.fadeOut = current?.fadeOut ?? 0;
  }
  if (!/flash|hit|beat|strobe/i.test(text)) answer.flashes = current?.flashes ?? '';
  // Same for the date and focus racks (the date is the payoff shot).
  if (!/date|rack|focus/i.test(text)) {
    for (const k of ['focus', 'rackStart', 'rackEnd', 'reveal', 'revealStart'])
      answer[k] = current?.[k] ?? NORMAL[k];
  }
  return toShot(answer, current);
}

const CAMERA_WORDS = ['subject', 'angle', 'height', 'distance', 'move', 'moveAmount'];

// What a request is about, so an edit only takes the model's changes to the
// fields the request concerns (small models copy extras from the examples).
const LIGHT = /dark|bright|light|lit\b|mood|glow|rim|sweep|spot|reflect|wall|clip|video|bloom|shadow|dim|black|silhouet|menac|ominous|tense|gloom|energ|hype|intense|red|key/;
const TOPICS = {
  key: LIGHT,
  rim: LIGHT,
  glow: LIGHT,
  sweep: LIGHT,
  sweepDirection: /sweep|spot/,
  clips: LIGHT,
  reflections: LIGHT,
  bloom: /bloom|glow|halo|bright|mood/,
  dust: /dust|haze|smoke|air|atmos|mood/,
  cutEvery: /cut|clip|wall|video|fast|slow|pace|energ|calm|frantic|hype|tempo/,
  aperture: /blur|sharp|focus|depth|dream|soft|bokeh|crisp|mood|haz/,
  duration: /slow|fast|long|short|second|\d\s*s\b|time|quick|pace|snap|linger|tempo/,
  ease: /ease|smooth|slow|fast|accel|decel|start|end|linear|snap/,
  floor: /floor|void|float|ground/,
  camera: /camera|angle|fram|shot from|close|tight|wide|push|pull|orbit|circl|crane|rise|slide|track|truck|tilt|move|movement|lens|zoom|fov|low|high|above|below|behind|left|right|front|level|look(?:s|ing)? at|static|dolly|on the (?:wreath|controller|base|trophy|date)/,
};
// Each word matches at a word start ("brighter" is not "right").
for (const k of Object.keys(TOPICS)) TOPICS[k] = new RegExp(String.raw`\b(?:${TOPICS[k].source})`);
const ANY_TOPIC = new RegExp(Object.values(TOPICS).map((r) => r.source).join('|'));
const about = (text, k) => !ANY_TOPIC.test(text) || !TOPICS[k] || TOPICS[k].test(text);
const sign = (x) => (x > 1e-9 ? 1 : x < -1e-9 ? -1 : 0);

/**
 * The current shot (answer shape) with the model's changes, the relative
 * words ("darker", "faster cuts") and the stated values laid over it.
 * Relative words win only where the model didn't move a value the right way.
 */
function mergeEdit(before, changes, text) {
  const lower = text.toLowerCase();
  const a = { ...before, camera: { ...before.camera } };
  for (const [k, v] of Object.entries(changes ?? {})) if (k in FIELDS && k !== 'camera' && about(lower, k)) a[k] = v;
  // Edits keep the shot's name unless asked.
  if (!/\b(?:name|rename|call it|title)\b/i.test(text)) a.name = before.name;
  const cam = changes?.camera && typeof changes.camera === 'object' ? changes.camera : {};
  if (about(lower, 'camera')) for (const [k, v] of Object.entries(cam)) if (k in CAMERA.properties) a.camera[k] = v;

  const rel = parseRelative(text, before);
  for (const [k, v] of Object.entries(rel)) {
    if (k === 'camera') continue;
    // The model's value stands if it moved the right way by at least half
    // as much; otherwise the relative word decides.
    const step = v - before[k];
    const moved = Number(a[k]) - before[k];
    if (!(sign(moved) === sign(step) && Math.abs(moved) >= Math.abs(step) / 2)) a[k] = v;
  }
  if (rel.camera && a.camera.distance === before.camera.distance) a.camera.distance = rel.camera.distance;

  const out = applyExplicit(a, text, { edit: true });
  // Re-solve the camera only when a camera word changed; a lens change alone
  // keeps the positions.
  out.camera = { ...out.camera, keep: CAMERA_WORDS.every((k) => out.camera[k] === before.camera[k]) };
  return out;
}

const CHANGE_LABELS = {
  name: 'name',
  duration: 'duration',
  ease: 'ease',
  from: 'camera',
  to: 'camera',
  key: 'key light',
  rim: 'rim',
  glow: 'glow',
  sweep: 'sweep light',
  sweepFrom: 'sweep light',
  sweepTo: 'sweep light',
  clips: 'walls',
  reflections: 'reflections',
  cutEvery: 'cuts',
  aperture: 'blur',
  focus: 'focus',
  rackStart: 'focus',
  rackEnd: 'focus',
  bloom: 'bloom',
  dust: 'dust',
  fadeIn: 'fades',
  fadeOut: 'fades',
  flashes: 'flashes',
  reveal: 'date',
  revealStart: 'date',
  floor: 'floor',
};
/** What differs between two shots, in words ("key light", "walls", …). */
export function describeChanges(before, after) {
  const out = new Set();
  for (const [k, label] of Object.entries(CHANGE_LABELS))
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) out.add(label);
  return [...out];
}

/**
 * The first complete {...} in `text` (braces inside strings ignored), or
 * null. Small models sometimes keep writing after the object.
 */
export function firstObject(text) {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

function parseJson(raw) {
  const text = String(raw);
  try {
    return JSON.parse(text);
  } catch {
    // Small models wrap JSON in prose or code fences, write on after it, or
    // leave trailing commas.
    const obj = firstObject(text);
    if (obj) {
      try {
        return JSON.parse(obj.replace(/,\s*([}\]])/g, '$1'));
      } catch {
        /* fall through */
      }
    }
    console.warn('AI answer that did not parse:', text);
    throw new Error('The model did not answer with valid JSON. Try again or rephrase.');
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
  if (typeof a.floor === 'boolean') s.floor = a.floor;
  if (s.rackEnd < s.rackStart) [s.rackStart, s.rackEnd] = [s.rackEnd, s.rackStart];
  // Keep the rack and the date inside the shot.
  s.rackEnd = Math.min(s.rackEnd, s.duration);
  s.rackStart = Math.min(s.rackStart, Math.max(0, s.rackEnd - 0.5));
  s.revealStart = Math.min(s.revealStart, Math.max(0, s.duration - 1));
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
    // The camera in words, so a later "change this shot" can edit them.
    const words = { subject: SUBJECTS, angle: ANGLES, height: HEIGHTS, distance: DISTANCES, move: MOVES, moveAmount: AMOUNTS };
    s.aiCamera = Object.fromEntries(Object.entries(words).map(([k, ok]) => [k, oneOf(cam[k], ok, NORMAL.camera[k])]));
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
