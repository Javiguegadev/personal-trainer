# Plan: E7 (premium AI), E8 (insights and engagement) and the health platforms

- Status: accepted on 2026-12-16; the human took every recommendation of D1, D2, D5, D6 and D7; D3 and
  D4 are decided in specs 028 and 029
- Date: 2026-12-16
- Inputs: BLUEPRINT §3, §4, §7, §10; ADR 003, 004, 006, 007; spec 014, 015, 019, 025 (part c)

Each item below becomes a spec (`feature-spec`) when its turn comes; the numbers are proposals and are set
when the spec is written. Every spec keeps the usual rules: touch first, the AI chooses and `core`
computes, evals before a model choice, consent version when a data category is added.

## Track H: Apple Health and Health Connect (ADR 007 layer 1)

ADR 007 places it in E9 (store launch). The beta already ships native builds (TestFlight, Play closed
testing), so it can move earlier; that needs an ADR note (D1).

**Spec 027: health import (read only).**

- Native modules, checked on 2026-12-16 with Context7:
  - iOS: `@kingstinct/react-native-healthkit` + `react-native-nitro-modules`, Expo config plugin (adds
    the `com.apple.developer.healthkit` entitlement and the usage texts). Anchored queries return new and
    deleted samples since the last anchor.
  - Android: `react-native-health-connect` v4 (the Expo plugin ships inside it) + `expo-build-properties`
    (minSdk 26, compile/target 36). `getChanges` returns upserts and deletions since a token; tokens
    expire after 30 days, so a full read of the window is the fallback.
  - Install with `expo install` and run `expo-doctor` to confirm SDK 58 support.
- What is read (ADR 007, unchanged): sleep → the daily check-in prefill (`daily_checkins.source =
health_import`, a typed value wins); weight → `body_measurements` (new `source`); workouts →
  `workouts` (new `source` + `external_id`, no duplicate of a hand-logged one: same external id or
  overlapping time). No steps, active energy, heart rate or HRV.
- Sync on app open and on pull-to-refresh, incremental (anchor or changes token stored on the device),
  sent through the API like a manual entry with the offline queue (ADR 005). Background delivery later
  (D6).
- Screen "Salud conectada" (Profile → Privacidad): connect, the types read, the last sync, disconnect
  (stops reading; imported rows stay unless the user deletes them). `.native.tsx` / `.web.tsx`; in Expo
  Go and on the web an "only in the app from the store" state.
- Consent `CONSENT_VERSION` bump naming each type; export and deletion cover the imported rows; privacy
  policy lists the types.
- New native binary: bump the runtime version (no EAS Update reaches 0.1.x builds); iPhone and Android
  development builds for the phone check (they also unblock the pending checks of specs 016 and 021).
- Human, with lead time: HealthKit capability on the App ID and App Review notes; Play Console health
  apps declaration (a justification per type) and the privacy policy.
- Done when: imported sleep prefills the check-in on both platforms; an imported workout never
  duplicates a hand-logged one; disconnecting stops reading at once.

## Track E7: premium AI

Exit criterion (BLUEPRINT §7): evals ≥ 95 % valid, 0 allergen violations, hard constraints respected,
cost target met (AI under 15 % of the subscription price per paying user).

| #    | Spec                                                                                                                                                                                                                                                                                                                                                   | Model                            | Depends on |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- | ---------- |
| 028  | **AI jobs and premium access.** ADR 009: where long AI work runs (D3); an `ai_jobs` table (status, snapshot, result); the "wait in steps" of spec 019 reused; `PLANS` gains the premium features and their caps; access in the beta (D2); the plan container and `origin` on planned items (ADR 006)                                                   | none                             | —          |
| 029  | **Knowledge base v2.** `guidelines-v2` (EFSA, WHO, ISSN/ACSM on protein, volume, progression, recovery) and study summaries with citations; storage decided here (D4); a `get_guideline` tool                                                                                                                                                          | none (import), Fable as reviewer | —          |
| 025c | **AI meal plan** (already specified, AC10–AC13): Opus picks dish variants through `search_dishes`, `core` scales and replaces any pick that breaks a hard rule, the free plan is the fallback; eval of 50 profiles                                                                                                                                     | Opus 5.5                         | 028        |
| 030  | **AI workout programs.** From goal, focus, days, equipment, experience, injuries and the typical week (work, sport, match days); Opus picks exercises from the catalog, `core` validates injuries, match days, work hours and weekly volume; the result opens in the routine editor (spec 010) to accept, edit or undo; free keeps the starter routine | Opus 5.5                         | 028, 029   |
| 031  | **Adaptive training.** A weekly proposal from adherence, session RPE, records and readiness (accept or reject, like the weekly review of spec 014): `core` computes the progression, the AI explains it and restructures only when a rule asks for it; runs as a weekly job                                                                            | Opus 5.5 (Batch)                 | 028, 030   |
| 032  | **AI memory.** The assistant proposes a fact (`user_memories`: proposed → active → archived), the user confirms, edits or deletes it in "Lo que sé de ti"; only confirmed facts reach a prompt; consent bump                                                                                                                                           | the calling feature              | 028        |
| 033  | **Coach chat.** The questions assistant (015, 019) on Opus with tools (`get_user_stats`, `search_foods`, `search_exercises`, `get_guideline`) and citations, for premium; still questions, not data entry (ADR 004)                                                                                                                                    | Opus 5.5 (eval decides)          | 029, 032   |

