/*! Lamplit 1.0.1 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// Lamplit: boot, the frame loop and the visit. It loads a room and the people
// in it (simulated on the sample build, real on a live host), runs the camera,
// the focus timer, the sound and the overlays (ui.js), and a seat in VR.
//
// Query parameters people can use: ?room=library|train|glass  ?preset=classic|deep|long
// Builder and capture parameters: ?shot=wide|phone|drift|seat (overlays off)
// ?seat=<id>  ?people=sample|none  ?quality=low  ?demo=seated  and, with ?capture=1, ?t=.

import * as THREE from "three";
import { createStage, captureMode, reducedMotion, fontsReady, seeded, hashSeed } from "../_shared/stage.js";
import { addVrEntry } from "../_shared/xr.js";
import CONFIG from "./config.js";
import MODE from "./mode.js";
import { detectQuality, drawsInSoftware, createRenderer, createPost, makeKit, pickPixelRatio } from "./hall.js";
import { createSample, SAMPLE_EPOCH } from "./sim.js";
import * as Timer from "./timer.js";
import { cleanName, generatedName } from "./names.js";
import { LOOK_RANGES, cleanLook, randomLook } from "./protocol.js";
import { createUI, personLine } from "./ui.js";

const params = new URLSearchParams(location.search);
const canvas = document.getElementById("scene");
const loader = document.getElementById("loader");
const loaderStep = document.getElementById("loader-step");
const loaderFill = document.getElementById("loader-fill");
if (captureMode) document.documentElement.classList.add("capture");

const LIVE = MODE?.live ?? null;
const devShot = params.has("shot");
const MINUTE = 60_000;
const ROOM_MODULES = {
  library: () => import("./room-library.js"),
  train: () => import("./room-train.js"),
  glass: () => import("./room-glass.js"),
};
const roomInfo = (id) => CONFIG.rooms.find((r) => r.id === id) ?? CONFIG.rooms[0];
const freshSeed = () => hashSeed(`${Date.now()}:${performance.now()}`);

const progress = (step, fraction) => {
  if (loaderStep) loaderStep.textContent = step;
  if (loaderFill) loaderFill.style.width = `${Math.round(fraction * 100)}%`;
};

// ------------------------------------------------------------- storage
// Only conveniences live in the browser (your desk card, your sound levels);
// a private window or blocked storage simply starts fresh.
const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(`lamplit:${key}`);
      return v ? JSON.parse(v) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`lamplit:${key}`, JSON.stringify(value));
    } catch {
      /* storage is off: nothing to keep */
    }
  },
};

function clampInt(v, lo, hi, fallback) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}

function defaultProfile() {
  const rng = seeded(captureMode ? 20261126 : freshSeed());
  return {
    name: generatedName(rng),
    look: randomLook(rng),
    subject: 0,
    preset: CONFIG.presets[0].id,
    custom: { focus: 40, rest: 8 },
    flag: false,
  };
}

function loadProfile() {
  const base = defaultProfile();
  if (captureMode) return base;
  const saved = store.get("profile", null);
  if (!saved || typeof saved !== "object") return base;
  const name = typeof saved.name === "string" ? cleanName(saved.name) : null;
  const lim = CONFIG.limits;
  return {
    name: name ?? base.name,
    look: cleanLook(saved.look) ?? base.look,
    subject: Number.isInteger(saved.subject) && saved.subject >= 0 && saved.subject < CONFIG.subjects.length ? saved.subject : 0,
    preset: [...CONFIG.presets.map((p) => p.id), "custom"].includes(saved.preset) ? saved.preset : base.preset,
    custom: {
      focus: clampInt(saved.custom?.focus, lim.focusMin, lim.focusMax, 40),
      rest: clampInt(saved.custom?.rest, lim.restMin, lim.restMax, 8),
    },
    flag: Boolean(saved.flag),
  };
}

function presetOf(profile) {
  if (profile.preset === "custom")
    return { focus: profile.custom.focus, rest: profile.custom.rest, long: Math.min(60, profile.custom.rest * 3) };
  return CONFIG.presets.find((p) => p.id === profile.preset) ?? CONFIG.presets[0];
}

// ------------------------------------------------------------------ camera

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const UP = new THREE.Vector3(0, 1, 0);
const REF_ASPECT = 16 / 10;

/** Keep a shot's horizontal field when the screen is narrower than it was framed for. */
function fitFov(fov, aspect, ref = REF_ASPECT) {
  if (aspect >= ref) return fov;
  const h = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) * ref);
  return Math.min(80, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(h / 2) / aspect)));
}

