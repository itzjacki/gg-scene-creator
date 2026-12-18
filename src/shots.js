/*
 * Shots. Each shot is a self-contained camera move with its own look; you
 * do the cutting in your editor. The tool keeps your edited shots in the
 * browser (localStorage) and can save/load them as JSON. These are the
 * starting presets.
 *
 * Coordinates: the trophy stands on the floor at the origin, facing +z. It
 * is about 2 units tall, so y = 1 is its middle.
 */

/** A shot's defaults; every field can be edited in the tool. */
export function defaultShot(overrides = {}) {
  return {
    name: 'New shot',
    duration: 5,
    ease: 'inOut', // 'linear' | 'inOut' | 'out' | 'in'
    from: { pos: [0, 1.1, 4], look: [0, 1.1, 0], fov: 32 },
    to: { pos: [0, 1.1, 3.4], look: [0, 1.1, 0], fov: 32 },
    // Light and look, constant for the shot.
    key: 0.8, // front key light
    rim: 1.1, // red backlights
    glow: 1, // red glow behind the trophy
    sweep: 0, // a moving spotlight; 0 = off
    sweepFrom: -2.2, // its x at the start and end of the shot
    sweepTo: 2.2,
    clips: 0.5, // brightness of the video walls
    reflections: 1, // brightness of the screens only the trophy reflects
    aperture: 3, // depth of field: higher = more blur away from focus
    bloom: 0.9,
    dust: 1,
    cutEvery: 2, // seconds between clip changes on the walls (0 = never)
    clipStart: 0, // where in the clips this shot starts, s
    fadeIn: 0, // seconds of fade from black at the start
    fadeOut: 0, // and to black at the end
    flashes: '', // light hits, in seconds from the shot start: "0.5, 1.25"
    // Focus: 'look' (what the camera looks at), 'date', or 'rack' (look →
    // date between rackStart and rackEnd).
    focus: 'look',
    rackStart: 1,
    rackEnd: 3,
    use: '', // which clips this shot shows: "1, 3" (numbers in the clip list); empty = all
    floor: true, // false = no floor: the trophy floats in a void of walls
    // The date: 'off', 'on', or 'type' (types out from revealStart, 3 s).
    reveal: 'off',
    revealStart: 0.5,
    ...overrides,
  };
}

export const PRESETS = [
  defaultShot({
    name: 'Darkness: wreath close-up',
    duration: 7,
    ease: 'linear',
    from: { pos: [-0.55, 1.78, 1.05], look: [-0.3, 1.62, 0], fov: 28 },
    to: { pos: [-0.2, 1.84, 0.95], look: [-0.05, 1.66, 0], fov: 26 },
    key: 0,
    rim: 0.5,
    glow: 0.4,
    sweep: 1.4,
    clips: 0.05,
    reflections: 0.6,
    aperture: 6,
    dust: 0.5,
    cutEvery: 3,
    fadeIn: 1.5,
  }),
  defaultShot({
    name: 'Raking light across the controller',
    duration: 7,
    ease: 'linear',
    from: { pos: [1.25, 0.95, 0.85], look: [0.15, 1.22, 0], fov: 30 },
    to: { pos: [0.75, 1.05, 1.15], look: [0, 1.25, 0], fov: 30 },
    key: 0.3,
    rim: 0.8,
    glow: 0.8,
    sweep: 1.2,
    sweepFrom: 2.4,
    sweepTo: -2.4,
    clips: 0.1,
    reflections: 0.9,
    aperture: 6,
    cutEvery: 3,
    clipStart: 7,
  }),
  defaultShot({
    name: 'Backlit silhouette from behind',
    duration: 8,
    from: { pos: [-1.7, 1.15, -1.9], look: [0, 1.15, 0], fov: 34 },
    to: { pos: [-0.5, 1.35, -2.5], look: [0, 1.2, 0], fov: 34 },
    key: 0.5,
    rim: 1,
    clips: 0.2,
    reflections: 1.1,
    aperture: 5.5,
    cutEvery: 3,
    clipStart: 14,
  }),
  defaultShot({
    name: 'Slow push, clips behind',
    duration: 10,
    ease: 'linear',
    from: { pos: [0, 1.1, 3.4], look: [0, 1.12, 0], fov: 34 },
    to: { pos: [0, 1.15, 2.5], look: [0, 1.15, 0], fov: 34 },
    clips: 0.4,
    reflections: 1.2,
    aperture: 4,
    clipStart: 22,
  }),
  defaultShot({
    name: 'Pull back, walls revealed',
    duration: 8,
    ease: 'out',
    from: { pos: [-2.2, 1.0, 2.4], look: [0, 1.1, 0], fov: 36 },
    to: { pos: [-3.6, 1.7, 4.0], look: [0, 1.2, 0], fov: 40 },
    key: 1,
    rim: 1.2,
    clips: 0.7,
    reflections: 1.3,
    aperture: 2.5,
    flashes: '0',
    clipStart: 32,
  }),
  defaultShot({
    name: 'Plinth slide',
    duration: 6,
    from: { pos: [1.1, 0.32, 1.25], look: [0.2, 0.3, 0], fov: 32 },
    to: { pos: [-1.1, 0.36, 1.25], look: [-0.2, 0.32, 0], fov: 32 },
    key: 1,
    rim: 1.3,
    clips: 0.8,
    reflections: 1.3,
    aperture: 1.2,
    clipStart: 40,
  }),
  defaultShot({
    name: 'High wide, clips sharp',
    duration: 6,
    ease: 'linear',
    from: { pos: [2.6, 2.9, 5.0], look: [0, 1.0, 0], fov: 42 },
    to: { pos: [3.6, 2.2, 3.9], look: [0, 1.1, 0], fov: 42 },
    key: 1.1,
    rim: 1.4,
    clips: 1,
    reflections: 1.4,
    aperture: 0.7,
    cutEvery: 1,
    flashes: '0, 3',
    clipStart: 46,
  }),
  defaultShot({
    name: 'Low push up',
    duration: 4,
    ease: 'in',
    from: { pos: [0, 0.25, 2.2], look: [0, 1.25, 0], fov: 38 },
    to: { pos: [0, 0.55, 1.25], look: [0, 1.35, 0], fov: 44 },
    key: 1.2,
    rim: 1.5,
    clips: 1,
    reflections: 1.4,
    aperture: 0.6,
    cutEvery: 0.5,
    flashes: '0, 2, 3',
    clipStart: 52,
  }),
  defaultShot({
    name: 'Fast orbit',
    duration: 4,
    from: { pos: [-2.3, 1.25, 1.9], look: [0, 1.1, 0], fov: 36 },
    to: { pos: [2.3, 1.25, 1.9], look: [0, 1.1, 0], fov: 36 },
    key: 1.2,
    rim: 1.5,
    clips: 1,
    reflections: 1.4,
    aperture: 0.8,
    cutEvery: 0.5,
    flashes: '0, 1, 2, 3',
    clipStart: 56,
  }),
  defaultShot({
    name: 'Final: full trophy + date',
    duration: 10,
    ease: 'out',
    from: { pos: [0, 1.15, 5.6], look: [0, 1.0, 0], fov: 30 },
    to: { pos: [0, 1.05, 4.9], look: [0, 0.98, 0], fov: 30 },
    key: 1,
    rim: 1.3,
    glow: 1.4,
    clips: 0.1,
    reflections: 0.4,
    aperture: 1.4,
    cutEvery: 3,
    focus: 'rack',
    rackStart: 3,
    rackEnd: 5,
    reveal: 'type',
    revealStart: 2.5,
    flashes: '0',
    clipStart: 60,
  }),
];

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => x * x * (3 - 2 * x);
const EASE = {
  linear: (x) => x,
  inOut: smooth,
  out: (x) => 1 - (1 - x) ** 3,
  in: (x) => x ** 3,
};
const lerp = (a, b, k) => a + (b - a) * k;
const lerp3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

