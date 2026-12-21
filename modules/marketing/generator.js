// Marketing generator. Uses only the seeded rng passed in by the engine.
// Subtopics: marketing-mix, ansoff, boston, life-cycle, pricing, segmentation. Standard textbook
// frameworks only (4Ps, Ansoff matrix, Boston matrix, product life cycle, pricing strategies,
// segmentation bases), with fictional firms and made-up numbers.
//
// Options that combine two or more facts are segmented choices: `choiceCols` names the columns
// and each choice is an array with one segment per column. Distractors differ from the answer in
// one or two segments, never all of them.
//
// params.kind tells verify() how to recheck. Classification answers are rechecked by looking the
// stated item up in the grouped fact banks (so an item filed under two groups fails), and the
// rule-based ones (Ansoff, Boston, life cycle) are recomputed from the stated conditions.
// All rng draws happen before any hint or explanation text is built.

// ---------------------------------------------------------------------------------------------
// Shared helpers

const SEP = " | ";
const segsOf = (c) => (Array.isArray(c) ? c.map(String) : String(c).split(SEP));
const keyOf = (c) => segsOf(c).join(SEP);

import { fmtGroup } from "../../js/lib/mathutil.js";
const fmt = (n) => fmtGroup(n, 0, 2);
const cash = (n) => (Number.isInteger(n) ? fmt(n) : fmtGroup(n, 2, 2));
const money = (n) => (n < 0 ? `−$${cash(-n)}` : `$${cash(n)}`);
const round1 = (n) => Math.sign(n) * Math.round(Math.abs(n) * 10 + 1e-9) / 10;
const round2 = (n) => Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-9) / 100;
const signed = (n) => (n > 0 ? `+${fmt(n)}%` : n < 0 ? `−${fmt(-n)}%` : "0%");
// A 2-decimal answer must not sit on a half-cent step.
const safe2 = (v) => Math.abs((Math.abs(v * 100) % 1) - 0.5) > 1e-4;
const growTxt = (g) => (g > 0 ? `growing at ${g}% a year` : g < 0 ? `shrinking by ${-g}% a year` : "not growing at all");
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fill = (t, vars) => t.replace(/\{(\w+)\}/g, (_, k) => vars[k]);

// Plausibility tables (ticket 022): what a learner could believe, written from the frameworks.
// Only generation uses them (to prefer convincing wrong options); verify() has its own rules.
const numOf = (s) => parseFloat(String(s).replace(/−/g, "-").replace(/[+%,]/g, ""));
// Classic confusions between the 4Ps (packaging is product or promotion, a sale is price or promotion, ...).
const CONF_P = { Product: ["Promotion", "Place"], Price: ["Promotion"], Place: ["Product", "Promotion"], Promotion: ["Product", "Price"] };
// Classic confusions between segmentation bases.
const CONF_BASE = { Demographic: ["Psychographic", "Geographic"], Geographic: ["Demographic"], Psychographic: ["Demographic", "Behavioural"], Behavioural: ["Psychographic", "Demographic"] };
// A confusion-set column check: the value is the true one or one of its classic confusions.
const nearOf = (conf, truth) => (t) => t.every((v, i) => v === truth[i] || (conf[truth[i]] || []).includes(v));
// Boston axes [high growth, high share]; "one axis off" is a plausible misread of one threshold.
const BCG_AXES = { Star: [1, 1], "Cash cow": [0, 1], "Question mark": [1, 0], Dog: [0, 0] };
const oneAxisOff = (a, b) => (BCG_AXES[a][0] !== BCG_AXES[b][0]) + (BCG_AXES[a][1] !== BCG_AXES[b][1]) <= 1;
// Life-cycle stage that fits a stated sales change (%) and profit under the question's rules.
const stageFits = (chTxt, stage, profit) => {
  const ch = numOf(chTxt);
  if (!Number.isFinite(ch)) return false;
  if (stage === "Introduction") return ch > 0 && profit < 0;
  if (stage === "Growth") return ch >= 15 && profit > 0;
  if (stage === "Maturity") return Math.abs(ch) < 5 && profit > 0;
  return ch <= -5; // Decline
};
// Pricing: strategies a learner mixes up (a high launch price: skimming or premium; a low or
// competitive price: penetration, loss leader or competitive pricing).
const PRICE_GROUP = { "Price skimming": "A", "Premium pricing": "A", "Penetration pricing": "B", "Loss leader": "B", "Competitive pricing": "B" };

// The answer plus up to n − 1 distractors, each differing from it in 1–2 segments (never all).
// `prefer` candidates are tried first (the likeliest mistakes), then random single/double swaps.
// Mixed distances (ticket 022): some distractor differs in 2+ columns and the answer is not the
// strictly most common value in every column; redrawn (same rng) until that holds.
function mixOk(set, answer) {
  const d = (c) => c.filter((v, i) => v !== answer[i]).length;
  if (!set.some((c) => c !== answer && d(c) >= 2)) return false;
  const cnt = (j, v) => set.filter((c) => c[j] === v).length;
  const major = (j) => set.every((c) => c[j] === answer[j] || cnt(j, c[j]) < cnt(j, answer[j]));
  return !answer.every((_, j) => major(j));
}
// Counting attack: the answer is the only option with the highest sum of its values' counts.
function countPick(set, answer) {
  const cnt = (j, v) => set.filter((c) => c[j] === v).length;
  const score = (c) => c.reduce((s, v, j) => s + cnt(j, v), 0);
  const a = score(answer);
  return set.every((c) => c === answer || score(c) < a);
}
// `plaus(tuple)` (optional, local to each question type) marks combinations that make sense together
// (a classic confusion counts). Among sets that pass mixOk, the best set is not solvable by counting,
// has the answer as more than the only plausible option, then has the most plausible distractors;
// random swaps try plausible tuples first.
function segChoices(rng, answer, opts, prefer = [], n = 4, plaus = null) {
  const cols = answer.length;
  const ansPlaus = plaus ? plaus(answer) : false;
  let best = null, bestOk = false, bestScore = -1;
  for (let attempt = 0; attempt < 600; attempt++) {
    const seen = new Set([answer.join(SEP)]);
    const out = [answer];
    let strict = !!plaus && attempt > 0 && attempt < 300; // random swaps: plausible tuples only, until g runs low (and never after 300 failed attempts)
    const add = (c) => {
      if (out.length >= n) return;
      const d = c.filter((v, i) => v !== answer[i]).length;
      if (d < 1 || (cols > 2 && d >= cols) || d > 2) return;
      // Odd attempts leave the last slot free, so a distractor two columns away can break the majority.
      if (strict && (out.length < n - 1 || attempt % 2 === 0) && !plaus(c)) return;
      const k = c.join(SEP);
      if (seen.has(k)) return;
      seen.add(k);
      out.push(c);
    };
    // First try the likeliest mistakes in order; on redraws mix in some random swaps.
    (attempt === 0 ? prefer : rng.shuffle(prefer.slice()).slice(0, rng.int(0, Math.max(0, n - 2)))).forEach(add);
    for (let g = 0; out.length < n && g < 400; g++) {
      if (g === 150) strict = false;
      const k = cols > 2 ? (rng.next() < 0.5 ? 2 : 1) : (rng.next() < 0.5 ? 2 : 1);
      const idx = rng.shuffle([...Array(cols).keys()]).slice(0, k);
      const c = answer.slice();
      for (const i of idx) {
        const alt = opts[i].filter((v) => v !== answer[i]);
        if (alt.length) c[i] = rng.pick(alt);
      }
      add(c);
    }
    if (!best) best = out;
    if (out.length !== n) continue;
    if (!mixOk(out, answer)) { if (!best) best = out; continue; }
    const plausN = plaus ? out.filter((c) => c !== answer && plaus(c)).length : 0;
    const score = (ansPlaus && plausN === 0 ? 0 : 1000) + (countPick(out, answer) ? 0 : 100) + plausN;
    if (!bestOk || score > bestScore) { best = out; bestOk = true; bestScore = score; }
    if (score >= 1100 + (plaus ? n - 1 : 0)) break;
    if (attempt >= 150 && bestScore >= 1000) break;
  }
  return rng.shuffle(best);
}

// The answer plus n − 1 other names from the pool.
function plainChoices(rng, answer, pool, n = 4) {
  const others = rng.shuffle(pool.filter((x) => x !== answer)).slice(0, n - 1);
  return rng.shuffle([answer, ...others]);
}

// Escape options (ticket 034). "Not enough information" is right when a fact the stated rule
// needs is left out (1 in 5 of the kinds that use it); "No correct answer" is right when the true
// label was taken out of the list (1 in 10). Otherwise, in half of the questions, one of the two
// is shown as a decoy. Hard and Expert put escapes only in plain choice parts of multi-part
// questions; Medium segmented questions use a whole escape row (applyMedEsc below).
const NEI = "Not enough information", NCA = "No correct answer";
const ESC = [NEI, NCA];
// Mode for one question: "nei", "nca" or null. One rng draw.
const escMode = (rng) => { const m = rng.next(); return m < 0.2 ? "nei" : m < 0.3 ? "nca" : null; };
// The options for one choice part. Draw order is fixed (show, which, drop, two shuffles) whatever
// the mode. An escape shown beside the labels sometimes replaces one wrong label (drop), so a list
// of three labels plus an escape does not give the answer away.
function escChoices(rng, labels, truth, mode) {
  const show = rng.next() < 0.5, which = rng.next() < 0.5 ? NEI : NCA, drop = rng.next() < 0.5;
  const order = rng.shuffle(labels.slice());
  const esc = mode === "nei" ? NEI : mode === "nca" ? NCA : show ? which : null;
  let ls = labels.slice();
  if (mode === "nca") ls = ls.filter((l) => l !== truth);
  else if (esc && drop) { const out = order.find((l) => l !== truth); ls = ls.filter((l) => l !== out); }
  return { choices: rng.shuffle(esc ? [...ls, esc] : ls), answer: mode === "nei" ? NEI : mode === "nca" ? NCA : truth };
}
// choiceWhy for one choice part: labelWhy(label) for wrong labels, neiWhy when "Not enough
// information" is a decoy; a "No correct answer" decoy is explained from the true label.
function escWhy(choices, answer, truth, labelWhy, neiWhy) {
  const out = {};
  for (const c of choices) {
    if (c === answer) continue;
    const w = c === NEI ? neiWhy : c === NCA ? `${truth} is in the list, and it is what the rule gives.` : labelWhy(c);
    if (w) out[c] = w.length > 200 ? w.slice(0, 197) + "…" : w;
  }
  return out;
}
// The last explanation step: the answer, and why an escape is right or wrong.
function escEnd(answer, truth, choices, missingTxt, what = "") {
  const pre = what ? `${what}: ` : "";
  if (answer === NEI) return `${pre}${what ? "t" : "T"}he rule needs ${missingTxt}, which is not given, so the answer is **${NEI}**.`;
  if (answer === NCA) return `${pre}${what ? "t" : "T"}he rule gives ${truth}, which is not among the options, so the answer is **${NCA}**.`;
  const e = choices.find((c) => ESC.includes(c));
  if (!e) return `${pre}**${truth}**.`;
  return e === NEI ? `${pre}**${truth}**. Every input the rule needs is given, so "${NEI}" is wrong.` : `${pre}**${truth}**. It is among the options, so "${NCA}" is wrong.`;
}
const ESC_HINT = "Before you answer, check that every figure the rule needs is given, and that your answer is among the options.";
const safe1 = (v) => Math.abs((Math.abs(v * 10) % 1) - 0.5) > 1e-4;
const pctCh = (a, b) => ((b - a) / a) * 100;
// Medium (segmented options): at most one escape, as a whole option. 3 rng draws in a fixed order.
// `nca` (1 in 10): the true row is taken out and the escape row with "No correct answer" is right;
// otherwise, in half of the questions, one escape row (50/50 which) replaces a wrong option.
// escRow(E) gives the row for escape text E: E in every label column, the worked-out figures kept.
function medEscDraw(rng) {
  const show = rng.next() < 0.5, which = rng.next() < 0.5 ? NEI : NCA, nca = rng.next() < 0.1;
  return { show, which, nca };
}
// Applies a medEscDraw to a built segQ question. `trueRow` is the recomputed answer; `force` = NEI
// when the question leaves a needed fact out (the answer is then escRow(NEI) already).
function applyMedEsc(q, d, escRow, why) {
  const key = (c) => segsOf(c).join(SEP);
  const ans = segsOf(q.answer);
  const isNei = ans.includes(NEI);
  const ncaRight = d.nca && !isNei;
  const wrongs = q.choices.filter((c) => key(c) !== key(ans));
  let choices = q.choices.slice(), answer = q.answer, esc = null;
  if (ncaRight) {
    esc = escRow(NCA);
    // Keep wrong rows that share a figure or label with the true row, so no row differs in every column.
    choices = q.choices.map((c) => (key(c) === key(ans) ? esc : segsOf(c)));
    answer = esc;
    // With 3+ columns no wrong row may differ from the answer row in every column: move such a row
    // one column closer (taking the escape row's figure there), unless that repeats a row.
    if (esc.length >= 3) {
      for (let i = 0; i < choices.length; i++) {
        const r = choices[i];
        if (r === esc || r.some((v, j) => v === esc[j])) continue;
        const lc = esc.indexOf(NCA);
        const labelVals = [r[lc], ...new Set([...choices.map((c) => c[lc]), ...(q.extraSegs || []).filter(([c]) => c === q.choiceCols[lc]).map(([, v]) => v)])]
          .filter((v) => !ESC.includes(v));
        let done = false;
        for (const lv of labelVals) {
          for (let j = 0; j < esc.length && !done; j++) {
            if (j === lc) continue;
            const r2 = r.slice(); r2[j] = esc[j]; r2[lc] = lv;
            const k2 = key(r2);
            if (k2 !== key(ans) && !choices.some((c, m) => m !== i && key(c) === k2)) { choices[i] = r2; done = true; }
          }
          if (done) break;
        }
      }
    }
  } else if (!isNei && d.show) {
    esc = escRow(d.which);
    // Replace the last wrong option whose removal keeps the mixed-distance rules.
    let at = -1;
    for (let i = choices.length - 1; i >= 0 && at < 0; i--) {
      if (key(choices[i]) === key(ans)) continue;
      const rest = choices.filter((_, j) => j !== i).map(segsOf);
      if (mixOk([...rest, esc], ans)) at = i;
    }
    if (at < 0) at = choices.findIndex((c) => key(c) === key(wrongs[wrongs.length - 1]));
    choices[at] = esc;
  } else if (isNei && d.show && d.which === NCA) {
    // The answer is the Not enough information row; nothing else is added (at most one escape).
  }
  const extraSegs = (q.extraSegs || []).filter(([c, v]) => !ESC.includes(v));
  const cw = { ...(q.choiceWhy || {}) };
  for (const c of choices) {
    const k = key(c);
    if (k === key(answer)) continue;
    const s = segsOf(c);
    if (s.includes(NEI)) cw[k] = why.nei;
    else if (s.includes(NCA)) cw[k] = why.nca;
    else if (ncaRight) cw[k] = `This row does not fit the rule. The row that does (${key(ans)}) is not offered, so no option is right.`;
    else if (isNei && why.miss) cw[k] = why.miss;
    else continue;
    if (cw[k].length > 200) cw[k] = cw[k].slice(0, 197) + "…";
  }
  for (const k of Object.keys(cw)) if (!choices.some((c) => key(c) === k)) delete cw[k];
  return { ...q, choices, answer: Array.isArray(answer) ? answer : segsOf(answer), extraSegs, choiceWhy: cw,
    params: { ...q.params, esc: ncaRight ? "nca" : isNei ? "nei" : null } };
}
// Draws and applies the Medium escape, then adds its explanation step.
function withMedEsc(rng, q, escRow, why) {
  const truthTxt = segsOf(q.answer).join(" · ");
  const q2 = applyMedEsc(q, medEscDraw(rng), escRow, why);
  const step = medEscStep(q2, truthTxt);
  if (!step) return q2;
  const n = (q2.explanation.match(/^\d+\./gm) || []).length;
  return { ...q2, explanation: q2.explanation + (n ? `\n${n + 1}. ${step}` : `\n\n${step}`) };
}
// The last explanation step for a Medium segmented question.
function medEscStep(q, truthTxt) {
  const ans = segsOf(q.answer);
  if (ans.includes(NCA)) return `The row that fits (${truthTxt}) is not among the options, so the answer is the **${NCA}** row.`;
  if (ans.includes(NEI)) return null;
  const e = q.choices.map(segsOf).find((s) => s.includes(NEI) || s.includes(NCA));
  if (!e) return null;
  return e.includes(NEI) ? `Every fact the rule needs is given, so the "${NEI}" row is wrong.` : `The right row is among the options, so the "${NCA}" row is wrong.`;
}

