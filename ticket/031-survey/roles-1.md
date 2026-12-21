# Findings: roles-1 (24 role-only modules, 109 subtopic ladders)

**Method/confidence:** all 24 modules' samples (one per tier per subtopic, condensed) were read; generator code was read for the tier-slicing structure in chemist, electrician, hotel-manager, farmer, game-developer, frontend-engineer, event-planner, economist, cloud-engineer (grep of tier branches), not line by line elsewhere. Verdicts for other modules rest on the sample part lists, so treat them as "probable". Tiers are scenario tiers: role Easy draws `medium`, Medium draws `hard`, Hard draws `expert`, Expert = `expert-plus` (see CLAUDE.md). So the `medium` tier is allowed to be modest; the real defect is *hard≈medium* and *expert≈hard*.

**Structural diagnosis (applies to almost every module):** the ladder is built additively with `TIER_PARTS = {medium:2, hard:3, expert:4, expert-plus:4}` over one shared scenario: medium = parts [A,B], hard = [A,B,C] (same numbers, same prompt, + one part), expert = [A,B,C,D]. Expert-plus is a separate reverse/set-up-yourself generator and is generally good (real step up). Problems:
1. **Scaffold padding:** the part added at hard is often an intermediate step the medium part already needed (archaeologist radiocarbon "half-lives passed", chemist titration "amount of HCl", architect plan-scale "longer side", cloud error-budget "total downtime", frontend card width). That gives the learner *more* guidance, not a harder question.
2. **One-liner/yes-no padding:** hard or expert adds a single multiplication, a % of a total just computed, or "Is X within the limit?" read straight off an earlier answer (game-dev ×3, electrician cable-drop, geographer scale-journey, farmer inputs/livestock expert = hard + cost, DBA ×3, hotel ×3). Expert here is not multi-concept.
3. **Medium is Easy-grade arithmetic** in some cells (event-planner seating/transport, historian exhibit-timeline, chef dish-cost, hotel event-quote, electrician fault-finding): fine for a role-Easy scenario but then hard must add a *new idea*, which it usually does not.

Counts (109 ladders): OK 61 · WEAK 44 · FLAT 4 (radiocarbon, plan-scale, titration, fault-finding) · INVERTED 0 · NUMBERS-ONLY 0. (FLAT = hard adds only scaffolding / medium is plain Easy.)

