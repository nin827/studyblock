// Business case generator: short scenarios that take 2-4 calculation steps.
// Uses only the seeded rng passed in by the engine.
// Each question's params.fmt says how the answer is given:
//   "int"    whole number, tolerance 0 (easy answers, and units rounded up to whole items)
//   "2dp"    rounded to 2 decimals, tolerance 0.005
//   "choice" a named option ("Option A", "Supplier B", "Same profit", ...)
// Explanations list every step as a labelled calculator row, e.g. `_margin = _price - _unit_cost` → 3.30.
// Money is handled in whole cents where it matters, so ceil() never trips over binary error.

// Rounding half away from zero, answer strings (2 dp) and intermediate numbers (up to 4 dp) come from mathutil.
import { fmtAnswer as fmtAns, fmtNum, gcd, round2 } from "../../js/lib/mathutil.js";
import { visualFor } from "./visuals.js";
import { sanitizeVisual, visualAxes } from "../../js/lib/visual.js";
const num = (n) => fmtNum(n);

// Money inside calculator rows: "3300" for whole dollars, "4.50" otherwise (no $, no commas).
function mv(n) {
  const r = round2(n);
  const v = Object.is(r, -0) ? 0 : r;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

// Dollar amounts in prompts: "$240", "$12.50", "-$3.75".
function cash(n) {
  const s = mv(Math.abs(n));
  return round2(n) < 0 ? `-$${s}` : `$${s}`;
}

const toC = (d) => Math.round(d * 100); // dollars -> whole cents
const years = (t) => (t === 1 ? "1 year" : `${t} years`);
const PCT_NOTE = " Answer as a number without the % sign.";
const DP2 = " Round to 2 decimal places.";
const RATIO_NOTE = " If the ratio is x:1, answer with x.";

const ceilDiv = (a, b) => Math.floor((a + b - 1) / b); // positive integers only

// True when fixed/margin (in cents) is safely away from a whole number, so ceil() is not
// sensitive to the tiny binary error a calculator makes with decimal prices.
function fracOk(fixedC, marginC) {
  const f = (fixedC % marginC) / marginC;
  return f >= 0.02 && f <= 0.98;
}

// Calculator rows for the explanation (rendered as a markdown list).
const given = (label, v) => `- \`${label} = ${v}\``;
const step = (label, expr, shown) => `- \`${label} = ${expr}\` → ${shown}`;

function dress(s, unit) {
  if (unit === "money") return s.startsWith("-") ? `-$${s.slice(1)}` : `$${s}`;
  if (unit === "pct") return `${s}%`;
  return unit ? `${s} ${unit}` : s;
}

// The value shown on the last row: "**1100 cups**" or "1234.5678, which rounds to **$1234.57**".
function final(exact, fmt, unit) {
  const shown = fmtAns(exact, fmt === "2dp");
  if (fmt !== "2dp" || Math.abs(exact - Number(shown)) < 1e-9) return `**${dress(shown, unit)}**`;
  return `${num(exact)}, which rounds to **${dress(shown, unit)}**`;
}

const explain = (intro, lines) => `${intro}\n\n${lines.join("\n")}`;

// 4 unique choices: correct + 3 distractors from common mistakes, topped up with nearby values.
// Whole-number questions only get whole-number distractors; positive quantities get no negative options.
function buildChoices(correct, candidates, rounded, rng) {
  const correctStr = fmtAns(correct, rounded);
  const seen = new Set([correctStr]);
  const out = [];
  const tryAdd = (v) => {
    if (out.length >= 3 || !Number.isFinite(v)) return;
    if (v < 0 && correct >= 0) return;
    if (!rounded && !Number.isInteger(round2(v))) return;
    const s = fmtAns(v, rounded);
    if (seen.has(s)) return;
    seen.add(s);
    out.push(s);
  };
  candidates.forEach(tryAdd);
  for (let k = 1; out.length < 3; k++) {
    tryAdd(correct + k);
    tryAdd(correct - k);
  }
  return { answer: correctStr, choices: rng.shuffle([correctStr, ...out]) };
}

// Turn a solved numeric question into either a typed-number or a multiple-choice question.
function finish(base, exact, fmt, candidates, rng) {
  const rounded = fmt === "2dp";
  const q = { ...base, tolerance: rounded ? 0.005 : 0 };
  if (rng.next() < 0.35) {
    const { answer, choices } = buildChoices(exact, candidates, rounded, rng);
    return { ...q, answer, answerType: "choice", choices };
  }
  return { ...q, answer: rounded ? round2(exact) : exact, answerType: "number", choices: undefined };
}

function checkDifficulty(difficulty) {
  if (difficulty !== "easy" && difficulty !== "medium" && difficulty !== "hard") {
    throw new Error(`Unknown difficulty: ${difficulty}`);
  }
}

// ---------------------------------------------------------------------------------------------
// Multi-part questions (answerType "multi"): one scenario, a calculation part or two, and usually a
// Recommendation that follows a rule stated in the prompt, so there is exactly one right answer.
// params.parts lists how verify() rechecks each part: { id, kind, fmt } for numbers (same checks as
// single questions) or { id, rec } for a recommendation, which verify() recomputes from the values.

const YES = "Yes";
const NO = "No";
const INVEST = "Invest";
const PASS = "Don't invest";
const HEALTHY = "Healthy";
const UNHEALTHY = "Not healthy";
const HEALTHY_MIN = 3; // LTV:CAC rule used in unit-economics recommendations
const REC_CHOICES = { demand: [YES, NO], invest: [INVEST, PASS], health: [HEALTHY, UNHEALTHY] };

function numPart(id, label, ask, exact, fmt) {
  const rounded = fmt === "2dp";
  return { id, label, ask, answerType: "number", answer: rounded ? round2(exact) : exact, tolerance: rounded ? 0.005 : 0 };
}

function recPart(ask, answer, choices) {
  return { id: "rec", label: "Recommendation", ask, answerType: "choice", answer, choices: choices.slice() };
}

function multiQuestion(prompt, parts, specs, explanation, params) {
  return { prompt, answerType: "multi", parts, explanation, params: { ...params, multi: true, parts: specs } };
}

// A whole number `delta` away from n (never equal), on the side picked by `above`.
function awayFrom(n, rng, minGap) {
  const delta = Math.max(minGap, Math.round((n * rng.int(8, 30)) / 100));
  const above = rng.next() < 0.5 || n - delta < 1;
  return above ? n + delta : n - delta;
}

// Break-even as two parts: units + revenue, or units/revenue + "is expected demand enough?".
function breakEvenMulti({ s, kind, scen, ask, exact, fmt, unit, lines, intro, values, beUnits, rng }) {
  const roundUp = ` Round up to whole ${s.units}.`;
  const v = { ...values };
  const L = lines.slice();
  let prompt = scen;
  let parts, specs, tail = "";

  if (kind === "revenue") {
    parts = [
      numPart("units", "Break-even units", `How many ${s.units} must it sell each month to break even?${roundUp}`, beUnits, "int"),
      numPart("revenue", "Break-even revenue", `What monthly revenue is that, in dollars? Multiply the rounded-up quantity by the price.${DP2}`, exact, "2dp"),
    ];
    specs = [{ id: "units", kind: "units", fmt: "int" }, { id: "revenue", kind: "revenue", fmt: "2dp" }];
  } else if (kind === "units" && v.C !== undefined && rng.next() < 0.5) {
    // Easy: units, then the revenue at that quantity (whole dollars).
    const rev = exact * v.P;
    L.push(step("_revenue", "_units * _price", final(rev, "int", "money")));
    parts = [
      numPart("units", "Break-even units", ask, exact, "int"),
      numPart("revenue", "Break-even revenue", "What monthly revenue is that, in dollars? Multiply the break-even quantity by the price.", rev, "int"),
    ];
    specs = [{ id: "units", kind: "units", fmt: "int" }, { id: "revenue", kind: "revenue", fmt: "int" }];
  } else if (kind === "revenue-ratio") {
    const S = 100 * awayFrom(Math.round(exact / 100), rng, 1); // expected sales, whole hundreds, ≥ $50 away
    const enough = S >= exact;
    v.S = S;
    prompt += ` The owner expects sales of ${cash(S)} a month. Sales are enough if they are at least the break-even revenue.`;
    L.push(given("_expected", mv(S)));
    tail = `\n\n\`_expected\` (${cash(S)}) is ${enough ? "at least" : "below"} \`_be_revenue\` (${cash(exact)}), so the answer is **${enough ? YES : NO}**.`;
    parts = [
      numPart("revenue", "Break-even revenue", ask, exact, "int"),
      recPart(`Are the expected sales of ${cash(S)} enough to break even?`, enough ? YES : NO, REC_CHOICES.demand),
    ];
    specs = [{ id: "revenue", kind, fmt: "int" }, { id: "rec", rec: "demand-revenue" }];
  } else {
    // units / target-units / price-change: the quantity, then whether expected demand reaches it.
    const target = kind === "target-units";
    const D = awayFrom(exact, rng, 3);
    const enough = D >= exact;
    v.D = D;
    const goal = target ? "the quantity needed for the target profit" : "the break-even quantity";
    prompt +=
      ` The owner expects to sell ${D} ${s.units} a month${kind === "price-change" ? " at the new price" : ""}. ` +
      `Demand is enough if it is at least ${goal}.`;
    L.push(given("_demand", D));
    tail = `\n\n\`_demand\` (${D}) is ${enough ? "at least" : "below"} \`_units\` (${exact}), so the answer is **${enough ? YES : NO}**.`;
    parts = [
      numPart("units", target ? "Target units" : "Break-even units", ask, exact, "int"),
      recPart(
        `Is the expected demand of ${D} ${s.units} enough to ${target ? "reach the profit target" : "break even"}?`,
        enough ? YES : NO,
        REC_CHOICES.demand
      ),
    ];
    specs = [{ id: "units", kind, fmt: "int" }, { id: "rec", rec: "demand-units" }];
  }
  return multiQuestion(prompt, parts, specs, explain(intro, L) + tail, { kind, values: v, fmt });
}

// A multiple of `step` (cents) inside [lo, hi] dollars.
function priceC(rng, range, stepC) {
  const lo = Math.ceil((range[0] * 100) / stepC);
  const hi = Math.max(lo, Math.floor((range[1] * 100) / stepC));
  return stepC * rng.int(lo, hi);
}

// ---------------------------------------------------------------------------------------------
// Scenario data (generic small businesses only).

const SHOPS = [
  { biz: "A small café", sells: "coffee", unit: "cup", units: "cups", price: [3, 6], vol: [600, 3000],
    parts: [["coffee beans and milk", "_ingredients"], ["a cup and lid", "_packaging"]] },
  { biz: "A neighborhood bakery", sells: "sourdough loaves", unit: "loaf", units: "loaves", price: [5, 9], vol: [400, 2000],
    parts: [["flour and other ingredients", "_ingredients"], ["oven energy", "_energy"]] },
  { biz: "A bike repair shop", sells: "tune-ups", unit: "tune-up", units: "tune-ups", price: [45, 90], vol: [60, 300],
    parts: [["parts", "_parts"], ["mechanic time", "_labor"]] },
  { biz: "A print shop", sells: "custom posters", unit: "poster", units: "posters", price: [12, 30], vol: [150, 900],
    parts: [["paper and ink", "_materials"], ["a shipping tube", "_packaging"]] },
  { biz: "A food truck", sells: "lunch bowls", unit: "bowl", units: "bowls", price: [9, 15], vol: [400, 2000],
    parts: [["ingredients", "_ingredients"], ["a takeaway box", "_packaging"]] },
  { biz: "A candle workshop", sells: "hand-poured candles", unit: "candle", units: "candles", price: [18, 36], vol: [100, 800],
    parts: [["wax and wick", "_materials"], ["a glass jar", "_jar"]] },
  { biz: "A self-service car wash", sells: "washes", unit: "wash", units: "washes", price: [10, 20], vol: [300, 1500],
    parts: [["water and soap", "_supplies"], ["electricity", "_energy"]] },
  { biz: "A smoothie bar", sells: "smoothies", unit: "smoothie", units: "smoothies", price: [5, 9], vol: [500, 2500],
    parts: [["fruit and yogurt", "_ingredients"], ["a cup and straw", "_packaging"]] },
];

const CUSTOMER_BIZ = [
  "An online plant shop",
  "A coffee-bean subscription service",
  "A meal-kit startup",
  "A pet-supply web store",
  "A dog-grooming salon",
  "An online stationery shop",
];

const SAAS = [
  "A SaaS startup selling scheduling software",
  "A small SaaS company with an invoicing app",
  "A project-management SaaS startup",
  "A website-builder SaaS startup",
];

const PROJECTS = [
  { biz: "A bakery", asset: "a second deck oven" },
  { biz: "A print shop", asset: "a wide-format printer" },
  { biz: "A café", asset: "a new espresso machine" },
  { biz: "A bike shop", asset: "a fleet of rental e-bikes" },
  { biz: "A car wash", asset: "a water-recycling system" },
  { biz: "A food-truck business", asset: "a second truck" },
  { biz: "A yoga studio", asset: "rooftop solar panels" },
];

// Make-or-buy: things a small business could produce itself or order in.
const MAKE = [
  { biz: "A print shop", need: "branded tote bags for a client order", unit: "bag", units: "bags", vol: [200, 2000], buy: [3, 9] },
  { biz: "A café", need: "croissants for the month", unit: "croissant", units: "croissants", vol: [600, 3000], buy: [2, 4] },
  { biz: "A bakery", need: "pie crusts for the holiday season", unit: "crust", units: "crusts", vol: [300, 2000], buy: [2, 5] },
  { biz: "A bike shop", need: "custom wheel sets for a racing club", unit: "wheel set", units: "wheel sets", vol: [20, 120], buy: [90, 220] },
  { biz: "A candle workshop", need: "packs of wax melts for a gift-shop order", unit: "pack", units: "packs", vol: [200, 1500], buy: [2, 6] },
];

// Two suppliers for the same input.
const SUPPLY = [
  { biz: "A bakery", item: "sacks of flour", unit: "sack", vol: [40, 300], price: [18, 40] },
  { biz: "A café", item: "bags of coffee beans", unit: "bag", vol: [30, 200], price: [12, 30] },
  { biz: "A print shop", item: "reams of paper", unit: "ream", vol: [100, 800], price: [4, 12] },
  { biz: "A smoothie bar", item: "cases of frozen fruit", unit: "case", vol: [20, 150], price: [25, 60] },
  { biz: "A bike shop", item: "inner tubes", unit: "tube", vol: [100, 600], price: [3, 9] },
];

// ---------------------------------------------------------------------------------------------
// Break-even

function genBreakEven(difficulty, rng) {
  checkDifficulty(difficulty);
  const s = rng.pick(SHOPS);
  const kind = rng.pick(
    difficulty === "easy"
      ? ["units", "revenue-ratio"]
      : difficulty === "medium"
        ? ["units", "revenue"]
        : ["target-units", "price-change", "target-revenue"]
  );
  const roundUp = ` Round up to whole ${s.units}.`;
  const vol = () => rng.int(s.vol[0], s.vol[1]);
  // Decided up front so a seed always gives the same question.
  const wantMulti = rng.next() < 0.6;
  let scen, ask, exact, fmt, unit, lines, intro, candidates, values, beUnits;

  if (difficulty === "easy" && kind === "units") {
    const P = rng.int(s.price[0], s.price[1]);
    const m = rng.int(Math.max(1, Math.ceil(P * 0.3)), Math.max(1, Math.floor(P * 0.7)));
    const C = P - m;
    const N = 10 * rng.int(Math.ceil(s.vol[0] / 10), Math.floor(s.vol[1] / 10));
    const F = m * N; // whole-dollar margin into whole-dollar fixed costs: exact
    exact = N;
    fmt = "int";
    unit = s.units;
    values = { P, C, F };
    scen =
      `${s.biz} sells ${s.sells} for ${cash(P)} per ${s.unit}. Each ${s.unit} costs ${cash(C)} in variable costs, ` +
      `and fixed costs are ${cash(F)} per month.`;
    ask = `How many ${s.units} must it sell each month to break even?${roundUp}`;
    intro = "Each unit sold covers its own cost and leaves the contribution margin toward fixed costs. Break-even units = fixed costs ÷ margin, rounded up.";
    lines = [
      given("_price", mv(P)),
      given("_unit_cost", mv(C)),
      given("_fixed", mv(F)),
      step("_margin", "_price - _unit_cost", mv(m)),
      step("_units", "ceil(_fixed / _margin)", final(N, fmt, unit)),
    ];
    candidates = [Math.ceil(F / P), N - 1, Math.ceil(F / C)]; // used the price, rounded down, used the cost
  } else if (kind === "revenue-ratio") {
    const r = rng.pick([20, 25, 40, 50]);
    const F = 500 * rng.int(2, 30);
    exact = (F * 100) / r; // whole: 50000 is divisible by each r
    fmt = "int";
    unit = "money";
    values = { F, r };
    scen =
      `${s.biz} has a contribution margin ratio of ${r}%: each $1 of sales leaves $${(r / 100).toFixed(2)} after variable costs. ` +
      `Its fixed costs are ${cash(F)} per month.`;
    ask = "What monthly revenue, in dollars, does it need to break even?";
    intro = "Break-even revenue = fixed costs ÷ contribution margin ratio (as a decimal).";
    lines = [
      given("_fixed", mv(F)),
      step("_cm_ratio", `${r} / 100`, num(r / 100)),
      step("_be_revenue", "_fixed / _cm_ratio", final(exact, fmt, unit)),
    ];
    candidates = [(F * r) / 100, F / (1 - r / 100), F + (F * r) / 100]; // multiplied, used the cost ratio, added
  } else if (kind === "units" || kind === "target-units") {
    // Medium: two variable-cost parts. Hard: plus a target profit.
    const target = kind === "target-units";
    const stepC = target ? 5 : 10;
    let Pc, a, b, F, T, mC;
    for (let i = 0; i < 200; i++) {
      Pc = priceC(rng, s.price, stepC);
      const Cc = stepC * rng.int(Math.max(2, Math.ceil((Pc * 0.25) / stepC)), Math.max(2, Math.floor((Pc * 0.6) / stepC)));
      a = stepC * rng.int(1, Cc / stepC - 1);
      b = Cc - a;
      mC = Pc - Cc;
      F = Math.max(100, Math.round((mC * vol()) / 100) + rng.int(-40, 40));
      T = target ? 50 * rng.int(Math.max(1, Math.round(F / 250)), Math.max(2, Math.round(F / 60))) : 0;
      if (mC > 0 && fracOk((F + T) * 100, mC)) break;
    }
    const N = ceilDiv((F + T) * 100, mC);
    const [pa, pb] = s.parts;
    exact = N;
    fmt = "int";
    unit = s.units;
    values = { P: Pc / 100, costs: [a / 100, b / 100], F, T };
    scen =
      `${s.biz} sells ${s.sells} for ${cash(Pc / 100)} per ${s.unit}. Variable costs per ${s.unit} are ${cash(a / 100)} for ${pa[0]} ` +
      `and ${cash(b / 100)} for ${pb[0]}. Fixed costs are ${cash(F)} per month.` +
      (target ? ` The owner wants a profit of ${cash(T)} per month after fixed costs.` : "");
    ask =
      (target
        ? `How many ${s.units} must it sell each month to reach that profit?`
        : `How many ${s.units} must it sell each month to break even?`) + roundUp;
    intro = target
      ? "To earn a target profit, the margin has to cover fixed costs plus the target. Units = (fixed + target) ÷ margin, rounded up so the target is reached."
      : "Add the variable costs, find the margin per unit, then divide fixed costs by it. Round up: one unit short is still a loss.";
    lines = [given("_price", mv(Pc / 100)), given(pa[1], mv(a / 100)), given(pb[1], mv(b / 100)), given("_fixed", mv(F))];
    if (target) lines.push(given("_target", mv(T)));
    lines.push(
      step("_unit_cost", `${pa[1]} + ${pb[1]}`, mv((a + b) / 100)),
      step("_margin", "_price - _unit_cost", mv(mC / 100)),
      step("_units", target ? "ceil((_fixed + _target) / _margin)" : "ceil(_fixed / _margin)", final(N, fmt, unit))
    );
    candidates = [N - 1, target ? ceilDiv(F * 100, mC) : Math.ceil((F * 100) / Pc), target ? ceilDiv(T * 100, mC) : ceilDiv(F * 100, Pc - a)];
  } else if (kind === "revenue") {
    // Medium: rounded-up units times the price.
    let Pc, Cc, F, mC;
    for (let i = 0; i < 200; i++) {
      Pc = priceC(rng, s.price, 10);
      Cc = 10 * rng.int(Math.max(1, Math.ceil((Pc * 0.25) / 10)), Math.max(1, Math.floor((Pc * 0.6) / 10)));
      mC = Pc - Cc;
      F = Math.max(100, Math.round((mC * vol()) / 100) + rng.int(-40, 40));
      if (mC > 0 && fracOk(F * 100, mC)) break;
    }
    const N = ceilDiv(F * 100, mC);
    exact = (N * Pc) / 100;
    fmt = "2dp";
    unit = "money";
    values = { P: Pc / 100, C: Cc / 100, F };
    scen =
      `${s.biz} sells ${s.sells} for ${cash(Pc / 100)} per ${s.unit}. Each ${s.unit} costs ${cash(Cc / 100)} in variable costs, ` +
      `and fixed costs are ${cash(F)} per month.`;
    ask =
      `What monthly revenue does it need to break even, in dollars? ` +
      `First round the break-even quantity up to whole ${s.units}, then multiply by the price.${DP2}`;
    beUnits = N;
    intro = "Find the break-even quantity (rounded up to whole units), then turn it into revenue.";
    lines = [
      given("_price", mv(Pc / 100)),
      given("_unit_cost", mv(Cc / 100)),
      given("_fixed", mv(F)),
      step("_margin", "_price - _unit_cost", mv(mC / 100)),
      step("_units", "ceil(_fixed / _margin)", `${N} ${s.units}`),
      step("_revenue", "_units * _price", final(exact, fmt, unit)),
    ];
    candidates = [(F * Pc) / mC, ((N - 1) * Pc) / 100, (N * Cc) / 100]; // no rounding up, rounded down, used the cost
  } else if (kind === "price-change") {
    // Hard: the price moves by a percentage; find the new break-even quantity.
    let Pc, u, P2c, Cc, F, mC;
    for (let i = 0; i < 200; i++) {
      Pc = priceC(rng, s.price, 20);
      u = rng.pick([5, 10, 15, 20, 25]) * (rng.next() < 0.5 ? 1 : -1);
      P2c = (Pc * (100 + u)) / 100; // whole cents: Pc is a multiple of 20 and u of 5
      const low = Math.min(Pc, P2c);
      Cc = 10 * rng.int(Math.max(1, Math.ceil((low * 0.25) / 10)), Math.max(1, Math.floor((low * 0.55) / 10)));
      mC = P2c - Cc;
      F = Math.max(100, Math.round((mC * vol()) / 100) + rng.int(-40, 40));
      if (mC > 0 && Pc - Cc > 0 && fracOk(F * 100, mC)) break;
    }
    const N = ceilDiv(F * 100, mC);
    const up = u > 0;
    exact = N;
    fmt = "int";
    unit = s.units;
    values = { P: Pc / 100, u, C: Cc / 100, F };
    scen =
      `${s.biz} sells ${s.sells} for ${cash(Pc / 100)} per ${s.unit}. Each ${s.unit} costs ${cash(Cc / 100)} in variable costs, ` +
      `and fixed costs are ${cash(F)} per month. The owner plans to ${up ? "raise" : "cut"} the price by ${Math.abs(u)}%, ` +
      `with costs unchanged.`;
    ask = `What will the new monthly break-even quantity be?${roundUp}`;
    intro = `Apply the price ${up ? "rise" : "cut"} first, then find the new margin and break-even quantity.`;
    lines = [
      given("_price", mv(Pc / 100)),
      given("_change", num(Math.abs(u) / 100)),
      given("_unit_cost", mv(Cc / 100)),
      given("_fixed", mv(F)),
      step("_new_price", `_price * (1 ${up ? "+" : "-"} _change)`, mv(P2c / 100)),
      step("_margin", "_new_price - _unit_cost", mv(mC / 100)),
      step("_units", "ceil(_fixed / _margin)", final(N, fmt, unit)),
    ];
    const P3c = (Pc * (100 - u)) / 100;
    candidates = [ceilDiv(F * 100, Pc - Cc), N - 1, P3c - Cc > 0 ? Math.ceil((F * 100) / (P3c - Cc)) : NaN]; // old price, rounded down, wrong direction
  } else {
    // Hard: revenue for a target profit via the contribution margin ratio.
    const Pc = rng.int(s.price[0] * 100, s.price[1] * 100);
    const Cc = rng.int(Math.ceil(Pc * 0.3), Math.floor(Pc * 0.6));
    const mC = Pc - Cc;
    const F = Math.max(100, Math.round((mC * vol()) / 100) + rng.int(-40, 40));
    const T = 50 * rng.int(Math.max(1, Math.round(F / 250)), Math.max(2, Math.round(F / 60)));
    exact = ((F + T) * Pc) / mC;
    fmt = "2dp";
    unit = "money";
    values = { P: Pc / 100, C: Cc / 100, F, T };
    scen =
      `${s.biz} sells ${s.sells} for ${cash(Pc / 100)} per ${s.unit}, and each ${s.unit} costs ${cash(Cc / 100)} in variable costs. ` +
      `Fixed costs are ${cash(F)} per month, and the owner wants a monthly profit of ${cash(T)}.`;
    ask =
      `What monthly revenue, in dollars, reaches that profit? Use revenue = (fixed costs + target profit) ÷ contribution margin ratio, without rounding to whole ${s.units}.${DP2}`;
    intro = "The contribution margin ratio is the share of each sales dollar left after variable costs. Divide what must be covered by that share.";
    lines = [
      given("_price", mv(Pc / 100)),
      given("_unit_cost", mv(Cc / 100)),
      given("_fixed", mv(F)),
      given("_target", mv(T)),
      step("_margin", "_price - _unit_cost", mv(mC / 100)),
      step("_cm_ratio", "_margin / _price", num(mC / Pc)),
      step("_revenue", "(_fixed + _target) / _cm_ratio", final(exact, fmt, unit)),
    ];
    candidates = [(F * Pc) / mC, ((F + T) * Pc) / Cc, ((F + T) * mC) / Pc]; // forgot the target, used the cost ratio, multiplied
  }

  if (wantMulti && kind !== "target-revenue") {
    return breakEvenMulti({ s, kind, scen, ask, exact, fmt, unit, lines, intro, values, beUnits, rng });
  }
  const base = { prompt: `${scen} ${ask}`, explanation: explain(intro, lines), params: { kind, values, fmt } };
  return finish(base, exact, fmt, candidates, rng);
}

// ---------------------------------------------------------------------------------------------
// Unit economics

function genUnitEconomics(difficulty, rng) {
  checkDifficulty(difficulty);
  // About half are multi-part (LTV + LTV:CAC + Recommendation, or LTV + max CAC).
  const wantMulti = rng.next() < 0.5;
  const kind = wantMulti
    ? (difficulty === "hard" ? rng.pick(["churn-ratio", "churn-ratio", "max-cac"]) : "ltv-cac")
    : rng.pick(difficulty === "hard" ? ["churn-ltv", "churn-ratio", "max-cac"] : ["cm-ratio", "ltv", "ltv-cac"]);
  // Keep multi-part ratios clearly away from the healthy threshold, so rounding never flips it.
  const clearOfRule = (ratio) => !wantMulti || Math.abs(ratio - HEALTHY_MIN) >= 0.05;
  let prompt, scen, ask, exact, fmt, unit, lines, intro, candidates, values, ltvExact, ltvFmt;

  if (kind === "cm-ratio") {
    const s = rng.pick(SHOPS);
    let P, costs;
    if (difficulty === "easy") {
      const r = rng.pick([20, 25, 40, 50, 60, 75, 80]);
      const stepD = r % 20 === 0 ? 5 : 4; // makes price × r / 100 whole
      const lo = Math.ceil(s.price[0] / stepD);
      P = stepD * rng.int(lo, Math.max(lo, Math.floor(s.price[1] / stepD)));
      costs = [P - (P * r) / 100];
      fmt = "int";
    } else {
      const Pc = priceC(rng, s.price, 10);
      const Cc = 5 * rng.int(Math.ceil((Pc * 0.25) / 5), Math.floor((Pc * 0.65) / 5));
      const a = 5 * rng.int(1, Cc / 5 - 1);
      P = Pc / 100;
      costs = [a / 100, (Cc - a) / 100];
      fmt = "2dp";
    }
    const C = costs.reduce((x, y) => x + y, 0);
    const m = P - C;
    exact = (m * 100) / P;
    unit = "pct";
    values = { P, costs };
    const end = fmt === "2dp" ? DP2 : "";
    const [pa, pb] = s.parts;
    prompt =
      `${s.biz} sells ${s.sells} for ${cash(P)} per ${s.unit}. ` +
      (costs.length === 1
        ? `The variable cost of each ${s.unit} is ${cash(C)}. `
        : `Variable costs per ${s.unit} are ${cash(costs[0])} for ${pa[0]} and ${cash(costs[1])} for ${pb[0]}. `) +
      `What is its contribution margin ratio (the margin per ${s.unit} as a percent of the price)?${PCT_NOTE}${end}`;
    intro = "Contribution margin = price - variable cost. The ratio expresses it as a percent of the price.";
    lines = [given("_price", mv(P))];
    if (costs.length === 1) lines.push(given("_unit_cost", mv(C)));
    else lines.push(given(pa[1], mv(costs[0])), given(pb[1], mv(costs[1])), step("_unit_cost", `${pa[1]} + ${pb[1]}`, mv(C)));
    lines.push(step("_margin", "_price - _unit_cost", mv(m)), step("_cm_ratio", "_margin * 100 / _price", final(exact, fmt, unit)));
    candidates = [(m * 100) / C, (C * 100) / P, m]; // markup on cost, cost ratio, margin in dollars
  } else if (kind === "ltv") {
    const biz = rng.pick(CUSTOMER_BIZ);
    const k = rng.int(2, 12);
    const y = rng.int(difficulty === "easy" ? 1 : 2, difficulty === "easy" ? 5 : 6);
    if (difficulty === "easy") {
      const X = 5 * rng.int(1, 10);
      exact = X * k * y;
      fmt = "int";
      values = { X, k, y };
      prompt =
        `${biz}'s typical customer places ${k} orders a year and stays for ${years(y)}. Each order earns ${cash(X)} of gross profit. ` +
        `What is the customer lifetime value (LTV) in gross profit, in dollars?`;
      intro = "LTV = gross profit per order × orders per year × years as a customer.";
      lines = [
        given("_order_profit", mv(X)),
        given("_orders", k),
        given("_years", y),
        step("_yearly_profit", "_order_profit * _orders", mv(X * k)),
        step("_ltv", "_yearly_profit * _years", final(exact, fmt, "money")),
      ];
      candidates = [X * k, X * y, X * (k + y)]; // one year only, forgot orders, added
    } else {
      const Ac = rng.int(2000, 9000);
      const g = rng.int(20, 60);
      const A = Ac / 100;
      exact = (Ac * k * y * g) / 10000;
      fmt = "2dp";
      values = { A, k, y, g };
      prompt =
        `${biz}'s average order is ${cash(A)} and its gross margin is ${g}%. A typical customer orders ${k} times a year for ${years(y)}. ` +
        `What is the customer lifetime value in gross profit, in dollars?${DP2}`;
      intro = "Lifetime revenue first, then keep only the gross-margin share of it.";
      lines = [
        given("_order_value", mv(A)),
        given("_orders", k),
        given("_years", y),
        given("_gm", g),
        step("_yearly_revenue", "_order_value * _orders", mv(A * k)),
        step("_lifetime_rev", "_yearly_revenue * _years", mv(A * k * y)),
        step("_ltv", "_lifetime_rev * _gm / 100", final(exact, fmt, "money")),
      ];
      candidates = [(Ac * k * y) / 100, (Ac * k * g) / 10000, (Ac * k * y * (100 - g)) / 10000]; // revenue, one year, cost share
    }
    unit = "money";
  } else if (kind === "ltv-cac") {
    const biz = rng.pick(CUSTOMER_BIZ);
    if (difficulty === "easy") {
      const Y = 10 * rng.int(3, 30);
      const y = rng.int(2, 5);
      const ltv = Y * y;
      const r = rng.pick([2, 3, 4, 5, 6].filter((d) => ltv % d === 0)); // 2 and 5 always divide ltv
      const CAC = ltv / r;
      exact = r;
      fmt = "int";
      values = { Y, y, CAC };
      ltvExact = ltv;
      ltvFmt = "int";
      scen =
        `${biz} earns ${cash(Y)} of gross profit per customer each year, and customers stay ${years(y)} on average. ` +
        `Winning a new customer costs ${cash(CAC)} in marketing (the CAC).`;
      ask = `What is the LTV:CAC ratio?${RATIO_NOTE}`;
      prompt = `${scen} ${ask}`;
      intro = "LTV:CAC compares what a customer is worth with what it cost to win them. Find LTV, then divide by CAC.";
      lines = [
        given("_yearly_profit", mv(Y)),
        given("_years", y),
        given("_cac", mv(CAC)),
        step("_ltv", "_yearly_profit * _years", wantMulti ? final(ltv, "int", "money") : mv(ltv)),
        step("_ratio", "_ltv / _cac", final(exact, fmt, "")),
      ];
      candidates = [Y / CAC, CAC / ltv, ltv - CAC]; // one year, upside down, difference
    } else {
      const Xc = rng.int(500, 4000);
      const k = rng.int(2, 12);
      const y = rng.int(2, 5);
      let CAC;
      for (let i = 0; i < 50; i++) {
        CAC = Math.max(20, Math.round((Xc * k * y) / rng.int(80, 600))); // keeps the ratio roughly 0.8-6
        if (clearOfRule((Xc * k * y) / (100 * CAC)) && tieFree((Xc * k * y) / (100 * CAC))) break;
      }
      const X = Xc / 100;
      exact = (Xc * k * y) / (100 * CAC);
      fmt = "2dp";
      values = { X, k, y, CAC };
      ltvExact = (Xc * k * y) / 100;
      ltvFmt = "2dp";
      scen =
        `${biz} makes ${cash(X)} of gross profit per order. A typical customer orders ${k} times a year and stays ${years(y)}, ` +
        `and acquiring a customer costs ${cash(CAC)}.`;
      ask = `What is the LTV:CAC ratio?${RATIO_NOTE}${DP2}`;
      prompt = `${scen} ${ask}`;
      intro = "Build LTV from profit per order, then compare it with the acquisition cost.";
      lines = [
        given("_order_profit", mv(X)),
        given("_orders", k),
        given("_years", y),
        given("_cac", mv(CAC)),
        step("_yearly_profit", "_order_profit * _orders", mv(X * k)),
        step("_ltv", "_yearly_profit * _years", wantMulti ? final(ltvExact, "2dp", "money") : mv(X * k * y)),
        step("_ratio", "_ltv / _cac", final(exact, fmt, "")),
      ];
      candidates = [(Xc * k) / (100 * CAC), (100 * CAC) / (Xc * k * y), (Xc * y) / (100 * CAC)]; // one year, upside down, forgot orders
    }
    unit = "";
  } else {
    // Hard: subscription with monthly churn; lifetime = 1 / churn.
    const biz = rng.pick(SAAS);
    const fee = rng.int(15, 149) + 0.99;
    const g = rng.int(60, 90);
    const c = rng.int(15, 80) / 10;
    const ltv = (fee * g) / c;
    values = { fee, g, c };
    fmt = "2dp";
    prompt =
      `${biz} charges ${cash(fee)} per customer per month at a ${g}% gross margin. Each month ${num(c)}% of customers cancel ` +
      `(monthly churn), so the average customer stays 1 ÷ churn months.`;
    intro = "Average lifetime = 1 ÷ churn rate. LTV = monthly gross profit × lifetime in months.";
    lines = [
      given("_fee", mv(fee)),
      given("_gm", g),
      given("_churn", num(c)),
      step("_lifetime", "1 / (_churn / 100)", `${num(100 / c)} months`),
      step("_monthly_profit", "_fee * _gm / 100", num((fee * g) / 100)),
    ];
    if (kind === "churn-ltv") {
      exact = ltv;
      unit = "money";
      prompt += ` What is the lifetime value (LTV) of a customer in gross profit, in dollars?${DP2}`;
      lines.push(step("_ltv", "_monthly_profit * _lifetime", final(exact, fmt, unit)));
      candidates = [(fee * 100) / c, (fee * g * c) / 10000, ltv * 12]; // forgot the margin, multiplied by churn, ×12
    } else if (kind === "churn-ratio") {
      let CAC;
      for (let i = 0; i < 50; i++) {
        CAC = Math.max(50, Math.round((ltv * 10) / rng.int(8, 60))); // keeps the ratio roughly 0.8-6
        if (clearOfRule(ltv / CAC)) break;
      }
      values.CAC = CAC;
      exact = ltv / CAC;
      unit = "";
      scen = `${prompt} It spends ${cash(CAC)} to acquire each customer.`;
      ask = `What is the LTV:CAC ratio?${RATIO_NOTE}${DP2}`;
      prompt = `${scen} ${ask}`;
      lines.splice(3, 0, given("_cac", mv(CAC)));
      lines.push(
        step("_ltv", "_monthly_profit * _lifetime", wantMulti ? final(ltv, "2dp", "money") : num(ltv)),
        step("_ratio", "_ltv / _cac", final(exact, fmt, unit))
      );
      candidates = [(fee * 100) / c / CAC, CAC / ltv, (fee * g) / 100 / CAC]; // forgot the margin, upside down, one month only
    } else {
      const t = rng.pick([3, 4, 5]);
      values.t = t;
      exact = ltv / t;
      unit = "money";
      scen = `${prompt} Its investors want an LTV:CAC ratio of at least ${t}:1.`;
      ask = `What is the most it can spend to acquire one customer, in dollars?${DP2}`;
      prompt = `${scen} ${ask}`;
      lines.splice(3, 0, given("_target", t));
      lines.push(
        step("_ltv", "_monthly_profit * _lifetime", wantMulti ? final(ltv, "2dp", "money") : num(ltv)),
        step("_max_cac", "_ltv / _target", final(exact, fmt, unit))
      );
      candidates = [ltv * t, (fee * 100) / c / t, ltv]; // multiplied, forgot the margin, LTV itself
    }
  }

  if (wantMulti) {
    const churn = kind !== "ltv-cac";
    if (churn) {
      ltvExact = (values.fee * values.g) / values.c;
      ltvFmt = "2dp";
    }
    const parts = [
      numPart("ltv", "LTV", `What is the customer lifetime value (LTV) in gross profit, in dollars?${ltvFmt === "2dp" ? DP2 : ""}`, ltvExact, ltvFmt),
    ];
    const specs = [{ id: "ltv", kind: churn ? "churn-ltv" : "ltv-total", fmt: ltvFmt }];
    let mPrompt = scen;
    let tail = "";
    const L = lines.slice();
    if (kind === "max-cac") {
      parts.push(numPart("max-cac", "Max CAC", ask, exact, fmt));
      specs.push({ id: "max-cac", kind, fmt });
    } else {
      const healthy = exact >= HEALTHY_MIN - 1e-9;
      parts.push(numPart("ratio", "LTV:CAC", ask, exact, fmt));
      parts.push(recPart("Are its unit economics healthy?", healthy ? HEALTHY : UNHEALTHY, REC_CHOICES.health));
      specs.push({ id: "ratio", kind, fmt }, { id: "rec", rec: "health" });
      mPrompt += ` It treats its unit economics as healthy if LTV:CAC is at least ${HEALTHY_MIN}:1.`;
      L.push(given("_healthy_min", HEALTHY_MIN));
      tail =
        `\n\n\`_ratio\` (${fmtAns(exact, fmt === "2dp")}) is ${healthy ? "at least" : "below"} \`_healthy_min\` (${HEALTHY_MIN}), ` +
        `so the answer is **${healthy ? HEALTHY : UNHEALTHY}**.`;
    }
    return multiQuestion(mPrompt, parts, specs, explain(intro, L) + tail, { kind, values, fmt });
  }

  const base = { prompt, explanation: explain(intro, lines), params: { kind, values, fmt } };
  return finish(base, exact, fmt, candidates, rng);
}

// ---------------------------------------------------------------------------------------------
// Investment

function genInvestment(difficulty, rng) {
  checkDifficulty(difficulty);
  const p = rng.pick(PROJECTS);
  // Hard has its own kinds (same pool length, so easy and medium draw exactly as before): the learner
  // builds the cash flows first (a yearly rise, uneven years, growth plus a resale value).
  const kind = rng.pick(
    difficulty === "easy" ? ["roi", "payback"] : difficulty === "medium" ? ["roi", "payback", "npv"] : ["roi-grow", "payback-uneven", "npv-build"]
  );
  // About half are multi-part: the figure plus an invest / don't-invest Recommendation by a stated rule.
  const wantMulti = rng.next() < 0.5;
  let scen, ask, exact, fmt, unit, lines, intro, candidates, values;
  const it = /^an? /.test(p.asset) ? "it" : "them";

  if (kind === "roi-grow") {
    // Hard: the extra profit rises by a fixed amount each year, then the asset is sold.
    const y = rng.int(3, 5);
    let price, install, A, B, resale, totalCost, profits, totalRet;
    for (let t = 0; t < 60; t++) {
      price = 500 * rng.int(8, 80);
      install = 50 * rng.int(4, 40);
      totalCost = price + install;
      resale = 100 * rng.int(Math.max(1, Math.round((price * 0.05) / 100)), Math.max(2, Math.round((price * 0.25) / 100)));
      A = 100 * rng.int(Math.max(1, Math.round((totalCost * 0.12) / 100)), Math.max(2, Math.round((totalCost * 0.35) / 100)));
      B = 50 * rng.int(1, Math.max(1, Math.round((A * 0.25) / 50)));
      profits = Array.from({ length: y }, (_, i) => A + i * B);
      totalRet = profits.reduce((a, b) => a + b, 0) + resale;
      exact = ((totalRet - totalCost) * 100) / totalCost;
      if (Math.abs(exact) >= 1 && clearOfHalf(exact)) break;
    }
    fmt = "2dp";
    unit = "pct";
    values = { costs: [price, install], first: A, rise: B, years: y, resale };
    scen =
      `${p.biz} buys ${p.asset} for ${cash(price)}, plus ${cash(install)} to install ${it}. It expects ${cash(A)} of extra profit in the first year, ` +
      `rising by ${cash(B)} each year after that, for ${years(y)}, and then to sell ${it} for ${cash(resale)}.`;
    ask = `What is the return on investment (ROI) over the whole period, as a percent of the total cost?${PCT_NOTE}${DP2}`;
    intro = "Build each year's profit first, add the sale value to get the total return, then compare the net gain with everything spent.";
    lines = [given("_price", mv(price)), given("_install", mv(install)), given("_first_year", mv(A)), given("_rise", mv(B)), given("_years", y), given("_resale", mv(resale))];
    lines.push(step("_total_cost", "_price + _install", mv(totalCost)));
    profits.forEach((v, i) => lines.push(step(`_y${i + 1}`, i === 0 ? "_first_year" : `_y${i} + _rise`, mv(v))));
    lines.push(
      step("_total_return", `${profits.map((_, i) => `_y${i + 1}`).join(" + ")} + _resale`, mv(totalRet)),
      step("_roi", "(_total_return - _total_cost) * 100 / _total_cost", final(exact, fmt, unit))
    );
    candidates = [
      ((A * y + resale - totalCost) * 100) / totalCost, // ignored the rise
      ((totalRet - resale - totalCost) * 100) / totalCost, // forgot the sale value
      ((totalRet - price) * 100) / price, // forgot installation
    ];
  } else if (kind === "payback-uneven") {
    // Hard: a different profit each year, less a fixed upkeep; payback falls part-way through a year.
    const n = 4;
    let cost, U, flows, nets, k, before, left;
    for (let t = 0; t < 80; t++) {
      U = 50 * rng.int(4, 30);
      flows = [];
      for (let i = 0; i < n; i++) flows.push(100 * rng.int(20, 120));
      nets = flows.map((f) => f - U);
      const pY = rng.int(1, 3);
      const head = nets.slice(0, pY).reduce((a, b) => a + b, 0);
      cost = 100 * Math.round((head + (nets[pY] * rng.int(10, 90)) / 100) / 100);
      before = 0;
      k = 0;
      while (k < n && before + nets[k] < cost) before += nets[k++];
      if (k < 1 || k >= n) continue;
      left = cost - before;
      exact = k + left / nets[k];
      const fr = left / nets[k];
      if (fr >= 0.05 && fr <= 0.95 && clearOfHalf(exact)) break;
    }
    fmt = "2dp";
    unit = "years";
    values = { cost, flows, upkeep: U };
    scen =
      `${p.biz} spends ${cash(cost)} on ${p.asset}. It should add ${flows.slice(0, n - 1).map(cash).join(", ")} and ${cash(flows[n - 1])} of extra profit ` +
      `in years 1 to ${n}, and costs ${cash(U)} a year to maintain.`;
    ask = `How many years will it take to earn back the cost? Assume each year's profit and upkeep come in evenly through that year.${DP2}`;
    intro = "Take the upkeep off each year's profit, add the years up until the next one would pass the cost, then take the fraction of that year still needed.";
    lines = [given("_cost", mv(cost)), given("_upkeep", mv(U)), ...flows.map((f, i) => given(`_p${i + 1}`, mv(f)))];
    nets.forEach((v, i) => lines.push(step(`_net${i + 1}`, `_p${i + 1} - _upkeep`, mv(v))));
    lines.push(
      step("_before", nets.slice(0, k).map((_, i) => `_net${i + 1}`).join(" + "), mv(before)),
      step("_left", "_cost - _before", mv(left)),
      step("_payback", `${k} + _left / _net${k + 1}`, final(exact, fmt, unit))
    );
    // ignored upkeep, averaged the years, rounded up to a whole year
    const pbOf = (ns) => {
      let c = 0;
      for (let i = 0; i < ns.length; i++) {
        if (c + ns[i] >= cost) return i + (cost - c) / ns[i];
        c += ns[i];
      }
      return NaN;
    };
    candidates = [pbOf(flows), (cost * n) / nets.reduce((a, b) => a + b, 0), k + 1];
  } else if (kind === "npv-build") {
    // Hard: build the flows from a growth rate and a resale value, then discount them.
    let cost, r, A, gr, R, flows, pvs, f;
    for (let t = 0; t < 60; t++) {
      A = 400 * rng.int(10, 60); // a multiple of 400 keeps every grown flow in whole dollars
      gr = rng.pick([5, 10, 15, 20, 25]);
      R = 500 * rng.int(2, 30);
      r = rng.int(6, 12);
      flows = [A, (A * (100 + gr)) / 100, (A * (100 + gr) * (100 + gr)) / 10000 + R];
      f = 1 + r / 100;
      pvs = flows.map((cf, i) => cf / Math.pow(f, i + 1));
      const pv = pvs.reduce((a, b) => a + b, 0);
      cost = 1000 * Math.max(1, Math.round((pv * rng.int(80, 120)) / 100000));
      exact = pv - cost;
      if (Math.abs(exact) >= 1 && clearOfHalf(exact)) break;
    }
    fmt = "2dp";
    unit = "money";
    values = { cost, r, first: A, growth: gr, resale: R };
    scen =
      `${p.biz} is considering ${p.asset}, which ${it === "it" ? "costs" : "cost"} ${cash(cost)} today. The investment should bring in ${cash(A)} at the end of year 1, ` +
      `growing by ${gr}% a year after that, for 3 years. At the end of year 3 the owner expects to sell ${it} for ${cash(R)}.`;
    ask = `Using ${an(r)} ${r}% discount rate, what is the net present value (NPV), in dollars?${DP2} Use a negative number if the NPV is negative.`;
    intro = "Build each year's cash flow first (the growth, then the sale value in the last year), discount each one back to today, add them up and subtract the cost.";
    lines = [given("_cost", mv(cost)), given("_cf1", mv(A)), given("_growth", num(gr / 100)), given("_resale", mv(R)), given("_rate", num(r / 100))];
    lines.push(
      step("_cf2", "_cf1 * (1 + _growth)", mv(flows[1])),
      step("_cf3", "_cf2 * (1 + _growth) + _resale", mv(flows[2]))
    );
    flows.forEach((cf, i) =>
      lines.push(step(`_pv${i + 1}`, i === 0 ? "_cf1 / (1 + _rate)" : `_cf${i + 1} / (1 + _rate)^${i + 1}`, num(pvs[i])))
    );
    lines.push(step("_npv", "_pv1 + _pv2 + _pv3 - _cost", final(exact, fmt, unit)));
    candidates = [
      A / f + A / f ** 2 + (A + R) / f ** 3 - cost, // no growth
      exact - R / f ** 3, // forgot the sale value
      flows.reduce((a, b) => a + b, 0) - cost, // no discounting
    ];
  } else if (kind === "roi" && difficulty === "easy") {
    const cost = 1000 * rng.int(2, 20);
    const roi = 5 * rng.int(2, 30);
    const ret = (cost * (100 + roi)) / 100;
    exact = roi;
    fmt = "int";
    unit = "pct";
    values = { costs: [cost], yearly: ret, years: 1, resale: 0 };
    scen =
      `${p.biz} spends ${cash(cost)} on ${p.asset}. Over the next few years the investment is expected to bring in ${cash(ret)} of extra profit in total.`;
    ask = `What is the return on investment (ROI)? Use ROI = (extra profit - cost) ÷ cost × 100.${PCT_NOTE}`;
    intro = "ROI measures the net gain as a percent of what was spent.";
    lines = [
      given("_cost", mv(cost)),
      given("_return", mv(ret)),
      step("_gain", "_return - _cost", mv(ret - cost)),
      step("_roi", "_gain * 100 / _cost", final(exact, fmt, unit)),
    ];
    candidates = [(ret * 100) / cost, ((ret - cost) * 100) / ret, ret - cost]; // forgot to subtract the cost, divided by the return, gain in dollars
  } else if (kind === "roi") {
    let price, install, yearly, resale;
    const y = rng.int(2, 5);
    // medium only (hard uses roi-grow)
    price = 100 * rng.int(20, 400);
    install = 50 * rng.int(4, 40);
    yearly = 10 * Math.round(((price + install) * rng.int(110, 250)) / 100 / y / 10);
    resale = 0;
    const totalCost = price + install;
    const totalRet = yearly * y + resale;
    exact = ((totalRet - totalCost) * 100) / totalCost;
    fmt = "2dp";
    unit = "pct";
    values = { costs: [price, install], yearly, years: y, resale };
    scen =
      `${p.biz} buys ${p.asset} for ${cash(price)}, plus ${cash(install)} to install ${/^an? /.test(p.asset) ? "it" : "them"}. It expects ${cash(yearly)} of extra profit a year for ${years(y)}` +
      (resale > 0 ? `, and then to sell ${/^an? /.test(p.asset) ? "it" : "them"} for ${cash(resale)}` : "") +
      ".";
    ask = `What is the ROI over that period? Use ROI = (total return - total cost) ÷ total cost × 100.${PCT_NOTE}${DP2}`;
    intro = "Add up everything spent and everything earned back, then compare the net gain with the total cost.";
    lines = [given("_price", mv(price)), given("_install", mv(install)), given("_yearly", mv(yearly)), given("_years", y)];
    if (resale > 0) lines.push(given("_resale", mv(resale)));
    lines.push(
      step("_total_cost", "_price + _install", mv(totalCost)),
      step("_total_return", resale > 0 ? "_yearly * _years + _resale" : "_yearly * _years", mv(totalRet)),
      step("_roi", "(_total_return - _total_cost) * 100 / _total_cost", final(exact, fmt, unit))
    );
    candidates = [
      ((totalRet - price) * 100) / price, // forgot installation
      ((totalRet - totalCost) * 100) / totalRet, // divided by the return
      ((yearly - totalCost) * 100) / totalCost, // only one year
    ];
  } else if (kind === "payback") {
    if (difficulty === "easy") {
      const net = 500 * rng.int(2, 16);
      const Y = rng.int(2, 8);
      const cost = net * Y;
      const upkeep = 100 * rng.int(2, 15);
      const extra = net + upkeep;
      exact = Y;
      fmt = "int";
      values = { cost, inflow: extra, monthly: false, upkeep };
      scen = `${p.biz} spends ${cash(cost)} on ${p.asset}. The investment adds ${cash(extra)} of profit a year but costs ${cash(upkeep)} a year to maintain.`;
      ask = "How many years will it take to earn back the cost? Assume the yearly amounts stay the same.";
      intro = "Payback period = cost ÷ net cash coming in each year.";
      lines = [
        given("_cost", mv(cost)),
        given("_profit", mv(extra)),
        given("_upkeep", mv(upkeep)),
        step("_net", "_profit - _upkeep", mv(net)),
        step("_payback", "_cost / _net", final(exact, fmt, "years")),
      ];
      candidates = [cost / extra, cost / (extra + upkeep), Y + 1]; // ignored upkeep, added upkeep, one too many
    } else {
      // medium only (hard uses payback-uneven)
      const M = 10 * rng.int(20, 300);
      const U = 50 * rng.int(4, Math.max(4, Math.floor((M * 6) / 50)));
      const cost = 100 * Math.max(1, Math.round(((12 * M - U) * rng.int(150, 700)) / 10000));
      const yearly = 12 * M;
      const net = yearly - U;
      exact = cost / net;
      fmt = "2dp";
      values = { cost, inflow: M, monthly: true, upkeep: U };
      scen = `${p.biz} spends ${cash(cost)} on ${p.asset}. The investment adds ${cash(M)} of profit a month and costs ${cash(U)} a year to maintain.`;
      ask = `How many years will it take to earn back the cost? Assume the profit comes in evenly through the year.${DP2}`;
      intro = "Work in years: turn the monthly profit into a yearly one, take off upkeep, then divide the cost by the net.";
      lines = [
        given("_cost", mv(cost)),
        given("_monthly", mv(M)),
        given("_upkeep", mv(U)),
        step("_yearly", "_monthly * 12", mv(yearly)),
        step("_net", "_yearly - _upkeep", mv(net)),
        step("_payback", "_cost / _net", final(exact, fmt, "years")),
      ];
      candidates = [cost / yearly, cost / (M - U), cost / net * 12]; // ignored upkeep, mixed months and years, answered in months
    }
    unit = "years";
  } else {
    // NPV (medium only; hard uses npv-build): 2 cash flows. Cost at year 0, flows at the end of each year.
    const n = 2;
    let cost, r, flows, f, pvs;
    // A multi-part NPV keeps at least $1 away from zero, so the invest rule is never decided by rounding.
    for (let tries = 0; tries < 50; tries++) {
      flows = [];
      cost = 1000 * rng.int(10, 80);
      r = rng.int(5, 12);
      for (let i = 0; i < n; i++) flows.push(100 * Math.round((cost * rng.int(40, 75)) / 10000));
      f = 1 + r / 100;
      pvs = flows.map((cf, i) => cf / Math.pow(f, i + 1));
      exact = pvs.reduce((a, b) => a + b, 0) - cost;
      if (!wantMulti || Math.abs(exact) >= 1) break;
    }
    fmt = "2dp";
    unit = "money";
    values = { cost, r, flows };
    const flowText = `${cash(flows[0])} at the end of year 1 and ${cash(flows[1])} at the end of year 2`;
    scen = `${p.biz} is considering ${p.asset}, which ${/^an? /.test(p.asset) ? "costs" : "cost"} ${cash(cost)} today. The investment is expected to bring in ${flowText}.`;
    ask =
      `Using a ${num(r)}% discount rate, what is the net present value (NPV), in dollars? The cost is paid now and is not discounted.` +
      `${DP2} Use a negative number if the NPV is negative.`;
    intro = "Discount each cash flow back to today by (1 + rate)^year, add them up, and subtract the cost.";
    lines = [given("_cost", mv(cost))];
    flows.forEach((cf, i) => lines.push(given(`_cf${i + 1}`, mv(cf))));
    lines.push(given("_rate", num(r / 100)));
    flows.forEach((cf, i) =>
      lines.push(step(`_pv${i + 1}`, i === 0 ? "_cf1 / (1 + _rate)" : `_cf${i + 1} / (1 + _rate)^${i + 1}`, num(pvs[i])))
    );
    lines.push(step("_npv", `${flows.map((_, i) => `_pv${i + 1}`).join(" + ")} - _cost`, final(exact, fmt, unit)));
    const sum = flows.reduce((a, b) => a + b, 0);
    candidates = [sum - cost, exact + cost, sum / f - cost]; // no discounting, forgot the cost, discounted one year only
  }

  if (wantMulti) return investmentMulti({ kind, scen, ask, exact, fmt, lines, intro, values, rng });
  const base = { prompt: `${scen} ${ask}`, explanation: explain(intro, lines), params: { kind, values, fmt } };
  return finish(base, exact, fmt, candidates, rng);
}

// Investment as two parts: the figure, then Invest / Don't invest by the rule in the prompt.
// Hard kinds keep the part ids, labels and rules of their base kind (roi, payback, npv).
const INV_BASE = { "roi-grow": "roi", "payback-uneven": "payback", "npv-build": "npv" };

function investmentMulti({ kind, scen, ask, exact, fmt, lines, intro, values, rng }) {
  const v = { ...values };
  const L = lines.slice();
  let rule, invest, why;
  const shown = fmtAns(exact, fmt === "2dp");
  const base = INV_BASE[kind] || kind;
  if (base === "npv") {
    invest = exact > 0;
    rule = "The owner invests only if the NPV is positive.";
    why = `\`_npv\` (${dress(shown, "money")}) is ${invest ? "positive" : "not positive"}`;
  } else if (base === "roi") {
    // A hurdle rate in whole 5% steps, at least 1 point away from the ROI.
    let H;
    for (let i = 0; i < 20; i++) {
      H = 5 * Math.max(1, Math.round((exact + (rng.next() < 0.5 ? -1 : 1) * rng.int(3, 20)) / 5));
      if (Math.abs(exact - H) >= 1) break;
    }
    if (Math.abs(exact - H) < 1) H += 5;
    v.hurdle = H;
    invest = exact >= H;
    rule = `The owner invests only if the ROI is at least ${H}%.`;
    L.push(given("_hurdle", H));
    why = `\`_roi\` (${shown}%) is ${invest ? "at least" : "below"} \`_hurdle\` (${H}%)`;
  } else {
    // payback: a whole-year limit, at least 0.1 years away from the payback period.
    let T;
    for (let i = 0; i < 20; i++) {
      T = Math.max(1, Math.round(exact) + rng.pick([-2, -1, 1, 2]));
      if (Math.abs(exact - T) >= 0.1) break;
    }
    if (Math.abs(exact - T) < 0.1) T += 1;
    v.maxYears = T;
    invest = exact <= T;
    rule = `The owner invests only if the payback period is at most ${years(T)}.`;
    L.push(given("_max_years", T));
    why = `\`_payback\` (${shown} years) is ${invest ? "within" : "over"} \`_max_years\` (${T})`;
  }
  const label = base === "npv" ? "NPV" : base === "roi" ? "ROI" : "Payback period";
  const parts = [
    numPart(base, label, ask, exact, fmt),
    recPart("Should it invest?", invest ? INVEST : PASS, REC_CHOICES.invest),
  ];
  const specs = [{ id: base, kind, fmt }, { id: "rec", rec: `invest-${base}` }];
  const tail = `\n\n${why}, so the answer is **${invest ? INVEST : PASS}**.`;
  return multiQuestion(`${scen} ${rule}`, parts, specs, explain(intro, L) + tail, { kind, values: v, fmt });
}

// ---------------------------------------------------------------------------------------------
// Pricing decisions: compare two options, as "which is better" (choice) or "by how much" (number).

const SAME = "Same profit";
const LABELS = {
  "price-ab": ["Option A", "Option B"],
  "price-raise": ["Keep the current price", "Raise the price"],
  "make-buy": ["Make in-house", "Buy from the supplier"],
  suppliers: ["Supplier A", "Supplier B"],
  "price-ab-fixed": ["Option A", "Option B"],
  "make-buy-cap": ["Make up to capacity", "Buy them all"],
  "suppliers-min": ["Supplier A", "Supplier B"],
};
// Kinds compared on total cost (revenue is the same either way) rather than on contribution.
const COST_KINDS = new Set(["make-buy", "suppliers", "make-buy-cap", "suppliers-min"]);

// Profit of each option, in cents, relative to a shared baseline (revenue that is the same either way cancels out).
function optionProfitsC(kind, v) {
  if (kind === "price-ab") {
    const C = toC(v.C);
    return [toC(v.PA) * v.QA - C * v.QA, toC(v.PB) * v.QB - C * v.QB];
  }
  if (kind === "price-raise") {
    const P = toC(v.P);
    const C = toC(v.C);
    const P2 = Math.round((P * (100 + v.up)) / 100);
    const Q2 = Math.round((v.Q * (100 - v.drop)) / 100);
    return [P * v.Q - C * v.Q, P2 * Q2 - C * Q2];
  }
  if (kind === "make-buy") {
    const unitBuy = Math.round((toC(v.L) * (100 - v.d)) / 100);
    return [-(toC(v.S) + toC(v.v) * v.Q), -(unitBuy * v.Q + toC(v.ship))];
  }
  if (kind === "suppliers") {
    const unitB = Math.round((toC(v.L) * (100 - v.d)) / 100);
    return [-(toC(v.a) * v.Q + toC(v.s)), -(unitB * v.Q)];
  }
  // Medium kinds: rebuilt as revenue minus every cost (A pays the helper), units made vs bought
  // counted separately, and Supplier B billed for whichever is larger, the need or its minimum.
  if (kind === "price-ab-fixed") {
    return [toC(v.PA) * v.QA - toC(v.C) * v.QA - toC(v.X), toC(v.PB) * v.QB - toC(v.C) * v.QB];
  }
  if (kind === "make-buy-cap") {
    const made = Math.min(v.K, v.Q);
    return [-(toC(v.S) + toC(v.v) * made + toC(v.L) * (v.Q - made)), -(toC(v.L) * v.Q)];
  }
  if (kind === "suppliers-min") {
    return [-(toC(v.a) * v.Q + toC(v.s)), -(toC(v.L) * Math.max(v.Q, v.M))];
  }
  return null;
}

function genPricing(difficulty, rng) {
  checkDifficulty(difficulty);
  const hard = difficulty === "hard";
  // Medium has its own kinds, each with one twist (same pool length, so easy and hard draw as before):
  // a fixed cost only one option pays, a capacity limit, a minimum order.
  const kind = rng.pick(
    hard ? ["price-raise", "make-buy", "suppliers"] : difficulty === "medium" ? ["price-ab-fixed", "make-buy-cap", "suppliers-min"] : ["price-ab", "make-buy", "suppliers"]
  );
  // Half multi-part (Calculation + Recommendation), a quarter each "which option" and "by how much".
  const r0 = rng.next();
  const mode = r0 < 0.5 ? "multi" : r0 < 0.75 ? "which" : "diff";
  // A real tie now and then, so "Same profit" is a live option (not for the percentage price rise).
  const tie = mode !== "diff" && kind !== "price-raise" && rng.next() < 0.15;
  const fmt = mode === "which" ? "choice" : difficulty === "easy" ? "int" : "2dp";
  const [labelA, labelB] = LABELS[kind];
  let prompt, intro, lines, values, rowA, rowB, own;

  if (kind === "price-ab-fixed") {
    // Medium: the lower price sells more, but only that option needs a part-time helper.
    const s = rng.pick(SHOPS);
    const stepC = tie ? 50 : 10;
    let PA, mA, C, PB, mB, QA, QB;
    for (let i = 0; i < 50; i++) {
      PA = priceC(rng, s.price, stepC);
      mA = stepC * rng.int(Math.max(1, Math.ceil((PA * 0.3) / stepC)), Math.max(1, Math.floor((PA * 0.6) / stepC)));
      C = PA - mA;
      const dB = stepC * rng.int(1, Math.max(1, Math.round((PA * 0.3) / stepC)));
      PB = PA + dB;
      mB = mA + dB;
      QA = 10 * rng.int(Math.ceil(s.vol[0] / 10), Math.floor(s.vol[1] / 10));
      QB = 10 * rng.int(Math.max(1, Math.round((QA * 0.5) / 10)), Math.max(1, Math.round((QA * 0.9) / 10)));
      if (mA * QA - mB * QB >= 5000) break; // A earns at least $50 more before the helper
    }
    while (mA * QA - mB * QB < 5000 && QB > 10) QB -= 10;
    const D = (mA * QA - mB * QB) / 100; // whole dollars: margins and quantities are multiples of 10
    let X;
    if (tie) X = D;
    else {
      const f = rng.next() < 0.5 ? rng.int(40, 85) : rng.int(115, 170);
      X = 10 * Math.max(1, Math.round((D * f) / 1000));
      if (X === D) X += 10;
    }
    values = { C: C / 100, PA: PA / 100, QA, X, PB: PB / 100, QB };
    own = [mA * QA - 100 * X, mB * QB];
    prompt =
      `${s.biz} is choosing a price for its ${s.sells}. Each ${s.unit} costs ${cash(C / 100)} in variable costs. ` +
      `Option A: charge ${cash(PA / 100)} and expect to sell ${QA} ${s.units} a month, but hire a part-time helper at ${cash(X)} a month. ` +
      `Option B: charge ${cash(PB / 100)} and expect to sell ${QB} ${s.units} a month. Other fixed costs are the same either way.`;
    intro = "Other fixed costs cancel out, but only Option A pays the helper: compare contribution, (price - variable cost) × quantity, after that extra cost.";
    lines = [
      given("_unit_cost", mv(C / 100)),
      given("_price_a", mv(PA / 100)),
      given("_qty_a", QA),
      given("_helper", mv(X)),
      given("_price_b", mv(PB / 100)),
      given("_qty_b", QB),
    ];
    rowA = ["_profit_a", "(_price_a - _unit_cost) * _qty_a - _helper"];
    rowB = ["_profit_b", "(_price_b - _unit_cost) * _qty_b"];
  } else if (kind === "make-buy-cap") {
    // Medium: the workshop can only make part of the order; the rest is bought in.
    const m = rng.pick(MAKE);
    const Q = 10 * rng.int(Math.ceil(m.vol[0] / 10), Math.floor(m.vol[1] / 10));
    const K = Math.min(Q - 10, 10 * rng.int(Math.max(1, Math.round((Q * 0.4) / 10)), Math.max(1, Math.round((Q * 0.8) / 10))));
    const L = priceC(rng, m.buy, 5);
    const v = 5 * rng.int(Math.max(1, Math.ceil((L * 0.3) / 5)), Math.max(1, Math.floor((L * 0.75) / 5)));
    const tieS = (L - v) * K; // setup cost that makes both options cost the same
    let S;
    if (tie) S = tieS;
    else {
      const f = rng.next() < 0.5 ? rng.int(50, 85) : rng.int(115, 160);
      S = 1000 * Math.max(1, Math.round((tieS * f) / 100000));
      if (S === tieS) S += 1000;
    }
    values = { Q, K, S: S / 100, v: v / 100, L: L / 100 };
    own = [-(S + v * K + L * (Q - K)), -(L * Q)];
    prompt =
      `${m.biz} needs ${Q} ${m.need}. It can make at most ${K} in-house (a one-off setup cost of ${cash(S / 100)}, then ${cash(v / 100)} per ${m.unit}) ` +
      `and buy the rest from a supplier at ${cash(L / 100)} per ${m.unit}, or buy all ${Q} from the supplier. Revenue is the same either way.`;
    intro = "Revenue is the same either way, so the cheaper option gives the higher profit. Making up to capacity still means buying the rest.";
    lines = [given("_qty", Q), given("_capacity", K), given("_setup", mv(S / 100)), given("_var", mv(v / 100)), given("_unit_buy", mv(L / 100))];
    rowA = ["_make", "_setup + _var * _capacity + _unit_buy * (_qty - _capacity)"];
    rowB = ["_buy", "_unit_buy * _qty"];
  } else if (kind === "suppliers-min") {
    // Medium: Supplier B is cheaper per unit but bills a minimum order larger than the need.
    const sp = rng.pick(SUPPLY);
    const Q = 5 * rng.int(Math.ceil(sp.vol[0] / 5), Math.floor(sp.vol[1] / 5));
    let a, L, M;
    for (let i = 0; i < 50; i++) {
      a = priceC(rng, sp.price, 5);
      L = a - 5 * rng.int(Math.max(1, Math.round((a * 0.04) / 5)), Math.max(1, Math.round((a * 0.15) / 5)));
      M = Q + 5 * rng.int(Math.max(1, Math.round((Q * 0.1) / 5)), Math.max(2, Math.round((Q * 0.3) / 5)));
      if (L * M - a * Q >= 1000) break;
    }
    while (L * M - a * Q < 1000) M += 5;
    const tieFee = L * M - a * Q; // delivery fee that makes both cost the same
    let fee;
    if (tie) fee = tieFee;
    else {
      const f = rng.next() < 0.5 ? rng.int(40, 85) : rng.int(115, 170);
      fee = 500 * Math.max(1, Math.round((tieFee * f) / 50000));
      if (fee === tieFee) fee += 500;
    }
    values = { Q, a: a / 100, s: fee / 100, L: L / 100, M };
    own = [-(a * Q + fee), -(L * M)];
    prompt =
      `${sp.biz} needs ${Q} ${sp.item} this month. Supplier A charges ${cash(a / 100)} per ${sp.unit} plus a ${cash(fee / 100)} delivery fee. ` +
      `Supplier B charges ${cash(L / 100)} per ${sp.unit}, delivers for free, but has a minimum order of ${M}; extra ${sp.unit}s can't be used. ` +
      `Revenue is unchanged.`;
    intro = "Revenue is the same either way, so compare total costs. Supplier B bills its whole minimum order, even the part that goes unused.";
    lines = [given("_qty", Q), given("_price_a", mv(a / 100)), given("_fee_a", mv(fee / 100)), given("_price_b", mv(L / 100)), given("_min_order", M)];
    rowA = ["_cost_a", "_price_a * _qty + _fee_a"];
    rowB = ["_cost_b", "_price_b * _min_order"];
  } else if (kind === "price-ab") {
    const s = rng.pick(SHOPS);
    const stepC = difficulty === "easy" ? 100 : tie ? 50 : 10;
    const PA = priceC(rng, s.price, stepC);
    const mA = stepC * rng.int(Math.max(1, Math.ceil((PA * 0.3) / stepC)), Math.max(1, Math.floor((PA * 0.6) / stepC)));
    const C = PA - mA;
    const dB = stepC * rng.int(1, Math.max(1, Math.round((PA * 0.3) / stepC)));
    const PB = PA + dB;
    const mB = mA + dB;
    let QA, QB;
    if (tie) {
      const g = gcd(mA, mB);
      const qa = mB / g;
      const t = Math.max(1, Math.round(rng.int(s.vol[0], s.vol[1]) / qa));
      QA = qa * t;
      QB = (mA / g) * t;
    } else {
      QA = 10 * rng.int(Math.ceil(s.vol[0] / 10), Math.floor(s.vol[1] / 10));
      const minGap = difficulty === "easy" ? 1000 : 100;
      for (let i = 0; i < 50; i++) {
        QB = 10 * rng.int(Math.max(1, Math.round((QA * 0.5) / 10)), Math.max(1, Math.round((QA * 0.95) / 10)));
        if (Math.abs(mA * QA - mB * QB) >= minGap) break;
      }
      while (mA * QA === mB * QB) QB -= 10;
    }
    values = { C: C / 100, PA: PA / 100, QA, PB: PB / 100, QB };
    prompt =
      `${s.biz} is choosing a price for its ${s.sells}. Each ${s.unit} costs ${cash(C / 100)} in variable costs. ` +
      `Option A: charge ${cash(PA / 100)} and expect to sell ${QA} ${s.units} a month. ` +
      `Option B: charge ${cash(PB / 100)} and expect to sell ${QB} ${s.units} a month. Fixed costs are the same either way.`;
    intro = "Fixed costs cancel out, so compare the total contribution: (price - variable cost) × quantity.";
    lines = [
      given("_unit_cost", mv(C / 100)),
      given("_price_a", mv(PA / 100)),
      given("_qty_a", QA),
      given("_price_b", mv(PB / 100)),
      given("_qty_b", QB),
    ];
    rowA = ["_profit_a", "(_price_a - _unit_cost) * _qty_a"];
    rowB = ["_profit_b", "(_price_b - _unit_cost) * _qty_b"];
  } else if (kind === "price-raise") {
    // Hard: raise the price by u% and lose d% of sales.
    const s = rng.pick(SHOPS);
    let P, C, Q, up, drop;
    for (let i = 0; i < 50; i++) {
      P = priceC(rng, s.price, 20);
      C = 10 * rng.int(Math.max(1, Math.ceil((P * 0.3) / 10)), Math.max(1, Math.floor((P * 0.6) / 10)));
      Q = 20 * rng.int(Math.ceil(s.vol[0] / 20), Math.floor(s.vol[1] / 20));
      up = rng.pick([5, 10, 15, 20, 25]);
      drop = rng.pick([5, 10, 15, 20, 25, 30, 35, 40]);
      const [a, b] = optionProfitsC("price-raise", { P: P / 100, C: C / 100, Q, up, drop });
      if (Math.abs(a - b) >= 100) break;
    }
    values = { P: P / 100, C: C / 100, Q, up, drop };
    prompt =
      `${s.biz} sells ${Q} ${s.units} a month at ${cash(P / 100)} each, and each ${s.unit} costs ${cash(C / 100)} in variable costs. ` +
      `It could raise the price by ${up}%, but expects sales to fall by ${drop}%. Fixed costs stay the same.`;
    intro = "Fixed costs cancel out, so compare the contribution now with the contribution after the change.";
    lines = [
      given("_price", mv(P / 100)),
      given("_unit_cost", mv(C / 100)),
      given("_qty", Q),
      given("_raise", num(up / 100)),
      given("_drop", num(drop / 100)),
      step("_new_price", "_price * (1 + _raise)", mv((P * (100 + up)) / 10000)),
    ];
    rowA = ["_profit_now", "(_price - _unit_cost) * _qty"];
    rowB = ["_profit_new", "(_new_price - _unit_cost) * _qty * (1 - _drop)"];
  } else if (kind === "make-buy") {
    const m = rng.pick(MAKE);
    const Q = 10 * rng.int(Math.ceil(m.vol[0] / 10), Math.floor(m.vol[1] / 10));
    let L, d, v, unitBuy, ship;
    if (difficulty === "easy") {
      L = rng.int(m.buy[0], m.buy[1]) * 100;
      v = 100 * rng.int(Math.max(1, Math.ceil((L * 0.3) / 100)), L / 100 - 1);
      d = 0;
      ship = 0;
    } else if (difficulty === "medium") {
      L = priceC(rng, m.buy, 5);
      v = 5 * rng.int(Math.max(1, Math.ceil((L * 0.3) / 5)), Math.max(1, Math.floor((L * 0.75) / 5)));
      d = 0;
      ship = 0;
    } else {
      L = priceC(rng, m.buy, 20);
      d = rng.pick([5, 10, 15, 20, 25, 30]);
      v = rng.int(Math.ceil(L * 0.3), Math.floor(L * 0.6));
      ship = 100 * rng.int(20, 200);
    }
    unitBuy = (L * (100 - d)) / 100; // whole cents
    const tieS = (unitBuy - v) * Q + ship; // setup cost that makes both options cost the same
    let S;
    if (tie) S = tieS;
    else {
      const f = rng.next() < 0.5 ? rng.int(50, 85) : rng.int(115, 160);
      S = difficulty === "easy" ? 100 * Math.max(1, Math.round((tieS * f) / 10000)) : difficulty === "medium" ? 1000 * Math.max(1, Math.round((tieS * f) / 100000)) : Math.max(100, Math.round((tieS * f) / 10000) * 100 + rng.int(0, 99) * 100);
      if (S === tieS) S += difficulty === "easy" ? 100 : 1000;
    }
    values = { Q, S: S / 100, v: v / 100, L: L / 100, d, ship: ship / 100 };
    const buyText =
      d > 0
        ? `An outside supplier lists them at ${cash(L / 100)} each, gives a ${d}% discount on an order this size, and charges ${cash(ship / 100)} for shipping.`
        : `An outside supplier charges ${cash(L / 100)} per ${m.unit}.`;
    prompt =
      `${m.biz} needs ${Q} ${m.need}. Making them in-house means a one-off setup cost of ${cash(S / 100)} plus ${cash(v / 100)} per ${m.unit} ` +
      `in materials and labor. ${buyText} The ${m.units} bring in the same revenue either way.`;
    intro = "Revenue is the same either way, so the cheaper option gives the higher profit.";
    lines = [given("_qty", Q), given("_setup", mv(S / 100)), given("_var", mv(v / 100))];
    if (d > 0) {
      lines.push(
        given("_list", mv(L / 100)),
        given("_discount", num(d / 100)),
        given("_shipping", mv(ship / 100)),
        step("_unit_buy", "_list * (1 - _discount)", mv(unitBuy / 100))
      );
      rowB = ["_buy", "_unit_buy * _qty + _shipping"];
    } else {
      lines.push(given("_unit_buy", mv(L / 100)));
      rowB = ["_buy", "_unit_buy * _qty"];
    }
    rowA = ["_make", "_setup + _var * _qty"];
  } else {
    const sp = rng.pick(SUPPLY);
    const Q = 5 * rng.int(Math.ceil(sp.vol[0] / 5), Math.floor(sp.vol[1] / 5));
    let a, L, d;
    if (difficulty === "easy") {
      a = 100 * rng.int(sp.price[0], sp.price[1]);
      L = a + 100 * rng.int(1, 3);
      d = 0;
    } else if (difficulty === "medium") {
      a = priceC(rng, sp.price, 5);
      L = a + 5 * rng.int(2, Math.max(2, Math.round((a * 0.15) / 5)));
      d = 0;
    } else {
      d = rng.pick([5, 10, 15, 20]);
      a = rng.int(sp.price[0] * 100, sp.price[1] * 100);
      // list price so that B's discounted price lands a little above A's
      L = 20 * Math.ceil((a * (1 + rng.int(2, 15) / 100) * 100) / (100 - d) / 20);
    }
    const unitB = (L * (100 - d)) / 100;
    const tieFee = (unitB - a) * Q; // delivery fee that makes both cost the same
    let fee;
    if (tie) fee = tieFee;
    else {
      const f = rng.next() < 0.5 ? rng.int(40, 85) : rng.int(115, 170);
      fee = difficulty === "easy" ? 1000 * Math.max(1, Math.round((tieFee * f) / 100000)) : difficulty === "medium" ? 500 * Math.max(1, Math.round((tieFee * f) / 50000)) : Math.max(100, Math.round((tieFee * f) / 100));
      if (fee === tieFee) fee += 500;
    }
    values = { Q, a: a / 100, s: fee / 100, L: L / 100, d };
    const bText = d > 0 ? `lists them at ${cash(L / 100)} per ${sp.unit} with a ${d}% discount` : `charges ${cash(L / 100)} per ${sp.unit}`;
    prompt =
      `${sp.biz} needs ${Q} ${sp.item} this month. Supplier A charges ${cash(a / 100)} per ${sp.unit} plus a ${cash(fee / 100)} delivery fee. ` +
      `Supplier B ${bText} and delivers for free. Quality is the same, so revenue is unchanged.`;
    intro = "Revenue is the same either way, so the supplier with the lower total cost gives the higher profit.";
    lines = [given("_qty", Q), given("_price_a", mv(a / 100)), given("_fee_a", mv(fee / 100))];
    if (d > 0) {
      lines.push(given("_list_b", mv(L / 100)), given("_discount", num(d / 100)), step("_price_b", "_list_b * (1 - _discount)", mv(unitB / 100)));
    } else {
      lines.push(given("_price_b", mv(L / 100)));
    }
    rowA = ["_cost_a", "_price_a * _qty + _fee_a"];
    rowB = ["_cost_b", "_price_b * _qty"];
  }

  const [gA, gB] = own || optionProfitsC(kind, values);
  const isCost = COST_KINDS.has(kind);
  lines.push(step(rowA[0], rowA[1], mv(Math.abs(gA) / 100)), step(rowB[0], rowB[1], mv(Math.abs(gB) / 100)));
  const diffC = Math.abs(gA - gB);
  const params = { kind, mode, values, fmt };

  if (mode === "multi") {
    const answer = gA > gB ? labelA : gB > gA ? labelB : SAME;
    const exactDiff = diffC / 100;
    lines.push(step("_diff", `abs(${rowA[0]} - ${rowB[0]})`, final(exactDiff, fmt, "money")));
    const better =
      gA === gB
        ? `\`${rowA[0]}\` and \`${rowB[0]}\` are equal, so the difference is 0 and the answer is **${SAME}**.`
        : `\`${gA > gB ? rowA[0] : rowB[0]}\` is ${isCost ? "lower" : "higher"}, so the answer is **${answer}**.`;
    const parts = [
      numPart(
        "calc",
        "Calculation",
        `How much more profit, in dollars, does the better option make? Enter 0 if they are equal.${fmt === "2dp" ? DP2 : ""}`,
        exactDiff,
        fmt
      ),
      recPart("Which option should it choose?", answer, rng.shuffle([labelA, labelB, SAME])),
    ];
    const specs = [{ id: "calc", kind, fmt }, { id: "rec", rec: "pricing" }];
    return multiQuestion(
      `${prompt} The owner chooses the option with the higher profit, or "${SAME}" if both give the same profit.`,
      parts,
      specs,
      explain(intro, lines) + `\n\n${better}`,
      params
    );
  }

  if (mode === "which") {
    const answer = gA > gB ? labelA : gB > gA ? labelB : SAME;
    const better =
      gA === gB
        ? `\`${rowA[0]}\` and \`${rowB[0]}\` are equal, so the answer is **${SAME}**.`
        : `\`${gA > gB ? rowA[0] : rowB[0]}\` is ${isCost ? "lower" : "higher"}, so the answer is **${answer}**.`;
    return {
      prompt: `${prompt} Which option gives the higher profit?`,
      answer,
      answerType: "choice",
      choices: rng.shuffle([labelA, labelB, SAME]),
      tolerance: 0,
      explanation: explain(intro, lines) + `\n\n${better}`,
      params,
    };
  }

  const exact = diffC / 100;
  const end = fmt === "2dp" ? DP2 : "";
  lines.push(step("_diff", `abs(${rowA[0]} - ${rowB[0]})`, final(exact, fmt, "money")));
  return {
    prompt: `${prompt} How much more profit, in dollars, does the better option make?${end}`,
    answer: fmt === "2dp" ? round2(exact) : exact,
    answerType: "number",
    choices: undefined,
    tolerance: fmt === "2dp" ? 0.005 : 0,
    explanation: explain(intro, lines),
    params,
  };
}

// ---------------------------------------------------------------------------------------------
// Inventory: reorder point, ordering vs holding cost, EOQ.

// True when x is clearly away from a half cent, so exactly one 2-decimal answer is right.
// Stricter, for the hard investment kinds: the exact value is at least 0.01 cent from a half cent,
// so the 4-decimal working shown in the explanation never ends in a 5 that looks like a tie.
const clearOfHalf = (x) => Math.abs(((Math.abs(x) * 100) % 1) - 0.5) > 0.01;

function tieFree(x) {
  const c = Math.abs(x) * 100;
  const f = c - Math.floor(c);
  return Math.abs(f - 0.5) > 0.002;
}

const SMALLER = "Order smaller batches";
const LARGER = "Order larger batches";
const KEEP = "Keep the current size";
const SWITCH = "Switch to the EOQ";
const HIRE = "Hire";
const NO_HIRE = "Don't hire";
// Recommendation choices for the inventory and hiring subtopics, keyed by params.parts[].rec.
const NEW_REC_CHOICES = {
  "reorder-now": [YES, NO],
  "batch-size": [SMALLER, LARGER],
  "eoq-keep": [KEEP, SWITCH],
  "eoq-switch": [KEEP, SWITCH],
  hire: [HIRE, NO_HIRE],
};

const STOCK = [
  { biz: "A café", item: "bags of coffee beans", unit: "bag", units: "bags" },
  { biz: "A bike shop", item: "inner tubes", unit: "tube", units: "tubes" },
  { biz: "A hardware store", item: "boxes of screws", unit: "box", units: "boxes" },
  { biz: "A pet-supply store", item: "sacks of dog food", unit: "sack", units: "sacks" },
  { biz: "A print shop", item: "reams of paper", unit: "ream", units: "reams" },
  { biz: "A garden center", item: "bags of potting soil", unit: "bag", units: "bags" },
];

// Reorder point = ceil(demand × (lead days + safety days) ÷ days) + safety units, in whole numbers.
// Easy has whole daily demand (W = 1); medium spreads annual demand over working days; hard uses
// weekly demand and a safety stock given in days of demand.
const ropOf = (k) => ceilDiv(k.A * (k.L + k.sd), k.W) + k.ss;
// EOQ rounded to the nearest whole unit.
const eoqOf = (k) => Math.round(Math.sqrt((2 * k.D * k.S) / k.H));
const invCost = (k, Q) => (k.D * k.S) / Q + (Q * k.H) / 2;

function genInventory(difficulty, rng) {
  checkDifficulty(difficulty);
  const s = rng.pick(STOCK);
  const kind = rng.pick(difficulty === "easy" ? ["reorder-point", "inv-costs"] : difficulty === "medium" ? ["reorder-point", "eoq"] : ["reorder-point", "eoq-cost"]);
  // Decided up front so a seed always gives the same question; about 60% multi-part.
  const wantMulti = rng.next() < 0.6;
  let scen, ask, exact, fmt, unit, lines, intro, candidates, values;

  if (kind === "reorder-point") {
    let A, W, L, ss, sd;
    for (let t = 0; t < 50; t++) {
      if (difficulty === "easy") {
        A = rng.int(3, 40);
        W = 1;
        L = rng.int(2, 10);
        ss = 5 * rng.int(0, 20);
        sd = 0;
      } else if (difficulty === "medium") {
        A = rng.int(800, 20000);
        W = rng.pick([250, 300, 360]);
        L = rng.int(3, 14);
        ss = 5 * rng.int(2, 40);
        sd = 0;
      } else {
        A = rng.int(20, 400);
        W = rng.pick([5, 6, 7]);
        L = rng.int(3, 12);
        ss = 0;
        sd = rng.int(2, 7);
      }
      // Keep demand × days clear of a whole number, so a calculator's ceil() never trips over binary
      // error (10.2 × 3 = 30.599999…, but 0.1 × 30 can land just above 3). Easy demand is whole.
      const rem = (A * (L + sd)) % W;
      if (W === 1 || (rem / W >= 0.02 && rem / W <= 0.98)) break;
    }
    values = { A, W, L, ss, sd };
    exact = ropOf(values);
    fmt = "int";
    unit = s.units;
    const lead = `A new order takes ${L} days to arrive`;
    if (difficulty === "easy") {
      scen = `${s.biz} uses about ${A} ${s.item} a day. ${lead}, and it keeps a safety stock of ${ss} ${s.units}.`;
      ask = `What is its reorder point, the stock level at which it should place a new order? Use reorder point = daily demand × lead time + safety stock.`;
      intro = "During the lead time the shop keeps selling, so it must order while it still has enough to cover that demand plus the safety stock.";
      lines = [given("_daily", A), given("_lead", L), given("_safety", ss), step("_rop", "_daily * _lead + _safety", final(exact, fmt, unit))];
      candidates = [A * L, A * L + ss + A, A + ss]; // forgot safety stock, one day too many, forgot the lead time
    } else if (difficulty === "medium") {
      scen =
        `${s.biz} sells ${A} ${s.item} a year and is open ${W} days a year. ${lead}, and it keeps a safety stock of ${ss} ${s.units}.`;
      ask = `What is its reorder point? Use daily demand = yearly demand ÷ ${W}, and round the reorder point up to whole ${s.units}.`;
      intro = "Turn yearly demand into daily demand, cover the lead time, add the safety stock, and round up so you never order too late.";
      lines = [
        given("_yearly", A),
        given("_days", W),
        given("_lead", L),
        given("_safety", ss),
        step("_daily", "_yearly / _days", num(A / W)),
        step("_rop", "ceil(_daily * _lead) + _safety", final(exact, fmt, unit)),
      ];
      candidates = [Math.ceil((A * L) / W), exact - 1, Math.ceil((A * L) / 365) + ss]; // forgot safety stock, rounded down, used 365 days
    } else {
      scen =
        `${s.biz} sells about ${A} ${s.item} a week and is open ${W} days a week. ${lead}, and it keeps a safety stock ` +
        `equal to ${sd} days of demand.`;
      ask = `What is its reorder point? Round up to whole ${s.units} at the end.`;
      intro = "Daily demand = weekly demand ÷ open days. The order must cover the lead time plus the safety days; round up at the end.";
      lines = [
        given("_weekly", A),
        given("_open_days", W),
        given("_lead", L),
        given("_safety_days", sd),
        step("_daily", "_weekly / _open_days", num(A / W)),
        step("_rop", "ceil(_daily * (_lead + _safety_days))", final(exact, fmt, unit)),
      ];
      candidates = [Math.ceil((A * L) / W), exact - 1, Math.ceil((A * (L + sd)) / 7)]; // forgot safety stock, rounded down, used 7 days
    }

    if (wantMulti) {
      // Stock on hand at least 10% (and 3 units) away from the reorder point.
      const delta = Math.max(3, Math.round((exact * rng.int(10, 35)) / 100));
      const onHand = rng.next() < 0.5 || exact - delta < 1 ? exact + delta : exact - delta;
      const reorder = onHand <= exact;
      const v = { ...values, onHand };
      const L2 = [...lines, given("_on_hand", onHand)];
      const tail = `\n\n\`_on_hand\` (${onHand}) is ${reorder ? "at or below" : "above"} \`_rop\` (${exact}), so the answer is **${reorder ? YES : NO}**.`;
      const parts = [
        numPart("rop", "Reorder point", ask, exact, "int"),
        recPart("Should it place an order now?", reorder ? YES : NO, NEW_REC_CHOICES["reorder-now"]),
      ];
      const specs = [{ id: "rop", kind, fmt }, { id: "rec", rec: "reorder-now" }];
      const prompt = `${scen} It has ${onHand} ${s.units} on hand now, and it orders as soon as stock is at or below the reorder point.`;
      return multiQuestion(prompt, parts, specs, explain(intro, L2) + tail, { kind, values: v, fmt });
    }
  } else if (kind === "inv-costs") {
    // Easy: yearly ordering cost = orders × cost per order; holding = average stock (Q/2) × cost per unit.
    // Which cost should come out higher is picked first, so both recommendations are equally common.
    const holdHigher = rng.next() < 0.5;
    let Q, m, S, H;
    for (let t = 0; t < 80; t++) {
      Q = 10 * rng.int(5, 60);
      m = rng.int(4, 40);
      S = 5 * rng.int(4, 40);
      H = rng.int(1, 12);
      const o = m * S;
      const h = (Q * H) / 2;
      if (Math.abs(o - h) >= 0.1 * Math.max(o, h) && h > o === holdHigher) break;
    }
    const D = Q * m;
    const order = m * S;
    const hold = (Q * H) / 2;
    values = { D, Q, S, H };
    fmt = "int";
    unit = "money";
    scen =
      `${s.biz} sells ${D} ${s.item} a year and orders ${Q} at a time. Each order costs ${cash(S)} to place, and holding one ${s.unit} ` +
      `in stock for a year costs ${cash(H)}. Average stock is half the order size.`;
    intro = "Ordering cost = orders per year × cost per order. Holding cost = average stock (order size ÷ 2) × holding cost per unit.";
    lines = [
      given("_demand", D),
      given("_order_size", Q),
      given("_order_cost", mv(S)),
      given("_holding", mv(H)),
      step("_orders", "_demand / _order_size", m),
      step("_ordering", "_orders * _order_cost", mv(order)),
      step("_holding_total", "_order_size / 2 * _holding", mv(hold)),
    ];
    if (wantMulti) {
      const smaller = hold > order;
      const tail =
        `\n\n\`_holding_total\` (${cash(hold)}) is ${smaller ? "higher" : "lower"} than \`_ordering\` (${cash(order)}), ` +
        `so the answer is **${smaller ? SMALLER : LARGER}**.`;
      const parts = [
        numPart("ordering", "Ordering cost", "What is the yearly ordering cost, in dollars?", order, "int"),
        numPart("holding", "Holding cost", "What is the yearly holding cost, in dollars?", hold, "int"),
        recPart("Which way should it change its order size?", smaller ? SMALLER : LARGER, NEW_REC_CHOICES["batch-size"]),
      ];
      const specs = [
        { id: "ordering", kind: "order-cost", fmt },
        { id: "holding", kind: "hold-cost", fmt },
        { id: "rec", rec: "batch-size" },
      ];
      const prompt =
        `${scen} If the yearly holding cost is higher than the yearly ordering cost, the manager orders smaller batches; otherwise, larger batches.`;
      return multiQuestion(prompt, parts, specs, explain(intro, lines) + tail, { kind, values, fmt });
    }
    exact = order + hold;
    ask = "What is the total yearly ordering and holding cost, in dollars?";
    lines.push(step("_total", "_ordering + _holding_total", final(exact, fmt, unit)));
    candidates = [order + Q * H, D * S + hold, order]; // forgot ÷ 2, forgot ÷ order size, ordering only
    values = { ...values, total: true };
  } else {
    // EOQ = sqrt(2DS/H), rounded to the nearest whole unit (kept clear of x.5).
    const hard = kind === "eoq-cost";
    let D, S, H, E;
    for (let t = 0; t < 80; t++) {
      D = rng.int(500, 20000);
      S = hard ? rng.int(2000, 25000) / 100 : 5 * rng.int(4, 40);
      H = hard ? rng.int(150, 2500) / 100 : 0.5 * rng.int(2, 40);
      E = Math.sqrt((2 * D * S) / H);
      const f = E - Math.floor(E);
      if (E >= 40 && Math.abs(f - 0.5) >= 0.05 && (!hard || tieFree(invCost({ D, S, H }, Math.round(E))))) break;
    }
    const Q = Math.round(E);
    values = { D, S, H };
    fmt = "int";
    unit = s.units;
    scen =
      `${s.biz} sells ${D} ${s.item} a year. Each order costs ${cash(S)} to place, and holding one ${s.unit} in stock for a year costs ${cash(H)}.`;
    ask = `What is its economic order quantity (EOQ)? Use EOQ = √(2 × yearly demand × order cost ÷ holding cost), rounded to the nearest whole ${s.unit}.`;
    intro = "The EOQ balances ordering cost (fewer, bigger orders) against holding cost (less stock on the shelf).";
    lines = [
      given("_demand", D),
      given("_order_cost", mv(S)),
      given("_holding", mv(H)),
      step("_eoq_exact", "sqrt(2 * _demand * _order_cost / _holding)", num(E)),
      step("_eoq", "round(_eoq_exact)", final(Q, "int", unit)),
    ];
    candidates = [Math.round(Math.sqrt((D * S) / H)), Math.round(Math.sqrt((2 * D * H) / S)), Math.round(Math.sqrt(2 * D * S) / H)]; // forgot 2, swapped costs, divided outside the root
    exact = Q;

    if (!hard && wantMulti) {
      // Current order size either within 5% of the EOQ or 18-45% away; the rule's line is 10%.
      const near = rng.next() < 0.5;
      const sign = rng.next() < 0.5 ? -1 : 1;
      const N = Math.round(E * (1 + (sign * (near ? rng.int(0, 5) : rng.int(18, 45))) / 100));
      const keep = Math.abs(N / E - 1) <= 0.1;
      const v = { ...values, N };
      const L2 = [...lines, given("_current", N), step("_gap", "abs(_current / _eoq - 1) * 100", `${(Math.abs(N / Q - 1) * 100).toFixed(1)}%`)];
      const tail = `\n\n\`_current\` (${N}) is ${keep ? "within" : "more than"} 10% ${keep ? "of" : "away from"} the EOQ (${Q}), so the answer is **${keep ? KEEP : SWITCH}**.`;
      const parts = [
        numPart("eoq", "EOQ", ask, Q, "int"),
        recPart(`Should it keep ordering ${N} at a time?`, keep ? KEEP : SWITCH, NEW_REC_CHOICES["eoq-keep"]),
      ];
      const specs = [{ id: "eoq", kind: "eoq", fmt }, { id: "rec", rec: "eoq-keep" }];
      const prompt = `${scen} It now orders ${N} at a time. It keeps that order size if it is within 10% of the EOQ; otherwise it switches to the EOQ.`;
      return multiQuestion(prompt, parts, specs, explain(intro, L2) + tail, { kind, values: v, fmt });
    }

    if (hard) {
      const cost = invCost(values, Q);
      if (wantMulti) {
        // Current order size N and a savings bar T, with the actual saving well clear of T.
        // The outcome is picked first, then a bar from the list that gives it with room to spare.
        const wantSwitch = rng.next() < 0.5;
        let N, T, save;
        for (let t = 0; t < 80; t++) {
          const sign = rng.next() < 0.5 ? -1 : 1;
          N = Math.max(5, Math.round(Q * (1 + (sign * rng.int(15, 70)) / 100)));
          save = invCost(values, N) - cost;
          const ok = [25, 50, 100, 150, 200, 300, 500, 800].filter(
            (b) => Math.abs(save - b) >= Math.max(10, 0.2 * b) && save >= b === wantSwitch
          );
          T = ok.length ? rng.pick(ok) : 100;
          if (ok.length) break;
        }
        const sw = save >= T;
        const v = { ...values, N, T };
        const L2 = [
          ...lines,
          step("_cost_eoq", "_demand / _eoq * _order_cost + _eoq / 2 * _holding", final(cost, "2dp", "money")),
          given("_current", N),
          given("_min_saving", T),
          step("_cost_now", "_demand / _current * _order_cost + _current / 2 * _holding", mv(invCost(values, N))),
          step("_saving", "_cost_now - _cost_eoq", mv(save)),
        ];
        const tail = `\n\n\`_saving\` (${cash(save)}) is ${sw ? "at least" : "less than"} \`_min_saving\` (${cash(T)}), so the answer is **${sw ? SWITCH : KEEP}**.`;
        const parts = [
          numPart("eoq", "EOQ", ask, Q, "int"),
          numPart(
            "cost",
            "Cost at EOQ",
            `What is the total yearly ordering and holding cost if it orders the EOQ (rounded) each time? Use (demand ÷ EOQ) × order cost + (EOQ ÷ 2) × holding cost.${DP2}`,
            cost,
            "2dp"
          ),
          recPart("Should it switch to the EOQ?", sw ? SWITCH : KEEP, NEW_REC_CHOICES["eoq-switch"]),
        ];
        const specs = [{ id: "eoq", kind: "eoq", fmt: "int" }, { id: "cost", kind: "eoq-cost", fmt: "2dp" }, { id: "rec", rec: "eoq-switch" }];
        const prompt =
          `${scen} It now orders ${N} at a time. It switches to the EOQ (rounded) only if that cuts its total yearly ordering and holding cost by at least ${cash(T)}.`;
        return multiQuestion(prompt, parts, specs, explain(intro, L2) + tail, { kind, values: v, fmt: "int" });
      }
      // Single hard question: the yearly cost at the rounded EOQ.
      exact = cost;
      fmt = "2dp";
      unit = "money";
      ask =
        `First find the EOQ = √(2 × yearly demand × order cost ÷ holding cost), rounded to the nearest whole ${s.unit}. ` +
        `What is the total yearly ordering and holding cost when it orders that amount each time?${DP2}`;
      lines.push(step("_cost_eoq", "_demand / _eoq * _order_cost + _eoq / 2 * _holding", final(cost, fmt, unit)));
      candidates = [(D * S) / Q + Q * H, (D * S) / Q, (Q * H) / 2]; // forgot ÷ 2, ordering only, holding only
    }
  }

  const base = { prompt: `${scen} ${ask}`, explanation: explain(intro, lines), params: { kind, values, fmt } };
  return finish(base, exact, fmt, candidates, rng);
}

// ---------------------------------------------------------------------------------------------
// Hiring: full monthly cost of a hire vs the gross profit it brings in.

const ROLES = [
  { biz: "A café", role: "a barista" },
  { biz: "A bike shop", role: "a second mechanic" },
  { biz: "A print shop", role: "a designer" },
  { biz: "An online plant shop", role: "a marketing assistant" },
  { biz: "A SaaS startup", role: "a salesperson" },
  { biz: "A bakery", role: "an early-morning baker" },
  { biz: "A dog-grooming salon", role: "a groomer" },
];

// Monthly cost of a hire = salary × (1 + overhead%) ÷ 12.
const hireCostOf = (k) => (k.salary * (100 + k.o)) / 1200;

function genHiring(difficulty, rng) {
  checkDifficulty(difficulty);
  const r = rng.pick(ROLES);
  const wantMulti = rng.next() < 0.6;
  if (difficulty === "hard") return genHireRamp(r, wantMulti, rng);
  const kind = difficulty === "easy" ? "hire-cost" : "hire-net";
  let salary, o, R, g, cost, contrib, net, exact, fmt, unit, candidates, ask;

  for (let t = 0; t < 80; t++) {
    if (kind === "hire-cost") {
      salary = 1200 * rng.int(20, 80);
      o = rng.pick([10, 20, 25, 30, 40]);
    } else {
      salary = 500 * rng.int(50, 180);
      o = rng.int(12, 40);
    }
    cost = hireCostOf({ salary, o });
    if (kind === "hire-cost") break;
    g = rng.int(25, 70);
    // Gross profit the hire brings in: 60-160% of the cost, never near 100%.
    const ratio = rng.int(60, 160) / 100;
    R = 100 * Math.max(1, Math.round((cost * ratio * 100) / g / 100));
    contrib = (R * g) / 100;
    net = contrib - cost;
    if (!tieFree(cost) || !tieFree(net) || Math.abs(net) < 0.05 * cost) continue;
    break;
  }
  const values = { salary, o };
  const lines = [given("_salary", mv(salary)), given("_overhead", o), step("_cost", "_salary * (1 + _overhead / 100) / 12", kind === "hire-cost" ? mv(cost) : num(cost))];
  let scen =
    `${r.biz} is thinking of hiring ${r.role} on a salary of ${cash(salary)} a year. Taxes, benefits and other overheads add ${o}% on top of the salary.`;
  let intro = "The full cost of a hire is the salary plus overheads, spread over 12 months.";

  if (kind === "hire-cost") {
    exact = cost;
    fmt = "int";
    unit = "money";
    ask = "What is the full monthly cost of the hire, in dollars?";
    lines[2] = step("_cost", "_salary * (1 + _overhead / 100) / 12", final(cost, fmt, unit));
    candidates = [salary / 12, (salary * (100 + o)) / 100, salary / 12 + o]; // no overhead, yearly cost, added the % as dollars
    if (wantMulti) {
      // Extra monthly gross profit, in $50 steps, 10-40% away from the cost.
      let G;
      for (let t = 0; t < 20; t++) {
        const sign = rng.next() < 0.5 ? -1 : 1;
        G = 50 * Math.round((cost * (1 + (sign * rng.int(10, 40)) / 100)) / 50);
        if (G > 0 && Math.abs(G - cost) >= 0.08 * cost) break;
      }
      const hire = G >= cost;
      const v = { ...values, G };
      const L2 = [...lines, given("_extra_profit", mv(G))];
      const tail = `\n\n\`_extra_profit\` (${cash(G)}) is ${hire ? "at least" : "below"} \`_cost\` (${cash(cost)}), so the answer is **${hire ? HIRE : NO_HIRE}**.`;
      const parts = [
        numPart("cost", "Monthly cost", ask, cost, "int"),
        recPart("Should it hire?", hire ? HIRE : NO_HIRE, NEW_REC_CHOICES.hire),
      ];
      const specs = [{ id: "cost", kind: "hire-cost", fmt: "int" }, { id: "rec", rec: "hire" }];
      const prompt =
        `${scen} The owner expects the hire to bring in ${cash(G)} of extra gross profit a month, and hires only if that is at least the hire's full monthly cost.`;
      return multiQuestion(prompt, parts, specs, explain(intro, L2) + tail, { kind, values: v, fmt });
    }
  } else {
    values.R = R;
    values.g = g;
    scen += ` The extra work should bring in ${cash(R)} of sales a month at a ${g}% gross margin.`;
    lines.push(
      given("_extra_sales", mv(R)),
      given("_margin", g),
      step("_extra_profit", "_extra_sales * _margin / 100", mv(contrib)),
      step("_net", "_extra_profit - _cost", final(net, "2dp", "money"))
    );
    lines[2] = step("_cost", "_salary * (1 + _overhead / 100) / 12", final(cost, "2dp", "money"));
    const costAsk = `What is the full monthly cost of the hire, in dollars?${DP2}`;

    intro = "Compare the gross profit the hire brings in with their full monthly cost; the difference is the net monthly gain.";
    exact = net;
    fmt = "2dp";
    unit = "money";
    ask = `What is the net monthly gain from the hire (extra gross profit minus full monthly cost), in dollars? Use a negative number if it loses money.${DP2}`;
    candidates = [R - cost, contrib - salary / 12, cost - contrib]; // ignored the margin, ignored overheads, sign flipped
    if (wantMulti) {
      const hire = net > 0;
      const tail = `\n\n\`_net\` (${cash(net)}) is ${hire ? "positive" : "negative"}, so the answer is **${hire ? HIRE : NO_HIRE}**.`;
      const parts = [
        numPart("cost", "Monthly cost", costAsk, cost, "2dp"),
        numPart("net", "Net monthly gain", ask, net, "2dp"),
        recPart("Should it hire?", hire ? HIRE : NO_HIRE, NEW_REC_CHOICES.hire),
      ];
      const specs = [{ id: "cost", kind: "hire-cost", fmt: "2dp" }, { id: "net", kind: "hire-net", fmt: "2dp" }, { id: "rec", rec: "hire" }];
      const prompt = `${scen} The owner hires only if the net monthly gain is positive.`;
      return multiQuestion(prompt, parts, specs, explain(intro, lines) + tail, { kind, values, fmt });
    }
  }

  const base = { prompt: `${scen} ${ask}`, explanation: explain(intro, lines), params: { kind, values, fmt } };
  return finish(base, exact, fmt, candidates, rng);
}

// Hard: the hire trains for the first 1-3 months (paid in full, no extra sales), and there is an
// up-front recruiting cost. Find the month the running total of net gain first reaches zero.
// Whole-dollar monthly cost and gross profit, so every running total is exact.
function genHireRamp(r, wantMulti, rng) {
  const kind = "hire-ramp";
  let salary, o, R, g, F, tr, cost, contrib, net, x;
  for (let t = 0; t < 80; t++) {
    salary = 1200 * rng.int(25, 80);
    o = rng.int(12, 40);
    g = rng.int(30, 75);
    tr = rng.int(1, 3);
    cost = hireCostOf({ salary, o }); // whole dollars: salary is a multiple of 1200
    const ratio = rng.int(130, 220) / 100;
    R = 100 * Math.max(1, Math.round((cost * ratio * 100) / g / 100));
    contrib = (R * g) / 100;
    net = contrib - cost;
    F = 100 * rng.int(10, 120);
    x = (F + tr * contrib) / net;
    const f = x - Math.floor(x);
    if (net > 0 && x <= 36 && f >= 0.03 && f <= 0.97) break;
  }
  const toRecover = F + tr * cost;
  const months = tr + Math.ceil(toRecover / net);
  const values = { salary, o, R, g, F, tr };
  const trText = tr === 1 ? "the first month" : `the first ${tr} months`;
  const scen =
    `${r.biz} is thinking of hiring ${r.role} on a salary of ${cash(salary)} a year. Taxes, benefits and other overheads add ${o}% on top of the salary. ` +
    `Recruiting costs ${cash(F)} up front, and for ${trText} the new hire is training: paid in full, but bringing in no extra sales. ` +
    `After that, the extra work should bring in ${cash(R)} of sales a month at ${an(g)} ${g}% gross margin.`;
  const ask =
    "Counting from the first month, after how many whole months does the running total (extra gross profit, minus the hire's full monthly cost, minus the up-front cost) first reach zero or more?";
  const intro =
    "During training the hire costs money and earns nothing, so the up-front cost and the training months' pay must both be won back from the net monthly gain after training.";
  const lines = [
    given("_salary", mv(salary)),
    given("_overhead", o),
    given("_upfront", mv(F)),
    given("_training", tr),
    given("_extra_sales", mv(R)),
    given("_margin", g),
    step("_cost", "_salary * (1 + _overhead / 100) / 12", final(cost, "int", "money")),
    step("_extra_profit", "_extra_sales * _margin / 100", mv(contrib)),
    step("_net", "_extra_profit - _cost", mv(net)),
    step("_to_recover", "_upfront + _training * _cost", mv(toRecover)),
    step("_payback", "_training + ceil(_to_recover / _net)", final(months, "int", "months")),
  ];
  if (wantMulti) {
    // A whole-month limit at least 0.3 months away from the exact crossing point.
    let T;
    for (let t = 0; t < 20; t++) {
      T = Math.max(1, Math.round(x) + rng.pick([-3, -2, -1, 1, 2, 3]));
      if (Math.abs(x - T) >= 0.3) break;
    }
    if (Math.abs(x - T) < 0.3) T += 2;
    const hire = x <= T;
    const v = { ...values, T };
    const L2 = [...lines, given("_max_months", T)];
    const tail = `\n\n\`_payback\` (${months} months) is ${hire ? "within" : "over"} \`_max_months\` (${T}), so the answer is **${hire ? HIRE : NO_HIRE}**.`;
    const parts = [
      numPart("cost", "Monthly cost", "What is the full monthly cost of the hire, in dollars?", cost, "int"),
      numPart("months", "Payback", ask, months, "int"),
      recPart("Should it hire?", hire ? HIRE : NO_HIRE, NEW_REC_CHOICES.hire),
    ];
    const specs = [{ id: "cost", kind: "hire-cost", fmt: "int" }, { id: "months", kind, fmt: "int" }, { id: "rec", rec: "hire" }];
    const prompt = `${scen} The owner hires only if that point is reached within ${T} months.`;
    return multiQuestion(prompt, parts, specs, explain(intro, L2) + tail, { kind, values: v, fmt: "int" });
  }
  const candidates = [
    Math.ceil(F / net), // left out the training months
    tr + Math.ceil(F / net), // forgot the hire is paid while training
    months - 1, // rounded down
  ];
  const base = { prompt: `${scen} ${ask}`, explanation: explain(intro, lines), params: { kind, values, fmt: "int" } };
  return finish(base, months, "int", candidates, rng);
}

// Given values for the calculator: the explanation's given rows (`- \`_price = 4.50\``, no "→"),
// which are exactly the numbers stated in the prompt, under the same labels. Read after the question
// is built, so it never touches the rng. Max 8, unique ignoring case; omitted when there are none.
const GIVEN_ROW = /^- `(_[A-Za-z0-9_]{1,23}) = (-?\d+(?:\.\d+)?)`$/gm;
function withGiven(q) {
  const out = [];
  const seen = new Set();
  for (const m of String(q.explanation || "").matchAll(GIVEN_ROW)) {
    const key = m[1].toLowerCase();
    const value = Number(m[2]);
    if (seen.has(key) || !Number.isFinite(value) || out.length >= 8) continue;
    seen.add(key);
    out.push({ label: m[1], value });
  }
  return out.length ? { ...q, given: out } : q;
}

function generateRaw(subtopic, difficulty, rng) {
  if (subtopic === "break-even") return genBreakEven(difficulty, rng);
  if (subtopic === "unit-economics") return genUnitEconomics(difficulty, rng);
  if (subtopic === "investment") return genInvestment(difficulty, rng);
  if (subtopic === "pricing-decision") return genPricing(difficulty, rng);
  if (subtopic === "inventory") return genInventory(difficulty, rng);
  if (subtopic === "hiring") return genHiring(difficulty, rng);
  throw new Error(`Unknown subtopic: ${subtopic}`);
}

// ---------------------------------------------------------------------------------------------
// Guided-mode hints. Built after the question is finished, from its explanation rows and params,
// so they never touch the rng and never change anything else on the question. Hints show each
// formula with this question's given numbers filled in, but never a computed result, and a
// Recommendation hint says what to compare, never which choice wins.

const HINT_STEP_ROW = /^- `(_[A-Za-z0-9_]{1,23}) = ([^`]+)` → /;
const HINT_GIVEN_ROW = /^- `(_[A-Za-z0-9_]{1,23}) = (-?\d+(?:\.\d+)?)`$/;
const LABEL_TOKEN = /_[A-Za-z0-9_]+/g;

// Given values (label -> text as shown) and calculation steps (label -> formula), in order.
function readRows(explanation) {
  const given = new Map();
  const steps = new Map();
  for (const line of String(explanation || "").split("\n")) {
    let m = HINT_GIVEN_ROW.exec(line);
    if (m) {
      if (!given.has(m[1])) given.set(m[1], m[2]);
      continue;
    }
    m = HINT_STEP_ROW.exec(line);
    if (m && !steps.has(m[1])) steps.set(m[1], m[2]);
  }
  return { given, steps };
}

// Steps needed to compute `label`, in explanation order, leaving out those in `done`.
function stepsFor(label, rows, done) {
  const need = new Set();
  (function walk(l) {
    if (need.has(l) || done.has(l) || !rows.steps.has(l)) return;
    need.add(l);
    for (const t of rows.steps.get(l).match(LABEL_TOKEN) || []) walk(t);
  })(label);
  return [...rows.steps.keys()].filter((l) => need.has(l));
}

// "Work out `_margin = _price - _unit_cost`, here `4.50 - 1.20`." (no result shown)
function stepSentence(label, rows) {
  const expr = rows.steps.get(label);
  const filled = expr.replace(LABEL_TOKEN, (t) => (rows.given.has(t) ? rows.given.get(t) : t));
  let s = `Work out \`${label} = ${expr}\`${filled !== expr ? `, here \`${filled}\`` : ""}.`;
  if (expr.includes("ceil(")) s += " Round up to a whole number.";
  else if (expr.includes("round(")) s += " Round to the nearest whole number.";
  return s;
}

// Up to `k` hints from the step sentences: the last step stays on its own.
function groupSteps(sentences, k) {
  if (sentences.length <= k) return sentences.slice();
  const head = sentences.slice(0, -1);
  const out = [];
  const size = Math.ceil(head.length / (k - 1));
  for (let i = 0; i < head.length; i += size) out.push(head.slice(i, i + size).join(" "));
  return [...out, sentences[sentences.length - 1]];
}

// The calculator row each multi-part answer ends on.
function partTarget(id, rows) {
  const map = {
    units: "_units", ltv: "_ltv", ratio: "_ratio", "max-cac": "_max_cac", roi: "_roi", payback: "_payback",
    npv: "_npv", calc: "_diff", rop: "_rop", ordering: "_ordering", holding: "_holding_total", eoq: "_eoq",
    net: "_net", months: "_payback",
  };
  if (id === "revenue") return rows.steps.has("_revenue") ? "_revenue" : "_be_revenue";
  if (id === "cost") return rows.steps.has("_cost_eoq") ? "_cost_eoq" : "_cost";
  return map[id];
}

const money = (s) => (s === undefined ? "" : `$${s}`);

// What a Recommendation compares, by params.parts[].rec. `ans(id)` names an earlier part's answer.
function recSentence(rec, q, rows, ans) {
  const g = (l) => rows.given.get(l);
  const kind = q.params.kind;
  switch (rec) {
    case "demand-units":
      return `Compare \`_demand\` (${g("_demand")}) with ${ans("units")}: demand is enough only if it is at least that many.`;
    case "demand-revenue":
      return `Compare \`_expected\` (${money(g("_expected"))}) with ${ans("revenue")}: sales are enough only if they are at least that much.`;
    case "health":
      return `Compare ${ans("ratio")} with \`_healthy_min\` (${g("_healthy_min")}): the rule asks for a ratio of at least ${g("_healthy_min")}:1.`;
    case "invest-npv":
      return `Look at the sign of ${ans("npv")}: the owner invests only if it is above zero.`;
    case "invest-roi":
      return `Compare ${ans("roi")} with \`_hurdle\` (${g("_hurdle")}%): the owner needs the ROI to be at least that.`;
    case "invest-payback":
      return `Compare ${ans("payback")} with \`_max_years\` (${g("_max_years")}): the cost must be earned back in at most that many years.`;
    case "pricing": {
      const [a, b] = (rows.steps.get("_diff") || "").match(LABEL_TOKEN) || [];
      const isCost = COST_KINDS.has(kind);
      return isCost
        ? `Revenue is the same either way, so compare the totals \`${a}\` and \`${b}\`: the lower cost gives the higher profit. If the two totals are equal, the options tie.`
        : `Fixed costs cancel out, so compare \`${a}\` and \`${b}\`: the higher contribution is the better option. If the two totals are equal, the options tie.`;
    }
    case "reorder-now":
      return `Compare \`_on_hand\` (${g("_on_hand")}) with ${ans("rop")}: it orders as soon as stock is at or below that level.`;
    case "batch-size":
      return `Compare ${ans("holding")} with ${ans("ordering")}, then apply the rule in the scenario: the direction depends on which of the two is higher.`;
    case "eoq-keep":
      return `Compare \`_gap\` with the 10% line in the rule: is \`_current\` (${g("_current")}) within 10% of the EOQ?`;
    case "eoq-switch":
      return `Compare \`_saving\` with \`_min_saving\` (${money(g("_min_saving"))}): it switches only if the saving is at least that.`;
    case "hire":
      if (kind === "hire-cost") {
        return `Compare \`_extra_profit\` (${money(g("_extra_profit"))}) with ${ans("cost")}: the extra profit must be at least the full monthly cost.`;
      }
      if (kind === "hire-net") return `Look at the sign of ${ans("net")}: the owner needs a gain above zero.`;
      if (kind === "hire-ramp") return `Compare ${ans("months")} with \`_max_months\` (${g("_max_months")}): the running total must reach zero within that many months.`;
      return `Compare ${ans("months")} with \`_max_months\` (${g("_max_months")}): the up-front cost must be paid back within that many months.`;
    default:
      return "";
  }
}

