/*! Lamplit 1.4.1 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// The render kit every room is drawn with: the renderer, the post chain
// (multisampled scene, bloom on the lamps, one finishing pass that tone maps,
// encodes and adds the vignette and grain), the environment helper rooms use
// for their own reflections, and a few procedural texture tools. Rooms own
// their light, materials and atmosphere; this file only saves boilerplate.

import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { captureMode, reducedMotion, seeded, hashSeed } from "../_shared/stage.js";

const askedQuality = () => {
  const asked = new URLSearchParams(location.search).get("quality");
  return asked === "low" || asked === "high" ? asked : null;
};

/** "high" on laptops and desktops, "low" on phones and small tablets and
 * wherever WebGL has no GPU to draw with (drawsInSoftware). */
export function detectQuality(renderer) {
  const asked = askedQuality();
  if (asked) return asked;
  if (captureMode) return "high";
  if (renderer && drawsInSoftware(renderer)) return "low";
  const coarse = matchMedia("(pointer: coarse)").matches;
  const small = Math.min(screen.width, screen.height) < 820;
  const cores = navigator.hardwareConcurrency || 4;
  return (coarse && small) || cores <= 2 ? "low" : "high";
}

/** Whether this browser draws WebGL on the CPU (SwiftShader, llvmpipe and the
 * like: some virtual machines, remote desktops and headless browsers), where
 * each frame of a room costs seconds at full size. Those get low quality at
 * about a third of a megapixel without multisampling, so the page keeps
 * answering clicks. Never while capturing or when ?quality= picks a tier. */
export function drawsInSoftware(renderer) {
  if (captureMode || askedQuality()) return false;
  try {
    const gl = renderer.getContext();
    let name = String(gl.getParameter(gl.RENDERER) ?? "");
    // Chromium and Safari name the real renderer only through the extension
    // (Firefox already does in RENDERER, and warns when the extension is asked)
    if (/^webkit webgl$/i.test(name)) {
      const debug = gl.getExtension("WEBGL_debug_renderer_info");
      if (debug) name = String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) ?? "");
    }
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}

export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // the post chain multisamples its own target
    alpha: false,
    stencil: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: captureMode,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  // three r186 folds PCFSoft into PCF (soft, with light.shadow.radius)
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return renderer;
}

/** Device pixels per CSS pixel for this size and quality: sharp on a laptop,
 * capped so a 4K screen or a phone never draws more than it can hold, and
 * about a third of a megapixel when WebGL draws in software. */
export function pickPixelRatio(quality, width, height, soft = false) {
  if (captureMode) return 1;
  const dpr = window.devicePixelRatio || 1;
  if (soft) return Math.max(0.35, Math.min(dpr, 1, Math.sqrt(3.2e5 / Math.max(1, width * height))));
  const cap = quality === "high" ? 2 : 1.5;
  const budget = quality === "high" ? 4.2e6 : 1.7e6;
  const fit = Math.sqrt(budget / Math.max(1, width * height));
  return Math.max(0.6, Math.min(dpr, cap, fit));
}

// ------------------------------------------------------------------ pacing
// The hall is meant to stay open for hours on a laptop, so it draws no more
// than it has to: about 60 frames a second however fast the screen is, about
// 30 once a seated visitor has left the page alone for a while, and at fewer
// pixels when the graphics card cannot keep up.

const FULL_FPS = 60;
const REST_FPS = 30;
const REST_AFTER = 20_000; // ms without input before a seated visitor's hall rests

/**
 * The frame cap. tick(dt, canRest) takes each animation frame's time step and
 * returns the step to draw with (the time since the last drawn frame), or 0
 * when this frame is skipped. It draws every n-th frame of the screen's own
 * rhythm, so frames stay evenly spaced (every 2nd at 120 Hz, never 2-3-2-3).
 */
