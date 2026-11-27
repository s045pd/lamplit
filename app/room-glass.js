/*! Lamplit 1.4.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// The Glasshouse: a café in an old iron-and-glass conservatory on a rainy
// morning. Rain runs down the curved roof, beads sit and slide on the side
// panes, soft daylight falls on marble tables, bentwood chairs and a crowd of
// ferns and palms; warm globe lamps glow over the tables. Everything is made
// here in code, including the wet garden outside: a small scene of its own,
// captured once into a prefiltered cube that the glass looks into.
// Contract: docs/issue533/study-with-me-rooms-3d/architecture.md; art notes:
// art-glass.md beside it. Metres, floor at y = 0; the house runs along X
// (18 m by 11 m, ridge 6.6 m), brick wall and counter at x = -9, doors at +9.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export const ROOM = {
  id: "glass",
  title: "The Glasshouse",
  line: "A café under an old glass roof on a rainy morning. Ferns, marble tables, rain on the panes.",
  seats: 20,
};

// The room's staff (people.js draws them; they are not people and take no
// desk). A stop is [x, z, facing, act, seconds, how]: staffPath in people.js.
// The barista works behind the counter on a duckboard (`lift`, `board`: centre
// x, z and size); `rest` is where her cup waits on the marble. The gardener
// goes round the north aisle with a watering can, to the ferns under the palm
// and the two by the door, and back to the counter.
export const STAFF = [
  {
    role: "barista",
    look: { skin: 4, hair: 5, hairColor: 0, top: 3, topColor: 0, extra: 0 },
    wear: ["apron", "#5f7f66"],
    left: ["cup", "#eee6d6"],
    right: ["cloth", "#efe9df"],
    lift: 0.45,
    board: [-8.04, -0.3, 0.74, 6.2],
    rest: [-7.5, 1.085, 0.44],
    route: [
      [-7.84, 0.5, 1.571, "polish", 8, 0],
      [-7.84, 0.5, 1.571, "put", 2.4, 0],
      [-7.84, -1.25, 1.571, "reach", 4, 0],
      [-7.84, 2.2, 1.571, "wipe", 5, 0],
      [-8, 2.2, -1.571, "reach", 3.5, 0],
      [-7.84, 0.5, 1.571, "take", 2.4, 0],
    ],
  },
  {
    role: "gardener",
    look: { skin: 2, hair: 0, hairColor: 4, top: 3, topColor: 0, extra: 0 },
    wear: ["apron", "#b66640"],
    right: ["can", "#b9793f"],
    route: [
      [-6.3, 2, -1.571, "idle", 3, 0],
      [-6.3, -2.4, null, "idle", 0.8, 0],
      [2.9, -2.4, null, "idle", 0.8, 0],
      [3.25, -1.15, 0, "pour", 4, 0],
      [4.6, -1.08, 0, "pour", 4, 0],
      [7.68, -1.5, 1.571, "pour", 4, 0],
      [7.68, 1.5, 1.571, "pour", 4, 0],
      [4.9, -2.4, null, "idle", 0.8, 0],
      [-6.3, -2.4, null, "idle", 0.8, 0],
    ],
  },
];

// Palette (sRGB)
const PAL = {
  sky: 0xc4cfd2,
  fog: 0xaebbb8,
  daylight: 0xe4ecf1,
  iron: 0x4b7266, // verdigris paint
  brick: 0x8a4a35,
  brass: 0xc9a25c,
  chrome: 0xd6dadc,
  lamp: 0xffc48c, // 2700 K
};

// Layout
const HX = 9; // half length
const HZ = 5.5; // half width
const PLINTH = 0.62; // brick plinth under the side glass
const EAVE = 3.1;
const RIDGE = 6.6;
const SAG = RIDGE - EAVE;
const R = (HZ * HZ + SAG * SAG) / (2 * SAG); // the roof is a circular arc
const YC = RIDGE - R; // its centre height
const TH = Math.asin(HZ / R); // half angle of the arc
const WALL = 0.34; // plinth thickness
const RIB_X = Array.from({ length: 13 }, (_, i) => -HX + i * 1.5);
const SEAT_Y = 0.42;
const TOP = 0.68;
const LONG = { x: -0.6, len: 3.6, depth: 1.0, pitch: 0.85 };
const SMALL = { w: 0.7, d: 0.9, z: 4.15, xs: [-4.6, -1.0, 2.6] };
const COUNTER = { x: -7.0, z0: -3.3, z1: 2.7, h: 1.0, d: 0.66 };
const DOOR = { half: 0.8, h: 2.45 };
const OCULUS = { y: 4.7, r: 0.95 };
const POOL_GAIN = 1.7;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const hsl = (h, s, l, a = 1) => `hsla(${h.toFixed(1)},${(s * 100).toFixed(1)}%,${(l * 100).toFixed(1)}%,${a})`;
const roofY = (z) => YC + Math.sqrt(Math.max(0, R * R - z * z));

/** A transform from position, Euler angles (YXZ order) and scale. */
function M(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ"));
  return new THREE.Matrix4().compose(V3(x, y, z), q, V3(sx, sy, sz));
}

/** Static parts merged per material, with box-projected UVs (metres) and occlusion in vertex colours. */
class Bin {
  constructor(scale = 1) {
    this.parts = [];
    this.scale = scale;
  }
  add(geo, m = null, uv = "auto", ao = 1, tint = null) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (uv === "auto" || !g.attributes.uv) autoUV(g, this.scale);
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = typeof ao === "function" ? ao(p.getX(i), p.getY(i), p.getZ(i)) : ao;
      for (let c = 0; c < 3; c++) col[i * 3 + c] = k * (tint ? tint[c] : 1);
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    if (m) g.applyMatrix4(m);
    this.parts.push(g);
    return g;
  }
  box(w, h, d, m, ao = 1) {
    return this.add(new THREE.BoxGeometry(w, h, d), m, "auto", ao);
  }
  /** A tube through points [[x, y, z], ...]. */
  tube(pts, r, segs = 24, radial = 6, ao = 1, tint = null) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => (p.isVector3 ? p : V3(...p))));
    return this.add(new THREE.TubeGeometry(curve, segs, r, radial, false), null, "keep", ao, tint);
  }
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

/** Multiply occlusion ao(x, y, z, nx, ny, nz) into the vertex colours. */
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

/** Occlusion of the house: the floor line, corners, the back wall. */
function houseAO(x, y, z) {
  const wall = Math.min(HX - Math.abs(x), HZ - Math.abs(z));
  return mix(0.62, 1, smooth(0, 0.9, y)) * mix(0.78, 1, smooth(0, 1.1, wall + y * 0.4)) * (x < -HX + 0.05 ? mix(0.8, 1, smooth(0, 2.5, y)) : 1);
}

// ---- seats

/** A pendant per facing pair, a hurricane lamp per table for two, the counter's lamps (always on). */
function makeLamps() {
  const lamps = [];
  for (let k = 0; k < 4; k++) lamps.push({ id: lamps.length, kind: "pendant", position: [LONG.x + (k - 1.5) * LONG.pitch, 1.86, 0] });
  for (let s = 0; s < 6; s++) {
    const side = s < 3 ? -1 : 1;
    lamps.push({ id: lamps.length, kind: "hurricane", position: [SMALL.xs[s % 3], TOP + 0.09, side * (SMALL.z + 0.22)] });
  }
  for (const z of [-1.9, 1.3]) lamps.push({ id: lamps.length, kind: "counter", position: [COUNTER.x - 0.3, 2.25, z] });
  for (const z of [-4.2, 3.7]) lamps.push({ id: lamps.length, kind: "sconce", position: [-HX + 0.2, 2.35, z] });
  return lamps;
}

/** Seats 0-7 at the long table (four a side), 8-19 at the six tables for two. */
function makeSeats(lamps) {
  const seats = [];
  const add = (x, z, yaw, table, lamp) => {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    seats.push({ id: seats.length, x, y: SEAT_Y, z, yaw, desk: [x + fx * 0.32, TOP, z + fz * 0.32], table, lamp });
  };
  const zs = LONG.depth / 2 + 0.13;
  for (const side of [-1, 1])
    for (let k = 0; k < 4; k++) add(LONG.x + (k - 1.5) * LONG.pitch, side * zs, side < 0 ? 0 : Math.PI, "long", lamps[k]);
  for (let s = 0; s < 6; s++) {
    const xc = SMALL.xs[s % 3];
    const zc = (s < 3 ? -1 : 1) * SMALL.z;
    const xs = SMALL.d / 2 + 0.13;
    add(xc - xs, zc, Math.PI / 2, `s${s}`, lamps[4 + s]);
    add(xc + xs, zc, -Math.PI / 2, `s${s}`, lamps[4 + s]);
  }
  return seats;
}

// ---- textures
// Painted once on canvases; `S` is the high-quality size (halved on phones).

/** A cheap per-pixel hash in 0..1 (speckle that needs no continuity). */
const hash2 = (x, y) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

/** Multiply every painted pixel by fn(x, y). */
function shade(ctx, w, h, fn) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const k = fn(x, y, d, i);
      d[i] *= k;
      d[i + 1] *= k;
      d[i + 2] *= k;
    }
  ctx.putImageData(img, 0, 0);
}

/** Encaustic tiles in an original pattern, 2 x 2 tiles per 0.4 m repeat. */
function texTiles(kit, S) {
  const T = S / 2;
  const nz = kit.noise(51);
  const C = { cream: "#cdbf9f", sage: "#7b957a", clay: "#a65a44", slate: "#505d55", line: "#66746a" };
  return kit.canvasTexture(S, S, (ctx) => {
    const poly = (cx, cy, pts, c) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(cx + x, cy + y) : ctx.moveTo(cx + x, cy + y)));
      ctx.closePath();
      ctx.fill();
    };
    const disc = (x, y, r, c) => poly(x, y, Array.from({ length: 48 }, (_, i) => [Math.cos(i * 0.1309) * r, Math.sin(i * 0.1309) * r]), c);
    const star = (x, y, ro, ri, c) => poly(x, y, Array.from({ length: 16 }, (_, i) => [Math.cos(i * 0.3927 + 0.3927) * (i % 2 ? ri : ro), Math.sin(i * 0.3927 + 0.3927) * (i % 2 ? ri : ro)]), c);
    const lozenge = (x, y, r, c) => poly(x, y, [[0, -r], [r, 0], [0, r], [-r, 0]], c);
    for (let ty = 0; ty < 2; ty++)
      for (let tx = 0; tx < 2; tx++) {
        const x0 = tx * T;
        const y0 = ty * T;
        const xc = x0 + T / 2;
        const yc = y0 + T / 2;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x0, y0, T, T);
        ctx.clip();
        ctx.fillStyle = C.cream;
        ctx.fillRect(x0, y0, T, T);
        ctx.strokeStyle = C.line;
        ctx.lineWidth = T * 0.014;
        ctx.strokeRect(x0 + T * 0.07, y0 + T * 0.07, T * 0.86, T * 0.86);
        ctx.fillStyle = C.sage;
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2;
          ctx.beginPath();
          ctx.ellipse(xc + Math.cos(a) * T * 0.31, yc + Math.sin(a) * T * 0.31, T * 0.12, T * 0.042, a, 0, 6.2832);
          ctx.fill();
        }
        lozenge(xc, yc, T * 0.2, C.clay);
        lozenge(xc, yc, T * 0.115, C.cream);
        disc(xc, yc, T * 0.04, C.slate);
        for (const [cx, cy] of [[x0, y0], [x0 + T, y0], [x0, y0 + T], [x0 + T, y0 + T]]) {
          disc(cx, cy, T * 0.34, C.slate);
          star(cx, cy, T * 0.29, T * 0.165, C.sage);
          ctx.strokeStyle = C.cream;
          ctx.lineWidth = T * 0.016;
          ctx.beginPath();
          ctx.arc(cx, cy, T * 0.215, 0, 6.2832);
          ctx.stroke();
          disc(cx, cy, T * 0.075, C.clay);
        }
        ctx.restore();
      }
    // pigment mottling, cement speckle, a tone per tile and the fine joints
    const r = kit.rng("tiles");
    const tone = [0, 1, 2, 3].map(() => 0.92 + r() * 0.1);
    const jw = Math.max(1, S / 512);
    shade(ctx, S, S, (x, y) => {
      const jx = Math.min(x % T, T - 1 - (x % T));
      const jy = Math.min(y % T, T - 1 - (y % T));
      const j = Math.min(jx, jy);
      const f = nz.fbm((x / S) * 8, (y / S) * 8, 3, 8);
      return tone[(y < T ? 0 : 2) + (x < T ? 0 : 1)] * (0.93 + (f - 0.5) * 0.2 + (hash2(x, y) - 0.5) * 0.07) * (j < jw ? 0.5 : j < 2.5 * jw ? 0.82 : 1);
    });
  });
}

/** Old brick in lime mortar: 4 a course, 12 courses per 0.9 m. */
function texBrick(kit, S) {
  const nz = kit.noise(61);
  return kit.canvasTexture(S, S, (ctx, w, h) => {
    const r = kit.rng("brick");
    ctx.fillStyle = "#a09480";
    ctx.fillRect(0, 0, w, h);
    const bw = w / 4;
    const bh = h / 12;
    const j = Math.max(2, w * 0.013);
    for (let c = 0; c < 12; c++)
      for (let k = 0; k < 4; k++) {
        const x = (k + (c % 2) * 0.5) * bw;
        const y = c * bh;
        const fill = hsl(8 + r() * 16, 0.34 + r() * 0.22, (0.25 + r() * 0.13) * (r() < 0.12 ? 0.7 : 1));
        const sheen = r();
        for (const ox of [0, -w]) {
          ctx.fillStyle = fill;
          ctx.fillRect(x + ox + j / 2, y + j / 2, bw - j, bh - j);
          const g = ctx.createLinearGradient(0, y, 0, y + bh);
          g.addColorStop(0, `rgba(255,214,180,${(0.04 + sheen * 0.08).toFixed(3)})`);
          g.addColorStop(1, "rgba(0,0,0,0.14)");
          ctx.fillStyle = g;
          ctx.fillRect(x + ox + j / 2, y + j / 2, bw - j, bh - j);
        }
      }
    // speckle, a lime bloom across the face, a shadow under each course
    shade(ctx, w, h, (x, y, d, i) => {
      const bloom = smooth(0.58, 0.8, nz.fbm((x / w) * 3 + 5, (y / h) * 3, 3, 3)) * 0.4;
      d[i] = mix(d[i], 214, bloom);
      d[i + 1] = mix(d[i + 1], 206, bloom);
      d[i + 2] = mix(d[i + 2], 190, bloom);
      const under = (y % bh) / bh < 0.06 ? 0.75 : 1;
      return (0.9 + (nz.fbm((x / w) * 12, (y / h) * 12, 3, 12) - 0.5) * 0.3 + (hash2(x, y) - 0.5) * 0.12) * under;
    });
  });
}

/** Cream marble with soft grey veins, seamless over its tile. */
function texMarble(kit, S) {
  const nz = kit.noise(71);
  return kit.canvasTexture(S, S, (ctx, w, h) =>
    kit.paintPixels(ctx, w, h, (x, y, out) => {
      const u = x / w;
      const v = y / h;
      const warp = nz.fbm(u * 3, v * 3, 4, 3);
      const a = Math.abs(Math.sin((u + v * 2) * Math.PI + warp * 6));
      const b = Math.abs(Math.sin((u * 3 - v) * Math.PI + nz.fbm(u * 6 + 3, v * 6, 3, 6) * 8));
      const vein = Math.exp(-a * 18) * 0.5 + Math.exp(-b * 55) * 0.28;
      const k = 0.96 + (nz.fbm(u * 4 + 9, v * 4, 3, 4) - 0.5) * 0.09;
      out[0] = mix(206 * k, 128, vein);
      out[1] = mix(198 * k, 126, vein);
      out[2] = mix(182 * k, 117, vein);
    }),
  );
}

/** Verdigris paint on iron: mottling, chalky bloom, chips and rust. */
function texIron(kit, S) {
  const nz = kit.noise(81);
  return kit.canvasTexture(S, S, (ctx, w, h) => {
    kit.paintPixels(ctx, w, h, (x, y, out) => {
      const u = x / w;
      const v = y / h;
      const bloom = smooth(0.55, 0.78, nz.fbm(u * 3 + 4, v * 3, 3, 3)) * 0.45;
      const k = 0.86 + (nz.fbm(u * 6, v * 6, 4, 6) - 0.5) * 0.34;
      out[0] = mix(76 * k, 146, bloom);
      out[1] = mix(116 * k, 176, bloom);
      out[2] = mix(103 * k, 160, bloom);
    });
    const r = kit.rng("chips");
    for (let i = 0; i < 110; i++) {
      const s = (0.8 + r() * 3.5) * (w / 256);
      ctx.fillStyle = r() < 0.3 ? "rgba(98,54,30,0.85)" : "rgba(30,33,31,0.9)";
      ctx.beginPath();
      ctx.ellipse(r() * w, r() * h, s, s * (0.35 + r() * 0.6), r() * 3, 0, 6.2832);
      ctx.fill();
    }
  });
}

/** Terracotta (v: foot 0, rim 0.87, soil above): salt bloom, moss, damp, streaks. */
function texClay(kit, S) {
  const nz = kit.noise(91);
  return kit.canvasTexture(S, S / 2, (ctx, w, h) =>
    kit.paintPixels(ctx, w, h, (x, y, out) => {
      const u = x / w;
      const v = 1 - y / h;
      if (v > 0.875) {
        const k = 0.55 + nz.fbm(u * 24, v * 16, 3, 24) * 0.6 + (hash2(x, y) - 0.5) * 0.25;
        out[0] = 50 * k;
        out[1] = 37 * k;
        out[2] = 27 * k;
        return;
      }
      const salt = smooth(0.5, 0.72, nz.fbm(u * 5 + 3, v * 3 + 1, 3, 5)) * (0.3 + 0.7 * smooth(0.6, 0.15, Math.abs(v - 0.42)));
      const moss = smooth(0.6, 0.86, v) * smooth(0.42, 0.68, nz.fbm(u * 10 + 7, v * 6, 3, 10));
      const damp = smooth(0.22, 0, v);
      const streak = smooth(0.58, 0.9, nz.noise(u * 40, v * 2, 40)) * smooth(0.87, 0.45, v) * 0.5;
      const k = (0.9 + (nz.fbm(u * 8, v * 4, 4, 8) - 0.5) * 0.3) * (1 - 0.35 * damp) * (1 - 0.3 * streak);
      const c0 = mix(mix(182 * k, 216, salt * 0.55), 82, moss * 0.85);
      const c1 = mix(mix(102 * k, 208, salt * 0.55), 104, moss * 0.85);
      const c2 = mix(mix(64 * k, 190, salt * 0.55), 50, moss * 0.85);
      out[0] = c0;
      out[1] = c1;
      out[2] = c2;
    }),
  );
}

