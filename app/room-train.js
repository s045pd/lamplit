/*! Lamplit 1.4.1 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// The Night Train: a lounge car crossing moonlit snow. Walnut and burl
// panelling with brass inlay, plum velvet armchairs, white linen under
// pleated silk lamps, a little bar at the far end, and through big windows on
// both sides a landscape that streams past: telegraph poles and a snow fence
// close to the glass, stands of pines, far hills with the lights of a village
// now and then, the moon and a faint aurora.
//
// The world outside is not geometry: the window glass intersects each view ray
// with planes beside the line (poles, four stands of pines, hills) and with the
// snowfield, and paints them from seeded functions of the distance travelled.
// The parallax is right from any seat and in both eyes of a headset; the CPU
// splits the distance into whole cells and a fraction per lattice, so nothing
// loses precision however long the train runs.
//
// Contract: docs/issue533/study-with-me-rooms-3d/architecture.md. Units are
// metres, the floor is y = 0 and the car runs along Z: the vestibule door at
// z = +10, the bar at z = -10, travelling towards -Z. The moon is ahead on
// the left (-X). Art notes: docs/issue533/study-with-me-rooms-3d/art-train.md.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export const ROOM = {
  id: "train",
  title: "The Night Train",
  line: "A lounge car crossing snowy hills under the moon. Table lamps, the hum of the rails.",
  seats: 16,
};

// The room's staff (people.js draws them; they are not people and take no
// desk). A stop is [x, z, facing, act, seconds, how]: staffPath in people.js.
// The steward works behind the bar on a duckboard (`lift`, `board`: centre x,
// z and size); `rest` is where his glass waits on the marble. The conductor
// walks the aisle to the bar and back, with a look at every bay.
export const STAFF = [
  {
    role: "steward",
    look: { skin: 3, hair: 6, hairColor: 0, top: 3, topColor: 0, extra: 0 },
    wear: ["vest", "#4d1838"],
    left: ["cup", "#d5dedb"],
    right: ["cloth", "#efe9df"],
    lift: 0.48,
    board: [-0.22, -9.23, 2.3, 0.64],
    rest: [0.78, 1.095, -8.8],
    route: [
      [0.72, -9.12, 0, "polish", 9, 0],
      [0.72, -9.12, 0, "put", 2.4, 0],
      [-0.62, -9.12, 0, "wipe", 6, 0],
      [0, -9.2, 3.142, "reach", 3.5, 0],
      [0.72, -9.12, 0, "take", 2.4, 0],
    ],
  },
  {
    role: "conductor",
    look: { skin: 0, hair: 1, hairColor: 2, top: 1, topColor: 3, extra: 0 },
    wear: ["vest", "#232d4b"],
    cap: "#232d4b",
    route: [
      [0, 6.3, 3.142, "idle", 3, 0],
      [0, 4.35, 3.142, "look", 3.5, 0],
      [0, 1.45, 3.142, "look", 3.5, 0],
      [0, -1.45, 3.142, "look", 3.5, 0],
      [0, -4.35, 3.142, "look", 3.5, 0],
      [0, -6.7, 3.142, "look", 3, 0],
      [0, -6.7, 0, "idle", 1.2, 0],
      [0, 0, 0, "look", 3, 0],
    ],
  },
];

// Palette (sRGB). Darkest dark: the night sky at the zenith and the pines.
// Brightest: the moon and the inside of a lit shade; the bar only glows.
const PAL = {
  night: 0x03050b,
  fog: 0x0e0a09,
  ivory: 0xd9cbad,
  brass: 0xc9a25c,
  velvet: 0x4d1838, // deep plum, the one saturated colour
  velvetSheen: 0xd4908f,
  linen: 0xf0eadf,
  floor: 0x2c1a0f,
  marble: 0x13201c,
  wool: 0xffffff,
  lamp: 0xffbd80, // 2700 K; every warm light uses it
  moon: 0x86a3e0, // moonlight in the car
};

const W = 1.4; // inner half width
const L = 10; // end walls at z = +-L
const GX = 1.47; // the glass plane, set back in the wall
const CORNICE = 2.18;
const CROWN = 2.5;
const WIN = { hw: 0.73, cy: 1.33, hh: 0.53, r: 0.15 }; // opening 1.46 x 1.06 m, sill at 0.80
const PITCH = 2.9;
const MODS = [7.25, 4.35, 1.45, -1.45, -4.35, -7.25]; // window modules, the same on both walls
const BAYS = [4.35, 1.45, -1.45, -4.35]; // table bays, b0 nearest the vestibule
const TOP = 0.68;
const CLOTH = { x0: 0.63, hz: 0.47 };
const SEAT = { x: 1.0, dz: 0.58, y: 0.42 };
const LAMP = { x: 1.27, bulb: TOP + 0.31, s: 1.15 }; // the bulb is 0.31 above the lamp's foot
const RUN = 0.58; // carpet runner half width
const BAR = { front: -8.35, back: -8.9, top: 1.05, end: 0.74, case: -9.56 };
const STOOLS = [-0.95, -0.35, 0.25];
const STOOL_Z = -7.92;
const DOOR = { hw: 0.41, h: 1.96 };
const SPEED = 16; // metres a second, about 58 km/h
const LATTICE = [46, 3, 6.5, 5, 4, 2.6, 300, 1, 90]; // see glassMaterial
const WRAP = 262144;
const PIERS = [5.8, 2.9, 0, -2.9, -5.8];

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const MOON = V3(-0.513, 0.087, -0.854).normalize(); // the painted moon: 31 deg left of ahead, 5 deg up
const MOON_LIGHT = V3(-0.66, 0.7, -0.27).normalize(); // where the moonlight in the car comes from
/** `v` turned about the vertical by `a` (the line curving to the right swings everything outside to the left). */
const swing = (out, v, a) => out.set(v.x * Math.cos(a) + v.z * Math.sin(a), v.y, v.z * Math.cos(a) - v.x * Math.sin(a));

/** A transform from position, Euler angles (YXZ order) and scale. */
function M(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ"));
  return new THREE.Matrix4().compose(V3(x, y, z), q, V3(sx, sy, sz));
}
const mul = (a, b) => new THREE.Matrix4().multiplyMatrices(a, b);

/** A frame on a side wall: local X along the wall (u), Y up, Z into the car. */
function wallM(side, zc, u = 0, v = 0, w = 0) {
  const m = new THREE.Matrix4();
  if (side < 0) m.makeBasis(V3(0, 0, -1), V3(0, 1, 0), V3(1, 0, 0));
  else m.makeBasis(V3(0, 0, 1), V3(0, 1, 0), V3(-1, 0, 0));
  m.setPosition(side * (W - w), v, zc + (side < 0 ? -u : u));
  return m;
}

/** Points of a rounded rectangle, counter-clockwise. */
function roundRect(cx, cy, hx, hy, r, seg = 6) {
  const pts = [];
  const cs = [[hx - r, -hy + r, -Math.PI / 2], [hx - r, hy - r, 0], [-hx + r, hy - r, Math.PI / 2], [-hx + r, -hy + r, Math.PI]];
  for (const [x, y, a0] of cs)
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      pts.push([cx + x + r * Math.cos(a), cy + y + r * Math.sin(a)]);
    }
  return pts;
}
const v2s = (pts) => pts.map(([x, y]) => new THREE.Vector2(x, y));

/**
 * Static parts gathered per material and merged into one mesh. Parts get
 * box-projected UVs in metres with the grain along their longest side.
 */