function withHints(q) {
  const p = q && q.params;
  if (!p) return q;
  const rows = readRows(q.explanation);
  const intro = String(q.explanation || "").split("\n\n")[0].trim();

  if (q.answerType !== "multi") {
    const sentences = [...rows.steps.keys()].map((l) => stepSentence(l, rows));
    let compare = "";
    if (p.mode === "which") {
      const isCost = COST_KINDS.has(p.kind);
      const [a, b] = [...rows.steps.keys()].slice(-2);
      compare = isCost
        ? `Revenue is the same either way, so compare \`${a}\` and \`${b}\`: the lower total cost gives the higher profit. Equal totals mean neither option wins.`
        : `Fixed costs cancel out, so compare \`${a}\` and \`${b}\`: the higher contribution gives the higher profit. Equal totals mean neither option wins.`;
    }
    const grouped = groupSteps(sentences, compare ? 2 : 3);
    if (q.answerType === "number" && q.tolerance > 0 && grouped.length) grouped[grouped.length - 1] += " Round the result to 2 decimal places.";
    const hints = [intro, ...grouped, ...(compare ? [compare] : [])].filter(Boolean);
    return hints.length ? { ...q, hints } : q;
  }

  // Multi-part: the shared idea as a question hint, then each part's own formulas or comparison.
  const done = new Set();
  const labelOf = {};
  const parts = q.parts.map((part) => {
    const ans = (id) => (labelOf[id] ? `your *${labelOf[id].label}* answer (\`${labelOf[id].row}\`)` : "the value above");
    // "`_units` is your *Break-even units* answer." for earlier answers these steps build on.
    const notes = (ls) =>
      Object.values(labelOf)
        .filter((x) => ls.some((l) => (rows.steps.get(l).match(LABEL_TOKEN) || []).includes(x.row)))
        .map((x) => `\`${x.row}\` is your *${x.label}* answer.`);
    let hint;
    if (part.answerType === "choice") {
      const spec = (p.parts || []).find((s) => s.id === part.id) || {};
      const ls = [...rows.steps.keys()].filter((l) => !done.has(l));
      hint = [...ls.map((l) => stepSentence(l, rows)), ...notes(ls), recSentence(spec.rec, q, rows, ans)].filter(Boolean).join(" ");
    } else {
      const target = partTarget(part.id, rows);
      const ls = target ? stepsFor(target, rows, done) : [];
      hint = [...ls.map((l) => stepSentence(l, rows)), ...notes(ls)].join(" ");
      if (part.tolerance > 0) hint += " Round to 2 decimal places.";
      ls.forEach((l) => done.add(l));
      if (target) {
        done.add(target);
        labelOf[part.id] = { label: part.label, row: target };
      }
    }
    return hint ? { ...part, hint } : part;
  });
  return { ...q, ...(intro ? { hints: [intro] } : {}), parts };
}

