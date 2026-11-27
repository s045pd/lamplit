/*! Lamplit 1.4.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// Lamplit deskmates: the little people studying in the rooms.
//
// A deskmate is a soft vinyl toy about 1.2 m tall made of rigid parts (head
// with a drawn face, hair, top, sleeves, hands, legs) plus the desk props of
// their subject. A hand is one part too: its fingers are modelled into a few
// hand shapes (relaxed, flat, on keys, round a pen, round a mug, open) and a
// pose picks one. Every part of every figure is an instance in ONE
// BatchedMesh with one material (per-vertex data tells vinyl, fabric, paper and
// glaze apart): one draw call, plus one per shadow light, however many people
// sit down. Screens are one instanced mesh, the plates above heads another.
// Poses are a pure function of the stage time t, the person's seeded rhythm and
// the t a state or pulse began, solved into arm IK and part matrices.
// The room's staff (room.staff: a librarian, a steward, a barista) are the same
// toy in a uniform, in the same batch: they walk a loop of stops on the room's
// clock and are never people (no id, seat, plate, count or pick).

import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { seeded, hashSeed } from "../_shared/stage.js";
import { LOOK_RANGES, randomLook, cleanLook } from "./protocol.js";
import { cleanName, flagEmoji, validCountry } from "./names.js";
import CONFIG from "./config.js";

export const LOOKS = LOOK_RANGES;
export { randomLook };

// ==== looks

// Skin tones are evenly spaced in lightness (CIE L* 88 to 27).
const SKIN = ["#f4d7c4", "#dcb399", "#c19171", "#9f6f50", "#7b533a", "#563929"];
const HAIR = ["#211b1a", "#3e2b22", "#6e4a32", "#913f22", "#d4ae6c", "#aaa6a1", "#4c8784", "#c88f99"];
// Mid-value, slightly muted tops that keep their hue under a warm lamp and a cool window.
const TOP = ["#d8c8aa", "#8ea486", "#7b98c6", "#2e4167", "#b65e3d", "#d3a33d", "#3b6450", "#6f4561", "#d49a94", "#3d3c42"];
// Derived from the look, so the same look always makes the same figure.
const TROUSERS = ["#2f3a52", "#3a393e", "#6f6150", "#25242a", "#4a5340"];
const BEANIE = ["#a8462c", "#d3a33d", "#e4d8c0", "#c9a04a", "#2e4167", "#3b6450", "#d8c8aa", "#e6b8a4", "#5c4a6e", "#c0473a"];
const SCARF = ["#7a2f2a", "#e2c45c", "#e9dfcc", "#c0473a", "#33405f", "#2f5a4a", "#d9b48a", "#ead2b8", "#4a3d5c", "#d0a03c"];
const PHONES = ["#efe7da", "#2a2a2e", "#8ea486", "#d97b5f"];
const FRAMES = ["#1f1a19", "#6b3f22", "#b58f4a"];
const SHOES = [["#ece5d8", "#b48655"], ["#5b3a26", "#2b211b"], ["#a8483a", "#efe9df"]];

/** Display names of every look option, in LOOK_RANGES order (for the setup sheet). */
export const LOOK_LABELS = Object.freeze({
	skin: ["Light", "Light warm", "Medium", "Tan", "Brown", "Deep"],
	hair: ["Short", "Crop", "Bob", "Long", "Bun", "Curls", "Side part", "Beanie"],
	hairColor: ["Black", "Dark brown", "Brown", "Auburn", "Blonde", "Grey", "Teal", "Dusty pink"],
	top: ["Hoodie", "Jumper", "Cardigan", "Shirt"],
	topColor: ["Oat", "Sage", "Cornflower", "Navy", "Terracotta", "Mustard", "Pine", "Plum", "Rose", "Charcoal"],
	extra: ["None", "Glasses", "Headphones", "Scarf", "Round glasses + scarf"],
});

/** CSS colour of a colour option ("skin", "hairColor", "topColor"); null for shape parts. */
export function swatch(part, index) {
	const list = part === "skin" ? SKIN : part === "hairColor" ? HAIR : part === "topColor" ? TOP : null;
	return list && Number.isInteger(index) && index >= 0 && index < list.length ? list[index] : null;
}

// ==== math

const { sin, cos, abs, floor, max, min, exp, sign, atan2, round, hypot, sqrt, PI } = Math;
const TAU = PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const mix = (a, b, k) => a + (b - a) * k;
const sstep = (a, b, x) => {
	const t = clamp((x - a) / (b - a), 0, 1);
	return t * t * (3 - 2 * t);
};
const fract = (x) => x - floor(x);
/** 1 inside [a, b], 0 outside, eased over e at both ends. */
const win = (x, a, b, e) => sstep(a, a + e, x) * (1 - sstep(b - e, b, x));
function hash(n, seed) {
	let h = Math.imul((n | 0) ^ Math.imul(seed | 0, 0x9e3779b1), 0x85ebca6b);
	h ^= h >>> 13;
	h = Math.imul(h, 0xc2b2ae35);
	h ^= h >>> 16;
	return (h >>> 0) / 4294967296;
}
/** Smooth 1-D value noise in -1..1. */
function noise(x, seed) {
	const i = floor(x);
	const f = x - i;
	const u = f * f * (3 - 2 * f);
	return (hash(i, seed) * (1 - u) + hash(i + 1, seed) * u) * 2 - 1;
}

// ==== geometry

const AT = 2048; // crowd atlas design size; phones draw it at half size
const WHITE_UV = [1072 / AT, 40 / AT];
const FACE = 256; // face cell size; eight cells in the atlas's top-left corner
const KEEP = new Set(["position", "normal", "uv", "color", "aMat"]);
const _v = new THREE.Vector3();
const seg = (n, q) => max(3, round(n * q));

function warp(geo, fn) {
	const p = geo.attributes.position;
	for (let i = 0; i < p.count; i++) {
		fn(_v.fromBufferAttribute(p, i));
		p.setXYZ(i, _v.x, _v.y, _v.z);
	}
	return geo;
}

/** Merge shapes, weld their seams and give them smooth normals (uvs dropped). */
function fuse(list) {
	for (const g of list) for (const k of Object.keys(g.attributes)) if (k !== "position") g.deleteAttribute(k);
	const w = mergeVertices(list.length > 1 ? mergeGeometries(list) : list[0], 1e-5);
	w.computeVertexNormals();
	return w;
}

/**
 * The attributes every crowd geometry shares: vertex colour, aMat (roughness,
 * clearcoat, sheen, kind: 0 fixed colour, 1 tinted by the instance colour,
 * 2 tinted skin with the face atlas) and atlas uvs (the white block unless mapped).
 */
function part(geo, o) {
	const n = geo.attributes.position.count;
	if (!geo.index) {
		const a = new Uint32Array(n);
		for (let i = 0; i < n; i++) a[i] = i;
		geo.setIndex(new THREE.BufferAttribute(a, 1));
	}
	if (!geo.attributes.normal) geo.computeVertexNormals();
	const p = geo.attributes.position;
	if (!geo.attributes.color) {
		const c = new THREE.Color(o.color ?? "#ffffff");
		const col = new Float32Array(n * 3);
		for (let i = 0; i < n; i++) {
			const k = o.shade ? o.shade(p.getX(i), p.getY(i), p.getZ(i)) : 1;
			col[i * 3] = c.r * k;
			col[i * 3 + 1] = c.g * k;
			col[i * 3 + 2] = c.b * k;
		}
		geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
	}
	if (!o.mapped) {
		const uv = new Float32Array(n * 2);
		for (let i = 0; i < n; i++) {
			uv[i * 2] = WHITE_UV[0];
			uv[i * 2 + 1] = WHITE_UV[1];
		}
		geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
	}
	const m = new Float32Array(n * 4);
	for (let i = 0; i < n; i++) {
		m[i * 4] = o.rough ?? 0.6;
		m[i * 4 + 1] = o.coat ?? 0;
		m[i * 4 + 2] = o.sheen ?? 0;
		m[i * 4 + 3] = o.kind ?? 1;
	}
	geo.setAttribute("aMat", new THREE.BufferAttribute(m, 4));
	for (const k of Object.keys(geo.attributes)) if (!KEEP.has(k)) geo.deleteAttribute(k);
	return geo;
}

// surfaces
const SKIN_S = { rough: 0.5, coat: 0.2, kind: 1 };
const HAIR_S = { rough: 0.56, coat: 0.18, kind: 1 };
const KNIT = { rough: 0.93, sheen: 0.85, kind: 1 };
const FLEECE = { rough: 0.88, sheen: 0.6, kind: 1 };
const COTTON = { rough: 0.74, sheen: 0.35, kind: 1 };
const DENIM = { rough: 0.86, sheen: 0.3, kind: 1 };
const fixed = (color, rough = 0.55, coat = 0.2) => ({ color, rough, coat, kind: 0 });
const PAPER = { rough: 0.82, kind: 0, mapped: true };

function ell(rx, ry, rz, x, y, z, q, ws = 20, hs = 14) {
	const g = new THREE.SphereGeometry(1, seg(ws, q), seg(hs, q));
	g.scale(rx, ry, rz);
	return g.translate(x, y, z);
}
/** A capsule along +Y from 0 to len with end radii r0 and r1 (a lathe). */
function pill(len, r0, r1, q, rs = 10) {
	const pts = [];
	for (let i = 0; i <= 4; i++) {
		const a = -PI / 2 + (i / 4) * (PI / 2);
		pts.push(new THREE.Vector2(cos(a) * r0 + 1e-5, sin(a) * r0));
	}
	for (let i = 0; i <= 4; i++) {
		const a = (i / 4) * (PI / 2);
		pts.push(new THREE.Vector2(cos(a) * r1 + 1e-5, len + sin(a) * r1));
	}
	return new THREE.LatheGeometry(pts, seg(rs, q));
}
/** Turn a +Y part so it runs from a towards b. */
function along(geo, ax, ay, az, bx, by, bz) {
	const d = new THREE.Vector3(bx - ax, by - ay, bz - az).normalize();
	geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d));
	return geo.translate(ax, ay, az);
}
function tube(points, r, q, closed = false, rs = 6, per = 2) {
	const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])), closed);
	return new THREE.TubeGeometry(curve, seg(points.length * per, q), r, seg(rs, q), closed);
}
/** A grid surface: fn(u, v, out) for u, v in 0..1; closed joins u = 1 to u = 0. */
function surface(cols, rows, fn, closed = true) {
	const nu = closed ? cols : cols + 1;
	const pos = [];
	const idx = [];
	for (let j = 0; j <= rows; j++)
		for (let i = 0; i < nu; i++) {
			fn(i / cols, j / rows, _v);
			pos.push(_v.x, _v.y, _v.z);
		}
	for (let j = 0; j < rows; j++)
		for (let i = 0; i < cols; i++) {
			const i1 = closed ? (i + 1) % cols : i + 1;
			const a = j * nu + i;
			const b = j * nu + i1;
			const c = (j + 1) * nu + i;
			const d = (j + 1) * nu + i1;
			idx.push(a, b, c, b, d, c);
		}
	const g = new THREE.BufferGeometry();
	g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
	g.setIndex(idx);
	return g;
}

// Body layout, seat-local metres: y = 0 on the chair seat, +Z towards the desk,
// +X is the figure's left. Seated: shoulders 0.80 m and head centre 1.01 m above the floor.
const BODY = {
	spine: [0, 0.06, -0.02], // torso pivot (lower back)
	neck: 0.352, // neck pivot above the torso pivot
	shoulder: [0.152, 0.285, -0.004], // torso space, x mirrored
	upper: 0.16,
	fore: 0.15,
	knee: [0.074, 0.066, 0.212],
};
const T_HEAD = new THREE.Matrix4().makeTranslation(0, 0.182, 0.012); // head centre from the neck pivot

// ---- head: a soft pebble, fuller at the cheeks, a flat drawn face
const HR = [0.19, 0.176, 0.168];
function headAt(v) {
	const y = v.y;
	const full = 1 + 0.07 * sstep(0.3, -0.5, y) - 0.09 * sstep(-0.6, -1, y);
	v.x *= HR[0] * full;
	v.z *= HR[2] * (1 + 0.03 * sstep(0.3, -0.5, y));
	if (v.z > 0) v.z *= 1 - 0.08 * (v.z / HR[2]) ** 2;
	v.y *= HR[1];
	return v;
}
function headGeo(q) {
	const skull = warp(new THREE.SphereGeometry(1, seg(32, q), seg(24, q)), headAt);
	const ears = [-1, 1].map((s) => ell(0.02, 0.034, 0.028, s * 0.186, -0.018, -0.008, q, 10, 7));
	const neck = new THREE.CylinderGeometry(0.05, 0.056, 0.11, seg(12, q), 1, true).translate(0, -0.2, -0.008);
	const g = fuse([skull, ...ears, neck]);
	// planar face uvs into face cell 0; the sides and back point at the cell's clear border
	const p = g.attributes.position;
	const uv = new Float32Array(p.count * 2);
	for (let i = 0; i < p.count; i++) {
		const x = p.getX(i);
		let u = 0.5 + x / 0.4;
		if (p.getZ(i) < 0.03 || abs(x) > 0.17) u = x > 0 ? 0.996 : 0.004;
		uv[i * 2] = (u * FACE) / AT;
		uv[i * 2 + 1] = (clamp(0.5 - p.getY(i) / 0.4, 0.004, 0.996) * FACE) / AT;
	}
	g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
	return part(g, { ...SKIN_S, kind: 2, mapped: true });
}

// ---- hair: a cap over the head. Each style gives its hairline as a polar
// angle e(ph) (0 at the crown; ph is the azimuth, 0 at the face, +-PI at the
// back) and its thickness t(th, ph, edge). The cap's last grid row lies
// exactly on the hairline and a rolled lip tucks under it, so edges stay clean.
const hairline = (ph, front, side, back) => {
	const a = abs(ph);
	return a < PI / 2 ? mix(front, side, sstep(0, PI / 2, a)) : mix(side, back, sstep(PI / 2, PI, a));
};
// fine strands, faded out at the crown so they do not pinch into a star
const strands = (th, ph, k, amp) => amp * sin(ph * k + th * 4) * sstep(0.25, 0.9, th); // k <= 13 on a 40-column cap
const STYLES = [
	// short: a soft cap with a fringe swept to one side
	{
		e: (ph) => hairline(ph, 0.74 + 0.3 * sstep(0.45, -0.55, ph) * win(ph, -1.3, 1.3, 0.5), 1.3, 1.9),
		t: (th, ph) => mix(0.03, 0.016, sstep(0.6, 1.8, th)) + strands(th, ph, 11, 0.0026),
		taper: 1,
	},
	// crop: close cut with a small quiff
	{
		e: (ph) => hairline(ph, 0.62, 1.22, 1.78),
		t: (th, ph) => 0.012 + 0.026 * exp(-(((th - 0.5) / 0.22) ** 2) - (ph / 0.6) ** 2) - 0.004 * sstep(0.9, 1.6, th) + strands(th, ph, 13, 0.0012),
		taper: 1,
	},
	// bob: a straight fringe at the brows, jaw length, blunt ends
	{ e: (ph) => hairline(ph, 1.06, 2.05, 2.12), t: (th, ph) => 0.03 + 0.02 * sstep(1.3, 2.0, th) + strands(th, ph, 12, 0.0024), hang: 1 },
	// long: a centre part and face-framing lengths (the back drape is its own part)
	{
		e: (ph) => min(hairline(ph, 0.66, 2.0, 2.5) + 0.45 * win(abs(ph), 0.78, 1.7, 0.25), 2.5),
		t: (th, ph) => 0.026 + 0.016 * sstep(1.2, 2.2, th) - 0.007 * exp(-((ph / 0.06) ** 2)) * sstep(1.0, 0.2, th) + strands(th, ph, 12, 0.0022),
		hang: 1,
	},
	// bun: smooth and pulled back (the bun is added on top)
	{ e: (ph) => hairline(ph, 0.6, 1.28, 1.95), t: (th, ph) => 0.016 + strands(th, ph, 13, 0.0016), taper: 0.6 },
	// curls: a round cloud
	{
		e: (ph) => hairline(ph, 0.86, 1.6, 2.08),
		t: (th, ph) => 0.062 + 0.011 * sin(th * 11) * sin(ph * 9 * sin(th) + th * 3) * sstep(0.1, 0.4, th),
		taper: 0.5,
	},
	// side part with a swoop across the forehead
	{
		e: (ph) => hairline(ph, 0.6 + 0.34 * sstep(0.25, -0.6, ph) * win(ph, -1.6, 1.0, 0.4), 1.3, 1.9),
		t: (th, ph) => 0.022 + 0.024 * sstep(0.5, -0.9, ph) * sstep(1.4, 0.4, th) - 0.007 * exp(-(((ph - 0.55) / 0.06) ** 2)) * sstep(1.1, 0.3, th) + strands(th, ph, 10, 0.0024),
		taper: 0.8,
	},
	// beanie: ribbed brim, a little slouch at the crown (hair tufts are a second part)
	{
		e: (ph) => hairline(ph, 1.0, 1.4, 1.62),
		t: (th, ph, edge) => {
			const band = sstep(edge - 0.32, edge - 0.26, th);
			return 0.034 + 0.013 * band + 0.016 * sstep(0.7, 0.0, th);
		},
	},
];
// hair showing under the beanie: only the band below the brim is built
const TUFTS = { e: (ph) => hairline(ph, 1.0, 1.55, 2.0), from: (ph) => hairline(ph, 1.0, 1.4, 1.62) - 0.25, t: (th, ph) => 0.018 + strands(th, ph, 12, 0.004), taper: 1 };

function shellGeo(st, q) {
	const rows = seg(st.from ? 6 : 20, q);
	const n = new THREE.Vector3();
	const e = new THREE.Vector3();
	// rows 0..rows run from the crown to the hairline; two more make the lip
	const g = surface(seg(40, q), rows + 2, (u, v, o) => {
		const ph = (u - 0.5) * TAU;
		const edge = st.e(ph);
		const th0 = st.from ? st.from(ph) : 0;
		const r = rows + 2 - round(v * (rows + 2)); // the grid runs up from the lip, for outward winding
		const th = r <= rows ? mix(th0, edge, r / rows) : edge + 0.012;
		const t0 = st.t(min(th, edge), ph, edge) * (st.taper ? mix(1 - 0.6 * st.taper, 1, sstep(edge, edge - 0.3, th)) : 1);
		const t = r <= rows ? t0 : r === rows + 1 ? t0 * 0.45 : -0.005;
		o.set(sin(th) * sin(ph), cos(th), sin(th) * cos(ph));
		headAt(o);
		n.copy(o).normalize();
		o.addScaledVector(n, t);
		if (st.hang && n.y < 0) {
			// long styles fall straight down from the widest part of the head
			e.set(sin(ph), 0, cos(ph));
			headAt(e);
			const rr = hypot(e.x, e.z);
			const k = sstep(-0.05, -0.6, n.y);
			o.x = mix(o.x, e.x * (1 + t / rr), k);
			o.z = mix(o.z, e.z * (1 + t / rr), k);
		}
	});
	return fuse([g]);
}
function hairGeo(style, q) {
	const list = [part(shellGeo(STYLES[style], q), style === 7 ? KNIT : HAIR_S)];
	if (style === 4) {
		// the bun at the crown, sculpted in rings, with a tie
		const dir = new THREE.Vector3(0, 0.82, -0.57).normalize();
		const base = headAt(dir.clone());
		const bun = ell(0.07, 0.064, 0.07, 0, 0, 0, q, 16, 12);
		warp(bun, (v) => v.multiplyScalar(1 + 0.04 * sin(atan2(v.x, v.z) * 7 + v.y * 60)));
		bun.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
		bun.translate(base.x + dir.x * 0.075, base.y + dir.y * 0.075, base.z + dir.z * 0.075);
		const tie = new THREE.TorusGeometry(0.046, 0.01, seg(6, q), seg(16, q)).rotateX(PI / 2);
		tie.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
		tie.translate(base.x + dir.x * 0.022, base.y + dir.y * 0.022, base.z + dir.z * 0.022);
		list.push(part(fuse([bun]), HAIR_S), part(fuse([tie]), fixed("#c0473a", 0.6)));
	}
	return list.length > 1 ? mergeGeometries(list) : list[0];
}
/** Long hair's back drape: a soft slab bent round the back, blunt cut, on the torso so it lies on the back when the head bows. */
function drapeGeo(q) {
	const g = new THREE.SphereGeometry(1, seg(20, q), seg(16, q));
	warp(g, (v) => {
		const px = sign(v.x) * abs(v.x) ** 0.4;
		const py = v.y > 0 ? v.y : -(abs(v.y) ** 0.45);
		const a = (px * (0.11 + 0.012 * (1 - py))) / 0.2;
		const r = 0.2 + v.z * 0.026 + 0.003 * sin(px * 19);
		const y = py * 0.13 + 0.34 - 0.01 * sstep(-0.6, -1, py) * (0.5 + 0.5 * sin(px * 11));
		v.set(sin(a) * r, y, -cos(a) * r + 0.07);
	});
	return part(fuse([g]), HAIR_S);
}

// ---- torso: a soft rounded bell, boxy at the shoulders, domed into the neck
function torsoAt(u, v, inflate, o) {
	const a = u * TAU;
	const y = -0.07 + v * 0.44;
	let rx = mix(0.122, 0.147, sstep(0.05, 0.72, v)) + inflate;
	let rz = mix(0.098, 0.108, sstep(0.05, 0.5, v)) - 0.006 * sstep(0.62, 0.8, v) + inflate;
	if (v > 0.78) {
		const s = sqrt(max(0, 1 - ((v - 0.78) / 0.22) ** 2));
		rx *= s;
		rz *= s;
	}
	if (v < 0.1) {
		const s = sqrt(max(0, 1 - ((0.1 - v) / 0.1) ** 2));
		rx *= s;
		rz *= s;
	}
	const sa = sin(a);
	const ca = cos(a);
	o.set(rx * sign(sa) * abs(sa) ** 0.82, y, rz * sign(ca) * abs(ca) ** 0.82 + 0.01 * v);
}
/** The torso surface with a bump(x, y, front) in metres along the outward normal. */
function torsoSurface(q, inflate, bump, open = null) {
	return surface(seg(32, q), seg(20, q), (u, v, o) => {
		const a0 = open ? open(v) : 0;
		const uu = open ? (a0 + u * (TAU - 2 * a0)) / TAU : u;
		torsoAt(uu, v, inflate, o);
		if (bump) {
			const a = uu * TAU;
			const d = bump(o.x, o.y, max(0, cos(a)), a);
			o.x += sin(a) * d;
			o.z += cos(a) * d;
		}
	}, !open);
}
// knit ribbing is painted, not modelled: alternate columns of a ring are shaded darker
const ribShade = (n, lo = 0.84) => (x, y, z) => (round((atan2(x, z) / TAU) * n + 64) % 2 ? lo : 1);
const hem = (y) => 0.0035 * win(y, 0.07, 0.11, 0.006);
function ring(r, tubeR, y, q, sides = 28, rs = 8) {
	return new THREE.TorusGeometry(r, tubeR, seg(rs, q), seg(sides, q)).rotateX(PI / 2).translate(0, y, 0);
}

