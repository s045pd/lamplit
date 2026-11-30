/*! Lamplit 1.4.1 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// Lamplit's overlays, drawn as paper cards on the room: the hall card (choose
// a room, take a seat or just watch), the desk card (your name, your figure,
// what you are working on, your timer), the timer while you study, the dock,
// the sound card, a person's card, toasts and the end-of-sitting summary;
// and, while a visitor chooses a desk, a numbered card over every free one.
// Everything here is DOM. main.js owns the state and calls in; every button
// reports back through `onAction(name, value)`.

import { format } from "./timer.js";
import { NAME_MAX, countryName, flagEmoji } from "./names.js";

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const svg = (body, view = "0 0 24 24") =>
  `<svg viewBox="${view}" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const ICON = {
  sound: svg('<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>'),
  mute: svg('<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4z"/><path d="m16 9.5 5 5m0-5-5 5"/>'),
  expand: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  shrink: svg('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
  pause: svg('<path d="M9 6v12M15 6v12"/>'),
  play: svg('<path d="M8 5.5v13l10.5-6.5L8 5.5z"/>'),
  skip: svg('<path d="M6 6l8 6-8 6V6zM18 6v12"/>'),
  stop: svg('<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>'),
  desk: svg('<path d="M3 11h18M5 11v8M19 11v8M8.5 11l1.5-5h4l1.5 5"/>'),
  room: svg('<path d="M3 20V9l9-5 9 5v11M8 20v-6h8v6"/>'),
  names: svg('<rect x="4" y="5" width="16" height="7" rx="2"/><path d="M12 12v3M8 20a4 4 0 0 1 8 0"/>'),
  leave: svg('<path d="M14 5h4.5A1.5 1.5 0 0 1 20 6.5v11a1.5 1.5 0 0 1-1.5 1.5H14M10 8l-4 4 4 4M6 12h10"/>'),
  close: svg('<path d="m6 6 12 12M18 6 6 18"/>'),
  shuffle: svg('<path d="M4 7h3.5c4 0 5 10 9 10H20M4 17h3.5c1.6 0 2.7-1.6 3.6-3.6M14 8.6C14.8 7.6 15.6 7 16.5 7H20M17.5 4.5 20 7l-2.5 2.5M17.5 14.5 20 17l-2.5 2.5"/>'),
  next: svg('<path d="M5 6l7 6-7 6V6zM12 6l7 6-7 6V6z"/>'),
  move: svg('<path d="M4 9h13l-3-3M20 15H7l3 3"/>'),
  lamp: svg('<path d="M6 11c0-3 2.7-5 6-5s6 2 6 5H6zM12 11v7M8 20h8"/>'),
};

const PHASE_LABEL = { idle: "Ready", focus: "Focus", rest: "Short break", long: "Long break" };

/**
 * @param {object} o
 * @param {object} o.config      config.js
 * @param {"sample"|"live"} o.mode
 * @param {boolean} o.capture
 * @param {{ LOOK_LABELS?: object, swatch?: Function, LOOKS?: object }} o.looks  from people.js
 * @param {(name: string, value?: any) => void} o.onAction
 * @param {(stage: string) => void} [o.onStage]  told whenever show() changes the overlays
 */
