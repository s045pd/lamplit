/*! Lamplit 1.4.1 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// Lamplit sound: the rooms' ambience, the desk radio and the timer chimes,
// synthesised with the Web Audio API while the page runs. No audio files are
// needed; a pack of recordings (SOUND_PACK below) replaces whatever it holds.
//
//   beds and one-shots (rain, room, keys, pencil, pages) -> duck -> mix
//   one-shots -> the room's reverb (one per tone) -> mix
//   radio: drums, bass, keys, tune -> saturator -> tape -> glue -> mix
//   chimes -> mix;   mix -> 34 Hz high-pass -> master -> limiter -> out
//
// Beds keep playing in a background tab, where timers are throttled: the
// rain wash and the room air are filtered noise from one looping 24 s noise
// buffer, slow oscillators on the audio thread make the gusts and the sway,
// and the parts made of events (rain patter, rail joints, café voices) are
// baked once into exactly periodic loops, so they loop without a seam.
// One-shots (keys, pencils, pages, creaks, cups, thunder, every radio note)
// are scheduled by a small clock, 0.2 s ahead in a visible tab and 2 s ahead
// in a hidden one. In capture mode (?capture=1) every call is a no-op and no
// AudioContext is ever made; nothing is made before start() either.
import { captureMode, seeded, hashSeed } from "../_shared/stage.js";

export const CHANNELS = ["rain", "room", "keys", "pencil", "pages", "radio"];
const TONES = ["library", "train", "cafe"];
const LOOP = 24; // seconds: the shared noise and every baked loop
const VOICES = 24; // ambient one-shots and chimes sounding at once
const AHEAD = { shown: 0.2, hidden: 2 }; // seconds scheduled ahead
const MAKEUP = 0.674; // undoes the limiter's automatic makeup gain
// The recorded sounds: a function that imports their list, or null to play the
// synthesis alone. references/rooms.md ("Sound") says what a pack holds.
const SOUND_PACK = null;
const PACK_WAIT = 4; // seconds a room waits for its recordings before it starts without them
// Each room's acoustics: reverb length, decay time, pre-delay, how dark the
// tail grows, and how much of the one-shots goes in.
const SPACE = {
  library: { seconds: 2.5, rt: 2.4, pre: 0.028, dark: 0.8, wet: 0.5 },
  train: { seconds: 0.6, rt: 0.4, pre: 0.004, dark: 0.5, wet: 0.12 },
  cafe: { seconds: 1.4, rt: 1.1, pre: 0.012, dark: 0.35, wet: 0.28 },
};
// How rain sounds in each room: hiss, body, patter, brightness.
const RAIN = { library: [0.9, 1.3, 0.85, 0.85], train: [0.55, 1, 0.45, 0.6], cafe: [1, 0.8, 1.3, 1] };

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const curveOf = (v) => Math.pow(clamp(Number(v) || 0, 0, 1), 1.6); // slider level -> gain
const lowRate = (sr) => (sr >= 44100 ? sr / 2 : sr); // for loops with nothing above 5 kHz

function rngOf(seed) {
  const next = seeded(seed >>> 0);
  return {
    next,
    range: (a, b) => a + (b - a) * next(),
    int: (a, b) => a + Math.floor((b - a + 1) * next()),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
    gap: (mean) => -Math.log(1 - next() * 0.999) * mean, // exponential: events at random
    log: (a, b) => a * Math.pow(b / a, next()),
  };
}

// Long synthesis runs in slices of about 4 ms: loops check tired() every few
// thousand samples and await rest(), which gives the page its turn. A message
// channel is not throttled in a hidden tab the way timers are.
let slice = 0;
const tired = () => performance.now() - slice > 4;
const rest = () => breathe().then(() => (slice = performance.now()));
const breathe = () =>
  new Promise((done) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      c.port1.close();
      done();
    };
    c.port2.postMessage(0);
  });

// ---- graph helpers

const G = (ctx, v = 1) => {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
};
function F(ctx, type, f, q = 0.7071, db) {
  const n = ctx.createBiquadFilter();
  n.type = type;
  n.frequency.value = f;
  n.Q.value = q;
  if (db) n.gain.value = db;
  return n;
}
function link(...n) {
  for (let i = 1; i < n.length; i++) n[i - 1].connect(n[i]);
  return n[n.length - 1];
}
function panTo(ctx, p, to) {
  if (!ctx.createStereoPanner) return to;
  const n = ctx.createStereoPanner();
  n.pan.value = clamp(p, -1, 1);
  n.connect(to);
  return n;
}
// a panner for one sound, let go once that sound is over
function tempPan(e, p, dest, until) {
  const n = panTo(e.ctx, p, dest);
  if (n !== dest) e.later(() => n.disconnect(), until - e.clock() + 0.5);
  return n;
}
// a slow oscillator added onto a parameter: gusts, sway, a room breathing
function lfo(ctx, hz, depth, param, at, stops) {
  const o = ctx.createOscillator();
  o.frequency.value = hz;
  link(o, G(ctx, depth), param);
  o.start(at);
  stops.push(o);
  return o;
}
// slow sweeps only need the filter recomputed once per 128 samples
function kRate(param) {
  try {
    param.automationRate = "k-rate";
  } catch {
    // an engine without automationRate computes it every sample: still fine
  }
}
function stopAll(list) {
  for (const s of list) try { s.stop(); } catch { /* already stopped */ } // prettier-ignore
}
// percussive: quick linear attack, exponential fall; returns when it is silent
function perc(p, at, peak, attack, tau) {
  p.setValueAtTime(0, at);
  p.linearRampToValueAtTime(peak, at + attack);
  p.setTargetAtTime(0, at + attack, tau);
  return at + attack + tau * 7;
}
// swell: rise, hold, fall, smooth at both ends
function swell(p, at, peak, rise, hold, fall) {
  p.setValueAtTime(0, at);
  p.setTargetAtTime(peak, at, rise / 3);
  p.setTargetAtTime(0, at + rise + hold, fall / 4);
  return at + rise + hold + fall * 1.75;
}
function bufferAt(ctx, channels, frames, rate) {
  try {
    return ctx.createBuffer(channels, frames, rate);
  } catch {
    return null;
  }
}
async function rmsNormalize(buf, target) {
  let sum = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      sum += d[i] * d[i];
      if ((i & 32767) === 0 && tired()) await rest();
    }
  }
  const k = sum > 0 ? target / Math.sqrt(sum / (buf.length * buf.numberOfChannels)) : 0;
  await rest();
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      d[i] *= k;
      if ((i & 32767) === 0 && tired()) await rest();
    }
  }
  return buf;
}

// ---- noise and baked loops

// Take DC and sub-bass out of a loop: a one-pole high-pass run twice round
// it, writing only the second time, so the result wraps cleanly.
async function dcBlock(buf, hz) {
  const k = Math.exp((-2 * Math.PI * hz) / buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    let x1 = d[d.length - 1];
    let y = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < d.length; i++) {
        const x = d[i];
        y = x - x1 + k * y;
        x1 = x;
        if (pass) d[i] = y;
        if ((i & 16383) === 0 && tired()) await rest();
      }
    }
  }
  return buf;
}

async function noiseBuffer(ctx, seconds, r) {
  const n = Math.round(seconds * ctx.sampleRate);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) {
    d[i] = r.next() * 2 - 1;
    if ((i & 8191) === 0 && tired()) await rest();
  }
  return buf;
}
function noiseLoop(e, offset, at, stops) {
  const s = e.ctx.createBufferSource();
  s.buffer = e.noise;
  s.loop = true;
  s.start(at, offset % LOOP);
  stops.push(s);
  return s;
}
// two decorrelated noise channels (two places in the same loop)
function stereoNoise(e, a, b, at, stops) {
  const m = e.ctx.createChannelMerger(2);
  noiseLoop(e, a, at, stops).connect(m, 0, 0);
  noiseLoop(e, b, at, stops).connect(m, 0, 1);
  return m;
}
function noiseSrc(e, at, end) {
  const s = e.ctx.createBufferSource();
  s.buffer = e.noise;
  s.loop = true;
  s.start(at, e.rng.next() * LOOP);
  s.stop(end);
  return s;
}
function playLoop(e, buf, dest, level, stops) {
  const s = e.ctx.createBufferSource();
  const g = G(e.ctx, 0);
  const t = e.clock();
  s.buffer = buf;
  s.loop = true;
  link(s, g, dest);
  s.start(t);
  g.gain.setTargetAtTime(level, t, e.fade / 3);
  stops.push(s);
}

// Rain patter: thousands of tiny drops, each a scratch of impact ringing a
// small resonance at its own pitch, level and place. Written circularly into
// one 24 s buffer, so the loop has no seam. No standout drops: those are
// played live (drip), so nothing in the loop is memorable enough to notice.
async function bakePatter(e) {
  const sr = e.sr;
  const n = Math.round(LOOP * sr);
  const buf = e.ctx.createBuffer(2, n, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const r = rngOf(e.seed ^ 0x9a77e2);
  const drops = LOOP * 150;
  const scratch = Math.round(sr * 0.0005);
  for (let k = 0; k < drops; k++) {
    const near = r.chance(0.18);
    const f = r.log(near ? 1100 : 600, near ? 4000 : 2800);
    const decay = r.range(0.0012, near ? 0.007 : 0.0045) * sr;
    const rad = Math.exp(-1 / decay);
    const w = (2 * Math.PI * f) / sr;
    const a1 = 2 * rad * Math.cos(w);
    const a2 = -rad * rad;
    const b = 2 * (1 - rad) * Math.sin(w); // unit gain at the drop's own pitch
    const amp = (near ? 1 : 0.45) * Math.pow(10, -r.range(0, 26) / 20);
    const tick = r.range(0.1, 0.5); // how much bare impact is heard over the ring
    const dull = near ? r.range(0.35, 0.7) : r.range(0.12, 0.35); // one-pole smoothing
    const p = r.range(0.1, 1.47);
    const gl = Math.cos(p) * amp;
    const gr = Math.sin(p) * amp;
    const at = Math.floor(r.next() * n);
    const len = Math.ceil(decay * 7) + scratch;
    let y1 = 0;
    let y2 = 0;
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const x = i < scratch ? (r.next() * 2 - 1) * (1 - i / scratch) : 0;
      const y = x * b + a1 * y1 + a2 * y2;
      y2 = y1;
      y1 = y;
      lp += dull * (x * tick + y - lp);
      const j = (at + i) % n;
      L[j] += lp * gl;
      R[j] += lp * gr;
    }
    if (tired()) await rest();
  }
  await rmsNormalize(await dcBlock(buf, 40), 0.1);
  // round off the few loudest drops (memoryless, so the loop stays seamless)
  for (const d of [L, R]) {
    for (let i = 0; i < n; i++) {
      const a = Math.abs(d[i]);
      if (a > 0.3) d[i] = Math.sign(d[i]) * (0.3 + (a - 0.3) / (1 + (a - 0.3) / 0.3));
      if ((i & 16383) === 0 && tired()) await rest();
    }
  }
  return buf;
}

