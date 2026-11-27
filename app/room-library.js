/*! Lamplit 1.4.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// The Reading Room: a vaulted library hall after dark. Rain runs down tall
// arched windows in front of a painted night city, green banker's lamps glow
// along three long oak tables, and thousands of book spines climb towards a
// coffered vault. Everything is built and painted here in code: the
// architecture, every texture, the rain-on-glass shader and the city behind
// it, the dust and the light shafts.
//
// Contract: docs/issue533/study-with-me-rooms-3d/architecture.md. Units are
// metres and the floor is y = 0. The hall runs along X (22 m) and is 12 m wide
// along Z: tall windows in the north wall (z = -6), the gallery on the south
// wall (z = +6), the door in the west wall (x = -11), the clock on the east.
// Art notes: docs/issue533/study-with-me-rooms-3d/art-library.md.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export const ROOM = {
  id: "library",
  title: "The Reading Room",
  line: "A vaulted library after dark. Rain on tall windows, a green lamp on every desk.",
  seats: 24,
};

// The room's staff (people.js draws them; they are not people and take no
// desk). A stop is [x, z, facing, act, seconds, how]: staffPath in people.js.
// The librarian pushes a trolley along the windows, between the two ladders,
// east and back west, and at each stop carries a book to the cases. The
// attendant walks the runner with a book from the door to the east end and
// back, and looks along each table on the way and up at the gallery.
const SHELVE = (x, f) => [[x, -3.9, f, "take", 3, 1], [x, -5.2, 3.142, "reach", 3.5, 2], [x, -3.9, f, "idle", 1, 0]];
export const STAFF = [
  {
    role: "librarian",
    look: { skin: 1, hair: 4, hairColor: 5, top: 3, topColor: 0, extra: 1 },
    wear: ["vest", "#1f3d2a"],
    left: ["tome", "#6d2f2a"],
    cart: true,
    route: [
      [-4.44, -3.9, 1.571, "idle", 2.5, 0],
      ...SHELVE(-0.9, 1.571),
      ...SHELVE(4.2, 1.571),
      [4.34, -3.3, null, "idle", 0.8, 0],
      [5.29, -3.3, null, "idle", 0.8, 0],
      [5.24, -3.9, -1.571, "idle", 1.5, 0],
      ...SHELVE(0.9, -1.571),
      [-3.4, -3.9, -1.571, "idle", 1.5, 1],
      [-3.54, -3.3, null, "idle", 0.8, 0],
      [-4.49, -3.3, null, "idle", 0.8, 0],
    ],
  },
  {
    role: "attendant",
    look: { skin: 5, hair: 1, hairColor: 0, top: 3, topColor: 0, extra: 0 },
    wear: ["vest", "#5a1f1b"],
    left: ["tome", "#2c4566"],
    route: [
      [-9.7, 2.6, 1.571, "idle", 3, 2],
      [-6, 2.15, 3.142, "look", 3.5, 2],
      [0, 2.15, 3.142, "look", 3.5, 2],
      [6, 2.15, 3.142, "look", 3.5, 2],
      [9.6, 2.6, 1.571, "idle", 2.5, 2],
      [3, 3.05, 0, "look", 3, 2],
      [-3, 3.05, 0, "look", 3, 2],
    ],
  },
];

// Palette (sRGB). Darkest dark: the vault crown and the floor under the
// tables. Brightest: the opal inside of a lit shade and the city's windows.
const PAL = {
  night: 0x06080c,
  fog: 0x140d09,
  plaster: 0xb7a283,
  oak: 0x4c2f1b,
  parquet: 0x6a4527,
  rug: 0x5c1913,
  rugBorder: 0x17223a,
  gilt: 0xc9a052,
  brass: 0xc9a25c,
  iron: 0x17120e,
  shade: 0x093a1f,
  leather: 0x1f3d2a,
  chairLeather: 0x4b1a13,
  lamp: 0xffc48c, // 2700 K
  moon: 0x7393d6,
};

// Layout. The three tables run across the hall (along Z) so every reader
// looks down the hall towards a lunette window or the warm door.
const HX = 11; // half length
const HZ = 6; // half width
const SPRING = 6.6; // where the vault starts
const RISE = 3.0; // vault rise: crown at 9.6 m
const WALL = 0.6; // wall thickness (deep window reveals)
const TABLE_X = [-6, 0, 6];
const TABLE = { z: -0.9, len: 4.2, depth: 1.3, top: 0.68 };
const SEAT_Y = 0.42;
const WIN = { xs: [-8.25, -2.75, 2.75, 8.25], half: 1.0, sill: 1.0, spring: 5.0 };
const GAL = { y: 3.3, under: 3.1, front: 4.72 };
const DOOR = { z: 2.6, half: 1.1, spring: 3.4 };
const RUG = { z: 2.6, half: 0.78, x0: -10.4, x1: 10.4 };
const LUN = { a: 3.8, b: 2.3, y: 6.8 };
const CASE_D = 0.4; // bookcase depth
const PITCH = 0.38; // shelf pitch
const POOL_GAIN = 6; // a lit lamp's light on the desk under it

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

/** A transform from position, Euler angles (YXZ order) and scale. */
function M(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ"));
  return new THREE.Matrix4().compose(V3(x, y, z), q, V3(sx, sy, sz));
}

// Wall frames: u runs along the wall (left to right seen from inside), v is
// up, w points into the room from the wall's inner face.
const FRAMES = {
  north: { o: [0, -HZ], u: [1, 0], n: [0, 1] },
  south: { o: [0, HZ], u: [-1, 0], n: [0, -1] },
  east: { o: [HX, 0], u: [0, 1], n: [-1, 0] },
  west: { o: [-HX, 0], u: [0, -1], n: [1, 0] },
};
function frameM(f, u = 0, v = 0, w = 0) {
  const U = V3(f.u[0], 0, f.u[1]);
  const N = V3(f.n[0], 0, f.n[1]);
  const m = new THREE.Matrix4().makeBasis(U, V3(0, 1, 0), N);
  m.setPosition(f.o[0] + U.x * u + N.x * w, v, f.o[1] + U.z * u + N.z * w);
  return m;
}

/**
 * Static parts gathered per material and merged into one mesh. Parts get
 * box-projected UVs in metres with the grain along their longest side, so a
 * shelf board and a column share one wood texture without stretching.
 */
class Bin {
  constructor(scale = 1) {
    this.parts = [];
    this.scale = scale;
  }
  /** `ao`: a constant or a function of the part's local position, baked into vertex colours. */
  add(geo, m = null, uv = "auto", ao = 1) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (uv === "auto" || !g.attributes.uv) autoUV(g, this.scale);
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = typeof ao === "function" ? ao(p.getX(i), p.getY(i), p.getZ(i)) : ao;
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    if (m) g.applyMatrix4(m);
    this.parts.push(g);
    return g;
  }
  box(w, h, d, m, ao = 1) {
    return this.add(new THREE.BoxGeometry(w, h, d), m, "auto", ao);
  }
  /** Merge everything; `ao(x, y, z)` in world space multiplies what the parts baked. */
  build(ao) {
    if (!this.parts.length) return null;
    const g = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts = [];
    if (ao) bakeAO(g, ao);
    g.computeBoundingSphere();
    return g;
  }
}

