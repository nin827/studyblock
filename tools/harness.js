// StudyBlock self-test harness (developer tool; not part of the app, not in sw.js or the bundle).
//
// Runs in the browser from tools/selftest.html, which sets <base href="../"> so the app's own
// loaders (js/lib/source.js, js/lib/engine.js) resolve paths against the app root.
//
// Modes (see runSelftest):
//   fingerprint  per cell and seed, a hash of the generated question (hints and internals hashed
//                separately), so two runs can be diffed cell by cell (tools/selftest-cli.mjs --diff).
//   sweep        verify, shape and self-grade checks per seed through the engine's own path, plus
//                duplicate choices, segmented-option rules, hint leaks, half-steps, dropped fields,
//                console warnings/errors and time per cell.
//   audit        the flat-pair metric of ticket 031 (prompt skeleton Jaccard, length ratio,
//                digit/number/part deltas) per adjacent level pair.
//   roles        every role and subrole quiz at every role level, at a few seeds.
//   csv          rows per cell, short and skipped rows, answers missing from choices, choice counts.
//
// Never touches storage. No eval / new Function.

import { createRng } from '../js/lib/rng.js';
import { loadJSON, loadText, loadModule as loadSource } from '../js/lib/source.js';
import { parseRows, parseCSV } from '../js/lib/csv.js';
import * as engine from '../js/lib/engine.js';
import { sanitizeVisual } from '../js/lib/visual.js';

const {
  loadModule, loadRoleOnlyModule, loadIndex, loadRoles, roleLevels, buildRoleQuiz, regenerate,
  multiShapeOk, segMixIssues, sanitizeGiven, sanitizeHints, sanitizeTiles, cleanSolution,
  serialiseTree, treeSize, tilesReachable, gradeAnswer, DIFFICULTY_ORDER, EXPERT_PLUS, isValidId,
} = engine;

export const MODES = ['fingerprint', 'sweep', 'audit', 'roles', 'csv'];
const ROLE_TIERS = ['medium', 'hard', 'expert', EXPERT_PLUS];
const EXAMPLES_MAX = 5;

// ---------- params ----------

const list = v => String(v ?? '').split(',').map(s => s.trim()).filter(Boolean);
const intOr = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };

export function parseParams(search) {
  const p = new URLSearchParams(search);
  const mode = MODES.includes(p.get('mode')) ? p.get('mode') : null;
  const defSeeds = mode === 'audit' ? 60 : mode === 'roles' ? 3 : 200;
  return {
    mode,
    modules: list(p.get('modules')).filter(id => /^[a-z0-9-]+$/.test(id)),
    cells: list(p.get('cells')),
    langs: list(p.get('langs')),
    seeds: Math.max(1, Math.min(100000, intOr(p.get('seeds'), defSeeds))),
    start: intOr(p.get('start'), 1),
    roleModules: p.get('roleModules') === '1' || p.get('roleModules') === 'true',
    roles: list(p.get('roles')),
  };
}

// ---------- hashing ----------

// Canonical JSON: sorted keys, functions/undefined/symbols skipped, cycles and deep trees cut.
export function canon(v, depth = 0, seen = new Set()) {
  if (v === null) return 'null';
  switch (typeof v) {
    case 'number': return Number.isFinite(v) ? (Object.is(v, -0) ? '0' : String(v)) : JSON.stringify(String(v));
    case 'string': return JSON.stringify(v);
    case 'boolean': return v ? 'true' : 'false';
    case 'bigint': return JSON.stringify(v + 'n');
    case 'object': break;
    default: return undefined;
  }
  if (depth > 60) return '"<deep>"';
  if (seen.has(v)) return '"<cycle>"';
  seen.add(v);
  let out;
  if (Array.isArray(v)) {
    out = '[' + v.map(x => canon(x, depth + 1, seen) ?? 'null').join(',') + ']';
  } else if (v instanceof Map) {
    out = canon(Object.fromEntries([...v.entries()].map(([k, x]) => [String(k), x])), depth + 1, seen);
  } else if (v instanceof Set) {
    out = canon([...v], depth + 1, seen);
  } else {
    const parts = [];
    for (const k of Object.keys(v).sort()) {
      const c = canon(v[k], depth + 1, seen);
      if (c !== undefined) parts.push(JSON.stringify(k) + ':' + c);
    }
    out = '{' + parts.join(',') + '}';
  }
  seen.delete(v);
  return out;
}

