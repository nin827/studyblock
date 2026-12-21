// Accounting Theory generator. Uses only the seeded rng passed in by the engine.
// Subtopics: double-entry (transaction → Debit | Credit; Expert balances a ledger account), concepts
// (accruals/matching, prudence, consistency, going concern, business entity, materiality),
// classification (statement and category, the 12-month rule) and equation (effect on Assets |
// Liabilities | Equity; Expert runs three transactions) and journal (write the whole entry, Account |
// Debit | Credit; Hard and Expert are compound entries). Conventions: goods bought go to Inventory,
// sales record revenue only (cost of sales is ignored), depreciation uses Accumulated depreciation.
// verify() never trusts the generator's dr/cr or effect tables: it derives them from each account's
// type and normal side (V_ACC) and the increase/decrease list on the transaction.

// Shared helpers

const segsOf = (c) => (Array.isArray(c) ? c.map(String) : String(c).split(" | "));
const keyOf = (t) => segsOf(t).join(" | ");
const diffCount = (a, b) => a.reduce((n, s, i) => n + (s !== b[i] ? 1 : 0), 0);

// A segmented choice: the right tuple plus wrong tuples. Easy has exactly 3 options, other levels 5.
// Mixed distances (ticket 022): wrong options differ in 1..n-1 columns (1..2 when n = 2); at least one
// differs in 2+ columns; the answer is never the strictly most common value in every column; at Easy
// both wrong options differ in one shared column and one also in a second. The option set is redrawn
// (same rng) until that holds and counting values does not find the answer; `plaus(tuple)` (optional)
// marks combinations that make sense together, and sets with more plausible wrong options win.
// `extraSegs` ([[column label, value]]) are Build-mode decoys: every value seen in the candidates
// (plus `extra`) that no option already shows in that column.
const OPTION_COUNT = { easy: 4, medium: 6, hard: 6, expert: 6 };
const MIN_DECOYS = { easy: 1, medium: 3, hard: 6, expert: 9 };
const farOk = (d, n) => (n === 2 ? d <= 2 : d < n);
function mixOk(rows, ans, easy) {
  const n = ans.length, key = keyOf(ans);
  const wrong = rows.filter((r) => keyOf(r) !== key);
  const dists = wrong.map((r) => diffCount(r, ans));
  if (!dists.some((d) => d >= 2) || !dists.every((d) => d >= 1 && farOk(d, n))) return false;
  const major = (j) => {
    const cnt = new Map();
    for (const r of rows) cnt.set(r[j], (cnt.get(r[j]) || 0) + 1);
    const mine = cnt.get(ans[j]);
    for (const [v, k] of cnt) if (v !== ans[j] && k >= mine) return false;
    return true;
  };
  if (ans.every((_, j) => major(j))) return false;
  if (easy && !ans.some((_, j) => wrong.every((r) => r[j] !== ans[j]))) return false;
  return true;
}
// Counting attack: the answer is the only option with the highest sum of its values' counts.
function countPick(rows, ans) {
  const counts = ans.map((_, j) => { const m = new Map(); for (const r of rows) m.set(r[j], (m.get(r[j]) || 0) + 1); return m; });
  const score = (r) => r.reduce((s, v, j) => s + counts[j].get(v), 0);
  const a = score(ans), key = keyOf(ans);
  return rows.every((r) => keyOf(r) === key || score(r) < a);
}
// Easy sets with only two columns of two values have too few combinations for 4 options: fall back to 3.
function segChoice(cols, correct, candidates, rng, diff, extra = [], plaus = null, musts = null) {
  for (let w = OPTION_COUNT[diff]; ; w--) {
    try { return segChoiceN(cols, correct, candidates, rng, diff, extra, plaus, musts, w); } catch (e) { if (w <= 3) throw e; }
  }
}
function segChoiceN(cols, correct, candidates, rng, diff, extra, plaus, musts, wantN) {
  const n = cols.length;
  const want = wantN;
  // Medium (ticket 034): at most one surprise option, in half of the questions (50/50 which); about 1 in 10
  // two-column questions removes the right row so "No correct answer" is the answer.
  let med = null;
  if (diff === "medium" && musts === null) {
    const e = escDraw(rng);
    const trueRow = correct;
    const ncaRight = e.nca && n === 2;
    const neiRow = [NEI, ...correct.slice(1)];
    const ncaRow = n === 2 ? [NCA, NCA] : [NCA, ...correct.slice(1)];
    musts = [];
    if (ncaRight) { correct = [NCA, NCA]; candidates = candidates.filter((c) => keyOf(c) !== keyOf(trueRow)); if (e.show && e.which === NEI) { musts.push(neiRow); candidates = [...candidates, neiRow]; } }
    else if (e.show) { const row = e.which === NEI ? neiRow : ncaRow; musts.push(row); candidates = [...candidates, row]; }
    med = { ncaRight, trueKey: keyOf(trueRow), shown: ncaRight || e.show };
  }
  const seen = new Set([keyOf(correct)]);
  const pool = [];
  for (const c of candidates) {
    const d = c.length === n ? diffCount(c, correct) : 0;
    if (d < 1 || !farOk(d, n) || seen.has(keyOf(c))) continue;
    seen.add(keyOf(c));
    pool.push(c);
  }
  const forced = (musts || []).filter((m) => pool.some((c) => keyOf(c) === keyOf(m)));
  let best = null, bestScore = -1;
  for (let t = 0; t < 150 && pool.length >= want - 1; t++) {
    let wrong = rng.shuffle(pool).slice(0, want - 1);
    if (forced.length) wrong = [...forced, ...rng.shuffle(pool).filter((c) => !forced.some((m) => keyOf(m) === keyOf(c))).slice(0, want - 1 - forced.length)];
    const rows = [correct, ...wrong];
    if (!mixOk(rows, correct, diff === "easy")) continue;
    const plausN = plaus ? wrong.filter(plaus).length : 0;
    const score = (countPick(rows, correct) ? 0 : 100) + plausN;
    if (score > bestScore) { bestScore = score; best = wrong; }
    if (score >= 100 + (plaus ? want - 1 : 0)) break;
  }
  if (!best) throw new Error("not enough segmented options");
  const wrong = best;
  const shown = cols.map((_, i) => new Set([correct, ...wrong].map((t) => t[i])));
  const extraSegs = [];
  const add = (i, v) => { if (!shown[i].has(v)) { shown[i].add(v); extraSegs.push([cols[i], v]); } };
  for (const c of candidates) c.forEach((v, i) => add(i, v));
  for (const [col, v] of extra) add(cols.indexOf(col), v);
  // choiceWhy: for each wrong row, the columns where it departs from the right row.
  const choiceWhy = {};
  for (const w of wrong) {
    const bits = cols.map((c, i) => (w[i] !== correct[i] ? `${c}: "${w[i]}" is not right here (it is "${correct[i]}")` : null)).filter(Boolean);
    choiceWhy[w.join(" | ")] = `${bits.join("; ")}.`.slice(0, 200);
  }
  if (med) {
    for (const w of wrong) {
      const k = keyOf(w), first = w[0];
      if (first === NEI) choiceWhy[k] = "Every fact the rule needs is given, so a row can be chosen.";
      else if (first === NCA) choiceWhy[k] = `One row does fit: ${med.trueKey}.`.slice(0, 200);
      else if (med.ncaRight) choiceWhy[k] = `This row does not fit. The row that does (${med.trueKey}) is not offered.`.slice(0, 200);
    }
  }
  return { answerType: "choice", choiceCols: cols, choices: rng.shuffle([correct, ...wrong]), answer: correct, extraSegs: extraSegs.slice(0, 14), choiceWhy, ...(med ? { ncaRight: med.ncaRight, escShown: med.shown, trueKey: med.trueKey } : {}) };
}

function plainChoice(correct, candidates, rng, max = 4, esc = null) {
  const pool = candidates.filter((c) => c !== correct && c !== NEI && c !== NCA);
  if (!esc) {
    const wrong = rng.shuffle(pool).slice(0, max - 1);
    return { answerType: "choice", choices: rng.shuffle([correct, ...wrong]), answer: correct };
  }
  // Medium surprise (ticket 034): one escape option, or the right option removed so "No correct answer" is right.
  const ncaRight = esc.nca;
  const rows = rng.shuffle(pool).slice(0, max - 1);
  if (ncaRight) {
    const decoy = esc.show && esc.which === NEI ? [NEI] : [];
    const wrong = [...decoy, ...rows].slice(0, max - 1);
    return { answerType: "choice", choices: rng.shuffle([NCA, ...wrong]), answer: NCA, ncaRight: true, escShown: true, trueKey: correct, choiceWhy: Object.fromEntries(wrong.map((w) => [w, w === NEI ? "Every fact needed is given, so an option can be chosen." : `This option does not fit. The one that does ("${correct}") is not offered.`.slice(0, 200)])) };
  }
  if (esc.show) {
    const e = esc.which;
    const wrong = [e, ...rows].slice(0, max - 1);
    return { answerType: "choice", choices: rng.shuffle([correct, ...wrong]), answer: correct, ncaRight: false, escShown: true, choiceWhy: { [e]: e === NEI ? "Every fact needed is given, so an option can be chosen." : `One option does fit: "${correct}".`.slice(0, 200) } };
  }
  return { answerType: "choice", choices: rng.shuffle([correct, ...rows.slice(0, max - 1)]), answer: correct, ncaRight: false, escShown: false };
}

// Choice check shared by verify(): shape, distinct options, exactly one right, wrong options never
// differ in every column (with 3+ columns), and `answer` is that right option.
function choiceOk(q, answer, isRight) {
  const ch = q.choices;
  if (!Array.isArray(ch) || ch.length < 2 || ch.length > 6) return false;
  const tuples = ch.map(segsOf);
  const n = q.choiceCols ? q.choiceCols.length : 1;
  if (q.choiceCols && (n < 2 || n > 4)) return false;
  if (tuples.some((t) => t.length !== n)) return false;
  if (new Set(tuples.map((t) => t.join(" | "))).size !== tuples.length) return false;
  const right = tuples.filter((t) => isRight(t));
  if (right.length !== 1) return false;
  if (n > 2 && tuples.some((t) => diffCount(t, right[0]) === n)) return false;
  const a = segsOf(answer);
  if (a.length !== n || diffCount(a, right[0]) !== 0) return false;
  if (!q.choiceCols) return true;
  // Segmented: option count by level, enough Build decoys, and no other block combination right.
  const diff = q.params && q.params.diff;
  if (!OPTION_COUNT[diff] || tuples.length > OPTION_COUNT[diff] || tuples.length < (n === 2 && diff === "easy" ? 3 : OPTION_COUNT[diff])) return false;
  const pools = q.choiceCols.map((_, i) => new Set(tuples.map((t) => t[i])));
  for (const [col, v] of Array.isArray(q.extraSegs) ? q.extraSegs : []) {
    const i = q.choiceCols.indexOf(col);
    if (i < 0 || typeof v !== "string" || !v) return false;
    pools[i].add(v);
  }
  const decoys = pools.reduce((s, p) => s + p.size - 1, 0);
  if (decoys < MIN_DECOYS[diff]) return false;
  let rightCombos = 0;
  const walk = (i, acc) => {
    if (i === n) { if (isRight(acc)) rightCombos++; return; }
    for (const v of pools[i]) walk(i + 1, [...acc, v]);
  };
  walk(0, []);
  return rightCombos === 1;
}

const eqT = (want) => (t) => t.length === want.length && diffCount(t, want) === 0;

