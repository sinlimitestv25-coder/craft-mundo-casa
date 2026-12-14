import {
  Scene, PerspectiveCamera, WebGLRenderer, Color, Fog, BufferGeometry, BufferAttribute,
  Mesh, MeshBasicMaterial, SphereGeometry, LineSegments, LineBasicMaterial, EdgesGeometry, BoxGeometry, Group, Sprite, SpriteMaterial, CanvasTexture,
} from 'three';
import { Peer } from 'peerjs';

/* ---------- Config ---------- */
const CS = 16;            // tamaño de chunk
const H = 48;             // altura del mundo (el mundo es infinito en X y Z)
const EYE = 1.62, PH = 1.8, PW = 0.3; // altura ojos, altura jugador, medio ancho
const REACH = 6;

/* ---------- Bloques ---------- */
// id: { top, side, bottom } (hex)
const BLOCKS = {
  1: { name: 'Pasto', top: 0x62b043, side: 0x7d9a45, bottom: 0x8a5a35 },
  2: { name: 'Tierra', top: 0x8a5a35, side: 0x8a5a35, bottom: 0x8a5a35 },
  3: { name: 'Piedra', top: 0x8a8d91, side: 0x8a8d91, bottom: 0x8a8d91 },
  4: { name: 'Arena', top: 0xe3d79a, side: 0xe3d79a, bottom: 0xe3d79a },
  5: { name: 'Madera', top: 0xb08a55, side: 0x6b4a2b, bottom: 0xb08a55 },
  6: { name: 'Hojas', top: 0x3f8a2f, side: 0x3f8a2f, bottom: 0x3f8a2f },
  7: { name: 'Tablones', top: 0xc69a5b, side: 0xc69a5b, bottom: 0xc69a5b },
  8: { name: 'Ladrillo', top: 0xa4483a, side: 0xa4483a, bottom: 0xa4483a },
  9: { name: 'Blanco', top: 0xf1f1f1, side: 0xf1f1f1, bottom: 0xf1f1f1 },
  10: { name: 'Flor roja', top: 0xe63946, side: 0xe63946, bottom: 0x3f8a2f },
  11: { name: 'Flor amarilla', top: 0xffd23f, side: 0xffd23f, bottom: 0x3f8a2f },
  12: { name: 'Flor azul', top: 0x5a8dff, side: 0x5a8dff, bottom: 0x3f8a2f },
  13: { name: 'Pasto alto', top: 0x4f9a3a, side: 0x4f9a3a, bottom: 0x4f9a3a },
  14: { name: 'Arbusto de bayas', top: 0x2f7a35, side: 0x2f7a35, bottom: 0x2f7a35 },
  15: { name: 'Manzana', top: 0xd91e18, side: 0xd91e18, bottom: 0xd91e18 },
  16: { name: 'Abedul', top: 0xe8e4d8, side: 0xd9d4c4, bottom: 0xe8e4d8 },
  17: { name: 'Hojas de abedul', top: 0x8fc24a, side: 0x8fc24a, bottom: 0x8fc24a },
  18: { name: 'Pino', top: 0x7a5a3a, side: 0x4e3622, bottom: 0x7a5a3a },
  19: { name: 'Hojas de pino', top: 0x2b6b3d, side: 0x2b6b3d, bottom: 0x2b6b3d },
  20: { name: 'Cactus', top: 0x3f9a4a, side: 0x2f8a3c, bottom: 0x3f9a4a },
  21: { name: 'Fogata', top: 0xff8a1a, side: 0x6b4a2b, bottom: 0x6b4a2b },
  23: { name: 'Antorcha', top: 0xffc24a, side: 0x7a5230, bottom: 0x7a5230 },
  22: { name: 'Agua', top: 0x4b8be8, side: 0x3a78d4, bottom: 0x2f66b8 },
};
const WATER_Y = 10;
const isSolidId = (b) => b > 0 && (b < 10 || (b >= 16 && b <= 20));
const PLANT_IDS = new Set([10, 11, 12, 13, 14, 15, 21, 23]);
const HOTBAR = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const _c = new Color();
for (const id in BLOCKS) {
  const b = BLOCKS[id];
  b.rgb = ['top', 'side', 'bottom'].map((k) => { _c.set(b[k]); return [_c.r, _c.g, _c.b]; });
}

/* ---------- Ruido ---------- */
function hash(x, z, s = 0) {
  let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function smooth(t) { return t * t * (3 - 2 * t); }
function vnoise(x, z, s) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = smooth(x - xi), zf = smooth(z - zi);
  const a = hash(xi, zi, s), b = hash(xi + 1, zi, s), c = hash(xi, zi + 1, s), d = hash(xi + 1, zi + 1, s);
  return (a + (b - a) * xf) + ((c + (d - c) * xf) - (a + (b - a) * xf)) * zf;
}
function fbm(x, z, s) {
  let v = 0, amp = 0.5, f = 1, tot = 0;
  for (let i = 0; i < 4; i++) { v += vnoise(x * f, z * f, s + i * 17) * amp; tot += amp; amp *= 0.5; f *= 2; }
  return v / tot;
}

/* ---------- Mundo infinito (chunks que se generan al caminar) ---------- */
const chunks = new Map();          // 'cx,cz' -> Uint8Array(CS*H*CS)
const edits = new Map();           // 'cx,cz' -> { indice: bloque } (lo que el jugador cambió)
const WORLD_KEY = 'craftmundo.world.v1';
let editsDirty = false;

function heightAt(x, z) {
  const n = fbm(x / 48, z / 48, 1);
  const r = fbm(x / 14, z / 14, 7);
  const m = fbm(x / 130, z / 130, 31);
  const mount = Math.max(0, Math.min(1, (m - 0.52) * 3));
  let h = Math.round(13 + (n - 0.5) * 24 + (r - 0.5) * 6 + mount * mount * 24);
  return Math.max(4, Math.min(H - 8, h));
}
const treeAt = (x, z) => hash(x, z, 99) < 0.012;
const desertAt = (x, z, h) => h >= 12 && h < 29 && fbm(x / 110, z / 110, 77) > 0.585;
const treeKind = (x, z) => { const m = fbm(x / 90, z / 90, 55); return m < 0.44 ? 1 : m > 0.56 ? 2 : 0; }; // 0 roble, 1 abedul, 2 pino

function genChunk(cx, cz) {
  const c = new Uint8Array(CS * H * CS);
  const x0 = cx * CS, z0 = cz * CS;
  const li = (lx, y, lz) => (y * CS + lz) * CS + lx;
  for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
    const x = x0 + lx, z = z0 + lz;
    const h = heightAt(x, z);
    const des = desertAt(x, z, h);
    for (let y = 0; y <= h; y++) {
      let b;
      if (y === h) b = h <= 11 ? 4 : h >= 36 ? 9 : h >= 29 ? 3 : des ? 4 : 1;
      else if (y >= h - 3) b = h <= 11 ? 4 : h >= 29 ? 3 : des ? 4 : 2;
      else b = 3;
      c[li(lx, y, lz)] = b;
    }
    for (let y = h + 1; y <= WATER_Y; y++) c[li(lx, y, lz)] = 22;
    // flora del suelo
    if (h >= 12 && h < 29 && h + 1 < H && !treeAt(x, z)) {
      if (des) {
        if (hash(x, z, 43) < 0.012) { const ch = 2 + Math.floor(hash(x, z, 44) * 2); for (let k = 1; k <= ch; k++) c[li(lx, h + k, lz)] = 20; }
      } else if (h > 12) {
        const r = hash(x, z, 41);
        if (r < 0.03) c[li(lx, h + 1, lz)] = 10 + Math.floor(hash(x, z, 42) * 3);
        else if (r < 0.12) c[li(lx, h + 1, lz)] = 13;
        else if (r < 0.1325) c[li(lx, h + 1, lz)] = 14;
      }
    }
  }
  // árboles (se calculan también los de chunks vecinos que invaden este)
  for (let x = x0 - 2; x < x0 + CS + 2; x++) for (let z = z0 - 2; z < z0 + CS + 2; z++) {
    if (!treeAt(x, z)) continue;
    const h = heightAt(x, z);
    if (h <= 12 || h >= 28 || desertAt(x, z, h)) continue;
    const kind = treeKind(x, z);
    const th = kind === 2 ? 6 + Math.floor(hash(x, z, 5) * 3) : 4 + Math.floor(hash(x, z, 5) * 2);
    const wood = kind === 1 ? 16 : kind === 2 ? 18 : 5, leaf = kind === 1 ? 17 : kind === 2 ? 19 : 6;
    for (let y = 1; y <= th; y++) {
      const lx = x - x0, lz = z - z0;
      if (lx >= 0 && lx < CS && lz >= 0 && lz < CS) c[li(lx, h + y, lz)] = wood;
    }
    const put = (dx, dy, dz, id) => {
      const lx = x + dx - x0, lz = z + dz - z0, y = h + dy;
      if (lx < 0 || lx >= CS || lz < 0 || lz >= CS || y >= H || y < 0) return;
      if (c[li(lx, y, lz)] === 0) c[li(lx, y, lz)] = id;
    };
    if (kind === 2) {
      for (let dy = 2; dy <= th + 1; dy++) {
        const r = th + 1 - dy <= 0 ? 0 : Math.min(2, Math.ceil((th + 1 - dy) / 2.5));
        for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
          if (Math.abs(dx) + Math.abs(dz) > r + 1) continue;
          if (dx === 0 && dz === 0 && dy <= th) continue;
          put(dx, dy, dz, leaf);
        }
      }
    } else {
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = th - 1; dy <= th + 2; dy++) {
        const dist = Math.abs(dx) + Math.abs(dz) + Math.max(0, dy - th) * 1.5;
        if (dist > 3.2) continue;
        put(dx, dy, dz, leaf);
        if (kind === 0 && dy === th - 1 && (dx || dz) && hash(x + dx, z + dz, h + 7) < 0.1) put(dx, dy - 1, dz, 15);
      }
    }
  }
  const e = edits.get(cx + ',' + cz);
  if (e) for (const k in e) c[+k] = e[k];
  return c;
}
let lcx = NaN, lcz = NaN, lc = null;
function chunkAt(cx, cz) {
  if (cx === lcx && cz === lcz) return lc;
  const key = cx + ',' + cz;
  let c = chunks.get(key);
  if (!c) { c = genChunk(cx, cz); chunks.set(key, c); }
  lcx = cx; lcz = cz; lc = c;
  return c;
}
function get(x, y, z) {
  if (y < 0) return 3;
  if (y >= H) return 0;
  return chunkAt(x >> 4, z >> 4)[(y * CS + (z & 15)) * CS + (x & 15)];
}
function set(x, y, z, v) {
  if (y < 0 || y >= H) return;
  const cx = x >> 4, cz = z >> 4;
  const i = (y * CS + (z & 15)) * CS + (x & 15);
  chunkAt(cx, cz)[i] = v;
  const key = cx + ',' + cz;
  let e = edits.get(key);
  if (!e) { e = {}; edits.set(key, e); }
  e[i] = v;
  editsDirty = true;
}
function loadEdits() {
  try {
    const o = JSON.parse(localStorage.getItem(WORLD_KEY) || 'null');
    if (o) for (const key in o) {
      const a = o[key], e = {};
      for (let i = 0; i + 1 < a.length; i += 2) e[a[i]] = a[i + 1];
      edits.set(key, e);
    }
  } catch (_) { /* sin guardado */ }
}
function saveEdits() {
  if (!editsDirty || MP.role === 'guest') return;
  editsDirty = false;
  try {
    const o = {};
    for (const [key, e] of edits) { const a = []; for (const k in e) a.push(+k, e[k]); o[key] = a; }
    localStorage.setItem(WORLD_KEY, JSON.stringify(o));
  } catch (_) { /* lleno o bloqueado: se sigue jugando igual */ }
}
loadEdits();
// Punto de inicio: cerca del origen, en terreno llano y sin montaña
function treeNear(x, z) {
  for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) if (treeAt(x + dx, z + dz)) return true;
  return false;
}
function findSpawn() {
  for (let r = 0; r < 400; r += 4) {
    for (let k = 0; k < (r ? 8 : 1); k++) {
      const a = (k / 8) * Math.PI * 2, x = Math.round(Math.cos(a) * r), z = Math.round(Math.sin(a) * r);
      const h = heightAt(x, z);
      if (h >= 14 && h <= 22 && !treeNear(x, z)) return [x, z];
    }
  }
  return [0, 0];
}
const SPAWN = findSpawn();

/* ---------- Mallado de chunks (caras visibles + oclusión ambiental) ---------- */
const SHADE = [0.82, 0.82, 1.0, 0.5, 0.68, 0.68]; // por eje normal: +x/-x, +y/-y, +z/-z
const AO = [0.55, 0.72, 0.87, 1.0];
const solid = (x, y, z) => isSolidId(get(x, y, z));

function addBox(pos, col, ind, x0, y0, z0, x1, y1, z1, rgb) {
  const F = [
    [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], 0],
    [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], 1],
    [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 2],
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 3],
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 4],
    [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 5],
  ];
  for (const f of F) {
    const base = pos.length / 3, m = SHADE[f[4]];
    for (let i = 0; i < 4; i++) { pos.push(f[i][0], f[i][1], f[i][2]); col.push(rgb[0] * m, rgb[1] * m, rgb[2] * m); }
    ind.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}
function plantMesh(b, x, y, z, pos, col, ind) {
  const jx = (hash(x, z, 61) - 0.5) * 0.3, jz = (hash(x, z, 62) - 0.5) * 0.3;
  const B = (a, b2, c, d, e, f, rgb) => addBox(pos, col, ind, x + a, y + b2, z + c, x + d, y + e, z + f, rgb);
  if (b >= 10 && b <= 12) {
    const cl = [[0.9, 0.2, 0.25], [1, 0.84, 0.2], [0.35, 0.55, 1]][b - 10];
    B(0.47 + jx, 0, 0.47 + jz, 0.53 + jx, 0.42, 0.53 + jz, [0.25, 0.6, 0.25]);
    B(0.34 + jx, 0.4, 0.34 + jz, 0.66 + jx, 0.62, 0.66 + jz, cl);
    B(0.45 + jx, 0.62, 0.45 + jz, 0.55 + jx, 0.7, 0.55 + jz, [1, 0.92, 0.45]);
  } else if (b === 13) {
    for (let i = 0; i < 4; i++) {
      const px = 0.15 + hash(x + i, z, 63) * 0.7, pz = 0.15 + hash(x, z + i, 64) * 0.7, h = 0.35 + hash(x + i, z + i, 65) * 0.4;
      const g = i % 2 ? [0.3, 0.66, 0.26] : [0.4, 0.74, 0.3];
      B(px - 0.05, 0, pz - 0.05, px + 0.05, h, pz + 0.05, g);
    }
  } else if (b === 14) {
    B(0.12, 0, 0.12, 0.88, 0.55, 0.88, [0.18, 0.5, 0.22]);
    for (const [a, c2, d] of [[0.08, 0.25, 0.35], [0.6, 0.3, 0.9], [0.35, 0.42, 0.08], [0.82, 0.18, 0.5], [0.45, 0.5, 0.5]]) B(a, c2, d, a + 0.14, c2 + 0.14, d + 0.14, [0.85, 0.1, 0.3]);
  } else if (b === 15) {
    B(0.34, 0.5, 0.34, 0.66, 0.84, 0.66, [0.86, 0.12, 0.1]);
    B(0.47, 0.84, 0.47, 0.53, 0.96, 0.53, [0.4, 0.26, 0.12]);
  } else if (b === 23) {
    B(0.44, 0, 0.44, 0.56, 0.6, 0.56, [0.48, 0.32, 0.18]); B(0.4, 0.6, 0.4, 0.6, 0.78, 0.6, [1, 0.55, 0.1]); B(0.45, 0.78, 0.45, 0.55, 0.9, 0.55, [1, 0.88, 0.3]);
  } else if (b === 21) {
    const w = [0.42, 0.28, 0.15];
    B(0.08, 0, 0.3, 0.92, 0.14, 0.42, w); B(0.08, 0, 0.58, 0.92, 0.14, 0.7, w); B(0.3, 0.14, 0.08, 0.42, 0.26, 0.92, w);
    B(0.3, 0.06, 0.3, 0.7, 0.34, 0.7, [1, 0.45, 0.1]); B(0.38, 0.3, 0.38, 0.62, 0.62, 0.62, [1, 0.8, 0.2]);
  }
}
function buildChunk(cx, cz) {
  const pos = [], col = [], ind = [];
  const x0 = cx * CS, z0 = cz * CS;
  const p = [0, 0, 0], q = [0, 0, 0];
  const data = chunkAt(cx, cz);
  for (let y = 0; y < H; y++) for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
    const x = x0 + lx, z = z0 + lz;
    const b = data[(y * CS + lz) * CS + lx];
    if (!b) continue;
    if (PLANT_IDS.has(b)) { plantMesh(b, x, y, z, pos, col, ind); continue; }
    const def = BLOCKS[b];
    const jit = 0.94 + hash(x * 3 + y, z * 7 + y * 5, 3) * 0.12;
    for (let a = 0; a < 3; a++) for (let s = -1; s <= 1; s += 2) {
      const nb = [x, y, z]; nb[a] += s;
      if (solid(nb[0], nb[1], nb[2])) continue;
      if (b === 22 && get(nb[0], nb[1], nb[2]) === 22) continue;
      const u = (a + 1) % 3, v = (a + 2) % 3;
      const kind = a === 1 ? (s > 0 ? 0 : 2) : 1;
      const rgb = def.rgb[kind];
      const shade = SHADE[a * 2 + (s > 0 ? 0 : 1)] * jit;
      const base = pos.length / 3;
      const ao = [];
      for (let i = 0; i < 4; i++) {
        const cu = (i === 1 || i === 2) ? 1 : 0, cv = (i >= 2) ? 1 : 0;
        p[0] = x; p[1] = y; p[2] = z;
        p[a] += s > 0 ? 1 : 0; p[u] += cu; p[v] += cv;
        pos.push(p[0], p[1], p[2]);
        const su = cu ? 1 : -1, sv = cv ? 1 : -1;
        q[0] = nb[0]; q[1] = nb[1]; q[2] = nb[2];
        q[u] += su; const s1 = solid(q[0], q[1], q[2]) ? 1 : 0; q[u] -= su;
        q[v] += sv; const s2 = solid(q[0], q[1], q[2]) ? 1 : 0; q[v] -= sv;
        q[u] += su; q[v] += sv; const s3 = solid(q[0], q[1], q[2]) ? 1 : 0;
        const o = (s1 && s2) ? 0 : 3 - (s1 + s2 + s3);
        ao.push(o);
        const m = shade * AO[o];
        col.push(rgb[0] * m, rgb[1] * m, rgb[2] * m);
      }
      const flip = ao[0] + ao[2] > ao[1] + ao[3];
      if (s > 0) {
        if (!flip) ind.push(base, base + 1, base + 2, base, base + 2, base + 3);
        else ind.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
      } else {
        if (!flip) ind.push(base, base + 2, base + 1, base, base + 3, base + 2);
        else ind.push(base + 1, base + 3, base + 2, base + 1, base, base + 3);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.setIndex(new BufferAttribute(new Uint32Array(ind), 1));
  g.computeBoundingSphere();
  return g;
}

/* ---------- Escena ---------- */
const canvas = document.getElementById('c');
const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.autoClear = false;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const SKY = 0x9ccfff;
const scene = new Scene();
scene.background = new Color(SKY);
scene.fog = new Fog(SKY, 40, 85);
const camera = new PerspectiveCamera(72, 1, 0.05, 300);
camera.rotation.order = 'YXZ';
const mat = new MeshBasicMaterial({ vertexColors: true });

const chunkMeshes = new Map();
function rebuild(cx, cz) {
  const key = cx + ',' + cz;
  const old = chunkMeshes.get(key);
  const g = buildChunk(cx, cz);
  if (old) { old.geometry.dispose(); old.geometry = g; return; }
  const m = new Mesh(g, mat);
  scene.add(m);
  chunkMeshes.set(key, m);
}

/* ---------- Jugador (modelo en tercera persona) ---------- */
const model = new Group();
model.rotation.order = 'YXZ';
function part(w, h, d, color, x, y, z, pivotTop = false) {
  const geo = new BoxGeometry(w, h, d);
  if (pivotTop) geo.translate(0, -h / 2, 0);
  const m = new Mesh(geo, new MeshBasicMaterial({ color }));
  m.position.set(x, y, z);
  model.add(m);
  return m;
}
const head = part(0.5, 0.5, 0.5, 0xf0c39a, 0, 1.55, 0);
const hair = part(0.5, 0.14, 0.52, 0x5a3a1e, 0, 1.78, 0.0);                // pelo / casco
const eyeL = part(0.08, 0.08, 0.02, 0x222222, -0.12, 1.58, -0.255);          // ojos
const eyeR = part(0.08, 0.08, 0.02, 0x222222, 0.12, 1.58, -0.255);
const torso = part(0.5, 0.7, 0.28, 0x3b82c4, 0, 0.95, 0);                   // torso
const armL = part(0.2, 0.7, 0.22, 0x3b82c4, -0.36, 1.3, 0, true);
const armR = part(0.2, 0.7, 0.22, 0x3b82c4, 0.36, 1.3, 0, true);
function makeAxe() {
  const g = new Group();
  const handle = new Mesh(new BoxGeometry(0.07, 0.62, 0.07), new MeshBasicMaterial({ color: 0x7a5230 }));
  handle.position.y = 0.2;
  const blade = new Mesh(new BoxGeometry(0.06, 0.24, 0.34), new MeshBasicMaterial({ color: 0xb9c0c8 }));
  blade.position.set(0, 0.42, -0.14);
  const edge = new Mesh(new BoxGeometry(0.04, 0.3, 0.06), new MeshBasicMaterial({ color: 0xe9eef3 }));
  edge.position.set(0, 0.42, -0.33);
  g.add(handle, blade, edge);
  return g;
}
function makePick() {
  const g = new Group();
  const handle = new Mesh(new BoxGeometry(0.07, 0.62, 0.07), new MeshBasicMaterial({ color: 0x7a5230 }));
  handle.position.y = 0.2;
  const head = new Mesh(new BoxGeometry(0.08, 0.08, 0.52), new MeshBasicMaterial({ color: 0x9aa3ad }));
  head.position.set(0, 0.46, 0);
  const tipA = new Mesh(new BoxGeometry(0.07, 0.07, 0.1), new MeshBasicMaterial({ color: 0xdfe5ea }));
  tipA.position.set(0, 0.42, -0.3);
  const tipB = tipA.clone(); tipB.position.z = 0.3;
  g.add(handle, head, tipA, tipB);
  return g;
}
function makeWeapon(kind) {
  const g = new Group();
  const add = (w, h, d, c, y, z) => { const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: c })); m.position.set(0, y, z || 0); g.add(m); };
  if (kind === 'rumi') {            // espada
    add(0.06, 0.26, 0.06, 0x2a1a3a, 0.1); add(0.3, 0.05, 0.1, 0xe5b92e, 0.25);
    add(0.05, 0.8, 0.1, 0xd8e8ff, 0.68); add(0.02, 0.8, 0.12, 0xffffff, 0.68); add(0.04, 0.1, 0.08, 0xffffff, 1.12);
  } else if (kind === 'mira') {     // glaive
    add(0.05, 1.0, 0.05, 0x3a1520, 0.35); add(0.04, 0.38, 0.16, 0xff6b78, 1.05, -0.04); add(0.04, 0.14, 0.08, 0xffffff, 1.3, -0.08);
  } else {                          // cuchillo
    add(0.06, 0.22, 0.06, 0x222222, 0.1); add(0.16, 0.04, 0.06, 0xb8c0cc, 0.22); add(0.04, 0.34, 0.08, 0xeaf2f8, 0.4);
  }
  return g;
}
const weap3 = {}, handW = {}, tools3 = {}, toolsH = {};
function makeSword(bc, ec) {
  const g = new Group();
  const add = (w, h, d, c, y) => { const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: c })); m.position.set(0, y, 0); g.add(m); };
  add(0.07, 0.3, 0.07, 0x7a5230, 0.1); add(0.26, 0.06, 0.1, 0x5a3a1c, 0.27); add(0.07, 0.6, 0.13, bc, 0.6); add(0.03, 0.6, 0.15, ec, 0.6); add(0.05, 0.08, 0.1, ec, 0.94);
  return g;
}
function makeRod() {
  const g = new Group();
  const add = (w, h, d, c, y, z, rx) => { const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: c })); m.position.set(0, y, z); if (rx) m.rotation.x = rx; g.add(m); };
  add(0.05, 0.9, 0.05, 0x8a6236, 0.35, 0, 0); add(0.07, 0.1, 0.07, 0x333333, 0.02, 0, 0); add(0.015, 0.5, 0.015, 0xf2f2f2, 0.85, -0.12, 0.2); add(0.06, 0.06, 0.06, 0xd9342b, 0.6, -0.2, 0);
  return g;
}
function makeTorchItem() {
  const g = new Group();
  const add = (w, h, d, c, y) => { const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: c })); m.position.set(0, y, 0); g.add(m); };
  add(0.08, 0.5, 0.08, 0x7a5230, 0.2); add(0.14, 0.16, 0.14, 0xff8a1a, 0.52); add(0.09, 0.12, 0.09, 0xffe04a, 0.64);
  return g;
}
const TOOL_MESH = { swordW: () => makeSword(0xc69a5b, 0xe6c58a), swordS: () => makeSword(0x8a8d91, 0xdfe3e8), rod: makeRod, torch: makeTorchItem };
let axe3, handAxe, pick3, handPick, handSleeve, handSkin;
{
  axe3 = makeAxe();
  axe3.scale.setScalar(0.9);
  axe3.position.set(0, -0.72, -0.12);
  axe3.rotation.x = -1.2;
  armR.add(axe3);
  pick3 = makePick();
  pick3.scale.setScalar(0.9);
  pick3.position.set(0, -0.72, -0.12);
  pick3.rotation.x = -1.2;
  armR.add(pick3);
  for (const k of ['rumi', 'mira', 'zoey']) { const w = makeWeapon(k); w.scale.setScalar(0.9); w.position.set(0, -0.72, -0.12); w.rotation.x = -1.2; w.visible = false; armR.add(w); weap3[k] = w; }
  for (const k in TOOL_MESH) { const w = TOOL_MESH[k](); w.scale.setScalar(0.9); w.position.set(0, -0.72, -0.12); w.rotation.x = -1.2; w.visible = false; armR.add(w); tools3[k] = w; }
}

/* ---------- Mano en primera persona (se dibuja encima de todo) ---------- */
const handScene = new Scene();
const handCam = new PerspectiveCamera(60, 1, 0.05, 10);
const hand = new Group();
{
  handSleeve = new Mesh(new BoxGeometry(0.17, 0.17, 0.5), new MeshBasicMaterial({ color: 0x3b82c4 }));
  handSleeve.position.set(0, 0, -0.25);
  handSkin = new Mesh(new BoxGeometry(0.17, 0.17, 0.2), new MeshBasicMaterial({ color: 0xf0c39a }));
  handSkin.position.set(0, 0, -0.6);
  handAxe = makeAxe();
  handAxe.position.set(0, 0.03, -0.62);
  handAxe.rotation.set(0.2, 0, 0);
  handPick = makePick();
  handPick.position.set(0, 0.03, -0.62);
  handPick.rotation.set(0.2, 0, 0);
  hand.add(handSleeve, handSkin, handAxe, handPick);
  for (const k of ['rumi', 'mira', 'zoey']) { const w = makeWeapon(k); w.position.set(0, 0.03, -0.62); w.rotation.set(0.2, 0, 0); w.visible = false; hand.add(w); handW[k] = w; }
  for (const k in TOOL_MESH) { const w = TOOL_MESH[k](); w.position.set(0, 0.03, -0.62); w.rotation.set(0.2, 0, 0); w.visible = false; hand.add(w); toolsH[k] = w; }
}
hand.scale.setScalar(0.72);
handScene.add(hand);
let swing = 0, bobT = 0;
function startSwing() { if (swing === 0) swing = 0.0001; }

/* ---------- Grietas al romper ---------- */
const crack = new Mesh(new BoxGeometry(1.012, 1.012, 1.012), new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false }));
crack.visible = false;
scene.add(crack);
const legL = part(0.24, 0.6, 0.26, 0x2d3a8c, -0.13, 0.6, 0, true);
const legR = part(0.24, 0.6, 0.26, 0x2d3a8c, 0.13, 0.6, 0, true);

