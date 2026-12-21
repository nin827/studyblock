// Software Engineer scenarios (role-only module, Expert+). Uses only the seeded rng passed in.
// Every question is one workplace scenario with 3-4 parts, each a different skill:
//   api-endpoint    SQL on a sample table -> index complexity -> binary-search probes -> transfer time
//   ledger-check    SQL SUM -> card fees rounded per payment -> float truncation bug -> the fix
//   hot-loop        trace a loop (shown in the chosen language) -> time and memory growth -> data size -> upload time
//   fx-payout       fee with a minimum -> currency conversion floored to the cent -> settlement date -> batch time
// Code snippets are shown in the user's code language (module.json "languages"; generate() gets `lang`).
// hot-loop is built once with js/lib/codelang.js and rendered per language; the ledger float bug uses
// per-language templates (floats are outside codelang) in floatcode.js. Calendar maths comes from
// js/lib/dates.js. Money is handled in whole cents. Parts that use an
// earlier answer are drawn so the rounded earlier answer gives the same later answer, and no answer
// sits on a rounding half-step (the generator redraws with the same rng until both hold).
// verify() recomputes each part another way: it re-reads the SQL text, simulates loops and binary
// search, runs the code options on the amounts, and walks the calendar day by day.

import { S, E, program, render, run as runCode, fence, ident, rangeText } from "../../js/lib/codelang.js";
import { LANG_IDS, DEFAULT_LANG, langTitle } from "../../js/lib/languages.js";
import { MONTHS, WEEKDAYS, addCalendarDays, daysInMonth, formatDMY } from "../../js/lib/dates.js";
import { floatSnippet, fixCode, castNote, cutName } from "./floatcode.js";

// ---------------------------------------------------------------------------------------------
// Shared helpers

const round2 = (n) => (Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-9)) / 100;
const nearTie2 = (x) => Math.abs(((Math.abs(x) * 100) % 1) - 0.5) < 1e-6;
const commas = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); // non-negative integers
const f2 = (n) => round2(n).toFixed(2);
function num(n) {
  const r = Math.round(n * 10000) / 10000;
  return String(Object.is(r, -0) ? 0 : r);
}
// Cents (non-negative integer) as "1234.56" (calculator, SQL, code) or "$1,234.56" (prose).
const dec = (c) => `${Math.floor(c / 100)}.${String(c % 100).padStart(2, "0")}`;
const usd = (c) => `$${commas(Math.floor(c / 100))}.${String(c % 100).padStart(2, "0")}`;
const eur = (c) => `€${commas(Math.floor(c / 100))}.${String(c % 100).padStart(2, "0")}`;

const mdTable = (name, cols, rows) =>
  `**${name}**\n\n| ${cols.join(" | ")} |\n| ${cols.map(() => "---").join(" | ")} |\n` +
  rows.map((r) => `| ${cols.map((c) => r[c]).join(" | ")} |`).join("\n");

const given = (pairs) => pairs.map(([label, value]) => ({ label, value }));
const row = (label, v) => `- \`${label} = ${v}\``;
const step = (label, expr, shown) => `- \`${label} = ${expr}\` → ${shown}`;

const ROUND2 = " Round to 2 decimal places.";
const MBPS = "1 Mbps = 1,000,000 bits per second";

function distinctInts(rng, lo, hi, n) {
  const all = [];
  for (let v = lo; v <= hi; v++) all.push(v);
  return rng.shuffle(all).slice(0, n);
}

// Part builders. Number parts: dp 0 = whole number (tolerance 0), dp 2 = 2 decimals (0.005).
function numPart(id, label, ask, answer, dp, hint) {
  return { id, label, ask, answerType: "number", answer: dp ? round2(answer) : answer, tolerance: dp ? 0.005 : 0, hint };
}
function choicePart(id, label, ask, answer, choices, hint) {
  return { id, label, ask, answerType: "choice", answer, choices, hint };
}
function segPart(id, label, ask, cols, answer, choices, hint) {
  return { id, label, ask, answerType: "choice", choiceCols: cols, answer, choices, hint };
}

// verify helpers
const isNum = (v) => v !== null && v !== undefined && String(v).trim() !== "" && Number.isFinite(Number(v));
const sameInt = (v, want) => isNum(v) && Number(v) === want;
const same2dp = (v, exact) => isNum(v) && !nearTie2(exact) && Math.abs(Number(v) - round2(exact)) < 0.005 + 1e-9 && Math.abs(Number(v) - exact) < 0.005 + 1e-9;

// Segmented options (ticket 022, mixed distances): the answer plus 4 other pairs, each differing from it in one
// or both columns. Every pair is coherent (the second column never grows faster than the first: an index never
// costs more than a full scan, and memory never exceeds time), at least one differs in both columns, and the
// answer's value is not the strict majority in both columns. Redrawn with the same rng until that holds.
const ORDERS = ["O(1)", "O(log n)", "O(n)", "O(n log n)", "O(n²)"];
function pairOptions(rng, answer, pool) {
  const rank = (v) => ORDERS.indexOf(v);
  const all = [];
  for (const a of pool) for (const b of pool) if (rank(b) <= rank(a) && !(a === answer[0] && b === answer[1])) all.push([a, b]);
  const count = (set, j, v) => set.filter((r) => r[j] === v).length;
  const strict = (set, j) => { const m = count(set, j, answer[j]); return set.every((r) => r[j] === answer[j] || count(set, j, r[j]) < m); };
  let set = null;
  for (let t = 0; t < 300; t++) {
    set = [answer, ...rng.shuffle(all.slice()).slice(0, 4)];
    const far = set.some((r) => r[0] !== answer[0] && r[1] !== answer[1]);
    if (far && !(strict(set, 0) && strict(set, 1))) break;
  }
  return rng.shuffle(set);
}
const joinSeg = (a) => a.join(" | ");
function segOk(question, part, answer, want) {
  const p = question.parts && question.parts.find((x) => x.id === part);
  if (!p || !Array.isArray(p.choices) || p.choices.length !== 5) return false;
  const joined = p.choices.map((c) => (Array.isArray(c) ? joinSeg(c) : String(c)));
  if (new Set(joined).size !== 5 || !joined.includes(joinSeg(want))) return false;
  const a = Array.isArray(answer) ? joinSeg(answer) : String(answer ?? "").split("|").map((s) => s.trim()).join(" | ");
  return a === joinSeg(want);
}

// ---------------------------------------------------------------------------------------------
// Subtopic: api-endpoint (Backend)

const CUSTOMERS = ["Ava", "Ben", "Chen", "Dara", "Eli", "Fay", "Gus", "Hana", "Ivo", "Jun", "Kai", "Lena", "Mo", "Nia"];
const STATUSES = ["paid", "shipped", "pending", "refunded"];
const NUM_OPS = [">", ">=", "<", "<="];
const LOOKUPS = [
  { key: "by-id", col: "id", what: "fetches one order by its `id`", ans: ["O(n)", "O(log n)"],
    why: "Without an index the database checks rows one by one until it finds the id (n in the worst case). A B-tree on `id` is a balanced search tree, so a lookup walks one path from the root: its height grows like log n." },
  { key: "min-total", col: "total", what: "finds the smallest `total` in the table", ans: ["O(n)", "O(log n)"],
    why: "Without an index every row must be read to be sure of the minimum. A B-tree on `total` keeps the keys sorted, so the smallest is at the end of the leftmost path: log n steps." },
  { key: "sorted", col: "total", what: "returns every row sorted by `total` (`ORDER BY total`)", ans: ["O(n log n)", "O(n)"],
    why: "Without an index the database must sort all n rows (n log n). A B-tree on `total` already holds them in order, so it just walks the index from start to end: n steps." },
];

function cmpNum(a, op, b) {
  return op === ">" ? a > b : op === ">=" ? a >= b : op === "<" ? a < b : a <= b;
}
function bitLength(n) {
  let b = 0;
  while (2 ** b <= n) b++;
  return b;
}

function genApi(rng) {
  for (let tries = 0; tries < 60; tries++) {
    const names = rng.shuffle(CUSTOMERS).slice(0, 8);
    const base = rng.int(11, 89) * 100;
    const totals = distinctInts(rng, 8, 480, 8);
    const statuses = names.map(() => rng.pick(STATUSES));
    const rows = names.map((nm, i) => ({ id: base + i + 1, customer: nm, status: statuses[i], total: totals[i] }));
    const sOp = rng.pick(["=", "=", "<>"]);
    const sVal = rng.pick(statuses);
    const nOp = rng.pick(NUM_OPS);
    const T = rng.next() < 0.5 ? rng.pick(totals) : rng.int(20, 460);
    const match = rows.filter((r) => (sOp === "=" ? r.status === sVal : r.status !== sVal) && cmpNum(r.total, nOp, T));
    const c = match.length;
    const look = rng.pick(LOOKUPS);
    const m = rng.int(50, 600) * 1000;
    const N = 8 * m;
    const B = rng.int(30, 120) * 4;
    const R = rng.pick([50, 100, 200, 250, 500, 1000]);
    if (c < 1 || c > 7) continue;
    const l2 = Math.log2(N);
    if (Math.abs(l2 - Math.round(l2)) < 0.02) continue; // keep clear of powers of two
    const probes = bitLength(N);
    const prodRows = c * m;
    const secs = (prodRows * B * 8) / (R * 1e6);
    if (nearTie2(secs) || secs < 0.05) continue;

    const sql = `SELECT * FROM orders\nWHERE status ${sOp} '${sVal}' AND total ${nOp} ${T};`;
    const cols = ["id", "customer", "status", "total"];
    const prompt =
      `You own the \`GET /orders\` endpoint of a shop's API, and it has become slow. Here is a sample of the \`orders\` table:\n\n` +
      `${mdTable("orders", cols, rows)}\n\nThe endpoint runs this query:\n\n\`\`\`sql\n${sql}\n\`\`\`\n\n` +
      `In production the table has **${commas(N)}** rows. Each returned row is sent to the app as a JSON object of **${B} bytes**, over a **${R} Mbps** link (${MBPS}). ` +
      `Text matches exactly, including capitals.`;
    const optCols = ["Without index", "With B-tree index"];
    const opts = pairOptions(rng, look.ans, ORDERS);
    const parts = [
      numPart("rows", "SQL", "How many rows does the query return on this sample?", c, 0,
        `Split the WHERE into its two tests (status ${sOp} '${sVal}', total ${nOp} ${T}) and tick each row that passes both. Watch whether the number test includes ${T} itself.`),
      segPart("growth", "Indexes", `The endpoint also ${look.what}. How does the work grow with n rows, without an index and with a B-tree index on \`${look.col}\`?`,
        optCols, look.ans, opts,
        "Without an index the database can only read the rows as they are stored. A B-tree keeps keys sorted in a balanced tree: one root-to-leaf path is about log n steps, and its leaves can be read in order."),
      numPart("probes", "Algorithms", `The index finds a key like a binary search over the ${commas(N)} sorted keys. In the worst case, how many keys does it compare against (one per halving step)?`, probes, 0,
        "Each comparison halves the keys still in play, and the search ends when one is left. Count the halvings: the worst case is ⌊log₂ n⌋ + 1 comparisons, and log₂ n = ln(n) ÷ ln(2)."),
      numPart("transfer", "Networking", `Assume the same share of rows match in production as in the sample. How many seconds does it take to send all the matching rows? Ignore latency and headers.${ROUND2}`, secs, 2,
        `Scale up your SQL answer: the sample has 8 rows and production has ${commas(N)}, so multiply the matches by ${commas(N)} ÷ 8. Then bytes × 8 gives bits, and bits ÷ (\`_mbps\` × 1,000,000) gives seconds.`),
    ];
    const pass = match.map((r) => `${r.id} (${r.status}, ${r.total})`).join("; ");
    const explanation =
      `**SQL.** A row must pass both tests: status ${sOp} '${sVal}' and total ${nOp} ${T}. Passing rows: ${pass}. So the query returns **${c}** rows.\n\n` +
      `**Indexes.** ${look.why} So the answer is **${look.ans[0]}** without an index and **${look.ans[1]}** with it.\n\n` +
      `**Algorithms.** 2^${probes - 1} = ${commas(2 ** (probes - 1))} ≤ ${commas(N)} < 2^${probes} = ${commas(2 ** probes)}, so ⌊log₂ n⌋ = ${probes - 1} and the worst case is **${probes}** comparisons (a full scan could need ${commas(N)}).\n\n` +
      `**Networking.** ${c} of 8 rows match, so production returns ${c} × ${commas(N)} ÷ 8 = ${commas(prodRows)} rows.\n\n` +
      [row("_n", N), row("_row_bytes", B), row("_mbps", R),
        step("_rows", `${c} * _n / 8`, commas(prodRows)),
        step("_bits", "_rows * _row_bytes * 8", commas(prodRows * B * 8)),
        step("_secs", "_bits / (_mbps * 1e6)", `${num(secs)}, which rounds to **${f2(secs)} s**`)].join("\n");
    return {
      prompt, answerType: "multi", parts, explanation,
      given: given([["_n", N], ["_row_bytes", B], ["_mbps", R]]),
      params: { kind: "api", sql, rows: rows.map((r) => ({ ...r })), look: look.key, N, B, R },
    };
  }
  throw new Error("api-endpoint: no draw");
}

