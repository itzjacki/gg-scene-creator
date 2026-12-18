import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import trophySvg from '../assets/trophy.svg?raw';
import { CLIPS, REVEAL } from './config.js';
import { PlaceholderClip, VideoClip } from './clips.js';
import { clipPool } from './shots.js';

// Site tokens.
const BG = 0x0b0b0c; // a step darker than --color-bg (#17181a): this is a void, not a page
const ACCENT = 0xe8334a;
const WHITE = new THREE.Color(0xffffff);
const TEXT = '#e6e1db';

/** Layer only the reflection camera sees: screens that exist just to be reflected. */
const REFLECT_ONLY = 1;
/** Layer only the main camera sees: the glow (reflected, it turns the trophy into a lamp). */
const CAMERA_ONLY = 2;

/** Live-tweakable multipliers (the GUI edits these). */
export const settings = {
  exposure: 1.0,
  trophyColor: '#e8334a',
  metalness: 0.85,
  roughness: 0.24,
  envIntensity: 1.6,
  clips: 1,
  reflections: 1,
  aperture: 1,
  bloom: 1,
  vignette: 1,
  floorMirror: 0.35,
  softboxes: 1,
  dust: 1,
  showScreens: true,
  // 'walls': the room is four curved video walls. 'ring': separate screens.
  layout: 'walls',
  // Trophy thickness in mm, taking the trophy as TROPHY_CM tall.
  wreathMm: 2.5,
  baseMm: 55,
  // The on-screen text (the same in every shot); config.js has the starting
  // text. Two lines for now, a big one and a small one under a rule.
  textMain: REVEAL.big,
  textSub: REVEAL.small,
};

/** The trophy's assumed real height, only used to turn the mm above into model units. */
export const TROPHY_CM = 30;
const PX_PER_MM = 1080 / (TROPHY_CM * 10); // the SVG is 1080 px tall

