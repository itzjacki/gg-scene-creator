import GUI from 'lil-gui';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, Quality, getFirstEncodableVideoCodec } from 'mediabunny';
import { PRESETS, defaultShot, sampleShot, endLook } from './shots.js';
import { createTeaser, settings, TROPHY_CM } from './scene.js';
import { aiShot, detectEngine, describeChanges } from './ai-shot.js';
import { createClipLibrary } from './clip-library.js';
import { addClipAudio } from './clip-audio.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const canvas = $('c');
const stage = $('stage');
const bare = params.get('ui') === '0';
if (bare) document.body.classList.add('bare');

// ---- state: the project file -------------------------------------------------
// Shots, look settings, the clip list and the text live in project.json at
// the repo root, read and written through the dev server (vite.config.js),
// so they can also be edited outside the browser; the tool reloads when the
// file changes. Without the dev server (a static build), the browser keeps
// them instead. The browser copy is also the fallback if the file is gone.
const SHOTS_KEY = 'gg-s5-shots';
const SETTINGS_KEY = 'gg-s5-settings';
const CLIPS_KEY = 'gg-s5-clips';
const clone = (x) => JSON.parse(JSON.stringify(x));
const load = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
/** project.json as text: { text } if there is one, { missing } if not, null without the dev server. */
async function fetchProject() {
  try {
    const r = await fetch('/__project', { cache: 'no-store' });
    if (r.status === 404) return { missing: true };
    if (r.ok && (r.headers.get('content-type') ?? '').includes('json')) return { text: await r.text() };
  } catch {
    /* no dev server */
  }
  return null;
}
// Headless renders always use the presets, so they don't depend on what's saved.
const fromServer = bare ? null : await fetchProject();
let fileData = null;
let fileError = null;
try {
  fileData = fromServer?.text ? JSON.parse(fromServer.text) : null;
} catch (err) {
  fileError = err.message;
}
let shots = bare ? clone(PRESETS) : (fileData?.shots ?? load(SHOTS_KEY) ?? clone(PRESETS));
shots = shots.map((s) => defaultShot(s)); // fills fields added since it was saved
const SETTINGS_DEFAULT = clone(settings); // for double-click reset in the panel
if (!bare) Object.assign(settings, fileData?.settings ?? load(SETTINGS_KEY) ?? {});
const initialClips = bare ? null : (fileData?.clips ?? load(CLIPS_KEY));
let current = 0;
let t = 0;
let playing = false;
let exporting = false;
let quality = 0.75;
let library = null; // the clip list panel, set up below

// What's in project.json now, as written by us or last read from disk.
let fileText = fromServer?.text ?? null;
// Don't overwrite a file that didn't parse (fix it, and the tool reloads).
let fileWritable = Boolean(fromServer) && !fileError;
const projectText = () =>
  JSON.stringify({ version: 1, shots, settings, clips: library?.list ?? initialClips ?? [] }, null, 2) + '\n';
let writeTimer = null;
function writeProject() {
  if (!fileWritable) return;
  clearTimeout(writeTimer);
  writeTimer = setTimeout(async () => {
    const text = projectText();
    if (text === fileText) return;
    fileText = text;
    const r = await fetch('/__project', { method: 'PUT', body: text }).catch(() => null);
    if (!r?.ok) status(`Could not save project.json${r ? `: ${await r.text()}` : ''}.`);
  }, 250);
}
function saveLocal() {
  if (bare) return;
  localStorage.setItem(SHOTS_KEY, JSON.stringify(shots));
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  if (library) localStorage.setItem(CLIPS_KEY, JSON.stringify(library.list));
}
const save = () => {
  if (bare) return;
  saveLocal();
  writeProject();
};
const shot = () => shots[current];

const teaser = await createTeaser(canvas);
teaser.rebuildTrophy();

// ---- sizing --------------------------------------------------------------
function fitPreview() {
  if (exporting) return;
  const fixedW = Number(params.get('w'));
  if (fixedW) {
    teaser.setSize(fixedW, Math.round((fixedW * 9) / 16));
    return;
  }
  const r = stage.getBoundingClientRect();
  let w = r.width;
  let h = (w * 9) / 16;
  if (h > r.height) {
    h = r.height;
    w = (h * 16) / 9;
  }
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  teaser.setSize(Math.round(w), Math.round(h), Math.min(2, devicePixelRatio) * quality);
}
addEventListener('resize', fitPreview);
fitPreview();

// ---- free camera ---------------------------------------------------------
const controls = new OrbitControls(teaser.camera, canvas);
controls.enabled = false;
const freeCam = { fov: 32 };

function setFree(on) {
  controls.enabled = on;
  teaser.setFreeCamera(on);
  $('free').checked = on;
  document.body.classList.toggle('free', on);
  if (on) {
    const s = sampleShot(shot(), t);
    teaser.camera.position.set(...s.camera.pos);
    controls.target.set(...s.camera.look);
    freeCam.fov = Math.round(s.camera.fov);
    refreshGui();
  }
  updateCamBadge();
}
const END_NAME = { from: 'start', to: 'end' };
/**
 * Setting a start or end from the view turns off the shot's locks: the view
 * is the new value, and a locked pair would silently change the other end.
 */
function viewToShot(which) {
  const s = shot();
  const p = teaser.camera.position;
  const l = controls.target;
  const r = (v) => Math.round(v * 1000) / 1000;
  const before = clone(s[which]);
  s[which] = {
    pos: [r(p.x), r(p.y), r(p.z)],
    look: [r(l.x), r(l.y), r(l.z)],
    fov: freeCam.fov,
  };
  const unlocked = Object.keys(s.locks ?? {}).filter((id) => s.locks[id]);
  delete s.locks;
  save();
  buildShotGui();
  // Flash the numbers that changed, in that end's column.
  const changed = pairRows.filter((row) => row.differs(before, s[which]));
  for (const row of changed) row.flash(which);
  const what = END_NAME[which];
  const unlockNote = unlocked.length ? ` Unlocked ${listJoin(unlocked.map(lockLabel))}.` : '';
  status(`Shot ${what} set from the view.${unlockNote}`);
  flashStage(`${what.toUpperCase()} SET`, unlocked.length ? `unlocked ${listJoin(unlocked.map(lockLabel))}` : '');
  updateCamBadge();
}
function goTo(which) {
  const v = shot()[which];
  setFree(true);
  teaser.camera.position.set(...v.pos);
  controls.target.set(...v.look);
  freeCam.fov = v.fov;
  refreshGui();
  updateCamBadge();
}
const listJoin = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const lockLabel = (id) => {
  const m = id.match(/^(pos|look)(\d)$/);
  if (m) return `${m[1] === 'pos' ? 'camera' : 'target'} ${'xyz'[+m[2]]}`;
  return { fov: 'lens', follow: 'target follows camera' }[id] ?? id;
};