export function createUI({ config, mode, capture, looks, onAction, onStage }) {
  const root = document.getElementById("ui");
  const act = (name, value) => onAction(name, value);
  const brand = config.brand;
  const isLive = mode === "live";
  root.classList.toggle("is-capture", Boolean(capture));

  // ------------------------------------------------------------- markup
  root.innerHTML = `
    <header class="bar">
      <p class="wordmark" aria-hidden="true">${ICON.lamp}<span>${esc(brand.name)}</span></p>
      <div class="tools" data-k="tools">
        <button type="button" class="tool" data-act="sound" aria-label="Turn sound on" title="Sound">${ICON.mute}</button>
        <button type="button" class="tool" data-act="fullscreen" aria-label="Full screen" title="Full screen">${ICON.expand}</button>
      </div>
    </header>

    <section class="card hall" data-k="hall" aria-labelledby="hall-title">
      <p class="kicker"><span class="dot" aria-hidden="true"></span><span data-k="count">Lighting the lamps</span></p>
      <h1 class="title" id="hall-title">${esc(brand.name)}</h1>
      <p class="line">${esc(brand.line)}</p>
      <ul class="rooms" role="list">
        ${config.rooms
          .map(
            (r) => `<li><button type="button" class="room" data-room="${esc(r.id)}" aria-pressed="false">
              <span class="room-name">${esc(r.title)}</span>
              <span class="room-line">${esc(r.line)}</span>
              <span class="room-count" data-count="${esc(r.id)}">&nbsp;</span>
            </button></li>`,
          )
          .join("")}
      </ul>
      <div class="actions">
        <button type="button" class="btn primary" data-act="sit">Take a seat</button>
        <button type="button" class="btn quiet" data-act="watch">Just watch</button>
      </div>
      <div class="invite" data-k="invite"${isLive ? "" : " hidden"}>
        <button type="button" class="btn link" data-act="private">Study with friends: open a private room</button>
        <div class="invite-on" data-k="invite-on" hidden>
          <p class="invite-label">Private room <strong data-k="invite-code"></strong>: only people with the link can come in.</p>
          <div class="invite-actions">
            <button type="button" class="btn small" data-act="invite-copy">Copy invite link</button>
            <button type="button" class="btn small quiet" data-act="invite-leave">Public rooms</button>
          </div>
        </div>
      </div>
      <p class="note" data-k="note">${isLive ? "" : esc(brand.sampleNote)}</p>
      <div data-k="hall-extra" hidden></div>
    </section>

    <section class="card setup" data-k="setup" aria-labelledby="setup-title" hidden>
      <header class="card-head">
        <h2 id="setup-title">Your desk card</h2>
        <button type="button" class="icon-btn" data-act="setup-close" aria-label="Close">${ICON.close}</button>
      </header>
      <div class="setup-body">
        <div class="me">
          <div class="portrait" data-k="portrait"><canvas width="256" height="256" aria-hidden="true"></canvas></div>
          <div class="me-fields">
            <label class="field">
              <span class="field-label">Name on your plate</span>
              <span class="name-row">
                <input type="text" data-k="name" maxlength="${NAME_MAX}" autocomplete="nickname" spellcheck="false" />
                <button type="button" class="icon-btn" data-act="name-shuffle" aria-label="Another name" title="Another name">${ICON.shuffle}</button>
              </span>
            </label>
            <p class="field-hint" data-k="name-hint">Shown above your figure. No real name needed.</p>
          </div>
        </div>

        <fieldset class="group">
          <legend>Working on</legend>
          <div class="chips" role="radiogroup" data-k="subjects"></div>
        </fieldset>

        <fieldset class="group">
          <legend>Timer</legend>
          <div class="chips" role="radiogroup" data-k="presets"></div>
          <div class="custom" data-k="custom" hidden>
            <label>Focus <input type="number" inputmode="numeric" data-k="c-focus" min="${config.limits.focusMin}" max="${config.limits.focusMax}" /> min</label>
            <label>Break <input type="number" inputmode="numeric" data-k="c-rest" min="${config.limits.restMin}" max="${config.limits.restMax}" /> min</label>
          </div>
        </fieldset>

        <details class="group look" data-k="look-group">
          <summary>Change how you look <button type="button" class="link-btn" data-act="look-shuffle">Surprise me</button></summary>
          <div class="look-rows" data-k="look"></div>
        </details>

        <label class="toggle" data-k="flag-row">
          <input type="checkbox" data-k="flag" />
          <span>Show my country's flag</span>
        </label>
        <p class="desk-row" data-k="desk-row"${capture ? " hidden" : ""}><span class="field-label">Desk</span><span data-k="desk-now">Any free desk</span><button type="button" class="link-btn" data-act="choose" data-k="choose">Choose a desk</button></p>
      </div>
      <div class="actions">
        <button type="button" class="btn primary wide" data-act="start">Sit down and start</button>
      </div>
      <p class="note" data-k="setup-note"></p>
    </section>

    <section class="card timer" data-k="timer" aria-label="Your timer" hidden>
      <p class="phase" data-k="phase">Focus</p>
      <p class="clock" data-k="clock" aria-hidden="true">25:00</p>
      <p class="sr" data-k="clock-sr" aria-live="polite"></p>
      <div class="meter" aria-hidden="true"><span data-k="meter"></span></div>
      <div class="timer-actions">
        <button type="button" class="btn primary small" data-act="begin" data-k="begin" hidden>Start focus</button>
        <button type="button" class="icon-btn" data-act="pause" data-k="pause" aria-label="Pause" title="Pause (space)">${ICON.pause}</button>
        <button type="button" class="icon-btn" data-act="skip" data-k="skip" aria-label="Skip to the break" title="Skip">${ICON.skip}</button>
        <button type="button" class="icon-btn" data-act="stop" aria-label="End this sitting" title="End">${ICON.stop}</button>
      </div>
    </section>

    <nav class="dock" data-k="dock" aria-label="Room controls" hidden>
      <div class="seg" role="group" aria-label="View">
        <button type="button" data-act="view" data-view="desk" aria-pressed="false" title="Close in, over your shoulder at your desk. Drag to look around you, scroll or pinch to zoom; press again or double-click to come back.">${ICON.desk}<span>Desk</span></button>
        <button type="button" data-act="view" data-view="room" aria-pressed="true" title="The room around your seat: the view you sit down in. Drag to turn it; press again or double-click to come back.">${ICON.room}<span>Room</span></button>
      </div>
      <button type="button" class="dock-btn" data-act="choose" data-k="move" title="Move to another free desk">${ICON.move}<span>Move desk</span></button>
      <button type="button" class="dock-btn" data-act="mixer" aria-expanded="false">${ICON.sound}<span>Sound</span></button>
      <button type="button" class="dock-btn" data-act="labels">${ICON.names}<span data-k="labels">Names near</span></button>
      <button type="button" class="dock-btn" data-act="leave">${ICON.leave}<span data-k="leave">Leave</span></button>
    </nav>

    <section class="card pick" data-k="pick" aria-labelledby="pick-title" hidden>
      <h2 id="pick-title" data-k="pick-title">Choose a desk</h2>
      <p class="note">Each numbered card is a free desk. Click or tap one, or Tab to it and press Enter. Drag to look around.</p>
      <div class="actions">
        <button type="button" class="btn small" data-act="desk-any" data-k="desk-any">Any free desk</button>
        <button type="button" class="btn small quiet" data-act="desk-back" data-k="desk-back">Back</button>
      </div>
    </section>
    <div class="desks" data-k="desks" role="group" aria-label="Free desks" hidden></div>

    <section class="card mixer" data-k="mixer" aria-labelledby="mixer-title" hidden>
      <header class="card-head">
        <h2 id="mixer-title">Sound</h2>
        <button type="button" class="icon-btn" data-act="mixer-close" aria-label="Close">${ICON.close}</button>
      </header>
      <div class="sliders" data-k="sliders"></div>
      <div class="radio">
        <label class="toggle"><input type="checkbox" data-k="radio" /><span>Desk radio</span></label>
        <p class="track" data-k="track">Lo-fi radio</p>
        <button type="button" class="icon-btn" data-act="radio-next" aria-label="Next track" title="Next track">${ICON.next}</button>
      </div>
    </section>

    <section class="card person" data-k="person" aria-live="polite" hidden>
      <button type="button" class="icon-btn close" data-act="person-close" aria-label="Close">${ICON.close}</button>
      <div class="person-row">
        <div class="portrait small" data-k="p-portrait"><canvas width="128" height="128" aria-hidden="true"></canvas></div>
        <div>
          <p class="person-name" data-k="p-name"></p>
          <p class="person-where" data-k="p-where"></p>
        </div>
      </div>
      <p class="person-doing" data-k="p-doing"></p>
      <div class="cheers" data-k="cheers" role="group" aria-label="Send a cheer"></div>
    </section>

    <section class="card summary" data-k="summary" aria-labelledby="sum-title" hidden>
      <p class="kicker">Nicely done</p>
      <h2 class="title" id="sum-title" data-k="sum-title"></h2>
      <p class="line" data-k="sum-line"></p>
      <div class="actions">
        <button type="button" class="btn primary" data-act="again">Sit again</button>
        <button type="button" class="btn quiet" data-act="hall">Back to the hall</button>
      </div>
    </section>

    <div class="toasts" data-k="toasts" role="status" aria-live="polite"></div>
  `;

  const el = {};
  for (const node of root.querySelectorAll("[data-k]")) el[node.dataset.k] = node;

  // ------------------------------------------------------------- events
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b || !root.contains(b)) return;
    const name = b.dataset.act;
    if (name === "view") return act("view", b.dataset.view);
    if (name === "look-shuffle") e.preventDefault();
    act(name, b.dataset.value);
  });
  for (const b of root.querySelectorAll("[data-room]"))
    b.addEventListener("click", () => act("room", b.dataset.room));

  // --------------------------------------------------- the desk card
  let profile = null;
  let portraitFn = null;
  const chipRow = (container, items, selected, onPick) => {
    container.innerHTML = items
      .map(
        (it) =>
          `<button type="button" class="chip${it.swatch ? " swatch" : ""}" role="radio" aria-checked="${it.value === selected}" data-value="${esc(it.value)}" title="${esc(it.label)}"${
            it.swatch ? ` aria-label="${esc(it.label)}"` : ""
          }>${it.swatch ? "" : esc(it.label)}</button>`,
      )
      .join("");
    // colours go in through the CSSOM, so a strict style-src still allows them
    items.forEach((it, i) => it.swatch && container.children[i].style.setProperty("--sw", it.swatch));
    container.onclick = (e) => {
      const c = e.target.closest(".chip");
      if (!c) return;
      for (const other of container.querySelectorAll(".chip")) other.setAttribute("aria-checked", String(other === c));
      onPick(c.dataset.value);
    };
    // arrow keys move along a radio group
    container.onkeydown = (e) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
      const all = [...container.querySelectorAll(".chip")];
      const i = all.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      const next = all[(i + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? all.length - 1 : 1)) % all.length];
      next.focus();
      next.click();
    };
  };

  const LOOK_PARTS = [
    ["skin", "Skin"],
    ["hair", "Hair"],
    ["hairColor", "Hair colour"],
    ["top", "Top"],
    ["topColor", "Top colour"],
    ["extra", "Extra"],
  ];
  const lookItems = (part) => {
    const n = looks.LOOKS?.[part] ?? 1;
    const labels = looks.LOOK_LABELS?.[part];
    return Array.from({ length: n }, (_, i) => {
      const swatch = looks.swatch?.(part, i) ?? null;
      return { value: String(i), label: labels?.[i] ?? `${part} ${i + 1}`, swatch };
    });
  };

  function drawLookRows() {
    el.look.innerHTML = LOOK_PARTS.map(
      ([part, label]) => `<div class="look-row"><span class="field-label">${label}</span><div class="chips" role="radiogroup" aria-label="${label}" data-part="${part}"></div></div>`,
    ).join("");
    for (const [part] of LOOK_PARTS) {
      const row = el.look.querySelector(`[data-part="${part}"]`);
      chipRow(row, lookItems(part), String(profile.look[part]), (v) => {
        profile.look = { ...profile.look, [part]: Number(v) };
        act("profile", profile);
        paintPortrait();
      });
    }
  }

  let portraitTicket = 0;
  function paintPortrait() {
    const ticket = ++portraitTicket;
    const canvas = el.portrait.querySelector("canvas");
    if (!portraitFn) return;
    Promise.resolve(portraitFn(profile.look, 256))
      .then((img) => {
        if (ticket !== portraitTicket || !img) return;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      })
      .catch(() => {});
  }

  function presetItems() {
    return [...config.presets.map((p) => ({ value: p.id, label: p.label })), { value: "custom", label: "Custom" }];
  }

  function fillSetup() {
    el.name.value = profile.name;
    chipRow(
      el.subjects,
      config.subjects.map((s, i) => ({ value: String(i), label: s })),
      String(profile.subject),
      (v) => {
        profile.subject = Number(v);
        act("profile", profile);
      },
    );
    chipRow(el.presets, presetItems(), profile.preset, (v) => {
      profile.preset = v;
      el.custom.hidden = v !== "custom";
      act("profile", profile);
    });
    el.custom.hidden = profile.preset !== "custom";
    el["c-focus"].value = profile.custom.focus;
    el["c-rest"].value = profile.custom.rest;
    el.flag.checked = Boolean(profile.flag);
    el["flag-row"].hidden = !isLive;
    el["setup-note"].textContent = isLive
      ? "Others see your name, your figure, what you are working on and how long you have been at it. Nothing else."
      : `This sample room is simulated; on a live ${brand.name} everyone else here is a real person.`;
    drawLookRows();
    paintPortrait();
  }

  el.name.addEventListener("input", () => {
    profile.name = el.name.value;
    act("profile", profile);
  });
  el.name.addEventListener("change", () => act("name-commit", el.name.value));
  for (const k of ["c-focus", "c-rest"])
    el[k].addEventListener("change", () => {
      const lim = config.limits;
      const focus = Math.min(lim.focusMax, Math.max(lim.focusMin, Math.round(Number(el["c-focus"].value) || 25)));
      const rest = Math.min(lim.restMax, Math.max(lim.restMin, Math.round(Number(el["c-rest"].value) || 5)));
      el["c-focus"].value = focus;
      el["c-rest"].value = rest;
      profile.custom = { focus, rest };
      act("profile", profile);
    });
  el.flag.addEventListener("change", () => {
    profile.flag = el.flag.checked;
    act("profile", profile);
  });

  // ---------------------------------------------------------- sound card
  const SLIDERS = [
    ["rain", "Rain"],
    ["room", "The room"],
    ["keys", "Typing"],
    ["pencil", "Pencils"],
    ["pages", "Pages"],
    ["master", "Everything"],
  ];
  el.sliders.innerHTML = SLIDERS.map(
    ([k, label]) =>
      `<label class="slider"><span>${label}</span><input type="range" min="0" max="100" step="1" data-mix="${k}" aria-label="${label} volume" /></label>`,
  ).join("");
  el.sliders.addEventListener("input", (e) => {
    const k = e.target.dataset.mix;
    if (k) act("mix", { channel: k, level: Number(e.target.value) / 100 });
  });
  el.radio.addEventListener("change", () => act("radio", el.radio.checked));

  // ------------------------------------------------- the free desks' cards
  // The desk under the pointer or the focus is reported, so the room can light it.
  const deskOf = (e) => Number(e.target.closest?.(".desk-tag")?.dataset.value ?? -1);
  for (const type of ["pointerover", "focusin"]) el.desks.addEventListener(type, (e) => act("desk-hover", deskOf(e)));
  for (const type of ["pointerout", "focusout"]) el.desks.addEventListener(type, () => act("desk-hover", -1));
  // the arrow keys step through the free desks
  el.desks.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...el.desks.querySelectorAll(".desk-tag:not([hidden])")];
    all[(all.indexOf(document.activeElement) + step + all.length) % all.length]?.focus();
  });

  // ---------------------------------------------------------- keyboard
  const ARROWS = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  document.addEventListener("keydown", (e) => {
    if (e.target.closest?.("input, textarea, select")) return;
    if (e.key === "Escape") {
      if (!el.person.hidden) act("person-close");
      else if (!el.mixer.hidden) act("mixer-close");
      else if (!el.pick.hidden) act("desk-back");
      else if (!el.setup.hidden) act("setup-close");
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === "Space" && !el.timer.hidden && !e.target.closest?.("button")) {
      e.preventDefault();
      act("pause");
    } else if (ARROWS[e.key] && !el.dock.hidden && !e.shiftKey && !e.target.closest?.('[role="radiogroup"], [role="slider"], [role="listbox"], [role="menu"]')) {
      // the arrows turn a seated visitor's view about their own figure
      e.preventDefault();
      act("orbit", ARROWS[e.key]);
    } else if (e.key === "v" && !el.dock.hidden) act("view", api.view === "desk" ? "room" : "desk");
    else if (e.key === "m" && !el.dock.hidden) act("mixer");
  });

  // ------------------------------------------------------------- toasts
  function toast(html, { ms = 4600, tone = "" } = {}) {
    const node = document.createElement("p");
    node.className = `toast ${tone}`.trim();
    node.innerHTML = html;
    el.toasts.append(node);
    while (el.toasts.children.length > 3) el.toasts.firstChild.remove();
    if (capture) return node;
    requestAnimationFrame(() => node.classList.add("in"));
    setTimeout(() => {
      node.classList.remove("in");
      setTimeout(() => node.remove(), 400);
    }, ms);
    return node;
  }

  // --------------------------------------------------------------- api
  let current = "hall";
  const panels = ["hall", "setup", "timer", "dock", "summary", "pick", "desks"];
  const api = {
    view: "room",
    labels: "near",
    /** The element the VR entry's button goes into. */
    toolbar: el.tools,

    /** Which overlay set shows: hall | setup | choosing | seated | watching | summary | none. */
    show(stage) {
      const was = current;
      current = stage;
      const on = {
        hall: ["hall"],
        setup: ["setup"],
        choosing: ["pick", "desks"],
        seated: ["timer", "dock"],
        watching: ["dock"],
        summary: ["summary"],
        none: [],
      }[stage];
      for (const p of panels) el[p].hidden = !on.includes(p);
      root.dataset.stage = stage;
      if (stage !== "seated" && stage !== "watching") api.mixer(false);
      el.leave.textContent = stage === "watching" ? "Back" : "Leave";
      el.move.hidden = stage !== "seated" || Boolean(capture);
      // back from choosing a desk, the focus returns to the button that opened it
      const focus = stage === "choosing" ? el["desk-back"] : was === "choosing" ? (stage === "setup" ? el.choose : el.move) : stage === "setup" ? el.name : null;
      if (focus) setTimeout(() => focus.focus({ preventScroll: true }), 50);
      onStage?.(stage);
    },
    /** A core element plugins may add to (plugin-host.js): root, wordmark, title, tools, hall, hall-extra, timer, dock, summary. */
    slot: (name) => (name === "root" ? root : name === "wordmark" || name === "title" ? root.querySelector(`.${name}`) : (el[name] ?? null)),
    get stage() {
      return current;
    },

    setRoom(id) {
      for (const b of root.querySelectorAll("[data-room]")) b.setAttribute("aria-pressed", String(b.dataset.room === id));
    },
    /** counts: { [roomId]: { count, cap } } */
    setCounts(counts, { online, countries } = {}) {
      for (const r of config.rooms) {
        const c = counts[r.id];
        const node = root.querySelector(`[data-count="${r.id}"]`);
        if (!node) continue;
        node.textContent = c ? (c.count >= c.cap ? "Every desk taken" : `${c.count} of ${c.cap} desks taken`) : " ";
      }
      if (online != null) {
        const people = `${online} studying now`;
        el.count.textContent = countries > 1 ? `${people} · ${countries} countries` : people;
      }
    },
    setNote(text) {
      el.note.textContent = text;
    },
    /** A private room's code, or null for the public rooms. Its kind is fixed, so the room picker rests. */
    setPrivate(code) {
      el["invite-on"].hidden = !code;
      root.querySelector('[data-act="private"]').hidden = Boolean(code);
      el["invite-code"].textContent = code ?? "";
      for (const b of root.querySelectorAll("[data-room]")) b.disabled = Boolean(code) && b.getAttribute("aria-pressed") !== "true";
    },
    setBusy(name, busy) {
      const b = root.querySelector(`[data-act="${name}"]`);
      if (b) {
        b.disabled = Boolean(busy);
        b.classList.toggle("is-busy", Boolean(busy));
      }
    },

    /** Open the desk card with a profile (edited in place, reported back on every change). */
    openSetup(p, portrait) {
      profile = p;
      portraitFn = portrait;
      fillSetup();
      api.show("setup");
    },
    /** The desk card's line: the desk chosen (its id), or null for any free desk. */
    setDesk(id) {
      el["desk-now"].textContent = id == null ? "Any free desk" : `Desk ${id + 1}`;
      el.choose.textContent = id == null ? "Choose a desk" : "Change";
    },
    /** Show the free desks to choose from; `moving`: for a visitor already seated. */
    choosing(moving) {
      el["pick-title"].textContent = moving ? "Move to a free desk" : "Choose a desk";
      el["desk-any"].hidden = Boolean(moving);
      el["desk-back"].textContent = moving ? "Stay here" : "Back";
      api.show("choosing");
    },
    /**
     * Put a numbered card over every free desk. spots[id]: { x, y } in CSS
     * pixels and z (depth, nearer cards on top), or null for a desk that is
     * taken or behind the camera. chosen: the desk already picked, or null.
     */
    placeDesks(spots, chosen) {
      if (el.desks.children.length !== spots.length)
        el.desks.innerHTML = spots
          .map((_, id) => `<button type="button" class="desk-tag" data-act="desk" data-value="${id}" aria-label="Desk ${id + 1}, free"><span>${id + 1}</span></button>`)
          .join("");
      spots.forEach((s, id) => {
        const b = el.desks.children[id];
        b.hidden = !s;
        if (!s) return;
        b.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y)}px)`;
        b.style.zIndex = String(Math.round((1 - s.z) * 1e5));
        b.setAttribute("aria-pressed", String(id === chosen));
      });
    },
    setProfileName(name) {
      if (profile) profile.name = name;
      el.name.value = name;
    },
    setNameHint(text, bad = false) {
      el["name-hint"].textContent = text;
      el["name-hint"].classList.toggle("bad", bad);
    },
    refreshLook(p) {
      profile = p;
      drawLookRows();
      paintPortrait();
    },
    setLooks(next, portrait) {
      Object.assign(looks, next);
      portraitFn = portrait ?? portraitFn;
      if (profile && !el.setup.hidden) {
        drawLookRows();
        paintPortrait();
      }
    },

    /** t: { phase, running, remaining, progress, round, longEvery, waiting } */
    setTimer(t) {
      const label = PHASE_LABEL[t.phase] ?? "Focus";
      const waiting = t.waiting;
      el.phase.textContent =
        t.phase === "focus" && !waiting ? `${label} · block ${Math.min(t.round + 1, t.longEvery)} of ${t.longEvery}` : waiting ? "Break's over" : label;
      el.clock.textContent = format(t.remaining);
      el.meter.style.transform = `scaleX(${Math.max(0, Math.min(1, t.progress))})`;
      el.timer.dataset.phase = t.phase;
      el.timer.classList.toggle("is-paused", !t.running && !waiting);
      el.begin.hidden = !waiting;
      el.pause.hidden = waiting;
      el.skip.hidden = waiting;
      el.pause.innerHTML = t.running ? ICON.pause : ICON.play;
      el.pause.setAttribute("aria-label", t.running ? "Pause" : "Resume");
      el.skip.setAttribute("aria-label", t.phase === "focus" ? "Skip to the break" : "Skip the break");
    },
    /** A line for screen readers when a phase changes (not every second). */
    announce(text) {
      el["clock-sr"].textContent = text;
    },

    setView(v) {
      api.view = v;
      for (const b of root.querySelectorAll('[data-act="view"]')) b.setAttribute("aria-pressed", String(b.dataset.view === v));
    },
    setLabels(mode) {
      api.labels = mode;
      el.labels.textContent = { near: "Names near", all: "All names", none: "No names" }[mode];
    },
    setSound(on) {
      const b = root.querySelector('[data-act="sound"]');
      b.innerHTML = on ? ICON.sound : ICON.mute;
      b.setAttribute("aria-label", on ? "Turn sound off" : "Turn sound on");
      b.setAttribute("aria-pressed", String(on));
    },
    setFullscreen(on) {
      const b = root.querySelector('[data-act="fullscreen"]');
      b.innerHTML = on ? ICON.shrink : ICON.expand;
      b.setAttribute("aria-label", on ? "Leave full screen" : "Full screen");
    },
    hideFullscreen() {
      root.querySelector('[data-act="fullscreen"]').hidden = true;
    },

    mixer(open) {
      const on = open ?? el.mixer.hidden;
      el.mixer.hidden = !on;
      root.querySelector('[data-act="mixer"]').setAttribute("aria-expanded", String(on));
    },
    setMix(levels) {
      for (const input of el.sliders.querySelectorAll("input")) {
        const v = levels[input.dataset.mix];
        if (v != null) input.value = Math.round(v * 100);
      }
      el.radio.checked = (levels.radio ?? 0) > 0;
    },
    setTrack(track) {
      const text = track ? `${track.title} · ${track.bpm} bpm` : "Lo-fi radio";
      if (el.track.textContent !== text) el.track.textContent = text;
    },

    /**
     * A person's card. person: { id, name, flag, subject, state, since, me };
     * at: { x, y } in CSS pixels (the figure's plate), or null to dock it.
     */
    showPerson(person, at, { now, portrait, canCheer }) {
      const sheet = innerWidth < 640 || !at;
      el.person.hidden = false;
      el.person.classList.toggle("sheet", sheet);
      el.person.dataset.id = person.id;
      el["p-name"].textContent = person.me ? `${person.name} (you)` : person.name;
      const where = person.flag ? `${flagEmoji(person.flag)} ${countryName(person.flag)}` : "";
      el["p-where"].textContent = where;
      const subject = config.subjects[person.subject] ?? "";
      const minutes = Math.max(0, Math.floor((now - person.since) / 60000));
      const doing =
        person.state === "focus"
          ? `${subject ? `${subject} · ` : ""}${minutes < 1 ? "just started" : `${minutes} min into this block`}`
          : person.state === "break"
            ? `On a break${subject ? ` from ${subject.toLowerCase()}` : ""}`
            : "Stepped away for a moment";
      el["p-doing"].textContent = doing;
      el.cheers.innerHTML = canCheer
        ? config.cheers
            .map((c) => `<button type="button" class="cheer" data-act="cheer" data-value="${esc(c.id)}" title="${esc(c.label)}" aria-label="${esc(c.label)}">${c.glyph}</button>`)
            .join("")
        : "";
      el.cheers.hidden = !canCheer;
      const canvas = el["p-portrait"].querySelector("canvas");
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (portrait)
        Promise.resolve(portrait(person.look, 128))
          .then((img) => img && el.person.dataset.id === person.id && ctx.drawImage(img, 0, 0, 128, 128))
          .catch(() => {});
      api.placePerson(at);
    },
    placePerson(at) {
      if (el.person.hidden || el.person.classList.contains("sheet") || !at) return;
      const w = el.person.offsetWidth || 260;
      const h = el.person.offsetHeight || 150;
      const x = Math.min(innerWidth - w - 12, Math.max(12, at.x - w / 2));
      const y = Math.min(innerHeight - h - 90, Math.max(64, at.y - h - 14));
      el.person.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    },
    hidePerson() {
      el.person.hidden = true;
      delete el.person.dataset.id;
    },
    get personId() {
      return el.person.hidden ? null : el.person.dataset.id;
    },

    summary({ focused, done, room }) {
      const min = Math.round(focused / 60000);
      const h = Math.floor(min / 60);
      el["sum-title"].textContent = min < 1 ? "You sat down. That counts." : `You focused ${h ? `${h} h ` : ""}${min % 60 || !h ? `${min % 60} min` : ""}`.trim();
      el["sum-line"].textContent = `${done} ${done === 1 ? "block" : "blocks"} finished in ${room}.`;
      api.show("summary");
    },

    toast,
    /** Hide every overlay (dev shots, VR). */
    hidden(on) {
      root.hidden = Boolean(on);
    },
  };
  return api;
}

/** A toast line about a person: their name is text, never markup. */
export function personLine(name, text) {
  return `<b>${esc(name)}</b> ${esc(text)}`;
}
