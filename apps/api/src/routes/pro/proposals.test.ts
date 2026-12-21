import {
  ClientProposalResponseSchema,
  ClientProposalsResponseSchema,
  PlanResponseSchema,
  ProgramResponseSchema,
  ProProposalResponseSchema,
  ProProposalsResponseSchema,
  type ProposalPayload,
  type ProposedTargets,
  type ProScope,
  type TargetLimits,
} from '@pt/contracts';
import { addDays, targetLimits } from '@pt/core';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  EXERCISE,
  FOOD,
  NOW,
  TODAY,
  catalogFixture,
  createTestApp,
  exerciseCatalogFixture,
  profileInput,
} from '../../test/fakes';
import {
  CLIENT_ID,
  PRO_ID,
  THIRD_ID,
  clientLinks,
  errorOf,
  linked,
  signUp,
  type TestApp,
} from '../../test/pro-fixtures';

/**
 * A professional's proposals (spec 022 part b): sent within the link's scopes (AC11–AC13, AC21),
 * read by both sides (AC14, AC18), accepted (AC15–AC17), rejected, withdrawn and expired (AC18).
 */

let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
  t.store.catalog = catalogFixture();
  t.store.exerciseCatalog = exerciseCatalogFixture();
});

const TOMORROW = addDays(TODAY, 1);
const proposalsPath = (clientId = CLIENT_ID) => `/pro/clients/${clientId}/proposals`;

/** The client (signed up) linked to the professional with these scopes. */
async function setUp(scopes: ProScope[] = ['nutrition', 'training']) {
  await signUp(t, CLIENT_ID);
  return linked(t, scopes);
}

const egg = (localDate = TOMORROW, mealType: 'breakfast' | 'dinner' = 'breakfast') => ({
  localDate,
  mealType,
  foodId: FOOD.egg,
  portion: { kind: 'serving' as const, servingId: FOOD.eggMedium, servings: 2 },
});

const gymSession = (localDate = TOMORROW) => ({
  kind: 'gym' as const,
  localDate,
  startMinute: 1080,
  name: 'Torso',
  minutes: 60,
  programSessionId: null,
  repeatWorkoutId: null,
});

const plan = (
  mealItems: ReturnType<typeof egg>[] = [egg()],
  workouts: ReturnType<typeof gymSession>[] = [],
): ProposalPayload => ({ kind: 'plan', mealItems, workouts });

const SESSION_A = randomUUID();
const routine = (
  base: { programId: string; recordedAt: string } | null = null,
): ProposalPayload => ({
  kind: 'routine',
  program: {
    name: 'Rutina de Ana',
    origin: 'user',
    templateKey: null,
    aiJobId: null,
    sessions: [
      {
        id: SESSION_A,
        name: 'Fuerza',
        exercises: [
          {
            exerciseId: EXERCISE.bench,
            sets: 4,
            repsMin: 6,
            repsMax: 8,
            durationS: null,
            restS: 150,
          },
        ],
      },
    ],
  },
  base,
});

/** The client's limits as `core` reads them, and targets that keep every rule. */
async function limits(): Promise<TargetLimits> {
  const { profile } = await t.store.getMe(CLIENT_ID);
  const found = targetLimits(profile!, TODAY, []);
  if (!found) throw new Error('the client must allow targets');
  return found;
}

function validTargets(l: TargetLimits): ProposedTargets {
  const kcal = Math.round((l.kcalMin + l.kcalMax) / 20) * 10;
  const proteinG = Math.ceil(1.6 * l.referenceWeightKg);
  const fatG = Math.ceil((kcal * 0.3) / 9);
  return { kcal, proteinG, fatG, carbsG: Math.round((kcal - 4 * proteinG - 9 * fatG) / 4) };
}

async function propose(proToken: string, payload: ProposalPayload, note: string | null = null) {
  return t.call('POST', proposalsPath(), { payload, note }, proToken);
}

