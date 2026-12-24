# 034 — Notifications

- Status: approved on 2026-12-23 (the human accepted the assumptions and the three proposals as written)
- Phase: E8 (`docs/plans/e7-e8-health.md`, row 034; the first of E8)
- Tier: free (the "it is ready" notice only fires for the premium AI jobs)

## Problem / user story

As a user, I want my phone to tell me when something needs me (my weekly review, today's check-in, a
session I planned, a proposal from my professional), so that I do not have to open the app to find out.

As the team, we want few and calm notices: each one can be turned off, none shows body or food numbers,
and none pushes anybody to eat less or train more.

## Assumptions (confirmed in the review)

### Two ways to send

- **What has a time is scheduled on the phone** (local notifications): the review, the check-in and the
  planned sessions. The API's cron runs once a day, at an approximate hour (ADR 009), so it cannot send
  "at 9:00 in the user's time zone"; the phone can, it works offline, and no reminder data leaves it.
- **What happens on the server is pushed**: a professional's proposal and a finished AI job. They go
  through Expo's push service, to the devices the user turned on.
- **Reminders stop by themselves.** The app plans only a few days ahead, each time it opens. Somebody who
  leaves the app gets at most 7 check-in reminders and 4 weekly ones, then silence.

### The five kinds

| Kind       | When                                                                                                    | Text (es)                                    | Opens             | At first |
| ---------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ----------------- | -------- |
| `review`   | Mondays at 9:00 (time editable), from the user's first review on; not if that review was already opened | "Tu revisión de la semana está lista."       | `/review`         | on       |
| `session`  | 60 min before a planned session that has a start time (30, 60 or 120); not if it is already done        | "Hoy tienes un entreno a las 18:00."         | the session's day | on       |
| `proposal` | a linked professional sends a proposal                                                                  | "Tienes una propuesta de tu profesional."    | that proposal     | on       |
| `ready`    | an AI menu or program finishes, or falls back to the free one, while the app is not on screen           | "Ya está lo que pediste. Ábrelo para verlo." | the job's preview | on       |
| `checkin`  | every day at 9:00 (time editable), next 7 days; not on a day with a check-in the user saved             | "¿Cómo has dormido? Cuéntaselo a la app."    | today's check-in  | **off**  |

- The check-in reminder starts off: it is the only daily one, and skipping a check-in has no cost
  (ADR 003).
- The title is always "Personal Trainer". A text never carries a name the user or the professional typed,
  a weight, calories, a load or a streak: anybody may read a lock screen.

### Asking for permission

- **Never at the first start.** Profile → "Notificaciones" has the switches; the phone's permission is asked
  when the user turns on the first one.
- Today offers it **once**, with a card ("¿Quieres que te avise?" · "Elegir avisos" · "Ahora no"), after 3
  different days with the app open, or as soon as a professional is linked. "Ahora no" is final: the way in
  stays in Profile.

### Quiet hours

- 22:00 to 8:00 by default, editable, and can be turned off. A local reminder inside them is not scheduled
  (the screen says so when a chosen time falls inside). A push inside them arrives without sound or
  vibration and does not light the screen.

## Decision that changes the plan

- Row 034 says "nothing with `ed_soft_stop` but the review". Since spec 014 there is **no review** with
  `ed_soft_stop`, so that notice would open nothing. Proposed instead: with `ed_soft_stop` the only notice is
  the professional's proposal, because a person sent it. No review, check-in, session or ready notice.

## Acceptance criteria

### Settings and permission

- **AC1** — Given Profile → "Notificaciones" on a phone, then it lists the five kinds with their switch,
  the times of `review` and `checkin`, the minutes before a session, and the quiet hours. `proposal` shows
  only with a linked professional, and `ready` only on a plan with premium AI. _(free)_
- **AC2** — Given the permission not asked yet, when the user turns on a kind, then the phone asks; granted,
  the kind is on; refused, it stays off and a line says how to allow it, with a button to the phone's
  settings. The permission is never asked anywhere else. _(free)_
