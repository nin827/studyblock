// localStorage store (source of truth), cookie cache, import/export.

import { requestPersistentStorage } from './pwa.js';
import { isLang, DEFAULT_LANG, LANG_IDS } from './languages.js';
import { parseJournal } from './journal.js';
import { sanitizeVisual } from './visual.js';

const KEY = 'studyblock:data';
const VERSION = 1;

const empty = () => ({ version: VERSION, attempts: [] });

// ---- change notifications (the data folder listens to these; no import cycle) ----

const saveListeners = new Set();

// Registers fn() to be called after every successful save of attempts, presets or the draft.
// Returns an unsubscribe function.
export function onSaved(fn) {
  saveListeners.add(fn);
  return () => saveListeners.delete(fn);
}

function notifySaved() {
  // Ask the browser not to evict our storage (call-once inside pwa.js; harmless on file://).
  requestPersistentStorage().catch(() => {});
  for (const fn of saveListeners) {
    try { fn(); } catch (e) { console.error('StudyBlock: save listener failed', e); }
  }
}

// ---- unreadable data: back it up before anything overwrites it ----
//
// When `studyblock:data` doesn't parse (or has the wrong shape, e.g. a newer version), load()
// returns an empty store so the app keeps working, but the raw string is first copied to
// `studyblock:data.bak-<ms>` (at most BACKUP_MAX kept, newest win; an identical backup is reused).
// save() re-checks the stored string and refuses to overwrite it while no backup exists
// (error "backup"), so a later save can never silently destroy unreadable history.

const BACKUP_PREFIX = `${KEY}.bak-`;
const BACKUP_MAX = 2;

let knownGood = null;   // the last stored string we parsed fine or wrote ourselves
let problem = null;     // { kind: "parse" | "shape", backupKey: string | null } (this page session)
let problemRaw = null;  // the unreadable string `problem` describes

// Backup keys, oldest first.
function backupKeys() {
  const keys = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(BACKUP_PREFIX) && /^\d+$/.test(k.slice(BACKUP_PREFIX.length))) keys.push(k);
    }
  } catch { /* ignore */ }
  return keys.sort((a, b) => Number(a.slice(BACKUP_PREFIX.length)) - Number(b.slice(BACKUP_PREFIX.length)));
}

// Copies raw to a new backup key (or finds an identical one). Returns the key, or null on failure.
function backupRaw(raw) {
  try {
    let keys = backupKeys();
    for (const k of keys) if (localStorage.getItem(k) === raw) return k;
    while (keys.length >= BACKUP_MAX) { localStorage.removeItem(keys.shift()); }
    let ts = Date.now();
    while (localStorage.getItem(BACKUP_PREFIX + ts) !== null) ts++;
    localStorage.setItem(BACKUP_PREFIX + ts, raw);
    return BACKUP_PREFIX + ts;
  } catch (e) {
    console.error('StudyBlock: could not back up unreadable data', e);
    return null;
  }
}

// Records an unreadable stored string and makes sure it has a backup.
function noteProblem(raw, kind) {
  if (problem && problemRaw === raw && problem.backupKey) return;
  problemRaw = raw;
  problem = { kind, backupKey: backupRaw(raw) };
  console.error(`StudyBlock: stored data could not be read (${kind}); ` +
    (problem.backupKey ? `a copy was kept in ${problem.backupKey}` : 'backing it up failed, so it will not be overwritten'));
}

// Parses a stored string: the data object, or null after noting the problem.
function parseRaw(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    noteProblem(raw, 'parse');
    return null;
  }
  if (!data || data.version !== VERSION || !Array.isArray(data.attempts)) {
    noteProblem(raw, 'shape');
    return null;
  }
  knownGood = raw;
  return data;
}

function load() {
  let raw;
  try { raw = localStorage.getItem(KEY); } catch (e) {
    console.error('StudyBlock: could not read stored data', e);
    return empty();
  }
  if (!raw) return empty();
  const data = parseRaw(raw);
  if (!data) return empty();
  // Drop individual malformed attempts rather than losing the whole history.
  data.attempts = data.attempts.filter((a, i) => {
    try { validateAttempt(a, i); return true; } catch (e) { console.error('StudyBlock: skipping stored attempt', e); return false; }
  });
  for (const a of data.attempts) for (const q of a.questions) dropBadLang(q);
  return data;
}

const isQuotaError = e => !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);

// Writes the store. Returns { ok: true } or { ok: false, error: "quota" | "backup" | "unknown" }.
function save(data) {
  try {
    const current = localStorage.getItem(KEY);
    // Unreadable data that isn't backed up yet must not be overwritten.
    if (current && current !== knownGood && !parseRaw(current) && !(problemRaw === current && problem?.backupKey)) {
      return { ok: false, error: 'backup' };
    }
  } catch { /* reading failed: fall through to the write, which reports its own error */ }
  try {
    const json = JSON.stringify(data);
    localStorage.setItem(KEY, json);
    knownGood = json;
    notifySaved();
    return { ok: true };
  } catch (e) {
    console.error('StudyBlock: could not save data', e);
    return { ok: false, error: isQuotaError(e) ? 'quota' : 'unknown' };
  }
}

/**
 * A problem found while reading `studyblock:data` in this page session, or null.
 * `kind`: "parse" (not valid JSON) or "shape" (JSON, but not a version-1 store).
 * `backupKey`: the localStorage key holding a copy of the unreadable text, or null when the copy
 * failed (then saves are refused with error "backup" until the data is cleared).
 * Stays set for the rest of the session even after a later save writes good data.
 * @returns {{ kind: 'parse' | 'shape', backupKey: string | null } | null}
 */
export function getLoadProblem() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw && raw !== knownGood && raw !== problemRaw) parseRaw(raw);
  } catch { /* ignore */ }
  return problem ? { ...problem } : null;
}

/**
 * Backups of unreadable data (`studyblock:data.bak-<ms>`), newest first.
 * @returns {{ key: string, ts: number, bytes: number }[]}
 */
export function getBackups() {
  return backupKeys().reverse().map(key => {
    let len = 0;
    try { len = (localStorage.getItem(key) || '').length; } catch { /* ignore */ }
    return { key, ts: Number(key.slice(BACKUP_PREFIX.length)), bytes: (key.length + len) * 2 };
  });
}

export function uuid() {
  try {
    if (crypto.randomUUID) return crypto.randomUUID();
  } catch { /* fall through */ }
  const b = new Uint8Array(16);
  try { crypto.getRandomValues(b); } catch { for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); }
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ---- validation (data only, never executed) ----

const isStr = v => typeof v === 'string';
const isNum = v => typeof v === 'number' && Number.isFinite(v);

