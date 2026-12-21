// Business theory generator. Uses only the seeded rng passed in by the engine.
// Subtopics: ownership, stakeholders, objectives, swot, pestle. Standard textbook frameworks only
// (forms of ownership, stakeholder analysis, SMART objectives, SWOT, PESTLE), fictional firms,
// and no country-specific law or tax: the ownership forms are the general textbook versions.
//
// Options that combine two or more facts are segmented choices: `choiceCols` names the columns,
// each choice is an array with one segment per column, and distractors differ from the answer in
// 1 to n-1 segments (1 or 2 when n = 2), see segChoices. `extraSegs` adds decoy blocks for Build mode (never the answer's
// value in that column, so the answer is the only correct set of blocks).
//
// params.kind tells verify() how to recheck. Classification answers are rechecked by finding the
// stated item in the grouped fact banks (an item filed under two groups fails) and applying the
// framework's rule (SWOT: internal/external × helpful/harmful; SMART: the stated growth rule);
// numbers are recomputed by a different route. All rng draws happen before any text is built.

// ---------------------------------------------------------------------------------------------
// Shared helpers

const SEP = " | ";
const segsOf = (c) => (Array.isArray(c) ? c.map(String) : String(c).split(SEP));
const keyOf = (c) => segsOf(c).join(SEP);

const fmt = (n) => fmtGroup(n, 0, 2);
const cash = (n) => (Number.isInteger(n) ? fmt(n) : fmtGroup(n, 2, 2));
const money = (n) => (n < 0 ? `−$${cash(-n)}` : `$${cash(n)}`);
import { round2, fmtGroup } from "../../js/lib/mathutil.js";
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fill = (t, vars) => t.replace(/\{(\w+)\}/g, (_, k) => vars[k]);

// Mixed distances (ticket 022): wrong options differ from the answer in 1..n-1 columns (1..2 when
// n = 2), at least one in 2+ columns; the answer is never the strictly most common value in every
// column; and counting values must not find the answer. The pool is every combination of the column
// values (plus `prefer`), filtered by `valid`; the set is redrawn with the same rng, and sets with more
// `plaus` (columns that make sense together) wrong options win.
const diffCount = (a, b) => a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0);
const farOk = (d, n) => (n === 2 ? d <= 2 : d < n);
function mixOk(rows, ans) {
  const n = ans.length, key = ans.join(SEP);
  const wrong = rows.filter((r) => r.join(SEP) !== key);
  const dists = wrong.map((r) => diffCount(r, ans));
  if (!dists.some((d) => d >= 2) || !dists.every((d) => d >= 1 && farOk(d, n))) return false;
  const major = (j) => {
    const cnt = new Map();
    for (const r of rows) cnt.set(r[j], (cnt.get(r[j]) || 0) + 1);
    const mine = cnt.get(ans[j]);
    for (const [v, k] of cnt) if (v !== ans[j] && k >= mine) return false;
    return true;
  };
  return !ans.every((_, j) => major(j));
}
function countPick(rows, ans) {
  const counts = ans.map((_, j) => { const m = new Map(); for (const r of rows) m.set(r[j], (m.get(r[j]) || 0) + 1); return m; });
  const score = (r) => r.reduce((t, v, j) => t + counts[j].get(v), 0);
  const a = score(ans), key = ans.join(SEP);
  return rows.every((r) => r.join(SEP) === key || score(r) < a);
}
function segChoices(rng, answer, opts, prefer, n, valid = () => true, plaus = null) {
  const cols = answer.length;
  const lists = opts.map((o, i) => [answer[i], ...o.filter((v) => v !== answer[i])]);
  let combos = [[]];
  for (const l of lists) combos = combos.flatMap((r) => l.map((v) => [...r, v]));
  const seen = new Set([answer.join(SEP)]);
  const pool = [];
  for (const c of [...(prefer || []), ...combos]) {
    const d = diffCount(c, answer), k = c.join(SEP);
    if (d < 1 || !farOk(d, cols) || !valid(c) || seen.has(k)) continue;
    seen.add(k);
    pool.push(c);
  }
  let best = null, bestScore = -1;
  for (let t = 0; t < 150 && pool.length >= n - 1; t++) {
    const wrong = rng.shuffle(pool).slice(0, n - 1);
    const rows = [answer, ...wrong];
    if (!mixOk(rows, answer)) continue;
    const score = (countPick(rows, answer) ? 0 : 100) + (plaus ? wrong.filter(plaus).length : 0);
    if (score > bestScore) { bestScore = score; best = rows; }
    if (score >= 100 + (plaus ? n - 1 : 0)) break;
  }
  if (!best) throw new Error("not enough segmented options");
  return rng.shuffle(best);
}

// A segmented choice question: 4 options at Easy, 6 above (module.json choiceCount). `opts[i]` lists the values distractors
// may use in column i; `decoys[i]` adds Build-mode decoy blocks for column i.
const optionCount = (diff) => (diff === "easy" ? 4 : 6);
function segQ(rng, diff, prompt, cols, answer, opts, prefer, decoys, rest) {
  const choices = segChoices(rng, answer, opts, prefer, optionCount(diff), rest.valid, rest.plaus);
  delete rest.valid;
  delete rest.plaus;
  const extraSegs = [];
  cols.forEach((c, i) => {
    for (const v of new Set([...(opts[i] || []), ...((decoys && decoys[i]) || [])])) if (v !== answer[i]) extraSegs.push([c, v]);
  });
  // choiceWhy: for each wrong row, the columns where it departs from the right row.
  const choiceWhy = {};
  for (const w of choices) {
    if (w.join(SEP) === answer.join(SEP)) continue;
    const bits = cols.map((c, i) => (w[i] !== answer[i] ? `${c}: "${w[i]}" is not right here (it is "${answer[i]}")` : null)).filter(Boolean);
    choiceWhy[w.join(" | ")] = `${bits.join("; ")}.`.slice(0, 200);
  }
  return {
    prompt, answerType: "choice", choiceCols: cols, choices, answer, extraSegs, choiceWhy, ...rest,
    params: { ...rest.params, diff },
  };
}

function plainChoices(rng, answer, pool, n = 4) {
  const others = rng.shuffle(pool.filter((x) => x !== answer)).slice(0, n - 1);
  return rng.shuffle([answer, ...others]);
}
const plain = (prompt, answer, choices, rest) => ({ prompt, answerType: "choice", choices, answer, ...rest });

// Which group of a { group: [items] } bank lists this item? null unless exactly one does.
function groupOf(bank, item) {
  const hits = Object.keys(bank).filter((g) => bank[g].includes(item));
  return hits.length === 1 ? hits[0] : null;
}

function checkDifficulty(d, allowed) {
  if (!allowed.includes(d)) throw new Error(`Unknown difficulty: ${d}`);
}

// ---------------------------------------------------------------------------------------------
// Escape options (ticket 034). The numeric and missing-detail kinds at Hard/Expert ask for a label
// (a form, a grid box, a SWOT or PESTLE box, a verdict) as a plain choice or choice part. In half of
// them a decoy escape is shown ("Not enough information" or "No correct answer", 50/50). "Not enough
// information" is right when the prompt leaves out a fact the rule needs; "No correct answer" is right
// when every fact is given but the right label was left out of the list. A right escape is shown in
// every label part of the question, so its presence never points at one part.

const NEI = "Not enough information";
const NCA = "No correct answer";
const ESCAPES = [NEI, NCA];
// Three draws, always in this order: show a decoy?, which one, and the "no correct answer" roll.
function escapeDraw(rng) {
  const show = rng.next() < 0.5;
  const which = rng.next() < 0.5 ? NEI : NCA;
  const nca = rng.next();
  return { show, which, nca };
}
const MISS_RATE = 0.24; // a needed fact is left out
const NCA_RATE = 0.15; // of the rest: the right label is taken out of the list (about 1 in 10 overall)
// Hard/Expert: the right escape(s) plus the drawn decoy. Medium: at most one escape, the right one
// if there is one, else the decoy.
function escapeSet(esc, missing, nca, diff = "hard") {
  if (diff === "medium") return missing ? [NEI] : nca ? [NCA] : esc.show ? [esc.which] : [];
  const s = new Set();
  if (missing) s.add(NEI);
  if (nca) s.add(NCA);
  if (esc.show) s.add(esc.which);
  return ESCAPES.filter((e) => s.has(e));
}
// Options for one label part: `total` options in all, labels shuffled and escapes last. `truth` is a
// label or NEI; with ncaHere the truth is left out (and replaced by another label when there is one).
// `must` labels are always offered (e.g. the two boxes a missing fact decides between).
function labelChoices(rng, truth, labels, total, escs, ncaHere, must = []) {
  const others = rng.shuffle(labels.filter((l) => l !== truth && !must.includes(l)));
  const keep = must.filter((l) => l !== truth);
  const head = truth === NEI || ncaHere ? keep : [truth, ...keep];
  return [...rng.shuffle([...head, ...others].slice(0, total - escs.length)), ...escs];
}
// A 2-column segmented question with escapes. `truth` is the right row; a column whose fact is
// missing holds NEI. ncaRight takes the true row out and adds [NCA, NCA]; `decoy` adds a wrong
// escape row (NCA: [NCA, NCA]; NEI: the true row with one column set to NEI). Label rows come from
// segChoices (mixed distances); escape rows go last. need[j]/given[j] describe column j's facts.
function segEsc(rng, diff, prompt, cols, truth, opts, ncaRight, decoy, need, given, rest) {
  const total = optionCount(diff);
  const nca2 = [NCA, NCA];
  const escRows = [];
  if (ncaRight || decoy === NCA) escRows.push(nca2);
  const j = rng.int(0, 1);
  if (decoy === NEI && !truth.includes(NEI) && !ncaRight) escRows.unshift(truth.map((v, i) => (i === j ? NEI : v)));
  const m = total - escRows.length;
  const ans = ncaRight ? nca2 : truth;
  const neiRows = escRows.filter((r) => r !== nca2);
  // Redraw until the whole set (escape rows included) keeps the mixed-distance rules.
  let choices;
  for (let t = 0; t < 40; t++) {
    let rows = segChoices(rng, truth, opts, [], ncaRight ? m + 1 : m, rest.valid, rest.plaus);
    if (ncaRight) rows = rows.filter((r) => r.join(SEP) !== truth.join(SEP)).slice(0, m);
    choices = [...rng.shuffle([...rows, ...neiRows]), ...(escRows.includes(nca2) ? [nca2] : [])];
    if (mixOk(choices, ans)) break;
  }
  const extraSegs = [];
  cols.forEach((c, i) => { for (const v of new Set(opts[i])) if (v !== ans[i]) extraSegs.push([c, v]); });
  const choiceWhy = {};
  const shown = truth.map((v, i) => `${cols[i]}: ${v}`).join(", ");
  for (const w of choices) {
    if (w.join(SEP) === ans.join(SEP)) continue;
    let t;
    if (w === nca2 || (w[0] === NCA && w[1] === NCA)) {
      t = truth.includes(NEI) ? `A fact the rule needs is missing (${need[truth.indexOf(NEI)]}), so that column is "${NEI}".` : `An option matches the rule: ${shown}.`;
    } else {
      t = cols.map((c, i) => {
        if (w[i] === ans[i] || (ncaRight && w[i] === truth[i])) return null;
        if (w[i] === NEI) return `${c}: every fact it needs is given (${given[i]})`;
        if (truth[i] === NEI) return `${c}: guessed "${w[i]}" although ${need[i]} is not given`;
        return `${c}: "${w[i]}" is not right here (it is "${truth[i]}")`;
      }).filter(Boolean).join("; ") + ".";
      if (ncaRight && t === ".") t = "";
    }
    if (t) choiceWhy[w.join(SEP)] = t.slice(0, 200);
  }
  delete rest.valid;
  delete rest.plaus;
  return { prompt, answerType: "choice", choiceCols: cols, choices, answer: ans, extraSegs, choiceWhy, ...rest, params: { ...rest.params, diff, esc: "seg" } };
}
// Verify a segEsc question: the right row, or [NCA, NCA] only when the true row is absent.
function segEscOk(q, truth, ans) {
  const ch = q.choices;
  if (!Array.isArray(ch) || ch.length !== optionCount(q.params.diff)) return false;
  const keys = ch.map(keyOf);
  if (new Set(keys).size !== keys.length || ch.some((c) => segsOf(c).length !== truth.length)) return false;
  const a = keyOf(ans);
  if (!keys.includes(a)) return false;
  const nca = [NCA, NCA].join(SEP);
  if (a === nca) return !truth.includes(NEI) && !keys.includes(truth.join(SEP));
  return a === truth.join(SEP);
}
// choiceWhy for a label part: `label(c)` why a wrong label fails, `guess(c)` for a label picked
// although a needed fact is missing, `nei` when NEI is wrong, `nca` when NCA is wrong.
function escWhy(choices, ans, truth, { label, guess, nei, nca }) {
  const out = {};
  for (const c of choices) {
    if (c === ans) continue;
    const w = c === NEI ? nei : c === NCA ? nca : truth === NEI ? guess(c) : label(c);
    if (w) out[c] = String(w).slice(0, 200);
  }
  return out;
}
// The last explanation step: why the escape shown is right or wrong.
function escStep(ans, truth, choices, needText, givenText) {
  const shown = ESCAPES.filter((e) => choices.includes(e));
  if (ans === NEI) return `${needText} is not given, so **${NEI}**${shown.includes(NCA) ? `, not "${NCA}"` : ""}.`;
  if (ans === NCA) return `**${truth}** is not among the options and every fact is given (${givenText}), so **${NCA}**.`;
  if (!shown.length) return `So the answer is **${truth}**.`;
  return `So the answer is **${truth}**: ${shown.map((e) => (e === NEI ? `every needed fact is given (${givenText})` : `it is in the list`)).join(", and ")}, so "${shown.join('" and "')}" ${shown.length > 1 ? "are" : "is"} wrong.`;
}
// The last explanation step of a segEsc question.
function escRowStep(ans, truth, choices, needText, givenText) {
  const keys = choices.map(keyOf);
  const row = truth.join(SEP);
  const ncaShown = keys.includes([NCA, NCA].join(SEP)), neiShown = keys.some((k) => segsOf(k).includes(NEI));
  if (keyOf(ans) === [NCA, NCA].join(SEP)) return `The right row (${row}) is not among the options and every fact is given, so **${NCA}**.`;
  if (truth.includes(NEI)) return `${needText} is not given, so the answer is **${row}**.`;
  const bits = [];
  if (neiShown) bits.push(`every needed fact is given${givenText ? ` (${givenText})` : ""}, so a "${NEI}" row is wrong`);
  if (ncaShown) bits.push(`the right row is in the list, so "${NCA}" is wrong`);
  return `So the answer is **${row}**${bits.length ? `: ${bits.join("; ")}` : ""}.`;
}
// Verify one label part: NCA only when the recomputed label is absent, NEI only when it is NEI.
function labelOk(choices, truth, ans) {
  if (!Array.isArray(choices) || choices.length < 3 || choices.length > 6 || new Set(choices).size !== choices.length) return false;
  if (!choices.includes(ans)) return false;
  if (truth === NEI && !choices.includes(NEI)) return false;
  if (ans === NCA) return truth !== NEI && !choices.includes(truth);
  if (ans === NEI) return truth === NEI;
  return ans === truth;
}

