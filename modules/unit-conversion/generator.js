// Unit conversion generator: length, mass/volume, time/speed, temperature.
// Uses only the seeded rng passed in by the engine.
// Each question's params.fmt says how the answer is given:
//   "exact"  the conversion comes out exactly (at most 3-4 decimals), tolerance 0
//   "2dp"    rounded to 2 decimals, tolerance 0.005
// Non-metric factors are always stated in the prompt (1 in = 2.54 cm, 1 ft = 12 in, 1 mile = 1.609 km).
// Explanations list every step as a labelled calculator row, e.g. `_m = _km * 1000` → 3500.

// Round half away from zero (the 1e-9 nudge absorbs binary error, e.g. 2.525*100 = 252.4999...) and the
// 2-dp answer string come from mathutil.
import { fmtAnswer, isHalfStep, round1, round2 } from "../../js/lib/mathutil.js";

// Strip binary noise (0.07 * 1000 = 70.00000000000001) without changing a real value; never "-0".
function clean(n) {
  const r = Number(n.toFixed(6));
  return Object.is(r, -0) ? 0 : r;
}
const show = (n) => String(clean(n));

function fmtAns(n, fmt) {
  if (fmt !== "2dp") return show(n);
  return fmtAnswer(n, true);
}

const EXACT = " Give the exact answer.";
const DP2 = " Round to 2 decimal places.";

// Unit table. `base` converts to the base unit of its dimension (m, g, mL, s, m/s);
// temperatures go through kelvin in toBase(). Used by verify() as an independent route.
const U = {
  mm: { name: "mm", v: "_mm", base: 0.001 },
  cm: { name: "cm", v: "_cm", base: 0.01 },
  m: { name: "m", v: "_m", base: 1 },
  km: { name: "km", v: "_km", base: 1000 },
  in: { name: "in", v: "_in", base: 0.0254 },
  ft: { name: "ft", v: "_ft", base: 0.3048 },
  mi: { name: "miles", v: "_mi", base: 1609 },
  g: { name: "g", v: "_g", base: 1 },
  kg: { name: "kg", v: "_kg", base: 1000 },
  t: { name: "tonnes", v: "_t", base: 1e6 },
  mL: { name: "mL", v: "_mL", base: 1 },
  L: { name: "L", v: "_L", base: 1000 },
  cm3: { name: "cm³", v: "_cm3", base: 1 },
  m3: { name: "m³", v: "_m3", base: 1e6 },
  s: { name: "s", v: "_s", base: 1 },
  min: { name: "min", v: "_min", base: 60 },
  h: { name: "h", v: "_h", base: 3600 },
  ms: { name: "m/s", v: "_m_s", base: 1 },
  kmh: { name: "km/h", v: "_km_h", base: 1 / 3.6 },
  mih: { name: "mi/h", v: "_mi_h", base: 1609 / 3600 },
  mmin: { name: "m/min", v: "_m_min", base: 1 / 60 },
  C: { name: "°C", v: "_C", temp: true },
  F: { name: "°F", v: "_F", temp: true },
  K: { name: "K", v: "_K", temp: true },
};

function toBase(x, u) {
  if (u === "C") return x + 273.15;
  if (u === "F") return ((x - 32) * 5) / 9 + 273.15;
  if (u === "K") return x;
  return x * U[u].base;
}
const slope = (u) => (u === "F" ? 5 / 9 : U[u].temp ? 1 : U[u].base);

// Chain steps: each turns the previous row into a new unit.
const mul = (to, k) => ({ to, expr: (fv) => `${fv} * ${k}`, fn: (x) => x * k });
const div = (to, k) => ({ to, expr: (fv) => `${fv} / ${k}`, fn: (x) => x / k });
const same = (to) => ({ to, expr: (fv) => fv, fn: (x) => x, same: true });
const C2F = { to: "F", expr: (fv) => `${fv} * 9 / 5 + 32`, fn: (x) => (x * 9) / 5 + 32 };
const F2C = { to: "C", expr: (fv) => `(${fv} - 32) * 5 / 9`, fn: (x) => ((x - 32) * 5) / 9 };
const C2K = { to: "K", expr: (fv) => `${fv} + 273.15`, fn: (x) => x + 273.15 };
const K2C = { to: "C", expr: (fv) => `${fv} - 273.15`, fn: (x) => x - 273.15 };

const given = (label, v) => `- \`${label} = ${show(v)}\``;
const row = (label, expr, shown) => `- \`${label} = ${expr}\` → ${shown}`;

// The value shown on the last row: "**3500 m**" or "2.4138, which rounds to **2.41 km**".
function final(exact, fmt, unit) {
  const shown = fmtAns(exact, fmt);
  if (fmt !== "2dp" || Math.abs(exact - Number(shown)) < 1e-9) return `**${shown} ${unit}**`;
  return `${show(Math.round(exact * 10000) / 10000)}, which rounds to **${shown} ${unit}**`;
}

// At most 4 decimals, so an "exact" distractor never looks oddly long.
const short = (v) => Math.abs(clean(v) * 10000 - Math.round(clean(v) * 10000)) < 1e-6;

// 4 unique choices: correct + 3 distractors from common mistakes, topped up with nearby values.
function buildChoices(correct, candidates, fmt, rng) {
  const correctStr = fmtAns(correct, fmt);
  const seen = new Set([correctStr]);
  const out = [];
  const tryAdd = (v) => {
    if (out.length >= 3 || !Number.isFinite(v)) return;
    if (v < 0 && correct >= 0) return;
    if (fmt !== "2dp" && !short(v)) return;
    if (Math.abs(v) > 1e9 || (correct !== 0 && v === 0)) return;
    const s = fmtAns(v, fmt);
    if (seen.has(s)) return;
    seen.add(s);
    out.push(s);
  };
  candidates.forEach(tryAdd);
  [correct * 10, correct / 10, correct * 100, correct / 100].forEach(tryAdd);
  for (let k = 1; out.length < 3; k++) {
    tryAdd(correct + k);
    tryAdd(correct - k);
  }
  return { answer: correctStr, choices: rng.shuffle([correctStr, ...out]) };
}