function validateAttempt(a, idx) {
  const where = `Attempt #${idx + 1}`;
  if (!a || typeof a !== 'object' || Array.isArray(a)) throw new Error(`${where} is not an object.`);
  if (!isStr(a.id) || !a.id) throw new Error(`${where} has no valid "id".`);
  if (!isNum(a.ts)) throw new Error(`${where} has no valid "ts" timestamp.`);
  for (const k of ['module', 'subtopic', 'difficulty']) {
    if (!isStr(a[k])) throw new Error(`${where} has no valid "${k}".`);
  }
  // `score` is a sum of per-question credits, so it may be a decimal (e.g. 6.67), never above `total`.
  if (!isNum(a.score) || !isNum(a.total) || a.total < 0 || a.score < 0 || a.score > a.total + 1e-9) {
    throw new Error(`${where} has an invalid "score" or "total".`);
  }
  if (a.guided !== undefined && typeof a.guided !== 'boolean') throw new Error(`${where} has an invalid "guided" flag.`);
  if (!Array.isArray(a.questions)) throw new Error(`${where} has no "questions" list.`);
  a.questions.forEach((q, j) => {
    if (!q || typeof q !== 'object' || Array.isArray(q)) throw new Error(`${where}, question ${j + 1} is not an object.`);
    if (!isStr(q.prompt)) throw new Error(`${where}, question ${j + 1} has no "prompt".`);
    if (typeof q.correct !== 'boolean') throw new Error(`${where}, question ${j + 1} has no "correct" flag.`);
  });
}

function validate(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('File is not a StudyBlock progress object.');
  if (data.version !== VERSION) {
    throw new Error(`Unsupported data version: ${JSON.stringify(data.version)} (expected ${VERSION}).`);
  }
  if (!Array.isArray(data.attempts)) throw new Error('Missing "attempts" list.');
  data.attempts.forEach(validateAttempt);
}

// Calculator working saved on a question: [{ label, expr, value }], at most 30 rows.
// Rows with a bad shape are dropped; returns null when nothing valid is left. Data only.
export const WORK_MAX_ROWS = 30;
const WORK_LABEL_RE = /^_[A-Za-z0-9_]{1,23}$/;

export function cleanWork(work) {
  if (!Array.isArray(work)) return null;
  const out = [];
  for (const r of work) {
    if (out.length >= WORK_MAX_ROWS) break;
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
    if (!isStr(r.label) || !WORK_LABEL_RE.test(r.label) || !isStr(r.expr) || r.expr.length > 200) continue;
    out.push({ label: r.label, expr: r.expr, value: isNum(r.value) ? r.value : null });
  }
  return out.length ? out : null;
}

// Calculator graph saved on a question with its working: { fns: [{ slot, expr, hidden }], view }.
// At most 6 functions (slots 1–6, unique), non-empty expressions of at most 200 characters. The view
// must be four finite numbers with min < max (spans 1e-6 to 1e9); otherwise the default window is used.
// Returns null when no valid function is left. Data only (expressions are parsed, never executed).
export const GRAPH_MAX_FNS = 6;
const GRAPH_EXPR_MAX = 200;
const GRAPH_DEFAULT_VIEW = { xmin: -10, xmax: 10, ymin: -10, ymax: 10 };

function cleanGraphView(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const { xmin, xmax, ymin, ymax } = v;
  if (![xmin, xmax, ymin, ymax].every(isNum)) return null;
  const okAxis = (a, b) => a < b && b - a >= 1e-6 * 0.999 && b - a <= 1e9 * 1.001 && Math.abs(a) <= 2e9 && Math.abs(b) <= 2e9;
  return okAxis(xmin, xmax) && okAxis(ymin, ymax) ? { xmin, xmax, ymin, ymax } : null;
}

export function cleanGraph(graph) {
  if (!graph || typeof graph !== 'object' || Array.isArray(graph) || !Array.isArray(graph.fns)) return null;
  const fns = [];
  const used = new Set();
  for (const f of graph.fns.slice(0, GRAPH_MAX_FNS)) {
    if (!f || typeof f !== 'object' || Array.isArray(f)) continue;
    if (!isStr(f.expr) || !f.expr.trim() || f.expr.length > GRAPH_EXPR_MAX) continue;
    if (!Number.isInteger(f.slot) || f.slot < 1 || f.slot > GRAPH_MAX_FNS || used.has(f.slot)) continue;
    used.add(f.slot);
    fns.push({ slot: f.slot, expr: f.expr, hidden: f.hidden === true });
  }
  if (!fns.length) return null;
  fns.sort((a, b) => a.slot - b.slot);
  return { fns, view: cleanGraphView(graph.view) || { ...GRAPH_DEFAULT_VIEW } };
}

// Segmented choices: an option made of 2–4 aligned segments ("Elastic | Price ↓ | Revenue ↑"),
// stored as one string joined by SEG_SEP, plus the column labels (`choiceCols` on a single
// question, `partCols: { [partId]: cols }` on a multi-part one). Labels ≤ 24 chars, segments ≤ 40.
export const SEG_SEP = ' | ';
export const SEG_COLS_MIN = 2;
export const SEG_COLS_MAX = 4;
export const SEG_COL_MAX_LEN = 24;
export const SEG_MAX_LEN = 40;

// Column labels: 2–4 non-empty trimmed strings (≤ 24 chars, no "|"), or null.
export function cleanChoiceCols(v) {
  if (!Array.isArray(v) || v.length < SEG_COLS_MIN || v.length > SEG_COLS_MAX) return null;
  const out = v.map(c => (isStr(c) ? c.trim() : ''));
  return out.every(c => c && c.length <= SEG_COL_MAX_LEN && !c.includes('|')) ? out : null;
}

// { [partId]: cols } for a multi-part question's segmented parts, or null.
export function cleanPartCols(v) {
  if (!isObj(v)) return null;
  const out = {};
  let n = 0;
  for (const k of Object.keys(v).slice(0, PARTS_MAX)) {
    const cols = PART_ID_RE.test(k) && k.length <= 40 ? cleanChoiceCols(v[k]) : null;
    if (cols) { out[k] = cols; n++; }
  }
  return n ? out : null;
}

// A stored/joined option split back into its segments: an array of cols.length strings, or null
// (no valid cols, or the string doesn't have exactly that many segments).
export function splitSegs(str, cols) {
  const c = cleanChoiceCols(cols);
  if (!c || !isStr(str)) return null;
  const segs = str.split('|').map(s => s.trim());
  return segs.length === c.length && segs.every(Boolean) ? segs : null;
}

// Multi-part questions store `answer` / `userAnswer` as { [partId]: value } and
// `parts: [{ id, label, correct }]`. All optional on import; validated and capped here. Data only.
export const PARTS_MAX = 4;
const PART_ID_RE = /^[a-z0-9-]+$/;
const PART_VALUE_MAX = 200;
const PART_LABEL_MAX = 60;

// { [partId]: string|number } with at most PARTS_MAX keys, or null when nothing valid is left.
// Keys must match the id rule (which also rules out "__proto__" and friends).
export function cleanPartMap(v) {
  if (!isObj(v)) return null;
  const out = {};
  let n = 0;
  for (const k of Object.keys(v)) {
    if (n >= PARTS_MAX) break;
    if (!PART_ID_RE.test(k) || k.length > 40) continue;
    const x = v[k];
    if (isNum(x)) out[k] = x;
    else if (isStr(x)) out[k] = x.slice(0, PART_VALUE_MAX);
    else continue;
    n++;
  }
  return n ? out : null;
}