// A segmented choice question: 4 options at Easy, 6 above (module.json choiceCount). `opts[i]` lists the values random
// distractors may use in column i; `decoys[i]` adds Build-mode decoy blocks for column i (never
// the answer's value, so no other combination of blocks is correct). params.diff lets verify()
// check the counts.
const optionCount = (diff) => (diff === "easy" ? 4 : 6);
function segQ(rng, diff, prompt, cols, answer, opts, prefer, decoys, restIn) {
  const { plaus, ...rest } = restIn; // plaus: optional tuple => bool, never stored on the question
  const choices = segChoices(rng, answer, opts, prefer, optionCount(diff), plaus || null);
  const extraSegs = [];
  cols.forEach((c, i) => {
    for (const v of new Set([...(opts[i] || []), ...((decoys && decoys[i]) || [])])) if (v !== answer[i]) extraSegs.push([c, v]);
  });
  return {
    prompt, answerType: "choice", choiceCols: cols, choices, answer, extraSegs, ...rest,
    params: { ...rest.params, diff },
  };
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
// Marketing mix (4Ps)

const PS = ["Product", "Price", "Place", "Promotion"];

const FOOD_FIRMS = [
  { firm: "Crunchy Co", item: "crisps" }, { firm: "Sunny Dairy", item: "yoghurts" },
  { firm: "Bean There", item: "coffee pods" }, { firm: "Golden Oats", item: "breakfast cereals" },
  { firm: "Fizz Lab", item: "soft drinks" }, { firm: "Choco Loco", item: "chocolate bars" },
];
const GOODS_FIRMS = [
  { firm: "SoundWave", item: "wireless headphones" }, { firm: "Zoomer", item: "electric scooters" },
  { firm: "TickTech", item: "smartwatches" }, { firm: "Boomly", item: "bluetooth speakers" },
  { firm: "BrightSmile", item: "electric toothbrushes" }, { firm: "TrailCam", item: "action cameras" },
];

// Templates by P; a leading "f:" or "g:" limits a template to food or goods firms.
const MIX = {
  Product: [
    "f:adds a sugar-free version of its {item}", "f:adds two new flavours to its {item} range",
    "f:changes the recipe of its {item} to make them vegan", "redesigns the packaging of its {item}",
    "g:extends the warranty on its {item} to three years", "g:gives its {item} a longer-lasting battery",
    "g:launches a waterproof model of its {item}",
  ],
  Price: [
    "raises the price of its {item} by 5%", "cuts the price of its {item} to match its main rival",
    "sets the prices of its {item} to end in .99", "g:lets customers pay for its {item} in 12 monthly instalments",
    "sets the price of its {item} at unit cost plus a 40% markup",
  ],
  Place: [
    "starts selling its {item} through its own website", "f:gets its {item} stocked by a national supermarket chain",
    "g:gets its {item} stocked by a large electronics retailer", "uses a wholesaler to supply its {item} to small shops",
    "opens a pop-up shop for its {item} at a railway station", "offers next-day home delivery of its {item}",
    "moves its warehouse for {item} closer to its customers",
  ],
  Promotion: [
    "runs TV adverts for its {item}", "pays a social media influencer to review its {item}",
    "sponsors a local football team to raise awareness of its {item}", "f:gives away free samples of its {item} in shopping centres",
    "puts up billboard posters for its {item}", "sends an email newsletter about its {item} to past customers",
    "g:shows its {item} at a technology trade fair",
  ],
};
// Harder items (Hard only): textbook calls that people often get wrong.
const MIX_HARD = {
  Product: ["adds an after-sales repair service for its {item}", "gives its {item} a new brand name", "launches a cheaper, basic version of its {item}"],
  Price: ["offers a lower price on its {item} to customers who buy in bulk", "adds a 'pay later' option at checkout for its {item}", "puts its {item} on a permanent half-price clearance"],
  Place: ["sells its {item} through vending machines in train stations", "opens a second factory outlet shop for its {item}", "starts shipping its {item} to customers in 14 more countries"],
  Promotion: ["runs a two-week 'buy one, get one free' offer on its {item}", "puts its logo on the shirts of a cycling team", "prints money-off coupons for its {item} in newspapers", "runs a 'refer a friend' reward scheme for its {item}"],
};

const fitsFirm = (t, food) => !(t.startsWith("f:") && !food) && !(t.startsWith("g:") && food);
const stripTag = (t) => t.replace(/^[fg]:/, "");

function genMix(diff, rng) {
  checkDifficulty(diff, ["easy", "medium", "hard"]);
  const food = rng.next() < 0.5;
  const f = rng.pick(food ? FOOD_FIRMS : GOODS_FIRMS);
  const n = diff === "easy" ? 1 : diff === "medium" ? 2 : 3;
  if (diff === "hard" && rng.next() < 0.6) return mixBudget(rng, food, f);
  const banks = diff === "hard" ? [MIX, MIX_HARD] : [MIX];
  const all = [];
  for (const b of banks) for (const P of PS) for (const t of b[P]) if (fitsFirm(t, food)) all.push({ P, t });
  // Hard: two of the three decisions come from the trap list (textbook calls people often get wrong).
  let picked;
  if (diff === "hard") {
    const trap = all.filter((x) => MIX_HARD[x.P].includes(x.t)), rest = all.filter((x) => !MIX_HARD[x.P].includes(x.t));
    picked = rng.shuffle([...rng.shuffle(trap).slice(0, 2), ...rng.shuffle(rest).slice(0, 1)]);
  } else picked = rng.shuffle(all).slice(0, n);
  const choices = n === 1 ? rng.shuffle(PS.slice()) : null;

  const items = picked.map((x) => fill(stripTag(x.t), f));
  const params = { kind: "mix", templates: picked.map((x) => x.t), hard: diff === "hard" };
  const hints = [
    "Product is what is sold (features, design, packaging, brand, after-sales). Price is what customers pay and how. Place is how it reaches them (shops, online, distribution). Promotion is how they hear about it (adverts, sponsorship, sales offers).",
    "Ask what the decision changes: the thing itself, what it costs, where it is sold, or how it is communicated.",
  ];
  const why = (x, i) =>
    `- ${n > 1 ? `Decision ${i + 1}: ` : ""}${cap(fill(stripTag(x.t), f))}: **${x.P}**. ${MIX_WHY[x.P]}`;
  const explanation = `In the marketing mix (the 4Ps):\n\n${picked.map(why).join("\n")}`;
  if (n === 1) {
    return plain(
      `**${f.firm}** ${items[0]}. In the marketing mix (the 4Ps), which P is this decision about?`,
      picked[0].P, choices, { explanation, hints, params });
  }
  const list = items.map((s, i) => `${i + 1}. ${cap(s)}.`).join("\n");
  const mq = segQ(rng, diff,
    `**${f.firm}** plans these decisions:\n\n${list}\n\nIn the marketing mix (the 4Ps), which P is each decision about?`,
    items.map((_, i) => `Decision ${i + 1}`), picked.map((x) => x.P), picked.map(() => PS), [], null, { explanation, hints, params, plaus: nearOf(CONF_P, picked.map((x) => x.P)) });
  if (diff !== "medium") return mq;
  return withMedEsc(rng, mq, (E) => [E, E], {
    nei: "Each decision is described in full, so each one can be sorted into a P.",
    nca: `The right row (${picked.map((x) => x.P).join(" · ")}) is among the options.`,
  });
}

const MIX_WHY = {
  Product: "It changes the item itself or what comes with it.",
  Price: "It changes what customers pay or how they pay.",
  Place: "It changes where and how customers can get the item.",
  Promotion: "It is about telling or persuading customers to buy.",
};

// ---------------------------------------------------------------------------------------------
// Ansoff matrix

const ANSOFF = ["Market penetration", "Product development", "Market development", "Diversification"];
const ansoffOf = (prodNew, mktNew) => (prodNew ? (mktNew ? "Diversification" : "Product development") : mktNew ? "Market development" : "Market penetration");
const RISK = { "Market penetration": 1, "Product development": 2, "Market development": 2, Diversification: 3 };

const ANSOFF_FIRMS = [
  { firm: "Riverside Bakery", prod: "sourdough bread", mkt: "shoppers in its home town", newProd: "a range of birthday cakes", newMkt: "hotels in other cities" },
  { firm: "Peak Outdoor", prod: "hiking boots", mkt: "walkers in its home country", newProd: "a line of tents", newMkt: "customers in Japan" },
  { firm: "Nova Phones", prod: "budget smartphones", mkt: "students in its home country", newProd: "smartwatches", newMkt: "business customers abroad" },
  { firm: "Bloom Skincare", prod: "face creams", mkt: "women aged 30 to 50", newProd: "a range of sun creams", newMkt: "teenagers" },
  { firm: "FreshBox", prod: "weekly meal kits", mkt: "families in large cities", newProd: "ready-made baby food", newMkt: "office canteens" },
  { firm: "Spark Bikes", prod: "electric bikes", mkt: "commuters in Europe", newProd: "electric scooters", newMkt: "delivery companies" },
  { firm: "Harbour Coffee", prod: "coffee beans", mkt: "cafés in its region", newProd: "coffee machines", newMkt: "supermarket shoppers abroad" },
  { firm: "PixelPlay", prod: "puzzle games for phones", mkt: "adult players", newProd: "a handheld games console", newMkt: "primary schools" },
];

const ANSOFF_PLANS = {
  "Market penetration": [
    "runs a loyalty card scheme to sell more {prod} to {mkt}",
    "cuts the price of its {prod} to win customers from rivals among {mkt}",
    "doubles its advertising of {prod} aimed at {mkt}",
  ],
  "Product development": [
    "launches {newProd} for {mkt}",
    "develops {newProd} to sell to {mkt}",
  ],
  "Market development": [
    "starts selling its existing {prod} to {newMkt}",
    "takes its existing {prod} to a new market: {newMkt}",
  ],
  Diversification: [
    "launches {newProd} aimed at {newMkt}",
    "develops {newProd} to sell to a new market: {newMkt}",
  ],
};
// Product and market newness for each plan, written separately from the matrix itself.
const PLAN_NEWNESS = {
  "Market penetration": { prodNew: false, mktNew: false },
  "Product development": { prodNew: true, mktNew: false },
  "Market development": { prodNew: false, mktNew: true },
  Diversification: { prodNew: true, mktNew: true },
};

const ANSOFF_HINTS = [
  "The Ansoff matrix asks two questions: is the product existing or new, and is the market (the customers) existing or new?",
  "Existing product + existing market = market penetration; new product + existing market = product development; existing product + new market = market development; new product + new market = diversification.",
];

function ansoffExplain(f, plan, strat) {
  const nw = PLAN_NEWNESS[strat];
  return `${cap(fill(plan, f))}: the product is **${nw.prodNew ? "new" : "existing"}** (${f.firm} already sells ${f.prod}) and the market is **${nw.mktNew ? "new" : "existing"}** (its customers are ${f.mkt}), so it is **${strat}**.`;
}

function genAnsoff(diff, rng) {
  checkDifficulty(diff, ["easy", "medium", "hard"]);
  const f = rng.pick(ANSOFF_FIRMS);
  const intro = `**${f.firm}** sells ${f.prod} to ${f.mkt}.`;
  if (diff === "medium") {
    // Reverse lookup: four plans, one per strategy; pick the one that is the named strategy.
    // Six options: the one plan that is the named strategy and plans from the other boxes. A Medium
    // escape replaces one of them (or, 1 in 10, the right plan, so "No correct answer" is right).
    const strat = rng.pick(ANSOFF);
    const target = rng.pick(ANSOFF_PLANS[strat]);
    const others = rng.shuffle(ANSOFF.filter((k) => k !== strat).flatMap((k) => ANSOFF_PLANS[k]));
    const d = medEscDraw(rng);
    const esc = d.nca ? NCA : d.show ? d.which : null;
    const plans = rng.shuffle(d.nca ? others.slice(0, 5) : [target, ...others.slice(0, esc ? 4 : 5)]);
    const texts = plans.map((t) => `It ${fill(t, f)}`);
    const want = plans.indexOf(target);
    const ans = want >= 0 ? texts[want] : NCA;
    const choices = esc ? rng.shuffle([...texts, esc]) : texts;
    const nwTxt = (k) => `${PLAN_NEWNESS[k].prodNew ? "new" : "existing"} product, ${PLAN_NEWNESS[k].mktNew ? "new" : "existing"} market`;
    const choiceWhy = {};
    plans.forEach((t, i) => { if (texts[i] !== ans) { const k = groupOf(ANSOFF_PLANS, t); choiceWhy[texts[i]] = `This plan has a ${nwTxt(k)}, so it is ${k.toLowerCase()}.`; } });
    if (esc === NEI) choiceWhy[NEI] = "Each plan says what is sold and to whom, which is all the matrix needs.";
    if (esc === NCA && !d.nca) choiceWhy[NCA] = `One plan is ${strat.toLowerCase()}: ${texts[want].replace(/^It /, "it ")}.`;
    const steps = plans.map((t, i) => { const k = groupOf(ANSOFF_PLANS, t); return `${texts[i]}: ${nwTxt(k)}, so ${k.toLowerCase()}.`; });
    const last = d.nca ? `No plan is ${strat.toLowerCase()}, so the answer is **${NCA}**.`
      : `So the plan that is ${strat.toLowerCase()} is: **${texts[want]}**.${esc === NEI ? ` Every plan is described in full, so "${NEI}" is wrong.` : esc === NCA ? ` It is in the list, so "${NCA}" is wrong.` : ""}`;
    return plain(`${intro} It is considering ${plans.length === 6 ? "six" : "five"} plans. Using the Ansoff matrix, which plan is **${strat.toLowerCase()}**?`, ans, choices,
      {
        explanation: `${steps.map((x) => `- ${x}`).join("\n")}\n\n${last}`,
        hints: ANSOFF_HINTS, choiceWhy, params: { kind: "ansoffPick", firm: f.firm, strat, plans },
      });
  }
  if (diff === "easy") {
    const strat = rng.pick(ANSOFF);
    const plan = rng.pick(ANSOFF_PLANS[strat]);
    const params = { kind: "ansoff", firm: f.firm, plans: [plan], strats: [strat], seg: false };
    const explanation = ansoffExplain(f, plan, strat);
    return plain(`${intro} Next year it ${fill(plan, f)}. Using the Ansoff matrix, which growth strategy is this?`,
      strat, rng.shuffle(ANSOFF.slice()), { explanation, hints: ANSOFF_HINTS, params });
  }
  // Hard: 7 in 10 judge new and existing from sales shares (ansoffShares); the rest compare the
  // risk of two described plans.
  if (rng.next() < 0.7) return ansoffShares(rng, f);
  // Hard: two plans with different risk; which is riskier?
  let s1, s2;
  do { s1 = rng.pick(ANSOFF); s2 = rng.pick(ANSOFF); } while (RISK[s1] === RISK[s2]);
  const p1 = rng.pick(ANSOFF_PLANS[s1]), p2 = rng.pick(ANSOFF_PLANS[s2]);
  const ans = [s1, s2, RISK[s1] > RISK[s2] ? "Plan A" : "Plan B"];
  const params = { kind: "ansoff", firm: f.firm, plans: [p1, p2], strats: [s1, s2] };
  return segQ(rng, diff,
    `${intro} It is choosing between two plans:\n\n- **Plan A:** it ${fill(p1, f)}.\n- **Plan B:** it ${fill(p2, f)}.\n\nUsing the Ansoff matrix, name each plan's strategy and say which plan carries more risk.`,
    ["Plan A", "Plan B", "Riskier plan"], ans, [ANSOFF, ANSOFF, ["Plan A", "Plan B"]], [[s1, s2, ans[2] === "Plan A" ? "Plan B" : "Plan A"]], null,
    {
      explanation:
        `- Plan A: ${ansoffExplain(f, p1, s1)}\n- Plan B: ${ansoffExplain(f, p2, s2)}\n\n` +
        `Risk rises the further a firm moves from what it knows: market penetration is the safest, product and market development are in the middle, and diversification is the riskiest. So **${ans[2]}** is riskier.`,
      hints: [...ANSOFF_HINTS, "Risk grows with each new thing: one new dimension (product or market) is riskier than none, and two is the riskiest."],
      params,
      // Plausible: the plan named riskier really is the riskier of the two strategies named.
      plaus: (t) => RISK[t[0]] !== RISK[t[1]] && t[2] === (RISK[t[0]] > RISK[t[1]] ? "Plan A" : "Plan B"),
    });
}

// ---------------------------------------------------------------------------------------------
// Boston matrix

const BCG = ["Star", "Cash cow", "Question mark", "Dog"];
const BCG_GROWTH = 10; // high growth: above 10% a year
const BCG_SHARE = 1; // high relative share: above 1
const bcgOf = (highGrowth, highShare) => (highGrowth ? (highShare ? "Star" : "Question mark") : highShare ? "Cash cow" : "Dog");
const BCG_RULE = "Use the Boston matrix with high market growth meaning above 10% a year and high relative market share meaning above 1.";
const BCG_HINTS = [
  "Relative market share = the product's share (or sales) ÷ the largest rival's share (or sales). Above 1 means it leads the market.",
  "High growth + high share = Star; low growth + high share = Cash cow; high growth + low share = Question mark; low growth + low share = Dog.",
];
const PRODUCTS = ["the Zest energy drink", "the Orbit smartwatch", "the Cosy slipper range", "the Tempo fitness app", "the Breeze desk fan", "the Pebble phone case", "the Nimbus pillow", "the Spark cola", "the Echo speaker", "the Trail running shoe"];

// Market sizes ($m) and sales ($m) that give exact 1-dp growth and 2-dp relative share.
function bcgNumbers(rng, highG, highS) {
  for (;;) {
    const A = rng.pick([200, 250, 500]);
    const delta = highG ? rng.int(Math.ceil(0.12 * A), Math.floor(0.3 * A)) : rng.int(-Math.floor(0.05 * A), Math.floor(0.08 * A));
    const B = A + delta;
    const R = rng.pick([20, 25, 50, 100]);
    const S = highS ? rng.int(Math.ceil(1.15 * R), Math.floor(3 * R)) : rng.int(Math.ceil(0.15 * R), Math.floor(0.85 * R));
    if (S + R <= 0.8 * B) return { A, B, S, R };
  }
}

function genBoston(diff, rng) {
  checkDifficulty(diff, ["easy", "medium", "hard", "expert"]);
  const prod = rng.pick(PRODUCTS);
  if (diff === "easy") {
    const highG = rng.next() < 0.5, highS = rng.next() < 0.5;
    const g = highG ? rng.int(12, 28) : rng.int(-4, 8);
    const r10 = highS ? rng.int(12, 30) : rng.int(2, 8); // relative share × 10
    const cat = bcgOf(highG, highS);
    return plain(
      `The market for ${prod} is ${growTxt(g)}, and its relative market share is ${fmt(r10 / 10)}. ${BCG_RULE} Which category is it?`,
      cat, rng.shuffle(BCG.slice()),
      {
        explanation: `Growth of ${g}% is ${highG ? "above" : "not above"} 10%, so growth is **${highG ? "high" : "low"}**. A relative share of ${fmt(r10 / 10)} is ${highS ? "above" : "below"} 1, so share is **${highS ? "high" : "low"}**. That makes it a **${cat}**.`,
        hints: BCG_HINTS, params: { kind: "bcgEasy", g, r10 },
      });
  }
  if (diff === "medium") {
    const highG = rng.next() < 0.5, highS = rng.next() < 0.5;
    const g = highG ? rng.int(12, 28) : rng.int(-4, 8);
    let s, t;
    do {
      s = rng.int(4, 45); t = rng.int(4, 45);
    } while (s + t > 85 || (highS ? s < 1.15 * t : s > 0.85 * t));
    const hs = s > t;
    const ans = [highG ? "High" : "Low", hs ? "High" : "Low", bcgOf(highG, hs)];
    const flip = (v) => (v === "High" ? "Low" : "High");
    const prefer = [
      [ans[0], flip(ans[1]), bcgOf(highG, !hs)],
      [flip(ans[0]), ans[1], bcgOf(!highG, hs)],
      [ans[0], ans[1], bcgOf(!highG, !hs)],
    ];
    const rival = hs ? "the next-biggest brand" : "the market leader";
    const bq = segQ(rng, diff,
      `The market for ${prod} is ${growTxt(g)}. ${cap(prod)} has a ${s}% share of the market, and ${rival} has ${t}%. ${BCG_RULE} Classify its growth, its relative share and its category.`,
      ["Market growth", "Relative share", "Category"], ans, [["High", "Low"], ["High", "Low"], BCG], rng.shuffle(prefer), null,
      {
        explanation: `- Growth: ${g}% is ${highG ? "above" : "not above"} 10%, so **${ans[0].toLowerCase()}**.\n- Relative share = ${s} ÷ ${t} ≈ ${fmt(round2(s / t))}, ${hs ? "above" : "below"} 1, so **${ans[1].toLowerCase()}**.\n- ${ans[0]} growth and ${ans[1].toLowerCase()} share make it a **${ans[2]}**.`,
        hints: BCG_HINTS, params: { kind: "bcgMed", g, s, t },
        // Plausible: the category follows from the growth and share named.
        plaus: (x) => x[2] === bcgOf(x[0] === "High", x[1] === "High"),
      });
    return withMedEsc(rng, bq, (E) => [ans[0], ans[1], E], {
      nei: `The growth (${g}%) and both shares are given, so the category can be worked out.`,
      nca: `The right row (${ans.join(" · ")}) is among the options.`,
    });
  }
  if (diff === "hard") return bostonHard(rng, prod);
  return bostonExpert(rng);
}

// ---------------------------------------------------------------------------------------------
// Product life cycle

const PLC = ["Introduction", "Growth", "Maturity", "Decline"];
const PLC_DESC = {
  Introduction: [
    "{P} has just been launched. Sales are low, few shops stock it, and it is making a loss because of heavy launch advertising.",
    "{P} went on sale two months ago. Only a few early buyers have tried it, and its development costs have not yet been covered.",
    "{P} is brand new. Most customers have never heard of it, and the firm is spending heavily to make them aware of it.",
  ],
  Growth: [
    "Sales of {P} are rising quickly, more shops want to stock it, and it has just started to make a profit.",
    "Word of mouth about {P} is spreading: sales doubled this year, rivals are starting to copy it, and profits are rising.",
    "Demand for {P} is climbing fast as more people learn about it, and the firm is adding new stockists every month.",
  ],
  Maturity: [
    "{P} has been on sale for years. Sales have stopped growing, most likely buyers already have it, and profits are at their highest.",
    "Sales of {P} are high but flat, and the market is crowded with similar products competing on price.",
    "{P} is a household name with steady sales; the firm now spends mainly on reminder advertising to keep its customers.",
  ],
  Decline: [
    "Sales of {P} have fallen for three years in a row as customers switch to newer products, and profits are shrinking.",
    "Fewer shops stock {P} each year, sales keep falling, and the firm has cut its advertising budget.",
    "{P} is being overtaken by newer technology; sales and profits are falling and the firm is thinking of withdrawing it.",
  ],
};
const PLC_FOCUS = {
  Introduction: "Informative advertising",
  Growth: "Widen distribution",
  Maturity: "Extension strategy",
  Decline: "Cut support or withdraw",
};
const PLC_RULE = "Use these rules: **Introduction** = sales rising but a loss; **Growth** = sales up 15% or more with a profit; **Maturity** = sales within 5% of last year with a profit; **Decline** = sales down 5% or more.";
const PLC_HINTS = [
  "Work out the % change in sales from last year to this year: (this year − last year) ÷ last year × 100.",
  "Then check profit: a loss with rising sales is Introduction. With a profit, the size of the change decides between Growth, Maturity and Decline.",
];

// Stage from last year's and this year's sales plus this year's profit (independent rule).
function plcOf(L, T, profit) {
  const ch = ((T - L) * 100) / L;
  if (ch <= -5) return "Decline";
  if (profit < 0) return ch > 0 ? "Introduction" : null;
  if (ch >= 15) return "Growth";
  if (Math.abs(ch) < 5) return "Maturity";
  return null;
}

// Sales (units) for a stage: L from a list that keeps the % change exact to 1 dp.
function plcNumbers(rng, stage) {
  const L = rng.pick([20000, 25000, 50000, 100000]);
  const pct = stage === "Introduction" ? rng.int(20, 120) : stage === "Growth" ? rng.int(16, 60) : stage === "Maturity" ? rng.pick([-4, -3, -2, -1, 1, 2, 3, 4]) : -rng.int(6, 35);
  const T = L + Math.round((L * pct) / 100 / 100) * 100 + rng.pick([-100, 0, 100]) * (stage === "Maturity" ? 0 : 1);
  const profit = stage === "Introduction" ? -rng.int(5, 80) * 1000 : stage === "Decline" ? rng.int(-20, 60) * 1000 : rng.int(10, 200) * 1000;
  return { L, T, profit: profit === 0 ? 5000 : profit };
}

const profitTxt = (p) => (p < 0 ? `a loss of $${fmt(-p)}` : `a profit of $${fmt(p)}`);

function genPLC(diff, rng) {
  checkDifficulty(diff, ["easy", "medium", "hard", "expert"]);
  const prod = rng.pick(PRODUCTS);
  const stage = rng.pick(PLC);
  if (diff === "easy") {
    const d = rng.pick(PLC_DESC[stage]);
    return plain(`${cap(fill(d, { P: prod }))} Which stage of the product life cycle is it in?`, stage, rng.shuffle(PLC.slice()),
      {
        explanation: `${PLC_EXPLAIN[stage]} So it is in **${stage}**.`,
        hints: ["Look at the sales trend (low, rising fast, flat or falling) and at profit (a loss, rising, highest or shrinking).", "Introduction: low sales and a loss. Growth: fast-rising sales and profit. Maturity: high, flat sales. Decline: falling sales and profit."],
        params: { kind: "plcEasy", desc: d },
      });
  }
  const { L, T, profit } = plcNumbers(rng, stage);
  const ch = round1(((T - L) / L) * 100);
  const chWrong = round1(((T - L) / T) * 100);
  const chDecoys = [chWrong, round1((T / L) * 100), -ch, round1((T - L) / 1000), round1(ch * 10)].map(signed);
  const data = `Last year ${prod} sold ${fmt(L)} units; this year it sold ${fmt(T)} units and made ${profitTxt(profit)}.`;
  const why = `Sales change = (${fmt(T)} − ${fmt(L)}) ÷ ${fmt(L)} × 100 = ${signed(ch)}, with ${profitTxt(profit)}, so it is in **${stage}**.`;
  if (diff === "medium") {
    // 1 in 5 leaves this year's profit out. The rules need it unless sales fell 5% or more.
    const omit = rng.next() < 0.2;
    const nei = omit && stage !== "Decline";
    const ans = nei ? [NEI, NEI] : [signed(ch), stage];
    const others = rng.shuffle(PLC.filter((s) => s !== stage));
    const prefer = nei
      ? [[signed(ch), stage], [signed(ch), others[0]], [signed(chWrong), stage], [signed(ch), others[1]], [signed(chWrong), others[2]]]
      : [[signed(chWrong), stage], [signed(ch), others[0]], [signed(ch), others[1]], [signed(ch), others[2]], [signed(chWrong), others[0]]];
    const dataM = omit ? `Last year ${prod} sold ${fmt(L)} units; this year it sold ${fmt(T)} units.` : data;
    const chStep = `Sales change = (${fmt(T)} − ${fmt(L)}) ÷ ${fmt(L)} × 100 = ${signed(ch)}.`;
    const explanation = !omit ? why
      : nei ? `1. ${chStep}\n2. Sales did not fall 5% or more, so the stage depends on profit (a loss means Introduction; a profit means Growth or Maturity).\n3. This year's profit is not given, so the answer is the **${NEI}** row.`
        : `1. ${chStep}\n2. Sales fell 5% or more, so the stage is **Decline** whatever the profit was: profit is not needed.`;
    const mq = segQ(rng, diff, `${dataM} ${PLC_RULE} Work out the sales change (to 1 decimal place) and the life-cycle stage.`,
      ["Sales change", "Stage"], ans, [chDecoys, PLC], prefer, null,
      {
        explanation, hints: [...PLC_HINTS, ESC_HINT], given: [{ label: "_last", value: L }, { label: "_now", value: T }], params: { kind: "plc", L, T, profit: omit ? null : profit },
        // Plausible: the stage fits the sales change named (and the profit stated) under the rules.
        plaus: omit ? null : (t) => stageFits(t[0], t[1], profit),
      });
    return withMedEsc(rng, mq, (E) => [E, E], {
      nei: omit ? "Profit isn't given, but sales fell 5% or more, and the Decline rule does not need profit."
        : `Every figure is given: the sales change is ${signed(ch)} and this year's result is ${profitTxt(profit)}.`,
      nca: `The right row (${signed(ch)} · ${stage}) is among the options.`,
      miss: "Guessed a stage, but this year's profit isn't given, and the rules need it unless sales fell 5% or more.",
    });
  }
  if (diff === "hard") return plcHard(rng, prod);
  return plcExpert(rng, prod, stage, { L, T, profit });
}

const PLC_EXPLAIN = {
  Introduction: "Low sales, few stockists and a loss (or uncovered costs) while the firm builds awareness are signs of the launch stage.",
  Growth: "Fast-rising sales, new stockists, rivals copying and profit starting to rise are signs of growth.",
  Maturity: "High but flat sales, a crowded market and peak profit (or reminder advertising) are signs of maturity.",
  Decline: "Falling sales and profits as customers move to newer products are signs of decline.",
};

// ---------------------------------------------------------------------------------------------
// Pricing strategies

const PRICING = {
  "Penetration pricing": [
    "{F} launches its new {item} at a very low price to win market share quickly, planning to raise the price later.",
    "{F} enters a crowded market for {item} with a launch price well below rivals' to build a customer base fast.",
  ],
  "Price skimming": [
    "{F} launches its new {item}, which no rival can match yet, at a high price for keen early buyers, then lowers it over time.",
    "{F} sets a high launch price for its patented {item}, then cuts the price step by step as rivals catch up.",
  ],
  "Cost-plus pricing": [
    "{F} works out the full cost of making each of its {item} and adds 30% on top to set the price.",
    "{F} sets the price of its {item} by adding a fixed markup to the cost per unit.",
  ],
  "Competitive pricing": [
    "{F} checks what rivals charge for similar {item} and sets its price at the same level.",
    "{F} prices its {item} in line with the market leader, because customers compare prices online.",
  ],
  "Psychological pricing": [
    "{F} prices its {item} at $49.99 rather than $50 so they seem cheaper.",
    "{F} changes the price of its {item} from $100 to $99 so it looks like 'under a hundred'.",
  ],
  "Premium pricing": [
    "{F} keeps the price of its {item} far above rivals' to signal luxury and top quality.",
    "{F} sells hand-finished {item} at a high price that it never discounts, to protect its exclusive image.",
  ],
  "Loss leader": [
    "{R} sells {li} below cost, so shoppers come in and buy other, more profitable items.",
    "{R} prices {li} at less than it pays for them to pull customers into the store.",
  ],
  "Price discrimination": [
    "{V} charges different prices to different groups for the same {seat}: less for students and pensioners than for other adults.",
    "{V} charges more for a {seat} at busy peak times than at quiet off-peak times, for exactly the same service.",
  ],
};
const PRICE_FIRMS = ["Volt Electronics", "Nordic Home", "Luma Labs", "Atlas Gear", "Kestrel Audio", "Orchid Living"];
const PRICE_ITEMS = ["wireless earbuds", "fitness trackers", "robot vacuums", "coffee machines", "e-readers", "smart lamps"];
const RETAILERS = [{ R: "A supermarket", li: "milk and bread" }, { R: "A games shop", li: "new release games" }, { R: "A DIY store", li: "light bulbs" }, { R: "A stationery shop", li: "printer paper" }];
const VENUES = [{ V: "A cinema", seat: "film ticket" }, { V: "A rail company", seat: "train journey" }, { V: "A theme park", seat: "day pass" }, { V: "A swimming pool", seat: "swim session" }];
const STRATS = Object.keys(PRICING);

// Hard segmented rows: strategy | price level | main aim.
const PRICE_ROWS = {
  "Price skimming": ["High", "Recover development costs fast"],
  "Penetration pricing": ["Low", "Win market share quickly"],
  "Premium pricing": ["High", "Signal quality and exclusivity"],
  "Loss leader": ["Below cost", "Attract buyers of other items"],
  "Competitive pricing": ["Close to rivals'", "Avoid losing customers to rivals"],
};
const PRICE_SCEN = {
  "Price skimming": [
    "{F} is launching a new {item}. Nothing like it exists yet, it is protected by a patent, and tech fans are keen to be the first to own one.",
    "{F} spent heavily developing a new {item} with a feature no rival has, and expects copies to appear within two years.",
  ],
  "Penetration pricing": [
    "{F} is entering a crowded market for {item} where customers switch easily between brands. It wants a large share of the market as fast as possible.",
    "{F} is new to the {item} market and wants to build a big customer base quickly, accepting low profit at first.",
  ],
  "Premium pricing": [
    "{F} makes {item} by hand in small numbers for wealthy buyers and wants the brand to stand for exclusivity.",
    "{F} uses the best materials in its {item} and wants buyers to see it as the luxury choice.",
  ],
  "Loss leader": [
    "{R} wants more shoppers through the door and plans to make its money on the other things they buy once inside; it picks {li} for this.",
  ],
  "Competitive pricing": [
    "{F} sells {item} that are almost identical to its rivals'; customers compare prices online before buying.",
    "{F} is one of many firms selling standard {item}, and none of them stands out on quality.",
  ],
};

function genPricing(diff, rng) {
  checkDifficulty(diff, ["easy", "medium", "hard", "expert"]);
  const F = rng.pick(PRICE_FIRMS), item = rng.pick(PRICE_ITEMS);
  const rt = rng.pick(RETAILERS), vn = rng.pick(VENUES);
  const vars = { F, item, ...rt, ...vn };
  const pricingHints = [
    "Look for the clue: is the price set from costs, from rivals, from how it looks, from who is buying, or to change over time?",
    "High at launch then lowered = skimming; low at launch then raised = penetration; always high for image = premium; below cost to bring people in = loss leader; different prices for the same thing = price discrimination.",
  ];
  if (diff === "easy") {
    const strat = rng.pick(STRATS);
    const t = rng.pick(PRICING[strat]);
    return plain(`${fill(t, vars)} Which pricing strategy is this?`, strat, plainChoices(rng, strat, STRATS),
      { explanation: `${PRICE_WHY[strat]} This is **${strat.toLowerCase()}**.`, hints: pricingHints, params: { kind: "priceEasy", t } });
  }
  if (diff === "medium" && rng.next() < 0.5) {
    // Situation to strategy, price level and aim (no clue words in the scenario).
    const strat = rng.pick(Object.keys(PRICE_SCEN));
    const t = rng.pick(PRICE_SCEN[strat]);
    const ans = [strat, ...PRICE_ROWS[strat]];
    const keys = Object.keys(PRICE_ROWS);
    const pq = segQ(rng, diff,`${fill(t, vars)} Which pricing strategy fits best, what price level does it set, and what is its main aim?`,
      ["Strategy", "Price level", "Main aim"], ans, [keys, [...new Set(keys.map((k) => PRICE_ROWS[k][0]))], keys.map((k) => PRICE_ROWS[k][1])], [], [STRATS, [], []],
      {
        explanation: `${PRICE_WHY[strat]} So: **${ans.join(" · ")}**.`,
        hints: ["Ask what the firm most wants: quick market share, early profit from keen buyers, an exclusive image, more shoppers, or not to lose sales to similar rivals.", pricingHints[1]],
        params: { kind: "priceScen", t },
        // Plausible: strategy, price level and aim all point into the same group of strategies a
        // learner mixes up (skimming and premium are both high-priced; penetration, loss leader and
        // competitive pricing all aim at winning buyers from rivals).
        plaus: (t) => ["A", "B"].some((grp) => t.every((v, c) => {
          const rows = keys.filter((k) => (c === 0 ? k === v : PRICE_ROWS[k][c - 1] === v));
          return rows.length > 0 && rows.every((k) => PRICE_GROUP[k] === grp);
        })),
      });
    return withMedEsc(rng, pq, (E) => [E, ans[1], ans[2]], {
      nei: "The situation says what the firm most wants, which is all you need to pick the strategy.",
      nca: `The right row (${ans.join(" · ")}) is among the options.`,
    });
  }
  if (diff === "medium") {
    // Cost-plus price from variable cost, fixed costs and a markup on full unit cost.
    let v, fu, n, m, price;
    do {
      v = rng.int(4, 60) + rng.pick([0, 0.5, 0.25, 0.75]);
      n = rng.pick([500, 1000, 2000, 2500, 4000, 5000]);
      fu = rng.int(2, 40) + rng.pick([0, 0.5, 0.25]);
      m = rng.pick([20, 25, 30, 35, 40, 50, 60]);
      price = (v + fu) * (1 + m / 100);
    } while (!safe2(price));
    const Fc = Math.round(fu * n);
    const unit = v + fu;
    return {
      prompt: `${F} makes ${item}. The variable cost is ${money(v)} per unit, fixed costs are ${money(Fc)} a year, and it expects to sell ${fmt(n)} units a year. Using **cost-plus pricing** with a ${m}% markup on the full cost per unit, what price should it charge? Round to 2 decimal places.`,
      answerType: "number", answer: round2(price), tolerance: 0.005,
      explanation: `- Fixed cost per unit = ${money(Fc)} ÷ ${fmt(n)} = ${money(fu)}\n- Full cost per unit = ${money(v)} + ${money(fu)} = ${money(unit)}\n- Price = ${money(unit)} × ${fmt(1 + m / 100)} = **${money(round2(price))}**`,
      hints: [
        "Full cost per unit = variable cost per unit + fixed costs ÷ units.",
        `Then add the markup: multiply the full cost by (1 + ${m} ÷ 100). In the calculator: \`(_v + _fixed / _units) * (1 + _markup / 100)\`.`,
      ],
      given: [{ label: "_v", value: v }, { label: "_fixed", value: Fc }, { label: "_units", value: n }, { label: "_markup", value: m }],
      params: { kind: "costplus", v, Fc, n, m },
    };
  }
  if (diff === "hard") {
    const hk = rng.pick(["markup", "target", "sale"]);
    if (hk === "target") {
      // Work back from a margin target to a price, then state the markup that price represents.
      let c, M, p, mk;
      do {
        c = rng.int(8, 120);
        M = rng.pick([20, 25, 30, 40, 50, 60]);
        p = c / (1 - M / 100);
        mk = ((p - c) / c) * 100;
      } while (!safe2(p) || !safe2(mk));
      return {
        prompt: `${F} buys ${item} for ${money(c)} each and wants a profit margin of ${M}% **of the selling price**. What price must it charge, and what markup on cost is that? Round both to 2 decimal places.`,
        answerType: "multi",
        parts: [
          { id: "price", label: "Price", ask: "Selling price ($)", answerType: "number", answer: round2(p), tolerance: 0.005, hint: "A margin is a share of the price, so the cost is what is left of the price after the margin: price = cost ÷ (1 − margin ÷ 100)." },
          { id: "markup", label: "Markup", ask: "Markup on cost (%)", answerType: "number", answer: round2(mk), tolerance: 0.005, hint: "Markup = (price − cost) ÷ cost × 100, using your price." },
        ],
        explanation: `Margin is a share of the price, so the cost makes up ${100 - M}% of it.\n\n- Price = ${money(c)} ÷ ${fmt((100 - M) / 100)} = **${money(round2(p))}**\n- Markup = (${fmt(round2(p))} − ${fmt(c)}) ÷ ${fmt(c)} × 100 = **${fmt(round2(mk))}%**`,
        hints: ["A margin is measured on the price, not the cost: if the margin is M%, the cost is (100 − M)% of the price."],
        given: [{ label: "_cost", value: c }, { label: "_margin", value: M }],
        params: { kind: "targetMargin", c, M },
      };
    }
    if (hk === "sale") {
      // A sale price after a % discount, then the profit and margin left at that price.
      let c, p, d, sp, pr, mg;
      do {
        c = rng.int(8, 120);
        p = c + rng.int(Math.ceil(c * 0.4), Math.floor(c * 1.2));
        d = rng.pick([10, 15, 20, 25, 30]);
        sp = p * (1 - d / 100);
        pr = sp - c;
        mg = (pr / sp) * 100;
      } while (pr <= 0.05 * c || !safe2(sp) || !safe2(mg));
      return {
        prompt: `${F} buys ${item} for ${money(c)} each and normally sells them for ${money(p)}. In a sale it takes ${d}% off the normal price. Work out the sale price, and the profit margin on the sale price (as a % of the sale price). Round both to 2 decimal places.`,
        answerType: "multi",
        parts: [
          { id: "sale", label: "Sale price", ask: "Sale price ($)", answerType: "number", answer: round2(sp), tolerance: 0.005, hint: `Multiply the normal price by (1 − ${d} ÷ 100).` },
          { id: "margin", label: "Margin", ask: "Profit margin on the sale price (%)", answerType: "number", answer: round2(mg), tolerance: 0.005, hint: "Profit = sale price − cost; margin = profit ÷ sale price × 100." },
        ],
        explanation: `- Sale price = ${money(p)} × ${fmt(1 - d / 100)} = **${money(round2(sp))}**\n- Profit = ${fmt(round2(sp))} − ${fmt(c)} = ${money(round2(pr))}; margin = ${fmt(round2(pr))} ÷ ${fmt(round2(sp))} × 100 = **${fmt(round2(mg))}%**`,
        hints: ["Take the discount off the normal price first; the cost does not change.", "Margin is always measured on the price actually charged."],
        given: [{ label: "_cost", value: c }, { label: "_price", value: p }, { label: "_discount", value: d }],
        params: { kind: "saleMargin", c, p, d },
      };
    }
    // Markup and margin from cost and price.
    let c, p, mk, mg;
    do {
      c = rng.int(8, 120);
      p = c + rng.int(Math.ceil(c * 0.15), Math.floor(c * 1.2));
      mk = ((p - c) / c) * 100; mg = ((p - c) / p) * 100;
    } while (!safe2(mk) || !safe2(mg));
    return {
      prompt: `${F} buys ${item} for ${money(c)} each and sells them for ${money(p)}. Work out the markup and the profit margin, as percentages rounded to 2 decimal places.`,
      answerType: "multi",
      parts: [
        { id: "markup", label: "Markup", ask: "Markup (% of cost)", answerType: "number", answer: round2(mk), tolerance: 0.005, hint: "Markup = profit per unit ÷ cost × 100." },
        { id: "margin", label: "Margin", ask: "Profit margin (% of price)", answerType: "number", answer: round2(mg), tolerance: 0.005, hint: "Margin = profit per unit ÷ selling price × 100." },
      ],
      explanation: `Profit per unit = ${money(p)} − ${money(c)} = ${money(p - c)}.\n\n- Markup = ${fmt(p - c)} ÷ ${fmt(c)} × 100 = **${fmt(round2(mk))}%**\n- Margin = ${fmt(p - c)} ÷ ${fmt(p)} × 100 = **${fmt(round2(mg))}%**\n\nThe markup is always the bigger number, because cost is smaller than price.`,
      hints: ["Both use the same profit per unit (price − cost); they divide by different things."],
      given: [{ label: "_cost", value: c }, { label: "_price", value: p }],
      params: { kind: "markup", c, p },
    };
  }
  // Expert: skimming versus penetration over two years, by total contribution.
  let v, p1, q1, p2, q2, pp, r1, r2, cs, cp;
  do {
    v = rng.int(10, 60);
    p1 = v + rng.int(60, 160); q1 = rng.int(2, 12) * 500;
    p2 = v + rng.int(20, Math.min(59, p1 - v - 1)); q2 = q1 + rng.int(2, 16) * 500;
    pp = v + rng.int(8, 40); r1 = rng.int(8, 30) * 500; r2 = r1 + rng.int(0, 12) * 500;
    cs = (p1 - v) * q1 + (p2 - v) * q2;
    cp = (pp - v) * (r1 + r2);
  } while (Math.abs(cs - cp) < 20000);
  const better = cs > cp ? "Price skimming" : "Penetration pricing";
  return {
    prompt: `${F} is launching new ${item}. Each unit costs ${money(v)} to make (variable cost), and fixed costs are the same whichever plan it picks.\n\n- **Plan S (skimming):** ${money(p1)} in year 1, selling ${fmt(q1)} units; then ${money(p2)} in year 2, selling ${fmt(q2)} units.\n- **Plan P (penetration):** ${money(pp)} in both years, selling ${fmt(r1)} units in year 1 and ${fmt(r2)} in year 2.\n\nWork out each plan's total contribution over the two years, and pick the plan that earns more.`,
    answerType: "multi",
    parts: [
      { id: "skim", label: "Plan S", ask: "Total contribution of Plan S ($)", answerType: "number", answer: cs, tolerance: 0, hint: "Contribution per unit = price − variable cost; multiply by units, for each year, then add the years." },
      { id: "pen", label: "Plan P", ask: "Total contribution of Plan P ($)", answerType: "number", answer: cp, tolerance: 0, hint: "The price is the same both years, so add the units first." },
      { id: "rec", label: "Recommendation", ask: "Which plan earns more?", answerType: "choice", answer: better, choices: ["Price skimming", "Penetration pricing"], hint: "Fixed costs are the same in both plans, so the bigger total contribution means the bigger profit." },
    ],
    explanation:
      `Contribution = (price − variable cost) × units.\n\n- Plan S: (${p1} − ${v}) × ${fmt(q1)} + (${p2} − ${v}) × ${fmt(q2)} = ${fmt((p1 - v) * q1)} + ${fmt((p2 - v) * q2)} = **${money(cs)}**\n` +
      `- Plan P: (${pp} − ${v}) × (${fmt(r1)} + ${fmt(r2)}) = **${money(cp)}**\n\nFixed costs are equal, so **${better.toLowerCase()}** earns more, by ${money(Math.abs(cs - cp))}.`,
    hints: ["Ignore fixed costs: they are the same in both plans.", "Work out contribution per unit for each price, then multiply by the units sold at that price."],
    given: [{ label: "_v", value: v }, { label: "_p1", value: p1 }, { label: "_q1", value: q1 }, { label: "_p2", value: p2 }, { label: "_q2", value: q2 }, { label: "_pp", value: pp }, { label: "_r1", value: r1 }, { label: "_r2", value: r2 }],
    params: { kind: "skimpen", v, p1, q1, p2, q2, pp, r1, r2 },
  };
}

const PRICE_WHY = {
  "Penetration pricing": "A low launch price to win customers quickly, raised later once the product has a following.",
  "Price skimming": "A high launch price for keen early buyers while the product has no rivals, lowered over time.",
  "Cost-plus pricing": "The price is the cost per unit plus a set markup.",
  "Competitive pricing": "The price is set at the level rivals charge for similar products.",
  "Psychological pricing": "A price just below a round number looks noticeably cheaper.",
  "Premium pricing": "A price kept high on purpose to signal quality and exclusivity.",
  "Loss leader": "One item is sold below cost to bring in customers who buy other, profitable items.",
  "Price discrimination": "The same product is sold at different prices to different groups or at different times.",
};

// ---------------------------------------------------------------------------------------------
// Market segmentation

const BASES = ["Demographic", "Geographic", "Psychographic", "Behavioural"];
const SEGS = {
  Demographic: ["people aged 18 to 24", "families with young children", "households earning over $100,000 a year", "retired people over 65", "women aged 30 to 45", "university students", "single-person households"],
  Geographic: ["people living in cold northern regions", "city-centre residents", "people in rural villages", "customers in coastal towns", "people in hot, dry climates", "customers living within 5 km of the store"],
  Psychographic: ["people who value an eco-friendly lifestyle", "thrill-seekers who love adventure", "people who see themselves as fashion leaders", "people with a busy, on-the-go lifestyle", "people whose values put animal welfare first", "outgoing people who love social events"],
  Behavioural: ["customers who buy every week", "first-time buyers", "loyal customers who always buy the same brand", "people who buy only as a gift for special occasions", "heavy users who use the product every day", "customers who have not bought anything for a year"],
};
const SEG_FIRMS = ["A chocolate brand", "A clothing brand", "A coffee chain", "A bookshop chain", "A phone maker", "A sportswear firm", "A cosmetics brand"];
const SEG_HINTS = [
  "Demographic = who people are (age, gender, income, family, occupation). Geographic = where they are (region, climate, town or country).",
  "Psychographic = how they live and think (lifestyle, values, personality). Behavioural = how they act towards the product (how often they buy, loyalty, occasion, benefits sought).",
];

function genSeg(diff, rng) {
  checkDifficulty(diff, ["easy", "medium", "hard"]);
  const firm = rng.pick(SEG_FIRMS);
  const n = diff === "easy" ? 1 : 2;
  const bases = rng.shuffle(BASES.slice()).slice(0, n);
  const crit = bases.map((b) => rng.pick(SEGS[b]));
  const explanation = crit.map((c, i) => `- "${cap(c)}": **${bases[i]}**. ${SEG_WHY[bases[i]]}`).join("\n");
  if (diff === "easy") {
    return plain(`${firm} targets ${crit[0]}. Which basis of market segmentation is this?`, bases[0], rng.shuffle(BASES.slice()),
      { explanation, hints: SEG_HINTS, params: { kind: "seg", crit } });
  }
  if (diff === "medium") {
    const sq = segQ(rng, diff,`${firm} defines its target segment with two criteria:\n\n1. ${cap(crit[0])}\n2. ${cap(crit[1])}\n\nWhich basis of market segmentation does each criterion use?`,
      ["Criterion 1", "Criterion 2"], bases, [BASES, BASES], [], null, { explanation, hints: SEG_HINTS, params: { kind: "seg", crit }, plaus: nearOf(CONF_BASE, bases) });
    return withMedEsc(rng, sq, (E) => [E, E], {
      nei: "Both criteria are stated in full, so each basis can be named.",
      nca: `The right row (${bases.join(" · ")}) is among the options.`,
    });
  }
  // Hard: size of a two-criterion segment plus the basis of the second criterion.
  const N = rng.int(4, 60) * 10000;
  const a = rng.int(2, 16) * 5, b = rng.int(2, 16) * 5;
  const size = (N * a * b) / 10000;
  return {
    prompt: `${firm} is studying a town of ${fmt(N)} people. ${a}% of them are ${crit[0]}, and ${b}% of those are also ${crit[1]}. How many people are in the segment that meets both criteria, and which basis of segmentation does the second criterion use?`,
    answerType: "multi",
    parts: [
      { id: "size", label: "Segment size", ask: "People in the segment", answerType: "number", answer: size, tolerance: 0, hint: "Take the first percentage of the town, then the second percentage of that group." },
      { id: "basis", label: "Basis", ask: `Basis of "${crit[1]}"`, answerType: "choice", answer: bases[1], choices: rng.shuffle(BASES.slice()), hint: "Ask whether the criterion says who the people are, where they are, how they live and think, or how they buy and use the product." },
    ],
    explanation: `- Size = ${fmt(N)} × ${a}% × ${b}% = ${fmt(N)} × ${fmt(a / 100)} × ${fmt(b / 100)} = **${fmt(size)}**\n- "${cap(crit[1])}": **${bases[1]}**. ${SEG_WHY[bases[1]]}`,
    hints: ["The second percentage is a share of the first group, not of the whole town, so multiply the two."],
    given: [{ label: "_town", value: N }, { label: "_pct1", value: a }, { label: "_pct2", value: b }],
    params: { kind: "segHard", N, a, b, crit },
  };
}

const SEG_WHY = {
  Demographic: "It describes who the customers are.",
  Geographic: "It describes where the customers are.",
  Psychographic: "It describes their lifestyle, values or personality.",
  Behavioural: "It describes how they buy or use the product.",
};

// ---------------------------------------------------------------------------------------------
// Ticket 034: Hard and Expert kinds where figures decide the label, some leave out a fact the rule
// needs ("Not enough information"), and some leave the right label out of the list ("No correct
// answer"). Each is a multi-part question: the figure as a number part, the label as a plain choice
// part with the escape options (never in segmented options, whose Build mode could still assemble
// a removed label).

// ---- Product life cycle, Hard: an ordered rule over two years of sales changes and profit.
const PLC_ORDER = "For this exercise, apply these rules in order and use the first that fits: **1.** sales down 5% or more this year → **Decline**; **2.** a loss this year → **Introduction**; **3.** sales up 15% or more in each of the last two years → **Growth**; **4.** otherwise → **Maturity**.";
const YEAR_NAMES = ["3 years ago", "2 years ago", "Last year", "This year"];
const PLC_SCEN = ["Decline", "Introduction", "Growth", "MatLate", "MatFlat", "MatMid"];
// Which scenario a set of changes fits (the generator's own check; verify recomputes the stage).
function plcScenFits(sc, c1, c2) {
  if (sc === "Decline") return c2 <= -5;
  if (sc === "Introduction") return c2 > 0;
  if (sc === "Growth") return c2 >= 15 && c1 >= 15;
  if (sc === "MatLate") return c2 >= 15 && c1 < 15;
  if (sc === "MatFlat") return Math.abs(c2) < 5;
  return c2 >= 5 && c2 < 15; // MatMid
}

function plcHard(rng, prod) {
  const mode = escMode(rng);
  const sub = rng.next() < 0.5 ? "profit" : "history"; // which fact a "nei" question leaves out
  const scen = rng.pick(PLC_SCEN);
  const formDraw = rng.next(), yearsDraw = rng.next(), price = rng.int(8, 40);
  let sc = scen;
  if (mode === "nei") sc = sub === "profit" ? (scen === "Decline" ? "MatMid" : scen) : ["Growth", "MatLate"][PLC_SCEN.indexOf(scen) % 2];
  // Profit shown as a column, as revenue and costs, or not at all (revenue only).
  const form = mode === "nei" && sub === "profit" ? "rev"
    : sc === "Decline" ? (formDraw < 1 / 3 ? "profit" : formDraw < 2 / 3 ? "revcost" : "rev") : formDraw < 0.5 ? "profit" : "revcost";
  const k = mode === "nei" && sub === "history" ? 2 : sc === "Growth" || sc === "MatLate" ? (yearsDraw < 0.5 ? 3 : 4) : yearsDraw < 1 / 3 ? 2 : yearsDraw < 2 / 3 ? 3 : 4;
  let U, c1, c2;
  for (;;) {
    const U3 = rng.pick([20000, 24000, 25000, 40000, 50000, 60000, 80000]);
    const r2 = sc === "Decline" ? -rng.int(6, 35) : sc === "Introduction" ? rng.int(5, 120) : sc === "Growth" || sc === "MatLate" ? rng.int(16, 60) : sc === "MatFlat" ? rng.pick([-4, -3, -2, -1, 1, 2, 3, 4]) : rng.int(6, 14);
    const r1 = sc === "Growth" ? rng.int(16, 80) : sc === "MatLate" ? rng.int(1, 13) : sc === "Introduction" ? rng.int(30, 150) : sc === "Decline" ? rng.int(-20, 4) : rng.int(-3, 20);
    const r0 = rng.int(5, 60), wob = rng.pick([-100, 0, 100]);
    const U4 = U3 + Math.round((U3 * r2) / 10000) * 100 + wob;
    const U2 = Math.round(U3 / (1 + r1 / 100) / 100) * 100;
    const U1 = Math.round(U2 / (1 + r0 / 100) / 100) * 100;
    c2 = pctCh(U3, U4); c1 = pctCh(U2, U3);
    if (!safe1(c2) || !safe1(c1) || Math.abs(c2 + 5) < 0.3 || Math.abs(c2 - 15) < 0.3 || Math.abs(c1 - 15) < 0.3 || Math.abs(c2) < 0.3 || U1 <= 0) continue;
    if (!plcScenFits(sc, c1, c2)) continue;
    U = [U1, U2, U3, U4];
    break;
  }
  const P4 = sc === "Introduction" ? -rng.int(5, 80) * 1000 : sc === "Decline" ? (rng.int(-30, 60) || 5) * 1000 : rng.int(10, 200) * 1000;
  const early = sc === "Introduction";
  const Ph = [0, 1, 2].map(() => (early ? -rng.int(20, 120) : rng.int(-20, 120) || 10) * 1000);
  const P = [...Ph, P4];
  const truth = c2 <= -5 ? "Decline" : P4 < 0 ? "Introduction" : c2 >= 15 && c1 >= 15 ? "Growth" : "Maturity";
  const { choices, answer } = escChoices(rng, PLC, truth, mode);

  // The table: the last k years.
  const idx = [0, 1, 2, 3].slice(4 - k);
  const head = form === "profit" ? "| Year | Units sold | Profit |\n| --- | --- | --- |" : form === "revcost" ? "| Year | Units sold | Revenue | Costs |\n| --- | --- | --- | --- |" : "| Year | Units sold | Revenue |\n| --- | --- | --- |";
  const row = (i) => form === "profit" ? `| ${YEAR_NAMES[i]} | ${fmt(U[i])} | ${money(P[i])} |`
    : form === "revcost" ? `| ${YEAR_NAMES[i]} | ${fmt(U[i])} | ${money(U[i] * price)} | ${money(U[i] * price - P[i])} |`
      : `| ${YEAR_NAMES[i]} | ${fmt(U[i])} | ${money(U[i] * price)} |`;
  const R4 = U[3] * price, C4 = R4 - P4;
  const ch2 = round1(c2), ch1 = round1(c1);
  const prompt = `Figures for ${prod}:\n\n${head}\n${idx.map(row).join("\n")}\n\n${PLC_ORDER} Work out this year's sales change (to 1 decimal place), then name the stage.`;

  // Explanation.
  const steps = [`Sales change this year = (${fmt(U[3])} − ${fmt(U[2])}) ÷ ${fmt(U[2])} × 100 = ${signed(ch2)}.`];
  let missing = "";
  if (c2 <= -5) steps.push(`That is a fall of 5% or more, so rule 1 gives Decline${form === "rev" ? " (profit is not needed)" : ""}.`);
  else {
    steps.push(`That is not a fall of 5% or more, so rule 1 does not apply.`);
    if (form === "rev") { steps.push("Rule 2 needs this year's profit, but only revenue is given (no costs)."); missing = "this year's profit"; }
    else {
      steps.push(form === "profit" ? `This year's result is ${profitTxt(P4)}.` : `This year's profit = ${money(R4)} − ${money(C4)} = ${money(P4)}.`);
      if (P4 < 0) steps[2] += " A loss, so rule 2 gives Introduction.";
      else if (c2 < 15) steps.push(`A profit, so rule 2 does not apply; a ${signed(ch2)} rise is below 15%, so rule 3 fails and rule 4 gives Maturity.`);
      else if (k < 3) { steps.push("A profit, so rule 2 does not apply. Rule 3 also needs last year's sales change, but the table starts last year."); missing = "the sales figure from two years ago"; }
      else steps.push(`A profit, so rule 2 does not apply. Last year's change = (${fmt(U[2])} − ${fmt(U[1])}) ÷ ${fmt(U[1])} × 100 = ${signed(ch1)}, ${c1 >= 15 ? "so both rises are 15% or more and rule 3 gives Growth" : "below 15%, so rule 3 fails and rule 4 gives Maturity"}.`);
    }
  }
  steps.push(escEnd(answer, truth, choices, missing, "Stage"));

  // Why each wrong option is tempting.
  const gives = `${signed(ch2)} this year`;
  const fullWhy = (l) => {
      if (l === "Decline") return `Decline needs sales down 5% or more this year; they changed by ${gives}.`;
      if (l === "Introduction") return truth === "Decline" ? `Rule 1 comes first: sales fell ${signed(-ch2).replace("+", "")}, so it is Decline even with a loss.` : `Introduction needs a loss this year, but the result was ${profitTxt(P4)}.`;
      if (l === "Growth") return truth === "Decline" || truth === "Introduction" ? `An earlier rule already fits, so rule 3 is never reached.` : c2 < 15 ? `Growth needs rises of 15% or more in both years; this year was ${signed(ch2)}.` : `Growth needs both years up 15% or more; last year was only ${signed(ch1)}.`;
      return `Maturity is the "otherwise" rule; an earlier rule fits here.`;
    };
  const labelWhy = answer !== NEI ? fullWhy
    : (l) => l === "Decline" || (l === "Introduction" && form !== "rev") ? fullWhy(l) : `Guessed ${l}, but ${missing} isn't given, and the rule you reach needs it.`;
  const neiWhy = form === "rev" && c2 <= -5 ? `Profit isn't given, but rule 1 already decides: sales fell 5% or more.`
    : c2 >= 15 && P4 > 0 && k >= 3 ? `Every figure is given: this year ${signed(ch2)}, last year ${signed(ch1)}, and ${profitTxt(P4)}.`
      : `Every figure the rules need is given: this year's change (${signed(ch2)})${c2 > -5 ? ` and this year's result (${profitTxt(P4)})` : ""}.`;
  const choiceWhy = escWhy(choices, answer, truth, labelWhy, neiWhy);

  const given = [{ label: "_last", value: U[2] }, { label: "_now", value: U[3] }];
  if (k >= 3) given.push({ label: "_prev", value: U[1] });
  return {
    prompt, answerType: "multi",
    parts: [
      { id: "change", label: "Sales change", ask: "Sales change this year (%)", answerType: "number", answer: ch2, tolerance: 0.05, hint: "(this year − last year) ÷ last year × 100." },
      { id: "stage", label: "Stage", ask: "Stage of the life cycle", answerType: "choice", answer, choices, choiceWhy, hint: "Go through the rules in order and stop at the first that fits." },
    ],
    explanation: steps.map((x, i) => `${i + 1}. ${x}`).join("\n"),
    hints: ["Sales change % = (this year − last year) ÷ last year × 100.", "Go through the rules in order: a fall of 5% or more decides it at once; otherwise profit comes next.", ESC_HINT],
    given,
    params: { kind: "plcH", U: idx.map((i) => U[i]), P: form === "profit" ? P4 : null, R: form === "profit" ? null : R4, C: form === "revcost" ? C4 : null },
  };
}

// ---- Life cycle and Boston matrix together (Expert), with escapes in both choice parts.
function plcExpert(rng, prod, stage0, n0) {
  const mode = escMode(rng);
  const which = rng.next() < 0.5 ? "stage" : "cat";
  const highG = rng.next() < 0.5, highS = rng.next() < 0.5;
  const g = highG ? rng.int(12, 28) : rng.int(-4, 8);
  const r10 = highS ? rng.int(12, 30) : rng.int(2, 8);
  const altStage = rng.pick(["Introduction", "Growth", "Maturity"]);
  const alt = plcNumbers(rng, altStage);
  const price = rng.int(8, 40), M = rng.int(30, 400);
  const noProfit = mode === "nei" && which === "stage";
  const noGrowth = mode === "nei" && which === "cat";
  const stage = noProfit && stage0 === "Decline" ? altStage : stage0;
  const { L, T, profit } = noProfit && stage0 === "Decline" ? alt : n0;
  const ch = round1(((T - L) / L) * 100);
  const cat = bcgOf(highG, highS);
  const sc = escChoices(rng, PLC, stage, which === "stage" ? mode : null);
  const cc = escChoices(rng, BCG, cat, which === "cat" ? mode : null);
  const prompt = `Last year ${prod} sold ${fmt(L)} units. This year it sold ${fmt(T)} units, with revenue of ${money(T * price)}${noProfit ? "" : ` and ${profitTxt(profit)}`}. ` +
    (noGrowth ? `Its market is worth $${M} million this year, and its relative market share is ${fmt(r10 / 10)}.` : `Its market, worth $${M} million this year, is ${growTxt(g)}, and its relative market share is ${fmt(r10 / 10)}.`) +
    `\n\n${PLC_RULE} ${BCG_RULE} Work out the sales change (to 1 decimal place), then name the life-cycle stage and the Boston matrix category.`;
  const chStep = `Sales change = (${fmt(T)} − ${fmt(L)}) ÷ ${fmt(L)} × 100 = ${signed(ch)}.`;
  const stStep = noProfit ? `Sales did not fall 5% or more, so the stage depends on this year's profit, which is not given (revenue is not profit).`
    : `With ${profitTxt(profit)}, the life-cycle rules give ${stage}.`;
  const bcStep = noGrowth ? `The Boston matrix needs the market's growth; only its size this year is given.`
    : `Growth ${g}% is ${highG ? "above" : "not above"} 10% and relative share ${fmt(r10 / 10)} is ${highS ? "above" : "below"} 1, so the matrix gives ${cat}.`;
  const steps = [chStep, stStep, bcStep,
    escEnd(sc.answer, stage, sc.choices, "this year's profit", "Stage"),
    escEnd(cc.answer, cat, cc.choices, "the market growth rate", "Boston category")];
  const stWhy = sc.answer === NEI ? (l) => `Guessed ${l}, but profit isn't given; revenue alone can't tell a loss from a profit.`
    : (l) => `${l} does not fit: sales changed ${signed(ch)} with ${profitTxt(profit)}.`;
  const bcWhy = cc.answer === NEI ? (l) => `Guessed ${l}, but the market's growth isn't given, only its size this year.`
    : (l) => `${l} needs ${BCG_AXES[l][0] ? "high" : "low"} growth and ${BCG_AXES[l][1] ? "high" : "low"} share; here growth is ${g}% and share ${fmt(r10 / 10)}.`;
  return {
    prompt, answerType: "multi",
    parts: [
      { id: "change", label: "Sales change", ask: "Sales change (%)", answerType: "number", answer: ch, tolerance: 0.05, hint: "(this year − last year) ÷ last year × 100." },
      { id: "stage", label: "Stage", ask: "Life-cycle stage", answerType: "choice", answer: sc.answer, choices: sc.choices, hint: "Use the sales change, then check whether the rule you reach needs profit.",
        choiceWhy: escWhy(sc.choices, sc.answer, stage, stWhy, noProfit ? null : `Every figure is given: ${signed(ch)} and ${profitTxt(profit)}.`) },
      { id: "cat", label: "Boston", ask: "Boston matrix category", answerType: "choice", answer: cc.answer, choices: cc.choices, hint: "The matrix needs the market's growth and the relative share.",
        choiceWhy: escWhy(cc.choices, cc.answer, cat, bcWhy, noGrowth ? null : `Every figure is given: growth ${g}% and relative share ${fmt(r10 / 10)}.`) },
    ],
    explanation: steps.map((x, i) => `${i + 1}. ${x}`).join("\n") + "\n\nThe life cycle follows the product's own sales and profit; the Boston matrix compares its market's growth and its share against rivals.",
    hints: [PLC_HINTS[0], PLC_HINTS[1], BCG_HINTS[1], ESC_HINT],
    given: [{ label: "_last", value: L }, { label: "_now", value: T }],
    params: { kind: "plcX", L, T, profit: noProfit ? null : profit, g: noGrowth ? null : g, r10 },
  };
}

// ---- Boston matrix, Hard: relative share as a number, the category with escapes.
function bostonHard(rng, prod) {
  const mode = escMode(rng);
  const highG = rng.next() < 0.5, highS = rng.next() < 0.5;
  const { A, B, S, R } = bcgNumbers(rng, highG, highS);
  const own = Math.round((S * rng.int(70, 130)) / 100), showOwn = rng.next() < 0.5;
  const noA = mode === "nei";
  const g = round1(((B - A) / A) * 100), r = round2(S / R);
  const cat = bcgOf(g > BCG_GROWTH, r > BCG_SHARE);
  const { choices, answer } = escChoices(rng, BCG, cat, mode);
  const ownTxt = showOwn ? ` (it sold $${own} million last year)` : "";
  const prompt = (noA ? `The market for ${prod} is worth $${B} million this year.` : `The market for ${prod} was worth $${A} million last year and $${B} million this year.`) +
    ` ${cap(prod)} sold $${S} million this year${ownTxt}; its largest rival sold $${R} million. ${BCG_RULE} Work out the relative market share (to 2 decimal places), then name the category.`;
  const steps = [
    `Relative share = ${S} ÷ ${R} = ${fmt(r)}, so share is ${r > BCG_SHARE ? "high" : "low"}.`,
    noA ? `Market growth needs last year's market size, which is not given${showOwn ? " (its own sales growth is not market growth)" : ""}.`
      : `Market growth = (${B} − ${A}) ÷ ${A} × 100 = ${signed(g)}, so growth is ${g > BCG_GROWTH ? "high" : "low"}${showOwn ? " (its own sales figure last year is not needed)" : ""}.`,
    escEnd(answer, cat, choices, "last year's market size", "Category"),
  ];
  const labelWhy = noA ? (l) => `Guessed ${l}, but last year's market size isn't given, so market growth can't be worked out.`
    : (l) => `${l} needs ${BCG_AXES[l][0] ? "high" : "low"} growth and ${BCG_AXES[l][1] ? "high" : "low"} share; here growth is ${signed(g)} and share ${fmt(r)}.`;
  const choiceWhy = escWhy(choices, answer, cat, labelWhy, `Every figure is given: market growth = ${signed(g)}, relative share = ${fmt(r)}.`);
  const given = [{ label: "_now", value: B }, { label: "_sales", value: S }, { label: "_rival", value: R }];
  if (!noA) given.unshift({ label: "_last", value: A });
  return {
    prompt, answerType: "multi",
    parts: [
      { id: "share", label: "Relative share", ask: "Relative market share (2 dp)", answerType: "number", answer: r, tolerance: 0.005, hint: "Its sales ÷ the largest rival's sales." },
      { id: "cat", label: "Category", ask: "Boston matrix category", answerType: "choice", answer, choices, choiceWhy, hint: "You need the market's growth too: (this year − last year) ÷ last year × 100." },
    ],
    explanation: steps.map((x, i) => `${i + 1}. ${x}`).join("\n"),
    hints: ["Relative share = your sales ÷ the largest rival's sales (yours on top).", "Market growth % = (market this year − market last year) ÷ market last year × 100: the market, not the product's own sales.", ESC_HINT],
    given,
    params: { kind: "bcgH", A: noA ? null : A, B, S, R },
  };
}

// ---- Boston matrix, Expert: a three-product portfolio, one choice part per product.
function bostonExpert(rng) {
  const mode = escMode(rng);
  const slot = rng.int(0, 2), trapSlot = rng.int(0, 2), trapOn = rng.next() < 0.5;
  const prods = rng.shuffle(PRODUCTS.slice()).slice(0, 3);
  const cats = [];
  const data = prods.map(() => {
    const highG = rng.next() < 0.5, highS = rng.next() < 0.5;
    cats.push(bcgOf(highG, highS));
    const d = bcgNumbers(rng, highG, highS);
    return { ...d, own: Math.round((d.S * rng.int(70, 130)) / 100) };
  });
  const L3 = ["A", "B", "C"];
  const ec = data.map((_, i) => escChoices(rng, BCG, cats[i], i === slot ? mode : null));
  const nk = "not known";
  const rows = data.map((d, i) => `| ${L3[i]}: ${prods[i]} | ${mode === "nei" && i === slot ? nk : `$${d.A}m`} | $${d.B}m | $${d.S}m | $${d.R}m | ${mode !== "nei" && trapOn && i === trapSlot ? nk : `$${d.own}m`} |`).join("\n");
  const prompt = `A firm's portfolio has three products:\n\n| Product | Market last year | Market this year | Its sales | Largest rival's sales | Its sales last year |\n| --- | --- | --- | --- | --- | --- |\n${rows}\n\n${BCG_RULE} Place each product in the matrix.`;
  const steps = data.map((d, i) => {
    const r = round2(d.S / d.R);
    if (mode === "nei" && i === slot) return `${L3[i]}: relative share = ${d.S} ÷ ${d.R} = ${fmt(r)}. ${escEnd(ec[i].answer, cats[i], ec[i].choices, "last year's market size")}`;
    const g = round1(((d.B - d.A) / d.A) * 100);
    return `${L3[i]}: growth = (${d.B} − ${d.A}) ÷ ${d.A} × 100 = ${signed(g)}; relative share = ${d.S} ÷ ${d.R} = ${fmt(r)}. ${escEnd(ec[i].answer, cats[i], ec[i].choices, "")}`;
  });
  const parts = data.map((d, i) => {
    const nei = ec[i].answer === NEI;
    const g = round1(((d.B - d.A) / d.A) * 100), r = round2(d.S / d.R);
    const why = nei ? (l) => `Guessed ${l}, but product ${L3[i]}'s market size last year isn't known, so its market growth can't be worked out.`
      : (l) => `${l} needs ${BCG_AXES[l][0] ? "high" : "low"} growth and ${BCG_AXES[l][1] ? "high" : "low"} share; here growth is ${signed(g)} and share ${fmt(r)}.`;
    const neiWhy = trapOn && i === trapSlot ? `Only its own sales last year are missing, and the matrix doesn't use them: market growth ${signed(g)}, share ${fmt(r)}.` : `Every figure is given: market growth ${signed(g)}, relative share ${fmt(r)}.`;
    return { id: L3[i].toLowerCase(), label: `Product ${L3[i]}`, ask: `Category of product ${L3[i]}`, answerType: "choice", answer: ec[i].answer, choices: ec[i].choices,
      choiceWhy: escWhy(ec[i].choices, ec[i].answer, cats[i], why, neiWhy), hint: "Market growth from the two market sizes, relative share from its sales and the rival's." };
  });
  return {
    prompt, answerType: "multi", parts,
    explanation: steps.map((x, i) => `${i + 1}. ${x}`).join("\n") + "\n\nA typical plan uses the cash cows' cash to build question marks and hold stars, and divests dogs.",
    hints: ["Work through one product at a time: market growth first, then relative share.", "Growth % = (market this year − market last year) ÷ market last year × 100. The product's own sales last year are not part of the matrix.", ESC_HINT],
    params: { kind: "bcgX", data: data.map((d, i) => ({ A: mode === "nei" && i === slot ? null : d.A, B: d.B, S: d.S, R: d.R })) },
  };
}

// ---- Ansoff matrix, Hard: new or existing judged from last year's sales shares.
const ANSOFF_SHARE_RULE = "For this exercise, a product or a customer group counts as **existing** if it made at least 10% of the firm's sales last year, and as **new** if it made less than 10% (or nothing).";
const shortProd = (s) => s.replace(/^(a |an )(range of |line of )?/, "");
function ansoffShares(rng, f) {
  const mode = escMode(rng);
  const unit = rng.pick([2, 4, 5, 8]); // $ thousand per 1% of sales
  const pMain = rng.int(50, 80), pk = rng.next(), pLow = rng.int(2, 8), pHigh = rng.int(12, 30);
  const cMain = rng.int(50, 80), cHighOn = rng.next() < 0.5, cLow = rng.int(2, 8), cHigh = rng.int(12, 30);
  const othNei = rng.int(12, 40), othLow = rng.int(3, 8), rd = rng.next();
  const useNewProd = rng.next() < 0.7, useNewMkt = rng.next() < 0.7;
  const np = shortProd(f.newProd);
  // Products: main, the second line (or not sold yet), other products.
  const prodRep = pk < 0.2 ? "none" : "row";
  const pSecond = prodRep === "none" ? 0 : pk < 0.6 ? pLow : Math.min(pHigh, 95 - pMain);
  // Customer groups: the plan's new group is a row, not sold to yet, or inside Other customers.
  const mktUse = mode === "nei" ? true : useNewMkt;
  const mktRep = mode === "nei" ? "other" : rd < 0.6 ? "row" : rd < 0.85 ? "none" : "otherLow";
  let cM, cSecond, cOther;
  if (mktRep === "row") { cM = cMain; cSecond = cHighOn ? Math.min(cHigh, 95 - cMain) : cLow; cOther = 100 - cM - cSecond; }
  else if (mktRep === "none") { cM = cMain; cSecond = 0; cOther = 100 - cM; }
  else { cOther = mktRep === "other" ? othNei : othLow; cM = 100 - cOther; cSecond = null; }
  const pOther = 100 - pMain - pSecond;
  const k$ = (pct) => `$${fmt(pct * unit * 1000)}`;
  const prodRows = [[cap(f.prod), pMain], ...(prodRep === "row" ? [[cap(np), pSecond]] : []), ["Other products", pOther]];
  const custRows = [[cap(f.mkt), cM], ...(mktRep === "row" ? [[cap(f.newMkt), cSecond]] : []), ["Other customers", cOther]];
  const notes = [];
  if (prodRep === "none") notes.push(`It does not sell ${np} yet.`);
  if (mktRep === "none") notes.push(`It does not sell to ${f.newMkt} yet.`);
  if (mktRep === "other" || mktRep === "otherLow") notes.push(`Its sales to ${f.newMkt} are counted in Other customers.`);
  const planProd = useNewProd ? np : f.prod, planMkt = mktUse ? f.newMkt : f.mkt;
  const pShare = useNewProd ? pSecond : pMain;
  const mShare = mktUse ? (mktRep === "row" ? cSecond : mktRep === "none" ? 0 : null) : cM;
  const prodNew = pShare < 10;
  const mktNew = mShare === null ? (mktRep === "otherLow" ? true : null) : mShare < 10;
  const truth = mktNew === null ? null : ansoffOf(prodNew, mktNew);
  const { choices, answer } = escChoices(rng, ANSOFF, truth || "Market penetration", mode);
  const table = (h, rows) => `| ${h} | Sales |\n| --- | --- |\n${rows.map(([n, v]) => `| ${n} | ${k$(v)} |`).join("\n")}`;
  const prompt = `**${f.firm}**'s sales last year, by product and by customer group:\n\n${table("Product", prodRows)}\n\n${table("Customer group", custRows)}\n\n${notes.length ? notes.join(" ") + " " : ""}Next year it plans to sell ${planProd} to ${planMkt}.\n\n${ANSOFF_SHARE_RULE} What share of last year's sales did ${planProd} make (as a whole-number %), and which Ansoff strategy is the plan?`;
  const total = 100 * unit * 1000;
  const mTxt = mktNew === null ? "unknown" : mShare === null ? `under ${cOther}%` : `${mShare}%`;
  const steps = [
    `Total sales = ${money(total)} (both tables add up to it).`,
    `${cap(planProd)}: ${pShare ? `${k$(pShare)} ÷ ${money(total)} × 100 = ${pShare}%` : "nothing yet, 0%"}, so the product is ${prodNew ? "new" : "existing"}.`,
    mShare !== null ? `${cap(planMkt)}: ${mShare ? `${k$(mShare)} ÷ ${money(total)} × 100 = ${mShare}%` : "nothing yet, 0%"}, so the market is ${mktNew ? "new" : "existing"}.`
      : mktRep === "otherLow" ? `${cap(planMkt)} is inside Other customers, which made only ${cOther}% in all, so it made under 10%: a new market.`
        : `${cap(planMkt)} is inside Other customers (${cOther}% in all), so its own share could be above or below 10%.`,
    truth ? `A ${prodNew ? "new" : "existing"} product in a ${mktNew ? "new" : "existing"} market is ${truth}.` : "The matrix needs to know whether the market is new or existing.",
    escEnd(answer, truth, choices, `the share of sales to ${planMkt}`, "Strategy"),
  ];
  const labelWhy = answer === NEI ? (l) => `Guessed ${l}, but sales to ${planMkt} are inside Other customers (${cOther}%), so their share could be above or below 10%.`
    : (l) => `${l} needs ${PLAN_NEWNESS[l].prodNew ? "a new" : "an existing"} product and ${PLAN_NEWNESS[l].mktNew ? "a new" : "an existing"} market; here the product made ${pShare}% and the market ${mTxt}.`;
  const neiWhy = mktRep === "otherLow" && mktUse ? `Other customers made only ${cOther}% in all, so ${planMkt} must be under 10%: a new market.` : `Every figure is given: the product made ${pShare}% and the market ${mTxt}.`;
  const choiceWhy = escWhy(choices, answer, truth, labelWhy, neiWhy);
  return {
    prompt, answerType: "multi",
    parts: [
      { id: "share", label: "Product share", ask: `${cap(planProd)}: share of sales (%)`, answerType: "number", answer: pShare, tolerance: 0, fuzzyNumber: 0, hint: "Add up a table to get total sales, then divide the product's sales by it." },
      { id: "strat", label: "Strategy", ask: "Ansoff strategy", answerType: "choice", answer, choices, choiceWhy, hint: "Judge the product and the market with the 10% rule, then read the matrix." },
    ],
    explanation: steps.map((x, i) => `${i + 1}. ${x}`).join("\n"),
    hints: ["Total sales = the sum of either table. A share = its sales ÷ total × 100.", "At least 10% = existing, under 10% = new, for the product and for the customer group.", ESC_HINT],
    params: { kind: "ansoffShare", firm: f.firm, prodRows, custRows, planProd: cap(planProd), planMkt: cap(planMkt), prodRep, mktRep, unit },
  };
}

// ---- Marketing mix, Hard: which P gets the most money from a budget table.
function mixBudget(rng, food, f) {
  const mode = escMode(rng);
  const extra = rng.next(); // full questions: < 0.35 a partner-paid decision, < 0.6 an unagreed cost in the top P
  const pool = [];
  for (const b of [MIX, MIX_HARD]) for (const P of PS) for (const t of b[P]) if (fitsFirm(t, food)) pool.push({ P, t });
  const kindX = mode === "nei" ? "tbc" : extra < 0.35 ? "outside" : extra < 0.6 ? "tbcTop" : "none";
  let items, costs, xItem, xCost, tot, leader, askP;
  for (let tries = 0; ; tries++) {
    const pick = rng.shuffle(pool.slice()).slice(0, 6);
    items = pick.slice(0, 5); xItem = pick[5];
    costs = items.map(() => rng.int(4, 40) * 1000); xCost = rng.int(10, 40) * 1000;
    tot = Object.fromEntries(PS.map((P) => [P, 0]));
    items.forEach((x, i) => { tot[x.P] += costs[i]; });
    const sorted = PS.slice().sort((a, b) => tot[b] - tot[a]);
    leader = sorted[0];
    const cands = PS.filter((P) => tot[P] > 0 && !((kindX === "tbc" || kindX === "tbcTop") && P === xItem.P));
    askP = cands.length ? rng.pick(cands) : null;
    if (tot[sorted[0]] === tot[sorted[1]] || !askP) continue;
    if (kindX === "tbc" && xItem.P === leader) continue;
    if (kindX === "tbcTop" && xItem.P !== leader) continue;
    break;
  }
  const tbc = kindX === "tbc" || kindX === "tbcTop";
  const truth = leader;
  const { choices, answer } = escChoices(rng, PS, truth, mode);
  const txt = (x) => cap(fill(stripTag(x.t), f));
  const rows = items.map((x, i) => `| ${i + 1} | ${txt(x)} | ${money(costs[i])} |`);
  if (tbc) rows.push(`| 6 | ${txt(xItem)} | Not agreed yet |`);
  const note = kindX === "outside" ? `\n\nA retail partner pays the ${money(xCost)} for one more decision (${txt(xItem).replace(/^./, (c) => c.toLowerCase())}), so it is not part of this budget.` : "";
  const prompt = `**${f.firm}** has drawn up next year's marketing budget:\n\n| # | Decision | Cost |\n| --- | --- | --- |\n${rows.join("\n")}${note}\n\nFor this exercise, the P that gets the most money is the one whose decisions in this budget cost the most in total. How much is budgeted for **${askP}** decisions, and which P gets the most money?`;
  const sortTxt = [...items, ...(tbc ? [xItem] : [])].map((x, i) => `${i + 1} → ${x.P}`).join("; ");
  const totTxt = PS.map((P) => `${P} ${money(tot[P])}`).join(", ");
  const askItems = items.map((x, i) => (x.P === askP ? costs[i] : null)).filter((v) => v !== null);
  const steps = [
    `Sort the decisions: ${sortTxt}.`,
    `Totals from the agreed costs: ${totTxt}.`,
    `${askP}: ${askItems.length > 1 ? `${askItems.map(money).join(" + ")} = ` : ""}${money(tot[askP])}.`,
  ];
  if (kindX === "tbc") steps.push(`Decision 6 is a ${xItem.P} decision with no agreed cost: ${leader} leads by ${money(tot[leader] - tot[xItem.P])}, but a large enough cost would put ${xItem.P} on top.`);
  else if (kindX === "tbcTop") steps.push(`Decision 6 has no agreed cost, but it is a ${leader} decision, so it can only add to the leader: ${leader} stays on top.`);
  else if (kindX === "outside") steps.push(`The partner-paid decision is not in the budget, so it is left out: ${leader} gets the most.`);
  else steps.push(`${leader} gets the most.`);
  steps.push(escEnd(answer, truth, choices, `the cost of decision 6`, "Most money"));
  const withX = kindX === "outside" ? (() => { const t2 = { ...tot }; t2[xItem.P] += xCost; return PS.slice().sort((a, b) => t2[b] - t2[a])[0]; })() : null;
  const labelWhy = answer === NEI ? (l) => `Guessed ${l}, but decision 6 (${xItem.P}) has no agreed cost, and a large one would put ${xItem.P} on top.`
    : (l) => withX && l === withX && withX !== leader ? `${l} only comes out on top if you count the partner-paid decision, which is not in this budget.`
      : tot[l] === 0 ? `No decision in the budget is a ${l} decision.` : `${l} gets ${money(tot[l])}, less than ${leader}'s ${money(tot[leader])}.`;
  const neiWhy = kindX === "tbcTop" ? `Decision 6's cost isn't agreed, but it is a ${leader} decision, so ${leader} stays on top whatever it costs.` : "Every cost the comparison needs is in the table.";
  const choiceWhy = escWhy(choices, answer, truth, labelWhy, neiWhy);
  return {
    prompt, answerType: "multi",
    parts: [
      { id: "spend", label: "Spend", ask: `Total budgeted for ${askP} ($)`, answerType: "number", answer: tot[askP], tolerance: 0, fuzzyNumber: 0, hint: `Add the costs of every ${askP} decision in the table.` },
      { id: "top", label: "Most money", ask: "Which P gets the most money?", answerType: "choice", answer, choices, choiceWhy, hint: "Compare the four totals; think about what an unagreed cost could do." },
    ],
    explanation: steps.map((x, i) => `${i + 1}. ${x}`).join("\n"),
    hints: ["Sort each decision into Product, Price, Place or Promotion first.", "Add the costs for each P, counting only spending from this budget.", ESC_HINT],
    params: { kind: "mixBudget", templates: items.map((x) => x.t), costs, tbc: tbc ? xItem.t : null, askP },
  };
}

// ---------------------------------------------------------------------------------------------
// Entry point

export function generate({ subtopic, difficulty, rng }) {
  switch (subtopic) {
    case "marketing-mix": return genMix(difficulty, rng);
    case "ansoff": return genAnsoff(difficulty, rng);
    case "boston": return genBoston(difficulty, rng);
    case "life-cycle": return genPLC(difficulty, rng);
    case "pricing": return genPricing(difficulty, rng);
    case "segmentation": return genSeg(difficulty, rng);
    default: throw new Error(`Unknown subtopic: ${subtopic}`);
  }
}

// ---------------------------------------------------------------------------------------------
// Verify: recompute the expected answer from the stated facts, then check the question's shape.
// Returns an array (segmented), a string (plain choice), a number, or { partId: value } (multi).

function findPricing(t) {
  const easy = groupOf(PRICING, t);
  return easy;
}

function expected(p) {
  switch (p.kind) {
    case "mix": {
      const banks = p.hard ? [MIX, MIX_HARD] : [MIX];
      const out = p.templates.map((t) => {
        const hits = banks.map((b) => groupOf(b, t)).filter(Boolean);
        const inBoth = banks.length === 2 && PS.some((P) => MIX[P].includes(t)) && PS.some((P) => MIX_HARD[P].includes(t));
        return hits.length === 1 && !inBoth ? hits[0] : null;
      });
      if (out.includes(null)) return null;
      return out.length === 1 ? out[0] : out;
    }
    case "ansoffPick": {
      const fm = ANSOFF_FIRMS.filter((x) => x.firm === p.firm);
      if (fm.length !== 1 || !Array.isArray(p.plans) || p.plans.length < 5 || p.plans.length > 6) return null;
      const gs = p.plans.map((t) => {
        const g = groupOf(ANSOFF_PLANS, t);
        return g && ansoffOf(t.includes("{newProd}"), t.includes("{newMkt}")) === g ? g : null;
      });
      if (gs.includes(null) || new Set(p.plans).size !== p.plans.length) return null;
      const hits = gs.filter((g) => g === p.strat).length;
      if (hits === 0) return NCA; // the plan that fits was left out
      if (hits !== 1) return null;
      return `It ${fill(p.plans[gs.indexOf(p.strat)], fm[0])}`;
    }
    case "ansoff": {
      // Find each plan's template group, then apply the matrix to its newness.
      const strats = p.plans.map((t) => {
        const g = groupOf(ANSOFF_PLANS, t);
        if (!g) return null;
        const usesNewProd = t.includes("{newProd}"), usesNewMkt = t.includes("{newMkt}");
        return ansoffOf(usesNewProd, usesNewMkt) === g ? g : null;
      });
      if (strats.includes(null)) return null;
      if (strats.length === 1) {
        if (!p.seg) return strats[0];
        const t = p.plans[0];
        return [t.includes("{newProd}") ? "New" : "Existing", t.includes("{newMkt}") ? "New" : "Existing", strats[0]];
      }
      const r = (s) => ({ "Market penetration": 0, Diversification: 2 }[s] ?? 1);
      if (r(strats[0]) === r(strats[1])) return null;
      return [strats[0], strats[1], r(strats[0]) > r(strats[1]) ? "Plan A" : "Plan B"];
    }
    case "bcgEasy": return bcgOf(p.g > 10, p.r10 > 10);
    case "bcgMed": {
      if (Math.abs(p.s / p.t - 1) < 0.1) return null;
      const hg = p.g > 10, hs = p.s > p.t;
      return [hg ? "High" : "Low", hs ? "High" : "Low", bcgOf(hg, hs)];
    }
    case "bcgH": {
      // Growth by cross-multiplication; no market size last year means the category can't be judged.
      if (Math.abs(p.S - p.R) < 0.1 * p.R) return null;
      const share = round2(p.S / p.R);
      if (p.A === null || p.A === undefined) return { share, cat: NEI };
      if (Math.abs(p.B / p.A - 1.1) < 0.01) return null;
      return { share, cat: bcgOf(p.B * 10 > p.A * 11, p.S > p.R) };
    }
    case "bcgX": {
      if (!Array.isArray(p.data) || p.data.length !== 3) return null;
      const out = {};
      p.data.forEach((d, i) => { out["abc"[i]] = d.A === null || d.A === undefined ? NEI : bcgOf(d.B * 10 > d.A * 11, d.S > d.R); });
      return out;
    }
    case "plcEasy": return groupOf(PLC_DESC, p.desc);
    case "plc": {
      const chg = signed(round1((p.T / p.L - 1) * 100));
      if (p.profit === null || p.profit === undefined) return p.T * 20 <= p.L * 19 ? [chg, "Decline"] : [NEI, NEI];
      const st = plcOf(p.L, p.T, p.profit);
      return st ? [chg, st] : null;
    }
    case "plcH": {
      // Ordered rules: a fall of 5%+ → Decline; a loss → Introduction; up 15%+ in both of the last
      // two years → Growth; otherwise Maturity. Profit is the profit column, or revenue − costs.
      const U = p.U;
      if (!Array.isArray(U) || U.length < 2) return null;
      const n = U.length, last = U[n - 2], now = U[n - 1];
      const change = round1(((now - last) * 100) / last);
      if (now * 20 <= last * 19) return { change, stage: "Decline" };
      const profit = typeof p.P === "number" ? p.P : typeof p.R === "number" && typeof p.C === "number" ? p.R - p.C : null;
      if (profit === null) return { change, stage: NEI };
      if (profit < 0) return { change, stage: "Introduction" };
      if (now * 20 < last * 23) return { change, stage: "Maturity" };
      if (n < 3) return { change, stage: NEI };
      return { change, stage: last * 20 >= U[n - 3] * 23 ? "Growth" : "Maturity" };
    }
    case "plcX": {
      const change = round1(((p.T - p.L) * 100) / p.L);
      let stage;
      if (p.T * 20 <= p.L * 19) stage = "Decline";
      else if (p.profit === null || p.profit === undefined) stage = NEI;
      else stage = plcOf(p.L, p.T, p.profit);
      if (!stage) return null;
      let cat = NEI;
      if (p.g !== null && p.g !== undefined) {
        if (Math.abs(p.g - 10) < 1 || Math.abs(p.r10 - 10) < 1) return null;
        cat = bcgOf(p.g > 10, p.r10 > 10);
      }
      return { change, stage, cat };
    }
    case "ansoffShare": {
      // Shares from the tables; both tables must add to the same total.
      const sum = (rows) => rows.reduce((a, r) => a + r[1], 0);
      const T = sum(p.prodRows);
      if (T !== sum(p.custRows) || T <= 0) return null;
      const share = (rows, name) => { const r = rows.find((x) => x[0] === name); return r ? (r[1] * 100) / T : null; };
      const ps = share(p.prodRows, p.planProd);
      const prodShare = ps === null ? (p.prodRep === "none" ? 0 : null) : ps;
      if (prodShare === null || Math.abs(prodShare - 10) < 1) return null;
      let ms = share(p.custRows, p.planMkt), mktNew;
      if (ms === null) {
        if (p.mktRep === "none") mktNew = true;
        else {
          const oth = share(p.custRows, "Other customers");
          if (oth === null) return null;
          mktNew = oth < 10 ? true : null; // all of Other is under 10%, or the group's share is unknown
        }
      } else { if (Math.abs(ms - 10) < 1) return null; mktNew = ms < 10; }
      return { share: Math.round(prodShare), strat: mktNew === null ? NEI : ansoffOf(prodShare < 10, mktNew) };
    }
    case "mixBudget": {
      const pOf = (t) => {
        const hits = [MIX, MIX_HARD].map((b) => groupOf(b, t)).filter(Boolean);
        return hits.length === 1 ? hits[0] : null;
      };
      const ps = p.templates.map(pOf);
      if (ps.includes(null)) return null;
      const tot = Object.fromEntries(PS.map((P) => [P, 0]));
      ps.forEach((P, i) => { tot[P] += p.costs[i]; });
      const best = Math.max(...PS.map((P) => tot[P]));
      const tops = PS.filter((P) => tot[P] === best);
      if (tops.length !== 1) return null;
      let top = tops[0];
      if (p.tbc) {
        const xP = pOf(p.tbc);
        if (!xP || xP === p.askP) return null;
        if (xP !== top) top = NEI; // an unagreed cost could lift another P to the top
      }
      return { spend: tot[p.askP], top };
    }
    case "priceEasy": return findPricing(p.t);
    case "priceScen": {
      const g = groupOf(PRICE_SCEN, p.t);
      return g ? [g, ...PRICE_ROWS[g]] : null;
    }
    case "costplus": return round2(((p.v * p.n + p.Fc) / p.n) * ((100 + p.m) / 100));
    case "markup": return { markup: round2(((p.p - p.c) * 100) / p.c), margin: round2(100 - (p.c * 100) / p.p) };
    case "targetMargin": {
      const price = p.c / (1 - p.M / 100);
      return { price: round2(price), markup: round2(((price - p.c) * 100) / p.c) };
    }
    case "saleMargin": {
      const sale = (p.p * (100 - p.d)) / 100;
      if (sale <= p.c) return null;
      return { sale: round2(sale), margin: round2(100 - (p.c * 100) / sale) };
    }
    case "skimpen": {
      const rev = p.p1 * p.q1 + p.p2 * p.q2, cost = p.v * (p.q1 + p.q2);
      const revP = p.pp * p.r1 + p.pp * p.r2, costP = p.v * p.r1 + p.v * p.r2;
      const s = rev - cost, pe = revP - costP;
      if (s === pe) return null;
      return { skim: s, pen: pe, rec: s > pe ? "Price skimming" : "Penetration pricing" };
    }
    case "seg": {
      const b = p.crit.map((c) => groupOf(SEGS, c));
      if (b.includes(null)) return null;
      return b.length === 1 ? b[0] : b;
    }
    case "segHard": {
      const b = groupOf(SEGS, p.crit[1]);
      if (!b || !groupOf(SEGS, p.crit[0])) return null;
      return { size: Math.round(p.N * (p.a / 100) * (p.b / 100)), basis: b };
    }
    default: return null;
  }
}

// A choice part that may hold escape options. Not enough information: the recomputed label is
// NEI (a needed fact is missing). No correct answer: the recomputed label is not among the choices.
function checkEscChoice(choices, want, answer) {
  if (want === NEI) return answer === NEI && checkPlainChoice(choices, NEI, answer);
  if (answer === NCA) return Array.isArray(choices) && !choices.includes(want) && checkPlainChoice(choices, NCA, answer);
  return checkPlainChoice(choices, want, answer);
}

function checkPlainChoice(choices, want, answer) {
  if (!Array.isArray(choices) || choices.length < 2 || choices.length > 6) return false;
  const keys = choices.map(keyOf);
  if (new Set(keys).size !== keys.length) return false;
  if (keys.filter((k) => k === want).length !== 1) return false;
  return keyOf(answer) === want;
}

// Build mode: every block is (column, value). Within a column no two blocks may read the same
// (ignoring case, spacing and the minus sign), so the only correct set of one block per column is
// the answer's; and there must be enough distractor blocks for the difficulty's range.
const BLOCK_MIN = { easy: 1, medium: 3, hard: 6, expert: 9 };
const normSeg = (v) => String(v).trim().toLowerCase().replace(/\s+/g, " ").replace(/−/g, "-");
function blocksOk(q, want, diff) {
  const cols = q.choiceCols;
  const perCol = cols.map(() => new Map());
  const add = (j, v) => {
    const k = normSeg(v);
    const m = perCol[j];
    if (m.has(k) && m.get(k) !== v) return false; // two different spellings of one value
    m.set(k, v);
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

function checkSegChoice(q, p, wantIn, answer) {
  let want = wantIn;
  const cols = q.choiceCols;
  if (!Array.isArray(cols) || cols.length !== want.length || cols.length < 2 || cols.length > 4) return false;
  if (cols.some((c) => typeof c !== "string" || !c || c.length > 24)) return false;
  const ch = q.choices;
  if (!Array.isArray(ch) || ch.length !== optionCount(p.diff)) return false;
  if (!blocksOk(q, want, p.diff)) return false;
  // A No correct answer row: the recomputed row is not offered, and the escape row keeps the
  // worked-out figures in its other columns.
  const ak = segsOf(answer);
  if (ak.includes(NCA)) {
    if (p.esc !== "nca" || ch.some((c) => keyOf(c) === want.join(SEP))) return false;
    if (ak.length !== want.length || !ak.every((v, i) => v === NCA || v === want[i])) return false;
    want = ak;
  }
  for (const c of ch) {
    const s = segsOf(c);
    if (s.length !== want.length || s.some((x) => !x || x.length > 40)) return false;
    const d = s.filter((x, i) => x !== wantIn[i]).length;
    if (d === want.length && want.length > 2) return false; // a distractor must share at least one segment with the true row
  }
  return checkPlainChoice(ch, want.join(SEP), answer);
}

const numOk = (x, want, tol) => typeof x === "number" ? Math.abs(x - want) <= Math.max(tol, 1e-9) : x !== "" && x !== null && Number.isFinite(Number(x)) && Math.abs(Number(x) - want) <= Math.max(tol, 1e-9);

export function verify(question, answer) {
  const p = question && question.params;
  if (!p) return false;
  const want = expected(p);
  if (want === null || want === undefined) return false;
  if (question.answerType === "multi") {
    const parts = question.parts;
    if (!Array.isArray(parts) || !answer || typeof answer !== "object") return false;
    if (parts.length !== Object.keys(want).length) return false;
    return parts.every((pt) => {
      if (!(pt.id in want)) return false;
      if (pt.answerType === "number") return numOk(answer[pt.id], want[pt.id], pt.tolerance || 0);
      if (pt.answerType === "choice") return checkEscChoice(pt.choices, String(want[pt.id]), answer[pt.id]);
      return false;
    });
  }
  if (question.answerType === "number") return typeof want === "number" && numOk(answer, want, question.tolerance || 0);
  if (question.answerType !== "choice") return false;
  if (Array.isArray(want)) return checkSegChoice(question, p, want, answer);
  if (question.choiceCols !== undefined) return false;
  return checkPlainChoice(question.choices, want, answer);
}