// ---------------------------------------------------------------------------------------------
// Expert: multi-step cases that combine two ideas, work backwards from a target, or need setting up.
// A separate branch: easy/medium/hard never reach this code, so their questions are unchanged.
// Each template draws all of its rng values first, then builds text. Given values and hints are
// written out explicitly (no rng); hints show formulas with this question's numbers, never a result.
// params.x names the template; verify() rechecks it with verifyExpert (substitution, direct
// simulation of both options, or a different formula arrangement).

const SAME_LIMIT = 0.01; // distance (in cents) from a half cent below which a 2-decimal answer is ill-posed
const halfCent = (v) => Math.abs((Math.abs(v * 100) % 1) - 0.5) < SAME_LIMIT;
// A whole-number result computed with ceil() must sit clearly away from an integer, so the
// calculator's binary error can't tip it.
const ceilSafe = (v) => {
  const f = v - Math.floor(v);
  return f >= 0.02 && f <= 0.98;
};
// "a 5%" / "an 8%": the article for a number read aloud.
const an = (n) => (/^(8|11|18)(\D|$)/.test(String(n)) ? "an" : "a");
const xRow = (pairs) => pairs.map(([l, v]) => given(l, v));
const xGiven = (pairs) => pairs.map(([label, v]) => ({ label, value: Number(v) }));
const xPart = (id, label, ask, answer, tolerance, hint) => ({ id, label, ask, answerType: "number", answer, tolerance, hint });
const xChoice = (id, label, ask, answer, choices, hint) => ({ id, label, ask, answerType: "choice", answer, choices: choices.slice(), hint });
const r2part = (id, label, ask, exact, hint) => xPart(id, label, ask, round2(exact), 0.005, hint);