// cyrb53 (public domain): fast 53-bit string hash, base 36.
export function hash(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// The question as the learner sees it (hints, meta and params stripped) / its hints / its internals.
const INTERNAL_KEYS = ['meta', 'params'];
export function splitQuestion(raw) {
  if (!raw || typeof raw !== 'object') return { main: raw, hints: null, internal: null };
  const main = {};
  const internal = {};
  for (const k of Object.keys(raw)) {
    if (k === 'hints') continue;
    if (INTERNAL_KEYS.includes(k)) internal[k] = raw[k];
    else main[k] = raw[k];
  }
  const partHints = [];
  if (Array.isArray(raw.parts)) {
    main.parts = raw.parts.map(p => {
      if (!p || typeof p !== 'object') return p;
      const { hint, ...rest } = p;
      partHints.push(hint ?? null);
      return rest;
    });
  }
  return { main, hints: { hints: raw.hints ?? null, partHints }, internal };
}

// ---------- module and cell selection ----------

async function roleOnlyIdList() {
  const out = [];
  let idx;
  try { idx = await loadJSON('roles/index.json'); } catch { return out; }
  for (const id of Array.isArray(idx?.roles) ? idx.roles : []) {
    if (!isValidId(id)) continue;
    try {
      const r = await loadJSON(`roles/${id}.json`);
      if (isValidId(r?.exclusive) && !out.includes(r.exclusive)) out.push(r.exclusive);
    } catch { /* ignore */ }
  }
  return out;
}

async function loadAnyModule(id) {
  try { return await loadModule(id); } catch (e) {
    if (/role-only|Unknown module/.test(String(e?.message))) return loadRoleOnlyModule(id);
    throw e;
  }
}

const levelsOf = (mod, st) => (Array.isArray(st.difficulties) && st.difficulties.length
  ? st.difficulties.slice() : ['medium']);

/*
 * -> { mods: [{ mod, cells: [{ st, level }] }], errors: [{ module, error }] }
 * `type`: 'generator' or 'csv' (other modules skipped).
 */
export async function selectTargets(params, type = 'generator') {
  const cellSpecs = params.cells.map(c => c.split('/'));
  let ids;
  if (params.modules.length) ids = params.modules.slice();
  else if (cellSpecs.length) ids = [...new Set(cellSpecs.map(c => c[0]))];
  else {
    ids = await loadIndex();
    if (params.roleModules) ids = ids.concat((await roleOnlyIdList()).filter(x => !ids.includes(x)));
  }
  const mods = [];
  const errors = [];
  for (const id of ids) {
    let mod;
    try { mod = await loadAnyModule(id); } catch (e) { errors.push({ module: id, error: String(e?.message || e) }); continue; }
    if ((mod.type === 'csv') !== (type === 'csv')) continue;
    const specs = cellSpecs.filter(c => c[0] === id);
    const cells = [];
    for (const st of mod.subtopics) {
      for (const level of levelsOf(mod, st)) {
        if (specs.length && !specs.some(c => (!c[1] || c[1] === st.id || c[1] === 'all') && (!c[2] || c[2] === level || c[2] === 'all'))) continue;
        const langSpec = specs.map(c => c[3]).filter(Boolean);
        cells.push({ st, level, langFilter: langSpec.length ? langSpec : null });
      }
    }
    mods.push({ mod, cells });
  }
  return { mods, errors };
}

function langsFor(mod, cell, params) {
  const all = Array.isArray(mod.languages) && mod.languages.length ? mod.languages : null;
  if (!all) return [null];
  let out = all;
  if (params.langs.length) out = out.filter(l => params.langs.includes(l));
  if (cell.langFilter) out = out.filter(l => cell.langFilter.includes(l));
  return out.length ? out : [];
}

const cellKey = (modId, stId, level, lang) => `${modId}/${stId}/${level}${lang ? '/' + lang : ''}`;
const genArgs = (subtopic, difficulty, seed, lang) =>
  (lang ? { subtopic, difficulty, rng: createRng(seed), lang } : { subtopic, difficulty, rng: createRng(seed) });

const generators = new Map();
async function generatorOf(id) {
  if (!generators.has(id)) generators.set(id, await loadSource(`modules/${id}/generator.js`));
  return generators.get(id);
}

// ---------- console capture ----------

export function captureConsole() {
  const orig = { warn: console.warn, error: console.error };
  const buf = { warn: [], error: [] };
  const fmt = args => args.map(a => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a)?.slice(0, 300); } catch { return String(a); } })())).join(' ').slice(0, 600);
  console.warn = (...a) => { buf.warn.push(fmt(a)); };
  console.error = (...a) => { buf.error.push(fmt(a)); };
  return { buf, restore() { console.warn = orig.warn; console.error = orig.error; } };
}

// ---------- yielding / progress ----------

const channel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
const tick = () => new Promise(r => { if (channel) { channel.port1.onmessage = () => r(); channel.port2.postMessage(0); } else setTimeout(r, 0); });
function progressor(onProgress, total) {
  let last = 0, done = 0;
  return async (label, step = 1) => {
    done += step;
    const now = performance.now();
    if (now - last > 80 || done >= total) {
      last = now;
      onProgress?.({ done, total, label });
      await tick();
    }
  };
}

// ---------- fingerprint ----------

async function runFingerprint(params, onProgress) {
  const { mods, errors } = await selectTargets(params, 'generator');
  const jobs = [];
  for (const { mod, cells } of mods) for (const c of cells) for (const lang of langsFor(mod, c, params)) jobs.push({ mod, ...c, lang });
  const step = progressor(onProgress, jobs.length);
  const cells = {};
  const t0 = performance.now();
  for (const j of jobs) {
    const key = cellKey(j.mod.id, j.st.id, j.level, j.lang);
    const cap = captureConsole();
    const perSeed = [], perSeedHints = [];
    const internal = [];
    let throws = 0;
    try {
      const gen = await generatorOf(j.mod.id);
      for (let i = 0; i < params.seeds; i++) {
        const seed = params.start + i;
        try {
          const raw = gen.generate(genArgs(j.st.id, j.level, seed, j.lang));
          const { main, hints, internal: inner } = splitQuestion(raw);
          perSeed.push(hash(canon(main) ?? 'undefined'));
          perSeedHints.push(hash(canon(hints) ?? 'null'));
          internal.push(hash(canon(inner) ?? 'null'));
        } catch (e) {
          throws++;
          const h = 'throw:' + hash(String(e?.message || e));
          perSeed.push(h); perSeedHints.push(h); internal.push(h);
        }
      }
    } catch (e) {
      errors.push({ module: j.mod.id, error: String(e?.message || e) });
    } finally { cap.restore(); }
    cells[key] = {
      hash: hash(perSeed.join(',')),
      hintsHash: hash(perSeedHints.join(',')),
      internalHash: hash(internal.join(',')),
      perSeed, perSeedHints,
      ...(throws ? { throws } : {}),
      ...(cap.buf.warn.length ? { warns: cap.buf.warn.length } : {}),
      ...(cap.buf.error.length ? { errors: cap.buf.error.length } : {}),
    };
    await step(key);
  }
  return { mode: 'fingerprint', seeds: params.seeds, start: params.start, ms: Math.round(performance.now() - t0), cellCount: jobs.length, loadErrors: errors, cells };
}

// ---------- sweep checks ----------

const SEG_SEP = ' | ';
const normT = s => String(s ?? '').replace(/−/g, '-').trim().replace(/\s+/g, ' ').toLowerCase();
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Same checks as engine.generateVerified (blocksSpecOk is private there; copied here).
function blocksSpecOk(spec, answer, solutionGiven) {
  if (!spec || spec.tiles.length < 2) return false;
  const target = String(answer ?? '');
  if (spec.tiles.some(t => t.slot) || solutionGiven) {
    if (!spec.solution) return false;
    if (spec.useAll && treeSize(spec.solution) !== spec.tiles.length) return false;
    return target.trim() !== '' && serialiseTree(spec.solution, spec.tiles, spec.joiner) === target;
  }
  return tilesReachable(spec.tiles, spec.joiner, target, spec.useAll);
}
function blocksSpec(raw) {
  const t = sanitizeTiles(raw);
  if (!t) return null;
  const solution = raw.solution !== undefined ? cleanSolution(raw.solution, t.tiles) : null;
  return { ...t, ...(solution ? { solution } : {}) };
}