// Independent reader for the rendered SQL: WHERE status <op> '<v>' AND total <op> <n>.
function countFromSql(sql, rows) {
  const m = /WHERE\s+status\s*(=|<>)\s*'([^']*)'\s+AND\s+total\s*(>=|<=|>|<)\s*(\d+)\s*;/.exec(sql);
  if (!m) return null;
  let n = 0;
  for (const r of rows) {
    const a = m[1] === "=" ? r.status === m[2] : r.status !== m[2];
    const t = Number(m[4]);
    let b;
    switch (m[3]) {
      case ">": b = r.total - t > 0; break;
      case ">=": b = !(r.total < t); break;
      case "<": b = t - r.total > 0; break;
      default: b = !(r.total > t);
    }
    if (a && b) n++;
  }
  return n;
}
const LOOKUP_TRUTH = { "by-id": ["O(n)", "O(log n)"], "min-total": ["O(n)", "O(log n)"], sorted: ["O(n log n)", "O(n)"] };

function verifyApi(q, a) {
  const p = q.params;
  if (!Array.isArray(p.rows) || p.rows.length !== 8) return false;
  const c = countFromSql(p.sql, p.rows);
  if (c === null || c < 1 || !sameInt(a.rows, c)) return false;
  if (!LOOKUP_TRUTH[p.look] || !segOk(q, "growth", a.growth, LOOKUP_TRUTH[p.look])) return false;
  // Worst-case binary search: simulate the largest remaining half each time.
  let size = p.N, probes = 0;
  while (size > 0) { probes++; size = Math.floor(size / 2); }
  if (!sameInt(a.probes, probes)) return false;
  const mbits = (c * (p.N / 8) * p.B * 8) / 1e6;
  return same2dp(a.transfer, mbits / p.R);
}

// ---------------------------------------------------------------------------------------------
// Subtopic: ledger-check (Fintech)

const ACCOUNTS = ["AC-101", "AC-102", "AC-117", "AC-205", "AC-311", "AC-420"];
const KINDS = ["card", "card", "refund", "payout"];
// Replacement lines for the float bug, with what each does to the amounts (JS doubles are the same IEEE doubles as the floats of every language in floatcode.js, where the shown code lines are).
const FIXES = {
  ok: { run: (am) => am.reduce((s, a) => s + Math.round(a * 100), 0),
    why: "rounds each amount to whole cents first, then adds integers, which floats hold exactly" },
  round100: { run: (am, t) => Math.round(t * 100),
    why: "rounds to the nearest cent instead of cutting off: the float error is far smaller than half a cent" },
  halfUp: { run: (am, t) => Math.trunc(t * 100 + 0.5),
    why: "adds half a cent before cutting off, which rounds a positive total to the nearest cent" },
  old: { run: (am, t) => Math.trunc(t * 100) },
  intTotal: { run: (am, t) => Math.trunc(t) * 100 },
  itemTrunc: { run: (am) => am.reduce((s, a) => s + Math.trunc(a * 100), 0) },
  roundTotal: { run: (am, t) => Math.round(t) },
  tenths: { run: (am, t) => Math.trunc(t * 10) * 10 },
  sumInt: { run: (am) => am.reduce((s, a) => s + Math.trunc(a), 0) * 100 },
};
const GOOD_FIXES = ["ok", "round100", "halfUp"];
const tick = (s) => `\`${s}\``;
const fixTick = (k, lang) => tick(fixCode(k, lang));

function genLedger(rng, lang) {
  for (let tries = 0; tries < 200; tries++) {
    const accts = rng.shuffle(ACCOUNTS).slice(0, rng.int(2, 3));
    const acct = accts[0];
    const base = rng.int(20, 97) * 100;
    const rows = [];
    for (let i = 0; i < 8; i++) {
      rows.push({ id: base + i + 1, account: rng.pick(accts), kind: rng.pick(KINDS), amountC: rng.int(150, 25000) });
    }
    const bp = rng.pick([140, 175, 190, 215, 250, 290, 320]);
    const fixedC = rng.pick([10, 15, 20, 25, 30]);
    const match = rows.filter((r) => r.account === acct && r.kind === "card");
    if (match.length < 3 || match.length > 5) continue;
    if (match.some((r) => Math.abs(((r.amountC * bp) % 10000) - 5000) <= 1)) continue; // fee half-cent ties
    const trueC = match.reduce((s, r) => s + r.amountC, 0);
    const amounts = match.map((r) => parseFloat(dec(r.amountC)));
    let t = 0.0;
    for (const a of amounts) t += a;
    const clean = parseFloat(dec(trueC));
    if (t === clean) continue; // the float error must show in print(total)
    const cents = Math.trunc(t * 100);
    if ((t < clean) !== (cents < trueC) || Math.abs(cents - trueC) > 1) continue; // printed value must explain the truncation
    const okId = rng.pick(GOOD_FIXES);
    if (FIXES[okId].run(amounts, t) !== trueC) continue;
    const wrongIds = Object.keys(FIXES).filter((k) => !GOOD_FIXES.includes(k) && FIXES[k].run(amounts, t) !== trueC);
    if (wrongIds.length < 3) continue;
    const pickWrong = rng.shuffle(wrongIds).slice(0, 3);
    const choiceIds = rng.shuffle([okId, ...pickWrong]);
    const feeC = match.reduce((s, r) => s + Math.round((r.amountC * bp) / 10000) + fixedC, 0);

    const shown = rows.map((r) => ({ id: r.id, account: r.account, kind: r.kind, amount: dec(r.amountC) }));
    const sql = `SELECT SUM(amount) FROM payments\nWHERE account = '${acct}' AND kind = 'card';`;
    const code = floatSnippet(lang, match.map((r) => dec(r.amountC)));
    const cut = cutName(lang);
    const pct = num(bp / 100);
    const prompt =
      `You're on the payments team. Finance wants the card total for account **${acct}** checked against the bank. A sample of the \`payments\` table:\n\n` +
      `${mdTable("payments", ["id", "account", "kind", "amount"], shown)}\n\nThe report runs:\n\n\`\`\`sql\n${sql}\n\`\`\`\n\n` +
      `The card processor charges **${pct}% + ${usd(fixedC)}** per card payment, and each payment's fee is rounded to the nearest cent (halves round up).\n\n` +
      `The old report code, in ${langTitle(lang)} (${castNote(lang)}; \`amounts\` holds the matched payments, in table order). After the loop, \`total\` is the double-precision number whose shortest decimal form is **${String(t)}**:\n\n\`\`\`${fence(lang)}\n${code}\n\`\`\``;
    const choices = choiceIds.map((k) => fixTick(k, lang));
    const parts = [
      numPart("total", "SQL", `What does the query return, in dollars?${ROUND2}`, trueC / 100, 2,
        `Keep only rows where account is '${acct}' and kind is 'card', then add their amounts. Add in cents if you can: it avoids the very error this ticket is about.`),
      numPart("fees", "Fees", `What are the total processor fees on those payments, in dollars?${ROUND2}`, feeC / 100, 2,
        `Work out each payment's fee on its own: amount × ${pct} ÷ 100, rounded to the cent, plus ${usd(fixedC)}. Then add the fees up. Rounding the total once can give a different answer.`),
      numPart("cents", "Floats", "What whole number does the old code store in `cents`?", cents, 0,
        `Compare the stated \`total\` with your SQL answer: is it a hair above or below? Multiplying by 100 keeps that tiny error, and \`${cut}\` cuts towards zero rather than rounding.`),
      choicePart("fix", "Fix", "Which replacement for the line that sets `cents` gives the exact total in cents for these amounts?", fixTick(okId, lang), choices,
        "Truncating is the bug: a total a hair below the true value loses a whole cent. A correct line rounds to the nearest cent somewhere, and works in cents, not dollars or tenths."),
    ];
    const lines = match.map((r) => {
      const raw = (r.amountC * bp) / 10000;
      return `- ${usd(r.amountC)}: ${dec(r.amountC)} × ${pct}% = ${num(raw / 100)} → ${usd(Math.round(raw))}, + ${usd(fixedC)} = ${usd(Math.round(raw) + fixedC)}`;
    });
    const wrongNotes = pickWrong.map((k) => `${fixTick(k, lang)} gives ${commas(FIXES[k].run(amounts, t))}`).join("; ");
    const explanation =
      `**SQL.** Rows for ${acct} with kind 'card': ${match.map((r) => usd(r.amountC)).join(" + ")} = **${usd(trueC)}** (${commas(trueC)} cents).\n\n` +
      `**Fees.** Each fee is rounded on its own, then added:\n\n${lines.join("\n")}\n\nTotal fees: **${usd(feeC)}**.\n\n` +
      `**Floats.** Binary floats can't hold most cent values exactly, so the running total is ${String(t)}, a hair ${t < clean ? "below" : "above"} ${dec(trueC)}. ` +
      `× 100 gives about ${num(t * 100)}${t < clean ? " (just under the whole number)" : ""}, and \`${cut}\` cuts off the fraction: **${commas(cents)}**` +
      `${cents === trueC ? ", which happens to be right this time, but only by luck." : `, one cent short of ${commas(trueC)}.`}\n\n` +
      `**Fix.** ${fixTick(okId, lang)} ${FIXES[okId].why}, so it gives ${commas(trueC)}. The others are wrong here: ${wrongNotes}.`;
    return {
      prompt, answerType: "multi", parts, explanation,
      given: given([["_fee_pct", bp / 100], ["_fixed_fee", fixedC / 100]]),
      params: { kind: "ledger", sql, rows: shown.map((r) => ({ ...r })), bp, fixedC, printed: String(t), choiceIds, lang },
    };
  }
  throw new Error("ledger-check: no draw");
}

