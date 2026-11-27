/*! Lamplit 1.2.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// The brief for this study hall. Everything a host or a buyer changes to make
// it theirs lives here: the name and voice, the rooms, the timer presets, what
// people can say they are working on, and the simulated room the sample shows.
// The live parts (who is in a room, for how long) always come from the room
// server; nothing below is ever shown as a real person.

export default {
  brand: {
    name: "Lamplit",
    // the one line under the name on the first screen
    line: "Study together, quietly. Everyone at a desk here is working right now.",
    // shown on the sample (skill page) build only
    sampleNote: "Sample room · these studiers are simulated",
  },

  // The rooms, in the order the picker shows them. `module` is the file that
  // builds the room; `seats` must match that module's ROOM.seats.
  rooms: [
    {
      id: "library",
      module: "./room-library.js",
      title: "The Reading Room",
      line: "A vaulted library after dark. Rain on tall windows, a green lamp on every desk.",
      seats: 24,
    },
    {
      id: "train",
      module: "./room-train.js",
      title: "The Night Train",
      line: "A lounge car crossing snowy hills under the moon. Table lamps, the hum of the rails.",
      seats: 16,
    },
    {
      id: "glass",
      module: "./room-glass.js",
      title: "The Glasshouse",
      line: "A café under glass on a rainy morning. Ferns, terracotta and the smell of coffee.",
      seats: 20,
    },
  ],

  // Focus and break lengths in minutes. The first is the default.
  presets: [
    { id: "classic", label: "25 / 5", focus: 25, rest: 5, long: 15 },
    { id: "deep", label: "50 / 10", focus: 50, rest: 10, long: 20 },
    { id: "long", label: "90 / 15", focus: 90, rest: 15, long: 30 },
  ],
  // a long break after this many focus blocks in a row
  longEvery: 4,
  // the custom timer's bounds, minutes
  limits: { focusMin: 1, focusMax: 360, restMin: 1, restMax: 60 },

  // What someone can say they are working on. Indexes go over the wire, so
  // append new ones at the end and never reorder.
  subjects: [
    "Exam prep",
    "Coding",
    "Writing",
    "Reading",
    "Languages",
    "Maths",
    "Science",
    "Design",
    "Work",
    "Music practice",
    "Research",
    "Something else",
  ],

  // What a cheer can be. Indexes go over the wire as names.
  cheers: [
    { id: "clap", label: "Applause", glyph: "👏" },
    { id: "tea", label: "Have a tea", glyph: "🍵" },
    { id: "star", label: "Keep going", glyph: "✨" },
  ],

  // The simulated room on the sample build: how full each room is, and the
  // seed that picks names, looks, flags and what everyone is doing.
  sample: {
    seed: 26112026,
    fill: { library: 17, train: 11, glass: 13 },
    // seconds between simulated events (someone finishes, takes a break, arrives)
    beat: 9,
  },

  // Sounds a session starts with (0..1); the radio is off until asked for.
  mix: {
    master: 0.8,
    rain: 0.55,
    room: 0.45,
    keys: 0,
    pencil: 0.25,
    pages: 0.2,
    radio: 0,
  },
};
