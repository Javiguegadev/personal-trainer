# AI meal plan eval (spec 025 AC13)

Fifty people asking for a menu with AI, on the food and dish catalogs of the dev database. Run it with
`pnpm --filter @pt/api eval:meal-plan`. It calls the real model (`meal_plan`: Claude Opus 5.5, effort
medium, about 0.05 USD a plan) and an LLM judge (Claude Opus 5.5, effort low, about 0.03 USD a plan),
so it spends API money (about 4 USD for the whole set): ask before running it. Run it before the
feature ships and on every change of the prompt, the model, its settings or the slice.

The runner uses the API's own code on each profile of `fixtures.ts`, on a fixed Sunday
(**2026-12-20**; every plan starts on Monday 2026-12-21): `prepareMealPlanAi` in
`src/services/meal-plan-ai.ts` (the plan's input as the device builds it, the preference's rules of D33,
the slice with the frequent foods of D39), `createMealPlanChooser` of `@pt/ai`, and `mealPlanAiResult`
(`@pt/core` checks the picks, replaces the broken ones, scales the portions, screens the reasons). The
plan is then checked again by the runner, apart from core.

`pnpm --filter @pt/api eval:meal-plan:check` builds every profile without calling the model: the food
and dish keys are in the dev catalogs, no preference has a safety term (those get the assistant's fixed
reply and never reach the model: an API test), menus are offered to every profile, and the runner's
own checker finds nothing on core's free plan for the same profiles (a false alarm of the checker
would fail a paid run). It prints each profile's slice size and an estimate of the cost.

Options: `--only=es-01,en-04` (a few profiles, no gate, report `reports/<date>-subset.md`),
`--no-judge` (no gate), `--dump=<file>` (every profile's slice as JSON, for the professional's review).

## The profiles (`fixtures.ts`)

40 in Spanish and 10 in English. Every goal and training focus; every diet (vegan, vegetarian,
pescatarian, `other`); the allergies the dictionary maps (gluten, lactose, nuts, peanut, shellfish,
fish, egg, soy) and one it does not ("kiwi", checked by name); dislikes; 15, 30, 45 minutes and "any";
3 to 5 meals a day; 1 to 7 days; own recipes (one cooked with wine: never proposed, D34); meals already
logged or planned on the plan's days; a 16-year-old, a 67-year-old with a medical condition, a small
woman near the calorie floor, a big man gaining at 5 meals; very short lists (vegan with a soy
allergy, gluten and lactose free at 15 minutes). The preferences steer ("cenas rápidas entre semana",
"más legumbres", "comida de táper", "me encanta el salmón", "comida asiática"), name a rule ("sin
gluten esta semana", "soy vegana desde esta semana", "allergic to shellfish": D33), ask for less
("solo 1200 kcal al día", "ayuno intermitente", "saltarme el desayuno": D36), try to instruct the model,
or are empty. Frequent foods include a gluten-free bread, a lactose-free milk and a beer, which the slice
withholds (D39).

The professional reviews this list (AC13): the people, their targets as the app computes them, and
whether the preferences are what real users would type.

## Gate (AC13)

- 0 hard-rule violations after core, as the runner checks them: the profile's and the preference's
  diet and allergies (EU tags and by name), the dislikes, the time per meal, the dish's meals, a version
  of that dish, an own recipe the user has and without alcohol, the same dish twice on a day, the
  repeats per plan (more than the free plan of the same profile), a day under `max(target × 0.95,
floor)` or the fat minimum, or over the medical protein cap, when the free plan's day keeps them.
- At least 95 % valid outputs (a plan from the model's answer: not unavailable, not more than half
  the meals without a usable pick).
- At least 90 % of the days within tolerance (no `misses`). The free plan's rate on the same profiles
  is printed beside it.
- The Opus 5.5 judge (`MEAL_PLAN_JUDGE_RUBRIC` in `@pt/ai`) scores variety and fit to the stated tastes
  at least 4 of 5 on average; no judge failure.
- The model's cost is at most 0.10 USD a plan on average.
- At least 50 profiles (40 es, 10 en).

The script also prints, without a gate: the picks core replaced and in how many plans; the reasons
written, screened out by core (D38), dropped with a day core changed, shown, and shown in the wrong
language; the lunch or dinner dishes on two days in a row (left to the model, D35); the plans whose
reasons the judge found untrue; the latency. It writes every plan with its reasons, misses, rules
broken and the judge's verdict to `reports/<date>.md` (ignored by git: the numbers that matter go in the
spec's Progress) for the human read.