class Bin {
  constructor(scale = 1) {
    this.parts = [];
    this.scale = scale;
  }
  /** `ao`: a constant or a function of the part's local position, baked into vertex colours (rgb tint allowed). */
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
      if (Array.isArray(k)) col.set(k, i * 3);
      else col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    if (m) g.applyMatrix4(m);
    this.parts.push(g);
    return g;
  }
  box(w, h, d, m, ao = 1) {
    return this.add(new THREE.BoxGeometry(w, h, d), m, "auto", ao);
  }
  rbox(w, h, d, r, m, ao = 1) {
    return this.add(new RoundedBoxGeometry(w, h, d, 2, r), m, "auto", ao);
  }
  cyl(r0, r1, h, seg, m, ao = 1) {
    return this.add(new THREE.CylinderGeometry(r0, r1, h, seg), m, "auto", ao);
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

function bakeAO(g, ao) {
  const p = g.attributes.position;
  const c = g.attributes.color;
  for (let i = 0; i < p.count; i++) {
    const k = ao(p.getX(i), p.getY(i), p.getZ(i));
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
}

/** Occlusion of the car itself: the floor line, the wall foot, the spring of the ceiling, the end walls. */
function carAO(x, y, z) {
  const wall = W - Math.abs(x);
  let k = mix(0.5, 1, smooth(0, 0.45, y)) * mix(0.78, 1, smooth(0, 0.35, wall + y * 0.25));
  k *= mix(1, 0.72, smooth(2.0, 2.4, y) * smooth(0.35, 0, wall));
  k *= mix(0.8, 1, smooth(0, 0.6, L - Math.abs(z)));
  return k;
}

/** A moulding: a 2D profile [w, v] (bottom to top) swept along local X. */
function sweep(profile, len) {
  const pos = [];
  for (let i = 0; i < profile.length - 1; i++) {
    const [w0, v0] = profile[i];
    const [w1, v1] = profile[i + 1];
    pos.push(0, v0, w0, len, v0, w0, len, v1, w1, 0, v0, w0, len, v1, w1, 0, v1, w1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- textures
// Painted once on canvases. Colour maps are sRGB; data maps are not.

function pixels(kit, w, h, fn) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  kit.paintPixels(c.getContext("2d"), w, h, fn);
  return c;
}

/** Straight walnut grain along u; tiles both ways. */
function walnutCanvas(kit, w, h, seed, tone = 1) {
  const nz = kit.noise(seed);
  return pixels(kit, w, h, (x, y, out) => {
    const u = x / w;
    const v = y / h;
    const warp = nz.fbm(u * 2, v * 2, 3, 2) * 3.2;
    const ring = 0.5 + 0.5 * Math.sin((v * 22 + warp) * 6.2832);
    const fine = nz.noise(u * 4, v * 192, 4);
    const k = (0.7 + ring * 0.26 + (fine - 0.5) * 0.26) * tone;
    out[0] = 88 * k;
    out[1] = 52 * k;
    out[2] = 30 * k;
  });
}

/** Walnut burl: a swirling figure with dark knots. */
function burlCanvas(kit, S) {
  const nz = kit.noise(71);
  return pixels(kit, S, S, (x, y, out) => {
    const u = x / S;
    const v = y / S;
    const a = nz.fbm(u * 4, v * 4, 4, 4);
    const b = nz.fbm(u * 4 + a * 3, v * 4 + a * 3, 3, 4);
    const fig = 0.5 + 0.5 * Math.sin(b * 46);
    const knot = smooth(0.68, 0.76, nz.noise(u * 24, v * 24, 24));
    const k = (0.55 + 0.45 * fig) * (1 - 0.5 * knot);
    out[0] = mix(58, 172, k);
    out[1] = mix(30, 104, k);
    out[2] = mix(16, 50, k);
  });
}

/**
 * One bay of panelling, floor to cornice and 2.9 m along the wall, the
 * window opening in the middle: burl panels framed in straight walnut with
 * ebony, maple and brass stringing, a star inlaid on each pier. With it a
 * data map (green roughness, blue metalness) so the brass reads as metal.
 */
function texWall(kit, high) {
  const w = high ? 2048 : 1024;
  const h = Math.round((w * CORNICE) / PITCH);
  const px = w / PITCH;
  const X = (u) => u * px;
  const Y = (v) => (CORNICE - v) * px;
  const base = walnutCanvas(kit, w / 2, h / 2, 23);
  const burl = burlCanvas(kit, high ? 512 : 256);
  const paint = (data) => (ctx) => {
    if (data) {
      ctx.fillStyle = "rgb(0,96,0)";
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.drawImage(base, 0, 0, w, h);
      // the skirting and the frieze are a darker cut
      ctx.fillStyle = "rgba(20,10,5,0.45)";
      ctx.fillRect(0, Y(0.13), w, h - Y(0.13));
      ctx.fillStyle = "rgba(20,10,5,0.25)";
      ctx.fillRect(0, 0, w, Y(1.9));
    }
    const path = (u0, v0, u1, v1, r) => {
      ctx.beginPath();
      ctx.roundRect(X(u0), Y(v1), X(u1) - X(u0), Y(v0) - Y(v1), Math.max(0.5, r * px));
    };
    const ring = (u0, v0, u1, v1, r, colour, width, metal) => {
      path(u0, v0, u1, v1, r);
      ctx.lineWidth = width * px;
      ctx.strokeStyle = data ? (metal ? "rgb(0,72,255)" : "rgb(0,90,0)") : colour;
      ctx.stroke();
    };
    const inlay = (u0, v0, u1, v1, r) => {
      ring(u0 - 0.016, v0 - 0.016, u1 + 0.016, v1 + 0.016, r + 0.016, "#c89a4c", 0.006, true);
      ring(u0 - 0.028, v0 - 0.028, u1 + 0.028, v1 + 0.028, r + 0.028, "#d8c29a", 0.004, false);
      ring(u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, r + 0.006, "#160c06", 0.005, false);
    };
    const panel = (u0, v0, u1, v1, r) => {
      for (const o of [-PITCH, 0, PITCH]) {
        if (u1 + o < -0.1 || u0 + o > PITCH + 0.1) continue;
        path(u0 + o, v0, u1 + o, v1, r);
        if (data) {
          ctx.fillStyle = "rgb(0,78,0)";
          ctx.fill();
        } else {
          ctx.save();
          ctx.clip();
          ctx.fillStyle = ctx.createPattern(burl, "repeat");
          ctx.fill();
          // a shallow recess: shade under the frame's top edge, light along the bottom
          const g = ctx.createLinearGradient(0, Y(v1), 0, Y(v0));
          g.addColorStop(0, "rgba(0,0,0,0.38)");
          g.addColorStop(0.08, "rgba(0,0,0,0)");
          g.addColorStop(0.94, "rgba(255,210,160,0)");
          g.addColorStop(1, "rgba(255,210,160,0.16)");
          ctx.fillStyle = g;
          ctx.fill();
          ctx.restore();
        }
        inlay(u0 + o, v0, u1 + o, v1, r);
      }
    };
    // dado: one long panel under the window, one under each pier
    panel(0.86, 0.22, 2.04, 0.66, 0.02);
    panel(-0.5, 0.22, 0.5, 0.66, 0.02);
    // the pier: a tall panel with a star under the sconce
    panel(-0.44, 0.92, 0.44, 1.8, 0.05);
    for (const o of [0, PITCH]) {
      const cx = X(o);
      const cy = Y(1.14);
      const R = 0.085 * px;
      for (let layer = 0; layer < 2; layer++) {
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          const r = (i % 2 ? 0.38 : 1) * R * (layer ? 0.62 : 1);
          ctx[i ? "lineTo" : "moveTo"](cx + Math.sin(a) * r, cy - Math.cos(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = data ? (layer ? "rgb(0,70,255)" : "rgb(0,80,0)") : layer ? "#c89a4c" : "#d8c29a";
        ctx.fill();
      }
    }
    // the window's surround: stringing that follows the opening
    const c = PITCH / 2;
    inlay(c - WIN.hw - 0.05, WIN.cy - WIN.hh - 0.05, c + WIN.hw + 0.05, WIN.cy + WIN.hh + 0.05, WIN.r + 0.05);
    // brass lines along the frieze and above the skirting
    for (const v of [0.135, 1.935, 2.125]) {
      ctx.fillStyle = data ? "rgb(0,72,255)" : "#c89a4c";
      ctx.fillRect(0, Y(v) - 0.003 * px, w, 0.006 * px);
    }
  };
  const map = kit.canvasTexture(w, h, paint(false), { anisotropy: 8 });
  const dw = high ? 1024 : 512;
  const data = kit.canvasTexture(dw, Math.round(dw * (h / w)), (ctx) => {
    ctx.scale(dw / w, dw / w);
    paint(true)(ctx);
  }, { srgb: false, anisotropy: 4 });
  return { map, data, burl };
}

/** The barrel ceiling, one bay: ivory lacquer, gilt lines, a medallion round the lamp. */
function texCeiling(kit, high) {
  const w = high ? 1024 : 512;
  const h = w / 2;
  const nz = kit.noise(13);
  const base = pixels(kit, w / 4, h / 4, (x, y, out) => {
    const f = nz.fbm((x / w) * 16, (y / h) * 8, 3, 4);
    const k = 0.9 + (f - 0.5) * 0.16;
    out[0] = 217 * k;
    out[1] = 203 * k;
    out[2] = 173 * k;
  });
  return kit.canvasTexture(w, h, (ctx) => {
    ctx.drawImage(base, 0, 0, w, h);
    const gilt = "rgba(190,146,70,0.95)";
    ctx.strokeStyle = gilt;
    ctx.lineWidth = Math.max(1, w / 400);
    ctx.beginPath();
    ctx.roundRect(w * 0.05, h * 0.17, w * 0.9, h * 0.66, w * 0.03);
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(w * 0.065, h * 0.19, w * 0.87, h * 0.62, w * 0.025);
    ctx.stroke();
    ctx.lineWidth = Math.max(1, w / 260);
    ctx.beginPath();
    ctx.ellipse(w / 2, h / 2, w * 0.12, h * 0.21, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(w / 2 + Math.cos(a) * w * 0.07, h / 2 + Math.sin(a) * h * 0.12);
      ctx.lineTo(w / 2 + Math.cos(a) * w * 0.11, h / 2 + Math.sin(a) * h * 0.19);
      ctx.stroke();
    }
  });
}

/** Narrow polished floorboards along the car (0.92 m square, ten boards). */
function texFloor(kit, S) {
  const r = kit.rng("boards");
  const grain = walnutCanvas(kit, S / 2, S / 2, 37, 0.92);
  return kit.canvasTexture(S, S, (ctx) => {
    ctx.drawImage(grain, 0, 0, S, S);
    const bw = S / 10;
    for (let i = 0; i < 10; i++) {
      const joint = r() * S;
      ctx.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "120,70,40"},${(r() * 0.18).toFixed(3)})`;
      ctx.fillRect(i * bw, 0, bw, S);
      ctx.fillStyle = "rgba(8,4,2,0.8)";
      ctx.fillRect(i * bw, 0, 1.5, S);
      ctx.fillRect(i * bw, joint, bw, 1.5);
    }
  });
}

/** The runner: ink-blue field, a plum border with a gilt line, stepped gold lozenges. */
function texRunner(kit, high) {
  const w = high ? 512 : 256;
  const h = w * 4;
  const nz = kit.noise(41);
  const pile = pixels(kit, w / 2, h / 2, (x, y, out) => {
    const f = nz.fbm((x / w) * 8, (y / h) * 32, 3, 8);
    const k = 0.82 + (f - 0.5) * 0.4;
    out[0] = 24 * k;
    out[1] = 31 * k;
    out[2] = 56 * k;
  });
  return kit.canvasTexture(w, h, (ctx) => {
    ctx.drawImage(pile, 0, 0, w, h);
    const b = w * 0.11;
    ctx.fillStyle = "rgba(78,22,52,0.92)";
    ctx.fillRect(0, 0, b, h);
    ctx.fillRect(w - b, 0, b, h);
    ctx.fillStyle = "rgba(186,146,78,0.85)";
    ctx.fillRect(b - w * 0.012, 0, w * 0.008, h);
    ctx.fillRect(w - b + w * 0.004, 0, w * 0.008, h);
    ctx.fillRect(w * 0.035, 0, w * 0.006, h);
    ctx.fillRect(w - w * 0.041, 0, w * 0.006, h);
    // the field: stepped lozenges, four per tile, with fans between
    const step = h / 8;
    for (let k = 0; k < 8; k++) {
      const cy = (k + 0.5) * step;
      const cx = w / 2;
      const rx = (w - 2 * b) * 0.32;
      const ry = step * 0.34;
      for (const [s, col] of [[1, "rgba(160,124,64,0.78)"], [0.72, "rgba(34,44,74,1)"], [0.5, "rgba(98,40,66,0.85)"], [0.22, "rgba(200,160,90,0.85)"]]) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx, cy - ry * s);
        ctx.lineTo(cx + rx * s * 0.5, cy - ry * s * 0.5);
        ctx.lineTo(cx + rx * s, cy);
        ctx.lineTo(cx + rx * s * 0.5, cy + ry * s * 0.5);
        ctx.lineTo(cx, cy + ry * s);
        ctx.lineTo(cx - rx * s * 0.5, cy + ry * s * 0.5);
        ctx.lineTo(cx - rx * s, cy);
        ctx.lineTo(cx - rx * s * 0.5, cy - ry * s * 0.5);
        ctx.closePath();
        ctx.fill();
      }
    }
  });
}

/** Table linen: a fine weave, the creases of its folding and a hem round the edge. */
function texLinen(kit, S) {
  const nz = kit.noise(53);
  const weave = pixels(kit, S, S, (x, y, out) => {
    const f = nz.noise((x / S) * 128, (y / S) * 128, 128);
    const g = nz.fbm((x / S) * 4, (y / S) * 4, 3, 4);
    const tw = ((x + y) & 1) * 0.015;
    const k = 0.95 + (f - 0.5) * 0.05 + (g - 0.5) * 0.05 - tw;
    out[0] = 240 * k;
    out[1] = 234 * k;
    out[2] = 223 * k;
  });
  return kit.canvasTexture(S, S, (ctx) => {
    ctx.drawImage(weave, 0, 0);
    for (const t of [1 / 3, 2 / 3]) {
      for (const [d, a] of [[-2, 0.05], [0, 0.07], [2, -0.04]]) {
        ctx.fillStyle = a > 0 ? `rgba(120,110,95,${a})` : `rgba(255,255,255,${-a})`;
        ctx.fillRect(t * S + d, 0, 2, S);
        ctx.fillRect(0, t * S + d, S, 2);
      }
    }
    ctx.strokeStyle = "rgba(150,138,118,0.35)";
    ctx.lineWidth = 1.5;
    for (const m of [0.03, 0.045]) ctx.strokeRect(S * m, S * m, S * (1 - 2 * m), S * (1 - 2 * m));
  }, { anisotropy: 8 });
}

// ----------------------------------------------------------------- shaders

const FOG = /* glsl */ `
uniform vec3 uFogColor;
uniform float uFogDensity;
float fogAmount(vec3 world) {
  float d = length(world - cameraPosition) * uFogDensity;
  return 1.0 - exp(-d * d);
}
`;

/**
 * The windows and the world beyond them. Car space: x across (the glass at
 * |x| = 1.47), y up (the snow at -1.62), z along; the scenery slides towards
 * +z. Each lattice i has a spacing (LATTICE) and uOff[i] = (cells travelled,
 * wrapped; fraction). Lattices: 0 poles, 1 fence, 2-5 pines near to far,
 * 6 hills, 7 the snowfield (1 m, and coarser by division), 8 forest density.
 */
function glassMaterial(fog, hq, nRef) {
  return new THREE.ShaderMaterial({
    defines: { HQ: hq ? 1 : 0, NREF: nRef },
    uniforms: {
      uT: { value: 0 },
      uFall: { value: 0 },
      uDetail: { value: 1 },
      uCurve: { value: 0 },
      uOff: { value: LATTICE.map(() => new THREE.Vector2()) },
      uMoon: { value: MOON.clone() },
      uRef: { value: Array.from({ length: nRef }, () => new THREE.Vector4()) },
      uWinLamp: { value: new Array(12).fill(0) },
      uFogColor: { value: fog.color },
      uFogDensity: { value: fog.density },
    },
    vertexShader: /* glsl */ `
attribute vec4 aWin;
attribute vec2 aMeta;
varying vec3 vWorld;
varying vec4 vWin;
varying vec2 vMeta;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vWin = aWin;
  vMeta = aMeta;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
  `,
    fragmentShader: /* glsl */ `
uniform float uT, uFall, uDetail, uCurve;
uniform vec2 uOff[9];
uniform vec3 uMoon;
uniform vec4 uRef[NREF];
uniform float uWinLamp[12];
varying vec3 vWorld;
varying vec4 vWin; // window-local u, v (m), half width, half height
varying vec2 vMeta; // side (-1 left, +1 right), window index
${FOG}

const float YG = -1.62;
const vec3 MOONC = vec3(0.6, 0.71, 1.0);
const vec3 HAZE = vec3(0.03, 0.046, 0.09);
const vec3 WARM = vec3(1.0, 0.6, 0.3);

uint hu(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
float H1(float c, float k) { return float(hu(uint(int(c) + 8388608) + hu(uint(k)))) * 2.3283064e-10; }
float H2(float a, float b, float k) { return float(hu(uint(int(a) + 8388608) + hu(uint(int(b) + 8388608) + hu(uint(k))))) * 2.3283064e-10; }
float N1(vec2 c, float k) { float f = c.y * c.y * (3.0 - 2.0 * c.y); return mix(H1(c.x, k), H1(c.x + 1.0, k), f); }
vec2 up2(vec2 c) { float x = c.y * 2.0; float f = floor(x); return vec2(c.x * 2.0 + f, x - f); }
vec2 down(vec2 c, float k) { float m = mod(c.x, k); return vec2((c.x - m) / k, (m + c.y) / k); }
float F1(vec2 c, float k, int n) {
  float s = 0.0, a = 0.5, w = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= n) break;
    s += a * N1(c, k + float(i) * 13.0);
    w += a;
    a *= 0.5;
    c = up2(c);
  }
  return s / w;
}
float N2(float l, vec2 c, float k) {
  float li = floor(l), lf = l - li;
  float u = lf * lf * (3.0 - 2.0 * lf), v = c.y * c.y * (3.0 - 2.0 * c.y);
  return mix(mix(H2(li, c.x, k), H2(li + 1.0, c.x, k), u), mix(H2(li, c.x + 1.0, k), H2(li + 1.0, c.x + 1.0, k), u), v);
}
// where car-space s falls on lattice i, in world cells: (cell, fraction)
vec2 cellAt(float s, float size, int i) { float x = s / size - uOff[i].y; float f = floor(x); return vec2(f - uOff[i].x, x - f); }
// how much of a box filter of width b at x covers a bar of width w at 0
float bar(float x, float w, float b) { return clamp((min(x + 0.5 * b, 0.5 * w) - max(x - 0.5 * b, -0.5 * w)) / b, 0.0, 1.0); }
float hl(vec2 p) { return float(hu(uint(int(p.x) + 65536) * 1597u + hu(uint(int(p.y) + 65536)))) * 2.3283064e-10; }
float nl(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hl(i), hl(i + vec2(1.0, 0.0)), f.x), mix(hl(i + vec2(0.0, 1.0)), hl(i + vec2(1.0)), f.x), f.y);
}
void over(inout vec3 col, inout float a, vec4 c) { col += (1.0 - a) * c.rgb * c.a; a += (1.0 - a) * c.a; }

// four stands of pines, near to far: distance from the line; lattice spacing, height range, density
const float PD[4] = float[4](15.0, 32.0, 70.0, 190.0);
const vec4 PP[4] = vec4[4](vec4(6.5, 7.0, 15.0, 0.55), vec4(5.0, 8.0, 17.0, 0.75), vec4(4.0, 9.0, 19.0, 0.9), vec4(2.6, 10.0, 21.0, 1.0));
// stand i on its plane: s along the line, h above the snow, fw the pixel's size there
vec4 pines(float s, float h, float fw, int i, float side) {
  float size = PP[i].x, hmin = PP[i].y, hmax = PP[i].z, dens = PP[i].w, k0 = 21.0 + 10.0 * float(i);
  vec2 c = cellAt(s, size, 2 + i);
  float forest = smoothstep(0.4, 0.56, F1(cellAt(s, 90.0, 8), 5.0 + k0, 2));
  float best = 0.0;
  float mb = (i == 0 ? 0.16 : i == 1 ? 0.06 : 0.0) * uDetail;
  vec3 col = vec3(0.0);
  for (int j = -1; j <= 1; j++) {
    float id = c.x + float(j);
    if (H1(id, k0) > dens * (0.08 + 0.92 * forest)) continue;
    float H = mix(hmin, hmax, H1(id, k0 + 1.0)) * (0.7 + 0.45 * forest);
    float dx = (c.y - float(j) - 0.15 - 0.7 * H1(id, k0 + 2.0)) * size;
    float u = h / H;
    if (u < -0.05 || u > 1.0) continue;
    // tiers of drooping boughs, each a little wider or narrower, with ragged tips
    // the boughs droop away from the trunk, so every tier is a shallow chevron
    float tu = u * (8.0 + 6.0 * H1(id, k0 + 3.0)) + H1(id, k0 + 4.0) + 2.2 * abs(dx) / H;
    float tier = fract(tu);
    float w = H * 0.2 * (1.0 - u) * (0.8 + 0.4 * H1(id * 16.0 + floor(tu), k0 + 5.0)) * (0.56 + 0.44 * pow(1.0 - tier, 0.75));
    float fine = nl(vec2(dx * 5.0 + id * 9.1, h * 6.5));
    w *= 0.89 + 0.15 * sin(h * 2.1 + id * 3.1) + 0.26 * fine;
    w = max(w, H * 0.016 * step(u, 0.14));
    float e = w - abs(dx);
    // the near stands go by fast enough to soften along the line
    float fb = fw + mb;
    float cov = smoothstep(-fb, fb, e) * smoothstep(1.0, 0.97, u);
    if (cov <= best) continue;
    best = cov;
    float xn = clamp(dx / max(w, 0.02), -1.0, 1.0);
    // snow loads the top of every bough in clumps; the gap under the bough above stays dark
    float clump = nl(vec2(dx * 1.7 + id * 5.3, h * 2.3 + id * 1.7));
    float snow = smoothstep(0.8, 0.35, tier + 0.8 * (clump - 0.5) + 0.5 * (fine - 0.5)) * step(0.1, u) * (0.5 + 0.5 * smoothstep(0.0, 0.7, abs(xn)));
    float toMoon = 0.5 - 0.5 * xn; // the moon is ahead, so the leading side of every tree takes it
    float rim = smoothstep(min(0.14, fb * 1.5) + 0.03, 0.0, e) / (1.0 + fb * 4.0);
    vec3 needles = vec3(0.004, 0.008, 0.007) * (0.5 + fine);
    if (side > 0.0) col = mix(needles, MOONC * (0.022 + 0.075 * toMoon) * (0.55 + 0.45 * (1.0 - tier)) * (0.7 + 0.6 * fine), snow) + MOONC * 0.02 * rim;
    else col = mix(needles * 0.7, MOONC * 0.028 * (0.6 + 0.8 * fine), snow) + MOONC * 0.2 * rim * (0.35 + 0.65 * u) * (0.35 + 0.65 * toMoon);
  }
  return vec4(col, best);
}

// telegraph poles on the left, a snow fence on the right; the speed smears them
vec4 nearLayer(float s, float y, float fw, float side, float blur) {
  float h = y - YG;
  if (side < 0.0) {
    vec2 c = cellAt(s, 46.0, 0);
    float x = c.y * 46.0;
    float xa = 20.0 + 6.0 * H1(c.x, 11.0);
    float xb = 66.0 + 6.0 * H1(c.x + 1.0, 11.0);
    float xp = -26.0 + 6.0 * H1(c.x - 1.0, 11.0);
    float on = step(H1(c.x, 12.0), 0.94);
    float b = blur + fw;
    float pole = on * bar(x - xa, 0.26, b) * smoothstep(7.4 + fw, 7.4 - fw, h);
    float arm = on * bar(x - xa, 1.8, b) * bar(h - 7.06, 0.12, fw + 0.002);
    float q = x < xa ? (x - xp) / (xa - xp) : (x - xa) / (xb - xa);
    float sag = 4.0 * q * (1.0 - q);
    float wires = 0.0;
    for (int i = 0; i < 3; i++) {
      float hw = 7.12 - float(i) * 0.14 - (1.0 + 0.15 * float(i)) * sag;
      wires = max(wires, clamp(0.014 / max(fw, 0.006), 0.0, 1.0) * smoothstep(fw + 0.007, 0.0, abs(h - hw)));
    }
    vec3 col = vec3(0.009, 0.008, 0.008) + MOONC * 0.05 * bar(x - xa - 0.1, 0.06, b);
    return vec4(col, max(max(pole, arm), wires));
  }
  vec2 c = cellAt(s, 3.0, 1);
  float x = c.y * 3.0;
  float on = smoothstep(0.36, 0.44, F1(cellAt(s, 90.0, 8), 33.0, 2));
  float drift = 0.3 + 0.35 * F1(cellAt(s, 90.0, 8), 37.0, 3);
  float post = bar(x - 1.5, 0.1, blur + fw) * bar(h - 0.7, 1.4, fw + 0.002);
  float rails = max(bar(h - 0.6, 0.07, fw + 0.002), bar(h - 1.08, 0.07, fw + 0.002));
  float cov = on * max(post, rails) * smoothstep(drift - fw, drift + fw, h);
  return vec4(vec3(0.016, 0.014, 0.013) + MOONC * 0.05 * bar(h - 1.405, 0.03, fw + 0.002) * post, cov);
}

vec3 skyCol(vec3 d, float side, float pixA) {
  float el = d.y;
  vec3 c = mix(vec3(0.026, 0.04, 0.085), vec3(0.003, 0.006, 0.016), smoothstep(-0.02, 0.55, el));
  float cm = dot(d, uMoon);
  float g = max(cm, 0.0);
  c += vec3(0.13, 0.17, 0.27) * (0.3 * pow(g, 120.0) + 0.12 * pow(g, 10.0) + 0.04 * g * g);
  // stars, thinning near the horizon and the moon
  float az = atan(d.x, -d.z) + uCurve;
  vec2 sp = vec2(az, asin(clamp(el, -1.0, 1.0))) * 110.0;
  vec2 ci = floor(sp);
  float hs = hl(ci + 17.0);
  if (hs < 0.07) {
    vec2 o = sp - ci - vec2(hl(ci + 3.0), hl(ci + 9.0));
    float r = max(pixA * 110.0 * 0.7, 0.05);
    float mag = 0.25 + 2.4 * pow(hl(ci + 31.0), 10.0);
    float tw = 0.75 + 0.25 * sin(uT * (1.5 + 3.0 * hl(ci + 5.0)) + hs * 90.0);
    c += vec3(0.8, 0.88, 1.0) * mag * tw * exp(-dot(o, o) / (r * r)) * smoothstep(0.03, 0.2, el) * (1.0 - smoothstep(0.75, 0.97, cm));
  }
#if HQ
  // a faint aurora low in the north, on the right
  if (side > 0.0) {
    float a = atan(d.z, d.x);
    float x = a * 3.2 + uT * 0.004;
    float base = 0.09 + 0.035 * nl(vec2(x * 1.3, 3.0));
    float v = el - base;
    float curtain = pow(max(0.5 + 0.5 * sin(x * 9.0 + 3.0 * nl(vec2(x * 2.0, uT * 0.02)) + uT * 0.05), 0.0), 3.0) * (0.4 + 0.6 * nl(vec2(x * 4.0, uT * 0.03)));
    float k = curtain * smoothstep(-0.006, 0.012, v) * exp(-max(v, 0.0) * 9.0);
    c += mix(vec3(0.02, 0.16, 0.085), vec3(0.06, 0.02, 0.1), smoothstep(0.0, 0.22, v)) * k * 0.55;
  }
#endif
  // the moon itself
  float ang = acos(clamp(cm, -1.0, 1.0));
  float R = 0.0165;
  c += vec3(0.55, 0.62, 0.8) * 0.35 * exp(-max(ang - R, 0.0) / 0.005);
  float disc = smoothstep(R + pixA, R - pixA, ang);
  if (disc > 0.0) {
    vec3 e0 = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)));
    vec3 e1 = cross(e0, uMoon);
    vec2 m = vec2(dot(d, e0), dot(d, e1)) / R;
    float limb = sqrt(max(1.0 - dot(m, m), 0.0));
    float maria = nl(m * 2.6 + 7.0) * 0.6 + nl(m * 6.0 + 3.0) * 0.4;
    vec3 mc = vec3(3.3, 3.4, 3.6) * (0.7 + 0.3 * limb) * (1.0 - 0.3 * smoothstep(0.5, 0.68, maria));
    c = mix(c, mc, disc);
  }
  return c;
}

// the lights of a village on the lower slopes, now and then
vec3 village(vec2 c, float h, float fw) {
  if (H1(c.x, 71.0) > 0.17) return vec3(0.0);
  float x = c.y * 300.0;
  if (x < 50.0 || x > 250.0) return vec3(0.0);
  float j = floor(x / 9.0);
  if (H1(c.x * 64.0 + j, 72.0) > 0.6) return vec3(0.0);
  vec2 p = vec2(x - (j + 0.2 + 0.6 * H1(c.x * 64.0 + j, 73.0)) * 9.0, h - (3.0 + 18.0 * pow(H1(c.x * 64.0 + j, 74.0), 2.0)));
  float r = max(fw * 0.8, 0.6);
  float tw = 0.85 + 0.15 * sin(uT * 2.0 + j * 7.0);
  return vec3(2.4, 1.45, 0.6) * tw * exp(-dot(p, p) / (r * r)) * min(1.0, 1.2 / r) + vec3(0.06, 0.035, 0.015) * exp(-length(p) / (r * 5.0));
}

vec4 hills(float s, float h, float fw, float side) {
  vec2 c = cellAt(s, 300.0, 6);
  float prof = side < 0.0 ? 12.0 + 62.0 * F1(c, 61.0, 3) : 24.0 + 120.0 * F1(c, 67.0, 3);
  float cov = smoothstep(-fw, fw, prof - h);
  vec3 col;
  if (side < 0.0) col = vec3(0.01, 0.014, 0.024) + MOONC * 0.22 * smoothstep(fw * 4.0 + 1.0, 0.0, prof - h);
  else {
    float wood = smoothstep(0.52, 0.6, F1(up2(up2(c)), 69.0, 2) + 0.12 * sin(h * 0.09 + c.y * 3.0));
    col = mix(MOONC * 0.08, vec3(0.008, 0.012, 0.016), wood);
  }
  col = mix(col, HAZE, 0.45) + village(c, h, fw);
  return vec4(col, cov);
}

// the snowfield: drifts, shadows of the pines (left) or of the train (right), the windows' warm spill
vec3 ground(vec3 g, float side, float t, float pixA) {
  float l = g.x * side;
  vec2 c1 = cellAt(g.z, 1.0, 7);
  vec2 c4 = down(c1, 4.0);
  vec2 c16 = down(c1, 16.0);
  float fw = t * pixA;
  float sn = 0.52 * N2(l / 16.0, c16, 3.0) + 0.3 * N2(l / 4.0, c4, 5.0) + 0.18 * mix(N2(l / 1.1, c4, 7.0), 0.5, smoothstep(0.15, 0.7, fw));
  float ridge = 1.0 - abs(2.0 * N2(l / 2.5, c4, 9.0) - 1.0);
  float lit = 0.6 + 1.3 * (sn - 0.5) + 0.3 * pow(max(ridge, 0.0), 6.0) * (1.0 - smoothstep(0.3, 1.5, fw)) + 0.6 * pow(max(dot(normalize(g - cameraPosition), uMoon), 0.0), 8.0);
  float sh = 1.0;
  if (side < 0.0) {
    float mL = -uMoon.x;
    int i = l < 14.0 ? 0 : l < 31.0 ? 1 : 2;
    float k = (PD[i] - l) / mL;
    vec4 tr = pines(g.z + k * uMoon.z, k * uMoon.y + 0.2, 0.5 + 0.15 * float(i), i, side);
    sh = 1.0 - 0.88 * tr.a;
  } else {
    float rise = (l - 1.55) * uMoon.y / -uMoon.x;
    sh = smoothstep(4.0, 5.2, rise);
  }
  vec3 col = MOONC * 0.075 * lit * mix(0.15, 1.0, sh) + vec3(0.005, 0.009, 0.022) * (0.8 + 0.4 * sn);
  // now and then a frozen lake between the second and third stands: black ice, wind-swept, the moon's path on it
  if (side < 0.0 && l > 34.0 && l < 68.0) {
    float lk = F1(cellAt(g.z, 90.0, 8), 91.0, 2) - 0.57 - 0.0004 * (l - 51.0) * (l - 51.0) + 0.08 * (sn - 0.5);
    if (lk > 0.0) {
      vec3 r = normalize(g - cameraPosition);
      float gl = max(dot(vec3(r.x, -r.y, r.z), uMoon), 0.0);
      float streak = N2(l / 3.0, c16, 15.0);
      vec3 ice = vec3(0.004, 0.007, 0.016) + MOONC * (0.012 + 0.05 * smoothstep(0.55, 0.8, streak)) * mix(0.3, 1.0, sh);
      ice += vec3(0.75, 0.82, 1.0) * (0.42 * pow(gl, 220.0) + 0.07 * pow(gl, 14.0)) * (0.45 + 0.55 * streak);
      col = mix(col, ice, smoothstep(0.0, 0.02, lk));
    }
  }
  float band = smoothstep(3.0, 4.6, l) * smoothstep(13.0, 6.0, l) * (0.5 + 0.5 * cos(6.2832 * (g.z - 1.45) / 2.9));
  col += WARM * 0.05 * band * (side > 0.0 ? 1.0 : 0.5);
  return mix(col, HAZE, 1.0 - exp(-t / 650.0));
}

vec3 snowfall(vec3 p, vec3 d, float l0, float dl, float pixA) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 3; i++) {
  #if HQ == 0
    if (i > 0) break;
  #endif
    float D = i == 0 ? 0.8 : i == 1 ? 2.0 : 4.5;
    float cs = i == 0 ? 1.0 : i == 1 ? 2.0 : 4.0;
    float t = D / dl;
    float y = p.y + t * d.y + uFall;
    vec2 c = down(cellAt(p.z + t * d.z, 1.0, 7), cs);
    float ch = cs * 0.7;
    float jy = floor(y / ch);
    float fy = y / ch - jy;
    float fw = t * pixA;
    vec2 v = vec2(${(SPEED * 0.02).toFixed(3)}, -0.018);
    for (int j = 0; j < 2; j++) {
      float id = c.x - float(j);
      float k = 61.0 + float(i) * 7.0;
      if (H2(id, jy, k) > (i == 0 ? 0.06 : i == 1 ? 0.12 : 0.2)) continue;
      vec2 q = vec2((c.y + float(j) - H2(id, jy, k + 1.0)) * cs, (fy - H2(id, jy, k + 2.0)) * ch);
      float s = clamp(dot(q + v, v) / dot(v, v), 0.0, 1.0);
      float r = 0.005 + 0.004 * H2(id, jy, k + 3.0);
      float dist = length(q + v - v * s);
      float b = smoothstep(r + fw, r * 0.2, dist) * r / (r + length(v) * 0.45);
      acc += b * mix(WARM * 0.9 + MOONC * 0.3, MOONC * 0.7, float(i) * 0.5) * 2.2;
    }
  }
  return acc;
}