function autoUV(g, scale) {
  g.computeBoundingBox();
  const size = g.boundingBox.getSize(V3());
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  const dims = [size.x, size.y, size.z];
  for (let i = 0; i < p.count; i++) {
    const c = [p.getX(i), p.getY(i), p.getZ(i)];
    const a = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    const axis = a[0] > a[1] && a[0] > a[2] ? 0 : a[1] > a[2] ? 1 : 2;
    const [p1, p2] = [0, 1, 2].filter((k) => k !== axis);
    const long = dims[p1] >= dims[p2] ? p1 : p2;
    const other = long === p1 ? p2 : p1;
    uv[i * 2] = c[long] / scale;
    uv[i * 2 + 1] = c[other] / scale + axis * 0.37;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/** Multiply soft occlusion into the vertex colours from a function of world position. */
function bakeAO(g, ao) {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  let c = g.attributes.color;
  if (!c) {
    c = new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(1), 3);
    g.setAttribute("color", c);
  }
  for (let i = 0; i < p.count; i++) {
    const k = ao(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i));
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
}

/** Occlusion of the hall itself: corners, the floor line, under the gallery, the crown. */
function hallAO(x, y, z) {
  const wall = Math.min(HX - Math.abs(x), HZ - Math.abs(z));
  let k = mix(0.5, 1, smooth(0, 0.7, y)) * mix(0.72, 1, smooth(0, 1.2, wall + y * 0.3));
  if (z > GAL.front - 0.05 && y < GAL.under + 0.01) k *= mix(0.6, 0.88, smooth(HZ, GAL.front, z));
  k *= mix(1, 0.6, smooth(8.2, 9.6, y));
  return k;
}

/** A moulding: a 2D profile [w, v] (bottom to top) swept along local X. */
function sweep(profile, len) {
  const pos = [];
  const uv = [];
  let acc = 0;
  for (let i = 0; i < profile.length - 1; i++) {
    const [w0, v0] = profile[i];
    const [w1, v1] = profile[i + 1];
    const s = Math.hypot(w1 - w0, v1 - v0);
    pos.push(0, v0, w0, len, v0, w0, len, v1, w1, 0, v0, w0, len, v1, w1, 0, v1, w1);
    uv.push(0, acc, len, acc, len, acc + s, 0, acc, len, acc + s, 0, acc + s);
    acc += s;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

/** Points on the semi-ellipse of the vault (or any arch) at parameter th in [0, PI]. */
const ellipse = (a, b, th) => [a * Math.cos(th), b * Math.sin(th)];

/** An arch outline for a Shape: two jambs and a semicircle (or semi-ellipse). */
function archPath(path, cu, v0, half, spring, rise = half, seg = 24) {
  path.moveTo(cu - half, v0);
  path.lineTo(cu + half, v0);
  if (spring > v0) path.lineTo(cu + half, spring);
  for (let i = 1; i <= seg; i++) {
    const th = (i / seg) * Math.PI;
    path.lineTo(cu + half * Math.cos(th), spring + rise * Math.sin(th));
  }
  path.lineTo(cu - half, v0);
  return path;
}

// ---------------------------------------------------------------- textures
// Painted once at build time on canvases. `S` is the size on high quality
// (halved on phones). Colour maps are sRGB; height and normal data are not.

const hsl = (h, s, l, a = 1) => `hsla(${h.toFixed(1)},${(s * 100).toFixed(1)}%,${(l * 100).toFixed(1)}%,${a})`;

/** Wavy grain lines along a plank (horizontal when `along` is "x"). */
function grain(ctx, r, x, y, w, h, along, count, dark = "28,15,7", light = "150,104,58") {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  for (let i = 0; i < count; i++) {
    ctx.strokeStyle = `rgba(${r() < 0.6 ? dark : light},${(0.06 + r() * 0.14).toFixed(3)})`;
    ctx.lineWidth = 0.5 + r() * 1.6;
    const off = r();
    const amp = r() * 2.2;
    const fr = 0.5 + r() * 2.5;
    const ph = r() * 6.283;
    ctx.beginPath();
    for (let s = 0; s <= 20; s++) {
      const k = s / 20;
      const wob = Math.sin(k * fr * 6.283 + ph) * amp;
      if (along === "x") ctx.lineTo(x + k * w, y + off * h + wob);
      else ctx.lineTo(x + off * w + wob, y + k * h);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Herringbone oak parquet, one 0.84 m tile (2 plank lengths), drawn seamless. */
function texParquet(kit, S) {
  const L = 0.42;
  const Wd = L / 6;
  const T = 2 * L;
  const px = S / T;
  return kit.canvasTexture(S, S, (ctx) => {
    ctx.fillStyle = "#1c1009";
    ctx.fillRect(0, 0, S, S);
    const seen = new Map();
    for (let n = -3; n <= 3; n++)
      for (let m = -14; m <= 14; m++) {
        const x = m * Wd + n * L;
        const y = m * Wd - n * L;
        for (const [px0, py0, w, h] of [[x, y, L, Wd], [x + L, y + Wd - L, Wd, L]]) {
          const kx = ((px0 % T) + T) % T;
          const ky = ((py0 % T) + T) % T;
          const key = `${Math.round(kx * 1e4)}:${Math.round(ky * 1e4)}:${w > h ? 1 : 0}`;
          if (!seen.has(key)) seen.set(key, [kx, ky, w, h, key]);
        }
      }
    for (const [kx, ky, w, h, key] of seen.values()) {
      const r = kit.rng(key);
      const tone = r();
      const fill = hsl(24 + r() * 8, 0.42 + r() * 0.14, 0.2 + tone * 0.11);
      const sx = r();
      for (const ox of [-S, 0, S])
        for (const oy of [-S, 0, S]) {
          const X = kx * px + ox;
          const Y = ky * px + oy;
          const Wp = w * px;
          const Hp = h * px;
          if (X > S || Y > S || X + Wp < 0 || Y + Hp < 0) continue;
          ctx.fillStyle = fill;
          ctx.fillRect(X + 1, Y + 1, Wp - 2, Hp - 2);
          const g = kit.rng(key + "g");
          grain(ctx, g, X + 1, Y + 1, Wp - 2, Hp - 2, w > h ? "x" : "y", 9 + Math.floor(sx * 6));
          // a soft sheen across each plank where the varnish has worn
          const lg = w > h ? ctx.createLinearGradient(X, Y, X, Y + Hp) : ctx.createLinearGradient(X, Y, X + Wp, Y);
          lg.addColorStop(0, "rgba(0,0,0,0.16)");
          lg.addColorStop(0.5, "rgba(255,220,170,0.035)");
          lg.addColorStop(1, "rgba(0,0,0,0.2)");
          ctx.fillStyle = lg;
          ctx.fillRect(X + 1, Y + 1, Wp - 2, Hp - 2);
        }
    }
  });
}

/** Warm lime plaster with soft mottling. */
function texPlaster(kit, S) {
  const nz = kit.noise(11);
  return kit.canvasTexture(S, S, (ctx, w, h) =>
    kit.paintPixels(ctx, w, h, (x, y, out) => {
      const f = nz.fbm((x / w) * 6, (y / h) * 6, 4, 6);
      const g = nz.noise((x / w) * 48, (y / h) * 48, 48);
      const v = 0.84 + (f - 0.5) * 0.3 + (g - 0.5) * 0.06;
      out[0] = 186 * v;
      out[1] = 165 * v;
      out[2] = 134 * v;
    }),
  );
}

/** Dark-stained quarter-sawn oak: grain along u, with the pale ray flecks. */
function texOak(kit, S, light = 1) {
  const nz = kit.noise(23);
  return kit.canvasTexture(S, S, (ctx, w, h) => {
    kit.paintPixels(ctx, w, h, (x, y, out) => {
      const u = x / w;
      const v = y / h;
      const warp = nz.fbm(u * 3, v * 5, 3, 3) * 5;
      const ring = 0.5 + 0.5 * Math.sin((v * 34 + warp) * 6.2832);
      const fine = nz.noise(u * 6, v * 180, 6);
      const k = (0.78 + ring * 0.2 + (fine - 0.5) * 0.22) * light;
      out[0] = 80 * k;
      out[1] = 50 * k;
      out[2] = 29 * k;
    });
    const r = kit.rng("oak-fleck");
    for (let i = 0; i < 260 * (S / 1024) ** 2; i++) {
      ctx.fillStyle = `rgba(170,120,70,${(0.05 + r() * 0.08).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, 3 + r() * 14, 0.6 + r() * 1.6, (r() - 0.5) * 0.15, 0, 6.283);
      ctx.fill();
    }
  });
}

/** The varnished table top: grain along the length, a green leather inlay down the middle. */
function texTop(kit, S) {
  const W = S / 2;
  const Hh = Math.round(S * 1.6);
  const nz = kit.noise(31);
  return kit.canvasTexture(W, Hh, (ctx, w, h) => {
    kit.paintPixels(ctx, w, h, (x, y, out) => {
      const u = x / w;
      const v = y / h;
      const warp = nz.fbm(u * 4, v * 2, 3, 4) * 4;
      const ring = 0.5 + 0.5 * Math.sin((u * 22 + warp) * 6.2832);
      const fine = nz.noise(u * 140, v * 5, 140);
      const k = 0.8 + ring * 0.2 + (fine - 0.5) * 0.18;
      out[0] = 104 * k;
      out[1] = 63 * k;
      out[2] = 34 * k;
    });
    // the leather inlay: 0.31 m wide, outside every reader's working area
    const a = w * (0.5 - 0.12);
    const b = w * 0.24;
    const m = 18 * (S / 1024);
    ctx.fillStyle = "#1a120a";
    ctx.fillRect(a - 2, m - 2, b + 4, h - 2 * m + 4);
    ctx.fillStyle = hsl(146, 0.33, 0.15);
    ctx.fillRect(a, m, b, h - 2 * m);
    const r = kit.rng("inlay");
    for (let i = 0; i < 2400 * (S / 1024); i++) {
      ctx.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "120,150,120"},${(r() * 0.08).toFixed(3)})`;
      ctx.fillRect(a + r() * b, m + r() * (h - 2 * m), 1 + r() * 3, 1 + r() * 3);
    }
    ctx.strokeStyle = "rgba(201,160,82,0.75)";
    ctx.lineWidth = Math.max(1, 2 * (S / 1024));
    ctx.strokeRect(a + 7 * (S / 1024), m + 7 * (S / 1024), b - 14 * (S / 1024), h - 2 * m - 14 * (S / 1024));
  });
}

/** Clearcoat (red) and roughness (green) for the tops: varnished oak, matte leather. */
function texTopSheen(kit) {
  return kit.canvasTexture(64, 256, (ctx, w, h) => {
    ctx.fillStyle = "rgb(255,108,0)"; // clearcoat 1, roughness 0.34 of 0.8
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgb(0,255,0)";
    ctx.fillRect(w * 0.38, h * 0.011, w * 0.24, h * 0.978);
  }, { srgb: false, anisotropy: 4 });
}

/** The long runner: oxblood field, navy border with a gilt vine, worn down the middle. */
function texRug(kit, S) {
  const W = S / 2;
  const Hh = S * 4;
  const nz = kit.noise(41);
  return kit.canvasTexture(W, Hh, (ctx, w, h) => {
    const bw = w * 0.13;
    const end = w * 0.12;
    kit.paintPixels(ctx, w, h, (x, y, out) => {
      const f = nz.fbm((x / w) * 3, (y / h) * 40, 3);
      const wear = smooth(0.45, 0.75, nz.fbm((x / w) * 2 + 7, (y / h) * 18, 3)) * smooth(bw * 1.4, w * 0.5, Math.min(x, w - x));
      const inBorder = x < bw || x > w - bw || y < end || y > h - end;
      const base = inBorder ? [23, 34, 58] : [92, 25, 19];
      const k = 0.85 + (f - 0.5) * 0.35;
      for (let c = 0; c < 3; c++) out[c] = mix(base[c] * k, [128, 92, 76][c] * k, wear * (inBorder ? 0.3 : 0.55));
    });
    const lw = Math.max(1, w / 180);
    ctx.strokeStyle = "rgba(205,182,140,0.85)";
    ctx.lineWidth = lw;
    ctx.strokeRect(bw, end, w - 2 * bw, h - 2 * end);
    ctx.strokeRect(bw * 0.18, end * 0.4, w - bw * 0.36, h - end * 0.8);
    // gilt vine in the long borders
    ctx.strokeStyle = "rgba(176,132,62,0.9)";
    ctx.lineWidth = lw * 1.6;
    for (const cx of [bw / 2, w - bw / 2]) {
      ctx.beginPath();
      for (let y = end; y <= h - end; y += 4) ctx.lineTo(cx + Math.sin(y / (bw * 0.9)) * bw * 0.22, y);
      ctx.stroke();
    }
    // lozenge lattice in the field
    const step = (w - 2 * bw) * 0.9;
    for (let y = end + step * 0.6; y < h - end - step * 0.4; y += step) {
      const cx = w / 2;
      ctx.fillStyle = "rgba(122,42,32,0.55)";
      ctx.strokeStyle = "rgba(40,10,8,0.75)";
      ctx.lineWidth = lw * 2;
      ctx.beginPath();
      ctx.moveTo(cx, y - step * 0.42);
      ctx.lineTo(cx + (w - 2 * bw) * 0.34, y);
      ctx.lineTo(cx, y + step * 0.42);
      ctx.lineTo(cx - (w - 2 * bw) * 0.34, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(200,170,120,0.5)";
      ctx.beginPath();
      ctx.arc(cx, y, (w - 2 * bw) * 0.05, 0, 6.283);
      ctx.fill();
    }
    // fringe at both ends
    ctx.fillStyle = "#cbb894";
    for (let x = 0; x < w; x += 3) {
      ctx.fillRect(x, 0, 1.4, end * 0.3);
      ctx.fillRect(x, h - end * 0.3, 1.4, end * 0.3);
    }
  });
}

/** One coffer of the vault (colour and normal map from the same height field). */
function texCoffer(kit, S) {
  const height = (u, v) => {
    const d = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5));
    const r = Math.hypot(u - 0.5, v - 0.5);
    const petals = 0.8 + 0.2 * Math.cos(8 * Math.atan2(v - 0.5, u - 0.5));
    return 0.3 + 0.35 * smooth(0.3, 0.33, d) + 0.35 * smooth(0.405, 0.43, d) + 0.3 * smooth(0.1, 0.02, r / petals);
  };
  const map = kit.canvasTexture(S, S, (ctx, w, h) =>
    kit.paintPixels(ctx, w, h, (x, y, out) => {
      const u = x / w;
      const v = 1 - y / h;
      const d = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5));
      const r = Math.hypot(u - 0.5, v - 0.5);
      const hh = height(u, v);
      const recess = 1 - smooth(0.29, 0.33, d);
      const cornerAO = smooth(0.24, 0.3, d) * recess; // shadow where the recess meets its frame
      let c = [178, 156, 124].map((k) => k * (0.62 + 0.38 * hh) * (1 - cornerAO * 0.35));
      c = c.map((k, i) => mix(k, [104, 80, 58][i], recess * 0.55));
      const gold = Math.max(smooth(0.1, 0.06, r), 1 - smooth(0.004, 0.009, Math.abs(d - 0.36)));
      for (let i = 0; i < 3; i++) out[i] = mix(c[i], [201, 158, 80][i] * (0.75 + 0.25 * hh), gold);
    }),
  );
  const normal = kit.canvasTexture(
    S,
    S,
    (ctx, w, h) =>
      kit.paintPixels(ctx, w, h, (x, y, out) => {
        const u = x / w;
        const v = 1 - y / h;
        const e = 1.5 / w;
        const dx = (height(u + e, v) - height(u - e, v)) / (2 * e);
        const dy = (height(u, v + e) - height(u, v - e)) / (2 * e);
        const k = 0.045;
        const n = V3(-dx * k, -dy * k, 1).normalize();
        out[0] = (n.x * 0.5 + 0.5) * 255;
        out[1] = (n.y * 0.5 + 0.5) * 255;
        out[2] = (n.z * 0.5 + 0.5) * 255;
      }),
    { srgb: false },
  );
  return { map, normal };
}

/**
 * Book spines: 8 designs and one cell of page edges and plain cloth, in two
 * rows of the same layout: colour on top, below it a mask that says where
 * each book's own cloth colour shows (white) and where gilt and labels keep
 * their colour (black).
 */
function texBooks(kit, S) {
  const CW = S / 8;
  const CH = S / 2;
  return kit.canvasTexture(CW * 9, CH * 2, (ctx) => {
    const r = kit.rng("spines");
    const both = (x, y, w, h, colour, tint) => {
      ctx.fillStyle = colour;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = tint ? "#fff" : "#000";
      ctx.fillRect(x, y + CH, w, h);
    };
    // gilt is green in the mask row: it keeps its colour and takes a metal's shine
    const gilt = (x, y, w, h) => {
      both(x, y, w, h, "#c9a052", false);
      ctx.fillStyle = "#0f0";
      ctx.fillRect(x, y + CH, w, h);
    };
    const u = CW / 128;
    /** A stamped title (gilt) or a typed one (ink on a label), across or down the spine. */
    const word = (str, cx, cy, px, down, ink) => {
      for (const [dy, colour] of ink ? [[0, ink]] : [[0, "#c9a052"], [CH, "#0f0"]]) {
        ctx.save();
        ctx.translate(cx, cy + dy);
        if (down) ctx.rotate(Math.PI / 2);
        ctx.font = `600 ${px * u}px "Fraunces Variable", Georgia, serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = colour;
        ctx.fillText(str, 0, 0);
        ctx.restore();
      }
    };
    /** The library's shelf mark: a paper label near the foot of the spine. */
    const shelfMark = (x0, a, b) => {
      both(x0 + CW * 0.16, CH * 0.81, CW * 0.68, CH * 0.075, "#bdb08f", false);
      word(a, x0 + CW / 2, CH * 0.833, 17, false, "rgba(30,22,16,0.9)");
      word(b, x0 + CW / 2, CH * 0.865, 15, false, "rgba(30,22,16,0.9)");
    };
    for (let i = 0; i < 8; i++) {
      const x0 = i * CW;
      both(x0, 0, CW, CH, "rgb(214,214,214)", true);
      // rounded spine: darker towards both edges (tinted with the cloth)
      const lg = ctx.createLinearGradient(x0, 0, x0 + CW, 0);
      lg.addColorStop(0, "rgba(0,0,0,0.45)");
      lg.addColorStop(0.22, "rgba(255,255,255,0.10)");
      lg.addColorStop(0.5, "rgba(255,255,255,0.16)");
      lg.addColorStop(0.8, "rgba(0,0,0,0.05)");
      lg.addColorStop(1, "rgba(0,0,0,0.5)");
      ctx.fillStyle = lg;
      ctx.fillRect(x0, 0, CW, CH);
      for (let k = 0; k < 90; k++) {
        ctx.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "255,255,255"},${(r() * 0.1).toFixed(3)})`;
        ctx.fillRect(x0 + r() * CW, r() * CH, 1 + r() * 2, 1 + r() * 4);
      }
      const m = CW * 0.08;
      const band = (y, hh) => gilt(x0 + m, y, CW - 2 * m, hh);
      if (i === 0 || i === 3 || i === 6) {
        band(CH * 0.06, CH * 0.012);
        band(CH * 0.085, CH * 0.006);
        band(CH * 0.9, CH * 0.012);
      }
      if (i === 0) word("BOTANY", x0 + CW / 2, CH * 0.42, 40, true);
      if (i === 0) shelfMark(x0, "581", "BOT");
      if (i === 6) word("LOGIC", x0 + CW / 2, CH * 0.28, 27);
      if (i === 7) word("IV", x0 + CW / 2, CH * 0.66, 34);
      if (i === 5) word("VERSE", x0 + CW / 2, CH * 0.3, 40, true);
      if (i === 5) shelfMark(x0, "821", "VER");
      if (i === 1 || i === 6) {
        // raised bands with gilt rules between them
        for (const y of [0.18, 0.36, 0.54, 0.72]) {
          both(x0, CH * y, CW, CH * 0.03, "rgb(150,150,150)", true);
          both(x0, CH * y, CW, CH * 0.008, "rgb(250,250,250)", true);
          band(CH * (y - 0.02), CH * 0.004);
          band(CH * (y + 0.045), CH * 0.004);
        }
      }
      if (i === 1 || i === 4) {
        both(x0 + m, CH * 0.22, CW - 2 * m, CH * 0.11, i === 1 ? "#1c130d" : "#6d1b13", false);
        word(i === 1 ? "ANNALS" : "TIDES", x0 + CW / 2, CH * 0.262, i === 1 ? 23 : 28);
        band(CH * 0.232, CH * 0.004);
        band(CH * 0.294, CH * 0.004);
      }
      if (i === 2) {
        both(x0 + m * 1.5, CH * 0.3, CW - 3 * m, CH * 0.26, "#d8cba8", false);
        ctx.fillStyle = "rgba(40,28,20,0.6)";
        ctx.fillRect(x0 + m * 2.5, CH * 0.32, CW - 5 * m, CH * 0.004);
        ctx.fillRect(x0 + m * 2.5, CH * 0.535, CW - 5 * m, CH * 0.004);
        word("LETTERS", x0 + CW / 2, CH * 0.43, 34, true, "rgba(40,28,20,0.85)");
        shelfMark(x0, "826", "LET");
      }
      if (i === 3) {
        word("OPTICS", x0 + CW / 2, CH * 0.5, 44, true);
        for (let k = 0; k < 6; k++) band(CH * (0.15 + k * 0.03), CH * 0.01);
      }
      if (i === 5) both(x0, CH * 0.55, CW, CH * 0.45, "rgb(120,120,120)", true);
      if (i === 5) band(CH * 0.53, CH * 0.02);
      if (i === 7) {
        ctx.fillStyle = "#c9a052";
        ctx.beginPath();
        ctx.arc(x0 + CW / 2, CH * 0.5, CW * 0.18, 0, 6.283);
        ctx.fill();
        ctx.fillStyle = "#0f0";
        ctx.beginPath();
        ctx.arc(x0 + CW / 2, CH * 1.5, CW * 0.18, 0, 6.283);
        ctx.fill();
        band(CH * 0.1, CH * 0.008);
      }
    }
    // page edges (top half of the last cell) and plain cloth (bottom half)
    const x8 = 8 * CW;
    both(x8, 0, CW, CH / 2, "#d3c4a0", false);
    ctx.fillStyle = "rgba(90,70,45,0.35)";
    for (let y = 2; y < CH / 2; y += 3) ctx.fillRect(x8, y, CW, 1);
    both(x8, CH / 2, CW, CH / 2, "rgb(200,200,200)", true);
  });
}

/** The reading-room clock: cream enamel, Roman numerals, lit from behind. */
async function texClock(kit, S) {
  try {
    await document.fonts.load(`600 ${Math.round(S * 0.1)}px "Fraunces Variable"`);
  } catch {
    // the system serif is a fine fallback
  }
  return kit.canvasTexture(S, S, (ctx, w) => {
    const c = w / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, "#f1e6cb");
    g.addColorStop(0.8, "#e2d3ad");
    g.addColorStop(1, "#b9a57c");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, w);
    ctx.strokeStyle = "#1b140e";
    ctx.lineWidth = w * 0.008;
    for (const rr of [0.93, 0.86, 0.6]) {
      ctx.beginPath();
      ctx.arc(c, c, c * rr, 0, 6.283);
      ctx.stroke();
    }
    ctx.fillStyle = "#1b140e";
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * 6.283;
      const big = i % 5 === 0;
      ctx.save();
      ctx.translate(c + Math.sin(a) * c * 0.895, c - Math.cos(a) * c * 0.895);
      ctx.rotate(a);
      ctx.fillRect(-w * (big ? 0.006 : 0.0025), -c * 0.03, w * (big ? 0.012 : 0.005), c * 0.06);
      ctx.restore();
    }
    const nums = ["XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
    ctx.font = `600 ${Math.round(w * 0.085)}px "Fraunces Variable", Georgia, serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    nums.forEach((n, i) => {
      const a = (i / 12) * 6.283;
      ctx.save();
      ctx.translate(c + Math.sin(a) * c * 0.73, c - Math.cos(a) * c * 0.73);
      ctx.rotate(a);
      ctx.fillText(n, 0, 0);
      ctx.restore();
    });
    ctx.fillStyle = "#6b4a22";
    ctx.beginPath();
    ctx.arc(c, c, w * 0.03, 0, 6.283);
    ctx.fill();
  });
}

// The city panorama: 360 degrees of azimuth around the hall, elevation from
// EL0 to EL1 (radians). The glass shader looks it up by view direction, so
// the city sits at infinity and shifts correctly as the camera moves.
const EL0 = -0.42;
const EL1 = 0.95;

function paintCity(kit, S) {
  const W = S;
  const H = Math.round(S * 0.3125);
  const toggles = [];
  const yOf = (deg) => (1 - ((deg * Math.PI) / 180 - EL0) / (EL1 - EL0)) * H;
  const xOf = (az) => (az / 360 + 0.5) * W;
  const uOf = (x) => x / W;
  const vOf = (y) => 1 - y / H;
  const r = kit.rng("city");
  const nz = kit.noise(57);
  const tex = kit.canvasTexture(W, H, (ctx) => {
    // sky and low cloud lit orange from below, painted at half size
    const sky = document.createElement("canvas");
    sky.width = W / 2;
    sky.height = H / 2;
    const sctx = sky.getContext("2d");
    kit.paintPixels(sctx, W / 2, H / 2, (x, y, out) => {
      const el = ((1 - (y * 2) / H) * (EL1 - EL0) + EL0) * 57.2958;
      const u = (x * 2) / W;
      const glow = smooth(22, 0, el);
      const cl = nz.fbm(u * 18, (y / H) * 10, 5, 18);
      const cloud = smooth(0.42, 0.7, cl) * smooth(2, 9, el) * (1 - smooth(34, 52, el) * 0.7);
      const lift = glow * (0.55 + 0.45 * smooth(0.5, 0.75, cl));
      for (let i = 0; i < 3; i++) {
        const sky = el > 14 ? mix([30, 44, 78][i], [10, 15, 33][i], smooth(14, 48, el)) : mix([122, 80, 58][i], [30, 44, 78][i], smooth(0, 14, el));
        out[i] = mix(sky, mix([34, 38, 58][i], [140, 84, 52][i], lift), cloud * 0.85);
      }
    });
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(sky, 0, 0, W, H);
    // aerial haze over the horizon
    const haze = ctx.createLinearGradient(0, yOf(8), 0, yOf(-6));
    haze.addColorStop(0, "rgba(120,70,40,0)");
    haze.addColorStop(0.6, "rgba(120,70,40,0.35)");
    haze.addColorStop(1, "rgba(40,24,18,0.9)");
    ctx.fillStyle = haze;
    ctx.fillRect(0, yOf(8), W, yOf(-24) - yOf(8));
    const sc = W / 2048;
    const windows = (x0, x1, yTop, yBot, p, warm = true) => {
      for (let y = yTop + 3 * sc; y < yBot - 2 * sc; y += 4.5 * sc)
        for (let x = x0 + 2 * sc; x < x1 - 2 * sc; x += 3.6 * sc) {
          if (r() > p) continue;
          const k = r();
          ctx.fillStyle = !warm || k < 0.12 ? "rgba(160,196,255,0.85)" : k < 0.5 ? "rgba(255,206,140,0.95)" : "rgba(214,140,74,0.85)";
          ctx.fillRect(x, y, 2 * sc, 2.4 * sc);
        }
    };
    const skyline = (elLo, elHi, minW, maxW, colour, p, gap) => {
      for (let az = -180; az < 180; ) {
        const w = mix(minW, maxW, r());
        const top = yOf(mix(elLo, elHi, r() ** 1.4));
        const x0 = xOf(az);
        const x1 = xOf(az + w);
        ctx.fillStyle = colour;
        ctx.beginPath();
        ctx.moveTo(x0, H);
        const roof = r();
        if (roof < 0.25) {
          ctx.lineTo(x0, top + 6 * sc);
          ctx.lineTo((x0 + x1) / 2, top - 4 * sc);
          ctx.lineTo(x1, top + 6 * sc);
        } else if (roof < 0.45) {
          ctx.lineTo(x0, top + 5 * sc);
          ctx.lineTo(x0 + 4 * sc, top);
          ctx.lineTo(x1 - 4 * sc, top);
          ctx.lineTo(x1, top + 5 * sc);
        } else {
          ctx.lineTo(x0, top);
          ctx.lineTo(x1, top);
        }
        ctx.lineTo(x1, H);
        ctx.fill();
        if (r() < 0.5) ctx.fillRect(x0 + (x1 - x0) * r(), top - 5 * sc, 2.5 * sc, 6 * sc); // chimney
        ctx.fillStyle = "rgba(150,90,50,0.35)";
        ctx.fillRect(x0, top, x1 - x0, 1);
        if (p > 0) windows(x0, x1, top + 4 * sc, H, p);
        az += w + (r() < gap ? r() * 2 : 0);
      }
    };
    skyline(0.4, 4.2, 1.2, 4.5, "#23191b", 0.05, 0.2);
    // landmarks: a clock tower with a lit face, a dome, a slender spire
    const tower = (az, w, base, top, spire) => {
      const x0 = xOf(az - w / 2);
      const x1 = xOf(az + w / 2);
      ctx.fillStyle = "#17121a";
      ctx.fillRect(x0, yOf(top), x1 - x0, H);
      ctx.beginPath();
      ctx.moveTo(x0 - 2 * sc, yOf(top));
      ctx.lineTo((x0 + x1) / 2, yOf(spire));
      ctx.lineTo(x1 + 2 * sc, yOf(top));
      ctx.fill();
      windows(x0, x1, yOf(top - 1), yOf(base), 0.3);
    };
    tower(-38, 1.7, 0, 13, 21);
    const cg = ctx.createRadialGradient(xOf(-38), yOf(10.6), 0, xOf(-38), yOf(10.6), 9 * sc);
    cg.addColorStop(0, "rgba(255,236,196,1)");
    cg.addColorStop(0.55, "rgba(255,214,150,0.95)");
    cg.addColorStop(1, "rgba(255,200,130,0)");
    ctx.fillStyle = cg;
    ctx.fillRect(xOf(-38) - 10 * sc, yOf(10.6) - 10 * sc, 20 * sc, 20 * sc);
    tower(24, 1.1, 0, 9, 15);
    const dx = xOf(-63);
    ctx.fillStyle = "#18131b";
    ctx.fillRect(xOf(-66), yOf(5.5), xOf(-60) - xOf(-66), H);
    ctx.beginPath();
    ctx.ellipse(dx, yOf(5.5), xOf(-60) - dx, yOf(5.5) - yOf(10.5), 0, Math.PI, 2 * Math.PI);
    ctx.fill();
    ctx.fillRect(dx - 3 * sc, yOf(12), 6 * sc, yOf(10) - yOf(12));
    ctx.fillStyle = "rgba(255,196,120,0.9)";
    for (let k = -5; k <= 5; k++) ctx.fillRect(dx + k * 6 * sc, yOf(4.6), 2.2 * sc, 5 * sc);
    ctx.fillStyle = "rgba(255,190,120,0.25)";
    ctx.fillRect(xOf(-66), yOf(5.6), xOf(-60) - xOf(-66), 2 * sc);
    skyline(-1.5, 3.2, 1.5, 5.5, "#150f14", 0.24, 0.1);
    // the tram viaduct and the street below, with sodium lamps
    ctx.fillStyle = "#0d0a0d";
    ctx.fillRect(0, yOf(0.75), W, yOf(-1) - yOf(0.75));
    ctx.fillStyle = "rgba(255,170,80,0.9)";
    const halo = (x, y, rad, a) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, `rgba(255,178,96,${a})`);
      g.addColorStop(1, "rgba(255,150,70,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - rad, y - rad, 2 * rad, 2 * rad);
    };
    for (let az = -180; az < 180; az += 1.3) {
      halo(xOf(az), yOf(0.5), 7 * sc, 0.16);
      ctx.fillStyle = "rgba(255,190,110,0.95)";
      ctx.fillRect(xOf(az), yOf(0.5), 1.6 * sc, 1.6 * sc);
    }
    skyline(-9, -2.2, 2, 7, "#0c090c", 0.18, 0.05);
    ctx.fillStyle = "rgba(255,160,70,0.85)";
    for (let az = -180; az < 180; az += 2.1) {
      const x = xOf(az + r());
      const y = yOf(-2.3 - r() * 0.4);
      halo(x, y, 10 * sc, 0.2);
      ctx.fillStyle = "rgba(255,180,100,0.95)";
      ctx.fillRect(x, y, 1.8 * sc, 1.8 * sc);
    }
    // windows that switch on and off over time (drawn dark here; the shader lights them)
    for (let i = 0; i < 24; i++) {
      const az = mix(-82, 30, (i + r()) / 24);
      const el = mix(-6, 2.5, r());
      const x = xOf(az);
      const y = yOf(el);
      ctx.fillStyle = "rgba(20,14,16,1)";
      ctx.fillRect(x - 2 * sc, y - 2.4 * sc, 4 * sc, 4.8 * sc);
      toggles.push(new THREE.Vector4(uOf(x), vOf(y), r() * 10, 18 + r() * 40));
    }
  });
  return {
    tex,
    toggles,
    tramV: vOf(yOf(0.95)),
    roadV: vOf(yOf(-2.4)),
    beacon: new THREE.Vector2(uOf(xOf(-38)), vOf(yOf(21.3))),
    res: new THREE.Vector2(W, H),
  };
}

/** The warm passage beyond the west door: a soft vertical glow. */
function texDoorGlow(kit) {
  return kit.canvasTexture(64, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, h, 0, 0);
    g.addColorStop(0, "#5a3218");
    g.addColorStop(0.35, "#c98a4c");
    g.addColorStop(0.7, "#f0c27e");
    g.addColorStop(1, "#7a4a26");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const s = ctx.createLinearGradient(0, 0, w, 0);
    s.addColorStop(0, "rgba(0,0,0,0.55)");
    s.addColorStop(0.5, "rgba(0,0,0,0)");
    s.addColorStop(1, "rgba(0,0,0,0.55)");
    ctx.fillStyle = s;
    ctx.fillRect(0, 0, w, h);
  });
}

// ----------------------------------------------------------------- shaders

const HASH = /* glsl */ `
  float hash12(vec2 p) {
    p = fract(p * vec2(5.3983, 5.4427));
    p += dot(p.yx, p.xy + vec2(21.5351, 14.3137));
    return fract(p.x * p.y * 95.4337);
  }
`;

const FOG = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  float fogAmount(vec3 world) {
    float d = length(world - cameraPosition) * uFogDensity;
    return 1.0 - exp(-d * d);
  }
`;

/**
 * Rain on the windows, written for this room. The glass shows the painted
 * city by view direction; a film of water blurs it (more towards the sill,
 * where condensation gathers). Beads swell and dry in place; runners slide
 * down their lanes in fits and starts and leave a cleared trail with a few
 * stranded beads. Every drop is a tiny lens: the city flips and sharpens
 * through it, its rim goes dark and it catches a glint of the lamps.
 */
function glassMaterial(city, hq, fog) {
  return new THREE.ShaderMaterial({
    defines: { HQ: hq ? 1 : 0, TOGGLES: city.toggles.length },
    uniforms: {
      uCity: { value: city.tex },
      uRes: { value: city.res },
      uTime: { value: 0 },
      uRain: { value: 1 },
      uDetail: { value: 1 },
      uGain: { value: 1.9 },
      uToggle: { value: city.toggles },
      uTramV: { value: city.tramV },
      uRoadV: { value: city.roadV },
      uBeacon: { value: city.beacon },
      uFogColor: { value: fog.color },
      uFogDensity: { value: fog.density },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aGlass;
      varying vec3 vWorld;
      varying vec3 vGlass;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vGlass = aGlass;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      #define EL0 ${EL0.toFixed(3)}
      #define EL1 ${EL1.toFixed(3)}
      uniform sampler2D uCity;
      uniform vec2 uRes, uBeacon;
      uniform float uTime, uRain, uDetail, uGain, uTramV, uRoadV;
      uniform vec4 uToggle[TOGGLES];
      varying vec3 vWorld;
      varying vec3 vGlass;
      ${HASH}
      ${FOG}

      vec2 pano(vec3 d) {
        float az = atan(d.x, -d.z);
        float el = asin(clamp(d.y, -1.0, 1.0));
        return vec2(az * 0.1591549 + 0.5, (el - EL0) / (EL1 - EL0));
      }

      vec3 cityAt(vec2 uv, float blur) {
        float lod = blur * 4.2;
        vec3 c = textureLod(uCity, uv, lod).rgb;
      #if HQ
        vec2 o = exp2(lod) / uRes;
        c = c * 0.4 + 0.15 * (textureLod(uCity, uv + vec2(o.x, 0.4 * o.y), lod).rgb
          + textureLod(uCity, uv - vec2(o.x, 0.4 * o.y), lod).rgb
          + textureLod(uCity, uv + vec2(-0.4 * o.x, o.y), lod).rgb
          + textureLod(uCity, uv - vec2(-0.4 * o.x, o.y), lod).rgb);
      #endif
        // lift what is lit above 1 so the bloom finds the city's lights
        float l = dot(c, vec3(0.3, 0.5, 0.2));
        return c * (1.0 + 1.5 * smoothstep(0.2, 0.75, l) * (1.0 - 0.8 * blur));
      }

      vec3 cityLive(vec2 uv, float blur) {
        vec3 c = vec3(0.0);
        vec2 px = 1.0 / uRes;
        float soft = mix(1.2, 9.0, blur);
        float spread = 1.44 / (soft * soft); // a blurred light spreads its energy, it does not grow brighter
        for (int i = 0; i < TOGGLES; i++) {
          vec4 r = uToggle[i];
          float on = step(0.42, hash12(vec2(float(i) * 7.1, floor(uTime / r.w + r.z))));
          vec2 d = abs(uv - r.xy) / px - vec2(1.6, 2.0);
          c += on * (1.0 - smoothstep(0.0, soft, max(d.x, d.y))) * vec3(1.6, 1.05, 0.5) * sqrt(spread);
        }
        // the tram: lit windows gliding along the viaduct
        float tu = 0.72 - fract(uTime / 64.0 + 0.35) * 0.5;
        vec2 d = (uv - vec2(tu, uTramV)) / px;
        float body = (1.0 - smoothstep(0.0, soft, abs(d.y) - 1.3)) * (1.0 - smoothstep(0.0, soft, abs(d.x - 14.0) - 14.0));
        c += body * (0.35 + 0.65 * step(0.3, fract(d.x / 3.2))) * vec3(1.6, 1.3, 0.9) * sqrt(spread);
        c += exp(-dot(d, d) / (2.0 * soft * soft)) * vec3(3.0, 2.7, 2.2) * spread;
        // now and then a blue spark from the overhead wire
        float sp = step(0.94, hash12(vec2(floor(uTime * 3.0), 4.2)));
        vec2 ds = d - vec2(6.0, 5.0);
        c += sp * exp(-dot(ds, ds) / (3.0 * soft * soft)) * vec3(1.6, 2.2, 3.6) * spread;
        // traffic in the street: headlights one way, tail lights the other
        for (int i = 0; i < 10; i++) {
          float fi = float(i);
          float dir = mod(fi, 2.0) < 0.5 ? 1.0 : -1.0;
          float u = 0.22 + 0.56 * fract(hash12(vec2(fi, 3.7)) + dir * uTime * (0.003 + 0.004 * hash12(vec2(fi, 9.1))));
          vec2 dc = (uv - vec2(u, uRoadV + dir * 0.6 * px.y)) / px;
          c += exp(-dot(dc, dc) / (1.4 * soft * soft)) * (dir > 0.0 ? vec3(2.2, 1.9, 1.5) : vec3(2.0, 0.25, 0.1)) * spread;
        }
        // the beacon on the clock tower's spire
        vec2 db = (uv - uBeacon) / px;
        c += step(fract(uTime / 1.8), 0.12) * exp(-dot(db, db) / (soft * soft)) * vec3(4.0, 0.3, 0.1) * spread;
        return c;
      }

      // beads: each cell may hold one that swells and dries on its own cycle
      vec3 beads(vec2 p, float t) {
        vec2 id = floor(p);
        vec2 f = fract(p) - 0.5;
        float n1 = hash12(id);
        float n2 = hash12(id + 7.31);
        float n3 = hash12(id + 3.17);
        float life = fract(t * (0.015 + 0.04 * n3) + n1);
        float size = (0.1 + 0.2 * n2) * smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.7, 1.0, life)) * step(0.3, n3);
        vec2 d = f - (vec2(n1, n2) - 0.5) * 0.5;
        d.y *= d.y > 0.0 ? 1.3 : 0.9; // a flatter top, a fuller bottom
        float m = size > 0.01 ? 1.0 - smoothstep(size * 0.65, size, length(d)) : 0.0;
        return vec3(d / max(size, 0.01), m);
      }

      // runners: (lens offset, drop mask, cleared trail)
      vec4 runners(vec2 p, float t) {
        float lane = floor(p.x);
        float n1 = hash12(vec2(lane, 1.7));
        float n2 = hash12(vec2(lane, 5.3));
        float n3 = hash12(vec2(lane, 8.9));
        float period = 8.0 + 9.0 * n2;
        float v = 0.7 + 1.5 * n1;
        float w = 2.5 + 2.5 * n2;
        // fits and starts: the speed swings between 0.15 and 1.85 times its mean
        float fall = v * (t + 0.85 / w * sin(w * t + n1 * 6.2832));
        float head = period - mod(fall + n3 * period, period);
        float rel = mod(p.y, period) - head;
        rel -= period * floor(rel / period + 0.5);
        float x = fract(p.x) - 0.5 + 0.14 * sin(p.y * 0.8 + n1 * 20.0) + 0.05 * sin(p.y * 2.7 + n2 * 9.0);
        float r = 0.22 + 0.1 * n2;
        vec2 d = vec2(x, rel * (rel < 0.0 ? 0.75 : 0.5));
        float on = step(0.25, n3);
        float drop = on * (1.0 - smoothstep(r * 0.6, r, length(d)));
        float len = 2.0 + 4.0 * n1;
        float above = clamp(rel / len, 0.0, 1.0);
        float inTrail = on * step(0.2, rel) * (1.0 - above);
        float tw = 0.12 * (1.0 - 0.6 * above);
        float trail = inTrail * (1.0 - smoothstep(tw * 0.4, tw, abs(x)));
        float bi = floor(rel * 1.3 + n2);
        float br = 0.075 * hash12(vec2(lane, bi)) * step(0.35, hash12(vec2(bi, lane + 0.5)));
        vec2 bd = vec2(x, (fract(rel * 1.3 + n2) - 0.5) / 1.3);
        float bead = inTrail * (br > 0.02 ? 1.0 - smoothstep(br * 0.6, br, length(bd)) : 0.0);
        return vec4(d / r * drop + bd / max(br, 0.02) * bead, max(drop, bead), trail);
      }

      void main() {
        vec3 view = normalize(vWorld - cameraPosition);
        vec2 g = vGlass.xy * 16.0;
        float t = uTime;
        vec3 b1 = beads(g, t);
        vec4 r1 = runners(g * 0.5, t);
        // drops only resolve into lenses up close; further off they fade into
        // the wet film instead of reading as specks
        float pxc = length(fwidth(g));
        float lens = 1.0 - smoothstep(0.05, 0.22, pxc);
        vec2 off = b1.xy * b1.z + r1.xy;
        float drop = max(b1.z, r1.z);
        float trail = r1.w;
      #if HQ
        float small = 1.0 - smoothstep(0.03, 0.1, pxc);
        if (uDetail > 0.5 && small > 0.0) {
          vec3 b2 = beads(g * 2.1 + 17.3, t * 1.2);
          vec4 r2 = runners(g * 0.8 + vec2(31.0, 0.0), t * 1.25);
          off += (b2.xy * b2.z * 0.7 + r2.xy) * small;
          drop = max(drop, max(b2.z * 0.8, r2.z) * small);
          trail = max(trail, r2.w);
        }
      #endif
        float near = uRain * (1.0 - smoothstep(0.25, 0.7, pxc));
        float rimK = 0.45 * lens;
        drop *= near;
        trail *= near;
        off *= near * mix(0.3, 1.0, lens);
        float mist = mix(0.8, 1.0, smoothstep(0.3, 0.0, vGlass.z));
        float blur = clamp(mist - (drop * 1.1 + trail * 0.5) * mix(0.3, 1.0, lens), 0.0, 1.0);
        vec2 uv = pano(view) - off * vec2(0.02, 0.2);
        vec3 c = (cityAt(uv, blur) + cityLive(uv, blur)) * vec3(0.86, 0.95, 1.0) * uGain;
        c += vec3(0.035, 0.055, 0.1) * blur; // the wet film scatters the city's glow
        c *= 1.0 - rimK * smoothstep(0.55, 1.0, length(off)) * drop;
        c += vec3(1.0, 0.66, 0.36) * smoothstep(0.45, 0.9, dot(off, vec2(-0.45, 0.85))) * drop * 0.15;
        // lead cames between the small panes
        vec2 e = abs(fract(vGlass.xy / vec2(0.333, 0.42)) - 0.5) * vec2(0.333, 0.42);
        vec2 fw = fwidth(vGlass.xy) + 1e-5;
        vec2 cd = vec2(0.1665, 0.21) - e;
        float came = max(1.0 - smoothstep(0.005, 0.005 + fw.x * 1.5, cd.x), 1.0 - smoothstep(0.005, 0.005 + fw.y * 1.5, cd.y));
        c *= 1.0 - 0.5 * came * clamp(0.01 / max(fw.x, fw.y), 0.0, 1.0);
        c = mix(c, uFogColor, fogAmount(vWorld));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Instanced contact shadow on a surface: it darkens what is under it (dst * (1 - gain * k)). */
function decalMaterial(gain) {
  return new THREE.ShaderMaterial({
    uniforms: { uGain: { value: gain } },
    vertexShader: /* glsl */ `
      attribute float aK;
      varying vec2 vUv;
      varying float vK;
      void main() {
        vUv = uv;
        vK = aK;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uGain;
      varying vec2 vUv;
      varying float vK;
      void main() {
        vec2 q = abs(vUv * 2.0 - 1.0);
        float k = (1.0 - smoothstep(0.25, 1.0, q.x)) * (1.0 - smoothstep(0.25, 1.0, q.y));
        gl_FragColor = vec4(vec3(1.0 - uGain * vK * k), 1.0);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/** Opal globes of the chandeliers; each chandelier has its own level (one breathes very slowly). */
function globeMaterial(fog) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color().setRGB(3.2, 2.1, 1.15) },
      uLevel: { value: [1, 1, 1, 1, 0.5] },
      uFogColor: { value: fog.color },
      uFogDensity: { value: fog.density },
    },
    vertexShader: /* glsl */ `
      attribute float aId;
      uniform float uLevel[5];
      varying float vK;
      varying vec3 vN;
      varying vec3 vWorld;
      void main() {
        vK = uLevel[int(aId + 0.5)];
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vK;
      varying vec3 vN;
      varying vec3 vWorld;
      ${FOG}
      void main() {
        float f = abs(dot(normalize(vN), normalize(cameraPosition - vWorld)));
        vec3 c = uColor * vK * (0.55 + 0.45 * f * f);
        gl_FragColor = vec4(mix(c, uFogColor, fogAmount(vWorld)), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Dust motes: one Points draw, each mote on its own slow seeded orbit. */
function dustMaterial(fog) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 500 }, uFogColor: { value: fog.color }, uFogDensity: { value: fog.density } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed; // phase, speed, size (m), twinkle
      attribute vec3 aCol;
      uniform float uTime, uScale;
      varying vec3 vCol;
      varying vec3 vWorld;
      void main() {
        float s = aSeed.y;
        vec3 p = position + vec3(
          sin(uTime * s * 0.31 + aSeed.x * 6.283) * 0.22,
          sin(uTime * s * 0.19 + aSeed.x * 3.1) * 0.16,
          cos(uTime * s * 0.27 + aSeed.x * 4.7) * 0.22);
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorld = wp.xyz;
        vec4 mv = viewMatrix * wp;
        float size = aSeed.z * uScale / max(0.1, -mv.z);
        float tw = 0.45 + 0.55 * sin(uTime * (0.5 + aSeed.w * 1.7) + aSeed.x * 40.0);
        vCol = aCol * tw * clamp(size / 1.6, 0.0, 1.0);
        gl_PointSize = max(size, 1.4);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      varying vec3 vWorld;
      ${FOG}
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float k = 1.0 - smoothstep(0.2, 1.0, r);
        gl_FragColor = vec4(vCol * k * (1.0 - fogAmount(vWorld)), 1.0);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Faint shafts of cool window light: soft beams from each window along the
 * light, each a quad that turns about its own axis to face the camera.
 */
function shaftMaterial(fog, colour, dir) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(colour) }, uK: { value: 0.026 }, uTime: { value: 0 }, uDir: { value: dir }, uLen: { value: 9 }, uHalf: { value: 0.85 }, uFogColor: { value: fog.color }, uFogDensity: { value: fog.density } },
    vertexShader: /* glsl */ `
      attribute vec2 aBeam; // along (0 at the glass .. 1), side (-1, 1)
      uniform vec3 uDir;
      uniform float uLen, uHalf;
      varying vec2 vShaft;
      varying vec3 vWorld;
      void main() {
        vec3 p = position + uDir * aBeam.x * uLen;
        // no normalize() of a zero vector (NaN) when the eye is on the beam's axis
        vec3 across = cross(uDir, p - cameraPosition);
        vec3 side = across * inversesqrt(max(dot(across, across), 1e-12));
        p += side * aBeam.y * uHalf * (1.0 + 0.6 * aBeam.x);
        vShaft = vec2(aBeam.x, aBeam.y);
        vWorld = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uK, uTime;
      varying vec2 vShaft;
      varying vec3 vWorld;
      ${FOG}
      void main() {
        // Multisampling shades a pixel the quad only partly covers at the
        // pixel's centre, past the far edge, where s runs over 1. pow() of
        // the negative 1 - s is NaN on Apple GPUs, and the glow then spread
        // that one pixel into a black block over most of the screen.
        float s = clamp(vShaft.x, 0.0, 1.0);
        float across = exp(-vShaft.y * vShaft.y * 2.6);
        float k = uK * pow(1.0 - s, 1.8) * smoothstep(0.0, 0.2, s) * across;
        float breath = 0.85 + 0.15 * sin(uTime * 0.21 + vWorld.x * 0.3);
        k *= smoothstep(1.5, 5.0, length(vWorld - cameraPosition)); // never a glare in the lens
        gl_FragColor = vec4(uColor * k * breath * (1.0 - fogAmount(vWorld)), 1.0);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/** Book spines: the atlas design per instance, the cloth colour only where the mask says. */
function patchBooks(mat) {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aVar;\nvarying vec2 vBook;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvBook = vec2((uv.x < 1.5 ? uv.x + aVar : uv.x) / 9.0, uv.y);");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vBook;\nfloat bookMask;\nfloat bookGilt;")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = 0.7 * bookGilt;\nroughnessFactor = mix(roughnessFactor, 0.4, bookGilt);")
      .replace(
        "#include <map_fragment>",
        "diffuseColor.rgb *= texture2D(map, vec2(vBook.x, 0.505 + vBook.y * 0.49)).rgb;\nvec2 bm = texture2D(map, vec2(vBook.x, 0.005 + vBook.y * 0.49)).rg;\nbookMask = bm.r;\nbookGilt = clamp(bm.g - bm.r, 0.0, 1.0);",
      )
      .replace("#include <color_fragment>", "#ifdef USE_COLOR\ndiffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, bookMask);\n#endif");
  };
}

/** Banker's lamp shades: cased green glass outside, opal inside, lit per instance. */
function patchShade(mat, inner, outer) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uInner = { value: inner };
    s.uniforms.uOuter = { value: outer };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aShade;\nattribute float aK;\nvarying vec2 vShade;\nvarying float vOn;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvShade = aShade;\nvOn = aK;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uInner;\nuniform vec3 uOuter;\nvarying vec2 vShade;\nvarying float vOn;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb * 0.45, vec3(0.78, 0.72, 0.6), vShade.x);")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\nfloat shF = abs(dot(normal, vViewPosition * inversesqrt(max(dot(vViewPosition, vViewPosition), 1e-8))));\ntotalEmissiveRadiance += mix(uOuter * (0.12 + 1.5 * vShade.y * vShade.y) * (0.45 + 0.9 * shF * shF), uInner * vShade.y, vShade.x) * vOn;",
      )
      // the table's fill light hangs just above the shades; its highlight on the
      // glossy glass is capped so it stays a glint instead of a flare
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.45));");
  };
}

/** Chain a shader patch onto a material, with its own program cache key. */
let patched = 0;
function patch(mat, fn) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => {
    prev.call(mat, s, r);
    fn(s);
  };
  const k = `library-${patched++}`;
  mat.customProgramCacheKey = () => k;
}

/**
 * Light from the fixtures that never switch off (the pendants under the
 * gallery, the door's passage), worked out once per vertex or per book in
 * `warmAt` and added as diffuse light: bounce that costs one varying.
 */
function patchWarm(mat) {
  patch(mat, (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aWarm;\nvarying float vWarm;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWarm = aWarm;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vWarm;")
      .replace("#include <lights_fragment_maps>", "#include <lights_fragment_maps>\nirradiance += vec3(1.0, 0.55, 0.26) * max(vWarm, 0.0);");
  });
}

const PEND = { xs: [-9.6, -6.875, -4.125, -1.375, 1.375, 4.125, 6.875, 9.6], y: 2.62, z: 5.2 };

function warmAt(x, y, z, nx, ny, nz) {
  let e = 0;
  if (y < GAL.under + 0.02)
    for (const px of PEND.xs) {
      const dx = px - x;
      const dy = PEND.y - y;
      const dz = PEND.z - z;
      const d2 = Math.max(0.09, dx * dx + dy * dy + dz * dz);
      if (d2 > 30) continue;
      const cos = (nx * dx + ny * dy + nz * dz) / Math.sqrt(d2);
      e += (1.5 * Math.max(0, cos * 0.75 + 0.25) * (1 - d2 / 30) ** 2) / d2;
    }
  // the passage: only what can see through the door's opening
  const lx = -HX - 1.6;
  const dx = lx - x;
  if (dx < -0.3) {
    const dy = 2.1 - y;
    const dz = DOOR.z - z;
    const k = (-HX - x) / dx;
    const open = smooth(DOOR.half + 0.2, DOOR.half - 0.3, Math.abs(z + dz * k - DOOR.z)) * smooth(DOOR.spring + 1.0, DOOR.spring, y + dy * k);
    const d2 = dx * dx + dy * dy + dz * dz;
    const cos = (nx * dx + ny * dy + nz * dz) / Math.sqrt(d2);
    e += (20 * open * Math.max(0, cos * 0.8 + 0.2) * (-dx / Math.sqrt(d2)) ** 2) / (d2 + 4);
  }
  return e;
}

/** Bake `warmAt` into a geometry in world space. */
function bakeWarm(g) {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const a = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) a[i] = warmAt(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i));
  g.setAttribute("aWarm", new THREE.BufferAttribute(a, 1));
  return g;
}

/**
 * What a polished level surface mirrors: the four tall windows, the door's
 * passage and the chandeliers, found by following the mirrored ray to the
 * north wall, the west wall and each chandelier. The blur grows with the
 * distance the ray travels, and Fresnel keeps it to glancing views.
 */
function patchMirror(mat, rough, gain) {
  patch(mat, (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWp;")
      .replace("#include <fog_vertex>", "#include <fog_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vWp;
        vec3 hallMirror(vec3 P, vec3 R, float rough) {
          vec3 c = vec3(0.0);
          if (R.z < -0.02) {
            float t = (${(-HZ - 0.42).toFixed(2)} - P.z) / R.z;
            vec3 h = P + R * t;
            float w = 0.04 + rough * t;
            float dx = abs(mod(h.x + 11.0, 5.5) - 2.75);
            float d = max(h.y > 5.0 ? length(vec2(dx, h.y - 5.0)) - 1.0 : dx - 1.0, 1.0 - h.y);
            c += mix(vec3(0.3, 0.18, 0.14), vec3(0.055, 0.1, 0.25), smoothstep(1.0, 3.0, h.y))
              * (1.0 - smoothstep(-w, w, d)) * step(abs(h.x), 11.0) * (0.55 + 0.45 * smoothstep(0.0, 0.06 + w, dx));
          }
          if (R.x < -0.02) {
            float t = (-11.0 - P.x) / R.x;
            vec3 h = P + R * t;
            float w = 0.04 + rough * t;
            float dz = abs(h.z - ${DOOR.z.toFixed(1)});
            float d = h.y > 3.4 ? length(vec2(dz, h.y - 3.4)) - 1.1 : dz - 1.1;
            c += vec3(1.1, 0.56, 0.2) * (1.0 - smoothstep(-w, w, d));
          }
          for (int i = 0; i < 4; i++) {
            vec3 q = vec3(float(i) * 5.5 - 8.25, 6.05, 0.0) - P;
            float b = max(dot(q, R), 0.0);
            vec3 e = q - R * b;
            float sg = 0.3 + rough * b;
            c += vec3(2.6, 1.7, 0.9) * exp(-dot(e, e) / (sg * sg)) * 0.09 / (sg * sg);
          }
          return c;
        }`)
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        {
          vec3 mv = vWp - cameraPosition;
          mv *= inversesqrt(max(dot(mv, mv), 1e-8));
          float mc = clamp(-mv.y, 0.0, 1.0);
          float mf = 0.04 + 0.96 * pow(1.0 - mc, 5.0);
          reflectedLight.indirectSpecular += hallMirror(vWp, vec3(mv.x, mc, mv.z), ${rough.toFixed(3)}) * mf * ${gain};
        }`,
      );
  });
}

/**
 * The lamps' pools of light on the tops, added inside the tops' own shader as
 * diffuse light: a decal that multiplied what was there also multiplied the
 * moonlight crossing the table into white glare. Each vec4 holds the pool's
 * centre (x, z), the reader's yaw and the lamp's level.
 */
function patchPools(mat, n, gain) {
  const pools = Array.from({ length: n }, () => new THREE.Vector4());
  mat.onBeforeCompile = (s) => {
    s.uniforms.uPools = { value: pools };
    s.uniforms.uPoolColor = { value: new THREE.Color(PAL.lamp).multiplyScalar(gain) };
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vPoolXZ;")
      .replace("#include <fog_vertex>", "#include <fog_vertex>\nvPoolXZ = (modelMatrix * vec4(transformed, 1.0)).xz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vPoolXZ;\nuniform vec4 uPools[${n}];\nuniform vec3 uPoolColor;`)
      .replace(
        "#include <lights_fragment_maps>",
        `#include <lights_fragment_maps>
        for (int i = 0; i < ${n}; i++) {
          vec4 q = uPools[i];
          if (q.w < 0.004) continue;
          vec2 d = vPoolXZ - q.xy;
          float c = cos(q.z);
          float s = sin(q.z);
          // 1.0 m along the table, 0.66 m towards the reader, brightest under the shade
          float r = length(vec2(dot(d, vec2(c, -s)) / 0.5, dot(d, vec2(s, c)) / 0.33));
          // a hot core under the shade and a long skirt that reddens as it thins
          irradiance += uPoolColor * mix(vec3(1.0), vec3(1.0, 0.76, 0.5), smoothstep(0.15, 1.1, r))
            * q.w * (1.0 - smoothstep(0.55, 1.3, r)) * (0.16 + 0.84 / (1.0 + 3.5 * r * r));
        }`,
      );
  };
  return pools;
}

// ------------------------------------------------------------ architecture

const mul = (a, b) => new THREE.Matrix4().multiplyMatrices(a, b);

/** Occlusion on the floor: along the walls, under the gallery, under the tables. */
function floorAO(x, z) {
  const dw = Math.min(HX - Math.abs(x), HZ - Math.abs(z));
  let k = mix(0.42, 1, smooth(0.35, 1.7, dw));
  if (z > GAL.front) k *= mix(0.6, 0.9, smooth(HZ - 0.4, GAL.front, z));
  for (const tx of TABLE_X) {
    const dx = Math.max(0, Math.abs(x - tx) - 0.45);
    const dz = Math.max(0, Math.abs(z - TABLE.z) - 1.9);
    k *= mix(0.5, 1, smooth(0, 1.0, Math.hypot(dx, dz)));
  }
  return k;
}

function flatMesh(len, wid, sx, sz, cx, y, cz, uvOf, aoOf) {
  const g = new THREE.PlaneGeometry(len, wid, sx, sz);
  g.rotateX(-Math.PI / 2);
  g.translate(cx, y, cz);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const [u, v] = uvOf(x, z);
    uv.setXY(i, u, v);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = aoOf(x, z);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return bakeWarm(g);
}

function buildFloor(kit, S) {
  const c = Math.SQRT1_2 / 0.84;
  const floor = new THREE.Mesh(
    flatMesh(2 * HX, 2 * HZ, 88, 48, 0, 0, 0, (x, z) => [(x - z) * c, (x + z) * c], floorAO),
    new THREE.MeshStandardMaterial({ map: texParquet(kit, S), vertexColors: true, roughness: 0.4, envMapIntensity: 0.75 }),
  );
  floor.receiveShadow = true;
  patchWarm(floor.material);
  patchMirror(floor.material, 0.11, "vColor.r");
  const len = RUG.x1 - RUG.x0;
  const rug = new THREE.Mesh(
    flatMesh(len, 2 * RUG.half, 48, 2, (RUG.x0 + RUG.x1) / 2, 0.008, RUG.z, (x, z) => [(z - RUG.z + RUG.half) / (2 * RUG.half), (x - RUG.x0) / len], (x, z) => 0.45 + 0.55 * floorAO(x, z)),
    new THREE.MeshStandardMaterial({ map: texRug(kit, S), vertexColors: true, roughness: 0.96, envMapIntensity: 0.2 }),
  );
  rug.receiveShadow = true;
  patchWarm(rug.material);
  return [floor, rug];
}

/** The end-wall outline: the vault's ellipse on top, a lunette window, the door notch on the west. */
function endWallShape(door) {
  const s = new THREE.Shape();
  s.moveTo(-HZ, 0);
  if (door) {
    const cu = -DOOR.z; // west frame: u = -z
    s.lineTo(cu - DOOR.half, 0);
    s.lineTo(cu - DOOR.half, DOOR.spring);
    for (let i = 1; i <= 16; i++) {
      const th = Math.PI - (i / 16) * Math.PI;
      s.lineTo(cu + DOOR.half * Math.cos(th), DOOR.spring + DOOR.half * Math.sin(th));
    }
    s.lineTo(cu + DOOR.half, 0);
  }
  s.lineTo(HZ, 0);
  s.lineTo(HZ, SPRING);
  for (let i = 1; i <= 32; i++) {
    const [u, v] = ellipse(HZ, RISE, (i / 32) * Math.PI);
    s.lineTo(u, SPRING + v);
  }
  s.lineTo(-HZ, 0);
  s.holes.push(archPath(new THREE.Path(), 0, LUN.y, LUN.a, LUN.y, LUN.b, 24));
  return s;
}

function buildShell(bins) {
  const ex = (shape) => new THREE.ExtrudeGeometry(shape, { depth: WALL, bevelEnabled: false, curveSegments: 12 });
  const north = new THREE.Shape();
  north.moveTo(-HX, 0);
  north.lineTo(HX, 0);
  north.lineTo(HX, SPRING + 0.25);
  north.lineTo(-HX, SPRING + 0.25);
  north.lineTo(-HX, 0);
  for (const c of WIN.xs) north.holes.push(archPath(new THREE.Path(), c, WIN.sill, WIN.half, WIN.spring));
  bins.plaster.add(ex(north), frameM(FRAMES.north, 0, 0, -WALL));
  bins.plaster.box(2 * HX, SPRING + 0.25, WALL, frameM(FRAMES.south, 0, (SPRING + 0.25) / 2, -WALL / 2));
  bins.plaster.add(ex(endWallShape(false)), frameM(FRAMES.east, 0, 0, -WALL));
  bins.plaster.add(ex(endWallShape(true)), frameM(FRAMES.west, 0, 0, -WALL));
  // cornice at the spring line, all the way round
  const prof = [[0, 6.2], [0.05, 6.2], [0.05, 6.42], [0.1, 6.44], [0.1, 6.5], [0.26, 6.6], [0.34, 6.7], [0.34, 6.76], [0, 6.8]];
  for (const f of [FRAMES.north, FRAMES.south]) bins.plaster.add(sweep(prof, 2 * HX), frameM(f, -HX, 0, 0), "auto", 0.85);
  for (const f of [FRAMES.east, FRAMES.west]) bins.plaster.add(sweep(prof, 2 * HZ), frameM(f, -HZ, 0, 0), "auto", 0.85);
  // transverse ribs across the vault
  const N = 40;
  for (const xc of [-5.5, 0, 5.5]) {
    const pos = [];
    const P = [];
    for (let i = 0; i <= N; i++) {
      const [z, y] = ellipse(HZ, RISE, (i / N) * Math.PI);
      const nz = -z / (HZ * HZ);
      const ny = -y / (RISE * RISE);
      const nl = Math.hypot(nz, ny);
      P.push([z, SPRING + y, z + (nz / nl) * 0.2, SPRING + y + (ny / nl) * 0.2]);
    }
    const q = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < N; i++) {
      const [z0, y0, iz0, iy0] = P[i];
      const [z1, y1, iz1, iy1] = P[i + 1];
      const x0 = xc - 0.2;
      const x1 = xc + 0.2;
      q([x0, iy0, iz0], [x0, iy1, iz1], [x1, iy1, iz1], [x1, iy0, iz0]);
      q([x0, y0, z0], [x0, y1, z1], [x0, iy1, iz1], [x0, iy0, iz0]);
      q([x1, y0, z0], [x1, iy0, iz0], [x1, iy1, iz1], [x1, y1, z1]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    bins.plaster.add(g, null, "auto", (x, y) => mix(1, 0.6, smooth(8.2, 9.6, y)));
  }
}

/** The coffered barrel vault (its own material: coffer colour and relief). */
function buildVault(kit, S) {
  const N = 48;
  const pts = [];
  let s = 0;
  for (let i = 0; i <= N; i++) {
    const [z, y] = ellipse(HZ, RISE, (i / N) * Math.PI);
    if (i) s += Math.hypot(z - pts[i - 1][0], SPRING + y - pts[i - 1][1]);
    const nz = -z / (HZ * HZ);
    const ny = -y / (RISE * RISE);
    const nl = Math.hypot(nz, ny);
    pts.push([z, SPRING + y, s, nz / nl, ny / nl]);
  }
  const tile = s / 13;
  const pos = [];
  const nor = [];
  const uv = [];
  const col = [];
  const vert = (x, p) => {
    pos.push(x, p[1], p[0]);
    nor.push(0, p[4], p[3]);
    uv.push(x / 1.1, p[2] / tile);
    const k = mix(1, 0.45, smooth(7.9, 9.6, p[1])) * mix(0.7, 1, smooth(SPRING, SPRING + 0.7, p[1]));
    col.push(k, k, k);
  };
  for (let i = 0; i < N; i++) {
    const A = pts[i];
    const B = pts[i + 1];
    vert(-HX, A); vert(HX, B); vert(HX, A);
    vert(-HX, A); vert(-HX, B); vert(HX, B);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const { map, normal } = texCoffer(kit, S);
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, normalMap: normal, vertexColors: true, roughness: 0.8, envMapIntensity: 0.3 }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Window glass (shared rain material) and the iron tracery: mullion, transoms, a fanlight. */
function buildWindows(bins, glassParts) {
  const bar = (base, u, v, ang, len, thick = 0.06, depth = 0.09) => bins.iron.box(len, thick, depth, mul(base, M(u, v, 0, 0, 0, ang)));
  const glass = (shape, base, i, v0, h) => {
    const g = new THREE.ShapeGeometry(shape, 1);
    const p = g.attributes.position;
    const a = new Float32Array(p.count * 3);
    for (let j = 0; j < p.count; j++) {
      a[j * 3] = p.getX(j) + i * 5.37;
      a[j * 3 + 1] = p.getY(j) - v0;
      a[j * 3 + 2] = (p.getY(j) - v0) / h;
    }
    g.setAttribute("aGlass", new THREE.BufferAttribute(a, 3));
    g.deleteAttribute("uv");
    g.deleteAttribute("normal");
    g.applyMatrix4(base);
    glassParts.push(g);
  };
  const chord = (base, cu, cv, a, b, n, th0, th1, thick) => {
    for (let k = 0; k < n; k++) {
      const t0 = th0 + ((th1 - th0) * k) / n;
      const t1 = th0 + ((th1 - th0) * (k + 1)) / n;
      const p0 = [cu + a * Math.cos(t0), cv + b * Math.sin(t0)];
      const p1 = [cu + a * Math.cos(t1), cv + b * Math.sin(t1)];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) + 0.012;
      bar(base, (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, Math.atan2(p1[1] - p0[1], p1[0] - p0[0]), len, thick);
    }
  };
  WIN.xs.forEach((c, i) => {
    const base = frameM(FRAMES.north, c, 0, -0.42);
    const top = WIN.spring + WIN.half;
    glass(archPath(new THREE.Shape(), 0, WIN.sill, WIN.half + 0.02, WIN.spring, WIN.half + 0.02), base, i, WIN.sill, top - WIN.sill);
    for (const s of [-1, 1]) bar(base, s * 0.97, (WIN.sill + WIN.spring) / 2, Math.PI / 2, WIN.spring - WIN.sill, 0.07);
    bar(base, 0, WIN.sill + 0.03, 0, 2 * WIN.half, 0.07);
    chord(base, 0, WIN.spring, 0.97, 0.97, 14, 0, Math.PI, 0.07);
    bar(base, 0, (WIN.sill + top) / 2, Math.PI / 2, top - WIN.sill);
    for (const v of [2.35, 3.7, WIN.spring]) bar(base, 0, v, 0, 2 * WIN.half);
    chord(base, 0, WIN.spring, 0.3, 0.3, 6, 0, Math.PI, 0.045);
    for (const d of [30, 60, 120, 150]) {
      const a = (d * Math.PI) / 180;
      bar(base, 0.63 * Math.cos(a), WIN.spring + 0.63 * Math.sin(a), a, 0.66, 0.04);
    }
  });
  // the lunettes high in both end walls, three lights each
  [FRAMES.east, FRAMES.west].forEach((f, i) => {
    const base = frameM(f, 0, 0, -0.42);
    glass(archPath(new THREE.Shape(), 0, LUN.y, LUN.a + 0.02, LUN.y, LUN.b + 0.02, 24), base, 7 + i, LUN.y, LUN.b);
    bar(base, 0, LUN.y + 0.03, 0, 2 * LUN.a, 0.07);
    chord(base, 0, LUN.y, LUN.a - 0.03, LUN.b - 0.03, 20, 0, Math.PI, 0.07);
    for (const u of [-1.27, 1.27]) {
      const h = (LUN.b - 0.03) * Math.sqrt(1 - (u / LUN.a) ** 2);
      bar(base, u, LUN.y + h / 2, Math.PI / 2, h);
    }
    bar(base, 0, LUN.y + 1.0, 0, 2.54, 0.05);
  });
}

/** The gallery along the south wall: deck, moulded fascia, iron columns and railing. */
function buildGallery(bins) {
  const len = 2 * (HX - CASE_D);
  const depth = HZ - GAL.front;
  bins.oak.box(len, 0.2, depth, M(0, GAL.under + 0.1, (HZ + GAL.front) / 2), (x, y) => (y < 0 ? 0.45 : 0.9));
  const front = HZ - GAL.front;
  const fas = [[0, -0.16], [0.03, -0.16], [0.03, -0.03], [0.06, -0.01], [0.06, 0.07], [0.03, 0.1], [0.03, 0.22], [0, 0.24]];
  bins.oak.add(sweep(fas, len), frameM(FRAMES.south, -len / 2, GAL.under, front), "auto", 0.9);
  const rail = [[-0.04, 0], [0.04, 0], [0.045, 0.03], [0.034, 0.06], [0, 0.07], [-0.034, 0.06], [-0.045, 0.03], [-0.04, 0]];
  bins.oak.add(sweep(rail, len), frameM(FRAMES.south, -len / 2, GAL.y + 0.92, front - 0.07));
  bins.iron.box(len, 0.04, 0.04, M(0, GAL.y + 0.06, GAL.front + 0.07));
  bins.iron.box(len, 0.025, 0.03, M(0, GAL.y + 0.8, GAL.front + 0.07));
  let n = 0;
  for (let x = -len / 2 + 0.06; x < len / 2; x += 0.115, n++) {
    bins.iron.box(0.018, 0.86, 0.018, M(x, GAL.y + 0.5, GAL.front + 0.07));
    if (n % 4 === 2) {
      for (const y of [GAL.y + 0.3, GAL.y + 0.62]) bins.iron.add(new THREE.TorusGeometry(0.048, 0.006, 5, 16), M(x + 0.0575, y, GAL.front + 0.07));
    }
  }
  const lathe = [[0, 0], [0.14, 0], [0.14, 0.06], [0.1, 0.1], [0.075, 0.17], [0.062, 2.7], [0.08, 2.8], [0.13, 2.97], [0.13, GAL.under], [0, GAL.under]].map(([r, y]) => new THREE.Vector2(r, y));
  for (const x of [-8.25, -5.5, -2.75, 0, 2.75, 5.5, 8.25]) {
    bins.iron.add(new THREE.LatheGeometry(lathe, 12), M(x, 0, GAL.front + 0.16));
    bins.iron.box(0.07, 1.0, 0.07, M(x, GAL.y + 0.5, GAL.front + 0.07));
    bins.brass.add(new THREE.SphereGeometry(0.05, 12, 8), M(x, GAL.y + 1.06, GAL.front + 0.07));
  }
}

/** The west door: oak architrave, two leaves swung open, a warm passage beyond. */
function buildDoor(kit, bins) {
  const f = FRAMES.west;
  const cu = -DOOR.z;
  const base = frameM(f, 0, 0, 0);
  const o = (w, h, d, u, v, ww, ang = 0) => bins.oak.box(w, h, d, mul(base, M(u, v, ww, 0, 0, ang)));
  for (const s of [-1, 1]) o(0.2, DOOR.spring, 0.08, cu + s * (DOOR.half + 0.1), DOOR.spring / 2, 0.04);
  for (let k = 0; k < 12; k++) {
    const t = ((k + 0.5) / 12) * Math.PI;
    o(0.2, (DOOR.half + 0.1) * (Math.PI / 12) + 0.02, 0.08, cu + (DOOR.half + 0.1) * Math.cos(t), DOOR.spring + (DOOR.half + 0.1) * Math.sin(t), 0.04, t);
  }
  o(0.24, 0.34, 0.12, cu, DOOR.spring + DOOR.half + 0.12, 0.06);
  o(2 * DOOR.half + 0.9, 0.12, 0.3, cu, DOOR.spring + DOOR.half + 0.36, 0.12);
  // the two leaves, opened into the passage
  for (const s of [-1, 1]) {
    const hinge = mul(base, M(cu + s * DOOR.half, 0, -WALL, -s * 1.35));
    const leaf = (w, h, d, u, v, ww, ao) => bins.oak.box(w, h, d, mul(hinge, M(u, v, ww)), ao);
    leaf(DOOR.half - 0.02, DOOR.spring - 0.05, 0.06, -s * (DOOR.half / 2), DOOR.spring / 2, -0.03, 0.75);
    for (const v of [0.9, 2.4]) leaf(DOOR.half * 0.66, 1.1, 0.03, -s * (DOOR.half / 2), v, 0.0, 0.85);
  }
  // the passage: emissive plaster lit by an unseen lamp, a brighter opening at its far end
  const pos = [];
  const uv = [];
  const col = [];
  const quad = (a, b, c, d, k, u0 = 0, u1 = 1) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
    for (let i = 0; i < 6; i++) col.push(k, k * 0.92, k * 0.85);
  };
  const x0 = -HX - WALL;
  const x1 = -HX - 4.2;
  const z0 = DOOR.z - 2.0;
  const z1 = DOOR.z + 2.0;
  const h = 4.8;
  quad([x1, 0, z0], [x1, 0, z1], [x1, h, z1], [x1, h, z0], 1.0);
  quad([x0, 0, z0], [x1, 0, z0], [x1, h, z0], [x0, h, z0], 0.5);
  quad([x1, 0, z1], [x0, 0, z1], [x0, h, z1], [x1, h, z1], 0.5);
  quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], 0.32);
  quad([x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1], 0.22);
  const iz0 = DOOR.z - 0.7;
  const iz1 = DOOR.z + 0.7;
  quad([x1 + 0.02, 0, iz0], [x1 + 0.02, 0, iz1], [x1 + 0.02, 3.0, iz1], [x1 + 0.02, 3.0, iz0], 2.6, 0.3, 0.7);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: texDoorGlow(kit), vertexColors: true, side: THREE.DoubleSide, color: new THREE.Color().setRGB(1.35, 1.0, 0.7) }));
}

// ------------------------------------------------------------ books, shelves

// Cloth and leather colours with weights: oxblood, bottle green, navy, ochre, tan, black, cream...
const BOOK_COLS = [
  [0x5e1a14, 3], [0x7c2a1a, 1.4], [0x1f3a2a, 3], [0x2f4d34, 1], [0x1b2a46, 2.4], [0x9a6b25, 1.2],
  [0x8c6a48, 2], [0x161210, 2], [0xd6cbb0, 0.6], [0x6b3a1e, 2], [0x3c2a1f, 2.2], [0x4a1f2e, 0.8],
];
const BOOK_SUM = BOOK_COLS.reduce((s, c) => s + c[1], 0);

/** Collects books in wall frames for one InstancedMesh. */
function bookList(rng, thin) {
  const mats = [];
  const cols = [];
  const vars = [];
  const warm = [];
  const q = new THREE.Quaternion();
  const qz = new THREE.Quaternion();
  const zAxis = V3(0, 0, 1);
  const pos = V3();
  const scl = V3();
  const m = new THREE.Matrix4();
  const col = new THREE.Color();
  const pick = () => {
    let x = rng() * BOOK_SUM;
    for (const [hex, w] of BOOK_COLS) if ((x -= w) <= 0) return hex;
    return BOOK_COLS[0][0];
  };
  const add = (f, u, v, w, ang, t, h, d, hex, vari, shade) => {
    const fq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V3(f.u[0], 0, f.u[1]), V3(0, 1, 0), V3(f.n[0], 0, f.n[1])));
    q.copy(fq).multiply(qz.setFromAxisAngle(zAxis, ang));
    pos.set(f.o[0] + f.u[0] * u + f.n[0] * w, v, f.o[1] + f.u[1] * u + f.n[1] * w);
    m.compose(pos, q, scl.set(t, h, d));
    mats.push(...m.elements);
    col.setHex(hex).multiplyScalar(shade);
    cols.push(col.r, col.g, col.b);
    vars.push(vari);
    warm.push(warmAt(pos.x + f.n[0] * d * 0.5, v + 0.12, pos.z + f.n[1] * d * 0.5, f.n[0], 0, f.n[1]));
  };
  /** Fill one shelf from u0 to u1 standing on height v, at most maxH tall. */
  const shelf = (f, u0, u1, v, maxH) => {
    let u = u0;
    while (u < u1 - 0.03) {
      const roll = rng();
      const front = CASE_D - 0.028 - rng() * 0.02;
      if (roll < 0.05 && u > u0 + 0.12) {
        // a gap, and a book leaning into it against its neighbours
        const h = Math.min(maxH, 0.2 + rng() * 0.1);
        const t = 0.028 + rng() * 0.03;
        const d = 0.16 + rng() * 0.05;
        const th = 0.2 + rng() * 0.3;
        const pivot = u + h * Math.sin(th);
        if (pivot + t * Math.cos(th) > u1) break;
        add(f, pivot + 0.5 * t * Math.cos(th), v + 0.5 * t * Math.sin(th), front - d / 2, th, t, h, d, pick(), Math.floor(rng() * 8), 0.8 + rng() * 0.35);
        u = pivot + t * Math.cos(th) + 0.02 + rng() * 0.08;
        continue;
      }
      if (roll < 0.085) {
        // a short stack lying flat
        const L = Math.min(maxH * 0.95, 0.2 + rng() * 0.09);
        if (u + L > u1) break;
        let y = v;
        const n = 2 + Math.floor(rng() * 3);
        for (let i = 0; i < n; i++) {
          const t = 0.025 + rng() * 0.035;
          if (y + t - v > maxH - 0.02) break;
          const d = 0.15 + rng() * 0.06;
          add(f, u + L - rng() * 0.02, y + t / 2, front - d / 2, Math.PI / 2, t, L - rng() * 0.03, d, pick(), Math.floor(rng() * 8), 0.8 + rng() * 0.35);
          y += t;
        }
        u += L + 0.012;
        continue;
      }
      // a run of one set: the same cloth, near the same height
      const n = 1 + Math.floor(rng() ** 2 * 11);
      const hex = pick();
      const vari = Math.floor(rng() * 8);
      const hb = 0.19 + rng() * 0.13;
      const tb = (0.024 + rng() * 0.034) * thin;
      const db = 0.15 + rng() * 0.07;
      const shade = 0.8 + rng() * 0.3;
      for (let i = 0; i < n; i++) {
        const t = tb * (0.85 + rng() * 0.3);
        if (u + t > u1) {
          u = u1;
          break;
        }
        const h = Math.min(maxH, hb * (0.95 + rng() * 0.1));
        const d = db * (0.95 + rng() * 0.1);
        add(f, u + t / 2, v, front - d / 2, 0, t, h, d, hex, vari, shade * (0.92 + rng() * 0.16));
        u += t + 0.0015;
      }
    }
  };
  return { mats, cols, vars, warm, shelf };
}

/** A four-faced unit book (spine, top, both covers), bottom centre at the origin. */
function bookGeometry() {
  const P = [];
  const N = [];
  const U = [];
  const quad = (a, b, c, d, n, uv) => {
    P.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i < 6; i++) N.push(...n);
    U.push(...uv[0], ...uv[1], ...uv[2], ...uv[0], ...uv[2], ...uv[3]);
  };
  const side = [[8.1, 0.05], [8.9, 0.05], [8.9, 0.45], [8.1, 0.45]];
  quad([-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 1, 0.5], [-0.5, 1, 0.5], [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  quad([-0.5, 1, 0.5], [0.5, 1, 0.5], [0.5, 1, -0.5], [-0.5, 1, -0.5], [0, 1, 0], [[8.1, 0.55], [8.9, 0.55], [8.9, 0.95], [8.1, 0.95]]);
  quad([0.5, 0, 0.5], [0.5, 0, -0.5], [0.5, 1, -0.5], [0.5, 1, 0.5], [1, 0, 0], side);
  quad([-0.5, 0, -0.5], [-0.5, 0, 0.5], [-0.5, 1, 0.5], [-0.5, 1, -0.5], [-1, 0, 0], side);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
  return g;
}

/** A run of bookcase against a wall frame: back, uprights, shelves, plinth, cornice, and its books. */
function bookcase(bins, books, f, u0, u1, v0, v1) {
  const base = frameM(f);
  const o = (w, h, d, u, v, ww, ao = 1) => bins.oak.box(w, h, d, mul(base, M(u, v, ww)), ao);
  const W = u1 - u0;
  const deep = (x, y, z) => mix(0.45, 1, smooth(-0.15, 0.15, z));
  o(W, v1 - v0, 0.02, (u0 + u1) / 2, (v0 + v1) / 2, 0.01, 0.28);
  const n = Math.max(1, Math.round(W / 0.92));
  const step = W / n;
  for (let i = 0; i <= n; i++) o(0.045, v1 - v0, CASE_D, u0 + i * step, (v0 + v1) / 2, CASE_D / 2, deep);
  o(W + 0.04, 0.14, CASE_D + 0.03, (u0 + u1) / 2, v0 + 0.07, (CASE_D + 0.03) / 2, 0.75);
  o(W + 0.1, 0.1, CASE_D + 0.08, (u0 + u1) / 2, v1 - 0.05, (CASE_D + 0.08) / 2, 0.9);
  o(W + 0.06, 0.04, CASE_D + 0.05, (u0 + u1) / 2, v1 - 0.12, (CASE_D + 0.05) / 2, 0.8);
  const levels = [];
  for (let v = v0 + 0.14; v < v1 - 0.3; v += PITCH) levels.push(v);
  for (let i = 0; i < n; i++) {
    const a = u0 + i * step + 0.0225;
    const b = u0 + (i + 1) * step - 0.0225;
    levels.forEach((v, k) => {
      if (k > 0) o(b - a, 0.028, CASE_D - 0.03, (a + b) / 2, v - 0.014, (CASE_D - 0.03) / 2 + 0.01, deep);
      const top = k + 1 < levels.length ? levels[k + 1] - 0.028 : v1 - 0.16;
      const maxH = top - v - 0.012;
      if (maxH > 0.15) books.shelf(f, a + 0.004, b - 0.004, v, maxH);
    });
  }
}

function buildShelves(bins, books) {
  const N = FRAMES.north;
  const ends = HX - CASE_D;
  const bays = [[-ends, WIN.xs[0] - 1.3]];
  for (let i = 0; i < WIN.xs.length - 1; i++) bays.push([WIN.xs[i] + 1.3, WIN.xs[i + 1] - 1.3]);
  bays.push([WIN.xs[3] + 1.3, ends]);
  for (const [a, b] of bays) bookcase(bins, books, N, a, b, 0, 6.3);
  bookcase(bins, books, FRAMES.south, -ends, ends, 0, GAL.under - 0.02);
  bookcase(bins, books, FRAMES.south, -ends, ends, GAL.y, 6.3);
  const E = FRAMES.east;
  bookcase(bins, books, E, -HZ + CASE_D, -0.95, 0, 6.3);
  bookcase(bins, books, E, -0.95, 0.95, 0, 4.4);
  bookcase(bins, books, E, 0.95, GAL.front - 0.12, 0, 6.3);
  bookcase(bins, books, FRAMES.west, -1.0, HZ - CASE_D, 0, 6.3);
  // a panel for the clock above the low middle case
  bins.oak.box(1.9, 1.9, 0.08, frameM(E, 0, 5.35, 0.04), 0.7);
}

/** A rolling library ladder hooked on a brass rail. */
function ladder(bins, f, u, vb, wb, vt, wt, railLen) {
  const len = Math.hypot(vt - vb, wt - wb);
  const th = Math.atan2(wt - wb, vt - vb);
  const base = mul(frameM(f, u, (vt + vb) / 2, (wt + wb) / 2), M(0, 0, 0, 0, th));
  for (const s of [-1, 1]) bins.oak.box(0.05, len, 0.035, mul(base, M(s * 0.22, 0, 0)), 0.9);
  for (let y = -len / 2 + 0.28; y < len / 2 - 0.1; y += 0.3) bins.oak.add(new THREE.CylinderGeometry(0.016, 0.016, 0.44, 8), mul(base, M(0, y, 0, 0, 0, Math.PI / 2)), "auto", 0.9);
  for (const s of [-1, 1]) {
    bins.brass.add(new THREE.CylinderGeometry(0.035, 0.035, 0.025, 14), mul(base, M(s * 0.22, -len / 2, 0.01, 0, 0, Math.PI / 2)));
    bins.brass.box(0.03, 0.08, 0.05, mul(base, M(s * 0.22, len / 2, -0.02)));
  }
  bins.brass.add(new THREE.CylinderGeometry(0.014, 0.014, railLen, 8), frameM(f, u, vt + 0.04, wt - 0.03).multiply(M(0, 0, 0, 0, 0, Math.PI / 2)));
}

// ---------------------------------------------------------------- tables, chairs, lamps

function buildTables(bins) {
  const lathe = [[0, 0], [0.05, 0], [0.055, 0.03], [0.04, 0.06], [0.038, 0.1], [0.052, 0.16], [0.06, 0.24], [0.05, 0.31], [0.036, 0.36], [0.04, 0.42], [0.052, 0.46], [0.045, 0.53], [0.062, 0.55], [0.062, 0.63], [0, 0.63]].map(([r, y]) => new THREE.Vector2(r, y));
  const tops = [];
  for (const tx of TABLE_X) {
    const z = TABLE.z;
    tops.push(M(tx, TABLE.top - 0.025, z));
    for (const s of [-1, 1]) {
      bins.oak.box(0.04, 0.1, TABLE.len - 0.24, M(tx + s * (TABLE.depth / 2 - 0.1), 0.58, z), 0.7);
      bins.oak.box(TABLE.depth - 0.24, 0.1, 0.04, M(tx, 0.58, z + s * (TABLE.len / 2 - 0.12)), 0.7);
      for (const lz of [-1.95, 0, 1.95]) bins.oak.add(new THREE.LatheGeometry(lathe, 10), M(tx + s * (TABLE.depth / 2 - 0.1), 0, z + lz), "auto", (x, y) => mix(0.55, 1, smooth(0, 0.3, y)));
    }
    bins.oak.box(0.05, 0.05, TABLE.len - 0.3, M(tx, 0.12, z), 0.6);
    for (const lz of [-1.95, 0, 1.95]) bins.oak.box(TABLE.depth - 0.2, 0.05, 0.05, M(tx, 0.12, z + lz), 0.6);
  }
  const top = new RoundedBoxGeometry(TABLE.depth, 0.05, TABLE.len, 2, 0.012);
  const g = mergeGeometries(tops.map((m) => top.clone().applyMatrix4(m)));
  top.dispose();
  return g;
}

/** A library chair, seat point at the origin, facing +Z: oak frame and an oxblood leather seat. */
function chairGeometry() {
  const wood = new Bin(0.6);
  const leather = new Bin(0.5);
  for (const s of [-1, 1]) {
    wood.box(0.034, 0.4, 0.034, M(s * 0.19, 0.2, 0.17), (x, y) => mix(0.6, 1, smooth(-0.2, 0.1, y)));
    wood.box(0.038, 0.95, 0.036, M(s * 0.19, 0.47, -0.205, 0, -0.085), (x, y) => mix(0.6, 1, smooth(-0.45, -0.1, y)));
    wood.box(0.02, 0.022, 0.34, M(s * 0.19, 0.13, -0.01));
  }
  wood.box(0.38, 0.022, 0.02, M(0, 0.13, 0.17));
  wood.box(0.44, 0.04, 0.42, M(0, 0.365, -0.01));
  for (let k = -2; k <= 2; k++) wood.box(0.092, 0.075, 0.03, M(k * 0.088, 0.875, -0.25 + 0.012 * Math.abs(k), k * -0.13, -0.085));
  for (const s of [-0.1, 0, 0.1]) wood.box(s === 0 ? 0.075 : 0.026, 0.38, 0.016, M(s, 0.64, -0.228, 0, -0.085));
  wood.box(0.4, 0.04, 0.025, M(0, 0.45, -0.205, 0, -0.085));
  leather.add(new RoundedBoxGeometry(0.41, 0.035, 0.39, 2, 0.012), M(0, 0.4045, 0.005));
  return { wood: wood.build(), leather: leather.build() };
}

/** Banker's lamp brass (base, hub, post, arm, pull chain); the lamp faces +Z. */
function lampBrassGeometry() {
  const b = new Bin(0.3);
  b.add(new RoundedBoxGeometry(0.24, 0.024, 0.13, 2, 0.008), M(0, 0.012, 0));
  b.add(new RoundedBoxGeometry(0.19, 0.014, 0.095, 2, 0.005), M(0, 0.031, 0));
  b.add(new THREE.CylinderGeometry(0.018, 0.026, 0.035, 14), M(0, 0.055, -0.03));
  b.add(new THREE.CylinderGeometry(0.0075, 0.0075, 0.27, 8), M(0, 0.205, -0.03));
  b.add(new THREE.SphereGeometry(0.013, 10, 8), M(0, 0.345, -0.03));
  b.add(new THREE.CylinderGeometry(0.006, 0.006, 0.09, 6), M(0, 0.33, 0.012, 0, Math.PI / 2));
  b.add(new THREE.CylinderGeometry(0.0016, 0.0016, 0.12, 4), M(0.1, 0.235, 0.075));
  b.add(new THREE.SphereGeometry(0.0085, 8, 6), M(0.1, 0.17, 0.075));
  return b.build();
}

/** The cased-glass shade: green outside, opal inside (aShade.x), how much it glows (aShade.y), and a bulb. */
function shadeGeometry() {
  const L = 0.18;
  const A = 0.1;
  const B = 0.088;
  const t = 0.92;
  const cross = new THREE.Shape();
  const segs = 18;
  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI;
    cross[i ? "lineTo" : "moveTo"](A * Math.cos(th), B * Math.sin(th));
  }
  for (let i = segs; i >= 0; i--) {
    const th = (i / segs) * Math.PI;
    cross.lineTo(A * t * Math.cos(th), B * t * Math.sin(th));
  }
  const parts = [];
  const shell = new THREE.ExtrudeGeometry(cross, { depth: 2 * L, bevelEnabled: false, curveSegments: 1 });
  shell.applyMatrix4(M(-L, 0, 0, Math.PI / 2));
  parts.push(shell.toNonIndexed());
  const cap = new THREE.Shape();
  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI;
    cap[i ? "lineTo" : "moveTo"](A * t * Math.cos(th), B * t * Math.sin(th));
  }
  for (const s of [-1, 1]) {
    const c = new THREE.ShapeGeometry(cap);
    c.applyMatrix4(M(s * (L - 0.004), 0, 0, -s * Math.PI / 2));
    parts.push(c.toNonIndexed());
    const o = new THREE.ShapeGeometry(cap);
    o.applyMatrix4(M(s * L, 0, 0, s * Math.PI / 2));
    parts.push(o.toNonIndexed());
  }
  const bulb = new THREE.SphereGeometry(0.026, 12, 8).toNonIndexed();
  bulb.translate(0, 0.035, 0);
  parts.push(bulb);
  for (const p of parts) for (const k of Object.keys(p.attributes)) if (k !== "position" && k !== "normal") p.deleteAttribute(k);
  const g = mergeGeometries(parts);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const sh = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const r = Math.hypot(z / A, y / B);
    const isBulb = Math.hypot(x, y - 0.035, z) < 0.03;
    // inside: faces whose normal points towards the shade's axis, or the inner end caps
    const toAxis = -(n.getY(i) * y / B + n.getZ(i) * z / A);
    const inner = isBulb || (r < 0.99 && (toAxis > 0.2 || Math.abs(x) < L - 0.002 && Math.abs(n.getX(i)) > 0.9));
    sh[i * 2] = inner ? 1 : 0;
    // the opal is brightest round the bulb and dims towards the lips, so the thin
    // strip of it seen from across a table does not break up into bright dots
    sh[i * 2 + 1] = isBulb ? 0.75 : inner ? (1 - 0.45 * (x / L) ** 2) * (0.35 + 0.65 * smooth(0, 0.6, y / B)) : 0.3 + 0.7 * (1 - y / B);
  }
  g.setAttribute("aShade", new THREE.BufferAttribute(sh, 2));
  // tip the shade towards the reader
  g.applyMatrix4(M(0, 0.335, 0.035, 0, -0.38));
  return g;
}

