// Code Writing generator: complete a short program so it does what the prompt asks.
// Every snippet is built ONCE as a language-neutral codelang program and rendered in the user's
// language. All rng draws happen before any rendering, so a seed gives the same logic and the same
// answer in every language. Answers are auto-checkable: a number for a blank, a choice of
// expression or line, a two-part question (blank + output), or (Write the line) a typed expression
// with a Blocks alternative; see that section for how its equivalents are accepted.
//
// How a question is checked:
//   - Number blanks: the template computes the expected output with plain JS arithmetic; generation
//     then runs the program with the answer substituted (codelang `run`) and scans nearby integers,
//     so exactly one value works ("exact"), or the answer is the smallest that works ("smallest").
//   - Choices: every option is substituted and run against the stated examples; only the correct
//     option passes, every distractor fails at least one shown example.
//   - verify() rebuilds the program from `meta` (template id + params) with the candidate answer
//     substituted and runs it again. It never trusts the stored answer.

import { S, E, program, render, lineAt, renderExpr, renderStmtLine, fence, ident, run, langNotes, rangeText,
  blocksFor, serialiseBlocks, spacingVariants, textKey, decoyTokens } from '../../js/lib/codelang.js';
import { LANG_IDS } from '../../js/lib/languages.js';
import { lcm } from '../../js/lib/mathutil.js';

const BLANK = '___';
const bl = () => E.blank(BLANK);
const V = E.var;
const tk = s => '`' + s + '`';
const MAX_STEPS = 4000;
const DIFFS = ['easy', 'medium', 'hard', 'expert'];
// Decisions that look at every language (distinct options, Write the line) use the five original
// languages, so their questions stay the same per seed as before JavaScript, TypeScript, Java and Go
// were added. A newer language decides on those five plus itself: it only differs from them when its
// own rendering forces a redraw, and adding another language later never changes it.
const LEGACY_LANGS = ['python', 'csharp', 'cpp', 'gdscript', 'rust'];
const langsFor = lang => (LEGACY_LANGS.includes(lang) || !LANG_IDS.includes(lang) ? LEGACY_LANGS : [...LEGACY_LANGS, lang]);
const isJs = lang => lang === 'javascript' || lang === 'typescript';
// Lua (added after Go): 1-based tables and strings, inclusive for-loop limits. Templates where the
// faithful 0-based rendering would read badly (`for i = 1, ___ - 1 do`, `xs[pos + 1]`) set `p.lua` and
// build an equivalent 1-based program instead; their other languages never see `p.lua`, so they keep
// their questions. Lua, like JavaScript, reads `nil` past the end of a table instead of failing.
const isLua = lang => lang === 'lua';
const nilReads = lang => isJs(lang) || isLua(lang);
const pastEndText = lang => (isLua(lang) ? 'Lua gives `nil` there instead of an error' : 'JavaScript gives `undefined` there instead of an error');

// ── running ───────────────────────────────────────────────────────────────────────────────────

// Runs a program (or one function call); never throws. ok = finished without error or timeout.
function exec(prog, test = {}) {
  try {
    const r = run(prog, { maxSteps: MAX_STEPS, ...(test.entry ? { entry: test.entry, args: test.args } : {}) });
    return { ok: !r.timedOut, output: r.output, returned: r.returned };
  } catch (e) {
    return { ok: false, output: e && Array.isArray(e.output) ? e.output : [], returned: undefined, error: true, index: /out of range/.test(String(e && e.message)) };
  }
}

// spec: { tests: [{ entry, args, expect }] }  → every call returns `expect`
//       { out: [lines], prefix }               → printed lines equal `out` (prefix: the first lines)
function meets(prog, spec) {
  if (spec.tests) return spec.tests.every(t => { const r = exec(prog, t); return r.ok && r.returned === t.expect; });
  const r = exec(prog);
  if (spec.prefix) return r.output.length >= spec.out.length && spec.out.every((s, i) => r.output[i] === s);
  return r.ok && r.output.length === spec.out.length && spec.out.every((s, i) => r.output[i] === s);
}

const toInt = val => {
  const s = typeof val === 'number' ? val : typeof val === 'string' && val.trim() !== '' ? Number(val.trim()) : NaN;
  return Number.isInteger(s) ? s : null;
};

// Program builders, keyed by template id: (params, X) → program, where X is the expression or
// statement that fills the blank (E.blank for display, a value / option when checking).
const MAKE = {};

function buildWith(m, x) {
  try { return MAKE[m.t](m.p, x); } catch { return null; }
}
function blankHits(m, spec, n) {
  let x;
  try { x = E.int(n); } catch { return false; }
  const prog = buildWith(m, x);
  return !!prog && meets(prog, spec);
}

// ── verify ────────────────────────────────────────────────────────────────────────────────────

function partOk(m, part, choices, val) {
  if (part.kind === 'blank') {
    const n = toInt(val);
    if (n === null || !blankHits(m, part.spec, n)) return false;
    if (part.smallest) {
      if (n < part.floor || n - part.floor > 5000) return false;
      for (let x = part.floor; x < n; x++) if (blankHits(m, part.spec, x)) return false;
    }
    return true;
  }
  if (part.kind === 'output') {
    const n = toInt(val);
    if (n === null) return false;
    // Expert parts name what fills the blank (`fill`: an int or an option); older parts use m.solution.
    const prog = buildWith(m, part.fill || E.int(m.solution));
    if (!prog) return false;
    const r = exec(prog);
    return r.ok && r.output[part.line] !== undefined && Number(r.output[part.line]) === n;
  }
  if (part.kind === 'choice') {
    const i = Array.isArray(choices) ? choices.indexOf(String(val)) : -1;
    if (i < 0 || !part.opts[i]) return false;
    const prog = buildWith(m, part.opts[i]);
    return !!prog && meets(prog, part.spec);
  }
  return false;
}

export function verify(question, answer) {
  const m = question && question.meta;
  if (!m || !MAKE[m.t]) return false;
  if (question.answerType === 'multi') {
    if (!answer || typeof answer !== 'object' || !Array.isArray(question.parts)) return false;
    return question.parts.every(p => m.parts[p.id] && partOk(m, m.parts[p.id], p.choices, answer[p.id]));
  }
  if (m.main && m.main.kind === 'line') { try { return lineOk(question, m, answer); } catch { return false; } }
  return partOk(m, m.main, question.choices, answer);
}

// ── building questions ────────────────────────────────────────────────────────────────────────

// Checks a number blank at generation time: the solution meets the spec and is the only value in
// [lo, hi] that does ("exact"), or the smallest from `floor` upward ("smallest").
function checkBlank(m, part, solution, lo, hi) {
  if (!blankHits(m, part.spec, solution)) throw new Error(`template ${m.t}: solution ${solution} fails`);
  if (part.smallest) {
    for (let x = part.floor; x < solution; x++) if (blankHits(m, part.spec, x)) throw new Error(`template ${m.t}: ${x} also works`);
  } else {
    for (let x = lo; x <= hi; x++) if (x !== solution && blankHits(m, part.spec, x)) throw new Error(`template ${m.t}: ${x} also works`);
  }
}

// Picks 3 distractors that fail the spec, and whose rendering differs from every other option in
// every language (decided without rng, so it is the same for every language). Returns options in
// shuffled order with the correct index.
// Meaning key of an option: comparisons written in one orientation (`c < x` is `x > c`), `not (a != b)`
// as `a == b` and `not (not a)` as `a`. `and`/`or` keep their order (short-circuiting can matter).
const CMPS = { '<': '>', '>': '<', '<=': '>=', '>=': '<=', '==': '==', '!=': '!=' };
const NEGS = { '<': '>=', '>=': '<', '>': '<=', '<=': '>', '==': '!=', '!=': '==' };
function canon(e) {
  if (Array.isArray(e)) return e.map(canon);
  if (!e || typeof e !== 'object') return e;
  if (e.k === 'not' && e.x && e.x.k === 'bin' && NEGS[e.x.op]) return canon({ ...e.x, op: NEGS[e.x.op] });
  if (e.k === 'not' && e.x && e.x.k === 'not') return canon(e.x.x);
  const o = {};
  for (const [k, v] of Object.entries(e)) o[k] = canon(v);
  if (o.k === 'bin' && CMPS[o.op] && JSON.stringify(o.a) > JSON.stringify(o.b)) return { ...o, op: CMPS[o.op], a: o.b, b: o.a };
  return o;
}
const meaningKey = o => JSON.stringify(canon(o));

function pickOptions(rng, m, correct, pool, spec, renderOpt, lang) {
  const passes = o => { const p = buildWith(m, o); return !!p && meets(p, spec); };
  if (!passes(correct)) throw new Error(`template ${m.t}: correct option fails`);
  const shuffled = rng.shuffle(pool);
  const chosen = [correct];
  const LANGS = langsFor(lang);
  const keys = LANGS.map(l => new Set([renderOpt(correct, l)]));
  const meanings = new Set([meaningKey(correct)]);
  // JavaScript reads `undefined` past the end of an array or string instead of failing, so an option
  // that only fails here by reading out of range may still give the right results there: skip it.
  const readsOut = o => {
    const p = buildWith(m, o);
    return !!p && (spec.tests ? spec.tests.some(t => exec(p, t).index) : !!exec(p).index);
  };
  for (const o of shuffled) {
    if (chosen.length === 4) break;
    if (passes(o)) continue;
    if (nilReads(lang) && readsOut(o)) continue;
    const r = LANGS.map(l => renderOpt(o, l));
    if (r.some((s, i) => keys[i].has(s))) continue;
    // Two wrong options that say the same thing (`== M` and `not (!= M)`, `x > c` and `c < x`): keep the first.
    const mk = meaningKey(o);
    if (meanings.has(mk)) continue;
    meanings.add(mk);
    r.forEach((s, i) => keys[i].add(s));
    chosen.push(o);
  }
  if (chosen.length < 4) throw new Error(`template ${m.t}: not enough distractors`);
  const opts = rng.shuffle(chosen);
  return { opts, correctIndex: opts.indexOf(correct) };
}

// A short reason why a wrong option fails: the first example it gets wrong.
function whyWrong(m, opt, spec, lang, show) {
  // C++ doesn't bounds-check std::string/vector [], so an index error there is a wrong result, not a crash.
  // JavaScript gives `undefined` for a position outside an array or string, also without an error.
  const errText = r => (lang === 'cpp' && r.index ? 'reads past the end (C++ does not check this, so the result is wrong)'
    : nilReads(lang) && r.index ? `reads past the end (${pastEndText(lang)}, so the result is wrong)` : 'causes an error');
  const prog = buildWith(m, opt);
  if (!prog) return 'does not work here';
  if (spec.tests) {
    for (const t of spec.tests) {
      const r = exec(prog, t);
      if (!r.ok) return `${errText(r)} for ${tk(show(t))}`;
      if (r.returned !== t.expect) return `gives ${tk(fmtVal(r.returned))} for ${tk(show(t))}, not ${tk(fmtVal(t.expect))}`;
    }
    return 'does not match';
  }
  const r = exec(prog);
  if (!r.ok) return errText(r);
  return `prints ${r.output.join(', ') || 'nothing'} instead`;
}
const fmtVal = v => (typeof v === 'string' ? `"${v}"` : String(v));
// Explanations are numbered steps (markdown list, one idea per step, at most 6).
const steps = (...xs) => xs.filter(Boolean).slice(0, 6).map((x, i) => `${i + 1}. ${x}`).join('\n');
// Why a wrong option fails, as a short sentence for `choiceWhy` (keyed by the stored choice string).
function whySentence(fn) {
  try {
    const w = fn();
    if (!w) return null;
    const t = w.charAt(0).toUpperCase() + w.slice(1) + '.';
    return t.length > 200 ? t.slice(0, 197) + '...' : t;
  } catch { return null; }
}
function choiceWhyFor(choices, opts, ci, why) {
  const out = {};
  opts.forEach((o, i) => { if (i === ci) return; const w = whySentence(() => why(o)); if (w) out[choices[i]] = w; });
  return out;
}

function numberQ({ m, solution, smallest = false, floor = 0, lo, hi, spec, prompt, explanation, lang, hints }) {
  const part = { kind: 'blank', spec, smallest, floor };
  checkBlank(m, part, solution, lo, hi);
  return {
    prompt, answer: solution, answerType: 'number', tolerance: 0, explanation, lang,
    meta: { t: m.t, p: m.p, solution, lang, main: part },
    ...(hints ? { hints } : {}),
  };
}

function choiceQ({ rng, m, correct, pool, spec, renderOpt, prompt, explain, lang, hints, show, why }) {
  const { opts, correctIndex } = pickOptions(rng, m, correct, pool, spec, renderOpt, lang);
  const choices = opts.map(o => tk(renderOpt(o, lang)));
  const choiceWhy = choiceWhyFor(choices, opts, correctIndex, why || (o => whyWrong(m, o, spec, lang, show)));
  return {
    prompt, answer: choices[correctIndex], answerType: 'choice', choices, explanation: explain(opts, correctIndex), lang,
    ...(Object.keys(choiceWhy).length ? { choiceWhy } : {}),
    meta: { t: m.t, p: m.p, lang, correctIndex, main: { kind: 'choice', spec, opts } },
    ...(hints ? { hints: typeof hints === 'function' ? hints(opts) : hints } : {}),
  };
}
// Does any shown option divide (/ or %)? The whole-number division note is only added when one does.
const usesDiv = e => !!e && typeof e === 'object' && ((e.k === 'bin' && (e.op === '/' || e.op === '%')) || Object.values(e).some(v => Array.isArray(v) ? v.some(usesDiv) : usesDiv(v)));
const divNoteFor = (opts, lang) => (opts.some(usesDiv) ? ` ${intDivNote(lang)}` : '');

// Two-part question: a number blank plus "what does line k print?".
function blankOutputQ({ m, solution, smallest = false, floor = 0, lo, hi, spec, outLine, outAnswer, prompt, askBlank, askOut, explanation, lang, hintBlank, hintOut }) {
  const blankPart = { kind: 'blank', spec: { ...spec, prefix: !!spec.out }, smallest, floor };
  checkBlank(m, blankPart, solution, lo, hi);
  const outPart = { kind: 'output', line: outLine };
  if (!partOk({ ...m, solution }, outPart, null, outAnswer)) throw new Error(`template ${m.t}: output part mismatch`);
  return {
    prompt, answerType: 'multi', explanation, lang,
    parts: [
      { id: 'blank', label: 'Blank', ask: askBlank, answerType: 'number', answer: solution, tolerance: 0, ...(hintBlank ? { hint: hintBlank } : {}) },
      { id: 'output', label: 'Output', ask: askOut, answerType: 'number', answer: outAnswer, tolerance: 0, ...(hintOut ? { hint: hintOut } : {}) },
    ],
    meta: { t: m.t, p: m.p, solution, lang, parts: { blank: blankPart, output: outPart } },
  };
}

// ── rendering helpers ─────────────────────────────────────────────────────────────────────────

const code = (prog, lang) => '```' + fence(lang) + '\n' + render(prog, lang).code + '\n```';
// Render with the real statement in place, then swap that one line for a blank. Keeps everything
// the statement implies (Rust `mut`, C++ list declarations) without giving the answer away.
function codeLineBlank(prog, lang, id) {
  const r = render(prog, lang);
  const n = r.lineOf.get(id);
  const lines = r.lines.slice();
  if (n) lines[n - 1] = lines[n - 1].match(/^\s*/)[0] + BLANK;
  return '```' + fence(lang) + '\n' + lines.join('\n') + '\n```';
}
const fnName = (name, lang) => ident(name, lang, 'fn');
const vn = (name, lang) => ident(name, lang);
const callText = (prog, fn, args, lang) => renderExpr(E.call(fn, args.map(a => (typeof a === 'string' ? E.str(a) : E.int(a)))), lang, { program: prog });
const intDivNote = lang => (isJs(lang)
  ? `In JavaScript ${tk('/')} gives a decimal, so ${tk('Math.floor(a / b)')} is used for whole-number division: it drops the remainder. ${tk('%')} gives the remainder.`
  : isLua(lang) ? `In Lua ${tk('/')} always gives a decimal, so ${tk('//')} is used for whole-number division: it drops the remainder. ${tk('%')} gives the remainder.`
  : `${tk(langNotes(lang).intDiv)} between whole numbers is whole-number division: it drops the remainder. ${tk('%')} gives the remainder.`);
// "a / b" as whole-number division in this language's words (JavaScript wraps it in Math.floor).
const divText = (a, b, lang) => (isJs(lang) ? `Math.floor(${a} / ${b})` : `${a} ${langNotes(lang).intDiv} ${b}`);
const prints = out => (out.length === 1 ? `prints ${tk(out[0])}` : `prints ${out.map(tk).join(', then ')}`);

// ── word lists (all pass codelang's name rules and are safe in every language) ─────────────────

const PAIRS = [['apples', 'pears'], ['coins', 'gems'], ['width', 'depth'], ['score', 'extra'], ['red', 'blue'],
  ['left', 'right'], ['cats', 'dogs'], ['wins', 'losses'], ['first', 'second'], ['price', 'tax'], ['hours', 'rate']];
const RESULTS = ['result', 'total', 'answer', 'value', 'outcome'];
const LISTS = ['nums', 'scores', 'prices', 'ages', 'points', 'marks', 'values'];
const COUNTERS = ['count', 'total', 'tally', 'steps'];
const THEMES = [
  { par: 'age', yes: 'adult', no: 'child', lo: 12, hi: 30 },
  { par: 'temp', yes: 'hot', no: 'cold', lo: 15, hi: 35 },
  { par: 'score', yes: 'pass', no: 'fail', lo: 30, hi: 80 },
  { par: 'speed', yes: 'fast', no: 'slow', lo: 20, hi: 90 },
  { par: 'n', yes: 'big', no: 'small', lo: 5, hi: 60 },
  { par: 'height', yes: 'tall', no: 'short', lo: 100, hi: 190 },
  { par: 'level', yes: 'expert', no: 'novice', lo: 3, hi: 20 },
];
const CLASSIFY = ['classify', 'label_for', 'rate', 'sort_into', 'describe', 'grade'];

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Expressions
// ═════════════════════════════════════════════════════════════════════════════════════════════

// a = A; b = ___; r = a OP b; print(r)
MAKE.exprBlank = (p, X) => program([], [
  S.decl(p.a, p.A), S.decl(p.b, X, 'int'),
  S.decl(p.r, E.bin(p.op, V(p.a), V(p.b))), S.print(V(p.r)),
]);
function exprBlankEasy(rng, lang) {
  const [a, b] = rng.pick(PAIRS), r = rng.pick(RESULTS), op = rng.pick(['+', '-', '*']);
  const ans = op === '*' ? rng.int(2, 12) : rng.int(2, 25);
  const A = op === '-' ? ans + rng.int(1, 40) : op === '*' ? rng.int(2, 12) : rng.int(2, 40);
  const out = op === '+' ? A + ans : op === '-' ? A - ans : A * ans;
  const p = { a, b, r, A, op };
  const m = { t: 'exprBlank', p };
  return numberQ({ m, solution: ans, lo: -60, hi: 200, spec: { out: [String(out)] }, lang,
    prompt: `Fill in the blank ${tk(BLANK)} with a whole number so that this program prints ${tk(out)}.\n\n${code(MAKE.exprBlank(p, bl()), lang)}`,
    explanation: steps(
      `Trace the program: ${tk(vn(a, lang))} is ${A}, ${tk(vn(b, lang))} is the blank, and ${tk(vn(r, lang))} is ${tk(`${vn(a, lang)} ${op} ${vn(b, lang)}`)}, which is printed.`,
      `So ${A} ${op === '*' ? '×' : op === '-' ? '−' : '+'} ${tk(BLANK)} = ${out}.`,
      op === '+' ? `Undo the addition: ${out} − ${A} = ${ans}.` : op === '-' ? `Undo the subtraction: ${A} − ${out} = ${ans}.` : `Undo the multiplication: ${out} ÷ ${A} = ${ans}.`,
      `Check: ${A} ${op === '*' ? '×' : op === '-' ? '−' : '+'} ${ans} = ${out}. The blank is **${ans}**.`),
    hints: [
      `The blank is the value of ${tk(vn(b, lang))}. The program prints ${tk(vn(r, lang))}, which is ${tk(`${vn(a, lang)} ${op} ${vn(b, lang)}`)}, and ${tk(vn(a, lang))} is ${A}.`,
      `So ${A} ${op === '*' ? '×' : op === '-' ? '−' : '+'} ${tk(BLANK)} = ${out}. ` +
        (op === '+' ? `Which number added to ${A} gives ${out}? Undo the addition: ${out} − ${A}.`
          : op === '-' ? `What do you take away from ${A} to land on ${out}? Work out ${A} − ${out}.`
            : `What do you multiply ${A} by to get ${out}? Work out ${out} ÷ ${A}.`),
    ] });
}

// Two operators: precedence matters. Shapes: a + b * X, (a + X) * b, a * X - b
MAKE.exprPrec = (p, X) => {
  const a = V(p.a), b = V(p.b);
  const e = p.shape === 0 ? E.bin('+', a, E.bin('*', b, X)) : p.shape === 1 ? E.bin('*', E.bin('+', a, X), b) : E.bin('-', E.bin('*', a, X), b);
  return program([], [S.decl(p.a, p.A), S.decl(p.b, p.B), S.print(e)]);
};
function exprPrec(rng, lang) {
  const [a, b] = rng.pick(PAIRS), shape = rng.int(0, 2);
  const A = rng.int(2, 12), B = rng.int(2, 9), ans = rng.int(2, 12);
  const out = shape === 0 ? A + B * ans : shape === 1 ? (A + ans) * B : A * ans - B;
  const p = { a, b, A, B, shape };
  const m = { t: 'exprPrec', p };
  const line = renderExpr(MAKE.exprPrec(p, E.int(ans)).main[2].value, lang, { program: MAKE.exprPrec(p, E.int(ans)) });
  const rule = shape === 1 ? 'The brackets are worked out first' : 'Multiplication happens before addition and subtraction';
  return numberQ({ m, solution: ans, lo: -60, hi: 200, spec: { out: [String(out)] }, lang,
    prompt: `Fill in the blank ${tk(BLANK)} with a whole number so that this program prints ${tk(out)}.\n\n${code(MAKE.exprPrec(p, bl()), lang)}`,
    explanation: steps(
      `${rule}.`,
      shape === 0 ? `With ${tk(vn(a, lang))} = ${A} and ${tk(vn(b, lang))} = ${B}: ${A} + ${B} × ${tk(BLANK)} = ${out}.`
        : shape === 1 ? `With ${tk(vn(a, lang))} = ${A} and ${tk(vn(b, lang))} = ${B}: (${A} + ${tk(BLANK)}) × ${B} = ${out}.`
          : `With ${tk(vn(a, lang))} = ${A} and ${tk(vn(b, lang))} = ${B}: ${A} × ${tk(BLANK)} − ${B} = ${out}.`,
      shape === 0 ? `Take ${A} away first: ${out} − ${A} = ${out - A}, so ${B} × ${tk(BLANK)} = ${out - A}.`
        : shape === 1 ? `Undo the × ${B} first: ${out} ÷ ${B} = ${out / B}, so ${A} + ${tk(BLANK)} = ${out / B}.`
          : `Add ${B} back first: ${out} + ${B} = ${out + B}, so ${A} × ${tk(BLANK)} = ${out + B}.`,
      shape === 0 ? `Divide by ${B}: ${out - A} ÷ ${B} = ${ans}.` : shape === 1 ? `Take away ${A}: ${out / B} − ${A} = ${ans}.` : `Divide by ${A}: ${out + B} ÷ ${A} = ${ans}.`,
      `Check: ${tk(line)} gives ${out}. The blank is **${ans}**.`),
    hints: [
      `Put in the values: ${tk(vn(a, lang))} = ${A} and ${tk(vn(b, lang))} = ${B}. ${rule}.`,
      shape === 0 ? `${A} + ${B} × ${tk(BLANK)} = ${out}. Take ${A} off first: ${B} × ${tk(BLANK)} must be ${out - A}. Then divide by ${B}.`
        : shape === 1 ? `(${A} + ${tk(BLANK)}) × ${B} = ${out}. Undo the × ${B} first: ${A} + ${tk(BLANK)} must be ${out / B}. Then take ${A} away.`
          : `${A} × ${tk(BLANK)} − ${B} = ${out}. Add ${B} back first: ${A} × ${tk(BLANK)} must be ${out + B}. Then divide by ${A}.`,
    ] });
}

// print((X) / d) or print(a + X / d): smallest value
MAKE.exprDiv = (p, X) => program([], [
  S.decl(p.d, p.D),
  S.print(p.shape === 0 ? E.bin('/', X, V(p.d)) : E.bin('+', V(p.a), E.bin('/', X, V(p.d)))),
]);
// Shape 1 also declares `a` in front.
MAKE.exprDivA = (p, X) => { const base = MAKE.exprDiv(p, X); return p.shape === 1 ? program([], [S.decl(p.a, p.A), ...base.main]) : base; };
function exprDiv(rng, lang) {
  const shape = rng.int(0, 1), [a, d] = rng.pick([['base', 'parts'], ['start', 'groups'], ['offset', 'teams'], ['bonus', 'boxes']]);
  const D = rng.int(2, 9), q = rng.int(2, 12), A = rng.int(1, 20);
  const ans = q * D, out = shape === 0 ? q : A + q;
  const p = { a, d, D, A, shape };
  const make = MAKE.exprDivA;
  const m = { t: 'exprDivA', p };
  return numberQ({ m, solution: ans, smallest: true, floor: 0, spec: { out: [String(out)] }, lang,
    prompt: `What is the **smallest** whole number (0 or more) that can fill the blank ${tk(BLANK)} so that this program prints ${tk(out)}?\n\n${code(make(p, bl()), lang)}`,
    explanation: steps(
      intDivNote(lang),
      shape === 0 ? `${tk(vn(d, lang))} is ${D}, and the program prints ${tk(divText(BLANK, vn(d, lang), lang))}, so that must be ${q}.`
        : `${tk(vn(a, lang))} is ${A}, so ${tk(divText(BLANK, vn(d, lang), lang))} must be ${out} − ${A} = ${q}, with ${tk(vn(d, lang))} = ${D}.`,
      `Every number from ${q} × ${D} = ${ans} up to ${ans + D - 1} gives ${q} when divided by ${D}.`,
      `The smallest is ${q} × ${D} = **${ans}** (check: ${ans} ÷ ${D} = ${q}, and ${ans - 1} would give ${q - 1}).`),
    hints: [
      intDivNote(lang),
      shape === 0 ? `The program prints ${tk(divText(BLANK, vn(d, lang), lang))} with ${tk(vn(d, lang))} = ${D}, so ${tk(BLANK)} divided by ${D}, rounded down, must be ${q}.`
        : `${tk(vn(a, lang))} is ${A}, so ${tk(divText(BLANK, vn(d, lang), lang))} must be ${out} − ${A} = ${q}, with ${tk(vn(d, lang))} = ${D}.`,
      `Several numbers give ${q} when divided by ${D} and rounded down. You want the lowest one: the first number that ${D} goes into exactly ${q} times.`,
    ] });
}

