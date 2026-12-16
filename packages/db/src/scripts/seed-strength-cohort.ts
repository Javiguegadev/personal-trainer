/**
 * The synthetic users of spec 024 (AC16), in the DEV project only (decision D3):
 *
 *   pnpm --filter @pt/db seed:strength-cohort            create them (a second run changes nothing)
 *   pnpm --filter @pt/db seed:strength-cohort --remove   delete them
 *
 * Creates 400 auth users through the Supabase admin API (`synthetic-024-NNN@example.test`, no
 * password: no one signs in as them), each with a profile marked `synthetic`, the current health-data
 * consent and gym sessions whose ratios come from `strength_references` (see `strength-cohort-plan.ts`).
 * The API counts them only with `STRENGTH_COHORT_SYNTHETIC=include`. Run `import:strength` first.
 */
import { CONSENT_VERSION, type AgeBand } from '@pt/contracts';
import { and, desc, eq, inArray, isNull, like } from 'drizzle-orm';
import { authUsers } from 'drizzle-orm/supabase';
import { createDb, type Db } from '../client';
import {
  consents,
  exercises,
  profiles,
  strengthCohorts,
  strengthReferences,
  workoutSets,
  workouts,
} from '../schema';
import {
  SEED_USAGE,
  devEnvironment,
  parseSeedCommand,
  type SeedEnvironment,
} from './strength-cohort-command';
import {
  SYNTHETIC_EMAIL_LIKE,
  seedActions,
  syntheticPlan,
  type SeedLift,
  type SyntheticUser,
} from './strength-cohort-plan';

/** Requests to the admin API at a time. */
const CONCURRENCY = 6;

async function inPool<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await work(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
}

