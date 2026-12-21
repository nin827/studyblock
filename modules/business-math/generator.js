// Business math generator. Uses only the seeded rng passed in by the engine.
// Easy answers are whole numbers; medium/hard answers are rounded to 2 decimals (tolerance 0.005).
// Percent answers are typed as plain numbers, without the % sign.

// Rounding half away from zero, answer strings (2 dp) and intermediate numbers (up to 4 dp) come from mathutil.
import { fmtAnswer as fmtAns, fmtNum, round2, isHalfStep } from "../../js/lib/mathutil.js";
const num = (n) => fmtNum(n);

// Dollar amounts: "$240" for whole dollars, "$12.50" otherwise.
function cash(n) {
  const r = round2(n);
  return Number.isInteger(r) ? `$${r}` : `$${r.toFixed(2)}`;
}

const years = (t) => (t === 1 ? "1 year" : `${t} years`);
const PCT_NOTE = " Answer as a number without the % sign.";

// Final line of an explanation, e.g. "= **$36**" or "≈ 25.3731%, which rounds to **25.37%**".
function result(exact, rounded, unit) {
  const show = (s) => (unit === "money" ? `$${s}` : `${s}%`);
  const shown = fmtAns(exact, rounded);
  if (!rounded || Math.abs(exact - Number(shown)) < 1e-9) return `= **${show(shown)}**`;
  return `≈ ${show(exact.toFixed(4))}, which rounds to **${show(shown)}**`;
}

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

// Turn a solved question into either a typed-number or a multiple-choice question.
function finish(base, exact, rounded, candidates, rng) {
  if (rng.next() < 0.35) {
    const { answer, choices } = buildChoices(exact, candidates, rounded, rng);
    return { ...base, answer, answerType: "choice", choices };
  }
  return { ...base, answer: rounded ? round2(exact) : exact, answerType: "number", choices: undefined };
}

function checkDifficulty(difficulty) {
  if (difficulty !== "easy" && difficulty !== "medium" && difficulty !== "hard") {
    throw new Error(`Unknown difficulty: ${difficulty}`);
  }
}

function genPercent(difficulty, rng) {
  checkDifficulty(difficulty);
  const rounded = difficulty !== "easy";
  const kind = rng.pick(rounded ? ["of", "change", "original"] : ["of", "change"]);
  const end = rounded ? " Round to 2 decimal places." : "";
  let prompt, exact, unit, explanation, candidates, values;

  if (kind === "of") {
    let p, N;
    if (difficulty === "easy") {
      p = rng.pick([5, 10, 15, 20, 25, 30, 40, 50, 60, 75]);
      N = 20 * rng.int(1, 30); // p is a multiple of 5 and N of 20, so p% of N is whole
    } else if (difficulty === "medium") {
      p = rng.int(1, 99);
      N = rng.int(20, 2000);
    } else {
      p = rng.int(1, 999) / 10;
      N = rng.int(1000, 99999) / 100;
    }
    exact = (p * N) / 100;
    unit = "money";
    values = { p, N };
    prompt = `What is ${num(p)}% of ${cash(N)}? Give your answer in dollars.${end}`;
    explanation =
      `Turn the percent into a decimal and multiply.\n\n` +
      `\`${num(p)} / 100 × ${num(N)}\` ${result(exact, rounded, unit)}`;
    candidates = [p * N, N + exact, N - exact]; // forgot to divide by 100, gave the increased total, gave what is left
  } else if (kind === "change") {
    let A, B;
    if (difficulty === "easy") {
      A = 20 * rng.int(1, 25);
      const p = rng.pick([10, 20, 25, 50, 75, 100, -10, -20, -25, -50, -75]);
      B = A + (A * p) / 100; // whole, since A is a multiple of 20 and p of 5
    } else if (difficulty === "medium") {
      A = rng.int(20, 500);
      do {
        B = rng.int(20, 500);
      } while (B === A);
    } else {
      A = rng.int(1000, 99999) / 100;
      do {
        B = rng.int(1000, 99999) / 100;
      } while (B === A);
    }
    exact = ((B - A) * 100) / A;
    unit = "pct";
    values = { A, B };
    prompt = `A price changes from ${cash(A)} to ${cash(B)}. What is the percent change? Use a negative number for a decrease.${PCT_NOTE}${end}`;
    explanation =
      `Percent change = (new - old) / old × 100.\n\n` +
      `\`(${num(B)} - ${num(A)}) / ${num(A)} × 100 = ${num(B - A)} / ${num(A)} × 100\` ${result(exact, rounded, unit)}`;
    candidates = [((B - A) * 100) / B, B - A, -exact]; // divided by the new price, dollar change, sign flipped
  } else {
    // Reverse percentage (medium/hard): find the price before the change.
    const up = rng.next() < 0.5;
    let p, A0;
    if (difficulty === "medium") {
      p = rng.int(5, 50);
      A0 = rng.int(20, 500);
    } else {
      p = rng.int(50, 600) / 10;
      A0 = rng.int(1000, 99999) / 100;
    }
    const f = up ? 1 + p / 100 : 1 - p / 100;
    const B = round2(A0 * f);
    exact = B / f;
    unit = "money";
    values = { p: up ? p : -p, B };
    prompt = `After a ${num(p)}% ${up ? "increase" : "decrease"}, a price is ${cash(B)}. What was the original price, in dollars?${end}`;
    explanation =
      `The new price is ${num(f * 100)}% of the original, so divide by ${num(f)} (not ${up ? "subtract" : "add"} ${num(p)}% of the new price).\n\n` +
      `\`${num(B)} / ${num(f)}\` ${result(exact, rounded, unit)}`;
    candidates = [B * (2 - f), B * f, up ? B - p : B + p]; // applied the opposite percent to the new price, applied it again, used % as dollars
  }

  const base = {
    prompt,
    tolerance: rounded ? 0.005 : 0,
    explanation,
    params: { kind, values, rounded },
  };
  return finish(base, exact, rounded, candidates, rng);
}