function finish(base, exact, fmt, candidates, rng) {
  const q = { ...base, tolerance: fmt === "2dp" ? 0.005 : 0 };
  // A 2-dp answer sitting on a rounding half-step is redrawn by redrawTies() (no extra rng here).
  if (fmt === "2dp" && isHalfStep(exact, 2, 5e-3)) q.params = { ...q.params, tie: true };
  if (rng.next() < 0.35) {
    const { answer, choices } = buildChoices(exact, candidates, fmt, rng);
    return { ...q, answer, answerType: "choice", choices };
  }
  return { ...q, answer: fmt === "2dp" ? round2(exact) : clean(exact), answerType: "number", choices: undefined };
}

// Guided-mode hints. A calculator expression with this question's numbers, shown with × for "*".
const shownExpr = (e) => e.replace(/ \* /g, " × ");
const ROUND_NOTE = " Then round to 2 decimal places.";
// Unit names that read better spelled out in a sentence ("to get inches", not "to get in").
const LONG = { in: "inches", ft: "feet", s: "seconds", min: "minutes", h: "hours" };
const longName = (u) => LONG[u] || U[u].name;

// Hints for a conversion chain: the method, then each step with the real numbers, stopping before the
// last result. Trailing "same number" steps (mL -> cm³) are left out, since they would repeat it.
function chainHints(value, chain, fmt, intro) {
  let end = chain.length;
  while (end > 0 && chain[end - 1].same) end--;
  if (end === 0) return [intro];
  const tail = chain.slice(end).map((st) => U[st.to].name);
  const steps = [];
  let cur = value;
  for (let i = 0; i < end; i++) {
    const st = chain[i];
    const e = `\`${shownExpr(st.expr(show(cur)))}\``;
    const unit = U[st.to].name;
    if (i < end - 1) {
      steps.push(`Step ${i + 1}: ${e} = ${show(st.fn(cur))} ${unit}.`);
    } else {
      const also = tail.length ? `, and that is the same number of ${tail[tail.length - 1]}` : "";
      steps.push(`${end > 1 ? `Step ${i + 1}: work out ` : "Work out "}${e} to get the value in ${longName(st.to)}${also}.${fmt === "2dp" ? ROUND_NOTE : ""}`);
    }
    cur = st.fn(cur);
  }
  return [intro, steps.join(" ")];
}

// A plain "convert value from one unit to another" question built from a chain of steps.
// `facts` ([label, number] pairs) are conversion factors the prompt states; with at least one, the
// question hands the calculator the value and those factors. Omitted when a stated number equals the answer.
function convertQ(rng, { value, from, chain, fmt, prompt, intro, candidates, facts = [] }) {
  let cur = value;
  let fv = U[from].v;
  const lines = [given(fv, value)];
  chain.forEach((st, i) => {
    const next = st.fn(cur);
    const last = i === chain.length - 1;
    const unit = U[st.to].name;
    lines.push(row(U[st.to].v, st.expr(fv), last ? final(next, fmt, unit) : `${show(next)} ${unit}`));
    cur = next;
    fv = U[st.to].v;
  });
  const to = chain[chain.length - 1].to;
  const base = {
    prompt: (prompt.endsWith(".") ? prompt : `${prompt}.`) + (fmt === "2dp" ? DP2 : EXACT),
    explanation: `${intro}\n\n${lines.join("\n")}`,
    params: { kind: "convert", value, from, to, fmt },
    hints: chainHints(value, chain, fmt, intro),
  };
  if (facts.length) {
    const nums = [[U[from].v, value], ...facts];
    if (!nums.some(([, v]) => Math.abs(v - cur) < 1e-9 || Math.abs(v - round2(cur)) < 1e-9)) {
      base.given = nums.map(([label, v]) => ({ label, value: v }));
    }
  }
  return finish(base, cur, fmt, candidates, rng);
}

// No closing full stop: convertQ() adds it, so a factor note "(1 in = 2.54 cm)" can sit inside the sentence.
const conv = (value, from, to) => `Convert ${show(value)} ${U[from].name} to ${U[to].name}`;

function checkDifficulty(difficulty) {
  if (difficulty !== "easy" && difficulty !== "medium" && difficulty !== "hard") {
    throw new Error(`Unknown difficulty: ${difficulty}`);
  }
}

// Value with 0, 1 or 2 decimals: int(lo..hi) / 10^d.
const dec = (rng, lo, hi, d) => rng.int(lo, hi) / 10 ** d;

// ---------------------------------------------------------------------------------------------
// Length