// x = A; y = B; print(___)  → choose the operator
MAKE.exprOp = (p, X) => program([], [S.decl(p.x, p.A), S.decl(p.y, p.B), S.print(X)]);
function exprOpChoice(rng, lang, difficulty) {
  const [x, y] = rng.pick(PAIRS);
  const A = rng.int(11, 40), B = rng.int(3, 9);
  const ops = ['+', '-', '*', '/', '%'];
  const op = difficulty === 'easy' ? rng.pick(['+', '-', '*']) : rng.pick(['/', '%']);
  const val = { '+': A + B, '-': A - B, '*': A * B, '/': Math.floor(A / B), '%': A % B }[op];
  const p = { x, y, A, B };
  const m = { t: 'exprOp', p };
  const mk = o => E.bin(o, V(x), V(y));
  const prog = MAKE.exprOp(p, bl());
  const renderOpt = (o, l) => renderExpr(o, l, { program: prog });
  return choiceQ({ rng, m, lang, correct: mk(op), pool: ops.filter(o => o !== op).map(mk), spec: { out: [String(val)] }, renderOpt,
    prompt: `Which expression fills the blank ${tk(BLANK)} so that this program prints ${tk(val)}?\n\n${code(prog, lang)}`,
    explain: (opts, ci) => steps(
      `Put ${tk(vn(x, lang))} = ${A} and ${tk(vn(y, lang))} = ${B} into each option and compare with ${val}.`,
      op === '/' || op === '%' ? `${intDivNote(lang)} ${A} = ${B} × ${Math.floor(A / B)} + ${A % B}, so the whole-number quotient is ${Math.floor(A / B)} and the remainder is ${A % B}.` : null,
      `${tk(renderOpt(opts[ci], lang))} gives ${val}, which is what the program must print.`,
      `The other options fail: ` + opts.filter((_, i) => i !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, { out: [String(val)] }, lang)}.`).join(' ')),
    hints: [
      `Put the values into each option: ${tk(vn(x, lang))} is ${A} and ${tk(vn(y, lang))} is ${B}. Only one option gives ${val}.`,
      difficulty === 'easy' ? 'Work out each one in turn: add, subtract, multiply… and compare with the number the program should print.'
        : `${intDivNote(lang)} Work out both for ${A} and ${B}: how many whole times does ${B} go into ${A}, and what is left over?`,
    ] });
}

// x = A; y = B; print(___) → which two-operator expression (Medium): whole-number division or a
// remainder combined with + or * and a literal K, with or without brackets. The options use the same values in
// different orders, so the learner has to apply precedence and `/` vs `%` (Easy picks one operator).
function exprOpMix(rng, lang) {
  const [x, y] = rng.pick(PAIRS);
  const A = rng.int(11, 40), B = rng.int(3, 9), K = rng.int(2, 5);
  const [vx, vy, k] = [V(x), V(y), E.int(K)];
  const shapes = [
    E.bin('+', E.bin('/', vx, vy), k), E.bin('+', E.bin('%', vx, vy), k), E.bin('/', vx, E.bin('+', vy, k)),
    E.bin('%', vx, E.bin('+', vy, k)), E.bin('/', E.bin('+', vx, k), vy), E.bin('%', E.bin('+', vx, k), vy),
    E.bin('*', E.bin('/', vx, vy), k), E.bin('*', E.bin('%', vx, vy), k),
  ];
  const js = [Math.floor(A / B) + K, (A % B) + K, Math.floor(A / (B + K)), A % (B + K), Math.floor((A + K) / B), (A + K) % B, Math.floor(A / B) * K, (A % B) * K];
  const c = rng.int(0, shapes.length - 1);
  const p = { x, y, A, B };
  const m = { t: 'exprOp', p };
  const prog = MAKE.exprOp(p, bl());
  const renderOpt = (o, l) => renderExpr(o, l, { program: prog });
  const spec = { out: [String(js[c])] };
  return choiceQ({ rng, m, lang, correct: shapes[c], pool: shapes.filter((_, i) => i !== c), spec, renderOpt,
    prompt: `Every option below uses ${tk(vn(x, lang))}, ${tk(vn(y, lang))} and ${K} with two operators. Which one fills the blank ${tk(BLANK)} so that this program prints ${tk(js[c])}?\n\n${code(prog, lang)}`,
    explain: (opts, ci) => steps(
      `Order of work: brackets first, then ${tk('*')}, ${tk(langNotes(lang).intDiv)} and ${tk('%')}, then ${tk('+')} and ${tk('-')}.`,
      intDivNote(lang),
      `With ${tk(vn(x, lang))} = ${A} and ${tk(vn(y, lang))} = ${B}, ${tk(renderOpt(opts[ci], lang))} gives ${js[c]}, the number the program must print.`,
      `The others work out differently (same values, different order of operations): ` + opts.filter((_, i) => i !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, spec, lang)}.`).join(' ')),
    hints: [
      `Put the values into each option: ${tk(vn(x, lang))} is ${A} and ${tk(vn(y, lang))} is ${B}. Only one option gives ${js[c]}.`,
      `Order matters: brackets first, then ${tk('*')}, ${tk(langNotes(lang).intDiv)} and ${tk('%')}, then ${tk('+')} and ${tk('-')}. ${intDivNote(lang)}`,
    ] });
}

// a, b, c; print(___) → which compound expression (precedence)
MAKE.exprCompound = (p, X) => program([], [S.decl(p.a, p.A), S.decl(p.b, p.B), S.decl(p.c, p.C), S.print(X)]);
function exprCompound(rng, lang) {
  const [a, b, c] = rng.pick([['a', 'b', 'c'], ['x', 'y', 'z'], ['red', 'green', 'blue'], ['cats', 'dogs', 'birds'], ['low', 'mid', 'top']]);
  const A = rng.int(2, 12), B = rng.int(2, 12), C = rng.int(2, 7);
  const [va, vb, vc] = [V(a), V(b), V(c)];
  const shapes = [
    E.bin('+', va, E.bin('*', vb, vc)), E.bin('*', E.bin('+', va, vb), vc), E.bin('+', E.bin('*', va, vb), vc),
    E.bin('*', va, E.bin('+', vb, vc)), E.bin('/', E.bin('+', va, vb), vc), E.bin('+', va, E.bin('/', vb, vc)),
    E.bin('%', E.bin('+', va, vb), vc), E.bin('+', va, E.bin('%', vb, vc)), E.bin('-', E.bin('*', va, vc), vb),
  ];
  const js = [A + B * C, (A + B) * C, A * B + C, A * (B + C), Math.floor((A + B) / C), A + Math.floor(B / C), (A + B) % C, A + (B % C), A * C - B];
  const k = rng.int(0, shapes.length - 1);
  const p = { a, b, c, A, B, C };
  const m = { t: 'exprCompound', p };
  const prog = MAKE.exprCompound(p, bl());
  const renderOpt = (o, l) => renderExpr(o, l, { program: prog });
  const spec = { out: [String(js[k])] };
  return choiceQ({ rng, m, lang, correct: shapes[k], pool: shapes.filter((_, i) => i !== k), spec, renderOpt,
    prompt: `Which expression fills the blank ${tk(BLANK)} so that this program prints ${tk(js[k])}?\n\n${code(prog, lang)}`,
    explain: (opts, ci) => steps(
      `Order of work: brackets first, then ${tk('*')}, ${tk(langNotes(lang).intDiv)} and ${tk('%')}, then ${tk('+')} and ${tk('-')}, left to right.`,
      divNoteFor(opts, lang).trim() || null,
      `With ${tk(vn(a, lang))} = ${A}, ${tk(vn(b, lang))} = ${B} and ${tk(vn(c, lang))} = ${C}, ${tk(renderOpt(opts[ci], lang))} gives ${js[k]}, the number the program must print.`,
      `The others give other values: ` + opts.filter((_, i) => i !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, spec, lang)}.`).join(' ')),
    hints: opts => [
      `Put the values into each option: ${tk(vn(a, lang))} = ${A}, ${tk(vn(b, lang))} = ${B}, ${tk(vn(c, lang))} = ${C}. Only one gives ${js[k]}.`,
      `Order matters: brackets first, then ${tk('*')}, ${tk(langNotes(lang).intDiv)} and ${tk('%')}, then ${tk('+')} and ${tk('-')}.${divNoteFor(opts, lang)}`,
    ] });
}

// Two-part: total = A; total += ___; print(total); <update>; print(total)
MAKE.exprMulti = (p, X) => {
  const t = p.t, upd = p.upd === 0 ? S.assign(t, E.bin('%', E.bin('*', V(t), p.K), p.M))
    : p.upd === 1 ? S.augAssign(t, '/', p.K) : S.assign(t, E.bin('+', E.bin('%', V(t), p.M), p.K));
  return program([], [S.decl(t, p.A), S.augAssign(t, p.sign, X), S.print(V(t)), { ...upd, id: 'upd' }, S.print(V(t))]);
};
function exprMulti(rng, lang) {
  const t = rng.pick(['total', 'score', 'coins', 'points', 'level']), sign = rng.pick(['+', '-']), upd = rng.int(0, 2);
  const ans = rng.int(3, 30), A = sign === '-' ? ans + rng.int(5, 40) : rng.int(5, 40);
  const K = upd === 1 ? rng.int(2, 6) : rng.int(2, 9), M = rng.int(5, 12);
  const t1 = sign === '+' ? A + ans : A - ans;
  const t2 = upd === 0 ? (t1 * K) % M : upd === 1 ? Math.floor(t1 / K) : (t1 % M) + K;
  const p = { t, sign, upd, A, K, M };
  const m = { t: 'exprMulti', p };
  const prog = MAKE.exprMulti(p, bl());
  const updLine = lineAt(render(prog, lang), 'upd');
  return blankOutputQ({ m, solution: ans, lo: -80, hi: 200, spec: { out: [String(t1)] }, outLine: 1, outAnswer: t2, lang,
    prompt: `The first line this program prints is ${tk(t1)}.\n\n${code(prog, lang)}`,
    askBlank: `Which whole number fills the blank ${tk(BLANK)}?`,
    askOut: 'What does the second line print?',
    explanation: steps(
      `${tk(vn(t, lang))} starts at ${A}, and the blank is ${sign === '+' ? 'added to' : 'taken away from'} it before the first print.`,
      sign === '+' ? `${A} + ${tk(BLANK)} = ${t1}, so the blank is ${t1} − ${A} = **${ans}**.` : `${A} − ${tk(BLANK)} = ${t1}, so the blank is ${A} − ${t1} = **${ans}**.`,
      `The first line is ${t1}. Now ${tk(updLine)} runs on ${t1}.`,
      upd === 0 ? `Multiply by ${K}: ${t1} × ${K} = ${t1 * K}, then the remainder after dividing by ${M} is ${t2}.`
        : upd === 1 ? `Divide by ${K} and drop the remainder: ${t1} ÷ ${K} = ${t2}.`
          : `The remainder after dividing ${t1} by ${M} is ${t1 % M}, and adding ${K} gives ${t2}.`,
      `The second line prints **${t2}**. ${intDivNote(lang)}`),
    hintBlank: `${tk(vn(t, lang))} starts at ${A}, and the blank is ${sign === '+' ? 'added to' : 'taken away from'} it before the first print. ` +
      `So ${A} ${sign === '+' ? '+' : '−'} ${tk(BLANK)} = ${t1}: ${sign === '+' ? `work out ${t1} − ${A}` : `work out ${A} − ${t1}`}.`,
    hintOut: `Start from ${t1} (the first line) and apply ${tk(updLine)}: ` +
      (upd === 0 ? `multiply by ${K}, then take the remainder after dividing by ${M}.`
        : upd === 1 ? `divide by ${K} and drop the remainder.`
          : `take the remainder after dividing by ${M}, then add ${K}.`) + ` ${intDivNote(lang)}` });
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Conditionals
// ═════════════════════════════════════════════════════════════════════════════════════════════

const CMP_WORDS = { '>=': 'at least', '>': 'more than', '<=': 'at most', '<': 'less than', '==': 'exactly' };
const cmpJs = (op, a, b) => ({ '>=': a >= b, '>': a > b, '<=': a <= b, '<': a < b, '==': a === b, '!=': a !== b }[op]);

// def f(par): if ___: return A; return B
MAKE.condStr = (p, X) => program([S.fn(p.fn, [p.par], [
  S.if(X, [S.return(E.str(p.yes))]), S.return(E.str(p.no)),
], 'str')], []);
const showCall = (prog, fn, lang) => t => callText(prog, fn, t.args, lang);
const examplesText = (prog, fn, tests, lang) => tests.map(t => `${tk(callText(prog, fn, t.args, lang))} → ${tk(fmtVal(t.expect))}`).join(', ');

function condCmpChoice(rng, lang) {
  const th = rng.pick(THEMES), fn = rng.pick(CLASSIFY), op = rng.pick(['>=', '>', '<=', '<', '==']);
  const K = rng.int(th.lo, th.hi);
  const up = op === '>=' || op === '>' || op === '==';
  const yes = up ? th.yes : th.no, no = up ? th.no : th.yes;
  const p = { fn, par: th.par, yes, no };
  const m = { t: 'condStr', p };
  const prog = MAKE.condStr(p, bl());
  const tests = [K - 1, K, K + 1].map(n => ({ entry: fn, args: [n], expect: cmpJs(op, n, K) ? yes : no }));
  const mk = o => E.bin(o, V(th.par), K);
  const renderOpt = (o, l) => renderExpr(o, l, { program: prog, fn });
  const P = tk(vn(th.par, lang));
  return choiceQ({ rng, m, lang, correct: mk(op), pool: ['>=', '>', '<=', '<', '==', '!='].filter(o => o !== op).map(mk), spec: { tests }, renderOpt,
    prompt: `${tk(fnName(fn, lang))} should return ${tk(`"${yes}"`)} when ${P} is ${CMP_WORDS[op]} ${K}, and ${tk(`"${no}"`)} otherwise. ` +
      `For example: ${examplesText(prog, fn, tests, lang)}. Which condition fills the blank ${tk(BLANK)}?\n\n${code(prog, lang)}`,
    show: showCall(prog, fn, lang),
    explain: (opts, ci) => steps(
      `The condition must be true exactly when ${P} is ${CMP_WORDS[op]} ${K}.`,
      `The deciding case is ${P} = ${K} itself: the examples say it returns ${tk(`"${tests[1].expect}"`)}, so the comparison must ${cmpJs(op, K, K) ? 'include' : 'leave out'} ${K}.`,
      `${K - 1} → ${tk(`"${tests[0].expect}"`)}, ${K} → ${tk(`"${tests[1].expect}"`)}, ${K + 1} → ${tk(`"${tests[2].expect}"`)}: ${tk(renderOpt(opts[ci], lang))} gives exactly these.`,
      `The others get an example wrong: ` + opts.filter((_, i) => i !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, { tests }, lang, showCall(prog, fn, lang))}.`).join(' ')),
    hints: [
      `The condition must be true exactly when the function should return ${tk(`"${yes}"`)}. Test each option with the three examples: ${P} = ${K - 1}, ${K} and ${K + 1}.`,
      `The deciding case is ${P} = ${K} itself: the examples say it returns ${tk(`"${tests[1].expect}"`)}. ${tk('>=')} and ${tk('<=')} include the number; ${tk('>')} and ${tk('<')} do not.`,
    ] });
}

// def f(par): if par OP ___: return A; return B   → threshold number
MAKE.condThresh = (p, X) => program([S.fn(p.fn, [p.par], [
  S.if(E.bin(p.op, V(p.par), X), [S.return(E.str(p.yes))]), S.return(E.str(p.no)),
], 'str')], []);
function condThreshold(rng, lang, difficulty) {
  const th = rng.pick(THEMES), fn = rng.pick(CLASSIFY);
  const up = difficulty === 'easy' ? true : rng.next() < 0.5;
  const op = up ? rng.pick(['>=', '>']) : rng.pick(['<=', '<']);
  const word = up ? rng.pick(['>=', '>']) : rng.pick(['<=', '<']);
  const K = rng.int(th.lo, th.hi);
  const yes = up ? th.yes : th.no, no = up ? th.no : th.yes;
  // yes ⇔ par `word` K. The code compares par `op` t.
  const edge = word === '>=' ? K : word === '>' ? K + 1 : word === '<=' ? K : K - 1; // smallest/largest "yes" value
  const ans = op === '>=' || op === '<=' ? edge : op === '>' ? edge - 1 : edge + 1;
  const p = { fn, par: th.par, op, yes, no };
  const m = { t: 'condThresh', p };
  const prog = MAKE.condThresh(p, bl());
  const tests = [K - 2, K - 1, K, K + 1, K + 2].map(n => ({ entry: fn, args: [n], expect: cmpJs(word, n, K) ? yes : no }));
  const P = tk(vn(th.par, lang));
  const line = renderExpr(E.bin(op, V(th.par), ans), lang, { program: prog, fn });
  return numberQ({ m, solution: ans, lo: K - 30, hi: K + 30, spec: { tests }, lang,
    prompt: `${tk(fnName(fn, lang))} should return ${tk(`"${yes}"`)} when ${P} is ${CMP_WORDS[word]} ${K}, and ${tk(`"${no}"`)} otherwise. Which whole number fills the blank ${tk(BLANK)}?\n\n${code(prog, lang)}`,
    explanation: steps(
      `"${CMP_WORDS[word]} ${K}" means the ${up ? 'first' : 'last'} ${tk(`"${yes}"`)} value of ${P} is ${edge}.`,
      `The code tests ${tk(renderExpr(E.bin(op, V(th.par), bl()), lang, { program: prog, fn }))}, which must be true for ${edge} and false for the value just ${up ? 'below' : 'above'} it.`,
      op.length === 2 ? `${tk(op)} includes the number in the blank, so the blank is ${edge} itself.`
        : `${tk(op)} does not include the number in the blank, so the blank is one step ${up ? 'below' : 'above'} ${edge}: ${ans}.`,
      `Check: ${tk(line)} is true for exactly the values that should return ${tk(`"${yes}"`)}. The blank is **${ans}**.`,
      `Watch the difference between ${tk(op.length === 2 ? op : op + '=')} (includes the number) and ${tk(op[0])} (does not).`),
    hints: [
      `"${CMP_WORDS[word]} ${K}" decides which values of ${P} return ${tk(`"${yes}"`)}. Check ${K} itself, then the numbers just below and just above it.`,
      `Find the ${up ? 'first (smallest)' : 'last (largest)'} value of ${P} that should return ${tk(`"${yes}"`)}.`,
      `The code tests ${tk(renderExpr(E.bin(op, V(th.par), bl()), lang, { program: prog, fn }))}. ${op.length === 2 ? `${tk(op)} includes the number in the blank, so the blank is that value itself.` : `${tk(op)} does not include the number in the blank, so the blank must be one step ${up ? 'below' : 'above'} that value.`}`,
    ] });
}

function condRangeChoice(rng, lang) {
  const th = rng.pick(THEMES), fn = rng.pick(CLASSIFY), inside = rng.next() < 0.5;
  const L = rng.int(th.lo, th.hi), H = L + rng.int(3, 15);
  const P = V(th.par), ge = (o, k) => E.bin(o, P, k);
  const yes = th.yes, no = th.no;
  const correct = inside ? E.and(ge('>=', L), ge('<=', H)) : E.or(ge('<', L), ge('>', H));
  const pool = inside
    ? [E.and(ge('>', L), ge('<=', H)), E.and(ge('>=', L), ge('<', H)), E.or(ge('>=', L), ge('<=', H)), E.and(ge('>', L), ge('<', H)), E.and(ge('<=', L), ge('>=', H)), E.or(ge('<', L), ge('>', H))]
    : [E.and(ge('<', L), ge('>', H)), E.or(ge('<=', L), ge('>', H)), E.or(ge('<', L), ge('>=', H)), E.or(ge('>', L), ge('<', H)), E.and(ge('>=', L), ge('<=', H))];
  const p = { fn, par: th.par, yes, no };
  const m = { t: 'condStr', p };
  const prog = MAKE.condStr(p, bl());
  const tests = [L - 1, L, H, H + 1].map(n => ({ entry: fn, args: [n], expect: (n >= L && n <= H) === inside ? yes : no }));
  const renderOpt = (o, l) => renderExpr(o, l, { program: prog, fn });
  const Pn = tk(vn(th.par, lang)), notes = langNotes(lang);
  const want = inside ? `from ${L} to ${H} (both included)` : `below ${L} or above ${H}`;
  return choiceQ({ rng, m, lang, correct, pool, spec: { tests }, renderOpt,
    prompt: `${tk(fnName(fn, lang))} should return ${tk(`"${yes}"`)} when ${Pn} is ${want}, and ${tk(`"${no}"`)} otherwise. ` +
      `For example: ${examplesText(prog, fn, tests, lang)}. Which condition fills the blank ${tk(BLANK)}?\n\n${code(prog, lang)}`,
    show: showCall(prog, fn, lang),
    explain: (opts, ci) => steps(
      `${tk(`"${yes}"`)} is returned when ${Pn} is ${want}.`,
      inside ? `Both checks must hold (not below ${L} and not above ${H}), so join them with ${tk(notes.and)}.` : `Either check is enough (below ${L}, or above ${H}), so join them with ${tk(notes.or)}.`,
      `Check the edges: ${tests.map(t => `${Pn} = ${t.args[0]} → ${tk(`"${t.expect}"`)}`).join(', ')}. ${tk(renderOpt(opts[ci], lang))} gives all four.`,
      `The others get an edge wrong: ` + opts.filter((_, i) => i !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, { tests }, lang, showCall(prog, fn, lang))}.`).join(' ')),
    hints: [
      `Decide how the two checks combine. ${tk(notes.and)} needs both to be true (inside a range); ${tk(notes.or)} needs only one (outside it).`,
      `Then check the edges, where most options go wrong: ${Pn} = ${L - 1}, ${L}, ${H} and ${H + 1} should give ${tests.map(t => tk(`"${t.expect}"`)).join(', ')}.`,
    ] });
}

function condDivChoice(rng, lang) {
  const fn = rng.pick(['classify', 'label_for', 'sort_into', 'check_num']), par = rng.pick(['n', 'num', 'count', 'amount']);
  const k = rng.int(2, 7);
  const [yes, no] = k === 2 ? ['even', 'odd'] : rng.pick([['yes', 'no'], ['fits', 'left over'], ['match', 'miss']]);
  const P = V(par);
  const correct = E.bin('==', E.bin('%', P, k), 0);
  const pool = [E.bin('==', E.bin('%', P, k), 1), E.bin('==', E.bin('/', P, k), 0), E.bin('==', E.bin('%', k, P), 0),
    E.bin('!=', E.bin('%', P, k), 0), E.bin('==', E.bin('/', P, k), 1), E.bin('>', E.bin('%', P, k), 0)];
  const p = { fn, par, yes, no };
  const m = { t: 'condStr', p };
  const prog = MAKE.condStr(p, bl());
  const xs = [...new Set([k, 2 * k, 2 * k + 1, k + 1, rng.int(3, 6) * k])].slice(0, 4).sort((a, b) => a - b);
  const tests = xs.map(n => ({ entry: fn, args: [n], expect: n % k === 0 ? yes : no }));
  const renderOpt = (o, l) => renderExpr(o, l, { program: prog, fn });
  const spec = k === 2 ? 'an even number' : `a multiple of ${k}`;
  return choiceQ({ rng, m, lang, correct, pool, spec: { tests }, renderOpt,
    prompt: `${tk(fnName(fn, lang))} should return ${tk(`"${yes}"`)} when ${tk(vn(par, lang))} is ${spec}, and ${tk(`"${no}"`)} otherwise. ` +
      `For example: ${examplesText(prog, fn, tests, lang)}. Which condition fills the blank ${tk(BLANK)}?\n\n${code(prog, lang)}`,
    show: showCall(prog, fn, lang),
    explain: (opts, ci) => steps(
      `A number is ${spec} when dividing it by ${k} leaves remainder 0. ${intDivNote(lang)}`,
      `Remainders by ${k}: ${xs.map(n => `${n} % ${k} = ${n % k}`).join(', ')}.`,
      `So the check is "remainder equals 0": ${tk(renderOpt(opts[ci], lang))}.`,
      `The others get an example wrong: ` + opts.filter((_, i) => i !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, { tests }, lang, showCall(prog, fn, lang))}.`).join(' ')),
    hints: [
      `A number is ${spec} when ${k} goes into it exactly, with nothing left over. ${intDivNote(lang)}`,
      `Test each option on the examples, e.g. ${tk(vn(par, lang))} = ${xs[0]} should give ${tk(`"${tests[0].expect}"`)} and ${tk(vn(par, lang))} = ${xs[xs.length - 1]} should give ${tk(`"${tests[tests.length - 1].expect}"`)}.`,
    ] });
}