// ---- Escape options (ticket 034): "Not enough information" / "No correct answer" -------------------
// escDraw: 3 rng draws in a fixed order. In half of the questions one escape option is shown, 50/50
// which; `nca` (about 1 in 10) means the right row is removed and "No correct answer" is the answer
// (only in 2-column questions, where an all-columns escape row is allowed).
const NEI = "Not enough information", NCA = "No correct answer";
function escDraw(rng) {
  const show = rng.next() < 0.5;
  const which = rng.next() < 0.5 ? NEI : NCA;
  const nca = rng.next() < 0.1;
  return { show, which, nca };
}
// Builds the segmented question. `correct` is the true tuple (an NEI tuple when `isNei`), `cands` the
// wrong candidates, `neiDecoy` the "Not enough information" row to show as a wrong option.
// why: { nei: text for a wrong NEI row, nca: text for a wrong NCA row, miss: text for a guessed row }.
function escSeg(cols, correct, cands, rng, diff, d, neiDecoy, isNei, why) {
  const n = cols.length;
  const ncaRight = d.nca && !isNei && n === 2;
  const ncaDecoy = n === 2 ? [NCA, NCA] : [NCA, ...correct.slice(1)];
  let ans = correct;
  const musts = [];
  if (ncaRight) { ans = [NCA, NCA]; if (d.show && d.which === NEI) musts.push(neiDecoy); }
  else if (isNei) { if (d.show && d.which === NCA) musts.push(ncaDecoy); }
  else if (d.show) musts.push(d.which === NEI ? neiDecoy : ncaDecoy);
  const pool = cands.filter((c) => keyOf(c) !== keyOf(correct) && !musts.some((m) => keyOf(m) === keyOf(c)));
  const r = segChoice(cols, ans, [...pool, ...musts], rng, diff, [], null, musts);
  const trueKey = keyOf(correct);
  const shownKeys = r.choices.map(keyOf);
  const w = {};
  for (const ch of r.choices) {
    const k = keyOf(ch);
    if (k === keyOf(ans)) continue;
    const first = segsOf(ch)[0];
    if (first === NEI) w[k] = why.nei;
    else if (first === NCA) w[k] = why.nca;
    else if (ncaRight) w[k] = `This row does not fit the rule. The row that does (${trueKey}) is not offered, so none of the options is right.`;
    else if (isNei) w[k] = why.miss;
    else continue;
    w[k] = w[k].slice(0, 200);
  }
  r.choiceWhy = { ...r.choiceWhy, ...w };
  return { ...r, ncaRight, escShown: shownKeys.some((k) => /^(Not enough information|No correct answer)( \||$)/.test(k)) };
}
// Adds the last explanation step about the escape option.
function escStep(expl, r, d, isNei, nearly) {
  const steps = (expl.match(/^\d+\./gm) || []).length;
  let t = null;
  if (r.ncaRight) t = `The row that fits (${nearly}) is not among the options, so the answer is **${NCA}**.`;
  else if (isNei) t = `The rule needs the missing fact, so the answer is **${NEI}**. An option that guesses a value would only be a guess.`;
  else if (r.escShown) t = `The escape option is a decoy: ${nearly}, so one of the other rows is right.`;
  return t ? `${expl}\n${steps + 1}. ${t}` : expl;
}
// What escape options a question shows (for the sweep counts; verify does not read it).
const escMeta = (r, d) => ({ shown: r.escShown, which: d.which });
// verify side: the answer is the escape row (right row removed), the recomputed row is not offered.
function escOk(q, answer, want, p) {
  const tup = (c) => segsOf(c);
  if (p.ncaRight) {
    if (q.choiceCols && q.choiceCols.length !== 2) return false;
    if (want[0] === NEI) return false;
    if (q.choices.some((c) => eqT(want)(tup(c)))) return false;
    return choiceOk(q, answer, eqT(want.map(() => NCA)));
  }
  return choiceOk(q, answer, eqT(want));
}
// Medium: the surprise explanation step and params flag, from the fields segChoice/plainChoice set.
function medEscFix(q, diff) {
  if (diff !== "medium" || !q || q.answerType !== "choice") return q;
  if (q.params) q.params.ncaRight = !!q.ncaRight;
  if (q.ncaRight || q.escShown) q.explanation = escStep(q.explanation, q, null, false, q.ncaRight ? q.trueKey : "the question gives every fact the rule needs");
  delete q.ncaRight; delete q.escShown; delete q.trueKey;
  return q;
}

const FIRMS = ["Brightway", "Northfield Food Co", "Kestrel Print", "Bluewater Tool Co", "Oakridge Hotel Group", "Pinecrest Freight", "Redfern Bakery", "Silverline Software", "Harbour Café Co", "Tallow & Wick", "Meadow Dairy", "Ironbridge Engineering"];

function checkDifficulty(d) {
  if (!["easy", "medium", "hard", "expert"].includes(d)) throw new Error(`unknown difficulty ${d}`);
}

import { fmtGroup } from "../../js/lib/mathutil.js";
const money = (n) => `$${fmtGroup(n, 0, 3)}`;

// ---------------------------------------------------------------------------------------------
// Transactions. dr/cr are the generator's own answer; `eff` lists the accounts that change and
// whether each goes up (+1) or down (−1). verify() derives debit and credit from `eff` and the
// account types, so the two tables check each other.

const TX = [
  // easy: cash only
  { id: "equipcash", lvl: 0, text: (a) => `paid ${money(a)} in cash for new equipment`, dr: "Equipment", cr: "Cash", eff: [["Equipment", 1], ["Cash", -1]], altDr: ["Inventory", "Cash", "Capital"], altCr: ["Equipment", "Trade payables", "Capital"] },
  { id: "salecash", lvl: 0, text: (a) => `sold goods for ${money(a)} in cash (ignore the cost of the goods sold)`, dr: "Cash", cr: "Sales revenue", eff: [["Cash", 1], ["Sales revenue", 1]], altDr: ["Sales revenue", "Trade receivables", "Inventory"], altCr: ["Cash", "Capital", "Trade payables"] },
  { id: "capital", lvl: 0, text: (a) => `received ${money(a)} of the owner's personal savings into the business bank account`, dr: "Cash", cr: "Capital", eff: [["Cash", 1], ["Capital", 1]], altDr: ["Capital", "Drawings", "Bank loan"], altCr: ["Cash", "Sales revenue", "Bank loan"] },
  { id: "rent", lvl: 0, text: (a) => `paid this month's rent of ${money(a)}`, dr: "Rent expense", cr: "Cash", eff: [["Rent expense", 1], ["Cash", -1]], altDr: ["Cash", "Capital", "Trade payables"], altCr: ["Rent expense", "Sales revenue", "Capital"] },
  { id: "wages", lvl: 0, text: (a) => `paid staff wages of ${money(a)}`, dr: "Wages expense", cr: "Cash", eff: [["Wages expense", 1], ["Cash", -1]], altDr: ["Cash", "Trade payables", "Drawings"], altCr: ["Wages expense", "Capital", "Trade payables"] },
  { id: "loan", lvl: 0, text: (a) => `took out a bank loan of ${money(a)}, paid into its bank account`, dr: "Cash", cr: "Bank loan", eff: [["Cash", 1], ["Bank loan", 1]], altDr: ["Bank loan", "Interest expense", "Capital"], altCr: ["Cash", "Capital", "Sales revenue"] },
  { id: "invcash", lvl: 0, text: (a) => `bought goods for resale for ${money(a)} in cash`, dr: "Inventory", cr: "Cash", eff: [["Inventory", 1], ["Cash", -1]], altDr: ["Cash", "Sales revenue", "Equipment"], altCr: ["Inventory", "Trade payables", "Sales revenue"] },
  { id: "elec", lvl: 0, text: (a) => `paid an electricity bill of ${money(a)}`, dr: "Electricity expense", cr: "Cash", eff: [["Electricity expense", 1], ["Cash", -1]], altDr: ["Cash", "Trade payables", "Equipment"], altCr: ["Electricity expense", "Trade payables", "Capital"] },
  { id: "intinc", lvl: 0, text: (a) => `received bank interest of ${money(a)}`, dr: "Cash", cr: "Interest income", eff: [["Cash", 1], ["Interest income", 1]], altDr: ["Interest income", "Interest expense", "Bank loan"], altCr: ["Cash", "Bank loan", "Capital"] },
  // medium: credit and settlements
  { id: "invcredit", lvl: 1, text: (a) => `bought goods for resale costing ${money(a)} on credit from a supplier`, dr: "Inventory", cr: "Trade payables", eff: [["Inventory", 1], ["Trade payables", 1]], altDr: ["Trade payables", "Trade receivables", "Cash"], altCr: ["Cash", "Trade receivables", "Inventory"] },
  { id: "salecredit", lvl: 1, text: (a) => `sold goods for ${money(a)} on credit to a customer (ignore the cost of the goods sold)`, dr: "Trade receivables", cr: "Sales revenue", eff: [["Trade receivables", 1], ["Sales revenue", 1]], altDr: ["Trade payables", "Cash", "Sales revenue"], altCr: ["Trade receivables", "Trade payables", "Cash"] },
  { id: "custpays", lvl: 1, text: (a) => `received ${money(a)} from a credit customer, settling what they owed`, dr: "Cash", cr: "Trade receivables", eff: [["Cash", 1], ["Trade receivables", -1]], altDr: ["Trade receivables", "Trade payables", "Sales revenue"], altCr: ["Sales revenue", "Trade payables", "Cash"] },
  { id: "paysupp", lvl: 1, text: (a) => `paid a supplier ${money(a)} that it owed for earlier credit purchases`, dr: "Trade payables", cr: "Cash", eff: [["Trade payables", -1], ["Cash", -1]], altDr: ["Inventory", "Trade receivables", "Cash"], altCr: ["Trade payables", "Inventory", "Trade receivables"] },
  { id: "repay", lvl: 1, text: (a) => `repaid ${money(a)} of its bank loan (no interest included)`, dr: "Bank loan", cr: "Cash", eff: [["Bank loan", -1], ["Cash", -1]], altDr: ["Interest expense", "Cash", "Capital"], altCr: ["Bank loan", "Interest income", "Capital"] },
  { id: "drawcash", lvl: 1, text: (a) => `paid the owner ${money(a)} from the business bank account for personal use`, dr: "Drawings", cr: "Cash", eff: [["Drawings", 1], ["Cash", -1]], altDr: ["Wages expense", "Cash", "Trade payables"], altCr: ["Drawings", "Capital", "Sales revenue"] },
  { id: "vancredit", lvl: 1, text: (a) => `bought a delivery van for ${money(a)} on credit from a car dealer`, dr: "Vehicles", cr: "Other payables", eff: [["Vehicles", 1], ["Other payables", 1]], altDr: ["Inventory", "Other payables", "Cash"], altCr: ["Cash", "Vehicles", "Trade receivables"] },
  { id: "intexp", lvl: 1, text: (a) => `paid ${money(a)} of interest on its bank loan`, dr: "Interest expense", cr: "Cash", eff: [["Interest expense", 1], ["Cash", -1]], altDr: ["Bank loan", "Interest income", "Cash"], altCr: ["Interest expense", "Bank loan", "Interest income"] },
  // hard: returns, write-offs, goods for own use, prepayments, depreciation, disposals at cost
  { id: "retout", lvl: 2, text: (a) => `returned faulty goods costing ${money(a)} to a supplier it had bought from on credit`, dr: "Trade payables", cr: "Inventory", eff: [["Trade payables", -1], ["Inventory", -1]], altDr: ["Inventory", "Trade receivables", "Cash"], altCr: ["Trade payables", "Cash", "Sales revenue"] },
  { id: "retin", lvl: 2, text: (a) => `accepted back goods sold for ${money(a)} on credit, returned by a customer (ignore the inventory coming back)`, dr: "Sales returns", cr: "Trade receivables", eff: [["Sales returns", 1], ["Trade receivables", -1]], altDr: ["Trade receivables", "Trade payables", "Cash"], altCr: ["Sales returns", "Trade payables", "Cash"] },
  { id: "baddebt", lvl: 2, text: (a) => `wrote off ${money(a)} owed by a credit customer who has gone out of business`, dr: "Irrecoverable debts", cr: "Trade receivables", eff: [["Irrecoverable debts", 1], ["Trade receivables", -1]], altDr: ["Trade receivables", "Cash", "Trade payables"], altCr: ["Irrecoverable debts", "Cash", "Trade payables"] },
  { id: "drawgoods", lvl: 2, text: (a) => `let the owner take goods costing ${money(a)} from inventory for personal use`, dr: "Drawings", cr: "Inventory", eff: [["Drawings", 1], ["Inventory", -1]], altDr: ["Inventory", "Wages expense", "Sales revenue"], altCr: ["Drawings", "Cash", "Sales revenue"] },
  { id: "prepay", lvl: 2, text: (a) => `paid ${money(a)} for next year's insurance cover in advance (recorded as a prepayment)`, dr: "Prepaid insurance", cr: "Cash", eff: [["Prepaid insurance", 1], ["Cash", -1]], altDr: ["Cash", "Trade payables", "Equipment"], altCr: ["Prepaid insurance", "Trade payables", "Capital"] },
  { id: "deprec", lvl: 2, text: (a) => `charged depreciation of ${money(a)} on its equipment for the year`, dr: "Depreciation expense", cr: "Accumulated depreciation", eff: [["Depreciation expense", 1], ["Accumulated depreciation", 1]], altDr: ["Accumulated depreciation", "Cash", "Equipment"], altCr: ["Depreciation expense", "Cash", "Capital"] },
  { id: "sellequip", lvl: 2, text: (a) => `sold unused equipment for ${money(a)} in cash, exactly what it cost (it had no depreciation)`, dr: "Cash", cr: "Equipment", eff: [["Cash", 1], ["Equipment", -1]], altDr: ["Equipment", "Inventory", "Sales revenue"], altCr: ["Sales revenue", "Inventory", "Cash"] },
];
const TX_BY = Object.fromEntries(TX.map((t) => [t.id, t]));
const LVL = { easy: 0, medium: 1, hard: 2 };