void main() {
  float side = vMeta.x;
  vec3 p = vWorld;
  vec3 d = normalize(p - cameraPosition);
  float pixA = length(fwidth(d)) + 1e-5;
  float l0 = p.x * side;
  float dl = max(d.x * side, 0.015);
  float tg = d.y < -0.0004 ? (YG - p.y) / d.y : 1e7;
  float blur = ${(SPEED * 0.02).toFixed(3)} * uDetail;
  vec3 col = vec3(0.0);
  float a = 0.0;
  bool gnd = false;
  float tl = ((side < 0.0 ? 4.6 : 5.6) - l0) / dl;
  if (tl > tg) gnd = true;
  else over(col, a, nearLayer(p.z + tl * d.z, p.y + tl * d.y, tl * pixA, side, blur));
  for (int i = 0; i < 3 + HQ; i++) {
    if (gnd || a > 0.995) break;
    tl = (PD[i] - l0) / dl;
    if (tl > tg) gnd = true;
    else over(col, a, pines(p.z + tl * d.z, p.y + tl * d.y - YG, tl * pixA, i, side));
  }
  if (a < 0.995) {
    vec3 back;
    float th = (1500.0 - l0) / dl;
    if (gnd || tg < th) back = ground(p + d * tg, side, tg, pixA);
    else {
      back = skyCol(d, side, pixA);
      vec4 hh = hills(p.z + th * d.z, p.y + th * d.y - YG, th * pixA, side);
      back = mix(back, hh.rgb, hh.a);
    }
    col += (1.0 - a) * back;
  }
  col += snowfall(p, d, l0, dl, pixA) * uDetail;

  // the car's own lamps, faintly, in the glass
  float cosI = max(abs(d.x), 0.02);
  float F = 0.045 + 0.955 * pow(max(1.0 - cosI, 0.0), 5.0);
  vec3 refl = vec3(0.05, 0.03, 0.017) * smoothstep(0.4, 1.6, p.y);
  float gx = side * ${GX.toFixed(3)};
  for (int i = 0; i < NREF; i++) {
    vec4 r = uRef[i];
    if (r.w <= 0.0) continue;
    vec3 e = vec3(2.0 * gx - r.x, r.y, r.z) - cameraPosition;
    float ed = dot(e, d);
    if (ed <= 0.0) continue;
    vec3 off = e - d * ed;
    if (i < 9) {
      // a table lamp: the shade's own outline with its pleats, brighter towards its hem, in a soft halo
      float ox = length(off.xz);
      float wS = 0.104 - 0.284 * off.y;
      float m = smoothstep(wS + 0.016, wS - 0.016, ox) * smoothstep(0.104, 0.07, abs(off.y + 0.014));
      refl += vec3(1.0, 0.52, 0.2) * r.w * (m * (1.5 - 6.0 * off.y) * (1.0 - 0.45 * ox / max(wS, 0.05)) * (0.84 + 0.16 * cos(ox * 300.0)) + 0.3 * exp(-dot(off, off) / 0.04));
    } else {
      float rad = i < 15 ? 0.13 : 0.05;
      refl += vec3(1.0, 0.64, 0.34) * r.w * exp(-dot(off, off) / (rad * rad));
    }
  }
  col = col * (1.0 - F) + refl * F;

  // frost creeping in from the corners, lit by the moon and the lamp beside it
  vec2 uv = vWin.xy;
  vec2 hw = vWin.zw;
  vec2 q = abs(uv) - hw + ${WIN.r.toFixed(3)};
  float edge = -(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${WIN.r.toFixed(3)});
  float corner = (1.0 - smoothstep(0.0, 0.55, hw.x - abs(uv.x))) * (1.0 - smoothstep(0.0, 0.42, hw.y - abs(uv.y)));
  float seed = vMeta.y * 7.31;
  float grow = 0.8 + 0.2 * sin(uT * 0.011 + seed);
  float reach = (0.02 + 0.2 * corner * corner) * grow;
  vec2 fp = uv * 24.0 + seed;
  float n1 = nl(fp);
  float n2 = nl(fp * 2.3 + 5.0);
  float fern = 1.0 - abs(2.0 * nl(fp * 1.9 + vec2(n1 * 3.0, n2 * 3.0)) - 1.0);
  float frost = smoothstep(reach, reach * 0.3, edge + (n1 - 0.5) * 0.06 + (n2 - 0.5) * 0.03);
  float fa = clamp(frost * (0.3 + 0.7 * fern * fern) * (0.75 + 0.25 * nl(fp * 4.7)), 0.0, 1.0);
  vec2 lp = uv - vec2(0.0, ${(LAMP.bulb - WIN.cy).toFixed(3)});
  float lampK = uWinLamp[int(vMeta.y + 0.5)] * 0.55 / (dot(lp, lp) * 6.0 + 0.25);
  vec3 frostCol = vec3(0.07, 0.09, 0.13) + MOONC * (side < 0.0 ? 0.12 : 0.07) + WARM * lampK;
  col = mix(col, frostCol, fa * 0.92);
  float mist = smoothstep(0.12, 0.0, uv.y + hw.y) * 0.35;
  col = mix(col, frostCol * 0.8, mist);

  col = mix(col, uFogColor, fogAmount(vWorld));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
  `,
  });
}

// The car's own small lights, added inside the materials that need them: the
// table lamps as real direct light (diffuse and specular, the silk shade
// open below and above, the table top hiding the lamp from what is under it)
// and the fixed fittings (ceiling bowls, sconces, the bar's shelf lights) as
// diffuse light. Real lights stay few; these cost a short loop per pixel.
const NL = 9;
const NG = 21;
const LIGHT_PARS = /* glsl */ `
varying vec3 vLampW;
uniform vec4 uLampP[${NL}];
uniform vec4 uLampO[${NL}];
uniform vec4 uGlowP[${NG}];
uniform vec3 uLampC;
uniform vec3 uGlowC;
`;
function lightLoop(lamps, glows) {
  return /* glsl */ `
{
  vec3 wN = normalize((vec4(geometryNormal, 0.0) * viewMatrix).xyz);
  ${lamps ? `
    for (int i = 0; i < ${NL}; i++) {
      vec4 Lp = uLampP[i];
      if (Lp.w < 0.003) continue;
      vec3 lv = Lp.xyz - vLampW;
      float d2 = dot(lv, lv);
      if (d2 > 7.5) continue;
      vec3 ld = lv * inversesqrt(d2);
      float vy = -ld.y;
      float k = mix(0.2, 1.0, smoothstep(-0.46, -0.6, vy)) + 0.55 * smoothstep(0.68, 0.8, vy);
      float topY = Lp.y - 0.31;
      if (vLampW.y < topY - 0.003) {
        vec4 o = uLampO[i];
        vec2 c = Lp.xz + (vLampW.xz - Lp.xz) * ((Lp.y - topY) / (Lp.y - vLampW.y));
        vec2 e = abs(c - o.xy) - o.zw;
        k *= smoothstep(-0.015, 0.03, max(e.x, e.y));
      }
      directLight.direction = normalize((viewMatrix * vec4(ld, 0.0)).xyz);
      directLight.color = uLampC * (Lp.w * k / (d2 + 0.06)) * (1.0 - smoothstep(4.0, 7.5, d2));
      directLight.visible = true;
      RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    }` : ""}
    ${glows ? `
    for (int i = 0; i < ${NG}; i++) {
      vec4 G = uGlowP[i];
      vec3 lv = G.xyz - vLampW;
      float d2 = dot(lv, lv);
      if (d2 > 9.0) continue;
      vec3 ld = lv * inversesqrt(d2);
      float vy = -ld.y;
      float k = G.w < 0.5 ? 0.85 * smoothstep(0.25, -0.35, vy) + 0.3 * smoothstep(0.0, 0.5, vy) : G.w < 1.5 ? 0.34 * (0.3 + 0.7 * smoothstep(-0.1, 0.6, vy)) : 0.5;
      irradiance += uGlowC * (k * max(dot(wN, ld), 0.0) / (d2 + 0.04)) * (1.0 - smoothstep(4.0, 9.0, d2));
    }` : ""}
  }`;
}
function patchLights(mat, U, lamps = true, glows = true) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vLampW;").replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      vec4 lampW = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        lampW = instanceMatrix * lampW;
      #endif
      vLampW = (modelMatrix * lampW).xyz;`,
    );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${LIGHT_PARS}`)
      .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>\n${lightLoop(lamps, glows)}`);
  };
  mat.customProgramCacheKey = () => `train-lights-${lamps ? 1 : 0}${glows ? 1 : 0}`;
  return mat;
}

/** Opal bowls, frosted tulips, shelf lights and the radio dial: emissive, per-vertex colour. */
function glowMaterial(fog) {
  return new THREE.ShaderMaterial({
    uniforms: { uFogColor: { value: fog.color }, uFogDensity: { value: fog.density } },
    vertexShader: /* glsl */ `
attribute vec3 aGlow;
varying vec3 vG;
varying vec3 vN;
varying vec3 vWorld;
void main() {
  vG = aGlow;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
  `,
    fragmentShader: /* glsl */ `
varying vec3 vG;
varying vec3 vN;
varying vec3 vWorld;
${FOG}
void main() {
  float f = abs(dot(normalize(vN), normalize(cameraPosition - vWorld)));
  gl_FragColor = vec4(mix(vG * (0.55 + 0.45 * f), uFogColor, fogAmount(vWorld)), 1.0);
  #include <colorspace_fragment>
}
  `,
  });
}

/** Pleated silk shades: lit from inside per instance (aK), the bulb seen through the openings. */
function shadeMaterial(fog) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSilk: { value: new THREE.Color().setRGB(1.05, 0.48, 0.16) },
      uInner: { value: new THREE.Color().setRGB(1.8, 1.05, 0.48) },
      uOff: { value: new THREE.Color().setRGB(0.05, 0.036, 0.026) },
      uFogColor: { value: fog.color },
      uFogDensity: { value: fog.density },
    },
    vertexShader: /* glsl */ `
attribute float aK;
attribute vec3 aShade;
varying float vK;
varying vec3 vS;
varying vec3 vN;
varying vec3 vWorld;
void main() {
  vK = aK;
  vS = aShade;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
  `,
    fragmentShader: /* glsl */ `
uniform vec3 uSilk, uInner, uOff;
varying float vK;
varying vec3 vS;
varying vec3 vN;
varying vec3 vWorld;
${FOG}
void main() {
  float f = abs(dot(normalize(vN), normalize(cameraPosition - vWorld)));
  vec3 lit;
  if (vS.z > 0.5) lit = vec3(3.0, 2.2, 1.35);
  else if (gl_FrontFacing) lit = uSilk * (0.62 + 0.38 * f) * (0.7 + 0.3 * vS.x) * (0.8 + 0.35 * vS.y);
  else lit = uInner * (0.75 + 0.25 * vS.y);
  vec3 c = mix(uOff * (0.6 + 0.4 * f) * (0.8 + 0.2 * vS.x), lit, vK);
  gl_FragColor = vec4(mix(c, uFogColor, fogAmount(vWorld)), 1.0);
  #include <colorspace_fragment>
}
  `,
    side: THREE.DoubleSide,
  });
}

/** Quads for the steam: one per source [x, y, z, width, height], each with its foot (aC) and a seed. */
function steamGeometry(list) {
  const parts = list.map(([x, y, z, w, h], i) => {
    const g = new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0).toNonIndexed();
    g.deleteAttribute("normal");
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) c.set([x, y, z, i * 3.7], k * 4);
    g.setAttribute("aC", new THREE.BufferAttribute(c, 4));
    return g;
  });
  return mergeGeometries(parts);
}