function condHardChoice(rng, lang) {
  const th = rng.pick(THEMES), fn = rng.pick(CLASSIFY), kind = rng.int(0, 1);
  const L = rng.int(th.lo, th.hi), H = L + rng.int(4, 15), M = rng.int(L + 1, H - 1);
  const P = V(th.par), c = (o, k) => E.bin(o, P, k);
  let correct, pool, tests, want;
  const yes = th.yes, no = th.no;
  if (kind === 0) {
    correct = E.or(c('<', L), c('>=', H));
    pool = [E.and(c('<', L), c('>=', H)), E.or(c('<=', L), c('>=', H)), E.or(c('<', L), c('>', H)), E.or(c('>', L), c('<', H)),
      E.or(E.not(c('<', L)), c('>=', H)), E.and(c('>=', L), c('<', H))];
    tests = [L - 1, L, H - 1, H].map(n => ({ entry: fn, args: [n], expect: n < L || n >= H ? yes : no }));
    want = `less than ${L}, or ${H} or more`;
  } else {
    correct = E.and(c('>=', L), c('<=', H), c('!=', M));
    pool = [E.or(E.and(c('>=', L), c('<=', H)), c('!=', M)), E.and(c('>=', L), E.or(c('<=', H), c('!=', M))),
      E.and(c('>', L), c('<', H), c('!=', M)), E.and(c('>=', L), c('<=', H), c('==', M)), E.or(c('>=', L), E.and(c('<=', H), c('!=', M))),
      E.and(c('>=', L), c('<=', H), E.not(c('!=', M)))];
    tests = [L - 1, L, M, H, H + 1].map(n => ({ entry: fn, args: [n], expect: n >= L && n <= H && n !== M ? yes : no }));
    want = `from ${L} to ${H} (both included), except exactly ${M}`;
  }
  const p = { fn, par: th.par, yes, no };
  const m = { t: 'condStr', p };
  const prog = MAKE.condStr(p, bl());
  const renderOpt = (o, l) => renderExpr(o, l, { program: prog, fn });
  const notes = langNotes(lang);
  return choiceQ({ rng, m, lang, correct, pool, spec: { tests }, renderOpt,
    prompt: `${tk(fnName(fn, lang))} should return ${tk(`"${yes}"`)} when ${tk(vn(th.par, lang))} is ${want}, and ${tk(`"${no}"`)} otherwise. ` +
      `For example: ${examplesText(prog, fn, tests, lang)}. Which condition fills the blank ${tk(BLANK)}?\n\n${code(prog, lang)}`,
    show: showCall(prog, fn, lang),
    explain: (opts, ci) => steps(
      kind === 0 ? `There are two separate ways to get ${tk(`"${yes}"`)} (${want}), so the checks are joined with ${tk(notes.or)}.`
        : `Three things must all hold (${want}), so they are joined with ${tk(notes.and)}.`,
      `Edge by edge: ${tests.map(t => `${t.args[0]} → ${tk(`"${t.expect}"`)}`).join(', ')}.`,
      `${tk(renderOpt(opts[ci], lang))} matches every example. ${tk(notes.and)} is worked out before ${tk(notes.or)}, so brackets change the meaning.`,
      `The others get an example wrong: ` + opts.filter((_, i) => i !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, { tests }, lang, showCall(prog, fn, lang))}.`).join(' ')),
    hints: [
      kind === 0 ? `There are two separate ways to get ${tk(`"${yes}"`)}, so the checks are joined with ${tk(notes.or)}. Look at each edge: is ${L} included? Is ${H}?`
        : `Three things must all be true: at least ${L}, at most ${H}, and not ${M}. Things that must all hold are joined with ${tk(notes.and)}.`,
      `${tk(notes.and)} is worked out before ${tk(notes.or)}, so brackets can change the meaning. Test each option on the examples: ${tests.map(t => `${t.args[0]} → ${tk(`"${t.expect}"`)}`).join(', ')}.`,
    ] });
}

// Two-part: if/elif/else points, blank threshold + total output.
MAKE.condElif = (p, X) => {
  const P = V(p.par);
  const f = S.fn(p.fn, [p.par], [
    S.if(E.bin('>=', P, p.A), [S.return(3)], [[E.bin(p.op, P, X), [S.return(2)]]], [S.return(1)]),
  ], 'int');
  const calls = p.vals.map(x => E.call(p.fn, [x]));
  return program([f], [S.decl(p.t, E.bin('+', E.bin('+', calls[0], calls[1]), calls[2])), S.print(V(p.t))]);
};
function condElif(rng, lang) {
  const th = rng.pick(THEMES), fn = rng.pick(['points_for', 'stars_for', 'grade', 'rank_of']), op = rng.pick(['>=', '>']);
  const B = rng.int(th.lo, th.hi), A = B + rng.int(4, 20), t = rng.pick(['total', 'tally', 'sum_all']);
  const vals = [rng.int(Math.max(0, B - 10), B - 1), rng.int(B, A - 1), rng.int(Math.max(0, B - 10), A + 10)];
  const pts = x => (x >= A ? 3 : x >= B ? 2 : 1);
  const total = vals.reduce((s, x) => s + pts(x), 0);
  const ans = op === '>=' ? B : B - 1;
  const p = { fn, par: th.par, op, A, vals, t };
  const m = { t: 'condElif', p };
  const prog = MAKE.condElif(p, bl());
  const tests = [B - 2, B - 1, B, B + 1, A - 1, A].map(n => ({ entry: fn, args: [n], expect: pts(n) }));
  const P = tk(vn(th.par, lang));
  return blankOutputQ({ m, solution: ans, lo: B - 30, hi: B + 30, spec: { tests }, outLine: 0, outAnswer: total, lang,
    prompt: `${tk(fnName(fn, lang))} should return 3 when ${P} is ${A} or more, 2 when ${P} is from ${B} to ${A - 1}, and 1 when ${P} is below ${B}.\n\n${code(prog, lang)}`,
    askBlank: `Which whole number fills the blank ${tk(BLANK)}?`,
    askOut: 'With the blank filled in correctly, what does the program print?',
    explanation: steps(
      `Values from ${A} up return 3 at the first check. The ${tk(langNotes(lang).elseIf)} branch must catch ${B} to ${A - 1} (2 points) and nothing lower.`,
      `${tk(op)} ${op === '>=' ? 'includes' : 'leaves out'} the number in the blank, so the blank is **${ans}**: ${tk(renderExpr(E.bin(op, V(th.par), ans), lang, { program: prog, fn }))}.`,
      `Score each call: ${vals.map(v => `${v} → ${pts(v)}`).join(', ')}.`,
      `Add them: ${vals.map(pts).join(' + ')} = **${total}**.`),
    hintBlank: `The first check already handles ${A} and more. The ${tk(langNotes(lang).elseIf)} line must be true from ${B} upward but false for anything below ${B}. ` +
      (op === '>=' ? `${tk('>=')} includes the number in the blank, so the blank is where 2 points start.` : `${tk('>')} does not include the number in the blank, so the blank sits one below where 2 points start.`),
    hintOut: `Score each call with the rule (3 for ${A} or more, 2 for ${B} to ${A - 1}, 1 below ${B}): ${vals.map(v => tk(callText(prog, fn, [v], lang))).join(', ')}. Then add the three results.` });
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Loops
// ═════════════════════════════════════════════════════════════════════════════════════════════

// t = 0; for i in range(S, ___) or range(___, E): t += i | t += K; print(t)
MAKE.loopRange = (p, X) => program([], [
  S.decl(p.t, 0),
  S.forRange(p.i, p.blankEnd ? p.S : X, p.blankEnd ? (p.lua ? E.bin('+', X, 1) : X) : p.E, 1, [S.augAssign(p.t, '+', p.addI ? V(p.i) : E.int(p.K))]),
  S.print(V(p.t)),
]);
function loopRange(rng, lang) {
  const t = rng.pick(COUNTERS), i = rng.pick(['i', 'k', 'n']), blankEnd = rng.next() < 0.6, addI = rng.next() < 0.5;
  const St = rng.int(1, 6), K = rng.int(2, 9), len = rng.int(2, 8);
  const En = St + len, lua = isLua(lang), ans = blankEnd ? (lua ? En - 1 : En) : St;
  const out = addI ? (St + En - 1) * len / 2 : K * len;
  const p = { t, i, S: St, E: En, K, blankEnd, addI, ...(lua ? { lua } : {}) };
  const m = { t: 'loopRange', p };
  const prog = MAKE.loopRange(p, bl());
  const lo = blankEnd ? St - 10 : -10, hi = blankEnd ? En + 40 : En + 10;
  return numberQ({ m, solution: ans, lo, hi, spec: { out: [String(out)] }, lang,
    prompt: `Fill in the blank ${tk(BLANK)} with a whole number so that this program prints ${tk(out)}.\n\n${code(prog, lang)}`,
    explanation: steps(
      lua ? `A Lua ${tk('for')} loop includes its limit: ${rangeText(lang)}.` : `A range loop stops before its end value: ${rangeText(lang)}.`,
      `The program prints ${out}, so ${tk(vn(i, lang))} must take ${len} values: from ${St} to ${En - 1}.`,
      addI ? `Each pass adds ${tk(vn(i, lang))}: ${Array.from({ length: len }, (_, j) => St + j).join(' + ')} = ${out}.` : `Each pass adds ${K}, so ${len} passes give ${len} × ${K} = ${out}.`,
      blankEnd ? (lua ? `The limit is the last value used: **${ans}**.` : `The end is one more than the last value used (${En - 1} + 1): **${ans}**.`) : `The start is the first value used: **${ans}**.`),
    hints: [
      `The blank is the loop's ${blankEnd ? (lua ? 'limit (last)' : 'end') : 'start'} value. Remember: ${rangeText(lang)}.`,
      addI
        ? (blankEnd ? `Each pass adds ${tk(vn(i, lang))} to ${tk(vn(t, lang))}. Add ${St} + ${St + 1} + ${St + 2} + … and stop when the total reaches ${out}.`
          : `Each pass adds ${tk(vn(i, lang))} to ${tk(vn(t, lang))}, and the last value is ${En - 1}. Add ${En - 1} + ${En - 2} + … backwards until the total reaches ${out}.`)
        : `Each pass adds ${K}, so the loop must run ${out} ÷ ${K} times.`,
      blankEnd ? (lua ? `The limit is the last value of ${tk(vn(i, lang))} that is used, because a Lua ${tk('for')} loop includes its limit.`
        : `The end value is one more than the last value of ${tk(vn(i, lang))} that was used, because the range stops before its end.`)
        : addI ? `The start is the first value of ${tk(vn(i, lang))} that is used: the last (smallest) number you added.`
          : `The start is the first value of ${tk(vn(i, lang))} that is used: ${En} minus the number of passes.`,
    ] });
}

// n = S; count = 0; while n < LIM: n += ___; count += 1; print(count); print(n)
MAKE.whileStep = (p, X) => program([], [
  S.decl(p.n, p.S), S.decl(p.c, 0),
  S.while(E.bin('<', V(p.n), p.LIM), [S.augAssign(p.n, '+', X), S.augAssign(p.c, '+', 1)]),
  S.print(V(p.c)), S.print(V(p.n)),
]);
function whileStep(rng, lang) {
  const n = rng.pick(['pos', 'dist', 'height', 'money', 'fuel']), c = rng.pick(['count', 'moves', 'turns', 'rounds']);
  const St = rng.int(0, 10), step = rng.int(2, 9), T = rng.int(2, 7);
  const LIM = St + (T - 1) * step + rng.int(1, step);
  const final = St + T * step;
  const p = { n, c, S: St, LIM };
  const m = { t: 'whileStep', p };
  const prog = MAKE.whileStep(p, bl());
  return numberQ({ m, solution: step, lo: -10, hi: 60, spec: { out: [String(T), String(final)] }, lang,
    prompt: `Fill in the blank ${tk(BLANK)} with a whole number so that this program prints ${tk(T)} and then ${tk(final)}.\n\n${code(prog, lang)}`,
    explanation: steps(
      `The first line is the number of passes: the loop body ran ${T} times.`,
      `The second line is the final ${tk(vn(n, lang))}: it went from ${St} to ${final} in ${T} equal steps.`,
      `Each pass added (${final} − ${St}) ÷ ${T} = **${step}**.`,
      `Check: ${Array.from({ length: T + 1 }, (_, j) => St + j * step).join(' → ')}. After ${T - 1} passes it was ${St + (T - 1) * step}, still below ${LIM}, so the loop ran once more; at ${final} it stopped.`),
    hints: [
      `The first line is ${tk(vn(c, lang))}: the loop body ran ${T} times. The second is the final ${tk(vn(n, lang))}.`,
      `${tk(vn(n, lang))} went from ${St} to ${final} in ${T} equal steps, so each step adds (${final} − ${St}) ÷ ${T}.`,
    ] });
}

// count multiples: for i in range(1, N): if i % ___ == 0: count += 1
MAKE.loopMultiples = (p, X) => program([], [
  S.decl(p.c, 0),
  S.forRange(p.i, 1, p.N, 1, [S.if(E.bin('==', E.bin('%', V(p.i), X), 0), [S.augAssign(p.c, '+', p.add ? V(p.i) : E.int(1))])]),
  S.print(V(p.c)),
]);
function loopMultiples(rng, lang) {
  const c = rng.pick(COUNTERS), i = rng.pick(['i', 'k', 'n']), add = rng.next() < 0.5;
  const k = rng.int(2, 9), N = rng.int(15, 45);
  const cnt = Math.floor((N - 1) / k), out = add ? k * cnt * (cnt + 1) / 2 : cnt;
  const p = { c, i, N, add };
  const m = { t: 'loopMultiples', p };
  const prog = MAKE.loopMultiples(p, bl());
  const mult = Array.from({ length: cnt }, (_, j) => (j + 1) * k);
  return numberQ({ m, solution: k, lo: -5, hi: N + 5, spec: { out: [String(out)] }, lang,
    prompt: `Fill in the blank ${tk(BLANK)} with a whole number so that this program prints ${tk(out)}.\n\n${code(prog, lang)}`,
    explanation: steps(
      `${tk(vn(i, lang))} runs from 1 to ${N - 1} (${rangeText(lang)}).`,
      `${tk(`${vn(i, lang)} % ${BLANK} ${langNotes(lang).equals} 0`)} is true when ${tk(vn(i, lang))} is a multiple of the blank.`,
      `With the blank as **${k}**, the multiples in that range are ${mult.join(', ')}: ${cnt} of them.`,
      add ? `The program adds them up: ${mult.join(' + ')} = ${out}.` : `The program counts them, so it prints ${out}.`,
      `No other divisor gives ${out}, so the blank is **${k}**.`),
    hints: [
      `${tk(vn(i, lang))} runs from 1 to ${N - 1} (${rangeText(lang)}). ${tk(`${vn(i, lang)} % ${BLANK} ${langNotes(lang).equals} 0`)} is true when ${tk(vn(i, lang))} is a multiple of the blank.`,
      add ? `The program adds up every multiple of the blank below ${N} and gets ${out}. Try small numbers: what do the multiples of 2 below ${N} add up to? Of 3?`
        : `The program counts the multiples of the blank below ${N} and gets ${out}. For a number d, there are ${N - 1} ÷ d of them (rounded down). Try d = 2, 3, 4, …`,
    ] });
}

// for i in range(S, ___, K): total += i   → smallest end
MAKE.loopStepEnd = (p, X) => program([], [
  S.decl(p.t, 0), S.forRange(p.i, p.S, p.lua ? E.bin('+', X, 1) : X, p.K, [S.augAssign(p.t, '+', V(p.i))]), S.print(V(p.t)),
]);
function loopStepEnd(rng, lang) {
  const t = rng.pick(COUNTERS), i = rng.pick(['i', 'k', 'n']);
  const St = rng.int(1, 6), K = rng.int(2, 5), cnt = rng.int(2, 6);
  const lua = isLua(lang), last = St + (cnt - 1) * K, ans = lua ? last : last + 1;
  const vals = Array.from({ length: cnt }, (_, j) => St + j * K), out = vals.reduce((a, b) => a + b, 0);
  const p = { t, i, S: St, K, ...(lua ? { lua } : {}) };
  const m = { t: 'loopStepEnd', p };
  return numberQ({ m, solution: ans, smallest: true, floor: 0, spec: { out: [String(out)] }, lang,
    prompt: `What is the **smallest** whole number (0 or more) that can fill the blank ${tk(BLANK)} so that this program prints ${tk(out)}?\n\n${code(MAKE.loopStepEnd(p, bl()), lang)}`,
    explanation: steps(
      `${tk(vn(i, lang))} starts at ${St} and goes up by ${K}.`,
      `The values ${vals.join(', ')} add up to ${out}, so ${last} is the last value used.`,
      lua ? `A Lua ${tk('for')} loop includes its limit (${rangeText(lang)}) and stops before going past it, so the limit must be at least ${last} and below ${last + K}.`
        : `The range stops before its end (${rangeText(lang)}), so the end must be more than ${last} (and at most ${last + K}, or ${last + K} would be used).`,
      `The smallest such number is **${ans}**.`),
    hints: [
      `${tk(vn(i, lang))} starts at ${St} and goes up by ${K} each pass: ${lua ? vals.slice(0, Math.min(3, cnt - 1)).join(', ') : `${St}, ${St + K}, ${St + 2 * K}`}, … Add them up until the total is ${out}.`,
      lua ? `The loop must stop right after the last value you added. ${rangeText(lang)}, so the limit must be at least that value. Which is the smallest such limit?`
        : `The loop must stop right after the last value you added. ${rangeText(lang)}, so the end must be bigger than that value. Which is the smallest such end?`,
    ] });
}

// Two-part: while n < ___: n = n * F (or n += F); steps += 1; print(steps); print(n)
MAKE.whileLimit = (p, X) => program([], [
  S.decl(p.n, p.S), S.decl(p.s, 0),
  S.while(E.bin('<', V(p.n), X), [p.mul ? S.assign(p.n, E.bin('*', V(p.n), p.F)) : S.augAssign(p.n, '+', p.F), S.augAssign(p.s, '+', 1)]),
  S.print(V(p.s)), S.print(V(p.n)),
]);
function whileLimit(rng, lang) {
  const n = rng.pick(['area', 'cells', 'money', 'value', 'power']), s = rng.pick(['steps', 'rounds', 'days', 'turns']);
  const mul = rng.next() < 0.6, F = mul ? rng.int(2, 3) : rng.int(3, 12), St = mul ? rng.int(1, 5) : rng.int(0, 10), T = rng.int(2, mul ? 5 : 6);
  const seq = [St];
  for (let j = 0; j < T; j++) seq.push(mul ? seq[j] * F : seq[j] + F);
  const ans = seq[T - 1] + 1, final = seq[T];
  const p = { n, s, S: St, F, mul };
  const m = { t: 'whileLimit', p };
  const prog = MAKE.whileLimit(p, bl());
  return blankOutputQ({ m, solution: ans, smallest: true, floor: 0, spec: { out: [String(T)] }, outLine: 1, outAnswer: final, lang,
    prompt: `The first line this program prints is ${tk(T)}.\n\n${code(prog, lang)}`,
    askBlank: `What is the smallest whole number (0 or more) that can fill the blank ${tk(BLANK)}?`,
    askOut: 'What does the second line print?',
    explanation: steps(
      `Each pass ${mul ? `multiplies ${tk(vn(n, lang))} by ${F}` : `adds ${F} to ${tk(vn(n, lang))}`}, so ${tk(vn(n, lang))} goes ${seq.join(' → ')}.`,
      `The first line is ${T}: the body ran ${T} times, so the check was still true at ${seq[T - 1]} and false at ${final}.`,
      `The check is ${tk(`${vn(n, lang)} < ${BLANK}`)}: it must be true for ${seq[T - 1]}, so the blank is more than ${seq[T - 1]}.`,
      `The smallest such number is **${ans}**.`,
      `The loop ends with ${tk(vn(n, lang))} = ${final}, so the second line prints **${final}**.`),
    hintBlank: `The first line says the loop body ran ${T} times. ${tk(vn(n, lang))} starts at ${St} and each pass ${mul ? `multiplies it by ${F}` : `adds ${F}`}: ` +
      `${seq.slice(0, T).join(' → ')} → … The condition ${tk(`${vn(n, lang)} < ${BLANK}`)} must still be true when ${tk(vn(n, lang))} is ${seq[T - 1]}, and false after the next pass.`,
    hintOut: `The second line prints ${tk(vn(n, lang))} after the loop. Before the last pass it was ${seq[T - 1]}; apply one more pass (${mul ? `× ${F}` : `+ ${F}`}).` });
}