const MIXES = [
  { biz: "A café", a: ["coffee", "coffees"], b: ["sandwich", "sandwiches"], pa: [3, 6], pb: [6, 10] },
  { biz: "A neighborhood bakery", a: ["loaf", "loaves"], b: ["celebration cake", "celebration cakes"], pa: [5, 9], pb: [20, 35] },
  { biz: "A print shop", a: ["poster", "posters"], b: ["pack of business cards", "packs of business cards"], pa: [12, 30], pb: [25, 45] },
  { biz: "A self-service car wash", a: ["basic wash", "basic washes"], b: ["full valet", "full valets"], pa: [10, 15], pb: [40, 70] },
  { biz: "A smoothie bar", a: ["smoothie", "smoothies"], b: ["juice shot", "juice shots"], pa: [5, 9], pb: [3, 5] },
];
const MIX_RATIOS = [[2, 1], [3, 1], [3, 2], [4, 1], [1, 1], [5, 2]];
const SUBSCRIPTION = [...SAAS, "A coffee-bean subscription service", "A meal-kit startup"];
const CHANNELS = [["Paid ads", "Referrals"], ["Social media ads", "Trade shows"], ["Search ads", "Partner deals"]];
const BOTH = "Both";
const NEITHER = "Neither";
const CHANNEL_RATIOS = [1.5, 1.8, 2, 2.2, 2.5, 2.7, 3.4, 3.7, 4, 4.5, 5, 6];
const OPT_A = "Project A";
const OPT_B = "Project B";
const KEEP_PRICE = "Keep the price";
const ACCEPT = "Accept";
const REJECT = "Reject";
const ORDER_EOQ = "Order the EOQ";
const TAKE_DISC = "Take the discount";
const CONTRACT = "Use a contractor";

