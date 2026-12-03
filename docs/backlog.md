# Backlog: requests from the human, not yet specified

Ideas and fixes the human asked to keep for later. Each one becomes a spec (`feature-spec`) or a small
fix when its turn comes; move it out of this list then, with the spec or commit that covers it.

## From the phone test of 2026-11-27

### Food logging

- Drinks in millilitres and foods made of ingredients (recipes): specified in
  `docs/specs/020-drinks-recipes.md` (2026-12-03).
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
