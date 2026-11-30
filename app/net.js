/*! Lamplit 1.4.1 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// net.js - the page's live client: the lobby, finding a desk, and one
// WebSocket into a room that pings, reconnects on its own with backoff and
// gets your desk back with the rejoin token. The room server is worker.mjs on
// Cloudflare or serve.mjs on your machine; the wire format is in protocol.js.
//
//   const live = createLive(mode.live);           // mode.js: { live: { rooms, ticket, signin } }
//   live.on("room", ({ people }) => crowd.set(people));
//   live.on("join", ({ person }) => crowd.upsert(person));
//   const room = await live.seatIn("library");    // a public room with a free desk
//   live.connect(room, { profile: { name, look, flag, subject }, seat });
//   live.setState("focus", live.now(), 25);       // `since` is in server time: use live.now()
//
// Events carry the server's message without `t`: "room" ({ now, you, kind,
// cap, people }: a watcher's as soon as it connects, a sitter's once it has a
// desk, so `you` is set; again after every reconnect), "join" ({ person }),
// "leave" ({ id }), "state" ({ id, state, since, plan, me }), "done" ({ id,
// minutes, me }), "cheer" ({ from, to, kind }), "seat" ({ id, seat, me }),
// "err" ({ code, message }: full, ticket, busy, rate, bad, origin, closed; a
// sitter refused a desk stays connected, looking in) and "status" ("idle":
// nothing open, also after leave(); "connecting"; "open"; "reconnecting";
// "closed": the room ended it, closed or taken over from another tab).
// "x" ({ p, d, from }) is a server plugin's message for the page's plugin
// `p` (plugin-host.js); live.plugin(p, d) sends one the other way.
// People carry `me: true` on your own figure. Nothing here sends `away` on
// its own; the page decides when (for example after the tab is hidden a while).

import { LIMITS } from "./protocol.js";

function sessionStore() {
  try {
    const s = globalThis.sessionStorage;
    s.getItem("lamplit:probe");
    return s;
  } catch {
    return null; // private mode or a sandboxed frame: the desk lasts as long as the socket
  }
}

const jitter = () => crypto.getRandomValues(new Uint16Array(1))[0] / 65536;

/**
 * @param live  mode.live: { rooms: origin or "" for this page's, ticket: url | null, signin: url | null }
 * @param opts  { fetch, WebSocket, storage, origin } to run outside a browser (tests)
 */