// Rail joints under the night train. The car rolls at about 79 km/h over
// 25 m rails, its speed drifting by about 2 % and back once a loop, so 21
// joints pass in exactly 24 s and every axle's clack lands where it did a
// loop before. Each clack is a few modes of the car body and the steel.
async function bakeRails(e) {
  let sr = lowRate(e.sr);
  const buf = bufferAt(e.ctx, 2, Math.round(LOOP * sr), sr) || e.ctx.createBuffer(2, Math.round(LOOP * e.sr), (sr = e.sr));
  const n = buf.length;
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);
  const r = rngOf(e.seed ^ 0x7a11);
  const rail = 25;
  const joints = 21;
  const v = (rail * joints) / LOOP;
  const drift = 0.022;
  const x = (t) => v * (t + ((drift * LOOP) / (2 * Math.PI)) * Math.sin((2 * Math.PI * t) / LOOP));
  // axles: metres from our seat along the train, loudness, pan, brightness
  const AXLES = [
    [10, 0.8, -0.3, 0.7], [7.5, 1, -0.25, 0.8], [-7.5, 0.95, 0.25, 0.8], [-10, 0.75, 0.3, 0.7],
    [15, 0.3, -0.5, 0.4], [17.5, 0.25, -0.55, 0.35], [-15, 0.3, 0.5, 0.4], [-17.5, 0.25, 0.55, 0.35],
  ];
  // modes: frequency, decay (s), level
  const MODES = [[64, 0.07, 0.24], [99, 0.045, 0.26], [157, 0.032, 0.3], [380, 0.02, 0.4], [830, 0.014, 0.4], [1390, 0.009, 0.3], [2150, 0.006, 0.17]];
  const phase = r.range(0, rail);
  for (const [d, loud, p, bright] of AXLES) {
    for (let k = -2; k <= joints + 1; k++) {
      const target = phase + k * rail - d;
      if (target < 0 || target >= rail * joints) continue;
      let lo = 0;
      let hi = LOOP;
      for (let it = 0; it < 32; it++) {
        const mid = (lo + hi) / 2;
        if (x(mid) < target) lo = mid;
        else hi = mid;
      }
      const at = Math.floor(lo * sr);
      const level = loud * Math.pow(10, r.range(-2, 1.5) / 20);
      const tone = r.range(0.97, 1.03);
      const gl = Math.cos(((p + 1) * Math.PI) / 4);
      const gr = Math.sin(((p + 1) * Math.PI) / 4);
      for (const [f, tau, a] of MODES) {
        const amp = a * level * (f > 500 ? bright : 1);
        const dec = Math.exp(-1 / (tau * sr));
        const w = (2 * Math.PI * f * tone) / sr;
        const c = Math.cos(w) * dec;
        const s = Math.sin(w) * dec;
        let zr = amp;
        let zi = 0;
        const len = Math.ceil(tau * sr * 7);
        for (let i = 0; i < len; i++) {
          const j = (at + i) % n;
          L[j] += zi * gl;
          R[j] += zi * gr;
          const nr = zr * c - zi * s;
          zi = zr * s + zi * c;
          zr = nr;
        }
      }
      const tick = Math.round(sr * 0.002); // the bite of steel on steel
      for (let i = 0; i < tick; i++) {
        const j = (at + i) % n;
        const q = (r.next() * 2 - 1) * 0.25 * level * bright * (1 - i / tick);
        L[j] += q * gl;
        R[j] += q * gr;
      }
      if (tired()) await rest();
    }
  }
  return rmsNormalize(await dcBlock(buf, 30), 0.12);
}

// One café voice: a buzz that follows a pitch contour, with syllable
// envelopes. The pitch is scaled so a whole number of cycles fits the loop,
// so the wave is continuous where the loop wraps.
async function voiceBuzz(ctx, syllables, f0, n, sr, r) {
  const env = new Float32Array(n);
  const pitch = new Float32Array(n);
  for (const [at, d, , amp, semis] of syllables) {
    if (tired()) await rest();
    const i0 = Math.round(at * sr);
    const m = Math.round(d * sr);
    for (let i = 0; i < m; i++) {
      const j = (i0 + i) % n;
      env[j] += amp * Math.sin((Math.PI * i) / m);
      pitch[j] = semis;
    }
  }
  // glide between syllable pitches; twice round the loop so it wraps cleanly
  const f = new Float32Array(n);
  const a = 1 - Math.exp(-1 / (0.04 * sr));
  let p = 0;
  let cycles = 0;
  for (let pass = 0; pass < 2; pass++)
    for (let i = 0; i < n; i++) {
      p += (pitch[i] - p) * a;
      if ((i & 16383) === 0 && tired()) await rest();
      if (pass) {
        f[i] = f0 * (1 + p * 0.05776 + p * p * 0.001668); // 2^(p/12)
        cycles += f[i] / sr;
      }
    }
  const k = Math.max(1, Math.round(cycles)) / cycles;
  const buf = ctx.createBuffer(1, n, sr);
  const d = buf.getChannelData(0);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const dt = (f[i] * k) / sr;
    ph += dt;
    if (ph >= 1) ph -= 1;
    let s = 2 * ph - 1; // a saw with polyBLEP corners, so it does not alias
    if (ph < dt) {
      const t = ph / dt;
      s -= t + t - t * t - 1;
    } else if (ph > 1 - dt) {
      const t = (ph - 1) / dt;
      s -= t * t + t + t + 1;
    }
    d[i] = env[i] * (s * 0.8 + (r.next() * 2 - 1) * 0.12);
    if ((i & 8191) === 0 && tired()) await rest();
  }
  return buf;
}

// Café voices: six people at three tables, taking turns, far enough away
// that no word ever comes through. Rendered in an OfflineAudioContext (off
// the main thread) with moving formants and the café's reverb, from loops
// only, so its last 24 s are exactly periodic.
async function bakeMurmur(e) {
  const r = rngOf(e.seed ^ 0xcafe);
  const S = 2;
  let sr = lowRate(e.sr);
  let off;
  try {
    off = new OfflineAudioContext(2, Math.round((LOOP + S) * sr), sr);
  } catch {
    sr = e.sr;
    off = new OfflineAudioContext(2, Math.round((LOOP + S) * sr), sr);
  }
  const n = Math.round(LOOP * sr);
  const bus = G(off);
  const lp = F(off, "lowpass", 2200, 0.6);
  const verb = off.createConvolver();
  verb.buffer = await makeIR(off, SPACE.cafe, r, 2);
  link(bus, lp);
  link(lp, G(off, 0.5), off.destination);
  link(lp, verb, G(off, 0.9), off.destination);
  const VOWELS = [[270, 2290], [390, 1990], [530, 1840], [660, 1720], [730, 1090], [570, 840], [440, 1020], [300, 870], [640, 1190], [490, 1350]];
  for (let table = 0; table < 3; table++) {
    const talk = [[], []];
    let t = r.range(0, 1);
    let who = r.int(0, 1);
    while (t < LOOP) {
      const count = r.int(3, 12);
      const lift = r.range(0, 3);
      for (let k = 0; k < count && t < LOOP; k++) {
        const d = r.range(0.11, 0.26);
        talk[who].push([t, d, r.pick(VOWELS), k === 0 || r.chance(0.25) ? 1 : r.range(0.45, 0.8), lift - k * 0.25 + r.range(-1, 1)]);
        t += d + r.range(0, 0.04);
      }
      t += r.range(0.15, 0.9);
      if (r.chance(0.75)) who = 1 - who;
    }
    for (let side = 0; side < 2; side++) {
      const male = (table + side) % 2 === 0;
      const scale = male ? 1 : 1.16;
      const src = off.createBufferSource();
      src.buffer = await voiceBuzz(off, talk[side], male ? r.range(95, 125) : r.range(175, 225), n, sr, r);
      src.loop = true;
      const f1 = F(off, "bandpass", 500, 5);
      const f2 = F(off, "bandpass", 1500, 7);
      const g = G(off, r.range(0.5, 1) / (1 + table * 0.4));
      src.connect(f1);
      src.connect(f2);
      f1.connect(g);
      link(f2, G(off, 0.7), g);
      g.connect(panTo(off, r.range(-0.8, 0.8), bus));
      for (const [at, , [a, b]] of talk[side])
        for (const k of [0, 1]) {
          f1.frequency.setTargetAtTime(a * scale, at + k * LOOP, 0.025);
          f2.frequency.setTargetAtTime(b * scale, at + k * LOOP, 0.03);
        }
      src.start(0);
    }
  }
  const out = await off.startRendering();
  const buf = e.ctx.createBuffer(2, n, sr);
  const s0 = Math.round(S * sr);
  for (let c = 0; c < 2; c++) buf.getChannelData(c).set(out.getChannelData(c).subarray(s0, s0 + n));
  return rmsNormalize(buf, 0.08);
}

// Vinyl dust for the radio: tiny clicks and a few pops, six turns of a
// record at 33 1/3 rpm, looped.
async function bakeCrackle(e) {
  const r = rngOf(e.seed ^ 0xc7ac);
  const len = 6 * 1.8;
  const n = Math.round(len * e.sr);
  const buf = e.ctx.createBuffer(1, n, e.sr);
  const d = buf.getChannelData(0);
  for (let k = 0; k < len * 30; k++) {
    const i0 = Math.floor(r.next() * n);
    const a = Math.pow(10, -r.range(8, 34) / 20) * (r.chance(0.5) ? 1 : -1);
    const m = r.int(2, 7);
    for (let i = 0; i < m; i++) d[(i0 + i) % n] += a * (1 - i / m) * (i & 1 ? -0.7 : 1);
  }
  for (let k = 0; k < 5; k++) {
    const i0 = Math.floor(r.next() * n);
    const a = r.range(0.4, 0.8) * (r.chance(0.5) ? 1 : -1);
    const m = r.int(12, 30);
    for (let i = 0; i < m; i++) d[(i0 + i) % n] += a * Math.exp(-i / (m / 4)) * Math.cos(i * 1.3);
  }
  return buf;
}

// A room's impulse response: early reflections, then decaying noise whose
// highs fall away faster than its lows. One channel per task.
async function makeIR(ctx, sp, r, channels) {
  const sr = ctx.sampleRate;
  const n = Math.round(sp.seconds * sr);
  const ir = ctx.createBuffer(channels, n, sr);
  const p0 = Math.round(sp.pre * sr);
  const fall = Math.pow(10, -3 / (sp.rt * sr)); // -60 dB after rt seconds
  for (let c = 0; c < channels; c++) {
    const d = ir.getChannelData(c);
    let env = 1;
    let lp = 0;
    for (let i = p0; i < n; i++) {
      if ((i & 8191) === 0 && tired()) await rest();
      const k = 0.85 - sp.dark * 0.75 * ((i - p0) / (n - p0));
      lp += k * (r.next() * 2 - 1 - lp);
      d[i] = lp * env;
      env *= fall;
    }
    for (let k = 0; k < 8; k++) {
      const i = p0 + Math.round(r.range(0.002, 0.05) * sr);
      if (i < n) d[i] += (r.chance(0.5) ? 0.6 : -0.6) * (1 - k / 9);
    }
    const f0 = Math.floor(n * 0.95);
    for (let i = f0; i < n; i++) d[i] *= (n - i) / (n - f0);
  }
  return ir;
}

// ---- one-shot voices

// Claim a voice for [at, end]: false when the room is already busy enough.
function claim(e, at, end, prio) {
  let n = 0;
  for (const v of e.voices) if (v[0] < end && v[1] > at) n++;
  if (n >= VOICES && !prio) return false;
  e.voices.push([at, end]);
  return true;
}