function genLength(difficulty, rng) {
  checkDifficulty(difficulty);
  if (difficulty === "easy") {
    const [small, big, k] = rng.pick([["mm", "cm", 10], ["cm", "m", 100], ["m", "km", 1000]]);
    if (rng.next() < 0.5) {
      const value = dec(rng, 11, 999, rng.int(0, 1));
      return convertQ(rng, {
        value, from: big, chain: [mul(small, k)], fmt: "exact",
        prompt: conv(value, big, small),
        intro: `1 ${big} = ${k} ${small}. Going to a smaller unit gives a bigger number, so multiply by ${k}.`,
        candidates: [value / k, value * k * 10, value * k / 10, value],
      });
    }
    const value = rng.int(5, 2500);
    return convertQ(rng, {
      value, from: small, chain: [div(big, k)], fmt: "exact",
      prompt: conv(value, small, big),
      intro: `1 ${big} = ${k} ${small}. Going to a bigger unit gives a smaller number, so divide by ${k}.`,
      candidates: [value * k, (value / k) * 10, value / k / 10, value],
    });
  }

  if (difficulty === "medium") {
    const kind = rng.pick(["mm-km", "km-mm", "cm-km", "km-cm", "in-cm", "cm-in", "ft-in", "in-ft"]);
    const IN = " (1 in = 2.54 cm)";
    const FT = " (1 ft = 12 in)";
    if (kind === "mm-km") {
      const value = 100 * rng.int(5, 9999);
      return convertQ(rng, { value, from: "mm", chain: [div("m", 1000), div("km", 1000)], fmt: "exact", prompt: conv(value, "mm", "km"),
        intro: "Go via metres: 1000 mm = 1 m and 1000 m = 1 km, so divide by 1000 and then by 1000 again.", candidates: [value / 1000, value / 100000, value / 10000000] });
    }
    if (kind === "km-mm") {
      const value = dec(rng, 1, 999, rng.int(1, 3));
      return convertQ(rng, { value, from: "km", chain: [mul("m", 1000), mul("mm", 1000)], fmt: "exact", prompt: conv(value, "km", "mm"),
        intro: "Go via metres: 1 km = 1000 m and 1 m = 1000 mm, so multiply by 1000 and then by 1000 again.", candidates: [value * 1000, value * 100000, value * 10000000] });
    }
    if (kind === "cm-km") {
      const value = 100 * rng.int(5, 9999);
      return convertQ(rng, { value, from: "cm", chain: [div("m", 100), div("km", 1000)], fmt: "exact", prompt: conv(value, "cm", "km"),
        intro: "Go via metres: 100 cm = 1 m and 1000 m = 1 km, so divide by 100 and then by 1000.",
        candidates: [value / 1000, value / 10000, value / 1000000] });
    }
    if (kind === "km-cm") {
      const value = dec(rng, 1, 999, rng.int(1, 2));
      return convertQ(rng, { value, from: "km", chain: [mul("m", 1000), mul("cm", 100)], fmt: "exact", prompt: conv(value, "km", "cm"),
        intro: "Go via metres: 1 km = 1000 m and 1 m = 100 cm, so multiply by 1000 and then by 100.",
        candidates: [value * 1000, value * 10000, value * 1000000] });
    }
    if (kind === "in-cm") {
      const value = rng.int(2, 60) + rng.pick([0, 0, 0.5]);
      return convertQ(rng, { value, from: "in", chain: [mul("cm", 2.54)], fmt: "exact", prompt: conv(value, "in", "cm") + IN,
        intro: "Each inch is 2.54 cm, so multiply by 2.54.", candidates: [value / 2.54, value * 25.4, value * 2.5], facts: [["_cm_per_in", 2.54]] });
    }
    if (kind === "cm-in") {
      const n = rng.int(2, 60);
      const value = clean(n * 2.54);
      return convertQ(rng, { value, from: "cm", chain: [div("in", 2.54)], fmt: "exact", prompt: conv(value, "cm", "in") + IN,
        intro: "Each inch is 2.54 cm, so divide by 2.54.", candidates: [value * 2.54, n * 10, n + 2, n * 2], facts: [["_cm_per_in", 2.54]] });
    }
    if (kind === "ft-in") {
      const value = rng.int(2, 20) + rng.pick([0, 0, 0.5, 0.25]);
      return convertQ(rng, { value, from: "ft", chain: [mul("in", 12)], fmt: "exact", prompt: conv(value, "ft", "in") + FT,
        intro: "Each foot is 12 inches, so multiply by 12.", candidates: [value * 10, value / 12, value * 3], facts: [["_in_per_ft", 12]] });
    }
    const value = 3 * rng.int(2, 80);
    return convertQ(rng, { value, from: "in", chain: [div("ft", 12)], fmt: "exact", prompt: conv(value, "in", "ft") + FT,
      intro: "Each foot is 12 inches, so divide by 12.", candidates: [value * 12, value / 10, value / 3], facts: [["_in_per_ft", 12]] });
  }

  const kind = rng.pick(["mih-ms", "ms-mih", "ft-m", "m-ft"]);
  const MILE = " (1 mile = 1.609 km)";
  if (kind === "mih-ms") {
    const value = dec(rng, 100, 1500, 1);
    return convertQ(rng, { value, from: "mih", fmt: "2dp", prompt: `A speed is ${show(value)} miles per hour. Convert it to m/s${MILE}`,
      chain: [{ to: "kmh", expr: (fv) => `${fv} * 1.609`, fn: (x) => x * 1.609 }, { to: "ms", expr: (fv) => `${fv} / 3.6`, fn: (x) => x / 3.6 }],
      intro: "Go miles per hour → km per hour (× 1.609) → metres per second (÷ 3.6).",
      candidates: [value * 1.609, value / 3.6, (value / 1.609) / 3.6], facts: [["_km_per_mi", 1.609]] });
  }
  if (kind === "ms-mih") {
    const value = dec(rng, 30, 600, 1);
    return convertQ(rng, { value, from: "ms", fmt: "2dp", prompt: `A speed is ${show(value)} m/s. Convert it to miles per hour${MILE}`,
      chain: [{ to: "kmh", expr: (fv) => `${fv} * 3.6`, fn: (x) => x * 3.6 }, { to: "mih", expr: (fv) => `${fv} / 1.609`, fn: (x) => x / 1.609 }],
      intro: "Go metres per second → km per hour (× 3.6) → miles per hour (÷ 1.609).",
      candidates: [value * 3.6, value / 1.609, value * 3.6 * 1.609], facts: [["_km_per_mi", 1.609]] });
  }
  if (kind === "ft-m") {
    const value = dec(rng, 15, 3000, 1);
    return convertQ(rng, { value, from: "ft", chain: [mul("in", 12), mul("cm", 2.54), div("m", 100)], fmt: "2dp",
      prompt: conv(value, "ft", "m") + " (1 ft = 12 in, 1 in = 2.54 cm)",
      intro: "Go feet → inches → centimetres → metres.",
      candidates: [value * 12 * 2.54, (value * 2.54) / 100, (value * 12) / 100, value / 3],
      facts: [["_in_per_ft", 12], ["_cm_per_in", 2.54]] });
  }
  const value = dec(rng, 10, 1000, 1);
  return convertQ(rng, { value, from: "m", chain: [mul("cm", 100), div("in", 2.54), div("ft", 12)], fmt: "2dp",
    prompt: conv(value, "m", "ft") + " (1 ft = 12 in, 1 in = 2.54 cm)",
    intro: "Go metres → centimetres → inches → feet.",
    candidates: [(value * 100) / 2.54, (value * 100 * 2.54) / 12, value * 3, (value * 100) / 12],
    facts: [["_in_per_ft", 12], ["_cm_per_in", 2.54]] });
}

// ---------------------------------------------------------------------------------------------
// Mass and volume

// Hints for a mixed-unit sum: the method, each part converted to the target unit, then the sum to do.
function sumHints(parts, to, fmt, intro, expr) {
  const name = U[to].name;
  const convLines = [];
  const terms = parts.map(([v, u]) => {
    if (u === to || U[u].base === U[to].base) return show(v);
    const r = U[u].base / U[to].base;
    const e = r >= 1 ? `${show(v)} × ${show(r)}` : `${show(v)} / ${show(1 / r)}`;
    const out = toBase(v, u) / U[to].base;
    convLines.push(`${show(v)} ${U[u].name} = \`${e}\` = ${show(out)} ${name}`);
    return show(out);
  });
  return [
    intro,
    `Convert to ${name}: ${convLines.join("; ")}.${parts.some(([, u]) => u === "cm3") ? " (1 cm³ = 1 mL.)" : ""}`,
    `Add them: \`${terms.join(" + ")}\` (in the calculator: \`${expr}\`).${fmt === "2dp" ? ROUND_NOTE : ""}`,
  ];
}

