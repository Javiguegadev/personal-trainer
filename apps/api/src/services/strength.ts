import {
  STRENGTH_LIMITS,
  type Locale,
  type StrengthCohort,
  type StrengthComparison,
  type StrengthComparisonRequest,
  type StrengthGroup,
  type StrengthReference,
  type StrengthStandingResponse,
} from '@pt/contracts';
import {
  addDays,
  buildStrengthStanding,
  cohortEligible,
  cohortGroup,
  cohortTable,
  labelFor,
  shouldRepublish,
  standingStatus,
  type CohortTable,
} from '@pt/core';
import type { CohortUserRecord, Deps } from '../deps';

/** The first day of the 365-day window that ends on `today` (AC6). */
const windowStart = (today: string) => addDays(today, -(STRENGTH_LIMITS.windowDays - 1));

/** The highest point of a lift's references over the group's age bands (the cohort has no bands). */
function referenceMaxRatio(references: readonly StrengthReference[], exerciseId: string) {
  const points = references
    .filter((r) => r.exerciseId === exerciseId)
    .flatMap((r) => Object.values(r.quantiles));
  return points.length === 0 ? null : Math.max(...points);
}

/**
 * AC8: a lift's cohort from the users of its group: each one counts when `cohortEligible` says so
 * (with their number of sessions of the lift), with their best plausible set (`cohortTable`).
 */
export function cohortOf(
  users: readonly CohortUserRecord[],
  exerciseId: string,
  referenceMax: number | null,
  options: { today: string; includeSynthetic: boolean },
): CohortTable {
  const eligible = users.flatMap((user) => {
    const sessions = user.lifts[exerciseId];
    if (!sessions || !cohortEligible({ ...user.candidate, sessions: sessions.length }, options)) {
      return [];
    }
    return [{ sessions, weights: user.weights, profileWeightKg: user.profileWeightKg }];
  });
  return cohortTable(eligible, referenceMax, options.today);
}

/**
 * The cohorts of the user's lifts (Assumptions, D9): a missing one, or one older than 24 hours, or one
 * computed with the other synthetic setting, is recomputed now; a recomputed table is published only
 * when `shouldRepublish` says so, else only its date moves.
 */
async function freshCohorts(
  deps: Pick<Deps, 'store' | 'strengthCohortSynthetic'>,
  group: StrengthGroup,
  exerciseIds: readonly string[],
  references: readonly StrengthReference[],
  today: string,
  now: Date,
): Promise<StrengthCohort[]> {
  const { store } = deps;
  const includeSynthetic = deps.strengthCohortSynthetic;
  const stored = await store.listStrengthCohorts(group, exerciseIds);
  const maxAgeMs = STRENGTH_LIMITS.cohortMaxAgeHours * 3_600_000;
  const storedOf = (id: string) => stored.find((c) => c.exerciseId === id) ?? null;
  const stale = exerciseIds.filter((id) => {
    const cohort = storedOf(id);
    return (
      cohort === null ||
      now.getTime() - Date.parse(cohort.computedAt) >= maxAgeMs ||
      cohort.includesSynthetic !== includeSynthetic
    );
  });
  if (stale.length === 0) return stored;
  const users = await store.listCohortUsers(group, stale, windowStart(today), today);
  const computedAt = now.toISOString();
  const fresh: StrengthCohort[] = [];
  for (const exerciseId of stale) {
    const next = cohortOf(users, exerciseId, referenceMaxRatio(references, exerciseId), {
      today,
      includeSynthetic,
    });
    const previous = storedOf(exerciseId);
    const publish =
      previous === null ||
      previous.includesSynthetic !== includeSynthetic ||
      shouldRepublish(previous, next);
    const cohort: StrengthCohort = publish
      ? { exerciseId, sex: group, ...next, includesSynthetic: includeSynthetic, computedAt }
      : { ...previous, computedAt };
    await store.saveStrengthCohort(cohort, publish);
    fresh.push(cohort);
  }
  return [...stored.filter((c) => !stale.includes(c.exerciseId)), ...fresh];
}

/**
 * `GET /me/strength/standing` (AC6–AC12, AC14): the user's standing, built by `buildStrengthStanding`
 * in @pt/core from their weight lifts of the window, their weight log, the references of their group
 * and the cohorts, refreshed first. Null without a profile.
 */
export async function loadStrengthStanding(
  deps: Pick<Deps, 'store' | 'strengthCohortSynthetic' | 'now'>,
  userId: string,
  today: string,
  locale: Locale,
): Promise<StrengthStandingResponse | null> {
  const { store } = deps;
  const now = deps.now();
  const [me, comparison] = await Promise.all([
    store.getMe(userId),
    store.getStrengthComparison(userId),
  ]);
  const profile = me.profile;
  if (!profile || !comparison) return null;
  const base = {
    today,
    computedAt: now.toISOString(),
    profile: {
      sex: profile.sex,
      birthDate: profile.birthDate,
      safetyFlags: profile.safetyFlags,
      weightKg: profile.weightKg,
    },
    comparison,
  };
  const status = standingStatus({ ...base.profile, comparison, today });
  const group = cohortGroup(profile.sex, comparison.group);
  if (status !== 'on' || group === null) {
    // Nothing of the user's lifts is read, nor any cohort recomputed (AC5, AC13).
    return buildStrengthStanding({
      ...base,
      weights: [],
      lifts: [],
      references: [],
      cohorts: [],
      names: {},
    });
  }
  const from = windowStart(today);
  const [lifts, weights] = await Promise.all([
    store.listStrengthLifts(userId, from, today),
    store.listWeights(userId, addDays(from, -STRENGTH_LIMITS.bodyWeightWindowDays), today),
  ]);
  const compared = lifts.filter((l) => !l.custom).map((l) => l.exerciseId);
  const references = await store.listStrengthReferences(group, compared);
  const anchorIds = [
    ...new Set(references.flatMap((r) => (r.anchorExerciseId ? [r.anchorExerciseId] : []))),
  ];
  const [cohorts, anchors] = await Promise.all([
    freshCohorts(deps, group, compared, references, today, now),
    store.getLoggableExercises(userId, anchorIds),
  ]);
  return buildStrengthStanding({
    ...base,
    weights: weights.map((w) => ({ localDate: w.localDate, weightKg: w.weightKg })),
    lifts: lifts.map((lift) => ({
      exerciseId: lift.exerciseId,
      name: locale === 'en' ? lift.nameEn : lift.nameEs,
      custom: lift.custom,
      tracking: 'weight_reps',
      sessions: lift.sessions,
    })),
    references,
    cohorts,
    names: Object.fromEntries(anchors.map((a) => [a.id, labelFor(a, locale)])),
  });
}

/**
 * `PUT /me/strength/comparison` (AC13, D5): the setting; `group` only from a user with sex `other`
 * (left out, theirs stays). Refused without a profile.
 */
export async function saveStrengthComparison(
  deps: Pick<Deps, 'store' | 'now'>,
  userId: string,
  request: StrengthComparisonRequest,
): Promise<StrengthComparison | 'no_profile' | 'group_not_allowed'> {
  const { store } = deps;
  const [me, current] = await Promise.all([
    store.getMe(userId),
    store.getStrengthComparison(userId),
  ]);
  if (!me.profile || !current) return 'no_profile';
  const other = me.profile.sex === 'other';
  if (!other && request.group != null) return 'group_not_allowed';
  const next: StrengthComparison = {
    enabled: request.enabled,
    group: other ? (request.group === undefined ? current.group : request.group) : null,
  };
  if (!(await store.setStrengthComparison(userId, next, deps.now()))) return 'no_profile';
  return next;
}
