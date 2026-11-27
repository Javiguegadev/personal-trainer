# Backlog: requests from the human, not yet specified

Ideas and fixes the human asked to keep for later. Each one becomes a spec (`feature-spec`) or a small
fix when its turn comes; move it out of this list then, with the spec or commit that covers it.

## From the phone test of 2026-11-27

### UX fixes (small)

- **Hide the keyboard after saving.** When a form is saved, the keyboard should close
  (`Keyboard.dismiss()` on submit, or the screen closes). Check every form with a save button.
- **No autofocus when adding a meal.** The text field of "Añadir comida" should not take the focus on
  open, so the keyboard does not appear at first; the user taps the field when they want to type.

### Food logging

- **Drinks in millilitres.** Drinks (milk, juice, a shake, a soft drink) should show and take their
  amount in ml, not g. Needs a density or "1 ml = 1 g" rule per food, the unit on the catalog food and
  the serving, and conversion only at the UI edge (`core/units`); nutrition stays per 100 g or 100 ml.
- **Foods made of ingredients (recipes).** Create a food such as a shake from a list of ingredients
  and their amounts, instead of typing its kcal, protein and so on: `core` computes the nutrition from
  the ingredients (snapshotted, as every log entry). Today the user's own foods (spec 006) take
  nutrition per 100 g by hand.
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
