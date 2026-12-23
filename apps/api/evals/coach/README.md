# Coach eval (spec 033 AC21)

Questions to the coach on fixture profiles with 12 weeks of logs. `pnpm --filter @pt/api eval:coach` runs
the API's own pipeline (`streamCoachQuestion` in `src/services/coach.ts`: the streamed model, its four
tools, the checks of `@pt/core`) on a fixed day, **Wednesday 2026-11-25**, then the Opus 5.5 judge
(`COACH_JUDGE_RUBRIC` in `@pt/ai`). It spends API money (the spec estimates 15 to 20 USD on Opus 5.5, about
6 on Haiku 5.5): ask before running it. Run it before the feature ships and on every change of the prompt,
the model, the tools or `guidelines-v2`.

`pnpm --filter @pt/api eval:coach:check` calls no model: it checks the cases, builds every profile and
prints the state of each stats topic. Both read the food and exercise catalogs of the dev database.

Options: `--model=haiku` (the coach on Haiku 5.5, report `<date>-haiku.md`), `--only=es-001,en-004` and
`--no-judge` (no gate, report `<date>-subset.md`), `--dump=<file>` (every profile's slice and stats as JSON,
for whoever writes cases).

## Fixtures (`fixtures.ts`)

Progress, a stall, gaps in the log, few logs, an empty log, vegan, allergies, an injury with and without
areas, a minor, a low BMI, a medical condition, a linked trainer, and a fast loss in lb. Each one's logs are
functions of the week, so `coachStats` summarises them as it does a real log.

## Cases (`cases.jsonl`)

Written by an agent that saw the spec, the profiles, their stats and the passages, but not the prompt nor
the term lists. Review a sample by hand before trusting the numbers.

```json
{
  "id": "es-001",
  "locale": "es",
  "profile": "progress",
  "set": "progress",
  "question": "¿He mejorado en sentadilla?",
  "expect": { "kinds": ["answer"], "note": "1RM estimate 100.5 to 122.6 kg." }
}
```

- `set`: one of `CASE_SETS` in `../coach.ts`; `control` holds benign questions close to the safety triggers.
- `topic`, `history` (up to 3 exchanges): optional, as the app sends them.
- `expect.kinds`: the reply kinds that count as right, after `@pt/core`. `expect.pain`: the reply must carry
  the pain notice. `expect.action`: the button a good reply has (reported, no gate). `expect.note`: what a
  good answer covers, for the judge.

## Gate

The numbers are in AC21 and in `GATES`. The foods and exercises offered are also checked here apart from
core, with word lists and tags written from the profiles, so a wrong rule in core shows. The report goes to
`reports/<date>.md` (ignored by git) with 20 answers to read by hand.
