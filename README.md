<div align="center">

# Lamplit

**Study together, quietly.**

A live study hall drawn in 3D. Pick a room, take a desk, start your timer, and
work alongside people who are studying right now: in a browser, on a phone or
in a VR headset. Run your own on Cloudflare's free plan with one command.

**English** · [简体中文](README.zh-CN.md)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/s045pd/lamplit)
&nbsp;
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-F3EBDC?style=flat-square&labelColor=2A2019)](LICENSE)
[![Runs on the Cloudflare free plan](https://img.shields.io/badge/runs%20on-Cloudflare%20free%20plan-B98A3E?style=flat-square&labelColor=2A2019)](DEPLOY.md#what-the-free-plan-covers)
[![No tracking](https://img.shields.io/badge/tracking-none-2F5A45?style=flat-square&labelColor=2A2019)](#private-by-default)

**Try it:** [skillbay.dev/play/lamplit](https://skillbay.dev/play/lamplit/) (watching is open to everyone; taking a desk there needs a free SkillBay account, while your own copy lets anyone sit down)

<img src="docs/images/lamplit-reading-room.webp" width="860" alt="The Reading Room at night: rain on tall arched windows, rows of oak desks with green lamps, small figures studying at about half of them, each with a little plate showing a flag, a subject and the minutes into their focus block." />

</div>

## Contents

- [What it does](#what-it-does)
- [Private by default](#private-by-default)
- [Run your own](#run-your-own)
- [Use the rooms from your own site](#use-the-rooms-from-your-own-site)
- [Make it yours](#make-it-yours)
- [How it is built](#how-it-is-built)
- [Develop](#develop)
- [License and credits](#license-and-credits)

## What it does

### Three rooms to study in

- **The Reading Room**: a vaulted library after dark, rain on tall windows, a green lamp on every desk. 24 desks.
- **The Night Train**: a lounge car crossing snowy hills under the moon, with table lamps and the hum of the rails. 16 desks.
- **The Glasshouse**: a café under glass on a rainy morning, with ferns, terracotta and coffee. 20 desks.

<p>
<img src="docs/images/lamplit-night-train.webp" width="424" alt="The Night Train: a walnut lounge car at night, plum velvet chairs at small tables with lit silk lamps, small figures studying on both sides of the aisle, and moonlit snow and pine forest streaming past the windows." />
<img src="docs/images/lamplit-glasshouse.webp" width="424" alt="The Glasshouse: a café under a curved iron-and-glass roof on a rainy morning, a long marble table with figures studying, bentwood chairs, an encaustic tiled floor, palms and ferns, and warm globe lamps over a green-tiled counter." />
</p>

When a room fills up, the next person gets a fresh copy of it, so nobody waits for a desk.

### Sit down in one tap

Type a name (or keep the one it suggests), say what you're working on, pick a
timer and press **Sit down**. A small figure that is you takes a free desk, or
the one you picked: **Choose a desk** puts a numbered card on every free desk,
and **Move desk** does the same once you're seated. You sit down in the Room
view, which circles your desk so you see yourself among everyone else; the
Desk view is one press of **V** away. No account, no email, no onboarding. You
can also just watch.

<img src="docs/images/lamplit-at-your-desk.webp" width="860" alt="Seated in the Reading Room: the view looks over your own figure's shoulder along the desk, past green lamps to the people across the table. The timer card in the corner shows 15:54 in the first focus block, and a dock at the bottom switches between the desk and room views, sound, name labels and leaving." />

### Your own timer

25/5, 50/10, 90/15 or your own lengths, with a long break every fourth block.
The timer keeps time on the wall clock, so a tab that slept for twenty
minutes shows the right time the moment it wakes, and the clock is in the
tab's title. While you focus, your figure leans into its work; on a break it
stretches; if a break ends and you don't come back for ten minutes, it shows as away.

### People, not profiles

Every figure at a desk is someone studying right now. The ones in uniform are
the room's staff, always at work: a librarian and an attendant, the train's
steward and conductor, the café's barista and gardener. They aren't counted
and can't be tapped. The plate over each studier's head shows a
flag (only if that person chose to show one), what they're working on and how
far into their focus block they are. Tap a figure to see more and send one of
three small cheers: applause, a cup of tea, or "keep going". There is no chat,
so there is nothing to moderate except names, which are filtered.

### Study with friends

Open a private room, copy the invite link and send it. Only people with the
link can come in; it is never listed, and it is forgotten 12 hours after the
last person leaves.

### Sound without sound files

Rain on the glass, the room's own tone (a library hush, the train's rails, a
café's murmur), pages turning, a pencil, soft keys, and a lo-fi desk radio,
all synthesized in the browser with Web Audio. Each has its own slider, and
nothing plays until you ask.

### Phone and VR

On a phone the room fills the screen, the timer sits at the top and the
controls at your thumbs. In a VR headset (Apple Vision Pro, Meta Quest) you sit
at your own desk inside the room while your timer runs; if you're only
watching, you can walk the aisles.

### Timer pages

The Worker also serves simple, working timer pages (`/timer/…`) with a
sitemap, each with a link into the study hall.

## Private by default

- **No accounts.** Lamplit never asks who you are. A name is whatever you type.
- **Nothing is kept.** The server writes no IP address, name or history
  anywhere. Your name, look and flag live on your open connection and, if it
  drops, for 30 seconds so you get your desk back; then they're gone.
- **Your flag is your choice.** It's off unless you switch it on, and it
  comes from the country Cloudflare sees for your connection, not from a
  location lookup.
- **No tracking.** No analytics, no cookies, no third-party scripts. The page
  loads only from its own address; the strict Content-Security-Policy says so.
- Your settings (name, look, timer, volume) are kept in your own browser.

## Run your own

Lamplit runs entirely on **Cloudflare's free plan**: one Worker serves the
page and the rooms, and each room is a
[Durable Object](https://developers.cloudflare.com/durable-objects/) with its
own SQLite storage. You need [Node.js 22](https://nodejs.org/) or newer and a
Cloudflare account. Nothing else is installed: Lamplit has no dependencies.

**One command:**

```sh
npm run deploy        # or: node app/deploy.mjs
```

It asks for an API token and prints a link that opens Cloudflare's token page
with the two permissions it needs already filled in (Workers Scripts: Edit,
Account Settings: Read). Paste the token (it isn't shown or saved), pick a
name, and a minute later it prints your address:
`https://<name>.<your-subdomain>.workers.dev`. Run it again after a change:
rooms keep going.

On a Mac you can double-click **Deploy.command**, on Windows **Deploy.cmd**.

**Other ways:** the **Deploy to Cloudflare** button above, or
`npx wrangler deploy` with [`wrangler.jsonc`](wrangler.jsonc).
[DEPLOY.md](DEPLOY.md) covers each one, plus your own domain, a daily cap,
updating and removing it.

**Locally:**

```sh
npm start             # http://127.0.0.1:8080/
node app/serve.mjs --host 0.0.0.0   # let phones on your Wi-Fi in
```

Open it in two browsers and watch each other sit down. Rooms live in memory
and end when you stop it.

## Use the rooms from your own site

Host the page on your own site and deploy only the rooms:

```sh
node app/deploy.mjs --rooms-only --allowed-origins https://your-site.example
```

then point your page's `mode.js` at them:

```js
export default { live: { rooms: "https://lamplit-rooms.your-subdomain.workers.dev", ticket: null, signin: null } };
```

To let only your own signed-in members take a desk (watching stays open),
give the rooms a ticket secret (`--ticket-secret ask`) and have your site sign
short-lived tickets with it. [DEPLOY.md](DEPLOY.md#sitting-down-only-for-your-members)
has the format and a ten-line signer. That is how
[skillbay.dev](https://skillbay.dev/play/lamplit/) runs it.

## Make it yours

Almost everything is in [`app/config.js`](app/config.js): the name and the
line under it, the rooms and how many desks each has, the timer presets, what
people can say they're working on, the cheers, and the starting volumes.

- A room is a module ([`app/room-library.js`](app/room-library.js) and its
  two siblings) that builds its shell, light, props, weather and the list of
  desks. A new room is a new module with the same shape and an entry in
  `config.rooms`.
- The figures, their looks and poses are in [`app/people.js`](app/people.js);
  the sound and the radio in [`app/sound.js`](app/sound.js); the cards in
  [`app/ui.js`](app/ui.js) and [`app/style.css`](app/style.css).
- Room limits (cheers per minute, the grace period, watchers per room) are in
  `LIMITS` in [`app/protocol.js`](app/protocol.js).

## How it is built

| File | What it does |
| --- | --- |
| `app/index.html`, `style.css`, `config.js`, `mode.js` | The page, the cards, the settings, and whether this copy is live |
| `app/main.js`, `ui.js` | Boot, rooms, camera, sitting down, the timer loop, the live wiring, VR; every overlay |
| `app/hall.js` | The renderer, bloom and the finishing pass, and the kit the rooms share |
| `app/room-*.js` | The three rooms |
| `app/people.js` | The figures, their looks, poses, plates and cheers |
| `app/timer.js`, `names.js`, `sim.js` | The wall-clock timer, the name filter, and the simulated sample room |
| `app/sound.js` | The ambience and the radio, in Web Audio |
| `app/protocol.js`, `net.js` | The wire protocol and its limits (shared by both ends), and the page's live client |
| `app/hub.js` | One room's logic and the lobby, with no I/O of its own, so the tests and both hosts run the same code |
| `app/worker.mjs` | The Cloudflare host: Durable Objects for rooms, the lobby and the daily cap |
| `app/serve.mjs` | The same routes on your own machine, with a small WebSocket server built in |
| `app/pages.mjs` | The timer pages and the sitemap |
| `app/deploy.mjs`, `pack.mjs` | The one-command deploy, and the file gatherer it, `serve.mjs` and wrangler share |
| `_shared/` | The animation clock and the VR entry and runtime |

three.js 0.186.1 and the fonts are fetched from npm when you build or deploy,
pinned by SHA-512.

## Develop

```sh
npm test              # the timer, names, protocol, one room on a fake clock, the lobby, tickets
npm start             # the page and live rooms on http://127.0.0.1:8080/
```

`?room=train` or `?room=glass` opens another room; `?demo=seated` shows the
seated view nine minutes into a focus block.

## License and credits

Lamplit is free software under the [GNU Affero General Public License v3.0](LICENSE):
you may run, change and share it, and if you run a changed copy for others
you share your changes too. three.js is MIT-licensed, and the fonts are under
the SIL Open Font License.

Lamplit was made by [SkillBay](https://skillbay.dev), where it is also an
[Agent Skill](https://skillbay.dev/skills/study-with-me-rooms-3d) your coding
agent can use to build a study hall of your own. Its name, rooms, figures and
sounds are original; it isn't affiliated with any other study app.
