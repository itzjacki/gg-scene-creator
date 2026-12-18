---
name: make-shots
description: Create, change, reorder or review shots of the Gamernes Gamer trophy (camera moves, lighting, clips, text) by editing project.json in this repo. Use when the user asks for new shots or scenes, changes to existing shots ("make shot 4 moodier", "add a fast orbit"), a set of shots for a video such as the Season 5 teaser, or a look at what the shot list contains.
---

# Making shots of the trophy

The tool (`npm run dev`, a Vite + Three.js page) renders shots of a red
chrome trophy. Everything the user makes in it lives in **`project.json`** at
the repo root: the shot list, the global look settings, the clip list and
the on-screen text. You change shots by editing that file. The running tool
reloads it within a second and marks the shots you changed with a red NEW
tag, so the user sees your changes right away. If the tool isn't running, it
picks up the file the next time it starts.

## Workflow

1. **Read `project.json` fresh** right before editing: the tool saves it
   after every change the user makes in the UI. If it doesn't exist yet,
   the user hasn't started the tool since this was set up: ask them to run
   `npm run dev` once (it creates the file from what their browser had);
   don't create it from scratch, or their shots in the browser are lost.
2. **Edit it** with the Edit tool. Keep the 2-space JSON formatting.
   Change only what was asked; leave other shots and settings alone.
   **New shots always go at the end of the `shots` list**, even when the
   user describes where they'd sit in the video ("before the finale"): the
   list isn't the edit, and inserting shots would renumber the ones after
   them. Several new shots go at the end in the order you describe them.
3. **Check it**: `node scripts/check-project.mjs`. It prints the shots as a
   timeline (start time, duration, extras) and lists errors and warnings.
   Fix every error; fix warnings unless they're intended.
4. **Look at it, when it matters** (framing, a new camera move): see
   "Checking a shot visually" below.
5. **Tell the user** which shots you added or changed (number and name) and
   what each does, in a line each. They export the videos themselves (the
   export runs in their browser).

## A shot

A shot is a camera move from `from` to `to` over `duration` seconds, plus
lighting and effects that stay constant through the shot. Missing fields
take these defaults (from `defaultShot` in `src/shots.js`), so a new shot
only needs what differs:

```json
{
  "name": "New shot",
  "duration": 5,
  "ease": "inOut",
  "from": { "pos": [0, 1.1, 4], "look": [0, 1.1, 0], "fov": 32 },
  "to": { "pos": [0, 1.1, 3.4], "look": [0, 1.1, 0], "fov": 32 },
  "key": 0.8, "rim": 1.1, "glow": 1,
  "sweep": 0, "sweepFrom": -2.2, "sweepTo": 2.2,
  "clips": 0.5, "reflections": 1, "cutEvery": 2, "clipStart": 0, "use": "",
  "floor": true,
  "aperture": 3, "bloom": 0.9, "dust": 1,
  "fadeIn": 0, "fadeOut": 0, "flashes": "",
  "focus": "look", "rackStart": 1, "rackEnd": 3,
  "reveal": "off", "revealStart": 0.5
}
```

