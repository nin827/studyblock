// Management generator. Uses only the seeded rng passed in by the engine.
// Subtopics: motivation (Maslow, Herzberg), leadership (styles, McGregor X/Y), structure (span of
// control, levels, chain of command, delayering; small computed questions) and porter (Porter's
// generic strategies). Standard textbook frameworks only; firms and people are made up.
// Compound options use segmented choices (`choiceCols` + array choices); every wrong option differs
// from the right one in some columns but never all of them.
// params.kind tells verify() how to recheck. verify() never trusts the generator's answer: it
// rebuilds the expected answer from params with its own rule tables (or by counting/brute force).

// ---------------------------------------------------------------------------------------------
// Shared helpers

const segsOf = (c) => (Array.isArray(c) ? c.map(String) : String(c).split(" | "));
const keyOf = (t) => segsOf(t).join(" | ");
const diffCount = (a, b) => a.reduce((n, s, i) => n + (s !== b[i] ? 1 : 0), 0);

// A segmented choice: the right tuple plus wrong tuples that differ in 1..n-1 columns. Easy has
// exactly 3 options, other levels 5. `extraSegs` ([[column label, value]]) are Build-mode decoys:
// every value seen in the candidates (plus `extra`) that no option already shows in that column.
// Ticket 034: 4 options at Easy and 6 at Medium+ (module.json `choiceCount`).
const OPTION_COUNT = { easy: 4, medium: 6, hard: 6, expert: 6 };
const MIN_DECOYS = { easy: 1, medium: 3, hard: 6, expert: 9 };
// Mixed distances (ticket 022): some wrong option differs in 2+ columns, and the answer is not the
// strictly most common value in every column.
// With 3+ columns no wrong option differs in every column (the old Easy shared-column rule was for
// 3 options; Easy now has 4). `plaus(tuple)` (optional) marks combinations that make sense together (a classic
// confusion counts); the option set with the most plausible wrong options wins, and the answer is
// never the only plausible option when the pool allows it.
const farOk = (d, n) => (n === 2 ? d <= 2 : d < n);
function mixOk(tuples, correct, easy) {
  const n = correct.length;
  const wrong = tuples.filter((t) => keyOf(t) !== keyOf(correct));
  const dists = wrong.map((t) => diffCount(t, correct));
  if (!dists.some((d) => d >= 2) || !dists.every((d) => d >= 1 && farOk(d, n))) return false;
  const major = (j) => {
    const cnt = (v) => tuples.filter((t) => t[j] === v).length;
    return tuples.every((t) => t[j] === correct[j] || cnt(t[j]) < cnt(correct[j]));
  };
  if (correct.every((_, j) => major(j))) return false;
  return true;
}
// Counting attack: the answer is the only option with the highest sum of its values' counts.
function countPick(tuples, correct) {
  const cnt = (j, v) => tuples.filter((t) => t[j] === v).length;
  const score = (t) => t.reduce((s, v, j) => s + cnt(j, v), 0);
  const a = score(correct), key = keyOf(correct);
  return tuples.every((t) => keyOf(t) === key || score(t) < a);
}
// `esc` (ticket 034, optional): { nca, decoy }. The escape sits in the last (label) column. With
// `nca` the right label is removed from every option and Build block, and the answer row keeps
// the other columns with "No correct answer" as its label; `decoy` (NEI or NCA) adds a wrong row
// that is the right row with that escape as its label.
function segChoice(cols, correct, candidates, rng, diff, extra = [], plaus = null, esc = null) {
  const n = cols.length, L = n - 1;
  const want = OPTION_COUNT[diff];
  const trueLabel = correct[L];
  const target = esc && esc.nca ? [...correct.slice(0, L), NCA] : correct;
  if (esc && esc.nca) {
    candidates = candidates.filter((c) => c[L] !== trueLabel && !ESCAPES.includes(c[L]));
    extra = extra.filter(([col, v]) => !(cols.indexOf(col) === L && v === trueLabel));
  }
  const forced = esc && esc.decoy ? [[...correct.slice(0, L), esc.decoy]] : [];
  const ok = [];
  const seen = new Set([keyOf(target), ...forced.map(keyOf)]);
  for (const c of candidates) {
    const d = c.length === n ? diffCount(c, target) : 0;
    if (d < 1 || !farOk(d, n) || seen.has(keyOf(c))) continue;
    seen.add(keyOf(c));
    ok.push(c);
  }
  // Redraw (same rng) among sets that pass mixOk: best = not solvable by counting, answer not the
  // only plausible option, then the most plausible wrong options.
  const ansPlaus = plaus ? plaus(correct) : false;
  const pick = want - 1 - forced.length;
  let best = null, bestScore = -1;
  for (let t = 0; t < 400 && ok.length >= pick; t++) {
    const wrong = [...forced, ...rng.shuffle(ok).slice(0, pick)];
    const rows = [target, ...wrong];
    if (!mixOk(rows, target, diff === "easy")) continue;
    const plausN = plaus ? wrong.filter(plaus).length : 0;
    const score = (ansPlaus && plausN === 0 ? 0 : 1000) + (countPick(rows, target) ? 0 : 100) + plausN;
    if (score > bestScore) { bestScore = score; best = wrong; }
    if (score >= 1100 + (plaus ? pick : 0)) break;
    if (t >= 150 && bestScore >= 1000) break;
  }
  if (!best) throw new Error("not enough segmented options");
  const wrong = best;
  const shown = cols.map((_, i) => new Set([target, ...wrong].map((t) => t[i])));
  const extraSegs = [];
  const add = (i, v) => { if (!shown[i].has(v) && !ESCAPES.includes(v)) { shown[i].add(v); extraSegs.push([cols[i], v]); } };
  for (const c of candidates) c.forEach((v, i) => add(i, v));
  for (const [col, v] of extra) add(cols.indexOf(col), v);
  // choiceWhy: for each wrong row, the columns where it departs from the right row.
  const choiceWhy = {};
  for (const w of wrong) {
    let why;
    if (ESCAPES.includes(w[L])) why = `Every column can be worked out from what is given, and the right row is listed: ${correct.join(" | ")}.`;
    else if (esc && esc.nca) why = `${cols.map((c, i) => (i < L && w[i] !== correct[i] ? `${c}: "${w[i]}" is not right here (it is "${correct[i]}")` : null)).filter(Boolean).concat([`${cols[L]}: "${w[L]}" does not fit; the right one is not among the options`]).join("; ")}.`;
    else why = `${cols.map((c, i) => (w[i] !== correct[i] ? `${c}: "${w[i]}" is not right here (it is "${correct[i]}")` : null)).filter(Boolean).join("; ")}.`;
    choiceWhy[w.join(" | ")] = why.slice(0, 200);
  }
  return { answerType: "choice", choiceCols: cols, choices: rng.shuffle([target, ...wrong]), answer: target, extraSegs: extraSegs.slice(0, 14), choiceWhy };
}
// Draws the surprise for an older (single-escape) kind: about 1 in 9 "No correct answer" is right;
// otherwise half the questions show one escape as a decoy. Always draws three numbers.
function drawSurprise(rng) {
  const mode = drawMode(rng, false), r1 = rng.next(), r2 = rng.next();
  return { nca: mode === "nca", decoy: mode === "ok" && r1 < 0.5 ? (r2 < 0.5 ? NEI : NCA) : null };
}
// Last explanation step for a segmented question with a surprise (or "" when none is shown).
function segEscLine(esc, label, colName) {
  if (!esc) return "";
  if (esc.nca) return `The right ${colName.toLowerCase()} (${label}) is not among the options, so the right row ends in **${NCA}**.`;
  if (esc.decoy) return `The row ending in "${esc.decoy}" is wrong: every column can be worked out, and the right row is listed.`;
  return "";
}

function plainChoice(correct, candidates, rng, max = 4) {
  const wrong = rng.shuffle(candidates.filter((c) => c !== correct)).slice(0, max - 1);
  return { answerType: "choice", choices: rng.shuffle([correct, ...wrong]), answer: correct };
}

// ---- Escape options (ticket 034): "Not enough information" / "No correct answer" -------------
// Used by the numeric Hard/Expert kinds (plain choices or plain choice parts). `mode` is drawn by
// the caller: "nei" (a fact the rule needs is left out, so `truth` is null), "nca" (the right label
// is left out of the options) or "ok". Always draws r1, r2, then one shuffle for the wrong labels
// and one for the order, so the draw order is the same in every mode. In "ok" mode an escape is
// shown in half the questions (50/50 which); the right escape is always shown and the other one is
// a decoy in half of those.
const NEI = "Not enough information", NCA = "No correct answer";
const ESCAPES = [NEI, NCA];
function drawMode(rng, neiOk = true) {
  const r = rng.next();
  return neiOk && r < 0.22 ? "nei" : r >= 0.22 && r < 0.33 ? "nca" : "ok";
}
// `single` (Medium and the older kinds): at most one escape, so the other is never a decoy.
// Every list has `n` options (6 at Medium+) when the pool is big enough.
function escapeChoice(rng, mode, truth, pool, why, single = false, n = 6) {
  const r1 = rng.next(), r2 = rng.next();
  const escs = mode === "nei" ? [NEI, ...(!single && r1 < 0.5 ? [NCA] : [])]
    : mode === "nca" ? [NCA, ...(!single && r1 < 0.5 ? [NEI] : [])]
    : r1 < 0.5 ? [r2 < 0.5 ? NEI : NCA] : [];
  const k = n - escs.length - (mode === "ok" ? 1 : 0);
  const others = rng.shuffle(pool.filter((l) => l !== truth)).slice(0, k);
  const answer = mode === "nei" ? NEI : mode === "nca" ? NCA : truth;
  const choices = rng.shuffle([...(mode === "ok" ? [truth] : []), ...others, ...escs]);
  const choiceWhy = {};
  for (const c of choices) {
    const w = c !== answer && why(c);
    if (typeof w === "string" && w) choiceWhy[c] = w.slice(0, 200);
  }
  return { answerType: "choice", choices, answer, choiceWhy };
}
// What the right option is, given the recomputed label (null = a needed input is missing).
function escapeWant(truth, choices) {
  if (!Array.isArray(choices) || choices.length < 2 || choices.length > 6) return null;
  if (new Set(choices).size !== choices.length || choices.some((c) => typeof c !== "string")) return null;
  if (truth === null) return choices.includes(NEI) ? NEI : null;
  if (truth === undefined || ESCAPES.includes(truth)) return null;
  if (choices.includes(truth)) return truth;
  return choices.includes(NCA) ? NCA : null;
}
// Last explanation step: why the escape is right or wrong.
function escapeLine(mode, truth, choices, missing) {
  if (mode === "nei") return `The rule needs ${missing}, which is not given, and different values would give different answers: **${NEI}**.`;
  if (mode === "nca") return `The rule gives **${truth}**, which is not among the options, so the answer is **${NCA}**.`;
  const esc = choices.find((c) => ESCAPES.includes(c));
  return esc ? `Every input the rule needs is given and **${truth}** is listed, so "${esc}" is wrong: the answer is **${truth}**.` : `So the answer is **${truth}**.`;
}
// For the older plain-choice kinds (single escape): the explanation's extra last step, or "".
function plainEscLine(mode, truth, choices) {
  if (mode === "nca") return `The right answer (${truth}) is not among the options, so the answer is **${NCA}**.`;
  const esc = choices.find((c) => ESCAPES.includes(c));
  return esc ? `"${esc}" is wrong: everything needed is given and **${truth}** is listed.` : "";
}
const stepAdd = (n, line) => (line ? `\n${n}. ${line}` : "");
function plainSurprise(rng, truth, pool, given) {
  const mode = drawMode(rng, false);
  const c = escapeChoice(rng, mode, truth, pool, (o) => escapeWhy(o, mode, truth, given), true);
  return { c, mode };
}
const escapeHint = "Check that every input the rule needs is given, and that the option you work out is actually listed.";
// Generic choiceWhy text for the escapes when they are wrong.
function escapeWhy(c, mode, truth, given) {
  if (c === NEI) return mode === "nca" ? `Every input the rule needs is given (${given}); the trouble is that the right option is missing from the list.` : `Every input the rule needs is given: ${given}.`;
  if (c === NCA) return mode === "nei" ? "No option can be checked against the rule, because an input it needs is missing." : `"${truth}" is listed and matches the rule.`;
  return null;
}

