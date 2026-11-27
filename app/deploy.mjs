#!/usr/bin/env node
/*! Lamplit 1.4.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// deploy.mjs - put Lamplit online on your own Cloudflare account, in one
// command, on the free plan. Node.js 22 or later, nothing else.
//
//   node deploy.mjs                        asks for a token, an account and a name
//   node deploy.mjs --name my-study-hall   the Worker: https://<name>.<subdomain>.workers.dev
//   node deploy.mjs --account <id>         pick the account when the token sees several
//   node deploy.mjs --rooms-only           only the rooms, for a page hosted elsewhere
//                                          (--with-page puts the page back)
//   node deploy.mjs --allowed-origins https://your-site.example,https://www.your-site.example
//   node deploy.mjs --ticket-secret ask    sitting down needs a ticket signed by your site:
//                                          ask (type it, hidden), new (make one, shown once),
//                                          off (remove it); never written to disk
//   node deploy.mjs --ticket-url <url> --signin-url <url>   told to the page in mode.js
//   node deploy.mjs --daily-cap 2000       sit-downs per UTC day (0: no limit)
//   node deploy.mjs --vendor <dir>         three.js and fonts from a folder instead of npm
//   node deploy.mjs --brand brand.json     commercial edition: a brand (and sponsor) laid over
//                                          pro/config.js for this hall; --brand off undoes it
//   node deploy.mjs --admin-token ask      commercial edition: the owner's dashboard at /host.
//                                          ask (type it, hidden; or ADMIN_TOKEN in CI), off (remove it)
//   node deploy.mjs --dry-run              build ./dist and print the plan; nothing is sent
//   node deploy.mjs --remove               delete the Worker and every room in it
//   CLOUDFLARE_API_TOKEN=... node deploy.mjs --yes   no questions (CI)
//
// What it does: checks the token, finds the account and its workers.dev
// subdomain (offering to make one), uploads the page as Workers Static
// Assets (free, and served without running the Worker), uploads worker.mjs
// with its three Durable Objects, sets the ticket secret if you gave one,
// switches the workers.dev address on, waits until it answers and prints the
// link. It remembers the name, the account and the settings above in
// .lamplit-deploy.json, never the token or the secret. Run it again after a
// change: rooms keep going.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createInterface } from "node:readline/promises";
import { TYPES, siteFiles, guessVendor, specifiers, writeTree } from "./pack.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const API = "https://api.cloudflare.com/client/v4";
const SAVED = path.join(here, ".lamplit-deploy.json");
const COMPATIBILITY_DATE = "2026-11-01";
const CLASSES = ["StudyRoom", "Lobby", "Quota"];
// Paths the Worker answers before the static files (the rest never wake it).
const WORKER_FIRST = ["/", "/index.html", "/mode.js", "/api/*", "/go/*", "/host", "/timer", "/timer/*", "/sitemap.xml", "/robots.txt"];
const RATE = { limit: 60, period: 60 }; // new sockets and rooms per address
const TOKEN_URL =
  "https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=" +
  encodeURIComponent(JSON.stringify([{ key: "workers_scripts", type: "edit" }, { key: "account_settings", type: "read" }])) +
  "&accountId=*&zoneId=all&name=" +
  encodeURIComponent("Lamplit deploy");

// ------------------------------------------------------------------ helpers
const tty = process.stdout.isTTY;
const paint = (n) => (s) => (tty ? `\x1b[${n}m${s}\x1b[0m` : s);
const bold = paint(1);
const dim = paint(2);
const green = paint(32);
const red = paint(31);
const say = (s = "") => console.log(s);
const step = (s) => say(`\n${bold(s)}`);
const ok = (s) => say(`${green("✓")} ${s}`);
function fail(s) {
  say(`\n${red("✗")} ${s}`);
  process.exit(1);
}

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const option = (name) => (argv.includes(`--${name}`) ? (argv[argv.indexOf(`--${name}`) + 1] ?? "") : undefined);
if (flag("help")) {
  const head = readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 27);
  say(head.map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
  process.exit(0);
}
const dry = flag("dry-run");
const interactive = process.stdin.isTTY && !flag("yes") && !dry;
const saved = existsSync(SAVED) ? JSON.parse(readFileSync(SAVED, "utf8")) : {};

async function ask(question, { def, secret } = {}) {
  if (!interactive) return def ?? "";
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (secret) {
    const write = rl._writeToOutput.bind(rl);
    rl._writeToOutput = (s) => write(s.startsWith(question) ? s : s.replace(/[^\r\n]/g, "•"));
  }
  const answer = (await rl.question(`${question}${def ? dim(` (${def})`) : ""} `)).trim();
  rl.close();
  if (secret) say();
  return answer || def || "";
}

async function cf(token, method, route, body) {
  const init = { method, headers: { authorization: `Bearer ${token}` } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers["content-type"] = "application/json";
  }
  let res;
  try {
    res = await fetch(API + route, init);
  } catch (error) {
    fail(`Could not reach Cloudflare (${error.cause?.code ?? error.message}). Check your connection.`);
  }
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && data.success !== false, status: res.status, result: data.result, errors: data.errors ?? [] };
}
const why = (r) => r.errors.map((e) => `${e.message} (${e.code})`).join("; ") || `HTTP ${r.status}`;

// ---------------------------------------------------------------- settings
const origins = (text) =>
  String(text)
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
function checkUrl(name, value) {
  if (!value) return null;
  try {
    const u = new URL(value);
    if (u.protocol === "https:" || u.hostname === "localhost" || u.hostname === "127.0.0.1") return u.toString();
  } catch {
    /* below */
  }
  fail(`--${name} must be a full https:// address.`);
}
const settings = {
  roomsOnly: flag("rooms-only") ? true : flag("with-page") ? false : Boolean(saved.roomsOnly),
  allowedOrigins: option("allowed-origins") !== undefined ? origins(option("allowed-origins")) : (saved.allowedOrigins ?? []),
  dailyCap: option("daily-cap") !== undefined ? Math.max(0, Math.floor(Number(option("daily-cap")) || 0)) : (saved.dailyCap ?? 0),
  ticketUrl: option("ticket-url") !== undefined ? checkUrl("ticket-url", option("ticket-url")) : (saved.ticketUrl ?? null),
  signinUrl: option("signin-url") !== undefined ? checkUrl("signin-url", option("signin-url")) : (saved.signinUrl ?? null),
  brand: option("brand") !== undefined ? (option("brand") === "off" || !option("brand") ? null : path.resolve(option("brand"))) : (saved.brand ?? null),
};
for (const o of settings.allowedOrigins) if (!/^https?:\/\/[^/\s]+$/.test(o)) fail(`${o} is not an origin (like https://your-site.example).`);
const secretChoice = option("ticket-secret"); // undefined: leave as it is
const adminChoice = option("admin-token"); // the owner's dashboard: ask, off, or undefined to leave it
if (adminChoice && !["ask", "off"].includes(adminChoice)) fail("--admin-token takes ask or off: the token never goes on the command line.");