/** Four brass chandeliers down the crown of the vault; their opal globes are one emissive mesh. */
function buildChandeliers(bins) {
  const globes = [];
  const globe = (r, x, y, z, id) => {
    const g = new THREE.SphereGeometry(r, 16, 12);
    g.translate(x, y, z);
    g.setAttribute("aId", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(id), 1));
    g.deleteAttribute("uv");
    globes.push(g);
  };
  const crown = SPRING + RISE;
  [-8.25, -2.75, 2.75, 8.25].forEach((x, id) => {
    const y = 6.05;
    bins.brass.add(new THREE.CylinderGeometry(0.012, 0.012, crown - y - 0.5, 6), M(x, (crown + y + 0.5) / 2, 0));
    bins.brass.add(new THREE.ConeGeometry(0.12, 0.12, 16, 1, true), M(x, crown - 0.07, 0));
    bins.brass.add(new THREE.TorusGeometry(0.55, 0.018, 8, 48), M(x, y, 0, 0, Math.PI / 2));
    bins.brass.add(new THREE.TorusGeometry(0.3, 0.012, 6, 32), M(x, y - 0.2, 0, 0, Math.PI / 2));
    const bowl = [[0, -0.34], [0.07, -0.32], [0.12, -0.25], [0.13, -0.18], [0.03, -0.12], [0.02, 0.5], [0, 0.52]].map(([r, h]) => new THREE.Vector2(r, h));
    bins.brass.add(new THREE.LatheGeometry(bowl, 16), M(x, y, 0));
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const cx = x + Math.cos(a) * 0.55;
      const cz = Math.sin(a) * 0.55;
      bins.brass.add(new THREE.CylinderGeometry(0.024, 0.016, 0.06, 10), M(cx, y + 0.04, cz));
      bins.brass.add(new THREE.CylinderGeometry(0.006, 0.006, 0.6, 4), M((cx + x) / 2, y + 0.0, cz / 2, -a, 0, Math.PI / 2));
      if (k % 2 === 0) {
        const len = Math.hypot(0.55, 0.85);
        bins.brass.add(new THREE.CylinderGeometry(0.004, 0.004, len, 4), M((cx + x) / 2, y + 0.43, cz / 2, -a, 0, Math.atan2(0.55, 0.85)));
      }
      globe(0.062, cx, y + 0.13, cz, id);
    }
    globe(0.12, x, y - 0.42, 0, id);
  });
  // pendants under the gallery, between its columns: a rose, a rod, a gallery and a small opal globe
  for (const x of PEND.xs) {
    bins.brass.add(new THREE.CylinderGeometry(0.045, 0.06, 0.03, 12), M(x, GAL.under - 0.015, PEND.z));
    bins.brass.add(new THREE.CylinderGeometry(0.007, 0.007, GAL.under - PEND.y - 0.09, 6), M(x, (GAL.under + PEND.y + 0.03) / 2, PEND.z));
    bins.brass.add(new THREE.CylinderGeometry(0.03, 0.05, 0.035, 12), M(x, PEND.y + 0.065, PEND.z));
    globe(0.068, x, PEND.y, PEND.z, 4);
  }
  return mergeGeometries(globes);
}

