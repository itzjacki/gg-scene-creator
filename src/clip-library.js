/*
 * The clip library panel ("Clips · all shots"): which video each numbered
 * clip plays, and from where in the file. Files live in public/clips/; the
 * dev server lists them and saves files you add here (see vite.config.js).
 * The list is saved with the project (project.json, via main.js);
 * config.js's CLIPS is the starting point.
 */
import GUI from 'lil-gui';
import { LOOKS } from './clips.js';
import { CLIPS } from './config.js';

const LOOK_NAMES = Object.keys(LOOKS);
const MAX = 12;

const fmtSize = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const fileName = (src) => decodeURIComponent(String(src).split('/').pop());

/** A clip list cleaned up: { src, in, look } per clip, at least one. */
export function normalizeClips(list) {
  return (Array.isArray(list) && list.length ? list : CLIPS).slice(0, MAX).map((c, i) => ({
    src: c?.src ? String(c.src) : null,
    in: Math.max(0, Number(c?.in) || 0),
    look: LOOK_NAMES.includes(c?.look) ? c.look : LOOK_NAMES[i % LOOK_NAMES.length],
  }));
}

export function createClipLibrary({ container, before, teaser, status, initial, onSave }) {
  let list = normalizeClips(initial);
  let files = [];
  let serverOk = false;

  const gui = new GUI({ container, title: 'Clips · all shots' });
  if (before) container.insertBefore(gui.domElement, before);
  const body = document.createElement('div');
  body.className = 'cliplib';
  gui.$children.append(body);

  const save = () => onSave?.(list);

  function apply({ persist = true } = {}) {
    const clips = teaser.setClips(list);
    if (persist) save();
    render();
    // Report files that fail to load once they've tried.
    clips.forEach((c) =>
      c.ready?.then(() => {
        if (c.error) {
          status(`Clip ${c.index + 1} shows its placeholder: ${c.error}`);
          render();
        } else render();
      }),
    );
  }

  async function refreshFiles() {
    try {
      const r = await fetch('/__clips');
      if (!r.ok) throw new Error(r.statusText);
      files = await r.json();
      serverOk = true;
    } catch {
      files = [];
      serverOk = false;
    }
    render();
  }

  async function upload(fileList) {
    const added = [];
    for (const f of fileList) {
      status(`Adding ${f.name} (${fmtSize(f.size)}) to public/clips/…`);
      try {
        const r = await fetch(`/__clips?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f });
        if (!r.ok) throw new Error(await r.text());
        added.push(await r.json());
      } catch (err) {
        status(`Could not add ${f.name}: ${err.message}`);
        return;
      }
    }
    await refreshFiles();
    // Each new file takes the first clip still showing a placeholder, or a
    // new clip at the end.
    for (const a of added) {
      const free = list.find((c) => !c.src);
      if (free) free.src = a.src;
      else if (list.length < MAX) list.push({ src: a.src, in: 0, look: LOOK_NAMES[list.length % LOOK_NAMES.length] });
    }
    if (added.length) {
      apply();
      status(`Added ${added.map((a) => a.name).join(', ')}.`);
    }
  }

  function render() {
    const clips = teaser.clips;
    body.replaceChildren();
    list.forEach((c, i) => {
      const row = document.createElement('div');
      row.className = 'cliplib-row';
      const n = document.createElement('span');
      n.className = 'cliplib-n';
      n.textContent = String(i + 1).padStart(2, '0');

      const sel = document.createElement('select');
      sel.title = 'What this clip plays: a video file from public/clips/, or a placeholder.';
      const og1 = document.createElement('optgroup');
      og1.label = 'Video files';
      const known = new Set(files.map((f) => f.src));
      for (const f of files) og1.append(new Option(`${f.name} · ${fmtSize(f.bytes)}`, f.src));
      // A file the list names but the folder doesn't have (or no server).
      if (c.src && !known.has(c.src)) og1.append(new Option(`${fileName(c.src)} (not found)`, c.src));
      const og2 = document.createElement('optgroup');
      og2.label = 'Placeholders';
      for (const l of LOOK_NAMES) og2.append(new Option(`placeholder: ${l}`, `look:${l}`));
      sel.append(og1, og2);
      sel.value = c.src ?? `look:${c.look}`;
      sel.onchange = () => {
        if (sel.value.startsWith('look:')) {
          c.src = null;
          c.look = sel.value.slice(5);
        } else c.src = sel.value;
        apply();
      };

      const inp = document.createElement('input');
      inp.type = 'number';
      inp.min = 0;
      inp.step = 0.1;
      inp.value = c.in;
      inp.disabled = !c.src;
      inp.title = 'In point: where in the file this clip starts, in seconds. It loops back here at the end of the file.';
      inp.onchange = () => {
        c.in = Math.max(0, Number(inp.value) || 0);
        apply();
      };

      const del = document.createElement('button');
      del.className = 'cliplib-del';
      del.textContent = '×';
      del.title = 'Remove this clip (later clips move up a number).';
      del.disabled = list.length <= 1;
      del.onclick = () => {
        list.splice(i, 1);
        apply();
      };

      row.append(n, sel, inp, del);
      body.append(row);
      const err = clips[i]?.error;
      if (err) {
        const e = document.createElement('div');
        e.className = 'cliplib-err';
        e.textContent = `Shows its placeholder: ${err.split(': ').slice(1).join(': ')}`;
        body.append(e);
      }
    });

    const head = document.createElement('div');
    head.className = 'cliplib-head';
    head.innerHTML = '<span></span><span>file</span><span>in (s)</span><span></span>';
    body.prepend(head);

    const tools = document.createElement('div');
    tools.className = 'cliplib-tools';
    const add = document.createElement('button');
    add.textContent = '+ Clip';
    add.title = 'Add a clip (a placeholder until you pick a file).';
    add.disabled = list.length >= MAX;
    add.onclick = () => {
      list.push({ src: null, in: 0, look: LOOK_NAMES[list.length % LOOK_NAMES.length] });
      apply();
    };
    const pick = document.createElement('button');
    pick.textContent = 'Add video files…';
    pick.disabled = !serverOk;
    pick.title = 'Copies the files into public/clips/ and puts them in the first placeholder clips. You can also drop files here.';
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*,.mp4,.m4v,.mov,.webm,.mkv';
    input.multiple = true;
    input.hidden = true;
    input.onchange = () => upload([...input.files]);
    pick.onclick = () => input.click();
    const re = document.createElement('button');
    re.textContent = '↻';
    re.title = 'Re-read public/clips/ (after copying files there yourself).';
    re.onclick = refreshFiles;
    tools.append(add, pick, re, input);
    body.append(tools);

    const note = document.createElement('div');
    note.className = 'cliplib-note';
    note.textContent = serverOk
      ? 'H.264 MP4 works best. Drop files here to add them. Each shot can pick its clips under Room → use clips.'
      : 'Run the tool with npm run dev to add or list files here.';
    body.append(note);
  }

  // Drop files anywhere on the panel section.
  gui.domElement.addEventListener('dragover', (e) => {
    if (!serverOk || !e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    gui.domElement.classList.add('cliplib-drop');
  });
  gui.domElement.addEventListener('dragleave', () => gui.domElement.classList.remove('cliplib-drop'));
  gui.domElement.addEventListener('drop', (e) => {
    gui.domElement.classList.remove('cliplib-drop');
    if (!serverOk || !e.dataTransfer?.files.length) return;
    e.preventDefault();
    upload([...e.dataTransfer.files]);
  });

  apply({ persist: false });
  refreshFiles();
  return {
    gui,
    /** The library as { src, in, look } per clip. */
    get list() {
      return list;
    },
    /** Replace the list (the project file changed on disk). */
    setList(next) {
      list = normalizeClips(next);
      apply({ persist: false });
    },
  };
}
