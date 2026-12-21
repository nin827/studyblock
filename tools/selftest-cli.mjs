#!/usr/bin/env node
// Developer/agent convenience for tools/selftest.html (not part of the app; the app needs no Node).
//
//   node tools/selftest-cli.mjs --mode fingerprint --modules algebra --seeds 200 --out fp.json [--port 8100]
//   node tools/selftest-cli.mjs --mode sweep --cells algebra/linear/hard,algebra/linear/expert --seeds 500 --out sw.json
//   node tools/selftest-cli.mjs --mode fingerprint --role-modules --out all.json      (all modules + role-only)
//   node tools/selftest-cli.mjs --diff before.json after.json [--verbose]
//
// Options: --mode fingerprint|sweep|audit|roles|csv, --modules a,b, --cells mod/sub/level[/lang],…,
// --seeds N, --start S, --langs python,rust, --roles chef,pilot, --role-modules, --port P (default 8100,
// never 8000), --out file.json, --timeout minutes (default 60), --quiet.
// Starts `python3 -m http.server <port> --bind 127.0.0.1` from the repo root when nothing answers on
// the port, and stops it afterwards. Uses the pre-installed Playwright (global node_modules).

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (!t.startsWith('--')) { a._.push(t); continue; }
    const k = t.slice(2);
    if (['role-modules', 'quiet', 'verbose', 'headed'].includes(k)) a[k] = true;
    else if (k === 'diff') { a.diff = [argv[i + 1], argv[i + 2]]; i += 2; }
    else { a[k] = argv[i + 1]; i++; }
  }
  return a;
}

// ---------- diff ----------

function diff(fileA, fileB, verbose) {
  const A = JSON.parse(fs.readFileSync(fileA, 'utf8'));
  const B = JSON.parse(fs.readFileSync(fileB, 'utf8'));
  if (A.mode !== 'fingerprint' || B.mode !== 'fingerprint') { console.error('--diff needs two fingerprint results'); process.exit(2); }
  if (A.seeds !== B.seeds || A.start !== B.start) console.log(`WARNING: different seed ranges (${A.start}+${A.seeds} vs ${B.start}+${B.seeds}); per-seed counts compare the overlap only.`);
  const keysA = Object.keys(A.cells), keysB = Object.keys(B.cells);
  const added = keysB.filter(k => !(k in A.cells));
  const removed = keysA.filter(k => !(k in B.cells));
  const changed = [], hintsOnly = [], internalOnly = [];
  for (const k of keysA) {
    if (!(k in B.cells)) continue;
    const a = A.cells[k], b = B.cells[k];
    const n = Math.min(a.perSeed.length, b.perSeed.length);
    let seedsChanged = 0, hintSeeds = 0;
    const firstSeeds = [];
    for (let i = 0; i < n; i++) {
      if (a.perSeed[i] !== b.perSeed[i]) { seedsChanged++; if (firstSeeds.length < 5) firstSeeds.push(A.start + i); }
      else if (a.perSeedHints?.[i] !== b.perSeedHints?.[i]) hintSeeds++;
    }
    if (a.hash !== b.hash) changed.push({ k, seedsChanged, n, firstSeeds, hintSeeds });
    else if (a.hintsHash !== b.hintsHash) hintsOnly.push({ k, hintSeeds, n });
    else if (a.internalHash !== b.internalHash) internalOnly.push({ k });
  }
  const same = keysA.length - removed.length - changed.length - hintsOnly.length - internalOnly.length;
  console.log(`Compared ${keysA.length} → ${keysB.length} cells: ${same} identical, ${changed.length} changed, ${hintsOnly.length} hints-only, ${internalOnly.length} internal-only (meta/params), ${added.length} added, ${removed.length} removed.`);
  for (const c of changed) console.log(`CHANGED   ${c.k}  ${c.seedsChanged}/${c.n} seeds${c.hintSeeds ? ` (+${c.hintSeeds} hint-only)` : ''}  e.g. seeds ${c.firstSeeds.join(', ')}`);
  for (const c of hintsOnly) console.log(`HINTS     ${c.k}  ${c.hintSeeds}/${c.n} seeds`);
  for (const c of internalOnly) console.log(`INTERNAL  ${c.k}`);
  const showList = (label, list) => {
    if (!list.length) return;
    if (verbose || list.length <= 30) for (const k of list) console.log(`${label} ${k}`);
    else console.log(`${label} ${list.length} cells (use --verbose to list), e.g. ${list.slice(0, 5).join(', ')}`);
  };
  showList('ADDED    ', added);
  showList('REMOVED  ', removed);
  if (!changed.length && !hintsOnly.length && !internalOnly.length && !added.length && !removed.length) console.log('IDENTICAL');
}