// Break-even / expert 0: work backwards to the lowest price that hits a profit target, then the
// break-even quantity at that price, then check it against what customers will pay.
function xBePrice(rng) {
  const s = rng.pick(SHOPS);
  const Cc = priceC(rng, [s.price[0] * 0.3, s.price[0] * 0.6], 5);
  const D = rng.int(s.vol[0], s.vol[1]);
  const T = rng.int(4, 40) * 50;
  const F = rng.int(Math.ceil((s.price[0] * D * 0.15) / 50), Math.ceil((s.price[1] * D * 0.35) / 50)) * 50;
  const gap = rng.int(5, 60) * (rng.next() < 0.5 ? 1 : -1);

  const needC = Cc * D + 100 * (F + T);
  const Pc = ceilDiv(needC, D);
  const be = ceilDiv(100 * F, Pc - Cc);
  const maxC = Pc + gap;
  const ok = maxC >= Pc;
  const P = Pc / 100;
  const prompt =
    `${s.biz} sells ${s.sells}. Each ${s.unit} costs ${cash(Cc / 100)} in variable costs, and fixed costs are ${cash(F)} a month. ` +
    `It expects to sell ${D} ${s.units} a month and wants a monthly profit of ${cash(T)} after fixed costs. ` +
    `Market research says customers will pay at most ${cash(maxC / 100)} per ${s.unit}.`;
  const lines = [
    ...xRow([["_unit_cost", mv(Cc / 100)], ["_fixed", F], ["_target", T], ["_demand", D], ["_max_price", mv(maxC / 100)]]),
    step("_price", "ceil((_unit_cost + (_fixed + _target) / _demand) * 100) / 100", `**${cash(P)}**`),
    step("_be_units", "ceil(_fixed / (_price - _unit_cost))", `**${be} ${s.units}**`),
  ];
  const explanation =
    explain("Work backwards: each unit must cover its own variable cost plus an equal share of fixed costs and the target profit.", lines) +
    `\n\nAt ${cash(P)} the margin is ${cash(P - Cc / 100)}, so break-even needs ${be} ${s.units}.` +
    `\n\n\`_price\` (${cash(P)}) is ${ok ? "within" : "above"} \`_max_price\` (${cash(maxC / 100)}), so the answer is **${ok ? YES : NO}**.`;
  return {
    prompt,
    answerType: "multi",
    parts: [
      xPart("price", "Minimum price", `What is the lowest price per ${s.unit} that reaches the target profit at ${D} ${s.units}? Round up to the next cent.`, P, 0,
        `Spread \`_fixed + _target\` (${F} + ${T}) over \`_demand\` (${D}) ${s.units}, then add \`_unit_cost\` (${mv(Cc / 100)}). Round **up** to the next cent, or the target is missed.`),
      xPart("units", "Break-even units", `At that price, how many ${s.units} a month does it need to break even (no profit target)? Round up to whole ${s.units}.`, be, 0,
        "`_be_units = ceil(_fixed / (_price - _unit_cost))`: use your *Minimum price* answer as `_price`, and leave the target profit out."),
      xChoice("rec", "Recommendation", "Can it reach the target at a price customers will pay?", ok ? YES : NO, REC_CHOICES.demand,
        `Compare your *Minimum price* answer with \`_max_price\` (${mv(maxC / 100)}): the plan works only if the price needed is not above it.`),
    ],
    explanation,
    params: { x: "be-price", Cc, D, T, F, maxC },
    given: xGiven([["_unit_cost", Cc / 100], ["_fixed", F], ["_target", T], ["_demand", D], ["_max_price", maxC / 100]]),
    hints: [
      "Work backwards from the target: at the expected sales, revenue must cover variable costs, fixed costs and the target profit.",
      `Price per ${s.unit} = variable cost + (fixed costs + target profit) ÷ ${s.units} sold.`,
    ],
  };
}

// Break-even / expert 1: margin of safety and operating leverage, then use leverage to predict profit.
function xBeLeverage(rng) {
  const s = rng.pick(SHOPS);
  const Pc = priceC(rng, s.price, 5);
  const Cc = priceC(rng, [(Pc / 100) * 0.3, (Pc / 100) * 0.6], 5);
  const Q = rng.int(s.vol[0], s.vol[1]);
  const share = rng.int(40, 85);
  const g = rng.pick([5, 10, 15, 20]);

  const cm = (Q * (Pc - Cc)) / 100;
  const F = Math.round((cm * share) / 100 / 10) * 10;
  const profit = cm - F;
  const mos = (profit / cm) * 100;
  const dol = cm / profit;
  const rise = dol * g;
  const prompt =
    `${s.biz} sells ${Q} ${s.units} a month at ${cash(Pc / 100)} each. Each ${s.unit} costs ${cash(Cc / 100)} in variable costs, ` +
    `and fixed costs are ${cash(F)} a month. Prices and costs per ${s.unit} stay the same.`;
  const lines = [
    ...xRow([["_sales", Q], ["_price", mv(Pc / 100)], ["_unit_cost", mv(Cc / 100)], ["_fixed", F], ["_growth", g]]),
    step("_contribution", "_sales * (_price - _unit_cost)", mv(cm)),
    step("_profit", "_contribution - _fixed", mv(profit)),
    step("_mos", "_profit / _contribution * 100", final(mos, "2dp", "pct")),
    step("_dol", "_contribution / _profit", final(dol, "2dp")),
    step("_rise", "_dol * _growth", final(rise, "2dp", "pct")),
  ];
  const explanation =
    explain("Margin of safety is how far sales can fall before profit hits zero. Operating leverage (contribution ÷ profit) says how strongly profit reacts to a change in sales.", lines) +
    `\n\nCheck the last part directly: at ${g}% more sales, contribution rises by ${g}% of ${cash(cm)}, and fixed costs stay put.`;
  return {
    prompt,
    answerType: "multi",
    parts: [
      r2part("mos", "Margin of safety", "By what percent could sales fall before it makes a loss (the margin of safety)? Answer as a number without the % sign. Round to 2 decimal places.", mos,
        "Break-even is where contribution equals fixed costs, so the share of sales you can lose is profit ÷ contribution. Round to 2 decimal places."),
      r2part("dol", "Operating leverage", "What is its degree of operating leverage (contribution ÷ profit)? Round to 2 decimal places.", dol,
        "Work out `_contribution = _sales * (_price - _unit_cost)` and `_profit = _contribution - _fixed`, then divide. Round to 2 decimal places."),
      r2part("rise", "Profit change", `If sales rise by ${g}%, by what percent does profit rise? Use the unrounded leverage. Answer without the % sign. Round to 2 decimal places.`, rise,
        `Profit rises by leverage × the sales change: multiply \`_dol\` by \`_growth\` (${g}). Keep \`_dol\` unrounded.`),
    ],
    explanation,
    params: { x: "be-leverage", Q, Pc, Cc, F, g },
    given: xGiven([["_sales", Q], ["_price", Pc / 100], ["_unit_cost", Cc / 100], ["_fixed", F], ["_growth", g]]),
    hints: [
      `Start with the contribution: ${Q} × (${mv(Pc / 100)} - ${mv(Cc / 100)}). Profit is contribution minus fixed costs (${F}).`,
      "Every extra sale adds its margin while fixed costs stay the same, so profit changes faster than sales. That ratio is the operating leverage.",
    ],
  };
}

// Break-even / expert 2: two products sold in a fixed mix.
function xBeMix(rng) {
  const m = rng.pick(MIXES);
  const [ra, rb] = rng.pick(MIX_RATIOS);
  const Pa = priceC(rng, m.pa, 10);
  const Pb = priceC(rng, m.pb, 10);
  const Ca = priceC(rng, [(Pa / 100) * 0.3, (Pa / 100) * 0.6], 5);
  const Cb = priceC(rng, [(Pb / 100) * 0.3, (Pb / 100) * 0.6], 5);
  const F = rng.int(30, 160) * 50;

  const bundle = ra * (Pa - Ca) + rb * (Pb - Cb); // cents per mix set
  const n = ceilDiv(100 * F, bundle);
  const wcm = bundle / (ra + rb) / 100;
  const setText = `${ra} ${ra === 1 ? m.a[0] : m.a[1]} for every ${rb} ${rb === 1 ? m.b[0] : m.b[1]}`;
  const prompt =
    `${m.biz} sells ${m.a[1]} at ${cash(Pa / 100)} (variable cost ${cash(Ca / 100)}) and ${m.b[1]} at ${cash(Pb / 100)} (variable cost ${cash(Cb / 100)}). ` +
    `Sales always come in a fixed mix of ${setText}. Fixed costs are ${cash(F)} a month. ` +
    `At break-even, round up to whole mix sets of ${ra + rb} items.`;
  const lines = [
    ...xRow([["_price_a", mv(Pa / 100)], ["_cost_a", mv(Ca / 100)], ["_price_b", mv(Pb / 100)], ["_cost_b", mv(Cb / 100)], ["_mix_a", ra], ["_mix_b", rb], ["_fixed", F]]),
    step("_set_margin", "_mix_a * (_price_a - _cost_a) + _mix_b * (_price_b - _cost_b)", mv(bundle / 100)),
    step("_avg_margin", "_set_margin / (_mix_a + _mix_b)", final(wcm, "2dp", "money")),
    step("_sets", "ceil(_fixed / _set_margin)", String(n)),
    step("_units_a", "_sets * _mix_a", `**${ra * n} ${m.a[1]}**`),
    step("_units_b", "_sets * _mix_b", `**${rb * n} ${m.b[1]}**`),
  ];
  return {
    prompt,
    answerType: "multi",
    parts: [
      r2part("avg", "Average margin", "What is the weighted average contribution margin per item sold, in dollars? Round to 2 decimal places.", wcm,
        `Add up the margin of one mix set (${ra} × the first margin + ${rb} × the second), then share it over the ${ra + rb} items in the set.`),
      xPart("units-a", `Break-even ${m.a[1]}`, `How many ${m.a[1]} a month at break-even?`, ra * n, 0,
        "Find the number of whole mix sets that covers the fixed costs: `ceil(_fixed / _set_margin)`. Then multiply by the first product's share of the set."),
      xPart("units-b", `Break-even ${m.b[1]}`, `How many ${m.b[1]} a month at break-even?`, rb * n, 0,
        `Use the same number of mix sets, times ${rb}.`),
    ],
    explanation: explain("Treat one mix set as a single product: its margin is the sum of its items' margins.", lines),
    params: { x: "be-mix", Pa, Ca, Pb, Cb, ra, rb, F },
    given: xGiven([["_price_a", Pa / 100], ["_cost_a", Ca / 100], ["_price_b", Pb / 100], ["_cost_b", Cb / 100], ["_mix_a", ra], ["_mix_b", rb], ["_fixed", F]]),
    hints: [
      `A mix set is ${setText}. Work out the contribution margin of one whole set.`,
      "Fixed costs ÷ set margin gives the number of sets to sell (round up). Each product's units are that number times its share of the set.",
    ],
  };
}

// Unit economics / expert 0: the highest churn the business can afford, CAC payback, and a check.
function xUeChurn(rng) {
  const biz = rng.pick(SAAS);
  const feeC = rng.int(2, 15) * 1000 - 1;
  const g = rng.int(55, 90);
  const t = rng.pick([3, 4, 5]);
  const c0 = rng.int(20, 90) / 10;
  const cur = rng.int(10, 120) / 10;

  const gp = (feeC * g) / 10000; // monthly gross profit per customer
  const CAC = Math.round((100 * gp) / (t * c0));
  const maxChurn = (100 * gp) / (CAC * t);
  const months = Math.ceil(CAC / gp);
  const healthy = cur <= maxChurn;
  const fee = feeC / 100;
  const prompt =
    `${biz} charges ${cash(fee)} per customer per month at ${an(g)} ${g}% gross margin, and spends ${cash(CAC)} to acquire each customer. ` +
    `Its investors want an LTV:CAC ratio of at least ${t}:1, with LTV = monthly gross profit ÷ monthly churn. Its current monthly churn is ${cur}%.`;
  const lines = [
    ...xRow([["_fee", mv(fee)], ["_margin", g], ["_cac", CAC], ["_target", t], ["_churn", cur]]),
    step("_gross_profit", "_fee * _margin / 100", num(gp)),
    step("_max_churn", "_gross_profit / (_cac * _target) * 100", final(maxChurn, "2dp", "pct")),
    step("_payback", "ceil(_cac / _gross_profit)", `**${months} months**`),
  ];
  const explanation =
    explain("Work backwards from the ratio: LTV ≥ target × CAC, and LTV = gross profit ÷ churn, so churn ≤ gross profit ÷ (target × CAC).", lines) +
    `\n\n\`_churn\` (${cur}%) is ${healthy ? "at or below" : "above"} \`_max_churn\`, so the answer is **${healthy ? HEALTHY : UNHEALTHY}**.`;
  return {
    prompt,
    answerType: "multi",
    parts: [
      r2part("churn", "Highest churn", `What is the highest monthly churn that still gives LTV:CAC of at least ${t}:1? Answer as a number without the % sign. Round to 2 decimal places.`, maxChurn,
        "Set LTV equal to target × CAC and solve for churn: churn = gross profit ÷ (target × CAC). Multiply by 100 for a percent. Round to 2 decimal places."),
      xPart("payback", "CAC payback", "How many months of gross profit does it take to earn back the CAC? Round up to whole months.", months, 0,
        "Divide `_cac` by the monthly gross profit per customer and round **up**."),
      xChoice("rec", "Recommendation", "At its current churn, are its unit economics healthy (LTV:CAC at least the target)?", healthy ? HEALTHY : UNHEALTHY, REC_CHOICES.health,
        `Compare \`_churn\` (${cur}) with your *Highest churn* answer: lower churn means a longer lifetime and a higher LTV.`),
    ],
    explanation,
    params: { x: "ue-churn", feeC, g, t, CAC, cur },
    given: xGiven([["_fee", fee], ["_margin", g], ["_cac", CAC], ["_target", t], ["_churn", cur]]),
    hints: [
      `Monthly gross profit per customer = \`_fee * _margin / 100\`, here \`${mv(fee)} * ${g} / 100\`.`,
      `LTV = gross profit ÷ (churn ÷ 100). Higher churn means lower LTV, so there is a highest churn that keeps LTV ≥ ${t} × CAC.`,
    ],
  };
}