async function sent(proToken: string, payload: ProposalPayload = plan()) {
  const res = await propose(proToken, payload, 'Para empezar la semana');
  expect(res.status).toBe(200);
  return ProProposalResponseSchema.parse(await res.json()).proposal;
}

async function mine() {
  const res = await t.call('GET', '/me/proposals');
  expect(res.status).toBe(200);
  return ClientProposalsResponseSchema.parse(await res.json()).proposals;
}

async function theirs(proToken: string) {
  const res = await t.call('GET', proposalsPath(), undefined, proToken);
  expect(res.status).toBe(200);
  return ProProposalsResponseSchema.parse(await res.json());
}

const acceptIt = (id: string, body: object = {}) =>
  t.call('POST', `/me/proposals/${id}/accept`, body);

async function myPlan(from = TODAY, to = addDays(TODAY, 7)) {
  const res = await t.call('GET', `/me/plan?from=${from}&to=${to}`);
  expect(res.status).toBe(200);
  return PlanResponseSchema.parse(await res.json());
}

describe('who may use the proposal routes (AC21)', () => {
  const PRO_ROUTES = [
    ['GET', proposalsPath(), undefined],
    ['POST', proposalsPath(), { payload: plan(), note: null }],
    ['DELETE', `/pro/proposals/${randomUUID()}`, undefined],
  ] as const;
  const CLIENT_ROUTES = [
    ['GET', '/me/proposals', undefined],
    ['POST', `/me/proposals/${randomUUID()}/accept`, {}],
    ['POST', `/me/proposals/${randomUUID()}/reject`, { reason: null }],
  ] as const;

  it.each([...PRO_ROUTES, ...CLIENT_ROUTES])(
    '%s %s answers 401 without a token',
    async (m, p, b) => {
      expect((await t.call(m, p, b, null)).status).toBe(401);
    },
  );

  it.each([...PRO_ROUTES, ...CLIENT_ROUTES])(
    '%s %s answers 403 without the consent',
    async (m, p, b) => {
      expect((await errorOf(await t.call(m, p, b))).code).toBe('consent_required');
    },
  );

  it.each(PRO_ROUTES)('%s %s answers 403 to a user who is not a professional', async (m, p, b) => {
    await signUp(t, CLIENT_ID);
    expect((await errorOf(await t.call(m, p, b))).code).toBe('not_professional');
  });

  it('answers 404 for another professional’s client, an ended link or a scope not held', async () => {
    const { proToken, linkId } = await setUp(['nutrition']);
    // A routine needs training; targets need nutrition and the client has them.
    expect((await propose(proToken, routine())).status).toBe(404);
    expect((await propose(proToken, plan([], [gymSession()]))).status).toBe(404);
    const other = await t.tokens.sign({ sub: THIRD_ID });
    await signUp(t, THIRD_ID);
    await t.call(
      'POST',
      '/me/professional',
      {
        professions: ['nutrition'],
        fullName: 'Otra',
        registryBody: null,
        registryNumber: null,
        country: 'ES',
      },
      other,
    );
    t.store.pro.review(THIRD_ID, 'approved');
    expect((await propose(other, plan())).status).toBe(404);
    expect((await t.call('GET', proposalsPath(), undefined, other)).status).toBe(404);
    await t.call('DELETE', `/me/pro-links/${linkId}`);
    expect((await propose(proToken, plan())).status).toBe(404);
    expect((await t.call('GET', proposalsPath(), undefined, proToken)).status).toBe(404);
  });
});

