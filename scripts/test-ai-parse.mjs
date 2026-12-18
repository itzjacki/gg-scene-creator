// Tests for src/ai-parse.js (what a shot request states outright): node scripts/test-ai-parse.mjs
import assert from 'node:assert/strict';
import { parseExplicit, applyExplicit, parseRelative } from '../src/ai-parse.js';

const cases = [
  [
    'Low angle, slow push up to the controller, red rim only, key light off, walls dark, flashes at 1 and 2.5 seconds, 4 seconds long',
    {
      duration: 4,
      flashes: '1, 2.5',
      key: 0,
      sweep: 0,
      clips: 0.05,
      camera: { subject: 'controller', height: 'low', move: 'push in', moveAmount: 'small' },
    },
  ],
  [
    'Final shot, 10 s: wide on the whole trophy from the front, slow pull out, the date types out at 2.5 s and focus racks to it from 3 to 5 s, fade out the last 2 seconds.',
    {
      duration: 10,
      fadeOut: 2,
      reveal: 'type',
      revealStart: 2.5,
      focus: 'rack',
      rackStart: 3,
      rackEnd: 5,
      camera: { subject: 'whole trophy', angle: 'front', distance: 'wide', move: 'pull out', moveAmount: 'small' },
    },
  ],
  [
    'Fade-in over 2 s on the wreath, extreme close-up, static, red glow behind the trophy, a 6 second shot',
    {
      fadeIn: 2,
      duration: 6,
      camera: { subject: 'wreath', distance: 'extreme close-up', move: 'static' },
    },
  ],
  [
    'fast orbit left around the base, light hits on 0, 1, 2 s, cut every 0.5 s, sweep right to left',
    {
      flashes: '0, 1, 2',
      cutEvery: 0.5,
      sweep: 1.2,
      sweepDirection: 'right to left',
      camera: { subject: 'base', move: 'orbit left', moveAmount: 'large' },
    },
  ],
  ['Make it darker', {}],
  [
    'Tense, menacing build-up before the drop. Something slow and ominous on the wreath, with the clips barely visible.',
    {
      key: 0.25,
      clips: 0.05,
      reflections: 0.6,
      aperture: 5,
      cutEvery: 3,
      camera: { subject: 'wreath', moveAmount: 'small' },
    },
  ],
  ['dark and moody, but bright walls, key light at full', { key: 0.25, clips: 1, reflections: 0.6, aperture: 5, cutEvery: 3 }],
  ['no flashes, no fades, no date', { flashes: '', fadeIn: 0, fadeOut: 0, reveal: 'off' }],
  [
    'Silhouette from behind, high angle, crane down over 6 seconds',
    { key: 0, duration: 6, camera: { angle: 'behind', height: 'high', move: 'crane down' } },
  ],
];

let failed = 0;
for (const [text, want] of cases) {
  try {
    assert.deepEqual(parseExplicit(text), want);
  } catch {
    failed++;
    console.log(`FAIL: ${text}\n  want ${JSON.stringify(want)}\n  got  ${JSON.stringify(parseExplicit(text))}`);
  }
}

// The request wins over the model; unstated fields stay the model's.
const merged = applyExplicit(
  { duration: 8, key: 0.5, rim: 0.9, camera: { keep: true, subject: 'wreath', angle: 'front', lensStart: 30 } },
  'low angle, 4 seconds long',
);
assert.deepEqual(merged, {
  duration: 4,
  key: 0.5,
  rim: 0.9,
  camera: { keep: false, subject: 'wreath', angle: 'front', lensStart: 30, height: 'low' },
});

// Relative changes, against a current shot.
const cur = { key: 0.8, rim: 1.1, glow: 1, sweep: 0, clips: 0.4, reflections: 1.2, cutEvery: 2, aperture: 4, bloom: 0.9, dust: 1, duration: 10, camera: { distance: 'medium' } };
const rel = [
  ['Make it darker', { key: 0.4, glow: 0.8, reflections: 0.96, clips: 0.24 }],
  ['Brighter walls and faster cuts', { clips: 0.8, cutEvery: 1 }],
  ['Make it slower and more dreamy', { aperture: 6.4, duration: 15 }],
  ['more glow, less dust, tighter', { glow: 1.5, dust: 0.5, camera: { distance: 'close-up' } }],
  ['a bit wider and sharper', { aperture: 1.6, camera: { distance: 'wide' } }],
  ['add a flash at 2 s', {}],
];
for (const [text, want] of rel) {
  try {
    assert.deepEqual(parseRelative(text, cur), want);
  } catch {
    failed++;
    console.log(`FAIL (relative): ${text}\n  want ${JSON.stringify(want)}\n  got  ${JSON.stringify(parseRelative(text, cur))}`);
  }
}
// In an edit, "make the wreath brighter" is about light, not where the camera looks.
assert.equal(applyExplicit({ camera: {} }, 'make the wreath brighter', { edit: true }).camera.subject, undefined);
assert.equal(applyExplicit({ camera: {} }, 'push in on the wreath', { edit: true }).camera.subject, 'wreath');

// An orbit or slide with no direction keeps the model's direction.
assert.equal(applyExplicit({ camera: { move: 'orbit left' } }, 'slow orbit on the wreath').camera.move, 'orbit left');
assert.equal(applyExplicit({ camera: { move: 'push in' } }, 'slow orbit on the wreath').camera.move, 'orbit right');
assert.equal(applyExplicit({ camera: { move: 'orbit left' } }, 'orbit to the right').camera.move, 'orbit right');
assert.equal(applyExplicit({ camera: { move: 'slide left' } }, 'slide past the base').camera.move, 'slide left');

const total = cases.length + rel.length + 7;
console.log(failed ? `${failed}/${total} failed` : `all ${total} passed`);
process.exit(failed ? 1 : 0);