const PEOPLE = ["Ana", "Ben", "Chloe", "Dev", "Ella", "Femi", "Grace", "Hugo", "Iris", "Jon", "Kemi", "Leo", "Maya", "Nico", "Omar", "Priya", "Sam", "Tara"];
const BIZ = ["a bike repair shop", "a bakery", "a web design studio", "a florist", "a café", "a dog-grooming salon", "a printing firm", "a yoga studio", "a toy shop", "a plumbing business"];
const FIRMS = ["Northwind", "Copperleaf", "Bluestone", "Maple & Co", "Silverline", "Redbrook", "Oakfield", "Harbourview"];

// ---------------------------------------------------------------------------------------------
// Forms of ownership

const FORMS = ["Sole trader", "Partnership", "Private limited company", "Public limited company"];
const OWNED = ["One person", "Two or more partners", "Shareholders"];
const LIAB = ["Unlimited", "Limited"];
const SHARES = ["No shares", "Shares sold privately", "Shares sold to the public"];
// The features of each form, as separate facts (verify() derives the row from these).
const FORM_FACTS = {
  "Sole trader": { owners: 1, limited: false, shares: "none" },
  Partnership: { owners: 2, limited: false, shares: "none" },
  "Private limited company": { owners: "shareholders", limited: true, shares: "private" },
  "Public limited company": { owners: "shareholders", limited: true, shares: "public" },
};
const rowOf = (f) => [
  f.owners === 1 ? "One person" : f.owners === 2 ? "Two or more partners" : "Shareholders",
  f.limited ? "Limited" : "Unlimited",
  f.shares === "none" ? "No shares" : f.shares === "private" ? "Shares sold privately" : "Shares sold to the public",
];

const FORM_ROWS = new Set(Object.values(FORM_FACTS).map((f) => rowOf(f).join(SEP)));

const FORM_DESC = {
  "Sole trader": [
    "{p1} owns and runs {biz} alone, keeps all of the profit, and could have to sell personal belongings to pay its debts.",
    "{p1} set up {biz} with no partners and no shares. Every decision is theirs, and so is every debt.",
  ],
  Partnership: [
    "{p1} and {p2} own {biz} together under an agreement that splits the profit between them; both are personally liable for all of its debts.",
    "{p1}, {p2} and a third friend share the ownership of {biz}. There are no shares, and each of them could lose personal savings if it fails.",
  ],
  "Private limited company": [
    "{biz} is owned by a few family members who hold its shares. Their liability is limited, and its shares cannot be offered to the general public.",
    "{p1} and {p2} each hold half of the shares in {biz}. They can lose only what they invested, and they choose who may buy shares.",
  ],
  "Public limited company": [
    "{biz} has thousands of shareholders, and anyone can buy its shares on a stock exchange. Shareholders can lose only what they invested.",
    "{biz} raised money by offering its shares to the general public. Its owners have limited liability.",
  ],
};
const FORM_NEEDS = {
  "Sole trader": [
    "{p1} wants to run {biz} alone, make every decision and keep all of the profit, with no shares and no company paperwork.",
    "{p1} is starting {biz} and does not want to share control or profit with anyone, and wants the simplest possible set-up.",
  ],
  Partnership: [
    "{p1} and {p2} want to run {biz} together under a simple agreement, with no shares to issue, and are happy to be personally responsible for its debts.",
    "{p1}, {p2} and a friend want to pool their skills and savings in {biz} and share its profit, without forming a company.",
  ],
  "Private limited company": [
    "{p1} and {p2} want to protect their homes if {biz} fails, and want to decide exactly who may buy a share in it.",
    "The owners of {biz} want their losses limited to what they invested, but do not want strangers to be able to buy shares.",
  ],
  "Public limited company": [
    "{biz} wants to raise a large sum by letting anyone buy its shares, and its owners want their personal losses limited to what they invested.",
    "The owners of {biz} plan to list its shares on a stock exchange, and want limited liability.",
  ],
};
// Medium: needs that make it a company but never say who may buy the shares.
const OWN_MISSING_NEEDS = [
  "{p1} and {p2} want their losses limited to what they invested if {biz} fails, and each of them will hold shares in it.",
  "The owners of {biz} want to protect their homes if it fails, and plan to split its ownership into shares.",
];
const OWN_HINTS = [
  "Check three things: how many owners there are, whether their liability is limited, and whether there are shares (and who can buy them).",
  "Sole traders and partners have unlimited liability. Company shareholders have limited liability; a public limited company can sell shares to anyone, a private one cannot.",
];

function genOwnership(diff, rng) {
  checkDifficulty(diff, ["easy", "medium", "hard", "expert"]);
  const [p1, p2, p3] = rng.shuffle(PEOPLE.slice()).slice(0, 3);
  const biz = rng.pick(BIZ);
  const vars = { p1, p2, biz };
  if (diff === "easy") {
    const form = rng.pick(FORMS);
    const d = rng.pick(FORM_DESC[form]);
    return plain(`${cap(fill(d, vars))} Which form of business ownership is this?`, form, rng.shuffle(FORMS.slice()),
      { explanation: `1. Check the owners, the liability and the shares.\n2. ${FORM_WHY[form]}\n3. So it is a **${form.toLowerCase()}**; the other forms differ on at least one of those three features.`, hints: OWN_HINTS, params: { kind: "ownEasy", desc: d } });
  }
  if (diff === "medium") {
    // The form is not named: work out which form fits the stated needs, then its owners' liability.
    // About 1 in 4 leaves out who may buy the shares (the form is then undecided; liability is not).
    const pickForm = rng.pick(FORMS);
    const pickNeed = rng.pick(FORM_NEEDS[pickForm]);
    const esc = escapeDraw(rng);
    const mR = rng.next();
    const missNeed = rng.pick(OWN_MISSING_NEEDS);
    const missing = mR < MISS_RATE;
    const nca = !missing && esc.nca < NCA_RATE;
    const form = missing ? NEI : pickForm;
    const need = missing ? missNeed : pickNeed;
    const truth = [form, missing ? "Limited" : rowOf(FORM_FACTS[pickForm])[1]];
    const escs = escapeSet(esc, missing, nca, diff);
    const decoy = !missing && !nca && escs.length ? escs[0] : null;
    const q = segEsc(rng, diff, `${cap(fill(need, vars))} Which row gives the form of ownership that fits these needs and its owners' liability? Name a form only if the needs decide it.`,
      ["Form", "Owners' liability"], truth, [FORMS, LIAB], nca, decoy,
      ["who may buy the shares", ""], [missing ? "" : FORM_WHY[pickForm], `${truth[1].toLowerCase()} liability`],
      {
        hints: [...OWN_HINTS, "Name a form only when the needs say everything it depends on: the number of owners, liability, and who may buy any shares."],
        params: { kind: "ownMed2", need },
        valid: (row) => !row.includes(NEI), // at Medium only the right row may hold an escape
        plaus: (row) => row[0] === NEI ? row[1] === "Limited" : rowOf(FORM_FACTS[row[0]])[1] === row[1], // a real pairing
      });
    const last = escRowStep(q.answer, truth, q.choices, "Who may buy the shares", missing ? "" : `the needs point to a ${pickForm.toLowerCase()}`);
    q.explanation = missing
      ? `1. The owners want limited liability and shares, so it is a company and the liability is **limited**.\n2. A company is private if the owners choose who may buy shares and public if anyone may; the needs don't say which.\n3. ${last}`
      : `1. Match the needs to a form: they point to a **${pickForm.toLowerCase()}**.\n2. ${FORM_WHY[pickForm]} So the owners' liability is **${truth[1].toLowerCase()}**.\n3. ${last}`;
    return q;
  }
  if (diff === "hard") {
    const kind = rng.pick(["split", "dps", "case", "case", "case"]);
    if (kind === "split") {
      const three = rng.next() < 0.5;
      const ratio = three ? [rng.int(1, 5), rng.int(1, 5), rng.int(1, 5)] : [rng.int(1, 7), rng.int(1, 7)];
      const sum = ratio.reduce((a, b) => a + b, 0);
      const P = sum * rng.int(4, 40) * 1000;
      const who = rng.int(0, ratio.length - 1);
      const names = [p1, p2, p3].slice(0, ratio.length);
      const share = (P / sum) * ratio[who];
      return {
        prompt: `${names.join(three ? ", " : " and ").replace(/, ([^,]*)$/, " and $1")} run ${biz} as a partnership. Their agreement shares profit in the ratio ${ratio.join(" : ")}. This year's profit is ${money(P)}. How much does ${names[who]} receive, in dollars?`,
        answerType: "number", answer: share, tolerance: 0,
        explanation: `1. Add the ratio parts: ${ratio.join(" + ")} = ${sum} parts.\n2. One part = ${money(P)} ÷ ${sum} = ${money(P / sum)}.\n3. ${names[who]} has ${ratio[who]} part${ratio[who] === 1 ? "" : "s"}: ${ratio[who]} × ${money(P / sum)} = **${money(share)}**.`,
        hints: ["Add the numbers in the ratio to get the total number of parts.", "Divide the profit by the total parts, then multiply by this partner's parts."],
        given: [{ label: "_profit", value: P }],
        params: { kind: "split", P, ratio, who },
      };
    }
    if (kind === "dps") {
      let X, d, N;
      do {
        X = rng.int(20, 900) * 1000; d = rng.pick([20, 25, 30, 40, 50, 60]); N = rng.pick([100000, 200000, 250000, 400000, 500000]);
      } while (Math.abs(round2((X * d) / 100 / N) - (X * d) / 100 / N) > 1e-9);
      const form = rng.pick(["private limited company", "public limited company"]);
      const dps = (X * d) / 100 / N;
      return {
        prompt: `${cap(biz)} is a ${form} with ${fmt(N)} shares. Its profit after tax is ${money(X)}, and it pays out ${d}% of that as dividends. What is the dividend per share, in dollars? Give the exact value.`,
        answerType: "number", answer: dps, tolerance: 0.005,
        explanation: `1. Total dividends = ${d}% × ${money(X)} = ${money((X * d) / 100)}.\n2. Per share = ${money((X * d) / 100)} ÷ ${fmt(N)} = **${money(dps)}**.`,
        hints: ["First find the total paid out as dividends, then share it equally across all the shares."],
        given: [{ label: "_profit", value: X }, { label: "_payout", value: d }, { label: "_shares", value: N }],
        params: { kind: "dps", X, d, N },
      };
    }
    return ownCase(rng, p1, p2, p3, biz);
  }
  // Expert: choose the form from stated needs (or see the needs don't decide it), then the matching
  // profit calculation and what one owner would pay if the business failed.
  const esc = escapeDraw(rng);
  const r1 = rng.next(), r2 = rng.next();
  const limited = r1 < 0.6;
  const missing = limited && r2 < 0.37;
  const pub = limited && !missing && r2 >= 0.685;
  const mil = rng.int(2, 9), staff = rng.int(4, 30);
  const nca = !missing && esc.nca < NCA_RATE;
  const names = [p1, p2, p3];
  const needs = [
    limited ? "They want to protect their homes and savings if the business fails, and each of them will hold shares." : "They are happy to be personally liable for its debts, and want the simplest set-up with no shares and no company paperwork.",
    pub ? `They plan to raise $${mil} million by selling shares to the general public.` : limited && !missing ? "They want to choose exactly who can own a part of the business." : "",
    `They expect to hire about ${staff} staff in the first year.`,
  ].filter(Boolean).join(" ");
  const form = !limited ? "Partnership" : missing ? NEI : pub ? "Public limited company" : "Private limited company";
  let calcAsk, calcVal, calcExpl, calcParams, given, tol = 0;
  if (form === "Partnership") {
    const ratio = [rng.int(1, 5), rng.int(1, 5), rng.int(1, 5)];
    const sum = ratio[0] + ratio[1] + ratio[2];
    const P = sum * rng.int(4, 40) * 1000;
    const who = rng.int(0, 2);
    calcVal = (P / sum) * ratio[who];
    calcAsk = `They will share a profit of ${money(P)} in the ratio ${ratio.join(" : ")} (${names.join(" : ")}). ${names[who]}'s share ($)`;
    calcExpl = `Profit per part = ${money(P)} ÷ ${sum} = ${money(P / sum)}, so ${names[who]} gets ${ratio[who]} × ${money(P / sum)} = **${money(calcVal)}**.`;
    calcParams = { P, ratio, who };
    given = [{ label: "_profit", value: P }];
  } else if (form !== "Public limited company") {
    const N = rng.pick([100, 200, 500, 1000]);
    const held = rng.int(1, N / 10 - 1) * 10;
    const Dv = N * rng.int(20, 200);
    calcVal = (Dv * held) / N;
    calcAsk = `${p1} will hold ${fmt(held)} of its ${fmt(N)} shares, and it plans to pay ${money(Dv)} in dividends this year. ${p1}'s dividend ($)`;
    calcExpl = `Dividend per share = ${money(Dv)} ÷ ${fmt(N)} = ${money(Dv / N)}, so ${p1} gets ${fmt(held)} × ${money(Dv / N)} = **${money(calcVal)}**.`;
    calcParams = { N, held, Dv };
    given = [{ label: "_dividends", value: Dv }, { label: "_shares", value: N }, { label: "_held", value: held }];
  } else {
    let X, d, N;
    do {
      X = rng.int(200, 9000) * 1000; d = rng.pick([20, 25, 30, 40, 50]); N = rng.pick([1000000, 2000000, 2500000, 4000000, 5000000]);
    } while (Math.abs(round2((X * d) / 100 / N) - (X * d) / 100 / N) > 1e-9 || (X * d) / 100 / N < 0.01);
    calcVal = (X * d) / 100 / N;
    tol = 0.005;
    calcAsk = `It expects profit after tax of ${money(X)} and will pay out ${d}% as dividends across ${fmt(N)} shares. Dividend per share ($, exact)`;
    calcExpl = `Total dividends = ${d}% × ${money(X)} = ${money((X * d) / 100)}; per share = ${money((X * d) / 100)} ÷ ${fmt(N)} = **${money(calcVal)}**.`;
    calcParams = { X, d, N };
    given = [{ label: "_profit", value: X }, { label: "_payout", value: d }, { label: "_shares", value: N }];
  }
  const S = 3 * rng.int(4, 40) * 1000, A = rng.int(10, 200) * 1000;
  const pay = form === "Partnership" ? S / 3 : 0;
  const escs = escapeSet(esc, missing, nca);
  const choices = labelChoices(rng, form, FORMS, 6, escs, nca);
  const ans = nca ? NCA : form;
  const givenTxt = limited ? (pub ? "limited liability and shares sold to the public" : "limited liability and owners who choose who may buy shares") : "several owners, personal liability and no shares";
  const choiceWhy = escWhy(choices, ans, form, {
    label: (c) => `${c}: ${FORM_WHY[c]} That doesn't fit their needs.`,
    guess: (c) => (FORM_FACTS[c].limited ? `Guessed a ${c.toLowerCase()} although the needs never say who may buy the shares.` : `A ${c.toLowerCase()} has unlimited liability, but they want their homes protected.`),
    nei: `Every fact the form needs is given: ${givenTxt}.`,
    nca: form === NEI ? "No option can be checked: the needs never say who may buy the shares." : `${form} is in the list and fits: ${FORM_WHY[form]}`,
  });
  const formStep = !limited
    ? "Personal liability, no shares and three owners: a **partnership**."
    : missing
      ? "Limited liability with shares means a company, but the needs never say who may buy the shares (private if the owners choose, public if anyone may)."
      : pub ? "Limited liability and selling shares to the public: a **public limited company**." : "Limited liability and choosing who owns shares: a **private limited company**.";
  return {
    prompt: `${p1}, ${p2} and ${p3} are starting ${biz} together. ${needs}\n\nWhich form of ownership do their needs decide (name one only if the needs decide it), what does the profit calculation give once it is set up, and what would ${p1} pay if it later failed?`,
    answerType: "multi",
    parts: [
      { id: "form", label: "Form", ask: "Form of ownership", answerType: "choice", answer: ans, choices, choiceWhy, hint: "Several owners rules out a sole trader. Limited liability means a company; then check who may buy the shares." },
      { id: "calc", label: "Calculation", ask: calcAsk, answerType: "number", answer: calcVal, tolerance: tol, hint: form === "Partnership" ? "Profit is shared by the ratio: divide by the total parts, then multiply." : "Work out the dividend for one share first." },
      { id: "pay", label: "Owner pays", ask: `If it later failed owing ${money(A + S)} with assets of ${money(A)}, the extra ${p1} would pay from personal money ($, 0 if nothing; partners share unpaid debt equally)`, answerType: "number", answer: pay, tolerance: 0, hint: "Limited liability stops the loss at the money put in; unlimited liability means paying a share of what the assets don't cover." },
    ],
    explanation: `1. ${formStep}\n2. Calculation: ${calcExpl}\n3. Owner pays: ${form === "Partnership" ? `unlimited liability, so the unpaid ${money(A + S)} − ${money(A)} = ${money(S)} is split three ways: **${money(pay)}**` : `a company's shareholders have limited liability${missing ? " (private or public alike)" : ""}, so **0**`}.\n4. ${escStep(ans, form, choices, "Who may buy the shares", givenTxt)}`,
    hints: [...OWN_HINTS, "Name a form only when every fact it depends on is given."],
    given,
    params: { kind: "ownExpert", limited, pub, missing, calc: calcParams, S, A, esc: "parts" },
  };
}