// ---------- server ----------

function probe(port) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: '/tools/selftest.html', timeout: 2000 }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', () => resolve(0));
    req.on('timeout', () => { req.destroy(); resolve(0); });
  });
}

async function ensureServer(port) {
  const code = await probe(port);
  if (code === 200) return null;
  if (code) throw new Error(`Port ${port} answers with HTTP ${code} for /tools/selftest.html (another program?). Use --port.`);
  const py = (() => { for (const c of ['python3', 'python', 'py']) { try { execSync(`${c} --version`, { stdio: 'ignore' }); return c; } catch { /* next */ } } return null; })();
  if (!py) throw new Error('No python3 found to start a server.');
  const child = spawn(py, ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    await new Promise(r => setTimeout(r, 200));
    if ((await probe(port)) === 200) return child;
  }
  child.kill();
  throw new Error(`Server on ${port} did not start.`);
}

// ---------- playwright ----------

function loadPlaywright() {
  const tries = [];
  try { return createRequire(import.meta.url)('playwright'); } catch (e) { tries.push(e.message); }
  try {
    const root = execSync('npm root -g', { encoding: 'utf8' }).trim();
    return createRequire(path.join(root, 'noop.js'))('playwright');
  } catch (e) { tries.push(e.message); }
  for (const root of ['/opt/node22/lib/node_modules', '/usr/local/lib/node_modules', '/usr/lib/node_modules']) {
    try { return createRequire(path.join(root, 'noop.js'))('playwright'); } catch { /* next */ }
  }
  throw new Error('Playwright not found: ' + tries.join(' | '));
}

function summarize(r) {
  if (r.fatal) return `FATAL: ${r.fatal}`;
  const lines = [];
  if (r.loadErrors?.length) lines.push(`Load errors: ${JSON.stringify(r.loadErrors)}`);
  if (r.mode === 'fingerprint') {
    const cells = Object.values(r.cells);
    const throws = Object.entries(r.cells).filter(([, c]) => c.throws);
    lines.push(`fingerprint: ${cells.length} cells × ${r.seeds} seeds in ${(r.ms / 1000).toFixed(1)} s; ${throws.length} cells with throws`);
    for (const [k, c] of throws.slice(0, 20)) lines.push(`  THROWS ${k}: ${c.throws}`);
  } else if (r.mode === 'sweep') {
    lines.push(`sweep: ${r.cellCount} cells × ${r.seeds} seeds in ${(r.ms / 1000).toFixed(1)} s`);
    const fails = Object.entries(r.totals).filter(([k]) => r.failureKinds.includes(k));
    const infos = Object.entries(r.totals).filter(([k]) => !r.failureKinds.includes(k));
    lines.push(`  failures: ${fails.length ? fails.map(([k, n]) => `${k} ${n}`).join(', ') : 'none'}`);
    lines.push(`  info: ${infos.length ? infos.map(([k, n]) => `${k} ${n}`).join(', ') : 'none'}`);
    for (const [k, c] of Object.entries(r.cells)) {
      const iss = Object.entries(c.issues).filter(([t]) => r.failureKinds.includes(t));
      if (!iss.length && !c.warnCount && !c.errorCount) continue;
      const ex = iss[0]?.[1].examples[0];
      lines.push(`  ${k}: ${iss.map(([t, v]) => `${t} ${v.count}`).join(', ')}${c.warnCount ? ` warn ${c.warnCount}` : ''}${c.errorCount ? ` error ${c.errorCount}` : ''}${ex ? `  e.g. ${JSON.stringify(ex).slice(0, 220)}` : c.warns?.[0] ? `  ${c.warns[0].slice(0, 200)}` : c.errors?.[0] ? `  ${c.errors[0].slice(0, 200)}` : ''}`);
    }
  } else if (r.mode === 'audit') {
    const f = r.rows.filter(x => x.flag || x.error);
    lines.push(`audit: ${r.rows.length} pairs, ${f.length} flagged`);
    for (const x of f) lines.push(`  ${x.flag || x.error}  ${x.id}/${x.st} ${x.pair}  jac ${x.jac} len× ${x.dPlen} Δdig ${x.dDig} Δnums ${x.dNums} Δparts ${x.dParts}`);
  } else if (r.mode === 'roles') {
    lines.push(`roles: ${r.roleCount} roles, ${Object.keys(r.runs).length} runs × ${r.seeds} seeds in ${(r.ms / 1000).toFixed(1)} s; ${r.problems.length} runs with problems`);
    lines.push(`  scenario parts per tier: ${Object.entries(r.tierSummary || {}).map(([t, v]) => `${t} ${v.min}/${v.avg}/${v.max} (n ${v.n})`).join('; ')}`);
    if (r.loadWarns.length) lines.push(`  load warnings: ${r.loadWarns.length}: ${r.loadWarns.slice(0, 3).join(' | ').slice(0, 400)}`);
    for (const k of r.problems.slice(0, 60)) {
      const x = r.runs[k];
      lines.push(`  ${k}: scen ${x.scenarios} warn ${x.warnCount} err ${x.errorCount} throws ${x.throws.length} short ${x.shortRuns}  ${(x.throws[0]?.error || x.errors[0] || x.warns[0] || '').slice(0, 200)}`);
    }
  } else if (r.mode === 'csv') {
    lines.push(`csv: ${Object.keys(r.modules).length} modules in ${(r.ms / 1000).toFixed(1)} s`);
    for (const [m, x] of Object.entries(r.modules)) {
      const bits = [];
      if (x.shortRows.length) bits.push(`short rows ${x.shortRows.length}`);
      if (x.skippedLines.length) bits.push(`skipped ${x.skippedLines.length}${x.skippedTruncated ? '+' : ''}`);
      if (x.orphanRows.length) bits.push(`orphans ${x.orphanRows.length}`);
      if (x.answerNotInChoices.length) bits.push(`answer∉choices ${x.answerNotInChoices.length}`);
      if (x.dupChoiceRows.length) bits.push(`dup choices ${x.dupChoiceRows.length}`);
      if (x.dupPrompts.length) bits.push(`dup prompts ${x.dupPrompts.length}`);
      if (x.under10.length) bits.push(`<10: ${x.under10.join(', ')}`);
      if (x.choiceDrops?.length) bits.push(`choice drops: ${x.choiceDrops.join('; ')}`);
      lines.push(`  ${m}: ${x.rows} rows${bits.length ? '; ' + bits.join('; ') : ''}`);
    }
  }
  return lines.join('\n');
}

