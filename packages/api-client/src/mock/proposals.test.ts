import {
  TARGET_OVERRIDE_FORMULA,
  type ProposalPayload,
  type ProposedTargets,
  type ProScope,
} from '@pt/contracts';
import { addDays, targetLimits } from '@pt/core';
import { describe, expect, it } from 'vitest';
import { isApiError } from '../client';
import { CLIENT, PRO, proWorld, TODAY } from '../test/pro-world';
import { MOCK_EXERCISES } from './exercises';
import { MOCK_CATALOG, toMockFood } from './foods';

/** The mock's proposals (spec 022 part b), with the API's rules. */

const DAY = 24 * 3_600_000;
const TOMORROW = addDays(TODAY, 1);
const egg = toMockFood(
  MOCK_CATALOG.find((f) => f.key === 'd-huevo')!,
  'es',
);
const bench = MOCK_EXERCISES.find((e) => e.key === 'press-banca')!;
const SESSION = '91000000-0000-4000-8000-000000000001';

const codeOf = async (call: Promise<unknown>) => {
  const error = await call.then(
    () => null,
    (e: unknown) => e,
  );
  return isApiError(error) ? error.code : error;
};

const plan = (localDate = TOMORROW): ProposalPayload => ({
  kind: 'plan',
  mealItems: [
    {
      localDate,
      mealType: 'breakfast',
      foodId: egg.id,
      portion: { kind: 'serving', servingId: egg.servings[0]!.id, servings: 2 },
    },
  ],
  workouts: [],
});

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
        id: SESSION,
        name: 'Fuerza',
        exercises: [
          { exerciseId: bench.id, sets: 4, repsMin: 6, repsMax: 8, durationS: null, restS: 150 },
        ],
      },
    ],
  },
  base,
});

/** A professional linked to the onboarded client with these scopes; the session is on the client. */
async function linked(scopes: ProScope[] = ['nutrition', 'training']) {
  const w = proWorld();
  await w.approvedPro();
  w.as(CLIENT);
  await w.onboard();
  const linkId = await w.link(scopes);
  return { w, linkId };
}

/** Targets that keep every rule for the client as they are now. */
async function validTargets(w: ReturnType<typeof proWorld>): Promise<ProposedTargets> {
  w.as(CLIENT);
  const { profile } = await w.api().me();
  const l = targetLimits(profile!, TODAY, [])!;
  const kcal = Math.round((l.kcalMin + l.kcalMax) / 20) * 10;
  const proteinG = Math.ceil(1.6 * l.referenceWeightKg);
  const fatG = Math.ceil((kcal * 0.3) / 9);
  return { kcal, proteinG, fatG, carbsG: Math.round((kcal - 4 * proteinG - 9 * fatG) / 4) };
}

async function send(w: ReturnType<typeof proWorld>, payload: ProposalPayload) {
  w.as(PRO);
  const { proposal } = await w.api().sendProposal(CLIENT.userId, { payload, note: 'Para empezar' });
  w.as(CLIENT);
  return proposal;
}

describe('mock proposals: sending (spec 022 AC11–AC13, AC21)', () => {
  it('stores a plan pending with the snapshots; the client sees it with who sent it', async () => {
    const { w } = await linked();
    const sent = await send(w, plan());
    expect(sent).toMatchObject({ status: 'pending', note: 'Para empezar', expiresAt: null });
    if (sent.content.kind !== 'plan') throw new Error('expected a plan');
    expect(sent.content.mealItems[0]).toMatchObject({ label: egg.name, servings: 2 });
    const { proposals } = await w.api().proposals();
    expect(proposals).toEqual([
      expect.objectContaining({
        id: sent.id,
        professional: { fullName: 'Ana García López', professions: ['nutrition', 'training'] },
      }),
    ]);
  });

  it('answers 404 for a scope the link does not hold, 400 for targets out of the rules', async () => {
    const { w } = await linked(['nutrition']);
    w.as(PRO);
    expect(
      await codeOf(w.api().sendProposal(CLIENT.userId, { payload: routine(), note: null })),
    ).toBe('not_found');
    const ok = await validTargets(w);
    w.as(PRO);
    const low = await w
      .api()
      .sendProposal(CLIENT.userId, {
        payload: { kind: 'targets', targets: { ...ok, kcal: 900 } },
        note: null,
      })
      .catch((e: unknown) => e);
    expect(low).toMatchObject({
      code: 'validation_error',
      fields: { 'payload.targets.kcal': 'too_low' },
    });
  });

  it('allows 5 pending per link', async () => {
    const { w } = await linked();
    for (let i = 0; i < 5; i++) await send(w, plan());
    w.as(PRO);
    expect(await codeOf(w.api().sendProposal(CLIENT.userId, { payload: plan(), note: null }))).toBe(
      'proposals_limit',
    );
  });
});

