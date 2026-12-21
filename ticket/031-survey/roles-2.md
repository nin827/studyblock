# Difficulty survey — batch roles-2 (25 role-only modules, 100 subtopics)

**Summary.** The role ladders are *additive*: medium, hard and expert usually draw the **same scenario** (same stated rules and figures), and each level just asks for more parts (2 → 3 → 4). Expert+ is a different, backwards/judgement scenario. So the main weakness is that the extra part at hard (and sometimes expert) is a **scaffold, an intermediate value the lower level already had to compute silently**, which makes the level longer but not harder (and arguably easier, since the learner is told the sub-step). Code reading was done for hr-manager/payroll, journalist/poll-margin, teacher, software-engineer (ledger tiers), philosopher (header spec). The remaining verdicts come from part labels in the samples and the generator header comments (marked "labels"), so confirm in code before fixing. No INVERTED cell was found, and no numbers-only inflation (ranges are shared across levels). Verified rules held: medium has 2 parts, hard 3, expert 3–4, Expert+ 4.

Counts (100 subtopic rows): OK 74, WEAK 22, WEAK E/E+ 3 (Software Engineer expert is almost Expert+), FLAT 2, INVERTED 0, NUMBERS-ONLY 0.

Top 5 worst: (1) journalist/poll-margin medium→hard FLAT; (2) hr-manager/payroll medium→hard FLAT; (3) software-engineer ledger-check / hot-loop / fx-payout: Expert ≈ Expert+ (same 4 part kinds); (4) network-engineer/log-flags and logistics/pallet-dock medium→hard scaffold; (5) philosopher decision-theory and ballots Expert only a bigger table over Hard's parts.

Generic fix pattern ("scaffold → new idea"): at **hard**, replace the scaffold part with a part that needs a new idea (a verdict against a stated rule, a unit/direction twist, a comparison of two options, or working backwards), and keep the scaffold out of the question, so the learner must find the sub-step. Prefer changing only the part list and a conditional in the hard branch, so medium and expert stay identical per seed (the extra part draws no new rng if it reuses existing draws; if new draws are needed, draw them after the existing ones).