async function run(a) {
  const port = parseInt(a.port ?? '8100', 10);
  if (port === 8000) throw new Error('Port 8000 belongs to the user\'s real data; use another port (default 8100).');
  const q = new URLSearchParams();
  q.set('mode', a.mode);
  for (const k of ['modules', 'cells', 'seeds', 'start', 'langs', 'roles']) if (a[k] !== undefined) q.set(k, a[k]);
  if (a['role-modules']) q.set('roleModules', '1');
  const server = await ensureServer(port);
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ headless: !a.headed });
  const timeoutMs = (parseFloat(a.timeout ?? '60') || 60) * 60000;
  let result;
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    page.on('pageerror', e => console.error('[pageerror]', e.message));
    const url = `http://127.0.0.1:${port}/tools/selftest.html?${q}`;
    if (!a.quiet) console.error(`Opening ${url}`);
    await page.goto(url, { waitUntil: 'load' });
    const t0 = Date.now();
    let lastShown = 0;
    while (true) {
      const st = await page.evaluate(() => ({ done: window.__done === true, p: window.__progress || null }));
      if (st.done) break;
      if (Date.now() - t0 > timeoutMs) throw new Error('Timed out waiting for the self-test.');
      if (!a.quiet && st.p && Date.now() - lastShown > 5000) {
        lastShown = Date.now();
        console.error(`  ${st.p.done}/${st.p.total} · ${st.p.seconds}s · ${st.p.label}`);
      }
      await new Promise(r => setTimeout(r, 500));
    }
    const text = await page.evaluate(() => JSON.stringify(window.__result));
    result = JSON.parse(text);
    if (a.out) fs.writeFileSync(a.out, text);
  } finally {
    await browser.close();
    if (server) server.kill();
  }
  console.log(summarize(result));
  if (a.out) console.log(`Wrote ${a.out}`);
  if (result.fatal) process.exitCode = 1;
}

const args = parseArgs(process.argv.slice(2));
if (args.diff) diff(args.diff[0], args.diff[1], args.verbose);
else if (['fingerprint', 'sweep', 'audit', 'roles', 'csv'].includes(args.mode)) {
  run(args).catch(e => { console.error(e.message || e); process.exit(1); });
} else {
  console.error('Usage: node tools/selftest-cli.mjs --mode fingerprint|sweep|audit|roles|csv [--modules a,b] [--cells m/s/l,…] [--seeds N] [--start S] [--langs …] [--roles …] [--role-modules] [--port 8100] [--out file.json]\n       node tools/selftest-cli.mjs --diff a.json b.json [--verbose]');
  process.exit(2);
}