export function createPace() {
  const ring = new Float32Array(30);
  const sorted = new Float32Array(30);
  const medians = [0, 0, 0, 0];
  let filled = 0;
  let windows = 0;
  let refresh = 1 / 60; // seconds between the screen's frames, measured
  let count = 0;
  let held = 0;
  let lastInput = performance.now();
  const pace = {
    /** Seconds between the last two drawn frames, per screen frame. */
    interval: 1 / 60,
    /** What that would be if nothing ran late. */
    expected: 1 / 60,
    /** Seconds since the frame drawn before this one. */
    drawn: 1 / 60,
    /** True while resting at the lower rate. */
    slow: false,
    every: 1,
    get refresh() {
      return refresh;
    },
    wake() {
      lastInput = performance.now();
    },
    tick(dt, canRest) {
      // the screen's rhythm: the shortest of the last few medians, so a few
      // late frames cannot pass for a slower screen
      ring[filled++] = dt;
      if (filled === ring.length) {
        filled = 0;
        sorted.set(ring);
        sorted.sort();
        medians[windows++ % medians.length] = sorted[ring.length >> 1];
        refresh = Math.max(1 / 360, Math.min(...medians.filter((m) => m > 0)));
      }
      pace.slow = canRest && performance.now() - lastInput > REST_AFTER;
      pace.every = Math.max(1, Math.floor(1 / (refresh * (pace.slow ? REST_FPS : FULL_FPS)) + 0.25));
      held += dt;
      if (++count < pace.every) return 0;
      const step = held;
      pace.drawn = step;
      pace.interval = step / count;
      pace.expected = refresh;
      count = 0;
      held = 0;
      return step;
    },
  };
  return pace;
}

// The graphics card's own timer cannot say "too slow": a card that is not
// busy clocks down and fills the frame anyway, so its reading grows as the
// work shrinks (on an M3 Pro the Reading Room read 17 ms a frame at 60 frames a
// second, every frame on time, and 9.5 ms at a 0.68 scale, which it draws in
// 6 ms flat out). A limit on it stepped down to 0.68 for nothing. So only late
// frames step down; a short reading on the timer still says there is room.
const GPU_SHORT = 7.5; // ms: under this there is room for more
const STEP = 0.88;

/**
 * Adaptive resolution. sample() takes one drawn frame's timing and returns
 * true when `scale` (the share of the starting pixel ratio to draw at)
 * changed: small steps down while frames run late, a step back up after a
 * calm spell or a short reading on the graphics card's own timer (where the
 * browser has one), and a longer wait before trying again each time a step
 * up turned out to be too much. When all the way down bought nothing (a
 * browser that holds frames at 30 a second, a busy processor), it goes back
 * to where it was and stops chasing those late frames.
 */
export function createScaler() {
  let n = 0;
  let sum = 0;
  let spent = 0;
  let gn = 0;
  let gsum = 0;
  let skip = 1; // windows to pass over (targets were just rebuilt)
  let calm = 0;
  let wait = 3; // calm windows before a step up without a timer
  let sinceUp = 99;
  let downs = 0;
  let firstMean = 0;
  let firstScale = 1;
  let stuck = false; // late frames that fewer pixels do not cure (a 30 Hz power mode, a busy CPU)
  const scaler = {
    scale: 1,
    floor: 1,
    /** The last window's mean ms on the graphics card, or null without a timer. */
    gpu: null,
    /** After a resize or a new room: let the next window pass. */
    settle() {
      skip = 1;
      n = sum = spent = gn = gsum = 0;
      scaler.scale = Math.max(scaler.floor, scaler.scale);
    },
    /** interval, expected: seconds per screen frame (createPace); drawn:
     * seconds since the frame drawn before this one. */
    sample(interval, expected, drawn, resting, gpuMs) {
      if (scaler.floor >= 1 && scaler.scale >= 1) return false;
      n++;
      sum += interval;
      spent += drawn;
      if (gpuMs !== null) {
        gn++;
        gsum += gpuMs;
      }
      if (n < 45 && spent < 1.5) return false;
      const mean = sum / n;
      const each = spent / n;
      const gpu = gn ? gsum / gn : null;
      n = sum = spent = gn = gsum = 0;
      if (skip > 0) {
        skip--;
        return false;
      }
      scaler.gpu = gpu;
      sinceUp++;
      const late = mean > expected * 1.25 || (!resting && !stuck && each > 1 / 44);
      const before = scaler.scale;
      if (late) {
        calm = 0;
        if (downs === 0) {
          firstMean = mean;
          firstScale = scaler.scale;
        } else if (scaler.scale <= scaler.floor && mean > firstMean * 0.9) {
          // all the way down bought nothing: pixels are not what is slow
          // (frames land on the screen's beat, so a gain can show late)
          stuck = true;
          downs = 0;
          scaler.scale = firstScale;
        }
        if (!stuck || mean > expected * 1.25) {
          if (sinceUp <= 2) wait = Math.min(wait * 2, 256);
          downs++;
          scaler.scale = Math.max(scaler.floor, scaler.scale * STEP);
        }
      } else {
        calm++;
        downs = 0;
        const room = calm >= wait || (gpu !== null && gpu < GPU_SHORT && calm >= 2);
        if (room && scaler.scale < 1) {
          scaler.scale = Math.min(1, scaler.scale / STEP);
          calm = 0;
          sinceUp = 0;
        }
      }
      if (scaler.scale === before) return false;
      skip = 1;
      return true;
    },
  };
  return scaler;
}

