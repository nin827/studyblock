// Game Probability generator. Uses only the seeded rng passed in by the engine.
// Answer formats:
//   percentages  a number without the % sign, rounded to 2 decimal places (tolerance 0.005)
//   other values rounded to 2 decimal places (damage, DPS, gold, expected pulls), or a whole
//                number where the prompt says so (tries needed, average tries for a 1-in-k drop)
// verify() never reuses generate()'s closed forms. It rebuilds each situation from params and
// works it out another way: a try-by-try distribution of the number of drops (binomial DP),
// enumerating every hit/miss sequence, expanding a loot table into weight "tickets", counting 100 × 100
// equally likely hit/crit outcomes, or stepping through a pity counter pull by pull.

// ---------------------------------------------------------------------------------------------
// Shared helpers

// Rounding half away from zero and intermediate numbers (up to 4 dp, never "-0") come from mathutil.
import { fmtNum, round2, roundingInput } from "../../js/lib/mathutil.js";

function fmt2(n) {
  const r = round2(n);
  return (Object.is(r, -0) ? 0 : r).toFixed(2);
}

const num = (n) => fmtNum(n);

// True when n sits (almost) exactly on a 2-decimal rounding boundary, where float noise could flip it.
const nearHalf = (n) => Math.abs(Math.abs(n * 100) % 1 - 0.5) < 1e-6;
const okPct = (x) => x >= 0.5 && x <= 99.5 && !nearHalf(x);

const sum = (arr) => arr.reduce((s, x) => s + x, 0);
const andList = (arr) => (arr.length <= 1 ? arr.join("") : `${arr.slice(0, -1).join(", ")} and ${arr[arr.length - 1]}`);
const pct = (x) => `${num(x)}%`;
// "a 5% chance", "an 8% chance", "an 11% chance": the article follows how the number is said.
const aN = (x) => (/^(8|11(\D|$)|18(\D|$))/.test(num(x)) ? "an" : "a");
const aWord = (w) => (/^[AEIOU]/i.test(w) ? "an" : "a");

const PCT = " Answer as a percentage without the % sign, rounded to 2 decimal places.";
const DP2 = " Round to 2 decimal places.";
const WHOLE = " Give a whole number.";

// "≈ 40.1263, which rounds to **40.13**" or "= **40.13**".
function result(exact, rounded = true, suffix = "") {
  if (!rounded) return `= **${exact}${suffix}**`;
  const shown = fmt2(exact);
  if (Math.abs(exact - Number(shown)) < 1e-9) return `= **${shown}${suffix}**`;
  return `≈ ${roundingInput(exact)}${suffix}, which rounds to **${shown}${suffix}**`;
}

// 4 distinct numeric choices: the answer + 3 plausible mistakes, topped up with nearby values.
function numChoices(correct, cands, rounded, rng, { lo = 0, hi = Infinity } = {}) {
  const f = (v) => (rounded ? fmt2(v) : String(Math.round(v)));
  const answer = f(correct);
  const seen = new Set([answer]);
  const out = [];
  const add = (v) => {
    if (out.length >= 3 || !Number.isFinite(v)) return;
    if (!rounded && !Number.isInteger(v)) return;
    if (v <= lo || v >= hi) return;
    const s = f(v);
    if (seen.has(s)) return;
    seen.add(s);
    out.push(s);
  };
  cands.forEach(add);
  const step = rounded ? Math.max(0.5, round2(Math.abs(correct) * 0.1)) : Math.max(1, Math.round(Math.abs(correct) * 0.1));
  for (let k = 1; out.length < 3 && k < 200; k++) {
    add(correct + k * step);
    add(correct - k * step);
  }
  return { answer, choices: rng.shuffle([answer, ...out]) };
}

// A solved question becomes a typed number (70%) or a multiple-choice one (30%).
function finish(q, exact, rounded, cands, rng, bounds) {
  const params = { ...q.params, rounded };
  const tolerance = rounded ? 0.005 : 0;
  if (rng.next() < 0.3) {
    const { answer, choices } = numChoices(exact, cands, rounded, rng, bounds);
    return { ...q, answer, answerType: "choice", choices, tolerance, params };
  }
  return { ...q, answer: rounded ? round2(exact) : exact, answerType: "number", tolerance, params };
}

function numPart(id, label, ask, exact, rounded, hint) {
  return { id, label, ask, answerType: "number", answer: rounded ? round2(exact) : exact, tolerance: rounded ? 0.005 : 0, hint };
}

// Calls make() until it returns a question (it returns null to ask for a fresh draw).
function retry(make) {
  for (let i = 0; i < 80; i++) {
    const q = make();
    if (q) return q;
  }
  throw new Error("game-probability: could not draw a valid question");
}

function checkDifficulty(difficulty) {
  if (difficulty !== "easy" && difficulty !== "medium" && difficulty !== "hard") {
    throw new Error(`Unknown difficulty: ${difficulty}`);
  }
}

// ---------------------------------------------------------------------------------------------
// Drop rates

const BOSSES = ["the Frost Giant", "the Lich King", "a cave troll", "the Sand Wyrm", "a goblin chief", "the Ember Golem", "a swamp hydra", "the Shadow Knight"];
const DROPS = ["a rare mount", "a legendary sword", "a pet dragon", "an epic helmet", "a golden key", "a mythic ring", "a shiny skin", "a crafting gem"];
const EASY_P = [1, 2, 4, 5, 10, 20, 25, 50];
const MED_P = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20];

function genDrops(difficulty, rng) {
  return retry(() => {
    const boss = rng.pick(BOSSES);
    const drop = rng.pick(DROPS);
    let kind;
    if (difficulty === "easy") kind = rng.pick(["expTries", "none", "atLeast"]);
    else if (difficulty === "medium") kind = rng.pick(["afterMisses", "twoDrops", "firstOn", "expTries2"]);
    else kind = rng.pick(["smallestN", "exactlyK", "multi"]);

    const p = kind === "expTries" ? rng.pick(EASY_P) : difficulty === "easy" ? rng.pick([10, 20, 25, 30, 40, 50]) : rng.pick(MED_P);
    const q = 1 - p / 100;
    const intro = `Each time you defeat ${boss}, there is ${aN(p)} ${pct(p)} chance it drops ${drop}, independently of every other try.`;
    let prompt, exact, rounded = true, explanation, hints, cands, given, values, bounds = { lo: 0, hi: 100 };

    if (kind === "expTries" || kind === "expTries2") {
      exact = 100 / p;
      rounded = kind === "expTries2";
      if (!rounded && !Number.isInteger(exact)) return null;
      if (rounded && (Number.isInteger(exact) || nearHalf(exact))) return null;
      values = { p };
      prompt = `${intro} On average, how many tries does it take to get the drop?${rounded ? DP2 : WHOLE}`;
      explanation = `For a chance p on each try, the average number of tries until the first success is \`1 / p\`.\n\n\`1 / ${num(p / 100)} = 100 / ${num(p)}\` ${result(exact, rounded)}.`;
      hints = [
        `${aN(p) === "an" ? "An" : "A"} ${pct(p)} chance is ${num(p / 100)} as a decimal.`,
        `The average number of tries until the first success is 1 divided by the chance per try, written as a decimal: \`1 / (_pct/100)\`.${rounded ? " Then round to 2 decimal places." : ""}`,
      ];
      cands = [p, 100 - p, 50 / p, 200 / p, 100 / p + 1];
      bounds = { lo: 0, hi: Infinity };
      given = [{ label: "_pct", value: p }];
    } else if (kind === "none" || kind === "atLeast") {
      const n = difficulty === "easy" ? rng.int(2, 5) : rng.int(5, 40);
      const none = q ** n * 100;
      exact = kind === "none" ? none : 100 - none;
      if (!okPct(exact)) return null;
      values = { p, n };
      const ask = kind === "none" ? `no drop at all in ${n} tries` : `at least one drop in ${n} tries`;
      prompt = `${intro} What is the chance of getting ${ask}?${PCT}`;
      explanation =
        `One try misses with probability \`1 - ${num(p / 100)} = ${num(q)}\`.\n\n` +
        `All ${n} tries miss: \`${num(q)}^${n}\` ≈ ${(q ** n).toFixed(6)}.` +
        (kind === "atLeast" ? `\n\nAt least one drop is the opposite: \`1 - ${(q ** n).toFixed(6)}\` ≈ ${(1 - q ** n).toFixed(6)}.` : "") +
        `\n\nAs a percentage ${result(exact)}%.`;
      hints = [
        kind === "none"
          ? "The tries are independent, so the chance that every one of them misses is the miss chance multiplied by itself once per try."
          : `"At least one drop" is the opposite of "no drops at all", so P(at least one) = 1 - P(none).`,
        `One try misses with probability \`1 - _pct/100\` = ${num(q)}. All ${n} miss: \`(1 - _pct/100)^_n\`.`,
        kind === "none" ? "Multiply by 100 for a percentage and round to 2 decimal places." : "Subtract that from 1, multiply by 100 for a percentage, and round to 2 decimal places.",
      ];
      cands = kind === "none" ? [100 - none, (q * 100) / n, 100 - n * p] : [none, Math.min(n * p, 99), p, (1 - (p / 100) ** n) * 100];
      given = [{ label: "_pct", value: p }, { label: "_n", value: n }];
    } else if (kind === "afterMisses") {
      // Past misses do not matter: independent tries (a distractor value).
      const m = rng.int(2, 12);
      const n = rng.int(3, 15);
      exact = (1 - q ** n) * 100;
      if (!okPct(exact)) return null;
      values = { p, n, m };
      prompt = `${intro} You have already beaten it ${m} times without a drop. What is the chance of getting at least one drop in your **next** ${n} tries?${PCT}`;
      explanation =
        `The tries are independent, so the ${m} earlier misses change nothing.\n\n` +
        `All ${n} new tries miss: \`${num(q)}^${n}\` ≈ ${(q ** n).toFixed(6)}.\n\n` +
        `At least one drop: \`1 - ${(q ** n).toFixed(6)}\` ≈ ${(1 - q ** n).toFixed(6)}.\n\nAs a percentage ${result(exact)}%.`;
      hints = [
        "Each try is independent: what happened on earlier tries does not change the chance on later ones.",
        `Only the next ${n} tries matter. All of them miss with probability \`(1 - _pct/100)^_n\`.`,
        "Subtract that from 1, multiply by 100 for a percentage, and round to 2 decimal places.",
      ];
      cands = [(1 - q ** (m + n)) * 100, q ** n * 100, (1 - q ** m) * 100, Math.min(n * p, 99)];
      given = [{ label: "_pct", value: p }, { label: "_n", value: n }];
    } else if (kind === "twoDrops") {
      // One kill rolls two separate drops; combine them, then repeat over n kills.
      const r = rng.pick(MED_P.filter((x) => x !== p));
      const n = rng.int(2, 6);
      const missBoth = q * (1 - r / 100);
      exact = (1 - missBoth ** n) * 100;
      if (!okPct(exact)) return null;
      values = { p, r, n };
      const drop2 = rng.pick(DROPS.filter((d) => d !== drop));
      prompt = `Each time you defeat ${boss}, there is ${aN(p)} ${pct(p)} chance it drops ${drop}, and separately ${aN(r)} ${pct(r)} chance it drops ${drop2}. All the chances are independent. What is the chance of getting **at least one of the two** drops in ${n} kills?${PCT}`;
      explanation =
        `One kill misses both drops with probability \`${num(q)} × ${num(1 - r / 100)} = ${num(missBoth)}\`.\n\n` +
        `All ${n} kills miss both: \`${num(missBoth)}^${n}\` ≈ ${(missBoth ** n).toFixed(6)}.\n\n` +
        `At least one drop is the opposite: \`1 - ${(missBoth ** n).toFixed(6)}\`.\n\nAs a percentage ${result(exact)}%.`;
      hints = [
        "Start with one kill: the chance of missing the first drop times the chance of missing the second.",
        `Over ${n} kills, every kill must miss both: raise that to the power ${n}.`,
        "At least one drop is 1 minus that. Multiply by 100 for a percentage and round to 2 decimal places.",
      ];
      cands = [(1 - (q ** n) * 1) * 100, (1 - (1 - r / 100) ** n) * 100, (1 - (missBoth)) * 100, Math.min((p + r) * n, 99)];
      given = [{ label: "_p1", value: p }, { label: "_p2", value: r }, { label: "_n", value: n }];
    } else if (kind === "firstOn") {
      const k = rng.int(2, 8);
      exact = q ** (k - 1) * p;
      if (!okPct(exact)) return null;
      values = { p, k };
      prompt = `${intro} What is the chance that the first drop comes on exactly try number ${k}?${PCT}`;
      explanation =
        `The first ${k - 1} tries must miss and try ${k} must hit.\n\n` +
        `\`${num(q)}^${k - 1} × ${num(p / 100)}\` ≈ ${(exact / 100).toFixed(6)}.\n\nAs a percentage ${result(exact)}%.`;
      hints = [
        `"First drop on try ${k}" means tries 1 to ${k - 1} all miss, and try ${k} hits.`,
        `Multiply ${k - 1} miss chances (\`1 - _pct/100\` each) by one hit chance (\`_pct/100\`): \`(1 - _pct/100)^${k - 1} * _pct/100\`.`,
        "Multiply by 100 for a percentage and round to 2 decimal places.",
      ];
      cands = [q ** k * 100, p, q ** (k - 1) * 100, (1 - q ** k) * 100];
      given = [{ label: "_pct", value: p }, { label: "_k", value: k }];
    } else if (kind === "smallestN") {
      const T = rng.pick([50, 75, 80, 90, 95, 99]);
      const target = 1 - T / 100;
      const n = Math.ceil(Math.log(target) / Math.log(q));
      // Stay clear of thresholds where float noise could change n.
      if (!(n >= 2 && n <= 500) || Math.abs(q ** n - target) < 1e-9 || Math.abs(q ** (n - 1) - target) < 1e-9) return null;
      exact = n;
      rounded = false;
      values = { p, T };
      prompt = `${intro} What is the smallest number of tries that gives at least ${aN(T)} ${T}% chance of getting at least one drop?${WHOLE}`;
      explanation =
        `You need \`1 - ${num(q)}^n\` to be at least ${num(T / 100)}, so \`${num(q)}^n\` must be at most ${num(target)}.\n\n` +
        `Taking logs: \`n ≥ ln(${num(target)}) / ln(${num(q)})\` ≈ ${(Math.log(target) / Math.log(q)).toFixed(4)}.\n\n` +
        `Round **up** to a whole number of tries: **${n}**. (Check: ${n - 1} tries give ${((1 - q ** (n - 1)) * 100).toFixed(2)}%, ${n} tries give ${((1 - q ** n) * 100).toFixed(2)}%.)`;
      hints = [
        `After n tries, P(at least one drop) = \`1 - (1 - _pct/100)^n\`. You want it to be at least ${num(T / 100)}.`,
        `That means \`(1 - _pct/100)^n\` must be at most ${num(target)}. Take logs: \`n ≥ ln(${num(target)}) / ln(1 - _pct/100)\`. The inequality flips because ln of a number below 1 is negative.`,
        "Round up to the next whole number, since a fraction of a try isn't possible.",
      ];
      const naive = Math.round((T / p));
      cands = [n - 1, n + 1, naive, Math.round(100 / p)];
      bounds = { lo: 0, hi: Infinity };
      given = [{ label: "_pct", value: p }, { label: "_target", value: T }];
    } else if (kind === "exactlyK") {
      const n = rng.int(5, 20);
      const k = rng.int(1, 2);
      const C = k === 1 ? n : (n * (n - 1)) / 2;
      exact = C * (p / 100) ** k * q ** (n - k) * 100;
      if (!okPct(exact)) return null;
      values = { p, n, k };
      prompt = `${intro} What is the chance of getting exactly ${k === 1 ? "one drop" : "two drops"} in ${n} tries?${PCT}`;
      explanation =
        `Use the binomial formula: \`P = C(n, k) × p^k × (1 - p)^(n - k)\`.\n\n` +
        `There are \`C(${n}, ${k}) = ${C}\` ways to choose which ${k === 1 ? "try drops" : "two tries drop"}.\n\n` +
        `\`${C} × ${num(p / 100)}^${k} × ${num(q)}^${n - k}\` ≈ ${(exact / 100).toFixed(6)}.\n\nAs a percentage ${result(exact)}%.`;
      hints = [
        `One particular order (${k === 1 ? "drop on try 1, then misses" : "drops on tries 1 and 2, then misses"}) has probability \`(_pct/100)^${k} × (1 - _pct/100)^${n - k}\`.`,
        `The drop${k === 1 ? "" : "s"} can be on any ${k === 1 ? "one" : "two"} of the ${n} tries: there are C(${n}, ${k}) = ${C} such orders. Multiply by ${C}.`,
        "Multiply by 100 for a percentage and round to 2 decimal places.",
      ];
      cands = [(p / 100) ** k * q ** (n - k) * 100, (1 - q ** n) * 100, C * (p / 100) ** k * 100, k === 1 ? q ** (n - 1) * 100 : n * (p / 100) ** 2 * q ** (n - 2) * 100];
      given = [{ label: "_pct", value: p }, { label: "_n", value: n }, { label: "_k", value: k }];
    } else {
      // Multi-part: at least one in n tries, then the tries needed for a target chance.
      const n = rng.int(5, 30);
      const T = rng.pick([75, 90, 95, 99]);
      const target = 1 - T / 100;
      const a1 = (1 - q ** n) * 100;
      const need = Math.ceil(Math.log(target) / Math.log(q));
      if (!okPct(a1) || !(need >= 2 && need <= 500) || need === n) return null;
      if (Math.abs(q ** need - target) < 1e-9 || Math.abs(q ** (need - 1) - target) < 1e-9) return null;
      const parts = [
        numPart("chance", `In ${n} tries`, `What is the chance of at least one drop in ${n} tries?${PCT}`, a1, true,
          `Use 1 - P(no drops): \`1 - (1 - _pct/100)^_n\`, then turn it into a percentage.`),
        numPart("tries", `${T}% target`, `What is the smallest number of tries that gives at least ${aN(T)} ${T}% chance of at least one drop?${WHOLE}`, need, false,
          `Solve \`(1 - _pct/100)^n ≤ ${num(target)}\` with logs, \`n ≥ ln(${num(target)}) / ln(1 - _pct/100)\`, and round up.`),
      ];
      const explanation2 =
        `**In ${n} tries:** \`1 - ${num(q)}^${n}\` ≈ ${(a1 / 100).toFixed(6)}, so ${result(a1)}%.\n\n` +
        `**${T}% target:** \`n ≥ ln(${num(target)}) / ln(${num(q)})\` ≈ ${(Math.log(target) / Math.log(q)).toFixed(4)}, which rounds up to **${need}** tries.`;
      return {
        prompt: intro, answerType: "multi", parts, explanation: explanation2,
        hints: [`Every question about "at least one drop" starts from P(no drops in n tries) = \`(1 - _pct/100)^n\`.`],
        given: [{ label: "_pct", value: p }, { label: "_n", value: n }],
        params: { kind: "dropMulti", p, n, T },
      };
    }
    return finish({ prompt, explanation, hints, given, params: { kind, values } }, exact, rounded, cands, rng, bounds);
  });
}