// A sum of mixed-unit quantities given in one target unit.
function sumQ(rng, { parts, labels, to, expr, fmt, prompt, intro, candidates }) {
  const exact = parts.reduce((s, [v, u]) => s + toBase(v, u), 0) / U[to].base;
  const lines = [...parts.map(([v], i) => given(labels[i], v)), row(`_total_${to}`, expr, final(exact, fmt, U[to].name))];
  const base = {
    prompt: (prompt.endsWith(".") || prompt.endsWith("?") ? prompt : `${prompt}.`) + (fmt === "2dp" ? DP2 : EXACT),
    explanation: `${intro}\n\n${lines.join("\n")}`,
    params: { kind: "sum", parts, to, fmt },
    given: parts.map(([value], i) => ({ label: labels[i], value })), // the stated quantities, as in the explanation
    hints: sumHints(parts, to, fmt, intro, expr),
  };
  return finish(base, exact, fmt, candidates, rng);
}

function genMassVolume(difficulty, rng) {
  checkDifficulty(difficulty);
  if (difficulty === "easy") {
    const kind = rng.pick(["g-kg", "kg-g", "mL-L", "L-mL", "cm3-mL", "mL-cm3"]);
    if (kind === "g-kg" || kind === "mL-L") {
      const [from, to] = kind === "g-kg" ? ["g", "kg"] : ["mL", "L"];
      const value = rng.int(5, 9999);
      return convertQ(rng, { value, from, chain: [div(to, 1000)], fmt: "exact", prompt: conv(value, from, to),
        intro: `1 ${to} = 1000 ${from}, so divide by 1000.`, candidates: [value * 1000, value / 100, value / 10] });
    }
    if (kind === "kg-g" || kind === "L-mL") {
      const [from, to] = kind === "kg-g" ? ["kg", "g"] : ["L", "mL"];
      const value = dec(rng, 1, 999, rng.int(0, 2));
      return convertQ(rng, { value, from, chain: [mul(to, 1000)], fmt: "exact", prompt: conv(value, from, to),
        intro: `1 ${from} = 1000 ${to}, so multiply by 1000.`, candidates: [value / 1000, value * 100, value * 10] });
    }
    const [from, to] = kind === "cm3-mL" ? ["cm3", "mL"] : ["mL", "cm3"];
    const value = rng.int(2, 2000);
    return convertQ(rng, { value, from, chain: [same(to)], fmt: "exact", prompt: conv(value, from, to),
      intro: "1 cm³ is exactly 1 mL, so the number stays the same.", candidates: [value * 1000, value / 1000, value * 100] });
  }

  if (difficulty === "medium") {
    const kind = rng.pick(["t-g", "m3-mL", "g-t", "L-cm3", "m3-L", "kg-g-sum", "L-mL-sum"]);
    if (kind === "t-g") {
      const value = dec(rng, 1, 999, rng.int(0, 2));
      return convertQ(rng, { value, from: "t", chain: [mul("kg", 1000), mul("g", 1000)], fmt: "exact", prompt: conv(value, "t", "g"),
        intro: "Go via kilograms: multiply by 1000 to get kg, then by 1000 again to get grams.", candidates: [value * 1000, value * 100000, value * 1000000000] });
    }
    if (kind === "m3-mL") {
      const value = dec(rng, 1, 99, rng.int(0, 2));
      return convertQ(rng, { value, from: "m3", chain: [mul("L", 1000), mul("mL", 1000)], fmt: "exact", prompt: conv(value, "m3", "mL"),
        intro: "1 m³ = 1000 L and 1 L = 1000 mL, so multiply by 1000 twice.", candidates: [value * 1000, value * 1000000000, value * 100000] });
    }
    if (kind === "g-t") {
      const value = 1000 * rng.int(5, 9999);
      return convertQ(rng, { value, from: "g", chain: [div("kg", 1000), div("t", 1000)], fmt: "exact", prompt: conv(value, "g", "t"),
        intro: "Go via kilograms: divide by 1000 to get kg, then by 1000 again to get tonnes.",
        candidates: [value / 1000, value / 100000, value / 10000] });
    }
    if (kind === "L-cm3") {
      const value = dec(rng, 1, 999, rng.int(0, 2));
      return convertQ(rng, { value, from: "L", chain: [mul("mL", 1000), same("cm3")], fmt: "exact", prompt: conv(value, "L", "cm3"),
        intro: "1 L = 1000 mL, and 1 mL is exactly 1 cm³.", candidates: [value / 1000, value * 100, value * 1000000] });
    }
    if (kind === "m3-L") {
      const value = dec(rng, 1, 999, rng.int(0, 2));
      return convertQ(rng, { value, from: "m3", chain: [mul("L", 1000)], fmt: "exact", prompt: conv(value, "m3", "L"),
        intro: "A cube 1 m on each side holds exactly 1000 L, so multiply by 1000.",
        candidates: [value * 1000000, value * 100, value / 1000] });
    }
    if (kind === "kg-g-sum") {
      const kg = rng.int(1, 9);
      const g = rng.int(5, 995);
      return sumQ(rng, { parts: [[kg, "kg"], [g, "g"]], labels: ["_kg", "_g"], to: "g", expr: "_kg * 1000 + _g", fmt: "exact",
        prompt: `How many grams is ${kg} kg ${g} g?`,
        intro: "Turn the kilograms into grams (× 1000), then add the grams.",
        candidates: [kg * 100 + g, kg + g, kg * 1000, kg * 1000 + g * 10] });
    }
    const L = rng.int(1, 9);
    const mL = rng.int(5, 995);
    return sumQ(rng, { parts: [[L, "L"], [mL, "mL"]], labels: ["_L", "_mL"], to: "mL", expr: "_L * 1000 + _mL", fmt: "exact",
      prompt: `How many millilitres is ${L} L ${mL} mL?`,
      intro: "Turn the litres into millilitres (× 1000), then add the millilitres.",
      candidates: [L * 100 + mL, L + mL, L * 1000, L * 1000 + mL * 10] });
  }

  const kind = rng.pick(["sum-mass", "sum-vol", "g-t"]);
  if (kind === "sum-mass") {
    const kg = dec(rng, 105, 2500, 2);
    const g1 = rng.int(15, 950);
    const g2 = rng.int(15, 950);
    return sumQ(rng, { parts: [[kg, "kg"], [g1, "g"], [g2, "g"]], labels: ["_kg", "_g1", "_g2"], to: "kg",
      expr: "_kg + (_g1 + _g2) / 1000", fmt: "2dp",
      prompt: `A parcel holds three items weighing ${show(kg)} kg, ${g1} g and ${g2} g. What is their total mass, in kg?`,
      intro: "Put everything in kilograms first (grams ÷ 1000), then add.",
      candidates: [kg + g1 + g2, kg * 1000 + g1 + g2, kg + (g1 + g2) / 100] });
  }
  if (kind === "sum-vol") {
    const L = dec(rng, 25, 300, 2);
    const mL = rng.int(15, 950);
    const cm3 = rng.int(15, 950);
    return sumQ(rng, { parts: [[L, "L"], [mL, "mL"], [cm3, "cm3"]], labels: ["_L", "_mL", "_cm3"], to: "L",
      expr: "_L + (_mL + _cm3) / 1000", fmt: "2dp",
      prompt: `A jug holds ${show(L)} L of water. You add ${mL} mL of juice and ${cm3} cm³ of syrup. What is the total volume, in L?`,
      intro: "1 cm³ = 1 mL, so add the millilitres together, divide by 1000 to get litres, then add the litres.",
      candidates: [L + mL + cm3, L * 1000 + mL + cm3, L + mL / 1000, L + (mL + cm3) / 100] });
  }
  const value = rng.int(10000, 9999999);
  return convertQ(rng, { value, from: "g", chain: [div("kg", 1000), div("t", 1000)], fmt: "2dp", prompt: conv(value, "g", "t"),
    intro: "Go via kilograms: divide by 1000 to get kg, then by 1000 again to get tonnes.",
    candidates: [value / 1000, value / 100000, value / 10000000] });
}

