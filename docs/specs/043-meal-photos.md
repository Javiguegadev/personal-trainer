# 043 — The photo stays with the meal

- Status: implemented (approved 2026-12-30)
- Phase: redesign, before E6 (`docs/plans/redesign-health-food.md`, part 038b); backlog of 2026-11-27
- Tier: free (no new AI call)

## Problem / user story

As a user who photographs the plate, I want the photo to stay with the meal, so that I can look back at what I
ate and recognise a day at a glance.

Today the photo is read by the AI and thrown away (spec 007 AC16).

## Assumptions (to confirm in the review)

- **Off until the user turns it on** (plan D5, accepted 2026-12-28).
- **A photo belongs to a meal**, which in the app is a day and a type ("Comida del martes"), not to one food.
  Up to 3 per meal: a first course, a second and a dessert.
- **Also without AI:** "Añadir foto" on a meal already logged. That photo never goes to the AI provider.
- **Only the user sees it.** Not a linked professional, not the community, not the assistant or the coach.
- **Not under 18, nor with `ed_soft_stop`.** Minors: less data. `ed_soft_stop`: going back over photos of food
  can feed the checking that the signal warns about.
- **Kept until the user deletes it**, the meal or the account. No expiry.
- **Plate photos only.** Label photos are still thrown away.

## Acceptance criteria

All free.

### Keeping a photo

- **AC1** — Given a draft made from a photo, then a switch "Guardar la foto con la comida" shows under the photo,
  off at first. Its value is remembered in the account (the same switch as AC11), so the next draft starts with it.
- **AC2** — Given the switch on, when the user taps "Añadir N alimentos", then the foods are saved as today and the
  photo is uploaded after them. The log never waits for the photo. Leaving the draft without adding uploads
  nothing.
- **AC3** — Given a failed upload, then the meal stays and shows "No se ha podido guardar la foto" with "Reintentar"
  while the app is open. The photo is not written to the offline queue.
- **AC4** — Given a meal with foods, when the user taps "Añadir foto", then they take one or pick it from the
  gallery, and it is kept without any AI call. The first time, one line says where it is kept, and that tap
  turns on nothing else. With 3 photos the action is not shown.
- **AC5** — Given any photo, then the device makes it at most 1024 px on its longest side and the API removes its
  metadata (EXIF, with the location) before storing it. The API refuses what is not a JPEG or is over 1 MB.

### Seeing and deleting

- **AC6** — Given a meal with photos, then its section in Comida shows them as small pictures under the title. A tap
  opens the photo full screen with the meal and the day, "Quitar foto" and close. A day without photos looks as
  it does today.
- **AC7** — Given "Quitar foto", then it asks once and deletes the file at once, without undo.
- **AC8** — Given a meal whose last food is deleted, then its photos stop showing. "Deshacer" brings them back. After
  24 hours without foods, the nightly job deletes them.
- **AC9** — Given that the last food of a meal is moved to another meal, then its photos go with it, even past 3.
  "Repetir" and copying a day never copy photos.
- **AC10** — Given no connection, then photos seen before show if the device still has them; the others show an empty
  frame with "Sin conexión". Upload and "Quitar foto" need a connection.

### Privacy

- **AC11** — Given Ajustes → Privacidad, then "Fotos de tus comidas" has the switch, how many are kept, and "Borrar
  todas las fotos", which asks once. Turning the switch off keeps the photos already stored and says so.
- **AC12** — Given a user under 18 or with `ed_soft_stop`, then the draft switch, "Añadir foto" and the pictures are not
  shown and the API refuses a new photo (403). The photos kept before stay stored, and AC11 still shows
  the count and "Borrar todas las fotos".
- **AC13** — Given the consent text, then it says that a plate photo is kept only when the user asks for it, where,
  that nobody else sees it, and that a kept photo is not sent to the AI again. `CONSENT_VERSION` goes up. The
  sentences "La foto no se guarda" and "No guardamos ninguna imagen" are corrected wherever they stop being true.
- **AC14** — Given "Descargar mis datos", then the export lists each photo with its day, meal and a link valid for
  24 hours, and the screen says that the links expire.
- **AC15** — Given "Borrar mi cuenta", then the files are deleted before the account. If the storage fails, the account
  is deleted all the same, the error is reported, and the nightly job deletes the files left without an account.
- **AC16** — Given a photo, then it lives in a private bucket and is seen only through a link signed by the API for
  1 hour, after checking the owner. Another user's photo is 404. Links and file names never reach the logs or
  Sentry.
- **AC17** — Given 20 photos kept in a UTC day by a user, then the next one is refused with 429 and a plain sentence.

### Checks

- **AC18** — Playwright on the mock build covers AC1, AC2, AC4, AC6, AC7, AC8, AC11 and AC12.

## Data changes

Migration `0035`.

| Table       | Column           | Type                   | Notes                                      |
| ----------- | ---------------- | ---------------------- | ------------------------------------------ |
| meal_photos | id               | uuid                   | primary key, made by the device            |
| meal_photos | user_id          | uuid                   | cascade from `profiles`                    |
| meal_photos | local_date       | date                   | index with `user_id`                       |
| meal_photos | meal_type        | `meal_type`            |                                            |
| meal_photos | width, height    | smallint               | so the frame has its shape before it loads |
| meal_photos | bytes            | integer                | 1–1 000 000                                |
| meal_photos | created_at       | timestamptz            |                                            |
| profiles    | keep_meal_photos | boolean, default false | the switch of AC1 and AC11                 |