function buildTrophy() {
  const data = new SVGLoader().parse(trophySvg);
  const group = new THREE.Group();
  const mat = new THREE.MeshPhysicalMaterial({
    color: ACCENT,
    metalness: settings.metalness,
    roughness: settings.roughness,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
  });
  // The plinth is dark satin, so the red reads as the trophy, not the stand.
  const plinthMat = new THREE.MeshPhysicalMaterial({
    color: 0x1c1416,
    metalness: 0.5,
    roughness: 0.42,
    clearcoat: 0.6,
    clearcoatRoughness: 0.2,
  });
  // SVG units → world: 1080 px tall → 2 units, y up, centred on x, foot on y = 0.
  // A half turn about x flips the SVG's downward y without mirroring the
  // geometry (a negative scale would turn the faces inside out).
  const s = 2 / 1080;
  group.scale.setScalar(s);
  group.rotation.x = Math.PI;
  group.position.set(-468 * s, 1058 * s, 0); // the SVG's centre line, and the plinth's foot
  const holder = new THREE.Group();
  holder.add(group);

  // The plaque: a plate on the front of the plinth, sized from a photo of the
  // real trophy (the SVG's plaque is bigger and goes through the plinth). In
  // SVG units: centred in the plinth's old plaque cut-out, 382 × 70.
  const PLAQUE = { x: 277, y: 867, w: 382, h: 70 };
  const plaqueShape = new THREE.Shape();
  plaqueShape.moveTo(PLAQUE.x, PLAQUE.y);
  plaqueShape.lineTo(PLAQUE.x + PLAQUE.w, PLAQUE.y);
  plaqueShape.lineTo(PLAQUE.x + PLAQUE.w, PLAQUE.y + PLAQUE.h);
  plaqueShape.lineTo(PLAQUE.x, PLAQUE.y + PLAQUE.h);
  plaqueShape.closePath();
  const wreathShapes = data.paths[0].toShapes();

  // The plinth without its cut-out, so the smaller plate sits on a flat face.
  const plinthShapes = data.paths[2].toShapes();
  for (const sh of plinthShapes) sh.holes = [];

  // The engraving: the text as a frosted (matte, paler) finish on the plate,
  // drawn on a canvas and laid just in front of it.
  const engraving = new THREE.MeshPhysicalMaterial({
    metalness: 0.85,
    roughness: 0.55,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  engraving.alphaMap = plaqueText('Gamernes Gamer', PLAQUE.w / PLAQUE.h);

  /** (Re)builds the meshes at the thicknesses in `settings`. */
  function rebuild() {
    for (const m of [...group.children]) {
      m.geometry.dispose();
      group.remove(m);
    }
    const wreath = settings.wreathMm * PX_PER_MM;
    const base = settings.baseMm * PX_PER_MM;
    // The SVG's paths: [0] wreath + controller, [1] the same outline again
    // (skipped), [2] the plinth, [3] its plaque (replaced by PLAQUE above).
    // Bevels stay under a third of the depth, or a thin part turns to pillow.
    // The plate is 1 mm thick, on the front only, its back sunk 1 unit into
    // the plinth's front face (which the 4-unit bevel moves out). The group
    // is turned over, so the front is at -z here.
    const plate = 1 * PX_PER_MM;
    const plateZ = -(base / 2 + 4 - 1 + plate / 2);
    const parts = [
      { shapes: wreathShapes, depth: wreath, bevel: Math.min(4, wreath * 0.3), mat },
      { shapes: plinthShapes, depth: base, bevel: 4, mat: plinthMat },
      { shapes: [plaqueShape], depth: plate, bevel: 0.6, mat, z: plateZ },
    ];
    for (const p of parts) {
      let geo = new THREE.ExtrudeGeometry(p.shapes, {
        depth: p.depth,
        bevelEnabled: true,
        bevelThickness: p.bevel,
        bevelSize: p.bevel * 0.8,
        bevelSegments: 10,
        curveSegments: 24,
      });
      // ExtrudeGeometry shades every triangle flat, so in chrome the rounded
      // edge reads as a row of strips with bright dots. Smooth the shading
      // across gentle angles; real corners (over 40°) stay crisp.
      geo = smoothEdges(geo);
      geo.translate(0, 0, -p.depth / 2 + (p.z ?? 0));
      const mesh = new THREE.Mesh(geo, p.mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    // The text, on the plate's front face (turned back over to read upright).
    const text = new THREE.Mesh(new THREE.PlaneGeometry(PLAQUE.w, PLAQUE.h), engraving);
    text.rotation.x = Math.PI;
    text.position.set(PLAQUE.x + PLAQUE.w / 2, PLAQUE.y + PLAQUE.h / 2, plateZ - plate / 2 - 0.6 - 0.05);
    group.add(text);
  }
  rebuild();
  return { trophy: holder, material: mat, plinthMaterial: plinthMat, engraving, rebuild };
}

/**
 * ExtrudeGeometry shades every triangle flat, so in chrome a rounded edge
 * reads as a row of strips with bright dots. This smooths the shading across
 * gentle angles (the bevel, curved sides) and keeps real corners (over 40°)
 * crisp. The flat front and back stay exactly flat: smoothing them too would
 * tilt their long thin triangles towards the edge and show as wedges.
 */
function smoothEdges(geo) {
  const flat = geo.getAttribute('normal').array.slice();
  const out = toCreasedNormals(geo, THREE.MathUtils.degToRad(40));
  const n = out.getAttribute('normal').array;
  // Same vertex order: ExtrudeGeometry is non-indexed, so nothing is reordered.
  for (let i = 0; i < flat.length; i += 3) {
    if (Math.abs(flat[i + 2]) > 0.9999) {
      n[i] = flat[i];
      n[i + 1] = flat[i + 1];
      n[i + 2] = flat[i + 2];
    }
  }
  out.getAttribute('normal').needsUpdate = true;
  return out;
}

/**
 * The plaque's text as an alpha map: white letters on black, centred, about
 * 82% of the plate's width like the real one. A serif, as engraved on the
 * trophy.
 */
function plaqueText(text, aspect) {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = Math.round(2048 / aspect);
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  const family = PLAQUE_FONT;
  let size = c.height * 0.5;
  g.font = `${size}px ${family}`;
  size *= (c.width * 0.82) / g.measureText(text).width;
  size = Math.min(size, c.height * 0.75);
  g.font = `${size}px ${family}`;
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height * 0.52);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  return tex;
}
const PLAQUE_FONT = '"EB Garamond", serif';

function radialTexture(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Screens the camera sees. 'walls': four curved video walls, a quarter of
 * the room each, filling it floor to (16:9) top. 'ring': separate screens
 * around the trophy, some high, some low.
 */
function buildScreens() {
  const screens = [];
  const R = 6;
  const quarter = Math.PI / 2;
  const height = (R * quarter * 9) / 16; // keeps each wall 16:9
  for (let i = 0; i < 4; i++) {
    // Theta is measured from +z; wall 2 is behind the trophy from the front.
    const geo = new THREE.CylinderGeometry(R, R, height, 64, 1, true, i * quarter - quarter / 2, quarter);
    // Mirror in x so the inside faces in and the picture reads the right way round.
    geo.scale(-1, 1, 1);
    geo.translate(0, height / 2, 0);
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false, fog: true }),
    );
    screens.push({ mesh, seed: 40 + i, kind: 'visible', layout: 'walls' });
  }
  const n = 9;
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2 + 0.35;
    const r = 6 + (i % 3) * 0.6;
    const w = 2.6 + (i % 2) * 0.8;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, (w * 9) / 16),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        toneMapped: false,
        fog: true,
      }),
    );
    mesh.position.set(Math.sin(ang) * r, 1.2 + ((i * 7) % 4) * 0.45, Math.cos(ang) * r);
    mesh.lookAt(0, mesh.position.y * 0.6, 0);
    screens.push({ mesh, seed: i, kind: 'visible', layout: 'ring' });
  }
  // Reflection-only: a tight arc in front of the trophy, behind the camera.
  for (let i = 0; i < 5; i++) {
    const ang = ((i - 2) / 4) * Math.PI * 0.9;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 1.24),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        toneMapped: false,
        side: THREE.DoubleSide,
      }),
    );
    mesh.position.set(Math.sin(ang) * 2.6, 1.1 + (i % 2) * 0.9, Math.cos(ang) * 2.6);
    mesh.lookAt(0, 1.1, 0);
    mesh.layers.set(REFLECT_ONLY);
    screens.push({ mesh, seed: 20 + i, kind: 'reflect' });
  }
  return screens;
}