// ---------------------------------------------------------------------------------------------
// Time and speed

function genTimeSpeed(difficulty, rng) {
  checkDifficulty(difficulty);
  if (difficulty === "easy") {
    const kind = rng.pick(["h-min", "min-s", "min-h", "s-min"]);
    if (kind === "h-min" || kind === "min-s") {
      const [from, to] = kind === "h-min" ? ["h", "min"] : ["min", "s"];
      const value = rng.int(1, 12) + rng.pick([0, 0, 0.5, 0.25]);
      const big = kind === "h-min" ? "hour" : "minute";
      return convertQ(rng, { value, from, chain: [mul(to, 60)], fmt: "exact", prompt: conv(value, from, to),
        intro: `There are 60 ${U[to].name} in 1 ${big}, so multiply by 60.`, candidates: [value * 100, value / 60, value * 3600, value * 6] });
    }
    const [from, to] = kind === "min-h" ? ["min", "h"] : ["s", "min"];
    const value = (kind === "min-h" ? 15 : 30) * rng.int(1, 30);
    const big = kind === "min-h" ? "hour" : "minute";
    return convertQ(rng, { value, from, chain: [div(to, 60)], fmt: "exact", prompt: conv(value, from, to),
      intro: `There are 60 ${U[from].name} in 1 ${big}, so divide by 60.`, candidates: [value / 100, value * 60, value / 3600, value / 6] });
  }

  if (difficulty === "medium") {
    const kind = rng.pick(["kmh-ms", "ms-kmh", "hmin-min", "h-s"]);
    if (kind === "kmh-ms") {
      const n = rng.int(1, 40);
      const value = clean(n * 3.6);
      return convertQ(rng, { value, from: "kmh", chain: [{ to: "ms", expr: (fv) => `${fv} * 1000 / 3600`, fn: (x) => (x * 1000) / 3600 }],
        fmt: "exact", prompt: conv(value, "kmh", "ms"),
        intro: "1 km/h is 1000 m in 3600 s, so multiply by 1000 and divide by 3600 (the same as dividing by 3.6).",
        candidates: [value * 3.6, value / 60, n * 10, n + 2] });
    }
    if (kind === "ms-kmh") {
      const value = rng.int(2, 40);
      return convertQ(rng, { value, from: "ms", chain: [{ to: "kmh", expr: (fv) => `${fv} * 3600 / 1000`, fn: (x) => (x * 3600) / 1000 }],
        fmt: "exact", prompt: conv(value, "ms", "kmh"),
        intro: "In one hour (3600 s) you cover 3600 times as many metres; divide by 1000 to get km. That is the same as multiplying by 3.6.",
        candidates: [value / 3.6, value * 60, value * 3600, value * 36] });
    }
    if (kind === "hmin-min") {
      const h = rng.int(1, 9);
      const m = rng.int(1, 59);
      return sumQ(rng, { parts: [[h, "h"], [m, "min"]], labels: ["_h", "_min"], to: "min", expr: "_h * 60 + _min", fmt: "exact",
        prompt: `How many minutes are there in ${h} h ${m} min?`,
        intro: "Turn the hours into minutes (× 60), then add the minutes.",
        candidates: [h * 100 + m, h + m, h * 60, h * 60 - m] });
    }
    const value = rng.int(1, 10) + rng.pick([0, 0, 0.5]);
    return convertQ(rng, { value, from: "h", chain: [mul("min", 60), mul("s", 60)], fmt: "exact", prompt: conv(value, "h", "s"),
      intro: "1 h = 60 min and 1 min = 60 s, so multiply by 60 twice (× 3600).", candidates: [value * 60, value * 360, value * 600] });
  }

  const kind = rng.pick(["mmin-kmh", "s-h", "rate-kmh", "rate-ms"]);
  if (kind === "mmin-kmh") {
    const value = dec(rng, 600, 15000, 1);
    return convertQ(rng, { value, from: "mmin", chain: [{ to: "ms", expr: (fv) => `${fv} / 60`, fn: (x) => x / 60 }, { to: "kmh", expr: (fv) => `${fv} * 3.6`, fn: (x) => x * 3.6 }],
      fmt: "2dp", prompt: `A conveyor belt moves at ${show(value)} metres per minute. Convert this speed to km/h`,
      intro: "Metres per minute → metres per second (÷ 60) → kilometres per hour (× 3.6).",
      candidates: [value / 60, value * 3.6, value * 60 / 1000 / 60] });
  }
  if (kind === "s-h") {
    const value = rng.int(1000, 40000);
    return convertQ(rng, { value, from: "s", chain: [div("min", 60), div("h", 60)], fmt: "2dp", prompt: conv(value, "s", "h"),
      intro: "Divide by 60 to get minutes, then by 60 again to get hours (÷ 3600 in total).",
      candidates: [value / 60, value / 100 / 60, value / 360] });
  }
  if (kind === "rate-kmh") {
    const km = dec(rng, 20, 4000, 1);
    const mins = rng.int(5, 180);
    const h = mins / 60;
    const exact = km / h;
    const fmt = "2dp";
    const lines = [given("_km", km), given("_min", mins), row("_h", "_min / 60", `${show(Math.round(h * 10000) / 10000)} h`), row("_km_h", "_km / _h", final(exact, fmt, "km/h"))];
    const base = {
      prompt: `A train travels ${show(km)} km in ${mins} minutes at a steady speed. What is its speed, in km/h?${DP2}`,
      explanation: `Speed = distance ÷ time, with the time in hours.\n\n${lines.join("\n")}`,
      params: { kind: "rate", dist: [km, "km"], time: [mins, "min"], to: "kmh", fmt },
      given: [{ label: "_km", value: km }, { label: "_min", value: mins }],
      hints: [
        "Speed = distance ÷ time. Put the time in hours, so the speed comes out in km/h.",
        `Convert the time: \`${mins} / 60\` = ${show(Math.round(h * 10000) / 10000)} h (in the calculator: \`_min / 60\`).`,
        `Divide: \`${show(km)} / (${mins} / 60)\` (in the calculator: \`_km / (_min / 60)\`).${ROUND_NOTE}`,
      ],
    };
    return finish(base, exact, fmt, [km / mins, (km * mins) / 60, km / (mins / 100)], rng);
  }
  const m = rng.int(100, 10000);
  const s = rng.int(10, 2000);
  const exact = (m / s) * 3.6;
  const fmt = "2dp";
  const lines = [given("_m", m), given("_s", s), row("_m_s", "_m / _s", `${show(Math.round((m / s) * 10000) / 10000)} m/s`), row("_km_h", "_m_s * 3.6", final(exact, fmt, "km/h"))];
  const base = {
    prompt: `A runner covers ${m} m in ${s} seconds at a steady pace. What is the runner's speed, in km/h?${DP2}`,
    explanation: `Find the speed in m/s first, then convert: 1 m/s = 3.6 km/h.\n\n${lines.join("\n")}`,
    params: { kind: "rate", dist: [m, "m"], time: [s, "s"], to: "kmh", fmt },
    given: [{ label: "_m", value: m }, { label: "_s", value: s }],
    hints: [
      "Find the speed in m/s first (distance ÷ time), then convert: 1 m/s = 3.6 km/h.",
      `Speed in m/s: \`${m} / ${s}\` ≈ ${show(Math.round((m / s) * 10000) / 10000)} m/s.`,
      `Convert: \`${m} / ${s} × 3.6\` (in the calculator: \`_m / _s * 3.6\`).${ROUND_NOTE}`,
    ],
  };
  return finish(base, exact, fmt, [m / s, m / s / 3.6, (m / s) * 60], rng);
}