/** Dark-stained beech, grain along u. */
function texWood(kit, S) {
  const nz = kit.noise(101);
  return kit.canvasTexture(S, S / 4, (ctx, w, h) =>
    kit.paintPixels(ctx, w, h, (x, y, out) => {
      const u = x / w;
      const v = y / h;
      const ring = 0.5 + 0.5 * Math.sin((v * 9 + nz.fbm(u * 2, v * 3, 3, 2) * 3) * 6.2832);
      const k = 0.78 + ring * 0.18 + (nz.noise(u * 4, v * 88, 4) - 0.5) * 0.2;
      out[0] = 86 * k;
      out[1] = 52 * k;
      out[2] = 31 * k;
    }),
  );
}

/** The open octagonal cane weave of the chair seats. */
function texCane(kit, S) {
  return kit.canvasTexture(S, S, (ctx, w, h) =>
    kit.paintPixels(ctx, w, h, (x, y, out) => {
      const u = (x / w) * 4;
      const v = (y / h) * 4;
      const line = (a, wd) => 1 - smooth(wd * 0.6, wd, Math.abs((((a % 1) + 1) % 1) - 0.5));
      const s = Math.max(line(u + 0.37, 0.07), line(u - 0.37, 0.07), line(v + 0.37, 0.07), line(v - 0.37, 0.07), line(u + v, 0.06), line(u - v, 0.06));
      out[0] = mix(34, 200, s);
      out[1] = mix(22, 164, s);
      out[2] = mix(13, 106, s);
    }), { anisotropy: 4 });
}

/** Glazed sage tiles on the counter front: 8 x 4 per 0.6 m. */
function texGlaze(kit, S) {
  return kit.canvasTexture(S, S, (ctx, w, h) => {
    const r = kit.rng("glaze");
    ctx.fillStyle = "#d4cebd";
    ctx.fillRect(0, 0, w, h);
    const tw = w / 8;
    const th = h / 4;
    const j = Math.max(1.5, w / 300);
    for (let a = 0; a < 4; a++)
      for (let b = 0; b < 8; b++) {
        const x = b * tw;
        const y = a * th;
        const l = 0.4 + r() * 0.1;
        const g = ctx.createLinearGradient(x, y, x + tw * 0.4, y + th);
        g.addColorStop(0, hsl(132 + r() * 14, 0.2 + r() * 0.08, l + 0.07));
        g.addColorStop(0.55, hsl(132 + r() * 8, 0.22, l));
        g.addColorStop(1, hsl(128, 0.26, l - 0.07));
        ctx.fillStyle = g;
        ctx.fillRect(x + j, y + j, tw - 2 * j, th - 2 * j);
        ctx.strokeStyle = "rgba(28,48,34,0.35)";
        ctx.lineWidth = j * 1.4;
        ctx.strokeRect(x + j * 1.7, y + j * 1.7, tw - 3.4 * j, th - 3.4 * j);
      }
  });
}

/** Leaf shapes: half width along v (stalk 0, tip 1) and an atlas cell, shared by geometry and veins. */
const LEAF = {
  fig: { cell: [0, 0], wmax: 0.3, veins: 9, hw: (v) => 0.3 * Math.pow(Math.sin(Math.PI * v), 0.6) * (0.62 + 0.38 * v), cols: ["#4f7d39", "#2f5524"], rib: "rgba(214,226,170,0.75)" },
  blade: { cell: [0.5, 0], wmax: 0.17, veins: 34, hw: (v) => 0.17 * Math.pow(Math.sin(Math.PI * v), 0.5), cols: ["#5f8a44", "#3d6a31"], rib: "rgba(210,224,166,0.7)" },
  heart: { cell: [0, 0.5], wmax: 0.42, veins: 6, hw: (v) => 0.42 * Math.pow(Math.sin(Math.PI * (0.16 + 0.84 * v)), 0.85) * (1.08 - 0.6 * v), cols: ["#6f9a3c", "#3f6f2c"], rib: "rgba(226,222,150,0.8)" },
  pinna: { cell: [0.5, 0.5], wmax: 0.13, veins: 0, hw: (v) => 0.13 * Math.pow(Math.sin(Math.PI * v), 0.7) * (1.1 - 0.3 * v), cols: ["#7aa14a", "#4f7d35"], rib: "rgba(206,228,160,0.55)" },
};

/** The leaf atlas: colour and veins per shape. */
function texLeaves(kit, S) {
  return kit.canvasTexture(S, S, (ctx) => {
    const r = kit.rng("leaves");
    for (const leaf of Object.values(LEAF)) {
      const [cx, cy] = leaf.cell;
      const P = (u, v) => [(cx + u * 0.5) * S, (1 - cy - v * 0.5) * S];
      const edge = (v, s) => 0.5 + (s * leaf.hw(v)) / (2 * leaf.wmax);
      const [x0, y0] = P(0, 0);
      const [x1, y1] = P(1, 1);
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, leaf.cols[0]);
      g.addColorStop(1, leaf.cols[1]);
      ctx.fillStyle = g;
      ctx.fillRect(x0, y1, x1 - x0, y0 - y1);
      // mottling
      for (let i = 0; i < 140; i++) {
        const [x, y] = P(r(), r());
        ctx.fillStyle = `rgba(${r() < 0.5 ? "20,40,10" : "190,210,120"},${(0.03 + r() * 0.05).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, (2 + r() * 8) * (S / 512), 0, 6.2832);
        ctx.fill();
      }
      ctx.lineCap = "round";
      if (leaf === LEAF.heart) {
        // pale variegation streaks along the veins
        for (let i = 0; i < 26; i++) {
          const s = r() < 0.5 ? -1 : 1;
          const v0 = 0.08 + r() * 0.75;
          ctx.strokeStyle = `rgba(232,226,150,${(0.25 + r() * 0.35).toFixed(3)})`;
          ctx.lineWidth = (1 + r() * 4) * (S / 512);
          ctx.beginPath();
          ctx.moveTo(...P(0.5, v0));
          ctx.quadraticCurveTo(...P(mix(0.5, edge(v0 + 0.1, s), 0.6), v0 + 0.05), ...P(edge(v0 + 0.16, s) * 0.95 + 0.025, v0 + 0.16));
          ctx.stroke();
        }
      }
      // lateral veins, curving towards the tip
      ctx.strokeStyle = leaf.rib.replace(/[\d.]+\)$/, "0.35)");
      ctx.lineWidth = (leaf === LEAF.blade ? 0.8 : 1.4) * (S / 512);
      for (let i = 1; i <= leaf.veins; i++) {
        const v0 = (i / (leaf.veins + 1)) * 0.92;
        const dv = leaf === LEAF.blade ? 0.035 : 0.13;
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(...P(0.5, v0));
          ctx.quadraticCurveTo(...P(mix(0.5, edge(v0 + dv, s), 0.55), v0 + dv * 0.3), ...P(mix(0.5, edge(v0 + dv, s), 0.94), v0 + dv));
          ctx.stroke();
        }
      }
      // the midrib, and a darker rim along the edge
      ctx.strokeStyle = leaf.rib;
      ctx.lineWidth = (leaf === LEAF.pinna ? 2 : 3.2) * (S / 512);
      ctx.beginPath();
      ctx.moveTo(...P(0.5, 0));
      ctx.lineTo(...P(0.5, 0.96));
      ctx.stroke();
      ctx.strokeStyle = "rgba(14,34,10,0.4)";
      ctx.lineWidth = 6 * (S / 512);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        for (let k = 0; k <= 30; k++) ctx.lineTo(...P(edge(k / 30, s), k / 30));
        ctx.stroke();
      }
    }
  });
}

// ---- shaders

const HASH = /* glsl */ `
  float hash12(vec2 p) {
    p = fract(p * vec2(5.3983, 5.4427));
    p += dot(p.yx, p.xy + vec2(21.5351, 14.3137));
    return fract(p.x * p.y * 95.4337);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + 1.0), f.x), f.y);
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

const f1 = (x) => x.toFixed(4);

/**
 * The glass: every pane looks into the garden capture, box-projected so the
 * view shifts as the camera moves. On the roof, rivulets that speed up as the
 * arc steepens; on the upright panes, beads and runners. Every drop is a lens.
 */
function glassMaterial(out, box, fog, nLamps, hq) {
  const h = out.image.height;
  const maxMip = Math.log2(h) - 2;
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    defines: {
      HQ: hq ? 1 : 0,
      LAMPS: nLamps,
      ENVMAP_TYPE_CUBE_UV: "",
      CUBEUV_TEXEL_WIDTH: 1 / (3 * Math.max(2 ** maxMip, 112)),
      CUBEUV_TEXEL_HEIGHT: 1 / h,
      CUBEUV_MAX_MIP: maxMip.toFixed(1),
    },
    uniforms: {
      uOut: { value: out },
      uBoxMin: { value: box.min },
      uBoxMax: { value: box.max },
      uProbe: { value: box.probe },
      uTime: { value: 0 },
      uRain: { value: 1 },
      uDetail: { value: 1 },
      uBreak: { value: 0 },
      uSunDir: { value: SUN_DIR.clone().negate() },
      uLamp: { value: Array.from({ length: nLamps }, () => new THREE.Vector4()) },
      uLampColor: { value: new THREE.Color(PAL.lamp).multiplyScalar(2.4) },
      uIron: { value: new THREE.Color(PAL.iron).multiplyScalar(0.22) },
      uFogColor: { value: fog.color },
      uFogDensity: { value: fog.density },
    },
    vertexShader: /* glsl */ `
  attribute vec4 aGlass; // u, v (m), kind (0 roof, 1 upright), slope of the roof (sine) or 1 on the long sides
  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying vec4 vGlass;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vGlass = aGlass;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
    `,
    fragmentShader: /* glsl */ `
  #include <cube_uv_reflection_fragment>
  uniform sampler2D uOut;
  uniform vec3 uBoxMin, uBoxMax, uProbe, uLampColor, uIron, uSunDir;
  uniform float uTime, uRain, uDetail, uBreak;
  uniform vec4 uLamp[LAMPS];
  varying vec3 vWorld;
  varying vec3 vNormalW;
  varying vec4 vGlass;
  ${HASH}
  ${FOG}

  // the garden, looked up where this ray meets the garden's walls
  vec3 garden(vec3 p, vec3 d, float rough) {
    vec3 s = vec3(d.x >= 0.0 ? max(d.x, 1e-4) : min(d.x, -1e-4), d.y >= 0.0 ? max(d.y, 1e-4) : min(d.y, -1e-4), d.z >= 0.0 ? max(d.z, 1e-4) : min(d.z, -1e-4));
    vec3 tf = max((uBoxMax - p) / s, (uBoxMin - p) / s);
    float t = min(min(tf.x, tf.y), tf.z);
    return textureCubeUV(uOut, normalize(p + d * t - uProbe), rough).rgb;
  }

  // beads: one per cell at most, swelling and drying on its own cycle
  vec3 beads(vec2 p, float t) {
    vec2 id = floor(p);
    vec2 f = fract(p) - 0.5;
    float n1 = hash12(id);
    float n2 = hash12(id + 7.31);
    float n3 = hash12(id + 3.17);
    float life = fract(t * (0.015 + 0.04 * n3) + n1);
    float size = (0.1 + 0.2 * n2) * smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.7, 1.0, life)) * step(0.3, n3);
    vec2 d = f - (vec2(n1, n2) - 0.5) * 0.5;
    d.y *= d.y > 0.0 ? 1.3 : 0.9;
    float m = size > 0.01 ? 1.0 - smoothstep(size * 0.65, size, length(d)) : 0.0;
    return vec3(d / max(size, 0.01), m);
  }

  // runners on the upright panes: (lens offset, drop, cleared trail)
  vec4 runners(vec2 p, float t) {
    float lane = floor(p.x);
    float n1 = hash12(vec2(lane, 1.7));
    float n2 = hash12(vec2(lane, 5.3));
    float n3 = hash12(vec2(lane, 8.9));
    float period = 8.0 + 9.0 * n2;
    float v = 0.7 + 1.5 * n1;
    float w = 2.5 + 2.5 * n2;
    float fall = v * (t + 0.85 / w * sin(w * t + n1 * 6.2832));
    float head = period - mod(fall + n3 * period, period);
    float rel = mod(p.y, period) - head;
    rel -= period * floor(rel / period + 0.5);
    float x = fract(p.x) - 0.5 + 0.14 * sin(p.y * 0.8 + n1 * 20.0) + 0.05 * sin(p.y * 2.7 + n2 * 9.0);
    float r = 0.22 + 0.1 * n2;
    vec2 d = vec2(x, rel * (rel < 0.0 ? 0.75 : 0.5));
    float on = step(0.25, n3);
    float drop = on * (1.0 - smoothstep(r * 0.6, r, length(d)));
    float above = clamp(rel / (2.0 + 4.0 * n1), 0.0, 1.0);
    float inTrail = on * step(0.2, rel) * (1.0 - above);
    float trail = inTrail * (1.0 - smoothstep(0.05, 0.12 * (1.0 - 0.6 * above), abs(x)));
    return vec4(d / r * drop, drop, trail);
  }

  // rivulets down the roof. A drop's speed grows with the slope,
  // dv/dt = k sin(v / R), so w = R ln(tan(v / 2R)) grows evenly in time:
  // drops are spaced evenly in w, and a pixel's phase is (w - k t).
  vec4 rivulets(vec2 p, float t, float slope) {
    float lane = floor(p.x * 10.0);
    float n1 = hash12(vec2(lane, 3.1));
    float n2 = hash12(vec2(lane, 7.7));
    float n3 = hash12(vec2(lane, 1.3));
    float on = step(0.3, n3) * smoothstep(0.1, 0.32, slope);
    float w = ${f1(R)} * log(tan(max(p.y, 0.05) / ${f1(2 * R)}));
    float P = 1.6 + 2.4 * n2;
    float ph = (w - (0.6 + 0.9 * n1) * t) / P + n3 * 13.0;
    float rel = (fract(ph + 0.5) - 0.5) * P * max(slope, 0.05); // metres, + downhill
    float x = (fract(p.x * 10.0) - 0.5) * 0.1 + 0.012 * sin(p.y * 9.0 + n1 * 30.0) + 0.006 * sin(p.y * 23.0 + n2 * 11.0);
    float r = 0.007 + 0.006 * n2;
    vec2 d = vec2(x, rel * (rel > 0.0 ? 0.7 : 0.4));
    float drop = on * (1.0 - smoothstep(r * 0.55, r, length(d)));
    float up = clamp(-rel / (0.3 + 0.7 * n1), 0.0, 1.0);
    float line = 1.0 - smoothstep(0.0012, 0.0035, abs(x));
    float trail = on * (step(0.003, -rel) * (1.0 - up) + 0.3) * line;
    return vec4(vec2(d.x, -d.y) / r * drop, drop, trail);
  }

  void main() {
    vec3 V = normalize(vWorld - cameraPosition);
    vec3 N = normalize(vNormalW);
    if (dot(N, V) > 0.0) N = -N;
    vec3 Tu = abs(N.x) > 0.7 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    vec3 Tv = normalize(cross(N, Tu));
    if (Tv.y > 0.0) Tv = -Tv; // down the glass
    float t = uTime;
    vec2 p = vGlass.xy;
    bool roof = vGlass.z < 0.5;
    float pxc = length(fwidth(p)); // metres per pixel
    float lens = 1.0 - smoothstep(0.003, 0.01, pxc);
    vec2 off;
    float drop;
    float trail;
    float film;
    float cond = 0.0; // condensation, thick at the sill
    float wet = 1.0;
    if (roof) {
      float slope = vGlass.w;
      vec4 rv = rivulets(p, t, slope);
      vec3 b = beads(vec2(p.x, -p.y) * 26.0 + 3.1, t);
      float sit = 1.0 - 0.6 * slope;
      off = b.xy * b.z * sit + rv.xy;
      drop = max(b.z * sit, rv.z);
      trail = rv.w;
      // broad sheets of water sliding down the arc: they wobble the sky
      vec2 sq = vec2(p.x * 5.0, p.y * 0.9 - t * (0.25 + 0.9 * slope));
      float sh = vnoise(sq);
      off += vec2(vnoise(sq + vec2(0.15, 0.0)) - sh, vnoise(sq + vec2(0.0, 0.15)) - sh) * 1.6;
      film = (0.045 + 0.035 * slope) * (0.55 + 0.9 * sh);
      // the water gathers towards the gutter and runs off in a rippling sheet
      float gut = smoothstep(5.3, 6.7, p.y);
      float gs = vnoise(vec2(p.x * 9.0, p.y * 1.6 - t * 1.3));
      off.x += (gs - 0.5) * 0.9 * gut;
      film += 0.07 * gut * gs;
      wet = (0.92 + 0.16 * sh) * (1.0 - 0.12 * gut * gs);
    } else {
      vec2 g = p * 16.0;
      vec3 b = beads(g, t);
      vec4 r1 = runners(g * 0.5, t);
      off = b.xy * b.z + r1.xy;
      drop = max(b.z, r1.z);
      trail = r1.w;
      film = mix(0.11, 0.035, smoothstep(0.8, 1.9, p.y)) * (0.7 + 0.6 * vnoise(p * vec2(3.0, 0.6)));
      // the room's warm air fogs the cold glass: a ragged band above the
      // sill and in the corners of each pane, with channels where drips ran
      float bar = abs(fract(p.x / 0.75 + 0.5) - 0.5) * 0.75;
      cond = 1.0 - smoothstep(0.66, 0.95 + 0.45 * vnoise(vec2(p.x * 0.9, 3.7)), p.y);
      cond += 0.4 * vGlass.w * (1.0 - smoothstep(0.0, 0.16, bar)) * (1.0 - smoothstep(1.0, 2.5, p.y));
      cond *= 0.72 + 0.28 * vnoise(p * vec2(2.1, 5.0));
      cond *= 1.0 - 0.75 * lens * smoothstep(0.76, 0.9, vnoise(vec2(p.x * 55.0, p.y * 1.2 + 9.0)));
      cond = clamp(cond, 0.0, 1.0);
      wet = 1.0 - 0.75 * cond; // a drop on fogged glass is a soft clear spot, not a dark bead
      cond *= (1.0 - 0.75 * r1.w * uRain) * (1.0 - 0.5 * drop * uRain);
    }
  #if HQ
    float small = 1.0 - smoothstep(0.0015, 0.004, pxc);
    if (uDetail > 0.5 && small > 0.0) {
      vec3 b2 = beads(p * (roof ? 61.0 : 34.0) + 17.3, t * 1.2);
      off += b2.xy * b2.z * 0.7 * small;
      drop = max(drop, b2.z * 0.8 * small);
    }
  #endif
    float near = uRain * (1.0 - smoothstep(0.008, 0.025, pxc));
    drop *= near;
    trail *= near;
    off *= near * mix(0.3, 1.0, lens);
    float rough = clamp(max(film * mix(0.6, 1.0, uRain) * (1.0 - 0.7 * trail) - drop * 0.03, cond * 0.3), 0.012, 0.3);
    // through the glass: every drop bends the view
    vec3 bend = Tu * off.x - Tv * off.y;
    vec3 dir = normalize(V - bend * 0.32);
    vec3 c = garden(vWorld, dir, rough) * (roof ? wet : 1.0);
    // the weather moves: cloud drifting over, mist along the garden wall,
    // and now and then the sun finding a thin place in the cloud
    float upk = smoothstep(0.06, 0.45, dir.y);
    if (upk > 0.0) {
      vec2 cq = dir.xz / max(dir.y, 0.2) * 1.4 + t * vec2(0.021, 0.013);
      float cl = vnoise(cq) * 0.65 + vnoise(cq * 2.7 + 4.1) * 0.35;
      float sa = max(dot(dir, uSunDir), 0.0);
      sa *= sa;
      c = c * (1.0 + upk * (cl - 0.5) * 0.36) + vec3(1.0, 0.93, 0.8) * (uBreak * upk * (0.03 + 0.36 * sa * sa) * (0.6 + 0.8 * cl));
    }
    if (!roof) {
      float mist = (1.0 - smoothstep(0.02, 0.3, abs(dir.y - 0.04))) * vnoise(vec2(dir.x * 3.0 + dir.z * 2.0 + t * 0.03, dir.y * 7.0 - t * 0.011));
      c = mix(c, vec3(0.55, 0.61, 0.6), 0.24 * mist);
      c = mix(c, vec3(0.47, 0.52, 0.51) + 0.3 * c, cond * 0.66);
    }
    c *= 1.0 - 0.45 * lens * smoothstep(0.55, 1.0, length(off)) * drop * (roof ? 1.0 : wet); // the dark rim of each drop
    if (roof) c *= 1.0 - 0.22 * trail * lens;
    // the room and the lamps reflected, more at grazing angles
    vec3 Nd = normalize(N + bend * 0.7);
    float fres = 0.04 + 0.96 * pow(max(1.0 - abs(dot(V, Nd)), 0.0), 5.0);
    vec3 Rf = reflect(V, Nd);
    vec3 room = mix(vec3(0.045, 0.05, 0.04), vec3(0.2, 0.21, 0.2), smoothstep(-0.3, 0.7, Rf.y));
    float glint = 0.0;
    for (int i = 0; i < LAMPS; i++) {
      vec4 L = uLamp[i];
      if (L.w < 0.01) continue;
      vec3 toL = L.xyz - vWorld;
      float dist = length(toL);
      float a = 1.0 - dot(Rf, toL / dist);
      float s2 = 0.006 / (dist * dist);
      glint += L.w * ((1.0 - smoothstep(s2 * 0.4, s2, a)) + 0.05 * exp(-a / (s2 * 30.0)));
    }
    c = mix(c, room, fres * 0.8) + uLampColor * glint * (fres * 0.9 + 0.15 * drop);
    if (roof) {
      // glazing bars every 0.5 m, laps every 0.6 m with a line of grime
      vec2 fw = fwidth(p) + 1e-5;
      float bu = abs(fract(p.x / 0.5 + 0.5) - 0.5) * 0.5;
      float bar = 1.0 - smoothstep(0.012, 0.012 + fw.x * 1.5, bu);
      float dl = abs(fract(p.y / 0.6 + 0.5) - 0.5) * 0.6;
      float lap = 1.0 - smoothstep(0.003, 0.003 + fw.y * 1.5, dl);
      float grime = (0.12 * exp(-bu * 40.0) + 0.1 * exp(-dl * 50.0) + 0.1 * smoothstep(3.0, 6.0, p.y)) * (0.6 + 0.8 * vnoise(p * 3.0));
      c = mix(c, vec3(0.13, 0.15, 0.1) * dot(c, vec3(0.3)), clamp(grime + lap * 0.45, 0.0, 1.0));
      c = mix(c, uIron, bar);
    }
    c = mix(c, uFogColor, fogAmount(vWorld));
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }
    `,
  });
}