function verifyLedger(q, a) {
  const p = q.params;
  const m = /WHERE\s+account\s*=\s*'([^']+)'\s+AND\s+kind\s*=\s*'card'\s*;/.exec(p.sql);
  if (!m || !Array.isArray(p.rows)) return false;
  const match = p.rows.filter((r) => r.account === m[1] && r.kind === "card");
  if (match.length < 3) return false;
  // Cents from the amount text by string surgery (not by multiplying a float).
  const centsOf = (s) => { const [d, c] = String(s).split("."); return Number(d) * 100 + Number(c); };
  const trueC = match.reduce((s, r) => s + centsOf(r.amount), 0);
  if (!same2dp(a.total, trueC / 100)) return false;
  // Fees: half-up rounding by integer division on the remainder.
  let fee = 0;
  for (const r of match) {
    const x = centsOf(r.amount) * p.bp;
    const q0 = Math.floor(x / 10000), rem = x - q0 * 10000;
    if (rem === 5000) return false;
    fee += q0 + (rem > 5000 ? 1 : 0) + p.fixedC;
  }
  if (!same2dp(a.fees, fee / 100)) return false;
  // Re-run the float loop and the truncation from the amount strings.
  const amounts = match.map((r) => Number(r.amount));
  let t = 0;
  amounts.forEach((v) => { t = t + v; });
  if (String(t) !== p.printed) return false;
  const cents = t * 100 < 0 ? Math.ceil(t * 100) : Math.floor(t * 100);
  if (!sameInt(a.cents, cents)) return false;
  // Exactly one shown option gives the true cents.
  const fix = q.parts && q.parts.find((x) => x.id === "fix");
  if (!fix || !Array.isArray(fix.choices) || fix.choices.length !== 4 || new Set(fix.choices).size !== 4) return false;
  const passing = p.choiceIds.filter((k) => FIXES[k] && FIXES[k].run(amounts, t) === trueC);
  if (passing.length !== 1) return false;
  const want = fixTick(passing[0], p.lang);
  return fix.choices.includes(want) && String(a.fix) === want;
}

// ---------------------------------------------------------------------------------------------
// Subtopic: hot-loop (Backend and Fintech)

// The loop shapes as language-neutral codelang programs (js/lib/codelang.js): collect_pairs(n) fills
// `records` with pairs (two appended values each) and the statement with id "hot" is the line the
// questions ask about. Rendered per language, with line numbers, so the prompt names the hot line.
const v = E.var, bin = E.bin;
const two = (a, b, hot) => [S.append("records", a, hot ? "hot" : undefined), S.append("records", b)];
const LOOP_BODY = {
  square: () => [S.forRange("j", 0, v("n"), 1, two(v("i"), v("j"), true))],
  triangle: () => [S.forRange("j", bin("+", v("i"), 1), v("n"), 1, two(v("i"), v("j"), true))],
  doubling: () => [S.decl("j", 1), S.while(bin("<", v("j"), v("n")), [S.augAssign("j", "*", 2, "hot")]), ...two(v("i"), v("j"))],
  "inner-sum": () => [S.decl("total", 0), S.forRange("j", 0, v("n"), 1, [S.augAssign("total", "+", bin("*", v("i"), v("j")), "hot")]), ...two(v("i"), v("total"))],
  three: () => [S.forRange("j", 0, 3, 1, two(v("i"), v("j"), true))],
  evens: () => [S.if(bin("==", bin("%", v("i"), 2), 0), two(v("i"), bin("*", v("i"), v("i")), true))],
  const: (c) => [S.forRange("j", 0, c, 1, two(v("i"), v("j"), true))],
  every: (c) => [S.if(bin("==", bin("%", v("i"), c), 0), two(v("i"), bin("*", v("i"), v("i")), true))],
};
function loopProgram(key, c) {
  return program([S.fn("collect_pairs", ["n"], [
    S.decl("records", E.list([]), "list"),
    S.forRange("i", 0, v("n"), 1, LOOP_BODY[key](c)),
    S.return(v("records")),
  ], "list")]);
}
// { code (fenced, numbered), hotLine, fn (the function's name in this language) }
function loopSnippet(key, c, lang) {
  const r = render(loopProgram(key, c), lang, { lineNumbers: true });
  return { code: "```" + fence(lang) + "\n" + r.code + "\n```", hotLine: r.lineOf.get("hot"), fn: ident("collect_pairs", lang, "fn") };
}
const loopIntro = (job, snip, lang) =>
  `You're profiling ${job}. Its core is this ${langTitle(lang)} function, \`${snip.fn}(n)\`, shown with line numbers. Loop ranges: ${rangeText(lang)}. Each pair it builds is the two values appended together:\n\n${snip.code}`;

// hot(n): runs of the hot line; recs(n): pairs appended; sim(n): [hot, recs] by running the loop.
const LOOPS = [
  { key: "square", time: "O(n²)", mem: "O(n²)",
    hot: (n) => n * n, recs: (n) => n * n, quad: true,
    why: "The inner loop runs n times for each of the n values of i, and every run appends a pair." },
  { key: "triangle", time: "O(n²)", mem: "O(n²)",
    hot: (n) => (n * (n - 1)) / 2, recs: (n) => (n * (n - 1)) / 2, quad: true,
    why: "j runs from i + 1, so the inner loop runs n − 1, n − 2, …, 0 times: n(n − 1)/2 in all. Halving n² doesn't change its growth." },
  { key: "doubling", time: "O(n log n)", mem: "O(n)",
    hot: (n) => n * Math.ceil(Math.log2(n)), recs: (n) => n, quad: false,
    why: "j doubles from 1 until it reaches n, which takes ⌈log₂ n⌉ steps, for each of the n values of i. Only one pair is appended per i." },
  { key: "inner-sum", time: "O(n²)", mem: "O(n)",
    hot: (n) => n * n, recs: (n) => n, quad: false,
    why: "The inner loop runs n times for each i (n² steps), but it only updates one number. One pair is appended per i, so `records` grows like n." },
  { key: "three", time: "O(n)", mem: "O(n)",
    hot: (n) => 3 * n, recs: (n) => 3 * n, quad: false,
    why: "The inner loop always runs 3 times, a constant, so the work is 3n: constants drop out of Big-O." },
  { key: "evens", time: "O(n)", mem: "O(n)",
    hot: (n) => Math.ceil(n / 2), recs: (n) => Math.ceil(n / 2), quad: false,
    why: "The loop runs n times and appends on every other one, so the work and the list are both about n/2." },
];
const RECS = [
  { desc: "two 32-bit integers", bits: [32, 32] },
  { desc: "two 64-bit integers", bits: [64, 64] },
  { desc: "a 32-bit integer followed by a 64-bit integer", bits: [32, 64] },
  { desc: "two 16-bit integers", bits: [16, 16] },
];
const JOBS = [
  "a nightly job that pairs up customer records",
  "a fraud-check job that compares transactions",
  "a report job that builds a lookup table",
  "a sync job that prepares rows for a partner",
];

function genLoop(rng, lang) {
  for (let tries = 0; tries < 80; tries++) {
    const L = rng.pick(LOOPS);
    const job = rng.pick(JOBS);
    const small = L.key === "doubling" ? rng.int(5, 20) : L.quad || L.key === "inner-sum" ? rng.int(5, 9) : rng.int(5, 12);
    const N = L.quad ? rng.int(20, 300) * 50 : rng.int(20, 300) * 10000;
    const rec = rng.pick(RECS);
    const R = rng.pick([20, 50, 100, 200, 500, 1000]);
    const recBytes = (rec.bits[0] + rec.bits[1]) / 8;
    const bytes = L.recs(N) * recBytes;
    const mb = bytes / 1e6;
    const secs = (mb * 8) / R;
    if (nearTie2(mb) || nearTie2(secs) || round2(secs) < 0.05) continue;
    if (f2((round2(mb) * 8) / R) !== f2(secs) || nearTie2((round2(mb) * 8) / R)) continue; // chaining from the rounded size
    const hot = L.hot(small);
    const snip = loopSnippet(L.key, 0, lang);
    const prompt =
      `${loopIntro(job, snip, lang)}\n\n` +
      `In production **n = ${commas(N)}**. For sizing, count each pair as **${rec.desc}** (no other overhead); the job then uploads those bytes over a **${R} Mbps** link (${MBPS}; 1 MB = 1,000,000 bytes).`;
    const opts = pairOptions(rng, [L.time, L.mem], ["O(log n)", "O(n)", "O(n log n)", "O(n²)"]);
    const parts = [
      numPart("runs", "Trace", `How many times does line ${snip.hotLine} run when n = ${small}?`, hot, 0,
        `Trace it by hand: for each value of i, count how many times line ${snip.hotLine} runs, then add the counts up. A small table of i against runs helps.`),
      segPart("growth", "Big-O", "As n grows, how do the running time and the size of `records` grow?", ["Time", "Memory of records"], [L.time, L.mem], opts,
        "Time follows the total number of loop steps; memory follows how many pairs end up in `records`. Drop constant factors and smaller terms."),
      numPart("size", "Data size", `How many megabytes do the pairs built by \`${snip.fn}\` take in production?${ROUND2}`, mb, 2,
        "Bytes per pair = total bits ÷ 8. Count the pairs for the production n with the same rule you used in your trace, multiply, then divide by 1,000,000."),
      numPart("upload", "Networking", `How many seconds does the upload take? Use your size answer and ignore protocol overhead.${ROUND2}`, secs, 2,
        "Megabytes × 8 gives megabits; divide by the link speed in Mbps to get seconds."),
    ];
    const recExpr = L.key === "square" ? "_n * _n" : L.key === "triangle" ? "_n * (_n - 1) / 2" : L.key === "three" ? "3 * _n" : L.key === "evens" ? "ceil(_n / 2)" : "_n";
    const smallHow = L.key === "triangle" ? `${Array.from({ length: small }, (_, i) => small - 1 - i).join(" + ")} = ${hot}`
      : L.key === "doubling" ? `j goes 1 → 2 → … until it reaches ${small}: ${Math.ceil(Math.log2(small))} doublings, × ${small} values of i = ${hot}`
      : L.key === "evens" ? `i = ${Array.from({ length: Math.ceil(small / 2) }, (_, k) => 2 * k).join(", ")}: ${hot} runs`
      : L.key === "three" ? `3 × ${small} = ${hot}` : `${small} × ${small} = ${hot}`;
    const explanation =
      `**Trace.** For n = ${small}: ${smallHow}, so line ${snip.hotLine} runs **${hot}** times.\n\n` +
      `**Big-O.** ${L.why} Time **${L.time}**, memory of \`records\` **${L.mem}**.\n\n` +
      `**Data size.** One pair is ${rec.bits[0]} + ${rec.bits[1]} = ${rec.bits[0] + rec.bits[1]} bits = ${recBytes} bytes.\n\n` +
      [row("_n", N), row("_pair_bytes", recBytes), row("_mbps", R),
        step("_pairs", recExpr, commas(L.recs(N))),
        step("_mb", "_pairs * _pair_bytes / 1e6", `${num(mb)}${Math.abs(mb - round2(mb)) > 1e-9 ? `, which rounds to **${f2(mb)} MB**` : ` → **${f2(mb)} MB**`}`),
        step("_secs", "_mb * 8 / _mbps", `${num(secs)}, which rounds to **${f2(secs)} s**`)].join("\n") +
      `\n\n**Networking.** Megabytes × 8 = megabits, and megabits ÷ Mbps = seconds.`;
    return {
      prompt, answerType: "multi", parts, explanation,
      given: given([["_n", N], ["_mbps", R]]),
      params: { kind: "loop", loop: L.key, small, N, bits: rec.bits.slice(), R, lang, hotLine: snip.hotLine },
    };
  }
  throw new Error("hot-loop: no draw");
}

