// "What to improve": a short, kind hint about a likely mistake in a wrong or close answer.
// Pure (no DOM, no eval, no rng). It works from stored fields only (prompt, answer, userAnswer,
// optional answerType / tolerance / caseSensitive / choiceWhy), so History can recompute it; the
// result is never stored.
//
//   diagnoseAnswer(question, userAnswer, { part, hook }) -> { text } | null
//     question:   a live or stored question. For a multi-part question pass `part` (the live part,
//                 or the stored { id, label }) and the part's own answer string as userAnswer.
//     hook:       optional module hook, (question, userAnswer, part|undefined) -> string | null.
//                 Called first, inside try/catch; its text is capped at 200 characters.
//   diagnoseParts(question, userAnswerObj, partResults, { hook }) -> { [partId]: text }
//     Only wrong (or close) parts are looked at.
//
// Rules, most specific first; when none fits, it stays silent (a wrong diagnosis is worse than none).
//   choice:  the question's `choiceWhy[userAnswer]` (≤ 200 chars).
//   text:    right letters in the wrong case, when the question is caseSensitive.
//   number:  not rounded / rounded to the wrong dp / truncated (only when the prompt states the dp),
//            round up/down in the wrong direction, sign flipped, a value copied from the prompt,
//            percent vs decimal, a unit factor (60, 3600, 24, 12, 100, 1000 with matching words in
//            the prompt), off by a power of 10, the reciprocal, two adjacent digits swapped, and
//            the whole-number part right with wrong decimals.

export const DIAGNOSE_MAX = 200;

const cap = s => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > DIAGNOSE_MAX ? `${t.slice(0, DIAGNOSE_MAX - 1).trimEnd()}…` : t;
};
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

// Same number reading as the engine: "−" as "-", thousands commas allowed.
export function parseNum(v) {
  let s = String(v ?? '').trim().replace(/−/g, '-');
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return NaN;
  return Number(s);
}
// Decimal places as typed ("3.10" -> 2, "12" -> 0).
const typedDp = s => {
  const m = /\.(\d+)$/.exec(String(s ?? '').trim().replace(/,/g, ''));
  return m ? m[1].length : 0;
};
const roundAt = (x, dp) => {
  const f = 10 ** dp;
  return (Math.sign(x) * Math.round(Math.abs(x) * f + 1e-9)) / f;
};
const truncAt = (x, dp) => {
  const f = 10 ** dp;
  return (Math.sign(x) * Math.floor(Math.abs(x) * f + 1e-9)) / f;
};
const near = (a, b, tol = 0) => Math.abs(a - b) <= Math.max(tol, 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));

const WORD_N = { one: 1, two: 2, three: 3, four: 4, five: 5 };
const NEAREST = { tenth: 1, tenths: 1, hundredth: 2, hundredths: 2, thousandth: 3, thousandths: 3, cent: 2, penny: 2 };
const NEAREST_SKIP = new Set(['ten', 'tens', 'hundred', 'hundreds', 'thousand', 'thousands', 'million', 'five', '5', '10', '100', '1000']);

/*
 * The rounding the text asks for: { dp, dir } where dp is a number or null (unknown), dir 'up'|'down'|null.
 * Several different dp instructions, or significant figures, make dp unknown.
 */
export function roundingOf(text) {
  const t = String(text ?? '');
  const found = new Set();
  for (const m of t.matchAll(/\b(\d|one|two|three|four|five)\s*(?:decimal\s+places?|d\.\s?p\.?|dp)\b/gi)) {
    found.add(WORD_N[m[1].toLowerCase()] ?? Number(m[1]));
  }
  if (/\b(?:whole\s+number|nearest\s+whole|nearest\s+integer|an?\s+integer)\b/i.test(t)) found.add(0);
  for (const m of t.matchAll(/\bto\s+the\s+nearest\s+([a-z%]+)/gi)) {
    const w = m[1].toLowerCase();
    if (NEAREST_SKIP.has(w)) { found.add(NaN); continue; }
    found.add(NEAREST[w] ?? 0);
  }
  if (/significant\s+figures?|\bs\.?f\.?\b/i.test(t)) found.add(NaN);
  const up = /\bround(?:ed|ing)?\s+(?:it\s+|this\s+|your answer\s+)?up\b/i.test(t);
  const down = /\bround(?:ed|ing)?\s+(?:it\s+|this\s+|your answer\s+)?down\b/i.test(t);
  const dir = up && !down ? 'up' : down && !up ? 'down' : null;
  if ((up || down) && !found.size) found.add(0);
  const list = [...found];
  const dp = list.length === 1 && Number.isInteger(list[0]) ? list[0] : null;
  return { dp, dir };
}