function torsoGeo(top, q) {
	const out = [];
	if (top === 0) {
		// hoodie: roomy fleece, kangaroo pocket, hood lying on the back, drawstrings
		out.push(part(fuse([torsoSurface(q, 0.014, (x, y, f) => 0.006 * f * win(x, -0.09, 0.09, 0.012) * win(y, 0.1, 0.2, 0.012) + hem(y))]), FLEECE));
		const hood = surface(seg(24, q), seg(9, q), (u, w, o) => {
			const a = u * TAU;
			const b = w * TAU;
			const back = sstep(0.2, 1, -cos(a));
			const R = 0.084 + 0.016 * back;
			const r = 0.016 + 0.03 * back;
			const rr = R + r * cos(b);
			o.set(sin(a) * rr, 0.338 - 0.04 * back + r * sin(b) * 0.75, cos(a) * rr - 0.028 * back);
		});
		out.push(part(fuse([hood]), FLEECE));
		for (const s of [-1, 1]) {
			out.push(part(fuse([tube([[s * 0.026, 0.336, 0.084], [s * 0.03, 0.29, 0.122], [s * 0.034, 0.232, 0.132]], 0.0042, q)]), fixed("#efe6d6", 0.7)));
			out.push(part(fuse([ell(0.006, 0.013, 0.006, s * 0.034, 0.224, 0.132, q, 8, 6)]), fixed("#ddd0bb", 0.4, 0.4)));
		}
	} else if (top === 1) {
		// jumper: cable knit down the front, ribbed crew neck and hem
		const cable = (x, y, f) => {
			const dx = abs(abs(x) - 0.05);
			return 0.0045 * f * sstep(0.018, 0.004, dx) * (0.55 + 0.45 * sin(y * 60 + sign(x) * dx * 160));
		};
		out.push(part(fuse([torsoSurface(q, 0.009, (x, y, f) => cable(x, y, f) + hem(y))]), KNIT));
		out.push(part(fuse([ring(0.058, 0.017, 0.343, q)]), { ...KNIT, shade: ribShade(28, 0.8) }));
	} else if (top === 2) {
		// cardigan open over a cream tee, button band, horn buttons
		const open = (v) => mix(0.16, 0.52, sstep(0.42, 0.95, v));
		out.push(part(fuse([torsoSurface(q * 0.7, 0.004, null)]), { ...fixed("#ece3d2", 0.78, 0), sheen: 0.3 }));
		out.push(part(fuse([torsoSurface(q, 0.013, (x, y) => hem(y), open)]), KNIT));
		for (const s of [-1, 1]) {
			const pts = [];
			for (let i = 0; i <= 10; i++) {
				const v = mix(0.32, 0.97, i / 10);
				const a = open(v) / TAU;
				torsoAt(s > 0 ? a : 1 - a, v, 0.015, _v);
				pts.push([_v.x, _v.y, _v.z]);
			}
			out.push(part(fuse([tube(pts, 0.0068, q)]), { ...KNIT, shade: () => 0.92 }));
			if (s > 0)
				for (let i = 0; i < 4; i++) {
					const v = 0.4 + i * 0.12;
					const a = open(v) + 0.045;
					torsoAt(a / TAU, v, 0.021, _v);
					const b = new THREE.CylinderGeometry(0.0085, 0.0085, 0.004, seg(12, q));
					along(b, _v.x, _v.y, _v.z, _v.x + sin(a), _v.y, _v.z + cos(a));
					out.push(part(fuse([b]), fixed("#4a3426", 0.35, 0.5)));
				}
		}
	} else {
		// collared shirt: placket, chest pocket, a soft collar
		const bump = (x, y, f) => 0.003 * f * win(x, -0.013, 0.013, 0.003) * win(y, 0.08, 0.33, 0.01) + 0.0035 * f * win(x, 0.036, 0.096, 0.004) * win(y, 0.17, 0.245, 0.004);
		out.push(part(fuse([torsoSurface(q, 0.006, bump)]), COTTON));
		out.push(part(fuse([ring(0.056, 0.012, 0.35, q)]), COTTON));
		for (const s of [-1, 1]) {
			const c = ell(0.034, 0.008, 0.044, 0, 0, 0, q, 12, 8);
			c.rotateX(-0.95).rotateY(s * 0.55).rotateZ(-s * 0.25).translate(s * 0.036, 0.322, 0.078);
			out.push(part(fuse([c]), COTTON));
		}
		for (let i = 0; i < 3; i++) {
			torsoAt(0, 0.55 + i * 0.12, 0.009, _v);
			out.push(part(fuse([new THREE.CylinderGeometry(0.0055, 0.0055, 0.003, seg(10, q)).rotateX(PI / 2).translate(0, _v.y, _v.z + 0.001)]), fixed("#f4efe4", 0.3, 0.5)));
		}
	}
	return mergeGeometries(out);
}

// ---- arms, hands, legs
function upperGeo(top, q) {
	const list = [pill(BODY.upper, 0.046, 0.042, q)];
	if (top === 3) list.push(ring(0.041, 0.012, BODY.upper - 0.01, q, 14, 6)); // rolled shirt sleeve
	return part(fuse(list), [FLEECE, KNIT, KNIT, COTTON][top]);
}
function foreGeo(top, q) {
	// a bare forearm narrows to the wrist; the hand's own wrist sits inside its rounded end
	if (top === 3) return part(fuse([pill(BODY.fore, 0.032, 0.0215, q)]), SKIN_S);
	// a sleeve ends in a ribbed cuff, closed just past the wrist, that the hand comes out of
	const pts = [];
	for (let i = 0; i <= 4; i++) {
		const a = -PI / 2 + (i / 4) * (PI / 2);
		pts.push(new THREE.Vector2(cos(a) * 0.04 + 1e-5, sin(a) * 0.04));
	}
	for (const [r, y] of [[0.0385, 0.108], [0.0385, 0.113], [0.038, 0.136], [0.0355, 0.146], [0.029, 0.151], [0.018, 0.153], [1e-5, 0.1535]]) pts.push(new THREE.Vector2(r, y));
	const g = new THREE.LatheGeometry(pts, seg(10, q));
	warp(g, (v) => {
		const cuff = sstep(0.11, 0.116, v.y) * (0.004 + 0.0016 * sin(atan2(v.x, v.z) * 26));
		const r = hypot(v.x, v.z);
		if (r > 1e-4) {
			v.x *= (r + cuff) / r;
			v.z *= (r + cuff) / r;
		}
	});
	return part(fuse([g]), { ...(top === 0 ? FLEECE : KNIT), shade: (x, y) => 1 - 0.1 * sstep(0.11, 0.116, y) });
}
// ---- hands
// Hand space: the wrist at the origin, fingers along +Y, the palm facing -Z and
// the thumb on the +X side (a left hand; the right hand is its mirror). Fingers
// are not parts of their own: each hand shape below is one more geometry in
// the batch and a pose picks a shape per hand, so the crowd stays one draw call.
const REST = 0, FLAT = 1, KEYS = 2, TAP = 3, PEN = 4, CUP = 5, OPEN = 6;
// knuckle x and y, bone lengths (the straight part of each), radius at the root: index to little finger
const FINGERS = [
	[0.0188, 0.0425, [0.013, 0.009, 0.008], 0.0064],
	[0.0063, 0.0445, [0.0145, 0.0095, 0.0085], 0.0065],
	[-0.0062, 0.043, [0.013, 0.009, 0.008], 0.0062],
	[-0.018, 0.0385, [0.0095, 0.007, 0.007], 0.0056],
];
// per shape: each finger's curl at its three joints, each finger's splay, then the thumb: root, heading, the way it curls, its two curls
const SHAPES = [
	{ f: [[0.22, 0.42, 0.25], [0.3, 0.5, 0.28], [0.38, 0.55, 0.3], [0.45, 0.55, 0.3]], sp: [0.07, 0, -0.06, -0.14], th: [0.0205, 0.0125, -0.0045, 0.62, 0.74, -0.28, -0.45, 0.1, -0.88, 0.12, 0.3] },
	{ f: [[0.08, 0.16, 0.1], [0.1, 0.17, 0.1], [0.11, 0.18, 0.11], [0.13, 0.2, 0.12]], sp: [0.12, 0.02, -0.08, -0.2], th: [0.0205, 0.0125, -0.0035, 0.8, 0.58, -0.12, -0.5, 0.3, -0.8, 0, 0.15] },
	{ f: [[0.42, 0.62, 0.35], [0.24, 0.66, 0.36], [0.14, 0.64, 0.36], [0.3, 0.6, 0.35]], sp: [0.1, 0.01, -0.08, -0.18], th: [0.0205, 0.0125, -0.0045, 0.72, 0.62, -0.3, -0.5, 0.3, -0.8, 0.1, 0.3] },
	{ f: [[0.14, 0.62, 0.35], [0.3, 0.66, 0.36], [0.42, 0.64, 0.36], [0.2, 0.6, 0.35]], sp: [0.1, 0.01, -0.08, -0.18], th: [0.0205, 0.0125, -0.0045, 0.72, 0.62, -0.3, -0.5, 0.3, -0.8, 0.1, 0.3] },
	{ f: [[0.64, 0.83, 0.3], [0.85, 0.95, 0.4], [1.0, 1.05, 0.5], [1.05, 1.1, 0.5]], sp: [0, 0, -0.03, -0.06], th: [0.0205, 0.0125, -0.0055, 0.44, 0.58, -0.68, -0.6, 0.25, -0.75, 0.33, 0.42] },
	{ f: [[0.24, 0.4, 0.32], [0.26, 0.4, 0.32], [0.22, 0.38, 0.3], [0.08, 0.3, 0.25]], sp: [0.04, 0, -0.03, -0.07], th: [0.02, 0.012, -0.008, 0.1, -0.36, -0.93, 0, 1, 0, 0, 0.12] },
	{ f: [[-0.06, 0.08, 0.05], [-0.07, 0.07, 0.05], [-0.06, 0.08, 0.05], [-0.04, 0.1, 0.06]], sp: [0.2, 0.05, -0.1, -0.26], th: [0.0205, 0.0125, -0.003, 0.9, 0.42, -0.08, -0.4, 0.4, -0.8, -0.05, 0.1] },
];
// where a shape touches what it holds, in hand space (x for a left hand): the pen's tip and the way its barrel runs, the axis of a held drink
const PEN_AT = [0.0057, 0.0485, -0.0693, 0.37, -0.21, 0.93];
const CUP_AT = [0.045, -0.05];
// fingertips of the arched, the relaxed and the flat hand (y, z, and the slope that keeps a cuff off what they touch), the pinch between thumb and forefinger
const KEYS_AT = [0.068, -0.0305, 0.46];
const REST_AT = [0.07, -0.0335, 0.4];
const FLAT_AT = [0.08, -0.0138, 0.62];
const PINCH_AT = [0.017, 0.041, -0.036];
// how the writing hand is held: where its fingers head and its palm faces (x towards the other hand)
const PEN_F = [0.396, 0.292, 0.871, 0.261, -0.945, 0.198];

/** A finger: a tapering tube from `at` along `dir`, its joints curling towards `to`; bones are [length, the curl before it]. */
function fingerGeo(at, dir, to, bones, r0, r1, q) {
	const rs = max(5, round(7 * q));
	const s = new THREE.Vector3(...dir).normalize();
	const n = new THREE.Vector3(...to);
	n.addScaledVector(s, -n.dot(s)).normalize();
	const x = new THREE.Vector3().crossVectors(s, n);
	const total = bones.reduce((a, b) => a + b[0], 0);
	const rings = []; // u, w (in the plane of the curl), heading, radius
	let ph = bones[0][1];
	let u = -0.006 * cos(ph);
	let w = -0.006 * sin(ph);
	let gone = -0.006;
	const ring = (k = 1) => rings.push([u, w, ph, mix(r0, r1, max(0, gone) / total) * k]);
	ring();
	bones.forEach(([len, curl], i) => {
		u += cos(ph) * (len + (i ? 0 : 0.006));
		w += sin(ph) * (len + (i ? 0 : 0.006));
		gone += len + (i ? 0 : 0.006);
		const turn = bones[i + 1]?.[1];
		if (turn === undefined) return;
		// a knuckle: the tube turns about a point just inside the bend
		const steps = abs(turn) < 0.12 ? 0 : max(1, round(abs(turn) / (q < 1 ? 0.75 : 0.42)));
		const rho = mix(r0, r1, gone / total) * 1.12 * (turn < 0 ? -1 : 1);
		if (q === 1 || !steps) ring(1.05);
		for (let k = 0; k < steps; k++) {
			const cu = u - sin(ph) * rho;
			const cw = w + cos(ph) * rho;
			ph += turn / steps;
			u = cu + sin(ph) * rho;
			w = cw - cos(ph) * rho;
			ring(1.05);
		}
	});
	// the tip: a dome
	ring();
	const r = r1;
	for (const a of q < 1 ? [0.9] : [0.6, 1.15]) rings.push([u + cos(ph) * r * sin(a), w + sin(ph) * r * sin(a), ph, r * cos(a)]);
	const pos = [];
	const idx = [];
	for (const [ru, rw, rp, rr] of rings)
		for (let j = 0; j < rs; j++) {
			const a = (j / rs) * TAU;
			const cm = sin(a) * rr * 0.9;
			_v.set(at[0], at[1], at[2]).addScaledVector(s, ru - sin(rp) * cm).addScaledVector(n, rw + cos(rp) * cm).addScaledVector(x, cos(a) * rr);
			pos.push(_v.x, _v.y, _v.z);
		}
	_v.set(at[0], at[1], at[2]).addScaledVector(s, u + cos(ph) * r).addScaledVector(n, w + sin(ph) * r);
	pos.push(_v.x, _v.y, _v.z);
	const last = rings.length - 1;
	for (let i = 0; i < last; i++)
		for (let j = 0; j < rs; j++) {
			const a = i * rs + j;
			const b = i * rs + ((j + 1) % rs);
			idx.push(a, a + rs, b, b, a + rs, b + rs);
		}
	for (let j = 0; j < rs; j++) idx.push(last * rs + j, rings.length * rs, last * rs + ((j + 1) % rs));
	const g = new THREE.BufferGeometry();
	g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
	g.setIndex(idx);
	return g;
}
/** The palm: wrist, heel, the pad at the root of the thumb and the row of knuckles, as one skin. */
function palmGeo(q) {
	const g = new THREE.SphereGeometry(1, max(9, round(12 * q)), max(7, round(10 * q)));
	return warp(g, (v) => {
		const u = Math.asin(clamp(v.y, -1, 1)) / PI + 0.5; // 0 at the wrist end, 1 at the knuckles
		const a = atan2(v.z, v.x);
		const c = cos(a);
		const sn = sin(a);
		const y = mix(-0.017, 0.0495, u);
		const cap = sqrt(1 - (1 - min(1, u / 0.09)) ** 2) * sqrt(1 - (1 - min(1, (1 - u) / 0.17)) ** 2);
		const open = sstep(-0.004, 0.03, y);
		const thenar = exp(-(((y - 0.015) / 0.014) ** 2)) * max(0, c) ** 1.5;
		const wide = mix(0.019, 0.0262, open) + 0.0035 * thenar * max(0, c);
		// the little finger's knuckle sits lower than the others
		const slope = c < 0 ? 0.0045 * -c * sstep(0.6, 1, u) : 0;
		const thick = sn > 0 ? mix(0.0135, 0.0096, open) + 0.0012 * sstep(0.028, 0.044, y) : mix(0.0135, 0.0086, open) + 0.0026 * exp(-(((y - 0.009) / 0.01) ** 2)) + 0.006 * thenar * sstep(0, -0.6, sn);
		v.set(sign(c) * abs(c) ** 0.78 * wide * cap + 0.0004, y - slope, sign(sn) * abs(sn) ** 0.86 * thick * cap);
	});
}
/** A hand in one of the SHAPES (side 1: left). */
function handGeo(side, q, shape = REST) {
	const S = SHAPES[shape];
	const list = [palmGeo(q)];
	FINGERS.forEach(([x, y, len, r], i) => {
		const sp = S.sp[i];
		list.push(fingerGeo([x, y, 0.0006], [sin(sp), cos(sp), 0], [0, 0, -1], len.map((l, k) => [l, S.f[i][k]]), r, r * 0.82, q));
	});
	const t = S.th;
	list.push(fingerGeo([t[0], t[1], t[2]], [t[3], t[4], t[5]], [t[6], t[7], t[8]], [[0.0155, t[9]], [0.0125, t[10]]], 0.0076, 0.0064, q));
	const g = fuse(list);
	if (side < 0) {
		g.scale(-1, 1, 1);
		const ix = g.index.array;
		for (let i = 0; i < ix.length; i += 3) {
			const k = ix[i];
			ix[i] = ix[i + 2];
			ix[i + 2] = k;
		}
	}
	return part(g, SKIN_S);
}
function lapGeo(q) {
	const pelvis = ell(0.134, 0.074, 0.118, 0, 0.066, -0.012, q, 14, 9);
	const thighs = [-1, 1].map((s) => along(pill(0.2, 0.058, 0.054, q, 10), s * 0.068, 0.068, -0.004, s * 0.076, 0.066, 0.208));
	return part(fuse([pelvis, ...thighs]), DENIM);
}
function shinGeo(style, q) {
	const leg = along(pill(0.165, 0.048, 0.043, q, 9), 0, 0, 0, 0, -0.165, 0.012);
	const [upper, sole] = SHOES[style];
	const shoe = ell(0.05, style === 1 ? 0.05 : 0.04, 0.08, 0, style === 1 ? -0.198 : -0.205, 0.03, q, 12, 8);
	const base = ell(0.052, 0.012, 0.083, 0, -0.238, 0.03, q, 12, 5);
	return mergeGeometries([part(fuse([leg]), DENIM), part(fuse([shoe]), fixed(upper, 0.55, 0.15)), part(fuse([base]), fixed(sole, 0.7))]);
}

// ---- extras
function framesGeo(round, q) {
	const list = [];
	const cy = -0.03;
	const z0 = 0.171;
	for (const s of [-1, 1]) {
		const pts = [];
		const cx = s * 0.064;
		for (let i = 0; i < 14; i++) {
			const a = (i / 14) * TAU;
			const ca = cos(a);
			const sa = sin(a);
			const x = round ? 0.026 * ca : 0.031 * sign(ca) * abs(ca) ** 0.45;
			const y = round ? 0.026 * sa : 0.022 * sign(sa) * abs(sa) ** 0.45;
			pts.push([cx + x, cy + y, z0 - 2.2 * max(0, abs(cx + x) - 0.03) ** 2]);
		}
		list.push(tube(pts, 0.0033, q, true, 5));
		const ox = s * (round ? 0.09 : 0.095);
		list.push(tube([[ox, cy + 0.006, z0 - 0.009], [s * 0.15, cy + 0.01, 0.12], [s * 0.178, cy + 0.006, 0.04], [s * 0.186, cy - 0.004, -0.01]], 0.003, q, false, 4));
	}
	list.push(tube([[-0.036, cy + 0.008, z0 - 0.002], [0, cy + 0.016, z0 + 0.004], [0.036, cy + 0.008, z0 - 0.002]], 0.003, q, false, 4));
	return part(fuse(list), { rough: 0.3, coat: 0.6, kind: 1 });
}
function phonesGeo(q) {
	const band = [];
	for (let i = 0; i <= 10; i++) band.push([cos((i / 10) * PI) * 0.2, sin((i / 10) * PI) * 0.2, -0.01]);
	const cups = [-1, 1].map((s) => ell(0.022, 0.052, 0.046, s * 0.205, -0.01, -0.01, q, 12, 8));
	const pads = [-1, 1].map((s) => ell(0.012, 0.046, 0.04, s * 0.19, -0.01, -0.01, q, 10, 6));
	return mergeGeometries([part(fuse([tube(band, 0.0105, q), ...cups]), { rough: 0.4, coat: 0.5, kind: 1 }), part(fuse(pads), fixed("#2b2726", 0.85, 0))]);
}
function scarfGeo(q) {
	const wrap = surface(seg(24, q), seg(8, q), (u, w, o) => {
		const a = u * TAU;
		const b = w * TAU;
		const r = 0.03 * (1 + 0.15 * cos(a));
		const rr = 0.088 + 0.006 * cos(a) + r * cos(b);
		o.set(sin(a) * rr, 0.33 - 0.022 * cos(a) + r * 0.75 * sin(b), cos(a) * rr + 0.004);
	});
	const tail = along(pill(0.15, 0.021, 0.024, q, 8).scale(1, 1, 0.45), 0.046, 0.318, 0.106, 0.058, 0.175, 0.134);
	const fringe = [];
	for (let i = 0; i < 4; i++) fringe.push(along(pill(0.022, 0.0038, 0.0032, q, 4), 0.047 + i * 0.006, 0.172, 0.135, 0.048 + i * 0.007, 0.15, 0.138));
	const shade = (x, y, z) => (z > 0.1 && y < 0.29 ? (floor(y / 0.022) % 2 ? 1 : 0.7) : 0.93 + 0.07 * sin(atan2(x, z) * 36));
	return part(fuse([wrap, tail, ...fringe]), { ...KNIT, shade });
}

// ---- desk props (prop-local: origin on the desk top at the prop's centre)
const R = {}; // atlas rectangles, filled by the layout below
const LAYOUT = [
	["white", 1040, 8, 64, 64],
	["black", 1112, 8, 32, 32],
	["edges", 1152, 8, 256, 48],
	["deck0", 1416, 8, 288, 200],
	["deck1", 1712, 8, 288, 200],
	["lid0", 1040, 216, 288, 200],
	["lid1", 1336, 216, 288, 200],
	["calc", 1632, 216, 96, 168],
	["cup", 1736, 216, 256, 64],
	["bottle", 1736, 288, 256, 64],
	["card0", 1736, 360, 144, 96],
	["card1", 1888, 360, 144, 96],
	["text", 0, 776, 512, 352],
	["diagram", 512, 776, 512, 352],
	["music", 1024, 776, 512, 352],
	["vocab", 1536, 776, 512, 352],
	["notes", 0, 1136, 512, 352],
	["maths", 512, 1136, 512, 352],
	["draft", 1024, 1136, 512, 352],
	["paper0", 1536, 1136, 176, 250],
	["paper1", 1720, 1136, 176, 250],
	["mug0", 0, 1496, 384, 96],
	["mug1", 392, 1496, 384, 96],
	["mug2", 784, 1496, 384, 96],
	["mug3", 1176, 1496, 384, 96],
	["card2", 1568, 1496, 144, 96],
	["card3", 1720, 1496, 144, 96],
];
for (const [k, x, y, w, h] of LAYOUT) R[k] = [x, y, w, h];
for (let i = 0; i < 8; i++) {
	R[`cover${i}`] = [i * 192 + 8, 520, 176, 240];
	R[`spine${i}`] = [1544 + i * 56, 520, 48, 240];
}
const solid = (r) => [r[0] + 6, r[1] + 6, 2, 2];

