/*
 * Reads what a shot request states outright ("4 seconds long", "flashes at
 * 1 and 2.5", "low angle", "from behind", "key light off") so those values
 * don't depend on a small model getting them right. `applyExplicit` lays
 * them over the model's answer; anything not stated is left to the model.
 *
 * English only, like the prompt. Pure: tested by scripts/test-ai-parse.mjs.
 */

const N = String.raw`(\d+(?:[.,]\d+)?)`; // a number, "2.5" or "2,5"
const SEC = String.raw`\s*(?:s|secs?|seconds?)\b`;
const num = (s) => parseFloat(s.replace(',', '.'));

/** The fields of `o` that are set (so mood defaults don't overwrite them). */
const pickDefined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** First pattern (of a list of [regex, value]) found earliest in the text. */
function earliest(text, rules) {
  let best = null;
  for (const [re, value] of rules) {
    const m = re.exec(text);
    if (m && (!best || m.index < best.index)) best = { index: m.index, value };
  }
  return best?.value;
}

/** What the request states, as a partial answer (same shape as the AI's). */
export function parseExplicit(input) {
  let text = ` ${input
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\bfade-(in|out)\b/g, 'fade $1')} `;
  const out = {};
  const cam = {};

  // Fades first, and cut them out, so "fade in over 2 s" isn't a duration.
  const take = (re, fn) => {
    text = text.replace(re, (...m) => {
      fn(m);
      return ' ';
    });
  };
  if (/\bno fades?\b|\bwithout (?:a |any )?fades?\b/.test(text)) {
    out.fadeIn = 0;
    out.fadeOut = 0;
  }
  const FADE_NUM = (dir) =>
    new RegExp(
      String.raw`\bfades? ${dir}(?: (?:from|to) black)?(?: (?:over|for|of|in|during))?(?: the (?:first|last))? ${N}${SEC}` +
        String.raw`|\b${N}${SEC}(?: of)? fade[- ]?${dir}\b`,
      'g',
    );
  take(FADE_NUM('in'), (m) => (out.fadeIn = num(m[1] ?? m[2])));
  take(FADE_NUM('out'), (m) => (out.fadeOut = num(m[1] ?? m[2])));
  if (out.fadeIn === undefined && /\bfades? in\b|\bfrom black\b/.test(text)) out.fadeIn = 1.5;
  if (out.fadeOut === undefined && /\bfades? out\b|\bto black\b/.test(text)) out.fadeOut = 1.5;

  // Flashes: "flashes at 1 and 2.5", "light hits on 0, 1, 2 s", "no flashes".
  if (/\bno (?:light )?(?:flash(?:es)?|hits)\b|\bwithout (?:any )?flash(?:es)?\b/.test(text)) out.flashes = '';
  take(
    new RegExp(
      // A number followed by "seconds long" is the duration, not a flash.
      String.raw`\b(?:flash(?:es)?|(?:light )?hits?)(?: of light)? (?:at|on)(?: the)? ((?:${N}(?!(?:${SEC})?\s*(?:long|shot|total|in total)\b)(?:${SEC})?(?:\s*(?:,|and|&)\s*|\s+))+)`,
      'g',
    ),
    (m) => {
      const times = [...m[1].matchAll(/\d+(?:[.,]\d+)?/g)].map((x) => num(x[0]));
      if (times.length) out.flashes = times.join(', ');
    },
  );
  // Cuts: "cut every 0.5 s", "cutting every 2 seconds", "no cuts".
  take(new RegExp(String.raw`\bcut(?:s|ting)?(?: the clips)? every ${N}${SEC}`, 'g'), (m) => (out.cutEvery = num(m[1])));
  if (/\bno cuts?\b|\bnever cut\b|\bdon'?t cut\b/.test(text)) out.cutEvery = 0;

  // Date and focus.
  take(
    new RegExp(String.raw`\bdate (?:types?|typing)(?: out| in)?(?: (?:at|from|after))? ${N}${SEC}`, 'g'),
    (m) => {
      out.reveal = 'type';
      out.revealStart = num(m[1]);
    },
  );
  // The floor: only when the request says so (the model isn't asked).
  if (/\bno floor\b|\bwithout (?:a |the )?floor\b|\bfloor off\b|\bhide the floor\b|\bremove the floor\b|\b(?:in )?(?:a|the) void\b|\bfloating\b/.test(text)) out.floor = false;
  else if (/\b(?:show|with|add|bring back) the floor\b|\bfloor (?:on|back|visible)\b/.test(text)) out.floor = true;
  if (!out.reveal) {
    if (/\bno date\b|\bwithout (?:the )?date\b|\bdate off\b|\bhide the date\b/.test(text)) out.reveal = 'off';
    else if (/\bdate types?\b|\btype(?:s)? (?:out )?the date\b|\btyping\b/.test(text)) out.reveal = 'type';
    else if (/\b(?:show|with) the date\b|\bdate (?:on|visible|shown)\b/.test(text)) out.reveal = 'on';
  }
  take(
    new RegExp(String.raw`\bracks?(?: focus)?(?: (?:to|onto) (?:the date|it))? (?:from|between) ${N}(?:${SEC})? (?:to|and|-) ${N}${SEC}`, 'g'),
    (m) => {
      out.focus = 'rack';
      out.rackStart = num(m[1]);
      out.rackEnd = num(m[2]);
    },
  );
  if (!out.focus) {
    if (/\brack(?:s|ing)? (?:focus)?/.test(text)) out.focus = 'rack';
    else if (/\bfocus(?:ed)? on the date\b/.test(text)) out.focus = 'date';
  }

  // Duration: "4 seconds long", "a 4 s shot", "lasts 6 seconds", "over 6 seconds".
  take(
    new RegExp(
      String.raw`\b${N}${SEC}(?: long| in total| total)\b|\b${N}[ -]?(?:s|sec|second)[ -](?:long )?shot\b|\b(?:lasts?|lasting|duration(?: of)?|over|for|in) ${N}${SEC}`,
      'g',
    ),
    (m) => (out.duration ??= num(m[1] ?? m[2] ?? m[3])),
  );
  // Otherwise a lone "10 s" left over (fades, flashes etc. are cut out by now).
  const left = [...text.matchAll(new RegExp(`${N}${SEC}`, 'g'))];
  if (out.duration === undefined && left.length === 1) out.duration = num(left[0][1]);

  // Mood words set a starting point; anything stated below overrides it.
  // ("walls dark" is about the walls, not the mood.)
  const mood = text.replace(/\b(?:walls?|clips|video)\b[^,.;]{0,20}\b(?:dark|dim|black)\b|\b(?:dark|dim|black) (?:walls?|clips)\b/g, ' ');
  if (/\b(?:dark|moody|menacing|ominous|tense|brooding|sinister|mysterious|shadowy|gloomy|eerie|creepy)\b/.test(mood)) {
    Object.assign(out, { key: 0.25, clips: 0.1, reflections: 0.6, aperture: 5, cutEvery: 3 }, pickDefined(out));
  } else if (/\b(?:energetic|hype|intense|explosive|frantic|aggressive|punchy|chaotic)\b/.test(mood)) {
    Object.assign(out, { key: 1.2, rim: 1.5, clips: 1, reflections: 1.4, aperture: 0.8, cutEvery: 0.5 }, pickDefined(out));
  }

  // Lights.
  if (/\b(?:red )?rim(?: light)? only\b|\bonly (?:the )?(?:red )?rim\b/.test(text)) {
    out.key = 0;
    out.sweep = 0;
  }
  if (/\bkey(?: light)? (?:off|out)\b|\bno key(?: light)?\b|\bwithout (?:the )?key\b|\bsilhouett/.test(text)) out.key = 0;
  if (/\bno sweep\b|\bwithout (?:the |a )?sweep\b|\bsweep(?: light)? off\b/.test(text)) out.sweep = 0;
  else if (/\bsweep(?:s|ing)? (?:from )?right to left\b|\bsweep(?:s|ing)? leftwards?\b/.test(text)) {
    out.sweepDirection = 'right to left';
    out.sweep ??= 1.2;
  } else if (/\bsweep(?:s|ing)? (?:from )?left to right\b|\bsweep(?:s|ing)? rightwards?\b/.test(text)) {
    out.sweepDirection = 'left to right';
    out.sweep ??= 1.2;
  }
  if (/\bno glow\b|\bglow off\b/.test(text)) out.glow = 0;
  if (/\bno (?:clips|walls|video)\b|\b(?:clips|walls) off\b/.test(text)) out.clips = 0;
  else if (
    /\b(?:walls?|clips|video)\b[^,.;]{0,20}\b(?:dark|dim|black|barely visible|faint|hardly visible|subtle)\b|\b(?:dark|dim|black|faint) (?:walls?|clips)\b/.test(
      text,
    )
  )
    out.clips = 0.05;
  else if (/\b(?:walls?|clips) (?:are )?bright\b|\bbright (?:walls?|clips)\b/.test(text)) out.clips = 1;
  if (/\b(?:all|everything) sharp\b|\bno (?:blur|depth of field)\b/.test(text)) out.aperture = 0;

  // Camera words.
  cam.subject = earliest(text, [
    [/\bwhole trophy\b|\bfull trophy\b|\bentire trophy\b|\bthe whole thing\b/, 'whole trophy'],
    [/\bwreath\b|\blaurel\b/, 'wreath'],
    [/\bcontroller\b|\bgamepad\b|\bpad\b/, 'controller'],
    [/\bbase\b|\bplinth\b|\bpedestal\b/, 'base'],
    [/\bon the date\b|\bat the date\b|\bthe date text\b/, 'date'],
  ]);
  cam.height = earliest(text, [
    [/\blow[- ]angle\b|\bfrom below\b|\blow camera\b|\blooking up\b|\bfloor level\b|\blow\b/, 'low'],
    [/\bhigh[- ]angle\b|\bfrom above\b|\boverhead\b|\btop[- ]down\b|\blooking down\b|\bbird'?s[- ]eye\b|\bhigh\b/, 'high'],
    [/\beye[- ]level\b|\blevel\b|\bstraight on\b/, 'level'],
  ]);
  cam.angle = earliest(text, [
    // Not plain "behind": "the glow behind the trophy" is a light.
    [/\bfrom behind\b|\bfrom the back\b|\brear view\b|\bback view\b|\bcamera behind\b|\bbehind the trophy looking\b/, 'behind'],
    [/\bfront[- ]left\b|\bleft three[- ]quarter\b/, 'front-left'],
    [/\bfront[- ]right\b|\bright three[- ]quarter\b/, 'front-right'],
    [/\bfrom the left\b|\bleft side\b|\bleft profile\b/, 'left'],
    [/\bfrom the right\b|\bright side\b|\bright profile\b/, 'right'],
    [/\bfrom the front\b|\bhead[- ]on\b|\bfront view\b|\bstraight on\b/, 'front'],
  ]);
  cam.distance = earliest(text, [
    [/\bextreme close[- ]?up\b|\bmacro\b|\bextremely close\b|\bvery close\b/, 'extreme close-up'],
    [/\bclose[- ]?up\b|\bclose\b|\btight\b/, 'close-up'],
    [/\bmedium\b|\bmid[- ]shot\b/, 'medium'],
    [/\bextreme wide\b|\bvery wide\b|\bestablishing\b/, 'extreme wide'],
    [/\bwide\b/, 'wide'],
  ]);
  cam.move = earliest(text, [
    [/\bstatic\b|\blocked[- ]off\b|\bstill camera\b|\bno (?:camera )?move(?:ment)?\b/, 'static'],
    [/\bpush(?:es|ing)?(?: in| up| towards?| into| closer)?\b|\bdolly in\b|\bcreep(?:s|ing)? (?:in|up|closer)\b|\bmove(?:s)? in\b|\bzoom(?:s)? in\b/, 'push in'],
    [/\bpull(?:s|ing)? (?:out|back|away)\b|\bdolly (?:out|back)\b|\bback(?:s|ing)? away\b|\bzoom(?:s)? out\b/, 'pull out'],
    [/\borbit(?:s|ing)? (?:to the )?left\b|\bcircle(?:s)? left\b/, 'orbit left'],
    [/\borbit(?:s|ing)? (?:to the )?right\b|\bcircle(?:s)? right\b/, 'orbit right'],
    // No direction given: 'orbit' / 'slide', settled in applyExplicit (the
    // model's direction if it chose one, else right).
    [/\borbit(?:s|ing)?\b|\bcircl(?:e|es|ing)\b|\barc(?:s|ing)?\b/, 'orbit'],
    [/\bcrane(?:s)? up\b|\bboom(?:s)? up\b|\brise(?:s)?\b|\brising\b|\bpedestal up\b/, 'crane up'],
    [/\bcrane(?:s)? down\b|\bboom(?:s)? down\b|\bdescend(?:s|ing)?\b|\bpedestal down\b/, 'crane down'],
    [/\bslide(?:s)? left\b|\btruck(?:s)? left\b|\btrack(?:s)? left\b/, 'slide left'],
    [/\bslide(?:s)? right\b|\btruck(?:s)? right\b|\btrack(?:s)? right\b/, 'slide right'],
    [/\bslide(?:s)?\b/, 'slide'],
    [/\btilt(?:s)? up\b/, 'tilt up'],
    [/\btilt(?:s)? down\b/, 'tilt down'],
  ]);
  cam.moveAmount = earliest(text, [
    [/\bslow(?:ly)?\b|\bsubtle\b|\bgentle\b|\bsmall\b|\bbarely\b|\bcreep/, 'small'],
    [/\bfast\b|\bquick(?:ly)?\b|\bbig\b|\bdramatic\b|\bhuge\b/, 'large'],
  ]);

  const camera = Object.fromEntries(Object.entries(cam).filter(([, v]) => v !== undefined));
  if (Object.keys(camera).length) out.camera = camera;
  return out;
}

/**
 * The model's answer with what the request states laid over it. When the
 * request names a camera detail the camera is rebuilt (keep = false), with
 * the model's other camera fields filling the rest.
 *
 * `edit`: changing an existing shot. Then a part of the trophy only counts as
 * a camera subject when framed as one ("push in on the wreath", "frame the
 * base"), not in "make the wreath brighter".
 */
export function applyExplicit(answer, text, { edit = false } = {}) {
  const ex = parseExplicit(text);
  const { camera, ...rest } = ex;
  if (camera && edit && !/\b(?:on|at|to|onto|towards?|frame|framing|look(?:s|ing)? at|point(?:ed|ing)? at|focus on) the (?:whole |full |entire )?(?:wreath|laurel|controller|gamepad|pad|base|plinth|pedestal|trophy|date)\b/.test(text.toLowerCase()))
    delete camera.subject;
  if (camera?.move === 'orbit' || camera?.move === 'slide') {
    const said = answer.camera?.move ?? '';
    camera.move = said.startsWith(camera.move) ? said : `${camera.move} right`;
  }
  const a = { ...answer, ...rest };
  if (camera && Object.keys(camera).length) a.camera = { ...(answer.camera ?? {}), ...camera, keep: false };
  return a;
}

// ---- relative changes ("darker", "faster cuts", "more blur") -----------------
const DISTANCE_STEPS = ['extreme close-up', 'close-up', 'medium', 'wide', 'extreme wide'];
const round = (x) => Math.round(x * 100) / 100;

/**
 * Changes relative to the current shot `cur` (in the answer's shape), as
 * { field: newValue } plus `camera: { distance }` for tighter / wider.
 * Values are not clamped here (toShot does that).
 */
export function parseRelative(input, cur) {
  let text = ` ${input.toLowerCase().replace(/\s+/g, ' ')} `;
  const out = {};
  const up = (k, factor, min = 0) => (out[k] = round(Math.max(cur[k] * factor, cur[k] + min)));
  const down = (k, factor) => (out[k] = round(cur[k] * factor));
  const take = (re) => {
    const hit = re.test(text);
    if (hit) text = text.replace(new RegExp(re.source, 'g'), ' ');
    return hit;
  };

  // The walls, before "darker" / "brighter" in general.
  const WALL = String.raw`\b(?:walls?|clips|video)\b`;
  if (take(new RegExp(String.raw`${WALL}[^,.;]{0,20}\b(?:brighter|more visible|stronger|lighter)\b|\b(?:brighter|stronger) (?:walls?|clips)\b|\bmore (?:clips|walls?)\b`)))
    out.clips = round(Math.min(2, Math.max(cur.clips * 2, 0.5)));
  if (take(new RegExp(String.raw`${WALL}[^,.;]{0,20}\b(?:darker|dimmer|less visible|fainter|weaker)\b|\b(?:darker|dimmer|fainter) (?:walls?|clips)\b|\bless (?:clips|walls?)\b`)))
    down('clips', 0.4);

  // Cuts, before "faster" / "slower" in general.
  if (take(/\b(?:faster|quicker|more|rapid) cuts?\b|\bcut(?:ting)? (?:faster|quicker|more)\b/))
    out.cutEvery = cur.cutEvery > 0 ? round(cur.cutEvery / 2) : 1;
  if (take(/\b(?:slower|fewer|less) cuts?\b|\bcut(?:ting)? (?:slower|less)\b/))
    out.cutEvery = cur.cutEvery > 0 ? round(cur.cutEvery * 2) : 0;

  // Named lights and effects: "more glow", "less dust", "stronger rim".
  const NAMED = { glow: 'glow', rim: 'rim', dust: 'dust', bloom: 'bloom', sweep: 'sweep', reflections: 'reflections?', key: 'key(?: light)?' };
  for (const [k, word] of Object.entries(NAMED)) {
    if (take(new RegExp(String.raw`\b(?:more|stronger|brighter|bigger|harder) (?:red )?${word}\b|\b${word} (?:up|stronger|brighter)\b`))) up(k, 1.5, 0.4);
    if (take(new RegExp(String.raw`\b(?:less|weaker|dimmer|softer|smaller) (?:red )?${word}\b|\b${word} (?:down|weaker|dimmer)\b`))) down(k, 0.5);
  }

  // Overall light.
  if (take(/\b(?:darker|dimmer|moodier|gloomier|less light|more shadows?|murkier)\b/)) {
    down('key', 0.5);
    out.glow ??= round(cur.glow * 0.8);
    out.reflections ??= round(cur.reflections * 0.8);
    out.clips ??= round(cur.clips * 0.6);
  }
  if (take(/\b(?:brighter|lighter|more light|lit up)\b/)) {
    up('key', 1.5, 0.3);
    out.reflections ??= round(cur.reflections * 1.2);
    out.clips ??= round(Math.max(cur.clips * 1.5, 0.3));
  }

  // Blur.
  if (take(/\bmore (?:blur|blurry|depth of field|bokeh)\b|\bblurr(?:ier|y)\b|\bdream(?:y|ier)\b|\bsofter\b/))
    out.aperture = round(Math.max(cur.aperture * 1.6, 4));
  if (take(/\bsharper\b|\bless (?:blur|blurry|depth of field|bokeh)\b|\bcrisper\b/)) down('aperture', 0.4);

  // Timing: slower = the same move over more time.
  if (take(/\b(?:slower|longer|more time|stretch(?:ed)? out)\b/)) out.duration = round(cur.duration * 1.5);
  if (take(/\b(?:faster|quicker|shorter|snappier|less time)\b/)) out.duration = round(cur.duration / 1.5);

  // Framing.
  const step = DISTANCE_STEPS.indexOf(cur.camera?.distance);
  if (step >= 0) {
    if (take(/\b(?:tighter|closer)\b/)) out.camera = { distance: DISTANCE_STEPS[Math.max(0, step - 1)] };
    else if (take(/\bwider\b|\bfurther (?:back|out|away)\b|\bmore room\b/))
      out.camera = { distance: DISTANCE_STEPS[Math.min(DISTANCE_STEPS.length - 1, step + 1)] };
  }
  return out;
}
