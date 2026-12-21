# Feature-completeness survey (read-only, 2026-12-21)

Scope: unfinished, inconsistent or missing features. Question difficulty is out of scope; other agents cover it. Nothing in the repo was edited. `git status` is clean at f43cacb.

Format: `- [size] [priority] what — evidence — proposed change — files touched`

---

## 1. Tickets: open or deferred items

**Lua (ticket 030).** The half-done Lua work is **not in this clone**:
- `js/lib/languages.js:8-16` lists 9 languages and has no `lua`. `codelang.js` and the generators contain no "lua".
- Lua survives in only three places. `roles/game-developer.json:11` sets `"roleLangs": ["gdscript", "lua"]`, and `lua` is dropped silently as an unknown id. CLAUDE.md:232 and INSTRUCTION.md:151 tell users that Game Developer accepts Lua.

Items:

- [L] [P2] **Lua as a 10th language is unfinished, and the docs promise it.**
  - Evidence: ticket 030 ("To finish" list); `roles/game-developer.json:11`; INSTRUCTION.md:151 ("accepts … GDScript and Lua"); CLAUDE.md:232.
  - Proposed change, option A (finish it): add `lua` to `languages.js`. Add a Lua renderer and lexer to `codelang.js`. Lua is 1-based, so redraw index blanks or render them Lua-specifically. Wire Lua into Code Writing, Code Reviewing (plus Lua language-feature families) and the role SE's `floatcode.js`. Add `lua` to each `module.json`. Then fingerprint the existing 9 languages byte-identical per seed and sweep 500 seeds per cell for Lua.
  - Proposed change, option B (S, if the user drops it): remove `lua` from `game-developer.json` and from the doc text.
  - Files: `js/lib/languages.js`, `js/lib/codelang.js`, `modules/code-writing/*`, `modules/code-reviewing/*` (incl. `langfeatures.js`), `modules/role-software-engineer/{generator.js,floatcode.js,module.json}`, `sw.js` (version bump).
- [S] [P2] **Offline bundle not rebuilt or checked since visuals, 22 new roles and 4 languages** (029 §1, 030).
  - Evidence: `dist/` is empty in this clone.
  - Proposed change: in this container, `python3 tools/bundle.py` only writes `dist/` (gitignored). Open `dist/studyblock.html` in headless Chrome, which is at `/usr/bin/google-chrome` here, and check that a role and a visual question boot. Hand the user the result.
  - Files: none (output only).
- [M] [P2] **Sight-only Expert read-off questions** (14 templates in 7 subjects; 026 open question, 029 §2).
  - Proposed change: add a Settings toggle "Describe chart values" (cookie `sb_describeCharts`, default off). When it's on, `visualHtml` alt text includes the hidden values. The visual's `meta` already has them; read-off templates set `showValues: false`. A smaller option is a `describe` text field on the visual that the renderer adds only when the toggle is on.
  - Files: `js/views/settings.js`, `js/views/visual.js`, `js/lib/visual.js` (if a field is added), `js/lib/storage.js` (pref getter), the 7 generators only if a `describe` field is added.
- [S] [P3] **"Exercise rules only" Warning callout on 19 of 51 role intros** (029 §3).
  - Evidence: `grep -l '\[!WARNING\]' modules/role-*/intro.md` lists 19 files. Older roles have none.
  - Proposed change: default to softening these to `[!NOTE]`, keeping Warning where a `startNotice` or `safety_critical` flag exists.
  - Files: `modules/role-*/intro.md` (19 files).
- [S] [P3] **Tickets 024, 025, 026, 027, 028, 029, 030 and 031 are still "Status: open"** although their builds are done. Only decisions remain.
  - Proposed change: the main session walks them with "clear tickets" and records resolutions. Not an agent task.
  - Files: `ticket/*.md`.
- [L] [P3] **Ticket 025, "new scenario types that fit better":** 21 subrole-specific scenario ideas are unbuilt. Examples: Tax Accountant tax bands, Pastry Chef baker's %, Forecasting MAE/MAPE, Cargo Pilot weight and balance, Solar PV payback, IT PM burndown.
  - Proposed change: optional and per role. Each is one new subtopic in `modules/role-<x>/generator.js`, plus `exclusiveSubtopics` in `roles/<x>.json`.
  - Files: role modules (disjoint per role).
- [M] [P3] **Ticket 026, second pass of visuals not done:**
  - role-only scenario modules
  - physics graphs (forces/energy)
  - economics supply and demand
  - structures beams

  Files: per module.