// --------------------------------------------------------- files to upload
/** The Worker's modules: worker.mjs and what it imports, recursively. */
function moduleGraph(entry) {
  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name)) return;
    if (!existsSync(path.join(here, name))) fail(`worker.mjs needs ${name}, which is missing from ${here}.`);
    seen.add(name);
    for (const spec of specifiers(readFileSync(path.join(here, name), "utf8"))) {
      if (!spec.startsWith(".")) continue;
      const next = path.posix.normalize(path.posix.join(path.posix.dirname(name), spec));
      if (!next.startsWith("..")) visit(next); // a path out of this folder is text in a page, not a module
    }
  };
  visit(entry);
  return [...seen];
}

/** The upload API's content hash: SHA-256 of the base64 body and the extension, 32 hex characters. */
const assetHash = (url, bytes) =>
  createHash("sha256")
    .update(bytes.toString("base64") + path.extname(url).slice(1))
    .digest("hex")
    .slice(0, 32);

function bindings({ version, rate = true }) {
  const list = CLASSES.map((c, i) => ({ type: "durable_object_namespace", name: ["ROOMS", "LOBBY", "QUOTA"][i], class_name: c }));
  if (!settings.roomsOnly) list.push({ type: "assets", name: "ASSETS" });
  // The rate-limit namespace id is per account; any positive number works.
  if (rate) list.push({ type: "ratelimit", name: "ROOM_REQUESTS", namespace_id: "533001", simple: RATE });
  const text = (name, value) => value && list.push({ type: "plain_text", name, text: String(value) });
  text("VERSION", version);
  text("ALLOWED_ORIGINS", settings.allowedOrigins.join(","));
  text("DAILY_CAP", settings.dailyCap || "");
  text("TICKET_URL", settings.ticketUrl);
  text("SIGNIN_URL", settings.signinUrl);
  return list;
}