// Choice check shared by verify(): shape, distinct options, exactly one right, wrong options never
// differ in every column, and `answer` is that right option.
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
  if (!OPTION_COUNT[diff] || tuples.length !== OPTION_COUNT[diff]) return false;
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

const PEOPLE = ["Ana", "Ben", "Chloe", "Dev", "Ella", "Femi", "Grace", "Hugo", "Isla", "Jon", "Kai", "Lena", "Max", "Nia", "Omar", "Priya", "Raj", "Sara", "Tom", "Uma", "Vic", "Wen", "Yara", "Zoe"];
const FIRMS = ["Brightway", "Northfield Food Co", "Kestrel Print", "Bluewater Tool Co", "Oakridge Hotel Group", "Pinecrest Freight", "Redfern Bakery", "Silverline Software", "Harbour Café Co", "Tallow & Wick", "Meadow Dairy", "Ironbridge Engineering"];

function checkDifficulty(d) {
  if (!["easy", "medium", "hard", "expert"].includes(d)) throw new Error(`unknown difficulty ${d}`);
}

// ---------------------------------------------------------------------------------------------
// Motivation: Maslow and Herzberg

const MASLOW = ["Physiological", "Safety", "Social", "Esteem", "Self-actualisation"];
const HERZ = ["Hygiene factor", "Motivator"];
const HERZ_EFFECT = { "Hygiene factor": "Removes dissatisfaction", Motivator: "Increases motivation" };
const EFFECTS = ["Removes dissatisfaction", "Increases motivation", "Has no effect at all", "Causes dissatisfaction"];

// m: Maslow level index (or null), h: Herzberg index (or null).
const MOT_ITEMS = [
  { id: "pay", text: "a pay rise that covers the rising cost of food and rent", m: 0, h: 0 },
  { id: "breaks", text: "proper rest breaks and a heated staff room", m: 0, h: 0 },
  { id: "meals", text: "free hot meals in the staff canteen", m: 0, h: null },
  { id: "contract", text: "a permanent contract instead of a temporary one", m: 1, h: 0 },
  { id: "ppe", text: "safety equipment and a safer factory floor", m: 1, h: 0 },
  { id: "pension", text: "a company pension and sick-pay scheme", m: 1, h: 0 },
  { id: "colleagues", text: "good relationships with friendly colleagues", m: 2, h: 0 },
  { id: "socials", text: "team social events and a staff sports club", m: 2, h: null },
  { id: "praise", text: "public praise from the manager for good work", m: 3, h: 1 },
  { id: "award", text: "an employee-of-the-month award", m: 3, h: 1 },
  { id: "promotion", text: "promotion to a senior role", m: 3, h: 1 },
  { id: "office", text: "a bigger office and a grander job title", m: 3, h: 0 },
  { id: "creative", text: "challenging, creative work that uses their full potential", m: 4, h: 1 },
  { id: "training", text: "training to develop new skills and grow as a person", m: 4, h: 1 },
  { id: "responsibility", text: "responsibility for running a whole project", m: null, h: 1 },
  { id: "achievement", text: "the chance to achieve a difficult target", m: null, h: 1 },
  { id: "supervision", text: "fair, less heavy-handed supervision", m: null, h: 0 },
  { id: "policy", text: "clearer and fairer company rules and policies", m: null, h: 0 },
];

const motHints = {
  maslow: ["Maslow's five levels, bottom to top: physiological (food, rest, basic pay), safety (security, safe work), social (belonging, colleagues), esteem (status, recognition), self-actualisation (reaching your potential).", "Ask which need the scheme satisfies, not how valuable it is."],
  herz: ["Herzberg's hygiene factors are about the job's surroundings: pay, conditions, security, supervision, policies, status and relationships.", "Motivators are about the work itself: achievement, recognition, responsibility, advancement and personal growth."],
};

const fill = (t, vars) => t.replace(/\{(\w+)\}/g, (_, k) => vars[k]);
const an = (w) => (/^[aeiou]/i.test(w) ? "an" : "a");
// Medium scenarios: an unmet need described in everyday words (no level named); level = index into MASLOW.
const UNMET = [
  ["{n} often skips lunch and cannot afford to heat their home on the pay offered.", 0],
  ["{n} works long shifts with no proper breaks and goes home hungry and exhausted.", 0],
  ["{n} lies awake worrying that the temporary contract will not be renewed.", 1],
  ["{n} fears being hurt on the old machinery, and is anxious about being laid off with no sick pay.", 1],
  ["{n} works alone all day and feels no connection to anyone in the team.", 2],
  ["{n} is never invited to anything and feels like an outsider among colleagues.", 2],
  ["{n} does good work, but nobody notices, and others are promoted for less.", 3],
  ["{n} wants more respect from others and a title that shows what they have achieved.", 3],
  ["{n} is comfortable, secure and well liked, but feels the job never uses their talents or lets them grow.", 4],
  ["{n} has every need met at work except the chance to take on a challenge that fulfils their potential.", 4],
];

// Hard (ticket 034): exit interviews. Leavers' main reasons, sorted into Herzberg's lists, give the
// hygiene share of all leavers; a stated rule turns it into a plan. h: 0 hygiene, 1 motivator.
const EXIT_REASONS = [
  { id: "pay", text: "pay that was too low", h: 0 },
  { id: "supervision", text: "heavy-handed supervision", h: 0 },
  { id: "conditions", text: "poor working conditions", h: 0 },
  { id: "security", text: "worry about job security", h: 0 },
  { id: "policy", text: "unfair company rules", h: 0 },
  { id: "promotion", text: "no chance of promotion", h: 1 },
  { id: "recognition", text: "no recognition for good work", h: 1 },
  { id: "responsibility", text: "never being given responsibility", h: 1 },
  { id: "growth", text: "no chance to learn and grow", h: 1 },
];
const EXIT_PLANS = [
  "Hygiene factors first: removes dissatisfaction",
  "Motivators first: increases motivation",
  "Both together: less dissatisfaction, more motivation",
  "Hygiene factors first: increases motivation",
  "Motivators first: removes dissatisfaction",
  "Both together: no change to motivation",
];
const EXIT_RULE = "For this exercise: if **at least 60%** of all leavers named a hygiene factor, fix hygiene factors first; if **40% or fewer** did, add motivators first; otherwise work on both together.";
function exitPlan(h, total) {
  return h * 100 >= 60 * total ? EXIT_PLANS[0] : h * 100 <= 40 * total ? EXIT_PLANS[1] : EXIT_PLANS[2];
}
const fmtPct = (x) => String(Math.round(x * 10) / 10);

function genExit(diff, rng, name, firm) {
  const mode = drawMode(rng);
  const staff = rng.int(12, 40) * 10;
  let reasons, counts, H, named, total;
  for (let t = 0; t < 200; t++) {
    const nh = rng.int(1, 3);
    reasons = [...rng.shuffle(EXIT_REASONS.filter((r) => r.h === 0)).slice(0, nh), ...rng.shuffle(EXIT_REASONS.filter((r) => r.h === 1)).slice(0, 4 - nh)];
    reasons = rng.shuffle(reasons);
    counts = reasons.map(() => rng.int(2, 11));
    named = counts.reduce((a, b) => a + b, 0);
    H = reasons.reduce((s, r, i) => s + (r.h === 0 ? counts[i] : 0), 0);
    const totals = [20, 25, 40, 50].filter((x) => x >= named);
    total = totals.length ? totals[rng.int(0, totals.length - 1)] : 0;
    if (mode === "nei") { if (H * 5 > 2 * (named + 1)) break; continue; }
    if (total) break;
  }
  const truth = mode === "nei" ? null : exitPlan(H, total);
  const list = reasons.map((r, i) => `${counts[i]} named ${r.text}`).join(", ");
  const rest = total - named;
  const intro = mode === "nei"
    ? `${firm} employs ${staff} staff. In this year's exit interviews, ${list}. Other leavers gave reasons outside Herzberg's lists.`
    : `${firm} employs ${staff} staff, and **${total}** of them left this year. In their exit interviews, ${list}${rest > 0 ? `; the other ${rest} gave reasons outside Herzberg's lists` : ""}.`;
  const hygNames = reasons.filter((r) => r.h === 0).map((r) => r.text).join(", ");
  const share = mode === "nei" ? null : (H * 100) / total;
  const given = mode === "nei" ? "" : `${total} leavers, ${H} with a hygiene reason (${fmtPct(share)}%)`;
  const c = escapeChoice(rng, mode, truth, EXIT_PLANS, (o) => escapeWhy(o, mode, truth, given)
    || (mode === "nei" ? `This guesses a plan, but the total number of leavers is not given, and the share depends on it.`
      : EXIT_PLANS.indexOf(o) > 2 ? "The plan may be right, but Herzberg says hygiene factors only remove dissatisfaction and motivators increase motivation." : `The hygiene share is ${fmtPct(share)}% of ${total} leavers, which does not lead to this plan under the stated rule.`));
  return {
    prompt: `${intro}\n\n${EXIT_RULE} Use **Herzberg's two-factor theory** for what the plan does.`,
    answerType: "multi",
    parts: [
      { id: "hyg", label: "Hygiene", ask: "How many of the leavers named a hygiene factor?", answerType: "number", answer: H, tolerance: 0, hint: "Hygiene factors surround the job (pay, conditions, security, supervision, rules); motivators come from the work itself." },
      { id: "plan", label: "Plan", ask: "Which plan does the rule give, and what does it do under Herzberg?", ...c, hint: "Share = hygiene leavers ÷ all leavers × 100. " + escapeHint },
    ],
    explanation: `1. Hygiene reasons: ${hygNames}; the rest named are motivators.\n2. Leavers with a hygiene reason: ${reasons.map((r, i) => (r.h === 0 ? counts[i] : null)).filter((x) => x !== null).join(" + ")} = **${H}**.\n3. ${mode === "nei" ? `All leavers: not given (${named} are named, plus an unknown number of others), so the share could be anywhere from ${fmtPct((H * 100) / (named + 1))}% down towards 0%.` : `Share: ${H} ÷ ${total} × 100 = ${fmtPct(share)}%, so the plan is **${truth.split(":")[0].toLowerCase()}**.`}\n4. Herzberg: fixing hygiene factors removes dissatisfaction; adding motivators increases motivation.\n5. ${escapeLine(mode, truth, c.choices, "the total number of leavers")}`,
    given: [...reasons.map((r, i) => ({ label: `_${r.id}`, value: counts[i] })), ...(mode === "nei" ? [] : [{ label: "_leavers", value: total }])],
    params: { diff, kind: "exit", reasons: reasons.map((r) => r.id), counts, total: mode === "nei" ? null : total, staff },
  };
}