/** Milliseconds the graphics card spent on a frame, where the browser can
 * tell (EXT_disjoint_timer_query_webgl2). One query at a time, read a few
 * frames later; any trouble turns it off for good. */
function createGpuTimer(renderer) {
  const off = { begin() {}, end() {}, take: () => null };
  if (captureMode) return off;
  let gl;
  let ext;
  try {
    gl = renderer.getContext();
    ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  } catch {
    return off;
  }
  if (!ext || !gl.createQuery) return off;
  let pending = null;
  let active = null;
  let age = 0;
  let ms = null;
  let dead = false;
  const guard = (fn) => () => {
    if (dead) return;
    try {
      fn();
    } catch {
      dead = true;
      ms = null;
    }
  };
  return {
    begin: guard(() => {
      if (pending) {
        if (gl.getQueryParameter(pending, gl.QUERY_RESULT_AVAILABLE)) {
          const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
          const ns = gl.getQueryParameter(pending, gl.QUERY_RESULT);
          if (!disjoint && ns > 0) ms = ns / 1e6;
        } else if (++age < 90) return;
        gl.deleteQuery(pending);
        pending = null;
      }
      age = 0;
      active = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, active);
    }),
    end: guard(() => {
      if (!active) return;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      pending = active;
      active = null;
    }),
    /** The newest reading, once. */
    take() {
      const v = dead ? null : ms;
      ms = null;
      return v;
    },
  };
}

// True unless a channel is NaN or infinite. Tested on the exponent bits,
// which a fast-math GPU compiler cannot fold away the way it can isnan().
const FINITE = /* glsl */ `
  bool finite4(vec4 c) {
    uvec4 e = floatBitsToUint(c) & 0x7f800000u;
    return all(notEqual(e, uvec4(0x7f800000u)));
  }
`;

// The glow's bright pass. A NaN or infinite pixel in the scene (a GPU's
// pow() of a number a hair below zero, say) would run through every blur
// level and come out as a black block over much of the screen, so the glow
// leaves such a pixel out. Otherwise three's LuminosityHighPassShader.
const SAFE_HIGH_PASS = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec3 defaultColor;
  uniform float defaultOpacity;
  uniform float luminosityThreshold;
  uniform float smoothWidth;
  varying vec2 vUv;
  ${FINITE}
  void main() {
    vec4 texel = texture2D(tDiffuse, vUv);
    if (!finite4(texel)) texel = vec4(0.0);
    float v = luminance(texel.xyz);
    vec4 outputColor = vec4(defaultColor.rgb, defaultOpacity);
    float alpha = smoothstep(luminosityThreshold, luminosityThreshold + smoothWidth, v);
    gl_FragColor = mix(outputColor, texel, alpha);
  }
