#!/usr/bin/env node
/*! Lamplit 1.4.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// pack.mjs - the files a browser needs, gathered for serve.mjs, deploy.mjs and
// wrangler's build step. No dependencies, Node.js 22 or later.
//
//   node pack.mjs --out dist/assets [--vendor <dir>]   write them to a folder
//
// The page's own files sit in this folder (never .mjs server code, dotfiles or
// mode.js when building for a host: a host answers /mode.js itself), and the
// commercial edition's page files in pro/ when that folder is there. The
// shared runtime it imports sits in _shared/, beside this folder (the
// SkillBay site and the download package) or inside it (the open-source
// repository). three.js and the fonts the page names come from a vendor
// folder when there is one, otherwise from their npm tarballs, pinned by
// SHA-512 and cached in the system temp folder.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const THREE = {
  version: "0.186.1",
  tarball: "https://registry.npmjs.org/three/-/three-0.186.1.tgz",
  integrity: "sha512-blFeqb49wRCSGUGj7gtpfnSGHy2lwDk94RhUmS1c/hTby70kvChbWpkJ4Pm1390LqzzvTmzgXKHPEafJwCb8jA==",
};

// The site's font families: npm package, its SHA-512, and each face as
// [file part, weight, stretch?] in <name>-latin-<part>.woff2.
export const FONTS = {
  "Inter Variable": ["@fontsource-variable/inter@5.3.0", "sha512-OupL48va4JNofb97w6NYeF9S7W/kHNKM0Er8Dem5nqi4jeOLrVJDoE8tZEpnMJmtkvNbB1EIPPwHcdkF6b1oUA==", [["wght-normal","100 900"],["wght-italic","100 900"]]],
  "Space Grotesk Variable": ["@fontsource-variable/space-grotesk@5.3.0", "sha512-2IxmvfB08i9vnGB3Ym/AXvhRE+8XOjWMXIyDum03c+tPwH0FUoMNQfGpU8NXPxjbws0Vvss3AH0Zqt4oJBBAdw==", [["wght-normal","300 700"]]],
  "Fraunces Variable": ["@fontsource-variable/fraunces@5.3.0", "sha512-9BYGySn4AHEJdgp9Z28tQ3X+laJMEOITXkQarZXeloWQZDq5oOvXJ3kDA8c7MGIfpogIaZfjrQBqmda8POOCKA==", [["wght-normal","100 900"],["wght-italic","100 900"]]],
  "JetBrains Mono Variable": ["@fontsource-variable/jetbrains-mono@5.3.0", "sha512-F32xpS2NsGYoQi2ADSkKTgpJj7ozajsGgDJ8woTnqjmIB+dxDIqImjl4pXZVEExu8UFZ2ndhmX18EBS/hdz3Lw==", [["wght-normal","100 800"]]],
  "Instrument Serif": ["@fontsource/instrument-serif@5.3.0", "sha512-mDiaIg0u67sYV59fie92Wz4sM8UiVlbL7fLxnFPCKkX15DMASEnQTREbaP5S5/3DCcsoAOcQ0sV9E4AeY4QqYQ==", [["400-normal","400"],["400-italic","400"]]],
  "Bricolage Grotesque Variable": ["@fontsource-variable/bricolage-grotesque@5.3.0", "sha512-TLi9Q4hJjS2UvoTMRSS2nHu6c4R56lAw60NR9QYtVRCHn0XtsFpiEhNffZ8Glsoxu6wEEwLKBP8lb94J52PNBA==", [["wght-normal","200 800"]]],
  "Archivo Variable": ["@fontsource-variable/archivo@5.3.0", "sha512-HogK8FJelrD1o7TlZlkIVtHgc20bO5PZRWE7mUeUTdMN055alznQV6/00J00IBeu8FQAH4s3zW9UJNvKExXf+g==", [["wdth-normal","100 900","62% 125%"],["wdth-italic","100 900","62% 125%"]]],
  "Unbounded Variable": ["@fontsource-variable/unbounded@5.3.0", "sha512-ea565Ncn4r7gPdBEHcmaF31V11hDfkL7b/JCklLobQbMfbu2ZZQrVWNgdeEFWFLqNh36yhieZWOgxdAnMTzrLg==", [["wght-normal","200 900"]]],
  "Caveat Variable": ["@fontsource-variable/caveat@5.3.0", "sha512-Q3mjghoYIlXgwqBPJKZ4q6f3zu921Gq7UU76r9Z+NAmhapHfX130GIFpOCYf8vt2SIcgCi9RHDT7anfJKg/kiA==", [["wght-normal","400 700"]]],
  "Press Start 2P": ["@fontsource/press-start-2p@5.3.0", "sha512-gxWFxdeDglPhEYSwEeooomcaFK8kSQYLQwVxfnOJeYRj2sPEHXjpVtFgEaYfqzOjuAJGrIcJOipu2KY5YkbyuQ==", [["400-normal","400"]]],
  "DM Serif Display": ["@fontsource/dm-serif-display@5.3.0", "sha512-ecRclUcYeto9fB7ghkB36H4MtUoaUYFjjornWYYeLCMHzaWEDPk2kIWgZOq0mKBNRxclRSieKcFeLonlMYDTKg==", [["400-normal","400"],["400-italic","400"]]],
  "Syne Variable": ["@fontsource-variable/syne@5.3.0", "sha512-GUNH65fUfWHQcX7bO0BGgScE465gawpTId45aDfhHcVj/upbb6b+2d++5keKP128vK8+LtE4dvLkKTsxoh7TwA==", [["wght-normal","400 800"]]],
};
export const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

/** Files of this folder a browser loads. Never server code (.mjs), dotfiles or package files. */
export const isPageFile = (name) => !name.startsWith(".") && /\.(html|js|css|svg)$/.test(name);
/** Files of pro/ a browser loads: plugin scripts and styles, a logo, a favicon, a share image. */
export const isProFile = (name) => !name.startsWith(".") && /\.(js|css|svg|png|jpe?g|webp|ico)$/.test(name);