/** UVs for a box by face: faces { py, ny, px, nx, pz, nz } atlas rects; unmapped faces take `color`. */
function mapBox(geo, w, h, d, faces, color = "#ffffff") {
	const p = geo.attributes.position;
	const n = geo.attributes.normal;
	const uv = new Float32Array(p.count * 2);
	const col = new Float32Array(p.count * 3);
	const base = new THREE.Color(color);
	for (let i = 0; i < p.count; i++) {
		const x = p.getX(i);
		const y = p.getY(i);
		const z = p.getZ(i);
		const ax = abs(n.getX(i));
		const ay = abs(n.getY(i));
		const az = abs(n.getZ(i));
		let key;
		let s;
		let t;
		if (ay >= ax && ay >= az) [key, s, t] = [n.getY(i) > 0 ? "py" : "ny", 0.5 - x / w, 0.5 - z / d];
		else if (ax >= az) [key, s, t] = [n.getX(i) > 0 ? "px" : "nx", 0.5 + y / h, 0.5 - z / d];
		else [key, s, t] = [n.getZ(i) > 0 ? "pz" : "nz", n.getZ(i) > 0 ? 0.5 + x / w : 0.5 - x / w, 0.5 - y / h];
		const r = faces[key];
		const c = r ? 1 : 0;
		uv[i * 2] = r ? (r[0] + clamp(s, 0, 1) * r[2]) / AT : WHITE_UV[0];
		uv[i * 2 + 1] = r ? (r[1] + clamp(t, 0, 1) * r[3]) / AT : WHITE_UV[1];
		col[i * 3] = c || base.r;
		col[i * 3 + 1] = c || base.g;
		col[i * 3 + 2] = c || base.b;
	}
	geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
	geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
	return geo;
}
const rbox = (w, h, d, r = 0.003) => new RoundedBoxGeometry(w, h, d, 1, r);

const LID = 0.26; // laptop lid lean back from vertical
function laptopGeo(v) {
	const body = v ? "#4b4e55" : "#c3c6cb";
	const ALU = { rough: 0.34, coat: 0.25, kind: 0, mapped: true };
	const base = mapBox(rbox(0.28, 0.012, 0.19, 0.004), 0.28, 0.012, 0.19, { py: R[`deck${v}`] }, body).translate(0, 0.006, 0);
	const lid = mapBox(rbox(0.28, 0.185, 0.007, 0.004), 0.28, 0.185, 0.007, { pz: R[`lid${v}`], nz: R.black }, body);
	lid.rotateX(LID).translate(0, 0.012 + 0.0925 * cos(LID), 0.095 + 0.0925 * sin(LID));
	return mergeGeometries([part(base, ALU), part(lid, ALU)]);
}
function bookGeo(i) {
	const g = mapBox(rbox(0.15, 0.028, 0.21), 0.15, 0.028, 0.21, {
		py: R[`cover${i}`], px: R[`spine${i}`], nx: R.edges, pz: R.edges, nz: R.edges, ny: solid(R[`cover${i}`]),
	});
	return part(g.translate(0, 0.014, 0), { rough: 0.7, coat: 0.12, kind: 0, mapped: true });
}
/** An open book or notebook: two page blocks mapped to the halves of a spread, on a cover board. */
function openGeo(spread, coverHex, thick, q, spiral = false) {
	const list = [];
	const r = R[spread];
	for (const s of [-1, 1]) {
		const half = s > 0 ? [r[0], r[1], r[2] / 2, r[3]] : [r[0] + r[2] / 2, r[1], r[2] / 2, r[3]];
		const g = mapBox(rbox(0.142, thick, 0.205, 0.002), 0.142, thick, 0.205, { py: half, px: R.edges, nx: R.edges, pz: R.edges, nz: R.edges });
		g.rotateZ(s * 0.05).translate(s * 0.073, 0.004 + thick / 2 + 0.003, 0);
		list.push(part(g, PAPER));
	}
	list.push(part(rbox(0.305, 0.004, 0.214, 0.0015).translate(0, 0.002, 0), fixed(coverHex, 0.7, 0.1)));
	if (spiral) list.push(part(fuse([new THREE.CylinderGeometry(0.006, 0.006, 0.2, seg(10, q)).rotateX(PI / 2).translate(0, thick + 0.006, 0)]), fixed("#3a3a3e", 0.35, 0.4)));
	return mergeGeometries(list);
}
function pageGeo() {
	const g = mapBox(rbox(0.14, 0.0016, 0.2, 0.0006), 0.14, 0.0016, 0.2, { py: [R.text[0] + 256, R.text[1], 256, 352], ny: [R.text[0], R.text[1], 256, 352] });
	return part(g.translate(-0.071, 0, 0), PAPER);
}
function cardsGeo() {
	const a = mapBox(rbox(0.09, 0.012, 0.058, 0.002), 0.09, 0.012, 0.058, { py: R.card0, px: R.edges, nx: R.edges, pz: R.edges, nz: R.edges }).translate(0, 0.006, 0);
	const b = mapBox(rbox(0.09, 0.0016, 0.058, 0.0006), 0.09, 0.0016, 0.058, { py: R.card1 }).rotateY(0.5).translate(-0.03, 0.0008, 0.06);
	return mergeGeometries([part(a, PAPER), part(b, PAPER)]);
}
function calcGeo() {
	return part(mapBox(rbox(0.078, 0.013, 0.135, 0.004), 0.078, 0.013, 0.135, { py: R.calc }, "#2f3237").translate(0, 0.0065, 0), { rough: 0.45, coat: 0.3, kind: 0, mapped: true });
}
function papersGeo() {
	const a = mapBox(rbox(0.148, 0.0012, 0.21, 0.0005), 0.148, 0.0012, 0.21, { py: R.paper0 }).translate(0, 0.0006, 0);
	const b = mapBox(rbox(0.148, 0.0012, 0.21, 0.0005), 0.148, 0.0012, 0.21, { py: R.paper1 }).rotateY(-0.16).translate(0.025, 0.0019, 0.018);
	return mergeGeometries([part(a, PAPER), part(b, PAPER)]);
}
function highlighterGeo(hex, q) {
	const body = along(pill(0.085, 0.0085, 0.0085, q, 7), -0.05, 0.0086, 0, 0.05, 0.0086, 0);
	const cap = along(pill(0.03, 0.0094, 0.0094, q, 7), 0.03, 0.0086, 0, 0.06, 0.0086, 0);
	return mergeGeometries([part(fuse([body]), fixed("#f2efe8", 0.4, 0.4)), part(fuse([cap]), fixed(hex, 0.35, 0.4))]);
}
/** Pen, pencil or stylus along +Y, the tip at the origin. */
function toolGeo(kind, q) {
	if (kind === 1) {
		const body = new THREE.CylinderGeometry(0.0045, 0.0045, 0.105, 6).translate(0, 0.07, 0);
		const wood = new THREE.CylinderGeometry(0.0045, 0.0012, 0.016, 6).rotateX(PI).translate(0, 0.0095, 0);
		const lead = new THREE.ConeGeometry(0.0013, 0.004, 6).rotateX(PI).translate(0, 0.0013, 0);
		const ferrule = new THREE.CylinderGeometry(0.0047, 0.0047, 0.008, seg(10, q)).translate(0, 0.1265, 0);
		const eraser = pill(0.006, 0.0044, 0.0044, q, 6).translate(0, 0.13, 0);
		return mergeGeometries([part(body, fixed("#e7b93e", 0.5, 0.3)), part(wood, fixed("#e6cba0", 0.8)), part(lead, fixed("#2e2e31", 0.4)), part(ferrule, fixed("#c9c6bf", 0.25, 0.6)), part(fuse([eraser]), fixed("#e58c9a", 0.8))]);
	}
	const tip = new THREE.CylinderGeometry(0.0045, 0.0008, 0.014, seg(10, q)).translate(0, 0.007, 0);
	const body = pill(0.112, 0.0048, 0.0048, q, 10).translate(0, 0.016, 0);
	const list = [part(tip, fixed(kind ? "#9a9da3" : "#c9c6bf", 0.3, 0.5)), part(fuse([body]), fixed(kind ? "#efefed" : "#2c3550", 0.3, 0.6))];
	if (!kind) list.push(part(new THREE.BoxGeometry(0.002, 0.04, 0.003).translate(0, 0.11, 0.0055), fixed("#c9c6bf", 0.25, 0.6)));
	return mergeGeometries(list);
}
function tabletGeo() {
	return part(rbox(0.235, 0.008, 0.165, 0.005).translate(0, 0.004, 0), fixed("#1c1c20", 0.35, 0.5));
}
/** A lathe with uvs into an atlas strip for the outer wall between y0 and y1 (rmin: wall radius). */
function latheMapped(profile, q, strip, y0, y1, rmin, colorOf) {
	const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg(20, q));
	const p = g.attributes.position;
	const src = g.attributes.uv;
	const uv = new Float32Array(p.count * 2);
	const col = new Float32Array(p.count * 3);
	const c = new THREE.Color();
	for (let i = 0; i < p.count; i++) {
		const y = p.getY(i);
		const r = hypot(p.getX(i), p.getZ(i));
		const wall = strip && r >= rmin && y >= y0 && y <= y1;
		uv[i * 2] = wall ? (strip[0] + src.getX(i) * strip[2]) / AT : WHITE_UV[0];
		uv[i * 2 + 1] = wall ? (strip[1] + (1 - (y - y0) / (y1 - y0)) * strip[3]) / AT : WHITE_UV[1];
		c.set(wall ? "#ffffff" : colorOf(r, y));
		col.set([c.r, c.g, c.b], i * 3);
	}
	g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
	g.setAttribute("color", new THREE.BufferAttribute(col, 3));
	return g;
}
const MUGS = [["#eee6d6", "mug0"], ["#9db29a", "mug1"], ["#b8603f", "mug2"], ["#2f3f63", "mug3"]];
function drinkGeo(i, q) {
	const GLAZE = { rough: 0.22, coat: 0.7, kind: 0, mapped: true };
	if (i < 4) {
		const [glaze, strip] = MUGS[i];
		const prof = [[0, 0], [0.03, 0], [0.0355, 0.003], [0.037, 0.012], [0.037, 0.084], [0.0362, 0.0895], [0.0335, 0.0895], [0.033, 0.078], [0.03, 0.074], [0, 0.074]];
		const body = latheMapped(prof, q, R[strip], 0.012, 0.084, 0.0366, (r, y) => (y > 0.07 && r < 0.0305 ? "#3b2416" : glaze));
		const handle = new THREE.TorusGeometry(0.022, 0.0062, seg(6, q), seg(10, q), PI).rotateZ(-PI / 2).translate(0.035, 0.047, 0);
		return mergeGeometries([part(body, GLAZE), part(handle, fixed(glaze, 0.22, 0.7))]);
	}
	if (i === 4) {
		// paper cup with a sleeve and a lid
		const cup = latheMapped([[0, 0], [0.028, 0], [0.03, 0.004], [0.039, 0.1], [0, 0.1]], q, null, 0, 0, 1, () => "#f3efe6");
		const sleeve = latheMapped([[0.0322, 0.03], [0.0352, 0.031], [0.0362, 0.07], [0.0335, 0.071]], q, R.cup, 0.031, 0.07, 0.0345, () => "#b98f62");
		const lid = latheMapped([[0.0405, 0.098], [0.0425, 0.104], [0.038, 0.109], [0.036, 0.117], [0, 0.119]], q, null, 0, 0, 1, () => "#f6f4ee");
		return mergeGeometries([part(cup, PAPER), part(sleeve, PAPER), part(lid, { rough: 0.4, coat: 0.3, kind: 0, mapped: true })]);
	}
	// steel bottle with a printed band
	const body = latheMapped([[0, 0], [0.03, 0], [0.0332, 0.008], [0.0332, 0.158], [0.028, 0.174], [0.019, 0.184], [0.019, 0.19], [0, 0.19]], q, R.bottle, 0.06, 0.12, 0.033, () => "#6f9c95");
	const cap = latheMapped([[0, 0.188], [0.0205, 0.188], [0.021, 0.214], [0.016, 0.219], [0, 0.22]], q, null, 0, 0, 1, () => "#2a2a2e");
	return mergeGeometries([part(body, { rough: 0.3, coat: 0.55, kind: 0, mapped: true }), part(cap, { rough: 0.45, coat: 0.2, kind: 0, mapped: true })]);
}

// ---- staff: standing legs, a uniform and the things they work with
function staffGeo(geo, q) {
	const tint = (g, o) => part(fuse([g]), { ...o, kind: 1 });
	const box = (w, h, d, x, y, z, o) => part(new THREE.BoxGeometry(w, h, d).translate(x, y, z), o);
	const brass = fixed("#c9a25c", 0.3, 0.5);
	geo.hips = tint(ell(0.132, 0.09, 0.114, 0, 0.045, -0.008, q, 14, 9), DENIM);
	geo.thigh = tint(pill(0.2, 0.056, 0.05, q).rotateX(PI), DENIM);
	// waistcoat: the torso's own surface a little larger, open down the front, three brass buttons
	const open = (v) => mix(0.13, 0.5, sstep(0.4, 0.95, v));
	const vest = [tint(torsoSurface(q, 0.017, null, open), { rough: 0.8, sheen: 0.5 })];
	for (let i = 0; i < 3; i++) {
		torsoAt(0.03, 0.2 + i * 0.09, 0.02, _v);
		vest.push(part(fuse([ell(0.008, 0.008, 0.005, _v.x, _v.y, _v.z, q, 8, 6)]), brass));
	}
	geo.vest = mergeGeometries(vest);
	// apron: a bib and a skirt in one sheet, hung in front of the torso
	geo.apron = tint(surface(seg(14, q), seg(12, q), (u, r, o) => {
		const y = mix(-0.2, 0.27, r);
		const flare = sstep(0.05, -0.12, y);
		torsoAt(((u - 0.5) * mix(2.3, 0.9, sstep(0.08, 0.15, y))) / TAU, clamp((y + 0.07) / 0.44, 0.12, 1), 0.02, o);
		o.set(o.x * (1 + 0.12 * flare), y, o.z + 0.035 * flare);
	}, false), COTTON);
	// peaked cap with a brass band
	const crown = new THREE.CylinderGeometry(0.128, 0.142, 0.07, seg(20, q)).translate(0, 0.18, -0.01);
	geo.cap = mergeGeometries([tint(mergeGeometries([crown, ell(0.1, 0.007, 0.07, 0, 0.148, 0.12, q, 12, 5)]), { rough: 0.85, sheen: 0.4 }), part(fuse([ring(0.143, 0.006, 0.153, q, 20, 5).translate(0, 0, -0.01)]), brass)]);
	// things for the hands, each with its grip at the origin
	geo.cup = tint(new THREE.CylinderGeometry(0.033, 0.027, 0.085, seg(14, q)), { rough: 0.2, coat: 0.7 });
	geo.cloth = tint(ell(0.045, 0.012, 0.035, 0, 0, -0.012, q, 8, 5), COTTON);
	geo.can = tint(mergeGeometries([
		new THREE.CylinderGeometry(0.05, 0.055, 0.1, seg(14, q)).translate(0, -0.085, 0),
		along(pill(0.13, 0.013, 0.008, q, 6), 0, -0.11, 0.04, 0, -0.02, 0.16),
		new THREE.TorusGeometry(0.04, 0.007, seg(5, q), seg(10, q), PI).rotateY(PI / 2).translate(0, -0.035, 0),
	]), { rough: 0.35, coat: 0.4 });
	geo.tome = mergeGeometries([box(0.14, 0.19, 0.034, 0, 0, 0, { rough: 0.7, kind: 1 }), box(0.134, 0.196, 0.026, 0.006, 0, 0, fixed("#e9dfc8", 0.8, 0))]);
	geo.board = box(1, 1, 1, 0, -0.5, 0, { rough: 0.85, kind: 1 });
	// the book trolley: two shelves of books between four posts, a brass handle at each end
	const oak = fixed("#5a3a22", 0.6, 0.25);
	const cart = [0.2, 0.5].map((y) => box(0.36, 0.02, 0.6, 0, y, 0, oak));
	for (const z of [-0.29, 0.29]) {
		cart.push(box(0.36, 0.022, 0.022, 0, 0.655, z * 1.04, brass));
		for (const x of [-0.17, 0.17]) cart.push(box(0.025, 0.6, 0.025, x, 0.36, z, oak), part(new THREE.CylinderGeometry(0.045, 0.045, 0.02, seg(10, q)).rotateZ(PI / 2).translate(x, 0.045, z), fixed("#1c1a19", 0.8, 0)));
	}
	for (let i = 0; i < 17; i++) {
		const h = 0.15 + 0.05 * hash(i, 5);
		cart.push(box(0.2 + 0.07 * hash(i, 6), h, 0.036, 0, (i < 9 ? 0.51 : 0.21) + h / 2, (i % 9) * 0.058 - 0.235, fixed(TOP[(i * 7) % 10], 0.7, 0.1)));
	}
	geo.cart = mergeGeometries(cart);
}

/** Every geometry the batch holds, by name. */
function buildLibrary(q) {
	const geo = {
		head: headGeo(q),
		lap: lapGeo(q),
		drape: drapeGeo(q),
		tufts: part(shellGeo(TUFTS, q), HAIR_S),
		handL: handGeo(1, q),
		handR: handGeo(-1, q),
		...Object.fromEntries(SHAPES.slice(1).flatMap((_, i) => [[`handL${i + 1}`, handGeo(1, q, i + 1)], [`handR${i + 1}`, handGeo(-1, q, i + 1)]])),
		glasses: framesGeo(false, q),
		round: framesGeo(true, q),
		phones: phonesGeo(q),
		scarf: scarfGeo(q),
		laptop0: laptopGeo(0),
		laptop1: laptopGeo(1),
		page: pageGeo(),
		cards: cardsGeo(),
		calc: calcGeo(),
		papers: papersGeo(),
		tablet: tabletGeo(),
		bookText: openGeo("text", "#6d2f2a", 0.014, q),
		bookDiagram: openGeo("diagram", "#2f6e6a", 0.016, q),
		bookMusic: openGeo("music", "#1f2a44", 0.01, q),
		bookVocab: openGeo("vocab", "#7d9a6e", 0.012, q),
		noteNotes: openGeo("notes", "#c98f3c", 0.007, q, true),
		noteMaths: openGeo("maths", "#3b5f8a", 0.007, q, true),
		noteDraft: openGeo("draft", "#8a3f3a", 0.007, q, true),
		pen: toolGeo(0, q),
		pencil: toolGeo(1, q),
		stylus: toolGeo(2, q),
		hl0: highlighterGeo("#f2d34b", q),
		hl1: highlighterGeo("#ef7fa6", q),
	};
	const fit = [];
	for (let s = 0; s < 8; s++) {
		const g = (geo[`hair${s}`] = hairGeo(s, q));
		// where the headphone band and cups sit for this style, and the top of the hair
		const p = g.attributes.position;
		let top = 0.19;
		let side = 0.19;
		let high = 0;
		// crown: the furthest hair point straight up and tilted 0.5 rad each way, so the plate can sit on the hair however the head leans
		const crown = new Float32Array(15);
		const best = [-1, -1, -1, -1, -1];
		const D = [0, 0, 0.48, 0, -0.48, 0, 0, 0.48, 0, -0.48];
		for (let i = 0; i < p.count; i++) {
			const x = p.getX(i);
			const y = p.getY(i);
			const z = p.getZ(i) + 0.01;
			if (abs(z) < 0.035 && abs(x) < 0.06) top = max(top, y);
			if (abs(z) < 0.05 && abs(y + 0.01) < 0.04) side = max(side, abs(x));
			high = max(high, y);
			for (let d = 0; d < 5; d++) {
				const v = D[2 * d] * x + (d ? 0.88 : 1) * y + D[2 * d + 1] * (z - 0.01);
				if (v > best[d]) {
					best[d] = v;
					crown.set([x, y, z - 0.01], 3 * d);
				}
			}
		}
		fit.push([(side + 0.018) / 0.2, (top + 0.012) / 0.2, high, crown]);
	}
	for (let t = 0; t < 4; t++) {
		geo[`torso${t}`] = torsoGeo(t, q);
		geo[`upper${t}`] = upperGeo(t, q);
	}
	geo.fore = foreGeo(1, q);
	geo.foreFleece = foreGeo(0, q);
	geo.foreSkin = foreGeo(3, q);
	for (let s = 0; s < 3; s++) geo[`shin${s}`] = shinGeo(s, q);
	for (let i = 0; i < 8; i++) geo[`book${i}`] = bookGeo(i);
	for (let i = 0; i < 6; i++) geo[`drink${i}`] = drinkGeo(i, q);
	staffGeo(geo, q);
	return { geo, fit };
}

// ==== canvas

const FONT = {
	ui: '"Inter Variable", system-ui, sans-serif',
	serif: '"Fraunces Variable", Georgia, serif',
	hand: '"Caveat Variable", "Segoe Print", cursive',
	mono: '"JetBrains Mono Variable", ui-monospace, monospace',
};
const FACES = [`600 20px ${FONT.ui}`, `700 20px ${FONT.ui}`, `500 20px ${FONT.ui}`, `600 20px ${FONT.serif}`, `500 20px ${FONT.hand}`, `500 20px ${FONT.mono}`];
const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

function canvas2d(w, h) {
	const c = document.createElement("canvas");
	c.width = w;
	c.height = h;
	return c;
}
function atlasTexture(cv, renderer) {
	const t = new THREE.Texture(cv);
	t.flipY = false;
	t.premultiplyAlpha = true;
	t.colorSpace = THREE.SRGBColorSpace;
	t.anisotropy = min(8, renderer.capabilities.getMaxAnisotropy());
	t.needsUpdate = true;
	return t;
}
// small drawing helpers
function dot(c, x, y, r) {
	c.beginPath();
	c.arc(x, y, r, 0, TAU);
	c.fill();
}
function oval(c, x, y, rx, ry, rot = 0, stroke = false) {
	c.beginPath();
	c.ellipse(x, y, rx, ry, rot, 0, TAU);
	if (stroke) c.stroke();
	else c.fill();
}
function box(c, x, y, w, h, r, stroke = false) {
	c.beginPath();
	c.roundRect(x, y, w, h, r);
	if (stroke) c.stroke();
	else c.fill();
}
/** Stroke (or fill) a path through [x, y] points. */
function poly(c, pts, fill = false) {
	c.beginPath();
	for (const [x, y] of pts) c.lineTo(x, y);
	if (fill) c.fill();
	else c.stroke();
}
function rect(c, style, r) {
	c.fillStyle = style;
	c.fillRect(r[0], r[1], r[2], r[3]);
}
function text(c, s, x, y, font, color, align = "left") {
	c.font = font;
	c.fillStyle = color;
	c.textAlign = align;
	c.fillText(s, x, y);
}

const WORDS = "the of a light quiet rain window desk paper river night lamp hour slow small warm city train hill snow tea glass road field long early still dark soft open line page time morning garden letter stone harbour bridge winter moth tide orbit and in was her his they from with under over through between quietly".split(" ");
/** Lines of made-up prose, ragged at paragraph ends. */
function lines(c, rng, x, y, w, lh, n, font, color) {
	c.font = font;
	c.fillStyle = color;
	c.textAlign = "left";
	for (let i = 0; i < n; i++) {
		let s = "";
		for (let k = 0; k < 30; k++) {
			const word = WORDS[floor(rng() * WORDS.length)];
			const next = s ? `${s} ${word}` : word[0].toUpperCase() + word.slice(1);
			if (c.measureText(next).width > w * (i % 6 === 5 ? 0.6 : 1)) break;
			s = next;
		}
		c.fillText(s, x, y + i * lh);
	}
}
const scribble = (c, list, x, y) => list.forEach((s, i) => text(c, s, x, y + i * 17, `500 16px ${FONT.hand}`, INK));