/** Steam from the samovar, the tea glasses and the cup on the bar: soft wisps on quads that turn to the camera. */
function steamMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 } },
    vertexShader: /* glsl */ `
attribute vec4 aC;
varying vec2 vUv;
varying float vSeed;
void main() {
  vUv = uv;
  vSeed = aC.w;
  vec3 c = (modelMatrix * vec4(aC.xyz, 1.0)).xyz;
  vec3 to = cameraPosition - c;
  to.y = 0.0;
  to = normalize(to + vec3(1e-4, 0.0, 0.0));
  vec3 p = c + vec3(to.z, 0.0, -to.x) * position.x + vec3(0.0, position.y, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
  `,
    fragmentShader: /* glsl */ `
uniform float uT;
varying vec2 vUv;
varying float vSeed;
float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float n1(float x) { float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
void main() {
  float y = vUv.y;
  float k = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i) + vSeed;
    float x = vUv.x - 0.5 + 0.22 * (n1(y * 3.0 - uT * 0.8 + fi * 7.0) - 0.5) * y * 2.0 + 0.05 * sin(y * 8.0 - uT * 1.7 + fi * 2.0);
    float w = 0.03 + 0.1 * y;
    k += exp(-x * x / (w * w)) * (0.4 + 0.6 * n1(y * 4.0 - uT * 1.3 + fi * 13.0));
  }
  k *= smoothstep(0.0, 0.1, y) * (1.0 - smoothstep(0.4, 1.0, y));
  gl_FragColor = vec4(vec3(0.95, 0.88, 0.8) * k * 0.06, 1.0);
  #include <colorspace_fragment>
}
  `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

/** Darkening decals that seat furniture on the floor (instanced, aK = strength). */
function contactMaterial() {
  return new THREE.ShaderMaterial({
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
varying vec2 vUv;
varying float vK;
void main() {
  vec2 q = abs(vUv * 2.0 - 1.0);
  float k = (1.0 - smoothstep(0.3, 1.0, q.x)) * (1.0 - smoothstep(0.3, 1.0, q.y));
  gl_FragColor = vec4(vec3(1.0 - vK * k), 1.0);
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

// ------------------------------------------------------------ architecture

/** The panelled side walls: one module per window, a plain bay at each end. */
function buildWalls(bins) {
  const parts = [];
  const hole = () => new THREE.Path(v2s(roundRect(0, WIN.cy, WIN.hw, WIN.hh, WIN.r, 6)));
  for (const side of [-1, 1]) {
    for (const zc of MODS) {
      const s = new THREE.Shape(v2s([[-PITCH / 2, 0], [PITCH / 2, 0], [PITCH / 2, CORNICE], [-PITCH / 2, CORNICE]]));
      s.holes.push(hole());
      const g = new THREE.ShapeGeometry(s, 6);
      const p = g.attributes.position;
      const uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + PITCH / 2) / PITCH, p.getY(i) / CORNICE);
      g.applyMatrix4(wallM(side, zc));
      parts.push(g);
      reveal(bins, side, zc);
      // the brass frame round the opening
      const ring = new THREE.Shape(v2s(roundRect(0, WIN.cy, WIN.hw + 0.038, WIN.hh + 0.038, WIN.r + 0.038, 6)));
      ring.holes.push(hole());
      bins.brass.add(new THREE.ExtrudeGeometry(ring, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 4 }), wallM(side, zc, 0, 0, 0.002));
    }
    for (const zc of [L - 0.65, -L + 0.65]) {
      const g = new THREE.PlaneGeometry(1.3, CORNICE);
      const p = g.attributes.position;
      const uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / PITCH, (p.getY(i) + CORNICE / 2) / CORNICE);
      g.translate(0, CORNICE / 2, 0);
      g.applyMatrix4(wallM(side, zc));
      parts.push(g);
    }
  }
  for (const g of parts) {
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.fill(carAO(g.attributes.position.getX(i), g.attributes.position.getY(i), g.attributes.position.getZ(i)), i * 3, i * 3 + 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    if (g.index) parts[parts.indexOf(g)] = g.toNonIndexed();
  }
  return mergeGeometries(parts);
}

/** The window's reveal: walnut from the wall face back to the glass. */
function reveal(bins, side, zc) {
  const pts = roundRect(0, WIN.cy, WIN.hw, WIN.hh, WIN.r, 6);
  const dep = GX - W + 0.012;
  const pos = [];
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    pos.push(x0, y0, 0, x1, y1, 0, x1, y1, -dep, x0, y0, 0, x1, y1, -dep, x0, y0, -dep);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  bins.trim.add(g, wallM(side, zc), "auto", 0.75);
}

/** Skirting, dado rail (the sill), cornice and a brass bead, both walls, end to end. */
function buildMouldings(bins) {
  const skirt = [[0, 0], [0.024, 0], [0.024, 0.1], [0.014, 0.112], [0.014, 0.122], [0, 0.13]];
  const dado = [[0, 0.735], [0.02, 0.742], [0.026, 0.76], [0.02, 0.772], [0.045, 0.782], [0.045, 0.8], [0, 0.802]];
  const cornice = [[0, 2.04], [0.016, 2.05], [0.016, 2.08], [0.034, 2.1], [0.05, 2.13], [0.072, 2.16], [0.08, 2.185], [0, 2.19]];
  for (const side of [-1, 1]) {
    for (const prof of [skirt, dado, cornice]) bins.trim.add(sweep(prof, 2 * L), wallM(side, 0, -L), "auto", 0.9);
    bins.brass.cyl(0.006, 0.006, 2 * L, 6, M(side * (W - 0.02), 2.07, 0, 0, Math.PI / 2));
  }
  // the end walls get the same skirting and cornice
  // (a right-handed frame: local X along the wall, Z into the car; the door end skips the doorway)
  for (const z of [-L, L]) {
    const s = z < 0 ? 1 : -1;
    const runs = z < 0 ? [[skirt, -W, 2 * W]] : [[skirt, -W, W - DOOR.hw - 0.07], [skirt, DOOR.hw + 0.07, W - DOOR.hw - 0.07]];
    for (const [prof, x0, len] of [...runs, [cornice, -W, 2 * W]]) {
      const g = sweep(prof, len);
      g.applyMatrix4(new THREE.Matrix4().makeBasis(V3(s, 0, 0), V3(0, 1, 0), V3(0, 0, s)).setPosition(s * x0, 0, z));
      bins.trim.add(g, null, "auto", 0.9);
    }
  }
}

/** The barrel ceiling (its own lacquered material) and the walnut ribs between bays. */
function buildCeiling(bins) {
  const N = 28;
  const rise = CROWN - CORNICE;
  const pts = [];
  let arc = 0;
  for (let i = 0; i <= N; i++) {
    const th = (i / N) * Math.PI;
    const x = W * Math.cos(th);
    const y = CORNICE + rise * Math.sin(th);
    if (i) arc += Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]);
    const nx = -Math.cos(th) / W;
    const ny = -Math.sin(th) / rise;
    const nl = Math.hypot(nx, ny);
    pts.push([x, y, arc, nx / nl, ny / nl]);
  }
  const pos = [];
  const nor = [];
  const uv = [];
  const col = [];
  const vert = (z, p) => {
    pos.push(p[0], p[1], z);
    nor.push(p[3], p[4], 0);
    uv.push((z - 1.45) / PITCH + 0.5, p[2] / arc);
    const k = mix(0.72, 1, smooth(CORNICE, CORNICE + 0.12, p[1]));
    col.push(k, k, k);
  };
  for (let i = 0; i < N; i++) {
    const A = pts[i];
    const B = pts[i + 1];
    vert(-L, A); vert(L, A); vert(L, B);
    vert(-L, A); vert(L, B); vert(-L, B);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  // walnut ribs at the bay boundaries
  const arc3 = new THREE.CatmullRomCurve3(pts.map(([x, y]) => V3(x, y, 0)));
  for (let k = -3; k <= 3; k++) bins.trim.add(new THREE.TubeGeometry(arc3, 40, 0.034, 6), M(0, 0, k * PITCH), "auto", 0.85);
  return g;
}

/** The end walls: the vestibule door with its little window at +Z, a plain wall behind the bar at -Z. */
function buildEnds(bins, glows) {
  const shape = (door) => {
    const s = new THREE.Shape();
    s.moveTo(-W, 0);
    if (door) {
      s.lineTo(-DOOR.hw, 0);
      s.lineTo(-DOOR.hw, DOOR.h);
      s.lineTo(DOOR.hw, DOOR.h);
      s.lineTo(DOOR.hw, 0);
    }
    s.lineTo(W, 0);
    s.lineTo(W, CORNICE);
    for (let i = 1; i < 24; i++) {
      const th = (i / 24) * Math.PI;
      s.lineTo(W * Math.cos(th), CORNICE + (CROWN - CORNICE) * Math.sin(th));
    }
    s.lineTo(-W, CORNICE);
    s.lineTo(-W, 0);
    return s;
  };
  bins.trim.add(new THREE.ShapeGeometry(shape(false), 8), M(0, 0, -L), "auto", 1);
  bins.trim.add(new THREE.ShapeGeometry(shape(true), 8), M(0, 0, L, Math.PI), "auto", 1);
  // burl panels either side of the door and over it
  for (const s of [-1, 1]) panel(bins, 0.7, 1.55, M(s * 0.92, 1.12, L - 0.006, Math.PI));
  // architrave
  for (const s of [-1, 1]) bins.trim.box(0.07, DOOR.h + 0.07, 0.04, M(s * (DOOR.hw + 0.035), (DOOR.h + 0.07) / 2, L - 0.02));
  bins.trim.box(2 * DOOR.hw + 0.14, 0.07, 0.04, M(0, DOOR.h + 0.035, L - 0.02));
  // the door: walnut, two burl panels, a brass kick plate and handle, the little window
  bins.trim.box(2 * DOOR.hw, DOOR.h, 0.045, M(0, DOOR.h / 2, L + 0.02));
  panel(bins, 0.58, 0.72, M(0, 0.56, L - 0.004, Math.PI));
  bins.brass.box(0.72, 0.2, 0.006, M(0, 0.11, L - 0.003));
  bins.brass.box(0.03, 0.18, 0.03, M(-0.3, 1.02, L - 0.03));
  bins.brass.cyl(0.012, 0.012, 0.13, 8, M(-0.3, 1.02, L - 0.05, 0, 0, Math.PI / 2));
  const win = roundRect(0, 1.55, 0.16, 0.23, 0.06, 4);
  const ring = new THREE.Shape(v2s(roundRect(0, 1.55, 0.19, 0.26, 0.08, 4)));
  ring.holes.push(new THREE.Path(v2s(win)));
  bins.brass.add(new THREE.ExtrudeGeometry(ring, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 4 }), M(0, 0, L - 0.01, Math.PI));
  // the lit gangway beyond, and a sconce either side of the door
  glowGeo(glows, new THREE.ShapeGeometry(new THREE.Shape(v2s(win)), 4), M(0, 0, L - 0.004, Math.PI), [0.5, 0.29, 0.12], (x, y) => 0.5 + 0.5 * smooth(1.35, 1.75, y));
  for (const s of [-1, 1]) sconce(bins, glows, M(s * 0.92, 0, L, Math.PI));
}

/** A burl panel in a brass frame on a wall (`m` faces the panel's +Z into the car). */
function panel(bins, w, h, m) {
  bins.burl.box(w, h, 0.008, m);
  const t = 0.012;
  bins.brass.box(w + t, t, 0.012, mul(m, M(0, h / 2, 0)));
  bins.brass.box(w + t, t, 0.012, mul(m, M(0, -h / 2, 0)));
  bins.brass.box(t, h, 0.012, mul(m, M(w / 2, 0, 0)));
  bins.brass.box(t, h, 0.012, mul(m, M(-w / 2, 0, 0)));
}

/** Window glass for every module: window-local coordinates and side for the shader. */
function buildGlass() {
  const parts = [];
  let idx = 0;
  for (const side of [-1, 1])
    for (const zc of MODS) {
      const g = new THREE.ShapeGeometry(new THREE.Shape(v2s(roundRect(0, WIN.cy, WIN.hw + 0.02, WIN.hh + 0.02, WIN.r + 0.02, 6))), 6);
      const p = g.attributes.position;
      const aw = new Float32Array(p.count * 4);
      const am = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) {
        aw.set([p.getX(i), p.getY(i) - WIN.cy, WIN.hw, WIN.hh], i * 4);
        am.set([side, idx], i * 2);
      }
      g.setAttribute("aWin", new THREE.BufferAttribute(aw, 4));
      g.setAttribute("aMeta", new THREE.BufferAttribute(am, 2));
      g.deleteAttribute("uv");
      g.deleteAttribute("normal");
      g.applyMatrix4(wallM(side, zc, 0, 0, W - GX));
      parts.push(g.index ? g.toNonIndexed() : g);
      idx++;
    }
  return mergeGeometries(parts);
}

/** Tied-back velvet curtains on the piers either side of each window, on a brass rod. */
function buildCurtains(bins) {
  for (const side of [-1, 1])
    for (const zc of MODS) {
      const wm = wallM(side, zc);
      for (const e of [-1, 1]) {
        const rows = 14;
        const cols = 9;
        const pos = [];
        const at = (r, c) => {
          const v = r / rows;
          const y = mix(0.84, 1.93, v);
          const tie = 1.24;
          const width = y > tie ? mix(0.1, 0.26, smooth(tie, 1.93, y)) : mix(0.1, 0.2, smooth(tie, 0.84, y));
          const k = c / cols;
          const u = e * (WIN.hw - 0.03 + k * width);
          const fold = Math.sin(k * Math.PI * 5 + e) * 0.028 * (width / 0.26) + 0.045;
          return V3(u, y, fold).applyMatrix4(wm).toArray();
        };
        for (let r = 0; r < rows; r++)
          for (let c = 0; c < cols; c++) {
            const a = at(r, c);
            const b = at(r, c + 1);
            const cc = at(r + 1, c + 1);
            const d = at(r + 1, c);
            if (e > 0) pos.push(...a, ...b, ...cc, ...a, ...cc, ...d);
            else pos.push(...a, ...cc, ...b, ...a, ...d, ...cc);
          }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        g.computeVertexNormals();
        bins.velvet.add(g, null, "auto", (x, y) => mix(0.55, 1, smooth(0.84, 1.3, y)));
        // the holdback
        bins.brass.cyl(0.018, 0.018, 0.03, 10, mul(wallM(side, zc, e * (WIN.hw + 0.1), 1.24, 0.03), M(0, 0, 0, 0, Math.PI / 2)));
      }
      bins.brass.cyl(0.008, 0.008, 2 * WIN.hw + 0.5, 6, mul(wallM(side, zc, 0, 1.935, 0.045), M(0, 0, 0, 0, 0, Math.PI / 2)));
    }
}

/** Brass luggage racks over every window, with cases, hatboxes and a rolled rug on them. */
function buildRacks(bins, rng) {
  for (const side of [-1, 1]) {
    const x = (o) => side * (W - o);
    for (const [r, o, y] of [[0.011, 0.31, 1.995], [0.0065, 0.25, 1.975], [0.0065, 0.19, 1.975], [0.0065, 0.13, 1.975], [0.0065, 0.07, 1.975], [0.009, 0.02, 1.99]])
      bins.brass.cyl(r, r, 2 * L - 2.6, 6, M(x(o), y, 0, 0, Math.PI / 2));
    for (let k = 0; k <= 12; k++) {
      const z = -8.7 + k * 1.45;
      bins.brass.box(0.3, 0.012, 0.012, M(x(0.155), 1.965, z));
      bins.brass.add(new THREE.TorusGeometry(0.13, 0.0065, 5, 8, Math.PI / 2), M(x(0.13), 1.835, z, side < 0 ? Math.PI : 0));
      bins.brass.cyl(0.022, 0.022, 0.012, 10, M(x(0.006), 1.86, z, 0, 0, Math.PI / 2));
    }
    // luggage
    let cases = side < 0 ? 0 : 1;
    let z = -8.5;
    while (z < 8.4) {
      const kind = rng();
      if (kind < 0.4) {
        z += 0.3 + rng() * 0.9;
        continue;
      }
      const tint = [[0.34, 0.19, 0.09], [0.26, 0.08, 0.06], [0.16, 0.1, 0.06], [0.12, 0.15, 0.13], [0.38, 0.3, 0.2]][Math.floor(rng() * 5)];
      if (kind < 0.78) {
        const len = 0.45 + rng() * 0.25;
        const dep = 0.28 + rng() * 0.08;
        const h = 0.13 + rng() * 0.07;
        const cz = z + len / 2;
        const yaw = (rng() - 0.5) * 0.08;
        const m = M(x(0.04 + dep / 2), 1.995 + h / 2, cz, yaw);
        bins.leather.rbox(dep, h, len, 0.02, m, tint);
        for (const s of [-0.27, 0.27]) bins.leather.box(dep + 0.008, h + 0.008, 0.028, mul(m, M(0, 0, s * len)), tint.map((c) => c * 0.45));
        for (const s of [-0.2, 0.2]) bins.brass.box(0.012, 0.022, 0.035, mul(m, M(-side * (dep / 2 + 0.004), h * 0.15, s * len)));
        // a leather handle on the side that faces the aisle, and on every other case a tag on a string
        bins.leather.add(new THREE.TorusGeometry(0.045, 0.006, 5, 10, Math.PI), mul(m, M(-side * (dep / 2 + 0.008), h * 0.2, 0, Math.PI / 2, 0, Math.PI)), "auto", tint.map((c) => c * 0.4));
        if (cases++ % 2 === 0) bins.paper.add(sheetGeo(new THREE.PlaneGeometry(0.06, 0.06), SHEET[cases % 4 === 1 ? "tagA" : "tagB"]), mul(m, M(-side * (dep / 2 + 0.006), h * 0.2 - 0.05, 0.06, -side * Math.PI / 2, 0, 0.12)), "keep", 0.85);
        z += len + 0.04;
      } else {
        const r = 0.13 + rng() * 0.04;
        const h = 0.17 + rng() * 0.06;
        const box = [[0.44, 0.37, 0.27], [0.17, 0.23, 0.19], [0.32, 0.13, 0.1]][Math.floor(rng() * 3)];
        bins.leather.cyl(r, r, h, 20, M(x(0.04 + r), 1.995 + h / 2, z + r), box);
        bins.leather.cyl(r + 0.004, r + 0.004, 0.03, 20, M(x(0.04 + r), 1.995 + h - 0.015, z + r), box.map((c) => c * 0.6));
        z += 2 * r + 0.05;
      }
    }
  }
}