// Why multiShapeOk refused a multi-part question (first reason found).
function multiReason(raw) {
  const parts = raw?.parts;
  if (!Array.isArray(parts)) return 'parts is not a list';
  if (parts.length < 2 || parts.length > 4) return `${parts.length} parts (2-4 allowed)`;
  const ids = new Set();
  for (const p of parts) {
    if (!p || typeof p !== 'object') return 'a part is not an object';
    if (!/^[a-z0-9-]+$/.test(String(p.id))) return `part id ${JSON.stringify(p.id)} is not lowercase [a-z0-9-]`;
    if (ids.has(p.id)) return `duplicate part id ${p.id}`;
    ids.add(p.id);
    if (typeof p.label !== 'string' || !p.label.trim()) return `part ${p.id} has no label`;
    if (!['number', 'text', 'choice', 'date'].includes(p.answerType)) return `part ${p.id} answerType ${JSON.stringify(p.answerType)}`;
    if (p.answerType === 'number' && !(typeof p.answer === 'number' && Number.isFinite(p.answer))) return `part ${p.id} number answer ${JSON.stringify(p.answer)}`;
    if (p.answerType === 'choice' && !p.choiceCols) {
      const cs = Array.isArray(p.choices) ? p.choices.map(String) : [];
      if (cs.length < 2) return `part ${p.id} has < 2 choices`;
      if (new Set(cs).size !== cs.length) return `part ${p.id} has duplicate choices`;
      if (!cs.includes(String(p.answer))) return `part ${p.id} answer not among choices`;
    }
  }
  return 'part answer/choices invalid (date or segmented spec)';
}

// Shape check of a raw question (the generateVerified rules). -> [ok, ownAnswer, reason]
function shapeCheck(raw) {
  if (!raw || typeof raw !== 'object') return [false, undefined, 'not an object'];
  if (raw.answerType === 'multi') {
    const ok = multiShapeOk(raw);
    return [ok, ok ? Object.fromEntries(raw.parts.map(p => [p.id, p.answer])) : null, ok ? '' : 'multiShapeOk failed: ' + multiReason(raw)];
  }
  if (raw.answerType === 'journal') return [true, raw.answer, ''];
  if (raw.answerType === 'tiles') {
    const ok = blocksSpecOk(blocksSpec(raw), raw.answer ?? '', raw.solution !== undefined);
    return [ok, raw.answer, ok ? '' : 'tiles cannot build the answer'];
  }
  if (raw.answerType === 'choice') {
    let choices = raw.choices, ans = raw.answer;
    if (raw.choiceCols !== undefined && raw.choiceCols !== null) {
      const spec = engine.segChoiceSpec(raw.choiceCols, raw.choices, raw.answer);
      if (!spec) return [false, raw.answer, 'segmented choice spec invalid'];
    } else {
      if (!Array.isArray(choices) || choices.some(Array.isArray)) return [false, raw.answer, 'choices not a list of strings'];
      if (!choices.map(String).includes(String(ans))) return [false, raw.answer, 'answer not among choices'];
    }
  }
  if (raw.blocks !== undefined && raw.blocks !== null) {
    if (raw.answerType !== 'text' && raw.answerType !== undefined) return [false, raw.answer, 'blocks on a non-text question'];
    const ok = blocksSpecOk(blocksSpec(raw.blocks), String(raw.answer ?? ''), raw.blocks?.solution !== undefined);
    if (!ok) return [false, raw.answer, 'blocks cannot build the answer'];
  }
  return [true, raw.answer, ''];
}

// The answer a learner would type/pick for a normalised question.
function typedAnswer(q) {
  if (q.answerType === 'multi') return Object.fromEntries((q.parts || []).map(p => [p.id, p.answerType === 'number' ? String(p.answer) : p.answer]));
  if (q.answerType === 'number') return String(q.answer);
  return q.answer;
}

// A wrong answer of the same shape (to see whether verify rejects it), or undefined.
function wrongOf(raw, own) {
  const bumpNum = (a, tol) => a + Math.max(1, Math.abs(a) * 0.5) + (typeof tol === 'number' ? tol * 4 : 0) + 1;
  const otherChoice = r => {
    const cs = Array.isArray(r.choices) ? r.choices : [];
    const key = x => (Array.isArray(x) ? x.join(SEG_SEP) : String(x));
    const a = key(r.answer);
    const c = cs.find(x => key(x) !== a);
    if (c === undefined) return undefined;
    return Array.isArray(r.answer) ? c : key(c);
  };
  switch (raw.answerType) {
    case 'number': return typeof own === 'number' ? bumpNum(own, raw.tolerance) : undefined;
    case 'choice': return otherChoice(raw);
    case 'text': case 'tiles': case undefined: return String(own ?? '') + 'zzqx';
    case 'multi': {
      if (!own) return undefined;
      for (const p of raw.parts) {
        let w;
        if (p.answerType === 'number' && typeof p.answer === 'number') w = bumpNum(p.answer, p.tolerance);
        else if (p.answerType === 'choice') w = otherChoice(p);
        else if (p.answerType === 'text') w = String(p.answer) + 'zzqx';
        if (w !== undefined) return { ...own, [p.id]: w };
      }
      return undefined;
    }
    default: return undefined;
  }
}

