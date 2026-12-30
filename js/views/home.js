import { loadDomains, loadModulesOf, loadOfficialPresets, normalizeMixConfig, mixShares, loadArchived, titleLookup, loadRoles, loadRoleIndustries, parseRoleKey, normalizeRoleLevel } from '../lib/engine.js';
import { dueSkills, getStatsForModules, getCookie, loadMixDraft, getPresets, getAttempts, getCellStats, getMistakes, isGuided, MIX_MODULE, ROLE_MODULE } from '../lib/storage.js';
import * as pwa from '../lib/pwa.js';
import { gameOn, gameContext, summary, seenForNotice, progressCardHtml } from './game.js';
import { esc, icon, icons, cap, fmtDate, errorBox, hashPart, domClass, domVars, domStyle, tag, fmtScore, difficultyLabel, difficultyHtml, subtopicLabel } from './ui.js';

const RECENT_COUNT = 4;
const INSTALL_DISMISS_KEY = 'studyblock:installCardDismissed';

function installDismissed() {
  try { return localStorage.getItem(INSTALL_DISMISS_KEY) === '1'; } catch { return false; }
}

// Dismissible "Install StudyBlock" card: only when the browser offers a prompt (or on iOS,
// the Add to Home Screen hint); hidden once installed or dismissed.
function setupInstallCard(card, ctx) {
  if (!card) return;
  const draw = () => {
    const prompt = pwa.canInstall();
    const ios = !prompt && pwa.showIOSHint();
    if (pwa.isInstalled() || installDismissed() || (!prompt && !ios)) {
      card.hidden = true;
      card.innerHTML = '';
      return;
    }
    const body = prompt
      ? '<p class="muted">Open it from your home screen or app list, in its own window, even offline.</p>'
      : `<p>Tap ${icon('share')} <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>`;
    card.innerHTML = `<h2>${icon('download')} Install StudyBlock</h2>
      ${body}
      <div class="btn-row">
        ${prompt ? `<button type="button" class="btn btn-primary" data-install="go">${icon('monitor-down')} Install</button>` : ''}
        <button type="button" class="btn" data-install="dismiss">Not now</button>
      </div>`;
    card.hidden = false;
    icons();
  };
  card.addEventListener('click', async e => {
    const b = e.target.closest('[data-install]');
    if (!b) return;
    if (b.dataset.install === 'dismiss') {
      try { localStorage.setItem(INSTALL_DISMISS_KEY, '1'); } catch { /* ignore */ }
    } else {
      await pwa.promptInstall();
    }
    if (ctx.alive()) draw();
  });
  const off = pwa.onInstallChange(draw);
  if (typeof ctx.onCleanup === 'function') ctx.onCleanup(off);
  draw();
}