const DE_HINTS = [
  "Find the two accounts that change, and whether each goes up or down.",
  "Assets, expenses and drawings go **up on the debit** side. Liabilities, capital and income go **up on the credit** side. A decrease goes on the opposite side.",
];

function amountFor(rng) {
  return rng.pick([rng.int(2, 99) * 10, rng.int(4, 60) * 50, rng.int(2, 40) * 100]);
}

// Wrong pairs: change the debit, the credit, or both. A pair naming one account on both sides
// is never offered as an option, but its block stays as a Build decoy.
function deCands(t) {
  const both = [];
  for (const d of t.altDr) for (const c of t.altCr) both.push([d, c]);
  return [...t.altDr.map((d) => [d, t.cr]), ...t.altCr.map((c) => [t.dr, c]), ...both].filter((c) => c[0] !== c[1]);
}
function deExtra(t) {
  return [...t.altDr.map((d) => ["Debit", d]), ...t.altCr.map((c) => ["Credit", c])];
}

function genDoubleEntry(diff, rng) {
  const firm = rng.pick(FIRMS);
  if (diff !== "expert") {
    const pool = TX.filter((t) => t.lvl === LVL[diff]);
    const t = rng.pick(pool);
    const a = amountFor(rng);
    const up = t.eff.map(([acc, s]) => `${acc} ${s > 0 ? "increases" : "decreases"}`).join("; ");
    return {
      prompt: `${firm} ${t.text(a)}. Using **double entry**, which account is debited and which is credited?`,
      ...segChoice(["Debit", "Credit"], [t.dr, t.cr], deCands(t), rng, diff, deExtra(t)),
      explanation: `1. Find the two accounts that change: ${up}.\n2. Rule: assets, expenses and drawings go up on the debit side; liabilities, capital and income go up on the credit side; a decrease goes on the opposite side.\n3. Debit column: **${t.dr}** ${money(a)}.\n4. Credit column: **${t.cr}** ${money(a)}.\n5. Tempting rows swap a side or name an account that does not change, so one column fails.`,
      hints: DE_HINTS,
      params: { diff, kind: "de", tx: t.id, amount: a },
    };
  }
  // expert: post several transactions and find one account's balance
  const targets = ["Cash", "Trade receivables", "Trade payables"];
  const target = rng.pick(targets);
  const touching = TX.filter((t) => t.eff.some(([acc]) => acc === target));
  const steps = [];
  for (let i = 0; i < 4; i++) {
    const t = rng.pick(i < 2 ? touching : TX.filter((x) => x.lvl <= 2));
    steps.push({ tx: t.id, amount: amountFor(rng) });
  }
  const open = rng.int(0, 1) ? rng.int(5, 40) * 100 : 0;
  const assetLike = target !== "Trade payables";
  const posts = steps.filter((s) => TX_BY[s.tx].dr === target || TX_BY[s.tx].cr === target).length;
  let net = assetLike ? open : -open; // debit-positive
  for (const s of steps) {
    const t = TX_BY[s.tx];
    if (t.dr === target) net += s.amount;
    if (t.cr === target) net -= s.amount;
  }
  if (net === 0 || posts < 2) return genDoubleEntry("expert", rng);
  const openTxt = open ? `${target} starts the month with a **${assetLike ? "debit" : "credit"}** balance of ${money(open)}. ` : `${target} starts the month with a zero balance. `;
  const sideN = net > 0 ? "Debit" : "Credit";
  return {
    prompt: `${openTxt}During the month, ${firm}:\n\n${steps.map((s, i) => `${i + 1}. ${TX_BY[s.tx].text(s.amount)}`).join("\n")}\n\nPost the entries that affect **${target}** and balance the account.`,
    answerType: "multi",
    parts: [
      { id: "balance", label: "Balance", ask: `What is the closing balance of ${target}, as a positive amount (number only)?`, answerType: "number", answer: Math.abs(net), tolerance: 0, hint: `Only post transactions that touch ${target}. Debits on one side, credits on the other; the balance is the difference.` },
      { id: "side", label: "Side", ask: "Is it a debit or a credit balance?", answerType: "choice", answer: sideN, choices: ["Debit", "Credit"], hint: "The balance sits on the side with the bigger total." },
    ],
    explanation: `${open ? `1. Opening ${assetLike ? "debit" : "credit"} balance: ${money(open)}.\n` : ""}${steps.map((s, i) => {
      const t = TX_BY[s.tx];
      const k = i + 1 + (open ? 1 : 0);
      if (t.dr === target) return `${k}. Debit ${money(s.amount)} (${t.text(s.amount)}).`;
      if (t.cr === target) return `${k}. Credit ${money(s.amount)} (${t.text(s.amount)}).`;
      return `${k}. No entry in ${target}: ${t.text(s.amount)}.`;
    }).join("\n")}\n${steps.length + 1 + (open ? 1 : 0)}. Net of debits and credits: **${money(Math.abs(net))} ${sideN.toLowerCase()}** balance.`,
    params: { diff, kind: "ledger", target, open, assetLike, steps },
  };
}

// ---------------------------------------------------------------------------------------------
// Accounting concepts

const CONCEPTS = ["Accruals (matching)", "Prudence", "Consistency", "Going concern", "Business entity", "Materiality"];
// right: the correct treatment; wrong: tempting treatments; mistake: the wrong one done, as a past action.
const SCEN = [
  { c: 0, sit: (f, a) => `${f}'s electricity bill of ${money(a)} for December arrives, and is paid, in January. The year ends on 31 December.`, right: "Expense it in December's year", wrong: ["Expense it next year, when paid", "Leave it out of the accounts"], mistake: (f, a) => `${f} left December's ${money(a)} electricity bill out of this year's accounts because it was paid in January.` },
  { c: 0, sit: (f, a) => `Staff at ${f} earned ${money(a)} of wages in the last week of the year, to be paid in the first week of next year.`, right: "Record the wages this year", wrong: ["Record the wages next year", "Record half in each year"], mistake: (f, a) => `${f} recorded ${money(a)} of wages earned this year as next year's expense, because they were paid next year.` },
  { c: 0, sit: (f, a) => `${f} bought a machine for ${money(a)}. It will help earn revenue for the next 5 years.`, right: "Spread its cost over 5 years", wrong: ["Expense it all this year", "Expense it in year 5"], mistake: (f, a) => `${f} charged the full ${money(a)} cost of a machine that will be used for 5 years as this year's expense.` },
  { c: 0, sit: (f, a) => `A tenant owes ${f} ${money(a)} of rent for the year's final month and will pay it next year.`, right: "Record the income this year", wrong: ["Record the income next year", "Never record the income"], mistake: (f, a) => `${f} left ${money(a)} of rent earned this year out of this year's income because the tenant pays next year.` },
  { c: 1, sit: (f, a) => `A customer who owes ${f} ${money(a)} has gone bankrupt and will not pay.`, right: "Write the debt off now", wrong: ["Keep it as a receivable", "Wait until next year to decide"], mistake: (f, a) => `${f} still shows ${money(a)} owed by a bankrupt customer as a receivable.` },
  { c: 1, sit: (f, a) => `Inventory at ${f} cost ${money(a)}, but is now damaged and can only be sold for much less.`, right: "Value it at the lower amount", wrong: ["Keep it at its original cost", "Value it at its normal price"], mistake: (f, a) => `${f} valued damaged inventory at its full cost of ${money(a)}, although it can only be sold for much less.` },
  { c: 1, sit: (f, a) => `${f} hopes to win a contract worth ${money(a)} next year, but nothing has been agreed.`, right: "Do not record the income", wrong: ["Record the income now", "Record half the income now"], mistake: (f, a) => `${f} included ${money(a)} of profit from a contract it only hopes to win next year.` },
  { c: 2, sit: (f) => `${f} has always depreciated its vans with the straight-line method. Nothing about how the vans are used has changed.`, right: "Keep using straight-line", wrong: ["Switch method to raise profit", "Pick a method each year"], mistake: (f) => `${f} switched van depreciation from straight-line to another method this year just to show a higher profit.` },
  { c: 2, sit: (f) => `${f} has always valued inventory using FIFO, and its business has not changed.`, right: "Keep valuing inventory by FIFO", wrong: ["Change the method every year", "Use whichever gives more profit"], mistake: (f) => `${f} changed its inventory valuation method this year only because the new one gave a higher profit.` },
  { c: 3, sit: (f) => `${f} is expected to keep trading normally for the foreseeable future.`, right: "Value assets at cost less depreciation", wrong: ["Value assets at forced-sale prices", "Value assets at zero"], mistake: (f) => `${f}, which expects to keep trading for many years, valued its machines at the price they would fetch in a quick forced sale.` },
  { c: 3, sit: (f) => `${f} will close next month, and all of its assets will be sold off.`, right: "Value assets at break-up value", wrong: ["Keep assets at cost less depreciation", "Value assets at their original cost"], mistake: (f) => `${f}, which closes next month, still values its assets at cost less depreciation instead of what they will sell for.` },
  { c: 4, sit: (f, a) => `The owner of ${f} pays ${money(a)} for a family holiday from the business bank account.`, right: "Record it as drawings", wrong: ["Record it as a business expense", "Leave it out of the accounts"], mistake: (f, a) => `${f} recorded the owner's ${money(a)} family holiday as a business expense.` },
  { c: 4, sit: (f, a) => `The owner of ${f} pays a ${money(a)} business supplier invoice from a personal bank account.`, right: "Record it as extra capital", wrong: ["Ignore it: not business money", "Record it as business income"], mistake: (f, a) => `${f} left out a ${money(a)} supplier invoice because the owner paid it from a personal account.` },
  { c: 5, sit: (f) => `${f} buys a $12 stapler that should last 10 years.`, right: "Expense it straight away", wrong: ["Depreciate it over 10 years", "Show it as a non-current asset"], mistake: (f) => `${f} recorded a $12 stapler as a non-current asset and is depreciating it over 10 years.` },
  { c: 5, sit: (f) => `${f}, with sales of $40 million, finds an $8 petty cash difference.`, right: "Treat it as immaterial", wrong: ["Restate the published accounts", "Delay the accounts to investigate"], mistake: (f) => `${f}, with sales of $40 million, delayed its accounts for a month to trace an $8 petty cash difference.` },
];

const CONCEPT_HINTS = [
  "Accruals (matching): record income and expenses when they are earned or used, not when cash moves. Prudence: do not overstate assets or profit. Consistency: keep the same methods. Going concern: assume the business carries on. Business entity: keep the owner's money separate. Materiality: tiny items need not be treated precisely.",
];

function genConcepts(diff, rng) {
  const firm = rng.pick(FIRMS);
  const idx = rng.int(0, SCEN.length - 1);
  const s = SCEN[idx];
  const a = amountFor(rng);
  const concept = CONCEPTS[s.c];
  if (diff === "easy") {
    return {
      prompt: `${s.sit(firm, a)} Which **accounting concept** decides how ${firm} should record this?`,
      ...plainChoice(concept, CONCEPTS, rng),
      explanation: `1. Ask what rule the situation is about.\n2. The correct treatment is "${s.right.toLowerCase()}".\n3. The rule behind it is **${concept.toLowerCase()}**; the other concepts do not decide this case.`,
      hints: CONCEPT_HINTS,
      params: { diff, kind: "concept", idx },
    };
  }
  if (diff === "medium") {
    // The concept is not named or asked for: apply it to choose the treatment it requires. Six options
    // (ticket 034): the scenario's own wrong treatments first, then other treatments of the same concept,
    // then treatments from other concepts; one surprise option in half of the questions.
    const esc = escDraw(rng);
    const tier1 = s.wrong;
    const tier2 = [...new Set(SCEN.filter((x) => x.c === s.c && x !== s).flatMap((x) => [x.right, ...x.wrong]))].filter((x) => !tier1.includes(x) && x !== s.right);
    const tier3 = [...new Set(SCEN.filter((x) => x.c !== s.c).flatMap((x) => [x.right, ...x.wrong]))];
    const pool = [...tier1, ...rng.shuffle(tier2), ...rng.shuffle(tier3)].slice(0, 5);
    return {
      prompt: `${s.sit(firm, a)} How should ${firm} record or treat this?`,
      ...plainChoice(s.right, pool, rng, 6, esc),
      explanation: `1. Decide which concept applies: **${concept.toLowerCase()}**.\n2. Apply it: **${s.right.toLowerCase()}**.\n3. The other options break that rule (for example "${s.wrong[0].toLowerCase()}").`,
      hints: CONCEPT_HINTS,
      params: { diff, kind: "concepttreat", idx },
    };
  }
  if (rng.next() >= 0.2) return genConceptNumbers(rng, firm, diff);
  // Hard: two mistakes in one set of accounts, from different concepts; name what each one breaks
  // and the correct treatment of each.
  let idx2;
  do idx2 = rng.int(0, SCEN.length - 1); while (SCEN[idx2].c === s.c);
  const s2 = SCEN[idx2];
  const a2 = amountFor(rng);
  const concept2 = CONCEPTS[s2.c];
  const cands = [];
  for (const c1 of CONCEPTS) for (const t1 of [s.right, ...s.wrong]) for (const c2 of CONCEPTS) for (const t2 of [s2.right, ...s2.wrong]) cands.push([c1, t1, c2, t2]);
  return {
    prompt: `An accountant finds two mistakes in ${firm}'s accounts.\n\n1. ${s.mistake(firm, a)}\n2. ${s2.mistake(firm, a2)}\n\nFor each mistake, which **accounting concept** does it break, and what is the correct treatment?`,
    ...segChoice(["Mistake 1 breaks", "Fix for 1", "Mistake 2 breaks", "Fix for 2"], [concept, s.right, concept2, s2.right], cands, rng, diff),
    explanation: `1. Mistake 1 breaks **${concept.toLowerCase()}**.\n2. Its fix: **${s.right.toLowerCase()}**.\n3. Mistake 2 breaks **${concept2.toLowerCase()}**.\n4. Its fix: **${s2.right.toLowerCase()}**.\n5. A row fails if it pairs a mistake with the wrong concept or with a fix that belongs to another concept.`,
    hints: [...CONCEPT_HINTS, "Take the mistakes one at a time: ask what the firm did wrong, then which rule tells it what to do instead."],
    params: { diff, kind: "conceptfix2", idx, idx2 },
  };
}

