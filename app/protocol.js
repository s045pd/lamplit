/*! Lamplit 1.4.1 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// What a figure looks like, as small integers: the same numbers go over the
// wire, sit in a socket's attachment on the server and pick the figure's
// colours and shapes in people.js. Pure, shared by the page and the server.
//
// Below the looks: the live protocol between the page (net.js) and the room
// server (hub.js, inside worker.mjs or serve.mjs), with every limit and the
// checks each message from a page passes before the room acts on it.

import CONFIG from "./config.js";
import { cleanName, generatedName, validCountry } from "./names.js";

/** How many choices each part of a look has. people.js draws exactly these. */
export const LOOK_RANGES = Object.freeze({
  skin: 6, // skin tones, light to deep
  hair: 8, // styles: short, crop, bob, long, bun, curls, side part, beanie
  hairColor: 8,
  top: 4, // hoodie, jumper, cardigan, shirt
  topColor: 10,
  extra: 5, // none, glasses, headphones, scarf, round glasses + scarf
});

export const LOOK_KEYS = Object.keys(LOOK_RANGES);

/** A random look from an rng (stage.js `seeded`). */
export function randomLook(rng) {
  const look = {};
  for (const key of LOOK_KEYS) look[key] = Math.floor(rng() * LOOK_RANGES[key]) % LOOK_RANGES[key];
  return look;
}

/** A look from untrusted input, or null when any part is out of range. */
export function cleanLook(input) {
  if (!input || typeof input !== "object") return null;
  const look = {};
  for (const key of LOOK_KEYS) {
    const v = input[key];
    if (!Number.isInteger(v) || v < 0 || v >= LOOK_RANGES[key]) return null;
    look[key] = v;
  }
  return look;
}

// ------------------------------------------------------------ live protocol
//
// Frames are JSON text, one message each, its type in `t`. Times are
// milliseconds on the server's clock (net.js learns the offset).
//
// Page -> room
//   hi    { profile: { name, look, flag, subject }, seat?, token? }
//         Sit down, or change your profile once seated. flag: null, "auto"
//         (the country the server sees, shown only because you chose it) or a
//         two-letter code. seat: the desk you would like (any free one
//         otherwise). token: the rejoin token from `room`, to get your desk
//         back after a dropped connection.
//   state { state: "focus" | "break" | "away", since, plan }
//         since: when this state began (clamped to the last 6 hours);
//         plan: minutes planned for this block (the focus length), 1-360.
//   done  { minutes }    finished a focus block (capped by what the room saw)
//   cheer { to, kind }   kind: an id from config.cheers
//   seat  { seat }       move to a free desk
//   bye   {}             leave now, with no grace period
//   x     { p, d }       for the server plugin `p` (plugins.server.mjs); d is
//                        any small JSON. hi may carry x: { [plugin]: data } too.
//   "ping"               plain text every 30 s; the room answers "pong"
//
// Room -> page
//   room  { now, you, token, kind, cap, people }  on connect (you and token
//         null) and again after a hi that sat you down or brought you back
//   join  { person }     someone sat down, came back or changed their profile;
//                        an id you already have is updated in place
//   leave { id }   state { id, state, since, plan }   done { id, minutes }
//   cheer { from, to, kind }   seat { id, seat }   err { code, message }
//   x     { p, d, from? }      from the server plugin `p`; `room` may carry
//                              x: { [plugin]: what it says about this room }
//
// person = { id, seat, name, look, flag, subject, state, since, plan }