// Where the free camera is, relative to the shot's start and end: a badge
// on the preview, so it's clear what Set start / Set end will replace.
function camAt() {
  const s = shot();
  const p = teaser.camera.position.toArray();
  const l = controls.target.toArray();
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.005);
  for (const end of ['from', 'to'])
    if (near(p, s[end].pos) && near(l, s[end].look) && Math.round(freeCam.fov) === Math.round(s[end].fov)) return end;
  return null;
}
function updateCamBadge() {
  const badge = $('cam-badge');
  const on = controls.enabled;
  badge.hidden = !on;
  if (!on) return;
  const at = camAt();
  const same = at && camAtBoth();
  badge.dataset.at = at ?? 'free';
  badge.querySelector('.where').textContent = same
    ? 'AT START = END'
    : at
      ? `AT ${END_NAME[at].toUpperCase()}`
      : 'MOVED';
  badge.querySelector('.hint').textContent = same
    ? 'start and end are the same view: no camera move'
    : at
      ? `this is the shot's ${END_NAME[at]} frame`
      : 'not saved: Set start or Set end to keep this view';
  $('setfrom').classList.toggle('is-here', at === 'from' || same);
  $('setto').classList.toggle('is-here', at === 'to' || same);
}
function camAtBoth() {
  const s = shot();
  const eq = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.005);
  return eq(s.from.pos, s.to.pos) && eq(s.from.look, s.to.look) && s.from.fov === s.to.fov;
}
controls.addEventListener('change', () => updateCamBadge());
let stageFlashTimer;
function flashStage(title, sub = '') {
  const el = $('stage-flash');
  el.querySelector('.t').textContent = title;
  el.querySelector('.s').textContent = sub;
  el.classList.remove('show');
  void el.offsetWidth; // restart the animation
  el.classList.add('show');
  clearTimeout(stageFlashTimer);
  stageFlashTimer = setTimeout(() => el.classList.remove('show'), 1600);
}

// ---- shot list -------------------------------------------------------------
function renderList() {
  const list = $('shots');
  list.innerHTML = '';
  shots.forEach((s, i) => {
    const li = document.createElement('li');
    li.className = [i === current && 'on', s.aiNew && 'new'].filter(Boolean).join(' ');
    li.innerHTML = `<span class="n">${String(i + 1).padStart(2, '0')}</span><span class="name"><span class="tag">NEW</span><span></span></span><span class="d">${s.duration}s</span>`;
    li.querySelector('.name span:last-child').textContent = s.name;
    if (s.aiNew) li.title = 'New or changed (by the AI Director or in project.json); click to open';
    li.onclick = () => select(i);
    list.append(li);
  });
}
function select(i) {
  current = Math.max(0, Math.min(shots.length - 1, i));
  // Opening a shot the AI added clears its NEW mark.
  if (shots[current]?.aiNew) {
    delete shots[current].aiNew;
    save();
  }
  t = 0;
  renderList();
  buildShotGui();
  if (controls.enabled) setFree(true);
}
$('new').onclick = () => {
  const s = sampleShot(shot(), t);
  const p = controls.enabled ? teaser.camera.position.toArray() : s.camera.pos;
  const l = controls.enabled ? controls.target.toArray() : s.camera.look;
  const view = { pos: p, look: l, fov: controls.enabled ? freeCam.fov : s.camera.fov };
  shots.splice(
    current + 1,
    0,
    defaultShot({ name: `Shot ${shots.length + 1}`, from: clone(view), to: clone(view) }),
  );
  save();
  select(current + 1);
  status('New shot from the current view. Move the camera and use "Set end" to give it a move.');
};
$('dup').onclick = () => {
  shots.splice(current + 1, 0, { ...clone(shot()), name: `${shot().name} (copy)` });
  save();
  select(current + 1);
};
$('del').onclick = () => {
  if (shots.length === 1) return;
  shots.splice(current, 1);
  save();
  select(current);
};
$('up').onclick = () => move(-1);
$('down').onclick = () => move(1);
function move(d) {
  const j = current + d;
  if (j < 0 || j >= shots.length) return;
  [shots[current], shots[j]] = [shots[j], shots[current]];
  save();
  select(j);
}
$('savejson').onclick = () =>
  download(
    new Blob([projectText()], { type: 'application/json' }),
    'gg-s5-shots.json',
  );
$('loadjson').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const data = JSON.parse(await f.text());
  shots = (data.shots ?? data).map((s) => defaultShot(s));
  if (data.settings) Object.assign(settings, data.settings);
  if (data.clips) library.setList(data.clips);
  teaser.rebuildTrophy();
  save();
  select(0);
  refreshGui();
};
$('reset').onclick = () => {
  if (!confirm('Replace all shots with the presets? (Save JSON first to keep yours.)')) return;
  shots = clone(PRESETS);
  save();
  select(0);
};

// ---- AI shot ---------------------------------------------------------------
// One status panel shows one state at a time:
//   idle · download · load · think · write  (busy, with a bar)
//   done · error · stopped · hint
let aiEngine = null;
let aiBusy = null; // AbortController while a request runs
let aiUndo = null; // { added } or { changed, before }: undoes only the AI's own shot
let aiLast = null; // { mode, text } of the last request, for Try again
let aiAdded = null; // the shot the last "New shot" added, for Open it
let aiTimer = null;
let aiStarted = 0;

const BUSY = {
  download: 'DOWNLOADING MODEL',
  load: 'LOADING MODEL',
  think: 'THINKING',
};
const IDLE_LABEL = { done: 'DONE', error: "DIDN'T WORK", stopped: 'STOPPED', hint: 'NOTE', nochange: 'NO CHANGE' };