/* ---------- Poderes (uno por armadura) ---------- */
const POWERS = {
  rojo:    { icon: '\u26A1', name: 'Rayo', cd: 3, desc: 'Rayo: 2 corazones' },
  spider:  { icon: '\uD83D\uDD78\uFE0F', name: 'Telara\u00F1a', cd: 6, desc: 'Atrapa 4 s y 1 coraz\u00F3n' },
  capitan: { icon: '\uD83D\uDEE1\uFE0F', name: 'Escudo', cd: 8, desc: 'Sin da\u00F1o 4 s' },
  verde:   { icon: '\uD83D\uDCAA', name: 'Fuerza', passive: true, desc: 'Golpes de 2 corazones' },
  thor:    { icon: '\uD83D\uDD28', name: 'Martillo', cd: 4, desc: 'Lanzar: 2 corazones' },
  ciclope: { icon: '\uD83D\uDC41\uFE0F', name: 'Rayo \u00F3ptico', cd: 2, desc: 'Rayo rojo sostenido que rebota' },
  rumi:    { icon: '\uD83D\uDDE1\uFE0F', name: 'Espada', cd: 2, desc: 'Tajo: 2 corazones' },
  mira:    { icon: '\uD83C\uDF00', name: 'Giro', cd: 4, desc: 'Giro: 2 corazones' },
  zoey:    { icon: '\uD83D\uDD2A', name: 'Cuchillos', cd: 3, desc: '2 tandas de 3 cuchillos' },
};
// Segundo poder (tecla Q): volar con energía (Iron Man), columpio (Spider-Man), volar con el martillo (Thor)
const POWERS2 = {
  rojo:   { icon: '\uD83E\uDDBE', name: 'Volar', desc: 'Tecla Q' },
  spider: { icon: '\uD83D\uDD77\uFE0F', name: 'Columpio', desc: 'Mantén Q' },
  thor:   { icon: '\uD83C\uDF29\uFE0F', name: 'Volar', desc: 'Tecla Q' },
};
const IRON_MAX = 15, THOR_FLY = 4, THOR_CD = 6;
let ifly = false, ironEnergy = IRON_MAX, thorFlyT = 0, thorCd = 0, rope = null, ham = null, tiltS = 0;
const power2El = document.getElementById('power2');
const power2Fill = power2El.querySelector('i');
const RAY_TIME = 10;
let rayT = 0, rayAcc = 0;
const OPTIC_TIME = 1.5;
let opticT = 0, opticAcc = 0, zoeyShots = 2, zoeyRecharge = 0;
let curSkin = 'rojo', powerCd = 0, powerMax = 1, shieldT = 0, beamT = 0;
const powerEl = document.getElementById('power');
const powerFill = powerEl.querySelector('i');
const shieldFx = document.getElementById('shieldfx');
function refreshPower() {
  const pw = POWERS[curSkin];
  powerEl.querySelector('.ic').textContent = pw.icon;
  powerEl.querySelector('.nm').textContent = pw.name;
  powerEl.querySelector('.ds').textContent = pw.passive ? pw.desc : 'Tecla E';
  powerEl.classList.toggle('passive', !!pw.passive);
  powerCd = 0; shieldT = 0; rayT = 0; opticT = 0; zoeyShots = 2;
  ifly = false; thorFlyT = 0; thorCd = 0; rope = null; ham = null;
  const p2 = POWERS2[curSkin];
  power2El.style.display = p2 ? 'flex' : 'none';
  if (p2) {
    power2El.querySelector('.ic').textContent = p2.icon;
    power2El.querySelector('.nm').textContent = p2.name;
    power2El.querySelector('.ds').textContent = p2.desc;
  }
}

/* ---------- Armaduras (inspiradas en superhéroes, sin logos) ---------- */
const SKINS = {
  rojo:    { name: 'Rojo y Oro',     short: 'Iron Man',        head: 0xc4282d, hair: 0xc4282d, eyes: 0xffffff, torso: 0xc4282d, arm: 0xc4282d, glove: 0xe5b92e, leg: 0xc4282d, boot: 0xe5b92e, plate: 0xe5b92e, glow: 0x7fe9ff },
  verde:   { name: 'Gigante Verde',  short: 'Hulk',            head: 0x5db346, hair: 0x23301a, eyes: 0x16260f, torso: 0x5db346, arm: 0x5db346, glove: 0x5db346, leg: 0x6b3f8f, boot: 0x5db346 },
  capitan: { name: 'Azul y Rojo',    short: 'Capit\u00E1n Am\u00E9rica', head: 0xf0c39a, hair: 0x2b4f9c, eyes: 0x222222, torso: 0x2b4f9c, arm: 0x2b4f9c, glove: 0xc4282d, leg: 0x2b4f9c, boot: 0xc4282d, belt: true },
  spider:  { name: 'Trepamuros',     short: 'Spider-Man',      head: 0xc4282d, hair: 0xc4282d, eyes: 0xffffff, torso: 0xc4282d, arm: 0xc4282d, glove: 0xc4282d, leg: 0x2b4f9c, boot: 0xc4282d, web: true, bigEyes: true },
  thor:    { name: 'Dios del Trueno', short: 'Thor',           head: 0xf0c39a, hair: 0xe8c765, eyes: 0x222222, torso: 0x6b7684, arm: 0x6b7684, glove: 0x9aa3ad, leg: 0x2a2f38, boot: 0x5a4632, cape: true },
  ciclope: { name: 'Azul y Amarillo', short: 'C\u00EDclope', head: 0xf0c39a, hair: 0x5a3a1e, eyes: 0x222222, torso: 0x2b5fcf, arm: 0x2b5fcf, glove: 0xe5b92e, leg: 0x2b5fcf, boot: 0xe5b92e, visor: 0xe0202a, belt2: 0xe5b92e },
  rumi:    { name: 'Cazadora Violeta', short: 'Rumi',          head: 0xf0c39a, hair: 0x7a3fd0, eyes: 0x222222, torso: 0x1b1c2b, arm: 0x1b1c2b, glove: 0x7a3fd0, leg: 0x1b1c2b, boot: 0x7a3fd0, hb: { s: 1, y: 1.15 }, weapon: 'rumi', hunter: true },
  mira:    { name: 'Cazadora Roja',  short: 'Mira',            head: 0xf0c39a, hair: 0x14121a, eyes: 0x222222, torso: 0x2a1520, arm: 0x2a1520, glove: 0xc4282d, leg: 0x14121a, boot: 0xc4282d, pony: true, weapon: 'mira', hunter: true },
  zoey:    { name: 'Cazadora Celeste', short: 'Zoey',          head: 0xf0c39a, hair: 0x2fb5d9, eyes: 0x222222, torso: 0x2a7fb0, arm: 0x2a7fb0, glove: 0xf2f2f2, leg: 0x20242f, boot: 0xf2f2f2, hb: { s: 0.4, y: 1.5 }, weapon: 'zoey', hunter: true },
};
const SKIN_KEYS = Object.keys(SKINS);
const plate = part(0.4, 0.32, 0.02, 0xe5b92e, 0, 1.54, -0.2515);
const visorM = part(0.54, 0.11, 0.03, 0xe0202a, 0, 1.59, -0.262);
const belt2M = part(0.52, 0.09, 0.3, 0xe5b92e, 0, 0.66, 0);
const cape = part(0.5, 0.95, 0.05, 0xc4282d, 0, 0.95, 0.17);
const hairBack = part(0.54, 0.95, 0.1, 0x7a3fd0, 0, 1.15, 0.22);
const pony = part(0.16, 0.55, 0.16, 0x14121a, 0, 1.62, 0.33);
const glow = part(0.16, 0.16, 0.02, 0x7fe9ff, 0, 1.1, -0.145);
const beltRed = part(0.52, 0.09, 0.3, 0xc4282d, 0, 0.66, 0);
const beltWhite = part(0.52, 0.09, 0.3, 0xf2f2f2, 0, 0.76, 0);
const webV = part(0.04, 0.5, 0.01, 0x2a0a0a, 0, 0.98, -0.145);
const webH = part(0.4, 0.04, 0.01, 0x2a0a0a, 0, 1.05, -0.145);
function limbCap(parent, w, h, d, y) {
  const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: 0xffffff }));
  m.position.y = y;
  parent.add(m);
  return m;
}
const gloves = [limbCap(armL, 0.22, 0.2, 0.24, -0.6), limbCap(armR, 0.22, 0.2, 0.24, -0.6)];
const boots = [limbCap(legL, 0.26, 0.2, 0.3, -0.5), limbCap(legR, 0.26, 0.2, 0.3, -0.5)];
const flames = [limbCap(legL, 0.16, 0.4, 0.16, -0.75), limbCap(legR, 0.16, 0.4, 0.16, -0.75)];
flames.forEach((f) => { f.material.color.setHex(0xffa53a); f.visible = false; });
function applySkin(key) {
  const k = SKINS[key];
  curSkin = key; refreshPower();
  head.material.color.setHex(k.head);
  hair.material.color.setHex(k.hair);
  [eyeL, eyeR].forEach((e) => { e.material.color.setHex(k.eyes); e.scale.set(k.bigEyes ? 1.7 : 1, k.bigEyes ? 1.9 : 1, 1); });
  torso.material.color.setHex(k.torso);
  armL.material.color.setHex(k.arm); armR.material.color.setHex(k.arm);
  legL.material.color.setHex(k.leg); legR.material.color.setHex(k.leg);
  gloves.forEach((g) => g.material.color.setHex(k.glove));
  boots.forEach((g) => g.material.color.setHex(k.boot));
  plate.visible = !!k.plate; if (k.plate) plate.material.color.setHex(k.plate);
  visorM.visible = !!k.visor; if (k.visor) visorM.material.color.setHex(k.visor);
  belt2M.visible = !!k.belt2; if (k.belt2) belt2M.material.color.setHex(k.belt2);
  glow.visible = !!k.glow; if (k.glow) glow.material.color.setHex(k.glow);
  cape.visible = !!k.cape;
  hairBack.visible = !!k.hb; if (k.hb) { hairBack.material.color.setHex(k.hair); hairBack.scale.y = k.hb.s; hairBack.position.y = k.hb.y; }
  pony.visible = !!k.pony; if (k.pony) pony.material.color.setHex(k.hair);
  beltRed.visible = beltWhite.visible = !!k.belt;
  webV.visible = webH.visible = !!k.web;
  handSleeve.material.color.setHex(k.arm);
  handSkin.material.color.setHex(k.glove);
}
applySkin('rojo');
model.visible = false;
scene.add(model);

/* ---------- Resaltado del bloque apuntado ---------- */
const hl = new LineSegments(new EdgesGeometry(new BoxGeometry(1.005, 1.005, 1.005)), new LineBasicMaterial({ color: 0x000000 }));
hl.visible = false;
scene.add(hl);

/* ---------- Estado ---------- */
const P = { x: SPAWN[0] + 0.5, y: 0, z: SPAWN[1] + 0.5, vx: 0, vy: 0, vz: 0, ex: 0, ez: 0, ground: false, fly: false };
let yaw = 0, pitch = -0.1, third = false, front = false, sel = 0;
const keys = {};
let locked = false, fallback = false;

function collides(px, py, pz) { return boxHit(px, py, pz, PW, PH); }
function boxHit(px, py, pz, hw, hh) {
  const x0 = Math.floor(px - hw), x1 = Math.floor(px + hw);
  const y0 = Math.floor(py), y1 = Math.floor(py + hh);
  const z0 = Math.floor(pz - hw), z1 = Math.floor(pz + hw);
  for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (solid(x, y, z)) return true;
  return false;
}

function placeAtSpawn() {
  P.x = SPAWN[0] + 0.5; P.z = SPAWN[1] + 0.5; P.vx = P.vy = P.vz = 0;
  let y = H - 1;
  while (y > 0 && !solid(Math.floor(P.x), y, Math.floor(P.z))) y--;
  P.y = y + 1.01;
}
// Si el jugador queda dentro de un bloque, se lo saca hacia arriba (o vuelve al inicio)
function unstick() {
  for (let k = 1; k <= 80; k++) {
    if (!collides(P.x, P.y + 0.1 * k, P.z)) { P.y += 0.1 * k; P.vy = 0; return; }
  }
  placeAtSpawn();
}
function physics(dt) {
  const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  const r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  let mx = -sy * f + cy * r, mz = -cy * f - sy * r;
  const len = Math.hypot(mx, mz);
  if (len > 0) { mx /= len; mz /= len; }
  const sprint = keys.ControlLeft || keys.ControlRight;
  const inW = !P.fly && get(Math.floor(P.x), Math.floor(P.y + 0.5), Math.floor(P.z)) === 22;
  if (inW) P.waterT = 0.3; else P.waterT = Math.max(0, (P.waterT || 0) - dt);
  const speed = (P.fly ? 11 : 4.5) * (sprint ? 1.6 : 1) * (inW ? 0.55 : 1);
  P.vx = mx * speed + P.ex; P.vz = mz * speed + P.ez;
  const dec = Math.exp(-dt * (P.ground ? 7 : 0.5)); P.ex *= dec; P.ez *= dec;
  if (P.fly) {
    P.vy = ((keys.Space ? 1 : 0) - (keys.ShiftLeft || keys.ShiftRight ? 1 : 0)) * 9;
  } else if (inW) {
    P.vy = keys.Space ? 3.8 : Math.max(P.vy - 10 * dt, -2.4); P.ground = false;
  } else {
    P.vy = Math.max(P.vy - 28 * dt, glideT > 0 ? -3 : -30);
    if (P.ground && keys.Space) { P.vy = 8.6; P.ground = false; }
    else if (P.waterT > 0 && keys.Space && !P.ground) P.vy = Math.max(P.vy, 7);
  }
  // X
  let nx = P.x + P.vx * dt;
  if (collides(nx, P.y, P.z)) nx = P.vx > 0 ? Math.floor(nx + PW) - PW - 0.001 : Math.floor(nx - PW) + 1 + PW + 0.001;
  P.x = nx;
  // Z
  let nz = P.z + P.vz * dt;
  if (collides(P.x, P.y, nz)) nz = P.vz > 0 ? Math.floor(nz + PW) - PW - 0.001 : Math.floor(nz - PW) + 1 + PW + 0.001;
  P.z = nz;
  // Y
  let ny = P.y + P.vy * dt;
  P.ground = false;
  if (collides(P.x, ny, P.z)) {
    if (P.vy < 0) { ny = Math.floor(ny) + 1; P.ground = true; }
    else ny = Math.floor(ny + PH) - PH - 0.001;
    P.vy = 0;
  }
  P.y = ny;
  return len > 0;
}

/* ---------- Raycast de bloques (DDA) ---------- */
function lookDir() {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}
function raycast(o, d, max, forTarget) {
  let x = Math.floor(o[0]), y = Math.floor(o[1]), z = Math.floor(o[2]);
  const step = d.map((v) => (v > 0 ? 1 : -1));
  const tDelta = d.map((v) => (v === 0 ? Infinity : Math.abs(1 / v)));
  const cell = [x, y, z];
  const tMax = [0, 1, 2].map((i) => {
    if (d[i] === 0) return Infinity;
    const b = step[i] > 0 ? cell[i] + 1 - o[i] : o[i] - cell[i];
    return b * tDelta[i];
  });
  let t = 0, face = [0, 0, 0];
  while (t <= max) {
    const bb = get(cell[0], cell[1], cell[2]);
    if (bb && bb !== 22 && (forTarget || isSolidId(bb))) return { dist: t, pos: cell.slice(), prev: [cell[0] + face[0], cell[1] + face[1], cell[2] + face[2]] };
    let a = 0;
    if (tMax[1] < tMax[a]) a = 1;
    if (tMax[2] < tMax[a]) a = 2;
    t = tMax[a];
    cell[a] += step[a];
    tMax[a] += tDelta[a];
    face = [0, 0, 0]; face[a] = -step[a];
  }
  return null;
}

function touchChunks(x, z) {
  const cx = x >> 4, cz = z >> 4;
  rebuild(cx, cz);
  const lx = x & 15, lz = z & 15;
  if (lx === 0) rebuild(cx - 1, cz);
  if (lx === CS - 1) rebuild(cx + 1, cz);
  if (lz === 0) rebuild(cx, cz - 1);
  if (lz === CS - 1) rebuild(cx, cz + 1);
}

let target = null;

// Inventario: empieza vacío, se llena al romper bloques
const inv = {};
for (const id of HOTBAR) inv[id] = 0;
// Segundos para romper cada bloque (con la mano / el hacha)
// Segundos con la mano sola. La madera cuesta mucho: conviene fabricar el hacha.
const HARD = { 1: 0.7, 2: 0.6, 4: 0.5, 5: 6.0, 6: 0.8, 7: 2.0, 9: 0.6, 10: 0.15, 11: 0.15, 12: 0.15, 13: 0.12, 14: 0.3, 15: 0.2, 16: 6.0, 17: 0.8, 18: 6.0, 19: 0.8, 20: 0.8, 21: 0.3, 22: 99, 23: 0.1 };
const DROP = { 16: 5, 17: 6, 18: 5, 19: 6 };
// Segundos con el hacha (solo cambia madera, hojas y tablones)
const AXE_T = { 5: 1.2, 6: 0.25, 7: 0.6, 16: 1.2, 17: 0.25, 18: 1.2, 19: 0.25 };
// Piedra y ladrillo: SOLO con pico (segundos con pico)
const PICK_T = { 3: 1.0, 8: 1.0 };
const needsPick = (id) => PICK_T[id] !== undefined;
const items = { palo: 0, manzana: 0, bayas: 0, antorcha: 0, raw: {}, cooked: {} };
let packOpen = false, cook = null;
let hasAxe = false, hasPick = false, held = 'none';
let hasSwordW = false, hasSwordS = false, hasRod = false;
let bar = [];
const TOOLDEF = { pick: ['\u26cf\ufe0f', 'Pico'], axe: ['\ud83e\ude93', 'Hacha'], swordW: ['\ud83d\udde1\ufe0f', 'Espada de madera'], swordS: ['\u2694\ufe0f', 'Espada de piedra'], rod: ['\ud83c\udfa3', 'Ca\u00f1a de pescar'], torch: ['\ud83d\udd26', 'Antorcha'] };
const TOOL_KEYS = Object.keys(TOOLDEF);
const owns = (t) => (t === 'pick' ? hasPick : t === 'axe' ? hasAxe : t === 'swordW' ? hasSwordW : t === 'swordS' ? hasSwordS : t === 'rod' ? hasRod : items.antorcha > 0);
const selTool = () => { const b = bar[sel]; return b && b.t ? b.t : null; };
const axeOn = () => hasAxe && (!selTool() || selTool() === 'axe');
const pickOn = () => hasPick && (!selTool() || selTool() === 'pick');
const breakTime = (id) => (needsPick(id) ? PICK_T[id] : (axeOn() && AXE_T[id]) || HARD[id]);
const wantTool = (id) => (needsPick(id) ? (pickOn() ? 'pick' : 'none') : (AXE_T[id] && axeOn() ? 'axe' : 'none'));

function breakBlock() {
  if (!target) return false;
  const [x, y, z] = target.pos;
  if (y === 0) return false;
  const id = get(x, y, z);
  if (id === 22) return false;
  set(x, y, z, 0);
  touchChunks(x, z);
  mpBlock(x, y, z, 0);
  const dr = DROP[id] || id;
  if (id === 14) { items.bayas += 2; updateItems(); flash('+2 bayas'); }
  else if (id === 15) { items.manzana++; updateItems(); flash('+1 manzana'); }
  else if (id === 23) { items.antorcha++; rebuildBar(); updateItems(); }
  else if (inv[dr] !== undefined) { inv[dr]++; updateHotbar(); }
  return true;
}
function placeBlock() {
  const st = selTool();
  if (st === 'rod') { castRod(); startSwing(); return; }
  if (st === 'torch') { placeTorch(); return; }
  if (st) return;
  if (!target) return;
  const [x, y, z] = target.prev;
  const id = HOTBAR[sel];
  if (inv[id] <= 0) { flashEmpty(); return; }
  const gb = get(x, y, z);
  if (y < 0 || y >= H || (gb && gb !== 22)) return;
  set(x, y, z, id);
  if (collides(P.x, P.y, P.z)) { set(x, y, z, 0); return; } // no encerrarse
  inv[id]--;
  updateHotbar();
  touchChunks(x, z);
  mpBlock(x, y, z, id);
  startSwing();
}

/* ---------- Monstruos ---------- */
const monsters = [];
const MW = 0.35, MH = 1.7, MAX_MONSTERS = 4, HIT_REACH = 3.6;
let spawnT = 0, attackCd = 0, clickPending = false;

/* ---------- Día y noche ---------- */
const DAY_LEN = 240, NIGHT_LEN = 120, CYCLE = DAY_LEN + NIGHT_LEN;
let dayT = 0; // segundos dentro del ciclo; 0..DAY_LEN = día, luego noche
let wasNight = false;
const dnEl = document.getElementById('daynight');
const dnIc = document.getElementById('dnIc');
const SKY_DAY = new Color(0x9ccfff), SKY_NIGHT = new Color(0x070b1f), SKY_TMP = new Color();
const isNight = () => dayT >= DAY_LEN;
// brillo del mundo: 1 de día, ~0.3 de noche, con transición suave de 12 s
function daylight() {
  const T = 12;
  if (dayT < DAY_LEN - T) return dayT < T ? 0.3 + 0.7 * (dayT / T) : 1;
  if (dayT < DAY_LEN) return 1 - 0.7 * ((dayT - (DAY_LEN - T)) / T);
  return 0.3;
}
function updateDay(dt) {
  dayT = (dayT + dt) % CYCLE;
  const night = isNight();
  if (night !== wasNight) {
    wasNight = night;
    if (night) flash('🌙 Llegó la noche… cuidado con los zombis');
    else {
      flash('☀️ Amanece: los zombis se prenden fuego');
      if (MP.role !== 'guest') for (const m of monsters) if (!m.burn) m.burn = 0.5 + Math.random() * 5;
    }
  }
  const k = daylight();
  SKY_TMP.copy(SKY_NIGHT).lerp(SKY_DAY, (k - 0.3) / 0.7);
  scene.background.copy(SKY_TMP); scene.fog.color.copy(SKY_TMP);
  const sh = 0.35 + 0.65 * k;
  mat.color.setRGB(0.55 + 0.45 * k, 0.6 + 0.4 * k, 0.8 + 0.2 * k).multiplyScalar(sh / (0.35 + 0.65));
  // tarjeta: el sector pintado se va despintando como la aguja de un reloj
  const len = night ? NIGHT_LEN : DAY_LEN, t = night ? dayT - DAY_LEN : dayT;
  const left = Math.max(0, 1 - t / len) * 100;
  const col = night ? '#8fb4ff' : '#ffd23f';
  dnEl.style.background = 'conic-gradient(' + col + ' 0 ' + left + '%, rgba(0,0,0,.45) ' + left + '% 100%)';
  const ic = night ? '🌙' : '☀️';
  if (dnIc.textContent !== ic) dnIc.textContent = ic;
}

/* ---------- Vida del jugador ---------- */
const MAX_HP = 10;
let hp = MAX_HP, regenT = 0, hurtT = 0, invuln = 0, deadT = 0;
const heartsEl = document.getElementById('hearts');
const hurtEl = document.getElementById('hurt');
const deadEl = document.getElementById('dead');
const heartSpans = [];
for (let i = 0; i < MAX_HP; i++) { const sp = document.createElement('span'); sp.textContent = '\u2665'; heartsEl.appendChild(sp); heartSpans.push(sp); }
function updateHearts() { heartSpans.forEach((sp, i) => sp.classList.toggle('e', i >= hp)); }
function damagePlayer(n) {
  if (invuln > 0 || deadT > 0 || shieldT > 0 || driving) return;
  hp = Math.max(0, hp - n); regenT = 0; hurtT = 0.5;
  updateHearts();
  if (hp <= 0) { deadT = 2.2; deadEl.style.display = 'flex'; mining = false; }
}
/* ---------- Hambre ---------- */
const MAX_FOOD = 10;
let food = MAX_FOOD, starveT = 0, eatCd = 0, foodWarn = 0, foodShown = -1;
const hungerEl = document.getElementById('hunger');
const foodSpans = [];
for (let i = 0; i < MAX_FOOD; i++) { const sp = document.createElement('span'); sp.textContent = '\uD83C\uDF57'; hungerEl.appendChild(sp); foodSpans.push(sp); }
function renderFood() {
  const n = Math.ceil(food - 0.001);
  if (n === foodShown) return;
  foodShown = n;
  foodSpans.forEach((sp, i) => sp.classList.toggle('e', i >= n));
}
const MEAT = {
  vaca: { n: 'Carne de vaca', i: '🥩', r: 1, c: 7 }, cerdo: { n: 'Carne de cerdo', i: '🥓', r: 1, c: 6 },
  oveja: { n: 'Cordero', i: '🍖', r: 1, c: 6 }, gallina: { n: 'Pollo', i: '🍗', r: 1, c: 4 },
  conejo: { n: 'Conejo', i: '🍖', r: 1, c: 4 }, ciervo: { n: 'Venado', i: '🥩', r: 1, c: 7 },
  zorro: { n: 'Carne de zorro', i: '🍖', r: 1, c: 4 }, lobo: { n: 'Carne de lobo', i: '🥩', r: 1, c: 5 },
  oso: { n: 'Carne de oso', i: '🥩', r: 2, c: 8 }, pez: { n: 'Pescado', i: '🐟', r: 1, c: 4 },
  ave: { n: 'Carne de ave', i: '🍗', r: 1, c: 3 }, carne: { n: 'Carne', i: '🥩', r: 1, c: 5 },
};
const sumObj = (o) => { let n = 0; for (const k in o) n += o[k] || 0; return n; };
function eatItem(kind, type) {
  if (deadT > 0 || !active() || eatCd > 0) return false;
  if (food >= MAX_FOOD - 0.4) { flash('Ya estás lleno'); return false; }
  let v, n;
  if (kind === 'cooked' && items.cooked[type] > 0) { items.cooked[type]--; v = MEAT[type].c; n = MEAT[type].n + ' cocida'; }
  else if (kind === 'raw' && items.raw[type] > 0) { items.raw[type]--; v = MEAT[type].r; n = MEAT[type].n + ' cruda'; }
  else if (kind === 'fruit' && items[type] > 0) { items[type]--; v = type === 'manzana' ? 3 : 2; n = type === 'manzana' ? 'una manzana' : 'bayas'; }
  else return false;
  food = Math.min(MAX_FOOD, food + v); eatCd = 0.4;
  flash('Comiste ' + n + ' (+' + v + ')'); updateItems(); renderFood();
  return true;
}
function eat() {
  if (deadT > 0 || !active() || eatCd > 0) return;
  if (food >= MAX_FOOD - 0.4) { flash('Ya estás lleno'); return; }
  const best = (o, f) => Object.keys(o).filter((k) => o[k] > 0).sort((x, y) => f(y) - f(x))[0];
  const c = best(items.cooked, (k) => MEAT[k].c);
  if (c) { eatItem('cooked', c); return; }
  if (items.manzana > 0) { eatItem('fruit', 'manzana'); return; }
  if (items.bayas > 0) { eatItem('fruit', 'bayas'); return; }
  const r = best(items.raw, (k) => MEAT[k].r);
  if (r) { eatItem('raw', r); return; }
  flash('No tienes comida: caza animales o junta frutas');
}
function updateHunger(dt, moving) {
  eatCd = Math.max(0, eatCd - dt);
  if (deadT > 0 || !active()) return;
  food = Math.max(0, food - dt * (1 / 70 + (moving ? 1 / 110 : 0)));
  renderFood();
  const lv = food <= 0 ? 2 : food < 3 ? 1 : 0;
  if (lv > foodWarn) flash(lv === 2 ? '\u00A1Mucha hambre! Pierdes vida' : 'Tienes hambre: come algo (G)');
  foodWarn = lv;
  if (food <= 0) {
    starveT += dt;
    if (starveT >= 7) { starveT = 0; if (hp > 1) { hp--; hurtT = 0.4; updateHearts(); } }
  } else starveT = 0;
}
function respawn() {
  if (flying) { flying = false; flyT = 0; removeShip(); }
  endHeroModes(); ham = null; if (driving) exitCar();
  glideT = 0;
  hp = MAX_HP; invuln = 2; deadT = 0; regenT = 0; food = Math.max(food, 8); renderFood();
  deadEl.style.display = 'none';
  placeAtSpawn();
  for (const m of monsters.slice()) if (Math.hypot(m.x - P.x, m.z - P.z) < 14) removeMonster(m);
  updateHearts();
}
function drawHearts(m) {
  const c = m.cv.getContext('2d');
  c.clearRect(0, 0, 128, 32);
  for (let i = 0; i < m.max; i++) {
    const cx = 16 + i * 32, cy = 15, s = 9;
    c.fillStyle = i < m.hp ? '#e0303a' : '#3a2a2a';
    c.strokeStyle = '#000'; c.lineWidth = 2;
    c.beginPath();
    c.moveTo(cx, cy + s);
    c.bezierCurveTo(cx + s * 1.5, cy + s * 0.1, cx + s * 0.9, cy - s * 0.9, cx, cy - s * 0.25);
    c.bezierCurveTo(cx - s * 0.9, cy - s * 0.9, cx - s * 1.5, cy + s * 0.1, cx, cy + s);
    c.fill(); c.stroke();
  }
  m.tex.needsUpdate = true;
}
function removeMonster(m) {
  scene.remove(m.g);
  m.parts.forEach((p) => { p.geometry.dispose(); p.material.dispose(); });
  m.sp.material.dispose(); m.tex.dispose();
  const k = monsters.indexOf(m);
  if (k >= 0) monsters.splice(k, 1);
}