/** The reading-room clock on the east wall: enamel face lit from behind, brass bezel, iron hands. */
function buildClock(map, bins, ironMat) {
  const base = frameM(FRAMES.east, 0, 5.35, 0.1);
  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  group.matrix.copy(base);
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 48),
    new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: new THREE.Color().setRGB(1, 0.85, 0.62), emissiveIntensity: 0.75, roughness: 0.45 }),
  );
  group.add(face);
  bins.brass.add(new THREE.TorusGeometry(0.645, 0.035, 10, 56), base);
  bins.brass.add(new THREE.TorusGeometry(0.69, 0.012, 6, 56), mul(base, M(0, 0, -0.01)));
  const hand = (len, w) => {
    const s = new THREE.Shape();
    s.moveTo(-w * 0.5, -0.09);
    s.lineTo(w * 0.5, -0.09);
    s.lineTo(w * 0.35, len * 0.7);
    s.lineTo(w * 1.4, len * 0.78);
    s.lineTo(0, len);
    s.lineTo(-w * 1.4, len * 0.78);
    s.lineTo(-w * 0.35, len * 0.7);
    s.lineTo(-w * 0.5, -0.09);
    const m = new THREE.Mesh(new THREE.ShapeGeometry(s), ironMat);
    group.add(m);
    return m;
  };
  const hour = hand(0.34, 0.03);
  const minute = hand(0.5, 0.02);
  hour.position.z = 0.012;
  minute.position.z = 0.02;
  return { group, hour, minute };
}

