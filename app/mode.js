/*! Lamplit 1.0.0 | SkillBay Agent Skill | https://skillbay.dev/skills/study-with-me-rooms-3d | AGPL-3.0 License */
// How this page connects. The file as written is the sample: no room server,
// simulated studiers. A host that serves live rooms replaces this file's
// answer (worker.mjs and serve.mjs answer this path themselves), for example
//   export default { live: { rooms: "", ticket: null, signin: null } };
// rooms: "" means the page's own origin; a full origin points at a room
// Worker elsewhere. ticket: a URL the page POSTs to (with its cookies) for a
// short-lived signed ticket before it sits down; signin: where to send people
// who are not signed in. Both stay null when anyone may sit down.
const mode = { live: null };
export default mode;