// ---------------------------------------------------------------------------------------------
// Critical hits and damage

const HEROES = ["Your knight", "A rogue", "The archer", "Your mage", "A berserker", "The paladin", "Your ranger", "A samurai"];
const WEAPONS = ["dagger", "longsword", "crossbow", "war axe", "spear", "bow", "hammer", "katana"];
const MULTS = [1.5, 2, 2.5, 3];
const critRule = (m) => `A critical hit deals ${num(m)}× normal damage (that is the total, not extra damage).`;

function genCrits(difficulty, rng) {
  return retry(() => {
    const hero = rng.pick(HEROES);
    let kind;
    if (difficulty === "easy") kind = rng.pick(["perHit", "perHit", "nHits"]);
    else if (difficulty === "medium") kind = rng.pick(["dps", "dpsAcc", "perHitAcc"]);
    else kind = rng.pick(["needCrit", "compare", "compare"]);

    let prompt, exact, explanation, hints, cands, given, values;
    if (kind === "perHit" || kind === "nHits" || kind === "perHitAcc" || kind === "dps" || kind === "dpsAcc") {
      const D = difficulty === "easy" ? 5 * rng.int(2, 20) : rng.int(12, 180);
      const c = difficulty === "easy" ? rng.pick([10, 20, 25, 30, 40, 50]) : rng.int(5, 60);
      const m = difficulty === "easy" ? rng.pick([1.5, 2]) : rng.pick(MULTS);
      const h = kind === "perHitAcc" || kind === "dpsAcc" ? 5 * rng.int(12, 19) : 100;
      const interval = kind.startsWith("dps") && rng.next() < 0.4 ? rng.pick([0.5, 0.8, 1.2, 1.5, 2, 2.5]) : null;
      const aps = kind.startsWith("dps") ? (interval ? 1 / interval : rng.int(5, 30) / 10) : null;
      const n = kind === "nHits" ? rng.pick([10, 20, 50, 100]) : null;
      const perHit = D * (1 + (c / 100) * (m - 1));
      const perSwing = (h / 100) * perHit;
      exact = kind === "nHits" ? n * perHit : kind === "dps" || kind === "dpsAcc" ? perSwing * aps : perSwing;
      if (nearHalf(exact)) return null;
      values = { D, c, m, h, aps, interval, n };
      const acc = h < 100 ? ` Each attack hits with ${aN(h)} ${h}% chance; a miss deals 0, and only hits can be critical.` : "";
      const speed = aps ? (interval ? ` It attacks once every ${num(interval)} seconds.` : ` It attacks ${num(aps)} times per second.`) : "";
      const lead = `${hero}'s ${rng.pick(WEAPONS)} deals ${D} damage per hit, with ${aN(c)} ${c}% chance of a critical hit. ${critRule(m)}${acc}${speed}`;
      const ask = kind === "nHits"
        ? `What is the expected total damage from ${n} hits?`
        : aps
          ? "What is the expected damage per second (DPS)?"
          : h < 100 ? "What is the expected damage per attack?" : "What is the expected damage per hit?";
      prompt = `${lead} ${ask}${DP2}`;
      const lines = [
        `Expected damage per hit = damage × (1 + crit chance × (multiplier - 1)), because a crit adds ${num(m - 1)} × the damage on top.`,
        `\`${D} × (1 + ${num(c / 100)} × ${num(m - 1)})\` = ${num(perHit)}.`,
      ];
      if (h < 100) lines.push(`Only ${h}% of attacks hit: \`${num(h / 100)} × ${num(perHit)}\` = ${num(perSwing)} per attack.`);
      if (aps) lines.push(`${interval ? `One attack every ${num(interval)} s is \`1 / ${num(interval)}\` = ${num(aps)} attacks per second. ` : ""}DPS = \`${num(perSwing)} × ${num(aps)}\` ${result(exact)}.`);
      else if (n) lines.push(`Over ${n} hits: \`${n} × ${num(perHit)}\` ${result(exact)}.`);
      else lines.push(`The answer ${result(exact).replace(/^= /, "is ")}.`);
      explanation = lines.join("\n\n");
      const perHitExpr = "_dmg * (1 + _crit/100 * (_mult - 1))";
      hints = [
        `On average, a fraction _crit/100 of hits are critical, and each crit adds (_mult - 1) × the damage on top of a normal hit. So the expected damage per hit is \`${perHitExpr}\`.`,
      ];
      if (h < 100) hints.push(`Misses deal 0, so multiply the expected damage per hit by the hit chance, \`_hit/100\`.`);
      if (aps) hints.push(interval ? `Attacks per second = \`1 / _interval\`. Multiply the expected damage per attack by it.` : "Multiply the expected damage per attack by the attacks per second (`_aps`).");
      if (n) hints.push(`Expected values add up, so multiply the expected damage per hit by ${n} (\`_hits\`).`);
      hints.push("Round to 2 decimal places at the end.");
      cands = [
        exact / (1 + (c / 100) * (m - 1)) * (1 + (c / 100) * m), // added the full multiplier as extra
        exact / (1 + (c / 100) * (m - 1)), // ignored crits
        exact / (1 + (c / 100) * (m - 1)) * m, // every hit a crit
        h < 100 ? exact / (h / 100) : exact * 0.9,
        aps ? exact / aps / aps : exact * 1.1,
      ];
      given = [
        { label: "_dmg", value: D },
        { label: "_crit", value: c },
        { label: "_mult", value: m },
        ...(h < 100 ? [{ label: "_hit", value: h }] : []),
        ...(interval ? [{ label: "_interval", value: interval }] : aps ? [{ label: "_aps", value: aps }] : []),
        ...(n ? [{ label: "_hits", value: n }] : []),
      ];
    } else if (kind === "needCrit") {
      const D = rng.int(20, 150);
      const m = rng.pick(MULTS);
      const cTrue = rng.int(50, 900) / 10; // the hidden crit chance that sets the target
      const X = Math.round(D * (1 + (cTrue / 100) * (m - 1)) * 10) / 10;
      exact = ((X / D - 1) / (m - 1)) * 100;
      if (!(exact > 1 && exact < 99) || nearHalf(exact)) return null;
      values = { D, m, X };
      prompt = `${hero}'s ${rng.pick(WEAPONS)} deals ${D} damage per hit. ${critRule(m)} What crit chance is needed for the expected damage per hit to be ${num(X)}?${PCT}`;
      explanation =
        `Expected damage per hit = \`D × (1 + c × (m - 1))\`. Set it equal to ${num(X)} and solve for c.\n\n` +
        `\`1 + c × ${num(m - 1)} = ${num(X)} / ${D}\` = ${(X / D).toFixed(6)}.\n\n` +
        `\`c = (${(X / D).toFixed(6)} - 1) / ${num(m - 1)}\` ≈ ${(exact / 100).toFixed(6)}.\n\nAs a percentage ${result(exact)}%.`;
      hints = [
        "Expected damage per hit = `_dmg * (1 + c * (_mult - 1))`, where c is the crit chance as a decimal.",
        "Divide the target by the damage, subtract 1, then divide by (`_mult - 1`) to undo each step: `(_target / _dmg - 1) / (_mult - 1)`.",
        "That gives c as a decimal. Multiply by 100 for a percentage and round to 2 decimal places.",
      ];
      cands = [((X / D - 1) / m) * 100, (X / D) * 100 - 100, ((X - D) / m / D) * 100 + 5, (X / D / m) * 100];
      given = [{ label: "_dmg", value: D }, { label: "_mult", value: m }, { label: "_target", value: X }];
      return finish({ prompt, explanation, hints, given, params: { kind, values } }, exact, true, cands, rng, { lo: 0, hi: 100 });
    } else {
      // Multi-part: compare two weapons' DPS.
      const mk = () => ({ D: rng.int(15, 120), c: rng.int(5, 50), m: rng.pick(MULTS), aps: rng.int(5, 25) / 10 });
      const A = mk();
      const B = mk();
      const dps = (w) => w.D * (1 + (w.c / 100) * (w.m - 1)) * w.aps;
      const a = dps(A), b = dps(B);
      if (nearHalf(a) || nearHalf(b) || Math.abs(a - b) < 0.05 * Math.max(a, b)) return null;
      const better = a > b ? "Weapon A" : "Weapon B";
      const desc = (w, name) => `${name}: ${w.D} damage per hit, ${w.c}% crit chance, ${num(w.m)}× crit damage, ${num(w.aps)} attacks per second.`;
      prompt = `${hero} is choosing between two weapons. Critical damage is the total (a 2× crit deals twice the normal damage), and every attack hits.\n\n- ${desc(A, "Weapon A")}\n- ${desc(B, "Weapon B")}`;
      const parts = [
        numPart("dps-a", "Weapon A", `Expected DPS of Weapon A?${DP2}`, a, true, "Expected damage per hit = `_dmg_a * (1 + _crit_a/100 * (_mult_a - 1))`. Multiply by the attacks per second."),
        numPart("dps-b", "Weapon B", `Expected DPS of Weapon B?${DP2}`, b, true, "Same method: `_dmg_b * (1 + _crit_b/100 * (_mult_b - 1)) * _aps_b`."),
        {
          id: "best", label: "Choice", ask: "Which weapon has the higher expected DPS?", answerType: "choice", answer: better, choices: ["Weapon A", "Weapon B"],
          hint: "Compare your two DPS values (unrounded if they are close).",
        },
      ];
      const line = (w, name, v) => `**${name}:** \`${w.D} × (1 + ${num(w.c / 100)} × ${num(w.m - 1)}) × ${num(w.aps)}\` ${result(v)}.`;
      explanation = `DPS = damage × (1 + crit chance × (multiplier - 1)) × attacks per second.\n\n${line(A, "Weapon A", a)}\n\n${line(B, "Weapon B", b)}\n\n**${better}** has the higher expected DPS.`;
      return {
        prompt, answerType: "multi", parts, explanation,
        hints: ["Work out each weapon's expected damage per hit first, then multiply by its attack speed."],
        given: [
          { label: "_dmg_a", value: A.D }, { label: "_crit_a", value: A.c }, { label: "_mult_a", value: A.m }, { label: "_aps_a", value: A.aps },
          { label: "_dmg_b", value: B.D }, { label: "_crit_b", value: B.c }, { label: "_mult_b", value: B.m }, { label: "_aps_b", value: B.aps },
        ],
        params: { kind: "critMulti", A, B },
      };
    }
    return finish({ prompt, explanation, hints, given, params: { kind, values } }, exact, true, cands, rng, { lo: 0 });
  });
}