/** Ceiling bowls, wall sconces (brass to the bin, glass to the glow parts). */
function buildFittings(bins, glows) {
  for (const z of MODS) {
    const y = CROWN - 0.02;
    bins.brass.cyl(0.07, 0.07, 0.025, 20, M(0, y, z));
    bins.brass.add(new THREE.TorusGeometry(0.17, 0.009, 6, 36), M(0, y - 0.045, z, 0, Math.PI / 2));
    bins.brass.cyl(0.006, 0.006, 0.04, 6, M(0, y - 0.025, z));
    bins.brass.add(new THREE.SphereGeometry(0.013, 10, 8), M(0, y - 0.14, z));
    const g = new THREE.SphereGeometry(0.17, 28, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.55, 1);
    glowGeo(glows, g, M(0, y - 0.045, z), [1.05, 0.7, 0.38], (gx, gy) => 0.7 + 0.3 * smooth(y - 0.05, y - 0.13, gy));
  }
  // sconces on the piers between the windows
  for (const side of [-1, 1]) for (const z of PIERS) sconce(bins, glows, wallM(side, z));
}

/** A wall sconce: brass rose and arm, a frosted tulip opening upwards (`base`: the wall frame, y = floor). */
function sconce(bins, glows, base) {
  bins.brass.add(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 16), mul(base, M(0, 1.5, 0.006, 0, Math.PI / 2)));
  bins.brass.add(new THREE.TorusGeometry(0.1, 0.007, 6, 10, Math.PI / 2), mul(base, M(0, 1.6, 0, Math.PI / 2, 0, Math.PI)));
  bins.brass.cyl(0.016, 0.012, 0.03, 10, mul(base, M(0, 1.585, 0.1)));
  const tulip = [[0.012, 0], [0.03, 0.02], [0.05, 0.07], [0.066, 0.115], [0.068, 0.12]].map(([r, h]) => new THREE.Vector2(r, h));
  glowGeo(glows, new THREE.LatheGeometry(tulip, 18), mul(base, M(0, 1.6, 0.1)), [1.0, 0.55, 0.24], (gx, gy) => 0.75 + 0.25 * smooth(1.6, 1.72, gy));
}

/** A part of the one glow mesh: an emissive colour per vertex (aGlow), shaded by `ao(x, y, z)` (world). */
function glowGeo(glows, geo, m, colour, ao) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  g.applyMatrix4(m);
  const p = g.attributes.position;
  const a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = ao ? ao(p.getX(i), p.getY(i), p.getZ(i)) : 1;
    a.set([colour[0] * k, colour[1] * k, colour[2] * k], i * 3);
  }
  g.setAttribute("aGlow", new THREE.BufferAttribute(a, 3));
  glows.push(g);
}

/** Tables: linen with folded edges over a walnut top on a brass pedestal. */
function buildTables(bins) {
  const parts = [];
  for (const side of [-1, 1])
    for (const zb of BAYS) {
      parts.push(linen(side, zb));
      bins.brass.cyl(0.028, 0.034, TOP - 0.07, 12, M(side * 1.02, (TOP - 0.07) / 2, zb));
      bins.brass.cyl(0.13, 0.16, 0.024, 28, M(side * 1.02, 0.012, zb));
      bins.trim.box(0.74, 0.03, 0.9, M(side * 1.025, TOP - 0.022, zb));
    }
  return mergeGeometries(parts);
}

function linen(side, zb) {
  const xa = CLOTH.x0;
  const xw = W;
  const hz = CLOTH.hz;
  const rc = 0.05;
  const pos = [];
  const uv = [];
  const quad = (a, b, c, d, ua, ub, uc, ud) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    uv.push(...ua, ...ub, ...uc, ...ua, ...uc, ...ud);
  };
  // the top
  const T = (x, z) => [side * x, TOP, z];
  const tu = (x, z) => [(x - xa) / (xw - xa), (z - zb + hz) / (2 * hz)];
  quad(T(xa, zb - hz), T(xw, zb - hz), T(xw, zb + hz), T(xa, zb + hz), tu(xa, zb - hz), tu(xw, zb - hz), tu(xw, zb + hz), tu(xa, zb + hz));
  // the drop: from the wall at +z, round the aisle edge, back to the wall at -z
  const path = [];
  for (let i = 0; i <= 8; i++) path.push([mix(xw, xa + rc, i / 8), zb + hz, 0, 1, 0.065]);
  for (let i = 1; i <= 5; i++) {
    const a = (i / 5) * (Math.PI / 2);
    path.push([xa + rc - rc * Math.sin(a), zb + hz - rc + rc * Math.cos(a), -Math.sin(a), Math.cos(a), mix(0.065, 0.12, i / 5)]);
  }
  for (let i = 1; i < 22; i++) path.push([xa, mix(zb + hz - rc, zb - hz + rc, i / 22), -1, 0, 0.12]);
  for (let i = 0; i <= 5; i++) {
    const a = (i / 5) * (Math.PI / 2);
    path.push([xa + rc - rc * Math.cos(a), zb - hz + rc - rc * Math.sin(a), -Math.cos(a), -Math.sin(a), mix(0.12, 0.065, i / 5)]);
  }
  for (let i = 1; i <= 8; i++) path.push([mix(xa + rc, xw, i / 8), zb - hz, 0, -1, 0.065]);
  let arc = 0;
  const rows = [[0, 0], [0.005, 0.006], [0.5, 0.5], [1, 1]]; // [fraction of the drop, fraction of the flare]
  const ring = path.map(([x, z, nx, nz, drop], i) => {
    if (i) arc += Math.hypot(x - path[i - 1][0], z - path[i - 1][1]);
    const fold = 0.004 + 0.006 * Math.sin(arc * 31 + zb * 3) * (drop / 0.12);
    return rows.map(([f, g]) => {
      const out = f === 0 ? 0 : 0.004 + g * fold;
      return { p: [side * (x + nx * out), TOP - (f === 0 ? 0 : f === 0.005 ? 0.006 : f * drop), z + nz * out], u: [arc, f] };
    });
  });
  for (let i = 0; i < ring.length - 1; i++)
    for (let r = 0; r < rows.length - 1; r++) {
      const a = ring[i][r];
      const b = ring[i + 1][r];
      const c = ring[i + 1][r + 1];
      const d = ring[i][r + 1];
      quad(a.p, b.p, c.p, d.p, a.u, b.u, c.u, d.u);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < g.attributes.position.count; i++) col.fill(mix(0.78, 1, smooth(TOP - 0.12, TOP - 0.01, g.attributes.position.getY(i))), i * 3, i * 3 + 3);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/**
 * A velvet tub chair, the seat point at (0, 0.42, 0) facing +Z: one swept
 * shell for back and arms with piping along its top, a deep seat cushion,
 * four channels in the back and short walnut legs.
 */
function armchairGeometry() {
  const vel = new Bin(0.5);
  const wood = new Bin(0.4);
  const path = [];
  const N = 44;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    if (t < 0.2) path.push([0.305, mix(0.1, -0.08, t / 0.2), mix(0.6, 0.62, t / 0.2)]);
    else if (t > 0.8) path.push([-0.305, mix(-0.08, 0.1, (t - 0.8) / 0.2), mix(0.62, 0.6, (t - 0.8) / 0.2)]);
    else {
      const a = ((t - 0.2) / 0.6) * Math.PI;
      path.push([0.305 * Math.cos(a), -0.08 - 0.215 * Math.sin(a), 0.62 + 0.25 * Math.pow(Math.sin(a), 1.6)]);
    }
  }
  const T = 0.09;
  const yb = 0.2;
  const sec = (h) => {
    const s = [[-T / 2, yb], [-T / 2, h - T / 2]];
    for (let k = 1; k < 8; k++) {
      const a = Math.PI - (k / 8) * Math.PI;
      s.push([(T / 2) * Math.cos(a), h - T / 2 + (T / 2) * Math.sin(a)]);
    }
    s.push([T / 2, h - T / 2], [T / 2, yb]);
    return s;
  };
  const S = sec(0.7).length;
  const pos = [];
  const rings = path.map(([x, z, h], i) => {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(N, i + 1)];
    let tx = b[0] - a[0];
    let tz = b[1] - a[1];
    const tl = Math.hypot(tx, tz);
    tx /= tl;
    tz /= tl;
    let nx = tz;
    let nz = -tx;
    if (nx * x + nz * (z + 0.05) < 0) {
      nx = -nx;
      nz = -nz;
    }
    return { pts: sec(h).map(([o, y]) => [x + nx * o, y, z + nz * o]), t: [tx, tz] };
  });
  const idx = [];
  for (const r of rings) for (const p of r.pts) pos.push(...p);
  for (let i = 0; i < N; i++)
    for (let j = 0; j < S; j++) {
      const a = i * S + j;
      const b = (i + 1) * S + j;
      const c = (i + 1) * S + ((j + 1) % S);
      const d = i * S + ((j + 1) % S);
      idx.push(a, b, c, a, c, d);
    }
  let shell = new THREE.BufferGeometry();
  shell.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  shell.setIndex(idx);
  shell.computeVertexNormals();
  // make sure the shell faces outwards: the back's outer face must point to -Z
  const probe = (N / 2) * S + S - 2;
  if (shell.attributes.normal.getZ(probe) > 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    shell.setIndex(idx);
    shell.computeVertexNormals();
  }
  vel.add(shell, null, "auto", (x, y, z) => mix(0.55, 1, smooth(0.15, 0.5, y)) * mix(0.75, 1, smooth(-0.2, 0.05, -(x * x + (z + 0.08) ** 2) + 0.07)));
  // flat caps on the arm fronts (both windings; the normal points along the arm)
  for (const i of [0, N]) {
    const r = rings[i];
    const c = [0, 1, 2].map((k) => r.pts.reduce((a, p) => a + p[k], 0) / S);
    const n = [r.t[0] * (i ? 1 : -1), 0, r.t[1] * (i ? 1 : -1)];
    const cp = r.pts.flatMap((p, j) => [...c, ...p, ...r.pts[(j + 1) % S], ...c, ...r.pts[(j + 1) % S], ...p]);
    const cap = new THREE.BufferGeometry();
    cap.setAttribute("position", new THREE.Float32BufferAttribute(cp, 3));
    cap.setAttribute("normal", new THREE.Float32BufferAttribute(cp.map((_, k) => n[k % 3]), 3));
    vel.add(cap, null, "auto", 0.8);
  }
  // piping along the top
  const curve = new THREE.CatmullRomCurve3(path.map(([x, z, h]) => V3(x, h + 0.002, z)));
  vel.add(new THREE.TubeGeometry(curve, 64, 0.009, 5), null, "auto", 0.55);
  // seat, back channels, plinth
  vel.add(new RoundedBoxGeometry(0.54, 0.13, 0.44, 3, 0.045), M(0, 0.355, 0.03), "auto", (x, y) => mix(0.7, 1, smooth(-0.06, 0.06, y)));
  for (const cx of [-0.18, -0.06, 0.06, 0.18]) vel.add(new RoundedBoxGeometry(0.118, 0.37, 0.1, 2, 0.045), M(cx, 0.645, -0.2 + 0.035 * (cx / 0.18) ** 2, -cx * 0.9, -0.14), "auto", (x, y) => mix(0.72, 1, smooth(-0.18, 0.1, y)));
  vel.add(new RoundedBoxGeometry(0.54, 0.1, 0.4, 2, 0.03), M(0, 0.25, 0.02), "auto", 0.7);
  wood.add(new THREE.CylinderGeometry(1, 0.96, 0.06, 32).scale(0.365, 1, 0.345), M(0, 0.17, -0.05), "auto", 0.85);
  for (const [lx, lz] of [[0.25, 0.18], [-0.25, 0.18], [0.25, -0.26], [-0.25, -0.26]]) wood.cyl(0.024, 0.016, 0.15, 10, M(lx, 0.075, lz));
  return { velvet: vel.build(), wood: wood.build() };
}