function adminApi(env: SeedEnvironment) {
  const headers = {
    apikey: env.serviceRoleKey,
    authorization: `Bearer ${env.serviceRoleKey}`,
    'content-type': 'application/json',
  };
  return {
    async createUser(email: string): Promise<string> {
      const res = await fetch(`${env.supabaseUrl}/auth/v1/admin/users`, {
        method: 'POST',
        headers,
        // Confirmed, so Supabase sends no email; no password, so no one can sign in.
        body: JSON.stringify({ email, email_confirm: true, user_metadata: { synthetic: true } }),
      });
      if (!res.ok) throw new Error(`Supabase admin createUser failed with HTTP ${res.status}`);
      return ((await res.json()) as { id: string }).id;
    },
    async deleteUser(id: string): Promise<void> {
      const res = await fetch(`${env.supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      if (!res.ok && res.status !== 404) {
        throw new Error(`Supabase admin deleteUser failed with HTTP ${res.status}`);
      }
    },
  };
}

/** The lifts with a reference, with their tables by sex and age band. */
async function loadLifts(db: Db): Promise<SeedLift[]> {
  const rows = await db
    .select({
      exerciseId: strengthReferences.exerciseId,
      sex: strengthReferences.sex,
      ageBand: strengthReferences.ageBand,
      quantiles: strengthReferences.quantiles,
      key: exercises.key,
      label: exercises.nameEs,
    })
    .from(strengthReferences)
    .innerJoin(exercises, eq(exercises.id, strengthReferences.exerciseId))
    .where(and(eq(exercises.tracking, 'weight_reps'), isNull(exercises.deletedAt)));
  const lifts = new Map<string, SeedLift>();
  for (const row of rows) {
    const lift = lifts.get(row.exerciseId) ?? {
      exerciseId: row.exerciseId,
      key: row.key,
      label: row.label,
      references: {},
    };
    // The check constraint keeps `other` out of `strength_references`.
    const sex = row.sex as 'female' | 'male';
    const bands: Partial<Record<AgeBand, typeof row.quantiles>> = lift.references[sex] ?? {};
    bands[row.ageBand] = row.quantiles;
    lift.references[sex] = bands;
    lifts.set(row.exerciseId, lift);
  }
  return [...lifts.values()];
}

/** Every synthetic auth user: the seed's emails, and any profile marked synthetic. */
async function syntheticAuthUsers(db: Db): Promise<{ id: string; email: string | null }[]> {
  const byEmail = await db
    .select({ id: authUsers.id, email: authUsers.email })
    .from(authUsers)
    .where(like(authUsers.email, SYNTHETIC_EMAIL_LIKE));
  const marked = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.synthetic, true));
  const known = new Set(byEmail.map((u) => u.id));
  return [
    ...byEmail,
    ...marked.filter((p) => !known.has(p.id)).map((p) => ({ id: p.id, email: null })),
  ];
}

/** The profile, the consent and the workouts of one synthetic user, together. */
async function writeUser(db: Db, id: string, user: SyntheticUser, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.insert(profiles).values({
      id,
      sex: user.sex,
      birthDate: user.birthDate,
      heightCm: user.heightCm,
      weightKg: user.weightKg,
      goal: user.goal,
      requestedGoal: user.goal,
      onboardingCompletedAt: now,
      synthetic: true,
    });
    await tx
      .insert(consents)
      .values({ userId: id, kind: 'health_data', version: CONSENT_VERSION, grantedAt: now });
    const rows = user.workouts.map((workout) => ({ id: crypto.randomUUID(), workout }));
    if (rows.length === 0) return;
    await tx.insert(workouts).values(
      rows.map(({ id: workoutId, workout }) => ({
        id: workoutId,
        userId: id,
        localDate: workout.localDate,
        kind: 'gym' as const,
        startedAt: new Date(`${workout.localDate}T18:00:00.000Z`),
        minutes: workout.minutes,
        inputMethod: 'live' as const,
        recordedAt: now,
      })),
    );
    await tx.insert(workoutSets).values(
      rows.flatMap(({ id: workoutId, workout }) =>
        workout.sets.map((set) => ({
          workoutId,
          userId: id,
          exerciseId: set.exerciseId,
          exerciseLabel: set.label,
          tracking: 'weight_reps' as const,
          position: set.position,
          setNumber: set.setNumber,
          reps: set.reps,
          weightKg: set.weightKg,
        })),
      ),
    );
  });
}

/** Cohorts computed with synthetic users are stale once they change: the next read recomputes them. */
async function dropSyntheticCohorts(db: Db): Promise<number> {
  const dropped = await db
    .delete(strengthCohorts)
    .where(eq(strengthCohorts.includesSynthetic, true))
    .returning({ exerciseId: strengthCohorts.exerciseId });
  return dropped.length;
}

async function seed(db: Db, env: SeedEnvironment): Promise<void> {
  const lifts = await loadLifts(db);
  if (lifts.length === 0) throw new Error('No strength references: run import:strength first.');
  const now = new Date();
  const plan = syntheticPlan({ lifts, today: now.toISOString().slice(0, 10) });

  const auth = await syntheticAuthUsers(db);
  const ids = auth.map((u) => u.id);
  const [profileRows, consentRows] = ids.length
    ? await Promise.all([
        db.select({ id: profiles.id }).from(profiles).where(inArray(profiles.id, ids)),
        db
          .selectDistinctOn([consents.userId], {
            userId: consents.userId,
            version: consents.version,
          })
          .from(consents)
          .where(
            and(
              inArray(consents.userId, ids),
              eq(consents.kind, 'health_data'),
              isNull(consents.revokedAt),
            ),
          )
          .orderBy(consents.userId, desc(consents.grantedAt)),
      ])
    : [[], []];
  const actions = seedActions(
    plan,
    {
      authIdByEmail: new Map(auth.flatMap((u) => (u.email ? [[u.email, u.id] as const] : []))),
      profileIds: new Set(profileRows.map((p) => p.id)),
      consentByUser: new Map(consentRows.map((c) => [c.userId, c.version])),
    },
    CONSENT_VERSION,
  );
  const changes = actions.create.length + actions.complete.length + actions.reconsent.length;
  if (changes === 0) {
    console.log(`Nothing to do: the ${plan.length} synthetic users are there.`);
    return;
  }

  const admin = adminApi(env);
  let done = 0;
  const progress = () => {
    done++;
    if (done % 50 === 0) console.log(`  ${done} users written`);
  };
  await inPool(actions.complete, async ({ id, user }) => {
    await writeUser(db, id, user, now);
    progress();
  });
  await inPool(actions.create, async (user) => {
    const id = await admin.createUser(user.email);
    await writeUser(db, id, user, now);
    progress();
  });
  if (actions.reconsent.length > 0) {
    await db.insert(consents).values(
      actions.reconsent.map((userId) => ({
        userId,
        kind: 'health_data' as const,
        version: CONSENT_VERSION,
        grantedAt: now,
      })),
    );
  }
  const dropped = await dropSyntheticCohorts(db);
  const sets = plan.reduce((n, u) => n + u.workouts.reduce((m, w) => m + w.sets.length, 0), 0);
  console.log(
    [
      `Synthetic users: ${actions.create.length} created, ${actions.complete.length} completed, ` +
        `${actions.reconsent.length} with the consent renewed (${plan.length} planned, ` +
        `${lifts.length} lifts, ${sets} sets in all).`,
      `${dropped} cohort(s) with synthetic users dropped: the next read recomputes them.`,
      'The API counts them only with STRENGTH_COHORT_SYNTHETIC=include in .env.',
    ].join('\n'),
  );
}

async function remove(db: Db, env: SeedEnvironment): Promise<void> {
  const users = await syntheticAuthUsers(db);
  const admin = adminApi(env);
  // Deleting the auth user cascades to the profile, the consents, the workouts and their sets.
  await inPool(users, (user) => admin.deleteUser(user.id));
  const dropped = await dropSyntheticCohorts(db);
  console.log(
    `Removed ${users.length} synthetic user(s) and ${dropped} cohort(s) that counted them.`,
  );
}

async function main(): Promise<void> {
  const command = parseSeedCommand(process.argv.slice(2));
  if ('error' in command) {
    console.error(`${command.error}\n\n${SEED_USAGE}`);
    process.exitCode = 1;
    return;
  }
  const env = devEnvironment(process.env);
  if ('error' in env) {
    console.error(`Refused: ${env.error}\n\n${SEED_USAGE}`);
    process.exitCode = 1;
    return;
  }
  const db = createDb(env.databaseUrl, { max: CONCURRENCY });
  try {
    if (command.action === 'remove') await remove(db, env);
    else await seed(db, env);
  } finally {
    await db.$client.end();
  }
}

await main();