function genInterest(difficulty, rng) {
  checkDifficulty(difficulty);
  const rounded = difficulty !== "easy";
  const kind = rng.pick(
    difficulty === "easy"
      ? ["simple-interest", "simple-total"]
      : difficulty === "medium"
        ? ["simple-interest", "simple-total", "simple-rate", "compound-total"]
        : ["simple-rate", "compound-total", "compound-interest"]
  );
  const end = rounded ? " Round to 2 decimal places." : "";
  let P, r, t;
  if (difficulty === "easy") {
    P = 100 * rng.int(1, 50); // a multiple of 100 keeps simple interest whole
    r = rng.int(1, 10);
    t = rng.int(1, 5);
  } else if (difficulty === "medium") {
    P = 50 * rng.int(10, 400);
    r = rng.int(2, 12);
    t = rng.int(2, 10);
  } else {
    P = rng.int(100000, 5000000) / 100;
    r = rng.int(10, 150) / 10;
    t = rng.int(2, 30);
  }
  const simpleI = (P * r * t) / 100;
  const growth = 1 + r / 100;
  const compoundA = P * Math.pow(growth, t);

  let prompt, exact, unit, explanation, candidates, values;
  if (kind === "simple-interest") {
    exact = simpleI;
    unit = "money";
    values = { P, r, t };
    prompt = `${cash(P)} is invested at ${num(r)}% simple interest per year for ${years(t)}. How much interest does it earn, in dollars?${end}`;
    explanation =
      `Simple interest: \`I = P × r × t\`, with r as a decimal.\n\n` +
      `\`I = ${num(P)} × ${num(r)} / 100 × ${t}\` ${result(exact, rounded, unit)}`;
    candidates = [P * r * t, (P * r) / 100, P + simpleI]; // forgot /100, only one year, gave the total
  } else if (kind === "simple-total") {
    exact = P + simpleI;
    unit = "money";
    values = { P, r, t };
    prompt = `${cash(P)} is invested at ${num(r)}% simple interest per year for ${years(t)}. What is the total amount (principal plus interest) at the end, in dollars?${end}`;
    explanation =
      `Simple interest: \`I = P × r × t = ${num(P)} × ${num(r)} / 100 × ${t} = ${num(simpleI)}\`.\n\n` +
      `Total: \`A = P + I = ${num(P)} + ${num(simpleI)}\` ${result(exact, rounded, unit)}`;
    candidates = [simpleI, compoundA, P + (P * r) / 100]; // interest only, compounded by mistake, only one year
  } else if (kind === "simple-rate") {
    const I = round2(simpleI);
    exact = (100 * I) / (P * t);
    unit = "pct";
    values = { P, t, I };
    prompt = `${cash(P)} is invested at simple interest for ${years(t)} and earns ${cash(I)} in interest. What is the annual interest rate?${PCT_NOTE}${end}`;
    explanation =
      `Rearrange \`I = P × r × t\` to \`r = I / (P × t)\`, then multiply by 100 for a percent.\n\n` +
      `\`${num(I)} / (${num(P)} × ${t}) × 100\` ${result(exact, rounded, unit)}`;
    candidates = [(100 * I) / P, I / (P * t), (100 * I * t) / P]; // forgot the time, forgot ×100, multiplied by t
  } else if (kind === "compound-total") {
    exact = compoundA;
    unit = "money";
    values = { P, r, t };
    prompt = `${cash(P)} is invested at ${num(r)}% per year, compounded annually, for ${years(t)}. What is the total amount at the end, in dollars?${end}`;
    explanation =
      `Compound interest: \`A = P × (1 + r)^t\`, with r as a decimal.\n\n` +
      `\`A = ${num(P)} × ${num(growth)}^${t}\` ${result(exact, rounded, unit)}`;
    candidates = [P + simpleI, compoundA - P, P * Math.pow(growth, t - 1)]; // simple interest instead, interest only, one year short
  } else {
    exact = compoundA - P;
    unit = "money";
    values = { P, r, t };
    prompt = `${cash(P)} is invested at ${num(r)}% per year, compounded annually, for ${years(t)}. How much interest does it earn in total, in dollars?${end}`;
    explanation =
      `First the final amount: \`A = P × (1 + r)^t = ${num(P)} × ${num(growth)}^${t} ≈ ${compoundA.toFixed(4)}\`.\n\n` +
      `Then the interest: \`I = A - P = ${compoundA.toFixed(4)} - ${num(P)}\` ${result(exact, rounded, unit)}`;
    candidates = [simpleI, compoundA, P * Math.pow(growth, t - 1) - P]; // simple interest instead, total instead of interest, one year short
  }

  const base = {
    prompt,
    tolerance: rounded ? 0.005 : 0,
    explanation,
    params: { kind, values, rounded },
  };
  return finish(base, exact, rounded, candidates, rng);
}