export async function render(root, params, ctx) {
  let domains;
  try {
    const list = await loadDomains();
    domains = await Promise.all(list.map(async d => ({ ...d, loaded: await loadModulesOf(d) })));
  } catch (e) {
    console.error(e);
    if (ctx.alive()) root.innerHTML = errorBox('Could not load modules', 'modules/index.json is missing or invalid. Make sure the app is served over HTTP.');
    return;
  }
  let official = [];
  try { official = await loadOfficialPresets(); } catch (e) { console.warn(e); }
  // Titles of archived modules, for old attempts in "Recent" (archived modules are never loaded).
  let archived = new Map();
  try { archived = await loadArchived(); } catch (e) { console.warn(e); }
  // Roles: the Home card and titles of role attempts in "Recent".
  let roles = [];
  try { roles = await loadRoles(); } catch (e) { console.warn(e); }
  let industries = [];
  try { industries = await loadRoleIndustries(); } catch (e) { console.warn(e); }
  // Game elements (XP, level, streak, next badge); the badge context is cached per page load.
  const game = gameOn() ? await gameContext() : null;
  if (!ctx.alive()) return;
  const draft = loadMixDraft();
  const quick = [...official, ...getPresets()];
  const attempts = getAttempts(); // newest first

  const modules = domains.flatMap(d => d.loaded);
  const modById = new Map(modules.map(m => [m.id, m]));
  const domainOfModule = new Map(domains.flatMap(d => d.modules.map(mid => [mid, d])));
  const modTitle = titleLookup(modules, archived);
  const subTitle = (mid, sid) => subtopicLabel(sid, modById.get(mid)?.subtopics.find(s => s.id === sid)?.title
    ?? (Array.isArray(modById.get(mid)?.retiredSubtopics) ? modById.get(mid).retiredSubtopics.find(s => s?.id === sid)?.title : undefined));

  // ---- continue card ----
  const lastId = getCookie('lastModule');
  const last = modById.get(lastId);
  let continueCard = '';
  if (last) {
    const d = domainOfModule.get(last.id);
    const a = attempts.find(x => x.module === last.id && !isGuided(x)); // guided runs have no score
    const title = a ? `${modTitle(last.id)} · ${subTitle(last.id, a.subtopic)}` : modTitle(last.id);
    const meta = a ? `${difficultyLabel(a.difficulty)} · last score ${fmtScore(a.score)} / ${a.total}` : (last.description || 'Not started yet');
    continueCard = `<a class="continue-card" href="#/m/${hashPart(last.id)}">
      <span class="continue-body">
        <span class="continue-label"><span>Continue where you left off</span>${d ? tag(d.title, domClass(d.id)) : ''}</span>
        <span class="continue-text">
          <span class="continue-title">${esc(title)}</span>
          <span class="continue-meta">${esc(meta)}</span>
        </span>
      </span>
      <span class="continue-go">${icon('play')}<span class="continue-go-label">Resume</span></span>
    </a>`;
  }

  // ---- domain cards ----
  const totalModules = domains.reduce((n, d) => n + d.loaded.length, 0);
  const cards = domains.map(d => {
    const n = d.loaded.length;
    const dc = domClass(d.id);
    if (!n) {
      return `<a class="domain-card is-soon ${dc}"${domStyle(d)} href="#/d/${hashPart(d.id)}">
        <span class="icon-tile">${icon(d.icon)}</span>
        <span class="domain-card-text">
          <span class="domain-card-title">${esc(d.title)}</span>
          <span class="domain-card-sub">${esc(d.description || 'Coming soon')}</span>
        </span>
        <span class="domain-card-stats">
          <span class="meter" aria-hidden="true"><span style="width:0%"></span></span>
          <span class="meter-meta"><span>Coming soon</span><strong>—</strong></span>
        </span>
      </a>`;
    }
    const s = getStatsForModules(d.loaded.map(m => m.id));
    const pct = s.overall ?? 0;
    return `<a class="domain-card ${dc}"${domStyle(d)} href="#/d/${hashPart(d.id)}">
      <span class="icon-tile">${icon(d.icon)}</span>
      <span class="domain-card-text">
        <span class="domain-card-title">${esc(d.title)}</span>
        <span class="domain-card-sub marquee" data-marquee><span class="marquee-track"><span class="marquee-copy">${esc(shuffled(d.loaded.map(m => m.title ?? m.id)).join(', '))}<span class="marquee-sep" aria-hidden="true">•</span></span><span class="marquee-copy marquee-dup" aria-hidden="true"></span></span></span>
      </span>
      <span class="domain-card-stats">
        <span class="meter" role="img" aria-label="${esc(`${d.title}: ${s.overall === null ? 'not started' : `${pct}% correct overall`}`)}"><span style="width:${pct}%"></span></span>
        <span class="meter-meta"><span>${s.attempts ? `${s.attempts} quiz${s.attempts === 1 ? '' : 'zes'}` : 'Not started'}</span>
          <strong title="Correct answers across all attempts">${s.overall === null ? '—' : `${pct}%`}</strong></span>
      </span>
    </a>`;
  }).join('');

  // ---- mixed quiz banner (share bar of the current draft, or the default mix) ----
  const available = domains.map(d => {
    const loaded = d.loaded.filter(m => m.subtopics.length);
    return { ...d, modules: loaded.map(m => m.id), loaded };
  });
  const anyModules = available.some(d => d.modules.length);
  let banner = '';
  if (anyModules) {
    const cfg = normalizeMixConfig(draft?.config ?? null, available);
    const byDomain = new Map();
    for (const r of mixShares(cfg, available)) byDomain.set(r.domain, (byDomain.get(r.domain) || 0) + r.share);
    const domById = new Map(available.map(d => [d.id, d]));
    const parts = [...byDomain.entries()].map(([id, s]) => ({ id, d: domById.get(id), title: domById.get(id)?.title ?? id, pct: Math.round(s * 100), s }));
    const label = parts.length ? `${draft ? 'Last mix' : 'Default mix'}: ${parts.map(p => `${p.title} ${p.pct}%`).join(', ')}` : 'Empty mix';
    banner = `<section class="mix-banner" aria-labelledby="mix-h">
      <div class="mix-banner-text">
        <h2 id="mix-h">Mixed quiz</h2>
        <p class="mix-banner-desc">Choose domains and subdomains, weight how often each appears, and get one shuffled quiz.</p>
        <div class="share-bar" role="img" aria-label="${esc(label)}">${parts.map(p =>
          `<span class="share-seg ${domClass(p.id)}" style="${domVars(p.d)}flex-grow:${p.s.toFixed(4)}"></span>`).join('')}</div>
        <ul class="legend" aria-hidden="true">${parts.map(p =>
          `<li class="${domClass(p.id)}"${domStyle(p.d)}><span class="swatch"></span>${esc(p.title)} ${p.pct}%</li>`).join('')}</ul>
      </div>
      <div class="mix-banner-actions">
        ${draft ? `<a class="btn btn-on-dark" href="#/mix/play">${icon('play')} Start last mix</a>` : ''}
        <a class="btn ${draft ? 'btn-outline-dark' : 'btn-on-dark'}" href="#/mix">${draft ? 'Edit mix' : `${icon('sliders-horizontal')} Build a mix`}</a>
      </div>
      <div class="chip-scroll">
        ${draft ? `<a class="chip chip-main is-primary" href="#/mix/play">${icon('play')}<span>Last mix</span></a>` : ''}
        ${quick.map(p => `<a class="chip chip-main ${p.official ? 'is-official' : ''}" href="#/mix/play?preset=${hashPart(p.id)}"
            title="${esc(p.description || p.name)}">${icon(p.official ? 'badge-check' : 'bookmark')}<span>${esc(p.name)}</span></a>`).join('')}
        <a class="chip chip-main mobile-only" href="#/mix">${icon('sliders-horizontal')}<span>${draft ? 'Edit mix' : 'Build a mix'}</span></a>
      </div>
    </section>`;
  }

  // ---- recent attempts ----
  const recent = attempts.slice(0, RECENT_COUNT).map(a => {
    const isMix = a.module === MIX_MODULE;
    let chip, title;
    if (a.module === ROLE_MODULE) {
      const k = parseRoleKey(a.subtopic);
      const r = k && roles.find(x => x.id === k.roleId);
      const sr = r && k.subroleId ? r.subroles.find(x => x.id === k.subroleId) : null;
      chip = `<span class="tag tag-role">${icon((sr && sr.icon) || r?.icon || 'briefcase-business')}<span>Role</span></span>`;
      title = `${r ? (sr ? sr.title : r.title) : a.subtopic} · ${difficultyLabel(normalizeRoleLevel(a.difficulty) ?? a.difficulty)}`;
    } else if (isMix) {
      const ds = new Set(a.questions.map(q => domainOfModule.get(q.module)?.id).filter(Boolean));
      chip = tag('Mix', 'tag-mix');
      title = `Mixed quiz · ${ds.size} domain${ds.size === 1 ? '' : 's'} · ${a.difficulty === 'any' ? 'Any' : difficultyLabel(a.difficulty)}`;
    } else {
      const d = domainOfModule.get(a.module);
      chip = tag(d ? d.title : archived.has(a.module) ? 'Archived' : 'Other', domClass(d?.id));
      title = `${modTitle(a.module)} · ${subTitle(a.module, a.subtopic)} · ${difficultyLabel(a.difficulty)}`;
    }
    // Guided runs show a "Guided" tag instead of a score (they are never scored).
    return `<li>${chip}<span class="recent-title">${esc(title)}</span>
      <span class="recent-when">${esc(fmtDate(a.ts))}</span>
      ${isGuided(a)
        ? `<span class="recent-score tag tag-guided">${icon('compass')}<span>Guided</span></span>`
        : `<span class="recent-score">${fmtScore(a.score)} / ${a.total}</span>`}</li>`;
  }).join('');

  let gameCard = '';
  if (game && attempts.length) {
    const sum = summary(attempts, game);
    gameCard = progressCardHtml(sum, sum.newlyEarned(seenForNotice(sum.badges)));
  }

  // ---- weak spots: the 3 lowest-average cells with 2+ attempts (known, active modules only) ----
  const weak = Object.entries(getCellStats()).map(([key, c]) => {
    const [mid, sid, did] = key.split('/');
    const st = modById.get(mid)?.subtopics.find(x => x.id === sid);
    return { mid, sid, did, c, st };
  }).filter(w => w.st && w.sid !== 'all' && w.did !== 'all' && w.c.attempts >= 2 && w.c.avgPct != null
    && (w.st.difficulties || []).includes(w.did))
    .sort((a, b) => a.c.avgPct - b.c.avgPct || b.c.lastTs - a.c.lastTs).slice(0, 3);
  const weakCard = weak.length ? `<section class="card weak-card" aria-labelledby="weak-h">
      <h2 id="weak-h">${icon('target')} Weak spots</h2>
      <ul class="weak-list">${weak.map(w => `<li>
        <span class="weak-text"><span class="weak-title">${esc(modTitle(w.mid))} › ${esc(subTitle(w.mid, w.sid))}</span>
          <span class="weak-meta">${difficultyHtml(w.did)} · <strong>${w.c.avgPct}%</strong> average over ${w.c.attempts} quizzes</span></span>
        <a class="btn btn-small" href="#/q/${hashPart(w.mid)}/${hashPart(w.sid)}/${hashPart(w.did)}" aria-label="${esc(`Practise ${modTitle(w.mid)}, ${subTitle(w.mid, w.sid)}, ${difficultyLabel(w.did)}`)}">${icon('play')} Practise</a>
      </li>`).join('')}</ul>
    </section>` : '';
  // A known module whose subtopic or level is gone (e.g. World History's old eras) can't be rebuilt.
  const mistakeN = getMistakes({ limit: Infinity, keep: (m, s, d) => { const mo = modById.get(m); if (!mo) return true;
    const st = mo.subtopics.find(x => x.id === s); return !!st && (st.difficulties || ['medium']).includes(d); } }).length;
  const due = dueSkills(attempts).filter(x => modById.has(x.module) || x.module.startsWith('role-'));
  const mistakeCard = mistakeN ? `<a class="tool-card" href="#/mistakes">
      <span class="icon-tile">${icon('rotate-ccw')}</span>
      <span class="tool-card-text">
        <span class="tool-card-title">Practise mistakes (${mistakeN > 50 ? '50+' : mistakeN})</span>
        <span class="tool-card-sub">A short quiz from questions you got wrong</span>
      </span>
      <span class="tool-card-go" aria-hidden="true">${icon('chevron-right')}</span>
    </a>` : '';

  root.innerHTML = `<div class="stack">
    <section class="hero">
      <div class="hero-text">
        <h1 class="eyebrow">Practice</h1>
        <p class="hero-title">Pick a domain, or mix them all.</p>
        <p class="hero-sub">Every question is generated fresh and checked before you see it. Progress stays in this browser.</p>
      </div>
      ${continueCard}
    </section>
    ${gameCard}
    ${due.length ? `<a class="tool-card" href="#/mistakes?daily=1">
      <span class="icon-tile">${icon('calendar-check')}</span>
      <span class="tool-card-text"><span class="tool-card-title">Daily review · ${Math.min(due.length, 10)} due</span>
      <span class="tool-card-sub">Fresh examples from skills you missed or last practised 1, 3, 7, 14 or 30 days ago</span></span>
      ${icon('chevron-right')}</a>` : ''}
    ${mistakeCard}
    ${weakCard}
    <section class="card" id="home-install" aria-label="Install app" hidden></section>
    <section aria-labelledby="domains-h">
      <div class="section-head">
        <h2 id="domains-h" class="section-title">Domains</h2>
        <span class="section-meta">${domains.length} domain${domains.length === 1 ? '' : 's'} · ${totalModules} subdomain${totalModules === 1 ? '' : 's'}</span>
      </div>
      ${domains.length ? `<div class="domain-grid">${cards}</div>` : '<div class="card"><p class="muted">No modules installed yet.</p></div>'}
    </section>
    ${banner}
    <a class="tool-card" href="#/domains">
      <span class="icon-tile">${icon('library')}</span>
      <span class="tool-card-text">
        <span class="tool-card-title">All domains</span>
        <span class="tool-card-sub">Every domain with its groups and subjects on one page</span>
      </span>
      <span class="tool-card-go" aria-hidden="true">${icon('chevron-right')}</span>
    </a>
    ${roles.length ? `<a class="tool-card" href="#/roles">
      <span class="icon-tile">${icon('briefcase-business')}</span>
      <span class="tool-card-text">
        <span class="tool-card-title">Roles</span>
        <span class="tool-card-sub">${industries.length ? `${roles.length} careers in ${industries.length} industries: ${esc(industries.map(g => g.title).join(', '))}` : `Career mixes: ${esc(roles.map(r => r.title).join(', '))}`}</span>
      </span>
      <span class="tool-card-go" aria-hidden="true">${icon('chevron-right')}</span>
    </a>` : ''}
    <a class="tool-card" href="#/calc">
      <span class="icon-tile">${icon('calculator')}</span>
      <span class="tool-card-text">
        <span class="tool-card-title">Calculator</span>
        <span class="tool-card-sub">Named values and a graph plotter, outside quizzes</span>
      </span>
      <span class="tool-card-go" aria-hidden="true">${icon('chevron-right')}</span>
    </a>
    ${recent ? `<section aria-labelledby="recent-h">
      <div class="section-head">
        <h2 id="recent-h" class="section-title">Recent</h2>
        <a class="section-link" href="#/results">All history</a>
      </div>
      <ol class="recent">${recent}</ol>
    </section>` : ''}
  </div>`;
  setupInstallCard(root.querySelector('#home-install'), ctx);
  setupMarquees(root, ctx);
}