// Hard "case": the form from stated facts (owners, shares, who may buy them), then what one owner
// pays when the business fails. Who may buy the shares may be left out: the form is then undecided,
// but either company form has limited liability, so the payment is still $0.
function ownCase(rng, p1, p2, p3, biz) {
  const esc = escapeDraw(rng);
  const mR = rng.next();
  const pick = rng.pick(FORMS);
  const k2 = rng.int(2, 3), k3 = rng.int(2, 6);
  const S = 6 * rng.int(2, 30) * 1000;
  const A = rng.int(5, 150) * 1000, I = rng.int(2, 30) * 1000, staff = rng.int(3, 40);
  const missing = mR < MISS_RATE;
  const form = missing ? NEI : pick;
  const nca = !missing && esc.nca < NCA_RATE;
  const holders = form === "Sole trader" ? "one" : form === "Partnership" ? "partners" : "shareholders";
  const owners = holders === "one" ? 1 : holders === "partners" ? k2 : k3;
  const shares = form === "Private limited company" ? "private" : form === "Public limited company" ? "public" : holders === "shareholders" ? null : "none";
  const pnames = [p1, p2, p3].slice(0, k2);
  const facts = holders === "one"
    ? `${p1} owns ${biz} alone; it has no shares.`
    : holders === "partners"
      ? `${pnames.join(k2 === 3 ? ", " : " and ").replace(/, ([^,]*)$/, " and $1")} own ${biz} together and split its profit under a written agreement; it has no shares.`
      : `${cap(biz)} is owned by ${k3} shareholders, one of them ${p1}.${shares === "private" ? " Its shares can be sold only to people the existing owners approve." : shares === "public" ? " Anyone can buy its shares on a stock exchange." : ""}`;
  const pay = holders === "one" ? S : holders === "partners" ? S / k2 : 0;
  const escs = escapeSet(esc, missing, nca);
  const choices = labelChoices(rng, form, FORMS, 6, escs, nca);
  const ans = nca ? NCA : form;
  const givenTxt = holders === "one" ? "one owner, no shares" : holders === "partners" ? `${k2} owners, no shares` : `shareholders, shares sold ${shares === "public" ? "to anyone" : "only to approved buyers"}`;
  const choiceWhy = escWhy(choices, ans, form, {
    label: (c) => `${c}: ${FORM_WHY[c]} That doesn't match the facts given.`,
    guess: (c) => (FORM_FACTS[c].limited ? `Guessed a ${c.toLowerCase()} although the prompt never says who may buy the shares.` : `A ${c.toLowerCase()} has no shares, but this business is owned by shareholders.`),
    nei: `Every fact the form needs is given: ${givenTxt}.`,
    nca: form === NEI ? "No option can be checked: who may buy the shares is never stated." : `${form} is in the list and matches: ${FORM_WHY[form]}`,
  });
  const formStep = missing
    ? "Shareholders mean a company with limited liability; private or public depends on who may buy the shares, which isn't stated."
    : `${givenTxt[0].toUpperCase()}${givenTxt.slice(1)}: a **${form.toLowerCase()}**. ${FORM_WHY[form]}`;
  const payStep = holders === "one"
    ? `Unlimited liability: unpaid debt = ${money(A + S)} − ${money(A)} = **${money(S)}**, all paid by ${p1}.`
    : holders === "partners"
      ? `Unlimited liability: unpaid debt = ${money(A + S)} − ${money(A)} = ${money(S)}, shared by ${k2} partners: **${money(pay)}** each.`
      : `Limited liability: ${p1} loses only the ${money(I)} already put in, so the extra is **0**.`;
  return {
    prompt: `${facts} It employs ${staff} people. ${p1} put ${money(I)} into the business. It fails owing ${money(A + S)}, and selling all of its assets raises ${money(A)}.\n\nFor this exercise, partners share any unpaid debt equally. Name the form of ownership only if the facts given decide it.`,
    answerType: "multi",
    parts: [
      { id: "form", label: "Form", ask: "Form of ownership", answerType: "choice", answer: ans, choices, choiceWhy, hint: "Count the owners, check whether there are shares, then who may buy them." },
      { id: "pay", label: "Owner pays", ask: `Extra ${p1} must pay from personal money, beyond what was already put in ($, 0 if nothing)`, answerType: "number", answer: pay, tolerance: 0, hint: "Limited liability stops the loss at the money put in; unlimited liability means paying what the assets don't cover (split equally between partners)." },
    ],
    explanation: `1. ${formStep}\n2. ${payStep}\n3. ${escStep(ans, form, choices, "Who may buy the shares", givenTxt)}`,
    hints: ["Decide the form from the owners and the shares, but only if every fact it depends on is given.", "Then decide whether the owners' liability is limited or unlimited, and work out the unpaid debt."],
    given: [{ label: "_debts", value: A + S }, { label: "_assets", value: A }],
    params: { kind: "ownCase", holders, owners, shares, D: A + S, A, esc: "parts" },
  };
}

const FORM_WHY = {
  "Sole trader": "One owner, who keeps all the profit and has unlimited liability; there are no shares.",
  Partnership: "Two or more partners share the profit by agreement and have unlimited liability; there are no shares.",
  "Private limited company": "Owned by shareholders with limited liability; shares can't be offered to the general public.",
  "Public limited company": "Owned by shareholders with limited liability; shares can be sold to anyone, for example on a stock exchange.",
};

// ---------------------------------------------------------------------------------------------
// Stakeholders

const INTERNAL = ["Employees", "Managers", "Shareholders"];
const EXTERNAL = ["Customers", "Suppliers", "Government", "Local community", "Lenders"];
const GROUPS = [...INTERNAL, ...EXTERNAL];
const INTEREST = {
  Employees: "Fair pay and job security",
  Managers: "Good salaries and the firm's growth",
  Shareholders: "Profit and dividends",
  Customers: "Good quality at a fair price",
  Suppliers: "Regular orders and prompt payment",
  Government: "Taxes paid and laws followed",
  "Local community": "Local jobs and little pollution",
  Lenders: "Loans repaid on time with interest",
};
const CONFLICTS = [
  { d: "replaces 40 checkout staff with self-service tills", gain: "Shareholders", lose: "Employees" },
  { d: "raises its prices by 15% while its costs stay the same", gain: "Shareholders", lose: "Customers" },
  { d: "builds a bigger, noisier factory next to a quiet housing estate", gain: "Shareholders", lose: "Local community" },
  { d: "makes its suppliers wait 90 days for payment instead of 30", gain: "Shareholders", lose: "Suppliers" },
  { d: "gives all staff a 10% pay rise without raising its prices", gain: "Employees", lose: "Shareholders" },
  { d: "moves production abroad to cut its wage bill", gain: "Shareholders", lose: "Employees" },
  { d: "switches to cheaper, lower-quality ingredients", gain: "Shareholders", lose: "Customers" },
  { d: "fits expensive filters to cut pollution from its factory", gain: "Local community", lose: "Shareholders" },
  { d: "cuts its prices to win market share, lowering its profit", gain: "Customers", lose: "Shareholders" },
  { d: "delays repaying a bank loan so it can pay a bigger dividend", gain: "Shareholders", lose: "Lenders" },
  { d: "ends a 20-year contract with a local supplier to buy more cheaply abroad", gain: "Shareholders", lose: "Suppliers" },
  { d: "uses legal loopholes to cut the tax it pays", gain: "Shareholders", lose: "Government" },
];
const STK_HINTS = [
  "Internal stakeholders are inside the business: employees, managers and owners (shareholders). Everyone else affected is external.",
  "Think about what each group wants most: pay, profit, quality and price, orders and payment, taxes, a clean and busy local area, or loans repaid.",
];

// Medium "missing" decisions: which way they go is left out, and that decides who gains or loses.
const VAGUE_CONFLICTS = [
  { d: "changes its prices while its costs stay the same", pair: ["Shareholders", "Customers"] },
  { d: "changes how many days its suppliers wait to be paid", pair: ["Shareholders", "Suppliers"] },
  { d: "changes the pay of all its staff without changing its prices", pair: ["Employees", "Shareholders"] },
  { d: "changes how much it spends on cutting pollution from its factory", pair: ["Local community", "Shareholders"] },
];

// Hard: a power–interest grid placed from stated figures and threshold rules. Power and interest
// are each High or Low; one of the figures a rule needs may be left out.
const GRID = { HH: "Manage closely", HL: "Keep satisfied", LH: "Keep informed", LL: "Monitor" }; // power, interest
const GRID_BOXES = Object.values(GRID);
const gridBox = (hiPower, hiInterest) => GRID[(hiPower ? "H" : "L") + (hiInterest ? "H" : "L")];
const GRID_DESC = { "Manage closely": "high power and high interest", "Keep satisfied": "high power but low interest", "Keep informed": "low power but high interest", Monitor: "low power and low interest" };
const STK_PARTNERS = { supplier: ["Hilltop Supply Co", "Ridgeway Engineering", "Eastgate Metal"], customer: ["Lakeside Retail", "Parkway Hotel Group", "Summit Fitness"] };
const hl = (x) => (x ? "High" : "Low");

function stkGrid(firm, rng) {
  const esc = escapeDraw(rng);
  const mR = rng.next();
  const missWhich = rng.next() < 0.5 ? "interest" : "power";
  const type = rng.next() < 0.5 ? "supplier" : "customer";
  const name = rng.pick(STK_PARTNERS[type]);
  const T = rng.pick([20, 25, 30]), P = rng.pick([10, 15, 20]);
  const hiI = rng.next() < 0.5, hiP = rng.next() < 0.5;
  const dI = rng.int(3, 25), dP = rng.int(3, 12), mult = rng.int(1, 4), years = rng.int(2, 15);
  const pctI = hiI ? T + dI : Math.max(2, T - dI);
  const pctP = hiP ? P + dP : Math.max(2, P - dP);
  const a = mult * pctI * pctP * 100, b = mult * pctP * 10000, c = mult * pctI * 10000;
  const missing = mR < MISS_RATE;
  const nca = !missing && esc.nca < NCA_RATE;
  const hasB = !(missing && missWhich === "interest"), hasC = !(missing && missWhich === "power");
  const truth = missing ? NEI : gridBox(hiP, hiI);
  const sup = type === "supplier";
  const own = sup ? "sales" : "purchases";
  const theirs = sup ? "buys" : "sells";
  const facts = sup
    ? `${name} sells ${firm} ${money(a)} of parts a year${hasB ? `, out of ${name}'s total sales of ${money(b)}` : ""}. ${hasC ? `${firm} buys ${money(c)} of parts a year from all its suppliers together.` : `${firm} buys parts from several suppliers.`}`
    : `${name} buys ${money(a)} of goods a year from ${firm}${hasB ? `, out of its total purchases of ${money(b)}` : ""}. ${hasC ? `${firm}'s total sales to all customers are ${money(c)} a year.` : `${firm} sells to many customers.`}`;
  const needI = `${name}'s total ${own}`, needP = `${firm}'s total ${sup ? "purchases" : "sales"}`;
  const need = missWhich === "interest" ? needI : needP;
  const escs = escapeSet(esc, missing, nca);
  const choices = labelChoices(rng, truth, GRID_BOXES, 6, escs, nca);
  const ans = nca ? NCA : truth;
  const given = `interest ${pctI}% (${hl(hiI)}), power ${pctP}% (${hl(hiP)})`;
  const choiceWhy = escWhy(choices, ans, truth, {
    label: (o) => `${o} is for ${GRID_DESC[o]}; here ${given}.`,
    guess: (o) => `Guessed ${o} although ${need} isn't given, so ${missWhich} can't be worked out.`,
    nei: `Every input is given: ${given}.`,
    nca: missing ? `No box can be checked: ${need} isn't given.` : `${truth} is in the list: ${given}.`,
  });
  const stepI = hasB ? `Interest = ${money(a)} ÷ ${money(b)} = ${pctI}%, ${hiI ? "at least" : "below"} ${T}%, so **${hl(hiI)}**.` : `Interest needs ${needI}, which isn't given.`;
  const stepP = hasC ? `Power = ${money(a)} ÷ ${money(c)} = ${pctP}%, ${hiP ? "at least" : "below"} ${P}%, so **${hl(hiP)}**.` : `Power needs ${needP}, which isn't given.`;
  const stepG = missing ? `Without ${missWhich}, the box could be ${missWhich === "interest" ? `${gridBox(hiP, true)} or ${gridBox(hiP, false)}` : `${gridBox(true, hiI)} or ${gridBox(false, hiI)}`}.` : `${hl(hiP)} power and ${hl(hiI).toLowerCase()} interest: **${truth}**.`;
  return plain(
    `${firm} Ltd is reviewing ${sup ? "how it buys its parts" : "its trade prices"}. ${facts} ${name} has ${sup ? "supplied" : "bought from"} ${firm} for ${years} years.\n\nFor this exercise, ${name}'s interest is High if its trade with ${firm} is at least ${T}% of its own total ${own}, and its power is High if it accounts for at least ${P}% of everything ${firm} ${theirs === "buys" ? "buys" : "sells"}. Where does ${name} sit on a power–interest grid? Place it only if the figures given decide both.`,
    ans, choices,
    {
      explanation: `1. ${stepI}\n2. ${stepP}\n3. ${stepG}\n4. ${escStep(ans, truth, choices, cap(need), given)}`,
      choiceWhy,
      hints: ["Interest: the trade as a share of the stakeholder's own total. Power: the trade as a share of the firm's total. Compare each with its threshold.", "Then place it on the grid from its power (High or Low) and its interest (High or Low). Check every figure a rule needs is given."],
      given: [{ label: "_trade", value: a }, ...(hasB ? [{ label: "_theirTotal", value: b }] : []), ...(hasC ? [{ label: "_firmTotal", value: c }] : [])],
      params: { kind: "stkGrid", a, b: hasB ? b : null, c: hasC ? c : null, T, P, esc: "plain" },
    });
}

