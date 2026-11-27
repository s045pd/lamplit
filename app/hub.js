/*! Lamplit 1.0.1 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// hub.js - the room server's logic, shared by the Cloudflare Worker
// (worker.mjs) and the Node host (serve.mjs): one Hub per room, the Lobby
// that knows which rooms have free desks, room tickets, origin checks and the
// page's Content-Security-Policy. It does no I/O of its own. A transport hands
// it sockets and lends it a clock, secure random ids, storage and a wake-up
// call, so what works on your machine works on Cloudflare, and the tests run
// the same code.
//
// Transport (what a host supplies to a Hub):
//   send(conn, text)        write one text frame
//   close(conn, code, why)  close a connection
//   conns()                 [{ conn, info, last }]: every open connection, the
//                           info bind() gave it (null before) and when it was
//                           last heard from (ms)
//   bind(conn, info)        keep a connection's info: small JSON, the socket
//                           attachment that survives hibernation on Cloudflare
//   info(conn)              optional: that info, read from the connection itself
//                           (Cloudflare may stop listing a socket once it closes)
//   save(state)             persist { away, openUntil, live } (may be async)
//   wipe()                  forget this room (an expired private room)
//   wake(at)                call tick() at or before `at` (ms); a host may call
//                           it early, tick() only does what is due
//   now()                   the clock, ms
//   fresh()                 { id, token, seed } from a secure random source
//   report(summary)         optional: tell the lobby
//                           { room, kind, cap, count, countries, private }
//   sat()                   optional: a new person sat down (the daily cap)
//
// A connection (conn) is any object the host uses for a socket. Its info: { sit, pl, cc, at } where sit is what it may do
// ("ok", "watch", "ticket": needs a ticket, "busy": the day's cap is reached),
// pl the ticket's player id, cc the country the host saw. A seated one adds
// p (the person), tok (rejoin token), ff (since when this focus is counted),
// fa (focus ms seen before that, not yet counted done), fe (when focus last
// ended), dn (1: this block is counted done), lc (last cheer sent) and ci
// (cheers received in the last minute).

import {
  LIMITS,
  ERRORS,
  SEATS,
  DEFAULT_PLAN,
  ID_ALPHABET,
  readClient,
  cleanProfile,
  publicPerson,
  clampSince,
  cleanPlan,
  parseRoom,
  validKind,
  utf8Length,
} from "./protocol.js";
import { validCountry } from "./names.js";

/** A small seeded generator (mulberry32) for names and looks. */
export function rngFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function base64url(bytes) {
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Person ids, rejoin tokens and seeds from crypto.getRandomValues (Workers, Node 22, browsers). */
export function secureFresh() {
  const b = crypto.getRandomValues(new Uint8Array(30));
  return {
    id: Array.from(b.subarray(0, 8), (x) => ID_ALPHABET[x & 31]).join(""),
    token: base64url(b.subarray(8, 26)),
    seed: new DataView(b.buffer, 26, 4).getUint32(0),
  };
}

export class Hub {
  constructor({ id, kind, cap, isPrivate = false, saved = null, transport, limits = LIMITS }) {
    this.id = id;
    this.kind = kind;
    this.cap = cap;
    this.isPrivate = isPrivate;
    this.t = transport;
    this.L = limits;
    this.away = new Map((saved?.away ?? []).map((a) => [a.p.id, a]));
    this.openUntil = saved?.openUntil ?? null;
    this.live = saved?.live ?? true;
    this.buckets = new Map();
    this.gone = new WeakSet();
    this.lastReport = 0;
    this.reportDue = null;
    this.wokeAt = null;
  }

  // ------------------------------------------------------------ views
  /** Open connections, without the ones this hub has let go. */
  entries() {
    return this.t.conns().filter((c) => !this.gone.has(c.conn) && !c.info?.closing);
  }
  infoOf(conn) {
    return this.t.info ? this.t.info(conn) : (this.t.conns().find((c) => c.conn === conn)?.info ?? null);
  }
  entry(conn) {
    const info = this.gone.has(conn) ? null : this.infoOf(conn);
    return info && !info.closing ? { conn, info } : null;
  }
  /** Everyone holding a desk: seated connections and people in their grace period. */
  roster() {
    const out = this.entries().filter((c) => c.info?.p);
    for (const a of this.away.values()) out.push({ conn: null, info: a });
    return out;
  }
  people() {
    return this.roster().map((r) => publicPerson(r.info.p));
  }
  count() {
    return this.roster().length;
  }
  roomMessage(you, token, now) {
    return { t: "room", now, you, token, kind: this.kind, cap: this.cap, people: this.people() };
  }

  // ------------------------------------------------------------ input
  /** A new connection. Returns false when it was turned away. */
  open(conn, { sit = "ok", player = null, country = null } = {}) {
    const now = this.t.now();
    if (!this.live) {
      this.err(conn, "closed", "No room with that code is open.");
      this.t.close(conn, 4004, "closed");
      return false;
    }
    const watching = this.entries().filter((c) => c.conn !== conn && !c.info?.p).length;
    if (watching >= this.L.watchers) {
      this.err(conn, "full", "This room has as many people looking in as it can take.");
      this.t.close(conn, 1013, "full");
      return false;
    }
    this.t.bind(conn, { sit, pl: player || null, cc: validCountry(country), at: now });
    this.t.send(conn, JSON.stringify(this.roomMessage(null, null, now)));
    this.schedule(now);
    return true;
  }

  /** One frame from a connection. */
  receive(conn, raw) {
    const now = this.t.now();
    const entry = this.entry(conn);
    if (!entry) return;
    if (typeof raw !== "string") return this.drop(conn, 1003, "Text frames only");
    if (raw === "ping") return this.t.send(conn, "pong");
    if (utf8Length(raw) > this.L.frameBytes) return this.drop(conn, 1009, "Message too big");
    if (!this.allow(conn, now)) return;
    const read = readClient(raw);
    if (read.error) return this.err(conn, read.error, read.message);
    const m = read.msg;
    if (m.t === "hi") return this.hi(entry, m, now);
    if (m.t === "bye") return this.bye(entry, now);
    if (!entry.info?.p) return this.err(conn, "bad", "Sit down first.");
    if (m.t === "state") return this.state(entry, m, now);
    if (m.t === "done") return this.done(entry, m, now);
    if (m.t === "cheer") return this.cheer(entry, m, now);
    if (m.t === "seat") return this.move(entry, m, now);
  }

  /** A connection closed or failed. A seated person stays, away, for the grace period. */
  closed(conn) {
    if (this.gone.has(conn)) return;
    this.gone.add(conn);
    this.buckets.delete(conn);
    const info = this.infoOf(conn);
    if (!info || info.closing) return;
    this.t.bind(conn, { closing: true }); // a late close event finds nothing to do
    const now = this.t.now();
    if (info.p) {
      const p = info.p;
      this.away.set(p.id, {
        ...info,
        p: { ...p, state: "away", since: now },
        prev: { state: p.state, since: p.since, plan: p.plan },
        until: now + this.L.graceMs,
      });
      this.save();
      this.broadcast({ t: "state", id: p.id, state: "away", since: now, plan: p.plan });
    }
    this.schedule(now);
  }

  /** Close a connection from this side. */
  drop(conn, code, why) {
    this.closed(conn);
    this.t.close(conn, code, why);
  }

  /** What is due: grace periods, quiet sockets, the lobby, an idle private room. */
  tick() {
    const now = this.t.now();
    // The host's wake is used up, even an early one (a timer can fire a
    // millisecond before Date.now() reaches `at`): always ask again below.
    this.wokeAt = null;
    if (!this.live) return;
    let left = false;
    for (const [id, a] of this.away) {
      if (a.until > now) continue;
      this.away.delete(id);
      this.broadcast({ t: "leave", id });
      left = true;
    }
    if (left) {
      this.save();
      this.reportDue = now;
    }
    for (const c of this.entries()) {
      if (now - Math.max(c.last ?? 0, c.info?.at ?? 0) > this.L.silentMs) this.drop(c.conn, 1001, "Gone quiet");
    }
    const count = this.count();
    if (this.isPrivate) {
      if (count > 0 && this.openUntil != null) {
        this.openUntil = null;
        this.save();
      } else if (count === 0 && this.openUntil == null) {
        this.openUntil = now + this.L.privateIdleMs;
        this.save();
      } else if (count === 0 && this.openUntil <= now) return this.expire();
    }
    if ((this.reportDue != null && this.reportDue <= now) || (count > 0 && now - this.lastReport >= this.L.heartbeatMs - 1000))
      this.report(now, count);
    this.schedule(now);
  }

  // ------------------------------------------------------------ messages
  hi({ conn, info }, m, now) {
    const rng = rngFrom(this.t.fresh().seed);
    const profile = cleanProfile(m.profile, { rng, country: info.cc });
    if (info.p) {
      // Already seated here: a profile change.
      info.p = { ...info.p, ...profile };
      this.t.bind(conn, info);
      this.broadcast({ t: "join", person: publicPerson(info.p) });
      this.dirty(now);
      return;
    }
    if (info.sit === "watch") return this.err(conn, "bad", "This connection only looks in.");
    // Coming back: the ticket's player, or the rejoin token (from the same player).
    const roster = this.roster();
    let back = info.pl ? roster.find((r) => r.info.pl === info.pl) : null;
    if (!back && m.token) back = roster.find((r) => r.info.tok === m.token && (!r.info.pl || !info.pl || r.info.pl === info.pl));
    if (back) {
      let rec = back.info;
      if (back.conn) {
        // Still connected from another tab: this connection takes the desk over.
        this.gone.add(back.conn);
        this.t.bind(back.conn, { closing: true });
        this.err(back.conn, "closed", "You sat down in another tab or window.");
        this.t.close(back.conn, 4001, "replaced");
      } else {
        this.away.delete(rec.p.id);
        // drop the away record's own fields: prev (the profile before the drop) and until (the grace's end)
        const { prev, ...kept } = rec;
        delete kept.until;
        rec = { ...kept, p: { ...kept.p, ...prev } };
        this.save();
      }
      const next = { ...rec, sit: "ok", pl: rec.pl ?? info.pl, cc: info.cc ?? rec.cc, at: now, p: { ...rec.p, ...profile } };
      this.t.bind(conn, next);
      this.t.send(conn, JSON.stringify(this.roomMessage(next.p.id, next.tok, now)));
      this.broadcast({ t: "join", person: publicPerson(next.p) }, conn);
      this.dirty(now);
      return;
    }
    if (info.sit !== "ok") return this.err(conn, info.sit in ERRORS ? info.sit : "bad");
    const taken = new Set(roster.map((r) => r.info.p.seat));
    if (taken.size >= this.cap) return this.err(conn, "full");
    let seat = Number.isInteger(m.seat) && m.seat < this.cap && !taken.has(m.seat) ? m.seat : -1;
    if (seat < 0) {
      const free = [];
      for (let s = 0; s < this.cap; s++) if (!taken.has(s)) free.push(s);
      seat = free[Math.floor(rng() * free.length) % free.length];
    }
    const ids = new Set(roster.map((r) => r.info.p.id));
    let f = this.t.fresh();
    while (ids.has(f.id)) f = this.t.fresh();
    const p = { id: f.id, seat, ...profile, state: "focus", since: now, plan: DEFAULT_PLAN };
    const next = { sit: "ok", pl: info.pl, cc: info.cc, at: now, p, tok: f.token, ff: now, fa: 0, fe: 0, dn: 0, lc: 0, ci: [] };
    this.t.bind(conn, next);
    this.t.send(conn, JSON.stringify(this.roomMessage(p.id, f.token, now)));
    this.broadcast({ t: "join", person: publicPerson(p) }, conn);
    this.t.sat?.();
    if (this.isPrivate && this.openUntil != null) {
      this.openUntil = null;
      this.save();
    }
    this.dirty(now);
  }

  state({ conn, info }, m, now) {
    const p = info.p;
    const since = clampSince(m.since ?? now, now);
    const plan = cleanPlan(m.plan) ?? p.plan;
    if (m.state === p.state && since === p.since && plan === p.plan) return;
    const was = p.state === "focus";
    const fresh = m.state === "focus" && (!was || since !== p.since);
    // Focus the room saw adds up until a block is counted done, so a pause in
    // the middle of a block keeps the part before it.
    if (was && (m.state !== "focus" || fresh)) info.fa = (info.fa ?? 0) + Math.max(0, now - info.ff);
    if (fresh) Object.assign(info, { ff: now, dn: 0 });
    if (was && m.state !== "focus") info.fe = now;
    Object.assign(p, { state: m.state, since, plan });
    this.t.bind(conn, info);
    this.broadcast({ t: "state", id: p.id, state: p.state, since, plan });
  }

  done({ conn, info }, m, now) {
    const p = info.p;
    const focusing = p.state === "focus";
    // The block just finished: the current one, or one that ended moments ago.
    if (!focusing && (!info.fe || now - info.fe > this.L.doneSlackMs))
      return this.err(conn, "bad", "There is no focus block to finish.");
    if (info.dn) return this.err(conn, "rate", "That block is already counted.");
    const seen = (info.fa ?? 0) + (focusing ? Math.max(0, now - info.ff) : 0);
    const minutes = Math.min(Math.floor(m.minutes), Math.floor((seen + this.L.doneSlackMs) / 60_000), this.L.planMax);
    if (minutes < 1) return this.err(conn, "bad", "That block was too short to count.");
    Object.assign(info, { dn: 1, fa: 0 }, focusing ? { ff: now } : {}); // counted time is not counted again
    this.t.bind(conn, info);
    this.broadcast({ t: "done", id: p.id, minutes });
  }

  cheer({ conn, info }, m, now) {
    const p = info.p;
    if (m.to === p.id) return this.err(conn, "bad", "Cheer someone else.");
    const target = this.roster().find((r) => r.info.p.id === m.to);
    if (!target) return this.err(conn, "bad", "They have left the room.");
    if (info.lc && now - info.lc < this.L.cheerGapMs) return this.err(conn, "rate", "One cheer every few seconds.");
    const recent = (target.info.ci ?? []).filter((at) => now - at < 60_000);
    if (recent.length >= this.L.cheersPerMinute) return this.err(conn, "rate", "They have had plenty of cheers this minute.");
    info.lc = now;
    this.t.bind(conn, info);
    target.info.ci = [...recent, now];
    if (target.conn) this.t.bind(target.conn, target.info);
    else this.save();
    this.broadcast({ t: "cheer", from: p.id, to: m.to, kind: m.kind });
  }

  move({ conn, info }, m) {
    const p = info.p;
    if (m.seat >= this.cap) return this.err(conn, "bad", "There is no such desk.");
    if (m.seat === p.seat) return;
    if (this.roster().some((r) => r.info.p.id !== p.id && r.info.p.seat === m.seat)) return this.err(conn, "full", "That desk is taken.");
    p.seat = m.seat;
    this.t.bind(conn, info);
    this.broadcast({ t: "seat", id: p.id, seat: m.seat });
  }

  bye({ conn, info }, now) {
    this.gone.add(conn);
    this.buckets.delete(conn);
    this.t.bind(conn, { closing: true });
    if (info?.p) {
      this.broadcast({ t: "leave", id: info.p.id });
      this.dirty(now);
    }
    this.t.close(conn, 1000, "Bye");
  }

  // ------------------------------------------------------------ plumbing
  err(conn, code, message) {
    this.t.send(conn, JSON.stringify({ t: "err", code, message: message ?? ERRORS[code] }));
  }

  broadcast(msg, except = null) {
    const text = JSON.stringify(msg);
    for (const c of this.entries()) if (c.conn !== except) this.t.send(c.conn, text);
  }

  /** Token bucket per connection: `burst` at once, one more every `refillMs`. */
  allow(conn, now) {
    const b = this.buckets.get(conn) ?? { n: this.L.burst, at: now, over: 0 };
    b.n = Math.min(this.L.burst, b.n + (now - b.at) / this.L.refillMs);
    b.at = now;
    this.buckets.set(conn, b);
    if (b.n >= 1) {
      b.n -= 1;
      b.over = 0;
      return true;
    }
    b.over += 1;
    if (b.over === 1) this.err(conn, "rate");
    if (b.over > this.L.burst) this.drop(conn, 1008, "Too many messages");
    return false;
  }

  save() {
    this.t.save({ away: [...this.away.values()], openUntil: this.openUntil, live: this.live });
  }

  /** Who is in the room changed: tell the lobby soon. */
  dirty(now) {
    this.reportDue = Math.min(this.reportDue ?? Infinity, now + this.L.reportDelayMs);
    this.schedule(now);
  }

  report(now, count = this.count()) {
    this.lastReport = now;
    this.reportDue = null;
    const countries = new Set();
    for (const r of this.roster()) if (r.info.p.flag) countries.add(r.info.p.flag);
    this.t.report?.({ room: this.id, kind: this.kind, cap: this.cap, count, countries: [...countries], private: this.isPrivate });
  }

  /** Ask the host to call tick() by the earliest time anything is due. */
  schedule(now) {
    const times = [];
    for (const a of this.away.values()) times.push(a.until);
    if (this.reportDue != null) times.push(this.reportDue);
    const count = this.count();
    if (count > 0 || this.entries().length > 0) times.push((count > 0 && this.lastReport ? this.lastReport : now) + this.L.heartbeatMs);
    if (this.isPrivate && count === 0) times.push(this.openUntil ?? now + this.L.privateIdleMs);
    if (!times.length) return;
    const at = Math.min(...times);
    if (this.wokeAt != null && this.wokeAt > now && this.wokeAt <= at) return;
    this.wokeAt = at;
    this.t.wake(at);
  }

  /** An empty private room past its time: everyone still looking in is told, and it is forgotten. */
  expire() {
    for (const c of this.entries()) {
      this.err(c.conn, "closed");
      this.t.close(c.conn, 4004, "closed");
    }
    this.live = false;
    this.away.clear();
    this.t.wipe();
  }
}

// ------------------------------------------------------------------ lobby
/**
 * Which rooms are open and how full, from the rooms' own reports. Rooms not
 * heard from for `staleMs` drop out; desks just handed out by seat() count as
 * taken for `holdMs`, so a rush of arrivals spreads over rooms correctly.
 */
export class Lobby {
  constructor({ saved = null, now = 0, limits = LIMITS } = {}) {
    this.L = limits;
    this.rooms = new Map();
    this.holds = new Map();
    // Reloaded rooms get a fresh window: live ones report again within it.
    for (const [id, r] of saved?.rooms ?? []) if (parseRoom(id)) this.rooms.set(id, { ...r, at: now });
  }

  /** A room's report. Returns true when the lobby's picture changed. */
  report(r, now) {
    const room = parseRoom(r?.room);
    if (!room) return false;
    const before = this.rooms.get(room.id);
    const count = Number.isInteger(r.count) && r.count > 0 ? Math.min(r.count, 1000) : 0;
    const keep = (this.holds.get(room.id) ?? []).filter((at) => now - at < this.L.reportDelayMs + 3000);
    if (keep.length) this.holds.set(room.id, keep);
    else this.holds.delete(room.id);
    if (!count) {
      this.rooms.delete(room.id);
      return Boolean(before);
    }
    const kind = room.private ? validKind(r.kind) : room.kind;
    const countries = Array.isArray(r.countries) ? [...new Set(r.countries.filter((c) => validCountry(c)))].slice(0, 64).sort() : [];
    this.rooms.set(room.id, { kind, count, cap: SEATS[kind] ?? 0, countries, private: room.private, at: now });
    return !before || before.count !== count || before.countries.join() !== countries.join();
  }

  prune(now) {
    for (const [id, r] of this.rooms) if (now - r.at > this.L.staleMs) this.rooms.delete(id);
    for (const [id, list] of this.holds) {
      const keep = list.filter((at) => now - at < this.L.holdMs);
      if (keep.length) this.holds.set(id, keep);
      else this.holds.delete(id);
    }
  }

  /** { now, online, countries, rooms }: everyone counts, only public rooms are listed. */
  view(now) {
    this.prune(now);
    let online = 0;
    const countries = new Set();
    const rooms = [];
    const order = Object.keys(SEATS);
    for (const [id, r] of this.rooms) {
      online += r.count;
      for (const c of r.countries) countries.add(c);
      if (!r.private) rooms.push({ id, kind: r.kind, count: r.count, cap: r.cap });
    }
    rooms.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || parseRoom(a.id).shard - parseRoom(b.id).shard);
    return { now, online, countries: countries.size, rooms };
  }

  /** A public room of this kind with a free desk: the fullest one, or a new one. */
  seat(kind, now) {
    if (!validKind(kind)) return null;
    this.prune(now);
    const cap = SEATS[kind];
    const known = new Set([...this.rooms.keys(), ...this.holds.keys()]);
    let best = null;
    let bestLoad = -1;
    for (const id of known) {
      const room = parseRoom(id);
      if (!room || room.private || room.kind !== kind) continue;
      const load = (this.rooms.get(id)?.count ?? 0) + (this.holds.get(id)?.length ?? 0);
      if (load < cap && (load > bestLoad || (load === bestLoad && room.shard < parseRoom(best).shard))) {
        best = id;
        bestLoad = load;
      }
    }
    if (!best) {
      let n = 1;
      while (known.has(`${kind}-${n}`) && n < this.L.shards) n++;
      best = `${kind}-${n}`;
    }
    this.holds.set(best, [...(this.holds.get(best) ?? []), now]);
    return best;
  }

  save() {
    return { rooms: [...this.rooms] };
  }
}