- [S] [P3] **Ticket 027 open points:**
  - (a) Whether role pages should hide GDScript when it's on (currently greyed).
  - (b) JS "Write the line" marks a reordered `xs[i] !== t && i < xs.length` wrong although it runs. This is frozen by the fingerprint.

  These are decisions only.
- [S] [P3] **Ticket 024, small overlaps left "to decide later":**
  - Hydraulics Easy/Medium vs Gases → Pressure in context.
  - The 10:1-rule steel-rule branch.
  - Sparse `game-dev` configs.

  These are decisions only.
- [M] [P3] **Ticket 023: ear-training subtopics** (identify an interval or chord by sound) are listed as "a later step".
  - Proposed change: a new subtopic in intervals-scales and chords that plays *before* answering.
  - Files: those modules plus `quiz.js` (Play before answering).
- [S] [P3] **Ticket 009: `graphFns`/`graphView` given graph functions are built but "No module uses them yet"** (CLAUDE.md, Given graph functions).
  - Proposed change: use them in one or two cells, for example coordinate-geometry intersections or algebra quadratic roots in Guided, or document them as dormant.
  - Files: one generator.
- [S] [P3] **Ticket 028 optional tidy-up:** "see also" links between overlapping subroles (Security Engineer ↔ Security Analyst, …).
  - Files: `js/views/roles.js`, `roles/*.json`.
- **Ticket 014 item 1 (fact-list pools) is DONE:** every CSV cell now has ≥ 10 rows. I checked all 12 active CSV modules, and the minimum per cell is 10. No action.

## 2. Spec vs code drift

**Verified as matching:**
- The router (`js/app.js:27-87`) has every route in CLAUDE.md.
- The `sw.js` PRECACHE lists all 24 `js/lib` and all 21 `js/views` files (`sw.js:13-75`).
- Import validation (`js/lib/storage.js:805-845`) covers every stored field CLAUDE.md lists: credit, weight, parts+close, choiceCols, partCols, journal, mode+multiplier, fuzzy, gradedBy, outcome, explanation, origin, lang, work, graph and visual.
- Badges: 15 (`js/lib/gamify.js:107-121`).
- Every module has a `guide.md`, and every generator returns hints.
- Every domain is covered by a preset.

Drift found:
- [S] [P2] **The docs promise Lua for Game Developer**, but the code silently drops it. See §1. Files: CLAUDE.md:232, INSTRUCTION.md:151 (owned by the main session).
- [S] [P3] **CLAUDE.md:256 is stale.** It says "41 deep subjects add Expert and the other 24 stop at Hard". The actual count is 53 with Expert and 24 without (77 active modules). Files: CLAUDE.md.
- [S] [P3] **README.md:5 is stale.** It says "code in five programming languages"; there are now nine. README.md:14 also lists all 51 roles inline, although CLAUDE.md says the README should be "short… not a manual". Files: README.md.
- [S] [P3] **The INSTRUCTION.md §2 page table (lines 93-101) is incomplete.**
  - It has no rows for Roles, Calculator or Badges.
  - Its Settings row omits Code languages, Sound and Game elements.
  - Line 126 is one ~600-word bullet about roles that should be split into sub-bullets or its own section.

  Files: INSTRUCTION.md.
- [S] [P3] **The CLAUDE.md "Layout" block** omits `js/lib/{folder,pwa,source,theme,storage}.js` purposes and `js/views/{badges,game,domain,home,mix,ui}.js`. Files: CLAUDE.md.
- [S] [P3] **The `sw.js:12` comment** says "Automatic regeneration … may be added later". Nothing checks that PRECACHE matches `js/**`.
  - Proposed change: a self-test check (§5) that fetches each `js/**` file and compares it against PRECACHE, or a stdlib `tools/check_precache.py`.

## 3. TODO / dead code / hot spots