// nested loops count
MAKE.nested = (p, X) => {
  // (Lua) the same counts with loops from 1 to an inclusive limit: `for j = 1, ___ do`
  const o = p.lua ? 1 : 0, lim = e => (p.lua ? E.bin('+', e, 1) : e);
  const inner = p.shape === 0 ? S.forRange(p.j, o, lim(X), 1, [S.augAssign(p.c, '+', 1)])
    : p.shape === 1 ? S.forRange(p.j, V(p.i), lim(X), 1, [S.augAssign(p.c, '+', 1)])
      : S.forRange(p.j, o, V(p.i), 1, [S.augAssign(p.c, '+', 1)]);
  return program([], [S.decl(p.c, 0), S.forRange(p.i, o, lim(p.shape === 2 ? X : E.int(p.A)), 1, [inner]), S.print(V(p.c))]);
};
function nested(rng, lang) {
  const c = rng.pick(['count', 'pairs', 'cells', 'tally']), [i, j] = rng.pick([['i', 'j'], ['row', 'col'], ['x', 'y'], ['a', 'b']]);
  const shape = rng.int(0, 2), A = rng.int(2, 6);
  let ans, out, how;
  if (shape === 0) { ans = rng.int(2, 9); out = A * ans; how = `The outer loop runs ${A} times and the inner loop **${ans}** times each: ${A} × ${ans} = ${out}.`; }
  else if (shape === 1) {
    ans = rng.int(A, A + 6);
    const runs = Array.from({ length: A }, (_, k) => Math.max(0, ans - k));
    out = runs.reduce((x, y) => x + y, 0);
    how = `The inner loop starts at the outer variable, so it runs ${runs.join(' + ')} = ${out} times when the end is **${ans}**.`;
  } else {
    ans = rng.int(3, 9);
    const runs = Array.from({ length: ans }, (_, k) => k);
    out = runs.reduce((x, y) => x + y, 0);
    how = isLua(lang) ? `The inner loop runs ${tk(vn(i, lang))} − 1 times on each pass: ${runs.join(' + ')} = ${out} when the outer limit is **${ans}**.`
      : `The inner loop runs ${tk(vn(i, lang))} times on each pass: ${runs.join(' + ')} = ${out} when the outer end is **${ans}**.`;
  }
  const lua = isLua(lang);
  const p = { c, i, j, shape, A, ...(lua ? { lua } : {}) };
  const m = { t: 'nested', p };
  return numberQ({ m, solution: ans, lo: -5, hi: 60, spec: { out: [String(out)] }, lang,
    prompt: `Fill in the blank ${tk(BLANK)} with a whole number so that this program prints ${tk(out)}.\n\n${code(MAKE.nested(p, bl()), lang)}`,
    explanation: steps(
      `${rangeText(lang)}.`,
      how,
      `The program prints ${out}, so the blank is **${ans}**.`),
    hints: [
      `Count how many times ${tk(lua ? `${vn(c, lang)} = ${vn(c, lang)} + 1` : `${vn(c, lang)} += 1`)} runs in total: that is ${out}. Remember: ${rangeText(lang)}.`,
      shape === 0 ? `The outer loop runs ${A} times (${tk(vn(i, lang))} = ${lua ? `1 to ${A}` : `0 to ${A - 1}`}), and the inner loop runs the same number of times on every pass. So ${A} × (inner passes) = ${out}.`
        : shape === 1 ? (lua ? `The outer loop runs ${A} times (${tk(vn(i, lang))} = 1 to ${A}). The inner loop starts at ${tk(vn(i, lang))}, so it runs one time fewer on each pass. For a limit E it runs E + (E − 1) + … (${A} terms); try values of E until the sum is ${out}.`
          : `The outer loop runs ${A} times (${tk(vn(i, lang))} = 0 to ${A - 1}). The inner loop starts at ${tk(vn(i, lang))}, so it runs one time fewer on each pass. For an end E it runs E + (E − 1) + … (${A} terms); try values of E until the sum is ${out}.`)
          : lua ? `The inner loop runs ${tk(vn(i, lang))} − 1 times on each pass: 0, then 1, then 2, … Add 0 + 1 + 2 + 3 + … and count how many passes it takes to reach ${out}.`
            : `The inner loop runs ${tk(vn(i, lang))} times on each pass: 0, then 1, then 2, … Add 0 + 1 + 2 + 3 + … and count how many passes it takes to reach ${out}.`,
    ] });
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Lists and strings
// ═════════════════════════════════════════════════════════════════════════════════════════════

function distinctInts(rng, n, lo, hi) {
  const out = [];
  while (out.length < n) { const x = rng.int(lo, hi); if (!out.includes(x)) out.push(x); }
  return out;
}

// xs = [...]; pos = ___; print(xs[pos])   /   word = "..."; pos = ___; print(word[pos])
MAKE.indexPick = (p, X) => program([], [
  S.decl(p.xs, p.word ? E.str(p.word) : E.list(p.items)), S.decl(p.pos, X, 'int'),
  S.print(E.index(p.xs, p.lua ? E.bin('-', V(p.pos), 1) : V(p.pos))),
]);
const WORDS = ['planet', 'garden', 'rocket', 'silver', 'window', 'market', 'castle', 'pencil', 'island', 'jungle', 'forest', 'bridge', 'candle', 'orange', 'blanket', 'monkey', 'tunnel', 'dragon'];
function indexPick(rng, lang) {
  const word = rng.next() < 0.45;
  const pos = rng.pick(['pos', 'idx', 'spot', 'slot']);
  let p, ans, out, extra;
  if (word) {
    const w = rng.pick(WORDS), uniq = [...w].map((ch, k) => k).filter(k => w.indexOf(w[k]) === w.lastIndexOf(w[k]));
    ans = rng.pick(uniq); out = w[ans];
    p = { xs: rng.pick(['word', 'text', 'label']), word: w, pos };
    extra = `${tk(`"${w}"`)} has ${w.length} letters at positions 0 to ${w.length - 1}; ${tk(out)} is at position **${ans}**.`;
  } else {
    const items = distinctInts(rng, rng.int(4, 7), 1, 99);
    ans = rng.int(0, items.length - 1); out = items[ans];
    p = { xs: rng.pick(LISTS), items, pos };
    extra = `Counting from 0, ${out} is at position **${ans}**.`;
  }
  const lua = isLua(lang);
  if (lua) {
    // Lua counts from 1: the blank is the 1-based position.
    p.lua = true; ans += 1;
    extra = word ? `${tk(`"${p.word}"`)} has ${p.word.length} letters at positions 1 to ${p.word.length}; ${tk(out)} is at position **${ans}**.`
      : `Counting from 1, ${out} is at position **${ans}**.`;
  }
  const m = { t: 'indexPick', p };
  return numberQ({ m, solution: ans, lo: -10, hi: 30, spec: { out: [String(out)] }, lang,
    prompt: `Fill in the blank ${tk(BLANK)} with a whole number so that this program prints ${tk(out)}.\n\n${code(MAKE.indexPick(p, bl()), lang)}`,
    explanation: lua ? steps(
      'In Lua, positions (indexes) start at 1, not 0.',
      word ? `${tk(`${vn(p.xs, lang)}:sub(${vn(pos, lang)}, ${vn(pos, lang)})`)} is the letter at that position.` : null,
      extra)
      : steps('Positions (indexes) start at 0, not 1.', extra),
    hints: lua ? [
      `In Lua, positions (indexes) start at 1: the first ${word ? 'letter' : 'item'} is at position 1, the second at 2, and so on.`,
      word ? `Find ${tk(out)} in ${tk(`"${p.word}"`)} and count along from the first letter. That count is its position.`
        : `Find ${out} in the list and count along from the first item. That count is its position.`,
    ] : [
      `Positions (indexes) start at 0: the first ${word ? 'letter' : 'item'} is at position 0, the second at 1, and so on.`,
      word ? `Find ${tk(out)} in ${tk(`"${p.word}"`)} and count how many letters come before it. That count is its position.`
        : `Find ${out} in the list and count how many items come before it. That count is its position.`,
    ] });
}

// def f(xs: list) -> int: return ___
MAKE.listFn = (p, X) => program([S.fn(p.fn, [{ name: p.xs, type: 'list' }], [S.return(X)], 'int')], []);
const LIST_GOALS = [
  { fn: 'first_item', words: 'the first item', at: xs => xs[0] },
  { fn: 'second_item', words: 'the second item', at: xs => xs[1] },
  { fn: 'last_item', words: 'the last item', at: xs => xs[xs.length - 1] },
  { fn: 'next_to_last', words: 'the second-to-last item', at: xs => xs[xs.length - 2] },
  { fn: 'item_count', words: 'how many items there are', at: xs => xs.length },
];
function listFnChoice(rng, lang) {
  const g = rng.int(0, LIST_GOALS.length - 1), goal = LIST_GOALS[g], xs = rng.pick(['xs', 'nums', 'items', 'values']);
  const L = E.len(xs);
  const exprs = [E.index(xs, 0), E.index(xs, 1), E.index(xs, E.bin('-', L, 1)), E.index(xs, E.bin('-', L, 2)), L,
    E.index(xs, L), E.index(xs, 2), E.bin('-', L, 1)];
  const correct = exprs[g];
  const lists = [distinctInts(rng, rng.int(3, 4), 10, 99), distinctInts(rng, rng.int(5, 6), 10, 99)];
  const tests = lists.map(a => ({ entry: goal.fn, args: [a], expect: goal.at(a) }));
  const p = { fn: goal.fn, xs };
  const m = { t: 'listFn', p };
  const prog = MAKE.listFn(p, bl());
  const renderOpt = (o, l) => renderExpr(o, l, { program: prog, fn: goal.fn });
  const show = t => `a list holding ${t.args[0].join(', ')}`;
  return choiceQ({ rng, m, lang, correct, pool: exprs.filter((_, i) => i !== g), spec: { tests }, renderOpt,
    prompt: `${tk(fnName(goal.fn, lang))} should return ${goal.words} of any list ${tk(vn(xs, lang))} (lists have at least 3 items). ` +
      `For example, it returns ${tests[0].expect} for a list holding ${lists[0].join(', ')}, and ${tests[1].expect} for ${lists[1].join(', ')}. Which expression fills the blank ${tk(BLANK)}?\n\n${code(prog, lang)}`,
    why: o => {
      const pr = buildWith(m, o), bad = tests.find(t => { const r = exec(pr, t); return !r.ok || r.returned !== t.expect; });
      const r = exec(pr, bad);
      return `${r.ok ? `gives ${r.returned}` : 'goes past the end'} for ${show(bad)}`;
    },
    explain: (opts, ci) => steps(
      `Indexes run from ${isLua(lang) ? '1 to the length' : '0 to length − 1'} (length is ${tk(renderExpr(E.len(xs), lang, { program: prog, fn: goal.fn }))}).`,
      `For the first example (${lists[0].length} items) ${goal.words} is ${tests[0].expect}; for the second (${lists[1].length} items) it is ${tests[1].expect}.`,
      `${tk(renderOpt(opts[ci], lang))} gives both, and works for every length.`,
      `The others fail on at least one example: ` + opts.filter((_, i) => i !== ci).map(o => {
        const pr = buildWith(m, o), bad = tests.find(t => { const r = exec(pr, t); return !r.ok || r.returned !== t.expect; });
        const r = exec(pr, bad);
        return `${tk(renderOpt(o, lang))} ${r.ok ? `gives ${r.returned}` : 'goes past the end'} for ${show(bad)}.`;
      }).join(' ')),
    hints: [
      isLua(lang) ? `Lua indexes run from 1 to the length, so the first item is at 1 and the last is at the length. In Lua the length of a list is written like ${tk('#list')}.`
        : `Indexes run from 0 to length − 1, so the first item is at 0 and the last is at length − 1. In this language the length of a list is written like ${tk(langNotes(lang).len.split(' (')[0].replace('xs', 'list'))}.`,
      `The answer must work for lists of any length, so test each option on both examples: ${lists[0].length} items (${lists[0].join(', ')}) and ${lists[1].length} items (${lists[1].join(', ')}). An option that only fits one length is wrong.`,
    ] });
}

// xs = []; for i in range(1, N+1): <blank append>; for x in xs: print(x)
MAKE.appendLine = (p, st) => program([], [
  S.decl(p.xs, E.list([])),
  S.forRange(p.i, 1, p.N + 1, 1, [{ ...st, id: 'fill' }]),
  S.forEach('x', p.xs, [S.print(V('x'))]),
]);
function appendLine(rng, lang) {
  const xs = rng.pick(LISTS), i = rng.pick(['i', 'k', 'n']), N = rng.int(3, 5), K = rng.int(2, 9);
  const I = V(i);
  const fams = [
    { e: E.bin('*', I, K), f: j => j * K }, { e: E.bin('+', I, K), f: j => j + K }, { e: E.int(K), f: () => K },
    { e: I, f: j => j }, { e: E.bin('*', I, I), f: j => j * j }, { e: E.bin('-', I, 1), f: j => j - 1 },
    { e: E.bin('+', E.bin('*', I, 2), 1), f: j => 2 * j + 1 }, { e: E.bin('*', I, 10), f: j => j * 10 },
  ];
  const g = rng.pick([0, 1, 4, 6, 7]);
  const out = Array.from({ length: N }, (_, j) => String(fams[g].f(j + 1)));
  const mk = e => S.append(xs, e);
  const p = { xs, i, N };
  const m = { t: 'appendLine', p };
  const full = MAKE.appendLine(p, mk(fams[g].e));
  const renderOpt = (o, l) => renderStmtLine(o, l, { program: full });
  const spec = { out };
  return choiceQ({ rng, m, lang, correct: mk(fams[g].e), pool: fams.filter((_, j) => j !== g).map(f => mk(f.e)), spec, renderOpt,
    prompt: `This program should print ${out.join(', ')} (one per line). Which line fills the blank ${tk(BLANK)}?\n\n${codeLineBlank(full, lang, 'fill')}`,
    explain: (opts, ci) => steps(
      `${tk(vn(i, lang))} takes the values 1 to ${N} (${rangeText(lang)}), and each pass adds one number to ${tk(vn(xs, lang))}.`,
      `The program must print ${out.join(', ')}: for ${tk(vn(i, lang))} = 1, 2, 3, … the line must add ${out.join(', ')}.`,
      `${tk(renderOpt(opts[ci], lang))} adds exactly ${out.join(', ')}.`,
      `The others add other numbers: ` + opts.filter((_, j) => j !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, spec, lang)}.`).join(' ')),
    hints: [
      `${tk(vn(i, lang))} takes the values 1 to ${N} (${rangeText(lang)}), and each pass adds one number to ${tk(vn(xs, lang))}.`,
      `When ${tk(vn(i, lang))} is 1 the line must add ${out[0]}; when it is 2, ${out[1]}; when it is 3, ${out[2]}. Put those values into each option.`,
    ] });
}

// Two-part: total/count over range(___, len(xs))
MAKE.suffixSum = (p, X) => program([], [
  S.decl(p.xs, E.list(p.items)), S.decl(p.t, 0), S.decl(p.c, 0),
  S.forRange(p.i, X, p.lua ? E.bin('+', E.len(p.xs), 1) : E.len(p.xs), 1,
    [S.augAssign(p.t, '+', E.index(p.xs, p.lua ? E.bin('-', V(p.i), 1) : V(p.i))), S.augAssign(p.c, '+', 1)]),
  S.print(V(p.t)), S.print(V(p.c)),
]);
function suffixSum(rng, lang) {
  const xs = rng.pick(LISTS), t = rng.pick(['total', 'sum_all', 'tally']), c = rng.pick(['count', 'used', 'taken']), i = rng.pick(['i', 'k', 'pos']);
  const items = Array.from({ length: rng.int(5, 7) }, () => rng.int(1, 30));
  const ans0 = rng.int(1, items.length - 2), used = items.slice(ans0);
  const total = used.reduce((a, b) => a + b, 0);
  const lua = isLua(lang), ans = lua ? ans0 + 1 : ans0;
  const p = { xs, t, c, i, items, ...(lua ? { lua } : {}) };
  const m = { t: 'suffixSum', p };
  const from = lua ? 'positions start at 1, and the loop includes' : 'positions start at 0, and the loop stops before';
  return blankOutputQ({ m, solution: ans, lo: -5, hi: 20, spec: { out: [String(total)] }, outLine: 1, outAnswer: used.length, lang,
    prompt: `The first line this program prints is ${tk(total)}.\n\n${code(MAKE.suffixSum(p, bl()), lang)}`,
    askBlank: `Which whole number fills the blank ${tk(BLANK)}?`,
    askOut: 'What does the second line print?',
    explanation: steps(
      `The loop adds every item from position ${tk(BLANK)} to the end of ${tk(vn(xs, lang))} (${from} ${tk(renderExpr(E.len(xs), lang, { program: MAKE.suffixSum(p, bl()) }))}).`,
      `Add the items from the end backwards until the total is ${total}: ${used.slice().reverse().join(' + ')} = ${total}.`,
      `The last item added is at position **${ans}**, so the blank is **${ans}**.`,
      `The loop added ${used.length} items (${used.join(', ')}), and the counter goes up by 1 for each, so the second line is **${used.length}**.`),
    hintBlank: `The loop adds every item from position ${tk(BLANK)} up to the end of ${tk(vn(xs, lang))} (positions start at ${lua ? 1 : 0}, and ${rangeText(lang)}). ` +
      `Add the items from the end backwards: ${items[items.length - 1]} + ${items[items.length - 2]} + … until the total is ${total}. The blank is the position of the last item you added.`,
    hintOut: `${tk(vn(c, lang))} goes up by 1 for each item the loop adds. The list has ${items.length} items; count the positions from the blank up to the last one.` });
}

// def count_of(word: str) -> int: count letters, choose the condition
MAKE.countLetter = (p, X) => program([S.fn(p.fn, [{ name: p.w, type: 'str' }], [
  S.decl(p.c, 0),
  S.forRange(p.i, p.lua ? 1 : 0, p.lua ? E.bin('+', E.len(p.w), 1) : E.len(p.w), 1, [S.if(X, [S.augAssign(p.c, '+', 1)])]),
  S.return(V(p.c)),
], 'int')], []);
const LETTER_WORDS = {
  a: ['banana', 'papaya', 'salad', 'alpaca', 'canal', 'cabbage', 'panama', 'drama', 'lava', 'apart'],
  e: ['freeze', 'between', 'sleeve', 'beetle', 'eleven', 'cheese', 'needle', 'teeth', 'level'],
  o: ['potato', 'tomato', 'cocoa', 'robot', 'motor', 'photo', 'rodeo', 'voodoo', 'hollow'],
  s: ['grass', 'mess', 'stress', 'stars', 'class', 'snakes', 'sense', 'assist'],
};
function countLetter(rng, lang) {
  const ch = rng.pick(Object.keys(LETTER_WORDS)), ws = rng.shuffle(LETTER_WORDS[ch]).slice(0, 2);
  const fn = rng.pick(['count_of', 'letter_count', 'how_many']), w = rng.pick(['word', 'text']), c = rng.pick(['count', 'found', 'hits']), i = rng.pick(['i', 'k', 'pos']);
  // (Lua) the loop runs i = 1 … #word, so the 0-based position is i − 1: `word:sub(i, i)`
  const lua = isLua(lang), W = w, I = lua ? E.bin('-', V(i), 1) : V(i), at = x => E.index(W, x);
  const correct = E.bin('==', at(I), E.str(ch));
  const pool = [E.bin('!=', at(I), E.str(ch)), E.bin('==', at(0), E.str(ch)), E.bin('==', at(E.bin('+', I, 1)), E.str(ch)),
    E.bin('==', at(E.bin('-', E.len(W), 1)), E.str(ch)), E.bin('==', at(I), at(0))];
  const tests = ws.map(x => ({ entry: fn, args: [x], expect: [...x].filter(y => y === ch).length }));
  const p = { fn, w, c, i, ...(lua ? { lua } : {}) };
  const m = { t: 'countLetter', p };
  const prog = MAKE.countLetter(p, bl());
  const renderOpt = (o, l) => renderExpr(o, l, { program: prog, fn });
  return choiceQ({ rng, m, lang, correct, pool, spec: { tests }, renderOpt,
    prompt: `${tk(fnName(fn, lang))} should return how many times the letter ${tk(ch)} appears in ${tk(vn(w, lang))}. ` +
      `For example: ${examplesText(prog, fn, tests, lang)}. Which condition fills the blank ${tk(BLANK)}?\n\n${code(prog, lang)}`,
    show: showCall(prog, fn, lang),
    explain: (opts, ci) => steps(
      `The loop visits every position ${tk(vn(i, lang))} of ${tk(vn(w, lang))}, and the condition decides whether that pass adds 1 to ${tk(vn(c, lang))}.`,
      `So the check must compare the letter at the current position with ${tk(`"${ch}"`)}: ${tk(renderOpt(opts[ci], lang))}.`,
      `Trace ${tk(`"${ws[0]}"`)}: the letter ${tk(ch)} is at position${[...ws[0]].filter(y => y === ch).length === 1 ? '' : 's'} ${[...ws[0]].map((y, k) => (y === ch ? k + (lua ? 1 : 0) : -1)).filter(k => k >= 0).join(', ')}, so the count is ${tests[0].expect}.`,
      `The others count the wrong thing: ` + opts.filter((_, j) => j !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, { tests }, lang, showCall(prog, fn, lang))}.`).join(' ')),
    hints: [
      `The loop visits every position ${tk(vn(i, lang))} of ${tk(vn(w, lang))}, from ${lua ? `1 to ${tk(`#${vn(w, lang)}`)}` : '0 to length − 1'}. The condition decides whether that pass counts.`,
      `${tk(`"${ws[0]}"`)} has the letter ${tk(ch)} ${tests[0].expect} times. For each option, ask which positions of that word it is true at, and count them.`,
    ] });
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Functions
// ═════════════════════════════════════════════════════════════════════════════════════════════

// def f(n): return n OP ___ ; print(f(A))
MAKE.fnConst = (p, X) => program([S.fn(p.fn, [p.par], [S.return(p.fee ? E.bin('+', E.bin('*', V(p.par), X), p.fee) : E.bin(p.op, V(p.par), X))], 'int')],
  [S.print(E.call(p.fn, [p.A]))]);
function fnConst(rng, lang, difficulty) {
  const [fn, par] = rng.pick([['bonus_for', 'n'], ['cost_of', 'items'], ['score_of', 'hits'], ['price_for', 'count'], ['fee_for', 'days'], ['points_for', 'wins']]);
  const med = difficulty !== 'easy';
  const op = rng.pick(['*', '+']), A = rng.int(2, 12), ans = rng.int(2, 15), fee = med ? rng.int(1, 20) : 0;
  const out = med ? A * ans + fee : op === '*' ? A * ans : A + ans;
  const p = { fn, par, op, A, fee };
  const m = { t: 'fnConst', p };
  const prog = MAKE.fnConst(p, bl());
  return numberQ({ m, solution: ans, lo: -60, hi: 200, spec: { out: [String(out)] }, lang,
    prompt: `Fill in the blank ${tk(BLANK)} with a whole number so that this program prints ${tk(out)}.\n\n${code(prog, lang)}`,
    explanation: steps(
      `The call passes ${A} as ${tk(vn(par, lang))}, so inside the function ${tk(vn(par, lang))} is ${A}.`,
      med ? `The function returns ${A} × ${tk(BLANK)} + ${fee}, and that is printed: ${A} × ${tk(BLANK)} + ${fee} = ${out}.` : `The function returns ${A} ${op === '*' ? '×' : '+'} ${tk(BLANK)} = ${out}.`,
      med ? `Take away ${fee}: ${out} − ${fee} = ${out - fee}, so ${A} × ${tk(BLANK)} = ${out - fee}.` : null,
      med ? `Divide by ${A}: ${out - fee} ÷ ${A} = ${ans}.` : op === '*' ? `Divide by ${A}: ${out} ÷ ${A} = ${ans}.` : `Take away ${A}: ${out} − ${A} = ${ans}.`,
      `The blank is **${ans}**.`),
    hints: [
      `The program prints ${tk(callText(prog, fn, [A], lang))}, so inside the function ${tk(vn(par, lang))} is ${A}.`,
      med ? `So ${A} × ${tk(BLANK)} + ${fee} = ${out}. Take away the ${fee} first: ${A} × ${tk(BLANK)} must be ${out - fee}. Then divide by ${A}.`
        : op === '*' ? `So ${A} × ${tk(BLANK)} = ${out}. Work out ${out} ÷ ${A}.` : `So ${A} + ${tk(BLANK)} = ${out}. Work out ${out} − ${A}.`,
    ] });
}

// def f(n): total = 0; for i in range(0, n): total += ___; return total; print(f(A))
MAKE.fnLoopConst = (p, X) => program([S.fn(p.fn, [p.par], [
  S.decl(p.t, p.start), S.forRange(p.i, p.lua ? 1 : 0, p.lua ? E.bin('+', V(p.par), 1) : V(p.par), 1, [S.augAssign(p.t, '+', X)]), S.return(V(p.t)),
], 'int')], [S.print(E.call(p.fn, [p.A]))]);
function fnLoopConst(rng, lang) {
  const [fn, par] = rng.pick([['cost_of', 'tickets'], ['pay_for', 'hours'], ['score_of', 'levels'], ['seats_for', 'rows']]);
  const t = rng.pick(['total', 'sum_all', 'amount']), i = rng.pick(['i', 'k']);
  const start = rng.pick([0, 0, rng.int(1, 20)]), A = rng.int(2, 9), ans = rng.int(2, 15), out = start + A * ans;
  const lua = isLua(lang);
  const p = { fn, par, t, i, start, A, ...(lua ? { lua } : {}) };
  const m = { t: 'fnLoopConst', p };
  return numberQ({ m, solution: ans, lo: -60, hi: 200, spec: { out: [String(out)] }, lang,
    prompt: `Fill in the blank ${tk(BLANK)} with a whole number so that this program prints ${tk(out)}.\n\n${code(MAKE.fnLoopConst(p, bl()), lang)}`,
    explanation: steps(
      `The call passes ${A} as ${tk(vn(par, lang))}, so the loop body runs ${A} times (once for each value from ${lua ? `1 to ${A}` : `0 to ${A - 1}`}).`,
      `${tk(vn(t, lang))} starts at ${start} and gains the blank each pass: ${start} + ${A} × ${tk(BLANK)} = ${out}.`,
      start ? `Take away ${start}: ${out} − ${start} = ${out - start}, so ${A} × ${tk(BLANK)} = ${out - start}.` : null,
      `Divide by ${A}: ${out - start} ÷ ${A} = ${ans}. The blank is **${ans}**.`),
    hints: [
      `The call passes ${A} as ${tk(vn(par, lang))}, so the loop runs ${A} times (${rangeText(lang)}). ${tk(vn(t, lang))} starts at ${start}.`,
      `So ${start} + ${A} × ${tk(BLANK)} = ${out}.${start ? ` Take away the ${start} first: ${A} × ${tk(BLANK)} must be ${out - start}.` : ''} Then divide by ${A}.`,
    ] });
}

// def f(par) -> int: return ___  (one parameter)
MAKE.fnRet = (p, X) => program([S.fn(p.fn, p.params, [S.return(X)], 'int')], []);
function fnReturnChoice(rng, lang) {
  const par = rng.pick(['n', 'x', 'num', 'amount']), P = V(par);
  const fams = [
    { fn: 'twice', words: `twice ${tk(par)}`, e: E.bin('*', P, 2), f: n => n * 2 },
    { fn: 'triple', words: `three times ${tk(par)}`, e: E.bin('*', P, 3), f: n => n * 3 },
    { fn: 'square', words: `${tk(par)} multiplied by itself`, e: E.bin('*', P, P), f: n => n * n },
    { fn: 'half', words: `half of ${tk(par)}, rounded down`, e: E.bin('/', P, 2), f: n => Math.floor(n / 2) },
    { fn: 'next_up', words: `one more than ${tk(par)}`, e: E.bin('+', P, 1), f: n => n + 1 },
    { fn: 'one_less', words: `one less than ${tk(par)}`, e: E.bin('-', P, 1), f: n => n - 1 },
    { fn: 'parity', words: `the remainder when ${tk(par)} is divided by 2`, e: E.bin('%', P, 2), f: n => n % 2 },
  ];
  const extra = [E.bin('+', P, 2), E.bin('+', P, P), E.bin('-', P, 2), E.bin('/', P, 3), E.bin('*', P, 10)];
  const g = rng.int(0, fams.length - 1), goal = fams[g];
  const [a, b] = distinctInts(rng, 2, 3, 15);
  const tests = [a, b].map(n => ({ entry: goal.fn, args: [n], expect: goal.f(n) }));
  const p = { fn: goal.fn, params: [par] };
  const m = { t: 'fnRet', p };
  const prog = MAKE.fnRet(p, bl());
  const renderOpt = (o, l) => renderExpr(o, l, { program: prog, fn: goal.fn });
  const words = goal.words.replace(new RegExp('`' + par + '`', 'g'), tk(vn(par, lang)));
  return choiceQ({ rng, m, lang, correct: goal.e, pool: [...fams.filter((_, i) => i !== g).map(f => f.e), ...extra], spec: { tests }, renderOpt,
    prompt: `${tk(fnName(goal.fn, lang))} should return ${words}. For example: ${examplesText(prog, goal.fn, tests, lang)}. Which expression fills the blank ${tk(BLANK)}?\n\n${code(prog, lang)}`,
    show: showCall(prog, goal.fn, lang),
    explain: (opts, ci) => steps(
      `Work out the rule on the examples: ${tk(vn(par, lang))} = ${a} must give ${tests[0].expect}, and ${tk(vn(par, lang))} = ${b} must give ${tests[1].expect}.`,
      goal.fn === 'half' || goal.fn === 'parity' ? intDivNote(lang) : null,
      `${tk(renderOpt(opts[ci], lang))} gives ${tests[0].expect} and ${tests[1].expect}, so it matches both.`,
      `The others fail an example: ` + opts.filter((_, i) => i !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, { tests }, lang, showCall(prog, goal.fn, lang))}.`).join(' ')),
    hints: opts => [
      `Put each example into every option: with ${tk(vn(par, lang))} = ${a} the function must return ${tests[0].expect}, and with ${tk(vn(par, lang))} = ${b} it must return ${tests[1].expect}.`,
      `An option has to match both examples, not just one.${divNoteFor(opts, lang)}`,
    ] });
}

// Two parameters
function fn2Choice(rng, lang) {
  const kind = rng.int(0, 3);
  const [fn, a, b, words, f] = [
    ['area_of', 'w', 'h', 'the area of a rectangle that is `w` wide and `h` high', (x, y) => x * y],
    ['perimeter_of', 'w', 'h', 'the distance all the way round a rectangle that is `w` wide and `h` high', (x, y) => 2 * (x + y)],
    ['average_of', 'a', 'b', 'the average of `a` and `b`, rounded down', (x, y) => Math.floor((x + y) / 2)],
    ['change_from', 'paid', 'cost', 'the change from `paid` after spending `cost`, times 2', (x, y) => (x - y) * 2],
  ][kind];
  const A = V(a), B = V(b);
  const all = [E.bin('*', A, B), E.bin('*', 2, E.bin('+', A, B)), E.bin('/', E.bin('+', A, B), 2), E.bin('*', E.bin('-', A, B), 2),
    E.bin('+', E.bin('*', 2, A), B), E.bin('+', A, E.bin('*', B, 2)), E.bin('+', A, E.bin('/', B, 2)), E.bin('+', A, B),
    E.bin('-', A, E.bin('*', B, 2)), E.bin('*', E.bin('*', A, B), 2)];
  const correct = all[kind];
  const pairs = kind === 3 ? [[rng.int(20, 50), rng.int(3, 15)], [rng.int(20, 50), rng.int(3, 15)]] : [distinctInts(rng, 2, 3, 12), distinctInts(rng, 2, 3, 12)];
  const tests = pairs.map(([x, y]) => ({ entry: fn, args: [x, y], expect: f(x, y) }));
  const p = { fn, params: [a, b] };
  const m = { t: 'fnRet', p };
  const prog = MAKE.fnRet(p, bl());
  const renderOpt = (o, l) => renderExpr(o, l, { program: prog, fn });
  const w = words.replace(/`(\w+)`/g, (_, x) => tk(vn(x, lang)));
  return choiceQ({ rng, m, lang, correct, pool: all.filter((_, i) => i !== kind), spec: { tests }, renderOpt,
    prompt: `${tk(fnName(fn, lang))} should return ${w}. For example: ${examplesText(prog, fn, tests, lang)}. Which expression fills the blank ${tk(BLANK)}?\n\n${code(prog, lang)}`,
    show: showCall(prog, fn, lang),
    explain: (opts, ci) => steps(
      `Say the rule in words: ${w}.`,
      `First example: ${tk(vn(a, lang))} = ${pairs[0][0]} and ${tk(vn(b, lang))} = ${pairs[0][1]} must give ${tests[0].expect}; second: ${pairs[1][0]} and ${pairs[1][1]} give ${tests[1].expect}.`,
      `${tk(renderOpt(opts[ci], lang))} gives ${tests.map(t => t.expect).join(' and ')}. Remember: brackets first, then ${tk('*')} and ${tk(langNotes(lang).intDiv)}, then ${tk('+')} and ${tk('-')}.`,
      `The others fail an example: ` + opts.filter((_, i) => i !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, { tests }, lang, showCall(prog, fn, lang))}.`).join(' ')),
    hints: [
      `Say the rule in words first, then look for the option that does the same steps in the same order. Brackets come first, then ${tk('*')} and ${tk(langNotes(lang).intDiv)}, then ${tk('+')} and ${tk('-')}.`,
      `Check each option with the first example: ${tk(vn(a, lang))} = ${pairs[0][0]} and ${tk(vn(b, lang))} = ${pairs[0][1]} must give ${tests[0].expect}. Then confirm with the second example.`,
    ] });
}