export const PROTOCOL = 1;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const LIMITS = Object.freeze({
  frameBytes: 2048, // a page's frame, UTF-8 bytes; bigger closes the socket (1009)
  burst: 20, // messages a connection may send in a burst...
  refillMs: 500, // ...refilled one every half second: 20 per 10 s
  cheerGapMs: 8000, // one cheer per sender every 8 s
  cheersPerMinute: 3, // and at most 3 a minute to any one person
  sinceBackMs: 6 * HOUR, // a state can claim to have begun at most this long ago
  planMin: CONFIG.limits.focusMin,
  planMax: CONFIG.limits.focusMax,
  doneSlackMs: 2 * MINUTE, // `done` may claim this much more than the room saw
  graceMs: 30_000, // a dropped sitter keeps the desk (shown away) this long
  watchers: 200, // sockets in a room that hold no seat
  pingMs: 30_000, // the page pings this often...
  silentMs: 120_000, // ...and a socket silent this long is closed
  reportDelayMs: 2000, // a room tells the lobby about a change this soon
  heartbeatMs: 90_000, // and every 90 s while anyone is in it
  staleMs: 120_000, // the lobby forgets a room it has not heard from in 2 min
  holdMs: 20_000, // a desk the lobby just handed out counts as taken this long
  privateIdleMs: 12 * HOUR, // an empty private room is forgotten after this
  shards: 999, // public rooms of one kind: library-1 ... library-999
});

/** Error codes and what the page can show for each. */
export const ERRORS = Object.freeze({
  full: "Every desk in this room is taken.",
  ticket: "Sign in to sit down. You can still look around.",
  busy: "The study hall is as busy as it can be today. Try again later.",
  rate: "That was a lot at once. Slow down a little.",
  bad: "The room could not read that.",
  origin: "This page is not allowed to use these rooms.",
  closed: "This room is closed.",
  removed: "The host removed you from this room.",
  pin: "This room needs a PIN.",
  locked: "The host has locked this room.",
});

export const STATES = Object.freeze(["focus", "break", "away"]);
export const CHEER_KINDS = Object.freeze(CONFIG.cheers.map((c) => c.id));
/** Desks per kind of room, from config.js. */
export const SEATS = Object.freeze(Object.fromEntries(CONFIG.rooms.map((r) => [r.id, r.seats])));
export const DEFAULT_PLAN = CONFIG.presets[0].focus;

// Codes people read aloud or type: no 0/O, 1/I/L.
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ID_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
const PRIVATE_ID = /^p-[A-HJ-NP-Z2-9]{6}$/;
const PUBLIC_ID = /^([a-z]{1,24})-([1-9][0-9]{0,2})$/;
export const PERSON_ID = /^[a-km-np-z2-9]{8}$/;
export const TOKEN = /^[A-Za-z0-9_-]{22,64}$/;
export const PLUGIN_ID = /^[a-z][a-z0-9-]{0,23}$/;

export const validKind = (kind) => (typeof kind === "string" && Object.hasOwn(SEATS, kind) ? kind : null);

/** A private room code from at least 6 random bytes, e.g. "p-K7Q2MX". */
export function privateCode(bytes) {
  return `p-${Array.from(bytes.slice(0, 6), (b) => CODE_ALPHABET[b & 31]).join("")}`;
}

/**
 * What a room id names: { id, private: false, kind, shard } for a public
 * room ("library-2"), { id, private: true, kind: null, shard: 0 } for a
 * private code ("p-K7Q2MX"), or null.
 */
export function parseRoom(id) {
  if (typeof id !== "string") return null;
  if (PRIVATE_ID.test(id)) return { id, private: true, kind: null, shard: 0 };
  const m = PUBLIC_ID.exec(id);
  if (!m || !validKind(m[1]) || Number(m[2]) > LIMITS.shards) return null;
  return { id, private: false, kind: m[1], shard: Number(m[2]) };
}

/** When a state began, as the server keeps it: a number in [now - 6 h, now]. */
export function clampSince(since, now) {
  if (!Number.isFinite(since)) return now;
  return Math.min(now, Math.max(now - LIMITS.sinceBackMs, Math.round(since)));
}

/** Minutes planned for a block, 1-360, or null when it is not a number. */
export function cleanPlan(plan) {
  if (!Number.isFinite(plan)) return null;
  return Math.min(LIMITS.planMax, Math.max(LIMITS.planMin, Math.round(plan)));
}