// Run the loop shapes for real: [hot-line runs, pairs appended].
function simLoop(key, n) {
  let hot = 0, recs = 0;
  for (let i = 0; i < n; i++) {
    if (key === "square") { for (let j = 0; j < n; j++) { hot++; recs++; } }
    else if (key === "triangle") { for (let j = i + 1; j < n; j++) { hot++; recs++; } }
    else if (key === "doubling") { let j = 1; while (j < n) { j *= 2; hot++; } recs++; }
    else if (key === "inner-sum") { for (let j = 0; j < n; j++) hot++; recs++; }
    else if (key === "three") { for (let j = 0; j < 3; j++) { hot++; recs++; } }
    else if (key === "evens") { if (i % 2 === 0) { hot++; recs++; } }
    else return null;
  }
  return [hot, recs];
}
// Classify growth from a doubling experiment (n = 200 -> 400).
function growthOf(a, b) {
  const r = b / a;
  return r < 2.1 ? "O(n)" : r < 3 ? "O(n log n)" : r < 5 ? "O(n²)" : "?";
}
// Pairs at production size, summed per outer iteration (closed form per i).
function pairsAt(key, n) {
  if (key === "square") return n * n;
  let s = 0;
  for (let i = 0; i < n; i++) {
    s += key === "triangle" ? n - 1 - i : key === "three" ? 3 : key === "evens" ? (i % 2 === 0 ? 1 : 0) : 1;
  }
  return s;
}

// The shown snippet must be this shape's program: line N is the hot line, and running the code (codelang
// interpreter) builds two values per pair, as many pairs as the independent simulation counted.
function loopCodeOk(q, p, pairs) {
  if (!LOOP_BODY[p.loop]) return false;
  const lang = LANG_IDS.includes(p.lang) ? p.lang : DEFAULT_LANG;
  const prog = loopProgram(p.loop, p.c);
  const r = render(prog, lang, { lineNumbers: true });
  if (r.lineOf.get("hot") !== p.hotLine) return false;
  const runs = q.parts.find((x) => x.id === "runs");
  if (!runs || !runs.ask.includes(`line ${p.hotLine} `) || !q.prompt.includes("```" + fence(lang) + "\n" + r.code + "\n```")) return false;
  const out = runCode(prog, { entry: "collect_pairs", args: [p.small] });
  return !out.timedOut && Array.isArray(out.returned) && out.returned.length === 2 * pairs;
}

function verifyLoop(q, a) {
  const p = q.params;
  const s = simLoop(p.loop, p.small);
  if (!s || !sameInt(a.runs, s[0]) || !loopCodeOk(q, p, s[1])) return false;
  const lo = simLoop(p.loop, 200), hi = simLoop(p.loop, 400);
  const want = [growthOf(lo[0] + 200, hi[0] + 400), growthOf(lo[1], hi[1])];
  if (want.includes("?") || !segOk(q, "growth", a.growth, want)) return false;
  const bytes = pairsAt(p.loop, p.N) * (p.bits[0] + p.bits[1]) / 8;
  const mb = bytes / 1e6;
  if (!same2dp(a.size, mb)) return false;
  // Seconds from the learner's own (rounded) size must agree with the exact value.
  return same2dp(a.upload, (bytes * 8) / (p.R * 1e6)) && same2dp(a.upload, (Number(a.size) * 8) / p.R);
}

// ---------------------------------------------------------------------------------------------
// Subtopic: fx-payout (Fintech)

const PAYEES = ["a supplier in Lisbon", "a freelancer in Berlin", "a hotel in Rome", "a studio in Dublin", "a shop in Vienna", "a school in Madrid"];
// Calendar days come from js/lib/dates.js: { y, m, d, w } with w = 0 (Sunday) ... 6 (Saturday).
const fmtDay = formatDMY;
const isBizDay = (w) => w !== 0 && w !== 6;
const nextBiz = (c) => { do c = addCalendarDays(c.y, c.m, c.d, 1); while (!isBizDay(c.w)); return c; };
const hhmm = (h, mi) => `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;

function genFx(rng) {
  for (let tries = 0; tries < 80; tries++) {
    const amountC = rng.int(300, 9000) * 100 + rng.int(0, 99);
    const bp = rng.pick([50, 75, 90, 120, 150]);
    const minC = rng.pick([500, 750, 1000, 1500, 2500]);
    const rate = rng.int(6000, 15000); // euros per dollar × 10,000
    const day0 = addCalendarDays(2026, 1, 1, rng.int(0, 729));
    const hour = rng.int(7, 21);
    const minute = rng.int(0, 11) * 5;
    const k = rng.int(1, 3);
    const payee = rng.pick(PAYEES);
    const N = rng.int(150, 5000);
    const conc = rng.pick([4, 8, 10, 16, 25, 32, 50]);
    const ms = rng.int(8, 60) * 10;

    const pctX = amountC * bp; // fee in cents × 10,000
    const pctRem = pctX % 10000;
    if (Math.abs(pctRem - 5000) <= 1) continue;
    const pctC = Math.floor(pctX / 10000) + (pctRem > 5000 ? 1 : 0);
    const feeC = Math.max(minC, pctC);
    const x = (amountC - feeC) * rate; // euro cents × 10,000
    const rem = x % 10000;
    if (rem <= 5 || rem >= 9995) continue; // keep clear of whole cents, so calculator floats floor the same way
    const outC = Math.floor(x / 10000);

    const sub = day0;
    const late = hour >= 16;
    let cur = day0;
    if (late || !isBizDay(cur.w)) cur = nextBiz(cur);
    const start = cur;
    for (let i = 0; i < k; i++) cur = nextBiz(cur);
    const settle = cur;
    const batches = Math.ceil(N / conc);
    const secs = (batches * ms) / 1000;

    const pct = num(bp / 100);
    const rateTxt = (rate / 10000).toFixed(4);
    const prompt =
      `You're building the payout service for a marketplace. A customer pays **${usd(amountC)}** to ${payee}, who is paid in euros.\n\n` +
      `- Fee: **${pct}%** of the dollar amount, rounded to the nearest cent (halves round up), but never less than **${usd(minC)}**. It is taken from the dollars before conversion.\n` +
      `- Rate: **$1 = €${rateTxt}** (a made-up rate). The converted amount is **rounded down** to the whole euro cent.\n` +
      `- Timing: the payment was submitted on **${WEEKDAYS[sub.w]} ${fmtDay(sub)} at ${hhmm(hour, minute)}**. Payments submitted at 16:00 or later, or on a weekend, start on the next business day. Funds arrive **${k} business day${k > 1 ? "s" : ""}** after the start day (T+${k}). Business days are Monday to Friday; ignore public holidays.\n` +
      `- Batch: tonight the service sends **${commas(N)}** payouts to the bank's API, **${conc}** requests at a time. Each group takes **${ms} ms**, and the next group starts when it ends.`;
    const parts = [
      numPart("fee", "Fee", `What is the fee, in dollars?${ROUND2}`, feeC / 100, 2,
        `Work out ${pct}% of the amount and round it to the cent, then compare it with the minimum fee: the fee is the larger of the two.`),
      numPart("received", "Conversion", `How many euros does the payee receive?${ROUND2}`, outC / 100, 2,
        "Take your fee off the dollar amount first, then multiply by the rate. Round **down** to the cent (drop the extra digits), not to the nearest cent."),
      { id: "arrives", label: "Settlement", ask: "On what date do the funds arrive?", answerType: "date", precision: "day", answer: fmtDay(settle),
        hint: "First find the start day: the same day only if it is a weekday and before 16:00, otherwise the next weekday. Then count forward that many weekdays, skipping Saturdays and Sundays." },
      numPart("batch", "Throughput", "How many seconds does tonight's batch take? Ignore everything but the request time.", secs, 2,
        `Groups needed = ${commas(N)} ÷ ${conc}, rounded **up** (a part-full last group still takes a full ${ms} ms). Multiply by the time per group and convert ms to seconds.`),
    ];
    const pctRaw = pctX / 10000;
    const startWhy = late ? `it was submitted at ${hhmm(hour, minute)}, after the 16:00 cut-off` : !isBizDay(day0.w) ? "it was submitted on a weekend" : "it was submitted on a weekday before 16:00";
    const explanation =
      `**Fee.** ${pct}% of ${usd(amountC)} = ${num(pctRaw / 100)}, which rounds to ${usd(pctC)}. ` +
      `${pctC >= minC ? `That is at least the ${usd(minC)} minimum, so the fee is **${usd(feeC)}**.` : `That is below the ${usd(minC)} minimum, so the fee is **${usd(feeC)}**.`}\n\n` +
      [row("_amount", dec(amountC)), row("_rate", rateTxt),
        step("_net", `_amount - ${dec(feeC)}`, dec(amountC - feeC)),
        step("_eur", "_net * _rate", `${num((amountC - feeC) * rate / 1e6)}`),
        step("_received", "floor(_eur * 100) / 100", `**${eur(outC)}**`)].join("\n") +
      `\n\n**Conversion.** Rounding down keeps ${eur(outC)}; rounding to the nearest cent would ${rem >= 5000 ? "add a cent" : "give the same here, but it's not the rule"}.\n\n` +
      `**Settlement.** The start day is ${WEEKDAYS[start.w]} ${fmtDay(start)}, because ${startWhy}. Counting ${k} business day${k > 1 ? "s" : ""} forward gives **${WEEKDAYS[settle.w]} ${fmtDay(settle)}**.\n\n` +
      `**Throughput.** ${commas(N)} ÷ ${conc} = ${num(N / conc)}, rounded up to ${commas(batches)} groups. ${commas(batches)} × ${ms} ms = ${commas(batches * ms)} ms = **${f2(secs)} s**.`;
    return {
      prompt, answerType: "multi", parts, explanation,
      given: given([["_amount", amountC / 100], ["_fee_pct", bp / 100], ["_min_fee", minC / 100], ["_rate", rate / 10000], ["_payouts", N], ["_concurrency", conc], ["_group_ms", ms]]),
      params: { kind: "fx", amountC, bp, minC, rate, sub: [sub.y, sub.m, sub.d], hour, minute, k, N, conc, ms },
    };
  }
  throw new Error("fx-payout: no draw");
}

// Check side: day of week by Sakamoto's method (0 = Sunday) and a day-by-day walk, so it does not
// share the build side's day-number arithmetic. Month lengths are the calendar fact from dates.js.
function dow(y, m, d) {
  const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  if (m < 3) y -= 1;
  return (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) + t[m - 1] + d) % 7;
}
function nextDay([y, m, d]) {
  if (d < daysInMonth(y, m)) return [y, m, d + 1];
  return m < 12 ? [y, m + 1, 1] : [y + 1, 1, 1];
}

function verifyFx(q, a) {
  const p = q.params;
  // Fee: percent by exact rational comparison, then the minimum.
  const exact = (p.amountC * p.bp) / 10000;
  const lo = Math.floor(exact);
  const pctC = exact - lo >= 0.5 ? lo + 1 : lo;
  const feeC = pctC < p.minC ? p.minC : pctC;
  if (!same2dp(a.fee, feeC / 100)) return false;
  // Received: integer long division of (net cents × rate) by 10,000.
  const prod = (p.amountC - feeC) * p.rate;
  const outC = (prod - (prod % 10000)) / 10000;
  if (!isNum(a.received) || Math.round(Number(a.received) * 100) !== outC || Math.abs(Number(a.received) * 100 - outC) > 1e-6) return false;
  // Settlement date: walk the calendar.
  let cur = p.sub.slice();
  const biz = (c) => { const w = dow(c[0], c[1], c[2]); return w >= 1 && w <= 5; };
  if (p.hour >= 16 || !biz(cur)) { do cur = nextDay(cur); while (!biz(cur)); }
  for (let i = 0; i < p.k; i++) { do cur = nextDay(cur); while (!biz(cur)); }
  const want = `${cur[2]} ${MONTHS[cur[1] - 1]} ${cur[0]}`;
  if (String(a.arrives ?? "").trim() !== want) return false;
  // Batch: count groups by repeated subtraction.
  let left = p.N, groups = 0;
  while (left > 0) { left -= p.conc; groups++; }
  return same2dp(a.batch, (groups * p.ms) / 1000);
}