Candidates for E7 or later, each a small spec: the shopping list from an accepted plan (spec 025 leaves
it to its own spec), healthy swaps (BLUEPRINT §3, Haiku, 3 a week free).

Human, before the evals of 025c, 030 and 031: the professional reviewer (fixtures and thresholds). Without
it those specs can be built but not closed.

## Track E8: insights and engagement

Exit criterion (BLUEPRINT §7): a weekly summary is generated for all test users.

| #   | Spec                                                                                                                                                                                                                                                                                         | Model             | Depends on |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ---------- |
| 034 | **Notifications.** `expo-notifications`, push tokens, a setting per kind and quiet hours: the weekly review is ready, check-in reminder, a planned session, a professional's proposal. No numbers on the lock screen; none that push eating less; nothing with `ed_soft_stop` but the review | none              | —          |
| 035 | **Weekly insights.** `core` computes the patterns (sleep, stress, adherence, training load against the targets); Haiku writes them with sources through the Batch API; free gets the facts, premium the detailed text                                                                        | Haiku 5.5 (Batch) | 028, 034   |
| 036 | **Challenges, points and achievements.** Weekly personal challenges from the user's history, a points ledger and achievements; never a reward for eating less or losing weight, none with `ed_soft_stop` or `teen_limited`                                                                   | Haiku 5.5         | 034        |

## Proposed order

1. **027 health import**, while the store reviews (HealthKit, Play declaration) run. One development
   build per platform also unblocks the phone checks of 016 and 021.
2. **028 → 029 → 025c → 030 → 032 → 031 → 033** (E7). 025c first because it is already specified.
3. **034 → 035 → 036** (E8). 034 can move ahead of E7 if the beta needs reminders (D5).
4. Then E6 (payments) maps the tiers already present in `PLANS`.

## Decisions

- **D1. Health import before E9?** Recommended: yes, first (free, no AI cost, better data for 031 and
  035); ADR 007 gets an amendment.
- **D2. Who gets the premium features in the beta (no paywall)?** Recommended: the accounts of a lab list
  first (as `ASSISTANT_LAB_EMAILS`), then every beta user with a low daily cap under the global AI budget
  of spec 018, to measure cost before setting prices.
- **D3. Where long AI work runs.** Recommended: interactive generation (meal plan, program) in the request
  with progress over SSE as spec 019, if it fits the function time limit of the API host (check it in the
  ADR); weekly work (031, 035) on Supabase Cron → an internal API route → the Message Batches API.
  **Decided in ADR 009 (spec 028, 2026-12-17):** interactive work runs as a job (202, `waitUntil`, the
  app polls `ai_jobs`), not over SSE; scheduled work uses one daily Vercel cron route.
  **Changed in spec 031 (2026-12-22):** adaptive training is not a weekly batch; `core` computes the
  proposal and the AI explains it in a job when the user opens it. The batch stays for 035.
  **Changed in spec 035 (2026-12-23):** no batch either; Haiku writes the text when the user opens the review.
- **D4. Knowledge storage.** `guidelines-v1` lives as passages in `@pt/core`. Recommended: keep that until
  the corpus outgrows it; pgvector (BLUEPRINT §4) only when retrieval needs it. Decided in 029.
- **D5. E8 before E6?** ADR 003 keeps E7 → E6 → E8. Recommended: 034 notifications may go earlier;
  035 and 036 after E7.
  **Changed in spec 036 (2026-12-24):** no AI in the challenges; `core` picks them and the texts are fixed.
- **D6. Background health sync.** Recommended: no in 027 (sync on open); background delivery in a later
  spec if users ask.
- **D7. First import window.** Recommended: the last 28 days (covers the two-week window of the weekly
  review of spec 014 twice); the spec checks each platform's history limit.