// ---------------------------------------------------------------------------------------------
// Loot tables

const TIERS = ["Common", "Uncommon", "Rare", "Epic", "Legendary"];
const POOL = {
  Common: [["Rusty Sword", "sword"], ["Leather Boots", "boots"], ["Health Potion", "potion"], ["Wooden Shield", "shield"], ["Loaf of Bread", "bread"], ["Iron Ore", "ore"]],
  Uncommon: [["Iron Helmet", "helmet"], ["Mana Elixir", "elixir"], ["Silver Ring", "ring"], ["Hunter's Bow", "bow"]],
  Rare: [["Steel Axe", "axe"], ["Magic Scroll", "scroll"], ["Emerald", "emerald"], ["Spell Tome", "tome"]],
  Epic: [["Dragon Scale", "scale"], ["Phoenix Feather", "feather"], ["Storm Staff", "staff"]],
  Legendary: [["Crown of Ages", "crown"], ["Starforged Blade", "blade"], ["Void Amulet", "amulet"]],
};
const W_RANGE = { Common: [20, 60], Uncommon: [10, 30], Rare: [4, 15], Epic: [2, 6], Legendary: [1, 3] };
const G_RANGE = { Common: [1, 10], Uncommon: [10, 30], Rare: [40, 100], Epic: [120, 300], Legendary: [500, 1000] };

// 4-6 items, at least one per chosen tier, all different.
function makeTable(rng, size) {
  const tiers = size === 4 ? rng.pick([["Common", "Uncommon", "Rare", "Legendary"], ["Common", "Rare", "Epic", "Legendary"], ["Common", "Common", "Rare", "Epic"], ["Common", "Uncommon", "Uncommon", "Rare"]])
    : size === 5 ? rng.pick([["Common", "Common", "Uncommon", "Rare", "Legendary"], ["Common", "Uncommon", "Rare", "Epic", "Legendary"], ["Common", "Uncommon", "Rare", "Rare", "Epic"]])
      : rng.pick([["Common", "Common", "Uncommon", "Rare", "Epic", "Legendary"], ["Common", "Uncommon", "Uncommon", "Rare", "Epic", "Legendary"]]);
  const used = new Set();
  return tiers.map((t) => {
    let it;
    do it = rng.pick(POOL[t]); while (used.has(it[1]));
    used.add(it[1]);
    const [wl, wh] = W_RANGE[t];
    const [gl, gh] = G_RANGE[t];
    return { name: it[0], key: it[1], tier: t, w: rng.int(wl, wh), g: rng.int(gl, gh) };
  });
}

// The loot table as a list, one item per line ("- **Emerald** (Rare): weight 10, gold 55"). A markdown
// table would squeeze its number columns on a 360px phone, because prompts wrap anywhere.
const tableMd = (items, gold) =>
  items.map((x) => `- **${x.name}** (${x.tier}): weight ${x.w}${gold ? `, gold ${x.g}` : ""}`).join("\n");
const wSum = (items) => items.map((x) => `_${x.key}`).join(" + ");
const ROLL = "Opening a chest rolls once on this loot table: each item's chance is its weight divided by the total weight.";

function genLoot(difficulty, rng) {
  return retry(() => {
    let kind;
    if (difficulty === "easy") kind = rng.pick(["item", "item", "notItem"]);
    else if (difficulty === "medium") kind = rng.pick(["tier", "tierGiven", "evGold"]);
    else kind = rng.pick(["atLeastN", "evGoldN", "multi"]);
    const gold = kind === "evGold" || kind === "evGoldN" || kind === "multi";
    const items = makeTable(rng, gold ? 4 : difficulty === "easy" ? rng.int(4, 5) : rng.int(5, 6));
    const W = sum(items.map((x) => x.w));
    const given = items.map((x) => ({ label: `_${x.key}`, value: x.w }));
    const head = `${ROLL}\n\n${tableMd(items, gold)}\n\n`;
    let prompt, exact, explanation, hints, cands, values;
    const totalHint = `Add up all the weights for the total: \`${wSum(items)}\`.`;

    if (kind === "item" || kind === "notItem") {
      const i = rng.int(0, items.length - 1);
      const it = items[i];
      const favourable = kind === "item" ? it.w : W - it.w;
      exact = (favourable / W) * 100;
      if (!okPct(exact)) return null;
      values = { i };
      prompt = `${head}What is the chance that a chest ${kind === "item" ? "gives" : "does not give"} the ${it.name}?${PCT}`;
      explanation = `The total weight is \`${items.map((x) => x.w).join(" + ")} = ${W}\`.\n\n` +
        (kind === "item" ? `P = \`${it.w} / ${W}\`` : `Everything except the ${it.name}: \`${W} - ${it.w} = ${favourable}\`, so P = \`${favourable} / ${W}\``) +
        ` ≈ ${(favourable / W).toFixed(6)}.\n\nAs a percentage ${result(exact)}%.`;
      hints = [totalHint, kind === "item" ? `The ${it.name} has weight ${it.w}. Its chance is its weight ÷ the total weight.` : `"Not the ${it.name}" is every other item: total weight minus ${it.w}, divided by the total.`, "Multiply by 100 for a percentage and round to 2 decimal places."];
      cands = [(it.w / 100) * 100, 100 - exact, (1 / items.length) * 100, (it.w / (W - it.w)) * 100];
    } else if (kind === "tier") {
      const tiers = [...new Set(items.map((x) => x.tier))];
      const mode = rng.pick(["tier", "orBetter"]);
      let pick, set;
      if (mode === "tier") {
        pick = rng.pick(tiers);
        set = items.filter((x) => x.tier === pick);
      } else {
        const rank = rng.int(2, 3);
        pick = TIERS[rank];
        set = items.filter((x) => TIERS.indexOf(x.tier) >= rank);
      }
      const fav = sum(set.map((x) => x.w));
      exact = (fav / W) * 100;
      if (!okPct(exact) || set.length === 0) return null;
      values = { mode, tier: pick };
      const what = mode === "tier" ? `${aWord(pick)} ${pick} item` : `an item of ${pick} rarity or better (${andList(TIERS.slice(TIERS.indexOf(pick)))} count)`;
      prompt = `${head}What is the chance that a chest gives ${what}?${PCT}`;
      explanation = `The total weight is ${W}.\n\nThe matching items are ${andList(set.map((x) => `${x.name} (${x.w})`))}, with total weight ${fav}.\n\nP = \`${fav} / ${W}\` ≈ ${(fav / W).toFixed(6)}, so as a percentage ${result(exact)}%.`;
      hints = [totalHint, `Only one item comes out, so the chances of the matching items add: add the weights of ${set.length === 1 ? "the one matching item" : `all ${set.length} matching items`} and divide by the total.`, "Multiply by 100 for a percentage and round to 2 decimal places."];
      cands = [(set[0].w / W) * 100, (set.length / items.length) * 100, 100 - exact, (fav / (W - fav)) * 100];
    } else if (kind === "tierGiven") {
      // Conditional: the chest is known not to be Common; chance of a rarer tier.
      const r = rng.int(2, 3);
      const possible = items.filter((x) => TIERS.indexOf(x.tier) >= 1);
      const set = items.filter((x) => TIERS.indexOf(x.tier) >= r);
      if (!set.length || possible.length === set.length) return null;
      const fav = sum(set.map((x) => x.w));
      const Wp = sum(possible.map((x) => x.w));
      exact = (fav / Wp) * 100;
      if (!okPct(exact)) return null;
      values = { g: 1, r };
      prompt = `${head}You open a chest and are told its item is **not** Common. What is the chance that it is ${TIERS[r]} or better (${andList(TIERS.slice(r))} count)?${PCT}`;
      explanation = `Knowing it is not Common leaves only the non-Common items: ${andList(possible.map((x) => `${x.name} (${x.w})`))}, total weight ${Wp}.\n\nOf those, the ${TIERS[r]}-or-better items are ${andList(set.map((x) => `${x.name} (${x.w})`))}, weight ${fav}.\n\nP = \`${fav} / ${Wp}\` ≈ ${(fav / Wp).toFixed(6)}, so as a percentage ${result(exact)}%.`;
      hints = [
        "The new information shrinks the table: the Common items are no longer possible, so leave them out of the total.",
        `Add the weights of the items that are not Common for the new total, and the weights of the ${TIERS[r]}-or-better items for the favourable part.`,
        "Divide, multiply by 100 for a percentage and round to 2 decimal places.",
      ];
      cands = [(fav / W) * 100, (set[0].w / Wp) * 100, (possible.length ? (set.length / possible.length) * 100 : 50), 100 - exact];
    } else if (kind === "evGold" || kind === "evGoldN") {
      const n = kind === "evGoldN" ? rng.pick([5, 10, 20, 50]) : 1;
      const T = sum(items.map((x) => x.w * x.g));
      exact = (n * T) / W;
      if (nearHalf(exact)) return null;
      values = { n };
      prompt = `${head}What is the expected gold value of ${n === 1 ? "one chest" : `${n} chests`}?${DP2}`;
      explanation = `Expected value = sum of (gold × chance) = \`(${items.map((x) => `${x.w} × ${x.g}`).join(" + ")}) / ${W}\` = \`${T} / ${W}\` ≈ ${num(T / W)} gold per chest.` +
        (n > 1 ? `\n\nFor ${n} chests: \`${n} × ${num(T / W)}\` ${result(exact)}.` : `\n\nThe answer ${result(exact).replace(/^= /, "is ")}.`);
      hints = [
        "Expected value = sum of (gold value × chance) over every item, and each item's chance is weight ÷ total weight.",
        `Multiply each weight by its gold value, add those products, and divide by the total weight (\`${wSum(items)}\`). The gold values are \`${items.map((x) => `_g_${x.key}`).join(", ")}\` in the calculator.`,
        n > 1 ? `Expected values add up, so multiply the value of one chest by ${n}, then round to 2 decimal places.` : "Round to 2 decimal places.",
      ];
      cands = [(n * sum(items.map((x) => x.g))) / items.length, n * T / 100, (n * sum(items.map((x) => x.g)) * items[0].w) / W, exact * 1.1];
      given.push(...items.map((x) => ({ label: `_g_${x.key}`, value: x.g })));
    } else if (kind === "atLeastN") {
      const tiersPresent = [...new Set(items.filter((x) => TIERS.indexOf(x.tier) >= 3).map((x) => x.tier))];
      if (!tiersPresent.length) return null;
      const tier = rng.pick(tiersPresent);
      const fav = sum(items.filter((x) => x.tier === tier).map((x) => x.w));
      const n = rng.int(3, 40);
      exact = (1 - (1 - fav / W) ** n) * 100;
      if (!okPct(exact)) return null;
      values = { tier, n };
      prompt = `${head}You open ${n} chests, each rolling independently. What is the chance of getting at least one ${tier} item?${PCT}`;
      explanation =
        `One chest gives ${aWord(tier)} ${tier} item with probability \`${fav} / ${W}\` ≈ ${(fav / W).toFixed(6)}.\n\n` +
        `No ${tier} item in ${n} chests: \`(1 - ${fav}/${W})^${n}\` ≈ ${((1 - fav / W) ** n).toFixed(6)}.\n\n` +
        `At least one: \`1 - ${((1 - fav / W) ** n).toFixed(6)}\`, so as a percentage ${result(exact)}%.`;
      hints = [
        `First find the chance that one chest gives ${aWord(tier)} ${tier} item: its weight${fav === items.find((x) => x.tier === tier).w ? "" : "s added"} ÷ the total weight.`,
        `"At least one" is the opposite of "none": no ${tier} item in ${n} chests has probability \`(1 - p)^${n}\`.`,
        "Subtract that from 1, multiply by 100 and round to 2 decimal places.",
      ];
      cands = [((1 - fav / W) ** n) * 100, Math.min(99, (n * fav * 100) / W), (fav / W) * 100, (1 - (1 - fav / 100) ** n) * 100];
      given.push({ label: "_n", value: n });
    } else {
      // Multi-part: tier chance, expected gold per chest, expected gold from n chests.
      const tier = rng.pick([...new Set(items.map((x) => x.tier))].filter((t) => t !== "Common"));
      if (!tier) return null;
      const fav = sum(items.filter((x) => x.tier === tier).map((x) => x.w));
      const a1 = (fav / W) * 100;
      const T = sum(items.map((x) => x.w * x.g));
      const ev = T / W;
      const n = rng.pick([10, 25, 50, 100]);
      if (!okPct(a1) || nearHalf(ev) || nearHalf(ev * n)) return null;
      const parts = [
        numPart("tier", `${tier} chance`, `What is the chance that one chest gives ${aWord(tier)} ${tier} item?${PCT}`, a1, true, `Add the weights of the ${tier} items and divide by the total weight, \`${wSum(items)}\`.`),
        numPart("gold", "Gold per chest", `What is the expected gold value of one chest?${DP2}`, ev, true, "Multiply each weight by its gold value, add the products, and divide by the total weight."),
        numPart("total", `${n} chests`, `What is the expected gold from ${n} chests?${DP2}`, ev * n, true, `Expected values add up: multiply the unrounded value per chest by ${n}.`),
      ];
      const explanation2 =
        `The total weight is ${W}.\n\n` +
        `**${tier} chance:** \`${fav} / ${W}\` ≈ ${(fav / W).toFixed(6)}, so ${result(a1)}%.\n\n` +
        `**Gold per chest:** \`(${items.map((x) => `${x.w} × ${x.g}`).join(" + ")}) / ${W} = ${T} / ${W}\` ${result(ev)}.\n\n` +
        `**${n} chests:** \`${n} × ${num(ev)}\` ${result(ev * n)}.`;
      given.push(...items.map((x) => ({ label: `_g_${x.key}`, value: x.g })));
      return {
        prompt: `${ROLL}\n\n${tableMd(items, true)}`, answerType: "multi", parts, explanation: explanation2,
        hints: ["Each item's chance is its weight ÷ the total weight. Start by adding up the weights."],
        given, params: { kind: "lootMulti", items, tier, n },
      };
    }
    return finish({ prompt, explanation, hints, given, params: { kind, items, values } }, exact, true, cands, rng, kind.startsWith("evGold") ? { lo: 0 } : { lo: 0, hi: 100 });
  });
}