// Hard (ticket 034): numbers decide the label, sometimes with the one fact the stated rule needs left out.
// Every kind has three columns: the concept, then two figures (or a figure and a verdict).
function genConceptNumbers(rng, firm, diff) {
  const d = escDraw(rng);
  const kind = rng.pick(["material", "prudence", "spread"]);
  const isNei = rng.next() < 0.22;
  const cols3 = (concept, v1, v2) => {
    const cands = [];
    for (const c of CONCEPTS) for (const a of v1) for (const b of v2) cands.push([c, a, b]);
    return cands;
  };
  let cols, correct, cands, neiDecoy, why, prompt, explanation, hints, params;
  if (kind === "material") {
    const T = rng.pick([1, 2, 5]);
    const R = rng.int(20, 200) * 1000;
    let ts;
    do ts = rng.int(3, T * 30); while (ts === T * 10);
    const E = (ts * R) / 1000;
    const profit = rng.int(2, 9) * 1000 * rng.int(2, 9);
    const what = rng.pick(["its closing inventory", "a month of delivery costs", "a supplier invoice"]);
    const share = `${(ts / 10).toFixed(1)}%`;
    const material = ts / 10 > T ? "Material" : "Not material";
    const v1 = uniq([share, `${(ts / 5).toFixed(1)}%`, `${(ts * 10 / 10).toFixed(0)}%`, `${((ts / 10) * 2 + 1).toFixed(1)}%`].filter((x) => x !== share).concat([share]));
    const v2 = ["Material", "Not material"];
    cols = ["Concept", "Share of revenue", "Verdict"];
    correct = isNei ? ["Materiality", NEI, NEI] : ["Materiality", share, material];
    cands = cols3("Materiality", v1, v2);
    if (isNei) for (const c of CONCEPTS) for (const a of v1) { cands.push([c, a, NEI]); cands.push([c, NEI, v2[0]]); cands.push([c, NEI, NEI]); }
    neiDecoy = ["Materiality", NEI, NEI];
    why = { nei: "The revenue is given, so the error can be turned into a share of revenue.", nca: `One option matches the rule: ${correct.join(" / ")}.`, miss: "Guessed a share, but revenue is not given, so the share cannot be worked out." };
    prompt = `For this exercise, an error counts as **material** if it is **more than ${T}%** of revenue. ${firm} finds that ${what} was overstated by **${money(E)}**. ${isNei ? `Its profit for the year was **${money(profit)}**.` : `Its revenue for the year was **${money(R)}**; its profit was **${money(profit)}**.`} Which accounting concept applies, what share of revenue is the error (1 decimal place), and is it material?`;
    explanation = isNei
      ? `1. The concept is **materiality**: small errors need not be corrected.\n2. The rule compares the error with **revenue**.\n3. Revenue is not given (only the profit, which the rule does not use), so the share cannot be found.\n4. Without the share, materiality cannot be judged.`
      : `1. The concept is **materiality**.\n2. Share of revenue: ${money(E)} ÷ ${money(R)} × 100 = **${share}**.\n3. The rule: material if more than ${T}%. ${share} is ${material === "Material" ? "above" : "not above"} ${T}%, so **${material.toLowerCase()}**.\n4. The profit figure is not part of the rule.`;
    hints = [...CONCEPT_HINTS, "Share = error ÷ revenue × 100; compare it with the stated percentage. Check that revenue is given."];
    params = { diff, kind: "cmaterial", missing: isNei, T };
  } else if (kind === "prudence") {
    const pc = rng.pick([10, 20, 25, 40, 50]);
    const O = rng.int(2, 20) * 1000;
    const R = O + rng.int(5, 40) * 1000;
    const allow = (pc * O) / 100, net = R - allow;
    const wrongBase = (pc * R) / 100;
    const v1 = uniq([money(allow), money(wrongBase), money(O), money(R - O)]);
    const v2 = uniq([money(net), money(R), money(R - wrongBase), money(O - allow)]);
    cols = ["Concept", "Allowance", "Receivables shown"];
    correct = isNei ? ["Prudence", NEI, NEI] : ["Prudence", money(allow), money(net)];
    cands = cols3("Prudence", v1, v2);
    if (isNei) for (const c of CONCEPTS) for (const a of v1) { cands.push([c, a, NEI]); cands.push([c, NEI, v2[0]]); cands.push([c, NEI, NEI]); }
    neiDecoy = ["Prudence", NEI, NEI];
    why = { nei: "The overdue amount is given, so the allowance can be worked out.", nca: `One option matches the rule: ${correct.join(" / ")}.`, miss: "Guessed an allowance, but the overdue amount is not given, so it cannot be worked out." };
    prompt = `For this exercise, ${firm} sets aside an **allowance of ${pc}%** of the receivables that are more than 90 days overdue, and shows receivables less that allowance. Receivables total **${money(R)}**${isNei ? ", and some customers are paying late" : `, of which **${money(O)}** are more than 90 days overdue`}. Which accounting concept applies, what is the allowance, and what are receivables shown at?`;
    explanation = isNei
      ? `1. The concept is **prudence**: do not overstate assets.\n2. Allowance = ${pc}% × the receivables over 90 days overdue.\n3. That overdue amount is not given (only the total), so the allowance cannot be found.\n4. Receivables shown = total − allowance, so that cannot be found either.`
      : `1. The concept is **prudence**: do not overstate assets.\n2. Allowance = ${pc}% × ${money(O)} = **${money(allow)}**.\n3. Receivables shown = ${money(R)} − ${money(allow)} = **${money(net)}**.\n4. Taking ${pc}% of the whole ${money(R)} would apply the rate to the wrong base.`;
    hints = [...CONCEPT_HINTS, "The allowance applies only to the overdue part. Check that amount is given."];
    params = { diff, kind: "cprudence", missing: isNei, pc };
  } else {
    const N = rng.pick([4, 5, 8, 10]);
    const C = N * rng.int(2, 20) * 500;
    const charge = C / N, left = C - charge;
    const v1 = uniq([money(charge), money(C), money(left), money(C / 2)]);
    const v2 = uniq([money(left), money(C), money(charge), money(0)]);
    cols = ["Concept", "Charge this year", "Left on balance sheet"];
    correct = isNei ? ["Accruals (matching)", NEI, NEI] : ["Accruals (matching)", money(charge), money(left)];
    cands = cols3("Accruals (matching)", v1, v2);
    if (isNei) for (const c of CONCEPTS) for (const a of v1) { cands.push([c, a, NEI]); cands.push([c, NEI, v2[0]]); cands.push([c, NEI, NEI]); }
    neiDecoy = ["Accruals (matching)", NEI, NEI];
    why = { nei: `The machine's life (${N} years) is given, so the yearly charge can be worked out.`, nca: `One option matches the rule: ${correct.join(" / ")}.`, miss: "Guessed a charge, but the machine's life is not given, so it cannot be worked out." };
    prompt = `On the first day of the year, ${firm} bought a machine for **${money(C)}**${isNei ? " that will help earn revenue for several years" : ` that will help earn revenue for **${N} years**`}, with no resale value. For this exercise its cost is spread evenly over those years. Which accounting concept applies, how much is charged this year, and what is left on the balance sheet at the year end?`;
    explanation = isNei
      ? `1. The concept is **accruals (matching)**: spread the cost over the years it helps earn revenue.\n2. Yearly charge = cost ÷ number of years.\n3. The number of years is not given, so neither the charge nor the amount left can be found.`
      : `1. The concept is **accruals (matching)**: spread the cost over the years it helps earn revenue.\n2. Charge this year: ${money(C)} ÷ ${N} = **${money(charge)}**.\n3. Left on the balance sheet: ${money(C)} − ${money(charge)} = **${money(left)}**.\n4. Charging the whole ${money(C)} now would ignore the matching rule.`;
    hints = [...CONCEPT_HINTS, "Divide the cost by the number of years. Check that the number of years is given."];
    params = { diff, kind: "cspread", missing: isNei, N0: !isNei };
  }
  const r = escSeg(cols, correct, cands, rng, diff, d, neiDecoy, isNei, why);
  explanation = escStep(explanation, r, d, isNei, "every figure the rule needs is given");
  return { prompt, ...spec(r, correct), explanation, hints, params: { ...params, ncaRight: r.ncaRight, esc: escMeta(r, d) } };
}

// ---------------------------------------------------------------------------------------------
// Classification

const STATEMENTS = ["Balance sheet", "Income statement"];
const CATS = ["Current asset", "Non-current asset", "Current liability", "Non-current liability", "Equity", "Income", "Expense"];
const ELEMENTS = ["Asset", "Liability", "Equity", "Income", "Expense"];
const ITEMS = [
  ["goods held in the warehouse, ready to sell", 0], ["money owed by credit customers", 0], ["cash in the business bank account", 0], ["rent paid in advance for the next 3 months", 0],
  ["delivery vans expected to be used for 6 years", 1], ["the factory building the firm owns", 1], ["production machinery", 1], ["office furniture", 1],
  ["money owed to suppliers for goods bought on credit", 2], ["a bank overdraft", 2], ["wages owed to staff at the year end", 2], ["electricity used but not yet billed (an accrual)", 2],
  ["a bank loan repayable in 8 years' time", 3], ["a mortgage on the factory, repayable over 20 years", 3],
  ["the capital the owner put into the business", 4], ["profits kept in the business from earlier years", 4],
  ["revenue from selling goods to customers", 5], ["rent received from a tenant", 5], ["interest received on savings", 5], ["commission earned for selling a partner's products", 5],
  ["staff wages for the year", 6], ["advertising costs", 6], ["depreciation of equipment for the year", 6], ["interest paid on a bank loan", 6], ["insurance for the year", 6],
];
const CAT_ELEMENT = [0, 0, 1, 1, 2, 3, 4];

// Hard: the 12-month rule with a stated time. side 0 = asset, 1 = liability.
const TIMED = [
  { side: 1, text: (w) => `a bank loan that must be repaid in one payment ${w}`, nt: "a bank loan whose repayment date has not yet been agreed" },
  { side: 1, text: (w) => `a deposit received from a customer for goods to be delivered ${w}`, nt: "a deposit received from a customer for goods whose delivery date has not been set" },
  { side: 0, text: (w) => `shares in another company, which the firm plans to sell ${w}`, nt: "shares in another company, which the firm has not decided when to sell" },
  { side: 0, text: (w) => `a loan the firm made to a supplier, to be repaid to the firm ${w}`, nt: "a loan the firm made to a supplier, with no repayment date agreed" },
  { side: 1, text: (w) => `money owed to an equipment supplier, due ${w}`, nt: "money owed to an equipment supplier; no due date is shown on the invoice" },
  { side: 0, text: (w) => `money owed by a customer who has agreed to pay ${w}`, nt: "money owed by a customer who has not said when they will pay" },
];

const CLASS_HINTS = [
  "Assets, liabilities and equity are balances on one date: the **balance sheet**. Income and expenses happen over the year: the **income statement**.",
  "**Current** means due, or used up, within 12 months; longer is **non-current**.",
];