- **AC3** — Given the permission removed in the phone's settings, when the app opens, then the screen shows
  every kind as paused with that same line, and nothing is scheduled. _(free)_
- **AC4** — Given 3 different days with the app open, or a new professional link, and no kind ever turned
  on, then Today shows the card once; "Elegir avisos" opens the screen, and "Ahora no" removes the card for
  good on that device. Never with `ed_soft_stop`, except for a new link. _(free)_

### Reminders on the phone

- **AC5** — Given `planReminders(...)` in `@pt/core` (settings, today and the time, the planned sessions,
  check-ins, flags, first review date, opened review), then it returns the list to schedule: kind, local
  date and time, target. The same input gives the same list, at most 40, soonest first (iOS keeps 64). _(free)_
- **AC6** — Given a change in a planned session, a check-in, a workout, the settings or the flags, or the app
  coming to the front, then the phone's list becomes exactly the new one: a deleted, moved or done session,
  and a day with its check-in, leave no reminder. It also works offline. _(free)_
- **AC7** — Given a session without a start time, or a reminder time already past or inside the quiet hours,
  then nothing is scheduled for it. Two sessions within 60 minutes give one reminder. _(free)_
- **AC8** — Given the phone in another time zone, or a clock change, then a reminder keeps its local time
  ("9:00" is 9:00 where the user is) from the next time the app opens. A day that starts at 4:00 (spec 010)
  counts the check-in of its own day. _(free)_

### Pushes

- **AC9** — Given `proposal` or `ready` on, then the device is registered with its push token, language,
  time zone and quiet hours; with both off, on sign-out or when the permission goes, it is removed. A token
  belongs to one account: registering it from another one moves it. _(free)_
- **AC10** — Given a new proposal, then every device of the client with `proposal` on gets one push in its
  language, after the professional's request has answered; a failed push never fails that request. At most
  one an hour per client. A proposal withdrawn before opening it leads to the screen of spec 022 that
  says so. _(free)_
- **AC11** — Given an AI job that ends (`done` or with its fallback) and is not seen yet, then the user's
  devices with `ready` on get one push. With the app on screen it shows nothing: the app already follows the
  job. A failed or cancelled job sends nothing. _(premium)_
- **AC12** — Given Expo's answer or a receipt with `DeviceNotRegistered`, then that device is deleted. The
  receipts are read before the next push and in the daily cron. _(free)_
- **AC13** — Given any push, then its content is the fixed text of its kind plus an opaque target (the kind
  and an id). A test checks every text, es and en: no digits but a clock time, no names, and none of
  the words of weight, calories or eating less. _(free)_

### Opening one

- **AC14** — Given a tap on a notice, with the app open, in the background or closed, then its screen opens
  once, over Today, after sign-in and consent if they are due. A target that no longer exists opens Today.
  Another account's notice opens Today too. _(free)_
- **AC15** — Given the app on screen when a reminder fires, then it shows as a banner without sound, except
  `ready` (AC11) and one whose screen is already open. No badge number on the icon, ever. _(free)_

### Safety and privacy

- **AC16** — Given `ed_soft_stop`, then no kind but `proposal` is scheduled or sent, and the scheduled ones are
  cancelled as soon as the flag is set; the server checks the flag again before a push. Given pregnancy,
  then there is no `review` notice (there is no review). Lifting the flag (spec 017) brings the user's
  settings back. _(free)_
- **AC17** — Given sign-out or "Borrar mi cuenta", then every scheduled notice of the device is cancelled and
  its registration deleted. Given "Descargar mis datos", then it lists the devices (platform, language, time
  zone, dates) without the token, which is a credential. _(free)_
- **AC18** — Given the web app, or Expo Go on Android (it has no push), then the screen says that notices
  work in the phone app, and nothing is asked or registered. _(free)_

## Data changes