`;

// Tone map, encode, then work in display values: a vignette the room asks
// for, grain that changes every frame of the clock, and a little warmth.
const FinishShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.28 },
    uGrain: { value: 0.025 },
    uWarmth: { value: 0 },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignette, uGrain, uWarmth, uTime;
    uniform vec2 uRes;
    varying vec2 vUv;
    ${FINITE}
    float hash(vec2 p) {
      p = fract(p * vec2(443.897, 441.423));
      p += dot(p, p.yx + 19.19);
      return fract((p.x + p.y) * p.x);
    }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      if (!finite4(c)) c = vec4(0.0, 0.0, 0.0, 1.0);
      // warmth in linear light: a nudge of red up and blue down (or back)
      c.rgb *= vec3(1.0 + 0.045 * uWarmth, 1.0 + 0.008 * uWarmth, 1.0 - 0.06 * uWarmth);
      gl_FragColor = vec4(c.rgb, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      vec2 d = vUv - 0.5;
      d.x *= uRes.x / uRes.y;
      float v = smoothstep(0.95, 0.25, length(d));
      gl_FragColor.rgb *= mix(1.0 - uVignette, 1.0, v);
      float g = hash(vUv * uRes + fract(uTime * 7.13) * 97.0) - 0.5;
      gl_FragColor.rgb += g * uGrain;
    }
  `,
};

/**
 * The post chain. render() draws the scene through it; setLook() takes a
 * room's look; setSize() follows the canvas.
 */
export function createPost(renderer, quality, soft = false) {
  const fullSamples = soft ? 0 : quality === "high" ? 4 : 2;
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: fullSamples,
  });
  const timer = createGpuTimer(renderer);
  const composer = new EffectComposer(renderer, target);
  const scenePass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.55, 0.9);
  bloom.materialHighPassFilter.fragmentShader = SAFE_HIGH_PASS;
  if (quality === "low") {
    // half the bloom chain's resolution on phones: the glow is soft anyway
    const size = bloom.setSize.bind(bloom);
    bloom.setSize = (w, h) => size(Math.ceil(w / 2), Math.ceil(h / 2));
  }
  const finish = new ShaderPass(FinishShader);
  finish.material.toneMapped = true;
  composer.addPass(scenePass);
  composer.addPass(bloom);
  composer.addPass(finish);
  return {
    composer,
    bloom,
    finish,
    setScene(scene, camera) {
      scenePass.scene = scene;
      scenePass.camera = camera;
    },
    setLook(look = {}) {
      renderer.toneMapping = look.toneMapping ?? THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = look.exposure ?? 1;
      const b = look.bloom ?? {};
      bloom.strength = b.strength ?? 0.5;
      bloom.radius = b.radius ?? 0.55;
      bloom.threshold = b.threshold ?? 0.9;
      const g = look.grade ?? {};
      finish.uniforms.uVignette.value = g.vignette ?? 0.28;
      finish.uniforms.uGrain.value = reducedMotion ? 0 : (g.grain ?? 0.025);
      finish.uniforms.uWarmth.value = g.warmth ?? 0;
      finish.material.needsUpdate = true;
    },
    /** `ratio` is what to draw at now; `full` is the ratio before adaptive
     * resolution lowered it (it picks the multisampling, which must not flip
     * as the resolution steps). */
    setSize(width, height, ratio, full = ratio) {
      // Past 3 megapixels at 1.5 device pixels or more per CSS pixel, the
      // pixels are small enough that 2 samples smooth an edge as well as 4 do
      // at ratio 1, and the multisampled half-float target is the biggest
      // thing the graphics card fills each frame.
      const dense = !captureMode && full >= 1.5 && width * height * full * full > 3e6;
      const samples = dense ? Math.min(2, fullSamples) : fullSamples;
      for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
        if (rt.samples === samples) continue;
        rt.samples = samples;
        rt.dispose();
      }
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      composer.setPixelRatio(ratio);
      composer.setSize(width, height);
      finish.uniforms.uRes.value.set(width * ratio, height * ratio);
    },
    render(t) {
      finish.uniforms.uTime.value = t;
      timer.begin();
      composer.render();
      timer.end();
    },
    /** Milliseconds the graphics card spent on a recent frame, or null. */
    gpuTime: () => timer.take(),
    /**
     * Compile a scene's programs for the buffer the scene pass draws into,
     * without blocking where the browser compiles in parallel. That buffer
     * is linear and not tone-mapped, and both are part of a program, so
     * compiling for the screen built a version of every material that no
     * frame draws, and the first frame then built the real ones all at once
     * with the page frozen (an M3 Pro: 43 programs and a 165-234 ms first
     * frame for the Reading Room, against 23 and 15-19 ms this way).
     */
    compile(scene, camera) {
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(composer.renderTarget1);
      try {
        return renderer.compileAsync(scene, camera);
      } finally {
        renderer.setRenderTarget(before);
      }
    },
  };
}

