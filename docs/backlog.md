# Backlog: requests from the human, not yet specified

Ideas and fixes the human asked to keep for later. Each one becomes a spec (`feature-spec`) or a small
fix when its turn comes; move it out of this list then, with the spec or commit that covers it.

## From the human, 2026-12-04

### Voice first on the phone

- **A round microphone button in the bottom-right corner of every main screen opens dictation; the user
  adds or changes meals, workouts, the routine and the plan by saying what they did or will do.** The
  app says what it is going to add or change (a summary of the draft, shown and optionally read aloud)
  and nothing is saved until the user confirms, by voice ("sí", "confirmar") or with a "Confirmar"
  button. Recipes can be dictated too ("batido: 250 ml de leche, un plátano y 30 g de proteína").
  Actions that are sensitive or risky by voice (deleting the account, exporting data, withdrawing
  consent, signing out, changing the email, the numbers settings of spec 017) are never done by voice:
  the app navigates to their screen instead, as a voice search of the app.
  - Builds on: on-device dictation (spec 016, the audio never leaves the phone), the meal sentence
    (spec 007), the workout sentence (spec 012), the planner (spec 013), recipes (spec 020, which left
    "a recipe from a sentence" out of scope) and the questions assistant (spec 015).
  - It changes ADR 004 (touch first, the chat is not for data entry): it needs a new ADR that keeps
    "every AI input gives an editable draft" and taps as the fallback everywhere.
  - New pieces: one intent router (log or plan a meal, log or plan a workout, change the routine,
    create a recipe, navigate) on Claude Haiku 5.5 with an eval; a confirmation step that a voice
    "sí" cannot trigger by accident (e.g. only after the summary is shown, with an undo); spoken
    summaries (text to speech on the device); the button's place (not over the tab bar, "Guardar" or
    the keyboard). The sentence goes to Anthropic as today's sentences do: the consent text names the
    new uses. Under `ed_soft_stop` the summaries carry no numbers. Daily AI cap and budget as for the
    other sentences.

### Professional accounts

- **Nutritionists and personal trainers (or both) can request a professional account; with each
  user's prior consent, a new screen lets them manage that user's nutrition plan, training plan, or
  both.**
  - Requesting the account: a form with the profession and its credentials (in Spain, a registered
    dietitian-nutritionist has a college number; trainers' qualifications vary), checked by hand
    before the account is active.
  - The link: the user invites the professional (or accepts their invitation), chooses the scope
    (nutrition, training, both), sees what the professional can read and change, and can revoke it at
    any time; every change the professional makes is recorded and shown to the user. To decide in the
    spec: whether the professional edits plans directly or proposes changes the user accepts.
  - Health data shared with a third party: new consent text and version, terms for professionals
    (their role under the GDPR), the link and its history in the export, deletion with the account,
    API checks of the scope on every route (the app reads data only through the API).
  - Safety rules stay on (`ed_soft_stop`, minors, pregnancy); whether a professional treating the
    user may see numbers under `ed_soft_stop` is a question for the professional review.
  - Premium: a paid plan for professionals (e.g. by number of clients), after payments (E6). New
    screens: the professional's client list, a client's week view and plan editors (reusing the
    planner of spec 013).

## From the phone test of 2026-11-27

### Food logging

- **Photos on meals.** A meal can carry a photo; when a plate photo is used to estimate a meal (spec 007)
  and the meal is added, its (resized) photo stays with the meal. Today plate photos are not stored
  (spec 007: never longer than the feature needs), so this changes the privacy terms, the consent text
  and the storage (Supabase Storage, deletion with the account and the export).

### Daily schedule

- **Meal times, bedtime and wake-up time.** Set the usual times of the meals and the times the user
  goes to bed and gets up. Related: the typical week (spec 010: work blocks, activities, the day start)
  and the check-in's sleep minutes (spec 011), which could come from these times.

### Health platforms and watches

- **Sync workouts and health data with the phone's health app and watch apps (Garmin Connect…), with
  the user's permission.** Already planned: Apple Health and Health Connect import at the store launch
  (E9) and watch APIs such as Garmin later (E10), see ADR 007 and BLUEPRINT §7. It needs a development
  build (not Expo Go).