function genStakeholders(diff, rng) {
  checkDifficulty(diff, ["easy", "medium", "hard"]);
  const firm = rng.pick(FIRMS);
  if (diff === "easy") {
    const kind = rng.pick(["internal", "external", "interest"]);
    if (kind === "interest") {
      const g = rng.pick(GROUPS);
      const ans = INTEREST[g];
      return plain(`Using stakeholder analysis, what do ${g === "Government" ? "the government" : g === "Local community" ? "the local community" : g.toLowerCase()} mainly want from ${firm} Ltd?`, ans, plainChoices(rng, ans, Object.values(INTEREST)),
        { explanation: `1. Think about what this group gets from the firm.\n2. ${g}: the main interest is **${ans.toLowerCase()}**.`, hints: [STK_HINTS[1]], params: { kind: "stkInterest", g } });
    }
    const inside = kind === "internal";
    const ans = rng.pick(inside ? INTERNAL : EXTERNAL);
    const others = rng.shuffle(inside ? EXTERNAL : INTERNAL).slice(0, 3);
    return plain(`Which of these is ${inside ? "an internal" : "an external"} stakeholder of ${firm} Ltd?`, ans, rng.shuffle([ans, ...others]),
      { explanation: `1. Ask whether the group works in or owns the business, or is only affected by it.\n2. ${ans} are ${inside ? "inside the business" : "outside the business but affected by it"}, so they are **${inside ? "internal" : "external"}**.\n3. ${inside ? "The others are all outside it." : "The others (employees, managers, shareholders) are all inside it."}`, choiceWhy: Object.fromEntries(others.map((o) => [o, `${o} are ${inside ? "outside the business but affected by it, so external" : "inside the business, so internal"}.`.slice(0, 200)])), hints: [STK_HINTS[0]], params: { kind: "stkWhich", inside, ans } });
  }
  if (diff === "medium") {
    // One side of a decision: who loses (or who gains)? About 1 in 4 leaves out which way the
    // decision goes, so either group of its pair could be the answer.
    const c = rng.pick(CONFLICTS);
    const side = rng.next() < 0.6 ? "lose" : "gain";
    const esc = escapeDraw(rng);
    const mR = rng.next();
    const vague = rng.pick(VAGUE_CONFLICTS);
    const missing = mR < MISS_RATE;
    const nca = !missing && esc.nca < NCA_RATE;
    const d = missing ? vague.d : c.d;
    const truth = missing ? NEI : c[side];
    const other = missing ? null : side === "lose" ? c.gain : c.lose;
    const escs = escapeSet(esc, missing, nca, diff);
    const choices = labelChoices(rng, truth, GROUPS, 6, escs, nca, missing ? vague.pair : [other]);
    const ans = nca ? NCA : truth;
    const verb = side === "lose" ? "lose out from" : "gain from";
    const choiceWhy = escWhy(choices, ans, truth, {
      label: (o) => (o === other ? `${o} ${side === "lose" ? "gain" : "lose"} from this decision, the opposite of what is asked.` : `${o} are not the main group affected by this decision.`),
      guess: (o) => (vague.pair.includes(o) ? `Guessed ${o.toLowerCase()}, but the decision doesn't say which way it goes, and that decides who ${side === "lose" ? "loses" : "gains"}.` : `${o} are not the main group affected by this decision.`),
      nei: "Every fact needed is given: the decision says which way it goes.",
      nca: missing ? "No option can be checked: the decision doesn't say which way it goes." : `${truth} are in the list and ${side === "lose" ? "lose out" : "gain"}.`,
    });
    const body = missing
      ? `1. Decision: ${d}, but not which way.\n2. One way helps ${vague.pair[0].toLowerCase()} at the cost of ${vague.pair[1].toLowerCase()}; the other way does the opposite.\n3. ${escStep(ans, truth, choices, "Which way the decision goes", "")}`
      : `1. Decision: ${d}.\n2. **${cap(c.gain.toLowerCase())}** gain (${INTEREST[c.gain].toLowerCase()}); **${c.lose.toLowerCase()}** lose out (they want ${INTEREST[c.lose].toLowerCase()}).\n3. So the group that ${side === "lose" ? "loses" : "gains"} is **${truth.toLowerCase()}**; the opposite group is the tempting wrong pick.\n4. ${escStep(ans, truth, choices, "", "the decision says which way it goes")}`;
    return plain(`${firm} plc ${d}. Using stakeholder analysis, which group is most likely to ${verb} this decision?`, ans, choices,
      { explanation: body, choiceWhy,
        hints: [STK_HINTS[1], "Ask whose main interest this decision helps and whose it works against, once you know which way it goes."], params: { kind: "stkSide", d, side, esc: "plain" } });
  }
  if (rng.next() < 0.75) return stkGrid(firm, rng);
  const c = rng.pick(CONFLICTS);
  const ans = [c.gain, c.lose];
  return segQ(rng, diff, `${firm} plc ${c.d}. Using stakeholder analysis, which group is most likely to gain from this decision, and which is most likely to lose?`,
    ["Most likely to gain", "Most likely to lose"], ans, [GROUPS, GROUPS], [], null,
    {
      explanation: `1. Decision: ${c.d}.\n2. Gain column: **${c.gain.toLowerCase()}** (${INTEREST[c.gain].toLowerCase()}).\n3. Lose column: **${c.lose.toLowerCase()}** (they want ${INTEREST[c.lose].toLowerCase()}).\n4. A row that swaps the two, or names a group the decision barely touches, fails.`,
      hints: ["Ask who gets more money, a better deal or a better place to live from the decision, and whose interests it works against.", "Lower costs or higher prices usually help shareholders through profit; more pay, lower prices or cleaner air cost the firm money."],
      params: { kind: "stkConflict", d: c.d },
      valid: (row) => row[0] !== row[1], // one group can't both gain and lose
    });
}

// ---------------------------------------------------------------------------------------------
// SMART objectives

const METRICS = ["sales", "revenue", "the number of online orders", "website visits", "the number of customers", "repeat bookings"];
// Objective templates, grouped by whether they are Measurable (M) and Time-bound (T).
const OBJ = {
  MT: ["Increase {m} by {n}% by the end of next year.", "Raise {m} by {n}% within the next 12 months.", "Grow {m} by {n}% before the end of the next financial year."],
  M: ["Increase {m} by {n}%.", "Raise {m} by {n}% over time.", "Grow {m} by {n}% when the market allows."],
  T: ["Increase {m} significantly by the end of next year.", "Make {m} much higher within the next 12 months.", "Improve {m} a lot before the end of the next financial year."],
  NONE: ["Improve {m} as much as possible.", "Do much better on {m}.", "Make {m} grow strongly."],
};
const RULE = (g) => `Last year ${"{m}"} grew by ${g}%. Treat a target as achievable only if it is no more than double last year's growth.`;
const VERDICTS = ["Achievable, and met", "Achievable, but not met", "Too ambitious, but met", "Too ambitious, and not met"];
const SMART_EASY = ["Measurable", "Achievable", "Time-bound", "None: it is SMART"];
const SMART_HINTS = [
  "Measurable: does it give a number to check against? Time-bound: does it give a deadline?",
  "Achievable: compare the target growth with double last year's growth, as the question says. Without a number, you can't tell.",
];

function smartFacts(t, n, g) {
  const grp = groupOf(OBJ, t);
  if (!grp) return null;
  const M = grp === "MT" || grp === "M", T = grp === "MT" || grp === "T";
  return { M, T, A: M ? n <= 2 * g : null };
}

