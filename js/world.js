// ============================================================================
//  KUIS BALAP – Dunia 3D (Three.js)
//  Dipakai bersama oleh halaman pemain (index.html) dan guru (admin.html).
//  Hemat untuk laptop/Chromebook sekolah:
//    • Dekorasi statis digabung jadi 1–3 mesh (vertex color).
//    • Robot/kendaraan 100 pemain digambar dengan InstancedMesh (±15 draw call).
// ============================================================================
import * as THREE from 'three';

export const COLORS = ['#3b82f6', '#ef4444', '#22c55e', '#a855f7', '#f59e0b', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16', '#06b6d4', '#e11d48'];
export const EMOTES = ['👋', '👍', '😄', '🤔', '🎉', '❤️', '😮', '🙏'];
export const MODE_INFO = {
  mobil: { label: 'Balap Mobil', icon: '🏎️', L: 900, amp: 18, wave: 300, lanes: 10, laneW: 2.7, row: 5, vmax: 42, y: 0 },
  perahu: { label: 'Lomba Speedboat', icon: '🚤', L: 700, amp: 14, wave: 350, lanes: 10, laneW: 3.0, row: 5.5, vmax: 32, y: 0 },
  pesawat: { label: 'Kuis Pesawat', icon: '✈️', L: 1000, amp: 20, wave: 420, lanes: 8, laneW: 3.8, row: 7, vmax: 48, y: 15 },
  lari: { label: 'Lomba Lari', icon: '🏃', L: 500, amp: 0, wave: 1, lanes: 10, laneW: 2.1, row: 2.6, vmax: 20, y: 0 },
};

// ---------------------------------------------------------------- kota ------
export const CITY = {
  pitch: 32, block: 24, road: 8, half: 68, island: 100, bound: 94,
  blocks: [-48, -16, 16, 48],
  spawn: { x: 0, z: 12 },
};
export function groundY(x, z) {
  for (const bx of CITY.blocks) if (Math.abs(x - bx) < 12.4) for (const bz of CITY.blocks) if (Math.abs(z - bz) < 12.4) return 0.32;
  if (Math.abs(x) > CITY.half + 2 || Math.abs(z) > CITY.half + 2) return 0.05;
  return 0.07;
}
// Gedung belajar G1..G5 : blok, arah pintu
export const LEARN = [
  { bx: -16, bz: -16, dx: 1, dz: 0, kind: 'library' },
  { bx: 16, bz: -48, dx: 0, dz: 1, kind: 'lab' },
  { bx: 48, bz: 16, dx: -1, dz: 0, kind: 'museum' },
  { bx: -16, bz: 48, dx: 0, dz: -1, kind: 'tower' },
  { bx: -48, bz: -48, dx: 0, dz: 1, kind: 'art' },
].map((b, i) => ({ ...b, i, door: { x: b.bx + b.dx * 9, z: b.bz + b.dz * 9 } }));
export const DEFAULT_BUILDING_NAMES = ['Perpustakaan Pusat', 'Laboratorium Sains', 'Museum Sejarah', 'Menara Teknologi', 'Balai Seni'];

export function locationName(x, z, names = DEFAULT_BUILDING_NAMES) {
  for (const b of LEARN) if (Math.hypot(x - b.door.x, z - b.door.z) < 5) return `G${b.i + 1} ${names[b.i] || ''}`;
  if (Math.hypot(x, z) < 9) return 'Plaza Metropolis';
  const onRoad = v => Math.abs(((v % 32) + 32 + 16) % 32 - 16) < 4;
  if (Math.abs(x) > CITY.half || Math.abs(z) > CITY.half) return 'Pantai';
  if (onRoad(x) || onRoad(z)) return 'Jalan Raya';
  return 'Taman Kota';
}

// ------------------------------------------------------------ helpers -------
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
const rand = (a, b) => a + Math.random() * (b - a);
let seed = 7;
const srand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const srange = (a, b) => a + srand() * (b - a);
const angLerp = (a, b, t) => { let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return a + d * t; };

function mat4(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}

/** Penggabung geometri statis → 1 mesh dengan warna per-vertex. */
class Merger {
  constructor() { this.items = []; this.count = 0; }
  add(geo, color, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(matrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    this.items.push({ g, color: new THREE.Color(color) });
    this.count += g.attributes.position.count;
    return this;
  }
  box(w, h, d, color, x, y, z, ry = 0) { return this.add(G.box(w, h, d), color, mat4(x, y, z, 0, ry, 0)); }
  build(materialOpts = {}) {
    const pos = new Float32Array(this.count * 3), nor = new Float32Array(this.count * 3), col = new Float32Array(this.count * 3);
    let o = 0;
    for (const { g, color } of this.items) {
      const p = g.attributes.position.array, n = g.attributes.normal.array;
      pos.set(p, o * 3); nor.set(n, o * 3);
      for (let i = 0; i < g.attributes.position.count; i++) { col[(o + i) * 3] = color.r; col[(o + i) * 3 + 1] = color.g; col[(o + i) * 3 + 2] = color.b; }
      o += g.attributes.position.count;
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, ...materialOpts }));
    this.items = []; this.count = 0;
    return mesh;
  }
}