function genMotivation(diff, rng) {
  const name = rng.pick(PEOPLE);
  const firm = rng.pick(FIRMS);
  if (diff === "easy") {
    if (rng.next() < 0.55) {
      const it = rng.pick(MOT_ITEMS.filter((x) => x.m !== null));
      const c = plainChoice(MASLOW[it.m], MASLOW, rng);
      return {
        prompt: `${firm} offers ${name} ${it.text}. Using **Maslow's hierarchy of needs**, which level of need does this mainly meet?`,
        ...c,
        explanation: `1. Ask which need the scheme satisfies: ${it.text}.\n2. Maslow's levels, bottom to top: ${MASLOW.join(" → ")}.\n3. This meets ${an(MASLOW[it.m])} **${MASLOW[it.m].toLowerCase()}** need (level ${it.m + 1} of 5), not the neighbouring levels.`,
        hints: motHints.maslow,
        params: { diff, kind: "maslow", item: it.id },
      };
    }
    const it = rng.pick(MOT_ITEMS.filter((x) => x.h !== null));
    return {
      prompt: `${firm} offers its staff ${it.text}. Under **Herzberg's two-factor theory**, is this a hygiene factor or a motivator?`,
      answerType: "choice",
      choices: HERZ.slice(),
      answer: HERZ[it.h],
      explanation: `1. Ask whether it is about the job's surroundings (hygiene) or the work itself (motivator).\n2. ${it.h === 0 ? "It is about the conditions around the job, so lacking it causes dissatisfaction but having it does not motivate" : "It comes from the work itself, so it can actively motivate"}.\n3. So it is a **${HERZ[it.h].toLowerCase()}**.`,
      hints: motHints.herz,
      params: { diff, kind: "herz", item: it.id },
    };
  }
  if (diff === "medium") {
    if (rng.next() < 0.5) {
      const u = rng.pick(UNMET);
      const { c, mode } = plainSurprise(rng, MASLOW[u[1]], MASLOW, "the description shows what is missing");
      return {
        prompt: `${fill(u[0], { n: name })} Using **Maslow's hierarchy of needs**, which level of need is mainly unmet at ${firm}?`,
        ...c,
        explanation: `1. Ask what is missing for this person: the unmet need is the lowest level not yet satisfied in the description.\n2. Maslow's levels, bottom to top: ${MASLOW.join(" → ")}.\n3. The description points to ${an(MASLOW[u[1]])} **${MASLOW[u[1]].toLowerCase()}** need (level ${u[1] + 1} of 5).${stepAdd(4, plainEscLine(mode, MASLOW[u[1]], c.choices))}`,
        hints: [motHints.maslow[0], "Ask what is missing for this person, not what they have: food and rest, security, belonging, recognition or growth."],
        params: { diff, kind: "unmet", text: u[0] },
      };
    }
    const met = rng.int(0, 3);
    const up = met < 3 ? rng.next() < 0.6 : false;
    const lvl = up ? met + 1 : met;
    const ask = up
      ? `${name}'s ${MASLOW[met].toLowerCase()} needs are now met. According to **Maslow's hierarchy**, which level of need motivates ${name} next?`
      : `According to **Maslow's hierarchy**, ${name} is now motivated by ${MASLOW[met + 1].toLowerCase()} needs. Which level must already have been met (the level just below)?`;
    const { c, mode } = plainSurprise(rng, MASLOW[lvl], MASLOW, "the level is named in the question");
    return {
      prompt: `${name} works at ${firm}. ${ask}`,
      ...c,
      explanation: `1. Maslow's levels, bottom to top: ${MASLOW.join(" → ")}.\n2. Find ${MASLOW[up ? met : met + 1].toLowerCase()} (level ${(up ? met : met + 1) + 1}).\n3. ${up ? `Move one level up, because people turn to the next need once a lower one is met: **${MASLOW[lvl].toLowerCase()}**.` : `Move one level down, because the need just below must already be met: **${MASLOW[lvl].toLowerCase()}**.`}${stepAdd(4, plainEscLine(mode, MASLOW[lvl], c.choices))}`,
      hints: ["List Maslow's five levels from the bottom: physiological, safety, social, esteem, self-actualisation.", "People move up one level at a time once the lower need is met."],
      params: { diff, kind: "maslowstep", met, up },
    };
  }
  // hard: mostly exit-interview figures (ticket 034), then both frameworks, then pick the motivator
  const hk = rng.next();
  if (hk < 0.55) return genExit(diff, rng, name, firm);
  if (hk < 0.8) {
    const it = rng.pick(MOT_ITEMS.filter((x) => x.m !== null && x.h !== null));
    const correct = [MASLOW[it.m], HERZ[it.h]];
    const cands = [];
    for (const m of MASLOW) for (const h of HERZ) cands.push([m, h]);
    const esc = drawSurprise(rng);
    return {
      prompt: `${firm} introduces ${it.text}. Classify it with **both** frameworks: which **Maslow** level does it meet, and is it a **Herzberg** hygiene factor or motivator?`,
      // Plausible: hygiene sits with the lower and outer needs, motivators with self-actualisation;
      // esteem is the known overlap (status is esteem but hygiene), so it pairs with either.
      ...segChoice(["Maslow level", "Herzberg"], correct, cands, rng, diff, [["Herzberg", "Neither"]], (t) => {
        const lvl = MASLOW.indexOf(t[0]);
        return lvl === 3 || (lvl < 3 ? t[1] === HERZ[0] : t[1] === HERZ[1]);
      }, esc),
      explanation: `1. Maslow column: it meets ${an(MASLOW[it.m])} **${MASLOW[it.m].toLowerCase()}** need.\n2. Herzberg column: it is a **${HERZ[it.h].toLowerCase()}**.${it.id === "office" ? " Status meets esteem needs for Maslow, but Herzberg lists status as a hygiene factor." : ""}\n3. The right row is the one that matches both columns; a row that fits only one column fails, and so does "Neither".${stepAdd(4, segEscLine(esc, HERZ[it.h], "Herzberg"))}`,
      hints: [motHints.maslow[0], motHints.herz[0] + " " + motHints.herz[1]],
      params: { diff, kind: "both", item: it.id },
    };
  }
  const mot = rng.pick(MOT_ITEMS.filter((x) => x.h === 1));
  const cap = (t) => t[0].toUpperCase() + t.slice(1);
  const motT = cap(mot.text);
  const { c, mode } = plainSurprise(rng, motT, [motT, ...MOT_ITEMS.filter((x) => x.h === 0).map((x) => cap(x.text))], "each option can be sorted with Herzberg's lists");
  const items = c.choices.filter((t) => !ESCAPES.includes(t)).map((t) => MOT_ITEMS.find((x) => cap(x.text) === t).id);
  return {
    prompt: `The managers at ${firm} want staff to work harder, not just complain less. Under **Herzberg's two-factor theory**, which change is most likely to actually motivate them?`,
    ...c,
    explanation: `1. Sort each option: motivators come from the work itself, hygiene factors from its surroundings.\n2. ${mode === "nca" ? `None of the listed changes is a motivator (one would be ${mot.text}).` : `Only **${mot.text}** is a motivator.`}\n3. The ${mode === "nca" ? "listed changes are all" : "others are"} hygiene factors: they remove dissatisfaction but, says Herzberg, do not motivate.${stepAdd(4, plainEscLine(mode, motT, c.choices))}`,
    hints: motHints.herz,
    params: { diff, kind: "pickmotivator", items },
  };
}

// ---------------------------------------------------------------------------------------------
// Leadership: styles and McGregor

const STYLES = ["Autocratic", "Democratic", "Laissez-faire", "Paternalistic"];
const STYLE_BEHAVIOUR = {
  Autocratic: [
    "makes every decision alone and tells staff exactly what to do",
    "sets strict rules, checks work closely and does not ask for opinions",
    "gives orders in a weekly briefing and expects them to be followed without discussion",
    "decides the new rota without asking anyone and posts it on the wall",
    "keeps information back and only passes down instructions",
  ],
  Democratic: [
    "holds a team meeting, asks for ideas and lets the group vote on the plan",
    "discusses options with staff and makes the final choice with their input",
    "shares the problem with the team and builds the decision around their suggestions",
    "asks staff to help set their own targets before agreeing them",
    "runs a workshop where everyone helps design the new process",
  ],
  "Laissez-faire": [
    "sets a broad goal and leaves the team to decide how to reach it",
    "gives skilled staff complete freedom and only steps in if asked",
    "lets the design team set their own deadlines and methods with little direction",
    "hands the whole project to the team and rarely checks on progress",
  ],
  Paternalistic: [
    "decides alone but explains how each decision protects staff welfare",
    "makes the choices personally, acting like a caring parent who knows what is best for staff",
    "chooses the new benefits without consulting staff, believing they are in staff's best interests",
    "makes decisions centrally but puts staff wellbeing and social needs first",
  ],
};
const DECIDER = { Autocratic: "Manager alone, orders only", Democratic: "Manager with team input", "Laissez-faire": "Team members themselves", Paternalistic: "Manager, staff welfare first" };
const WHO_TXT = { Autocratic: "the manager alone, who simply gives orders", Democratic: "the manager, after taking the team's input", "Laissez-faire": "the team members themselves", Paternalistic: "the manager, who puts staff welfare first" };
const COMMS = { Autocratic: "One-way, top down", Democratic: "Two-way, with discussion", "Laissez-faire": "Little direction given", Paternalistic: "Top down, with explanation" };
const LOOKALIKE = { Autocratic: "Paternalistic", Paternalistic: "Autocratic", Democratic: "Laissez-faire", "Laissez-faire": "Democratic" };
const MCG = ["Theory X", "Theory Y"];
const X_BELIEFS = [
  "most workers dislike work and avoid it if they can",
  "staff only work hard if they are closely watched",
  "employees mainly work for money and need the threat of punishment",
  "workers avoid responsibility and prefer to be told what to do",
  "people need strict targets and checks or they will slack off",
];
const Y_BELIEFS = [
  "most workers enjoy work when it is meaningful",
  "staff will seek out responsibility under the right conditions",
  "employees can direct themselves towards goals they believe in",
  "people are creative and want to use their ideas at work",
  "workers are motivated by achievement, not just pay",
];

const styleHints = [
  "Ask who makes the decision: the manager alone (autocratic or paternalistic), the manager with the team (democratic), or the team itself (laissez-faire).",
  "Paternalistic leaders also decide alone, but explain and put staff welfare first.",
];
const mcgHints = ["McGregor's Theory X manager assumes people are lazy and need control; a Theory Y manager assumes people enjoy work and seek responsibility.", "Theory X managers tend to lead autocratically; Theory Y managers tend to consult and delegate."];

function pickBehaviour(rng, styles) {
  const style = rng.pick(styles);
  const idx = rng.int(0, STYLE_BEHAVIOUR[style].length - 1);
  return { style, idx, text: STYLE_BEHAVIOUR[style][idx] };
}

// Hard (ticket 034): a decision log. The style is the one matching the type of decision-making
// used for more than half of the decisions, else Mixed. The "alone" decisions are either plain
// orders (autocratic) or explained as protecting staff welfare (paternalistic).
const LOG_POOL = ["Autocratic", "Paternalistic", "Democratic", "Laissez-faire", "Mixed", "Bureaucratic"];
const LOG_RULE = "For this exercise, the manager's style is the **leadership style** that matches the type of decision-making used for **more than half** of the decisions; if no type is over half, call the style **Mixed**.";
function logStyle(alone, welfare, vote, staff) {
  const n = alone + vote + staff;
  if (alone * 2 > n) return welfare ? "Paternalistic" : "Autocratic";
  if (vote * 2 > n) return "Democratic";
  if (staff * 2 > n) return "Laissez-faire";
  return "Mixed";
}