function setState(state, { detail = '', fraction = null, raw = '', actions = [] } = {}) {
  const box = $('ai-state');
  const busy = state in BUSY;
  box.dataset.state = state;
  box.classList.toggle('busy', busy);
  box.classList.toggle('indeterminate', busy && fraction === null);
  $('ai-state-label').textContent = BUSY[state] ?? IDLE_LABEL[state] ?? '';
  $('ai-state-detail').textContent = detail;
  $('ai-bar-fill').style.width = fraction === null ? '' : `${Math.round(fraction * 100)}%`;
  $('ai-state-more').hidden = !raw;
  $('ai-state-more').open = false;
  $('ai-state-raw').textContent = raw;
  for (const a of ['open', 'retry', 'undo']) $(`ai-${a}`).hidden = !actions.includes(a);
  if (!busy) $('ai-state-time').textContent = '';
}

function onAiProgress(p) {
  if (p.phase === 'download') {
    const mb = p.total ? ` of ${Math.round(p.total / 1e6)} MB` : '';
    setState('download', {
      fraction: p.fraction,
      detail: `${Math.round(p.fraction * 100)}%${mb}. Only the first time; it's cached after.`,
    });
    // From the cache it's quick: call it loading.
    if (!p.fromNetwork) $('ai-state-label').textContent = BUSY.load;
  } else if (p.phase === 'load') setState('load');
  // Reading and writing are one state to the user: the label, bar and timer.
  else if ((p.phase === 'think' || p.phase === 'write') && $('ai-state').dataset.state !== 'think') setState('think');
}

/** A plain-language reason, plus the raw error for Details. */
function explain(err) {
  const m = err.message ?? String(err);
  if (/valid JSON|garbage/.test(m))
    return "The model's answer couldn't be read. Try again, or rephrase the description.";
  if (/needs Chrome/.test(m)) return m;
  if (/quota|storage|space/i.test(m)) return 'Not enough disk space to store the model.';
  if (/network|fetch|Failed to load/i.test(m)) return 'The model could not be downloaded. Check the connection and try again.';
  return 'Something went wrong running the model. Try again.';
}

const aiButtons = (on) => ['ai-new', 'ai-edit'].forEach((id) => ($(id).disabled = !on));
const aiReady = detectEngine().then((e) => {
  aiEngine = e;
  const note = $('ai-note');
  if (e?.id === 'chrome') {
    $('ai-engine').textContent = 'Gemini Nano';
    $('ai-engine').title = "Chrome's built-in AI model, running on this computer";
    if (e.state !== 'available') {
      note.hidden = false;
      note.textContent = 'Chrome downloads its model the first time you use this (a few GB, once).';
    }
    return;
  }
  // Not Chrome (or Chrome without its model): the box stays for reference,
  // but can't run. For bigger changes, ask Claude in a chat instead.
  $('ai-engine').textContent = '';
  note.hidden = false;
  note.classList.add('blocked');
  note.textContent =
    "Needs Chrome 148+, which has a small AI model built in. In other browsers, ask Claude in a chat to make or change shots (the make-shots skill in this repo).";
  aiButtons(false);
});

async function runAi(mode, text = $('ai-text').value.trim()) {
  if (aiBusy) {
    aiBusy.abort();
    return;
  }
  if (!text) {
    setState('hint', { detail: 'Describe the shot in the box first.' });
    $('ai-text').focus();
    return;
  }
  await aiReady;
  if (!aiEngine || $('ai-new').disabled) return;
  aiLast = { mode, text };
  aiBusy = new AbortController();
  const btn = $(mode === 'new' ? 'ai-new' : 'ai-edit');
  const label = btn.textContent;
  btn.textContent = 'Stop';
  $(mode === 'new' ? 'ai-edit' : 'ai-new').disabled = true;
  aiStarted = performance.now();
  setState('think');
  aiTimer = setInterval(() => {
    $('ai-state-time').textContent = `${Math.floor((performance.now() - aiStarted) / 1000)} s`;
  }, 250);
  try {
    const result = await aiShot(text, {
      engine: aiEngine,
      current: mode === 'edit' ? shot() : null,
      onProgress: onAiProgress,
      signal: aiBusy.signal,
    });
    const secs = ((performance.now() - aiStarted) / 1000).toFixed(1);
    if (mode === 'new') {
      // At the bottom, marked NEW until it's opened; the selection stays.
      result.aiNew = true;
      shots.push(result);
      aiAdded = result;
      aiUndo = { added: result };
      save();
      renderList();
      setState('done', {
        detail: `Added "${result.name}" as shot ${shots.length} (${secs} s).`,
        actions: ['open', 'undo'],
      });
      // After the panel above has its new height, so the list's size is final.
      requestAnimationFrame(() => ($('shots').scrollTop = $('shots').scrollHeight));
    } else {
      const changed = describeChanges(shot(), result);
      if (!changed.length) {
        setState('nochange', {
          detail: 'The model left the shot as it was. Try saying it more directly, e.g. "key light 0.3" or "cut every 1 s".',
          actions: ['retry'],
        });
        return;
      }
      aiUndo = { changed: result, before: shots[current] };
      // A camera the AI moved is its own: don't keep forcing its end target.
      if (result.locks?.follow && JSON.stringify(result.to) !== JSON.stringify(shot().to)) delete result.locks.follow;
      shots[current] = result;
      save();
      select(current);
      const list = changed.length > 1 ? `${changed.slice(0, -1).join(', ')} and ${changed.at(-1)}` : changed[0];
      setState('done', { detail: `Changed ${list} (${secs} s).`, actions: ['undo'] });
    }
  } catch (err) {
    if (err.name === 'AbortError') setState('stopped', { detail: 'Nothing was changed.', actions: ['retry'] });
    else {
      console.error(err);
      setState('error', { detail: explain(err), raw: err.message ?? String(err), actions: ['retry'] });
    }
  } finally {
    clearInterval(aiTimer);
    $('ai-state-time').textContent = '';
    aiBusy = null;
    btn.textContent = label;
    aiButtons(true);
  }
}
$('ai-new').onclick = () => runAi('new');
$('ai-edit').onclick = () => runAi('edit');
$('ai-retry').onclick = () => aiLast && runAi(aiLast.mode, aiLast.text);
$('ai-open').onclick = () => {
  const i = shots.indexOf(aiAdded);
  if (i >= 0) select(i);
  $('ai-open').hidden = true;
};
$('ai-undo').onclick = () => {
  if (!aiUndo) return;
  // Only the AI's own shot: other edits made since stay.
  const i = shots.indexOf(aiUndo.added ?? aiUndo.changed);
  if (i >= 0) {
    if (aiUndo.added) {
      shots.splice(i, 1);
      if (current > i || current >= shots.length) current = Math.max(0, current - 1);
    } else shots[i] = aiUndo.before;
  }
  aiUndo = null;
  aiAdded = null;
  save();
  select(current);
  setState('done', { detail: i >= 0 ? 'Undone.' : 'That shot is already gone; nothing to undo.' });
};
$('ai-text').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) runAi('new');
});

