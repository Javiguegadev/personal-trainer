# 036 — Weekly challenges, points and achievements

- Status: approved on 2026-12-24 (the human accepted the three proposals and the assumptions as written)
- Phase: E8 (`docs/plans/e7-e8-health.md`, row 036; the last of E8, after 034 and 035)
- Tier: free, the same on every plan

## Problem / user story

As a user, I want one small goal for the week that fits what I already do, and to see what I have built up
over the months, so that keeping going feels good without the app judging me.

As the team, we want motivation that cannot hurt: nothing rewards eating less, losing weight, training more
than planned or opening the app every day, and nothing is ever lost.

## Decisions taken with the human (2026-12-24)

1. **No AI.** Row 036 and the BLUEPRINT say Claude Haiku. `@pt/core` already has to pick the goal and its number
   from the history; the AI would only reword one short sentence, in exchange for an eval, a consent change, a
   daily cap and a fallback. So: fixed texts with the user's numbers.
2. **The user picks one challenge out of up to three.** Nothing starts by itself, and ignoring them costs
   nothing. The alternative (the app assigns one) is one tap less, but a goal nobody chose reads as a duty.
3. **Points come only from completed challenges and achievements**, never from each log, and cannot be spent:
   no levels, no ranking, no discount. The alternative is to drop points and keep the achievements only.

## Assumptions (confirmed in the review)

### The challenges (`challenges-v1`, provisional, `CHALLENGE_RULES` in `@pt/contracts`)

"Usual" is the median of the 4 complete weeks before, with at least 2 of them with data of that kind. The
target is **usual + 1**, between the minimum and the maximum of the table.

| Kind           | Counts, in the user's week                                  | Target            | Text (es, example)                                     |
| -------------- | ----------------------------------------------------------- | ----------------- | ------------------------------------------------------ |
| `plan_done`    | planned sessions done, on any day of the week               | 2 to 5, see below | "Haz 3 de los entrenos que tienes previstos."          |
| `protein_days` | days that reach the protein target                          | 2 to 5            | "Llega a tu proteína 4 días. Lo habitual en ti son 3." |
| `fiber_days`   | days that reach the fibre target                            | 2 to 5            | "Llega a tu fibra 3 días."                             |
| `water_days`   | days that reach the water target, without its caution (D3)  | 2 to 5            | "Llega a tu agua 4 días."                              |
| `plan_meals`   | days with a meal planned before that day                    | 2 to 5            | "Deja pensada una comida para 3 días."                 |
| `log_days`     | days with food logged                                       | 3 to 5            | "Anota lo que comes 4 días."                           |
| `checkin_days` | days with a check-in the user saved (not an imported night) | 3 to 5            | "Cuéntanos cómo has dormido 4 días."                   |

- **Never 7 of 7:** the maximum is 5 days, so every challenge leaves two days free.
- **Never more training:** the target of `plan_done` is also at most the sessions already planned when the
  challenges are proposed. Sessions planned later do not raise it, an extra session does not count, and a
  session done shorter or lighter counts as done.
- **Reaching a target counts, passing it does not add.** No challenge has an upper limit on food, and none
  reads calories, weight, sets, load or minutes.
- **The three offered** are of different areas (training, food, habits), first the kinds not offered in the two
  weeks before; ties in table order. Somebody whose usual is already 5 is not offered that kind. A new account,
  without two weeks of data, is offered `log_days`, `checkin_days` and `plan_meals` at their minimum.

### The week

- The challenges are computed on the first read from the user's Monday, and stored: they do not change during
  the week. No backfill for weeks the app was not opened.
- The count covers the whole week, also the days before choosing. One already reached, or that no longer fits in
  the days left, cannot be chosen; if none can, the section says "El lunes tendrás retos nuevos".
- The choice can be changed or dropped until it is completed. One completed challenge a week.
- Completed is final: deleting a log later takes nothing away. Logs that arrive late (offline) still count until
  the end of the next week.
- A week not completed **says nothing**: on Monday there are new challenges, and no history of misses exists.

### The achievements (once each, `ACHIEVEMENTS` in `@pt/contracts`)