// ------------------------------------------------------------- desk things
// The library's own things down the middle of each table, outside every
// reader's working area: a square bottle of ink, the date stamp and its pad,
// a date-due card in its pocket, two volumes waiting to be shelved, and an
// enamel desk number in front of each lamp. One mesh, one painted sheet.

const SHEET = 512; // the sheet is laid out on a 512 grid (drawn at twice that on high quality)
const CELL = {
  ink: [0, 40, 96, 104], pad: [104, 40, 168, 104], card: [280, 40, 120, 200], pocket: [408, 40, 96, 132],
  bookA: [0, 250, 150, 208], bookB: [158, 250, 150, 208], num: [316, 250, 32, 22],
};
const swatch = (i) => [i * 32 + 8, 8, 16, 16];

function texProps(kit, k) {
  const serif = '"Fraunces Variable", Georgia, serif';
  return kit.canvasTexture(SHEET * k, SHEET * k, (ctx) => {
    ctx.scale(k, k);
    ctx.fillStyle = "#d9cfb4";
    ctx.fillRect(0, 0, SHEET, SHEET);
    ["#0a0e1c", "#14100d", "#7a4a22", "#2c1512", "#20302a", "#d9cfb4", "#5e1a14", "#1b2a46"].forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(i * 32, 0, 32, 32);
    });
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const text = (str, x, y, px, colour, weight = 600, gap = 0) => {
      ctx.font = `${weight} ${px}px ${serif}`;
      ctx.letterSpacing = `${gap}px`;
      ctx.fillStyle = colour;
      ctx.fillText(str, x, y);
    };
    const frame = ([x, y, w, h], inset, colour, lw = 1) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = lw;
      ctx.strokeRect(x + inset, y + inset, w - 2 * inset, h - 2 * inset);
    };
    const fill = ([x, y, w, h], colour) => {
      ctx.fillStyle = colour;
      ctx.fillRect(x, y, w, h);
    };
    // the ink label
    let c = CELL.ink;
    fill(c, "#e6dcc0");
    frame(c, 3, "#1b2a46", 2);
    frame(c, 7, "#1b2a46", 0.6);
    text("LAMPLIT", c[0] + 48, c[1] + 20, 9, "#1b2a46", 600, 2);
    text("Ink", c[0] + 48, c[1] + 47, 34, "#1b2a46", 700);
    fill([c[0] + 16, c[1] + 68, 64, 1], "#1b2a46");
    text("BLUE-BLACK", c[0] + 48, c[1] + 78, 8, "#7a2318", 600, 1.5);
    text("No. 4 · for fine nibs", c[0] + 48, c[1] + 91, 6.5, "#1b2a46", 500);
    // the stamp pad's lid
    c = CELL.pad;
    fill(c, "#20302a");
    frame(c, 4, "#c9a052", 1.2);
    ctx.fillStyle = "#e6dcc0";
    ctx.beginPath();
    ctx.ellipse(c[0] + 84, c[1] + 52, 62, 34, 0, 0, 6.283);
    ctx.fill();
    text("READING ROOM", c[0] + 84, c[1] + 38, 9, "#20302a", 600, 2);
    text("Stamp Pad", c[0] + 84, c[1] + 54, 19, "#20302a", 700);
    text("VIOLET · KEEP CLOSED", c[0] + 84, c[1] + 71, 6.5, "#7a2318", 600, 1);
    // the date-due card
    c = CELL.card;
    fill(c, "#e9e0c6");
    text("DATE DUE", c[0] + 60, c[1] + 15, 11, "#7a2318", 700, 2);
    ctx.strokeStyle = "rgba(60,80,120,0.55)";
    ctx.lineWidth = 0.6;
    for (let y = 28; y < 196; y += 14) {
      ctx.beginPath();
      ctx.moveTo(c[0] + 6, c[1] + y);
      ctx.lineTo(c[0] + 114, c[1] + y);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(c[0] + 60, c[1] + 28);
    ctx.lineTo(c[0] + 60, c[1] + 196);
    ctx.stroke();
    const r = kit.rng("due");
    ["14 NOV", "02 DEC", "27 DEC", "19 JAN", "08 FEB", "03 MAR", "21 MAR"].forEach((d, i) => {
      ctx.save();
      ctx.translate(c[0] + (i % 2 ? 87 : 33) + (r() - 0.5) * 6, c[1] + 36 + i * 14 + (r() - 0.5) * 3);
      ctx.rotate((r() - 0.5) * 0.16);
      text(d, 0, 0, 9, i === 6 ? "rgba(150,30,30,0.85)" : `rgba(70,40,120,${(0.5 + r() * 0.4).toFixed(2)})`, 700, 0.5);
      ctx.restore();
    });
    // its pocket
    c = CELL.pocket;
    fill(c, "#b3935a");
    fill([c[0], c[1], c[2], 5], "#9b7c48");
    text("THE READING ROOM", c[0] + 48, c[1] + 40, 7, "#3a2412", 700, 1);
    fill([c[0] + 22, c[1] + 48, 52, 0.8], "#3a2412");
    ["This book is due", "on the last date", "stamped inside."].forEach((l, i) => text(l, c[0] + 48, c[1] + 62 + i * 11, 7.5, "#3a2412", 500));
    text("QUIET, PLEASE", c[0] + 48, c[1] + 112, 6.5, "#7a2318", 700, 1.5);
    // two cloth covers
    [[CELL.bookA, "#5e1a14", ["ANNALS", "OF THE", "TIDES"], "VOL. III"], [CELL.bookB, "#1b2a46", ["A FIELD", "GUIDE TO", "QUIET"], "SECOND EDITION"]].forEach(([b, cloth, title, sub]) => {
      fill(b, cloth);
      for (let i = 0; i < 500; i++) fill([b[0] + r() * b[2], b[1] + r() * b[3], 1 + r() * 2, 1], `rgba(${r() < 0.5 ? "0,0,0" : "255,255,255"},${(r() * 0.07).toFixed(3)})`);
      frame(b, 9, "#c9a052", 1.6);
      frame(b, 13, "#c9a052", 0.6);
      title.forEach((l, i) => text(l, b[0] + 75, b[1] + 62 + i * 24, i === 1 ? 11 : 19, "#c9a052", 600, 2));
      fill([b[0] + 55, b[1] + 136, 40, 1], "#c9a052");
      text(sub, b[0] + 75, b[1] + 150, 7.5, "#c9a052", 600, 1.5);
    });
    // enamel desk numbers
    for (let i = 0; i < 24; i++) {
      const [x, y, w, h] = [CELL.num[0] + (i % 6) * 32, CELL.num[1] + Math.floor(i / 6) * 22, 32, 22];
      fill([x, y, w, h], "#ece3cb");
      frame([x, y, w, h], 2, "#1b140e", 0.8);
      text(String(i + 1), x + 16, y + 11.5, 13, "#1b140e", 700);
    }
    ctx.letterSpacing = "0px";
  }, { anisotropy: 8 });
}