- **No TODO, FIXME, XXX or HACK** anywhere in `js/`, `modules/`, `tools/`, `css/` or `sw.js`.
- **`console.warn` hot spots:** `js/lib/engine.js` has 37 (registry and module-contract warnings, by design). After that come `folder.js` 4, `home.js` 4, `storage.js` 2, `visual.js` 2, `quiz.js` 2, `roles.js` 2 and `ui.js` 2. No generator calls `console.warn` directly. They surface only in the console, so a self-test must capture them (§5).
- [S] [P3] **Unused exports.** These are referenced nowhere, not even inside their own file:
  - `isDifficulty` (`js/lib/engine.js:336`)
  - `loadDomainAliases` (`engine.js:135`)
  - `pwaSupported` (`js/lib/pwa.js:165`)
  - `isBundle` (`js/lib/source.js:17`)
  - `setCodeLang` (`js/lib/storage.js:746`, superseded by `setCodeLangs`)

  About 120 more exports are used only inside their own file (constants, internal helpers). They are harmless and not worth churning. Proposed change: delete the 5 dead ones or leave them. Each is a one-line edit with no seed impact.
- [S] [P3] **Dead CSS:** `.btn-lg` (`css/style.css:384`) is used nowhere. Every other class that looks unused is built dynamically: `dom-*`, `callout-*`, `al-*`, `graph-c*`, `seg-n*`, `vis-stroke-*`, `is-*`, `q-visual-*`.

## 4. Missing learning features

I checked each of these for an existing implementation. `grep -i "mistake|weak|suggest|spaced|shortcut"` across `js/views/*.js` finds none of them.

- [M] [P1] **Practise my mistakes. Missing.**
  - This was ticket 031 roadmap item 4. Stored questions have `seed`, `lang`, origin `module/subtopic/difficulty`, `credit` and `correct`, and `regenerate(module, subtopic, difficulty, seed, lang)` exists (`js/lib/engine.js:1376`). Choices are not stored, so the questions must be regenerated.
  - Caveats:
    - `regenerate` uses `loadModule`, which refuses role-only modules. Scenario questions would need `loadRoleOnlyModule` or must be skipped.
    - A stored seed after a verify redraw is the seed actually used, so it regenerates exactly.
  - Proposed change:
    1. Add a new route `#/review-mistakes` (or `#/mistakes`), built from the latest N wrong or partly-right scored questions (credit < 1, not guided). An optional `?module=` narrows it.
    2. Run it with `runQuiz` and save it as a normal attempt. Use `module: "mix"`-style per-question origin, or a new composite id such as `"review"`. A new id needs `isComposite` and History grouping.
    3. Entry points: Home card, results screen ("Practise the n you missed") and the module page.
  - Files:
    - `js/lib/engine.js` (`buildReviewQuiz`)
    - `js/app.js` (route)
    - new `js/views/mistakes.js`
    - `js/views/home.js`
    - `js/views/quiz.js` (results button)
    - `js/lib/storage.js` (a `getMistakes()` helper, plus composite id if new)
    - `sw.js`
- [S] [P1] **Next-level suggestion. Missing.**
  - Ticket 031: after 2 runs at 80% or more on a level, suggest the next level.
  - `getModuleCellStats(module)` (`js/lib/storage.js:432`) gives the best score per cell. It needs a per-cell count of runs at ≥ 80%.
  - Proposed change: on the results screen, a line "Ready for Hard? Start" linking to the next level the subtopic has. On the module grid, a small "Try next" cue on the cell (icon + text).
  - Files: `js/lib/storage.js` (`cellReadiness`), `js/views/quiz.js` (finish, ~line 2324), `js/views/module.js` (cell, ~line 55).
- [M] [P2] **Weak spots on Home. Missing.**
  - Proposed change: list the 3 lowest-scoring cells with ≥ 2 scored attempts (stats sliced by question origin across single, mix and role attempts), each with a Practise link.
  - Files: `js/lib/storage.js` (a cross-module `getCellStats()`; today stats exist only per module), `js/views/home.js`.
- [M] [P3] **Spaced repetition / "due today". Missing.**
  - Proposed change: a cheap version builds on the mistakes list. A question is due again 1, 3 and 7 days after it was missed; Home shows "n due". Derived from attempts, nothing stored.
  - Files: same as Practise my mistakes.
- [M] [P2] **Global subject search. Partial.**
  - "Find a subject" exists only in the Mix builder (`js/views/mix.js`), and "Find a role" exists on Roles. Home and the Domains tab (`js/views/domains.js`) have no search, and there are 77 subjects and 51 roles.
  - Proposed change: a "Find a subject or role" box on the Domains tab, reusing mix's matching (subject, domain and role titles).
  - Files: `js/views/domains.js`.