// ---- recorded sounds
//
// A pack is a list module, { PARTS, RADIO }. PARTS names the modules of each
// room's sounds ("library", "train", "cafe") and of the desk's ("desk": the
// desk sounds, the drips and the chimes); RADIO lists the tracks,
// [{ title, bpm, load }]. Such a module is { SOUNDS, DATA }: DATA is its audio
// files end to end in base64, SOUNDS says whose bytes are whose,
// [{ name, bytes, level, loop, pre }], several of one name being takes of one
// sound. A loop plays from `pre` seconds in for `loop` seconds, round and
// round. Whatever a pack lacks, or fails to load, is synthesised.
function openPack(open) {
  let list = null;
  const got = {};
  const index = () => (list ||= open().catch(() => ({})));
  const cut = (mods) => {
    const out = [];
    for (const m of mods) {
      const raw = atob(m.DATA);
      let at = 0;
      for (const s of m.SOUNDS) {
        const b = new Uint8Array(s.bytes);
        for (let i = 0; i < b.length; i++) b[i] = raw.charCodeAt(at + i);
        at += s.bytes;
        out.push({ ...s, data: b.buffer });
      }
    }
    return out;
  };
  return {
    radio: () => index().then((p) => p.RADIO || []),
    // the files of a part, or of radio track number `name`
    part: (name) =>
      (got[name] ||= index()
        .then((p) => Promise.all([].concat(Number.isInteger(name) ? p.RADIO[name].load : p.PARTS?.[name] || []).map((f) => f())))
        .then(cut)
        .catch(() => (delete got[name], []))),
  };
}
// the takes of a sound in the room now playing, or at the desks
const takesOf = (e, name) => e.toneBed?.rec?.[name] || e.smp.desk?.[name];
// Play a recorded take of `name` the way a synthesised voice is played; false
// when there is none, and the caller synthesises it.
function shot(e, name, at, level, dest, r, rate = 1, prio) {
  const takes = takesOf(e, name);
  if (!takes) return false;
  const k = takes[Math.floor(r.next() * takes.length)];
  if (!(level > 0) || !claim(e, at, at + k.buf.duration / rate + 0.05, prio)) return true;
  const s = e.ctx.createBufferSource();
  const g = G(e.ctx, level * (k.level ?? 1));
  s.buffer = k.buf;
  s.playbackRate.value = rate;
  link(s, g, dest);
  s.start(at);
  s.onended = () => g.disconnect();
  e.played[name] = (e.played[name] || 0) + 1;
  return true;
}
// a recorded loop, round and round between its loop points
function playTake(e, name, k, dest, stops, at) {
  const s = e.ctx.createBufferSource();
  s.buffer = k.buf;
  s.loop = true;
  s.loopStart = k.pre || 0;
  s.loopEnd = k.loop ? s.loopStart + k.loop : 0;
  link(s, G(e.ctx, k.level ?? 1), dest);
  s.start(at, s.loopStart);
  stops.push(s);
  e.played[name] = (e.played[name] || 0) + 1;
}
// filtered noise with a percussive envelope: keys, knocks, thumps, clacks
function noiseHit(e, at, f, q, type, attack, tau, level, dest, prio) {
  const end = at + attack + tau * 7 + 0.01;
  if (!(level > 0) || !claim(e, at, end, prio)) return;
  const s = noiseSrc(e, at, end);
  const g = G(e.ctx, 0);
  link(s, F(e.ctx, type, f, q), g, dest);
  perc(g.gain, at, level, attack, tau);
  s.onended = () => g.disconnect();
}
// a sine (or other wave) with a percussive envelope, optionally gliding
function sine(e, at, f, f2, attack, tau, level, dest, prio, type = "sine") {
  const end = at + attack + tau * 7 + 0.01;
  if (!(level > 0) || !claim(e, at, end, prio)) return;
  const o = e.ctx.createOscillator();
  const g = G(e.ctx, 0);
  o.type = type;
  o.frequency.setValueAtTime(f, at);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, at + Math.min(0.3, tau * 3));
  link(o, g, dest);
  perc(g.gain, at, level, attack, tau);
  o.start(at);
  o.stop(end);
  o.onended = () => g.disconnect();
}
// a two-operator FM ping: cups, saucers, spoons
function fmPing(e, at, f, ratio, index, tau, level, dest) {
  const end = at + tau * 7 + 0.01;
  if (!(level > 0) || !claim(e, at, end)) return;
  const { ctx } = e;
  const c = ctx.createOscillator();
  const m = ctx.createOscillator();
  const mg = G(ctx, 0);
  const g = G(ctx, 0);
  c.frequency.value = f;
  m.frequency.value = f * ratio;
  link(m, mg, c.frequency);
  link(c, g, dest);
  perc(mg.gain, at, f * ratio * index, 0.001, tau * 0.5);
  perc(g.gain, at, level, 0.001, tau);
  c.start(at);
  m.start(at);
  c.stop(end);
  m.stop(end);
  c.onended = () => g.disconnect();
}
// a friction creak: a buzzy stick-slip pulse ringing a few modes of wood or panel
function creak(e, at, from, to, dur, modes, level, p, dest) {
  const end = at + dur * 1.4 + 0.05;
  if (takesOf(e, "creak")) return void shot(e, "creak", at, level, tempPan(e, p, dest, at + 2), e.rng);
  if (!claim(e, at, end)) return;
  const { ctx } = e;
  const o = ctx.createOscillator();
  const g = G(ctx, 0);
  o.type = "sawtooth";
  o.frequency.setValueAtTime(from, at);
  o.frequency.linearRampToValueAtTime(from * to, at + dur);
  for (const [f, q, a] of modes) link(o, F(ctx, "bandpass", f, q), G(ctx, a), g);
  g.connect(tempPan(e, p, dest, end));
  swell(g.gain, at, level, dur * 0.3, dur * 0.35, dur * 0.35);
  o.start(at);
  o.stop(end);
  o.onended = () => g.disconnect();
}

// The library at night: a chair, a book set down, a cough far away, steps.
function book(e, at, r) {
  const out = tempPan(e, r.range(-0.8, 0.8), e.shots.room, at + 1);
  const lvl = r.range(0.12, 0.3);
  if (shot(e, "book", at, lvl, out, r)) return;
  noiseHit(e, at, 360, 0.7, "lowpass", 0.002, 0.035, lvl, out);
  sine(e, at, r.range(120, 160), 0, 0.002, 0.04, lvl * 0.5, out);
  if (r.chance(0.35)) noiseHit(e, at + r.range(0.08, 0.16), 420, 0.7, "lowpass", 0.002, 0.025, lvl * 0.5, out);
}
function cough(e, at, r) {
  const out = tempPan(e, r.range(-0.9, 0.9), e.shots.room, at + 2);
  const f = r.range(420, 560);
  const lvl = r.range(0.05, 0.1);
  if (shot(e, "cough", at, lvl, out, r)) return;
  for (let i = 0, t = at, n = r.int(1, 3); i < n; i++, t += r.range(0.22, 0.34)) {
    noiseHit(e, t, f, 1.3, "bandpass", 0.012, 0.075, lvl * (1 - i * 0.25), out);
    noiseHit(e, t, f * 2.9, 1.8, "bandpass", 0.01, 0.05, lvl * 0.4 * (1 - i * 0.25), out);
  }
}
function steps(e, at, r) {
  const n = r.int(4, 9);
  const gap = r.range(0.52, 0.64);
  const p0 = r.range(-0.9, 0.9);
  const p1 = clamp(p0 + r.range(-0.8, 0.8), -1, 1);
  const lvl = r.range(0.04, 0.08);
  for (let i = 0; i < n; i++) {
    const t = at + i * gap * r.range(0.96, 1.04);
    const out = tempPan(e, p0 + ((p1 - p0) * i) / n, e.shots.room, t + 0.4);
    if (shot(e, "step", t, lvl, out, r)) continue;
    noiseHit(e, t, 520, 0.8, "lowpass", 0.003, 0.025, lvl, out);
    noiseHit(e, t + 0.03, 2100, 2, "bandpass", 0.002, 0.012, lvl * 0.25, out);
  }
}
function door(e, at, r) {
  const out = tempPan(e, r.range(-1, 1), e.shots.room, at + 2);
  const lvl = r.range(0.15, 0.25);
  if (shot(e, "door", at, lvl, out, r)) return;
  noiseHit(e, at, 2600, 3, "bandpass", 0.001, 0.005, lvl * 0.12, out);
  noiseHit(e, at + 0.05, 140, 0.8, "lowpass", 0.004, 0.11, lvl, out);
  sine(e, at + 0.05, 68, 60, 0.004, 0.14, lvl * 0.7, out);
}
// The night train: the car creaks, the points rattle, the engine calls far ahead.
function points(e, at, r) {
  if (shot(e, "points", at, 0.22, e.shots.room, r)) return;
  for (let i = 0, t = at, n = r.int(4, 7); i < n; i++, t += r.range(0.06, 0.22)) {
    const l = r.range(0.15, 0.3);
    noiseHit(e, t, 260, 1.2, "lowpass", 0.002, 0.04, l, e.shots.room);
    noiseHit(e, t, r.range(900, 1300), 5, "bandpass", 0.001, 0.02, l * 0.25, e.shots.room);
  }
}
function horn(e, at, r) {
  if (shot(e, "horn", at, 0.017, e.shots.room, r)) return;
  const { ctx } = e;
  const dur = r.range(1.2, 2.2);
  const end = at + dur + 1.6;
  if (!claim(e, at, end)) return;
  const f = r.range(290, 340);
  const g = G(ctx, 0);
  const lp = F(ctx, "lowpass", 620, 0.7);
  link(lp, g, e.shots.room);
  let first = null;
  for (const k of [1, 1.189, 1.498]) {
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(f * k, at);
    o.frequency.linearRampToValueAtTime(f * k * 0.985, at + dur + 0.6);
    o.connect(lp);
    o.start(at);
    o.stop(end);
    first = first || o;
  }
  swell(g.gain, at, r.range(0.012, 0.022), 0.35, dur, 0.8);
  first.onended = () => g.disconnect();
}
// The café: cups and saucers, a spoon, the steam wand and the knock box.
function cup(e, at, r) {
  const far = r.range(0.2, 1);
  const out = tempPan(e, r.range(-0.9, 0.9), e.shots.room, at + 1.5);
  const f = r.range(1100, 2400);
  const lvl = 0.09 * (1.2 - far);
  if (shot(e, "cup", at, lvl, out, r)) return;
  fmPing(e, at, f, r.pick([1.41, 1.73, 2.29, 2.76]), r.range(0.4, 1.2), r.range(0.05, 0.14) * (1.3 - far * 0.5), lvl, out);
  if (r.chance(0.5)) {
    const t = at + r.range(0.09, 0.3);
    fmPing(e, t, f * r.range(0.55, 0.7), 1.19, 0.6, 0.04, lvl * 0.6, out);
    noiseHit(e, t, 900, 1, "bandpass", 0.001, 0.008, lvl * 0.5, out);
  }
}
function stir(e, at, r) {
  const f = r.range(2300, 3100);
  const n = r.int(5, 11);
  const gap = r.range(0.2, 0.3);
  const out = tempPan(e, r.range(-0.8, 0.8), e.shots.room, at + n * gap + 1);
  const lvl = r.range(0.02, 0.04);
  if (shot(e, "stir", at, lvl, out, r)) return;
  for (let i = 0; i < n; i++) fmPing(e, at + i * gap * r.range(0.85, 1.15), f * r.range(0.99, 1.01), 2.76, 0.35, 0.03, lvl * r.range(0.6, 1), out);
}
function knock(e, at, r) {
  if (shot(e, "knock", at, 0.14, e.shots.room, r)) return;
  for (let i = 0, t = at, n = r.int(2, 3); i < n; i++, t += r.range(0.16, 0.24)) {
    const l = r.range(0.1, 0.18);
    noiseHit(e, t, 260, 0.8, "lowpass", 0.002, 0.03, l, e.shots.room);
    sine(e, t, 105, 90, 0.002, 0.04, l * 0.6, e.shots.room);
  }
}
function steam(e, at, r) {
  const { ctx } = e;
  if (takesOf(e, "steam")) {
    shot(e, "steam", at, 0.04, tempPan(e, r.range(-0.7, 0.7), e.shots.room, at + 10), r);
    if (r.chance(0.6)) knock(e, at + 8 + r.range(1.5, 4), r);
    return;
  }
  const dur = r.range(5, 9);
  const end = at + dur + 1;
  if (!claim(e, at, end)) return;
  const out = tempPan(e, r.range(-0.7, 0.7), e.shots.room, end);
  const bp = F(ctx, "bandpass", 2300, 1.3);
  const am = G(ctx, 0.75);
  const g = G(ctx, 0);
  bp.frequency.setValueAtTime(2300, at);
  bp.frequency.exponentialRampToValueAtTime(3300, at + dur);
  // the first seconds chirp and gurgle as the wand stretches the milk, then it rolls smoothly
  const o = ctx.createOscillator();
  const depth = G(ctx, 0.25);
  o.frequency.value = r.range(8, 13);
  link(o, depth, am.gain);
  depth.gain.setValueAtTime(0.25, at);
  depth.gain.linearRampToValueAtTime(0, at + dur * 0.5);
  o.start(at);
  o.stop(end);
  const s = noiseSrc(e, at, end);
  link(s, bp, am, g, out);
  swell(g.gain, at, r.range(0.03, 0.05), 0.4, dur - 0.9, 0.5);
  const body = G(ctx, 0);
  link(noiseSrc(e, at, end), F(ctx, "bandpass", 800, 0.7), body, out);
  swell(body.gain, at, 0.03, 0.5, dur - 1, 0.5);
  s.onended = () => {
    g.disconnect();
    body.disconnect();
  };
  if (r.chance(0.6)) knock(e, at + dur + r.range(1.5, 4), r);
}
// Rain: a fat drop on the sill now and then, and far thunder in the library.
function drip(e, at, r) {
  const a = Math.sqrt(e.rainAmt);
  const out = tempPan(e, r.range(-0.95, 0.95), e.shots.rain, at + 0.5);
  if (shot(e, "drip", at, 0.05 * a * r.range(0.3, 1), out, r)) return;
  const f = r.range(1700, 3600);
  sine(e, at, f, f * r.range(1.08, 1.3), 0.0005, r.range(0.008, 0.02), 0.05 * a * r.range(0.3, 1), out);
  noiseHit(e, at, 3000, 0.8, "bandpass", 0.0003, 0.002, 0.025 * a, out);
}
function thunder(e, at, r) {
  const { ctx } = e;
  if (takesOf(e, "thunder")) return void shot(e, "thunder", at, r.range(0.25, 0.5), tempPan(e, r.range(-0.6, 0.6), e.shots.rain, at + 12), r);
  const dur = r.range(6, 10);
  const end = at + dur + 0.5;
  if (!claim(e, at, end)) return;
  const s = noiseSrc(e, at, end);
  const g = G(ctx, 0);
  link(s, F(ctx, "lowpass", 160, 0.8), F(ctx, "lowpass", 300, 0.6), g, tempPan(e, r.range(-0.6, 0.6), e.shots.rain, end));
  // a slow swell, a few uneven rolls, a long fading tail
  const n = 64;
  const c = new Float32Array(n);
  const lvl = r.range(0.25, 0.5);
  let v = 0.5;
  for (let i = 0; i < n - 1; i++) {
    const x = i / (n - 1);
    v = clamp(v + (r.next() - 0.45) * 0.35, 0.2, 1);
    c[i] = lvl * v * (x < 0.12 ? x / 0.12 : Math.pow(1 - (x - 0.12) / 0.88, 1.6));
  }
  g.gain.setValueCurveAtTime(c, at, dur);
  s.onended = () => g.disconnect();
}