function buildProps(bins, seats, rng, shadow) {
  const parts = [];
  /** Add a part; its UVs are squeezed into a cell of the sheet (or one point of a swatch). */
  const put = (geo, m, [x, y, w, h]) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * w) / SHEET, 1 - (y + (1 - uv.getY(i)) * h) / SHEET);
    parts.push(g.applyMatrix4(m));
  };
  const label = (w, d, m, cell) => put(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), m, cell);
  const book = (m, cell, cloth) => {
    for (const y of [0.002, 0.03]) put(new THREE.BoxGeometry(0.152, 0.004, 0.214), mul(m, M(0, y, 0)), swatch(cloth));
    put(new THREE.BoxGeometry(0.004, 0.032, 0.214), mul(m, M(-0.076, 0.016, 0)), swatch(cloth));
    put(new THREE.BoxGeometry(0.144, 0.024, 0.204), mul(m, M(0.002, 0.016, 0)), swatch(5));
    label(0.152, 0.214, mul(m, M(0, 0.0325, 0)), cell);
  };
  const handle = [[0, 0.028], [0.011, 0.028], [0.008, 0.042], [0.0075, 0.058], [0.015, 0.072], [0.019, 0.086], [0.015, 0.099], [0, 0.103]].map(([a, b]) => new THREE.Vector2(a, b));
  const kinds = {
    ink(m) {
      put(new RoundedBoxGeometry(0.05, 0.046, 0.05, 2, 0.006), mul(m, M(0, 0.023, 0)), swatch(0));
      put(new THREE.CylinderGeometry(0.011, 0.02, 0.012, 10), mul(m, M(0, 0.051, 0)), swatch(0));
      put(new THREE.CylinderGeometry(0.014, 0.014, 0.014, 12), mul(m, M(0, 0.063, 0)), swatch(1));
      put(new THREE.PlaneGeometry(0.04, 0.036), mul(m, M(0, 0.023, 0.0254)), CELL.ink);
      shadow(m, 0.11, 0.11, 0.7);
    },
    stamp(m) {
      const pad = mul(m, M(0, 0, 0.02, 0.12));
      put(new RoundedBoxGeometry(0.112, 0.014, 0.076, 1, 0.003), mul(pad, M(0, 0.007, 0)), swatch(4));
      label(0.104, 0.068, mul(pad, M(0, 0.0143, 0)), CELL.pad);
      const st = mul(m, M(0.105, 0, -0.01, -0.5));
      put(new THREE.BoxGeometry(0.05, 0.008, 0.018), mul(st, M(0, 0.004, 0)), swatch(3));
      put(new THREE.BoxGeometry(0.054, 0.02, 0.024), mul(st, M(0, 0.018, 0)), swatch(2));
      put(new THREE.LatheGeometry(handle, 10), st, swatch(2));
      bins.brass.add(new THREE.CylinderGeometry(0.0125, 0.0125, 0.006, 10), mul(st, M(0, 0.031, 0)));
      shadow(mul(m, M(0.03, 0, 0.01)), 0.24, 0.14, 0.6);
    },
    card(m) {
      label(0.075, 0.125, mul(m, M(0.004, 0.0009, -0.05, 0.05)), CELL.card);
      label(0.085, 0.115, mul(m, M(0, 0.0016, 0)), CELL.pocket);
    },
    books(m) {
      book(m, CELL.bookA, 6);
      book(mul(m, M(0.012, 0.032, -0.008, 0.22)), CELL.bookB, 7);
      shadow(m, 0.25, 0.3, 0.7);
    },
  };
  // [kind, side of the centre line, z, turn] per table: a different arrangement on each
  const plan = [
    [["ink", 1, -2.0, 0.3], ["stamp", -1, -0.72, 0], ["card", 1, -0.2, -0.2], ["books", 1, 0.78, 0.1]],
    [["books", -1, -2.62, -0.12], ["card", 1, -1.1, 0.15], ["stamp", 1, -0.2, 0.1], ["ink", -1, 0.2, -0.4]],
    [["stamp", 1, -2.0, -0.1], ["books", -1, -1.6, 0.08], ["ink", 1, -1.08, 0.5], ["card", -1, 0.2, 0.25]],
  ];
  plan.forEach((list, t) => {
    for (const [kind, side, z, turn] of list) kinds[kind](M(TABLE_X[t] + side * 0.085 + (rng() - 0.5) * 0.02, TABLE.top, z + (rng() - 0.5) * 0.04, side * Math.PI / 2 + turn));
  });
  seats.forEach((s, i) => {
    const m = M(s.lamp.position[0] - Math.sin(s.yaw) * 0.095, TABLE.top, s.lamp.position[2] - Math.cos(s.yaw) * 0.095, s.yaw + Math.PI);
    bins.brass.add(new RoundedBoxGeometry(0.062, 0.004, 0.03, 1, 0.0015), mul(m, M(0, 0.002, 0)));
    label(0.054, 0.022, mul(m, M(0, 0.0043, 0)), [CELL.num[0] + (i % 6) * 32 + 1, CELL.num[1] + Math.floor(i / 6) * 22 + 1, 30, 20]);
  });
  return mergeGeometries(parts);
}

