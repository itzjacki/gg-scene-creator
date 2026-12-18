# gg-scene-creator: shot generator

A browser tool (Three.js) that renders shots of the site's trophy in 3D:
dark room, red backlight, video walls around it and reflected in it, and the
date reveal. You build shots, preview them and export each as an MP4 to cut
in your editor. No Blender.

The shot list is a set of scenes to cut from, not a shot-for-shot version
of any one video: its order and durations don't have to match the edit.

## Run

```
npm install
npm run dev
```

Use Chrome or Edge: export needs WebCodecs.

## Where your work is kept

Your shots, the Look settings, the clip list and the text are saved in
**`project.json`** at the repo root, after every change. The first time the
tool runs it creates the file from what your browser had saved. If the file
changes on disk (edited by hand, or by Claude), the open tool reloads it
within a second and tags the shots that changed with NEW. If the file has
a JSON error, the tool says so and keeps working from the browser's copy
until it's fixed. `node scripts/check-project.mjs` checks the file and
prints the shots as a timeline.

The browser keeps a copy too, which a static build (no dev server) uses.

## Making shots with Claude

For bigger jobs than the AI Director handles (a sequence of shots, precise
camera work, "make the second half more energetic"), ask Claude in a chat
in this repo. The `make-shots` skill (`.claude/skills/make-shots/`) tells it
how `project.json` works, the trophy's dimensions, how to place and frame
the camera, and the teaser's style. It edits the file, checks it, and can
look at the result in the browser; the open tool shows the changes right
away. No API key or setup needed.

## Making shots

- **Shot list** (left): pick a shot. New / Duplicate / ↑↓ / Delete. Your
  shots are saved in `project.json` automatically; **Save JSON** / **Load
  JSON** to keep a copy or load one, **Presets** to start over
  from the built-in ones (`src/shots.js`).
- **A shot is a camera move**: from a start view to an end view over its
  duration, with an ease. To set one up:
  1. In the shot panel's **Camera** folder, tick **free camera** and frame
     the start (drag to orbit, right-drag to pan, scroll to dolly; the lens
     is "free cam lens" just below).
  2. **Set start**. Move to the end framing. **Set end**.
  3. Untick Free camera and press **Play** to see the move.

     With the free camera on, a badge on the preview says where you are:
     **AT START**, **AT END**, or **MOVED** (a view not saved yet). The Set
     button for the end you're at is greyed with a ✓. Setting an end
     flashes "START SET" / "END SET" on the preview and the changed numbers
     in the panel.
     **View start / View end** jump the free camera back to either end.
- **Shot panel** (right): everything else about the shot: duration, lens,
  lights (key, red rim, glow, a sweeping spotlight), the floor (turn it
  off under Room for a trophy floating in a void of walls; the AI Director
  does this for "no floor" or "in a void"), how bright the video
  walls and the reflected clips are, how often the clips cut, depth of field,
  focus (on the trophy, on the text, or a rack between them), fades, light
  flashes at given times, which clips the shot shows (**use clips** under
  Room: "1, 3" or "2-4", empty = all), and the text (off, on, or typing
  out). The text's two lines (**main line**, **small line**) are edited
  in the Text folder and are the same in every shot.
  Hover a control for what it does and its normal value; double-click its
  name to reset it. Controls that do nothing right now are hidden (sweep
  from/to while the sweep light is off, rack times unless focus is rack,
  type time unless the text types out). Folders stay open or closed as you
  left them, across shots and reloads; **Collapse all** (top of the panel)
  closes every panel and folder, and **Expand all** opens them again.
  Values with a start and an end (the lens, and camera / target x, y, z
  under Camera → Position numbers) sit side by side on one row. The padlock between
  them locks the pair: the end takes the start's value and the two stay in
  sync. **target follows camera** (under the lens) locks the target to the
  camera: the camera keeps the start's direction through the move instead
  of turning, and the target's end is worked out from the camera's move
  (shown dimmed). **Set start / Set end** take the whole view, so they turn
  the shot's locks off (and say which). Drag a number sideways to scrub
  (Shift = finer), or click it to type; arrow keys step (Shift = ×10).
