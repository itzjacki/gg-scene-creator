# gg-scene-creator

## What this is

A local browser tool (Vite + Three.js) for generating 3D scenes of the
**Gamernes Gamer** esports tournament trophy: a thin red chrome cut-out (a
laurel wreath around a game controller, on a stepped base). The scene is a
dark room with a red backlight, curved video walls of gameplay clips around
the trophy and reflected in its chrome, and an optional line of on-screen
text, such as an event date. Each shot is a camera move with its own
lighting and effects. The tool previews shots and exports each one as an
MP4, with a separate audio track for each clip.

## How it's used

The user is a video editor and new to 3D. They make shots here and cut
them in their video editor, where they add grain, sound
design, typography and the final pacing. The first use is a ~70 s teaser
for Season 5 with a date reveal, at 16:9. The tool is meant to keep being
used for later tournament videos.

**The shot list is not the teaser.** It isn't a shot-for-shot version of
the edit, and its order isn't the cut. It's a way to generate scenes:
raw material to pick from, trim, reorder and combine in the editor. So:

- A shot can be longer than it will appear in the cut (handles are good),
  and there can be alternatives of the same idea.
- Don't try to make the shot durations add up to the teaser's length, or
  plan transitions between shots: that happens in the edit.
- When asked for "shots for the teaser", make good, usable scenes in the
  teaser's style, not a storyboard.

It's a niche local tool, not a website: no deployment, no accounts, no
credentials. Chrome-only features are fine (the in-tool AI Director needs
Chrome; export needs WebCodecs). The user mostly uses Firefox.

## Where things are

- `project.json`: the user's work (shots, Look settings, clip list,
  on-screen text). The tool saves it after every change and reloads it when
  it changes on disk. It's created on the first run with `npm run dev`.
  **To make or change shots, use the `make-shots` skill** (it edits this
  file), then check with `node scripts/check-project.mjs`.
- `src/shots.js`: the shot schema (`defaultShot`), the built-in presets, and
  how a shot turns into a frame.
- `src/scene.js`: the trophy (from `assets/trophy.svg`), lights, walls,
  floor and post-processing.
- `src/main.js`: the UI, project file syncing and MP4 export.
- `src/clips.js`, `src/clip-library.js` and `src/clip-audio.js`: video
  clips, the clip panel, and per-clip audio in exports.
- `src/ai-shot.js` and `src/ai-parse.js`: the in-tool AI Director (Chrome's
  Gemini Nano).
- `vite.config.js`: dev-server endpoints for `project.json` and
  `public/clips/`.
- `README.md`: the user-facing guide. Keep it current when behaviour
  changes.

## Working here

- **Git:** the user handles it. Don't commit, push or stage.
- **Checks:** `npx vite build` (then delete `dist/`),
  `node scripts/test-ai-parse.mjs`, and `node scripts/check-project.mjs`
  after touching `project.json`.
- **Dev server:** the user usually has `npm run dev` running on port 5173.
  Leave it alone, and use your own on another port for testing
  (`npx vite --port 5174 --strictPort --open false`); stop it when done. A
  change to `vite.config.js` needs a restart.
- **Test data:** a test server reads and writes the same `project.json` as
  the user's. Copy it to the scratchpad before testing and put it back
  afterwards. Remove any test files from `public/clips/`.
- **Fonts and assets:** check licences. Only OFL or similar fonts are
  bundled, with their licence files in `public/fonts/`.
- **The browser pane:** it can't run Gemini Nano. To screenshot the WebGL
  canvas, call `toDataURL` inside a double `requestAnimationFrame`, or the
  image comes out black.
