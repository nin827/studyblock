# 035 — Typed-answer UX and History by region

**Status:** resolved
**Raised:** 2026-12-21

## 1. Typed answers
The user reported that some typed answers, such as names and navigation addresses, are awkward to type and easy to get wrong. A survey of every free-text answer is running. Its findings and the fix plan will be added here.

## 2. History by region (user decision)
- **World History:** its subtopics change from eras to regions: Europe, Asia, Middle East & North Africa, Sub-Saharan Africa, the Americas, and Oceania (or a "World & connections" subtopic). Each region × level has at least 10 rows.
- **Other subjects:** only History changes. Geography stays whole-world, and Inventions and Timelines are unchanged.
- **Old attempts:** they keep their stored era subtopic ids.

## 3. User requirements for answering (2026-12-21)
- **Other ways to answer:** where possible, a question also takes a slider, a choice, blocks and so on, or several of these at once (as the existing Type | Blocks and Build | Choose switches do).
- **Text answers:** case-insensitive and fuzzy (close credit) by default. Exact or case-sensitive checking is kept only where exactness is the skill: code, ciphers, IP and binary, spelling as the skill, and case-sensitive genetics.

## 4. Survey result and plan
Full survey: 6 HIGH, 11 MED and 9 LOW risk groups (the scratchpad holds the detail). The top issues:
- **Linguist (a bug):** a wrong word earns 0.75 credit.
- **Times:** `8:15` for `08:15` scores 0.
- **Names:** `Atlas`, `the Thames`, full names where only the surname is asked, and spelling variants all score 0.
- **Long dotted IPv4 and binary answers:** a single typo scores 0 with no warning.
- **Numbers:** `$12`, `12%` and `045°` are not read.
- **SQL result names:** a one-letter typo scores 0.

Every typed field already turns off autocorrect, auto-capitals and spellcheck.

**Wave 1 (running):**
- **P1:** engine normalisation (accents, a dash as a space, a leading "the", a trailing full stop), number parsing, and the CSV columns `accepts`/`nearMisses`/`fuzzy`/`surname`.
- **P4a:** fixes in Linguist, SQL names, RLE spacing and the Business Analyst SQL `grade()`.
- **P5:** CSV `accepts` content.

**Wave 2 (after P1):**
- **P2:** typed formats with a "Read as" line: `time24`, `duration`, `ipv4`, `gridref`, `bits`, `hex`.
- **P3:** an input-modes framework (Type | Segments | Choice | Slider/Dial). There is a credit cost only where a mode makes recall easier: names as a choice, a slider for years, a dial for angle estimates.
- **P4b:** modules adopt the formats and modes.

## 5. User direction for formats (2026-12-21)
- **Masked input by default.** A formatted answer is one field with a mask, not several boxes. Times show `00:00`: the `:` is pre-filled in grey and turns solid once two digits are typed, and the digits fill in place. The same pattern covers durations (`0:00`), IPv4 (`000.000.000.000`, where a dot is typed early after 1–2 digits), grid refs and bits.
- **Multiple fields** only where a question really mixes kinds, for example a number plus a choice (multi-part already does this).
- **Old World History attempts:** the era ids are listed in `module.json` `retiredSubtopics` (`{id, title}`), so History and Home show a title. Practise-mistakes counts skip subtopics or levels a module no longer has (`getMistakes({ keep })`).
- **Masks for text too (user):** where the shape is known and showing it gives nothing away, text answers get a mask as well. Examples:
  - cipher words, whose length already matches the ciphertext (`_____`);
  - letter-pattern answers;
  - gamete/genotype lists (`__, __`);
  - SQL result lists of a known count.

  No mask where its length would hint at the answer, such as names in fact lists.

## Resolution
Done 2026-12-21, in 3 commits:
- **Wave 1:** looser text and number checking, the CSV `accepts`/`nearMisses`/`fuzzy`/`surname` columns, and the Linguist, SQL and Business Analyst fixes. World History is now split by region.
- **Wave 2a:** masked formats (`time24`, `duration`, `ipv4`, `gridref`, `bits`, `hex`), text masks, input modes (slider, dial, choice), the CSV `modes` column, and per-part grader notes.
- **Wave 2b:** the formats, masks and modes are now in use:
  - times: 11 roles, Map Skills, Time & Dates, Travel and Recipes;
  - durations: Sports Analyst;
  - IPv4, bits and hex: Networking, Number Bases, Data Representation, Network Engineer and Electrical Engineer;
  - cipher masks: Number Theory and Network Engineer;
  - letter masks: Number Patterns;
  - dials: map, role and trigonometry bearings;
  - sliders: Timelines years, percentages and statistics shares;
  - Choice on name rows in capitals, physical geography, biology and the World History Europe years.
- **Checks:**
  - the full sweep (2,355 cells) found no new failure kinds;
  - CSV loading is clean;
  - roles: 0 problems;
  - fingerprints are identical once the new fields are stripped;
  - the browser smoke test showed 0 errors.
- **Left as is:**
  - Inventions has no Choice mode: its names are of mixed kinds.
  - Genetics lists have no mask, because the count isn't stated in the prompt.
  - "Without leading zeros" conversions have no mask, because the length would hint at the answer.
