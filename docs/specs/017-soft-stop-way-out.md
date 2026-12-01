# 017 — A way out of the numbers-hidden mode (`ed_soft_stop`)

- Status: approved (2026-11-30)
- Phase: before the beta (spec 015 Open questions: the domain review of 2026-11-27 calls it a must-have
  before the beta).
- Tier: free.

## Problem / user story

As a user whose words made the app hide my numbers (for example "me quiero morir, he comido fatal",
said as a figure of speech), I want a calm, explained way to see my numbers again, so that a misread
sentence does not change the app for good; and as the product, we want that way to keep enough friction
that someone who does need support meets it first.

Today `ed_soft_stop` is sticky (spec 001 AC20, spec 015 AC11): once the assistant raises it, nothing in
the app removes it. It hides the numbers of the food log (kcal and macros of items, meals and the day,
spec 005 AC18), the weight trend and the records, stops the weekly review, the streak and the daily
feedback, and applies no deficit. Today keeps its targets card at maintenance (spec 001 AC20, spec 005
AC18).

## Decisions taken with the human

- 2026-11-30: **the user lifts it, with friction**, from "Lo que sé de ti": a confirmation screen that
  shows the support resources first and says what comes back.
- 2026-11-30: **two paths**: right after the support or crisis reply, "No me refería a eso" undoes it at
  once, **once per account and within 24 hours**; otherwise "Volver a ver las cifras" appears **7 days**
  after it was raised.
- 2026-11-30: **the numbers come back, the deficit does not**: the goal stays at maintenance (as the
  raise left it) until the user changes it in "Tus datos".

## Assumptions (to confirm in the review)

- **A record of each raise and lift.** A new table keeps when the flag was raised and lifted and how
  (assistant, undo, user), never the words that raised it (spec 015 AC20). The windows are computed
  from it on the server, with the server's clock.
- **What the app shows before the 7 days.** "Lo que sé de ti" says "Desde el {fecha} podrás volver a
  ver las cifras" (no button), so the user knows it is not permanent. The professional reviewer checks
  this copy and the 7 days.
- **Raised again after a lift.** The assistant sets it again on a new signal (spec 015 AC11); the undo
  is never offered again for that account, and the lift waits 7 days from the new raise.
- **Flags from before this spec.** A flag without a recorded raise (set in development before this
  spec; there are no real users yet) can be lifted at once with the "Volver a ver las cifras" path; no
  migration backfills events.
- **No consent change.** The flag is already part of the profile (exported and deleted); its dates are
  the same data. "Descargar mis datos" adds the records.
- **The other protections stay.** Lifting removes only `ed_soft_stop`: a minor, a low BMI, pregnancy and
  a medical condition keep their own rules.

## Acceptance criteria

### Recording and status