// Unit economics / expert 1: blended CAC across two channels, and which channel fails the rule.
function xUeBlend(rng) {
  const biz = rng.pick(SUBSCRIPTION);
  const [chA, chB] = rng.pick(CHANNELS);
  const feeC = rng.int(2, 12) * 1000 - 1;
  const g = rng.int(55, 90);
  const c = rng.int(20, 80) / 10;
  const rA = rng.pick(CHANNEL_RATIOS);
  const rB = rng.pick(CHANNEL_RATIOS);
  const nA = rng.int(40, 400);
  const nB = rng.int(20, 200);

  const ltv = (feeC * g) / (100 * c);
  const SA = Math.round((nA * ltv) / rA / 10) * 10;
  const SB = Math.round((nB * ltv) / rB / 10) * 10;
  const cac = (SA + SB) / (nA + nB);
  const ratio = ltv / cac;
  const failA = nA * ltv < HEALTHY_MIN * SA;
  const failB = nB * ltv < HEALTHY_MIN * SB;
  const which = failA && failB ? BOTH : failA ? chA : failB ? chB : NEITHER;
  const fee = feeC / 100;
  const prompt =
    `${biz} charges ${cash(fee)} a month at ${an(g)} ${g}% gross margin, and ${c}% of customers cancel each month (LTV = monthly gross profit ÷ churn). ` +
    `Last month it spent ${cash(SA)} on ${chA.toLowerCase()} and won ${nA} customers, and ${cash(SB)} on ${chB.toLowerCase()} and won ${nB} customers. ` +
    `A channel is healthy if its own LTV:CAC is at least ${HEALTHY_MIN}:1.`;
  const lines = [
    ...xRow([["_fee", mv(fee)], ["_margin", g], ["_churn", c], ["_spend_a", SA], ["_new_a", nA], ["_spend_b", SB], ["_new_b", nB]]),
    step("_ltv", "_fee * _margin / 100 / (_churn / 100)", num(ltv)),
    step("_cac", "(_spend_a + _spend_b) / (_new_a + _new_b)", final(cac, "2dp", "money")),
    step("_ratio", "_ltv / _cac", final(ratio, "2dp")),
    step("_ratio_a", "_ltv / (_spend_a / _new_a)", num(nA * ltv / SA)),
    step("_ratio_b", "_ltv / (_spend_b / _new_b)", num(nB * ltv / SB)),
  ];
  const explanation =
    explain("Blended CAC is total spend ÷ total new customers. Each channel also has its own CAC, which the blend can hide.", lines) +
    `\n\nBelow ${HEALTHY_MIN}: ${[failA ? chA : "", failB ? chB : ""].filter(Boolean).join(" and ") || "none"}, so the answer is **${which}**.`;
  return {
    prompt,
    answerType: "multi",
    parts: [
      r2part("cac", "Blended CAC", "What is the blended CAC across both channels, in dollars? Round to 2 decimal places.", cac,
        "Add the two spends, and divide by the total number of new customers. Round to 2 decimal places."),
      r2part("ratio", "Blended LTV:CAC", "What is the blended LTV:CAC ratio? If the ratio is x:1, answer with x. Round to 2 decimal places.", ratio,
        `Work out \`_ltv = _fee * _margin / 100 / (_churn / 100)\`, here \`${mv(fee)} * ${g} / 100 / (${c} / 100)\`, then divide by the unrounded blended CAC.`),
      xChoice("channel", "Weak channel", `Which channel on its own falls below ${HEALTHY_MIN}:1?`, which, [chA, chB, BOTH, NEITHER],
        "Work out each channel's own CAC (its spend ÷ its customers) and its own LTV:CAC. Compare each with the rule."),
    ],
    explanation,
    params: { x: "ue-blend", feeC, g, c, SA, nA, SB, nB, chA, chB },
    given: xGiven([["_fee", fee], ["_margin", g], ["_churn", c], ["_spend_a", SA], ["_new_a", nA], ["_spend_b", SB], ["_new_b", nB]]),
    hints: [
      "LTV is the same for every customer, whichever channel brought them in. Only the CAC differs.",
      "A blended average can look fine while one channel loses money. Check each channel separately too.",
    ],
  };
}

// Investment / expert 0: work backwards to the yearly inflow that makes NPV zero, then test an estimate.
function xInvAnnuity(rng) {
  const p = rng.pick(PROJECTS);
  const C = rng.int(200, 1500) * 100;
  const n = rng.int(3, 8);
  const r = rng.int(8, 24) / 2;
  let e;
  do e = rng.int(-25, 25); while (Math.abs(e) < 3);

  const af = (1 - Math.pow(1 + r / 100, -n)) / (r / 100);
  const A = C / af;
  const E = Math.round((A * (100 + e)) / 100);
  const npv = E * af - C;
  const go = npv > 0;
  const prompt =
    `${p.biz} is considering ${p.asset}, which costs ${cash(C)} today and will last ${years(n)}, with no resale value. ` +
    `It uses ${an(r)} ${r}% discount rate, and cash comes in as an equal amount at the end of each year. The owner's own estimate is ${cash(E)} a year. ` +
    `The owner invests only if the NPV is positive.`;
  const lines = [
    ...xRow([["_cost", C], ["_years", n], ["_rate", r], ["_estimate", E]]),
    step("_factor", "(1 - (1 + _rate / 100) ^ (-_years)) / (_rate / 100)", num(af)),
    step("_flow", "_cost / _factor", final(A, "2dp", "money")),
    step("_npv", "_estimate * _factor - _cost", final(npv, "2dp", "money")),
  ];
  const explanation =
    explain("The annuity factor is the sum of the discount factors for years 1 to n. NPV is zero when the yearly flow × factor equals the cost.", lines) +
    `\n\n\`_npv\` is ${go ? "positive" : "negative"}, so the answer is **${go ? INVEST : PASS}**.`;
  return {
    prompt,
    answerType: "multi",
    parts: [
      r2part("flow", "Break-even inflow", "What equal yearly inflow gives an NPV of exactly zero, in dollars? Round to 2 decimal places.", A,
        `Find the annuity factor \`(1 - (1 + _rate / 100) ^ (-_years)) / (_rate / 100)\`, here with ${r} and ${n}, then divide \`_cost\` by it. Round to 2 decimal places.`),
      r2part("npv", "NPV at estimate", "What is the NPV at the owner's estimate, in dollars? Use a negative number if it is negative. Round to 2 decimal places.", npv,
        "NPV = estimate × annuity factor − cost. Use the unrounded factor."),
      xChoice("rec", "Recommendation", "Should it invest?", go ? INVEST : PASS, REC_CHOICES.invest,
        "Look at the sign of your *NPV at estimate* answer, or compare `_estimate` with your *Break-even inflow* answer."),
    ],
    explanation,
    params: { x: "inv-annuity", C, n, r, E },
    given: xGiven([["_cost", C], ["_years", n], ["_rate", r], ["_estimate", E]]),
    hints: [
      `Each year's ${cash(1)} is worth 1 ÷ (1 + ${r}/100)^year today. Adding those for years 1 to ${n} gives the annuity factor.`,
      "Work backwards: the NPV is zero when yearly inflow × annuity factor equals the cost.",
    ],
  };
}

// Investment / expert 1: two projects with different lives and resale values; pick by NPV.
function xInvCompare(rng) {
  const biz = rng.pick(PROJECTS).biz;
  const r = rng.int(10, 24) / 2;
  const draw = (nLo, nHi) => {
    const C = rng.int(100, 600) * 100;
    const n = rng.int(nLo, nHi);
    const f = Math.round(((C / n) * rng.int(85, 135)) / 100 / 10) * 10;
    const R = Math.round((C * rng.int(0, 25)) / 100 / 100) * 100;
    return { C, n, f, R };
  };
  const a = draw(2, 4);
  const b = draw(4, 7);

  const npvOf = (o) => (o.f * (1 - Math.pow(1 + r / 100, -o.n))) / (r / 100) + o.R / Math.pow(1 + r / 100, o.n) - o.C;
  const na = npvOf(a);
  const nb = npvOf(b);
  const pick = na <= 0 && nb <= 0 ? NEITHER : na > nb ? OPT_A : OPT_B;
  const desc = (o, L) =>
    `**${L}** costs ${cash(o.C)} today, brings in ${cash(o.f)} at the end of each year for ${years(o.n)}, and can then be sold for ${cash(o.R)}.`;
  const prompt =
    `${biz} can choose one of two machines. ${desc(a, OPT_A)} ${desc(b, OPT_B)} The discount rate is ${r}%. ` +
    `It picks the project with the higher NPV, but only if that NPV is positive; otherwise it picks neither.`;
  const lines = [
    ...xRow([["_rate", r], ["_cost_a", a.C], ["_flow_a", a.f], ["_years_a", a.n], ["_resale_a", a.R], ["_cost_b", b.C], ["_flow_b", b.f], ["_years_b", b.n], ["_resale_b", b.R]]),
    step("_npv_a", "_flow_a * (1 - (1 + _rate / 100) ^ (-_years_a)) / (_rate / 100) + _resale_a / (1 + _rate / 100) ^ _years_a - _cost_a", final(na, "2dp", "money")),
    step("_npv_b", "_flow_b * (1 - (1 + _rate / 100) ^ (-_years_b)) / (_rate / 100) + _resale_b / (1 + _rate / 100) ^ _years_b - _cost_b", final(nb, "2dp", "money")),
  ];
  const explanation =
    explain("Discount each project's yearly flows (an annuity) and its resale value (one amount at the end of its life), then subtract its cost.", lines) +
    `\n\nThe better choice by NPV is **${pick}**.`;
  // Nine values: the calculator takes 8, so the shared rate is left for the user to type.
  return {
    prompt,
    answerType: "multi",
    parts: [
      r2part("npv-a", "NPV of A", "What is the NPV of Project A, in dollars? Use a negative number if it is negative. Round to 2 decimal places.", na,
        `Annuity factor for ${a.n} years at ${r}%, times ${a.f}; plus ${a.R} ÷ (1 + ${r}/100)^${a.n}; minus ${a.C}.`),
      r2part("npv-b", "NPV of B", "What is the NPV of Project B, in dollars? Use a negative number if it is negative. Round to 2 decimal places.", nb,
        `Annuity factor for ${b.n} years at ${r}%, times ${b.f}; plus ${b.R} ÷ (1 + ${r}/100)^${b.n}; minus ${b.C}.`),
      xChoice("rec", "Recommendation", "Which should it choose?", pick, [OPT_A, OPT_B, NEITHER],
        "Pick the higher of your two NPV answers, but only if it is above zero."),
    ],
    explanation,
    params: { x: "inv-compare", r, a, b },
    given: xGiven([["_cost_a", a.C], ["_flow_a", a.f], ["_years_a", a.n], ["_resale_a", a.R], ["_cost_b", b.C], ["_flow_b", b.f], ["_years_b", b.n], ["_resale_b", b.R]]),
    hints: [
      `The yearly flows are an annuity: factor = (1 - (1 + ${r}/100)^(-years)) ÷ (${r}/100). Add \`_rate = ${r}\` as a row first.`,
      "The resale arrives once, at the end of the project's life, so discount it by (1 + rate)^years. The cost is paid today and is not discounted.",
    ],
  };
}

// Investment / expert 2: discounted payback with uneven cash flows.
function xInvDpay(rng) {
  const p = rng.pick(PROJECTS);
  const C = rng.int(200, 1200) * 100;
  const r = rng.int(10, 24) / 2;
  const flows = [];
  for (let i = 0; i < 5; i++) flows.push(Math.round((C * rng.int(15, 42)) / 100 / 100) * 100);
  const maxY = rng.int(2, 5);

  let cum = 0;
  let dp = 0;
  const cums = [];
  flows.forEach((f, i) => {
    cum += f / Math.pow(1 + r / 100, i + 1);
    cums.push(cum);
    if (!dp && cum >= C) dp = i + 1;
  });
  const pv = cum;
  const go = dp > 0 && dp <= maxY;
  const prompt =
    `${p.biz} is considering ${p.asset}, which costs ${cash(C)} today. It should bring in ${flows.slice(0, 4).map(cash).join(", ")} and ${cash(flows[4])} ` +
    `at the end of years 1 to 5. The discount rate is ${r}%. The owner invests only if the **discounted** payback period is at most ${years(maxY)}.`;
  const lines = [
    ...xRow([["_cost", C], ["_rate", r], ...flows.map((f, i) => [`_cf${i + 1}`, f])]),
    ...flows.map((f, i) => step(`_pv${i + 1}`, `_cf${i + 1} / (1 + _rate / 100) ^ ${i + 1}`, num(f / Math.pow(1 + r / 100, i + 1)))),
    step("_pv_total", "_pv1 + _pv2 + _pv3 + _pv4 + _pv5", final(pv, "2dp", "money")),
  ];
  const explanation =
    explain("Discount each year's cash flow, then add them up year by year until the running total reaches the cost.", lines) +
    `\n\nRunning totals: ${cums.map((v, i) => `year ${i + 1}: ${cash(round2(v))}`).join(", ")}. The total first reaches ${cash(C)} in **year ${dp}**.` +
    `\n\nThat is ${go ? "within" : "more than"} ${years(maxY)}, so the answer is **${go ? INVEST : PASS}**.`;
  return {
    prompt,
    answerType: "multi",
    parts: [
      r2part("pv", "Present value", "What is the present value of all five cash flows, in dollars? Round to 2 decimal places.", pv,
        "Discount each flow by (1 + rate/100)^year and add the five results. Round to 2 decimal places."),
      xPart("payback", "Discounted payback", "In which year does the running total of discounted cash flows first reach the cost? Answer with the year number.", dp, 0,
        "Keep a running total of the discounted flows, year by year, and stop at the first year where it is at least the cost."),
      xChoice("rec", "Recommendation", "Should it invest?", go ? INVEST : PASS, REC_CHOICES.invest,
        `Compare your *Discounted payback* answer with the limit of ${maxY} years.`),
    ],
    explanation,
    params: { x: "inv-dpay", C, r, flows, maxY },
    given: xGiven([["_cost", C], ["_rate", r], ...flows.map((f, i) => [`_cf${i + 1}`, f])]),
    hints: [
      `Year t's flow is worth flow ÷ (1 + ${r}/100)^t today: for year 1, \`_cf1 / (1 + _rate / 100) ^ 1\`.`,
      "Simple payback uses the raw flows; discounted payback uses the discounted ones, so it always takes at least as long.",
    ],
  };
}

// Pricing / expert 0: how far can sales fall (or how much must they rise) before a price change stops paying?
function xPrElastic(rng) {
  const s = rng.pick(SHOPS);
  const Pc = priceC(rng, s.price, 20);
  const Cc = priceC(rng, [(Pc / 100) * 0.3, (Pc / 100) * 0.55], 5);
  const Q = rng.int(Math.ceil(s.vol[0] / 10), Math.floor(s.vol[1] / 10)) * 10;
  const raise = rng.next() < 0.5;
  const u = rng.pick([5, 10, 15, 20]);
  const e = rng.int(1, 30);
  const F = rng.int(10, 80) * 50;

  const newPc = (Pc * (100 + (raise ? u : -u))) / 100;
  const m = Pc - Cc;
  const m2 = newPc - Cc;
  const thr = raise ? (1 - m / m2) * 100 : (m / m2 - 1) * 100;
  const Q2 = (Q * (100 + (raise ? -e : e))) / 100;
  const pNow = (Q * m) / 100 - F;
  const pNew = (Q2 * m2) / 100 - F;
  const change = raise ? "Raise the price" : "Cut the price";
  const better = pNew > pNow ? change : KEEP_PRICE;
  const verb = raise ? "fall" : "rise";
  const prompt =
    `${s.biz} sells ${Q} ${s.units} a month at ${cash(Pc / 100)} each. Each ${s.unit} costs ${cash(Cc / 100)} in variable costs, and fixed costs are ${cash(F)} a month. ` +
    `It is thinking of ${raise ? "raising" : "cutting"} the price by ${u}%. Its best guess is that sales would ${verb} by ${e}%.`;
  const lines = [
    ...xRow([["_sales", Q], ["_price", mv(Pc / 100)], ["_unit_cost", mv(Cc / 100)], ["_fixed", F], ["_change", u], ["_expected", e]]),
    step("_new_price", `_price * (1 ${raise ? "+" : "-"} _change / 100)`, mv(newPc / 100)),
    step("_margin", "_price - _unit_cost", mv(m / 100)),
    step("_new_margin", "_new_price - _unit_cost", mv(m2 / 100)),
    step("_threshold", raise ? "(1 - _margin / _new_margin) * 100" : "(_margin / _new_margin - 1) * 100", final(thr, "2dp", "pct")),
  ];
  const explanation =
    explain("Profit stays the same when sales × margin stays the same. Fixed costs don't change, so they cancel out.", lines) +
    `\n\nThe expected ${verb} of ${e}% is ${raise ? (e < thr ? "smaller" : "larger") : (e > thr ? "larger" : "smaller")} than the threshold, so profit ${pNew > pNow ? "goes up" : "goes down"}: **${better}**.`;
  return {
    prompt,
    answerType: "multi",
    parts: [
      r2part("threshold", "Threshold", `By what percent ${raise ? "could sales fall" : "must sales rise"} before profit is exactly the same as now? Answer without the % sign. Round to 2 decimal places.`, thr,
        "Set current sales × current margin equal to new sales × new margin, and solve for the percent change in sales."),
      xChoice("rec", "Recommendation", "With the expected change in sales, what should it do?", better, [change, KEEP_PRICE],
        `Compare the expected ${verb} (${e}%) with your *Threshold* answer: which side of it is the guess on?`),
    ],
    explanation,
    params: { x: "pr-elastic", Q, Pc, Cc, F, raise, u, e },
    given: xGiven([["_sales", Q], ["_price", mv(Pc / 100)], ["_unit_cost", mv(Cc / 100)], ["_fixed", F], ["_change", u], ["_expected", e]]),
    hints: [
      `Find the new price first: ${mv(Pc / 100)} ${raise ? "+" : "−"} ${u}%. Then the old and new margins per ${s.unit}.`,
      "Fixed costs are the same either way. Profit is unchanged when (new sales ÷ old sales) = old margin ÷ new margin.",
    ],
  };
}

// Pricing / expert 1: a one-off special order with limited capacity.
function xPrSpecial(rng) {
  const s = rng.pick(SHOPS);
  const Pc = priceC(rng, s.price, 5);
  const Cc = priceC(rng, [(Pc / 100) * 0.3, (Pc / 100) * 0.55], 5);
  const cap = rng.int(Math.ceil(s.vol[0] / 10), Math.floor(s.vol[1] / 10)) * 10;
  const usePct = rng.int(60, 95);
  const ordPct = rng.int(10, 40);
  const offerPct = rng.int(55, 85);
  const X = rng.int(2, 30) * 10;

  const Q = Math.round((cap * usePct) / 100);
  const N = Math.max(10, Math.round((cap * ordPct) / 100));
  const Oc = Math.round((Pc * offerPct) / 100);
  const spare = cap - Q;
  const lost = Math.max(0, N - spare);
  const changeC = N * (Oc - Cc) - lost * (Pc - Cc) - 100 * X;
  const needC = N * Cc + lost * (Pc - Cc) + 100 * X;
  const minC = ceilDiv(needC, N);
  const accept = changeC > 0;
  const prompt =
    `${s.biz} can make at most ${cap} ${s.units} a month. It now sells ${Q} a month at ${cash(Pc / 100)}, and each ${s.unit} costs ${cash(Cc / 100)} in variable costs. ` +
    `A customer offers a one-off order of ${N} ${s.units} at ${cash(Oc / 100)} each, which needs ${cash(X)} of extra setup. ` +
    `If the order doesn't fit in the spare capacity, regular sales are given up to make room.`;
  const lines = [
    ...xRow([["_capacity", cap], ["_sales", Q], ["_price", mv(Pc / 100)], ["_unit_cost", mv(Cc / 100)], ["_order", N], ["_offer", mv(Oc / 100)], ["_setup", X]]),
    step("_spare", "_capacity - _sales", String(spare)),
    step("_lost", "max(0, _order - _spare)", String(lost)),
    step("_gain", "_order * (_offer - _unit_cost) - _lost * (_price - _unit_cost) - _setup", final(changeC / 100, "2dp", "money")),
    step("_min_offer", "ceil((_order * _unit_cost + _lost * (_price - _unit_cost) + _setup) / _order * 100) / 100", `**${cash(minC / 100)}**`),
  ];
  const explanation =
    explain("Fixed costs don't change. The order earns its own margin, minus the setup and minus the margin on any regular sales it pushes out.", lines) +
    `\n\n\`_gain\` is ${accept ? "positive" : "zero or negative"}, so the answer is **${accept ? ACCEPT : REJECT}**.`;
  return {
    prompt,
    answerType: "multi",
    parts: [
      xPart("gain", "Profit change", "By how much does monthly profit change if it accepts, in dollars? Use a negative number for a fall.", changeC / 100, 0.005,
        "Margin on the order (offer − variable cost, times the order size), minus the setup, minus the regular margin lost on any sales pushed out."),
      xPart("min", "Lowest price", `What is the lowest price per ${s.unit} at which the order doesn't reduce profit? Round up to the next cent.`, minC / 100, 0,
        "Total extra cost of the order = its variable costs + the setup + any regular margin given up. Share that over the order size and round **up** to the next cent."),
      xChoice("rec", "Recommendation", "Should it accept the order?", accept ? ACCEPT : REJECT, [ACCEPT, REJECT],
        "Accept only if your *Profit change* answer is above zero."),
    ],
    explanation,
    params: { x: "pr-special", cap, Q, Pc, Cc, N, Oc, X },
    given: xGiven([["_capacity", cap], ["_sales", Q], ["_price", Pc / 100], ["_unit_cost", Cc / 100], ["_order", N], ["_offer", Oc / 100], ["_setup", X]]),
    hints: [
      `Spare capacity is ${cap} − ${Q}. Any part of the ${N}-unit order beyond that replaces regular sales.`,
      "A replaced regular sale costs its whole margin (price − variable cost), not just its price.",
    ],
  };
}

// Inventory / expert 0: EOQ versus a bulk discount, with holding cost as a percent of the price.
function xIvDiscount(rng) {
  const st = rng.pick(STOCK);
  const D = rng.int(20, 200) * 100;
  const S = rng.int(20, 150);
  const Uc = priceC(rng, [5, 40], 5);
  const h = rng.int(15, 30);
  const d = rng.pick([2, 3, 4, 5]);
  const k = rng.int(5, 20) / 10; // Qmin as a multiple of the size where the discount roughly stops paying

  const U = Uc / 100;
  const H = (h / 100) * U;
  const eoq = Math.round(Math.sqrt((2 * D * S) / H));
  // Ignoring ordering costs, the discount stops paying near Q = 2 × demand × discount ÷ holding %.
  const Qmin = Math.max(Math.ceil((eoq * 1.2) / 100) * 100, Math.round(((2 * D * d) / h) * k / 100) * 100);
  const U2 = U * (1 - d / 100);
  const costOf = (Q, price) => D * price + (D / Q) * S + (Q / 2) * (h / 100) * price;
  const cE = costOf(eoq, U);
  const cD = costOf(Qmin, U2);
  const best = cD < cE ? TAKE_DISC : ORDER_EOQ;
  const prompt =
    `${st.biz} sells ${D} ${st.item} a year. Each order costs ${cash(S)} to place, each ${st.unit} costs ${cash(U)} to buy, and holding stock for a year costs ${h}% of its price. ` +
    `The supplier offers ${d}% off the price on orders of at least ${Qmin} ${st.units}. ` +
    `Total yearly cost = purchases + ordering cost + holding cost. It picks whichever option has the lower total.`;
  const lines = [
    ...xRow([["_demand", D], ["_order_cost", S], ["_price", mv(U)], ["_hold_pct", h], ["_discount", d], ["_min_order", Qmin]]),
    step("_holding", "_hold_pct / 100 * _price", num(H)),
    step("_eoq", "round(sqrt(2 * _demand * _order_cost / _holding))", String(eoq)),
    step("_total_eoq", "_demand * _price + _demand / _eoq * _order_cost + _eoq / 2 * _holding", final(cE, "2dp", "money")),
    step("_new_price", "_price * (1 - _discount / 100)", num(U2)),
    step("_total_disc", "_demand * _new_price + _demand / _min_order * _order_cost + _min_order / 2 * (_hold_pct / 100 * _new_price)", final(cD, "2dp", "money")),
  ];
  const explanation =
    explain("Find the EOQ at the normal price, then compare its full yearly cost (including purchases) with ordering the discount quantity at the lower price.", lines) +
    `\n\nThe lower total is **${best}**.`;
  return {
    prompt,
    answerType: "multi",
    parts: [
      r2part("eoq-cost", "Cost at EOQ", `First find the EOQ = √(2 × demand × order cost ÷ holding cost per ${st.unit}), rounded to the nearest whole ${st.unit}. What is the total yearly cost when it orders that amount? Round to 2 decimal places.`, cE,
        "Holding cost per unit = the holding percent × the price. Total = demand × price + (demand ÷ EOQ) × order cost + (EOQ ÷ 2) × holding cost. Round to 2 decimal places."),
      r2part("disc-cost", "Cost with discount", `What is the total yearly cost if it orders ${Qmin} ${st.units} each time at the discounted price? Round to 2 decimal places.`, cD,
        "Use the discounted price for purchases **and** for the holding cost, with the minimum order size as the order size."),
      xChoice("rec", "Recommendation", "Which option should it choose?", best, [ORDER_EOQ, TAKE_DISC],
        "Pick the lower of your two totals."),
    ],
    explanation,
    params: { x: "iv-discount", D, S, Uc, h, d, Qmin },
    given: xGiven([["_demand", D], ["_order_cost", S], ["_price", U], ["_hold_pct", h], ["_discount", d], ["_min_order", Qmin]]),
    hints: [
      `Holding cost per ${st.unit} a year is ${h}% of the price, so it changes when the price changes.`,
      "Here the purchase cost matters: the discount lowers it, while the bigger orders raise the holding cost and cut the ordering cost.",
    ],
  };
}

