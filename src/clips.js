import * as THREE from 'three';

/*
 * A clip is anything that yields a texture for time t. Placeholders are
 * drawn on a canvas; real clips are <video> elements wrapped in a
 * THREE.VideoTexture. The scene only ever calls `prepare(t)` (async: export
 * waits for the video to land on the exact frame) and reads `.texture`.
 */

const W = 640;
const H = 360;

// Deterministic noise so a placeholder frame depends on t only.
const hash = (n) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

export const LOOKS = {
  racing(g, t) {
    const sky = g.createLinearGradient(0, 0, 0, H * 0.5);
    sky.addColorStop(0, '#0b2a5a');
    sky.addColorStop(1, '#f08a3a');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H * 0.5);
    g.fillStyle = '#1d2b1a';
    g.fillRect(0, H * 0.5, W, H * 0.5);
    g.fillStyle = '#333';
    g.beginPath();
    g.moveTo(W * 0.48, H * 0.5);
    g.lineTo(W * 0.52, H * 0.5);
    g.lineTo(W * 0.95, H);
    g.lineTo(W * 0.05, H);
    g.fill();
    g.strokeStyle = '#eee';
    g.lineWidth = 4;
    for (let i = 0; i < 8; i++) {
      const z = ((i / 8 + t * 1.6) % 1) ** 2;
      const y = H * 0.5 + z * H * 0.5;
      g.beginPath();
      g.moveTo(W / 2, y);
      g.lineTo(W / 2, y + 4 + z * 30);
      g.stroke();
    }
    g.fillStyle = '#c01818';
    const sway = Math.sin(t * 1.3) * 40;
    g.fillRect(W / 2 - 50 + sway, H * 0.78, 100, 45);
  },
  shooter(g, t) {
    g.fillStyle = '#20262b';
    g.fillRect(0, 0, W, H);
    const bob = Math.sin(t * 6) * 4;
    for (let i = 0; i < 6; i++) {
      const s = 1 - i / 6;
      const shade = 40 + i * 18;
      g.strokeStyle = `rgb(${shade},${shade + 10},${shade + 20})`;
      g.lineWidth = 3;
      g.strokeRect(W / 2 - (W / 2) * s + Math.sin(t * 0.7) * 20 * s, H / 2 - (H / 2) * s + bob, W * s, H * s);
    }
    g.fillStyle = '#7fe0ff';
    g.fillRect(W / 2 - 1, H / 2 - 12, 2, 24);
    g.fillRect(W / 2 - 12, H / 2 - 1, 24, 2);
    g.fillStyle = '#3a3f45';
    g.fillRect(W * 0.62, H * 0.66 + bob, W * 0.3, H * 0.4);
    if (hash(Math.floor(t * 4)) > 0.7) {
      g.fillStyle = '#ffd36b';
      g.beginPath();
      g.arc(W * 0.64, H * 0.66 + bob, 30, 0, Math.PI * 2);
      g.fill();
    }
  },
  topdown(g, t) {
    g.fillStyle = '#16301f';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#24563a';
    g.lineWidth = 1;
    const off = (t * 30) % 40;
    for (let x = -40; x < W + 40; x += 40) {
      g.beginPath();
      g.moveTo(x + off, 0);
      g.lineTo(x + off, H);
      g.stroke();
    }
    for (let y = 0; y < H; y += 40) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
    }
    for (let i = 0; i < 14; i++) {
      const x = (hash(i) * W + Math.sin(t + i) * 60 + t * 20 * (hash(i + 9) - 0.5)) % W;
      const y = (hash(i + 3) * H + Math.cos(t * 0.8 + i) * 40) % H;
      g.fillStyle = i % 3 ? '#4ad3ff' : '#ff5a5a';
      g.beginPath();
      g.arc(x, y, 7, 0, Math.PI * 2);
      g.fill();
    }
  },
  fighter(g, t) {
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#3b1060');
    bg.addColorStop(1, '#ff6a3d');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#120a18';
    g.fillRect(0, H * 0.8, W, H * 0.2);
    const a = W * 0.35 + Math.sin(t * 2) * 30;
    const b = W * 0.65 - Math.sin(t * 2.3) * 30;
    g.fillRect(a - 25, H * 0.45, 50, H * 0.35);
    g.fillRect(b - 25, H * 0.42, 50, H * 0.38);
    g.fillStyle = '#ffe14d';
    g.fillRect(30, 30, (W / 2 - 60) * (0.4 + 0.5 * hash(Math.floor(t))), 16);
    g.fillRect(W / 2 + 30, 30, (W / 2 - 60) * (0.3 + 0.6 * hash(Math.floor(t) + 7)), 16);
  },
  platformer(g, t) {
    g.fillStyle = '#5ec8f2';
    g.fillRect(0, 0, W, H);
    const off = (t * 120) % 80;
    g.fillStyle = '#7a4a22';
    for (let x = -80; x < W + 80; x += 80) {
      const h = 60 + hash(Math.floor((x + t * 120) / 80)) * 90;
      g.fillRect(x - off, H - h, 78, h);
    }
    g.fillStyle = '#3fae3f';
    g.fillRect(0, H - 40, W, 8);
    g.fillStyle = '#ff3b3b';
    const jump = Math.abs(Math.sin(t * 3)) * 90;
    g.fillRect(W * 0.3, H - 150 - jump, 30, 40);
  },
  strategy(g, t) {
    g.fillStyle = '#c9b98d';
    g.fillRect(0, 0, W, H);
    const r = 26;
    for (let row = 0; row < 10; row++) {
      for (let col = 0; col < 16; col++) {
        const x = col * r * 1.5 + 20;
        const y = row * r * 1.73 + (col % 2) * r * 0.86 + 10;
        const owner = hash(col * 31 + row * 7 + Math.floor(t / 2));
        g.fillStyle = owner > 0.8 ? '#b33' : owner > 0.6 ? '#36b' : '#a99b70';
        g.beginPath();
        for (let k = 0; k < 6; k++) {
          const ang = (Math.PI / 3) * k;
          g.lineTo(x + Math.cos(ang) * r * 0.95, y + Math.sin(ang) * r * 0.95);
        }
        g.fill();
      }
    }
  },
};

