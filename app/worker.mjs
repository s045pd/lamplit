/*! Lamplit 1.0.1 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// worker.mjs - Lamplit's live rooms on Cloudflare Workers (the free plan works).
//
//   GET  /api/health                  { ok, app: "lamplit", version }
//   GET  /api/lobby                   { now, online, countries, rooms } (cached 5 s)
//   GET  /api/seat?kind=library       { room: "library-1" }: a public room with a free desk
//   POST /api/private  { kind }       { room: "p-K7Q2MX" }: a private room, never listed
//   GET  /api/live?room=<id>[&watch=1][&ticket=...]   WebSocket into that room
//   GET  /mode.js                     tells the page it is live
//   the timer pages (pages.mjs), then the page's own files (Workers Static Assets)
//
// serve.mjs answers the same routes on your own machine. Deploy with
// `node deploy.mjs` (no dependencies) or `npx wrangler deploy` (wrangler.jsonc).
//
// Bindings:
//   ROOMS          Durable Object namespace, class StudyRoom (SQLite): one per room
//   LOBBY          Durable Object namespace, class Lobby: which rooms are how full
//   QUOTA          Durable Object namespace, class Quota: the optional daily cap
//   ASSETS         the page's files; leave it out for a rooms-only Worker
//   ROOM_REQUESTS  optional rate limit on new sockets and new rooms
// Settings, all optional:
//   TICKET_SECRET    sitting down needs a ticket signed with it (keep it a secret)
//   ALLOWED_ORIGINS  comma list of page origins allowed besides this Worker's own
//   DAILY_CAP        sit-downs per UTC day; 0 or unset for no limit
//   TICKET_URL       where the page gets a ticket (your site), told to it in mode.js
//   SIGNIN_URL       where the page sends people to sign in
//   VERSION          set by deploy.mjs
//
// Privacy: no IP address, name or history is written anywhere. The rate limit
// sees a hash of the address that changes daily; a person's name, look and
// country live on their open socket and, after a drop, for the 30 s grace
// period in the room's storage, then they are gone.

import { DurableObject } from "cloudflare:workers";
import {
  Hub,
  Lobby as LobbyBook,
  secureFresh,
  readTicket,
  originList,
  originAllowed,
  dailyCap,
  utcDay,
  modeSource,
  scriptHashes,
  pageCsp,
  originOf,
  SECURITY_HEADERS,
  PAGE_HEADERS,
} from "./hub.js";
import { LIMITS, ERRORS, SEATS, PROTOCOL, parseRoom, validKind, privateCode } from "./protocol.js";
import { validCountry } from "./names.js";
import { pageFor } from "./pages.mjs";

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...SECURITY_HEADERS, ...headers },
  });
const failure = (code, status, headers, message = ERRORS[code]) => json({ error: code, message }, status, headers);

// A Durable Object stub wants an absolute URL; its host is never looked up.
const inside = (pathname) => new URL(pathname, "https://lamplit.internal");
const named = (ns, name) => ns.get(ns.idFromName(name));

/** Browsers hide why an upgrade failed, so finish it, say why, and close. */
function refuse(code, message = ERRORS[code]) {
  const pair = new WebSocketPair();
  pair[1].accept();
  pair[1].send(JSON.stringify({ t: "err", code, message }));
  pair[1].close(1008, code);
  return new Response(null, { status: 101, webSocket: pair[0] });
}

const attachment = (ws) => {
  try {
    return ws.deserializeAttachment() ?? null;
  } catch {
    return null;
  }
};