// [{ id, label, correct }] with at most PARTS_MAX entries and unique ids, or null.
export function cleanParts(list, answers = null) {
  if (!Array.isArray(list)) return null;
  const out = [];
  const ids = new Set();
  for (const p of list) {
    if (out.length >= PARTS_MAX) break;
    if (!isObj(p) || !isStr(p.id) || !PART_ID_RE.test(p.id) || p.id.length > 40 || ids.has(p.id)) continue;
    if (typeof p.correct !== 'boolean') continue;
    ids.add(p.id);
    const close = p.correct ? null : cleanClose(p.close);
    // A part answered with a slider, dial or choice keeps its mode and credit factor (ticket 035).
    const mode = ['choice', 'slider', 'dial'].includes(p.mode) ? cleanMode(p) : {};
    const selected = isObj(answers) ? answers[p.id] : null;
    const why = !p.correct && isStr(selected) && selected.length <= PART_VALUE_MAX && isObj(p.choiceWhy) && p.choiceWhy[selected];
    out.push({
      ...(isStr(p.ask) && p.ask ? { ask: p.ask.slice(0, 600) } : {}),
      ...(isStr(why) && why ? { choiceWhy: { [selected]: why.slice(0, 200) } } : {}),
      id: p.id, label: isStr(p.label) ? p.label.slice(0, PART_LABEL_MAX) : p.id, correct: p.correct, ...(p.method === true ? { method: true } : {}), ...(close ? { close } : {}), ...mode });
  }
  return out.length ? out : null;
}

// Close-answer credit on a stored question (`fuzzy`) or part (`close`), factor 0-1:
// { kind: "text", typos, factor, level } | { kind: "number", relErr, factor, level }
// | { kind: "number", mode: "years", off, factor, level } | { kind: "date", off, factor, level }.
// Optional fields are kept only when valid (level 0-5). Else null.
export function cleanClose(v) {
  if (!isObj(v) || !['text', 'number', 'date'].includes(v.kind)) return null;
  if (!isNum(v.factor) || v.factor < 0 || v.factor > 1) return null;
  const out = { kind: v.kind, factor: v.factor };
  if (v.kind === 'text' && Number.isInteger(v.typos) && v.typos >= 0 && v.typos <= 50) out.typos = v.typos;
  if (v.kind === 'number' && v.mode === 'years') out.mode = 'years';
  if (v.kind === 'number' && isNum(v.relErr) && v.relErr >= 0) out.relErr = v.relErr;
  if (v.kind !== 'text' && isNum(v.off) && v.off >= 0 && v.off <= 1e6) out.off = v.off;
  if (isNum(v.level) && v.level >= 0 && v.level <= 5) out.level = v.level;
  return out;
}

// Answer mode of a stored question: "blocks" (dual Type | Blocks question answered with blocks)
// with its multiplier 0-1. Returns the fields to keep ({} when absent or invalid).
// Also "choose" (a segmented-choice question answered by picking an option instead of building it),
// and the input modes "choice", "slider" and "dial" (ticket 035; a typed answer given another way).
export const STORED_MODES = ['blocks', 'choose', 'choice', 'slider', 'dial'];
export function cleanMode(q) {
  if (!isObj(q) || !STORED_MODES.includes(q.mode)) return {};
  return { mode: q.mode, ...(isNum(q.multiplier) && q.multiplier >= 0 && q.multiplier <= 1 ? { multiplier: q.multiplier } : {}) };
}

// A stored answer: number, string, or a multi-part object; anything else becomes a string.
function cleanAnswer(v) {
  if (isNum(v) || isStr(v)) return v;
  if (isObj(v)) return cleanPartMap(v) ?? '';
  return v === null || v === undefined ? '' : String(v);
}

// Optional code language of a stored question (language-aware modules only): kept only when it
// is a known id from js/lib/languages.js, so regenerating the question uses the same language.
function dropBadLang(q) {
  if (q && typeof q === 'object' && 'lang' in q && !isLang(q.lang)) delete q.lang;
  return q;
}

// ---- guided attempts (saved in History, never scored) ----

// Per-question outcome of a guided run: solved first try, solved after hints/tries, used the solution.
export const GUIDED_OUTCOMES = ['first', 'after', 'solution'];
export const isGuided = a => !!a && a.guided === true;
// Attempts that count for stats, best scores and "Recent" scores (guided runs never do).
const scoredOnly = list => list.filter(a => !isGuided(a));

// ---- credit (partial credit for multi-part questions) ----

// A question's credit, 0–1: the stored `credit` (clamped), else 1/0 from `correct` (older data).
export function creditOf(q) {
  if (q && isNum(q.credit)) return Math.min(1, Math.max(0, q.credit));
  return q && q.correct ? 1 : 0;
}

// A question's weight in its attempt's score: role-only (mixed) scenario questions weigh their
// number of parts (integer 1-6); every other question, and older data, weighs 1.
export const MAX_WEIGHT = 6;
export const isWeight = v => Number.isInteger(v) && v >= 1 && v <= MAX_WEIGHT;
export function weightOf(q) {
  return q && isWeight(q.weight) ? q.weight : 1;
}

// Scores are sums of credits (× weights), kept to 2 decimals.
export const roundScore = n => Math.round((Number(n) || 0) * 100) / 100;

// ---- attempts ----

/**
 * Appends an attempt (an `id` and `ts` are added unless given) and writes the store.
 * Returns the attempt as stored, with two extra NON-enumerable properties (so they never reach
 * storage, JSON or spreads): `ok` (true when it was written) and `error` (null, or "quota" when
 * the browser storage is full, "backup" when unreadable old data couldn't be backed up and so
 * wasn't overwritten, "unknown" otherwise). When `ok` is false the attempt was NOT saved.
 * @param {object} attempt
 * @returns {object & { readonly ok: boolean, readonly error: null | 'quota' | 'backup' | 'unknown' }}
 */
export function saveAttempt(attempt) {
  const data = load();
  const a = { id: uuid(), ts: Date.now(), ...attempt };
  if (Array.isArray(a.questions)) a.questions = a.questions.map(q => dropBadLang({ ...q }));
  data.attempts.push(a);
  const res = save(data);
  Object.defineProperties(a, {
    ok: { value: res.ok, enumerable: false, configurable: true },
    error: { value: res.ok ? null : res.error, enumerable: false, configurable: true },
  });
  return a;
}

/**
 * Deletes one attempt by id. A successful delete notifies onSaved listeners, so the data folder
 * (js/lib/folder.js) rewrites studyblock-data.json just as it does after a save.
 * @param {string} id
 * @returns {boolean} true when an attempt was removed and the store was written.
 */
export function deleteAttempt(id) {
  if (!isStr(id) || !id) return false;
  const data = load();
  const before = data.attempts.length;
  data.attempts = data.attempts.filter(a => a.id !== id);
  if (data.attempts.length === before) return false;
  return save(data).ok;
}