/** Opal globes and flames; each vertex names its lamp (aLamp). */
function globeMaterial(fog, n) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color().setRGB(2.1, 1.35, 0.7) },
      uOff: { value: new THREE.Color().setRGB(0.3, 0.29, 0.26) },
      uLevel: { value: new Array(n).fill(0) },
      uFogColor: { value: fog.color },
      uFogDensity: { value: fog.density },
    },
    vertexShader: /* glsl */ `
  attribute float aLamp;
  attribute float aHot;
  uniform float uLevel[${n}];
  varying float vK;
  varying float vHot;
  varying vec3 vN;
  varying vec3 vWorld;
  void main() {
    vK = uLevel[int(aLamp + 0.5)];
    vHot = aHot;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
    `,
    fragmentShader: /* glsl */ `
  uniform vec3 uColor, uOff;
  varying float vK;
  varying float vHot;
  varying vec3 vN;
  varying vec3 vWorld;
  ${FOG}
  void main() {
    float f = abs(dot(normalize(vN), normalize(cameraPosition - vWorld)));
    vec3 lit = uColor * vHot * (0.5 + 0.5 * f * f);
    vec3 c = mix(uOff * (0.6 + 0.4 * f), lit, vK);
    gl_FragColor = vec4(mix(c, uFogColor, fogAmount(vWorld)), 1.0);
    #include <colorspace_fragment>
  }
    `,
  });
}

/** Draught sway from the stage time, and light through the leaves. aWind: phase, sway, flutter (m). */
function patchPlant(mat, uTime, trans) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aWind;\nuniform float uTime;").replace(
      "#include <project_vertex>",
      `vec4 mvPosition = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      float ph = aWind.x;
      mvPosition.xyz += vec3(sin(uTime * 0.83 + ph) + 0.4 * sin(uTime * 1.97 + ph * 1.3), 0.25 * sin(uTime * 1.31 + ph * 0.7), cos(uTime * 0.71 + ph * 1.1) + 0.4 * sin(uTime * 2.3 + ph)) * aWind.y;
      mvPosition.y += aWind.z * position.z * sin(uTime * 4.1 + ph * 2.9 + mvPosition.x * 3.0);
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`,
    );
    if (trans)
      s.fragmentShader = s.fragmentShader.replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        {
          vec3 Ld = directionalLights[0].direction;
          float back = max(0.0, -dot(normal, Ld));
          float glow = pow(max(0.0, -dot(normalize(vViewPosition), Ld)), 3.0);
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.15, 1.2, 0.55) * directionalLights[0].color * (back * 0.3 + glow * 0.5);
        }
        #endif`,
      );
  };
}

/**
 * Wear by the counter, wet by the doors, the border band, a tone per tile,
 * and the sheen of sealed tiles: the bright roof with its ribs and purlins,
 * the side glass and the lit globes mirrored in the floor, traced against
 * the house's own shape so they sit right from every seat.
 */
function patchFloor(mat, lampU) {
  const n = lampU.value.length;
  mat.onBeforeCompile = (s) => {
    s.uniforms.uFLamp = lampU;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vFloor;\nvarying vec3 vFloorW;").replace("#include <uv_vertex>", "#include <uv_vertex>\nvFloor = position.xz;\nvFloorW = (modelMatrix * vec4(position, 1.0)).xyz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vFloor;\nvarying vec3 vFloorW;\nuniform vec4 uFLamp[${n}];\nfloat fWear;\nfloat fWet;\nfloat fTone;\n${HASH}`)
      .replace(
        "#include <opaque_fragment>",
        `{
          vec3 Vw = vFloorW - cameraPosition;
          Vw /= max(length(Vw), 1e-3);
          float cv = clamp(-Vw.y, 0.0, 1.0);
          float fk = 1.0 - cv;
          float fr = 0.06 + 0.94 * fk * fk * fk * fk;
          vec3 Rr = normalize(vec3(Vw.x, cv + 0.03, Vw.z));
          // where the mirrored ray meets the roof's arc (a cylinder along x)
          vec2 o = vec2(${f1(-YC)}, vFloorW.z);
          float qa = max(dot(Rr.yz, Rr.yz), 1e-4);
          float qb = dot(o, Rr.yz);
          float tr = (-qb + sqrt(max(qb * qb - qa * (dot(o, o) - ${f1(R * R)}), 0.0))) / qa;
          vec3 hit = vFloorW + Rr * tr;
          vec3 refl;
          if (hit.y < ${f1(EAVE)}) {
            // below the eave it meets the upright glass and the plinth instead
            float sz = Rr.z >= 0.0 ? 1.0 : -1.0;
            hit = vFloorW + Rr * ((sz * ${f1(HZ)} - vFloorW.z) / (sz * max(abs(Rr.z), 1e-3)));
            refl = mix(vec3(0.15, 0.19, 0.16), vec3(0.4, 0.45, 0.44), smoothstep(0.8, 3.0, hit.y));
            refl *= 1.0 - 0.7 * (1.0 - smoothstep(0.02, 0.09, abs(fract(hit.x / 0.75 + 0.5) - 0.5) * 0.75));
            refl = mix(refl, vec3(0.09, 0.06, 0.05), smoothstep(${f1(PLINTH + 0.12)}, ${f1(PLINTH - 0.04)}, hit.y));
          } else {
            float rib = 1.0 - smoothstep(0.03, 0.14, abs(fract(hit.x / 1.5 + 0.5) - 0.5) * 1.5);
            float az = abs(hit.z);
            float pur = 1.0 - smoothstep(0.03, 0.13, min(az, min(abs(az - 2.47), abs(az - 4.44))));
            refl = vec3(0.64, 0.69, 0.72) * (1.0 - 0.75 * max(rib, 0.8 * pur)) * mix(0.7, 1.0, smoothstep(${f1(EAVE)}, 5.6, hit.y));
          }
          refl = mix(refl, vec3(0.1, 0.065, 0.05), smoothstep(${f1(-HX + 0.2)}, ${f1(-HX - 0.7)}, hit.x));
          for (int k = 0; k < 8; k++) {
            vec4 L = uFLamp[k < 4 ? k : k + 6]; // not the table lamps: they sit over marble
            if (L.w < 0.01) continue;
            vec3 toL = L.xyz - vFloorW;
            float d2 = max(dot(toL, toL), 1.0);
            float s2 = 0.008 + 0.01 / d2;
            refl += vec3(2.1, 1.35, 0.7) * (L.w * min(0.05 / (d2 * s2), 1.5) * exp(-(1.0 - dot(Rr, toL * inversesqrt(d2))) / s2));
          }
          outgoingLight += refl * (fr * (0.5 + 0.4 * fTone) * (1.0 - 0.75 * fWear) * mix(1.0, 1.8, fWet) * vColor.r);
        }
        #include <opaque_fragment>`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        vec2 tile = floor(vFloor / 0.2);
        float th = hash12(tile);
        fTone = th;
        diffuseColor.rgb *= (0.9 + 0.14 * th) * (0.82 + 0.3 * vnoise(vFloor * 0.45));
        float dw = min(${f1(HX)} - abs(vFloor.x) - (vFloor.x > 0.0 ? ${f1(WALL)} : 0.0), ${f1(HZ - WALL)} - abs(vFloor.y));
        if (dw < 0.4) diffuseColor.rgb = vec3(0.42, 0.2, 0.13) * (0.85 + 0.25 * th);
        float fil = 1.0 - smoothstep(0.008, 0.016, abs(dw - 0.43));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.57, 0.47), fil);
        float n = vnoise(vFloor * 2.3) * 0.65 + vnoise(vFloor * 9.0) * 0.35;
        fWear = smoothstep(2.8, 0.2, vFloor.x - ${f1(COUNTER.x)}) * smoothstep(4.2, 2.6, abs(vFloor.y + 0.3)) * smoothstep(0.28, 0.62, n);
        fWear += 0.35 * smoothstep(0.62, 0.8, n) * smoothstep(1.4, 0.5, abs(abs(vFloor.y) - 2.4));
        fWear = clamp(fWear, 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.47, 0.42) * (0.85 + 0.3 * n), fWear * 0.62);
        fWet = smoothstep(1.9, 0.5, ${f1(HX)} - vFloor.x) * smoothstep(1.6, 0.7, abs(vFloor.y)) * smoothstep(0.3, 0.55, n);
        diffuseColor.rgb *= 1.0 - 0.28 * fWet;`,
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.82, fWear), 0.08, fWet);");
  };
}

/** Lamp pools on the marble as diffuse light. vec4: centre x, z, radius, level. */
function patchPools(mat, n, gain) {
  const pools = Array.from({ length: n }, () => new THREE.Vector4());
  mat.onBeforeCompile = (s) => {
    s.uniforms.uPools = { value: pools };
    s.uniforms.uPoolColor = { value: new THREE.Color(PAL.lamp).multiplyScalar(gain) };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vPoolXZ;").replace("#include <fog_vertex>", "#include <fog_vertex>\nvPoolXZ = (modelMatrix * vec4(transformed, 1.0)).xz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vPoolXZ;\nuniform vec4 uPools[${n}];\nuniform vec3 uPoolColor;`)
      .replace(
        "#include <lights_fragment_maps>",
        `#include <lights_fragment_maps>
        for (int i = 0; i < ${n}; i++) {
          vec4 q = uPools[i];
          if (q.w < 0.004) continue;
          float r = length(vPoolXZ - q.xy) / q.z;
          irradiance += uPoolColor * q.w * (1.0 - smoothstep(0.35, 1.0, r)) * (0.45 + 0.55 * exp(-r * r * 5.0));
        }`,
      );
  };
  return pools;
}