// Does `ans` appear verbatim in `text`? Numbers need >= 2 significant characters, text >= 4.
function leakPattern(ans) {
  const s = String(ans ?? '').trim();
  if (!s) return null;
  if (/^-?\d[\d,]*(\.\d+)?$/.test(s)) {
    const sig = s.replace(/[-.,]/g, '').replace(/^0+/, '');
    if (sig.length < 2) return null;
    const plain = s.replace(/,/g, '');
    const grouped = plain.replace(/^(-?\d+)/, m => m.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
    const alts = [...new Set([plain, grouped])].map(escRe).join('|');
    return new RegExp(`(?<![\\d.,])(?:${alts})(?![\\d]|[.,]\\d)`);
  }
  if (s.length < 4) return null;
  return new RegExp(`(?<![A-Za-z0-9])${escRe(s)}(?![A-Za-z0-9])`, 'i');
}
// `context`: text the learner already sees (prompt, part ask); an answer that appears there is a
// given value, not a leak.
function leakIn(ans, hints, context = []) {
  const re = leakPattern(String(ans ?? '').replace(/−/g, '-'));
  if (!re) return null;
  const m = c => typeof c === 'string' && re.test(c.replace(/−/g, '-'));
  if (context.some(m)) return null;
  for (const h of hints) if (m(h)) return h;
  return null;
}

// Common conversion constants (× 60 for minutes, ÷ 100 for a percentage, …): a hint that names one
// is usually stating a method, so a match is reported as info (hintLeakConst), not as a failure.
const LEAK_CONSTANTS = new Set(['10', '12', '24', '30', '45', '60', '90', '100', '180', '360', '365', '1000', '3600']);
const leakKind = (type, a) => (type === 'choice' ? 'hintLeakChoice' : LEAK_CONSTANTS.has(String(a).trim()) ? 'hintLeakConst' : 'hintLeak');

// Keep incidental matches visible, but separate them from rounding a value
// to the nearest step. A strong match later in the solution takes priority.
export function halfStepIn(answer, explanation, ask = '') {
  if (!Number.isFinite(answer) || typeof explanation !== 'string') return null;
  const s = String(answer);
  if (/e/i.test(s)) return null;
  const stored = (s.split('.')[1] || '').length;
  const places = String(ask).match(/\b(\d+)\s*(?:decimal places?|d\.?\s*p\.?)\b/i);
  // A stored 1 may mean 1.00. Check the requested precision too.
  const dp = places && Number(places[1]) <= 10 ? Number(places[1]) : stored;
  let incidental = null;
  for (const m of explanation.matchAll(/-?\d[\d,]*\.\d+/g)) {
    const shown = m[0].replace(/,/g, '');
    const dec = shown.split('.')[1].replace(/0+$/, '');
    const digits = dec.length - 1;
    if ((digits !== dp && digits !== stored) || !dec.endsWith('5')) continue;
    const half = 0.5 * 10 ** -digits;
    if (Math.abs(Math.abs(Number(shown) - answer) - half) >= half * 1e-6) continue;
    const before = explanation.slice(Math.max(0, m.index - 4), m.index);
    const after = explanation.slice(m.index + m[0].length, m.index + m[0].length + 50);
    const rounding = /round|≈|nearest|\bto \d+ (d\.?p|decimal|s\.?f|significant)/i;
    if (!/≈|~/.test(before) && !rounding.test(after)) continue;
    const clause = after.split(/\n|;|\.(?=\s)/, 1)[0].replace(/\*/g, '');
    const directed = /\b(?:round(?:s|ed|ing)?\s+(?:(?:it|this|that)\s+)?(?:up|down)|ceil(?:ing)?|floor)\b/i;
    let reason;
    if (digits !== dp) reason = 'different requested precision';
    else if (/round exact ties away from zero/i.test(ask) && /exactly halfway/i.test(clause)) reason = 'explicit tie rule';
    else if (directed.test(ask) || directed.test(clause)) reason = 'directed rounding';
    else if (!/≈|~/.test(before) && !rounding.test(clause)) reason = 'rounding belongs to another clause';
    if (!reason) return { shown };
    incidental = { shown, reason };
  }
  return incidental;
}

const excerpt = (s, n = 160) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };

function newCellReport() {
  return { n: 0, ok: 0, issues: {}, warns: [], errors: [], ms: 0 };
}
function addIssue(rep, kind, ex) {
  const i = rep.issues[kind] || (rep.issues[kind] = { count: 0, examples: [] });
  i.count++;
  if (i.examples.length < EXAMPLES_MAX) i.examples.push(ex);
}

// Issue kinds that are failures (the rest are informational).
export const SWEEP_FAILURES = ['throw', 'verifyThrow', 'shape', 'verify', 'selfGrade', 'selfGradeBlocks', 'distractorCredit', 'emptyChoice', 'dupChoices', 'segMix', 'segCount', 'hintLeak', 'givenDropped', 'hintsDropped', 'visualDropped', 'regenerate', 'halfStep'];
export const SWEEP_INFO = ['halfStepContext', 'dupChoicesNorm', 'hintLeakChoice', 'hintLeakConst', 'verifyAcceptsWrong', 'givenOver'];

function checkChoices(rep, seed, q, where) {
  if (Array.isArray(q.choices)) {
    const cs = q.choices.map(String);
    if (q.answerType === 'choice') {
      for (const choice of cs) {
        if (!choice.trim()) addIssue(rep, 'emptyChoice', { seed, where });
        if (choice === String(q.answer)) continue;
        const result = gradeAnswer(q, choice);
        if (result.correct || result.credit !== 0) addIssue(rep, 'distractorCredit', { seed, where, choice, credit: result.credit });
      }
    }
    if (new Set(cs).size !== cs.length) addIssue(rep, 'dupChoices', { seed, where, choices: cs.slice(0, 8) });
    else if (new Set(cs.map(normT)).size !== cs.length) addIssue(rep, 'dupChoicesNorm', { seed, where, choices: cs.slice(0, 8) });
  }
  if (Array.isArray(q.choiceSegs) && Array.isArray(q.choiceCols)) {
    const ans = String(q.answer ?? '').split('|').map(s => s.trim());
    const issues = segMixIssues(q.choiceSegs, ans);
    if (issues.length) addIssue(rep, 'segMix', { seed, where, issues });
  }
}