RLS: users read only their own rows; every write goes through `apps/api`.

**Files:** a private Supabase Storage bucket `meal-photos`, JPEG only, 1 MB a file, no policy for users. The path is
`<user_id>/<photo_id>.jpg`. An idempotent script in `@pt/db` (`storage:setup`) creates it on dev and production,
because files and buckets are handled through the Storage API and not by SQL. The API uploads with the server key and
no user token, so the files have no owner in Storage; an owner would block the deletion of the account.

This adds the `meal_photos` table instead of the `meals` row that BLUEPRINT §5 expected; the blueprint is updated
in the same change.

## API contracts

- `@pt/contracts`: `MealPhotoSchema` (`id`, `localDate`, `mealType`, `width`, `height`, `url`, `urlExpiresAt`),
  `MealPhotoUploadSchema` (`localDate`, `mealType`, `image`), `MealPhotosResponseSchema`, `MEAL_PHOTO_LIMITS`;
  `ExportResponseSchema` gains `mealPhotos`; the profile gains `keepMealPhotos`.
- `PUT /me/meal-photos/{id}` → 200 / 400 / 401 / 403 / 409 `meal_photos_full` / 413 / 429. The same id twice leaves one photo.
- `GET /me/meal-photos?from&to` (31 days at most) → 200 / 400 / 401 / 403. A route of its own: the food log, which
  reaches AI contexts and professionals, never carries photos.
- `DELETE /me/meal-photos/{id}` → 204, also when it does not exist · `DELETE /me/meal-photos` → 204 (all).
- `GET /me/meal-photos/summary` → the count for AC11, also for the users of AC12.
- `GET /internal/cron/daily` also deletes photos of meals without foods for 24 hours, and files without a row
  or an account.
- `@pt/core` (test-first): `stripJpegMetadata`, `mealPhotosAllowed(flags)`, `photosToFollow` (AC9), `expiredMealPhotos` (AC8).

## UI

- `MealDraftView` (switch), `MealSection` (pictures and "Añadir foto"), a full-screen viewer, a card in
  `settings/privacy.tsx`.
- States: uploading, failed with retry, loading frame, link expired (asked for again without a message), offline.
- A picture's screen-reader name is "Foto de la comida del martes 29"; the app never describes what is on it.
- `es` and `en`, 360 px, large text, dark and light.

## Safety & edge cases

- No score, comparison or comment on a photo (plan D6).
- A photo can show other people: it stays private, and the first-time line suggests framing only the plate.
- If the signal of `ed_soft_stop` appears later, the pictures disappear without a message about photos.
- **Space:** Supabase Free gives 1 GB of files and 5 GB of traffic a month, for the whole project. At about 200 KB a
  photo that is some 5 000 photos: 10 people keeping 3 a day fill it in about 5 months. The runbook gains a
  monthly look at the space used.
- **Backups:** the database backups do not include the files. A lost file shows as an empty frame and can be removed.

## Production

Migration `0035`, `storage:setup`, a new consent version (users accept once more), the privacy policy, and "Photos or
Videos" in the App Store and Play data forms. JavaScript only: it runs on the native build 0.4.0.

## Out of scope

- Photos for a professional or the community; photos of the body; a gallery or a month in photos.
- Sending a kept photo to the AI again; photos in the weekly review or the insights.
- Keeping the photo on the phone's own gallery; editing or cropping.

## Open questions

- Legal check: the new paragraph of the consent and the privacy policy.
- Professional review: whether photos should also be hidden with other signals than `ed_soft_stop`.

## Progress

- [x] contracts · [x] db · [x] core · [x] api · [x] client · [x] ui · [x] e2e
- AC1–AC17 are covered by tests at the level that proves each: Playwright (AC1, AC2, AC4–AC8, AC10–AC12), the client
  (AC3, AC9), the API and the dev project's Storage and database (AC5, AC8, AC9, AC14–AC17).
- Decisions taken during implementation:
  - **D1** The switch lives in `GET/PUT /me/meal-photos/settings` with the count (instead of `summary` and the
    profile), so neither the profile nor what reads it knows about photos.
  - **D2** Photos also show on the screen of a past day, with "Añadir foto" where foods can be added.
  - **D3** The 24 hours without foods (AC8) and following the last food (AC9) are rules of the store in SQL, not
    functions of `core`: both need the rows as they are at that moment.
  - **D4** A food that changes meal is written in one transaction with its photos, under the same lock as an upload:
    a failure halfway or two moves at once never leave photos on an empty meal (review).
  - **D5** The API checks the limits before it writes the file, and again with the row.
  - **D6** The line of AC4 shows until the first photo is kept, instead of remembering that it was seen.
  - **D7** A refused upload (the meal is full, the day's limit) says why and offers only "Descartar foto".
  - **D8** The consent says that the photo of a deleted meal goes "in about two days": 24 hours, then the nightly job.
  - **D9** The request log replaces the id of a photo, which is the name of its file.
  - Known limit: moving the last food by mistake onto a meal that has foods, and back, leaves the photos in the
    second meal.
- Left for the human: the phone check (camera, gallery, a photo taken sideways, a photo seen without a connection),
  a read of the copy and of the consent text, the Open questions, and the production steps (runbook step 7.10).
