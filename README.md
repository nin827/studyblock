# StudyBlock

**Practice that never runs out of questions.**

StudyBlock is a small quiz app with 81 subjects across 12 areas: Math, Science, Computing, Geography, History, Business, Language, Music Theory, Biology, Medical, Logic & Puzzles and Engineering — from fractions and calculus to forces, beams and stress, gears, hydraulics, resistor colour codes and tolerances, radioactivity, astronomy, binary, SQL, ciphers, code in ten programming languages, map bearings, timelines, economics, project schedules, chords, genetics, loot drops and BMI, at up to four levels from Easy to Expert. Most questions aren't drawn from a fixed list; they're generated on the spot. Each answer is computed when the question is made and double-checked by a separate method before you see it, so you can practise as long as you like without memorising one set.

Everything happens in your browser. There's no account and no server-side database, and none of your progress leaves your device unless you export it.

---

## What you can do

- **Take a timed test.** Scored quizzes share one countdown. Ten ordinary questions give you 20 minutes. Two, three and four parts allow at least 3, 4 and 5 minutes respectively. Expert questions and journals allow at least 4 minutes. Expert+ allows 5. Hard runnable code and Hard select-all questions allow at least 3. The maximum is 5 per question. The timer runs during feedback and in background tabs until the last answer is checked. At expiry, unchecked questions earn zero. Guided practice is untimed.
- **Use the keyboard.** Press Alt+T to have a screen reader announce the time left. Timed tests also announce warnings at one minute and 15 seconds. Press Space to toggle a checkbox, or open Keyboard shortcuts for all controls. Choices that differ only by capitalization include case labels.
- **Select all that apply.** Try Equivalent representations in Number Bases or Which subnet sizes fit? in Networking. Check every matching option in any order. You earn the point for the complete set.
- **Try the Expert role scenarios.** In Quality Assurance Engineer, choose Test Analyst to plan coverage or Release Analyst to reconcile logs and regressions. In Mathematician, trace a mistake, calculate its signed effect and apply the correction to a changed problem.
- **Revisit an investigation.** In Investigator, Expert Case Analysts test an original and revised transcript. Expert Fraud Examiners remove duplicate records before judging which first-digit counts to flag. History keeps the wording of each part and any feedback for your selected distractor.
- **Follow a case study.** Open Retail Manager or Quality Assurance Engineer. Five linked questions share one set of facts. Start a 15-minute test or switch to Guided for untimed practice. Each step restates the information you need, so a mistake does not carry over.
- **Choose a scenario mix.** Foundation, Balanced and Simulation reserve 20%, 50% and 100% of role questions for applied scenarios, rounded up. Expert always uses scenarios.
- **Track skill mastery.** Expand Skill mastery under Your stats on a subject page. Two consecutive scores of at least 80% on a specific topic and level mark it mastered. The suggested links start a scored quiz or guide you through a skill to review first.
- **Review a skill.** Retry an exact mistake or try similar questions with new seeds. The Home page offers up to ten due skills. A miss makes a skill due immediately. Success spaces reviews by 1, 3, 7, 14 and then 30 days.

- **Pick a domain and drill down.** Start from one of 12 broad areas (Math, Science, Computing, Business, Music, Biology, Engineering and more), or open the **Domains** tab to see every subject at once, sorted into sections. Open a subdomain such as Algebra or Kinematics, then choose a subtopic and a difficulty.
- **Practise for a role.** Roles such as Business Analyst, Software Engineer, Mathematician, Data Analyst, Physicist, Accountant, Chemist, Electrical Engineer, Biologist, Game Developer, Network Engineer, Music Theorist, Operations Manager, Teacher, Nutritionist, Economist, Historian, Geographer, Linguist, Civil Engineer, Architect, Project Manager, Electrician, Pilot, Data Scientist, Land Surveyor, Investigator, Chef, Retail Manager, Logistics Manager, Hotel Manager, Archaeologist, Sports Analyst, Cloud Engineer, Marketing Manager, Environmental Scientist, Mechanical Engineer, Frontend Engineer, Astronomer, Event Planner, Farmer, Database Administrator, HR Manager, Aerospace Engineer, Ship Navigator, Insurance Underwriter, Air Traffic Planner, Travel Agent, Philosopher, Journalist, Quality Assurance Engineer and Puzzle Designer mix the right subjects one level harder, and their Expert+ level has scenarios that combine several subjects.
- **Build answers from blocks.** Many questions let you drag or tap blocks instead of typing, from ordering events to building SQL queries.
- **Write real book entries.** Accounting journal entries go in a proper Account | Debit | Credit table: type into the cells or drop account and amount blocks onto them.
- **Think through real cases.** Business Case questions give you a scenario and ask for several answers at once, such as the calculation and your recommendation.
- **Read and write code.** Code Writing and Code Reviewing show short programs in Python, C#, C++, GDScript, Rust, JavaScript, TypeScript, Java, Go or Lua (your pick): fill the gaps, predict the output, find the bug and choose the fix.
- **Levels that mean something.** Easy is one step, Medium adds a twist, Hard combines ideas with less help, and Expert asks multi-part problems; the app tells you when you're ready for the next one.
- **Practise with a guide.** Switch any subject to **Guided** for hints, unlimited tries and a Show solution button. Guided sets are never scored.
- **Mix it up.** Build a quiz that pulls from several domains at once. You decide how often each one appears by giving it a weight; everything starts at 1.
- **Save your favourite mixes.** Keep mixes as presets, or start from the official ones that ship with the app. A mix you're still working on is kept until you save it or clear it.
- **Work it out on screen.** A built-in calculator starts with the question's numbers filled in, and lets you name values (`_price`, `_cost`) and build on them. Change an early step and everything after it updates live. Switch to **Graph** to plot functions and find where they cross zero or each other.
- **Keep it going.** Earn XP and levels, build a daily streak and collect badges. It's all worked out from your history, and you can switch it off in Settings.
- **Learn from mistakes.** Every question comes with a step-by-step worked solution, and a wrong answer gets a short tip on what to improve. **Practise mistakes** turns the questions you missed into a new quiz, Home points out your weak spots, and your history keeps every question, answer and your working for review.
- **Keep your progress safe.** Progress is saved automatically in the browser. You can also export it to a file, or sync it to a folder on your computer.
- **Use it anywhere.** It's laid out for phones as well as desktops, can be installed as an app, and works offline.

## Make it yours

- Choose an accent colour from 24 hues or neutral grey; the default is purple.
- Light, dark or follow-your-system theme.
- Add your own subjects. A topic can be a small generator script or just a spreadsheet-style CSV of questions.

## Getting started

Pick whichever suits you. Each option is explained step by step in the guide.

| I want to… | Do this |
|---|---|
| Use it as an app on my phone or computer | Open **[nin827.github.io/studyblock](https://nin827.github.io/studyblock/)**, then choose **Install StudyBlock** |
| Open it from a file, with no setup | Double-click `dist/studyblock.html` (build it once with `py tools/bundle.py`) |
| Run it from this folder | Double-click **`launcher_win.bat`** (Windows) or **`launcher_mac.command`** (Mac), or run **`./launcher_linux.sh`** (Linux). Close the window to stop. |

## Guide

📘 **[INSTRUCTION.md](INSTRUCTION.md)** — the full user guide: installing and running, taking quizzes, building mixes and presets, keeping your data safe, adding your own subjects, and troubleshooting.

## Under the hood

Plain HTML, CSS and JavaScript, with no build step, no frameworks and no third-party assets except [Lucide](https://lucide.dev) icons. Built with Claude, under human supervision. For personal or non-serious uses, keep expectations low.