// Inventory / expert 1: work backwards from an EOQ to the order cost it implies.
function xIvBack(rng) {
  const st = rng.pick(STOCK);
  const D = rng.int(30, 250) * 100;
  const Q = rng.int(8, 60) * 10;
  const Hc = priceC(rng, [1, 12], 5);

  const H = Hc / 100;
  const S = (Q * Q * H) / (2 * D);
  const orders = D / Q;
  const total = Q * H;
  const prompt =
    `${st.biz} sells ${D} ${st.item} a year, and holding one ${st.unit} for a year costs ${cash(H)}. ` +
    `It orders ${Q} ${st.units} at a time, and this is exactly its economic order quantity (EOQ = √(2 × demand × order cost ÷ holding cost)).`;
  const lines = [
    ...xRow([["_demand", D], ["_holding", mv(H)], ["_eoq", Q]]),
    step("_order_cost", "_eoq ^ 2 * _holding / (2 * _demand)", final(S, "2dp", "money")),
    step("_orders", "_demand / _eoq", final(orders, "2dp")),
    step("_total", "_orders * _order_cost + _eoq / 2 * _holding", final(total, "2dp", "money")),
  ];
  const explanation =
    explain("Square both sides of the EOQ formula and solve for the order cost. At the EOQ, yearly ordering cost equals yearly holding cost.", lines) +
    `\n\nCheck: holding cost is ${Q} ÷ 2 × ${mv(H)} = ${cash(total / 2)}, which is half the total, as it should be at the EOQ.`;
  return {
    prompt,
    answerType: "multi",
    parts: [
      r2part("order-cost", "Order cost", "What cost per order does that imply, in dollars? Round to 2 decimal places.", S,
        "Square both sides: EOQ² = 2 × demand × order cost ÷ holding cost. Then rearrange for the order cost. Round to 2 decimal places."),
      r2part("orders", "Orders a year", "How many orders does it place a year? Round to 2 decimal places.", orders,
        "Yearly demand ÷ the order size."),
      r2part("total", "Yearly cost", "What is its total yearly ordering and holding cost? Use the unrounded order cost. Round to 2 decimal places.", total,
        "Ordering cost = orders a year × order cost; holding cost = (order size ÷ 2) × holding cost. At the EOQ these two are equal."),
    ],
    explanation,
    params: { x: "iv-back", D, Hc, Q },
    given: xGiven([["_demand", D], ["_holding", H], ["_eoq", Q]]),
    hints: [
      "This one runs backwards: you know the EOQ and want the order cost that produces it.",
      `Start from ${Q}² = 2 × ${D} × order cost ÷ ${mv(H)}.`,
    ],
  };
}

// Hiring / expert 0: work backwards to the sales a hire must bring in.
function xHrSales(rng) {
  const ro = rng.pick(ROLES);
  const salary = rng.int(140, 400) * 200;
  const o = rng.int(15, 40);
  const g = rng.int(25, 80);
  const F = rng.int(10, 60) * 100;
  const T = rng.int(3, 12);
  let e;
  do e = rng.int(-30, 30); while (Math.abs(e) < 3);

  const M = (salary * (100 + o)) / 1200;
  const exact = ((M + F / T) * 100) / g;
  const S = Math.ceil(exact);
  const E = Math.round((S * (100 + e)) / 100);
  const hire = E >= S;
  const prompt =
    `${ro.biz} is thinking of hiring ${ro.role} on a salary of ${cash(salary)} a year. Overheads add ${o}% on top of the salary. ` +
    `Recruiting and training cost ${cash(F)} up front, and the owner wants that paid back within ${T} months. The extra sales earn ${an(g)} ${g}% gross margin. ` +
    `The owner expects the hire to bring in ${cash(E)} of extra sales a month.`;
  const lines = [
    ...xRow([["_salary", salary], ["_overhead", o], ["_upfront", F], ["_months", T], ["_margin", g], ["_expected", E]]),
    step("_monthly_cost", "_salary * (1 + _overhead / 100) / 12", final(M, "2dp", "money")),
    step("_needed", "ceil((_monthly_cost + _upfront / _months) / (_margin / 100))", `**${cash(S)}**`),
  ];
  const explanation =
    explain(`Each month the extra gross profit must cover the full monthly cost plus 1/${T} of the up-front cost. Work backwards from that profit to the sales.`, lines) +
    `\n\n\`_expected\` (${cash(E)}) is ${hire ? "at least" : "below"} \`_needed\`, so the answer is **${hire ? HIRE : NO_HIRE}**.`;
  return {
    prompt,
    answerType: "multi",
    parts: [
      r2part("cost", "Monthly cost", "What is the full monthly cost of the hire, in dollars? Round to 2 decimal places.", M,
        `\`_salary * (1 + _overhead / 100) / 12\`, here \`${salary} * (1 + ${o} / 100) / 12\`. Round to 2 decimal places.`),
      xPart("sales", "Sales needed", `What monthly sales must the hire bring in to cover its cost and repay the up-front cost within ${T} months? Round up to whole dollars.`, S, 0,
        `Gross profit needed each month = monthly cost + ${F} ÷ ${T}. Sales = that ÷ (${g} / 100), rounded **up**. Use the unrounded monthly cost.`),
      xChoice("rec", "Recommendation", "Should it hire?", hire ? HIRE : NO_HIRE, NEW_REC_CHOICES.hire,
        `Compare \`_expected\` (${E}) with your *Sales needed* answer.`),
    ],
    explanation,
    params: { x: "hr-sales", salary, o, g, F, T, E },
    given: xGiven([["_salary", salary], ["_overhead", o], ["_upfront", F], ["_months", T], ["_margin", g], ["_expected", E]]),
    hints: [
      "Only the gross margin of each sales dollar is available to pay for the hire.",
      `Spread the up-front cost evenly over the ${T}-month payback window, and add it to the monthly cost.`,
    ],
  };
}

// Hiring / expert 1: employee versus contractor, with a break-even number of hours.
function xHrContract(rng) {
  const ro = rng.pick(ROLES);
  const salary = rng.int(140, 400) * 200;
  const o = rng.int(15, 40);
  const F = rng.int(10, 60) * 100;
  const R = rng.int(30, 120);
  const Hm = rng.int(40, 200);

  const E = (salary * (100 + o) + 100 * F) / 1200;
  const beh = E / R;
  const hire = Hm * R > E;
  const prompt =
    `${ro.biz} needs ${Hm} hours of work a month from ${ro.role}. It could hire someone on a salary of ${cash(salary)} a year, with overheads adding ${o}% on top and ${cash(F)} of up-front recruiting cost, which it spreads over the first 12 months. ` +
    `Or it could use a contractor at ${cash(R)} an hour. It picks the cheaper option per month.`;
  const lines = [
    ...xRow([["_salary", salary], ["_overhead", o], ["_upfront", F], ["_rate", R], ["_hours", Hm]]),
    step("_employee", "_salary * (1 + _overhead / 100) / 12 + _upfront / 12", final(E, "2dp", "money")),
    step("_break_even", "_employee / _rate", final(beh, "2dp")),
    step("_contractor", "_hours * _rate", mv(Hm * R)),
  ];
  const explanation =
    explain("The employee costs the same each month however many hours are needed; the contractor costs hours × rate. They cost the same at the break-even hours.", lines) +
    `\n\n${Hm} hours is ${hire ? "above" : "below"} the break-even, so the answer is **${hire ? HIRE : CONTRACT}**.`;
  return {
    prompt,
    answerType: "multi",
    parts: [
      r2part("employee", "Employee cost", "What is the employee's monthly cost in the first year, in dollars? Round to 2 decimal places.", E,
        "Salary plus overheads, divided by 12, plus one twelfth of the up-front cost. Round to 2 decimal places."),
      r2part("hours", "Break-even hours", "At how many hours a month would the contractor cost the same? Use the unrounded employee cost. Round to 2 decimal places.", beh,
        "Divide the employee's monthly cost by the contractor's hourly rate."),
      xChoice("rec", "Recommendation", "Which should it choose?", hire ? HIRE : CONTRACT, [HIRE, CONTRACT],
        `Compare \`_hours\` (${Hm}) with your *Break-even hours* answer: above it, the fixed cost of an employee works out cheaper.`),
    ],
    explanation,
    params: { x: "hr-contract", salary, o, F, R, Hm },
    given: xGiven([["_salary", salary], ["_overhead", o], ["_upfront", F], ["_rate", R], ["_hours", Hm]]),
    hints: [
      "An employee is a fixed monthly cost; a contractor's cost grows with the hours.",
      "Find the number of hours where hours × rate equals the employee's monthly cost.",
    ],
  };
}

// ---- Read-off-the-chart templates (Expert, ticket 026): the learner reads values that the chart leaves
// unlabelled. Every value read sits exactly on a gridline, and none of them appears in the prompt, the
// given rows, the hints or the part asks (the explanation may state them). The charts are built in
// visuals.js from params only.

const BE_Y_STEPS = [25000, 20000, 10000, 5000, 2500, 2000, 1000, 500, 250, 200, 100];
const BE_UNIT_STEPS = [500, 250, 200, 100, 50, 20, 10];
const IC_STEPS = [10, 20, 25, 50]; // $ thousand per gridline
const IC_RATES = [6, 7, 8, 9, 11, 12, 13]; // never a multiple of 5, so a rate can't match a bar height

// The numbers written in some texts (commas inside numbers ignored), as a Set.
const numbersIn = (texts) => {
  const out = new Set();
  for (const t of texts) for (const m of String(t).replace(/(\d),(?=\d)/g, "$1").matchAll(/\d+(?:\.\d+)?/g)) out.add(Number(m[0]));
  return out;
};
// True when any hidden value is written anywhere in the learner-facing text of a question.
const showsHidden = (q, hidden) => {
  const parts = Array.isArray(q.parts) ? q.parts : [];
  const texts = [q.prompt, ...(q.hints || []), ...parts.flatMap((pt) => [pt.label, pt.ask, pt.hint]), ...(q.given || []).map((g) => g.value)];
  const seen = numbersIn(texts.filter((t) => t !== undefined && t !== null));
  return hidden.some((h) => seen.has(Number(Number(h).toFixed(2))));
};

// Break-even / expert 3: a revenue and total-cost chart with no value labels. Fixed costs, the
// break-even units and the break-even revenue all sit on gridlines; the learner reads them to find the
// price, the profit at a stated volume, and whether the margin of safety rule is met.
function xBeChart(rng) {
  const s = rng.pick(SHOPS);
  const sx = BE_UNIT_STEPS.find((u) => u <= s.vol[1] / 6) || 10;
  let q;
  for (let t = 0; t < 300; t++) {
    // Gridlines first: fixed costs F = f gridlines, break-even revenue R = r gridlines, break-even at k x-gridlines.
    const Y = rng.pick(BE_Y_STEPS);
    const r = rng.int(3, 6);
    const f = rng.int(1, r - 1);
    const k = rng.int(2, 4);
    const more = rng.int(2, 3);
    const Qm = rng.int(1, k + 3);
    const Dm = rng.int(80, 220);
    const T = rng.pick([10, 15, 20, 25, 30, 35, 40]);
    const N = k * sx;
    const Q = Qm * sx;
    const F = f * Y;
    const R = r * Y;
    // Prices must be whole cents and in this business's range; unit cost between a quarter and three quarters of the price.
    if (Q === N || (R * 100) % N || ((R - F) * 100) % N) continue;
    const Pc = (R * 100) / N;
    const Vc = ((R - F) * 100) / N;
    if (Pc < s.price[0] * 75 || Pc > s.price[1] * 125 || f / r < 0.25 || f / r > 0.75) continue;
    const xMax = (k + more) * sx;
    const yMax = Math.ceil((Pc * xMax) / 100 / Y) * Y;
    if (yMax / Y > 7) continue; // at most 8 gridlines, so every tick number is shown
    const D = Math.max(sx, Math.round((N * Dm) / 100 / 10) * 10);
    const mos = ((D - N) / D) * 100;
    if (D === N || Math.abs(mos - T) < 2) continue;

    const P = Pc / 100;
    const m = (Pc - Vc) / 100;
    const profit = Q * m - F;
    const ok = mos >= T;
    const prompt =
      `${s.biz} sells ${s.sells}. The chart shows its revenue and its total cost (fixed costs plus variable costs) for a month at different sales volumes. ` +
      `Not every value is labelled: read what you need from the chart. Every value you need sits exactly on a gridline. ` +
      `In one busy month it sells ${Q} ${s.units}. It expects to sell ${D} ${s.units} in a normal month and goes ahead only if its margin of safety, ` +
      `(expected sales − break-even sales) ÷ expected sales × 100, is at least ${T}%.`;
    const lines = [
      ...xRow([["_fixed", F], ["_be_units", N], ["_be_revenue", R], ["_units", Q], ["_expected", D], ["_limit", T]]),
      step("_price", "_be_revenue / _be_units", final(P, "2dp", "money")),
      step("_margin", "_fixed / _be_units", final(m, "2dp", "money")),
      step("_profit", "_units * _margin - _fixed", `${final(profit, "2dp", "money")}${profit < 0 ? " (a loss)" : ""}`),
      step("_mos", "(_expected - _be_units) / _expected * 100", final(mos, "2dp", "pct")),
    ];
    const explanation =
      explain("Read the fixed costs where the total cost line meets the vertical axis, and the break-even units and revenue where the two lines cross. At break-even, margin × units = fixed costs.", lines) +
      `\n\nThe margin of safety (${num(round2(mos))}%) is ${ok ? "at least" : "below"} the limit of ${T}%, so the answer is **${ok ? YES : NO}**.`;
    q = {
      prompt,
      answerType: "multi",
      parts: [
        xPart("price", "Selling price", `What is the selling price per ${s.unit}, in dollars? Round to 2 decimal places.`, P, 0.005,
          "Price per unit = revenue at the crossing ÷ units at the crossing. Round to 2 decimal places."),
        xPart("profit", "Profit", `What is the profit in the month it sells ${Q} ${s.units}, in dollars (negative for a loss)? Round to 2 decimal places.`, round2(profit), 0.005,
          "Profit = units × margin per unit − fixed costs. At break-even margin × units equals fixed costs, so the margin per unit is fixed costs ÷ break-even units."),
        xChoice("rec", "Recommendation", `Should it go ahead with the expected ${D} ${s.units}?`, ok ? YES : NO, REC_CHOICES.demand,
          "Margin of safety = (expected − break-even) ÷ expected × 100. Compare it with the limit stated in the question."),
      ],
      explanation,
      params: { x: "be-chart", sx, N, Pc, Vc, F, Y, xMax, yMax, Q, D, T },
      given: xGiven([["_units", Q], ["_expected", D], ["_limit", T]]),
      hints: [
        "Read three values off the chart: where the total cost line meets the vertical axis (the fixed costs), and the units and dollars where the revenue and total cost lines cross (break-even).",
        "At break-even revenue equals total cost, so price = break-even revenue ÷ break-even units, and margin per unit × break-even units = fixed costs.",
      ],
    };
    if (!showsHidden(q, [F, N, R, P, Vc / 100, m])) return q;
  }
  return q;
}

// Investment / expert 3: a cash-flow bar chart in $ thousand with no value labels. The learner reads
// the cost and the five inflows off the gridlines, then finds the NPV, the simple payback and a decision.
function xInvChart(rng) {
  const p = rng.pick(PROJECTS);
  let q;
  for (let t = 0; t < 80; t++) {
    const gs = rng.pick(IC_STEPS);
    const c = rng.int(3, 5);
    const ms = Array.from({ length: 5 }, () => rng.int(1, Math.min(c, 7 - c)));
    const r = rng.pick(IC_RATES);
    const maxY = rng.int(2, 4);
    const C = c * gs;
    const flows = ms.map((m) => m * gs);
    let cum = -C;
    let pb = 0;
    flows.forEach((f, i) => {
      cum += f;
      if (!pb && cum >= 0) pb = i + 1;
    });
    const npv = pvOf(flows, r) - C;
    if (!pb || halfCent(npv) || Math.abs(npv) < 0.5 || c + Math.max(...ms) > 7) continue; // at most 8 gridlines, so every tick number is shown
    const ok = pb <= maxY && npv > 0;
    const prompt =
      `${p.biz} is considering ${p.asset}. The chart shows the project's cash flows in thousands of dollars: year 0 is the cost, and years 1 to 5 are the cash coming in at the end of each year. ` +
      `Not every value is labelled: read each bar from the gridlines. The discount rate is ${r}%. ` +
      `The owner invests only if the (undiscounted) payback period is at most ${years(maxY)} and the NPV is positive.`;
    const lines = [
      ...xRow([["_cost", C], ["_rate", r], ["_limit", maxY], ...flows.map((f, i) => [`_cf${i + 1}`, f])]),
      ...flows.map((f, i) => step(`_pv${i + 1}`, `_cf${i + 1} / (1 + _rate / 100) ^ ${i + 1}`, num(f / Math.pow(1 + r / 100, i + 1)))),
      step("_npv", "_pv1 + _pv2 + _pv3 + _pv4 + _pv5 - _cost", final(npv, "2dp")),
    ];
    let run = -C;
    const explanation =
      explain("Read the cost and the five inflows from the bars (in thousands of dollars), discount the inflows for the NPV, and keep a running total of the raw flows for the payback.", lines) +
      `\n\nRunning totals of the raw flows, starting from the cost: ${flows.map((f, i) => `year ${i + 1}: ${(run += f)}`).join(", ")}. It first reaches zero or above in **year ${pb}**.` +
      `\n\nPayback is ${pb <= maxY ? "within" : "more than"} ${years(maxY)} and the NPV is ${npv > 0 ? "positive" : "not positive"}, so the answer is **${ok ? INVEST : PASS}**.`;
    q = {
      prompt,
      answerType: "multi",
      parts: [
        r2part("npv", "NPV", "What is the NPV, in thousands of dollars (12.5 means $12 500)? Round to 2 decimal places.", npv,
          "Discount each inflow by (1 + rate/100)^year, add the five results and subtract the year 0 cost. Round to 2 decimal places."),
        xPart("payback", "Payback year", "In which year does the running total of the undiscounted cash flows, starting from the year 0 cost, first reach zero or above? Answer with the year number.", pb, 0,
          "Start the running total at the (negative) year 0 bar and add each year's bar in turn; stop at the first year where the total is zero or above."),
        xChoice("rec", "Recommendation", "Should it invest?", ok ? INVEST : PASS, REC_CHOICES.invest,
          `Both conditions must hold: your *Payback year* answer is at most ${maxY} and your *NPV* answer is positive.`),
      ],
      explanation,
      params: { x: "inv-chart", step: gs, C, flows, r, maxY },
      given: xGiven([["_rate", r], ["_limit", maxY]]),
      hints: [
        "Read each bar's height from the gridlines: the year 0 bar is below zero (the cost), the other five are above it.",
        "NPV discounts year t's inflow by (1 + rate/100)^t and subtracts the cost. The payback ignores discounting: it only adds up the raw bars.",
      ],
    };
    if (!showsHidden(q, [C, ...flows, npv])) return q;
  }
  return q;
}

const EXPERT = {
  "break-even": [xBePrice, xBeLeverage, xBeMix, xBeChart],
  "unit-economics": [xUeChurn, xUeBlend],
  investment: [xInvAnnuity, xInvCompare, xInvDpay, xInvChart],
  "pricing-decision": [xPrElastic, xPrSpecial],
  inventory: [xIvDiscount, xIvBack],
  hiring: [xHrSales, xHrContract],
};

// Redraw from the same rng until verify() accepts (ill-posed draws: half cents, ties near a rule).
function generateExpert(subtopic, rng) {
  const list = EXPERT[subtopic];
  if (!list) throw new Error(`Unknown subtopic: ${subtopic}`);
  let q;
  for (let t = 0; t < 20; t++) {
    q = list[rng.int(0, list.length - 1)](rng);
    if (verify(q, ownAnswer(q)) === true) return q;
  }
  return q;
}

// ---- Expert verification ----

const xn = (v) => (v === "" || v === null || v === undefined || typeof v === "boolean" ? NaN : Number(v));
// A 2-decimal answer: within 0.005 of the independently computed value, which must not sit on a half cent.
const near2 = (x, exact) => Number.isFinite(x) && Number.isFinite(exact) && !halfCent(exact) && Math.abs(x - exact) <= 0.005 + 1e-9;
// A whole number of cents, given in dollars.
const centsOf = (x) => {
  if (!Number.isFinite(x)) return NaN;
  const c = Math.round(x * 100);
  return Math.abs(x * 100 - c) < 1e-6 ? c : NaN;
};
// Horner: present value of flows at the ends of years 1..n.
const pvOf = (flows, r) => {
  let v = 0;
  for (let i = flows.length - 1; i >= 0; i--) v = (v + flows[i]) / (1 + r / 100);
  return v;
};

function verifyExpert(question, answer) {
  const p = question.params;
  const parts = question.parts;
  if (question.answerType !== "multi" || !Array.isArray(parts) || !answer || typeof answer !== "object") return false;
  if (Object.keys(answer).length !== parts.length) return false;
  for (const part of parts) {
    if (!Object.prototype.hasOwnProperty.call(answer, part.id)) return false;
    if (part.answerType === "choice" && (!Array.isArray(part.choices) || new Set(part.choices).size !== part.choices.length || !part.choices.includes(String(answer[part.id])))) return false;
  }
  const a = (id) => xn(answer[id]);
  const ch = (id) => String(answer[id]);

  switch (p.x) {
    case "be-price": {
      // The price covers variable cost + fixed + target at the expected volume; one cent less does not.
      const P = centsOf(a("price"));
      const need = p.Cc * p.D + 100 * (p.F + p.T);
      if (!(P * p.D >= need && (P - 1) * p.D < need) || !ceilSafe(need / p.D)) return false;
      const u = a("units");
      const m = P - p.Cc;
      if (!(m > 0 && Number.isInteger(u) && u * m >= 100 * p.F && (u - 1) * m < 100 * p.F) || !ceilSafe((100 * p.F) / m)) return false;
      if (Math.abs(p.maxC - P) < 5) return false;
      return ch("rec") === (P <= p.maxC ? YES : NO);
    }
    case "be-leverage": {
      // Profit simulated at different sales levels.
      const m = (p.Pc - p.Cc) / 100;
      const profitAt = (q) => q * m - p.F;
      const p0 = profitAt(p.Q);
      if (!(p0 > 0)) return false;
      // margin of safety: sales falling by x% bring profit to zero
      const mos = (1 - p.F / (p.Q * m)) * 100;
      const dol = (profitAt(p.Q * 1.01) - p0) / p0 / 0.01; // % change in profit per % change in sales (linear, so exact)
      const rise = ((profitAt((p.Q * (100 + p.g)) / 100) - p0) / p0) * 100;
      return near2(a("mos"), mos) && Math.abs(profitAt(p.Q * (1 - mos / 100))) < 1e-6 * p.Q * m + 1e-6 &&
        near2(a("dol"), dol) && near2(a("rise"), rise);
    }
    case "be-mix": {
      const A = a("units-a");
      const B = a("units-b");
      if (!Number.isInteger(A) || !Number.isInteger(B) || A <= 0 || A % p.ra !== 0 || A * p.rb !== B * p.ra) return false;
      const n = A / p.ra;
      // Profit of n sets from per-product totals, in cents.
      const profitC = (k) => k * p.ra * (p.Pa - p.Ca) + k * p.rb * (p.Pb - p.Cb) - 100 * p.F;
      if (!(profitC(n) >= 0 && profitC(n - 1) < 0)) return false;
      const setM = p.ra * (p.Pa - p.Ca) + p.rb * (p.Pb - p.Cb);
      if (!ceilSafe((100 * p.F) / setM)) return false;
      const totalRev = p.ra * p.Pa + p.rb * p.Pb;
      const totalVar = p.ra * p.Ca + p.rb * p.Cb;
      return near2(a("avg"), (totalRev - totalVar) / (p.ra + p.rb) / 100);
    }
    case "ue-churn": {
      const gp = (p.feeC * p.g) / 10000;
      // Highest churn: at that churn, LTV ÷ CAC equals the target exactly.
      const c = a("churn");
      const maxC = (100 * gp) / (p.CAC * p.t);
      if (!near2(c, maxC) || Math.abs(gp / (maxC / 100) / p.CAC - p.t) > 1e-9) return false;
      // Payback months in integers: x × fee × margin ≥ CAC × 10000.
      const x = a("payback");
      const per = p.feeC * p.g;
      if (!(Number.isInteger(x) && x * per >= p.CAC * 10000 && (x - 1) * per < p.CAC * 10000) || !ceilSafe((p.CAC * 10000) / per)) return false;
      const ratio = gp / (p.cur / 100) / p.CAC;
      if (Math.abs(ratio - p.t) < 0.02 || Math.abs(p.cur - maxC) < 0.1) return false;
      return ch("rec") === (ratio >= p.t ? HEALTHY : UNHEALTHY);
    }
    case "ue-blend": {
      const ltv = ((p.feeC / 100) * (p.g / 100)) * (100 / p.c);
      const n = p.nA + p.nB;
      const s = p.SA + p.SB;
      if (!near2(a("cac"), s / n) || !near2(a("ratio"), (ltv * n) / s)) return false;
      const ra = ltv / (p.SA / p.nA);
      const rb = ltv / (p.SB / p.nB);
      if (Math.abs(ra - HEALTHY_MIN) < 0.05 || Math.abs(rb - HEALTHY_MIN) < 0.05) return false;
      const want = ra < HEALTHY_MIN && rb < HEALTHY_MIN ? BOTH : ra < HEALTHY_MIN ? p.chA : rb < HEALTHY_MIN ? p.chB : NEITHER;
      return ch("channel") === want;
    }
    case "inv-annuity": {
      // Discount factors summed year by year (not the closed form).
      let af = 0;
      for (let t = 1; t <= p.n; t++) af += 1 / Math.pow(1 + p.r / 100, t);
      if (!near2(a("flow"), p.C / af)) return false;
      const npv = pvOf(Array(p.n).fill(p.E), p.r) - p.C;
      if (!near2(a("npv"), npv) || Math.abs(npv) < 0.5) return false;
      return ch("rec") === (npv > 0 ? INVEST : PASS);
    }
    case "inv-compare": {
      const flowsOf = (o) => Array.from({ length: o.n }, (_, i) => o.f + (i === o.n - 1 ? o.R : 0));
      const na = pvOf(flowsOf(p.a), p.r) - p.a.C;
      const nb = pvOf(flowsOf(p.b), p.r) - p.b.C;
      if (!near2(a("npv-a"), na) || !near2(a("npv-b"), nb)) return false;
      if (Math.abs(na) < 1 || Math.abs(nb) < 1 || Math.abs(na - nb) < 1) return false;
      const want = na <= 0 && nb <= 0 ? NEITHER : na > nb ? OPT_A : OPT_B;
      return ch("rec") === want;
    }
    case "inv-dpay": {
      if (!near2(a("pv"), pvOf(p.flows, p.r))) return false;
      // Compare in future value at year k: Σ cf_t (1+r)^(k-t) against cost × (1+r)^k.
      const f = 1 + p.r / 100;
      let dp = 0;
      for (let k = 1; k <= p.flows.length; k++) {
        let fv = 0;
        for (let t = 1; t <= k; t++) fv += p.flows[t - 1] * Math.pow(f, k - t);
        const costFv = p.C * Math.pow(f, k);
        if (Math.abs(fv - costFv) < Math.pow(f, k)) return false; // within $1 (today's money) of the cost
        if (!dp && fv >= costFv) dp = k;
      }
      if (!dp || a("payback") !== dp) return false;
      return ch("rec") === (dp <= p.maxY ? INVEST : PASS);
    }
    case "pr-elastic": {
      const m = p.Pc - p.Cc;
      const newPc = (p.Pc * (100 + (p.raise ? p.u : -p.u))) / 100;
      const m2 = newPc - p.Cc;
      if (!(m > 0 && m2 > 0)) return false;
      // Threshold: the sales change x% at which new profit equals current profit (residual form).
      const x = a("threshold");
      const exact = (Math.abs(m - m2) / m2) * 100;
      const res = (100 + (p.raise ? -x : x)) * m2 - 100 * m;
      if (!near2(x, exact) || Math.abs(res) > 0.005 * m2 + 1e-6) return false;
      if (Math.abs(exact - p.e) < 0.5) return false;
      const q2 = (p.Q * (100 + (p.raise ? -p.e : p.e))) / 100;
      const pNow = p.Q * m - 100 * p.F;
      const pNew = q2 * m2 - 100 * p.F;
      return ch("rec") === (pNew > pNow ? (p.raise ? "Raise the price" : "Cut the price") : KEEP_PRICE);
    }
    case "pr-special": {
      // Simulate the month with and without the order (cents).
      if (!(p.N <= p.cap && p.Q <= p.cap)) return false;
      const without = p.Q * (p.Pc - p.Cc);
      const withC = (offer) => Math.min(p.Q, p.cap - p.N) * (p.Pc - p.Cc) + p.N * (offer - p.Cc) - 100 * p.X;
      const diff = withC(p.Oc) - without;
      if (!near2(a("gain"), diff / 100) || Math.abs(diff) < 100) return false;
      const mc = centsOf(a("min"));
      if (!(withC(mc) - without >= 0 && withC(mc - 1) - without < 0)) return false;
      const lostC = without - Math.min(p.Q, p.cap - p.N) * (p.Pc - p.Cc);
      if (!ceilSafe((p.N * p.Cc + lostC + 100 * p.X) / p.N)) return false;
      return ch("rec") === (diff > 0 ? ACCEPT : REJECT);
    }
    case "iv-discount": {
      const U = p.Uc / 100;
      const H = (p.h / 100) * U;
      const v = (2 * p.D * p.S) / H;
      let Q = 1;
      while ((Q + 0.5) * (Q + 0.5) < v) Q++;
      if (Math.abs(Math.sqrt(v) - Math.round(Math.sqrt(v)) ) > 0.48 || p.Qmin <= Q) return false;
      // Cost per order cycle (buy Q, place one order) × cycles a year, plus holding on average stock.
      const yearly = (q, price) => (p.D / q) * (p.S + q * price) + (q / 2) * (p.h / 100) * price;
      const cE = yearly(Q, U);
      const cD = yearly(p.Qmin, U * (100 - p.d) / 100);
      if (!near2(a("eoq-cost"), cE) || !near2(a("disc-cost"), cD) || Math.abs(cE - cD) < 1) return false;
      return ch("rec") === (cD < cE ? TAKE_DISC : ORDER_EOQ);
    }
    case "iv-back": {
      const H = p.Hc / 100;
      const S = a("order-cost");
      // Substitute back: the EOQ formula with the candidate order cost must give the stated EOQ.
      const exactS = (p.Q * p.Q * H) / (2 * p.D);
      if (!(exactS >= 1) || !near2(S, exactS) || Math.abs(Math.sqrt((2 * p.D * S) / H) - p.Q) > 0.5) return false;
      const orders = p.D / p.Q;
      if (!near2(a("orders"), orders)) return false;
      return near2(a("total"), orders * exactS + (p.Q / 2) * H);
    }
    case "hr-sales": {
      const M = (p.salary * (100 + p.o)) / 1200;
      if (!near2(a("cost"), M)) return false;
      // Whole dollars of sales x: 12·x·g·T ≥ salary·(100 + o)·T + 1200·F, and x - 1 falls short.
      const x = a("sales");
      const need = p.salary * (100 + p.o) * p.T + 1200 * p.F;
      if (!(Number.isInteger(x) && 12 * x * p.g * p.T >= need && 12 * (x - 1) * p.g * p.T < need)) return false;
      if (!ceilSafe(need / (12 * p.g * p.T)) || Math.abs(p.E - x) < 1) return false;
      return ch("rec") === (p.E >= x ? HIRE : NO_HIRE);
    }
    case "hr-contract": {
      const total = p.salary * (100 + p.o) + 100 * p.F; // employee cost × 1200
      const e = a("employee");
      const h = a("hours");
      if (!near2(e, total / 1200) || Math.abs(e * 1200 - total) > 0.005 * 1200 + 1e-6) return false;
      if (!near2(h, total / (1200 * p.R)) || Math.abs(h * p.R * 1200 - total) > 0.005 * p.R * 1200 + 1e-6) return false;
      const contractor = p.Hm * p.R * 1200;
      if (Math.abs(contractor - total) < p.R * 1200) return false; // at least an hour from break-even
      return ch("rec") === (contractor > total ? HIRE : CONTRACT);
    }
    case "be-chart": {
      // Read everything off the chart's own data (not from params), and check it sits on gridlines.
      const v = sanitizeVisual(visualFor(question, "break-even", "expert"));
      if (!v || v.kind !== "line" || v.showValues || v.series.length !== 2) return false;
      const ax = visualAxes(v);
      const onX = (x) => ax.x.ticks.some((t) => Math.abs(t - x) < 1e-6);
      const onY = (y) => ax.y.ticks.some((t) => Math.abs(t - y) < 1e-6);
      const [rev, cost] = v.series;
      const xe = rev.points[1][0];
      if (rev.points[0][0] !== 0 || rev.points[0][1] !== 0 || cost.points[0][0] !== 0 || cost.points[1][0] !== xe) return false;
      const sR = rev.points[1][1] / xe;
      const F = cost.points[0][1];
      const m = sR - (cost.points[1][1] - F) / xe;
      if (!(m > 0.01)) return false;
      const N = Math.round((F / m) * 1e6) / 1e6;
      if (!Number.isInteger(N) || Math.abs(N - p.N) > 1e-6 || Math.abs(F - p.F) > 1e-6) return false;
      const R = sR * N;
      if (!(onX(N) && onY(F) && onY(R) && onX(xe))) return false;
      const mos = ((p.D - N) / p.D) * 100;
      if (Math.abs(mos - p.T) < 2 || Math.abs(p.Q - N) < 1) return false;
      if (!near2(a("price"), sR) || !near2(a("profit"), p.Q * m - F)) return false;
      if (showsHidden(question, [F, N, R, sR, sR - m, m])) return false;
      return ch("rec") === (mos >= p.T ? YES : NO);
    }
    case "inv-chart": {
      const v = sanitizeVisual(visualFor(question, "investment", "expert"));
      if (!v || v.kind !== "bar" || v.showValues || v.series.length !== 1 || v.series[0].values.length !== 6) return false;
      const ax = visualAxes(v);
      const vals = v.series[0].values;
      if (!vals.every((y) => y !== null && ax.y.ticks.some((t) => Math.abs(t - y) < 1e-6))) return false;
      const C = -vals[0];
      const flows = vals.slice(1);
      if (!(C > 0) || !flows.every((f) => f > 0) || C !== p.C || flows.some((f, i) => f !== p.flows[i])) return false;
      const npv = pvOf(flows, p.r) - C;
      let cum = -C;
      let pb = 0;
      flows.forEach((f, i) => {
        cum += f;
        if (!pb && cum >= 0) pb = i + 1;
      });
      if (!pb || Math.abs(npv) < 0.5 || !near2(a("npv"), npv) || a("payback") !== pb) return false;
      if (showsHidden(question, [C, ...flows, npv])) return false;
      return ch("rec") === (pb <= p.maxY && npv > 0 ? INVEST : PASS);
    }
    default:
      return false;
  }
}