- **Clips · all shots** (below the shot panel): which video each numbered
  clip plays and its in point. See "Bringing in real video" below.
- **Look · all shots** (below the clips, closed at first): trophy
  thickness, colour and finish, the clip layout, bloom, floor mirror.
- **Export shot / Export all**: MP4 (H.264) per shot at 1080p/1440p/4K
  and 24–60 fps. Each frame is fully rendered before it's encoded, so it's
  exact however slow the machine is. **Save still** saves the current frame
  as a PNG. Next to the export buttons:
  - **Quality**: *high* (default) and *max* encode at constant quality: the
    encoder spends whatever the picture needs. *small* is the old fixed
    ~40 Mbit/s at 1080p.
  - **AA**: *2× supersample* (default) renders every frame at twice the
    size and scales it down: smooth edges and highlights on the thin chrome.
    *MSAA* only smooths geometry edges, and is faster.
  There's deliberately no film grain: it's fresh noise in every pixel of
  every frame, which no encoder can compress (it made files several times
  bigger, or blotchy at a fixed bitrate). Add grain in your editor.
  The status line shows the bitrate and size of each export.
  - **audio** (on by default): every video clip the shot uses gets its own
    AAC audio track in the MP4, named after the clip ("Clip 01 ·
    file.mp4"), so you can mix them in the edit. Each track is that clip's
    sound over the whole shot, in sync with its picture (from the in point
    plus the shot's clip offset, looping as the picture does), whether or
    not the clip is on screen at that moment. Placeholders have no sound.

## AI Director

The **AI DIRECTOR** box (left, under the shot list) fills in a shot from a
description: "low angle, slow push up to the controller, red rim only,
walls dark, flashes on 1 and 2.5 s". **New shot** adds one at the bottom
of the list, marked NEW until you open it (**Open it**, or click it);
**Change this shot** edits the selected one ("darker, and add a fade
out"), keeping the camera unless you ask about it. **Undo** reverts the AI's
last change to that one shot, leaving your other edits alone. The panel
under the buttons shows what's happening (downloading, loading, thinking)
with a timer and **Stop**; when something fails it says why, with
**Try again** and the technical details folded away. Cmd/Ctrl+Enter = New
shot.

It needs **Chrome 148+** and uses Chrome's built-in model (Gemini Nano),
on your machine: nothing is sent anywhere. Chrome downloads the model the
first time (needs ~22 GB free disk, a GPU with >4 GB or 16 GB RAM). Its
answers are held to the shot's schema, so they always come back in the
right shape. In other browsers the box is switched off; use Claude in a
chat instead (above). It's a small model: good for quick shots and
tweaks, not for planning a sequence.

**What you state is taken literally.** `src/ai-parse.js` reads plain facts
from the request in code and they override the model: durations ("4
seconds long", "a 6 s shot", "10 s"), flash times ("flashes at 1 and 2.5"),
fades ("fade out the last 2 seconds"), cuts ("cut every 0.5 s"), the date
("the date types out at 2.5 s"), focus racks ("racks from 3 to 5 s"), camera
words (low/high angle, from behind / the left, close-up / wide, push in,
pull out, orbit, crane, slide, tilt, slow/fast), lights ("key light off",
"rim only", "no sweep", "walls dark") and mood ("dark", "menacing",
"energetic"). Fades, flashes, the date and focus racks change only when
the request mentions them. Everything else is the model's guess.

**Changing a shot** asks the model for only what changes, and takes only
the changes your request is about ("darker" can't move the camera).
Relative words are measured against the shot: "darker", "brighter",
"brighter walls", "faster/slower cuts", "slower/faster", "more blur" /
"sharper", "more/less glow, rim, dust…", "tighter" / "wider". The panel
lists what changed; if nothing did, it says so and leaves the shot alone.
The shot keeps its name unless you ask to rename it. The model's
raw answer is in the browser console (debug level) if a shot comes out odd.
Tests: `node scripts/test-ai-parse.mjs`.

The camera is picked in words and `solveCamera` in `src/ai-shot.js` turns
them into positions, so the result is a starting point to refine with Set
start / Set end. A bare "orbit" or "slide" keeps the direction the model
chose. Write in English; the model handles it best.

Keys: Space play/pause, ←/→ 1 s, Shift+←/→ one frame, ↑/↓ previous/next shot.

## The trophy

The site's `trophy.svg` (copied to `assets/`), extruded. Thickness is set in
millimetres taking the trophy as 30 cm tall (`TROPHY_CM` in `src/scene.js`):
the wreath is 2.5 mm, the base 55 mm. Change both under Look → Trophy.

This copy has been cleaned up to be mirror-symmetric about x = 468 (the
wreath, controller outline, slots, plinth and plaque), apart from the
controller's own layout of sticks, d-pad and buttons, whose pairs now sit at
mirrored positions. Copy it back to the website to match.

The edges are rounded (10 steps) and smooth-shaded, so the chrome highlight
along them is one clean line; corners sharper than 40° stay crisp, and the
flat faces stay flat (`smoothEdges` in `src/scene.js`).

The plaque on the base follows a photo of the real trophy: a plate about
57% as wide as the base's front, engraved "Gamernes Gamer" in EB Garamond
(`PLAQUE_FONT` and `plaqueText` in `src/scene.js`). The SVG's own plaque is bigger, so the code replaces it.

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

In **Clips · all shots** (right panel), each numbered clip plays a video
file or a placeholder:

1. **Add video files…** (or drop files on that section) copies them into
   `public/clips/` and puts them in the first clips still showing a
   placeholder. Files you copy into `public/clips/` yourself appear in the
   menus after **↻**.
2. Pick a file per clip in its menu and set its **in** point (where in the
   file it starts, seconds). At the end of the file it loops back to the
   in point. **+ Clip** / **×** add and remove clips (up to 12).
3. In a shot, **use clips** under Room limits it to some of them.

The list is saved in `project.json`; `CLIPS` in `src/config.js` is only
the starting point. Adding and listing files goes through a small endpoint in
`vite.config.js`, so it needs `npm run dev` (restart it once after
updating, since the endpoint is new). If a file can't be played, its clip
shows the placeholder and the panel says why.

- **Preview** plays the video normally and re-syncs it if it drifts.
- **Export** seeks the video to the exact time for every frame and waits for
  that frame to decode. Frame-accurate, but each seek costs time.

Tips for the files:

- **H.264 MP4, 1080p.** Browsers can't play ProRes/DNxHR.
- **Short keyframe interval** makes the export's seeks fast:
  `ffmpeg -i in.mov -c:v libx264 -crf 18 -g 15 -vf scale=-2:1080 -an out.mp4`
- **Trim first.** A short excerpt seeks faster than a long VOD.

## The text

Edit it in the shot panel's **Text** folder (main line, small line); it's
the same in every shot. `REVEAL` in `src/config.js` is only the starting
text (a placeholder). Long lines shrink to fit.

## Files

- `src/shots.js`: the presets and how a shot turns into a frame (pure, so
  preview and export match).
- `src/scene.js`: trophy, lights, walls, floor, post (depth of field, bloom,
  vignette).
- `src/clips.js`: placeholder clips and the video clip.
- `src/clip-library.js`: the Clips panel; `src/clip-audio.js`: the
  exports' per-clip audio tracks.
- `src/config.js`: the starting clip list and text.
- `src/main.js`: the tool's UI and the MP4 export.
- `src/ai-shot.js`: the AI Director box (schema, prompt, Chrome's model,
  camera words → positions); `src/ai-parse.js` reads stated values from
  the request.
- `project.json`: your shots, settings, clip list and text (see "Where your
  work is kept"); `vite.config.js` serves and watches it, and the clips.
- `scripts/check-project.mjs`: checks `project.json`, prints the timeline.
- `.claude/skills/make-shots/`: the skill Claude uses to make shots.
- `scripts/render-frames.mjs`: headless PNG renders of a preset (needs
  Playwright); the Export button is the normal way.

Fonts: Martian Mono and EB Garamond (both OFL, licences in `public/fonts`).