/**
 * Approximate localStorage use of StudyBlock's own keys (`studyblock:*`, backups included),
 * as UTF-16 bytes ((key + value length) × 2). `dataBytes` is the attempts store alone.
 * `approxLimit` is a typical per-origin quota (5 MB); browsers differ.
 * @returns {{ bytes: number, dataBytes: number, attempts: number, approxLimit: number }}
 */
export function storageUsage() {
  let bytes = 0;
  let dataBytes = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('studyblock:')) continue;
      const n = (k.length + (localStorage.getItem(k) || '').length) * 2;
      bytes += n;
      if (k === KEY) dataBytes = n;
    }
  } catch { /* storage blocked: report 0 */ }
  return { bytes, dataBytes, attempts: load().attempts.length, approxLimit: 5_000_000 };
}

export function getAttempts() {
  return load().attempts.slice().sort((a, b) => b.ts - a.ts);
}

const pct = a => (a.total > 0 ? Math.round((a.score / a.total) * 100) : 0);

function summarize(list) {
  if (!list.length) return { attempts: 0, best: null, last: null, overall: null, correct: 0, total: 0 };
  let best = 0, lastA = list[0], correct = 0, total = 0;
  for (const a of list) {
    best = Math.max(best, pct(a));
    if (a.ts > lastA.ts) lastA = a;
    correct += a.score;
    total += a.total;
  }
  return {
    attempts: list.length, best, last: pct(lastA), lastTs: lastA.ts,
    overall: total ? Math.round((correct / total) * 100) : null, correct, total,
  };
}

export const MIX_MODULE = 'mix';
// Role quizzes: module "role", subtopic "<role>" or "<role>~<subrole>", difficulty = role level.
// Like mixes, every question carries its own module/subtopic/difficulty.
export const ROLE_MODULE = 'role';
export const ALL_ID = 'all';
// Attempts whose questions come from several modules (mixes and roles).
export const isComposite = a => !!a && (a.module === MIX_MODULE || a.module === ROLE_MODULE);
const isCompositeId = m => m === MIX_MODULE || m === ROLE_MODULE;

// A whole-module attempt: subtopic and/or difficulty "all"; its questions carry their own origin.
const isAllAttempt = a => !isComposite(a) && (a.subtopic === ALL_ID || a.difficulty === ALL_ID);

/*
 * Per-module attribution rule (kept deliberately simple):
 * - A single-module attempt counts for its module as-is.
 * - A mixed or role attempt (module "mix" / "role") is split into one "slice" per module (optionally narrowed
 *   further to a subtopic/difficulty) using each question's own module/subtopic/difficulty.
 *   A slice behaves like a small attempt: { ts, score = sum of question credits, total = questions }.
 *   So it adds 1 to that module's attempt count and its percentage feeds Best/Last/Overall
 *   (a 1-question slice answered correctly therefore counts as a 100% "best").
 * - Mixed questions without a `module` field (shouldn't happen) are ignored for per-module stats.
 * - A whole-module attempt ("all" topics and/or difficulties) counts as-is for its module and for
 *   its own "all" cell; for a specific subtopic/difficulty it is sliced like a mixed attempt.
 */
function slicesOf(a, match) {
  const groups = new Map();
  for (const q of a.questions) {
    const mod = typeof q.module === 'string' ? q.module : (!isComposite(a) ? a.module : null);
    if (!mod) continue;
    const qq = { ...q, module: mod };
    if (!match(qq)) continue;
    const key = `${mod}|${q.subtopic ?? ''}|${q.difficulty ?? ''}`;
    if (!groups.has(key)) groups.set(key, { ts: a.ts, module: mod, subtopic: q.subtopic, difficulty: q.difficulty, score: 0, total: 0, fromMix: true, attemptId: a.id });
    const g = groups.get(key);
    g.total++;
    g.score += creditOf(q);
  }
  return [...groups.values()];
}

function mixSlices(attempts, match) {
  return attempts.filter(isComposite).flatMap(a => slicesOf(a, match));
}

// Merges the per-key slices of one mixed attempt back into one slice (for module-level stats).
function mergeSlices(slices) {
  const byAttempt = new Map();
  for (const s of slices) {
    const m = byAttempt.get(s.attemptId);
    if (m) { m.score += s.score; m.total += s.total; } else byAttempt.set(s.attemptId, { ...s });
  }
  return [...byAttempt.values()];
}

const matches = (filter, x) =>
  (filter.module === undefined || x.module === filter.module) &&
  (filter.subtopic === undefined || x.subtopic === filter.subtopic) &&
  (filter.difficulty === undefined || x.difficulty === filter.difficulty);

// Attempt-like records for a module (single attempts + mixed slices), optionally narrowed.
function recordsFor(attempts, filter) {
  const single = attempts.filter(a => !isComposite(a) && matches(filter, a));
  // Whole-module attempts that don't match as stored (e.g. filter subtopic "addition", attempt "all"):
  // count the questions that do match, as one slice per attempt.
  const allSlices = attempts
    .filter(a => isAllAttempt(a) && !matches(filter, a) && (filter.module === undefined || a.module === filter.module))
    .flatMap(a => slicesOf(a, q => matches(filter, q)));
  const slices = mergeSlices(mixSlices(attempts, q => matches(filter, q)).concat(allSlices));
  return single.concat(slices);
}

// Stats for any combination of module / subtopic / difficulty.
// With a real module id, mixed-quiz questions for that module are included (see rule above).
// With no module (or module "mix"), attempts are aggregated as stored.
export function getStats({ module, subtopic, difficulty } = {}) {
  const attempts = scoredOnly(load().attempts);
  if (module === undefined || isCompositeId(module)) {
    return summarize(attempts.filter(a => matches({ module, subtopic, difficulty }, a)));
  }
  return summarize(recordsFor(attempts, { module, subtopic, difficulty }));
}

// Stats over a set of modules (e.g. a domain): single attempts of those modules plus,
// for each mixed attempt, one slice with its questions from those modules.
export function getStatsForModules(ids) {
  const set = new Set(ids);
  const attempts = scoredOnly(load().attempts);
  const single = attempts.filter(a => !isComposite(a) && set.has(a.module));
  const slices = mixSlices(attempts, q => set.has(q.module)).map(s => ({ ...s, module: 'set' }));
  return summarize(single.concat(mergeSlices(slices)));
}

// Attempt-like records (newest first) for one module, including mixed slices.
export function getModuleRecords(module) {
  return recordsFor(scoredOnly(load().attempts), { module }).sort((a, b) => b.ts - a.ts);
}

// Map "subtopic|difficulty" -> stats for one module (mixed questions included).
// Whole-module attempts count under their own key ("all|easy", "addition|all", "all|all") and
// their questions are also attributed to the real cells they came from.
export function getModuleCellStats(module) {
  const attempts = scoredOnly(load().attempts);
  const groups = {};
  for (const a of attempts) {
    if (a.module !== module) continue;
    (groups[`${a.subtopic}|${a.difficulty}`] ||= []).push(a);
    if (isAllAttempt(a)) {
      for (const s of slicesOf(a, q => q.module === module && q.subtopic !== ALL_ID && q.difficulty !== ALL_ID)) {
        (groups[`${s.subtopic}|${s.difficulty}`] ||= []).push(s);
      }
    }
  }
  for (const s of mixSlices(attempts, q => q.module === module)) {
    (groups[`${s.subtopic}|${s.difficulty}`] ||= []).push(s);
  }
  const out = {};
  for (const k in groups) out[k] = summarize(groups[k]);
  return out;
}