// ------------------------------------------------------------ the rooms
/** One room. Its people live on their sockets' attachments, so a quiet room hibernates. */
export class StudyRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.hub = null;
    this.meta = null;
    this.alarms = Promise.resolve();
    // The page pings every 30 s; the runtime answers without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      this.meta = (await ctx.storage.get("room")) ?? null;
    });
  }

  room() {
    if (this.hub || !this.meta) return this.hub;
    const { ctx, env } = this;
    const m = this.meta;
    this.hub = new Hub({
      id: m.id,
      kind: m.kind,
      cap: m.cap,
      isPrivate: m.private,
      saved: m,
      transport: {
        send: (ws, text) => {
          try {
            ws.send(text);
          } catch {
            /* closing */
          }
        },
        close: (ws, code, why) => {
          try {
            ws.close(code, why);
          } catch {
            /* already closed */
          }
        },
        conns: () =>
          ctx.getWebSockets().map((ws) => {
            const info = attachment(ws);
            const pinged = ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
            return { conn: ws, info, last: Math.max(pinged, info?.at ?? 0) };
          }),
        info: attachment,
        bind: (ws, info) => {
          try {
            ws.serializeAttachment(info);
          } catch {
            /* the socket is gone */
          }
        },
        save: (state) => {
          this.meta = { ...this.meta, ...state };
          return ctx.storage.put("room", this.meta);
        },
        wipe: () => {
          this.hub = null;
          this.meta = null;
          return ctx.storage.deleteAll();
        },
        wake: (at) => this.wakeBy(at),
        now: () => Date.now(),
        fresh: secureFresh,
        report: (summary) =>
          named(env.LOBBY, "lobby")
            .fetch(inside("/report"), { method: "POST", body: JSON.stringify(summary) })
            .catch(() => {}),
        sat: () => {
          if (dailyCap(env.DAILY_CAP) && env.QUOTA) named(env.QUOTA, "daily").fetch(inside("/take"), { method: "POST" }).catch(() => {});
        },
      },
    });
    return this.hub;
  }

  /** Make sure the alarm rings at or before `at` (an early ring is harmless). */
  wakeBy(at) {
    if (at == null) return;
    this.alarms = this.alarms
      .then(async () => {
        const current = await this.ctx.storage.getAlarm();
        if (current == null || current > at) await this.ctx.storage.setAlarm(at);
      })
      .catch(() => {});
  }

  async fetch(request) {
    const url = new URL(request.url);
    const room = parseRoom(request.headers.get("x-lamplit-room"));
    if (!room) return new Response("No such room", { status: 400 });
    if (url.pathname === "/init") {
      // A new private room (POST /api/private picked the code).
      const kind = validKind(request.headers.get("x-lamplit-kind"));
      if (!room.private || !kind) return new Response(null, { status: 400 });
      if (this.meta?.live) return new Response(null, { status: 409 });
      this.hub = null;
      this.meta = { id: room.id, kind, cap: SEATS[kind], private: true, live: true, away: [], openUntil: Date.now() + LIMITS.privateIdleMs };
      await this.ctx.storage.put("room", this.meta);
      this.wakeBy(this.meta.openUntil);
      return new Response(null, { status: 201 });
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    if (!this.meta && room.private) return refuse("closed", "No room with that code is open.");
    if (!this.meta) {
      this.meta = { id: room.id, kind: room.kind, cap: SEATS[room.kind], private: false, live: true, away: [], openUntil: null };
      await this.ctx.storage.put("room", this.meta);
    }
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    this.room().open(pair[1], {
      sit: request.headers.get("x-lamplit-sit") || "watch",
      player: request.headers.get("x-lamplit-player") || null,
      country: request.headers.get("x-lamplit-country") || null,
    });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  webSocketMessage(ws, message) {
    const hub = this.room();
    if (!hub) return ws.close(4004, "closed");
    hub.receive(ws, message);
  }

  webSocketClose(ws) {
    try {
      ws.close(1000, "Bye"); // complete the closing handshake
    } catch {
      /* already closed */
    }
    this.room()?.closed(ws);
  }

  webSocketError(ws) {
    this.room()?.closed(ws);
  }

  async alarm() {
    this.room()?.tick();
    await this.alarms; // the next alarm is set before this one counts as done
  }
}

/** The one lobby: rooms report to it, the picker reads it, /api/seat asks it. */
export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.saving = false;
    ctx.blockConcurrencyWhile(async () => {
      this.book = new LobbyBook({ saved: await ctx.storage.get("lobby"), now: Date.now() });
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    const now = Date.now();
    if (url.pathname === "/report") {
      if (this.book.report(await request.json().catch(() => null), now) && !this.saving) {
        // Keep a copy so a restarted lobby knows the rooms at once; at most every 5 s.
        this.saving = true;
        await this.ctx.storage.setAlarm(now + 5000);
      }
      return new Response(null, { status: 204 });
    }
    if (url.pathname === "/seat") return json({ room: this.book.seat(url.searchParams.get("kind"), now) });
    return json(this.book.view(now));
  }

  async alarm() {
    this.saving = false;
    this.book.prune(Date.now());
    await this.ctx.storage.put("lobby", this.book.save());
  }
}

/** Sit-downs per UTC day, for DAILY_CAP. Holds two numbers, nothing about anyone. */
export class Quota extends DurableObject {
  async fetch(request) {
    const day = utcDay(Date.now());
    const store = this.ctx.storage;
    let used = (await store.get("day")) === day ? ((await store.get("used")) ?? 0) : 0;
    if (new URL(request.url).pathname === "/take") {
      used += 1;
      await store.put({ day, used });
    }
    return json({ used });
  }
}

// ------------------------------------------------------------ the front door
async function limited(request, env) {
  if (!env.ROOM_REQUESTS?.limit) return false;
  // The limiter sees a hash of the address that changes every day; nothing keeps it.
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`lamplit:${utcDay(Date.now())}:${ip}`));
  const key = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  try {
    return !(await env.ROOM_REQUESTS.limit({ key })).success;
  } catch {
    return false; // a limiter hiccup must not lock everyone out
  }
}