/** The shared runtime folder: beside this folder, or inside it in the repository layout. */
export function sharedDir(here) {
  const dir = [path.join(here, "..", "_shared"), path.join(here, "_shared")].find((d) => existsSync(path.join(d, "stage.js")));
  if (!dir) throw new Error("Missing _shared/stage.js. Keep the _shared folder beside (or inside) this folder.");
  return dir;
}

const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");
/** Module specifiers a script imports, statically or dynamically. */
export function specifiers(text) {
  const src = stripComments(text);
  return [...src.matchAll(/\bfrom\s*["']([^"']+)["']/g), ...src.matchAll(/\bimport\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]);
}

/**
 * Page files as a Map of URL path -> Buffer: this folder's page files, the
 * _shared modules they import (followed), and the icon at both its paths.
 */
export function pageFiles(here, { host = false } = {}) {
  const out = new Map();
  for (const name of readdirSync(here).sort()) {
    if (!isPageFile(name) || (host && name === "mode.js")) continue;
    out.set(`/${name}`, readFileSync(path.join(here, name)));
  }
  const pro = path.join(here, "pro");
  if (existsSync(pro)) for (const name of readdirSync(pro).sort()) if (isProFile(name)) out.set(`/pro/${name}`, readFileSync(path.join(pro, name)));
  const shared = sharedDir(here);
  const queue = [...out].filter(([p]) => p.endsWith(".js")).map(([p, b]) => [p, b.toString("utf8")]);
  while (queue.length) {
    const [from, text] = queue.shift();
    for (const spec of specifiers(text)) {
      if (!spec.startsWith(".")) continue;
      const url = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
      if (!url.startsWith("/_shared/") || out.has(url)) continue;
      const file = path.join(shared, ...url.slice(9).split("/"));
      if (!existsSync(file)) throw new Error(`${from} imports ${spec}, which is not in _shared/.`);
      const bytes = readFileSync(file);
      out.set(url, bytes);
      queue.push([url, bytes.toString("utf8")]);
    }
  }
  const icon = readFileSync(path.join(shared, "icon.svg"));
  out.set("/_shared/icon.svg", icon);
  out.set("/demos/_shared/icon.svg", icon); // the page links the icon at the SkillBay site's path
  return out;
}