// Geometri dasar (di-cache)
const G = {
  _c: new Map(),
  get(key, fn) { if (!this._c.has(key)) this._c.set(key, fn()); return this._c.get(key); },
  box(w, h, d) { return this.get(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)); },
  cyl(rt, rb, h, s = 10) { return this.get(`c${rt},${rb},${h},${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s)); },
  ico(r, d = 0) { return this.get(`i${r},${d}`, () => new THREE.IcosahedronGeometry(r, d)); },
  cone(r, h, s = 6) { return this.get(`k${r},${h},${s}`, () => new THREE.ConeGeometry(r, h, s)); },
  sph(r, w = 10, h = 8) { return this.get(`s${r},${w},${h}`, () => new THREE.SphereGeometry(r, w, h)); },
};

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function signTexture(text, { bg = '#1c2a6b', fg = '#ffffff', sub = '', w = 1024, h = 256, border = '#ffd84d' } = {}) {
  return canvasTex(w, h, (g) => {
    roundRect(g, 8, 8, w - 16, h - 16, 48); g.fillStyle = bg; g.fill();
    g.lineWidth = 12; g.strokeStyle = border; g.stroke();
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `800 ${sub ? 86 : 110}px system-ui, Segoe UI, sans-serif`;
    g.fillText(text, w / 2, sub ? h * 0.4 : h / 2, w - 60);
    if (sub) { g.font = '600 58px system-ui, Segoe UI, sans-serif'; g.globalAlpha = 0.9; g.fillText(sub, w / 2, h * 0.76, w - 60); }
  });
}
function makeSprite(tex, sx, sy, fixed = false) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, sizeAttenuation: !fixed }));
  s.scale.set(sx, sy, 1);
  return s;
}
function bannerMesh(text, w, h, opts) {
  const tex = signTexture(text, opts);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  return m;
}

// ======================================================= RIG (robot dll) ====
//  part: {g, c:'#hex'|'team'|'teamD'|'eye', p:[x,y,z], piv?:[x,y,z], k?:animKey, basic?}
function robot({ x = 0, y = 0, z = 0, s = 1, legs = true, seated = false } = {}) {
  // Jika ada pivot, p relatif terhadap pivot; jika tidak, p relatif terhadap titik robot.
  const P = (g, c, p, o = {}) => ({
    g, c, k: o.k, basic: o.basic, sc: s,
    p: o.piv ? [p[0] * s, p[1] * s, p[2] * s] : [x + p[0] * s, y + p[1] * s, z + p[2] * s],
    piv: o.piv ? [x + o.piv[0] * s, y + o.piv[1] * s, z + o.piv[2] * s] : null,
  });
  const HP = [0, 1.32, 0];
  const W = '#eef2f8', D = '#273046';
  const parts = [];
  if (legs) {
    parts.push(
      P(G.box(0.24, 0.5, 0.26), W, [0, -0.25, 0], { piv: [-0.16, 0.62, 0], k: 'legL' }),
      P(G.box(0.24, 0.5, 0.26), W, [0, -0.25, 0], { piv: [0.16, 0.62, 0], k: 'legR' }),
      P(G.box(0.28, 0.14, 0.34), D, [0, -0.54, 0.03], { piv: [-0.16, 0.62, 0], k: 'legL' }),
      P(G.box(0.28, 0.14, 0.34), D, [0, -0.54, 0.03], { piv: [0.16, 0.62, 0], k: 'legR' }),
      P(G.box(0.52, 0.18, 0.32), D, [0, 0.64, 0]),
    );
  }
  const armK = seated ? 'armDrive' : 'arm';
  parts.push(
    P(G.box(0.64, 0.56, 0.42), 'team', [0, 0.99, 0]),
    P(G.box(0.36, 0.26, 0.05), D, [0, 1.0, 0.22]),
    P(G.box(0.16, 0.48, 0.18), W, [0, -0.22, 0], { piv: [-0.42, 1.2, 0], k: armK + 'L' }),
    P(G.box(0.16, 0.48, 0.18), W, [0, -0.22, 0], { piv: [0.42, 1.2, 0], k: armK + 'R' }),
    P(G.box(0.2, 0.15, 0.22), 'team', [0, -0.5, 0], { piv: [-0.42, 1.2, 0], k: armK + 'L' }),
    P(G.box(0.2, 0.15, 0.22), 'team', [0, -0.5, 0], { piv: [0.42, 1.2, 0], k: armK + 'R' }),
    P(G.box(0.62, 0.5, 0.52), '#f7f9fd', [0, 0.24, 0], { k: 'head', piv: HP }),
    P(G.box(0.5, 0.27, 0.05), D, [0, 0.26, 0.265], { k: 'head', piv: HP }),
    P(G.box(0.34, 0.07, 0.03), 'eye', [0, 0.28, 0.295], { k: 'head', piv: HP, basic: true }),
    P(G.box(0.05, 0.22, 0.05), D, [0, 0.6, 0], { k: 'head', piv: HP }),
    P(G.box(0.12, 0.12, 0.12), 'team', [0, 0.74, 0], { k: 'head', piv: HP, basic: true }),
  );
  return parts;
}

const RIGS = {
  robot: () => robot(),
  runner: () => robot(),
  car: () => {
    const D = '#20242e', W = '#f3f5fa';
    const wheel = (x, z) => ({ g: G.cyl(0.42, 0.42, 0.34, 12), c: D, p: [0, 0, 0], piv: [x, 0.42, z], k: 'wheel', rot: [0, 0, Math.PI / 2] });
    const rim = (x, z) => ({ g: G.cyl(0.22, 0.22, 0.36, 8), c: '#c9ced8', p: [0, 0, 0], piv: [x, 0.42, z], k: 'wheel', rot: [0, 0, Math.PI / 2] });
    return [
      { g: G.box(1.8, 0.5, 3.1), c: 'team', p: [0, 0.62, 0] },
      { g: G.box(1.8, 0.3, 0.9), c: 'team', p: [0, 0.98, -1.05] },
      { g: G.box(1.1, 0.06, 1.1), c: W, p: [0, 0.89, 0.9] },
      { g: G.box(1.6, 0.55, 0.08), c: '#2a3550', p: [0, 1.15, 0.32] },
      { g: G.box(0.9, 0.42, 0.7), c: D, p: [0, 0.98, -0.45] },
      { g: G.box(1.9, 0.2, 0.18), c: W, p: [0, 0.48, 1.6] },
      { g: G.box(1.9, 0.2, 0.18), c: W, p: [0, 0.48, -1.6] },
      { g: G.box(0.55, 0.16, 0.04), c: W, p: [0, 0.62, -1.71] },
      { g: G.box(0.32, 0.14, 0.05), c: '#ffe680', p: [0.6, 0.7, 1.56], basic: true },
      { g: G.box(0.32, 0.14, 0.05), c: '#ffe680', p: [-0.6, 0.7, 1.56], basic: true },
      { g: G.box(0.3, 0.12, 0.05), c: '#ff3b3b', p: [0.65, 0.75, -1.56], basic: true },
      { g: G.box(0.3, 0.12, 0.05), c: '#ff3b3b', p: [-0.65, 0.75, -1.56], basic: true },
      { g: G.box(1.7, 0.08, 0.38), c: D, p: [0, 1.38, -1.45] },
      { g: G.box(0.08, 0.3, 0.08), c: D, p: [0.6, 1.2, -1.45] },
      { g: G.box(0.08, 0.3, 0.08), c: D, p: [-0.6, 1.2, -1.45] },
      wheel(0.92, 1.0), wheel(-0.92, 1.0), wheel(0.92, -1.0), wheel(-0.92, -1.0),
      rim(0.92, 1.0), rim(-0.92, 1.0), rim(0.92, -1.0), rim(-0.92, -1.0),
      ...robot({ x: 0, y: 0.35, z: -0.35, legs: false, seated: true }),
    ];
  },
  boat: () => {
    const W = '#f4f7fc';
    return [
      { g: hullGeo(), c: W, p: [0, 0.3, 0] },
      { g: G.box(1.62, 0.14, 2.3), c: 'team', p: [0, 0.38, -0.45] },
      { g: G.box(1.32, 0.06, 2.1), c: '#e9a54a', p: [0, 0.62, -0.4] },
      { g: G.box(1.05, 0.34, 0.06), c: '#a8dcff', p: [0, 0.82, 0.62], basic: true },
      { g: G.box(0.46, 0.62, 0.46), c: '#2a2f3d', p: [0, 0.72, -1.82] },
      { g: G.box(0.2, 0.4, 0.2), c: 'teamD', p: [0, 0.32, -2.0] },
      ...robot({ x: 0, y: 0.6, z: -0.35, s: 0.9 }),
    ];
  },
  plane: () => {
    const Y = '#f6c445', D = '#232838';
    return [
      { g: G.box(0.85, 0.85, 3.3), c: 'team', p: [0, 0, 0] },
      { g: G.box(0.7, 0.7, 0.42), c: '#f4f6fb', p: [0, 0, 1.85] },
      { g: G.box(0.18, 0.18, 0.2), c: D, p: [0, 0, 2.12] },
      { g: G.box(0.14, 2.1, 0.08), c: D, p: [0, 0, 0], piv: [0, 0, 2.2], k: 'prop' },
      { g: G.box(4.8, 0.12, 0.95), c: Y, p: [0, -0.15, 0.35] },
      { g: G.box(4.3, 0.1, 0.85), c: Y, p: [0, 0.78, 0.35] },
      { g: G.box(0.08, 0.9, 0.08), c: D, p: [1.6, 0.32, 0.35] },
      { g: G.box(0.08, 0.9, 0.08), c: D, p: [-1.6, 0.32, 0.35] },
      { g: G.box(0.12, 0.85, 0.7), c: 'team', p: [0, 0.6, -1.45] },
      { g: G.box(1.8, 0.08, 0.55), c: Y, p: [0, 0.12, -1.5] },
      ...robot({ x: 0, y: -0.75, z: -0.25, legs: false, seated: true, s: 0.75 }),
    ];
  },
};
function hullGeo() {
  return G.get('hull', () => {
    const g = new THREE.BoxGeometry(1.6, 0.6, 3.6, 1, 1, 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (z > 1.7) { p.setX(i, x * 0.08); p.setY(i, y + (y > 0 ? 0.1 : 0.15)); }
      if (y < 0) p.setX(i, p.getX(i) * 0.6);
    }
    g.computeVertexNormals();
    return g;
  });
}

/** Banyak entitas memakai rig yang sama → 1 InstancedMesh per bagian. */
class Crowd {
  constructor(scene, parts, max) {
    this.scene = scene;
    this.max = max;
    this.parts = parts.map(pt => {
      const team = pt.c === 'team' || pt.c === 'teamD' || pt.c === 'eye';
      const color = team ? '#ffffff' : pt.c;
      const mat = pt.basic ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color });
      const mesh = new THREE.InstancedMesh(pt.g, mat, max);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (team) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
      scene.add(mesh);
      const sc = pt.sc || 1;
      const rot = pt.rot ? new THREE.Quaternion().setFromEuler(new THREE.Euler(...pt.rot)) : new THREE.Quaternion();
      const local = new THREE.Matrix4().compose(new THREE.Vector3(...pt.p), rot, new THREE.Vector3(sc, sc, sc));
      const pivM = pt.piv ? new THREE.Matrix4().makeTranslation(...pt.piv) : null;
      return { ...pt, mesh, local, pivM, team, rotQ: rot, sc };
    });
  }
  update(list, t) {
    const n = Math.min(list.length, this.max);
    for (const pt of this.parts) { pt.mesh.count = n; pt.mesh.visible = n > 0; }
    if (!n) return;
    for (let i = 0; i < n; i++) {
      const e = list[i];
      const base = e._m;
      for (const pt of this.parts) {
        if (pt.k) {
          animEuler(pt.k, e, t);
          _q.setFromEuler(_e);
          _m2.makeRotationFromQuaternion(_q);
          _m.multiplyMatrices(pt.pivM || _m.identity(), _m2);
          _m.multiply(pt.local);
          _m.premultiply(base);
          pt.mesh.setMatrixAt(i, _m);
        } else {
          _m.multiplyMatrices(base, pt.local);
          pt.mesh.setMatrixAt(i, _m);
        }
        if (pt.team) {
          if (pt.c === 'teamD') _c.copy(e.color).multiplyScalar(0.55);
          else if (pt.c === 'eye') _c.copy(e.color).lerp(WHITE, 0.45);
          else _c.copy(e.color);
          pt.mesh.setColorAt(i, _c);
        }
      }
    }
    for (const pt of this.parts) {
      pt.mesh.instanceMatrix.needsUpdate = true;
      if (pt.team) pt.mesh.instanceColor.needsUpdate = true;
    }
  }
  dispose() {
    for (const pt of this.parts) { this.scene.remove(pt.mesh); pt.mesh.material.dispose(); pt.mesh.dispose(); }
  }
}
const WHITE = new THREE.Color('#ffffff');
function animEuler(k, e, t) {
  const sw = e.swing || 0;
  switch (k) {
    case 'legL': return _e.set(sw, 0, 0);
    case 'legR': return _e.set(-sw, 0, 0);
    case 'armL': return _e.set(-sw * 0.9, 0, 0.06);
    case 'armR': return e.wave > t ? _e.set(-2.7 + Math.sin(t * 14) * 0.3, 0, -0.35) : _e.set(sw * 0.9, 0, -0.06);
    case 'armDriveL': return _e.set(-1.1, 0, 0.1);
    case 'armDriveR': return e.wave > t ? _e.set(-2.7 + Math.sin(t * 14) * 0.3, 0, -0.35) : _e.set(-1.1, 0, -0.1);
    case 'head': return _e.set(0, Math.sin(t * 1.3 + e.sid) * 0.12, 0);
    case 'wheel': return _e.set(e.wheel || 0, 0, 0);
    case 'prop': return _e.set(0, 0, t * 32);
  }
  return _e.set(0, 0, 0);
}

// ============================================================ LABEL DOM =====
class Labels {
  constructor(parent) {
    this.el = document.createElement('div');
    this.el.className = 'kb-labels';
    parent.appendChild(this.el);
    this.pool = [];
  }
  update(camera, items, max, w, h) {
    // items sudah diurutkan prioritasnya; label yang bertumpuk dilewati
    let used = 0;
    const rects = this._rects || (this._rects = []);
    rects.length = 0;
    for (const it of items) {
      if (used >= max) break;
      _v.copy(it.pos).project(camera);
      if (_v.z > 1 || _v.z < -1 || Math.abs(_v.x) > 1.2 || Math.abs(_v.y) > 1.2) continue;
      const sx = (_v.x * 0.5 + 0.5) * w, sy = (-_v.y * 0.5 + 0.5) * h;
      const hw = (it.text.length * 7.2 + (it.emo ? 26 : 0) + 22) / 2;
      let hit = false;
      for (let i = 0; i < rects.length; i += 3) if (Math.abs(rects[i] - sx) < rects[i + 2] + hw && Math.abs(rects[i + 1] - sy) < 21) { hit = true; break; }
      if (hit && !it.force) continue;
      rects.push(sx, sy, hw);
      let d = this.pool[used];
      if (!d) { d = document.createElement('div'); d.className = 'kb-label'; d.innerHTML = '<span class="emo"></span><span class="nm"></span>'; this.el.appendChild(d); this.pool.push(d); d._t = ''; d._c = ''; d._e = ''; }
      if (d._t !== it.text) { d.lastChild.textContent = it.text; d._t = it.text; }
      if (d._c !== it.cls) { d.className = 'kb-label ' + it.cls; d._c = it.cls; }
      if (d._e !== (it.emo || '')) { d.firstChild.textContent = it.emo || ''; d._e = it.emo || ''; }
      d.style.transform = `translate(-50%,-100%) translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px)`;
      d.style.display = '';
      d.style.zIndex = String(1000 - used);
      used++;
    }
    for (let i = used; i < this.pool.length; i++) if (this.pool[i].style.display !== 'none') this.pool[i].style.display = 'none';
  }
  clear() { for (const d of this.pool) d.style.display = 'none'; }
}

// ================================================================ WORLD ====
export class World {
  constructor(container, { quality = 'mid', admin = false } = {}) {
    this.container = container;
    this.admin = admin;
    this.quality = quality;
    const dpr = window.devicePixelRatio || 1;
    this.renderer = new THREE.WebGLRenderer({ antialias: quality !== 'low', powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(quality === 'low' ? Math.min(dpr, 0.8) : quality === 'mid' ? Math.min(dpr, 1.15) : Math.min(dpr, 1.75));
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.className = 'kb-canvas';
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.5, 2600);
    this.labels = new Labels(container);
    this.ents = new Map();
    this.selfSid = null;
    this.view = '';
    this.camMode = admin ? 'overview' : 'self';
    this.followSid = null;
    this.input = { x: 0, y: 0, keys: new Set() };
    this.camYaw = Math.PI;
    this.camPitch = 0.62;
    this.camDist = 13;
    this.orbit = { yaw: 0.6, pitch: 0.78, dist: 150, auto: true, tx: 0, tz: 0 };
    this.fovKick = 0;
    this.shake = 0;
    this.time = 0;
    this.envGroup = null;
    this.crowds = {};
    this.onSelfMove = null;
    this.buildingNames = DEFAULT_BUILDING_NAMES.slice();
    this.buildingState = [0, 0, 0, 0, 0]; // 0 terkunci, 1 aktif, 2 selesai
    this.learnOn = false;
    this.labelMax = admin ? 40 : 18;
    this._lights();
    this._resize();
    this._bindInput();
    window.addEventListener('resize', () => this._resize());
    this.clock = new THREE.Clock();
    this._frame = this._frame.bind(this);
    requestAnimationFrame(this._frame);
  }

  // ------------------------------------------------------------- setup -----
  _lights() {
    this.hemi = new THREE.HemisphereLight('#dff1ff', '#7aa06a', 2.2);
    this.sun = new THREE.DirectionalLight('#ffffff', 2.2);
    this.sun.position.set(60, 120, 40);
    this.scene.add(this.hemi, this.sun);
    this.skyTex = canvasTex(4, 256, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#2f8fe8'); gr.addColorStop(0.55, '#7cc4f7'); gr.addColorStop(1, '#d7efff');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    this.scene.background = this.skyTex;
    this.scene.fog = new THREE.Fog('#cde9fb', 180, 700);
  }
  _resize() {
    const w = this.container.clientWidth || window.innerWidth, h = this.container.clientHeight || window.innerHeight;
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 72 : 60;
    this.camera.updateProjectionMatrix();
  }
  _bindInput() {
    const keyMap = { ArrowUp: 'f', KeyW: 'f', ArrowDown: 'b', KeyS: 'b', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r' };
    window.addEventListener('keydown', e => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (keyMap[e.code]) { this.input.keys.add(keyMap[e.code]); if (this.view === 'plaza') e.preventDefault(); }
    });
    window.addEventListener('keyup', e => { if (keyMap[e.code]) this.input.keys.delete(keyMap[e.code]); });
    window.addEventListener('blur', () => this.input.keys.clear());
    // geser layar = putar kamera
    const el = this.renderer.domElement;
    let drag = null;
    el.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
    window.addEventListener('pointerup', e => { if (drag && drag.id === e.pointerId) drag = null; });
    window.addEventListener('pointermove', e => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      if (this.camMode === 'overview') {
        this.orbit.yaw -= dx * 0.006; this.orbit.pitch = Math.min(1.45, Math.max(0.25, this.orbit.pitch + dy * 0.004)); this.orbit.auto = false;
      } else {
        this.camYaw -= dx * 0.008; this.camPitch = Math.min(1.25, Math.max(0.2, this.camPitch + dy * 0.004)); this.camManualT = this.time;
      }
    });
    el.addEventListener('wheel', e => {
      if (this.camMode === 'overview') this.orbit.dist = Math.min(320, Math.max(30, this.orbit.dist * (e.deltaY > 0 ? 1.1 : 0.9)));
      else this.camDist = Math.min(40, Math.max(6, this.camDist * (e.deltaY > 0 ? 1.1 : 0.9)));
      e.preventDefault();
    }, { passive: false });
  }

  // ---------------------------------------------------------- entitas ------
  upsert(sid, name, colorIdx, on = 1, kelas = '') {
    let e = this.ents.get(sid);
    if (!e) {
      e = {
        sid, name, kelas, ci: colorIdx, color: new THREE.Color(COLORS[colorIdx % COLORS.length]), on,
        x: CITY.spawn.x + rand(-5, 5), z: CITY.spawn.z + rand(-5, 5), r: Math.PI, tx: null, tz: null, tr: Math.PI, a: 0,
        ph: rand(0, 6), swing: 0, wave: 0, emo: '', emoT: 0, _m: new THREE.Matrix4(),
        d: 0, td: 0, prog: 0, fin: 0, cor: 0, wr: 0, lane: 0, row: 0, wheel: 0, v: 0, hasPos: false,
      };
      e.tx = e.x; e.tz = e.z;
      this.ents.set(sid, e);
    } else {
      e.name = name; e.on = on; e.kelas = kelas;
      if (e.ci !== colorIdx) { e.ci = colorIdx; e.color.set(COLORS[colorIdx % COLORS.length]); }
    }
    if (this.view === 'race') this._assignLanes();
    return e;
  }
  setOnline(sid, on) { const e = this.ents.get(sid); if (e) e.on = on; }
  remove(sid) { this.ents.delete(sid); }
  setPos(sid, x, z, r, a) {
    const e = this.ents.get(sid);
    if (!e || sid === this.selfSid) return;
    if (!e.hasPos) { e.x = x; e.z = z; e.r = r; e.hasPos = true; }
    e.tx = x; e.tz = z; e.tr = r; e.a = a;
  }
  emote(sid, idx) {
    const e = this.ents.get(sid);
    if (!e) return;
    e.emo = EMOTES[idx] || '👋';
    e.emoT = this.time + 3.2;
    if (idx === 0) e.wave = this.time + 2.2;
  }
  setRank(list) {
    // list: [[sid, prog, finMs, cor, wr]]
    for (const [sid, prog, fin, cor, wr] of list) {
      const e = this.ents.get(sid);
      if (!e) continue;
      e.prog = prog; e.fin = fin; e.cor = cor || 0; e.wr = wr || 0;
      e.inRace = true;
    }
  }
  setSelfProgress(prog, fin) { const e = this.ents.get(this.selfSid); if (e) { e.prog = prog; e.fin = fin; e.inRace = true; } }
  boost(sid = this.selfSid) { if (sid === this.selfSid) this.fovKick = 1; }
  stall(sid = this.selfSid) { if (sid === this.selfSid) this.shake = 0.6; }

  // ------------------------------------------------------------ scenes -----
  _clearEnv() {
    if (this.envGroup) {
      this.scene.remove(this.envGroup);
      this.envGroup.traverse(o => { if (o.geometry && !o.geometry._shared) o.geometry.dispose(); if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); } });
    }
    for (const k in this.crowds) this.crowds[k].dispose();
    this.crowds = {};
    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);
    this.anim = [];
    this.labels.clear();
  }

  loadPlaza() {
    this._clearEnv();
    this.view = 'plaza';
    this.race = null;
    seed = 11;
    this.scene.fog.near = 160; this.scene.fog.far = 620; this.scene.fog.color.set('#cde9fb');
    const grp = this.envGroup;
    const M = new Merger();
    // laut, pulau, pasir
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), new THREE.MeshLambertMaterial({ color: '#3cb6ef' }));
    sea.rotation.x = -Math.PI / 2; sea.position.y = -0.6; grp.add(sea);
    M.add(new THREE.CylinderGeometry(CITY.island + 6, CITY.island + 9, 1, 48), '#f1d791', mat4(0, -0.55, 0));
    M.add(new THREE.CylinderGeometry(CITY.island, CITY.island + 2, 1, 48), '#62cf62', mat4(0, -0.45, 0));
    // jalan (biru) + blok taman (hijau) + trotoar (putih)
    M.box(CITY.half * 2 + 4, 0.1, CITY.half * 2 + 4, '#2f5bd3', 0, 0.02, 0);
    for (const bx of CITY.blocks) for (const bz of CITY.blocks) {
      M.box(CITY.block + 0.8, 0.3, CITY.block + 0.8, '#f2f5fb', bx, 0.12, bz);
      M.box(CITY.block, 0.34, CITY.block, '#5fd06b', bx, 0.15, bz);
    }
    // marka jalan
    for (const rz of [-64, -32, 0, 32, 64]) for (let x = -66; x <= 66; x += 6) if (Math.abs(((x + 16) % 32 + 32) % 32 - 16) > 5) M.box(2.4, 0.05, 0.3, '#ffffff', x, 0.09, rz);
    for (const rx of [-64, -32, 0, 32, 64]) for (let z = -66; z <= 66; z += 6) if (Math.abs(((z + 16) % 32 + 32) % 32 - 16) > 5) M.box(0.3, 0.05, 2.4, '#ffffff', rx, 0.09, z);
    // plaza tengah (bundaran)
    M.add(new THREE.CylinderGeometry(7, 7.4, 0.4, 32), '#f2f5fb', mat4(0, 0.15, 0));
    M.add(new THREE.CylinderGeometry(6, 6, 0.45, 32), '#9be3ff', mat4(0, 0.2, 0));
    M.add(new THREE.CylinderGeometry(1.2, 1.6, 2.4, 10), '#f2f5fb', mat4(0, 1.2, 0));
    M.add(new THREE.CylinderGeometry(2.6, 2.2, 0.4, 16), '#f2f5fb', mat4(0, 2.4, 0));
    M.add(G.ico(0.9, 1), '#ffd84d', mat4(0, 3.4, 0));
    this.colliders = [{ x0: -6, x1: 6, z0: -6, z1: 6 }];

    // gedung belajar
    this.learn = [];
    LEARN.forEach((b, i) => {
      const ox = b.bx - b.dx * 2.5, oz = b.bz - b.dz * 2.5;
      const ry = Math.atan2(b.dx, b.dz);
      buildLearning(M, b.kind, ox, oz, ry);
      this.colliders.push({ x0: ox - 7.5, x1: ox + 7.5, z0: oz - 7.5, z1: oz + 7.5 });
      // cincin pintu
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.2, 3.1, 40), new THREE.MeshBasicMaterial({ color: '#ffd84d', transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(b.door.x, 0.4, b.door.z);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 7, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#ffe680', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
      beam.position.set(b.door.x, 3.8, b.door.z);
      // ukuran papan tetap di layar → selalu terbaca (dekat maupun dari kamera atas)
      const sign = makeSprite(signTexture('G' + (i + 1)), 0.26, 0.065, true);
      const h = b.kind === 'tower' ? 26 : 15;
      sign.position.set(ox, h, oz);
      grp.add(ring, beam, sign);
      this.learn.push({ ...b, ring, beam, sign, h });
    });
    this._refreshBuildings();

    // blok biasa: gedung kantor/rumah + pohon
    const used = new Set(LEARN.map(b => b.bx + ',' + b.bz));
    const pal = ['#f6f1e7', '#ffd6a5', '#cde7ff', '#ffc4d6', '#d9f2c6', '#e8dcff', '#fff1a8', '#c8f0ee'];
    const roof = ['#ef6f6c', '#4b7bec', '#20bf6b', '#f7b731', '#8854d0', '#2d98da'];
    for (const bx of CITY.blocks) for (const bz of CITY.blocks) {
      if (used.has(bx + ',' + bz)) { for (const [cx, cz] of [[-10.5, -10.5], [10.5, -10.5], [-10.5, 10.5], [10.5, 10.5]]) tree(M, bx + cx, bz + cz); continue; }
      const type = srand();
      if (type < 0.3) {
        // taman
        for (let k = 0; k < 9; k++) tree(M, bx + srange(-9, 9), bz + srange(-9, 9));
        M.box(6, 0.4, 6, '#9be3ff', bx, 0.35, bz);
      } else {
        const n = type < 0.65 ? 2 : 4;
        const cells = n === 2 ? [[-5, 0], [5, 0]] : [[-5, -5], [5, -5], [-5, 5], [5, 5]];
        for (const [cx, cz] of cells) {
          const w = srange(6, 8.5), d = srange(6, 8.5), h = n === 2 ? srange(8, 22) : srange(4, 9);
          const x = bx + cx, z = bz + cz;
          const col = pal[(srand() * pal.length) | 0];
          M.box(w, h, d, col, x, h / 2 + 0.3, z);
          // jendela (strip)
          for (let y = 2.2; y < h - 0.5; y += 2.6) M.box(w + 0.06, 0.9, d + 0.06, '#5a8fd6', x, y + 0.3, z);
          M.box(w + 0.4, 0.5, d + 0.4, roof[(srand() * roof.length) | 0], x, h + 0.55, z);
          this.colliders.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
        }
        tree(M, bx - 10.5, bz - 10.5); tree(M, bx + 10.5, bz + 10.5);
      }
    }
    // pohon pantai
    for (let k = 0; k < 70; k++) {
      const a = srand() * Math.PI * 2, r = srange(76, 95);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.abs(x) < 72 && Math.abs(z) < 72) continue;
      tree(M, x, z, srange(0.9, 1.4));
    }
    // mercusuar di pulau kecil
    M.add(new THREE.CylinderGeometry(14, 16, 1.2, 24), '#f1d791', mat4(150, -0.4, -40));
    M.add(new THREE.CylinderGeometry(12, 13, 1.2, 24), '#62cf62', mat4(150, -0.2, -40));
    lighthouse(M, 150, -40);
    for (let k = 0; k < 6; k++) tree(M, 150 + srange(-9, 9), -40 + srange(-9, 9));
    mountains(M, 420, 22);
    const city = M.build();
    grp.add(city);
    grp.add(clouds(40, 500, 70, 110));
    // kerumunan
    this.crowds.robot = new Crowd(grp, RIGS.robot(), 160);
    this.crowds.car = new Crowd(grp, RIGS.car(), 160);
    this.crowds.shadow = shadowCrowd(grp, 320);
    const self = this.ents.get(this.selfSid);
    if (self && !self.placed) { self.x = CITY.spawn.x + rand(-6, 6); self.z = CITY.spawn.z + rand(-3, 6); self.r = Math.PI; self.placed = true; }
    this.camYaw = self ? self.r : Math.PI;
    if (this.admin) { this.orbit.tx = 0; this.orbit.tz = 0; this.orbit.dist = 150; }
  }

  setBuildings(names, learnOn, states) {
    if (names) this.buildingNames = names.slice(0, 5);
    if (learnOn !== undefined) this.learnOn = learnOn;
    if (states) this.buildingState = states.slice();
    this._refreshBuildings();
  }
  _refreshBuildings() {
    if (!this.learn) return;
    this.learn.forEach((b, i) => {
      const st = this.learnOn ? this.buildingState[i] : 0;
      const nm = this.buildingNames[i] || DEFAULT_BUILDING_NAMES[i];
      const key = st + nm + this.learnOn;
      if (b._key === key) return;
      b._key = key;
      const sub = !this.learnOn ? '🔒 Belum dibuka guru' : st === 2 ? '✅ Selesai' : st === 1 ? '📖 Masuk & belajar' : '🔒 Selesaikan gedung sebelumnya';
      b.sign.material.map.dispose();
      b.sign.material.map = signTexture(`G${i + 1} · ${nm}`, { sub, bg: st === 2 ? '#15803d' : st === 1 ? '#1d3fae' : '#3b4255', border: st === 1 ? '#ffd84d' : '#ffffff' });
      b.sign.material.needsUpdate = true;
      const col = st === 2 ? '#34d399' : st === 1 ? '#ffd84d' : '#9aa3b5';
      b.ring.material.color.set(col);
      b.beam.material.color.set(col);
      b.beam.visible = this.learnOn && st === 1;
    });
  }
  nearBuilding() {
    const e = this.ents.get(this.selfSid);
    if (!e || this.view !== 'plaza' || !this.learn) return -1;
    for (const b of this.learn) if (Math.hypot(e.x - b.door.x, e.z - b.door.z) < 3.4) return b.i;
    return -1;
  }

  loadRace(mode, n, lenMeters) {
    this._clearEnv();
    this.view = 'race';
    const info = MODE_INFO[mode] || MODE_INFO.mobil;
    const L = info.L;
    const path = makePath(L, info.amp, info.wave, info.y);
    this.race = { mode, info, L, n: Math.max(1, n), lenMeters, path };
    seed = 23;
    const grp = this.envGroup;
    const W = info.lanes * info.laneW + 2;
    this.race.W = W;
    if (mode === 'mobil') envCar(grp, path, L, W, lenMeters);
    else if (mode === 'perahu') this.anim.push(envBoat(grp, path, L, W));
    else if (mode === 'pesawat') envPlane(grp, path, L, W, n);
    else envRun(grp, path, L, W);
    this.scene.fog.near = mode === 'pesawat' ? 150 : 120;
    this.scene.fog.far = mode === 'pesawat' ? 750 : 620;
    const rig = mode === 'mobil' ? RIGS.car() : mode === 'perahu' ? RIGS.boat() : mode === 'pesawat' ? RIGS.plane() : RIGS.runner();
    this.crowds.race = new Crowd(grp, rig, 160);
    if (mode !== 'pesawat') this.crowds.shadow = shadowCrowd(grp, 160, mode === 'perahu' ? '#0e5f8a' : '#000000');
    if (mode === 'perahu') this.crowds.wake = wakeCrowd(grp, 160);
    for (const e of this.ents.values()) { e.inRace = false; e.prog = 0; e.fin = 0; e.d = 0; e.v = 0; }
    this._assignLanes();
    for (const e of this.ents.values()) e.d = -e.row * info.row;
    this.camYaw = Math.PI;
  }
  _assignLanes() {
    if (!this.race) return;
    const { lanes } = this.race.info;
    const list = [...this.ents.values()].sort((a, b) => a.sid - b.sid);
    // pemain sendiri di lajur tengah, sisanya menyebar
    const order = [];
    const self = this.ents.get(this.selfSid);
    if (self) order.push(self);
    for (const e of list) if (e !== self) order.push(e);
    const laneOrder = [];
    for (let i = 0; i < lanes; i++) laneOrder.push(Math.floor(lanes / 2) + (i % 2 ? -1 : 1) * Math.ceil(i / 2) - (i % 2 ? 0 : 1) * 0);
    order.forEach((e, i) => {
      const L = ((laneOrder[i % lanes] % lanes) + lanes) % lanes;
      e.lane = L;
      e.row = Math.floor(i / lanes);
    });
  }

  // ------------------------------------------------------------ frame ------
  _frame() {
    requestAnimationFrame(this._frame);
    const dt = Math.min(0.05, this.clock.getDelta());
    if (this.paused) return;
    this.time += dt;
    const t = this.time;
    if (this.view === 'plaza') this._updatePlaza(dt, t);
    else if (this.view === 'race') this._updateRace(dt, t);
    for (const f of this.anim || []) f(dt, t);
    if (this.onTick) this.onTick(dt, t);
    this.renderer.render(this.scene, this.camera);
  }

  _moveSelf(dt) {
    const e = this.ents.get(this.selfSid);
    if (!e) return;
    const k = this.input.keys;
    let ix = this.input.x + (k.has('r') ? 1 : 0) - (k.has('l') ? 1 : 0);
    let iy = this.input.y + (k.has('f') ? 1 : 0) - (k.has('b') ? 1 : 0);
    const mag = Math.min(1, Math.hypot(ix, iy));
    const driving = e.a === 2;
    if (mag > 0.08) {
      const cy = this.camYaw;
      const fx = Math.sin(cy), fz = Math.cos(cy), rx = -Math.cos(cy), rz = Math.sin(cy);
      let mx = fx * iy + rx * ix, mz = fz * iy + rz * ix;
      const ml = Math.hypot(mx, mz) || 1;
      mx /= ml; mz /= ml;
      const sp = (driving ? 17 : 8) * mag;
      let nx = e.x + mx * sp * dt, nz = e.z + mz * sp * dt;
      [nx, nz] = this._collide(nx, nz, driving ? 1.4 : 0.6);
      e.x = nx; e.z = nz;
      e.r = angLerp(e.r, Math.atan2(mx, mz), Math.min(1, dt * 10));
      e.v = sp;
      if (this.time - (this.camManualT || -9) > 1.2) this.camYaw = angLerp(this.camYaw, e.r, Math.min(1, dt * (iy < -0.3 ? 0.3 : 1.6)));
    } else e.v = 0;
    e.moving = mag > 0.08;
  }
  _collide(x, z, rad) {
    const rr = Math.hypot(x, z);
    if (rr > CITY.bound) { x *= CITY.bound / rr; z *= CITY.bound / rr; }
    for (const c of this.colliders) {
      if (x > c.x0 - rad && x < c.x1 + rad && z > c.z0 - rad && z < c.z1 + rad) {
        const dl = x - (c.x0 - rad), dr = c.x1 + rad - x, dn = z - (c.z0 - rad), ds = c.z1 + rad - z;
        const m = Math.min(dl, dr, dn, ds);
        if (m === dl) x = c.x0 - rad; else if (m === dr) x = c.x1 + rad; else if (m === dn) z = c.z0 - rad; else z = c.z1 + rad;
      }
    }
    return [x, z];
  }

  _updatePlaza(dt, t) {
    this._moveSelf(dt);
    const robots = [], cars = [], shadows = [], labelItems = [];
    const cam = this.camera.position;
    for (const e of this.ents.values()) {
      if (!e.on && e.sid !== this.selfSid) continue;
      if (e.sid !== this.selfSid) {
        if (!e.hasPos) continue;
        const dx = e.tx - e.x, dz = e.tz - e.z, dist = Math.hypot(dx, dz);
        if (dist > 30) { e.x = e.tx; e.z = e.tz; }
        else { const k = Math.min(1, dt * 2.6); e.x += dx * k; e.z += dz * k; }
        e.r = angLerp(e.r, dist > 0.15 ? Math.atan2(dx, dz) : e.tr, Math.min(1, dt * 6));
        e.moving = dist > 0.12;
        e.v = Math.min(10, dist * 2.6);
      }
      e.ph += dt * (e.moving ? 11 : 0);
      e.swing = e.moving ? Math.sin(e.ph) * 0.7 : e.swing * 0.85;
      const bob = e.moving ? Math.abs(Math.sin(e.ph)) * 0.06 : 0;
      const gy = groundY(e.x, e.z);
      e.gy = e.gy === undefined ? gy : e.gy + (gy - e.gy) * Math.min(1, dt * 12);
      if (e.a === 2) {
        e.wheel = (e.wheel || 0) + dt * e.v * 1.6;
        e._m.compose(_v.set(e.x, e.gy, e.z), _q.setFromEuler(_e.set(0, e.r, 0)), _s.set(0.8, 0.8, 0.8));
        cars.push(e);
      } else {
        e._m.compose(_v.set(e.x, e.gy + bob, e.z), _q.setFromEuler(_e.set(0, e.r, 0)), _s.set(1, 1, 1));
        robots.push(e);
      }
      shadows.push(e);
      const lp = (e._lp ||= new THREE.Vector3()).set(e.x, e.gy + (e.a === 2 ? 2.2 : 2.5), e.z);
      labelItems.push({ pos: lp, text: e.name, force: e.sid === this.selfSid, cls: e.sid === this.selfSid ? 'me' : '', emo: e.emoT > t ? e.emo : '', d: lp.distanceToSquared(cam) - (e.sid === this.selfSid ? 1e9 : 0) - (e.emoT > t ? 1e5 : 0) });
    }
    this.crowds.robot.update(robots, t);
    this.crowds.car.update(cars, t);
    updateShadows(this.crowds.shadow, shadows, e => [e.x, e.gy + 0.03, e.z, e.a === 2 ? 2.2 : 1]);
    // cincin berdenyut
    if (this.learn) for (const b of this.learn) { const s = 1 + Math.sin(t * 3 + b.i) * 0.06; b.ring.scale.set(s, s, s); b.beam.rotation.y = t; }
    this._camera(dt, t);
    labelItems.sort((a, b) => a.d - b.d);
    this.labels.update(this.camera, labelItems, this.labelMax, this.w, this.h);
    // kirim posisi (halaman yang membatasi frekuensinya)
    const self = this.ents.get(this.selfSid);
    if (self && this.onSelfMove) this.onSelfMove(self.x, self.z, self.r, self.a, self.moving);
  }

  _updateRace(dt, t) {
    const R = this.race;
    const { info, L, n, path } = R;
    const list = [], labelItems = [];
    const cam = this.camera.position;
    let leader = null;
    const selfE = this.ents.get(this.selfSid);
    const camBack = (R.mode === 'pesawat' ? 13 : R.mode === 'lari' ? 9.5 : 11) * this.camDist / 13;
    const hideFrom = !this.admin && selfE && this.camMode === 'self' ? selfE.d - 1.2 : null;
    const hideTo = hideFrom !== null ? selfE.d - camBack - 5 : 0;
    for (const e of this.ents.values()) {
      if (!e.inRace && e.sid !== this.selfSid) continue;
      if (!e.on && e.sid !== this.selfSid && !e.inRace) continue;
      const p = Math.min(1, e.prog / n);
      const base = -e.row * info.row;
      const target = e.fin ? L + 14 + (e.row % 3) * 4 : base * (1 - p) + p * L;
      const dd = target - e.d;
      const v = dd > 0.05 ? Math.min(info.vmax, dd * 0.32 + 1.2) : 0;
      e.v += (v - e.v) * Math.min(1, dt * 3);
      e.d = Math.min(target, e.d + e.v * dt);
      path.at(e.d, _v);
      const r = path.heading(e.d);
      const lat = (e.lane - (info.lanes - 1) / 2) * info.laneW;
      const x = _v.x - Math.cos(r) * lat, z = _v.z + Math.sin(r) * lat;
      let y = _v.y, roll = 0, pitch = 0;
      e.ph += dt * (2 + e.v * 0.55);
      if (R.mode === 'lari') {
        e.swing = Math.sin(e.ph) * Math.min(1.1, 0.25 + e.v * 0.06);
        y = 0.05 + Math.abs(Math.sin(e.ph)) * Math.min(0.25, e.v * 0.015);
        e._m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(0.08 * Math.min(1, e.v / 10), r, 0)), _s.set(1.1, 1.1, 1.1));
      } else if (R.mode === 'pesawat') {
        y = info.y + (e.lane % 2) * 2.4 + Math.sin(t * 1.4 + e.sid) * 0.6;
        roll = Math.sin(t * 0.9 + e.sid) * 0.12 - Math.cos(e.d / info.wave * Math.PI * 2) * info.amp * 0.004;
        pitch = Math.sin(t * 1.4 + e.sid) * 0.05;
        e._m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(-pitch, r, roll, 'YXZ')), _s.set(1, 1, 1));
      } else if (R.mode === 'perahu') {
        y = Math.sin(t * 2.2 + e.sid) * 0.12;
        pitch = -Math.min(0.12, e.v * 0.006) + Math.sin(t * 2.6 + e.sid) * 0.03;
        e._m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(pitch, r, Math.sin(t * 1.8 + e.sid) * 0.04, 'YXZ')), _s.set(1, 1, 1));
      } else {
        e.wheel = (e.wheel || 0) + dt * e.v * 2.2;
        y = (this.shake > 0 && e.sid === this.selfSid) ? Math.sin(t * 60) * 0.06 : 0;
        e._m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(0, r, 0)), _s.set(1, 1, 1));
      }
      e.wx = x; e.wy = y; e.wz = z; e.wh = r;
      // kendaraan lain yang berada di antara kamera & pemain disembunyikan agar tidak menutupi pandangan
      if (hideFrom !== null && e.sid !== this.selfSid && e.d < hideFrom && e.d > hideTo) continue;
      list.push(e);
      if (!leader || e.d > leader.d) leader = e;
      const lp = (e._lp ||= new THREE.Vector3()).set(x, y + (R.mode === 'pesawat' ? 2.2 : R.mode === 'lari' ? 2.9 : R.mode === 'perahu' ? 2.9 : 2.3), z);
      const me = e.sid === this.selfSid;
      const txt = this.admin ? `${e.name} ✓${e.cor} ✗${e.wr}` : e.name;
      labelItems.push({ pos: lp, text: txt, force: me, cls: me ? 'me' : e.fin ? 'fin' : '', emo: e.emoT > t ? e.emo : '', d: lp.distanceToSquared(cam) - (me ? 1e9 : 0) });
    }
    this.leader = leader;
    this.crowds.race.update(list, t);
    if (this.crowds.shadow) updateShadows(this.crowds.shadow, list, e => [e.wx, R.mode === 'perahu' ? 0.05 : 0.06, e.wz, R.mode === 'mobil' ? 2.2 : R.mode === 'perahu' ? 2.2 : 1]);
    if (this.crowds.wake) updateWakes(this.crowds.wake, list);
    this._camera(dt, t);
    labelItems.sort((a, b) => a.d - b.d);
    this.labels.update(this.camera, labelItems, this.labelMax, this.w, this.h);
  }

  _camera(dt, t) {
    const cam = this.camera;
    if (this.fovKick > 0) this.fovKick = Math.max(0, this.fovKick - dt * 1.4);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt);
    const baseFov = this.w < this.h ? 72 : 60;
    const fov = baseFov + this.fovKick * 10;
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
    let target = null;
    if (this.camMode === 'self') target = this.ents.get(this.selfSid);
    else if (this.camMode === 'follow') target = this.ents.get(this.followSid) || (this.view === 'race' ? this.leader : null);
    else if (this.camMode === 'leader') target = this.leader;

    if (this.view === 'plaza') {
      if (target && this.camMode !== 'overview') {
        const tx = target.x, tz = target.z;
        if (target.sid !== this.selfSid) this.camYaw = angLerp(this.camYaw, target.r, Math.min(1, dt * 1.5));
        const dist = this.camDist * (target.a === 2 ? 1.3 : 1);
        const px = tx - Math.sin(this.camYaw) * dist * Math.cos(this.camPitch * 0.9);
        const pz = tz - Math.cos(this.camYaw) * dist * Math.cos(this.camPitch * 0.9);
        const py = 1.6 + Math.sin(this.camPitch) * dist;
        _v.set(px, py, pz);
        cam.position.lerp(_v, Math.min(1, dt * 6));
        cam.lookAt(tx, 1.8, tz);
      } else {
        const o = this.orbit;
        if (o.auto) o.yaw += dt * 0.05;
        cam.position.set(o.tx + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist, Math.sin(o.pitch) * o.dist, o.tz + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
        cam.lookAt(o.tx, 0, o.tz);
      }
    } else if (this.view === 'race') {
      const R = this.race;
      if (!target) target = this.leader;
      if (!target) { cam.position.set(0, 20, 30); cam.lookAt(0, 0, -20); return; }
      const r = target.wh ?? Math.PI;
      const plane = R.mode === 'pesawat';
      let back = plane ? 13 : R.mode === 'lari' ? 9.5 : 11, up = plane ? 4.2 : R.mode === 'lari' ? 5 : 5;
      if (this.camMode === 'overview' || this.camMode === 'leader') { back = 26; up = 14; }
      back *= this.camDist / 13;
      up *= this.camDist / 13;
      const yaw = r + (this.camMode === 'self' ? (this.camYaw - Math.PI) * 0 : 0);
      _v.set(target.wx - Math.sin(yaw) * back, (target.wy || 0) + up, target.wz - Math.cos(yaw) * back);
      if (this.shake > 0) _v.x += Math.sin(t * 50) * this.shake * 0.4;
      if (cam.position.distanceTo(_v) > 80) cam.position.copy(_v); else cam.position.lerp(_v, Math.min(1, dt * 5));
      const ahead = R.mode === 'lari' ? 9 : 14;
      cam.lookAt(target.wx + Math.sin(r) * ahead, (target.wy || 0) + (plane ? 1 : R.mode === 'lari' ? 0.6 : 1.5), target.wz + Math.cos(r) * ahead);
    }
  }

  /** Untuk minimap admin */
  drawMinimap(ctx, w, h, highlightSid) {
    const s = Math.min(w, h) / (CITY.half * 2 + 20);
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.fillStyle = '#2f5bd3'; ctx.fillRect(-CITY.half * s, -CITY.half * s, CITY.half * 2 * s, CITY.half * 2 * s);
    ctx.fillStyle = '#5fd06b';
    for (const bx of CITY.blocks) for (const bz of CITY.blocks) ctx.fillRect((bx - 12) * s, (bz - 12) * s, 24 * s, 24 * s);
    ctx.font = 'bold 11px system-ui';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    LEARN.forEach((b, i) => {
      ctx.fillStyle = this.learnOn ? '#ffd84d' : '#cfd6e4';
      ctx.fillRect((b.bx - 8) * s, (b.bz - 8) * s, 16 * s, 16 * s);
      ctx.fillStyle = '#1c2a6b'; ctx.fillText('G' + (i + 1), b.bx * s, b.bz * s);
    });
    for (const e of this.ents.values()) {
      if (!e.on || !e.hasPos) continue;
      ctx.beginPath();
      ctx.arc(e.x * s, e.z * s, e.sid === highlightSid ? 5 : 3.2, 0, Math.PI * 2);
      ctx.fillStyle = COLORS[e.ci % COLORS.length];
      ctx.fill();
      ctx.lineWidth = e.sid === highlightSid ? 2 : 1; ctx.strokeStyle = '#fff'; ctx.stroke();
    }
    ctx.restore();
  }
}

// ======================================================= bangunan & dekor ===
function tree(M, x, z, s = 1) {
  const h = srange(1.6, 2.4) * s;
  M.add(G.cyl(0.25 * s, 0.32 * s, h, 6), '#8a5a3b', mat4(x, h / 2 + 0.2, z));
  const greens = ['#2fb35a', '#38c172', '#27a04f', '#4cc95c'];
  M.add(G.ico(1.5, 0), greens[(srand() * 4) | 0], mat4(x, h + 1.0 * s + 0.2, z, srand(), srand(), 0, s * srange(0.9, 1.2)));
}
function palm(M, x, z, s = 1) {
  M.add(G.cyl(0.2 * s, 0.3 * s, 4 * s, 6), '#9b6b43', mat4(x, 2 * s, z, 0, 0, 0.12));
  for (let i = 0; i < 5; i++) M.add(G.box(0.5 * s, 0.12 * s, 2.6 * s), '#2fb35a', mat4(x + Math.sin(i * 1.26) * 1.1 * s, 4 * s, z + Math.cos(i * 1.26) * 1.1 * s, 0.35, i * 1.26, 0));
}
function lighthouse(M, x, z) {
  for (let i = 0; i < 6; i++) M.add(G.cyl(2.2 - i * 0.2, 2.4 - i * 0.2, 3, 12), i % 2 ? '#ef4444' : '#ffffff', mat4(x, 1.5 + i * 3, z));
  M.add(G.cyl(1.6, 1.6, 2.2, 12), '#ffe680', mat4(x, 19.1, z));
  M.add(G.cone(2, 2, 12), '#ef4444', mat4(x, 21.2, z));
}
function mountains(M, R, n) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + srange(-0.1, 0.1);
    const r = R + srange(-40, 60), h = srange(60, 140), w = h * srange(0.8, 1.2);
    M.add(G.cone(1, 1, 4), '#8fc4ee', mat4(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r, 0, srand() * 3, 0, w, h, w));
    M.add(G.cone(1, 1, 4), '#f5fbff', mat4(Math.cos(a) * r, h * 0.82, Math.sin(a) * r, 0, srand() * 3, 0, w * 0.36, h * 0.36, w * 0.36));
  }
}
function clouds(n, spread, y0, y1, around = null) {
  const M = new Merger();
  for (let i = 0; i < n; i++) {
    let x, z;
    if (around) { const p = around(); x = p[0]; z = p[1]; } else { x = srange(-spread, spread); z = srange(-spread, spread); }
    const y = srange(y0, y1), s = srange(3, 7);
    for (let k = 0; k < 4; k++) M.add(G.ico(1, 1), '#ffffff', mat4(x + (k - 1.5) * s * 0.9, y + (k % 2) * s * 0.35, z + srange(-1, 1) * s * 0.4, 0, 0, 0, s * srange(0.7, 1.1)));
  }
  const m = M.build({ emissive: '#ffffff', emissiveIntensity: 0.35 });
  return m;
}
function buildLearning(M, kind, x, z, ry) {
  const R = (lx, lz) => [x + Math.cos(ry) * lx + Math.sin(ry) * lz, z - Math.sin(ry) * lx + Math.cos(ry) * lz];
  const box = (w, h, d, c, lx, y, lz) => { const [px, pz] = R(lx, lz); M.add(G.box(w, h, d), c, mat4(px, y, pz, 0, ry, 0)); };
  const cyl = (r, h, c, lx, y, lz, s = 10) => { const [px, pz] = R(lx, lz); M.add(G.cyl(r, r, h, s), c, mat4(px, y, pz)); };
  if (kind === 'library') {
    box(15, 7, 11, '#f3e3c3', 0, 3.8, -1);
    box(16, 1, 12, '#b5523b', 0, 7.8, -1);
    box(13, 1.2, 9.5, '#c96a4f', 0, 8.8, -1);
    for (let i = -3; i <= 3; i++) cyl(0.45, 6, '#ffffff', i * 2.1, 3.3, 5.2);
    box(15.5, 0.6, 1.6, '#ffffff', 0, 6.6, 5.3);
    box(3, 4, 0.3, '#6b3f2a', 0, 2.3, 4.55);
    box(4.5, 1.2, 0.3, '#2563eb', 0, 5.4, 4.65);
  } else if (kind === 'lab') {
    box(14, 6, 12, '#ffffff', 0, 3.3, -0.5);
    const [px, pz] = R(0, -0.5);
    M.add(new THREE.SphereGeometry(5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#7dd3fc', mat4(px, 6.2, pz));
    for (let i = -2; i <= 2; i++) box(2, 1.6, 0.2, '#38bdf8', i * 2.6, 3.8, 5.5);
    box(3, 3.6, 0.3, '#0f766e', 0, 2.1, 5.4);
    cyl(0.25, 4, '#94a3b8', 4.5, 9.5, -3.5, 6);
  } else if (kind === 'museum') {
    box(15, 1, 12, '#e9eef7', 0, 0.8, -0.5);
    box(13, 6, 10, '#e9c46a', 0, 4.3, -1);
    for (let i = -2; i <= 2; i++) cyl(0.5, 5.5, '#fff7e0', i * 2.6, 4, 4.6);
    const [px, pz] = R(0, 0);
    M.add(G.cone(9.5, 3.5, 4), '#b45309', mat4(px, 9, pz, 0, ry + Math.PI / 4, 0, 1, 1, 0.8));
    box(3, 3.6, 0.3, '#7c2d12', 0, 3, 4.1);
  } else if (kind === 'tower') {
    box(9, 24, 9, '#4aa3ff', 0, 12.3, -1);
    for (let y = 2; y < 24; y += 3) box(9.2, 0.5, 9.2, '#e0f2fe', 0, y, -1);
    box(6, 3, 6, '#1e40af', 0, 25.5, -1);
    cyl(0.2, 6, '#cbd5e1', 0, 30, -1, 6);
    box(13, 3, 4, '#93c5fd', 0, 1.8, 3.8);
    box(3, 2.6, 0.3, '#0f172a', 0, 1.6, 5.85);
  } else {
    box(14, 6, 11, '#ffe4ec', 0, 3.3, -1);
    const [px, pz] = R(0, -1);
    M.add(G.cone(8.5, 5, 4), '#ff6b9a', mat4(px, 8.8, pz, 0, ry + Math.PI / 4));
    const cols = ['#f43f5e', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6'];
    cols.forEach((c, i) => box(2.2, 2.2, 0.25, c, -5 + i * 2.5, 4, 4.6));
    box(3, 3.4, 0.3, '#831843', 0, 2, 4.55);
  }
}

// ------------------------------------------------------------- lintasan ---
function makePath(L, amp, wave, y) {
  const k = (Math.PI * 2) / wave;
  return {
    at(d, out) { return out.set(amp * Math.sin(d * k), y, -d); },
    heading(d) { return Math.atan2(amp * k * Math.cos(d * k), -1); },
    lat(d) { const r = this.heading(d); return [-Math.cos(r), Math.sin(r)]; },
  };
}
function stripMesh(path, d0, d1, offA, offB, y, mat, texLen = 0, step = 3) {
  const segs = Math.ceil((d1 - d0) / step);
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const d = d0 + i * step;
    path.at(d, _v);
    const [lx, lz] = path.lat(d);
    pos.push(_v.x + lx * offA, y, _v.z + lz * offA, _v.x + lx * offB, y, _v.z + lz * offB);
    const vv = texLen ? (d - d0) / texLen : 0;
    uv.push(0, vv, 1, vv);
    if (i < segs) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  return m;
}
function placeAlong(path, d, off) { path.at(d, _v); const [lx, lz] = path.lat(d); return [_v.x + lx * off, _v.z + lz * off, path.heading(d)]; }

function gantry(grp, M, path, d, W, text, opts = {}) {
  const [xl, zl] = placeAlong(path, d, -W / 2 - 1.2), [xr, zr] = placeAlong(path, d, W / 2 + 1.2);
  const r = path.heading(d);
  const y0 = opts.y0 ?? 0, h = opts.h ?? 8;
  const post = opts.post || '#ffffff';
  M.add(G.box(0.9, h, 0.9), post, mat4(xl, y0 + h / 2, zl, 0, r, 0));
  M.add(G.box(0.9, h, 0.9), post, mat4(xr, y0 + h / 2, zr, 0, r, 0));
  path.at(d, _v);
  M.add(G.box(W + 3.4, 0.8, 0.9), opts.beam || '#1c2a6b', mat4(_v.x, y0 + h, _v.z, 0, r, 0));
  const b = bannerMesh(text, W * 0.62, W * 0.62 / 4, { bg: opts.bg || '#1c2a6b', border: opts.border || '#ffd84d' });
  b.position.set(_v.x, y0 + h + 1.9, _v.z);
  b.rotation.y = r + Math.PI;
  grp.add(b);
}
function checkerTex() {
  return canvasTex(256, 64, (g, w, h) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#fff'; g.fillRect(i * 16, j * 16, 16, 16); } });
}
function lineAcross(grp, path, d, W, tex, y = 0.08, depth = 2.4) {
  const m = stripMesh(path, d - depth / 2, d + depth / 2, -W / 2, W / 2, y, new THREE.MeshBasicMaterial({ map: tex }), depth, depth);
  grp.add(m);
}
function distanceSigns(grp, M, path, L, W, lenMeters) {
  for (const f of [0.25, 0.5, 0.75]) {
    const d = L * f;
    const [x, z, r] = placeAlong(path, d, W / 2 + 4);
    M.add(G.box(0.4, 5, 0.4), '#ffffff', mat4(x, 2.5, z));
    const b = bannerMesh(Math.round(lenMeters * f) + ' m', 6, 2.4, { bg: '#f59e0b', border: '#ffffff' });
    b.position.set(x, 5.6, z); b.rotation.y = r + Math.PI;
    grp.add(b);
  }
}

function envCar(grp, path, L, W, lenMeters = 2000) {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshLambertMaterial({ color: '#6fd36f' }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.05, -L / 2); grp.add(ground);
  const lanes = MODE_INFO.mobil.lanes;
  const roadTex = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#3d4352'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.04)';
    for (let i = 0; i < 400; i++) g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    g.fillStyle = '#ffffff';
    for (let i = 1; i < lanes; i++) { const x = (i / lanes) * (w - 20) + 10; g.fillRect(x - 2, 20, 4, h * 0.45); }
    g.fillRect(4, 0, 6, h); g.fillRect(w - 10, 0, 6, h);
  });
  roadTex.wrapT = THREE.RepeatWrapping;
  grp.add(stripMesh(path, -60, L + 120, -W / 2, W / 2, 0.02, new THREE.MeshLambertMaterial({ map: roadTex }), 24));
  const curb = canvasTex(32, 64, (g) => { g.fillStyle = '#ef4444'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#ffffff'; g.fillRect(0, 32, 32, 32); });
  curb.wrapT = THREE.RepeatWrapping;
  grp.add(stripMesh(path, -60, L + 120, -W / 2 - 1.4, -W / 2, 0.05, new THREE.MeshLambertMaterial({ map: curb }), 4));
  grp.add(stripMesh(path, -60, L + 120, W / 2, W / 2 + 1.4, 0.05, new THREE.MeshLambertMaterial({ map: curb }), 4));
  const M = new Merger();
  // pagar biru
  for (let d = -60; d < L + 120; d += 6) for (const s of [-1, 1]) { const [x, z, r] = placeAlong(path, d, s * (W / 2 + 2.6)); M.add(G.box(0.5, 1, 6.1), '#2563eb', mat4(x, 0.5, z, 0, r, 0)); }
  for (let i = 0; i < 340; i++) {
    const d = srange(-80, L + 160), s = srand() < 0.5 ? -1 : 1;
    const [x, z] = placeAlong(path, d, s * (W / 2 + srange(7, 90)));
    tree(M, x, z, srange(1, 1.8));
  }
  for (let i = 0; i < 26; i++) {
    const d = srange(-100, L + 300), s = srand() < 0.5 ? -1 : 1;
    const [x, z] = placeAlong(path, d, s * srange(200, 330));
    const h = srange(70, 150), w = h * srange(0.8, 1.3);
    M.add(G.cone(1, 1, 4), '#8fc4ee', mat4(x, h / 2 - 2, z, 0, srand() * 3, 0, w, h, w));
    M.add(G.cone(1, 1, 4), '#f5fbff', mat4(x, h * 0.82, z, 0, srand() * 3, 0, w * 0.36, h * 0.36, w * 0.36));
  }
  gantry(grp, M, path, 8, W, 'START', { bg: '#15803d' });
  gantry(grp, M, path, L, W, '🏁 FINISH', { bg: '#b91c1c' });
  distanceSigns(grp, M, path, L, W, lenMeters);
  const ck = checkerTex(); ck.wrapS = THREE.RepeatWrapping; ck.repeat.set(3, 1);
  lineAcross(grp, path, L, W, ck, 0.06);
  lineAcross(grp, path, 0, W, canvasTex(8, 8, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 8, 8); }), 0.06, 0.8);
  grp.add(M.build());
  grp.add(clouds(40, 0, 60, 120, () => { const d = srange(-100, L + 200); return placeAlong(path, d, srange(-250, 250)); }));
  grp.userData.distSigns = true;
}

function envBoat(grp, path, L, W) {
  const waterTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#29aee8'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 3;
    for (let i = 0; i < 26; i++) { const x = Math.random() * w, y = Math.random() * h; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 10, y - 5, x + 22, y); g.stroke(); }
  });
  waterTex.wrapS = waterTex.wrapT = THREE.RepeatWrapping;
  waterTex.repeat.set(120, 120);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshLambertMaterial({ map: waterTex }));
  water.rotation.x = -Math.PI / 2; water.position.set(0, -0.15, -L / 2); grp.add(water);
  const M = new Merger();
  for (let d = -40; d < L + 60; d += 7) for (const s of [-1, 1]) {
    const [x, z] = placeAlong(path, d, s * (W / 2 + 1));
    M.add(G.sph(0.45, 8, 6), ((d / 7) | 0) % 2 ? '#ef4444' : '#ffffff', mat4(x, 0.1, z));
  }
  for (let i = 0; i < 46; i++) {
    const d = srange(-60, L + 200), s = srand() < 0.5 ? -1 : 1;
    const [x, z] = placeAlong(path, d, s * (W / 2 + srange(25, 140)));
    const r = srange(6, 16);
    M.add(G.cyl(r + 2, r + 3, 1, 14), '#f1d791', mat4(x, -0.2, z));
    M.add(G.cyl(r, r + 1, 1.4, 14), '#62cf62', mat4(x, 0.2, z));
    for (let k = 0; k < 3; k++) palm(M, x + srange(-r / 2, r / 2), z + srange(-r / 2, r / 2), srange(0.9, 1.3));
  }
  const [lx, lz] = placeAlong(path, L + 30, W / 2 + 26);
  M.add(G.cyl(9, 10, 1.2, 16), '#f1d791', mat4(lx, -0.1, lz));
  lighthouse(M, lx, lz);
  mountains(M, 600, 16);
  // ponton gerbang
  gantry(grp, M, path, 8, W, 'START', { bg: '#15803d', post: '#f97316' });
  gantry(grp, M, path, L, W, '🏁 FINISH', { bg: '#b91c1c', post: '#f97316' });
  for (const f of [0.25, 0.5, 0.75]) {
    const [x, z, r] = placeAlong(path, L * f, W / 2 + 3);
    M.add(G.cyl(1, 1, 0.6, 8), '#f97316', mat4(x, 0.1, z));
    M.add(G.box(0.3, 4, 0.3), '#ffffff', mat4(x, 2.2, z));
  }
  grp.add(M.build());
  grp.add(clouds(36, 0, 60, 120, () => { const d = srange(-100, L + 200); return placeAlong(path, d, srange(-250, 250)); }));
  return (dt) => { waterTex.offset.y += dt * 0.02; waterTex.offset.x += dt * 0.004; };
}

function envPlane(grp, path, L, W, n) {
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshLambertMaterial({ color: '#3ab8f0' }));
  sea.rotation.x = -Math.PI / 2; sea.position.set(0, -0.5, -L / 2); grp.add(sea);
  const M = new Merger();
  for (let i = 0; i < 40; i++) {
    const d = srange(-100, L + 300), s = srand() < 0.5 ? -1 : 1;
    const [x, z] = placeAlong(path, d, s * srange(20, 260));
    const r = srange(8, 26);
    M.add(G.cyl(r + 2, r + 3, 1, 14), '#f1d791', mat4(x, -0.4, z));
    M.add(G.cyl(r, r + 1, 2, 14), '#62cf62', mat4(x, 0.2, z));
    for (let k = 0; k < 4; k++) tree(M, x + srange(-r / 2, r / 2), z + srange(-r / 2, r / 2), 1.3);
  }
  mountains(M, 700, 18);
  // gerbang tiap soal
  const N = Math.max(1, n);
  for (let i = 1; i <= N; i++) {
    const d = (i / N) * L;
    const last = i === N;
    gantry(grp, M, path, d, W + 4, last ? '🏁 FINISH' : 'Soal ' + i, { y0: 0, h: 27, post: '#f8fafc', beam: last ? '#b91c1c' : '#f6c445', bg: last ? '#b91c1c' : '#1c2a6b' });
  }
  gantry(grp, M, path, 10, W + 4, 'START', { y0: 0, h: 27, post: '#f8fafc', beam: '#15803d', bg: '#15803d' });
  grp.add(M.build());
  grp.add(clouds(70, 0, 8, 60, () => { const d = srange(-100, L + 200); return placeAlong(path, d, (srand() < 0.5 ? -1 : 1) * srange(W / 2 + 8, 200)); }));
}

function envRun(grp, path, L, W) {
  const lanes = MODE_INFO.lari.lanes;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshLambertMaterial({ color: '#5cc96a' }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.05, -L / 2); grp.add(ground);
  const trackTex = canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = '#d9573b'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,0.06)';
    for (let i = 0; i < 300; i++) g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    g.fillStyle = '#ffffff';
    for (let i = 0; i <= lanes; i++) { const x = (i / lanes) * (w - 8) + 4; g.fillRect(x - 2, 0, 4, h); }
  });
  trackTex.wrapT = THREE.RepeatWrapping;
  grp.add(stripMesh(path, -40, L + 80, -W / 2, W / 2, 0.02, new THREE.MeshLambertMaterial({ map: trackTex }), 10));
  // nomor lajur
  const numTex = canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = '#d9573b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.font = 'bold 44px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i <= lanes; i++) { const x = (i / lanes) * (w - 8) + 4; g.fillRect(x - 2, 0, 4, h); }
    for (let i = 0; i < lanes; i++) g.fillText(String(i + 1), ((i + 0.5) / lanes) * (w - 8) + 4, h / 2);
  });
  grp.add(stripMesh(path, 3, 7, -W / 2, W / 2, 0.04, new THREE.MeshBasicMaterial({ map: numTex }), 4, 4));
  grp.add(stripMesh(path, -40, L + 80, -W / 2 - 3, -W / 2, 0.03, new THREE.MeshLambertMaterial({ color: '#7c3aed' })));
  grp.add(stripMesh(path, -40, L + 80, W / 2, W / 2 + 3, 0.03, new THREE.MeshLambertMaterial({ color: '#2dd4bf' })));
  const M = new Merger();
  // tribun
  const crowdPts = [];
  for (const s of [-1, 1]) {
    for (let st = 0; st < 6; st++) {
      const off = s * (W / 2 + 6 + st * 1.6);
      const [x0, z0] = placeAlong(path, -60, off), [x1, z1] = placeAlong(path, L + 100, off);
      M.add(G.box(1.6, 1, 1), '#b8c1d1', mat4((x0 + x1) / 2, 0.6 + st * 1.0, (z0 + z1) / 2, 0, 0, 0, 1, 1 + st * 2, Math.abs(z1 - z0)));
      for (let d = -55; d < L + 95; d += 1.15) if (srand() < 0.82) { const [x, z] = placeAlong(path, d, off); crowdPts.push([x, 1.6 + st * 2.0 + srange(0, 0.2), z]); }
    }
    // papan iklan warna-warni
    const cols = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6'];
    for (let d = -40, k = 0; d < L + 80; d += 8, k++) { const [x, z, r] = placeAlong(path, d, s * (W / 2 + 4)); M.add(G.box(0.4, 1.4, 7.6), cols[k % cols.length], mat4(x, 0.7, z, 0, r, 0)); }
    for (let d = 0; d < L + 80; d += 90) { const [x, z] = placeAlong(path, d, s * (W / 2 + 18)); M.add(G.box(0.8, 26, 0.8), '#94a3b8', mat4(x, 13, z)); M.add(G.box(4, 2.4, 1.2), '#f8fafc', mat4(x, 26.5, z)); }
  }
  for (let i = 0; i < 18; i++) {
    const d = srange(-100, L + 300), s = srand() < 0.5 ? -1 : 1;
    const [x, z] = placeAlong(path, d, s * srange(160, 300));
    const h = srange(60, 130), w = h * srange(0.8, 1.2);
    M.add(G.cone(1, 1, 4), '#8fc4ee', mat4(x, h / 2 - 2, z, 0, srand() * 3, 0, w, h, w));
    M.add(G.cone(1, 1, 4), '#f5fbff', mat4(x, h * 0.82, z, 0, srand() * 3, 0, w * 0.36, h * 0.36, w * 0.36));
  }
  gantry(grp, M, path, L, W + 6, '🏁 FINISH', { bg: '#b91c1c' });
  for (const [txt, f] of [['SEMANGAT JUARA!', 0.3], ['AYO LARI!', 0.6], ['HAMPIR SAMPAI!', 0.88]]) {
    for (const s of [-1, 1]) {
      const [x, z, r] = placeAlong(path, L * f, s * (W / 2 + 9));
      const b = bannerMesh(txt, 14, 3.5, { bg: '#1d4ed8', border: '#ffffff' });
      b.position.set(x, 9, z); b.rotation.y = r + Math.PI / 2 * -s + Math.PI; grp.add(b);
    }
  }
  const ck = checkerTex(); ck.wrapS = THREE.RepeatWrapping; ck.repeat.set(3, 1);
  lineAcross(grp, path, L, W, ck, 0.05);
  lineAcross(grp, path, 0, W, canvasTex(8, 8, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 8, 8); }), 0.05, 0.6);
  grp.add(M.build());
  // penonton (instanced)
  const geo = G.box(0.7, 1.1, 0.6);
  const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: '#ffffff' }), crowdPts.length);
  const pal = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#14b8a6', '#fde047', '#f97316', '#ffffff'];
  crowdPts.forEach(([x, y, z], i) => { im.setMatrixAt(i, mat4(x, y, z)); im.setColorAt(i, _c.set(pal[(srand() * pal.length) | 0])); });
  grp.add(im);
  grp.add(clouds(30, 0, 70, 120, () => { const d = srange(-100, L + 200); return placeAlong(path, d, srange(-250, 250)); }));
}

// ------------------------------------------------- bayangan & jejak air ---
function shadowCrowd(grp, max, color = '#000000') {
  const im = new THREE.InstancedMesh(new THREE.CircleGeometry(0.75, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false }), max);
  im.frustumCulled = false; im.count = 0; grp.add(im);
  return { im, dispose() { grp.remove(im); im.geometry.dispose(); im.material.dispose(); im.dispose(); } };
}
function updateShadows(sc, list, fn) {
  const n = Math.min(list.length, sc.im.instanceMatrix.count);
  sc.im.count = n;
  for (let i = 0; i < n; i++) { const [x, y, z, s] = fn(list[i]); _m.compose(_v.set(x, y, z), _q.identity(), _s.set(s, 1, s * (s > 1 ? 1.5 : 1))); if (s > 1) { _q.setFromEuler(_e.set(0, list[i].wh ?? list[i].r, 0)); _m.compose(_v.set(x, y, z), _q, _s.set(s * 0.9, 1, s * 1.6)); } sc.im.setMatrixAt(i, _m); }
  sc.im.instanceMatrix.needsUpdate = true;
}
function wakeCrowd(grp, max) {
  const g = new THREE.PlaneGeometry(3, 7).rotateX(-Math.PI / 2).translate(0, 0, -5);
  const tex = canvasTex(64, 128, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.85)');
    c.strokeStyle = gr; c.lineWidth = 7;
    c.beginPath(); c.moveTo(4, 0); c.lineTo(w / 2 - 6, h); c.moveTo(w - 4, 0); c.lineTo(w / 2 + 6, h); c.stroke();
    c.fillStyle = gr; c.globalAlpha = 0.35; c.fillRect(w / 2 - 8, h * 0.3, 16, h * 0.7);
  });
  const im = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }), max);
  im.frustumCulled = false; im.count = 0; grp.add(im);
  return { im, dispose() { grp.remove(im); g.dispose(); im.material.dispose(); im.dispose(); } };
}
function updateWakes(wc, list) {
  const n = Math.min(list.length, wc.im.instanceMatrix.count);
  wc.im.count = n;
  for (let i = 0; i < n; i++) {
    const e = list[i];
    const s = Math.min(1, e.v * 0.06);
    _m.compose(_v.set(e.wx, 0.02, e.wz), _q.setFromEuler(_e.set(0, e.wh, 0)), _s.set(0.5 + s * 0.6, 1, 0.02 + s));
    wc.im.setMatrixAt(i, _m);
  }
  wc.im.instanceMatrix.needsUpdate = true;
}