/** The flag a person shows: "auto" takes the server's country, a code must be real. */
export function cleanFlag(flag, country) {
  if (flag === "auto") return validCountry(country);
  return typeof flag === "string" ? validCountry(flag) : null;
}

/** A subject index; anything else becomes the last one ("Something else"). */
export function cleanSubject(subject) {
  const n = CONFIG.subjects.length;
  return Number.isInteger(subject) && subject >= 0 && subject < n ? subject : n - 1;
}

/**
 * A profile from untrusted input. A name that cannot be shown becomes a
 * generated one and a look out of range a random one, both from `rng`.
 */
export function cleanProfile(input, { rng, country = null }) {
  const p = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  return {
    name: cleanName(p.name) ?? generatedName(rng),
    look: cleanLook(p.look) ?? randomLook(rng),
    flag: cleanFlag(p.flag, country),
    subject: cleanSubject(p.subject),
  };
}

/** The part of a person everyone in the room sees. */
export function publicPerson(p) {
  const { id, seat, name, look, flag, subject, state, since, plan } = p;
  return { id, seat, name, look, flag, subject, state, since, plan };
}

/** UTF-8 length of a string, without allocating for short ones. */
export function utf8Length(text) {
  if (text.length * 3 <= LIMITS.frameBytes) return text.length; // small enough either way
  return new TextEncoder().encode(text).length;
}

const bad = (message) => ({ error: "bad", message });
const isInt = (v) => Number.isInteger(v) && v >= 0;
const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Read one frame from a page: { msg } with only the known, well-typed fields,
 * or { error: "bad", message }. Names, looks and ranges that depend on the
 * room are cleaned by the room itself (hub.js).
 */
export function readClient(text) {
  if (typeof text !== "string") return bad("Frames must be text.");
  if (utf8Length(text) > LIMITS.frameBytes) return bad("That message is too long.");
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return bad("Frames must be JSON.");
  }
  if (!isPlain(data)) return bad("Frames must be JSON objects.");
  switch (data.t) {
    case "hi": {
      if (data.profile != null && !isPlain(data.profile)) return bad("profile must be an object.");
      const msg = { t: "hi", profile: data.profile ?? {} };
      if (data.seat != null) {
        if (!isInt(data.seat) || data.seat > 999) return bad("seat must be a desk number.");
        msg.seat = data.seat;
      }
      if (data.token != null) {
        if (typeof data.token !== "string" || !TOKEN.test(data.token)) return bad("That rejoin token is not one of ours.");
        msg.token = data.token;
      }
      if (data.x != null) {
        if (!isPlain(data.x)) return bad("x must be an object.");
        msg.x = data.x;
      }
      return { msg };
    }
    case "state": {
      if (!STATES.includes(data.state)) return bad("state must be focus, break or away.");
      if (data.since != null && !Number.isFinite(data.since)) return bad("since must be a time in ms.");
      if (data.plan != null && !Number.isFinite(data.plan)) return bad("plan must be minutes.");
      return { msg: { t: "state", state: data.state, since: data.since ?? null, plan: data.plan ?? null } };
    }
    case "done":
      if (!Number.isFinite(data.minutes) || data.minutes < 0) return bad("minutes must be a number.");
      return { msg: { t: "done", minutes: data.minutes } };
    case "cheer":
      if (typeof data.to !== "string" || !PERSON_ID.test(data.to)) return bad("Cheer whom?");
      if (!CHEER_KINDS.includes(data.kind)) return bad("Not a cheer this room knows.");
      return { msg: { t: "cheer", to: data.to, kind: data.kind } };
    case "seat":
      if (!isInt(data.seat) || data.seat > 999) return bad("seat must be a desk number.");
      return { msg: { t: "seat", seat: data.seat } };
    case "bye":
      return { msg: { t: "bye" } };
    case "x":
      if (typeof data.p !== "string" || !PLUGIN_ID.test(data.p)) return bad("Which plugin?");
      return { msg: { t: "x", p: data.p, d: data.d ?? null } };
    default:
      return bad("Unknown message.");
  }
}