function genMargins(difficulty, rng) {
  checkDifficulty(difficulty);
  const rounded = difficulty !== "easy";
  const easy = difficulty === "easy";
  const kind = rng.pick(difficulty === "hard" ? ["price", "markup", "margin", "target"] : ["price", "markup", "margin"]);
  const end = rounded ? " Round to 2 decimal places." : "";
  const MARKUPS = [10, 20, 25, 30, 40, 50, 60, 75, 100];
  const MARGINS = [10, 20, 25, 30, 40, 50, 60, 75];
  let prompt, exact, unit, explanation, candidates, values;

  if (kind === "price") {
    let C, m;
    if (easy) {
      C = 20 * rng.int(1, 25); // with m a multiple of 5 the price is whole
      m = rng.pick(MARKUPS);
    } else if (difficulty === "medium") {
      C = rng.int(10, 500);
      m = rng.int(5, 80);
    } else {
      C = rng.int(500, 50000) / 100;
      m = rng.int(50, 1500) / 10;
    }
    exact = (C * (100 + m)) / 100;
    unit = "money";
    values = { C, m };
    prompt = `An item costs ${cash(C)}. The seller adds a ${num(m)}% markup on cost. What is the selling price, in dollars?${end}`;
    explanation =
      `Selling price = cost × (1 + markup), with the markup as a decimal.\n\n` +
      `\`${num(C)} × (1 + ${num(m)} / 100) = ${num(C)} × ${num(1 + m / 100)}\` ${result(exact, rounded, unit)}`;
    candidates = [m < 100 ? C / (1 - m / 100) : NaN, (C * m) / 100, C + m]; // treated it as a margin, markup amount only, % as dollars
  } else if (kind === "markup" || kind === "margin") {
    let C, S;
    if (easy && kind === "markup") {
      C = 20 * rng.int(1, 25);
      S = (C * (100 + rng.pick(MARKUPS))) / 100;
    } else if (easy) {
      S = 20 * rng.int(1, 25);
      C = S - (S * rng.pick(MARGINS)) / 100;
    } else if (difficulty === "medium") {
      C = rng.int(10, 500);
      S = C + rng.int(1, C);
    } else {
      const cents = rng.int(500, 50000);
      C = cents / 100;
      S = (cents + rng.int(1, cents)) / 100;
    }
    values = { C, S };
    unit = "pct";
    const markupPct = ((S - C) * 100) / C;
    const marginPct = ((S - C) * 100) / S;
    if (kind === "markup") {
      exact = markupPct;
      const hint = easy ? " (Markup is profit as a percent of cost.)" : "";
      prompt = `An item costs ${cash(C)} and sells for ${cash(S)}. What is the markup percentage?${hint}${PCT_NOTE}${end}`;
      explanation =
        `Markup = profit / cost × 100.\n\n` +
        `\`(${num(S)} - ${num(C)}) / ${num(C)} × 100 = ${num(S - C)} / ${num(C)} × 100\` ${result(exact, rounded, unit)}`;
      candidates = [marginPct, S - C, (S * 100) / C]; // gave the margin, profit in dollars, price as % of cost
    } else {
      exact = marginPct;
      const hint = easy ? " (Margin is profit as a percent of the selling price.)" : "";
      prompt = `An item costs ${cash(C)} and sells for ${cash(S)}. What is the profit margin percentage?${hint}${PCT_NOTE}${end}`;
      explanation =
        `Margin = profit / selling price × 100.\n\n` +
        `\`(${num(S)} - ${num(C)}) / ${num(S)} × 100 = ${num(S - C)} / ${num(S)} × 100\` ${result(exact, rounded, unit)}`;
      candidates = [markupPct, S - C, (C * 100) / S]; // gave the markup, profit in dollars, cost as % of price
    }
  } else {
    // Hard only: price needed for a target margin.
    const C = rng.int(500, 50000) / 100;
    const g = rng.int(10, 60);
    exact = (C * 100) / (100 - g);
    unit = "money";
    values = { C, g };
    prompt = `An item costs ${cash(C)}. What selling price gives a ${g}% profit margin, in dollars?${end}`;
    explanation =
      `Margin is measured on the selling price, so cost = price × (1 - margin) and price = cost / (1 - margin).\n\n` +
      `\`${num(C)} / (1 - ${g} / 100) = ${num(C)} / ${num(1 - g / 100)}\` ${result(exact, rounded, unit)}`;
    candidates = [(C * (100 + g)) / 100, (C * (100 - g)) / 100, C + g]; // used it as a markup, subtracted, % as dollars
  }

  const base = {
    prompt,
    tolerance: rounded ? 0.005 : 0,
    explanation,
    params: { kind, values, rounded },
  };
  return finish(base, exact, rounded, candidates, rng);
}

// Given values for the calculator: the numbers stated in the prompt, as they are written there
// (percentages as the plain percent number, e.g. 15 for "15%"). Built from params after the question
// is made, so it never touches the rng.
function givenFor(kind, k) {
  switch (kind) {
    case "of":
      return [["_percent", k.p], ["_amount", k.N]];
    case "change":
      return [["_old", k.A], ["_new", k.B]];
    case "original":
      return [["_percent", Math.abs(k.p)], ["_new_price", k.B]];
    case "simple-interest":
    case "simple-total":
    case "compound-total":
    case "compound-interest":
      return [["_principal", k.P], ["_rate", k.r], ["_years", k.t]];
    case "simple-rate":
      return [["_principal", k.P], ["_years", k.t], ["_interest", k.I]];
    case "price":
      return [["_cost", k.C], ["_markup", k.m]];
    case "markup":
    case "margin":
      return [["_cost", k.C], ["_price", k.S]];
    case "target":
      return [["_cost", k.C], ["_margin", k.g]];
    case "chain":
      return [["_first", k.a], ["_second", k.b]];
    case "discount-tax":
      return [["_list", k.P], ["_discount", k.d], ["_tax", k.t]];
    case "reverse-two":
      return [["_first", k.d], ["_second", k.e], ["_paid", k.X]];
    case "nested":
      return [["_staff", k.N], ["_sales_pct", k.p], ["_leader_pct", k.q]];
    case "years-to-exceed":
      return [["_principal", k.P], ["_rate", k.r], ["_goal", k.T]];
    case "compare-simple":
      return [["_principal", k.P], ["_rate", k.r], ["_years", k.t]];
    case "two-stage":
      return [["_principal", k.P], ["_rate1", k.r1], ["_years1", k.n1], ["_rate2", k.r2], ["_years2", k.n2]];
    case "markup-margin":
      return [["_markup", k.m]];
    case "margin-markup":
      return [["_margin", k.g]];
    case "markup-discount":
      return [["_cost", k.C], ["_markup", k.m], ["_discount", k.d]];
    default:
      return [];
  }
}

function withGiven(q) {
  const p = q.params || {};
  const given = givenFor(p.kind, p.values || {})
    .filter(([, value]) => Number.isFinite(value))
    .map(([label, value]) => ({ label, value }));
  return given.length ? { ...q, given } : q;
}