export function createLive(live, opts = {}) {
  const doFetch = opts.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const Socket = opts.WebSocket ?? globalThis.WebSocket;
  const store = opts.storage !== undefined ? opts.storage : sessionStore();
  const pageOrigin = opts.origin ?? globalThis.location?.origin ?? "http://localhost";
  const origin = live?.rooms ? new URL(live.rooms, pageOrigin).origin : pageOrigin;
  const wsOrigin = origin.replace(/^http/, "ws");

  const listeners = new Map();
  const roster = new Map();
  let offset = 0;
  let ws = null;
  let state = "idle";
  let you = null;
  let token = null;
  let target = null; // { room, watch, profile, seat, hello }
  let tries = 0;
  let retry = null;
  let beat = null;
  let heard = 0;
  let sentAt = 0;
  let ended = true;
  let lastState = null;
  let ticketCache = null;

  const key = (room) => `lamplit:seat:${room}`;
  const load = (room) => {
    try {
      return store?.getItem(key(room)) ?? null;
    } catch {
      return null;
    }
  };
  const keep = (room, value) => {
    try {
      if (value) store?.setItem(key(room), value);
      else store?.removeItem(key(room));
    } catch {
      /* storage refused: fine */
    }
  };

  function emit(event, data) {
    for (const fn of listeners.get(event) ?? []) {
      try {
        fn(data);
      } catch (error) {
        console.error(error);
      }
    }
  }
  const setStatus = (s) => {
    if (s === state) return;
    state = s;
    emit("status", s);
  };
  const withMe = (p) => ({ ...p, me: p.id === you });
  const people = () => [...roster.values()].map(withMe);

  async function getJSON(url, init) {
    const t0 = Date.now();
    const res = await doFetch(url, init);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = new Error(body.message ?? `The room server answered ${res.status}.`);
      error.code = body.error ?? (res.status === 403 ? "origin" : res.status === 429 ? "rate" : "bad");
      throw error;
    }
    if (Number.isFinite(body.now)) offset = body.now - (t0 + Date.now()) / 2;
    return body;
  }

  /** A signed ticket from the host's sign-in, cached until a minute before it expires. */
  async function ticket() {
    if (!live?.ticket) return null;
    if (ticketCache && ticketCache.expires * 1000 - 60_000 > Date.now()) return ticketCache.ticket;
    ticketCache = null;
    try {
      const res = await doFetch(live.ticket, { method: "POST", credentials: "include", headers: { accept: "application/json" } });
      if (!res.ok) return null; // 401 signed out, 503 switched off
      const body = await res.json();
      if (typeof body?.ticket !== "string") return null;
      ticketCache = { ticket: body.ticket, expires: Number(body.expires) || Math.floor(Date.now() / 1000) + 300 };
      return body.ticket;
    } catch {
      return null;
    }
  }

  const sendRaw = (msg) => {
    if (!ws || ws.readyState !== 1) return false;
    ws.send(typeof msg === "string" ? msg : JSON.stringify(msg));
    return true;
  };
  const sendSeated = (msg) => (you ? sendRaw(msg) : false);

  function shut() {
    clearTimeout(retry);
    clearInterval(beat);
    const s = ws;
    ws = null;
    if (!s) return;
    s.onopen = s.onmessage = s.onclose = s.onerror = null;
    try {
      s.close(1000, "Bye");
    } catch {
      /* never opened */
    }
  }

  function later() {
    tries += 1;
    setStatus("reconnecting");
    const wait = Math.min(15_000, 500 * 2 ** Math.min(tries, 5)) * (0.75 + jitter() / 2);
    retry = setTimeout(open, wait);
  }

  function handle(m) {
    switch (m.t) {
      case "room":
        if (sentAt) offset = m.now - (sentAt + Date.now()) / 2;
        roster.clear();
        for (const p of m.people ?? []) roster.set(p.id, p);
        you = m.you ?? null;
        if (m.token) {
          token = m.token;
          keep(target.room, token);
        }
        setStatus("open");
        // A sitter hears the room twice: as the socket opens (you: null) and
        // once it has a desk. The page hears it once, with `you`.
        if (!you && !target.watch) return;
        tries = 0;
        // Back after a drop (or in a new room): say where your timer is.
        if (you && lastState) sendRaw({ t: "state", ...lastState });
        emit("room", { now: m.now, you, kind: m.kind, cap: m.cap, people: people(), x: m.x ?? null });
        return;
      case "join":
        roster.set(m.person.id, m.person);
        return emit("join", { person: withMe(m.person) });
      case "leave":
        roster.delete(m.id);
        return emit("leave", { id: m.id });
      case "state":
      case "seat": {
        const p = roster.get(m.id);
        if (p) Object.assign(p, m.t === "seat" ? { seat: m.seat } : { state: m.state, since: m.since, plan: m.plan });
        const { t, ...rest } = m;
        return emit(t, { ...rest, me: m.id === you });
      }
      case "done":
        return emit("done", { id: m.id, minutes: m.minutes, me: m.id === you });
      case "cheer":
        return emit("cheer", { from: m.from, to: m.to, kind: m.kind });
      case "x":
        return emit("x", { p: m.p, d: m.d, from: m.from ?? null });
      case "err":
        if (m.code === "ticket") ticketCache = null;
        if (m.code === "closed" || m.code === "removed") {
          // The room closed, or you sat down in another tab: stay put.
          ended = true;
          keep(target.room, null);
        }
        return emit("err", { code: m.code, message: m.message });
    }
  }

  async function open() {
    clearTimeout(retry);
    if (ended || !target) return;
    setStatus(tries ? "reconnecting" : "connecting");
    const t = target;
    const params = new URLSearchParams({ room: t.room });
    if (t.watch) params.set("watch", "1");
    else {
      const signed = await ticket();
      if (signed) params.set("ticket", signed);
    }
    if (ended || target !== t) return;
    let socket;
    try {
      socket = new Socket(`${wsOrigin}/api/live?${params}`);
    } catch {
      return later();
    }
    ws = socket;
    socket.onopen = () => {
      if (ws !== socket) return;
      heard = sentAt = Date.now();
      if (!t.watch) {
        const hi = { t: "hi", profile: t.profile ?? {} };
        if (Number.isInteger(t.seat)) hi.seat = t.seat;
        if (token) hi.token = token;
        if (t.hello) hi.x = t.hello;
        sendRaw(hi);
      }
      clearInterval(beat);
      beat = setInterval(() => {
        if (ws !== socket || socket.readyState !== 1) return;
        if (Date.now() - heard > LIMITS.pingMs * 2.5) return socket.close(); // a silent line: start over
        socket.send("ping");
      }, LIMITS.pingMs);
    };
    socket.onmessage = (event) => {
      if (ws !== socket) return;
      heard = Date.now();
      if (event.data === "pong") return;
      let m;
      try {
        m = JSON.parse(event.data);
      } catch {
        return;
      }
      if (m && typeof m.t === "string") handle(m);
    };
    socket.onclose = () => {
      if (ws !== socket) return;
      ws = null;
      clearInterval(beat);
      you = null;
      if (ended) return setStatus("closed");
      later();
    };
    socket.onerror = () => {}; // a close follows
  }

  // Back online or back in the tab while waiting to retry: try now.
  const wake = () => {
    if (!ended && !ws && state === "reconnecting") {
      tries = 0;
      open();
    }
  };
  if (typeof globalThis.addEventListener === "function") globalThis.addEventListener("online", wake);
  if (typeof globalThis.document?.addEventListener === "function")
    globalThis.document.addEventListener("visibilitychange", () => globalThis.document.visibilityState === "visible" && wake());

  return {
    lobby: () => getJSON(`${origin}/api/lobby`, { cache: "no-store" }),
    seatIn: async (kind) => (await getJSON(`${origin}/api/seat?kind=${encodeURIComponent(kind)}`, { cache: "no-store" })).room,
    makePrivate: async (kind) =>
      (await getJSON(`${origin}/api/private`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind }) })).room,
    ticket,
    /** Open a room: watch only, or sit down with a profile (and a desk you would like). */
    connect(room, { watch = false, profile = {}, seat, hello } = {}) {
      if (ws && target && target.room !== room) sendRaw({ t: "bye" });
      shut();
      target = { room, watch, profile, seat, hello };
      token = watch ? null : load(room);
      ended = false;
      tries = 0;
      you = null;
      roster.clear();
      open();
    },
    /** Change your name, look, flag or subject while seated (kept for reconnects). */
    setProfile(profile) {
      if (target) target.profile = profile;
      return sendSeated({ t: "hi", profile });
    },
    setState(next, since, plan) {
      lastState = { state: next, since: Math.round(since), plan };
      return sendSeated({ t: "state", ...lastState });
    },
    done: (minutes) => sendSeated({ t: "done", minutes }),
    cheer: (to, kind) => sendSeated({ t: "cheer", to, kind }),
    move: (seat) => sendSeated({ t: "seat", seat }),
    /** A message for a server plugin (plugins.server.mjs); watchers may send these too. */
    plugin: (p, d) => sendRaw({ t: "x", p, d }),
    /** Leave the room now: the desk is free at once, the rejoin token is forgotten, status "idle". */
    leave() {
      if (target) keep(target.room, null);
      sendRaw({ t: "bye" });
      ended = true;
      shut();
      you = null;
      token = null;
      roster.clear();
      setStatus("idle");
    },
    now: () => Date.now() + offset,
    people,
    you: () => you,
    status: () => state,
    room: () => target?.room ?? null,
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
  };
}
