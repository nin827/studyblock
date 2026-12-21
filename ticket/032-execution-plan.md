# 032 — Execution plan: difficulty pass + feature completion

**Status:** resolved
**Raised:** 2026-12-21
**Inputs:** ticket 031 and the survey in `ticket/031-survey/` (one file per batch, every subtopic judged against the rubric, with evidence from the code, a proposed fix, its size and the files it touches).

This is written to be run in one go: the main session orchestrates, reviews and verifies, and subagents implement. Agents read their batch file in `ticket/031-survey/` for the cell-by-cell detail; this plan says who does what, in what order, and how each piece is accepted.

---

## 1. What the survey found

### Difficulty (every level ladder in every subject and role)
| Batch | Ladders | OK | Weak | Flat | Numbers only | Inverted |
|---|---|---|---|---|---|---|
| Math | 62 | 22 (+3 where number size is the skill) | 24 | – | 11 | 2 |
| Business (+ accounting-terms CSV) | 48 | 18 | 18 | 2 | 4 | 6 |
| Computing (+ computing-terms CSV) | 48 | 22 (+2 size is the skill) | 22 | – | 1 | 2 |
| Science (+ elements CSV) | 40 | 21 | 14 | 2 | 3 | 0 |
| Engineering, Medical, Biology (+ biology CSV) | 40 + CSV | 19 | 17 | 1 | 3 | 0 |
| Geography, History, Logic, Music | 29 | 10 | 18 | – | 1 | 0 |
| 8 more CSV fact lists (1,021 rows) | – | – | ~70 rows filed at the wrong level | | | |
| Role-only modules (51) | 209 | 135 | 66 | 6 | – | 0 |

**Root causes (fix the cause, not only the cell):**
1. **The level above reuses the lower level's `kind`** with bigger numbers, decimals or "round to 2 dp" (`rounded = d === "hard"`). This is the most common fault in Math, Science and Medical.
2. **The same `kind` is listed at two levels** (probability/combined, time-dates, calculus/stationary, game-probability, chords, intervals-scales/keys, ecology, nutrition, …).
3. **A Hard pool still contains Easy templates** (networking/masks-cidr, sql-queries/write-query, vectors-movement).
4. **Inverted scaffolding:** Medium gives away the reasoning (SWOT, Ansoff, ownership), or Hard becomes recall where Medium was a calculation (marketing/pricing, finance-theory/ratios).
5. **Roles:** every role slices one scenario by `TIER_PARTS` (2 → 3 → 4 parts). The added Hard part is often a sub-step Medium already did silently, or a one-line read-off, so Hard gets longer but not harder. Expert sometimes repeats the parts Expert+ asks.
6. **CSV fact lists:** the level is only how obscure the fact is. About 120 rows are misfiled, the number of choices drops as the level rises (so Hard is easier to guess), and `continents` uses a single template.

**Bugs found in passing** (fix them in the same package as their module):
- ecology/estimates has no half-step redraw (1687.5 stored as 1688).
- Wording and plurals:
  - "4 coaches and 1 players" (probability)
  - "1 people" (management)
  - "a esteem" (management)
  - "top of the lighthouse of a lighthouse" (trigonometry)
  - "It then the owner paid", "a iron sword", "The database dump are", "within 1 seconds", "plants dying" in a bone sample (roles-1)
- Giveaways and leftovers:
  - Data-analyst storage-cost part (200 characters × 1 byte).
  - A `hard ? 0 : 0` leftover in chords.
- CSV fixes:
  - Duplicate rows in elements/groups.
  - Answers leaked between biology rows.
  - `word-roots` and `grammar` have rows with fewer columns than the header.