function genDecisionLog(diff, rng, name, firm) {
  const mode = drawMode(rng);
  const N = rng.pick([20, 25, 50]);
  const welfare = rng.next() < 0.4;
  let alone, vote, staff;
  if (mode === "nei") {
    // Alone is at most half and the rest could still put one type over half: undecided.
    alone = rng.int(2, Math.ceil(N / 2) - 2);
    vote = null; staff = null;
  } else {
    const c1 = rng.int(1, N - 2);
    let c2 = rng.int(1, N - 2);
    if (c2 >= c1) c2++;
    const cuts = [Math.min(c1, c2), Math.max(c1, c2)];
    [alone, vote, staff] = rng.shuffle([cuts[0], cuts[1] - cuts[0], N - cuts[1]]);
  }
  const truth = mode === "nei" ? null : logStyle(alone, welfare, vote, staff);
  const aloneTxt = welfare ? "made alone, each explained to staff as protecting their welfare" : "made alone and passed down as orders, with no discussion";
  const rest = N - alone;
  const log = mode === "nei"
    ? `**${alone}** were ${aloneTxt}; the other ${rest} were split between decisions taken after a team discussion and vote, and decisions left entirely to staff`
    : `**${alone}** were ${aloneTxt}, **${vote}** were taken after a team discussion and vote, and **${staff}** were left entirely to staff`;
  const sh = (x) => (x * 100) / N;
  const given = mode === "nei" ? "" : `${sh(alone)}% alone, ${sh(vote)}% by vote, ${sh(staff)}% left to staff`;
  const c = escapeChoice(rng, mode, truth, LOG_POOL, (o) => escapeWhy(o, mode, truth, given)
    || (o === "Bureaucratic" ? "Bureaucratic leadership is not one of the decision types in this log." : mode === "nei" ? `This guesses a style, but how the other ${rest} decisions split is not given, and one type could still be over half.` : `The shares are ${given}; "${o}" does not follow from the over-half rule.`));
  const steps = mode === "nei"
    ? [`Alone: ${alone} ÷ ${N} × 100 = ${sh(alone)}%, not over half.`, `The other ${rest} decisions (${sh(rest)}%) are split in an unknown way: if one type got more than ${N / 2} of them it would be over half, otherwise the style is Mixed.`]
    : [`Shares of ${N}: alone ${sh(alone)}%, vote ${sh(vote)}%, left to staff ${sh(staff)}%.`, truth === "Mixed" ? "No type is over half, so the rule gives **Mixed**." : `The type over half matches **${truth.toLowerCase()}** leadership${truth === "Paternalistic" ? " (alone, but explained as protecting staff welfare)" : truth === "Autocratic" ? " (alone, orders only)" : ""}.`];
  return {
    prompt: `${name}, a manager at ${firm}, kept a log of the last **${N}** team decisions: ${log}.\n\n${LOG_RULE}`,
    answerType: "multi",
    parts: [
      { id: "alone", label: "Alone", ask: `What percentage of the ${N} decisions did ${name} make alone?`, answerType: "number", answer: sh(alone), tolerance: 0, hint: "Share = decisions of that type ÷ all decisions × 100." },
      { id: "style", label: "Style", ask: `Which leadership style does the rule give for ${name}?`, ...c, hint: `${styleHints[0]} ${escapeHint}` },
    ],
    explanation: `1. Decision types: alone with orders = autocratic, alone with a welfare explanation = paternalistic, team vote = democratic, left to staff = laissez-faire.\n2. ${steps[0]}\n3. ${steps[1]}\n4. ${escapeLine(mode, truth, c.choices, "how the other decisions split between votes and staff")}`,
    given: [{ label: "_decisions", value: N }, { label: "_alone", value: alone }, ...(mode === "nei" ? [] : [{ label: "_vote", value: vote }, { label: "_staff", value: staff }])],
    params: { diff, kind: "dlog", N, alone, welfare, vote, staff },
  };
}

function genLeadership(diff, rng) {
  const name = rng.pick(PEOPLE);
  const firm = rng.pick(FIRMS);
  if (diff === "easy") {
    if (rng.next() < 0.6) {
      const b = pickBehaviour(rng, STYLES);
      return {
        prompt: `${name}, a manager at ${firm}, ${b.text}. Which **leadership style** is this?`,
        answerType: "choice",
        choices: rng.shuffle(STYLES.slice()),
        answer: b.style,
        explanation: `1. Ask who makes the decision in the description.\n2. Here decisions are made by ${WHO_TXT[b.style]}.\n3. That is **${b.style.toLowerCase()}** leadership${LOOKALIKE[b.style] ? `, not ${LOOKALIKE[b.style].toLowerCase()} (the look-alike)` : ""}.`,
        hints: styleHints,
        params: { diff, kind: "style", style: b.style, idx: b.idx },
      };
    }
    const y = rng.next() < 0.5;
    const list = y ? Y_BELIEFS : X_BELIEFS;
    const idx = rng.int(0, list.length - 1);
    return {
      prompt: `${name}, a manager at ${firm}, believes that ${list[idx]}. Which of **McGregor's** theories does this belief match?`,
      answerType: "choice",
      choices: MCG.slice(),
      answer: MCG[y ? 1 : 0],
      explanation: `1. Ask what the manager assumes about workers.\n2. ${y ? "People want to work and can be trusted" : "People dislike work and must be controlled"}.\n3. That is a **${MCG[y ? 1 : 0]}** view.`,
      hints: mcgHints.slice(0, 1),
      params: { diff, kind: "mcg", y, idx },
    };
  }
  if (diff === "medium") {
    if (rng.next() < 0.5) {
      const y = rng.next() < 0.5;
      const list = y ? Y_BELIEFS : X_BELIEFS;
      const idx = rng.int(0, list.length - 1);
      const view = MCG[y ? 1 : 0];
      const style = y ? "Democratic" : "Autocratic";
      // Only clearly wrong pairings: no (Theory Y, laissez-faire) or (Theory X, paternalistic).
      const pool = y ? ["Autocratic", "Democratic", "Paternalistic", "Bureaucratic"] : ["Autocratic", "Democratic", "Laissez-faire", "Charismatic"];
      const cands = [];
      for (const v of MCG) for (const st of pool) cands.push([v, st]);
      const esc = drawSurprise(rng);
      return {
        prompt: `${name}, a manager at ${firm}, believes that ${list[idx]}. Which **McGregor** theory is this, and which leadership style is ${name} most likely to use?`,
        // Plausible: a style that fits the view (X: controlling styles; Y: involving or hands-off styles).
        ...segChoice(["McGregor", "Likely style"], [view, style], cands, rng, diff, [], (t) =>
          (t[0] === "Theory X" ? ["Autocratic", "Paternalistic", "Bureaucratic"] : ["Democratic", "Laissez-faire", "Charismatic"]).includes(t[1]), esc),
        explanation: `1. McGregor column: the belief is **${view}** (${y ? "people want to work and can be trusted" : "people dislike work and must be controlled"}).\n2. Style column: ${y ? "a manager who trusts staff tends to involve them: **democratic**" : "a manager who distrusts staff tends to control them: **autocratic**"}.\n3. The right row matches both columns; a row pairing the view with a style that contradicts it fails.${stepAdd(4, segEscLine(esc, style, "Likely style"))}`,
        hints: mcgHints,
        params: { diff, kind: "mcgstyle", y, idx },
      };
    }
    const b = pickBehaviour(rng, STYLES);
    const cands = [];
    for (const s of STYLES) for (const s2 of STYLES) cands.push([s, DECIDER[s2]]);
    const esc = drawSurprise(rng);
    return {
      prompt: `${name}, a manager at ${firm}, ${b.text}. Which **leadership style** is this, and who effectively makes the decisions?`,
      // Plausible: who decides fits the named style or its look-alike (autocratic/paternalistic, democratic/laissez-faire).
      ...segChoice(["Style", "Who decides"], [b.style, DECIDER[b.style]], cands, rng, diff, [], (t) => t[1] === DECIDER[t[0]] || t[1] === DECIDER[LOOKALIKE[t[0]]], esc),
      explanation: `1. Style column: the behaviour is **${b.style.toLowerCase()}**.\n2. Who decides column: **${WHO_TXT[b.style]}**.\n3. The look-alike style (${LOOKALIKE[b.style].toLowerCase()}) and its decider fail because who really decides differs.${stepAdd(4, segEscLine(esc, DECIDER[b.style], "Who decides"))}`,
      hints: styleHints,
      params: { diff, kind: "stylewho", style: b.style, idx: b.idx },
    };
  }
  // hard: mostly a decision log with a stated majority rule (ticket 034); some style3 profiles
  const hk = rng.next();
  if (hk < 0.7) return genDecisionLog(diff, rng, name, firm);
  const b = pickBehaviour(rng, STYLES);
  const cands = [];
  for (const s of STYLES) for (const d of STYLES) for (const c of STYLES) cands.push([s, DECIDER[d], COMMS[c]]);
  const esc = drawSurprise(rng);
  return {
    prompt: `At ${firm}, ${name} ${b.text}. Describe this **leadership style**: its name, who decides, and how communication flows.`,
    // Plausible: who decides and the communication each fit the named style or its look-alike.
    ...segChoice(["Style", "Who decides", "Communication"], [b.style, DECIDER[b.style], COMMS[b.style]], cands, rng, diff, [], (t) => {
      const ss = [t[0], LOOKALIKE[t[0]]];
      return ss.some((s) => DECIDER[s] === t[1]) && ss.some((s) => COMMS[s] === t[2]);
    }, esc),
    explanation: `1. Style column: **${b.style}**.\n2. Who decides column: ${WHO_TXT[b.style]}.\n3. Communication column: ${COMMS[b.style].toLowerCase()}.\n4. Tempting rows fail on one column: the look-alike ${LOOKALIKE[b.style].toLowerCase()} style decides or communicates differently.${stepAdd(5, segEscLine(esc, COMMS[b.style], "Communication"))}`,
    hints: [...styleHints, "Autocratic: orders flow down. Democratic: ideas flow both ways. Laissez-faire: the manager gives little direction. Paternalistic: orders flow down but are explained."],
    params: { diff, kind: "style3", style: b.style, idx: b.idx },
  };
}

// ---------------------------------------------------------------------------------------------
// Organisational structure

const CHAIN = ["Chief executive", "Operations director", "Regional manager", "Store manager", "Department supervisor", "Team leader", "Sales assistant"];
const STRUCT_HINTS = {
  span: ["Span of control = the number of people who report **directly** to one manager."],
  levels: ["Levels of hierarchy count every layer, including the person at the top and the bottom layer.", "With the same span s on every level, each level has s times as many people as the one above."],
};

// Hard (ticket 034): average span of control against a stated policy band. Workers are given per
// department; the chief executive leads only the team managers.
const SPAN_POOL = ["Too wide: add managers", "Too narrow: delayer", "Within policy: no change", "Too wide: delayer", "Too narrow: add managers", "Within policy: add managers"];
const DEPTS = ["packing", "dispatch", "sales", "assembly", "customer service", "warehouse", "finance", "design"];
function spanBand(W, M, lo, hi) {
  return W > hi * M ? SPAN_POOL[0] : W < lo * M ? SPAN_POOL[1] : SPAN_POOL[2];
}