// --------------------------------------------------------------------- main
say(bold("Lamplit · deploy to Cloudflare"));

step("1. Build");
const modules = moduleGraph("worker.mjs");
const sources = modules.map((m) => readFileSync(path.join(here, m)));
const vendorDir = guessVendor(here, option("vendor"));
const { files: assets, missing } = settings.roomsOnly
  ? { files: new Map(), missing: [] }
  : await siteFiles({ here, vendorDir, host: true, offline: dry }).catch((error) => fail(error.message));
if (settings.brand) {
  // White-label from a JSON file: { brand: { name, line, ... }, sponsor: { ... } } (or just the brand's
  // fields), laid over pro/config.js in what is uploaded. The file on disk stays as it is.
  const config = path.join(here, "pro", "config.js");
  if (!existsSync(config)) fail("--brand needs the commercial edition: this folder has no pro/config.js.");
  let extra;
  try {
    extra = JSON.parse(readFileSync(settings.brand, "utf8"));
  } catch (error) {
    fail(`Could not read --brand ${settings.brand}: ${error.message}`);
  }
  const base = (await import(pathToFileURL(config).href)).default;
  const merged = { ...base, brand: { ...base.brand, ...(extra.brand ?? (extra.sponsor === undefined ? extra : {})) } };
  if (extra.sponsor !== undefined) merged.sponsor = extra.sponsor;
  const source = Buffer.from(`// pro/config.js with ${path.basename(settings.brand)} laid over it (deploy.mjs --brand).\nexport default ${JSON.stringify(merged, null, 2)};\n`);
  if (modules.includes("pro/config.js")) sources[modules.indexOf("pro/config.js")] = source;
  if (assets.has("/pro/config.js")) assets.set("/pro/config.js", source);
  ok(`Brand: ${merged.brand.name ?? "(name unchanged)"} from ${path.basename(settings.brand)}${merged.sponsor ? `, sponsor ${merged.sponsor.name}` : ""}.`);
}
const manifest = Object.fromEntries([...assets].map(([url, bytes]) => [url, { hash: assetHash(url, bytes), size: bytes.length }]));
const version = createHash("sha256")
  .update(Buffer.concat(sources))
  .update(JSON.stringify(manifest))
  .update(JSON.stringify(settings))
  .digest("hex")
  .slice(0, 12);
if (adminChoice !== undefined && !modules.includes("pro/host.server.mjs")) fail("--admin-token needs the commercial edition (pro/host.server.mjs).");
const zipped = gzipSync(Buffer.concat(sources)).length;
const assetBytes = [...assets.values()].reduce((n, b) => n + b.length, 0);
ok(
  `${modules.length} server modules (${(zipped / 1024).toFixed(0)} KB compressed; the free plan allows 3,072 KB)` +
    (settings.roomsOnly ? ", rooms only (no page)." : `, ${assets.size} page files (${(assetBytes / 1024).toFixed(0)} KB).`),
);
if (zipped > 3 * 1024 * 1024) fail("The Worker is over the free plan's 3 MB limit.");
for (const [url, bytes] of assets) if (bytes.length > 25 * 1024 * 1024) fail(`${url} is over the 25 MB limit for one file.`);