describe('a plan proposal (AC11, AC14, AC15)', () => {
  it('is stored pending with the snapshots of the client’s foods, and the client sees it', async () => {
    const { proToken } = await setUp();
    const proposal = await sent(proToken, plan([egg()], [gymSession()]));
    expect(proposal).toMatchObject({ status: 'pending', note: 'Para empezar la semana' });
    expect(proposal.expiresAt).toBeNull();
    if (proposal.content.kind !== 'plan') throw new Error('expected a plan');
    expect(proposal.content.mealItems[0]).toMatchObject({
      localDate: TOMORROW,
      label: 'Huevo',
      servings: 2,
      nutrients: { kcal: 154 },
    });
    expect(proposal.content.workouts[0]).toMatchObject({ kind: 'gym', name: 'Torso' });
    const [seen] = await mine();
    expect(seen).toMatchObject({
      id: proposal.id,
      status: 'pending',
      professional: { fullName: 'Ana López García' },
    });
    // Nothing changes until the client accepts.
    expect((await myPlan()).mealItems).toEqual([]);
  });

  it('refuses days outside the horizon and too many sessions on a day', async () => {
    const { proToken } = await setUp();
    const past = await propose(proToken, plan([egg(addDays(TODAY, -1))]));
    expect(past.status).toBe(400);
    expect((await errorOf(past)).fields).toEqual({
      'payload.mealItems.0.localDate': 'out_of_range',
    });
    const crowded = await propose(
      proToken,
      plan(
        [],
        Array.from({ length: 5 }, () => gymSession()),
      ),
    );
    expect((await errorOf(crowded)).fields).toEqual({
      'payload.workouts.4.localDate': 'too_many_sessions',
    });
    const empty = await propose(proToken, plan([], []));
    expect(empty.status).toBe(400);
  });

  it('is added to the plan with the proposal id, or replaces the meal types it fills (D27)', async () => {
    const { proToken } = await setUp();
    // The client had a breakfast and a dinner planned tomorrow.
    const own = (id: string, mealType: string) => ({
      kind: 'quick_add',
      id,
      label: 'Tostadas',
      kcal: 300,
      proteinG: null,
      carbsG: null,
      fatG: null,
      localDate: TOMORROW,
      mealType,
      recordedAt: NOW.toISOString(),
    });
    const breakfast = randomUUID();
    const dinner = randomUUID();
    const planned = await t.call('POST', '/me/plan/meal-items', {
      upserts: [own(breakfast, 'breakfast'), own(dinner, 'dinner')],
      deletes: [],
      locale: 'es',
    });
    expect(planned.status).toBe(200);

    const added = await sent(proToken);
    const res = await acceptIt(added.id);
    expect(res.status).toBe(200);
    expect(ClientProposalResponseSchema.parse(await res.json()).proposal.status).toBe('accepted');
    const afterAdd = (await myPlan()).mealItems;
    expect(afterAdd.map((i) => i.proposalId ?? null).sort()).toEqual([added.id, null, null].sort());
    // Spec 028 AC17: the proposal's item is professional, the client's own items manual.
    expect(afterAdd.map((i) => (i.proposalId ? 'professional' : 'manual')).sort()).toEqual(
      afterAdd.map((i) => i.origin).sort(),
    );

    const replacing = await sent(proToken);
    expect((await acceptIt(replacing.id, { replacePlanned: true })).status).toBe(200);
    const items = (await myPlan()).mealItems;
    // Breakfast was replaced (the client's and the first proposal's); dinner was kept.
    expect(items.map((i) => [i.mealType, i.proposalId ?? null])).toEqual(
      expect.arrayContaining([
        ['dinner', null],
        ['breakfast', replacing.id],
      ]),
    );
    expect(items).toHaveLength(2);
  });

  it('skips the days already passed, and expires once all of them have (D34)', async () => {
    const { proToken } = await setUp();
    const proposal = await sent(proToken, plan([egg(TOMORROW), egg(addDays(TODAY, 2))]));
    t.clock.now = new Date(NOW.getTime() + 2 * 24 * 3_600_000);
    expect((await acceptIt(proposal.id)).status).toBe(200);
    expect((await myPlan(TODAY, addDays(TODAY, 7))).mealItems.map((i) => i.localDate)).toEqual([
      addDays(TODAY, 2),
    ]);

    const late = await sent(proToken, plan([egg(addDays(TODAY, 3))]));
    t.clock.now = new Date(NOW.getTime() + 4 * 24 * 3_600_000);
    const res = await acceptIt(late.id);
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('proposal_expired');
    expect((await mine()).find((p) => p.id === late.id)?.status).toBe('expired');
  });
});