/** Lamp brass (base, stem, socket, the shade's rims, finial), the lamp's foot at the origin. */
function lampGeometry() {
  const b = new Bin(0.3);
  b.cyl(0.058, 0.068, 0.016, 28, M(0, 0.008, 0));
  b.add(new THREE.SphereGeometry(0.032, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(0, 0.016, 0));
  b.cyl(0.0075, 0.0075, 0.21, 10, M(0, 0.13, 0));
  b.add(new THREE.SphereGeometry(0.014, 12, 8), M(0, 0.11, 0));
  b.cyl(0.016, 0.014, 0.04, 14, M(0, 0.25, 0));
  b.add(new THREE.TorusGeometry(0.116, 0.0035, 5, 44), M(0, 0.2, 0, 0, Math.PI / 2));
  b.add(new THREE.TorusGeometry(0.073, 0.003, 5, 32), M(0, 0.35, 0, 0, Math.PI / 2));
  for (const a of [0, Math.PI]) b.cyl(0.002, 0.002, 0.1, 4, M(Math.cos(a) * 0.035, 0.31, Math.sin(a) * 0.035, 0, 0, Math.cos(a) * 0.35));
  b.add(new THREE.SphereGeometry(0.011, 10, 8), M(0, 0.372, 0));
  return b.build().scale(LAMP.s, LAMP.s, LAMP.s);
}

/** The pleated silk shade and its bulb (aShade: pleat facet, height, bulb). */
function shadeGeometry() {
  const seg = 96;
  const rows = 5;
  const pos = [];
  const sh = [];
  const P = (i, j) => {
    const v = j / rows;
    const r = mix(0.115, 0.072, v) * (i % 3 === 0 ? 1.035 : 0.985);
    const a = (i / seg) * Math.PI * 2;
    return [Math.cos(a) * r, mix(0.2, 0.35, v), Math.sin(a) * r];
  };
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < seg; i++) {
      const a = P(i, j);
      const b = P(i + 1, j);
      const c = P(i + 1, j + 1);
      const d = P(i, j + 1);
      pos.push(...a, ...c, ...b, ...a, ...d, ...c);
      const facet = i % 3 === 0 ? 1 : 0.4;
      for (let k = 0; k < 6; k++) sh.push(facet, 1 - (j + (k === 1 || k === 4 || k === 5 ? 1 : 0)) / rows, 0);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.setAttribute("aShade", new THREE.Float32BufferAttribute(sh, 3));
  const bulb = new THREE.SphereGeometry(0.022, 12, 8).toNonIndexed();
  bulb.translate(0, 0.27, 0);
  bulb.deleteAttribute("uv");
  bulb.setAttribute("aShade", new THREE.Float32BufferAttribute(new Float32Array(bulb.attributes.position.count * 3).map((_, i) => (i % 3 === 2 ? 1 : 0.5)), 3));
  return mergeGeometries([g, bulb]).scale(LAMP.s, LAMP.s, LAMP.s);
}

/** The bar: counter, back bar with mirror, shelves, bottles and their lights, stools, the cup. */
function buildBar(bins, glows, rng) {
  const cx = (-W + BAR.end) / 2;
  const len = BAR.end + W;
  const depth = BAR.front - BAR.back;
  const mz = (BAR.front + BAR.back) / 2;
  bins.trim.box(len, BAR.top - 0.05, depth, M(cx, (BAR.top - 0.05) / 2, mz), (x, y) => mix(0.6, 1, smooth(0, 0.4, y)));
  bins.trim.add(new THREE.CylinderGeometry(depth / 2, depth / 2, BAR.top - 0.05, 20, 1, false, 0, Math.PI), M(BAR.end, (BAR.top - 0.05) / 2, mz), "auto", 0.9);
  for (let k = 0; k < 3; k++) panel(bins, 0.52, 0.62, M(-W + 0.42 + k * 0.7, 0.55, BAR.front + 0.006));
  bins.marble.add(new THREE.BoxGeometry(len + 0.02, 0.05, depth + 0.06), M(cx - 0.01, BAR.top - 0.025, mz));
  bins.marble.add(new THREE.CylinderGeometry(depth / 2 + 0.03, depth / 2 + 0.03, 0.05, 24, 1, false, 0, Math.PI), M(BAR.end, BAR.top - 0.025, mz));
  bins.brass.box(len, 0.012, 0.01, M(cx, BAR.top - 0.044, BAR.front + 0.03));
  bins.brass.cyl(0.02, 0.02, len, 10, M(cx, 0.19, BAR.front + 0.16, 0, 0, Math.PI / 2));
  for (const x of [-1.2, -0.4, 0.4]) bins.brass.box(0.02, 0.02, 0.17, M(x, 0.19, BAR.front + 0.08));
  // the back bar against the end wall
  const bz = (BAR.case - L) / 2;
  bins.trim.box(2 * W, 0.95, L + BAR.case, M(0, 0.475, bz), 0.85);
  for (let k = 0; k < 4; k++) panel(bins, 0.5, 0.6, M(-1.05 + k * 0.7, 0.5, BAR.case + 0.006));
  bins.marble.add(new THREE.BoxGeometry(2 * W, 0.035, L + BAR.case + 0.04), M(0, 0.967, bz));
  // the mirror behind the shelves: dark silvered glass, in the brass mesh under a tint (one draw call fewer)
  bins.brass.add(new THREE.PlaneGeometry(2.5, 1.1), M(0, 1.57, -L + 0.03), "auto", [0.054, 0.07, 0.17]);
  for (const x of [-1.32, 1.32]) bins.trim.box(0.12, 1.2, 0.08, M(x, 1.57, -L + 0.06));
  bins.trim.box(2 * W, 0.1, 0.16, M(0, 2.14, -L + 0.08));
  const shelves = [1.27, 1.58, 1.89];
  for (const y of shelves) {
    bins.trim.box(2.5, 0.022, 0.2, M(0, y, -L + 0.12));
    bins.brass.box(2.5, 0.008, 0.006, M(0, y + 0.012, -L + 0.22));
    glowGeo(glows, new THREE.BoxGeometry(2.4, 0.008, 0.012), M(0, y - 0.016, -L + 0.2), [1.0, 0.56, 0.24]); // under the bloom's threshold: a warm line, no flare
  }
  // bottles
  const kinds = [
    [[0, 0], [0.036, 0], [0.037, 0.18], [0.03, 0.21], [0.013, 0.24], [0.013, 0.3], [0, 0.3]],
    [[0, 0], [0.042, 0], [0.042, 0.13], [0.02, 0.17], [0.014, 0.21], [0, 0.21]],
    [[0, 0], [0.03, 0], [0.031, 0.23], [0.012, 0.27], [0.011, 0.33], [0, 0.33]],
  ].map((p) => p.map(([r, h]) => new THREE.Vector2(r, h)));
  const tints = [[0.25, 0.1, 0.02], [0.03, 0.085, 0.036], [0.16, 0.17, 0.15], [0.16, 0.025, 0.025], [0.3, 0.17, 0.036], [0.12, 0.05, 0.012]];
  const place = (x, y, z) => {
    const k = Math.floor(rng() * kinds.length);
    const g = new THREE.LatheGeometry(kinds[k], k === 1 ? 4 : 12);
    const tint = tints[Math.floor(rng() * tints.length)];
    const label = rng() < 0.7;
    const lab = rng() < 0.5 ? [0.5, 0.44, 0.33] : [0.08, 0.07, 0.07];
    bins.bottles.add(g, M(x, y, z, k === 1 ? Math.PI / 4 : rng() * 6), "auto", (bx, by) => (label && by > 0.05 && by < 0.13 ? lab : tint));
  };
  for (const y of [0.985, ...shelves.map((s) => s + 0.011)])
    for (let x = -1.15; x < 1.15; ) {
      if (rng() < 0.12) {
        x += 0.12;
        continue;
      }
      place(x, y, -L + 0.11 + (rng() - 0.5) * 0.04);
      x += 0.085 + rng() * 0.04;
    }
  // stools
  for (const x of STOOLS) {
    bins.brass.cyl(0.17, 0.2, 0.025, 24, M(x, 0.012, STOOL_Z));
    bins.brass.cyl(0.024, 0.024, 0.72, 10, M(x, 0.38, STOOL_Z));
    bins.brass.add(new THREE.TorusGeometry(0.15, 0.009, 6, 28), M(x, 0.3, STOOL_Z, 0, Math.PI / 2));
    bins.velvet.add(new RoundedBoxGeometry(0.36, 0.08, 0.36, 2, 0.035), M(x, 0.77, STOOL_Z), "auto", 0.9);
  }
  // on the counter: a cup of coffee (steam above it) and two coupes
  const cup = [[0, 0], [0.028, 0], [0.034, 0.01], [0.04, 0.05], [0.042, 0.062], [0.038, 0.062], [0.034, 0.02], [0, 0.02]].map(([r, h]) => new THREE.Vector2(r, h));
  const saucer = [[0, 0], [0.06, 0.002], [0.075, 0.012], [0.072, 0.014], [0.058, 0.006], [0, 0.007]].map(([r, h]) => new THREE.Vector2(r, h));
  const cupAt = [0.28, BAR.top, BAR.front - 0.17];
  bins.china.add(new THREE.LatheGeometry(saucer, 24), M(cupAt[0], cupAt[1], cupAt[2]), "auto", 0.95);
  bins.china.add(new THREE.LatheGeometry(cup, 24), M(cupAt[0], cupAt[1] + 0.007, cupAt[2]), "auto", 0.95);
  bins.china.add(new THREE.TorusGeometry(0.017, 0.004, 6, 12, Math.PI * 1.3), M(cupAt[0] + 0.045, cupAt[1] + 0.04, cupAt[2], 0, 0, -1.2), "auto", 0.95);
  bins.china.add(new THREE.CircleGeometry(0.036, 20), M(cupAt[0], cupAt[1] + 0.058, cupAt[2], 0, -Math.PI / 2), "auto", [0.12, 0.06, 0.03]);
  const coupe = [[0, 0], [0.035, 0], [0.008, 0.01], [0.005, 0.09], [0.05, 0.11], [0.058, 0.13], [0.054, 0.13], [0.046, 0.115], [0.004, 0.1], [0, 0.1]].map(([r, h]) => new THREE.Vector2(r, h));
  for (const [x, z] of [[-0.55, BAR.front - 0.2], [-0.42, BAR.front - 0.3]]) bins.bottles.add(new THREE.LatheGeometry(coupe, 18), M(x, BAR.top, z), "auto", [0.45, 0.46, 0.45]);
  return { cupAt };
}

/** The vestibule: coats on a brass rack, a trunk and cases, a radio and a little bookcase under the end windows. */
function buildVestibule(bins, glows, rng) {
  // coat rack on the left wall
  const rz0 = 8.45;
  const rz1 = 9.75;
  bins.brass.cyl(0.01, 0.01, rz1 - rz0, 8, M(-W + 0.08, 1.74, (rz0 + rz1) / 2, 0, Math.PI / 2));
  for (const [r, o] of [[0.008, 0.06], [0.008, 0.16], [0.008, 0.26]]) bins.brass.cyl(r, r, rz1 - rz0, 6, M(-W + o, 1.95, (rz0 + rz1) / 2, 0, Math.PI / 2));
  for (const z of [rz0 + 0.05, rz1 - 0.05]) {
    bins.brass.box(0.3, 0.015, 0.015, M(-W + 0.15, 1.95, z));
    bins.brass.box(0.015, 0.25, 0.015, M(-W + 0.01, 1.84, z));
  }
  // three coats on hangers: a lathe profile flattened against the wall
  const coat = [[0, 0.66], [0.2, 0.66], [0.17, 1.1], [0.2, 1.52], [0.21, 1.62], [0.08, 1.68], [0.03, 1.72], [0, 1.72]].map(([r, y]) => new THREE.Vector2(r, y));
  for (const [z, colour] of [[8.7, [0.16, 0.17, 0.19]], [9.02, [0.52, 0.38, 0.22]], [9.36, [0.11, 0.2, 0.16]]]) {
    bins.wool.add(new THREE.LatheGeometry(coat, 16), M(-W + 0.12, 0, z, (rng() - 0.5) * 0.2, 0, 0, 0.38, 1, 1), "auto", (x, y) => colour.map((c) => c * mix(0.55, 1, smooth(0.66, 1.2, y))));
    bins.brass.add(new THREE.TorusGeometry(0.02, 0.004, 5, 10, Math.PI), M(-W + 0.08, 1.72, z, Math.PI / 2, 0, Math.PI));
  }
  // trunk and cases on the right
  const tm = M(W - 0.3, 0.29, 9.15, 0.04);
  bins.leather.rbox(0.5, 0.56, 0.86, 0.02, tm, [0.28, 0.17, 0.1]);
  for (const s of [-0.3, 0.3]) bins.trim.box(0.51, 0.57, 0.04, mul(tm, M(0, 0, s)), 0.8);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) bins.brass.box(0.05, 0.05, 0.05, mul(tm, M(sx * 0.235, sy * 0.265, sz * 0.415)));
  bins.leather.rbox(0.38, 0.18, 0.64, 0.02, M(W - 0.3, 0.66, 9.12, -0.08), [0.5, 0.3, 0.16]);
  bins.leather.cyl(0.15, 0.15, 0.22, 24, M(W - 0.3, 0.86, 9.2), [0.66, 0.6, 0.5]);
  // a radio under the right-hand window
  const rm = M(W - 0.16, 0.37, 7.25);
  bins.trim.rbox(0.3, 0.74, 0.92, 0.02, rm, 0.9);
  bins.wool.add(new THREE.PlaneGeometry(0.62, 0.34), mul(rm, M(-0.151, -0.08, 0, -Math.PI / 2)), "auto", [0.16, 0.12, 0.08]);
  for (const k of [-0.2, 0, 0.2]) bins.brass.box(0.006, 0.36, 0.012, mul(rm, M(-0.155, -0.08, k)));
  glowGeo(glows, new THREE.CircleGeometry(0.09, 24, 0, Math.PI), mul(rm, M(-0.152, 0.17, 0, -Math.PI / 2)), [0.75, 0.4, 0.13]);
  for (const k of [-0.25, 0.25]) bins.brass.cyl(0.022, 0.022, 0.025, 14, mul(rm, M(-0.16, 0.17, k, 0, 0, Math.PI / 2)));
  // tonight's paper, folded, on top of the radio
  const nm = M(W - 0.17, 0.746, 7.42, 0.14);
  bins.leather.box(0.2, 0.012, 0.3, nm, [0.62, 0.58, 0.48]);
  bins.paper.add(sheetGeo(new THREE.PlaneGeometry(0.2, 0.3), SHEET.news), mul(nm, M(0, 0.0065, 0, 0, -Math.PI / 2)), "keep");
  // a little bookcase under the left-hand window
  const bm = M(-W + 0.16, 0.37, 7.25);
  bins.trim.box(0.05, 0.74, 1.1, mul(bm, M(-0.125, 0, 0)), 0.6);
  for (const s of [-1, 1]) bins.trim.box(0.3, 0.74, 0.03, mul(bm, M(0, 0, s * 0.535)), 0.85);
  for (const y of [-0.355, 0, 0.355]) bins.trim.box(0.3, 0.03, 1.1, mul(bm, M(0, y, 0)), 0.85);
  let books = 0;
  for (const y of [-0.34, 0.015]) {
    let z = -0.5;
    while (z < 0.46) {
      const t = 0.025 + rng() * 0.035;
      const h = 0.2 + rng() * 0.1;
      const ci = Math.floor(rng() * 5);
      const d = 0.2 - 0.03 * ((books * 7) % 3);
      bins.leather.box(d, h, t, mul(bm, M((d - 0.2) / 2, y + h / 2, z + t / 2)), BOOKS[ci]);
      // the spine faces the aisle: gilt bands and a title label, eight bindings
      const k = books++ % 2 && ci < 3 ? 5 + ci : ci;
      const [rx, ry, rw, rh] = SHEET.spines;
      bins.paper.add(sheetGeo(new THREE.PlaneGeometry(t, h), [rx + (k * rw) / 8, ry, rw / 8, rh]), mul(bm, M(d - 0.1 + 0.0006, y + h / 2, z + t / 2, Math.PI / 2)), "keep", 0.9);
      z += t + 0.004;
    }
  }
}

// ------------------------------------------------------------------- props
// Printed things share one sheet: the evening card on every table, the
// timetable and the route by the door, the notice on the bar, a ticket, the
// tea tin's label and two luggage tags. Regions are [x, y, w, h] of the sheet.
const SHEET = {
  menu: [0, 0, 0.375, 0.5],
  times: [0.375, 0, 0.375, 0.5],
  quiet: [0, 0.5, 0.375, 0.5],
  route: [0.375, 0.5, 0.375, 0.5],
  ticket: [0.75, 0, 0.25, 0.125],
  tin: [0.75, 0.125, 0.25, 0.1875],
  tagA: [0.75, 0.3125, 0.125, 0.125],
  tagB: [0.875, 0.3125, 0.125, 0.125],
  news: [0.75, 0.4375, 0.25, 0.375],
  spines: [0.75, 0.8125, 0.25, 0.1875],
};
const BOOKS = [[0.28, 0.08, 0.06], [0.1, 0.14, 0.2], [0.13, 0.19, 0.12], [0.38, 0.31, 0.21], [0.16, 0.11, 0.07]]; // cloth and leather bindings (linear)
const STOPS = [["Halvard Quay", "21 40"], ["Brenna", "22 18"], ["Osmark Junction", "23 02"], ["Tallow Bridge", "23 47"], ["Lake Syv", "00 31"], ["Kettle Pass", "01 26"], ["Vintergard", "02 40"], ["Nornes", "04 05"], ["Aurora Halt", "05 12"], ["Polar Terminus", "06 30"]];

function texPaper(kit, S) {
  const nz = kit.noise(83);
  return kit.canvasTexture(S, S, (ctx) => {
    const INK = "#2a1a14";
    const PLUM = "#5a1c3e";
    const GOLD = "#a67c3a";
    ctx.fillStyle = "#e9dfc8";
    ctx.fillRect(0, 0, S, S);
    // each region is drawn in its own units: 1000 across
    const region = ([x, y, w, h], paper, draw) => {
      ctx.save();
      ctx.translate(x * S, y * S);
      ctx.beginPath();
      ctx.rect(0, 0, w * S, h * S);
      ctx.clip();
      ctx.scale((w * S) / 1000, (w * S) / 1000);
      const H = (1000 * h) / w;
      ctx.fillStyle = paper;
      ctx.fillRect(0, 0, 1000, H);
      // a little tooth in the paper
      for (let i = 0; i < 60; i++) {
        ctx.fillStyle = `rgba(90,60,30,${(0.02 + 0.03 * nz.noise(i * 0.37, x * 9 + y * 5)).toFixed(3)})`;
        ctx.fillRect(1000 * nz.noise(i * 1.7, 3 + x * 7), H * nz.noise(i * 2.3, 9 + y * 7), 180, 2);
      }
      draw(H);
      ctx.restore();
    };
    const text = (str, x, y, px, { align = "center", colour = INK, weight = "", space = 0, font = "Georgia, 'Times New Roman', serif" } = {}) => {
      ctx.font = `${weight} ${px}px ${font}`;
      ctx.textAlign = align;
      ctx.textBaseline = "alphabetic";
      ctx.letterSpacing = `${space}px`;
      ctx.fillStyle = colour;
      ctx.fillText(str, x, y);
    };
    const rule = (x0, x1, y, w = 3, colour = INK) => {
      ctx.fillStyle = colour;
      ctx.fillRect(x0, y - w / 2, x1 - x0, w);
    };
    const star = (cx, cy, R, colour) => {
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const r = (i % 2 ? 0.38 : 1) * R;
        ctx[i ? "lineTo" : "moveTo"](cx + Math.sin(a) * r, cy - Math.cos(a) * r);
      }
      ctx.closePath();
      ctx.fillStyle = colour;
      ctx.fill();
    };
    const border = (H, colour) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = 10;
      ctx.strokeRect(40, 40, 920, H - 80);
      ctx.lineWidth = 3;
      ctx.strokeRect(62, 62, 876, H - 124);
    };
    const leaders = (rows, y0, dy, px) => {
      rows.forEach(([a, b], i) => {
        const y = y0 + i * dy;
        text(a, 120, y, px, { align: "left" });
        text(b, 880, y, px, { align: "right" });
        const wa = ctx.measureText(b).width;
        ctx.font = `${px}px Georgia, serif`;
        const wl = ctx.measureText(a).width;
        ctx.fillStyle = "rgba(42,26,20,0.55)";
        for (let x = 120 + wl + 22; x < 880 - wa - 16; x += 18) ctx.fillRect(x, y - 5, 5, 5);
      });
    };
    region(SHEET.menu, "#efe6d0", (H) => {
      border(H, PLUM);
      star(500, 170, 46, GOLD);
      text("THE NIGHT TRAIN", 500, 290, 62, { space: 10, weight: "bold" });
      text("Lounge Car", 500, 356, 46, { weight: "italic", colour: PLUM });
      rule(300, 700, 392, 3, GOLD);
      text("EVENING CARD", 500, 470, 50, { space: 12, colour: PLUM });
      leaders([["Black tea, lemon", "4"], ["Smoked tea, by the glass", "5"], ["Cocoa", "5"], ["Coffee, small pot", "6"]], 568, 74, 44);
      rule(420, 580, 838, 2, GOLD);
      leaders([["Honey cake", "7"], ["Rye, salted butter", "6"], ["Pear & walnuts", "8"]], 912, 74, 44);
      rule(300, 700, 1120, 3, GOLD);
      text("Lamps are lit at taken tables.", 500, 1186, 36, { weight: "italic" });
      text("Please ring once for the steward.", 500, 1236, 36, { weight: "italic" });
    });
    region(SHEET.times, "#ece2c9", (H) => {
      border(H, INK);
      text("NIGHT SERVICE 7", 500, 170, 70, { space: 8, weight: "bold" });
      text("NORTHBOUND  ·  DAILY", 500, 232, 36, { space: 8, colour: PLUM });
      rule(100, 900, 268, 6);
      text("Station", 120, 330, 34, { align: "left", weight: "italic" });
      text("dep.", 880, 330, 34, { align: "right", weight: "italic" });
      rule(100, 900, 350, 2);
      STOPS.forEach(([name, at], i) => {
        const y = 420 + i * 78;
        if (i % 2) {
          ctx.fillStyle = "rgba(90,60,30,0.08)";
          ctx.fillRect(100, y - 52, 800, 78);
        }
        text(name, 120, y, 46, { align: "left", weight: i === 0 || i === 9 ? "bold" : "" });
        text(at, 880, y, 46, { align: "right", font: "'Courier New', monospace", weight: "bold" });
      });
      rule(100, 900, 1160, 6);
      text("Lake Syv: stops on request.  Lounge car open all night.", 500, 1216, 30, { weight: "italic" });
    });
    region(SHEET.quiet, "#efe6d0", (H) => {
      border(H, GOLD);
      star(500, 210, 56, PLUM);
      text("QUIET CAR", 500, 400, 104, { space: 14, weight: "bold" });
      rule(260, 740, 450, 4, GOLD);
      text("People are at their books.", 500, 560, 54, { weight: "italic" });
      text("Speak softly,", 500, 680, 60);
      text("turn pages gently,", 500, 760, 60);
      text("leave the lamp as you found it.", 500, 840, 60);
      rule(260, 740, 920, 4, GOLD);
      text("Tea from the samovar", 500, 1020, 50, { colour: PLUM });
      text("until Polar Terminus", 500, 1084, 50, { colour: PLUM });
      text("—  the steward  —", 500, 1200, 38, { weight: "italic" });
    });
    region(SHEET.route, "#e6dcc4", (H) => {
      border(H, INK);
      text("THE NORTH LINE", 500, 160, 64, { space: 10, weight: "bold" });
      text("coast to the polar terminus, 612 km", 500, 214, 32, { weight: "italic", colour: PLUM });
      // the line: a slow S from the quay to the terminus, a lake, hills, the moon
      const at = (k) => [300 + 150 * Math.sin(k * 2.6 + 0.4) + 120 * k, 1180 - k * 890];
      ctx.fillStyle = "rgba(60,90,120,0.28)";
      ctx.beginPath();
      ctx.ellipse(690, 780, 150, 70, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(42,26,20,0.4)";
      ctx.lineWidth = 3;
      for (const [hx, hy] of [[170, 520], [240, 500], [760, 420], [830, 440], [200, 900]]) {
        ctx.beginPath();
        ctx.moveTo(hx - 40, hy);
        ctx.lineTo(hx, hy - 50);
        ctx.lineTo(hx + 40, hy);
        ctx.stroke();
      }
      ctx.strokeStyle = PLUM;
      ctx.lineWidth = 9;
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) ctx[i ? "lineTo" : "moveTo"](...at(i / 60));
      ctx.stroke();
      STOPS.forEach(([name], i) => {
        const [x, y] = at(i / 9);
        ctx.fillStyle = "#efe6d0";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(x, y, i === 0 || i === 9 ? 16 : 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        const left = i % 2 === 1;
        text(name, x + (left ? -30 : 30), y + 11, 32, { align: left ? "right" : "left" });
      });
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.arc(820, 300, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#e6dcc4";
      ctx.beginPath();
      ctx.arc(836, 290, 30, 0, Math.PI * 2);
      ctx.fill();
    });
    region(SHEET.ticket, "#d9c49a", (H) => {
      ctx.fillStyle = PLUM;
      ctx.fillRect(0, 0, 150, H);
      ctx.save();
      ctx.translate(98, H / 2);
      ctx.rotate(-Math.PI / 2);
      text("No 0427", 0, 0, 64, { colour: "#efe6d0", weight: "bold", font: "'Courier New', monospace" });
      ctx.restore();
      text("NIGHT TRAIN", 570, 130, 92, { weight: "bold", space: 8 });
      rule(200, 950, 168, 5);
      text("Halvard Quay  to  Polar Terminus", 570, 258, 52);
      text("LOUNGE CAR 3  ·  ONE SEAT  ·  SINGLE", 570, 350, 42, { space: 4, colour: PLUM });
      text("valid on the night of issue only", 570, 432, 38, { weight: "italic" });
    });
    region(SHEET.tin, "#efe6d0", (H) => {
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 14;
      ctx.strokeRect(30, 30, 940, H - 60);
      text("NORTH LINE", 500, 190, 96, { weight: "bold", space: 12, colour: PLUM });
      rule(250, 750, 236, 5, GOLD);
      text("SMOKED BLACK TEA", 500, 370, 84, { space: 6 });
      text("blend No 7 for the night service", 500, 480, 54, { weight: "italic" });
      star(500, 590, 50, GOLD);
      text("250 g", 860, 690, 50, { align: "right" });
      text("keep dry", 140, 690, 50, { align: "left", weight: "italic" });
    });
    region(SHEET.news, "#ddd3bb", (H) => {
      text("The North Line Gazette", 500, 130, 84, { weight: "italic bold" });
      rule(40, 960, 164, 8);
      text("NIGHT EDITION", 60, 208, 30, { align: "left", space: 4 });
      text("printed aboard · price 2", 940, 208, 30, { align: "right", weight: "italic" });
      rule(40, 960, 228, 3);
      text("SNOW SHUTS THE", 500, 330, 96, { weight: "bold" });
      text("KETTLE PASS ROAD", 500, 430, 96, { weight: "bold" });
      text("the line stays open; ploughs out since dusk", 500, 494, 38, { weight: "italic" });
      // an engraving: hills, the line, a small moon
      ctx.fillStyle = "#4a4038";
      ctx.fillRect(60, 540, 480, 330);
      ctx.fillStyle = "#b9ad94";
      ctx.beginPath();
      ctx.moveTo(60, 800);
      for (let i = 0; i <= 12; i++) ctx.lineTo(60 + i * 40, 760 - 120 * nz.noise(i * 0.6, 4.2) - (i === 7 ? 60 : 0));
      ctx.lineTo(540, 870);
      ctx.lineTo(60, 870);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(450, 610, 26, 0, Math.PI * 2);
      ctx.fill();
      // columns of type
      const col = (x0, y0, y1, w) => {
        for (let y = y0, i = 0; y < y1; y += 24, i++) {
          ctx.fillStyle = "rgba(42,26,20,0.62)";
          ctx.fillRect(x0, y, w * (i % 7 === 6 ? 0.55 : 0.9 + 0.1 * nz.noise(i * 1.3, x0 * 0.01)), 9);
        }
      };
      col(580, 548, 880, 370);
      text("Lake Syv ice holds", 60, 950, 50, { align: "left", weight: "bold" });
      text("Samovar tea all night", 540, 950, 50, { align: "left", weight: "bold" });
      rule(505, 525, 1180, 3);
      ctx.fillRect(513, 900, 3, H - 950);
      col(60, 986, H - 50, 420);
      col(540, 986, H - 50, 420);
    });
    region(SHEET.spines, "#000", (H) => {
      for (let k = 0; k < 8; k++) {
        const c = k < 5 ? BOOKS[k] : BOOKS[k - 5].map((v) => v * 0.6);
        const x = k * 125;
        ctx.fillStyle = `rgb(${c.map((v) => Math.round(255 * Math.pow(v, 1 / 2.2))).join(",")})`;
        ctx.fillRect(x, 0, 125, H);
        ctx.fillStyle = "rgba(0,0,0,0.3)";
        ctx.fillRect(x, 0, 14, H);
        ctx.fillRect(x + 111, 0, 14, H);
        const gilt = k % 3 === 1 ? "#cfc6ae" : "#c39a4e";
        for (const y of k % 2 ? [60, 84, H - 90, H - 66] : [50, 180, 196, H - 140, H - 60]) rule(x + 14, x + 111, y, 9, gilt);
        ctx.fillStyle = k % 2 ? "rgba(20,12,8,0.75)" : "rgba(120,30,30,0.7)";
        ctx.fillRect(x + 22, 240, 81, 170);
        for (const y of [280, 320, 360]) rule(x + 36, x + 89, y, 8, gilt);
        if (k % 4 < 2) star(x + 62, 540, 22, gilt);
      }
    });
    for (const [key, name, colour] of [["tagA", "POLAR TERMINUS", PLUM], ["tagB", "VINTERGARD", "#1f3a34"]])
      region(SHEET[key], "#d8c8a4", (H) => {
        ctx.strokeStyle = colour;
        ctx.lineWidth = 36;
        ctx.strokeRect(50, 50, 900, H - 100);
        text("NIGHT TRAIN", 500, 330, 104, { weight: "bold", colour });
        text(name, 500, 560, 92, { space: 4 });
        text("rack · car 3", 500, 760, 84, { weight: "italic" });
      });
  }, { anisotropy: 8 });
}