function genSpanCheck(diff, rng, firm) {
  const mode = drawMode(rng);
  const lo = rng.int(4, 6), hi = lo + rng.int(3, 5);
  const M = rng.int(4, 12);
  const span = rng.int(lo - 1, hi + 2);
  const W = M * span + rng.int(0, M - 1);
  // Split W workers over 3 departments (each at least 3).
  const a = rng.int(3, W - 6), b = rng.int(3, W - a - 3);
  const parts = [a, b, W - a - b];
  const depts = rng.shuffle(DEPTS).slice(0, 3);
  const pay = rng.int(30, 90) * 10000;
  const truth = mode === "nei" ? null : spanBand(W, M, lo, hi);
  const avg = W / M;
  const avgTxt = String(Math.round(avg * 10) / 10);
  const exact = Number.isInteger(avg * 10);
  const deptTxt = depts.map((d, i) => `${parts[i]} in ${d}`).join(", ");
  const mgr = mode === "nei" ? "a layer of team managers" : `**${M} team managers**`;
  const given = mode === "nei" ? "" : `${W} workers ÷ ${M} managers = ${exact ? "" : "about "}${avgTxt}`;
  const c = escapeChoice(rng, mode, truth, SPAN_POOL, (o) => escapeWhy(o, mode, truth, given)
    || (mode === "nei" ? "This guesses a band, but the number of team managers is not given, and the average span depends on it." : SPAN_POOL.indexOf(o) > 2 ? "The band may be right, but the stated rule pairs each band with a different action." : `The average span is ${given}, which is not in this band (policy ${lo} to ${hi}).`));
  return {
    prompt: `${firm} has 1 chief executive, ${mgr} who report to the chief executive, and front-line workers: ${deptTxt}. Every worker reports to one team manager. The annual payroll is $${String(pay).replace(/\B(?=(\d{3})+$)/g, ",")}.\n\nFor this exercise, the **average span of control** of the team managers = workers ÷ team managers. Policy: from **${lo} to ${hi}** (inclusive) is within policy (no change); above ${hi} is too wide (add managers); below ${lo} is too narrow (delayer).`,
    ...c,
    explanation: `1. Workers: ${parts.join(" + ")} = **${W}** (the chief executive and the payroll do not count).\n2. ${mode === "nei" ? `Team managers: not given. With 1 manager the span would be ${W} (too wide); with ${W} managers it would be 1 (too narrow).` : `Average span: ${W} ÷ ${M} = ${exact ? "" : "about "}${avgTxt}.`}\n3. ${mode === "nei" ? "So the band cannot be decided." : `Compare with ${lo} to ${hi}: **${truth}**.`}\n4. ${escapeLine(mode, truth, c.choices, "the number of team managers")}`,
    hints: ["Add the workers in every department; the chief executive leads managers, not workers.", "Average span = workers ÷ team managers; compare it with the policy band.", escapeHint],
    given: [...depts.map((d, i) => ({ label: `_${d.replace(/ /g, "_")}`, value: parts[i] })), ...(mode === "nei" ? [] : [{ label: "_managers", value: M }])],
    params: { diff, kind: "spancheck", parts, M: mode === "nei" ? null : M, lo, hi },
  };
}

function genStructure(diff, rng) {
  const firm = rng.pick(FIRMS);
  if (diff === "easy") {
    const r = rng.next();
    if (r < 0.35) {
      const k = rng.int(3, 9);
      const boss = rng.pick(PEOPLE);
      const team = rng.shuffle(PEOPLE.filter((p) => p !== boss)).slice(0, k);
      const deeper = rng.pick(PEOPLE.filter((p) => p !== boss && !team.includes(p)));
      const under = team[0];
      return {
        prompt: `At ${firm}, these people report directly to ${boss}: ${team.join(", ")}. ${deeper} reports to ${under}, not to ${boss}. What is ${boss}'s **span of control**?`,
        answerType: "number", answer: k, tolerance: 0,
        explanation: `1. Span of control = the number of direct reports.\n2. Count the people reporting straight to ${boss}: ${team.length}.\n3. ${deeper} reports to ${under}, so is not counted.\n4. Span of control = **${k}**.`,
        hints: STRUCT_HINTS.span,
        params: { diff, kind: "span", team, deeper },
      };
    }
    if (r < 0.7) {
      const L = rng.int(3, 4), s = rng.int(2, 6);
      const ans = s ** (L - 1);
      return {
        prompt: `${firm} has **${L} levels of hierarchy** with one person at the top. Every manager has a **span of control of ${s}**. How many people work on the bottom level?`,
        answerType: "number", answer: ans, tolerance: 0,
        explanation: `1. Each level has ${s} times as many people as the one above.\n2. Level sizes from the top: ${Array.from({ length: L }, (_, i) => s ** i).join(" → ")}.\n3. Bottom level (level ${L}): ${s}^${L - 1} = **${ans}** people.`,
        hints: STRUCT_HINTS.levels,
        given: [{ label: "_s", value: s }, { label: "_levels", value: L }],
        params: { diff, kind: "bottom", L, s },
      };
    }
    const L1 = rng.int(3, 7);
    let L2 = rng.int(3, 7);
    if (L2 === L1) L2 = L1 === 7 ? 3 : L1 + 1;
    const taller = L1 > L2;
    const correct = [taller ? "Taller" : "Flatter", taller ? "Narrower" : "Wider"];
    const cands = [["Taller", "Narrower"], ["Taller", "Wider"], ["Flatter", "Narrower"], ["Flatter", "Wider"]];
    return {
      prompt: `${firm} has **${L1} levels** of hierarchy. A rival with the same number of staff has **${L2} levels**. Compared with the rival, ${firm}'s structure is…`,
      // Plausible: a tall structure goes with narrow spans, a flat one with wide spans.
      ...segChoice(["Structure", "Spans of control"], correct, cands, rng, diff, [], (t) => (t[0] === "Taller") === (t[1] === "Narrower")),
      explanation: `1. Compare the levels: ${L1} against ${L2}.\n2. ${taller ? "More" : "Fewer"} levels means a **${taller ? "taller" : "flatter"}** structure.\n3. With the same staff spread over ${taller ? "more" : "fewer"} levels, each manager has ${taller ? "fewer" : "more"} direct reports, so spans are **${taller ? "narrower" : "wider"}**.`,
      hints: ["More levels for the same number of people means a taller structure.", "Tall structures have narrow spans of control; flat structures have wide spans."],
      params: { diff, kind: "tallflat", L1, L2 },
    };
  }
  if (diff === "medium") {
    const r = rng.next();
    if (r < 0.35) {
      const L = rng.int(3, 5), s = rng.int(3, 7);
      const ans = Array.from({ length: L }, (_, i) => s ** i).reduce((a, b) => a + b, 0);
      if (ans > 3000) return genStructure("medium", rng);
      return {
        prompt: `${firm} has **${L} levels of hierarchy**: one chief executive at the top, and every manager has a **span of control of ${s}**. How many people work at ${firm} in total, counting every level?`,
        answerType: "number", answer: ans, tolerance: 0,
        explanation: `1. Each level has ${s} times as many people as the one above.\n2. People on each level: ${Array.from({ length: L }, (_, i) => s ** i).join(", ")}.\n3. Add the levels: ${Array.from({ length: L }, (_, i) => s ** i).join(" + ")} = **${ans}**.`,
        hints: STRUCT_HINTS.levels,
        given: [{ label: "_s", value: s }, { label: "_levels", value: L }],
        params: { diff, kind: "total", L, s },
      };
    }
    if (r < 0.65) {
      const len = rng.int(5, 7);
      const chain = CHAIN.slice(0, len);
      const i = rng.int(0, len - 3);
      const j = rng.int(i + 2, len - 1);
      return {
        prompt: `The **chain of command** at ${firm}, from top to bottom, is: ${chain.join(" → ")}. An instruction from the ${chain[i].toLowerCase()} is passed down the chain to a ${chain[j].toLowerCase()}. How many people pass it on in between (not counting the sender or the receiver)?`,
        answerType: "number", answer: j - i - 1, tolerance: 0,
        explanation: `1. Find the ${chain[i].toLowerCase()} (position ${i + 1}) and the ${chain[j].toLowerCase()} (position ${j + 1}) in the chain.\n2. Count only the roles strictly between them: ${chain.slice(i + 1, j).join(", ")}.\n3. That is ${j} − ${i} − 1 = **${j - i - 1}** ${j - i - 1 === 1 ? "person" : "people"}.`,
        hints: ["Find the sender and receiver in the chain, then count only the roles strictly between them."],
        params: { diff, kind: "chain", len, i, j },
      };
    }
    const L1 = rng.int(3, 7);
    let L2 = rng.int(3, 7);
    if (L2 === L1) L2 = L1 === 3 ? 4 : L1 - 1;
    const sA = L1 > L2 ? rng.int(3, 5) : rng.int(8, 12);
    const sB = L1 > L2 ? rng.int(8, 12) : rng.int(3, 5);
    const taller = L1 > L2;
    const correct = [taller ? "Taller" : "Flatter", taller ? "Narrower" : "Wider", taller ? "Slower" : "Faster"];
    const cands = [];
    for (const a of ["Taller", "Flatter"]) for (const b of ["Narrower", "Wider"]) for (const c of ["Slower", "Faster"]) cands.push([a, b, c]);
    // Two values per column leave too few rows for "No correct answer" to be right: decoy only.
    const e0 = drawSurprise(rng);
    const esc = { nca: false, decoy: e0.decoy || (e0.nca ? NCA : null) };
    return {
      prompt: `${firm} has **${L1} levels** of hierarchy and managers with an average span of control of **${sA}**. A rival has **${L2} levels** and an average span of **${sB}**. Compared with the rival, describe ${firm}'s structure and how quickly messages pass from top to bottom.`,
      // Plausible: structure and spans agree with each other (tall/narrow, flat/wide); the speed of
      // communication is where a learner may still slip.
      ...segChoice(["Structure", "Spans of control", "Communication"], correct, cands, rng, diff, [], (t) => (t[0] === "Taller") === (t[1] === "Narrower"), esc),
      explanation: `1. Structure column: ${L1} levels against ${L2} makes ${firm} **${correct[0].toLowerCase()}**.\n2. Spans column: ${sA} against ${sB} is **${correct[1].toLowerCase()}**.\n3. Communication column: ${taller ? "more" : "fewer"} layers means messages pass through ${taller ? "more" : "fewer"} people, so it is **${correct[2].toLowerCase()}**.\n4. Rows that mix tall with wide spans (or flat with narrow) fail the first two columns.${stepAdd(5, segEscLine(esc, correct[2], "Communication"))}`,
      hints: ["Compare the number of levels first, then the spans.", "Each extra layer is another person a message has to pass through."],
      params: { diff, kind: "compare", L1, L2, sA, sB },
    };
  }
  if (diff === "hard") {
    const hk = rng.next();
    if (hk < 0.4) return genSpanCheck(diff, rng, firm);
    if (hk < 0.7) {
      const M = rng.int(3, 8), K = rng.int(3, 6), W = rng.int(4, 9);
      return {
        prompt: `${firm} has 1 chief executive, **${M} managers** who report to the chief executive, **${K} supervisors** under each manager, and **${W} workers** under each supervisor. It **delayers** by removing every supervisor job; the workers now report straight to the managers.`,
        answerType: "multi",
        parts: [
          { id: "cut", label: "Jobs cut", ask: "How many supervisor jobs are removed?", answerType: "number", answer: M * K, tolerance: 0, hint: "Every manager had the same number of supervisors." },
          { id: "span", label: "New span", ask: "What is each manager's new span of control?", answerType: "number", answer: K * W, tolerance: 0, hint: "Each manager now has all the workers who used to report to that manager's supervisors." },
          { id: "levels", label: "Levels", ask: "How many levels of hierarchy are there now?", answerType: "number", answer: 3, tolerance: 0, hint: "Count the layers left: who is at the top, in the middle and at the bottom?" },
        ],
        explanation: `1. Supervisor jobs removed: ${M} managers × ${K} supervisors = **${M * K}**.\n2. Each manager now leads all the workers of ${K} supervisors: ${K} × ${W} = **${K * W}**.\n3. Levels left: chief executive, managers, workers = **3** (one fewer than before).`,
        given: [{ label: "_managers", value: M }, { label: "_supervisors", value: K }, { label: "_workers", value: W }],
        params: { diff, kind: "delayer", M, K, W },
      };
    }
    const s = rng.int(3, 6), L = rng.int(3, 5);
    const W = s ** (L - 1);
    if (W > 1300) return genStructure("hard", rng);
    const managers = Array.from({ length: L - 1 }, (_, i) => s ** i).reduce((a, b) => a + b, 0);
    return {
      prompt: `${firm} has **${W} front-line staff** on the bottom level. Every manager above them has a **span of control of exactly ${s}**, all the way up to a single chief executive. How many managers (every level above the front-line staff, including the chief executive) does ${firm} have?`,
      answerType: "number", answer: managers, tolerance: 0,
      explanation: `1. Work upwards: each level above has the level below ÷ ${s}.\n2. Starting from ${W} staff, divide by ${s} each time: ${Array.from({ length: L - 1 }, (_, i) => W / s ** (i + 1)).join(", ")} (the last is the chief executive).\n3. Total managers = ${Array.from({ length: L - 1 }, (_, i) => W / s ** (i + 1)).join(" + ")} = **${managers}**.`,
      hints: ["The level above the front-line staff has (staff ÷ span) managers.", "Keep dividing by the span until you reach 1 person, then add up every level above the staff."],
      given: [{ label: "_staff", value: W }, { label: "_s", value: s }],
      params: { diff, kind: "managers", W, s },
    };
  }
  // expert: working backwards from a maximum span
  if (rng.next() < 0.55) {
    const s = rng.int(3, 8);
    let W = rng.int(40, 900);
    if (W % s === 0) W += 1;
    const levels = [W];
    while (levels[levels.length - 1] > 1) levels.push(Math.ceil(levels[levels.length - 1] / s));
    const above = levels[1];
    const total = levels.slice(1).reduce((a, b) => a + b, 0);
    return {
      prompt: `${firm} is planning a new division with **${W} front-line staff**. No manager may have **more than ${s}** direct reports, and the structure ends in a single head of division. Use as few managers as possible on every level.`,
      answerType: "multi",
      parts: [
        { id: "above", label: "First level", ask: "How many managers are needed on the level directly above the front-line staff?", answerType: "number", answer: above, tolerance: 0, hint: `Divide the staff by the maximum span and round **up**: nobody may have more than ${s} reports.` },
        { id: "levels", label: "Levels", ask: "How many levels of hierarchy are there, counting the front-line staff and the head?", answerType: "number", answer: levels.length, tolerance: 0, hint: "Repeat the divide-and-round-up step until one person is left, then count the levels." },
        { id: "total", label: "Managers", ask: "How many managers are there in total, including the head?", answerType: "number", answer: total, tolerance: 0, hint: "Add the people on every level above the front-line staff." },
      ],
      explanation: `1. Divide by the maximum span ${s} and round up at each level: ${levels.join(" → ")}.\n2. Level above the staff: ${W} ÷ ${s}, rounded up = **${above}** managers.\n3. Levels (staff, managers…, head): **${levels.length}**.\n4. Managers in total: ${levels.slice(1).join(" + ")} = **${total}**.`,
      given: [{ label: "_staff", value: W }, { label: "_maxspan", value: s }],
      params: { diff, kind: "plan", W, s },
    };
  }
  const M = rng.int(6, 16);
  const s = rng.int(5, 9);
  const staff = M * s;
  const divisors = [];
  for (let d = 2; d < M; d++) if (staff % d === 0 && staff / d !== s) divisors.push(d);
  if (!divisors.length) return genStructure("expert", rng);
  const M2 = rng.pick(divisors);
  const newSpan = staff / M2;
  const limit = rng.pick([8, 10, 12, 15]);
  const within = newSpan <= limit;
  return {
    prompt: `${firm} has **${M} team managers**, each with a span of control of **${s}** staff. To cut costs it reorganises to **${M2} team managers**, sharing the same staff equally. Its HR policy says no manager should have more than **${limit}** direct reports.`,
    answerType: "multi",
    parts: [
      { id: "staff", label: "Staff", ask: "How many staff report to the team managers in total?", answerType: "number", answer: staff, tolerance: 0, hint: "Managers × span of control." },
      { id: "span", label: "New span", ask: "What is each team manager's new span of control?", answerType: "number", answer: newSpan, tolerance: 0, hint: "Share the same staff between the new number of managers." },
      { id: "ok", label: "Policy", ask: "Does the new structure meet the HR policy?", answerType: "choice", answer: within ? "Yes" : "No", choices: ["Yes", "No"], hint: `Compare the new span with ${limit}.` },
    ],
    explanation: `1. Staff: ${M} × ${s} = **${staff}**.\n2. New span: ${staff} ÷ ${M2} = **${newSpan}**.\n3. Compare with the limit: ${newSpan} is ${within ? "within" : "above"} ${limit}, so the answer is **${within ? "Yes" : "No"}**.`,
    given: [{ label: "_managers", value: M }, { label: "_span", value: s }, { label: "_new", value: M2 }],
    params: { diff, kind: "reorg", M, s, M2, limit },
  };
}

