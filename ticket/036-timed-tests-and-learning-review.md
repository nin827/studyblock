# 036 — Timed tests and learning review

**Status:** resolved after nine iterations

## Timed tests

All scored routes use one deadline set after question generation. Each ordinary question contributes two minutes. Hard runnable code and Hard select-all questions contribute at least three, Expert and journals at least four, and Expert+ five. Multipart questions get at least one minute per part plus one, capped at five minutes. Time is shared freely across the run.

The clock continues during feedback and backgrounding. The last checked answer freezes the clock. Expiry records checked work and marks every unchecked question unanswered, including the current draft. Guided practice remains untimed. History preserves timing and role mix. Retry builds a new test and resets the deadline.

## Delivered in this pass

- Three role mixes, including fully scenario-based runs on Easy through Hard. Expert remains scenario-only.
- A Quality Assurance Engineer role, two specializations each for Cloud Engineer, Frontend Engineer and Journalist, and a Retail Manager restocking case with follow-through credit.
- Reading comprehension, ordering and matching puzzles, missing operands, population standard deviation, and 60 new World Capitals prompts. Geography references include [Africa](https://www.nationsonline.org/oneworld/capitals_africa.htm) and [Oceania](https://www.nationsonline.org/oneworld/capitals_australia.htm).
- Choice-specific feedback for reading, diagnostics for missing operands, deviation and ordering. Review can replay the original seed or look for a new prompt in the same skill. After 20 unsuccessful draws the original is retained.
- Daily review uses the most recent performance per subject, subtopic, difficulty and language. Any miss in a quiz resets the interval. Success moves through 1, 3, 7, 14 and 30 days.
- The developer audit now shows prompt variety, explanation and hint coverage and choice feedback counts. JSON includes option positions before any engine reshuffling.

## Regression checks

Run tools/practice-test.html on a separate localhost origin. The page uses in-memory storage and a simulated clock. It covers elapsed time, expiry during feedback, score persistence, retry, spacing, role mixes and method credit.

The browser sweep of 2,390 generator cells at seeds 1–10 reported no shape, verification or self-grading failures. Its seven heuristic failures were in unchanged questions. Sequences seed 1 uses 29 as a coefficient and Exponents & Logs seed 5 uses 11 as a base. The numeric matches are Coordinate Geometry seed 3 (exact coordinate), Game Probability seed 3 (minimum damage), Architect seeds 3 and 5 (whole window count) and Event Planner seed 8 (whole trips). Keep these checks enabled. The changed generators passed 100 seeds across 77 cells. All 12 active CSV banks loaded cleanly. The role check covered 696 role, specialization and level combinations at two seeds each.

## Initial review findings

The initial difficulty audit flagged 75 of 1,336 adjacent pairs, including 39 role pairs. A follow-up before the final matching and QA adjustments flagged 76 of 1,359 pairs. These are candidates for human review, not proof of equal difficulty. Linear algebraic equations introduce signs even when the wording stays the same. Business Analyst campaign pricing changes the calculation while retaining the same setup. Arithmetic now offers inverse operations separately to keep existing seed replays stable.

1. Review remaining flagged families against the reasoning required. Start with binary and hexadecimal conversions, networking, and the Expert to Expert+ scenario transitions. Compare examples with the same seed before changing difficulty.
2. Continue adding prerequisite links beyond the first five subjects and feedback beyond Code Reviewing.
3. Expand interaction types beyond ordering and matching.
4. Continue the wider catalog proposals and retain the prior archive decisions unless explicitly revisited.
5. Extend accessibility checks to quiz input controls and review distractor plausibility. Keep the current audit separate from factual content review.

## Second iteration

Skill mastery now uses the same two-run readiness rule as the practice grid. Lower-level review is available across subjects, with explicit prerequisite links in Arithmetic, Statistics, Number Bases, Networking and Code Reviewing. Code Reviewing can identify intended vs actual output, misplaced output lines, confusion between totals and final values, and counterexamples to incorrect fixes.

The isolated regression page checked 315 recommendation links across 79 subjects and verified guided prerequisites and question counts. The expanded sweep checks empty choices and tries each generated distractor for unintended credit. It found neither across 2,390 cells at ten seeds each. The same seven heuristic flags remain. A separate Code Reviewing sweep at 30 seeds across 230 combinations passed. Case differences in C# string output are meaningful and remain visible to the normalization audit.

## Third iteration

Retail Manager and Quality Assurance Engineer each offer a five-question case with ten scored parts. The runs share facts across stages, use a 15-minute pooled deadline or untimed Guided practice, and keep each stage independently replayable. The role sweep passed 46 cells at 200 seeds each. The regression page checks replay, fresh variants and exclusion from regular simulations.

## Fourth iteration

Historical source analysis uses fictional archive extracts. Data interpretation introduces grouped completion charts, missing table cells and corrections. Structures now includes beam load charts. The Historian and Data Analyst role mixes incorporate the new subjects. All 320 skill links across 81 subjects passed, as did 696 role combinations at two seeds. A 300-seed sweep across 36 cells flagged 13 possible rounding cases in pre-existing factor-of-safety levels. The medium cable-count rule explicitly rounds up and the hard whole-mass rule explicitly rounds down. All new cells passed. Both chart families expose the series values through SVG labels. Interrupted catalog reads retry once, with separate tests for 404, recovery and persistent failure.

## Fifth iteration

Number Bases and Networking now each include four levels of select-all questions. Hard contributes three minutes, Expert four. Learners can change their choices before checking. A complete set earns one point regardless of selection order. Guided practice keeps an incorrect selection editable. Review and imported history retain option labels. Seven earlier full-catalog flags remain across 2,428 combinations at ten seeds. No new failures appeared.

After revising hints about binary place values, carrying and hex digits, all 36 computing combinations passed at 200 seeds, including every single-option change to the correct set. The practice page verified 322 skill links across 81 subjects, saved selections, retry and named controls. Prerequisite links now extend to Algebra, Calculus, Fractions, Geometry, Probability, Sequences, Structures and Trigonometry. All 696 role combinations passed at two seeds.

## Sixth iteration

The developer audit now expands each pair into the actual prompts, tasks and options sampled at the same seed. With role modules and 30 seeds it flagged 81 of 1,382 pairs. The prompt-length heuristic still flags the tangent derivation even though learners now perform two additional calculations. Keep comparing the work involved.

At seed 7932, Archaeologist moves from reading counts to recovering the total, allocating a ratio and updating shares. Surveyor adds a reverse tolerance calculation. Investigator statements changes the third task to removing a false clue. Review the rest of the Investigator question next because the first two tasks and the last decision repeat. In the original Mathematician derivations, correction and final result coincided at 281 of seeds 1 through 1,000. The new Expert+ scenario asks for signed error and a changed equation, tangent evaluation or variance transformation.

Test Analyst and Release Analyst specialize the QA mix. Expert+ now requires reconciling log rows, scheduling coverage with overlap or separating regressions from repairs. The replaces field in a role-only subtopic redirects new draws for the specified tier, including specializations. Keep the earlier IDs and generators for replay. The comparison tool follows replacements while the sweep checks both versions.

Verification covered 41 combinations at 500 seeds across QA and Mathematician, all 704 role runs at two seeds, and the isolated practice checks. A separate 5,000-seed check per new scenario rejected individual changes to every part. The standalone Release Analyst Expert assessment displayed 25 minutes for five four-part questions.

## Seventh iteration

Investigator now offers two Expert+ replacements. A Case Analyst considers two false lines, relaxes the rule and then revises one line. A Fraud Examiner removes duplicate records, calculates a strict threshold and evaluates two counts. The original transcript-removal task gave 1 in 1,616 of 2,000 draws. With 5,000 seeds the new relaxed-count answers appeared between 1,226 and 1,269 times each. The four records verdicts appeared between 1,222 and 1,277 times each. The new questions use separate IDs for replay. Review stores each part's task and only the explanation for the selected distractor. Older saved attempts still work with their existing labels.

The rounding audit now considers the requested decimal places and trailing zeros. Contextual matches are retained as halfStepContext, including explicit rounding directions, different precision and references in separate clauses. Two newly detected ties (0.625 in Statistics and 2.375 in Forces) now state the tie rule before grading. Three near ties in Shopping and Game Probability now show extra digits. The logarithm and sequence hints no longer show incidental answer values.

The isolated practice checks passed, including export/import of multipart prompts and feedback, role pools, prior seed replay and signed ties. The Investigator sweep passed 18 cells at 500 seeds and 20 role combinations at 30 seeds. The final catalog sweep passed 2,434 cells at ten seeds. It retained 143 rounding context matches, 255 choice hint matches, 51 constant hint matches and 40 normalized choice matches for review. All 704 role combinations passed at two seeds. The standalone Expert run displayed 25 minutes for five scenarios and explained a three-out-of-four score.

## Eighth iteration

The 40 normalized-choice warnings in the ten-seed run covered 11 groups with meaningful letter case. Keep the values and grading intact. Quiz options now distinguish upper and lower case, including segmented options, alternate choice mode and mixed-case letter positions for screen readers. Enter on help, links and disclosures preserves the current answer. Alt+T updates the live region without moving focus. The minute and 15-second warnings persist across questions.

The browser regression checks cover seven answer-control families, guided part hint names, review, and the pooled deadline through expiry on whole-subject, mix, case, Expert role and four-level mistake routes. On a live characters question the browser exposed distinct names for q and Q. The Alt+T status changed without selecting an answer, and keyboard help closed with the selection intact. Screen reader audio was not tested.

## Ninth iteration

The 30-seed audit flagged 79 of 1,382 difficulty comparisons. Reviewing the examples showed why similar wording can hide additional work. Networking moves from mask length to host counts, timelines require relative dates, and Boolean tables move from one output to counting all eight rows. Role examples include a per-transaction minimum charge in ledger checks and a derivative in growth models. Compare the tasks and data before changing a flagged pair.

Two genuine shortcuts were removed. Medium missing-cell problems now require deriving a subtotal first. Hard bracket equations with a zero right side now require rearrangement while keeping their roots. Earlier attempts retain the displayed totals and equations. Simultaneous equation hints now explain the operations and exact decimal roots use an equals sign.

Question comparisons include visual data, checklist content and multipart tasks. Similar practice can now find new tables even when the instructions repeat. The comparison tool displays the tables and counted 30 distinct datasets in 30 draws at each of Easy and Medium.

Browser checks passed for practice, expiry, fresh questions and legacy replay. Algebra and Data Interpretation passed 15 combinations at 500 seeds with no warnings. The full sweep passed 2,434 combinations at ten seeds with the same informational categories as iteration seven. All 704 role combinations passed at two seeds. The CSV audit covered 12 banks. The rebuilt standalone Medium table quiz opened with 20 minutes for ten questions.
