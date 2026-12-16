import GUI from 'lil-gui';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, getFirstEncodableVideoCodec } from 'mediabunny';
import { PRESETS, defaultShot, sampleShot } from './shots.js';
import { createTeaser, settings, TROPHY_CM } from './scene.js';
import { aiShot, detectEngine } from './ai-shot.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const canvas = $('c');
const stage = $('stage');
const bare = params.get('ui') === '0';
if (bare) document.body.classList.add('bare');

// ---- state (kept in the browser between sessions) -------------------------
const SHOTS_KEY = 'gg-s5-shots';
const SETTINGS_KEY = 'gg-s5-settings';
const clone = (x) => JSON.parse(JSON.stringify(x));
const load = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
// Headless renders always use the presets, so they don't depend on what's saved.
let shots = (!bare && load(SHOTS_KEY)) || clone(PRESETS);
shots = shots.map((s) => defaultShot(s)); // fills fields added since it was saved
if (!bare) Object.assign(settings, load(SETTINGS_KEY) ?? {});
let current = 0;
let t = 0;
let playing = false;
let exporting = false;
let quality = 0.75;
const save = () => {
  if (bare) return;
  localStorage.setItem(SHOTS_KEY, JSON.stringify(shots));
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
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
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
  }
}
function viewToShot(which) {
  const p = teaser.camera.position;
  const l = controls.target;
  const r = (v) => Math.round(v * 1000) / 1000;
  shot()[which] = {
    pos: [r(p.x), r(p.y), r(p.z)],
    look: [r(l.x), r(l.y), r(l.z)],
    fov: freeCam.fov,
  };
  save();
  buildShotGui();
  status(`Shot ${which === 'from' ? 'start' : 'end'} set from the view.`);
}
function goTo(which) {
  const v = shot()[which];
  setFree(true);
  teaser.camera.position.set(...v.pos);
  controls.target.set(...v.look);
  freeCam.fov = v.fov;
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
}

// ---- shot list -------------------------------------------------------------
function renderList() {
  const list = $('shots');
  list.innerHTML = '';
  shots.forEach((s, i) => {
    const li = document.createElement('li');
    li.className = i === current ? 'on' : '';
    li.innerHTML = `<span class="n">${String(i + 1).padStart(2, '0')}</span><span class="name"></span><span class="d">${s.duration}s</span>`;
    li.querySelector('.name').textContent = s.name;
    li.onclick = () => select(i);
    list.append(li);
  });
}
function select(i) {
  current = Math.max(0, Math.min(shots.length - 1, i));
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
    new Blob([JSON.stringify({ shots, settings }, null, 2)], { type: 'application/json' }),
    'gg-s5-shots.json',
  );
$('loadjson').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const data = JSON.parse(await f.text());
  shots = (data.shots ?? data).map((s) => defaultShot(s));
  if (data.settings) Object.assign(settings, data.settings);
  teaser.rebuildTrophy();
  save();
  select(0);
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
};
$('reset').onclick = () => {
  if (!confirm('Replace all shots with the presets? (Save JSON first to keep yours.)')) return;
  shots = clone(PRESETS);
  save();
  select(0);
};

// ---- AI shot ---------------------------------------------------------------
let aiEngine = null;
let aiBusy = null; // AbortController while a request runs
let aiUndo = null; // { shots, current } before the last AI change
const aiStatus = (msg) => ($('ai-status').textContent = msg);
const aiButtons = (on) => ['ai-new', 'ai-edit'].forEach((id) => ($(id).disabled = !on));
const aiReady = detectEngine().then((e) => {
  aiEngine = e;
  if (!e) {
    aiButtons(false);
    aiStatus(
      'No on-device model here: needs Chrome 148+ (built-in AI) or a browser with WebGPU. In Firefox, check about:support → WebGPU.',
    );
  } else if (e.id === 'chrome') {
    aiStatus(
      e.state === 'available'
        ? "Chrome's built-in model, ready."
        : "Chrome's built-in model; it downloads on first use.",
    );
  } else {
    aiStatus('In-browser model (WebGPU). The first use downloads about 1 GB, then it is cached.');
  }
});