// ---------------------------------------------------------------------------------------------
// Scenario tiers below Expert+ (role levels Easy / Medium / Hard draw these as mixed questions):
//   medium  2 parts, simple numbers, one obvious chain
//   hard    3 parts
//   expert  3–4 parts, lighter than Expert+ (plain choices, fewer rules)
// Each is its own branch with its own params.kind, so Expert+ questions are unchanged per seed.

const TIER_IDS = ["medium", "hard", "expert"];
const BIG_O4 = ["O(log n)", "O(n)", "O(n log n)", "O(n²)"];

// api-endpoint tiers ----------------------------------------------------------------------------

function genApiMedium(rng) {
  for (let tries = 0; tries < 200; tries++) {
    const names = rng.shuffle(CUSTOMERS).slice(0, 6);
    const base = rng.int(11, 89) * 100;
    const totals = distinctInts(rng, 8, 480, 6);
    const statuses = names.map(() => rng.pick(STATUSES));
    const byStatus = rng.next() < 0.5;
    const sVal = rng.pick(statuses);
    const nOp = rng.pick(NUM_OPS);
    const T = rng.next() < 0.5 ? rng.pick(totals) : rng.int(20, 460);
    const m = rng.int(5, 200) * 100;
    const B = rng.int(20, 90) * 10;
    const rows = names.map((nm, i) => ({ id: base + i + 1, customer: nm, status: statuses[i], total: totals[i] }));
    const pass = (r) => (byStatus ? r.status === sVal : cmpNum(r.total, nOp, T));
    const c = rows.filter(pass).length;
    if (c < 1 || c > 5) continue;
    const N = 6 * m;
    const kb = (c * m * B) / 1000;
    const cond = byStatus ? `status = '${sVal}'` : `total ${nOp} ${T}`;
    const sql = `SELECT * FROM orders\nWHERE ${cond};`;
    const cols = ["id", "customer", "status", "total"];
    return {
      prompt: `You own the \`GET /orders\` endpoint of a shop's API. Here is a sample of the \`orders\` table:\n\n${mdTable("orders", cols, rows)}\n\nThe endpoint runs this query:\n\n\`\`\`sql\n${sql}\n\`\`\`\n\nIn production the table has **${commas(N)}** rows, and the same share of them match as in the sample. Each returned row is sent as a JSON object of **${B} bytes** (1 KB = 1,000 bytes). Text matches exactly, including capitals.`,
      answerType: "multi",
      parts: [
        numPart("rows", "SQL", "How many rows does the query return on this sample?", c, 0,
          byStatus ? "Tick each row whose status is exactly the text in quotes." : `Tick each row whose total passes the test. Watch whether the test includes ${T} itself.`),
        numPart("size", "Data size", "How many kilobytes does the endpoint send in production? (a whole number)", kb, 0,
          `Scale up your SQL answer: the sample has 6 rows and production has ${commas(N)}, so multiply the matches by ${commas(N)} ÷ 6. Then multiply by the bytes per row and divide by 1,000.`),
      ],
      explanation: `**SQL.** Rows passing \`${cond}\`: ${rows.filter(pass).map((r) => `${r.id} (${byStatus ? r.status : r.total})`).join("; ")}. So **${c}** rows.\n\n**Data size.** ${c} of 6 rows match, so production returns ${c} × ${commas(N)} ÷ 6 = ${commas(c * m)} rows.\n\n` +
        [row("_n", N), row("_row_bytes", B), step("_rows", `${c} * _n / 6`, commas(c * m)), step("_kb", "_rows * _row_bytes / 1000", `**${commas(kb)} KB**`)].join("\n"),
      given: given([["_n", N], ["_row_bytes", B]]),
      params: { kind: "api-t", tier: "medium", sql, rows: rows.map((r) => ({ ...r })), N, B },
    };
  }
  throw new Error("api-endpoint: no draw");
}

function genApiTier(rng, tier) {
  if (tier === "medium") return genApiMedium(rng);
  for (let tries = 0; tries < 60; tries++) {
    const names = rng.shuffle(CUSTOMERS).slice(0, 8);
    const base = rng.int(11, 89) * 100;
    const totals = distinctInts(rng, 8, 480, 8);
    const statuses = names.map(() => rng.pick(STATUSES));
    const rows = names.map((nm, i) => ({ id: base + i + 1, customer: nm, status: statuses[i], total: totals[i] }));
    const sOp = rng.pick(["=", "=", "<>"]);
    const sVal = rng.pick(statuses);
    const nOp = rng.pick(NUM_OPS);
    const T = rng.next() < 0.5 ? rng.pick(totals) : rng.int(20, 460);
    const look = rng.pick(LOOKUPS);
    const m = rng.int(50, 600) * 1000;
    const N = 8 * m;
    const B = rng.int(30, 120) * 4;
    const R = rng.pick([50, 100, 200, 250, 500, 1000]);
    const idxChoices = rng.shuffle(ORDERS.slice());
    // Expert only (drawn after every existing draw): rows come back in pages, each with its own latency.
    const expertT = tier === "expert";
    const P = expertT ? rng.pick([60, 75, 120, 150, 180, 220, 350]) : 0; // not divisors of the (multiple-of-1000) row counts, so the last page is part-full
    const lat = expertT ? rng.pick([20, 40, 80]) : 0;
    const match = rows.filter((r) => (sOp === "=" ? r.status === sVal : r.status !== sVal) && cmpNum(r.total, nOp, T));
    const c = match.length;
    if (c < 1 || c > 7) continue;
    const l2 = Math.log2(N);
    if (Math.abs(l2 - Math.round(l2)) < 0.02) continue;
    const probes = bitLength(N);
    const prodRows = c * m;
    const secs = (prodRows * B * 8) / (R * 1e6);
    if (nearTie2(secs) || secs < 0.05) continue;
    const pages = expertT ? Math.ceil(prodRows / P) : 0;
    const total = expertT ? secs + (pages * lat) / 1000 : 0;
    if (expertT && (Math.abs(prodRows / P - Math.round(prodRows / P)) < 0.02 || nearTie2(total) || Math.abs(((total * 100) % 1) - 0.5) < 0.05)) continue;
    const sql = `SELECT * FROM orders\nWHERE status ${sOp} '${sVal}' AND total ${nOp} ${T};`;
    const cols = ["id", "customer", "status", "total"];
    const hard = tier === "hard";
    const prompt =
      `You own the \`GET /orders\` endpoint of a shop's API, and it has become slow. Here is a sample of the \`orders\` table:\n\n` +
      `${mdTable("orders", cols, rows)}\n\nThe endpoint runs this query:\n\n\`\`\`sql\n${sql}\n\`\`\`\n\n` +
      `In production the table has **${commas(N)}** rows, and the same share of them match as in the sample. Each returned row is sent to the app as a JSON object of **${B} bytes**, over a **${R} Mbps** link (${MBPS}). Text matches exactly, including capitals.` +
      (hard ? ` The endpoint also ${look.what}.` : "") +
      (expertT ? ` The app fetches the matching rows in pages of **${P} rows**; each page is a separate request that adds **${lat} ms** of latency on top of the transfer time (headers are ignored).` : "");
    const parts = [
      numPart("rows", "SQL", "How many rows does the query return on this sample?", c, 0,
        `Split the WHERE into its two tests (status ${sOp} '${sVal}', total ${nOp} ${T}) and tick each row that passes both. Watch whether the number test includes ${T} itself.`),
      expertT
        ? numPart("pages", "Paging", `How many page requests does it take to fetch all the matching production rows? (a whole number, rounding up)`, pages, 0,
          `Scale up your SQL answer by ${commas(N)} ÷ 8 to get the production rows, divide by the rows per page, and round up: a part-full page is still a request.`)
        : hard
        ? choicePart("index", "Indexes", `With a B-tree index on \`${look.col}\`, how does the work for that second task grow with n rows?`, look.ans[1], idxChoices,
          "A B-tree keeps keys sorted in a balanced tree: one root-to-leaf path is about log n steps, and its leaves can be read in order.")
        : numPart("probes", "Algorithms", `An index on \`id\` finds a key like a binary search over the ${commas(N)} sorted keys. In the worst case, how many keys does it compare against (one per halving step; a whole number)?`, probes, 0,
          "Each comparison halves the keys still in play, and the search ends when one is left. The worst case is ⌊log₂ n⌋ + 1 comparisons, and log₂ n = ln(n) ÷ ln(2)."),
      expertT
        ? numPart("total", "Networking", `How many seconds does it take to fetch all the matching production rows, counting the transfer time plus the latency of every page request?${ROUND2}`, total, 2,
          `Transfer time = bytes × 8 ÷ (\`_mbps\` × 1,000,000). Add the pages × latency, after converting milliseconds to seconds.`)
        : numPart("transfer", "Networking", `How many seconds does it take to send all the matching production rows? Ignore latency and headers.${ROUND2}`, secs, 2,
          `Scale up your SQL answer by ${commas(N)} ÷ 8. Then bytes × 8 gives bits, and bits ÷ (\`_mbps\` × 1,000,000) gives seconds.`),
    ];
    const pass = match.map((r) => `${r.id} (${r.status}, ${r.total})`).join("; ");
    const explanation =
      `**SQL.** A row must pass both tests: status ${sOp} '${sVal}' and total ${nOp} ${T}. Passing rows: ${pass}. So the query returns **${c}** rows.\n\n` +
      (expertT ? `**Paging.** ${commas(prodRows)} ÷ ${P} = ${(Math.round((prodRows / P) * 100) / 100)}, rounded up to **${pages}** requests.\n\n`
        : hard ? `**Indexes.** ${look.why} With the index: **${look.ans[1]}**.\n\n`
        : `**Algorithms.** 2^${probes - 1} = ${commas(2 ** (probes - 1))} ≤ ${commas(N)} < 2^${probes} = ${commas(2 ** probes)}, so the worst case is **${probes}** comparisons.\n\n`) +
      `**Networking.** ${c} of 8 rows match, so production returns ${c} × ${commas(N)} ÷ 8 = ${commas(prodRows)} rows.\n\n` +
      [row("_n", N), row("_row_bytes", B), row("_mbps", R),
        step("_rows", `${c} * _n / 8`, commas(prodRows)),
        step("_bits", "_rows * _row_bytes * 8", commas(prodRows * B * 8)),
        step("_secs", "_bits / (_mbps * 1e6)", expertT ? `${num(secs)} s of transfer` : `${num(secs)}, which rounds to **${f2(secs)} s**`),
        ...(expertT ? [row("_page_ms", lat), step("_total", "_secs + " + pages + " * _page_ms / 1000", `${num(total)}, which rounds to **${f2(total)} s**`)] : [])].join("\n");
    return {
      prompt, answerType: "multi", parts, explanation,
      given: given([["_n", N], ["_row_bytes", B], ["_mbps", R]].concat(expertT ? [["_page_ms", lat]] : [])),
      params: { kind: "api-t", tier, sql, rows: rows.map((r) => ({ ...r })), look: look.key, N, B, R, ...(expertT ? { P, lat } : {}) },
    };
  }
  throw new Error("api-endpoint: no draw");
}

// ledger-check tiers ----------------------------------------------------------------------------