function createRig(camera) {
  const pose = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40 };
  const goal = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40 };
  const offset = { yaw: 0, pitch: 0, dolly: 0, idle: 99 };
  const arm = new THREE.Vector3();
  const sph = new THREE.Spherical();
  let curves = null;
  let settled = false;
  const rig = {
    mode: "drift",
    room: null,
    seat: null,
    setRoom(room) {
      rig.room = room;
      const keys = room.shots.drift;
      curves = {
        pos: new THREE.CatmullRomCurve3(keys.map((k) => V(k.pos)), true, "centripetal"),
        look: new THREE.CatmullRomCurve3(keys.map((k) => V(k.look)), true, "centripetal"),
        fov: keys.map((k) => k.fov),
        period: keys.length * 16,
      };
      settled = false;
    },
    /** Jump instead of easing on the next frame (a new room, back from VR). */
    snap() {
      settled = false;
    },
    target(t, aspect) {
      const room = rig.room;
      let shot;
      if (rig.mode === "seat" && rig.seat) shot = room.seatView(rig.seat);
      else if (rig.mode === "wide" || rig.mode === "phone") shot = room.shots[rig.mode];
      else if (rig.mode === "hero") shot = aspect < 0.8 ? room.shots.phone : room.shots.wide;
      if (shot) {
        goal.pos.copy(V(shot.pos));
        goal.look.copy(V(shot.look));
        goal.fov = shot.fov;
        if (rig.mode === "seat" && aspect < 0.8) {
          // A phone's tall frame would fill its lower half with the back of
          // your own head: step back and up a little, so your figure sits low
          // in the frame and the desk, the person opposite and the room show.
          arm.copy(goal.pos).sub(goal.look).setY(0).setLength(0.3);
          goal.pos.add(arm);
          goal.pos.y += 0.2;
          goal.look.y -= 0.12;
        }
        if (rig.mode === "hero") {
          // the poster's frame, breathing: a slow sway and push-in around it
          const w = (t * Math.PI * 2) / 48;
          arm.copy(goal.pos).sub(goal.look).applyAxisAngle(UP, Math.sin(w) * 0.045);
          arm.multiplyScalar(1 - 0.035 * (1 - Math.cos(w)));
          goal.pos.copy(goal.look).add(arm);
        }
      } else {
        const u = (((t / curves.period) % 1) + 1) % 1;
        curves.pos.getPointAt(u, goal.pos);
        curves.look.getPointAt(u, goal.look);
        const f = u * curves.fov.length;
        const i = Math.floor(f) % curves.fov.length;
        const j = (i + 1) % curves.fov.length;
        const s = f - Math.floor(f);
        goal.fov = curves.fov[i] + (curves.fov[j] - curves.fov[i]) * (s * s * (3 - 2 * s));
      }
      // the visitor's own look-around, eased back after a while
      if (offset.yaw || offset.pitch || offset.dolly) {
        arm.copy(goal.pos).sub(goal.look);
        sph.setFromVector3(arm);
        sph.theta += offset.yaw;
        sph.phi = THREE.MathUtils.clamp(sph.phi + offset.pitch, 0.25, 1.45);
        sph.radius = THREE.MathUtils.clamp(sph.radius * Math.exp(offset.dolly), 0.6, 40);
        goal.pos.copy(goal.look).add(arm.setFromSpherical(sph));
        const b = room.bounds;
        goal.pos.set(
          THREE.MathUtils.clamp(goal.pos.x, b.min[0], b.max[0]),
          THREE.MathUtils.clamp(goal.pos.y, b.min[1], b.max[1]),
          THREE.MathUtils.clamp(goal.pos.z, b.min[2], b.max[2]),
        );
      }
      goal.fov = fitFov(goal.fov, aspect);
      return goal;
    },
    update(t, dt, aspect) {
      const want = rig.target(t, aspect);
      if (captureMode || !settled || reducedMotion) {
        pose.pos.copy(want.pos);
        pose.look.copy(want.look);
        pose.fov = want.fov;
        settled = true;
      } else {
        const k = 1 - Math.exp(-dt * 2.2);
        pose.pos.lerp(want.pos, k);
        pose.look.lerp(want.look, k);
        pose.fov += (want.fov - pose.fov) * k;
      }
      offset.idle += dt;
      if (offset.idle > 8 && !captureMode) {
        const back = 1 - Math.exp(-dt * 0.6);
        offset.yaw -= offset.yaw * back;
        offset.pitch -= offset.pitch * back;
        offset.dolly -= offset.dolly * back;
      }
      camera.position.copy(pose.pos);
      camera.fov = pose.fov;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      camera.lookAt(pose.look);
    },
    nudge(dyaw, dpitch, ddolly = 0) {
      offset.yaw += dyaw;
      offset.pitch += dpitch;
      offset.dolly = THREE.MathUtils.clamp(offset.dolly + ddolly, -1.2, 1);
      offset.idle = 0;
    },
  };
  return rig;
}

const NO_CROWD = {
  group: new THREE.Group(),
  set() {},
  upsert() {},
  remove() {},
  pulse() {},
  pick: () => null,
  anchor: (id, v = new THREE.Vector3()) => v,
  update() {},
  labels() {},
  detail() {},
  portrait: () => null,
  dispose() {},
};

// -------------------------------------------------------------------- boot

