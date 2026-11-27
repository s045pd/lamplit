/*! Lamplit 1.2.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// plugin-host.js - how optional features join the page without the core
// knowing them. plugins.js lists the plugins (an empty list is a complete,
// working hall); main.js tells this host what happens; the host hands every
// plugin one small API. With no plugins nothing here runs per frame, adds an
// element or changes a pixel.
//
// A plugin is a plain object:
//
//   export default {
//     id: "stats",                      // letters, digits and dashes; also its message channel
//     configure(ctx) {},                // optional, before the overlays are drawn:
//                                       //   ctx = { config, params, mode, capture, live }
//                                       //   may edit `config` (config.js) in place
//     setup(api) { return () => {}; },  // once the first room is built; may return a clean-up
//   };
//
// api.on(event, fn) returns an unsubscribe function. Events:
//   "timer"      { phase: "idle"|"focus"|"rest"|"long", running, waiting, round }  on every change of these
//   "focus-done" { minutes, at, long, skipped }   a focus block finished (skipped: ended early by the visitor)
//   "break-done" { at }
//   "seat"       { person, room }      the visitor sat down       "unseat" { summary: { focused, done }, room }
//   "room"       { id, room }          a room was built (fired once right after setup, then on every change)
//   "arrive"     { person }            someone appeared            "depart" { id, person }
//   "stage"      { stage }             overlays: hall | setup | seated | watching | summary | none
//   "hub"        { type, data }        every event of the live client (net.js), live hosts only
//   "frame"      (t, dt)               after each drawn frame; costs nothing unless subscribed
// api.state()    { stage, room, seated, me, people, timer } as of now
// api.now()      wall time in ms (the room server's clock on a live host)
// api.ui         slot(name) -> a core element: root, wordmark, tools, hall, title, hall-extra, timer, dock, summary
//                css(text); toast(html, { ms, tone })
//                panel({ title, html, className, onClose }) -> { el, body, open(), close(), toggle(), isOpen }
//                menu({ label, icon, where: "tools"|"dock"|"hall", onClick }) -> the button
// api.stage      THREE, renderer, scene, camera, canvas, room (current), render(),
//                snapshot({ width }) -> a 2D canvas holding the frame as drawn now
// api.net        live (bool), origin (the room server, "" when none)
//                send(data): to this plugin's half on the room server (plugins.server.mjs)
//                on(fn): fn(data, { from }) for what it sends back
//                hello(fn): fn() -> small JSON sent along when the visitor sits down
//                welcome(): what the server plugin's welcome() said about the room, or null
// api.store      get(key, fallback) / set(key, value): this browser only, namespaced per plugin
// api.act(name, value)   press one of the page's own buttons (main.js `actions`)

const ID = /^[a-z][a-z0-9-]{0,23}$/;

export function createPlugins(list, base) {
  const plugins = (Array.isArray(list) ? list : []).filter((p) => p && ID.test(p.id ?? ""));
  const listeners = new Map(); // event -> Set<fn>
  const channels = new Map(); // plugin id -> Set<fn>
  const hellos = new Map(); // plugin id -> fn
  const cleanups = [];
  let host = null;
  let welcomed = {};

  const guard = (fn, ...args) => {
    try {
      return fn(...args);
    } catch (error) {
      console.error(error);
      return undefined;
    }
  };

  function emit(event, data) {
    const set = listeners.get(event);
    if (set) for (const fn of [...set]) guard(fn, data);
  }

  function on(event, fn) {
    if (event === "frame") {
      // the stage clock calls it after the frame is drawn; nothing is registered until someone asks
      let live = true;
      host.clock.onFrame((t, dt) => live && guard(fn, t, dt));
      return () => (live = false);
    }
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event)?.delete(fn);
  }

  // ------------------------------------------------------------------ ui
  let panelCss = false;
  const PANEL_CSS = `
.plug-panel{left:50%;top:50%;transform:translate(-50%,-50%);width:min(420px,calc(100vw - 32px));max-height:min(78vh,640px);overflow:auto;padding:20px 22px 18px;z-index:3}
.plug-panel .plug-body{font-size:14px;line-height:1.5}
@media (max-width:640px){.plug-panel{left:calc(10px + var(--safe-l));right:calc(10px + var(--safe-r));top:auto;bottom:calc(10px + var(--safe-b));transform:none;width:auto;max-height:70vh}}`;
  const CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>';
  const open = new Set();

  function css(text, id) {
    const node = document.createElement("style");
    node.dataset.plugin = id;
    node.textContent = text;
    document.head.append(node);
    return node;
  }

  function panel(id, { title = "", html = "", className = "", onClose } = {}) {
    if (!panelCss) panelCss = Boolean(css(PANEL_CSS, "host"));
    const el = document.createElement("section");
    el.className = `card plug-panel ${className}`.trim();
    el.dataset.plugin = id;
    el.hidden = true;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", title);
    el.innerHTML = `<header class="card-head"><h2></h2><button type="button" class="icon-btn" aria-label="Close">${CLOSE}</button></header><div class="plug-body"></div>`;
    el.querySelector("h2").textContent = title;
    const body = el.querySelector(".plug-body");
    if (typeof html === "string") body.innerHTML = html;
    else if (html) body.append(html);
    const handle = {
      el,
      body,
      get isOpen() {
        return !el.hidden;
      },
      open() {
        for (const other of [...open]) if (other !== handle) other.close();
        el.hidden = false;
        open.add(handle);
        el.querySelector(".icon-btn").focus({ preventScroll: true });
      },
      close() {
        if (el.hidden) return;
        el.hidden = true;
        open.delete(handle);
        if (onClose) guard(onClose);
      },
      toggle() {
        if (el.hidden) handle.open();
        else handle.close();
      },
    };
    el.querySelector(".icon-btn").addEventListener("click", handle.close);
    host.ui.slot("root").append(el);
    return handle;
  }

  function menu(id, { label, icon = "", where = "tools", onClick } = {}) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.plugin = id;
    if (where === "hall") {
      b.className = "btn link";
      b.textContent = label;
      const extra = host.ui.slot("hall-extra");
      extra.hidden = false;
      extra.append(b);
    } else {
      b.className = where === "dock" ? "dock-btn" : "tool";
      b.innerHTML = where === "dock" ? `${icon}<span></span>` : icon;
      if (where === "dock") b.querySelector("span").textContent = label;
      else {
        b.title = label;
        b.setAttribute("aria-label", label);
      }
      const slot = host.ui.slot(where === "dock" ? "dock" : "tools");
      // in the dock, before Leave; in the top bar, before the sound button
      slot.insertBefore(b, where === "dock" ? slot.lastElementChild : slot.firstElementChild);
    }
    if (onClick) b.addEventListener("click", () => guard(onClick));
    return b;
  }

  function snapshot({ width } = {}) {
    const src = host.renderer.domElement;
    host.clock.render(); // the drawing buffer only holds a frame until the browser shows it
    const w = Math.max(1, Math.round(width ?? src.width));
    const out = document.createElement("canvas");
    out.width = w;
    out.height = Math.max(1, Math.round((w * src.height) / src.width));
    out.getContext("2d").drawImage(src, 0, 0, out.width, out.height);
    return out;
  }

  function apiFor(plugin) {
    const id = plugin.id;
    const key = (k) => `x:${id}:${k}`;
    return {
      id,
      config: base.config,
      params: base.params,
      mode: base.mode,
      capture: base.capture,
      live: base.live,
      on,
      state: () => host.state(),
      now: () => host.now(),
      act: (name, value) => host.act(name, value),
      ui: {
        slot: (name) => host.ui.slot(name),
        css: (text) => css(text, id),
        toast: (html, opts) => host.ui.toast(html, opts),
        panel: (opts) => panel(id, opts),
        menu: (opts) => menu(id, opts),
      },
      stage: {
        THREE: host.THREE,
        renderer: host.renderer,
        scene: host.scene,
        camera: host.camera,
        canvas: host.renderer.domElement,
        get room() {
          return host.state().room;
        },
        render: () => host.clock.render(),
        snapshot,
      },
      net: {
        live: Boolean(base.live),
        origin: base.live ? base.live.rooms || location.origin : "",
        send: (data) => host.send(id, data),
        on(fn) {
          if (!channels.has(id)) channels.set(id, new Set());
          channels.get(id).add(fn);
          return () => channels.get(id)?.delete(fn);
        },
        hello: (fn) => hellos.set(id, fn),
        welcome: () => welcomed[id] ?? null,
      },
      store: {
        get: (k, fallback = null) => base.store.get(key(k), fallback),
        set: (k, value) => base.store.set(key(k), value),
      },
    };
  }

  return {
    /** How many plugins there are (0: the plain hall). */
    count: plugins.length,
    ids: plugins.map((p) => p.id),
    /** Before the overlays are drawn: plugins may adjust config.js's values. */
    configure() {
      const ctx = { config: base.config, params: base.params, mode: base.mode, capture: base.capture, live: base.live };
      for (const p of plugins) if (p.configure) guard(() => p.configure(ctx));
    },
    /** Once the first room is built. `h`: what main.js lends (see boot()). */
    setup(h) {
      host = h;
      if (!plugins.length) return;
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") for (const p of [...open]) p.close();
      });
      for (const p of plugins) {
        if (!p.setup) continue;
        const off = guard(() => p.setup(apiFor(p)));
        if (typeof off === "function") cleanups.push(off);
      }
    },
    emit,
    /** A plugin frame from the room server: { p, d, from }. */
    message(m) {
      for (const fn of [...(channels.get(m?.p) ?? [])]) guard(fn, m.d, { from: m.from ?? null });
    },
    /** What the room said about itself for each plugin (the `x` of its `room` message). */
    welcome(x) {
      welcomed = x && typeof x === "object" ? x : {};
    },
    /** What plugins send along when the visitor sits down: { [id]: data } or undefined. */
    hello() {
      let out;
      for (const [id, fn] of hellos) {
        const data = guard(fn);
        if (data != null) (out ??= {})[id] = data;
      }
      return out;
    },
    dispose() {
      for (const off of cleanups.splice(0)) guard(off);
    },
  };
}