function genLedgerMedium(rng) {
  for (let tries = 0; tries < 200; tries++) {
    const accts = rng.shuffle(ACCOUNTS).slice(0, 2);
    const acct = accts[0];
    const base = rng.int(20, 97) * 100;
    const rows = [];
    for (let i = 0; i < 6; i++) rows.push({ id: base + i + 1, account: rng.pick(accts), amountC: rng.int(150, 25000) });
    const bp = rng.pick([100, 150, 200, 250, 300]);
    const match = rows.filter((r) => r.account === acct);
    if (match.length < 2 || match.length > 4) continue;
    const trueC = match.reduce((s, r) => s + r.amountC, 0);
    const x = trueC * bp;
    if (x % 10000 === 5000) continue;
    const feeC = Math.round(x / 10000);
    const shown = rows.map((r) => ({ id: r.id, account: r.account, amount: dec(r.amountC) }));
    const sql = `SELECT SUM(amount) FROM payments\nWHERE account = '${acct}';`;
    const pct = num(bp / 100);
    return {
      prompt: `You're on the payments team. Finance wants the total paid into account **${acct}**. A sample of the \`payments\` table:\n\n${mdTable("payments", ["id", "account", "amount"], shown)}\n\nThe report runs:\n\n\`\`\`sql\n${sql}\n\`\`\`\n\nThe bank charges a fee of **${pct}%** of that total, rounded to the nearest cent (halves round up).`,
      answerType: "multi",
      parts: [
        numPart("total", "SQL", `What does the query return, in dollars?${ROUND2}`, trueC / 100, 2, `Keep only the rows where account is '${acct}', then add their amounts. Adding in cents avoids float errors.`),
        numPart("fee", "Fees", `What is the fee, in dollars?${ROUND2}`, feeC / 100, 2, `Fee = your total × ${pct} ÷ 100, then round to the cent.`),
      ],
      explanation: `**SQL.** Rows for ${acct}: ${match.map((r) => usd(r.amountC)).join(" + ")} = **${usd(trueC)}**.\n\n**Fee.** ${dec(trueC)} × ${pct}% = ${num(x / 1e6)}, which rounds to **${usd(feeC)}**.`,
      given: given([["_fee_pct", bp / 100]]),
      params: { kind: "ledger-t", tier: "medium", sql, rows: shown.map((r) => ({ ...r })), bp },
    };
  }
  throw new Error("ledger-check: no draw");
}

function genLedgerTier(rng, tier, lang) {
  if (tier === "medium") return genLedgerMedium(rng);
  const cut = cutName(lang);
  const expert = tier === "expert";
  for (let tries = 0; tries < 300; tries++) {
    const accts = rng.shuffle(ACCOUNTS).slice(0, rng.int(2, 3));
    const acct = accts[0];
    const base = rng.int(20, 97) * 100;
    const rows = [];
    for (let i = 0; i < 8; i++) rows.push({ id: base + i + 1, account: rng.pick(accts), kind: rng.pick(KINDS), amountC: rng.int(150, 25000) });
    const bp = rng.pick([140, 175, 190, 215, 250, 290, 320]);
    const fixedC = expert ? 0 : rng.pick([10, 15, 20, 25, 30]);
    const minC = expert ? rng.pick([100, 150, 200]) : 0; // Expert: a per-payment minimum fee instead of a fixed one
    const okId = rng.pick(GOOD_FIXES);
    const wrongPool = rng.shuffle(Object.keys(FIXES).filter((k) => !GOOD_FIXES.includes(k)));
    const order = rng.shuffle([0, 1, 2]);
    const match = rows.filter((r) => r.account === acct && r.kind === "card");
    if (match.length < 3 || match.length > 5) continue;
    if (match.some((r) => Math.abs(((r.amountC * bp) % 10000) - 5000) <= 1)) continue;
    const trueC = match.reduce((s, r) => s + r.amountC, 0);
    const amounts = match.map((r) => parseFloat(dec(r.amountC)));
    let t = 0.0;
    for (const a of amounts) t += a;
    const clean = parseFloat(dec(trueC));
    if (t === clean) continue;
    const cents = Math.trunc(t * 100);
    if ((t < clean) !== (cents < trueC) || Math.abs(cents - trueC) > 1) continue;
    if (FIXES[okId].run(amounts, t) !== trueC) continue;
    const wrongIds = wrongPool.filter((k) => FIXES[k].run(amounts, t) !== trueC).slice(0, 2);
    if (wrongIds.length < 2) continue;
    const choiceIds = order.map((i) => [okId, ...wrongIds][i]);
    const feeOf = (r) => Math.max(Math.round((r.amountC * bp) / 10000), minC) + fixedC;
    if (expert) {
      const hits = match.filter((r) => Math.round((r.amountC * bp) / 10000) < minC).length;
      if (hits < 1 || hits === match.length) continue; // the minimum must bite on some payments, not all
    }
    const feeC = match.reduce((s, r) => s + feeOf(r), 0);
    const shown = rows.map((r) => ({ id: r.id, account: r.account, kind: r.kind, amount: dec(r.amountC) }));
    const sql = `SELECT SUM(amount) FROM payments\nWHERE account = '${acct}' AND kind = 'card';`;
    const code = floatSnippet(lang, match.map((r) => dec(r.amountC)));
    const pct = num(bp / 100);
    const feeRule = fixedC ? `**${pct}% + ${usd(fixedC)}**` : expert ? `**${pct}%, but never less than ${usd(minC)}**` : `**${pct}%**`;
    const parts = [
      numPart("total", "SQL", `What does the query return, in dollars?${ROUND2}`, trueC / 100, 2,
        `Keep only rows where account is '${acct}' and kind is 'card', then add their amounts. Add in cents if you can.`),
      numPart("fees", "Fees", `What are the total processor fees on those payments, in dollars?${ROUND2}`, feeC / 100, 2,
        `Work out each payment's fee on its own: amount × ${pct} ÷ 100, rounded to the cent${fixedC ? `, plus ${usd(fixedC)}` : ""}${expert ? `, then raised to ${usd(minC)} if it comes out lower` : ""}. Then add the fees up.`),
      numPart("cents", "Floats", "What whole number does the old code store in `cents`?", cents, 0,
        `Compare the stated \`total\` with your SQL answer: is it a hair above or below? Multiplying by 100 keeps that tiny error, and \`${cut}\` cuts towards zero rather than rounding.`),
    ];
    if (false) parts.push(choicePart("fix", "Fix", "Which replacement for the line that sets `cents` gives the exact total in cents for these amounts?", fixTick(okId, lang), choiceIds.map((k) => fixTick(k, lang)),
      "Truncating is the bug. A correct line rounds to the nearest cent somewhere, and works in cents, not dollars or tenths."));
    const lines = match.map((r) => {
      const raw = (r.amountC * bp) / 10000;
      return `- ${usd(r.amountC)}: ${dec(r.amountC)} × ${pct}% = ${num(raw / 100)} → ${usd(Math.round(raw))}${fixedC ? `, + ${usd(fixedC)} = ${usd(Math.round(raw) + fixedC)}` : ""}${expert ? (Math.round(raw) < minC ? `, below the minimum, so ${usd(minC)}` : `, above the minimum, so ${usd(Math.round(raw))}`) : ""}`;
    });
    const explanation =
      `**SQL.** Rows for ${acct} with kind 'card': ${match.map((r) => usd(r.amountC)).join(" + ")} = **${usd(trueC)}** (${commas(trueC)} cents).\n\n` +
      `**Fees.** Each fee is rounded on its own, then added:\n\n${lines.join("\n")}\n\nTotal fees: **${usd(feeC)}**.\n\n` +
      `**Floats.** The running total is ${String(t)}, a hair ${t < clean ? "below" : "above"} ${dec(trueC)}. × 100 gives about ${num(t * 100)}, and \`${cut}\` cuts off the fraction: **${commas(cents)}**${cents === trueC ? " (right this time, but only by luck)" : `, one cent short of ${commas(trueC)}`}.` +
      "";
    return {
      prompt: `You're on the payments team. Finance wants the card total for account **${acct}** checked against the bank. A sample of the \`payments\` table:\n\n${mdTable("payments", ["id", "account", "kind", "amount"], shown)}\n\nThe report runs:\n\n\`\`\`sql\n${sql}\n\`\`\`\n\nThe card processor charges ${feeRule} per card payment, and each payment's fee is rounded to the nearest cent (halves round up).\n\nThe old report code, in ${langTitle(lang)} (${castNote(lang)}; \`amounts\` holds the matched payments, in table order). After the loop, \`total\` is the double-precision number whose shortest decimal form is **${String(t)}**:\n\n\`\`\`${fence(lang)}\n${code}\n\`\`\``,
      answerType: "multi", parts, explanation,
      given: given(fixedC ? [["_fee_pct", bp / 100], ["_fixed_fee", fixedC / 100]] : expert ? [["_fee_pct", bp / 100], ["_min_fee", minC / 100]] : [["_fee_pct", bp / 100]]),
      params: { kind: "ledger-t", tier, sql, rows: shown.map((r) => ({ ...r })), bp, fixedC, ...(expert ? { minC } : {}), printed: String(t), choiceIds: [], lang },
    };
  }
  throw new Error("ledger-check: no draw");
}

// hot-loop tiers --------------------------------------------------------------------------------

// Medium loops: a constant c (2–5) varies the shape; [hot runs, time] for n.
const MED_LOOPS = {
  const: { hot: (n, c) => c * n, time: "O(n)",
    why: (c) => `The inner loop always runs ${c} times, a constant, so the work is ${c}n: constants drop out of Big-O.` },
  every: { hot: (n, c) => Math.ceil(n / c), time: "O(n)",
    why: (c) => `The loop runs n times and appends on every ${c}th one: about n/${c} runs, still growing like n.` },
  square: { hot: (n) => n * n, time: "O(n²)",
    why: () => "The inner loop runs n times for each of the n values of i: n² runs." },
  triangle: { hot: (n) => (n * (n - 1)) / 2, time: "O(n²)",
    why: () => "j runs from i + 1, so the inner loop runs n − 1, n − 2, …, 0 times: n(n − 1)/2 in all. Halving n² doesn't change its growth." },
};

function genLoopMedium(rng, lang) {
  const key = rng.pick(Object.keys(MED_LOOPS));
  const L = MED_LOOPS[key];
  const job = rng.pick(JOBS);
  const c = rng.int(2, 5);
  const small = key === "square" || key === "triangle" ? rng.int(4, 10) : rng.int(5, 15);
  const timeChoices = rng.shuffle(BIG_O4.slice());
  const hot = L.hot(small, c);
  const snip = loopSnippet(key, c, lang);
  const runs = key === "const" ? `${c} × ${small} = ${hot}` : key === "every" ? `i = ${Array.from({ length: hot }, (_, k) => k * c).join(", ")}: ${hot} runs`
    : key === "square" ? `${small} × ${small} = ${hot}` : `${Array.from({ length: small }, (_, i) => small - 1 - i).join(" + ")} = ${hot}`;
  return {
    prompt: `${loopIntro(job, snip, lang)}\n\nA test run uses **n = ${small}**.`,
    answerType: "multi",
    parts: [
      numPart("runs", "Trace", `In the test run, how many times does line ${snip.hotLine} run?`, hot, 0,
        `Trace it by hand: for each value of i, count how many times line ${snip.hotLine} runs, then add the counts up.`),
      choicePart("time", "Big-O", "As n grows, how does the running time grow?", L.time, timeChoices,
        "Picture n doubling: does the work double, or more? Drop constant factors and smaller terms."),
    ],
    explanation: `**Trace.** For n = ${small}: ${runs}, so line ${snip.hotLine} runs **${hot}** times.\n\n**Big-O.** ${L.why(c)} Time grows like **${L.time}**.`,
    given: given([["_n", small]]),
    params: { kind: "loop-t", tier: "medium", loop: key, c, small, lang, hotLine: snip.hotLine },
  };
}

