// #/mistakes: practise questions you got wrong or only partly right.
//   #/mistakes                 the latest 10 mistakes (storage.getMistakes: newest answer per question)
//   #/mistakes?module=<id>     only that subject's mistakes
//   #/mistakes?attempt=<id>    only the missed questions (credit < 1) of one stored attempt
// Questions are regenerated from their seeds (engine.buildReviewQuiz) and the run is saved as a
// practice mix attempt: module "mix", subtopic "mistakes", difficulty "any", each question with
// its own origin. A question answered right here stops being a mistake, because getMistakes keeps
// only the newest answer to each question.

import { loadArchived, buildReviewQuiz, loadModule, loadRoleOnlyModule, isValidId } from '../lib/engine.js';
import {
  dueSkills, getMistakes, getAttempts, creditOf, weightOf, isComposite, isGuided, isRoleOnlyModuleId,
  MIX_MODULE, ROLE_MODULE, ALL_ID,
} from '../lib/storage.js';
import { isLang } from '../lib/languages.js';
import { esc, icon, icons, errorBox, fmtDate, hashPart } from './ui.js';
import { runQuiz, storedQuestion, crumbsHtml } from './quiz.js';

export const MISTAKES_SUBTOPIC = 'mistakes';
export const MISTAKES_LIMIT = 10;
const isStr = v => typeof v === 'string' && v.length > 0;

// getMistakes-shaped entries for one attempt's questions with credit < 1 (guided runs: none).
export function attemptMistakes(a) {
  if (!a || isGuided(a) || !Array.isArray(a.questions)) return [];
  const composite = isComposite(a);
  const out = [];
  for (const q of a.questions) {
    if (!q || typeof q !== 'object' || creditOf(q) >= 1) continue;
    const mod = isStr(q.module) ? q.module : composite ? null : a.module;
    const sub = isStr(q.subtopic) ? q.subtopic : composite ? null : a.subtopic;
    const diff = isStr(q.difficulty) ? q.difficulty : composite ? null : a.difficulty;
    if (!isValidId(mod) || !sub || !diff || sub === ALL_ID || diff === ALL_ID) continue;
    if (mod === MIX_MODULE || mod === ROLE_MODULE || !Number.isFinite(q.seed)) continue;
    out.push({
      attemptId: a.id, ts: a.ts, module: mod, subtopic: sub, difficulty: diff, seed: q.seed, credit: creditOf(q),
      saved: { prompt: q.prompt, visual: q.visual },
      ...(isLang(q.lang) ? { lang: q.lang } : {}),
      ...(weightOf(q) > 1 ? { weight: weightOf(q) } : {}),
      ...(a.module === ROLE_MODULE && isStr(a.subtopic) ? { role: a.subtopic } : {}),
      ...(isRoleOnlyModuleId(mod) ? { roleOnly: true } : {}),
    });
  }
  return out;
}

function emptyHtml(crumbs, title, text) {
  return `<div class="page-narrow">${crumbs}
    <section class="card mistakes-empty" aria-labelledby="mistakes-h">
      <h1 id="mistakes-h" tabindex="-1">${esc(title)}</h1>
      <p class="mistakes-empty-msg">${icon('circle-check')}<span>${esc(text)}</span></p>
      <div class="btn-row">
        <a class="btn btn-primary" href="#/">${icon('house')} Home</a>
        <a class="btn" href="#/mix">${icon('shuffle')} Mix</a>
      </div>
    </section></div>`;
}

export async function render(root, params, ctx) {
  const moduleId = params.module && isValidId(params.module) ? params.module : null;
  const attemptId = typeof params.attempt === 'string' && params.attempt ? params.attempt : null;

  // Where the run's items come from; re-read on Retry, so answered-right questions drop out.
  let label = 'Practise mistakes';
  let backHref = '#/results';
  let backLabel = 'History';
  let backIcon = 'history';
  let itemsOf;
  if (attemptId) {
    const a = getAttempts().find(x => x.id === attemptId);
    if (!a) {
      root.innerHTML = errorBox('Attempt not found', 'That quiz is not in your history any more.');
      icons();
      return;
    }
    label = `Practise mistakes · ${fmtDate(a.ts)}`;
    itemsOf = () => {
      const fresh = getAttempts().find(x => x.id === attemptId);
      return fresh ? attemptMistakes(fresh) : [];
    };
  } else if (moduleId) {
    let title = moduleId;
    try { title = String((await loadModule(moduleId).catch(() => loadRoleOnlyModule(moduleId))).title ?? moduleId); } catch { /* archived or gone: keep the id */ }
    if (!ctx.alive()) return;
    label = `Practise mistakes · ${title}`;
    backHref = `#/m/${hashPart(moduleId)}`;
    backLabel = 'Subject';
    backIcon = 'layout-grid';
    itemsOf = () => getMistakes({ limit: MISTAKES_LIMIT, module: moduleId });
  } else {
    itemsOf = () => getMistakes({ limit: MISTAKES_LIMIT });
  }

  if (params.daily) {
    const archived = await loadArchived();
    if (!ctx.alive()) return;
    itemsOf = () => dueSkills(getAttempts()).filter(x => !archived.has(x.module)).slice(0, 10);
    label = 'Daily review';
    backHref = '#/';
    backLabel = 'Home';
    backIcon = 'house';
  } else if (params.fresh) label = 'Similar questions';
  const build = () => buildReviewQuiz(itemsOf(), params.fresh || params.daily);
  const crumbs = crumbsHtml([{ href: '#/', label: 'Home' }, { label }]);
  const empty = () => emptyHtml(crumbs, label, params.daily ? 'No reviews due today.' : 'No mistakes to practise. Nice work.');

  root.innerHTML = `<div class="page-narrow quiz-page">${crumbs}<div class="card"><p class="muted">${icon('loader')} Building quiz…</p></div></div>`;
  icons();
  let first = await build();
  if (!ctx.alive()) return;
  if (!first.length) {
    root.innerHTML = empty();
    icons();
    return;
  }

  const emptyError = () => Object.assign(new Error('No mistakes to practise.'), { empty: true });
  await runQuiz(root, ctx, {
    // The first run uses the questions built above; Retry rebuilds from the current mistakes.
    build: async () => {
      const qs = first ?? await build();
      first = null;
      if (!qs.length) throw emptyError();
      return qs;
    },
    title: esc(label),
    crumbs,
    backHref,
    backLabel,
    backIcon,
    showTags: true,
    buildError: e => (e?.empty ? empty() : `${crumbs}<div class="card error-box">${icon('triangle-alert')}<div><h2>Could not build the quiz</h2>
      <p>${esc(e?.message || String(e))}</p>
      <p><a class="btn" href="#/results">${icon('history')} History</a></p></div></div>`),
    toAttempt: results => ({
      module: MIX_MODULE, subtopic: params.daily ? 'daily' : params.fresh ? 'similar' : MISTAKES_SUBTOPIC, difficulty: 'any',
      questions: results.map(r => storedQuestion(r, true)),
    }),
  });
}