| Table        | Column                  | Type                                | Notes                                               |
| ------------ | ----------------------- | ----------------------------------- | --------------------------------------------------- |
| push_devices | id                      | uuid PK default random              |                                                     |
|              | user_id                 | uuid FK profiles cascade            | index                                               |
|              | token                   | text unique                         | Expo push token; never returned, exported or logged |
|              | platform                | enum `push_platform` (ios, android) |                                                     |
|              | locale                  | text                                | `es` or `en`                                        |
|              | time_zone               | text                                | IANA name, checked                                  |
|              | proposals / ready       | boolean / boolean                   | the pushed kinds that are on                        |
|              | quiet_start / quiet_end | smallint null / smallint null       | minutes after midnight; both or neither             |
|              | last_ticket_id          | text null                           | for the receipt (AC12)                              |
|              | last_proposal_push_at   | timestamptz null                    | the hourly limit (AC10)                             |
|              | created_at / updated_at | timestamptz                         | not refreshed in 90 days: deleted by the daily cron |

- RLS: enabled without policies, as `apple_tokens`: only the API reads it, because the token is a credential.
- One additive migration (`0031`). At most 5 devices per user; the oldest goes.
- The settings of the local kinds live on the device, one copy per account (as `reviewPrefs`).

## API contracts

- Schemas to add to `@pt/contracts` (`notifications.ts`): `NOTIFICATION_RULES` (times, horizons, limits),
  `NotificationKindSchema`, `NotificationSettingsSchema` (device), `NotificationTargetSchema` (kind and id),
  `PushDevicePutSchema`, `PushDeviceDeleteSchema`.
- Schemas to change: `ExportResponseSchema` (+ `pushDevices`), `CronDailyResponseSchema` (+ `deletedDevices`).
- `PUT /me/push-device` → 204 / 400 / 401 / 403 (creates or refreshes this device by its token)
- `DELETE /me/push-device` (token in the body) → 204 / 400 / 401 / 403
- `GET /internal/cron/daily` also reads the receipts and deletes the stale devices.
- `@pt/core` (test-first) `notifications/`: `planReminders`, `inQuietHours`, `notificationAllowed(kind, flags)`.
- `apps/api`: `services/push.ts` behind `Deps` (a fake in tests), called with `deps.background` from the
  proposal and job services. `EXPO_ACCESS_TOKEN` in the API's environment; without it nothing is pushed.
- `apps/app`: `lib/notifications/` with one source per platform (`.web.ts`, native, and a scripted one for
  the web mock build), as `lib/health/`.

## UI

- `settings/notifications` (new), linked from Profile: switches, times, minutes before, quiet hours.
- Today: the card of AC4.
- States: not asked, on, refused, paused by the phone, not available (web), offline (the local kinds can
  change; `proposal` and `ready` need a connection, "Necesita conexión").
- i18n (es and en): `notifications.*` (settings, card, the five texts). The server's texts come from
  `@pt/i18n` too.
- Android: two channels, "Recordatorios" and "Avisos", with the names in the user's language.
- E2E (web mock, scripted source): turn on two kinds and see the planned list; a check-in removes today's
  reminder; refused permission; a tapped proposal opens its screen; `ed_soft_stop` empties the list.

## Safety & edge cases

- **Eating disorders:** AC16. No text mentions food, weight, streaks or days without logs.
- **No guilt:** no "you have not logged", "do not lose your streak" or "we miss you", and no second reminder.
- **Minors:** the same kinds and texts; quiet hours are on by default as for everyone.
- **Injury or a lighter week:** a session reminder only names the plan the user has; it never asks to train more.
- **Shift workers:** the times and the quiet hours are the user's, with no assumption about nights.
- **Privacy:** Expo, then Apple or Google, receive the token and the fixed text. "Tienes una propuesta de tu
  profesional" tells a reader that there is one: the kind can be turned off, and the phone can hide the
  text. No change of the health consent is proposed (no health data is sent); the privacy policy names Expo.
- **Exact time:** Android may deliver a few minutes late; the app does not ask for exact alarms.

## Out of scope

