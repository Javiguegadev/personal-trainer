# ADR 010: Heart rate, variability and sleep phases as plain data

- Status: accepted (2026-12-29, with spec 040)
- Date: 2026-12-29
- Amends: ADR 007, decision 2 (resting heart rate and HRV wait for a professional's rules) and decision 5
  (only sleep, weight and workouts are read)

## Context

ADR 007 left resting heart rate and variability out until a professional had set readiness rules for them,
because every imported datum must change something visible. The redesign (plan accepted on 2026-12-28) gives
them a place of their own, the Salud and Entreno tabs, before any rule uses them (plan D4).

## Decision

1. **Read and show, do not act.** The app reads sleep phases, resting heart rate, variability, and the heart
   rate and distance of workouts. Being seen by the user is the visible change. No readiness, load, target or
   training rule uses them until the professional review.
2. **Summaries only.** The device sends values per night, per day and per workout. Raw samples, the pulse outside
   workouts and the route are not sent, and the last two are not read.
3. **Apart from the rest.** They live in their own tables and their own route, so no AI context and no
   professional's screen gets them by accident. Sending them to either needs a new decision and a new consent.
4. **Less for those at risk.** No heart data under 18; no heart data or distance with `ed_soft_stop`.
5. Steps and active energy stay out, for the reason in ADR 007.

## Consequences

- New permission texts, consent version, privacy policy, Play declaration and App Review notes, and a native
  build (0.4.0). Devices already connected must be asked again, with a tap of the user.
- Apple Health gives variability as SDNN and Health Connect as RMSSD: the method is stored and the two are never
  compared, so a user who changes platform starts a new history.
- Spec 041 may use them for recovery only after the professional review.