| Field | Range | Meaning |
|---|---|---|
| `name` | text | Shown in the shot list and the exported file name. |
| `duration` | 0.5–30 s | Slow scenes 7–10, energetic beats 2–4. Leave some handle: the editor trims. |
| `ease` | `linear` `inOut` `out` `in` | How the camera travels: linear = constant creep (tense); inOut = smooth start and stop (default); out = fast then settling (reveals); in = slow then speeding up (build-ups). |
| `from`, `to` | | Camera at the start and end: `pos` (where it is), `look` (the point it aims at), `fov` (vertical field of view in degrees, 8–90: 18 long lens, 32 normal, 45 wide). Different fovs = a zoom. |
| `key` | 0–3 | White front light. 0 silhouette, 0.3 moody, 1 clearly lit, 1.5+ bright. |
| `rim` | 0–3 | Red backlights outlining the trophy. |
| `glow` | 0–3 | Soft red glow behind the trophy (always placed behind it as seen from the camera). |
| `sweep` | 0–3 | A spotlight moving across during the shot (0 = off), from x = `sweepFrom` to `sweepTo` (−4–4; left is negative). |
| `flashes` | text | Light hits at these seconds from the shot's start: `"0.5, 2"`; `""` = none. |
| `clips` | 0–2 | Brightness of the video walls. 0 dark, 0.1 barely there, 0.5 normal, 1 bright. |
| `reflections` | 0–3 | Brightness of the clips reflected in the chrome (screens only the trophy sees). |
| `cutEvery` | 0–10 s | Seconds between clip changes on the walls (0 = never). 3 calm, 1 lively, 0.5 frantic. |
| `clipStart` | 0–600 s | Where in the clips this shot starts; give shots different values so they show different moments. |
| `use` | text | Which clips this shot shows, by number in the clip list: `"1, 3"` or `"2-4"`; `""` = all. |
| `floor` | true/false | false = no floor: the trophy floats in a void of walls. |
| `aperture` | 0–10 | Depth of field. 0 all sharp, 1.4 gentle, 3 normal, 6 very soft background. |
| `bloom` | 0–3 | Glow around highlights (0.9 normal). |
| `dust` | 0–3 | Dust floating in the light (1 normal). |
| `fadeIn`, `fadeOut` | 0–10 s | Fade from / to black. Usually only the first and last shot. |
| `focus` | `look` `date` `rack` | What's sharp: the look point, the text, or a pull from the look point to the text between `rackStart` and `rackEnd` (seconds). |
| `reveal` | `off` `on` `type` | The on-screen text: hidden, shown, or typing out from `revealStart` seconds (takes 3 s). |

Fields the tool manages; leave them unless noted:

- `aiNew`: the NEW tag. The tool sets it on shots that change on disk and
  clears it when the user opens the shot. Don't write it yourself.
- `locks`: `{ "pos1": true, "fov": true, ... }`, the padlocks in the panel
  (`pos0`–`pos2` and `look0`–`look2` are x/y/z; `fov` is the lens). A locked
  value must be the same in `from` and `to`. If you give them different
  values, delete that lock. `"follow": true` is "target follows camera":
  the camera keeps its start direction and doesn't swivel, because the end
  target is taken as `from.look + (to.pos − from.pos)` and `to.look` is
  ignored (the tool keeps it equal to that). Use it for slides, cranes and
  pushes that shouldn't turn; keep `to.look` in step when you set it, and
  delete it when the camera should turn to a new target.
- `aiCamera`: the camera in words, cached by the in-browser AI Director.
  Delete it when you change `from` / `to`, so it doesn't describe the old
  camera.

## The world

Units: the trophy is 2 units tall (1 unit ≈ 15 cm of the real 30 cm
trophy). y is up; the trophy stands at the origin facing **+z** (the front);
seen from the front, left is −x.

| Thing | Where |
|---|---|
| Base (stepped plinth with an engraved plate) | y 0–0.44, x ±0.84, about 0.37 deep (z ±0.18). Good look point: `[0, 0.3, 0]`. |
| Wreath and controller (one thin cut-out, about 0.02 thick) | y 0.44–1.94, x ±0.82, at z ≈ 0. |
| Controller centre | `[0, 1.22, 0]`; left stick at `[-0.32, 1.26, 0]`, buttons at `[0.32, 1.26, 0]`. |
| Top of the wreath | `[0, 1.62, 0]` is a good look point for the wreath. |
| Whole trophy | look at `[0, 1.05, 0]`. |
| Text (the date) | a 2.4 × 0.6 card at `[0, 0.5, 1.9]`, facing +z. Look at it with `focus: "date"`. |
| Video walls | a cylinder of radius 6 around the origin, from the floor up to y ≈ 5.3. Keep the camera within radius 5.4. |
| Floor | y = 0 (unless the shot has `floor: false`). Keep the camera above y ≈ 0.15. |

Placing a camera at an angle `a` around the trophy (0 = front, 90 = right
side, 180 = behind, −90 = left side), at horizontal distance `d` from look
point `L`, at height `y`:
`pos = [L.x + d·sin(a), y, L.z + d·cos(a)]`.

Framing: the frame shows a height of `2·d·tan(fov/2)` at distance `d`
(the width is 16/9 of that). At fov 32 that's 0.57 × d: the whole trophy
(2 tall, with some room) needs d ≈ 4; the controller (about 0.55 tall)
fills the frame at d ≈ 1.2; the wreath's edge in extreme close-up is
d ≈ 0.5–0.9.