describe('a targets proposal (AC13, AC17)', () => {
  it('is stored only within the rules, with the rule broken next to its field', async () => {
    const { proToken } = await setUp(['nutrition']);
    const l = await limits();
    const ok = validTargets(l);
    const low = await propose(proToken, {
      kind: 'targets',
      targets: { ...ok, kcal: l.kcalMin - 10, carbsG: ok.carbsG - 3 },
    });
    expect(low.status).toBe(400);
    expect((await errorOf(low)).fields).toMatchObject({ 'payload.targets.kcal': 'too_low' });
    const proposal = await sent(proToken, { kind: 'targets', targets: ok });
    expect(proposal.expiresAt).toBe(new Date(NOW.getTime() + 14 * 24 * 3_600_000).toISOString());
  });

  it('cannot be proposed under a pregnancy (targets_not_allowed)', async () => {
    const { proToken } = await setUp(['nutrition']);
    const targets = validTargets(await limits());
    const saved = await t.call('PUT', '/me/profile', profileInput({ healthFlags: ['pregnancy'] }));
    expect(saved.status).toBe(200);
    const res = await propose(proToken, { kind: 'targets', targets });
    expect(res.status).toBe(400);
    expect((await errorOf(res)).code).toBe('targets_not_allowed');
  });

  it('becomes the client’s override when accepted, checked again', async () => {
    const { proToken } = await setUp(['nutrition']);
    const targets = validTargets(await limits());
    const proposal = await sent(proToken, { kind: 'targets', targets });
    expect((await acceptIt(proposal.id)).status).toBe(200);
    expect(t.store.pro.overrides.get(CLIENT_ID)).toMatchObject({
      ...targets,
      proposalId: proposal.id,
      suspendedAt: null,
    });
  });

  it('no longer fits a client who changed since (409 stale)', async () => {
    const { proToken } = await setUp(['nutrition']);
    const proposal = await sent(proToken, {
      kind: 'targets',
      targets: validTargets(await limits()),
    });
    // Now pregnant: no numeric targets.
    await t.call('PUT', '/me/profile', profileInput({ healthFlags: ['pregnancy'] }));
    const res = await acceptIt(proposal.id);
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('stale');
    expect(t.store.pro.overrides.get(CLIENT_ID)).toBeUndefined();
  });

  it('expires after 14 days (AC18)', async () => {
    const { proToken } = await setUp(['nutrition']);
    const proposal = await sent(proToken, {
      kind: 'targets',
      targets: validTargets(await limits()),
    });
    t.clock.now = new Date(NOW.getTime() + 14 * 24 * 3_600_000);
    expect((await errorOf(await acceptIt(proposal.id))).code).toBe('proposal_expired');
    const listed = await theirs(proToken);
    expect(listed.proposals[0]).toMatchObject({ status: 'expired', decidedAt: proposal.expiresAt });
  });
});

describe('a routine proposal (AC12, AC16)', () => {
  it('replaces the client’s routine, or answers 409 stale when it changed since', async () => {
    const { proToken } = await setUp(['training']);
    const proposal = await sent(proToken, routine(null));
    if (proposal.content.kind !== 'routine') throw new Error('expected a routine');
    expect(proposal.content.program.sessions[0]!.exercises[0]!.label).toBe('Press de banca');

    expect((await acceptIt(proposal.id)).status).toBe(200);
    const res = await t.call('GET', '/me/program');
    const program = ProgramResponseSchema.parse(await res.json()).program!;
    expect(program).toMatchObject({ name: 'Rutina de Ana', sessions: [{ id: SESSION_A }] });

    // A copy of that routine, then the client edits it before accepting.
    const base = { programId: program.id, recordedAt: program.recordedAt };
    const second = await sent(proToken, routine(base));
    const edited = await t.call('PUT', `/me/program/${program.id}`, {
      name: 'Mi rutina',
      origin: 'user',
      templateKey: null,
      sessions: [{ id: SESSION_A, name: 'Fuerza', exercises: [] }],
      recordedAt: new Date(NOW.getTime() + 60_000).toISOString(),
      locale: 'es',
    });
    expect(edited.status).toBe(200);
    const stale = await acceptIt(second.id);
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe('stale');
    // Sending a copy already out of date is refused at once (D40).
    expect((await errorOf(await propose(proToken, routine(base)))).code).toBe('stale');
  });
});

