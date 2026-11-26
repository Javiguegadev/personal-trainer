/** Query keys shared by several modules (kept apart so they do not import each other). */

/** `GET /me`: profile, prefs, current targets, consent and onboarding status. */
export const meKey = ['me'] as const;

/**
 * `GET /me/review`: the weekly review and the logging streak (spec 014). A logged weight, meal item or
 * workout can change the streak (AC9), so those writes refetch it.
 */
export const reviewKey = ['review'] as const;
