/*
 * Project-wide settings. The shots themselves are in src/shots.js (presets)
 * and in the tool (your edits, kept in the browser).
 */

/**
 * The clips. While `src` is null a procedural placeholder is drawn (its
 * `look`). To use real footage, drop files in public/clips/ and set e.g.
 * `src: '/clips/s3-final.mp4', in: 12.5` (in = start point in the file, in
 * seconds). See README.md.
 */
export const CLIPS = [
  { src: null, in: 0, look: 'racing' },
  { src: null, in: 0, look: 'shooter' },
  { src: null, in: 0, look: 'topdown' },
  { src: null, in: 0, look: 'fighter' },
  { src: null, in: 0, look: 'platformer' },
  { src: null, in: 0, look: 'strategy' },
];

/** The date text. PLACEHOLDER: Jakob writes the real copy. */
export const REVEAL = {
  big: 'DD.–DD. MÅNED ÅÅÅÅ',
  small: '[PLASSHOLDER-TEKST]',
};