// A spawner plays one kind of sound now and then; fire(at) returns the gap.
function every(e, first, mean, min, play) {
  return {
    next: first,
    fire: (at) => {
      play(at, e.rng);
      return min + e.rng.gap(mean);
    },
  };
}
const TONE_SHOTS = {
  library: (e, t) => [
    every(e, t + 6, 30, 6, (at, r) => creak(e, at, r.range(45, 85), r.range(0.7, 1.4), r.range(0.3, 0.9), [[620, 6, 1], [1050, 8, 0.5]], r.range(0.03, 0.07), r.range(-0.9, 0.9), e.shots.room)),
    every(e, t + 14, 45, 10, (at, r) => book(e, at, r)),
    every(e, t + 40, 120, 40, (at, r) => cough(e, at, r)),
    every(e, t + 25, 70, 25, (at, r) => steps(e, at, r)),
    every(e, t + 90, 260, 90, (at, r) => door(e, at, r)),
  ],
  train: (e, t) => [
    every(e, t + 5, 12, 3.5, (at, r) => creak(e, at, r.range(110, 190), r.range(0.8, 1.25), r.range(0.18, 0.5), [[900, 8, 1], [1480, 9, 0.6]], r.range(0.015, 0.04), r.range(-0.8, 0.8), e.shots.room)),
    every(e, t + 60, 150, 60, (at, r) => points(e, at, r)),
    every(e, t + 150, 330, 200, (at, r) => horn(e, at, r)),
  ],
  cafe: (e, t) => [
    every(e, t + 2, 6, 1.5, (at, r) => cup(e, at, r)),
    every(e, t + 12, 40, 12, (at, r) => stir(e, at, r)),
    every(e, t + 30, 110, 45, (at, r) => steam(e, at, r)),
  ],
};

// ---- beds

// The rain wash: a broad hiss and a lower body of filtered noise, swelling in
// gusts made of slow sines with no common period, so a gust never comes back
// the same. The baked patter rides on top.
function rainBed(e) {
  const { ctx } = e;
  const t = e.clock();
  const stops = [];
  const lp = F(ctx, "lowpass", 6000, 0.5);
  const gust = G(ctx);
  const hiss = G(ctx, 0);
  kRate(lp.frequency);
  link(stereoNoise(e, 0, 12.4, t, stops), F(ctx, "highpass", 950, 0.5), lp, F(ctx, "peaking", 3200, 0.8, -3), gust, hiss, e.bed.rain);
  const gust2 = G(ctx);
  const body = G(ctx, 0);
  link(stereoNoise(e, 5.9, 18.3, t, stops), F(ctx, "bandpass", 520, 0.45), F(ctx, "lowpass", 1500, 0.6), gust2, body, e.bed.rain);
  lfo(ctx, 0.0113, 0.22, gust.gain, t, stops);
  lfo(ctx, 0.0297, 0.13, gust.gain, t, stops);
  lfo(ctx, 0.071, 0.06, gust.gain, t, stops);
  lfo(ctx, 0.0113, 0.18, gust2.gain, t, stops);
  lfo(ctx, 0.0189, 0.14, gust2.gain, t, stops);
  lfo(ctx, 0.0113, 700, lp.frequency, t, stops);
  lfo(ctx, 0.043, 300, lp.frequency, t, stops);
  const pg = G(ctx);
  const patter = G(ctx, 0);
  link(pg, F(ctx, "lowpass", 12000, 0.6), patter, e.bed.rain);
  lfo(ctx, 0.0161, 0.2, pg.gain, t, stops);
  lfo(ctx, 0.0389, 0.12, pg.gain, t, stops);
  return { hiss, body, patter, pg, lp, stops };
}
function applyRain(e, fade) {
  const a = e.rainAmt;
  const t = e.clock();
  const tau = Math.max(0.01, fade / 3);
  // a room with recorded rain plays that, and the synthesised rain stays down
  const rec = e.toneBed?.rain;
  if (rec) rec.gain.setTargetAtTime(Math.pow(a, 1.3), t, tau);
  else if (!e.rainBed && e.toneBed && (a > 0 || !e.pack)) {
    e.rainBed = rainBed(e);
    e.jobs.push(e.bake("patter").then((buf) => playLoop(e, buf, e.rainBed.pg, 1, e.rainBed.stops)));
  }
  const R = e.rainBed;
  if (!R) return;
  const [h, b, p, bright] = rec ? [0, 0, 0, 1] : RAIN[e.tone] || RAIN.library;
  R.hiss.gain.setTargetAtTime(0.42 * h * Math.pow(a, 1.4), t, tau);
  R.body.gain.setTargetAtTime(1.05 * b * Math.pow(a, 1.7), t, tau);
  R.patter.gain.setTargetAtTime(0.9 * p * Math.pow(a, 0.75), t, tau);
  R.lp.frequency.setTargetAtTime((3200 + 2600 * a) * bright, t, tau);
}
function rainShots(e) {
  const t = e.clock();
  const r = e.rng;
  return [
    {
      next: t + 1,
      fire: (at) => {
        if (e.rainAmt > 0.05) drip(e, at, r);
        return (0.3 + r.gap(1.5)) / Math.max(0.2, e.rainAmt);
      },
    },
    {
      next: t + 60 + r.gap(90),
      fire: (at) => {
        if (e.tone !== "library" || e.rainAmt < 0.5) return 30;
        thunder(e, at, r);
        return 140 + r.gap(220);
      },
    },
  ];
}

// The room tones: the live air of each place, plus its baked loop.
const TONE_BEDS = {
  library(e, bed, t) {
    const { ctx } = e;
    const { g: out, stops } = bed;
    // the low air of a tall hall, breathing very slowly
    const breath = G(ctx);
    link(stereoNoise(e, 3.1, 15.7, t, stops), F(ctx, "highpass", 38, 0.7), F(ctx, "lowpass", 210, 0.5), F(ctx, "lowpass", 320, 0.7), G(ctx, 1.6), breath, out);
    lfo(ctx, 0.047, 0.2, breath.gain, t, stops);
    lfo(ctx, 0.0173, 0.15, breath.gain, t, stops);
    // ventilation somewhere far off: a soft band with a faint resonance, never a hum
    link(stereoNoise(e, 9.4, 21.2, t, stops), F(ctx, "bandpass", 300, 0.9), F(ctx, "peaking", 118, 5, 4), G(ctx, 0.12), out);
  },
  train(e, bed, t) {
    const { ctx } = e;
    const { g: out, stops } = bed;
    // rumble through the floor
    link(stereoNoise(e, 2.2, 14.6, t, stops), F(ctx, "highpass", 38, 0.7), F(ctx, "lowpass", 125, 0.8), F(ctx, "lowpass", 220, 0.5), G(ctx, 0.6), out);
    // the wheels turn about 7.6 times a second at this speed
    const roll = G(ctx, 0.85);
    lfo(ctx, 7.6, 0.15, roll.gain, t, stops);
    link(stereoNoise(e, 7.3, 19.9, t, stops), F(ctx, "bandpass", 210, 1.3), roll, G(ctx, 0.9), out);
    // the car body: a mid roar that sways from side to side
    const sway = G(ctx);
    lfo(ctx, 0.23, 0.14, sway.gain, t, stops);
    lfo(ctx, 0.37, 0.09, sway.gain, t, stops);
    const side = panTo(ctx, 0, out);
    if (side !== out) lfo(ctx, 0.19, 0.25, side.pan, t, stops);
    link(stereoNoise(e, 11.1, 4.4, t, stops), F(ctx, "bandpass", 470, 0.8), sway, G(ctx, 0.5), side);
    // wind along the windows
    const wind = G(ctx);
    lfo(ctx, 0.041, 0.35, wind.gain, t, stops);
    lfo(ctx, 0.097, 0.2, wind.gain, t, stops);
    link(stereoNoise(e, 16.2, 1.3, t, stops), F(ctx, "bandpass", 1050, 0.9), wind, G(ctx, 0.1), out);
    e.jobs.push(e.bake("rails").then((buf) => bed.alive && playLoop(e, buf, out, 1.3, stops)));
  },
  cafe(e, bed, t) {
    const { ctx } = e;
    const { g: out, stops } = bed;
    // a full room's low murmur of chairs, fridges and the street outside
    link(stereoNoise(e, 4.8, 13.3, t, stops), F(ctx, "highpass", 38, 0.7), F(ctx, "lowpass", 260, 0.6), G(ctx, 1.1), out);
    link(stereoNoise(e, 8.6, 20.5, t, stops), F(ctx, "bandpass", 850, 0.5), G(ctx, 0.04), out);
    const crowd = G(ctx);
    lfo(ctx, 0.021, 0.15, crowd.gain, t, stops);
    crowd.connect(out);
    e.jobs.push(e.bake("murmur").then((buf) => bed.alive && playLoop(e, buf, crowd, 0.8, stops)));
  },
};
function switchTone(e, fade) {
  const { ctx } = e;
  const t = e.clock();
  const tone = e.tone;
  const old = e.toneBed;
  const rec = e.smp[tone]; // the room's recordings, once its part of the pack is in
  if (old && old.tone === tone && old.rec === rec) return;
  const bed = { tone, rec, g: G(ctx, 0), stops: [], alive: true };
  bed.g.connect(e.bed.room);
  // A recorded loop comes round every half minute; a slow swell on top of it,
  // with no period in common, never comes round the same.
  const swell = (to) => {
    const g = G(ctx);
    lfo(ctx, 0.0113, 0.1, g.gain, t, bed.stops);
    lfo(ctx, 0.0297, 0.07, g.gain, t, bed.stops);
    g.connect(to);
    return g;
  };
  if (rec?.air) playTake(e, "air", rec.air[0], swell(bed.g), bed.stops, t);
  else TONE_BEDS[tone](e, bed, t);
  if (rec?.rain) {
    bed.rain = G(ctx, 0);
    bed.rain.connect(e.bed.rain);
    playTake(e, "rain", rec.rain[0], swell(bed.rain), bed.stops, t);
  }
  bed.g.gain.setTargetAtTime(1, t, fade / 3);
  if (old) {
    old.alive = false;
    old.g.gain.setTargetAtTime(0, t, fade / 3);
    old.rain?.gain.setTargetAtTime(0, t, fade / 3);
    e.later(() => {
      stopAll(old.stops);
      old.g.disconnect();
      old.rain?.disconnect();
      // a room left behind lets go of its decoded recordings
      if (e.toneBed.tone !== old.tone) {
        delete e.smp[old.tone];
        delete e.parts[old.tone];
      }
    }, fade * 2 + 0.5);
  }
  e.toneBed = bed;
  e.toneShots = TONE_SHOTS[tone](e, t);
  e.jobs.push(useSpace(e, tone, fade));
  applyRain(e, fade);
}
// Swap the room's reverb. Each room's convolver is made once and kept: its
// impulse response is made in chunks, then the browser prepares the
// convolver in one task (about 15 ms for the hall, once per room). Changing
// rooms crossfades between them; a convolver whose input has gone silent
// stops costing anything once its tail has rung out.
async function useSpace(e, tone, fade) {
  const { ctx } = e;
  const sp = SPACE[tone];
  const own = e.toneBed?.rec ? 0.5 : 1; // recorded room sounds bring some of their own room
  for (const c of ["rain", "room", "keys", "pencil", "pages"])
    e.sends[c].gain.setTargetAtTime(sp.wet * (c === "room" ? 1.3 * own : c === "rain" ? 0.7 * own : 1), e.clock(), fade / 3);
  e.spaces[tone] ||= makeIR(ctx, sp, rngOf(hashSeed(tone) ^ e.seed), 2).then(async (ir) => {
    await breathe();
    const s = { inp: G(ctx, 0), merge: ctx.createConvolver() };
    s.merge.buffer = ir;
    link(e.send, s.inp, s.merge, e.mix);
    e.verbs.push(s);
    return s;
  });
  const space = await e.spaces[tone];
  if (e.tone !== tone) return; // the room changed again meanwhile
  const t = e.clock();
  for (const s of e.verbs) {
    const g = s.inp.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(s === space ? 1 : 0, t, fade / 3);
    if (s !== space) g.setValueAtTime(0, t + fade * 2.4 + 0.1); // exactly 0, so it goes quiet
  }
}