/** Where the date sits (see scene.js). */
export const DATE_POINT = [0, 0.5, 1.9];
const FLASH_DECAY = 0.35;

/**
 * The end target of a shot whose target follows the camera (locks.follow):
 * the start target moved by as much as the camera moves, so the camera keeps
 * its direction and doesn't swivel. Otherwise the shot's own end target.
 */
export function endLook(shot) {
  if (!shot.locks?.follow) return shot.to.look;
  return shot.from.look.map((v, i) => +(v + shot.to.pos[i] - shot.from.pos[i]).toFixed(4));
}

/**
 * Pure: the camera and values of `shot` at `t` seconds into it, so preview
 * and export give the same frame for the same t.
 */
export function sampleShot(shot, t) {
  const k = (EASE[shot.ease] ?? EASE.linear)(clamp01(t / shot.duration));
  const pos = lerp3(shot.from.pos, shot.to.pos, k);
  const look = lerp3(shot.from.look, endLook(shot), k);
  const fov = lerp(shot.from.fov, shot.to.fov, k);
  let focus = look;
  if (shot.focus === 'date') focus = DATE_POINT;
  if (shot.focus === 'rack') {
    const f = smooth(clamp01((t - shot.rackStart) / Math.max(0.01, shot.rackEnd - shot.rackStart)));
    focus = lerp3(look, DATE_POINT, f);
  }

  let fade = 1;
  if (shot.fadeIn > 0) fade = Math.min(fade, smooth(clamp01(t / shot.fadeIn)));
  if (shot.fadeOut > 0) fade = Math.min(fade, smooth(clamp01((shot.duration - t) / shot.fadeOut)));

  let flash = 0;
  for (const ft of String(shot.flashes)
    .split(',')
    .map((x) => parseFloat(x))
    .filter((x) => !Number.isNaN(x))) {
    if (t >= ft) flash = Math.max(flash, Math.exp(-(t - ft) / (FLASH_DECAY / 3)));
  }

  const reveal = shot.reveal === 'on' ? 1 : shot.reveal === 'type' ? clamp01((t - shot.revealStart) / 3) : 0;

  return {
    camera: { pos, look, fov, focus },
    flash,
    clipTime: shot.clipStart + t,
    values: {
      key: shot.key,
      rim: shot.rim,
      glow: shot.glow,
      sweep: shot.sweep,
      sweepX: lerp(shot.sweepFrom, shot.sweepTo, clamp01(t / shot.duration)),
      clips: shot.clips,
      reflections: shot.reflections,
      aperture: shot.aperture,
      bloom: shot.bloom,
      dust: shot.dust,
      cutEvery: shot.cutEvery,
      fade,
      reveal,
      floor: shot.floor !== false,
      use: shot.use ?? '', // shots saved before the switch have none
    },
  };
}

/**
 * The clip indices a shot may show, from its `use` text ("1, 3" or "2-4",
 * numbered from 1). Numbers past the list are ignored; none left = all.
 */
export function clipPool(use, count) {
  const out = new Set();
  for (const part of String(use ?? '').split(',')) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) continue;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let n = Math.min(a, b); n <= Math.max(a, b); n++) if (n >= 1 && n <= count) out.add(n - 1);
  }
  return out.size ? [...out].sort((x, y) => x - y) : [...Array(count).keys()];
}