function genLoopTier(rng, tier, lang) {
  if (tier === "medium") return genLoopMedium(rng, lang);
  for (let tries = 0; tries < 80; tries++) {
    const L = rng.pick(LOOPS);
    const job = rng.pick(JOBS);
    const small = L.key === "doubling" ? rng.int(5, 20) : L.quad || L.key === "inner-sum" ? rng.int(5, 9) : rng.int(5, 12);
    const N = L.quad ? rng.int(20, 300) * 50 : rng.int(20, 300) * 10000;
    const rec = rng.pick(RECS);
    const R = rng.pick([20, 50, 100, 200, 500, 1000]);
    const timeChoices = rng.shuffle(BIG_O4.slice());
    // Expert only (drawn after every existing draw, R stays drawn but is no longer used): a memory cap in whole MB.
    const capShare = tier === "expert" ? rng.int(3, 17) / 20 : 0;
    const recBytes = (rec.bits[0] + rec.bits[1]) / 8;
    const mb = (L.recs(N) * recBytes) / 1e6;
    const secs = (mb * 8) / R;
    if (tier !== "medium" && (nearTie2(mb) || round2(mb) < 0.05)) continue;
    let capMB = 0, maxn = 0;
    if (tier === "expert") {
      capMB = Math.max(2, Math.round(mb * capShare));
      const fits = (n) => L.recs(n) * recBytes <= capMB * 1e6;
      let lo = 1, hi = N;
      while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (fits(mid)) lo = mid; else hi = mid - 1; }
      maxn = lo;
      if (!fits(1) || maxn < 3 || maxn >= N || L.recs(maxn + 1) * recBytes <= capMB * 1e6) continue; // integer arithmetic: maxn + 1 must really not fit
    }
    const hot = L.hot(small);
    const snip = loopSnippet(L.key, 0, lang);
    const extra = tier === "medium" ? "" : ` In production **n = ${commas(N)}**. For sizing, count each pair as **${rec.desc}** (no other overhead; 1 MB = 1,000,000 bytes).${tier === "expert" ? ` The job may use at most **${capMB} MB** for these pairs.` : ""}`;
    const prompt = `${loopIntro(job, snip, lang)}${extra ? `\n\n${extra.trim()}` : ""}`;
    const parts = [
      numPart("runs", "Trace", `How many times does line ${snip.hotLine} run when n = ${small}?`, hot, 0,
        `Trace it by hand: for each value of i, count how many times line ${snip.hotLine} runs, then add the counts up.`),
      choicePart("time", "Big-O", "As n grows, how does the running time grow?", L.time, timeChoices,
        "Time follows the total number of loop steps. Drop constant factors and smaller terms."),
    ];
    if (tier !== "medium") parts.push(numPart("size", "Data size", `How many megabytes do the pairs built by \`${snip.fn}\` take in production?${ROUND2}`, mb, 2,
      "Bytes per pair = total bits ÷ 8. Count the pairs for the production n with the same rule you used in your trace, multiply, then divide by 1,000,000."));
    if (tier === "expert") parts.push(numPart("maxn", "Capacity", `What is the largest n whose pairs still fit within ${capMB} MB? (a whole number)`, maxn, 0,
      `Work out how many pairs ${capMB} MB can hold (cap in bytes ÷ bytes per pair), then find the largest n whose pair count, by the same rule as your trace, is no more than that.`));
    const recExpr = L.key === "square" ? "_n * _n" : L.key === "triangle" ? "_n * (_n - 1) / 2" : L.key === "three" ? "3 * _n" : L.key === "evens" ? "ceil(_n / 2)" : "_n";
    const smallHow = L.key === "triangle" ? `${Array.from({ length: small }, (_, i) => small - 1 - i).join(" + ")} = ${hot}`
      : L.key === "doubling" ? `j goes 1 → 2 → … until it reaches ${small}: ${Math.ceil(Math.log2(small))} doublings, × ${small} values of i = ${hot}`
      : L.key === "evens" ? `i = ${Array.from({ length: Math.ceil(small / 2) }, (_, k) => 2 * k).join(", ")}: ${hot} runs`
      : L.key === "three" ? `3 × ${small} = ${hot}` : `${small} × ${small} = ${hot}`;
    let explanation = `**Trace.** For n = ${small}: ${smallHow}, so line ${snip.hotLine} runs **${hot}** times.\n\n**Big-O.** ${L.why} Time grows like **${L.time}**.`;
    if (tier !== "medium") {
      explanation += `\n\n**Data size.** One pair is ${rec.bits[0]} + ${rec.bits[1]} = ${rec.bits[0] + rec.bits[1]} bits = ${recBytes} bytes.\n\n` +
        [row("_n", N), row("_pair_bytes", recBytes),
          step("_pairs", recExpr, commas(L.recs(N))),
          step("_mb", "_pairs * _pair_bytes / 1e6", `${num(mb)} → **${f2(mb)} MB**`)].join("\n");
      if (tier === "expert") explanation += `\n\n**Capacity.** ${capMB} MB = ${commas(capMB * 1e6)} bytes, which holds ${commas(Math.floor((capMB * 1e6) / recBytes))} pairs of ${recBytes} bytes. The pair count for n = ${commas(maxn)} is ${commas(L.recs(maxn))} (fits) and for n = ${commas(maxn + 1)} it is ${commas(L.recs(maxn + 1))} (too many), so the largest n is **${commas(maxn)}**.`;
    }
    return {
      prompt, answerType: "multi", parts, explanation,
      given: given(tier === "medium" ? [["_n", small]] : tier === "hard" ? [["_n", N]] : [["_n", N], ["_cap_mb", capMB]]),
      params: { kind: "loop-t", tier, loop: L.key, small, N, bits: rec.bits.slice(), R, ...(tier === "expert" ? { capMB } : {}), lang, hotLine: snip.hotLine },
    };
  }
  throw new Error("hot-loop: no draw");
}

// fx-payout tiers -------------------------------------------------------------------------------

function genFxTier(rng, tier) {
  for (let tries = 0; tries < 200; tries++) {
    const medium = tier === "medium";
    const amountC = medium ? rng.int(100, 5000) * 100 : rng.int(300, 9000) * 100 + rng.int(0, 99);
    const bp = medium ? rng.pick([100, 150, 200, 250, 300]) : rng.pick([50, 75, 90, 120, 150]);
    const minC = medium ? 0 : rng.pick([500, 750, 1000, 1500, 2500]);
    const rate = medium ? rng.int(8000, 9800) : rng.int(6000, 15000);
    const day0 = addCalendarDays(2026, 1, 1, rng.int(0, 729));
    const k = rng.int(1, 3);
    const payee = rng.pick(PAYEES);
    const N = rng.int(150, 5000);
    const conc = rng.pick([4, 8, 10, 16, 25, 32, 50]);
    const ms = rng.int(8, 60) * 10;
    // Expert only (drawn after every existing draw): the euro amount a payee should receive, for the "send" part.
    const targetE = tier === "expert" ? rng.int(100, 6000) : 0;
    const pctX = amountC * bp;
    const pctRem = pctX % 10000;
    if (Math.abs(pctRem - 5000) <= (tier === "expert" ? 60 : 1)) continue;
    const pctC = Math.floor(pctX / 10000) + (pctRem > 5000 ? 1 : 0);
    const feeC = Math.max(minC, pctC);
    const x = (amountC - feeC) * rate;
    const rem = x % 10000;
    if (rem <= 5 || rem >= 9995) continue;
    const outC = Math.floor(x / 10000);
    const sub = day0;
    if (tier === "hard" && !isBizDay(day0.w)) continue;
    let cur = day0;
    if (!isBizDay(cur.w)) cur = nextBiz(cur);
    const start = cur;
    for (let i = 0; i < k; i++) cur = nextBiz(cur);
    const settle = cur;
    const batches = Math.ceil(N / conc);
    const secs = (batches * ms) / 1000;
    // Smallest payment (in cents) whose converted amount reaches the target: fee first, then convert, round down.
    const outOf = (aC) => {
      const px = aC * bp, rm = px % 10000;
      const pc = Math.floor(px / 10000) + (rm >= 5000 ? 1 : 0);
      return Math.floor(((aC - Math.max(minC, pc)) * rate) / 10000);
    };
    let sendC = 0;
    if (tier === "expert") {
      sendC = Math.max(minC + 1, Math.floor((targetE * 100 * 10000) / rate));
      while (outOf(sendC) < targetE * 100) sendC++;
      while (sendC > 1 && outOf(sendC - 1) >= targetE * 100) sendC--;
      if (outOf(sendC) < targetE * 100 || outOf(sendC - 1) >= targetE * 100 || sendC > 10000000) continue;
    }
    const pct = num(bp / 100);
    const rateTxt = (rate / 10000).toFixed(4);
    const lines = [
      `- Fee: **${pct}%** of the dollar amount, rounded to the nearest cent (halves round up)${minC ? `, but never less than **${usd(minC)}**` : ""}. It is taken from the dollars before conversion.`,
      `- Rate: **$1 = €${rateTxt}** (a made-up rate). The converted amount is **rounded down** to the whole euro cent.`,
    ];
    if (!medium) lines.push(`- Timing: the payment was submitted on **${WEEKDAYS[sub.w]} ${fmtDay(sub)}**. ${tier === "expert" ? "A payment submitted on a weekend starts on the next business day. " : ""}Funds arrive **${k} business day${k > 1 ? "s" : ""}** after the ${tier === "expert" ? "start" : "submission"} day (T+${k}). Business days are Monday to Friday; ignore public holidays.`);
    
    const parts = [
      numPart("fee", "Fee", `What is the fee, in dollars?${ROUND2}`, feeC / 100, 2,
        minC ? `Work out ${pct}% of the amount and round it to the cent, then compare it with the minimum fee: the fee is the larger of the two.` : `Work out ${pct}% of the amount (amount × ${pct} ÷ 100) and round it to the cent.`),
      numPart("received", "Conversion", `How many euros does the payee receive?${ROUND2}`, outC / 100, 2,
        "Take your fee off the dollar amount first, then multiply by the rate. Round **down** to the cent (drop the extra digits), not to the nearest cent."),
    ];
    if (!medium) parts.push({ id: "arrives", label: "Settlement", ask: "On what date do the funds arrive?", answerType: "date", precision: "day", answer: fmtDay(settle),
      hint: tier === "expert" ? "First find the start day: the same day if it is a weekday, otherwise the next Monday. Then count forward that many weekdays, skipping Saturdays and Sundays." : "Count forward that many weekdays from the submission day, skipping Saturdays and Sundays." });
    if (tier === "expert") parts.push(numPart("send", "Working back", `Another customer wants the payee to receive at least **${eur(targetE * 100)}**. What is the smallest dollar amount, to the cent, that customer must pay (same fee rule and rate)?${ROUND2}`, sendC / 100, 2,
      "Work backwards: the euros come from the dollars left after the fee, so find the smallest amount whose result, after the fee and conversion rounded down, reaches the target. Check that one cent less is not enough."));
    const g = [["_amount", amountC / 100], ["_fee_pct", bp / 100], ["_rate", rate / 10000]];
    if (minC) g.push(["_min_fee", minC / 100]);
    if (tier === "expert") g.push(["_target_eur", targetE]);
    let explanation =
      `**Fee.** ${pct}% of ${usd(amountC)} = ${num(pctX / 1e6)}, which rounds to ${usd(pctC)}. ` +
      (minC ? `${pctC >= minC ? "That is at least" : "That is below"} the ${usd(minC)} minimum, so the fee is **${usd(feeC)}**.` : `So the fee is **${usd(feeC)}**.`) + "\n\n" +
      [row("_amount", dec(amountC)), row("_rate", rateTxt),
        step("_net", `_amount - ${dec(feeC)}`, dec(amountC - feeC)),
        step("_eur", "_net * _rate", `${num((amountC - feeC) * rate / 1e6)}`),
        step("_received", "floor(_eur * 100) / 100", `**${eur(outC)}**`)].join("\n");
    if (!medium) explanation += `\n\n**Settlement.** ${tier === "expert" && !isBizDay(day0.w) ? `It was submitted on a weekend, so it starts on ${WEEKDAYS[start.w]} ${fmtDay(start)}. ` : ""}Counting ${k} business day${k > 1 ? "s" : ""} forward from ${WEEKDAYS[start.w]} ${fmtDay(start)} gives **${WEEKDAYS[settle.w]} ${fmtDay(settle)}**.`;
    if (tier === "expert") explanation += `\n\n**Working back.** Paying ${usd(sendC)}: fee ${usd(Math.max(minC, Math.floor((sendC * bp) / 10000) + ((sendC * bp) % 10000 >= 5000 ? 1 : 0)))}, euros ${eur(outOf(sendC))}, which reaches ${eur(targetE * 100)}. Paying ${usd(sendC - 1)} gives ${eur(outOf(sendC - 1))}, which does not. So the smallest amount is **${usd(sendC)}**.`;
    return {
      prompt: `You're building the payout service for a marketplace. A customer pays **${usd(amountC)}** to ${payee}, who is paid in euros.\n\n${lines.join("\n")}`,
      answerType: "multi", parts, explanation, given: given(g),
      params: { kind: "fx-t", tier, amountC, bp, minC, rate, sub: [sub.y, sub.m, sub.d], k, N, conc, ms, ...(tier === "expert" ? { targetE } : {}) },
    };
  }
  throw new Error("fx-payout: no draw");
}