export class PlaceholderClip {
  constructor(index, look) {
    this.index = index;
    this.look = LOOKS[look] ?? LOOKS.racing;
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.lastT = null;
  }

  async prepare(t) {
    if (t === this.lastT) return;
    this.lastT = t;
    const g = this.g;
    g.save();
    this.look(g, t + this.index * 3.7);
    g.restore();
    // A label so you can tell the placeholders apart on screen.
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(16, H - 56, 250, 40);
    g.fillStyle = '#fff';
    g.font = '20px "Martian Mono", monospace';
    g.fillText(`CLIP ${String(this.index + 1).padStart(2, '0')}  ${t.toFixed(1)}s`, 28, H - 28);
    this.texture.needsUpdate = true;
  }
}

/*
 * A real video file. For export, every frame seeks the video to the exact
 * time and waits until that frame is decoded, so the output is frame-
 * accurate however slowly the scene renders. For live preview it only
 * re-seeks when it drifts.
 *
 * Time t runs from the clip's in point and loops back to the in point (not
 * the file's start) at the end. If the file can't be loaded or decoded, the
 * clip shows its placeholder instead and `error` says why.
 */
export class VideoClip {
  constructor(index, src, inPoint = 0, look = 'racing') {
    this.index = index;
    this.src = src;
    this.in = Math.max(0, Number(inPoint) || 0);
    this.error = null;
    this.fallback = new PlaceholderClip(index, look);
    const v = (this.video = document.createElement('video'));
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
    this.videoTexture = new THREE.VideoTexture(v);
    this.videoTexture.colorSpace = THREE.SRGBColorSpace;
    this.texture = this.videoTexture;
    this.ready = new Promise((res) => {
      v.addEventListener('loadeddata', () => res(true), { once: true });
      v.addEventListener(
        'error',
        () => {
          const codes = { 1: 'loading was stopped', 2: 'network error', 3: 'the file could not be decoded', 4: 'the format is not supported' };
          this.fail(codes[v.error?.code] ?? 'it could not be loaded');
          res(false);
        },
        { once: true },
      );
    });
    v.src = src;
  }

  fail(reason) {
    this.error = `${this.src}: ${reason}`;
    this.texture = this.fallback.texture;
    this.video.removeAttribute('src');
    this.video.load();
    console.warn(`Clip ${this.index + 1} falls back to its placeholder: ${this.error}`);
  }

  /** Seconds into the file for clip time t: from the in point, looping back to it. */
  localTime(t) {
    const d = this.video.duration;
    if (!Number.isFinite(d) || d <= 0) return this.in;
    const start = this.in < d ? this.in : 0;
    const span = d - start;
    // Stay a hair before the end so the last frame isn't past the file.
    return start + Math.min((((t % span) + span) % span), Math.max(0, span - 1e-3));
  }

  async prepare(t, exact = false) {
    if (!(await this.ready) || this.error) return this.fallback.prepare(t);
    const target = this.localTime(t);
    const v = this.video;
    if (!exact) {
      if (v.paused) v.play().catch(() => {});
      // Looping by hand (from the in point, not 0): jump back when the file ends.
      if (Math.abs(v.currentTime - target) > 0.25 || v.ended) v.currentTime = target;
      return;
    }
    v.pause();
    if (Math.abs(v.currentTime - target) < 1e-3 && v.readyState >= 2) return;
    await new Promise((res) => {
      let done = false;
      const finish = () => {
        if (!done) (done = true), res();
      };
      // 'seeked' always fires, even when the seek lands on the frame already
      // shown. requestVideoFrameCallback (when there is one) waits for the
      // frame to be presentable, but only fires for a new frame, so it gets a
      // short grace period rather than an open-ended wait.
      v.addEventListener(
        'seeked',
        () => {
          if (!v.requestVideoFrameCallback) return finish();
          v.requestVideoFrameCallback(finish);
          setTimeout(finish, 120);
        },
        { once: true },
      );
      // A seek that never completes (a broken file) mustn't hang the export.
      setTimeout(finish, 5000);
      v.currentTime = target;
    });
    this.texture.needsUpdate = true;
  }

  pause() {
    this.video.pause();
  }

  dispose() {
    this.video.removeAttribute('src');
    this.video.load();
    this.videoTexture.dispose();
    this.fallback.texture.dispose();
  }
}