// -------------------------------------------------------------------- room

const MOON_DIR = V3(0.34, -0.56, 0.76).normalize(); // cool light falling in through the north windows
const LADDER_FEET = [-5.1, -HZ + 1.5, 5.9, -HZ + 1.5, HX - 1.4, -3.3]; // x, z pairs on the floor

/** 24 seats: three tables of 8, four a side, ids in table order. */
function makeSeats() {
  const seats = [];
  TABLE_X.forEach((tx, t) => {
    for (const side of [1, -1])
      for (let k = 0; k < 4; k++) {
        const z = TABLE.z + (k - 1.5) * 0.9;
        const x = tx + side * (TABLE.depth / 2 + 0.13);
        const yaw = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        const rx = -Math.cos(yaw);
        const rz = Math.sin(yaw);
        const id = seats.length;
        seats.push({
          id,
          x,
          y: SEAT_Y,
          z,
          yaw,
          desk: [x + fx * 0.32, TABLE.top, z + fz * 0.32],
          table: `t${t}`,
          lamp: { id, position: [x + fx * 0.62 + rx * 0.2, TABLE.top + 0.37, z + fz * 0.62 + rz * 0.2] },
        });
      }
  });
  return seats;
}

/** Reflections and soft fill: a small stand-in hall lit like this one, as a PMREM. */
function buildEnvironment(kit) {
  const s = new THREE.Scene();
  const Y = -1.6;
  const add = (geo, colour, k, x, y, z, side = THREE.FrontSide) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(k), side }));
    m.position.set(x, y, z);
    s.add(m);
    return m;
  };
  add(new THREE.BoxGeometry(2 * HX, SPRING + RISE, 2 * HZ), 0x2b1a0f, 0.55, 0, Y + (SPRING + RISE) / 2, 0, THREE.BackSide);
  add(new THREE.PlaneGeometry(2 * HX, 2 * HZ).rotateX(-Math.PI / 2), 0x3a2313, 0.4, 0, Y + 0.02, 0);
  add(new THREE.PlaneGeometry(2 * HX, 2 * HZ).rotateX(Math.PI / 2), 0x4a3424, 0.2, 0, Y + 8.6, 0);
  for (const x of WIN.xs) add(new THREE.PlaneGeometry(1.8, 4.8), PAL.moon, 0.55, x, Y + 3.5, -HZ + 0.05);
  for (const f of [-1, 1]) add(new THREE.PlaneGeometry(6, 2.2).rotateY(-f * Math.PI / 2), PAL.moon, 0.35, f * (HX - 0.05), Y + 7.8, 0);
  for (const tx of TABLE_X) add(new THREE.BoxGeometry(0.4, 0.1, 3.8), PAL.lamp, 1.3, tx, Y + 1.05, TABLE.z);
  for (const x of [-8.25, -2.75, 2.75, 8.25]) add(new THREE.SphereGeometry(0.45, 12, 8), PAL.lamp, 2.5, x, Y + 6, 0);
  add(new THREE.PlaneGeometry(2.2, 3.8).rotateY(Math.PI / 2), 0xf0b070, 1.4, -HX + 0.05, Y + 1.9, DOOR.z);
  const tex = kit.envFromScene(s, 0.04);
  s.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  return tex;
}