function buildDust() {
  const count = 600;
  const pos = new Float32Array(count * 3);
  const seeds = [];
  for (let i = 0; i < count; i++) {
    const s = [Math.random(), Math.random(), Math.random(), Math.random()];
    seeds.push(s);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // Round, soft-edged specks (plain points are squares, which showed up
  // as blocks in the reflections).
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g2 = c.getContext('2d');
  const grad = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.85)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g2.fillStyle = grad;
  g2.fillRect(0, 0, 64, 64);
  const SIZE = 0.016;
  const mat = new THREE.PointsMaterial({
    map: new THREE.CanvasTexture(c),
    size: SIZE,
    color: 0xff9aa6,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  // three.js sizes points for the main canvas's height, even when drawing
  // into a reflection (a 1024 px cube face, the floor mirror): there the
  // specks came out several times too big. Scale them to what's drawn into.
  const buf = new THREE.Vector2();
  points.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    const full = renderer.getDrawingBufferSize(buf).y;
    mat.size = target ? (SIZE * target.height) / full : SIZE;
  };
  return {
    points,
    update(t) {
      for (let i = 0; i < count; i++) {
        const [a, b, c, d] = seeds[i];
        const y = (b * 3.2 + t * (0.02 + d * 0.04)) % 3.2;
        pos[i * 3] = (a - 0.5) * 5 + Math.sin(t * 0.3 + d * 10) * 0.1;
        pos[i * 3 + 1] = y;
        pos[i * 3 + 2] = (c - 0.5) * 4;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

/** The date: drawn on a canvas, shown on a plane in front of the trophy. */
function buildReveal() {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 512;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 0.6),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      toneMapped: false,
      depthTest: false,
    }),
  );
  mesh.position.set(0, 0.5, 1.9);
  mesh.renderOrder = 2; // on top, after the glow
  const GLYPHS = '0123456789ÅÆØ.–';
  let last = '';
  return {
    mesh,
    update(t, k) {
      mesh.visible = k > 0;
      if (!mesh.visible) return;
      // Type out with a scramble, like a timing board settling.
      const tick = Math.floor(t * 24);
      const line = (text, delay) => {
        const p = Math.min(1, Math.max(0, (k - delay) / (1 - delay)));
        const shown = Math.floor(p * text.length);
        let out = '';
        for (let i = 0; i < text.length; i++) {
          if (i < shown || text[i] === ' ') out += text[i];
          else if (i < shown + 3 && p > 0) out += GLYPHS[(tick * 7 + i * 13) % GLYPHS.length];
          else out += ' ';
        }
        return out;
      };
      const big = line(String(settings.textMain ?? ''), 0);
      const small = line(String(settings.textSub ?? ''), 0.4);
      const key = big + '|' + small + '|' + Math.min(1, k * 3).toFixed(2);
      if (key === last) return;
      last = key;
      g.clearRect(0, 0, c.width, c.height);
      g.textAlign = 'center';
      g.fillStyle = TEXT;
      // Long text shrinks to fit the width rather than running off.
      const fit = (size, text) => {
        g.font = `400 ${size}px "Martian Mono", monospace`;
        const w = g.measureText(text).width;
        if (w > 1960) g.font = `400 ${Math.floor((size * 1960) / w)}px "Martian Mono", monospace`;
      };
      fit(150, big);
      g.fillText(big, 1024, 250);
      // Hairline rule in the accent, drawing out from the centre.
      const rw = 1700 * Math.min(1, k * 3);
      g.fillStyle = '#e8334a';
      g.fillRect(1024 - rw / 2, 300, rw, 6);
      g.fillStyle = '#8a847e';
      fit(60, small);
      g.fillText(small, 1024, 410);
      tex.needsUpdate = true;
    },
  };
}

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    vignette: { value: 1 },
    fade: { value: 1 },
    flash: { value: 0 },
    aspect: { value: 16 / 9 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float vignette, fade, flash, aspect;
    varying vec2 vUv;
    void main() {
      vec2 d = vUv - 0.5;
      // Slight chromatic fringe towards the edges.
      float ca = 0.0025 * dot(d, d) * 4.0;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + d * ca).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - d * ca).b;
      col += flash * vec3(1.0, 0.35, 0.42) * 0.6;
      float v = smoothstep(0.85, 0.2, length(d * vec2(aspect, 1.0)) * 0.9);
      col *= mix(1.0, v, vignette);
      gl_FragColor = vec4(col * fade, 1.0);
    }`,
};

export async function createTeaser(canvas) {
  // The plaque's font is loaded here, not by CSS, so it's certainly ready
  // before the plaque text is drawn (EB Garamond, OFL, in public/fonts).
  const garamond = new FontFace('EB Garamond', 'url(/fonts/EBGaramond.ttf)', { weight: '400 800' });
  document.fonts.add(garamond);
  await Promise.all([document.fonts.load('150px "Martian Mono"'), garamond.load()]);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.FogExp2(BG, 0.06);

  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.05, 100);

  // Trophy + the reflections it shows (a cube camera at its centre renders
  // the room, screens included, into its environment map every frame).
  const { trophy, material, plinthMaterial, engraving, rebuild: rebuildTrophy } = buildTrophy();

  scene.add(trophy);
  // 1024 px a side: sharp reflections (dust included) over speed.
  const cubeRT = new THREE.WebGLCubeRenderTarget(1024, {
    type: THREE.HalfFloatType,
  });
  const cubeCam = new THREE.CubeCamera(0.1, 50, cubeRT);
  cubeCam.position.set(0, 1.1, 0);
  cubeCam.layers.enable(REFLECT_ONLY);
  // CubeCamera's six child cameras need the layer too.
  cubeCam.children.forEach((c) => c.layers.enable(REFLECT_ONLY));
  scene.add(cubeCam);
  material.envMap = plinthMaterial.envMap = engraving.envMap = cubeRT.texture;

  // Floor: a faint mirror under a dark, slightly rough top layer.
  const mirror = new Reflector(new THREE.CircleGeometry(12, 64), {
    textureWidth: 1024,
    textureHeight: 1024,
    color: 0x777777,
  });
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = -0.005;
  scene.add(mirror);
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(12, 64),
    new THREE.MeshStandardMaterial({
      color: 0x0e0e10,
      roughness: 0.55,
      metalness: 0.2,
      transparent: true,
    }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  // See-through things are drawn farthest first, by their centre point. The
  // floor's centre and the glow's swap places as the camera moves, and when
  // the floor came last it painted over the glow (which doesn't block what's
  // behind it): the backlight popped out. Draw the floor first, always.
  floor.renderOrder = -1;
  scene.add(floor);

  // Lights.
  const key = new THREE.SpotLight(0xfff1e6, 0, 14, 0.5, 0.7, 1.5);
  key.position.set(1.6, 3.2, 3.6);
  key.target.position.set(0, 1, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  scene.add(key, key.target);

  const rims = [
    [[-2.2, 2.4, -2.2], 0xff2a40],
    [[2.2, 2.0, -2.4], 0xffd9cc],
    [[0, 3.6, -1.2], 0xff2a40],
  ].map(([p, colour]) => {
    const l = new THREE.SpotLight(colour, 0, 12, 0.6, 0.6, 1.2);
    l.position.set(...p);
    l.target.position.set(0, 1, 0);
    scene.add(l, l.target);
    return l;
  });

  const sweep = new THREE.SpotLight(0xffd6dc, 0, 8, 0.18, 0.5, 1.2);
  sweep.position.set(0, 2.4, 2.4);
  scene.add(sweep, sweep.target);

  // The red glow behind the trophy (the site's backlight).
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(4.5, 4.5),
    new THREE.MeshBasicMaterial({
      map: radialTexture('rgba(255,40,64,0.7)', 'rgba(255,40,64,0)'),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
    }),
  );
  glow.layers.set(CAMERA_ONLY);
  glow.renderOrder = 1; // after the floor and other see-through parts (see the floor)
  camera.layers.enable(CAMERA_ONLY);
  scene.add(glow);

  // Softboxes: emissive strips only the reflections see, so the metal has
  // highlights to show (a metal surface with nothing to reflect is black).
  const softboxes = [
    { size: [0.5, 3.2], pos: [-2.4, 1.4, 0.6], colour: 0xff2a40 },
    { size: [0.5, 3.2], pos: [2.4, 1.4, 0.6], colour: 0xff2a40 },
    { size: [3.0, 1.0], pos: [0, 4.0, 1.2], colour: 0xfff1e6 },
  ].map((b) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(...b.size),
      new THREE.MeshBasicMaterial({
        color: b.colour,
        toneMapped: false,
        side: THREE.DoubleSide,
      }),
    );
    m.position.set(...b.pos);
    m.lookAt(0, 1.1, 0);
    m.layers.set(REFLECT_ONLY);
    m.userData.colour = new THREE.Color(b.colour);
    scene.add(m);
    return m;
  });

  const dust = buildDust();
  scene.add(dust.points);

  // Clips and screens.
  // The clip library: CLIPS from config.js until the tool sets its own list
  // (setClips). A clip with a file plays it; without one, its placeholder.
  let clips = [];
  let keys = [];
  function setClips(list) {
    // Keep the clips that didn't change (a file isn't reloaded for nothing).
    const next = list.map((c, i) => {
      const key = JSON.stringify([i, c.src ?? null, c.src ? Number(c.in) || 0 : 0, c.look]);
      const j = keys.indexOf(key);
      if (j >= 0) {
        const keep = clips[j];
        keys[j] = null;
        return [key, keep];
      }
      return [key, c.src ? new VideoClip(i, c.src, c.in, c.look) : new PlaceholderClip(i, c.look)];
    });
    clips.forEach((c, j) => keys[j] !== null && c.dispose?.());
    keys = next.map(([k]) => k);
    clips = next.map(([, c]) => c);
    return clips;
  }
  setClips(CLIPS);
  const screens = buildScreens();
  screens.forEach((s) => scene.add(s.mesh));

  // The date is in a second scene drawn after the depth of field, so it
  // stays sharp whatever the lens is doing.
  const overlay = new THREE.Scene();
  const reveal = buildReveal();
  overlay.add(reveal.mesh);

  // Post: depth of field → date → bloom → grade → tone map. (No film grain:
  // it's noise that can't be compressed, so it's added in the edit instead.)
  // The chain renders into its own buffers, so the canvas's `antialias` does
  // nothing: the buffers get multisampling (MSAA) instead. Exports can also
  // supersample (render bigger, scale down; see main.js) and then skip MSAA.
  const MSAA = Math.min(4, renderer.capabilities.maxSamples);
  const composer = new EffectComposer(
    renderer,
    new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: MSAA }),
  );
  composer.addPass(new RenderPass(scene, camera));
  const bokeh = new BokehPass(scene, camera, {
    focus: 3,
    aperture: 0.002,
    maxblur: 0.012,
  });
  composer.addPass(bokeh);
  const overlayPass = new RenderPass(overlay, camera);
  overlayPass.clear = false;
  overlayPass.clearDepth = true;
  composer.addPass(overlayPass);
  // Clamp the HDR image first: a near-mirror catching a spotlight gives
  // pixels in the hundreds, which bloom smears over half the frame. Past ~3
  // tone mapping draws white anyway, so nothing visible is lost.
  composer.addPass(
    new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: GradeShader.vertexShader,
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
        void main() { vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(min(c.rgb, vec3(3.0)), c.a); }`,
    }),
  );
  const bloom = new UnrealBloomPass(new THREE.Vector2(960, 540), 0.4, 0.4, 1.0);
  // Bloom's blur is counted in pixels: at a fixed internal size it spreads
  // the same share of the frame at any output size (preview, 1080p, 4K,
  // supersampled), so exports look like the preview.
  const bloomSetSize = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => bloomSetSize(960, Math.round((960 * h) / w));
  composer.addPass(bloom);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  composer.addPass(new OutputPass());

  let freeCamera = false;
  const v3 = new THREE.Vector3();

  /** `msaa`: multisample the render (on by default); off when supersampling. */
  function setSize(w, h, pixelRatio = 1, { msaa = true } = {}) {
    const samples = msaa ? MSAA : 0;
    for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
      if (rt.samples !== samples) {
        rt.samples = samples;
        rt.dispose();
      }
    }
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(w, h);
    // The floor mirror at the full render size, so its reflection (dust
    // included) is as sharp as the frame.
    mirror.getRenderTarget().setSize(Math.round(w * pixelRatio), Math.round(h * pixelRatio));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    grade.uniforms.aspect.value = w / h;
  }

  /** Puts the whole world in its state for time t (s). `exact` = export. */
  async function update(t, s, exact = false) {
    const v = s.values;
    if (!freeCamera) {
      camera.position.set(...s.camera.pos);
      camera.lookAt(...s.camera.look);
      camera.fov = s.camera.fov;
      camera.updateProjectionMatrix();
    }
    const focusDist = freeCamera
      ? camera.position.distanceTo(v3.set(0, 1, 0))
      : camera.position.distanceTo(v3.set(...s.camera.focus));
    bokeh.uniforms.focus.value = focusDist;
    bokeh.uniforms.aperture.value = v.aperture * 0.0012 * settings.aperture;

    renderer.toneMappingExposure = settings.exposure;
    material.color.set(settings.trophyColor);
    // Engraved letters: the plate's colour, paler and frosted.
    engraving.color.copy(material.color).lerp(WHITE, 0.45);
    engraving.envMapIntensity = settings.envIntensity;
    material.metalness = settings.metalness;
    material.roughness = settings.roughness;
    material.envMapIntensity = plinthMaterial.envMapIntensity = settings.envIntensity;

    key.intensity = v.key * 25;
    rims.forEach((l, i) => (l.intensity = v.rim * (i === 2 ? 8 : 14) * (1 + s.flash * 0.6)));
    sweep.intensity = v.sweep * 30;
    softboxes.forEach((b, i) =>
      b.material.color
        .copy(b.userData.colour)
        .multiplyScalar((i === 2 ? v.key : v.rim) * 1.5 * settings.softboxes),
    );
    sweep.position.x = v.sweepX;
    sweep.target.position.set(v.sweepX * 0.4, 1.2, 0);
    // The glow always sits just behind the trophy as seen from the camera.
    v3.set(0, 1.2, 0).sub(camera.position).setY(0).normalize();
    glow.position.set(v3.x * 1.1, 1.2, v3.z * 1.1);
    glow.quaternion.copy(camera.quaternion);
    glow.material.opacity = Math.min(1, v.glow * 0.22);
    glow.scale.setScalar(0.9 + v.glow * 0.15);
    dust.update(t);
    dust.points.material.opacity = 0.5 * v.dust * settings.dust;
    floor.material.opacity = 1 - settings.floorMirror;
    mirror.visible = floor.visible = v.floor && !off.has('floor');

    // Each screen shows one clip at a time and cuts every `cutEvery` s.
    const ct = s.clipTime;
    const slot = v.cutEvery > 0 ? Math.floor(ct / v.cutEvery) : 0;
    const active = new Set();
    for (const sc of screens) {
      const pool = clipPool(v.use, clips.length);
      const idx = pool[Math.floor(Math.abs(Math.sin((slot + 1) * 12.9898 + sc.seed * 78.233) * 43758.5453)) % pool.length];
      const clip = clips[idx];
      const lvl = sc.kind === 'visible' ? v.clips * settings.clips : v.reflections * settings.reflections;
      sc.mesh.visible =
        settings.showScreens && lvl > 0.001 && (sc.kind !== 'visible' || sc.layout === settings.layout);
      if (!sc.mesh.visible) continue;
      active.add(clip);
      if (sc.mesh.material.map !== clip.texture) {
        sc.mesh.material.map = clip.texture;
        sc.mesh.material.needsUpdate = true;
      }
      sc.mesh.material.color.setScalar(lvl * (1 + s.flash * 0.5));
    }
    await Promise.all([...active].map((c) => c.prepare(ct, exact)));
    for (const c of clips) if (!active.has(c) && c.pause) c.pause();

    reveal.update(t, v.reveal);

    bloom.strength = v.bloom * 0.4 * settings.bloom;
    grade.uniforms.vignette.value = settings.vignette;
    grade.uniforms.fade.value = v.fade;
    grade.uniforms.flash.value = s.flash * 0.25;
  }

  // Debug: ?off=dust,glow,bloom,bokeh,screens,floor hides parts.
  const off = new Set((new URLSearchParams(location.search).get('off') ?? '').split(','));
  if (off.has('bloom')) bloom.enabled = false;
  if (off.has('bokeh')) bokeh.enabled = false;

  function render() {
    if (off.has('dust')) dust.points.visible = false;
    if (off.has('glow')) glow.visible = false;
    // Refresh the trophy's reflections without the trophy itself in them.
    trophy.visible = false;
    cubeCam.update(renderer, scene);
    trophy.visible = true;
    composer.render();
  }

  return {
    renderer,
    camera,
    scene,
    setSize,
    update,
    setClips,
    /** The clips now in use (VideoClip.error says when a file failed). */
    get clips() {
      return clips;
    },
    render,
    rebuildTrophy,
    setFreeCamera(on) {
      freeCamera = on;
    },
    /** The largest render size (px per side) this GPU allows. */
    maxSize: (() => {
      const gl = renderer.getContext();
      return Math.min(
        renderer.capabilities.maxTextureSize,
        gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
        ...gl.getParameter(gl.MAX_VIEWPORT_DIMS),
      );
    })(),
  };
}