/** Clear glass things (dome, chimneys, jars): a fresnel sheen of the roof. */
function smallGlassMaterial(sun) {
  return new THREE.ShaderMaterial({
    uniforms: { uSun: { value: sun } },
    vertexShader: /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vN;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
    `,
    fragmentShader: /* glsl */ `
  uniform vec3 uSun;
  varying vec3 vWorld;
  varying vec3 vN;
  void main() {
    vec3 V = normalize(vWorld - cameraPosition);
    vec3 N = normalize(vN);
    if (dot(N, V) > 0.0) N = -N;
    float c = min(abs(dot(V, N)), 1.0); // rounding can pass 1, and pow() of a negative is NaN
    float fres = 0.04 + 0.96 * pow(1.0 - c, 5.0);
    vec3 R = reflect(V, N);
    vec3 env = mix(vec3(0.1, 0.1, 0.09), vec3(1.3, 1.4, 1.45), smoothstep(-0.1, 0.7, R.y));
    env += vec3(3.0) * pow(max(0.0, dot(R, -uSun)), 300.0);
    float edge = pow(1.0 - c, 2.5);
    float a = clamp(fres + 0.18 * edge, 0.0, 0.85);
    vec3 col = mix(env, vec3(0.16, 0.2, 0.17), 0.3 * edge);
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Soft shafts for the minutes when the sun finds a thin place in the cloud:
 * a few sheets lying along the light, fixed in the room, fading where they
 * turn edge-on or come close to the eye. High quality only.
 */
function shaftMaterial(fog) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBreak: { value: 0 },
      uAcross: { value: V3(0, 0, 1).cross(SUN_DIR).normalize() },
      uFogColor: { value: fog.color },
      uFogDensity: { value: fog.density },
    },
    vertexShader: /* glsl */ `
  attribute vec2 aShaft; // width (m), seed
  varying vec2 vUv;
  varying vec2 vShaft;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vShaft = aShaft;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
    `,
    fragmentShader: /* glsl */ `
  uniform float uBreak;
  uniform vec3 uAcross;
  varying vec2 vUv;
  varying vec2 vShaft;
  varying vec3 vWorld;
  ${HASH}
  ${FOG}
  void main() {
    vec2 q = clamp(vUv, 0.0, 1.0);
    vec3 d = vWorld - cameraPosition;
    float dist = max(length(d), 1e-3);
    float a = smoothstep(0.0, 0.3, q.x) * (1.0 - smoothstep(0.7, 1.0, q.x)); // soft sides
    float bx = q.x * vShaft.x * 2.0 + vShaft.y; // a beam per pane, a gap per glazing bar, each its own strength
    a *= (1.0 - smoothstep(0.2, 0.47, abs(fract(bx) - 0.5))) * (0.25 + 0.75 * hash12(vec2(floor(bx), 3.0)));
    a *= smoothstep(0.0, 0.3, q.y) * (0.25 + 0.75 * q.y); // thinning towards the floor
    a *= smoothstep(0.08, 0.5, abs(dot(d / dist, uAcross))) * smoothstep(0.8, 3.0, dist) * (1.0 - fogAmount(vWorld));
    gl_FragColor = vec4(vec3(1.0, 0.92, 0.78) * (a * uBreak * 0.2), 1.0);
    #include <colorspace_fragment>
  }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function buildShafts(kit) {
  const r = kit.rng("shafts");
  const pos = [];
  const uv = [];
  const sh = [];
  const up = SUN_DIR.clone().multiplyScalar(-7.4);
  for (const x0 of [-5.6, -3.2, -0.9, 1.6]) {
    const zc = (r() - 0.5) * 5 - 1.2;
    const w = 1.6 + r() * 2.2;
    const seed = r() * 40;
    const a = V3(x0, 0.02, zc - w / 2);
    const b = V3(x0, 0.02, zc + w / 2);
    const c = b.clone().add(up);
    const d = a.clone().add(up);
    for (const [v, s, t] of [[a, 0, 0], [b, 1, 0], [c, 1, 1], [a, 0, 0], [c, 1, 1], [d, 0, 1]]) {
      pos.push(v.x, v.y, v.z);
      uv.push(s, t);
      sh.push(w, seed);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("aShaft", new THREE.Float32BufferAttribute(sh, 2));
  return g;
}

// ---- garden

// The walled garden the glass looks out on. The glass shader projects its
// rays onto this box (the garden walls, the ground and a high sky lid).
const GARDEN = { min: [-26, -0.03, -10.5], max: [18, 40, 10.5] };
const PROBE = [0, 1.5, 0];

/** The garden's ground: wet lawn, gravel paths with puddles, beds. */
function texGround(kit, S) {
  const nz = kit.noise(111);
  const W = S;
  const H = S / 2;
  // 64 m x 32 m: x from -32, z from -16
  const X = (x) => ((x + 32) / 64) * W;
  const Z = (z) => ((z + 16) / 32) * H;
  return kit.canvasTexture(W, H, (ctx) => {
    kit.paintPixels(ctx, W, H, (x, y, out) => {
      const f = nz.fbm((x / W) * 40, (y / H) * 20, 4, 40);
      const k = 0.7 + f * 0.55;
      out[0] = 52 * k;
      out[1] = 74 * k;
      out[2] = 40 * k;
    });
    const r = kit.rng("garden");
    const gravel = (x0, z0, x1, z1) => {
      ctx.fillStyle = "#8c867a";
      ctx.fillRect(X(x0), Z(z0), X(x1) - X(x0), Z(z1) - Z(z0));
      ctx.fillStyle = "rgba(196,206,210,0.85)"; // puddles: the sky lying on the path
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.ellipse(X(mix(x0, x1, r())), Z(mix(z0, z1, r())), (0.3 + r() * 0.9) * (W / 64), (0.2 + r() * 0.5) * (H / 32), r() * 3, 0, 6.2832);
        ctx.fill();
      }
    };
    gravel(-24, -7.6, 20, -6.1);
    gravel(-24, 6.1, 20, 7.6);
    gravel(9, -1.0, 22, 1.0);
    gravel(15.6, -7.6, 17, 7.6);
    // beds of dark soil along the walls
    ctx.fillStyle = "#3a2c20";
    ctx.fillRect(X(-26), Z(-10.5), X(18) - X(-26), Z(-9.2) - Z(-10.5));
    ctx.fillRect(X(-26), Z(9.2), X(18) - X(-26), Z(10.5) - Z(9.2));
  });
}

/** Garden-wall brick under ivy, 6 m per repeat. */
function texIvyWall(kit, S) {
  return kit.canvasTexture(S, S / 2, (ctx, w, h) => {
    const r = kit.rng("ivy");
    ctx.fillStyle = "#775444";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(176,166,146,0.55)";
    for (let y = 0; y < h; y += h / 36) ctx.fillRect(0, y, w, 1);
    // ivy in drifts that leave the brick bare in places, then a climbing rose
    for (let i = 0; i < 3200; i++) {
      const x = r() * w;
      const reach = 0.42 + 0.3 * Math.sin(x * 0.012 + 1) + 0.24 * Math.sin(x * 0.045);
      const y = h * (1 - Math.pow(r(), 0.7) * clamp01(reach + 0.2));
      ctx.fillStyle = hsl(92 + r() * 34, 0.3 + r() * 0.22, 0.1 + r() * 0.2);
      ctx.beginPath();
      ctx.ellipse(x, y, 3 + r() * 5, 2 + r() * 4, r() * 3, 0, 6.2832);
      ctx.fill();
    }
    for (let i = 0; i < 150; i++) {
      const cx = (((i % 3) + 0.5) / 3) * w + (r() - 0.5) * w * 0.14;
      ctx.fillStyle = hsl(346 + r() * 22, 0.3, 0.66 + r() * 0.16, 0.8);
      ctx.beginPath();
      ctx.arc(cx, h * (0.3 + r() * 0.42), 1 + r() * 1.5, 0, 6.2832);
      ctx.fill();
    }
  });
}

/**
 * The garden: lawn and paths, ivy on the walls, clipped box, shrubs and
 * old trees in the mist, under an overcast sky.
 * Lit and fogged in its own scene, then captured once into a PMREM.
 */
function buildGarden(kit, high) {
  const s = new THREE.Scene();
  const r = kit.rng("garden-layout");
  const horizon = new THREE.Color().setRGB(0.5, 0.56, 0.57);
  s.background = horizon;
  s.fog = new THREE.FogExp2(horizon, 0.026);
  s.add(new THREE.HemisphereLight(0xdde6ea, 0x4c5a3e, 1.7));
  const sun = new THREE.DirectionalLight(0xeef2f4, 1.3);
  sun.position.set(-4, 20, 6);
  s.add(sun);
  const lam = (opts) => new THREE.MeshLambertMaterial(opts);
  const put = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    s.add(m);
    return m;
  };
  // the sky: brighter at the zenith, soft rolls of cloud
  const nz = kit.noise(121);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uCloud: { value: kit.canvasTexture(256, 128, (ctx, w, h) => kit.paintPixels(ctx, w, h, (x, y, o) => (o[0] = o[1] = o[2] = 255 * nz.fbm((x / w) * 8, (y / h) * 4, 5, 8))), { srgb: false }) },
    },
    vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
  uniform sampler2D uCloud;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float up = clamp(d.y, -1.0, 1.0);
    vec3 c = mix(vec3(0.5, 0.56, 0.57), vec3(1.1, 1.17, 1.21), smoothstep(-0.02, 0.85, up));
    float cl = texture2D(uCloud, vec2(atan(d.x, d.z) / 6.2832 + 0.5, up * 0.5 + 0.5)).r;
    c *= mix(1.0, 0.62 + 0.6 * cl, smoothstep(0.02, 0.3, up));
    c = mix(c, vec3(0.36, 0.4, 0.37), smoothstep(0.0, -0.08, up));
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }
    `,
  });
  put(new THREE.SphereGeometry(90, 32, 16), skyMat, 0, 0, 0);
  // ground
  const ground = put(new THREE.PlaneGeometry(64, 32), lam({ map: texGround(kit, high ? 1024 : 512) }), 0, -0.02, 0);
  ground.rotation.x = -Math.PI / 2;
  // walls with ivy and a stone coping
  const ivy = texIvyWall(kit, 512);
  const [x0, , z0] = GARDEN.min;
  const [x1, , z1] = GARDEN.max;
  const wall = (len, x, z, ry) => {
    const t = ivy.clone();
    t.repeat.set(len / 6, 1);
    t.needsUpdate = true;
    const m = put(new THREE.BoxGeometry(len, 3.4, 0.4), lam({ map: t }), x, 1.7, z);
    m.rotation.y = ry;
    put(new THREE.BoxGeometry(len, 0.08, 0.5), lam({ color: 0x8f8b80 }), x, 3.44, z).rotation.y = ry;
  };
  wall(x1 - x0, (x0 + x1) / 2, z0 - 0.2, 0);
  wall(x1 - x0, (x0 + x1) / 2, z1 + 0.2, 0);
  wall(z1 - z0, x1 + 0.2, 0, Math.PI / 2);
  const leafy = [0x2f4a2c, 0x3d5a34, 0x2a4230, 0x4d6a3c, 0x5d7a40, 0x58392c].map((c) => lam({ color: c, flatShading: true }));
  // foliage is one lumpy mass, turned and stretched: no two the same outline
  const lumpGeo = new THREE.IcosahedronGeometry(1, 2);
  const lp = lumpGeo.attributes.position;
  for (let i = 0; i < lp.count; i++) {
    const k = 1 + 0.2 * Math.sin(lp.getX(i) * 5.1 + lp.getY(i) * 3.3) + 0.14 * Math.sin(lp.getZ(i) * 7.7 + lp.getY(i) * 4.1 + 1);
    lp.setXYZ(i, lp.getX(i) * k, lp.getY(i) * k, lp.getZ(i) * k);
  }
  const lump = (x, y, z, sx, sy, mat) => {
    const m = put(lumpGeo, mat, x, y, z);
    m.scale.set(sx, sy, sx * (0.8 + r() * 0.4));
    m.rotation.set(r() * 0.5, r() * 6.3, r() * 0.5);
  };
  const bark = lam({ color: 0x3a3028 });
  const tree = (x, z, hgt, rad, tone) => {
    put(new THREE.CylinderGeometry(0.2, 0.42, hgt * 0.7, 7), bark, x, hgt * 0.35, z);
    for (let k = 0; k < 11; k++) {
      const a = k * 2.4 + r();
      const d = rad * (k < 3 ? 0.2 : 0.42 + r() * 0.35);
      const s = rad * (0.34 + r() * 0.26);
      lump(x + Math.cos(a) * d, hgt * (k < 3 ? 0.98 : 0.66 + r() * 0.28), z + Math.sin(a) * d, s, s * 0.78, leafy[tone ?? (k * 7 + ((x + 40) | 0)) % 5]);
      if (k % 4 === 1) put(new THREE.CylinderGeometry(0.05, 0.09, rad * 0.9, 5), bark, x + Math.cos(a) * d * 0.5, hgt * 0.62, z + Math.sin(a) * d * 0.5).rotation.set(Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7);
    }
  };
  // old trees inside the walls, their crowns over the glass (one a copper beech)
  for (const [x, z, hgt, rad, tone] of [[-11, 9.2, 8.5, 3.4], [3, 9.6, 9.5, 3.8], [13, -9.2, 8, 3.2, 5], [-3, -9.5, 9, 3.6], [15, 8.4, 7, 2.8], [-19, -9, 8, 3.2], [-6, -9.4, 6, 2.6]]) tree(x, z, hgt, rad, tone);
  // taller ones beyond the wall, paler with every metre of mist
  for (let i = 0; i < 16; i++) tree(-27 + i * 3.1 + r() * 1.5, (i % 2 ? -1 : 1) * (13.5 + r() * 5), 6.5 + r() * 3, 3.8 + r() * 1.6, i % 4);
  // clipped box along the path, shrubs and hydrangeas under the walls
  for (let i = 0; i < 16; i++) lump(10 + (i % 8) * 1.4, 0.38, (i < 8 ? -1 : 1) * 1.55, 0.4 + r() * 0.1, 0.4, leafy[0]);
  const heads = [0x9fb2d6, 0xc3a8c8, 0xdcd6c2].map((c) => lam({ color: c }));
  for (let i = 0; i < 74; i++) {
    const x = mix(-20, 17, r());
    const f = r() < 0.5 ? -1 : 1;
    const z = f * (9.3 + r() * 0.9);
    const sz = 0.45 + r() * 0.55;
    lump(x, sz * 0.7, z, sz, sz * (0.7 + r() * 0.5), leafy[i % 5]);
    if (i % 3 === 0) for (let k = 0; k < 5; k++) lump(x + (r() - 0.5) * sz * 1.3, sz * (0.9 + r() * 0.5), z - f * sz * (0.5 + r() * 0.4), 0.13 + r() * 0.07, 0.11, heads[i % 3]);
  }
  // path lamps, lit all day in this weather, and the potting shed's window
  const warm = new THREE.MeshBasicMaterial({ color: new THREE.Color(PAL.lamp).multiplyScalar(3) });
  const dark = lam({ color: 0x222825 });
  for (const [x, z] of [[-10.5, 8], [-2, 8], [5.5, 8], [-6.5, -8], [1, -8], [9, -8]]) {
    put(new THREE.CylinderGeometry(0.045, 0.07, 2.5, 8), dark, x, 1.25, z);
    put(new THREE.ConeGeometry(0.26, 0.16, 8), dark, x, 2.86, z);
    put(new THREE.SphereGeometry(0.17, 12, 8), warm, x, 2.64, z);
    const glow = new THREE.PointLight(PAL.lamp, 7, 7, 2);
    glow.position.set(x, 2.5, z);
    s.add(glow);
  }
  put(new THREE.BoxGeometry(3.2, 2.1, 1.5), lam({ color: 0xb4c0ae }), 8.2, 1.05, 9.6);
  const roof = put(new THREE.ConeGeometry(1, 0.8, 4), lam({ color: 0x4a5152 }), 8.2, 2.5, 9.6);
  roof.scale.set(2.5, 1, 1.35);
  roof.rotation.y = Math.PI / 4;
  put(new THREE.BoxGeometry(0.8, 1.7, 0.06), lam({ color: 0x35513f }), 7.4, 0.85, 8.83);
  put(new THREE.BoxGeometry(0.9, 0.7, 0.06), warm, 8.9, 1.35, 8.83);
  const pm = new THREE.PMREMGenerator(kit.renderer);
  const rt = pm.fromScene(s, 0, 0.1, 160, { size: high ? 512 : 256, position: V3(...PROBE) });
  pm.dispose();
  s.traverse((o) => {
    o.geometry?.dispose();
    if (o.material) {
      for (const v of Object.values(o.material)) if (v && v.isTexture) v.dispose();
      for (const u of Object.values(o.material.uniforms ?? {})) if (u.value && u.value.isTexture) u.value.dispose();
      o.material.dispose();
    }
  });
  return rt;
}

/** Reflections and fill: a stand-in glasshouse as a PMREM. */
function buildEnvironment(kit, lamps) {
  const s = new THREE.Scene();
  const Y = -1.5;
  const add = (geo, colour, k, x, y, z, side = THREE.FrontSide) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(k), side }));
    m.position.set(x, y, z);
    s.add(m);
    return m;
  };
  add(new THREE.BoxGeometry(2 * HX, RIDGE, 2 * HZ), 0x6f7d70, 0.4, 0, Y + RIDGE / 2, 0, THREE.BackSide);
  add(new THREE.PlaneGeometry(2 * HX, 2 * HZ).rotateX(-Math.PI / 2), 0xb9a88e, 0.42, 0, Y + 0.01, 0);
  add(new THREE.PlaneGeometry(2 * HX, 2 * HZ).rotateX(Math.PI / 2), PAL.sky, 1.55, 0, Y + RIDGE - 0.05, 0);
  for (const f of [-1, 1]) {
    add(new THREE.PlaneGeometry(2 * HX, 2.4).rotateY(f > 0 ? Math.PI : 0), 0x8fa294, 0.75, 0, Y + 1.9, f * (HZ - 0.05));
    add(new THREE.PlaneGeometry(2 * HX, 3).rotateX(f > 0 ? Math.PI * 0.75 : Math.PI * 0.25), PAL.sky, 1.5, 0, Y + 4.6, f * (HZ - 1.3));
  }
  add(new THREE.PlaneGeometry(2 * HZ, 3.2).rotateY(-Math.PI / 2), 0x9fb0a6, 0.95, HX - 0.05, Y + 1.9, 0);
  add(new THREE.PlaneGeometry(2 * HZ, 4).rotateY(Math.PI / 2), PAL.brick, 0.4, -HX + 0.05, Y + 2, 0);
  for (const l of lamps) add(new THREE.SphereGeometry(l.kind === "hurricane" ? 0.07 : 0.16, 10, 8), PAL.lamp, 3.2, l.position[0], Y + l.position[1], l.position[2]);
  const tex = kit.envFromScene(s, 0.035);
  s.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  return tex;
}

// ---- architecture

/** Occlusion on the floor: the plinth, tables, chairs, pots and the counter's toe. */
function floorAO(x, z, seats) {
  const dw = Math.min(HX - Math.abs(x) - (x > 0 ? WALL : 0), HZ - WALL - Math.abs(z));
  let k = mix(0.5, 1, smooth(0, 0.9, dw));
  const dl = Math.hypot(Math.max(0, Math.abs(x - LONG.x) - LONG.len / 2 + 0.15), Math.max(0, Math.abs(z) - LONG.depth / 2 + 0.15));
  k *= mix(0.55, 1, smooth(0, 0.7, dl));
  for (const xc of SMALL.xs) {
    const ds = Math.hypot(Math.max(0, Math.abs(x - xc) - 0.3), Math.max(0, Math.abs(Math.abs(z) - SMALL.z) - 0.22));
    k *= mix(0.62, 1, smooth(0, 0.5, ds));
  }
  if (z > COUNTER.z0 - 0.3 && z < COUNTER.z1 + 0.3) k *= mix(0.55, 1, smooth(0, 0.7, x - COUNTER.x));
  // soft contact shade under the chairs, the pots and the fern stands
  const blob = (bx, bz, r, d) => (k *= 1 - d * Math.exp(-((x - bx) ** 2 + (z - bz) ** 2) / (r * r)));
  for (const s of seats) blob(s.x, s.z, 0.3, 0.32);
  for (const [px, pz, r] of FLOOR_PLANTS) blob(px, pz, r + 0.14, 0.5);
  for (const sx of STANDS) for (const f of [-1, 1]) blob(sx, f * 4.75, 0.26, 0.35);
  return k;
}

