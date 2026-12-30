import { loadModule, loadIntro, domainOf, ALL, isLangModule, DIFFICULTY_ORDER } from '../lib/engine.js';
import { crumbsHtml } from './quiz.js';
import { getModuleCellStats, getStatsForModules, subjectReadiness, getMistakes, getCookie, setCookie } from '../lib/storage.js';
import { renderMarkdown } from '../lib/markdown.js';
import { codeLangsHtml, bindCodeLangs } from './codelangs.js';
import { esc, icon, cap, fmtPct, scoreClass, errorBox, hashPart, domClass, domStyle, difficultyLabel, difficultyHtml } from './ui.js';
import { getQuizMode, setQuizMode, GUIDED, PRACTICE } from './guided.js';

const ORDER = DIFFICULTY_ORDER;
const COUNT_KEY = 'studyblock:moduleCount';
const COUNT_MIN = 5, COUNT_MAX = 50;

const clampCount = (n, dflt) => {
  n = Math.round(Number(n));
  return Number.isFinite(n) ? Math.min(COUNT_MAX, Math.max(COUNT_MIN, n)) : dflt;
};
function readCount(id, dflt) {
  try { const m = JSON.parse(sessionStorage.getItem(COUNT_KEY) || '{}'); return id in m ? clampCount(m[id], dflt) : dflt; } catch { return dflt; }
}
function writeCount(id, n) {
  try {
    const m = JSON.parse(sessionStorage.getItem(COUNT_KEY) || '{}');
    m[id] = n;
    sessionStorage.setItem(COUNT_KEY, JSON.stringify(m));
  } catch { /* ignore */ }
}