export function percent(a) { return pct(a); }

// ---- cross-module stats, readiness, mistakes (derived from attempts; nothing stored) ----

// Difficulty order for "next level" (mirrors DIFFICULTY_ORDER in engine.js, which imports this file).
const LEVEL_ORDER = ['easy', 'medium', 'hard', 'expert'];
// Readiness: this many latest runs of the cell, each at or above READY_RATIO.
export const READY_RUNS = 2;
export const READY_RATIO = 0.8;

/**
 * True for a role-only module id (modules/role-*, `"roleOnly": true`). Their questions appear only
 * inside role attempts and load with engine.loadRoleOnlyModule, never loadModule.
 * @param {string} id
 */
export const isRoleOnlyModuleId = id => typeof id === 'string' && id.startsWith('role-');

/**
 * Practice stats for every cell of every module, keyed "module/subtopic/difficulty".
 * Guided runs never count. Attribution is the same as getModuleCellStats: a single-module attempt
 * counts whole for its own cell; a whole-module ("all") attempt counts whole for its own key
 * (e.g. "arithmetic/all/easy") and is also sliced by question origin into the real cells; mixed
 * and role attempts are sliced by question origin (one slice per attempt per cell, unweighted).
 * Questions of role-only modules count only under their role, so their cells are left out unless
 * `includeRoleOnly` is true. Slices with no subtopic/difficulty (very old data) are skipped.
 * - `attempts`: runs/slices counted; `avgPct`: Σ credit ÷ Σ questions × 100 (rounded);
 *   `bestPct` / `lastPct`: best and latest run %; `lastTs`: latest run time (ms);
 *   `score` / `total`: Σ credit and Σ questions.
 * @param {{ includeRoleOnly?: boolean }} [opts]
 * @returns {Record<string, { attempts: number, avgPct: number|null, bestPct: number|null, lastPct: number|null, lastTs: number|null, score: number, total: number }>}
 */
export function getCellStats({ includeRoleOnly = false } = {}) {
  const groups = new Map();
  const add = (m, s, d, rec) => {
    if (!isStr(m) || !isStr(s) || !isStr(d)) return;
    if (!includeRoleOnly && isRoleOnlyModuleId(m)) return;
    const k = `${m}/${s}/${d}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(rec);
  };
  for (const a of scoredOnly(load().attempts)) {
    if (isComposite(a)) {
      for (const s of slicesOf(a, () => true)) add(s.module, s.subtopic, s.difficulty, s);
      continue;
    }
    add(a.module, a.subtopic, a.difficulty, a);
    if (isAllAttempt(a)) {
      for (const s of slicesOf(a, q => q.module === a.module && q.subtopic !== ALL_ID && q.difficulty !== ALL_ID)) {
        add(s.module, s.subtopic, s.difficulty, s);
      }
    }
  }
  const out = {};
  for (const [k, list] of groups) {
    const s = summarize(list);
    out[k] = {
      attempts: s.attempts, avgPct: s.overall, bestPct: s.best, lastPct: s.last,
      lastTs: s.lastTs ?? null, score: roundScore(s.correct), total: s.total,
    };
  }
  return out;
}

/**
 * Is the learner ready for the next level of one cell? Looks only at practice attempts of exactly
 * that cell (single-module runs with this module, subtopic and difficulty; not "all" quizzes,
 * mixes, roles or guided runs). Ready when the latest READY_RUNS (2) runs each scored ≥ 80%
 * (score ÷ total, unrounded).
 * `nextLevel` is the next level after `difficulty` in easy → medium → hard → expert that appears
 * in `levels` (pass the subtopic's own difficulty list); null when there is none, when `levels`
 * isn't given, or when `difficulty` isn't one of those four. It is filled whether or not `ready`.
 * @param {string} module
 * @param {string} subtopic
 * @param {string} difficulty
 * @param {string[]} [levels] the subtopic's difficulties, e.g. ["easy", "medium", "hard"]
 * @returns {{ ready: boolean, runs: number, nextLevel: string | null, lastPcts: number[] }}
 */
export function cellReadiness(module, subtopic, difficulty, levels) {
  return subjectReadiness(module)(subtopic, difficulty, levels);
}

// Read and sort once for the entire subject, including its practice matrix.
export function subjectReadiness(module, attempts = getAttempts()) {
  const groups = new Map();
  for (const a of scoredOnly(attempts)) {
    if (isComposite(a) || a.module !== module) continue;
    const key = a.subtopic + '|' + a.difficulty;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  }
  for (const runs of groups.values()) runs.sort((a, b) => b.ts - a.ts);
  return (subtopic, difficulty, levels) =>
    summarizeReadiness(groups.get(subtopic + '|' + difficulty) || [], difficulty, levels);
}

function summarizeReadiness(runs, difficulty, levels) {
  const latest = runs.slice(0, READY_RUNS);
  const ready = latest.length === READY_RUNS && latest.every(a => a.total > 0 && a.score / a.total >= READY_RATIO - 1e-9);
  let nextLevel = null;
  const i = LEVEL_ORDER.indexOf(difficulty);
  if (i >= 0 && Array.isArray(levels)) nextLevel = LEVEL_ORDER.slice(i + 1).find(l => levels.includes(l)) ?? null;
  const needsReview = latest.length > 0 && latest[0].total > 0 && latest[0].score / latest[0].total < READY_RATIO - 1e-9;
  return { ready, needsReview, runs: runs.length, nextLevel, lastPcts: latest.map(pct) };
}

/**
 * Wrong or partly right practice questions (credit < 1; guided runs ignored), newest attempt
 * first and in question order within an attempt. Each carries its own origin (mixes, roles and
 * "all" quizzes store it per question), so it can be rebuilt with
 * engine.regenerate(module, subtopic, difficulty, seed, lang) — or loadRoleOnlyModule when
 * `roleOnly` is true. Questions without a numeric seed or a full origin are skipped.
 * Deduped by module + subtopic + difficulty + seed + lang: only the newest practice answer to a
 * question counts, so one answered fully right in a newer attempt is no longer a mistake.
 * - `role`: the role key ("<role>" or "<role>~<subrole>") when the question came from a role run.
 * - `roleOnly`: true for a role-only module's scenario question (difficulty is a role tier).
 * - `weight`: the question's score weight, only when > 1. `lang`: only when stored.
 * @param {{ limit?: number, module?: string }} [opts] `limit` (default 20; Infinity for all);
 *   `module` keeps only questions from that module.
 * @returns {{ attemptId: string, ts: number, module: string, subtopic: string, difficulty: string, seed: number, credit: number, lang?: string, weight?: number, role?: string, roleOnly?: true }[]}
 */
// Schedule one new example per skill. Count a quiz once even if it contains several
// questions on that skill. One miss restarts the interval.
export function dueSkills(attempts, now = Date.now()) {
  const skills = new Map();
  for (const a of attempts.slice().sort((a, b) => a.ts - b.ts)) {
    if (isGuided(a)) continue;
    const batch = new Map();
    for (const q of a.questions || []) {
      const module = q.module || a.module, subtopic = q.subtopic || a.subtopic;
      const difficulty = q.difficulty || a.difficulty;
      if (!module || !subtopic || !difficulty || isCompositeId(module) ||
          subtopic === ALL_ID || difficulty === ALL_ID || !isNum(q.seed)) continue;
      const key = [module, subtopic, difficulty, q.lang || ''].join('|');
      if (!batch.has(key) || !q.correct) batch.set(key, { module, subtopic, difficulty,
        lang: q.lang, seed: q.seed, correct: q.correct });
    }
    for (const [key, item] of batch) {
      const streak = item.correct ? Math.min(5, (skills.get(key)?.streak || 0) + 1) : 0;
      skills.set(key, { ...item, streak, due: a.ts + [0, 1, 3, 7, 14, 30][streak] * 86400000 });
    }
  }
  return [...skills.values()].filter(x => x.due <= now).sort((a, b) => a.streak - b.streak || a.due - b.due);
}

export function getMistakes({ limit = 20, module, keep } = {}) {
  const max = Number(limit);
  if (!(max > 0)) return [];
  const attempts = scoredOnly(load().attempts).sort((a, b) => b.ts - a.ts);
  const seen = new Set();
  const out = [];
  for (const a of attempts) {
    const composite = isComposite(a);
    for (const q of a.questions) {
      const mod = isStr(q.module) ? q.module : composite ? null : a.module;
      const sub = isStr(q.subtopic) ? q.subtopic : composite ? null : a.subtopic;
      const diff = isStr(q.difficulty) ? q.difficulty : composite ? null : a.difficulty;
      if (!mod || !sub || !diff || sub === ALL_ID || diff === ALL_ID || isCompositeId(mod)) continue;
      if (!isNum(q.seed)) continue;
      const lang = isLang(q.lang) ? q.lang : null;
      const key = `${mod}|${sub}|${diff}|${q.seed}|${lang ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const credit = creditOf(q);
      if (credit >= 1) continue;
      if (module !== undefined && mod !== module) continue;
      if (typeof keep === 'function' && !keep(mod, sub, diff)) continue;
      out.push({
        attemptId: a.id, ts: a.ts, module: mod, subtopic: sub, difficulty: diff, seed: q.seed, credit,
        saved: { prompt: q.prompt, visual: q.visual },
        ...(lang ? { lang } : {}),
        ...(weightOf(q) > 1 ? { weight: weightOf(q) } : {}),
        ...(a.module === ROLE_MODULE && isStr(a.subtopic) ? { role: a.subtopic } : {}),
        ...(isRoleOnlyModuleId(mod) ? { roleOnly: true } : {}),
      });
      if (out.length >= max) return out;
    }
  }
  return out;
}