const COVERS = [
	{ t: ["The Quiet", "Orbit"], a: "Ines Valdre", bg: "#1f2a44", fg: "#efe2c4", ac: "#e3a857" },
	{ t: ["Notes on", "Tides"], a: "M. Okafor", bg: "#2f6e6a", fg: "#f2ead8", ac: "#a8dccf" },
	{ t: ["A Field Guide", "to Moths"], a: "Hal Brenner", bg: "#d9a441", fg: "#2a2118", ac: "#6b4a2a" },
	{ t: ["Organic", "Chemistry"], a: "Second edition", bg: "#efe9dd", fg: "#2c2c2c", ac: "#c2452d" },
	{ t: ["Linear Algebra,", "Gently"], a: "R. Sato", bg: "#e6d8bf", fg: "#2b3a55", ac: "#c2452d" },
	{ t: ["The Salt", "Road"], a: "Amara Quist", bg: "#b45a3c", fg: "#f6e7d2", ac: "#f2c46b" },
	{ t: ["Everyday", "Spanish"], a: "Book two", bg: "#7d9a6e", fg: "#fbf3e4", ac: "#f2d6a0" },
	{ t: ["Sketch", "book"], a: "", bg: "#1d1d1f", fg: "#d8d2c6", ac: "#c0473a" },
];
function paintCover(c, r, i) {
	const [x, y, w, h] = r;
	const cv = COVERS[i];
	const cx = x + w / 2;
	const cy = y + h * 0.64;
	rect(c, cv.bg, r);
	c.save();
	c.beginPath();
	c.rect(x, y, w, h);
	c.clip();
	c.strokeStyle = c.fillStyle = cv.ac;
	c.lineWidth = 3;
	if (i === 0) {
		// a planet in its orbit
		oval(c, cx, cy, 60, 20, -0.35, true);
		dot(c, cx, cy, 17);
		for (let k = 0; k < 9; k++) c.fillRect(x + 14 + ((k * 53) % (w - 28)), y + 96 + ((k * 37) % 120), 3, 3);
	} else if (i === 1) {
		for (let k = 0; k < 6; k++) poly(c, Array.from({ length: 31 }, (_, s) => [x + s * 6, cy - 30 + k * 13 + 5 * sin(s * 0.48 + k)]));
	} else if (i === 2) {
		for (const s of [-1, 1]) {
			oval(c, cx + s * 26, cy - 10, 28, 20, s * 0.5);
			oval(c, cx + s * 20, cy + 22, 17, 14, -s * 0.4);
		}
		rect(c, cv.bg, [cx - 3, cy - 26, 6, 62]);
	} else if (i === 3) {
		c.fillRect(x, y + 6, w, 8);
		poly(c, Array.from({ length: 7 }, (_, k) => [cx + 34 * cos((k * TAU) / 6), cy + 34 * sin((k * TAU) / 6)]));
		oval(c, cx, cy, 20, 20, 0, true);
	} else if (i === 4) {
		c.lineWidth = 1;
		for (let k = 0; k < 9; k++) {
			poly(c, [[x + 18 + k * 18, cy - 50], [x + 18 + k * 18, cy + 50]]);
			poly(c, [[x + 18, cy - 50 + k * 12.5], [x + w - 14, cy - 50 + k * 12.5]]);
		}
		c.lineWidth = 4;
		poly(c, [[cx + 30, cy - 30], [cx - 40, cy + 30], [cx + 46, cy + 18]]);
	} else if (i === 5) {
		dot(c, cx + 30, cy - 28, 18);
		c.lineWidth = 5;
		c.beginPath();
		c.moveTo(x, cy + 50);
		c.bezierCurveTo(cx - 10, cy + 40, cx + 40, cy + 10, cx - 20, cy - 6);
		c.stroke();
	} else if (i === 6) {
		for (const [dx, dy, s] of [[-24, -14, "¡hola!"], [26, 26, "¿qué tal?"]]) {
			c.fillStyle = cv.ac;
			box(c, cx + dx - 42, cy + dy - 17, 84, 30, 14);
			text(c, s, cx + dx, cy + dy + 4, `600 15px ${FONT.ui}`, cv.bg, "center");
		}
	} else c.fillRect(x + w - 26, y, 9, h); // the sketchbook's elastic
	c.restore();
	cv.t.forEach((l, k) => text(c, l, cx, y + 44 + k * 24, `600 21px ${FONT.serif}`, cv.fg, "center"));
	if (cv.a) text(c, cv.a.toUpperCase(), cx, y + h - 16, `600 10px ${FONT.ui}`, cv.fg, "center");
}
function paintSpine(c, r, i) {
	const [x, y, w, h] = r;
	const cv = COVERS[i];
	rect(c, cv.bg, r);
	rect(c, cv.ac, [x, y + 12, w, 3]);
	rect(c, cv.ac, [x, y + h - 15, w, 3]);
	c.save();
	c.translate(x + w / 2, y + h / 2);
	c.rotate(PI / 2);
	c.textBaseline = "middle";
	text(c, cv.t.join(" "), 0, 0, `600 16px ${FONT.serif}`, cv.fg, "center");
	c.restore();
}
/** A two-page spread with a soft gutter shadow. */
function paper(c, r, tone = "#f2e9d6") {
	const [x, y, w, h] = r;
	rect(c, tone, r);
	const g = c.createLinearGradient(x + w / 2 - 40, 0, x + w / 2 + 40, 0);
	g.addColorStop(0, "rgba(110,86,52,0)");
	g.addColorStop(0.5, "rgba(110,86,52,0.26)");
	g.addColorStop(1, "rgba(110,86,52,0)");
	rect(c, g, [x + w / 2 - 40, y, 80, h]);
}
function ruled(c, r) {
	const [x, y, w, h] = r;
	paper(c, r, "#f7f2e6");
	c.fillStyle = "rgba(96,130,180,0.42)";
	for (let k = 40; k < h - 8; k += 17) {
		c.fillRect(x + 8, y + k, w / 2 - 22, 1.4);
		c.fillRect(x + w / 2 + 14, y + k, w / 2 - 22, 1.4);
	}
	c.fillStyle = "rgba(200,90,90,0.45)";
	c.fillRect(x + 34, y, 1.4, h);
	c.fillRect(x + w / 2 + 40, y, 1.4, h);
}
const INK = "#24387a";
const NOTES = {
	notes: [["Ch. 4  the water cycle", "- evaporation -> clouds", "- condenses at the dew point", "Q: why do clouds float?", "   tiny drops + updrafts"], ["Key terms", "transpiration", "runoff / infiltration", "", "test: Fri 9:00 !!"]],
	maths: [["Ex. 7", "x^2 - 5x + 6 = 0", "(x - 2)(x - 3) = 0", "x = 2  or  x = 3", "", "check: 4 - 10 + 6 = 0"], ["f(x) = x^2 - 5x + 6", "f'(x) = 2x - 5", "min at x = 2.5", "f(2.5) = -0.25"]],
	draft: [["Draft 2", "The train left at nine", "and nobody looked up.", "Snow on the hills,", "a lamp in every window."], ["ideas", "- the lamp as a clock", "- end on the tunnel?", "", "word count 1,240"]],
};
const VOCAB = [["la estacion  station", "el tren  train", "la lluvia  rain", "el paraguas  umbrella", "la ventana  window", "tranquilo  calm", "despacio  slowly"], ["Where is the station?", "Is it far?", "It's raining again.", "I'm studying tonight."]];

/** The crowd atlas: faces, book covers and spines, pages, labels and prints. */
function paintAtlas(c, size) {
	const S = size / AT;
	c.setTransform(S, 0, 0, S, 0, 0);
	c.clearRect(0, 0, AT, AT);
	for (let i = 0; i < 8; i++) paintFace(c, (i % 4) * FACE, floor(i / 4) * FACE, i);
	c.textBaseline = "alphabetic";
	c.lineCap = c.lineJoin = "round";
	rect(c, "#ffffff", R.white);
	rect(c, "#0d0d10", R.black);
	rect(c, "#efe5d0", R.edges);
	for (let k = 3; k < R.edges[3]; k += 3) rect(c, "rgba(150,128,96,0.35)", [R.edges[0], R.edges[1] + k, R.edges[2], 1]);
	for (let i = 0; i < 8; i++) {
		paintCover(c, R[`cover${i}`], i);
		paintSpine(c, R[`spine${i}`], i);
	}
	const rng = seeded(533);
	// laptops: keyboard and trackpad on the deck, stickers on the lid
	for (let v = 0; v < 2; v++) {
		const [x, y, w] = R[`deck${v}`];
		rect(c, v ? "#4b4e55" : "#c3c6cb", R[`deck${v}`]);
		c.fillStyle = v ? "#2c2e33" : "#a9adb3";
		box(c, x + 14, y + 12, w - 28, 92, 6);
		c.fillStyle = v ? "#1d1e22" : "#2b2c31";
		for (let r = 0; r < 5; r++) for (let k = 0; k < 13; k++) if (r < 4 || k < 4 || k > 8) c.fillRect(x + 20 + k * 19.4, y + 17 + r * 17.6, 16, 14);
		c.fillRect(x + 20 + 4 * 19.4, y + 17 + 4 * 17.6, 5 * 19.4 - 3, 14);
		c.fillStyle = v ? "#55585f" : "#b9bdc3";
		box(c, x + w / 2 - 52, y + 116, 104, 70, 6);
		const [lx, ly] = R[`lid${v}`];
		rect(c, v ? "#4b4e55" : "#c3c6cb", R[`lid${v}`]);
		c.fillStyle = "#e8b04b";
		dot(c, lx + 70, ly + 70, 30);
		c.fillStyle = "#2f5a4a";
		oval(c, lx + 70, ly + 70, 9, 18, 0.6);
		c.fillStyle = v ? "#e9dfcc" : "#2f6e6a";
		box(c, lx + 150, ly + 110, 96, 44, 10);
		text(c, v ? "Zz" : "{ }", lx + 198, ly + 141, `700 24px ${FONT.mono}`, v ? "#2b2c31" : "#f2ead8", "center");
		if (!v) {
			c.fillStyle = "#f4efe4";
			dot(c, lx + 210, ly + 48, 20);
			c.fillStyle = "#c0473a";
			poly(c, Array.from({ length: 10 }, (_, k) => [lx + 210 + sin((k * PI) / 5) * (k % 2 ? 6 : 14), ly + 48 - cos((k * PI) / 5) * (k % 2 ? 6 : 14)]), true);
		}
	}
	// calculator
	const [qx, qy, qw] = R.calc;
	rect(c, "#2f3237", R.calc);
	rect(c, "#b8c4a4", [qx + 9, qy + 12, qw - 18, 30]);
	text(c, "1.4142", qx + qw - 13, qy + 34, `500 17px ${FONT.mono}`, "#2b3326", "right");
	for (let r = 0; r < 5; r++)
		for (let k = 0; k < 4; k++) {
			c.fillStyle = k === 3 ? "#d9823c" : r === 0 ? "#6b6f76" : "#d7d4cc";
			box(c, qx + 9 + k * 20, qy + 54 + r * 22, 16, 16, 4);
		}
	// a coffee bean on the cup sleeve; hills and a sun on the bottle band
	const [ux, uy] = R.cup;
	rect(c, "#b98f62", R.cup);
	c.strokeStyle = "#5a3a22";
	c.lineWidth = 2.5;
	oval(c, ux + 64, uy + 32, 13, 19, 0.3, true);
	c.beginPath();
	c.moveTo(ux + 60, uy + 14);
	c.bezierCurveTo(ux + 56, uy + 28, ux + 72, uy + 36, ux + 68, uy + 50);
	c.stroke();
	const [bx, by, , bh] = R.bottle;
	rect(c, "#f1eadc", R.bottle);
	c.fillStyle = "#e8b04b";
	dot(c, bx + 150, by + 24, 10);
	c.fillStyle = "#2f5a4a";
	poly(c, [[90, bh], [130, 22], [150, 44], [170, 30], [205, bh]].map(([px, py]) => [bx + px, by + py]), true);
	// flash cards
	[["la luna", "the moon"], ["der Regen", "rain"], ["ephemeral", "adj."], ["osmosis", "biology"]].forEach(([a, b], i) => {
		const r = R[`card${i}`];
		const [x, y, w, h] = r;
		rect(c, "#fbf8f1", r);
		rect(c, "#d9534f", [x, y + 20, w, 1.5]);
		for (let k = 36; k < h; k += 12) rect(c, "rgba(96,130,180,0.4)", [x, y + k, w, 1]);
		text(c, a, x + w / 2, y + 56, `700 19px ${FONT.ui}`, "#23262f", "center");
		text(c, b, x + w / 2, y + 80, `500 16px ${FONT.hand}`, INK, "center");
	});
	// book spreads: chapter text, a plant cell, sheet music, a vocabulary unit
	const body = `400 9px ${FONT.serif}`;
	for (const k of ["text", "diagram", "music", "vocab"]) {
		const [x, y, , h] = R[k];
		paper(c, R[k], k === "vocab" ? "#f6efe0" : "#f2e9d6");
		for (let pg = 0; pg < 2; pg++) {
			const px = x + pg * 256 + 26;
			text(c, String(112 + pg), px + 102, y + h - 14, `500 9px ${FONT.serif}`, "#8a7d6c", "center");
			c.font = `600 15px ${FONT.serif}`;
			c.fillStyle = c.strokeStyle = "#2b2622";
			if (k === "music") {
				if (!pg) c.fillText("Etude No. 3", px + 102, y + 30);
				for (let st = 0; st < 6; st++) {
					const sy = y + 48 + st * 46;
					for (let l = 0; l < 5; l++) c.fillRect(px, sy + l * 5, 204, 1);
					for (let b = 1; b < 4; b++) c.fillRect(px + b * 51, sy, 1, 20);
					for (let n = 0; n < 12; n++) {
						const nx = px + 10 + n * 16 + rng() * 3;
						const ny = sy + floor(rng() * 9) * 2.5;
						oval(c, nx, ny, 3.2, 2.3, -0.4);
						c.fillRect(nx + 2.4, ny - 15, 1, 15);
					}
				}
			} else if (k === "diagram" && !pg) {
				c.strokeStyle = "#4f7a5a";
				c.lineWidth = 3;
				box(c, px + 22, y + 60, 160, 120, 26, true);
				c.fillStyle = "#c98f9a";
				dot(c, px + 100, y + 118, 22);
				c.fillStyle = "#7fa37a";
				for (const [ox, oy] of [[52, 84], [146, 96], [64, 152], [140, 156]]) oval(c, px + ox, y + oy, 13, 7, 0.5);
				text(c, "Fig. 3.2  A plant cell", px + 102, y + 214, `600 13px ${FONT.serif}`, "#2b2622", "center");
				lines(c, rng, px, y + 240, 204, 12.5, 7, body, "#4a4038");
			} else if (k === "vocab") {
				text(c, pg ? "Practice" : "Unit 6  In the city", px, y + 34, `700 12px ${FONT.ui}`, "#2f5a4a");
				VOCAB[pg].forEach((s, n) => text(c, s, px, y + 62 + n * 21, `500 11px ${FONT.ui}`, "#3a332c"));
				lines(c, rng, px, y + 230, 204, 12.5, 7, body, "#4a4038");
			} else {
				if (!pg) text(c, k === "text" ? "IV" : "Chapter 3", px + 102, y + 40, c.font, "#2b2622", "center");
				lines(c, rng, px, y + (pg ? 34 : 70), 204, 12.5, pg ? 24 : 21, body, "#4a4038");
			}
		}
	}
	// notebooks in handwriting
	for (const k of ["notes", "maths", "draft"]) {
		const [x, y, w] = R[k];
		ruled(c, R[k]);
		scribble(c, NOTES[k][0], x + 40, y + 36);
		scribble(c, NOTES[k][1], x + w / 2 + 46, y + 36);
		c.strokeStyle = INK;
		c.lineWidth = 1.6;
		if (k === "maths") {
			const gx = x + w / 2 + 70;
			const gy = y + 290;
			poly(c, [[gx, gy - 70], [gx, gy + 20]]);
			poly(c, [[gx - 10, gy], [gx + 150, gy]]);
			poly(c, Array.from({ length: 41 }, (_, s) => [gx + 10 + (s / 40) * 130, gy - 64 + 240 * (s / 40 - 0.5) ** 2]));
		} else oval(c, x + 112, y + 70, 70, 13, -0.04, true);
	}
	// printed papers with highlights and a chart
	for (let i = 0; i < 2; i++) {
		const r = R[`paper${i}`];
		const [x, y, w] = r;
		rect(c, "#fbfaf6", r);
		const f = `700 10px ${FONT.ui}`;
		text(c, i ? "Q3 study plan" : "Sleep and memory", x + 12, y + 22, f, "#24262b");
		c.fillStyle = "#9a9ca3";
		for (let k = 0; k < 15; k++) for (let col = 0; col < 2; col++) c.fillRect(x + 12 + col * 80, y + 50 + k * 7.5, 70 - (k % 5 === 4 ? 26 : 0), 2);
		rect(c, "rgba(246,214,70,0.55)", [x + 10, y + 63, 74, 6]);
		rect(c, "rgba(246,214,70,0.55)", [x + 90, y + 101, 70, 6]);
		c.strokeStyle = "#3b6450";
		c.lineWidth = 1.5;
		c.strokeRect(x + 12, y + 172, w - 24, 60);
		poly(c, Array.from({ length: 11 }, (_, s) => [x + 16 + s * 14, y + 212 - s * 3 - 18 * sin(s * 0.9 + i)]));
	}
	// mug prints: a moon and stars, a sprig, a slogan, polka dots
	for (let i = 0; i < 4; i++) {
		const [x, y] = R[`mug${i}`];
		const [bg, ink] = [["#eee6d6", "#2f3f63"], ["#9db29a", "#f7f2e6"], ["#b8603f", "#f6e7d2"], ["#2f3f63", "#efe6d6"]][i];
		rect(c, bg, R[`mug${i}`]);
		c.fillStyle = c.strokeStyle = ink;
		c.lineWidth = 3;
		if (i === 0) {
			dot(c, x + 120, y + 48, 22);
			c.fillStyle = bg;
			dot(c, x + 130, y + 42, 20);
			c.fillStyle = ink;
			for (const [sx, sy] of [[160, 30], [178, 58], [150, 66], [92, 30]]) c.fillRect(x + sx, y + sy, 4, 4);
		} else if (i === 1) {
			c.beginPath();
			c.moveTo(x + 100, y + 76);
			c.quadraticCurveTo(x + 130, y + 40, x + 150, y + 18);
			c.stroke();
			for (let k = 0; k < 4; k++) oval(c, x + 112 + k * 11, y + 62 - k * 12, 9, 4, -0.8 + (k % 2) * 1.4);
		} else if (i === 2) text(c, "slow mornings", x + 140, y + 56, `600 22px ${FONT.serif}`, ink, "center");
		else for (let k = 0; k < 18; k++) dot(c, x + 14 + (k % 9) * 42 + (k > 8 ? 21 : 0), y + 30 + (k > 8 ? 34 : 0), 6);
	}
	c.setTransform(1, 0, 0, 1, 0, 0);
}

/** One expression cell: 0 focused, 1 content, 2 blink, 3 asleep, 4 happy, 5 thinking, 6 cheerful, 7 yawn. */
function paintFace(c, x0, y0, kind) {
	c.save();
	c.translate(x0 + FACE / 2, y0 + FACE / 2);
	c.scale(640, 640); // one unit is a metre on the face, y down
	c.lineCap = c.lineJoin = "round";
	const happy = kind === 4 || kind === 6;
	const open = kind === 0 || kind === 1 || kind === 5 || kind === 6;
	for (let s = -1; s <= 1; s += 2) {
		// cheeks
		const g = c.createRadialGradient(s * 0.104, 0.066, 0, s * 0.104, 0.066, 0.036);
		g.addColorStop(0, `rgba(232,112,102,${happy ? 0.42 : 0.27})`);
		g.addColorStop(1, "rgba(232,112,102,0)");
		rect(c, g, [s * 0.104 - 0.04, 0.026, 0.08, 0.08]);
		// brows
		const up = kind === 5 ? (s > 0 ? -0.012 : -0.005) : kind === 3 || kind === 7 ? 0.003 : happy ? -0.004 : 0;
		c.strokeStyle = "rgba(58,38,30,0.8)";
		c.lineWidth = 0.0062;
		c.beginPath();
		c.moveTo(s * 0.045, -0.027 + up + (kind === 0 ? 0.005 : kind === 3 ? -0.003 : 0));
		c.quadraticCurveTo(s * 0.064, -0.037 + up, s * 0.083, -0.03 + up);
		c.stroke();
		// eyes
		const x = s * 0.063;
		const ey = 0.028;
		c.fillStyle = c.strokeStyle = "#1b1412";
		c.lineWidth = 0.0058;
		if (open) {
			oval(c, x, ey, 0.0168, 0.0212);
			if (kind === 0) {
				// focused: the top of the eye cut flat
				c.save();
				c.globalCompositeOperation = "destination-out";
				c.fillRect(x - 0.02, ey - 0.03, 0.04, 0.0135);
				c.restore();
			}
			c.fillStyle = "#ffffff";
			oval(c, x - 0.0058, ey + (kind === 5 ? -0.011 : -0.006), 0.0054, 0.0062, -0.4);
			dot(c, x + 0.006, ey + 0.0078, 0.0024);
		} else if (kind === 4) {
			c.beginPath();
			c.moveTo(x - 0.016, ey + 0.006);
			c.quadraticCurveTo(x, ey - 0.016, x + 0.016, ey + 0.006);
			c.stroke();
		} else if (kind === 7) poly(c, [[x + s * 0.008, ey - 0.008], [x - s * 0.008, ey], [x + s * 0.008, ey + 0.008]]);
		else {
			c.beginPath();
			c.moveTo(x - 0.016, ey - 0.001);
			c.quadraticCurveTo(x, ey + (kind === 3 ? 0.009 : 0.012), x + 0.016, ey - 0.001);
			c.stroke();
		}
	}
	// mouth
	c.fillStyle = c.strokeStyle = "#5e2a26";
	c.lineWidth = 0.0052;
	if (happy) {
		const w = kind === 4 ? 0.019 : 0.015;
		c.beginPath();
		c.moveTo(-w, 0.08);
		c.quadraticCurveTo(0, 0.083, w, 0.08);
		c.quadraticCurveTo(w * 0.7, 0.108, 0, 0.11);
		c.quadraticCurveTo(-w * 0.7, 0.108, -w, 0.08);
		c.fill();
		c.fillStyle = "#d9776f";
		oval(c, 0, 0.102, w * 0.45, 0.005);
	} else if (kind === 3) oval(c, 0, 0.09, 0.0052, 0.0066);
	else if (kind === 7) oval(c, 0, 0.094, 0.011, 0.0155);
	else if (kind === 5) oval(c, 0.007, 0.089, 0.0045, 0.0035);
	else if (kind === 1) {
		c.beginPath();
		c.moveTo(-0.012, 0.084);
		c.quadraticCurveTo(0, 0.095, 0.012, 0.084);
		c.stroke();
	} else poly(c, [[-0.008, 0.088], [0.008, 0.088]]);
	c.restore();
}

