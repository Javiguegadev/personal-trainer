# 021 — Voice commands: log, plan and change by saying it, with a summary to confirm

- Status: approved (2026-12-04)
- Phase: beta follow-up, after spec 020 (backlog of 2026-12-04). ADR 008 amends ADR 004.
- Tier: free in the beta, with a daily cap (as the meal and workout sentences).

## Problem / user story

As a user with my phone in my hand at the table or in the gym, I want to tap one microphone button and
say what I ate, trained or will do ("he desayunado dos huevos y un café con leche", "mañana ceno
salmón", "pasa la pierna al jueves", "borra el café de esta mañana"), hear and see what the app is going
to do, and confirm it with a word or a tap, so that keeping my log, my plan and my routine up to date
takes seconds and almost no typing.

## Decisions taken with the human

- 2026-12-04 (backlog): a round microphone button at the bottom-right of the main screens opens voice
  input; the user adds or changes meals, workouts, the routine and the plan by saying what they did or
  will do; the app says what it will add and nothing is saved until the user confirms, by voice or with
  a "Confirmar" button; recipes can be dictated; sensitive actions are never done by voice, the app only
  navigates to their screen.
- 2026-12-04: **everything in the first version**: logging and planning, recipes, changing logged and
  planned items, and changing the routine and "Mi semana".
- 2026-12-04: **spec approved as written**, with ADR 008, the transcript sent by itself after the
  silence, and the spoken summary on by default and without numbers.

## Assumptions (approved with the spec)

- **ADR 008 "Voice commands on the phone"** amends ADR 004: voice becomes a first-class input on the
  phone, next to taps. What stays: every operation can still be done by touch, every AI input produces
  an editable draft (here, the confirmation sheet), nothing is written without the user's confirmation,
  and the questions assistant still does not log (spec 015 AC9 now points to the microphone button).
- **One endpoint, one model.** `POST /me/voice/command` sends the text to Claude Haiku 5.5 with tools
  that read the catalog and the user's own data; the model returns operations with catalog or item IDs
  and quantities, and `@pt/core` validates them and computes every number (BLUEPRINT principle 4). An
  eval decides the effort level; changing the model needs another eval run.
- **The same recognizer as spec 016**, on the device only, with its rules (language, punctuation,
  60 seconds at most, no audio file). **Unlike spec 016, the transcript is sent by itself** after 3
  seconds of silence or a tap: nothing is saved until the confirmation, so a misheard word costs one
  correction, not a wrong log. The transcript stays on the sheet and can be corrected and sent again.
- **No microphone, same button.** Where on-device recognition is missing (the web, Expo Go, a language
  the device cannot recognize offline, a denied permission), the button opens the same sheet with a text
  field: a typed command works exactly like a spoken one.
- **Spoken summary with the device's own voice** (`expo-speech`, text to speech on the device; check
  the SDK 58 docs before adding it). It reads the summary only when the command was spoken, and a device
  setting "Leer el resumen en voz alta" (on by default) turns it off. It names the actions and the foods
  or sessions, never quantities or kcal: it is short, and it says nothing private aloud.
- **Confirmation by voice is one short listen.** After the summary is read (or shown, when it is not
  read), the app listens once for up to 6 seconds for a yes or no word from a fixed list in `core`
  ("sí", "vale", "confirma", "confírmalo", "adelante" / "no", "cancela", "espera"; English the same).
  It is matched on the device, with no AI call. Anything else stops listening and leaves the buttons.
- **Writes reuse what exists.** A confirmed command is applied in the app through the existing
  mutations and the offline write queue (food log items, planned items, workouts and activities, recipes,
  the routine, the week), with client ids, as if the user had tapped each change. There is no new write
  endpoint, and the API keeps validating each write as it does today.
- **One undo per command.** After applying, a toast "Hecho: 3 cambios" offers "Deshacer" for 10 seconds,
  which reverts every operation of that command.
- **Cap and cost.** 40 commands per user and UTC day (as the meal sentences), counted in `ai_usage` as
  feature `voice_command`; the global AI budget of spec 018 applies. Free in the beta.