// ---------------------------------------------------------------------------------------------
// Porter's generic strategies

const STRATS = ["Cost leadership", "Differentiation", "Cost focus", "Differentiation focus"];
const SCOPES = ["Broad", "Narrow"];
const ADVS = ["Lower cost", "Uniqueness"];
// Strategy index = scope index * 2 + advantage index.
// Plausible (scope | advantage | strategy): the strategy named fits at least one of the stated
// attributes, i.e. it is at most one axis away from the (scope, advantage) pair.
const strategyNear = (t) => {
  const i = STRATS.indexOf(t[2]);
  return i >= 0 && (SCOPES[i >> 1] === t[0] ? 0 : 1) + (ADVS[i & 1] === t[1] ? 0 : 1) <= 1;
};
const PORTER_FIRMS = {
  "Cost leadership": [
    "sells basic groceries to shoppers across the whole country at the lowest prices, using huge bulk orders",
    "runs a no-frills airline on many routes, keeping costs down with one aircraft type and online-only booking",
    "makes standard office paper for every kind of customer in very large, highly automated factories",
    "offers cheap everyday clothing to the mass market, with costs kept low by a lean supply chain",
  ],
  Differentiation: [
    "sells smartphones to the whole market with a premium design and features rivals lack, at a higher price",
    "runs a nationwide coffee chain known for its distinctive stores and service, charging more than rivals",
    "makes cars for all kinds of drivers, famous for reliability and style, priced above competitors",
    "sells sportswear to the mass market with a strong brand and unique fabric technology",
  ],
  "Cost focus": [
    "sells very cheap, basic furniture only to students in university towns",
    "offers the lowest-priced car insurance, but only to drivers aged over 60",
    "runs budget hostels aimed only at backpackers, with minimal facilities",
    "supplies low-cost cleaning products only to small local cafés",
  ],
  "Differentiation focus": [
    "makes handmade racing bikes only for professional cyclists, at very high prices",
    "sells luxury watches to a small group of wealthy collectors",
    "runs a high-end clinic offering bespoke fitness plans only to elite athletes",
    "produces premium left-handed golf clubs with custom fitting",
  ],
};
const porterHints = [
  "Porter's two questions: is the target market **broad** (the whole market) or **narrow** (a niche)? Is the advantage **lower cost** or **uniqueness** (differentiation)?",
  "Broad + lower cost = cost leadership; broad + uniqueness = differentiation; narrow + lower cost = cost focus; narrow + uniqueness = differentiation focus.",
];

const pct = (a, b) => Math.round(((a - b) / b) * 1000) / 10;

function porterData(rng, allowStuck, base) {
  const avgCost = base ? base.avgCost : rng.int(20, 80);
  const avgPrice = base ? base.avgPrice : avgCost + rng.int(5, 30);
  const segs = base ? base.segs : rng.int(4, 8);
  const narrow = rng.next() < 0.5;
  const kind = allowStuck && !narrow && rng.next() < 0.3 ? "stuck" : rng.next() < 0.5 ? "cost" : "diff";
  let cost, price;
  if (kind === "cost") {
    cost = Math.round(avgCost * (rng.int(65, 85) / 100));
    price = Math.round(avgPrice * (rng.int(85, 100) / 100));
  } else if (kind === "diff") {
    cost = Math.round(avgCost * (rng.int(100, 120) / 100));
    price = Math.round(avgPrice * (rng.int(125, 160) / 100));
  } else {
    cost = Math.round(avgCost * (rng.int(96, 104) / 100));
    price = Math.round(avgPrice * (rng.int(95, 105) / 100));
  }
  return { avgCost, avgPrice, segs, served: narrow ? 1 : segs, cost, price };
}

// Independent rule (also used by verify()).
function porterRule(d) {
  const costAdv = d.cost <= d.avgCost * 0.9;
  const priceAdv = d.price >= d.avgPrice * 1.15;
  const scope = d.served === d.segs ? "Broad" : d.served === 1 ? "Narrow" : null;
  if (costAdv === priceAdv || !scope) return null;
  return { scope, adv: costAdv ? "Lower cost" : "Uniqueness" };
}

const STUCK = "Stuck in the middle", HYBRID = "Hybrid (both advantages)";
const PORTER_POOL = [...STRATS, STUCK, HYBRID];
const SCOPE_TXT = "Serving all segments is a broad scope and serving only 1 is narrow. A broad firm with neither advantage is **stuck in the middle**.";
// Strategy from the stated rule, "Stuck in the middle", or null (both advantages, or narrow with neither).
function porterLabel(d) {
  const r = porterRule(d);
  if (r) return STRATS[SCOPES.indexOf(r.scope) * 2 + ADVS.indexOf(r.adv)];
  const neither = d.cost > d.avgCost * 0.9 && d.price < d.avgPrice * 1.15;
  return neither && d.served === d.segs ? STUCK : null;
}
const halfStep = (x) => Math.abs(Math.abs((x * 10) % 1) - 0.5) < 1e-6;
const round1 = (x) => Math.round(x * 10) / 10;
const signed = (x) => { const r = round1(x); return `${r > 0 ? "+" : ""}${r}`; };
function porterText(d, who) {
  return `${who}: unit cost **$${d.cost}** (industry average $${d.avgCost}), price **$${d.price}** (industry average $${d.avgPrice}), sells to **${d.served === d.segs ? `all ${d.segs}` : `only 1 of the ${d.segs}`}** customer segments.`;
}
const RULE_TXT = "Treat a unit cost at least 10% below the industry average as a cost advantage, and a price at least 15% above the average (for features buyers value) as uniqueness.";