// A few draws land on an ill-posed 2-decimal answer: the exact value sits on a half cent
// (e.g. 46.06 × 35% × 35 = 564.235), so 564.23 and 564.24 would both be right, and verify()
// rejects it. Redraw from the same rng until verify() accepts: every seed that was already well
// posed gives exactly the same question as before, and the others stay reproducible from the seed.
const ownAnswer = (q) => (q.answerType === "multi" ? Object.fromEntries(q.parts.map((p) => [p.id, p.answer])) : q.answer);

function generateBase({ subtopic, difficulty, rng }) {
  if (difficulty === "expert") return generateExpert(subtopic, rng);
  let q;
  for (let t = 0; t < 10; t++) {
    q = withHints(withGiven(generateRaw(subtopic, difficulty, rng)));
    if (verify(q, ownAnswer(q)) === true) return q;
  }
  return q;
}

// Adds the question visual (ticket 026) after the question is made: built from params only, no rng.
export function generate(args) {
  const q = generateBase(args);
  const visual = visualFor(q, args.subtopic, args.difficulty);
  return visual ? { ...q, visual } : q;
}

// ---------------------------------------------------------------------------------------------
// Independent check. Break-even units are checked by plugging them back in (enough units cover
// the costs, one fewer does not), in whole cents. Other answers are substituted back into the
// defining relation and the residual is compared with 0.005 × (how strongly it reacts to the
// answer). NPV is rebuilt by discounting backwards year by year. Option questions recompute
// both profits from revenue and total cost.
//
// Multi-part questions: `answer` is { [partId]: value }. Every number part goes through the same
// checks as a single question, and every Recommendation is recomputed from the scenario values
// (never from the submitted calculation), with a guard band around its threshold.
export function verify(question, answer) {
  const p = question && question.params;
  if (p && typeof p.x === "string") return verifyExpert(question, answer);
  if (!p || !p.values) return false; // regenerate from the seed to get params back
  const k = p.values;

  if (question.answerType === "multi" || p.multi) return verifyMulti(question, answer);

  if (p.fmt === "choice") {
    const labels = LABELS[p.kind];
    const ch = question.choices;
    if (!labels || !Array.isArray(ch) || ch.length !== 3 || new Set(ch).size !== 3) return false;
    if (!ch.includes(labels[0]) || !ch.includes(labels[1]) || !ch.includes(SAME)) return false;
    const g = optionProfitsC(p.kind, k);
    if (!g || !g.every(Number.isFinite)) return false;
    const expected = g[0] > g[1] ? labels[0] : g[1] > g[0] ? labels[1] : SAME;
    return String(answer) === expected;
  }

  if (question.answerType === "choice") {
    const ch = question.choices;
    if (!Array.isArray(ch) || ch.length !== 4 || new Set(ch).size !== 4) return false;
    if (!ch.includes(String(answer))) return false;
  }

  if (p.fmt === "2dp" && !wellPosed2dp(p.kind, k, question.answer)) return false;
  return verifyValue(p.kind, p.fmt, k, answer);
}

// A 2-decimal question is only well posed when exactly one 2-decimal answer passes: if the exact
// value sits on a half cent, both neighbours would, so reject it (the engine regenerates).
function wellPosed2dp(kind, k, own) {
  const a = Number(own);
  if (!Number.isFinite(a)) return false;
  for (const d of [-0.01, 0.01]) {
    if (verifyValue(kind, "2dp", k, Math.round((a + d) * 100) / 100)) return false;
  }
  return true;
}

function verifyMulti(question, answer) {
  const p = question.params;
  const k = p.values;
  const parts = question.parts;
  const specs = p.parts;
  if (question.answerType !== "multi" || !p.multi || !Array.isArray(parts) || !Array.isArray(specs)) return false;
  if (parts.length < 2 || parts.length > 4 || parts.length !== specs.length) return false;
  if (!answer || typeof answer !== "object" || Array.isArray(answer)) return false;
  if (Object.keys(answer).length !== parts.length) return false;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const spec = specs[i];
    if (!part || !spec || part.id !== spec.id || !Object.prototype.hasOwnProperty.call(answer, spec.id)) return false;
    const value = answer[spec.id];
    if (spec.rec) {
      if (part.answerType !== "choice" || !recOk(spec.rec, p.kind, k, part.choices, value)) return false;
    } else {
      if (part.answerType !== "number" || !verifyValue(spec.kind, spec.fmt, k, value)) return false;
      if (spec.fmt === "2dp" && !wellPosed2dp(spec.kind, k, part.answer)) return false;
    }
  }
  return true;
}

// The one right Recommendation, recomputed from the values; null inside a guard band where
// rounding could blur the rule (the generator never produces those).
function recExpected(rec, kind, k) {
  switch (rec) {
    case "pricing": {
      const g = optionProfitsC(kind, k);
      if (!g || !g.every(Number.isFinite)) return null;
      const labels = LABELS[kind];
      return g[0] > g[1] ? labels[0] : g[1] > g[0] ? labels[1] : SAME;
    }
    case "demand-units": {
      // Expected demand D covers the need iff D × margin ≥ fixed (+ target), in whole cents.
      let marginC, needC;
      if (kind === "price-change") {
        marginC = Math.round((toC(k.P) * (100 + k.u)) / 100) - toC(k.C);
        needC = toC(k.F);
      } else {
        const costC = k.costs ? k.costs.reduce((s, c) => s + toC(c), 0) : toC(k.C);
        marginC = toC(k.P) - costC;
        needC = toC(k.F) + (kind === "target-units" ? toC(k.T) : 0);
      }
      if (!(marginC > 0 && needC > 0 && Number.isInteger(k.D) && k.D > 0)) return null;
      return k.D * marginC >= needC ? YES : NO;
    }
    case "demand-revenue": {
      // Sales S break even iff S × r% ≥ F.
      if (!(k.S > 0 && k.r > 0)) return null;
      const diff = k.S * k.r - 100 * k.F;
      if (Math.abs(diff) < 1e-6 * k.r) return YES;
      return diff > 0 ? YES : NO;
    }
    case "invest-npv": {
      const f = 1 + k.r / 100;
      const flows = investFlows(kind, k);
      if (!(f > 0) || !flows) return null;
      let v = 0;
      for (let i = flows.length - 1; i >= 0; i--) v = (v + flows[i]) / f;
      const npv = v - k.cost;
      if (Math.abs(npv) < 0.5) return null;
      return npv > 0 ? INVEST : PASS;
    }
    case "invest-roi": {
      const cost = k.costs.reduce((s, c) => s + c, 0);
      if (!(cost > 0) || !Number.isFinite(k.hurdle)) return null;
      const gainPct = ((investReturn(kind, k) - cost) * 100) / cost;
      if (Math.abs(gainPct - k.hurdle) < 0.5) return null;
      return gainPct >= k.hurdle ? INVEST : PASS;
    }
    case "invest-payback": {
      if (kind === "payback-uneven") {
        // payback ≤ limit ⇔ the net cash earned by the limit (part-years evenly) covers the cost
        if (!Number.isFinite(k.maxYears) || !Array.isArray(k.flows)) return null;
        const t = k.maxYears;
        let got = 0;
        for (let i = 0; i < k.flows.length; i++) got += (k.flows[i] - k.upkeep) * Math.max(0, Math.min(1, t - i));
        const slack = got - k.cost;
        if (Math.abs(slack) < 0.05 * Math.min(...k.flows.map((x) => x - k.upkeep))) return null;
        return slack > 0 ? INVEST : PASS;
      }
      const net = (k.monthly ? k.inflow * 12 : k.inflow) - k.upkeep;
      if (!(net > 0) || !Number.isFinite(k.maxYears)) return null;
      // payback ≤ limit ⇔ cost ≤ limit × net
      const slack = k.maxYears * net - k.cost;
      if (Math.abs(slack) < 0.05 * net) return null;
      return slack > 0 ? INVEST : PASS;
    }
    case "health": {
      let ltv, cac;
      if (kind === "ltv-cac") {
        ltv = k.Y !== undefined ? k.Y * k.y : k.X * k.k * k.y;
        cac = k.CAC;
      } else {
        if (!(k.c > 0)) return null;
        ltv = (k.fee * k.g) / k.c;
        cac = k.CAC;
      }
      if (!(cac > 0) || !Number.isFinite(ltv)) return null;
      const ratio = ltv / cac;
      const gap = ratio - HEALTHY_MIN;
      if (Math.abs(gap) <= 1e-9) return HEALTHY; // exactly the threshold: "at least" includes it
      if (Math.abs(gap) < 0.02) return null;
      return gap > 0 ? HEALTHY : UNHEALTHY;
    }
    case "reorder-now": {
      if (!(k.W > 0 && Number.isInteger(k.onHand))) return null;
      return k.onHand <= ropOf(k) ? YES : NO;
    }
    case "batch-size": {
      if (!(k.Q > 0)) return null;
      const order = (k.D * k.S) / k.Q;
      const hold = (k.Q * k.H) / 2;
      if (Math.abs(order - hold) < 0.05 * Math.max(order, hold)) return null;
      return hold > order ? SMALLER : LARGER;
    }
    case "eoq-keep": {
      if (!(k.H > 0 && k.N > 0)) return null;
      const gap = Math.abs(k.N / Math.sqrt((2 * k.D * k.S) / k.H) - 1);
      if (Math.abs(gap - 0.1) < 0.02) return null;
      return gap <= 0.1 ? KEEP : SWITCH;
    }
    case "eoq-switch": {
      if (!(k.H > 0 && k.N > 0 && k.T > 0)) return null;
      const save = invCost(k, k.N) - invCost(k, eoqOf(k));
      if (Math.abs(save - k.T) < 1) return null;
      return save >= k.T ? SWITCH : KEEP;
    }
    case "hire": {
      // Rebuilt in whole cents where possible: cost × 1200 = salary × (100 + overhead).
      const cost = hireCostOf(k);
      if (!(cost > 0)) return null;
      if (kind === "hire-cost") {
        if (Math.abs(k.G - cost) < 0.01 * cost) return null;
        return k.G >= cost ? HIRE : NO_HIRE;
      }
      const net = (k.R * k.g) / 100 - cost;
      if (kind === "hire-net") {
        if (Math.abs(net) < 0.5) return null;
        return net > 0 ? HIRE : NO_HIRE;
      }
      if (kind === "hire-ramp") {
        // the running total crosses zero at x months: tr × cost + F = (x − tr) × net + … ⇔ x = (F + tr × profit) ÷ net
        if (!(net > 0 && k.T > 0)) return null;
        const x = (k.F + (k.tr * k.R * k.g) / 100) / net;
        if (Math.abs(x - k.T) < 0.1) return null;
        return x <= k.T ? HIRE : NO_HIRE;
      }
      if (kind === "hire-payback") {
        if (!(net > 0 && k.T > 0)) return null;
        const x = k.F / net;
        if (Math.abs(x - k.T) < 0.1) return null;
        return x <= k.T ? HIRE : NO_HIRE;
      }
      return null;
    }
    default:
      return null;
  }
}

// Investment cash flows (end of each year) and total undiscounted return, rebuilt year by year from
// the stated values for the hard kinds (growth applied one year at a time, the sale value added last).
function investFlows(kind, k) {
  if (kind === "npv-build") {
    if (!(k.first > 0)) return null;
    const out = [];
    let cf = k.first;
    for (let i = 0; i < 3; i++) {
      out.push(cf + (i === 2 ? k.resale : 0));
      cf += (cf * k.growth) / 100;
    }
    return out;
  }
  return Array.isArray(k.flows) ? k.flows : null;
}
function investReturn(kind, k) {
  if (kind === "roi-grow") {
    let total = k.resale;
    let y = k.first;
    for (let i = 0; i < k.years; i++) {
      total += y;
      y += k.rise;
    }
    return total;
  }
  return k.yearly * k.years + k.resale;
}

function recOk(rec, kind, k, choices, value) {
  const want =
    NEW_REC_CHOICES[rec] ? NEW_REC_CHOICES[rec]
    : rec === "pricing" ? (LABELS[kind] ? [...LABELS[kind], SAME] : null)
      : rec === "health" ? REC_CHOICES.health
        : rec.startsWith("invest-") ? REC_CHOICES.invest
          : REC_CHOICES.demand;
  if (!want || !Array.isArray(choices) || choices.length !== want.length) return false;
  if (new Set(choices).size !== want.length || !want.every((c) => choices.includes(c))) return false;
  const expected = recExpected(rec, kind, k);
  return expected !== null && String(value) === expected;
}

// Checks one numeric answer for a question kind (shared by single questions and multi parts).
function verifyValue(kind, fmt, k, answer) {
  if (answer === "" || answer === null || answer === undefined) return false;
  const x = Number(answer);
  if (!Number.isFinite(x)) return false;

  // Smallest whole number of units whose margin covers `needC`: x covers it, x - 1 does not.
  const coversExactly = (marginC, needC) =>
    marginC > 0 && needC > 0 && Number.isInteger(x) && x * marginC >= needC && (x - 1) * marginC < needC;

  let residual, sens;
  switch (kind) {
    case "units": {
      const costC = k.costs ? k.costs.reduce((s, c) => s + toC(c), 0) : toC(k.C);
      return coversExactly(toC(k.P) - costC, toC(k.F));
    }
    case "target-units": {
      const costC = k.costs.reduce((s, c) => s + toC(c), 0);
      return coversExactly(toC(k.P) - costC, toC(k.F) + toC(k.T));
    }
    case "price-change": {
      const newPriceC = Math.round((toC(k.P) * (100 + k.u)) / 100);
      return coversExactly(newPriceC - toC(k.C), toC(k.F));
    }
    case "revenue": {
      // x must be a whole number of units times the price, and those units must just break even.
      const P = toC(k.P);
      if (!(P > 0) || (fmt === "int" && !Number.isInteger(x))) return false;
      const units = Math.round((x * 100) / P);
      if (Math.abs(x * 100 - units * P) > 0.5 + 1e-6) return false;
      const mC = P - toC(k.C);
      return mC > 0 && units * mC >= toC(k.F) && (units - 1) * mC < toC(k.F);
    }
    case "revenue-ratio": // x × r% = F
      residual = x * k.r - 100 * k.F;
      sens = k.r;
      break;
    case "target-revenue": {
      // contribution earned on revenue x is x × margin / price; it must cover fixed + target
      const P = toC(k.P);
      const mC = P - toC(k.C);
      if (!(P > 0 && mC > 0)) return false;
      residual = x * mC - (k.F + k.T) * P;
      sens = mC;
      break;
    }
    case "cm-ratio": {
      // price × (1 - x/100) = variable cost
      const C = k.costs.reduce((s, c) => s + c, 0);
      if (!(k.P > 0)) return false;
      residual = k.P * (100 - x) - 100 * C;
      sens = k.P;
      break;
    }
    case "ltv":
      if (!(k.k > 0 && k.y > 0)) return false;
      if (k.g === undefined) {
        residual = x / (k.k * k.y) - k.X; // back to profit per order
        sens = 1 / (k.k * k.y);
      } else {
        residual = (x * 100) / (k.k * k.y) - k.A * k.g; // back to margin on one order
        sens = 100 / (k.k * k.y);
      }
      break;
    case "ltv-total": // LTV part of an LTV:CAC multi-part question, rebuilt from its inputs
      residual = x - (k.Y !== undefined ? k.Y * k.y : k.X * k.k * k.y);
      sens = 1;
      break;
    case "ltv-cac": {
      const ltv = k.Y !== undefined ? k.Y * k.y : k.X * k.k * k.y;
      if (!(k.CAC > 0)) return false;
      residual = x * k.CAC - ltv;
      sens = k.CAC;
      break;
    }
    case "churn-ltv": // LTV × churn = monthly fee × margin
      if (!(k.c > 0)) return false;
      residual = x * k.c - k.fee * k.g;
      sens = k.c;
      break;
    case "churn-ratio":
      if (!(k.c > 0 && k.CAC > 0)) return false;
      residual = x * k.CAC * k.c - k.fee * k.g;
      sens = k.CAC * k.c;
      break;
    case "max-cac":
      if (!(k.c > 0 && k.t > 0)) return false;
      residual = x * k.t * k.c - k.fee * k.g;
      sens = k.t * k.c;
      break;
    case "roi":
    case "roi-grow": {
      // total cost × (1 + x/100) = total return
      const cost = k.costs.reduce((s, c) => s + c, 0);
      if (!(cost > 0)) return false;
      residual = cost * (100 + x) - 100 * investReturn(kind, k);
      sens = cost;
      break;
    }
    case "payback-uneven": {
      // run the years: whole years at their own net, then the part of the next year x reaches
      if (!Array.isArray(k.flows) || !(x > 0) || x > k.flows.length) return false;
      const yr = Math.min(Math.floor(x), k.flows.length - 1);
      let got = 0;
      for (let i = 0; i < yr; i++) got += k.flows[i] - k.upkeep;
      const netY = k.flows[yr] - k.upkeep;
      if (!(netY > 0)) return false;
      residual = got + (x - yr) * netY - k.cost;
      sens = netY;
      break;
    }
    case "payback": {
      // x years of net inflow repay the cost
      const net = (k.monthly ? k.inflow * 12 : k.inflow) - k.upkeep;
      if (!(net > 0)) return false;
      residual = x * net - k.cost;
      sens = net;
      break;
    }
    case "npv":
    case "npv-build": {
      // Horner: ((cf3 / f + cf2) / f + cf1) / f - cost
      const f = 1 + k.r / 100;
      const flows = investFlows(kind, k);
      if (!(f > 0) || !flows) return false;
      let v = 0;
      for (let i = flows.length - 1; i >= 0; i--) v = (v + flows[i]) / f;
      residual = x - (v - k.cost);
      sens = 1;
      break;
    }
    case "reorder-point": {
      // x - safety stock is the smallest whole number covering demand over lead + safety days
      if (!(k.W > 0) || !Number.isInteger(x)) return false;
      const need = k.A * (k.L + k.sd);
      const q = x - k.ss;
      return q >= 0 && q * k.W >= need && (q - 1) * k.W < need;
    }
    case "order-cost": // ordering cost × order size = demand × cost per order
      residual = x * k.Q - k.D * k.S;
      sens = k.Q;
      break;
    case "hold-cost": // holding cost × 2 = order size × holding cost per unit
      residual = x * 2 - k.Q * k.H;
      sens = 2;
      break;
    case "inv-costs":
      if (!(k.Q > 0)) return false;
      residual = x * k.Q - (k.D * k.S + (k.Q * k.Q * k.H) / 2);
      sens = k.Q;
      break;
    case "eoq": {
      // nearest whole unit: (x - 0.5)^2 < 2DS/H < (x + 0.5)^2
      if (!(k.H > 0) || !Number.isInteger(x) || x < 1) return false;
      const v = (2 * k.D * k.S) / k.H;
      return (x - 0.5) * (x - 0.5) < v && v < (x + 0.5) * (x + 0.5);
    }
    case "eoq-cost": {
      // cost at the rounded EOQ, with the EOQ found by search rather than sqrt
      if (!(k.H > 0 && k.D > 0 && k.S > 0)) return false;
      const v = (2 * k.D * k.S) / k.H;
      let Q = 1;
      while ((Q + 0.5) * (Q + 0.5) < v) Q++;
      residual = x * Q - (k.D * k.S + (Q * Q * k.H) / 2);
      sens = Q;
      break;
    }
    case "hire-cost": // monthly cost × 1200 = salary × (100 + overhead %)
      residual = x * 1200 - k.salary * (100 + k.o);
      sens = 1200;
      break;
    case "hire-net": // (net + cost) × 100 = sales × margin
      residual = (x + (k.salary * (100 + k.o)) / 1200) * 100 - k.R * k.g;
      sens = 100;
      break;
    case "hire-ramp": {
      // simulate month by month: the first month the running total reaches zero
      if (!Number.isInteger(x) || x < 1) return false;
      const cost = (k.salary * (100 + k.o)) / 1200;
      const profit = (k.R * k.g) / 100;
      let total = -k.F;
      for (let m = 1; m <= 240; m++) {
        total += (m > k.tr ? profit : 0) - cost;
        if (total >= -1e-6) return x === m;
      }
      return false;
    }
    case "hire-payback": {
      // whole months: x months of net gain cover the up-front cost, x - 1 do not
      const net = (k.R * k.g) / 100 - (k.salary * (100 + k.o)) / 1200;
      if (!(net > 0) || !Number.isInteger(x)) return false;
      return x * net >= k.F && (x - 1) * net < k.F;
    }
    case "price-ab":
    case "price-raise":
    case "make-buy":
    case "suppliers":
    case "price-ab-fixed":
    case "make-buy-cap":
    case "suppliers-min": {
      const g = optionProfitsC(kind, k);
      if (!g || !g.every(Number.isFinite)) return false;
      residual = x * 100 - Math.abs(g[0] - g[1]);
      sens = 100;
      break;
    }
    default:
      return false;
  }
  if (!Number.isFinite(residual)) return false;
  if (fmt === "2dp") return Math.abs(residual) <= 0.005 * sens + 1e-6;
  return Number.isInteger(x) && Math.abs(residual) <= 1e-6 * Math.max(1, sens);
}