// ---- transport -----------------------------------------------------------
const slider = $('time');
function setPlaying(p) {
  playing = p;
  $('play').textContent = p ? 'Pause' : 'Play';
}
$('play').onclick = () => setPlaying(!playing);
slider.oninput = () => {
  t = Number(slider.value) * shot().duration;
  setPlaying(false);
};
$('free').onchange = (e) => setFree(e.target.checked);
$('setfrom').onclick = () => viewToShot('from');
$('setto').onclick = () => viewToShot('to');
$('gofrom').onclick = () => goTo('from');
$('goto').onclick = () => goTo('to');
$('still').onclick = () => {
  teaser.render();
  canvas.toBlob((b) => download(b, `${fileBase(current)}_${t.toFixed(2)}s.png`), 'image/png');
};
$('export').onclick = () => exportShots([current]);
$('exportall').onclick = () => exportShots(shots.map((_, i) => i));
const status = (msg) => ($('status').textContent = msg);

addEventListener('keydown', (e) => {
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) && e.target.type !== 'range') return;
  const fps = Number($('fps').value);
  if (e.code === 'Space') {
    e.preventDefault();
    setPlaying(!playing);
  }
  if (e.code === 'ArrowRight') t = Math.min(shot().duration, t + (e.shiftKey ? 1 / fps : 1));
  if (e.code === 'ArrowLeft') t = Math.max(0, t - (e.shiftKey ? 1 / fps : 1));
  if (e.code === 'ArrowUp') select(current - 1);
  if (e.code === 'ArrowDown') select(current + 1);
});

// ---- GUI -----------------------------------------------------------------
// The panel on the right: the selected shot on top, the look shared by all
// shots below. Every control has a tooltip; double-clicking a control's name
// resets it. Folders stay open or closed across shots and reloads.
const UI_KEY = 'gg-s5-ui';
const uiState = load(UI_KEY) ?? { open: {} };
const saveUi = () => !bare && localStorage.setItem(UI_KEY, JSON.stringify(uiState));
function folder(parent, title, openByDefault = true) {
  const f = parent.addFolder(title);
  // Keyed by panel, not by the shot's title, so it carries across shots.
  const key = `${parent === shotGui ? 'shot' : parent === lookGui ? 'look' : parent._title}/${title}`;
  if (!(uiState.open[key] ?? openByDefault)) f.close();
  f.onOpenClose((g) => {
    if (g !== f) return;
    uiState.open[key] = !g._closed;
    saveUi();
  });
  return f;
}
/** Adds a tooltip and double-click-to-reset to a controller. */
function decorate(c, help, reset) {
  const tip = help + (reset === undefined ? '' : `\nDouble-click the name to reset (${reset}).`);
  c.domElement.title = tip;
  if (reset !== undefined) {
    c.$name.style.cursor = 'pointer';
    c.$name.addEventListener('dblclick', () => {
      c.setValue(reset);
      c.updateDisplay();
    });
  }
  return c;
}
const SHOT_DEFAULT = defaultShot();

const shotGui = new GUI({ container: $('panel'), title: 'Shot' });
const lookGui = new GUI({ container: $('panel'), title: 'Look · all shots' });
if (!(uiState.open['look'] ?? false)) lookGui.close();
lookGui.onOpenClose((g) => {
  if (g !== lookGui) return;
  uiState.open.look = !g._closed;
  saveUi();
});
// The clip library sits between the shot and the look panels.
library = createClipLibrary({ container: $('panel'), before: lookGui.domElement, teaser, status, initial: initialClips, onSave: save });
if (!(uiState.open.clips ?? true)) library.gui.close();
library.gui.onOpenClose((g) => {
  if (g !== library.gui) return;
  uiState.open.clips = !g._closed;
  saveUi();
});
// Collapse all: closes every panel and folder (saved like any other folder).
// With everything closed it expands the panels and their top folders.
const topPanels = () => [shotGui, library.gui, lookGui];
function updateCollapseAll() {
  const anyOpen = topPanels().some((g) => !g._closed);
  const btn = $('collapse-all');
  btn.textContent = anyOpen ? 'Collapse all' : 'Expand all';
  btn.title = anyOpen ? 'Close every panel and folder on this side.' : 'Open the panels and their main folders.';
}
$('collapse-all').onclick = () => {
  const anyOpen = topPanels().some((g) => !g._closed);
  for (const g of topPanels()) {
    if (anyOpen) {
      g.foldersRecursive().forEach((f) => f.close());
      g.close();
    } else {
      g.open();
      g.folders.forEach((f) => f.open());
    }
  }
  updateCollapseAll();
};
// (lil-gui keeps one handler per panel: keep the one that saves its state.)
for (const g of topPanels()) {
  const saveState = g._onOpenClose;
  g.onOpenClose((changed) => {
    saveState?.call(g, changed);
    updateCollapseAll();
  });
}
updateCollapseAll();
// The free camera and Set / View buttons live in the shot's Camera folder,
// which is rebuilt with the shot: keep the one element and move it in.
const camTools = $('camtools');
const refreshGui = () => {
  [shotGui, lookGui].forEach((g) => g.controllersRecursive().forEach((c) => c.updateDisplay()));
  pairRows.forEach((r) => r.update());
};

// ---- Start / end pairs ------------------------------------------------------
// One row per value that has a start and an end (lens, camera x/y/z...): the
// two numbers side by side with a lock between them. Locked, the two stay the
// same (editing either sets both). Locks are saved with the shot (s.locks).
const LOCK_SVG = (on) =>
  `<svg viewBox="0 0 12 14" width="10" height="12" aria-hidden="true"><rect x="1.5" y="6" width="9" height="7" rx="1" fill="currentColor"/><path d="${
    on ? 'M3.5 6V4a2.5 2.5 0 0 1 5 0v2' : 'M3.5 6V4a2.5 2.5 0 0 1 5 0'
  }" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`;