function makeMonster(x, y, z) {
  const g = new Group();
  const parts = [];
  const add = (w, h, d, c, px, py, pz, pivotTop) => {
    const geo = new BoxGeometry(w, h, d);
    if (pivotTop) geo.translate(0, -h / 2, 0);
    const m = new Mesh(geo, new MeshBasicMaterial({ color: c }));
    m.position.set(px, py, pz);
    m.userData.c = c;
    g.add(m); parts.push(m);
    return m;
  };
  add(0.5, 0.7, 0.28, 0x2f6b3a, 0, 0.95, 0);
  add(0.5, 0.5, 0.5, 0x5aa84a, 0, 1.55, 0);
  add(0.1, 0.1, 0.02, 0xff2a2a, -0.12, 1.58, -0.255);
  add(0.1, 0.1, 0.02, 0xff2a2a, 0.12, 1.58, -0.255);
  add(0.2, 0.7, 0.22, 0x5aa84a, -0.36, 1.3, 0, true).rotation.x = 1.4;
  add(0.2, 0.7, 0.22, 0x5aa84a, 0.36, 1.3, 0, true).rotation.x = 1.4;
  const legL = add(0.24, 0.6, 0.26, 0x24324a, -0.13, 0.6, 0, true);
  const legR = add(0.24, 0.6, 0.26, 0x24324a, 0.13, 0.6, 0, true);
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 32;
  const tex = new CanvasTexture(cv);
  const sp = new Sprite(new SpriteMaterial({ map: tex, transparent: true }));
  sp.scale.set(1.2, 0.3, 1); sp.position.set(0, 2.2, 0); sp.visible = false;
  g.add(sp);
  scene.add(g);
  const mon = { g, parts, legL, legR, sp, cv, tex, x, y, z, vy: 0, kx: 0, kz: 0, hp: 4, max: 4, atk: 0.7, flash: 0, t: 0, ground: false };
  drawHearts(mon);
  return mon;
}
function netPlayers() {
  const a = [{ id: 'host', x: P.x, y: P.y, z: P.z, ok: active() && deadT <= 0 }];
  for (const [id, r] of remotes) a.push({ id, x: r.x, y: r.y, z: r.z, ok: !r.dead });
  return a;
}
let monId = 1;
function spawnMonster() {
  const pl = netPlayers(), c = pl[Math.floor(Math.random() * pl.length)];
  for (let i = 0; i < 30; i++) {
    const a = Math.random() * Math.PI * 2, r = 14 + Math.random() * 18;
    const x = Math.floor(c.x + Math.cos(a) * r), z = Math.floor(c.z + Math.sin(a) * r);
    let y = H - 1;
    while (y > 0 && !solid(x, y, z)) y--;
    if (get(x, y + 1, z) === 22) continue;
    const mm = makeMonster(x + 0.5, y + 1.01, z + 0.5); mm.id = monId++;
    monsters.push(mm);
    return;
  }
}
function addKill() {
  kills++; carKills++;
  let said = false;
  if (kills >= KILLS_NEEDED) { kills = 0; if (SKINS[curSkin].hunter) spawnDerpy(); else spawnShip(); said = true; }
  if (carKills >= CAR_KILLS) { carKills = 0; if (!driving) { spawnCar(); said = true; } }
  if (!said) flash('Nave ' + kills + '/' + KILLS_NEEDED + ' \u00b7 Auto ' + carKills + '/' + CAR_KILLS);
}
function freezeMonster(m) {
  if (m.isRemote) return;
  m.flash = 0.15;
  if (m.ghost) { mpSendAll({ t: 'fz', id: m.id }); return; }
  m.frozen = 4;
}
function hitMonster(m, dx, dz, dmg, by) {
  if (dmg === undefined) dmg = (curSkin === 'verde' ? 2 : 1) + (selTool() === 'swordS' ? 2 : selTool() === 'swordW' ? 1 : 0);
  if (m.animal) { hitAnimal(m, dx, dz, dmg); return; }
  if (m.isRemote) { pvpHit(m, dx, dz, dmg); return; }
  if (m.ghost) { m.flash = 0.2; mpSendAll({ t: 'hz', id: m.id, dx, dz, dmg }); return; }
  m.hp = Math.max(0, m.hp - dmg); m.flash = 0.2;
  const l = Math.hypot(dx, dz) || 1;
  const kb = dmg >= 2 ? 9 : 6;
  m.kx = (dx / l) * kb; m.kz = (dz / l) * kb; m.vy = dmg >= 2 ? 6.5 : 5;
  drawHearts(m);
  if (m.hp <= 0) {
    removeMonster(m); spawnT = 6;
    if (by) mpSendTo(by, { t: 'kill' }); else addKill();
  }
}
function updateGhosts(dt) {
  const now = performance.now();
  for (const m of monsters) {
    const k = Math.min(1, dt * 12), ox = m.x, oz = m.z;
    m.x += (m.tx - m.x) * k; m.y += (m.ty - m.y) * k; m.z += (m.tz - m.z) * k;
    let dy = m.tyaw - m.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); m.yaw += dy * k;
    if (Math.hypot(m.x - ox, m.z - oz) > 0.002) m.t += dt * 8;
    const sw = Math.sin(m.t) * 0.7; m.legL.rotation.x = sw; m.legR.rotation.x = -sw;
    m.g.position.set(m.x, m.y, m.z); m.g.rotation.y = m.yaw;
    if (m.flash > 0) m.flash -= dt;
    const on = Math.sin(now / 70) > 0;
    m.parts.forEach((p) => p.material.color.setHex(m.burning ? (on ? 0xff7a1a : 0x2a1a10) : m.flash > 0 ? 0xff4040 : m.frozen ? 0xcfeaff : p.userData.c));
  }
}
function applyZombies(list) {
  const seen = new Set();
  for (const q of list) {
    seen.add(q[0]);
    let m = monsters.find((z) => z.id === q[0]);
    if (!m) { m = makeMonster(q[1], q[2], q[3]); m.id = q[0]; m.ghost = true; m.yaw = q[4]; monsters.push(m); }
    m.tx = q[1]; m.ty = q[2]; m.tz = q[3]; m.tyaw = q[4];
    if (q[5] !== m.hp) { if (q[5] < m.hp) m.flash = 0.2; m.hp = q[5]; drawHearts(m); }
    m.frozen = q[6]; m.burning = q[7];
  }
  for (const m of monsters.slice()) if (m.ghost && !seen.has(m.id)) removeMonster(m);
}
function foes() {
  if (!remotes.size && !animals.length) return monsters;
  const a = monsters.slice();
  for (const r of remotes.values()) if (!r.dead) a.push(r);
  for (const q of animals) a.push(q);
  return a;
}
function updateMonsters(dt) {
  if (MP.role === 'guest') { updateGhosts(dt); return; }
  if (isNight() && !lightNear() && monsters.length < MAX_MONSTERS + 2 * remotes.size) { spawnT -= dt; if (spawnT <= 0) { spawnMonster(); spawnT = 1.5; } }
  for (const m of monsters.slice()) {
    let tg = null, dist = Infinity;
    for (const q of netPlayers()) { const dd = Math.hypot(q.x - m.x, q.z - m.z); if (dd < dist) { dist = dd; tg = q; } }
    const dx = tg.x - m.x, dz = tg.z - m.z;
    if (dist > 60) { removeMonster(m); continue; }
    if (m.burn !== undefined) {
      m.burn -= dt;
      if (m.burn <= 0) { m.burnT = (m.burnT || 0) + dt; }
      if (m.burn <= 0 && m.burnT > 1.4) { removeMonster(m); continue; }
      const on = Math.sin(performance.now() / 70) > 0;
      m.parts.forEach((p) => p.material.color.setHex(m.burn <= 0 ? (on ? 0xff7a1a : 0x2a1a10) : p.userData.c));
    }
    let mx = 0, mz = 0;
    if (dist < 28 && dist > 1.0) { mx = dx / dist; mz = dz / dist; }
    if (m.frozen > 0) { m.frozen -= dt; mx = mz = 0; m.kx = m.kz = 0; }
    const vx = mx * 2.2 + m.kx, vz = mz * 2.2 + m.kz;
    const decay = Math.pow(0.02, dt); m.kx *= decay; m.kz *= decay;
    let blocked = false;
    let nx = m.x + vx * dt;
    if (boxHit(nx, m.y, m.z, MW, MH)) { nx = m.x; blocked = true; }
    m.x = nx;
    let nz = m.z + vz * dt;
    if (boxHit(m.x, m.y, nz, MW, MH)) { nz = m.z; blocked = true; }
    m.z = nz;
    m.vy = Math.max(m.vy - 28 * dt, -30);
    let ny = m.y + m.vy * dt;
    m.ground = false;
    if (boxHit(m.x, ny, m.z, MW, MH)) {
      if (m.vy < 0) { ny = Math.floor(ny) + 1; m.ground = true; } else ny = Math.floor(ny + MH) - MH - 0.001;
      m.vy = 0;
    }
    m.y = ny;
    if (blocked && m.ground && dist > 1.2) m.vy = 8.2;
    if (!(m.frozen > 0) && tg.ok && dist < 1.25 && Math.abs(m.y - tg.y) < 1.6) {
      m.atk -= dt;
      if (m.atk <= 0) { if (tg.id === 'host') damagePlayer(1); else mpSendTo(tg.id, { t: 'dmg', n: 1 }); m.atk = 1.5; }
    } else m.atk = 0.7;
    if (mx || mz) m.t += dt * 8;
    const sw = Math.sin(m.t) * 0.7;
    m.legL.rotation.x = sw; m.legR.rotation.x = -sw;
    m.g.position.set(m.x, m.y, m.z);
    if (dist > 0.01) m.g.rotation.y = Math.atan2(-dx, -dz);
    if (m.flash > 0) m.flash -= dt;
    m.parts.forEach((p) => p.material.color.setHex(m.flash > 0 ? 0xff4040 : m.frozen > 0 ? 0xcfeaff : p.userData.c));
  }
}
/* ---------- Fauna: animales de granja, bosque, peligrosos, peces y aves ---------- */
const animals = [];
const SPECIES = {
  vaca:   { n: 'Vaca', hp: 8, sp: 1.1, meat: 3, kind: 'pasivo', L: 0.55, bw: 0.9, bh: 0.8, bl: 1.3, bc: 0xf4f4f4, hd: [0.5, 0.5, 0.5, 0xf4f4f4], lc: 0xd8d8d8, lw: 0.2, w: 14, ex: [['b', 0.92, 0.4, 0.5, 0x2a2a2a, 0, 0.15, 0.15], ['b', 0.92, 0.3, 0.3, 0x2a2a2a, 0, -0.1, -0.4], ['h', 0.34, 0.2, 0.1, 0xe9b8b0, 0, -0.12, -0.27], ['h', 0.08, 0.14, 0.08, 0xe8e0c8, -0.2, 0.32, 0], ['h', 0.08, 0.14, 0.08, 0xe8e0c8, 0.2, 0.32, 0], ['b', 0.1, 0.5, 0.1, 0x2a2a2a, 0, 0.05, 0.7]] },
  cerdo:  { n: 'Cerdo', hp: 5, sp: 1.2, meat: 2, kind: 'pasivo', L: 0.35, bw: 0.7, bh: 0.55, bl: 0.95, bc: 0xf4a6b5, hd: [0.45, 0.42, 0.42, 0xf4a6b5], lc: 0xe58aa0, lw: 0.16, w: 12, ex: [['h', 0.26, 0.18, 0.1, 0xe58aa0, 0, -0.07, -0.25], ['h', 0.14, 0.14, 0.06, 0xe58aa0, -0.17, 0.25, 0.02], ['h', 0.14, 0.14, 0.06, 0xe58aa0, 0.17, 0.25, 0.02]] },
  oveja:  { n: 'Oveja', hp: 5, sp: 1.1, meat: 2, kind: 'pasivo', L: 0.5, bw: 0.85, bh: 0.75, bl: 1.1, bc: 0xf4f0e8, hd: [0.38, 0.4, 0.4, 0x4a4540], lc: 0x4a4540, lw: 0.14, w: 12, ex: [['h', 0.44, 0.14, 0.44, 0xf4f0e8, 0, 0.24, 0.04]] },
  gallina:{ n: 'Gallina', hp: 2, sp: 1.3, meat: 1, kind: 'pasivo', L: 0.25, bw: 0.4, bh: 0.4, bl: 0.55, bc: 0xffffff, hd: [0.22, 0.26, 0.22, 0xffffff], lc: 0xe5b92e, lw: 0.06, w: 12, ex: [['h', 0.1, 0.06, 0.12, 0xf0a020, 0, -0.02, -0.16], ['h', 0.06, 0.1, 0.12, 0xd02a2a, 0, 0.17, 0], ['b', 0.3, 0.25, 0.1, 0xe8e8e8, 0, 0.15, 0.3]] },
  conejo: { n: 'Conejo', hp: 2, sp: 3.4, meat: 1, kind: 'huye', L: 0.16, bw: 0.32, bh: 0.3, bl: 0.45, bc: 0xb39a7a, hd: [0.22, 0.2, 0.24, 0xb39a7a], lc: 0xa08868, lw: 0.1, w: 11, ex: [['h', 0.06, 0.26, 0.05, 0xb39a7a, -0.06, 0.22, 0.04], ['h', 0.06, 0.26, 0.05, 0xb39a7a, 0.06, 0.22, 0.04], ['b', 0.1, 0.1, 0.1, 0xffffff, 0, 0.05, 0.26]] },
  ciervo: { n: 'Ciervo', hp: 5, sp: 3.8, meat: 3, kind: 'huye', L: 0.75, bw: 0.6, bh: 0.65, bl: 1.1, bc: 0xb8864b, hd: [0.32, 0.36, 0.45, 0xb8864b], lc: 0x8a6535, lw: 0.12, w: 8, ex: [['h', 0.2, 0.18, 0.08, 0x6a4a2a, 0, -0.08, -0.26], ['h', 0.05, 0.4, 0.05, 0x6b4a2b, -0.1, 0.35, 0], ['h', 0.05, 0.4, 0.05, 0x6b4a2b, 0.1, 0.35, 0], ['h', 0.2, 0.05, 0.05, 0x6b4a2b, -0.16, 0.5, 0], ['h', 0.2, 0.05, 0.05, 0x6b4a2b, 0.16, 0.5, 0], ['b', 0.12, 0.14, 0.08, 0xffffff, 0, 0.15, 0.58]] },
  zorro:  { n: 'Zorro', hp: 3, sp: 3.6, meat: 1, kind: 'huye', L: 0.3, bw: 0.4, bh: 0.38, bl: 0.8, bc: 0xe07a2a, hd: [0.3, 0.28, 0.34, 0xe07a2a], lc: 0x3a2a20, lw: 0.09, w: 6, ex: [['h', 0.1, 0.14, 0.06, 0xe07a2a, -0.09, 0.22, 0], ['h', 0.1, 0.14, 0.06, 0xe07a2a, 0.09, 0.22, 0], ['h', 0.14, 0.12, 0.12, 0xfff1dc, 0, -0.06, -0.2], ['b', 0.18, 0.2, 0.55, 0xe07a2a, 0, 0.1, 0.68], ['b', 0.18, 0.2, 0.15, 0xffffff, 0, 0.1, 1.02]] },
  lobo:   { n: 'Lobo', hp: 6, sp: 4.4, meat: 2, kind: 'hostil', dmg: 1, aggro: 14, L: 0.5, bw: 0.5, bh: 0.5, bl: 1.0, bc: 0x8d9096, hd: [0.36, 0.34, 0.4, 0x8d9096], lc: 0x6e7176, lw: 0.12, w: 5, ex: [['h', 0.18, 0.16, 0.2, 0x6e7176, 0, -0.07, -0.28], ['h', 0.1, 0.14, 0.06, 0x6e7176, -0.1, 0.22, 0], ['h', 0.1, 0.14, 0.06, 0x6e7176, 0.1, 0.22, 0], ['b', 0.1, 0.1, 0.5, 0x8d9096, 0, 0.1, 0.7]] },
  oso:    { n: 'Oso', hp: 12, sp: 3.2, meat: 4, kind: 'hostil', dmg: 2, aggro: 10, L: 0.55, bw: 1.0, bh: 0.9, bl: 1.4, bc: 0x5b3a22, hd: [0.6, 0.55, 0.55, 0x5b3a22], lc: 0x4a2f1b, lw: 0.28, w: 2, ex: [['h', 0.28, 0.22, 0.2, 0xc9a47a, 0, -0.1, -0.33], ['h', 0.16, 0.16, 0.08, 0x5b3a22, -0.26, 0.34, 0], ['h', 0.16, 0.16, 0.08, 0x5b3a22, 0.26, 0.34, 0]] },
};
const FISH_COLORS = [0xff8a3d, 0x4aa3df, 0xf2d04a, 0xd9534f];
function animalBox(g, parts, w, h, d, c, x, y, z, pivotTop) {
  const geo = new BoxGeometry(w, h, d); if (pivotTop) geo.translate(0, -h / 2, 0);
  const m = new Mesh(geo, new MeshBasicMaterial({ color: c })); m.position.set(x, y, z); m.userData.c = c;
  g.add(m); parts.push(m); return m;
}
function makeAnimal(type, x, y, z) {
  const g = new Group(), parts = [];
  const a = { animal: true, type, g, parts, legs: [], x, y, z, vy: 0, kx: 0, kz: 0, dir: Math.random() * 6.28, yaw: 0, wT: Math.random() * 2, walk: false, fleeT: 0, atk: 1, flash: 0, anim: 0, hp: 1, max: 1, hw: 0.4, hh: 1, ground: false, kind: 'pasivo', speed: 0 };
  if (type === 'pez') {
    const c = FISH_COLORS[Math.floor(Math.random() * FISH_COLORS.length)];
    animalBox(g, parts, 0.3, 0.22, 0.55, c, 0, 0, 0);
    a.tail = animalBox(g, parts, 0.06, 0.24, 0.2, c, 0, 0, 0.36);
    animalBox(g, parts, 0.04, 0.12, 0.2, c, 0, 0.14, 0);
    animalBox(g, parts, 0.05, 0.05, 0.02, 0x111111, -0.16, 0.04, -0.2); animalBox(g, parts, 0.05, 0.05, 0.02, 0x111111, 0.16, 0.04, -0.2);
    Object.assign(a, { n: 'Pez', hp: 1, max: 1, sp: 1.6, meat: 1, kind: 'pez', hw: 0.3, hh: 0.3, swim: true });
  } else if (type === 'ave') {
    const c = [0x4aa3df, 0xd9534f, 0xf2d04a, 0x8bc34a][Math.floor(Math.random() * 4)];
    animalBox(g, parts, 0.26, 0.2, 0.42, c, 0, 0, 0);
    animalBox(g, parts, 0.17, 0.17, 0.17, c, 0, 0.14, -0.25);
    animalBox(g, parts, 0.07, 0.05, 0.1, 0xf0a020, 0, 0.12, -0.37);
    animalBox(g, parts, 0.12, 0.05, 0.22, 0x555555, 0, 0, 0.3);
    a.wingL = animalBox(g, parts, 0.5, 0.04, 0.26, c, -0.13, 0.08, 0, false); a.wingR = animalBox(g, parts, 0.5, 0.04, 0.26, c, 0.13, 0.08, 0, false);
    a.wingL.geometry.translate(-0.25, 0, 0); a.wingR.geometry.translate(0.25, 0, 0);
    Object.assign(a, { n: 'Pájaro', hp: 1, max: 1, sp: 3, meat: 1, kind: 'ave', hw: 0.35, hh: 0.3, fly: true });
  } else {
    const S = SPECIES[type], L = S.L, by = L + S.bh / 2;
    animalBox(g, parts, S.bw, S.bh, S.bl, S.bc, 0, by, 0);
    const hy = L + S.bh * 0.8, hz = -(S.bl / 2 + S.hd[2] / 2 - 0.08);
    animalBox(g, parts, S.hd[0], S.hd[1], S.hd[2], S.hd[3], 0, hy, hz);
    animalBox(g, parts, 0.06, 0.06, 0.02, 0x111111, -S.hd[0] * 0.28, hy + 0.05, hz - S.hd[2] / 2 - 0.005);
    animalBox(g, parts, 0.06, 0.06, 0.02, 0x111111, S.hd[0] * 0.28, hy + 0.05, hz - S.hd[2] / 2 - 0.005);
    for (const e of S.ex) { const [r, w, h, d, c, ex, ey, ez] = e; animalBox(g, parts, w, h, d, c, ex, (r === 'b' ? by : hy) + ey, (r === 'b' ? 0 : hz) + ez); }
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
      const pv = animalBox(g, parts, S.lw, L, S.lw, S.lc, sx * (S.bw / 2 - S.lw / 2 - 0.02), L, sz * (S.bl / 2 - S.lw / 2 - 0.06), true);
      a.legs.push(pv);
    });
    Object.assign(a, S, { max: S.hp, hw: Math.max(S.bw, S.bl * 0.6) / 2 + 0.1, hh: L + S.bh + 0.35 });
  }
  scene.add(g);
  return a;
}
function removeAnimal(a) {
  scene.remove(a.g); a.parts.forEach((p) => { p.geometry.dispose(); p.material.dispose(); });
  const k = animals.indexOf(a); if (k >= 0) animals.splice(k, 1);
}
function hitAnimal(a, dx, dz, dmg) {
  a.hp -= dmg; a.flash = 0.2;
  const l = Math.hypot(dx, dz) || 1, kb = dmg >= 2 ? 6 : 4;
  a.kx = dx / l * kb; a.kz = dz / l * kb; a.vy = Math.max(a.vy, 4);
  if (a.kind !== 'hostil') a.fleeT = 4;
  if (a.hp <= 0) {
    dropMeat(a);
    removeAnimal(a);
  }
}
/* ---------- Objetos en el suelo (carne que sueltan los animales) ---------- */
const pickups = [];
function dropMeat(a) {
  const info = MEAT[a.type] || MEAT.carne;
  const g = new Group();
  const mk = (w, h, d, c, x, y, z) => { const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: c })); m.position.set(x, y, z); g.add(m); return m; };
  mk(0.34, 0.24, 0.26, 0xd9505a, 0, 0.12, 0); mk(0.16, 0.1, 0.1, 0xf4efe0, 0.22, 0.12, 0); mk(0.36, 0.06, 0.28, 0xff9aa5, 0, 0.27, 0);
  const glow = new Mesh(new BoxGeometry(0.1, 1.6, 0.1), new MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.45, depthWrite: false })); glow.position.y = 1; g.add(glow);
  g.position.set(a.x, a.y + 0.3, a.z); scene.add(g);
  pickups.push({ g, x: a.x, y: a.y + 0.3, z: a.z, vy: 3, type: MEAT[a.type] ? a.type : 'carne', n: a.meat, t: 90 });
}
function updatePickups(dt) {
  const now = performance.now();
  for (let i = pickups.length - 1; i >= 0; i--) {
    const k = pickups[i];
    k.t -= dt;
    k.vy = Math.max(k.vy - 24 * dt, -20); let ny = k.y + k.vy * dt;
    if (boxHit(k.x, ny, k.z, 0.15, 0.3)) { ny = Math.floor(ny) + 1; k.vy = 0; }
    k.y = ny;
    k.g.position.set(k.x, k.y + Math.sin(now / 300 + i) * 0.04 + 0.1, k.z); k.g.rotation.y += dt * 2;
    k.g.visible = k.t > 8 || Math.floor(now / 200) % 2 === 0;
    let take = false;
    if (active() && deadT <= 0 && Math.hypot(P.x - k.x, P.z - k.z) < 1.8 && Math.abs(P.y + 0.8 - k.y) < 2.5) take = true;
    if (take) {
      items.raw[k.type] = (items.raw[k.type] || 0) + k.n; updateItems();
      flash('+' + k.n + ' ' + MEAT[k.type].n + ' cruda → Mochila');
    }
    if (take || k.t <= 0) { scene.remove(k.g); k.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); pickups.splice(i, 1); }
  }
}
function countKind(t) { let n = 0; for (const a of animals) if (a.type === t) n++; return n; }
let animT = 0;
function spawnAnimal() {
  let r = Math.random() * 119, type = 'vaca';
  for (const k in SPECIES) { r -= SPECIES[k].w; if (r <= 0) { type = k; break; } }
  if (r > 0) type = Math.random() < 0.5 ? 'pez' : 'ave';
  if (type === 'pez' && countKind('pez') >= 6) return;
  if (type === 'ave' && countKind('ave') >= 4) return;
  if (SPECIES[type] && SPECIES[type].kind === 'hostil' && countKind(type) >= (type === 'oso' ? 1 : 2)) return;
  for (let i = 0; i < 14; i++) {
    const ang = Math.random() * 6.28, rad = 12 + Math.random() * 26;
    const x = Math.floor(P.x + Math.cos(ang) * rad), z = Math.floor(P.z + Math.sin(ang) * rad);
    if (type === 'pez') {
      if (get(x, WATER_Y, z) === 22 && get(x, WATER_Y - 2, z) === 22) { animals.push(makeAnimal('pez', x + 0.5, WATER_Y - 1 - Math.random() * 1.2, z + 0.5)); return; }
      continue;
    }
    const h = heightAt(x, z);
    if (type === 'ave') { animals.push(makeAnimal('ave', x + 0.5, Math.max(h, WATER_Y) + 4 + Math.random() * 3, z + 0.5)); return; }
    let y = H - 1; while (y > 0 && !solid(x, y, z)) y--;
    if (get(x, y, z) !== 1 || get(x, y + 1, z) === 22) continue;
    animals.push(makeAnimal(type, x + 0.5, y + 1.01, z + 0.5)); return;
  }
}
function updateAnimals(dt) {
  updatePickups(dt);
  updateCook(dt);
  const cap = touchMode ? 11 : 15;
  if (animals.length < cap) { animT -= dt; if (animT <= 0) { spawnAnimal(); animT = animals.length < 5 ? 0.3 : 1.5; } }
  const now = performance.now();
  for (const a of animals.slice()) {
    const dx = P.x - a.x, dz = P.z - a.z, dist = Math.hypot(dx, dz);
    if (dist > 75) { removeAnimal(a); continue; }
    let spd = 0, hx = 0, hz = 0;
    a.fleeT = Math.max(0, a.fleeT - dt);
    if (a.kind === 'ave') {
      a.wT -= dt; if (a.wT <= 0) { a.wT = 2 + Math.random() * 4; a.dir += (Math.random() - 0.5) * 2.5; }
      spd = a.sp; hx = -Math.sin(a.dir); hz = -Math.cos(a.dir);
      const want = Math.max(heightAt(Math.floor(a.x), Math.floor(a.z)), WATER_Y) + 5 + Math.sin(now / 1400 + a.dir) * 1.5;
      a.y += (want - a.y) * Math.min(1, dt * 1.2);
      a.x += hx * spd * dt; a.z += hz * spd * dt;
      a.anim += dt * 16;
      const f = Math.sin(a.anim) * 0.7; a.wingL.rotation.z = f; a.wingR.rotation.z = -f;
    } else if (a.kind === 'pez') {
      a.wT -= dt; if (a.wT <= 0) { a.wT = 1.5 + Math.random() * 3; a.dir += (Math.random() - 0.5) * 3; a.vy = (Math.random() - 0.5) * 0.8; }
      const nx = a.x - Math.sin(a.dir) * a.sp * dt, nz = a.z - Math.cos(a.dir) * a.sp * dt, ny = a.y + a.vy * dt;
      if (get(Math.floor(nx), Math.floor(ny), Math.floor(nz)) === 22 && get(Math.floor(nx), Math.floor(ny + 0.3), Math.floor(nz)) === 22) { a.x = nx; a.z = nz; a.y = ny; }
      else { a.dir += 2 + Math.random(); a.vy = 0; }
      a.anim += dt * 10; a.tail.rotation.y = Math.sin(a.anim) * 0.6;
    } else {
      a.wT -= dt;
      if (a.wT <= 0) { a.wT = 1.5 + Math.random() * 3; a.walk = Math.random() < 0.55; a.dir = Math.random() * 6.28; }
      spd = a.walk ? a.sp * 0.45 : 0;
      if (a.kind === 'hostil' && active() && deadT <= 0 && dist < a.aggro && Math.abs(P.y - a.y) < 6 && !driving) {
        a.dir = Math.atan2(-dx, -dz); spd = dist > 1.3 ? a.sp : 0;
        if (dist < 1.5 && Math.abs(P.y - a.y) < 1.6) { a.atk -= dt; if (a.atk <= 0) { damagePlayer(a.dmg); a.atk = 1.4; } } else a.atk = 0.6;
      } else if (a.kind === 'huye' && dist < 8 && active()) { a.dir = Math.atan2(dx, dz); spd = a.sp; }
      else if (a.fleeT > 0) { a.dir = Math.atan2(dx, dz); spd = a.sp * 1.5; }
      hx = -Math.sin(a.dir); hz = -Math.cos(a.dir);
      const vx = hx * spd + a.kx, vz = hz * spd + a.kz;
      const dec = Math.pow(0.02, dt); a.kx *= dec; a.kz *= dec;
      const hw = Math.min(a.hw, 0.45), hh = Math.min(a.hh, 1.3);
      let blocked = false;
      const nx = a.x + vx * dt; if (boxHit(nx, a.y, a.z, hw, hh)) blocked = true; else a.x = nx;
      const nz = a.z + vz * dt; if (boxHit(a.x, a.y, nz, hw, hh)) blocked = true; else a.z = nz;
      const inW = get(Math.floor(a.x), Math.floor(a.y + 0.2), Math.floor(a.z)) === 22;
      a.vy = inW ? Math.max(a.vy, 0) + 6 * dt : Math.max(a.vy - 28 * dt, -30);
      if (inW) a.vy = Math.min(a.vy, 2.2);
      let ny = a.y + a.vy * dt; a.ground = false;
      if (boxHit(a.x, ny, a.z, hw, hh)) { if (a.vy < 0) { ny = Math.floor(ny) + 1; a.ground = true; } else ny = Math.floor(ny + hh) - hh - 0.001; a.vy = 0; }
      a.y = ny;
      if (blocked && a.ground && spd > 0) a.vy = 8;
      if (a.type === 'gallina' && a.ground && spd > 0 && Math.random() < dt * 0.8) a.vy = 4;
      if (spd > 0) a.anim += dt * (4 + spd * 2);
      const sw = spd > 0 ? Math.sin(a.anim) * 0.7 : 0;
      if (a.legs.length === 4) { a.legs[0].rotation.x = sw; a.legs[3].rotation.x = sw; a.legs[1].rotation.x = -sw; a.legs[2].rotation.x = -sw; }
    }
    // giro suave hacia donde mira
    let dy = a.dir - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); a.yaw += dy * Math.min(1, dt * 8);
    a.g.position.set(a.x, a.y, a.z); a.g.rotation.y = a.yaw;
    if (a.flash > 0) { a.flash -= dt; a.parts.forEach((p) => p.material.color.setHex(a.flash > 0 ? 0xff4040 : p.userData.c)); }
  }
}
function rayBox(o, d, mn, mx) {
  let t0 = 0, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < mn[i] || o[i] > mx[i]) return null; continue; }
    let a = (mn[i] - o[i]) / d[i], b = (mx[i] - o[i]) / d[i];
    if (a > b) { const t = a; a = b; b = t; }
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return t0;
}