function genClassify(diff, rng) {
  const firm = rng.pick(FIRMS);
  if (diff === "easy") {
    const i = rng.int(0, ITEMS.length - 1);
    const el = ELEMENTS[CAT_ELEMENT[ITEMS[i][1]]];
    return {
      prompt: `For ${firm}, how is **${ITEMS[i][0]}** classified?`,
      ...plainChoice(el, ELEMENTS, rng),
      explanation: `1. Ask: does the firm own it, owe it, earn it or use it up?\n2. ${ITEMS[i][0][0].toUpperCase() + ITEMS[i][0].slice(1)} is a${/^[AEIOU]/.test(el) ? "n" : ""} **${el.toLowerCase()}** (${CATS[ITEMS[i][1]].toLowerCase()}).`,
      hints: ["Owns → asset. Owes → liability. Owner's stake → equity. Earned over the year → income. Used up over the year → expense."],
      params: { diff, kind: "element", i },
    };
  }
  const cands = [];
  for (const s of STATEMENTS) for (const c of CATS) cands.push([s, c]);
  if (diff === "medium") {
    const i = rng.int(0, ITEMS.length - 1);
    const cat = CATS[ITEMS[i][1]];
    const st = ITEMS[i][1] <= 4 ? STATEMENTS[0] : STATEMENTS[1];
    return {
      prompt: `${firm} must classify **${ITEMS[i][0]}**. Which financial statement does it appear on, and in which category?`,
      ...segChoice(["Statement", "Category"], [st, cat], cands, rng, diff),
      explanation: `1. Category column: ${ITEMS[i][0]} is **${cat.toLowerCase()}**.\n2. Statement column: ${ITEMS[i][1] <= 4 ? "assets, liabilities and equity go on the balance sheet" : "income and expenses go on the income statement"}, so **${st}**.\n3. A row fails if its statement does not match its category.`,
      hints: CLASS_HINTS,
      params: { diff, kind: "classify", i },
    };
  }
  return genClassifyHard(rng, firm, diff, cands);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const spec = (r, correct) => ({ answerType: r.answerType, choiceCols: r.choiceCols, choices: r.choices, answer: r.ncaRight ? [NCA, NCA] : correct, extraSegs: r.extraSegs, choiceWhy: r.choiceWhy });
const uniq = (xs) => [...new Set(xs)];

function genClassifyHard(rng, firm, diff, stmtCands) {
  const d = escDraw(rng);
  const kind = rng.pick(["timed", "timed", "split", "prepaid"]);
  const isNei = rng.next() < 0.22;
  if (kind === "timed") {
    const ti = rng.int(0, TIMED.length - 1);
    let n = rng.int(2, 36);
    if (n === 12) n = 13;
    const useDate = rng.next() < 0.5;
    const t = TIMED[ti];
    const when = useDate ? `at the end of ${MONTHS[(n - 1) % 12]} ${2027 + Math.floor((n - 1) / 12)}` : `in ${n} months`;
    const cat = CATS[(t.side === 0 ? 0 : 2) + (n > 12 ? 1 : 0)];
    const correct = isNei ? ["Balance sheet", NEI] : ["Balance sheet", cat];
    const cands = stmtCands.map((c) => c.slice());
    if (isNei) for (const st of STATEMENTS) cands.push([st, NEI]);
    const neiDecoy = ["Balance sheet", NEI];
    if (!isNei) cands.push(neiDecoy);
    const r = escSeg(["Statement", "Category"], correct, cands, rng, diff, d, neiDecoy, isNei, {
      nei: `The due date is given (${when}), so the 12-month rule can be applied.`,
      nca: `One option matches the rule: ${correct.join(" / ")}.`,
      miss: "Guessed a category, but no due date is given, so the 12-month rule cannot be applied.",
    });
    let explanation = isNei
      ? `1. Owed or owning? ${t.side === 0 ? "The firm is owed it or owns it: an **asset**" : "The firm owes it: a **liability**"}, so it is on the **balance sheet**.\n2. Current or non-current depends on the 12-month rule, which needs the time until it is due or sold.\n3. The prompt does not say when, so the category cannot be decided.`
      : `1. Owed or owning? ${t.side === 0 ? "The firm is owed it or owns it: an **asset**" : "The firm owes it: a **liability**"}.\n2. Time from the year end (31 December 2026): ${useDate ? `to the end of ${MONTHS[(n - 1) % 12]} ${2027 + Math.floor((n - 1) / 12)} is ${n} months` : `${n} months`}, which is ${n > 12 ? "more" : "less"} than 12.\n3. So it is **${cat.toLowerCase()}** on the **balance sheet**.`;
    explanation = escStep(explanation, r, d, isNei, isNei ? "" : correct.join(" / "));
    return {
      prompt: `At the year end (31 December 2026), ${firm} has **${isNei ? t.nt : t.text(when)}**. Which financial statement shows it, and in which category? (Use the 12-month rule.)`,
      ...spec(r, correct), explanation,
      hints: [...CLASS_HINTS, "Decide first whether the firm owns/is owed it (asset) or owes it (liability).", "The 12-month rule needs the time until the item is due: check it is given."],
      params: { diff, kind: "timed", ti, n, missing: isNei, ncaRight: r.ncaRight, esc: escMeta(r, d) },
    };
  }
  if (kind === "split") {
    const nInst = rng.pick([3, 4, 5]);
    const inst = rng.int(2, 12) * 500;
    const T = inst * nInst;
    const nei = isNei;
    const m = nei ? rng.int(3, 11) : rng.pick([rng.int(3, 11), rng.int(13, 20)]);
    const cur = m <= 12 ? inst : 0;
    const correct = nei ? [NEI, NEI] : [money(cur), money(T - cur)];
    const vals1 = uniq([money(inst), money(0), money(T), money(2 * inst)]);
    const vals2 = uniq([money(T - inst), money(T), money(0), money(T - 2 * inst), money(inst)]);
    const cands = [];
    for (const a of vals1) for (const b of vals2) cands.push([a, b]);
    if (nei) { for (const a of vals1) cands.push([a, NEI]); for (const b of vals2) cands.push([NEI, b]); }
    const neiDecoy = [NEI, NEI];
    if (!nei) cands.push(neiDecoy);
    const r = escSeg(["Current part", "Non-current part"], correct, cands, rng, diff, d, neiDecoy, nei, {
      nei: `Every input the rule needs is given: the loan, the ${nInst} instalments and when the first is due.`,
      nca: `One option matches the rule: current ${correct[0]}, non-current ${correct[1]}.`,
      miss: "Guessed an amount, but the number of instalments is not given, so the yearly instalment is unknown.",
    });
    let explanation = nei
      ? `1. The first instalment is due in ${m} months, within 12 months, so one instalment is current.\n2. The size of one instalment is loan ÷ number of instalments.\n3. The number of instalments is not given, so the current and non-current parts cannot be found.`
      : `1. Instalment = ${money(T)} ÷ ${nInst} = ${money(inst)}.\n2. The first is due in ${m} months: ${m <= 12 ? "within 12 months, so one instalment is current; the next is a year later, so non-current" : "after 12 months, so none is current"}.\n3. Current part: **${money(cur)}**.\n4. Non-current part: ${money(T)} − ${money(cur)} = **${money(T - cur)}**.`;
    explanation = escStep(explanation, r, d, nei, nei ? "" : correct.join(" / "));
    return {
      prompt: `At the year end (31 December 2026), ${firm} owes a bank loan of **${money(T)}**, repayable in ${nei ? "equal yearly instalments" : `**${nInst} equal yearly instalments**`}, the first due in **${m} months**. How much of the loan is a current liability, and how much a non-current liability? (Use the 12-month rule.)`,
      ...spec(r, correct), explanation,
      hints: [...CLASS_HINTS, "Work out one instalment first, then ask which instalments fall due within 12 months.", "Check that every figure you need is given."],
      params: { diff, kind: "split", missing: nei, ncaRight: r.ncaRight, esc: escMeta(r, d) },
    };
  }
  // prepaid: expense this year and prepayment at the year end
  const s0 = rng.pick([3, 4, 5, 6, 8, 9, 10, 11]);
  const mc = rng.int(5, 50) * 10;
  const P = mc * 12, used = 13 - s0;
  const exp = mc * used, pre = P - exp;
  const item = rng.pick(["insurance policy", "software licence", "storage-unit rental"]);
  const correct = isNei ? [NEI, NEI] : [money(exp), money(pre)];
  const vals1 = uniq([money(exp), money(pre), money(P), money(P / 2)]);
  const vals2 = uniq([money(pre), money(exp), money(0), money(P)]);
  const cands = [];
  for (const a of vals1) for (const b of vals2) cands.push([a, b]);
  if (isNei) { for (const a of vals1) cands.push([a, NEI]); for (const b of vals2) cands.push([NEI, b]); }
  const neiDecoy = [NEI, NEI];
  if (!isNei) cands.push(neiDecoy);
  const r = escSeg(["Expense this year", "Prepaid at year end"], correct, cands, rng, diff, d, neiDecoy, isNei, {
    nei: `Every input the rule needs is given: the amount paid and the month the cover starts (${MONTHS[s0 - 1]}).`,
    nca: `One option matches the rule: expense ${correct[0]}, prepaid ${correct[1]}.`,
    miss: "Guessed amounts, but the month the cover starts is not given, so the months used this year are unknown.",
  });
  let explanation = isNei
    ? `1. Monthly cost = ${money(P)} ÷ 12 = ${money(mc)}.\n2. The expense this year is the months of cover used by 31 December times that.\n3. The start month is not given, so the months used cannot be counted.`
    : `1. Monthly cost = ${money(P)} ÷ 12 = ${money(mc)}.\n2. Cover from 1 ${MONTHS[s0 - 1]} to 31 December is ${used} months.\n3. Expense this year: ${used} × ${money(mc)} = **${money(exp)}**.\n4. Paid in advance for next year: ${money(P)} − ${money(exp)} = **${money(pre)}**, a current asset.`;
  explanation = escStep(explanation, r, d, isNei, isNei ? "" : correct.join(" / "));
  return {
    prompt: `${isNei ? `During the year, ${firm} paid **${money(P)}** in one payment for a 12-month ${item}.` : `On 1 ${MONTHS[s0 - 1]}, ${firm} paid **${money(P)}** for a 12-month ${item}.`} The year ends on 31 December. How much is an expense this year, and how much is a prepayment (a current asset) at the year end?`,
    ...spec(r, correct), explanation,
    hints: ["Cost per month = amount paid ÷ 12.", "Count the months of cover used up to the year end; the rest is paid in advance.", "Check that every figure you need is given."],
    params: { diff, kind: "prepaid", missing: isNei, ncaRight: r.ncaRight, esc: escMeta(r, d) },
  };
}

// ---------------------------------------------------------------------------------------------
// The accounting equation

const UP = "↑ Increase", DOWN = "↓ Decrease", SAME = "No change";
const EQ_COLS = ["Assets", "Liabilities", "Equity"];
const EQ_HINTS = [
  "Find the two accounts that change. Is each an asset, a liability, or part of equity?",
  "Income raises equity; expenses and drawings lower it. Two asset changes in opposite directions leave total assets unchanged.",
  "Check: the change in assets must equal the change in liabilities plus the change in equity.",
];

// Generator's own table: what each transaction does to the three totals (+1, −1, 0).
const EQ_EFFECT = {
  equipcash: [0, 0, 0], salecash: [1, 0, 1], capital: [1, 0, 1], rent: [-1, 0, -1], wages: [-1, 0, -1], loan: [1, 1, 0], invcash: [0, 0, 0], elec: [-1, 0, -1], intinc: [1, 0, 1],
  invcredit: [1, 1, 0], salecredit: [1, 0, 1], custpays: [0, 0, 0], paysupp: [-1, -1, 0], repay: [-1, -1, 0], drawcash: [-1, 0, -1], vancredit: [1, 1, 0], intexp: [-1, 0, -1],
  retout: [-1, -1, 0], retin: [-1, 0, -1], baddebt: [-1, 0, -1], drawgoods: [-1, 0, -1], prepay: [0, 0, 0], deprec: [-1, 0, -1], sellequip: [0, 0, 0],
};
// A combination "makes sense" when assets could equal liabilities + equity (signs only, or exact amounts).
const eqNum = (v) => (v === SAME ? 0 : (v[0] === "↑" ? 1 : -1) * Number(v.replace(/[^0-9]/g, "") || 1));
function eqPlaus(t) {
  const [A, L, E] = t.map(eqNum);
  if (Math.abs(A) > 1 || Math.abs(L) > 1 || Math.abs(E) > 1) return A === L + E;
  return L * E > 0 ? A === L : L * E < 0 ? true : A === L + E;
}
const arrow = (d) => (d > 0 ? UP : d < 0 ? DOWN : SAME);
const amt = (d, a) => (d > 0 ? `↑ ${money(a)}` : d < 0 ? `↓ ${money(a)}` : SAME);

function genEquation(diff, rng) {
  const firm = rng.pick(FIRMS);
  if (diff === "medium") {
    // From opening totals, one transaction: find a total after it (two steps).
    const ask = rng.pick(["assets", "equity"]);
    const col = ask === "assets" ? 0 : 2;
    const t = rng.pick(TX.filter((x) => x.lvl === 1 && EQ_EFFECT[x.id][col] !== 0));
    const a = amountFor(rng);
    const L0 = rng.int(4, 40) * 100, E0 = rng.int(4, 40) * 100;
    const open = ask === "assets" ? `liabilities of **${money(L0)}** and equity of **${money(E0)}**` : `assets of **${money(L0 + E0)}** and liabilities of **${money(L0)}**`;
    const base = ask === "assets" ? L0 + E0 : E0;
    const ans = base + EQ_EFFECT[t.id][col] * a;
    if (ans <= 0) return genEquation(diff, rng);
    return {
      prompt: `${firm} has ${open}. It then ${t.text(a)}. What are its total **${ask}** afterwards? (Assets = Liabilities + Equity; number only)`,
      answerType: "number", answer: ans, tolerance: 0,
      explanation: ask === "assets"
        ? `1. Opening assets = liabilities + equity = ${money(L0)} + ${money(E0)} = ${money(L0 + E0)}.\n2. The transaction ${EQ_EFFECT[t.id][0] > 0 ? "adds" : "takes away"} ${money(a)} of assets.\n3. Closing assets: ${money(L0 + E0)} ${EQ_EFFECT[t.id][0] > 0 ? "+" : "−"} ${money(a)} = **${money(ans)}**.`
        : `1. Opening equity = assets − liabilities = ${money(L0 + E0)} − ${money(L0)} = ${money(E0)}.\n2. The transaction ${EQ_EFFECT[t.id][2] > 0 ? "adds" : "takes away"} ${money(a)} of equity.\n3. Closing equity: ${money(E0)} ${EQ_EFFECT[t.id][2] > 0 ? "+" : "−"} ${money(a)} = **${money(ans)}**.`,
      hints: EQ_HINTS.slice(0, 2).concat(["Work out the opening total you are missing from Assets = Liabilities + Equity first."]),
      given: ask === "assets" ? [{ label: "_liab", value: L0 }, { label: "_equity", value: E0 }] : [{ label: "_assets", value: L0 + E0 }, { label: "_liab", value: L0 }],
      params: { diff, kind: "eqnum", tx: t.id, amount: a, ask, L0, E0 },
    };
  }
  if (diff !== "expert") {
    const t = rng.pick(TX.filter((x) => x.lvl === LVL[diff]));
    const a = amountFor(rng);
    const e = EQ_EFFECT[t.id];
    const fmt = diff === "hard" ? (d) => amt(d, a) : arrow;
    const vals = diff === "hard" ? [`↑ ${money(a)}`, `↓ ${money(a)}`, SAME, `↑ ${money(2 * a)}`, `↓ ${money(2 * a)}`] : [UP, DOWN, SAME];
    const correct = e.map(fmt);
    const cands = [];
    for (const x of vals) for (const y of vals) for (const z of vals) cands.push([x, y, z]);
    return {
      prompt: `${firm} ${t.text(a)}. What happens to total **assets**, **liabilities** and **equity**? (Assets = Liabilities + Equity)`,
      ...segChoice(EQ_COLS, correct, cands, rng, diff, [], eqPlaus),
      explanation: `1. Find the accounts that change: ${t.eff.map(([acc, s]) => `${acc} ${s > 0 ? "goes up" : "goes down"} by ${money(a)}`).join("; ")}.\n2. Assets column: **${correct[0]}**.\n3. Liabilities column: **${correct[1]}**.\n4. Equity column: **${correct[2]}**.\n5. Check: the change in assets equals the change in liabilities plus equity. A row that breaks Assets = Liabilities + Equity, or double-counts the amount, fails.`,
      hints: EQ_HINTS,
      params: { diff, kind: "eq", tx: t.id, amount: a },
    };
  }
  // expert: three transactions from known opening totals
  const L0 = rng.int(4, 40) * 100, E0 = rng.int(4, 40) * 100;
  const steps = rng.shuffle(TX.slice()).slice(0, 3).map((t) => ({ tx: t.id, amount: amountFor(rng) }));
  let A = L0 + E0, L = L0, E = E0;
  for (const s of steps) {
    const e = EQ_EFFECT[s.tx];
    A += e[0] * s.amount; L += e[1] * s.amount; E += e[2] * s.amount;
  }
  if (A <= 0 || L < 0 || E <= 0) return genEquation("expert", rng);
  return {
    prompt: `At the start of the month ${firm} has liabilities of **${money(L0)}** and equity of **${money(E0)}**. During the month it:\n\n${steps.map((s, i) => `${i + 1}. ${TX_BY[s.tx].text(s.amount)}`).join("\n")}\n\nWork out the totals at the end of the month (numbers only).`,
    answerType: "multi",
    parts: [
      { id: "assets", label: "Assets", ask: "Total assets at the end of the month?", answerType: "number", answer: A, tolerance: 0, hint: "Opening assets = liabilities + equity. Then apply each transaction's effect on assets." },
      { id: "liabilities", label: "Liabilities", ask: "Total liabilities at the end of the month?", answerType: "number", answer: L, tolerance: 0, hint: "Only borrowing, buying on credit, and paying back what is owed change liabilities." },
      { id: "equity", label: "Equity", ask: "Total equity at the end of the month?", answerType: "number", answer: E, tolerance: 0, hint: "Capital and income raise equity; expenses and drawings lower it." },
    ],
    explanation: `1. Opening assets = liabilities + equity = ${money(L0)} + ${money(E0)} = ${money(L0 + E0)}.\n${steps.map((s, i) => {
      const e = EQ_EFFECT[s.tx];
      return `${i + 2}. ${TX_BY[s.tx].text(s.amount)}: assets ${e[0] ? (e[0] > 0 ? "+" : "−") + money(s.amount) : "no change"}, liabilities ${e[1] ? (e[1] > 0 ? "+" : "−") + money(s.amount) : "no change"}, equity ${e[2] ? (e[2] > 0 ? "+" : "−") + money(s.amount) : "no change"}.`;
    }).join("\n")}\n5. Closing: assets **${money(A)}** = liabilities **${money(L)}** + equity **${money(E)}**.`,
    params: { diff, kind: "eqrun", L0, E0, steps },
  };
}

// ---------------------------------------------------------------------------------------------
// Journal entries (answerType "journal"): the learner writes the whole entry, Account | Debit |
// Credit, typed or built from account and amount blocks. Easy and Medium reuse the two-line TX
// transactions (Medium shows a spare row, so the learner judges how many lines). Hard and Expert
// are compound entries from JX. `lines` is the generator's own entry; verify() rebuilds it from
// `eff` (account, up/down, amount) and the account types in V_ACC, so the two tables check each other.
// Goods for resale bought on credit go to Trade payables, anything else bought on credit to Other
// payables; the two are never offered together, so only one entry is ever right.

const J_ROWS = { easy: 2, medium: 3, hard: 4, expert: 5 };
const J_DECOYS = { easy: 2, medium: 4, hard: 4, expert: 4 };
const J_AMOUNT_DECOYS = { easy: 2, medium: 3, hard: 3, expert: 3 };
// Never offered together: a question whose entry uses one never lists the other.
const J_EXCLUSIVE = [["Trade payables", "Other payables"]];
// Other names a typed answer may use for an account (case-insensitive). Only aliases of accounts in
// the question are kept, and never one that names another listed account.
const J_ALIASES = {
  Cash: ["Bank", "Cash at bank", "Bank account"],
  "Sales revenue": ["Sales", "Revenue"],
  "Trade receivables": ["Receivables", "Debtors", "Accounts receivable"],
  "Trade payables": ["Creditors", "Accounts payable"],
  "Wages expense": ["Wages", "Salaries"],
  "Rent expense": ["Rent"],
  "Electricity expense": ["Electricity"],
  "Interest expense": ["Interest paid", "Loan interest"],
  "Interest income": ["Interest received"],
  "Bank charges": ["Bank fees"],
  Capital: ["Owner's capital", "Capital account"],
  Inventory: ["Stock", "Inventories"],
  Vehicles: ["Motor vehicles", "Vans"],
  "Bank loan": ["Loan"],
  "Irrecoverable debts": ["Bad debts"],
  "Depreciation expense": ["Depreciation"],
};

// Compound entries. v = the amounts drawn (named); `lines` lists [account, "dr"|"cr", amount];
// `eff` lists [account, +1 up / −1 down, amount] for verify().
const JX = [
  // hard: three lines
  { id: "equipsplit", lvl: 2, draw: (rng) => { const t = rng.int(12, 90) * 100; return { t, a: rng.int(2, t / 100 - 2) * 100 }; },
    text: (v) => `bought equipment costing ${money(v.t)}, paying ${money(v.a)} from its bank account now and owing the rest to the equipment supplier`,
    lines: (v) => [["Equipment", "dr", v.t], ["Cash", "cr", v.a], ["Other payables", "cr", v.t - v.a]],
    eff: [["Equipment", 1, (v) => v.t], ["Cash", -1, (v) => v.a], ["Other payables", 1, (v) => v.t - v.a]],
    decoys: ["Inventory", "Capital", "Trade receivables", "Bank loan", "Sales revenue"],
    hint: "The part paid now and the part still owed add up to the full price." },
  { id: "vansplit", lvl: 2, draw: (rng) => { const t = rng.int(80, 300) * 100; return { t, a: rng.int(10, t / 100 - 10) * 100 }; },
    text: (v) => `bought a delivery van costing ${money(v.t)}, paying ${money(v.a)} from its bank account and owing the rest to the car dealer`,
    lines: (v) => [["Vehicles", "dr", v.t], ["Cash", "cr", v.a], ["Other payables", "cr", v.t - v.a]],
    eff: [["Vehicles", 1, (v) => v.t], ["Cash", -1, (v) => v.a], ["Other payables", 1, (v) => v.t - v.a]],
    decoys: ["Inventory", "Bank loan", "Capital", "Trade receivables", "Wages expense"],
    hint: "The part paid now and the part still owed add up to the full price." },
  { id: "invsplit", lvl: 2, draw: (rng) => { const t = rng.int(8, 80) * 100; return { t, a: rng.int(1, t / 100 - 1) * 100 }; },
    text: (v) => `bought goods for resale costing ${money(v.t)}, paying ${money(v.a)} in cash and owing the rest to the supplier`,
    lines: (v) => [["Inventory", "dr", v.t], ["Cash", "cr", v.a], ["Trade payables", "cr", v.t - v.a]],
    eff: [["Inventory", 1, (v) => v.t], ["Cash", -1, (v) => v.a], ["Trade payables", 1, (v) => v.t - v.a]],
    decoys: ["Sales revenue", "Trade receivables", "Equipment", "Capital", "Wages expense"],
    hint: "The part paid now and the part still owed add up to the full cost." },
  { id: "salesplit", lvl: 2, draw: (rng) => { const t = rng.int(8, 80) * 100; return { t, a: rng.int(1, t / 100 - 1) * 100 }; },
    text: (v) => `sold goods for ${money(v.t)} (ignore the cost of the goods sold): the customer paid ${money(v.a)} in cash and owes the rest`,
    lines: (v) => [["Cash", "dr", v.a], ["Trade receivables", "dr", v.t - v.a], ["Sales revenue", "cr", v.t]],
    eff: [["Cash", 1, (v) => v.a], ["Trade receivables", 1, (v) => v.t - v.a], ["Sales revenue", 1, (v) => v.t]],
    decoys: ["Inventory", "Trade payables", "Capital", "Interest income", "Sales returns"],
    hint: "The revenue is the full selling price, however the customer pays." },
  { id: "repayint", lvl: 2, draw: (rng) => { const p = rng.int(5, 60) * 100; return { p, i: rng.int(4, 40) * 10 }; },
    text: (v) => `paid the bank ${money(v.p + v.i)} from its bank account: ${money(v.i)} of it is interest on the bank loan, and the rest repays part of the loan`,
    lines: (v) => [["Bank loan", "dr", v.p], ["Interest expense", "dr", v.i], ["Cash", "cr", v.p + v.i]],
    eff: [["Bank loan", -1, (v) => v.p], ["Interest expense", 1, (v) => v.i], ["Cash", -1, (v) => v.p + v.i]],
    decoys: ["Interest income", "Trade payables", "Capital", "Drawings", "Rent expense"],
    hint: "Interest is an expense; repaying the loan itself makes the liability smaller." },
  { id: "ownerinv", lvl: 2, draw: (rng) => ({ a: rng.int(10, 90) * 100, b: rng.int(4, 40) * 100 }),
    text: (v) => `received ${money(v.a)} of the owner's personal savings into the business bank account, and equipment worth ${money(v.b)} that the owner gave to the business`,
    lines: (v) => [["Cash", "dr", v.a], ["Equipment", "dr", v.b], ["Capital", "cr", v.a + v.b]],
    eff: [["Cash", 1, (v) => v.a], ["Equipment", 1, (v) => v.b], ["Capital", 1, (v) => v.a + v.b]],
    decoys: ["Bank loan", "Sales revenue", "Drawings", "Other payables", "Inventory"],
    hint: "Everything the owner puts in, cash or not, adds to one equity account." },
  { id: "wagesrent", lvl: 2, draw: (rng) => ({ w: rng.int(10, 80) * 100, r: rng.int(5, 30) * 100 }),
    text: (v) => `paid staff wages of ${money(v.w)} and this month's rent of ${money(v.r)} from its bank account`,
    lines: (v) => [["Wages expense", "dr", v.w], ["Rent expense", "dr", v.r], ["Cash", "cr", v.w + v.r]],
    eff: [["Wages expense", 1, (v) => v.w], ["Rent expense", 1, (v) => v.r], ["Cash", -1, (v) => v.w + v.r]],
    decoys: ["Trade payables", "Drawings", "Capital", "Electricity expense", "Prepaid insurance"],
    hint: "Each expense gets its own line; one payment covers them both." },
  // expert: three or four lines, linked transactions recorded as one compound entry
  { id: "startup", lvl: 3, draw: (rng) => ({ a: rng.int(20, 150) * 100, b: rng.int(5, 50) * 100, c: rng.int(40, 200) * 100 }),
    text: (v) => `started trading. On the first day the owner paid ${money(v.a)} of personal savings into the business bank account, and gave the business office equipment worth ${money(v.b)} and a delivery van worth ${money(v.c)}`,
    lines: (v) => [["Cash", "dr", v.a], ["Equipment", "dr", v.b], ["Vehicles", "dr", v.c], ["Capital", "cr", v.a + v.b + v.c]],
    eff: [["Cash", 1, (v) => v.a], ["Equipment", 1, (v) => v.b], ["Vehicles", 1, (v) => v.c], ["Capital", 1, (v) => v.a + v.b + v.c]],
    decoys: ["Bank loan", "Other payables", "Sales revenue", "Drawings", "Inventory"],
    hint: "Each asset the owner brings in gets its own debit line." },
  { id: "bankpay", lvl: 3, draw: (rng) => ({ p: rng.int(10, 80) * 100, i: rng.int(4, 50) * 10, f: rng.int(2, 9) * 5 }),
    text: (v) => `paid the bank ${money(v.p + v.i + v.f)} from its bank account: ${money(v.i)} of loan interest, a bank charge of ${money(v.f)}, and the rest repays part of the bank loan`,
    lines: (v) => [["Bank loan", "dr", v.p], ["Interest expense", "dr", v.i], ["Bank charges", "dr", v.f], ["Cash", "cr", v.p + v.i + v.f]],
    eff: [["Bank loan", -1, (v) => v.p], ["Interest expense", 1, (v) => v.i], ["Bank charges", 1, (v) => v.f], ["Cash", -1, (v) => v.p + v.i + v.f]],
    decoys: ["Interest income", "Trade payables", "Capital", "Drawings", "Rent expense"],
    hint: "Work out the loan repayment first: the total less the interest and the charge." },
  { id: "paysmix", lvl: 3, draw: (rng) => ({ w: rng.int(10, 80) * 100, r: rng.int(5, 30) * 100, d: rng.int(2, 20) * 100 }),
    text: (v) => `paid staff wages of ${money(v.w)} and the month's rent of ${money(v.r)} from its bank account. On the same day the owner took ${money(v.d)} from the business bank account for personal use`,
    lines: (v) => [["Wages expense", "dr", v.w], ["Rent expense", "dr", v.r], ["Drawings", "dr", v.d], ["Cash", "cr", v.w + v.r + v.d]],
    eff: [["Wages expense", 1, (v) => v.w], ["Rent expense", 1, (v) => v.r], ["Drawings", 1, (v) => v.d], ["Cash", -1, (v) => v.w + v.r + v.d]],
    decoys: ["Capital", "Trade payables", "Electricity expense", "Sales revenue", "Bank loan"],
    hint: "Money the owner takes out is not a business expense." },
  { id: "vanloan", lvl: 3, draw: (rng) => { const v = rng.int(100, 400) * 100; return { v, l: rng.int(5, v / 100 - 10) * 100 }; },
    text: (x) => `bought a delivery van costing ${money(x.v)}. On the same day it took out a bank loan of ${money(x.l)}, which the bank paid straight to the car dealer, and it paid the rest of the price from its own bank account`,
    lines: (x) => [["Vehicles", "dr", x.v], ["Bank loan", "cr", x.l], ["Cash", "cr", x.v - x.l]],
    eff: [["Vehicles", 1, (x) => x.v], ["Bank loan", 1, (x) => x.l], ["Cash", -1, (x) => x.v - x.l]],
    decoys: ["Other payables", "Capital", "Interest expense", "Inventory", "Trade receivables"],
    hint: "The loan money never reaches the business bank account: it goes straight to the dealer." },
  { id: "settle", lvl: 3, draw: (rng) => ({ s: rng.int(5, 60) * 100, l: rng.int(10, 80) * 100, i: rng.int(4, 40) * 10 }),
    text: (v) => `paid, from its bank account, ${money(v.s)} to a supplier for goods bought on credit last month, ${money(v.l)} off its bank loan, and ${money(v.i)} of interest on that loan`,
    lines: (v) => [["Trade payables", "dr", v.s], ["Bank loan", "dr", v.l], ["Interest expense", "dr", v.i], ["Cash", "cr", v.s + v.l + v.i]],
    eff: [["Trade payables", -1, (v) => v.s], ["Bank loan", -1, (v) => v.l], ["Interest expense", 1, (v) => v.i], ["Cash", -1, (v) => v.s + v.l + v.i]],
    decoys: ["Inventory", "Interest income", "Capital", "Drawings", "Sales revenue"],
    hint: "Paying back what is owed makes each liability smaller; the interest is a cost." },
];
const JX_BY = Object.fromEntries(JX.map((j) => [j.id, j]));

const J_HINTS = [
  "List every account that changes, and whether it goes up or down.",
  "Assets, expenses and drawings go up on the **debit** side; liabilities, capital and income go up on the **credit** side. A decrease goes on the opposite side.",
  "Check your entry: the debit column and the credit column must add up to the same total.",
];

// Wrong amounts that look plausible: sums and differences of the entry's amounts, a double, a near miss.
function jAmountDecoys(amts, rng, n) {
  const have = new Set(amts);
  const cands = [];
  for (const x of amts) { cands.push(2 * x, x + 100, x - 100); for (const y of amts) if (x !== y) cands.push(x + y, Math.abs(x - y)); }
  const pool = [...new Set(cands)].filter((c) => c > 0 && !have.has(c));
  return rng.shuffle(pool).slice(0, n);
}

function jAccepts(accounts) {
  const keys = new Set(accounts.map((a) => a.toLowerCase()));
  const out = {};
  for (const acc of accounts) {
    for (const al of J_ALIASES[acc] || []) {
      if (keys.has(al.toLowerCase()) || Object.keys(out).length >= 20) continue;
      out[al] = acc;
    }
  }
  return out;
}

function genJournal(diff, rng) {
  const firm = rng.pick(FIRMS);
  let text, lines, decoyPool, hints, params, effText;
  if (diff === "easy" || diff === "medium") {
    const pool = TX.filter((t) => (diff === "easy" ? t.lvl === 0 : t.lvl === 1 || t.lvl === 2));
    const t = rng.pick(pool);
    const a = amountFor(rng);
    text = t.text(a);
    lines = [[t.dr, "dr", a], [t.cr, "cr", a]];
    decoyPool = [...t.altDr, ...t.altCr];
    hints = J_HINTS;
    effText = t.eff.map(([acc, s]) => `${acc} ${s > 0 ? "goes up" : "goes down"} by ${money(a)}`).join("; ");
    params = { diff, kind: "journal", tx: t.id, amount: a };
  } else {
    const j = rng.pick(JX.filter((x) => x.lvl === (diff === "hard" ? 2 : 3)));
    const v = j.draw(rng);
    text = j.text(v);
    lines = j.lines(v);
    decoyPool = j.decoys;
    hints = [J_HINTS[0], J_HINTS[1], j.hint, J_HINTS[2]];
    effText = j.eff.map(([acc, s, f]) => `${acc} ${s > 0 ? "goes up" : "goes down"} by ${money(f(v))}`).join("; ");
    params = { diff, kind: "jx", jx: j.id, v };
  }
  const used = lines.map((l) => l[0]);
  const banned = new Set(used);
  for (const pair of J_EXCLUSIVE) if (pair.some((p) => banned.has(p))) pair.forEach((p) => banned.add(p));
  const decoys = rng.shuffle([...new Set(decoyPool)].filter((d) => !banned.has(d))).slice(0, J_DECOYS[diff]);
  const accounts = rng.shuffle([...used, ...decoys]);
  const amts = [...new Set(lines.map((l) => l[2]))];
  const amounts = rng.shuffle([...amts, ...jAmountDecoys(amts, rng, J_AMOUNT_DECOYS[diff])]);
  const compound = lines.length > 2;
  return {
    prompt: `${firm} ${text}.\n\nWrite the **journal entry**${diff === "expert" ? " as one compound entry" : ""}: one line per account, with its amount in the **Debit** or the **Credit** column.${diff === "medium" ? " You may not need every row." : ""}`,
    answerType: "journal",
    accounts,
    amounts,
    rows: Math.max(J_ROWS[diff], lines.length),
    answer: lines.map(([account, side, amount]) => ({ account, side, amount })),
    accepts: jAccepts(accounts),
    explanation: `1. Find what changes: ${effText}.\n2. Debit side (assets, expenses and drawings that go up; liabilities, capital and income that go down): ${lines.filter((l) => l[1] === "dr").map((l) => `${l[0]} ${money(l[2])}`).join(", ")}.\n3. Credit side (the opposite): ${lines.filter((l) => l[1] === "cr").map((l) => `${l[0]} ${money(l[2])}`).join(", ")}.\n4. Check: total debits ${money(lines.filter((l) => l[1] === "dr").reduce((s, l) => s + l[2], 0))} = total credits ${money(lines.filter((l) => l[1] === "cr").reduce((s, l) => s + l[2], 0))}${compound ? " (a compound entry: the debits together equal the credits together)" : ""}.`,
    hints,
    params,
  };
}

// ---------------------------------------------------------------------------------------------

export function generate({ subtopic, difficulty, rng }) {
  checkDifficulty(difficulty);
  switch (subtopic) {
    case "double-entry": return medEscFix(genDoubleEntry(difficulty, rng), difficulty);
    case "concepts": if (difficulty === "expert") break; return medEscFix(genConcepts(difficulty, rng), difficulty);
    case "classification": if (difficulty === "expert") break; return medEscFix(genClassify(difficulty, rng), difficulty);
    case "equation": return medEscFix(genEquation(difficulty, rng), difficulty);
    case "journal": return genJournal(difficulty, rng);
  }
  throw new Error(`unknown subtopic/difficulty ${subtopic}/${difficulty}`);
}

// ---------------------------------------------------------------------------------------------
// verify(): account types decide debits, credits and equation effects.

// Normal (increase) side and which equation total each account belongs to (contra accounts reduce it).
const V_ACC = {
  Cash: ["D", "A", 1], Inventory: ["D", "A", 1], "Trade receivables": ["D", "A", 1], Equipment: ["D", "A", 1], Vehicles: ["D", "A", 1], "Prepaid insurance": ["D", "A", 1],
  "Accumulated depreciation": ["C", "A", -1],
  "Trade payables": ["C", "L", 1], "Other payables": ["C", "L", 1], "Bank loan": ["C", "L", 1],
  Capital: ["C", "E", 1], "Sales revenue": ["C", "E", 1], "Interest income": ["C", "E", 1],
  Drawings: ["D", "E", -1], "Sales returns": ["D", "E", -1], "Rent expense": ["D", "E", -1], "Wages expense": ["D", "E", -1], "Electricity expense": ["D", "E", -1],
  "Interest expense": ["D", "E", -1], "Irrecoverable debts": ["D", "E", -1], "Depreciation expense": ["D", "E", -1],
  "Bank charges": ["D", "E", -1],
};

function vEntry(tx) {
  const t = TX_BY[tx];
  if (!t || t.eff.length !== 2) return null;
  let dr = null, cr = null;
  for (const [acc, s] of t.eff) {
    const info = V_ACC[acc];
    if (!info) return null;
    const debit = (info[0] === "D") === (s > 0);
    if (debit) { if (dr) return null; dr = acc; } else { if (cr) return null; cr = acc; }
  }
  return dr && cr ? { dr, cr } : null;
}

function vTotals(tx) {
  const t = TX_BY[tx];
  const d = { A: 0, L: 0, E: 0 };
  for (const [acc, s] of t.eff) { const info = V_ACC[acc]; d[info[1]] += s * info[2]; }
  if (d.A !== d.L + d.E) return null; // the equation must still balance
  return [d.A, d.L, d.E];
}

// Concept keywords by scenario index (checked separately from SCEN[].c).
const V_CONCEPT = ["Accruals (matching)", "Accruals (matching)", "Accruals (matching)", "Accruals (matching)", "Prudence", "Prudence", "Prudence", "Consistency", "Consistency", "Going concern", "Going concern", "Business entity", "Business entity", "Materiality", "Materiality"];
// Classification: the item's category, from its own wording.
function vCategory(i) {
  const [text, c] = ITEMS[i] || [];
  if (!text) return null;
  return CATS[c];
}

const vMoney = (n) => `$${String(n).replace(/\B(?=(\d{3})+$)/g, ",")}`;

function expected(p, q) {
  switch (p.kind) {
    case "de": { const e = vEntry(p.tx); return e ? [e.dr, e.cr] : null; }
    case "concept": return [V_CONCEPT[p.idx]];
    case "concepttreat": return SCEN[p.idx] ? [SCEN[p.idx].right] : null;
    case "conceptfix2": return SCEN[p.idx] && SCEN[p.idx2] && V_CONCEPT[p.idx] !== V_CONCEPT[p.idx2] ? [V_CONCEPT[p.idx], SCEN[p.idx].right, V_CONCEPT[p.idx2], SCEN[p.idx2].right] : null;
    case "cmaterial": {
      const txt = (q && q.prompt) || "";
      const T = Number((txt.match(/more than (\d+)%\*\* of revenue/) || [])[1]);
      const E = Number(((txt.match(/overstated by \*\*\$([\d,]+)\*\*/) || [])[1] || "").replace(/,/g, ""));
      const rv = (txt.match(/revenue for the year was \*\*\$([\d,]+)\*\*/) || [])[1];
      if (!(T > 0) || !(E > 0)) return null;
      if (!rv) return p.missing ? ["Materiality", NEI, NEI] : null;
      if (p.missing) return null;
      const share = Math.round((E * 1000) / Number(rv.replace(/,/g, ""))) / 10;
      if (Math.abs((E * 1000) / Number(rv.replace(/,/g, "")) - Math.round((E * 1000) / Number(rv.replace(/,/g, "")))) > 1e-6 || share === T) return null;
      return ["Materiality", `${share.toFixed(1)}%`, share > T ? "Material" : "Not material"];
    }
    case "cprudence": {
      const txt = (q && q.prompt) || "";
      const pc = Number((txt.match(/allowance of (\d+)%/) || [])[1]);
      const R = Number(((txt.match(/Receivables total \*\*\$([\d,]+)\*\*/) || [])[1] || "").replace(/,/g, ""));
      const o = (txt.match(/of which \*\*\$([\d,]+)\*\* are more than 90 days/) || [])[1];
      if (!(pc > 0) || !(R > 0)) return null;
      if (!o) return p.missing ? ["Prudence", NEI, NEI] : null;
      if (p.missing) return null;
      const O = Number(o.replace(/,/g, "")), al = (pc * O) / 100;
      if (!Number.isInteger(al) || O > R) return null;
      return ["Prudence", vMoney(al), vMoney(R - al)];
    }
    case "cspread": {
      const txt = (q && q.prompt) || "";
      const C = Number(((txt.match(/machine for \*\*\$([\d,]+)\*\*/) || [])[1] || "").replace(/,/g, ""));
      const n = (txt.match(/for \*\*(\d+) years\*\*/) || [])[1];
      if (!(C > 0)) return null;
      if (!n) return p.missing ? ["Accruals (matching)", NEI, NEI] : null;
      if (p.missing || C % Number(n) !== 0) return null;
      return ["Accruals (matching)", vMoney(C / Number(n)), vMoney(C - C / Number(n))];
    }
    case "element": {
      const c = vCategory(p.i);
      if (!c) return null;
      return [c.includes("asset") ? "Asset" : c.includes("liability") ? "Liability" : c];
    }
    case "classify": {
      const c = vCategory(p.i);
      if (!c) return null;
      return [/asset|liability|Equity/.test(c) ? "Balance sheet" : "Income statement", c];
    }
    case "timed": {
      const t = TIMED[p.ti];
      const txt = (q && q.prompt) || "";
      if (!t) return null;
      const md = txt.match(/at the end of (\w+) (\d{4})/), mn = txt.match(/in (\d+) months/);
      const months = md ? (Number(md[2]) - 2027) * 12 + MONTHS.indexOf(md[1]) + 1 : mn ? Number(mn[1]) : null;
      if (p.missing) return months === null && txt.includes(t.nt) ? ["Balance sheet", NEI] : null;
      if (months === null || months === 12 || months < 1) return null;
      return ["Balance sheet", `${months < 12 ? "Current" : "Non-current"} ${t.side === 0 ? "asset" : "liability"}`];
    }
    case "split": {
      const txt = (q && q.prompt) || "";
      const T = Number((txt.match(/loan of \*\*\$([\d,]+)\*\*/) || [])[1]?.replace(/,/g, ""));
      const m = Number((txt.match(/first due in \*\*(\d+) months/) || [])[1]);
      const k = (txt.match(/\*\*(\d+) equal yearly instalments/) || [])[1];
      if (!(T > 0) || !(m > 0)) return null;
      if (!k) return p.missing && m <= 12 ? [NEI, NEI] : null;
      if (p.missing || T % Number(k) !== 0) return null;
      const cur = m <= 12 ? T / Number(k) : 0;
      return [vMoney(cur), vMoney(T - cur)];
    }
    case "prepaid": {
      const txt = (q && q.prompt) || "";
      const P = Number((txt.match(/paid \*\*\$([\d,]+)\*\*/) || [])[1]?.replace(/,/g, ""));
      const mo = (txt.match(/On 1 (\w+), /) || [])[1];
      if (!(P > 0) || P % 12 !== 0) return null;
      if (!mo) return p.missing ? [NEI, NEI] : null;
      const idx = MONTHS.indexOf(mo);
      if (p.missing || idx < 2) return null;
      const used = 12 - idx;
      const exp = (P / 12) * used;
      return [vMoney(exp), vMoney(P - exp)];
    }
    case "eq": {
      const d = vTotals(p.tx);
      if (!d) return null;
      if (p.diff === "hard") return d.map((x) => (x === 0 ? "No change" : `${x > 0 ? "↑" : "↓"} $${fmtGroup(p.amount, 0, 3)}`));
      return d.map((x) => (x === 0 ? "No change" : x > 0 ? "↑ Increase" : "↓ Decrease"));
    }
    default: return null;
  }
}

function numEq(a, b) {
  const n = typeof a === "number" ? a : Number(String(a).trim());
  return Number.isFinite(n) && Math.abs(n - b) < 1e-9;
}

function multiExpected(p) {
  if (p.kind === "ledger") {
    let net = p.assetLike ? p.open : -p.open; // debit-positive
    for (const s of p.steps) {
      const e = vEntry(s.tx);
      if (!e) return null;
      if (e.dr === p.target) net += s.amount;
      if (e.cr === p.target) net -= s.amount;
    }
    if (net === 0) return null;
    return { balance: Math.abs(net), side: net > 0 ? "Debit" : "Credit" };
  }
  if (p.kind === "eqrun") {
    let A = p.L0 + p.E0, L = p.L0, E = p.E0;
    for (const s of p.steps) {
      const d = vTotals(s.tx);
      if (!d) return null;
      A += d[0] * s.amount; L += d[1] * s.amount; E += d[2] * s.amount;
    }
    if (A !== L + E) return null;
    return { assets: A, liabilities: L, equity: E };
  }
  return null;
}

// Journal entries: the expected lines from the account types (never the generator's `lines`).
// TX entries come from vEntry(); compound JX entries put each changed account on its increase or
// decrease side. Returns [{ account, side, amount }] or null when the entry doesn't balance.
function journalExpected(p) {
  let out;
  if (p.kind === "journal") {
    const e = vEntry(p.tx);
    if (!e || !(p.amount > 0)) return null;
    out = [{ account: e.dr, side: "dr", amount: p.amount }, { account: e.cr, side: "cr", amount: p.amount }];
  } else if (p.kind === "jx") {
    const j = JX_BY[p.jx];
    if (!j || !p.v) return null;
    out = [];
    for (const [acc, s, f] of j.eff) {
      const info = V_ACC[acc];
      const amount = f(p.v);
      if (!info || !Number.isInteger(amount) || amount <= 0) return null;
      out.push({ account: acc, side: (info[0] === "D") === (s > 0) ? "dr" : "cr", amount });
    }
  } else return null;
  const keys = new Set(out.map((l) => `${l.side}|${l.account}`));
  const dr = out.filter((l) => l.side === "dr").reduce((t, l) => t + l.amount, 0);
  const cr = out.filter((l) => l.side === "cr").reduce((t, l) => t + l.amount, 0);
  return keys.size === out.length && dr === cr ? out : null;
}

// A candidate entry as lines: an array of { account, side, amount }, or the canonical string
// "Dr Inventory 500; Cr Cash 500".
function jLinesOf(c) {
  if (Array.isArray(c)) return c.map((l) => ({ account: String(l && l.account), side: l && l.side, amount: Number(l && l.amount) }));
  if (typeof c !== "string") return null;
  const out = [];
  for (const part of c.split(";")) {
    const m = /^\s*(Dr|Cr)\s+(.+?)\s+(\d+(?:\.\d+)?)\s*$/i.exec(part);
    if (!m) return null;
    out.push({ account: m[2], side: m[1].toLowerCase(), amount: Number(m[3]) });
  }
  return out;
}
const jKey = (l) => `${l.side}|${String(l.account).trim().replace(/\s+/g, " ").toLowerCase()}|${Math.round(l.amount * 100)}`;
function sameEntry(cand, want) {
  const lines = jLinesOf(cand);
  if (!lines || lines.length !== want.length) return false;
  const a = lines.map(jKey).sort(), b = want.map(jKey).sort();
  return a.every((k, i) => k === b[i]);
}

function journalOk(q, answer, want) {
  const accs = Array.isArray(q.accounts) ? q.accounts.map((a) => String(a).toLowerCase()) : [];
  if (new Set(accs).size !== accs.length) return false;
  if (!want.every((l) => accs.includes(l.account.toLowerCase()))) return false;
  // Never two names that could both be right (e.g. Trade payables and Other payables).
  for (const pair of J_EXCLUSIVE) if (pair.filter((x) => accs.includes(x.toLowerCase())).length > 1) return false;
  // Every amount of the entry is offered as a block.
  if (!Array.isArray(q.amounts) || !want.every((l) => q.amounts.includes(l.amount))) return false;
  // No alias names a listed account, and every alias points at a listed account.
  for (const [al, acc] of Object.entries(q.accepts || {})) {
    if (accs.includes(al.toLowerCase()) || !accs.includes(String(acc).toLowerCase())) return false;
  }
  return sameEntry(q.answer, want) && sameEntry(answer, want);
}

export function verify(question, answer) {
  const p = question && question.params;
  if (!p) return false;
  if (question.answerType === "journal") {
    const want = journalExpected(p);
    return !!want && journalOk(question, answer, want);
  }
  if (question.answerType === "multi") {
    const exp = multiExpected(p);
    const parts = question.parts;
    if (!exp || !Array.isArray(parts) || !answer || typeof answer !== "object") return false;
    if (parts.length !== Object.keys(exp).length) return false;
    return parts.every((pt) => {
      if (!(pt.id in exp)) return false;
      if (pt.answerType === "choice") return Array.isArray(pt.choices) && pt.choices.filter((c) => c === exp[pt.id]).length === 1 && answer[pt.id] === exp[pt.id];
      return numEq(answer[pt.id], exp[pt.id]);
    });
  }
  if (question.answerType === "number" && p.kind === "eqnum") {
    const d = vTotals(p.tx);
    if (!d || !(p.amount > 0)) return false;
    const base = p.ask === "assets" ? p.L0 + p.E0 : (p.L0 + p.E0) - p.L0;
    const want = base + d[p.ask === "assets" ? 0 : 2] * p.amount;
    return want > 0 && numEq(answer, want);
  }
  if (question.answerType === "choice") {
    const want = expected(p, question);
    if (!want) return false;
    if (question.choiceCols && question.choiceCols.length !== want.length) return false;
    return escOk(question, answer, want, p);
  }
  return false;
}