- [M] [P2] **Per-module stats / history. Partial.**
  - The module grid shows only "Best n%" per cell (attempt count is in a hover-only `title`, `js/views/module.js:~58`). History (`js/views/results.js`) has a "By module" table but no per-module filter, and the module page has no recent-attempt list or last/average.
  - Proposed change: on the module page, a collapsible "Your stats" (attempts, best, last and average per cell, plus the last 5 attempts linking to History). In History, a filter (module/domain/role select + "Show guided").
  - Files: `js/views/module.js`, `js/views/results.js`, `js/lib/storage.js` (helpers exist).
- [M] [P2] **History scales poorly and can't delete single attempts.**
  - `js/views/results.js:104-163` renders every attempt with its full `reviewItem` markdown on every visit (all `<details>` bodies are built eagerly). There's no pagination and no per-attempt delete.
  - Proposed change: render `<details>` bodies lazily on first `toggle`. Show 30 attempts, then "Show more". Add a filter (above) and a "Delete this attempt" action with a confirm.
  - Files: `js/views/results.js`, `js/lib/storage.js` (`deleteAttempt`).
- [M] [P1] **Storage-quota risk and silent data loss.**
  - `saveAttempt` (`js/lib/storage.js:302-309`) ignores `save()`'s `false` return. A quota error therefore loses the attempt with no UI message.
  - `load()` (`storage.js:32-48`) returns `empty()` on a JSON parse error, and the next `saveAttempt` overwrites the unreadable raw data.
  - Every stored question keeps prompt, explanation, visual and work. I estimate about 1–2 KB per question, which would put the ~5 MB localStorage limit at roughly 250–500 attempts. This needs measuring.
  - Proposed change:
    1. Before overwriting unparseable data, back it up to `studyblock:data.bak`.
    2. Surface a save failure in the results screen ("Couldn't save — export now").
    3. Show storage used in Settings → Your data.
    4. Optionally drop `explanation` from stored questions older than N (it can be regenerated from the seed). This one needs a decision.
  - Files: `js/lib/storage.js`, `js/views/quiz.js` (finish), `js/views/settings.js`.
- [S] [P2] **Question count on single-module quizzes is fixed** at `questionsPerQuiz`. Mixes and roles allow 5–50.
  - Proposed change: a "Questions" stepper on the module page (5–30), stored per module in localStorage and passed as `?n=` like role quizzes.
  - Files: `js/views/module.js`, `js/app.js` (parse `n` for `#/q`, `#/g`), `js/lib/engine.js` (`buildQuiz` count arg), `js/views/quiz.js` (pass-through).
- [S] [P3] **No keyboard shortcuts help.**
  - The shortcuts are 1–9, Enter, H, Ctrl/Cmd+K, Esc, Ctrl/Cmd+Enter, and Alt/Shift+arrows on tiles. Only "Press Enter to continue" is shown (`js/views/quiz.js:2130`).
  - Proposed change: a `?` key and a "Keyboard" disclosure in the quiz header listing them. Desktop only.
  - Files: `js/views/quiz.js`.
- [S] [P3] **Quit loses the quiz with no confirm.**
  - `js/views/quiz.js:418` is a plain link. A reload also restarts with new questions; only the calculator sheet is restored.
  - Proposed change: confirm Quit when ≥ 1 question has been answered. Optionally persist the in-progress run (seeds + answers) in sessionStorage so a reload resumes it.
  - Files: `js/views/quiz.js`.
- [M] [P3] **No timed / exam mode.** There's no timer and no "check at end" mode. This is optional.
- [S] [P3] **"Retry" is ambiguous.** It gives a fresh set (`quiz.js:2345`, documented in INSTRUCTION.md:136).
  - Proposed change: rename it "New set", or add "Retry same questions", which reuses the seeds.

## 5. Testing

