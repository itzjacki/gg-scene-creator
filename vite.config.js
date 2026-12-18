import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

// The clip library's files live in public/clips/. The tool lists them
// (GET /__clips) and adds files you pick or drop on it (POST /__clips?name=…)
// through this small endpoint, on the dev and preview servers only.
const CLIP_DIR = path.resolve('public/clips');
const VIDEO = /\.(mp4|m4v|mov|webm|mkv)$/i;

// Vite lists public/ once at start, so files added later would 404: serve
// the clips here, with byte ranges (video seeking asks for them).
const TYPES = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska' };
function serveClip(url, req, res, next) {
  const name = path.basename(decodeURIComponent(url.pathname));
  const file = path.join(CLIP_DIR, name);
  if (!VIDEO.test(name) || !fs.existsSync(file)) return next();
  const size = fs.statSync(file).size;
  res.setHeader('Content-Type', TYPES[path.extname(name).toLowerCase()]);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-cache');
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  let start = 0;
  let end = size - 1;
  if (m) {
    if (m[1]) start = Number(m[1]);
    if (m[2]) end = m[1] ? Math.min(end, Number(m[2])) : size - 1;
    if (!m[1] && m[2]) start = Math.max(0, size - Number(m[2]));
    if (start > end || start >= size) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${size}`);
      return res.end();
    }
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  res.setHeader('Content-Length', end - start + 1);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file, { start, end }).pipe(res);
}

function clipLibrary() {
  const handle = async (req, res, next) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/clips/')) return serveClip(url, req, res, next);
    if (url.pathname !== '/__clips') return next();
    try {
      fs.mkdirSync(CLIP_DIR, { recursive: true });
      if (req.method === 'GET') {
        const files = fs
          .readdirSync(CLIP_DIR)
          .filter((f) => VIDEO.test(f))
          .sort((a, b) => a.localeCompare(b))
          .map((f) => ({ name: f, src: `/clips/${encodeURIComponent(f)}`, bytes: fs.statSync(path.join(CLIP_DIR, f)).size }));
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify(files));
      }
      if (req.method === 'POST') {
        // Keep only the file's own name, in safe characters.
        let name = path.basename(url.searchParams.get('name') ?? '').replace(/[^\w.\- ]+/g, '_');
        if (!VIDEO.test(name)) throw new Error('Not a video file (mp4, m4v, mov, webm, mkv).');
        const { name: stem, ext } = path.parse(name);
        for (let n = 2; fs.existsSync(path.join(CLIP_DIR, name)); n++) name = `${stem} (${n})${ext}`;
        const dest = path.join(CLIP_DIR, name);
        try {
          await pipeline(req, fs.createWriteStream(dest));
        } catch (err) {
          fs.rmSync(dest, { force: true });
          throw err;
        }
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ name, src: `/clips/${encodeURIComponent(name)}` }));
      }
      res.statusCode = 405;
      res.end();
    } catch (err) {
      res.statusCode = 400;
      res.end(String(err.message ?? err));
    }
  };
  return {
    name: 'clip-library',
    // (Block bodies: a returned function would run as a post-hook.)
    configureServer(server) {
      server.middlewares.use(handle);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle);
    },
  };
}

// The project (shots, look settings, clip list, text) lives in project.json,
// so it can be edited outside the browser too (by hand, or by Claude: see
// .claude/skills/make-shots). The tool reads it (GET /__project), saves it
// (PUT /__project), and is told when it changes on disk ('project:changed').
const PROJECT = path.resolve('project.json');

function projectFile() {
  const handle = async (req, res, next) => {
    if (new URL(req.url, 'http://x').pathname !== '/__project') return next();
    try {
      if (req.method === 'GET') {
        if (!fs.existsSync(PROJECT)) {
          res.statusCode = 404;
          return res.end();
        }
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-cache');
        return res.end(fs.readFileSync(PROJECT));
      }
      if (req.method === 'PUT') {
        let body = '';
        for await (const chunk of req) body += chunk;
        JSON.parse(body); // never write a broken file
        // Write to a temp file and rename, so a reader never sees half a file.
        fs.writeFileSync(`${PROJECT}.tmp`, body);
        fs.renameSync(`${PROJECT}.tmp`, PROJECT);
        res.statusCode = 204;
        return res.end();
      }
      res.statusCode = 405;
      res.end();
    } catch (err) {
      res.statusCode = 400;
      res.end(String(err.message ?? err));
    }
  };
  return {
    name: 'project-file',
    configureServer(server) {
      server.middlewares.use(handle);
      server.watcher.add(PROJECT);
      const changed = (file) => {
        if (path.resolve(file) === PROJECT) server.ws.send({ type: 'custom', event: 'project:changed' });
      };
      server.watcher.on('change', changed);
      server.watcher.on('add', changed);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle);
    },
  };
}

export default defineConfig({
  build: { target: 'es2022' },
  server: {
    open: true,
    // Adding a clip writes into public/: don't reload the page for it.
    watch: { ignored: ['**/public/clips/**', '**/project.json.tmp'] },
  },
  plugins: [clipLibrary(), projectFile()],
});