// ---------------------------------------------------------------------------------------------
// Pity and streaks

const BANNERS = ["the summer banner", "the hero gacha", "a mystery crate", "the card pack", "the egg hatchery", "a lucky wheel", "the event banner"];
const PRIZES = ["a 5-star hero", "a golden card", "a legendary pet", "a rare skin", "an ultra-rare weapon", "a mythic egg"];

function genPity(difficulty, rng) {
  return retry(() => {
    let kind;
    if (difficulty === "easy") kind = rng.pick(["streak", "pity"]);
    else if (difficulty === "medium") kind = rng.pick(["exactly", "within", "pityLeft"]);
    else kind = rng.pick(["expected", "expected", "multi"]);
    const banner = rng.pick(BANNERS);
    const prize = rng.pick(PRIZES);
    const p = difficulty === "easy" ? rng.pick([5, 8, 10, 12, 15, 20, 25]) : rng.pick([0.6, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]);
    const q = 1 - p / 100;
    const N = difficulty === "easy" ? rng.int(5, 15) : difficulty === "medium" ? rng.int(10, 60) : rng.int(10, 90);
    const rules = `Each pull on ${banner} has ${aN(p)} ${num(p)}% chance to give ${prize}. Pity rule: if the first ${N - 1} pulls all miss, pull ${N} is guaranteed to give it. The counter resets after you get it.`;
    let prompt, exact, explanation, hints, cands, given, values;
    let rounded = true;
    let bounds = { lo: 0, hi: 100 };

    if (kind === "streak") {
      const k = rng.int(3, 12);
      exact = q ** k * 100;
      if (!okPct(exact)) return null;
      values = { p, k };
      prompt = `Each pull on ${banner} has ${aN(p)} ${num(p)}% chance to give ${prize}, independently. What is the chance of missing ${k} pulls in a row?${PCT}`;
      explanation = `One pull misses with probability \`1 - ${num(p / 100)} = ${num(q)}\`.\n\n${k} misses in a row: \`${num(q)}^${k}\` ≈ ${(exact / 100).toFixed(6)}, so as a percentage ${result(exact)}%.`;
      hints = ["The pulls are independent, so the chance of several misses in a row is the miss chance multiplied by itself once per pull.", `One pull misses with probability \`1 - _pct/100\` = ${num(q)}. Raise it to the power ${k} (\`_k\`).`, "Multiply by 100 for a percentage and round to 2 decimal places."];
      cands = [(1 - q ** k) * 100, Math.max(1, 100 - k * p), q * 100, q ** (k - 1) * 100]; // complement, subtracted chances, one miss, one miss too few
      given = [{ label: "_pct", value: p }, { label: "_k", value: k }];
    } else if (kind === "pity") {
      exact = q ** (N - 1) * 100;
      if (!okPct(exact)) return null;
      values = { p, N };
      prompt = `${rules} Starting from zero, what is the chance that you need the pity, that is, that you reach pull ${N}?${PCT}`;
      explanation = `You reach pull ${N} only if the first ${N - 1} pulls all miss.\n\n\`${num(q)}^${N - 1}\` ≈ ${(exact / 100).toFixed(6)}, so as a percentage ${result(exact)}%.`;
      hints = [`The pity only matters if pulls 1 to ${N - 1} all miss. Pull ${N} itself doesn't change that chance.`, `That's ${N - 1} independent misses: \`(1 - _pct/100)^(_pity - 1)\`.`, "Multiply by 100 for a percentage and round to 2 decimal places."];
      cands = [q ** N * 100, (1 - q ** (N - 1)) * 100, p, Math.max(1, 100 - (N - 1) * p)];
      given = [{ label: "_pct", value: p }, { label: "_pity", value: N }];
    } else if (kind === "pityLeft") {
      // Conditional: m pulls have already missed; the chance the pity is still needed.
      const m = rng.int(2, Math.max(2, N - 4));
      if (N - 1 - m < 2) return null;
      exact = q ** (N - 1 - m) * 100;
      if (!okPct(exact)) return null;
      values = { p, N, m };
      prompt = `${rules} Your first ${m} pulls have all missed. What is the chance that you will need the pity, that is, that you reach pull ${N}?${PCT}`;
      explanation = `The ${m} misses are already done. You reach pull ${N} only if pulls ${m + 1} to ${N - 1} also miss: that is ${N - 1 - m} more misses.\n\n\`${num(q)}^${N - 1 - m}\` ≈ ${(exact / 100).toFixed(6)}, so as a percentage ${result(exact)}%.`;
      hints = [
        `Pulls 1 to ${m} are already known to have missed, so they no longer carry any chance.`,
        `Count how many more misses are still needed before pull ${N}, then raise the miss chance \`1 - _pct/100\` to that power.`,
        "Multiply by 100 for a percentage and round to 2 decimal places.",
      ];
      cands = [q ** (N - 1) * 100, q ** (N - m) * 100, (1 - q ** (N - 1 - m)) * 100, p];
      given = [{ label: "_pct", value: p }, { label: "_pity", value: N }, { label: "_m", value: m }];
    } else if (kind === "exactly") {
      const k = rng.int(2, Math.min(12, N - 1));
      exact = q ** (k - 1) * p;
      if (!okPct(exact)) return null;
      values = { p, N, k };
      prompt = `${rules} Starting from zero, what is the chance that you first get it on exactly pull ${k}?${PCT}`;
      explanation = `Pull ${k} is before the pity, so it is an ordinary pull: the first ${k - 1} miss and pull ${k} hits.\n\n\`${num(q)}^${k - 1} × ${num(p / 100)}\` ≈ ${(exact / 100).toFixed(6)}, so as a percentage ${result(exact)}%.`;
      hints = [`Pull ${k} comes before pull ${N}, so the pity rule doesn't apply yet.`, `You need ${k - 1} misses, then a hit: \`(1 - _pct/100)^${k - 1} * _pct/100\`.`, "Multiply by 100 for a percentage and round to 2 decimal places."];
      cands = [q ** k * 100, p, (1 - q ** k) * 100, q ** (k - 1) * 100];
      given = [{ label: "_pct", value: p }, { label: "_pity", value: N }, { label: "_k", value: k }];
    } else if (kind === "within") {
      const k = rng.int(3, N - 1);
      exact = (1 - q ** k) * 100;
      if (!okPct(exact)) return null;
      values = { p, N, k };
      prompt = `${rules} Starting from zero, what is the chance that you get it within your first ${k} pulls?${PCT}`;
      explanation = `${k} is less than ${N}, so the pity can't help yet. Missing all ${k}: \`${num(q)}^${k}\` ≈ ${(q ** k).toFixed(6)}.\n\nAt least one hit: \`1 - ${(q ** k).toFixed(6)}\`, so as a percentage ${result(exact)}%.`;
      hints = [`${k} pulls is fewer than ${N}, so the guarantee hasn't kicked in. "Within ${k} pulls" means at least one hit among them.`, `Use 1 - P(all ${k} miss), where P(all miss) = \`(1 - _pct/100)^_k\`.`, "Multiply by 100 for a percentage and round to 2 decimal places."];
      cands = [q ** k * 100, Math.min(99, k * p), (1 - q ** (k - 1)) * 100, p];
      given = [{ label: "_pct", value: p }, { label: "_pity", value: N }, { label: "_k", value: k }];
    } else if (kind === "expected") {
      exact = (1 - q ** N) / (p / 100);
      if (nearHalf(exact) || 100 / p - exact < 0.05) return null; // the pity must make a visible difference
      values = { p, N };
      rounded = true;
      bounds = { lo: 0 };
      prompt = `${rules} Starting from zero, what is the expected number of pulls to get it?${DP2}`;
      explanation =
        `Let T be the pull that gives it. T is more than k exactly when the first k pulls all miss (for k < ${N}), so\n\n` +
        `\`E[T] = 1 + q + q² + … + q^${N - 1}\`, with q = ${num(q)}.\n\n` +
        `This geometric series sums to \`(1 - q^${N}) / (1 - q) = (1 - ${num(q)}^${N}) / ${num(p / 100)}\` ${result(exact)}.\n\n` +
        `(Without pity it would be \`1 / ${num(p / 100)}\` = ${num(100 / p)}; the pity cuts off the long unlucky runs.)`;
      hints = [
        `Without pity, the average would be \`100 / _pct\`. The pity stops every run at pull ${N}, so it is a bit less.`,
        `E[T] = P(T > 0) + P(T > 1) + … + P(T > ${N - 1}), and P(T > k) = q^k, where q = \`1 - _pct/100\`.`,
        `Sum the geometric series: \`(1 - q^_pity) / (_pct/100)\`, then round to 2 decimal places.`,
      ];
      cands = [100 / p, (N + 1) / 2, (1 - q ** (N - 1)) / (p / 100), N * q ** (N - 1) + 1];
      given = [{ label: "_pct", value: p }, { label: "_pity", value: N }];
    } else {
      const pity = q ** (N - 1) * 100;
      const ev = (1 - q ** N) / (p / 100);
      if (!okPct(pity) || nearHalf(ev) || 100 / p - ev < 0.05) return null;
      const parts = [
        numPart("pity", "Reach the pity", `What is the chance that you reach pull ${N}?${PCT}`, pity, true, `You reach pull ${N} only if pulls 1 to ${N - 1} all miss: \`(1 - _pct/100)^(_pity - 1)\`.`),
        numPart("expected", "Expected pulls", `What is the expected number of pulls to get it?${DP2}`, ev, true, "Add P(T > k) = q^k for k = 0 to `_pity - 1`; the geometric series gives `(1 - q^_pity) / (_pct/100)` with q = `1 - _pct/100`."),
      ];
      const explanation2 =
        `**Reach the pity:** \`${num(q)}^${N - 1}\` ≈ ${(pity / 100).toFixed(6)}, so ${result(pity)}%.\n\n` +
        `**Expected pulls:** \`(1 - ${num(q)}^${N}) / ${num(p / 100)}\` ${result(ev)}. Without pity it would be ${num(100 / p)}.`;
      return {
        prompt: `${rules} You start from zero.`, answerType: "multi", parts, explanation: explanation2,
        hints: [`Before pull ${N}, every pull is an ordinary independent pull that misses with probability \`1 - _pct/100\`.`],
        given: [{ label: "_pct", value: p }, { label: "_pity", value: N }],
        params: { kind: "pityMulti", p, N },
      };
    }
    return finish({ prompt, explanation, hints, given, params: { kind, values } }, exact, rounded, cands, rng, bounds);
  });
}

// ---------------------------------------------------------------------------------------------
// Expert: multi-step questions that combine ideas (easy/medium/hard above are untouched).
// Every template draws its rng values first (retry() redraws within the expert branch only);
// hints and explanations use only values already drawn. Every params.kind starts with "x-".

function choose(n, k) {
  if (k < 0 || k > n) return 0;
  let c = 1;
  for (let i = 1; i <= k; i++) c = (c * (n - k + i)) / i;
  return Math.round(c);
}
const pctPart = (id, label, ask, prob, hint) => numPart(id, label, `${ask}${PCT}`, prob * 100, true, hint);
const ITEMS_X = ["dragon scale", "void shard", "star fragment", "phoenix feather", "ancient rune", "titan core"];