async function sweepOne(rep, gen, j, seed) {
  // 1. Raw generate + engine shape rules + verify(question, question.answer).
  let raw;
  try { raw = gen.generate(genArgs(j.st.id, j.level, seed, j.lang)); } catch (e) {
    addIssue(rep, 'throw', { seed, error: excerpt(e?.message || e) });
    return false;
  }
  let pass = true;
  const [shapeOk, own, reason] = shapeCheck(raw);
  if (!shapeOk) { addIssue(rep, 'shape', { seed, reason, prompt: excerpt(raw?.prompt) }); pass = false; }
  if (typeof gen.verify === 'function' && shapeOk) {
    let v;
    try { v = gen.verify(raw, own); } catch (e) { addIssue(rep, 'verifyThrow', { seed, error: excerpt(e?.message || e) }); v = false; }
    if (v !== true) { addIssue(rep, 'verify', { seed, answer: excerpt(canon(own), 120), prompt: excerpt(raw?.prompt) }); pass = false; }
    // verify must also reject a wrong answer (informational: some verifies accept ranges).
    const w = wrongOf(raw, own);
    if (w !== undefined) {
      let vw = false;
      try { vw = gen.verify(raw, w); } catch { vw = false; }
      if (vw === true) addIssue(rep, 'verifyAcceptsWrong', { seed, wrong: excerpt(canon(w), 120) });
    }
  }
  // 2. Dropped fields (the engine's sanitisers drop them silently after one warning per module).
  if (raw.given !== undefined && raw.given !== null) {
    const g = sanitizeGiven(raw.given, null);
    const n = Array.isArray(raw.given) ? raw.given.length : -1;
    if ((g?.length ?? 0) !== n) addIssue(rep, n > 8 ? 'givenOver' : 'givenDropped', { seed, given: excerpt(canon(raw.given), 160) });
  }
  if (raw.hints !== undefined && raw.hints !== null) {
    const h = sanitizeHints(raw.hints, null);
    if ((h?.length ?? 0) !== (Array.isArray(raw.hints) ? raw.hints.length : -1)) addIssue(rep, 'hintsDropped', { seed, hints: (raw.hints || []).length });
  }
  if (raw.visual !== undefined && raw.visual !== null) {
    let ok = false;
    try { ok = !!sanitizeVisual(raw.visual, null); } catch { ok = false; }
    if (!ok) addIssue(rep, 'visualDropped', { seed, kind: String(raw.visual?.kind) });
  }
  // 3. Hint leaks: the answer verbatim in a hint.
  const hints = Array.isArray(raw.hints) ? raw.hints.filter(h => typeof h === 'string') : [];
  if (raw.answerType === 'multi' && Array.isArray(raw.parts)) {
    for (const p of raw.parts) {
      const pool = [...hints, ...(typeof p?.hint === 'string' ? [p.hint] : [])];
      const a = Array.isArray(p?.answer) ? p.answer.join(SEG_SEP) : p?.answer;
      const hit = leakIn(a, pool, [raw.prompt, p?.ask]);
      if (hit) addIssue(rep, leakKind(p.answerType, a), { seed, part: p.id, answer: excerpt(a, 60), hint: excerpt(hit) });
    }
  } else if (raw.answerType !== 'journal') {
    const a = Array.isArray(raw.answer) ? raw.answer.join(SEG_SEP) : raw.answer;
    const hit = leakIn(a, hints, [raw.prompt]);
    if (hit) addIssue(rep, leakKind(raw.answerType, a), { seed, answer: excerpt(a, 60), hint: excerpt(hit) });
  }
  // 4. Half-steps (heuristic, from the explanation).
  const expl = typeof raw.explanation === 'string' ? raw.explanation : '';
  if (raw.answerType === 'number') {
    const x = halfStepIn(raw.answer, expl, raw.prompt);
    if (x) addIssue(rep, x.reason ? 'halfStepContext' : 'halfStep', { seed, answer: raw.answer, ...x });
  } else if (raw.answerType === 'multi' && Array.isArray(raw.parts)) {
    for (const p of raw.parts) if (p?.answerType === 'number') {
      const x = halfStepIn(p.answer, expl, p.ask);
      if (x) addIssue(rep, x.reason ? 'halfStepContext' : 'halfStep', { seed, part: p.id, answer: p.answer, ...x });
    }
  }
  // 5. The engine's own path: regenerate (normalise + decorate, which runs the engine's warnings),
  //    then grade the generator's answer as a learner would type it.
  let q;
  try { q = await regenerate(j.mod.id, j.st.id, j.level, seed, j.lang ?? undefined); } catch (e) {
    addIssue(rep, 'regenerate', { seed, error: excerpt(e?.message || e) });
    return false;
  }
  if (q) {
    checkChoices(rep, seed, q, '');
    if (Array.isArray(q.parts)) for (const p of q.parts) checkChoices(rep, seed, p, p.id);
    if (Array.isArray(q.choiceSegs) && Array.isArray(q.choices)) {
      const cc = j.mod?.choiceCount?.[j.level];
      const want = Number.isInteger(cc) && cc >= 2 && cc <= 10 ? cc : (j.level === 'easy' ? 3 : 5);
      if (q.choices.length !== want) addIssue(rep, 'segCount', { seed, got: q.choices.length, want });
    }
    if (shapeOk) {
      try {
        const g = gradeAnswer(q, typedAnswer(q));
        if (q.selectAll) {
          const key = q.answer.split(', ');
          for (const option of q.selectAll) {
            const toggled = q.selectAll.filter(x => key.includes(x) !== (x === option));
            const result = gradeAnswer(q, toggled.join(', '));
            if (result.correct || result.credit > 0) {
              addIssue(rep, 'selfGrade', { seed, option, why:'checklist accepted a changed selection' });
              pass = false;
            }
          }
        }
        if (!g?.correct) { addIssue(rep, 'selfGrade', { seed, answer: excerpt(canon(typedAnswer(q)), 120), parts: g?.parts?.filter(p => !p.correct).map(p => p.id) }); pass = false; }
        if (q.blocks) {
          const gb = gradeAnswer(q, String(q.answer ?? ''), 'blocks');
          if (!gb?.correct) { addIssue(rep, 'selfGradeBlocks', { seed, answer: excerpt(q.answer, 120) }); pass = false; }
        }
      } catch (e) { addIssue(rep, 'selfGrade', { seed, error: excerpt(e?.message || e) }); pass = false; }
    }
  }
  return pass;
}