// ---------------------------------------------------------------- textures

/** Value noise and fBm for canvas painters (deterministic per seed). */
export function makeNoise(seed = 1) {
  const rng = seeded(seed);
  const size = 256;
  const perm = new Uint16Array(size * 2);
  const grad = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    perm[i] = i;
    grad[i] = rng();
  }
  for (let i = size - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  for (let i = 0; i < size; i++) perm[i + size] = perm[i];
  const fade = (t) => t * t * (3 - 2 * t);
  const at = (x, y) => grad[perm[(perm[x & 255] + y) & 255]];
  /** 2D value noise in 0..1. Periodic over `wrap` cells when given. */
  const noise = (x, y, wrap = 256) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const x0 = ((xi % wrap) + wrap) % wrap;
    const y0 = ((yi % wrap) + wrap) % wrap;
    const x1 = (x0 + 1) % wrap;
    const y1 = (y0 + 1) % wrap;
    const u = fade(xf);
    const v = fade(yf);
    const a = at(x0, y0) * (1 - u) + at(x1, y0) * u;
    const b = at(x0, y1) * (1 - u) + at(x1, y1) * u;
    return a * (1 - v) + b * v;
  };
  /** Fractal sum of `octaves` layers, 0..1. */
  const fbm = (x, y, octaves = 4, wrap = 256) => {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let f = 1;
    for (let o = 0; o < octaves; o++) {
      sum += noise(x * f, y * f, wrap * f) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  };
  return { noise, fbm, rng };
}

/**
 * A texture painted on a canvas. `draw(ctx, w, h)` paints it once.
 * opts: { srgb = true, repeat = [1, 1], anisotropy = 8 }
 */
export function canvasTexture(renderer, width, height, draw, opts = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  const [rx, ry] = opts.repeat ?? [1, 1];
  texture.repeat.set(rx, ry);
  texture.anisotropy = Math.min(opts.anisotropy ?? 8, renderer.capabilities.getMaxAnisotropy());
  texture.needsUpdate = true;
  return texture;
}

/** Pixels of a canvas from a per-pixel function (r, g, b in 0..255). */
export function paintPixels(ctx, width, height, fn) {
  const image = ctx.createImageData(width, height);
  const data = image.data;
  const out = [0, 0, 0];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      fn(x, y, out);
      const i = (y * width + x) * 4;
      data[i] = out[0];
      data[i + 1] = out[1];
      data[i + 2] = out[2];
      data[i + 3] = 255;
    }
  ctx.putImageData(image, 0, 0);
}

/** A room's own reflections: PMREM from a small scene lit like the room. */
export function envFromScene(renderer, scene, sigma = 0.04) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, sigma);
  pmrem.dispose();
  return target.texture;
}

/** The kit a room's buildRoom() receives. */
export function makeKit(renderer, quality) {
  return {
    THREE,
    renderer,
    quality,
    capture: captureMode,
    reduced: reducedMotion,
    rng: (seed) => seeded(typeof seed === "string" ? hashSeed(seed) : seed),
    hashSeed,
    noise: makeNoise,
    canvasTexture: (w, h, draw, opts) => canvasTexture(renderer, w, h, draw, opts),
    paintPixels,
    envFromScene: (scene, sigma) => envFromScene(renderer, scene, sigma),
  };
}
