/*! Lamplit 1.2.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// The focus timer: a pure state machine. Every function takes the current
// time in milliseconds and returns a new state, so the page, the tests and a
// tab that slept for an hour all agree on where the timer is.
//
//   let s = createTimer({ focus: 25, rest: 5, long: 15 });
//   s = start(s, now);                 // focus block begins
//   ({ state: s, events } = tick(s, later));
//
// A focus block that runs out becomes a break (a long one after every
// `longEvery` blocks); a break that runs out waits for the next focus block
// unless `autoFocus` is on. Time paused never counts.

export const PHASES = ["idle", "focus", "rest", "long"];
const MINUTE = 60_000;
const clampMinutes = (m, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(m) || 0)));

/**
 * @param {{ focus: number, rest: number, long: number }} preset minutes
 * @param {{ longEvery?: number, autoBreak?: boolean, autoFocus?: boolean }} [options]
 */
export function createTimer(preset, options = {}) {
  return {
    focus: clampMinutes(preset.focus, 1, 360),
    rest: clampMinutes(preset.rest, 1, 60),
    long: clampMinutes(preset.long ?? preset.rest * 3, 1, 90),
    longEvery: clampMinutes(options.longEvery ?? 4, 1, 12),
    autoBreak: options.autoBreak ?? true,
    autoFocus: options.autoFocus ?? false,
    phase: "idle",
    running: false,
    // when the current run began (ms), and time already run in this phase
    since: 0,
    ran: 0,
    // focus blocks finished since the last long break, and in this sitting
    round: 0,
    done: 0,
    // focused milliseconds in this sitting
    focused: 0,
  };
}

/** Length of a phase in ms. */
export function phaseLength(s, phase = s.phase) {
  if (phase === "focus") return s.focus * MINUTE;
  if (phase === "rest") return s.rest * MINUTE;
  if (phase === "long") return s.long * MINUTE;
  return 0;
}

/** Milliseconds run in the current phase. */
export function elapsed(s, now) {
  return s.ran + (s.running ? Math.max(0, now - s.since) : 0);
}

/** Milliseconds left in the current phase (0 when idle). */
export function remaining(s, now) {
  if (s.phase === "idle") return 0;
  return Math.max(0, phaseLength(s) - elapsed(s, now));
}

/** 0..1 through the current phase. */
export function progress(s, now) {
  const len = phaseLength(s);
  return len ? Math.min(1, elapsed(s, now) / len) : 0;
}

/** Begin (or begin again) a focus block now. */
export function start(s, now) {
  return { ...s, phase: "focus", running: true, since: now, ran: 0 };
}

/** Begin a break now; long when it is time for one. */
export function startBreak(s, now, long = s.round >= s.longEvery) {
  return { ...s, phase: long ? "long" : "rest", running: true, since: now, ran: 0, round: long ? 0 : s.round };
}

export function pause(s, now) {
  if (!s.running) return s;
  const add = Math.max(0, now - s.since);
  return { ...s, running: false, ran: s.ran + add, focused: s.focused + (s.phase === "focus" ? add : 0) };
}

export function resume(s, now) {
  if (s.running || s.phase === "idle") return s;
  return { ...s, running: true, since: now };
}

/** Change the lengths. The phase in progress keeps what it has run. */
export function setPreset(s, preset) {
  const next = createTimer(preset, s);
  return { ...s, focus: next.focus, rest: next.rest, long: next.long };
}

/** End the current phase early. A focus block cut short still reports the
 * minutes it ran, and counts as done once it ran a full minute. */
export function skip(s, now) {
  if (s.phase === "idle") return { state: s, events: [] };
  const ran = elapsed(s, now);
  if (s.phase === "focus") {
    const live = s.running ? Math.max(0, now - s.since) : 0;
    const { state, event } = endFocus({ ...s, focused: s.focused + live }, now, ran, ran >= MINUTE);
    return { state, events: [event] };
  }
  const { state, event } = endBreak(s, now, ran);
  return { state, events: [event] };
}

/** Stop: back to idle. Returns the state and what this sitting added up to. */
export function stop(s, now) {
  const paused = pause(s, now);
  return {
    state: { ...paused, phase: "idle", running: false, since: 0, ran: 0 },
    summary: { focused: paused.focused, done: paused.done },
  };
}

function endFocus(s, at, ranMs, counts = true) {
  const round = s.round + (counts ? 1 : 0);
  const base = { ...s, round, done: s.done + (counts ? 1 : 0) };
  const event = { type: "focus-done", at, minutes: Math.round(ranMs / MINUTE) };
  const state = base.autoBreak
    ? startBreak(base, at)
    : { ...base, phase: round >= base.longEvery ? "long" : "rest", running: false, ran: 0, since: at };
  return { state, event };
}

function endBreak(s, at, ranMs) {
  const event = { type: "break-done", at, minutes: Math.round(ranMs / MINUTE) };
  const state = s.autoFocus ? start(s, at) : { ...s, phase: "focus", running: false, ran: 0, since: at };
  return { state, event };
}

/**
 * Bring the timer up to `now`. Returns the new state and the events that
 * happened on the way: { type: "focus-done" | "break-done", at, minutes }.
 * A tab that slept through several phases gets each one, in order.
 */
export function tick(s, now) {
  const events = [];
  let state = s;
  for (let guard = 0; guard < 64 && state.running && state.phase !== "idle"; guard++) {
    const len = phaseLength(state);
    const endAt = state.since + (len - state.ran);
    if (now < endAt) break;
    const out =
      state.phase === "focus"
        ? endFocus({ ...state, focused: state.focused + (len - state.ran) }, endAt, len)
        : endBreak(state, endAt, len);
    events.push(out.event);
    state = out.state;
  }
  return { state, events };
}

/** "24:59", "1:05:00". Rounds up so a timer never shows 0:00 while running. */
export function format(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const two = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

/** Whole minutes for a plate above a head: "34m", "1h 05m". */
export function shortMinutes(ms) {
  const m = Math.max(0, Math.floor(ms / MINUTE));
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}