- Meal, water, weigh-in and rest-timer reminders; streaks, challenges and points (036); the insights'
  notice (035 adds its kind here).
- The weekly training proposal of spec 031 (it is computed when opened, so nobody knows it before).
- Notices to the professional (a client accepts or rejects), email and web push.
- Buttons on the notice, widgets, Live Activities and a notification inbox in the app.
- Reminders that adapt their time to the user's habits.

## Open questions

Decided by the human on 2026-12-23: with `ed_soft_stop` only the professional's proposal; the check-in
reminder starts off; the `ready` kind stays.

Before release:

- Human setup: the APNs key (EAS creates it), a Firebase project with its FCM V1 key on EAS and
  `google-services.json`, `EXPO_ACCESS_TOKEN` on Vercel with Expo's enhanced push security on, and a new EAS
  build (a native module, so the app version goes to 0.3.0; an EAS Update is not enough).
- Legal check: Expo as a processor in the privacy policy, and whether the consent needs a line.
- Professional review: the texts, and the session reminder for people at risk of compulsive exercise.
- To check when implementing, on the SDK 58 docs: the silent push of the quiet hours on each platform, and
  that `expo-notifications` works in Expo Go for the local kinds.

## Progress

- [x] contracts (2026-12-23) · [x] db (2026-12-23) · [x] core (2026-12-23) · [x] api (2026-12-23) · [x] client (2026-12-23) · [x] ui (2026-12-23) · [x] e2e (2026-12-23)
- Decisions taken during implementation:
  - D1: `pushDevices` of the export and `deletedDevices` of the cron answer are added with the API step, which
    fills them. The kinds are named `proposal` and `ready` everywhere, columns too.
  - D2: "at first on" of the table is what "Elegir avisos" suggests: nothing is on until the user turns it on
    and the phone gives its permission (AC2).
  - D3: the seven days of the check-in count today. A review time before the start of the user's day waits for
    it, since their Monday has not begun. A night read from the health store alone is not an answered check-in.
  - D4: sessions are grouped from the last one that got a reminder: at 18:00, 18:40 and 20:00 there are two.
  - D5: AC11 says both "done or with its fallback" and "a failed job sends nothing". The fallback is built on
    the phone from a failed job, and a program may have none, so the API pushes only for a job that
    `succeeded`. The weekly adjustments (`training_adaptation`) are not something the user asked for and send
    nothing either.
  - D6: on Android the channel decides the sound, so a push inside the quiet hours names a third channel,
    `notices-quiet`; on iOS it goes without `sound` and with `interruptionLevel: passive`.
  - D7: `DELETE /me/push-device` needs no consent: turning the notices off must always work. The hour between
    two proposal pushes counts for the client, so a device registered in between waits too.
  - D8: Expo's error messages may repeat a token, so only their code is read, reported or logged.
  - D9: Android has a third channel, "Avisos en silencio" (D6). The plan is written as local notices whose id
    holds the kind, the moment, the target and the language, so an equal one is never scheduled again.
  - D10: a day answered, a review decided or closed on Today counts as seen, not only one opened.
  - D11: the registration is sent again after a change or after 24 h. On sign-out the app waits up to 3 s for
    the API to forget the phone; when it cannot, the phone drops its own push token.
  - D12: "a new link" of AC4 is any active link while the card was never answered and no kind was ever on.
  - D13: Expo Go on Android counts as "not available" as a whole (AC18); Expo Go on iOS has the reminders of
    the phone but not the two pushed kinds, which are hidden there.
- Checked on the web (390 px light and dark, 1280 px) and with E2E (`notifications.spec.ts`, and the proposal's
  notice in `proposals.spec.ts`). Real notices are **not** checked yet: they need a phone.
- Left for the human: `0031` on production, the setup of the runbook's step 7 point 8, an EAS build of 0.3.0,
  the phone check (permission, a reminder closed and open, the channels, a proposal's push, the quiet hours,
  sign-out), a read of the copy, and the legal and professional checks above.