// ---- Hard level (ticket 032): every question chains two or more steps; none reuses an easy/medium kind. ----
const ok2 = (x) => Number.isFinite(x) && !isHalfStep(x, 2, 1e-4);
const signedPct = (n) => `${n < 0 ? "falls" : "rises"} by ${num(Math.abs(n))}%`;

function genHard(subtopic, rng) {
  const end = " Round to 2 decimal places.";
  let kind, prompt, exact, unit, explanation, candidates, values;
  let rounded = true;

  if (subtopic === "percentages") {
    kind = rng.pick(["chain", "discount-tax", "reverse-two", "nested"]);
    if (kind === "chain") {
      let a, b;
      do {
        a = 5 * rng.int(2, 10) * (rng.next() < 0.5 ? 1 : -1);
        b = 5 * rng.int(2, 10) * (rng.next() < 0.5 ? 1 : -1);
        exact = ((100 + a) * (100 + b)) / 100 - 100;
      } while (Math.abs(exact) < 0.5 || !ok2(exact));
      unit = "pct";
      values = { a, b };
      prompt = `A price first ${signedPct(a)} and then, from that new price, ${signedPct(b)}. What is the overall percent change from the starting price to the final price? Use a negative number for a decrease.${PCT_NOTE}${end}`;
      explanation =
        `Each change multiplies the price: × ${num(1 + a / 100)}, then × ${num(1 + b / 100)}. Percents of different bases don't add.\n\n` +
        `\`(${num(1 + a / 100)} × ${num(1 + b / 100)} - 1) × 100\` ${result(exact, true, unit)}`;
      candidates = [a + b, (a + b) / 2, -exact];
    } else if (kind === "discount-tax") {
      let P, d, t;
      do {
        P = rng.int(20, 400);
        d = rng.pick([10, 15, 20, 25, 30, 40]);
        t = rng.pick([5, 8, 10, 12, 15, 20]);
        exact = (P * (100 - d) * (100 + t)) / 10000;
      } while (!ok2(exact));
      unit = "money";
      values = { P, d, t };
      prompt = `A jacket has a list price of ${cash(P)}. It is sold ${d}% off, and then ${t}% sales tax is added to the reduced price. How much does the customer pay, in dollars?${end}`;
      explanation =
        `Discount first, then tax on the reduced price: multiply by ${num(1 - d / 100)} and then by ${num(1 + t / 100)}.\n\n` +
        `\`${num(P)} × ${num(1 - d / 100)} × ${num(1 + t / 100)}\` ${result(exact, true, unit)}`;
      candidates = [(P * (100 + t - d)) / 100, (P * (100 + t)) / 100, (P * (100 - d)) / 100];
    } else if (kind === "reverse-two") {
      let d, e, X, O;
      do {
        d = rng.pick([10, 15, 20, 25, 30, 40]);
        e = rng.pick([5, 10, 15, 20]);
        O = rng.int(2000, 40000) / 100;
        X = round2((O * (100 - d) * (100 - e)) / 10000);
        exact = (X * 10000) / ((100 - d) * (100 - e));
      } while (!ok2(exact));
      unit = "money";
      values = { d, e, X };
      prompt = `A coat is reduced by ${d}% in a sale. At the till, a further ${e}% is taken off the sale price, and the customer pays ${cash(X)}. What was the coat's price before the sale, in dollars?${end}`;
      explanation =
        `The two reductions multiply: price paid = original × ${num(1 - d / 100)} × ${num(1 - e / 100)}. Undo them by dividing.\n\n` +
        `\`${num(X)} / (${num(1 - d / 100)} × ${num(1 - e / 100)})\` ${result(exact, true, unit)}`;
      candidates = [X / (1 - (d + e) / 100), X * (1 + (d + e) / 100), (X * (100 + d)) / 100];
    } else {
      let N, p, q;
      do {
        N = 100 * rng.int(2, 40);
        p = 5 * rng.int(2, 16);
        q = 5 * rng.int(2, 16);
        exact = (N * p * q) / 10000;
      } while (!ok2(exact));
      unit = "count";
      values = { N, p, q };
      prompt = `A company has ${N} employees. ${p}% of them work in sales, and ${q}% of the sales staff are team leaders. How many team leaders are there in sales?${end}`;
      explanation =
        `Take the percentage of a percentage: first the sales staff, then the team leaders among them.\n\n` +
        `\`${num(N)} × ${num(p / 100)} × ${num(q / 100)}\` = **${fmtAns(exact, true)}**`;
      candidates = [(N * (p + q)) / 100, (N * p) / 100, (N * q) / 100];
    }
  } else if (subtopic === "interest") {
    kind = rng.pick(["years-to-exceed", "compare-simple", "two-stage"]);
    unit = "money";
    if (kind === "years-to-exceed") {
      rounded = false;
      let P, r, T, n;
      for (let tries = 0; ; tries++) {
        P = 100 * rng.int(10, 200);
        r = rng.pick([4, 5, 6, 8, 10, 12]);
        n = rng.int(3, 14);
        const g = 1 + r / 100;
        const b1 = P * Math.pow(g, n - 1);
        const b2 = P * Math.pow(g, n);
        T = Math.round((b1 + ((b2 - b1) * rng.int(30, 70)) / 100) / 10) * 10;
        if (T > b1 + 2 && T < b2 - 2) break;
        if (tries > 500) throw new Error("business-math: could not draw a threshold");
      }
      exact = n;
      unit = "years";
      values = { P, r, T };
      prompt = `${cash(P)} is invested at ${num(r)}% per year, compounded annually. At the end of which year does the balance first go above ${cash(T)}? Give the number of years.`;
      explanation =
        `Grow the balance by × ${num(1 + r / 100)} each year until it passes ${cash(T)}.\n\n` +
        `After ${n - 1} years it is about ${(P * Math.pow(1 + r / 100, n - 1)).toFixed(2)}, still below. After ${n} years it is about ${(P * Math.pow(1 + r / 100, n)).toFixed(2)}, so the answer is **${n}**.`;
      candidates = [n - 1, n + 1, n + 2];
    } else if (kind === "compare-simple") {
      let P, r, t;
      do {
        P = 100 * rng.int(5, 100);
        r = rng.int(4, 12);
        t = rng.int(2, 6);
        exact = P * Math.pow(1 + r / 100, t) - P - (P * r * t) / 100;
      } while (!ok2(exact));
      values = { P, r, t };
      prompt = `${cash(P)} is invested for ${years(t)} at ${num(r)}% per year. How much more interest does it earn with annual compounding than with simple interest, in dollars?${end}`;
      explanation =
        `Compound interest: \`P × (1 + r)^t - P = ${num(P)} × ${num(1 + r / 100)}^${t} - ${num(P)}\`.\n\n` +
        `Simple interest: \`P × r × t = ${num(P)} × ${num(r / 100)} × ${t} = ${num((P * r * t) / 100)}\`.\n\n` +
        `Difference: ${result(exact, true, unit)}`;
      candidates = [P * Math.pow(1 + r / 100, t) - P, (P * r * t) / 100, P * Math.pow(1 + r / 100, t) - (P * r * t) / 100];
    } else {
      let P, r1, n1, r2, n2;
      do {
        P = 100 * rng.int(5, 100);
        r1 = rng.int(3, 10);
        r2 = rng.int(3, 12);
        n1 = rng.int(2, 5);
        n2 = rng.int(2, 5);
        exact = P * Math.pow(1 + r1 / 100, n1) * Math.pow(1 + r2 / 100, n2);
      } while (!ok2(exact) || r1 === r2);
      values = { P, r1, n1, r2, n2 };
      prompt = `${cash(P)} is invested at ${num(r1)}% per year, compounded annually, for ${years(n1)}. The rate then changes to ${num(r2)}% per year, still compounded annually, for a further ${years(n2)}. What is the total amount at the end, in dollars?${end}`;
      explanation =
        `Grow in two stages: the first stage's result is the principal of the second.\n\n` +
        `\`${num(P)} × ${num(1 + r1 / 100)}^${n1} × ${num(1 + r2 / 100)}^${n2}\` ${result(exact, true, unit)}`;
      candidates = [P * Math.pow(1 + r1 / 100, n1 + n2), P * Math.pow(1 + r2 / 100, n1 + n2), P * Math.pow(1 + (r1 + r2) / 100, n1 + n2)];
    }
  } else {
    kind = rng.pick(["target", "markup-margin", "margin-markup", "markup-discount"]);
    if (kind === "target") {
      let C, g;
      do {
        C = rng.int(10, 500);
        g = rng.int(10, 60);
        exact = (C * 100) / (100 - g);
      } while (!ok2(exact));
      unit = "money";
      values = { C, g };
      prompt = `An item costs ${cash(C)}. What selling price gives a ${g}% profit margin, in dollars?${end}`;
      explanation =
        `Margin is measured on the selling price, so cost = price × (1 - margin) and price = cost / (1 - margin).\n\n` +
        `\`${num(C)} / (1 - ${g} / 100) = ${num(C)} / ${num(1 - g / 100)}\` ${result(exact, true, unit)}`;
      candidates = [(C * (100 + g)) / 100, (C * (100 - g)) / 100, C + g];
    } else if (kind === "markup-margin") {
      let m;
      do {
        m = rng.pick([10, 20, 25, 30, 40, 50, 60, 75, 80, 100, 125, 150, 200]);
        exact = (m * 100) / (100 + m);
      } while (!ok2(exact));
      unit = "pct";
      values = { m };
      prompt = `A shop prices every item at a ${m}% markup on cost. What profit margin percentage does it earn on each sale?${PCT_NOTE}${end}`;
      explanation =
        `Take a cost of 100: the price is ${100 + m} and the profit is ${m}. Margin is profit as a percent of the **price**.\n\n` +
        `\`${m} / ${100 + m} × 100\` ${result(exact, true, unit)}`;
      candidates = [m, 100 - m, (m * 100) / (100 - m > 0 ? 100 - m : 1)];
    } else if (kind === "margin-markup") {
      let g;
      do {
        g = 5 * rng.int(2, 13);
        exact = (g * 100) / (100 - g);
      } while (!ok2(exact));
      unit = "pct";
      values = { g };
      prompt = `A shop earns a ${g}% profit margin on every sale. What markup on cost does that equal?${PCT_NOTE}${end}`;
      explanation =
        `Take a price of 100: the profit is ${g} and the cost is ${100 - g}. Markup is profit as a percent of the **cost**.\n\n` +
        `\`${g} / ${100 - g} × 100\` ${result(exact, true, unit)}`;
      candidates = [g, 100 - g, (g * 100) / (100 + g)];
    } else {
      let C, m, d;
      do {
        C = rng.int(20, 400);
        m = rng.pick([40, 50, 60, 75, 100, 120, 150]);
        d = rng.pick([10, 15, 20, 25]);
        const S = (C * (100 + m) * (100 - d)) / 10000;
        exact = ((S - C) * 100) / S;
      } while (!ok2(exact));
      unit = "pct";
      values = { C, m, d };
      prompt = `A shop buys an item for ${cash(C)} and marks it up by ${m}% on cost. In a sale it takes ${d}% off that price. What profit margin does it make on the sale price?${PCT_NOTE}${end}`;
      const S = (C * (100 + m) * (100 - d)) / 10000;
      explanation =
        `Marked price: \`${num(C)} × ${num(1 + m / 100)}\`. Sale price: that × ${num(1 - d / 100)} = ${num(S)}.\n\n` +
        `Margin = profit / sale price × 100 = \`(${num(S)} - ${num(C)}) / ${num(S)} × 100\` ${result(exact, true, unit)}`;
      candidates = [((S - C) * 100) / C, m - d, ((C * (100 + m)) / 100 - C) * 100 / ((C * (100 + m)) / 100)];
    }
  }

  const base = { prompt, tolerance: rounded ? 0.005 : 0, explanation, params: { kind, values, rounded } };
  return finish(base, exact, rounded, candidates, rng);
}