// Two-part: def scale(n): return n * K; def score(n): return scale(n) + ___; print(score(A)); print(score(B))
MAKE.fnChain = (p, X) => program([
  S.fn(p.f1, [p.par], [S.return(E.bin('*', V(p.par), p.K))], 'int'),
  S.fn(p.f2, [p.par], [S.return(E.bin(p.op, E.call(p.f1, [V(p.par)]), X))], 'int'),
], [S.print(E.call(p.f2, [p.A])), S.print(E.call(p.f2, [p.B]))]);
function fnChain(rng, lang) {
  const f1 = rng.pick(['scale', 'times_k', 'base_of']), f2 = rng.pick(['score_of', 'total_of', 'points_of', 'price_of']), par = rng.pick(['n', 'x', 'qty']);
  const op = rng.pick(['+', '-']), K = rng.int(2, 6), [A, B] = distinctInts(rng, 2, 2, 12), ans = rng.int(2, 20);
  const t1 = op === '+' ? A * K + ans : A * K - ans, t2 = op === '+' ? B * K + ans : B * K - ans;
  const p = { f1, f2, par, op, K, A, B };
  const m = { t: 'fnChain', p };
  const prog = MAKE.fnChain(p, bl());
  return blankOutputQ({ m, solution: ans, lo: -80, hi: 200, spec: { out: [String(t1)] }, outLine: 1, outAnswer: t2, lang,
    prompt: `The first line this program prints is ${tk(t1)}.\n\n${code(prog, lang)}`,
    askBlank: `Which whole number fills the blank ${tk(BLANK)}?`,
    askOut: 'What does the second line print?',
    explanation: steps(
      `The first line comes from ${tk(callText(prog, f2, [A], lang))}, which calls ${tk(callText(prog, f1, [A], lang))}: that returns ${A} × ${K} = ${A * K}.`,
      `Then ${A * K} ${op === '+' ? '+' : '−'} ${tk(BLANK)} = ${t1}.`,
      op === '+' ? `The blank is ${t1} − ${A * K} = **${ans}**.` : `The blank is ${A * K} − ${t1} = **${ans}**.`,
      `The second line comes from ${tk(callText(prog, f2, [B], lang))}: ${tk(callText(prog, f1, [B], lang))} returns ${B} × ${K} = ${B * K}.`,
      `${B * K} ${op === '+' ? '+' : '−'} ${ans} = **${t2}**.`),
    // (when A × K happens to equal the blank, the hint names the product without working it out)
    hintBlank: A * K === ans
      ? `Follow the first call, ${tk(callText(prog, f2, [A], lang))}: it calls ${tk(callText(prog, f1, [A], lang))}, which returns ${A} × ${K}. ` +
        `Work that out, then find what must be ${op === '+' ? 'added to it' : 'taken away from it'} to give ${t1}.`
      : `Follow the first call, ${tk(callText(prog, f2, [A], lang))}: it calls ${tk(callText(prog, f1, [A], lang))}, which returns ${A} × ${K} = ${A * K}. ` +
        `Then ${A * K} ${op === '+' ? '+' : '−'} ${tk(BLANK)} = ${t1}.`,
    hintOut: `The second call is ${tk(callText(prog, f2, [B], lang))}: ${tk(callText(prog, f1, [B], lang))} returns ${B} × ${K} = ${B * K}. Then ${op === '+' ? 'add' : 'subtract'} the same blank value as before.` });
}

// def f(n): total = INIT; for i in range(1, n + 1): ____; return total
MAKE.fnBody = (p, st) => program([S.fn(p.fn, [p.par], [
  S.decl(p.t, p.init), S.forRange(p.i, 1, E.bin('+', V(p.par), 1), 1, [{ ...st, id: 'fill' }]), S.return(V(p.t)),
], 'int')], []);
function fnBodyLine(rng, lang) {
  const par = rng.pick(['n', 'top', 'last']), t = rng.pick(['total', 'result', 'acc']), i = rng.pick(['i', 'k']);
  const T = t, I = V(i);
  const goals = [
    { fn: 'sum_to', init: 0, words: `the sum 1 + 2 + … + ${tk(par)}`, st: S.augAssign(T, '+', I), f: n => n * (n + 1) / 2 },
    { fn: 'product_to', init: 1, words: `the product 1 × 2 × … × ${tk(par)}`, st: S.augAssign(T, '*', I), f: n => { let r = 1; for (let k = 2; k <= n; k++) r *= k; return r; } },
    { fn: 'squares_to', init: 0, words: `the sum of the squares 1×1 + 2×2 + … + ${tk(par)}×${tk(par)}`, st: S.augAssign(T, '+', E.bin('*', I, I)), f: n => n * (n + 1) * (2 * n + 1) / 6 },
    { fn: 'doubles_to', init: 0, words: `the sum 2 + 4 + … + 2×${tk(par)}`, st: S.augAssign(T, '+', E.bin('*', I, 2)), f: n => n * (n + 1) },
  ];
  const g = rng.int(0, goals.length - 1), goal = goals[g];
  const pool = [...goals.filter((_, k) => k !== g).map(x => x.st), S.augAssign(T, '+', 1), S.assign(T, I), S.augAssign(T, '+', V(par)), S.assign(T, E.bin('+', V(T), 1))];
  const [a, b] = distinctInts(rng, 2, 3, 6);
  const tests = [a, b].map(n => ({ entry: goal.fn, args: [n], expect: goal.f(n) }));
  const p = { fn: goal.fn, par, t, i, init: goal.init };
  const m = { t: 'fnBody', p };
  const full = MAKE.fnBody(p, goal.st);
  const renderOpt = (o, l) => renderStmtLine(o, l, { program: full, fn: goal.fn });
  const words = goal.words.replace(new RegExp('`' + par + '`', 'g'), tk(vn(par, lang)));
  return choiceQ({ rng, m, lang, correct: goal.st, pool, spec: { tests }, renderOpt,
    prompt: `${tk(fnName(goal.fn, lang))} should return ${words}. For example: ${examplesText(full, goal.fn, tests, lang)}. Which line fills the blank ${tk(BLANK)}?\n\n${codeLineBlank(full, lang, 'fill')}`,
    show: showCall(full, goal.fn, lang),
    explain: (opts, ci) => steps(
      `${tk(vn(i, lang))} runs from 1 to ${tk(vn(par, lang))} (${endPlusOne(par, lang)}), and ${tk(vn(t, lang))} starts at ${goal.init}.`,
      `The call ${tk(callText(full, goal.fn, [a], lang))} must return ${tests[0].expect}: after each pass ${tk(vn(t, lang))} should be ${Array.from({ length: a }, (_, k) => goal.f(k + 1)).join(', ')}.`,
      `${tk(renderOpt(opts[ci], lang))} builds exactly those values.`,
      `The others build other values: ` + opts.filter((_, k) => k !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, { tests }, lang, showCall(full, goal.fn, lang))}.`).join(' ')),
    hints: [
      `${tk(vn(i, lang))} runs from 1 to ${tk(vn(par, lang))} (${endPlusOne(par, lang)}), and ${tk(vn(t, lang))} starts at ${goal.init}.`,
      `Trace ${tk(callText(full, goal.fn, [a], lang))}, which should return ${tests[0].expect}: for each option, write down ${tk(vn(t, lang))} after ${tk(vn(i, lang))} = 1, 2, 3, … and see which one ends on ${tests[0].expect}.`,
    ] });
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Expert: longer programs, working backwards, edge cases. Multi-part where it fits.
// These makers are only reached from the expert cells, so easy/medium/hard never change.
// ═════════════════════════════════════════════════════════════════════════════════════════════

// Multi-part question from parts in order. Kinds:
//   blank  { solution, spec, smallest, floor, lo, hi }  a number for the blank (checked like numberQ)
//   choice { correct, pool, spec, renderOpt }           pick what fills the blank (checked like choiceQ)
//   output { line }                                     what printed line `line` shows once the blank
//                                                       holds the blank/choice answer above
// explanation may be a function (opts, correctIndex) when there is a choice part.
function multiQ({ rng, m, lang, prompt, explanation, parts }) {
  const metaParts = {}, out = [];
  let fill = null, opts = null, ci = -1;
  for (const pt of parts) {
    const base = { id: pt.id, label: pt.label, ask: pt.ask, ...(pt.hint ? { hint: pt.hint } : {}) };
    if (pt.kind === 'blank') {
      const bp = { kind: 'blank', spec: pt.spec, smallest: !!pt.smallest, floor: pt.floor || 0 };
      checkBlank(m, bp, pt.solution, pt.lo, pt.hi);
      fill = E.int(pt.solution);
      metaParts[pt.id] = bp;
      out.push({ ...base, answerType: 'number', answer: pt.solution, tolerance: 0 });
    } else if (pt.kind === 'choice') {
      ({ opts, correctIndex: ci } = pickOptions(rng, m, pt.correct, pt.pool, pt.spec, pt.renderOpt, lang));
      fill = pt.correct;
      const choices = opts.map(o => tk(pt.renderOpt(o, lang)));
      metaParts[pt.id] = { kind: 'choice', spec: pt.spec, opts };
      const cw = pt.show ? choiceWhyFor(choices, opts, ci, o => whyWrong(m, o, pt.spec, lang, pt.show)) : {};
      out.push({ ...base, answerType: 'choice', answer: choices[ci], choices, ...(Object.keys(cw).length ? { choiceWhy: cw } : {}) });
    } else {
      const op = { kind: 'output', line: pt.line, fill };
      const r = exec(buildWith(m, fill) || program());
      const val = r.ok ? toInt(r.output[pt.line]) : null;
      if (val === null || !partOk(m, op, null, val)) throw new Error(`template ${m.t}: output part failed`);
      metaParts[pt.id] = op;
      out.push({ ...base, answerType: 'number', answer: val, tolerance: 0 });
    }
  }
  return {
    prompt, answerType: 'multi', lang, parts: out,
    explanation: typeof explanation === 'function' ? explanation(opts, ci) : explanation,
    meta: { t: m.t, p: m.p, lang, parts: metaParts },
  };
}
const divOp = lang => langNotes(lang).intDiv;
// Why a loop to `n` is written with an end of n + 1 (Lua's limit is n itself).
const endPlusOne = (par, lang) => (isLua(lang) ? rangeText(lang) : `the end is ${tk(vn(par, lang))} + 1 because ${rangeText(lang)}`);

// ── Expressions (expert) ──────────────────────────────────────────────────────────────────────

// x = ___; y = x*K + C | (x + C)*K; z = y / D; w = y - z*D | z*M + y % D; print(z); print(w)
MAKE.exprChain = (p, X) => {
  const x = V(p.x), y = V(p.y), z = V(p.z);
  const yv = p.shape === 0 ? E.bin('+', E.bin('*', x, p.K), p.C) : E.bin('*', E.bin('+', x, p.C), p.K);
  const wv = p.wshape === 0 ? E.bin('-', y, E.bin('*', z, p.D)) : E.bin('+', E.bin('*', z, p.M), E.bin('%', y, p.D));
  return program([], [S.decl(p.x, X, 'int'), S.decl(p.y, yv, null, 'ly'), S.decl(p.z, E.bin('/', y, p.D)), S.decl(p.w, wv, null, 'lw'), S.print(z), S.print(V(p.w))]);
};
const chainJs = (p, x) => {
  const y = p.shape === 0 ? x * p.K + p.C : (x + p.C) * p.K, z = Math.floor(y / p.D);
  return { y, z, w: p.wshape === 0 ? y - z * p.D : z * p.M + (y % p.D) };
};
function exprChain(rng, lang) {
  const [x, y, z, w] = rng.pick([['start', 'scaled', 'groups', 'left_over'], ['given_n', 'grown', 'boxes', 'spare'],
    ['base', 'mid', 'teams', 'extra'], ['amount', 'step_one', 'rows', 'rest']]);
  const shape = rng.int(0, 1), wshape = rng.int(0, 1);
  const K = rng.int(2, 7), C = rng.int(1, 15), D = rng.int(3, 9), M = rng.int(2, 9), x0 = rng.int(4, 30);
  const p = { x, y, z, w, shape, wshape, K, C, D, M };
  const z0 = chainJs(p, x0).z;
  let ans = 0;
  while (chainJs(p, ans).z !== z0) ans++;
  if (ans === 0) throw new Error('exprChain: trivial');
  const { y: y1, w: w1 } = chainJs(p, ans);
  const m = { t: 'exprChain', p };
  const prog = MAKE.exprChain(p, bl());
  const R = render(MAKE.exprChain(p, E.int(ans)), lang);
  const yLine = lineAt(R, 'ly'), wLine = lineAt(R, 'lw');
  const yWords = shape === 0 ? `${tk(vn(x, lang))} × ${K} + ${C}` : `(${tk(vn(x, lang))} + ${C}) × ${K}`;
  const lowY = z0 * D, highY = z0 * D + D - 1;
  return multiQ({ rng, m, lang,
    prompt: `The first line this program prints is ${tk(z0)}.\n\n${code(prog, lang)}`,
    explanation: steps(
      intDivNote(lang),
      `${tk(vn(z, lang))} is ${tk(divText(vn(y, lang), D, lang))} and prints ${z0}, so ${tk(vn(y, lang))} is somewhere from ${z0} × ${D} = ${lowY} to ${highY}.`,
      `${tk(vn(y, lang))} = ${yWords}. Work backwards: the smallest ${tk(vn(x, lang))} (0 or more) that makes it at least ${lowY} is **${ans}**.`,
      `With ${ans}, ${tk(vn(y, lang))} = ${y1} and ${tk(vn(z, lang))} = ${z0}.`,
      `Then ${tk(wLine)} gives **${w1}**, the second line.`),
    parts: [
      { kind: 'blank', id: 'blank', label: 'Blank', ask: `What is the smallest whole number (0 or more) that can fill the blank ${tk(BLANK)}?`,
        solution: ans, smallest: true, floor: 0, spec: { out: [String(z0)], prefix: true },
        hint: `Work backwards. ${tk(vn(z, lang))} = ${tk(divText(vn(y, lang), D, lang))} drops the remainder, so it is ${z0} for every ${tk(vn(y, lang))} from ${lowY} to ${highY}. ` +
          `${tk(vn(y, lang))} is ${yWords}: find the smallest ${tk(vn(x, lang))} that brings it up to ${lowY} or more.` },
      { kind: 'output', id: 'output', label: 'Output', ask: 'With that smallest value in the blank, what does the second line print?', line: 1,
        hint: `Put your blank in and go line by line: ${tk(yLine)}, then ${tk(vn(z, lang))}, then ${tk(wLine)}. ` +
          `${wshape === 0 ? `${tk(`${vn(y, lang)} - ${vn(z, lang)} * ${D}`)} is what is left after taking out whole groups of ${D}.` : `${tk('%')} gives the remainder.`}` },
    ] });
}

// n = ___ (100 or more); split into hundreds, tens, units; print(f(h,t,u)); print(reversed)
MAKE.exprDigits = (p, X) => {
  const n = V(p.n), h = V(p.h), t = V(p.t), u = V(p.u);
  const first = p.f === 0 ? E.bin('+', E.bin('+', h, t), u) : p.f === 1 ? E.bin('+', E.bin('*', h, u), t) : E.bin('-', E.bin('+', E.bin('*', h, 10), u), t);
  return program([], [
    S.decl(p.n, X, 'int'), S.decl(p.h, E.bin('/', n, 100)), S.decl(p.t, E.bin('%', E.bin('/', n, 10), 10)), S.decl(p.u, E.bin('%', n, 10)),
    S.print(first), S.print(E.bin('+', E.bin('+', E.bin('*', u, 100), E.bin('*', t, 10)), h)),
  ]);
};
const digitsJs = (f, n) => {
  const h = Math.floor(n / 100), t = Math.floor(n / 10) % 10, u = n % 10;
  return { h, t, u, first: f === 0 ? h + t + u : f === 1 ? h * u + t : h * 10 + u - t, rev: u * 100 + t * 10 + h };
};
function exprDigits(rng, lang) {
  const n = rng.pick(['code', 'number', 'pin', 'ticket']);
  const [h, t, u] = rng.pick([['hundreds', 'tens', 'units'], ['h', 't', 'u'], ['top', 'mid', 'low']]);
  const f = rng.int(0, 2), n0 = rng.int(101, 999);
  const target = digitsJs(f, n0).first;
  let ans = 100;
  while (digitsJs(f, ans).first !== target) ans++;
  if (ans === 100) throw new Error('exprDigits: trivial');
  const d = digitsJs(f, ans);
  const p = { n, h, t, u, f };
  const m = { t: 'exprDigits', p };
  const prog = MAKE.exprDigits(p, bl());
  const R = render(prog, lang);
  const firstLine = R.lines.find(l => /print|WriteLine|cout|println|console\.log|Println/.test(l)).trim();
  const H = tk(vn(h, lang)), T = tk(vn(t, lang)), U = tk(vn(u, lang));
  const rule = f === 0 ? `${H} + ${T} + ${U}` : f === 1 ? `${H} × ${U} + ${T}` : `${H} × 10 + ${U} − ${T}`;
  return multiQ({ rng, m, lang,
    prompt: `The first line this program prints is ${tk(target)}.\n\n${code(prog, lang)}`,
    explanation: steps(
      `${intDivNote(lang)} So ${H} is the hundreds digit, ${T} the tens digit and ${U} the units digit of ${tk(vn(n, lang))}.`,
      `The first line is ${rule}, which must be ${target}.`,
      `Counting up from 100, the first number that works is **${ans}**: ${d.h}, ${d.t}, ${d.u} give ${f === 0 ? `${d.h} + ${d.t} + ${d.u}` : f === 1 ? `${d.h} × ${d.u} + ${d.t}` : `${d.h} × 10 + ${d.u} − ${d.t}`} = ${target}.`,
      `The second line puts the digits in reverse order: ${d.u} × 100 + ${d.t} × 10 + ${d.h} = **${d.rev}**.`),
    parts: [
      { kind: 'blank', id: 'blank', label: 'Blank', ask: `What is the smallest whole number (100 or more) that can fill the blank ${tk(BLANK)}?`,
        solution: ans, smallest: true, floor: 100, spec: { out: [String(target)], prefix: true },
        hint: `${tk(divText(vn(n, lang), 100, lang))} is the hundreds digit, ${tk(`${divText(vn(n, lang), 10, lang)} % 10`)} the tens digit and ${tk(`${vn(n, lang)} % 10`)} the units digit. ` +
          `The first line ${tk(firstLine)} is ${rule} = ${target}. Keep the hundreds digit as small as you can, then the tens digit.` },
      { kind: 'output', id: 'output', label: 'Output', ask: 'With that smallest value in the blank, what does the second line print?', line: 1,
        hint: `Split your number into its three digits. The second line builds ${U} × 100 + ${T} × 10 + ${H}: the digits in reverse order.` },
    ] });
}

// ── Conditionals (expert) ─────────────────────────────────────────────────────────────────────

// def f(n): if ___: return both; elif n % A == 0: wa; elif n % B == 0: wb; else none
// main: count how many i in 1..N-1 give wa
MAKE.condFizz = (p, X) => {
  const n = V(p.par), mult = k => E.bin('==', E.bin('%', n, k), 0);
  const f = S.fn(p.fn, [p.par], [S.if(X, [S.return(E.str(p.both))],
    [[mult(p.A), [S.return(E.str(p.wa))]], [mult(p.B), [S.return(E.str(p.wb))]]], [S.return(E.str(p.none))])], 'str');
  return program([f], [S.decl(p.c, 0),
    S.forRange(p.i, 1, p.N, 1, [S.if(E.bin('==', E.call(p.fn, [V(p.i)]), E.str(p.wa)), [S.augAssign(p.c, '+', 1)])]),
    S.print(V(p.c))]);
};
function condFizz(rng, lang) {
  const [A, B] = rng.pick([[4, 6], [6, 8], [6, 9], [4, 10], [6, 10], [8, 12], [9, 12], [10, 15], [6, 15], [4, 14], [3, 5], [2, 7], [3, 4], [5, 6]]);
  const [wa, wb, both] = rng.pick([['fizz', 'buzz', 'fizzbuzz'], ['red', 'blue', 'purple'], ['ping', 'pong', 'pingpong'], ['tick', 'tock', 'ticktock'], ['hot', 'cold', 'warm']]);
  const fn = rng.pick(['label_for', 'tag_of', 'sort_out', 'classify']), par = rng.pick(['n', 'num', 'k']);
  const c = rng.pick(['count', 'tally', 'hits']), i = rng.pick(['i', 'x', 'step']);
  const L = lcm(A, B), N = rng.int(Math.max(20, L + 2), 60);
  const none = 'plain';
  const label = n => (n % A === 0 && n % B === 0 ? both : n % A === 0 ? wa : n % B === 0 ? wb : none);
  let other = 1;
  while (label(other) !== none) other++;
  const xs = [...new Set([A, B, L, other, ...(A * B <= 99 ? [A * B] : [])])].sort((a, b) => a - b);
  const tests = xs.map(x => ({ entry: fn, args: [x], expect: label(x) }));
  const p = { fn, par, A, B, wa, wb, both, none, c, i, N };
  const m = { t: 'condFizz', p };
  const prog = MAKE.condFizz(p, bl());
  const P = V(par), mult = k => E.bin('==', E.bin('%', P, k), 0), notMult = k => E.bin('!=', E.bin('%', P, k), 0);
  const correct = E.and(mult(A), mult(B));
  const pool = [E.or(mult(A), mult(B)), mult(A * B), mult(A + B), E.and(mult(A), notMult(B)), mult(A), mult(B), E.not(E.and(mult(A), mult(B)))];
  const renderOpt = (o, l) => renderExpr(o, l, { program: prog, fn });
  const count = Array.from({ length: N - 1 }, (_, k) => k + 1).filter(k => label(k) === wa).length;
  const notes = langNotes(lang), F = tk(fnName(fn, lang));
  return multiQ({ rng, m, lang,
    prompt: `${F} should return ${tk(`"${both}"`)} for multiples of both ${A} and ${B}, ${tk(`"${wa}"`)} for other multiples of ${A}, ` +
      `${tk(`"${wb}"`)} for other multiples of ${B}, and ${tk(`"${none}"`)} otherwise. For example: ${examplesText(prog, fn, tests, lang)}.\n\n${code(prog, lang)}`,
    explanation: (opts, ci) => steps(
      `The checks run top to bottom and the first true one wins, so the "both" test has to come first and needs both conditions joined with ${tk(notes.and)}: ${tk(renderOpt(opts[ci], lang))}.`,
      `The others get an example wrong: ` + opts.filter((_, k) => k !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, { tests }, lang, showCall(prog, fn, lang))}.`).join(' ') +
      (L < A * B ? ` Note that ${L}, not ${A * B}, is the smallest number that both ${A} and ${B} go into.` : ''),
      `The loop counts ${tk(`"${wa}"`)} for ${tk(vn(i, lang))} from 1 to ${N - 1}: multiples of ${A} that are not multiples of ${B}.`,
      `Those values are ${Array.from({ length: N - 1 }, (_, k) => k + 1).filter(k => label(k) === wa).join(', ')}.`,
      `That is **${count}** values, so the program prints ${count}.`),
    parts: [
      { kind: 'choice', id: 'cond', label: 'Condition', ask: `Which condition fills the blank ${tk(BLANK)}?`, correct, pool, spec: { tests }, renderOpt, show: showCall(prog, fn, lang),
        hint: `Only the first true branch runs. The blank must be true exactly for numbers that ${A} and ${B} both go into. Check ${L}: it should give ${tk(`"${label(L)}"`)}.` },
      { kind: 'output', id: 'output', label: 'Output', ask: 'With the right condition in place, what does the program print?', line: 0,
        hint: `The loop counts the values of ${tk(vn(i, lang))} from 1 to ${N - 1} that get ${tk(`"${wa}"`)}: multiples of ${A}, but not the ones that are also multiples of ${B} (those get ${tk(`"${both}"`)}). List the multiples of ${A} first, then cross some out.` },
    ] });
}