/** A sheet of paper w x h showing one region of the printed sheet (uv kept by the bin). */
function sheetGeo(geo, [x, y, w, h]) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, x + uv.getX(i) * w, 1 - (y + (1 - uv.getY(i)) * h));
  return geo;
}

/** A folded card standing on a surface at `base` (its foot), both faces printed. */
function tentCard(bins, base, w, h, key) {
  const a = 0.24;
  for (const yaw of [0, Math.PI])
    bins.paper.add(sheetGeo(new THREE.PlaneGeometry(w, h), SHEET[key]), mul(base, mul(M(0, 0, 0, yaw), M(0, (h / 2) * Math.cos(a), (h / 2) * Math.sin(a), 0, -a))), "keep");
}

/**
 * The small particular things: the evening card and a ticket on the tables,
 * the timetable and the route in brass frames by the door, and on the bar a
 * samovar with its teapot, two glasses of tea in brass holders, the tea tin
 * and the quiet-car notice. Returns the contact shadows and steam they want.
 */
function buildProps(bins, rng) {
  const contacts = [];
  // tables: the card stands by the window, turned to the aisle; some tables keep a ticket under the lamp
  for (let b = 0; b < 8; b++) {
    const side = b < 4 ? -1 : 1;
    const zb = BAYS[b % 4];
    const x = side * 1.29;
    const z = zb + 0.25;
    tentCard(bins, M(x, TOP + 0.001, z, -side * (0.5 + 0.3 * rng())), 0.082, 0.11, "menu");
    contacts.push([x, TOP, z, 0.16, 0.13]);
    contacts.push([side * LAMP.x, TOP, zb, 0.3, 0.3]);
    if (rng() < 0.65) {
      const tz = zb - 0.2 - 0.06 * rng();
      const yaw = side * (0.2 + rng() * 0.9);
      bins.paper.add(sheetGeo(new THREE.PlaneGeometry(0.084, 0.042), SHEET.ticket), M(side * 1.3, TOP + 0.0025, tz, yaw, -Math.PI / 2), "keep");
    }
  }
  // by the vestibule door: the timetable and the route, framed, under the sconces
  for (const [s, key] of [[1, "times"], [-1, "route"]]) {
    const m = M(s * 0.92, 1.1, L - 0.016, Math.PI);
    bins.paper.add(sheetGeo(new THREE.PlaneGeometry(0.3, 0.4), SHEET[key]), m, "keep", 0.9);
    const t = 0.016;
    for (const k of [-1, 1]) {
      bins.brass.box(0.3 + 2 * t, t, 0.014, mul(m, M(0, k * (0.2 + t / 2), 0)));
      bins.brass.box(t, 0.4, 0.014, mul(m, M(k * (0.15 + t / 2), 0, 0)));
    }
  }
  // the bar
  const y = BAR.top;
  const sx = -0.1;
  const sz = -8.69;
  const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg);
  // samovar: foot, waist, urn, shoulder, chimney and crown; two handles, a tap with its key
  bins.brass.add(lathe([[0, 0], [0.068, 0], [0.072, 0.012], [0.05, 0.02], [0.034, 0.04], [0.044, 0.056], [0.08, 0.076], [0.101, 0.125], [0.105, 0.185], [0.097, 0.245], [0.076, 0.282], [0.082, 0.292], [0.052, 0.306], [0.038, 0.33], [0.034, 0.36], [0.046, 0.374], [0.032, 0.38], [0, 0.38]], 24), M(sx, y, sz));
  for (const k of [-1, 1]) {
    bins.brass.add(new THREE.TorusGeometry(0.03, 0.006, 6, 12, Math.PI), M(sx + k * 0.1, y + 0.2, sz, 0, 0, -k * Math.PI / 2));
    bins.trim.cyl(0.011, 0.011, 0.05, 8, M(sx + k * 0.13, y + 0.2, sz), 0.5);
  }
  bins.brass.cyl(0.009, 0.011, 0.075, 8, M(sx, y + 0.105, sz + 0.125, 0, Math.PI / 2));
  bins.brass.cyl(0.006, 0.008, 0.03, 8, M(sx, y + 0.092, sz + 0.158));
  bins.brass.box(0.008, 0.034, 0.03, M(sx, y + 0.132, sz + 0.14));
  // the teapot keeping warm on the crown
  bins.china.add(lathe([[0, 0], [0.022, 0], [0.046, 0.02], [0.05, 0.044], [0.036, 0.066], [0.014, 0.074], [0.01, 0.084], [0.014, 0.09], [0, 0.092]], 18), M(sx, y + 0.38, sz), "auto", 0.95);
  bins.china.cyl(0.006, 0.01, 0.055, 8, M(sx - 0.058, y + 0.425, sz, 0, 0, 0.9), 0.95);
  bins.china.add(new THREE.TorusGeometry(0.022, 0.005, 6, 12, Math.PI), M(sx + 0.05, y + 0.42, sz, 0, 0, -Math.PI / 2), "auto", 0.95);
  contacts.push([sx, y, sz, 0.3, 0.3]);
  // two glasses of tea in brass holders
  const steam = [[0.28, y + 0.065, BAR.front - 0.17, 0.14, 0.3], [sx, y + 0.47, sz, 0.2, 0.42]];
  for (const [gx, gz, turn] of [[0.07, -8.5, 0.6], [-0.05, -8.47, 2.2]]) {
    bins.bottles.add(lathe([[0, 0.006], [0.029, 0.006], [0.0326, 0.089], [0.033, 0.098], [0.0315, 0.098], [0.029, 0.086], [0, 0.086]], 16), M(gx, y, gz), "auto", (px, py) => (py > 0.09 ? [0.75, 0.76, 0.74] : [0.62, 0.24, 0.05]));
    bins.brass.add(lathe([[0, 0], [0.036, 0], [0.037, 0.006], [0.0315, 0.012], [0.034, 0.058], [0.036, 0.06]], 16), M(gx, y, gz));
    bins.brass.add(new THREE.TorusGeometry(0.02, 0.004, 5, 10, Math.PI), M(gx + Math.cos(turn) * 0.035, y + 0.034, gz - Math.sin(turn) * 0.035, turn, 0, -Math.PI / 2));
    contacts.push([gx, y, gz, 0.13, 0.13]);
    steam.push([gx, y + 0.09, gz, 0.1, 0.22]);
  }
  // the tea tin, its lid off beside it, and the notice
  const tx = 0.47;
  const tz = -8.7;
  bins.leather.cyl(0.05, 0.05, 0.125, 20, M(tx, y + 0.0625, tz), [0.05, 0.11, 0.09]);
  bins.brass.cyl(0.052, 0.052, 0.014, 20, M(tx, y + 0.13, tz));
  bins.paper.add(sheetGeo(new THREE.CylinderGeometry(0.0508, 0.0508, 0.078, 14, 1, true, -0.2 * Math.PI, 0.66 * Math.PI), SHEET.tin), M(tx, y + 0.06, tz), "keep");
  contacts.push([tx, y, tz, 0.17, 0.17]);
  tentCard(bins, M(-1.14, y + 0.001, -8.52, 0.25), 0.115, 0.153, "quiet");
  contacts.push([-1.14, y, -8.52, 0.2, 0.16]);
  // the steward's bell
  bins.brass.cyl(0.042, 0.046, 0.008, 20, M(-0.96, y + 0.004, -8.45));
  bins.brass.add(new THREE.SphereGeometry(0.034, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(-0.96, y + 0.008, -8.45));
  bins.brass.cyl(0.006, 0.006, 0.014, 8, M(-0.96, y + 0.047, -8.45));
  contacts.push([-0.96, y, -8.45, 0.15, 0.15], [W - 0.17, 0.74, 7.42, 0.3, 0.4]);
  return { contacts, steam };
}

// -------------------------------------------------------------------- room

/** 16 seats: tables b0-b3 on the left from the vestibule, b4-b7 on the right; two seats a table. */
function makeSeats() {
  const seats = [];
  for (let b = 0; b < 8; b++) {
    const side = b < 4 ? -1 : 1;
    const zb = BAYS[b % 4];
    for (const s of [1, -1]) {
      const yaw = s > 0 ? Math.PI : 0;
      const x = side * SEAT.x;
      const z = zb + s * SEAT.dz;
      const fz = Math.cos(yaw);
      seats.push({
        id: seats.length,
        x,
        y: SEAT.y,
        z,
        yaw,
        desk: [x, TOP, z + fz * 0.32],
        table: `b${b}`,
        lamp: { id: b, position: [side * LAMP.x, LAMP.bulb, zb] },
      });
    }
  }
  return seats;
}

/** Reflections and fill: a stand-in car lit like this one, as a PMREM. */
function buildEnvironment(kit) {
  const s = new THREE.Scene();
  const Y = -1.2;
  const add = (geo, colour, k, x, y, z, side = THREE.FrontSide) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(k), side }));
    m.position.set(x, y, z);
    s.add(m);
  };
  add(new THREE.BoxGeometry(2 * W, CROWN, 2 * L), 0x3a2414, 0.8, 0, Y + CROWN / 2, 0, THREE.BackSide);
  add(new THREE.PlaneGeometry(2 * W, 2 * L).rotateX(Math.PI / 2), PAL.ivory, 0.35, 0, Y + CROWN - 0.05, 0);
  add(new THREE.PlaneGeometry(2 * W, 2 * L).rotateX(-Math.PI / 2), 0x141a30, 0.6, 0, Y + 0.01, 0);
  for (const side of [-1, 1]) for (const z of MODS) add(new THREE.PlaneGeometry(1.4, 1.0).rotateY(-side * Math.PI / 2), 0x30467a, side < 0 ? 0.3 : 0.22, side * (W - 0.02), Y + WIN.cy, z);
  for (const side of [-1, 1]) for (const z of BAYS) add(new THREE.SphereGeometry(0.12, 10, 8), PAL.lamp, 2.4, side * LAMP.x, Y + 1.0, z);
  for (const z of MODS) add(new THREE.SphereGeometry(0.17, 10, 6), PAL.lamp, 2.0, 0, Y + CROWN - 0.1, z);
  add(new THREE.PlaneGeometry(2.4, 0.9), PAL.lamp, 1.1, 0, Y + 1.6, -L + 0.05);
  const tex = kit.envFromScene(s, 0.04);
  s.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  return tex;
}