// Display-only random order (a fresh shuffle on every render).
function shuffled(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// One-line subject lists: scroll as a seamless loop only when the text overflows its box.
// The second copy is an aria-hidden duplicate, so screen readers read the list once.
const MARQUEE_PX_PER_S = 35;
function setupMarquees(root, ctx) {
  const boxes = [...root.querySelectorAll('[data-marquee]')];
  if (!boxes.length) return;
  const reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const update = box => {
    const track = box.firstElementChild;
    const copy = track.firstElementChild;
    const dup = track.lastElementChild;
    box.classList.remove('is-scrolling');
    dup.textContent = '';
    if (!box.clientWidth || reduce?.matches) return; // hidden (phones) or reduced motion: static, ellipsis
    if (track.scrollWidth <= box.clientWidth + 1) return; // fits: sits still
    dup.innerHTML = copy.innerHTML; // identical copy (text + separator), hidden from assistive tech
    box.classList.add('is-scrolling');
    const shift = copy.getBoundingClientRect().width;
    box.style.setProperty('--marquee-shift', `${shift}px`);
    box.style.setProperty('--marquee-dur', `${Math.max(8, shift / MARQUEE_PX_PER_S).toFixed(1)}s`);
  };
  const run = () => boxes.forEach(update);
  let ro = null;
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => run());
    boxes.forEach(b => ro.observe(b));
  }
  reduce?.addEventListener?.('change', run);
  if (document.fonts?.ready) document.fonts.ready.then(() => { if (ctx.alive()) run(); });
  requestAnimationFrame(run);
  if (typeof ctx.onCleanup === 'function') ctx.onCleanup(() => { ro?.disconnect(); reduce?.removeEventListener?.('change', run); });
}