async function boot() {
  let renderer;
  try {
    renderer = createRenderer(canvas);
  } catch {
    document.getElementById("fallback").hidden = false;
    loader?.remove();
    return;
  }
  const quality = detectQuality(renderer);
  const soft = drawsInSoftware(renderer);
  const kit = makeKit(renderer, quality);
  const post = createPost(renderer, quality, soft);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
  post.setScene(scene, camera);
  const rig = createRig(camera);
  const stage = createStage({ duration: 0, loop: false, still: 6 });
  const noPeople = params.get("people") === "none";
  const peopleModule = noPeople ? null : await import("./people.js").catch((e) => (console.warn(e), null));

  // The visit. `people` is everyone the crowd shows (simulated or live), by id.
  const app = {
    roomId: ROOM_MODULES[params.get("room")] ? params.get("room") : CONFIG.rooms[0].id,
    room: null,
    crowd: NO_CROWD,
    sample: null,
    sampleT0: 0,
    epoch: captureMode ? SAMPLE_EPOCH : Date.now(),
    people: new Map(),
    me: null,
    timer: null,
    waitingSince: 0,
    profile: loadProfile(),
    seated: false,
    live: null,
    liveRoom: null,
    // a private room's code from an invite link (?private=p-K7Q2MX), live only
    privateRoom: LIVE && /^p-[A-HJ-NP-Z2-9]{6}$/.test(params.get("private") ?? "") ? params.get("private") : null,
    sound: null,
    soundOn: store.get("sound", true),
    mix: { ...CONFIG.mix, ...store.get("mix", {}) },
    lastToast: 0,
    building: null,
  };
  const wantPreset = params.get("preset");
  if (CONFIG.presets.some((p) => p.id === wantPreset)) app.profile.preset = wantPreset;
  // the timer pages link in with their own lengths (?preset=deep&focus=52&rest=17)
  const wantFocus = Number(params.get("focus"));
  if (params.has("focus") && Number.isInteger(wantFocus) && wantFocus >= CONFIG.limits.focusMin && wantFocus <= CONFIG.limits.focusMax) {
    const r = Number(params.get("rest"));
    const rest = Number.isInteger(r) && r >= CONFIG.limits.restMin && r <= CONFIG.limits.restMax ? r : presetOf(app.profile).rest;
    const same = CONFIG.presets.find((p) => p.focus === wantFocus && p.rest === rest);
    if (same) app.profile.preset = same.id;
    else Object.assign(app.profile, { preset: "custom", custom: { focus: wantFocus, rest } });
  }

  /** Wall-clock (or the room server's) time in ms; a pure function of the stage clock while capturing. */
  const now = () => (captureMode ? app.epoch + stage.time * 1000 : app.live ? app.live.now() : Date.now());

  // ------------------------------------------------------------ overlays
  const ui = createUI({
    config: CONFIG,
    mode: LIVE ? "live" : "sample",
    capture: captureMode,
    looks: {
      LOOKS: peopleModule?.LOOKS ?? LOOK_RANGES,
      LOOK_LABELS: peopleModule?.LOOK_LABELS,
      swatch: peopleModule?.swatch,
    },
    onAction: (name, value) => actions[name]?.(value),
  });
  if (devShot) ui.hidden(true);
  if (!document.fullscreenEnabled) ui.hideFullscreen();
  ui.setRoom(app.roomId);
  ui.setSound(false);
  ui.setLabels("near");
  const portrait = (look, size) => app.crowd.portrait?.(look, size) ?? null;

  // ------------------------------------------------------------ the room
  async function loadRoom(id) {
    const info = roomInfo(id);
    if (app.room) {
      loader?.classList.remove("is-done");
      progress(`Walking to ${info.title}`, 0.3);
      ui.hidePerson();
      await new Promise((r) => setTimeout(r, 380));
    } else progress("Building the room", 0.2);
    const mod = await ROOM_MODULES[id]();
    const room = await mod.buildRoom(kit);
    if (app.room) {
      scene.remove(app.room.group, app.crowd.group);
      app.crowd.dispose();
      app.room.dispose();
    }
    app.roomId = id;
    app.room = room;
    scene.add(room.group);
    scene.background = room.background ?? null;
    scene.environment = room.environment ?? null;
    scene.fog = room.fog ?? null;
    post.setLook(room.look);
    rig.setRoom(room);
    progress("Seating everyone", 0.6);
    app.crowd = peopleModule ? peopleModule.createCrowd(kit, room) : NO_CROWD;
    app.crowd.labels(ui.labels);
    scene.add(app.crowd.group);
    app.people.clear();
    app.sample = null;
    if (!LIVE && !noPeople) {
      app.sampleT0 = stage.time;
      app.sample = createSample(CONFIG, id, room.seats.length, captureMode ? app.epoch : Date.now());
      for (const p of app.sample.people) show(p);
    }
    app.sound?.setTone(room.ambience?.tone ?? "library");
    app.sound?.setRain(room.ambience?.rain ?? 0);
    ui.setRoom(id);
    ui.setPrivate(app.privateRoom);
    updateCounts();
    if (LIVE) watchLive(id);
    loader?.classList.add("is-done");
    stage.render();
  }

  /** Put a person in the room, or move or update them. */
  function show(person) {
    const before = app.people.get(person.id);
    app.people.set(person.id, { ...person });
    if (before && before.seat !== person.seat && !occupiedBy(before.seat, person.id)) app.room.setOccupied(before.seat, false);
    // in VR your own figure stays out of the way of your eyes
    if (person.id !== vr.hidden) app.crowd.upsert(person);
    app.room.setOccupied(person.seat, true);
  }
  function hide(id) {
    const before = app.people.get(id);
    if (!before) return;
    app.people.delete(id);
    app.crowd.remove(id);
    if (!occupiedBy(before.seat, id)) app.room.setOccupied(before.seat, false);
    if (ui.personId === id) ui.hidePerson();
  }
  const occupiedBy = (seat, except) => [...app.people.values()].some((p) => p.seat === seat && p.id !== except);

  function updateCounts() {
    if (LIVE) return; // live counts come from the lobby
    const counts = {};
    for (const r of CONFIG.rooms) {
      const fill = Math.min(r.seats - 2, CONFIG.sample.fill[r.id] ?? 0);
      counts[r.id] = { count: r.id === app.roomId ? app.people.size : fill, cap: r.seats };
    }
    const online = Object.values(counts).reduce((a, c) => a + c.count, 0);
    ui.setCounts(counts, { online, countries: 9 });
  }

  // ------------------------------------------------------------- sitting
  function freeSeat() {
    const taken = new Set([...app.people.values()].map((p) => p.seat));
    const seats = app.room.seats.filter((s) => !taken.has(s.id));
    if (!seats.length) return null;
    // a desk near the middle of the room, so the view takes in the most
    let mx = 0;
    let mz = 0;
    for (const s of app.room.seats) {
      mx += s.x / app.room.seats.length;
      mz += s.z / app.room.seats.length;
    }
    return seats.reduce((best, s) => (Math.hypot(s.x - mx, s.z - mz) < Math.hypot(best.x - mx, best.z - mz) ? s : best));
  }

  /** What your own figure shows: focus while the timer runs, a break otherwise, away after a long wait. */
  function meState() {
    const t = app.timer;
    const at = now();
    if (!t) return { state: "focus", since: at };
    if (t.phase === "focus" && t.running) return { state: "focus", since: at - Timer.elapsed(t, at) };
    if (t.phase === "focus" && app.waitingSince && at - app.waitingSince > 10 * MINUTE)
      return { state: "away", since: app.waitingSince + 10 * MINUTE };
    if (t.phase === "focus") return { state: "break", since: app.waitingSince || at };
    return { state: "break", since: at - Timer.elapsed(t, at) };
  }

  function updateMe() {
    if (!app.me) return;
    const s = meState();
    const plan = app.timer?.focus ?? app.me.plan;
    if (s.state === app.me.state && Math.abs(s.since - app.me.since) < 1500 && plan === app.me.plan) return;
    app.me = { ...app.me, ...s, plan };
    show(app.me);
    app.live?.setState(app.me.state, app.me.since, app.me.plan);
  }

  async function sitDown() {
    const name = cleanName(app.profile.name);
    if (!name) {
      ui.setNameHint("That name can't be shown. Try another, or tap the arrows for one.", true);
      return;
    }
    app.profile.name = name;
    store.set("profile", app.profile);
    const preset = presetOf(app.profile);
    ensureSound(true);
    if (LIVE) {
      ui.setBusy("start", true);
      const ok = await sitLive().catch((e) => (console.warn(e), false));
      ui.setBusy("start", false);
      if (!ok) return;
    } else {
      const seat = freeSeat();
      if (!seat) {
        ui.toast("Every desk here is taken. Try another room.");
        return;
      }
      app.sample?.reserve(seat.id);
      // the simulation may have moved someone out of that seat
      for (const p of app.sample?.people ?? []) if (app.people.get(p.id)?.seat !== p.seat) show(p);
      app.me = { id: "me", seat: seat.id, name, look: app.profile.look, flag: null, subject: app.profile.subject, state: "focus", since: now(), plan: preset.focus, me: true };
      show(app.me);
      app.crowd.pulse("me", "arrive");
    }
    app.timer = Timer.start(Timer.createTimer(preset, { longEvery: CONFIG.longEvery }), now());
    app.waitingSince = 0;
    app.seated = true;
    rig.seat = app.room.seats[app.me.seat];
    setView("desk");
    ui.show("seated");
    refreshTimer();
    updateMe();
    app.sound?.chime("focus-start");
    ui.announce(`Focus block started: ${preset.focus} minutes.`);
  }

  function standUp(toSummary = true) {
    if (!app.seated) return;
    const { summary } = Timer.stop(app.timer, now());
    app.seated = false;
    app.timer = null;
    if (app.me) hide(app.me.id);
    app.me = null;
    rig.seat = null;
    rig.mode = "drift";
    document.title = TITLE;
    if (LIVE && app.live) {
      app.live.leave();
      watchLive(app.roomId);
    }
    if (toSummary) ui.summary({ ...summary, room: roomInfo(app.roomId).title });
    else ui.show("hall");
  }

  function setView(v) {
    rig.mode = v === "desk" && rig.seat && app.seated ? "seat" : "drift";
    ui.setView(v);
    stage.render();
  }

  // --------------------------------------------------------------- timer
  const TITLE = document.title;
  function refreshTimer() {
    const t = app.timer;
    if (!t) return;
    const at = now();
    const waiting = t.phase === "focus" && !t.running && Boolean(app.waitingSince);
    const left = waiting ? Timer.phaseLength(t, "focus") : Timer.remaining(t, at);
    ui.setTimer({
      phase: t.phase,
      running: t.running,
      remaining: left,
      progress: waiting ? 0 : Timer.progress(t, at),
      round: t.round,
      longEvery: t.longEvery,
      waiting,
    });
    if (!captureMode) {
      const label = waiting ? "Break's over" : t.phase === "focus" ? (t.running ? "Focus" : "Paused") : "Break";
      document.title = `${Timer.format(left)} · ${label} · ${CONFIG.brand.name}`;
    }
  }

  function tickTimer() {
    if (!app.timer) return;
    const at = now();
    const { state, events } = Timer.tick(app.timer, at);
    app.timer = state;
    for (const e of events) {
      if (e.type === "focus-done") {
        app.sound?.chime("focus-done");
        app.crowd.pulse("me", "done");
        if (app.me && app.live) app.live.done(e.minutes);
        const long = state.phase === "long";
        if (!captureMode) ui.toast(`<b>${e.minutes} minutes</b> done. ${long ? "Time for a long break." : "Take a short break."}`, { tone: "gold" });
        ui.announce(`Focus block done: ${e.minutes} minutes. ${long ? "Long break." : "Short break."}`);
      } else {
        app.sound?.chime("break-done");
        app.waitingSince = e.at;
        if (!captureMode) ui.toast("Break's over. Start the next block when you're ready.");
        ui.announce("Break over.");
      }
    }
    updateMe();
    refreshTimer();
  }

  // ---------------------------------------------------------------- sound
  async function ensureSound(fromGesture) {
    if (captureMode || !app.soundOn) return;
    if (!app.sound) {
      const mod = await import("./sound.js").catch(() => null);
      if (!mod?.createSound || app.sound) return;
      app.sound = mod.createSound({ mix: app.mix, seed: CONFIG.sample.seed });
      app.sound.setTone(app.room?.ambience?.tone ?? "library");
      app.sound.setRain(app.room?.ambience?.rain ?? 0);
    }
    if (fromGesture || app.sound.started) {
      await app.sound.start().catch(() => {});
      if (app.sound.started) {
        ui.setSound(true);
        ui.setMix(app.sound.levels?.() ?? app.mix);
        crowdActivity();
      }
    }
  }

  function crowdActivity() {
    if (!app.sound?.started) return;
    const out = { typing: 0, writing: 0, reading: 0 };
    for (const p of app.people.values()) {
      if (p.state !== "focus") continue;
      const s = CONFIG.subjects[p.subject] ?? "";
      if (/Coding|Work|Research|Design/.test(s)) out.typing++;
      else if (/Reading|Languages/.test(s)) out.reading++;
      else out.writing++;
    }
    app.sound.setCrowd?.(out);
  }

  // ------------------------------------------------------------ live mode
  async function liveClient() {
    if (app.live) return app.live;
    const mod = await import("./net.js").catch(() => null);
    if (!mod?.createLive) return null;
    app.live = mod.createLive(LIVE);
    bindLive(app.live);
    return app.live;
  }

  async function watchLive(kind) {
    const live = await liveClient();
    if (!live) {
      ui.setNote("The live rooms are not reachable right now.");
      return;
    }
    if (app.privateRoom) {
      app.liveRoom = app.privateRoom;
      if (!app.seated) live.connect(app.liveRoom, { watch: true });
      live.lobby().then(applyLobby).catch(() => {});
      return;
    }
    try {
      const lobby = await live.lobby();
      applyLobby(lobby);
      const shards = lobby.rooms.filter((r) => r.kind === kind).sort((a, b) => b.count - a.count);
      // watch the busiest shard; with nobody in, the first one (asking for a
      // seat would hold a desk for a moment, which watchers must not do)
      app.liveRoom = shards[0]?.id ?? `${kind}-1`;
      if (!app.seated) live.connect(app.liveRoom, { watch: true });
    } catch {
      ui.setNote("Couldn't reach the room server. Retrying shortly.");
    }
  }

  function applyLobby(lobby) {
    const counts = {};
    for (const r of CONFIG.rooms) {
      const shards = lobby.rooms.filter((s) => s.kind === r.id);
      counts[r.id] = shards.reduce((a, s) => a + s.count, 0);
    }
    ui.setCounts({}, { online: lobby.online, countries: lobby.countries });
    for (const r of CONFIG.rooms) {
      const node = document.querySelector(`[data-count="${r.id}"]`);
      if (node) node.textContent = counts[r.id] ? `${counts[r.id]} studying` : "Quiet: be the first";
    }
    privateCount();
  }

  /** In a private room the hall card counts who is in it, not the public rooms of its kind. */
  function privateCount() {
    if (!app.privateRoom) return;
    const node = document.querySelector(`[data-count="${app.roomId}"]`);
    if (node) node.textContent = app.people.size ? `${app.people.size} studying here` : "Quiet: be the first";
  }

  async function sitLive(retry = 0) {
    const live = await liveClient();
    if (!live) return false;
    const ticket = LIVE.ticket ? await live.ticket() : null;
    if (LIVE.ticket && !ticket) {
      const node = ui.toast(LIVE.signin ? "Sign in to take a seat; watching stays open to everyone. <a data-k=\"signin\">Sign in</a>" : "Sitting is closed right now.", { ms: 10000 });
      const a = node.querySelector("a");
      if (a && LIVE.signin) a.href = `${LIVE.signin}${LIVE.signin.includes("?") ? "&" : "?"}next=${encodeURIComponent(location.pathname + location.search)}`;
      return false;
    }
    const kind = app.roomId;
    const room = app.privateRoom ?? app.liveRoom ?? (await live.seatIn(kind));
    const profile = { name: app.profile.name, look: app.profile.look, flag: app.profile.flag ? "auto" : null, subject: app.profile.subject };
    const seated = once(live, "room");
    const failed = once(live, "err");
    live.connect(room, { watch: false, profile, ticket });
    const result = await Promise.race([seated.then(() => ({ ok: true })), failed, wait(12000).then(() => ({ code: "timeout" }))]);
    if (!result.ok) {
      if (result.code === "full" && retry < 2 && !app.privateRoom) {
        app.liveRoom = await live.seatIn(kind);
        return sitLive(retry + 1);
      }
      ui.toast(
        result.code === "ticket"
          ? "Your seat pass ran out. Reload the page and try again."
          : result.code === "full" && app.privateRoom
            ? "Every desk in this private room is taken."
            : "Couldn't get a seat just now. Try again in a moment.",
      );
      live.connect(app.liveRoom ?? room, { watch: true });
      return false;
    }
    const mine = live.people().find((p) => p.me);
    if (!mine) return false;
    app.me = { ...mine, me: true };
    return true;
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const once = (live, event) =>
    new Promise((resolve) => {
      const off = live.on(event, (data) => {
        off();
        resolve(data ?? {});
      });
    });

  /** Keep the address bar's room and invite code in step, so it can be shared. */
  function setAddress() {
    const q = new URLSearchParams(location.search);
    q.set("room", app.roomId);
    if (app.privateRoom) q.set("private", app.privateRoom);
    else q.delete("private");
    history.replaceState(null, "", `${location.pathname}?${q}`);
  }
  function enterPrivate(code) {
    app.privateRoom = code;
    app.liveRoom = code;
    setAddress();
    ui.setPrivate(code);
    if (!app.seated) app.live.connect(code, { watch: true });
  }
  function leavePrivate() {
    app.privateRoom = null;
    app.liveRoom = null;
    setAddress();
    ui.setPrivate(null);
    watchLive(app.roomId);
  }

  function bindLive(live) {
    live.on("room", (m) => {
      // an invite link names the room's kind; if it was edited, the room knows
      if (app.privateRoom && m?.kind && m.kind !== app.roomId && ROOM_MODULES[m.kind] && !app.seated && !app.building) {
        app.roomId = m.kind;
        setAddress();
        app.building = loadRoom(m.kind).finally(() => (app.building = null));
        return;
      }
      // the room's whole roster: drop who is gone, update the rest in place
      // (hiding everyone first would flicker every lamp off and on)
      const roster = new Set(live.people().map((p) => p.id));
      for (const id of [...app.people.keys()]) if (!roster.has(id)) hide(id);
      // after a reconnect your id and desk can change (the grace ran out and
      // the room gave you a new one): follow what the room says
      const mine = live.people().find((p) => p.me);
      if (app.seated && mine) {
        app.me = { ...app.me, ...mine, me: true };
        rig.seat = app.room.seats[mine.seat] ?? rig.seat;
        if (vr.hidden) vr.hidden = mine.id;
      }
      for (const p of live.people()) show(p.me ? { ...p, me: true } : p);
      privateCount();
    });
    live.on("join", ({ person }) => {
      show(person);
      app.crowd.pulse(person.id, "arrive");
      privateCount();
    });
    live.on("leave", ({ id }) => {
      hide(id);
      privateCount();
    });
    live.on("state", (m) => {
      const p = app.people.get(m.id);
      if (p) show({ ...p, state: m.state, since: m.since, plan: m.plan });
    });
    live.on("seat", (m) => {
      const p = app.people.get(m.id);
      if (p) show({ ...p, seat: m.seat });
    });
    live.on("done", (m) => {
      app.crowd.pulse(m.id, "done");
      const p = app.people.get(m.id);
      if (p && !p.me && now() - app.lastToast > 20000 && m.minutes >= 10) {
        app.lastToast = now();
        ui.toast(personLine(p.name, `finished ${m.minutes} minutes.`));
      }
    });
    live.on("cheer", (m) => {
      app.crowd.pulse(m.to, `cheer:${m.kind}`);
      const glyph = CONFIG.cheers.find((c) => c.id === m.kind)?.glyph ?? "";
      if (app.me && m.to === app.me.id) {
        const from = app.people.get(m.from);
        ui.toast(personLine(from?.name ?? "Someone", `sent you ${glyph}`));
        app.sound?.chime("cheer");
      }
    });
    live.on("err", (m) => {
      if (m.code === "closed" && app.privateRoom && !app.seated) {
        ui.toast("That private room has closed. Here are the public rooms.");
        leavePrivate();
      } else if (app.seated && ["full", "ticket", "busy"].includes(m.code)) {
        // a reconnect that found the desk gone: stand up and say so
        standUp(false);
        ui.toast("You were away long enough to lose your desk. Take a seat again when you're ready.");
      } else if (m.code === "rate") ui.toast("Slow down a little.");
      else if (m.code === "busy") ui.toast("The study hall is very full right now. You can still watch.");
    });
    live.on("status", (s) => {
      if (s === "closed" && app.seated) {
        standUp(false);
        ui.toast("You sat down somewhere else, so this desk is free again.");
      }
      ui.setNote(s === "reconnecting" ? "Reconnecting…" : s === "closed" ? "Disconnected. Reload to come back in." : "");
    });
    if (!captureMode)
      setInterval(() => {
        if (!app.seated && ui.stage === "hall" && !document.hidden) live.lobby().then(applyLobby).catch(() => {});
      }, 20000);
  }

  // -------------------------------------------------------------- actions
  const escapeText = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const actions = {
    room: (id) => {
      if (id === app.roomId || app.building || app.seated || app.privateRoom || !ROOM_MODULES[id]) return;
      app.building = loadRoom(id).finally(() => (app.building = null));
    },
    private: async () => {
      if (!LIVE || app.privateRoom || app.seated) return;
      const live = await liveClient();
      if (!live) return;
      ui.setBusy("private", true);
      try {
        enterPrivate(await live.makePrivate(app.roomId));
        ui.toast("Your private room is open. Copy the invite link and send it to your friends.", { ms: 8000 });
      } catch {
        ui.toast("Couldn't open a private room just now. Try again in a moment.");
      } finally {
        ui.setBusy("private", false);
      }
    },
    "invite-copy": async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        ui.toast("Invite link copied.");
      } catch {
        ui.toast(`Copy this link: ${escapeText(location.href)}`, { ms: 12000 });
      }
    },
    "invite-leave": () => {
      if (app.privateRoom && !app.seated) leavePrivate();
    },
    sit: () => {
      ui.openSetup(app.profile, portrait);
      ui.setNameHint("Shown above your figure. No real name needed.");
    },
    watch: () => {
      ui.show("watching");
      setView("room");
      ensureSound(true);
    },
    "setup-close": () => ui.show("hall"),
    "name-shuffle": () => {
      const name = generatedName(seeded(freshSeed()));
      app.profile.name = name;
      ui.setProfileName(name);
      ui.setNameHint("Shown above your figure. No real name needed.");
    },
    "name-commit": (text) => {
      const clean = cleanName(text);
      ui.setNameHint(clean ? "Shown above your figure. No real name needed." : "That name can't be shown. Try another.", !clean);
    },
    "look-shuffle": () => {
      app.profile.look = randomLook(seeded(freshSeed()));
      ui.refreshLook(app.profile);
    },
    profile: (p) => {
      app.profile = p;
    },
    start: () => sitDown(),
    begin: () => {
      if (!app.timer) return;
      app.timer = Timer.start(app.timer, now());
      app.waitingSince = 0;
      app.sound?.chime("focus-start");
      updateMe();
      refreshTimer();
    },
    pause: () => {
      const t = app.timer;
      if (!t) return;
      if (t.phase === "focus" && !t.running && app.waitingSince) return actions.begin();
      app.timer = t.running ? Timer.pause(t, now()) : Timer.resume(t, now());
      updateMe();
      refreshTimer();
    },
    skip: () => {
      if (!app.timer) return;
      const at = now();
      const { state, events } = Timer.skip(app.timer, at);
      app.timer = state;
      for (const e of events)
        if (e.type === "break-done") {
          app.timer = Timer.start(state, at);
          app.waitingSince = 0;
          app.sound?.chime("focus-start");
        } else if (e.minutes >= 1 && app.live) app.live.done(e.minutes);
      updateMe();
      refreshTimer();
    },
    stop: () => standUp(true),
    leave: () => {
      if (app.seated) standUp(true);
      else {
        rig.mode = "drift";
        ui.show("hall");
      }
    },
    again: () => ui.openSetup(app.profile, portrait),
    hall: () => ui.show("hall"),
    view: (v) => setView(v),
    labels: () => {
      const next = { near: "all", all: "none", none: "near" }[ui.labels];
      ui.setLabels(next);
      app.crowd.labels(next);
    },
    mixer: () => {
      ui.mixer();
      ensureSound(true);
    },
    "mixer-close": () => ui.mixer(false),
    mix: ({ channel, level }) => {
      app.mix[channel] = level;
      store.set("mix", app.mix);
      app.sound?.set(channel, level);
    },
    radio: (on) => {
      app.mix.radio = on ? Math.max(0.5, app.mix.radio || 0) : 0;
      store.set("mix", app.mix);
      ensureSound(true).then(() => {
        if (!app.sound) return;
        app.sound.set("radio", app.mix.radio);
        if (on) app.sound.radio.on();
        else app.sound.radio.off();
        ui.setTrack(on ? app.sound.radio.track() : null);
      });
    },
    "radio-next": () => {
      if (!app.sound) return;
      app.sound.radio.next();
      ui.setTrack(app.sound.radio.track());
    },
    sound: () => {
      const on = !(app.sound?.started && app.soundOn);
      app.soundOn = on;
      store.set("sound", on);
      if (on) {
        app.sound?.resume?.();
        ensureSound(true);
      } else {
        app.sound?.suspend();
        ui.setSound(false);
      }
    },
    fullscreen: () => {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else document.documentElement.requestFullscreen?.().catch(() => {});
    },
    cheer: (kind) => {
      const id = ui.personId;
      if (!id || !app.seated) return;
      app.crowd.pulse(id, `cheer:${kind}`);
      app.live?.cheer(id, kind);
      const buttons = document.querySelectorAll(".cheer");
      for (const b of buttons) b.disabled = true;
      setTimeout(() => buttons.forEach((b) => (b.disabled = false)), 8000);
    },
    "person-close": () => ui.hidePerson(),
  };
  document.addEventListener("fullscreenchange", () => ui.setFullscreen(Boolean(document.fullscreenElement)));

  // ------------------------------------------------------- build and size
  const vr = { on: false, t: 0, hidden: null };
  await loadRoom(app.roomId);

  const shot = params.get("shot");
  rig.mode = ["wide", "phone", "drift", "seat"].includes(shot) ? shot : captureMode ? "hero" : "drift";
  if (rig.mode === "seat") rig.seat = app.room.seats[Number(params.get("seat")) || 0];

  let width = 0;
  let height = 0;
  const resize = () => {
    const vv = window.visualViewport;
    width = Math.max(1, Math.round(vv?.width ?? innerWidth));
    height = Math.max(1, Math.round(vv?.height ?? innerHeight));
    post.setSize(width, height, pickPixelRatio(quality, width, height, soft));
    if (!stage.playing) stage.render();
  };
  resize();
  addEventListener("resize", resize);
  window.visualViewport?.addEventListener("resize", resize);

  // look around by dragging, zoom by wheel or pinch, tap a figure for their card
  const pointers = new Map();
  let pinch = 0;
  let tap = null;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tap = pointers.size === 1 ? { x: e.clientX, y: e.clientY, at: performance.now() } : null;
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 6) tap = null;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d0 = Math.hypot(a.x - b.x, a.y - b.y);
      p.x = e.clientX;
      p.y = e.clientY;
      const [c, d] = [...pointers.values()];
      const d1 = Math.hypot(c.x - d.x, c.y - d.y);
      if (pinch) rig.nudge(0, 0, -Math.log(d1 / Math.max(1, d0)));
      pinch = 1;
      return;
    }
    rig.nudge(-(e.clientX - p.x) * 0.004, -(e.clientY - p.y) * 0.003);
    p.x = e.clientX;
    p.y = e.clientY;
    if (!stage.playing) stage.render();
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
    if (tap && performance.now() - tap.at < 450) pickAt(e.clientX, e.clientY);
    tap = null;
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", (e) => {
    tap = null;
    up(e);
  });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      rig.nudge(0, 0, e.deltaY * 0.0012);
      if (!stage.playing) stage.render();
    },
    { passive: false },
  );

  function pickAt(x, y) {
    ray.setFromCamera(ndc.set((x / width) * 2 - 1, -(y / height) * 2 + 1), camera);
    const id = app.crowd.pick(ray);
    const person = id && app.people.get(id);
    if (!person) return ui.hidePerson();
    ui.showPerson(person, screenOf(id), { now: now(), portrait, canCheer: app.seated && !person.me });
  }
  const anchor = new THREE.Vector3();
  function screenOf(id) {
    // null once that person has left (the card then closes)
    if (!app.crowd.anchor?.(id, anchor)) return null;
    anchor.project(camera);
    if (anchor.z > 1) return null;
    return { x: ((anchor.x + 1) / 2) * width, y: ((1 - anchor.y) / 2) * height };
  }

  // ------------------------------------------------------------ the frame
  const info = { camera, capture: captureMode, reduced: reducedMotion, now: app.epoch };
  let lastActivity = -1;
  function frame(t, dt, view = camera) {
    const at = now();
    info.now = at;
    info.camera = view;
    if (app.sample) {
      for (const e of app.sample.advance(t - app.sampleT0)) {
        if (e.kind === "swap") {
          hide(e.id);
          show(e.arrive);
          app.crowd.pulse(e.arrive.id, "arrive");
          continue;
        }
        const person = app.sample.people.find((p) => p.id === e.id);
        if (person && e.kind !== "cheer") show(person);
        if (e.kind === "done") app.crowd.pulse(e.id, "done");
        else if (e.kind === "cheer") app.crowd.pulse(e.id, `cheer:${e.cheer}`);
      }
    }
    if (captureMode && app.timer) tickTimer();
    app.room.update(t, dt, info);
    app.crowd.hush?.(rig.mode === "seat" && rig.seat && view === camera ? rig.seat.id : -1);
    app.crowd.update(t, dt, at, view);
    if (Math.floor(t / 5) !== lastActivity) {
      lastActivity = Math.floor(t / 5);
      crowdActivity();
    }
  }

  stage.onFrame((t, dt) => {
    if (vr.on) return;
    rig.update(t, dt, width / height);
    frame(t, dt);
    if (ui.personId) ui.placePerson(screenOf(ui.personId));
    post.render(t);
  });

  // the timer and the plates keep time in a background tab, where frames stop
  if (!captureMode)
    setInterval(() => {
      tickTimer();
      if (reducedMotion) stage.render();
    }, 1000);

  // -------------------------------------------------------------------- VR
  const step2 = [0, 0];
  const set2 = (x, z) => ((step2[0] = x), (step2[1] = z), step2);
  /** Whether a standing visitor may be at (x, z): the room's own floor plan,
   * or its camera box less a margin for a room that has none. */
  function standable(x, z) {
    if (app.room.walkable) return app.room.walkable(x, z);
    const { min, max } = app.room.bounds;
    return x > min[0] + 0.4 && x < max[0] - 0.4 && z > min[2] + 0.4 && z < max[2] - 0.4;
  }
  // A seat in the room: your own desk when you are sitting (your figure steps
  // aside, so you look out through its eyes), else a free desk. The headset
  // draws the page's own scene, lights and materials.
  if (!captureMode && !devShot)
    addVrEntry({
      mount: ui.toolbar,
      className: "tool",
      adapter: () => ({
        renderer,
        scene,
        camera,
        title: `${CONFIG.brand.name} · ${roomInfo(app.roomId).title}`,
        near: 0.05,
        far: 200,
        hint: app.seated
          ? "You're at your desk. Look around; your timer keeps running."
          : "Walk the room with the left stick, or pinch and hold. Take a desk on the page to sit down.",
        body: () => {
          if (app.me) {
            const seat = app.room.seats[app.me.seat];
            return { x: seat.x, z: seat.z, yaw: seat.yaw + Math.PI, floor: 0 };
          }
          // watching: stand where the room's wide shot stands, facing what it looks at
          const { pos, look } = app.room.shots.wide;
          return { x: pos[0], z: pos[2], yaw: Math.atan2(pos[0] - look[0], pos[2] - look[2]), floor: 0 };
        },
        // seated visitors stay at their desk; watchers walk the aisles
        move: (x0, z0, x1, z1) => {
          if (app.seated) return set2(x0, z0);
          if (standable(x1, z1)) return set2(x1, z1);
          if (standable(x1, z0)) return set2(x1, z0);
          if (standable(x0, z1)) return set2(x0, z1);
          return set2(x0, z0);
        },
        canStand: (x, z) => !app.seated && standable(x, z),
        detail: (k) => {
          app.room.detail?.(k);
          app.crowd.detail?.(k);
        },
        menu: [
          {
            label: "Timer",
            options: [
              { id: "run", label: "Running" },
              { id: "pause", label: "Paused" },
            ],
            value: () => (app.timer?.running ? "run" : "pause"),
            set: (id) => {
              if (app.timer && (id === "run") !== app.timer.running) actions.pause();
            },
          },
        ],
        start: () => {
          vr.on = true;
          vr.t = stage.time;
          if (app.me) {
            vr.hidden = app.me.id;
            app.crowd.remove(app.me.id);
          }
          ui.hidden(true);
        },
        update: (dt, view) => {
          vr.t += dt;
          frame(vr.t, dt, view.camera);
        },
        end: () => {
          vr.on = false;
          if (vr.hidden && app.me) app.crowd.upsert(app.me);
          vr.hidden = null;
          ui.hidden(devShot);
          rig.snap();
          stage.seek(vr.t);
        },
      }),
      card: { title: `${CONFIG.brand.name} in VR`, text: "Sit at a desk in the room and study with everyone around you." },
      onError: (message) => ui.toast(message),
    });

  // ---------------------------------------------------------------- start
  progress("Ready", 1);
  await fontsReady();
  if (params.get("demo") === "seated") demoSeated();
  ui.show(devShot ? "none" : app.seated ? "seated" : "hall");
  stage.seek(Number(params.get("t")) || 0);
  loader?.classList.add("is-done");
  stage.markReady();
  stage.play();
  window.__LAMPLIT__ = {
    scene,
    camera,
    renderer,
    rig,
    stage,
    post,
    app,
    actions,
    get room() {
      return app.room;
    },
    get crowd() {
      return app.crowd;
    },
  };

  /** ?demo=seated (captures and screenshots): the visitor nine minutes into a focus block, at their desk. */
  function demoSeated() {
    const seat = freeSeat();
    if (!seat) return;
    app.sample?.reserve(seat.id);
    for (const p of app.sample?.people ?? []) if (app.people.get(p.id)?.seat !== p.seat) show(p);
    const preset = presetOf(app.profile);
    const at = now() - 9 * MINUTE;
    app.timer = Timer.start(Timer.createTimer(preset, { longEvery: CONFIG.longEvery }), at);
    app.me = { id: "me", seat: seat.id, name: app.profile.name, look: app.profile.look, flag: null, subject: app.profile.subject, state: "focus", since: at, plan: preset.focus, me: true };
    show(app.me);
    app.seated = true;
    rig.seat = seat;
    if (!devShot) rig.mode = "seat";
    ui.setView("desk");
    refreshTimer();
  }
}

boot().catch((error) => {
  console.error(error);
  const fb = document.getElementById("fallback");
  if (fb) {
    fb.hidden = false;
    fb.querySelector("p").textContent = "The study hall could not be drawn on this device. Reload to try again.";
  }
  document.getElementById("loader")?.remove();
});