const TIER_GENS = { "api-endpoint": genApiTier, "ledger-check": genLedgerTier, "hot-loop": genLoopTier, "fx-payout": genFxTier };

// verify for the tiers: same independent routes as Expert+ (SQL re-read from text, loops simulated,
// cents by string surgery, calendar walked with Sakamoto's weekday rule).

function verifyApiTier(q, a) {
  const p = q.params;
  if (p.tier === "medium") {
    if (!Array.isArray(p.rows) || p.rows.length !== 6) return false;
    const m = /WHERE\s+(?:status\s*=\s*'([^']*)'|total\s*(>=|<=|>|<)\s*(\d+))\s*;/.exec(p.sql);
    if (!m) return false;
    let c = 0;
    for (const r of p.rows) {
      if (m[1] !== undefined) { if (r.status === m[1]) c++; }
      else { const d = r.total - Number(m[3]); if (m[2] === ">" ? d > 0 : m[2] === ">=" ? d >= 0 : m[2] === "<" ? d < 0 : d <= 0) c++; }
    }
    if (c < 1 || !sameInt(a.rows, c)) return false;
    return sameInt(a.size, (c * p.B * (p.N / 6)) / 1000);
  }
  if (!Array.isArray(p.rows) || p.rows.length !== 8) return false;
  const c = countFromSql(p.sql, p.rows);
  if (c === null || c < 1 || !sameInt(a.rows, c)) return false;
  if (p.tier === "hard") {
    const ix = q.parts.find((x) => x.id === "index");
    const want = LOOKUP_TRUTH[p.look] && LOOKUP_TRUTH[p.look][1];
    if (!want || !ix || ix.choices.filter((x) => x === want).length !== 1 || a.index !== want) return false;
  } else if (p.tier === "expert") {
    // Count pages by taking P rows at a time; total = transfer + pages × latency.
    let left = c * (p.N / 8), pages = 0;
    while (left > 0) { left -= p.P; pages++; }
    if (!sameInt(a.pages, pages)) return false;
    return same2dp(a.total, (c * (p.N / 8) * p.B * 8) / 1e6 / p.R + (pages * p.lat) / 1000);
  } else {
    let size = p.N, probes = 0;
    while (size > 0) { probes++; size = Math.floor(size / 2); }
    if (!sameInt(a.probes, probes)) return false;
  }
  return same2dp(a.transfer, (c * (p.N / 8) * p.B * 8) / 1e6 / p.R);
}

function verifyLedgerTier(q, a) {
  const p = q.params;
  const centsOf = (s) => { const [d, c] = String(s).split("."); return Number(d) * 100 + Number(c); };
  const halfUp = (x) => { const q0 = Math.floor(x / 10000), rem = x - q0 * 10000; return rem === 5000 ? null : q0 + (rem > 5000 ? 1 : 0); };
  if (p.tier === "medium") {
    const m = /WHERE\s+account\s*=\s*'([^']+)'\s*;/.exec(p.sql);
    if (!m) return false;
    const trueC = p.rows.filter((r) => r.account === m[1]).reduce((s, r) => s + centsOf(r.amount), 0);
    const fee = halfUp(trueC * p.bp);
    return fee !== null && same2dp(a.total, trueC / 100) && same2dp(a.fee, fee / 100);
  }
  const m = /WHERE\s+account\s*=\s*'([^']+)'\s+AND\s+kind\s*=\s*'card'\s*;/.exec(p.sql);
  if (!m) return false;
  const match = p.rows.filter((r) => r.account === m[1] && r.kind === "card");
  if (match.length < 3) return false;
  const trueC = match.reduce((s, r) => s + centsOf(r.amount), 0);
  if (!same2dp(a.total, trueC / 100)) return false;
  let fee = 0;
  for (const r of match) { const f = halfUp(centsOf(r.amount) * p.bp); if (f === null) return false; fee += Math.max(f, p.minC || 0) + p.fixedC; }
  if (!same2dp(a.fees, fee / 100)) return false;
  const amounts = match.map((r) => Number(r.amount));
  let t = 0;
  amounts.forEach((v) => { t = t + v; });
  if (String(t) !== p.printed) return false;
  if (!sameInt(a.cents, t * 100 < 0 ? Math.ceil(t * 100) : Math.floor(t * 100))) return false;
  if (p.tier === "hard") return true;
  // Expert: no code-fix part; the minimum fee must bite on some payments but not all of them.
  const low = match.filter((r) => halfUp(centsOf(r.amount) * p.bp) < p.minC).length;
  return !q.parts.some((x) => x.id === "fix") && low >= 1 && low < match.length;
}

function verifyLoopTier(q, a) {
  const p = q.params;
  if (p.tier === "medium") {
    // Run the loop for real, then time a doubling experiment (n = 200 -> 400).
    const run = (n) => {
      let hot = 0;
      for (let i = 0; i < n; i++) {
        if (p.loop === "const") for (let j = 0; j < p.c; j++) hot++;
        else if (p.loop === "every") { if (i % p.c === 0) hot++; }
        else if (p.loop === "square") for (let j = 0; j < n; j++) hot++;
        else if (p.loop === "triangle") for (let j = i + 1; j < n; j++) hot++;
        else return null;
      }
      return hot;
    };
    const h = run(p.small);
    if (h === null || !sameInt(a.runs, h) || !loopCodeOk(q, p, h)) return false;
    const time = growthOf(run(200) + 200, run(400) + 400);
    const tp = q.parts.find((x) => x.id === "time");
    return time !== "?" && !!tp && tp.choices.filter((x) => x === time).length === 1 && a.time === time;
  }
  const s = simLoop(p.loop, p.small);
  if (!s || !sameInt(a.runs, s[0]) || !loopCodeOk(q, p, s[1])) return false;
  const lo = simLoop(p.loop, 200), hi = simLoop(p.loop, 400);
  const time = growthOf(lo[0] + 200, hi[0] + 400);
  const tp = q.parts.find((x) => x.id === "time");
  if (time === "?" || !tp || tp.choices.filter((x) => x === time).length !== 1 || a.time !== time) return false;
  if (p.tier === "medium") return true;
  const bytes = (pairsAt(p.loop, p.N) * (p.bits[0] + p.bits[1])) / 8;
  if (!same2dp(a.size, bytes / 1e6)) return false;
  if (p.tier === "hard") return true;
  // Expert: the largest n whose pairs fit the cap, from closed forms, checked against the loop counts.
  const recBytes = (p.bits[0] + p.bits[1]) / 8;
  const r = Math.floor((p.capMB * 1e6) / recBytes);
  const want = p.loop === "square" ? Math.floor(Math.sqrt(r))
    : p.loop === "triangle" ? Math.floor((1 + Math.sqrt(1 + 8 * r)) / 2)
    : p.loop === "three" ? Math.floor(r / 3) : p.loop === "evens" ? 2 * r : r;
  let m = want;
  while (pairsAt(p.loop, m + 1) * recBytes <= p.capMB * 1e6) m++;
  while (m > 1 && pairsAt(p.loop, m) * recBytes > p.capMB * 1e6) m--;
  return sameInt(a.maxn, m);
}

function verifyFxTier(q, a) {
  const p = q.params;
  const exact = (p.amountC * p.bp) / 10000;
  const lo = Math.floor(exact);
  const pctC = exact - lo >= 0.5 ? lo + 1 : lo;
  const feeC = pctC < p.minC ? p.minC : pctC;
  if (!same2dp(a.fee, feeC / 100)) return false;
  const prod = (p.amountC - feeC) * p.rate;
  const outC = (prod - (prod % 10000)) / 10000;
  if (!isNum(a.received) || Math.round(Number(a.received) * 100) !== outC || Math.abs(Number(a.received) * 100 - outC) > 1e-6) return false;
  if (p.tier === "medium") return true;
  let cur = p.sub.slice();
  const biz = (c) => { const w = dow(c[0], c[1], c[2]); return w >= 1 && w <= 5; };
  if (!biz(cur)) { if (p.tier === "hard") return false; do cur = nextDay(cur); while (!biz(cur)); }
  for (let i = 0; i < p.k; i++) { do cur = nextDay(cur); while (!biz(cur)); }
  if (String(a.arrives ?? "").trim() !== `${cur[2]} ${MONTHS[cur[1] - 1]} ${cur[0]}`) return false;
  if (p.tier === "hard") return true;
  // send: forward-check the answer and one cent less with the same rules (fee first, euros rounded down).
  const out = (aC) => {
    const e = (aC * p.bp) / 10000, l = Math.floor(e);
    const f = Math.max(p.minC, e - l >= 0.5 ? l + 1 : l);
    const pr = (aC - f) * p.rate;
    return (pr - (pr % 10000)) / 10000;
  };
  if (!isNum(a.send)) return false;
  const sendC = Math.round(Number(a.send) * 100);
  if (Math.abs(Number(a.send) * 100 - sendC) > 1e-6) return false;
  return out(sendC) >= p.targetE * 100 && out(sendC - 1) < p.targetE * 100;
}

// ---------------------------------------------------------------------------------------------
// Entry points

const GENS = { "api-endpoint": genApi, "ledger-check": genLedger, "hot-loop": genLoop, "fx-payout": genFx };

// Questions that show code carry their language (the engine keeps it for regenerate and review).
const withLang = (q) => (q.params && q.params.lang ? { ...q, lang: q.params.lang } : q);

export function generate({ subtopic, difficulty, rng, lang }) {
  const L = LANG_IDS.includes(lang) ? lang : DEFAULT_LANG;
  if (TIER_IDS.includes(difficulty)) {
    const t = TIER_GENS[subtopic];
    if (!t) throw new Error(`Unknown subtopic: ${subtopic}`);
    return withLang(t(rng, difficulty, L));
  }
  if (difficulty !== "expert-plus") throw new Error(`Unknown difficulty: ${difficulty}`);
  const g = GENS[subtopic];
  if (!g) throw new Error(`Unknown subtopic: ${subtopic}`);
  return withLang(g(rng, L));
}

export function verify(question, answer) {
  const p = question && question.params;
  if (!p || !answer || typeof answer !== "object") return false;
  try {
    if (p.kind === "api") return verifyApi(question, answer);
    if (p.kind === "ledger") return verifyLedger(question, answer);
    if (p.kind === "loop") return verifyLoop(question, answer);
    if (p.kind === "fx") return verifyFx(question, answer);
    if (p.kind === "api-t") return verifyApiTier(question, answer);
    if (p.kind === "ledger-t") return verifyLedgerTier(question, answer);
    if (p.kind === "loop-t") return verifyLoopTier(question, answer);
    if (p.kind === "fx-t") return verifyFxTier(question, answer);
  } catch (e) {
    return false;
  }
  return false;
}
