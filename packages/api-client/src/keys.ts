/** Query keys shared by several modules (kept apart so they do not import each other). */

/** `GET /me`: profile, prefs, current targets, consent and onboarding status. */
export const meKey = ['me'] as const;

/**
 * `GET /me/review`: the weekly review and the logging streak (spec 014). A logged weight, meal item or
 * workout can change the streak (AC9), so those writes refetch it.
 */
export const reviewKey = ['review'] as const;

/**
 * `GET /me/challenges` (spec 036): under the review's key, so those writes refetch it. What only the
 * challenges count (water, check-ins, the plan, a recipe) refetches this one.
 */
export const challengesKey = [...reviewKey, 'challenges'] as const;

/**
 * `GET /me/proposals`: the proposals the user received as a client (spec 022 part b). Ending a link
 * or narrowing its scopes withdraws some, so those writes refetch it.
 */
export const proposalsKey = ['proposals'] as const;

/**
 * Prefix of `GET /me/water` days (spec 023). The food log's drinks in ml count as water, and the
 * training of the day raises its target, so those writes refetch it.
 */
export const waterKey = ['water'] as const;

/**
 * Prefix of `GET /me/strength/standing` (spec 024). A saved workout or a weight changes the ratios, and
 * a profile change can change the status, so those writes refetch it.
 */
export const strengthKey = ['strength'] as const;

/**
 * Prefix of the community's lists, recipes, ratings and the user's publications (spec 026). An edit or
 * deletion of one of the user's recipes and a favourite change can change them, so those writes
 * refetch it.
 */
export const communityKey = ['community'] as const;

/**
 * `GET /me/health/metrics` (spec 040): the night of a day goes with its check-in and the heart rate of a
 * workout with the workout, so those deletions refetch it.
 */
export const healthMetricsKey = ['health-metrics'] as const;

/**
 * Prefix of `GET /me/meal-photos` (spec 043). The photos go with the last food of their meal, so moving a
 * food to another meal refetches them.
 */
export const mealPhotosKey = ['meal-photos'] as const;
