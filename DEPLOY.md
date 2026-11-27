# Deploying Lamplit

Lamplit is one Cloudflare Worker: Workers Static Assets serve the page, and
three Durable Object classes (with SQLite storage) run the rooms, the lobby
and an optional daily cap. Everything fits in Cloudflare's free plan.

- [Before you start](#before-you-start)
- [One command](#one-command)
- [The Deploy to Cloudflare button](#the-deploy-to-cloudflare-button)
- [With wrangler](#with-wrangler)
- [Your own domain](#your-own-domain)
- [Only the rooms, for a page on your own site](#only-the-rooms-for-a-page-on-your-own-site)
- [Sitting down only for your members](#sitting-down-only-for-your-members)
- [A daily cap](#a-daily-cap)
- [What the free plan covers](#what-the-free-plan-covers)
- [Updating and removing](#updating-and-removing)
- [Where the data is kept](#where-the-data-is-kept)

## Before you start

- [Node.js 22](https://nodejs.org/) or newer. Nothing else: Lamplit has no
  dependencies, and three.js and the fonts are downloaded from npm when you
  deploy, pinned by SHA-512 (or taken from a folder with `--vendor <dir>`).
- A Cloudflare account. The free plan is enough.
- An API token with **Account · Workers Scripts · Edit** and **Account ·
  Account Settings · Read**. `node app/deploy.mjs` prints a link that opens
  Cloudflare's token page with both filled in.

## One command

```sh
npm run deploy        # the same as: node app/deploy.mjs
```

It checks the token, finds your account and its workers.dev subdomain
(offering to make one), uploads the page and the Worker, switches the
workers.dev address on, waits until the rooms answer and prints the link. It
remembers the name, the account and your settings in `app/.lamplit-deploy.json`,
never the token or a secret.

| Option | Does |
| --- | --- |
| `--name my-study-hall` | the Worker's name: `https://my-study-hall.<subdomain>.workers.dev` |
| `--account <id>` | which account, when the token sees several |
| `--rooms-only` / `--with-page` | deploy only the rooms (for a page hosted elsewhere), or the page again |
| `--allowed-origins https://a.example,https://b.example` | other pages that may use the rooms |
| `--ticket-secret ask` / `new` / `off` | sitting down needs a ticket your site signs: type it (hidden), make one (shown once), or remove it |
| `--ticket-url <url> --signin-url <url>` | where the page gets a ticket and where it sends people to sign in |
| `--daily-cap 2000` | sit-downs per UTC day; 0 for no limit |
| `--vendor <dir>` | three.js and the fonts from a folder with `three/` and `fonts/` instead of npm |
| `--dry-run` | build `app/dist` and print the plan; nothing is sent |
| `--remove` | delete the Worker and every room in it |
| `--yes` | no questions, with `CLOUDFLARE_API_TOKEN` (and `CLOUDFLARE_ACCOUNT_ID`) in the environment, for CI |

Double-clicking **Deploy.command** (macOS, Linux) or **Deploy.cmd** (Windows)
runs the same thing.

## The Deploy to Cloudflare button

The button in the README copies this repository into your GitHub account,
builds it in Cloudflare (`node app/pack.mjs --out dist/assets`, from
[`wrangler.jsonc`](wrangler.jsonc)) and deploys it. No token or Node.js
needed on your side. Later pushes to your copy deploy again.

## With wrangler

```sh
npx wrangler deploy                          # page and rooms, from wrangler.jsonc
npx wrangler deploy -c wrangler.rooms.jsonc  # rooms only
npx wrangler secret put TICKET_SECRET        # optional, see below
```

Settings are `vars` in the config file: `ALLOWED_ORIGINS`, `DAILY_CAP`,
`TICKET_URL` and `SIGNIN_URL`. Keep `TICKET_SECRET` a secret, never a var.

## Your own domain

In the Cloudflare dashboard: *Workers & Pages → your Worker → Settings →
Domains & Routes → Add → Custom domain*. The page and the rooms move with it;
nothing in Lamplit names its own address.

## Only the rooms, for a page on your own site

```sh
node app/deploy.mjs --rooms-only --name lamplit-rooms --allowed-origins https://your-site.example
```

Serve the page's files (`app/` without the `.mjs` server files, plus
`_shared/`, three.js and the fonts; `node app/pack.mjs --out <dir>` gathers
them) from your site, and answer `/mode.js` with:

```js
export default {
  live: {
    rooms: "https://lamplit-rooms.your-subdomain.workers.dev",
    ticket: null, // or your ticket URL, below
    signin: null, // or your sign-in page
  },
};
```

Let the rooms through your page's Content-Security-Policy:
`connect-src 'self' https://lamplit-rooms.your-subdomain.workers.dev wss://lamplit-rooms.your-subdomain.workers.dev`.

## Sitting down only for your members

Watching a room is always open. To let only people signed in to your site
take a desk:

1. Give the rooms a secret: `node app/deploy.mjs --ticket-secret ask` (or
   `npx wrangler secret put TICKET_SECRET`). Use at least 16 random characters.
2. Add a `POST` endpoint on your site, behind your own sign-in, that returns
   `{ "ticket": "…", "expires": <unix seconds> }`. The page calls it with its
   cookies before it sits down; answer 401 when the visitor is signed out.
3. Put that endpoint in `mode.js` (`ticket`) along with your sign-in page
   (`signin`), or pass `--ticket-url` and `--signin-url` when the Worker
   serves the page.

A ticket is `v1.<expiry>.<player>.<signature>`: the expiry in Unix seconds
(at most 15 minutes ahead; 10 is good), a player id of 8 to 64 base64url
characters that is stable for one person, and the HMAC-SHA256 of
`v1.<expiry>.<player>` under the secret, in base64url without padding. The
rooms keep one desk per player and never show or store the id. Make it a
keyed hash rather than the account id itself:

```js
// Works in Workers, Node.js 22 and Deno.
export async function lamplitTicket(secret, accountId) {
  const utf8 = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", utf8.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = async (text) =>
    btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", key, utf8.encode(text)))))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const player = (await mac(`lamplit-player:${accountId}`)).slice(0, 22);
  const expires = Math.floor(Date.now() / 1000) + 600;
  const body = `v1.${expires}.${player}`;
  return { ticket: `${body}.${await mac(body)}`, expires };
}
```

## A daily cap

`--daily-cap 2000` (or the `DAILY_CAP` var) stops new sit-downs for the rest
of the UTC day once that many people have sat down across the whole Worker.
People already seated stay; watching stays open. Leave it at 0 for no limit.

## What the free plan covers

Cloudflare's free plan includes Workers, Workers Static Assets and Durable
Objects with SQLite storage, each with a daily allowance. Lamplit is built to
stay small inside it:

- The page is static: loading it does not run the Worker.
- A seated person sends a few small messages per focus block. The 30-second
  pings are answered by Cloudflare's WebSocket auto-response without waking
  the room, and idle rooms hibernate.
- The lobby is cached for 5 seconds at the edge.

A study hall of a few hundred people a day should fit. If you want a hard
ceiling, set a daily cap. Cloudflare's current limits are on its
[Workers pricing page](https://developers.cloudflare.com/workers/platform/pricing/).

## Updating and removing

Get the new code and run `npm run deploy` again. A deploy restarts the
rooms: open pages reconnect on their own after a moment, and anyone who was
sitting sits down again. `node app/deploy.mjs --remove`
deletes the Worker and every room in it.

## Where the data is kept

Nowhere, beyond the moment. Each room's Durable Object keeps who is at which
desk while they are connected, and for 30 seconds after a connection drops so
they can come back. The lobby keeps how many people are in each room and
which countries they chose to show. No IP address, name or history is
written; the rate limit sees a hash of the address that changes every day.
