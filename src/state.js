// state.js — the show's state and pure helpers (no DOM). Scores and the scene survive a refresh.

const Show = {
  people: CONFIG.PEOPLE,
  scene: 0,
  scores: SQUADS.map(() => 0),
  muted: false,
};

const SAVE_KEY = 'judgment-day-v1';
const SQUAD_KEY = 'judgment-day-squads';

// Number-card ranges: split the head count as evenly as possible, bigger squads first.
function squadRanges(n, people) {
  const base = Math.floor(people / n), extra = people % n, out = [];
  let from = 1;
  for (let i = 0; i < n; i++) {
    const size = base + (i < extra ? 1 : 0);
    out.push(size > 0 ? (size === 1 ? String(from) : from + ' – ' + (from + size - 1)) : '–');
    from += size;
  }
  return out;
}

// Cells by the last digit of your phone number (user, 2026-12-03: arbitrary, splits any count evenly):
// 0-9 cut into n runs, e.g. 3 cells → 0 – 3, 4 – 6, 7 – 9.
function digitRanges(n) {
  const base = Math.floor(10 / n), extra = 10 % n, out = [];
  let from = 0;
  for (let i = 0; i < n; i++) {
    const size = base + (i < extra ? 1 : 0);
    out.push(size === 1 ? String(from) : from + ' – ' + (from + size - 1));
    from += size;
  }
  return out;
}

// Rebuild SQUADS in place (everything holds a reference to it). Same count keeps the scores.
function setSquads(names, people) {
  const n = Math.max(SQUAD_LIMITS.min, Math.min(SQUAD_LIMITS.max, names.length));
  people = Math.max(n, Math.round(Number(people) || CONFIG.PEOPLE));
  const clean = [];
  for (let i = 0; i < n; i++) clean.push(String(names[i] || '').trim().toUpperCase().slice(0, 24) || DEFAULT_SQUADS[i]);
  const ranges = squadRanges(n, people);
  const changedCount = n !== SQUADS.length;
  SQUADS.length = 0;
  clean.forEach((name, i) => SQUADS.push({ name, range: ranges[i] }));
  Show.people = people;
  if (changedCount || Show.scores.length !== n) Show.scores = SQUADS.map(() => 0);
  // What the voice says for each squad (custom names are rendered on the fly, see Voice.loadSquads).
  for (let i = 0; i < SQUAD_LIMITS.max; i++) {
    if (i < n) VOICE_LINES['sq' + i] = clean[i].charAt(0) + clean[i].slice(1).toLowerCase() + '.';
    else if (i >= 6) delete VOICE_LINES['sq' + i];
  }
  for (let i = 0; i < 6 && i < n; i++) if (clean[i] === DEFAULT_SQUADS[i]) VOICE_LINES['sq' + i] = DEFAULT_VOICE_SQ[i];
  try { localStorage.setItem(SQUAD_KEY, JSON.stringify({ names: clean, people })); } catch (e) { /* private window */ }
  saveShow();
}
const DEFAULT_VOICE_SQ = [0, 1, 2, 3, 4, 5].map(i => VOICE_LINES['sq' + i]);

function saveShow() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ scene: Show.scene, scores: Show.scores })); } catch (e) { /* private window */ }
}

function loadShow() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SQUAD_KEY) || 'null'); } catch (e) { /* ignore */ }
  if (saved && Array.isArray(saved.names)) setSquads(saved.names, saved.people);
  else { SQUADS.forEach((s, i) => { s.range = squadRanges(SQUADS.length, CONFIG.PEOPLE)[i]; }); Show.people = CONFIG.PEOPLE; }
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!s) return;
    if (Number.isInteger(s.scene) && s.scene >= 0 && s.scene < SCENES.length) Show.scene = s.scene;
    if (Array.isArray(s.scores) && s.scores.length === SQUADS.length) Show.scores = s.scores.map(n => Number(n) || 0);
  } catch (e) { /* ignore */ }
}

// Squad indices, best first. Ties keep squad order (the host settles real ties by eye).
function rankSquads(scores) {
  return scores.map((s, i) => i).sort((a, b) => scores[b] - scores[a] || a - b);
}

// Snake draft: 1st→6th, 6th→1st, … `picks` long.
function snakeOrder(rank, picks) {
  const out = [];
  for (let pass = 0; out.length < picks; pass++) {
    const row = pass % 2 === 0 ? rank : rank.slice().reverse();
    for (const s of row) { if (out.length < picks) out.push(s); }
  }
  return out;
}

function fmtClock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
