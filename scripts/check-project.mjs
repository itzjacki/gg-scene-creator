#!/usr/bin/env node
/*
 * Checks project.json (the shots, look settings, clip list and text) and
 * prints the shot list laid end to end (the list isn't the edit; it's
 * just an overview). Run it after editing the file by hand
 * or with Claude:
 *
 *   node scripts/check-project.mjs [path/to/project.json]
 *
 * Errors (exit code 1): what the tool would reject or misread. Warnings:
 * what's allowed but probably not meant (out of the panel's ranges, a camera
 * outside the room or under the floor, numbers past the shot's end).
 */
import fs from 'node:fs';
import path from 'node:path';
import { defaultShot, endLook } from '../src/shots.js';

const file = path.resolve(process.argv[2] ?? 'project.json');
const errors = [];
const warnings = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const warn = (where, msg) => warnings.push(`${where}: ${msg}`);

// The shot panel's ranges (src/main.js) and choices.
const RANGES = {
  duration: [0.5, 30],
  key: [0, 3],
  rim: [0, 3],
  glow: [0, 3],
  sweep: [0, 3],
  sweepFrom: [-4, 4],
  sweepTo: [-4, 4],
  clips: [0, 2],
  reflections: [0, 3],
  cutEvery: [0, 10],
  clipStart: [0, 600],
  aperture: [0, 10],
  rackStart: [0, 30],
  rackEnd: [0, 30],
  bloom: [0, 3],
  dust: [0, 3],
  fadeIn: [0, 10],
  fadeOut: [0, 10],
  revealStart: [0, 30],
};
const CHOICES = {
  ease: ['linear', 'inOut', 'out', 'in'],
  focus: ['look', 'date', 'rack'],
  reveal: ['off', 'on', 'type'],
};
const ROOM_R = 6; // the video walls' radius (src/scene.js)
const WALL_TOP = (ROOM_R * (Math.PI / 2) * 9) / 16;
const KNOWN = new Set([...Object.keys(defaultShot()), 'locks', 'aiNew', 'aiCamera']);