| Area       | Achievements                                                                   | Points      |
| ---------- | ------------------------------------------------------------------------------ | ----------- |
| Training   | first workout; 10, 50 and 100 days with a workout                              | 10/20/30/50 |
| Strength   | first record; records in 5 different exercises                                 | 10/30       |
| Constancy  | 4, 12 and 26 weeks in total with 4 days logged (spec 014's rule, not in a row) | 20/30/50    |
| Kitchen    | first own recipe; first full week of planned meals                             | 10/20       |
| Challenges | 1, 5 and 20 challenges completed                                               | 10/30/50    |

- A completed challenge gives **20 points**, whatever its kind or target.
- Workouts are counted in days, so splitting a session gives nothing, and over a lifetime, never per week.
- **None about** weight, calories, body measures, leagues, consecutive days, or publishing recipes.
- What the user had already done when this arrives is recognised with its real date, and told once in one line
  ("Ya tienes 6 logros por lo que llevas hecho"), without a toast for each.

### Where it lives

- Progress gets a section "Reto de la semana", under the review, and a row "Logros" that opens its screen.
- Today gets **one line, only with a challenge chosen** ("Tu reto: 2 de 4 días").
- **No new notice** on the phone (spec 034 stays with five kinds).
- Profile gets one switch, "Retos y logros", on at first. Off hides everything and stops the computing.

## Acceptance criteria

### Challenges

- **AC1** — Given the logs, targets, plan and flags, then `weeklyChallenges(...)` in `@pt/core` returns 0 to 3
  offers with kind, usual and target; the same input gives the same output. Tests cover each kind with its
  minimum, its maximum, a usual of 5, too little data and a new account. _(free)_
- **AC2** — Given a first read in the week, then the offers are stored, and later reads that week return the same
  ones, even if the logs, the plan or the targets change. _(free)_
- **AC3** — Given offers and none chosen, then Progress shows them with their text and "Elegir". After choosing,
  the section shows only that one with its progress ("2 de 4 días"), "Cambiar" and "Dejarlo". _(free)_
- **AC4** — Given an offer already reached or that no longer fits in the days left, then it cannot be chosen: the
  app does not show it, and the API answers 409 `challenge_not_available`. _(free)_
- **AC5** — Given a chosen challenge, when a log, a session, water, a check-in or a planned meal is saved, changed
  or deleted, then its progress is right on Progress and Today without reopening the app. _(free)_
- **AC6** — Given `plan_done`, then its target never exceeds the sessions planned at that moment nor 5; a
  workout outside the plan does not count, and one done on another day of the week does. A day counts at most
  the sessions planned for it, and at least one (D2). _(free)_
- **AC7** — Given the count reaches the target, then the challenge is completed once, gives 20 points, and a toast
  says it ("Reto conseguido: 4 días con tu proteína. +20 puntos"). Deleting a log later changes nothing. _(free)_
- **AC8** — Given a week that ends without reaching it, then no screen, toast or notice mentions it. Given a log of
  that week that syncs before the end of the next one and completes it, then it counts. _(free)_

### Points and achievements

- **AC9** — Given the history, then `earnedAchievements(...)` in `@pt/core` returns each one with the local date it
  was reached. An achievement is stored once and never removed. _(free)_
- **AC10** — Given a new achievement, then one toast names it; several at once give one toast with their count. The
  first time, the ones already earned give only the line on the screen. _(free)_
- **AC11** — Given "Logros", then it lists the earned ones with their date and points, the total, and the ones left
  with what they are, without a progress bar, a percentage or a date to reach them. The screen says "Los puntos
  no se canjean ni se pierden". _(free)_
- **AC12** — Given the total, then it is the sum of the completed challenges and the achievements stored, and it
  never goes down. _(free)_

### Safety, offline and privacy

- **AC13** — Given `ed_soft_stop` or `teen_limited`, then nothing of this spec is computed, shown or returned, not
  even what was stored; the API says `hidden` without the reason. When the flag goes, the stored ones return, and
  challenges start again the next Monday. _(free)_
- **AC14** — Given the other flags, then only these kinds can be offered; a flag that arrives during the week removes
  a chosen kind that is not allowed any more, without a message: _(free)_

  | Flag                                       | Not offered                                             |
  | ------------------------------------------ | ------------------------------------------------------- |
  | `pregnancy`                                | `plan_done`, `protein_days`, `fiber_days`, `water_days` |
  | `medical_condition`                        | `plan_done`, `protein_days`, `fiber_days`, `water_days` |
  | `injury`, `high_training_load`             | `plan_done`                                             |
  | `low_bmi`, `low_target_bmi`                | `plan_done`, `fiber_days`, `water_days`, `log_days`     |
  | no water target for any reason of spec 023 | `water_days`                                            |

  With any flag that removes `plan_done`, the achievements by days of training and by records are not earned
  either; with one that removes `log_days`, nor are those by weeks logged. Those already stored stay (D1).

- **AC15** — Given targets set by a linked professional (spec 022), then the challenges use those. The professional
  sees no challenge, point or achievement. _(free)_
- **AC16** — Given no connection, then the last state received shows, and choosing, changing and dropping are
  disabled with the usual offline line. _(free)_
- **AC17** — Given the switch off, then Progress, Today and the toasts show nothing, and no week is computed. On
  again, the stored achievements return and challenges start that same week. _(free)_
- **AC18** — Given "Descargar mis datos", then it includes challenges and achievements; given "Borrar mi cuenta",
  they are deleted. Nothing is sent to the AI or to any third party, so `CONSENT_VERSION` does not change. _(free)_

## Data changes

| Table             | Column                  | Type                          | Notes                               |
| ----------------- | ----------------------- | ----------------------------- | ----------------------------------- |
| weekly_challenges | id                      | uuid PK default random        |                                     |
|                   | user_id                 | uuid FK profiles cascade      | unique (user_id, week_start)        |
|                   | week_start              | date                          | check: a Monday                     |
|                   | offers                  | jsonb                         | 0 to 3: kind, usual, target         |
|                   | chosen_kind             | text null                     | one of the offers                   |
|                   | completed_on            | date null                     | only with `chosen_kind`; final      |
|                   | points                  | smallint not null default 0   | above 0 only when completed         |
|                   | seen_at                 | timestamptz null              | its toast was shown                 |
|                   | rules_version           | text                          | `challenges-v1`                     |
|                   | created_at / updated_at | timestamptz                   |                                     |
| user_achievements | user_id, code           | uuid FK cascade, text         | PK (user_id, code)                  |
|                   | earned_on               | date                          | the user's local date               |
|                   | points                  | smallint                      | copied from the catalog when earned |
|                   | seen_at                 | timestamptz null              |                                     |
|                   | created_at              | timestamptz                   |                                     |
| profiles          | challenges_enabled      | boolean not null default true | the switch                          |

- No `points_ledger` table (BLUEPRINT §5 lists one): these two tables already are the ledger, and a sum cannot
  drift from them.
- RLS: both tables readable only where `user_id = auth.uid()`; no write policies (writes go through the API).
- One additive migration (`0033`).

## API contracts

- Schemas to add to `@pt/contracts` (`challenges.ts`): `CHALLENGE_RULES`, `ChallengeKindSchema`,
  `ChallengeOfferSchema`, `WeeklyChallengeSchema` (offers with `available`, `chosen`, `progress`, `completedOn`),
  `ACHIEVEMENTS`, `AchievementCodeSchema`, `UserAchievementSchema`, `ChallengesResponseSchema` (`{ status: 'on' |
'off' | 'hidden', week, achievements, points, unseen }`), `ChooseChallengeRequestSchema` (`{ kind | null }`),
  `ChallengesSeenRequestSchema`, `ChallengesSettingsRequestSchema`.
- Schemas to change: `ExportResponseSchema` (+ `weeklyChallenges`, `achievements`).
- `GET /me/challenges?today=` → 200 / 400 / 401 / 403
- `PUT /me/challenges/{weekStart}` → 200 / 400 / 401 / 403 / 404 / 409 `challenge_not_available`
- `POST /me/challenges/seen` → 204 / 400 / 401 / 403
- `PUT /me/challenges/settings` → 200 / 400 / 401 / 403
- `@pt/core` (test-first) `challenges/`: `weeklyChallenges`, `challengeProgress`, `earnedAchievements`,
  `challengesStatus`. It reuses `fullDays` of `coach/stats`, the water totals, the plan status and the bests.
- `@pt/api-client`: `useChallenges` (kept offline), `useChooseChallenge`, the settings; every log, plan, water and
  check-in write invalidates it. Mock routes use the same core.

## UI

- `progress`: `WeeklyChallengeSection` (offers, chosen, completed) and the row "Logros · 140 puntos".
- `achievements` (new route): the total, the earned ones and the ones left, by area.
- `today`: `ChallengeLine`, only with a challenge chosen; it opens Progress.
- `profile`: the switch "Retos y logros", hidden when the status is `hidden`.
- Toasts wait for the end of a live session and never cover the record celebration of spec 024.
- States: loading; offers; chosen; completed ("El lunes, uno nuevo"); none available; off; offline; error with
  retry (the rest of Progress stays usable).
- Copy: facts, without exclamation marks or guilt; never "has fallado", "no pierdas" or "solo te falta".
- i18n (es reference + en): `challenges.*`, `achievements.*`.
- Mobile-first 360–430 px, light and dark, touch targets ≥ 48 px; earned is told by text, not only by colour.
- E2E (`apps/e2e/tests/challenges.spec.ts`, mock): choose, progress after a log, completed with its toast once;
  change and drop; a finished week says nothing; achievements recognised the first time; the switch off;
  `ed_soft_stop` and `teen_limited` show nothing; offline.

## Safety & edge cases

- **Eating disorders and minors:** AC13. For everybody else, no challenge or point depends on calories or weight.
- **Low BMI:** nothing that asks to train, to log food or to eat more filling foods (AC14).
- **Compulsive exercise:** AC6, no reward for extra sessions, and no goal without two free days.
- **Water:** reaching the target is all that counts, so there is no reason to drink past it.
- **Incomplete logs:** `protein_days` and `fiber_days` only ask for the amount reached; the usual is computed with
  the days logged in full, so a forgotten dinner does not lower it.
- **Dates:** the user's day (day start of spec 010) and local week. `weekStart` not a Monday or in the future: 400.
- **Two devices choosing at once:** the last one wins; a completed challenge cannot be replaced.
- **Cheating:** possible and harmless, because points are worth nothing outside the screen.

## Out of scope

- AI texts or challenges written by the user, a friend or a professional.
- Rankings, sharing, groups, prizes, levels, streaks of days, and anything to buy with points.
- Notices on the phone; more than one challenge a week; monthly challenges.
- Challenges about weight, calories, loads, records, steps, hours of sleep or single foods.
- Choosing a challenge by voice or from the coach.

## Open questions

Before release:

- Professional review: the numbers of `CHALLENGE_RULES`, the flags table of AC14 (above all `log_days`, and the
  achievements by days of training), and whether minors could have a reduced version.
- Legal check: that this fits the current consent, as a use of data already collected (AC18).

## Progress

- [x] contracts (2026-12-24) · [x] db (`0033` on dev, 2026-12-24) · [x] core · [x] api · [x] client · [x] ui · [x] e2e
- Decisions taken during implementation:
  - Domain review (2026-12-24), applied before the API:
    - D1 (human): a low BMI is not offered `water_days` (it fills without feeding) and does not earn the weeks
      logged; the flags that stop `plan_done` stop the records too. The live session still celebrates a record.
    - D2 (human): missed sessions crammed into one day do not all count (AC6).
    - D3 (human): a day with the water caution of spec 023 AC10 does not count.
    - D4: what was reached while a safety rule or the switch kept the challenges away, or before last week, is told
      in the one line of AC10, without a toast.
    - D5: a meal counts as planned when it was first planned: editing it on its day changes nothing. The day is the
      UTC one, so in the Americas a meal planned in the evening for the next day does not count (no time zone stored).
    - D6: for `plan_meals`, `log_days` and `checkin_days`, a week without any is a 0 once the user has started; the
      usual is the lower middle value of the weeks.
    - D7: a completion is never dated in the future, and none is accepted after the end of the next week.
  - D8: at most one offer per area (training: `plan_done`; habits: `water_days`, `checkin_days`; food: the rest), so
    three only appear with a plan; a new account gets its three whatever their area.
  - D9: a session logged apart from the plan, of the same kind on its day, does the planned one (as spec 035 D9).
  - D10: imported workouts give no achievement by days (spec 027 D18), and a recipe copied from the community is not
    the user's first one.
  - D11: Today only asked for the check-in with training or a shift that day, so `checkin_days` had nowhere to be done:
    with it chosen, the card shows every day until answered or skipped.
  - D12: "Logros" does not list what a flag of AC14 keeps from being earned.