if (dry) {
  const dist = path.join(here, "dist");
  rmSync(dist, { recursive: true, force: true });
  const worker = new Map(modules.map((m, i) => [`/worker/${m}`, sources[i]]));
  writeTree(dist, new Map([...worker, ...[...assets].map(([url, bytes]) => [`/assets${url}`, bytes])]));
  const metadata = {
    main_module: "worker.mjs",
    compatibility_date: COMPATIBILITY_DATE,
    bindings: bindings({ version }),
    keep_bindings: ["secret_text"],
    migrations: { new_tag: "v1", new_sqlite_classes: CLASSES },
    ...(settings.roomsOnly
      ? {}
      : { assets: { jwt: "<completion token from the upload>", config: { html_handling: "auto-trailing-slash", not_found_handling: "none", run_worker_first: WORKER_FIRST } } }),
  };
  const secret = secretChoice === undefined ? "unchanged" : secretChoice === "off" ? "removed" : "set (through the secrets API, never on disk)";
  const admin = adminChoice === undefined ? "unchanged" : adminChoice === "off" ? "removed" : "set (asked for without echo, never on disk)";
  writeFileSync(path.join(dist, "plan.json"), JSON.stringify({ version, settings, ticketSecret: secret, adminToken: admin, metadata, modules, manifest, missing }, null, 2) + "\n");
  step("Plan (nothing was sent)");
  say(`  Worker      ${option("name") ?? saved.name ?? "lamplit"} on ${option("account") ?? saved.account ?? "the token's account"}`);
  say(`  Bindings    ROOMS → StudyRoom, LOBBY → Lobby, QUOTA → Quota (SQLite Durable Objects, migration v1)`);
  say(`              ${settings.roomsOnly ? "no ASSETS (rooms only)" : `ASSETS: ${assets.size} files`}, ROOM_REQUESTS: ${RATE.limit} per ${RATE.period} s per address`);
  say(`  Settings    ALLOWED_ORIGINS=${settings.allowedOrigins.join(",") || "(any)"} DAILY_CAP=${settings.dailyCap || "(none)"}`);
  say(`              TICKET_URL=${settings.ticketUrl ?? "(none)"} SIGNIN_URL=${settings.signinUrl ?? "(none)"} TICKET_SECRET: ${secret}`);
  if (adminChoice !== undefined) say(`              ADMIN_TOKEN: ${admin}${adminChoice === "off" ? "" : " (the dashboard at /host)"}`);
  if (!settings.roomsOnly) say(`  Worker first ${WORKER_FIRST.join(" ")}`);
  say(`  Steps       token → account → workers.dev subdomain → ${settings.roomsOnly ? "" : `${assets.size} files → `}worker.mjs → secret${adminChoice === undefined ? "" : " → ADMIN_TOKEN secret"} → address on → /api/health`);
  if (missing.length) say(`  ${dim(`Would download first (no vendor folder, nothing cached): ${missing.join(", ")}`)}`);
  ok(`Wrote ${path.relative(process.cwd(), dist) || "dist"}/ (version ${version}): worker/, assets/ and plan.json. Nothing was uploaded.`);
  process.exit(0);
}

step("2. Cloudflare token");
// Never from the command line: arguments end up in shell history and process lists.
let token = process.env.CLOUDFLARE_API_TOKEN ?? "";
if (!token) {
  say("You need an API token that can edit Workers. This link opens Cloudflare with the two permissions filled in:");
  say(`  ${TOKEN_URL}`);
  say(dim("  Account · Workers Scripts · Edit, and Account · Account Settings · Read. Create it, then paste it here."));
  token = await ask("Token:", { secret: true });
}
if (!token) fail("No token. Set CLOUDFLARE_API_TOKEN or run this in a terminal.");
const accounts = await cf(token, "GET", "/accounts?per_page=50");
if (accounts.status === 401 || accounts.status === 403) fail("Cloudflare did not accept that token. Check it was copied whole and has not expired.");
if (!accounts.ok) fail(`Cloudflare said: ${why(accounts)}`);
if (!accounts.result?.length) fail("The token cannot see any account. Give it the account permissions above.");
ok("Token works.");

step("3. Account");
let account =
  accounts.result.find((a) => a.id === (option("account") ?? process.env.CLOUDFLARE_ACCOUNT_ID)) ??
  accounts.result.find((a) => a.id === saved.account) ??
  (accounts.result.length === 1 ? accounts.result[0] : null);
if (!account) {
  if (!interactive) fail("The token sees several accounts: pass --account <id> or set CLOUDFLARE_ACCOUNT_ID.");
  accounts.result.forEach((a, i) => say(`  ${i + 1}. ${a.name} ${dim(a.id)}`));
  account = accounts.result[Number(await ask("Which one?", { def: "1" })) - 1];
  if (!account) fail("No such account.");
}
ok(`${account.name} ${dim(account.id)}`);
const A = `/accounts/${account.id}`;

let name = String(option("name") ?? saved.name ?? "");
if (!name) name = await ask("Worker name (it becomes part of the address):", { def: settings.roomsOnly ? "lamplit-rooms" : "lamplit" });
name = name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 54) || "lamplit";

if (flag("remove")) {
  step(`Remove ${name}`);
  if (interactive && (await ask(`Type ${name} to delete it and every room in it:`)) !== name) fail("Not removed.");
  const gone = await cf(token, "DELETE", `${A}/workers/scripts/${name}?force=true`);
  if (!gone.ok) fail(`Could not remove it: ${why(gone)}`);
  ok(`${name} is gone.`);
  rmSync(SAVED, { force: true });
  process.exit(0);
}