// drop-rates / expert 0: needing k copies (binomial "at least k"), then the tries for a target.
function xAtLeastK(rng) {
  return retry(() => {
    const boss = rng.pick(BOSSES);
    const item = rng.pick(ITEMS_X);
    const p = rng.pick([2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25]);
    const k = rng.int(2, 3);
    const n = rng.int(8, 40);
    const T = rng.pick([50, 75, 90]);
    const q = 1 - p / 100;
    const term = (m, j) => choose(m, j) * (p / 100) ** j * q ** (m - j);
    const atLeast = (m) => { let s = 0; for (let j = 0; j < k; j++) s += term(m, j); return 1 - s; };
    const a1 = atLeast(n);
    let need = k;
    while (atLeast(need) < T / 100 && need < 2000) need++;
    if (!okPct(a1 * 100) || need >= 2000 || need === n) return null;
    if (Math.abs(atLeast(need) - T / 100) < 1e-9 || Math.abs(atLeast(need - 1) - T / 100) < 1e-9) return null;
    const fewer = k === 2 ? "0 or 1 drop" : "0, 1 or 2 drops";
    const terms = Array.from({ length: k }, (_, j) => `- ${j} drop${j === 1 ? "" : "s"}: \`C(${n}, ${j}) × ${num(p / 100)}^${j} × ${num(q)}^${n - j}\` ≈ ${term(n, j).toFixed(6)}`);
    return {
      prompt: `Each time you defeat ${boss}, there is ${aN(p)} ${pct(p)} chance it drops a ${item}, independently of every other try. A crafting recipe needs ${k} ${item}s.`,
      answerType: "multi",
      parts: [
        pctPart("chance", `In ${n} tries`, `What is the chance of getting at least ${k} ${item}s in ${n} tries?`, a1, `1 minus the chances of exactly ${k === 2 ? "0 and 1" : "0, 1 and 2"} drops in ${n} tries.`),
        numPart("tries", `${T}% target`, `What is the smallest number of tries that gives at least ${aN(T)} ${T}% chance of getting at least ${k}?${WHOLE}`, need, false, `There's no neat formula: work out P(at least ${k}) for more and more tries until it first reaches ${T}%.`),
      ],
      explanation:
        `"At least ${k}" is the opposite of "${fewer}". Each count follows the binomial formula \`C(n, j) × p^j × (1 − p)^(n − j)\`.\n\n` +
        `${terms.join("\n")}\n\n` +
        `**In ${n} tries:** 1 minus those ≈ ${a1.toFixed(6)}, so ${result(a1 * 100)}%.\n\n` +
        `**${T}% target:** repeat the same sum for other numbers of tries. ${need - 1} tries give ${(atLeast(need - 1) * 100).toFixed(2)}% and ${need} tries give ${(atLeast(need) * 100).toFixed(2)}%, so the answer is **${need}**.`,
      hints: [
        `"At least ${k}" is the opposite of "${fewer}", so P(at least ${k}) = 1 − P(${fewer}).`,
        `P(exactly j drops in n tries) = C(n, j) × p^j × (1 − p)^(n − j), with p = ${num(p / 100)}. C(n, 0) = 1, C(n, 1) = n and C(n, 2) = n(n − 1)/2.`,
        `For the target, try different numbers of tries: P(at least ${k}) grows with every extra try. Find where it first reaches ${T}%.`,
      ],
      given: [{ label: "_pct", value: p }, { label: "_n", value: n }, { label: "_k", value: k }, { label: "_target", value: T }],
      params: { kind: "x-atleastk", p, n, k, T },
    };
  });
}

// drop-rates / expert 1: working backwards from a design target to the drop rate.
function xDesignRate(rng) {
  return retry(() => {
    const boss = rng.pick(BOSSES);
    const drop = rng.pick(DROPS);
    const n = rng.pick([10, 15, 20, 25, 30, 40, 50, 60, 75, 100]);
    const T = rng.pick([50, 63, 75, 80, 90, 95, 99]);
    const miss = 1 - T / 100;
    const pr = 1 - miss ** (1 / n);
    const e = 1 / pr;
    if (nearHalf(pr * 100) || nearHalf(e) || pr * 100 < 0.5) return null;
    return {
      prompt: `A designer wants players to have ${aN(T)} ${T}% chance of getting ${drop} from ${boss} at least once within ${n} kills. Each kill rolls independently with the same drop chance.`,
      answerType: "multi",
      parts: [
        pctPart("rate", "Drop chance", "What drop chance per kill is needed?", pr, `Solve \`1 − (1 − p)^${n} = ${num(T / 100)}\` for p, undoing one step at a time.`),
        numPart("tries", "Average kills", `With that drop chance (unrounded), what is the average number of kills to get the first drop?${DP2}`, e, true, "The average number of tries until the first success is 1 ÷ the chance per try (as a decimal)."),
      ],
      explanation:
        `Chance of at least one drop in ${n} kills = \`1 − (1 − p)^${n}\`. Set it to ${num(T / 100)} and undo each step.\n\n` +
        `- \`(1 − p)^${n} = 1 − ${num(T / 100)} = ${num(miss)}\`\n` +
        `- \`1 − p = ${num(miss)}^(1/${n})\` ≈ ${(1 - pr).toFixed(6)}\n` +
        `- \`p\` ≈ ${pr.toFixed(6)}, so ${result(pr * 100)}%\n` +
        `- Average kills: \`1 / ${pr.toFixed(6)}\` ${result(e)}`,
      hints: [
        `Write the chance of at least one drop in ${n} kills: \`1 − (1 − p)^${n}\`, and set it equal to ${num(T / 100)}.`,
        `Undo the steps in reverse: \`(1 − p)^${n} = ${num(miss)}\`, so 1 − p is the ${n}th root of ${num(miss)}: \`(1 - _target/100)^(1/_n)\`.`,
        "Then p = 1 minus that. The average number of kills until the first drop is 1 / p, using the unrounded p.",
      ],
      given: [{ label: "_target", value: T }, { label: "_n", value: n }],
      params: { kind: "x-designrate", n, T },
    };
  });
}

// drop-rates / expert 2: two independent drops; own both (product rule + expected maximum).
function xTwoDrops(rng) {
  return retry(() => {
    const boss = rng.pick(BOSSES);
    const pa = rng.pick([2, 3, 4, 5, 8, 10, 12, 15, 20, 25]);
    let pb;
    do pb = rng.pick([2, 3, 4, 5, 8, 10, 12, 15, 20, 25]); while (pb === pa);
    const n = rng.int(5, 40);
    const qa = 1 - pa / 100, qb = 1 - pb / 100;
    const both = (1 - qa ** n) * (1 - qb ** n);
    const either = 1 - qa * qb;
    const e = 100 / pa + 100 / pb - 1 / either;
    if (!okPct(both * 100) || nearHalf(e)) return null;
    return {
      prompt: `Each time you defeat ${boss}, it drops the **left gauntlet** with ${aN(pa)} ${pct(pa)} chance and, separately, the **right gauntlet** with ${aN(pb)} ${pct(pb)} chance. Every roll is independent, and one kill can give both.`,
      answerType: "multi",
      parts: [
        pctPart("both", `Both in ${n} kills`, `What is the chance of owning both gauntlets after ${n} kills?`, both, "Find the chance of owning each gauntlet after that many kills, then multiply (they are independent)."),
        numPart("expected", "Average kills", `What is the average number of kills until you own both?${DP2}`, e, true, "Average of the later of two waits = average wait for A + average wait for B − average wait for whichever comes first."),
      ],
      explanation:
        `**Both in ${n} kills:** you own the left one with \`1 − ${num(qa)}^${n}\` ≈ ${(1 - qa ** n).toFixed(6)} and the right one with \`1 − ${num(qb)}^${n}\` ≈ ${(1 - qb ** n).toFixed(6)}. They are independent, so multiply: ≈ ${both.toFixed(6)}, which is ${result(both * 100)}%.\n\n` +
        `**Average kills:** the wait for both is the later of the two waits, and later + earlier = wait A + wait B. A kill gives at least one gauntlet with \`1 − ${num(qa)} × ${num(qb)} = ${num(either)}\`, so the earlier wait averages \`1 / ${num(either)}\`.\n\n` +
        `\`1 / ${num(pa / 100)} + 1 / ${num(pb / 100)} − 1 / ${num(either)}\` ${result(e)}.`,
      hints: [
        `Owning one gauntlet after n kills means "not all n kills missed it": \`1 − (1 − p)^n\`. Do that for each gauntlet.`,
        "The two gauntlets drop independently, so the chance of owning both is the product of the two chances.",
        "For the average: (later wait) + (earlier wait) = (wait for left) + (wait for right). The earlier wait ends on the first kill that gives at least one gauntlet, which happens with 1 − (1 − pa)(1 − pb) per kill.",
      ],
      given: [{ label: "_left", value: pa }, { label: "_right", value: pb }, { label: "_n", value: n }],
      params: { kind: "x-twodrops", pa, pb, n },
    };
  });
}

// crits / expert 0: chance to defeat an enemy within k hits (hits needed + binomial crits).
function xKillChance(rng) {
  return retry(() => {
    const hero = rng.pick(HEROES);
    const D = rng.int(20, 120);
    const m = rng.pick(MULTS);
    const c = rng.int(10, 60);
    const k = rng.int(2, 7);
    const hi = Math.floor(k * m * D);
    if (hi <= k * D + 1) return null;
    const H = rng.int(k * D + 1, hi);
    const crit2 = Math.round(2 * m * D); // crit damage × 2 (always whole)
    let jmin = 0;
    while (jmin <= k && 2 * (k - jmin) * D + jmin * crit2 < 2 * H) jmin++;
    const need = Math.ceil(H / D);
    const cp = c / 100;
    let P = 0;
    for (let j = jmin; j <= k; j++) P += choose(k, j) * cp ** j * (1 - cp) ** (k - j);
    if (!okPct(P * 100)) return null;
    return {
      prompt: `${hero}'s attacks always hit for ${D} damage, with ${aN(c)} ${c}% chance of a critical hit. ${critRule(m)} An enemy has ${H} HP and is defeated when its HP reaches 0 or below.`,
      answerType: "multi",
      parts: [
        numPart("hits", "No crits", `How many hits are needed if none of them is critical?${WHOLE}`, need, false, "Divide the HP by the damage per hit and round up: a part hit isn't possible."),
        numPart("crits", `Crits in ${k} hits`, `What is the smallest number of critical hits among ${k} hits that defeats it?${WHOLE}`, jmin, false, `With j crits among ${k} hits the damage is (${k} − j) × ${D} + j × ${num(m * D)}. Find the smallest j that reaches ${H}.`),
        pctPart("chance", `Within ${k} hits`, `What is the chance of defeating it within ${k} hits?`, P, "Defeated within those hits means at least that many crits. The number of crits is binomial: add P(exactly j) from that number up."),
      ],
      explanation:
        `- Without crits: \`${H} / ${D}\` ≈ ${num(H / D)}, rounded up to **${need}** hits, so ${k} plain hits (${k * D} damage) are not enough.\n` +
        `- A crit deals ${num(m * D)}, which is ${num(m * D - D)} more than a normal hit. ${k} hits with j crits deal \`${k * D} + j × ${num(m * D - D)}\`, which reaches ${H} first at **j = ${jmin}**.\n` +
        `- The number of crits in ${k} hits is binomial with p = ${num(cp)}: \`P(at least ${jmin}) = ` +
        Array.from({ length: k - jmin + 1 }, (_, i) => `C(${k}, ${jmin + i}) × ${num(cp)}^${jmin + i} × ${num(1 - cp)}^${k - jmin - i}`).join(" + ") +
        `\` ≈ ${P.toFixed(6)}, so ${result(P * 100)}%.`,
      hints: [
        `Without crits each hit deals ${D}, so the hits needed are ${H} ÷ ${D}, rounded up.`,
        `Each crit adds ${num(m * D - D)} on top of a normal hit. Work out how much extra damage ${k} hits need to reach ${H}, and how many crits give that much.`,
        "The number of crits in a fixed number of hits is binomial: P(exactly j) = C(k, j) × c^j × (1 − c)^(k − j). Add these for every j from your answer up to k.",
      ],
      given: [{ label: "_dmg", value: D }, { label: "_crit", value: c }, { label: "_mult", value: m }, { label: "_hp", value: H }, { label: "_hits", value: k }],
      params: { kind: "x-killchance", D, m, c, k, H },
    };
  });
}

// crits / expert 1: compare two upgrades when crit chance is capped at 100% (edge case).
function xCritCap(rng) {
  return retry(() => {
    const hero = rng.pick(HEROES);
    const D = rng.int(20, 150);
    const c = rng.int(50, 90);
    const m = rng.pick([1.5, 2, 2.5]);
    const X = rng.pick([10, 15, 20, 25, 30, 40]);
    const Y = rng.pick([25, 30, 40, 50, 60, 75]);
    const cA = Math.min(100, c + X);
    const mB = m + Y / 100;
    const eA = D * (1 + (cA / 100) * (m - 1));
    const eB = D * (1 + (c / 100) * (mB - 1));
    if (nearHalf(eA) || nearHalf(eB) || Math.abs(eA - eB) < 0.01 * Math.max(eA, eB)) return null;
    const better = eA > eB ? "Upgrade A" : "Upgrade B";
    const capped = c + X > 100;
    return {
      prompt: `${hero}'s weapon deals ${D} damage per hit, with ${aN(c)} ${c}% chance of a critical hit and a ${num(m)}× critical multiplier (the total, not extra damage). Every attack hits. Crit chance can't go above 100%: any chance past 100% is wasted. Pick one upgrade:\n\n- **Upgrade A:** +${X}% crit chance (added to the ${c}%).\n- **Upgrade B:** +${num(Y / 100)} to the crit multiplier (${num(m)}× becomes ${num(mB)}×).`,
      answerType: "multi",
      parts: [
        numPart("a", "With A", `Expected damage per hit with Upgrade A?${DP2}`, eA, true, `New crit chance = ${c}% + ${X}%, but never more than 100%. Then damage × (1 + crit chance × (multiplier − 1)).`),
        numPart("b", "With B", `Expected damage per hit with Upgrade B?${DP2}`, eB, true, `Keep ${c}% crit chance and use the new multiplier ${num(mB)}.`),
        { id: "best", label: "Choice", ask: "Which upgrade gives more expected damage?", answerType: "choice", answer: better, choices: ["Upgrade A", "Upgrade B"], hint: "Compare your two expected values." },
      ],
      explanation:
        `Expected damage per hit = \`damage × (1 + crit chance × (multiplier − 1))\`.\n\n` +
        `**Upgrade A:** crit chance ${c}% + ${X}% = ${c + X}%${capped ? `, which is capped at **100%** (${c + X - 100}% is wasted)` : ""}. \`${D} × (1 + ${num(cA / 100)} × ${num(m - 1)})\` ${result(eA)}.\n\n` +
        `**Upgrade B:** \`${D} × (1 + ${num(c / 100)} × ${num(mB - 1)})\` ${result(eB)}.\n\n` +
        `**${better}** gives more.`,
      hints: [
        `Expected damage per hit = damage × (1 + crit chance × (multiplier − 1)), with the crit chance as a decimal.`,
        `Upgrade A: add ${X}% to ${c}%, and if that goes past 100%, use 100%: crits can't happen more often than every hit.`,
        "Upgrade B keeps the crit chance and raises the multiplier. Work out both and compare.",
      ],
      given: [{ label: "_dmg", value: D }, { label: "_crit", value: c }, { label: "_mult", value: m }, { label: "_add_crit", value: X }, { label: "_add_mult", value: Y / 100 }],
      params: { kind: "x-critcap", D, c, m, X, Y },
    };
  });
}

