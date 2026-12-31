/**
 * Version of the consent text shown to the user. Bump it when the text changes: a consent given to an
 * older version no longer counts, so the app asks again (spec 002 AC13, AC14). Spec 022 names the
 * professionals a user may give access to, and each link records the version it was accepted with.
 * Spec 023 names the water drunk. Spec 024 names the anonymous, aggregate use of the best marks and
 * the weight to compare users' strength. Spec 026 says that published recipes are seen by other users
 * with the alias. Spec 027 names the sleep, weight and workouts read from Apple Health or Health
 * Connect. Spec 025 part (c) names what the AI provider receives for a menu, kept 30 days with the
 * job. Spec 030 names what it receives for a workout program and the injury areas the app keeps.
 * Spec 032 names the tastes and habits the user asks the app to remember, and that the AI reads them.
 * Spec 031 names the logged loads, the effort and the count of tired days the AI explains a weekly
 * training proposal from. Spec 033 names the weekly summaries of the last 12 weeks the coach reads.
 * Spec 035 names the patterns of the last weeks the AI words on the weekly review.
 * Spec 040 names the sleep phases, the resting heart rate, the variability, and the heart rate and
 * distance of the workouts read from Apple Health or Health Connect, never sent to the AI provider.
 * Spec 043 names the plate photos the user chooses to keep with the meal.
 */
export const CONSENT_VERSION = '2026-12-v25';
