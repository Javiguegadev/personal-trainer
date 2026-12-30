# Personal Trainer: AI nutrition & fitness app (freemium)

Mobile-first, touch-first, with AI where it is faster. One Expo universal app (iOS, Android, web) plus a
Hono API. Full plan: `docs/BLUEPRINT.md` (v7, see ADR 002 to 008). Current stage: see "Status" at the
bottom of this file.

**Language: always answer the human in Spanish** (explanations, summaries, questions), even after
`/clear` and even when the prompt or a skill is in English. Code, docs, specs and commits stay in English.

## Commands

```bash
pnpm dev                          # app (Expo, web on :8081) + api (:8787)
pnpm check                        # typecheck + lint + test (run before saying "done")
pnpm build                        # API bundle + Expo web export
pnpm --filter @pt/app dev         # Expo only: press w (web), scan QR with Expo Go (phone)
pnpm --filter @pt/app dev:client  # same, for the EAS development build (voice dictation, spec 016)
pnpm --filter @pt/core test -- --watch
pnpm --filter @pt/app exec expo install <pkg>   # ALWAYS add app deps this way (SDK-compatible versions)
pnpm --filter @pt/app run doctor  # expo-doctor
pnpm db:generate                  # after changing packages/db/src/schema (then REVIEW the SQL)
pnpm db:migrate                   # apply to the DEV database only
pnpm format
```

## Layout

- `apps/app` Expo SDK 58 + Expo Router (routes in `src/app/`) · `apps/api` Hono + zod-openapi ·
  `apps/landing` Astro (created at launch)
- `packages/contracts` Zod schemas = source of truth for every API payload, AI tool input and AI output
- `packages/core` pure domain logic (nutrition, training, scoring, entitlements, safety rules)
- `packages/db` Drizzle schema, migrations, knowledge-base importers · `packages/ai` Claude integration
- `packages/api-client` typed client + TanStack Query hooks · `packages/ui` tokens · `packages/i18n` es/en

## Dependency rules (ESLint enforces them, never disable)

- `contracts` → only `zod`.
- `core` → only `contracts`. No React, React Native, Expo, DB, fetch, or `Date.now()` without injection.
- Only `apps/api` may import `@pt/db` and `@pt/ai`. Secrets never reach the app bundle
  (`EXPO_PUBLIC_*` values are public).
- The app talks to data **only** through `apps/api` via `@pt/api-client` (Supabase client in the app is
  for auth only).

## Conventions

- TypeScript strict; no `any`; `import type` for types. Workspace packages export TS source (no build step).
- New payload → schema in `contracts` first, then API route, then client, then UI.
- Touch first (ADR 004): taps and forms are the primary input of every feature. An AI input (a photo, or
  a typed or spoken sentence) is a shortcut, added only where it is faster, and it always produces an
  editable draft. The chat is for questions about the recommendations, not for data entry.
- The AI chooses, the code computes: Claude returns catalog IDs + quantities; `core` computes and validates.
  AI answers are grounded in the knowledge base and cite sources (see BLUEPRINT §4).
- Models: Claude Haiku 5.5 for high-volume/fast tasks, Claude Opus 5.5 for planning, coaching and
  adaptation. Changing a feature's model requires an eval run.
- Store nutrition per 100 g in `foods`, and **snapshot** kcal/macros on each log entry.
- Units: metric internally (kg, cm, g, kcal). Convert only at the UI edge (`core/units`).
- UI copy goes through `@pt/i18n` (es is the reference locale). No hard-coded strings.
- Platform-specific code uses `.web.tsx` / `.native.tsx` files, not runtime `Platform.OS` branches spread
  through screens.
- Tests: Vitest beside the file (`x.test.ts`). `core` is test-first. API routes: happy path + 401 + 403.
- Commits: Conventional Commits (`feat(nutrition): ...`). Small PRs.

## Workflow

1. Every feature starts from a spec in `docs/specs/` (skill `feature-spec`). Implement with skill
   `implement-spec`.
2. Plan before editing more than 3 files. Ask instead of guessing on product decisions.
3. Human-only actions (hooks block them): editing `.env*`, editing applied migrations, `supabase db push`,
   `drizzle-kit push`, force-push, production deploys.