// The ticket secret: asked for or made now, sent to Cloudflare, never stored here.
let secret = null;
if (secretChoice !== undefined && secretChoice !== "off") {
  if (secretChoice === "new") {
    secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  } else if (secretChoice === "ask" || secretChoice === "") {
    secret = await ask("Ticket secret (the one your site signs tickets with):", { secret: true });
  } else {
    secret = secretChoice;
    say(dim("Tip: --ticket-secret ask keeps the secret out of your shell history."));
  }
  if (!secret || secret.length < 16) fail("A ticket secret needs at least 16 characters.");
}
// The dashboard's token: typed without echo (or ADMIN_TOKEN in CI), never shown or stored.
let adminToken = null;
if (adminChoice !== undefined && adminChoice !== "off") {
  adminToken = process.env.ADMIN_TOKEN || (await ask("Owner's token for the dashboard (16 characters or more):", { secret: true }));
  if (!adminToken || adminToken.length < 16 || /\s/.test(adminToken)) fail("The owner's token needs 16 characters or more, no spaces.");
}

step("4. Address");
const sub = await cf(token, "GET", `${A}/workers/subdomain`);
if (sub.status === 403) fail("The token cannot use Workers on this account. It needs Account · Workers Scripts · Edit.");
let subdomain = sub.ok ? sub.result?.subdomain : null;
if (!subdomain) {
  say("This account has no workers.dev address yet. Pick one: Lamplit will live at <name>.<this>.workers.dev.");
  const fallback = account.name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "my-workers";
  const want = (await ask("workers.dev name:", { def: fallback })).toLowerCase();
  const made = await cf(token, "PUT", `${A}/workers/subdomain`, { subdomain: want });
  if (!made.ok) fail(`Could not claim ${want}.workers.dev: ${why(made)}. Try another name.`);
  subdomain = made.result?.subdomain ?? want;
}
const url = `https://${name}.${subdomain}.workers.dev`;
ok(url);

// Don't overwrite somebody else's Worker that happens to share the name.
const scripts = await cf(token, "GET", `${A}/workers/scripts`);
if (!scripts.ok) fail(`Could not list Workers: ${why(scripts)}`);
const existing = scripts.result.find((s) => s.id === name);
if (existing) {
  const health = await fetch(`${url}/api/health`).then((r) => r.json()).catch(() => null);
  if (health?.app !== "lamplit" && saved.name !== name) {
    if (!interactive) fail(`A Worker called ${name} already exists and is not Lamplit. Pick another --name.`);
    if ((await ask(`A Worker called ${name} already exists and is not Lamplit. Type ${name} to replace it:`)) !== name) fail("Stopped.");
  }
}

step("5. Upload");
let assetsJwt = null;
if (!settings.roomsOnly) {
  const session = await cf(token, "POST", `${A}/workers/scripts/${name}/assets-upload-session`, { manifest });
  if (!session.ok) fail(`Cloudflare refused the file list: ${why(session)}`);
  assetsJwt = session.result?.jwt;
  const byHash = new Map([...assets].map(([u, bytes]) => [manifest[u].hash, { u, bytes }]));
  const buckets = session.result?.buckets ?? [];
  let sent = 0;
  for (const bucket of buckets) {
    const form = new FormData();
    for (const hash of bucket) {
      const file = byHash.get(hash);
      form.append(hash, new Blob([file.bytes.toString("base64")], { type: TYPES[path.extname(file.u)] ?? "application/octet-stream" }), hash);
    }
    // Files go up with the session's own token; the last batch returns the completion token.
    const up = await cf(session.result.jwt, "POST", `${A}/workers/assets/upload?base64=true`, form);
    if (!up.ok) fail(`A batch of files was refused: ${why(up)}`);
    if (up.result?.jwt) assetsJwt = up.result.jwt;
    sent += bucket.length;
  }
  ok(`${assets.size} page files (${sent} new or changed).`);
}