let data;
try {
  data = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (e) {
  console.error(`${path.relative(process.cwd(), file)}: ${e.code === 'ENOENT' ? 'not found (the tool creates it the first time it runs with npm run dev)' : e.message}`);
  process.exit(1);
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isVec = (v) => Array.isArray(v) && v.length === 3 && v.every(isNum);

if (!Array.isArray(data.shots) || !data.shots.length) err('shots', 'must be a non-empty list');
const clipCount = Array.isArray(data.clips) && data.clips.length ? data.clips.length : 6;

(data.shots ?? []).forEach((raw, i) => {
  const at = `shot ${String(i + 1).padStart(2, '0')}${raw?.name ? ` (${raw.name})` : ''}`;
  if (!raw || typeof raw !== 'object') return err(at, 'not an object');
  for (const k of Object.keys(raw)) if (!KNOWN.has(k)) warn(at, `unknown field "${k}" (the tool ignores it)`);
  const s = defaultShot(raw);

  if (typeof s.name !== 'string' || !s.name.trim()) warn(at, 'has no name');
  for (const [k, [lo, hi]] of Object.entries(RANGES)) {
    if (!isNum(s[k])) err(at, `${k} must be a number (is ${JSON.stringify(s[k])})`);
    else if (s[k] < lo || s[k] > hi) warn(at, `${k} = ${s[k]} is outside the panel's ${lo}–${hi}`);
  }
  for (const [k, ok] of Object.entries(CHOICES)) if (!ok.includes(s[k])) err(at, `${k} must be one of ${ok.join(', ')} (is ${JSON.stringify(s[k])})`);
  if (typeof s.floor !== 'boolean') err(at, 'floor must be true or false');
  if (typeof s.flashes !== 'string') err(at, 'flashes must be a string like "0.5, 2"');
  if (typeof s.use !== 'string') err(at, 'use must be a string like "1, 3" or ""');

  for (const end of ['from', 'to']) {
    const v = s[end];
    if (!v || !isVec(v.pos) || !isVec(v.look) || !isNum(v.fov)) {
      err(at, `${end} needs pos [x, y, z], look [x, y, z] and fov (a number)`);
      continue;
    }
    if (v.fov < 8 || v.fov > 90) warn(at, `${end}.fov = ${v.fov} is outside 8–90`);
    const r = Math.hypot(v.pos[0], v.pos[2]);
    if (r > ROOM_R - 0.3) warn(at, `${end}.pos is ${r.toFixed(2)} from the centre: at or through the video walls (radius ${ROOM_R})`);
    if (v.pos[1] < 0.05 && s.floor) warn(at, `${end}.pos is at or under the floor (y = ${v.pos[1]})`);
    if (v.pos[1] > WALL_TOP) warn(at, `${end}.pos is above the walls' top (y = ${WALL_TOP.toFixed(2)})`);
    if (Math.hypot(v.pos[0] - v.look[0], v.pos[1] - v.look[1], v.pos[2] - v.look[2]) < 0.05)
      err(at, `${end}.pos and ${end}.look are the same point`);
    // Inside the trophy's box (about 1.73 wide, 2 tall, 0.37 deep at the base).
    if (Math.abs(v.pos[0]) < 0.9 && v.pos[1] < 2 && Math.abs(v.pos[2]) < 0.2) warn(at, `${end}.pos is inside the trophy`);
  }
  // "Target follows camera": to.look is worked out from the camera's move.
  if (s.locks?.follow && isVec(s.from?.look) && isVec(s.to?.look) && isVec(s.from?.pos) && isVec(s.to?.pos)) {
    const want = endLook(s);
    if (want.some((x, i) => Math.abs(x - s.to.look[i]) > 0.01))
      warn(at, `locks.follow is on, so to.look is ignored and taken as [${want.join(', ')}]; set it to that, or delete the lock`);
  }

  const flashes = String(s.flashes).split(',').map((x) => x.trim()).filter(Boolean);
  for (const f of flashes) {
    const n = Number(f);
    if (!Number.isFinite(n)) err(at, `flash time "${f}" is not a number`);
    else if (n < 0 || n > s.duration) warn(at, `flash at ${n} s is outside the shot (0–${s.duration} s)`);
  }
  if (s.focus === 'rack' && !(s.rackStart < s.rackEnd)) warn(at, 'rack focus: rackStart should be before rackEnd');
  if (s.focus === 'rack' && s.rackEnd > s.duration) warn(at, `rackEnd ${s.rackEnd} s is past the end of the shot`);
  if (s.reveal === 'type' && s.revealStart > s.duration - 0.5) warn(at, `the text starts typing at ${s.revealStart} s, too late to be seen`);
  if (s.fadeIn + s.fadeOut > s.duration) warn(at, 'fade in + fade out are longer than the shot');
  if (s.use.trim()) {
    const parts = s.use.split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.some((p) => !/^\d+(\s*-\s*\d+)?$/.test(p))) err(at, `use "${s.use}" should look like "1, 3" or "2-4"`);
    const nums = parts.flatMap((p) => p.split('-').map((x) => Number(x.trim())));
    if (nums.some((n) => n < 1 || n > clipCount)) warn(at, `use "${s.use}" names clips outside the list (1–${clipCount}); those are skipped`);
  }
});

if (data.settings && typeof data.settings !== 'object') err('settings', 'must be an object');
for (const k of ['textMain', 'textSub'])
  if (data.settings && k in data.settings && typeof data.settings[k] !== 'string') err('settings', `${k} must be a string`);
if (data.clips !== undefined) {
  if (!Array.isArray(data.clips) || !data.clips.length) err('clips', 'must be a non-empty list');
  else
    data.clips.forEach((c, i) => {
      const at = `clip ${i + 1}`;
      if (c.src) {
        const local = path.join(path.dirname(file), 'public', decodeURIComponent(String(c.src)).replace(/^\//, ''));
        if (!fs.existsSync(local)) warn(at, `${c.src} is not in public/clips/ (it will show its placeholder)`);
      }
      if (c.in !== undefined && !(isNum(c.in) && c.in >= 0)) err(at, 'in must be a number of seconds ≥ 0');
    });
}

// The shot list as a timeline.
let tAt = 0;
console.log('Shots:');
for (const [i, raw] of (data.shots ?? []).entries()) {
  const s = defaultShot(raw ?? {});
  const mmss = (x) => `${Math.floor(x / 60)}:${(x % 60).toFixed(1).padStart(4, '0')}`;
  const extras = [
    s.floor ? null : 'no floor',
    s.reveal !== 'off' ? `text ${s.reveal}` : null,
    s.flashes ? `flashes ${s.flashes}` : null,
    s.use ? `clips ${s.use}` : null,
  ].filter(Boolean);
  console.log(
    `  ${String(i + 1).padStart(2, '0')}  ${mmss(tAt)}  ${String(s.duration).padStart(4)} s  ${s.name}${extras.length ? `  (${extras.join(', ')})` : ''}`,
  );
  tAt += isNum(s.duration) ? s.duration : 0;
}
console.log(`  Total: ${tAt.toFixed(1)} s`);

for (const w of warnings) console.log(`warning  ${w}`);
for (const e of errors) console.log(`ERROR    ${e}`);
console.log(errors.length ? `${errors.length} error(s).` : warnings.length ? 'OK, with warnings.' : 'OK.');
process.exit(errors.length ? 1 : 0);