/* ---------- Usar el poder ---------- */
const beamM = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0x7fe9ff, transparent: true, opacity: 0.9, depthWrite: false }));
beamM.visible = false; scene.add(beamM);
const beam2M = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.9, depthWrite: false }));
beam2M.visible = false; scene.add(beam2M);
function placeBeam(m, from, to, w) {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) || 0.01;
  m.position.set((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2);
  m.scale.set(w, w, len); m.lookAt(to[0], to[1], to[2]); m.visible = true;
}
// Rayo de C\u00EDclope: sale de los ojos, rebota una vez en un bloque y da\u00F1a a zombis y jugadores
function opticBlast(eye, d, dmg = 3) {
  let o = [eye[0] + d[0] * 0.5, eye[1] - 0.05 + d[1] * 0.5, eye[2] + d[2] * 0.5], dir = d.slice(), left = 24;
  beamM.material.color.setHex(0xff2a2a);
  for (let seg = 0; seg < 2; seg++) {
    const tb = raycast(o, dir, left), limit = tb ? tb.dist : left;
    const hits = [];
    for (const m of foes()) {
      const t = rayBox(o, dir, [m.x - 0.55, m.y - 0.1, m.z - 0.55], [m.x + 0.55, m.y + MH + 0.1, m.z + 0.55]);
      if (t !== null && t < limit) hits.push(m);
    }
    if (dmg > 0) for (const m of hits) hitMonster(m, dir[0] * 1, dir[2] * 1, dmg);
    const end = [o[0] + dir[0] * limit, o[1] + dir[1] * limit, o[2] + dir[2] * limit];
    placeBeam(seg ? beam2M : beamM, o, end, 0.2);
    if (!tb || seg) break;
    const n = [tb.prev[0] - tb.pos[0], tb.prev[1] - tb.pos[1], tb.prev[2] - tb.pos[2]];
    const dn = dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2];
    dir = [dir[0] - 2 * dn * n[0], dir[1] - 2 * dn * n[1], dir[2] - 2 * dn * n[2]];
    o = [end[0] + n[0] * 0.05, end[1] + n[1] * 0.05, end[2] + n[2] * 0.05];
    left = Math.max(2, left - limit);
  }
  beamT = 0.35;
}
const shieldM = new Mesh(new SphereGeometry(1, 16, 12), new MeshBasicMaterial({ color: 0x5aa0ff, transparent: true, opacity: 0.28, depthWrite: false }));
shieldM.visible = false; scene.add(shieldM);
function shootBeam(from, to, color, w) {
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
  const len = Math.hypot(dx, dy, dz) || 0.01;
  beamM.material.color.setHex(color);
  beamM.position.set((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2);
  beamM.scale.set(w, w, len);
  beamM.lookAt(to[0], to[1], to[2]);
  beamM.visible = true; beamT = 0.3;
}
function usePower() {
  const pw = POWERS[curSkin];
  if (!pw || pw.passive || !active() || deadT > 0 || powerCd > 0 || flying || driving) return;
  if (curSkin === 'thor' && ham) return;
  const eye = [P.x, P.y + EYE, P.z], d = lookDir();
  if (curSkin === 'rojo') {   // rayo sostenido: dura 10 s o hasta que vuelvas a tocar
    if (rayT > 0) { rayT = 0; powerCd = powerMax = pw.cd; } else { rayT = RAY_TIME; rayAcc = 0; }
    return;
  }
  if (curSkin === 'ciclope') {
    if (opticT > 0) return;
    opticBlast(eye, d);
    opticT = OPTIC_TIME; opticAcc = 0; startSwing();
    return;
  }
  if (curSkin === 'spider') {
    const range = 18;
    const tb = raycast(eye, d, range);
    const limit = tb ? tb.dist : range;
    let hit = null, hd = Infinity;
    for (const m of foes()) {
      const t = rayBox(eye, d, [m.x - 0.55, m.y - 0.1, m.z - 0.55], [m.x + 0.55, m.y + MH + 0.1, m.z + 0.55]);
      if (t !== null && t < limit && t < hd) { hd = t; hit = m; }
    }
    const len = hit ? hd : limit;
    const from = third ? [P.x + d[0] * 0.5, P.y + 1.25, P.z + d[2] * 0.5] : [eye[0] + d[0] * 0.6, eye[1] - 0.3 + d[1] * 0.6, eye[2] + d[2] * 0.6];
    shootBeam(from, [eye[0] + d[0] * len, eye[1] + d[1] * len, eye[2] + d[2] * len], curSkin === 'rojo' ? 0x7fe9ff : 0xf4f4f4, curSkin === 'rojo' ? 0.16 : 0.06);
    if (hit) {
      if (curSkin === 'rojo') hitMonster(hit, hit.x - P.x, hit.z - P.z, 2);
      else { freezeMonster(hit); hitMonster(hit, hit.x - P.x, hit.z - P.z, 1); }
    }
  } else if (curSkin === 'capitan') {
    shieldT = 4;
  } else if (curSkin === 'thor') {
    if (!throwHammer(d)) return;
  } else if (curSkin === 'zoey') {
    hunterPower(d);
    zoeyShots--;
    if (zoeyShots > 0) { powerCd = powerMax = 0.35; zoeyRecharge = 3.5; startSwing(); return; }
    zoeyShots = 2;
  } else if (curSkin === 'rumi' || curSkin === 'mira') {
    hunterPower(d);
  }
  powerCd = powerMax = pw.cd;
  startSwing();
}
powerEl.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); usePower(); });

/* ---------- Cazadoras: espada, giro, cuchillos y Derpy ---------- */
const slashM = new Mesh(new BoxGeometry(3.4, 0.1, 0.5), new MeshBasicMaterial({ color: 0xc9a6ff, transparent: true, opacity: 0.85, depthWrite: false }));
slashM.visible = false; slashM.rotation.order = 'YXZ'; scene.add(slashM);
const spinM = new Group();
{
  [0, 1].forEach((i) => { const m = new Mesh(new BoxGeometry(6.6, 0.08, 0.3), new MeshBasicMaterial({ color: 0xff4d5a, transparent: true, opacity: 0.8, depthWrite: false })); m.rotation.y = i * Math.PI / 2; spinM.add(m); });
}
spinM.visible = false; scene.add(spinM);
let slashT = 0, spinT = 0;
const knives = [];
function hunterPower(d) {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  if (curSkin === 'rumi') {
    slashT = 0.25;
    for (const m of foes()) {
      const dx = m.x - P.x, dz = m.z - P.z, dist = Math.hypot(dx, dz);
      if (dist < 4 && Math.abs(m.y - P.y) < 2.5 && (dx * fx + dz * fz) / (dist || 1) > 0.25) hitMonster(m, dx, dz, 2);
    }
  } else if (curSkin === 'mira') {
    spinT = 0.45;
    for (const m of foes()) {
      const dx = m.x - P.x, dz = m.z - P.z;
      if (Math.hypot(dx, dz) < 3.6 && Math.abs(m.y - P.y) < 2.5) hitMonster(m, dx, dz, 2);
    }
  } else {
    for (const off of [-0.2, 0, 0.2]) {
      const a = yaw + off, cp = Math.cos(pitch);
      const dir = [-Math.sin(a) * cp, Math.sin(pitch), -Math.cos(a) * cp];
      const mesh = new Mesh(new BoxGeometry(0.07, 0.07, 0.55), new MeshBasicMaterial({ color: 0xeaf2f8 }));
      scene.add(mesh);
      knives.push({ x: P.x + dir[0] * 0.6, y: P.y + 1.3, z: P.z + dir[2] * 0.6, dx: dir[0], dy: dir[1], dz: dir[2], life: 0.6, mesh });
    }
  }
}
function removeKnife(i) { const k = knives[i]; scene.remove(k.mesh); disposeObj(k.mesh); knives.splice(i, 1); }

/* Derpy, el tigre compañero */
const DERPY_TIME = 60;
let derpy = null;
function makeDerpy() {
  const g = new Group();
  const add = (w, h, d, c, x, y, z, par) => { const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: c })); m.position.set(x, y, z); (par || g).add(m); return m; };
  add(0.95, 0.8, 1.5, 0x2f6fd6, 0, 0.9, 0.1);                 // cuerpo
  [-0.4, -0.05, 0.3, 0.65].forEach((z) => add(0.99, 0.82, 0.1, 0x8fe3ff, 0, 0.9, z)); // rayas
  add(0.8, 0.75, 0.7, 0x2f6fd6, 0, 1.2, -0.95);               // cabeza
  add(0.5, 0.28, 0.12, 0xfff1dc, 0, 1.02, -1.33);             // hocico
  add(0.14, 0.1, 0.06, 0xff6f91, 0, 1.12, -1.4);              // nariz
  add(0.26, 0.26, 0.04, 0xffffff, -0.2, 1.35, -1.31);         // ojos: uno grande y otro chico (bizco)
  add(0.1, 0.1, 0.05, 0x111111, -0.14, 1.32, -1.34);
  add(0.18, 0.18, 0.04, 0xffffff, 0.2, 1.33, -1.31);
  add(0.08, 0.08, 0.05, 0x111111, 0.24, 1.36, -1.34);
  add(0.22, 0.22, 0.12, 0x2f6fd6, -0.3, 1.66, -0.9);          // orejas
  add(0.22, 0.22, 0.12, 0x2f6fd6, 0.3, 1.66, -0.9);
  add(0.12, 0.12, 0.7, 0x2f6fd6, 0, 1.1, 1.05);                // cola
  const legs = [];
  [[-0.3, -0.45], [0.3, -0.45], [-0.3, 0.65], [0.3, 0.65]].forEach(([x, z]) => {
    const pv = new Group(); pv.position.set(x, 0.55, z); g.add(pv);
    add(0.26, 0.55, 0.28, 0x2f6fd6, 0, -0.27, 0, pv);
    legs.push(pv);
  });
  return { g, legs };
}
function removeDerpy() { if (!derpy) return; scene.remove(derpy.g); disposeObj(derpy.g); derpy = null; }
function spawnDerpy() {
  if (derpy) { derpy.t = DERPY_TIME; flash('¡Derpy sigue contigo!'); return; }
  const x = Math.floor(P.x + Math.sin(yaw) * 3), z = Math.floor(P.z + Math.cos(yaw) * 3);
  let y = H - 1;
  while (y > 0 && !solid(x, y, z)) y--;
  const m = makeDerpy();
  scene.add(m.g);
  derpy = Object.assign(m, { x: x + 0.5, y: y + 1, z: z + 0.5, vy: 0, ground: false, t: DERPY_TIME, atk: 0, anim: 0, yaw: yaw });
  flash('¡Llegó Derpy, el tigre! Te ayuda a pelear');
}
function updateHunter(dt, now) {
  // tajo de Rumi
  if (slashT > 0) {
    slashT -= dt;
    const k = 1 - slashT / 0.25;
    slashM.visible = slashT > 0;
    slashM.position.set(P.x - Math.sin(yaw) * 1.7, P.y + 1.2, P.z - Math.cos(yaw) * 1.7);
    slashM.rotation.set(0, yaw, (k - 0.5) * 1.8);
  } else slashM.visible = false;
  // giro de Mira
  if (spinT > 0) { spinT -= dt; spinM.visible = spinT > 0; spinM.position.set(P.x, P.y + 1, P.z); spinM.rotation.y += dt * 24; } else spinM.visible = false;
  // cuchillos de Zoey
  for (let i = knives.length - 1; i >= 0; i--) {
    const k = knives[i];
    const total = 30 * dt, n = Math.max(1, Math.ceil(total / 0.4));
    let dead = false;
    for (let j = 0; j < n && !dead; j++) {
      const st = total / n;
      k.x += k.dx * st; k.y += k.dy * st; k.z += k.dz * st;
      if (get(Math.floor(k.x), Math.floor(k.y), Math.floor(k.z))) { dead = true; break; }
      for (const m of foes()) {
        if (Math.hypot(m.x - k.x, m.z - k.z) < 0.9 && k.y > m.y - 0.5 && k.y < m.y + MH + 0.5) { hitMonster(m, m.x - P.x, m.z - P.z, 1); dead = true; break; }
      }
    }
    k.life -= dt;
    if (dead || k.life <= 0) { removeKnife(i); continue; }
    k.mesh.position.set(k.x, k.y, k.z);
    k.mesh.lookAt(k.x + k.dx, k.y + k.dy, k.z + k.dz);
  }
  // Derpy
  if (!derpy) return;
  const d = derpy;
  d.t -= dt;
  if (d.t <= 0) { removeDerpy(); flash('Derpy se fue a descansar'); return; }
  d.g.visible = d.t > 8 || Math.floor(now / 250) % 2 === 0;
  let tx = P.x, tz = P.z, chase = null, best = 11;
  for (const m of monsters) { const dm = Math.hypot(m.x - d.x, m.z - d.z); if (dm < best) { best = dm; chase = m; } }
  const toP = Math.hypot(P.x - d.x, P.z - d.z);
  if (toP > 28) { d.x = P.x + Math.sin(yaw) * 3; d.z = P.z + Math.cos(yaw) * 3; d.y = P.y + 1; d.vy = 0; }
  let want = 0;
  if (chase && toP < 20) { tx = chase.x; tz = chase.z; want = best > 1.7 ? 6.5 : 0; }
  else if (toP > 3.5) want = toP > 10 ? 8 : 5;
  const ddx = tx - d.x, ddz = tz - d.z, dd = Math.hypot(ddx, ddz) || 1;
  const vx = ddx / dd * want, vz = ddz / dd * want;
  let blocked = false;
  const nx = d.x + vx * dt; if (boxHit(nx, d.y, d.z, 0.5, 1.2)) blocked = true; else d.x = nx;
  const nz = d.z + vz * dt; if (boxHit(d.x, d.y, nz, 0.5, 1.2)) blocked = true; else d.z = nz;
  d.vy = Math.max(d.vy - 28 * dt, -30);
  let ny = d.y + d.vy * dt;
  d.ground = false;
  if (boxHit(d.x, ny, d.z, 0.5, 1.2)) { if (d.vy < 0) { ny = Math.floor(ny) + 1; d.ground = true; } else ny = Math.floor(ny + 1.2) - 1.2 - 0.001; d.vy = 0; }
  d.y = ny;
  if (blocked && d.ground && want > 0) d.vy = 8.6;
  if (want > 0) d.yaw = Math.atan2(-ddx, -ddz);
  else if (chase) d.yaw = Math.atan2(-(chase.x - d.x), -(chase.z - d.z));
  // mordida
  d.atk -= dt;
  if (chase && best < 1.9 && d.atk <= 0) { d.atk = 0.8; hitMonster(chase, chase.x - d.x, chase.z - d.z, 1); }
  d.anim += dt * (want > 0 ? 9 : 0);
  const sw = Math.sin(d.anim) * 0.7;
  d.legs[0].rotation.x = sw; d.legs[3].rotation.x = sw; d.legs[1].rotation.x = -sw; d.legs[2].rotation.x = -sw;
  d.g.position.set(d.x, d.y, d.z);
  d.g.rotation.y = d.yaw;
}

/* ---------- Vuelo de héroes, columpio y martillo ---------- */
function makeHammer() {
  const g = new Group();
  const add = (w, h, d, c, y) => { const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: c })); m.position.y = y; g.add(m); };
  add(0.62, 0.34, 0.36, 0x8a95a3, 0.3);
  add(0.66, 0.06, 0.4, 0x5d6672, 0.3);
  add(0.09, 0.7, 0.09, 0x5b3a1e, -0.2);
  add(0.14, 0.1, 0.14, 0xc4282d, -0.55);
  return g;
}
const hamM = makeHammer(); hamM.visible = false; scene.add(hamM);
const pullM = makeHammer(); pullM.visible = false; scene.add(pullM);
hamM.rotation.order = pullM.rotation.order = 'YXZ';
const ropeM = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0xf4f4f4 }));
ropeM.visible = false; scene.add(ropeM);
function stretch(mesh, from, to, w) {
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
  mesh.position.set((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2);
  mesh.scale.set(w, w, Math.hypot(dx, dy, dz) || 0.01);
  mesh.lookAt(to[0], to[1], to[2]);
}
function endHeroModes() { ifly = false; thorFlyT = 0; rope = null; }
function throwHammer(d) {
  if (ham) return false;
  const eye = [P.x, P.y + EYE, P.z];
  const lim = raycast(eye, d, 22);
  const range = lim ? Math.max(2, lim.dist - 0.5) : 22;
  ham = { x: P.x, y: P.y + 1.3, z: P.z, dx: d[0], dy: d[1], dz: d[2], trav: 0, range, phase: 0, life: 0, hit: new Set(), spin: 0 };
  hamM.visible = true;
  return true;
}
function updateHammer(dt) {
  if (!ham) { hamM.visible = false; return; }
  ham.life += dt;
  const total = (ham.phase === 0 ? 32 : 38) * dt;
  const n = Math.max(1, Math.ceil(total / 0.4));
  for (let i = 0; i < n && ham; i++) {
    const st = total / n;
    if (ham.phase === 0) {
      ham.x += ham.dx * st; ham.y += ham.dy * st; ham.z += ham.dz * st; ham.trav += st;
      if (ham.trav >= ham.range) ham.phase = 1;
    } else {
      const tx = P.x - ham.x, ty = P.y + 1.2 - ham.y, tz = P.z - ham.z, dist = Math.hypot(tx, ty, tz);
      if (dist < 1.3) { ham = null; hamM.visible = false; return; }
      ham.x += tx / dist * st; ham.y += ty / dist * st; ham.z += tz / dist * st;
    }
    for (const m of foes()) {
      if (ham.hit.has(m)) continue;
      if (Math.hypot(m.x - ham.x, m.z - ham.z) < 1.0 && ham.y > m.y - 0.8 && ham.y < m.y + MH + 0.8) {
        ham.hit.add(m);
        hitMonster(m, m.x - P.x, m.z - P.z, 2);
      }
    }
  }
  if (!ham) return;
  if (ham.life > 4) { ham = null; hamM.visible = false; return; }
  ham.spin += dt * 18;
  hamM.position.set(ham.x, ham.y, ham.z);
  hamM.rotation.set(ham.spin, Math.atan2(-ham.dx, -ham.dz), 0);
}
function heroFlyStep(dt) {
  const thor = thorFlyT > 0;
  const d = lookDir();
  let vx, vy, vz, mv;
  if (thor) {
    const sp = keys.KeyS ? 0 : 16;
    vx = d[0] * sp; vy = d[1] * sp; vz = d[2] * sp; mv = sp > 0;
  } else {
    const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    const sp = 13 * (keys.ControlLeft || keys.ControlRight ? 1.5 : 1);
    vx = d[0] * f * sp + Math.cos(yaw) * r * sp * 0.8;
    vz = d[2] * f * sp - Math.sin(yaw) * r * sp * 0.8;
    vy = d[1] * f * sp + (keys.Space ? 7 : 0) - (keys.ShiftLeft || keys.ShiftRight ? 7 : 0);
    mv = f !== 0 || r !== 0;
  }
  const nx = P.x + vx * dt; if (!collides(nx, P.y, P.z)) P.x = nx;
  const nz = P.z + vz * dt; if (!collides(P.x, P.y, nz)) P.z = nz;
  const ny = Math.min(H - 3, Math.max(1, P.y + vy * dt));
  P.ground = false;
  if (!collides(P.x, ny, P.z)) P.y = ny; else if (vy < 0) P.ground = true;
  P.vx = P.vy = P.vz = 0; P.ex = P.ez = 0;
  return mv;
}
function swingStart() {
  if (rope || flying) return;
  const eye = [P.x, P.y + EYE, P.z], d = lookDir();
  const h = raycast(eye, d, 40);
  if (!h) { flash('Apunta a un bloque o \u00E1rbol'); return; }
  const ax = eye[0] + d[0] * h.dist, ay = eye[1] + d[1] * h.dist, az = eye[2] + d[2] * h.dist;
  rope = { ax, ay, az, cell: h.pos, L: Math.max(3, Math.hypot(ax - P.x, ay - (P.y + 1), az - P.z)) };
  P.ex = P.ez = 0;
  // tirón inmediato hacia el punto (sin esperar a que se balancee)
  const dd = Math.hypot(ax - P.x, ay - (P.y + 1), az - P.z) || 1;
  P.vx = (ax - P.x) / dd * 14; P.vy = (ay - (P.y + 1)) / dd * 14 + 2; P.vz = (az - P.z) / dd * 14;
}
function swingEnd() {
  if (!rope) return;
  P.ex = P.vx; P.ez = P.vz;
  rope = null;
}
function swingStep(dt) {
  if (!rope) return;
  const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  let vx = P.vx + (-sy * f + cy * r) * 9 * dt;
  let vz = P.vz + (-cy * f - sy * r) * 9 * dt;
  let vy = P.vy - 6 * dt;
  // la telaraña te jala fuerte hacia el punto mientras mantienes apretado
  {
    const tx = rope.ax - P.x, ty = rope.ay - (P.y + 1), tz = rope.az - P.z, td = Math.hypot(tx, ty, tz) || 1;
    if (td < 3.2) { swingEnd(); return; }   // llegaste: sigues volando con el impulso
    vx += tx / td * 85 * dt; vy += ty / td * 85 * dt; vz += tz / td * 85 * dt;
    const sp = Math.hypot(vx, vy, vz);
    if (sp > 30) { vx *= 30 / sp; vy *= 30 / sp; vz *= 30 / sp; }
    rope.L = Math.min(rope.L, td + 0.3);
  }
  let nx = P.x + vx * dt, ny = P.y + vy * dt, nz = P.z + vz * dt;
  const dx = rope.ax - nx, dy = rope.ay - (ny + 1), dz = rope.az - nz, dist = Math.hypot(dx, dy, dz);
  if (dist > rope.L) {
    const k = (dist - rope.L) / dist;
    nx += dx * k; ny += dy * k; nz += dz * k;
    const ux = dx / dist, uy = dy / dist, uz = dz / dist, vr = vx * ux + vy * uy + vz * uz;
    if (vr < 0) { vx -= vr * ux; vy -= vr * uy; vz -= vr * uz; }
  }
  P.ground = false;
  if (collides(nx, P.y, P.z)) { nx = P.x; vx = 0; }
  if (collides(nx, P.y, nz)) { nz = P.z; vz = 0; }
  if (collides(nx, ny, nz)) { if (vy < 0) P.ground = true; ny = P.y; vy = 0; }
  P.x = nx; P.y = ny; P.z = nz; P.vx = vx * 0.998; P.vy = vy; P.vz = vz * 0.998;
}
function secondaryDown() {
  if (!active() || deadT > 0 || flying || driving) return;
  if (curSkin === 'rojo') {
    if (ifly) { ifly = false; glideT = 3; return; }
    ifly = true; P.vy = 0; P.ex = P.ez = 0;
    if (!collides(P.x, P.y + 0.4, P.z)) P.y += 0.4;
  } else if (curSkin === 'spider') swingStart();
  else if (curSkin === 'thor') {
    if (thorFlyT > 0) { thorFlyT = 0; glideT = 3; }
    else { thorFlyT = 1; P.vy = 0; P.ex = P.ez = 0; }
  }
}
function secondaryUp() { if (curSkin === 'spider') swingEnd(); }
power2El.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); try { power2El.setPointerCapture(e.pointerId); } catch (_) { /* nada */ } secondaryDown(); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => power2El.addEventListener(ev, secondaryUp));
function updateRay(dt) {
  if (rayT <= 0) return;
  if (flying || driving || deadT > 0) { rayT = 0; powerCd = powerMax = POWERS.rojo.cd; return; }
  if (!active()) return;
  rayT -= dt;
  const eye = [P.x, P.y + EYE, P.z], d = lookDir(), range = 25;
  const tb = raycast(eye, d, range);
  const limit = tb ? tb.dist : range;
  let hit = null, hd = Infinity;
  for (const m of foes()) {
    const t = rayBox(eye, d, [m.x - 0.55, m.y - 0.1, m.z - 0.55], [m.x + 0.55, m.y + MH + 0.1, m.z + 0.55]);
    if (t !== null && t < limit && t < hd) { hd = t; hit = m; }
  }
  const len = hit ? hd : limit;
  const from = third ? [P.x + d[0] * 0.5, P.y + 1.25, P.z + d[2] * 0.5] : [eye[0] + d[0] * 0.6, eye[1] - 0.3 + d[1] * 0.6, eye[2] + d[2] * 0.6];
  shootBeam(from, [eye[0] + d[0] * len, eye[1] + d[1] * len, eye[2] + d[2] * len], 0x7fe9ff, 0.14 + 0.04 * Math.sin(performance.now() / 40));
  beamT = 0.12;
  rayAcc += dt;
  if (hit && rayAcc >= 0.4) { rayAcc = 0; hitMonster(hit, hit.x - P.x, hit.z - P.z, 1); }
  if (rayT <= 0) { rayT = 0; powerCd = powerMax = POWERS.rojo.cd; }
}
function updateOptic(dt) {
  if (zoeyShots === 1) { zoeyRecharge -= dt; if (zoeyRecharge <= 0) zoeyShots = 2; }
  if (opticT <= 0) return;
  if (curSkin !== 'ciclope' || flying || driving || deadT > 0) { opticT = 0; powerCd = powerMax = POWERS.ciclope.cd; return; }
  if (!active()) return;
  opticT -= dt; opticAcc += dt;
  const tick = opticAcc >= 0.35;
  if (tick) opticAcc = 0;
  opticBlast([P.x, P.y + EYE, P.z], lookDir(), tick ? 1 : 0);
  if (opticT <= 0) { opticT = 0; powerCd = powerMax = POWERS.ciclope.cd; }
}
function updateHero(dt, now) {
  updateRay(dt);
  updateOptic(dt);
  if (rope && (!active() || deadT > 0 || !get(rope.cell[0], rope.cell[1], rope.cell[2]))) swingEnd();
  if (ifly) {
  }
  thorCd = 0;
  updateHammer(dt);
  // cuerda de la telaraña
  ropeM.visible = !!rope;
  if (rope) stretch(ropeM, [P.x, P.y + 1.3, P.z], [rope.ax, rope.ay, rope.az], 0.05);
  // martillo que te lleva (Thor)
  pullM.visible = thorFlyT > 0;
  if (thorFlyT > 0) {
    const d = lookDir();
    pullM.position.set(P.x + d[0] * 1.8, P.y + 0.9 + d[1] * 1.8, P.z + d[2] * 1.8);
    pullM.rotation.set(now / 60, Math.atan2(-d[0], -d[2]), 0);
  }
  flames.forEach((f) => { f.visible = ifly; f.scale.y = 0.8 + 0.5 * Math.abs(Math.sin(now / 45)); });
  // botón del segundo poder
  let fill = 0, on = false, ready = false;
  if (curSkin === 'rojo') { on = ifly; ready = true; }
  else if (curSkin === 'spider') { on = !!rope; ready = true; }
  else if (curSkin === 'thor') { on = thorFlyT > 0; ready = !on; }
  power2Fill.style.width = (fill * 100) + '%';
  const p2 = POWERS2[curSkin];
  if (p2 && (curSkin === 'rojo' || curSkin === 'thor')) power2El.querySelector('.nm').textContent = on ? 'Aterrizar' : p2.name;
  power2El.classList.toggle('ready', ready && !on);
  power2El.classList.toggle('on', on);
  if (!flying) {
    let txt = '';
    if (ifly) txt = '\uD83E\uDDBE Volando \u00B7 mira y avanza con W \u00B7 Q aterriza';
    else if (thorFlyT > 0) txt = '\uD83C\uDF29\uFE0F Mjolnir te lleva \u00B7 S frena \u00B7 Q aterriza';
    else if (rope) txt = '\uD83D\uDD77\uFE0F Columpio \u00B7 suelta para salir volando';
    if (driving && car) txt = carHudText();
    flyHud.textContent = txt;
    flyHud.style.display = txt ? 'block' : 'none';
  }
}