function buildFloor(kit, S, seats, lampU) {
  const mat = new THREE.MeshStandardMaterial({ map: texTiles(kit, S), vertexColors: true, roughness: 0.46, envMapIntensity: 0.14 });
  patchFloor(mat, lampU);
  const g = new THREE.PlaneGeometry(2 * HX, 2 * HZ, 180, 110).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    g.attributes.uv.setXY(i, p.getX(i) / 0.4, p.getZ(i) / 0.4);
    col.fill(floorAO(p.getX(i), p.getZ(i), seats), i * 3, i * 3 + 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const floor = new THREE.Mesh(g, mat);
  floor.receiveShadow = true;
  return floor;
}

/** The brick: plinths and the old back wall. */
function buildBrick(bins) {
  const b = bins.brick;
  const dampAO = (x, y) => mix(0.72, 1, smooth(0, 0.35, y));
  for (const f of [-1, 1]) {
    b.box(2 * HX, PLINTH, WALL, M(0, PLINTH / 2, f * (HZ - WALL / 2)), dampAO);
    b.box(WALL, PLINTH, HZ - DOOR.half, M(HX - WALL / 2, PLINTH / 2, f * (HZ + DOOR.half) / 2), dampAO);
    bins.marble.box(2 * HX, 0.05, WALL + 0.07, M(0, PLINTH + 0.025, f * (HZ - WALL / 2 + 0.015)));
    bins.marble.box(WALL + 0.07, 0.05, HZ - DOOR.half, M(HX - WALL / 2 + 0.015, PLINTH + 0.025, f * (HZ + DOOR.half) / 2));
  }
  // back wall: the roof's outline, 0.4 m thick, its inner face at x = -HX
  const s = new THREE.Shape();
  s.moveTo(-HZ - 0.2, 0);
  s.lineTo(HZ + 0.2, 0);
  s.lineTo(HZ + 0.2, EAVE);
  for (let i = 0; i <= 32; i++) {
    const th = TH - (i / 32) * 2 * TH;
    s.lineTo(R * Math.sin(th) * 1.02, YC + R * Math.cos(th) + 0.1);
  }
  s.lineTo(-HZ - 0.2, EAVE);
  s.lineTo(-HZ - 0.2, 0);
  s.holes.push(new THREE.Path().absarc(0, OCULUS.y, OCULUS.r, 0, Math.PI * 2, true));
  b.add(new THREE.ExtrudeGeometry(s, { depth: 0.4, bevelEnabled: false, curveSegments: 4 }), M(-HX - 0.4, 0, 0, Math.PI / 2), "auto", (x, y) => mix(0.78, 1, smooth(0, 0.5, y)));
}

/** One rib: a T section swept up, over the arc and down (plane x = 0). */
function ribGeometry() {
  const path = [];
  const add = (z, y, nz, ny) => path.push([z, y, nz, ny]);
  add(-HZ, PLINTH + 0.05, 1, 0);
  add(-HZ, EAVE, 1, 0);
  const n = 44;
  for (let i = 0; i <= n; i++) {
    const th = -TH + (i / n) * 2 * TH;
    add(R * Math.sin(th), YC + R * Math.cos(th), -Math.sin(th), -Math.cos(th));
  }
  add(HZ, EAVE, -1, 0);
  add(HZ, PLINTH + 0.05, -1, 0);
  // the section: (across, depth into the room), a closed outline
  const sec = [[-0.022, 0], [0.022, 0], [0.022, 0.1], [0.046, 0.1], [0.046, 0.128], [-0.046, 0.128], [-0.046, 0.1], [-0.022, 0.1]];
  const pos = [];
  const pt = (p, a, d) => [a, p[1] + p[3] * d, p[0] + p[2] * d];
  for (let i = 0; i < path.length - 1; i++)
    for (let k = 0; k < sec.length; k++) {
      const s0 = sec[k];
      const s1 = sec[(k + 1) % sec.length];
      const a = pt(path[i], s0[0], s0[1]);
      const b = pt(path[i], s1[0], s1[1]);
      const c = pt(path[i + 1], s1[0], s1[1]);
      const d = pt(path[i + 1], s0[0], s0[1]);
      pos.push(...a, ...c, ...b, ...a, ...d, ...c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** The painted iron: ribs and braces, purlins, tie rods, mullions, the gable and doors. */
function buildFrame(bins) {
  const iron = bins.iron;
  const rib = ribGeometry();
  const roofAO = (x, y, z) => mix(0.7, 1, smooth(0.3, 1.6, Math.abs(z) < HZ - 0.3 ? y - 2.6 : 2));
  for (const x of RIB_X) {
    iron.add(rib.clone(), M(x === -HX ? x + 0.05 : x === HX ? x - 0.05 : x), "auto", roofAO);
    for (const f of [-1, 1]) {
      const bz = (z) => f * z;
      iron.tube([[x, 2.35, bz(HZ - 0.1)], [x, 2.95, bz(HZ - 0.24)], [x, 3.4, bz(HZ - 0.38)], [x, 3.72, bz(HZ - 0.5)]], 0.016, 14, 5);
      iron.add(new THREE.TorusGeometry(0.075, 0.011, 5, 18), M(x, 3.18, bz(HZ - 0.2), Math.PI / 2));
    }
  }
  rib.dispose();
  // eave beams, purlins and the ridge
  for (const f of [-1, 1]) {
    iron.box(2 * HX, 0.18, 0.16, M(0, EAVE + 0.02, f * (HZ - 0.09)));
    for (const th of [0.42, 0.82]) {
      const a = f * th;
      iron.box(2 * HX, 0.07, 0.05, M(0, YC + (R - 0.09) * Math.cos(a), (R - 0.09) * Math.sin(a), 0, a));
    }
  }
  iron.box(2 * HX, 0.16, 0.11, M(0, RIDGE - 0.1, 0));
  // the oculus high in the back gable
  for (const [r, t] of [[OCULUS.r - 0.03, 0.06], [0.3, 0.03]]) iron.add(new THREE.TorusGeometry(r, t, 8, 48), M(-HX - 0.12, OCULUS.y, 0, Math.PI / 2));
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const c = (OCULUS.r + 0.3) / 2;
    iron.box(0.04, OCULUS.r - 0.3, 0.045, M(-HX - 0.12, OCULUS.y + Math.cos(a) * c, Math.sin(a) * c, 0, a));
  }
  // tie rods with a ring at the middle, on every other rib
  for (let k = 1; k < RIB_X.length; k += 2) {
    const x = RIB_X[k];
    iron.add(new THREE.CylinderGeometry(0.014, 0.014, 2 * HZ - 0.2, 6), M(x, EAVE - 0.05, 0, 0, Math.PI / 2));
    iron.add(new THREE.TorusGeometry(0.17, 0.014, 6, 28), M(x, EAVE - 0.05, 0, Math.PI / 2));
    iron.add(new THREE.CylinderGeometry(0.01, 0.01, RIDGE - EAVE - 0.18, 5), M(x, (RIDGE + EAVE) / 2 - 0.12, 0));
  }
  // side glazing: mullions at mid-bay, a transom and the sill bar
  for (const f of [-1, 1]) {
    for (let k = 0; k < 12; k++) iron.box(0.034, EAVE - PLINTH, 0.06, M(-HX + 0.75 + k * 1.5, (PLINTH + EAVE) / 2, f * (HZ - 0.03)));
    iron.box(2 * HX, 0.045, 0.06, M(0, 2.3, f * (HZ - 0.03)));
    iron.box(2 * HX, 0.06, 0.08, M(0, PLINTH + 0.08, f * (HZ - 0.04)));
  }
  // the gable: posts, mullions, a transom, a fanlight over the doors
  const gx = HX - 0.03;
  for (const z of [-3.7, -2.2, -0.8, 0.8, 2.2, 3.7]) {
    const y0 = Math.abs(z) < 1 ? 0 : PLINTH;
    const y1 = roofY(z) - 0.05;
    iron.box(0.06, y1 - y0, Math.abs(z) < 1 ? 0.07 : 0.04, M(gx, (y0 + y1) / 2, z));
  }
  iron.box(0.06, 0.05, 2 * HZ, M(gx, DOOR.h, 0));
  iron.box(0.06, 0.06, 2 * HZ, M(gx, PLINTH + 0.06, 0));
  for (let k = 0; k <= 8; k++) {
    const a = (k / 8) * Math.PI;
    iron.box(0.03, 0.62, 0.025, M(gx, DOOR.h + Math.sin(a) * 0.45, Math.cos(a) * 0.45, 0, -(a - Math.PI / 2)));
  }
  iron.tube(Array.from({ length: 13 }, (_, i) => [gx, DOOR.h + Math.sin((i / 12) * Math.PI) * 0.78, Math.cos((i / 12) * Math.PI) * 0.78]), 0.018, 24, 5);
  // the two door leaves, glazed, slightly ajar
  for (const s of [-1, 1]) {
    const hinge = M(gx, 0, s * DOOR.half, s * 0.12);
    const leaf = (w, h, d, u, v) => iron.add(new THREE.BoxGeometry(d, h, w), new THREE.Matrix4().multiplyMatrices(hinge, M(0, v, u)));
    const w = DOOR.half - 0.02;
    leaf(0.06, DOOR.h - 0.04, 0.05, -s * 0.03, DOOR.h / 2);
    leaf(0.06, DOOR.h - 0.04, 0.05, -s * (w - 0.03), DOOR.h / 2);
    for (const v of [0.06, 0.95, DOOR.h - 0.06]) leaf(w, v === 0.95 ? 0.08 : 0.07, 0.05, -s * w / 2, v);
    bins.brass.add(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 8), new THREE.Matrix4().multiplyMatrices(hinge, M(-0.05, 1.02, -s * (w - 0.08))));
  }
}

/**
 * The glass: the roof arc, the two long sides and the gable (with the
 * doors). aGlass: (u, v) in metres, kind (0 roof, 1 upright), roof slope.
 */
function buildGlass() {
  const parts = [];
  const mk = (pos, nor, gl, idx) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("aGlass", new THREE.Float32BufferAttribute(gl, 4));
    g.setIndex(idx);
    parts.push(g.toNonIndexed());
    g.dispose();
  };
  // roof
  {
    const nx = 8;
    const na = 56;
    const pos = [];
    const nor = [];
    const gl = [];
    const idx = [];
    for (let j = 0; j <= na; j++) {
      const th = -TH + (j / na) * 2 * TH;
      for (let i = 0; i <= nx; i++) {
        const x = -HX + (i / nx) * 2 * HX;
        pos.push(x, YC + R * Math.cos(th), R * Math.sin(th));
        nor.push(0, Math.cos(th), Math.sin(th));
        gl.push(x, R * Math.abs(th), 0, Math.sin(Math.abs(th)));
      }
    }
    for (let j = 0; j < na; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i;
        idx.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1);
      }
    mk(pos, nor, gl, idx);
  }
  // the long sides
  for (const f of [-1, 1]) {
    const pos = [];
    const gl = [];
    for (const [x, y] of [[-HX, PLINTH], [HX, PLINTH], [HX, EAVE], [-HX, EAVE]]) {
      pos.push(x, y, f * HZ);
      gl.push(x * f, y, 1, 1);
    }
    mk(pos, Array(12).fill(0).map((_, i) => (i % 3 === 2 ? -f : 0)), gl, [0, 1, 2, 0, 2, 3]);
  }
  // the gable, doors included
  const s = new THREE.Shape();
  s.moveTo(-HZ, PLINTH);
  s.lineTo(-DOOR.half, PLINTH);
  s.lineTo(-DOOR.half, 0.03);
  s.lineTo(DOOR.half, 0.03);
  s.lineTo(DOOR.half, PLINTH);
  s.lineTo(HZ, PLINTH);
  s.lineTo(HZ, EAVE);
  for (let i = 1; i < 32; i++) {
    const th = TH - (i / 32) * 2 * TH;
    s.lineTo(R * Math.sin(th), YC + R * Math.cos(th));
  }
  s.lineTo(-HZ, EAVE);
  const sg = new THREE.ShapeGeometry(s, 1);
  const p = sg.attributes.position;
  const pos = [];
  const gl = [];
  const nor = [];
  for (let i = 0; i < p.count; i++) {
    pos.push(HX - 0.01, p.getY(i), p.getX(i));
    gl.push(p.getX(i), p.getY(i), 1, 0);
    nor.push(-1, 0, 0);
  }
  mk(pos, nor, gl, Array.from(sg.index.array));
  sg.dispose();
  const disc = new THREE.CircleGeometry(OCULUS.r + 0.03, 40);
  const dp = disc.attributes.position;
  const dpos = [];
  const dgl = [];
  for (let i = 0; i < dp.count; i++) {
    dpos.push(-HX - 0.16, OCULUS.y + dp.getY(i), dp.getX(i));
    dgl.push(dp.getX(i), OCULUS.y + dp.getY(i), 1, 0);
  }
  mk(dpos, dpos.map((_, i) => (i % 3 === 0 ? 1 : 0)), dgl, Array.from(disc.index.array));
  disc.dispose();
  const g = mergeGeometries(parts);
  for (const q of parts) q.dispose();
  return g;
}

// ---- tables, chairs, lamps, counter

const lathe = (pts, n = 16) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);
const CUP = [[0, 0], [0.026, 0], [0.03, 0.006], [0.038, 0.06], [0.035, 0.062], [0.028, 0.012], [0, 0.012]];
const SAUCER = [[0, 0], [0.05, 0.002], [0.068, 0.012], [0.065, 0.015], [0.05, 0.008], [0, 0.007]];
const WHITE = [0.93, 0.91, 0.86];

/** Marble tops (the long table and the six for two) on cast-iron bases. */
function buildTables(bins) {
  const col = [[0.045, 0], [0.11, 0.02], [0.11, 0.04], [0.05, 0.07], [0.034, 0.12], [0.03, 0.5], [0.045, 0.55], [0.05, 0.6], [0.07, 0.63], [0, 0.63]];
  bins.marble.add(new RoundedBoxGeometry(LONG.len, 0.035, LONG.depth, 2, 0.012), M(LONG.x, TOP - 0.0175, 0));
  for (const s of [-1, 1]) {
    const x = LONG.x + s * 1.25;
    bins.iron.add(lathe(col, 14), M(x, 0, 0));
    bins.iron.box(0.08, 0.05, 0.78, M(x, 0.025, 0));
    bins.iron.box(0.06, 0.03, 0.78, M(x, 0.645, 0));
  }
  bins.iron.box(2.5, 0.035, 0.035, M(LONG.x, 0.16, 0));
  const sh = new THREE.Shape();
  const a = SMALL.d / 2 - 0.008;
  const b = SMALL.w / 2 - 0.008;
  const c = 0.12;
  sh.moveTo(-a + c, -b);
  sh.lineTo(a - c, -b);
  sh.quadraticCurveTo(a, -b, a, -b + c);
  sh.lineTo(a, b - c);
  sh.quadraticCurveTo(a, b, a - c, b);
  sh.lineTo(-a + c, b);
  sh.quadraticCurveTo(-a, b, -a, b - c);
  sh.lineTo(-a, -b + c);
  sh.quadraticCurveTo(-a, -b, -a + c, -b);
  const top = new THREE.ExtrudeGeometry(sh, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 6 });
  for (let s = 0; s < 6; s++) {
    const x = SMALL.xs[s % 3];
    const z = (s < 3 ? -1 : 1) * SMALL.z;
    bins.marble.add(top.clone(), M(x, TOP - 0.022, z, 0, -Math.PI / 2));
    bins.iron.add(lathe(col, 12), M(x, 0, z));
    for (const r of [Math.PI / 4, -Math.PI / 4]) bins.iron.box(0.62, 0.035, 0.05, M(x, 0.02, z, r));
  }
  top.dispose();
}

/** A bentwood café chair facing +Z, seat point above the origin. */
function chairGeometry() {
  const wood = new Bin(1);
  const cane = new Bin(1);
  wood.tube([[-0.165, 0, -0.25], [-0.17, 0.2, -0.215], [-0.175, 0.4, -0.185], [-0.172, 0.62, -0.215], [-0.15, 0.8, -0.255], [-0.08, 0.895, -0.275], [0, 0.91, -0.28], [0.08, 0.895, -0.275], [0.15, 0.8, -0.255], [0.172, 0.62, -0.215], [0.175, 0.4, -0.185], [0.17, 0.2, -0.215], [0.165, 0, -0.25]], 0.0165, 72, 6);
  wood.tube([[-0.1, 0.41, -0.19], [-0.105, 0.55, -0.205], [-0.09, 0.7, -0.24], [0, 0.76, -0.255], [0.09, 0.7, -0.24], [0.105, 0.55, -0.205], [0.1, 0.41, -0.19]], 0.011, 40, 5);
  for (const s of [-1, 1]) wood.tube([[s * 0.17, 0, 0.21], [s * 0.162, 0.2, 0.185], [s * 0.155, 0.39, 0.16]], 0.0165, 8, 6);
  wood.add(new THREE.TorusGeometry(0.205, 0.02, 6, 36), M(0, 0.4, -0.01, 0, Math.PI / 2), "keep");
  wood.add(new THREE.TorusGeometry(0.262, 0.008, 4, 36), M(0, 0.16, -0.015, 0, Math.PI / 2), "keep");
  cane.add(new THREE.CylinderGeometry(0.195, 0.195, 0.012, 32), M(0, 0.408, -0.01), "keep");
  return { wood: wood.build(), cane: cane.build() };
}