// ---------------------------------------------------------------------------------------------
// Temperature

const KNOTE = " (0 °C = 273.15 K)";

function tempQ(rng, kind, value, fmt, withFormula) {
  const F_OF_C = ". Use °F = °C × 9/5 + 32.";
  const C_OF_F = ". Use °C = (°F − 32) × 5/9.";
  const K_OF_C = ". Use K = °C + 273.15.";
  const C_OF_K = ". Use °C = K − 273.15.";
  const spec = {
    "C-F": { from: "C", chain: [C2F], facts: withFormula ? [["_offset", 32]] : [], hint: withFormula ? F_OF_C : "", intro: "Multiply by 9/5, then add 32.",
      cand: (c) => [(c * 9) / 5, ((c + 32) * 9) / 5, (c * 5) / 9 + 32] },
    "F-C": { from: "F", chain: [F2C], facts: withFormula ? [["_offset", 32]] : [], hint: withFormula ? C_OF_F : "", intro: "Subtract 32 first, then multiply by 5/9.",
      cand: (f) => [f - 32, ((f - 32) * 9) / 5, (f * 5) / 9 - 32] },
    "C-K": { from: "C", chain: [C2K], facts: [["_offset", 273.15]], hint: withFormula ? K_OF_C : KNOTE, intro: "A kelvin step is the same size as a degree Celsius; just add 273.15.",
      cand: (c) => [c - 273.15, c + 273, c + 373.15] },
    "K-C": { from: "K", chain: [K2C], facts: [["_offset", 273.15]], hint: withFormula ? C_OF_K : KNOTE, intro: "A kelvin step is the same size as a degree Celsius; just subtract 273.15.",
      cand: (k) => [k + 273.15, k - 273, k - 373.15] },
    "F-K": { from: "F", chain: [F2C, C2K], facts: [["_offset", 273.15]], hint: KNOTE, intro: "Go via Celsius: °C = (°F − 32) × 5/9, then K = °C + 273.15.",
      cand: (f) => [((f - 32) * 5) / 9, f + 273.15, ((f - 32) * 9) / 5 + 273.15] },
    "K-F": { from: "K", chain: [K2C, C2F], facts: [["_offset", 273.15]], hint: KNOTE, intro: "Go via Celsius: °C = K − 273.15, then °F = °C × 9/5 + 32.",
      cand: (k) => [k - 273.15, (k * 9) / 5 + 32, ((k + 273.15) * 9) / 5 + 32] },
  }[kind];
  const to = spec.chain[spec.chain.length - 1].to;
  return convertQ(rng, { value, from: spec.from, chain: spec.chain, fmt, prompt: conv(value, spec.from, to) + spec.hint,
    intro: spec.intro, candidates: spec.cand(value), facts: spec.facts });
}