| module/subtopic | verdict | pair(s) | evidence | proposed fix | size | files |
|---|---|---|---|---|---|---|
| accountant/transaction-review | WEAK | hard→expert | expert adds "change in working capital" = often 0 or the amount just posted (no new idea) | replace with a second transaction (e.g. a follow-on payment) and ask the ratio after both, or a "largest transaction the covenant allows" part | S | role-accountant/generator.js |
| accountant/audit-review | OK | | medium days+flag; hard adds current ratio and two-limit check; expert adds area marks + response | – | – | |
| accountant/asset-review | WEAK | medium→hard | hard adds "profit after depreciation" = profit − the depreciation already found | hard: ask for carrying value under a *mid-life* change (e.g. residual revised) or compare SL vs reducing at year N | S | same |
| accountant/break-even-review | OK | | BE + MoS → +MoS% + decision → +target profit | – | | |
| accountant/budget-variance | OK | | flexed rev + price var → price+volume+F/A → flexed profit/total/investigate | – | | |
| aerospace/lift-off | WEAK | medium→hard | hard adds "will it leave the pad?" = T/W > 1, read from the part above | hard: give propellant fraction/mass change or ask thrust needed for 1.3 T/W | S | role-aerospace-engineer |
| aerospace/lift-stall | WEAK | medium→hard | hard replaces q with weight + "can it hold level flight" (compare two numbers) | hard: ask minimum speed / required C_L for level flight | S | same |
| aerospace/rocket-staging | WEAK | medium→hard | hard adds "Does it deliver the Δv needed?" comparison only | hard: ask the mass ratio needed for a stated Δv (inverse) | S | same |
| aerospace/mass-balance | OK | | total+CG → +limits check → fuel burn → move baggage | – | | |
| air-traffic/arrival-spacing | OK | | single pair → chain of pairs/sums → capacity → gate | – | | |
| air-traffic/slot-allocation | OK | | counts/delay → longest/last time → avg+target → closure | – | | |
| air-traffic/in-trail | OK | | closing speed/time → distance/clock → max speed | – | | |
| air-traffic/holding-fuel | WEAK | medium→hard | hard adds "can it hold?" yes/no against fuel | hard: add laps affordable (round down) as in expert but without final reserve | S | role-air-traffic-planner |
| archaeologist/radiocarbon | FLAT | medium→hard | hard adds "half-lives passed" — the step before age (scaffold) | hard: give % left not as a power of ½ pair… instead ask age *and* compare two samples, or move expert's two-sample part down; drop the scaffold | S | role-archaeologist |
| archaeologist/stratigraphy | OK | | order+TPQ → +count later → +date check | – | | |
| archaeologist/trench-finds | WEAK | medium | medium = area, density (two one-step) | medium: add depth → volume or a unit twist (cm→m) | S | same |
| archaeologist/pottery-counts | WEAK | medium | total + % of table (sum, percent) | medium: percent of one fabric among *rims*, or total given as share and ask the count | S | same |
| architect/plan-scale | FLAT | medium→hard | hard adds "real length of the longer side" (scaffold of area) | hard: scale 1:N and a plan length → real area → cost with waste %; remove scaffold | S | role-architect |
| architect/stair-rule | OK | | risers (ceil) + height → +going total → 2R+G rule | – | | |
| architect/daylight-glazing | WEAK | medium→hard | medium window area + % (Easy arithmetic); hard + yes/no vs 15% | medium: windows given as % of one wall; hard: how many windows needed (ceil) | S | same |
| architect/ramp-access | OK | | length + flights → +landings total → site fit | – | | |
| architect/planting-paving | OK | | area/plants → trays → slabs+cost | – | | |
| astronomer/parallax-distance | WEAK | medium | pc then ly = two one-step conversions; hard's year-light-left is a real new idea | medium: parallax given in mas (unit twist) | S | role-astronomer |
| astronomer/magnitudes | OK | | | – | | |
| astronomer/telescope-optics | WEAK | medium→hard | hard adds resolution = 116÷D, a third independent one-step formula | hard: ask limiting magnitude gain or eyepiece choice from a list | S | same |
| astronomer/observing-night | OK | | | – | | |
| biologist/cross-counts | OK | | prob+expected → +chi-square verdict → dihybrid | – | | |
| biologist/hardy-weinberg | OK | | | – | | |
| biologist/field-ecology | OK | | Lincoln–Petersen → density → trophic energy → area needed | trophic part is disconnected from the earlier steps; acceptable | | |
| biologist/growth-diversity | WEAK | medium→hard | hard asks image length of 1 µm = inverse of the same magnification formula | hard: field of view fraction or two magnifications; keep inverse for expert | S | role-biologist |
| biologist/dilution-counts | OK | | expert has 3 parts (allowed 3–4) | – | | |
| business-analyst/sales-review | OK | | growth+Boston → +SQL pick → SQL typed | – | | |
| business-analyst/statement-review | WEAK | expert→E+ | E+ parts list is the same four as expert, with the direction part turned into a 3-column choice | give E+ a genuinely different set-up (e.g. what current-asset change meets the loan test) | M | role-business-analyst |
| business-analyst/investment-case | OK | | payback+decision → +NPV → +sensitivity % | – | | |
| business-analyst/campaign-pricing | WEAK | expert→E+ | E+ is expert with two parts merged into one segmented choice | as above: E+ should work backwards (price/cost that gives a target) | M | same |
| chef/recipe-scaling | OK | | scale+packs → yield % → eggs/batch → stock back-solve | – | | |
| chef/service-timing | OK | | | – | | |
| chef/dish-cost | WEAK | medium | total cost + per portion only | medium: two ingredients or a trim/yield %, per-portion | S | role-chef |
| chef/stock-waste | WEAK | medium; hard→expert | medium = used + cost; expert's "weight wasted" is the intermediate already in hard's % | expert: replace with tolerance/limit verdict (as E+) or target-GP effect | S | same |
| chemist/yield-purity | WEAK | medium→expert | medium = two identical mole divisions; expert adds Mr of the oxide (one add-up) | medium: sample mass + one element mass given → other by difference; expert: percentage composition check | S | role-chemist |
| chemist/titration | FLAT | medium→hard | hard adds "amount of HCl in flask" = same mmol × ratio (restatement) | hard: use a 2:1 acid, or average of three titres, instead of the restated mole step | S | same (genTitr, `keys`) |
| chemist/gas-vessel | OK | | | – | | |
| chemist/batch-cost | OK | | | – | | |
| civil/beam-check | OK | | | – | | |
| civil/tie-rod | OK | | | – | | |
| civil/concrete-batches | OK | | | – | | |
| civil/setting-out | WEAK | medium | % gradient part is 100÷N, independent of length (constant per N) | medium: gradient from rise and length, then % | S | role-civil-engineer |
| civil/pipe-drainage | OK | | | – | | |
| civil/ground-stress | OK | | | – | | |
| cloud/error-budget | WEAK | medium→hard | hard adds "total downtime" (sum of 3 outages) — scaffold of the % part | hard: add a second service in series or a burn-rate question | S | role-cloud-engineer |
| cloud/autoscaling | WEAK | medium→hard | hard adds monthly cost = instances × price × 720 | hard: min-instances rule or off-peak fleet (currently expert) | S | same |
| cloud/cloud-bill | OK | | | – | | |
| cloud/storage-backup | WEAK | medium→hard | hard adds "size at week 6" (scaffold of growth) | hard: percentage growth compounded or retention count | S | same |
| data-analyst/ab-test | WEAK | medium→hard | hard adds B's conversion rate = the step before lift | hard: add significance/min-lift rule or sample size | S | role-data-analyst |
| data-analyst/kpi-review | WEAK | hard→expert | hard adds "which segment added most" (comparison); expert "share" + target yes/no | expert: back-solve the growth needed from one segment | S | same |
| data-analyst/query-outliers | WEAK | hard→expert | expert adds median, which hard's outlier test (2×median) already needs | expert: ask which row the query returns for a changed WHERE | S | same |
| data-analyst/storage-cost | OK | | but expert part "Bytes per ticket = 200" is a giveaway (200 chars × 1 byte) | drop or make 2 bytes/char | S | same |
| data-scientist/classifier-scores | OK | | | – | | |
| data-scientist/model-training | OK | | | – | | |
| data-scientist/experiment-test | OK | | | – | | |
| data-scientist/regression-fit | OK | | | – | | |
| dba/index-scan | OK | | | – | | |
| dba/sizing | WEAK | medium→hard | hard adds table size in GB (one conversion) | hard: add fill-% / index size (expert’s idea) | S | role-database-administrator |
| dba/backup-recovery | WEAK | medium→hard | hard adds a yes/no vs the limit | hard: add log replay or a second plan | S | same |
| dba/pool-replica | WEAK | medium→hard | hard adds "within the server limit?" yes/no | hard: add replicas/total connections | S | same |
| economist/inflation-real | OK | | | – | | |
| economist/elasticity-revenue | WEAK | medium→hard | hard adds "elastic or inelastic?" = elasticity >1 (read off part 1) | hard: ask the new quantity from a stated elasticity | S | role-economist |
| economist/tax-incidence | WEAK | medium→hard | hard adds tax revenue = tax × Q | hard: buyers' share (currently expert) | S | same |
| economist/growth-doubling | OK | | | – | | |
| electrical/power-circuit | OK | | | – | | |
| electrical/battery-energy | OK | | | – | | |
| electrical/register-flags | OK | | | – | | |
| electrical/sensor-data | OK | | | – | | |
| electrician/breaker-load | OK | | | – | | |
| electrician/cable-drop | WEAK | hard→expert | hard = drop % of 230; expert = hard + yes/no vs limit | expert: re-pick cable to meet the limit (as E+ does) | S | role-electrician |
| electrician/fault-finding | FLAT | medium | medium is two series resistors with Ohm's law (Easy topic); hard repeats Electrical Engineer's series+parallel | medium: series + one parallel pair; hard: add a fault/branch current | S | same |
| electrician/running-cost | OK | | | – | | |
| env-scientist/river-mixing | OK | | | – | | |
| env-scientist/carbon-footprint | OK | | | – | | |
| env-scientist/sampling-plan | OK | | | – | | |
| env-scientist/rainfall-runoff | OK | | | – | | |
| event-planner/seating | WEAK | medium | ceil(G/s) + empty seats: Easy | medium: head table or a guest-count change; hard keeps floor area | S | role-event-planner |
| event-planner/run-of-show | OK | | | – | | |
| event-planner/event-budget | OK | | | – | | |
| event-planner/transport | WEAK | medium | coaches (ceil) + empty seats, same as seating | medium: reserve seats (staff) before rounding | S | same |
| farmer/field-yield | OK | | | – | | |
| farmer/inputs | WEAK | hard→expert | expert = hard + cost of bags (one multiplication) | expert: compare two seed rates/costs or add a second field | S | role-farmer |
| farmer/livestock | WEAK | hard→expert | expert = hard + bale cost | expert: add a ration swap (two feeds) | S | same |
| farmer/gross-margin | OK | | | – | | |
| frontend/responsive-layout | WEAK | medium→hard→expert | hard adds card width (scaffold); expert adds rows (ceil) | hard: gap/padding; expert: two breakpoints | S | role-frontend-engineer |
| frontend/page-weight | OK | | | – | | |
| frontend/frame-budget | OK | | | – | | |
| frontend/colour-contrast | OK | | | – | | |
| game-dev/move-collide | WEAK | hard→expert | hard time = frames × 16.67; expert adds yes/no vs 500 ms | expert: add a second wall/bounce or velocity change | S | role-game-developer |
| game-dev/loot-odds | WEAK | medium→hard | hard adds "target met?" yes/no | hard: add the pulls needed for the target | S | same |
| game-dev/xp-curve | WEAK | hard→expert | expert = hard + "within 3 hours?" yes/no | expert: add reaching the level with a bonus-XP rate | S | same |
| game-dev/frame-budget | OK | | | – | | |
| geographer/scale-journey | WEAK | hard→expert | expert = hard + sunset yes/no | expert: add a break or a second leg | S | role-geographer |
| geographer/grid-route | OK | | | – | | |
| geographer/contour-slope | OK | | | – | | |
| geographer/climate-table | WEAK | medium | range + total rainfall = max−min, sum | medium: mean of 12 monthly values or the wettest-minus-driest month | S | same |
| historian/dating-sources | OK | | | – | | |
| historian/calendar-spans | OK | | | – | | |
| historian/object-labels | OK | | | – | | |
| historian/exhibit-timeline | WEAK | medium; hard→expert | medium = sort four years, subtract; hard 1 cm/100 yr; expert yes/no | medium: include a BC year; expert: multiple-scale fit | S | role-historian |
| hotel/occupancy-revpar | WEAK | medium→hard | three one-step definitions (occupancy, ADR, then RevPAR) | hard: change revenue after a rate rise, or occupancy to hit a RevPAR target | S | role-hotel-manager |
| hotel/overbooking | OK | | | – | | |
| hotel/housekeeping | WEAK | medium→hard | hard adds labour cost per room (one division) | hard: add vacant rooms or a second room type | S | same |
| hotel/event-quote | WEAK | medium→hard | medium quote + 50% deposit (trivial); hard profit + % | medium: discount or service charge; keep profit for hard | S | same |


