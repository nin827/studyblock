# Difficulty survey brief (read-only)

Project: /home/user/studyblock (StudyBlock quiz app; spec in CLAUDE.md, sections "Module contract", "Expert conventions", "Subject notes"). **Do not edit any repo file.** Write only your findings file in /tmp/claude-0/s/175303029039/scratchpad/findings/.

## Problem
The user sees questions where Medium is as easy as Easy (or Hard ≈ Medium). We want a full survey of every level ladder (easy → medium → hard → expert, or medium → hard → expert → expert-plus for role-only modules) so a later execution phase can fix them.

## Rubric (the target)
- **Easy:** one step, small friendly numbers, positive values, the rule/formula is named or obvious.
- **Medium:** two steps, or one twist (negatives, working backwards / inverse, unit conversion, a distractor value, fewer cues).
- **Hard:** three+ steps, or two ideas combined, less scaffolding (formula not named, more choices that are plausible).
- **Expert:** multi-concept, set-up-it-yourself (already the convention; see `modules/algebra/` as reference).
- Bigger numbers alone do **not** make a level harder — EXCEPT where number size is the skill (e.g. Arithmetic column arithmetic, number bases digit length); say so explicitly when you accept it.
- A lower level must never be harder than the next (bigger/messier numbers, more steps) = INVERTED.
- For choice questions: count/plausibility of distractors counts as difficulty.
- Role-only modules: medium = 2 parts, hard = 3, expert 3–4 and lighter than expert-plus (see CLAUDE.md Roles). Check each level is clearly harder than the one below (not only more parts of the same trivial kind).

## Method
1. Read the samples file(s) you were given (4 samples per level per subtopic; "AUTO-FLAG" marks pairs an automated metric thought flat — it has false positives and misses some).
2. For every flagged pair, and for any ladder that looks weak, open the generator source and read the branch for each level (ranges, templates, `kind`s, how many steps). Samples are only 4 seeds — base the verdict on the code.
3. Judge every subtopic ladder, not only flagged ones.

## Output — write `findings/<your-batch>.md`
Start with a one-paragraph summary + counts. Then one table row per subtopic (ALL subtopics, OK ones included, so nothing is missed):

| module/subtopic | verdict | pair(s) | evidence (from code: ranges/templates/steps per level) | proposed fix (concrete: what the weak level should ask instead, per the rubric) | size S/M/L | files |

Verdicts: `OK`, `FLAT` (no real step), `WEAK` (step exists but small), `INVERTED`, `NUMBERS-ONLY-OK` (size is the skill), `NUMBERS-ONLY` (should change).
After the table: a "Cross-cutting notes" list (shared helpers, patterns across modules, anything that would make two fixes touch the same file, CSV/data concerns, bugs you noticed in passing such as wrong answers, giveaway distractors, errors in samples).

Proposed fixes must respect the project rules: generators deterministic from rng; `verify` independent of `generate`; hints never state the answer and use no rng; no rounding half-steps; Expert stays a separate branch. Prefer changing only the weak level, keeping other levels identical per seed (note when a fix can't).

Your final reply to the orchestrator: ≤ 15 lines (counts by verdict, the top 5 worst cells, path of the findings file).