// ---- desk sounds

// One agent per studier doing that thing (up to a cap): its own place in the
// room, its own touch and rhythm. fire(at) plays one sound, returns the gap.
const DESK = {
  keys(e, a, at) {
    const { r } = a;
    if (a.left <= 0) {
      a.left = r.int(12, 80);
      a.word = r.int(2, 8);
      return 1.5 + r.gap(8) * a.pace; // a pause to think between bursts
    }
    a.left--;
    let gap = 0.115 * Math.exp(r.range(-0.45, 0.45));
    let kind = 0; // 0 a letter, 1 space, 2 return, 3 backspace
    if (a.fix > 0) {
      a.fix--;
      kind = 3;
      gap = 0.08;
    } else if (a.word-- <= 0) {
      kind = r.chance(0.08) ? 2 : 1;
      a.word = r.int(2, 9);
      gap += r.range(0.05, 0.25);
    } else if (r.chance(0.02)) a.fix = r.int(2, 6); // a typo: a quick run of backspaces
    const low = kind === 1 || kind === 2;
    const f = a.tone * (low ? 0.62 : r.range(0.92, 1.08)) * (1 - 0.3 * a.dist);
    const lvl = a.level * (kind === 2 ? 0.9 : low ? 0.7 : r.range(0.45, 0.75));
    if (!shot(e, "key", at, lvl, a.out, r, Math.sqrt(a.tone / 1800) * (low ? 0.84 : 1)))
      noiseHit(e, at, f, 0.9, "bandpass", 0.0006, low ? 0.008 : 0.0045, lvl, a.out);
    return gap;
  },
  pencil(e, a, at) {
    const { r } = a;
    if (a.left <= 0) {
      a.left = r.int(10, 60);
      return 2 + r.gap(10) * a.pace;
    }
    a.left--;
    const dur = r.range(0.06, 0.3);
    stroke(e, a, at, dur);
    return dur + r.range(0.03, 0.15) + (r.chance(0.12) ? r.range(0.4, 1.5) : 0);
  },
  pages(e, a, at) {
    page(e, a, at);
    return (12 + a.r.gap(45)) * a.pace;
  },
};
// pencil (grainy, brighter) or pen (smoother) on paper
function stroke(e, a, at, dur) {
  const end = at + dur + 0.02;
  if (!claim(e, at, end)) return;
  const { ctx } = e;
  const { r } = a;
  const f = a.tone * (1 - 0.25 * a.dist);
  const bp = F(ctx, "bandpass", f, a.pen ? 0.9 : 0.5);
  const g = G(ctx, 0);
  bp.frequency.setValueAtTime(f, at);
  bp.frequency.linearRampToValueAtTime(f * r.range(0.85, 1.15), at + dur);
  const n = 18;
  const c = new Float32Array(n);
  const grain = a.pen ? 0.25 : 0.6;
  // recorded: a stroke is a slice of a take of steady writing, shaped the same way
  const takes = takesOf(e, "pencil");
  const k = takes && takes[a.pen ? 0 : takes.length - 1];
  const lvl = a.level * r.range(0.5, 1) * (k ? (k.level ?? 1) : 1);
  for (let i = 1; i < n - 1; i++) c[i] = lvl * Math.pow(Math.sin((Math.PI * i) / (n - 1)), 0.5) * (1 - grain * r.next());
  const s = k ? ctx.createBufferSource() : noiseSrc(e, at, end);
  if (k) {
    s.buffer = k.buf;
    s.start(at, r.next() * Math.max(0, k.buf.duration - 0.5), dur + 0.02);
    e.played.pencil = (e.played.pencil || 0) + 1;
    link(s, g, a.out);
  } else link(s, bp, g, a.out);
  g.gain.setValueCurveAtTime(c, at, dur);
  s.onended = () => g.disconnect();
}
// a page turning: a rising and falling swish, then the soft flap as it lands
function page(e, a, at) {
  const { r } = a;
  if (shot(e, "page", at, a.level * 0.6, a.out, r)) return;
  const dur = r.range(0.3, 0.6);
  const end = at + dur + 0.25;
  if (!claim(e, at, end)) return;
  const { ctx } = e;
  const bp = F(ctx, "bandpass", 700, 0.8);
  const g = G(ctx, 0);
  bp.frequency.setValueAtTime(700, at);
  bp.frequency.exponentialRampToValueAtTime(2300 * (1 - 0.3 * a.dist), at + dur * 0.45);
  bp.frequency.exponentialRampToValueAtTime(900, at + dur);
  const s = noiseSrc(e, at, end);
  link(s, bp, g, a.out);
  swell(g.gain, at, a.level * 0.6, dur * 0.4, 0, dur * 0.5);
  s.onended = () => g.disconnect();
  noiseHit(e, at + dur * 0.8, 420, 0.8, "lowpass", 0.003, 0.03, a.level * 0.45, a.out);
}
function agent(e, kind, n, first) {
  const r = rngOf(hashSeed(kind + n) ^ e.seed);
  const dist = r.range(0.1, 1);
  const a = { r, dist, level: 1 / (1 + 2.4 * dist), pace: 1, left: 0, word: 0, fix: 0, pen: r.chance(0.4), next: e.clock() + r.range(0.3, first) };
  a.out = panTo(e.ctx, r.range(-0.85, 0.85), e.shots[kind]);
  a.tone = kind === "keys" ? r.range(1300, 2300) : a.pen ? r.range(1500, 2300) : r.range(2100, 3000);
  a.fire = (at) => DESK[kind](e, a, at);
  return a;
}

// ---- the radio