const lobbyMemo = new WeakMap(); // env -> { at, body }, per isolate
async function lobbyBody(env, ctx, url) {
  const now = Date.now();
  const memo = lobbyMemo.get(env);
  if (memo && now - memo.at < 5000) return memo.body;
  // The edge cache works on custom domains (not on workers.dev); the memo works everywhere.
  const cache = globalThis.caches?.default;
  const key = new Request(new URL("/api/lobby", url.origin));
  let body = cache ? await cache.match(key).then((r) => r?.text() ?? null, () => null) : null;
  if (!body) {
    body = await named(env.LOBBY, "lobby").fetch(inside("/lobby")).then((r) => r.text());
    if (cache) {
      const copy = new Response(body, { headers: { "content-type": "application/json", "cache-control": "public, max-age=5" } });
      ctx?.waitUntil?.(cache.put(key, copy).catch(() => {}));
    }
  }
  lobbyMemo.set(env, { at: now, body });
  return body;
}

async function api(request, env, ctx, url, cors) {
  const path = url.pathname;
  if (path === "/api/health") return json({ ok: true, app: "lamplit", version: env.VERSION ?? "dev", protocol: PROTOCOL }, 200, cors);
  if (path === "/api/lobby") {
    if (request.method !== "GET") return failure("bad", 405, cors);
    return new Response(await lobbyBody(env, ctx, url), {
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=5", ...SECURITY_HEADERS, ...cors },
    });
  }
  if (path === "/api/seat") {
    const kind = validKind(url.searchParams.get("kind"));
    if (!kind) return failure("bad", 400, cors, "Which kind of room?");
    if (await limited(request, env)) return failure("rate", 429, { "retry-after": "60", ...cors });
    return named(env.LOBBY, "lobby").fetch(inside(`/seat?kind=${kind}`)).then((r) => new Response(r.body, { headers: { ...Object.fromEntries(r.headers), ...cors } }));
  }
  if (path === "/api/private") {
    if (request.method !== "POST") return failure("bad", 405, { allow: "POST", ...cors });
    const text = await request.text();
    if (text.length > 256) return failure("bad", 413, cors);
    let kind = null;
    try {
      kind = validKind(JSON.parse(text || "{}").kind);
    } catch {
      /* not JSON */
    }
    if (!kind) return failure("bad", 400, cors, "Which kind of room?");
    if (await limited(request, env)) return failure("rate", 429, { "retry-after": "60", ...cors });
    for (let tries = 0; tries < 5; tries++) {
      const id = privateCode(crypto.getRandomValues(new Uint8Array(6)));
      const made = await named(env.ROOMS, id).fetch(inside("/init"), { method: "POST", headers: { "x-lamplit-room": id, "x-lamplit-kind": kind } });
      if (made.status === 201) return json({ room: id }, 201, cors);
    }
    return failure("busy", 503, cors);
  }
  if (path === "/api/live") {
    const room = parseRoom(url.searchParams.get("room"));
    if (!room) return failure("bad", 400, cors, "There is no room with that name.");
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return failure("bad", 426, { upgrade: "websocket", ...cors }, "This address takes a WebSocket.");
    if (await limited(request, env)) return refuse("rate");
    let sit = url.searchParams.get("watch") === "1" ? "watch" : "ok";
    let player = "";
    if (sit === "ok" && env.TICKET_SECRET) {
      player = (await readTicket(env.TICKET_SECRET, url.searchParams.get("ticket"))) ?? "";
      if (!player) sit = "ticket"; // may look in, may not sit
    }
    const cap = dailyCap(env.DAILY_CAP);
    if (sit === "ok" && cap && env.QUOTA) {
      const used = await named(env.QUOTA, "daily")
        .fetch(inside("/check"))
        .then((r) => r.json())
        .then((b) => b.used, () => 0);
      if (used >= cap) sit = "busy";
    }
    // Only this Worker tells a room who is knocking.
    const headers = new Headers(request.headers);
    for (const key of [...headers.keys()]) if (key.startsWith("x-lamplit-")) headers.delete(key);
    headers.set("x-lamplit-room", room.id);
    headers.set("x-lamplit-sit", sit);
    headers.set("x-lamplit-player", player);
    headers.set("x-lamplit-country", validCountry(request.cf?.country) ?? "");
    return named(env.ROOMS, room.id).fetch(new Request(inside("/live"), { headers }));
  }
  return failure("bad", 404, cors, "No such address.");
}