function difficultyColumns(subtopics) {
  const all = [];
  for (const s of subtopics) for (const d of s.difficulties || []) if (!all.includes(d)) all.push(d);
  return all.sort((a, b) => {
    const ia = ORDER.indexOf(a), ib = ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}

export async function render(root, { moduleId }, ctx) {
  let mod;
  try {
    mod = await loadModule(moduleId);
  } catch (e) {
    console.error(e);
    if (ctx.alive()) root.innerHTML = errorBox('Module not found', 'That module does not exist or failed to load.');
    return;
  }
  setCookie('lastModule', mod.id);
  const intro = await loadIntro(mod.id);
  const domain = await domainOf(mod.id).catch(() => null);
  if (!ctx.alive()) return;
  const stats = getModuleCellStats(mod.id);
  const readiness = subjectReadiness(mod.id);
  const diffCols = difficultyColumns(mod.subtopics);
  // Whole-module options: an "All" difficulty column (when there is more than one difficulty) and an
  // "All topics" row (when there is more than one subtopic). "all" is a reserved id (see engine.js).
  const withAllCol = diffCols.length > 1;
  const withAllRow = mod.subtopics.length > 1;
  const cols = withAllCol ? [...diffCols, ALL] : diffCols;
  const cookieDiff = getCookie('lastDifficulty');
  const preferred = cols.includes(cookieDiff) ? cookieDiff : cols[0];
  const colLabel = d => (d === ALL ? 'All' : cap(d));

  // Practice | Guided switch (per tab). Guided cells link to #/g/… and show no best score.
  let mode = getQuizMode();
  const defCount = clampCount(mod.questionsPerQuiz, 10);
  let count = readCount(mod.id, defCount);
  const cellHref = (stId, d, m = mode) => `#/${m === GUIDED ? 'g' : 'q'}/${hashPart(mod.id)}/${hashPart(stId)}/${hashPart(d)}${count !== defCount ? `?n=${count}` : ''}`;
  const sum = getStatsForModules([mod.id]);
  const mistakeCount = getMistakes({ limit: Infinity, module: mod.id, keep: (m, s, d) => {
    const st = mod.subtopics.find(x => x.id === s); return !!st && (st.difficulties || ['medium']).includes(d); } }).length;
  const cellLabel = (stTitle, d, m = mode) => `Start ${m === GUIDED ? 'guided ' : ''}${stTitle}, ${difficultyLabel(d).toLowerCase()}`;

  // Recommend the closest unfinished foundation for a missed skill. Every
  // subject can step down a level, and some declare related starter topics.
  let mastered = 0, available = 0;
  const skills = mod.subtopics.map(st => {
    const levels = ORDER.filter(d => st.difficulties?.includes(d));
    const records = levels.map(d => readiness(st.id, d, levels));
    const completed = records.filter(r => r.ready).length;
    mastered += completed;
    available += levels.length;
    const review = records.findIndex(r => r.needsReview);
    const next = review >= 0 ? review : records.findIndex(r => !r.ready);
    let target = st, level = levels[next], action = 'Practise';
    if (review >= 0) {
      action = 'Guided review';
      const prior = mod.subtopics.find(x => x.id === st.prerequisite);
      const starter = ORDER.find(d => prior?.difficulties?.includes(d));
      if (review > 0 && !records[review - 1].ready) {
        level = levels[review - 1];
        action = 'Build up from';
      } else if (starter && !readiness(prior.id, starter, prior.difficulties).ready) {
        target = prior;
        level = starter;
        action = 'Review first';
      }
    }
    const last = records[next]?.lastPcts[0];
    const destination = review >= 0 ? GUIDED : PRACTICE;
    return `<li><div><strong>${esc(st.title ?? st.id)}</strong>
      <div class="small muted">${completed} of ${levels.length} levels mastered${last == null ? '' : ' · Latest ' + esc(difficultyLabel(levels[next])) + ' ' + last + '%'}</div>
      <progress value="${completed}" max="${levels.length}" aria-label="${esc(st.title ?? st.id)} levels mastered"></progress></div>
      ${level ? `<a class="btn btn-small" href="${cellHref(target.id, level, destination)}" data-skill="${esc(target.id)}" data-level="${esc(level)}" data-mode="${destination}"
        aria-label="${esc(action + ' ' + (target.title || target.id) + ', ' + difficultyLabel(level) + (target === st ? '' : ' for ' + st.title))}">${action} ${target === st ? '' : esc(target.title) + ' · '}${esc(difficultyLabel(level))}</a>` : '<strong>Mastered</strong>'}</li>`;
  }).join('');

  const cell = (stId, stTitle, d, levels) => {
    const s = stats[`${stId}|${d}`];
    const best = s ? s.best : null;
    let ready = '';
    if (stId !== ALL && d !== ALL) {
      const r = readiness(stId, d, levels);
      if (r.ready && r.nextLevel) ready = `<div class="cell-ready practice-only" title="Your last ${r.runs >= 2 ? 'runs were' : 'run was'} all 80% or better">${icon('trending-up')}<span>Ready for ${esc(difficultyLabel(r.nextLevel))}</span></div>`;
    }
    return `<td class="${d === preferred ? 'preferred' : ''} ${d === ALL ? 'all-col' : ''}">
        <a class="btn btn-small ${d === preferred ? 'btn-primary' : ''}" href="${cellHref(stId, d)}" data-diff="${esc(d)}"
           data-st="${esc(stId)}" data-st-title="${esc(stTitle)}"
           aria-label="${esc(cellLabel(stTitle, d))}">${icon('play')} Start</a>
        <div class="cell-score score ${scoreClass(best)} practice-only" title="${s ? `${s.attempts} attempt(s)` : 'Not attempted'}">Best ${fmtPct(best)}</div>
        ${ready}
        <div class="cell-score cell-guided guided-only">Guided</div>
      </td>`;
  };

  const rows = mod.subtopics.map(st => {
    const title = String(st.title ?? st.id);
    const cells = cols.map(d => {
      if (d !== ALL && !(st.difficulties || []).includes(d)) return '<td class="na">–</td>';
      return cell(st.id, title, d, st.difficulties);
    }).join('');
    return `<tr><th scope="row">${esc(title)}</th>${cells}</tr>`;
  }).join('') + (withAllRow
    ? `<tr class="all-row"><th scope="row">${icon('layers')}All topics</th>${cols.map(d => cell(ALL, 'all topics', d, [])).join('')}</tr>`
    : '');

  root.innerHTML = `
    ${crumbsHtml([
      { href: '#/', label: 'Home' },
      ...(domain ? [{ href: `#/d/${hashPart(domain.id)}`, label: domain.title }] : []),
      { label: String(mod.title ?? mod.id) },
    ])}
    <section class="page-head">
      <div class="page-head-row ${domClass(domain?.id)}"${domStyle(domain)}>
        <span class="icon-tile">${icon(mod.icon)}</span>
        <div>
          ${domain ? `<p class="eyebrow">${esc(domain.title)}</p>` : ''}
          <h1>${esc(mod.title ?? mod.id)}</h1>
        </div>
      </div>
      ${mod.description ? `<p>${esc(mod.description)}</p>` : ''}
    </section>
    ${intro ? `<article class="card prose">${renderMarkdown(intro)}</article>` : ''}
    <section class="card module-stats" aria-labelledby="mstats-h">
      <h2 id="mstats-h">Your stats</h2>
      ${sum.attempts ? `<dl class="stat-row">
        <div><dt>Attempts</dt><dd>${sum.attempts}</dd></div>
        <div><dt>Average</dt><dd>${fmtPct(sum.overall)}</dd></div>
        <div><dt>Best</dt><dd>${fmtPct(sum.best)}</dd></div>
      </dl>` : '<p class="muted">No scored attempts yet. Start one below.</p>'}
      ${available ? `<details class="skill-progress"><summary>Skill mastery · ${mastered} of ${available} levels</summary>
        <p class="muted small">Score at least 80% on your last two scored quizzes for the same topic and level. Guided practice, mixes, role tests and all-topic runs do not count toward mastery.</p>
        <ul>${skills}</ul></details>` : ''}
      ${mistakeCount ? `<a class="btn btn-small" href="#/mistakes?module=${encodeURIComponent(mod.id)}">${icon('rotate-ccw')} Practise mistakes in this subject (${mistakeCount})</a>` : ''}
    </section>
    <section class="card practice ${mode === GUIDED ? 'is-guided' : ''}" id="practice-card">
      <div class="section-head">
        <h2 id="practice-title">${mode === GUIDED ? 'Guided practice' : 'Practice'}</h2>
        <label class="inline-field">Difficulty
          <select id="diff-select">${cols.map(d => `<option value="${esc(d)}" ${d === preferred ? 'selected' : ''}>${esc(difficultyLabel(d))}</option>`).join('')}</select>
        </label>
      </div>
      <div class="mode-switch">
        <div class="segmented seg-mode" role="radiogroup" aria-label="Quiz mode">
          <label class="seg"><input type="radio" name="quiz-mode" value="${PRACTICE}" ${mode === GUIDED ? '' : 'checked'}><span>${icon('target')}Practice</span></label>
          <label class="seg"><input type="radio" name="quiz-mode" value="${GUIDED}" ${mode === GUIDED ? 'checked' : ''}><span>${icon('compass')}Guided</span></label>
        </div>
        <p class="muted small">Practice shares one clock across the test. Allow 2 minutes per question, up to 5 for complex tasks. Only checked answers count. Guided is untimed.</p>
        <p class="muted small mode-note guided-only">${icon('lightbulb')}Guided: hints, unlimited tries, not scored (saved in History).</p>
      </div>
      <div class="field-row module-count">
        <label class="field-label" for="module-count">Questions</label>
        <span class="stepper count-stepper" role="group" aria-label="Question count">
          <button type="button" class="step" data-count-step="-1" aria-label="Fewer questions">−</button>
          <input type="number" id="module-count" class="count-input" min="${COUNT_MIN}" max="${COUNT_MAX}" step="1"
            inputmode="numeric" enterkeyhint="go" value="${count}">
          <button type="button" class="step" data-count-step="1" aria-label="More questions">+</button>
        </span>
      </div>
      ${isLangModule(mod) ? codeLangsHtml({ ids: mod.languages, ctx: 'module', id: 'code-langs', label: 'Code languages',
        hint: 'Each question shows its code in one of the languages that are on. Shared with Settings and role pages.' }) : ''}
      ${mod.subtopics.length ? `<div class="table-wrap"><table class="matrix">
        <thead><tr><th scope="col">Subtopic</th>${cols.map(d => `<th scope="col" data-col="${esc(d)}" ${d === ALL ? 'class="all-col" title="All difficulties"' : ''}>${difficultyHtml(d, colLabel(d))}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody>
      </table></div>` : '<p class="muted">This module has no subtopics.</p>'}
    </section>
  `;

  const select = root.querySelector('#diff-select');
  const highlight = d => {
    root.querySelectorAll('.matrix td').forEach(td => td.classList.remove('preferred'));
    root.querySelectorAll('.matrix a[data-diff]').forEach(a => {
      const on = a.dataset.diff === d;
      a.classList.toggle('btn-primary', on);
      if (on) a.closest('td').classList.add('preferred');
    });
  };
  select?.addEventListener('change', () => {
    setCookie('lastDifficulty', select.value);
    highlight(select.value);
  });
  root.querySelectorAll('.matrix a[data-diff]').forEach(a =>
    a.addEventListener('click', () => setCookie('lastDifficulty', a.dataset.diff)));
  // The next quiz started from this page uses the languages that are on (one shared preference).
  bindCodeLangs(root);

  // Question count: updates the grid links in place; only differs-from-default is put in the URL.
  const refreshLinks = () => root.querySelectorAll('.matrix a[data-diff]').forEach(a => { a.href = cellHref(a.dataset.st, a.dataset.diff); });
  const countInput = root.querySelector('#module-count');
  const setCount = v => {
    count = clampCount(v, count);
    if (countInput) countInput.value = count;
    writeCount(mod.id, count);
    root.querySelectorAll('[data-skill]').forEach(a => {
      a.href = cellHref(a.dataset.skill, a.dataset.level, a.dataset.mode);
    });
    refreshLinks();
  };
  countInput?.addEventListener('change', () => setCount(countInput.value));
  root.querySelectorAll('[data-count-step]').forEach(b =>
    b.addEventListener('click', () => setCount(count + Number(b.dataset.countStep))));

  // Practice | Guided: swap the cell links in place (no re-render, so the select/highlight stay).
  const card = root.querySelector('#practice-card');
  root.querySelectorAll('input[name="quiz-mode"]').forEach(r => r.addEventListener('change', () => {
    if (!r.checked) return;
    mode = r.value === GUIDED ? GUIDED : PRACTICE;
    setQuizMode(mode);
    card?.classList.toggle('is-guided', mode === GUIDED);
    const h = root.querySelector('#practice-title');
    if (h) h.textContent = mode === GUIDED ? 'Guided practice' : 'Practice';
    root.querySelectorAll('.matrix a[data-diff]').forEach(a => {
      a.href = cellHref(a.dataset.st, a.dataset.diff);
      a.setAttribute('aria-label', cellLabel(a.dataset.stTitle, a.dataset.diff));
    });
  }));
}