describe('decisions, limits and the history (AC18)', () => {
  it('a rejection carries the reason the professional sees', async () => {
    const { proToken } = await setUp();
    const proposal = await sent(proToken);
    const res = await t.call('POST', `/me/proposals/${proposal.id}/reject`, {
      reason: 'Prefiero cenar ligero',
    });
    expect(res.status).toBe(200);
    expect((await theirs(proToken)).proposals[0]).toMatchObject({
      status: 'rejected',
      reason: 'Prefiero cenar ligero',
    });
    const again = await acceptIt(proposal.id);
    expect((await errorOf(again)).code).toBe('proposal_decided');
  });

  it('a professional withdraws a pending one; the history records each decision', async () => {
    const { proToken } = await setUp();
    const proposal = await sent(proToken);
    const res = await t.call('DELETE', `/pro/proposals/${proposal.id}`, undefined, proToken);
    expect(res.status).toBe(200);
    expect(ProProposalResponseSchema.parse(await res.json()).proposal.status).toBe('withdrawn');
    const twice = await t.call('DELETE', `/pro/proposals/${proposal.id}`, undefined, proToken);
    expect(twice.status).toBe(409);
    const [link] = (await clientLinks(t)).links;
    expect(link!.history.filter((e) => e.proposalKind !== null)).toEqual([
      expect.objectContaining({ kind: 'proposal_sent', proposalKind: 'plan' }),
      expect.objectContaining({ kind: 'proposal_withdrawn', proposalKind: 'plan' }),
    ]);
  });

  it('allows 5 pending proposals per link', async () => {
    const { proToken } = await setUp();
    for (let i = 0; i < 5; i++) await sent(proToken);
    const sixth = await propose(proToken, plan());
    expect(sixth.status).toBe(409);
    expect((await errorOf(sixth)).code).toBe('proposals_limit');
    expect((await theirs(proToken)).pendingMax).toBe(5);
  });

  it('ending the link or narrowing its scopes withdraws what no longer fits', async () => {
    const { proToken, linkId } = await setUp();
    const meals = await sent(proToken);
    const routineProposal = await sent(proToken, routine());
    const changed = await t.call('PUT', `/me/pro-links/${linkId}`, { scopes: ['nutrition'] });
    expect(changed.status).toBe(200);
    const statuses = new Map((await mine()).map((p) => [p.id, p.status]));
    expect(statuses.get(routineProposal.id)).toBe('withdrawn');
    expect(statuses.get(meals.id)).toBe('pending');
    await t.call('DELETE', `/me/pro-links/${linkId}`);
    expect((await mine()).find((p) => p.id === meals.id)?.status).toBe('withdrawn');
    expect((await errorOf(await acceptIt(meals.id))).code).toBe('proposal_decided');
  });

  it('hides the pending proposals of a suspended professional (D39)', async () => {
    const { proToken } = await setUp();
    const proposal = await sent(proToken);
    t.store.pro.review(PRO_ID, 'suspended');
    expect(await mine()).toEqual([]);
    expect((await acceptIt(proposal.id)).status).toBe(404);
  });

  it('answers 404 for another client’s proposal', async () => {
    const { proToken } = await setUp();
    const proposal = await sent(proToken);
    const stranger = await signUp(t, THIRD_ID);
    const res = await t.call('POST', `/me/proposals/${proposal.id}/accept`, {}, stranger);
    expect(res.status).toBe(404);
  });
});