// Numbers written in the prompt (thousands commas and decimals kept), ignoring ones inside code.
export function promptNumbers(text) {
  const t = String(text ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ');
  const out = [];
  for (const m of t.matchAll(/(?<![\w.])-?\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\w])|(?<![\w.,])-?\d+(?:\.\d+)?(?![\w])/g)) {
    const n = parseNum(m[0]);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

const dpText = dp => (dp === 0 ? 'a whole number' : `${dp} decimal place${dp === 1 ? '' : 's'}`);
const placesText = dp => (dp === 0 ? 'no decimal places' : `${dp} decimal place${dp === 1 ? '' : 's'}`);
const isInt = x => Number.isInteger(x);
// Significant digits as typed ("0.250" -> 3, "120" -> 3).
const sigDigits = s => String(s ?? '').replace(/[^0-9]/g, '').replace(/^0+/, '').length;
// Small whole numbers match each other by chance too easily.
const smallInts = (a, u, lim = 10) => isInt(a) && isInt(u) && Math.min(Math.abs(a), Math.abs(u)) < lim;

// ratio r ≈ target, allowing for the user's own rounding of u.
function ratioIs(a, u, uDp, k) {
  // u ≈ a × k, within half a unit of the typed last digit (and a tiny relative slack).
  const slack = 0.5 * 10 ** -uDp + 1e-9 * Math.max(1, Math.abs(u));
  return Math.abs(u - a * k) <= slack && Math.abs(a * k) > 0;
}

const UNIT_WORDS = {
  60: /\b(minutes?|mins?|seconds?|secs?|hours?|hrs?|km\/h|mph|per\s+(?:hour|minute|second))\b/i,
  3600: /\b(seconds?|secs?|hours?|hrs?|m\/s|km\/h)\b/i,
  24: /\b(days?|hours?|hrs?)\b/i,
  12: /\b(months?|years?|annual|monthly|inch(?:es)?|feet|foot|dozen)\b/i,
  1000: /\b(?:kg|mg|kilo\w*|milli\w*|grams?|tonnes?|mm|km|ml|litres?|liters?|kW|watts?|kJ|joules?|bytes?|kB|MB|GB|kPa|mA)\b/i,
  100: /\b(?:cm|centi\w*|metres?|meters?|cents?|pence)\b/i,
};
const UNIT_MSG = {
  60: 'Check the units: your answer is 60 times too {big}. Did you mix up minutes with seconds or hours?',
  3600: 'Check the units: your answer is 3600 times too {big}. Did you mix up hours and seconds?',
  24: 'Check the units: your answer is 24 times too {big}. Did you mix up days and hours?',
  12: 'Check the units: your answer is 12 times too {big}. Did you mix up months and years?',
  1000: 'Check the units: your answer is 1000 times too {big}. Did you convert between units such as g and kg, m and km, or mL and L?',
  100: 'Check the units: your answer is 100 times too {big}. Did you convert between units such as cm and m, or cents and dollars?',
};
const PERCENT_RE = /%|\bper\s*cent\b|\bpercent(?:age)?\b/i;

function diagnoseNumber(prompt, a, uStr, tol, rounding) {
  const u = parseNum(uStr);
  if (!Number.isFinite(u) || !Number.isFinite(a)) return null;
  if (near(u, a, tol)) return null; // right (within tolerance)
  const uDp = typedDp(uStr);
  const { dp, dir } = rounding;

  // 1. Rounding (only when the question states the dp).
  if (dp !== null) {
    if (uDp > dp && near(roundAt(u, dp), a, tol)) {
      return `Round your answer: the question asks for ${dpText(dp)}.`;
    }
    if (uDp < dp && uDp >= 0 && !near(u, a, tol) && near(roundAt(a, uDp), u) && !isInt(a * 10 ** uDp)) {
      return `Give ${placesText(dp)}: your answer is rounded to ${placesText(uDp)}.`;
    }
    const step = 10 ** -dp;
    if (dir && dp === 0 && isInt(u) && isInt(a)) {
      if (dir === 'up' && u === a - 1) return 'Check the rounding: this question asks you to round up, even when the decimal part is small.';
      if (dir === 'down' && u === a + 1) return 'Check the rounding: this question asks you to round down, even when the decimal part is large.';
    }
    if (!dir && dp >= 1 && uDp === dp && Math.sign(u) === Math.sign(a)
      && near(Math.abs(a) - Math.abs(u), step, step * 1e-6)) {
      return `Check your rounding to ${dpText(dp)}: look at the next digit, and round up when it is 5 or more.`;
    }
  }

  // 2. Sign.
  if (a !== 0 && near(-u, a, tol)) return 'Check the sign: your answer has the right size but the opposite sign.';

  // 3. A number copied from the question.
  // Whole numbers close to the answer match a given value by chance too often: those need a gap of 25%.
  if (a !== 0 && !(isInt(u) && Math.abs(u) < 10) && !(isInt(u) && isInt(a) && Math.abs(u - a) < 0.25 * Math.abs(a))) {
    const nums = promptNumbers(prompt);
    if (nums.some(n => n === u) && !nums.some(n => near(n, a, tol))) {
      return 'You may have used a value from the question without working on it.';
    }
  }

  if (a === 0 || u === 0) return null;
  const big = Math.abs(u) > Math.abs(a) ? 'big' : 'small';
  const fill = s => s.replace('{big}', big);

  // 4. Percent vs decimal (×100 / ÷100) when the question is about percentages.
  if (PERCENT_RE.test(prompt) && !smallInts(a, u, 2)) {
    if (ratioIs(a, u, uDp, 100)) return 'Check the form: your answer looks like a percentage where a decimal was wanted (100 times too big).';
    if (ratioIs(a, u, uDp, 0.01)) return 'Check the form: your answer looks like a decimal where a percentage was wanted (100 times too small).';
  }

  // 5. Unit factors, only when the question mentions matching units.
  for (const k of [3600, 1000, 60, 100, 24, 12]) {
    if (!UNIT_WORDS[k].test(prompt) || smallInts(a, u, 2)) continue;
    if (ratioIs(a, u, uDp, k) || ratioIs(a, u, uDp, 1 / k)) return fill(UNIT_MSG[k]);
  }

  // 6. Power of 10 (place value).
  if (!smallInts(a, u)) {
    for (const k of [10, 100, 1000]) {
      if (ratioIs(a, u, uDp, k) || ratioIs(a, u, uDp, 1 / k)) {
        return `Check the place value: your answer is ${k} times too ${big}. Look at where the decimal point goes.`;
      }
    }
  }

  // 7. Reciprocal (1 ÷ the answer).
  if (Math.abs(a) !== 1 && !(isInt(a) && isInt(u)) && Math.sign(a) === Math.sign(u)) {
    const r = 1 / a;
    const slack = 0.5 * 10 ** -uDp + 1e-9;
    if (Math.abs(u - r) <= slack && uDp >= 1 && sigDigits(uStr) >= 3 && Math.abs(u - r) / Math.abs(r) < 0.005) {
      return 'Check which way round you divided: your answer is 1 ÷ the right answer.';
    }
  }

  // 8. Two adjacent digits swapped.
  const aStr = uDp <= 10 ? a.toFixed(uDp) : '';
  if (aStr && near(Number(aStr), a, Math.max(tol, 1e-9)) && Math.sign(u) === Math.sign(a)) {
    const da = aStr.replace(/^-/, '');
    const du = String(uStr).trim().replace(/[−-]/, '').replace(/,/g, '');
    // Three digits or more: two-digit swaps (56 / 65) happen by chance too often.
    if (da.length === du.length && da.replace('.', '').length >= 3 && da !== du) {
      const diff = [...da].map((c, i) => (c !== du[i] ? i : -1)).filter(i => i >= 0);
      if (diff.length === 2 && diff[1] === diff[0] + 1 && da[diff[0]] === du[diff[1]] && da[diff[1]] === du[diff[0]]
        && da[diff[0]] !== '.' && da[diff[1]] !== '.') {
        return 'Check the digits: two digits next to each other look swapped.';
      }
    }
  }

  // 9. Whole-number part right, decimals wrong.
  // Not when it is only a rounding matter (u rounds to a, or is one unit off in a's last digit).
  const aDp = typedDp(String(a));
  if (Math.abs(a) >= 1 && !isInt(a) && Math.sign(u) === Math.sign(a) && Math.trunc(u) === Math.trunc(a) && uDp >= 1
    && !near(roundAt(u, aDp), a) && Math.abs(u - a) > 10 ** -aDp * 1.000001) {
    return 'The whole-number part is right: check the working for the decimal part.';
  }
  return null;
}

/*
 * One answer (a single question, or one part with `opts.part`). userAnswer is a string.
 */
export function diagnoseAnswer(question, userAnswer, opts = {}) {
  if (!question || typeof question !== 'object') return null;
  const part = isObj(opts.part) ? opts.part : null;
  const uStr = typeof userAnswer === 'string' || typeof userAnswer === 'number' ? String(userAnswer) : '';
  if (!uStr.trim()) return null;

  // Module hook first.
  if (typeof opts.hook === 'function') {
    try {
      const s = opts.hook(question, uStr, part ?? undefined);
      if (typeof s === 'string' && s.trim()) return { text: cap(s) };
    } catch { /* ignore a failing hook */ }
  }

  const own = part ?? question;
  const answer = part
    ? (part.answer !== undefined ? part.answer : isObj(question.answer) ? question.answer[part.id] : undefined)
    : question.answer;
  if (answer === undefined || answer === null || isObj(answer)) return null;
  const type = own.answerType ?? (typeof answer === 'number' ? 'number' : undefined);

  // Choice reasons (segmented options are keyed by the " | "-joined string).
  const why = isObj(own.choiceWhy) ? own.choiceWhy : !part && isObj(question.meta?.choiceWhy) ? question.meta.choiceWhy : null;
  if (why && Object.prototype.hasOwnProperty.call(why, uStr) && typeof why[uStr] === 'string' && why[uStr].trim()) {
    return { text: cap(why[uStr]) };
  }
  if (type === 'choice') return null;

  if (type === 'number') {
    // Years (timelines and the like): the number rules don't fit dates, so stay silent.
    if (own.fuzzyNumber?.mode === 'years' || question.fuzzyNumber?.mode === 'years') return null;
    const a = Number(answer);
    const tol = typeof own.tolerance === 'number' ? Math.max(0, own.tolerance) : 0;
    const prompt = String(question.prompt ?? '');
    const ask = part && typeof part.ask === 'string' ? part.ask : '';
    const askR = roundingOf(ask);
    const rounding = ask && (askR.dp !== null || /decimal|nearest|whole|round|significant/i.test(ask)) ? askR : roundingOf(`${prompt}\n${ask}`);
    const text = diagnoseNumber(`${prompt}\n${ask}`, a, uStr, tol, rounding);
    return text ? { text } : null;
  }

  // Text (and blocks): case only matters on caseSensitive questions.
  if (own.caseSensitive === true && typeof answer === 'string') {
    const n = s => s.replace(/\s+/g, ' ').trim();
    const ua = n(uStr);
    const aa = n(answer);
    if (ua !== aa && ua.toLowerCase() === aa.toLowerCase()) {
      return { text: 'Check the capital letters: the letters are right, but capitals matter in this question.' };
    }
  }
  return null;
}

// Multi-part: { [partId]: text } for the parts that were not right.
export function diagnoseParts(question, userAnswer, partResults, opts = {}) {
  const out = {};
  if (!question || !isObj(userAnswer)) return out;
  const live = Array.isArray(question.parts) ? question.parts : [];
  const results = Array.isArray(partResults) && partResults.length ? partResults : live;
  for (const pr of results) {
    if (!pr || typeof pr.id !== 'string' || pr.correct === true) continue;
    const def = live.find(p => p && p.id === pr.id) || { id: pr.id, label: pr.label };
    const u = Object.prototype.hasOwnProperty.call(userAnswer, pr.id) ? userAnswer[pr.id] : undefined;
    const d = diagnoseAnswer(question, u, { ...opts, part: def });
    if (d) out[pr.id] = d.text;
  }
  return out;
}