| module/subtopic | verdict | pair(s) | evidence | proposed fix | size | files |
|---|---|---|---|---|---|---|
| hr-manager/payroll | FLAT | med→hard | code: medium = gross, net; hard = same scenario + "overtime hours" part (T−h, just the first line of gross). Same rng draws and rules. | Hard: drop the ot-hours part; ask gross, net, and "deduction as % of overtime pay" or a two-week total (new idea) | S | modules/role-hr-manager/generator.js (genPay) |
| hr-manager/turnover-hiring | OK | | hard adds hires-needed (a new formula) (labels) | | | |
| hr-manager/leave-absence | WEAK | med→hard | hard adds "share of a full-time week (%)" which feeds the pro-rata step, a scaffold (labels) | Hard: part-time with a stated working-days pattern, learner derives the share inside the entitlement part | S | same file |
| hr-manager/pay-review | OK | | hard moves to compa-ratio and band minimum (new concept) | | | |
| insurance-underwriter/premium | OK | | medium factors+discount; hard loading, discount in order, minimum floor | | | |
| insurance-underwriter/loss-ratio | WEAK | med→hard | hard adds combined ratio = loss + expense ratio, one more formula (labels) | Hard: also give a profit-commission or reinsurance %; or ask "premium needed for a target combined ratio" | S | role-insurance-underwriter/generator.js |
| insurance-underwriter/excess-limit | OK | | one loss → three losses + count at limit | | | |
| insurance-underwriter/risk-scorecard | OK | | | | | |
| investigator/timeline | OK | | | | | |
| investigator/statements | OK | | hard adds "if it had been X" counterfactual | | | |
| investigator/record-patterns | WEAK | med→hard | hard adds "% by which recorded amount is off", a trivial ratio (labels) | Hard: a second invoice series or "which two invoices to check first" | S | role-investigator/generator.js |
| investigator/flag-odds | OK | | counts → PPV → rule verdict | | | |
| journalist/claim-check | OK | | | | | |
| journalist/poll-margin | FLAT | med→hard | code: medium = margin + clear lead? (lead taken from the prompt); hard = same two parts + "Plan Red's lead" (a bare subtraction, scaffold). Same draw. | Hard: ask the poll size needed for a target margin of a stated size, or the lead needed to be clear (currently Expert) and move Expert to the two-poll comparison | S | role-journalist/generator.js (genPoll) |
| journalist/page-budget | WEAK | med→hard | hard adds reading time, a single division (labels) | Hard: a % image/ad cut from the space before cutting words | S | same |
| journalist/misleading-average | WEAK | med→hard | hard adds count below the mean (labels) | Hard: outlier effect: "mean if the top salary is removed" (now E+) | S | same |
| linguist/agreement-edit | WEAK | hard→expert | expert still 3 parts; hard Rule and Fix are separate, expert merges them into a segmented choice (labels, header) | Expert: two sentences, which sentence has the wrong word | M | role-linguist/generator.js |
| linguist/readability | OK | | | | | |
| linguist/word-building | WEAK | med→hard | hard adds word class, a recall/label, not a computation (labels) | Hard: apply a spelling rule to a second root | S | same |
| linguist/made-up-language | OK | | | | | |
| logistics-manager/order-quantity | WEAK | med→hard | hard adds orders per year = D ÷ EOQ, a scaffold for the cost part (labels) | Hard: whole-case rounding (now Expert) and move discount to Expert | M | role-logistics-manager/generator.js |
| logistics-manager/safety-stock | OK | | | | | |
| logistics-manager/landed-cost | OK | | | | | |
| logistics-manager/pallet-dock | WEAK | med→hard | hard adds cartons per layer, the scaffold for cartons per pallet (labels) | Hard: carton orientation choice (best layout) | S | same |
| marketing-manager/funnel | WEAK | med→hard→expert | each part is the next stage of the same chain (clicks → trials → paying → cost); pure extension (labels, header) | Hard: stage rate stated as "1 in k" and a drop-off asked; Expert keep cost per customer | M | role-marketing-manager/generator.js |
| marketing-manager/cac-payback | OK | | | | | |
| marketing-manager/roas-budget | OK | | | | | |
| marketing-manager/promo-profit | OK | | | | | |
| mathematician/quality-control | OK | | hard vs expert both 3 parts but different ideas | | | |
| mathematician/claims-pricing | OK | | | | | |
| mathematician/growth-model | OK | | expert-plus 3 parts, but includes inverse and rate | | | |
| mathematician/check-derivation | WEAK | hard→expert | expert 3 parts, only changes the asked final quantity (y at x) (labels) | Expert: derivative-of-a-product error, pick the rule broken | M | role-mathematician/generator.js |
| mechanical-engineer/drive-train | OK | | | | | |
| mechanical-engineer/bolt-shaft | OK | | | | | |
| mechanical-engineer/fit-stackup | OK | | | | | |
| mechanical-engineer/hydraulic-cylinder | OK | | | | | |
| music-theorist/key-chords | OK | | | | | |
| music-theorist/progression | OK | | | | | |
| music-theorist/bar-timing | OK | | | | | |
| music-theorist/transposition | OK | | | | | |
| network-engineer/subnet-plan | OK | | | | | |
| network-engineer/transfer-window | OK | | | | | |
| network-engineer/cipher-decode | OK | | | | | |
| network-engineer/log-flags | WEAK | med→hard | medium: rate + lock verdict; hard adds total and mean (scaffold for rate) (labels) | Hard: uneven buckets and a stated threshold on the busiest bucket | S | role-network-engineer/generator.js |
| nutritionist/label-energy | OK | | | | | |
| nutritionist/label-scale | OK | | | | | |
| nutritionist/activity-energy | WEAK | med→hard | hard adds average energy per minute, one division (labels) | Hard: second session with different MET and compare | S | role-nutritionist/generator.js |
| nutritionist/fluid-volume | OK | | | | | |
| operations-manager/route-timing | OK | | | | | |
| operations-manager/load-planning | WEAK | med→hard | boxes → pallets → trucks is a pure ceiling chain (labels) | Hard: weight limit alongside pallet count (now Expert+) | M | role-operations-manager/generator.js |
| operations-manager/staffing-plan | OK | | | | | |
| operations-manager/stock-reorder | OK | | | | | |
| philosopher/argument-forms | OK | | header: expert = three-statement chain | | | |
| philosopher/truth-tables | OK | | | | | |
| philosopher/decision-theory | WEAK | hard→expert | header: expert = four options, EV, best, maximin = hard's parts on a bigger table | Expert: add minimax regret (now E+) with a tie rule, or a probability-shift question | M | role-philosopher/generator.js |
| philosopher/ballots | WEAK | hard→expert | expert 3 parts (Borda points, plurality, Condorcet) on 3 candidates, same size as hard | Expert: 4 candidates and "who wins if X drops out"; keep IRV in E+ | M | same |
| physicist/launch-motion | WEAK | hard→expert | expert adds max height / KE, one more formula (labels) | Expert: launch from a height, or angle that maximises range | M | role-physicist/generator.js |
| physicist/orbit-signals | OK | | | | | |
| physicist/decay-safety | OK | | | | | |
| physicist/heating-power | OK | | | | | |
| physicist/optics-bench | OK | | | | | |
| pilot/wind-triangle | OK | | | | | |
| pilot/fuel-planning | OK | | | | | |
| pilot/chart-work | OK | | | | | |
| pilot/eta-descent | OK | | | | | |
| project-manager/delay-finish | OK | | | | | |
| project-manager/crash-decision | OK | | | | | |
| project-manager/earned-value | OK | | | | | |
| project-manager/resource-plan | OK | | | | | |
| puzzle-designer/latin-grid | OK | | | | | |
| puzzle-designer/magic-square | OK | | | | | |
| puzzle-designer/code-count | OK | | | | | |
| puzzle-designer/playtest | OK | | | | | |
| retail-manager/footfall-staffing | OK | | | | | |
| retail-manager/markup-margin | OK | | | | | |
| retail-manager/deal-compare | OK | | | | | |
| retail-manager/stock-shrinkage | OK | | | | | |
| ship-navigator/passage-plan | OK | | | | | |
| ship-navigator/set-drift | OK | | | | | |
| ship-navigator/tide-heights | OK | | | | | |
| ship-navigator/closest-approach | OK | | | | | |
| software-engineer/api-endpoint | WEAK | hard→expert | expert 3 parts, hard 3 parts, expert just words the index as binary search (labels) | Expert: add a second index/cost compare | M | role-software-engineer/generator.js |
| software-engineer/ledger-check | WEAK E/E+ | expert→expert-plus | code: expert = same four parts as E+ (SQL, fees, cents, fix choice); only difference is the fixed fee (expert has none) | Expert: drop the fix choice (3 parts, lighter); keep 4 at E+ | S | same |
| software-engineer/hot-loop | WEAK E/E+ | expert→expert-plus | same four parts; E+ answers two complexity choices (time and size) instead of one | Expert: drop upload-time part, keep 3 | S | same |
| software-engineer/fx-payout | WEAK E/E+ | expert→expert-plus | same four parts; only wording/batch figure differs | Expert: drop batch-time part, keep 3 | S | same |
| sports-analyst/race-pace | OK | | | | | |
| sports-analyst/league-table | OK | | | | | |
| sports-analyst/player-stats | OK | | | | | |
| sports-analyst/win-chances | OK | | | | | |
| surveyor/coordinates | OK | | | | | |
| surveyor/traverse-closure | OK | | | | | |
| surveyor/plot-area | OK | | | | | |
| surveyor/levelling | OK | | | | | |
| teacher/mark-equations | WEAK | med→hard | code: same templates; hard adds "value at the end of the first wrong step", a scaffold that tells the learner where to look (header) | Hard: replace with "which later line, if any, is also wrong" or the error type; keep marks at Expert | M | role-teacher/generator.js |
| teacher/mark-fractions | WEAK | med→hard | same | same | | same |
| teacher/diagnose-data | WEAK | med→hard | same | same | | same |
| teacher/diagnose-moles | WEAK | med→hard | same | same | | same |
| travel-agent/itinerary | OK | | | | | |
| travel-agent/packages | OK | | | | | |
| travel-agent/currency | OK | | | | | |
| travel-agent/booking | OK | | | | | |

