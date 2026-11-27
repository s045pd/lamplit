/*! Lamplit 1.4.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// Lamplit's core, tested where it lives: the wall-time timer, the name
// filter, the looks and the wire protocol, one study room (hub.js) on a fake
// clock, the lobby, and the seat tickets a site signs. No network, nothing to
// install:  npm test   (Node.js 22 or later)

import assert from "node:assert/strict";
import { test } from "node:test";

// stage.js reads the page's address and motion setting when it loads
globalThis.location ??= { search: "" };
globalThis.matchMedia ??= () => ({ matches: false });

const Timer = await import("../app/timer.js");
const { cleanName, generatedName, validCountry, NAME_MAX } = await import("../app/names.js");
const { LOOK_RANGES, cleanLook, randomLook, ID_ALPHABET, parseRoom } = await import("../app/protocol.js");
const { Hub, Lobby, signTicket, readTicket, originAllowed } = await import("../app/hub.js");
const { createSample, SAMPLE_EPOCH } = await import("../app/sim.js");
const CONFIG = (await import("../app/config.js")).default;
const { seeded } = await import("../_shared/stage.js");

const MIN = 60_000;
const LOOK = { skin: 1, hair: 2, hairColor: 3, top: 1, topColor: 4, extra: 0 };

test("a focus block runs out into a break, even in a tab that slept through it", () => {
  const t0 = 1_800_000_000_000;
  let s = Timer.start(Timer.createTimer({ focus: 25, rest: 5, long: 15 }), t0);
  assert.equal(Timer.format(Timer.remaining(s, t0)), "25:00");
  assert.equal(Timer.format(Timer.remaining(s, t0 + 61_000)), "23:59");
  // asleep for 40 minutes: the focus block and the break both ended, in order,
  // and the next block waits for you to start it
  const { state, events } = Timer.tick(s, t0 + 40 * MIN);
  assert.deepEqual(events.map((e) => e.type), ["focus-done", "break-done"]);
  assert.deepEqual([events[0].at, events[1].at], [t0 + 25 * MIN, t0 + 30 * MIN]);
  assert.equal(state.phase, "focus");
  assert.equal(state.running, false);
  s = Timer.pause(Timer.start(Timer.createTimer({ focus: 25, rest: 5 }), t0), t0 + MIN);
  assert.equal(Timer.remaining(s, t0 + 60 * MIN), 24 * MIN, "paused time never counts");
});

test("names: clean, short, no links, no slurs, and no Scunthorpe problem", () => {
  assert.equal(cleanName("  Mia   from  Lyon "), "Mia from Lyon");
  assert.equal(cleanName("Scunthorpe"), "Scunthorpe");
  assert.equal(cleanName("Dickens fan"), "Dickens fan");
  for (const bad of ["", "   ", "www.example.com", "http//x", "sh1t"]) assert.equal(cleanName(bad), null, bad);
  assert.equal(cleanName("Ana\u202e\u200b"), "Ana", "invisible and bidirectional characters are dropped");
  assert.ok(Array.from(cleanName("x".repeat(80))).length <= NAME_MAX);
  assert.ok(cleanName(generatedName(seeded(7))), "a generated name passes its own filter");
  assert.equal(validCountry("XX"), null);
  assert.equal(validCountry("BR"), "BR");
});

test("looks stay inside the ranges the figures draw, and hostile looks are refused", () => {
  const rng = seeded(3);
  for (let i = 0; i < 200; i++) {
    const look = randomLook(rng);
    for (const [k, n] of Object.entries(LOOK_RANGES)) assert.ok(look[k] >= 0 && look[k] < n, k);
    assert.deepEqual(cleanLook(look), look);
  }
  assert.equal(cleanLook({ ...LOOK, skin: 99 }), null);
  assert.equal(cleanLook({ ...LOOK, hair: "2" }), null);
  assert.equal(parseRoom("library-2")?.shard, 2);
  assert.equal(parseRoom("p-K7Q2MX")?.private, true);
  assert.equal(parseRoom("../etc"), null);
});

test("the sample room is the same every time and never seats two people at one desk", () => {
  for (const room of CONFIG.rooms) {
    const a = createSample(CONFIG, room.id, room.seats, SAMPLE_EPOCH);
    const b = createSample(CONFIG, room.id, room.seats, SAMPLE_EPOCH);
    assert.deepEqual(a.people, b.people);
    for (let t = 5; t <= 2 * 3600; t += 5) {
      assert.deepEqual(a.advance(t), b.advance(t));
      const seats = a.people.map((p) => p.seat);
      assert.equal(new Set(seats).size, seats.length, `${room.id} at ${t}s: one person per desk`);
    }
  }
});

/** One room on a fake clock with fake sockets. */
function room({ cap = 4 } = {}) {
  const clock = { now: 1_800_000_000_000 };
  const socks = new Map();
  const out = new Map();
  let n = 0;
  const transport = {
    send: (c, text) => out.get(c)?.push(text),
    close: (c) => socks.delete(c),
    conns: () => [...socks].map(([conn, info]) => ({ conn, info, last: clock.now })),
    info: (c) => socks.get(c) ?? null,
    bind: (c, info) => socks.has(c) && socks.set(c, JSON.parse(JSON.stringify(info))),
    save: () => {},
    wipe: () => {},
    wake: () => {},
    now: () => clock.now,
    fresh: () => {
      n += 1;
      return { id: Array.from({ length: 8 }, (_, i) => ID_ALPHABET[(n * 7 + i * 3) % 32]).join(""), token: `tok${String(n).padStart(21, "0")}`, seed: n };
    },
  };
  const hub = new Hub({ id: "library-1", kind: "library", cap, transport });
  const msgs = (c) => out.get(c).filter((x) => x !== "pong").map((x) => JSON.parse(x));
  const sit = (name) => {
    const c = {};
    socks.set(c, null);
    out.set(c, []);
    hub.open(c, { sit: "ok" });
    hub.receive(c, JSON.stringify({ t: "hi", profile: { name, look: LOOK, flag: null, subject: 0 } }));
    return c;
  };
  return { hub, clock, sit, msgs, transport, socks };
}