// A hand-built question (differences, comparisons, means): nothing here draws rng except finish().
function customQ(rng, { prompt, intro, lines, params, given: g, hints, exact, fmt, candidates }) {
  const base = {
    prompt: (prompt.endsWith(".") || prompt.endsWith("?") ? prompt : `${prompt}.`) + (fmt === "2dp" ? DP2 : EXACT),
    explanation: `${intro}\n\n${lines.join("\n")}`,
    params: { ...params, fmt },
    hints,
  };
  if (g && g.length) base.given = g;
  return finish(base, exact, fmt, candidates, rng);
}

// Medium: no formula given. Chains through Celsius, or a change in temperature (no offset).
const DELTA = { C: 1, K: 1, F: 5 / 9 }; // size of one degree, in °C steps
const DNAME = { C: "°C", K: "K", F: "°F" };

function tempMedium(rng) {
  const kind = rng.pick(["F-K", "K-F", "dC-dF", "dF-dC", "dK-dF"]);
  if (kind === "F-K" || kind === "K-F") {
    const n = kind === "F-K" ? rng.int(-30, 60) : rng.int(-50, 60);
    const value = kind === "F-K" ? 32 + 9 * n : clean(273.15 + 5 * n);
    return tempQ(rng, kind, value, "exact", false);
  }
  const [from, to] = { "dC-dF": ["C", "F"], "dF-dC": ["F", "C"], "dK-dF": ["K", "F"] }[kind];
  const value = from === "F" ? 9 * rng.int(1, 20) : 5 * rng.int(1, 24);
  const exact = (value * DELTA[from]) / DELTA[to];
  const verb = rng.int(0, 1) ? "rises" : "falls";
  const nm = DNAME[from];
  const prompt = `The temperature of a liquid ${verb} by ${value} ${nm}. By how many ${DNAME[to]} does it ${verb === "rises" ? "rise" : "fall"}?`;
  const gl = `_change`;
  return customQ(rng, {
    prompt, fmt: "exact", exact,
    intro: "A change in temperature has no offset: the +32 and ±273.15 only matter for readings on the scale. Compare the size of one degree on each scale.",
    lines: [given(gl, value), row("_answer", from === "F" ? `${gl} * 5 / 9` : `${gl} * 9 / 5`, `**${show(exact)} ${DNAME[to]}**`)],
    params: { kind: "diff", value, from, to },
    given: [{ label: gl, value }],
    hints: [
      "This is a change in temperature, not a reading, so do not add or subtract 32 or 273.15.",
      `Between the freezing and boiling points of water there are 100 °C steps, 100 K steps and 180 °F steps. Use that ratio to scale the change${from === "F" ? " (°F → °C is × 5/9)" : " (to °F is × 9/5)"}.`,
    ],
    candidates: from === "F" ? [value * 9 / 5, value - 32, (value - 32) * 5 / 9] : [value * 5 / 9, value * 9 / 5 + 32, value + 32],
  });
}

// Hard: readings on different scales compared, differenced or averaged.
function tempHard(rng) {
  const kind = rng.pick(["hottest", "gap", "mean"]);
  if (kind === "hottest") {
    for (;;) {
      const top = rng.int(-10, 40);
      const scales = ["C", "F", "K"];
      const rd = [];
      let gapOk = true;
      let prev = top;
      for (let i = 0; i < 4; i++) {
        const c = i === 0 ? top : prev - rng.int(3, 12);
        prev = c;
        const u = scales[(rng.int(0, 2) + i) % 3];
        const raw = u === "C" ? c : u === "F" ? (c * 9) / 5 + 32 : c + 273.15;
        rd.push([round1(raw), u]);
      }
      const kelvins = rd.map(([v, u]) => toBase(v, u));
      const sorted = [...kelvins].sort((a, b) => b - a);
      if (sorted[0] - sorted[1] < 1 || new Set(rd.map(([, u]) => u)).size < 2) gapOk = false;
      const labels = rd.map(([v, u]) => `${show(v)} ${U[u].name}`);
      if (!gapOk || new Set(labels).size !== 4) continue;
      const best = kelvins.indexOf(sorted[0]);
      const choices = rng.shuffle([...labels]);
      const lines = rd.map(([v, u], i) => `- ${labels[i]} = ${show(Math.round((kelvins[i] - 273.15) * 100) / 100)} °C`);
      return {
        prompt: `Four sensors report ${choices.slice(0, 3).join(", ")} and ${choices[3]}. Which reading is the highest temperature?`,
        answer: labels[best], answerType: "choice", choices, tolerance: 0,
        explanation: `The numbers are on different scales, so compare them on one scale. In °C:\n\n${lines.join("\n")}\n\nThe highest is **${labels[best]}**.`,
        params: { kind: "hottest", readings: rd },
        hints: [
          "The numbers are on different scales, so the biggest number is not necessarily the hottest. Put every reading on the same scale first.",
          "Convert each one to °C: K − 273.15, and (°F − 32) × 5/9. Then compare.",
        ],
      };
    }
  }
  if (kind === "gap") {
    const a = dec(rng, 300, 2000, 1);
    const b = dec(rng, 2500, 3500, 1);
    const exact = ((a - 32) * 5) / 9 - (b - 273.15);
    const c = ((a - 32) * 5) / 9;
    return customQ(rng, {
      prompt: `One thermometer reads ${show(a)} °F and another reads ${show(b)} K. Find the first reading minus the second, in °C (negative if the first is lower)`,
      fmt: "2dp", exact,
      intro: "Put both readings in °C, then subtract.",
      lines: [given("_F", a), given("_K", b), row("_c1", "(_F - 32) * 5 / 9", `${show(Math.round(c * 10000) / 10000)} °C`), row("_c2", "_K - 273.15", `${show(b - 273.15)} °C`), row("_gap", "_c1 - _c2", final(exact, "2dp", "°C"))],
      params: { kind: "gap", a, b },
      given: [{ label: "_F", value: a }, { label: "_K", value: b }],
      hints: [
        "The readings are on different scales. Convert each one to °C first.",
        "°F → °C is (°F − 32) × 5/9; K → °C is K − 273.15. Then subtract the second from the first.",
      ],
      candidates: [a - b, (a - 32) * 5 / 9 - b, a - 32 - (b - 273.15)],
    });
  }
  const c = dec(rng, -200, 400, 1);
  const f = dec(rng, 200, 1500, 1);
  const exact = (c + ((f - 32) * 5) / 9) / 2;
  return customQ(rng, {
    prompt: `Two probes in one oven read ${show(c)} °C and ${show(f)} °F. What is the mean of the two readings, in °C`,
    fmt: "2dp", exact,
    intro: "Put both readings on the same scale before averaging.",
    lines: [given("_C", c), given("_F", f), row("_f_c", "(_F - 32) * 5 / 9", `${show(Math.round(((f - 32) * 5 / 9) * 10000) / 10000)} °C`), row("_mean", "(_C + _f_c) / 2", final(exact, "2dp", "°C"))],
    params: { kind: "mean", c, f },
    given: [{ label: "_C", value: c }, { label: "_F", value: f }],
    hints: [
      "You cannot average numbers on different scales. Convert the °F reading to °C first.",
      "°F → °C is (°F − 32) × 5/9. Then add the two °C values and halve.",
    ],
    candidates: [(c + f) / 2, (c + (f - 32)) / 2, ((c * 9) / 5 + 32 + f) / 2],
  });
}