## Cross-cutting notes
- **Shared mechanism, not shared file:** every module has its own `TIER_PARTS` and `keys`/`all.slice()` slicing; there is no shared helper, so fixes are per-module (24 generator.js files, no two agents conflict if split by module).
- **Fix recipe that fits the rules:** keep medium and E+ unchanged; change only the *hard* (and where listed *expert*) part list: replace scaffold/yes-no parts with a part introducing a second concept, drawing no new rng values before the existing ones (append rng draws after the current draws, or reuse drawn values) so medium, E+ and every earlier part stay identical per seed. Hints must not state the new answer.
- Hard and expert depend on the same hard-coded `keys`; where hard drops a medium part (chemist expert drops "na", economist hard drops "real wage level", game-dev hard) the pattern is already established and safe to copy.
- **Yes/no padding:** a verdict part adds at most "read and compare". Prefer verdicts that need an extra computation (a threshold the learner derives) or put them at expert only.
- **Wording bugs seen in samples:** accountant transaction-review "It then the owner paid…" (missing verb); historian object-labels "a **iron sword**" (a/an); cloud-engineer "The **database dump** are", "log archive hold" (agreement); frontend page-weight "within **1 seconds**"; archaeologist radiocarbon expert part "Years between the two plants dying" for a bone-fragment sample (wording says plants); hotel/BA E+ no issue. All trivial S fixes in the respective generators.
- **Giveaway part:** data-analyst storage-cost expert "Bytes per ticket" (200 chars × 1 byte).
- **Overlap:** Electrician fault-finding hard ≈ Electrical Engineer power-circuit hard (series + parallel pair, current, power).
- Spec check: every expert has exactly 4 parts; the spec says "3–4 and lighter than expert-plus", which holds; dilution-counts expert has 3. No expert is harder than its E+ in the samples.
- No CSV/data concerns in this batch (all generator modules).