async function runAi(mode) {
  if (aiBusy) {
    aiBusy.abort();
    return;
  }
  const text = $('ai-text').value.trim();
  if (!text) {
    aiStatus('Describe the shot first.');
    return;
  }
  await aiReady;
  if (!aiEngine) return;
  aiBusy = new AbortController();
  const btn = $(mode === 'new' ? 'ai-new' : 'ai-edit');
  const label = btn.textContent;
  btn.textContent = 'Stop';
  $(mode === 'new' ? 'ai-edit' : 'ai-new').disabled = true;
  aiStatus('Thinking…');
  const started = performance.now();
  try {
    const result = await aiShot(text, {
      engine: aiEngine,
      current: mode === 'edit' ? shot() : null,
      onProgress: aiStatus,
      signal: aiBusy.signal,
    });
    aiUndo = { shots: clone(shots), current };
    if (mode === 'new') shots.splice(current + 1, 0, result);
    else shots[current] = result;
    save();
    select(mode === 'new' ? current + 1 : current);
    $('ai-undo').hidden = false;
    const secs = ((performance.now() - started) / 1000).toFixed(1);
    aiStatus(`${mode === 'new' ? 'Added' : 'Changed'} "${result.name}" (${secs}s). Tweak it on the right, or Undo.`);
  } catch (err) {
    if (err.name === 'AbortError') aiStatus('Stopped.');
    else {
      aiStatus(`AI failed: ${err.message}`);
      console.error(err);
    }
  } finally {
    aiBusy = null;
    btn.textContent = label;
    aiButtons(true);
  }
}
$('ai-new').onclick = () => runAi('new');
$('ai-edit').onclick = () => runAi('edit');
$('ai-undo').onclick = () => {
  if (!aiUndo) return;
  shots = aiUndo.shots;
  aiUndo = null;
  $('ai-undo').hidden = true;
  save();
  select(current >= shots.length ? shots.length - 1 : current);
  aiStatus('Undone.');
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
const gui = new GUI({ title: 'Shot', width: 300 });
let shotFolder = null;
function buildShotGui() {
  shotFolder?.destroy();
  const s = shot();
  const f = (shotFolder = gui.addFolder(`${String(current + 1).padStart(2, '0')} · ${s.name}`));
  f.onChange(() => {
    save();
    renderList();
  });
  f.add(s, 'name');
  f.add(s, 'duration', 0.5, 30, 0.5).name('duration (s)');
  f.add(s, 'ease', ['linear', 'inOut', 'out', 'in']).name('camera ease');
  f.add(s.from, 'fov', 8, 90, 1).name('lens fov at start');
  f.add(s.to, 'fov', 8, 90, 1).name('lens fov at end');
  const light = f.addFolder('Light');
  light.add(s, 'key', 0, 3).name('key (front)');
  light.add(s, 'rim', 0, 3).name('rim (red back)');
  light.add(s, 'glow', 0, 3).name('red glow');
  light.add(s, 'sweep', 0, 3).name('sweep light');
  light.add(s, 'sweepFrom', -4, 4).name('sweep from x');
  light.add(s, 'sweepTo', -4, 4).name('sweep to x');
  light.add(s, 'flashes').name('flashes at (s)');
  const room = f.addFolder('Clips');
  room.add(s, 'clips', 0, 2).name('walls brightness');
  room.add(s, 'reflections', 0, 3).name('reflected clips');
  room.add(s, 'cutEvery', 0, 10, 0.25).name('cut every (s, 0 = never)');
  room.add(s, 'clipStart', 0, 600, 0.5).name('clip time offset (s)');
  const lens = f.addFolder('Lens & finish');
  lens.add(s, 'aperture', 0, 10).name('depth of field');
  lens.add(s, 'focus', ['look', 'date', 'rack']).name('focus on');
  lens.add(s, 'rackStart', 0, 30, 0.1).name('rack from (s)');
  lens.add(s, 'rackEnd', 0, 30, 0.1).name('rack to (s)');
  lens.add(s, 'bloom', 0, 3);
  lens.add(s, 'dust', 0, 3);
  lens.add(s, 'fadeIn', 0, 10, 0.1).name('fade in (s)');
  lens.add(s, 'fadeOut', 0, 10, 0.1).name('fade out (s)');
  const date = f.addFolder('Date');
  date.add(s, 'reveal', ['off', 'on', 'type']).name('date');
  date.add(s, 'revealStart', 0, 30, 0.1).name('type from (s)');
  const nums = f.addFolder('Camera numbers').close();
  for (const end of ['from', 'to']) {
    for (const k of ['pos', 'look'])
      ['x', 'y', 'z'].forEach((axis, i) => nums.add(s[end][k], i, -10, 10, 0.01).name(`${end} ${k} ${axis}`));
  }
}

const look = gui.addFolder('Look (all shots)').close();
look
  .add({ quality }, 'quality', [0.5, 0.75, 1])
  .name('preview quality')
  .onChange((q) => {
    quality = q;
    fitPreview();
  });
look.add(freeCam, 'fov', 8, 90, 1).name('free camera fov');
look.add(settings, 'exposure', 0.2, 3);
const tg = look.addFolder('Trophy');
tg.add(settings, 'wreathMm', 0.5, 40, 0.5)
  .name(`wreath (mm, ${TROPHY_CM} cm tall)`)
  .onFinishChange(() => teaser.rebuildTrophy());
tg.add(settings, 'baseMm', 5, 120, 1)
  .name('base depth (mm)')
  .onFinishChange(() => teaser.rebuildTrophy());
tg.addColor(settings, 'trophyColor').name('colour');
tg.add(settings, 'metalness', 0, 1);
tg.add(settings, 'roughness', 0, 1);
tg.add(settings, 'envIntensity', 0, 5).name('reflection strength');
tg.add(settings, 'softboxes', 0, 3).name('softbox highlights');
const cg = look.addFolder('Room');
cg.add(settings, 'layout', ['walls', 'ring']).name('clip layout');
cg.add(settings, 'showScreens').name('show clips');
cg.add(settings, 'clips', 0, 3).name('walls ×');
cg.add(settings, 'reflections', 0, 3).name('reflections ×');
cg.add(settings, 'aperture', 0, 4).name('depth of field ×');
const pg = look.addFolder('Finish');
pg.add(settings, 'bloom', 0, 3).name('bloom ×');
pg.add(settings, 'grain', 0, 0.3);
pg.add(settings, 'vignette', 0, 1.5);
pg.add(settings, 'floorMirror', 0, 1).name('floor mirror');
pg.add(settings, 'dust', 0, 3).name('dust ×');
look.onChange(save);
if (bare) gui.hide();

renderList();
buildShotGui();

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
async function exportShots(indices) {
  const [w, h] = $('res').value.split('x').map(Number);
  const fps = Number($('fps').value);
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9'], { width: w, height: h });
  if (!codec) {
    status('This browser cannot encode video (use Chrome or Edge).');
    return;
  }
  const wasFree = controls.enabled;
  if (wasFree) setFree(false);
  exporting = true;
  setPlaying(false);
  document.body.classList.add('exporting');
  teaser.setSize(w, h, 1);
  try {
    for (const [n, i] of indices.entries()) {
      const s = shots[i];
      const output = new Output({
        format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
        target: new BufferTarget(),
      });
      // A high bitrate: this is an intermediate for the edit, not a delivery file.
      const source = new CanvasSource(canvas, { codec, bitrate: Math.round(w * h * fps * 0.6) });
      output.addVideoTrack(source, { frameRate: fps });
      await output.start();
      const frames = Math.round(s.duration * fps);
      const started = performance.now();
      for (let f = 0; f < frames; f++) {
        const ft = f / fps;
        await teaser.update(ft, sampleShot(s, ft), true);
        teaser.render();
        await source.add(ft, 1 / fps);
        if (f % 5 === 0) {
          const el = (performance.now() - started) / 1000;
          const left = Math.round((el / (f + 1)) * (frames - f));
          status(
            `Exporting shot ${n + 1}/${indices.length} (${s.name}) at ${w}×${h}: frame ${f + 1}/${frames} · ~${left}s left`,
          );
          await new Promise((r) => setTimeout(r)); // let the page breathe
        }
      }
      await output.finalize();
      download(
        new Blob([output.target.buffer], { type: 'video/mp4' }),
        `${fileBase(i)}_${w}x${h}_${fps}fps.mp4`,
      );
    }
    status(`Done: ${indices.length} shot${indices.length > 1 ? 's' : ''} (${codec}).`);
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