function genObjectives(diff, rng) {
  checkDifficulty(diff, ["easy", "medium", "hard"]);
  const firm = rng.pick(FIRMS);
  const m = rng.pick(METRICS);
  const g = rng.int(3, 15);
  if (diff === "medium") {
    // Which objective meets every SMART criterion? Each wrong one fails at least one. About 1 in 4
    // leaves out last year's growth, so no target can be judged achievable.
    const nOk = rng.int(2, 2 * g - 1);
    const nBig = 2 * g + rng.int(2, 20);
    const specs = [
      { t: rng.pick(OBJ.MT), n: nOk },
      { t: rng.pick(OBJ.M), n: rng.int(2, 2 * g - 1) },
      { t: rng.pick(OBJ.T), n: nOk },
      { t: rng.pick(OBJ.MT), n: nBig },
    ];
    const esc = escapeDraw(rng);
    const mR = rng.next();
    const t4 = rng.pick(OBJ.NONE), t5 = rng.pick(OBJ.MT.filter((t) => t !== specs[0].t && t !== specs[3].t));
    specs.push({ t: t4, n: nOk }, { t: t5, n: 2 * g + rng.int(2, 20) });
    const missing = mR < MISS_RATE;
    const nca = !missing && esc.nca < NCA_RATE;
    const texts = specs.map((x) => fill(x.t, { m, n: x.n }));
    const truth = missing ? NEI : texts[0];
    const escs = escapeSet(esc, missing, nca, diff);
    const choices = labelChoices(rng, truth, texts, 6, escs, nca, missing ? [texts[0]] : []);
    const ans = nca ? NCA : truth;
    const verdict = (i) => { const f = smartFacts(specs[i].t, specs[i].n, g); return !f.M ? "M" : !f.T ? "T" : missing ? "?" : !f.A ? "A" : "ok"; };
    const shownIdx = texts.map((_, i) => i).filter((i) => choices.includes(texts[i]));
    const listOf = (k) => shownIdx.filter((i) => verdict(i) === k).map((i) => `"${texts[i]}"`).join("; ");
    const lines = [
      missing ? "Achievable needs last year's growth, which isn't given." : `Achievable limit: double last year's ${g}% = ${2 * g}%.`,
      listOf("M") && `No number, so not measurable: ${listOf("M")}.`,
      listOf("T") && `No deadline, so not time-bound: ${listOf("T")}.`,
      listOf("A") && `More than ${2 * g}%, so not achievable: ${listOf("A")}.`,
      listOf("?") && `Measurable and time-bound, but achievable can't be checked: ${listOf("?")}.`,
      listOf("ok") && `Measurable, achievable and time-bound: ${listOf("ok")}.`,
    ].filter(Boolean);
    lines.push(escStep(ans, truth, choices, "Last year's growth", `last year's growth is ${g}%`));
    const choiceWhy = escWhy(choices, ans, truth, {
      label: (c) => { const i = texts.indexOf(c), f = smartFacts(specs[i].t, specs[i].n, g); return !f.M ? "It has no number, so it is not measurable." : !f.T ? "It has no deadline, so it is not time-bound." : `${specs[i].n}% is more than double last year's ${g}%, so it is not achievable.`; },
      guess: (c) => { const i = texts.indexOf(c), f = smartFacts(specs[i].t, specs[i].n, g); return !f.M ? "It has no number, so it is not measurable." : !f.T ? "It has no deadline, so it is not time-bound." : "Picked it although last year's growth isn't given, so achievable can't be checked."; },
      nei: `Every fact the rule needs is given: last year's growth is ${g}%.`,
      nca: missing ? "No option can be checked: last year's growth isn't given." : `"${texts[0]}" is in the list and meets every criterion.`,
    });
    const rule = missing ? "Treat a target as achievable only if it is no more than double last year's growth." : fill(RULE(g), { m });
    return plain(`${firm} is choosing a new objective. ${rule} (Assume each is Specific and Relevant.) Which of these objectives meets all the SMART criteria?`, ans, choices,
      {
        explanation: lines.slice(0, 6).map((l, i) => `${i + 1}. ${l}`).join("\n"),
        choiceWhy,
        hints: [...SMART_HINTS, "Check that every figure the achievable rule needs is given."], params: { kind: "smartPick", g: missing ? null : g, m, opts: specs, esc: "plain" },
      });
  }
  if (diff !== "hard") {
    let grp, n;
    {
      const fail = rng.pick(SMART_EASY);
      grp = fail === "Measurable" ? "T" : fail === "Time-bound" ? "M" : "MT";
      n = fail === "Achievable" ? 2 * g + rng.int(2, 20) : rng.int(2, 2 * g - 1);
    }
    const t = rng.pick(OBJ[grp]);
    const obj = fill(t, { m, n });
    const f = smartFacts(t, n, g);
    const rule = fill(RULE(g), { m });
    const expl =
      `1. Measurable: ${f.M ? `**yes**, it names a ${n}% target.` : "**no**, there is no number to check."}\n` +
      `2. Achievable: ${f.A === null ? "**can't tell** without a number." : `double last year's ${g}% is ${2 * g}%, and ${n}% is ${f.A ? "within" : "more than"} that, so **${f.A ? "yes" : "no"}**.`}\n` +
      `3. Time-bound: ${f.T ? "**yes**, it has a deadline." : "**no**, there is no deadline."}`;
    const ans = !f.M ? "Measurable" : !f.T ? "Time-bound" : !f.A ? "Achievable" : "None: it is SMART";
    return plain(`${firm}'s objective: *"${obj}"* ${rule} Which SMART criterion does it clearly fail? (Assume it is Specific and Relevant.)`, ans, rng.shuffle(SMART_EASY.slice()),
      { explanation: `${expl}\n4. So the criterion it clearly fails is **${ans}**.`, hints: SMART_HINTS, params: { kind: "smartEasy", t, n, g } });
  }
  // Hard: target value, then one verdict (achievable by the rule, and met?). The rule needs this
  // year's growth, worked out from last year's and this year's figures; last year's may be left out.
  const esc = escapeDraw(rng);
  const mR = rng.next();
  const Q = rng.int(1, 40) * 10000;
  const ok = rng.next() < 0.6;
  const nIn = rng.int(2, 2 * g - 1), nOut = 2 * g + rng.int(2, 15);
  const met = rng.next() < 0.5;
  const step = rng.int(1, 40) * 10;
  let rival = rng.int(2, 25);
  if (rival === g) rival = g + 1;
  const n = ok ? nIn : nOut;
  const R = (Q * (100 + g)) / 100;
  const target = (R * (100 + n)) / 100;
  const X = met ? target + step : target - step;
  const missing = mR < MISS_RATE;
  const nca = !missing && esc.nca < NCA_RATE;
  const unit = m === "revenue" ? "$" : "";
  const show = (v) => (unit ? money(v) : fmt(v));
  const was = m.startsWith("the number") || m === "revenue" ? "was" : "were";
  const truth = missing ? NEI : VERDICTS[(ok ? 0 : 2) + (met ? 0 : 1)];
  const escs = escapeSet(esc, missing, nca);
  const choices = labelChoices(rng, truth, VERDICTS, 6, escs, nca);
  const ans = nca ? NCA : truth;
  const givenTxt = `growth this year = ${g}%, so the limit is ${2 * g}%`;
  const choiceWhy = escWhy(choices, ans, truth, {
    label: (c) => `${c.startsWith("Achievable") !== ok ? `${n}% is ${ok ? "within" : "more than"} ${2 * g}% (double this year's ${g}%)` : `${show(X)} is ${met ? "above" : "below"} the target ${show(target)}`}, so "${c}" doesn't fit.`,
    guess: () => `Picked a verdict although last year's figure for ${m.replace(/^the /, "")} isn't given, so this year's growth can't be worked out (the rival's ${rival}% doesn't count).`,
    nei: `Every figure is given: ${givenTxt}.`,
    nca: missing ? "No verdict can be checked: last year's figure isn't given." : `"${truth}" is in the list and fits the figures.`,
  });
  return {
    prompt: `${firm}'s objective: *"Increase ${m} by ${n}% by the end of next year."* ${missing ? `This year ${m} ${was} ${show(R)}.` : `Last year ${m} ${was} ${show(Q)}; this year ${m} ${was} ${show(R)}.`} ${firm}'s main rival saw its ${m.replace(/^the /, "")} grow by ${rival}% this year. For this exercise, a target is achievable only if the growth it asks for is no more than double ${firm}'s own growth this year. By the deadline, ${m} reached ${show(X)}.`,
    answerType: "multi",
    parts: [
      { id: "target", label: "Target", ask: `Target figure for ${m}${unit ? " ($)" : ""}`, answerType: "number", answer: target, tolerance: 0, hint: `Target = this year's figure × (1 + ${n} ÷ 100).` },
      { id: "verdict", label: "Verdict", ask: "Was the target achievable by the rule, and was it met?", answerType: "choice", answer: ans, choices, choiceWhy, hint: "Work out the firm's own growth this year from its two figures, double it, and compare. Check both figures are given." },
    ],
    explanation:
      `1. Target = ${show(R)} × (1 + ${n} ÷ 100) = **${show(target)}**.\n` +
      (missing
        ? `2. Achievable needs ${firm}'s own growth this year, but last year's figure isn't given (the rival's ${rival}% is a different firm).\n3. Met: ${show(X)} is ${met ? "above" : "below"} the target, but the verdict also needs achievable.\n`
        : `2. Growth this year = (${show(R)} − ${show(Q)}) ÷ ${show(Q)} = ${g}%; double is ${2 * g}%.\n3. Achievable: ${n}% is ${ok ? "within" : "more than"} ${2 * g}%; met: ${show(X)} is ${met ? "above" : "below"} ${show(target)}, so **${truth}**.\n`) +
      `4. ${escStep(ans, truth, choices, "Last year's figure", givenTxt)}`,
    hints: ["A measurable, time-bound objective lets you work out exactly what counts as success and check it at the deadline.", "Use the firm's own growth, not the rival's."],
    given: missing ? [{ label: "_now", value: R }, { label: "_pct", value: n }] : [{ label: "_last", value: Q }, { label: "_now", value: R }, { label: "_pct", value: n }],
    params: { kind: "smartHard2", Q: missing ? null : Q, R, n, X, esc: "parts" },
  };
}

// ---------------------------------------------------------------------------------------------
// SWOT

const SWOT = ["Strength", "Weakness", "Opportunity", "Threat"];
const SWOT_BANK = {
  Strength: ["a well-known, trusted brand", "highly skilled and experienced staff", "a patent on its best-selling product", "lower production costs than its rivals", "a large base of loyal customers", "plenty of cash and no debt"],
  Weakness: ["old machinery that often breaks down", "high staff turnover", "a slow, hard-to-use website", "large debts with high interest payments", "a narrow product range", "a brand that few people recognise"],
  Opportunity: ["a major competitor closing down", "growing demand in its market", "a new trade deal opening an overseas market", "a government grant scheme for firms like it", "a new housing estate being built near its shop", "falling prices for the materials it uses"],
  Threat: ["a large new rival opening nearby", "rising prices for its raw materials", "a recession cutting customer spending", "stricter regulations that raise its costs", "fashion moving away from its products", "a rise in the interest rate on its loans"],
};
// The SWOT grid: inside or outside the firm, and helpful or harmful.
const swotOf = (internal, helpful) => (internal ? (helpful ? "Strength" : "Weakness") : helpful ? "Opportunity" : "Threat");
const SWOT_HINTS = [
  "Internal factors are things the firm has or does itself; external factors come from outside and the firm can't control them.",
  "Internal + helpful = Strength; internal + harmful = Weakness; external + helpful = Opportunity; external + harmful = Threat.",
];

function genSwot(diff, rng) {
  checkDifficulty(diff, ["easy", "medium", "hard"]);
  const firm = rng.pick(FIRMS);
  if (diff === "hard" && rng.next() < 0.75) return swotFig(firm, rng);
  const n = diff === "hard" ? 3 : 1;
  const cats = diff === "hard" ? [rng.pick(SWOT), rng.pick(SWOT), rng.pick(SWOT)] : [rng.pick(SWOT)];
  const used = new Set();
  const facs = cats.map((c) => {
    let f;
    do f = rng.pick(SWOT_BANK[c]); while (used.has(f));
    used.add(f);
    return f;
  });
  const why = (c) => `${c === "Strength" || c === "Weakness" ? "internal (inside the firm)" : "external (outside its control)"} and ${c === "Strength" || c === "Opportunity" ? "helpful" : "harmful"}`;
  const explanation = facs.map((f, i) => `${i + 1}. ${cap(f)}: ${why(cats[i])}, so ${cats[i] === "Opportunity" ? "an" : "a"} **${cats[i]}**.`).join("\n");
  if (diff === "easy") {
    return plain(`${firm} is writing a SWOT analysis. Where does this factor belong? **${cap(facs[0])}**`, cats[0], rng.shuffle(SWOT.slice()),
      { explanation, hints: SWOT_HINTS, params: { kind: "swot", facs } });
  }
  if (diff === "medium") {
    // Reverse lookup: pick the factor that belongs in the named SWOT box. The other factors come
    // from the other three boxes. About 1 in 4 swaps the right factor for one that doesn't say which
    // way it changed (it could be this box or its opposite).
    const c = cats[0];
    const esc = escapeDraw(rng);
    const mR = rng.next();
    const vague = rng.pick(VAGUE_SWOT.filter((v) => v.could.includes(c)));
    const pool = rng.shuffle(SWOT.filter((k) => k !== c).flatMap((k) => SWOT_BANK[k])).slice(0, 6).map(cap);
    const missing = mR < MISS_RATE;
    const nca = !missing && esc.nca < NCA_RATE;
    const head = cap(missing ? vague.f : facs[0]);
    const truth = missing ? NEI : head;
    const escs = escapeSet(esc, missing, nca, diff);
    const choices = labelChoices(rng, truth, [head, ...pool], 6, escs, nca, missing ? [head] : []);
    const ans = nca ? NCA : truth;
    const boxOf = (o) => (o === head && missing ? null : groupOf(SWOT_BANK, o.charAt(0).toLowerCase() + o.slice(1)));
    const an = (k) => (k === "Opportunity" ? "an" : "a");
    const labs = choices.filter((o) => !ESCAPES.includes(o));
    const choiceWhy = escWhy(choices, ans, truth, {
      label: (o) => `This is ${an(boxOf(o))} ${boxOf(o).toLowerCase()}, not ${an(c)} ${c.toLowerCase()}.`,
      guess: (o) => (o === head ? `It doesn't say whether it went up or down, so it could be ${an(vague.could[0])} ${vague.could[0].toLowerCase()} or ${an(vague.could[1])} ${vague.could[1].toLowerCase()}.` : `This is ${an(boxOf(o))} ${boxOf(o).toLowerCase()}, not ${an(c)} ${c.toLowerCase()}.`),
      nei: `Every factor is stated in full; "${head}" is ${an(c)} ${c.toLowerCase()}.`,
      nca: missing ? `"${head}" doesn't say which way it changed, so it can't be placed.` : `"${head}" is in the list and is ${an(c)} ${c.toLowerCase()}.`,
    });
    const groups = SWOT.map((k) => [k, labs.filter((o) => boxOf(o) === k)]).filter(([, l]) => l.length);
    const lines = groups.map(([k, l]) => `${k}: ${l.map((o) => `"${o}"`).join("; ")}.`);
    if (missing) lines.push(`"${head}": no direction given, so it could be ${an(vague.could[0])} ${vague.could[0].toLowerCase()} or ${an(vague.could[1])} ${vague.could[1].toLowerCase()}.`);
    lines.push(escStep(ans, truth, choices, `Which way "${head}" went`, `"${head}" is ${why(c)}`));
    return plain(`${firm} is writing a SWOT analysis. Which of these factors is ${an(c)} **${c}**?`, ans, choices,
      { explanation: lines.slice(-6).map((l, i) => `${i + 1}. ${l}`).join("\n"), choiceWhy,
        hints: [...SWOT_HINTS, "A factor that doesn't say whether it got better or worse can't be placed."], params: { kind: "swotPick", cat: c, opts: choices, vague: missing ? head : null, esc: "plain" } });
  }
  return segQ(rng, diff, `${firm} is writing a SWOT analysis. Where does each factor belong?\n\n1. ${cap(facs[0])}\n2. ${cap(facs[1])}\n3. ${cap(facs[2])}`,
    ["Factor 1", "Factor 2", "Factor 3"], cats, [SWOT, SWOT, SWOT], [], null,
    { explanation, hints: SWOT_HINTS, params: { kind: "swot", facs } });
}

// Medium: factors that don't say which way they changed (each could be either of two boxes).
const VAGUE_SWOT = [
  { f: "a change in the interest rate on its loans", could: ["Opportunity", "Threat"] },
  { f: "a change in the price of the materials it buys", could: ["Opportunity", "Threat"] },
  { f: "a change in its staff turnover", could: ["Strength", "Weakness"] },
  { f: "a change in how many of its customers come back", could: ["Strength", "Weakness"] },
];

// Hard: two factors with figures. A figure about the firm is compared with the rivals' average
// (Strength if better, Weakness if worse; for some measures lower is better); a change outside the
// firm is an Opportunity if it helps and a Threat if it harms. One needed figure may be left out.
const DENS = [200, 300, 400, 500, 600, 800, 1000, 1200, 1500, 2000];
const SWOT_INT = {
  turnover: { lower: true, lo: 5, hi: 30, text: (n, d) => `${fmt(n)} of its ${fmt(d)} staff left this year`, rival: (r) => `the rivals' average staff turnover is ${r}%`, what: "staff turnover" },
  repeat: { lower: false, lo: 20, hi: 70, text: (n, d) => `${fmt(n)} of its ${fmt(d)} customers this year were repeat customers`, rival: (r) => `the rivals' average repeat-customer rate is ${r}%`, what: "repeat-customer rate" },
  complaints: { lower: true, lo: 2, hi: 12, text: (n, d) => `${fmt(n)} of its ${fmt(d)} orders led to a complaint`, rival: (r) => `the rivals' average complaint rate is ${r}%`, what: "complaint rate" },
  ontime: { lower: false, lo: 70, hi: 96, text: (n, d) => `${fmt(n)} of its ${fmt(d)} deliveries arrived on time`, rival: (r) => `the rivals' average on-time rate is ${r}%`, what: "on-time rate" },
  margin: { lower: false, lo: 4, hi: 25, money: true, text: (n, d) => `it made a profit of ${money(n)} on sales of ${money(d)}`, rival: (r) => `the rivals' average profit margin is ${r}%`, what: "profit margin" },
};
const SWOT_EXT = {
  market: { upGood: true, val: (aI, sI) => [(20 + (aI % 71)) * 100000, sI * 100000], show: money, text: (a, b) => `total sales in its market went from ${a} last year to ${b} this year`, now: (b) => `total sales in its market are now ${b} a year` },
  material: { upGood: false, val: (aI, sI) => [200 + (aI % 701), sI * 10], show: (v) => `${money(v)} a tonne`, text: (a, b) => `the price of the main material it buys went from ${a} to ${b}`, now: (b) => `the main material it buys now costs ${b}` },
  rivals: { upGood: false, val: (aI, sI) => [3 + (aI % 7), 1 + (sI % 3)], show: fmt, text: (a, b) => `the number of rival shops in its town went from ${a} to ${b}`, now: (b) => `there are now ${b} rival shops in its town` },
  rate: { upGood: false, val: (aI, sI) => [3 + (aI % 7), 1 + (sI % 3)], show: (v) => `${v}%`, text: (a, b) => `the interest rate on its loans went from ${a} to ${b}`, now: (b) => `the interest rate on its loans is now ${b}` },
  footfall: { upGood: true, val: (aI, sI) => [(20 + (aI % 71)) * 100, sI * 200], show: fmt, text: (a, b) => `visitors to the shopping street it trades on went from ${a} to ${b} a week`, now: (b) => `the shopping street it trades on now gets ${b} visitors a week` },
};
// The SWOT box of one stated factor (verify uses this too): NEI when the needed figure is absent.
function swotFigLabel(x) {
  if (SWOT_INT[x.key]) {
    const m = SWOT_INT[x.key];
    if (x.r === null) return NEI;
    const pct = (x.num / x.den) * 100;
    if (pct === x.r) return null;
    return (m.lower ? pct < x.r : pct > x.r) ? "Strength" : "Weakness";
  }
  const m = SWOT_EXT[x.key];
  if (!m) return null;
  if (x.a === null) return NEI;
  if (x.a === x.b) return null;
  return (x.b > x.a) === m.upGood ? "Opportunity" : "Threat";
}

function swotFig(firm, rng) {
  const esc = escapeDraw(rng);
  const mR = rng.next();
  const missIdx = rng.int(0, 1);
  const keys = rng.shuffle([...Object.keys(SWOT_INT), ...Object.keys(SWOT_EXT)]).slice(0, 2);
  const missing = mR < MISS_RATE;
  const nca = !missing && esc.nca < NCA_RATE;
  const facs = keys.map((key, i) => {
    const aI = rng.int(0, 1000), sI = rng.int(1, 9), up = rng.next() < 0.5, dI = rng.int(0, DENS.length - 1);
    const drop = missing && i === missIdx;
    if (SWOT_INT[key]) {
      const m = SWOT_INT[key];
      const f = m.lo + (aI % (m.hi - m.lo + 1));
      const delta = 2 + (sI % 6);
      // `up` = the firm is better than its rivals.
      let r = m.lower === up ? f + delta : f - delta;
      if (r < 1 || r > 99) r = m.lower === up ? f - delta : f + delta;
      const den = m.money ? DENS[dI] * 100 : DENS[dI];
      return { key, num: (den * f) / 100, den, r: drop ? null : r };
    }
    const m = SWOT_EXT[key];
    const [a, st] = m.val(aI, sI);
    const b = up ? a + st : a - st;
    return { key, a: drop ? null : a, b };
  });
  const truth = facs.map(swotFigLabel);
  const sayOf = (x) => {
    if (SWOT_INT[x.key]) { const m = SWOT_INT[x.key]; return `${cap(m.text(x.num, x.den))}${x.r === null ? "" : `; ${m.rival(x.r)}`}.`; }
    const m = SWOT_EXT[x.key];
    return `${cap(x.a === null ? m.now(m.show(x.b)) : m.text(m.show(x.a), m.show(x.b)))}.`;
  };
  const stepOf = (x, i) => {
    const lab = truth[i];
    if (SWOT_INT[x.key]) {
      const m = SWOT_INT[x.key];
      const pct = `${fmtGroup((x.num / x.den) * 100, 0, 1)}%`;
      if (x.r === null) return `Factor ${i + 1}: ${m.what} = ${pct}, but the rivals' average isn't given, so it can't be placed.`;
      return `Factor ${i + 1}: ${m.what} = ${fmt(x.num)} ÷ ${fmt(x.den)} = ${pct} against the rivals' ${x.r}%; ${m.lower ? "lower" : "higher"} is better, so it is internal and ${lab === "Strength" ? "helpful" : "harmful"}: **${lab}**.`;
    }
    const m = SWOT_EXT[x.key];
    if (x.a === null) return `Factor ${i + 1}: only the new figure is given, so whether it rose or fell is unknown.`;
    return `Factor ${i + 1}: outside the firm, and it ${x.b > x.a ? "rose" : "fell"} (${m.show(x.a)} → ${m.show(x.b)}), which ${lab === "Opportunity" ? "helps" : "harms"} ${firm}: **${lab}**.`;
  };
  const need = facs.map((x) => (SWOT_INT[x.key] ? "the rivals' average" : "the earlier figure"));
  const given = facs.map((x) => (SWOT_INT[x.key] ? `rivals' average ${x.r}%` : `${SWOT_EXT[x.key].show(x.a)} → ${SWOT_EXT[x.key].show(x.b)}`));
  const escs = escapeSet(esc, missing, nca);
  const decoy = escs.find((e) => (e === NEI && !missing) || (e === NCA && !nca)) || null;
  const q = segEsc(rng, "hard",
    `${firm} is writing a SWOT analysis.\n\n1. ${sayOf(facs[0])}\n2. ${sayOf(facs[1])}\n\nFor this exercise, a figure about ${firm} itself is a Strength if it is better than the rivals' average and a Weakness if it is worse; a change outside the firm is an Opportunity if it helps ${firm} and a Threat if it harms it. Where does each factor belong? Place a factor only if its figures decide it.`,
    ["Factor 1", "Factor 2"], truth, [SWOT, SWOT], nca, decoy, need, given,
    {
      hints: ["For a figure about the firm, work out its percentage and compare it with the rivals' average; decide whether higher or lower is better.", "For a change outside the firm, see whether it rose or fell and whether that helps or harms. Check every figure is given."],
      params: { kind: "swotFig", facs },
    });
  q.explanation = `1. ${stepOf(facs[0], 0)}\n2. ${stepOf(facs[1], 1)}\n3. ${escRowStep(q.answer, truth, q.choices, cap(need[missIdx]), "")}`;
  return q;
}

// ---------------------------------------------------------------------------------------------
// PESTLE

const PESTLE = ["Political", "Economic", "Social", "Technological", "Legal", "Environmental"];
const PESTLE_BANK = {
  Political: ["a change of government after an election", "political unrest in a supplier's country", "a government decision to spend more on public transport", "a new government that is friendlier to business", "tension between two governments over trade", "the government's plan to sell the state postal service"],
  Economic: ["a rise in interest rates", "a recession that cuts consumer spending", "a fall in the exchange rate", "rising inflation", "falling unemployment", "higher fuel prices"],
  Social: ["an ageing population", "a growing trend towards healthy eating", "more people working from home", "changing fashions among teenagers", "growing interest in ethical products", "more people living alone"],
  Technological: ["faster mobile internet", "robots that automate packing", "the spread of contactless payments", "cheaper 3D printing", "AI tools that answer customer emails", "shopping apps on smartphones"],
  Legal: ["a new consumer protection law", "stricter data protection rules", "a law banning junk-food adverts aimed at children", "new health and safety regulations", "a new law on employment contracts", "a legal ban on single-use plastic bags"],
  Environmental: ["more frequent floods", "hotter, drier summers", "water shortages", "rising sea levels", "scarcer raw materials such as timber", "storms that damage crops"],
};
// Hard only: factors that could sit in two boxes, settled by the tie-break rules stated in the prompt.
const PESTLE_AMBIG = {
  Economic: [["the government raises the tax on fuel", 1], ["the government cuts the tax rate on company profits", 1]],
  Legal: [["a new law that caps the interest on loans", 2], ["a new law that forces firms to cut their carbon emissions", 2]],
  Political: [["the government decides to cut funding for local libraries", 3], ["the government decides to back a rival country's bid to host an event", 3]],
  Environmental: [["crop prices jump after a drought", 4], ["a flood closes the main road to a firm's factory", 4]],
};
// Fully stated versions of the PESTLE_MISSING factors, so the wording never gives a case away.
PESTLE_AMBIG.Political.push(["the government closes the main road to a firm's factory for three months of roadworks", 3]);
PESTLE_AMBIG.Legal.push(["a new law adds a tariff that raises the cost of imported parts by 8%", 2], ["a new law makes town-centre shops close by 10 pm", 2]);
const PESTLE_TIES = [
  "A change to a tax rate counts as Economic.",
  "A new law counts as Legal, even if it affects prices or the environment.",
  "A government decision that is not a law counts as Political.",
  "An event caused by weather or climate counts as Environmental, even if it changes prices or transport.",
];
const PESTLE_AMBIG_ALL = {};
for (const c of PESTLE) PESTLE_AMBIG_ALL[c] = [...PESTLE_BANK[c], ...((PESTLE_AMBIG[c] || []).map((x) => x[0]))];
const tieOf = (f) => { for (const c of Object.keys(PESTLE_AMBIG)) for (const [t, k] of PESTLE_AMBIG[c]) if (t === f) return k; return 0; };
const PESTLE_WHY = {
  Political: "It comes from government decisions or political stability.",
  Economic: "It is about the wider economy: interest rates, prices, growth, jobs or exchange rates.",
  Social: "It is about people's lifestyles, attitudes and population.",
  Technological: "It is about new technology.",
  Legal: "It is a law or regulation that firms must obey.",
  Environmental: "It is about the natural environment, weather and climate.",
};
const PESTLE_HINTS = [
  "Political = government decisions and stability; Economic = the wider economy; Social = people and lifestyles; Technological = new technology; Legal = laws and regulations; Environmental = nature, weather and climate.",
  "If it is already a law, it is Legal; if it is a government choice that isn't a law, it is Political.",
];
// Expert: the same external change helps some firms and hurts others.
const PESTLE_CASES = [
  { f: "A new law bans single-use plastic cutlery", cat: "Legal", good: ["a maker of wooden cutlery", "a maker of reusable steel cutlery"], bad: ["a maker of plastic cutlery", "a factory that moulds plastic forks"] },
  { f: "Interest rates rise sharply", cat: "Economic", good: ["a firm with large cash savings earning interest", "a debt-free firm with money on deposit"], bad: ["a firm with a large variable-rate loan", "a builder that relies on cheap borrowing"] },
  { f: "Far more people now work from home", cat: "Social", good: ["a maker of home-office desks", "a video-call software firm"], bad: ["a city-centre sandwich bar that serves office workers", "a commuter bus company"] },
  { f: "Fast mobile internet reaches rural areas", cat: "Technological", good: ["a video-streaming service", "an online-only bank"], bad: ["a DVD rental shop in a rural town", "a village internet café"] },
  { f: "Summers become hotter and drier", cat: "Environmental", good: ["an ice-cream maker", "a seller of electric fans"], bad: ["a farm growing water-hungry crops", "a ski resort"] },
  { f: "The home currency falls sharply against other currencies", cat: "Economic", good: ["a firm that exports most of its goods", "a hotel that attracts many foreign tourists"], bad: ["a shop that imports all of its stock", "a firm that buys its fuel from abroad"] },
  { f: "The population is ageing", cat: "Social", good: ["a maker of mobility scooters", "a care-home operator"], bad: ["a maker of baby clothes", "a nightclub aimed at under-25s"] },
  { f: "The government decides to spend far more on new railways", cat: "Political", good: ["a firm that builds railway track", "a maker of train carriages"], bad: ["a long-distance coach company", "a domestic airline"] },
  { f: "Cheap driverless delivery robots go on sale", cat: "Technological", good: ["an online grocery firm", "a takeaway delivery app"], bad: ["an agency that supplies delivery drivers", "a courier firm with 500 van drivers"] },
  { f: "Coastal floods become much more frequent", cat: "Environmental", good: ["a firm that builds flood barriers", "a maker of water pumps"], bad: ["a hotel on a low-lying beach", "a seaside caravan park"] },
  { f: "A new law limits how much data apps may collect", cat: "Legal", good: ["a privacy software firm", "a data-protection consultancy"], bad: ["an app maker that sells users' data to advertisers", "a firm that sells personal data lists"] },
  { f: "A new government ends grants for home solar panels", cat: "Political", good: ["a gas boiler installer", "an oil heating supplier"], bad: ["a solar panel installer", "a maker of rooftop solar panels"] },
];

function genPestle(diff, rng) {
  checkDifficulty(diff, ["easy", "medium", "hard", "expert"]);
  const firm = rng.pick(FIRMS);
  if ((diff === "hard" || diff === "expert") && rng.next() < 0.75) return diff === "hard" ? pestleTie(firm, rng) : pestleNum(rng);
  if (diff === "expert") {
    const c = rng.pick(PESTLE_CASES);
    const order = rng.next() < 0.5;
    const good = rng.pick(c.good), bad = rng.pick(c.bad);
    const f1 = order ? good : bad, f2 = order ? bad : good;
    const OT = ["Opportunity", "Threat", "Strength", "Weakness"];
    const ans = [c.cat, order ? "Opportunity" : "Threat", order ? "Threat" : "Opportunity"];
    const prefer = [[c.cat, ans[2], ans[1]]];
    return segQ(rng, diff,
      `${c.f}.\n\n- **Firm 1** is ${f1}.\n- **Firm 2** is ${f2}.\n\nWhich PESTLE factor is this, and in each firm's SWOT analysis is it a strength, weakness, opportunity or threat?`,
      ["PESTLE factor", "For Firm 1", "For Firm 2"], ans, [PESTLE, OT, OT], prefer, null,
      {
        explanation: `1. PESTLE column: ${PESTLE_WHY[c.cat]} So it is **${c.cat}**.\n2. It is outside both firms' control, so in SWOT it can only be an opportunity or a threat, never a strength or weakness.\n3. It helps ${order ? f1 : f2}, so it is an **opportunity** for Firm ${order ? 1 : 2}.\n4. It harms ${order ? f2 : f1}, so it is a **threat** for Firm ${order ? 2 : 1}.\n5. A row that gives both firms the same result, or a strength or weakness, fails.`,
        hints: [PESTLE_HINTS[0], "A PESTLE factor is external, so in a SWOT it becomes an opportunity or a threat. Which one depends on whether it helps or harms that particular firm."],
        params: { kind: "pestleExpert", f: c.f, f1, f2 },
        plaus: ([, a, b]) => (a === "Opportunity" && b === "Threat") || (a === "Threat" && b === "Opportunity"), // an external change helps one firm and harms the other
      });
  }
  const n = diff === "easy" ? 1 : diff === "medium" ? 2 : 3;
  const cats = rng.shuffle(PESTLE.slice()).slice(0, n);
  const facs = cats.map((c) => rng.pick(diff === "hard" ? PESTLE_AMBIG_ALL[c] : PESTLE_BANK[c]));
  const explanation = facs.map((f, i) => `${i + 1}. ${cap(f)}: **${cats[i]}**. ${tieOf(f) ? `Tie-break: ${PESTLE_TIES[tieOf(f) - 1]}` : PESTLE_WHY[cats[i]]}`).join("\n");
  if (diff === "easy") {
    return plain(`${firm} is carrying out a PESTLE analysis. Which category does this factor belong to? **${cap(facs[0])}**`, cats[0], plainChoices(rng, cats[0], PESTLE),
      { explanation, hints: PESTLE_HINTS, params: { kind: "pestle", facs } });
  }
  const list = facs.map((f, i) => `${i + 1}. ${cap(f)}`).join("\n");
  if (diff === "medium") {
    // About 1 in 4 swaps one factor for one whose cause isn't stated (the cause decides its box).
    const esc = escapeDraw(rng);
    const mR = rng.next();
    const missIdx = rng.int(0, 1);
    const mi = rng.pick(PESTLE_MISSING);
    const missing = mR < MISS_RATE;
    const nca = !missing && esc.nca < NCA_RATE;
    const f2 = facs.map((f, i) => (missing && i === missIdx ? mi.f : f));
    const truth = cats.map((c, i) => (missing && i === missIdx ? NEI : c));
    const escs = escapeSet(esc, missing, nca, diff);
    const decoy = !missing && !nca && escs.length ? escs[0] : null;
    const q = segEsc(rng, diff,
      `${firm} is carrying out a PESTLE analysis. Which category does each factor belong to?\n\n${f2.map((f, i) => `${i + 1}. ${cap(f)}`).join("\n")}\n\nClassify each factor by what caused it, and only if the facts given decide it.`,
      ["Factor 1", "Factor 2"], truth, [PESTLE, PESTLE], nca, decoy,
      f2.map(() => "what caused it"), f2.map((f, i) => `it is ${truth[i] === NEI ? "unclear" : truth[i]}`),
      { hints: [...PESTLE_HINTS, "If a factor doesn't say what caused it and the cause decides the box, it can't be placed."], params: { kind: "pestleMed", facs: f2 }, valid: (row) => !row.includes(NEI) });
    const lines = f2.map((f, i) => (truth[i] === NEI ? `${cap(f)}: the cause isn't given; ${mi.why}.` : `${cap(f)}: **${truth[i]}**. ${PESTLE_WHY[truth[i]]}`));
    q.explanation = `${lines.map((l, i) => `${i + 1}. ${l}`).join("\n")}\n3. ${escRowStep(q.answer, truth, q.choices, "What caused it", "")}`;
    return q;
  }
  const ties = diff === "hard" ? `\n\nTie-breaks: ${PESTLE_TIES.join(" ")}` : "";
  return segQ(rng, diff, `${firm} is carrying out a PESTLE analysis. Which category does each factor belong to?\n\n${list}${ties}`,
    facs.map((_, i) => `Factor ${i + 1}`), cats, facs.map(() => PESTLE), [], null,
    { explanation, hints: PESTLE_HINTS, params: { kind: "pestle", facs } });
}

// Factors whose cause is left out; the cause decides between two boxes (tie-breaks).
const PESTLE_MISSING = [
  { f: "a road to the firm's factory closes for three months", could: ["Environmental", "Political"], why: "a flood would make it Environmental, a government decision Political" },
  { f: "crop prices jump by 20%", could: ["Environmental", "Economic"], why: "a drought would make it Environmental, a market price change Economic" },
  { f: "shops in the town centre must soon close by 10 pm", could: ["Legal", "Political"], why: "a new law would make it Legal, a council decision that isn't a law Political" },
  { f: "the cost of the firm's imported parts rises by 8%", could: ["Legal", "Economic"], why: "a new tariff law would make it Legal, a fall in the exchange rate Economic" },
];
const pestleTruth = (f) => (PESTLE_MISSING.some((x) => x.f === f) ? NEI : groupOf(PESTLE_AMBIG_ALL, f));

// Hard: three factors, each its own choice part (all six categories as options), with the tie-breaks
// stated. One factor may leave out its cause.
function pestleTie(firm, rng) {
  const esc = escapeDraw(rng);
  const mR = rng.next();
  const missIdx = rng.int(0, 2), ncaIdx = rng.int(0, 2);
  const cats = rng.shuffle(PESTLE.slice()).slice(0, 3);
  const picked = cats.map((c) => rng.pick(PESTLE_AMBIG_ALL[c]));
  const mi = rng.pick(PESTLE_MISSING);
  const missing = mR < MISS_RATE;
  const nca = !missing && esc.nca < NCA_RATE;
  const facs = picked.map((f, i) => (missing && i === missIdx ? mi.f : f));
  const truth = facs.map(pestleTruth);
  const escs = escapeSet(esc, missing, nca);
  const parts = facs.map((f, i) => {
    const here = nca && i === ncaIdx;
    const choices = labelChoices(rng, truth[i], PESTLE, 6, escs, here, truth[i] === NEI ? mi.could : []);
    const ans = here ? NCA : truth[i];
    const choiceWhy = escWhy(choices, ans, truth[i], {
      label: (c) => `Not ${c}: ${tieOf(f) ? `the tie-break says ${PESTLE_TIES[tieOf(f) - 1].replace(/\.$/, "")}` : PESTLE_WHY[truth[i]]}.`,
      guess: (c) => (mi.could.includes(c) ? `Guessed ${c}, but the cause isn't given: ${mi.why}.` : `${c} doesn't fit this factor whatever its cause.`),
      nei: `Every fact needed is given: it is ${truth[i]}.`,
      nca: truth[i] === NEI ? `The cause isn't given, so the facts don't decide the box.` : `${truth[i]} is in the list and fits.`,
    });
    return { id: `f${i + 1}`, label: `Factor ${i + 1}`, ask: `Factor ${i + 1}`, answerType: "choice", answer: ans, choices, choiceWhy, hint: "Check whether a tie-break applies, and whether the cause it needs is stated." };
  });
  const lines = facs.map((f, i) => (truth[i] === NEI
    ? `${cap(f)}: the cause isn't given; ${mi.why}, so **${NEI}**.`
    : `${cap(f)}: **${truth[i]}**. ${tieOf(f) ? `Tie-break: ${PESTLE_TIES[tieOf(f) - 1]}` : PESTLE_WHY[truth[i]]}${nca && i === ncaIdx ? ` It isn't among the options, so **${NCA}**.` : ""}`));
  const shown = ESCAPES.filter((e) => escs.includes(e));
  const wrongEsc = shown.filter((e) => (e === NEI ? !missing : !nca));
  lines.push(wrongEsc.length ? `"${wrongEsc.join('" and "')}" ${wrongEsc.length > 1 ? "are" : "is"} wrong wherever the facts decide the category and it is listed.` : "Each factor's category is decided by its facts and the tie-breaks.");
  return {
    prompt: `${firm} is carrying out a PESTLE analysis. Which category does each factor belong to?\n\n${facs.map((f, i) => `${i + 1}. ${cap(f)}`).join("\n")}\n\nTie-breaks: ${PESTLE_TIES.join(" ")} Classify a factor only if the facts given decide its category.`,
    answerType: "multi",
    parts,
    explanation: lines.map((l, i) => `${i + 1}. ${l}`).join("\n"),
    hints: [PESTLE_HINTS[0], "Some factors fit two boxes: the tie-breaks settle them, but only if the cause they need is stated."],
    params: { kind: "pestleTie", facs, esc: "parts" },
  };
}

// Expert: one outside change, and its net effect on two firms from stated figures. Each case moves
// one line of business up by p% and another down by q%; net = x × p% − y × q%.
const NUM_CASES = [
  { cat: "Economic", f: (p) => `Interest rates rise by ${p / 5} percentage point${p === 5 ? "" : "s"}`, rule: (p) => `the interest a firm earns on cash on deposit and pays on variable-rate loans each rise by ${p / 5}% of the amount a year`, eq: true, rate: true, has: (x, y) => `has ${money(x)} of cash on deposit and ${money(y)} of variable-rate loans`, miss: (x) => `has ${money(x)} of cash on deposit and also has some variable-rate loans`, A: "cash on deposit", B: "variable-rate loans" },
  { cat: "Economic", f: (p) => `The home currency falls by ${p}% against other currencies`, rule: (p) => `the home-currency value of a firm's exports and the cost of its imports each rise by ${p}%`, eq: true, has: (x, y) => `exports ${money(x)} of goods a year and imports ${money(y)} of materials a year`, miss: (x) => `exports ${money(x)} of goods a year and also imports materials`, A: "exports", B: "imports" },
  { cat: "Social", f: () => "Far more people now work from home", rule: (p, q) => `sales of home-office goods rise by ${p}% and sales to city-centre office workers fall by ${q}%`, has: (x, y) => `sells ${money(x)} of home-office goods and ${money(y)} to city-centre office workers a year`, miss: (x) => `sells ${money(x)} of home-office goods a year and also sells to city-centre office workers`, A: "home-office goods", B: "city-centre sales" },
  { cat: "Environmental", f: () => "Summers become hotter and drier", rule: (p, q) => `sales of cold drinks rise by ${p}% and sales of hot food fall by ${q}%`, has: (x, y) => `sells ${money(x)} of cold drinks and ${money(y)} of hot food a year`, miss: (x) => `sells ${money(x)} of cold drinks a year and also sells hot food`, A: "cold drinks", B: "hot food" },
  { cat: "Social", f: () => "The population is ageing", rule: (p, q) => `sales of products for over-65s rise by ${p}% and sales of products for under-25s fall by ${q}%`, has: (x, y) => `sells ${money(x)} of products for over-65s and ${money(y)} for under-25s a year`, miss: (x) => `sells ${money(x)} of products for over-65s a year and also sells to under-25s`, A: "over-65s", B: "under-25s" },
  { cat: "Legal", f: () => "A new law bans single-use plastic cutlery", rule: (p) => `sales of reusable cutlery rise by ${p}% and sales of plastic cutlery stop`, q100: true, has: (x, y) => `sells ${money(x)} of reusable cutlery and ${money(y)} of plastic cutlery a year`, miss: (x) => `sells ${money(x)} of reusable cutlery a year and also sells plastic cutlery`, A: "reusable cutlery", B: "plastic cutlery" },
  { cat: "Political", f: () => "The government decides to spend far more on new railways", rule: (p, q) => `railway contract work rises by ${p}% and coach-travel sales fall by ${q}%`, has: (x, y) => `earns ${money(x)} a year from railway contracts and ${money(y)} from coach travel`, miss: (x) => `earns ${money(x)} a year from railway contracts and also runs coach trips`, A: "railway contracts", B: "coach travel" },
  { cat: "Technological", f: () => "Fast mobile internet reaches rural areas", rule: (p, q) => `online sales rise by ${p}% and sales in rural shops fall by ${q}%`, has: (x, y) => `sells ${money(x)} online and ${money(y)} through its rural shops a year`, miss: (x) => `sells ${money(x)} online a year and also has rural shops`, A: "online sales", B: "rural shop sales" },
];
const caseQ = (c, p, q0) => (c.eq ? p : c.q100 ? 100 : q0);
const caseP = (c, p) => (c.rate ? p / 5 : p);
const netOf = (c, p, q0, x, y) => (x * caseP(c, p) - y * (c.rate ? p / 5 : caseQ(c, p, q0))) / 100;

function pestleNum(rng) {
  const esc = escapeDraw(rng);
  const mR = rng.next();
  const missIdx = rng.int(0, 1);
  const ci = rng.int(0, NUM_CASES.length - 1);
  const c = NUM_CASES[ci];
  const p = rng.pick([5, 10, 15, 20, 25]), q0 = rng.pick([5, 10, 15, 20, 25]);
  const firms = [0, 1].map(() => {
    let x, y;
    do { x = rng.int(1, 60) * 1000; y = rng.int(1, 60) * 1000; } while (Math.abs(netOf(c, p, q0, x, y)) < (c.rate ? 100 : 1000));
    return { x, y };
  });
  const missing = mR < MISS_RATE;
  const nca = !missing && esc.nca < NCA_RATE;
  firms.forEach((fm, i) => { if (missing && i === missIdx) fm.y = null; });
  const truth = firms.map((fm) => (fm.y === null ? NEI : netOf(c, p, q0, fm.x, fm.y) > 0 ? "Opportunity" : "Threat"));
  const OT = ["Opportunity", "Threat", "Strength", "Weakness"];
  const escs = escapeSet(esc, missing, nca);
  const decoy = escs.find((e) => (e === NEI && !missing) || (e === NCA && !nca)) || null;
  const P = caseP(c, p), Qv = c.rate ? p / 5 : caseQ(c, p, q0);
  const seg = segEsc(rng, "expert", "", ["Firm 1", "Firm 2"], truth, [OT, OT], nca, decoy,
    firms.map(() => `its ${c.B} figure`), firms.map((fm) => (fm.y === null ? "" : `net ${money(netOf(c, p, q0, fm.x, fm.y))}`)),
    { params: {}, plaus: ([a, b]) => !["Strength", "Weakness"].includes(a) && !["Strength", "Weakness"].includes(b) });
  const catChoices = rng.shuffle(PESTLE.slice());
  const step = (fm, i) => (fm.y === null
    ? `Firm ${i + 1}: its ${c.B} figure isn't given, so the net effect can't be worked out.`
    : `Firm ${i + 1}: ${money(fm.x)} × ${P}% − ${money(fm.y)} × ${Qv}% = ${money(netOf(c, p, q0, fm.x, fm.y))}, so ${netOf(c, p, q0, fm.x, fm.y) > 0 ? "a gain: **Opportunity**" : "a loss: **Threat**"}.`);
  return {
    prompt: `${c.f(p)}. For this exercise, ${c.rule(p, q0)}.\n\n- **Firm 1** ${firms[0].y === null ? c.miss(firms[0].x) : c.has(firms[0].x, firms[0].y)}.\n- **Firm 2** ${firms[1].y === null ? c.miss(firms[1].x) : c.has(firms[1].x, firms[1].y)}.\n\nIn each firm's SWOT analysis the change is an opportunity if the firm gains overall and a threat if it loses overall. Which PESTLE factor is it, and where does it go in each firm's SWOT? Place a firm only if its figures decide it.`,
    answerType: "multi",
    parts: [
      { id: "factor", label: "PESTLE", ask: "PESTLE factor", answerType: "choice", answer: c.cat, choices: catChoices, choiceWhy: Object.fromEntries(catChoices.filter((k) => k !== c.cat).map((k) => [k, `${PESTLE_WHY[c.cat]} So it is ${c.cat}, not ${k}.`])), hint: PESTLE_HINTS[0] },
      { id: "swot", label: "SWOT", ask: "For Firm 1 | For Firm 2", answerType: "choice", choiceCols: seg.choiceCols, choices: seg.choices, answer: seg.answer, choiceWhy: seg.choiceWhy, hint: "A PESTLE factor is outside the firm, so it is an opportunity or a threat. Work out each firm's net gain or loss, if its figures are all given." },
    ],
    explanation: `1. ${PESTLE_WHY[c.cat]} So it is **${c.cat}**; being outside both firms, it can only be an opportunity or a threat.\n2. ${step(firms[0], 0)}\n3. ${step(firms[1], 1)}\n4. ${escRowStep(seg.answer, truth, seg.choices, `One firm's ${c.B} figure`, "")}`,
    hints: [PESTLE_HINTS[0], "Net effect = (first line × its % rise) − (second line × its % fall)."],
    given: firms.flatMap((fm, i) => [{ label: `_x${i + 1}`, value: fm.x }, ...(fm.y === null ? [] : [{ label: `_y${i + 1}`, value: fm.y }])]),
    params: { kind: "pestleNum", ci, p, q0, firms, esc: "parts" },
  };
}

// ---------------------------------------------------------------------------------------------
// Entry point

export function generate({ subtopic, difficulty, rng }) {
  switch (subtopic) {
    case "ownership": return genOwnership(difficulty, rng);
    case "stakeholders": return genStakeholders(difficulty, rng);
    case "objectives": return genObjectives(difficulty, rng);
    case "swot": return genSwot(difficulty, rng);
    case "pestle": return genPestle(difficulty, rng);
    default: throw new Error(`Unknown subtopic: ${subtopic}`);
  }
}

// ---------------------------------------------------------------------------------------------
// Verify: recompute the expected answer from the stated facts, then check the question's shape.

// Recomputed SMART verdicts of the objectives offered (Medium pick). g null: last year's growth left out.
function smartPickTruth(p, choices) {
  const facts = [];
  for (const c of choices) {
    if (ESCAPES.includes(c)) continue;
    const hits = p.opts.filter((o) => fill(o.t, { m: p.m, n: o.n }) === c);
    if (hits.length !== 1) return null;
    const o = hits[0];
    const f = smartFacts(o.t, o.n, p.g ?? 1);
    if (!f || (p.g !== null && o.n === 2 * p.g)) return null;
    facts.push({ c, M: f.M, T: f.T, A: p.g === null ? null : o.n <= 2 * p.g });
  }
  const open = facts.filter((f) => f.M && f.T);
  if (p.g === null) return open.length ? NEI : null;
  const ok = open.filter((f) => f.A);
  return ok.length === 1 ? ok[0].c : ok.length === 0 ? "(none)" : null;
}
function swotPickTruth(p, choices) {
  const labs = choices.filter((c) => !ESCAPES.includes(c));
  if (new Set(labs).size !== labs.length) return null;
  const lc = (f) => f.charAt(0).toLowerCase() + f.slice(1);
  if (p.vague) {
    const v = VAGUE_SWOT.find((x) => cap(x.f) === p.vague);
    if (!v || !v.could.includes(p.cat) || !labs.includes(p.vague)) return null;
    return labs.every((f) => f === p.vague || (groupOf(SWOT_BANK, lc(f)) && groupOf(SWOT_BANK, lc(f)) !== p.cat)) ? NEI : null;
  }
  const g = labs.map((f) => groupOf(SWOT_BANK, lc(f)));
  if (g.includes(null)) return null;
  const hits = labs.filter((_, i) => g[i] === p.cat);
  return hits.length === 1 ? hits[0] : hits.length === 0 ? "(none)" : null;
}
const formsFitting = (holders, owners, shares) => FORMS.filter((f) => {
  const x = FORM_FACTS[f];
  if (holders === "one") return owners === 1 && x.owners === 1;
  if (holders === "partners") return owners >= 2 && x.owners === 2 && x.shares === "none";
  return x.owners === "shareholders" && (shares === null || x.shares === shares);
});

function expected(p) {
  switch (p.kind) {
    case "ownMed2": {
      const hits = FORMS.filter((f) => FORM_NEEDS[f].includes(p.need));
      if (hits.length === 1 && !OWN_MISSING_NEEDS.includes(p.need)) return [hits[0], FORM_FACTS[hits[0]].limited ? "Limited" : "Unlimited"];
      return hits.length === 0 && OWN_MISSING_NEEDS.includes(p.need) ? [NEI, "Limited"] : null;
    }
    case "ownCase": {
      const fits = formsFitting(p.holders, p.owners, p.shares);
      if (!fits.length) return null;
      const form = fits.length === 1 ? fits[0] : NEI;
      const unpaid = p.D - p.A;
      let pay;
      if (fits.every((f) => FORM_FACTS[f].limited)) pay = 0;
      else if (fits.length === 1) pay = FORM_FACTS[form].owners === 1 ? unpaid : unpaid / p.owners;
      else return null;
      return { form, pay };
    }
    case "stkGrid": {
      if (p.b === null && p.c === null) return null;
      if (p.b === null || p.c === null) return NEI;
      const i = (p.a / p.b) * 100, w = (p.a / p.c) * 100;
      if (i === p.T || w === p.P) return null;
      return gridBox(w >= p.P, i >= p.T);
    }
    case "smartHard2": {
      const target = p.R + (p.R * p.n) / 100;
      if (p.X === target) return null;
      if (p.Q === null) return { target, verdict: NEI };
      const g = ((p.R - p.Q) / p.Q) * 100;
      if (p.n === 2 * g) return null;
      return { target, verdict: VERDICTS[(p.n <= 2 * g ? 0 : 2) + (p.X > target ? 0 : 1)] };
    }
    case "swotFig": {
      const t = p.facs.map(swotFigLabel);
      return t.includes(null) || t.filter((x) => x === NEI).length > 1 ? null : t;
    }
    case "pestleMed": {
      const t = p.facs.map(pestleTruth);
      return t.includes(null) ? null : t;
    }
    case "pestleTie": {
      const t = p.facs.map(pestleTruth);
      if (t.includes(null)) return null;
      return { f1: t[0], f2: t[1], f3: t[2] };
    }
    case "pestleNum": {
      const c = NUM_CASES[p.ci];
      if (!c || !PESTLE.includes(c.cat)) return null;
      const t = p.firms.map((fm) => {
        if (fm.y === null) return NEI;
        const net = netOf(c, p.p, p.q0, fm.x, fm.y);
        return net > 0 ? "Opportunity" : net < 0 ? "Threat" : null;
      });
      return t.includes(null) ? null : { factor: c.cat, swot: t };
    }
    case "ownEasy": return groupOf(FORM_DESC, p.desc);
    case "ownMed": {
      const hits = FORMS.filter((f) => FORM_NEEDS[f].includes(p.need));
      return hits.length === 1 ? rowOf(FORM_FACTS[hits[0]]) : null;
    }
    case "split": {
      // Cross-check: the shares of all partners add back up to the profit.
      const sum = p.ratio.reduce((a, b) => a + b, 0);
      const shares = p.ratio.map((r) => (p.P * r) / sum);
      if (Math.abs(shares.reduce((a, b) => a + b, 0) - p.P) > 1e-6) return null;
      return shares[p.who];
    }
    case "dps": return (p.X / p.N) * (p.d / 100);
    case "liab": return FORM_FACTS[p.form]?.limited ? 0 : Math.max(0, p.D - p.A);
    case "ownExpert": {
      // Pick the forms whose facts meet the needs: several owners, liability, public shares (unless left out).
      const fits = FORMS.filter((f) => {
        const x = FORM_FACTS[f];
        if (x.owners === 1 || x.limited !== p.limited) return false;
        if (!p.limited) return x.shares === "none";
        return p.missing || (x.shares === "public") === p.pub;
      });
      if (!fits.length || (fits.length > 1 && !p.missing)) return null;
      const c = p.calc;
      let calc;
      if (!p.limited) calc = (c.P * c.ratio[c.who]) / c.ratio.reduce((a, b) => a + b, 0);
      else if (c.held !== undefined) calc = (c.Dv / c.N) * c.held;
      else calc = (c.X / c.N) * (c.d / 100);
      const pay = fits.every((f) => FORM_FACTS[f].limited) ? 0 : p.S / 3;
      return { form: fits.length === 1 ? fits[0] : NEI, calc, pay };
    }
    case "stkInterest": return INTEREST[p.g] ?? null;
    case "stkWhich": return (p.inside ? INTERNAL : EXTERNAL).includes(p.ans) && !(p.inside ? EXTERNAL : INTERNAL).includes(p.ans) ? p.ans : null;
    case "stkSide": {
      if (VAGUE_CONFLICTS.some((c) => c.d === p.d)) return CONFLICTS.some((c) => c.d === p.d) ? null : NEI;
      const hits = CONFLICTS.filter((c) => c.d === p.d);
      if (hits.length !== 1 || hits[0].gain === hits[0].lose) return null;
      return p.side === "gain" ? hits[0].gain : p.side === "lose" ? hits[0].lose : null;
    }
    case "stkConflict": {
      const hits = CONFLICTS.filter((c) => c.d === p.d);
      if (hits.length !== 1 || hits[0].gain === hits[0].lose || !GROUPS.includes(hits[0].gain) || !GROUPS.includes(hits[0].lose)) return null;
      return [hits[0].gain, hits[0].lose];
    }
    case "smartPick": {
      const hits = p.opts.filter((o) => { const f = smartFacts(o.t, o.n, p.g); return f && f.M && f.T && f.A === true && o.n !== 2 * p.g; });
      return hits.length === 1 ? fill(hits[0].t, { m: p.m, n: hits[0].n }) : null;
    }
    case "smartEasy":
    case "smartMed": {
      const f = smartFacts(p.t, p.n, p.g);
      if (!f || p.n === 2 * p.g) return null;
      if (p.kind === "smartMed") return [f.M ? "Yes" : "No", f.A === null ? "Can't tell" : f.A ? "Yes" : "No", f.T ? "Yes" : "No"];
      if (!f.M && !f.T) return null; // fails two criteria: no single answer
      if (!f.M) return "Measurable";
      if (!f.T) return f.A ? "Time-bound" : null;
      return f.A ? "None: it is SMART" : "Achievable";
    }
    case "smartHard": {
      const target = p.R + (p.R * p.n) / 100;
      if (p.X === target || p.n === 2 * p.g) return null;
      return { target, achievable: p.n * 1 <= p.g + p.g ? "Yes" : "No", met: p.X > target ? "Yes" : "No" };
    }
    case "swotPick": {
      if (!Array.isArray(p.opts) || new Set(p.opts).size !== p.opts.length) return null;
      const g = p.opts.map((f) => groupOf(SWOT_BANK, f.charAt(0).toLowerCase() + f.slice(1)));
      if (new Set(g).size !== g.length || g.includes(null)) return null;
      const i = g.indexOf(p.cat);
      return i < 0 ? null : p.opts[i];
    }
    case "swot":
    case "swotMed": {
      const c = p.facs.map((f) => groupOf(SWOT_BANK, f));
      if (c.includes(null) || new Set(p.facs).size !== p.facs.length) return null;
      if (p.kind === "swotMed") {
        const internal = c[0] === "Strength" || c[0] === "Weakness", helpful = c[0] === "Strength" || c[0] === "Opportunity";
        return [internal ? "Internal" : "External", helpful ? "Helpful" : "Harmful", swotOf(internal, helpful)];
      }
      return c.length === 1 ? c[0] : c;
    }
    case "pestle": {
      const c = p.facs.map((f) => groupOf(PESTLE_AMBIG_ALL, f));
      if (c.includes(null)) return null;
      return c.length === 1 ? c[0] : c;
    }
    case "pestleExpert": {
      const hits = PESTLE_CASES.filter((c) => c.f === p.f);
      if (hits.length !== 1) return null;
      const c = hits[0];
      const side = (x) => (c.good.includes(x) && !c.bad.includes(x) ? "Opportunity" : c.bad.includes(x) && !c.good.includes(x) ? "Threat" : null);
      const a = side(p.f1), b = side(p.f2);
      if (!a || !b || !PESTLE.includes(c.cat)) return null;
      return [c.cat, a, b];
    }
    default: return null;
  }
}

function checkPlainChoice(choices, want, answer) {
  if (!Array.isArray(choices) || choices.length < 2 || choices.length > 6) return false;
  const keys = choices.map(keyOf);
  if (new Set(keys).size !== keys.length) return false;
  if (keys.filter((k) => k === want).length !== 1) return false;
  return keyOf(answer) === want;
}

// Build mode: within a column no two blocks may read the same (ignoring case, spacing and the
// minus sign), so the only correct set of one block per column is the answer's; and there must be
// enough distractor blocks for the difficulty's range.
const BLOCK_MIN = { easy: 1, medium: 3, hard: 6, expert: 9 };
const normSeg = (v) => String(v).trim().toLowerCase().replace(/\s+/g, " ").replace(/−/g, "-");
function blocksOk(q, want, diff) {
  const cols = q.choiceCols;
  const perCol = cols.map(() => new Map());
  const add = (j, v) => {
    const k = normSeg(v);
    if (perCol[j].has(k) && perCol[j].get(k) !== v) return false;
    perCol[j].set(k, v);
    return true;
  };
  for (const c of q.choices) if (!segsOf(c).every((v, j) => add(j, v))) return false;
  const extra = q.extraSegs || [];
  if (!Array.isArray(extra)) return false;
  for (const e of extra) {
    const j = cols.indexOf(e[0]);
    if (j < 0 || typeof e[1] !== "string" || !e[1] || e[1].length > 40 || e[1].includes("|")) return false;
    if (normSeg(e[1]) === normSeg(want[j])) return false;
    if (!add(j, e[1])) return false;
  }
  const distractors = perCol.reduce((n, m, j) => n + [...m.keys()].filter((k) => k !== normSeg(want[j])).length, 0);
  return distractors >= (BLOCK_MIN[diff] ?? 3);
}

function checkSegChoice(q, p, want, answer) {
  const cols = q.choiceCols;
  if (!Array.isArray(cols) || cols.length !== want.length || cols.length < 2 || cols.length > 4) return false;
  if (cols.some((c) => typeof c !== "string" || !c || c.length > 24)) return false;
  const ch = q.choices;
  if (!Array.isArray(ch) || ch.length !== optionCount(p.diff)) return false;
  if (!blocksOk(q, want, p.diff)) return false;
  for (const c of ch) {
    const s = segsOf(c);
    if (s.length !== want.length || s.some((x) => !x || x.length > 40)) return false;
    if (want.length > 2 && s.filter((x, i) => x !== want[i]).length === want.length) return false;
  }
  return checkPlainChoice(ch, want.join(SEP), answer);
}

const numOk = (x, want, tol) => x !== "" && x !== null && Number.isFinite(Number(x)) && Math.abs(Number(x) - want) <= Math.max(tol, 1e-9);

function segPartOk(choices, truth, ans, n) {
  return segEscOk({ choices, params: { diff: n === 4 ? "easy" : "hard" } }, truth, ans);
}

export function verify(question, answer) {
  const p = question && question.params;
  if (!p) return false;
  if (p.esc === "plain") {
    const want = p.kind === "smartPick" ? smartPickTruth(p, question.choices) : p.kind === "swotPick" ? swotPickTruth(p, question.choices) : expected(p);
    if (want === null || want === undefined || question.choiceCols !== undefined) return false;
    if (p.kind !== "stkGrid" && question.choices.length !== 6) return false;
    if (want === "(none)") return answer === NCA && labelOk(question.choices, "(none)", answer);
    return labelOk(question.choices, want, answer);
  }
  if (p.esc === "seg") {
    const want = expected(p);
    return Array.isArray(want) && segEscOk(question, want, answer);
  }
  if (p.esc === "parts") {
    const want = expected(p);
    if (!want || question.answerType !== "multi" || !Array.isArray(question.parts) || !answer || typeof answer !== "object") return false;
    if (question.parts.length !== Object.keys(want).length) return false;
    return question.parts.every((pt) => {
      if (!(pt.id in want)) return false;
      if (pt.answerType === "number") return numOk(answer[pt.id], want[pt.id], pt.tolerance || 0);
      if (pt.answerType !== "choice") return false;
      if (Array.isArray(want[pt.id])) return Array.isArray(pt.choiceCols) && segPartOk(pt.choices, want[pt.id], answer[pt.id], 6);
      return labelOk(pt.choices, want[pt.id], answer[pt.id]);
    });
  }
  const want = expected(p);
  if (want === null || want === undefined) return false;
  if (question.answerType === "multi") {
    const parts = question.parts;
    if (!Array.isArray(parts) || !answer || typeof answer !== "object") return false;
    if (parts.length !== Object.keys(want).length) return false;
    return parts.every((pt) => {
      if (!(pt.id in want)) return false;
      if (pt.answerType === "number") return numOk(answer[pt.id], want[pt.id], pt.tolerance || 0);
      if (pt.answerType === "choice") return checkPlainChoice(pt.choices, String(want[pt.id]), answer[pt.id]);
      return false;
    });
  }
  if (question.answerType === "number") return typeof want === "number" && numOk(answer, want, question.tolerance || 0);
  if (question.answerType !== "choice") return false;
  if (Array.isArray(want)) {
    if (p.kind === "stkConflict" && question.choices.some((c) => segsOf(c)[0] === segsOf(c)[1])) return false;
    return checkSegChoice(question, p, want, answer);
  }
  if (question.choiceCols !== undefined) return false;
  return checkPlainChoice(question.choices, want, answer);
}