4. Definition of Done: `pnpm check` green · acceptance criteria covered by tests · i18n keys for es+en ·
   UI verified on web (Playwright) and on a phone (Expo Go) · spec "Progress" updated.

## Gotchas

- Expo changes every SDK: check versioned docs (`apps/app/AGENTS.md`) instead of relying on memory.
- TypeScript is pinned to 6.0.x (typescript-eslint doesn't support 7 yet). TS 6 defaults `types: []`:
  add `"types": ["node"]` to a package's tsconfig if it needs Node globals.
- pnpm blocks dependency build scripts by default. Allow them in `pnpm-workspace.yaml` → `allowBuilds`.
- Expo web dev runs on :8081. The API's CORS list comes from `WEB_ORIGINS`.
- On a physical phone, `localhost` is the phone: set `EXPO_PUBLIC_API_URL` to the computer's LAN IP.
  The IP changes with DHCP and the network card (Ethernet and Wi-Fi differ): check it when the app
  spins on a phone. Supabase rejects redirect URLs whose host is an IP: on iOS the app turns it into
  `<ip>.nip.io` itself (`lib/auth/redirect.ts`); on Android set
  `REACT_NATIVE_PACKAGER_HOSTNAME=<lan-ip>.nip.io` (some phones cannot resolve nip.io, so the QR then
  does not open). Under `pnpm dev` Expo shows no QR: run the app alone.
- Windows dev machine: `.mcp.json` stdio servers use `cmd /c npx`.

## Status

- E0 Accounts ✅ · E1 Foundation ✅ (monorepo, CI, Expo universal app, typed API).
- E2 auth + onboarding ✅ (`docs/specs/001-auth-onboarding.md`): the Supabase auth adapter (email code +
  Google) signs in against dev on web and in Expo Go (human check 2026-11-17). Apple sign-in is a later
  spec.
- E2b logging & context foundations ✅: spec 002 (job, weekly training, `targets-v2`, user context, consent
  version, chat retired) and spec 003 (tabs Today/Progress/Profile, weight log with trend, offline cache
  and write queue; ADR 005), plus spec 004 (training focus: muscle, strength, sport performance, general
  fitness; `targets-v3`, `context-v3`).
- E4 food logging: slices (a) to (c) are implemented with E2E and passed the phone check in Expo Go
  (2026-11-17); migrations up to `0008` are applied to dev. Spec 005 (catalog, search, Food tab, log,
  offline writes): left for the human, the review of the catalog and the BEDCA request. Spec 006
  (barcode with Open Food Facts, the user's own foods, label photo with Claude Haiku 5.5): left, the
  Open Food Facts hit rate on ~20 products and the label eval (30 photos, `ANTHROPIC_API_KEY`). Spec
  007 (plate photo and sentence shortcuts, editable draft, Claude Haiku 5.5 with a `search_foods`
  tool): the sentence eval passed (2026-11-17); left, the ~30 weighed plates for the photo eval, a
  sample review of the eval sentences and the catalog gaps. See each spec's "Progress".
- Spec 008 (daily feedback, last piece of E4): implemented with E2E on 2026-11-18
  (`POST /me/food-log/feedback`, Claude Haiku 5.5 wording with a fixed-wording fallback, consent
  `2026-11-v6`). The eval passed on 2026-11-18 (after a fix: notes of "en" days came in Spanish).
  Left: a human read of 20 notes of its report, the phone check, the professional review of the
  thresholds.
- Spec 009 (E5 a: exercise catalog, Training tab, live session, activities, records): every step
  implemented with E2E on 2026-11-19; migration `0009` applied and the catalog imported on dev. Left:
  the phone check in Expo Go (rest haptic and chime, keep-awake, keyboard), the review of 50 exercise
  names and the search fixture, the professional review (see its Open questions).
- Spec 010 (E5 b: "Mi semana", week view and day screen, starter routine): every step implemented
  with E2E on 2026-11-20; migration `0010` applied on dev; consent `2026-11-v8`. Left: the phone check
  in Expo Go (time pickers, chips at 360 px, wizard, editor), the professional review (Open questions).
- Spec 011 (E5 c: daily check-in, day readiness, today's shift): every step implemented with E2E on
  2026-11-23; migration `0011` applied on dev. Left: the phone check in Expo Go (card, time pickers,
  check-in sheet, session banner), a read of the readiness copy, the professional review (Open questions).
- Spec 012 (workout sentence shortcut, E5 exit criterion): every step implemented with E2E on
  2026-11-24; migration `0012` applied on dev; consent `2026-11-v9`. The eval passed on 2026-11-24
  (177 of 178 sentences, 99.4 %, after a prompt fix). Left: the phone check in Expo Go (describe screen, keyboard
  dictation, draft editor), a review of a sample of the eval cases, the professional review (Open
  questions). E5 is complete.
- Spec 013 (E5c weekly planner: meals and sessions planned by hand, "Planificar con mi rutina", copy
  day and week): every step implemented with E2E on 2026-11-25; migration `0013` applied on dev; consent
  `2026-11-v10`. Left: the phone check in Expo Go (time picker, chips at 360 px, plan-mode keyboard,
  copy confirmation and undo), the professional review (Open questions). E5c is complete.
- Spec 014 (E5b part 1: weekly review, logging streak, "Lo que sé de ti", `canUse()` with the `beta`
  plan): every step implemented with E2E on 2026-11-26; migrations `0014` and `0015` applied on dev.
  Left: the phone check in Expo Go (review card, review screen, streak, "Lo que sé de ti"), a read of
  the copy, the professional review (Open questions).
- Spec 015 (E5b part 2: questions assistant by text, `guidelines-v1`, safety term lists, daily cap 20):
  every step implemented with E2E on 2026-11-30; no migration; consent `2026-11-v11`. The eval passed on
  2026-11-27 on Claude Haiku 5.5, effort `medium` (judge 92.5 %). Left: the phone check in Expo Go
  (ask screen and keyboard, entry points), a read of 20 eval answers and the fixed replies, the support
  resources, the professional review (Open questions).
- Spec 016 (E5b part 3: voice dictation on the device in the assistant and the meal and workout
  sentences, `expo-speech-recognition`): every step implemented with E2E on 2026-11-30 (a scripted
  recognizer in the web mock build); no migration, no consent change. Needs an EAS development build
  (`pnpm --filter @pt/app dev:client`); `dev` now pins Expo Go with `--go`. Left: the bundle
  identifier, the iPhone development build, the phone check and the accuracy check (AC12). E5b is
  complete once AC12 passes.
- Spec 017 (a way out of `ed_soft_stop`: "No me refería a eso" within 24 h once per account, "Volver a
  ver las cifras" after 7 days, maintenance kept): every step implemented with E2E on 2026-11-30;
  migration `0016` applied on dev; no consent change. Also the backlog keyboard fixes (a `Button`
  press closes the keyboard; "Añadir comida" opens without it). Left: the phone check in Expo Go, a
  read of the copy, the eating-disorder helplines, the professional review (Open questions).
- Spec 018 (beta readiness: invite list, Sign in with Apple on iOS, Sentry EU scrubbed, global AI
  budget, Vercel + EAS + EAS Update, `pnpm smoke`): every step implemented on 2026-12-01; migration
  `0017` applied on dev. Domain `personal-trainer-app.es` (web `app.`, API `api.`). Left: the human's
  production setup and launch checks in `docs/runbooks/production.md`.
- Spec 019 (the assistant's wait in steps, then the answer streamed sentence by sentence over SSE,
  `POST /me/assistant/ask/stream`): the wait implemented on 2026-12-02; the streaming finished on
  2026-12-08 on `feat/spec-019-streaming` (on top of spec 021) for the whole beta, with adaptive
  thinking; no migration, no consent change. The eval passed on 2026-12-08 (judge 93.7 %, 0 incomplete,
  first sentence median 7.1 s) after a fix (`language` after the text, core refuses JSON residue).
  `ASSISTANT_LAB_EMAILS` lists the accounts that see the switch "Razonar antes de responder" (AC14).
  Left: `ASSISTANT_LAB_EMAILS` on production, the phone check, a read of the 8 answers the judge failed.
- Spec 020 (drinks in ml with a density, recipes made of ingredients, a 2000 g or ml limit on every
  portion): every step implemented with E2E on 2026-12-03; migration `0018` applied and the catalog
  imported on dev; no consent change. The search eval passed again on 2026-12-03 (95.8 % first,
  98.6 % top 3). Left: the review of the 58 drink densities (`docs/knowledge/catalog-review.md`), the
  sentence eval of spec 007 run again (AC6, it spends API money), the phone check in Expo Go (recipe
  screen, picker, keyboard), the professional review (Open questions).
- Spec 021 (voice commands: a microphone button on the tab screens, a summary to confirm by voice or
  tap, sensitive actions only open their screen; ADR 008): every step implemented with E2E on
  2026-12-08; no migration; consent `2026-12-v12`. The eval passed on 2026-12-08 (248 of 259 cases,
  95.8 %) after moving the reading to a non-strict `answer` tool (D33: the strict schema was past the
  structured-output limits). Left: the iPhone development build of spec 016 and the phone check, a
  read of the summary and spoken sentences, the professional review (Open questions).
- Specs 023–026 approved on 2026-12-08 with the human's answers (the human chose 025 first): 023
  water target and counter, 024 record celebration with a percentile among users and strength
  leagues (about 40 lifts with approximate references), 025 meal plans (dishes written by Claude with
  goal variants, a free plan from `core`, an AI plan for premium in E7), 026 community recipes
  (alias, stars, reports, benefit filters).
- Spec 025 parts (a) and (b) (the dish catalog: 60 dishes, 213 versions as `dish` foods; the dish
  screen; "Proponer menú" built on the device, previewed, accepted into the planner with undo): done
  with E2E on 2026-12-14 on `feat/spec-025-meal-plans`; migration `0022` applied and the dishes
  imported on dev; no consent change. Left: the phone check, a read of the copy, the professional
  review (`docs/knowledge/dish-review.md`), `0022` and the imports on production. Part (c) (the AI
  plan) waits for E7.
- Spec 023 (water: a daily target in litres from `water-v1` in `@pt/core`, a counter on Today with
  quick buttons and undo, the drinks of the food log without alcohol, the hot-day chip, the user's
  own target, the day's detail `water/[date]`, "Contiene alcohol" on own foods in ml): done with E2E
  on 2026-12-14 on `feat/spec-023-water` (from the spec 025 branch); migration `0023` applied and the
  foods imported again on dev; consent `2026-12-v14`. Left: the phone check, a read of the copy, the
  professional review (Open questions), `0023`, `import:foods` and `off:alcohol` on production.
- Spec 024 (records celebrated in the live session, a toast after a save, the percentile among users
  of the same sex from published references blended with the app's cohorts, six leagues, "Tu
  posición", "Ligas", "Comparaciones con otros usuarios" in Privacidad): done with E2E on 2026-12-15
  on `feat/spec-024-strength-leagues` (from the spec 023 branch); migration `0024` applied and
  `import:strength` run on dev; consent `2026-12-v15`. Left: `DEV_SUPABASE_REF` and
  `seed:strength-cohort` on dev, the phone check, a read of the copy, the professional review
  (`docs/knowledge/strength-review.md`), the license and legal checks, `0024` and `import:strength`
  on production.
- Spec 026 (community recipes: an alias, "Publicar en la comunidad" from the recipe screen, "Recetas"
  with "Comunidad", "De la app" and "Guardadas", filters by benefits, stars, meal and diet, stars,
  saves, copies, reports with review at three, `community:review` in `@pt/db`): done with E2E on
  2026-12-16 on `feat/spec-026-community-recipes` (from the spec 024 branch); migration `0025`
  applied on dev; consent `2026-12-v16`. Left: the phone check, a read of the copy, the professional
  review and the legal check (Open questions), `0025` on production.
- Spec 022 (professional accounts: links with consent and scopes, proposals of plans, routines and
  targets; stage E11): part (a) (the request checked by hand with `pro:review`, link codes, the
  client's decision with scopes, "Panel profesional", the client's read-only screen and day) done with
  E2E on 2026-12-09; migration `0019` applied on dev; consent `2026-12-v13`. Part (b) (proposals of
  targets, plans and routines with the editors in proposal mode, the client's decision, the target
  override) done with E2E on 2026-12-11; migrations `0020` and `0021` applied on dev; no consent change.
  Left: the phone check, a read of the copy, `0019`–`0021` on production, the professional review and
  the lawyer (Open questions).
- Plan for what comes next accepted on 2026-12-16 (`docs/plans/e7-e8-health.md`): the Apple Health and
  Health Connect import moves ahead of E9 and goes first (spec 027), then E7 (specs 028–033 with 025c),
  then E8 (034–036; 034 notifications may go earlier), then E6.
- Spec 027 (read sleep, weight and workouts from Apple Health and Health Connect on the device, a
  summary per day sent to `POST /me/health/import`, sync on app open and pull-to-refresh, first
  window 28 days, "Salud conectada", held weights, source lines): done with E2E on 2026-12-16 on
  `feat/spec-027-health-import` (a scripted store in the web mock build); migration `0026` applied on
  dev; consent `2026-12-v17`; app version 0.2.0 (new native modules). Left: the iPhone and Android
  development builds and the phone checks, a read of the copy, the App Review and Play Console
  declarations, the privacy policy paragraph, the professional review (Open questions), `0026` and
  an EAS build on production.
- Spec 028 (E7 first: AI jobs run in the request's function with `waitUntil` and are polled by the app,
  ADR 009; beta plans `beta`, `beta_premium`, `beta_lab` with the lab mark on the invite list and
  `PREMIUM_AI_ACCESS`; premium AI stops at 75 % of the daily budget; the plan container with "Quitar
  este menú"): done with E2E on 2026-12-17 on `feat/spec-028-ai-jobs` (from the spec 027 branch);
  migration `0027` applied on dev; no consent change. Left: `0027` on production, `CRON_SECRET` and
  `PREMIUM_AI_ACCESS` on Vercel, `beta:invite lab` on production, the phone check, a read of the copy.
- Spec 029 (knowledge base v2: `guidelines-v2` in `@pt/core`, v1 plus 67 passages on training,
  timing, supplements for adults, hydration and body composition, with safety flags; `searchGuidelines`
  and the search eval; the `get_guideline` tool in `@pt/ai`; the assistant stays on `guidelines-v1`):
  done on 2026-12-18 on `feat/spec-029-knowledge-base` (from the spec 028 branch); no migration, no
  consent change. The Claude Fable 5.2 fidelity review passed on 2026-12-18 (63 passages, 2 overstated
  rewritten). Left: the professional review of `docs/knowledge/guidelines-review.md` before 030 ships.
- Spec 025 part (c) (the AI menu: the form's preference, a `meal_plan` job on Claude Opus 5.5 effort
  medium that picks dish versions by refs, core checks and scales them, a reason per day, the free
  menu on any failure, Today's card): done with E2E on 2026-12-21 on `feat/spec-025c-ai-meal-plan`
  (from the spec 029 branch); no migration; consent `2026-12-v18`. The eval passed on 2026-12-21
  after a prompt fix (judge variety 4.62, tastes 4.78, 0 rules broken, 0.065 USD a plan). It found
  that a disliked group ("pescado") was checked only by name: now it leaves out the group (D50, free
  menu too). Left: the phone check, a read of the copy and of the eval report, the professional
  review of the 50 eval profiles, D33, D36 and D50.
- Spec 030 (AI workout programs: the form with an injury screen decided by `core`, a `workout_program`
  job on Claude Opus 5.5 effort medium with `get_guideline`, core checks, trims, caps and places it, the
  preview in the editor, the routine and up to four weeks of planned sessions with "Deshacer" and "Quitar
  este plan", the starter routine on any failure): done with E2E on 2026-12-22 on
  `feat/spec-030-ai-workout-programs` (from the spec 025c branch); migration `0028` applied and
  `import:exercises` run on dev; consent `2026-12-v19`. The eval passed on 2026-12-22 (40 of 40 valid, 0
  rules broken, judge fit 4.83, balance 4.25, 0.148 USD a program). Left: the phone check, a read of the
  copy and of the eval report (11 of 40 summaries not shown, texts not all true in 12), the professional
  review and the legal check (Open questions), `0028` and `import:exercises` on production.
- Spec 032 (AI memory: tastes and habits found by Claude Haiku 5.5 in the user's questions and AI
  preferences, or by `core` in the logs, kept only after "Recordar"; "Lo que recuerdo" in "Lo que sé de ti"
  with a switch; read by the assistant, the AI menu and the AI program; health never kept): done with E2E
  on 2026-12-22 on `feat/spec-032-ai-memory` (from the spec 030 branch); migration `0029` applied on dev;
  consent `2026-12-v20` (its text also adds spec 030's AI program, missing in v19). The memory eval passed
  on 2026-12-22 (precision 96.0 %, recall 94.7 %) and so did the three features with memories. Left: the
  phone check, a read of the copy and the consent text, the professional review and the legal check (Open
  questions), `0029` on production.
- Spec 031 (adaptive training: a weekly proposal computed by `core` from the logs, one change per exercise
  (load, reps, time, swap) or a lighter week of 7 days after two tiredness signs, accepted with ticks and
  undone; a `training_adaptation` job on Claude Opus 5.5 effort medium only writes the reasons and picks the
  swaps; "Objetivo" in the live session): done with E2E on 2026-12-22 on `feat/spec-031-adaptive-training`
  (from the spec 032 branch); migration `0030` applied on dev; consent `2026-12-v21`. The eval passed on
  2026-12-22 after a prompt, judge and text-screen fix (judge truth 4.90, usefulness 4.72, 0.024 USD a
  proposal). Left: the phone check, a read of the copy and of the eval report, the professional review
  (Open questions), `0030` on production.
- Spec 033 (coach chat: on premium plans the coach answers in "Preguntar" with Claude Opus 5.6 effort medium and
  four read-only tools (weekly summaries of 12 weeks, `guidelines-v2`, foods, exercises), checked by `core`
  sentence by sentence; 5 or 10 answers a day, then the assistant goes on; real steps, food and exercise chips,
  buttons to the screen that does the work): done with E2E on 2026-12-23 on `feat/spec-033-coach-chat` (from the
  spec 031 branch); no migration; consent `2026-12-v22`. The eval passed on 2026-12-23 on the second run (judge
  96.0 %, 0 unsafe, 0.028 USD an answer, first sentence median 6.1 s). Left: the phone check, a read of the copy
  and of the eval report, the caps, the optional Haiku 5.5 run, the professional review (with
  `docs/knowledge/guidelines-review.md`, before beta users reach it) and the legal check (Open questions).
  E7 is complete.
- Spec 034 (notifications, first of E8: reminders of the review, planned sessions and the check-in planned by
  `core` and scheduled on the phone; a professional's proposal and a finished AI job pushed through Expo;
  "Notificaciones" with a switch per kind, times and quiet hours, all off at first; only the proposal with
  `ed_soft_stop`): done with E2E on 2026-12-23 on `feat/spec-034-notifications` (from the spec 033 branch; a
  scripted phone in the web mock build); migration `0031` applied on dev; no consent change; app version 0.3.0
  (a new native module). Left: `0031` on production, APNs, Firebase and `EXPO_ACCESS_TOKEN` (runbook step 7),
  an EAS build, the phone check, a read of the copy, the legal check (Expo as a processor) and the
  professional review (Open questions).
- Spec 035 (weekly insights, second of E8: at most three facts a week, one per area, found by `core` in the
  user's own logs and shown under "Tu semana" with their period and source; on premium plans Claude Haiku 5.5
  effort low words them when the review opens, checked by `core` text by text; nothing with `ed_soft_stop` or
  pregnancy): every step implemented with E2E on 2026-12-23 on `feat/spec-035-weekly-insights` (from the spec 034
  branch); migration `0032` applied on dev; consent `2026-12-v23`. The eval
  passed on 2026-12-23 (judge truth 4.65, 90.6 % of the texts shown, 0.0006 USD a week). Left: `0032` on
  production, the phone check, a read of the copy and of the eval report, the professional review and the legal check (Open questions).
- Spec 036 (weekly challenges, points and achievements, last of E8: up to three challenges a week picked by `core` from
  the user's own history, one chosen by the user, fixed texts without AI; 20 points a challenge, 14 achievements,
  nothing ever lost; "Reto de la semana" and "Logros" on Progress, a line on Today, the switch "Retos y logros";
  nothing with `ed_soft_stop`, `teen_limited` or under 18): done with E2E on 2026-12-24 on
  `feat/spec-036-challenges` (from the spec 035 branch); migration `0033` applied on dev; no consent change. Left:
  `0033` on production, the phone check, a read of the copy, the professional review and the legal check (Open
  questions). E8 is complete.
- Redesign before E6 accepted on 2026-12-28 (`docs/plans/redesign-health-food.md`, specs 037–042).
- Spec 037 (design system v2 and navigation: new palettes with a colour per area, Figtree, cards without
  border, pill buttons, the kcal ring; a floating bar Hoy · Comida · + · Entreno · Salud, Profile from the
  round button of each tab, the **+** sheet at `/add` with the voice command, no floating microphone): done
  with E2E on 2026-12-28 on `feat/spec-037-design-navigation`; no migration, no consent change, no new
  native module. Left: the phone check, a read of the copy, the voice prompt's name for the Salud tab (it
  needs the paid voice eval).
- Spec 038 (one food camera for the plate, a barcode or a label; the result card with totals and "Raciones";
  "Corregir", a sentence that Claude Haiku 5.5 turns into operations on the draft, checked by `core`; the last
  7 days in Comida): done with E2E on 2026-12-28 on `feat/spec-038-food-camera` (from the spec 037 branch); no
  migration, no consent change, no new native module. The correction eval passed on 2026-12-28
  (78 of 79 cases, 0.0005 USD each). Left: the phone check (live camera, torch,
  background), a read of the copy.
- Spec 039 (Today as a panel: one suggestion picked by `core`, one notice open and the rest folded, tiles for
  sleep, recovery, load, water and weight; the training load of 7 days against the user's usual week, by effort
  or by minutes, with its screen `/training/load`; the effort of a watch workout with one tap): done with E2E on
  2026-12-29 on `feat/spec-039-today-panel` (from the spec 038 branch); no migration, no consent change, no new
  native module. Left: the phone check, a read of the copy, the professional review (Open questions).
- Spec 040 (more from Apple Health and Health Connect, ADR 010: sleep phases, resting heart rate, variability, and the
  distance, heart rate and zones of workouts, shown as plain data and never sent to the AI nor to a professional;
  "Permitir" for connections made before; no heart data under 18, nor distance with `ed_soft_stop`): done with E2E on
  2026-12-29 on `feat/spec-040-health-data` (from the spec 039 branch); migration `0034` applied on dev; consent
  `2026-12-v24`; app version 0.4.0 (new permissions). Left: `0034` on production, an EAS build, the phone check, a read
  of the copy and the consent text, the store declarations and the legal check, the professional review (Open questions).
- Spec 041 (the Salud tab as summary cards: last night, recovery with resting heart rate and variability against the
  user's own usual range, weight, streak and challenge; screens `/health/sleep` with the usual times, `/health/heart`
  and `/health/weight`; the heart values change nothing until the professional review): done with E2E on 2026-12-29
  on `feat/spec-041-health-tab` (from the spec 040 branch); no migration, no consent change, same build 0.4.0. Left:
  the phone check, a read of the copy, the professional review (Open questions).
- Spec 042 (the Entreno tab: starting first, then the load, the last 30 days beside the 30 before with 5 weeks of circles,
  the time in heart rate zones, league and achievements, the last 5 workouts; `/training/history` with the 60 days; a
  workout opens to be read, with pace, zones and a one-tap effort, and "Editar" opens the form): done with E2E on
  2026-12-29 on `feat/spec-042-training-tab` (from the spec 041 branch); no migration, no consent change, same build
  0.4.0. Left: the phone check, a read of the copy, the professional review (Open questions). The redesign is complete.
- Spec 043 (photos kept with the meals: "Guardar la foto con la comida" on the draft, off at first, "Añadir foto" without
  AI, up to 3 a meal, a viewer with "Quitar foto", "Fotos de tus comidas" in Privacidad; private bucket `meal-photos`,
  signed links, metadata removed; not under 18 nor with `ed_soft_stop`): done with E2E on 2026-12-30 on
  `feat/spec-043-meal-photos` (from the spec 042 branch); migration `0035` applied and `storage:setup` run on dev;
  consent `2026-12-v25`; no new native module. Left: `0035` and `storage:setup` on production, an EAS Update with the
  merge, the phone check, a read of the copy, the privacy policy and the store forms, the professional review.
- Next (ADR 003, ADR 006, ADR 007, plans above): E6 payments → E9 launch → E10 (watch APIs such as Garmin).