// A generative lo-fi station. Each track is planned from the seed (key,
// tempo, swing, chords, groove, which instruments play, a little tune) as a
// list of notes on a sixteenth-note grid, then played live through a warm,
// dusty chain. Progressions are common jazz and soul movements, voiced with
// 7ths and 9ths and led smoothly from chord to chord; tunes are random walks
// on the key's pentatonic scale, so nothing is taken from any song.
const NOTES = ["C", "D♭", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const SHAPE = {
  M7: [0, 4, 7, 11], M9: [4, 7, 11, 14], M69: [4, 7, 9, 14], m7: [0, 3, 7, 10], m9: [3, 7, 10, 14], m11: [3, 10, 14, 17],
  d9: [4, 7, 10, 14], d13: [4, 10, 14, 21], s9: [5, 7, 10, 14], b9: [4, 7, 10, 13], h7: [0, 3, 6, 10],
};
const MAJOR = [
  [[0, "M9"], [9, "m9"], [2, "m9"], [7, "s9"]],
  [[2, "m9"], [7, "d13"], [0, "M9"], [0, "M69"]],
  [[5, "M7"], [4, "m7"], [2, "m9"], [0, "M9"]],
  [[0, "M7"], [4, "d9"], [9, "m9"], [5, "M9"]],
  [[5, "M9"], [0, "M9"], [5, "M9"], [0, "M69"]],
  [[5, "M7"], [5, "m9"], [0, "M9"], [9, "m9"]],
  [[9, "m9"], [2, "m9"], [7, "d13"], [0, "M9"]],
];
const MINOR = [
  [[0, "m9"], [5, "m9"], [10, "d9"], [3, "M7"]],
  [[0, "m9"], [8, "M7"], [5, "m9"], [7, "m7"]],
  [[2, "h7"], [7, "b9"], [0, "m9"], [0, "m11"]],
  [[0, "m11"], [5, "d9"], [0, "m11"], [5, "d9"]],
  [[8, "M9"], [7, "m7"], [5, "m9"], [0, "m9"]],
  [[0, "m9"], [3, "M7"], [8, "M7"], [7, "b9"]],
];
const KICKS = [[0, 10], [0, 7, 10], [0, 3, 10], [0, 8, 11], [0, 6, 10, 13], [0, 10, 14], [0, 2, 10]];
const HATS = ["6.4.6.4.6.4.6.4.", "6.3.6.346.3.6.34", "5353535353535353", "..6...6...6...6.", "6.4.6.4.6.4.6.44", "6.3.5.3.6.3.5.3."];
const COMPS = [[[0, 16, 0.8]], [[0, 6, 0.8], [6, 10, 0.6]], [[0, 3, 0.75], [3, 7, 0.55], [10, 6, 0.6]], [[0, 10, 0.8], [10, 6, 0.55]], [[0, 8, 0.8], [8, 8, 0.6]]];
// bass: [step, 0 root | 1 fifth | 2 octave | 3 lead-in to the next root, length]
const BASSES = [
  [[0, 0, 6], [10, 0, 4], [14, 3, 2]], [[0, 0, 8], [8, 1, 4], [12, 0, 4]], [[0, 0, 3], [3, 0, 4], [7, 1, 3], [10, 2, 2], [14, 3, 2]],
  [[0, 0, 14], [14, 3, 2]], [[0, 0, 5], [6, 1, 2], [8, 0, 6], [15, 3, 1]],
];
const WORDS = {
  thing: ["Rain", "Lanterns", "Paper Boats", "Steam", "Pencil Shavings", "Clouds", "Moths", "Ferns", "Letters", "Tea", "Snow", "Night Trains", "Windows", "Streetlights", "Footnotes", "Umbrellas", "Kettles", "Owls", "Fog", "Sparrows"],
  place: ["Platform 4", "the Old Library", "Mill Lane", "the Night Bus", "the Glasshouse", "Harbour Road", "the Top Floor", "Room 12", "the Last Stop", "the Canal", "Juniper Street", "the Back Row", "the Observatory", "Carriage 7", "the Corner Table"],
  adj: ["Quiet", "Slow", "Soft", "Late", "Warm", "Blue", "Amber", "Sleepy", "Gentle", "Distant", "Velvet", "Small", "Lamplit", "Faded"],
  noun: ["Hours", "Weather", "Static", "Morning", "Pages", "Lamp", "Corridor", "Drizzle", "Daydream", "Overcoat", "Postcard", "Window Seat", "Afternoon", "Margins", "Notebook", "Radiator"],
  time: ["Half Past Two", "Ten to Six", "Quarter Past Nine", "Midnight", "4 a.m.", "First Light", "Closing Time", "Sunday"],
};
function titleOf(r) {
  const { thing, place, adj, noun, time } = WORDS;
  const a = r.pick(thing);
  switch (r.int(0, 5)) {
    case 0: return `${a} on ${r.pick(place)}`;
    case 1: return `${r.pick(adj)} ${r.pick(noun)}`;
    case 2: return `${r.pick(noun)} at ${r.pick(time)}`;
    case 3: return `Letters from ${r.pick(place)}`;
    case 4: return `${a} and ${r.pick(thing.filter((w) => w !== a))}`;
    default: return `${r.pick(adj)} ${a}`;
  }
}
// place a chord's pitch classes as close as possible to the last chord
function voiceLead(prev, pcs) {
  let best = prev;
  let cost = Infinity;
  for (let rot = 0; rot < pcs.length; rot++)
    for (const base of [48, 60]) {
      const notes = [];
      let last = -1;
      for (let k = 0; k < pcs.length; k++) {
        let m = base + pcs[(rot + k) % pcs.length];
        while (m <= last) m += 12;
        notes.push(m);
        last = m;
      }
      if (notes[0] < 50 || notes[notes.length - 1] > 79) continue;
      const c = notes.reduce((s, m, k) => s + Math.abs(m - prev[k]), 0);
      if (c < cost) {
        cost = c;
        best = notes;
      }
    }
  return best;
}
// a phrase for the tune: [step, scale degree, length] on an eighth-note grid
function phrase(r, from, steps) {
  const out = [];
  let d = from;
  for (let s = 0; s < steps; s += 2) {
    if (r.chance(s % 8 === 0 ? 0.2 : 0.5)) continue;
    d = clamp(d + r.pick([-2, -1, -1, 0, 1, 1, 2]), 2, 11);
    out.push([s, d, 2]);
  }
  out.forEach((n, k) => (n[2] = Math.min(6, (out[k + 1] ? out[k + 1][0] : steps + 4) - n[0])));
  return out;
}
const KICK = 0;
const SNARE = 1;
const HAT = 2;
const OPEN = 3;
const KEYS = 4;
const BASS = 5;
const TUNE = 6;
// A track's whole plan: events [step, type, velocity, timing offset (s), midi, length in steps].
function planTrack(seed, index) {
  const r = rngOf(hashSeed(`lamplit radio ${seed} ${index}`));
  const bpm = r.int(70, 86);
  const minor = r.chance(0.55);
  const root = r.int(0, 11);
  const prog = r.pick(minor ? MINOR : MAJOR);
  const per = r.chance(0.3) ? 2 : 1; // bars per chord
  const kick = r.pick(KICKS);
  const hats = r.pick(HATS);
  const comp = r.pick(COMPS);
  const bassLine = r.pick(BASSES);
  const ghost = r.range(0.1, 0.35);
  const push = r.chance(0.45); // chords land an eighth early, lazily
  const open = r.chance(0.5);
  const hasBass = r.chance(0.9);
  const tune = r.chance(0.65) ? r.int(0, 2) : -1; // 0 mallet bell, 1 flute, 2 keys
  const form = [["intro", 4], ["a", 8], ["b", 8], ["a", 8], ["break", 4], ["b", 8]];
  if (r.chance(0.6)) form.push(["a", 8]);
  form.push(["outro", 4]);
  const bars = form.reduce((s, [, l]) => s + l, 0);
  const scale = minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
  const deg = (d) => 60 + root - (root > 5 ? 12 : 0) + 12 * Math.floor(d / 5) + scale[d % 5];
  const m1 = phrase(r, 6, 32);
  const m2 = m1.filter((n) => n[0] < 16).concat(phrase(r, 6, 16).map(([s, d, l]) => [s + 16, d, l]));
  const J = (s) => r.range(-s, s);
  const ev = [];
  let prev = [57, 60, 64, 67];
  let bar = 0;
  let breakAt = 0;
  for (const [part, len] of form)
    for (let i = 0; i < len; i++, bar++) {
      if (part === "break" && i === 0) breakAt = bar;
      const s0 = bar * 16;
      const [cd, q] = prog[Math.floor(bar / per) % prog.length];
      const cr = (root + cd) % 12;
      const nr = (root + prog[Math.floor((bar + 1) / per) % prog.length][0]) % 12;
      const end = i === len - 1;
      const full = part === "a" || part === "b";
      const drums = full ? 2 : part === "break" || (part === "outro" && i < 2) ? 1 : 0;
      if (drums) for (let s = 0; s < 16; s++) if (hats[s] !== ".") ev.push([s0 + s, HAT, (+hats[s] / 10) * (drums === 2 ? 1 : 0.7), J(0.004)]);
      if (drums === 2) {
        for (const s of kick) if (!(end && s > 11)) ev.push([s0 + s, KICK, s ? 0.8 : 1, J(0.002)]);
        ev.push([s0 + 4, SNARE, 0.9, J(0.004)], [s0 + 12, SNARE, 0.95, J(0.004)]);
        for (const s of [2, 7, 9, 11, 15]) if (r.chance(ghost)) ev.push([s0 + s, SNARE, r.range(0.1, 0.22), J(0.006)]);
        if (open && bar % 2) ev.push([s0 + 14, OPEN, 0.45, 0]);
        if (end) ev.push([s0 + 14, SNARE, 0.4, 0], [s0 + 15, SNARE, 0.55, 0]);
      } else if (drums === 1 && i % 2) ev.push([s0 + 12, SNARE, 0.45, 0]);
      if (hasBass && (full || (part === "outro" && i < 2))) {
        const b = 36 + cr - (cr > 7 ? 12 : 0);
        const nb = 36 + nr - (nr > 7 ? 12 : 0);
        for (const [s, role, l] of bassLine) {
          const m = role === 0 ? b : role === 1 ? (b + 7 > 45 ? b - 5 : b + 7) : role === 2 ? b + 12 : nb - 1;
          ev.push([s0 + s, BASS, r.range(0.75, 0.95), J(0.004), m, l]);
        }
      }
      const notes = (prev = voiceLead(prev, SHAPE[q].map((x) => (cr + x) % 12)));
      const last = bar === bars - 1;
      for (const [s, l0, v] of part === "intro" || part === "outro" ? COMPS[0] : comp) {
        const early = push && s === 0 && bar > 0;
        const at = early ? s0 - 2 : s0 + s;
        let l = last ? 24 : early ? l0 + 2 : l0;
        if (push && !last && at + l > s0 + 14) l = s0 + 14 - at; // make room for the next early chord
        if (l <= 0) continue;
        notes.forEach((m, k) => ev.push([at, KEYS, v * r.range(0.85, 1.05), k * r.range(0.006, 0.016) + J(0.004), m, l]));
      }
      if (tune >= 0 && part === "b" && i < 6) {
        const m = i === 2 || i === 3 ? m2 : m1;
        const half = (i % 2) * 16;
        for (const [s, d, l] of m) if (s >= half && s < half + 16) ev.push([s0 + s - half, TUNE, r.range(0.55, 0.8), J(0.006), deg(d), l]);
      }
    }
  ev.sort((a, b) => a[0] - b[0]);
  return {
    title: titleOf(r),
    bpm,
    key: `${NOTES[root]} ${minor ? "minor" : "major"}`,
    swing: r.range(0.54, 0.62),
    lpOpen: r.range(6000, 9000),
    trem: r.range(3.8, 5.4),
    snare: r.range(1400, 2100),
    tune,
    bars,
    breakAt,
    events: ev,
  };
}
const PLANS = new Map();
function planOf(seed, index) {
  const key = `${seed}:${index}`;
  if (!PLANS.has(key)) {
    if (PLANS.size > 6) PLANS.delete(PLANS.keys().next().value);
    PLANS.set(key, planTrack(seed, index));
  }
  return PLANS.get(key);
}
// a soft saturator: tanh, so loud moments round off instead of clipping
const SOFT = Float32Array.from({ length: 1024 }, (_, i) => Math.tanh(2 * ((i / 1023) * 2 - 1)) / Math.tanh(2));

// the instruments (radio voices have their own budget: the plan bounds them)
function kick(e, trk, t, vel) {
  const { ctx } = e;
  const o = ctx.createOscillator();
  const g = G(ctx, 0);
  o.frequency.setValueAtTime(125, t);
  o.frequency.exponentialRampToValueAtTime(52, t + 0.06);
  o.frequency.exponentialRampToValueAtTime(45, t + 0.35);
  link(o, g, trk.drums);
  o.start(t);
  o.stop(perc(g.gain, t, 0.3 * vel, 0.002, 0.1));
  o.onended = () => g.disconnect();
  const s = noiseSrc(e, t, t + 0.04);
  const c = G(ctx, 0);
  link(s, F(ctx, "lowpass", 1600, 0.7), c, trk.drums);
  perc(c.gain, t, 0.07 * vel, 0.001, 0.004);
  s.onended = () => c.disconnect();
  // the keys and bass lean back a little on each kick
  trk.pump.gain.setTargetAtTime(0.8, t, 0.005);
  trk.pump.gain.setTargetAtTime(1, t + 0.05, 0.12);
}
function snare(e, trk, t, vel, tone) {
  const { ctx } = e;
  const s = noiseSrc(e, t, t + 0.5);
  const g = G(ctx, 0);
  link(s, F(ctx, "bandpass", tone, 0.7), g, trk.drums);
  perc(g.gain, t, 0.42 * vel, 0.001, 0.04 + 0.03 * vel);
  const o = ctx.createOscillator();
  const og = G(ctx, 0);
  o.type = "triangle";
  o.frequency.setValueAtTime(205, t);
  o.frequency.exponentialRampToValueAtTime(175, t + 0.05);
  link(o, og, trk.drums);
  perc(og.gain, t, 0.16 * vel, 0.001, 0.03);
  o.start(t);
  o.stop(t + 0.25);
  s.onended = () => {
    g.disconnect();
    og.disconnect();
  };
}
function hat(e, trk, t, vel, open) {
  const tau = open ? 0.09 : 0.016;
  const s = noiseSrc(e, t, t + tau * 7 + 0.01);
  const g = G(e.ctx, 0);
  link(s, F(e.ctx, "highpass", 6000, 0.7), g, trk.drums);
  perc(g.gain, t, 0.17 * vel, 0.0008, tau);
  s.onended = () => g.disconnect();
}
// electric piano: 1:1 FM, bright on the strike and mellowing as it rings
function ep(e, dest, t, midi, vel, dur) {
  const { ctx } = e;
  const f = mtof(midi) * Math.pow(2, e.rng.range(-5, 5) / 1200);
  const c = ctx.createOscillator();
  const m = ctx.createOscillator();
  const mg = G(ctx, 0);
  const g = G(ctx, 0);
  c.frequency.value = f;
  m.frequency.value = f;
  link(m, mg, c.frequency);
  link(c, g, dest);
  mg.gain.setValueAtTime(f * (1.3 + 2 * vel), t);
  mg.gain.setTargetAtTime(f * 0.55, t + 0.004, 0.25);
  const peak = 0.22 * vel;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.005);
  g.gain.setTargetAtTime(0, t + 0.005, 1.1 + 1.3 * clamp((72 - midi) / 24, 0, 1));
  g.gain.setTargetAtTime(0, t + dur, 0.09);
  const end = t + dur + 0.7;
  c.start(t);
  m.start(t);
  c.stop(end);
  m.stop(end);
  c.onended = () => g.disconnect();
}
// a round bass: a sine with a little filtered triangle for shape
function bass(e, trk, t, midi, vel, dur) {
  const { ctx } = e;
  const f = mtof(midi);
  const o = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  const g = G(ctx, 0);
  o2.type = "triangle";
  o.frequency.value = f;
  o2.frequency.value = f;
  o.connect(g);
  link(o2, G(ctx, 0.3), F(ctx, "lowpass", 380 + 320 * vel, 0.8), g);
  g.connect(trk.bass);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.14 * vel, t + 0.008);
  g.gain.setTargetAtTime(0.095 * vel, t + 0.008, 0.3);
  g.gain.setTargetAtTime(0, t + dur, 0.05);
  const end = t + dur + 0.4;
  o.start(t);
  o2.start(t);
  o.stop(end);
  o2.stop(end);
  o.onended = () => g.disconnect();
}
function tune(e, trk, t, midi, vel, dur, voice) {
  if (voice === 2) return ep(e, trk.tune, t, midi, vel * 0.8, dur);
  const { ctx } = e;
  const f = mtof(midi);
  const c = ctx.createOscillator();
  const g = G(ctx, 0);
  const end = t + dur + (voice ? 0.6 : 2.6);
  c.frequency.value = f;
  link(c, g, trk.tune);
  let breath = null;
  if (voice === 0) {
    // a soft mallet bell
    const m = ctx.createOscillator();
    const mg = G(ctx, 0);
    m.frequency.value = f * 4;
    link(m, mg, c.frequency);
    perc(mg.gain, t, f * 3.6, 0.001, 0.06);
    m.start(t);
    m.stop(end);
    perc(g.gain, t, 0.14 * vel, 0.002, 0.35);
  } else {
    // a breathy flute whose vibrato comes in late
    const v = ctx.createOscillator();
    const vg = G(ctx, 0);
    v.frequency.value = 5.2;
    link(v, vg, c.frequency);
    vg.gain.setValueAtTime(0, t);
    vg.gain.linearRampToValueAtTime(f * 0.006, t + Math.min(0.4, dur));
    v.start(t);
    v.stop(end);
    swell(g.gain, t, 0.11 * vel, 0.06, Math.max(0.02, dur - 0.1), 0.15);
    breath = G(ctx, 0);
    link(noiseSrc(e, t, end), F(ctx, "bandpass", f * 2, 2), breath, trk.tune);
    swell(breath.gain, t, 0.03 * vel, 0.05, Math.max(0.02, dur - 0.1), 0.12);
  }
  c.start(t);
  c.stop(end);
  c.onended = () => {
    g.disconnect();
    if (breath) breath.disconnect();
  };
}