function buildDust(kit, n) {
  const r = kit.rng("dust");
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n * 4);
  const col = new Float32Array(n * 3);
  const warm = new THREE.Color(PAL.lamp);
  const cool = new THREE.Color(PAL.moon);
  for (let i = 0; i < n; i++) {
    let c;
    let k;
    if (i % 5 < 3) {
      pos[i * 3] = TABLE_X[i % 3] + (r() - 0.5) * 2.6;
      pos[i * 3 + 1] = 0.75 + r() ** 1.5 * 1.6;
      pos[i * 3 + 2] = TABLE.z + (r() - 0.5) * 4.8;
      c = warm;
      k = 0.1 + r() * 0.28;
    } else {
      const s = r() * 7.5;
      pos[i * 3] = WIN.xs[Math.floor(r() * 4)] + (r() - 0.5) * 1.8 + MOON_DIR.x * s;
      pos[i * 3 + 1] = 1.3 + r() * 4.5 + MOON_DIR.y * s;
      pos[i * 3 + 2] = -HZ - 0.3 + MOON_DIR.z * s;
      if (pos[i * 3 + 1] < 0.3) pos[i * 3 + 1] = 0.3 + r() * 2;
      c = cool;
      k = 0.08 + r() * 0.2;
    }
    col[i * 3] = c.r * k;
    col[i * 3 + 1] = c.g * k;
    col[i * 3 + 2] = c.b * k;
    seed.set([r(), 0.4 + r() * 0.8, 0.004 + r() * 0.006, r()], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
  g.setAttribute("aCol", new THREE.BufferAttribute(col, 3));
  return g;
}

function buildShafts() {
  const pos = [];
  const beam = [];
  for (const c of WIN.xs)
    for (const v of [1.9, 3.45, 4.9]) {
      for (let i = 0; i < 6; i++) pos.push(c, v, -HZ - 0.3);
      beam.push(0, -1, 0, 1, 1, 1, 0, -1, 1, 1, 1, -1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aBeam", new THREE.Float32BufferAttribute(beam, 2));
  return g;
}

export async function buildRoom(kit) {
  const high = kit.quality !== "low";
  const S = high ? 1024 : 512;
  const group = new THREE.Group();
  group.name = "library";
  const fog = { color: new THREE.Color(PAL.fog), density: 0.024 };
  const env = buildEnvironment(kit);

  // ---- materials
  const clockTex = await texClock(kit, S / 2); // first: it loads the serif the labels and spines use too
  const oakTex = texOak(kit, S);
  const plasterTex = texPlaster(kit, S / 2);
  const mats = {
    plaster: new THREE.MeshStandardMaterial({ map: plasterTex, vertexColors: true, roughness: 0.92, envMapIntensity: 0.2 }),
    oak: new THREE.MeshStandardMaterial({ map: oakTex, vertexColors: true, roughness: 0.55, envMapIntensity: 0.4 }),
    iron: new THREE.MeshStandardMaterial({ color: PAL.iron, vertexColors: true, roughness: 0.45, metalness: 0.7, envMapIntensity: 0.8 }),
    brass: new THREE.MeshStandardMaterial({ color: PAL.brass, vertexColors: true, roughness: 0.3, metalness: 1, envMapIntensity: 1.2 }),
  };
  const bins = { plaster: new Bin(2.2), oak: new Bin(1.2), iron: new Bin(0.5), brass: new Bin(0.3) };

  // ---- architecture and fittings
  const [floor, rug] = buildFloor(kit, S);
  group.add(floor, rug, buildVault(kit, S / 2));
  buildShell(bins);
  const glassParts = [];
  buildWindows(bins, glassParts);
  buildGallery(bins);
  group.add(buildDoor(kit, bins));
  const thin = high ? 1 : 1.45;
  const books = bookList(kit.rng("books"), thin);
  buildShelves(bins, books);
  ladder(bins, FRAMES.north, -5.1 - 0, 0, 1.5, 5.85, CASE_D + 0.03, 2.6);
  ladder(bins, FRAMES.north, 5.9, 0, 1.5, 5.85, CASE_D + 0.03, 2.6);
  ladder(bins, FRAMES.east, -3.3, 0, 1.4, 5.85, CASE_D + 0.03, 4.4);
  ladder(bins, FRAMES.south, 1.8, GAL.y, 0.85, 6.0, CASE_D + 0.03, 3.0);
  const topGeo = buildTables(bins);
  const globeGeo = buildChandeliers(bins);
  const seats = makeSeats();
  const n = seats.length;
  const propShadows = [];
  const propGeo = buildProps(bins, seats, kit.rng("props"), (m, w, d, k) => propShadows.push([m.elements[12], m.elements[14], Math.atan2(m.elements[8], m.elements[10]), w, d, k]));
  const clock = buildClock(clockTex, bins, new THREE.MeshStandardMaterial({ color: 0x0d0a08, roughness: 0.4, metalness: 0.5 }));
  clock.group.matrix.decompose(clock.group.position, clock.group.quaternion, clock.group.scale);
  clock.group.matrixAutoUpdate = true;
  group.add(clock.group);

  const hall = (x, y, z) => hallAO(x, y, z);
  const meshOf = (geo, mat, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  meshOf(bins.plaster.build(hall), mats.plaster);
  patchWarm(mats.oak);
  meshOf(bakeWarm(bins.oak.build(hall)), mats.oak);
  meshOf(bins.iron.build(), mats.iron);
  meshOf(bins.brass.build(), mats.brass, false);
  const sheen = texTopSheen(kit);
  const topMat = new THREE.MeshPhysicalMaterial({ map: texTop(kit, S), roughness: 0.8, roughnessMap: sheen, clearcoat: 1, clearcoatMap: sheen, clearcoatRoughness: 0.3, envMapIntensity: 0.8 });
  const poolAt = patchPools(topMat, ROOM.seats, POOL_GAIN);
  patchMirror(topMat, 0.04, "mix(0.12, 1.0, material.clearcoat)");
  const tops = meshOf(topGeo, topMat);
  tops.name = "table-tops";
  meshOf(propGeo, new THREE.MeshStandardMaterial({ map: texProps(kit, high ? 2 : 1), roughness: 0.42, envMapIntensity: 0.7 }), false).name = "desk-things";

  // books: one instanced draw
  const bookGeo = bookGeometry();
  const nBooks = books.vars.length;
  bookGeo.setAttribute("aVar", new THREE.InstancedBufferAttribute(new Float32Array(books.vars), 1));
  const bookMat = new THREE.MeshStandardMaterial({ map: texBooks(kit, S), roughness: 0.72, envMapIntensity: 0.5 });
  patchBooks(bookMat);
  patchWarm(bookMat);
  bookGeo.setAttribute("aWarm", new THREE.InstancedBufferAttribute(new Float32Array(books.warm), 1));
  const bookMesh = new THREE.InstancedMesh(bookGeo, bookMat, nBooks);
  bookMesh.instanceMatrix.array.set(books.mats);
  bookMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(books.cols), 3);
  bookMesh.receiveShadow = true;
  bookMesh.computeBoundingSphere();
  group.add(bookMesh);

  // the rain windows
  const glassGeo = mergeGeometries(glassParts);
  const city = paintCity(kit, high ? 2048 : 1024);
  const glassMat = glassMaterial(city, high, fog);
  const glass = new THREE.Mesh(glassGeo, glassMat);
  group.add(glass);

  // chandeliers
  const globeMat = globeMaterial(fog);
  group.add(new THREE.Mesh(globeGeo, globeMat));

  // ---- seats, chairs, lamps, pools
  const chairGeo = chairGeometry();
  const chairWood = new THREE.InstancedMesh(chairGeo.wood, new THREE.MeshStandardMaterial({ map: oakTex, vertexColors: true, roughness: 0.5, envMapIntensity: 0.6 }), n);
  const chairSeat = new THREE.InstancedMesh(chairGeo.leather, new THREE.MeshStandardMaterial({ color: PAL.chairLeather, vertexColors: true, roughness: 0.48, envMapIntensity: 0.7 }), n);
  const lampBrass = new THREE.InstancedMesh(lampBrassGeometry(), mats.brass, n);
  const shadeGeo = shadeGeometry();
  const shadeOn = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
  shadeGeo.setAttribute("aK", shadeOn);
  const shadeMat = new THREE.MeshStandardMaterial({ color: PAL.shade, roughness: 0.07, envMapIntensity: 1.6 });
  patchShade(shadeMat, new THREE.Color().setRGB(2.0, 1.27, 0.56), new THREE.Color().setRGB(0.011, 0.125, 0.046));
  const shades = new THREE.InstancedMesh(shadeGeo, shadeMat, n);
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shadowGeo = plane;
  const columnsX = [-8.25, -5.5, -2.75, 0, 2.75, 5.5, 8.25];
  // contact shadows: chairs, columns, then the lamp bases and the desk things on the tops
  const nFloor = n + columnsX.length;
  const shadowK = new THREE.InstancedBufferAttribute(new Float32Array(nFloor + n + propShadows.length).fill(0.5), 1);
  shadowGeo.setAttribute("aK", shadowK);
  const contact = new THREE.InstancedMesh(shadowGeo, decalMaterial(0.75), shadowK.count);
  chairWood.castShadow = chairSeat.castShadow = true;
  chairWood.receiveShadow = chairSeat.receiveShadow = lampBrass.receiveShadow = true;
  group.add(chairWood, chairSeat, lampBrass, shades, contact);

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const yAxis = V3(0, 1, 0);
  const p = V3();
  const one = V3(1, 1, 1);
  const flat = (x, y, z, yaw, sx, sz) => m4.compose(p.set(x, y, z), q.setFromAxisAngle(yAxis, yaw), V3(sx, 1, sz));
  const jitter = kit.rng("chairs");
  const lean = seats.map(() => [(jitter() - 0.5) * 0.16, (jitter() - 0.5) * 0.06]);
  seats.forEach((s, i) => {
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    const rx = -Math.cos(s.yaw);
    const rz = Math.sin(s.yaw);
    m4.compose(p.set(s.lamp.position[0], TABLE.top, s.lamp.position[2]), q.setFromAxisAngle(yAxis, s.yaw + Math.PI), one);
    lampBrass.setMatrixAt(i, m4);
    shades.setMatrixAt(i, m4);
    poolAt[i].set(s.x + fx * 0.36 + rx * 0.07, s.z + fz * 0.36 + rz * 0.07, s.yaw, 0);
    contact.setMatrixAt(nFloor + i, flat(s.lamp.position[0], TABLE.top + 0.001, s.lamp.position[2], s.yaw, 0.36, 0.25));
    shadowK.array[nFloor + i] = 0.9;
  });
  propShadows.forEach(([x, z, yaw, w, d, k], i) => {
    contact.setMatrixAt(nFloor + n + i, flat(x, TABLE.top + 0.001, z, yaw, w, d));
    shadowK.array[nFloor + n + i] = k;
  });
  columnsX.forEach((x, i) => contact.setMatrixAt(n + i, flat(x, 0.01, GAL.front + 0.16, 0, 0.6, 0.6)));

  // ---- light
  const moon = new THREE.DirectionalLight(PAL.moon, 2.8);
  moon.position.copy(MOON_DIR).multiplyScalar(-30);
  moon.castShadow = true;
  moon.shadow.mapSize.set(high ? 2048 : 1024, high ? 2048 : 1024);
  Object.assign(moon.shadow.camera, { left: -16, right: 16, top: 14, bottom: -14, near: 8, far: 56 });
  moon.shadow.bias = -0.0004;
  moon.shadow.normalBias = 0.03;
  moon.shadow.radius = 3;
  group.add(moon, moon.target);
  const tableLights = TABLE_X.map((tx) => {
    const l = new THREE.PointLight(PAL.lamp, 0, 7, 2);
    l.position.set(tx, 1.65, TABLE.z);
    group.add(l);
    return l;
  });
  const vault = new THREE.PointLight(PAL.lamp, 8, 22, 2);
  vault.position.set(0, 5.5, -0.5);
  const hemi = new THREE.HemisphereLight(0x6f6a80, 0x2a1a10, 0.25);
  group.add(vault, hemi);

  // ---- atmosphere
  const dust = new THREE.Points(buildDust(kit, high ? 1400 : 450), dustMaterial(fog));
  dust.frustumCulled = false;
  const shafts = new THREE.Mesh(buildShafts(), shaftMaterial(fog, PAL.moon, MOON_DIR));
  shafts.visible = high;
  shafts.frustumCulled = false;
  group.add(dust, shafts);

  // ---- occupancy: lamps fade on, chairs come out
  const level = new Float32Array(n);
  const target = new Float32Array(n);
  const from = new Float32Array(n);
  const since = new Float32Array(n);
  let lastT = 0;
  let dirty = true;
  const apply = () => {
    const lit = [0, 0, 0];
    seats.forEach((s, i) => {
      const k = level[i];
      lit[i >> 3] += k;
      const [ry, side] = lean[i];
      const pull = mix(0.17, 0, k);
      const fx = Math.sin(s.yaw);
      const fz = Math.cos(s.yaw);
      const yaw = s.yaw + ry * mix(1, 0.25, k);
      const cx = s.x + fx * pull + Math.cos(s.yaw) * side;
      const cz = s.z + fz * pull - Math.sin(s.yaw) * side;
      m4.compose(p.set(cx, 0, cz), q.setFromAxisAngle(yAxis, yaw), one);
      chairWood.setMatrixAt(i, m4);
      chairSeat.setMatrixAt(i, m4);
      contact.setMatrixAt(i, flat(cx - fx * 0.02, 0.01, cz - fz * 0.02, yaw, 0.62, 0.62));
      shadeOn.array[i] = k;
      poolAt[i].w = k;
    });
    chairWood.instanceMatrix.needsUpdate = chairSeat.instanceMatrix.needsUpdate = contact.instanceMatrix.needsUpdate = true;
    shadeOn.needsUpdate = true;
    tableLights.forEach((l, t) => (l.intensity = 2.2 * Math.pow(lit[t] / 8, 0.6)));
    dirty = false;
  };
  apply();
  shades.instanceMatrix.needsUpdate = lampBrass.instanceMatrix.needsUpdate = true;

  const flick = kit.rng("flicker");
  const ph = [flick() * 6.3, flick() * 6.3, flick() * 6.3];
  let tz = null;
  const buf = new THREE.Vector2();
  const shots = {
    wide: { pos: [10.0, 1.95, 2.0], look: [-6.0, 1.55, -0.8], fov: 52 },
    phone: { pos: [9.0, 1.5, 2.8], look: [-6.0, 0.0, -0.5], fov: 23 },
    drift: [
      { pos: [9.6, 3.4, 3.6], look: [-3, 1.4, -1.2], fov: 46 },
      { pos: [3.0, 2.6, 3.9], look: [-3.5, 1.3, -2.6], fov: 48 },
      { pos: [-8.6, 3.1, 3.2], look: [2.5, 1.5, -1.6], fov: 48 },
      { pos: [-3.0, 2.5, -4.4], look: [4.0, 1.4, 0.4], fov: 50 },
      { pos: [6.2, 5.6, -1.6], look: [-6, 1.6, 0.4], fov: 50 },
    ],
  };

  return {
    group,
    seats,
    staff: STAFF,
    background: new THREE.Color(PAL.night),
    environment: env,
    fog: new THREE.FogExp2(PAL.fog, fog.density),
    look: {
      toneMapping: THREE.ACESFilmicToneMapping,
      exposure: 1.15,
      bloom: { strength: 0.72, radius: 0.62, threshold: 0.9 },
      grade: { vignette: 0.34, grain: 0.032, warmth: 0.12 },
    },
    shots,
    seatView(seat) {
      const fx = Math.sin(seat.yaw);
      const fz = Math.cos(seat.yaw);
      // over the shoulder away from the windows, looking across towards them;
      // a reader facing a near end wall turns further towards the rain
      const wall = HX - seat.x * Math.sign(fx);
      const d = clamp01((9 - wall) / 4);
      // (wide enough that your own head sits in the lower corner, not over your desk)
      return {
        pos: [seat.x - fx * 0.75, 1.52, seat.z - fz * 0.75 + 0.55 + 0.2 * d],
        look: [seat.x + fx * 2.8, 0.98 + 0.35 * d, seat.z + fz * 2.8 - 0.25 - 1.2 * d],
        fov: 54,
      };
    },
    bounds: { min: [-HX + 0.9, 0.6, -HZ + 0.9], max: [HX - 0.9, SPRING + 1.8, GAL.front - 0.4] },
    ambience: { rain: 0.85, tone: "library" },
    // where a standing visitor's head may go, with about 0.25 m to spare: inside
    // the bookcases on every wall, short of the gallery's columns, clear of each
    // table with its chairs pulled out, and clear of the three ladders
    walkable(x, z) {
      if (x < -HX + CASE_D + 0.3 || x > HX - CASE_D - 0.3 || z < -HZ + CASE_D + 0.3 || z > GAL.front - 0.25) return false;
      for (let i = 0; i < 3; i++) if (Math.abs(x - TABLE_X[i]) < 1.45 && Math.abs(z - TABLE.z) < 2.35) return false;
      for (let i = 0; i < LADDER_FEET.length; i += 2) if (Math.abs(x - LADDER_FEET[i]) < 0.6 && Math.abs(z - LADDER_FEET[i + 1]) < 0.6) return false;
      return true;
    },
    setOccupied(id, on) {
      if (!(id >= 0 && id < n)) return;
      const want = on ? 1 : 0;
      if (target[id] === want) return;
      from[id] = level[id];
      target[id] = want;
      since[id] = lastT;
      if (kit.capture) level[id] = from[id] = want;
      dirty = true;
    },
    update(t, dt, info) {
      lastT = t;
      for (let i = 0; i < n; i++) {
        if (level[i] === target[i]) continue;
        const k = clamp01((t - since[i]) / 0.4);
        level[i] = k >= 1 ? target[i] : from[i] + (target[i] - from[i]) * k * k * (3 - 2 * k);
        dirty = true;
      }
      if (dirty) apply();
      const slow = info.reduced ? 0.3 : 1;
      glassMat.uniforms.uTime.value = t * slow;
      // the rain comes heavier and lighter over minutes
      glassMat.uniforms.uRain.value = info.reduced ? 0.9 : 0.82 + 0.13 * Math.sin(t * 0.045 + ph[1]) + 0.05 * Math.sin(t * 0.13 + ph[2]);
      shafts.material.uniforms.uTime.value = t * slow;
      dust.material.uniforms.uTime.value = info.reduced ? 0 : t;
      const cam = info.camera;
      if (cam) {
        const h = kit.renderer.getDrawingBufferSize(buf).y;
        dust.material.uniforms.uScale.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
      }
      // one chandelier breathes very slowly; the vault light follows a little
      const f = info.reduced ? 1 : 1 - 0.07 * (0.5 + 0.5 * (0.6 * Math.sin(t * 0.37 + ph[0]) + 0.3 * Math.sin(t * 0.91 + ph[1]) + 0.1 * Math.sin(t * 2.3 + ph[2])));
      globeMat.uniforms.uLevel.value[2] = f;
      vault.intensity = 8 * (0.97 + 0.03 * f);
      // the clock shows local time (UTC in captures, so frames match on every machine)
      if (tz === null) tz = kit.capture || info.capture ? 0 : new Date(info.now).getTimezoneOffset();
      const mins = (((info.now / 60000 - tz) % 1440) + 1440) % 1440;
      clock.minute.rotation.z = -((mins % 60) / 60) * Math.PI * 2;
      clock.hour.rotation.z = -(((mins / 60) % 12) / 12) * Math.PI * 2;
    },
    detail(k) {
      shafts.visible = high && k >= 1;
      dust.visible = k >= 0.6;
      glassMat.uniforms.uDetail.value = k >= 0.5 ? 1 : 0;
    },
    dispose() {
      group.traverse((o) => {
        o.geometry?.dispose();
        const list = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of list) {
          for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
          for (const u of Object.values(m.uniforms ?? {})) if (u.value && u.value.isTexture) u.value.dispose();
          m.dispose();
        }
      });
      env.dispose();
    },
  };
}