// crits / expert 2: flat armour with a 1-damage floor (edge case), then expected DPS.
function xArmor(rng) {
  return retry(() => {
    const hero = rng.pick(HEROES);
    const D = rng.int(10, 120);
    const m = rng.pick(MULTS);
    const c = rng.int(5, 60);
    const h = 5 * rng.int(12, 19);
    const aps = rng.int(5, 25) / 10;
    const A = rng.next() < 0.3 ? rng.int(D, D + 40) : rng.int(3, D - 2);
    const normal = Math.max(D - A, 1);
    const crit = Math.max(m * D - A, 1);
    if (crit <= 1 || crit === normal) return null;
    const dps = aps * (h / 100) * ((c / 100) * crit + (1 - c / 100) * normal);
    if (nearHalf(dps)) return null;
    return {
      prompt: `${hero}'s weapon deals ${D} damage per hit with ${aN(c)} ${c}% chance of a critical hit. ${critRule(m)} Attacks hit ${h}% of the time (a miss deals 0, and only hits can crit), at ${num(aps)} attacks per second. The enemy's armour removes ${A} damage from every hit, applied after the crit multiplier, but every hit always deals at least 1 damage.`,
      answerType: "multi",
      parts: [
        numPart("normal", "Normal hit", `Damage of a normal hit after armour?${DP2}`, normal, true, `${D} minus the armour, but never less than 1.`),
        numPart("crit", "Critical hit", `Damage of a critical hit after armour?${DP2}`, crit, true, `Multiply first (${D} × ${num(m)}), then subtract the armour; never less than 1.`),
        numPart("dps", "DPS", `Expected damage per second?${DP2}`, dps, true, "Average a hit (crit chance × crit damage + the rest × normal damage), then × hit chance × attacks per second."),
      ],
      explanation:
        `- Normal hit: \`${D} − ${A}\` = ${D - A}${D - A < 1 ? ", below 1, so it deals the minimum **1**" : ` ${result(normal).replace(/^= /, "→ ")}`}\n` +
        `- Critical hit: \`${D} × ${num(m)} − ${A}\` = ${num(m * D - A)} → **${num(crit)}**\n` +
        `- Average hit: \`${num(c / 100)} × ${num(crit)} + ${num(1 - c / 100)} × ${num(normal)}\` ≈ ${num((c / 100) * crit + (1 - c / 100) * normal)}\n` +
        `- DPS: \`average hit × ${num(h / 100)} × ${num(aps)}\` ${result(dps)}`,
      hints: [
        "Armour is subtracted from each hit separately, after the crit multiplier, and a hit never deals less than 1.",
        `So a normal hit deals max(${D} − ${A}, 1) and a crit deals max(${D} × ${num(m)} − ${A}, 1).`,
        "Expected damage per attack = hit chance × (crit chance × crit damage + (1 − crit chance) × normal damage). Multiply by the attacks per second.",
      ],
      given: [{ label: "_dmg", value: D }, { label: "_crit", value: c }, { label: "_mult", value: m }, { label: "_hit", value: h }, { label: "_aps", value: aps }, { label: "_armour", value: A }],
      params: { kind: "x-armor", D, m, c, h, aps, A },
    };
  });
}

const NEW_ITEMS = [["Mythic Relic", "relic"], ["Celestial Orb", "orb"], ["Ancient Egg", "egg"], ["Golden Idol", "idol"]];

// loot / expert 0: working backwards to the weight a new item needs; it shifts everyone else.
function xAddWeight(rng) {
  return retry(() => {
    const items = makeTable(rng, rng.int(4, 5));
    const W = sum(items.map((x) => x.w));
    const X = rng.pick([2, 3, 4, 5, 8, 10, 12, 15, 20]);
    const [newName, newKey] = rng.pick(NEW_ITEMS);
    const other = items[rng.int(0, items.length - 1)];
    const w = Math.floor((X * W + (100 - X) - 1) / (100 - X)); // smallest whole w with w / (W + w) ≥ X%
    const newChance = (other.w / (W + w)) * 100;
    if (w < 1 || !okPct(newChance)) return null;
    const exact = (X * W) % (100 - X) === 0;
    return {
      prompt: `${ROLL}\n\n${tableMd(items, false)}\n\nA designer adds a new item, the **${newName}**, with a whole-number weight. Its chance must be at least ${X}%.`,
      answerType: "multi",
      parts: [
        numPart("weight", "Weight", `What is the smallest whole weight that gives the ${newName} at least ${aN(X)} ${X}% chance?${WHOLE}`, w, false, `The new chance is w ÷ (old total + w). Solve w ÷ (total + w) ≥ ${num(X / 100)} for w and round up.`),
        pctPart("other", other.name, `With that weight added, what is the new chance of the ${other.name}?`, newChance / 100, `Its weight is unchanged, but the total weight grows by the new item's weight.`),
      ],
      explanation:
        `The old total weight is \`${items.map((x) => x.w).join(" + ")} = ${W}\`.\n\n` +
        `- The new chance is \`w / (${W} + w)\`. Solve \`w / (${W} + w) ≥ ${num(X / 100)}\`: \`w ≥ ${X} × ${W} / ${100 - X}\` ≈ ${num((X * W) / (100 - X))}.\n` +
        `- ${exact ? `That is a whole number, so **w = ${w}** gives exactly ${X}%.` : `Round up to a whole number: **w = ${w}**. (Check: ${w - 1} gives ${(((w - 1) / (W + w - 1)) * 100).toFixed(2)}%, ${w} gives ${((w / (W + w)) * 100).toFixed(2)}%.)`}\n` +
        `- The new total is ${W + w}, so the ${other.name} drops to \`${other.w} / ${W + w}\`, which is ${result(newChance)}%.`,
      hints: [
        `Add up the current weights first: \`${wSum(items)}\`.`,
        `With weight w, the new item's chance is w ÷ (total + w). Set that ≥ ${num(X / 100)} and rearrange: w ≥ ${X} × total ÷ ${100 - X}.`,
        "A weight must be whole, so round up. Every other item keeps its weight but now shares a bigger total.",
      ],
      given: [...items.map((x) => ({ label: `_${x.key}`, value: x.w })), { label: "_target", value: X }].slice(0, 8),
      params: { kind: "x-addweight", items, X, other: other.key },
    };
  });
}

// loot / expert 1: two chests: the same item twice, and at least one high tier (pairs of rolls).
function xSamePair(rng) {
  return retry(() => {
    const items = makeTable(rng, rng.int(4, 6));
    const W = sum(items.map((x) => x.w));
    const rank = rng.int(2, 3);
    const tier = TIERS[rank];
    const fav = sum(items.filter((x) => TIERS.indexOf(x.tier) >= rank).map((x) => x.w));
    if (!fav) return null;
    const same = sum(items.map((x) => (x.w / W) ** 2));
    const one = 1 - (1 - fav / W) ** 2;
    if (!okPct(same * 100) || !okPct(one * 100)) return null;
    const better = andList(TIERS.slice(rank));
    return {
      prompt: `${ROLL}\n\n${tableMd(items, false)}\n\nYou open two chests; each rolls independently.`,
      answerType: "multi",
      parts: [
        pctPart("same", "Same item", "What is the chance that both chests give the same item?", same, "For each item, the chance both chests give it is (its chance)². The items are separate cases, so add them."),
        pctPart("tier", `${tier} or better`, `What is the chance that at least one chest gives an item of ${tier} rarity or better (${better} count)?`, one, "Use 1 − P(neither chest gives one)."),
      ],
      explanation:
        `The total weight is ${W}.\n\n` +
        `**Same item:** \`(${items.map((x) => `${x.w}²`).join(" + ")}) / ${W}²\` = \`${sum(items.map((x) => x.w * x.w))} / ${W * W}\` ≈ ${same.toFixed(6)}, so ${result(same * 100)}%.\n\n` +
        `**${tier} or better:** one chest gives one with \`${fav} / ${W}\`. Neither chest: \`(1 − ${fav}/${W})²\` ≈ ${((1 - fav / W) ** 2).toFixed(6)}. At least one: ≈ ${one.toFixed(6)}, so ${result(one * 100)}%.`,
      hints: [
        `Add up the weights for the total: \`${wSum(items)}\`. Each item's chance is weight ÷ total.`,
        "Both chests give item X with (chance of X)², because the chests are independent. \"The same item\" is any one of these cases, so add them up over all items.",
        `For the second part, find the chance that one chest gives ${tier} or better, then use 1 − (1 − that)².`,
      ],
      given: items.map((x) => ({ label: `_${x.key}`, value: x.w })),
      params: { kind: "x-samepair", items, rank },
    };
  });
}

// loot / expert 2: collect two specific items (inclusion–exclusion; expected chests).
function xCollect(rng) {
  return retry(() => {
    const items = makeTable(rng, rng.int(4, 6));
    const W = sum(items.map((x) => x.w));
    const i = rng.int(0, items.length - 1);
    let j;
    do j = rng.int(0, items.length - 1); while (j === i);
    const n = rng.int(5, 40);
    const A = items[i], B = items[j];
    const a = A.w / W, b = B.w / W;
    const e = 1 / a + 1 / b - 1 / (a + b);
    const both = 1 - (1 - a) ** n - (1 - b) ** n + (1 - a - b) ** n;
    if (nearHalf(e) || !okPct(both * 100)) return null;
    return {
      prompt: `${ROLL}\n\n${tableMd(items, false)}\n\nA quest needs both the **${A.name}** and the **${B.name}**. You open chests one at a time; each rolls independently.`,
      answerType: "multi",
      parts: [
        numPart("expected", "Average chests", `On average, how many chests does it take to have both?${DP2}`, e, true, "Later wait = wait for the first item + wait for the second − wait for whichever comes first."),
        pctPart("both", `Both in ${n}`, `What is the chance of having both after ${n} chests?`, both, "1 − P(no first item) − P(no second item) + P(neither), because \"neither\" was subtracted twice."),
      ],
      explanation:
        `The total weight is ${W}, so one chest gives the ${A.name} with a = \`${A.w}/${W}\` ≈ ${num(a)} and the ${B.name} with b = \`${B.w}/${W}\` ≈ ${num(b)} (never both at once).\n\n` +
        `**Average chests:** waits average 1/a and 1/b; one of the two appears with \`a + b\` per chest, so the first of them comes after 1/(a + b) on average. \`1/a + 1/b − 1/(a + b)\` ${result(e)}.\n\n` +
        `**Both in ${n}:** \`1 − (1 − a)^${n} − (1 − b)^${n} + (1 − a − b)^${n}\` ≈ ${both.toFixed(6)}, so ${result(both * 100)}%.`,
      hints: [
        `Add the weights for the total (\`${wSum(items)}\`); each item's chance is weight ÷ total. A chest gives only one item, so it can't give both at once.`,
        "Average: the wait until you have both is the later of two waits, and later + earlier = wait for the first item + wait for the second. The earlier wait ends with chance a + b per chest.",
        "Chance: count the ways to fail. P(no first item in n) = (1 − a)^n, likewise for b, and \"neither\" = (1 − a − b)^n was taken away twice, so add it back once.",
      ],
      given: [...items.map((x) => ({ label: `_${x.key}`, value: x.w })), { label: "_n", value: n }].slice(0, 8),
      params: { kind: "x-collect", items, i, j, n },
    };
  });
}

