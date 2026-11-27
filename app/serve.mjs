#!/usr/bin/env node
/*! Lamplit 1.3.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// serve.mjs - Lamplit's live rooms and the page on your own machine.
// Node.js 22 or later, no dependencies.
//
//   node serve.mjs                    http://127.0.0.1:8080/
//   node serve.mjs --host 0.0.0.0     let phones and laptops on your Wi-Fi in
//   node serve.mjs --port 9000
//   node serve.mjs --vendor <dir>     three.js and fonts from a folder with
//                                     three/ and fonts/ (otherwise npm, once)
//
// It answers the same routes as worker.mjs with the same room logic (hub.js),
// so what works here works on Cloudflare. Rooms live in memory and end when
// the process stops. The same optional settings come from the environment:
// TICKET_SECRET, ALLOWED_ORIGINS, DAILY_CAP, TICKET_URL, SIGNIN_URL and, in
// the commercial edition, ADMIN_TOKEN (the owner's dashboard at /host).
// A small RFC 6455 WebSocket server is included below, so nothing has to be
// installed.

import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import CONFIG from "./config.js";
import {
  Hub,
  Lobby,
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
  matchRoute,
  runRoute,
  routeHeaders,
  plugPage,
  plugReport,
} from "./hub.js";
import PLUGINS from "./plugins.server.mjs";
import { LIMITS, ERRORS, SEATS, PROTOCOL, parseRoom, validKind, privateCode } from "./protocol.js";
import { TYPES, isPageFile, isProFile, sharedDir, siteFiles, guessVendor } from "./pack.mjs";
import { pageFor } from "./pages.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
if (args.includes("--help")) {
  console.log("node serve.mjs [--port 8080] [--host 127.0.0.1] [--vendor <dir with three/ and fonts/>]");
  process.exit(0);
}
const port = Number(option("port", process.env.PORT ?? 8080));
const hostname = option("host", "127.0.0.1");
const env = process.env;
const shared = sharedDir(here);

// three.js and the fonts the page names: from a vendor folder, or downloaded
// once from npm and checked against their pinned hashes (pack.mjs).
let vendor = new Map();
try {
  const { files } = await siteFiles({ here, vendorDir: guessVendor(here, option("vendor")), host: true });
  for (const [p, bytes] of files) if (p.startsWith("/vendor/")) vendor.set(p, bytes);
} catch (error) {
  console.warn(`Could not get three.js and fonts (${error.message}). Pass --vendor <dir> with three/ and fonts/ in it.`);
}

// ---------------------------------------------------------------- the rooms
const lobby = new Lobby();
const rooms = new Map(); // id -> { hub, socks: Map<sock, info>, timer, wakeAt }
const quota = { day: -1, used: 0 };
const quotaUsed = () => (quota.day === utcDay(Date.now()) ? quota.used : 0);
// Server plugins' small storage (plugins.server.mjs): hall-wide here, one more per room. In memory, like the rooms.
const hallPlug = { map: new Map(), save() {} };

function openRoom(id, kind, isPrivate) {
  const r = { socks: new Map(), timer: null, wakeAt: Infinity, hub: null };
  r.hub = new Hub({
    id,
    kind,
    cap: SEATS[kind],
    isPrivate,
    saved: isPrivate ? { openUntil: Date.now() + LIMITS.privateIdleMs } : null,
    plugins: PLUGINS,
    transport: {
      plug: { map: new Map(), save() {} },
      env,
      send: (sock, text) => sock.sendText(text),
      close: (sock, code, why) => sock.close(code, why),
      conns: () => [...r.socks].map(([conn, info]) => ({ conn, info, last: conn.last })),
      info: (sock) => r.socks.get(sock) ?? null,
      bind: (sock, info) => r.socks.has(sock) && r.socks.set(sock, info),
      save: () => {},
      wipe: () => {
        clearTimeout(r.timer);
        rooms.delete(id);
      },
      wake: (at) => {
        if (at == null || (r.wakeAt <= at && r.wakeAt > Date.now())) return;
        clearTimeout(r.timer);
        r.wakeAt = at;
        r.timer = setTimeout(() => {
          r.wakeAt = Infinity;
          r.hub.tick();
        }, Math.max(0, at - Date.now()));
        r.timer.unref?.();
      },
      now: () => Date.now(),
      fresh: secureFresh,
      report: (summary) => {
        plugReport(PLUGINS, summary, { plug: hallPlug, env, now: Date.now() });
        lobby.report(summary, Date.now());
      },
      sat: () => {
        const day = utcDay(Date.now());
        if (quota.day !== day) Object.assign(quota, { day, used: 0 });
        quota.used += 1;
      },
    },
  });
  rooms.set(id, r);
  r.hub.schedule(Date.now());
  return r;
}

const roomFor = (room) => rooms.get(room.id) ?? (room.private ? null : openRoom(room.id, room.kind, false));

// New sockets and rooms per address, like the Worker's ROOM_REQUESTS (60 a
// minute). Addresses are held in memory for that minute only.
const hits = new Map();
function limited(address) {
  const now = Date.now();
  const recent = (hits.get(address) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(address, recent);
  if (hits.size > 5000) for (const [a, list] of hits) if (now - list.at(-1) > 60_000) hits.delete(a);
  return recent.length > 60;
}

// ---------------------------------------------------------------- HTTP
function send(res, status, body, type = "application/json; charset=utf-8", extra = {}) {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...SECURITY_HEADERS, ...extra });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
const failure = (res, code, status, extra, message = ERRORS[code]) => send(res, status, { error: code, message }, undefined, extra);

function readBody(req, max) {
  return new Promise((resolve) => {
    let text = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      text += chunk;
      if (text.length > max) {
        resolve(null);
        req.destroy();
      }
    });
    req.on("end", () => resolve(text));
    req.on("error", () => resolve(null));
  });
}

/** A file from this folder or _shared/, never server code, dotfiles or a path outside them. */
function staticFile(urlPath) {
  let clean;
  try {
    clean = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (/[\\\0]/.test(clean) || clean.split("/").some((part) => part.startsWith("."))) return null;
  if (clean === "/" || clean === "/index.html") return path.join(here, "index.html");
  const rest = clean.startsWith("/demos/_shared/") ? clean.slice(14) : clean.startsWith("/_shared/") ? clean.slice(8) : null;
  if (rest != null) return /\.(js|svg|css)$/.test(rest) ? path.join(shared, ...rest.split("/").filter(Boolean)) : null;
  const name = clean.slice(1);
  if (/^pro\/[^/]+$/.test(name)) return isProFile(name.slice(4)) ? path.join(here, "pro", name.slice(4)) : null;
  if (name.includes("/") || !isPageFile(name) || name === "mode.js") return null;
  return path.join(here, name);
}

/** A server plugin's route, run here with its storage. True when it answered. */
async function plugged(req, res, url, cors = {}) {
  const found = PLUGINS.length ? matchRoute(PLUGINS, req.method, url.pathname) : null;
  if (!found) return false;
  if (limited(req.socket.remoteAddress)) return failure(res, "rate", 429, { "retry-after": "60", ...cors }), true;
  const body = req.method === "GET" || req.method === "HEAD" ? "" : await readBody(req, 4096);
  if (body == null) return failure(res, "bad", 413, cors), true;
  const where = { plug: hallPlug, env, now: Date.now(), lobby: () => ({ ...lobby.view(Date.now()), all: lobby.all(Date.now()) }) };
  if (found.route.scope === "room") {
    const room = parseRoom(url.searchParams.get("room"));
    const r = room && rooms.get(room.id);
    if (!r) return failure(res, room ? "closed" : "bad", room ? 404 : 400, cors), true;
    Object.assign(where, { plug: r.hub.plug, hub: r.hub });
  }
  const out = await runRoute(found, { method: req.method, url: url.href, headers: routeHeaders((name) => req.headers[name]), body }, where);
  res.writeHead(out.status, { ...SECURITY_HEADERS, ...out.headers, ...cors });
  res.end(out.body);
  return true;
}

async function route(req, res) {
  const own = `http://${req.headers.host ?? `${hostname}:${port}`}`;
  const url = new URL(req.url ?? "/", own);
  const p = url.pathname;
  if (p.startsWith("/api/")) {
    const origin = req.headers.origin;
    if (!originAllowed(origin, own, originList(env.ALLOWED_ORIGINS))) return failure(res, "origin", 403);
    const cors = origin && origin !== own ? { "access-control-allow-origin": origin, vary: "Origin" } : {};
    if (req.method === "OPTIONS") {
      res.writeHead(204, { ...cors, "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type", "access-control-max-age": "600" });
      return res.end();
    }
    if (await plugged(req, res, url, cors)) return;
    if (p === "/api/health") return send(res, 200, { ok: true, app: "lamplit", version: "local", protocol: PROTOCOL }, undefined, cors);
    if (p === "/api/lobby") return send(res, 200, lobby.view(Date.now()), undefined, { ...cors, "cache-control": "public, max-age=5" });
    if (p === "/api/seat") {
      const kind = validKind(url.searchParams.get("kind"));
      if (!kind) return failure(res, "bad", 400, cors, "Which kind of room?");
      if (limited(req.socket.remoteAddress)) return failure(res, "rate", 429, { "retry-after": "60", ...cors });
      return send(res, 200, { room: lobby.seat(kind, Date.now()) }, undefined, cors);
    }
    if (p === "/api/private") {
      if (req.method !== "POST") return failure(res, "bad", 405, { allow: "POST", ...cors });
      const text = await readBody(req, 256);
      if (text == null) return failure(res, "bad", 413, cors);
      let kind = null;
      try {
        kind = validKind(JSON.parse(text || "{}").kind);
      } catch {
        /* not JSON */
      }
      if (!kind) return failure(res, "bad", 400, cors, "Which kind of room?");
      if (limited(req.socket.remoteAddress)) return failure(res, "rate", 429, { "retry-after": "60", ...cors });
      let id;
      do id = privateCode(crypto.getRandomValues(new Uint8Array(6)));
      while (rooms.has(id));
      openRoom(id, kind, true);
      return send(res, 201, { room: id }, undefined, cors);
    }
    if (p === "/api/live") return failure(res, "bad", 426, { upgrade: "websocket", ...cors }, "This address takes a WebSocket.");
    return failure(res, "bad", 404, cors, "No such address.");
  }
  if (p === "/mode.js")
    return send(res, 200, modeSource({ rooms: "", ticket: env.TICKET_URL || null, signin: env.SIGNIN_URL || null }), TYPES[".js"]);
  if (await plugged(req, res, url)) return;
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method not allowed\n", TYPES[".txt"], { allow: "GET, HEAD" });
  if (p === "/timer") {
    res.writeHead(301, { location: "/timer/" });
    return res.end();
  }
  const page = pageFor(p, { origin: own, base: "/" });
  if (page) {
    const type = page.type ?? TYPES[".html"];
    const html = type.startsWith("text/html") ? { "content-security-policy": pageCsp(), ...PAGE_HEADERS } : {};
    if (type.startsWith("text/html")) page.body = plugPage(PLUGINS, page.body, { kind: "timer", url, env });
    return send(res, page.status ?? 200, page.body, type, { "cache-control": "no-cache", ...html, ...(page.headers ?? {}) });
  }
  if (vendor.has(p)) return send(res, 200, vendor.get(p), TYPES[path.extname(p)] ?? "application/octet-stream", { "cache-control": "max-age=3600" });
  const file = staticFile(p);
  if (!file || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, "Not found\n", TYPES[".txt"]);
  let bytes = readFileSync(file);
  if (file.endsWith(".html")) {
    const host = req.headers.host ?? `${hostname}:${port}`;
    if (PLUGINS.length) bytes = Buffer.from(plugPage(PLUGINS, bytes.toString("utf8"), { kind: "index", url, env }));
    const csp = pageCsp({ hashes: await scriptHashes(bytes.toString("utf8")), connect: [`ws://${host}`, `wss://${host}`, originOf(env.TICKET_URL)] });
    return send(res, 200, req.method === "HEAD" ? "" : bytes, TYPES[".html"], { "cache-control": "no-cache", "content-security-policy": csp, ...PAGE_HEADERS });
  }
  return send(res, 200, req.method === "HEAD" ? "" : bytes, TYPES[path.extname(file)] ?? "application/octet-stream", { "cache-control": "no-cache" });
}

const server = createServer((req, res) => {
  route(req, res).catch((error) => {
    console.error(error);
    if (!res.headersSent) send(res, 500, { error: "bad", message: "Something went wrong here." });
    else res.end();
  });
});

// ---------------------------------------------------------------- WebSocket
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_MESSAGE = 16 * 1024; // hard cap while reading; the room closes anything over 2 KB (1009)

server.on("upgrade", async (req, socket, head) => {
  const reject = (status, text, extra = "") =>
    socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n${extra}\r\n`);
  socket.on("error", () => socket.destroy());
  const own = `http://${req.headers.host ?? `${hostname}:${port}`}`;
  let url;
  try {
    url = new URL(req.url ?? "/", own);
  } catch {
    return reject(400, "Bad Request");
  }
  const key = req.headers["sec-websocket-key"] ?? "";
  if (url.pathname !== "/api/live" || req.method !== "GET") return reject(404, "Not Found");
  if (req.headers.upgrade?.toLowerCase() !== "websocket" || !/^[A-Za-z0-9+/]{22}==$/.test(key)) return reject(400, "Bad Request");
  if (req.headers["sec-websocket-version"] !== "13") return reject(426, "Upgrade Required", "Sec-WebSocket-Version: 13\r\n");
  if (!originAllowed(req.headers.origin, own, originList(env.ALLOWED_ORIGINS))) return reject(403, "Forbidden");
  const room = parseRoom(url.searchParams.get("room"));
  if (!room) return reject(400, "Bad Request");

  let sit = url.searchParams.get("watch") === "1" ? "watch" : "ok";
  let player = null;
  if (sit === "ok" && env.TICKET_SECRET) {
    player = await readTicket(env.TICKET_SECRET, url.searchParams.get("ticket"));
    if (!player) sit = "ticket";
  }
  if (sit === "ok" && dailyCap(env.DAILY_CAP) && quotaUsed() >= dailyCap(env.DAILY_CAP)) sit = "busy";
  if (socket.destroyed) return;
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${createHash("sha1").update(key + GUID).digest("base64")}\r\n\r\n`,
  );
  socket.setNoDelay(true);
  // Turned away after the handshake, so the page can read why.
  const refuse = (code, message) => {
    const sock = wrap(socket, head, { message: () => {}, closed: () => {} });
    sock.sendText(JSON.stringify({ t: "err", code, message: message ?? ERRORS[code] }));
    sock.close(1008, code);
  };
  if (limited(req.socket.remoteAddress)) return refuse("rate");
  const r = roomFor(room);
  if (!r) return refuse("closed", "No room with that code is open.");
  const sock = wrap(socket, head, {
    message: (text) => r.hub.receive(sock, text),
    closed: () => {
      r.hub.closed(sock);
      r.socks.delete(sock);
    },
  });
  r.socks.set(sock, null);
  r.hub.open(sock, { sit, player, country: null });
});

const validCloseCode = (c) => (c >= 1000 && c <= 1003) || (c >= 1007 && c <= 1011) || (c >= 3000 && c <= 4999);

/** A server-side WebSocket: text frames, fragments, ping/pong, close, strict checks. */
function wrap(socket, head, on) {
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  let buffer = head?.length ? Buffer.from(head) : Buffer.alloc(0);
  let parts = [];
  let size = 0;
  let kind = 0; // opcode of the message being assembled, 0 when none
  let open = true;
  let finished = false;
  const frame = (opcode, payload) => {
    const n = payload.length;
    const top = n < 126 ? Buffer.from([0x80 | opcode, n]) : Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]);
    if (n >= 65536) {
      const big = Buffer.alloc(10);
      big[0] = 0x80 | opcode;
      big[1] = 127;
      big.writeBigUInt64BE(BigInt(n), 2);
      return Buffer.concat([big, payload]);
    }
    return Buffer.concat([top, payload]);
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    open = false;
    clearInterval(beat);
    on.closed();
  };
  const sock = {
    last: Date.now(),
    sendText(text) {
      if (open && !socket.destroyed) socket.write(frame(1, Buffer.from(text, "utf8")));
    },
    close(code = 1000, why = "") {
      if (!open) return;
      open = false;
      const reason = Buffer.from(String(why).slice(0, 100), "utf8");
      const body = Buffer.alloc(2 + reason.length);
      body.writeUInt16BE(validCloseCode(code) ? code : 1000);
      reason.copy(body, 2);
      if (!socket.destroyed) socket.end(frame(8, body));
      setTimeout(() => socket.destroy(), 2000).unref();
      finish();
    },
  };
  const fail = (code, why) => sock.close(code, why);
  // The page pings every 30 s; a connection silent for 75 s is gone.
  const beat = setInterval(() => {
    if (Date.now() - sock.last > 75_000) return socket.destroy();
    if (open) socket.write(frame(9, Buffer.alloc(0)));
  }, 30_000);
  beat.unref();
  const read = () => {
    while (open && buffer.length >= 2) {
      const fin = (buffer[0] & 0x80) !== 0;
      const opcode = buffer[0] & 0x0f;
      let len = buffer[1] & 0x7f;
      let at = 2;
      if (buffer[0] & 0x70) return fail(1002, "Reserved bits set");
      if (!(buffer[1] & 0x80)) return fail(1002, "Clients must mask frames");
      if (![0, 1, 2, 8, 9, 10].includes(opcode)) return fail(1002, "Unknown opcode");
      if (opcode >= 8 && (!fin || len > 125)) return fail(1002, "Bad control frame");
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        const big = buffer.readBigUInt64BE(2);
        if (big > BigInt(MAX_MESSAGE)) return fail(1009, "Message too big");
        len = Number(big);
        at = 10;
      }
      if (len > MAX_MESSAGE) return fail(1009, "Message too big");
      if (buffer.length < at + 4 + len) return;
      const mask = buffer.subarray(at, at + 4);
      const payload = Buffer.from(buffer.subarray(at + 4, at + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      buffer = buffer.subarray(at + 4 + len);
      sock.last = Date.now();
      if (opcode === 8) {
        if (payload.length === 1) return fail(1002, "Bad close frame");
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
        return sock.close(validCloseCode(code) ? code : 1002, ""); // echo the close
      }
      if (opcode === 9) {
        socket.write(frame(10, payload));
        continue;
      }
      if (opcode === 10) continue;
      if (opcode === 0 && !kind) return fail(1002, "Continuation without a start");
      if (opcode !== 0 && kind) return fail(1002, "Expected a continuation");
      if (opcode !== 0) kind = opcode;
      parts.push(payload);
      size += payload.length;
      if (size > MAX_MESSAGE) return fail(1009, "Message too big");
      if (!fin) continue;
      const whole = Buffer.concat(parts);
      const type = kind;
      parts = [];
      size = 0;
      kind = 0;
      if (type === 2) return fail(1003, "Text frames only");
      let text;
      try {
        text = utf8.decode(whole);
      } catch {
        return fail(1007, "Frames must be UTF-8");
      }
      on.message(text);
    }
  };
  socket.on("data", (chunk) => {
    if (!open) return;
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
    read();
  });
  socket.on("close", finish);
  socket.on("end", finish);
  socket.on("error", finish);
  if (buffer.length) queueMicrotask(read);
  return sock;
}

server.listen(port, hostname, () => {
  const shown = hostname === "0.0.0.0" ? "127.0.0.1" : hostname;
  console.log(`${CONFIG.brand.name} is running, with live rooms.`);
  console.log(`  On this computer:  http://${shown}:${port}/`);
  if (hostname === "0.0.0.0") {
    for (const list of Object.values(networkInterfaces()))
      for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) console.log(`  On your network:   http://${a.address}:${port}/`);
  } else console.log("  Add --host 0.0.0.0 to let phones on your Wi-Fi join.");
  if (!vendor.size) console.log("  Without three.js the rooms cannot draw: see --vendor.");
  if (env.TICKET_SECRET) console.log("  TICKET_SECRET is set: sitting down needs a signed ticket.");
  if (env.ADMIN_TOKEN && PLUGINS.some((p) => p.id === "host"))
    console.log(env.ADMIN_TOKEN.length >= 16 ? "  ADMIN_TOKEN is set: the owner's dashboard is at /host." : "  ADMIN_TOKEN is under 16 characters: no dashboard.");
  console.log("Stop with Ctrl+C. Rooms end when the server stops.");
});
