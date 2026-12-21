// #/domains: every domain with its groups and subjects (a sibling of the Roles list).

import { loadDomains, loadModulesOf, loadRoles } from '../lib/engine.js';
import { getStatsForModules } from '../lib/storage.js';
import { esc, icon, icons, fmtPct, scoreClass, errorBox, hashPart, domClass, domStyle } from './ui.js';
import { crumbsHtml } from './quiz.js';
import { groupLoaded } from './domain.js';

const MAX_Q = 60;
const MAX_RESULTS = 20;
const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function readQ() {
  const h = location.hash.replace(/^#/, '');
  const i = h.indexOf('?');
  if (i < 0) return '';
  return (new URLSearchParams(h.slice(i + 1)).get('q') ?? '').slice(0, MAX_Q);
}

function syncUrl(q) {
  const base = '#/domains' + (q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '');
  if (location.hash !== base) history.replaceState(null, '', base);
}

// Search index: one entry per subject, role and subrole, with folded text to match against.
function buildIndex(domains, roles) {
  const out = [];
  for (const d of domains) {
    for (const m of d.loaded) {
      const subs = (m.subtopics ?? []).map(s => s.title ?? s.id);
      out.push({ kind: 'subject', href: `#/m/${hashPart(m.id)}`, title: m.title ?? m.id, sub: d.title, icon: m.icon, domain: fold(d.title), subs: subs.map(t => [t, fold(t)]), own: fold(m.title ?? m.id) });
    }
  }
  for (const r of roles) {
    out.push({ kind: 'role', href: `#/roles/${hashPart(r.id)}`, title: r.title, sub: 'Role', icon: r.icon, own: fold(r.title), subs: [], domain: '' });
    for (const s of r.subroles ?? []) {
      out.push({ kind: 'subrole', href: `#/roles/${hashPart(r.id)}/${hashPart(s.id)}`, title: s.title, sub: r.title, icon: s.icon || r.icon, own: fold(s.title), subs: [], domain: fold(r.title) });
    }
  }
  return out;
}

function search(index, q) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const res = [];
  for (const e of index) {
    const hay = [e.own, e.domain, ...e.subs.map(s => s[1])];
    if (!words.every(w => hay.some(h => h.includes(w)))) continue;
    // Name the subtopic that matched when the title itself does not cover every word.
    let hit = null;
    if (e.kind === 'subject' && !words.every(w => e.own.includes(w))) {
      hit = e.subs.find(s => words.some(w => s[1].includes(w)))?.[0] ?? null;
    }
    res.push({ ...e, hit });
  }
  return res;
}

const resultHtml = e => `<li><a class="chip chip-main search-hit" href="${e.href}">${icon(e.icon || 'book-open')}<span><strong>${esc(e.title)}</strong>
  <span class="muted small">${esc(e.sub)}${e.hit ? ` · ${esc('Topic: ' + e.hit)}` : ''}</span></span></a></li>`;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const chips = list => `<div class="chip-scroll">${list.map(m =>
  `<a class="chip chip-main" href="#/m/${hashPart(m.id)}">${icon(m.icon)}<span>${esc(m.title ?? m.id)}</span></a>`).join('')}</div>`;