// pity / expert 0: soft pity, the rate climbs after pull S until it reaches 100%.
function xSoftPity(rng) {
  return retry(() => {
    const banner = rng.pick(BANNERS);
    const prize = rng.pick(PRIZES);
    const p = rng.pick([0.6, 0.8, 1, 1.5, 2]);
    const S = rng.int(20, 75);
    const s = rng.pick([6, 8, 10, 12, 15, 20]);
    const rate = (k) => (k <= S ? p : Math.min(100, p + (k - S) * s));
    const hard = S + Math.ceil((100 - p) / s);
    const q = 1 - p / 100;
    const reach = q ** S;
    let surv = 1, e = 0;
    const tail = [];
    for (let k = 1; k <= hard; k++) {
      e += surv; // P(T > k − 1)
      if (k > S + 1) tail.push(surv);
      surv *= 1 - rate(k) / 100;
    }
    if (!okPct(reach * 100) || nearHalf(e)) return null;
    const geo = (1 - q ** (S + 1)) / (p / 100);
    return {
      prompt: `Each pull on ${banner} has ${aN(p)} ${num(p)}% chance to give ${prize}, up to and including pull ${S}. Soft pity: from pull ${S + 1} on, the chance rises by ${s} percentage points every pull (pull ${S + 1} has ${num(p + s)}%, pull ${S + 2} has ${num(p + 2 * s)}%, and so on) until it reaches 100%. You start from zero.`,
      answerType: "multi",
      parts: [
        pctPart("reach", "Reach soft pity", `What is the chance that you reach pull ${S + 1} without the prize?`, reach, `Pulls 1 to ${S} must all miss.`),
        numPart("hard", "Guaranteed", `On which pull is the prize certain (100%) if you still haven't got it?${WHOLE}`, hard, false, `Keep adding ${s} to ${num(p)}% until the chance is at least 100%.`),
        numPart("expected", "Expected pulls", `What is the expected number of pulls to get it?${DP2}`, e, true, "Add up P(still waiting after k pulls) for k = 0, 1, 2, … until the guaranteed pull."),
      ],
      explanation:
        `**Reach soft pity:** \`${num(q)}^${S}\` ≈ ${reach.toFixed(6)}, so ${result(reach * 100)}%.\n\n` +
        `**Guaranteed:** pull ${S} + j has ${num(p)} + ${s}j %, which first reaches 100% at j = ${hard - S}: pull **${hard}**.\n\n` +
        `**Expected pulls:** E[T] = P(T > 0) + P(T > 1) + … . For k ≤ ${S}, P(T > k) = ${num(q)}^k, and those ${S + 1} terms sum to \`(1 − ${num(q)}^${S + 1}) / ${num(p / 100)}\` ≈ ${num(geo)}.\n\n` +
        `After that, each term is the previous one times the next pull's miss chance: ${tail.map((x) => num(x)).join(", ")}.\n\n` +
        `Total ${result(e)}.`,
      hints: [
        `Reaching pull ${S + 1} means pulls 1 to ${S} all miss, each with chance ${num(q)}.`,
        `E[T] = P(T > 0) + P(T > 1) + … , where P(T > k) is the chance of still waiting after k pulls. Up to k = ${S} that is \`${num(q)}^k\`: a geometric series, \`(1 - q^(_soft + 1)) / (_pct/100)\` with q = \`1 - _pct/100\`.`,
        `After pull ${S}, multiply the previous term by the next pull's miss chance (1 − its rate) to get each new term. Stop when a pull's rate reaches 100%.`,
      ],
      given: [{ label: "_pct", value: p }, { label: "_soft", value: S }, { label: "_step", value: s }],
      params: { kind: "x-softpity", p, S, s },
    };
  });
}

// pity / expert 1: the 50/50 featured rule on top of a hard pity (two prizes chained).
function x5050(rng) {
  return retry(() => {
    const banner = rng.pick(BANNERS);
    const p = rng.pick([0.6, 1, 1.5, 2, 3]);
    const N = rng.int(20, 90);
    const q = 1 - p / 100;
    const d = (k) => (k < N ? q ** (k - 1) * (p / 100) : k === N ? q ** (N - 1) : 0);
    const cdf = (k) => (k >= N ? 1 : 1 - q ** k);
    const e1 = (1 - q ** N) / (p / 100);
    const e = 1.5 * e1;
    let two = 0;
    for (let a = 1; a < N; a++) two += d(a) * cdf(N - a);
    const within = 0.5 + 0.5 * two;
    if (!okPct(within * 100) || nearHalf(e)) return null;
    return {
      prompt: `Each pull on ${banner} has ${aN(p)} ${num(p)}% chance to give a 5-star hero. Pity rule: if the first ${N - 1} pulls all miss, pull ${N} is guaranteed to give one; the counter resets after every 5-star. Each 5-star is the **featured** hero with 50% chance. If you lose that 50/50, your next 5-star is guaranteed to be the featured hero. You start from zero and want the featured hero.`,
      answerType: "multi",
      parts: [
        numPart("worst", "Worst case", `What is the largest number of pulls you could ever need?${WHOLE}`, 2 * N, false, "Picture the unluckiest run: every 5-star comes as late as possible, and the first one isn't the featured hero."),
        numPart("expected", "Expected pulls", `What is the expected number of pulls to get the featured hero?${DP2}`, e, true, "Average pulls per 5-star (with the pity), times the average number of 5-stars you need."),
        pctPart("within", `Within ${N}`, `What is the chance of getting the featured hero within your first ${N} pulls?`, within, `Either you win the first 50/50 (the first 5-star always comes by pull ${N}), or you lose it and the second 5-star also arrives by pull ${N}.`),
      ],
      explanation:
        `**Worst case:** the first 5-star can take ${N} pulls and lose the 50/50; the guaranteed one can take ${N} more: **${2 * N}**.\n\n` +
        `**Expected pulls:** one 5-star takes \`(1 − ${num(q)}^${N}) / ${num(p / 100)}\` ≈ ${num(e1)} pulls on average. You need 1 five-star half the time and 2 the other half, 1.5 on average: \`1.5 × ${num(e1)}\` ${result(e)}.\n\n` +
        `**Within ${N}:** the first 5-star always arrives by pull ${N}, so winning the 50/50 gives 0.5. Otherwise the first 5-star on pull a (chance \`${num(q)}^(a−1) × ${num(p / 100)}\`) must be followed by another within ${N} − a pulls (chance \`1 − ${num(q)}^(${N} − a)\`). Adding over a = 1 to ${N - 1} gives ≈ ${two.toFixed(6)}, so \`0.5 + 0.5 × ${two.toFixed(6)}\` ≈ ${within.toFixed(6)}, which is ${result(within * 100)}%.`,
      hints: [
        `One 5-star takes at most ${N} pulls. Think about how many 5-stars you might need in the worst case.`,
        `The average number of pulls for one 5-star with pity is \`(1 - q^_pity) / (_pct/100)\` with q = \`1 - _pct/100\`. Half the time you need one 5-star, half the time two.`,
        `For the chance within ${N} pulls: winning the first 50/50 always works. If you lose it on pull a, you need a second 5-star within the ${N} − a pulls that are left: add P(first on pull a) × P(another within ${N} − a) over a.`,
      ],
      given: [{ label: "_pct", value: p }, { label: "_pity", value: N }],
      params: { kind: "x-5050", p, N },
    };
  });
}

// pity / expert 2: a part-used pity counter and a gem budget (certain if the pity is in reach).
function xBudget(rng) {
  return retry(() => {
    const banner = rng.pick(BANNERS);
    const prize = rng.pick(PRIZES);
    const p = rng.pick([0.6, 1, 1.5, 2, 3, 5]);
    const N = rng.int(20, 90);
    const j = rng.int(0, N - 2);
    const cost = rng.pick([150, 160, 180, 200, 300]);
    const k = rng.int(3, 18);
    const G = cost * k + rng.int(0, cost - 1);
    const q = 1 - p / 100;
    const left = N - j; // the guaranteed pull is this many pulls away
    const sure = k >= left;
    const chance = sure ? 1 : 1 - q ** k;
    const e = (1 - q ** left) / (p / 100);
    if ((!sure && !okPct(chance * 100)) || nearHalf(e)) return null;
    return {
      prompt: `Each pull on ${banner} costs ${cost} gems and has ${aN(p)} ${num(p)}% chance to give ${prize}. Pity rule: if ${N - 1} pulls in a row miss, pull ${N} of that run is guaranteed to give it. You have already missed ${j} pull${j === 1 ? "" : "s"} in a row (the counter is at ${j}) and you have ${G} gems.`,
      answerType: "multi",
      parts: [
        numPart("pulls", "Pulls", `How many pulls can you afford?${WHOLE}`, k, false, "Divide the gems by the cost per pull and round down."),
        pctPart("chance", "Chance", "What is the chance you get the prize with those pulls?", chance, `First check whether the guaranteed pull (pull ${N} of the run) is within reach of those pulls.`),
        numPart("expected", "Expected pulls", `From here, what is the expected number of further pulls to get it?${DP2}`, e, true, "Only the pulls left before the guarantee matter: add P(still waiting) after 0, 1, 2, … further pulls."),
      ],
      explanation:
        `- Pulls: \`${G} / ${cost}\` ≈ ${num(G / cost)}, rounded down to **${k}**.\n` +
        `- The run is at ${j} misses, so the guaranteed pull is ${left} pull${left === 1 ? "" : "s"} away. ` +
        (sure ? `${k} ≥ ${left}, so you are certain to reach it: **100%**.` : `${k} < ${left}, so the pity can't help: \`1 − ${num(q)}^${k}\` ≈ ${chance.toFixed(6)}, which is ${result(chance * 100)}%.`) +
        `\n- Expected further pulls: past misses don't change the odds, only how close the guarantee is. \`(1 − ${num(q)}^${left}) / ${num(p / 100)}\` ${result(e)}.`,
      hints: [
        `Whole pulls only: ${G} ÷ ${cost}, rounded down.`,
        `The counter is at ${j}, so the guaranteed pull is ${N} − ${j} pulls away. If you can afford that many, you are certain to get it; if not, use 1 − (miss chance)^pulls.`,
        `Expected further pulls is like the usual pity formula, but with ${N} − ${j} pulls left before the guarantee: \`(1 - q^(_pity - _count)) / (_pct/100)\` with q = \`1 - _pct/100\`.`,
      ],
      given: [{ label: "_pct", value: p }, { label: "_pity", value: N }, { label: "_count", value: j }, { label: "_gems", value: G }, { label: "_cost", value: cost }],
      params: { kind: "x-budget", p, N, j, cost, G },
    };
  });
}

const EXPERT = {
  "drop-rates": [xAtLeastK, xDesignRate, xTwoDrops],
  crits: [xKillChance, xCritCap, xArmor],
  loot: [xAddWeight, xSamePair, xCollect],
  pity: [xSoftPity, x5050, xBudget],
};

function genExpert(subtopic, rng) {
  const list = EXPERT[subtopic];
  if (!list) throw new Error(`Unknown subtopic: ${subtopic}`);
  return list[rng.int(0, list.length - 1)](rng);
}

// ---------------------------------------------------------------------------------------------

export function generate({ subtopic, difficulty, rng }) {
  if (difficulty === "expert") return genExpert(subtopic, rng);
  checkDifficulty(difficulty);
  if (subtopic === "drop-rates") return genDrops(difficulty, rng);
  if (subtopic === "crits") return genCrits(difficulty, rng);
  if (subtopic === "loot") return genLoot(difficulty, rng);
  if (subtopic === "pity") return genPity(difficulty, rng);
  throw new Error(`Unknown subtopic: ${subtopic}`);
}

// =============================================================================================
// verify(): rebuild each situation and work it out a different way.

// Distribution of the number of drops after n independent tries, built one try at a time.
function dropDist(p, n) {
  let d = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(d.length + 1).fill(0);
    for (let k = 0; k < d.length; k++) {
      next[k] += d[k] * (1 - p);
      next[k + 1] += d[k] * p;
    }
    d = next;
  }
  return d;
}

// Probability of each pull number T giving the prize, stepping the pity counter pull by pull.
function pityDist(p, N) {
  const dist = new Array(N + 1).fill(0);
  let waiting = 1; // still without the prize before this pull
  for (let k = 1; k <= N; k++) {
    const hit = k === N ? waiting : waiting * p;
    dist[k] = hit;
    waiting -= hit;
  }
  return dist;
}

// Expected damage per attack from 100 × 100 equally likely (hit ticket, crit ticket) outcomes.
function ticketDamage(D, cPct, m, hPct) {
  let total = 0;
  for (let i = 0; i < 100; i++) {
    if (i >= hPct) continue; // miss
    for (let j = 0; j < 100; j++) total += j < cPct ? D * m : D;
  }
  return total / 10000;
}

// Every hit/miss sequence of length k with its probability; returns P(first hit is exactly on try k).
function firstOnEnum(p, k) {
  let total = 0;
  for (let mask = 0; mask < 1 << k; mask++) {
    let pr = 1;
    let first = 0;
    for (let i = 0; i < k; i++) {
      const hit = (mask >> i) & 1;
      pr *= hit ? p : 1 - p;
      if (hit && !first) first = i + 1;
    }
    if (first === k) total += pr;
  }
  return total;
}

// Expected tries until the first success, as a long sum of k · P(first success on try k).
function expTriesSeries(p) {
  let e = 0;
  let wait = 1;
  for (let k = 1; k < 200000 && wait > 1e-15; k++) {
    e += k * wait * p;
    wait *= 1 - p;
  }
  return e;
}

// Loot tables expanded into weight tickets: returns the item index for every ticket.
const tickets = (items) => items.flatMap((x, i) => new Array(x.w).fill(i));

const near = (x, truth, tol) => Number.isFinite(x) && Math.abs(x - truth) <= tol + 1e-9;
const pctOk = (x, prob) => near(x, prob * 100, 0.005);