const pageMemo = new Map();
/** A timer page, sitemap or robots.txt from pages.mjs, kept for an hour. */
function timerPage(request, url) {
  const key = url.origin + url.pathname;
  let hit = pageMemo.get(key);
  if (!hit || Date.now() - hit.at > 3600_000) {
    const out = pageFor(url.pathname, { origin: url.origin, base: "/" });
    if (!out) return null;
    if (pageMemo.size > 500) pageMemo.clear();
    hit = { at: Date.now(), out };
    pageMemo.set(key, hit);
  }
  const { status = 200, type = "text/html; charset=utf-8", body, headers = {} } = hit.out;
  const html = type.startsWith("text/html") ? { "content-security-policy": pageCsp(), ...PAGE_HEADERS } : {};
  return new Response(request.method === "HEAD" ? null : body, {
    status,
    headers: { "content-type": type, "cache-control": "public, max-age=3600", ...SECURITY_HEADERS, ...html, ...headers },
  });
}

/** The study hall page, with a CSP for its import map, its rooms and the ticket host. */
async function indexPage(request, env, url) {
  const res = await env.ASSETS.fetch(new Request(new URL("/", url), { headers: request.headers }));
  if (res.status !== 200) return res;
  const html = await res.text();
  const headers = new Headers(res.headers);
  const connect = [url.origin.replace(/^http/, "ws"), originOf(env.TICKET_URL)];
  headers.set("content-security-policy", pageCsp({ hashes: await scriptHashes(html), connect }));
  headers.set("cache-control", "no-cache");
  for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...PAGE_HEADERS })) headers.set(k, v);
  return new Response(request.method === "HEAD" ? null : html, { status: 200, headers });
}

const worker = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path.startsWith("/api/")) {
      const origin = request.headers.get("Origin");
      if (!originAllowed(origin, url.origin, originList(env.ALLOWED_ORIGINS))) return failure("origin", 403);
      // A page on another origin (rooms-only Worker) may read the answers.
      const cors = origin && origin !== url.origin ? { "access-control-allow-origin": origin, vary: "Origin" } : {};
      if (request.method === "OPTIONS")
        return new Response(null, {
          status: 204,
          headers: { ...cors, "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type", "access-control-max-age": "600" },
        });
      return api(request, env, ctx, url, cors);
    }
    if (path === "/mode.js") {
      const live = { rooms: env.ASSETS ? "" : url.origin, ticket: env.TICKET_URL || null, signin: env.SIGNIN_URL || null };
      return new Response(modeSource(live), {
        headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store", ...SECURITY_HEADERS },
      });
    }
    if (!env.ASSETS)
      return new Response("Lamplit rooms. The study hall page is hosted elsewhere and connects here.\n", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8", ...SECURITY_HEADERS },
      });
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
    if (path === "/timer") return Response.redirect(new URL("/timer/", url).toString(), 301);
    const page = timerPage(request, url);
    if (page) return page;
    if (path === "/" || path === "/index.html") return indexPage(request, env, url);
    return env.ASSETS.fetch(request);
  },
};

export default worker;
