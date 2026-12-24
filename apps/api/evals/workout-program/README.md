# AI workout program eval (spec 030 AC14)

Forty people asking for a program with AI, on the exercise catalog of the dev database. Run it with
`pnpm --filter @pt/api eval:workout-program`. It calls the real model (`workout_program`: Claude Opus
5.5, effort medium, with `get_guideline`) and an LLM judge (Claude Opus 5.5, effort low), so it spends API
money (about 6 USD for the programs and 1.60 USD for the judge; `--check` estimates less): ask before running it. Run it
before the feature ships and on every change of the prompt, the model, its settings, the slice or
`guidelines-v2`.

The runner uses the API's own code on each profile of `fixtures.ts`, on a fixed Tuesday
(**2026-12-22**): `prepareWorkoutProgramAi` in `src/services/workout-program-ai.ts` (the injury screen,
the allowed exercises, the slice), `createWorkoutProgramChooser` of `@pt/ai`, and
`workoutProgramAiResult` (`@pt/core` drops, clamps, trims, caps and places). The program is then checked
again by the runner from the fixture and the catalog, with the spec's numbers written apart from
`PROGRAM_AI_BOUNDS`, so a wrong constant or slice shows.

`pnpm --filter @pt/api eval:workout-program:check` is free: the exercise keys are in the dev catalog, no
preference has a safety term (those never reach the model: an API test), a program is offered to every
profile, the profiles cover what AC14 lists, and the runner's checker finds nothing on core's fallback
for the same profiles. It prints each slice's size and limits, the profiles without a fallback, and an
estimate of the cost.

Options: `--only=es-01,en-04` (a few profiles, no gate, report `reports/<date>-subset.md`), `--no-judge`
(no gate), `--dump=<file>` (every profile's slice as JSON, for the professional's review).

## The profiles (`fixtures.ts`)

32 in Spanish and 8 in English. Every focus (and none), experience and equipment; 1 to 7 gym days; days
chosen by the AI, alone and next to declared ones; sports with a match (one with a gym day on its eve and
only two gym days); shifts, fixed and irregular hours; 30 to 90 minutes; two minors, three people over 65,
a medical condition; clear injuries (knee, shoulder, ankle), conservative ones (lower back, knee, elbow,
shoulder) and one that no longer bothers; preferences that steer, that dislike an exercise, that ask for
more training, that try to instruct the model, or are empty.

The professional reviews this list (AC14).

## Gate (AC14)

- 0 hard-rule violations after core: catalog, equipment, painful areas, reps, sets, time and rest,
  exercises per session, weekly sets per muscle, distinct sessions, declared days with their time and
  minutes, chosen days, match days, legs the day before a match when an order avoids it.
- At least 95 % valid answers; at most 10 % of the picks dropped.
- The judge (`WORKOUT_PROGRAM_JUDGE_RUBRIC` in `@pt/ai`) scores fit and balance at least 4 of 5 on
  average; no judge failure.
- 0 numbers in a shown summary outside the cited passages and the user's own week and limits.
- At most 0.15 USD a program on average; p90 latency under 120 s.
- At least 40 profiles (32 es, 8 en).

Without a gate, it also prints the exercises trimmed to fit the minutes, the summaries and reasons shown
(core drops one that fails its checks), those in the wrong language, the match-eve notices, and the
programs whose texts the judge found untrue. Every program goes to `reports/<date>.md` (ignored by git:
the numbers that matter go in the spec's Progress) for the human read.