/* ---------- Nave (aparece al derrotar 3 zombis; 10 s de vuelo) ---------- */
const KILLS_NEEDED = 3, SHIP_WAIT = 60, FLY_TIME = 10, FLY_SPEED = 17;
let kills = 0, ship = null, flying = false, flyT = 0, glideT = 0;
const killsEl = document.getElementById('kills');
const bBoard = document.getElementById('bBoard');
const bEat = document.getElementById('bEat');
const wfxEl = document.getElementById('wfx');
bEat.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); eat(); });
const flyHud = document.getElementById('flyhud');
const shipFx = document.getElementById('shipfx');
function makeShip() {
  const g = new Group();
  const add = (w, h, d, c, x, y, z) => {
    const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: c }));
    m.position.set(x, y, z); g.add(m); return m;
  };
  add(1.6, 0.7, 4.2, 0x8c95a3, 0, 0.55, 0);          // cuerpo
  add(1.0, 0.5, 1.3, 0x6e7785, 0, 0.5, -2.6);         // nariz
  add(1.0, 0.45, 1.3, 0x59b8ff, 0, 1.0, -1.1);        // cabina
  add(4.8, 0.12, 1.9, 0x6e7785, 0, 0.5, 0.7);         // alas
  add(4.8, 0.14, 0.35, 0xc4282d, 0, 0.5, 1.15);       // franja roja
  add(0.5, 0.15, 1.9, 0x2b4f9c, -2.3, 0.5, 0.7);      // puntas azules
  add(0.5, 0.15, 1.9, 0x2b4f9c, 2.3, 0.5, 0.7);
  add(0.3, 0.03, 2.2, 0xc4282d, 0, 0.92, 0.4);        // franja del techo
  add(0.12, 0.9, 1.0, 0x2b4f9c, -0.7, 1.1, 1.8);      // aletas de cola
  add(0.12, 0.9, 1.0, 0x2b4f9c, 0.7, 1.1, 1.8);
  add(0.6, 0.55, 0.9, 0x444a55, -1.3, 0.5, 1.5);      // motores
  add(0.6, 0.55, 0.9, 0x444a55, 1.3, 0.5, 1.5);
  add(0.42, 0.42, 0.1, 0x7fe9ff, -1.3, 0.5, 1.98);
  add(0.42, 0.42, 0.1, 0x7fe9ff, 1.3, 0.5, 1.98);
  const beacon = new Mesh(new BoxGeometry(0.3, 60, 0.3), new MeshBasicMaterial({ color: 0x7fe9ff, transparent: true, opacity: 0.35, depthWrite: false }));
  beacon.position.y = 30; g.add(beacon);
  g.userData.beacon = beacon;
  return g;
}
function removeShip() {
  if (!ship) return;
  scene.remove(ship.g);
  ship.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  ship = null;
}
function spawnShip() {
  removeShip();
  const a = yaw;
  const x = Math.floor(P.x - Math.sin(a) * 8), z = Math.floor(P.z - Math.cos(a) * 8);
  let y = H - 1;
  while (y > 0 && !solid(x, y, z)) y--;
  const g = makeShip();
  g.position.set(x + 0.5, y + 0.9, z + 0.5);
  g.rotation.y = a + Math.PI;                    // la nariz mira hacia ti
  scene.add(g);
  ship = { g, x: x + 0.5, y: y + 1, z: z + 0.5, t: SHIP_WAIT };
  flash('\u00A1Lleg\u00F3 la nave! Ac\u00E9rcate y toca Subir');
}
function shipNear() {
  return !!ship && !flying && deadT <= 0 && Math.hypot(P.x - ship.x, P.z - ship.z) < 4 && Math.abs(P.y - ship.y) < 3.5;
}
function boardShip() {
  if (!shipNear()) return;
  flying = true; flyT = FLY_TIME; mining = false; endHeroModes();
  P.x = ship.x; P.z = ship.z; P.y = ship.y + 0.4; P.vx = P.vy = P.vz = 0;
  if (collides(P.x, P.y, P.z)) unstick();
  ship.g.userData.beacon.visible = false;
  ship.g.rotation.set(0, yaw, 0);
  flash('\u00A1Despegando! Toca Aterrizar cuando quieras bajar');
}
function endFlight() {
  flying = false; flyT = 0; glideT = 10;
  removeShip();
  flash('Aterrizando\u2026');
}
function flightStep(dt) {
  const d = lookDir();
  const sp = keys.KeyS ? 0 : FLY_SPEED;
  const nx = P.x + d[0] * sp * dt;
  if (!collides(nx, P.y, P.z)) P.x = nx;
  const nz = P.z + d[2] * sp * dt;
  if (!collides(P.x, P.y, nz)) P.z = nz;
  const ny = Math.min(H - 3, Math.max(1, P.y + d[1] * sp * dt));
  if (!collides(P.x, ny, P.z)) P.y = ny;
  P.vx = P.vy = P.vz = 0; P.ground = false;
}
function updateShip(dt, now) {
  killsEl.textContent = kills;
  if (ship && !flying) {
    ship.t -= dt;
    ship.g.visible = ship.t > 8 || Math.floor(now / 250) % 2 === 0;
    ship.g.position.y = ship.y - 0.1 + Math.sin(now / 500) * 0.06;
    ship.g.rotation.y += dt * 0.15;
    if (ship.t <= 0) { removeShip(); flash('La nave se fue'); }
  }
  if (flying) {
    ship.g.visible = third;
    ship.g.position.set(P.x, P.y + 0.1, P.z);
    ship.g.rotation.set(pitch * 0.8, yaw, 0, 'YXZ');
  }
  if (glideT > 0) { glideT -= dt; if (P.ground) glideT = 0; }
  if (flying) flyHud.style.display = 'block';
  if (flying) flyHud.textContent = '\uD83D\uDE80 Mira hacia donde ir \u00B7 S frena \u00B7 E aterriza';
  shipFx.style.display = flying && !third ? 'block' : 'none';
}

/* ---------- Autos (aparecen cada 4 zombis derrotados) ---------- */
const CAR_KILLS = 4, CAR_WAIT = 60, CAR_HP = 10, CAR_BASE = 0xc4282d;
let carKills = 0, car = null, driving = false;
const ckillsEl = document.getElementById('ckills');
const bHood = document.getElementById('bHood');
const puffs = [];
function makeCar() {
  const g = new Group();
  const mats = [];
  const box = (w, h, d, c, x, y, z, body, parent) => {
    const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: c }));
    m.position.set(x, y, z); (parent || g).add(m);
    if (body) mats.push(m.material);
    return m;
  };
  box(1.9, 0.5, 2.4, CAR_BASE, 0, 0.55, 0.7, true);
  box(1.9, 0.35, 1.5, CAR_BASE, 0, 0.47, -1.1, true);
  box(1.8, 0.1, 1.8, CAR_BASE, 0, 1.38, 0.45, true);
  [[-0.85, -0.4], [0.85, -0.4], [-0.85, 1.3], [0.85, 1.3]].forEach(([x, z]) => box(0.1, 0.55, 0.1, CAR_BASE, x, 1.1, z, true));
  const glass = new Mesh(new BoxGeometry(1.7, 0.5, 1.7), new MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.45, depthWrite: false }));
  glass.position.set(0, 1.1, 0.45); g.add(glass);
  box(0.8, 0.3, 0.5, 0x2a2f38, 0, 0.85, 0.8);          // asiento
  box(0.5, 0.06, 0.3, 0x15181d, 0, 1.0, 0.1);          // volante
  box(0.3, 0.2, 0.05, 0xfff3a0, -0.6, 0.5, -1.86);      // faros
  box(0.3, 0.2, 0.05, 0xfff3a0, 0.6, 0.5, -1.86);
  box(0.3, 0.18, 0.05, 0xff2a2a, -0.7, 0.62, 1.91);     // luces traseras
  box(0.3, 0.18, 0.05, 0xff2a2a, 0.7, 0.62, 1.91);
  // capó con bisagra
  const hood = new Group(); hood.position.set(0, 0.7, -0.45); g.add(hood);
  box(1.9, 0.1, 1.4, CAR_BASE, 0, 0, -0.7, true, hood);
  const engine = new Group(); g.add(engine); engine.visible = false;
  box(1.2, 0.3, 0.9, 0x555b66, 0, 0.8, -1.2, false, engine);
  box(0.5, 0.14, 0.5, 0xc4282d, 0, 0.99, -1.2, false, engine);
  box(0.12, 0.2, 0.7, 0xb8c0cc, -0.45, 0.95, -1.2, false, engine);
  box(0.12, 0.2, 0.7, 0xb8c0cc, 0.45, 0.95, -1.2, false, engine);
  // puertas con bisagra delantera
  const doors = [-1, 1].map((sd) => {
    const d = new Group(); d.position.set(sd * 0.96, 0.8, -0.35); g.add(d);
    box(0.08, 0.5, 1.1, CAR_BASE, 0, 0, 0.55, true, d);
    box(0.1, 0.08, 0.2, 0xdde3ea, 0, 0.12, 0.95, false, d);
    d.userData.sd = sd;
    return d;
  });
  // ruedas (la de adelante gira para doblar)
  const wheels = [];
  [[-1.0, -1.2], [1.0, -1.2], [-1.0, 1.3], [1.0, 1.3]].forEach(([x, z], i) => {
    const pv = new Group(); pv.position.set(x, 0.3, z); g.add(pv);
    const roll = new Group(); pv.add(roll);
    box(0.3, 0.6, 0.6, 0x1b1b1f, 0, 0, 0, false, roll);
    box(0.32, 0.16, 0.16, 0xb8c0cc, 0, 0.2, 0, false, roll);
    wheels.push({ pv, roll, front: i < 2 });
  });
  const beacon = new Mesh(new BoxGeometry(0.3, 60, 0.3), new MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.35, depthWrite: false }));
  beacon.position.y = 30; g.add(beacon);
  return { g, mats, hood, engine, doors, wheels, beacon };
}
function disposeObj(o) { o.traverse((c) => { if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); }); }
function removeCar() {
  if (!car) return;
  scene.remove(car.g); disposeObj(car.g);
  car = null; driving = false;
}
function spawnCar() {
  if (driving) return;
  removeCar();
  const a = yaw + 0.8;
  const x = Math.floor(P.x - Math.sin(a) * 9), z = Math.floor(P.z - Math.cos(a) * 9);
  let y = H - 1;
  while (y > 0 && !solid(x, y, z)) y--;
  const m = makeCar();
  scene.add(m.g);
  car = Object.assign(m, { x: x + 0.5, y: y + 1, z: z + 0.5, yaw: a + Math.PI, v: 0, vy: 0, ground: true, hp: CAR_HP, max: CAR_HP, t: CAR_WAIT, hoodOpen: false, hoodA: 0, doorA: 0, boost: 0, hurtCd: 0, smokeT: 0, dead: false, steer: 0, roll: 0 });
  flash('¡Apareció un auto! Acércate y toca Subir');
}
const carHit = (x, y, z) => boxHit(x, y, z, 1.0, 1.25);
function carNear() {
  return !!car && !car.dead && !driving && !flying && deadT <= 0 && Math.hypot(P.x - car.x, P.z - car.z) < 4 && Math.abs(P.y - car.y) < 3;
}
function boardCar() {
  if (!carNear()) return;
  driving = true; mining = false; endHeroModes();
  car.t = CAR_WAIT; car.boost = 1;
  P.x = car.x; P.y = car.y; P.z = car.z; P.vx = P.vy = P.vz = 0; P.ex = P.ez = 0;
  flash('Conduce con W A S D · E para bajar');
}
function exitCar() {
  if (!driving || !car) { driving = false; return; }
  driving = false;
  car.v = 0; car.t = CAR_WAIT; car.boost = 1;
  const rx = Math.cos(car.yaw), rz = -Math.sin(car.yaw);
  const tries = [[-2.2, 0], [2.2, 0], [0, 2.6], [0, -2.8]];
  for (const [side, back] of tries) {
    const nx = car.x + rx * side - Math.sin(car.yaw) * back, nz = car.z + rz * side - Math.cos(car.yaw) * back;
    if (!collides(nx, car.y + 0.05, nz)) { P.x = nx; P.z = nz; P.y = car.y + 0.05; P.vx = P.vy = P.vz = 0; return; }
  }
  P.x = car.x; P.y = car.y + 2.5; P.z = car.z;
}
function breakCar() {
  flash('¡El auto se rompió!');
  exitCar();
  car.dead = true; car.t = 10; car.v = 0; car.beacon.visible = false;
  car.hoodOpen = true;
}
function hurtCar(n) {
  if (car.hurtCd > 0 || car.dead) return;
  car.hp = Math.max(0, car.hp - n); car.hurtCd = 0.6;
  hurtT = 0.25;
  if (car.hp <= 0) breakCar();
}
function carStep(dt) {
  const c = car;
  const acc = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  if (acc > 0) c.v += 16 * dt * (c.v < 0 ? 2 : 1);
  else if (acc < 0) c.v -= 16 * dt * (c.v > 0 ? 2.2 : 1);
  else c.v -= Math.sign(c.v) * Math.min(Math.abs(c.v), 7 * dt);
  c.v = Math.max(-7, Math.min(20, c.v));
  const st = (keys.KeyA ? 1 : 0) - (keys.KeyD ? 1 : 0);
  c.steer += (st - c.steer) * Math.min(1, dt * 10);
  c.yaw += c.steer * 1.9 * Math.max(-1, Math.min(1, c.v / 5)) * dt;
  const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
  const sp = Math.abs(c.v);
  let nx = c.x + fx * c.v * dt;
  if (carHit(nx, c.y, c.z)) {
    if (c.ground && !carHit(nx, c.y + 1.1, c.z)) { c.y += 1.1; c.ground = false; }
    else { if (sp > 6) hurtCar(Math.min(4, Math.ceil((sp - 4) / 5))); c.v *= -0.25; nx = c.x; }
  }
  c.x = nx;
  let nz = c.z + fz * c.v * dt;
  if (carHit(c.x, c.y, nz)) {
    if (c.ground && !carHit(c.x, c.y + 1.1, nz)) { c.y += 1.1; c.ground = false; }
    else { if (sp > 6) hurtCar(Math.min(4, Math.ceil((sp - 4) / 5))); c.v *= -0.25; nz = c.z; }
  }
  c.z = nz;
  c.vy = Math.max(c.vy - 28 * dt, -30);
  let ny = c.y + c.vy * dt;
  c.ground = false;
  if (carHit(c.x, ny, c.z)) {
    if (c.vy < 0) { if (c.vy < -16) hurtCar(1); ny = Math.floor(ny) + 1; c.ground = true; }
    else ny = Math.floor(ny + 1.25) - 1.25 - 0.001;
    c.vy = 0;
  }
  c.y = ny;
  P.x = c.x; P.y = c.y; P.z = c.z; P.vx = P.vy = P.vz = 0;
  c.roll += c.v * dt / 0.35;
  // atropellar zombis
  if (sp > 4) {
    const now = performance.now();
    for (const m of foes()) {
      if (Math.hypot(m.x - c.x, m.z - c.z) < 1.8 && Math.abs(m.y - c.y) < 2 && !(m.carCd > now)) {
        m.carCd = now + 700;
        hitMonster(m, m.x - c.x, m.z - c.z, 2);
      }
    }
  }
}
function puff(x, y, z, big) {
  if (puffs.length > 16) { const o = puffs.shift(); scene.remove(o.m); disposeObj(o.m); }
  const m = new Mesh(new BoxGeometry(0.4, 0.4, 0.4), new MeshBasicMaterial({ color: big ? 0x222222 : 0x777777, transparent: true, opacity: 0.8, depthWrite: false }));
  m.position.set(x + (Math.random() - 0.5) * 0.5, y, z + (Math.random() - 0.5) * 0.5);
  scene.add(m);
  puffs.push({ m, life: 1.1 });
}
function carHudText() {
  return '🚗 ' + '♥'.repeat(car.hp) + '♡'.repeat(car.max - car.hp) + ' · W A S D · E baja';
}
function actionPress() {
  if (flying) { endFlight(); return true; }
  if (driving) { exitCar(); return true; }
  if (shipNear()) { boardShip(); return true; }
  if (carNear()) { boardCar(); return true; }
  return false;
}
bBoard.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); actionPress(); });
bHood.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (car) car.hoodOpen = !car.hoodOpen; });
function updateCar(dt, now) {
  ckillsEl.textContent = carKills;
  // el botón de acción: aterrizar / bajar / subir a la nave / subir al auto
  let label = null;
  if (flying) label = '🛬 Aterrizar';
  else if (driving) label = '🚪 Bajar del auto';
  else if (shipNear()) label = '🚀 Subir a la nave';
  else if (carNear()) label = '🚗 Subir al auto';
  bBoard.style.display = label && active() ? 'block' : 'none';
  if (label) bBoard.textContent = label;
  bHood.style.display = carNear() && active() ? 'block' : 'none';
  bHood.textContent = car && car.hoodOpen ? '🔧 Cerrar capó' : '🔧 Abrir capó';
  for (let i = puffs.length - 1; i >= 0; i--) {
    const o = puffs[i]; o.life -= dt;
    o.m.position.y += 1.6 * dt; o.m.scale.setScalar(1 + (1.1 - o.life) * 1.2); o.m.material.opacity = Math.max(0, o.life * 0.7);
    if (o.life <= 0) { scene.remove(o.m); disposeObj(o.m); puffs.splice(i, 1); }
  }
  if (!car) return;
  const c = car;
  if (!driving) { c.t -= dt; if (c.t <= 0) { removeCar(); flash(c.dead ? '' : 'El auto se fue'); return; } }
  if (!driving && !c.dead) {   // parado: se queda quieto sobre el suelo
    c.vy = Math.max(c.vy - 28 * dt, -30);
    let ny = c.y + c.vy * dt;
    if (carHit(c.x, ny, c.z)) { if (c.vy < 0) ny = Math.floor(ny) + 1; c.vy = 0; }
    c.y = ny; c.v = 0;
  }
  c.hurtCd = Math.max(0, c.hurtCd - dt);
  c.boost = Math.max(0, c.boost - dt);
  // puertas: se abren al acercarte o al subir/bajar; capó: botón o auto muy dañado
  const doorT = (c.boost > 0 || (!driving && !c.dead && Math.hypot(P.x - c.x, P.z - c.z) < 5)) ? 1 : 0;
  c.doorA += (doorT - c.doorA) * Math.min(1, dt * 6);
  const hoodT = (c.hoodOpen || c.hp <= 3) ? 1 : 0;
  c.hoodA += (hoodT - c.hoodA) * Math.min(1, dt * 5);
  c.doors.forEach((d) => { d.rotation.y = d.userData.sd * 1.25 * c.doorA; });
  c.hood.rotation.x = 1.05 * c.hoodA;
  c.engine.visible = c.hoodA > 0.15;
  c.wheels.forEach((w) => { w.roll.rotation.x = c.roll; if (w.front) w.pv.rotation.y = c.steer * 0.5; });
  const k = 1 - c.hp / c.max;
  c.mats.forEach((m) => m.color.setHex(CAR_BASE).lerp(_c.set(0x3a2f2f), k * 0.85));
  // humo cuando está muy dañado
  if (c.hp <= 4) {
    c.smokeT -= dt;
    if (c.smokeT <= 0) { c.smokeT = c.dead ? 0.08 : 0.2 - (4 - c.hp) * 0.03; puff(c.x - Math.sin(c.yaw) * 1.3, c.y + 1.1, c.z - Math.cos(c.yaw) * 1.3, c.hp <= 2); }
  }
  c.g.position.set(c.x, c.y, c.z);
  c.g.rotation.y = c.yaw;
  c.g.visible = driving || c.t > 8 || Math.floor(now / 250) % 2 === 0 || c.dead;
  c.beacon.visible = !driving && !c.dead;
}

/* ---------- UI ---------- */
const hotbarEl = document.getElementById('hotbar');
let slots = [];
const nameEl = document.getElementById('bname');
function rebuildBar() {
  const prev = bar[sel];
  bar = HOTBAR.map((id) => ({ b: id })).concat(TOOL_KEYS.filter(owns).map((t) => ({ t })));
  if (prev) { const j = bar.findIndex((x) => (prev.t ? x.t === prev.t : x.b === prev.b)); sel = j >= 0 ? j : Math.min(sel, bar.length - 1); }
  hotbarEl.innerHTML = '';
  slots = bar.map((it, i) => {
    const s = document.createElement('div');
    s.className = 'slot' + (it.t ? ' tool' : '');
    const sw = document.createElement('div');
    sw.className = 'sw';
    if (it.t) { sw.textContent = TOOLDEF[it.t][0]; sw.classList.add('em'); }
    else {
      const t = '#' + BLOCKS[it.b].top.toString(16).padStart(6, '0');
      const sd = '#' + BLOCKS[it.b].side.toString(16).padStart(6, '0');
      sw.style.background = `linear-gradient(${t} 0 35%, ${sd} 35% 100%)`;
    }
    const n = document.createElement('span');
    n.textContent = it.t ? '' : i + 1;
    const cnt = document.createElement('b');
    cnt.className = 'cnt';
    s.append(sw, n, cnt);
    s.addEventListener('mousedown', (e) => { e.stopPropagation(); selectSlot(i); });
    hotbarEl.appendChild(s);
    return s;
  });
  plusEl = document.createElement('div');
  plusEl.className = 'slot plus';
  plusEl.innerHTML = '<div class="sw em">\u2795</div>';
  plusEl.addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); setPack(true, 'inv'); });
  extraEl = document.createElement('div');
  extraEl.className = 'slot';
  hotbarEl.append(extraEl, plusEl);
  slots.forEach((s, j) => s.classList.toggle('on', j === sel));
  updateHotbar();
}
/* Barra compacta (tele y celular): 5 casillas + "+" que abre la mochila; si lo elegido est\u00e1 fuera de las 5, se muestra aparte */
const BAR_VIS = 5;
let plusEl = null, extraEl = null;
function applyCompact() {
  if (!plusEl) return;
  const cl = document.body.classList;
  const compact = (cl.contains('tv') || cl.contains('touch')) && bar.length > BAR_VIS;
  slots.forEach((s, j) => { s.style.display = compact && j >= BAR_VIS ? 'none' : ''; });
  plusEl.style.display = compact ? '' : 'none';
  const showExtra = compact && sel >= BAR_VIS && slots[sel];
  extraEl.style.display = showExtra ? '' : 'none';
  if (showExtra) { extraEl.className = slots[sel].className + ' on extra'; extraEl.innerHTML = slots[sel].innerHTML; }
}
new MutationObserver(applyCompact).observe(document.body, { attributes: true, attributeFilter: ['class'] });
function updateHotbar() {
  slots.forEach((s, j) => {
    const it = bar[j];
    const c = it.t ? (it.t === 'torch' ? items.antorcha : 0) : inv[it.b];
    s.querySelector('.cnt').textContent = c > 0 ? c : '';
    s.classList.toggle('empty', !it.t && c <= 0);
  });
  applyCompact();
  const it = bar[sel];
  nameEl.textContent = it.t ? TOOLDEF[it.t][1] + (it.t === 'torch' ? ' \u00d7 ' + items.antorcha : '') : BLOCKS[it.b].name + ' \u00d7 ' + inv[it.b];
}
function selectSlot(i) {
  const n = bar.length;
  sel = ((i % n) + n) % n;
  slots.forEach((s, j) => s.classList.toggle('on', j === sel));
  const st = selTool();
  if (st) held = st; else if (TOOL_KEYS.includes(held) && held !== 'pick' && held !== 'axe') held = 'none';
  updateHotbar();
}
function flash(txt) {
  nameEl.textContent = txt;
  clearTimeout(flash.t);
  flash.t = setTimeout(updateHotbar, 1600);
}
function flashEmpty() {
  nameEl.textContent = 'No tienes ' + BLOCKS[HOTBAR[sel]].name + ': rompe uno para juntar';
  clearTimeout(flashEmpty.t);
  flashEmpty.t = setTimeout(updateHotbar, 1600);
}
rebuildBar();
selectSlot(0);
const itemsEl = document.getElementById('items');
itemsEl.style.display = 'none';
function updateItems() {
  const parts = [];
  if (items.palo > 0) parts.push('Palos: ' + items.palo);
  parts.push(hasPick ? 'Pico \u2714' : 'Sin pico');
  parts.push(hasAxe ? 'Hacha \u2714' : 'Sin hacha');
  itemsEl.textContent = parts.join(' \u00b7 ');
  if (packOpen) renderTab();
}
updateItems();