// Screens: three 256 x 512 columns (code editor, document, drawing app). A
// screen shows a 256 x 160 window of one; the shader scrolls it, types the
// document and blinks the cursors.
const CODE = `import { clamp } from "./math.js";

// minutes left in a focus block
export function remaining(start, plan, now) {
  const used = (now - start) / 60000;
  return clamp(plan - used, 0, plan);
}

export function label(mins) {
  if (mins < 1) return "now";
  return \`\${Math.ceil(mins)}m\`;
}

const rooms = ["library", "train", "glass"];
for (const room of rooms) {
  await open(room, { quiet: true });
}

class Timer {
  constructor(plan = 25) {
    this.plan = plan;
    this.laps = [];
  }
  lap(now) {
    this.laps.push(now);
    return this.laps.length;
  }
}

// TODO: long break every 4
export default Timer;
`.split("\n");
const KEYWORDS = new Set("import from export function const return if for of await class constructor this default new".split(" "));
function paintScreens(c, size) {
	const S = size / 768;
	c.setTransform(S, 0, 0, S, 0, 0);
	// code editor, tiling every 512 px
	rect(c, "#1c1e26", [0, 0, 256, 512]);
	rect(c, "#222530", [0, 0, 22, 512]);
	c.font = `500 8.5px ${FONT.mono}`;
	CODE.forEach((src, i) => {
		const y = i * 16 + 11;
		text(c, String(i + 1), 18, y, c.font, "#4b5263", "right");
		c.textAlign = "left";
		let x = 28;
		const comment = src.trim().startsWith("//");
		for (const tok of src.split(/(\s+|[(){}[\],.;:=<>+\-*/])/)) {
			if (!tok) continue;
			c.fillStyle = comment ? "#697098" : KEYWORDS.has(tok) ? "#c792ea" : /^["`]|["`]$/.test(tok) ? "#c3e88d" : /^\d/.test(tok) ? "#f78c6c" : /^[A-Za-z_]/.test(tok) ? "#82aaff" : "#a6accd";
			c.fillText(tok, x, y);
			x += c.measureText(tok).width;
		}
	});
	// document being typed (lines start at y = 46, 12 px apart, from x = 18)
	rect(c, "#efebe3", [256, 0, 256, 512]);
	rect(c, "#dcd6ca", [256, 0, 256, 16]);
	text(c, "Chapter Two", 256 + 18, 36, `600 13px ${FONT.serif}`, "#2b2622");
	lines(c, seeded(7), 256 + 18, 54, 218, 12, 38, `400 8.5px ${FONT.ui}`, "#3a3530");
	// drawing app: a landscape in progress, tools and swatches
	rect(c, "#2a2a30", [512, 0, 256, 512]);
	c.fillStyle = "#3a3a42";
	for (let k = 0; k < 7; k++) box(c, 517, 10 + k * 20, 12, 12, 3);
	const g = c.createLinearGradient(0, 12, 0, 150);
	g.addColorStop(0, "#f6d7b0");
	g.addColorStop(1, "#f3ebe0");
	rect(c, g, [538, 12, 204, 138]);
	c.fillStyle = "#f2b14a";
	dot(c, 682, 56, 20);
	for (const [col, a, b, d] of [["#7fa37a", 70, 160, 130], ["#4f7a5a", 112, 230, 146]]) {
		c.fillStyle = col;
		c.beginPath();
		c.moveTo(538, 150);
		c.quadraticCurveTo(512 + (col === "#7fa37a" ? 90 : 120), a, 512 + b, d);
		c.lineTo(742, col === "#7fa37a" ? 120 : 146);
		c.lineTo(742, 150);
		c.fill();
	}
	rect(c, "#3a3a42", [746, 12, 18, 138]);
	["#f2b14a", "#7fa37a", "#4f7a5a", "#c98f9a"].forEach((col, k) => rect(c, col, [749, 16 + k * 16, 12, 12]));
	c.setTransform(1, 0, 0, 1, 0, 0);
}

// ==== materials

function crowdMaterial(map, physical) {
	const m = physical
		? new THREE.MeshPhysicalMaterial({ map, vertexColors: true, roughness: 1, metalness: 0, sheen: 1, sheenRoughness: 0.55, sheenColor: 0xffffff, clearcoat: 1, clearcoatRoughness: 0.4 })
		: new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 1, metalness: 0 });
	const rim = { value: new THREE.Color("#ffb45c").multiplyScalar(0.6) };
	m.onBeforeCompile = (sh) => {
		sh.uniforms.uRim = rim;
		sh.vertexShader = sh.vertexShader
			.replace("#include <common>", "#include <common>\nattribute vec4 aMat;\nvarying vec4 vMat;\nvarying float vMe;")
			.replace(
				"#include <color_vertex>",
				`vColor = vec4(color, 1.0);
				vMat = aMat;
				vMe = 0.0;
				#ifdef USE_BATCHING_COLOR
					// instance colour: rgb tints kind >= 1 parts; alpha = face cell (0..7), + 16 for the visitor
					vec4 bc = getBatchingColor(getIndirectIndex(gl_DrawID));
					vColor.rgb *= mix(vec3(1.0), bc.rgb, min(aMat.w, 1.0));
					float code = floor(bc.a + 0.5);
					vMe = step(15.5, code);
					float cell = mod(code, 16.0);
					vMapUv += step(1.5, aMat.w) * vec2(mod(cell, 4.0), floor(cell / 4.0)) * ${(FACE / AT).toFixed(4)};
				#endif`,
			);
		sh.fragmentShader = sh.fragmentShader
			.replace("#include <common>", "#include <common>\nvarying vec4 vMat;\nvarying float vMe;\nuniform vec3 uRim;")
			.replace(
				"#include <map_fragment>",
				`float gFace = step(1.5, vMat.w);
				vec4 gTex = texture2D(map, vMapUv);
				diffuseColor.rgb *= mix(gTex.rgb, vec3(1.0), gFace);
				// the drawn eyes are near black: they get a glossy coat
				float gEye = gFace * gTex.a * (1.0 - smoothstep(0.012, 0.03, max(gTex.r, max(gTex.g, gTex.b)) / max(gTex.a, 0.05)));`,
			)
			.replace(
				"#include <color_fragment>",
				`diffuseColor.rgb *= vColor.rgb;
				diffuseColor.rgb = diffuseColor.rgb * (1.0 - gFace * gTex.a) + gFace * gTex.rgb;`,
			)
			.replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(vMat.x, 0.12, gEye);")
			.replace(
				"#include <emissivemap_fragment>",
				`#include <emissivemap_fragment>
				float gRim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
				totalEmissiveRadiance += uRim * vMe * (0.02 + gRim);`,
			)
			.replace(
				"#include <lights_physical_fragment>",
				`#include <lights_physical_fragment>
				#ifdef USE_SHEEN
					material.sheenColor = mix(vec3(1.0), diffuseColor.rgb, 0.55) * vMat.z;
				#endif
				#ifdef USE_CLEARCOAT
					material.clearcoat = mix(vMat.y, 1.0, gEye);
					material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.06, gEye);
				#endif`,
			);
	};
	m.customProgramCacheKey = () => `deskmates-${physical ? 1 : 0}`;
	return m;
}

function screenMaterial(map) {
	const m = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1.08, 1.08, 1.08) });
	const time = { value: 0 };
	m.userData.time = time;
	m.onBeforeCompile = (sh) => {
		sh.uniforms.uTime = time;
		sh.vertexShader = sh.vertexShader
			.replace("#include <common>", "#include <common>\nattribute vec4 aScr;\nvarying vec4 vScr;")
			.replace("#include <uv_vertex>", "#include <uv_vertex>\nvScr = aScr;");
		sh.fragmentShader = sh.fragmentShader
			.replace("#include <common>", "#include <common>\nvarying vec4 vScr;\nuniform float uTime;")
			.replace(
				"#include <map_fragment>",
				`// aScr: content column, phase, speed, 1 to scroll the document instead of typing it
				vec2 sp = vec2(vMapUv.x, 1.0 - vMapUv.y);
				float kind = vScr.x;
				float tt = uTime * vScr.z + vScr.y;
				float scroll = kind < 0.5 ? tt * 0.0105 : kind < 1.5 && vScr.w > 0.5 ? fract(tt * 0.006) * 0.62 : 0.0;
				vec2 cuv = vec2((kind + sp.x) / 3.0, sp.y * 0.3125 + scroll);
				vec3 c = textureGrad(map, vec2(cuv.x, fract(cuv.y)), dFdx(cuv), dFdy(cuv)).rgb;
				vec2 px = sp * vec2(256.0, 160.0);
				float blink = step(0.5, fract(uTime * 1.7 + vScr.y));
				if (kind < 0.5) {
					float cx = 30.0 + fract(tt * 0.21) * 150.0;
					c = mix(c, vec3(0.85), blink * step(abs(px.x - cx), 2.0) * step(abs(px.y - 107.0), 5.5));
				} else if (kind < 1.5 && vScr.w < 0.5) {
					float prog = mod(tt * 0.32, 9.0);
					float line = floor((px.y - 46.0) / 12.0);
					float cur = floor(prog);
					float cx = 18.0 + fract(prog) * 218.0;
					float hide = step(46.0, px.y) * (step(cur + 0.5, line) + step(abs(line - cur), 0.1) * step(cx, px.x));
					c = mix(c, vec3(0.86, 0.83, 0.79), clamp(hide, 0.0, 1.0));
					c = mix(c, vec3(0.1), blink * step(abs(line - cur), 0.1) * step(abs(px.x - cx), 0.8) * step(46.0, px.y));
				} else if (kind > 1.5) {
					// the drawing app's brush cursor wanders over the canvas
					vec2 b = vec2(140.0 + 52.0 * sin(tt * 0.9), 82.0 + 30.0 * sin(tt * 1.3));
					c = mix(c, vec3(1.0), smoothstep(1.6, 0.4, abs(length(px - b) - 6.0)));
				}
				diffuseColor.rgb *= c;`,
			);
	};
	m.customProgramCacheKey = () => "deskmate-screens";
	return m;
}

function plateMaterial(map) {
	return new THREE.ShaderMaterial({
		uniforms: { map: { value: map } },
		transparent: true,
		depthWrite: false,
		premultipliedAlpha: true,
		vertexShader: /* glsl */ `
			attribute vec4 aRect; // atlas rectangle (u0, v0, u1, v1)
			attribute vec4 aBox;  // width, height (m), opacity, glow
			varying vec2 vUv;
			varying vec2 vLook;
			void main() {
				vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
				mv.xy += vec2(position.x * aBox.x, (position.y + 0.5) * aBox.y);
				gl_Position = projectionMatrix * mv;
				vUv = vec2(mix(aRect.x, aRect.z, uv.x), mix(aRect.w, aRect.y, uv.y));
				vLook = aBox.zw;
			}`,
		fragmentShader: /* glsl */ `
			uniform sampler2D map;
			varying vec2 vUv;
			varying vec2 vLook;
			void main() {
				vec4 c = texture2D(map, vUv) * vLook.x;
				c.rgb *= 1.0 + vLook.y * 0.3;
				gl_FragColor = c;
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}`,
	});
}

// ==== poses

// Pose channels (seat-local): torso lean/twist/tilt, breath, head pitch/yaw/
// roll, wrist targets, finger directions and palm normals, shin swings, the
// arrive hop and squash.
const LEAN = 0, TWIST = 1, TILT = 2, BREATH = 3, HP = 4, HY = 5, HR_ = 6;
const LW = 7, RW = 10, LF = 13, RF = 19, LEGL = 25, LEGR = 26, HOP = 27, SQ = 30, SCALE = 31, NP = 32;
const TYPE = 0, WRITE = 1, READ = 2, DRAW = 3, PIANO = 4;

/** A hand from what its fingers touch: the wrist sits back along the fingers and off the palm. */
function touch(a, side, cx, cy, cz, fx, fy, fz, px, py, pz, back, lift) {
	const fl = hypot(fx, fy, fz) || 1;
	const pl = hypot(px, py, pz) || 1;
	blendHand(a, side, 1, cx - (fx / fl) * back - (px / pl) * lift, cy - (fy / fl) * back - (py / pl) * lift, cz - (fz / fl) * back - (pz / pl) * lift, fx, fy, fz, px, py, pz);
}
/** Move a hand (wrist, finger direction, palm normal) towards a target by w (1 sets it). */
function blendHand(a, side, w, wx, wy, wz, fx, fy, fz, px, py, pz) {
	const o = side > 0 ? LW : RW;
	const f = side > 0 ? LF : RF;
	a[o] = mix(a[o], wx, w);
	a[o + 1] = mix(a[o + 1], wy, w);
	a[o + 2] = mix(a[o + 2], wz, w);
	a[f] = mix(a[f], fx, w);
	a[f + 1] = mix(a[f + 1], fy, w);
	a[f + 2] = mix(a[f + 2], fz, w);
	a[f + 3] = mix(a[f + 3], px, w);
	a[f + 4] = mix(a[f + 4], py, w);
	a[f + 5] = mix(a[f + 5], pz, w);
}
/** Place a hand by a point of it: (lx, ly, lz) in hand space (lx as on a left hand) goes to c, blended in by w. */
function reach(a, side, w, cx, cy, cz, fx, fy, fz, px, py, pz, lx, ly, lz) {
	const fl = hypot(fx, fy, fz) || 1;
	const yx = fx / fl;
	const yy = fy / fl;
	const yz = fz / fl;
	// the hand's axes as solve() builds them: Y along the fingers, X across the knuckles, Z out of the back of the hand
	let xx = yz * py - yy * pz;
	let xy = yx * pz - yz * px;
	let xz = yy * px - yx * py;
	const xl = hypot(xx, xy, xz) || 1;
	xx /= xl;
	xy /= xl;
	xz /= xl;
	lx *= side;
	blendHand(a, side, w, cx - lx * xx - ly * yx - lz * (xy * yz - xz * yy), cy - lx * xy - ly * yy - lz * (xz * yx - xx * yz), cz - lx * xz - ly * yz - lz * (xx * yy - xy * yx), fx, fy, fz, px, py, pz);
}
/** Fingertips on a surface at (cx, cy, cz), the fingers heading (fx, fz) and the wrist held up off it (a sleeve's cuff is wide). */
function rest(a, side, w, cx, cy, cz, fx, fz, tips = KEYS_AT) {
	const l = hypot(fx, fz) || 1;
	reach(a, side, w, cx, cy, cz, fx / l, -tips[2], fz / l, 0, -1, -tips[2], 0, tips[0], tips[1]);
}
/** Hands in the lap, fingers over the thighs, wrists short of the desk's edge. */
function lapHands(a) {
	rest(a, 1, 1, 0.078, 0.1235, 0.115, -0.1, 1, REST_AT);
	rest(a, -1, 1, -0.078, 0.1235, 0.115, 0.1, 1, REST_AT);
}
// How high the thing a person works on stands: a height, or (negative) the page block of an open book, whose pages rise towards their outer edges.
const TOPS = { laptop0: 0.012, laptop1: 0.012, tablet: 0.008, bookText: -0.014, bookMusic: -0.01, bookVocab: -0.012, noteNotes: -0.007, noteMaths: -0.007, noteDraft: -0.007 };
const topAt = (top, lx) => (top >= 0 ? top : 0.008 - top + 0.05 * (abs(lx) - 0.073));
const _o = [0, 0, 0];
/** Seat-local point from a prop's local coordinates (pl: { x, y, z, c, s }). */
function onProp(pl, lx, ly, lz) {
	_o[0] = pl.x + lx * pl.c + lz * pl.s;
	_o[1] = pl.y + ly;
	_o[2] = pl.z - lx * pl.s + lz * pl.c;
	return _o;
}
const ease = (x) => x * x * (3 - 2 * x);

// What each subject puts on the desk and how its owner works, for a
// right-handed person (x is mirrored for left-handed people). Positions are
// desk-local [x, z, yaw]; the working area is 0.55 m wide and 0.35 m deep.
const KITS = [
	{ act: WRITE, main: "noteNotes", tool: "pen", props: [["book3", 0.19, 0.1, 0.3], ["book4", 0.2, 0.1, 0.15, 0.028], ["hl0", 0.2, -0.1, 1.3], ["cards", -0.08, 0.13, -0.3]] },
	{ act: TYPE, main: "laptop0", screen: 0, props: [["book0", 0.205, 0.08, -0.25]] },
	{ act: TYPE, main: "laptop1", screen: 1, alt: { act: WRITE, main: "noteDraft", tool: "pen" }, props: [["book5", 0.205, 0.09, 0.2]] },
	{ act: READ, main: "bookText", props: [["book2", 0.2, 0.09, -0.2], ["pencil", 0.2, -0.08, 0.9]] },
	{ act: WRITE, main: "bookVocab", tool: "pen", props: [["cards", 0.2, -0.06, 0.2], ["book6", -0.04, 0.12, 0.1]] },
	{ act: WRITE, main: "noteMaths", tool: "pencil", props: [["calc", 0.205, -0.06, 0.15], ["book4", 0.0, 0.125, -0.08]] },
	{ act: WRITE, main: "noteNotes", tool: "pen", props: [["bookDiagram", 0.03, 0.12, 0.05], ["calc", 0.215, -0.04, -0.2]] },
	{ act: DRAW, main: "tablet", screen: 2, tool: "stylus", props: [["book7", 0.2, 0.09, 0.25]] },
	{ act: TYPE, main: "laptop0", screen: 1, props: [["papers", 0.205, -0.02, 0.25]] },
	{ act: PIANO, main: "bookMusic", mainZ: 0.05, props: [["pencil", 0.17, -0.12, 0.5]] },
	{ act: TYPE, main: "laptop1", screen: 1, scroll: true, props: [["papers", 0.2, 0.0, -0.2], ["hl1", 0.2, -0.13, 0.9]] },
	{ act: READ, main: "bookText", alt: { act: WRITE, main: "noteDraft", tool: "pen" }, props: [["book1", 0.2, 0.09, 0.3]] },
];
// some people write instead of typing or reading (chosen per person)
const ALT_KITS = KITS.map((k) => (k.alt ? { ...k, ...k.alt } : k));
const DRINK_AT = [-0.232, -0.01]; // clear of the sleeve of the hand that writes
const TOOLS = new Set(["pen", "pencil", "stylus"]);

// The parts of one figure, in the order their instances are allocated.
const PARTS = ["lap", "shinL", "shinR", "torso", "head", "hair", "hairB", "eyes", "phones", "scarf", "uaL", "uaR", "faL", "faR", "hL", "hR", "tool", "page", "drink", "p0", "p1", "p2", "p3"];
const PI_ = Object.fromEntries(PARTS.map((k, i) => [k, i]));
const NPART = PARTS.length;

// ==== staff

/**
 * The loop one of a room's staff walks (room.staff[i].route). A stop is
 * [x, z, facing, act, seconds, how]: go there (how: 0 walk, 1 push the trolley,
 * 2 carry what the left hand took), turn to `facing` (radians, 0 looks along
 * +Z, null keeps the heading) and do `act` for `seconds`; the last stop leads
 * back to the first. Returns { period, home, at(t, o) }: `home` is a time in
 * the middle of the first stop, and at() fills o with x, z, yaw, stop, act,
 * u (seconds into the act, negative on the way there), h (its length), how,
 * next (how they leave), v (walking speed 0..1), d (metres walked this loop)
 * and cx, cz, cyaw (the trolley). Pure: it reads nothing but its arguments.
 */
export function staffPath(route, speed = 0.5, ramp = 0.5, reach = 0.52) {
	const n = route.length;
	const legs = [];
	let T = 0;
	let D = 0;
	for (let i = 0; i < n; i++) {
		const a = route[(i + n - 1) % n];
		const b = route[i];
		const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
		const v = Math.min(speed, len / ramp); // a short leg never reaches full speed
		const walk = len > 1e-6 ? len / v + ramp : 0;
		legs.push({ t0: T, d0: D, len, v, walk, dir: walk ? Math.atan2(b[0] - a[0], b[1] - a[1]) : null, face: 0, out: 0, park: -1, cart: null });
		T += walk + b[4];
		D += len;
	}
	// headings (a leg of no length keeps the one before it) and where the trolley was last left
	for (let k = 0; k < 2 * n; k++) {
		const i = k % n;
		const L = legs[i];
		const P = legs[(i + n - 1) % n];
		if (!L.walk) L.dir = P.face;
		L.face = route[i][2] ?? L.dir ?? 0;
		P.out = L.walk ? L.dir : P.face;
		L.park = route[i][5] === 1 && L.walk ? i : P.park;
		if (L.park === i) L.cart = [route[i][0] + reach * Math.sin(L.dir), route[i][1] + reach * Math.cos(L.dir), L.dir];
	}
	const turn = (a, b, k) => {
		const d = b - a - 2 * Math.PI * Math.round((b - a) / (2 * Math.PI));
		k = k < 0 ? 0 : k > 1 ? 1 : k;
		return a + d * k * k * (3 - 2 * k);
	};
	return {
		period: T,
		home: legs[0].walk + route[0][4] / 2,
		at(t, o) {
			const tt = t - T * Math.floor(t / T);
			let i = n - 1;
			while (i > 0 && legs[i].t0 > tt) i--;
			const L = legs[i];
			const a = route[(i + n - 1) % n];
			const b = route[i];
			const u = tt - L.t0 - L.walk;
			o.stop = i;
			o.act = b[3];
			o.h = b[4];
			o.u = u;
			o.how = b[5] | 0;
			o.next = route[(i + 1) % n][5] | 0;
			let park = L.park;
			if (u < 0) {
				// ease away, walk, ease in
				const x = u + L.walk;
				const s = x < ramp ? (L.v * x * x) / (2 * ramp) : u > -ramp ? L.len - (L.v * u * u) / (2 * ramp) : L.v * (x - ramp / 2);
				o.x = a[0] + ((b[0] - a[0]) * s) / L.len;
				o.z = a[1] + ((b[1] - a[1]) * s) / L.len;
				o.yaw = L.dir;
				o.v = (Math.min(x, -u, ramp) / ramp) * (L.v / speed);
				o.d = L.d0 + s;
				park = o.how === 1 ? -2 : legs[(i + n - 1) % n].park;
			} else {
				// turn to the work, and at the end of it towards the next stop
				const k = Math.min(0.6, b[4] / 2) || 1;
				o.x = b[0];
				o.z = b[1];
				o.yaw = turn(turn(L.dir, L.face, u / k), L.out, (u - b[4]) / k + 1);
				o.v = 0;
				o.d = L.d0 + L.len;
			}
			const c = park >= 0 ? legs[park].cart : null;
			o.cx = c ? c[0] : o.x + reach * Math.sin(o.yaw);
			o.cz = c ? c[1] : o.z + reach * Math.cos(o.yaw);
			o.cyaw = c ? c[2] : o.yaw;
			return o;
		},
	};
}

// ==== crowd

/**
 * The deskmates of one room.
 *   const crowd = createCrowd(kit, room); scene.add(crowd.group);
 *   crowd.set(people); crowd.update(t, dt, nowMs, camera) every frame.
 */