const lockId = (key, index) => (index === undefined ? key : `${key}${index}`);
/** Reads and writes one end's value of a pair. */
function pairAccess(s, end, key, index) {
  return index === undefined
    ? { get: () => s[end][key], set: (v) => (s[end][key] = v) }
    : { get: () => s[end][key][index], set: (v) => (s[end][key][index] = v) };
}
function pairRow(parent, s, { label, key, index, min, max, step, reset, help, header }) {
  const decimals = step >= 1 ? 0 : 2;
  const id = lockId(key, index);
  const ends = { from: pairAccess(s, 'from', key, index), to: pairAccess(s, 'to', key, index) };
  const el = document.createElement('div');
  el.className = 'pair' + (header ? ' with-header' : '');
  el.title = help + (reset === undefined ? '' : `\nDouble-click the name to reset both (${reset}).`) +
    '\nDrag a number sideways to scrub; arrow keys step (Shift = ×10).';
  el.innerHTML = `
    ${header ? '<div class="pair-head"><span></span><span>start</span><span></span><span>end</span></div>' : ''}
    <div class="pair-row">
      <div class="pair-name">${label}</div>
      <input class="pair-num" data-end="from" inputmode="decimal" aria-label="${label} at start">
      <button class="pair-lock" type="button"></button>
      <input class="pair-num" data-end="to" inputmode="decimal" aria-label="${label} at end">
    </div>`;
  const inputs = [...el.querySelectorAll('.pair-num')];
  const lockBtn = el.querySelector('.pair-lock');
  const locked = () => !!s.locks?.[id];
  // While the target follows the camera, the target's end is worked out
  // from the camera's move: shown, but not editable or lockable.
  const derived = () => key === 'look' && !!s.locks?.follow;
  const clamp = (v) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const update = () => {
    for (const inp of inputs) if (document.activeElement !== inp) inp.value = ends[inp.dataset.end].get().toFixed(decimals);
    const on = locked();
    lockBtn.innerHTML = LOCK_SVG(on);
    lockBtn.classList.toggle('on', on);
    lockBtn.title = on ? 'Locked: start and end stay the same. Click to unlock.' : 'Click to lock: the end becomes the same as the start, and they stay in sync.';
    lockBtn.setAttribute('aria-pressed', on);
    el.classList.toggle('locked', on);
    const d = derived();
    el.classList.toggle('derived', d);
    inputs[1].disabled = d;
    lockBtn.disabled = d;
    if (d) lockBtn.title = 'The target follows the camera (lock above), so its end is worked out from the camera\'s move.';
  };
  const changed = () => {
    if (s.locks?.follow) {
      s.to.look = endLook(s);
      pairRows.forEach((r) => r.update());
    }
    save();
    renderList();
    updateCamBadge();
  };
  const setValue = (end, v) => {
    if (!Number.isFinite(v)) return update();
    v = +clamp(v).toFixed(4);
    ends[end].set(v);
    if (locked()) ends[end === 'from' ? 'to' : 'from'].set(v);
    update();
    changed();
  };
  lockBtn.onclick = () => {
    s.locks = { ...s.locks, [id]: !locked() };
    if (locked()) ends.to.set(ends.from.get());
    update();
    changed();
  };
  for (const inp of inputs) {
    const end = inp.dataset.end;
    inp.addEventListener('change', () => setValue(end, parseFloat(inp.value)));
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') inp.blur();
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      setValue(end, ends[end].get() + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
      inp.value = ends[end].get().toFixed(decimals);
    });
    // Drag sideways to scrub, like the sliders; a plain click edits the text.
    inp.addEventListener('pointerdown', (e) => {
      if (document.activeElement === inp) return;
      e.preventDefault();
      const x0 = e.clientX;
      const v0 = ends[end].get();
      const perPx = Math.max(step, (max - min) / 800); // Shift = finer
      let dragged = false;
      const move = (ev) => {
        const dx = ev.clientX - x0;
        if (!dragged && Math.abs(dx) < 3) return;
        dragged = true;
        document.body.classList.add('scrubbing');
        setValue(end, v0 + dx * perPx * (ev.shiftKey ? 0.1 : 1));
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        document.body.classList.remove('scrubbing');
        if (!dragged) {
          inp.focus();
          inp.select();
        }
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }
  if (reset !== undefined)
    el.querySelector('.pair-name').addEventListener('dblclick', () => {
      ends.from.set(reset);
      ends.to.set(reset);
      update();
      changed();
    });
  parent.$children.append(el);
  update();
  const row = {
    el,
    update,
    /** Whether this row's value differs between two snapshots of one end. */
    differs: (a, b) => (index === undefined ? a[key] !== b[key] : a[key][index] !== b[key][index]),
    flash: (end) => {
      const inp = inputs.find((i) => i.dataset.end === end);
      inp.classList.remove('flash');
      void inp.offsetWidth;
      inp.classList.add('flash');
    },
  };
  pairRows.push(row);
  return row;
}

/**
 * The "target follows camera" lock: the camera keeps the start's direction
 * through the move instead of turning to a separate end target. Saved as
 * locks.follow; Set start / Set end turn it off, like the other locks.
 */
function followRow(parent, s) {
  const el = document.createElement('div');
  el.className = 'pair follow';
  el.title = 'Locked: the target moves with the camera, so the camera keeps the start\'s direction and doesn\'t swivel. The end target is worked out from the move.\nUnlocked: the camera turns from the start target to the end target.';
  el.innerHTML = `<div class="pair-row"><div class="pair-name">target follows camera</div><button class="pair-lock" type="button"></button></div>`;
  const btn = el.querySelector('.pair-lock');
  const update = () => {
    const on = !!s.locks?.follow;
    btn.innerHTML = LOCK_SVG(on);
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on);
    btn.setAttribute('aria-label', 'Target follows camera');
    el.classList.toggle('locked', on);
  };
  btn.onclick = () => {
    const on = !s.locks?.follow;
    s.locks = { ...s.locks, follow: on };
    if (on) {
      // Per-axis target locks would fight the follow lock.
      for (const i of [0, 1, 2]) delete s.locks[`look${i}`];
      s.to.look = endLook(s);
    }
    save();
    renderList();
    pairRows.forEach((r) => r.update());
    updateCamBadge();
    status(on ? 'The target follows the camera: no swivel.' : 'The camera turns from the start target to the end target again.');
  };
  parent.$children.append(el);
  update();
  pairRows.push({ el, update, differs: () => false, flash() {} });
}

let shotControls = [];
let pairRows = [];
function buildShotGui() {
  for (const c of shotControls) c.destroy();
  for (const r of pairRows) r.el.remove();
  pairRows = [];
  for (const f of [...shotGui.folders]) f.destroy();
  shotControls = [];
  const s = shot();
  shotGui.title(`${String(current + 1).padStart(2, '0')} · ${s.name}`);
  const add = (parent, obj, prop, args, label, help, reset = SHOT_DEFAULT[prop]) => {
    const c = decorate(parent.add(obj, prop, ...args).name(label), help, reset);
    if (parent === shotGui) shotControls.push(c);
    return c;
  };
  add(shotGui, s, 'name', [], 'name', 'The shot\'s name (also in the exported file name).', undefined).onChange(() =>
    shotGui.title(`${String(current + 1).padStart(2, '0')} · ${s.name}`),
  );
  add(shotGui, s, 'duration', [0.5, 30, 0.5], 'duration (s)', 'How long the shot is.');

  const cam = folder(shotGui, 'Camera');
  cam.$children.append(camTools);
  add(cam, s, 'ease', [['linear', 'inOut', 'out', 'in']], 'camera ease', 'How the camera moves from start to end: linear = constant speed, inOut = smooth start and stop, out = fast then slowing, in = slow then speeding up.');
  pairRow(cam, s, { label: 'lens (°)', key: 'fov', min: 8, max: 90, step: 1, reset: 32, header: true,
    help: 'Field of view at the start and end: 18 = long lens, 32 = normal, 45 = wide. Different = a zoom.' });
  followRow(cam, s);
  decorate(cam.add(freeCam, 'fov', 8, 90, 1).name('free cam lens').onChange(() => updateCamBadge()), 'Field of view of the free camera; Set start / Set end copy it into the shot.', 32);

  const light = folder(shotGui, 'Light');
  add(light, s, 'key', [0, 3, 0.05], 'key light', 'The white front light. 0 = silhouette, 1 = normal.');
  add(light, s, 'rim', [0, 3, 0.05], 'red rim', 'The red backlights that outline the trophy.');
  add(light, s, 'glow', [0, 3, 0.05], 'red glow', 'The soft red glow behind the trophy.');
  const sweep = add(light, s, 'sweep', [0, 3, 0.05], 'sweep light', 'A spotlight that moves across during the shot. 0 = off.');
  const sweepFrom = add(light, s, 'sweepFrom', [-4, 4, 0.1], 'sweep from x', 'Where the sweep light starts (left is negative).');
  const sweepTo = add(light, s, 'sweepTo', [-4, 4, 0.1], 'sweep to x', 'Where the sweep light ends.');
  add(light, s, 'flashes', [], 'flashes at (s)', 'Light hits, in seconds from the start of the shot: "0.5, 1.25". Empty = none.');

  const room = folder(shotGui, 'Room');
  add(room, s, 'use', [], 'use clips', 'Which clips this shot shows, by their number in Clips · all shots: "1, 3" or "2-4". Empty = all of them.');
  add(room, s, 'floor', [], 'floor', 'Off = no floor: the trophy floats in a void, with only the walls around it.');
  add(room, s, 'clips', [0, 2, 0.05], 'walls', 'Brightness of the video walls behind the trophy. 0 = dark, 0.5 = normal, 1 = bright.');
  add(room, s, 'reflections', [0, 3, 0.05], 'in the chrome', 'Brightness of the clips seen reflected in the trophy (from screens the camera never sees).');
  add(room, s, 'cutEvery', [0, 10, 0.25], 'cut every (s)', 'Seconds between clip changes on the walls. 0 = never cut.');
  add(room, s, 'clipStart', [0, 600, 0.5], 'clip offset (s)', 'Where in the clips this shot starts, so shots can show different moments.');

  const lens = folder(shotGui, 'Focus & finish');
  add(lens, s, 'aperture', [0, 10, 0.1], 'depth of field', 'How blurred things away from the focus get. 0 = all sharp, 3 = normal, 6+ = very soft.');
  // (Saved as 'date', the text's old name; shown as 'text'.)
  const focus = add(lens, s, 'focus', [{ look: 'look', text: 'date', rack: 'rack' }], 'focus on', 'look = what the camera looks at; text = the on-screen text; rack = pull focus from the subject to the text.');
  const rackStart = add(lens, s, 'rackStart', [0, 30, 0.1], 'rack from (s)', 'When the focus pull starts.');
  const rackEnd = add(lens, s, 'rackEnd', [0, 30, 0.1], 'rack to (s)', 'When the focus pull ends.');
  add(lens, s, 'bloom', [0, 3, 0.05], 'bloom', 'Glow around bright highlights. 0.9 = normal.');
  add(lens, s, 'dust', [0, 3, 0.05], 'dust', 'Dust floating in the light. 1 = normal.');
  add(lens, s, 'fadeIn', [0, 10, 0.1], 'fade in (s)', 'Fade from black at the start. 0 = none.');
  add(lens, s, 'fadeOut', [0, 10, 0.1], 'fade out (s)', 'Fade to black at the end. 0 = none.');

  const date = folder(shotGui, 'Text');
  const reveal = add(date, s, 'reveal', [['off', 'on', 'type']], 'show', 'off, on (shown the whole shot) or type (types out over 3 s).');
  const revealStart = add(date, s, 'revealStart', [0, 30, 0.1], 'type from (s)', 'When the text starts typing out.');
  decorate(date.add(settings, 'textMain').name('main line'), 'The big line. The same in every shot.', SETTINGS_DEFAULT.textMain);
  decorate(date.add(settings, 'textSub').name('small line'), 'The small line under the rule. The same in every shot.', SETTINGS_DEFAULT.textSub);

  const nums = folder(cam, 'Position numbers', false);
  const AXES = ['x', 'y', 'z'];
  for (const k of ['pos', 'look'])
    AXES.forEach((axis, i) =>
      pairRow(nums, s, {
        label: `${k === 'pos' ? 'camera' : 'target'} ${axis}`,
        key: k,
        index: i,
        min: -10,
        max: 10,
        step: 0.01,
        header: k === 'pos' && i === 0,
        help: `${k === 'pos' ? 'Where the camera is' : 'The point the camera looks at'} (${axis}${axis === 'y' ? ', up' : axis === 'z' ? ', towards the front' : ''}), at the start and end. Easier: use the free camera and Set start / Set end.`,
      }),
    );

  // Show only the controls that do something with the current settings.
  const sync = () => {
    sweepFrom.show(s.sweep > 0);
    sweepTo.show(s.sweep > 0);
    rackStart.show(s.focus === 'rack');
    rackEnd.show(s.focus === 'rack');
    revealStart.show(s.reveal === 'type');
  };
  for (const c of [sweep, focus, reveal]) c.onChange(sync);
  sync();
}
shotGui.onChange(() => {
  save();
  renderList();
});

const lookAdd = (parent, prop, args, label, help) =>
  decorate(parent.add(settings, prop, ...args).name(label), help, SETTINGS_DEFAULT[prop]);
decorate(
  lookGui
    .add({ quality }, 'quality', [0.5, 0.75, 1])
    .name('preview quality')
    .onChange((q) => {
      quality = q;
      fitPreview();
    }),
  'Resolution of the preview only (exports are always full quality). Lower = smoother playback.',
);
lookAdd(lookGui, 'exposure', [0.2, 3, 0.05], 'exposure', 'Overall brightness of every shot.');
const tg = folder(lookGui, 'Trophy', false);
lookAdd(tg, 'wreathMm', [0.5, 40, 0.5], 'wreath (mm)', `Thickness of the wreath and controller, taking the trophy as ${TROPHY_CM} cm tall.`).onFinishChange(() => teaser.rebuildTrophy());
lookAdd(tg, 'baseMm', [5, 120, 1], 'base depth (mm)', 'Depth of the base.').onFinishChange(() => teaser.rebuildTrophy());
decorate(tg.addColor(settings, 'trophyColor').name('colour'), 'The trophy\'s colour.', SETTINGS_DEFAULT.trophyColor);
lookAdd(tg, 'metalness', [0, 1, 0.01], 'metalness', '1 = chrome, lower = painted.');
lookAdd(tg, 'roughness', [0, 1, 0.01], 'roughness', '0 = mirror, higher = brushed / satin.');
lookAdd(tg, 'envIntensity', [0, 5, 0.05], 'reflections', 'How strongly the trophy reflects the room and clips.');
lookAdd(tg, 'softboxes', [0, 3, 0.05], 'softbox highlights', 'The long highlights from the (unseen) softboxes.');
const cg = folder(lookGui, 'Room', false);
lookAdd(cg, 'layout', [['walls', 'ring']], 'clip layout', 'walls = four curved video walls; ring = separate screens.');
lookAdd(cg, 'showScreens', [], 'show clips', 'Turn all clips off, e.g. to judge the lighting.');
lookAdd(cg, 'clips', [0, 3, 0.05], 'walls ×', 'Multiplies every shot\'s wall brightness.');
lookAdd(cg, 'reflections', [0, 3, 0.05], 'in the chrome ×', 'Multiplies every shot\'s reflected clips.');
lookAdd(cg, 'aperture', [0, 4, 0.05], 'depth of field ×', 'Multiplies every shot\'s depth of field.');
const pg = folder(lookGui, 'Finish', false);
lookAdd(pg, 'bloom', [0, 3, 0.05], 'bloom ×', 'Multiplies every shot\'s bloom.');
lookAdd(pg, 'vignette', [0, 1.5, 0.05], 'vignette', 'Darkening towards the corners.');
lookAdd(pg, 'floorMirror', [0, 1, 0.01], 'floor mirror', 'How much the floor reflects.');
lookAdd(pg, 'dust', [0, 3, 0.05], 'dust ×', 'Multiplies every shot\'s dust.');
lookGui.onChange(save);

renderList();
buildShotGui();

// ---- the project file, continued ----------------------------------------------
// First run with the dev server: create project.json from what the browser had.
if (fromServer?.missing) {
  fileWritable = true;
  writeProject();
}
if (fileError) status(`project.json has an error (${fileError}). Using the browser's copy until it's fixed.`);

/** Take in a project read from disk (it was edited outside the tool). */
function applyProject(data) {
  const thickness = `${settings.wreathMm}/${settings.baseMm}`;
  if (Array.isArray(data.shots) && data.shots.length) {
    // Tag the shots that are new or changed, like the AI Director's.
    const key = (s) => JSON.stringify({ ...s, aiNew: undefined });
    const before = new Set(shots.map(key));
    shots = data.shots.map((s) => defaultShot(s));
    for (const s of shots) if (!before.has(key(s))) s.aiNew = true;
  }
  if (data.settings && typeof data.settings === 'object') Object.assign(settings, data.settings);
  if (data.clips) library.setList(data.clips);
  if (`${settings.wreathMm}/${settings.baseMm}` !== thickness) teaser.rebuildTrophy();
  window.teaser.shots = shots;
  current = Math.min(current, shots.length - 1);
  t = Math.min(t, shot().duration);
  saveLocal();
  renderList();
  buildShotGui();
  refreshGui();
}
import.meta.hot?.on('project:changed', async () => {
  const r = await fetchProject();
  if (!r?.text || r.text === fileText) return; // our own save, or no change
  let data;
  try {
    data = JSON.parse(r.text);
  } catch (err) {
    fileWritable = false;
    status(`project.json has an error (${err.message}). Fix it and the tool reloads it.`);
    return;
  }
  fileText = r.text;
  fileWritable = true;
  applyProject(data);
  status('Reloaded project.json: it changed on disk.');
});

// ---- loop ----------------------------------------------------------------
async function draw() {
  const s = sampleShot(shot(), t);
  if (controls.enabled) {
    teaser.camera.fov = freeCam.fov;
    teaser.camera.updateProjectionMatrix();
    controls.update();
  }
  await teaser.update(t, s, false);
  teaser.render();
  slider.value = t / shot().duration;
  const fps = Number($('fps').value);
  $('readout').textContent = `${t.toFixed(2)} / ${shot().duration}s · frame ${Math.round(t * fps)}`;
}

let last = performance.now();
let busy = false;
async function loop(now) {
  requestAnimationFrame(loop);
  const dt = (now - last) / 1000;
  last = now;
  if (exporting || busy) return;
  if (playing) {
    t += dt;
    if (t >= shot().duration) t = 0;
  }
  busy = true;
  try {
    await draw();
  } finally {
    busy = false;
  }
}
requestAnimationFrame(loop);

// ---- export --------------------------------------------------------------
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
const fileBase = (i) =>
  `gg-s5_${String(i + 1).padStart(2, '0')}-${shots[i].name
    .toLowerCase()
    .replace(/[^a-z0-9æøå]+/g, '-')
    .replace(/^-|-$/g, '')}`;

/*
 * Frame-accurate: time advances by exactly 1/fps per frame, and each frame is
 * fully rendered (videos seeked and decoded) before it's encoded, however
 * long that takes. The free camera is ignored: export renders the shot's move.
 */

// Encoding presets. "high" / "max" use constant quality (a fixed quantizer,
// like ffmpeg's -qp / CRF: lower is better, 0–51 for H.264), so the file is as
// big as the picture needs. Encoders without quantizer support (some browsers) fall
// back to the bitrate, given in bits per pixel per frame.
const ENCODING = {
  high: { quantizer: 12, bpp: 1.5, label: 'constant quality' },
  max: { quantizer: 6, bpp: 2.5, label: 'constant quality, max' },
  small: { bpp: 0.6, label: 'bitrate' },
};
const MAX_BITRATE = 480e6;

async function exportShots(indices) {
  const [w, h] = $('res').value.split('x').map(Number);
  const fps = Number($('fps').value);
  const enc = ENCODING[$('enc').value];
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9'], { width: w, height: h });
  if (!codec) {
    status('This browser cannot encode video (use Chrome or Edge).');
    return;
  }
  // Supersampling: render k times bigger and scale down (k = 2, or less if
  // the GPU can't render that big). Then MSAA isn't needed.
  const k = $('aa').value === 'ssaa' ? Math.max(1, Math.min(2, teaser.maxSize / w, teaser.maxSize / h)) : 1;
  const rw = Math.round(w * k);
  const rh = Math.round(h * k);
  let frameCanvas = canvas;
  if (k > 1) {
    frameCanvas = document.createElement('canvas');
    frameCanvas.width = w;
    frameCanvas.height = h;
  }
  const ctx = k > 1 ? frameCanvas.getContext('2d', { alpha: false }) : null;
  if (ctx) ctx.imageSmoothingQuality = 'high';

  const wasFree = controls.enabled;
  if (wasFree) setFree(false);
  exporting = true;
  setPlaying(false);
  document.body.classList.add('exporting');
  teaser.setSize(rw, rh, 1, { msaa: k === 1 });
  const results = [];
  try {
    for (const [n, i] of indices.entries()) {
      const s = shots[i];
      const output = new Output({
        format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
        target: new BufferTarget(),
      });
      const bitrate = Math.min(MAX_BITRATE, Math.round(w * h * fps * enc.bpp));
      const quality = new Quality(enc.quantizer !== undefined ? { quantizer: enc.quantizer, bitrate } : { bitrate });
      let mode = '';
      const source = new CanvasSource(frameCanvas, {
        codec,
        quality,
        onEncoderConfig: (c) => (mode = c.bitrateMode === 'quantizer' ? enc.label : `${Math.round(bitrate / 1e6)} Mbit/s target`),
      });
      output.addVideoTrack(source, { frameRate: fps });
      // One audio track per video clip the shot uses (none for placeholders).
      const audio = $('audio').checked ? await addClipAudio(output, s, teaser.clips) : null;
      await output.start();
      const frames = Math.round(s.duration * fps);
      const started = performance.now();
      for (let f = 0; f < frames; f++) {
        const ft = f / fps;
        await teaser.update(ft, sampleShot(s, ft), true);
        teaser.render();
        if (ctx) ctx.drawImage(canvas, 0, 0, w, h);
        await source.add(ft, 1 / fps);
        if (f % 5 === 0) {
          const el = (performance.now() - started) / 1000;
          const left = Math.round((el / (f + 1)) * (frames - f));
          status(
            `Exporting shot ${n + 1}/${indices.length} (${s.name}) at ${w}×${h}${k > 1 ? ` (rendered ${rw}×${rh})` : ''}: frame ${f + 1}/${frames} · ~${left}s left`,
          );
          await new Promise((r) => setTimeout(r)); // let the page breathe
        }
      }
      if (audio?.tracks.length) {
        status(`Exporting shot ${n + 1}/${indices.length} (${s.name}): audio, ${audio.tracks.length} track${audio.tracks.length > 1 ? 's' : ''}…`);
        await audio.write();
      }
      await output.finalize();
      const buffer = output.target.buffer;
      results.push({ bytes: buffer.byteLength, seconds: s.duration, mode, audio: audio?.tracks.length ?? 0 });
      download(new Blob([buffer], { type: 'video/mp4' }), `${fileBase(i)}_${w}x${h}_${fps}fps.mp4`);
    }
    const bytes = results.reduce((a, r) => a + r.bytes, 0);
    const secs = results.reduce((a, r) => a + r.seconds, 0);
    const tracks = Math.max(...results.map((r) => r.audio));
    status(
      `Done: ${indices.length} shot${indices.length > 1 ? 's' : ''} · ${codec === 'avc' ? 'H.264' : codec.toUpperCase()}, ${results[0].mode} · ${Math.round((bytes * 8) / secs / 1e6)} Mbit/s · ${(bytes / 1e6).toFixed(0)} MB${tracks ? ` · up to ${tracks} audio track${tracks > 1 ? 's' : ''} (one per clip)` : ''}.`,
    );
  } catch (err) {
    status(`Export failed: ${err.message}`);
    console.error(err);
  } finally {
    exporting = false;
    document.body.classList.remove('exporting');
    fitPreview();
    if (wasFree) setFree(true);
  }
}

// Hook for scripts/render-frames.mjs (headless renders of the presets).
window.teaser = {
  async renderAt(index, time) {
    exporting = true;
    await teaser.update(time, sampleShot(shots[index], time), true);
    teaser.render();
  },
  shots,
};
window.teaserReady = true;