// def zone(n): n < A → 1; n <= ___ and even → 2; n > C → 3; else 4. Count 4s over 0..N-1; print zone(V).
MAKE.condZones = (p, X) => {
  const n = V(p.par);
  const f = S.fn(p.fn, [p.par], [S.if(E.bin('<', n, p.A), [S.return(1)],
    [[E.and(E.bin('<=', n, X), E.bin('==', E.bin('%', n, 2), 0)), [S.return(2)]], [E.bin('>', n, p.C), [S.return(3)]]], [S.return(4)])], 'int');
  return program([f], [S.decl(p.c, 0),
    S.forRange(p.i, 0, p.N, 1, [S.if(E.bin('==', E.call(p.fn, [V(p.i)]), 4), [S.augAssign(p.c, '+', 1)])]),
    S.print(V(p.c)), S.print(E.call(p.fn, [p.V]))]);
};
function condZones(rng, lang) {
  const fn = rng.pick(['zone_of', 'band_for', 'tier_of', 'bucket']), par = rng.pick(['n', 'num', 'size']);
  const c = rng.pick(['count', 'fours', 'tally']), i = rng.pick(['i', 'k', 'x']);
  const A = rng.int(5, 20), C = A + rng.int(12, 30), N = C + rng.int(5, 20), B0 = rng.int(A + 2, C - 2), V0 = rng.int(A - 2, C + 2);
  const zone = (n, b) => (n < A ? 1 : n <= b && n % 2 === 0 ? 2 : n > C ? 3 : 4);
  const count = b => { let k = 0; for (let x = 0; x < N; x++) if (zone(x, b) === 4) k++; return k; };
  const target = count(B0);
  let ans = 0;
  while (count(ans) !== target) ans++;
  if (ans < A) throw new Error('condZones: trivial');
  const p = { fn, par, A, C, N, V: V0, c, i };
  const m = { t: 'condZones', p };
  const prog = MAKE.condZones(p, bl());
  const Pn = tk(vn(par, lang)), notes = langNotes(lang);
  const evens = []; for (let x = A; x <= ans; x++) if (x % 2 === 0) evens.push(x);
  const zv = zone(V0, ans);
  return multiQ({ rng, m, lang,
    prompt: `The first line this program prints is ${tk(target)}.\n\n${code(prog, lang)}`,
    explanation: steps(
      `A 4 comes only from ${A} to ${C}: below ${A} returns 1 and above ${C} returns 3. That is ${C - A + 1} numbers.`,
      `The ${tk(notes.elseIf)} for 2 takes the even ones up to the blank, so ${C - A + 1} − ${target} = ${C - A + 1 - target} even numbers must be taken: ${evens.join(', ')}.`,
      `The smallest blank that reaches ${evens[evens.length - 1]} is **${ans}** (${ans + 1} would work too, because ${ans + 1} is odd).`,
      `${tk(callText(prog, fn, [V0], lang))}: ${V0 < A ? `${V0} is below ${A}, so 1` : V0 <= ans && V0 % 2 === 0 ? `${V0} is even and at most ${ans}, so 2` : V0 > C ? `${V0} is above ${C}, so 3` : `${V0} gets past every check, so 4`}.`,
      `The second line is **${zv}**.`),
    parts: [
      { kind: 'blank', id: 'blank', label: 'Blank', ask: `What is the smallest whole number (0 or more) that can fill the blank ${tk(BLANK)}?`,
        solution: ans, smallest: true, floor: 0, spec: { out: [String(target)], prefix: true },
        hint: `Branches are checked in order. ${Pn} below ${A} returns 1 and above ${C} returns 3, so a 4 can only come from ${A} to ${C}. ` +
          `The 2-branch steals the even numbers from ${A} up to the blank. How many must it steal to leave ${target}? Which even number is the last one stolen?` },
      { kind: 'output', id: 'output', label: 'Output', ask: 'With that smallest value in the blank, what does the second line print?', line: 1,
        hint: `Run ${tk(callText(prog, fn, [V0], lang))} through the checks from the top, with your blank in place. The first true check decides.` },
    ] });
}

// ── Loops (expert) ────────────────────────────────────────────────────────────────────────────

// for i in range(1, ___): for j in range(i + 1, N): if i OP j > LIM: break; pairs += 1; last = i OP j
MAKE.nestedBreak = (p, X) => {
  const ij = () => E.bin(p.op, V(p.i), V(p.j));
  return program([], [S.decl(p.c, 0), S.decl(p.last, 0),
    S.forRange(p.i, 1, p.lua ? E.bin('+', X, 1) : X, 1, [S.forRange(p.j, E.bin('+', V(p.i), 1), p.N, 1, [
      S.if(E.bin('>', ij(), p.LIM), [S.break()]), S.augAssign(p.c, '+', 1), S.assign(p.last, ij())])]),
    S.print(V(p.c)), S.print(V(p.last))]);
};
function nestedBreak(rng, lang) {
  const c = rng.pick(['pairs', 'count', 'found']), last = rng.pick(['last', 'latest', 'final_val']);
  const [i, j] = rng.pick([['i', 'j'], ['a', 'b'], ['row', 'col']]);
  const op = rng.pick(['*', '+']), N = rng.int(6, 10), LIM = op === '*' ? rng.int(15, 50) : rng.int(8, 16);
  const f = (a, b) => (op === '*' ? a * b : a + b);
  const row = a => { let k = 0; for (let b = a + 1; b < N; b++) { if (f(a, b) > LIM) break; k++; } return k; };
  const cands = [];
  for (let a = 2; a <= N - 2; a++) if (row(a - 1) >= 1 && row(a) >= 1) cands.push(a);
  if (!cands.length) throw new Error('nestedBreak: no candidates');
  const end = rng.pick(cands), lua = isLua(lang), ans = lua ? end - 1 : end;
  const rows = Array.from({ length: end - 1 }, (_, k) => row(k + 1)), total = rows.reduce((a, b) => a + b, 0);
  const li = end - 1, lj = li + rows[li - 1], lastVal = f(li, lj);
  const p = { c, last, i, j, op, N, LIM, ...(lua ? { lua } : {}) };
  const m = { t: 'nestedBreak', p };
  const prog = MAKE.nestedBreak(p, bl());
  const I = tk(vn(i, lang)), J = tk(vn(j, lang)), sym = op === '*' ? '×' : '+';
  return multiQ({ rng, m, lang,
    prompt: `The first line this program prints is ${tk(total)}.\n\n${code(prog, lang)}`,
    explanation: steps(
      `${rangeText(lang)}. For each ${I}, ${J} starts at ${I} + 1 and the inner loop stops (${tk('break')}) at the first ${J} where ${I} ${sym} ${J} is more than ${LIM}.`,
      `Pairs counted per ${I}: ` + rows.map((r, k) => `${I} = ${k + 1}: ${r}`).join('; ') + '.',
      lua
        ? `That adds up to ${total}, so ${I} must run from 1 to ${li} and the limit is **${ans}**. (A limit of ${ans + 1} would add the ${row(end)} pair${row(end) === 1 ? '' : 's'} for ${I} = ${end}.)`
        : `That adds up to ${total}, so ${I} must run from 1 to ${ans - 1} and the end is **${ans}**. (An end of ${ans + 1} would add the ${row(ans)} pair${row(ans) === 1 ? '' : 's'} for ${I} = ${ans}.)`,
      `The last pair counted is ${I} = ${li}, ${J} = ${lj}.`,
      `The second line is ${li} ${sym} ${lj} = **${lastVal}**.`),
    parts: [
      { kind: 'blank', id: 'blank', label: 'Blank', ask: `Which whole number fills the blank ${tk(BLANK)}?`,
        solution: ans, lo: -5, hi: N + 10, spec: { out: [String(total)], prefix: true },
        hint: `Count the pairs one value of ${I} at a time. For ${I} = 1, ${J} runs 2, 3, … up to ${N - 1}, but ${tk('break')} leaves the inner loop as soon as ${I} ${sym} ${J} is more than ${LIM}. ` +
          `Keep a running total; ${lua ? 'the outer loop includes its limit' : 'the outer loop stops before its end'} (${rangeText(lang)}).` },
      { kind: 'output', id: 'output', label: 'Output', ask: 'What does the second line print?', line: 1,
        hint: `${tk(vn(last, lang))} is overwritten by every pair that is counted, so it holds the value from the very last pair: the last ${J} that passed for the last ${I} that ran.` },
    ] });
}

// a = A; b = ___; steps = 0; while a < b: a += P (or a = a * 2); b -= Q; steps += 1; print(steps); print(b)
MAKE.whileTwo = (p, X) => program([], [
  S.decl(p.a, p.A), S.decl(p.b, X, 'int'), S.decl(p.s, 0),
  S.while(E.bin('<', V(p.a), V(p.b)), [p.mul ? S.assign(p.a, E.bin('*', V(p.a), 2)) : S.augAssign(p.a, '+', p.P), S.augAssign(p.b, '-', p.Q), S.augAssign(p.s, '+', 1)]),
  S.print(V(p.s)), S.print(V(p.b)),
]);
function whileTwo(rng, lang) {
  const [a, b] = rng.pick([['low', 'high'], ['left', 'right'], ['hare', 'goal'], ['climber', 'rope'], ['saved', 'target']]);
  const s = rng.pick(['steps', 'rounds', 'days', 'turns']);
  const mul = rng.next() < 0.35, A = mul ? rng.int(1, 4) : rng.int(0, 10), P = rng.int(2, 6), Q = rng.int(1, 5), b0 = rng.int(A + 15, A + 60);
  const sim = bv => { let x = A, y = bv, k = 0; while (x < y && k < 1000) { x = mul ? x * 2 : x + P; y -= Q; k++; } return { k, x, y }; };
  const T = sim(b0).k;
  let ans = 0;
  while (sim(ans).k !== T) ans++;
  const r = sim(ans);
  const trace = []; { let x = A, y = ans; trace.push(`${x}, ${y}`); while (x < y) { x = mul ? x * 2 : x + P; y -= Q; trace.push(`${x}, ${y}`); } }
  const p = { a, b, s, mul, A, P, Q };
  const m = { t: 'whileTwo', p };
  const prog = MAKE.whileTwo(p, bl());
  const Av = tk(vn(a, lang)), Bv = tk(vn(b, lang));
  const before = (() => { let x = A; for (let k = 0; k < T - 1; k++) x = mul ? x * 2 : x + P; return x; })();
  return multiQ({ rng, m, lang,
    prompt: `The first line this program prints is ${tk(T)}.\n\n${code(prog, lang)}`,
    explanation: steps(
      `The loop runs while ${Av} < ${Bv}. Each pass ${mul ? `doubles ${Av}` : `adds ${P} to ${Av}`} and takes ${Q} from ${Bv}.`,
      `For exactly ${T} passes, the check must still be true after ${T - 1} passes. Then ${Av} is ${before} and ${Bv} is the blank − ${(T - 1) * Q}.`,
      `So the blank must be more than ${before} + ${(T - 1) * Q} = ${before + (T - 1) * Q}: the smallest is **${ans}**. (The loop always stops after the next pass.)`,
      `With ${ans}, (${Av}, ${Bv}) goes ${trace.join(' → ')}.`,
      `The second line prints ${Bv}: **${r.y}**.`),
    parts: [
      { kind: 'blank', id: 'blank', label: 'Blank', ask: `What is the smallest whole number (0 or more) that can fill the blank ${tk(BLANK)}?`,
        solution: ans, smallest: true, floor: 0, spec: { out: [String(T)], prefix: true },
        hint: `The first line is how many passes ran. Both variables move every pass: ${Av} ${mul ? 'doubles' : `goes up by ${P}`}, ${Bv} goes down by ${Q}. ` +
          `For ${T} passes the condition ${tk(`${vn(a, lang)} < ${vn(b, lang)}`)} must still be true after ${T - 1} passes. Work out ${Av} at that point, and what ${Bv} is then in terms of the blank.` },
      { kind: 'output', id: 'output', label: 'Output', ask: 'With that smallest value in the blank, what does the second line print?', line: 1,
        hint: `Trace with your blank: write ${Av} and ${Bv} after every pass, and stop when ${tk(`${vn(a, lang)} < ${vn(b, lang)}`)} is false. The second line is the final ${Bv}.` },
    ] });
}

// ── Lists and strings (expert) ────────────────────────────────────────────────────────────────

// def longest(xs): best = 0; run = 0; for i in 1..len: if xs[i] CMP xs[i-1]: run += 1 else: ____; if run > best: best = run
MAKE.listRun = (p, st) => program([S.fn(p.fn, [{ name: p.xs, type: 'list' }], [
  S.decl(p.best, 0), S.decl(p.run, 0),
  S.forRange(p.i, 1, E.len(p.xs), 1, [
    S.if(E.bin(p.cmp, E.index(p.xs, V(p.i)), E.index(p.xs, E.bin('-', V(p.i), 1))), [S.augAssign(p.run, '+', 1)], [], [{ ...st, id: 'fill' }]),
    S.if(E.bin('>', V(p.run), V(p.best)), [S.assign(p.best, V(p.run))]),
  ]),
  S.return(V(p.best)),
], 'int')], [S.decl(p.data, E.list(p.items)), S.print(E.call(p.fn, [V(p.data)]))]);
function listRun(rng, lang) {
  const cmp = rng.pick(['>', '<']), fn = rng.pick(cmp === '>' ? ['longest_rise', 'rise_streak', 'best_climb'] : ['longest_drop', 'drop_streak', 'best_fall']);
  const xs = rng.pick(['xs', 'nums', 'temps', 'prices']), best = rng.pick(['best', 'record', 'top']), run = rng.pick(['run', 'streak', 'current']);
  const i = rng.pick(['i', 'k', 'pos']), data = rng.pick(['data', 'sample', 'week']);
  const mk = () => Array.from({ length: rng.int(7, 9) }, () => rng.int(1, 20));
  const lists = [mk(), mk(), mk()], items = mk();
  const ref = a => { let b = 0, r = 0; for (let k = 1; k < a.length; k++) { r = cmpJs(cmp, a[k], a[k - 1]) ? r + 1 : 0; b = Math.max(b, r); } return b; };
  const tests = lists.map(a => ({ entry: fn, args: [a], expect: ref(a) }));
  const p = { fn, xs, best, run, i, cmp, data, items };
  const m = { t: 'listRun', p };
  const correct = S.assign(run, 0);
  const pool = [S.assign(run, 1), S.assign(best, 0), S.augAssign(run, '-', 1), S.break(), ...(isLua(lang) ? [] : [S.continue()]), S.augAssign(run, '+', 1), S.assign(best, V(run))];
  const full = MAKE.listRun(p, correct);
  const renderOpt = (o, l) => renderStmtLine(o, l, { program: full, fn });
  const word = cmp === '>' ? 'bigger' : 'smaller';
  const ex = tests.map(t => `${tk(fnName(fn, lang))} returns ${t.expect} for ${t.args[0].join(', ')}`).join('; ');
  const ans = ref(items);
  return multiQ({ rng, m, lang,
    prompt: `${tk(fnName(fn, lang))} should return the most times in a row that a number is ${word} than the one before it. ` +
      `Examples: ${ex}.\n\n${codeLineBlank(full, lang, 'fill')}`,
    explanation: opts => steps(
      `${tk(vn(run, lang))} counts the current streak and ${tk(vn(best, lang))} keeps the longest one seen.`,
      `When a number is not ${word} than the one before, the streak is broken and must restart from nothing: ${tk(renderOpt(correct, lang))}.`,
      `The others fail an example: ` + opts.filter(o => o !== correct).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, { tests }, lang, t => `${t.args[0].join(', ')}`)}.`).join(' '),
      `Go through ${items.join(', ')} pair by pair: ${items.slice(1).map((v, k) => (cmpJs(cmp, v, items[k]) ? 'yes' : 'no')).join(', ')} (is each ${word} than the one before).`,
      `The longest unbroken run of yeses is **${ans}**.`),
    parts: [
      { kind: 'choice', id: 'line', label: 'Line', ask: `Which line fills the blank ${tk(BLANK)}?`, correct, pool, spec: { tests }, renderOpt, show: t => `${t.args[0].join(', ')}`,
        hint: `${tk(vn(run, lang))} is the current streak; ${tk(vn(best, lang))} remembers the longest. The blank runs when the streak is broken. ` +
          `Trace the first example and watch what ${tk(vn(run, lang))} must be on the next pass after a break.` },
      { kind: 'output', id: 'output', label: 'Output', ask: 'With the right line in place, what does the program print?', line: 0,
        hint: `Go through ${items.join(', ')} pair by pair: is each number ${word} than the one before? Count the longest unbroken run of yeses.` },
    ] });
}

// def is_mirror(word): for i in range(0, len(word) / 2): if ___: return "no"; return "yes"
MAKE.strMirror = (p, X) => program([S.fn(p.fn, [{ name: p.w, type: 'str' }], [
  S.forRange(p.i, p.lua ? 1 : 0, p.lua ? E.bin('+', E.bin('/', E.len(p.w), 2), 1) : E.bin('/', E.len(p.w), 2), 1, [S.if(X, [S.return(E.str(p.no))])]),
  S.return(E.str(p.yes)),
], 'str')], []);
const PALS = ['level', 'radar', 'rotor', 'refer', 'kayak', 'madam', 'civic', 'stats', 'tenet', 'racecar', 'noon', 'deed', 'peep', 'abba', 'sees', 'redder', 'boob'];
const SAME_ENDS = ['trust', 'eagle', 'dread', 'stairs', 'toast', 'tent', 'sauces', 'that', 'yearly', 'gang', 'roller', 'kick', 'needn'];
const PLAIN_WORDS = ['rocket', 'planet', 'bridge', 'window', 'summer', 'apple', 'garden', 'pencil', 'tunnel', 'castle'];
function strMirror(rng, lang) {
  const fn = rng.pick(['is_mirror', 'same_backwards', 'reads_both_ways']), w = rng.pick(['word', 'text']), i = rng.pick(['i', 'k', 'pos']);
  const [yes, no] = rng.pick([['yes', 'no'], ['mirror', 'plain'], ['match', 'differ']]);
  const ws = [rng.pick(PALS.filter(x => x.length % 2 === 1)), rng.pick(PALS.filter(x => x.length % 2 === 0)), rng.pick(SAME_ENDS), rng.pick(PLAIN_WORDS)];
  const order = rng.shuffle(ws);
  const tests = order.map(x => ({ entry: fn, args: [x], expect: [...x].reverse().join('') === x ? yes : no }));
  // (Lua) the loop runs i = 1 … #word // 2, so the 0-based position is i − 1: `word:sub(i, i)`
  const lua = isLua(lang);
  const p = { fn, w, i, yes, no, ...(lua ? { lua } : {}) };
  const m = { t: 'strMirror', p };
  const prog = MAKE.strMirror(p, bl());
  const I = lua ? E.bin('-', V(i), 1) : V(i), at = x => E.index(w, x), last = E.bin('-', E.len(w), 1);
  const correct = E.bin('!=', at(I), at(E.bin('-', last, I)));
  const pool = [E.bin('==', at(I), at(E.bin('-', last, I))), E.bin('!=', at(I), at(E.bin('-', E.len(w), I))), E.bin('!=', at(I), at(E.bin('+', I, 1))),
    E.bin('!=', at(0), at(last)), E.bin('!=', at(I), at(last)), E.bin('!=', at(E.bin('+', I, 1)), at(E.bin('-', last, I)))];
  const renderOpt = (o, l) => renderExpr(o, l, { program: prog, fn });
  const Wn = tk(vn(w, lang)), In = tk(vn(i, lang));
  return choiceQ({ rng, m, lang, correct, pool, spec: { tests }, renderOpt,
    prompt: `${tk(fnName(fn, lang))} should return ${tk(`"${yes}"`)} when ${Wn} reads the same backwards (like ${tk(`"${PALS[0]}"`)}), and ${tk(`"${no}"`)} otherwise. ` +
      `For example: ${examplesText(prog, fn, tests, lang)}. Which condition fills the blank ${tk(BLANK)}?\n\n${code(prog, lang)}`,
    show: showCall(prog, fn, lang),
    explain: (opts, ci) => steps(
      lua ? `Position ${In} from the front pairs with position length + 1 − ${In} from the back (Lua counts from 1, so the last letter is at the length, ${tk(`#${vn(w, lang)}`)}).`
        : `Position ${In} from the front pairs with position length − 1 − ${In} from the back (the last letter is at length − 1).`,
      `The loop only needs the first half, and returns ${tk(`"${no}"`)} at the first pair that differs.`,
      `So the condition is true when the two letters are different: ${tk(renderOpt(opts[ci], lang))}.`,
      `The others fail an example: ` + opts.filter((_, k) => k !== ci).map(o => `${tk(renderOpt(o, lang))} ${whyWrong(m, o, { tests }, lang, showCall(prog, fn, lang))}.`).join(' ')),
    hints: lua ? [
      `The loop walks ${In} through the first half of ${Wn}. Each letter must match its partner counted from the other end. For ${In} = 1 the partner is the last letter; what position is that?`,
      `Lua positions run from 1 to the length, so a partner at length + 2 − ${In} is one step past the end when ${In} = 1. Also watch the words whose first and last letters match but whose middle doesn't.`,
      `Check each option on every example, including the edges: ${order.map(x => `${tk(`"${x}"`)}`).join(', ')}.`,
    ] : [
      `The loop walks ${In} through the first half of ${Wn}. Each letter must match its partner counted from the other end. For ${In} = 0 the partner is the last letter; what position is that?`,
      `Positions run from 0 to length − 1, so a partner at length − ${In} is one step past the end when ${In} = 0. Also watch the words whose first and last letters match but whose middle doesn't.`,
      `Check each option on every example, including the edges: ${order.map(x => `${tk(`"${x}"`)}`).join(', ')}.`,
    ] });
}

// ── Functions (expert) ────────────────────────────────────────────────────────────────────────

// def f(n): if n <= ___: return BASE; return f(n - 1) * K + C | f(n - 1) + n * K ; print(f(A)); print(f(B))
MAKE.fnRecur = (p, X) => {
  const n = V(p.par), rec = E.call(p.fn, [E.bin('-', n, 1)]);
  return program([S.fn(p.fn, [p.par], [
    S.if(E.bin('<=', n, X), [S.return(p.base)]),
    S.return(p.shape === 0 ? E.bin('+', E.bin('*', rec, p.K), p.C) : E.bin('+', rec, E.bin('*', n, p.K))),
  ], 'int')], [S.print(E.call(p.fn, [p.A])), S.print(E.call(p.fn, [p.B]))]);
};
function fnRecur(rng, lang) {
  const fn = rng.pick(['grow', 'build_up', 'stack_of', 'layers']), par = rng.pick(['n', 'level', 'depth']);
  const shape = rng.int(0, 1), K = rng.int(2, shape === 0 ? 3 : 4), C = rng.int(1, 5), base = rng.int(1, 5);
  const A = rng.int(4, 7), ans = rng.int(1, A - 2), B = rng.pick([A - 1, A + 1, A + 2].filter(x => x > ans && x !== A));
  const f = (n, t) => (n <= t ? base : shape === 0 ? f(n - 1, t) * K + C : f(n - 1, t) + n * K);
  const t1 = f(A, ans), t2 = f(B, ans);
  const p = { fn, par, shape, K, C, base, A, B };
  const m = { t: 'fnRecur', p };
  const prog = MAKE.fnRecur(p, bl());
  const F = fnName(fn, lang), Pn = tk(vn(par, lang));
  const chain = []; for (let n = ans; n <= A; n++) chain.push(`${F}(${n}) = ${f(n, ans)}`);
  const rule = shape === 0 ? `${F}(${vn(par, lang)} - 1) * ${K} + ${C}` : `${F}(${vn(par, lang)} - 1) + ${vn(par, lang)} * ${K}`;
  return multiQ({ rng, m, lang,
    prompt: `The first line this program prints is ${tk(t1)}.\n\n${code(prog, lang)}`,
    explanation: steps(
      `The function calls itself with ${Pn} − 1 until ${Pn} is at most the blank, where it returns ${base}. Build the values from the bottom up.`,
      `The rule above the stopping point is ${tk(rule)}.`,
      `With the blank as **${ans}**: ${chain.join(', ')}.`,
      `${F}(${A}) = ${t1}, which matches the first line. Any other stopping point gives a different value.`,
      `The same rule gives ${F}(${B}) = **${t2}**.`),
    parts: [
      { kind: 'blank', id: 'blank', label: 'Blank', ask: `Which whole number fills the blank ${tk(BLANK)}?`,
        solution: ans, lo: -6, hi: A + 10, spec: { out: [String(t1)], prefix: true },
        hint: `Work from the bottom up. Where the recursion stops, the function returns ${base}. Each level above returns ${tk(rule)}. ` +
          `Try a stopping point, build ${F}(stop + 1), ${F}(stop + 2), … up to ${F}(${A}), and compare with ${t1}.` },
      { kind: 'output', id: 'output', label: 'Output', ask: 'What does the second line print?', line: 1,
        hint: `The blank is the same for every call. ${B > A ? `Carry on from ${F}(${A}) = ${t1} for ${B - A} more level${B - A === 1 ? '' : 's'}.` : `${F}(${B}) is one of the values you built on the way up to ${F}(${A}).`}` },
    ] });
}