function generateRaw(subtopic, difficulty, rng) {
  if (difficulty === "hard") return genHard(subtopic, rng);
  if (subtopic === "percentages") return genPercent(difficulty, rng);
  if (subtopic === "interest") return genInterest(difficulty, rng);
  if (subtopic === "margins") return genMargins(difficulty, rng);
  throw new Error(`Unknown subtopic: ${subtopic}`);
}

export function generate({ subtopic, difficulty, rng }) {
  const q = withHints(withGiven(generateRaw(subtopic, difficulty, rng)));
  const visual = visualFor(q.params);
  return visual ? { ...q, visual } : q;
}

// Question visual (ticket 026): a written-style table of the numbers in the prompt, with "?" in the
// asked cell. Built from params after the question is made (no rng), so seeds are unchanged.
function visualFor(p) {
  if (!p || !p.values) return undefined;
  const k = p.values;
  const sign = (n) => `${n < 0 ? "-" : "+"}${num(Math.abs(n))}%`;
  const t = (caption, columns, row) => ({ kind: "table", caption, columns, rows: [row] });
  switch (p.kind) {
    case "of":
      return t("Percentage of an amount", ["Percent", "Amount", "Answer"], [`${num(k.p)}%`, cash(k.N), "?"]);
    case "change":
      return t("Price change", ["Old price", "New price", "Change (%)"], [cash(k.A), cash(k.B), "?"]);
    case "original":
      return t("Price after a change", ["Original price", "Change", "New price"], ["?", sign(k.p), cash(k.B)]);
    case "simple-interest":
      return t("Simple interest", ["Principal", "Rate / year", "Years", "Interest"], [cash(k.P), `${num(k.r)}%`, String(k.t), "?"]);
    case "simple-total":
      return t("Simple interest", ["Principal", "Rate / year", "Years", "Total"], [cash(k.P), `${num(k.r)}%`, String(k.t), "?"]);
    case "simple-rate":
      return t("Simple interest", ["Principal", "Years", "Interest", "Rate / year"], [cash(k.P), String(k.t), cash(k.I), "?"]);
    case "compound-total":
      return t("Compounded annually", ["Principal", "Rate / year", "Years", "Total"], [cash(k.P), `${num(k.r)}%`, String(k.t), "?"]);
    case "compound-interest":
      return t("Compounded annually", ["Principal", "Rate / year", "Years", "Interest"], [cash(k.P), `${num(k.r)}%`, String(k.t), "?"]);
    case "price":
      return t("Markup on cost", ["Cost", "Markup", "Selling price"], [cash(k.C), `${num(k.m)}%`, "?"]);
    case "markup":
      return t("Cost and price", ["Cost", "Selling price", "Markup (%)"], [cash(k.C), cash(k.S), "?"]);
    case "margin":
      return t("Cost and price", ["Cost", "Selling price", "Margin (%)"], [cash(k.C), cash(k.S), "?"]);
    case "target":
      return t("Target margin", ["Cost", "Margin", "Selling price"], [cash(k.C), `${num(k.g)}%`, "?"]);
    default:
      return undefined;
  }
}