// ------------------------------------------------------------------ access
// Tickets are Night Relay's format, so a site signs them the same way
// (skillbay.dev: lib/night-relay.mjs): v1.<expiry, unix s>.<player>.<HMAC>,
// the HMAC-SHA256 (base64url) of "v1.<expiry>.<player>" under TICKET_SECRET.
// The player is the site's stable, non-identifying id for a person; it keeps
// one desk per person in a room and is never shown or stored.
const TICKET = /^v1\.(\d{1,12})\.([A-Za-z0-9_-]{8,64})\.([A-Za-z0-9_-]{43})$/;
const TICKET_AHEAD_MS = 15 * 60_000; // a signer may give a ticket at most this long

async function hmac(secret, message) {
  const utf8 = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", utf8.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, utf8.encode(message))));
}

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Sign a ticket (a host site does this after its own sign-in check). */
export async function signTicket(secret, player, expires) {
  if (!secret) throw new Error("signTicket needs a secret");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(player)) throw new Error("the player id must be 8-64 base64url characters");
  const body = `v1.${Math.floor(expires)}.${player}`;
  return `${body}.${await hmac(secret, body)}`;
}

/** The player id of a valid, unexpired ticket, or null. */
export async function readTicket(secret, ticket, now = Date.now()) {
  const m = TICKET.exec(typeof ticket === "string" ? ticket : "");
  if (!secret || !m) return null;
  const expires = Number(m[1]) * 1000;
  if (expires <= now || expires > now + TICKET_AHEAD_MS) return null;
  return sameText(await hmac(secret, `v1.${m[1]}.${m[2]}`), m[3]) ? m[2] : null;
}