const RECIPES = [
  { id: 'palos', name: 'Palos \u00d74', needs: [['madera', 2]], give: () => { items.palo += 4; }, done: () => false },
  { id: 'pico', name: 'Pico (rompe piedra)', needs: [['palo', 2], ['madera', 3]], give: () => { hasPick = true; rebuildBar(); selectSlot(bar.findIndex((x) => x.t === 'pick')); }, done: () => hasPick },
  { id: 'hacha', name: 'Hacha (tala r\u00e1pido)', needs: [['palo', 2], ['piedra', 3]], give: () => { hasAxe = true; rebuildBar(); selectSlot(bar.findIndex((x) => x.t === 'axe')); }, done: () => hasAxe },
  { id: 'espadaM', name: 'Espada de madera (+1 de da\u00f1o)', needs: [['palo', 2], ['madera', 2]], give: () => { hasSwordW = true; rebuildBar(); selectSlot(bar.findIndex((x) => x.t === 'swordW')); }, done: () => hasSwordW },
  { id: 'espadaP', name: 'Espada de piedra (+2 de da\u00f1o)', needs: [['palo', 2], ['piedra', 2]], give: () => { hasSwordS = true; rebuildBar(); selectSlot(bar.findIndex((x) => x.t === 'swordS')); }, done: () => hasSwordS },
  { id: 'cana', name: 'Ca\u00f1a de pescar (apunta al agua)', needs: [['palo', 3], ['hojas', 2]], give: () => { hasRod = true; rebuildBar(); selectSlot(bar.findIndex((x) => x.t === 'rod')); }, done: () => hasRod },
  { id: 'antorcha', name: 'Antorcha \u00d74 (ilumina y aleja zombis)', needs: [['palo', 1], ['madera', 1]], give: () => { items.antorcha += 4; rebuildBar(); selectSlot(bar.findIndex((x) => x.t === 'torch')); }, done: () => false },
  { id: 'fogata', name: 'Fogata (se pone delante tuyo)', needs: [['madera', 3], ['palo', 2]], can: () => !!firePos(), hint: 'No hay lugar delante', give: () => { const f = firePos(); set(f[0], f[1], f[2], 21); touchChunks(f[0], f[2]); mpBlock(f[0], f[1], f[2], 21); }, done: () => false },
];
function firePos() {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  for (const k of [2, 3, 1.5]) {
    const x = Math.floor(P.x + fx * k), z = Math.floor(P.z + fz * k);
    for (let y = Math.floor(P.y) + 2; y > Math.floor(P.y) - 4; y--) { const gb = get(x, y, z); if (solid(x, y - 1, z) && (gb === 0 || (gb >= 10 && gb <= 15))) return [x, y, z]; }
  }
  return null;
}
function nearFire() {
  const px = Math.floor(P.x), py = Math.floor(P.y), pz = Math.floor(P.z);
  for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) for (let dy = -2; dy <= 2; dy++) if (get(px + dx, py + dy, pz + dz) === 21) return true;
  return false;
}
const have = (k) => (k === 'madera' ? inv[5] : k === 'piedra' ? inv[3] : k === 'hojas' ? inv[6] : items[k]);
const take = (k, n) => { if (k === 'madera') inv[5] -= n; else if (k === 'piedra') inv[3] -= n; else if (k === 'hojas') inv[6] -= n; else items[k] -= n; };
const LABEL = { madera: 'Madera', piedra: 'Piedra', palo: 'Palos', hojas: 'Hojas' };
function placeTorch() {
  if (!(items.antorcha > 0) || !target) return;
  const [x, y, z] = target.prev;
  const gb = get(x, y, z);
  if (y < 1 || y >= H || (gb && !(gb >= 10 && gb <= 15)) || !solid(x, y - 1, z)) { flash('La antorcha va sobre el suelo'); return; }
  set(x, y, z, 23); touchChunks(x, z); mpBlock(x, y, z, 23);
  items.antorcha--; startSwing();
  if (items.antorcha <= 0) { rebuildBar(); selectSlot(0); } else updateHotbar();
  updateItems(); saveCurrent();
}
let lightC = { t: 0, v: false };
function lightNear() {
  const nowT = performance.now();
  if (nowT - lightC.t < 500) return lightC.v;
  lightC.t = nowT; lightC.v = false;
  const px = Math.floor(P.x), py = Math.floor(P.y), pz = Math.floor(P.z);
  for (let dx = -7; dx <= 7 && !lightC.v; dx++) for (let dz = -7; dz <= 7 && !lightC.v; dz++) for (let dy = -3; dy <= 3; dy++) { const b = get(px + dx, py + dy, pz + dz); if (b === 21 || b === 23) { lightC.v = true; break; } }
  return lightC.v;
}
/* ---------- Ca\u00f1a de pescar ---------- */
let fish = null;
const bobber = new Mesh(new BoxGeometry(0.18, 0.18, 0.18), new MeshBasicMaterial({ color: 0xd9342b }));
bobber.visible = false; scene.add(bobber);
function castRod() {
  if (fish) { fish = null; bobber.visible = false; flash('Recogiste la l\u00ednea'); return; }
  const o = camera.position, d = lookDir();
  for (let t = 0.5; t < 7; t += 0.25) {
    const x = Math.floor(o.x + d[0] * t), y = Math.floor(o.y + d[1] * t), z = Math.floor(o.z + d[2] * t);
    if (isSolidId(get(x, y, z))) break;
    if (get(x, y, z) === 22) { fish = { x: x + 0.5, y: y + 0.85, z: z + 0.5, t: 0, wait: 3 + Math.random() * 4, bite: 0, px: P.x, pz: P.z }; bobber.position.set(fish.x, fish.y, fish.z); bobber.visible = true; flash('\ud83c\udfa3 Esperando que pique\u2026'); return; }
  }
  flash('Apunta al agua (hasta 7 bloques)');
}
function updateFish(dt) {
  if (!fish) return;
  if (selTool() !== 'rod' || Math.hypot(P.x - fish.px, P.z - fish.pz) > 9 || !active()) { fish = null; bobber.visible = false; return; }
  fish.t += dt;
  bobber.position.y = fish.y + (fish.bite ? Math.sin(fish.t * 30) * 0.08 - 0.12 : Math.sin(fish.t * 3) * 0.03);
  if (!fish.bite && fish.t >= fish.wait) { fish.bite = 1; flash('\u00a1Pic\u00f3!'); }
  else if (fish.bite && fish.t >= fish.wait + 0.9) {
    items.raw.pez = (items.raw.pez || 0) + 1; flash('\ud83d\udc1f \u00a1Pescaste un pez!');
    fish = null; bobber.visible = false; updateItems(); saveCurrent();
  }
}
const craftList = document.getElementById('craftlist');
function renderCraft() {
  craftList.innerHTML = '';
  for (const r of RECIPES) {
    const row = document.createElement('div');
    row.className = 'rec';
    const can = !r.can || r.can();
    const ok = r.needs.every(([k, n]) => have(k) >= n) && can;
    const txt = document.createElement('div');
    txt.innerHTML = '<b>' + r.name + '</b><br>' + r.needs.map(([k, n]) =>
      '<span class="' + (have(k) >= n ? 'y' : 'n') + '">' + LABEL[k] + ' ' + have(k) + '/' + n + '</span>').join(' + ') + (can ? '' : '<br><span class="n">' + r.hint + '</span>');
    const btn = document.createElement('button');
    const done = r.done();
    btn.textContent = done ? 'Ya la tienes' : 'Fabricar';
    btn.disabled = done || !ok;
    btn.addEventListener('click', () => {
      if (!r.needs.every(([k, n]) => have(k) >= n) || r.done() || (r.can && !r.can())) return;
      r.needs.forEach(([k, n]) => take(k, n));
      r.give();
      updateHotbar(); updateItems(); renderCraft(); saveCurrent();
    });
    row.append(txt, btn);
    craftList.appendChild(row);
  }
}
/* ---------- Mochila: comida, cocinar y objetos ---------- */
const packEl = document.getElementById('pack'), packList = document.getElementById('packlist'), packFire = document.getElementById('packfire');
let cookBar = null, lastNear = false;
const COOK_TIME = 4;
function startCook(type) { if (!nearFire() || !(items.raw[type] > 0)) return; cook = { type, t: 0 }; renderPack(); }
function updateCook(dt) {
  const near = nearFire();
  if (cook) {
    if (!(items.raw[cook.type] > 0)) cook = null;
    else if (near) {
      cook.t += dt;
      if (cook.t >= COOK_TIME) {
        const t = cook.type;
        items.raw[t]--; items.cooked[t] = (items.cooked[t] || 0) + 1;
        flash('🔥 ' + MEAT[t].n + ' lista (cocida)');
        cook = items.raw[t] > 0 ? { type: t, t: 0 } : null;
        updateItems();
      } else if (cookBar) cookBar.style.width = (cook.t / COOK_TIME * 100) + '%';
    }
  }
  if (packOpen && packTab === 'food' && near !== lastNear) renderPack();
}
function renderPack() {
  const near = nearFire(); lastNear = near;
  packFire.textContent = near ? '🔥 Hay una fogata cerca: puedes cocinar' : 'Sin fogata cerca. Consíguela en Construir (C) y ponla donde estés.';
  packFire.className = near ? 'y' : 'n';
  packList.innerHTML = ''; cookBar = null;
  const row = (icon, name, count, btns, bar) => {
    const r = document.createElement('div'); r.className = 'rec';
    const t = document.createElement('div'); t.innerHTML = '<b>' + icon + ' ' + name + '</b> ×' + count;
    if (bar) { const w = document.createElement('div'); w.className = 'cbar'; const i = document.createElement('i'); w.appendChild(i); t.appendChild(w); cookBar = i; i.style.width = (cook.t / COOK_TIME * 100) + '%'; }
    const bx = document.createElement('div'); bx.className = 'bx';
    for (const [lbl, fn, dis] of btns) { const b = document.createElement('button'); b.textContent = lbl; b.disabled = !!dis; b.addEventListener('click', fn); bx.appendChild(b); }
    r.append(t, bx); packList.appendChild(r);
  };
  const head = (t) => { const h = document.createElement('div'); h.className = 'psec'; h.textContent = t; packList.appendChild(h); };
  let any = false;
  const raws = Object.keys(items.raw).filter((k) => items.raw[k] > 0);
  if (raws.length) { head('Carne cruda'); any = true; }
  for (const k of raws) {
    const cooking = cook && cook.type === k;
    row(MEAT[k].i, MEAT[k].n, items.raw[k], [
      [cooking ? 'Cocinando…' : 'Cocinar', () => startCook(k), !near || cooking],
      ['Comer +' + MEAT[k].r, () => eatItem('raw', k), false],
    ], cooking);
  }
  const cooked = Object.keys(items.cooked).filter((k) => items.cooked[k] > 0);
  if (cooked.length) { head('Carne cocida'); any = true; }
  for (const k of cooked) row(MEAT[k].i, MEAT[k].n + ' (cocida)', items.cooked[k], [['Comer +' + MEAT[k].c, () => eatItem('cooked', k), false]]);
  if (items.manzana > 0 || items.bayas > 0) { head('Frutas'); any = true; }
  if (items.manzana > 0) row('🍎', 'Manzana', items.manzana, [['Comer +3', () => eatItem('fruit', 'manzana'), false]]);
  if (items.bayas > 0) row('🫐', 'Bayas', items.bayas, [['Comer +2', () => eatItem('fruit', 'bayas'), false]]);
  if (!any) { const e = document.createElement('div'); e.className = 'psec'; e.textContent = 'No tienes comida. Caza animales y junta frutas.'; packList.appendChild(e); }
  head('Objetos');
  const o = document.createElement('div'); o.className = 'pobj';
  o.textContent = 'Palos: ' + items.palo + ' · Antorchas: ' + items.antorcha;
  packList.appendChild(o);
}
let packTab = 'inv';
const swatch = (id) => '#' + BLOCKS[id].top.toString(16).padStart(6, '0');
function renderInv() {
  const g = document.getElementById('invgrid'); g.innerHTML = '';
  HOTBAR.forEach((id, i) => {
    const c = document.createElement('button'); c.className = 'icell' + (i === sel ? ' on' : '') + (inv[id] <= 0 ? ' empty' : '');
    const sw = document.createElement('div'); sw.className = 'sw';
    sw.style.background = 'linear-gradient(' + swatch(id) + ' 0 35%, #' + BLOCKS[id].side.toString(16).padStart(6, '0') + ' 35% 100%)';
    const n = document.createElement('span'); n.textContent = BLOCKS[id].name;
    const q = document.createElement('b'); q.textContent = inv[id];
    c.append(sw, n, q);
    c.addEventListener('click', () => { selectSlot(i); renderInv(); });
    g.appendChild(c);
  });
  const o = document.getElementById('invobj'); o.innerHTML = '';
  const tool = (ic, name, ok) => { const d = document.createElement('div'); d.className = 'tool' + (ok ? ' ok' : ''); d.textContent = ic + ' ' + name + (ok ? '' : ' (no)'); o.appendChild(d); };
  const cnt = (ic, name, n) => { const d = document.createElement('div'); d.className = 'tool' + (n > 0 ? ' ok' : ''); d.textContent = ic + ' ' + name + ' ×' + n; o.appendChild(d); };
  cnt('🪵', 'Palos', items.palo);
  for (const k of TOOL_KEYS) if (owns(k)) { const d = document.createElement('button'); d.className = 'tool ok pick' + (selTool() === k ? ' on' : ''); d.textContent = TOOLDEF[k][0] + ' ' + TOOLDEF[k][1] + (k === 'torch' ? ' \u00d7' + items.antorcha : ''); d.addEventListener('click', () => { selectSlot(bar.findIndex((x) => x.t === k)); renderInv(); }); o.appendChild(d); }
  if (!TOOL_KEYS.some(owns)) tool('🔨', 'Sin herramientas: f\u00e1bricalas en Construir', false);
  cnt('🍎', 'Manzanas', items.manzana); cnt('🫐', 'Bayas', items.bayas);
  cnt('🥩', 'Carne cruda', sumObj(items.raw)); cnt('🍖', 'Carne cocida', sumObj(items.cooked));
}
function renderTab() {
  for (const t of ['inv', 'craft', 'food']) {
    document.getElementById('tab-' + t).style.display = t === packTab ? 'block' : 'none';
    document.querySelector('#ptabs [data-t="' + t + '"]').classList.toggle('on', t === packTab);
  }
  if (packTab === 'inv') renderInv(); else if (packTab === 'craft') renderCraft(); else renderPack();
}
function setPack(v, tab) {
  packOpen = v; menuOpen = v;
  packEl.style.display = v ? 'flex' : 'none';
  if (v) {
    if (tab) packTab = tab;
    mining = false;
    for (const k in keys) keys[k] = false;
    renderTab();
    if (document.pointerLockElement) document.exitPointerLock();
  } else if (!fallback) lockPointer();
}
document.querySelectorAll('#ptabs button').forEach((b) => b.addEventListener('click', () => { packTab = b.dataset.t; renderTab(); }));
document.getElementById('packclose').addEventListener('click', () => setPack(false));
document.getElementById('bPack').addEventListener('click', (e) => { e.stopPropagation(); if (!idle) setPack(!packOpen, 'inv'); });
let menuOpen = false;
const setMenu = (v) => setPack(v, 'craft');
/* ---------- Mapa (botón Mapa o tecla M) ---------- */
const mapEl = document.getElementById('map');
const mapC = document.getElementById('mapc');
const mctx = mapC.getContext('2d');
const MAP_PX = 260;
mapC.width = mapC.height = MAP_PX;
const terr = document.createElement('canvas');
terr.width = terr.height = MAP_PX;
const mapInfo = document.getElementById('mapinfo');
const ZOOMS = [1, 2, 4, 8];
let mapOpen = false, mapZ = 1, mapCX = 0, mapCZ = 0;
function mapColor(h) {
  if (h <= 11) return [227, 215, 154];
  if (h >= 36) return [240, 240, 240];
  if (h >= 29) return [138, 141, 145];
  const t = Math.max(0, Math.min(1, (h - 12) / 17));
  return [Math.round(98 - 30 * t), Math.round(176 - 50 * t), Math.round(67 - 20 * t)];
}
function renderTerrain() {
  const bpp = ZOOMS[mapZ];
  const t = terr.getContext('2d');
  const img = t.createImageData(MAP_PX, MAP_PX);
  for (let py = 0; py < MAP_PX; py++) for (let px = 0; px < MAP_PX; px++) {
    const wx = Math.floor(mapCX + (px - MAP_PX / 2) * bpp), wz = Math.floor(mapCZ + (py - MAP_PX / 2) * bpp);
    const col = mapColor(heightAt(wx, wz));
    const o = (py * MAP_PX + px) * 4;
    img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
  }
  t.putImageData(img, 0, 0);
}
function drawMap() {
  const bpp = ZOOMS[mapZ];
  const sx = (wx) => (wx - mapCX) / bpp + MAP_PX / 2, sz = (wz) => (wz - mapCZ) / bpp + MAP_PX / 2;
  mctx.drawImage(terr, 0, 0);
  const dot = (wx, wz, col, r) => { const x = sx(wx), y = sz(wz); if (x < 0 || y < 0 || x > MAP_PX || y > MAP_PX) return; mctx.fillStyle = col; mctx.beginPath(); mctx.arc(x, y, r, 0, 7); mctx.fill(); mctx.strokeStyle = '#000'; mctx.lineWidth = 1; mctx.stroke(); };
  dot(SPAWN[0], SPAWN[1], '#ffd666', 5);
  if (ship) dot(ship.x, ship.z, '#7fe9ff', 5);
  if (derpy) dot(derpy.x, derpy.z, '#ffb347', 5);
  if (car && !car.dead) { const x = sx(car.x), y = sz(car.z); if (x > 0 && y > 0 && x < MAP_PX && y < MAP_PX) { mctx.fillStyle = '#ff8a2a'; mctx.fillRect(x - 5, y - 5, 10, 10); mctx.strokeStyle = '#000'; mctx.strokeRect(x - 5, y - 5, 10, 10); } }
  for (const m of monsters) dot(m.x, m.z, '#3fd14a', 3);
  // jugador: flecha que mira hacia donde miras (arriba del mapa = norte)
  const px = sx(P.x), pz = sz(P.z), a = Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
  mctx.save(); mctx.translate(px, pz); mctx.rotate(a);
  mctx.fillStyle = '#e0303a'; mctx.strokeStyle = '#fff'; mctx.lineWidth = 2;
  mctx.beginPath(); mctx.moveTo(9, 0); mctx.lineTo(-6, 6); mctx.lineTo(-3, 0); mctx.lineTo(-6, -6); mctx.closePath(); mctx.fill(); mctx.stroke();
  mctx.restore();
  mapInfo.textContent = 'X ' + Math.round(P.x) + ' · Z ' + Math.round(P.z) + ' · 1 punto = ' + bpp + (bpp === 1 ? ' bloque' : ' bloques');
}
function setMap(v) {
  if (v === mapOpen) return;
  mapOpen = v;
  mapEl.style.display = v ? 'flex' : 'none';
  if (v) {
    menuOpen = true; mining = false;
    for (const k in keys) keys[k] = false;
    swingEnd();
    mapCX = P.x; mapCZ = P.z; renderTerrain(); drawMap();
    if (document.pointerLockElement) document.exitPointerLock();
  } else {
    menuOpen = false;
    if (!fallback) lockPointer();
  }
}
document.getElementById('mapclose').addEventListener('click', () => setMap(false));
document.getElementById('bMap').addEventListener('click', (e) => { e.stopPropagation(); setMap(!mapOpen); });
document.getElementById('mapin').addEventListener('click', () => { mapZ = Math.max(0, mapZ - 1); renderTerrain(); drawMap(); });
document.getElementById('mapout').addEventListener('click', () => { mapZ = Math.min(ZOOMS.length - 1, mapZ + 1); renderTerrain(); drawMap(); });

const mineBar = document.getElementById('mine');
const mineFill = mineBar.firstElementChild;
const overlay = document.getElementById('overlay');
const modeEl = document.getElementById('mode');
// Vistas: 0 = primera persona, 1 = tercera (de espalda), 2 = de frente (para ver la armadura)
let viewMode = 0;
const VIEW_NAMES = ['Primera persona', 'Tercera persona', 'De frente'];
function setView(m) {
  viewMode = ((m % 3) + 3) % 3;
  third = viewMode > 0;
  front = viewMode === 2;
  modeEl.textContent = VIEW_NAMES[viewMode];
}
const cycleView = () => setView(viewMode + 1);
const setThird = (v) => setView(v ? 1 : 0);
setView(0);
document.getElementById('bView').addEventListener('click', (e) => { e.stopPropagation(); cycleView(); });

function lockPointer() {
  try {
    const r = canvas.requestPointerLock();
    if (r && r.catch) r.catch(() => enterFallback());
  } catch (e) { enterFallback(); }
}
function enterFallback() {
  fallback = true;
  document.body.classList.add('fb');
  overlay.style.display = 'none';
  document.getElementById('fb').style.display = touchMode ? 'none' : 'block';
}
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === canvas;
  if (locked) { fallback = false; document.body.classList.remove('fb'); document.getElementById('fb').style.display = 'none'; }
  overlay.style.display = (locked || fallback || menuOpen) ? 'none' : 'flex';
});
document.addEventListener('pointerlockerror', enterFallback);
overlay.addEventListener('click', () => { if (touchMode || TV.on) { goFullscreen(); enterFallback(); } else lockPointer(); });
const active = () => (locked || fallback) && !menuOpen;

document.addEventListener('mousemove', (e) => {
  if (!locked) return;
  yaw -= e.movementX * 0.0022;
  pitch -= e.movementY * 0.0022;
  pitch = Math.max(-1.55, Math.min(1.55, pitch));
});
let mining = false;
canvas.addEventListener('mousedown', (e) => {
  if (!active()) return;
  if (e.button === 0) { mining = true; clickPending = true; startSwing(); }
  else if (e.button === 2) placeBlock();
});
addEventListener('mouseup', (e) => { if (e.button === 0) mining = false; });

/* ---------- Controles táctiles (celular) ---------- */
let touchMode = matchMedia('(pointer: coarse)').matches || matchMedia('(hover: none)').matches
  || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches) || location.hash === '#touch';
let touchReady = false;
function initTouch() {
  if (touchReady) return;
  touchReady = true; touchMode = true;
  document.body.classList.add('touch');
  const hold = (el, onDown, onUp) => {
    const down = (e) => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (_) { /* nada */ } el.classList.add('on'); onDown(); };
    const up = () => { el.classList.remove('on'); onUp(); };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
  };
  document.querySelectorAll('#dpad button').forEach((b) => hold(b, () => { keys[b.dataset.k] = true; }, () => { keys[b.dataset.k] = false; }));
  hold(document.getElementById('bJump'), () => { keys.Space = true; }, () => { keys.Space = false; });
  hold(document.getElementById('bBreak'), () => { if (!active()) return; mining = true; clickPending = true; startSwing(); }, () => { mining = false; });
  hold(document.getElementById('bPlace'), () => { if (active()) placeBlock(); }, () => {});
  // Arrastrar el dedo para mirar
  const pad = document.getElementById('lookpad');
  let lookId = null, lx = 0, ly = 0;
  pad.addEventListener('pointerdown', (e) => {
    if (lookId !== null) return;
    lookId = e.pointerId; lx = e.clientX; ly = e.clientY;
    try { pad.setPointerCapture(e.pointerId); } catch (_) { /* nada */ }
  });
  pad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookId || !active()) return;
    yaw -= (e.clientX - lx) * 0.006;
    pitch = Math.max(-1.55, Math.min(1.55, pitch - (e.clientY - ly) * 0.006));
    lx = e.clientX; ly = e.clientY;
  });
  const endLook = (e) => { if (e.pointerId === lookId) lookId = null; };
  pad.addEventListener('pointerup', endLook);
  pad.addEventListener('pointercancel', endLook);
}
if (touchMode) initTouch();
/* ---------- Control de consola (PlayStation / Xbox por Bluetooth) y modo tele ---------- */
const TV = { on: false, prev: [], k: {}, mining: false, q: false, rep: 0, focus: null, dirPrev: '' };
function setTv(on) {
  if (TV.on === on) return;
  TV.on = on;
  document.body.classList.toggle('tv', on);
  document.body.classList.toggle('pad', on);
  if (on) document.body.classList.remove('touch');
  const go = document.querySelector('#overlay .go'); if (go) go.textContent = on ? 'Aprieta \u2715 para jugar' : 'Clic para jugar';
}
if (/(^|[#&])tv\b/.test(location.hash)) setTv(true);
addEventListener('gamepadconnected', () => setTv(true));
// App Android (WebView): el control llega por un puente nativo, porque el WebView no siempre entrega el Gamepad API
let padInfo = { src: 'ninguno', id: '', raw: '' };
const nativePad = () => {
  if (!window.AndroidPad) return null;
  let st; try { st = JSON.parse(window.AndroidPad.state()); } catch (e) { return null; }
  if (!st.seen) return null;
  padInfo = { src: 'app', id: st.dev, raw: 'tecla ' + st.k };
  return { connected: true, buttons: st.b.map((v) => ({ pressed: !!v })), axes: st.a };
};
const getPad = () => {
  const n = nativePad();
  if (n) return n;
  const l = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const g of l) if (g && g.connected) { padInfo = { src: 'web', id: g.id, raw: g.mapping || 'sin mapeo' }; return g; }
  return null;
};
const padStat = document.createElement('div');
padStat.id = 'padstat';
document.body.appendChild(padStat);
function updatePadStat(g) {
  const show = TV.on && padContainer();
  padStat.style.display = show ? 'block' : 'none';
  if (!show) return;
  if (!g) { padStat.textContent = 'Control: no detectado' + (window.AndroidPad ? ' (app)' : ' (web)') + ' \u2014 aprieta cualquier bot\u00f3n'; return; }
  const on = []; g.buttons.forEach((x, i) => { if (x && x.pressed) on.push(i); });
  padStat.textContent = 'Control (' + padInfo.src + '): ' + (padInfo.id || '?') + ' \u00b7 ' + padInfo.raw + ' \u00b7 botones [' + on.join(',') + '] \u00b7 ejes ' + g.axes.slice(0, 4).map((v) => (+v).toFixed(1)).join(' ');
}
function padKey(code, v) { if (TV.k[code] !== v) { TV.k[code] = v; keys[code] = v; } }
function padReleaseAll() {
  for (const c in TV.k) if (TV.k[c]) { TV.k[c] = false; keys[c] = false; }
  if (TV.mining) { TV.mining = false; mining = false; }
  if (TV.q) { TV.q = false; secondaryUp(); }
}
function padContainer() {
  const shown = (el) => el && getComputedStyle(el).display !== 'none';
  if (shown(oskEl)) return oskEl;
  if (shown(profilesEl)) return profilesEl;
  if (shown(mpPanel)) return mpPanel;
  if (packOpen) return packEl;
  if (mapOpen) return mapEl;
  if (shown(overlay) && !(locked || fallback)) return overlay;
  return null;
}
function padCandidates(c) {
  const out = [];
  c.querySelectorAll('button:not(:disabled), .ucard, input').forEach((e) => {
    const r = e.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || getComputedStyle(e).visibility === 'hidden') return;
    out.push(e);
  });
  return out;
}
function padFocusMove(c, dir) {
  const list = padCandidates(c);
  if (!list.length) return;
  let cur = TV.focus && list.includes(TV.focus) ? TV.focus : null;
  if (!cur) { cur = list.slice().sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return (ra.top - rb.top) || (ra.left - rb.left); })[0]; }
  else if (dir) {
    const rc = cur.getBoundingClientRect(), cx = rc.left + rc.width / 2, cy = rc.top + rc.height / 2;
    let best = null, bs = Infinity;
    for (const e of list) {
      if (e === cur) continue;
      const r = e.getBoundingClientRect(), dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy;
      const main = dir === 'r' ? dx : dir === 'l' ? -dx : dir === 'd' ? dy : -dy;
      const cross = (dir === 'r' || dir === 'l') ? Math.abs(dy) : Math.abs(dx);
      if (main < 6) continue;
      const sc = main + cross * 2.2;
      if (sc < bs) { bs = sc; best = e; }
    }
    if (best) cur = best;
  }
  if (TV.focus && TV.focus !== cur) TV.focus.classList.remove('padfocus');
  TV.focus = cur; cur.classList.add('padfocus');
  try { cur.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (_) { /* nada */ }
}
function padActivate() {
  const e = TV.focus;
  if (!e || !document.body.contains(e)) return;
  if (e.tagName === 'INPUT') { openOsk(e); return; }
  e.click();
}
/* ---------- Teclado en pantalla (para escribir con el control) ---------- */
const oskEl = document.createElement('div');
oskEl.id = 'osk';
oskEl.innerHTML = '<div class="obox"><div class="otxt"></div><div class="okeys"></div></div>';
document.body.appendChild(oskEl);
let oskTarget = null, oskShift = true;
function oskRender() {
  const t = oskEl.querySelector('.otxt'); t.textContent = (oskTarget ? oskTarget.value : '') + '\u2502';
  oskEl.querySelectorAll('.okeys button[data-c]').forEach((b) => { const c = b.dataset.c; if (/[a-z]/i.test(c)) b.textContent = oskShift ? c.toUpperCase() : c.toLowerCase(); });
}
function oskType(c) {
  if (!oskTarget) return;
  const max = oskTarget.maxLength > 0 ? oskTarget.maxLength : 14;
  if (oskTarget.value.length >= max) return;
  oskTarget.value += /[a-z]/i.test(c) ? (oskShift ? c.toUpperCase() : c.toLowerCase()) : c;
  oskTarget.classList.remove('bad');
  if (oskShift && oskTarget.value.length === 1) oskShift = false;
  oskRender();
}
{
  const keys = oskEl.querySelector('.okeys');
  const mk = (label, fn, cls, c) => { const b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls; if (c) b.dataset.c = c; b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return b; };
  for (const row of ['1234567890', 'qwertyuiop', 'asdfghjkl\u00f1', 'zxcvbnm']) {
    const r = document.createElement('div'); r.className = 'orow';
    for (const c of row) r.appendChild(mk(c, () => oskType(c), '', c));
    keys.appendChild(r);
  }
  const r = document.createElement('div'); r.className = 'orow';
  r.append(mk('Aa', () => { oskShift = !oskShift; oskRender(); }, 'wide'), mk('Espacio', () => oskType(' '), 'wide'), mk('\u232b Borrar', () => { if (oskTarget) { oskTarget.value = oskTarget.value.slice(0, -1); oskRender(); } }, 'wide'), mk('\u2714 Listo', () => oskClose(), 'wide ok'));
  keys.appendChild(r);
}
function openOsk(inp) {
  oskTarget = inp; oskShift = !inp.value;
  oskEl.style.display = 'flex'; oskRender();
  TV.focus = null;
}
function oskClose() {
  oskEl.style.display = 'none';
  const t = oskTarget; oskTarget = null; TV.focus = null;
  if (t) {
    t.classList.remove('bad');
    const ok = t.closest('.ucard') && t.closest('.ucard').querySelector('.btns .act');
    if (ok && t.value) { TV.focus = ok; ok.classList.add('padfocus'); }
  }
}
function updatePad(dt) {
  const g = getPad();
  updatePadStat(g);
  if (g) voiceHold('pad', !!(g.buttons[17] && g.buttons[17].pressed));
  if (!g) { if (TV.on) padReleaseAll(); return; }
  if (!TV.on) setTv(true);
  const b = (i) => !!(g.buttons[i] && g.buttons[i].pressed);
  const edge = (i) => b(i) && !TV.prev[i];
  const rel = (i) => !b(i) && TV.prev[i];
  const dz = (v) => (Math.abs(v) < 0.2 ? 0 : v);
  const lx = dz(g.axes[0] || 0), ly = dz(g.axes[1] || 0), rx = dz(g.axes[2] || 0), ry = dz(g.axes[3] || 0);
  const cont = padContainer();
  if (cont) {
    // menús: cruceta o palanca izquierda mueven el foco; X (cruz) acepta; O (círculo) vuelve
    padReleaseAll();
    let dir = b(12) ? 'u' : b(13) ? 'd' : b(14) ? 'l' : b(15) ? 'r' : ly < -0.6 ? 'u' : ly > 0.6 ? 'd' : lx < -0.6 ? 'l' : lx > 0.6 ? 'r' : '';
    TV.rep -= dt;
    if (dir && (dir !== TV.dirPrev || TV.rep <= 0)) { padFocusMove(cont, dir); TV.rep = dir !== TV.dirPrev ? 0.35 : 0.14; }
    if (!dir) TV.rep = 0;
    TV.dirPrev = dir;
    if (cont !== overlay && (!TV.focus || !cont.contains(TV.focus))) padFocusMove(cont, '');
    if (cont === overlay) {
      // pausa / inicio: X o Options empiezan a jugar; con la cruceta se puede elegir un botón (cambiar usuario, multijugador)
      if (edge(0)) { if (TV.focus && cont.contains(TV.focus)) padActivate(); else overlay.click(); }
      else if (edge(9)) overlay.click();
      if (edge(1) && TV.focus) { TV.focus.classList.remove('padfocus'); TV.focus = null; }
    } else if (edge(0)) padActivate();
    if (cont === packEl) {
      const tabs = ['inv', 'craft', 'food'];
      if (edge(4)) { packTab = tabs[(tabs.indexOf(packTab) + 2) % 3]; renderTab(); TV.focus = null; }
      if (edge(5)) { packTab = tabs[(tabs.indexOf(packTab) + 1) % 3]; renderTab(); TV.focus = null; }
    }
    if (cont !== overlay && (edge(1) || edge(9))) {
      if (cont === packEl) setPack(false);
      else if (cont === mapEl) setMap(false);
      else if (cont === mpPanel) document.getElementById('mpClose').click();
      else if (cont === oskEl) oskClose();
    }
  } else {
    TV.dirPrev = ''; TV.rep = 0;
    if (TV.focus) { TV.focus.classList.remove('padfocus'); TV.focus = null; }
    if (active()) {
      padKey('KeyW', ly < -0.3); padKey('KeyS', ly > 0.3); padKey('KeyA', lx < -0.3); padKey('KeyD', lx > 0.3);
      padKey('Space', b(0)); padKey('ControlLeft', b(10));
      const cv = (v) => v * Math.abs(v);
      yaw -= cv(rx) * 3.2 * dt;
      pitch = Math.max(-1.55, Math.min(1.55, pitch - cv(ry) * 2.4 * dt));
      if (b(7) && !TV.mining) { TV.mining = true; mining = true; clickPending = true; startSwing(); }
      if (!b(7) && TV.mining) { TV.mining = false; mining = false; }
      if (edge(6)) placeBlock();
      if (edge(2)) { if (!actionPress()) usePower(); }
      if (b(3) && !TV.q) { TV.q = true; secondaryDown(); }
      if (!b(3) && TV.q) { TV.q = false; secondaryUp(); }
      if (edge(1)) eat();
      if (edge(4)) selectSlot(sel - 1);
      if (edge(5)) selectSlot(sel + 1);
      if (edge(11)) cycleView();
      if (edge(9) || edge(8)) pauseGame();
      if (edge(12)) setPack(true, 'inv');
      if (edge(14)) setPack(true, 'craft');
      if (edge(13)) setPack(true, 'food');
      if (edge(15)) setMap(true);
    } else padReleaseAll();
  }
  for (let i = 0; i < g.buttons.length; i++) TV.prev[i] = b(i);
  void rel;
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('wheel', (e) => { if (active()) selectSlot(sel + (e.deltaY > 0 ? 1 : -1)); }, { passive: true });
addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') return; // escribiendo el alias
  if (['Space', 'F5', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === 'F5' || e.code === 'KeyV') cycleView();
  if (e.code === 'KeyM' && (locked || fallback || mapOpen) && (!menuOpen || mapOpen)) { setMap(!mapOpen); return; }
  if ((e.code === 'KeyI' || e.code === 'KeyC' || e.code === 'KeyB') && !mapOpen && (locked || fallback || packOpen)) {
    const t = e.code === 'KeyI' ? 'inv' : e.code === 'KeyC' ? 'craft' : 'food';
    if (packOpen && packTab === t) setPack(false); else setPack(true, t);
    return;
  }
  if (menuOpen) return;
  if (e.code === 'KeyF') { P.fly = !P.fly; P.vy = 0; }
  if (e.code === 'KeyG') eat();
  if (e.code === 'KeyE') { if (!actionPress()) usePower(); }
  if (e.code === 'KeyQ') secondaryDown();
  if (e.code >= 'Digit1' && e.code <= 'Digit9') selectSlot(+e.code.slice(5) - 1);
});
addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === 'KeyQ') secondaryUp(); });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mining = false; swingEnd(); });

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  handCam.aspect = camera.aspect;
  handCam.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