describe('mock proposals: deciding (spec 022 AC15–AC18)', () => {
  it('a plan is added with the proposal id; an edit keeps it (D27)', async () => {
    const { w } = await linked();
    const sent = await send(w, plan());
    await w.api().acceptProposal(sent.id, { replacePlanned: false });
    const { mealItems } = await w.api().getPlan({ from: TODAY, to: addDays(TODAY, 7) });
    expect(mealItems).toEqual([
      expect.objectContaining({ proposalId: sent.id, localDate: TOMORROW }),
    ]);
    expect(await codeOf(w.api().acceptProposal(sent.id, {}))).toBe('proposal_decided');
  });

  it("targets become the targets in use, with the nutritionist's name, until removed", async () => {
    const { w } = await linked(['nutrition']);
    const targets = await validTargets(w);
    const sent = await send(w, { kind: 'targets', targets });
    await w.api().acceptProposal(sent.id, {});
    const me = await w.api().me();
    expect(me.targets).toMatchObject({ ...targets, formulaVersion: TARGET_OVERRIDE_FORMULA });
    expect(me.targetOverride).toMatchObject({
      professionalName: 'Ana García López',
      linkActive: true,
      suspendedAt: null,
    });
    const back = await w.api().removeTargetOverride();
    expect(back.targetOverride).toBeNull();
    expect(back.targets?.formulaVersion).not.toBe(TARGET_OVERRIDE_FORMULA);
  });

  it('an override that breaks a safety rule is suspended once (D29, D37)', async () => {
    const { w } = await linked(['nutrition']);
    const sent = await send(w, { kind: 'targets', targets: await validTargets(w) });
    await w.api().acceptProposal(sent.id, {});
    await w.onboard({ healthFlags: ['pregnancy'] });
    const me = await w.api().me();
    expect(me.targetOverride?.suspendedAt).toBe(w.now().toISOString());
    expect(me.targets?.formulaVersion).not.toBe(TARGET_OVERRIDE_FORMULA);
  });

  it('a routine replaces the client’s; a copy changed since is stale (AC16, D40)', async () => {
    const { w } = await linked(['training']);
    const sent = await send(w, routine());
    await w.api().acceptProposal(sent.id, {});
    const { program } = await w.api().program();
    expect(program).toMatchObject({ name: 'Rutina de Ana', sessions: [{ id: SESSION }] });
    const base = { programId: program!.id, recordedAt: program!.recordedAt };
    const second = await send(w, routine(base));
    await w.api().saveProgram(program!.id, {
      name: 'Mi rutina',
      origin: 'user',
      templateKey: null,
      aiJobId: null,
      sessions: [{ id: SESSION, name: 'Fuerza', exercises: [] }],
      recordedAt: new Date(w.now().getTime() + 60_000).toISOString(),
      locale: 'es',
    });
    expect(await codeOf(w.api().acceptProposal(second.id, {}))).toBe('stale');
    w.as(PRO);
    expect(
      await codeOf(w.api().sendProposal(CLIENT.userId, { payload: routine(base), note: null })),
    ).toBe('stale');
  });

  it('a rejection carries the reason; a withdrawal and the history are recorded', async () => {
    const { w } = await linked();
    const rejected = await send(w, plan());
    await w.api().rejectProposal(rejected.id, { reason: 'Prefiero otra cosa' });
    w.advance(1000);
    const withdrawn = await send(w, plan());
    w.as(PRO);
    await w.api().withdrawProposal(withdrawn.id);
    const { proposals } = await w.api().proProposals(CLIENT.userId);
    expect(proposals.map((p) => [p.status, p.reason])).toEqual([
      ['withdrawn', null],
      ['rejected', 'Prefiero otra cosa'],
    ]);
    w.as(CLIENT);
    const [link] = (await w.api().proLinks()).links;
    expect(link!.history.map((e) => e.kind).filter((k) => k.startsWith('proposal'))).toEqual([
      'proposal_sent',
      'proposal_rejected',
      'proposal_sent',
      'proposal_withdrawn',
    ]);
  });

  it('expires a targets proposal after 14 days (AC18)', async () => {
    const { w } = await linked(['nutrition']);
    const sent = await send(w, { kind: 'targets', targets: await validTargets(w) });
    w.advance(14 * DAY);
    expect(await codeOf(w.api().acceptProposal(sent.id, {}))).toBe('proposal_expired');
  });

  it('narrowing the scopes withdraws what no longer fits; a suspended professional’s are hidden', async () => {
    const { w, linkId } = await linked();
    const meals = await send(w, plan());
    const training = await send(w, routine());
    await w.api().changeProLinkScopes(linkId, { scopes: ['nutrition'] });
    const statuses = new Map((await w.api().proposals()).proposals.map((p) => [p.id, p.status]));
    expect(statuses.get(training.id)).toBe('withdrawn');
    expect(statuses.get(meals.id)).toBe('pending');
    w.review([{ email: PRO.email, action: 'suspend' }]);
    await w.api().professional();
    const listed = (await w.api().proposals()).proposals.map((p) => p.id);
    expect(listed).not.toContain(meals.id);
    expect(await codeOf(w.api().acceptProposal(meals.id, {}))).toBe('not_found');
  });
});

describe('mock proposals: export and deletion (spec 022 AC19, AC20)', () => {
  it('exports both sides; a professional’s deletion keeps what was accepted, without them', async () => {
    const { w } = await linked(['nutrition']);
    const accepted = await send(w, { kind: 'targets', targets: await validTargets(w) });
    await w.api().acceptProposal(accepted.id, {});
    await send(w, plan());
    const exported = (await w.api().exportData()).professionals;
    expect(exported.proposals.map((p) => p.status)).toEqual(['accepted', 'pending']);
    expect(exported.targetOverride).toMatchObject({ removedAt: null });
    w.as(PRO);
    expect((await w.api().exportData()).professionals.sentProposals).toHaveLength(2);
    await w.api().deleteAccount();
    w.as(CLIENT);
    const { proposals } = await w.api().proposals();
    expect(proposals.map((p) => [p.id, p.professional])).toEqual([[accepted.id, null]]);
    expect((await w.api().me()).targetOverride).toMatchObject({ professionalName: null });
  });
});