/** ALLOWED_ORIGINS as a list of origins. */
export const originList = (text) =>
  String(text ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);

/** No Origin (not a browser), the host's own origin, or a listed one (an empty list allows all). */
export const originAllowed = (origin, own, list) => !origin || origin === own || !list.length || list.includes(origin);

/** The daily cap from its setting: a positive whole number, or 0 for none. */
export function dailyCap(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 0;
}

export const utcDay = (now) => Math.floor(now / 86_400_000);

/** The mode.js a live host serves: `{ live: { rooms, ticket, signin } }`. */
export function modeSource(live) {
  return `// Live rooms: written by the room server (see mode.js in the source).\nexport default ${JSON.stringify({ live })};\n`;
}

/** CSP hashes for a page's inline scripts (its import map). */
export async function scriptHashes(html) {
  const out = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc\s*=/i.test(m[1]) || !m[2].trim()) continue;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(m[2])));
    out.push(`'sha256-${btoa(String.fromCharCode(...digest))}'`);
  }
  return out;
}

/** The page's Content-Security-Policy: the demo rules plus the rooms' sockets and the ticket host. */
export function pageCsp({ hashes = [], connect = [] } = {}) {
  return [
    "default-src 'self'",
    ["script-src 'self'", ...hashes].join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    ["connect-src 'self'", ...new Set(connect.filter(Boolean))].join(" "),
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join("; ");
}

/** Headers every answer from a Lamplit host carries. */
export const SECURITY_HEADERS = Object.freeze({
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
});

/** Extra headers for HTML pages. */
export const PAGE_HEADERS = Object.freeze({
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "cross-origin-opener-policy": "same-origin",
});

/** The origin a URL points at, or null (for the CSP's connect-src). */
export function originOf(url) {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
}