function genPorter(diff, rng) {
  const firm = rng.pick(FIRMS);
  if (diff === "easy") {
    if (rng.next() < 0.5) {
      const strat = rng.pick(STRATS);
      const idx = rng.int(0, 3);
      return {
        prompt: `${firm} ${PORTER_FIRMS[strat][idx]}. Which of **Porter's generic strategies** is it following?`,
        answerType: "choice", choices: rng.shuffle(STRATS.slice()), answer: strat,
        explanation: `1. Ask the two Porter questions: is the market broad or narrow, and is the advantage lower cost or uniqueness?\n2. Here the scope is **${strat.startsWith("Cost leadership") || strat === "Differentiation" ? "broad" : "narrow"}** and the advantage is **${strat.startsWith("Cost") ? "lower cost" : "uniqueness"}**.\n3. That pair is **${strat.toLowerCase()}**; the other three each get one answer wrong.`,
        hints: porterHints.slice(0, 1),
        params: { diff, kind: "pdesc", strat, idx },
      };
    }
    const sc = rng.int(0, 1), ad = rng.int(0, 1);
    const scopeTxt = sc === 0 ? rng.pick(["the whole market", "every type of customer", "the mass market"]) : rng.pick(["one small niche", "a single narrow segment", "one specialist group of buyers"]);
    const advTxt = ad === 0 ? rng.pick(["having the lowest costs", "being cheaper to run than any rival", "keeping costs below competitors'"]) : rng.pick(["offering something unique that buyers will pay more for", "standing out with distinctive features", "a premium product that rivals cannot copy"]);
    const strat = STRATS[sc * 2 + ad];
    return {
      prompt: `Using **Porter's generic strategies**: ${firm} targets ${scopeTxt} and competes by ${advTxt}. Which strategy is this?`,
      answerType: "choice", choices: rng.shuffle(STRATS.slice()), answer: strat,
      explanation: `1. Scope: **${SCOPES[sc].toLowerCase()}**.\n2. Advantage: **${ADVS[ad].toLowerCase()}**.\n3. Broad + lower cost = cost leadership; broad + uniqueness = differentiation; narrow + lower cost = cost focus; narrow + uniqueness = differentiation focus.\n4. So: **${strat}**.`,
      hints: porterHints,
      params: { diff, kind: "pattr", sc, ad },
    };
  }
  const cands = [];
  for (const s of SCOPES) for (const a of ADVS) for (const t of STRATS) cands.push([s, a, t]);
  const cols = ["Market scope", "Advantage", "Strategy"];
  if (diff === "medium") {
    const strat = rng.pick(STRATS);
    const idx = rng.int(0, 3);
    const si = STRATS.indexOf(strat);
    const correct = [SCOPES[si >> 1], ADVS[si & 1], strat];
    const esc = drawSurprise(rng);
    return {
      prompt: `${firm} ${PORTER_FIRMS[strat][idx]}. Analyse it with **Porter's generic strategies**: its market scope, its source of competitive advantage, and the strategy.`,
      ...segChoice(cols, correct, cands, rng, diff, [], strategyNear, esc),
      explanation: `1. Scope column: the description shows a **${correct[0].toLowerCase()}** market.\n2. Advantage column: it competes on **${correct[1].toLowerCase()}**.\n3. Strategy column: ${correct[0].toLowerCase()} + ${correct[1].toLowerCase()} = **${strat.toLowerCase()}**.\n4. A row whose strategy does not match its own scope and advantage columns fails.${stepAdd(5, segEscLine(esc, strat, "Strategy"))}`,
      hints: porterHints,
      params: { diff, kind: "pdesc3", strat, idx },
    };
  }
  if (diff === "hard") {
    // Ticket 034: cost and price gaps as numbers, then the strategy, with escape options. In
    // "nei" questions the number of segments the firm serves is left out.
    const mode = drawMode(rng);
    const d = porterData(rng, mode !== "nei");
    const label = porterLabel(d);
    const cp = ((d.cost - d.avgCost) / d.avgCost) * 100, pp = ((d.price - d.avgPrice) / d.avgPrice) * 100;
    if (!label || (mode === "nei" && label === STUCK) || halfStep(cp) || halfStep(pp)) return genPorter("hard", rng);
    const truth = mode === "nei" ? null : label;
    const cpT = signed(cp), ppT = signed(pp);
    const adv = d.cost * 10 <= d.avgCost * 9 ? "Lower cost" : d.price * 100 >= d.avgPrice * 115 ? "Uniqueness" : null;
    const scope = d.served === 1 ? "narrow" : "broad";
    const given = `cost ${cpT}%, price ${ppT}%, ${scope} scope`;
    const c = escapeChoice(rng, mode, truth, PORTER_POOL, (o) => escapeWhy(o, mode, truth, given)
      || (mode === "nei" ? "This guesses a strategy, but how many segments the firm serves is not given, and the scope depends on it." : o === HYBRID ? `The thresholds give at most one advantage here (${given}).` : `With ${given}, the rule does not give ${o.toLowerCase()}.`));
    return {
      prompt: `Industry data. ${mode === "nei" ? `${firm}: unit cost **$${d.cost}** (industry average $${d.avgCost}), price **$${d.price}** (industry average $${d.avgPrice}). The industry has ${d.segs} customer segments.` : porterText(d, firm)} ${RULE_TXT} ${SCOPE_TXT}`,
      answerType: "multi",
      parts: [
        { id: "cost", label: "Cost", ask: "Unit cost difference from the industry average, in % (negative if below). Round to 1 decimal place.", answerType: "number", answer: round1(cp), tolerance: 0.05, hint: "(firm's cost − average) ÷ average × 100." },
        { id: "price", label: "Price", ask: "Price difference from the industry average, in % (negative if below). Round to 1 decimal place.", answerType: "number", answer: round1(pp), tolerance: 0.05, hint: "(firm's price − average) ÷ average × 100." },
        { id: "strat", label: "Strategy", ask: "Which of Porter's generic strategies fits?", ...c, hint: `${porterHints[1]} ${escapeHint}` },
      ],
      explanation: `1. Cost: (${d.cost} − ${d.avgCost}) ÷ ${d.avgCost} × 100 = **${cpT}%**.\n2. Price: (${d.price} − ${d.avgPrice}) ÷ ${d.avgPrice} × 100 = **${ppT}%**.\n3. Advantage (cost at least 10% below, or price at least 15% above): **${adv ? adv.toLowerCase() : "neither"}**.\n4. ${mode === "nei" ? `Scope: the number of segments ${firm} serves is not given; serving all ${d.segs} would make it ${STRATS[ADVS.indexOf(adv)].toLowerCase()}, serving 1 ${STRATS[2 + ADVS.indexOf(adv)].toLowerCase()}.` : `Scope: it serves ${d.served === d.segs ? "all" : "only 1 of the"} ${d.segs} segments, so **${scope}**: the strategy is **${label.toLowerCase()}**.`}\n5. ${escapeLine(mode, truth, c.choices, "the number of segments the firm serves")}`,
      given: [{ label: "_cost", value: d.cost }, { label: "_avgcost", value: d.avgCost }, { label: "_price", value: d.price }, { label: "_avgprice", value: d.avgPrice }],
      params: { diff, kind: "pdata2", ...d, served: mode === "nei" ? null : d.served },
    };
  }
  // expert: two firms, one may be stuck in the middle; Firm B's part has escape options (ticket 034)
  const mode = drawMode(rng);
  const a = porterData(rng, false);
  const b = porterData(rng, mode !== "nei", a);
  const la = porterLabel(a), lb = porterLabel(b);
  const exact = ((a.avgCost - a.cost) / a.avgCost) * 100;
  if (!la || la === STUCK || !lb || (mode === "nei" && lb === STUCK) || halfStep(exact)) return genPorter("expert", rng);
  const gap = round1(exact);
  const opts = [...STRATS, STUCK, HYBRID];
  const truthB = mode === "nei" ? null : lb;
  const bTxt = mode === "nei" ? `**Firm B**: unit cost **$${b.cost}** (industry average $${b.avgCost}), price **$${b.price}** (industry average $${b.avgPrice}).` : porterText(b, "**Firm B**");
  const givenB = `cost ${signed(((b.cost - b.avgCost) / b.avgCost) * 100)}%, price ${signed(((b.price - b.avgPrice) / b.avgPrice) * 100)}%, ${b.served === 1 ? "narrow" : "broad"} scope`;
  const cb = escapeChoice(rng, mode, truthB, PORTER_POOL, (o) => escapeWhy(o, mode, truthB, givenB)
    || (mode === "nei" ? "This guesses a strategy, but how many segments Firm B serves is not given, and the scope depends on it." : `Firm B has ${givenB}; the rule does not give ${o.toLowerCase()}.`));
  return {
    prompt: `Two firms in the same industry (unit cost average $${a.avgCost}, price average $${a.avgPrice}, ${a.segs} customer segments).\n\n- ${porterText(a, "**Firm A**")}\n- ${bTxt}\n\n${RULE_TXT} ${SCOPE_TXT}`,
    answerType: "multi",
    parts: [
      { id: "gap", label: "Cost gap", ask: "How far below the industry average is Firm A's unit cost, in %? (Negative if above.) Round to 1 decimal place.", answerType: "number", answer: gap, tolerance: 0.05, hint: "(average − Firm A's cost) ÷ average × 100." },
      { id: "a", label: "Firm A", ask: "Which strategy is Firm A following?", answerType: "choice", answer: la, choices: opts.slice(), hint: "Check Firm A's cost, price and scope against the stated thresholds." },
      { id: "b", label: "Firm B", ask: "Which strategy is Firm B following?", ...cb, hint: `Does Firm B have either advantage, and what is its scope? ${escapeHint}` },
    ],
    explanation: `1. Firm A's cost gap: (${a.avgCost} − ${a.cost}) ÷ ${a.avgCost} × 100 ≈ **${gap}%** below average.\n2. Firm A: cost ${signed(-exact)}% and price ${signed(((a.price - a.avgPrice) / a.avgPrice) * 100)}% against the averages, ${a.served === 1 ? "narrow" : "broad"}: **${la}**.\n3. Firm B: cost ${signed(((b.cost - b.avgCost) / b.avgCost) * 100)}% and price ${signed(((b.price - b.avgPrice) / b.avgPrice) * 100)}% against the averages, ${mode === "nei" ? "segments served not given" : `${b.served === 1 ? "narrow" : "broad"}: **${lb}**`}.\n4. Firm B: ${escapeLine(mode, truthB, cb.choices, "the number of segments Firm B serves")}`,
    given: [{ label: "_avgcost", value: a.avgCost }, { label: "_avgprice", value: a.avgPrice }, { label: "_costA", value: a.cost }, { label: "_costB", value: b.cost }, { label: "_priceA", value: a.price }, { label: "_priceB", value: b.price }],
    params: { diff, kind: "ptwo", a, b: { ...b, served: mode === "nei" ? null : b.served } },
  };
}

// ---------------------------------------------------------------------------------------------

export function generate({ subtopic, difficulty, rng }) {
  checkDifficulty(difficulty);
  switch (subtopic) {
    case "motivation": if (difficulty === "expert") break; return genMotivation(difficulty, rng);
    case "leadership": if (difficulty === "expert") break; return genLeadership(difficulty, rng);
    case "structure": return genStructure(difficulty, rng);
    case "porter": return genPorter(difficulty, rng);
  }
  throw new Error(`unknown subtopic/difficulty ${subtopic}/${difficulty}`);
}

// ---------------------------------------------------------------------------------------------
// verify(): independent rule tables

// Maslow keywords by level (bottom to top), and Herzberg's lists, written separately from MOT_ITEMS.
const V_MASLOW = { pay: 1, breaks: 1, meals: 1, contract: 2, ppe: 2, pension: 2, colleagues: 3, socials: 3, praise: 4, award: 4, promotion: 4, office: 4, creative: 5, training: 5 };
const V_HYGIENE = new Set(["pay", "breaks", "contract", "ppe", "pension", "colleagues", "office", "supervision", "policy"]);
const V_MOTIVATOR = new Set(["praise", "award", "promotion", "creative", "training", "responsibility", "achievement"]);
const V_LEVEL = ["", "Physiological", "Safety", "Social", "Esteem", "Self-actualisation"];
const vHerz = (id) => (V_HYGIENE.has(id) ? "Hygiene factor" : V_MOTIVATOR.has(id) ? "Motivator" : null);
const V_WHO = { Autocratic: "Manager alone, orders only", Paternalistic: "Manager, staff welfare first", Democratic: "Manager with team input", "Laissez-faire": "Team members themselves" };
const V_COMM = { Autocratic: "One-way, top down", Paternalistic: "Top down, with explanation", Democratic: "Two-way, with discussion", "Laissez-faire": "Little direction given" };
const V_VIEW = { Autocratic: "Theory X", Democratic: "Theory Y", "Laissez-faire": "Theory Y" };
const V_STRAT = { "Broad|Lower cost": "Cost leadership", "Broad|Uniqueness": "Differentiation", "Narrow|Lower cost": "Cost focus", "Narrow|Uniqueness": "Differentiation focus" };
const V_ATTR = Object.fromEntries(Object.entries(V_STRAT).map(([k, v]) => [v, k.split("|")]));