export async function buildRoom(kit) {
  const high = kit.quality !== "low";
  const S = high ? 1024 : 512;
  const group = new THREE.Group();
  group.name = "train";
  // everything that sways goes in the car; the moon stays put
  const car = new THREE.Group();
  car.matrixAutoUpdate = false;
  group.add(car);
  const fog = { color: new THREE.Color(PAL.fog), density: 0.016 };
  const env = buildEnvironment(kit);
  const rng = kit.rng("train-props");

  // ---- the lights the materials add themselves (see lightLoop)
  const lampP = Array.from({ length: NL }, () => new THREE.Vector4());
  const lampO = Array.from({ length: NL }, () => new THREE.Vector4());
  const glowP = Array.from({ length: NG }, () => new THREE.Vector4());
  const LU = {
    uLampP: { value: lampP },
    uLampO: { value: lampO },
    uGlowP: { value: glowP },
    uLampC: { value: new THREE.Color(PAL.lamp).multiplyScalar(0.22) },
    uGlowC: { value: new THREE.Color(PAL.lamp).multiplyScalar(0.55) },
  };
  for (let b = 0; b < 8; b++) {
    const side = b < 4 ? -1 : 1;
    const zb = BAYS[b % 4];
    lampP[b].set(side * LAMP.x, LAMP.bulb, zb, 0);
    lampO[b].set(side * (CLOTH.x0 + W) / 2, zb, (W - CLOTH.x0) / 2 + 0.01, CLOTH.hz + 0.01);
  }
  lampP[8].set(-0.85, BAR.top + 0.31, BAR.front - 0.25, 0.55);
  lampO[8].set((-W + BAR.end) / 2, (BAR.front + BAR.back) / 2, (BAR.end + W) / 2 + 0.05, (BAR.front - BAR.back) / 2 + 0.03);
  MODS.forEach((z, i) => glowP[i].set(0, CROWN - 0.14, z, 0));
  PIERS.forEach((z, i) => {
    glowP[6 + i].set(-W + 0.1, 1.66, z, 1);
    glowP[11 + i].set(W - 0.1, 1.66, z, 1);
  });
  glowP[16].set(-0.7, 1.25, -L + 0.2, 2);
  glowP[17].set(0.7, 1.25, -L + 0.2, 2);
  glowP[18].set(W - 0.35, 0.55, 7.25, 1);
  glowP[19].set(-0.92, 1.66, L - 0.1, 1);
  glowP[20].set(0.92, 1.66, L - 0.1, 1);

  // ---- materials
  const wall = texWall(kit, high);
  const trimTex = kit.canvasTexture(S, S, (ctx) => ctx.drawImage(walnutCanvas(kit, S / 2, S / 2, 29, 0.95), 0, 0, S, S));
  const burlTex = kit.canvasTexture(wall.burl.width, wall.burl.height, (ctx) => ctx.drawImage(wall.burl, 0, 0));
  const lit = (m, lamps = true, glows = true) => patchLights(m, LU, lamps, glows);
  const mats = {
    wall: lit(new THREE.MeshStandardMaterial({ map: wall.map, roughnessMap: wall.data, metalnessMap: wall.data, vertexColors: true, roughness: 1, metalness: 1, envMapIntensity: 0.7 })),
    trim: lit(new THREE.MeshStandardMaterial({ map: trimTex, vertexColors: true, roughness: 0.42, envMapIntensity: 0.6 })),
    burl: lit(new THREE.MeshStandardMaterial({ map: burlTex, vertexColors: true, roughness: 0.32, envMapIntensity: 0.7 })),
    brass: lit(new THREE.MeshStandardMaterial({ color: PAL.brass, vertexColors: true, roughness: 0.28, metalness: 1, envMapIntensity: 1.25 })),
    velvet: lit(new THREE.MeshPhysicalMaterial({ color: PAL.velvet, vertexColors: true, roughness: 0.85, sheen: 1, sheenColor: new THREE.Color(PAL.velvetSheen), sheenRoughness: 0.5, envMapIntensity: 0.85 })),
    wool: lit(new THREE.MeshStandardMaterial({ color: PAL.wool, vertexColors: true, roughness: 0.95, envMapIntensity: 0.3 })),
    leather: lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, envMapIntensity: 0.6 })),
    marble: lit(new THREE.MeshStandardMaterial({ color: PAL.marble, roughness: 0.3, envMapIntensity: 0.55 })),
    china: lit(new THREE.MeshStandardMaterial({ color: 0xf2eee6, vertexColors: true, roughness: 0.18, envMapIntensity: 0.9 })),
    bottles: lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, envMapIntensity: 0.7, transparent: false })),
    paper: lit(new THREE.MeshStandardMaterial({ map: texPaper(kit, S), vertexColors: true, roughness: 0.78, side: THREE.DoubleSide, envMapIntensity: 0.3 })),
  };
  // backlit bottles glow in their own colour
  const bottleBase = mats.bottles.onBeforeCompile;
  mats.bottles.onBeforeCompile = (s) => {
    bottleBase(s);
    s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vColor.rgb * 0.07;");
  };
  mats.bottles.customProgramCacheKey = () => "train-bottles";
  // one merged mesh per material (the number is the UV scale in metres)
  const bins = {};
  for (const [k, v] of Object.entries({ trim: 1.1, burl: 0.7, brass: 0.3, velvet: 0.5, wool: 0.6, leather: 0.5, marble: 1.2, china: 0.3, bottles: 0.3, paper: 1 })) bins[k] = new Bin(v);
  const glows = [];

  // ---- the car
  const meshOf = (geo, mat, cast = true, parent = car) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  meshOf(buildWalls(bins), mats.wall);
  buildMouldings(bins);
  const ceilGeo = buildCeiling(bins);
  const ceilMat = lit(new THREE.MeshStandardMaterial({ map: texCeiling(kit, high), vertexColors: true, roughness: 0.4, envMapIntensity: 0.45 }));
  ceilMat.map.wrapT = THREE.ClampToEdgeWrapping;
  meshOf(ceilGeo, ceilMat);
  buildEnds(bins, glows);
  buildCurtains(bins);
  buildRacks(bins, rng);
  buildFittings(bins, glows);
  const linenGeo = buildTables(bins);
  const bar = buildBar(bins, glows, rng);
  buildVestibule(bins, glows, rng);
  const props = buildProps(bins, kit.rng("train-paper"));

  // floor and runner
  const floorGeo = new THREE.PlaneGeometry(2 * W, 2 * L, 8, 40).rotateX(-Math.PI / 2);
  {
    const p = floorGeo.attributes.position;
    const uv = floorGeo.attributes.uv;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      uv.setXY(i, p.getX(i) / 0.92, p.getZ(i) / 0.92);
      col.fill(mix(0.45, 1, smooth(0.0, 0.5, W - Math.abs(p.getX(i)))) * mix(0.7, 1, smooth(0, 0.8, L - Math.abs(p.getZ(i)))), i * 3, i * 3 + 3);
    }
    floorGeo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  }
  const floorMat = lit(new THREE.MeshPhysicalMaterial({ map: texFloor(kit, S / 2), vertexColors: true, roughness: 0.45, clearcoat: 0.2, clearcoatRoughness: 0.25, envMapIntensity: 0.3 }), false, true);
  meshOf(floorGeo, floorMat, false);
  const runLen = 9.6 - BAR.front - 0.4;
  const runGeo = new THREE.PlaneGeometry(2 * RUN, runLen, 2, 30).rotateX(-Math.PI / 2);
  runGeo.translate(0, 0.006, (9.6 + BAR.front + 0.4) / 2);
  {
    const p = runGeo.attributes.position;
    const uv = runGeo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + RUN) / (2 * RUN), p.getZ(i) / (8 * RUN));
  }
  const runMat = lit(new THREE.MeshStandardMaterial({ map: texRunner(kit, high), roughness: 0.95, envMapIntensity: 0.25 }), false, true);
  meshOf(runGeo, runMat, false);

  // merged static parts (the trim also takes the car's own occlusion)
  for (const k in bins) meshOf(bins[k].build(k === "trim" ? carAO : null), mats[k], k !== "china" && k !== "bottles" && k !== "paper");
  const linenMat = lit(new THREE.MeshStandardMaterial({ map: texLinen(kit, S / 2), vertexColors: true, roughness: 0.82, side: THREE.DoubleSide, envMapIntensity: 0.4 }));
  meshOf(linenGeo, linenMat);
  const glowMesh = new THREE.Mesh(mergeGeometries(glows), glowMaterial(fog));
  car.add(glowMesh);

  // the windows
  const NREF = 9 + 6 + (high ? 10 : 0);
  const glassMat = glassMaterial(fog, high, NREF);
  const glass = new THREE.Mesh(buildGlass(), glassMat);
  glass.frustumCulled = false;
  car.add(glass);
  const refl = glassMat.uniforms.uRef.value;
  MODS.forEach((z, i) => refl[9 + i].set(0, CROWN - 0.1, z, 1.5));
  if (high) PIERS.forEach((z, i) => {
    refl[15 + i * 2].set(-W + 0.1, 1.66, z, 1.2);
    refl[16 + i * 2].set(W - 0.1, 1.66, z, 1.2);
  });

  // steam over the cup
  const steam = new THREE.Mesh(steamGeometry(props.steam), steamMaterial());
  steam.frustumCulled = false;
  car.add(steam);

  // ---- seats, chairs, lamps
  const seats = makeSeats();
  const n = seats.length;
  const chairGeo = armchairGeometry();
  const chairs = new THREE.InstancedMesh(chairGeo.velvet, mats.velvet, n);
  const legs = new THREE.InstancedMesh(chairGeo.wood, mats.trim, n);
  chairs.castShadow = legs.castShadow = chairs.receiveShadow = legs.receiveShadow = true;
  const lampGeo = lampGeometry();
  const lampBrass = new THREE.InstancedMesh(lampGeo, mats.brass, NL);
  const shadeGeo = shadeGeometry();
  const shadeOn = new THREE.InstancedBufferAttribute(new Float32Array(NL), 1);
  shadeGeo.setAttribute("aK", shadeOn);
  const shades = new THREE.InstancedMesh(shadeGeo, shadeMaterial(fog), NL);
  lampBrass.castShadow = shades.castShadow = true;
  const nFloor = n + 8 + STOOLS.length;
  const nContact = nFloor + props.contacts.length;
  const contactGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  contactGeo.setAttribute("aK", new THREE.InstancedBufferAttribute(new Float32Array(nContact).fill(0.55).fill(0.38, nFloor), 1));
  const contact = new THREE.InstancedMesh(contactGeo, contactMaterial(), nContact);
  car.add(chairs, legs, lampBrass, shades, contact);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const yAxis = V3(0, 1, 0);
  const pv = V3();
  const one = V3(1, 1, 1);
  const flat = (x, y, z, yaw, sx, sz) => m4.compose(pv.set(x, y, z), q.setFromAxisAngle(yAxis, yaw), V3(sx, 1, sz));
  for (let b = 0; b < 8; b++) contact.setMatrixAt(n + b, flat((b < 4 ? -1 : 1) * 1.02, 0.004, BAYS[b % 4], 0, 0.42, 0.42));
  STOOLS.forEach((x, i) => contact.setMatrixAt(n + 8 + i, flat(x, 0.004, STOOL_Z, 0, 0.5, 0.5)));
  // what stands on the linen and the counter sits in a little shade of its own
  props.contacts.forEach(([x, y, z, sx, sz, yaw = 0], i) => contact.setMatrixAt(nFloor + i, flat(x, y + 0.0015, z, yaw, sx, sz)));
  const lampBase = [];
  for (let i = 0; i < NL; i++) {
    const x = i < 8 ? lampP[i].x : lampP[8].x;
    const z = i < 8 ? lampP[i].z : lampP[8].z;
    const y = i < 8 ? TOP : BAR.top;
    lampBase.push([x, y, z]);
    m4.compose(pv.set(x, y, z), q.identity(), one);
    lampBrass.setMatrixAt(i, m4);
    shades.setMatrixAt(i, m4);
  }
  shadeOn.array[8] = 0.6;
  lampBrass.instanceMatrix.needsUpdate = true;

  // ---- real lights: the moon (the one shadow), a dim sky fill, and a warm light over each row of tables
  const moon = new THREE.DirectionalLight(PAL.moon, 4.5);
  moon.position.copy(MOON_LIGHT).multiplyScalar(25);
  moon.castShadow = true;
  moon.shadow.mapSize.set(high ? 2048 : 1024, high ? 2048 : 1024);
  Object.assign(moon.shadow.camera, { left: -10.8, right: 10.8, top: 4.4, bottom: -4.4, near: 14, far: 38 });
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.02;
  moon.shadow.radius = 2.5;
  group.add(moon, moon.target);
  const hemi = new THREE.HemisphereLight(0x5a6888, 0x2a1a12, 0.4);
  group.add(hemi);
  const rows = BAYS.map((z) => {
    const l = new THREE.PointLight(PAL.lamp, 0, 3.4, 2);
    l.position.set(0, 1.05, z); // face height: a three-quarter light on every face at the row
    car.add(l);
    return l;
  });

  // ---- occupancy: lamps fade on, chairs come in to the table
  const level = new Float32Array(n);
  const target = new Float32Array(n);
  const from = new Float32Array(n);
  const since = new Float32Array(n);
  const jitter = kit.rng("chairs");
  const lean = seats.map(() => (jitter() - 0.5) * 0.08);
  const tableK = new Float32Array(8);
  let lastT = 0;
  let dirty = true;
  const apply = () => {
    seats.forEach((s, i) => {
      const k = level[i];
      const fx = Math.sin(s.yaw);
      const fz = Math.cos(s.yaw);
      const aisle = -Math.sign(s.x);
      // an empty chair sits back from the table and turned a little towards the aisle
      const pull = mix(0.075, 0, k);
      const turn = mix(0.1 + lean[i], 0, k) * aisle * fz;
      const cx = s.x - fx * pull + aisle * mix(0.025, 0, k);
      const cz = s.z - fz * pull;
      m4.compose(pv.set(cx, 0, cz), q.setFromAxisAngle(yAxis, s.yaw + turn), one);
      chairs.setMatrixAt(i, m4);
      legs.setMatrixAt(i, m4);
      contact.setMatrixAt(i, flat(cx, 0.004, cz - fz * 0.04, s.yaw + turn, 0.74, 0.7));
    });
    for (let b = 0; b < 8; b++) {
      tableK[b] = Math.max(level[2 * b], level[2 * b + 1]);
      lampP[b].w = tableK[b];
      shadeOn.array[b] = tableK[b];
      refl[b].set(lampP[b].x, LAMP.bulb + 0.02, lampP[b].z, 3.2 * tableK[b]);
      glassMat.uniforms.uWinLamp.value[(b < 4 ? 0 : 6) + 1 + (b % 4)] = tableK[b];
    }
    refl[8].set(lampP[8].x, lampP[8].y + 0.02, lampP[8].z, 1.2);
    chairs.instanceMatrix.needsUpdate = legs.instanceMatrix.needsUpdate = contact.instanceMatrix.needsUpdate = true;
    shadeOn.needsUpdate = true;
    dirty = false;
  };
  apply();

  const shots = {
    wide: { pos: [0.12, 1.36, 9.55], look: [-0.04, 1.16, -6.0], fov: 46 },
    phone: { pos: [0.0, 1.9, 7.1], look: [0.0, 0.6, -6.0], fov: 22 },
    drift: [
      // above the aisle, at least 1.2 m from every head
      { pos: [0.0, 1.95, 8.9], look: [-0.25, 1.0, 0.0], fov: 50 },
      { pos: [0.05, 2.0, 3.0], look: [-1.1, 0.85, -0.8], fov: 50 },
      { pos: [-0.05, 2.0, -2.9], look: [1.0, 0.9, -5.5], fov: 50 },
      { pos: [0.0, 1.9, -7.4], look: [0.2, 1.1, 2.0], fov: 52 },
      { pos: [0.1, 2.05, 0.0], look: [-0.9, 1.3, -4.0], fov: 48 },
    ],
  };
  const reducedDist = 1234.5;
  const roll = (t) => {
    // a slow sway, and now and then a soft jolt that rings down
    let j = 0;
    const k = Math.floor(t / 23);
    for (let i = k - 1; i <= k; i++) {
      const h = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const t0 = i * 23 + 9 * (h < 0 ? h + 1 : h);
      const u = t - t0;
      if (u > 0) j += Math.exp(-u * 2.6) * Math.sin(u * 11);
    }
    return 0.0011 * Math.sin(t * 0.83 + 0.4) + 0.0006 * Math.sin(t * 1.91 + 1.3) + 0.0016 * j;
  };
  const tick = (t) => {
    // the rail joints: two soft knocks every 25 m, one per bogie
    const u = (t * SPEED) % 25;
    return Math.exp(-u * 3) + Math.exp(-Math.max(0, u - 14) * 3) * (u > 14 ? 1 : 0);
  };
  const tmpA = new THREE.Matrix4();
  const tmpB = new THREE.Matrix4();

  return {
    group,
    seats,
    staff: STAFF,
    background: new THREE.Color(PAL.night),
    environment: env,
    fog: new THREE.FogExp2(PAL.fog, fog.density),
    look: {
      toneMapping: THREE.ACESFilmicToneMapping,
      exposure: 1.16,
      bloom: { strength: 0.62, radius: 0.6, threshold: 0.85 },
      grade: { vignette: 0.32, grain: 0.03, warmth: 0.05 },
    },
    shots,
    seatView(seat) {
      const fx = Math.sin(seat.yaw);
      const fz = Math.cos(seat.yaw);
      const ax = -Math.sign(seat.x);
      // over the aisle-side shoulder: the table below, the person opposite, the window beside them
      return {
        pos: [seat.x + ax * 0.46 - fx * 0.36, 1.5, seat.z - fz * 0.36],
        look: [seat.x - ax * 0.25 + fx * 2.1, 0.72, seat.z + fz * 2.1],
        fov: 52,
      };
    },
    bounds: { min: [-1.2, 1.2, -8.1], max: [1.2, 2.3, 9.6] }, // the aisle's air, above the chairs and lamps
    ambience: { rain: 0, tone: "train" },
    walkable(x, z) {
      const ax = Math.abs(x);
      if (z > L - 0.3 || z < -L + 0.3 || ax > W - 0.25) return false;
      if (z < 5.35 && z > -5.35) return ax < 0.33;
      if (z >= 5.35) {
        if (z > 8.3 && (x < -0.8 || x > 0.55)) return false;
        if (z > 6.45 && z < 8.05 && ax > 0.84) return false;
        return true;
      }
      if (z < BAR.front + 0.3) return false;
      for (let i = 0; i < STOOLS.length; i++) if (Math.abs(x - STOOLS[i]) < 0.42 && Math.abs(z - STOOL_Z) < 0.42) return false;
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
      const calm = info.reduced ? 0 : 1;
      // the car rocks about the seat line; the figures stay where they are
      const r = roll(t) * calm;
      const knock = tick(t) * calm;
      car.matrix.makeTranslation(0, 0.42 + knock * 0.0007, 0).multiply(tmpA.makeRotationZ(r)).multiply(tmpB.makeTranslation(0, -0.42, 0));
      car.matrixWorldNeedsUpdate = true;
      // the shades tremble with it
      for (let i = 0; i < NL; i++) {
        const [x, y, z] = lampBase[i];
        const w = calm * (r * 3.5 + knock * 0.006 * Math.sin(t * 31 + i));
        m4.makeTranslation(x, y + 0.29, z).multiply(tmpA.makeRotationZ(w)).multiply(tmpB.makeRotationX(w * 0.6 * Math.sin(i * 2.1))).multiply(tmpB.makeTranslation(0, -0.29, 0));
        shades.setMatrixAt(i, m4);
      }
      shades.instanceMatrix.needsUpdate = true;
      // the line curves gently one way and back, so the moon drifts along the windows and its light across the tables
      const curve = info.reduced ? 0.08 : 0.08 + 0.07 * Math.sin(t * 0.047 + 0.6) + 0.03 * Math.sin(t * 0.019 + 2.1);
      swing(glassMat.uniforms.uMoon.value, MOON, curve);
      swing(moon.position, MOON_LIGHT, curve).multiplyScalar(25);
      glassMat.uniforms.uCurve.value = curve;
      // the world outside
      const dist = info.reduced ? reducedDist : SPEED * t;
      const off = glassMat.uniforms.uOff.value;
      for (let i = 0; i < LATTICE.length; i++) {
        const x = dist / LATTICE[i];
        const c = Math.floor(x);
        off[i].set(((c % WRAP) + WRAP) % WRAP, x - c);
      }
      glassMat.uniforms.uT.value = t % 3600;
      glassMat.uniforms.uFall.value = (0.9 * t * calm) % 2867.2; // a whole number of every snow layer's cells
      steam.material.uniforms.uT.value = t % 3600;
      // the warm light over each row of tables (it is what lights the figures) follows its lamps
      for (let i = 0; i < 4; i++) rows[i].intensity = 0.15 + 0.6 * (tableK[i] + tableK[i + 4]);
    },
    detail(k) {
      glassMat.uniforms.uDetail.value = k >= 0.5 ? 1 : 0.4;
      steam.visible = k >= 0.6;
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