async function uploadWorker({ migrations, rate }) {
  const metadata = {
    main_module: "worker.mjs",
    compatibility_date: COMPATIBILITY_DATE,
    bindings: bindings({ version, rate }),
    keep_bindings: ["secret_text"], // the ticket secret stays across deploys
  };
  if (migrations) metadata.migrations = { new_tag: "v1", new_sqlite_classes: CLASSES };
  if (assetsJwt)
    metadata.assets = { jwt: assetsJwt, config: { html_handling: "auto-trailing-slash", not_found_handling: "none", run_worker_first: WORKER_FIRST } };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  modules.forEach((m, i) => form.append(m, new Blob([sources[i]], { type: "application/javascript+module" }), m));
  return cf(token, "PUT", `${A}/workers/scripts/${name}`, form);
}
let migrations = existing?.migration_tag !== "v1";
let rate = true;
let put = await uploadWorker({ migrations, rate });
// Recover from the two things an account can differ on, then try again.
for (let tries = 0; !put.ok && tries < 2; tries++) {
  const text = why(put).toLowerCase();
  if (migrations && text.includes("migration")) migrations = false;
  else if (rate && text.includes("ratelimit")) {
    rate = false;
    say(dim("This account refused the rate-limit binding; deploying without it (the rooms still limit each socket)."));
  } else break;
  put = await uploadWorker({ migrations, rate });
}
if (!put.ok) fail(`Upload refused: ${why(put)}`);
ok(`Uploaded version ${version}.`);

if (secretChoice === "off") {
  const gone = await cf(token, "DELETE", `${A}/workers/scripts/${name}/secrets/TICKET_SECRET`);
  if (!gone.ok && gone.status !== 404) fail(`Could not remove the ticket secret: ${why(gone)}`);
  ok("Ticket secret removed: anyone can sit down.");
} else if (secret) {
  const set = await cf(token, "PUT", `${A}/workers/scripts/${name}/secrets`, { name: "TICKET_SECRET", text: secret, type: "secret_text" });
  if (!set.ok) fail(`Could not set the ticket secret: ${why(set)}`);
  ok("Ticket secret set: sitting down needs a ticket signed with it.");
  if (secretChoice === "new") {
    say(`  ${bold(secret)}`);
    say(dim("  Shown this once. Put the same value in your site's ticket signer; Cloudflare keeps the only other copy."));
  }
}
if (adminChoice === "off") {
  const gone = await cf(token, "DELETE", `${A}/workers/scripts/${name}/secrets/ADMIN_TOKEN`);
  if (!gone.ok && gone.status !== 404) fail(`Could not remove the owner's token: ${why(gone)}`);
  ok("Owner's token removed: the dashboard is off.");
} else if (adminToken) {
  const set = await cf(token, "PUT", `${A}/workers/scripts/${name}/secrets`, { name: "ADMIN_TOKEN", text: adminToken, type: "secret_text" });
  if (!set.ok) fail(`Could not set the owner's token: ${why(set)}`);
  ok(`Owner's token set: the dashboard is at ${url}/host`);
}

const on = await cf(token, "POST", `${A}/workers/scripts/${name}/subdomain`, { enabled: true, previews_enabled: false });
if (!on.ok) fail(`Could not switch on ${url}: ${why(on)}`);
writeFileSync(SAVED, JSON.stringify({ name, account: account.id, url, ...settings }, null, 2) + "\n");

step("6. Check");
let live = false;
for (let i = 0; i < 45 && !live; i++) {
  const health = await fetch(`${url}/api/health`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  live = health?.version === version;
  if (!live) await new Promise((r) => setTimeout(r, 2000));
}
if (!live) say(`${dim("…")} Uploaded, but ${url} is not answering yet. New workers.dev addresses can take a minute or two.`);
else {
  ok("The rooms answer.");
  if (!settings.roomsOnly) {
    const mode = await fetch(`${url}/mode.js`, { cache: "no-store" })
      .then((r) => r.text())
      .catch(() => "");
    if (/"live":\{/.test(mode)) ok("The page is in live mode.");
    else say(`${red("!")} ${url}/mode.js did not answer with live rooms. Check the Worker's static assets settings.`);
  }
}
if (settings.roomsOnly) {
  say(`\n${bold("Your rooms are online:")} ${url}`);
  say("Point your page at them with this mode.js next to its index.html:");
  say(`  export default ${JSON.stringify({ live: { rooms: url, ticket: settings.ticketUrl, signin: settings.signinUrl } })};`);
  if (!settings.allowedOrigins.length) say(dim("  Add --allowed-origins https://your-site.example so only your page can use them."));
} else {
  say(`\n${bold("Your study hall is online:")} ${url}`);
  say(dim("Share the link. Run this again after you change something; people in the rooms keep their desks."));
}