// ---- mix draft + presets (localStorage only; configs are normalised by engine.normalizeMixConfig) ----

const MIX_KEY = 'studyblock:mix';
const PRESETS_KEY = 'studyblock:mixPresets';
export const PRESET_NAME_MAX = 40;

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.warn(`StudyBlock: could not read ${key}`, e);
    return null;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.warn(`StudyBlock: could not save ${key}`, e);
    return false;
  }
}

// ---- role question counts (localStorage studyblock:roleCount) ----
// { "<role>" | "<role>~<subrole>": { std: n, expert: n } }: the role page's count for Easy/Medium/Hard
// runs (`std`) and for Expert runs (`expert`), each an integer 5-50. Missing or bad = default.
const ROLE_COUNT_KEY = 'studyblock:roleCount';
const ROLE_COUNT_KINDS = ['std', 'expert'];
const isRoleCount = v => Number.isInteger(v) && v >= 5 && v <= 50;

export function getRoleCount(key, kind) {
  const all = readJson(ROLE_COUNT_KEY);
  const v = isObj(all) && Object.prototype.hasOwnProperty.call(all, key) && isObj(all[key]) ? all[key][kind] : undefined;
  return isRoleCount(v) ? v : null;
}

export function setRoleCount(key, kind, n) {
  if (!isStr(key) || !ROLE_COUNT_KINDS.includes(kind) || !isRoleCount(n)) return false;
  const raw = readJson(ROLE_COUNT_KEY);
  const all = isObj(raw) ? raw : {};
  const own = Object.prototype.hasOwnProperty.call(all, key) && isObj(all[key]) ? all[key] : {};
  const next = {};
  for (const k of ROLE_COUNT_KINDS) if (isRoleCount(own[k])) next[k] = own[k];
  next[kind] = n;
  all[key] = next;
  return writeJson(ROLE_COUNT_KEY, all);
}

function cleanDraft(v) {
  if (!isObj(v)) return null;
  if (!isObj(v.config)) return null;
  return { config: v.config, presetId: isStr(v.presetId) && v.presetId ? v.presetId : null };
}

// Draft: { config, presetId|null } or null when there is none.
export function loadMixDraft() {
  return cleanDraft(readJson(MIX_KEY));
}

export function saveMixDraft(draft) {
  const ok = writeJson(MIX_KEY, { config: draft.config, presetId: draft.presetId ?? null });
  if (ok) notifySaved();
  return ok;
}

export function normalizePresetName(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ');
}

function cleanPreset(p) {
  // "official:" ids are reserved for repo presets, which are never stored/imported.
  if (!isObj(p) || !isStr(p.id) || !p.id || p.id.length > 100 || p.id.startsWith('official:') || !isObj(p.config)) return null;
  const name = normalizePresetName(p.name);
  if (!name || name.length > PRESET_NAME_MAX) return null;
  const now = Date.now();
  return {
    id: p.id, name, config: p.config,
    createdAt: isNum(p.createdAt) ? p.createdAt : now,
    updatedAt: isNum(p.updatedAt) ? p.updatedAt : (isNum(p.createdAt) ? p.createdAt : now),
  };
}

function cleanPresetList(list) {
  if (!Array.isArray(list)) return [];
  const ids = new Set();
  const out = [];
  for (const raw of list) {
    const p = cleanPreset(raw);
    if (!p || ids.has(p.id)) continue;
    ids.add(p.id);
    out.push(p);
  }
  return out;
}

export function getPresets() {
  return cleanPresetList(readJson(PRESETS_KEY));
}

function savePresets(list) {
  if (!writeJson(PRESETS_KEY, list)) throw new Error('Could not write to local storage (full or blocked?).');
  notifySaved();
}

const nameTaken = (list, name, exceptId) =>
  list.some(p => p.id !== exceptId && p.name.toLowerCase() === name.toLowerCase());

