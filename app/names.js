/*! Lamplit 1.4.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// Names, flags and the check every name passes before anyone else sees it.
// Pure: no page, no clock, no randomness of its own (pass an rng in), so the
// browser, the room server and the tests all run the same code.

const ADJECTIVES = [
  "Quiet", "Amber", "Velvet", "Misty", "Gentle", "Silver", "Golden", "Cedar",
  "Willow", "Hazel", "Copper", "Ivory", "Cobalt", "Saffron", "Linen", "Maple",
  "Paper", "Rainy", "Sunny", "Starlit", "Moonlit", "Steady", "Patient", "Curious",
  "Lucky", "Brave", "Mellow", "Bright", "Calm", "Clever", "Cosy", "Early",
  "Late", "Little", "Kind", "Sleepy", "Swift", "Tidy", "Warm", "Wise",
  "Woolly", "Honey", "Indigo", "Juniper", "Lemon", "Olive", "Plum", "Sage",
];

const NOUNS = [
  "Heron", "Fox", "Moth", "Otter", "Finch", "Lantern", "Comet", "Fern",
  "Owl", "Badger", "Wren", "Robin", "Hare", "Lynx", "Panda", "Koala",
  "Seal", "Swan", "Crane", "Sparrow", "Beetle", "Bee", "Pebble", "Acorn",
  "Clover", "Thistle", "Pine", "Birch", "Harbor", "Meadow", "Brook", "Cloud",
  "Ember", "Quill", "Inkwell", "Atlas", "Compass", "Teapot", "Kettle", "Biscuit",
  "Noodle", "Dumpling", "Mochi", "Muffin", "Pretzel", "Tangerine", "Walnut", "Pigeon",
];

/** A friendly two-word name, e.g. "Quiet Heron". */
export function generatedName(rng) {
  const a = ADJECTIVES[Math.floor(rng() * ADJECTIVES.length) % ADJECTIVES.length];
  const n = NOUNS[Math.floor(rng() * NOUNS.length) % NOUNS.length];
  return `${a} ${n}`;
}

export const NAME_MAX = 20;

// Words a name may not contain. Unambiguous ones are refused anywhere in the
// name (spaces and punctuation removed, look-alike digits folded back to
// letters); short ones that hide inside ordinary words (Sussex, grape,
// spice, Hancock) only as a word of their own or the whole name. Short and
// plain on purpose: it stops the obvious, and anyone's name can be hidden
// on your own screen.
const ANYWHERE = [
  "fuck", "shit", "nigg", "whore", "slut", "bitch", "asshole", "retard",
  "porn", "penis", "vagina", "hitler", "pussy", "bastard", "twat",
];
const AS_WORD = ["sex", "rape", "spic", "dick", "cock", "fag", "kike", "nazi", "chink", "cunt", "wank", "anal", "cum"];

const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", "@": "a", $: "s" };
const fold = (text) => text.toLowerCase().replace(/[0-9@$]/g, (c) => LEET[c] ?? c);

/**
 * Clean a name someone typed. Returns the name to show, or null when it
 * cannot be shown (empty after cleaning, a link, or a blocked word).
 */
export function cleanName(text, max = NAME_MAX) {
  if (typeof text !== "string") return null;
  // drop control, format (zero-width, bidirectional) and private-use characters
  let s = text.normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cs}]/gu, "");
  // letters, marks, digits, spaces and a little punctuation only
  s = s.replace(/[^\p{L}\p{M}\p{N} .\-'_]/gu, "");
  s = s.replace(/\s+/g, " ").trim();
  const chars = Array.from(s);
  if (chars.length > max) s = chars.slice(0, max).join("").trim();
  if (!s) return null;
  const folded = fold(s);
  const flat = folded.replace(/[^\p{L}]/gu, "");
  if (/(?:https?|www|\.com|\.net|\.org)/i.test(s) || /(?:http|www)/.test(flat)) return null;
  for (const word of ANYWHERE) if (flat.includes(word)) return null;
  const words = folded.split(/[^\p{L}]+/u).filter(Boolean);
  for (const word of AS_WORD)
    if (flat === word || flat === `${word}s` || words.some((w) => w === word || w === `${word}s`)) return null;
  return s;
}

/** A two-letter region code as the country it names, or null. Cloudflare
 * reports XX for unknown and T1 for Tor; neither is a flag. */
export function validCountry(code) {
  return typeof code === "string" && /^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1" ? code : null;
}

/** The flag emoji for a region code (regional indicator symbols). */
export function flagEmoji(code) {
  const c = validCountry(code);
  if (!c) return "";
  return String.fromCodePoint(...[...c].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

/** The country's English name where the runtime knows it, else the code. */
export function countryName(code, locale = "en") {
  const c = validCountry(code);
  if (!c) return "";
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(c) ?? c;
  } catch {
    return c;
  }
}

// Where simulated studiers on the sample build come from, weighted roughly
// like a busy evening across time zones. Sample only: never shown as real.
export const SAMPLE_COUNTRIES = [
  "US", "US", "US", "IN", "IN", "BR", "BR", "KR", "KR", "JP", "GB", "DE",
  "FR", "ES", "MX", "ID", "PH", "VN", "TR", "CA", "AU", "IT", "NL", "PL",
  "EG", "NG", "AR", "CO", "CN", "TW", "SE", "PT", "TH", "MY", "ZA", "UA",
];