// Guided-mode hints: built from params after the question is made (never touches the rng). They use
// the same `_labels` as the given values and stop at the substituted expression, never its value.
// An intermediate number is left out when it happens to equal the answer (e.g. a $25 change on $100).
function hintsFor(kind, k, rounded) {
  const fin = rounded ? " Round to 2 decimal places." : " The answer is a whole number.";
  const same = (a, b) => Math.abs(a - b) < 1e-9;
  switch (kind) {
    case "of":
      return [
        `Percent means "out of 100", so ${num(k.p)}% is ${num(k.p)} / 100 = ${num(k.p / 100)} as a decimal.`,
        `Multiply the decimal by the amount: \`_percent / 100 * _amount\` = ${num(k.p)} / 100 × ${num(k.N)}.${fin}`,
      ];
    case "change": {
      const d = k.B - k.A;
      const ans = ((k.B - k.A) * 100) / k.A;
      return [
        "Percent change = (new - old) / old × 100. A fall gives a negative answer.",
        `The change in dollars is \`_new - _old\` = ${num(k.B)} - ${num(k.A)}${same(d, ans) ? "" : ` = ${num(d)}`}.`,
        `Divide by the **old** price (not the new one) and multiply by 100: \`(_new - _old) / _old * 100\`.${fin}`,
      ];
    }
    case "original": {
      const up = k.p > 0;
      const p = Math.abs(k.p);
      const f = 1 + k.p / 100;
      return [
        `A ${num(p)}% ${up ? "increase" : "decrease"} means the new price is ${num(100 + k.p)}% of the original, so new = original × ${num(f)}.`,
        `Undo that by dividing, not by ${up ? "taking" : "adding"} ${num(p)}% of the new price: \`_new_price / (1 ${up ? "+" : "-"} _percent / 100)\` = ${num(k.B)} / ${num(f)}.${fin}`,
      ];
    }
    case "simple-interest":
      return [
        `Simple interest is \`I = P × r × t\`, with the rate as a decimal: ${num(k.r)}% = ${num(k.r / 100)}.`,
        `Multiply all three: \`_principal * _rate / 100 * _years\` = ${num(k.P)} × ${num(k.r / 100)} × ${k.t}.${fin}`,
      ];
    case "simple-total": {
      const I = (k.P * k.r * k.t) / 100;
      return [
        "Find the interest with `I = P × r × t` (rate as a decimal), then add it to the principal.",
        `Interest: \`_principal * _rate / 100 * _years\` = ${num(k.P)} × ${num(k.r / 100)} × ${k.t} = ${num(I)}.`,
        `Total = \`_principal\` + interest = ${num(k.P)} + ${num(I)}.${fin}`,
      ];
    }
    case "simple-rate":
      return [
        "Rearrange `I = P × r × t` to `r = I / (P × t)`, then multiply by 100 for a percent.",
        `\`_principal * _years\` = ${num(k.P)} × ${k.t} = ${num(k.P * k.t)}.`,
        `Now \`_interest / (_principal * _years) * 100\` = ${num(k.I)} / ${num(k.P * k.t)} × 100.${fin}`,
      ];
    case "compound-total":
      return [
        `Compound interest multiplies by (1 + r) every year: here 1 + ${num(k.r / 100)} = ${num(1 + k.r / 100)}. Don't use simple interest P × r × t.`,
        `Over ${years(k.t)}: \`_principal * (1 + _rate / 100)^_years\` = ${num(k.P)} × ${num(1 + k.r / 100)}^${k.t}.${fin}`,
      ];
    case "compound-interest": {
      const A = k.P * Math.pow(1 + k.r / 100, k.t);
      return [
        `First find the final amount with compound growth: multiply by ${num(1 + k.r / 100)} each year, for ${years(k.t)}.`,
        `\`_principal * (1 + _rate / 100)^_years\` = ${num(k.P)} × ${num(1 + k.r / 100)}^${k.t} ≈ ${A.toFixed(4)}.`,
        `The interest is that final amount minus the \`_principal\` (${num(k.P)}).${fin}`,
      ];
    }
    case "price":
      return [
        `A markup is added on top of the cost: price = cost × (1 + markup). Here 1 + ${num(k.m / 100)} = ${num(1 + k.m / 100)}.`,
        `\`_cost * (1 + _markup / 100)\` = ${num(k.C)} × ${num(1 + k.m / 100)}.${fin}`,
      ];
    case "markup":
    case "margin": {
      const markup = kind === "markup";
      const d = k.S - k.C;
      const ans = (d * 100) / (markup ? k.C : k.S);
      return [
        markup
          ? "Markup is the profit as a percent of the **cost**: markup = profit / cost × 100."
          : "Margin is the profit as a percent of the **selling price**: margin = profit / price × 100.",
        `Profit = \`_price - _cost\` = ${num(k.S)} - ${num(k.C)}${same(d, ans) ? "" : ` = ${num(d)}`}.`,
        `Now \`(_price - _cost) / ${markup ? "_cost" : "_price"} * 100\`, dividing by ${num(markup ? k.C : k.S)}.${fin}`,
      ];
    }
    case "target":
      return [
        `Margin is measured on the selling price, so the cost is the other ${100 - k.g}% of the price: cost = price × ${num(1 - k.g / 100)}.`,
        `Divide to undo it (don't add ${k.g}% to the cost, that is a markup): \`_cost / (1 - _margin / 100)\` = ${num(k.C)} / ${num(1 - k.g / 100)}.${fin}`,
      ];
    case "chain":
      return [
        `Each change multiplies the price. A ${signedPct(k.a)} is a factor of ${num(1 + k.a / 100)}.`,
        `The second change is a factor of ${num(1 + k.b / 100)}, applied to the new price, not the start. Multiply the factors: \`_first\` and \`_second\` are percents.`,
        `Overall change = (factor × factor - 1) × 100: \`(1 + _first / 100) * (1 + _second / 100) - 1\`, then × 100.${fin}`,
      ];
    case "discount-tax":
      return [
        `The discount comes off the list price first: multiply by ${num(1 - k.d / 100)}.`,
        `The tax is charged on the reduced price: multiply by ${num(1 + k.t / 100)}.`,
        `\`_list * (1 - _discount / 100) * (1 + _tax / 100)\`.${fin}`,
      ];
    case "reverse-two":
      return [
        `Each reduction multiplies the price: × ${num(1 - k.d / 100)} then × ${num(1 - k.e / 100)}. Percents don't add.`,
        `Undo both together by dividing the amount paid by the two factors multiplied: \`_paid / ((1 - _first / 100) * (1 - _second / 100))\`.${fin}`,
      ];
    case "nested":
      return [
        `Find the sales staff first: ${num(k.p)}% of the employees.`,
        `Then take ${num(k.q)}% of that number, not of the whole company: \`_staff * _sales_pct / 100 * _leader_pct / 100\`.${fin}`,
      ];
    case "years-to-exceed":
      return [
        `Each year the balance is multiplied by ${num(1 + k.r / 100)}.`,
        "Try whole numbers of years: `_principal * (1 + _rate / 100)^years`, and compare with `_goal`.",
        "You want the first year where the balance is above the goal (not just equal or below).",
      ];
    case "compare-simple":
      return [
        "Work out the compound interest (final amount minus principal) and the simple interest (`P × r × t`) separately.",
        `Compound: \`_principal * (1 + _rate / 100)^_years - _principal\`. Simple: \`_principal * _rate / 100 * _years\`.`,
        `Subtract the simple interest from the compound interest.${fin}`,
      ];
    case "two-stage":
      return [
        `For the first stage, multiply by ${num(1 + k.r1 / 100)} for ${years(k.n1)}.`,
        `The result becomes the principal for the second stage: multiply by ${num(1 + k.r2 / 100)} for ${years(k.n2)}.`,
        `\`_principal * (1 + _rate1 / 100)^_years1 * (1 + _rate2 / 100)^_years2\`.${fin}`,
      ];
    case "markup-margin":
      return [
        "Imagine a cost of 100. Add the markup to get the selling price.",
        `Profit is ${num(k.m)} out of that price. Margin is divided by the **price**: \`_markup / (100 + _markup) * 100\`.${fin}`,
      ];
    case "margin-markup":
      return [
        "Imagine a selling price of 100. The margin tells you the profit, and what is left is the cost.",
        `Markup is the profit divided by the **cost**: \`_margin / (100 - _margin) * 100\`.${fin}`,
      ];
    case "markup-discount": {
      return [
        `Marked price = cost × ${num(1 + k.m / 100)}; then the sale price = marked price × ${num(1 - k.d / 100)}.`,
        "Profit = sale price - cost.",
        `Margin is profit divided by the **sale price**, × 100: \`(sale - _cost) / sale * 100\`.${fin}`,
      ];
    }
    default:
      return null;
  }
}

