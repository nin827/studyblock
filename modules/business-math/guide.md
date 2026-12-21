# How to solve: Business Math

## General

- Turn a percent into a decimal by dividing by 100: 15% = 0.15.
- Type percent answers as plain numbers without the % sign, e.g. `12.5`.
- Easy answers are whole numbers. Medium and hard answers are rounded to 2 decimal places.
- Keep full precision until the last step, then round once.
- The given values (`_percent`, `_cost`, `_principal` …) are already in the calculator, so build each step on top of them.

## Percentages

1. **p% of an amount:** `p / 100 × amount`.
2. **Percent change:** `(new - old) / old × 100`. It's negative for a decrease.
3. **Original price after a change:** a 20% increase means new = original × 1.2, so original = new ÷ 1.2.

4. **Successive changes (Hard):** each change is a factor (+20% is × 1.2, -15% is × 0.85). Multiply the factors; the overall change is the product minus 1. Percents of different bases never add.
5. **Percent of a percent (Hard):** multiply the decimals one after the other.

Example: a price going from $80 to $100 is a change of 20 / 80 × 100 = 25%.

**Watch out:** always divide by the **old** value. To undo a percent change, divide; don't take the percent off the new price.

## Interest

1. Write the rate as a decimal: 5% = 0.05.
2. **Simple interest:** `I = P × r × t`. The total is P + I.
3. **Compound interest (yearly):** `A = P × (1 + r)^t`. The interest is A − P.
4. **Rate from simple interest:** `r = I / (P × t)`, then × 100 for a percent.
5. **Hard:** find the first year a balance passes a goal by growing it year by year; compare compound and simple interest on the same sum; or grow the money in two stages (the first result is the second stage's principal).

Example: $1000 at 5% for 2 years gives $100 simple interest, but grows to 1000 × 1.05² = $1102.50 compounded.

**Watch out:** check whether the question asks for the interest or the total amount.

## Margins and markup

1. Profit = selling price − cost.
2. **Markup** = profit ÷ **cost** × 100. **Margin** = profit ÷ **price** × 100.
3. **Price from a markup:** `cost × (1 + markup)`.
4. **Price for a target margin:** `cost ÷ (1 - margin)`.
5. **Markup ↔ margin (Hard):** take a cost of 100. A markup m gives price 100 + m, so margin = m ÷ (100 + m). A margin g gives cost 100 - g, so markup = g ÷ (100 - g).
6. **Mark up, then discount (Hard):** sale price = cost × (1 + markup) × (1 - discount); the margin is measured on that sale price.

Example: cost $80, price $100. Markup = 20 / 80 = 25%, margin = 20 / 100 = 20%.

**Watch out:** the same profit gives a smaller margin than markup, because the price is bigger than the cost.