function subjectsHtml(d) {
  if (!d.loaded.length) return '<div class="role-subs"><span class="muted small">Coming soon</span></div>';
  const groups = groupLoaded(d, d.loaded) || [{ id: 'all', title: 'Subjects', modules: d.loaded }];
  return groups.map(g => `<div class="role-subs domain-subs">
      <span class="muted small domain-subs-title">${esc(g.title)}</span>
      ${chips(g.modules)}
    </div>`).join('');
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
  if (!ctx.alive()) return;
  const total = domains.reduce((n, d) => n + d.loaded.length, 0);
  const cards = domains.map(d => {
    const n = d.loaded.length;
    const s = n ? getStatsForModules(d.loaded.map(m => m.id)) : { overall: null };
    const groups = d.loaded.length ? groupLoaded(d, d.loaded) : null;
    const meta = [n ? plural(n, 'subject') : 'Coming soon'];
    if (groups) meta.push(plural(groups.length, 'group'));
    return `<article class="card role-card domain-entry ${domClass(d.id)}"${domStyle(d)}>
      <a class="role-card-main" href="#/d/${hashPart(d.id)}">
        <span class="icon-tile">${icon(d.icon)}</span>
        <span class="role-card-text">
          <span class="role-card-title">${esc(d.title)}</span>
          ${d.description ? `<span class="role-card-sub">${esc(d.description)}</span>` : ''}
          <span class="role-card-meta">${esc(meta.join(' · '))}${s.overall === null ? '' : ` · <span class="score ${scoreClass(s.overall)}">${fmtPct(s.overall)}</span> correct`}</span>
        </span>
        <span class="tool-card-go" aria-hidden="true">${icon('chevron-right')}</span>
      </a>
      ${subjectsHtml(d)}
    </article>`;
  }).join('');
  root.innerHTML = `
    ${crumbsHtml([{ href: '#/', label: 'Home' }, { label: 'Domains' }])}
    <section class="page-head">
      <div class="page-head-row">
        <span class="icon-tile">${icon('library')}</span>
        <div><p class="eyebrow">Browse subjects</p><h1>Domains</h1></div>
      </div>
      <p>${esc(`${plural(domains.length, 'domain')} · ${plural(total, 'subject')}.`)} Open a domain for its subjects and scores, or jump straight to a subject.</p>
    </section>
    ${domains.length ? `<label class="mix-search domains-search">${icon('search')}<span class="sr-only">Find a subject or role</span>
      <input type="search" id="domains-search" placeholder="Find a subject or role, e.g. Python" autocomplete="off" enterkeyhint="search" maxlength="${MAX_Q}"></label>
      <div id="domains-results" class="domains-results" hidden></div>
      <p class="sr-only" id="domains-live" role="status" aria-live="polite"></p>` : ''}
    ${domains.length ? `<div class="role-list domain-list" id="domains-list">${cards}</div>` : '<div class="card"><p class="muted">No domains yet.</p></div>'}`;
  icons();
  const input = root.querySelector('#domains-search');
  if (!input) return;
  let index = null;
  const box = root.querySelector('#domains-results');
  const list = root.querySelector('#domains-list');
  const live = root.querySelector('#domains-live');
  const ensureIndex = async () => {
    if (index) return index;
    let roles = [];
    try { roles = await loadRoles(); } catch (e) { console.warn('StudyBlock: roles unavailable for search', e); }
    index = buildIndex(domains, roles);
    return index;
  };
  let token = 0;
  const run = async () => {
    const q = input.value.slice(0, MAX_Q);
    syncUrl(q);
    const my = ++token;
    if (!q.trim()) {
      box.hidden = true; box.innerHTML = ''; list.hidden = false; live.textContent = '';
      return;
    }
    const idx = await ensureIndex();
    if (my !== token || !ctx.alive()) return;
    const res = search(idx, q) ?? [];
    list.hidden = true; box.hidden = false;
    const shown = res.slice(0, MAX_RESULTS);
    const sect = (kind, title) => {
      const items = shown.filter(e => e.kind === kind);
      return items.length ? `<h2 class="section-title">${esc(title)}</h2><ul class="domains-hits">${items.map(resultHtml).join('')}</ul>` : '';
    };
    box.innerHTML = res.length
      ? sect('subject', 'Subjects') + sect('role', 'Roles') + sect('subrole', 'Subroles')
        + (res.length > shown.length ? `<p class="muted small">${res.length - shown.length} more. Type more of the name to narrow it down.</p>` : '')
      : `<p class="mix-noresults is-empty">No subjects or roles match “${esc(q.trim())}”.</p>`;
    icons();
    live.textContent = plural(res.length, 'result');
  };
  input.addEventListener('input', run);
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape' && input.value) { e.preventDefault(); input.value = ''; run(); input.focus(); }
  });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') { input.value = ''; run(); input.focus(); }
  });
  const q0 = readQ();
  if (q0) { input.value = q0; run(); }
}