function checkName(list, name, exceptId) {
  const n = normalizePresetName(name);
  if (!n) throw new Error('Name cannot be empty.');
  if (n.length > PRESET_NAME_MAX) throw new Error(`Name must be at most ${PRESET_NAME_MAX} characters.`);
  if (nameTaken(list, n, exceptId)) throw new Error(`A preset named "${n}" already exists.`);
  return n;
}

export function createPreset(name, config) {
  const list = getPresets();
  const n = checkName(list, name);
  const now = Date.now();
  const p = { id: uuid(), name: n, config, createdAt: now, updatedAt: now };
  list.push(p);
  savePresets(list);
  return p;
}

export function updatePreset(id, config) {
  const list = getPresets();
  const p = list.find(x => x.id === id);
  if (!p) throw new Error('That preset no longer exists.');
  p.config = config;
  p.updatedAt = Date.now();
  savePresets(list);
  return p;
}

export function renamePreset(id, name) {
  const list = getPresets();
  const p = list.find(x => x.id === id);
  if (!p) throw new Error('That preset no longer exists.');
  p.name = checkName(list, name, id);
  p.updatedAt = Date.now();
  savePresets(list);
  return p;
}

export function deletePreset(id) {
  savePresets(getPresets().filter(p => p.id !== id));
}

// Appends " (2)", " (3)", … until the name is unique (case-insensitive) and fits the limit.
function uniqueName(list, name) {
  if (!nameTaken(list, name)) return name;
  for (let i = 2; ; i++) {
    const suffix = ` (${i})`;
    const cand = name.slice(0, PRESET_NAME_MAX - suffix.length).trimEnd() + suffix;
    if (!nameTaken(list, cand)) return cand;
  }
}

// ---- cookies (small cache only) ----
//
// Over HTTP(S): cookies named sb_<name>, scoped to the app's directory (not "/"), because a host
// like username.github.io is shared by every repo of that user.
// On file:// cookies don't work, so the same small values live in localStorage "studyblock:prefs".

const PREFS_KEY = 'studyblock:prefs';
const isFile = () => typeof location !== 'undefined' && location.protocol === 'file:';
const appDir = () => {
  try { return location.pathname.replace(/[^/]*$/, '') || '/'; } catch { return '/'; }
};

function readPrefs() {
  const v = readJson(PREFS_KEY);
  return isObj(v) ? v : {};
}

function rawCookies() {
  const out = new Map();
  try {
    for (const part of document.cookie.split(';')) {
      const p = part.trim();
      const eq = p.indexOf('=');
      if (eq <= 3 || !p.startsWith('sb_')) continue;
      const k = p.slice(3, eq);
      // document.cookie lists more specific paths first; keep the first value for each name.
      if (!out.has(k)) {
        try { out.set(k, decodeURIComponent(p.slice(eq + 1))); } catch { /* skip malformed */ }
      }
    }
  } catch { /* ignore */ }
  return out;
}

const COOKIE_NAME_RE = /^[A-Za-z0-9_]+$/;

function writeCookie(name, value, path, maxAge = 31536000) {
  document.cookie = `sb_${name}=${encodeURIComponent(value)}; max-age=${maxAge}; path=${path}; SameSite=Lax`;
}

// One-time migration of old cookies written with path=/ (before cookies were scoped to the
// app directory). Read their values, expire the path=/ copies, then re-create any value that
// only existed there under the app directory. Skipped when the app itself lives at "/".
function migrateRootCookies() {
  if (isFile()) return;
  const dir = appDir();
  if (dir === '/') return;
  try {
    const before = rawCookies();
    if (!before.size) return;
    for (const k of before.keys()) {
      if (COOKIE_NAME_RE.test(k)) document.cookie = `sb_${k}=; max-age=0; path=/; SameSite=Lax`;
    }
    const after = rawCookies();
    for (const [k, v] of before) {
      if (!after.has(k) && COOKIE_NAME_RE.test(k)) writeCookie(k, v, dir);
    }
  } catch { /* ignore */ }
}
migrateRootCookies();

export function getCookie(name) {
  if (isFile()) {
    const v = readPrefs()[name];
    return typeof v === 'string' ? v : null;
  }
  const v = rawCookies().get(name);
  return v === undefined ? null : v;
}

export function setCookie(name, value) {
  if (!COOKIE_NAME_RE.test(String(name))) return;
  if (isFile()) {
    const prefs = readPrefs();
    prefs[name] = String(value);
    writeJson(PREFS_KEY, prefs);
    return;
  }
  try { writeCookie(name, String(value), appDir()); } catch { /* ignore */ }
}

export function deleteCookie(name) {
  if (!COOKIE_NAME_RE.test(String(name))) return;
  if (isFile()) {
    const prefs = readPrefs();
    delete prefs[name];
    writeJson(PREFS_KEY, prefs);
    return;
  }
  try { document.cookie = `sb_${name}=; max-age=0; path=${appDir()}; SameSite=Lax`; } catch { /* ignore */ }
}

// Code languages for language-aware modules (Code Writing, Code Reviewing, coding roles):
// cookie sb_codeLangs = comma-separated language ids (at least one), kept in LANG_IDS order so the
// order never depends on click history. When it is missing, the old single-pick cookie sb_codeLang
// seeds it (default python). sb_codeLang is still written, mirroring the first chosen language, so
// code that only knows the single pick (an older cached app shell during an update) keeps working.
const CODE_LANGS_COOKIE = 'codeLangs';
const CODE_LANG_COOKIE = 'codeLang';

// Valid, deduped ids in canonical (LANG_IDS) order; [] when none are valid.
export function cleanCodeLangs(list) {
  const set = new Set((Array.isArray(list) ? list : []).filter(isLang));
  return LANG_IDS.filter(l => set.has(l));
}

export function getCodeLangs() {
  const raw = getCookie(CODE_LANGS_COOKIE);
  const list = cleanCodeLangs(typeof raw === 'string' ? raw.split(',').map(s => s.trim()) : []);
  if (list.length) return list;
  const old = getCookie(CODE_LANG_COOKIE);
  return [isLang(old) ? old : DEFAULT_LANG];
}

// Stores the chosen set. Returns false (and stores nothing) when no valid id is given.
export function setCodeLangs(list) {
  const clean = cleanCodeLangs(list);
  if (!clean.length) return false;
  setCookie(CODE_LANGS_COOKIE, clean.join(','));
  setCookie(CODE_LANG_COOKIE, clean[0]);
  return true;
}

// Single-language shims (first chosen language), kept for older callers.
export function getCodeLang() {
  return getCodeLangs()[0];
}

// ---- export / import / clear ----

function today() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Everything worth keeping, in the export/import shape. Optional extra fields (version stays 1):
// mixPresets + mixDraft. Also the contents of the data folder's studyblock-data.json.
export function snapshot() {
  const out = { ...load(), mixPresets: getPresets() };
  const draft = loadMixDraft();
  if (draft) out.mixDraft = draft;
  return out;
}

