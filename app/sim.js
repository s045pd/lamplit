/*! Lamplit 1.2.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// The simulated room the sample build shows: who sits where, what they look
// like, where they are from, how long they have been at it, and a quiet
// stream of things that happen (someone finishes a block and stretches,
// someone comes back from a break, a cheer, someone packs up and another
// person takes the seat). Everything is a function of the seed and the stage
// clock, so the poster and the film are the same every time. The page labels
// this room as simulated; live rooms never use this file.

import { seeded, hashSeed } from "../_shared/stage.js";
import { generatedName, SAMPLE_COUNTRIES } from "./names.js";
import { randomLook } from "./protocol.js";

const MINUTE = 60_000;
const PLANS = [25, 25, 50, 50, 50, 90];

function shuffled(n, rng) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function makePerson(rng, id, seat, config, nowMs, fresh) {
  const plan = PLANS[Math.floor(rng() * PLANS.length) % PLANS.length];
  const onBreak = !fresh && rng() < 0.16;
  const into = fresh ? 0 : onBreak ? 1 + rng() * 6 : 2 + rng() * (plan - 3);
  const away = rng() < 0.22;
  return {
    id,
    seat,
    name: generatedName(rng),
    look: randomLook(rng),
    flag: away ? null : SAMPLE_COUNTRIES[Math.floor(rng() * SAMPLE_COUNTRIES.length) % SAMPLE_COUNTRIES.length],
    subject: Math.floor(rng() * config.subjects.length) % config.subjects.length,
    state: onBreak ? "break" : "focus",
    since: nowMs - Math.round(into * MINUTE),
    plan,
    me: false,
    sample: true,
  };
}

/**
 * A simulated room. `epochMs` is the wall-clock time that stage time 0 stands
 * for (a fixed evening in captures, the page's load time otherwise).
 *   const room = createSample(CONFIG, "library", 24, epoch);
 *   room.people            // the people at t = 0
 *   room.advance(t)        // events since the last call, people updated
 * `reserved` keeps seats free (the visitor's own).
 */
export function createSample(config, roomId, seatCount, epochMs, reserved = new Set()) {
  const rng = seeded(hashSeed(`${config.sample.seed}:${roomId}`));
  const fill = Math.min(seatCount - 2, config.sample.fill[roomId] ?? Math.round(seatCount * 0.6));
  const order = shuffled(seatCount, rng).filter((s) => !reserved.has(s));
  const people = new Map();
  let serial = 0;
  for (const seat of order.slice(0, fill)) {
    const id = `s${serial++}`;
    people.set(id, makePerson(rng, id, seat, config, epochMs, false));
  }
  const beat = Math.max(2, config.sample.beat ?? 9);
  let applied = 0; // events applied so far (event k happens at (k + 0.6) * beat)

  const freeSeats = () => {
    const taken = new Set([...people.values()].map((p) => p.seat));
    return order.filter((s) => !taken.has(s) && !reserved.has(s));
  };

  /** The k-th event, chosen from its own seeded draw. */
  function event(k) {
    const r = seeded(hashSeed(`${config.sample.seed}:${roomId}:${k}`));
    const t = (k + 0.6) * beat + r() * beat * 0.3;
    const now = epochMs + t * 1000;
    const list = [...people.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
    const focusing = list.filter((p) => p.state === "focus");
    const resting = list.filter((p) => p.state === "break");
    const kind = k % 5 === 4 ? "swap" : k % 3 === 1 && resting.length ? "resume" : k % 4 === 2 ? "cheer" : "done";
    if (kind === "done" && focusing.length) {
      // the one furthest into their block finishes
      const p = focusing.reduce((a, b) => (now - a.since) / a.plan > (now - b.since) / b.plan ? a : b);
      const minutes = Math.max(1, Math.round((now - p.since) / MINUTE));
      p.state = "break";
      p.since = now;
      return { t, kind: "done", id: p.id, minutes };
    }
    if (kind === "resume" && resting.length) {
      const p = resting[Math.floor(r() * resting.length) % resting.length];
      p.state = "focus";
      p.since = now;
      return { t, kind: "resume", id: p.id };
    }
    if (kind === "cheer" && list.length > 1) {
      const from = list[Math.floor(r() * list.length) % list.length];
      const others = list.filter((p) => p !== from);
      const to = others[Math.floor(r() * others.length) % others.length];
      const cheer = config.cheers[Math.floor(r() * config.cheers.length) % config.cheers.length].id;
      return { t, kind: "cheer", id: to.id, from: from.id, cheer };
    }
    if (kind === "swap" && list.length) {
      // someone packs up; a new person takes a free seat
      const leaving = list[Math.floor(r() * list.length) % list.length];
      people.delete(leaving.id);
      const free = freeSeats();
      const seat = free.length ? free[Math.floor(r() * free.length) % free.length] : leaving.seat;
      const id = `s${serial++}`;
      const fresh = makePerson(r, id, seat, config, now, true);
      people.set(id, fresh);
      return { t, kind: "swap", id: leaving.id, arrive: fresh };
    }
    return { t, kind: "none" };
  }

  return {
    get people() {
      return [...people.values()];
    },
    /** Apply every event up to stage time t. Returns them in order. */
    advance(t) {
      const out = [];
      for (let guard = 0; guard < 500; guard++) {
        // event k fires no earlier than (k + 0.6) * beat
        if ((applied + 0.6) * beat > t) break;
        const r = seeded(hashSeed(`${config.sample.seed}:${roomId}:${applied}`));
        const at = (applied + 0.6) * beat + r() * beat * 0.3;
        if (at > t) break;
        const e = event(applied++);
        if (e.kind !== "none") out.push(e);
      }
      return out;
    },
    /** Keep a seat out of the simulation (the visitor sat down there). */
    reserve(seat) {
      reserved.add(seat);
      for (const p of people.values())
        if (p.seat === seat) {
          const free = freeSeats();
          if (free.length) p.seat = free[0];
          else people.delete(p.id);
        }
    },
  };
}

/** A fixed evening for captures: 26 November 2026, 19:30 UTC. */
export const SAMPLE_EPOCH = Date.UTC(2026, 10, 26, 19, 30);