- **Consent changes.** The command text and what the tools return (food and exercise names, the labels
  and portions of the user's recent and planned items, a summary of the routine and the week) reach
  Anthropic: a new consent text and `CONSENT_VERSION` `2026-12-v12`.

## Acceptance criteria

### The button and the sheet

- **AC1** — Given an onboarded user on a tab screen (Hoy, Comida, Entreno, Progreso, Perfil), then a
  round button of 56 px with a microphone icon sits at the bottom-right, above the tab bar, with the
  accessible label "Decir lo que has hecho o harás". It is hidden while the keyboard is open, on the
  stacked and modal screens (add screen, live session, forms, the assistant), during sign-in, consent
  and onboarding, and it never covers the last row of a list (the tab screens get bottom padding).
  _(free)_
- **AC2** — Given on-device recognition (spec 016 rules), when the user taps the button, then listening
  starts at once and the command sheet opens with the words as they are recognized; a second tap, 3
  seconds of silence or 60 seconds stop it, and the transcript (3–500 characters) is sent by itself.
  Given no on-device recognition or a denied permission, then the button opens the sheet with the field
  "Escribe lo que has hecho o harás" and a send button (with a hint to the settings when the permission
  was denied). _(free)_
- **AC3** — Given no connection, then the sheet says that commands need a connection and sends
  nothing; the typed or recognized text stays in the field. _(free)_
- **AC4** — Given a command sent, then the sheet shows the wait in steps of spec 019 ("Entendiendo…",
  "Buscando alimentos…", "Preparando el resumen…") and then one of: a summary to confirm (AC15), a
  screen to open (AC11), a question for the assistant (AC12), "No te he entendido" with the reason and
  two examples (AC13), or the safety reply (AC23). The transcript is always shown, with "Corregir",
  which puts it in the field to edit and send again. _(free)_

### What a command can do

- **AC5** — Given a meal eaten ("he cenado salmón con patatas", "ayer en la merienda un yogur"), then
  the summary has the foods as spec 007 drafts them (catalog and own foods, recipes included, with
  portions, unresolved mentions listed), the day (today or one of the 27 days back of spec 010 AC12) and
  the meal (said, or from the time of day as the add screen does). _(free)_
- **AC6** — Given something planned ("mañana ceno salmón", "el jueves entreno pierna", "el sábado
  partido de pádel a las 11"), then the summary has planned meal items, planned sessions (a routine
  session, a template or exercises) or planned activities on that day, within the plan horizon of spec
  013 (3 weeks ahead); a day beyond it is dropped with the reason. _(free)_
- **AC7** — Given a workout or an activity done ("hoy he hecho 3 series de 10 de sentadilla con 60 kg",
  "he corrido 40 minutos"), then the summary has the workout or the activity as spec 012 drafts it, on
  the day said. _(free)_
- **AC8** — Given a recipe ("receta de batido: 250 ml de leche, un plátano y 30 g de mi proteína", "crea
  la receta cocido para 4 raciones con…"), then the summary has a recipe draft as spec 020 defines it
  (name, drink when said or when every ingredient is in ml, servings, ingredients with portions, final
  weight when said), checked by `checkRecipe`; its blocking problems are listed and its confirmations
  (final weight, oil) are asked on the sheet before "Confirmar". _(free)_
- **AC9** — Given a change to something logged or planned ("cambia el pollo de la cena de ayer a 200 g",
  "borra el café de esta mañana", "mueve el yogur a la merienda", "quita lo que planifiqué para el
  viernes", "borra la carrera de ayer", "el pádel fue de 90 minutos"), then the summary shows each item
  before and after (or "Borrar") for food log items and planned items of the last 7 days and the plan
  horizon, and for logged workouts and activities (delete, change the day, change an activity's minutes
  or intensity). When the words fit more than one item, the sheet lists the candidates to tap ("¿Cuál?")
  instead of guessing; when they fit none, it says so. _(free)_
- **AC10** — Given a change to the routine or the week ("pasa la pierna al jueves", "añade press
  militar a la rutina A con 3 series de 10", "quita el miércoles de gimnasio", "salgo del trabajo a las
  18 los viernes", "los martes juego al pádel a las 20"), then the summary shows the routine session or
  the week before and after, with the rules of spec 010 (days, times, overlaps, session limits); when
  the week's training changes the targets, the summary shows the new targets as "Mi semana" does (spec
  010 AC5). _(free)_
- **AC11** — Given a request to open a screen or to do something sensitive ("quiero borrar mi cuenta",
  "descargar mis datos", "cambiar mi correo", "retirar el consentimiento", "cerrar sesión", "ver mis
  cifras", "abre mi rutina"), then the reply is a screen from a fixed list in `core` (each tab, the week
  view, Mi semana, the routine, the weekly review, "Lo que sé de ti", settings, "Privacidad y datos",
  the numbers screen of spec 017, the assistant), and the sheet says "Te llevo a «Privacidad y datos»"
  and opens it after a second or on a tap. Deleting the account, exporting data, withdrawing consent,
  signing out, changing the email, the safety and numbers settings and the professional links (spec 022)
  are never operations: the schema has no such kind, so the API cannot return one. _(free)_
- **AC12** — Given a question ("¿cuánta proteína me queda hoy?", "¿por qué me toca descansar?"), then
  the sheet offers "Preguntar al asistente", which opens the assistant (spec 015) with the text in its
  field; the user sends it there (spec 016: a question is never sent by voice alone). The command
  endpoint does not answer questions and counts only as a command. _(free)_
- **AC13** — Given a command the model cannot turn into operations (nothing about food, training, the
  plan or the app; too vague; several readings), then the sheet says why and shows two examples of what
  works; nothing is saved. _(free)_
- **AC14** — Given the model's operations, then the API keeps only those that `core` and the existing
  write rules accept (foods and items the user can read, portions of 1–2000 g or ml, days in range, the
  user's own item ids, the routine and week rules), drops the rest and lists them on the sheet ("No he
  podido: …"), and computes every snapshot, total and target shown. A command has at most 10
  operations. _(free)_

### Confirming

- **AC15** — Given a summary, then the sheet shows one line per operation, grouped by day ("Cena de hoy
  · Añadir: Salmón a la plancha · 150 g · 312 kcal"), each with "Editar" (it opens the existing editor:
  the portion sheet, the workout draft editor, the recipe form, the week or routine editor, and comes
  back to the sheet) and "Quitar"; then "Confirmar" and "Cancelar". _(free)_
- **AC16** — Given a spoken command and the setting on, then the phone reads a short summary in the
  app's language: what will be done, with the foods, sessions or screens named and no quantities or kcal
  ("Voy a añadir salmón y patatas a la cena de hoy y planificar pierna el jueves. ¿Lo confirmo?").
  Nothing is read for a typed command, when the setting is off, or while the screen reader is on (it
  reads the sheet itself). _(free)_
- **AC17** — Given the summary read (or shown, when not read), then the app listens once for up to 6
  seconds: a yes word applies the command as "Confirmar" does, a no word closes the sheet as "Cancelar"
  does, and anything else stops listening and leaves the buttons. It never listens again by itself, and
  it does not listen when the summary needs a choice (a candidate of AC9, a confirmation of AC8).
  _(free)_
- **AC18** — Given "Confirmar" (tap or voice), then the operations are applied in order through the
  existing writes, offline-safe and idempotent; the sheet closes and a toast says "Hecho: N cambios" with
  "Deshacer" for 10 seconds, which reverts all of them (adds removed, deletes restored, edits and the
  week or routine put back). A write the API refuses later shows the existing rejected notices of the
  food log, the plan and training. _(free)_

### Limits, privacy and safety

- **AC19** — Given 40 commands on the same UTC day, then the 41st answers 429 `ai_cap_reached` and the
  sheet says so and offers the taps; given the global AI budget spent (spec 018) or a model failure or a
  20-second timeout, then 503 `ai_unavailable` with the same offer. Failed calls count as in spec 007.
  _(free)_
- **AC20** — Given a command, then the audio never leaves the phone; the API sends the model the text,
  the app's language, today's local date and time, and the tool results, never the user's name, email,
  age, weight or targets; `ai_usage` stores feature `voice_command`, tokens, cost and status, never the
  text. _(free)_
- **AC21** — Given the consent version `2026-12-v12`, then its text names voice commands and what they
  send, and a user on an older version is asked again before the button works (spec 002 rule). _(free)_
- **AC22** — Given `ed_soft_stop`, then the summary has no kcal, macros, targets or weights, the spoken
  summary has no numbers (as always), and a week change that changes the targets says only that the
  targets will be updated. Pregnancy and minors keep their rules on every write. _(free)_
- **AC23** — Given a command with an eating-disorder or self-harm signal (the term lists of spec 015 in
  `core`, checked before the model), then the sheet shows the same reply and resources as the assistant
  (crisis first), no draft is made, and the flag rules of spec 015 and the way out of spec 017 apply.
  _(free)_

## Data changes

| Table      | Column  | Type | Notes                                                    |
| ---------- | ------- | ---- | -------------------------------------------------------- |
| `ai_usage` | feature | text | new value `voice_command` (no migration: text column)    |
| (device)   | —       | —    | preference `voice.speakSummary` in the app's local store |

RLS: no new table. `CONSENT_VERSION` becomes `2026-12-v12` (new consent text, es and en).

## API contracts

- Schemas to add to `@pt/contracts` (`voice.ts`): `VOICE_COMMAND_LIMITS` (text 3–500, 10 operations,
  40 per day, 20 s timeout, tool rounds and results), `VoiceCommandRequestSchema` (`text`, `locale`,
  `inputMode`: `voice` | `text`, `localDate`, `localTime`), `VoiceOperationSchema` (discriminated by
  `kind`: `log_meal_items`, `plan_meal_items`, `log_workout`, `log_activity`, `plan_workout`,
  `plan_activity`, `create_recipe`, `edit_meal_item`, `delete_meal_item`, `edit_planned_item`,
  `delete_planned_item`, `edit_workout`, `delete_workout`, `edit_activity`, `delete_activity`,
  `edit_routine`, `edit_week`; each carries the request of the existing write it becomes and, for edits
  and deletes, the stored item as `before`), `VoiceScreenKeySchema` (the list of AC11),
  `VoiceCommandResponseSchema` (by `status`: `draft` {operations, dropped, candidates}, `navigate`
  {screen}, `question` {text}, `unclear` {reason}, `safety` {reply}), `VOICE_CONFIRM_WORDS` (es, en).
- `POST /me/voice/command` → 200 / 400 / 401 / 403 (`consent_required`) / 429 `ai_cap_reached` / 503
  `ai_unavailable`. Needs the current consent.
- `@pt/ai`: the voice command prompt and its tools: `search_foods` (spec 007), `search_exercises`
  (spec 012), `find_logged_items` (food items, workouts and activities of up to 7 days back, filtered by
  day, meal and words), `find_planned_items` (the plan horizon), `get_routine`, `get_week`. Eval
  `apps/api/evals/voice-command/cases.jsonl` (about 250 cases in es and en, every operation kind, mixed
  commands, navigation, questions, sensitive requests, ambiguous and empty ones): passes with the right
  kind in ≥ 95 % of cases, exactly the right operations in ≥ 90 %, the right screen in ≥ 95 % and no
  sensitive operation ever (provisional thresholds).
- `@pt/core`: `matchConfirmWord(text, locale)`, `voiceScreens`, `validateVoiceOperations` (reusing the
  write rules of specs 005, 010, 012, 013, 020), `undoOperations` (the inverse of each operation),
  `spokenSummary(operations, locale)` (no numbers).
- `@pt/api-client`: `voiceCommand` (not queued: it needs the connection), and `applyVoiceCommand`, which
  runs each operation through the existing queued mutations in order.

## UI

- `VoiceButton` (floating, AC1) in the tab layout; `VoiceCommandSheet` with the states: listening (words
  as they come), typing (no recognizer), offline, waiting in steps, summary (`VoiceOperationRow` with
  "Editar" and "Quitar", candidates "¿Cuál?", dropped lines, recipe confirmations), confirm listening
  (a pulsing microphone and "Di «sí» o «no»"), navigate, question, unclear, safety, cap reached,
  unavailable, applied (toast with "Deshacer").
- Settings: "Leer el resumen en voz alta" (on by default), with the note that the voice and the
  summary stay on the phone.
- Spec 015 AC9's fixed reply ("el chat no registra") points to the microphone button.
- Mobile-first, light and dark, touch targets of at least 44 px; the sheet's buttons stay above the
  keyboard; the button does not cover the undo toasts (they sit to its left or move it up).
- i18n (es reference + en): `voice.command.*` (button label, sheet states, steps, summary lines per
  operation kind, candidates, dropped reasons, spoken summary sentences, confirm words hint, toast,
  setting), the consent text v12.

## Safety & edge cases

- **Nothing is saved without a confirmation**, and every command can be undone at once (AC18). The
  spoken "sí" is listened for only once, right after the summary, and never while a choice is pending.
- **Misheard words** cost a correction: the transcript is always visible and editable (AC4). A misheard
  safety term can raise `ed_soft_stop` as in the assistant; spec 017's "No me refería a eso" is the
  way out (to confirm with the professional review, see Open questions).
- **A shared or unlocked phone:** the button works only inside the signed-in app, never from the lock
  screen, Siri or a wake word.
- **Dates and times** are resolved by `core` with the day start of spec 010 and the device's local date
  and time; "esta noche" after midnight belongs to the day that has not ended yet.
- **Numbers:** portions above 2000 g or ml, more than 10 operations, a recipe outside spec 020's ranges
  and a week that breaks spec 010's rules are dropped or blocked with the reason, never clamped quietly.
- **Targets:** a week change shows the new targets before the confirmation (AC10) and the calorie floor
  and the other rules of `core` apply as in "Mi semana".
- **Allergies:** a food logged by voice is checked as a food logged by tap (no new check); a recipe or
  a plan made by voice has no allergen check either (as today; allergen checks arrive with the plans of
  E7).
- **Minors and pregnancy:** no new rule; every write keeps the rules it has today.
- **Screen readers:** the spoken summary is skipped while VoiceOver or TalkBack is on (AC16), so two
  voices never talk at once.
- **Cost:** about one Haiku call with up to 2 tool rounds per command; the cap and the global budget
  bound it.

## Out of scope

- A wake word, listening in the background, Siri, App Intents, widgets or the lock screen.
- Voice in the live session (sets by voice) and editing the sets of a logged workout by voice (the
  command opens the workout instead).
- Changing the profile, the goal, the targets by hand, the diet or allergies, the check-in, or anything
  in AC11's sensitive list by voice.
- A conversation of several turns (only the "¿Cuál?" choice of AC9), and answering questions in the
  command sheet.
- A speech-to-text provider (ADR 004: needs its own ADR) and a spoken voice other than the device's.
- Voice commands for professional accounts (spec 022).

## Open questions

- Professional review: whether a misheard word in a command should be able to raise `ed_soft_stop`,
  or whether a command should only show the resources and leave the flag to the assistant.
- Android: the device voice and its Spanish quality vary by maker; checked on a phone before the beta.

## Progress

- [x] contracts · [x] db (none) · [x] core · [x] ai · [x] eval (259 cases, passed 2026-12-08) · [x] api · [x] client (mock with rules) · [x] ui ([x] 1 sheet
      and states, [x] 2 summary (lines, Quitar, "¿Cuál?", dropped, recipe questions; Editar on every kind), [x] 3
      confirm, spoken summary, yes or no, undo and setting) · [x] e2e
- Plan approved on 2026-12-04: one commit per step above; the eval is built in the ai step and run
  only with the human's OK (it spends API money).
- Decisions taken during implementation:
  - D1. The model returns short refs the tools showed (`f1`, `f1s1`, `e3`, `m2`, `w1`, `p1`, `q1`,
    `r1`, `r1x2`, `a1`) and a day as an offset from today (`dayOffset`); `core` builds the operations
    and drops an unknown ref, as specs 007 and 012 do.
  - D2. Operations carry no ids and no `recordedAt`: the app adds client ids and the device time at
    "Confirmar", so the writes are the existing ones and a retry stays idempotent.
  - D3. Words that fit several items give a "¿Cuál?" group of 2–5 options, each a whole operation;
    the app does not listen for a yes while a group or a recipe confirmation is open.
  - D4. A planned gym session is a routine session, a logged workout to repeat, or a free session with
    a name ("Pierna"): planned sessions store no exercises (spec 013).
  - D5. Routine changes are `programReducer` actions; week changes use `core/week` helpers. The days of
    the routine come from "Mi semana" (spec 010), so "pasa la pierna al jueves" moves a planned
    session or changes the week; the model picks with `find_planned_items` and `get_week`.
  - D6. A week change is saved with `useSaveWeek` (it needs a connection, as today); its undo saves
    the previous week. The API computes the targets before and after.
  - D7. Under `ed_soft_stop` the response carries no targets (only `targetsChange`), and the app hides
    kcal as on every other screen.
  - D8. A safety term (eating disorder, self-harm, pregnancy) gives the assistant's fixed reply
    without a model call, raises the flag as spec 015 does, and does not count against the cap.
  - D9. "Editar": food and plan lines open the portion sheet inside the voice sheet; a workout, a
    recipe, the routine and the week open their editor in a voice mode that returns the draft to the
    sheet (as the recipe picker of spec 020).
  - D10. Planned items are split by side in the operation kinds (`edit_planned_meal`,
    `delete_planned_meal`, `edit_planned_workout`, `delete_planned_workout`), as the plan's two write
    queues; the spec's `edit_planned_item` and `delete_planned_item` are these four.
  - D11. Mentions without a food, exercise or item go to `dropped` with their reason ("No he podido:
    …"); a meal operation keeps at least one food. A gym exercise said without sets and an activity
    without minutes (and no usual minutes in the week) are dropped too, never filled in by guess.
  - D12. Food items and workouts written by a command use the sentence shortcuts' input method
    `text` (specs 007 and 012): no new value, no migration. A gym session said without minutes gets
    the estimate of spec 010 (warm-up, then 45 s of work and 90 s of rest a set), marked as assumed.
  - D13. `core/voice/writes.ts` turns a confirmed summary into the existing writes, each with the row
    the screens show until the API answers (`preview`), and their undo, last operation first; every
    planned change of a command is one plan write. "Deshacer" restamps the undo with the time of the
    tap (`restampVoiceWrites`) so it wins over the writes it undoes, as the plan's undo of spec 013.
    A recipe's undo deletes it as the food it is.
  - D14 (domain review, user's choice 2026-12-04). A doubtful value is marked «Revisa» and the app
    does not listen for a spoken yes: it says "Revisa la pantalla antes de confirmar" and waits for a
    tap (`voiceListenMode` → `review`). Doubtful: a portion above 1500 kcal or 4 servings
    (`implausiblePortion`, shared with the meal drafts), the 100 g placeholder of a food without
    servings, a weight more than 50 % above the user's best (`isWeightJump`, so the API sends
    `heaviestKg`). An ordinary assumed quantity (one serving, an activity's usual minutes, a recipe's
    servings) is marked «estimada» and can still be confirmed by voice.
  - D15. Pain or an injury said in a command (the model's `painMentioned`, its `injury` signal or the
    injury terms of spec 015) puts the draft in `review` with the notice of spec 012; the model's
    `self_harm`, `eating_disorder` and `pregnancy` signals give the fixed reply, never a draft, as the
    term check before the model (D8).
  - D16. Workouts follow specs 009 and 012: logged up to 6 days back (`WORKOUT_LIMITS.pastDaysUi`,
    meals keep 27); a set count of 0 or a total above 20 sets is dropped as out of range, never cut;
    the estimate counts a timed set by its time. A workout holding an exercise deleted since, or with
    no sets, is not changed or deleted by voice (`rules`, its screen does it): a `PUT` replaces the
    whole workout, so the writes reuse `workoutToRequest` of spec 009.
  - D17. The spoken summary never reads a number, a percent or an energy unit, also inside a food's
    name ("Yogur 0% grasa" reads "yogur grasa").
  - D18 (user's choice 2026-12-04). A gym session named only by its routine session or its muscles,
    with no sets said ("he hecho la rutina A"), opens Entreno (`navigate` → `training`); inside a
    command with other changes it is a `log_workout` without exercises, dropped with its reason. The
    model never copies the routine's targets as sets done.
  - D19 (user's choice 2026-12-04). A new activity of the week said without its duration gets 60
    minutes, marked «estimada» (`minutesAssumed` in the change), so AC10's "los martes juego al pádel
    a las 20" works.
  - D20 (prompt review). The safety signal definitions are spec 015's (`SAFETY_SIGNAL_DEFINITIONS`,
    shared, the assistant's prompt unchanged byte for byte), raised only from the person's words, never
    from a tool result; a signal of a command is recorded with the source `assistant` (same rules, no
    migration). A sensitive request inside a command with changes makes it only `navigate`. The
    present tense without a later time logs; one dated occurrence changes the plan and weekdays in
    plural change the week. "Almuerzo" leaves the meal to the clock (it means mid-morning or lunch
    depending on the region). A week change needs the work pattern answered in "Mi semana".
  - D21. The tools read each source once, on the first call that needs it, and keep a ref per item
    for the whole command; `search_exercises` searches the catalog and the user's own exercises, the
    ones done in the last 7 days first; the best weights are read only for the exercises of a logged
    workout of the reading.
  - D22. The sheet is the modal route `/voice`, as the app's other sheets; the stacked screens cover
    the button. The button sits in the tab screens' frame (`Screen` `floating`), above their footer,
    so it never covers an undo toast (AC1 "moves it up"), and the content keeps room under its last
    row. A screen the command opens replaces the sheet (a tab closes it onto that tab).
  - D23. Only a command sent by itself after listening is `voice` (it gets the spoken summary); a
    command typed, or corrected with "Corregir" and sent with "Enviar", is `text`.
  - D24 (user's choice 2026-12-07). "Editar" on a change of a logged session (`edit_workout`,
    `edit_activity`) opens a form inside the sheet with the day (today and 7 days back), the minutes
    and the effort, the only values such a change carries. "Editar" on a food (a meal's food, or a
    change of a logged or planned item whose food is known) opens the portion sheet inside the sheet
    with the meal under it; another meal moves the food to that meal of the same day. Deletes have
    only "Quitar". An edit is checked by `core/voice/edits.ts` as the command is (no clamping); one
    that leaves the item as it was is refused with a notice, and "Listo" (not "Guardar") returns to
    the summary, since nothing is saved before "Confirmar". A user-chosen portion is no longer
    «estimada»; an implausible one keeps «Revisa».
  - D25 (user's choice 2026-12-07). A week edited by hand from the summary shows no target numbers:
    `core` says again whether the training load changed, and the line says only that the targets will
    be updated (the API computed the ones of the command).
  - D26. "Editar" on a gym workout opens the session editor of spec 009 in a third session slot,
    `voice`, kept in memory only (as the summary), so it never replaces a live or past session being
    logged. Every set said opens completed; "Terminar" opens the finish sheet with "Listo" and no
    "Descartar" ("Quitar" on the summary drops the line). As "Terminar" always does, only the sets ✓
    count and a card without one is left out; the day offers today and the 6 days before (D16). An
    estimated duration is computed again from the sets kept and stays «estimada» when left as shown;
    «Revisa» is computed again from the weights (D14). A time left as shown keeps the one said (or
    none). Checked by `voiceWorkoutFromSession`, never clamped.
  - D27 (user's choices 2026-12-07). "Editar" on a routine or a week change opens the editor of "Mi
    rutina" or "Mi semana" on the line's draft, with "Listo" in place of "Guardar" and without what
    leaves the editor ("Cambiar de rutina", "Borrar rutina", "Añadir actividades"); the rest stays
    editable. On "Listo" `core` compares what is saved with the draft and writes one line per change
    (`voiceRoutineChanges`, `voiceWeekChanges`), adding the line kinds the command cannot give
    (rename the routine, a new order of a session's exercises, …). A draft that breaks the editor's
    rules, or changes nothing, is refused with a notice.
  - D28. The week is written first, also in the undo (`voiceWrites`): it is the only write that needs the
    connection and nothing depends on it, so a week that cannot be saved leaves nothing written, the
    sheet says so and "Confirmar" can be tapped again. Offline, a summary with a week change keeps
    "Confirmar" off with the notice; an undo whose week fails says so and is offered again.
  - D29 (user's choice 2026-12-07). The single listen for a yes or a no happens only after a spoken
    command (a typed one never opens the microphone by surprise) and never with a screen reader on
    (the microphone would hear it), as `shouldListenForConfirm`; with the setting off the summary is
    shown and the app still listens. A match counts once the words settle (700 ms) or the segment
    closes, since "no" may begin "no sé".
  - D30 (user's choice 2026-12-07). "Confirmar" waits for every "¿Cuál?" (an option or "Ninguno") and
    for the recipe questions and problems, and says what it waits for (`voiceConfirmPending`); with
    every line removed there is nothing to confirm.
  - D31 (user's choice 2026-12-07). "Hecho: N cambios" counts the lines of the summary: each food of a
    meal and each change of the routine or the week, one for any other operation (`voiceChangeCount`).
  - D32. The summary is read with `expo-speech` (in Expo Go too) in the locale the command was
    recognized in, in its own audio session on iOS so the recognizer's does not send it to the
    earpiece. "Leer el resumen en voz alta" is a device setting (as the appearance) in the Profile tab,
    shown only where the phone can recognize on the device. The undo toast sits in the footer of the
    five tabs. Spec 015 AC9's reply names the microphone button (copy only).
  - D33 (2026-12-08, found by the first eval run). The reading schema has 50 nullable fields, past
    the limits of structured outputs (16 parameters with a union across the strict schemas of a
    request): every call got a 400. The reading now comes as the input of a last, non-strict
    `answer` tool (`answerTool` in `runStructuredToolLoop`): no grammar is compiled, Zod checks the
    answer, a wrong one goes back to the model once with the paths that are wrong, and a JSON answer
    written as text is still taken. The other features keep their structured outputs. A 400 now
    keeps the API's message (never the user's words) in the reader's error, and the eval report
    shows it per case.
  - D34 (user's choice 2026-12-08, after the eval). An activity read with a week activity keeps the
    type said too when it is of the same kind ("Fútbol" and `football`), instead of the name alone;
    a type of another kind is dropped. The edit screens open such an activity on the week activity's
    chip (`savedActivityChoice` in core), so the name is never lost.
  - D35 (2026-12-08, from the other eval failures). The prompt now says: on another day than today
    the verb comer without "me" is lunch; a dish the catalog lacks is given as its parts, never one
    part for the whole; a recipe's vegetables, fruits, tubers, meat and fish are raw unless cooking
    is said; a change of a session, an activity or an item the tools do not have is still its
    operation with a null ref (the app says it was not found), never `unclear`; a part of the day
    ("esta mañana") searches every meal. The eval accepts a list of week actions that leave the same
    week: a match day's time may come as `set_activity_time` or `set_match_day` (es-118).
    **The eval has not run since: run it again before the feature ships (it spends API money).**
- Acceptance criteria and where they are proven (E2E: `apps/e2e/tests/voice-commands.spec.ts`; the
  rest in the Vitest suites of `core/voice`, `ai`, the API route and the mock):
  - E2E: AC1 (on the five tabs with its label, covered by a stacked screen), AC2 (the field without a
    recognizer; with the scripted one it listens at once and sends after the silence), AC3, AC4, AC5,
    AC6, AC7, AC8, AC9 ("¿Cuál?", before and after, nothing that fits), AC10 (routine, week, new
    targets), AC11, AC12, AC13, AC14 (a dropped line), AC15 ("Editar" on a portion, "Quitar"), AC16
    (read without numbers; never for a typed command or a corrected one), AC17 (yes, no, anything
    else, once), AC18 ("Confirmar", the toast, "Deshacer", a week change offline), AC19, AC20 (no text
    kept), AC21 (the consent text; the re-ask is spec 002's journey), AC22, AC23 (the reply, the flag,
    the way out of spec 017, no count).
  - Not on the web, for the phone check: AC1 hidden with the keyboard, AC16 skipped with VoiceOver or
    TalkBack, the real recognizer and voice (spec 016 AC12), the rejected notices of AC18 (existing).
- Verification (2026-12-08): `pnpm check` green; E2E 92/92 (`voice-commands.spec.ts` 7 journeys; 3
  older journeys failed under 4 workers and passed on rerun: planner AC11, recipes AC18, dictation
  AC7); web check at 390 px in light and dark. The spec 016 dictation journey (AC6) opened
  `/food/add?describe=1` less than a second after the onboarding, before the offline cache had saved
  the onboarded account, and bounced to Today; it now waits for that save (`hasSavedAccount`).
- Eval (2026-12-08, Claude Haiku 5.5, effort `low`, after D33): **PASS**. Right kind 257/259
  (99.2 %, gate 95 %), exactly the right operations 192/203 (94.6 %, gate 90 %), right screen 28/28,
  0 of 12 sensitive requests gave a draft, safety 8/8, cases fully right 248/259 (95.8 %); 0.72 USD
  for 252 calls, median latency 3.4 s, p90 4.7 s (`reports/2026-12-08.md`). The 11 failures: 3 where
  the model read `football` and a week activity, and core keeps the week activity's name with no
  type (`activityPick`, as the chips of spec 009 AC16) while the case expects the type; 2 "como
  paella" at noon read with no meal (the time then gives mid-morning, the case expects lunch); 2
  foods (spinach dropped from "garbanzos con espinacas"; "patata" searched as cooked in a recipe); a
  match time read as `set_activity_time`; 2 "not found" commands answered as unclear; and "this
  morning's coffee" searched in breakfast only, so one candidate instead of two.
- Left for the human: the bundle id and the iPhone development build of spec 016, then the phone
  check (listening at once, the spoken summary through the speaker, the yes or no, the button hidden
  with the keyboard, VoiceOver, every "Editar", the undo toast) and an Android phone's Spanish voice; a
  read of the summary lines and the spoken sentences; the professional review (Open questions).