- [L] [P1] **No automated tests of any kind.**
  - There's no test page, no script and no fingerprint tool. `find -name '*.html'` finds only `index.html`, and `tools/` holds only `bundle.py`, `make_icons.py` and `serve.py`. Ticket 031 roadmap items 2 and 5 ask for one. Every past change relied on ad-hoc agent checks. Ticket 030 records bugs that slipped past them: `multiShapeOk` and > 8 `given` rows.
  - Proposed change: add `tools/selftest.html` and `tools/selftest.js`. They are served by `tools/serve.py` at `http://127.0.0.1:8100/tools/selftest.html`, aren't linked from the app, aren't in `sw.js` PRECACHE, and `bundle.py` already only embeds `js/**`, `modules/**`, `presets/**` and `roles/**`. Checks:
    1. **Cell sweep.** For every active module × subtopic × difficulty × N seeds (default 50, URL `?n=`; language-aware modules × each language), call `regenerate`. Fail on a throw, on `verify(q, q.answer)` false, on duplicate choices, on an answer not in choices, on a hint containing the answer verbatim, on `given` > 8, on a part id that isn't lowercase, and on any `segMixIssues`.
    2. **Warning capture.** Monkeypatch `console.warn`/`console.error` per cell and report them.
    3. **Fingerprint mode.** A hash of prompt+answer per cell per seed (hints stripped), downloadable as JSON and diffable against a saved baseline. This makes "byte-identical per seed" checkable.
    4. **Role sweep.** `buildRoleQuiz` for each role/subrole/level at a fixed seed.
    5. **Lib unit checks.** `csv.js`, `markdown.js` escaping (XSS payloads), `calc.js` parser errors, `dates.js` parsing, storage import validation round trip (export → import replace → deep-equal) using a scratch key, never `studyblock:data`.
    6. **PRECACHE check.** Every `js/**` file fetched is in `sw.js` PRECACHE.
  - How to run it:
    - On the user's machine (no Node), open it in the browser against the local server.
    - In this cloud container, run headless Chrome: `google-chrome --headless=new --virtual-time-budget=600000 --dump-dom http://127.0.0.1:8100/tools/selftest.html?n=20`. A result `<pre id=summary>` gives a machine-readable verdict. Node 22 and Chrome exist in this container but not on the user's machine.
    - An optional `tools/selftest.py` (stdlib only) could start `serve.py` on 8100 and launch Chrome headless.
  - Coordination: ticket 031's difficulty audit (`tools/audit.html`) wants the same harness. One agent should own a shared `tools/harness.js` (module/cell enumeration and sampling), with the audit page and the selftest page as thin pages on top. Don't let two agents write `tools/` separately.
  - Files: new `tools/selftest.html`, `tools/selftest.js`, `tools/harness.js` (shared with the audit), optional `tools/selftest.py`. CLAUDE.md "Tests" section (main session).

## 6. Accessibility / mobile (concrete issues)

- [S] [P1] **Practice feedback isn't announced.**
  - `js/views/quiz.js:1805` sets `<div id="feedback"${guided ? ' aria-live="polite"' : ''}>`, so it's only live in Guided. In Practice, `showFeedback` (`quiz.js:2127-2135`) replaces `#feedback` and focuses `#next`, so a screen-reader user hears "Next question, button" and never "Correct / Incorrect".
  - Proposed change: make `#feedback` `aria-live="polite"` in both modes, or give `#next` `aria-describedby` pointing at the feedback title.
  - Files: `js/views/quiz.js`.
- [S] [P2] **No focus management on route change.**
  - `js/app.js:93-125` re-renders `#app` and scrolls to the top, but focus stays on the clicked (now removed) link and drops to `<body>`. `<main id="app" tabindex="-1">` exists (`index.html`), but `route()` never focuses it or its `h1`.
  - Proposed change: after render, `main.querySelector('h1')?.focus()` (with `tabindex=-1`) or `main.focus({preventScroll:true})` on navigations that are not the first load. Views that focus something themselves (quiz input) can set `ctx.focusSet`.
  - Files: `js/app.js`.
- [S] [P2] **No skip link.** `index.html` has no "Skip to content" before the 7-link nav. Proposed change: add `<a class="skip-link" href="#app">` and its CSS. Files: `index.html`, `css/style.css`.
- [S] [P3] **The page title is hidden from screen readers.** `index.html` `#page-title` is `aria-hidden="true"`. That's fine, since `document.title` updates; noted only, no change needed.
- [S] [P3] **Review `<details>` summaries are 32px tall** ("Your working", "Your graph", explanations): `css/style.css:1294` `min-height: 32px`. The phone override at `style.css:1686` covers only `.btn-small`. Proposed change: 44px under 640px. Files: `css/style.css`.
- [S] [P3] **Level and XP pills are 32px** (`css/style.css:2139`). They're display only (not interactive), so they're fine. On desktop, `.roles-toc-link` is 36px (`style.css:2299`), desktop only, so that's acceptable.
- [S] [P3] **Hover-only information.** The attempts count on module grid cells is only in `title=` (`js/views/module.js:~58`). Proposed change: show it as visible small text ("Best 80% · 3 runs") or in `aria-label`. Files: `js/views/module.js`.
- [M] [P2] **Sight-only charts.** See §1 (Describe chart values).
- **Checked and fine:**
  - `.btn-small` gets 44px on phones (`style.css:1686`).
  - There's a `:focus-visible` outline (`style.css:244`).
  - Searches use `:focus-within` rings.
  - `prefers-reduced-motion` is handled (3 rules).
  - Icon-only buttons all carry `aria-label`.
  - SVG visuals have `role="img"` and an `aria-label`; the graph canvas has an `aria-label`.

