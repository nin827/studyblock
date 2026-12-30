// UI for tools/selftest.html (developer tool). Builds the DOM with textContent only (no innerHTML),
// runs tools/harness.js and exposes the result as window.__result / window.__done for Playwright.

import { parseParams, runSelftest, SWEEP_FAILURES } from './harness.js';

const $ = sel => document.querySelector(sel);

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'onclick') el.addEventListener('click', v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid === undefined || kid === null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function table(headers, rows, numCols = []) {
  return h('table', {},
    h('thead', {}, h('tr', {}, headers.map(x => h('th', {}, x)))),
    h('tbody', {}, rows.map(r => h('tr', {}, r.map((c, i) => h('td', { class: numCols.includes(i) ? 'num' : null }, c instanceof Node ? c : String(c ?? '')))))));
}

const pre = obj => h('pre', {}, typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2));
const fmtMs = ms => (ms >= 10000 ? `${(ms / 1000).toFixed(0)} s` : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`);

function fillForm(params) {
  const f = $('#form');
  if (params.mode) f.mode.value = params.mode;
  f.modules.value = params.modules.join(',');
  f.cells.value = params.cells.join(',');
  const q = new URLSearchParams(location.search);
  if (q.get('seeds')) f.seeds.value = params.seeds;
  if (q.get('start')) f.start.value = params.start;
  f.langs.value = params.langs.join(',');
  f.roles.value = params.roles.join(',');
  f.roleModules.checked = params.roleModules;
  f.addEventListener('submit', e => {
    e.preventDefault();
    const out = new URLSearchParams();
    for (const k of ['mode', 'modules', 'cells', 'seeds', 'start', 'langs', 'roles']) {
      const v = String(f[k].value || '').trim();
      if (v) out.set(k, v);
    }
    if (f.roleModules.checked) out.set('roleModules', '1');
    location.search = out.toString();
  });
}

async function swCheck() {
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return;
  const regs = await navigator.serviceWorker.getRegistrations();
  const note = $('#sw-note');
  note.append(h('div', { class: 'notice' },
    'A service worker controls this page, so module files may come from its cache and be out of date. ',
    h('button', { type: 'button', onclick: async () => { for (const r of regs) await r.unregister(); location.reload(); } }, 'Unregister service workers and reload'),
    ' (on port 8000 this also removes the installed app\'s offline cache until you open the app again).'));
}

function download(result) {
  const blob = new Blob([JSON.stringify(result)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `selftest-${result.mode}.json` }, 'Download JSON');
  return h('p', {}, a);
}

function renderFingerprint(r) {
  const keys = Object.keys(r.cells);
  const throwing = keys.filter(k => r.cells[k].throws);
  const noisy = keys.filter(k => r.cells[k].warns || r.cells[k].errors);
  return [
    h('p', {}, `${keys.length} cells × ${r.seeds} seeds (from ${r.start}) in ${fmtMs(r.ms)}. `,
      throwing.length ? h('span', { class: 'bad' }, `${throwing.length} cells threw. `) : h('span', { class: 'ok' }, 'No throws. '),
      noisy.length ? h('span', { class: 'warn' }, `${noisy.length} cells logged warnings/errors.`) : ''),
    r.loadErrors.length ? pre(r.loadErrors) : '',
    h('details', {}, h('summary', {}, 'Cells'),
      table(['cell', 'hash', 'hints', 'internal', 'throws', 'warns', 'errors'],
        keys.map(k => { const c = r.cells[k]; return [k, c.hash, c.hintsHash, c.internalHash, c.throws || '', c.warns || '', c.errors || '']; }), [4, 5, 6])),
  ];
}

function renderSweep(r) {
  const totals = Object.entries(r.totals).sort((a, b) => b[1] - a[1]);
  const failKinds = totals.filter(([k]) => SWEEP_FAILURES.includes(k));
  const mods = Object.entries(r.byModule).sort((a, b) => b[1].failCells - a[1].failCells || a[0].localeCompare(b[0]));
  const badCells = Object.entries(r.cells).filter(([, c]) => Object.keys(c.issues).length || c.warnCount || c.errorCount);
  return [
    h('p', {}, `${r.cellCount} cells × ${r.seeds} seeds (from ${r.start}) in ${fmtMs(r.ms)}. `,
      failKinds.length ? h('span', { class: 'bad' }, `Failures: ${failKinds.map(([k, n]) => `${k} ${n}`).join(', ')}.`) : h('span', { class: 'ok' }, 'No failures.')),
    r.loadErrors.length ? pre(r.loadErrors) : '',
    h('h2', {}, 'Issue totals'),
    table(['kind', 'count', 'type'], totals.map(([k, n]) => [k, n, SWEEP_FAILURES.includes(k) ? 'failure' : 'info']), [1]),
    h('h2', {}, 'By module'),
    table(['module', 'cells', 'cells with issues', 'issues', 'warns', 'errors', 'time'],
      mods.map(([m, x]) => [m, x.cells, x.failCells, Object.entries(x.issues).map(([k, n]) => `${k} ${n}`).join(', '), x.warns || '', x.errors || '', fmtMs(x.ms)]), [1, 2, 4, 5, 6]),
    h('h2', {}, `Cells with issues (${badCells.length})`),
    badCells.map(([k, c]) => h('details', {}, h('summary', {}, `${k}: ${Object.entries(c.issues).map(([t, v]) => `${t} ${v.count}`).join(', ')}${c.warnCount ? ` · ${c.warnCount} warn` : ''}${c.errorCount ? ` · ${c.errorCount} error` : ''}`),
      pre({ issues: c.issues, warns: c.warns, errors: c.errors }))),
  ];
}

function renderAudit(r) {
  const flagged = r.rows.filter(x => x.flag || x.error);
  function comparison(x) {
    if (!x.examples) return x.pair;
    const body = h('div', {class:'audit-examples'});
    const details = h('details', {}, h('summary', {}, x.pair), body);
    details.addEventListener('toggle', () => {
      if (!details.open || body.childNodes.length) return;
      body.append(h('p', {}, 'Seed ' + x.examples[0].seed));
      for (const e of x.examples) {
        body.append(h('strong', {}, e.topic + ' · ' + e.level), pre(e.prompt));
        if (e.visual?.kind === 'table') body.append(table(e.visual.columns, e.visual.rows));
        else if (e.visual) body.append(pre(e.visual));
        if (e.tasks.length) body.append(h('ol', {}, e.tasks.map(t => h('li', {}, t))));
        if (e.options.length) body.append(h('p', {}, e.options.join(' · ')));
      }
    });
    return details;
  }
  const cols = ['module', 'subtopic', 'pair (expand to compare)', 'flag', 'jac', 'len ×', 'Δdig', 'Δnums', 'Δparts', 'Δchoices', 'templates', 'unique questions', 'explained', 'hints', 'choice feedback'];
  const row = x => [x.id, x.st, comparison(x), x.flag || x.error || '', x.jac, x.dPlen, x.dDig, x.dNums, x.dParts, x.dChoices, x.tpl, ...['unique','explained','hinted','diagnosed'].map(k => x.quality?.map(v => v[k] + '/' + (k === 'diagnosed' ? v.choices : v.samples)).join(' → ') ?? '')];
  return [
    h('p', {}, `${r.rows.length} level pairs, ${flagged.length} flagged, ${r.seeds} seeds per level (${r.seedFormula}), ${fmtMs(r.ms)}. Flags are heuristic.`),
    r.loadErrors.length ? pre(r.loadErrors) : '',
    h('h2', {}, 'Flagged pairs'),
    table(cols, flagged.map(row), [4, 5, 6, 7, 8, 9]),
    h('details', {}, h('summary', {}, 'All pairs'), table(cols, r.rows.map(row), [4, 5, 6, 7, 8, 9])),
  ];
}

function renderRoles(r) {
  const keys = Object.keys(r.runs);
  return [
    h('p', {}, `${r.roleCount} roles, ${keys.length} role × subrole × level runs × ${r.seeds} seeds in ${fmtMs(r.ms)}. `,
      r.problems.length ? h('span', { class: 'bad' }, `${r.problems.length} runs with problems.`) : h('span', { class: 'ok' }, 'No problems.')),
    r.loadWarns.length ? pre(r.loadWarns) : '',
    h('p', {}, 'Scenario parts per tier (min/avg/max): ', Object.entries(r.tierSummary || {}).map(([t, v]) => `${t} ${v.min}/${v.avg}/${v.max} (n ${v.n})`).join('; ')),
    table(['run', 'quizzes', 'avg questions', 'scenarios', 'scenario parts (tier: min/avg/max)', 'subject levels', 'warns', 'errors', 'throws', 'time'],
      keys.map(k => { const x = r.runs[k]; return [
        h('span', { class: r.problems.includes(k) ? 'bad' : null }, k), x.quizzes, x.quizzes ? (x.questions / x.quizzes).toFixed(1) : '', x.scenarios,
        Object.entries(x.tiers).map(([t, v]) => `${t}: ${v.min}/${v.avg}/${v.max}`).join('; '),
        Object.entries(x.subjectLevels).map(([l, n]) => `${l} ${n}`).join(', '),
        x.warnCount || '', x.errorCount || '', x.throws.length || '', fmtMs(x.ms)]; }), [1, 2, 3, 6, 7, 8, 9]),
    h('details', {}, h('summary', {}, 'Messages'), pre(Object.fromEntries(keys.filter(k => r.runs[k].warns.length || r.runs[k].errors.length || r.runs[k].throws.length).map(k => [k, { warns: r.runs[k].warns, errors: r.runs[k].errors, throws: r.runs[k].throws }])))),
  ];
}

function renderCsv(r) {
  const mods = Object.entries(r.modules);
  return [
    h('p', {}, `${mods.length} CSV modules in ${fmtMs(r.ms)}.`),
    r.loadErrors.length ? pre(r.loadErrors) : '',
    table(['module', 'rows', 'short rows', 'skipped', 'orphans', 'answer ∉ choices', 'dup choices', 'dup prompts', 'cells < 10', 'choice count drops'],
      mods.map(([m, x]) => [m, x.rows, x.shortRows.length || '', x.skippedLines.length ? x.skippedLines.length + (x.skippedTruncated ? '+' : '') : '', x.orphanRows.length || '', x.answerNotInChoices.length || '', x.dupChoiceRows.length || '', x.dupPrompts.length || '', x.under10.join(', '), (x.choiceDrops || []).join('; ')]), [1, 2, 3, 4, 5, 6, 7]),
    mods.map(([m, x]) => h('details', {}, h('summary', {}, m), pre(x))),
  ];
}

const RENDER = { fingerprint: renderFingerprint, sweep: renderSweep, audit: renderAudit, roles: renderRoles, csv: renderCsv };

async function main() {
  const params = parseParams(location.search);
  fillForm(params);
  await swCheck();
  window.__done = false;
  if (!params.mode) {
    $('#progress').textContent = 'Pick a mode and press Run.';
    return;
  }
  const bar = h('progress', { max: 1, value: 0 });
  const line = h('div', {}, 'Loading…');
  $('#progress').replaceChildren(bar, line);
  const t0 = performance.now();
  try {
    const result = await runSelftest(params, ({ done, total, label }) => {
      bar.max = total || 1; bar.value = done;
      const s = ((performance.now() - t0) / 1000).toFixed(0);
      line.textContent = `${done} / ${total} · ${s} s · ${label}`;
      window.__progress = { done, total, label, seconds: +s };
    });
    result.params = params;
    result.finishedAt = new Date().toISOString();
    window.__result = result;
    line.textContent = `Done in ${fmtMs(Math.round(performance.now() - t0))}.`;
    $('#out').replaceChildren(download(result), ...RENDER[params.mode](result).flat());
  } catch (e) {
    window.__result = { mode: params.mode, fatal: String(e?.stack || e?.message || e) };
    line.textContent = 'Failed.';
    $('#out').replaceChildren(h('p', { class: 'bad' }, 'Self-test failed: '), pre(String(e?.stack || e)));
  } finally {
    window.__done = true;
  }
}

main();
