# 034 — Theory questions with numbers and missing information

**Status:** resolved
**Raised:** 2026-12-21

The user asked that Hard *Leadership* and *Life cycle*, and the business theory subjects in general, use figures or a left-out detail to reach the answer, including "Not enough information" answers.

## Plan (defaults, work in progress)
- **Hard (and Expert where a subtopic has it)** in Management, Marketing, Business Theory, Finance Theory and Accounting Theory gain two kinds of question:
  1. **Numbers decide the label.** The question gives figures and a stated rule; the learner works out a value, then the category.
  2. **Missing detail.** The question leaves out the one fact the rule needs, and the answer is **Not enough information**.
- **Rules for "Not enough information":**
  - It is the right answer in about 1 in 4–5 of these questions, and never more than 1 in 3.
  - It is also a wrong option in fully stated questions, so it isn't a giveaway.
  - Only a fact the rule actually needs is ever left out.
- Other subjects keep the same questions for the same seed. In the five theory subjects, questions change at every level because of the new option counts.
- **Surprise options (user, 2026-12-21):** in 50% of these questions an extra option appears, either "Not enough information" or "No correct answer" (50/50 which), even when a listed answer is right.
  - "No correct answer" is sometimes the right answer: the question is fully stated, but the right label is left out of the options.
- **Option counts (user, 2026-12-21):** the theory subjects only. Choice questions have 4 options at Easy and 6 at Medium and above; two-way Yes/No parts stay at 2. A new `module.json` key, `"choiceCount"`, sets the expected count for the engine's segmented-count check (the default stays 3 / 5).
- **Medium (user):** surprise options also appear at Medium, at most one per question, 50% of the time. It is sometimes the right answer.

## Resolution
Done 2026-12-21; the details are in CLAUDE.md → Subject notes → Business theory (ticket 034).
- **Hard and Expert:** in all five subjects, Hard and Expert now mostly work out a figure first, then pick the label. "Not enough information" is right in about 15–25% of the new kinds; "No correct answer" is right in about 8–13% of questions.
- **Option counts:** 4 options at Easy and 6 from Medium, except where a topic has fewer labels: the 4 Boston categories, Ansoff strategies, life-cycle stages and Ps, the 4 grid boxes, and the 5 Maslow levels. Those show 4–6 options, plus the surprise options.
- **Choose-only:** a segmented question that lists a surprise option drops Build mode and earns full credit in Choose.
- **Checks:**
  - a 300-seed sweep of 85 cells found no failures;
  - the role check found 0 problems;
  - the audit's 3 remaining flags were already there before this work;
  - the browser check found 0 console errors.