function createRadio(e, station) {
  const { ctx } = e;
  const R = { on: false, bus: null, trk: null };
  function build() {
    const t = e.clock();
    const stops = [];
    const out = G(ctx, 0); // fades the station in and out
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -20;
    glue.knee.value = 10;
    glue.ratio.value = 3;
    glue.attack.value = 0.015;
    glue.release.value = 0.25;
    // tape: a slowly wandering delay is a slowly wandering pitch (wow and flutter)
    const tape = ctx.createDelay(0.05);
    tape.delayTime.value = 0.012;
    lfo(ctx, 0.47, 0.0011, tape.delayTime, t, stops);
    lfo(ctx, 6.1, 0.00007, tape.delayTime, t, stops);
    const pre = G(ctx, 1.1);
    const drive = ctx.createWaveShaper();
    drive.curve = SOFT;
    drive.oversample = "2x";
    link(pre, drive, G(ctx, 0.75), F(ctx, "lowpass", 9000, 0.5), F(ctx, "highpass", 40, 0.6), tape, glue, out, e.radioIn);
    const bus = { out, pre, stops };
    if (e.tracks.length) return bus; // recorded tracks bring their own dust
    // vinyl: crackle and a faint surface hiss, after the tape so they don't wobble
    const vinyl = G(ctx, 0);
    vinyl.connect(out);
    e.jobs.push(
      e.bake("crackle").then((buf) => {
        if (R.bus !== bus) return;
        const s = ctx.createBufferSource();
        s.buffer = buf;
        s.loop = true;
        link(s, F(ctx, "highpass", 600, 0.6), F(ctx, "lowpass", 7000, 0.6), vinyl);
        s.start(e.clock());
        stops.push(s);
        vinyl.gain.setTargetAtTime(0.35, e.clock(), 0.5);
      }),
    );
    link(noiseLoop(e, 7.7, t, stops), F(ctx, "bandpass", 3800, 0.4), G(ctx, 0.006), out);
    return bus;
  }
  // A recorded track: its loop three times through, then the next one. It is
  // imported and decoded when it comes on; if that fails the station goes
  // back to playing its own.
  function record(index, t) {
    const trk = { rec: true, plan: { events: [] }, i: 0, stops: [], end: Infinity, gain: G(ctx, 0) };
    trk.gain.connect(R.bus.out);
    R.trk = trk;
    e.jobs.push(
      e.track(index % e.tracks.length).then((k) => {
        if (R.trk !== trk) return;
        if (!k) {
          e.tracks = [];
          R.stop();
          return R.start();
        }
        const at = Math.max(t, e.clock() + 0.05);
        playTake(e, "track", k, trk.gain, trk.stops, at);
        trk.gain.gain.setTargetAtTime(1, at, 0.3);
        trk.end = at + 3 * (k.loop || k.buf.duration);
      }),
    );
  }
  function begin(index, t) {
    if (e.tracks.length) return record(index, t);
    const plan = planOf(station.seed, index);
    const step = 15 / plan.bpm;
    const trk = { plan, i: 0, t0: t, step, swing: (2 * plan.swing - 1) * step, stops: [] };
    trk.gain = G(ctx);
    trk.lp = F(ctx, "lowpass", plan.lpOpen, 0.6);
    link(trk.lp, trk.gain, R.bus.pre);
    trk.pump = G(ctx);
    trk.pump.connect(trk.lp);
    trk.drums = G(ctx, 0.9);
    trk.drums.connect(trk.lp);
    trk.bass = G(ctx);
    trk.bass.connect(trk.pump);
    trk.tune = G(ctx, 0.8);
    trk.tune.connect(trk.pump);
    // the electric piano, with a gentle stereo tremolo
    trk.keys = G(ctx);
    const gl = G(ctx, 0.75);
    const gr = G(ctx, 0.75);
    const mg = ctx.createChannelMerger(2);
    trk.keys.connect(gl);
    trk.keys.connect(gr);
    gl.connect(mg, 0, 0);
    gr.connect(mg, 0, 1);
    mg.connect(trk.pump);
    const o = ctx.createOscillator();
    o.frequency.value = plan.trem;
    link(o, G(ctx, 0.2), gl.gain);
    link(o, G(ctx, -0.2), gr.gain);
    o.start(t);
    trk.stops.push(o);
    // the filter opens over the intro, dips for the break and closes over the outro
    const barT = 16 * step;
    const f = trk.lp.frequency;
    const open = plan.lpOpen;
    const brk = t + plan.breakAt * barT;
    const out0 = t + (plan.bars - 4) * barT;
    f.setValueAtTime(800, t);
    f.exponentialRampToValueAtTime(open, t + 4 * barT);
    f.setValueAtTime(open, brk);
    f.exponentialRampToValueAtTime(2000, brk + barT);
    f.exponentialRampToValueAtTime(open, brk + 4 * barT);
    f.setValueAtTime(open, out0);
    f.exponentialRampToValueAtTime(700, t + plan.bars * barT + 1.5);
    trk.end = t + plan.bars * barT + 2.5;
    R.trk = trk;
  }
  function retire(trk, at, fade) {
    trk.gain.gain.setTargetAtTime(0, at, fade / 4);
    e.later(() => {
      stopAll(trk.stops);
      trk.gain.disconnect();
    }, at - e.clock() + fade * 2 + 1);
  }
  function play(trk, type, t, vel, midi, len) {
    const d = len * trk.step;
    if (type === KICK) kick(e, trk, t, vel);
    else if (type === SNARE) snare(e, trk, t, vel, trk.plan.snare);
    else if (type === HAT || type === OPEN) hat(e, trk, t, vel, type === OPEN);
    else if (type === KEYS) ep(e, trk.keys, t, midi, vel, d);
    else if (type === BASS) bass(e, trk, t, midi, vel, d);
    else if (type === TUNE) tune(e, trk, t, midi, vel, d, trk.plan.tune);
  }
  R.schedule = (horizon) => {
    for (let guard = 0; R.on && guard < 4000; guard++) {
      const trk = R.trk;
      if (!trk) {
        begin(station.index, e.clock() + 0.4);
        continue;
      }
      const ev = trk.plan.events[trk.i];
      if (!ev) {
        // the track has played out: a breath of crackle, then the next
        // (a recorded loop fades under the one that follows it)
        const t = trk.end + (trk.rec ? 0 : 1.2);
        if (t > horizon) return;
        retire(trk, trk.end, trk.rec ? 4 : 0.4);
        station.index++;
        begin(station.index, t);
        continue;
      }
      const [pos, type, vel, jit, midi, len] = ev;
      const t = trk.t0 + pos * trk.step + (pos & 1 ? trk.swing : 0) + jit;
      if (t > horizon) return;
      trk.i++;
      if (t >= e.clock() - 0.02) play(trk, type, t, vel, midi, len); // late notes are dropped, not flammed
    }
  };
  R.start = () => {
    if (R.on) return;
    R.on = true;
    const t = e.clock();
    R.bus = build();
    R.bus.out.gain.setTargetAtTime(1, t, e.offline ? 0.01 : 0.4);
  };
  R.stop = () => {
    if (!R.on) return;
    R.on = false;
    const { bus, trk } = R;
    bus.out.gain.setTargetAtTime(0, e.clock(), 0.3);
    R.bus = null;
    R.trk = null;
    e.later(() => {
      if (trk) stopAll(trk.stops);
      stopAll(bus.stops);
      bus.out.disconnect();
    }, 2.5);
  };
  R.next = () => {
    station.index++;
    if (!R.on || !R.trk) return;
    const t = e.clock();
    retire(R.trk, t, 0.8);
    begin(station.index, t + 1.1);
  };
  return R;
}

// ---- chimes

// [midi, start (s), velocity]: a kalimba-like bell; "arrive" is a soft knock on wood
const CHIMES = {
  "focus-start": [[72, 0, 0.8], [79, 0.17, 0.65]],
  "focus-done": [[76, 0, 0.7], [79, 0.2, 0.72], [84, 0.42, 0.85]],
  "break-done": [[84, 0, 0.7], [79, 0.21, 0.7]],
  cheer: [[79, 0, 0.35], [81, 0.055, 0.32], [84, 0.11, 0.34], [86, 0.17, 0.3], [88, 0.23, 0.28], [91, 0.3, 0.26]],
  arrive: [],
};
const DUCK = { "focus-start": 0.15, "focus-done": 0.3, "break-done": 0.2, cheer: 0.12, arrive: 0.1 };
function bell(e, at, midi, vel, p) {
  const f = mtof(midi);
  const out = tempPan(e, p, e.chimes, at + 4);
  sine(e, at, f, 0, 0.002, 0.55, 0.3 * vel, out, true);
  sine(e, at, f * 2.01, 0, 0.002, 0.2, 0.055 * vel, out, true);
  sine(e, at, f * 5.93, 0, 0.001, 0.03, 0.035 * vel, out, true);
}
function wood(e, at, vel, p) {
  const out = tempPan(e, p, e.chimes, at + 2);
  sine(e, at, 410, 398, 0.001, 0.07, 0.3 * vel, out, true);
  sine(e, at, 410 * 2.83, 0, 0.001, 0.025, 0.08 * vel, out, true);
  noiseHit(e, at, 1300, 1.2, "bandpass", 0.0005, 0.006, 0.25 * vel, out, true);
}

// ---- the engine