export const sri = (bytes) => `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
const tarballOf = (pkg) => {
  const [, name, version] = pkg.match(/^(@?[^@]+)@(.+)$/);
  return `https://registry.npmjs.org/${name}/-/${name.split("/").pop()}-${version}.tgz`;
};

/** A pinned download, from the cache when it is there. null when offline and not cached. */
async function download(url, integrity, offline) {
  const cache = path.join(tmpdir(), "lamplit-pack-cache");
  const file = path.join(cache, createHash("sha256").update(url).digest("hex").slice(0, 20));
  if (existsSync(file)) {
    const bytes = readFileSync(file);
    if (sri(bytes) === integrity) return bytes;
  }
  if (offline) return null;
  let res;
  try {
    res = await fetch(url);
  } catch (error) {
    throw new Error(`Could not download ${url} (${error.cause?.code ?? error.message}).`);
  }
  if (!res.ok) throw new Error(`Could not download ${url} (HTTP ${res.status}).`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (sri(bytes) !== integrity) throw new Error(`${url} did not match its pinned checksum. Not using it.`);
  mkdirSync(cache, { recursive: true });
  writeFileSync(file, bytes);
  return bytes;
}

/** Read a .tgz into a Map of path -> Buffer (ustar, as npm packs it). */
export function untar(gz) {
  const tar = gunzipSync(gz);
  const files = new Map();
  let longName = null;
  for (let at = 0; at + 512 <= tar.length; ) {
    const head = tar.subarray(at, at + 512);
    if (head.every((b) => b === 0)) break;
    const field = (start, len) => head.subarray(start, start + len).toString("utf8").replace(/\0.*$/s, "");
    const size = parseInt(field(124, 12).trim() || "0", 8);
    const kind = field(156, 1);
    const prefix = field(345, 155);
    const name = longName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    longName = null;
    const body = tar.subarray(at + 512, at + 512 + size);
    if (kind === "L") longName = body.toString("utf8").replace(/\0.*$/s, "");
    else if (kind === "0" || kind === "") files.set(name.replace(/^package\//, ""), Buffer.from(body));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

/** The font families a page names in its CSS, HTML or scripts. */
export const fontFamilies = (texts) => Object.keys(FONTS).filter((family) => texts.some((t) => t.includes(family)));

/**
 * three.js (the files the scripts import, followed) and the fonts the page
 * names (with a fonts.css), as { files: Map of /vendor/... -> Buffer,
 * missing: [what could not be had offline] }.
 */
export async function vendorFiles({ vendorDir, texts = [], scripts = [], offline = false }) {
  const files = new Map();
  const missing = [];
  const faces = [];
  for (const family of fontFamilies(texts)) {
    const [pkg, integrity, list] = FONTS[family];
    const slug = pkg.replace(/^@[^/]+\//, "").replace(/@.*$/, "");
    const local = vendorDir && existsSync(path.join(vendorDir, "fonts")) ? path.join(vendorDir, "fonts") : null;
    let pack = null;
    const get = async (inVendor, inTar) => {
      if (local && existsSync(path.join(local, inVendor))) return readFileSync(path.join(local, inVendor));
      pack ??= await download(tarballOf(pkg), integrity, offline).then((b) => (b ? untar(b) : new Map()));
      return pack.get(inTar) ?? null;
    };
    for (const [part, weight, stretch] of list) {
      const file = `${slug}-latin-${part}.woff2`;
      const bytes = await get(file, `files/${file}`);
      if (!bytes) {
        missing.push(`${pkg} (${file})`);
        continue;
      }
      files.set(`/vendor/fonts/${file}`, bytes);
      faces.push(
        `@font-face{font-family:"${family}";font-style:${part.endsWith("italic") ? "italic" : "normal"};font-display:swap;font-weight:${weight};` +
          `${stretch ? `font-stretch:${stretch};` : ""}src:url("./${file}") format("woff2-variations"),url("./${file}") format("woff2");}`,
      );
    }
    const license = await get(`${slug}.LICENSE.txt`, "LICENSE");
    if (license) files.set(`/vendor/fonts/${slug}.LICENSE.txt`, license);
  }
  files.set("/vendor/fonts/fonts.css", Buffer.from(faces.join("\n") + "\n"));

  const needs = [];
  for (const text of scripts)
    for (const spec of specifiers(text)) {
      if (spec === "three") needs.push("build/three.module.js");
      else if (spec.startsWith("three/addons/")) needs.push(`examples/jsm/${spec.slice(13)}`);
    }
  if (needs.length) {
    const threeDir = vendorDir && existsSync(path.join(vendorDir, "three", "three.module.js")) ? path.join(vendorDir, "three") : null;
    const pack = threeDir ? null : await download(THREE.tarball, THREE.integrity, offline).then((b) => (b ? untar(b) : null));
    if (!threeDir && !pack) missing.push(`three@${THREE.version}`);
    else {
      const done = new Set();
      needs.push("LICENSE");
      while (needs.length) {
        const rel = needs.shift();
        if (done.has(rel)) continue;
        done.add(rel);
        const local = rel === "LICENSE" ? "LICENSE.txt" : rel.replace(/^build\//, "").replace(/^examples\/jsm\//, "addons/");
        const bytes = threeDir ? (existsSync(path.join(threeDir, local)) ? readFileSync(path.join(threeDir, local)) : null) : pack.get(rel);
        if (!bytes) throw new Error(`three.js ${THREE.version} has no ${rel}.`);
        files.set(`/vendor/three/${local}`, bytes);
        if (!rel.endsWith(".js")) continue;
        // Addons import each other and three; follow them.
        for (const spec of specifiers(bytes.toString("utf8"))) {
          if (spec.startsWith(".")) needs.push(path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec)));
          else if (spec === "three") needs.push("build/three.module.js");
          else if (spec.startsWith("three/addons/")) needs.push(`examples/jsm/${spec.slice(13)}`);
        }
      }
    }
  }
  return { files, missing };
}

/** Everything a browser loads: the page, the shared runtime, three.js and fonts. */
export async function siteFiles({ here, vendorDir, offline = false, host = false }) {
  const files = pageFiles(here, { host });
  const texts = [...files].filter(([p]) => /\.(html|css|js)$/.test(p)).map(([, b]) => b.toString("utf8"));
  const scripts = [...files].filter(([p]) => p.endsWith(".js")).map(([, b]) => b.toString("utf8"));
  const vendor = await vendorFiles({ vendorDir, texts, scripts, offline });
  for (const [p, bytes] of vendor.files) files.set(p, bytes);
  return { files, missing: vendor.missing };
}

/** A vendor folder near this one, if there is one (the SkillBay site keeps public/vendor). */
export const guessVendor = (here, given) =>
  [given, path.join(here, "vendor"), path.join(here, "..", "vendor"), path.join(here, "..", "..", "vendor")].find(
    (dir) => dir && existsSync(path.join(dir, "three")),
  );

/** Write files to a folder, replacing what was there. */
export function writeTree(dir, files) {
  rmSync(dir, { recursive: true, force: true });
  for (const [url, bytes] of files) {
    const file = path.join(dir, ...url.split("/").filter(Boolean));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
}

// node pack.mjs --out <dir>: the Worker's static assets (wrangler.jsonc runs this).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const usage = "node pack.mjs [--out dist/assets] [--vendor <dir>]\n  writes the page's files, _shared/ and the vendored three.js and fonts to --out";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out" || args[i] === "--vendor") i++;
    else {
      const help = args[i] === "--help" || args[i] === "-h";
      if (help) console.log(usage);
      else console.error(`Unknown option ${args[i]}\n${usage}`);
      process.exit(help ? 0 : 1);
    }
  }
  const option = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
  const here = path.dirname(fileURLToPath(import.meta.url));
  const out = path.resolve(option("out") ?? "dist/assets");
  try {
    const { files } = await siteFiles({ here, vendorDir: guessVendor(here, option("vendor")), host: true });
    writeTree(out, files);
    const bytes = [...files.values()].reduce((n, b) => n + b.length, 0);
    console.log(`Wrote ${files.size} files (${(bytes / 1024).toFixed(0)} KB) to ${path.relative(process.cwd(), out) || "."}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