Moves, as a change from `from` to `to`:

- **push in / pull out**: move `pos` towards / away from `look` (about 25%
  of the distance is a medium push).
- **orbit**: change the angle `a` and keep `d` and `look` (30–45° is a
  medium orbit; a fast 3-second orbit can do 60–90°).
- **crane**: change `pos` y (0.5 is medium), usually with `look` fixed.
- **slide / truck**: move `pos` and `look` sideways together.
- **tilt**: move `look` up or down with `pos` fixed.
- **zoom**: change `fov` with `pos` fixed. A slow zoom while pushing in is a
  dolly zoom; use it sparingly.

Keep moves small and slow for a premium feel: most of the presets move the
camera 0.5–1.5 units over 6–10 s. The chrome reads best with the camera a
little off-axis (an angle of 15–40°) and the red rim light behind.

## What the shots are for

The shots are **scenes to cut from, not the edit**. The user exports them
and cuts them in their video editor, so the list isn't a storyboard: its
order isn't the cut, durations needn't add up to anything, and alternatives
of the same idea are welcome. When asked for "shots for the teaser", make
good, usable scenes in its style. The checker's "timeline" is just the list
laid end to end.

## Style

The first use is a ~70 s teaser for Season 5 of the Gamernes Gamer
tournament, ending on a date reveal. Restrained, dark and red: mostly dark shots (key ≤ 0.5, walls
≤ 0.2) with slow moves, a few hard beats (short shots, flashes, fast cuts,
bright walls), and a finale that pulls back with the text typing out and a
focus rack to it. The built-in presets in `src/shots.js` (`PRESETS`) are
good references for values and framing.

## Global settings (`settings`)

Shared by all shots; change them only when asked for something global.

| Key | Range | Meaning |
|---|---|---|
| `textMain`, `textSub` | text | The on-screen text: the big line and the small line under the rule. |
| `trophyColor` | `#rrggbb` | The trophy's colour (`#e8334a`). |
| `metalness`, `roughness` | 0–1 | 1 / 0 = mirror chrome. |
| `envIntensity` | 0–5 | How strongly the trophy reflects the room. |
| `softboxes` | 0–3 | The long highlights on the chrome. |
| `wreathMm`, `baseMm` | 0.5–40, 5–120 | Thickness of the wreath and depth of the base, in mm. |
| `layout` | `walls` `ring` | Four curved video walls, or separate screens. |
| `showScreens` | true/false | All clips on / off. |
| `clips`, `reflections`, `aperture`, `bloom`, `dust` | 0–3 (aperture 0–4) | Multipliers on every shot's value. |
| `vignette` | 0–1.5 | Darkening towards the corners. |
| `floorMirror` | 0–1 | How much the floor reflects. |
| `exposure` | | Overall brightness (1). |

## Clips (`clips`)

A list of `{ "src": "/clips/file.mp4" | null, "in": seconds, "look": "racing" }`.
`src: null` shows a procedural placeholder (its `look`). Video files live in
`public/clips/`; `in` is where in the file the clip starts. Shots refer to
clips by their number in this list (`use`), so reordering the list changes
which clips those shots show.

## Checking a shot visually

The tool runs at http://localhost:5173 when the user has `npm run dev`
going (if it's not running, start your own with
`npx vite --port 5174 --strictPort --open false` in the background and use
that port; stop it when done). In the browser pane, open the page, click
the shot in the list on the left, and drag the time slider (or click Play).
The preview is small; for a closer look at a frame, run this in the page and
take a screenshot:

```js
const c = document.querySelector('#stage canvas');
await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
document.body.insertAdjacentHTML('beforeend',
  `<img id="__grab" src="${c.toDataURL('image/jpeg', 0.85)}" style="position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain;z-index:99999;background:#000">`);
```

and remove it after with `document.getElementById('__grab').remove()`.
The browser pane can't run the in-browser AI Director (it needs Chrome's
built-in model); that doesn't matter here.

## Don'ts

- Don't edit `src/shots.js` `PRESETS` to change the user's shots: those are
  only the starting point ("Presets" in the tool resets to them).
- Don't add fields the tool doesn't know (the checker warns about them).
- Don't insert new shots in the middle of the list, or reorder or delete
  shots unless asked: the shot numbers are how the user refers to them.
- Don't change many shots when one was asked for.