function checkSingle(p, x) {
  const v = p.values || {};
  switch (p.kind) {
    case "expTries":
    case "expTries2": {
      const e = expTriesSeries(v.p / 100);
      return p.rounded ? near(x, e, 0.005) : Number.isInteger(x) && Math.abs(x - e) < 1e-6;
    }
    case "none":
    case "atLeast": {
      const d = dropDist(v.p / 100, v.n);
      return pctOk(x, p.kind === "none" ? d[0] : sum(d.slice(1)));
    }
    case "afterMisses": {
      // P(a drop in tries m+1 … m+n | no drop in the first m) from the unconditional distributions.
      const none = (k) => dropDist(v.p / 100, k)[0];
      return pctOk(x, (none(v.m) - none(v.m + v.n)) / none(v.m));
    }
    case "twoDrops": {
      // 200 × 200 equally likely tickets (every rate here is a multiple of 0.5%).
      let hit = 0;
      for (let a = 0; a < 200; a++) for (let b = 0; b < 200; b++) if (a < 2 * v.p || b < 2 * v.r) hit++;
      return pctOk(x, sum(dropDist(hit / 40000, v.n).slice(1)));
    }
    case "firstOn":
      return pctOk(x, firstOnEnum(v.p / 100, v.k));
    case "smallestN": {
      if (!Number.isInteger(x) || x < 1) return false;
      let none = 1;
      let n = 0;
      while (1 - none < v.T / 100 && n < 10000) { none *= 1 - v.p / 100; n++; }
      return x === n;
    }
    case "exactlyK":
      return pctOk(x, dropDist(v.p / 100, v.n)[v.k]);
    case "perHit":
    case "perHitAcc":
    case "nHits":
    case "dps":
    case "dpsAcc": {
      const perAttack = ticketDamage(v.D, v.c, v.m, v.h);
      const truth = p.kind === "nHits" ? perAttack * v.n : p.kind.startsWith("dps") ? perAttack * (v.interval ? 1 / v.interval : v.aps) : perAttack;
      return near(x, truth, 0.005);
    }
    case "needCrit": {
      // Expected damage is linear in the crit chance: interpolate between whole-percent ticket counts.
      if (!(x > 0 && x < 100)) return false;
      const c0 = Math.floor(x);
      const e0 = ticketDamage(v.D, c0, v.m, 100);
      const e1 = ticketDamage(v.D, c0 + 1, v.m, 100);
      const ex = e0 + (x - c0) * (e1 - e0);
      return Math.abs(ex - v.X) <= 0.005 * (e1 - e0) + 1e-9;
    }
    case "item":
    case "notItem": {
      const t = tickets(p.items);
      const fav = t.filter((i) => (p.kind === "item" ? i === v.i : i !== v.i)).length;
      return pctOk(x, fav / t.length);
    }
    case "tier": {
      const t = tickets(p.items);
      const rank = TIERS.indexOf(v.tier);
      const fav = t.filter((i) => (v.mode === "tier" ? p.items[i].tier === v.tier : TIERS.indexOf(p.items[i].tier) >= rank)).length;
      return pctOk(x, fav / t.length);
    }
    case "tierGiven": {
      const t = tickets(p.items);
      const pos = t.filter((i) => TIERS.indexOf(p.items[i].tier) >= v.g);
      const fav = pos.filter((i) => TIERS.indexOf(p.items[i].tier) >= v.r);
      return pos.length > 0 && pctOk(x, fav.length / pos.length);
    }
    case "evGold":
    case "evGoldN": {
      const t = tickets(p.items);
      const truth = (v.n * sum(t.map((i) => p.items[i].g))) / t.length;
      return near(x, truth, 0.005);
    }
    case "atLeastN": {
      const t = tickets(p.items);
      const one = t.filter((i) => p.items[i].tier === v.tier).length / t.length;
      return pctOk(x, sum(dropDist(one, v.n).slice(1)));
    }
    case "streak":
      return pctOk(x, dropDist(v.p / 100, v.k)[0]);
    case "pity":
      return pctOk(x, pityDist(v.p / 100, v.N)[v.N]);
    case "pityLeft": {
      const d = pityDist(v.p / 100, v.N);
      const missed = 1 - sum(d.slice(1, v.m + 1));
      return missed > 0 && pctOk(x, d[v.N] / missed);
    }
    case "exactly":
      return pctOk(x, pityDist(v.p / 100, v.N)[v.k]);
    case "within":
      return pctOk(x, sum(pityDist(v.p / 100, v.N).slice(1, v.k + 1)));
    case "expected": {
      const d = pityDist(v.p / 100, v.N);
      return near(x, sum(d.map((pr, k) => pr * k)), 0.005);
    }
    default:
      return false;
  }
}

// ---- Expert verification: rebuild each situation and count it another way ----

// Distribution of the remaining pulls R (1 … left), stepping a pity counter pull by pull.
function pityFrom(p, left) {
  const dist = new Array(left + 1).fill(0);
  let waiting = 1;
  for (let r = 1; r <= left; r++) {
    const hit = r === left ? waiting : waiting * p;
    dist[r] = hit;
    waiting -= hit;
  }
  return dist;
}

// Collect-two-things chain: states [neither, A only, B only, both], stepped one try at a time.
// pA / pB: chance per try of getting A / B; pAB: chance of both in one try (0 for one-item rolls).
function collectChain(pA, pB, pAB, n) {
  const onlyA = pA - pAB, onlyB = pB - pAB, none = 1 - pA - pB + pAB;
  let s = [1, 0, 0, 0];
  let e = 0;
  let atN = 0;
  for (let t = 1; t < 1e6; t++) {
    e += 1 - s[3]; // P(not done after t − 1 tries)
    s = [
      s[0] * none,
      s[0] * onlyA + s[1] * (1 - pB),
      s[0] * onlyB + s[2] * (1 - pA),
      s[3] + s[0] * pAB + s[1] * pB + s[2] * pA,
    ];
    if (t === n) atN = s[3];
    // Stop on the mass still in the unfinished states: 1 − s[3] can stall near 1e-14 from rounding and never
    // cross the cut-off (which ran this loop to 1e6 tries), while this sum decays geometrically.
    if (t >= n && s[0] + s[1] + s[2] < 1e-14) break;
  }
  return { e, atN };
}

function verifyExpert(p, answer) {
  if (!answer || typeof answer !== "object") return false;
  const A = (id) => {
    const v = answer[id];
    if (v === "" || v === null || v === undefined || typeof v === "boolean" || typeof v === "object") return NaN;
    return Number(v);
  };
  const whole = (id, truth) => Number.isInteger(A(id)) && A(id) === truth;
  switch (p.kind) {
    case "x-atleastk": {
      const pr = p.p / 100;
      // Grow the distribution of drops one try at a time; record the chance at n and the first target hit.
      let d = [1], need = 0, atN = 0;
      for (let m = 1; m <= 5000 && (!need || m <= p.n); m++) {
        const next = new Array(d.length + 1).fill(0);
        for (let i = 0; i < d.length; i++) { next[i] += d[i] * (1 - pr); next[i + 1] += d[i] * pr; }
        d = next;
        const al = sum(d.slice(p.k));
        if (m === p.n) atN = al;
        if (!need && al >= p.T / 100) need = m;
      }
      return pctOk(A("chance"), atN) && whole("tries", need);
    }
    case "x-designrate": {
      // Substitution: n kills at the candidate rate (± rounding) must bracket the target.
      const atLeast = (x) => { let none = 1; for (let i = 0; i < p.n; i++) none *= 1 - x / 100; return 1 - none; };
      const r = A("rate");
      if (!(r > 0 && r < 100)) return false;
      if (!(atLeast(r - 0.005) <= p.T / 100 + 1e-12 && atLeast(r + 0.005) >= p.T / 100 - 1e-12)) return false;
      let lo = 0, hi = 1;
      for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (atLeast(m * 100) < p.T / 100) lo = m; else hi = m; }
      return near(A("tries"), expTriesSeries((lo + hi) / 2), 0.005);
    }
    case "x-twodrops": {
      const a = p.pa / 100, b = p.pb / 100;
      const { e, atN } = collectChain(a, b, a * b, p.n);
      return pctOk(A("both"), atN) && near(A("expected"), e, 0.005);
    }
    case "x-killchance": {
      let hits = 0;
      while (hits * p.D < p.H) hits++;
      let crits = 0;
      while (crits <= p.k && (p.k - crits) * p.D + crits * p.D * p.m < p.H) crits++;
      // Every crit/no-crit sequence of k hits with its probability.
      let win = 0;
      for (let mask = 0; mask < 1 << p.k; mask++) {
        let dmg = 0, pr = 1;
        for (let i = 0; i < p.k; i++) {
          const c = (mask >> i) & 1;
          dmg += c ? p.D * p.m : p.D;
          pr *= c ? p.c / 100 : 1 - p.c / 100;
        }
        if (dmg >= p.H) win += pr;
      }
      return whole("hits", hits) && whole("crits", crits) && pctOk(A("chance"), win);
    }
    case "x-critcap": {
      // 100 crit tickets: a chance above 100% simply fills every ticket (the cap, counted directly).
      const a = ticketDamage(p.D, p.c + p.X, p.m, 100);
      const b = ticketDamage(p.D, p.c, p.m + p.Y / 100, 100);
      return near(A("a"), a, 0.005) && near(A("b"), b, 0.005) && answer.best === (a > b ? "Upgrade A" : "Upgrade B");
    }
    case "x-armor": {
      let total = 0;
      for (let i = 0; i < 100; i++) {
        if (i >= p.h) continue;
        for (let j = 0; j < 100; j++) total += Math.max((j < p.c ? p.D * p.m : p.D) - p.A, 1);
      }
      const normal = p.D > p.A + 1 ? p.D - p.A : 1;
      const crit = p.D * p.m > p.A + 1 ? p.D * p.m - p.A : 1;
      return near(A("normal"), normal, 0.005) && near(A("crit"), crit, 0.005) && near(A("dps"), (total / 10000) * p.aps, 0.005);
    }
    case "x-addweight": {
      const t = tickets(p.items);
      let w = 1;
      while (100 * w < p.X * (t.length + w)) w++;
      const oi = p.items.findIndex((x) => x.key === p.other);
      const t2 = t.concat(new Array(w).fill(-1));
      return whole("weight", w) && pctOk(A("other"), t2.filter((i) => i === oi).length / t2.length);
    }
    case "x-samepair": {
      const t = tickets(p.items);
      let same = 0, tier = 0;
      const hi = t.map((i) => TIERS.indexOf(p.items[i].tier) >= p.rank);
      for (let x = 0; x < t.length; x++) {
        for (let y = 0; y < t.length; y++) {
          if (t[x] === t[y]) same++;
          if (hi[x] || hi[y]) tier++;
        }
      }
      return pctOk(A("same"), same / t.length ** 2) && pctOk(A("tier"), tier / t.length ** 2);
    }
    case "x-collect": {
      const t = tickets(p.items);
      const a = t.filter((i) => i === p.i).length / t.length;
      const b = t.filter((i) => i === p.j).length / t.length;
      const { e, atN } = collectChain(a, b, 0, p.n);
      return near(A("expected"), e, 0.005) && pctOk(A("both"), atN);
    }
    case "x-softpity": {
      let r = p.p, hard = p.S + 1;
      for (r = p.p + p.s; r < 100; r += p.s) hard++;
      // P(T = k) pull by pull, then the mean as the sum of k × P(T = k).
      let waiting = 1, mean = 0;
      for (let k = 1; k <= hard; k++) {
        const rate = k <= p.S ? p.p : Math.min(100, p.p + (k - p.S) * p.s);
        const hit = waiting * (rate / 100);
        mean += k * hit;
        waiting -= hit;
      }
      return pctOk(A("reach"), dropDist(p.p / 100, p.S)[0]) && whole("hard", hard) && near(A("expected"), mean, 0.005);
    }
    case "x-5050": {
      // Markov chain over (pity counter, guarantee flag), stepped pull by pull.
      const pr = p.p / 100;
      let st = new Map([["0|0", 1]]);
      const dist = [];
      for (let t = 1; t <= 2 * p.N + 2; t++) {
        const next = new Map();
        const add = (key, v) => next.set(key, (next.get(key) || 0) + v);
        let got = 0;
        for (const [key, prob] of st) {
          const [c, g] = key.split("|").map(Number);
          const hit = prob * (c + 1 === p.N ? 1 : pr);
          if (prob - hit > 0) add(`${c + 1}|${g}`, prob - hit);
          if (g) got += hit;
          else { got += hit / 2; add("0|1", hit / 2); }
        }
        dist[t] = got;
        st = next;
      }
      let worst = 0, mean = 0, within = 0;
      dist.forEach((v, t) => { if (v > 0) worst = t; mean += t * v; if (t <= p.N) within += v; });
      return whole("worst", worst) && near(A("expected"), mean, 0.005) && pctOk(A("within"), within);
    }
    case "x-budget": {
      let gems = p.G, pulls = 0;
      while (gems >= p.cost) { gems -= p.cost; pulls++; }
      const dist = pityFrom(p.p / 100, p.N - p.j);
      const chance = sum(dist.slice(1, pulls + 1));
      const mean = sum(dist.map((v, r) => v * r));
      return whole("pulls", pulls) && pctOk(A("chance"), chance) && near(A("expected"), mean, 0.005);
    }
    default:
      return false;
  }
}

export function verify(question, answer) {
  const p = question && question.params;
  if (!p) return false;
  if (typeof p.kind === "string" && p.kind.startsWith("x-")) return verifyExpert(p, answer);

  if (question.answerType === "choice") {
    const ch = question.choices;
    if (!Array.isArray(ch) || ch.length !== 4 || new Set(ch).size !== 4) return false;
    if (!ch.includes(String(answer))) return false;
  }

  if (question.answerType === "multi") {
    if (!answer || typeof answer !== "object") return false;
    const A = (id) => Number(answer[id]);
    if (p.kind === "dropMulti") {
      const d = dropDist(p.p / 100, p.n);
      return pctOk(A("chance"), sum(d.slice(1))) && checkSingle({ kind: "smallestN", values: { p: p.p, T: p.T } }, A("tries"));
    }
    if (p.kind === "critMulti") {
      const a = ticketDamage(p.A.D, p.A.c, p.A.m, 100) * p.A.aps;
      const b = ticketDamage(p.B.D, p.B.c, p.B.m, 100) * p.B.aps;
      return near(A("dps-a"), a, 0.005) && near(A("dps-b"), b, 0.005) && answer.best === (a > b ? "Weapon A" : "Weapon B");
    }
    if (p.kind === "lootMulti") {
      const t = tickets(p.items);
      const tier = t.filter((i) => p.items[i].tier === p.tier).length / t.length;
      const ev = sum(t.map((i) => p.items[i].g)) / t.length;
      return pctOk(A("tier"), tier) && near(A("gold"), ev, 0.005) && near(A("total"), ev * p.n, 0.005);
    }
    if (p.kind === "pityMulti") {
      const d = pityDist(p.p / 100, p.N);
      return pctOk(A("pity"), d[p.N]) && near(A("expected"), sum(d.map((pr, k) => pr * k)), 0.005);
    }
    return false;
  }

  if (answer === "" || answer === null || answer === undefined) return false;
  const x = Number(answer);
  if (!Number.isFinite(x)) return false;
  return checkSingle(p, x);
}