---

## Suggested work packages (disjoint files)

Shared-file rules:
- **`css/style.css`** is used by almost every UI package. Either give it to one package (P-UI) and have the others send CSS snippets to the orchestrator to append, or run CSS edits in sequence.
- **`sw.js`** (PRECACHE + CACHE_VERSION) belongs to the final integration step, in the main session.
- **Docs** (CLAUDE.md, INSTRUCTION.md, README.md, `ticket/*`) belong to the main session.
- **`js/lib/storage.js`, `js/views/quiz.js`, `js/lib/engine.js` and `js/app.js`** are hot spots. Each has one owner below.

1. **WP-A: Self-test and harness** (new files only).
   - Files: `tools/harness.js`, `tools/selftest.html`, `tools/selftest.js`, optional `tools/selftest.py`.
   - Coordinate with the difficulty-audit agent: either WP-A builds `harness.js` first and the audit page consumes it, or the audit agent owns `harness.js` and WP-A only adds the selftest pages.
2. **WP-B: Storage and data safety, plus stats helpers.** `js/lib/storage.js` only.
   - Adds `deleteAttempt`, `getCellStats()` (cross-module), `cellReadiness()`, `getMistakes()`, a backup of unparseable data, and a `saveAttempt` that returns or flags failure.
   - Settle the API before anything else, because C, D and E depend on it.
3. **WP-C: Quiz screen** (`js/views/quiz.js` only).
   - Feedback `aria-live` (P1).
   - Results-screen next-level suggestion, "Practise the n you missed" button and save-failure notice.
   - Keyboard help `?`, Quit confirm, optional run resume and "Retry same questions".
4. **WP-D: Mistakes run and module count** (`js/lib/engine.js`, `js/app.js`, new `js/views/mistakes.js`).
   - `buildReviewQuiz`, a count argument on `buildQuiz`, and the routes `#/mistakes` and `?n=` on `#/q` and `#/g`.
   - Route-change focus management and `index.html` skip link: `js/app.js`, `index.html`.
5. **WP-E: Home and module pages** (`js/views/home.js`, `js/views/module.js`).
   - Weak spots, a "Practise mistakes" card and "n due".
   - On the module page: "Your stats", a next-level cue, visible run counts and the question-count stepper.
6. **WP-F: History** (`js/views/results.js`): lazy `<details>`, "Show more", filter and delete attempt.
7. **WP-G: Discovery** (`js/views/domains.js`): "Find a subject or role" search.
8. **WP-H: Chart accessibility** (`js/views/settings.js`, `js/views/visual.js`, `js/lib/visual.js`): the "Describe chart values" toggle. Settings is also where storage use is shown, so WP-H owns `settings.js` and needs WP-B's `storageUsage()`.
9. **WP-I: Lua, if the user wants it finished** (Opus):
   - Files: `js/lib/languages.js`, `js/lib/codelang.js`, `modules/code-writing/*`, `modules/code-reviewing/*`, `modules/role-software-engineer/*`.
   - Clash: if the difficulty pass touches `code-reviewing/predict-output` (it's on ticket 031's "likely" list), run them in sequence.
   - If Lua is dropped instead, the change is only `roles/game-developer.json` plus docs.
10. **WP-J: Role intro tone** (`modules/role-*/intro.md`, 19 files): soften Warning to Note.
11. **WP-K: Small cleanups** (S, done last or by the main session):
    - Delete the 5 dead exports: engine.js / pwa.js / source.js / storage.js. These files are shared with B and D, so do this after them.
    - Remove `.btn-lg` and add the 44px summary rule (css).
12. **WP-L: Ship check** (main session): `python3 tools/bundle.py` plus a headless Chrome check of `dist/studyblock.html`, `sw.js` CACHE_VERSION bump and PRECACHE additions (`js/views/mistakes.js`), and the doc updates (CLAUDE.md counts and Lua, README "nine languages", INSTRUCTION.md page table).

Dependency order: B → (C, D, E, F, H in parallel) → K → L. A, G, I and J can run in parallel at any time.
