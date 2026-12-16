# gg-scene-creator: shot generator

A browser tool (Three.js) that renders shots of the site's trophy in 3D:
dark room, red backlight, video walls around it and reflected in it, and the
date reveal. You build shots, preview them and export each as an MP4 to cut
in your editor. No Blender.

## Run

```
npm install
npm run dev
```

Use Chrome or Edge: export needs WebCodecs.

## Making shots

- **Shot list** (left): pick a shot. New / Duplicate / ↑↓ / Delete. Your
  shots are kept in the browser automatically; **Save JSON** / **Load JSON**
  to back them up or move them between machines, **Presets** to start over
  from the built-in ones (`src/shots.js`).
- **A shot is a camera move**: from a start view to an end view over its
  duration, with an ease. To set one up:
  1. Tick **Free camera** and frame the start (drag to orbit, right-drag to
     pan, scroll to dolly; the lens is "free camera fov" in Look).
  2. **Set start**. Move to the end framing. **Set end**.
  3. Untick Free camera and press **Play** to see the move.
     **View start / View end** jump the free camera back to either end.
- **Shot panel** (right): everything else about the shot: duration, lens,
  lights (key, red rim, glow, a sweeping spotlight), how bright the video
  walls and the reflected clips are, how often the clips cut, depth of field,
  focus (on the trophy, on the date, or a rack between them), fades, light
  flashes at given times, and the date (off, on, or typing out).
- **Look (all shots)**: trophy thickness, colour and finish, the clip layout,
  bloom, grain, floor mirror.
- **Export shot / Export all**: MP4 per shot at 1080p/1440p/4K and
  24–60 fps, high bitrate (an edit intermediate). Each frame is fully
  rendered before it's encoded, so it's exact however slow the machine is.
  **Save still** saves the current frame as a PNG.

## AI shot

The **AI SHOT** box (left, under the shot list) fills in a shot from a
description: "low angle, slow push up to the controller, red rim only,
walls dark, flashes on 1 and 2.5 s". **New shot** adds one after the
selected shot; **Change this shot** edits the selected one ("darker, and
add a fade out"), keeping the camera unless you ask about it. **Undo**
reverts the last AI change. Cmd/Ctrl+Enter = New shot.

It runs on your machine, nothing is sent anywhere:

- **Chrome 148+**: Chrome's built-in model (Gemini Nano). Chrome downloads
  it the first time (needs ~22 GB free disk, a GPU with >4 GB or 16 GB RAM).
- **Firefox and others**: a small open model (Qwen2.5 1.5B via WebLLM),
  about 1 GB downloaded on first use and cached. Needs WebGPU (check
  `about:support`). Weaker than Chrome's.

The model picks the camera in words (subject, angle, height, distance,
move) and `solveCamera` in `src/ai-shot.js` turns them into positions, so
the result is a starting point to refine with Set start / Set end. Write in
English; the built-in models handle it best.

Keys: Space play/pause, ←/→ 1 s, Shift+←/→ one frame, ↑/↓ previous/next shot.

## The trophy

The site's `trophy.svg` (copied to `assets/`), extruded. Thickness is set in
millimetres taking the trophy as 30 cm tall (`TROPHY_CM` in `src/scene.js`):
the wreath is 2.5 mm, the base 55 mm. Change both under Look → Trophy.

## The clips

They live in the room in three ways:

1. **Video walls**: the room is four curved walls, each a quarter of the
   circle and showing one clip, floor to top. ("Clip layout: ring" swaps
   them for separate screens.)
2. **Reflected clips**: screens in front of the trophy that the camera never
   sees. The trophy reflects the whole room, so clips play on the chrome.
3. **The floor** is a faint mirror.

Depth of field decides how blurred the walls are.

## Bringing in real video

A `<video>` element can be a texture, and `src/clips.js` (`VideoClip`)
already handles it:

1. Put files in `public/clips/`.
2. In `src/config.js`, set a clip's `src` and `in` (start point in the file,
   seconds): `{ src: '/clips/s3-final.mp4', in: 12.5, look: 'racing' }`.
   Real clips and placeholders can be mixed.

Each shot's "clip time offset" is where in the clips it starts, so different
shots can show different moments.

- **Preview** plays the video normally and re-syncs it if it drifts.
- **Export** seeks the video to the exact time for every frame and waits for
  that frame to decode. Frame-accurate, but each seek costs time.

Tips for the files:

- **H.264 MP4, 1080p.** Browsers can't play ProRes/DNxHR.
- **Short keyframe interval** makes the export's seeks fast:
  `ffmpeg -i in.mov -c:v libx264 -crf 18 -g 15 -vf scale=-2:1080 -an out.mp4`
- **Trim first.** A short excerpt seeks faster than a long VOD.

## The date

`REVEAL` in `src/config.js`. **The text there is a placeholder**; write the
real date and line.

## Files

- `src/shots.js`: the presets and how a shot turns into a frame (pure, so
  preview and export match).
- `src/scene.js`: trophy, lights, walls, floor, post (depth of field, bloom,
  grain, vignette).
- `src/clips.js`: placeholder clips and the video clip.
- `src/config.js`: the clip list and the date text.
- `src/main.js`: the tool's UI and the MP4 export.
- `src/ai-shot.js`: the AI shot box (schema, prompt, both engines, camera
  words → positions).
- `scripts/render-frames.mjs`: headless PNG renders of a preset (needs
  Playwright); the Export button is the normal way.

Fonts: Martian Mono (OFL, licence in `public/fonts`).