/** Lamp brass, cords and chimneys; returns the glowing parts (aLamp, aHot). */
function buildLamps(bins, lamps, glassParts) {
  const glows = [];
  const glow = (geo, id, hot, m) => {
    geo.applyMatrix4(m);
    for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal") geo.deleteAttribute(k);
    const n = geo.attributes.position.count;
    geo.setAttribute("aLamp", new THREE.BufferAttribute(new Float32Array(n).fill(id), 1));
    geo.setAttribute("aHot", new THREE.BufferAttribute(new Float32Array(n).fill(hot), 1));
    glows.push(geo.toNonIndexed());
  };
  for (const l of lamps) {
    const [x, y, z] = l.position;
    if (l.kind === "pendant" || l.kind === "counter") {
      const r = l.kind === "pendant" ? 0.12 : 0.14;
      glow(new THREE.SphereGeometry(r, 22, 14), l.id, 1, M(x, y, z));
      bins.brass.add(lathe([[0, 0], [0.05, 0], [0.056, 0.02], [0.03, 0.06], [0.012, 0.09], [0, 0.09]]), M(x, y + r - 0.035, z));
      const top = l.kind === "pendant" ? RIDGE - 0.18 : roofY(z) - 0.12;
      const y0 = y + r + 0.05;
      bins.iron.add(new THREE.CylinderGeometry(0.004, 0.004, top - y0, 4), M(x, (top + y0) / 2, z));
      bins.brass.add(new THREE.CylinderGeometry(0.035, 0.05, 0.03, 12), M(x, top - 0.015, z));
    } else if (l.kind === "hurricane") {
      bins.brass.add(lathe([[0, 0], [0.055, 0], [0.056, 0.008], [0.04, 0.016], [0.02, 0.03], [0.034, 0.036], [0.034, 0.042], [0, 0.042]], 18), M(x, TOP, z));
      bins.props.add(new THREE.CylinderGeometry(0.017, 0.017, 0.06, 12), M(x, TOP + 0.072, z), "auto", 1, [0.95, 0.9, 0.78]);
      glow(new THREE.SphereGeometry(0.011, 10, 8), l.id, 1.4, M(x, TOP + 0.118, z, 0, 0, 0, 1, 2.2, 1));
      glassParts.push(lathe([[0.03, 0.042], [0.036, 0.06], [0.05, 0.11], [0.046, 0.17], [0.03, 0.22], [0.031, 0.25]], 18).applyMatrix4(M(x, TOP, z)));
    } else {
      bins.brass.tube([[-HX, y - 0.14, z], [x - 0.06, y - 0.12, z], [x, y - 0.06, z]], 0.012, 8, 6);
      bins.brass.add(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 16), M(-HX + 0.006, y - 0.14, z, 0, 0, Math.PI / 2));
      glow(new THREE.SphereGeometry(0.1, 18, 12), l.id, 0.9, M(x, y + 0.04, z));
    }
  }
  return mergeGeometries(glows);
}

/**
 * The coffee counter: glazed tile front, marble top, a brass foot rail; on
 * it an espresso machine (no maker's name), cake under a glass
 * dome and cups. Behind: the back counter, open shelves of jars and cups.
 */
function buildCounter(bins, glassParts, rng) {
  const { x: cx, z0, z1, h, d } = COUNTER;
  const len = z1 - z0;
  const zm = (z0 + z1) / 2;
  const hy = h - 0.14;
  bins.tile.box(0.03, hy, len, M(cx - 0.015, 0.12 + hy / 2, zm));
  for (const z of [z0, z1]) bins.tile.box(d, hy, 0.03, M(cx - d / 2, 0.12 + hy / 2, z));
  bins.wood.box(0.05, 0.12, len + 0.04, M(cx - 0.035, 0.06, zm), 0.55);
  bins.wood.box(0.045, 0.05, len + 0.05, M(cx - 0.005, h - 0.035, zm));
  bins.marble.box(d + 0.07, 0.04, len + 0.1, M(cx - d / 2 + 0.035, h + 0.02, zm));
  bins.brass.add(new THREE.CylinderGeometry(0.02, 0.02, len - 0.2, 10), M(cx + 0.2, 0.2, zm, 0, Math.PI / 2));
  for (let z = z0 + 0.3; z < z1; z += 1.45) bins.brass.box(0.2, 0.024, 0.024, M(cx + 0.1, 0.2, z));
  const bx = -HX + 0.3;
  bins.wood.box(0.56, 0.9, 8.4, M(bx, 0.45, -0.3), (x, y) => mix(0.55, 1, smooth(0, 0.5, y)));
  bins.marble.box(0.6, 0.035, 8.5, M(bx, 0.92, -0.3));
  const jars = [[0.55, 0.36, 0.2], [0.3, 0.2, 0.12], [0.8, 0.62, 0.38], [0.42, 0.5, 0.25]];
  for (const [za, zb] of [[-4.8, -2.1], [0.9, 4.4]])
    for (const y of [1.62, 2.06, 2.5]) {
      bins.wood.box(0.26, 0.03, zb - za, M(-HX + 0.13, y, (za + zb) / 2));
      for (const z of [za + 0.1, zb - 0.1]) bins.brass.box(0.2, 0.08, 0.02, M(-HX + 0.1, y - 0.055, z));
      for (let k = 0; k < 7; k++) {
        const z = za + 0.25 + (k * (zb - za - 0.5)) / 6;
        const x = -HX + 0.13;
        if (rng() < 0.4) {
          for (let n = 0; n < 1 + Math.floor(rng() * 3); n++) bins.props.add(lathe(CUP, 12), M(x, y + 0.015 + n * 0.05, z), "auto", 1, WHITE);
        } else {
          const jh = 0.1 + rng() * 0.1;
          glassParts.push(lathe([[0, 0], [0.045, 0], [0.047, 0.01], [0.047, jh], [0.035, jh + 0.02], [0.036, jh + 0.035]], 14).applyMatrix4(M(x, y + 0.015, z)));
          bins.props.add(new THREE.CylinderGeometry(0.041, 0.041, jh * 0.75, 12), M(x, y + 0.02 + jh * 0.375, z), "auto", 1, jars[k % 4]);
        }
      }
    }
  // the espresso machine
  const ex = cx - 0.33;
  const ez = -0.6;
  const ey = h + 0.04;
  bins.chrome.add(new RoundedBoxGeometry(0.46, 0.4, 0.84, 3, 0.04), M(ex, ey + 0.2, ez));
  bins.chrome.box(0.2, 0.025, 0.74, M(ex + 0.27, ey + 0.012, ez));
  bins.props.box(0.17, 0.006, 0.68, M(ex + 0.27, ey + 0.027, ez), 1, [0.08, 0.08, 0.08]);
  bins.brass.add(new THREE.CylinderGeometry(0.065, 0.065, 0.012, 24), M(ex + 0.232, ey + 0.22, ez, 0, 0, Math.PI / 2));
  for (const s of [-1, 1]) {
    const gz = ez + s * 0.21;
    bins.chrome.add(new THREE.CylinderGeometry(0.05, 0.056, 0.1, 18), M(ex + 0.27, ey + 0.27, gz));
    bins.chrome.add(new THREE.CylinderGeometry(0.045, 0.04, 0.05, 18), M(ex + 0.27, ey + 0.2, gz));
    bins.wood.add(new THREE.CylinderGeometry(0.014, 0.018, 0.15, 8), M(ex + 0.39, ey + 0.195, gz, 0, 0, Math.PI / 2 + 0.12), "auto", 0.4);
    bins.chrome.tube([[ex + 0.2, ey + 0.34, ez + s * 0.38], [ex + 0.3, ey + 0.31, ez + s * 0.4], [ex + 0.34, ey + 0.17, ez + s * 0.41], [ex + 0.33, ey + 0.08, ez + s * 0.41]], 0.008, 12, 6);
    bins.props.add(new THREE.CylinderGeometry(0.035, 0.035, 0.01, 20), M(ex + 0.233, ey + 0.33, ez + s * 0.09, 0, 0, Math.PI / 2), "auto", 1, WHITE);
    bins.brass.add(new THREE.TorusGeometry(0.037, 0.006, 6, 20), M(ex + 0.24, ey + 0.33, ez + s * 0.09, Math.PI / 2));
  }
  for (const s of [-1, 1]) bins.brass.box(0.46, 0.012, 0.012, M(ex, ey + 0.47, ez + s * 0.4));
  for (const s of [-1, 1]) bins.brass.box(0.012, 0.012, 0.8, M(ex + s * 0.22, ey + 0.47, ez));
  for (let k = 0; k < 6; k++) bins.props.add(lathe(CUP, 12), M(ex + (k % 2 ? 0.08 : -0.08), ey + 0.47, ez - 0.25 + (k >> 1) * 0.25, 0, Math.PI), "auto", 1, WHITE);
  // cake under a dome, cups and saucers for the customers' side
  const kx = cx - 0.25;
  const kz = 1.45;
  bins.props.add(lathe([[0, 0], [0.07, 0], [0.07, 0.01], [0.016, 0.03], [0.016, 0.1], [0.15, 0.115], [0.15, 0.125], [0, 0.125]], 24), M(kx, ey, kz), "auto", 1, WHITE);
  bins.props.add(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 28), M(kx, ey + 0.15, kz), "auto", 1, [0.78, 0.55, 0.3]);
  bins.props.add(new THREE.CylinderGeometry(0.112, 0.112, 0.045, 28), M(kx, ey + 0.198, kz), "auto", 1, [0.96, 0.92, 0.82]);
  glassParts.push(lathe([[0.152, 0.125], [0.155, 0.2], [0.14, 0.3], [0.1, 0.36], [0.03, 0.385], [0.02, 0.41], [0.03, 0.43], [0, 0.44]], 28).applyMatrix4(M(kx, ey, kz)));
  for (const z of [2.1, 2.35, -2.4]) {
    bins.props.add(lathe(SAUCER, 20), M(cx - 0.12, ey, z), "auto", 1, WHITE);
    bins.props.add(lathe(CUP, 16), M(cx - 0.12, ey + 0.008, z), "auto", 1, WHITE);
    bins.props.add(new THREE.CircleGeometry(0.03, 14), M(cx - 0.12, ey + 0.058, z, 0, -Math.PI / 2), "auto", 1, [0.3, 0.16, 0.08]);
  }
}

// Everything lettered is drawn on one sheet (1024 x 512) and shares one draw
// call: the chalkboard menu, a number card per table, three coffee tins and
// the card by the cake. Cells are [x, y, w, h] in sheet pixels.
const PRINT = {
  board: [0, 0, 640, 400],
  num: (i) => [656 + i * 52, 0, 48, 60],
  tin: (i) => [656, 72 + i * 100, 360, 92],
  card: [656, 380, 200, 120],
};
const SERIF = '"Fraunces Variable", Georgia, serif';
const MENU = [["Flat white", "3.4"], ["Filter, bottomless", "2.8"], ["Oat cortado", "3.6"], ["Garden mint tea", "3.0"], ["Lemon drizzle", "3.2"], ["Cardamom bun", "2.9"]];
const TINS = [["HOUSE No. 4", "dark roast · whole bean", "#5f7f66", "#efe6d2"], ["DECAF", "slow and mellow", "#a65a44", "#f3e7d0"], ["FILTER", "light roast · washed", "#e6dcc4", "#33443a"]];

/**
 * Fraunces for the print sheet. A canvas draws with whatever font is loaded
 * at that moment and never redraws, so the faces it uses are loaded first; on
 * a cold page the menu would otherwise be lettered in the fallback serif.
 */
async function serifReady() {
  try {
    await Promise.all(["italic 600", "italic 500", "500", "600", "700"].map((f) => document.fonts.load(`${f} 25px "Fraunces Variable"`)));
  } catch {
    // the system serif is a fine fallback
  }
}