// digit_sum helper; count_hits(lo, hi) counts k in [lo, hi) with digit_sum(k) == ___
MAKE.fnHelper = (p, X) => program([
  S.fn(p.f1, [p.n], [S.decl(p.t, 0), S.while(E.bin('>', V(p.n), 0), [S.augAssign(p.t, '+', E.bin('%', V(p.n), 10)), S.augAssign(p.n, '/', 10)]), S.return(V(p.t))], 'int'),
  S.fn(p.f2, ['lo', 'hi'], [S.decl(p.c, 0),
    S.forRange(p.k, V('lo'), V('hi'), 1, [S.if(E.bin('==', E.call(p.f1, [V(p.k)]), X), [S.augAssign(p.c, '+', 1)])]), S.return(V(p.c))], 'int'),
], [S.print(E.call(p.f2, [p.A1, p.B1])), S.print(E.call(p.f2, [p.A2, p.B2]))]);
const dsum = n => String(n).split('').reduce((a, ch) => a + Number(ch), 0);
function fnHelper(rng, lang) {
  const f1 = rng.pick(['digit_sum', 'sum_digits', 'add_digits']), f2 = rng.pick(['count_hits', 'how_many', 'count_sums']);
  const n = rng.pick(['n', 'num', 'rest']), t = rng.pick(['total', 'acc', 'sum_so_far']), c = rng.pick(['count', 'found', 'hits']), k = rng.pick(['k', 'x', 'v']);
  const A1 = rng.int(10, 80), B1 = A1 + rng.int(20, 50), A2 = rng.int(100, 400), B2 = A2 + rng.int(20, 60);
  const cnt = (d, a, b) => { let r = 0; for (let x = a; x < b; x++) if (dsum(x) === d) r++; return r; };
  const counts = Array.from({ length: 46 }, (_, j) => cnt(j - 5, A1, B1));
  const cands = [];
  for (let d = 1; d <= 27; d++) { const v = counts[d + 5]; if (v > 0 && counts.filter(x => x === v).length === 1) cands.push(d); }
  if (!cands.length) throw new Error('fnHelper: no unique digit sum');
  const ans = rng.pick(cands), c1 = cnt(ans, A1, B1), c2 = cnt(ans, A2, B2);
  const hits1 = []; for (let x = A1; x < B1; x++) if (dsum(x) === ans) hits1.push(x);
  const p = { f1, f2, n, t, c, k, A1, B1, A2, B2 };
  const m = { t: 'fnHelper', p };
  const prog = MAKE.fnHelper(p, bl());
  const F1 = fnName(f1, lang), call1 = callText(prog, f2, [A1, B1], lang), call2 = callText(prog, f2, [A2, B2], lang);
  return multiQ({ rng, m, lang,
    prompt: `The first line this program prints is ${tk(c1)}.\n\n${code(prog, lang)}`,
    explanation: steps(
      `${tk(F1)} adds up the digits of a number (${tk('% 10')} takes the last digit, ${tk(isJs(lang) ? `${vn(n, lang)} = Math.floor(${vn(n, lang)} / 10)` : `${divOp(lang)} 10`)} removes it).`,
      `${tk(call1)} counts the numbers from ${A1} to ${B1 - 1} (${rangeText(lang)}) whose digit sum equals the blank.`,
      `Tally the digit sums in that range: exactly ${c1} numbers have digit sum **${ans}**: ${hits1.join(', ')}.`,
      `No other digit sum is shared by exactly ${c1} of them, so the blank is **${ans}**.`,
      `${tk(call2)} counts digit sum ${ans} from ${A2} to ${B2 - 1}: **${c2}**.`),
    parts: [
      { kind: 'blank', id: 'blank', label: 'Blank', ask: `Which whole number fills the blank ${tk(BLANK)}?`,
        solution: ans, lo: -5, hi: 40, spec: { out: [String(c1)], prefix: true },
        hint: `${tk(F1)} returns the sum of the digits. ${tk(call1)} checks every number from ${A1} to ${B1 - 1}. ` +
          `Write down each number's digit sum and tally how often each sum appears: you want the sum that appears exactly ${c1} times.` },
      { kind: 'output', id: 'output', label: 'Output', ask: 'What does the second line print?', line: 1,
        hint: `Same blank, new range: count the numbers from ${A2} to ${B2 - 1} whose digits add up to your blank.` },
    ] });
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Write the line: type the missing expression (or build it from blocks)
// ═════════════════════════════════════════════════════════════════════════════════════════════
//
// Each template is a short function with ONE blank expression (a return value or a condition).
// plan(rng) draws everything (names, numbers, test inputs) without `lang`. Tests carry only inputs;
// the expected result always comes from the template's plain-JS `want`, never from codelang.
// The answer is the reference expression as rendered in the user's language (cut out of the
// rendered line, so context-dependent spellings such as Rust `as i64` match the full program).
// `accepts` lists genuine equivalents: other spacing around operators (`a+b`), flipped comparisons
// (`0 < n`), swapped `+`/`*` operands or `and` parts, `> 9` for `>= 10`, plus template `alts`
// (e.g. swapped helper arguments). Every equivalent is run against the tests before it is accepted,
// so a reordered `and` that would read past the end of a list is never accepted.
// The Blocks alternative is built from the same rendered answer (codelang blocksFor), with extra
// blocks taken from wrong versions (wrong operator, off-by-one, wrong function or variable).

const WL = {};
const WL_POOL = {
  easy: ['cmpLimit', 'pickItem', 'scale'],
  medium: ['lastItem', 'between', 'helperCall', 'divisible'],
  hard: ['endsCall', 'findWhile', 'countRise'],
  expert: ['clamp', 'digitRule', 'safeIndex'],
};
const WL_EXTRA = { easy: [0, 1], medium: [2, 3], hard: [4, 6], expert: [6, 10] };
const LIST_NAMES = ['xs', 'nums', 'items', 'values'];
const boolText = (b, L) => (L === 'python' ? (b ? 'True' : 'False') : String(b));
const FLIPOP = { '<': '>', '>': '<', '<=': '>=', '>=': '<=', '==': '==', '!=': '!=' };
const andWord = L => tk(langNotes(L).and);
const lenWord = (L, xs) => tk(langNotes(L).len.split(' (')[0].replace('xs', vn(xs, L)));

// helpers shared by templates: bigger(a, b) / smaller(a, b)
const at1 = (xs, i) => E.index(xs, E.bin('-', i, 1));
const pickFn = (name, op) => S.fn(name, ['a', 'b'], [S.if(E.bin(op, V('a'), V('b')), [S.return(V('a'))], [], [S.return(V('b'))])], 'int');

WL.cmpLimit = {
  plan(rng) {
    const th = rng.pick(THEMES), op = rng.pick(['>', '>=', '<', '<=']), K = rng.int(th.lo, th.hi);
    const up = op[0] === '>';
    const fn = `is_${up ? th.yes : th.no}`;
    return { fn, par: th.par, op, K, args: [K - 1, K, K + 1, K - rng.int(3, 9), K + rng.int(3, 9)].map(a => [a]) };
  },
  build: (p, X) => program([S.fn(p.fn, [p.par], [S.return(X, 'fill')], 'bool')], []),
  want: (p, [n]) => cmpJs(p.op, n, p.K),
  ref: p => E.bin(p.op, V(p.par), p.K),
  wrongs: p => [...['>', '>=', '<', '<='].filter(o => o !== p.op).map(o => E.bin(o, V(p.par), p.K)),
    E.bin(p.op, V(p.par), p.K + 1), E.bin(p.op, V(p.par), p.K - 1), E.bin(p.op, E.int(p.K), V(p.par))],
  ask: (p, L) => `${tk(`${fnName(p.fn, L)}(${vn(p.par, L)})`)} should return ${tk(boolText(true, L))} when ${tk(vn(p.par, L))} is ${CMP_WORDS[p.op]} ${p.K}, and ${tk(boolText(false, L))} otherwise.`,
  form: (p, L) => `Write one comparison of ${tk(vn(p.par, L))} with ${p.K}.`,
  hints: (p, L) => [
    `The value after ${tk('return')} is a comparison: it is ${tk(boolText(true, L))} or ${tk(boolText(false, L))} by itself, so no ${tk('if')} is needed.`,
    `"${CMP_WORDS[p.op]}" decides whether ${p.K} itself counts: "more than" and "less than" leave ${p.K} out, "at least" and "at most" include it. Check your comparison with ${tk(vn(p.par, L))} = ${p.K}.`,
  ],
};

WL.pickItem = {
  plan(rng) {
    const k = rng.int(0, 2), xs = rng.pick(LIST_NAMES);
    return { k, xs, fn: ['first_item', 'second_item', 'third_item'][k], args: [[distinctInts(rng, rng.int(4, 6), 10, 99)], [distinctInts(rng, rng.int(4, 6), 10, 99)]] };
  },
  build: (p, X) => program([S.fn(p.fn, [{ name: p.xs, type: 'list' }], [S.return(X, 'fill')], 'int')], []),
  want: (p, [xs]) => xs[p.k],
  ref: p => E.index(p.xs, p.k),
  wrongs: p => [E.index(p.xs, p.k + 1), ...[0, 1, 2, 3].filter(j => j !== p.k && j !== p.k + 1).map(j => E.index(p.xs, j)), E.len(p.xs)],
  ask: (p, L) => `${tk(`${fnName(p.fn, L)}(${vn(p.xs, L)})`)} should return the ${['first', 'second', 'third'][p.k]} item of the list ${tk(vn(p.xs, L))} (it always has at least 4 items).`,
  form: (p, L) => `Read the item by its position (index) in ${tk(vn(p.xs, L))}.`,
  hints: (p, L) => [
    isLua(L) ? 'In Lua, positions (indexes) start at 1, not 0: the first item is at position 1.' : 'Positions (indexes) start at 0, not 1: the first item is at position 0.',
    `Count along: which position holds the ${['first', 'second', 'third'][p.k]} item? Put that position in square brackets after the list name.`,
  ],
};

WL.scale = {
  plan(rng) {
    const kind = rng.int(0, 2), K = rng.int(2, 12);
    const [fn, par] = rng.pick([['cost_of', 'n'], ['score_for', 'hits'], ['seats_for', 'rows'], ['pay_for', 'hours']]);
    return { kind, K, fn, par, op: ['*', '+', '-'][kind], args: [rng.int(15, 40), rng.int(41, 90)].map(a => [a]) };
  },
  build: (p, X) => program([S.fn(p.fn, [p.par], [S.return(X, 'fill')], 'int')], []),
  want: (p, [n]) => (p.op === '*' ? n * p.K : p.op === '+' ? n + p.K : n - p.K),
  ref: p => E.bin(p.op, V(p.par), p.K),
  wrongs: p => [...['*', '+', '-', '/'].filter(o => o !== p.op).map(o => E.bin(o, V(p.par), p.K)), E.bin(p.op, V(p.par), p.K + 1)],
  ask: (p, L) => {
    const P = tk(vn(p.par, L));
    const words = p.op === '*' ? `${P} times ${p.K}` : p.op === '+' ? `${p.K} more than ${P}` : `${p.K} less than ${P}`;
    return `${tk(`${fnName(p.fn, L)}(${vn(p.par, L)})`)} should return ${words}.`;
  },
  form: (p, L) => `Use ${tk(vn(p.par, L))}, one operator and ${p.K}.`,
  hints: (p, L) => [
    `Work out one example by hand: with ${tk(vn(p.par, L))} = ${p.args[0][0]} the function must return ${WL.scale.want(p, p.args[0])}.`,
    'Which arithmetic operator turns that input into that result: `+`, `-`, `*` or `/`?',
  ],
};

WL.lastItem = {
  plan(rng) {
    const back = rng.int(1, 2), xs = rng.pick(LIST_NAMES);
    return { back, xs, fn: back === 1 ? 'last_item' : 'next_to_last',
      args: [[distinctInts(rng, rng.int(3, 4), 10, 99)], [distinctInts(rng, rng.int(5, 7), 10, 99)]] };
  },
  build: (p, X) => program([S.fn(p.fn, [{ name: p.xs, type: 'list' }], [S.return(X, 'fill')], 'int')], []),
  want: (p, [xs]) => xs[xs.length - p.back],
  ref: p => E.index(p.xs, E.bin('-', E.len(p.xs), p.back)),
  wrongs: p => [E.index(p.xs, E.len(p.xs)), E.index(p.xs, E.bin('-', E.len(p.xs), 3 - p.back)), E.bin('-', E.len(p.xs), p.back),
    E.index(p.xs, p.back), E.index(p.xs, E.bin('+', E.len(p.xs), p.back)), E.index(p.xs, E.bin('-', E.len(p.xs), 3))],
  ask: (p, L) => `${tk(`${fnName(p.fn, L)}(${vn(p.xs, L)})`)} should return the ${p.back === 1 ? 'last' : 'second-to-last'} item of any list ${tk(vn(p.xs, L))} (lists have at least 3 items, but any length).`,
  form: (p, L) => `Read the item by its index, worked out from the list's length.`,
  hints: (p, L) => [
    isLua(L) ? `Lua indexes run from 1 to the length, so the last item is at the length itself. In Lua the length is ${lenWord(L, p.xs)}.`
      : `Indexes run from 0 to length − 1. In this language the length is ${lenWord(L, p.xs)}.`,
    `The answer must work for ${p.args[0][0].length} items and for ${p.args[1][0].length} items, so you cannot write a fixed number: start from the length and take something away.`,
  ],
};

WL.between = {
  plan(rng) {
    const th = rng.pick(THEMES), A = rng.int(th.lo, th.hi), B = A + rng.int(4, 15), incl = rng.next() < 0.5;
    const fn = rng.pick(['in_range', 'is_valid', 'fits', 'is_ok']);
    return { fn, par: th.par, A, B, incl, args: [A - 1, A, A + 1, B - 1, B, B + 1, rng.int(A + 1, B - 1)].map(a => [a]) };
  },
  build: (p, X) => program([S.fn(p.fn, [p.par], [S.return(X, 'fill')], 'bool')], []),
  want: (p, [n]) => (p.incl ? n >= p.A && n <= p.B : n > p.A && n < p.B),
  ref: p => E.and(E.bin(p.incl ? '>=' : '>', V(p.par), p.A), E.bin(p.incl ? '<=' : '<', V(p.par), p.B)),
  wrongs: p => {
    const lo = p.incl ? '>=' : '>', hi = p.incl ? '<=' : '<', P = V(p.par);
    const lo2 = p.incl ? '>' : '>=', hi2 = p.incl ? '<' : '<=';
    return [E.or(E.bin(lo, P, p.A), E.bin(hi, P, p.B)), E.and(E.bin(lo2, P, p.A), E.bin(hi, P, p.B)), E.and(E.bin(lo, P, p.A), E.bin(hi2, P, p.B)),
      E.and(E.bin(lo, P, p.B), E.bin(hi, P, p.A)), E.and(E.bin(hi, P, p.A), E.bin(lo, P, p.B))];
  },
  extra: (p, L) => (L === 'python' ? [`${p.A} ${p.incl ? '<=' : '<'} ${p.par} ${p.incl ? '<=' : '<'} ${p.B}`] : []),
  ask: (p, L) => `${tk(`${fnName(p.fn, L)}(${vn(p.par, L)})`)} should return ${tk(boolText(true, L))} when ${tk(vn(p.par, L))} is ${p.incl ? `between ${p.A} and ${p.B}, including ${p.A} and ${p.B}` : `strictly between ${p.A} and ${p.B} (not ${p.A} or ${p.B} themselves)`}, and ${tk(boolText(false, L))} otherwise.`,
  form: (p, L) => `Write two comparisons joined with ${andWord(L)}, the ${p.A} check first.`,
  hints: (p, L) => [
    `Both things must be true at once: ${tk(vn(p.par, L))} is not too small AND not too big. In this language "and" is written ${andWord(L)}.`,
    `${p.incl ? `${p.A} and ${p.B} themselves count, so each comparison must include its limit` : `${p.A} and ${p.B} themselves do not count, so neither comparison may include its limit`}. Check your answer with ${tk(vn(p.par, L))} = ${p.A} and ${tk(vn(p.par, L))} = ${p.B}.`,
  ],
};

WL.helperCall = {
  plan(rng) {
    const A = rng.int(3, 9), Bv = rng.int(2, 9), K = rng.int(2, 15), par = rng.pick(['n', 'items', 'count']);
    return { A, B: Bv === A ? A + 1 : Bv, K, par, args: [rng.int(2, 6), rng.int(7, 12), rng.int(13, 20)].map(a => [a]) };
  },
  build: (p, X) => program([
    S.fn('price_of', [p.par], [S.return(E.bin('*', V(p.par), p.A))], 'int'),
    S.fn('weight_of', [p.par], [S.return(E.bin('*', V(p.par), p.B))], 'int'),
    S.fn('total_for', [p.par], [S.return(X, 'fill')], 'int')], []),
  want: (p, [n]) => n * p.A + p.K,
  ref: p => E.bin('+', E.call('price_of', [V(p.par)]), p.K),
  wrongs: p => {
    const P = V(p.par), pr = x => E.call('price_of', [x]);
    return [E.bin('+', E.call('weight_of', [P]), p.K), E.bin('-', pr(P), p.K), E.bin('+', pr(E.int(p.K)), P), E.bin('*', pr(P), p.K),
      E.call('price_of', [E.bin('+', P, p.K)]), E.bin('+', pr(P), P)];
  },
  ask: (p, L) => `${tk(`${fnName('total_for', L)}(${vn(p.par, L)})`)} should return the price of ${tk(vn(p.par, L))} items plus a delivery fee of ${p.K}. ${tk(fnName('price_of', L))} already works out the price of the items.`,
  form: (p, L) => `Call ${tk(fnName('price_of', L))}, then add the fee.`,
  hints: (p, L) => [
    `A call is the function name with the value it needs in brackets. Inside ${tk(fnName('total_for', L))}, the number of items is ${tk(vn(p.par, L))}.`,
    `Check with ${tk(vn(p.par, L))} = ${p.args[0][0]}: the items cost ${p.args[0][0]} × ${p.A} = ${p.args[0][0] * p.A}, and the total must be ${WL.helperCall.want(p, p.args[0])}.`,
  ],
};

WL.divisible = {
  plan(rng) {
    const K = rng.int(2, 9), fn = rng.pick(['is_multiple', 'splits_evenly', 'fits_rows']), par = rng.pick(['n', 'total', 'seats']);
    const args = [K * rng.int(2, 9), K * rng.int(10, 20), K * rng.int(2, 9) + 1, K * rng.int(2, 9) + K - 1, K];
    return { K, fn, par, args: args.map(a => [a]) };
  },
  build: (p, X) => program([S.fn(p.fn, [p.par], [S.return(X, 'fill')], 'bool')], []),
  want: (p, [n]) => n % p.K === 0,
  ref: p => E.bin('==', E.bin('%', V(p.par), p.K), 0),
  wrongs: p => {
    const P = V(p.par);
    return [E.bin('==', E.bin('%', P, p.K), 1), E.bin('==', E.bin('/', P, p.K), 0), E.bin('!=', E.bin('%', P, p.K), 0),
      E.bin('==', E.bin('%', P, p.K + 1), 0), E.bin('==', E.bin('%', P, p.K), p.K), E.bin('==', E.bin('-', P, p.K), 0)];
  },
  ask: (p, L) => `${tk(`${fnName(p.fn, L)}(${vn(p.par, L)})`)} should return ${tk(boolText(true, L))} when ${tk(vn(p.par, L))} divides exactly by ${p.K} (no remainder), and ${tk(boolText(false, L))} otherwise. ${tk(vn(p.par, L))} is never negative.`,
  form: (p, L) => `Use the remainder operator ${tk('%')} and compare the result.`,
  hints: (p, L) => [
    `${tk('a % b')} is the remainder after dividing a by b; for example ${p.K * 3 + 1} % ${p.K} is 1.`,
    `What is the remainder when a number divides exactly? Compare the remainder with that value using ${tk(langNotes(L).equals)}.`,
  ],
};

// Hard
const endsLists = rng => {
  const a = distinctInts(rng, rng.int(3, 5), 1, 99), b = distinctInts(rng, rng.int(5, 7), 1, 99);
  return [a, b];
};
WL.endsCall = {
  plan(rng) {
    const big = rng.next() < 0.5, xs = rng.pick(LIST_NAMES);
    let [a, b] = endsLists(rng);
    // the first list has the bigger value first, the second the bigger value last (and the reverse for smaller)
    if ((a[0] > a[a.length - 1]) !== big) a = a.slice().reverse();
    if ((b[0] < b[b.length - 1]) !== big) b = b.slice().reverse();
    return { big, xs, fn: big ? 'ends_max' : 'ends_min', args: [[a], [b]] };
  },
  build: (p, X) => program([pickFn('bigger', '>'), pickFn('smaller', '<'),
    S.fn(p.fn, [{ name: p.xs, type: 'list' }], [S.return(X, 'fill')], 'int')], []),
  want: (p, [xs]) => (p.big ? Math.max : Math.min)(xs[0], xs[xs.length - 1]),
  ref: p => E.call(p.big ? 'bigger' : 'smaller', [E.index(p.xs, 0), E.index(p.xs, E.bin('-', E.len(p.xs), 1))]),
  alts: p => [E.call(p.big ? 'bigger' : 'smaller', [E.index(p.xs, E.bin('-', E.len(p.xs), 1)), E.index(p.xs, 0)])],
  wrongs: p => {
    const f = p.big ? 'bigger' : 'smaller', g = p.big ? 'smaller' : 'bigger', xs = p.xs, L = E.len(xs);
    return [E.call(g, [E.index(xs, 0), E.index(xs, E.bin('-', L, 1))]), E.call(f, [E.index(xs, 0), E.index(xs, L)]),
      E.call(f, [E.index(xs, 1), E.index(xs, E.bin('-', L, 1))]), E.call(f, [E.index(xs, 0), E.index(xs, E.bin('-', L, 2))]),
      E.call(f, [E.index(xs, 0), E.bin('-', L, 1)]), E.call(f, [E.int(0), E.index(xs, E.bin('-', L, 1))])];
  },
  ask: (p, L) => `${tk(`${fnName(p.fn, L)}(${vn(p.xs, L)})`)} should return the ${p.big ? 'larger' : 'smaller'} of the first and the last item of any list ${tk(vn(p.xs, L))} (at least 3 items, any length).`,
  form: (p, L) => `Make one call to ${tk(fnName(p.big ? 'bigger' : 'smaller', L))} with the first item, then the last item.`,
  hints: (p, L) => [
    `${tk(fnName('bigger', L))} and ${tk(fnName('smaller', L))} each take two numbers. You need two list items as the arguments, separated by a comma.`,
    isLua(L) ? `Lua counts from 1: the first item is at index 1 and the last is at the length, ${lenWord(L, p.xs)}; a fixed number would only fit one list length.`
      : `The first item is at index 0. The last is at length − 1, where the length is ${lenWord(L, p.xs)}; a fixed number would only fit one list length.`,
  ],
};

WL.findWhile = {
  plan(rng) {
    const xs = rng.pick(LIST_NAMES), i = rng.pick(['i', 'pos', 'k']), t = rng.pick(['target', 'wanted', 'goal']);
    const a = distinctInts(rng, rng.int(5, 7), 1, 60), b = distinctInts(rng, rng.int(4, 6), 1, 60);
    const hit = rng.int(1, a.length - 1), dup = a.slice(); dup[a.length - 1] = a[hit];
    const miss = rng.int(61, 99);
    return { xs, i, t, args: [[a, a[hit]], [dup, a[hit]], [b, miss], [b, b[0]]] };
  },
  build: (p, X) => program([S.fn('find_index', [{ name: p.xs, type: 'list' }, p.t], [
    S.decl(p.i, p.lua ? 1 : 0), S.while(X, [S.augAssign(p.i, '+', 1)], 'fill'), S.return(V(p.i)),
  ], 'int')], []),
  // (Lua) positions count from 1, and a missing value gives the length + 1
  lua: p => p,
  want: (p, [xs, t]) => (xs.indexOf(t) < 0 ? xs.length : xs.indexOf(t)) + (p.lua ? 1 : 0),
  ref: p => (p.lua ? E.and(E.bin('<=', V(p.i), E.len(p.xs)), E.bin('!=', at1(p.xs, V(p.i)), V(p.t)))
    : E.and(E.bin('<', V(p.i), E.len(p.xs)), E.bin('!=', E.index(p.xs, V(p.i)), V(p.t)))),
  wrongs: p => {
    if (p.lua) {
      const I = V(p.i), L = E.len(p.xs), it = at1(p.xs, I), T = V(p.t), le = E.bin('<=', I, L), ne = E.bin('!=', it, T);
      return [E.or(le, ne), E.and(E.bin('<', I, L), ne), E.and(le, E.bin('==', it, T)), E.and(ne, le),
        E.and(E.bin('<=', I, E.bin('+', L, 1)), ne), E.and(E.bin('>', I, L), ne), E.and(le, E.bin('!=', I, T))];
    }
    const I = V(p.i), L = E.len(p.xs), it = E.index(p.xs, I), T = V(p.t);
    return [E.or(E.bin('<', I, L), E.bin('!=', it, T)), E.and(E.bin('<=', I, L), E.bin('!=', it, T)), E.and(E.bin('<', I, L), E.bin('==', it, T)),
      E.and(E.bin('!=', it, T), E.bin('<', I, L)), E.and(E.bin('<', I, E.bin('-', L, 1)), E.bin('!=', it, T)), E.and(E.bin('>', I, L), E.bin('!=', it, T)),
      E.and(E.bin('<', I, L), E.bin('!=', I, T))];
  },
  ask: (p, L) => `${tk(`${fnName('find_index', L)}(${vn(p.xs, L)}, ${vn(p.t, L)})`)} should return the position of the first ${tk(vn(p.t, L))} in ${tk(vn(p.xs, L))}${p.lua ? ' (counting from 1)' : ''}, or ${p.lua ? 'one more than the length' : 'the length'} of the list when ${tk(vn(p.t, L))} is not in it. The loop keeps moving ${tk(vn(p.i, L))} on while the search should go on.`,
  form: (p, L) => `Write the loop condition: two checks joined with ${andWord(L)}, the position check first.`,
  hints: (p, L) => [
    `The loop must stop in two cases: ${tk(vn(p.i, L))} has run off the end of the list, or the item at ${tk(vn(p.i, L))} is the one wanted. So it keeps going while neither has happened.`,
    `Order matters: ${andWord(L)} stops at the first false part, so checking the position first means the list is never read past its end. The length is ${lenWord(L, p.xs)}.`,
  ],
};

WL.countRise = {
  plan(rng) {
    const up = rng.next() < 0.5, xs = rng.pick(LIST_NAMES), i = rng.pick(['i', 'k', 'pos']), c = rng.pick(['count', 'found', 'hits']);
    const mk = n => { const a = Array.from({ length: n }, () => rng.int(1, 30)); a[2] = a[1]; return a; };
    return { up, xs, i, c, fn: up ? 'rises' : 'drops', args: [[mk(6)], [mk(7)], [mk(5)]] };
  },
  build: (p, X) => program([S.fn(p.fn, [{ name: p.xs, type: 'list' }], [
    S.decl(p.c, 0), S.forRange(p.i, p.lua ? 2 : 1, p.lua ? E.bin('+', E.len(p.xs), 1) : E.len(p.xs), 1, [S.if(X, [S.augAssign(p.c, '+', 1)], [], null, 'fill')]), S.return(V(p.c)),
  ], 'int')], []),
  // (Lua) the loop runs i = 2 … #xs over 1-based positions: `xs[i] > xs[i - 1]`
  lua: p => p,
  want: (p, [xs]) => xs.slice(1).filter((x, j) => (p.up ? x > xs[j] : x < xs[j])).length,
  ref: p => E.bin(p.up ? '>' : '<', (p.lua ? at1 : E.index)(p.xs, V(p.i)), (p.lua ? at1 : E.index)(p.xs, E.bin('-', V(p.i), 1))),
  wrongs: p => {
    const op = p.up ? '>' : '<', back = p.up ? '<' : '>', at = j => (p.lua ? at1 : E.index)(p.xs, p.lua && typeof j === 'number' ? j + 1 : j), I = V(p.i);
    return [E.bin(op, at(I), at(E.bin('+', I, 1))), E.bin(op + '=', at(I), at(E.bin('-', I, 1))), E.bin(back, at(I), at(E.bin('-', I, 1))),
      E.bin(op, at(I), at(0)), E.bin(op, at(I), E.bin('-', I, 1)), E.bin(op, I, at(E.bin('-', I, 1))), E.bin(op, at(E.bin('-', I, 1)), at(E.bin('-', I, 2)))];
  },
  ask: (p, L) => `${tk(`${fnName(p.fn, L)}(${vn(p.xs, L)})`)} should count how many items are ${p.up ? 'bigger' : 'smaller'} than the item just before them. Equal neighbours do not count.`,
  form: (p, L) => `Write the ${tk('if')} condition: compare the item at ${tk(vn(p.i, L))} with the one before it (the item at ${tk(vn(p.i, L))} first).`,
  hints: (p, L) => [
    `The loop starts at ${p.lua ? 2 : 1} so that every ${tk(vn(p.i, L))} has an item before it. "The item before" is one position back from ${tk(vn(p.i, L))}.`,
    `Try the example ${p.args[0][0].join(', ')}: it should count ${WL.countRise.want(p, p.args[0])}. Equal neighbours must not count, so pick a comparison that leaves equality out.`,
  ],
};

// Expert
WL.clamp = {
  plan(rng) {
    const LO = rng.int(1, 20), HI = LO + rng.int(10, 40), par = rng.pick(['n', 'level', 'speed']);
    return { LO, HI, par, args: [LO - rng.int(1, 5), LO, rng.int(LO + 1, HI - 1), HI, HI + rng.int(1, 9)].map(a => [a]) };
  },
  build: (p, X) => program([pickFn('bigger', '>'), pickFn('smaller', '<'), S.fn('clamp', [p.par], [S.return(X, 'fill')], 'int')], []),
  want: (p, [n]) => Math.min(Math.max(n, p.LO), p.HI),
  ref: p => E.call('smaller', [E.call('bigger', [V(p.par), p.LO]), p.HI]),
  alts: p => {
    const P = V(p.par), out = [];
    for (const inner of [[P, E.int(p.LO)], [E.int(p.LO), P]]) for (const sw of [false, true]) {
      const c = E.call('bigger', inner); out.push(E.call('smaller', sw ? [E.int(p.HI), c] : [c, E.int(p.HI)]));
    }
    for (const inner of [[P, E.int(p.HI)], [E.int(p.HI), P]]) for (const sw of [false, true]) {
      const c = E.call('smaller', inner); out.push(E.call('bigger', sw ? [E.int(p.LO), c] : [c, E.int(p.LO)]));
    }
    return out;
  },
  wrongs: p => {
    const P = V(p.par), b = (...a) => E.call('bigger', a), s = (...a) => E.call('smaller', a);
    return [b(s(P, p.LO), p.HI), s(b(P, p.HI), p.LO), b(b(P, p.LO), p.HI), s(s(P, p.LO), p.HI), s(P, p.HI), b(P, p.LO),
      s(b(P, p.LO), p.HI + 1), s(b(P, p.LO - 1), p.HI), b(s(P, p.HI), p.HI)];
  },
  ask: (p, L) => `${tk(`${fnName('clamp', L)}(${vn(p.par, L)})`)} should keep ${tk(vn(p.par, L))} between ${p.LO} and ${p.HI}: below ${p.LO} it returns ${p.LO}, above ${p.HI} it returns ${p.HI}, otherwise ${tk(vn(p.par, L))} itself.`,
  form: (p, L) => `Use ${tk(fnName('bigger', L))} and ${tk(fnName('smaller', L))}, one call inside the other.`,
  hints: (p, L) => [
    `Split the job in two. Which helper turns anything below ${p.LO} into ${p.LO} (and leaves bigger numbers alone)? Which one turns anything above ${p.HI} into ${p.HI}?`,
    `Apply one limit, then pass that result to the other helper. Check your answer with ${tk(vn(p.par, L))} = ${p.args[0][0]}, ${p.args[2][0]} and ${p.args[4][0]}: it should give ${p.args.filter((_, j) => j % 2 === 0).map(a => WL.clamp.want(p, a)).join(', ')}.`,
  ],
};

WL.digitRule = {
  plan(rng) {
    const D = rng.int(1, 9), digits = rng.int(2, 3), TH = 10 ** (digits - 1), par = rng.pick(['n', 'code', 'ticket']);
    const fn = rng.pick(['is_lucky', 'is_winner', 'matches']);
    const args = [TH + D, TH - 10 + D < 0 ? D : TH - 10 + D, TH * 3 + D, TH * 3 + ((D + 1) % 10), D, TH, TH + D + 10, TH * 9 + 10 + D];
    return { D, digits, TH, par, fn, args: [...new Set(args)].map(a => [a]) };
  },
  build: (p, X) => program([S.fn(p.fn, [p.par], [S.return(X, 'fill')], 'bool')], []),
  want: (p, [n]) => n % 10 === p.D && n >= p.TH,
  ref: p => E.and(E.bin('==', E.bin('%', V(p.par), 10), p.D), E.bin('>=', V(p.par), p.TH)),
  wrongs: p => {
    const P = V(p.par), last = E.bin('==', E.bin('%', P, 10), p.D), size = E.bin('>=', P, p.TH);
    return [E.or(last, size), E.and(E.bin('==', E.bin('/', P, 10), p.D), size), E.and(E.bin('!=', E.bin('%', P, 10), p.D), size),
      E.and(last, E.bin('>=', P, p.TH * 10)), E.and(last, E.bin('<', P, p.TH)), E.and(E.bin('==', E.bin('%', P, p.D), 0), size),
      E.and(E.bin('==', E.bin('%', P, 100), p.D), size), E.and(last, E.bin('>=', P, p.digits))];
  },
  ask: (p, L) => `${tk(`${fnName(p.fn, L)}(${vn(p.par, L)})`)} should return ${tk(boolText(true, L))} when ${tk(vn(p.par, L))} ends in the digit ${p.D} AND has at least ${p.digits} digits, and ${tk(boolText(false, L))} otherwise. ${tk(vn(p.par, L))} is never negative.`,
  form: (p, L) => `Write two checks joined with ${andWord(L)}: the last digit first (with ${tk('%')}), then the size check with ${tk('>=')}.`,
  hints: (p, L) => [
    `The last digit of a whole number is the remainder after dividing by 10: ${p.TH * 4 + p.D + 30} % 10 is ${p.D}.`,
    `"At least ${p.digits} digits" means the number is at least the smallest ${p.digits}-digit number. What is that number?`,
  ],
};

WL.safeIndex = {
  plan(rng) {
    const xs = rng.pick(LIST_NAMES), i = rng.pick(['i', 'pos', 'k']);
    const a = Array.from({ length: rng.int(4, 6) }, () => rng.int(1, 20)), z = rng.int(1, a.length - 2);
    a[z] = 0;
    const args = [[a, -1], [a, 0], [a, z], [a, a.length - 1], [a, a.length], [a, a.length + rng.int(1, 3)], [a, rng.int(1, a.length - 1)]];
    return { xs, i, fn: rng.pick(['safe_at', 'can_use', 'is_good']), args };
  },
  build: (p, X) => program([S.fn(p.fn, [{ name: p.xs, type: 'list' }, p.i], [S.return(X, 'fill')], 'bool')], []),
  // (Lua) valid positions are 1 … #xs, so every tested position moves up by one
  lua: p => ({ ...p, args: p.args.map(([a, i]) => [a, i + 1]) }),
  want: (p, [xs, i]) => (p.lua ? i >= 1 && i <= xs.length && xs[i - 1] > 0 : i >= 0 && i < xs.length && xs[i] > 0),
  ref: p => (p.lua ? E.and(E.bin('>=', V(p.i), 1), E.bin('<=', V(p.i), E.len(p.xs)), E.bin('>', at1(p.xs, V(p.i)), 0))
    : E.and(E.bin('>=', V(p.i), 0), E.bin('<', V(p.i), E.len(p.xs)), E.bin('>', E.index(p.xs, V(p.i)), 0))),
  wrongs: p => {
    if (p.lua) {
      const I = V(p.i), L = E.len(p.xs), it = at1(p.xs, I);
      const lo = E.bin('>=', I, 1), hi = E.bin('<=', I, L), pos = E.bin('>', it, 0);
      return [E.and(E.bin('>', I, 1), hi, pos), E.and(lo, E.bin('<=', I, E.bin('+', L, 1)), pos), E.or(lo, hi, pos), E.and(pos, lo, hi),
        E.and(lo, hi, E.bin('>=', it, 0)), E.and(lo, E.bin('<', I, L), pos), E.and(lo, hi, E.bin('>', I, 1)), E.and(lo, hi)];
    }
    const I = V(p.i), L = E.len(p.xs), it = E.index(p.xs, I);
    const lo = E.bin('>=', I, 0), hi = E.bin('<', I, L), pos = E.bin('>', it, 0);
    return [E.and(E.bin('>', I, 0), hi, pos), E.and(lo, E.bin('<=', I, L), pos), E.or(lo, hi, pos), E.and(pos, lo, hi),
      E.and(lo, hi, E.bin('>=', it, 0)), E.and(lo, E.bin('<', I, E.bin('-', L, 1)), pos), E.and(lo, hi, E.bin('>', I, 0)), E.and(lo, hi)];
  },
  ask: (p, L) => `${tk(`${fnName(p.fn, L)}(${vn(p.xs, L)}, ${vn(p.i, L)})`)} should return ${tk(boolText(true, L))} only when ${tk(vn(p.i, L))} is a valid position in ${tk(vn(p.xs, L))} AND the item there is more than 0. ${tk(vn(p.i, L))} can be any whole number, even negative or too big.`,
  form: (p, L) => `Write three checks joined with ${andWord(L)}: the lowest valid position, then the highest, then the item.`,
  hints: (p, L) => [
    `Valid positions run from ${p.lua ? '1 to the length' : '0 to length − 1'}, and the length is ${lenWord(L, p.xs)}. Anything outside that must give ${tk(boolText(false, L))} without reading the list.`,
    `${andWord(L)} stops at the first false part, so both position checks must come before the part that reads the item.`,
  ],
};

for (const [id, tpl] of Object.entries(WL)) MAKE[`wl:${id}`] = tpl.build;

// ── equivalents ──
// All variants of an expression reachable by flipping comparisons, swapping +/* operands, reordering
// and/or parts and moving a literal bound by one (`> 9` ↔ `>= 10`). Each with its number of changes.
function eqVariants(e, cap = 400) {
  const one = x => {
    const out = [[x, 0]];
    if (x.k === 'bin') {
      const as = eqVariants(x.a, cap), bs = eqVariants(x.b, cap);
      const cmp = x.op in FLIPOP, comm = x.op === '+' || x.op === '*';
      for (const [a, ca] of as) for (const [b, cb] of bs) {
        const n = ca + cb;
        if (n) out.push([{ ...x, a, b }, n]);
        if (cmp || comm) out.push([{ ...x, op: cmp ? FLIPOP[x.op] : x.op, a: b, b: a }, n + 1]);
        if (b.k === 'int') {
          const nb = { '>': ['>=', 1], '>=': ['>', -1], '<': ['<=', -1], '<=': ['<', 1] }[x.op];
          if (nb) out.push([{ ...x, op: nb[0], a, b: E.int(b.v + nb[1]) }, n + 1]);
        }
      }
    } else if (x.k === 'and' || x.k === 'or') {
      const parts = x.xs.map(y => eqVariants(y, cap));
      const perms = x.xs.length <= 3 ? permutations(x.xs.map((_, j) => j)) : [x.xs.map((_, j) => j)];
      const combos = cartesian(parts, cap);
      for (const perm of perms) {
        const moved = perm.some((v, j) => v !== j) ? 1 : 0;
        for (const combo of combos) {
          const n = combo.reduce((s, [, c]) => s + c, 0) + moved;
          if (n) out.push([{ ...x, xs: perm.map(j => combo[j][0]) }, n]);
        }
      }
    } else if (x.k === 'not') {
      for (const [y, c] of eqVariants(x.x, cap)) if (c) out.push([{ ...x, x: y }, c]);
    }
    return out.slice(0, cap);
  };
  return one(e);
}
function permutations(xs) {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, j) => permutations([...xs.slice(0, j), ...xs.slice(j + 1)]).map(r => [x, ...r]));
}
function cartesian(lists, cap) {
  let out = [[]];
  for (const l of lists) { out = out.flatMap(o => l.map(v => [...o, v])).slice(0, cap); }
  return out;
}