export function createCrowd(kit, room) {
	const { renderer } = kit;
	const high = kit.quality !== "low";
	const q = high ? 1 : 0.56;
	const seats = room.seats;
	const NSLOT = seats.length + 1; // the extra slot draws portraits
	const staffDefs = room.staff ?? []; // the room's own crew: slots after the people's, in the same batch
	const group = new THREE.Group();
	group.name = "deskmates";

	// ---- textures
	const atlasCanvas = canvas2d(high ? AT : AT / 2, high ? AT : AT / 2);
	const screenCanvas = canvas2d(high ? 768 : 384, high ? 512 : 256);
	const atlas = atlasTexture(atlasCanvas, renderer);
	const screenTex = atlasTexture(screenCanvas, renderer);
	const paintAll = () => {
		paintAtlas(atlasCanvas.getContext("2d"), atlasCanvas.width);
		paintScreens(screenCanvas.getContext("2d"), screenCanvas.width);
		atlas.needsUpdate = screenTex.needsUpdate = true;
	};
	paintAll();
	// canvas text needs the web fonts: repaint once they are in (on the next frame)
	let fontsDirty = false;
	if (document.fonts && !FACES.every((f) => document.fonts.check(f)))
		Promise.all(FACES.map((f) => document.fonts.load(f))).then(() => (fontsDirty = true), () => {});

	// ---- the batch
	const { geo, fit } = buildLibrary(q);
	let nv = 0;
	let ni = 0;
	for (const g of Object.values(geo)) {
		nv += g.attributes.position.count;
		ni += g.index.count;
	}
	const material = crowdMaterial(atlas, high);
	const batch = new THREE.BatchedMesh((NSLOT + staffDefs.length) * NPART, nv, ni, material);
	batch.perObjectFrustumCulled = false;
	batch.sortObjects = false;
	batch.frustumCulled = false;
	batch.castShadow = batch.receiveShadow = true;
	const G = {};
	for (const [k, g] of Object.entries(geo)) {
		G[k] = batch.addGeometry(g);
		g.dispose();
	}
	group.add(batch);
	// the hand shapes of each side, and where a pen sits in the hand that writes with it
	const HAND_G = ["L", "R"].map((k) => SHAPES.map((_, i) => G[`hand${k}${i || ""}`]));
	const penIn = [1, -1].map((side) => {
		const d = new THREE.Vector3(PEN_AT[3] * side, PEN_AT[4], PEN_AT[5]).normalize();
		return new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d)).setPosition(PEN_AT[0] * side, PEN_AT[1], PEN_AT[2]);
	});
	/** Raise a hand to (x, y, z) by w, swinging out wide of the head on the way up and down. */
	const raise = (a, side, w, x, y, z, fx, fy, fz, px, py, pz) => {
		blendHand(a, side, w, x, y, z, fx, fy, fz, px, py, pz);
		a[side > 0 ? LW : RW] += side * 0.5 * w * (1 - w);
	};
	/** Give one hand of a person a shape (REST, KEYS, PEN ...). */
	const shape = (s, side, g) => {
		s.grip = side > 0 ? (s.grip & 56) | g : (s.grip & 7) | (g << 3);
	};

	// ---- screens
	const screenGeo = new THREE.PlaneGeometry(1, 1);
	const aScr = new THREE.InstancedBufferAttribute(new Float32Array(NSLOT * 4), 4);
	screenGeo.setAttribute("aScr", aScr);
	const screenMat = screenMaterial(screenTex);
	const screens = new THREE.InstancedMesh(screenGeo, screenMat, NSLOT);
	screens.frustumCulled = false;
	const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
	for (let i = 0; i < NSLOT; i++) screens.setMatrixAt(i, ZERO);
	group.add(screens);

	// ---- plates
	const plateRows = Math.ceil(NSLOT / 4);
	const PS = high ? 1 : 0.5; // plate atlas scale
	const plateCanvas = canvas2d(2048 * PS, (plateRows + 1) * 128 * PS);
	const plateTex = atlasTexture(plateCanvas, renderer);
	plateTex.anisotropy = 1;
	const pctx = plateCanvas.getContext("2d");
	const scratch = canvas2d(512 * PS, 128 * PS);
	const scratchTex = new THREE.Texture(scratch);
	const NPL = NSLOT * 3 + 12;
	const plGeo = new THREE.PlaneGeometry(1, 1);
	const aRect = new THREE.InstancedBufferAttribute(new Float32Array(NPL * 4), 4);
	const aBox = new THREE.InstancedBufferAttribute(new Float32Array(NPL * 4), 4);
	aRect.setUsage(THREE.DynamicDrawUsage);
	aBox.setUsage(THREE.DynamicDrawUsage);
	plGeo.setAttribute("aRect", aRect);
	plGeo.setAttribute("aBox", aBox);
	const plates = new THREE.InstancedMesh(plGeo, plateMaterial(plateTex), NPL);
	plates.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
	plates.frustumCulled = false;
	plates.renderOrder = 10;
	plates.count = 0;
	group.add(plates);
	const items = Array.from({ length: NPL }, () => ({ x: 0, y: 0, z: 0, w: 0, h: 0, r: null, a: 0, g: 0, d: 0 }));
	const order = new Int32Array(NPL);
	const IDENT = new THREE.Matrix4().elements;
	/** Atlas rect of a centred w-pixel-wide band (rows y0..y1) of slot s's cell, written into r. */
	const cellRect = (r, s, w, y0, y1) => {
		const u = (s.i % 4) * 512 + 256;
		const v = floor(s.i / 4) * 128;
		r[0] = (u - w / 2) / 2048;
		r[1] = (v + y0) / (plateRows + 1) / 128;
		r[2] = (u + w / 2) / 2048;
		r[3] = (v + y1) / (plateRows + 1) / 128;
		return r;
	};

	// colour emoji support (tested once) decides between flag glyphs and lettered chips
	const colourGlyph = (s) => {
		const x = canvas2d(32, 32).getContext("2d", { willReadFrequently: true });
		x.textBaseline = "middle";
		text(x, s, 0, 16, `26px ${EMOJI}`, "#000");
		const d = x.getImageData(0, 0, 32, 32).data;
		for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 80 && (abs(d[i] - d[i + 1]) > 40 || abs(d[i + 1] - d[i + 2]) > 40)) return true;
		return false;
	};
	let flagGlyphs = null;
	const ICON = 128;
	const iconY = plateRows * 128;
	const cheers = CONFIG.cheers ?? [];
	/** The cheer emoji and the dozing "z", in the plate atlas's last row. */
	const paintIcons = () => {
		const c = pctx;
		c.setTransform(PS, 0, 0, PS, 0, 0);
		c.clearRect(0, iconY, 2048, ICON);
		c.textBaseline = "middle";
		cheers.forEach((ch, k) => text(c, ch.glyph, k * ICON + 64, iconY + 68, `84px ${EMOJI}`, "#ffd58a", "center"));
		const zx = cheers.length * ICON + 64;
		c.font = `700 70px ${FONT.serif}`;
		c.textAlign = "center";
		c.lineWidth = 10;
		c.strokeStyle = "rgba(24,18,14,0.6)";
		c.strokeText("z", zx, iconY + 64);
		text(c, "z", zx, iconY + 64, c.font, "#e9dfcc", "center");
		c.setTransform(1, 0, 0, 1, 0, 0);
	};
	paintIcons();
	plateTex.needsUpdate = true;
	const icons = Array.from({ length: cheers.length + 1 }, (_, k) => [(k * ICON) / 2048, iconY / (plateRows + 1) / 128, ((k + 1) * ICON) / 2048, (iconY + ICON) / (plateRows + 1) / 128]);

	/** Paint a person's chip (You, flag, minutes) and name pill into their cell, then upload just that cell. */
	function paintPlate(s) {
		if (flagGlyphs === null) flagGlyphs = colourGlyph("\u{1F1EF}\u{1F1F5}");
		const x0 = (s.i % 4) * 512;
		const y0 = floor(s.i / 4) * 128;
		const c = pctx;
		const done = s.plateState === 3;
		const label = s.plateState === 1 ? "break" : s.plateState === 2 ? "away" : `${done ? s.doneMin : s.minutes}m`;
		const big = `600 28px ${FONT.ui}`;
		const bold = `700 21px ${FONT.ui}`;
		c.setTransform(PS, 0, 0, PS, 0, 0);
		c.clearRect(x0, y0, 512, 128);
		c.textBaseline = "middle";
		c.font = bold;
		const youW = s.me ? c.measureText("You").width + 22 : 0;
		c.font = big;
		const fw = s.flag ? (flagGlyphs ? 38 : 50) : 0;
		const w = min(500, 38 + (youW && youW + 10) + (fw && fw + 10) + (done ? 28 : 0) + c.measureText(label).width);
		let x = x0 + 256 - w / 2;
		c.fillStyle = done ? "#f2c46b" : s.me ? "rgba(30,20,12,0.86)" : "rgba(24,18,14,0.78)";
		c.strokeStyle = s.me ? "#ffb85c" : done ? "rgba(255,255,255,0.5)" : "rgba(255,236,210,0.16)";
		c.lineWidth = 2;
		box(c, x, y0 + 4, w, 56, 28);
		c.stroke();
		x += 18;
		if (youW) {
			c.fillStyle = "#ffb85c";
			box(c, x, y0 + 13, youW, 38, 12);
			text(c, "You", x + 11, y0 + 33, bold, "#2a1a0c");
			x += youW + 10;
		}
		if (fw) {
			if (flagGlyphs) text(c, flagEmoji(s.flag), x, y0 + 34, `30px ${EMOJI}`, "#fff");
			else {
				c.fillStyle = done ? "rgba(42,26,12,0.85)" : "rgba(244,233,214,0.92)";
				box(c, x, y0 + 15, 50, 34, 9);
				text(c, s.flag, x + 25, y0 + 33, `700 19px ${FONT.ui}`, done ? "#f2c46b" : "#2b2118", "center");
			}
			x += fw + 10;
		}
		if (done) {
			c.strokeStyle = "#2a1a0c";
			c.lineWidth = 5;
			c.lineCap = c.lineJoin = "round";
			poly(c, [[x + 2, y0 + 33], [x + 9, y0 + 41], [x + 22, y0 + 23]]);
			x += 28;
		}
		text(c, label, x, y0 + 33, big, done ? "#2a1a0c" : ["#f6ecdc", "#cfdcb4", "#cdbfe0"][s.plateState]);
		s.chipW = w;
		s.nameW = 0;
		if (s.name) {
			c.font = `500 24px ${FONT.ui}`;
			let name = s.name;
			while (c.measureText(name).width > 440 && name.length > 2) name = name.slice(0, -2);
			if (name !== s.name) name = `${name.trimEnd()}…`;
			s.nameW = c.measureText(name).width + 34;
			c.fillStyle = "rgba(24,18,14,0.64)";
			box(c, x0 + 256 - s.nameW / 2, y0 + 70, s.nameW, 50, 25);
			text(c, name, x0 + 256, y0 + 96, c.font, "#f4e9d8", "center");
		}
		c.setTransform(1, 0, 0, 1, 0, 0);
		// upload just this cell
		const sc = scratch.getContext("2d");
		sc.clearRect(0, 0, scratch.width, scratch.height);
		sc.drawImage(plateCanvas, x0 * PS, y0 * PS, 512 * PS, 128 * PS, 0, 0, scratch.width, scratch.height);
		renderer.copyTextureToTexture(scratchTex, plateTex, null, _p2.set(x0 * PS, y0 * PS));
	}

	// ---- slots: every figure owns NPART instances in the batch
	const slots = [];
	for (let i = 0; i < NSLOT + staffDefs.length; i++) {
		const ids = new Int32Array(NPART);
		for (let k = 0; k < NPART; k++) {
			ids[k] = batch.addInstance(G.lap);
			batch.setVisibleAt(ids[k], false);
		}
		slots.push({
			i, ids, used: false, id: null, seed: 1, look: null, lookKey: "", seat: -1, act: TYPE, kit: null, m: 1,
			seatM: new THREE.Matrix4(), seatInv: new THREE.Matrix4(), D: new THREE.Vector3(), main: { x: 0, y: 0, z: 0, c: 1, s: 0 },
			anchor: new THREE.Vector3(), headW: new THREE.Vector3(), topC: 0.2, band: 0, crown: null, pose: new Float32Array(NP), face: 0, faceCode: -1,
			state: "focus", from: null, fromAct: TYPE, stateT: -1e9, stateDirty: false, since: 0, me: false, name: "", flag: null,
			arriveT: null, doneT: null, waveT: null, doneMin: 0, minutes: 0, plateState: 0, plateKey: -1, chipW: 200, nameW: 0, nameA: 0, plateH: 0.1, chip: [0, 0, 0, 0], nameR: [0, 0, 0, 0],
			pageOn: false, toolRest: new THREE.Matrix4(), drinkRest: new THREE.Matrix4(),
			drinkInHand: new THREE.Matrix4(), pick: { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: 1, px: 0, py: -1, pz: 0 }, pagePl: null,
			hairOnTorso: false, phonesFit: new THREE.Vector3(1, 1, 1), params: null, grip: 0, gripNow: 0, top: 0,
		});
	}
	const byId = new Map();
	const live = []; // slots in use, in a stable order

	// scratch objects (update allocates nothing)
	const [_m, _w, _root, _torso, _torsoN, _head, _h0, _h1] = Array.from({ length: 8 }, () => new THREE.Matrix4());
	const _hand = [_h0, _h1];
	const [_p, _s, _S, _E, _W, _d, _x, _y, _z, _f, _n, _pole] = Array.from({ length: 12 }, () => new THREE.Vector3());
	const _q = new THREE.Quaternion();
	const _e = new THREE.Euler();
	const _c4 = new THREE.Vector4();
	const _col = new THREE.Color();
	const _p2 = new THREE.Vector2();
	const _size = new THREE.Vector2();
	const _ray = new THREE.Ray();
	const ONE = new THREE.Vector3(1, 1, 1);
	const PICK_BOX = new THREE.Box3(new THREE.Vector3(-0.25, -0.3, -0.24), new THREE.Vector3(0.25, 0.86, 0.32));
	const B = new Float32Array(NP);
	const pal = (list) => list.map((h) => new THREE.Color(h));
	const C = { skin: pal(SKIN), hair: pal(HAIR), top: pal(TOP), trousers: pal(TROUSERS), beanie: pal(BEANIE), scarf: pal(SCARF), phones: pal(PHONES), frames: pal(FRAMES), white: new THREE.Color(1, 1, 1) };

	/** Matrix with +Y along dir, +Z as near as possible to hint, origin at `at`. */
	function aim(m, at, dir, hint) {
		_y.copy(dir);
		if (_y.lengthSq() < 1e-10) _y.set(0, 1, 0);
		_y.normalize();
		_x.crossVectors(_y, hint);
		if (_x.lengthSq() < 1e-8) _x.set(abs(_y.x) < 0.9 ? 1 : 0, 0, abs(_y.x) < 0.9 ? 0 : 1);
		_x.normalize();
		_z.crossVectors(_x, _y);
		_x.crossVectors(_y, _z);
		return m.makeBasis(_x, _y, _z).setPosition(at);
	}
	function put(s, k, local, root = _root) {
		batch.setMatrixAt(s.ids[PI_[k]], _w.multiplyMatrices(root, local));
	}
	function show(s, k, geoName, color, code = 0) {
		const id = s.ids[PI_[k]];
		if (!geoName) {
			batch.setVisibleAt(id, false);
			return;
		}
		batch.setGeometryIdAt(id, G[geoName]);
		batch.setVisibleAt(id, true);
		const c = color ?? C.white;
		batch.setColorAt(id, _c4.set(c.r, c.g, c.b, code));
	}

	// ---- dressing a figure from its look
	function dress(s) {
		const L = s.look;
		const me = s.me ? 16 : 0;
		const top = C.top[L.topColor];
		const trousers = C.trousers[(L.top + L.topColor * 3) % 5];
		const shoe = (L.hair + L.topColor + L.skin) % 3;
		show(s, "lap", "lap", trousers, me);
		show(s, "shinL", `shin${shoe}`, trousers, me);
		show(s, "shinR", `shin${shoe}`, trousers, me);
		show(s, "torso", `torso${L.top}`, top, me);
		show(s, "head", "head", C.skin[L.skin], me);
		s.faceCode = -1;
		if (L.hair === 7) {
			show(s, "hair", "hair7", C.beanie[L.topColor], me);
			show(s, "hairB", "tufts", C.hair[L.hairColor], me);
		} else {
			show(s, "hair", `hair${L.hair}`, C.hair[L.hairColor], me);
			show(s, "hairB", L.hair === 3 ? "drape" : null, C.hair[L.hairColor], me);
		}
		s.hairOnTorso = L.hair === 3;
		const ex = L.extra;
		show(s, "eyes", ex === 1 ? "glasses" : ex === 4 ? "round" : null, C.frames[(L.skin + L.hairColor) % 3], me);
		show(s, "phones", ex === 2 ? "phones" : null, C.phones[L.hairColor % 4], me);
		show(s, "scarf", ex === 3 || ex === 4 ? "scarf" : null, C.scarf[L.topColor], me);
		const f = fit[L.hair];
		s.phonesFit.set(f[0], f[1], 1);
		// hair top (or headphone band) above the head centre
		s.band = f[1] * 0.2 * (L.extra === 2);
		s.topC = max(f[2], s.band);
		s.crown = f[3];
		show(s, "uaL", `upper${L.top}`, top, me);
		show(s, "uaR", `upper${L.top}`, top, me);
		const fore = L.top === 3 ? "foreSkin" : L.top === 0 ? "foreFleece" : "fore";
		const foreC = L.top === 3 ? C.skin[L.skin] : top;
		show(s, "faL", fore, foreC, me);
		show(s, "faR", fore, foreC, me);
		show(s, "hL", "handL", C.skin[L.skin], me);
		show(s, "hR", "handR", C.skin[L.skin], me);
		s.gripNow = 0;
	}

	// ---- the desk: props by subject, placed once per seat or subject change
	function placeOnDesk(s, k, name, x, z, yaw, y = 0) {
		if (!name) return show(s, k, null);
		show(s, k, name, C.white, 0);
		const lx = x * s.m;
		const lyaw = yaw * s.m;
		_q.setFromAxisAngle(_y.set(0, 1, 0), lyaw);
		_m.compose(_p.set(s.D.x + lx, s.D.y + y, s.D.z + z), _q, ONE);
		// pens and pencils are modelled upright: lay them down on their side
		if (TOOLS.has(name)) _m.multiply(_w.makeRotationZ(PI / 2)).multiply(_w.makeTranslation(0.0048, -0.07, 0));
		put(s, k, _m, s.seatM);
		return _m;
	}
	function layout(s) {
		const kit = s.kit;
		const m = s.m;
		for (const k of ["p0", "p1", "p2", "p3", "tool", "page"]) show(s, k, null);
		// the main thing they work on, centred in the near half of the working area
		const mz = kit.mainZ ?? -0.06;
		const myaw = kit.act === WRITE ? 0.1 : 0;
		placeOnDesk(s, "p0", kit.main, 0, mz, myaw);
		const mpl = s.main;
		mpl.x = s.D.x;
		mpl.y = s.D.y;
		mpl.z = s.D.z + mz;
		mpl.c = cos(myaw * m);
		mpl.s = sin(myaw * m);
		s.top = TOPS[kit.main] ?? 0;
		kit.props.forEach(([name, x, z, yaw, y], i) => {
			if (i < 3) placeOnDesk(s, `p${i + 1}`, name, x, z, yaw, y ?? 0);
		});
		// screen
		if (kit.screen !== undefined) {
			const tablet = kit.main === "tablet";
			if (tablet) {
				_m.makeBasis(_x.set(-1, 0, 0), _y.set(0, 0, 1), _z.set(0, 1, 0)).scale(_s.set(0.212, 0.142, 1)).setPosition(0, 0.0086, 0);
			} else {
				const c = cos(LID);
				const sn = sin(LID);
				_m.makeBasis(_x.set(-1, 0, 0), _y.set(0, c, sn), _z.set(0, sn, -c)).scale(_s.set(0.25, 0.156, 1));
				_m.setPosition(0, 0.012 + 0.0965 * c + 0.0045 * sn, 0.095 + 0.0965 * sn - 0.0045 * c);
			}
			_w.compose(_p.set(s.D.x, s.D.y, s.D.z + mz), _q.identity(), ONE).premultiply(s.seatM).multiply(_m);
			screens.setMatrixAt(s.i, _w);
			aScr.setXYZW(s.i, kit.screen, hash(1, s.seed) * 40, 0.85 + hash(2, s.seed) * 0.3, kit.scroll ? 1 : 0);
		} else screens.setMatrixAt(s.i, ZERO);
		screens.instanceMatrix.needsUpdate = aScr.needsUpdate = true;
		// the tool rests beside the work; it moves to the hand while it is used
		if (kit.tool) {
			s.toolRest.copy(placeOnDesk(s, "tool", kit.tool, -0.165, -0.09, -0.6));
		}
		// the drink, its handle turned away from the hand that takes it
		const drink = floor(hash(3, s.seed) * 6);
		_q.setFromAxisAngle(_y.set(0, 1, 0), atan2(-0.87, 0.5 * m));
		s.drinkRest.compose(_p.set(s.D.x + DRINK_AT[0] * m, s.D.y, s.D.z + DRINK_AT[1]), _q, ONE);
		show(s, "drink", `drink${drink}`, C.white, 0);
		put(s, "drink", s.drinkRest, s.seatM);
		// the grip that picks the drink up, and the drink held in it: the hand stands
		// on its near side, thumb up, fingers going round the outside and the thumb round the inside
		const pk = s.pick;
		pk.fx = -0.5 * m;
		pk.fy = 0;
		pk.fz = 0.87;
		pk.px = 0.87 * m;
		pk.py = 0;
		pk.pz = 0.5;
		pk.x = s.D.x + DRINK_AT[0] * m - CUP_AT[0] * pk.fx + CUP_AT[1] * pk.px;
		pk.y = s.D.y + 0.05;
		pk.z = s.D.z + DRINK_AT[1] - CUP_AT[0] * pk.fz + CUP_AT[1] * pk.pz;
		aim(_m, _p.set(pk.x, pk.y, pk.z), _f.set(pk.fx, pk.fy, pk.fz), _n.set(-pk.px, -pk.py, -pk.pz));
		s.drinkInHand.copy(_m).invert().multiply(s.drinkRest);
		// the page that turns while reading
		s.pagePl = kit.act === READ ? s.main : null;
		if (s.pagePl) show(s, "page", "page", C.white, 0);
		put(s, "page", ZERO);
		s.pageOn = false;
	}

	function seatPlace(s, seat) {
		s.seatM.makeRotationY(seat.yaw).setPosition(seat.x, seat.y, seat.z);
		s.seatInv.copy(s.seatM).invert();
		s.D.set(seat.desk[0], seat.desk[1], seat.desk[2]).applyMatrix4(s.seatInv);
		s.anchor.set(0, BODY.spine[1] + BODY.neck + 0.207 + s.topC, 0.03).applyMatrix4(s.seatM);
	}

	function assign(s, p, fresh) {
		const seat = seats[p.seat];
		if (!seat) return false;
		const look = cleanLook(p.look) ?? randomLook(seeded(hashSeed(String(p.id))));
		const lookKey = `${look.skin}${look.hair}${look.hairColor}${look.top}${look.topColor}${look.extra}`;
		const me = Boolean(p.me);
		const name = cleanName(p.name ?? "") ?? "";
		const flag = validCountry(p.flag) ?? null;
		if (fresh) {
			s.seed = hashSeed(String(p.id));
			const r = seeded(s.seed);
			s.m = r() < 0.13 ? -1 : 1;
			s.params = {
				ph: r() * 100, breathP: 3.6 + r() * 1.4, blinkP: 2.6 + r() * 2.8, thinkP: 24 + r() * 30, thinkO: r() * 40,
				pageP: 20 + r() * 20, pageO: r() * 20, lineDur: 2.6 + r() * 1.6, typeHz: 5 + r() * 3, sipP: 18 + r() * 16,
				sipO: r() * 20, stretchP: 50 + r() * 30, stretchO: r() * 30, tempo: 78 + r() * 34, doze: r() < 0.6 ? 0 : 1, alt: r(),
			};
			s.stateT = -1e9;
			s.arriveT = s.doneT = s.waveT = null;
			s.state = p.state;
		}
		const lookChanged = fresh || lookKey !== s.lookKey || me !== s.me;
		s.me = me;
		if (lookChanged) {
			s.look = look;
			s.lookKey = lookKey;
			dress(s);
		}
		const subject = clamp(Number(p.subject) | 0, 0, KITS.length - 1);
		const kit = s.params.alt < 0.5 ? ALT_KITS[subject] : KITS[subject];
		const moved = fresh || p.seat !== s.seat || kit !== s.kit || lookChanged;
		if (moved) {
			s.seat = p.seat;
			seatPlace(s, seat);
			if (!fresh && s.kit && kit.act !== s.kit.act) {
				s.from = s.state;
				s.fromAct = s.act;
				s.stateDirty = true;
			}
			s.kit = kit;
			s.act = kit.act;
			layout(s);
		}
		if (!fresh && p.state !== s.state) {
			if (s.state === "focus" && p.state === "break") s.doneMin = max(1, round((p.since - s.since) / 60000));
			s.from = s.state;
			s.fromAct = s.act;
			s.stateDirty = true;
			s.state = p.state;
		}
		s.since = Number(p.since) || 0;
		if (name !== s.name || flag !== s.flag) s.plateKey = -1;
		s.name = name;
		s.flag = flag;
		return true;
	}

	// ---- poses
	function focusPose(s, act, t, a) {
		const P = s.params;
		const m = s.m;
		const sd = -m; // the side of the working hand: -1 is the right hand
		const pl = s.main;
		s.hold = 0;
		if (act === TYPE) {
			const env = sstep(-0.15, 0.4, noise(t * 0.33 + P.ph, s.seed + 3));
			a[LEAN] = 0.15;
			a[HP] = 0.22 + 0.015 * env * sin(t * 13 + P.ph);
			for (let k = 0; k < 2; k++) {
				const side = k ? -1 : 1;
				const tap = env * max(0, sin(TAU * P.typeHz * t + (side > 0 ? 0 : 2.1) + 1.2 * noise(t * 1.7, s.seed + side)));
				const o = onProp(pl, side * 0.062 + 0.014 * noise(t * 0.6 + side * 9, s.seed + 7), 0.0135 + 0.003 * (1 - tap), 0.012 + 0.008 * noise(t * 0.5 + side, s.seed + 8));
				rest(a, side, 1, o[0], o[1], o[2], -side * 0.18, 1);
				shape(s, side, tap > 0.5 ? TAP : KEYS); // two shapes, taken in turn, are the fingers at work
			}
			s.face = 0;
		} else if (act === WRITE || act === DRAW) {
			let o;
			if (act === WRITE) {
				const u = t / P.lineDur + P.ph;
				const li = floor(u);
				const f = u - li;
				const row = li % 7;
				const sweep = f < 0.84 ? f / 0.84 : 1 - sstep(0.84, 1, f);
				const lift = f < 0.84 ? 0.002 + 0.003 * abs(sin(TAU * 4.3 * t)) : 0.014 * sin((PI * (f - 0.84)) / 0.16);
				const lx = -m * 0.068 + 0.05 - 0.1 * sweep + 0.003 * sin(t * 27);
				o = onProp(pl, lx, topAt(s.top, lx) + lift, 0.06 - row * 0.017);
			} else {
				const lift = 0.012 * sstep(0.7, 0.95, abs(sin(t * 0.45 + P.ph)));
				o = onProp(pl, 0.05 * sin(t * 0.9 + P.ph) + 0.02 * sin(t * 2.3 + P.ph * 2) - m * 0.02, s.top + 0.0005 + lift, 0.03 * cos(t * 0.7 + P.ph) + 0.012 * sin(t * 1.9));
			}
			const tx = o[0];
			a[HY] = clamp(atan2(tx, o[2] - 0.05) * 0.7, -0.45, 0.45);
			// the pen's tip is the point that is placed; the hand that holds it comes out beside and above
			reach(a, sd, 1, o[0], o[1], o[2], -sd * PEN_F[0], PEN_F[1], PEN_F[2], -sd * PEN_F[3], PEN_F[4], PEN_F[5], PEN_AT[0], PEN_AT[1], PEN_AT[2]);
			shape(s, sd, PEN);
			const h = onProp(pl, m * 0.085, topAt(s.top, 0.085) + 0.001, -0.01);
			rest(a, -sd, 1, h[0], h[1], h[2], sd * 0.4, 1, FLAT_AT);
			shape(s, -sd, FLAT);
			a[LEAN] = 0.2;
			a[HP] = 0.42;
			s.hold = 1;
			s.face = 0;
		} else if (act === READ) {
			a[LEAN] = 0.16;
			a[HP] = 0.42 + 0.04 * sin(t * 0.21 + P.ph);
			a[HY] = 0.13 * sin((TAU * t) / 9 + P.ph) + 0.03 * noise(t * 0.8, s.seed);
			for (let k = 0; k < 2; k++) {
				const side = k ? -1 : 1;
				const o = onProp(pl, side * 0.128, topAt(s.top, 0.128) + 0.001, -0.045);
				rest(a, side, 1, o[0], o[1], o[2], -side * 0.5, 1, FLAT_AT);
				shape(s, side, FLAT);
			}
			const turn = pageTurn(s, t);
			if (turn >= 0) {
				const th = 0.05 + (PI - 0.1) * ease(turn);
				// the right hand lifts the page by its near corner, from outside the book, and flicks it over
				const o = onProp(pl, -0.136 * cos(th), 0.025 + 0.136 * sin(th), -0.096);
				const w = win(turn, 0, 0.34, 0.12);
				reach(a, -1, w, o[0], o[1], o[2], 0.5, 0.15, 0.85, 0.1, -0.95, 0.2, PINCH_AT[0], PINCH_AT[1], PINCH_AT[2]);
				if (w > 0.4) shape(s, -1, PEN);
			}
			s.face = fract(t / 17 + P.ph) < 0.3 ? 1 : 0;
		} else {
			// music practice: fingers drum the desk in time, head nods on the beat
			const b = (t * P.tempo) / 60 + P.ph;
			for (let k = 0; k < 2; k++) {
				const side = k ? -1 : 1;
				const tap = exp(-7 * fract(b + (side > 0 ? 0.5 : 0)));
				rest(a, side, 1, s.D.x + side * 0.085, s.D.y + 0.001 + 0.012 * (1 - tap), s.D.z - 0.11, -side * 0.15, 1);
				shape(s, side, tap > 0.5 ? TAP : KEYS);
			}
			a[HP] = 0.4 + 0.035 * exp(-6 * fract(b));
			a[TWIST] = 0.03 * sin((b * PI) / 2);
			a[LEAN] = 0.1;
			s.face = 1;
		}
		// thinking beats: chin on hand, a look up, a tap of the pen
		const tc = (t + P.thinkO) / P.thinkP;
		const k = floor(tc);
		const x = (tc - k) * P.thinkP;
		const w = win(x, 0, 3.5 + 3 * hash(k, s.seed + 11), 0.8);
		if (w > 0) {
			const beat = floor(hash(k, s.seed + 12) * 3);
			if (beat === 0) {
				blendHand(a, sd, w, sd * 0.04, 0.355, 0.13, -sd * 0.1, 1, 0.1, -sd * 0.3, 0, -1); // chin on a fist
				if (w > 0.5) shape(s, sd, PEN);
				a[HP] = mix(a[HP], 0.02, w);
				a[HY] = mix(a[HY], 0.28 * sd, w);
				a[LEAN] = mix(a[LEAN], 0.12, w);
				if (w > 0.5) s.hold = 0;
			} else if (beat === 1) {
				a[HP] = mix(a[HP], -0.24, w);
				a[HY] = mix(a[HY], hash(k, s.seed + 13) < 0.5 ? 0.5 : -0.5, w);
				a[LEAN] = mix(a[LEAN], 0.04, w);
			} else if (act === WRITE || act === DRAW) {
				const o = sd > 0 ? LW : RW;
				a[o + 1] += w * (0.02 + 0.012 * abs(sin(TAU * 2.2 * t)));
				a[HP] = mix(a[HP], 0.3, w);
			}
			if (w > 0.5 && beat < 2) s.face = 5;
		}
	}
	/** Progress 0..1 of a page turn at t, or -1. */
	function pageTurn(s, t) {
		const P = s.params;
		const k = floor((t - P.pageO) / P.pageP);
		for (let j = k - 1; j <= k; j++) {
			const t0 = (j + 0.5) * P.pageP + P.pageO + (hash(j, s.seed + 31) - 0.5) * 0.4 * P.pageP;
			if (t >= t0 && t < t0 + 1.1) return (t - t0) / 1.1;
		}
		return -1;
	}
	function breakPose(s, t, a) {
		const P = s.params;
		const sd = -s.m;
		a[LEAN] = -0.1 + 0.02 * noise(t * 0.2, s.seed + 21);
		a[HY] = 0.7 * noise(t / 5.5 + P.ph, s.seed + 22);
		a[HP] = -0.04 + 0.1 * noise(t / 4.5 + 3, s.seed + 23);
		a[HR_] = 0.06 * noise(t / 6 + 9, s.seed + 24);
		a[LEGL] = 0.22 * sin(TAU * 0.62 * t + P.ph);
		a[LEGR] = 0.22 * sin(TAU * 0.62 * t + P.ph + 2.4);
		lapHands(a);
		s.face = 1;
		s.hold = 0;
		// a sip: reach, lift to the mouth, set it down
		const sx = fract((t + P.sipO) / P.sipP) * P.sipP;
		if (sx < 4.6 && t - sx > s.stateT + 1.2) {
			// (a sip that would begin while they are still settling into the break is skipped)
			const pk = s.pick;
			const reach = win(sx, 0.55, 4.05, 0.4);
			const lift = win(sx, 1, 3.6, 0.7);
			// out of the lap and over the desk's edge, then in from the side with the hand open, which closes on the drink
			blendHand(a, sd, win(sx, 0, 4.6, 0.4), sd * 0.16, s.D.y + 0.11, s.D.z - 0.3, pk.fx, -0.2, pk.fz, pk.px, pk.py, pk.pz);
			blendHand(a, sd, win(sx, 0.25, 4.35, 0.4), pk.x - 0.075 * pk.px, pk.y + 0.012, pk.z - 0.075 * pk.pz, pk.fx, pk.fy, pk.fz, pk.px, pk.py, pk.pz);
			blendHand(a, sd, reach, pk.x, pk.y, pk.z, pk.fx, pk.fy, pk.fz, pk.px, pk.py, pk.pz);
			blendHand(a, sd, lift, sd * 0.054, 0.492, 0.159, 0.1 * s.m, 0.55, 0.83, 0.994 * s.m, -0.057, -0.082); // tipped to the mouth
			if (reach > 0.2) shape(s, sd, reach > 0.93 ? CUP : OPEN);
			a[LEAN] = mix(a[LEAN], 0.12, reach * (1 - lift));
			a[HP] = mix(a[HP], -0.1, lift);
			a[HY] = mix(a[HY], 0, reach);
			if (sx > 0.95 && sx < 3.65) s.hold = 2;
		}
		// a big stretch now and then
		const st = fract((t + P.stretchO) / P.stretchP) * P.stretchP;
		if (st < 3.8 && !(s.hold & 2)) {
			const w = win(st, 0, 3.8, 0.9);
			for (let k = 0; k < 2; k++) {
				const side = k ? -1 : 1;
				raise(a, side, w, side * 0.31, 0.62, -0.02, side * 0.5, 1, 0, -side * 0.2, 0.1, 0.95); // arms up and out, clear of the head
				if (w > 0.5) shape(s, side, OPEN);
			}
			a[LEAN] = mix(a[LEAN], -0.16, w);
			a[HP] = mix(a[HP], -0.25, w);
			if (w > 0.5) s.face = 7;
		}
	}
	function awayPose(s, t, a) {
		const P = s.params;
		a[BREATH] *= 1.6;
		s.face = 3;
		s.hold = 0;
		if (P.doze === 0) {
			// head down on folded arms
			const up = 2 * topAt(s.top, 0.14); // the head lies on the arms, not in them
			a[LEAN] = 0.31 - up;
			a[HP] = 0.5 - up;
			a[HR_] = 0.2 * s.m;
			a[HY] = 0.2 * s.m;
			const on = s.D.y + topAt(s.top, 0.14); // the arms lie on whatever is on the desk
			blendHand(a, 1, 1, -0.065, on + 0.05, s.D.z - 0.12, -1, -0.05, 0.25, 0, -1, 0);
			blendHand(a, -1, 1, 0.07, on + 0.062, s.D.z - 0.095, 1, -0.05, 0.3, 0, -1, 0);
			s.grip = FLAT * 9;
		} else {
			// nodding off upright
			const c = fract(t / 7 + P.ph);
			const droop = c < 0.86 ? sstep(0, 0.86, c) : 1 - sstep(0.86, 0.93, c);
			a[LEAN] = 0.06 + 0.05 * droop;
			a[HP] = 0.12 + 0.6 * droop;
			a[HR_] = 0.08 * droop * s.m;
			lapHands(a);
			if (c > 0.86 && c < 0.95) s.face = 2;
		}
	}
	function statePose(s, state, act, t, a) {
		a.fill(0);
		a[SCALE] = 1;
		s.grip = 0;
		const P = s.params;
		a[BREATH] = sin((TAU * t) / P.breathP + P.ph);
		if (state === "break") breakPose(s, t, a);
		else if (state === "away") awayPose(s, t, a);
		else focusPose(s, act, t, a);
		a[HY] += 0.05 * noise(t * 0.13 + P.ph, s.seed + 1);
		a[HR_] += 0.035 * noise(t * 0.11 + 7, s.seed + 2);
	}
	function pose(s, t) {
		const a = s.pose;
		statePose(s, s.state, s.act, t, a);
		const since = t - s.stateT;
		if (since < 1.2 && s.from) {
			// ease out of the previous state; it keeps its face and its pen or mug until halfway
			const face = s.face;
			const hold = s.hold;
			const grip = s.grip;
			statePose(s, s.from, s.fromAct, t, B);
			const k = sstep(0, 1.2, since);
			for (let h = LW; h <= RW; h += 3) {
				// a hand going between the lap and the desk rises over the desk's edge on its way
				const edge = s.D.y + 0.03;
				if (B[h + 1] < edge === a[h + 1] < edge) continue;
				const e = sstep(0, 0.55, k);
				B[h] = mix(B[h], h === LW ? 0.16 : -0.16, e);
				B[h + 1] = mix(B[h + 1], s.D.y + 0.11, e);
				B[h + 2] = mix(B[h + 2], s.D.z - 0.3, e);
				const e2 = sstep(0.45, 1, k);
				for (let i = 0; i < 3; i++) B[h + i] = (mix(B[h + i], a[h + i], e2) - a[h + i] * k) / (1 - k || 1);
			}
			for (let i = 0; i < NP; i++) a[i] = mix(B[i], a[i], k);
			if (k >= 0.5) {
				s.face = face;
				s.hold = hold;
				s.grip = grip;
			}
		}
		// pulses
		const P = s.params;
		if (s.arriveT !== null) {
			const u = (t - s.arriveT) / 0.85;
			if (u >= 0 && u < 1) {
				const hop = sstep(0.22, 0.66, u);
				const land = u > 0.66 ? (u - 0.66) / 0.34 : 0;
				a[HOP] = 0.3 * (1 - hop);
				a[HOP + 1] = -0.17 * (1 - hop) + 0.2 * sin(PI * hop);
				a[HOP + 2] = -0.16 * (1 - hop);
				a[SQ] = land > 0 ? 0.14 * exp(-5 * land) * cos(land * 10) : -0.07 * sin(PI * hop);
				const x = u / 0.22;
				a[SCALE] = u < 0.22 ? 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2 : 1;
				a[LEGL] = a[LEGR] = -0.15 * (1 - hop);
				for (let k = 0; k < 2; k++) {
					const side = k ? -1 : 1;
					blendHand(a, side, 1 - sstep(0.7, 1, u), side * 0.25, 0.33, 0.03, side * 0.5, -0.3, 0.6, -side, 0, 0);
				}
				s.face = 4;
				s.hold = 0;
				if (u < 0.85) s.grip = OPEN * 9;
			}
		}
		if (s.doneT !== null) {
			const u = (t - s.doneT) / 2.8;
			if (u >= 0 && u < 1) {
				const w = win(u, 0, 1, 0.12);
				for (let k = 0; k < 2; k++) {
					const side = k ? -1 : 1;
					raise(a, side, w, side * 0.25 + 0.02 * sin(t * 9 + side), 0.72 + 0.02 * sin(t * 7), 0.04, side * 0.35, 1, 0.1, 0, 0, 1); // a V of raised arms
				}
				a[HOP + 1] += 0.035 * abs(sin(PI * u * 3)) * w;
				a[LEAN] = mix(a[LEAN], -0.06, w);
				a[HP] = mix(a[HP], -0.15, w);
				if (w > 0.3) {
					s.face = 4;
					s.hold = 0;
					s.grip = OPEN * 9;
				}
			}
		}
		// (someone asleep on their arms does not wave back)
		if (s.waveT !== null && !(s.state === "away" && P.doze === 0)) {
			const u = (t - s.waveT) / 1.9;
			if (u >= 0 && u < 1) {
				const w = win(u, 0, 1, 0.18);
				const side = s.m;
				raise(a, side, w, side * 0.31 + 0.03 * sin(TAU * 2.2 * t), 0.6, 0, side * 0.3, 1, 0.1, 0, 0, 1);
				a[HY] = mix(a[HY], 0.35 * side, w * 0.6);
				a[HP] = mix(a[HP], -0.1, w);
				if (w > 0.4) {
					s.face = 6;
					shape(s, side, OPEN);
				}
			}
		}
		// blinks on open eyes
		if (s.face === 0 || s.face === 1 || s.face === 5 || s.face === 6) {
			const k = floor((t + P.ph) / P.blinkP);
			const x = t + P.ph - k * P.blinkP - hash(k, s.seed + 41) * 0.8;
			if ((x >= 0 && x < 0.13) || (hash(k, s.seed + 42) > 0.85 && x > 0.26 && x < 0.39)) s.face = 2;
		}
	}

	/** IK for one arm: elbow E from shoulder S and wrist W (W is pulled in when out of reach). */
	function solveArm(S, W, side) {
		const a = BODY.upper;
		const b = BODY.fore;
		_d.subVectors(W, S);
		let len = _d.length();
		const far = a + b - 0.003;
		const near = abs(a - b) + 0.02;
		if (len > far || len < near) {
			const l2 = clamp(len, near, far);
			if (len < 1e-6) _d.set(0, -1, 0.1);
			_d.setLength(l2);
			W.copy(S).add(_d);
			len = l2;
		}
		_d.divideScalar(len);
		const ca = clamp((a * a + len * len - b * b) / (2 * a * len), -1, 1);
		const sa = sqrt(1 - ca * ca);
		_pole.set(side * 0.5, -0.7, -0.45);
		_pole.addScaledVector(_d, -_pole.dot(_d)).normalize();
		_E.copy(S).addScaledVector(_d, a * ca).addScaledVector(_pole, a * sa);
	}

	/** Solve the pose into part matrices. */
	function solve(s, t) {
		const a = s.pose;
		_root.copy(s.seatM);
		if (a[SCALE] !== 1 || a[SQ] !== 0 || a[HOP] !== 0 || a[HOP + 1] !== 0) {
			const sc = a[SCALE];
			_m.compose(_p.set(a[HOP], a[HOP + 1], a[HOP + 2]), _q.identity(), _s.set(sc * (1 + a[SQ] * 0.5), sc * (1 - a[SQ]), sc * (1 + a[SQ] * 0.5)));
			_root.multiply(_m);
		}
		put(s, "lap", _m.identity());
		// torso, unscaled frame for what hangs off it, breathing on the torso itself
		_q.setFromEuler(_e.set(a[LEAN], a[TWIST], a[TILT], "YXZ"));
		_torsoN.compose(_p.set(BODY.spine[0], BODY.spine[1], BODY.spine[2]), _q, ONE);
		const br = a[BREATH];
		_torso.copy(_torsoN).scale(_s.set(1 + 0.006 * br, 1 + 0.012 * br, 1 + 0.01 * br));
		put(s, "torso", _torso);
		put(s, "scarf", _torso);
		// head and what it wears
		_q.setFromEuler(_e.set(a[HP], a[HY], a[HR_], "YXZ"));
		_head.compose(_p.set(0, BODY.neck + 0.004 * br, 0), _q, ONE).premultiply(_torsoN).multiply(T_HEAD);
		put(s, "head", _head);
		put(s, "hair", _head);
		put(s, "eyes", _head);
		put(s, "hairB", s.hairOnTorso ? _torsoN : _head);
		_m.copy(_head).scale(s.phonesFit);
		put(s, "phones", _m);
		s.headW.setFromMatrixPosition(_w.multiplyMatrices(_root, _head));
		// the plate rides just above the hair wherever the head goes: the highest crown point as the head is tilted now
		const we = _w.elements;
		const cr = s.crown;
		let top = s.band * we[5];
		for (let i = 0; i < 15; i += 3) top = max(top, we[1] * cr[i] + we[5] * cr[i + 1] + we[9] * cr[i + 2]);
		s.anchor.copy(s.headW).y += top + 0.025;
		// face: expression cell + the visitor's flag
		const code = s.face + (s.me ? 16 : 0);
		if (code !== s.faceCode) {
			s.faceCode = code;
			const c = C.skin[s.look.skin];
			batch.setColorAt(s.ids[PI_.head], _c4.set(c.r, c.g, c.b, code));
		}
		// arms
		for (let k = 0; k < 2; k++) {
			const side = k ? -1 : 1;
			const w = side > 0 ? LW : RW;
			const f = side > 0 ? LF : RF;
			_S.set(side * BODY.shoulder[0], BODY.shoulder[1] + 0.003 * br, BODY.shoulder[2]).applyMatrix4(_torsoN);
			_W.set(a[w], a[w + 1], a[w + 2]);
			solveArm(_S, _W, side);
			_n.set(side, 0, 0);
			aim(_m, _S, _d.subVectors(_E, _S), _n);
			put(s, side > 0 ? "uaL" : "uaR", _m);
			aim(_m, _E, _d.subVectors(_W, _E), _n);
			put(s, side > 0 ? "faL" : "faR", _m);
			const hand = _hand[k];
			aim(hand, _W, _f.set(a[f], a[f + 1], a[f + 2]), _n.set(-a[f + 3], -a[f + 4], -a[f + 5]));
			put(s, side > 0 ? "hL" : "hR", hand);
			const g = (s.grip >> (k * 3)) & 7;
			if (g !== ((s.gripNow >> (k * 3)) & 7)) batch.setGeometryIdAt(s.ids[side > 0 ? PI_.hL : PI_.hR], HAND_G[k][g]);
		}
		s.gripNow = s.grip | 0;
		if (s.crew) return; // staff stand: their legs and things are placed in staffFrame
		// legs
		for (let k = 0; k < 2; k++) {
			const side = k ? -1 : 1;
			_m.makeRotationX(-(side > 0 ? a[LEGL] : a[LEGR])).setPosition(side * BODY.knee[0], BODY.knee[1], BODY.knee[2]);
			put(s, side > 0 ? "shinL" : "shinR", _m);
		}
		// the working hand's tool, the drink and the turning page
		const work = _hand[s.m > 0 ? 1 : 0];
		if (s.kit.tool) {
			if (s.hold & 1) {
				put(s, "tool", _m.copy(work).multiply(penIn[s.m > 0 ? 1 : 0]));
			} else put(s, "tool", s.toolRest, s.seatM);
		}
		if (s.hold & 2) put(s, "drink", _m.copy(work).multiply(s.drinkInHand));
		else put(s, "drink", s.drinkRest, s.seatM);
		if (s.pagePl) {
			const turn = s.state === "focus" ? pageTurn(s, t) : -1;
			if (turn >= 0) {
				const pl = s.pagePl;
				const th = 0.05 + (PI - 0.1) * ease(turn);
				_m.makeRotationY(atan2(pl.s, pl.c)).setPosition(pl.x, pl.y + 0.019, pl.z);
				_m.multiply(_w.makeRotationZ(-th));
				put(s, "page", _m, s.seatM);
				s.pageOn = true;
			} else if (s.pageOn) {
				put(s, "page", ZERO);
				s.pageOn = false;
			}
		}
	}

	// ---- staff: the room's own crew (room.staff), the same toy in the room's
	// uniform. They are not people: no seat, no plate, no id, never in `live`,
	// so pick(), the counts and the room server never see them. Each walks its
	// loop (staffPath) on the room's clock and works at the stops.
	const I4 = new THREE.Matrix4();
	const GRIP = [1, -1].map((side) => new THREE.Matrix4().makeRotationZ((-side * PI) / 2).setPosition(0, 0.05, -0.035)); // a thing upright in the left, the right fist
	const STRIDE = 0.6; // metres a pair of steps covers, matched to the swing of the legs
	const SIDES = [1, -1]; // left, right
	const staff = staffDefs.map((def, k) => {
		const s = slots[NSLOT + k];
		const tint = (pair) => (pair ? new THREE.Color(pair[1]) : null);
		s.used = true;
		s.crew = def;
		s.seed = hashSeed(`staff:${def.role}:${k}`);
		s.look = cleanLook(def.look) ?? randomLook(seeded(s.seed));
		s.path = staffPath(def.route, def.speed);
		s.at = {};
		dress(s);
		const dark = C.trousers[3];
		for (const [slot, name] of [["lap", "hips"], ["shinL", "shin1"], ["shinR", "shin1"], ["p2", "thigh"], ["p3", "thigh"], ["p0", def.board && "board"]]) show(s, slot, name, dark);
		show(s, "scarf", def.wear?.[0], tint(def.wear));
		show(s, "phones", def.cap && "cap", tint([0, def.cap]));
		s.phonesFit.set(1, 1, 1);
		show(s, "drink", def.left?.[0], tint(def.left));
		show(s, "tool", def.right?.[0], tint(def.right));
		show(s, "page", def.cart && "cart");
		show(s, "p1", null);
		// the duckboard they stand on behind a counter, and where the left hand's thing waits
		if (def.board) put(s, "p0", _m.makeScale(def.board[2], def.lift, def.board[3]).setPosition(def.board[0], def.lift, def.board[1]), I4);
		if (def.rest) s.drinkRest.makeTranslation(...def.rest);
		else s.drinkRest.copy(ZERO);
		return s;
	});
	/** An upright grip: wrist at (x, y, z), fingers forward and inward, tipped by `tilt` to pour. */
	const grip = (a, side, w, x, y, z, tilt) => blendHand(a, side, w, x, y, z, -side * 0.7, 0, 0.7, -side * 0.7, tilt, -0.7);
	let astir = false; // someone is walking: their shadow has to follow
	function staffFrame(sec) {
		astir = false;
		for (const s of staff) {
			const def = s.crew;
			const o = s.path.at(kit.reduced ? s.path.home : sec, s.at);
			const t = kit.reduced ? 0 : sec;
			const { act, u, h, v } = o;
			const walking = u < 0;
			const mid = u > h / 2;
			const lift = def.lift ?? 0;
			const sw = 0.34 * v * sin((TAU * o.d) / STRIDE); // the left thigh's swing; the right mirrors it
			const y = lift + 0.45 * cos(sw) - 0.03;
			if (walking) astir = true;
			const a = s.pose;
			a.fill(0);
			a[SCALE] = 1;
			a[BREATH] = sin(t * 1.5 + s.seed);
			a[TWIST] = 0.3 * sw;
			a[LEAN] = 0.05 * v;
			a[HP] = 0.04;
			a[HY] = 0.3 * (1 - v) * noise(t / 4, s.seed);
			// arms hang and swing against the legs
			for (const side of SIDES) blendHand(a, side, 1, side * 0.19, 0.045, 0.015 - side * 0.25 * sw, 0, -1, 0.12, -side, 0, 0);
			// the left hand carries what it took: from a "take" to a "put" or a "reach", while
			// polishing, and through a stop to idle or look at that was reached carrying it
			const held = def.left && (walking ? o.how === 2 : act === "take" ? mid : act === "put" ? !mid : act === "reach" ? o.how === 2 && !mid : act === "polish" || ((act === "idle" || act === "look") && o.how === 2));
			if (held) grip(a, 1, 1, 0.1, 0.2, 0.19, 0);
			if (def.right) grip(a, -1, 1, -0.19, 0.09, 0.1 + 0.2 * sw, 0); // the right hand keeps its thing upright
			// both hands on the trolley's handle while it is pushed, and just before and after
			const push = clamp(max(o.how === 1 ? 1 - u / 0.4 : 0, o.next === 1 && !walking ? 1 - (h - u) / 0.4 : 0), 0, 1);
			if (push) {
				for (const side of SIDES) blendHand(a, side, push, side * 0.11, 0.25, 0.2, 0, -0.3, 1, 0, -1, 0);
				a[LEAN] += 0.08 * push;
			}
			// the work at a stop
			const w = walking ? 0 : win(u, 0, h, min(0.6, h / 2));
			let lean = 0;
			let nod = 0.04;
			let capW = 0;
			if (act === "polish") {
				// a cloth turned round the thing, which is held up to the light now and then
				const up = win(fract(u / 7), 0.55, 0.85, 0.1);
				const c = 0.022 * (1 - up);
				grip(a, 1, w, 0.05, 0.27 + 0.13 * up, 0.2, 0);
				blendHand(a, -1, w, c * cos(u * 9) - 0.035, 0.3 + c * sin(u * 9), 0.21, 0.7, 0.25, 0.65, 0.7, 0, -0.7);
				nod = 0.34 - 0.45 * up;
			} else if (act === "wipe") {
				const top = def.rest ? def.rest[1] - y : 0.345; // just over the counter the thing waits on
				blendHand(a, -1, w, 0.13 * sin(u * 2.3) - 0.04, top, 0.27 + 0.03 * sin(u * 4.6), 0, -0.3, 1, 0, -1, 0);
				blendHand(a, 1, w, 0.15, top, 0.2, -0.3, -0.2, 1, 0, -1, 0);
				lean = 0.2;
				nod = 0.35;
			} else if (act === "take" || act === "put") {
				// to where the thing waits (def.rest, a world point), or into the trolley
				let x = 0.08;
				let hy = 0.26;
				let z = 0.3;
				if (def.rest) {
					const dx = def.rest[0] - o.x;
					const dz = def.rest[2] - o.z;
					x = dx * cos(o.yaw) - dz * sin(o.yaw) + 0.06;
					hy = def.rest[1] - y + 0.04;
					z = dx * sin(o.yaw) + dz * cos(o.yaw) - 0.01;
				}
				grip(a, 1, w, x, hy, z, 0);
				lean = 0.22;
				nod = 0.4;
			} else if (act === "reach") {
				// up to a shelf, on tiptoe
				const side = held || (def.left && o.how === 2) ? 1 : -1;
				grip(a, side, w, side * 0.07, 0.6, 0.22, 0.8);
				a[HOP + 1] = 0.02 * w;
				nod = -0.3;
			} else if (act === "pour") {
				grip(a, -1, w, -0.07, 0.3, 0.3, 0.9 * win(u, 0.6, h - 0.4, 0.6));
				lean = 0.14;
				nod = 0.38;
			} else if (act === "look") {
				// a look to each side, and a touch of the cap
				a[HY] = mix(a[HY], 0.75 * sin((TAU * u) / h), w);
				nod = 0.1;
				capW = def.cap ? win(u, h * 0.4, h * 0.65, 0.3) : 0;
				if (capW) blendHand(a, -1, capW, -0.13, 0.62, 0.14, 0.5, 0.8, 0.2, 0.3, 0, -1);
			}
			// the hands' shapes: closed round what they carry or push, flat on the
			// counter or the cap's peak, open to take something or let it go
			let gl = held || push > 0.5 ? CUP : REST;
			let gr = def.right || push > 0.5 ? CUP : REST;
			if (w > 0.3) {
				if (act === "wipe") gl = gr = FLAT;
				else if ((act === "take" || act === "put") && !held) gl = OPEN;
				else if (act === "reach" && !held) {
					if (def.left && o.how === 2) gl = OPEN; // the book is on the shelf: the hand lets it go
					else if (!def.right) gr = OPEN;
				}
			}
			if (capW > 0.3) gr = FLAT;
			s.grip = gl | (gr << 3);
			a[LEAN] = mix(a[LEAN], lean, w);
			a[HP] = mix(a[HP], nod, w);
			s.face = fract(t / 3.7 + s.seed / 7) < 0.035 ? 2 : 1;
			s.seatM.makeRotationY(o.yaw).setPosition(o.x, y, o.z);
			solve(s, t);
			// thighs from the hips, shins from the knees; the leg that swings forward bends
			for (const side of SIDES) {
				_head.makeRotationX(-side * sw).setPosition(side * 0.068, 0.03, -0.004);
				put(s, side > 0 ? "p2" : "p3", _head);
				_head.multiply(_torso.makeTranslation(0, -0.2, 0)).multiply(_torso.makeRotationX(1.2 * v * max(0, side * cos((TAU * o.d) / STRIDE))));
				put(s, side > 0 ? "shinL" : "shinR", _head);
			}
			if (def.right) put(s, "tool", _m.copy(_hand[1]).multiply(GRIP[1]));
			if (def.left) held ? put(s, "drink", _m.copy(_hand[0]).multiply(GRIP[0])) : put(s, "drink", s.drinkRest, I4);
			if (def.cart) put(s, "page", _m.makeRotationY(o.cyaw).setPosition(o.cx, 0, o.cz), I4);
		}
	}

	// ---- plates
	let labelMode = "near";
	let hushSeat = -1; // the seat the camera sits behind: its plate would float in your face
	let detailK = 1;
	const cheerQueue = [];
	const cheerLive = [];

	function plateFor(s, nowMs, t) {
		const doneOn = s.doneT !== null && t - s.doneT < 3.6;
		const st = doneOn ? 3 : s.state === "break" ? 1 : s.state === "away" ? 2 : 0;
		const minutes = max(0, floor((nowMs - s.since) / 60000));
		const key = st * 2 + (s.me ? 1 : 0) + (st === 0 ? minutes * 8 : st === 3 ? s.doneMin * 8 : 0);
		if (key !== s.plateKey) {
			s.plateKey = key;
			s.plateState = st;
			s.minutes = minutes;
			paintPlate(s);
		}
		return doneOn ? win(t - s.doneT, 0, 3.6, 0.4) : 0;
	}

	let n = 0; // billboards queued this frame
	/** Queue a billboard standing on (x, y, z), w by h metres, showing atlas rect r = [u0, v0, u1, v1]. */
	function emit(x, y, z, w, h, r, a, g) {
		if (n >= NPL || a < 0.01) return;
		const it = items[n++];
		it.x = x;
		it.y = y;
		it.z = z;
		it.w = w;
		it.h = h;
		it.r = r;
		it.a = a;
		it.g = g;
	}
	function updatePlates(t, dt, nowMs, camera) {
		renderer.getSize(_size);
		const k = (2 * Math.tan(THREE.MathUtils.degToRad((camera.fov ?? 50) / 2))) / max(1, _size.y);
		camera.getWorldPosition(_p);
		n = 0;
		for (const s of live) {
			const glow = plateFor(s, nowMs, t);
			const d = s.anchor.distanceTo(_p);
			const h = clamp(19 * d * k, 0.03, 0.34); // about 19 px tall at any distance
			const near = s.name && (labelMode === "all" || (labelMode === "near" && d < 3.6)) ? 1 : 0;
			s.nameA += (near - s.nameA) * (1 - exp(-dt * 8));
			s.plateH = h;
			if ((!s.me && labelMode === "none") || s.seat === hushSeat) continue;
			// fade with distance (never the visitor's own) and in after an arrival
			let alpha = s.me ? 1 : clamp((22 - d) / 10, 0.3, 1);
			if (s.arriveT !== null && t - s.arriveT < 1) alpha *= sstep(0.3, 0.9, t - s.arriveT);
			const { x, y, z } = s.anchor;
			cellRect(s.chip, s, s.chipW, 2, 62);
			emit(x, y, z, (h * s.chipW) / 56, h, s.chip, alpha, glow);
			if (s.nameW > 0) {
				cellRect(s.nameR, s, s.nameW, 69, 121);
				emit(x, y + h * 1.12, z, (h * 0.86 * s.nameW) / 50, h * 0.86, s.nameR, alpha * s.nameA, 0);
			}
			// a slow "z" above anyone dozing
			if (s.state === "away") {
				const zt = fract((t + s.params.ph) / 3.4) * 3.4;
				const zh = h * (0.9 + 0.25 * zt);
				emit(s.headW.x + 0.06 + 0.03 * zt, s.headW.y + 0.14 + 0.12 * zt, s.headW.z, zh, zh, icons[cheers.length], win(zt, 0, 3, 0.7) * 0.85 * alpha, 0);
			}
		}
		// cheers float up from the person they were sent to
		for (let i = cheerLive.length - 1; i >= 0; i--) {
			const ch = cheerLive[i];
			const age = t - ch.t0;
			if (age > 2.4 || !ch.s.used) cheerLive.splice(i, 1);
			else {
				const h = (ch.s.plateH ?? 0.1) * 1.7 * (0.7 + 0.3 * sstep(0, 0.3, age));
				const { x, y, z } = ch.s.anchor;
				emit(x + 0.04 * sin(age * 5), y + (ch.s.plateH ?? 0.1) * 1.25 + 0.5 * (1 - (1 - age / 2.4) ** 2), z, h, h, icons[ch.icon], win(age, 0, 2.4, 0.35), 0.15);
			}
		}
		// sort back to front (insertion sort: the order barely changes between frames)
		const e = camera.matrixWorldInverse.elements;
		for (let i = 0; i < n; i++) {
			const it = items[i];
			it.d = e[2] * it.x + e[6] * it.y + e[10] * it.z + e[14];
			let j = i - 1;
			while (j >= 0 && items[order[j]].d > it.d) {
				order[j + 1] = order[j];
				j--;
			}
			order[j + 1] = i;
		}
		const im = plates.instanceMatrix.array;
		for (let i = 0; i < n; i++) {
			const it = items[order[i]];
			im.set(IDENT, i * 16);
			im[i * 16 + 12] = it.x;
			im[i * 16 + 13] = it.y;
			im[i * 16 + 14] = it.z;
			aRect.setXYZW(i, it.r[0], it.r[1], it.r[2], it.r[3]);
			aBox.setXYZW(i, it.w, it.h, it.a, it.g);
		}
		plates.count = n;
		plates.instanceMatrix.needsUpdate = aRect.needsUpdate = aBox.needsUpdate = true;
	}

	function release(s) {
		for (let k = 0; k < NPART; k++) batch.setVisibleAt(s.ids[k], false);
		screens.setMatrixAt(s.i, ZERO);
		screens.instanceMatrix.needsUpdate = true;
		s.used = false;
		s.id = null;
		s.kit = null;
		s.seat = -1;
		const i = live.indexOf(s);
		if (i >= 0) live.splice(i, 1);
	}

	// ---- portraits (setup sheet, cards): the batch's spare slot, posed alone 60 m below the room
	let portraitKit = null;
	function portraitScene() {
		if (portraitKit) return portraitKit;
		const scene = new THREE.Scene();
		scene.environment = room.environment ?? null;
		const key = new THREE.DirectionalLight("#ffe6cc", 1.5);
		const rim = new THREE.DirectionalLight("#b9cdfa", 1.1);
		key.position.set(0.8, -58.6, 1.6);
		rim.position.set(-1.2, -59.2, -1);
		key.target.position.set(0, -59.5, 0);
		rim.target.position.copy(key.target.position);
		scene.add(new THREE.HemisphereLight("#fff3e2", "#3a2f28", 0.9), key, rim, key.target, rim.target);
		const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 10);
		camera.position.set(0, -59.36, 1.15);
		camera.lookAt(0, -59.48, 0);
		return (portraitKit = { scene, camera });
	}

	const api = {
		group,
		/** Replace everyone. */
		set(people) {
			const keep = new Set((people ?? []).map((p) => String(p.id)));
			for (const id of [...byId.keys()]) if (!keep.has(id)) api.remove(id);
			for (const p of people ?? []) api.upsert(p);
		},
		/** Add or update one person. */
		upsert(p) {
			if (!p || p.id == null) return;
			const id = String(p.id);
			let s = byId.get(id);
			const fresh = !s;
			if (fresh) {
				s = slots.find((x) => !x.used && x.i < NSLOT - 1);
				if (!s) return;
				s.used = true;
				s.id = id;
				byId.set(id, s);
				live.push(s);
			}
			if (!assign(s, p, fresh)) {
				api.remove(id);
				return;
			}
			if (fresh) s.plateKey = -1;
		},
		remove(id) {
			const s = byId.get(String(id));
			if (!s) return;
			byId.delete(String(id));
			release(s);
		},
		/** "arrive", "done" or "cheer:<id>" (config.js cheers). Starts on the next update. */
		pulse(id, kind) {
			const s = byId.get(String(id));
			if (!s || typeof kind !== "string") return;
			if (kind === "arrive") s.arriveT = Infinity;
			else if (kind === "done") s.doneT = Infinity;
			else if (kind.startsWith("cheer:")) {
				const icon = cheers.findIndex((c) => c.id === kind.slice(6));
				s.waveT = Infinity;
				if (icon >= 0 && cheerQueue.length < 16) cheerQueue.push({ s, icon, t0: 0 });
			}
		},
		/** The room's staff, for tools and checks: [{ role, path, lift }] (path: staffPath). They are not people and have no ids. */
		staff: staff.map((s) => ({ role: s.crew.role, path: s.path, lift: s.crew.lift ?? 0 })),
		/** Whether any staff member is walking right now (their shadow then needs redrawing every frame). */
		astir: () => astir,
		/** The person under a ray (cheap per-seat boxes), or null. */
		pick(raycaster) {
			let best = null;
			let bestD = Infinity;
			for (const s of live) {
				_ray.copy(raycaster.ray).applyMatrix4(s.seatInv);
				if (_ray.intersectBox(PICK_BOX, _p)) {
					const d = _p.applyMatrix4(s.seatM).distanceTo(raycaster.ray.origin);
					if (d < bestD) {
						bestD = d;
						best = s.id;
					}
				}
			}
			return best;
		},
		/** World point just above a person's plate (for HTML cards), or null. */
		anchor(id, target = new THREE.Vector3()) {
			const s = byId.get(String(id));
			if (!s) return null;
			const h = s.plateH ?? 0.1;
			return target.copy(s.anchor).setY(s.anchor.y + h * (1.1 + 0.95 * s.nameA) + 0.02);
		},
		update(t, dt, nowMs, camera) {
			if (fontsDirty) {
				fontsDirty = false;
				paintAll();
				paintIcons();
				plateTex.needsUpdate = true;
				for (const s of live) s.plateKey = -1;
			}
			for (const s of live) {
				if (s.arriveT === Infinity) s.arriveT = t;
				if (s.doneT === Infinity) s.doneT = t;
				if (s.waveT === Infinity) s.waveT = t;
				if (s.stateDirty) {
					s.stateDirty = false;
					s.stateT = t;
				}
				pose(s, t);
				solve(s, t);
			}
			staffFrame(nowMs / 1000); // on the room's clock, so everyone in a live room sees the staff at the same place
			for (const ch of cheerQueue) {
				ch.t0 = t;
				cheerLive.push(ch);
			}
			cheerQueue.length = 0;
			screenMat.userData.time.value = t;
			if (camera) updatePlates(t, dt, nowMs, camera);
		},
		labels(mode) {
			if (mode === "all" || mode === "near" || mode === "none") labelMode = mode;
		},
		/** Hide the plate over seat `seat` (the one an over-the-shoulder view sits behind); -1 shows every plate. */
		hush(seat) {
			hushSeat = Number.isInteger(seat) ? seat : -1;
		},
		/** VR detail 0..1: below 0.5 the crowd stops casting shadows, below 0.15 the screens go dark. */
		detail(k) {
			detailK = clamp(Number(k) || 0, 0, 1);
			batch.castShadow = detailK >= 0.5;
			screens.visible = detailK > 0.15;
		},
		/** Head and shoulders of a look on a transparent background (tone mapped and sRGB encoded here, as render targets stay linear). */
		async portrait(look, size = 256) {
			const s = slots[NSLOT - 1];
			const px = max(32, min(1024, round(size)));
			s.used = true;
			s.id = "__portrait";
			assign(s, { id: "__portrait", seat: 0, look, subject: 3, state: "break", since: 0 }, true);
			s.seatM.makeRotationY(0.32).setPosition(0, -60, 0);
			for (const k of ["p0", "p1", "p2", "p3", "tool", "page", "drink"]) show(s, k, null);
			screens.setMatrixAt(s.i, ZERO);
			const a = s.pose;
			statePose(s, "away", READ, 0, a);
			a.fill(0, 0, BREATH + 1);
			a.fill(0, HOP);
			a[SCALE] = 1;
			a[HP] = 0.02;
			a[HY] = -0.12;
			a[HR_] = 0.04;
			lapHands(a);
			s.grip = 0;
			s.face = 1;
			s.hold = 0;
			s.faceCode = -1;
			solve(s, 0);
			const { scene, camera } = portraitScene();
			const rt = new THREE.WebGLRenderTarget(px, px, { samples: 4, type: THREE.HalfFloatType });
			const prev = renderer.getRenderTarget();
			const prevAlpha = renderer.getClearAlpha();
			const prevColor = renderer.getClearColor(_col).getHex();
			const prevShadow = renderer.shadowMap.autoUpdate;
			renderer.shadowMap.autoUpdate = false;
			scene.add(batch);
			try {
				renderer.setRenderTarget(rt);
				renderer.setClearColor(0x000000, 0);
				renderer.clear();
				renderer.render(scene, camera);
			} finally {
				group.add(batch);
				renderer.setRenderTarget(prev);
				renderer.setClearColor(prevColor, prevAlpha);
				renderer.shadowMap.autoUpdate = prevShadow;
			}
			const buf = new Uint16Array(px * px * 4);
			renderer.readRenderTargetPixels(rt, 0, 0, px, px, buf);
			rt.dispose();
			release(s);
			const get = (i) => THREE.DataUtils.fromHalfFloat(buf[i]);
			// a soft exponential shoulder, then the sRGB curve
			const enc = (v) => {
				v = 1 - exp(-1.35 * v);
				return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
			};
			const out = canvas2d(px, px);
			const ctx = out.getContext("2d");
			const img = ctx.createImageData(px, px);
			for (let y = 0; y < px; y++)
				for (let x = 0; x < px; x++) {
					const i = ((px - 1 - y) * px + x) * 4;
					const o = (y * px + x) * 4;
					const al = clamp(get(i + 3), 0, 1);
					for (let k = 0; k < 3; k++) img.data[o + k] = al > 0.002 ? enc(get(i + k) / al) : 0;
					img.data[o + 3] = al * 255;
				}
			ctx.putImageData(img, 0, 0);
			return out;
		},
		dispose() {
			group.remove(batch, screens, plates);
			batch.dispose();
			material.dispose();
			screenGeo.dispose();
			screenMat.dispose();
			plGeo.dispose();
			plates.material.dispose();
			atlas.dispose();
			screenTex.dispose();
			plateTex.dispose();
			byId.clear();
			live.length = 0;
		},
	};
	return api;
}