function texPrint(kit, k) {
  return kit.canvasTexture(1024 * k, 512 * k, (ctx) => {
    const r = kit.rng("print");
    ctx.scale(k, k);
    ctx.fillStyle = "#efe6d2";
    ctx.fillRect(0, 0, 1024, 512);
    // the chalkboard: wiped slate, a drawn cup and sprig, the menu in chalk
    ctx.fillStyle = "#1f2624";
    ctx.fillRect(0, 0, 640, 400);
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = `rgba(200,206,196,${(0.012 + r() * 0.03).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(r() * 640, r() * 400, 50 + r() * 120, 14 + r() * 30, (r() - 0.5) * 0.8, 0, 6.2832);
      ctx.fill();
    }
    ctx.lineCap = "round";
    const draw = (colour, width, path) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.beginPath();
      path();
      ctx.stroke();
    };
    const chalk = "rgba(236,236,226,0.88)";
    const green = "rgba(160,200,150,0.85)";
    draw(chalk, 3.4, () => {
      ctx.moveTo(62, 170);
      ctx.lineTo(74, 250);
      ctx.quadraticCurveTo(110, 274, 146, 250);
      ctx.lineTo(158, 170);
      ctx.closePath();
      ctx.moveTo(158, 192);
      ctx.quadraticCurveTo(194, 204, 153, 234);
      ctx.moveTo(38, 276);
      ctx.lineTo(182, 276);
      for (const x of [86, 110, 134]) {
        ctx.moveTo(x, 154);
        ctx.bezierCurveTo(x - 14, 134, x + 14, 122, x, 98);
      }
    });
    draw(green, 3.2, () => {
      ctx.moveTo(48, 348);
      ctx.quadraticCurveTo(110, 312, 184, 338);
      for (let i = 0; i < 5; i++) {
        ctx.moveTo(66 + i * 24, 338 - i * 3);
        ctx.quadraticCurveTo(72 + i * 24, 316 - i * 2, 88 + i * 24, 321 - i * 3);
      }
    });
    ctx.fillStyle = chalk;
    ctx.textBaseline = "alphabetic";
    ctx.font = `italic 600 40px ${SERIF}`;
    ctx.fillText("The Glasshouse", 236, 66);
    draw(chalk, 2.4, () => {
      for (let x = 238; x < 600; x += 3) ctx.lineTo(x, 84 + Math.sin(x * 0.11) * 2.2);
    });
    MENU.forEach(([name, price], i) => {
      const y = 132 + i * 38;
      ctx.font = `500 25px ${SERIF}`;
      ctx.textAlign = "left";
      ctx.fillStyle = chalk;
      ctx.fillText(name, 238, y);
      const x0 = 250 + ctx.measureText(name).width;
      ctx.textAlign = "right";
      ctx.fillText(price, 604, y);
      ctx.fillStyle = "rgba(236,236,226,0.5)";
      for (let x = x0; x < 552; x += 11) ctx.fillRect(x, y - 4, 2.4, 2.4);
    });
    ctx.textAlign = "left";
    ctx.fillStyle = green;
    ctx.font = `italic 500 21px ${SERIF}`;
    ctx.fillText("quiet tables · stay as long as you like", 238, 374);
    // chalk skips on the slate's grain
    ctx.fillStyle = "rgba(31,38,36,0.55)";
    for (let i = 0; i < 5200; i++) ctx.fillRect(r() * 640, r() * 400, 1 + r() * 1.6, 1 + r());
    // table numbers: cream cards with a sage rule
    ctx.textAlign = "center";
    for (let i = 0; i < 7; i++) {
      const [x, y, w, h] = PRINT.num(i);
      ctx.strokeStyle = "#7b957a";
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x + 3.5, y + 3.5, w - 7, h - 7);
      ctx.fillStyle = "#7b6a52";
      ctx.font = `600 7.5px ${SERIF}`;
      ctx.fillText("T A B L E", x + w / 2, y + 15);
      ctx.fillStyle = "#24382c";
      ctx.font = `600 34px ${SERIF}`;
      ctx.fillText(String(i + 1), x + w / 2, y + 49);
    }
    // tin labels wrap right round: the name faces the room and the barista
    TINS.forEach(([name, sub, bg, ink], i) => {
      const [x, y, w, h] = PRINT.tin(i);
      ctx.fillStyle = bg;
      ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
      ctx.fillStyle = ink;
      ctx.fillRect(x, y + 9, w, 2);
      ctx.fillRect(x, y + h - 11, w, 2);
      for (const u of [0.25, 0.75]) {
        ctx.font = `700 25px ${SERIF}`;
        ctx.fillText(name, x + w * u, y + 46);
        ctx.font = `italic 500 13px ${SERIF}`;
        ctx.fillText(sub, x + w * u, y + 68);
        ctx.beginPath();
        ctx.arc(x + w * ((u + 0.25) % 1), y + h / 2, 5, 0, 6.2832);
        ctx.fill();
      }
    });
    // the card by the cake stand
    const [x, y, w, h] = PRINT.card;
    ctx.strokeStyle = "#a65a44";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 6, y + 6, w - 12, h - 12);
    ctx.fillStyle = "#24382c";
    ctx.font = `italic 600 27px ${SERIF}`;
    ctx.fillText("Lemon drizzle", x + w / 2, y + 54);
    ctx.fillStyle = "#7b6a52";
    ctx.font = `500 15px ${SERIF}`;
    ctx.fillText("baked this morning · 3.2", x + w / 2, y + 86);
  });
}

/** The lettered things, merged: flat cards face +X before their transform. */
function buildPrint(bins) {
  const parts = [];
  const put = (g, [x, y, w, h], m) => {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * w) / 1024, 1 - (y + (1 - uv.getY(i)) * h) / 512);
    parts.push(g.applyMatrix4(m));
  };
  const card = (w, h, cell, m) => put(new THREE.PlaneGeometry(w, h).rotateY(Math.PI / 2), cell, m);
  card(1.5, 0.94, PRINT.board, M(-HX + 0.025, 1.98, -0.6));
  // a brass stand and a two-sided number on every table
  const stand = (i, x, z, ry) => {
    bins.brass.add(lathe([[0, 0], [0.022, 0], [0.023, 0.005], [0.006, 0.012], [0.003, 0.02], [0.003, 0.075], [0, 0.076]], 12), M(x, TOP, z));
    bins.brass.box(0.004, 0.006, 0.03, M(x, TOP + 0.076, z, ry));
    for (const a of [0, Math.PI]) card(0.05, 0.0625, PRINT.num(i), new THREE.Matrix4().multiplyMatrices(M(x, TOP + 0.108, z, ry + a), M(0.0012, 0, 0)));
  };
  for (let s = 0; s < 6; s++) stand(s, SMALL.xs[s % 3], (s < 3 ? -1 : 1) * (SMALL.z - 0.27), 0);
  stand(6, LONG.x + 1.62, 0, Math.PI / 2);
  // coffee tins on the counter, and the card leaning by the cake
  const y = COUNTER.h + 0.04;
  TINS.forEach((_, i) => {
    const x = COUNTER.x - 0.3 - (i % 2) * 0.05;
    const z = -1.52 - i * 0.135;
    put(new THREE.CylinderGeometry(0.052, 0.052, 0.13, 24, 1, true), PRINT.tin(i), M(x, y + 0.065, z));
    bins.brass.add(lathe([[0.054, 0], [0.055, 0.014], [0.05, 0.018], [0.012, 0.02], [0.012, 0.03], [0.016, 0.036], [0, 0.038]], 20), M(x, y + 0.128, z));
  });
  card(0.1, 0.06, PRINT.card, M(COUNTER.x - 0.045, y + 0.032, 1.45, 0, 0, 0.3));
  bins.brass.box(0.004, 0.05, 0.03, M(COUNTER.x - 0.062, y + 0.022, 1.45, 0, 0, -0.35));
  const g = mergeGeometries(parts);
  for (const q of parts) q.dispose();
  return g;
}

// ---- plants

/** A unit leaf along +Z, face +Y, folded at the midrib and drooping. */
function leafGeometry(leaf, rows, cols, fold, curl) {
  const pos = [];
  const uv = [];
  const idx = [];
  const point = (i) => leaf.hw(i / rows) < 0.01;
  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const hw = point(i) ? 0 : leaf.hw(v);
    for (let j = 0; j <= cols; j++) {
      const s = (j / cols) * 2 - 1;
      pos.push(s * hw, fold * Math.abs(s) * hw - curl * v * v, v);
      uv.push(leaf.cell[0] + (0.5 + (s * hw) / (2 * leaf.wmax)) * 0.5, leaf.cell[1] + v * 0.5);
    }
  }
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      const a = i * (cols + 1) + j;
      if (!point(i)) idx.push(a, a + cols + 1, a + 1);
      if (!point(i + 1)) idx.push(a + 1, a + cols + 1, a + cols + 2);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A unit terracotta pot, soil inside; v follows texClay. */
function potGeometry() {
  const prof = [[0.7, 0, 0], [0.74, 0.02, 0.03], [0.9, 0.76, 0.6], [1.0, 0.78, 0.66], [1.0, 0.97, 0.84], [0.94, 1.0, 0.87], [0.9, 0.9, 0.875], [0.6, 0.9, 0.93], [0, 0.9, 1]];
  const g = lathe(prof.map(([r, y]) => [r, y]), 22);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, prof[i % prof.length][2]);
  return g;
}

const UP = V3(0, 1, 0);
const GREEN = [0.36, 0.48, 0.24];
const BARK = [0.3, 0.24, 0.18];

/** Gathers every leaf (instances per shape), stem and pot. */
class Plants {
  constructor(kit) {
    this.r = kit.rng("plants");
    this.q = kit.quality === "low" ? 0.6 : 1;
    this.leaves = { fig: [], blade: [], heart: [], pinna: [], palm: [] };
    this.stems = new Bin(0.3);
    this.wind = [];
    this.pots = [];
  }
  leaf(kind, p, Z, Yhint, len, wk, col, wind) {
    const z = Z.clone().normalize();
    const y = Yhint.clone().addScaledVector(z, -Yhint.dot(z)).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    this.leaves[kind].push(new THREE.Matrix4().makeBasis(x.multiplyScalar(len * wk), y.multiplyScalar(len), z.multiplyScalar(len)).setPosition(p), col, wind);
  }
  stem(pts, r, wind, tint = GREEN) {
    const thin = r < 0.006; // a wiry stalk is three-sided and coarser along its length
    const g = this.stems.tube(pts, r, thin ? Math.max(5, pts.length * 2) : Math.max(6, pts.length * 3), thin ? 3 : 4, 1, tint);
    this.wind.push(g.attributes.position.count, ...wind);
  }
  pot(x, y, z, r, h) {
    this.pots.push(M(x, y, z, x * 3.1 + z, 0, 0, r, h, r));
    return y + h * 0.9;
  }
  /** Frame along an arching stalk: point, tangent, side, normal. */
  arch(base, H, el, L, droop) {
    const at = (s) => base.clone().addScaledVector(H, s * Math.cos(el)).addScaledVector(UP, s * Math.sin(el) - (droop * s * s) / L);
    const frame = (s) => {
      const T = H.clone().multiplyScalar(Math.cos(el)).addScaledVector(UP, Math.sin(el) - (2 * droop * s) / L).normalize();
      const S = new THREE.Vector3().crossVectors(T, UP);
      if (S.lengthSq() < 1e-4) S.set(-H.z, 0, H.x);
      S.normalize();
      const N = new THREE.Vector3().crossVectors(S, T);
      if (N.y < 0) N.negate();
      return { p: at(s), T, S, N };
    };
    return { at, frame };
  }
  /** A Boston fern: arching fronds of paired leaflets. */
  fern(x, y, z, size, n, ph) {
    const r = this.r;
    for (let f = 0; f < Math.round(n * (0.5 + 0.5 * this.q)); f++) {
      const H = V3(Math.cos(f * 2.39 + r() * 0.4), 0, Math.sin(f * 2.39 + r() * 0.4));
      const L = size * (0.6 + r() * 0.5);
      const a = this.arch(V3(x, y, z), H, 0.45 + r() * 0.85, L, 0.7 + r() * 0.55);
      const w = ph + f * 0.37;
      this.stem([0, 0.35, 0.7, 1].map((k) => a.at(k * L)), 0.0025 + 0.002 * size, [w, 0.006, 0]);
      const N = Math.round(26 * this.q);
      for (let k = 2; k < N; k++) {
        const u = k / N;
        const { p, T, S, N: Nn } = a.frame(u * L);
        const lp = size * 0.12 * Math.pow(Math.sin(Math.PI * (0.12 + 0.88 * u)), 0.7) * (1 - 0.3 * u);
        const c = 0.7 + 0.3 * u + (r() - 0.5) * 0.14;
        for (const sg of [-1, 1]) this.leaf("pinna", p, S.clone().multiplyScalar(sg).addScaledVector(T, 0.5).addScaledVector(Nn, -0.12), Nn, lp, 1, [0.85 * c, c, 0.72 * c], [w, (0.006 + 0.03 * u) * size, 0.012 * size]);
      }
    }
  }
  /** A kentia palm: tall stalks arching into fronds of drooping leaflets. */
  palm(x, y, z, height, n, ph) {
    const r = this.r;
    for (let f = 0; f < n; f++) {
      const H = V3(Math.cos(f * 2.4 + r() * 0.5), 0, Math.sin(f * 2.4 + r() * 0.5));
      const hs = height * (0.3 + r() * 0.35);
      const base = V3(x, y, z).addScaledVector(H, 0.04);
      const top = base.clone().addScaledVector(H, hs * (0.08 + r() * 0.3)).addScaledVector(UP, hs);
      const L = height * (0.5 + r() * 0.25);
      const a = this.arch(top, H, 0.55 + r() * 0.6, L, 0.8 + r() * 0.4);
      const w = ph + f * 0.5;
      this.stem([base, base.clone().lerp(top, 0.5).addScaledVector(H, -0.03), top, a.at(L * 0.5), a.at(L)], 0.008, [w, 0.008, 0], [0.42, 0.46, 0.26]);
      const N = Math.round(22 * this.q);
      for (let k = 1; k <= N; k++) {
        const u = k / (N + 1);
        const { p, T, S, N: Nn } = a.frame(u * L);
        const lp = height * 0.3 * Math.pow(Math.sin(Math.PI * (0.08 + 0.92 * u)), 0.6) * (1 - 0.25 * u);
        const c = 0.8 + (r() - 0.5) * 0.16;
        for (const sg of [-1, 1]) this.leaf("palm", p, S.clone().multiplyScalar(sg).addScaledVector(T, 0.3).addScaledVector(UP, -0.25), Nn, lp, 0.32, [0.78 * c, 0.95 * c, 0.66 * c], [w, (0.008 + 0.03 * u) * height * 0.5, 0.025]);
      }
    }
  }
  /** A fiddle-leaf fig: a trunk, two branches, big leathery leaves. */
  fig(x, y, z, height, ph) {
    const r = this.r;
    const trunk = [V3(x, y, z), V3(x + 0.04, y + height * 0.35, z - 0.02), V3(x - 0.03, y + height * 0.7, z + 0.03), V3(x + 0.02, y + height, z)];
    this.stem(trunk, 0.022, [ph, 0.003, 0], BARK);
    const limbs = [trunk];
    for (let b = 0; b < 2; b++) {
      const a = b * 2.6 + r();
      const p0 = trunk[1].clone().lerp(trunk[2], 0.4 + b * 0.3);
      const p1 = p0.clone().add(V3(Math.cos(a) * 0.38, height * 0.28, Math.sin(a) * 0.38));
      const limb = [p0, p0.clone().lerp(p1, 0.5).add(V3(0, -0.04, 0)), p1];
      this.stem(limb, 0.012, [ph, 0.005, 0], BARK);
      limbs.push(limb);
    }
    const n = Math.round(44 * this.q);
    for (let i = 0; i < n; i++) {
      const limb = limbs[i % 3];
      const u = 0.35 + 0.65 * r();
      const curve = new THREE.CatmullRomCurve3(limb);
      const p = curve.getPoint(i % 3 ? u : 0.5 + u * 0.5);
      const H = V3(Math.cos(i * 2.4), 0, Math.sin(i * 2.4));
      const el = 0.15 + r() * 0.6;
      const c = 0.82 + (r() - 0.5) * 0.2;
      this.leaf("fig", p, H.clone().multiplyScalar(Math.cos(el)).addScaledVector(UP, Math.sin(el)), UP.clone().addScaledVector(H, 0.45 + r() * 0.3), 0.2 + 0.14 * r(), 1, [0.8 * c, 0.9 * c, 0.75 * c], [ph, 0.012 * height * u, 0.01]);
    }
  }
  /** A bird-of-paradise sort of plant: long stalks with broad paddle leaves. */
  paddle(x, y, z, height, n, ph) {
    const r = this.r;
    for (let i = 0; i < n; i++) {
      const H = V3(Math.cos(i * 2.4 + r() * 0.4), 0, Math.sin(i * 2.4 + r() * 0.4));
      const hs = height * (0.4 + r() * 0.3);
      const p0 = V3(x, y, z);
      const p1 = p0.clone().addScaledVector(H, hs * (0.1 + r() * 0.35)).addScaledVector(UP, hs);
      this.stem([p0, p0.clone().lerp(p1, 0.5), p1], 0.011, [ph + i, 0.006, 0], [0.4, 0.5, 0.28]);
      const el = 0.55 + r() * 0.6;
      const dir = H.clone().multiplyScalar(Math.cos(el)).addScaledVector(UP, Math.sin(el));
      const face = H.clone().multiplyScalar(-Math.sin(el)).addScaledVector(UP, Math.cos(el)).add(V3(-H.z, 0, H.x).multiplyScalar((r() - 0.5) * 0.9));
      this.leaf("blade", p1, dir, face, height * (0.42 + r() * 0.2), 1, [0.85, 0.95, 0.8], [ph + i, 0.012 * height, 0.012]);
    }
  }
  /** Trailing stems of heart-shaped leaves spilling over a rim. */
  vines(x, y, z, rad, n, len, ph) {
    const r = this.r;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + r() * 0.5;
      const H = V3(Math.cos(a), 0, Math.sin(a));
      const L = len * (0.5 + r() * 0.6);
      const pts = [];
      for (let k = 0; k <= 6; k++) {
        const t = k / 6;
        pts.push(V3(x, y, z).addScaledVector(H, rad + 0.05 * Math.sin(t * 3.1) + t * 0.06).add(V3(Math.sin(t * 5 + i) * 0.03, -t * L + 0.04 * Math.sin(t * 3.1), Math.cos(t * 4 + i) * 0.03)));
      }
      this.stem(pts, 0.003, [ph + i, 0.006, 0]);
      const curve = new THREE.CatmullRomCurve3(pts);
      const m = Math.max(3, Math.round((L / 0.075) * this.q));
      for (let k = 1; k <= m; k++) {
        const t = k / (m + 1);
        const S = V3(-H.z, 0, H.x).multiplyScalar(k % 2 ? 1 : -1);
        const c = 0.8 + (r() - 0.5) * 0.2;
        this.leaf("heart", curve.getPoint(t), H.clone().multiplyScalar(0.7).addScaledVector(S, 0.6).addScaledVector(UP, -0.3), H.clone().addScaledVector(UP, 0.7), 0.06 + 0.04 * (1 - t) * r(), 1, [0.9 * c, c, 0.8 * c], [ph + i, 0.004 + 0.02 * t * L, 0.006]);
      }
    }
  }
  /** A climber up a rib (or the wall), leaves facing the room. */
  climb(pts, ph, wall) {
    const curve = new THREE.CatmullRomCurve3(pts);
    this.stem(pts, 0.005, [ph, 0.003, 0]);
    const m = Math.round((curve.getLength() / 0.055) * this.q);
    for (let k = 1; k < m; k++) {
      const p = curve.getPointAt(k / m);
      const out = wall || V3(0, 0, -Math.sign(p.z));
      const S = new THREE.Vector3().crossVectors(curve.getTangentAt(k / m), out).normalize().multiplyScalar(k % 2 ? 1 : -1);
      this.leaf("heart", p, S.addScaledVector(out, 0.5).addScaledVector(UP, -0.2), out.clone().addScaledVector(UP, 0.3), 0.05 + 0.035 * this.r(), 1, [0.8, 0.95, 0.72], [ph + k * 0.1, 0.004, 0.005]);
    }
  }
  /** Herbs on the long table: a tuft of small bright leaves. */
  herb(x, y, z, n) {
    const r = this.r;
    for (let i = 0; i < n; i++) {
      const H = V3(Math.cos(i * 2.4), 0, Math.sin(i * 2.4));
      const el = 0.5 + r() * 0.8;
      this.leaf("heart", V3(x, y + r() * 0.05, z).addScaledVector(H, 0.01), H.clone().multiplyScalar(Math.cos(el)).addScaledVector(UP, Math.sin(el)), UP.clone().addScaledVector(H, 0.5), 0.035 + r() * 0.02, 0.9, [1.05, 1.15, 0.8], [x + i, 0.002, 0.003]);
    }
  }
}

// Floor plants: x, z, pot radius, pot height, kind, size. They also block walking.
const FLOOR_PLANTS = [
  [7.1, -2.45, 0.32, 0.5, "palm", 2.4],
  [7.0, 2.5, 0.3, 0.48, "palm", 2.2],
  [-7.55, -4.55, 0.3, 0.5, "palm", 2.1],
  [5.9, 4.55, 0.3, 0.5, "fig", 2.2],
  [-7.5, 4.5, 0.28, 0.46, "fig", 1.9],
  [8.05, -4.35, 0.3, 0.46, "paddle", 1.6],
  [8.05, 4.35, 0.3, 0.46, "paddle", 1.5],
  [8.25, -1.5, 0.22, 0.34, "fern", 0.75],
  [8.25, 1.5, 0.22, 0.34, "fern", 0.75],
  [3.9, 0.05, 0.34, 0.55, "palm", 2.7],
  [3.25, -0.55, 0.22, 0.34, "fern", 0.85],
  [4.55, 0.6, 0.22, 0.34, "fern", 0.8],
  [3.3, 0.62, 0.17, 0.28, "paddle", 1.15],
  [4.6, -0.5, 0.18, 0.26, "fern", 0.65],
];
const STANDS = [-2.8, 0.8, 4.4];
const BASKETS = [[-4.5, -3.2], [-1.5, 3.3], [1.5, -3.3], [4.5, 3.4], [-4.5, 3.2], [4.5, -3.3], [7.5, -3.1], [7.5, 3.2], [-7.5, -1.9], [-7.5, 1.6], [-1.5, -3.3], [1.5, 3.3]];
// x, z, radius² (0.25 m clearance) of what stands on the floor
const BLOCK = new Float32Array([
  ...FLOOR_PLANTS.flatMap(([x, z, r]) => [x, z, (r + 0.3) ** 2]),
  ...STANDS.flatMap((x) => [x, -4.75, 0.2, x, 4.75, 0.2]),
]);

/** Plant the house: floor plants, stands, baskets, sills, climbers, herbs and shelves. */
function plantHouse(P, bins) {
  let ph = 0;
  for (const [x, z, r, h, kind, size] of FLOOR_PLANTS) {
    const y = P.pot(x, 0, z, r, h);
    ph += 1.7;
    if (kind === "palm") P.palm(x, y, z, size, 14, ph);
    else if (kind === "fig") P.fig(x, y, z, size, ph);
    else if (kind === "paddle") P.paddle(x, y, z, size, 7, ph);
    else P.fern(x, y, z, size, 24, ph);
  }
  for (const x of STANDS)
    for (const f of [-1, 1]) {
      const z = f * 4.75;
      const h = 0.78 + ((x + 3) % 0.2);
      bins.iron.add(new THREE.TorusGeometry(0.16, 0.012, 5, 20), M(x, h, z, 0, Math.PI / 2));
      bins.iron.add(new THREE.TorusGeometry(0.2, 0.008, 4, 20), M(x, 0.22, z, 0, Math.PI / 2));
      for (let k = 0; k < 3; k++) {
        const a = k * 2.094 + x;
        const c = Math.cos(a);
        const s = Math.sin(a);
        bins.iron.tube([[x + c * 0.16, h, z + s * 0.16], [x + c * 0.2, h * 0.5, z + s * 0.2], [x + c * 0.28, 0.02, z + s * 0.28]], 0.011, 8, 5);
      }
      P.fern(x, P.pot(x, h, z, 0.15, 0.2), z, 0.72, 22, (ph += 1.3));
    }
  for (const [x, z] of BASKETS) {
    const y = EAVE - 1.0;
    const top = P.pot(x, y, z, 0.17, 0.16);
    for (let k = 0; k < 3; k++) {
      const a = k * 2.094;
      bins.iron.add(new THREE.CylinderGeometry(0.003, 0.003, 0.98, 3), M(x + Math.cos(a) * 0.08, y + 0.6, z + Math.sin(a) * 0.08, 0, Math.sin(a) * 0.17, -Math.cos(a) * 0.17));
    }
    P.vines(x, top, z, 0.14, 6, 0.55, (ph += 1.1));
    P.fern(x, top, z, 0.35, 8, ph);
  }
  for (const f of [-1, 1])
    for (const x of [-7.6, -5.9, -3.3, -0.1, 1.5, 3.7, 5.3, 6.6]) {
      const y = P.pot(x, PLINTH + 0.05, f * 5.33, 0.07, 0.1);
      if ((x * 10 + f) % 3 > 1) P.fern(x, y, f * 5.33, 0.26, 9, (ph += 0.9));
      else P.vines(x, y, f * 5.33, 0.06, 3, 0.5, (ph += 0.9));
    }
  for (const [x, f] of [[-6, 1], [-3, -1], [0, 1], [3, -1], [6, 1], [-7.5, -1], [1.5, -1], [-4.5, 1]]) {
    const z = f * (HZ - 0.16);
    const pts = [V3(x + 0.07, PLINTH + 0.1, z)];
    for (let k = 1; k <= 5; k++) pts.push(V3(x + 0.07 + Math.sin(k * 2.1 + x) * 0.05, mix(PLINTH + 0.1, EAVE - 0.1, k / 5), z));
    for (let k = 1; k <= 4; k++) {
      const th = f * (TH - k * 0.13);
      pts.push(V3(x + Math.sin(k * 1.7 + x) * 0.07, YC + (R - 0.16) * Math.cos(th), (R - 0.16) * Math.sin(th)));
    }
    P.pot(x + 0.07, PLINTH + 0.05, z, 0.07, 0.1);
    P.climb(pts, (ph += 0.8));
  }
  // creeping fig up the back wall, reaching for the oculus
  for (const [f, z0, z1, top] of [[1, 5.0, 1.5, 4.5], [-1, 5.0, 1.7, 4.3], [1, 4.4, 2.4, 5.2], [-1, 4.6, 2.2, 3.4]]) {
    const pts = [[0.95, z0], [2.2, z0 + 0.08], [3.2, z0 - 0.5], [top, (z0 + z1) / 2], [top + 0.35, z1]].map(([y, z]) => V3(-HX + 0.03, y, f * z));
    P.climb(pts, (ph += 0.7), V3(1, 0, 0));
  }
  for (let k = 0; k < 3; k++) {
    const x = LONG.x + (k - 1) * LONG.pitch;
    P.herb(x, P.pot(x, TOP, 0, 0.05, 0.075), 0, 14);
  }
  for (const z of [-4.5, -2.4, 1.2, 4.1]) P.vines(-HX + 0.13, P.pot(-HX + 0.13, 2.515, z, 0.07, 0.1), z, 0.06, 4, 0.8, (ph += 0.7));
}

// ---- room

const SUN_DIR = V3(-0.32, -1, -0.45).normalize(); // the overcast key, from high over the south-east

export async function buildRoom(kit) {
  const high = kit.quality !== "low";
  const S = high ? 1024 : 512;
  const group = new THREE.Group();
  group.name = "glasshouse";
  const fog = { color: new THREE.Color(PAL.fog), density: 0.016 };
  const lamps = makeLamps();
  const seats = makeSeats(lamps);
  const n = seats.length;
  const env = buildEnvironment(kit, lamps);
  const outside = buildGarden(kit, high);
  const uTime = { value: 0 };

  // ---- materials
  const woodTex = texWood(kit, S / 2);
  const mats = {
    iron: new THREE.MeshStandardMaterial({ map: texIron(kit, S / 4), vertexColors: true, roughness: 0.5, metalness: 0.2, envMapIntensity: 0.9 }),
    brick: new THREE.MeshStandardMaterial({ map: texBrick(kit, S / 2), vertexColors: true, roughness: 0.9, envMapIntensity: 0.4 }),
    marble: new THREE.MeshPhysicalMaterial({ map: texMarble(kit, S / 2), vertexColors: true, roughness: 0.32, clearcoat: 0.55, clearcoatRoughness: 0.08, envMapIntensity: 0.26 }),
    wood: new THREE.MeshStandardMaterial({ map: woodTex, vertexColors: true, roughness: 0.45, envMapIntensity: 0.7 }),
    tile: new THREE.MeshStandardMaterial({ map: texGlaze(kit, S / 2), vertexColors: true, roughness: 0.14, envMapIntensity: 1.1 }),
    brass: new THREE.MeshStandardMaterial({ color: PAL.brass, vertexColors: true, roughness: 0.28, metalness: 1, envMapIntensity: 1.2 }),
    chrome: new THREE.MeshStandardMaterial({ color: PAL.chrome, vertexColors: true, roughness: 0.08, metalness: 1, envMapIntensity: 1.3 }),
    props: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, envMapIntensity: 0.8 }),
  };
  const poolAt = patchPools(mats.marble, 10, POOL_GAIN);
  const bins = { iron: new Bin(0.5), brick: new Bin(0.9), marble: new Bin(1.2), wood: new Bin(0.8), tile: new Bin(0.6), brass: new Bin(0.3), chrome: new Bin(0.5), props: new Bin(0.5) };

  // ---- the house, its furniture and its plants
  const glassMat = glassMaterial(outside.texture, { min: V3(...GARDEN.min), max: V3(...GARDEN.max), probe: V3(...PROBE) }, fog, lamps.length, high);
  group.add(buildFloor(kit, S, seats, glassMat.uniforms.uLamp));
  buildBrick(bins);
  buildFrame(bins);
  buildTables(bins);
  const glassParts = [];
  const globeGeo = buildLamps(bins, lamps, glassParts);
  buildCounter(bins, glassParts, kit.rng("counter"));
  const plants = new Plants(kit);
  plantHouse(plants, bins);
  await serifReady();
  const print = new THREE.Mesh(buildPrint(bins), new THREE.MeshStandardMaterial({ map: texPrint(kit, high ? 1 : 0.5), roughness: 0.86, envMapIntensity: 0.3 }));
  print.receiveShadow = true;
  group.add(print);
  for (const [w, h, y, z] of [[0.06, 1.06, 1.98, -1.38], [0.06, 1.06, 1.98, 0.18], [1.62, 0.06, 1.48, -0.6], [1.62, 0.06, 2.48, -0.6]]) bins.wood.box(0.04, h, w === 0.06 ? 0.06 : w, M(-HX + 0.02, y, z), 0.8);
  bins.props.box(0.6, 0.012, 1.2, M(HX - 0.72, 0.006, 0), 1, [0.36, 0.26, 0.16]);

  const meshOf = (geo, mat, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  meshOf(bins.brick.build(houseAO), mats.brick);
  meshOf(bins.iron.build(), mats.iron);
  meshOf(bins.marble.build(), mats.marble);
  meshOf(bins.wood.build(), mats.wood);
  meshOf(bins.tile.build(), mats.tile);
  meshOf(bins.brass.build(), mats.brass, false);
  meshOf(bins.chrome.build(), mats.chrome);
  meshOf(bins.props.build(), mats.props);

  // the glass, the lamps' glow and the clear glass things
  group.add(new THREE.Mesh(buildGlass(), glassMat));
  const globeMat = globeMaterial(fog, lamps.length);
  group.add(new THREE.Mesh(globeGeo, globeMat));
  const clear = new THREE.Mesh(mergeGeometries(glassParts), smallGlassMaterial(SUN_DIR));
  clear.renderOrder = 2;
  group.add(clear);
  const shaftMat = high ? shaftMaterial(fog) : null;
  const shafts = high ? new THREE.Mesh(buildShafts(kit), shaftMat) : null;
  if (shafts) {
    shafts.renderOrder = 3;
    shafts.visible = false;
    group.add(shafts);
  }
  let shaftsOn = true;

  // leaves: one instanced draw per shape, all on one material
  const leafMat = new THREE.MeshStandardMaterial({ map: texLeaves(kit, high ? 512 : 256), side: THREE.DoubleSide, roughness: 0.5, envMapIntensity: 0.6 });
  patchPlant(leafMat, uTime, true);
  const shapes = { fig: leafGeometry(LEAF.fig, 6, 4, 0.35, 0.1), blade: leafGeometry(LEAF.blade, 8, 4, 0.3, 0.14), heart: leafGeometry(LEAF.heart, 4, 2, 0.25, 0.08), pinna: leafGeometry(LEAF.pinna, 3, 2, 0.3, 0.08), palm: leafGeometry(LEAF.pinna, 5, 2, 0.45, 0.32) };
  for (const [kind, list] of Object.entries(plants.leaves)) {
    const count = list.length / 3;
    const geo = shapes[kind];
    const wind = new Float32Array(count * 3);
    const mesh = new THREE.InstancedMesh(geo, leafMat, count);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, list[i * 3]);
      mesh.instanceColor.setXYZ(i, ...list[i * 3 + 1]);
      wind.set(list[i * 3 + 2], i * 3);
    }
    geo.setAttribute("aWind", new THREE.InstancedBufferAttribute(wind, 3));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  const stemGeo = plants.stems.build();
  const sw = new Float32Array(stemGeo.attributes.position.count * 3);
  for (let i = 0, o = 0; i < plants.wind.length; i += 4) for (let k = 0; k < plants.wind[i]; k++, o++) sw.set(plants.wind.slice(i + 1, i + 4), o * 3);
  stemGeo.setAttribute("aWind", new THREE.BufferAttribute(sw, 3));
  const stemMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, envMapIntensity: 0.5 });
  patchPlant(stemMat, uTime, false);
  meshOf(stemGeo, stemMat);
  const pots = new THREE.InstancedMesh(potGeometry(), new THREE.MeshStandardMaterial({ map: texClay(kit, S / 2), roughness: 0.92, envMapIntensity: 0.5 }), plants.pots.length);
  plants.pots.forEach((m, i) => pots.setMatrixAt(i, m));
  pots.castShadow = pots.receiveShadow = true;
  pots.computeBoundingSphere();
  group.add(pots);

  // ---- chairs
  const chairGeo = chairGeometry();
  const chairTex = woodTex.clone();
  chairTex.repeat.set(6, 1);
  const caneTex = texCane(kit, high ? 256 : 128);
  caneTex.repeat.set(6, 6);
  const chairWood = new THREE.InstancedMesh(chairGeo.wood, new THREE.MeshStandardMaterial({ map: chairTex, vertexColors: true, roughness: 0.4, envMapIntensity: 0.7 }), n);
  const chairCane = new THREE.InstancedMesh(chairGeo.cane, new THREE.MeshStandardMaterial({ map: caneTex, vertexColors: true, roughness: 0.7, envMapIntensity: 0.4 }), n);
  chairWood.castShadow = chairCane.castShadow = chairWood.receiveShadow = chairCane.receiveShadow = true;
  group.add(chairWood, chairCane);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = V3();
  const one = V3(1, 1, 1);
  const jitter = kit.rng("chairs");
  const lean = seats.map(() => [(jitter() - 0.5) * 0.22, (jitter() - 0.5) * 0.08]);

  // ---- light: soft daylight, a sky fill, warm lamps as accents
  const sun = new THREE.DirectionalLight(PAL.daylight, 2.9);
  sun.position.copy(SUN_DIR).multiplyScalar(-24);
  sun.castShadow = true;
  sun.shadow.mapSize.set(high ? 2048 : 1024, high ? 2048 : 1024);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 11, bottom: -11, near: 6, far: 48 });
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.045;
  sun.shadow.radius = high ? 7 : 4;
  // nothing in here moves faster than its soft shadow can show, so outside
  // captures the map is redrawn 15 times a second of stage time, not per frame
  sun.shadow.autoUpdate = false;
  sun.shadow.needsUpdate = true;
  let shadowKey = -1;
  const dayColor = new THREE.Color(PAL.daylight);
  const breakColor = new THREE.Color(0xfff0d8);
  const hemi = new THREE.HemisphereLight(0xd4dfe3, 0x6a5a44, 0.12);
  const tableLight = new THREE.PointLight(PAL.lamp, 0, 4.5, 2);
  tableLight.position.set(LONG.x, 1.7, 0);
  const counterLight = new THREE.PointLight(PAL.lamp, 2.2, 6, 2);
  counterLight.position.set(COUNTER.x - 0.1, 2.0, -0.3);
  group.add(sun, sun.target, hemi, tableLight, counterLight);

  // ---- occupancy: chairs come out, lamps fade on, the pools follow
  const level = new Float32Array(n);
  const target = new Float32Array(n);
  const from = new Float32Array(n);
  const since = new Float32Array(n);
  const lampLevel = new Float32Array(lamps.length);
  let lastT = 0;
  let dirty = true;
  const apply = () => {
    lampLevel.fill(0, 0, 10);
    lampLevel.fill(1, 10);
    seats.forEach((s, i) => {
      const k = level[i];
      lampLevel[s.lamp.id] = Math.max(lampLevel[s.lamp.id], k);
      const [ry, side] = lean[i];
      const pull = mix(0.15, 0, k);
      const fx = Math.sin(s.yaw);
      const fz = Math.cos(s.yaw);
      const yaw = s.yaw + ry * mix(1, 0.2, k);
      const cx = s.x + fx * pull + Math.cos(s.yaw) * side;
      const cz = s.z + fz * pull - Math.sin(s.yaw) * side;
      m4.compose(p.set(cx, 0, cz), q.setFromAxisAngle(UP, yaw), one);
      chairWood.setMatrixAt(i, m4);
      chairCane.setMatrixAt(i, m4);
    });
    for (const l of lamps) {
      const k = lampLevel[l.id];
      glassMat.uniforms.uLamp.value[l.id].set(l.position[0], l.position[1], l.position[2], k);
      globeMat.uniforms.uLevel.value[l.id] = k;
      if (l.id < 10) poolAt[l.id].set(l.position[0], l.position[2], l.kind === "pendant" ? 0.62 : 0.34, k);
    }
    tableLight.intensity = 1.5 * Math.pow((lampLevel[0] + lampLevel[1] + lampLevel[2] + lampLevel[3]) / 4, 0.6);
    chairWood.instanceMatrix.needsUpdate = chairCane.instanceMatrix.needsUpdate = true;
    dirty = false;
  };
  apply();
  chairWood.computeBoundingSphere();
  chairCane.computeBoundingSphere();

  const shots = {
    wide: { pos: [5.7, 1.7, 2.3], look: [-6.2, 1.5, -0.5], fov: 52 },
    phone: { pos: [2.5, 1.5, 0.55], look: [-6.5, 2.05, -0.45], fov: 30 },
    drift: [
      { pos: [7.4, 2.5, 3.2], look: [-5, 1.4, -1.0], fov: 48 },
      { pos: [2.6, 2.7, -2.8], look: [-4.5, 1.2, 1.6], fov: 50 },
      { pos: [-4.6, 2.0, 1.9], look: [4, 1.6, -1.4], fov: 52 },
      { pos: [-0.2, 4.4, -3.0], look: [3.5, 1.0, 1.8], fov: 50 },
      { pos: [4.8, 2.0, -2.2], look: [-3, 1.3, 2.4], fov: 50 },
    ],
  };

  return {
    group,
    seats,
    staff: STAFF,
    background: new THREE.Color(PAL.sky),
    environment: env,
    fog: new THREE.FogExp2(PAL.fog, fog.density),
    look: {
      toneMapping: THREE.ACESFilmicToneMapping,
      exposure: 0.82,
      bloom: { strength: 0.3, radius: 0.55, threshold: 1.1 },
      grade: { vignette: 0.24, grain: 0.022, warmth: 0.05 },
    },
    shots,
    seatView(seat) {
      const fx = Math.sin(seat.yaw);
      const fz = Math.cos(seat.yaw);
      // over the shoulder: on the aisle side at a table for two (the glass
      // beside them in frame), towards the nearer end at the long table
      const wall = seat.table === "long" ? 0 : Math.sign(seat.z);
      const sx = wall ? 0 : seat.x > LONG.x ? 1 : -1;
      const sz = -wall;
      // at the long table, wider and aimed along that side, so your own head
      // sits in the lower corner rather than over the middle of the desk
      const side = wall ? 0.46 : 0.56;
      const aim = wall ? 0.12 : 0.42;
      return {
        pos: [seat.x - fx * 0.82 + sx * side, 1.72, seat.z - fz * 0.82 + sz * side],
        look: [seat.x + fx * 2.3 + sx * aim, 0.86, seat.z + fz * 2.3 + sz * aim + wall * 0.45],
        fov: 54,
      };
    },
    bounds: { min: [COUNTER.x - 0.3, 0.5, -HZ + 0.7], max: [HX - 0.7, RIDGE - 1.0, HZ - 0.7] },
    ambience: { rain: 0.7, tone: "cafe" },
    walkable(x, z) {
      if (x < COUNTER.x + 0.3 || x > HX - WALL - 0.25 || Math.abs(z) > HZ - WALL - 0.3) return false;
      if (Math.abs(x - LONG.x) < LONG.len / 2 + 0.3 && Math.abs(z) < LONG.depth / 2 + 0.75) return false;
      for (let i = 0; i < 3; i++) if (Math.abs(x - SMALL.xs[i]) < 1.15 && Math.abs(Math.abs(z) - SMALL.z) < 0.65) return false;
      for (let i = 0; i < BLOCK.length; i += 3) {
        const dx = x - BLOCK[i];
        const dz = z - BLOCK[i + 1];
        if (dx * dx + dz * dz < BLOCK[i + 2]) return false;
      }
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
      const key = Math.floor(t * 15);
      if (info.capture || dirty || key !== shadowKey) sun.shadow.needsUpdate = true;
      shadowKey = key;
      if (dirty) apply();
      glassMat.uniforms.uTime.value = info.reduced ? t * 0.3 : t;
      uTime.value = info.reduced ? 0 : t;
      // the cloud thins for a minute or so every three: the key warms and
      // strengthens, its shadows firm up, and shafts stand in the air
      const b = info.reduced ? 0.3 : smooth(0.45, 0.95, (0.5 + 0.5 * Math.sin(0.033 * t + 0.26)) * (0.8 + 0.2 * Math.sin(0.0117 * t + 2)));
      glassMat.uniforms.uBreak.value = b;
      sun.intensity = 2.9 + 0.8 * b;
      sun.color.copy(dayColor).lerp(breakColor, 0.6 * b);
      sun.shadow.radius = mix(high ? 7 : 4, high ? 3.5 : 2.5, b);
      if (shafts) {
        shaftMat.uniforms.uBreak.value = b;
        shafts.visible = shaftsOn && b > 0.02;
      }
    },
    detail(k) {
      glassMat.uniforms.uDetail.value = k >= 0.5 ? 1 : 0;
      shaftsOn = k >= 0.5;
    },
    dispose() {
      group.traverse((o) => {
        o.geometry?.dispose();
        const list = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of list) {
          for (const v of Object.values(m)) if (v && v.isTexture && v !== outside.texture) v.dispose();
          for (const u of Object.values(m.uniforms ?? {})) if (u.value && u.value.isTexture && u.value !== outside.texture) u.value.dispose();
          m.dispose();
        }
      });
      outside.dispose();
      env.dispose();
    },
  };
}