test("a room seats people at different desks, tells everyone, and refuses the fifth at a four-desk room", () => {
  const r = room({ cap: 4 });
  const a = r.sit("Ana");
  const b = r.sit("Ben");
  const you = (c) => r.msgs(c).filter((m) => m.t === "room").at(-1);
  assert.notEqual(you(a).you, you(b).you);
  assert.ok(r.msgs(a).some((m) => m.t === "join" && m.person.name === "Ben"), "Ana hears Ben sit down");
  r.sit("Cy");
  r.sit("Di");
  const e = r.sit("Ed");
  assert.equal(r.msgs(e).filter((m) => m.t === "err").at(-1)?.code, "full");
});

test("a room refuses a name the filter blocks, and cheers have a cooldown", () => {
  const r = room();
  const a = r.sit("Ana");
  const b = r.sit("Ben");
  r.sit("www.spam.com");
  assert.ok(!r.msgs(a).some((m) => m.t === "join" && /spam/.test(m.person?.name ?? "")), "a blocked name is never shown");
  const ben = r.msgs(b).filter((m) => m.t === "room").at(-1).you;
  r.hub.receive(a, JSON.stringify({ t: "cheer", to: ben, kind: CONFIG.cheers[0].id }));
  r.hub.receive(a, JSON.stringify({ t: "cheer", to: ben, kind: CONFIG.cheers[0].id }));
  assert.equal(r.msgs(b).filter((m) => m.t === "cheer").length, 1, "one cheer per 8 s per sender");
});

test("the lobby hands out the fullest room with a free desk, then opens the next one", () => {
  const now = 1_800_000_000_000;
  const lobby = new Lobby({ now });
  const cap = CONFIG.rooms[0].seats;
  lobby.report({ room: "library-1", kind: "library", cap, count: cap, countries: [] }, now);
  lobby.report({ room: "library-2", kind: "library", cap, count: 3, countries: ["BR"] }, now);
  assert.equal(lobby.seat("library", now), "library-2");
  lobby.report({ room: "library-2", kind: "library", cap, count: cap, countries: [] }, now + 5000);
  assert.equal(lobby.seat("library", now + 30_000), "library-3");
  assert.equal(lobby.view(now + 30_000).online, cap * 2);
});

test("seat tickets: signed by your site, read by the rooms, refused when forged or expired", async () => {
  const secret = "a-long-test-secret-for-tickets";
  const now = Date.now();
  const ticket = await signTicket(secret, "player-0123456789", now / 1000 + 600);
  assert.equal(await readTicket(secret, ticket, now), "player-0123456789");
  assert.equal(await readTicket("another-secret-value", ticket, now), null);
  assert.equal(await readTicket(secret, ticket, now + 11 * MIN), null);
  assert.ok(originAllowed("https://my.site", "https://rooms.example", ["https://my.site"]));
  assert.ok(!originAllowed("https://evil.example", "https://rooms.example", ["https://my.site"]));
});

test("the hall has no plugins: both registries are empty, and a room runs without them", async () => {
  const { existsSync } = await import("node:fs");
  assert.deepEqual((await import("../app/plugins.js")).default, []);
  assert.deepEqual((await import("../app/plugins.server.mjs")).default, []);
  assert.equal(existsSync(new URL("../app/pro", import.meta.url)), false, "the commercial edition is not in this repository");
  const { createPlugins } = await import("../app/plugin-host.js");
  const host = createPlugins([], { config: CONFIG, params: new URLSearchParams(), mode: "sample", capture: false, live: null, store: null });
  assert.equal(host.count, 0);
  host.configure();
  host.emit("timer", { phase: "focus" });
  assert.equal(host.hello(), undefined);
  const r = room({ cap: 2 });
  const a = r.sit("Ada");
  r.hub.receive(a, JSON.stringify({ t: "x", p: "team", d: {} }));
  assert.equal(r.msgs(a).at(-1).t, "err", "nothing here takes plugin messages");
});