export function exportData() {
  const out = snapshot();
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `studyblock-progress-${today()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Reads a File, validates, and merges or replaces. Returns { added, total, presetsAdded }.
export async function importData(file, mode) {
  if (!file) throw new Error('No file selected.');
  return importText(await file.text(), mode);
}

// Same as importData, for JSON text from anywhere (e.g. the data folder). Data only, never executed.
export function importText(text, mode) {
  let incoming;
  try {
    incoming = JSON.parse(text);
  } catch {
    throw new Error('File is not valid JSON.');
  }
  return importObject(incoming, mode);
}

// { visual } when the stored visual passes sanitizeVisual (js/lib/visual.js), else {}.
function visualField(v) {
  const clean = sanitizeVisual(v);
  return clean ? { visual: clean } : {};
}

function importObject(incoming, mode) {
  if (mode !== 'merge' && mode !== 'replace') throw new Error('Import mode must be "merge" or "replace".');
  validate(incoming);
  // Keep only known fields (data only).
  const clean = incoming.attempts.map(a => ({
    ...(Number.isInteger(a.limit) && a.limit > 0 && a.limit <= 86400 && Number.isInteger(a.elapsed) && a.elapsed >= 0 && a.elapsed <= a.limit ? { limit: a.limit, elapsed: a.elapsed, expired: a.expired === true } : {}),
    ...(['foundation','balanced','simulation','case'].includes(a.style) ? { style: a.style } : {}),
    id: a.id, ts: a.ts, module: a.module, subtopic: a.subtopic, difficulty: a.difficulty,
    score: a.score, total: a.total,
    // Optional: a guided run (shown in History, never scored).
    ...(a.guided === true ? { guided: true } : {}),
    questions: a.questions.map(q => ({
      seed: isNum(q.seed) ? q.seed : null,
      prompt: q.prompt,
      ...(Array.isArray(q.selectAll) && q.selectAll.length <= 8 && q.selectAll.every(s => isStr(s) && s.length <= 100)
        ? { selectAll: q.selectAll.slice() } : {}),
      answer: cleanAnswer(q.answer),
      ...(isStr(q.userAnswer) && isObj(q.choiceWhy) && isStr(q.choiceWhy[q.userAnswer])
        ? { choiceWhy: { [q.userAnswer]: q.choiceWhy[q.userAnswer].slice(0, 200) } } : {}),
      ...(q.unanswered === true ? { unanswered: true } : {}),
      userAnswer: isStr(q.userAnswer) ? q.userAnswer : isObj(q.userAnswer) ? (cleanPartMap(q.userAnswer) ?? '') : String(q.userAnswer ?? ''),
      correct: q.correct,
      // Optional partial credit (0–1); older data has none and falls back to `correct`.
      ...(isNum(q.credit) ? { credit: Math.min(1, Math.max(0, q.credit)) } : {}),
      // Optional score weight of a role scenario question (integer 1-6; default 1, so 1 is omitted).
      ...(isWeight(q.weight) && q.weight > 1 ? { weight: q.weight } : {}),
      // Optional per-part results of a multi-part question.
      ...(cleanParts(q.parts, q.userAnswer) ? { parts: cleanParts(q.parts, q.userAnswer) } : {}),
      // Optional segmented-choice column labels (single question / per multi-part part).
      ...(cleanChoiceCols(q.choiceCols) ? { choiceCols: cleanChoiceCols(q.choiceCols) } : {}),
      ...(cleanPartCols(q.partCols) ? { partCols: cleanPartCols(q.partCols) } : {}),
      // Optional: a journal entry (answer / userAnswer are canonical "Dr … ; Cr …" strings).
      ...(q.journal === true && isStr(q.answer) && parseJournal(q.answer) && (!isStr(q.userAnswer) || parseJournal(q.userAnswer)) ? { journal: true } : {}),
      // Optional answer mode (Blocks + multiplier) and close-answer credit; validated, 0-1.
      ...cleanMode(q),
      ...(!q.correct && cleanClose(q.fuzzy) ? { fuzzy: cleanClose(q.fuzzy) } : {}),
      // Optional: accepted by the module's grader (e.g. SQL output), and a guided run's outcome.
      ...(q.correct && q.gradedBy === 'output' ? { gradedBy: 'output' } : {}),
      ...(a.guided === true && GUIDED_OUTCOMES.includes(q.outcome) ? { outcome: q.outcome } : {}),
      ...(isStr(q.explanation) ? { explanation: q.explanation } : {}),
      // Optional per-question attribution (mixed quizzes); older data has none.
      ...(isStr(q.module) && /^[a-z0-9-]+$/.test(q.module) ? { module: q.module } : {}),
      ...(isStr(q.subtopic) ? { subtopic: q.subtopic } : {}),
      ...(isStr(q.difficulty) ? { difficulty: q.difficulty } : {}),
      // Optional code language (language-aware modules); unknown ids are dropped.
      ...(isLang(q.lang) ? { lang: q.lang } : {}),
      // Optional calculator working ("Your working"); validated and capped.
      ...(cleanWork(q.work) ? { work: cleanWork(q.work) } : {}),
      // Optional calculator graph saved with the working; validated and capped.
      ...(cleanGraph(q.graph) ? { graph: cleanGraph(q.graph) } : {}),
      // Optional question visual (ticket 026); re-validated as data, an invalid one is dropped.
      ...visualField(q.visual),
    })),
  }));
  // Optional mix fields: invalid presets are dropped individually; an invalid draft is ignored.
  const hasPresets = Array.isArray(incoming.mixPresets);
  const inPresets = cleanPresetList(incoming.mixPresets);
  const inDraft = cleanDraft(incoming.mixDraft);
  let data;
  let added;
  let presets;
  let presetsAdded = 0;
  if (mode === 'replace') {
    data = { version: VERSION, attempts: clean };
    added = clean.length;
    if (hasPresets) { presets = []; for (const p of inPresets) { presets.push({ ...p, name: uniqueName(presets, p.name) }); presetsAdded++; } }
  } else {
    data = load();
    const ids = new Set(data.attempts.map(a => a.id));
    added = 0;
    for (const a of clean) {
      if (!ids.has(a.id)) { data.attempts.push(a); ids.add(a.id); added++; }
    }
    if (inPresets.length) {
      presets = getPresets();
      const pids = new Set(presets.map(p => p.id));
      for (const p of inPresets) {
        if (pids.has(p.id)) continue; // dedupe by id
        presets.push({ ...p, name: uniqueName(presets, p.name) });
        pids.add(p.id);
        presetsAdded++;
      }
    }
  }
  const res = save(data);
  if (!res.ok) {
    throw new Error(res.error === 'backup'
      ? 'Your saved progress could not be read, and keeping a backup copy of it failed, so it was not overwritten. Clear your data first, or free some browser storage.'
      : 'Could not write to local storage (full or blocked?).');
  }
  if (presets) savePresets(presets);
  // Draft: replace takes the file's draft; merge only fills in when there is no local draft.
  if (inDraft && (mode === 'replace' || !loadMixDraft())) saveMixDraft(inDraft);
  return { added, total: data.attempts.length, presetsAdded };
}

export function clearData() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  notifySaved();
}