async function runSweep(params, onProgress) {
  const { mods, errors } = await selectTargets(params, 'generator');
  const jobs = [];
  for (const { mod, cells } of mods) for (const c of cells) for (const lang of langsFor(mod, c, params)) jobs.push({ mod, ...c, lang });
  const step = progressor(onProgress, jobs.length);
  const cells = {};
  const t0 = performance.now();
  for (const j of jobs) {
    const key = cellKey(j.mod.id, j.st.id, j.level, j.lang);
    const rep = newCellReport();
    const cap = captureConsole();
    const c0 = performance.now();
    try {
      const gen = await generatorOf(j.mod.id);
      for (let i = 0; i < params.seeds; i++) {
        const seed = params.start + i;
        rep.n++;
        if (await sweepOne(rep, gen, j, seed)) rep.ok++;
      }
    } catch (e) {
      addIssue(rep, 'throw', { seed: null, error: excerpt(e?.message || e) });
    } finally { cap.restore(); }
    rep.ms = Math.round(performance.now() - c0);
    rep.warns = [...new Set(cap.buf.warn)].slice(0, 10);
    rep.errors = [...new Set(cap.buf.error)].slice(0, 10);
    if (cap.buf.warn.length) rep.warnCount = cap.buf.warn.length;
    if (cap.buf.error.length) rep.errorCount = cap.buf.error.length;
    cells[key] = rep;
    await step(key);
  }
  // Totals per issue kind and per module.
  const totals = {};
  const byModule = {};
  for (const [key, rep] of Object.entries(cells)) {
    const m = key.split('/')[0];
    const bm = byModule[m] || (byModule[m] = { cells: 0, failCells: 0, issues: {}, warns: 0, errors: 0, ms: 0 });
    bm.cells++; bm.ms += rep.ms;
    bm.warns += rep.warnCount || 0; bm.errors += rep.errorCount || 0;
    let failed = false;
    for (const [k, v] of Object.entries(rep.issues)) {
      totals[k] = (totals[k] || 0) + v.count;
      bm.issues[k] = (bm.issues[k] || 0) + v.count;
      if (SWEEP_FAILURES.includes(k)) failed = true;
    }
    if (failed || rep.errorCount || rep.warnCount) bm.failCells++;
  }
  return { mode: 'sweep', seeds: params.seeds, start: params.start, ms: Math.round(performance.now() - t0), cellCount: jobs.length, loadErrors: errors, failureKinds: SWEEP_FAILURES, infoKinds: SWEEP_INFO, totals, byModule, cells };
}

// ---------- audit (ticket 031 flat-pair metric) ----------