- **AC1** — Given an eating-disorder or self-harm signal to the assistant (spec 015 AC11), then the API
  records a `raised` event (source `assistant`, the server time) in the same transaction as the profile
  change, also when the flag is already set (the profile does not change then; the new signal closes
  the undo and restarts the 7 days, and the reply's `flagsChanged` makes the app refetch `/me`). The
  profile form never sets the flag (only keeps a stored one). _(free)_
- **AC2** — Given `GET /me` with the flag set, then `softStop` gives `raisedAt` (the latest raise, or
  null for a flag from before this spec), `undoUntil` (raise + 24 h, only while that is in the future and
  no undo was ever used on this account, otherwise null) and `liftFrom` (raise + 7 days, or null when it
  can be lifted already). Without the flag, `softStop` is null. `softStopStatus` in `@pt/core` computes
  it from the events, the flags and the time. _(free)_

### Undo right away

- **AC3** — Given the assistant's support or crisis reply (spec 015 AC11) and an open undo window, then
  under the resources a quiet button "No me refería a eso" opens the confirmation (undo). The same
  button shows on "Tu relación con la comida" in "Lo que sé de ti" while the window is open. It exists
  only for the account's first raise: after 24 hours, a second signal or any lift, it never shows again
  for that account. A minor (`teen_limited`), a low BMI or a target under it (`low_bmi`,
  `low_target_bmi`) never get it: only the 7-day path (domain review, decided by the human
  2026-11-30). _(free)_

### Lift after 7 days

- **AC4** — Given "Lo que sé de ti" with the flag set, then "Tu relación con la comida" offers "Volver a
  ver las cifras" when `liftFrom` is null, and says "Desde el {fecha} podrás volver a ver las cifras"
  (no button) before that. _(free)_

### The confirmation

- **AC5** — Given the confirmation (route `settings/numbers`, `?kind=undo|lift`), then it shows, in this
  order: the support resources (spec 001), what comes back ("Las cifras de calorías, macros y peso, la
  revisión semanal, la racha y las notas del día"), what stays ("Tu objetivo se queda en mantener tu peso, sin
  déficit.", with no pointer to the form: decided by the human 2026-11-30 after the domain review) and "La app no sustituye a un profesional". The buttons
  are "Sí, no me refería a eso" (undo) or "Volver a ver las cifras" (lift), and "Cancelar". Nothing
  changes until the button; offline the button is disabled with "Necesitas conexión" and nothing is
  queued. _(free)_
- **AC6** — Given the button, then `POST /me/safety/soft-stop/lift` removes the flag and evaluates the
  profile again as a save does: the stored goal stays (maintenance after the raise), the targets row
  changes only if the numbers change, and a `lifted` event is recorded (source `undo` or `user`) in the
  same transaction. The app refetches `/me` and the review, and the screen says "Ya vuelves a ver tus
  cifras. Tu objetivo se queda en mantener tu peso." with a button to Today. A negative calibration of
  the weekly reviews (not applied during the soft stop) is reset to 0, so the way out lowers no
  calories. _(free)_
- **AC7** — Given the request when its path is closed (no flag, an undo after 24 hours or after one
  was used, a lift before 7 days), then 409 `soft_stop_locked` and nothing changes; the app shows the
  status again. 400 for an invalid body or day, 401, 403 without consent. _(free)_

### After the lift

- **AC8** — Given the flag lifted, then every screen that hid numbers shows them again from the next
  read (Today, the food log, Progress, the planner, the daily feedback, records), the weekly review and
  the streak return from their next computation, and the assistant's older answers show their numbers
  (spec 015 `maskAnswerNumbers` applies only with the flag). The deficit returns only if the user
  chooses "Perder peso" in "Tus datos", under the usual rules. _(free)_
- **AC9** — Given a new eating-disorder or self-harm signal after a lift, then the assistant raises the
  flag again (spec 015 AC11), records a new `raised` event, offers no undo if one was used, and the lift
  waits 7 days from this raise. _(free)_

### Data

- **AC10** — Given "Descargar mis datos", then the export includes the safety events (time, flag,
  action, source); "Borrar mi cuenta" deletes them; no event holds any text of a question. _(free)_

## Data changes

| Table           | Column     | Type        | Notes                                                      |
| --------------- | ---------- | ----------- | ---------------------------------------------------------- |
| `safety_events` | id         | uuid        | primary key, `gen_random_uuid()`                           |
|                 | user_id    | uuid        | not null, references `profiles(id)` on delete cascade      |
|                 | flag       | text        | not null, check in (`ed_soft_stop`)                        |
|                 | action     | text        | not null, check in (`raised`, `lifted`)                    |
|                 | source     | text        | not null, check in (`assistant`, `undo`, `user`)           |
|                 | created_at | timestamptz | not null, default `now()`; index (`user_id`, `created_at`) |

RLS: enabled; a user may only read their own rows; every write goes through apps/api.

The account deletion test (`COVERED_USER_TABLES`) and the export gain the table.

## API contracts

- Schemas to add to `@pt/contracts` (new `safety.ts`): `SafetyEventSchema` (`flag`, `action`, `source`,
  `createdAt`), `SoftStopStatusSchema` (`raisedAt`, `undoUntil`, `liftFrom`, all nullable datetimes),
  `SoftStopLiftKindSchema` (`undo` | `lift`), `SoftStopLiftRequestSchema` (`kind`, `today`).
- Schemas to change: `MeResponseSchema` (+ `softStop: SoftStopStatusSchema.nullable()`),
  `ExportResponseSchema` (+ `safetyEvents`), `ApiErrorCodeSchema` (+ `soft_stop_locked`).
- `POST /me/safety/soft-stop/lift` → 200 (`MeResponseSchema`) / 400 / 401 / 403 / 409
  `soft_stop_locked`.
- `@pt/core` (test-first): `safety/softStop.ts` with `SOFT_STOP_RULES` (24 h undo, 7-day lift),
  `softStopStatus(events, flags, now)`, `canLiftSoftStop(status, kind)` (the status carries the time)
  and
  `profileWithoutEdSoftStop(profile, targets, today, weights)` (the counterpart of
  `profileWithEdSoftStop`).
- `@pt/api-client`: `liftSoftStop` and `useLiftSoftStop` (never queued; on success it refetches `/me`
  and the review); the mock backend records events and enforces the windows.

## UI

- `SupportReply` (spec 015): "No me refería a eso" (ghost button, under the resources) on the latest
  support or crisis reply while `undoUntil` is open.
- "Lo que sé de ti": the "Tu relación con la comida" line gets "No me refería a eso" (undo window),
  "Volver a ver las cifras" (lift) or the date line.
- New route `settings/numbers`: the confirmation of AC5, then the done state of AC6.
- States: loading; undo; lift; locked (409: the status again, no button); offline; done; error with
  "Reintentar".
- Copy: calm, "tú", no praise, no pressure, nothing about weight or losing it. Mobile-first (360–430 px),
  light and dark, touch targets ≥ 48 px.
- i18n (es reference + en): `softStop.*` (undo, lift, availableFrom, title, comesBack, stays,
  notAProfessional, confirmUndo, confirmLift, cancel, done, toToday, offline, locked) and
  `errors.soft_stop_locked`.

## Safety & edge cases

- **Support first.** The confirmation always shows the support resources before any button; the crisis
  numbers (024 and 112; English: 112 or the local number) stay in the crisis reply above the undo.
- **No deficit on the way out.** The goal stays at maintenance; a deficit returns only by the user's own
  choice in "Tus datos", where the usual rules (calorie floor, low BMI, minors, high training load)
  apply.
- **One quick undo per account.** It covers a misread sentence; repeated raises meet the 7-day path.
- **Other protections.** Minors, low BMI, pregnancy and medical conditions keep their rules; lifting
  the flag never removes another one.
- **Clock and time zones.** The windows use the server's time and are shown as the user's local date
  and time.
- **No text kept.** Events record the flag, the action, the source and the time, never the question.
- **Professional review.** The 24 hours, the 7 days, the copy and the order of the confirmation go to the
  professional reviewer before the beta.

## Out of scope

- Support by a person (a contact form or email that lifts the flag), and notifying anyone.
- Lifting other flags (pregnancy is changed in "Tus datos" already; minors and low BMI follow the
  profile).
- A softer mode (numbers shown but no deficit) as a separate choice.
- Changing what raises the flag (spec 015's term lists and model signals) or the onboarding chat
  (retired).
- The support helplines themselves (to confirm before the beta, spec 001 and 015).

## Open questions

- For the professional reviewer: the 24-hour undo, the 7-day wait, showing the date before it, and the
  confirmation's copy and order.
- Should a second raise within a short time (e.g. 30 days after a lift) lengthen the wait? Not in this
  spec unless the reviewer asks for it.
- For the professional reviewer: with the flag, Today's targets card still shows the maintenance
  calories and macros (spec 001 AC20, spec 005 AC18), while the Food tab hides every number. Should
  the card hide them too? Kept as is by the human (2026-11-30) until the review.

## Progress

- [x] contracts · [x] db · [x] core · [x] api · [x] client · [x] ui · [x] e2e · [x] keyboard fixes
      (backlog) · [x] close · [ ] human: phone check, copy read, helplines, professional review
- [x] AC1 · [x] AC2 · [x] AC3 · [x] AC4 · [x] AC5 · [x] AC6 · [x] AC7 · [x] AC8 · [x] AC9 · [x] AC10
- Decisions taken during implementation:
  - Domain review of core (2026-11-30), applied: a lift resets a negative `energyCalibrationKcal` to 0
    (with the flag set it was not applied, so lifting would have lowered the calories by up to 300
    kcal); every signal records a `raised` event, also with the flag set (`updateSafety` takes an
    event-only change), so a second signal closes the undo and restarts the 7 days; the undo exists
    only for the account's first raise and never after any lift; the profile form can no longer set
    `ed_soft_stop` (`evaluateProfileInput` drops it from `healthFlags`; a stored one stays sticky),
    which closes a way to raise it without an event; no undo for `teen_limited`, `low_bmi`,
    `low_target_bmi`; no pointer to "Tus datos" in the copy; the confirmation's support block gets the
    024 line (UI step). The eating-disorder helplines are still to confirm before the beta.
  - Plan approved by the human (2026-11-30, "si"): contracts → db (migration `0016`) → core (+
    `domain-reviewer`) → api → client → ui → e2e; the keyboard fixes of the backlog in a commit of
    their own; close.
  - Contracts (`fe490ae`): `safety.ts`; `MeResponse.softStop` and `ExportResponse.safetyEvents` are
    required (producers updated in the same commit); `soft_stop_locked` (409).
  - DB (`78191aa`): migration `0016_safety_events` (create only), applied to dev. A check also ties the
    source to the action (raised: assistant; lifted: undo or user).
  - Core (`29d8717`, fixes in `475136e`): `safety/softStop.ts`.
  - API (`475136e`): `routes/me/safety.ts`, `services/safety.ts`; `updateSafety` takes a
    `SafetyChange` whose `profile` may be null (only the event is recorded) and reads the events inside
    the transaction; `toMeResponse(userId, record, now)`. Tests: 11 route tests (200, 400, 401, 403,
    409, re-raise, calibration), the assistant records a second signal, and the account deletion
    integration test covers `safety_events` (passed on dev). API tests that put the flag through the
    form now raise it through the assistant.
  - Client: `liftSoftStop` and `useLiftSoftStop` (`safety.ts`: `networkMode: 'always'`, no retry;
    success writes the returned `/me` and invalidates the review; a 409 invalidates `/me`). The mock
    backend records every raise in `askAssistant` (also event-only, so `flagsChanged` is true on a
    second signal, as the API), computes `softStop` in `toMe`, lifts with the same core rules (the
    calibration reset sets `calibratedAt`) and exports the events; `MOCK_DB_KEY` is `v12` (the E2E
    seeds follow). The client tests that put `ed_soft_stop` through the form (assistant AC14, feedback
    AC2), broken since the core step, now raise it through the assistant.
  - UI: `softStopPaths(status, now)` in core (the windows keep moving after `/me` was read: the undo
    closes at its end and the lift opens at 7 days on a screen left open; the server checks again).
    `useSoftStop` adds "Desde el {fecha} a las {hora}…" in the device's date and time. "No me refería
    a eso" (ghost) sits under the latest support or crisis reply while the undo is open. In "Lo que sé
    de ti", `ed_soft_stop` left "Lo que nos has indicado" (the form does not change it) for a line of
    its own, "Tu relación con la comida", with the undo, the lift or the date. `settings/numbers`
    (`?kind=undo|lift`, lift when missing): the support resources with the 024 line
    (`SupportResources crisis`), what comes back, what stays, "no sustituye a un profesional", then
    the button (disabled offline with "Necesitas conexión") and "Cancelar"; a closed path (409 or
    the local check) shows the date the lift opens, or "Esta opción ya no está disponible" without
    one; any other error keeps the button with "Reintentar"; done says so and "Ir a Hoy" goes back
    to the open tabs (`dismissTo('/')`). Verified on web with the mock at 390 px (light and dark)
    and 1280 px, no console errors.
  - E2E (`apps/e2e/tests/soft-stop.spec.ts`, two journeys): the undo under the support reply, the
    confirmation's order and copy, the lift with maintenance kept and the events recorded, "Ir a Hoy"
    with "¿Por qué este objetivo?" back, a second signal without undo and the date in "Lo que sé de
    ti" (AC1, AC3–AC6, AC8, AC9); two days later the date and a closed undo with no button, seven
    days later "Volver a ver las cifras", disabled offline with nothing queued, then lifted by the
    user (AC2, AC4, AC5, AC7, AC8). The assistant, review, planner, week, onboarding, workout
    sentence and voice suites still pass (37). AC10 (export, deletion) is covered by the API and
    client tests. Found while testing: with `ed_soft_stop` the targets card on Today still shows the
    maintenance calories and macros (only "¿Por qué este objetivo?" goes), as spec 001 AC20 and spec
    005 AC18 ask; the human kept it (2026-11-30): the Problem section now says so, and the question
    is in Open questions for the professional review.
  - Keyboard fixes of the backlog (`75065d5`, from the phone test of 2026-11-27): every `Button`
    press and a ticked set close the keyboard (the screens let taps through an open keyboard, so it
    stayed over the result after a save); the search of "Añadir comida" no longer takes the focus on
    open or after an addition (spec 005 AC7 amended; its E2E asserts it). The full E2E suite passes
    (75).
- Left for the human:
  - The phone check in Expo Go: "No me refería a eso" under a support reply, the confirmation screen
    (support block with the 024 line, scrolling, the button offline), "Tu relación con la comida" in
    "Lo que sé de ti", "Ir a Hoy". The keyboard: it closes after "Guardar" in "Tus datos", the weight
    sheet, the portion sheet, the check-in, the finish sheet and a ticked set; "Añadir comida" opens
    without it.
  - A read of the copy (es and en) of the confirmation and of "Tu relación con la comida".
  - Confirm the eating-disorder helplines before the beta (Decisions).
  - The professional review (Open questions: the 24 hours, the 7 days, the date shown before, the
    confirmation's order, Today's targets card).