/* ---------- Arranque ---------- */
let RD = 5;   // distancia de dibujo en chunks (se ajusta según el dispositivo)
let wcx = NaN, wcz = NaN, worldPending = true;
function updateWorld(budget) {
  const cx = Math.floor(P.x / CS), cz = Math.floor(P.z / CS);
  if (cx !== wcx || cz !== wcz) { wcx = cx; wcz = cz; worldPending = true; }
  if (!worldPending) return;
  const need = [];
  for (let dz = -RD; dz <= RD; dz++) for (let dx = -RD; dx <= RD; dx++) {
    const d2 = dx * dx + dz * dz;
    if (d2 > RD * RD + 1) continue;
    if (!chunkMeshes.has((cx + dx) + ',' + (cz + dz))) need.push([d2, cx + dx, cz + dz]);
  }
  need.sort((a, b) => a[0] - b[0]);
  const t0 = performance.now();
  let built = 0;
  for (const [, x, z] of need) {
    if (built > 0 && performance.now() - t0 > budget) break;
    rebuild(x, z); built++;
  }
  worldPending = built < need.length;
  // descargar lo lejano
  const lim = (RD + 1.5) * (RD + 1.5);
  for (const [key, m] of chunkMeshes) {
    const [x, z] = key.split(',').map(Number);
    if ((x - cx) * (x - cx) + (z - cz) * (z - cz) > lim) { scene.remove(m); m.geometry.dispose(); chunkMeshes.delete(key); }
  }
  const lim2 = (RD + 3.5) * (RD + 3.5);
  for (const key of chunks.keys()) {
    const [x, z] = key.split(',').map(Number);
    if ((x - cx) * (x - cx) + (z - cz) * (z - cz) > lim2) chunks.delete(key);
  }
  lcx = NaN;
}
function setRenderDistance(n) {
  RD = n;
  scene.fog.near = Math.max(20, n * CS * 0.5); scene.fog.far = n * CS - 2;
  worldPending = true;
}
setRenderDistance(touchMode ? 4 : 6);
placeAtSpawn();
for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) rebuild(Math.floor(P.x / CS) + dx, Math.floor(P.z / CS) + dz);
placeAtSpawn();

/* ---------- Bucle ---------- */
let mineKey = null, mineT = 0, lastWorldSave = 0;
let last = performance.now(), walkT = 0, fpsAcc = 0, fpsN = 0;
const fpsEl = document.getElementById('fps');
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) { fpsEl.textContent = Math.round(fpsN / fpsAcc) + ' FPS'; fpsAcc = 0; fpsN = 0; }

  if (idle) { yaw += dt * 0.12; pitch = -0.18; }
  if (fallback) {
    if (keys.ArrowLeft) yaw += 2 * dt;
    if (keys.ArrowRight) yaw -= 2 * dt;
    if (keys.ArrowUp) pitch = Math.min(1.55, pitch + 1.6 * dt);
    if (keys.ArrowDown) pitch = Math.max(-1.55, pitch - 1.6 * dt);
  }
  if (deadT > 0) { for (const k in keys) keys[k] = false; }
  if (!isFinite(P.x + P.y + P.z)) placeAtSpawn();
  else if (!P.fly && !flying && !ifly && !driving && !(thorFlyT > 0) && !rope && collides(P.x, P.y, P.z)) unstick();
  updatePad(dt);
  updateWorld(5);
  if (editsDirty && MP.role !== 'guest' && now - lastWorldSave > 3000) { saveEdits(); lastWorldSave = now; }
  let moving = false;
  const n = Math.max(1, Math.ceil(dt / 0.016));
  if (flying) { moving = true; if (active()) for (let i = 0; i < n; i++) flightStep(dt / n); }
  else if (driving) { moving = true; if (active()) { for (let i = 0; i < n; i++) carStep(dt / n); } yaw = car.yaw; pitch = -0.32; }
  else if (ifly || thorFlyT > 0) { if (active()) for (let i = 0; i < n; i++) moving = heroFlyStep(dt / n); }
  else if (rope) { moving = true; if (active()) for (let i = 0; i < n; i++) swingStep(dt / n); }
  else for (let i = 0; i < n; i++) moving = physics(dt / n);

  // Cámara
  const eye = [P.x, P.y + EYE, P.z];
  const d = lookDir();
  let cam = eye;
  if (third || driving) {
    const sg = front && !driving ? 1 : -1;            // de frente: la cámara va delante y mira hacia ti
    const maxD = driving ? 8 : flying ? 7 : front ? 3.4 : 4.2;
    let dist = maxD;
    for (let t = 0.3; t <= maxD; t += 0.1) {
      if (solid(Math.floor(eye[0] + sg * d[0] * t), Math.floor(eye[1] + sg * d[1] * t), Math.floor(eye[2] + sg * d[2] * t))) { dist = Math.max(0.3, t - 0.25); break; }
    }
    cam = [eye[0] + sg * d[0] * dist, eye[1] + sg * d[1] * dist, eye[2] + sg * d[2] * dist];
  }
  camera.position.set(cam[0], cam[1], cam[2]);
  if (front) camera.rotation.set(-pitch, yaw + Math.PI, 0); else camera.rotation.set(pitch, yaw, 0);

  // Modelo
  model.visible = third && !flying && !driving;
  if (third) {
    model.position.set(P.x, P.y, P.z);
    const hf = ifly || thorFlyT > 0;
    const tiltT = hf ? (thorFlyT > 0 ? -1.25 : (keys.KeyW ? -1.2 : -0.15)) : (rope ? -0.3 : 0);
    tiltS += (tiltT - tiltS) * Math.min(1, dt * 8);
    model.rotation.set(tiltS, yaw, 0);
    head.rotation.x = pitch * 0.6;
    if (moving && P.ground) walkT += dt * 9; else walkT *= 0.85;
    const sw = Math.sin(walkT) * 0.8;
    legL.rotation.x = sw; legR.rotation.x = -sw;
    armL.rotation.x = -sw; armR.rotation.x = sw - Math.sin(swing * Math.PI) * 1.6;
    if (hf) { armL.rotation.x = armR.rotation.x = tiltS * 2.4 - 0.3; legL.rotation.x = legR.rotation.x = 0; }
    else if (rope) { armR.rotation.x = -2.8; }
  }

  // Bloque apuntado
  target = active() && !flying && !driving ? raycast(eye, d, REACH, true) : null;
  hl.visible = !!target && !front;
  if (target) hl.position.set(target.pos[0] + 0.5, target.pos[1] + 0.5, target.pos[2] + 0.5);

  // Monstruos: apuntar y pegar (con cualquier herramienta o la mano)
  updateDay(dt);
  updateMonsters(dt);
  updateAnimals(dt);
  updateHunger(dt, moving);
  updateShip(dt, now);
  updateHero(dt, now);
  updateHunter(dt, now);
  updateMP(dt, now);
  updateCar(dt, now);
  if (mapOpen) drawMap();
  powerCd = Math.max(0, powerCd - dt);
  shieldT = Math.max(0, shieldT - dt);
  powerFill.style.width = (POWERS[curSkin].passive ? 0 : rayT > 0 ? (1 - rayT / RAY_TIME) * 100 : (powerCd / powerMax) * 100) + '%';
  powerEl.classList.toggle('ready', !POWERS[curSkin].passive && powerCd <= 0);
  if (curSkin === 'rojo') powerEl.querySelector('.nm').textContent = rayT > 0 ? 'Apagar rayo' : 'Rayo';
  if (beamT > 0) { beamT -= dt; if (beamT <= 0) { beamM.visible = false; beam2M.visible = false; } }
  shieldM.visible = shieldT > 0 && third;
  if (shieldM.visible) { shieldM.position.set(P.x, P.y + 0.9, P.z); shieldM.scale.set(0.9, 1.25, 0.9); shieldM.material.opacity = 0.2 + 0.08 * Math.sin(now / 90); }
  shieldFx.style.opacity = shieldT > 0 && !third ? String(shieldT < 0.8 ? shieldT / 0.8 : 1) : '0';
  invuln = Math.max(0, invuln - dt);
  if (deadT > 0) { deadT -= dt; if (deadT <= 0) respawn(); }
  else if (hp < MAX_HP && active() && food >= 3) { regenT += dt; if (regenT >= (food >= 8 ? 3 : 6)) { hp++; regenT = 0; updateHearts(); } }
  hurtT = Math.max(0, hurtT - dt);
  hurtEl.style.opacity = String(Math.min(1, hurtT * 1.6));
  let mHit = null, mDist = Infinity;
  if (active()) {
    for (const m of foes()) {
      const hw = m.hw || 0.4, hh = m.hh || MH;
      const t = rayBox(eye, d, [m.x - hw, m.y - (m.fly || m.swim ? 0.3 : 0), m.z - hw], [m.x + hw, m.y + hh, m.z + hw]);
      if (t !== null && t < HIT_REACH && t < mDist) { mDist = t; mHit = m; }
    }
    if (mHit && target && target.dist < mDist) mHit = null;
  }
  attackCd -= dt;
  if (mHit) {
    hl.visible = false;
    if ((mining || clickPending) && attackCd <= 0) { hitMonster(mHit, mHit.x - P.x, mHit.z - P.z); attackCd = 0.45; startSwing(); }
  }
  clickPending = false;
  for (const m of monsters) m.sp.visible = m.hp < m.max || m === mHit;
  bEat.style.display = active() && deadT <= 0 ? 'block' : 'none';
  const cpp = camera.position;
  wfxEl.style.opacity = get(Math.floor(cpp.x), Math.floor(cpp.y), Math.floor(cpp.z)) === 22 ? '1' : '0';

  // Herramienta en mano segun el bloque apuntado
  const stl = selTool();
  if (stl) held = stl;
  else if (target && !mHit) { const w = wantTool(get(target.pos[0], target.pos[1], target.pos[2])); if (w !== 'none') held = w; }
  handAxe.visible = axe3.visible = hasAxe && held === 'axe';
  handPick.visible = pick3.visible = hasPick && held === 'pick';
  let anyTool = handAxe.visible || handPick.visible;
  for (const k in tools3) { const v = owns(k) && held === k; tools3[k].visible = toolsH[k].visible = v; if (v) anyTool = true; }
  for (const k in weap3) weap3[k].visible = handW[k].visible = curSkin === k && !anyTool;
  updateFish(dt);

  // Romper manteniendo el clic
  let progress = 0;
  if (mining && target && !mHit && target.pos[1] > 0) {
    const key = target.pos.join(',');
    if (key !== mineKey) { mineKey = key; mineT = 0; }
    const id = get(target.pos[0], target.pos[1], target.pos[2]);
    if (needsPick(id) && !pickOn()) {
      flash(hasPick ? 'Elige el pico en la barra para romper ' + BLOCKS[id].name : 'Necesitas un pico para romper ' + BLOCKS[id].name);
      mineT = 0;
    } else {
      mineT += dt;
      progress = Math.min(1, mineT / breakTime(id));
      if (progress >= 1) { breakBlock(); mineKey = null; mineT = 0; progress = 0; }
    }
  } else { mineKey = null; mineT = 0; }
  crack.visible = progress > 0;
  if (progress > 0) {
    crack.position.set(target.pos[0] + 0.5, target.pos[1] + 0.5, target.pos[2] + 0.5);
    crack.material.opacity = 0.08 + progress * 0.5;
  }
  mineBar.style.display = progress > 0 ? 'block' : 'none';
  mineFill.style.width = (progress * 100) + '%';

  // Animación del golpe (mientras se mantiene, se repite)
  if (swing > 0) {
    swing += dt / 0.36;
    if (swing >= 1) swing = mining ? 0.0001 : 0;
  }
  if (moving && P.ground) bobT += dt * 8;
  const sv = Math.sin(swing * Math.PI);
  hand.position.set(0.5 + Math.sin(bobT * 0.5) * 0.012 - sv * 0.05, -0.43 + Math.abs(Math.sin(bobT * 0.5)) * 0.02 - sv * 0.06, -0.3 - sv * 0.12);
  hand.rotation.set(-0.15 - sv * 1.05, 0.12 + sv * 0.25, -0.1 + sv * 0.15);

  renderer.clear();
  renderer.render(scene, camera);
  if (!third && !flying && !driving) {
    renderer.clearDepth();
    renderer.render(handScene, handCam);
  }
}
requestAnimationFrame(frame);


/* ---------- Multijugador (sala con código, PeerJS) ---------- */
const MAX_PLAYERS = 4;
const remotes = new Map();     // id -> jugador remoto
const MP = { home: null, peer: null, role: 'none', code: '', conns: new Map(), status: '', myId: '', teleported: false, sendT: 0, bcastT: 0, timeout: 0 };
const mpPanel = document.getElementById('mpPanel');
const mpHud = document.getElementById('mpHud');
function mpOpts() {
  const m = /peerhost=([^:&]+):(\d+)/.exec(location.hash);
  return m ? { host: m[1], port: +m[2], path: '/', secure: false } : {};
}
function newRoomCode() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let c = ''; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
}
const vpos = (g) => [+g.position.x.toFixed(2), +g.position.y.toFixed(2), +g.position.z.toFixed(2), +g.rotation.y.toFixed(2)];
function myNetState() {
  const u = users[current];
  return {
    x: +P.x.toFixed(2), y: +P.y.toFixed(2), z: +P.z.toFixed(2),
    yaw: +yaw.toFixed(3), pitch: +pitch.toFixed(3),
    skin: curSkin, name: (u && u.name) || 'Jugador',
    fl: (ifly || thorFlyT > 0 || flying) ? 1 : 0,
    ride: (flying || driving) ? 1 : 0,
    hp,
    sh: ship ? vpos(ship.g) : 0,
    cr: car ? vpos(car.g) : 0,
    dp: derpy && derpy.g.visible ? vpos(derpy.g) : 0,
  };
}
/* avatar de otro jugador: mismo modelo cuadrado con la armadura que eligió */
function buildAvatar(key) {
  const k = SKINS[key] || SKINS.rojo;
  const g = new Group();
  const mk = (w, h, d, c, x, y, z, top, par) => {
    const geo = new BoxGeometry(w, h, d); if (top) geo.translate(0, -h / 2, 0);
    const m = new Mesh(geo, new MeshBasicMaterial({ color: c })); m.position.set(x, y, z); (par || g).add(m); return m;
  };
  mk(0.5, 0.5, 0.5, k.head, 0, 1.55, 0);
  mk(0.5, 0.14, 0.52, k.hair, 0, 1.78, 0);
  const ey = k.bigEyes ? [1.7, 1.9] : [1, 1];
  [-0.12, 0.12].forEach((x) => { const e = mk(0.08, 0.08, 0.02, k.eyes, x, 1.58, -0.255); e.scale.set(ey[0], ey[1], 1); });
  mk(0.5, 0.7, 0.28, k.torso, 0, 0.95, 0);
  const armL = mk(0.2, 0.7, 0.22, k.arm, -0.36, 1.3, 0, true);
  const armR = mk(0.2, 0.7, 0.22, k.arm, 0.36, 1.3, 0, true);
  const legL = mk(0.24, 0.6, 0.26, k.leg, -0.13, 0.6, 0, true);
  const legR = mk(0.24, 0.6, 0.26, k.leg, 0.13, 0.6, 0, true);
  mk(0.22, 0.2, 0.24, k.glove, 0, -0.6, 0, false, armL); mk(0.22, 0.2, 0.24, k.glove, 0, -0.6, 0, false, armR);
  mk(0.26, 0.2, 0.3, k.boot, 0, -0.5, 0, false, legL); mk(0.26, 0.2, 0.3, k.boot, 0, -0.5, 0, false, legR);
  if (k.plate) mk(0.4, 0.32, 0.02, k.plate, 0, 1.54, -0.2515);
  if (k.visor) mk(0.54, 0.11, 0.03, k.visor, 0, 1.59, -0.262);
  if (k.belt2) mk(0.52, 0.09, 0.3, k.belt2, 0, 0.66, 0);
  if (k.glow) mk(0.16, 0.16, 0.02, k.glow, 0, 1.1, -0.145);
  if (k.cape) mk(0.5, 0.95, 0.05, 0xc4282d, 0, 0.95, 0.17);
  if (k.belt) { mk(0.52, 0.09, 0.3, 0xc4282d, 0, 0.66, 0); mk(0.52, 0.09, 0.3, 0xf2f2f2, 0, 0.76, 0); }
  if (k.web) { mk(0.04, 0.5, 0.01, 0x2a0a0a, 0, 0.98, -0.145); mk(0.4, 0.04, 0.01, 0x2a0a0a, 0, 1.05, -0.145); }
  if (k.hb) { const h = mk(0.54, 0.95, 0.1, k.hair, 0, k.hb.y, 0.22); h.scale.y = k.hb.s; }
  if (k.pony) mk(0.16, 0.55, 0.16, k.hair, 0, 1.62, 0.33);
  if (k.weapon) { const w = makeWeapon(k.weapon); w.scale.setScalar(0.9); w.position.set(0, -0.72, -0.12); w.rotation.x = -1.2; armR.add(w); }
  return { g, armL, armR, legL, legR };
}
function makeTag(text) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
  const c = cv.getContext('2d');
  c.font = 'bold 30px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.lineWidth = 6; c.strokeStyle = 'rgba(0,0,0,.85)'; c.strokeText(text, 128, 32);
  c.fillStyle = '#fff'; c.fillText(text, 128, 32);
  const tex = new CanvasTexture(cv);
  const sp = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(2.8, 0.7, 1); sp.position.y = 2.5; sp.renderOrder = 10;
  return sp;
}
function applyRemote(id, st) {
  let r = remotes.get(id);
  if (!r || r.skin !== st.skin || r.name !== st.name) {
    const old = r;
    if (old) { scene.remove(old.av.g); disposeObj(old.av.g); }
    const av = buildAvatar(st.skin);
    const tag = makeTag(st.name + ' · ' + ((SKINS[st.skin] && SKINS[st.skin].short) || ''));
    av.g.add(tag);
    scene.add(av.g);
    r = { id, isRemote: true, hp: 10, max: 10, dead: false, pvpCd: 0, av, skin: st.skin, name: st.name, x: st.x, y: st.y, z: st.z, yaw: st.yaw, tx: st.x, ty: st.y, tz: st.z, tyaw: st.yaw, pitch: 0, fl: 0, walk: 0, seen: 0, speed: 0 };
    if (old) { r.x = old.x; r.y = old.y; r.z = old.z; r.yaw = old.yaw; }
    remotes.set(id, r);
  }
  r.tx = st.x; r.ty = st.y; r.tz = st.z; r.tyaw = st.yaw; r.pitch = st.pitch; r.fl = st.fl; r.seen = performance.now();
  r.raw = st; r.ride = st.ride; r.dead = st.hp !== undefined && st.hp <= 0;
}
function dropRemote(id) {
  const r = remotes.get(id); if (!r) return;
  scene.remove(r.av.g); disposeObj(r.av.g);
  for (const k of ['vShip', 'vCar', 'vDerpy']) if (r[k]) { scene.remove(r[k]); disposeObj(r[k]); }
  remotes.delete(id);
}
const RV = [['sh', 'vShip', () => makeShip()], ['cr', 'vCar', () => makeCar().g], ['dp', 'vDerpy', () => makeDerpy().g]];
function updateRemoteVehicles(r, k) {
  for (const [f, key, mk] of RV) {
    const v = r.raw && r.raw[f];
    if (!v) { if (r[key]) { scene.remove(r[key]); disposeObj(r[key]); r[key] = null; } continue; }
    let g = r[key];
    if (!g) { g = mk(); g.position.set(v[0], v[1], v[2]); g.rotation.y = v[3]; scene.add(g); r[key] = g; }
    g.position.x += (v[0] - g.position.x) * k; g.position.y += (v[1] - g.position.y) * k; g.position.z += (v[2] - g.position.z) * k;
    let dy = v[3] - g.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); g.rotation.y += dy * k;
  }
}
/* ---------- red: envío, bloques, combate ---------- */
function mpSendAll(msg, except) {
  for (const [id, c] of MP.conns) if (id !== except && c.open) c.send(msg);
}
function mpSendTo(id, msg) { const c = MP.conns.get(id); if (c && c.open) c.send(msg); }
function mpBlock(x, y, z, v) { if (MP.role === 'host' || MP.role === 'guest') mpSendAll({ t: 'b', x, y, z, v }); }
function mpSendWorld(conn) {
  let a = [], key = null;
  const flush = () => { if (a.length) conn.send({ t: 'e', k: key, a }); a = []; };
  for (const [k, e] of edits) {
    key = k; a = [];
    for (const i in e) { a.push(+i, e[i]); if (a.length >= 3000) { flush(); } }
    flush();
  }
  conn.send({ t: 'e', k: null, a: [] });
}
function mpWorldReset() {
  edits.clear(); chunks.clear(); lcx = NaN; lcz = NaN; lc = null;
  for (const m of chunkMeshes.values()) { scene.remove(m); m.geometry.dispose(); }
  chunkMeshes.clear(); worldPending = true;
}
function mpApplyEdits(key, a) {
  if (!key) return;
  const [cx, cz] = key.split(',').map(Number);
  let e = edits.get(key); if (!e) { e = {}; edits.set(key, e); }
  const c = chunks.get(key);
  for (let i = 0; i + 1 < a.length; i += 2) { e[a[i]] = a[i + 1]; if (c) c[a[i]] = a[i + 1]; }
  if (chunkMeshes.has(key)) rebuild(cx, cz);
  lcx = NaN;
}
function pvpHit(r, dx, dz, dmg) {
  if (r.pvpCd > performance.now()) return;
  r.pvpCd = performance.now() + 350; r.flash = 0.2;
  const msg = { t: 'pv', to: r.id, n: dmg, dx, dz };
  if (MP.role === 'host') mpSendTo(r.id, msg); else mpSendAll(msg);
}
let pvpInv = 0;
function takePvp(n, dx, dz) {
  if (performance.now() < pvpInv || deadT > 0) return;
  pvpInv = performance.now() + 350;
  const l = Math.hypot(dx, dz) || 1;
  P.ex += dx / l * 6; P.ez += dz / l * 6;
  damagePlayer(n);
}
function mpHandle(d, from) {
  const host = MP.role === 'host';
  if (d.t === 'b') {
    set(d.x, d.y, d.z, d.v); touchChunks(d.x, d.z);
    if (host) mpSendAll(d, from);
  } else if (d.t === 'hz' && host) {
    const m = monsters.find((z) => z.id === d.id);
    if (m) hitMonster(m, d.dx, d.dz, d.dmg, from);
  } else if (d.t === 'fz' && host) {
    const m = monsters.find((z) => z.id === d.id); if (m) { m.frozen = 4; m.flash = 0.15; }
  } else if (d.t === 'pv') {
    if (d.to === 'host' || d.to === MP.myId) takePvp(d.n, d.dx, d.dz);
    else if (host) mpSendTo(d.to, d);
  } else if (d.t === 'dmg') damagePlayer(d.n);
  else if (d.t === 'kill') addKill();
}
function mpCleanup() {
  const wasGuest = MP.role === 'guest';
  for (const c of MP.conns.values()) { try { c.close(); } catch (_) { /* nada */ } }
  MP.conns.clear();
  if (MP.peer) { try { MP.peer.destroy(); } catch (_) { /* nada */ } }
  MP.peer = null; MP.role = 'none'; MP.code = ''; MP.teleported = false;
  clearTimeout(MP.timeout);
  for (const id of [...remotes.keys()]) dropRemote(id);
  if (wasGuest) {
    for (const m of monsters.slice()) removeMonster(m);
    mpWorldReset(); loadEdits(); editsDirty = false;
    if (MP.home) { P.x = MP.home[0]; P.y = MP.home[1]; P.z = MP.home[2]; P.vx = P.vy = P.vz = 0; MP.home = null; }
  }
}
function mpSetStatus(t) { MP.status = t; mpRender(); }
function mpHost(tries) {
  mpCleanup();
  MP.code = newRoomCode(); MP.role = 'connecting';
  mpSetStatus('Creando sala…');
  const peer = new Peer('craftmundo-' + MP.code, mpOpts());
  MP.peer = peer;
  peer.on('open', () => { if (MP.peer !== peer) return; MP.role = 'host'; MP.myId = 'host'; mpSetStatus('Sala lista. Pasa el código a tus amigos.'); voiceStart(); });
  peer.on('connection', (conn) => {
    conn.on('open', () => {
      if (MP.conns.size >= MAX_PLAYERS - 1) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 400); return; }
      MP.conns.set(conn.peer, conn); mpRender();
      mpSendWorld(conn);
    });
    conn.on('data', (d) => { if (!d) return; if (d.t === 's' && d.s) applyRemote(conn.peer, d.s); else mpHandle(d, conn.peer); });
    conn.on('close', () => { MP.conns.delete(conn.peer); dropRemote(conn.peer); mpRender(); });
    conn.on('error', () => { MP.conns.delete(conn.peer); dropRemote(conn.peer); mpRender(); });
  });
  peer.on('error', (e) => {
    if (MP.peer !== peer) return;
    if (e.type === 'unavailable-id' && (tries || 0) < 5) { mpHost((tries || 0) + 1); return; }
    mpCleanup(); mpSetStatus('No se pudo crear la sala (' + (e.type || 'error') + '). Revisa tu conexión.');
  });
  peer.on('disconnected', () => { /* las conexiones ya abiertas siguen funcionando */ });
}
function mpJoin(code) {
  code = (code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 4) { mpSetStatus('Escribe el código de 4 letras'); return; }
  mpCleanup();
  MP.code = code; MP.role = 'connecting';
  mpSetStatus('Conectando a la sala ' + code + '…');
  const peer = new Peer(undefined, mpOpts());
  MP.peer = peer;
  peer.on('open', (id) => {
    if (MP.peer !== peer) return;
    MP.myId = id;
    const conn = peer.connect('craftmundo-' + code, { reliable: true });
    MP.timeout = setTimeout(() => { if (MP.role === 'connecting') { mpCleanup(); mpSetStatus('No se pudo conectar. Revisa el código y que estén con internet.'); } }, 14000);
    conn.on('open', () => {
      clearTimeout(MP.timeout);
      MP.role = 'guest'; MP.conns.set('host', conn);
      MP.home = [P.x, P.y, P.z];
      for (const m of monsters.slice()) removeMonster(m);
      mpWorldReset();
      mpSetStatus('Conectado a la sala ' + code);
      voiceStart();
    });
    conn.on('data', (d) => {
      if (!d) return;
      if (d.t === 'full') { mpCleanup(); mpSetStatus('La sala está llena (máximo ' + MAX_PLAYERS + ').'); return; }
      if (d.t === 'e') { mpApplyEdits(d.k, d.a); return; }
      if (d.t !== 'w') { mpHandle(d, 'host'); return; }
      if (d.t === 'w') {
        if (d.z) applyZombies(d.z);
        if (d.dn !== undefined) dayT = d.dn;
        const seen = new Set();
        for (const q of d.p) {
          if (q.id === MP.myId) continue;
          seen.add(q.id); applyRemote(q.id, q);
          if (q.id === 'host' && !MP.teleported) { MP.teleported = true; P.x = q.x + 1.5; P.y = q.y + 0.3; P.z = q.z; P.vx = P.vy = P.vz = 0; worldPending = true; }
        }
        for (const id of [...remotes.keys()]) if (!seen.has(id)) dropRemote(id);
      }
    });
    conn.on('close', () => { if (MP.role === 'guest') { mpCleanup(); mpSetStatus('La sala se cerró.'); } });
    conn.on('error', () => { if (MP.role === 'guest') { mpCleanup(); mpSetStatus('Se perdió la conexión.'); } });
  });
  peer.on('error', (e) => {
    if (MP.peer !== peer) return;
    mpCleanup();
    mpSetStatus(e.type === 'peer-unavailable' ? 'No existe la sala ' + code + '. Revisa el código.' : 'No se pudo conectar (' + (e.type || 'error') + ').');
  });
}
function mpLeave() { mpCleanup(); mpSetStatus('Saliste de la sala.'); }
function mpRender() {
  const body = document.getElementById('mpBody');
  if (!body) return;
  const inRoom = MP.role === 'host' || MP.role === 'guest';
  const n = 1 + remotes.size;
  body.innerHTML = '';
  const add = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; body.appendChild(e); return e; };
  if (inRoom) {
    add('div', 'mpcode', MP.code);
    add('div', 'mpst', (MP.role === 'host' ? 'Eres el anfitrión' : 'Conectado') + ' · ' + n + '/' + MAX_PLAYERS + ' jugadores');
    if (MP.role === 'host') add('div', 'mpst', 'Tus amigos tocan “Unirse” y escriben este código.');
    const b = add('button', 'gray', 'Salir de la sala'); b.addEventListener('click', mpLeave);
  } else {
    if (MP.status) add('div', 'mpst', MP.status);
    const b1 = add('button', '', 'Crear sala'); b1.addEventListener('click', () => mpHost(0));
    add('div', 'mpor', '— o —');
    const inp = add('input'); inp.id = 'mpCode'; inp.maxLength = 4; inp.placeholder = 'Código (4 letras)'; inp.autocapitalize = 'characters'; inp.autocomplete = 'off';
    const b2 = add('button', '', 'Unirse'); b2.addEventListener('click', () => mpJoin(inp.value));
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') mpJoin(inp.value); });
    if (MP.role === 'connecting') { b1.disabled = true; b2.disabled = true; }
  }
  mpHud.style.display = inRoom ? 'block' : 'none';
  bMic.style.display = inRoom && !TV.on ? 'block' : 'none';
  mpHud.textContent = '👥 Sala ' + MP.code + ' · ' + n + '/' + MAX_PLAYERS;
}
/* ---------- Voz: mantener para hablar (WebRTC con PeerJS) ---------- */
const V = { stream: null, track: null, ctx: null, ready: null, calls: new Map(), pending: new Set(), audio: new Map(), an: new Map(), speaking: new Set(), hold: {}, talking: false, hasMic: false, t: 0, tl: 0 };
const bMic = document.getElementById('bMic'), voiceHud = document.getElementById('voiceHud');
const inRoom = () => MP.role === 'host' || MP.role === 'guest';
function vCtx() { if (!V.ctx) V.ctx = new (window.AudioContext || window.webkitAudioContext)(); if (V.ctx.state === 'suspended') V.ctx.resume().catch(() => {}); return V.ctx; }
function vBeep(f) {
  try { const c = vCtx(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.value = 0.07; o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.09); } catch (_) { /* nada */ }
}
function voiceMic(retry) {
  if (V.ready && !retry) return V.ready;
  V.ready = (async () => {
    let track = null;
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false, voiceIsolation: false, channelCount: 1, sampleRate: 48000 } });
      track = st.getAudioTracks()[0]; V.hasMic = !!track;
    } catch (e) { V.hasMic = false; }
    if (!track) track = vCtx().createMediaStreamDestination().stream.getAudioTracks()[0];
    track.enabled = false;
    if (V.track && V.track !== track) { try { V.track.stop(); } catch (_) { /* nada */ } }
    V.track = track; V.stream = new MediaStream([track]);
    for (const c of V.calls.values()) { const pc = c.peerConnection; if (pc) for (const sn of pc.getSenders()) if (sn.track && sn.track.kind === 'audio') sn.replaceTrack(track).catch(() => {}); }
    if (V.talking && V.hasMic) track.enabled = true;
    return V.stream;
  })();
  return V.ready;
}
// Audio de mejor calidad: m\u00e1s bitrate y sin DTX (que corta las voces suaves o agudas)
function vSdp(sdp) {
  const m = /a=rtpmap:(\d+) opus\/48000/.exec(sdp);
  if (!m) return sdp;
  const pt = m[1], extra = 'maxaveragebitrate=96000;stereo=0;usedtx=0;useinbandfec=1;maxplaybackrate=48000';
  const re = new RegExp('a=fmtp:' + pt + ' ([^\\r\\n]*)');
  if (re.test(sdp)) return sdp.replace(re, (all, prm) => 'a=fmtp:' + pt + ' ' + prm.split(';').filter((x) => x && !/^(maxaveragebitrate|stereo|usedtx|useinbandfec|maxplaybackrate)=/.test(x)).concat(extra).join(';'));
  return sdp.replace(m[0], m[0] + '\r\na=fmtp:' + pt + ' ' + extra);
}
const V_OPTS = { sdpTransform: vSdp };
function vRid(peerId) { return peerId === 'craftmundo-' + MP.code ? 'host' : peerId; }
function vDrop(rid, call) {
  if (call && V.calls.get(rid) !== call) return;
  const c = V.calls.get(rid); V.calls.delete(rid); V.pending.delete(rid);
  if (c) { try { c.close(); } catch (_) { /* nada */ } }
  const a = V.audio.get(rid); if (a) { a.srcObject = null; V.audio.delete(rid); }
  V.an.delete(rid); V.speaking.delete(rid);
}
function vSetup(call) {
  const rid = vRid(call.peer);
  const old = V.calls.get(rid); if (old && old !== call) { V.calls.delete(rid); try { old.close(); } catch (_) { /* nada */ } }
  V.calls.set(rid, call); V.pending.delete(rid);
  call.on('stream', (rs) => {
    const a = new Audio(); a.srcObject = rs; a.autoplay = true; a.play().catch(() => {});
    V.audio.set(rid, a);
    try { const ctx = vCtx(), an = ctx.createAnalyser(); an.fftSize = 256; ctx.createMediaStreamSource(rs).connect(an); V.an.set(rid, { an, buf: new Uint8Array(an.fftSize) }); } catch (_) { /* nada */ }
  });
  call.on('close', () => vDrop(rid, call));
  call.on('error', () => vDrop(rid, call));
}
function voiceStart() {
  const peer = MP.peer;
  if (!peer || peer._voice) return;
  peer._voice = true;
  peer.on('call', async (call) => { const st = await voiceMic(); call.answer(st, V_OPTS); vSetup(call); });
  voiceMic();
  mpRender();
}
function voiceStop() {
  for (const rid of [...V.calls.keys()]) vDrop(rid);
  for (const rid of [...V.audio.keys()]) vDrop(rid);
  if (V.track) { try { V.track.stop(); } catch (_) { /* nada */ } }
  V.track = null; V.stream = null; V.ready = null; V.hold = {}; V.talking = false; V.pending.clear(); V.speaking.clear(); V.an.clear();
  bMic.classList.remove('on'); voiceHud.style.display = 'none';
}
function voiceHold(src, on) {
  on = !!on;
  if (!!V.hold[src] === on) return;
  V.hold[src] = on;
  const want = Object.values(V.hold).some(Boolean);
  if (want === V.talking) return;
  if (want && !inRoom()) { V.hold = {}; flash('Entra a una sala para hablar'); return; }
  V.talking = want;
  bMic.classList.toggle('on', want);
  vBeep(want ? 880 : 560);
  if (want) {
    voiceMic().then(() => {
      if (!V.hasMic) { V.talking = false; bMic.classList.remove('on'); flash('Sin micrófono o sin permiso'); voiceMic(true); return; }
      if (V.track) V.track.enabled = V.talking;
    });
  } else if (V.track) V.track.enabled = false;
}
function updateVoice(dt) {
  if (!inRoom()) { if (V.track || V.calls.size) voiceStop(); return; }
  V.t -= dt;
  if (V.t <= 0) {
    V.t = 1;
    const me = MP.role === 'host' ? 'craftmundo-' + MP.code : MP.myId;
    for (const id of remotes.keys()) {
      const pid = id === 'host' ? 'craftmundo-' + MP.code : id;
      if (V.calls.has(id) || V.pending.has(id) || !(me < pid)) continue;
      V.pending.add(id);
      voiceMic().then((st) => { if (MP.peer && remotes.has(id)) { const c = MP.peer.call(pid, st, V_OPTS); if (c) vSetup(c); else V.pending.delete(id); } else V.pending.delete(id); });
    }
    for (const id of [...V.calls.keys()]) if (!remotes.has(id)) vDrop(id);
  }
  V.tl -= dt;
  if (V.tl <= 0) {
    V.tl = 0.12;
    V.speaking.clear();
    for (const [id, o] of V.an) {
      o.an.getByteTimeDomainData(o.buf);
      let m = 0; for (let i = 0; i < o.buf.length; i++) m = Math.max(m, Math.abs(o.buf[i] - 128));
      if (m > 6) V.speaking.add(id);
    }
    const names = [];
    if (V.talking) names.push('Tú');
    for (const id of V.speaking) { const r = remotes.get(id); names.push(r ? r.name : 'Jugador'); }
    voiceHud.style.display = names.length ? 'block' : 'none';
    if (names.length) voiceHud.textContent = '🔊 ' + names.join(', ');
  }
}
bMic.style.display = 'none';
{
  const down = (e) => { e.preventDefault(); e.stopPropagation(); try { bMic.setPointerCapture(e.pointerId); } catch (_) { /* nada */ } voiceHold('btn', true); };
  const up = () => voiceHold('btn', false);
  bMic.addEventListener('pointerdown', down);
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => bMic.addEventListener(ev, up));
}
addEventListener('keydown', (e) => { if (e.code === 'KeyT' && !e.repeat && !(e.target && e.target.tagName === 'INPUT')) voiceHold('key', true); });
addEventListener('keyup', (e) => { if (e.code === 'KeyT') voiceHold('key', false); });
addEventListener('blur', () => { V.hold = {}; if (V.talking) { V.talking = false; bMic.classList.remove('on'); if (V.track) V.track.enabled = false; } });