function vPorter(d) {
  const costAdv = d.cost * 10 <= d.avgCost * 9;
  const priceAdv = d.price * 100 >= d.avgPrice * 115;
  if (costAdv && priceAdv) return undefined;
  const scope = d.served === 1 ? "Narrow" : d.served === d.segs ? "Broad" : undefined;
  if (!scope) return undefined;
  if (!costAdv && !priceAdv) return scope === "Broad" ? "Stuck in the middle" : undefined;
  return V_STRAT[`${scope}|${costAdv ? "Lower cost" : "Uniqueness"}`];
}

// "Not enough information" checks: the label must change with the missing input (null), else the
// label itself; undefined = a broken question.
function vPorterOrMissing(d) {
  if (d.served !== null) return vPorter(d) ?? undefined;
  const broad = vPorter({ ...d, served: d.segs }), narrow = vPorter({ ...d, served: 1 });
  return broad && narrow && broad !== narrow ? null : undefined;
}
function vLogLabel(n, alone, welfare, vote, staff) {
  if (2 * alone > n) return welfare ? "Paternalistic" : "Autocratic";
  if (2 * vote > n) return "Democratic";
  if (2 * staff > n) return "Laissez-faire";
  return "Mixed";
}
function vLog(p) {
  if (p.vote === null || p.staff === null) {
    const rest = p.N - p.alone, seen = new Set();
    for (let v = 1; v < rest; v++) seen.add(vLogLabel(p.N, p.alone, p.welfare, v, rest - v));
    return seen.size > 1 ? null : undefined;
  }
  if (p.alone + p.vote + p.staff !== p.N || p.vote < 1 || p.staff < 1) return undefined;
  return vLogLabel(p.N, p.alone, p.welfare, p.vote, p.staff);
}
const V_EXIT = { pay: "H", supervision: "H", conditions: "H", security: "H", policy: "H", promotion: "M", recognition: "M", responsibility: "M", growth: "M" };
const V_PLAN = ["Hygiene factors first: removes dissatisfaction", "Motivators first: increases motivation", "Both together: less dissatisfaction, more motivation"];
function vExitLabel(h, total) {
  const pc = (h / total) * 100;
  return pc >= 60 - 1e-9 ? V_PLAN[0] : pc <= 40 + 1e-9 ? V_PLAN[1] : V_PLAN[2];
}
function vExit(h, named, total) {
  if (total === null) {
    const seen = new Set();
    for (let r = 1; r <= 400; r++) seen.add(vExitLabel(h, named + r));
    return seen.size > 1 ? null : undefined;
  }
  return total >= named && total > 0 ? vExitLabel(h, total) : undefined;
}
function vSpan(p) {
  if (!Array.isArray(p.parts) || p.parts.some((x) => !(x >= 3))) return undefined;
  const w = p.parts.reduce((a, b) => a + b, 0);
  const band = (m) => (w / m > p.hi ? "Too wide: add managers" : w / m < p.lo ? "Too narrow: delayer" : "Within policy: no change");
  if (p.M === null) {
    const seen = new Set();
    for (let m = 1; m <= w; m++) seen.add(band(m));
    return seen.size > 1 ? null : undefined;
  }
  return p.M >= 1 ? band(p.M) : undefined;
}

function expected(p) {
  switch (p.kind) {
    case "maslow": return V_MASLOW[p.item] ? [V_LEVEL[V_MASLOW[p.item]]] : null;
    case "herz": return vHerz(p.item) ? [vHerz(p.item)] : null;
    case "herzeffect": {
      const h = vHerz(p.item);
      return h ? [h, h === "Motivator" ? "Increases motivation" : "Removes dissatisfaction"] : null;
    }
    case "unmet": {
      const hits = UNMET.filter((u) => u[0] === p.text);
      return hits.length === 1 ? [V_LEVEL[hits[0][1] + 1]] : null;
    }
    case "maslowstep": return [V_LEVEL[p.met + 1 + (p.up ? 1 : 0)]];
    case "both": return V_MASLOW[p.item] && vHerz(p.item) ? [V_LEVEL[V_MASLOW[p.item]], vHerz(p.item)] : null;
    case "pickmotivator": {
      const mots = p.items.filter((id) => vHerz(id) === "Motivator");
      // 4–6 listed changes with one motivator, or none ("No correct answer" must then be listed).
      if (mots.length > 1 || p.items.length < 4 || p.items.length > 6) return null;
      if (!mots.length) return ["(no motivator listed)"];
      const t = MOT_ITEMS.find((x) => x.id === mots[0]).text;
      return [t[0].toUpperCase() + t.slice(1)];
    }
    case "style": return STYLE_BEHAVIOUR[p.style]?.[p.idx] ? [p.style] : null;
    case "mcg": return [p.y ? "Theory Y" : "Theory X"];
    case "mcgstyle": return p.y ? ["Theory Y", "Democratic"] : ["Theory X", "Autocratic"];
    case "stylewho": return [p.style, V_WHO[p.style]];
    case "styleview": return V_VIEW[p.style] ? [p.style, V_VIEW[p.style]] : null;
    case "style3": return [p.style, V_WHO[p.style], V_COMM[p.style]];
    case "tallflat": return p.L1 > p.L2 ? ["Taller", "Narrower"] : ["Flatter", "Wider"];
    case "compare": {
      if ((p.L1 > p.L2) !== (p.sA < p.sB)) return null;
      return p.L1 > p.L2 ? ["Taller", "Narrower", "Slower"] : ["Flatter", "Wider", "Faster"];
    }
    case "pdesc": return PORTER_FIRMS[p.strat]?.[p.idx] ? [p.strat] : null;
    case "pattr": return [V_STRAT[`${["Broad", "Narrow"][p.sc]}|${["Lower cost", "Uniqueness"][p.ad]}`]];
    case "pdesc3": return [...V_ATTR[p.strat], p.strat];
    case "pdata": {
      const s = vPorter(p);
      return s && V_ATTR[s] ? [...V_ATTR[s], s] : null;
    }
    default: return null;
  }
}

function numEq(a, b, tol = 0) {
  const n = typeof a === "number" ? a : Number(String(a).trim());
  return Number.isFinite(n) && Math.abs(n - b) <= tol + 1e-9;
}

function multiExpected(p) {
  switch (p.kind) {
    case "delayer": return { cut: p.M * p.K, span: p.K * p.W, levels: 3 };
    case "plan": {
      // Brute force: the fewest managers on each level is the smallest m with m × s ≥ people below.
      let below = p.W, levels = 1, total = 0, above = null;
      while (below > 1) {
        let m = 1;
        while (m * p.s < below) m++;
        if (above === null) above = m;
        total += m; levels++; below = m;
      }
      return { above, levels, total };
    }
    case "reorg": {
      const staff = p.M * p.s;
      if (staff % p.M2 !== 0) return null;
      const span = staff / p.M2;
      return { staff, span, ok: span <= p.limit ? "Yes" : "No" };
    }
    case "ptwo": {
      const sa = vPorter(p.a), sb = vPorterOrMissing(p.b);
      if (!sa || sb === undefined || sa === "Stuck in the middle") return null;
      return { gap: ((p.a.avgCost - p.a.cost) / p.a.avgCost) * 100, a: sa, b: { escape: sb } };
    }
    case "pdata2": {
      const sb = vPorterOrMissing(p);
      if (sb === undefined) return null;
      return { cost: ((p.cost - p.avgCost) / p.avgCost) * 100, price: ((p.price - p.avgPrice) / p.avgPrice) * 100, strat: { escape: sb } };
    }
    case "dlog": {
      if (![20, 25, 50].includes(p.N) || !(p.alone >= 1)) return null;
      return { alone: (p.alone / p.N) * 100, style: { escape: vLog(p) } };
    }
    case "exit": {
      if (!Array.isArray(p.reasons) || p.reasons.length !== p.counts?.length) return null;
      let h = 0, named = 0;
      for (let i = 0; i < p.reasons.length; i++) {
        if (!V_EXIT[p.reasons[i]]) return null;
        named += p.counts[i];
        if (V_EXIT[p.reasons[i]] === "H") h += p.counts[i];
      }
      return { hyg: h, plan: { escape: vExit(h, named, p.total) } };
    }
    default: return null;
  }
}

export function verify(question, answer) {
  const p = question && question.params;
  if (!p) return false;
  if (question.answerType === "multi") {
    const exp = multiExpected(p);
    const parts = question.parts;
    if (!exp || !Array.isArray(parts) || !answer || typeof answer !== "object") return false;
    if (parts.length !== Object.keys(exp).length) return false;
    return parts.every((pt) => {
      if (!(pt.id in exp)) return false;
      const want = exp[pt.id];
      const v = answer[pt.id];
      if (pt.answerType === "choice") {
        if (want && typeof want === "object" && "escape" in want) {
          const w = escapeWant(want.escape, pt.choices);
          return w !== null && v === w;
        }
        if (!Array.isArray(pt.choices) || pt.choices.filter((c) => c === want).length !== 1) return false;
        return v === want;
      }
      if (pt.id === "gap" || pt.id === "cost" || pt.id === "price") {
        // Rounded to 1 dp; never on a half step.
        const r = Math.round(want * 10) / 10;
        return Math.abs(Math.abs(want * 10 - Math.trunc(want * 10)) - 0.5) > 1e-6 && numEq(v, r, 0.05);
      }
      return numEq(v, want);
    });
  }
  if (question.answerType === "number") {
    switch (p.kind) {
      case "span": return Array.isArray(p.team) && !p.team.includes(p.deeper) && numEq(answer, new Set(p.team).size);
      case "bottom": { let n = 1; for (let i = 1; i < p.L; i++) n *= p.s; return numEq(answer, n); }
      case "total": { let n = 0, lvl = 1; for (let i = 0; i < p.L; i++) { n += lvl; lvl *= p.s; } return numEq(answer, n); }
      case "chain": return p.j > p.i + 1 && p.j < p.len && numEq(answer, p.j - p.i - 1);
      case "managers": {
        let below = p.W, n = 0;
        while (below > 1) { if (below % p.s) return false; below /= p.s; n += below; }
        return numEq(answer, n);
      }
      default: return false;
    }
  }
  if (question.answerType === "choice") {
    if (p.kind === "spancheck") {
      const w = escapeWant(vSpan(p), question.choices);
      return w !== null && answer === w;
    }
    const want = expected(p);
    if (!want) return false;
    if (question.choiceCols && question.choiceCols.length !== want.length) return false;
    const tuples = Array.isArray(question.choices) ? question.choices.map(segsOf) : [];
    if (tuples.some(eqT(want))) return choiceOk(question, answer, eqT(want));
    // "No correct answer": the true label is in no option (nor any Build block of its column), and
    // the escape row keeps the other columns right.
    const L = want.length - 1;
    const labels = new Set(tuples.map((t) => t[L]));
    if (question.choiceCols) for (const [col, v] of Array.isArray(question.extraSegs) ? question.extraSegs : []) if (question.choiceCols.indexOf(col) === L) labels.add(v);
    if (labels.has(want[L])) return false;
    return choiceOk(question, answer, eqT([...want.slice(0, L), "No correct answer"]));
  }
  return false;
}