(Rows marked OK without evidence were judged from part labels, e.g. each level introduces a new formula, a verdict against a stated rule, or a comparison of two options. The `files` column is empty for OK rows. Teacher rows share one fix.)

## Cross-cutting notes
- **One structural cause.** Every role generator draws one scenario and varies only the part list per tier (medium 2 / hard 3 / expert 4 over the same draw). Fixes for hard are therefore small edits to the part-list branch; they keep medium/expert seeds identical as long as no new rng calls are inserted before existing ones.
- **Same file, one agent per module:** each module's generator is a single file, so the 25 modules can be fixed by 25 independent agents; none of the fixes needs a shared lib. Teacher's four subtopics share one tier builder (`build`/`compose`), so fix them together.
- **Scaffold parts also act as hints.** HR payroll's `ot`, journalist's `lead`, teacher's "value at the end of the step" and marketing's stage parts tell the learner the next step; at Medium it has to be done silently, so Hard can feel easier than Medium (a mild inversion in feel, not in numbers).
- **Expert ≈ Expert+ for Software Engineer (3 of 4 subtopics):** the tier builders `genLedgerTier/genLoopTier/genFxTier` share one build with the Expert+ generators; Expert needs to lose a part to be "lighter than expert-plus" as CLAUDE.md requires.
- **Part counts:** several Expert cells have 3 parts (mathematician, philosopher, linguist agreement-edit, api-endpoint), allowed by the spec (3–4), but then the extra weight must come from a harder idea, which in the cases flagged above it does not.
- **Samples:** the sample file has only 2 seeds per level (not 4), no AUTO-FLAG marks, and prompts truncated to ~300 chars, so scenario size could not be compared. Medium/hard/expert samples share the same seeds and scenarios, which is itself evidence for the additive pattern.
- No wrong answers or giveaway distractors were noticed in the samples read. I did not run any code.
