# Role scenario tiers: fix spec (ticket 031, package R0)

This spec covers the role-only modules (`modules/role-*`, 51 folders). It is based on `roles-1.md` and `roles-2.md`, and on reading each generator. Every non-OK subtopic in the surveys is specified below, along with three that the surveys passed but the code shows to be weak: accountant/asset-review, data-analyst/storage-cost (a giveaway) and software-engineer/api-endpoint.

Tier names here are the **scenario tiers**: `medium` is drawn by role Easy, `hard` by role Medium, `expert` by role Hard, and `expert-plus` by role Expert. **Expert+ is never changed** in this ticket.

## General rules for implementers

1. **Part counts follow `TIER_PARTS`.** Medium has 2 parts, hard 3, and expert 3–4 (the module's own `TIER_PARTS` value; leave it as it is). Expert+ has 4.
   - If a spec below changes an expert count, also change `TIER_PARTS.expert` and the module's header comment.
2. **Ids and `given`.**
   - Part ids are lowercase and match `^[a-z0-9-]+$`.
   - Each part id appears once per question.
   - `given` has at most 8 rows. Each row is a number that is stated in the prompt, never an answer or an intermediate value.
3. **Harder, not longer.** A new part needs a new idea. It must never be:
   - a sub-step that an earlier part already needed;
   - a one-line read-off;
   - a yes/no taken straight from an earlier answer.
   Expert must be heavier than hard and lighter than Expert+, and must never ask the same set of parts as Expert+.
4. **Rounding.**
   - Every part states its rounding.
   - No answer may sit on a half-step: use the module's `nearHalf`, `stableOk`, `fracOk` or `isEx` checks, or redraw.
   - Chained parts must give the same answer when worked from a rounded earlier answer (`stableOk`), or the prompt must say "work from the figures, not a rounded answer".
   - Round-up and round-down parts redraw when the raw value is within 0.02 of a whole number (`fracOk`).
5. **`verify` stays independent.**
   - Recompute each new part by a different route: substitution, brute force, the inverse relation, or a loop instead of a closed form.
   - Never call the generator's helpers that produced the answer.
   - Re-check every redraw condition (uniqueness, not-near-half) on the shown figures.
6. **Determinism.**
   - Only the tiers you change may change per seed. Fingerprint every tier of every subtopic in the module before and after, and expect identical prompts, parts and answers in the tiers you did not touch.
   - **New rng draws** go *inside the changed tier's branch*, after every draw that branch already makes. That way the other tiers and the shared draws stay identical.
   - Never move a draw out of a shared prefix.
   - "Unused" draws kept for seed stability (for example nutritionist's `rng.pick([150, …])`) stay.
   - Hints and explanations use no rng.
7. **Hints** never state an answer. For a new part they say which quantity to combine, in words. The `hints` array (2 lines) is updated when the tier's part list changes.
8. **Conventions.** Every new rule is stated in the prompt "for this exercise". Use made-up figures and generic `$`. If a role convention in CLAUDE.md changes, report it to the main session instead of editing the docs.
9. **Acceptance (per package).**
   - The harness `roles` mode builds every role and subrole at every level with no warnings.
   - Part counts follow TIER_PARTS.
   - 200 seeds per changed cell pass `verify` with the generator's own answers.
   - No hint contains an answer value. Check this by string search for the formatted answer.
   - Untouched cells are identical by fingerprint.

## Wording bugs (fix in the owning package)

| Module | Where | Bug | Fix |
|---|---|---|---|
| accountant | transaction-review prompt, `It then ${TX.text}` | "It then the owner paid …" | "Then ${TX.text}" (start the sentence with "Then") |
| archaeologist | radiocarbon gap part | "Years between the two plants dying" (samples are not always plants) | "Years between the deaths of the two samples' living things" or "between the two samples' dates" |
| cloud-engineer | storage-backup `DATASETS` | "The database dump are", "log archive hold" | Give each dataset a verb form (`{ name, is: "is"/"are", holds: "holds"/"hold" }`) and use it |
| frontend-engineer | page-weight | "within 1 seconds" | Make the word singular when the value is 1 |
| historian | object-labels, line ~307 `a **${obj}**` | "a **iron sword**" | Add an `aOrAn(word)` helper, decided by the first letter of the object name |
| data-analyst | storage-cost expert | `head === 0` makes the fit/headroom part a giveaway | Redraw when `head === 0` (see below) |

## Per-subtopic specs

Format for each subtopic: **Now** (parts per tier, from the code), **Problem**, **New**, **Verify**, **Hints**, **Prompt**, **Size**. Tiers not listed are unchanged.

---

### R1

#### accountant / transaction-review (expert): size S
- **Now:**
  - hard: journal, ratio, covenant.
  - expert: journal, ratio, wc, covenant.
  - The `wc` part (working capital) is a subtraction the ratio already needed.
- **Problem:** expert's extra part is a scaffold.
- **New expert:** journal, ratio, **headroom**, covenant.
  - `headroom`: "How much more cash could leave the business (positive) or must come in (negative) before the current ratio sits exactly on the covenant limit of R? (whole $)".
  - Formula: caAfter − R × clAfter (cash leaving lowers current assets only). Signed whole dollars.
  - No new rng. Redraw if the value is not a whole number, or if it is 0.
- **Verify:** solve (caAfter − h) ÷ clAfter = R for h by substitution: check that (caAfter − ans) / clAfter equals R within 1e-9.
- **Hint:** "Cash leaving reduces current assets but not current liabilities; find the assets that give exactly the limit."
- **Prompt:** state the signed-answer rule. Fix the "It then" wording bug here.

#### accountant / asset-review (hard): size M (judged weak from the code)
- **Now:** hard asks dep, cv and profit. `profit` is P − D, a one-liner.
- **New hard:** dep, cv, **revised**.
  - `revised`: "At the start of year n+1 the residual value is revised to $res2. What is the new yearly depreciation charge (straight line over the remaining L − n years, whole $)?"
  - Formula: (cv − res2) ÷ (L − n).
  - New hard-only draw, made after the existing ones: `res2 = 1000 × rng.int(0, 6)`, with res2 ≠ res. Loop until the result is a whole, positive number with res2 < cv.
  - Drop the profit sentence from the hard prompt.
- **Verify:** rebuild the carrying value year by year with a loop, then check revised × (L − n) + res2 = cv.
- **Hint:** "Spread what is left to depreciate over the years that remain."

#### aerospace-engineer / lift-off (hard): size S
- **Now:** hard has a yes/no ("Can it lift off?") taken from the T/W just computed.
- **New hard:** replace the yes/no with **maxmass**: "Largest lift-off mass that keeps thrust-to-weight at least 1.2 (kg, round down)".
  - Formula: floor(T × 1000 ÷ (1.2 × 9.81)).
  - State the 1.2 rule. Redraw with `fracOk`.
- **Verify:** check maxmass × 9.81 × 1.2 ≤ T × 1000 < (maxmass + 1) × 9.81 × 1.2.
- **Hint:** "Weight = mass × g; find the mass whose weight is the thrust divided by 1.2."

#### aerospace-engineer / lift-stall (hard): size S
- **Now:** hard asks lift, weight and a yes/no ("Is lift enough?").
- **New hard:** lift, weight, **clreq**.
  - `clreq`: "Lift coefficient needed for level flight at this speed (2 dp)".
  - Formula: W ÷ (q S), with q = ½ρv².
  - Use `nearHalf(·, 2)`.
  - Note: Expert+ also works with C_L. This is accepted because here it is a single forward solve; flag it to the main session.
- **Verify:** check ½ × 1.2 × v² × S × clreq ≈ W within the rounding band.

#### aerospace-engineer / rocket-staging (hard): size S
- **Now:** hard has a yes/no ("Reaches orbit Δv?").
- **New hard:** replace it with **dvpay**: "Δv if the payload is k t heavier (m/s, whole)".
  - Formula: v_e ln((m0 + k) ÷ (mf + k)).
  - New hard-only draw: k = 5 × rng.int(1, 4). Use `nearHalf`.
- **Verify:** exponentiate: check that m0 + k ≈ (mf + k) × e^(dvpay ÷ v_e) within the tolerance.

#### air-traffic-planner / holding-fuel (hard): size S
- **Now:** hard has a yes/no ("Enough fuel?").
- **New hard:** replace it with **spare**: "Fuel above the final reserve on landing (kg, negative if short)".
  - Formula: F0 − fuel − A − Rf.
  - Redraw if spare = 0.
- **Verify:** add up the burn per lap with a loop and subtract.

#### archaeologist / radiocarbon (hard, expert): size M
- **Now:**
  - hard: halves, age, year.
  - expert: age, year, B%, gap (two samples, B given as %).
  - `halves` is a scaffold.
- **New hard:** age, year, **gap**. This uses the two-sample setup, with sample B given as a % of modern carbon (the current expert prompt).
- **New expert:** keeps 4 parts (age, year, ageb, gap), but sample B is given as a **count rate**: "B gives c counts per minute; a modern sample gives S counts per minute".
  - S is a new expert-only pick from [13.6, 14, 15.2, 16].
  - c = S × pctB ÷ 100, shown to 1 dp. Redraw unless it is exact to 1 dp.
- **Verify:** the B fraction is c ÷ S; the number of whole half-lives comes from the halving loop.
- **Prompt:** "counts per minute are proportional to the carbon-14 left". Fix the "plants dying" wording bug here.

#### archaeologist / trench-finds (medium): size S
- **Change:** give the trench dimensions in **cm** (L × 100 cm by W × 100 cm); answers stay in m². Prompt only, so the answers are unchanged per seed.
- **Prompt:** "1 m = 100 cm".
- **Hint:** "Convert to metres before multiplying."

#### archaeologist / pottery-counts (medium): size S
- **Now:** medium asks total and pct, read straight from the table.
- **New medium:** the table shows "?" for fabric c, and the prompt gives the total T.
  - Parts: **missing** (T − Σ others) and **pct**.
  - Same draws; the prompt shows the total instead of fabric c's count.
- **Verify:** Σ of all counts = T.

#### architect / plan-scale (hard): size M
- **Now:** hard asks area, len and cost. `len` is a scale read-off.
- **New hard:** area, **packs**, cost.
  - Packs of flooring cover `cover` m² each, with a waste allowance w%.
  - packs = ceil(area × (1 + w/100) ÷ cover).
  - cost = packs × (r × cover), where r is the existing per-m² price; the price is now quoted per pack.
  - New hard-only draws: w from [5, 10] and cover from [1.5, 2, 2.5]. Redraw with `fracOk` on the value before the ceil.
- **Verify:** check (packs − 1) × cover < area × (1 + w/100) ≤ packs × cover.

#### architect / daylight-glazing (hard): size S
- **Now:** hard has a yes/no ("Meets the minimum?").
- **New hard:** replace it with **extra**: "Extra window area needed to reach p% of the floor area (m², 2 dp)".
  - Formula: p × F ÷ 100 − G.
  - Hard always draws a glazing % below p (redraw otherwise). Use `nearHalf`.
- **Verify:** check (G + extra) ÷ F × 100 ≈ p.

#### astronomer / parallax-distance (medium, hard): size S
- **Change:** state the parallax in **milliarcseconds** (an integer 40–500), with "1″ = 1000 mas" stated. Prompt only, plus the matching hint.

#### astronomer / telescope-optics (hard): size S
- **Now:** hard asks mag, gather and res. `res` is 116 ÷ D, a one-liner.
- **New hard:** mag, gather, **eyepiece**.
  - `eyepiece`: "Longest eyepiece focal length that keeps the exit pupil at most 7 mm (mm, 1 dp)".
  - Formula: 7F ÷ D.
  - State "exit pupil = aperture ÷ magnification". Use `nearHalf`.
- **Verify:** check D ÷ (F ÷ eyepiece) ≤ 7 + tolerance.

#### biologist / growth-diversity, microscopy path (hard): size S
- **Now:** hard asks real size, mag and `bimg`. `bimg` is a multiply-back scaffold.
- **New hard:** replace `bimg` with **cells2**: "How many whole cells fit across the field at the next objective (round down)".
  - Field at M2 = D × 1000 × mag ÷ M2, where M2 is the next value in [40, 100, 400, 1000]. Redraw when mag = 1000.
  - No new rng. Use `fracOk`.
  - The culture path is OK; leave it.
- **Verify:** compute the field diameter by proportion, then check the floor.

### R2

#### business-analyst / statement-review (expert): size M
- **Now:** expert's `trend` part is a read-off.
- **New expert:** replace `trend` with **borrow**: "Extra long-term borrowing the gearing limit still allows (whole $, negative if already over)".
  - Formula: floor(gLimit × eq ÷ (100 − gLimit)) − ncl, with gearing = ncl ÷ (ncl + eq).
- **Verify:** check (ncl + borrow) ÷ (ncl + borrow + eq) ≤ gLimit/100, and that one dollar more breaks the limit.
- **Main-session question:** this expert stays close to Expert+ in weight.

#### business-analyst / campaign-pricing (expert): size S
- **Now:** expert's `gap` part is a subtraction.
- **New expert:** segment, stage, **match**, plan.
  - `match`: "Plan P price per unit that gives the same total contribution as Plan S ($, 2 dp)".
  - Formula: v + cS ÷ uP.
  - Use `nearHalf`.
- **Verify:** check (match − v) × uP ≈ cS.

#### chef / dish-cost: reclassify medium as **OK**
- It has 3–4 ingredients, a g → kg conversion and two steps. No change.

#### chef / stock-waste (expert): size S
- **Now:** expert asks used, wp, wc and waste. `waste` is a scaffold.
- **Medium:** reclassify as OK.
- **New expert:** used, wp, wc, **lost**.
  - `lost`: "Whole portions of g grams the wasted stock could have made (round down)".
  - Formula: floor(wasteKg × 1000 ÷ g). Use `fracOk`.

#### chemist / yield-purity (expert, both paths): size M
- **genEmpirical expert:** replace `mr` with **moles**: "Moles of the oxide formula units in S g (3 dp)" = S ÷ Mr. Use `nearHalf(·, 3)`.
- **genYield expert:** replace the yes/no with **need**: "Mass of reactant needed for 50.0 g of product at this percentage yield (g, 1 dp)".
  - Formula: 50 ÷ (yp/100) ÷ (k × Mp) × Mr.
  - Use `stableOk`.
- **Verify:** run the chain forwards from the answer.

#### chemist / titration (hard): size M
- **Now:** hard asks na, acid and conc. `na` is a scaffold.
- **New hard:** **titre**, acid, conc.
  - The prompt shows a rough titre of V + d (d from 0.4–1.5 in steps of 0.1) and two concordant titres, V − 0.05 and V + 0.05.
  - `titre`: "Mean of the concordant titres (cm³, 2 dp)" = V.
  - acid and conc are then worked from the mean titre.
  - New hard-only draws are made after the existing ones.
  - Stated rule: "use the mean of the titres that agree within 0.10 cm³".
- **Verify:** choose the concordant set by brute force over the three titres.

#### civil-engineer / setting-out (medium): size S
- **New medium:** give the rise and the length. Parts:
  - **n**: "1 in N" = L ÷ rise;
  - **pct**: the % gradient.
- No new rng. Redraw unless N is whole.

#### cloud-engineer / error-budget (hard, expert): size M
- **Hard:** drop `total`. Add **projected**: "Budget used by the end of the month if the burn continues at this rate (%, 1 dp)" = burned × 30 ÷ k.
  - k is a new draw from [10, 12, 15, 18, 20] ("in the first k days").
- **Expert:** allowed, burned, projected, freeze. Freeze is judged on the projection (freeze if the projection is > 100%).
- **Verify:** compute the daily burn and project it with a loop.

#### cloud-engineer / autoscaling (hard): size S
- **New hard:** replace `cost` with **spike**: "Extra instances needed for an X% traffic spike".
  - Formula: ceil(R(1 + X/100) ÷ usable) − n.
  - X is a new hard-only draw from [10, 20, 25, 30, 50]. Use `fracOk`.

#### cloud-engineer / storage-backup (hard): size S
- **New hard:** replace `sz` with **grown**: "Size after W weeks if it grows x% of its current size each week (GB, 1 dp)" = S(1 + x/100)^W. Use `nearHalf`.
- Fix the DATASETS verb-agreement bug here.

#### data-analyst / ab-test (hard, expert): size S
- **Now:**
  - hard: rateb, lift, decision;
  - expert: rateb, lift, extra, decision.
  - `rateb` is a scaffold.
- **New:**
  - hard: lift, **rel**, decision;
  - expert: lift, rel, extra, decision.
  - `rel` is the relative lift % = (rateB − rateA) ÷ rateA × 100, 1 dp. It must be added to `all` *after* the existing `segPart(rng, …)` call, so the rng order is unchanged. Add a `safeAt` check.

#### data-analyst / kpi-review (expert): size S
- **New expert:** replace `met` with **flat**: "Total growth if segment i had stayed flat (%, 1 dp)".
  - Formula: (T1 − Δi − T0) ÷ T0 × 100.
  - Use `safeAt`.

#### data-analyst / query-outliers (expert): size S
- **New expert:** rows, **orrows**, mean, outlier.
  - `orrows`: "Rows returned if the AND were OR".
  - Redraw when orrows equals rows.

#### data-analyst / storage-cost (expert): size S
- Fix the giveaway: redraw when `head === 0`.

#### database-administrator / sizing (hard): size S
- **New hard:** rpp, tbl, **saved**.
  - `saved`: "GB saved if pages were filled to 100%" (2 dp), with 1 GB = 10⁹ bytes.
  - Needs `fracIn` checks on both page counts.

#### database-administrator / backup-recovery (hard): size S
- **New hard:** replace the yes/no with **maxinc**: "Most incremental backups in the chain (0–6) that still meet the L-minute restore limit".
  - Redraw unless the limit falls at least 2 minutes away from every chain length's restore time.

#### database-administrator / pool-replica (hard): size S
- **New hard:** replace the yes/no with **peak**: "Largest peak queries per second the connection limit supports".
  - Formula: floor(L × u/100 ÷ (t/1000)).
  - Use `fracOk`.

### R3

#### economist / elasticity-revenue (hard): size S
- **New hard:** replace `kind` with **q3**: "Predicted weekly sales at P3 = P2 + d, using E rounded to 2 dp and the simple percentage method (whole units)".
  - Formula: Q3 = Q2(1 − E × d ÷ P2).
  - d is drawn from the existing price step.

#### economist / tax-incidence (hard, expert): size S
- **New:**
  - hard: pbuy, qty, share;
  - expert: pbuy, qty, share, **dwl** = ½ × t × ΔQ ($, 2 dp, formula stated).

#### electrician / cable-drop (expert): size M
- **New expert:** replace the yes/no with **cab2**: "Smallest cable in the table that also keeps the drop within lim%" (choice part).
  - Its choices need a new rng shuffle, made after the existing draws.

#### electrician / fault-finding (medium, hard, expert): size M
- **Medium:** use the R1 + (R2 ‖ R3) circuit. Parts: rt, i.
- **Hard:** i, vp, **i2**.
- **Expert:** i, vp, i2, **iopen** = V ÷ (r1 + a), with R3 open.

#### event-planner / seating (medium): size S
- Add a head table for H guests. H is a new medium-only draw.

#### event-planner / transport (medium): size S
- Coaches keep k staff seats, so fewer seats are free for guests. k ∈ {1, 2} is a new draw.

#### farmer / inputs (expert): size S
- **New expert:** rate, bags, cost, **saving** compared with a second bag size B2 at price p2. B2 and p2 are new expert draws.

#### farmer / livestock (expert): size S
- **New expert:** daily, bales, cost, **days2** = floor(bales × B ÷ (H × r2)) at a winter ration r2. r2 is a new draw.

#### frontend-engineer / responsive-layout (hard, expert): size M
- **Hard:** container, fit, **maxgap** = floor((C − (n+1) × card) ÷ n). Redraw if (n+1) × card > C.
- **Expert:** container, fit, **fit2** (at a smaller window W2, a new draw), **rows2**.
- Fix the page-weight "1 seconds" bug here.

#### game-developer / move-collide (expert): size S
- **New expert:** replace `ok` with **overshoot** = x0 + fr × vx − W (2 dp).

#### game-developer / loot-odds (hard): size S
- **New hard:** replace `okT` with **two**: P(at least two rares) = 1 − qⁿ − n p qⁿ⁻¹ (%, 1 dp).

#### game-developer / xp-curve (expert): size S
- **New expert:** replace `ok` with **saved**: hours saved by a +B% XP booster. B is a new expert draw.

#### geographer / scale-journey (expert): size S
- **New expert:** replace the sunset yes/no with **avg**: average speed over the whole trip including the stay = 2 × km ÷ (total minutes ÷ 60) (km/h, 1 dp).

#### geographer / climate-table (hard): size S
- **Medium:** reclassify as OK (it has negatives).
- **New hard:** replace the `dry` read-off with **summer**: "Share of annual rain falling in Jun–Aug (%, 1 dp)".

#### historian / exhibit-timeline (medium, expert): size M
- **Medium:** force at least one BC event and one AD event.
- **Expert:** replace `fits` with **scale**: "The most detailed scale from the SCALES list that fits a W cm panel" (choice, in fixed ascending order).
- Fix the "a **iron sword**" bug in object-labels here.

#### project-manager, puzzle-designer: OK. No work.

### R4

#### hotel-manager / occupancy-revpar (hard): size S
- **New hard:** occ, adr, **revpar2**: next night's RevPAR when ADR rises d% and k fewer rooms sell. d and k are new hard draws.

#### hotel-manager / housekeeping (hard): size S
- **New hard:** replace cost per room with **ot**: overtime minutes if only need − 1 attendants are rostered = total − (need − 1) × H.

#### hotel-manager / event-quote (medium): size S
- **New medium:** quote with a d% discount on the per-head price only, plus the deposit. d is a new draw made after `dep`.

#### hr-manager / payroll (hard, expert): size M
- **Hard:** gross, net, **otneed**: the overtime hours needed to reach a target gross, using a new hard-only draw e′ ≠ e.
- **Expert:** gross, net, otneed, crew.

#### hr-manager / leave-absence (hard): size M
- **New hard:** ent, left, **used%**.
  - `ent` has a mid-year pattern change: k days a week for the first m1 months, then k2. It is rounded once to a half day. k2 and m1 are new draws.
  - used% = taken ÷ entR × 100 (1 dp).

#### insurance-underwriter / loss-ratio (hard, expert): size S
- **Hard:** cost, lossratio, **result** ($). Use `isEx` on the expenses.
- **Expert:** lossratio, combined, result, **maxclaims** = floor((prem − expenses) ÷ C).

#### investigator / record-patterns (hard): size S
- **New hard:** replace `pct` with **owed**: the total that should have been paid = N(a0 + a_last) ÷ 2.

#### journalist / poll-margin (hard, expert): size S
- **Now:**
  - medium: moe, clear;
  - hard: lead, moe, clear (`lead` is a bare subtraction);
  - expert: moe, clear, need, extra (`extra` = need − n, a one-liner).
- **New hard:** moe, clear, **minlead**.
  - `minlead`: "Smallest whole-point lead that would count as clear at this poll size".
  - Formula: floor(2 × moe) + 1, under the rule "clear only above twice the margin".
  - Redraw when 2 × moe is within 0.02 of a whole number.
- **New expert:** moe, clear, minlead, need. Drop `extra`.
- **Verify:** check minlead > 2 × 100/√n and minlead − 1 ≤ 2 × 100/√n.
- **Hint:** "Twice the margin is the bar; the lead has to be above it, in whole points."

#### journalist / page-budget (hard, expert): size S
- **Now:**
  - hard: space, cut, read;
  - expert: + news.
  - `read` is one division.
- **New hard:** space, cut, **nopic**.
  - The page also carries a picture taking P% of the column space. P is a new hard draw from [10, 15, 20, 25], drawn after `cut`, with C × W × P/100 whole.
  - Space for text = C × W − picture − R.
  - `nopic`: "Words that would still have to be cut if the picture were dropped (0 if the story would fit)" = max(0, L − (C × W − R)).
  - Redraw when that value equals 0 exactly at the boundary (L = C × W − R).
- **New expert:** space, cut, nopic, news. The `wpm` draw stays where it is, so the time-zone draws are unchanged.
- **Verify:** recompute both layouts word by word from the stated figures.

#### journalist / misleading-average (hard, expert): size S
- **Now:**
  - hard: mean, median, below;
  - expert: mean, median, below, which.
- **New hard:** mean, median, **drop**.
  - `drop`: "How far (in $ thousands) the highest salary would have to fall for the mean to equal the median".
  - Formula: total − n × median (a whole number). Check that it is less than top − max(others).
- **New expert:** mean, median, drop, which.
- **Verify:** recompute the mean of the list with top − drop and check that it equals the median.

#### linguist / agreement-edit (expert): size M
- **Now:** expert asks word, fix, rulefix (segmented choice). Expert+ asks sent, word, fix, rulefix.
- **New expert (4 parts):** word, fix, rulefix, **ctl**.
  - `ctl`: "Which word decides the correct form?" A choice of word numbers, built like `wordChoices`.
  - Each builder returns `ctl`, the index of the controlling word:
    - sv: the head noun of the subject (not the attractor);
    - tn: the time word or phrase head;
    - dm: the noun;
    - pr: the subject noun;
    - ap/its: the owner noun.
  - Redraw if the controller is ambiguous.
  - Set `TIER_PARTS.expert = 4`.
- **Verify:** an independent controller finder, as a rule table per builder kind.
- **Hint:** "Find the word the faulty word has to agree with; words in between do not count."

#### linguist / word-building (hard, expert): size M
- **Now:**
  - hard: word, meaning, pos (`pos` is a label read-off);
  - expert: word (spelling rule), meaning, pos, letters (`letters` is a count).
- **New hard:** word, meaning, **word2**.
  - SPELL is now stated in the hard prompt too.
  - `word2`: "Using the same suffix, build the word from the root R2 (apply the spelling rules)".
  - R2 is a new hard-only draw from the roots whose join with that suffix triggers a spelling change. Redraw if the hard candidate has no suffix.
- **New expert:** word, meaning, pos, **word2**. Here R2 takes the same prefix and suffix, and must trigger a *different* spelling rule from the main word's.
- **Verify:** apply the spelling rules with a second, independent rule implementation.

#### logistics-manager / order-quantity (hard): size S
- **Now:** hard asks eoq, n, tc. `n` (D ÷ Q) is a scaffold.
- **New hard:** eoq, tc, **saving**.
  - `saving`: "Yearly saving compared with the current habit of ordering once a month (12 equal orders), $ 2 dp".
  - Formula: (12S + (D/12) × H/2) − tc.
  - No new rng. Redraw unless the saving is exact to the cent and at least $1.
- **Verify:** compute both costs from the cost formula with a loop over the order counts.
- Expert (case rounding) is unchanged.

#### logistics-manager / pallet-dock (hard): size S
- **Now:** hard asks layer, pal, pals. `layer` is a scaffold.
- **New hard:** pal, **turned**, pals.
  - `turned`: "Cartons on a full pallet if every carton is turned a quarter turn (length along the 100 cm side)" = floor(100/l) × floor(120/w) × layers.
  - `pals`: "Pallets needed using the better of the two layouts (round up)".
  - Redraw when turned equals pp. The prompt says the quarter turn is allowed for this part.

#### marketing-manager / funnel (hard, expert): size M
- **Now:**
  - medium: clicks, trials;
  - hard: + buyers;
  - expert: + cost per customer.
  - This is a pure chain.
- **New hard:** clicks, buyers, **rate2**.
  - `rate2`: "Trial-to-paid rate needed to win the same number of paying customers with C% fewer ad views (%, 1 dp)" = b × I ÷ (I(1 − C/100)).
  - C is a new hard draw from [10, 20, 25, 40]. Redraw if the rate is above 100 or near a half-step.
- **New expert:** clicks, buyers, cost, **cpmmax**.
  - `cpmmax`: "Most the campaign could pay per 1,000 ad views for each paying customer's first-month margin of $m to cover it ($, 2 dp)" = m × buyers ÷ (I/1000).
  - m is a new expert draw from M_LIST.
- **Verify:** run the funnel forwards with the candidate rate and price.

### R5

#### mathematician / check-derivation (expert): size M
- **Now:** expert asks step, fix, final, on a line fitted through two points. That is the same part set as hard.
- **New expert (4 parts):** step, fix, final, **xat**.
  - `xat`: "Using the correct line, the x-value at which y = Y4 (whole number)".
  - x4 is a new expert-only draw from −8..10, not equal to x1, x2 or x3; Y4 = m × x4 + q.
  - Set `TIER_PARTS.expert = 4`.
- **Verify:** use the two-point form to check that Y4 at x = xat holds.

#### network-engineer / log-flags (hard): size S
- **Now:** hard asks total, mean, lock. `total` is a scaffold.
- **New hard:** mean, **window**, lock.
  - `window`: "Most failures in any two consecutive minutes".
  - New rule for lock: "locks when the mean is more than T **or** any two consecutive minutes hold more than 3T".
  - Redraw when the window is within 1 of 3T or the mean is within 0.4 of T.
- **Verify:** brute-force all four windows.

#### nutritionist / activity-energy (hard, expert): size S
- **Now:**
  - hard: kcal, kj, kpm;
  - expert: + cmp.
  - `kpm` is one division.
- **New hard:** kcal, kj, **match**.
  - `match`: "Minutes of session B's activity (MET bM) that use the same energy as session A (whole minutes, nearest)" = kcal × 60 ÷ (bM × kg).
  - This uses the existing draws; the B sentence is now shown at hard.
- **New expert:** kcal, kj, match, **weekly**.
  - `weekly`: "Sessions of A needed in a week to reach X kJ (round up)".
  - X is a new expert draw, a multiple of 500 from 4000–12000. Use `fracOk`.
- Medium is unchanged. Keep the "unused" draw.

#### operations-manager / load-planning (hard, expert): size S
- **Now:**
  - hard: boxes, pallets, trucks;
  - expert: + cpu.
- **New hard:** pallets, trucks, **spare**.
  - `spare`: "Extra units that would still fit in the trucks already needed" = trucks × q × p × b − N.
- **New expert:** pallets, trucks, spare, cpu.
- Expert+ (weight limit) is unchanged.

#### philosopher / decision-theory (expert): size M
- **Now:** expert asks ev, best, maximin on a 4×3 table: hard's parts on a bigger table.
- **New expert (4 parts):** ev, best, maximin, **shift**.
  - `shift`: "If the probability of the first state rose by 10 points (taken from the second state), which option would have the highest expected value?" (choice).
  - Requires tenths[1] ≥ 2 and a unique best after the shift. Prefer a different winner in half the draws, using the existing `wantDiff` coin only for the shift.
  - Set `TIER_PARTS.expert = 4`.
- **Verify:** recompute the EVs as integer numerators with the shifted probabilities.

#### philosopher / ballots (expert): size M
- **Now:** expert asks bordapts, plurality, condorcet with 3 candidates.
- **New expert:** expert uses **4 candidates** (m = 4 at expert as well as Expert+, with 3–5 groups). Parts:
  - bordapts;
  - condorcet;
  - **drop**: "Borda winner if Z withdraws (removed from every ballot, points 2-1-0)".
  - Z is a new draw made after X/Y, Z ≠ the current Borda winner. Redraw unless drop is unique.
  - Instant runoff stays only at Expert+.
- **Verify:** expand the ballots into voters and recount without Z.

#### physicist / launch-motion (expert): size L
- **Ramp path, new expert:** a, v, **tair**, **dist**.
  - The ramp ends at a table edge h₀ m high. h₀ = rng.int(5, 20) ÷ 5 is a new expert-only draw.
  - The block leaves at speed v, directed th below the horizontal.
  - Solve h₀ = v sin θ t + 5t²: `tair` (s, 2 dp) and `dist` = v cos θ × t (m, 2 dp).
  - Drop `t` and `ke`.
- **Projectile path, new expert:** vy, **H**, T, R, launched from a cliff h₀ = rng.int(5, 30) m (new expert-only draw).
  - H is the maximum height above the ground = h₀ + vy² ÷ 20.
  - T solves h₀ + vy t − 5t² = 0.
- Use `stableOk` on each chain.
- **Verify:** time-step simulation (dt = 1e-4) to the ground, compared within the tolerance.

#### software-engineer / ledger-check (expert): size M
- **Now:** expert asks total, fees (no fixed fee), cents, fix. Expert+ asks the same four with a fixed fee.
- **New expert (3 parts):** total, fees, cents.
  - The fee rule is "p% per payment, rounded to the cent, but never less than $min".
  - min is a new expert-only draw from [1.00, 1.50, 2.00], drawn where `fixedC` is now drawn.
  - Redraw unless the minimum applies to at least one matched payment and not to all of them.
  - Set `TIER_PARTS.expert = 3`.
- **Verify:** recompute each fee as max(round(amount × p), min) in integer cents.

#### software-engineer / hot-loop (expert): size M
- **Now:** expert asks runs, time, size, upload. Expert+ asks runs, growth (seg), size, upload.
- **New expert:** runs, time, size, **maxn**.
  - `maxn`: "Largest n whose pairs fit in X MB".
  - X is a new expert-only draw replacing the use of R.
  - Found by a search over n using `L.recs`.
  - Redraw when the bytes at maxn + 1 are within 1% of the cap.
- **Verify:** a linear or binary search with `simLoop`-based counts at small scale, plus the closed form.

#### software-engineer / fx-payout (expert): size M
- **Now:** expert asks fee, received, arrives, batch. Expert+ asks the same four with a minimum fee and a cut-off.
- **New expert:** fee, received, arrives, **send**.
  - `send`: "Smallest dollar amount (to the cent) the customer must pay so the payee receives at least €E".
  - E is a new expert draw.
  - Forward rule: fee taken before conversion; euros rounded down.
- **Verify:** forward-check `send` and `send` − $0.01.

#### software-engineer / api-endpoint (expert): size M (weak in code; the survey flagged it)
- **Now:** expert asks rows, probes, transfer. All three are also in Expert+.
- **New expert:** rows, **pages**, **total**.
  - pages = ceil(prodRows ÷ P), where P is the page size.
  - total = transfer seconds + pages × latency ms ÷ 1000 (2 dp).
  - P is a new expert draw from [50, 100, 200, 500, 1000], and the latency from [20, 40, 80] ms.
  - Use `fracOk` and `nearTie2`.

#### teacher / all four subtopics (hard): size M (one shared change in `build`)
- **Now:** hard asks step, fix, final. `fix` is the value the step check already needed.
- **New hard:** step, **kind**, final.
  - `kind`: "Is the mistake an arithmetic slip (right operation, wrong value) or the wrong operation?" (2-option choice).
  - At hard, `compose` must draw a variant with `alt` about half the time: use a hard-only coin drawn **after** `V`, so other tiers are unaffected.
- Expert (step, fix, final, marks) is unchanged. Expert+'s 4-way Error type | Next step stays heavier.
- **Verify:** re-derive the type by recomputing the line with the step's correct operation.

#### OK modules (no work): data-scientist, electrical-engineer, environmental-scientist, mechanical-engineer, music-theorist, pilot, project-manager, puzzle-designer, retail-manager, ship-navigator, sports-analyst, surveyor, travel-agent.

## Packages (all 51 modules, each in exactly one)

| Package | Modules | Changed subtopics |
|---|---|---|
| **R1** | accountant, aerospace-engineer, air-traffic-planner, archaeologist, architect, astronomer, biologist, data-scientist (OK), electrical-engineer (OK), environmental-scientist (OK) | 14 |
| **R2** | business-analyst, chef, chemist, civil-engineer, cloud-engineer, data-analyst, database-administrator, mechanical-engineer (OK), music-theorist (OK), pilot (OK) | 17 |
| **R3** | economist, electrician, event-planner, farmer, frontend-engineer, game-developer, geographer, historian, project-manager (OK), puzzle-designer (OK) | 16 |
| **R4** | hotel-manager, hr-manager, insurance-underwriter, investigator, journalist, linguist, logistics-manager, marketing-manager, retail-manager (OK), ship-navigator (OK) | 16 |
| **R5** | mathematician, network-engineer, nutritionist, operations-manager, philosopher, physicist, software-engineer, teacher, sports-analyst (OK), surveyor (OK), travel-agent (OK) | 11 (+ teacher's 4 sharing one change; physicist and software-engineer are L/M) |

## Main-session decisions

1. **Expert part counts change** in three modules:
   - linguist and philosopher go from 3 to 4;
   - mathematician from 3 to 4;
   - software-engineer ledger-check expert goes to 3. Its `TIER_PARTS` is per module, so ledger needs a per-subtopic count or a 3 for all subtopics. Choose which.
2. **Shared ideas with Expert+** (lighter forms only): lift-stall `clreq`, loot-odds "at least two", hr leave pattern, business-analyst statement/campaign expert. Accept them, or ask for other parts.
3. **Reclassified as OK on reading the code:**
   - chef dish-cost medium and stock-waste medium;
   - geographer climate medium.
4. **New rng draws**, all in changed tiers only and after the existing draws, in about 30 cells. Fingerprints must show the untouched tiers identical.

## Main-session decisions (2026-12-21)
1. Expert part counts may differ per subtopic inside a module (a module-local per-subtopic override of `TIER_PARTS`), as long as Expert has 3–4 parts and stays lighter than Expert+. Software-engineer ledger-check Expert uses 3; its other subtopics stay as they are.
2. A new Hard or Expert part may be a lighter version of an Expert+ idea, provided the tier never asks the same parts Expert+ asks.
3. Chef dish-cost, chef stock-waste and geographer climate-table Medium are accepted as OK.
4. New rng draws are allowed only in the changed tiers and after all existing draws. Untouched tiers must fingerprint identical.
5. Implementers must re-check part ids and the current code before following any spec row; about a third were summarised from earlier reads.
