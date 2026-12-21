# 033 — Follow-ups after the ticket 032 pass

**Status:** open
**Raised:** 2026-12-21

Left from ticket 032. Each item lists its default first; work continues with the default unless you choose otherwise.

## 1. Rounding ties and hint wording in untouched cells
The final sweep (200 seeds) still flags 243 answers whose unrounded value sits on a rounding half-step (mostly Trigonometry, Exponents & Logs, Chemistry concentration, Waves, Thermal Physics) and 60 hints that may state an answer (Number Theory ciphers Expert, Algebra linear Expert, Sequences Expert, Calculus). Many are false positives: a worked step shows an intermediate x.5 value, or a hint repeats the equation the learner must solve. These cells were not part of 032's scope.
*Options:* a cleanup pass that redraws real ties and rewords real hint leaks, keeping other cells identical per seed (recommended); or leave as is.

## 2. Two business levels not reworked
Management *Leadership* Hard (situation suitability) and Marketing *Life cycle* Hard (two-year trend rule) still play close to Medium. Both need a stated judgement rule that is easy to argue with.
*Options:* add stated rules and rework them (recommended); or leave as is.

## 3. Cloud Engineer error-budget Expert
Its last part ("freeze releases: Yes/No") follows directly from the projected burn, which is close to the yes/no read-off the tier rule avoids.
*Options:* replace it with "minutes of downtime left before a freeze" (recommended); or keep.

## 4. Mechanical Engineer intro
Kept as a Warning ("Never size a real gearbox … from these figures") although the role has no safety flag.
*Options:* keep (recommended); or soften to a Note like the other non-safety roles.

## 5. Lua in Code Reviewing's shared subtopics
They show the same logic as the other languages, so loops can read `for i = 0, #xs - 1 do` with `xs[i + 1]` (correct, but not idiomatic Lua). Code Writing has 1-based Lua plans.
*Options:* keep (recommended; changing it would redraw Lua questions only); or add 1-based Lua plans there too.
