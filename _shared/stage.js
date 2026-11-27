/*! Lamplit 1.1.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// SkillBay demo stage runtime, version 1. MIT License.
//
// One small clock shared by every public demo so that people get a smooth
// interactive page while the release pipeline gets exact, repeatable frames.
//
// - Interactive mode drives frame callbacks from requestAnimationFrame and
//   pauses while the tab is hidden.
// - prefers-reduced-motion renders one composed still frame instead of a loop.
// - Capture mode (?capture=1) never free-runs. The renderer calls
//   window.__SKILLBAY__.seek(t) with increasing times and screenshots each
//   painted frame, so posters and MP4s are deterministic.

const params = new URLSearchParams(location.search);

/** True when the release renderer is driving the page frame by frame. */
export const captureMode = params.has("capture");

/** True when the visitor asked for reduced motion (ignored while capturing). */
export const reducedMotion =
  !captureMode && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Seeded PRNG (mulberry32). Use instead of Math.random for repeatable art. */
export function seeded(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash a string to a 32-bit seed, e.g. seeded(hashSeed(title)). */
export function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Device pixel ratio capped for performance; exactly 1 while capturing. */
export function pixelRatio(max = 2) {
  return captureMode ? 1 : Math.min(max, window.devicePixelRatio || 1);
}

/** Size a canvas backing store to its CSS box. Returns the new size. */
export function fitCanvas(canvas, max = 2) {
  const dpr = pixelRatio(max);
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width * dpr));
  const height = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return { width, height, dpr, cssWidth: rect.width, cssHeight: rect.height };
}

const nextPaint = () =>
  new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );

/**
 * Create the page clock.
 * @param {object} options
 * @param {number} options.duration Loop or film length in seconds.
 * @param {boolean} [options.loop] Wrap time after duration (interactive mode).
 * @param {number} [options.still] Time used for reduced motion and posters.
 * @param {(t:number, dt:number) => void} [options.onFrame] Frame callback.
 */
export function createStage({
  duration = 10,
  loop = true,
  still = duration * 0.4,
  onFrame,
} = {}) {
  const callbacks = onFrame ? [onFrame] : [];
  let time = 0;
  let last = null;
  let raf = 0;
  let playing = false;
  let speed = 1;
  let wanted = false;
  let resolveReady;
  const ready = new Promise((resolve) => (resolveReady = resolve));

  const draw = (t, dt) => {
    for (const callback of callbacks) callback(t, dt);
  };
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000) * speed;
    last = now;
    time += dt;
    if (loop && duration > 0) time %= duration;
    else if (duration > 0 && time > duration) time = duration;
    draw(time, dt);
  };
  const run = () => {
    if (playing || captureMode || reducedMotion || document.hidden) return;
    playing = true;
    last = null;
    raf = requestAnimationFrame(tick);
  };
  const halt = () => {
    playing = false;
    cancelAnimationFrame(raf);
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) halt();
    else if (wanted) run();
  });

  const stage = {
    duration,
    captureMode,
    reducedMotion,
    ready,
    get time() {
      return time;
    },
    get playing() {
      return playing;
    },
    /** Register another frame callback. */
    onFrame(callback) {
      callbacks.push(callback);
    },
    /** Start the interactive loop (no-op while capturing or reduced). */
    play() {
      wanted = true;
      if (reducedMotion && !captureMode) {
        time = still;
        draw(time, 0);
      }
      run();
    },
    pause() {
      wanted = false;
      halt();
    },
    /** Playback rate for interactive mode, e.g. 0.5 for slow motion. */
    setSpeed(value) {
      speed = Math.max(0, Number(value) || 0);
    },
    /** Jump to a time and draw it immediately (scrubbers, restart buttons). */
    seek(t) {
      time = Math.max(0, Math.min(duration || t, t));
      draw(time, 0);
    },
    /** Redraw the current time, e.g. after an input change while paused. */
    render() {
      draw(time, 0);
    },
    /** Call once fonts, textures and the first frame are ready. */
    markReady() {
      resolveReady();
    },
  };

  // CSS animations and transitions run on the document timeline, not on this
  // clock. While capturing, pin each one to the capture time it appeared at:
  // anything present at the first seek started at t = 0, anything created by a
  // later frame (a class toggle, a transition) started at that frame's time.
  let captured = 0;
  let seeks = 0;
  const born = new WeakMap();
  window.__SKILLBAY__ = {
    version: 1,
    duration,
    still,
    ready,
    /** Render exactly time t (seconds) and resolve after it is painted. */
    async seek(t) {
      const dt = Math.max(0, t - captured);
      captured = t;
      time = t;
      draw(t, dt);
      const first = seeks++ === 0;
      for (const animation of document.getAnimations()) {
        if (!born.has(animation)) born.set(animation, first ? 0 : t);
        animation.pause();
        animation.currentTime = Math.max(0, (t - born.get(animation)) * 1000);
      }
      await nextPaint();
    },
  };
  return stage;
}

/** Resolve when web fonts used by the page have loaded (bounded wait). */
export function fontsReady(timeout = 4000) {
  return Promise.race([
    document.fonts ? document.fonts.ready : Promise.resolve(),
    new Promise((resolve) => setTimeout(resolve, timeout)),
  ]);
}