// ── the core: everything about a planned question that does not depend on the language ──
function wlTests(tplId, p) {
  const tpl = WL[tplId];
  return p.args.map(args => ({ entry: wlEntry(tplId, p), args, expect: tpl.want(p, args) }));
}
const wlEntry = (tplId, p) => (p.fn || { helperCall: 'total_for', findWhile: 'find_index', clamp: 'clamp' }[tplId]);
// Correct expressions: the reference first, then template alts and automatic equivalents, each
// passing every test. Wrong ones: the template's wrong versions that fail at least one test.
function wlCore(tplId, p) {
  const tpl = WL[tplId], m = { t: `wl:${tplId}`, p }, spec = { tests: wlTests(tplId, p) };
  const passes = x => { const prog = buildWith(m, x); return !!prog && meets(prog, spec); };
  const ref = tpl.ref(p);
  if (!passes(ref)) return null;
  const seen = new Set(), right = [];
  const add = (x, n) => { const k = JSON.stringify(x); if (!seen.has(k)) { seen.add(k); if (passes(x)) right.push([x, n]); } };
  add(ref, 0);
  for (const a of tpl.alts ? tpl.alts(p) : []) for (const [v, n] of eqVariants(a)) add(v, n + 1);
  for (const [v, n] of eqVariants(ref)) add(v, n);
  right.sort((a, b) => a[1] - b[1]);
  const wrongs = tpl.wrongs(p).filter(x => !passes(x) && !seen.has(JSON.stringify(x)));
  return { m, spec, right: right.map(r => r[0]), wrongs };
}

// The text that fills the blank in one language: render the line with the blank and with the
// expression, and cut out the difference.
function fillText(m, x, L) {
  const withBlank = render(buildWith(m, bl()), L), filled = buildWith(m, x);
  if (!filled) return null;
  const line = lineAt(withBlank, 'fill'), full = lineAt(render(filled, L), 'fill');
  const at = line.indexOf(BLANK);
  if (at < 0 || line.indexOf(BLANK, at + 1) >= 0) return null;
  const pre = line.slice(0, at), post = line.slice(at + BLANK.length);
  if (!full.startsWith(pre) || !full.endsWith(post) || full.length < pre.length + post.length) return null;
  return full.slice(pre.length, full.length - post.length);
}

// Accepted texts besides the answer, in priority order, at most 20, deduplicated by the text rule.
function wlAccepts(core, tpl, L) {
  const texts = core.right.map(x => fillText(core.m, x, L));
  if (texts.some(t => !t)) return null;
  const [answer, ...others] = texts;
  const cand = [];
  const sv = spacingVariants(answer);
  cand.push(...sv.slice(1, 2));
  // JavaScript: between two numbers == and != behave exactly like === and !==, and Math.trunc equals
  // Math.floor here because the operands are never negative. The answer's loose form comes early so
  // the 20-item cap never drops it.
  const loose = t => t.replace(/===/g, '==').replace(/!==/g, '!=').replace(/Math\.floor\(/g, 'Math.trunc(');
  if (isJs(L) && loose(answer) !== answer) cand.push(loose(answer), ...spacingVariants(loose(answer)).slice(1, 2));
  for (const t of others) cand.push(t, spacingVariants(t)[1] ?? t);
  if (tpl.extra) cand.push(...tpl.extra(core.m.p, L));
  if (L === 'cpp' && answer.includes('(int)')) { const s = answer.replace(/\(int\)/g, ''); cand.push(s, ...spacingVariants(s).slice(1, 2)); }
  if (isJs(L)) for (const t of others) { const s = loose(t); if (s !== t) cand.push(s, ...spacingVariants(s).slice(1, 2)); }
  cand.push(...sv.slice(2));
  const keys = new Set([textKey(answer)]), out = [];
  for (const t of cand) {
    const k = textKey(t);
    if (!t || keys.has(k) || out.length >= 20) continue;
    keys.add(k); out.push(t);
  }
  return { answer, accepts: out };
}

function wlLang(core, tplId, extra, seed, L) {
  const tpl = WL[tplId];
  const acc = wlAccepts(core, tpl, L);
  if (!acc) return null;
  const wrongTexts = core.wrongs.map(x => fillText(core.m, x, L)).filter(Boolean);
  const entry = wlEntry(tplId, core.m.p);
  const names = buildWith(core.m, bl()).fns.find(f => f.name === entry).params.map(q => vn(q.name, L));
  // The newer languages read their lines with codelang's extended lexer (as Code Reviewing does);
  // the original five keep the default lexer, so their questions stay the same per seed.
  const ext = !LEGACY_LANGS.includes(L);
  const decoys = ext ? decoyTokens(acc.answer, L, { ext }) : decoyTokens(acc.answer, L);
  const blocks = blocksFor(acc.answer, { distractors: [...wrongTexts, ...decoys, ...names], count: extra, seed, ...(ext ? { ext } : {}) });
  if (!blocks || solutionSize(blocks.solution) < 2 || blocks.tiles.length - solutionSize(blocks.solution) !== extra) return null;
  if (serialiseBlocks(blocks.tiles, blocks.solution) !== acc.answer) return null;
  // No wrong version may count as correct.
  const ok = new Set([acc.answer, ...acc.accepts].map(textKey));
  if (wrongTexts.some(t => ok.has(textKey(t)))) return null;
  return { ...acc, blocks, wrongTexts };
}

const solutionSize = xs => xs.reduce((n, x) => n + (typeof x === 'number' ? 1 : 1 + solutionSize(x.kids)), 0);

// Why a wrong version fails: the first test it gets wrong.
function wlWhy(m, x, spec, L, show) {
  const prog = buildWith(m, x);
  for (const t of spec.tests) {
    const r = exec(prog, t);
    const fmt = y => (typeof y === 'boolean' ? boolText(y, L) : String(y));
    if (!r.ok) return `${L === 'cpp' && r.index ? 'reads past the end of the list'
      : nilReads(L) && r.index ? `reads past the end of the list (${pastEndText(L)}, and relying on that is a bug)`
        : 'causes an error'} for ${show(t)}`;
    if (r.returned !== t.expect) return `gives ${tk(fmt(r.returned))} for ${show(t)}, not ${tk(fmt(t.expect))}`;
  }
  return 'does not match';
}

function writeLine(rng, difficulty, lang) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const tplId = rng.pick(WL_POOL[difficulty]);
    const p = WL[tplId].plan(rng);
    const [lo, hi] = WL_EXTRA[difficulty];
    const extra = rng.int(lo, hi), seed = rng.int(1, 2147483646);
    const core = wlCore(tplId, p);
    if (!core || core.wrongs.length < 2) continue;
    // Decide on every language, so the rng stream never depends on `lang`.
    const per = {}, LANGS = langsFor(lang);
    for (const L of LANGS) { per[L] = wlLang(core, tplId, extra, seed, L); if (!per[L]) break; }
    if (LANGS.some(L => !per[L])) continue;
    // (Lua) a template with a 1-based version uses it: its own core, answers and blocks
    if (isLua(lang) && WL[tplId].lua) {
      const pl = { ...WL[tplId].lua(p), lua: true }, coreL = wlCore(tplId, pl);
      if (!coreL || coreL.wrongs.length < 2) continue;
      const vL = wlLang(coreL, tplId, extra, seed, lang);
      if (!vL) continue;
      return presentWriteLine({ tplId, p: pl, extra, seed }, coreL, vL, lang);
    }
    return presentWriteLine({ tplId, p, extra, seed }, core, per[lang], lang);
  }
  throw new Error('could not plan a write-the-line question');
}

function presentWriteLine(plan, core, v, L) {
  const tpl = WL[plan.tplId], p = plan.p, m = core.m;
  const prog = buildWith(m, bl());
  const entry = wlEntry(plan.tplId, p), params = prog.fns.find(f => f.name === entry).params;
  const showArgs = t => (t.args.some(Array.isArray)
    ? `${tk(fnName(entry, L))} with ${params.map((q, j) => `${tk(vn(q.name, L))} = ${Array.isArray(t.args[j]) ? `[${t.args[j].join(', ')}]` : t.args[j]}`).join(' and ')}`
    : tk(callText(prog, entry, t.args, L)));
  const fmt = x => (typeof x === 'boolean' ? boolText(x, L) : String(x));
  const ex = core.spec.tests.slice(0, 2).map(t => `${showArgs(t)} → ${tk(fmt(t.expect))}`).join('; ');
  const wrongNotes = core.wrongs.slice(0, 2).map((x, j) => `${tk(v.wrongTexts[j] ?? '')} ${wlWhy(m, x, core.spec, L, showArgs)}.`);
  return {
    prompt: `${tpl.ask(p, L)} For example: ${ex}.\n\n${code(prog, L)}\n\nType the code that replaces ${tk(BLANK)}: just the expression, without the keyword or brackets around it. ${tpl.form(p, L)} Spaces around operators are optional.`,
    answerType: 'text', answer: v.answer, accepts: v.accepts,
    blocks: v.blocks,
    explanation: steps(
      `Read the examples: ${ex}.`,
      `${tpl.form(p, L)} The line that does it is ${tk(v.answer)}.`,
      `Check it on the first example: ${showArgs(core.spec.tests[0])} should give ${tk(fmt(core.spec.tests[0].expect))}, and the line gives exactly that.`,
      wrongNotes.length ? `Tempting wrong versions fail an example: ${wrongNotes.join(' ')}` : null),
    lang: L,
    hints: tpl.hints(p, L),
    meta: { t: m.t, p, lang: L, main: { kind: 'line', tpl: plan.tplId, extra: plan.extra, seed: plan.seed } },
  };
}

// verify for write-the-line: rebuild from the plan, rerun the tests (expected values from the
// template's plain-JS `want`), recompute the accepted texts and the blocks.
function lineOk(q, m, answer) {
  const part = m.main, L = q.lang;
  if (!WL[part.tpl] || m.t !== `wl:${part.tpl}`) return false;
  const core = wlCore(part.tpl, m.p);
  if (!core) return false;
  const v = wlLang(core, part.tpl, part.extra, part.seed, L);
  if (!v || v.answer !== q.answer) return false;
  const b = q.blocks;
  if (!b || !Array.isArray(b.tiles) || b.tiles.length < 2 || b.tiles.length > 24) return false;
  if (serialiseBlocks(b.tiles, b.solution, b.joiner ?? ' ') !== q.answer) return false;
  const ok = new Set([v.answer, ...v.accepts].map(textKey));
  return typeof answer === 'string' && ok.has(textKey(answer));
}

// ═════════════════════════════════════════════════════════════════════════════════════════════
// Dispatch
// ═════════════════════════════════════════════════════════════════════════════════════════════

const CELLS = {
  expressions: {
    easy: [exprBlankEasy, (r, l) => exprOpChoice(r, l, 'easy')],
    medium: [exprPrec, exprDiv, exprOpMix],
    hard: [exprMulti, exprCompound],
    expert: [exprChain, exprDigits],
  },
  conditionals: {
    easy: [condCmpChoice, (r, l) => condThreshold(r, l, 'easy')],
    medium: [condRangeChoice, condDivChoice, (r, l) => condThreshold(r, l, 'medium')],
    hard: [condElif, condHardChoice],
    expert: [condFizz, condZones],
  },
  loops: {
    easy: [loopRange],
    medium: [whileStep, loopMultiples, loopStepEnd],
    hard: [whileLimit, nested],
    expert: [nestedBreak, whileTwo],
  },
  'lists-strings': {
    easy: [indexPick],
    medium: [listFnChoice, appendLine],
    hard: [suffixSum, countLetter],
    expert: [listRun, strMirror],
  },
  functions: {
    easy: [(r, l) => fnConst(r, l, 'easy'), fnReturnChoice],
    medium: [(r, l) => fnConst(r, l, 'medium'), fnLoopConst, fn2Choice],
    hard: [fnChain, fnBodyLine],
    expert: [fnRecur, fnHelper],
  },
};

export function generate({ subtopic, difficulty, rng, lang = 'python' }) {
  const cell = CELLS[subtopic];
  if (!cell && subtopic !== 'write-line') throw new Error(`Unknown subtopic: ${subtopic}`);
  if (!DIFFS.includes(difficulty)) throw new Error(`Unknown difficulty: ${difficulty}`);
  if (subtopic === 'write-line') return writeLine(rng, difficulty, lang);
  const makers = cell[difficulty];
  let last;
  // Retries continue the same rng stream, so a seed still means the same question in every language.
  for (let tries = 0; tries < 40; tries++) {
    const make = rng.pick(makers);
    try { return make(rng, lang); } catch (e) { last = e; }
  }
  throw last || new Error('could not generate a question');
}