const skel = s => String(s).replace(/`[^`]*`/g, '`c`').replace(/-?\d+(\.\d+)?/g, '#').replace(/\b[A-Z][a-z]+\b/g, 'W').replace(/\s+/g, ' ').slice(0, 90);
const nums = s => (String(s).match(/\d+(\.\d+)?/g) || []).map(x => x.replace('.', '').replace(/^0+/, '').length || 1);

/*
 * Flags (heuristic; the survey's AUTO-FLAG had false positives and misses):
 *   flat          same prompt skeletons (Jaccard >= 0.5), same part count, length ratio <= 1.15,
 *                 under 1 more number and digits up by <= 0.5 on average
 *   numbers-only  as flat, but the largest number has > 0.5 more digits
 *   inverted?     the upper level is shorter (ratio < 0.85), has no more parts and fewer numbers
 */
function auditFlag(r) {
  const sameShape = r.jac >= 0.5 && r.dParts === 0 && r.dPlen <= 1.15;
  if (sameShape && r.dDig > 0.5) return 'numbers-only';
  if (sameShape && r.dNums < 1 && r.dDig <= 0.5) return 'flat';
  if (r.dPlen < 0.85 && r.dParts <= 0 && r.dNums < 0) return 'inverted?';
  return '';
}

async function runAudit(params, onProgress) {
  const { mods, errors } = await selectTargets(params, 'generator');
  const step = progressor(onProgress, mods.length);
  const rows = [];
  const t0 = performance.now();
  for (const { mod, cells } of mods) {
    const cap = captureConsole();
    try {
      const gen = await generatorOf(mod.id);
      const lang = params.langs.find(l => mod.languages?.includes(l)) ?? mod.languages?.[0];
      const order = mod.roleOnly ? ROLE_TIERS : DIFFICULTY_ORDER;
      for (const st of mod.subtopics) {
        const levels = levelsOf(mod, st).filter(x => order.includes(x) && cells.some(c => c.st.id === st.id && c.level === x));
        const stats = {};
        for (const lv of levels) {
          const source = mod.subtopics.find(t => t.replaces === st.id && t.difficulties.includes(lv)) || st;
          let example = null;
          const sk = new Set(); const tpl = new Set();
          const prompts = new Set(), positions = {};
          let explained = 0, hinted = 0, choices = 0, diagnosed = 0;
          let plen = 0, nd = 0, nmax = 0, parts = 0, ch = 0, ok = 0;
          for (let i = 0; i < params.seeds; i++) {
            const s = params.start + i;
            try {
              const seed = s * 7919 + 13;
              const q = gen.generate({ subtopic: source.id, difficulty: lv, rng: createRng(seed), ...(lang ? {lang} : {}) });
              // Never present two different draws as a same-seed comparison.
              if (!i) example = { seed, level: lv, topic: source.id, prompt: String(q.prompt),
                ...(q.visual ? {visual:sanitizeVisual(q.visual)} : {}),
                tasks: (q.parts || []).map(p => p.ask || p.label || p.id),
                options: q.selectAll || q.choices || [] };
              ok++;
              const p = String(q.prompt); plen += p.length;
              prompts.add(engine.questionKey(q));
              if (q.explanation?.trim()) explained++;
              if (q.hints?.length || q.parts?.some(p => p.hint)) hinted++;
              for (const part of q.parts || [q]) {
                if (part.answerType !== 'choice' || !Array.isArray(part.choices)) continue;
                choices++;
                const pos = part.choices.findIndex(c => String(c) === String(part.answer));
                positions[pos] = (positions[pos] || 0) + 1;
                if (part.choiceWhy && Object.keys(part.choiceWhy).length) diagnosed++;
              }
              const n = nums(p); nd += n.length; nmax += n.length ? Math.max(...n) : 0;
              parts += q.parts?.length || 1; ch += q.choices?.length || q.selectAll?.length || 0;
              sk.add(skel(p)); tpl.add(q.meta?.template ?? q.meta?.kind ?? q.params?.kind ?? '');
            } catch { /* counted as not ok */ }
          }
          stats[lv] = ok ? { ok, example, quality: { samples: ok, unique: prompts.size, explained, hinted, choices, diagnosed, positions }, plen: plen / ok | 0, nums: +(nd / ok).toFixed(1), dig: +(nmax / ok).toFixed(1), parts: +(parts / ok).toFixed(1), choices: +(ch / ok).toFixed(1), sk, tpl: tpl.size } : { ok: 0 };
        }
        for (let i = 0; i + 1 < levels.length; i++) {
          const a = stats[levels[i]], b = stats[levels[i + 1]];
          if (!a.ok || !b.ok) { rows.push({ id: mod.id, st: st.id, pair: `${levels[i]}>${levels[i + 1]}`, error: 'generation failed' }); continue; }
          const inter = [...a.sk].filter(x => b.sk.has(x)).length;
          const jac = inter / (a.sk.size + b.sk.size - inter);
          const r = {
            id: mod.id, st: st.id, pair: `${levels[i]}>${levels[i + 1]}`,
            examples: a.example && b.example ? [a.example, b.example] : null,
            quality: [a.quality,b.quality], jac: +jac.toFixed(2), dPlen: +(b.plen / a.plen).toFixed(2), dDig: +(b.dig - a.dig).toFixed(1),
            dNums: +(b.nums - a.nums).toFixed(1), dParts: +(b.parts - a.parts).toFixed(1),
            dChoices: +(b.choices - a.choices).toFixed(1), tpl: `${a.tpl}>${b.tpl}`,
          };
          r.flag = auditFlag(r);
          rows.push(r);
        }
      }
    } catch (e) {
      errors.push({ module: mod.id, error: String(e?.message || e) });
    } finally { cap.restore(); }
    await step(mod.id);
  }
  const flagged = rows.filter(r => r.flag);
  return { mode: 'audit', seeds: params.seeds, start: params.start, seedFormula: 'createRng((start+i)*7919+13)', ms: Math.round(performance.now() - t0), loadErrors: errors, flaggedCount: flagged.length, rows };
}

// ---------- roles ----------

async function runRoles(params, onProgress) {
  const t0 = performance.now();
  const cap0 = captureConsole();
  let roles;
  try { roles = await loadRoles(); } finally { cap0.restore(); }
  const loadWarns = [...cap0.buf.warn, ...cap0.buf.error];
  if (params.roles.length) roles = roles.filter(r => params.roles.includes(r.id));
  const jobs = [];
  for (const role of roles) {
    for (const sub of [null, ...role.subroles]) for (const level of roleLevels(role)) jobs.push({ role, sub, level });
  }
  const step = progressor(onProgress, jobs.length);
  const out = {};
  for (const j of jobs) {
    const key = `${j.role.id}${j.sub ? '~' + j.sub.id : ''}/${j.level}`;
    const rep = { quizzes: 0, throws: [], questions: 0, scenarios: 0, tiers: {}, subjectLevels: {}, shortRuns: 0, dupPrompts: 0, warns: [], errors: [], ms: 0 };
    const cap = captureConsole();
    const c0 = performance.now();
    for (let i = 0; i < params.seeds; i++) {
      const seed = params.start + i;
      try {
        const qs = await buildRoleQuiz(j.role.id, j.sub?.id ?? null, j.level, seed);
        rep.quizzes++;
        rep.questions += qs.length;
        const want = j.level === 'expert' ? 5 : 10;
        if (qs.length < want) rep.shortRuns++;
        const prompts = new Set();
        for (const q of qs) {
          const key = q.module + '|' + engine.questionKey(q);
          if (prompts.has(key)) rep.dupPrompts++;
          prompts.add(key);
          if (q.scenario) {
            rep.scenarios++;
            const n = Array.isArray(q.parts) ? q.parts.length : 1;
            const t = rep.tiers[q.difficulty] || (rep.tiers[q.difficulty] = { n: 0, min: Infinity, max: 0, sum: 0, subtopics: {} });
            t.n++; t.min = Math.min(t.min, n); t.max = Math.max(t.max, n); t.sum += n;
            t.subtopics[q.subtopic] = (t.subtopics[q.subtopic] || 0) + 1;
          } else {
            rep.subjectLevels[q.difficulty] = (rep.subjectLevels[q.difficulty] || 0) + 1;
          }
        }
      } catch (e) {
        rep.throws.push({ seed, error: excerpt(e?.message || e) });
      }
    }
    cap.restore();
    for (const t of Object.values(rep.tiers)) { t.avg = +(t.sum / t.n).toFixed(2); delete t.sum; }
    rep.ms = Math.round(performance.now() - c0);
    rep.warns = [...new Set(cap.buf.warn)].slice(0, 10);
    rep.errors = [...new Set(cap.buf.error)].slice(0, 10);
    rep.warnCount = cap.buf.warn.length; rep.errorCount = cap.buf.error.length;
    out[key] = rep;
    await step(key);
  }
  const problems = Object.entries(out).filter(([, r]) => r.throws.length || r.errorCount || r.warnCount || r.shortRuns || (r.scenarios === 0)).map(([k]) => k);
  // Scenario parts per tier across every run: { tier: { n, min, avg, max } }.
  const tierSummary = {};
  for (const r of Object.values(out)) for (const [t, v] of Object.entries(r.tiers)) {
    const a = tierSummary[t] || (tierSummary[t] = { n: 0, min: Infinity, max: 0, sum: 0 });
    a.n += v.n; a.min = Math.min(a.min, v.min); a.max = Math.max(a.max, v.max); a.sum += v.avg * v.n;
  }
  for (const a of Object.values(tierSummary)) { a.avg = +(a.sum / a.n).toFixed(2); delete a.sum; }
  return { mode: 'roles', seeds: params.seeds, start: params.start, ms: Math.round(performance.now() - t0), roleCount: roles.length, loadWarns, problems, tierSummary, runs: out };
}

// ---------- csv ----------

async function runCsv(params, onProgress) {
  const t0 = performance.now();
  const { mods, errors } = await selectTargets(params, 'csv');
  const step = progressor(onProgress, mods.length);
  const out = {};
  for (const { mod } of mods) {
    const rep = { rows: 0, header: [], shortRows: [], skippedLines: [], orphanRows: [], answerNotInChoices: [], dupChoiceRows: [], dupPrompts: [], cells: {}, under10: [], warns: [] };
    try {
      const text = await loadText(`modules/${mod.id}/questions.csv`);
      const raw = parseRows(text);
      rep.header = (raw[0] || []).map(h => h.trim());
      raw.slice(1).forEach((r, i) => {
        if (r.length === 1 && !r[0].trim()) return; // blank line
        if (r.length < rep.header.length) rep.shortRows.push({ row: i + 2, cols: r.length, start: excerpt(r.join(','), 80) });
      });
      const objs = parseCSV(text);
      rep.rows = objs.length;
      // Let the engine load the rows and report the ones it skips.
      const cap = captureConsole();
      try {
        const st0 = mod.subtopics[0];
        if (st0) await regenerate(mod.id, st0.id, levelsOf(mod, st0)[0], 1);
      } catch (e) { cap.buf.error.push(String(e?.message || e)); }
      cap.restore();
      rep.warns = [...cap.buf.warn, ...cap.buf.error].slice(0, 10);
      for (const w of cap.buf.warn) {
        const m = /line\(s\) ([\d, ]+)/.exec(w);
        if (m) rep.skippedLines.push(...m[1].split(',').map(x => parseInt(x, 10)).filter(Number.isFinite));
      }
      if (rep.skippedLines.length >= 20) rep.skippedTruncated = true;
      const skipped = new Set(rep.skippedLines);
      const subs = new Map(mod.subtopics.map(s => [s.id, s]));
      const seenPrompt = new Map();
      objs.forEach((r, i) => {
        const line = i + 2;
        if (skipped.has(line)) return;
        const st = subs.get((r.subtopic || '').trim());
        const d = (r.difficulty || '').trim();
        if (!st || (d && !levelsOf(mod, st).includes(d))) rep.orphanRows.push({ line, subtopic: r.subtopic, difficulty: d });
        const choices = String(r.choices ?? '').trim();
        if (choices && !String(r.cols ?? '').trim()) {
          const cs = choices.split('|').map(s => s.trim()).filter(Boolean);
          if (!cs.includes(String(r.answer ?? '').trim())) rep.answerNotInChoices.push({ line, prompt: excerpt(r.prompt, 80), answer: r.answer });
          if (new Set(cs.map(normT)).size !== cs.length) rep.dupChoiceRows.push({ line, prompt: excerpt(r.prompt, 80) });
        }
        const pk = `${(r.subtopic || '').trim()}|${normT(r.prompt)}`;
        if (seenPrompt.has(pk)) rep.dupPrompts.push({ line, first: seenPrompt.get(pk), prompt: excerpt(r.prompt, 80) });
        else seenPrompt.set(pk, line);
      });
      for (const st of mod.subtopics) {
        for (const lv of levelsOf(mod, st)) {
          const pool = objs.filter((r, i) => !skipped.has(i + 2) && (r.subtopic || '').trim() === st.id && (!(r.difficulty || '').trim() || r.difficulty.trim() === lv));
          const withChoices = pool.filter(r => String(r.choices ?? '').trim());
          const counts = withChoices.map(r => String(r.choices).split('|').map(s => s.trim()).filter(Boolean).length);
          const types = {};
          for (const r of pool) { const t = String(r.type ?? '').trim().toLowerCase() || (String(r.choices ?? '').trim() ? 'choice' : String(r.tiles ?? '').trim() ? 'text+blocks' : 'text'); types[t] = (types[t] || 0) + 1; }
          const cell = {
            rows: pool.length, uniquePrompts: new Set(pool.map(r => r.prompt)).size, types,
            choiceRows: withChoices.length,
            choicesMin: counts.length ? Math.min(...counts) : null,
            choicesAvg: counts.length ? +(counts.reduce((a, b) => a + b, 0) / counts.length).toFixed(2) : null,
            choicesMax: counts.length ? Math.max(...counts) : null,
          };
          rep.cells[`${st.id}/${lv}`] = cell;
          if (cell.uniquePrompts < 10) rep.under10.push(`${st.id}/${lv} (${cell.uniquePrompts})`);
        }
      }
      // Choice count must not drop as the level rises (D5: Hard >= Medium).
      rep.choiceDrops = [];
      for (const st of mod.subtopics) {
        const lv = levelsOf(mod, st);
        for (let i = 0; i + 1 < lv.length; i++) {
          const a = rep.cells[`${st.id}/${lv[i]}`], b = rep.cells[`${st.id}/${lv[i + 1]}`];
          if (a?.choicesAvg != null && b?.choicesAvg != null && b.choicesAvg < a.choicesAvg) rep.choiceDrops.push(`${st.id}: ${lv[i]} ${a.choicesAvg} > ${lv[i + 1]} ${b.choicesAvg}`);
        }
      }
    } catch (e) {
      errors.push({ module: mod.id, error: String(e?.message || e) });
    }
    out[mod.id] = rep;
    await step(mod.id);
  }
  return { mode: 'csv', ms: Math.round(performance.now() - t0), loadErrors: errors, modules: out };
}

// ---------- entry ----------

export async function runSelftest(params, onProgress) {
  switch (params.mode) {
    case 'fingerprint': return runFingerprint(params, onProgress);
    case 'sweep': return runSweep(params, onProgress);
    case 'audit': return runAudit(params, onProgress);
    case 'roles': return runRoles(params, onProgress);
    case 'csv': return runCsv(params, onProgress);
    default: throw new Error(`Unknown mode ${params.mode}`);
  }
}