function createEngine(ctx, { levels, seed, offline = false, station, pack = null }) {
  const e = {
    ctx, offline, seed, pack, sr: ctx.sampleRate, rng: rngOf(seed ^ 0x2f1e), fade: offline ? 0.01 : 3,
    smp: {}, parts: {}, tracks: [], played: {},
    noise: null, voices: [], jobs: [], baked: {}, spaces: {}, verbs: [], virtual: 0, tone: "library", rainAmt: 0,
    agents: { keys: [], pencil: [], pages: [] }, serial: 0, toneShots: [], rainShots: [],
  };
  e.clock = () => (offline ? e.virtual : ctx.currentTime);
  e.later = (fn, sec) => {
    if (!offline) setTimeout(fn, Math.max(0, sec) * 1000);
  };
  const BAKES = { patter: bakePatter, rails: bakeRails, murmur: bakeMurmur, crackle: bakeCrackle };
  e.bake = (name) => e.baked[name] || (e.baked[name] = BAKES[name](e));
  // The pack's files decoded for this context; one that will not decode is
  // left out, and synthesised.
  const decoded = (files) => Promise.all(files.map((f) => ctx.decodeAudioData(f.data.slice(0)).then((buf) => ({ ...f, buf }), () => null)));
  const soon = (job) => (offline ? job : Promise.race([job, new Promise((ok) => setTimeout(ok, PACK_WAIT * 1000))]));
  // Bring in a part of the pack ("desk", or a room). Resolves when it is in,
  // or after PACK_WAIT seconds; a room that comes in late takes over then.
  e.load = (part) =>
    soon(
      (e.parts[part] ||= pack
        .part(part)
        .then(decoded)
        .then((files) => {
          if (!files.length) return void delete e.parts[part];
          const takes = (e.smp[part] = {});
          for (const f of files) if (f) (takes[f.name] ||= []).push(f);
          if (part === e.tone && e.toneBed) switchTone(e, e.fade);
        })),
    );
  e.track = (n) => pack.part(n).then(decoded).then((files) => files[0] || null);
  // master: mix -> high-pass -> master level -> limiter -> undo its makeup gain -> out
  e.mix = G(ctx);
  const master = G(ctx, curveOf(levels.master));
  const lim = ctx.createDynamicsCompressor();
  lim.threshold.value = -6;
  lim.knee.value = 0;
  lim.ratio.value = 20;
  lim.attack.value = 0.001;
  lim.release.value = 0.2;
  link(e.mix, F(ctx, "highpass", 34, 0.54), F(ctx, "highpass", 34, 1.31), master, lim, G(ctx, MAKEUP), ctx.destination);
  const duck = G(ctx);
  const radioDuck = G(ctx);
  duck.connect(e.mix);
  radioDuck.connect(e.mix);
  // channels: beds go straight out, one-shots also feed the room's reverb
  e.send = G(ctx);
  e.level = {};
  e.bed = {};
  e.shots = {};
  e.sends = {};
  for (const c of CHANNELS) {
    if (c === "radio") {
      e.radioIn = G(ctx, 0);
      e.radioIn.connect(radioDuck);
      e.level.radio = [e.radioIn];
      continue;
    }
    e.shots[c] = G(ctx, 0);
    e.sends[c] = G(ctx, 0);
    link(e.shots[c], duck);
    link(e.shots[c], e.sends[c], e.send);
    e.level[c] = [e.shots[c]];
    if (c === "rain" || c === "room") {
      e.bed[c] = G(ctx, 0);
      e.bed[c].connect(duck);
      e.level[c].push(e.bed[c]);
    }
  }
  e.chimes = G(ctx, 1);
  e.chimes.connect(e.mix);
  link(e.chimes, G(ctx, 0.35), e.send);
  e.setLevel = (c, v, tau = 0.08) => {
    const t = ctx.currentTime;
    for (const g of c === "master" ? [master] : e.level[c] || []) g.gain.setTargetAtTime(curveOf(v), t, tau);
  };
  for (const c of CHANNELS) e.setLevel(c, levels[c], 0.02);

  e.setTone = (tone, fade) => {
    e.tone = tone;
    if (!e.noise) return;
    if (pack) e.load(tone).then(() => e.tone === tone && switchTone(e, fade));
    else switchTone(e, fade);
  };
  e.setRain = (a) => {
    e.rainAmt = clamp(Number(a) || 0, 0, 1);
    applyRain(e, 1.5);
  };
  e.setCrowd = (c = {}) => {
    for (const [kind, n, cap, first] of [["keys", c.typing, 6, 6], ["pencil", c.writing, 6, 8], ["pages", c.reading, 8, 40]]) {
      const count = Math.max(0, Math.round(Number(n) || 0));
      const want = Math.min(cap, count);
      const list = e.agents[kind];
      while (list.length > want) {
        const a = list.pop();
        e.later(() => a.out.disconnect(), 3);
      }
      while (list.length < want) list.push(agent(e, kind, e.serial++, first));
      // a fuller room is busier, but only as the square root of how many
      for (const a of list) a.pace = want / Math.sqrt(Math.max(1, count));
    }
  };
  e.duck = (amount = 0.35, seconds = 1.2) => {
    const t = ctx.currentTime;
    const k = clamp(Number(amount) || 0, 0, 0.9);
    for (const [g, share] of [[duck, 1], [radioDuck, 0.5]]) {
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(1 - k * share, t, 0.06);
      g.gain.setTargetAtTime(1, t + Math.max(0.1, seconds), 0.4);
    }
  };
  e.chime = (kind, at = e.clock() + 0.03) => {
    const notes = CHIMES[kind];
    if (!notes) return;
    if (!offline) e.duck(DUCK[kind], 1.2);
    if (shot(e, kind, at, 0.3, e.chimes, e.rng, 1, true)) return;
    if (kind === "arrive") {
      wood(e, at, 0.8, -0.2);
      wood(e, at + 0.13, 0.55, -0.15);
      return;
    }
    notes.forEach(([m, dt, v], i) => bell(e, at + dt, m, v, kind === "cheer" ? e.rng.range(-0.6, 0.6) : (i - 1) * 0.15));
  };
  e.radio = createRadio(e, station);
  e.schedule = (horizon) => {
    if (!e.noise) return;
    const t = e.clock();
    e.voices = e.voices.filter((v) => v[1] > t);
    for (const list of [e.rainShots, e.toneShots, e.agents.keys, e.agents.pencil, e.agents.pages])
      for (const s of list) {
        if (s.next < t - 0.05) s.next = t + 0.02 + e.rng.next() * 0.2; // slept (a throttled tab): carry on from now
        for (let guard = 0; s.next < horizon && guard < 64; guard++) s.next += Math.max(0.01, s.fire(s.next));
      }
    e.radio.schedule(horizon + 0.1);
  };
  e.prepare = async (want) => {
    e.noise = await noiseBuffer(ctx, LOOP, rngOf(seed ^ 0x6e01));
    e.rainAmt = clamp(Number(want.rain) || 0, 0, 1);
    e.tone = TONES.includes(want.tone) ? want.tone : "library";
    // the recordings of the desks and of this room, and the radio's list
    if (pack) await Promise.all([e.load("desk"), e.load(e.tone), soon(pack.radio().then((list) => (e.tracks = list)))]);
    await breathe();
    switchTone(e, e.fade); // and the rain with it (applyRain)
    await breathe();
    e.setCrowd(want.crowd);
    e.rainShots = rainShots(e);
    if (want.radio) e.radio.start();
    if (offline) for (let i = 0; i < e.jobs.length; i++) await e.jobs[i];
  };
  return e;
}

/**
 * The sound of Lamplit. Nothing is created until start(), which must be called
 * from a user gesture; before that (and always in capture mode) every call
 * only records what it asks for.
 */
export function createSound({ mix = {}, seed = 1 } = {}) {
  const levels = { master: 0.8, rain: 0.5, room: 0.5, keys: 0, pencil: 0.3, pages: 0.3, radio: 0 };
  for (const k of Object.keys(levels)) if (Number.isFinite(mix[k])) levels[k] = clamp(mix[k], 0, 1);
  const want = { tone: "library", rain: 0, crowd: { typing: 0, writing: 0, reading: 0 }, radio: false };
  const station = { seed: seed >>> 0, index: 0 };
  const pack = SOUND_PACK && !captureMode ? openPack(SOUND_PACK) : null; // nothing is imported until start()
  let ctx = null;
  let eng = null;
  let timer = 0;
  let held = false;
  let gone = false;
  const ahead = () => (document.hidden ? AHEAD.hidden : AHEAD.shown);
  const tick = () => {
    if (eng && ctx.state === "running") eng.schedule(ctx.currentTime + ahead());
  };
  const arm = () => {
    clearInterval(timer);
    timer = setInterval(tick, document.hidden ? 500 : 50);
    tick();
  };
  const onVisible = () => {
    if (!eng) return;
    arm();
    if (!document.hidden && !held && ctx.state === "suspended") ctx.resume().catch(() => {});
  };
  const sound = {
    get started() {
      return !!eng;
    },
    async start() {
      if (captureMode || gone) return;
      if (ctx) {
        held = false;
        if (ctx.state !== "running") await ctx.resume().catch(() => {});
        return;
      }
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return;
      try {
        // iOS: play through the silent switch, like any media
        if (navigator.audioSession) navigator.audioSession.type = "playback";
      } catch {
        // not offered here
      }
      try {
        ctx = new AC({ latencyHint: "playback" });
      } catch {
        ctx = new AC();
      }
      const resumed = ctx.resume().catch(() => {}); // inside the gesture, before any await
      eng = createEngine(ctx, { levels, seed: seed >>> 0, station, pack });
      document.addEventListener("visibilitychange", onVisible);
      await eng.prepare(want);
      arm();
      await resumed;
    },
    setTone(tone) {
      if (!TONES.includes(tone)) return;
      want.tone = tone;
      if (eng) eng.setTone(tone, 2);
    },
    setRain(amount) {
      want.rain = clamp(Number(amount) || 0, 0, 1);
      if (eng) eng.setRain(want.rain);
    },
    setCrowd(crowd = {}) {
      want.crowd = { typing: crowd.typing || 0, writing: crowd.writing || 0, reading: crowd.reading || 0 };
      if (eng && eng.noise) eng.setCrowd(want.crowd);
    },
    set(channel, level) {
      if (!(channel in levels)) return;
      levels[channel] = clamp(Number(level) || 0, 0, 1);
      if (eng) eng.setLevel(channel, levels[channel]);
    },
    levels: () => ({ ...levels }),
    radio: {
      on() {
        want.radio = true;
        if (levels.radio === 0) sound.set("radio", 0.5); // turning the radio on should be heard
        if (eng && eng.noise) eng.radio.start();
      },
      off() {
        want.radio = false;
        if (eng) eng.radio.stop();
      },
      next() {
        if (eng && eng.radio.on) eng.radio.next();
        else station.index++;
      },
      track() {
        const k = eng?.tracks.length && eng.tracks[station.index % eng.tracks.length];
        if (k) return { title: k.title, bpm: k.bpm, key: k.key };
        const p = planOf(station.seed, station.index);
        return { title: p.title, bpm: p.bpm, key: p.key };
      },
      get playing() {
        return !!(eng && eng.radio.on);
      },
    },
    chime(kind) {
      if (!eng || !eng.noise || ctx.state === "closed") return;
      if (ctx.state !== "running" && !held) ctx.resume().catch(() => {});
      eng.chime(kind);
    },
    duck(amount, seconds) {
      if (eng) eng.duck(amount, seconds);
    },
    suspend() {
      held = true;
      if (ctx) ctx.suspend().catch(() => {});
    },
    resume() {
      held = false;
      if (ctx) ctx.resume().catch(() => {});
    },
    dispose() {
      gone = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      if (ctx) ctx.close().catch(() => {});
      ctx = null;
      eng = null;
    },
    // Dev hook: which parts of the pack are in, and how often each recorded sound has played.
    recorded: () => (eng ? { parts: Object.keys(eng.smp), played: { ...eng.played } } : null),
    // Dev hook: render the same graph offline, for checks without ears.
    // opts: { tone, rain, crowd, radio, track, levels, chimes: [[kind, at]], bed, sampleRate, pack }.
    // With bed ("patter" | "rails" | "murmur" | "crackle") it returns that baked loop;
    // pack: false renders the synthesis where there is a pack.
    async renderOffline(seconds = 8, o = {}) {
      if (captureMode || typeof OfflineAudioContext === "undefined") return null;
      const sr = o.sampleRate || 48000;
      const off = new OfflineAudioContext(2, Math.round(seconds * sr), sr);
      const s = (o.seed ?? seed) >>> 0;
      const eo = createEngine(off, { levels: { ...levels, ...o.levels }, seed: s, offline: true, station: { seed: s, index: o.track || 0 }, pack: o.pack === false ? null : pack });
      if (o.bed) return eo.bake(o.bed);
      await eo.prepare({ tone: o.tone || "library", rain: o.rain ?? 0.7, crowd: o.crowd || { typing: 2, writing: 3, reading: 4 }, radio: !!o.radio });
      for (const [kind, at] of o.chimes || []) eo.chime(kind, at);
      // schedule as the live clock would, half a second at a time
      const run = (h) => {
        eo.virtual = h;
        eo.schedule(h + 0.75);
      };
      run(0);
      for (let h = 0.5; h < seconds; h += 0.5)
        if (off.suspend) off.suspend(h).then(() => (run(h), off.resume()));
        else run(h);
      return off.startRendering();
    },
  };
  return sound;
}