function updateMP(dt, now) {
  updateVoice(dt);
  // enviar mi estado ~10 veces por segundo
  if (MP.role === 'guest' || MP.role === 'host') {
    MP.sendT -= dt;
    if (MP.sendT <= 0) {
      MP.sendT = 0.1;
      if (MP.role === 'guest') {
        const c = MP.conns.get('host');
        if (c && c.open) c.send({ t: 's', s: myNetState() });
      } else {
        // el anfitrión reparte a cada invitado el estado de todos los demás
        const all = [{ id: 'host', ...myNetState() }];
        for (const [id, r] of remotes) all.push({ id, ...(r.raw || {}) });
        const z = monsters.map((m) => [m.id, +m.x.toFixed(2), +m.y.toFixed(2), +m.z.toFixed(2), +(m.g.rotation.y).toFixed(2), m.hp, m.frozen > 0 ? 1 : 0, m.burn !== undefined && m.burn <= 0 ? 1 : 0]);
        for (const [id, c] of MP.conns) if (c.open) c.send({ t: 'w', p: all.filter((q) => q.id !== id), z, dn: +dayT.toFixed(1) });
      }
    }
    if (mpHud.textContent.indexOf(String(1 + remotes.size) + '/') < 0) mpRender();
  }
  // mover y animar los avatares remotos
  for (const [id, r] of remotes) {
    if (MP.role === 'host' && now - r.seen > 8000) { dropRemote(id); MP.conns.delete(id); mpRender(); continue; }
    const k = Math.min(1, dt * 12);
    const ox = r.x, oz = r.z;
    r.x += (r.tx - r.x) * k; r.y += (r.ty - r.y) * k; r.z += (r.tz - r.z) * k;
    let dyaw = r.tyaw - r.yaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    r.yaw += dyaw * k;
    const sp = Math.hypot(r.x - ox, r.z - oz) / Math.max(dt, 0.001);
    r.speed += (sp - r.speed) * Math.min(1, dt * 8);
    r.walk += dt * Math.min(r.speed, 8) * 2.2;
    const a = r.av;
    a.g.visible = !r.dead && !r.ride;
    updateRemoteVehicles(r, k);
    if (r.flash > 0) r.flash -= dt;
    a.g.position.set(r.x, r.y, r.z);
    a.g.rotation.set(0, r.yaw, 0, 'YXZ');
    if (r.fl) {
      a.g.rotation.x = -1.1;
      a.armL.rotation.x = a.armR.rotation.x = -2.9; a.legL.rotation.x = a.legR.rotation.x = 0;
    } else {
      const sw = r.speed > 0.5 ? Math.sin(r.walk) * 0.8 : 0;
      a.legL.rotation.x = sw; a.legR.rotation.x = -sw; a.armL.rotation.x = -sw; a.armR.rotation.x = sw;
    }
  }
}
document.getElementById('mpBtn').addEventListener('click', (e) => { e.stopPropagation(); mpPanel.style.display = 'flex'; mpRender(); });
document.getElementById('mpClose').addEventListener('click', () => { mpPanel.style.display = 'none'; });
mpRender();

/* ---------- Usuarios (se guardan en este dispositivo) ---------- */
const LS_KEY = 'craftmundo.users.v1';
const COLORS = [0x3b82c4, 0xd14b43, 0x3fa34d, 0xe5b92e, 0x8a5cc7, 0xe8802f];
const hexCss = (c) => '#' + c.toString(16).padStart(6, '0');
const num = (v) => Math.max(0, Math.floor(Number(v) || 0));
let storageOk = true, memUsers = null;
function loadUsers() {
  try {
    const r = localStorage.getItem(LS_KEY);
    const a = r ? JSON.parse(r) : null;
    if (Array.isArray(a) && a.length === 3) return a;
  } catch (e) { storageOk = false; }
  return memUsers || [null, null, null];
}
let users = loadUsers();
function saveUsers() {
  memUsers = users;
  try { localStorage.setItem(LS_KEY, JSON.stringify(users)); storageOk = true; } catch (e) { storageOk = false; }
}
let current = -1, creating = -1, editing = -1, confirmDel = -1, newSkin = SKIN_KEYS[0], idle = true;
const profilesEl = document.getElementById('profiles');
const cardsEl = document.getElementById('cards');
const noteEl = document.getElementById('pnote');
const helloEl = document.getElementById('hello');

function skinGradient(k) {
  const x = SKINS[k];
  return 'linear-gradient(' + hexCss(x.head) + ' 0 26%, ' + hexCss(x.torso) + ' 26% 66%, ' + hexCss(x.leg) + ' 66% 100%)';
}
function applyProfile(u) {
  for (const id of HOTBAR) inv[id] = num(u.inv && u.inv[id]);
  items.palo = num(u.palo); items.manzana = num(u.manzana); items.bayas = num(u.bayas);
  items.raw = {}; items.cooked = {};
  for (const k in MEAT) { items.raw[k] = num(u.raw && u.raw[k]); items.cooked[k] = num(u.cooked && u.cooked[k]); }
  items.raw.carne += num(u.cruda); items.cooked.carne += num(u.cocida); cook = null;
  food = u.food === undefined ? MAX_FOOD : Math.max(0, Math.min(MAX_FOOD, Number(u.food) || 0)); foodShown = -1; renderFood();
  hasAxe = !!u.hasAxe; hasPick = !!u.hasPick; hasSwordW = !!u.hasSwordW; hasSwordS = !!u.hasSwordS; hasRod = !!u.hasRod; items.antorcha = num(u.antorcha);
  held = hasPick ? 'pick' : hasAxe ? 'axe' : 'none';
  fish = null; bobber.visible = false;
  rebuildBar();
  applySkin(SKINS[u.skin] ? u.skin : SKIN_KEYS[0]);
  hp = num(u.hp) > 0 ? Math.min(MAX_HP, num(u.hp)) : MAX_HP;
  regenT = 0; deadT = 0; invuln = 1; deadEl.style.display = 'none';
  if (Number.isFinite(u.px) && Number.isFinite(u.py) && Number.isFinite(u.pz)) { P.x = u.px; P.y = u.py + 0.05; P.z = u.pz; P.vx = P.vy = P.vz = 0; }
  else placeAtSpawn();
  worldPending = true;
  updateHearts();
  updateItems();
  selectSlot(num(u.sel));
}
function saveCurrent() {
  if (current < 0 || !users[current]) return;
  const u = users[current];
  u.inv = {}; for (const id of HOTBAR) u.inv[id] = inv[id];
  u.hp = hp;
  u.palo = items.palo; u.raw = items.raw; u.cooked = items.cooked; u.manzana = items.manzana; u.bayas = items.bayas; u.food = +food.toFixed(2); u.hasAxe = hasAxe; u.hasPick = hasPick; u.hasSwordW = hasSwordW; u.hasSwordS = hasSwordS; u.hasRod = hasRod; u.antorcha = items.antorcha; u.sel = sel;
  if (MP.role !== 'guest') { u.px = P.x; u.py = P.y; u.pz = P.z; }
  u.updated = Date.now();
  saveUsers();
  saveEdits();
}
function summary(u) {
  const bits = [];
  if (u.hasPick) bits.push('Pico ✔');
  if (u.hasAxe) bits.push('Hacha ✔');
  const total = HOTBAR.reduce((a, id) => a + num(u.inv && u.inv[id]), 0) + num(u.palo);
  if (total > 0) bits.push(total + ' items');
  return bits.length ? bits.join(' · ') : 'Recién empieza';
}
function selectUser(i) {
  if (touchMode) goFullscreen();
  current = i;
  applyProfile(users[i]);
  profilesEl.style.display = 'none';
  idle = false;
  pitch = -0.1;
  helloEl.textContent = 'Hola, ' + users[i].name;
  overlay.style.display = 'flex';
}
function switchUser() {
  saveCurrent();
  current = -1; idle = true; creating = -1; editing = -1; confirmDel = -1;
  mining = false;
  for (const k in keys) keys[k] = false;
  fallback = false; document.body.classList.remove('fb');
  if (document.pointerLockElement) document.exitPointerLock();
  overlay.style.display = 'none';
  profilesEl.style.display = 'flex';
  renderProfiles();
}
function pauseGame() {
  saveCurrent();
  mining = false;
  for (const k in keys) keys[k] = false;
  fallback = false; document.body.classList.remove('fb');
  if (document.pointerLockElement) document.exitPointerLock();
  overlay.style.display = 'flex';
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function renderProfiles() {
  cardsEl.innerHTML = '';
  let focusInput = null;
  users.forEach((u, i) => {
    const card = el('div', 'ucard' + (u ? '' : ' empty') + ((creating === i || editing === i) ? ' editing' : ''));
    if ((!u && creating === i) || (u && editing === i)) {
      const isEdit = !!u;
      card.classList.remove('empty');
      let skinSel = isEdit ? (SKINS[u.skin] ? u.skin : SKIN_KEYS[0]) : newSkin;
      const inp = el('input');
      inp.type = 'text'; inp.maxLength = 14; inp.placeholder = 'Tu alias'; inp.autocomplete = 'off';
      if (isEdit) inp.value = u.name;
      const cols = el('div', 'cols');
      const skName = el('div', 'sm', SKINS[skinSel].name);
      SKIN_KEYS.forEach((k) => {
        const sw = el('div', 'sw');
        const b = el('button', k === skinSel ? 'sel' : '');
        b.style.background = skinGradient(k);
        b.title = SKINS[k].name;
        const lbl = el('span', 'lbl', SKINS[k].short);
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          skinSel = k; if (!isEdit) newSkin = k;
          skName.textContent = SKINS[k].name;
          cols.querySelectorAll('button').forEach((x) => x.classList.remove('sel'));
          b.classList.add('sel');
        });
        sw.append(b, lbl);
        cols.appendChild(sw);
      });
      const ok = () => {
        const name = inp.value.trim().slice(0, 14);
        if (!name) { inp.classList.add('bad'); if (TV.on) openOsk(inp); else inp.focus(); return; }
        if (isEdit) {
          u.name = name; u.skin = skinSel; u.updated = Date.now();
          saveUsers();
          editing = -1;
          renderProfiles();
        } else {
          users[i] = { name, skin: skinSel, hp: MAX_HP, inv: {}, palo: 0, hasAxe: false, hasPick: false, sel: 0, updated: Date.now() };
          saveUsers();
          creating = -1;
          selectUser(i);
        }
      };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
      const btns = el('div', 'btns');
      const bOk = el('button', 'act', isEdit ? 'Guardar' : 'Crear');
      bOk.addEventListener('click', (e) => { e.stopPropagation(); ok(); });
      const bNo = el('button', 'act gray', 'Cancelar');
      bNo.addEventListener('click', (e) => { e.stopPropagation(); creating = -1; editing = -1; renderProfiles(); });
      btns.append(bOk, bNo);
      card.append(el('div', 'sm', isEdit ? 'Editar usuario' : 'Nuevo usuario'), inp, cols, skName, btns);
      focusInput = inp;
    } else if (!u) {
      card.append(el('div', 'plus', '+'), el('div', 'nm', 'Nuevo usuario'));
      card.addEventListener('click', () => { creating = i; editing = -1; confirmDel = -1; newSkin = SKIN_KEYS[i % SKIN_KEYS.length]; renderProfiles(); });
    } else if (confirmDel === i) {
      card.append(el('div', 'nm', '¿Borrar a ' + u.name + '?'), el('div', 'sm', 'Se pierde su progreso'));
      const btns = el('div', 'btns');
      const yes = el('button', 'act red', 'Sí, borrar');
      yes.addEventListener('click', (e) => { e.stopPropagation(); users[i] = null; saveUsers(); confirmDel = -1; renderProfiles(); });
      const no = el('button', 'act gray', 'No');
      no.addEventListener('click', (e) => { e.stopPropagation(); confirmDel = -1; renderProfiles(); });
      btns.append(yes, no);
      card.appendChild(btns);
    } else {
      const av = el('div', 'av'); av.style.background = skinGradient(SKINS[u.skin] ? u.skin : SKIN_KEYS[0]);
      const links = el('div', 'links');
      const edit = el('button', 'edit', 'Editar');
      edit.addEventListener('click', (e) => { e.stopPropagation(); editing = i; creating = -1; confirmDel = -1; renderProfiles(); });
      const del = el('button', 'del', 'Borrar');
      del.addEventListener('click', (e) => { e.stopPropagation(); confirmDel = i; creating = -1; editing = -1; renderProfiles(); });
      links.append(edit, del);
      card.append(av, el('div', 'nm', u.name), el('div', 'hero', SKINS[SKINS[u.skin] ? u.skin : SKIN_KEYS[0]].short), el('div', 'sm', summary(u)), links);
      card.addEventListener('click', () => selectUser(i));
    }
    cardsEl.appendChild(card);
  });
  noteEl.textContent = storageOk ? 'Tu progreso se guarda solo en este dispositivo.' : 'Este navegador no permite guardar: el progreso se perderá al cerrar la página.';
  if (focusInput) setTimeout(() => { if (TV.on) { if (!focusInput.value) openOsk(focusInput); } else focusInput.focus(); }, 30);
}
document.getElementById('goSpawn').addEventListener('click', (e) => {
  e.stopPropagation();
  placeAtSpawn();
  const b = e.currentTarget; b.textContent = '\u00a1Listo! Toca Jugar'; setTimeout(() => { b.textContent = 'Volver al inicio'; }, 2000);
});
document.getElementById('switchUser').addEventListener('click', (e) => { e.stopPropagation(); switchUser(); });
document.getElementById('bMenu').addEventListener('click', (e) => { e.stopPropagation(); pauseGame(); });
setInterval(saveCurrent, 5000);
addEventListener('pagehide', saveCurrent);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveCurrent(); });
renderProfiles();


/* ---------- Pantalla completa, instalar como app y girar el teléfono ---------- */
const standalone = matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const fsOK = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
function lockLandscape() {
  try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* nada */ }
}
function goFullscreen() {
  if (standalone || !fsOK || document.fullscreenElement || document.webkitFullscreenElement) return;
  const d = document.documentElement;
  try {
    const r = (d.requestFullscreen || d.webkitRequestFullscreen).call(d, { navigationUI: 'hide' });
    if (r && r.then) r.then(lockLandscape).catch(() => {}); else lockLandscape();
  } catch (e) { /* nada */ }
}
function toggleFullscreen() {
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) { /* nada */ }
  } else goFullscreen();
}
const bFull = document.getElementById('bFull');
bFull.addEventListener('click', (e) => { e.stopPropagation(); toggleFullscreen(); });
const showFs = () => { if (touchMode && fsOK && !standalone) bFull.style.display = 'block'; };
showFs();
// Si el navegador no avisó que es táctil, se activa al primer toque
addEventListener('touchstart', () => { initTouch(); showFs(); }, { passive: true, once: true });
// Instalar como app: Android (Chrome) ofrece el aviso; en iPhone se explica a mano.
const installBtn = document.getElementById('installBtn');
let installEvt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; installBtn.style.display = 'inline-block'; });
addEventListener('appinstalled', () => { installBtn.style.display = 'none'; });
installBtn.addEventListener('click', async () => {
  if (!installEvt) return;
  installEvt.prompt();
  try { await installEvt.userChoice; } catch (e) { /* nada */ }
  installEvt = null; installBtn.style.display = 'none';
});
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (touchMode && isIOS && !standalone) {
  document.getElementById('iostip').style.display = 'block';
}
if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Útil para pruebas
window.__game = { V, voiceHold, rebuildBar, get bar() { return bar; }, get fish() { return fish; }, castRod, placeTorch, lightNear, selTool, TV, setTv, padContainer, pickups, setPack, renderPack, eatItem, startCook, get cook() { return cook; }, animals, makeAnimal, spawnAnimal, eat, get food() { return food; }, set food(v) { food = v; }, firePos, nearFire, mpBlock, get dayT() { return dayT; }, set dayT(v) { dayT = v; }, isNight, DAY_LEN, NIGHT_LEN, MP, remotes, mpHost, mpJoin, mpLeave, get derpy() { return derpy; }, spawnDerpy, get knives() { return knives; }, get car() { return car; }, get driving() { return driving; }, get carKills() { return carKills; }, spawnCar, boardCar, exitCar, carNear, actionPress, setMap, get mapOpen() { return mapOpen; }, get ifly() { return ifly; }, get ironEnergy() { return ironEnergy; }, get rope() { return rope; }, get ham() { return ham; }, get thorFlyT() { return thorFlyT; }, secondaryDown, secondaryUp, get kills() { return kills; }, get ship() { return ship; }, get flying() { return flying; }, get flyT() { return flyT; }, boardShip, shipNear, spawnShip, hitMonster, usePower, applySkin, saveEdits, edits, chunkMeshes, chunks, heightAt, SPAWN, get RD() { return RD; }, get shieldT() { return shieldT; }, get powerCd() { return powerCd; }, placeAtSpawn, unstick, damagePlayer, get hp() { return hp; }, get deadT() { return deadT; }, saveCurrent, get current() { return current; }, get users() { return users; }, switchUser, set, P, monsters, spawnMonster, get held() { return held; }, get hasPick() { return hasPick; }, items, get hasAxe() { return hasAxe; }, breakTime, get yaw() { return yaw; }, set yaw(v) { yaw = v; }, set pitch(v) { pitch = v; }, setThird, setView, get viewMode() { return viewMode; }, keys, get target() { return target; }, enterFallback, breakBlock, placeBlock, get: get, inv, setSel: (i) => selectSlot(i) };