function withHints(q) {
  const p = q.params || {};
  const hints = hintsFor(p.kind, p.values || {}, p.rounded);
  return hints && hints.length ? { ...q, hints } : q;
}

// Independent check: work backwards from the answer (reverse the percent, re-apply the rate,
// rebuild compound growth year by year) and look at the residual. For rounded answers the
// allowed residual is 0.005 × (how strongly the check reacts to the answer).
export function verify(question, answer) {
  const p = question && question.params;
  if (!p || !p.values) return false; // regenerate from the seed to get params back

  if (question.answerType === "choice") {
    const ch = question.choices;
    if (!Array.isArray(ch) || ch.length !== 4 || new Set(ch).size !== 4) return false;
    if (!ch.includes(String(answer))) return false;
  }

  if (answer === "" || answer === null || answer === undefined) return false;
  const x = Number(answer);
  if (!Number.isFinite(x)) return false;

  const k = p.values;
  let residual, sens;
  switch (p.kind) {
    case "of": // x is p% of N  <=>  100·x = p·N
      residual = x * 100 - k.p * k.N;
      sens = 100;
      break;
    case "change": // applying x% to the old price gives the new one
      if (!(k.A > 0)) return false;
      residual = k.A + (k.A * x) / 100 - k.B;
      sens = k.A / 100;
      break;
    case "original": {
      // applying the change to x gives the shown price
      const f = 1 + k.p / 100;
      if (!(f > 0)) return false;
      residual = x * f - k.B;
      sens = f;
      break;
    }
    case "simple-interest": // 100·I = P·r·t
      residual = x * 100 - k.P * k.r * k.t;
      sens = 100;
      break;
    case "simple-total": // 100·(A - P) = P·r·t
      residual = (x - k.P) * 100 - k.P * k.r * k.t;
      sens = 100;
      break;
    case "simple-rate": // P·r·t = 100·I
      if (!(k.P > 0 && k.t > 0)) return false;
      residual = k.P * x * k.t - 100 * k.I;
      sens = k.P * k.t;
      break;
    case "compound-total":
    case "compound-interest": {
      if (!Number.isInteger(k.t) || k.t < 1 || k.t > 100) return false;
      let amt = k.P;
      for (let y = 0; y < k.t; y++) amt += (amt * k.r) / 100; // year by year, no Math.pow
      residual = x - (p.kind === "compound-total" ? amt : amt - k.P);
      sens = 1;
      break;
    }
    case "price": // 100·(S - C) = C·m
      residual = (x - k.C) * 100 - k.C * k.m;
      sens = 100;
      break;
    case "markup": // C·(1 + x/100) = S
      if (!(k.C > 0)) return false;
      residual = k.C * (100 + x) - 100 * k.S;
      sens = k.C;
      break;
    case "margin": // S·(1 - x/100) = C
      if (!(k.S > 0)) return false;
      residual = k.S * (100 - x) - 100 * k.C;
      sens = k.S;
      break;
    case "target": // x·(1 - g/100) = C
      if (!(k.g < 100)) return false;
      residual = x * (100 - k.g) - 100 * k.C;
      sens = 100 - k.g;
      break;
    case "chain": { // apply both changes to a base of 10000, one after the other
      const mid = 10000 + 100 * k.a;
      const end = mid + (mid * k.b) / 100;
      residual = x * 100 - (end - 10000);
      sens = 100;
      break;
    }
    case "discount-tax": // price after the discount, plus the tax on it
      residual = x - (k.P - (k.P * k.d) / 100) * (1 + k.t / 100);
      sens = 1;
      break;
    case "reverse-two": { // apply both reductions to x
      const mid = x - (x * k.d) / 100;
      residual = mid - (mid * k.e) / 100 - k.X;
      sens = (1 - k.d / 100) * (1 - k.e / 100);
      break;
    }
    case "nested": { // sales staff, then the leaders among them
      const sales = (k.N * k.p) / 100;
      residual = x - (sales * k.q) / 100;
      sens = 1;
      break;
    }
    case "years-to-exceed": {
      if (!(k.P > 0 && k.r > 0 && k.T > k.P)) return false;
      let bal = k.P;
      let y = 0;
      while (bal <= k.T && y < 200) {
        bal += (bal * k.r) / 100;
        y++;
      }
      return Number.isInteger(x) && x === y;
    }
    case "compare-simple": { // compound interest year by year, minus simple interest added year by year
      let comp = k.P;
      let simple = 0;
      for (let y = 0; y < k.t; y++) {
        comp += (comp * k.r) / 100;
        simple += (k.P * k.r) / 100;
      }
      residual = x - (comp - k.P - simple);
      sens = 1;
      break;
    }
    case "two-stage": {
      let amt = k.P;
      for (let y = 0; y < k.n1; y++) amt += (amt * k.r1) / 100;
      for (let y = 0; y < k.n2; y++) amt += (amt * k.r2) / 100;
      residual = x - amt;
      sens = 1;
      break;
    }
    case "markup-margin": // price 100 + m, profit m: x% of the price is the profit
      residual = (x * (100 + k.m)) / 100 - k.m;
      sens = (100 + k.m) / 100;
      break;
    case "margin-markup": // cost 100 - g, profit g: x% of the cost is the profit
      residual = (x * (100 - k.g)) / 100 - k.g;
      sens = (100 - k.g) / 100;
      break;
    case "markup-discount": { // sale price S; margin x% of S leaves the cost
      const S = ((k.C * (100 + k.m)) / 100) * (1 - k.d / 100);
      residual = S * (100 - x) - 100 * k.C;
      sens = S;
      break;
    }
    default:
      return false;
  }
  if (!Number.isFinite(residual)) return false;
  if (p.rounded) return Math.abs(residual) <= 0.005 * sens + 1e-6;
  return Number.isInteger(x) && Math.abs(residual) <= 1e-9;
}