### Features (`ticket/031-survey/features.md`, 38 items: 6 P1, 13 P2, 19 P3)
- **P1:**
  - No automated tests.
  - Practice feedback isn't announced to screen readers.
  - Attempts can be lost without warning (a failed save is ignored, a parse error leads to an overwrite, and the quota isn't watched).
  - "Practise my mistakes" is missing.
  - The next-level suggestion is missing.
- **P2:**
  - Weak spots on Home.
  - Per-module stats.
  - History doesn't scale and can't delete a single attempt.
  - Global search.
  - Question count for module quizzes.
  - Focus on route change and a skip link.
  - Sight-only charts.
  - Offline bundle not rebuilt.
  - Lua is promised but missing: `roles/game-developer.json` lists `lua` and the docs say so, but no Lua code exists in the repo.
- **Doc drift:**
  - "41 deep subjects" is really 53.
  - README says five languages; there are now nine.
  - INSTRUCTION.md's page table is out of date.

---

## 2. Decisions (answered by the user 2026-12-21: all four as recommended; D5 default)
| # | Question | Default |
|---|---|---|
| D1 | A fixed level gives different questions per seed (old attempts keep their stored prompts) | **Accept**, only for the levels that change; every other level stays identical per seed |
| D2 | Lua | **Finish it** (WP-I, after the code modules' difficulty pass) |
| D3 | Loud "made-up figures" Warning on new roles | **Soften to a Note**, keeping Warning only on safety-flagged roles |
| D4 | Sight-only Expert chart questions | **Add** the Settings toggle "Describe chart values" |
| D5 | CSV Hard levels | **Move misfiled rows**, and keep the choice count at Hard ≥ Medium (add plausible distractors); new rows only where a cell would drop below 10 |

---

## 3. Ground rules for every agent
- **Branch:** work and commits go on `claude/gifted-ritchie-71z21h` (this session's branch), not `main`. Only the main session commits, after it has reviewed the work and checked it in the browser. Commits are grouped one per wave.
- **File ownership:** each package owns the files listed for it. No two running agents share a file. `css/style.css`, `sw.js`, CLAUDE.md, INSTRUCTION.md, README.md and `ticket/*` belong to the main session; agents send CSS snippets and doc changes in their report instead of editing them.
- **Models:**
  - Sonnet by default.
  - Opus for WP-A (harness), WP-B (storage/data safety), WP-I (Lua), business-case (3.4k lines with Expert), the code-writing/code-reviewing difficulty package, and the role-rule redesign (R0).
  - Haiku only for read-only lookups.
- **Server:** in this container, `python3 -m http.server 8100 --bind 127.0.0.1` (the user's machine uses `py`; never port 8000). Browser via Playwright (pre-installed; `chromium.launch()`), one browser per agent.
- **Project rules** (CLAUDE.md):
  - Generators are deterministic from the rng, and `verify` stays independent of `generate`.
  - Hints use no rng and never state the answer.
  - No rounding half-steps.
  - Expert stays a separate branch.
  - Visuals use no rng.
  - Multi-part ids are lowercase and `given` has at most 8 rows.
- **Concurrency:** at most 8 agents at once.

### Acceptance checklist for every difficulty package (per module)
1. **Fingerprint before:** all cells, 200 seeds each, with the WP-A harness. Keep the JSON.
2. Change **only** the cells the survey marks (plus the listed bugs). Prefer replacing a `kind` over adding one: adding to a pool shifts that level's seeds.
3. **Fingerprint after:** every unchanged cell is byte-identical. List the cells that changed.
4. **Sweep each changed cell** (500 seeds): verify passes, no engine warnings, no duplicate choices, no half-steps, `segMixIssues` clean, and no hint contains the answer.
5. **Audit metric:** the pair is no longer flat (`audit.mjs` logic, or the harness's audit mode).
6. Update the module's `guide.md` section if the level's content changed.
7. **Report:** cells changed, 3 before/after samples per changed cell, sweep numbers, any doc lines to change. At most 30 lines.

The main session then spot-checks 2 cells per module in the real UI on 8100 (play a question, check feedback and the guided hints) before committing the wave.

---

## 4. Phases and packages

### Phase 0 — main session (blocking, short)
- Record answers to D1–D5 in ticket 031/032.
- Add the **difficulty rubric** to CLAUDE.md (Module contract → Difficulties) and a **role tier rule** under Roles. The rubric is the one in `ticket/031-survey/00-survey-brief.md`. The role tier rule: Hard's extra part needs a new idea (not a sub-step of an earlier part, not a read-off); Expert is heavier than Hard and lighter than Expert+; Medium is at least subject-Medium work.
- Fix the Lua/doc mismatch only if D2 = drop.

### Phase 1 — foundations (parallel; difficulty packages wait for WP-A)
| Pkg | Model | Files (owned) | Content |
|---|---|---|---|
| **WP-A Harness + self-test** | Opus | new: `tools/harness.js`, `tools/selftest.html`, `tools/selftest.js` | Runs in the browser against 8100. Modes: **sweep** (every cell or chosen cells: verify, warnings, duplicate choices, hint leaks, half-steps, segmented-option issues), **fingerprint** (JSON hash per cell per seed, diffable), **audit** (the flat-pair metric from ticket 031), **roles** (build every role × level). Results show as JSON in the page plus `window.__result` so Playwright can read them. Not linked from the app and not in `sw.js` or the bundle. |
| **WP-B Storage safety + stats API** | Opus | `js/lib/storage.js` | `saveAttempt` reports failure; data that fails to parse is backed up (`studyblock:data.bak-<ts>`) before anything overwrites it; `storageUsage()`; `deleteAttempt(id)`; `getCellStats()` across modules; `cellReadiness(module, subtopic, level)` (2 runs ≥ 80% → ready); `getMistakes({limit})` (wrong or partial questions with seed, `lang` and origin, newest first, deduped). Write the API down first in the report; C, D, E, F and H build on it. |
| **R0 Role tier redesign (spec only)** | Opus | read-only; writes `ticket/031-survey/roles-tier-spec.md` | From roles-1/roles-2: for each weak role subtopic, name which part to replace or merge and what the new Hard/Expert part asks. Keep Expert+ unchanged. Becomes the brief for R1–R6. |

### Phase 2 — difficulty waves (modules only; never touch `js/` or the docs)
Each package below is one agent and owns those module folders (`generator.js`, helper files, `guide.md`, `questions.csv`, `module.json`). Survey batch file in brackets.

**Wave 2a (8 agents)**
| Pkg | Modules | Notes |
|---|---|---|
| M1 [math] | algebra, fractions, number-theory, sequences, arithmetic (check only: size is the skill) | linear E/M/H, quadratic-roots H, simplify M |
| M2 [math] | geometry, trigonometry | pythagoras INVERTED (shrink `EASY_TRIPLES`, Medium = missing leg, Hard = 2-step), volume/perimeter H, lighthouse typo |
| M3 [math] | calculus, statistics, probability | duplicate kinds across levels; "1 players" |
| M4 [math] | ratios-percentages, recipes-scaling, shopping-money, time-dates, travel | proportion M, unit-price H INVERTED |
| S1 [science] | kinematics, unit-conversion, chemistry | speed (all levels), motion-equations H, temperature M, balancing (2 blanks at M, a full equation or redox at H) |
| S2 [science] | electricity, forces-energy, thermal-physics, gases-pressure, waves, astronomy | drop `rounded = hard` as the only step; ohms-law H keeps the mA/kΩ twist |
| B1 [business] | business-math, finance, economics | percentages/interest/margins H, loans H |
| B2 [business] Opus | business-case | investment H, pricing-decision M, hiring H |

**Wave 2b (8 agents)**
| Pkg | Modules | Notes |
|---|---|---|
| B3 [business] | business-theory, marketing, management, accounting-theory, finance-theory, project-scheduling | SWOT/Ansoff/ownership M INVERTED (stop naming the reasoning), pricing/ratios H INVERTED, concepts/objectives FLAT, "a esteem", "1 people" |
| C1 [computing] | networking, sql-queries, boolean-logic, number-bases | filter Easy templates out of the Hard pools; write-query H INVERTED; boolean write H always k = 3 |
| C2 [computing] | algorithms, game-probability, vectors-movement | duplicate kinds at Easy and Medium |
| C3 [computing] Opus | code-writing, code-reviewing | the four code-reviewing subtopics share templates (one task); keep the legacy freeze rules for the five original languages; check all 9 languages. **Must finish before WP-I.** |
| E1 [eng-med-bio] | body-measurements, nutrition, cells-microscopy | Medical stops at Hard: make Hard truly 3-step; food-labels M FLAT |
| E2 [eng-med-bio] | ecology, genetics, structures, mechanisms, fluid-systems, tolerances, electronics | ecology half-step bug; tolerances M easier than E; pump-power |
| H1 [hlm] | rhythm, chords, intervals-scales | time-signatures/counting-bars inverted; chords H repeats M; `hard ? 0 : 0` |
| H2 [hlm] | timelines, map-skills, syllogisms, number-patterns | BC/AD hard; syllogisms H half yes/no |

**Wave 2c — CSV fact lists and roles (8 agents)**
| Pkg | Scope |
|---|---|
| F1 | CSV: computing-terms, accounting-terms, elements, biology. Move the listed rows; remove duplicates and leaks; Hard choices ≥ Medium. |
| F2 | CSV: capitals, continents (more templates), physical-geography, world-history, inventions |
| F3 | CSV: vocabulary, word-roots, grammar (fix short rows; restore the choice count at Hard) |
| R1–R5 | Role modules, about 10 each in survey order (roles-1 → R1, R2, R3 half; roles-2 → R3 half, R4, R5), following R0's spec. Fix the role wording bugs. Each role's `generator.js` is its own, so no clashes. |

CSV acceptance: every cell still has ≥ 10 rows, the module loads with no warnings, and a full CSV sweep in the harness is clean. Role acceptance: the harness `roles` mode builds every role and subrole at every level with no warnings, and Medium/Hard/Expert part counts follow `TIER_PARTS`.

### Phase 3 — features (parallel with waves 2b/2c; disjoint from `modules/`)
| Pkg | Files (owned) | Content |
|---|---|---|
| WP-C Quiz screen | `js/views/quiz.js` | feedback `aria-live` in practice; results: next-level suggestion (`cellReadiness`), "Practise the n you missed", save-failure notice; `?` keyboard help; quit confirmation |
| WP-D Mistakes + count | `js/lib/engine.js`, `js/app.js`, `index.html`, new `js/views/mistakes.js` | `buildReviewQuiz` (role scenario questions via `loadRoleOnlyModule`), `#/mistakes` route, `?n=` on `#/q` and `#/g` (5–50), focus on route change, skip link |
| WP-E Home + module page | `js/views/home.js`, `js/views/module.js` | weak spots (3 lowest cells), "Practise mistakes" card, module-page "Your stats", next-level cue, question-count stepper |
| WP-F History | `js/views/results.js` | lazy `<details>`, "Show more" paging, filter by subject, delete one attempt (with confirmation) |
| WP-G Search | `js/views/domains.js` | "Find a subject or role" across domains and roles |
| WP-H Chart access + storage use | `js/views/settings.js`, `js/views/visual.js`, `js/lib/visual.js` | "Describe chart values" toggle (D4): hidden values go into the alt text only when on; storage usage line in Settings |

Each feature package: test in the 8100 UI at 360px and 1280px, light and dark, keyboard only; send CSS snippets to the main session. WP-C, D, E, F and H start after WP-B's API is fixed.


### Phase 3b — worked solutions and "what to improve" (user request 2026-12-21)
The user asked for math-based and logical answers to show how-to steps in the solution, and what could be improved.
Measured (8 seeds per cell): these generator modules mostly give a one-line explanation, 50% or more of questions with a single step: arithmetic (100%), number-patterns (99%), time-dates (92%), shopping-money (84%), code-writing (82%), recipes-scaling (80%), travel (75%), management (75%), structures (72%), electronics (63%), fluid-systems (53%), finance-theory (53%), project-scheduling (53%), mechanisms (49%), syllogisms (44%), accounting-theory (44%), fractions (39%), business-theory (39%).

| Pkg | Files (owned) | Content |
|---|---|---|
| **WP-W UI** (Opus) | `js/views/quiz.js`, `js/views/results.js`, new `js/lib/diagnose.js` | Feedback, review and History show the explanation as a **"How to solve"** numbered step list: open when wrong or close, collapsed when right. It uses the explanation-step splitter guided mode already has (or a shared one). It adds a **"What to improve"** line when the answer is wrong or close, from `diagnose.js`, generic and pure: sign flipped, off by a power of 10, reciprocal, a percent written as a decimal or the other way round, rounded to the wrong number of dp or truncated instead of rounded, transposed digits, the answer is a number given in the prompt (used an input unchanged), off by a common unit factor (60, 100, 1000, 3600), and a whole-number part right with a wrong fraction. It also offers an optional per-module hook: a generator may export `diagnose(question, answer) → string | null`, and choices may carry `choiceWhy: { [choice]: reason }` (validated, ≤ 200 chars, escaped, never stored). Text is neutral and kind ("Check the sign: …"). It never shows the correct answer before Check, and never in guided mode before Show solution. |
| **X1–X3 explanation upgrades** (after each module's difficulty package) | The listed modules' `generator.js` | Rewrite thin explanations as numbered steps ("1. …"): the method, each intermediate value with its working, the answer last; for logic, the reason that rules each option out. Built from values already drawn, with no rng. Fingerprint: prompt, answer and choices are identical per seed, and only `explanation` and hints may change. Where natural, add `choiceWhy` for the distractors the generator builds from known mistakes. |

Explanation step convention (for CLAUDE.md): a numbered markdown list, one operation per step with its numbers, the final step stating the answer with its unit and rounding, at most 6 steps; no tables inside list items (markdown.js can't nest them).

### Phase 4 — late work
| Pkg | Content |
|---|---|
| WP-I Lua (Opus, D2) | `js/lib/languages.js`, `js/lib/codelang.js`, `modules/code-writing/*`, `modules/code-reviewing/*`, `modules/role-software-engineer/*`. Runs after C3. The other 9 languages stay byte-identical per seed. Sweep 500 seeds per cell for Lua. Watch 1-based indexing. |
| WP-J Role intro tone (D3) | `modules/role-*/intro.md` (about 19 files): Warning → Note except safety-flagged roles. Runs after R1–R5 (same folders). |
| WP-K Cleanup | 5 dead exports, `.btn-lg`, 44px summary rule. After B and D. |

### Phase 5 — integration and ship (main session)
1. Full harness run: sweep every cell and role, and compare fingerprints with the Phase 1 baseline. Only the listed cells may differ.
2. Re-run the ticket 031 audit: aim for 0 FLAT and 0 INVERTED pairs, and every remaining WEAK pair justified in the ticket.
3. `sw.js`: add new files to PRECACHE (`js/views/mistakes.js`) and bump `CACHE_VERSION`.
4. Docs:
   - CLAUDE.md: rubric, role tier rule, counts (53 Expert subjects), Lua, new routes and storage API.
   - INSTRUCTION.md: page table, mistakes, search, History delete, Settings toggles.
   - README: nine or ten languages.
   - Tickets 029, 030, 031 and 032 resolved.
5. Offline bundle: `python3 tools/bundle.py`, then open `dist/studyblock.html` in headless Chrome and play one question per domain.
6. Final UI pass on 8100 (phone and desktop) and push the branch.

---

## 5. Order at a glance
```
Phase 0 (main) ─► Phase 1: WP-A ─┬─► Wave 2a ─► Wave 2b ─► Wave 2c (F1–F3, R1–R5) ─► WP-J
                   WP-B ─────────┼─► WP-C, D, E, F, G, H (alongside 2b/2c) ─► WP-K
                   R0 (spec) ────┘                                 C3 ─► WP-I (Lua)
                                                                  ─► Phase 5 ship
```
Rough size: about 30 agent runs in total. At most 8 run at once, so it takes about 5 rounds of agents.

## Resolution
Executed 2026-12-21 on branch `claude/gifted-ritchie-71z21h` (commits 53d84a7 … b7ff40a).
- **Features:** harness and self-test (WP-A), safe storage and backups (B), quiz end screen, keyboard dialog and leave guard (C), question count and Practise mistakes (D), Weak spots, Ready markers and stats (E), History paging, filters and delete (F), Domains search (G), Describe chart values and storage line (H), Lua (I), role notes (J), cleanup (K).
- **Worked solutions (3b):** "How to solve" numbered steps and "What to improve" (`js/lib/diagnose.js`, `choiceWhy`); numbered explanations in arithmetic, fractions, everyday maths, engineering, business theory, logic and Code Writing.
- **Difficulty:** every math, science, computing, business, engineering, medical, biology, humanities, logic and music package; CSV fact lists refiled (F1–F3); all role tiers per `031-survey/roles-tier-spec.md` (R1–R5).
- **Final check:** roles 668 runs with 0 problems (parts medium 2, hard 3, expert 3–4); CSV clean; sweep of 2,355 cells × 200 seeds with 0 verify or shape failures (shape failures were 926); audit flags 91 → 72; bundle rebuilt and checked on `file://`; `sw.js` v46.
- Leftovers are in ticket 033.