function genTemperature(difficulty, rng) {
  checkDifficulty(difficulty);
  if (difficulty === "medium") return tempMedium(rng);
  if (difficulty === "hard") return tempHard(rng);
  const easy = true;
  {
    const kind = rng.pick(["C-F", "F-C", "C-K", "K-C"]);
    let value;
    if (kind === "C-F") value = 5 * (easy ? rng.int(-8, 20) : rng.int(-40, 60));
    else if (kind === "F-C") value = 32 + 9 * (easy ? rng.int(-6, 22) : rng.int(-20, 40));
    else if (kind === "C-K") value = easy ? rng.int(-50, 150) : dec(rng, -2000, 10000, 1);
    else value = rng.next() < 0.5 ? clean(rng.int(easy ? -50 : -270, easy ? 150 : 1000) + 273.15) : rng.int(easy ? 200 : 1, easy ? 450 : 1500);
    return tempQ(rng, kind, value, "exact", easy);
  }
}

// Redraw a question whose 2-dp answer sits on a rounding half-step (same rng, so still deterministic).
function redrawTies(make, rng) {
  let q;
  for (let i = 0; i < 20; i++) {
    q = make();
    if (!(q.params && q.params.tie)) break;
  }
  if (q.params && q.params.tie) {
    const { tie, ...rest } = q.params;
    q.params = rest;
  }
  return q;
}

export function generate({ subtopic, difficulty, rng }) {
  const tie = (f) => redrawTies(() => f(difficulty, rng), rng);
  if (subtopic === "length") return tie(genLength);
  if (subtopic === "mass-volume") return tie(genMassVolume);
  if (subtopic === "time-speed") return tie(genTimeSpeed);
  if (subtopic === "temperature") return tie(genTemperature);
  throw new Error(`Unknown subtopic: ${subtopic}`);
}

// Independent check: convert both the given quantity and the answer to the dimension's base unit
// (m, g, mL, s, m/s, K) with the unit table and compare. For rounded answers the allowed gap is
// 0.005 target units, scaled by how big one target unit is in the base unit.
export function verify(question, answer) {
  const p = question && question.params;
  if (p && ["diff", "gap", "mean", "hottest"].includes(p.kind)) return verifyCompare(question, p, answer);
  if (!p || !U[p.to]) return false;

  if (question.answerType === "choice") {
    const ch = question.choices;
    if (!Array.isArray(ch) || ch.length !== 4 || new Set(ch).size !== 4) return false;
    if (!ch.includes(String(answer))) return false;
  }

  if (answer === "" || answer === null || answer === undefined) return false;
  const x = Number(answer);
  if (!Number.isFinite(x)) return false;

  let want;
  if (p.kind === "convert") {
    if (!U[p.from]) return false;
    want = toBase(p.value, p.from);
  } else if (p.kind === "sum") {
    if (!Array.isArray(p.parts) || !p.parts.every(([, u]) => U[u])) return false;
    want = p.parts.reduce((s, [v, u]) => s + toBase(v, u), 0);
  } else if (p.kind === "rate") {
    const t = toBase(p.time[0], p.time[1]);
    if (!(t > 0)) return false;
    want = toBase(p.dist[0], p.dist[1]) / t;
  } else {
    return false;
  }
  const got = toBase(x, p.to);
  const residual = got - want;
  if (!Number.isFinite(residual)) return false;
  const noise = 1e-9 * Math.max(1, Math.abs(want));
  if (p.fmt === "2dp") return Math.abs(residual) <= 0.005 * slope(p.to) + noise;
  return Math.abs(residual) <= noise;
}

// Differences, comparisons and means across scales, recomputed through kelvin / ratios of degree size.
function verifyCompare(question, p, answer) {
  if (question.answerType === "choice") {
    const ch = question.choices;
    if (!Array.isArray(ch) || ch.length !== 4 || new Set(ch).size !== 4 || !ch.includes(String(answer))) return false;
  }
  if (p.kind === "hottest") {
    if (!Array.isArray(p.readings) || p.readings.length !== 4 || !p.readings.every(([, u]) => U[u] && U[u].temp)) return false;
    const names = p.readings.map(([v, u]) => `${show(v)} ${U[u].name}`);
    const k = p.readings.map(([v, u]) => toBase(v, u));
    const top = Math.max(...k);
    if (k.filter((x) => top - x < 1e-9).length !== 1) return false;
    return String(answer) === names[k.indexOf(top)];
  }
  const x = Number(answer);
  if (answer === "" || answer === null || answer === undefined || !Number.isFinite(x)) return false;
  if (p.kind === "diff") {
    // freezing to boiling is 100 °C = 100 K = 180 °F
    const steps = { C: 100, K: 100, F: 180 };
    if (!(p.from in steps) || !(p.to in steps)) return false;
    return Math.abs(x - (p.value * steps[p.to]) / steps[p.from]) < 1e-9;
  }
  if (p.kind === "gap") return Math.abs(toBase(p.a, "F") - toBase(p.b, "K") - x) <= 0.005 + 1e-9;
  if (p.kind === "mean") return Math.abs((toBase(p.c, "C") + toBase(p.f, "F")) / 2 - 273.15 - x) <= 0.005 + 1e-9;
  return false;
}
