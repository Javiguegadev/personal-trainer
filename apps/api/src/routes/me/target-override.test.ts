import {
  ClientProposalsResponseSchema,
  ExportResponseSchema,
  MeResponseSchema,
  ProClientOverviewSchema,
  ProProposalResponseSchema,
  TARGET_OVERRIDE_FORMULA,
  WeightSaveResponseSchema,
  type ProposedTargets,
} from '@pt/contracts';
import { targetLimits } from '@pt/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { TODAY, createTestApp, profileInput } from '../../test/fakes';
import { CLIENT_ID, PRO_ID, errorOf, linked, signUp, type TestApp } from '../../test/pro-fixtures';

/**
 * The nutritionist's targets in use (spec 022 AC17, AC19, AC20, D29, D37): what `GET /me`, the
 * professional's overview, the weight save and the export show, and "Volver a mis objetivos
 * calculados".
 */

let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
});

async function me() {
  const res = await t.call('GET', '/me');
  expect(res.status).toBe(200);
  return MeResponseSchema.parse(await res.json());
}

/** Targets that keep every rule for the client as they are now. */
async function validTargets(): Promise<ProposedTargets> {
  const { profile } = await t.store.getMe(CLIENT_ID);
  const l = targetLimits(profile!, TODAY, [])!;
  const kcal = Math.round((l.kcalMin + l.kcalMax) / 20) * 10;
  const proteinG = Math.ceil(1.6 * l.referenceWeightKg);
  const fatG = Math.ceil((kcal * 0.3) / 9);
  return { kcal, proteinG, fatG, carbsG: Math.round((kcal - 4 * proteinG - 9 * fatG) / 4) };
}

/** The client linked with both scopes and the nutritionist's targets accepted. */
async function withOverride() {
  await signUp(t, CLIENT_ID);
  const computed = (await me()).targets!;
  const link = await linked(t, ['nutrition', 'training']);
  const targets = await validTargets();
  const sent = await t.call(
    'POST',
    `/pro/clients/${CLIENT_ID}/proposals`,
    { payload: { kind: 'targets', targets }, note: null },
    link.proToken,
  );
  const { proposal } = ProProposalResponseSchema.parse(await sent.json());
  expect((await t.call('POST', `/me/proposals/${proposal.id}/accept`, {})).status).toBe(200);
  return { ...link, targets, computed, proposalId: proposal.id };
}

const overviewOf = async (proToken: string) => {
  const res = await t.call(
    'GET',
    `/pro/clients/${CLIENT_ID}/overview?from=${TODAY}&to=${TODAY}`,
    undefined,
    proToken,
  );
  expect(res.status).toBe(200);
  return ProClientOverviewSchema.parse(await res.json());
};

describe('DELETE /me/target-override (AC17)', () => {
  it('answers 401 without a token and 403 without the consent', async () => {
    expect((await t.call('DELETE', '/me/target-override', undefined, null)).status).toBe(401);
    const res = await t.call('DELETE', '/me/target-override');
    expect((await errorOf(res)).code).toBe('consent_required');
  });

  it('brings the computed targets back, and answers the same with nothing to remove', async () => {
    const { computed } = await withOverride();
    const res = await t.call('DELETE', '/me/target-override');
    expect(res.status).toBe(200);
    const body = MeResponseSchema.parse(await res.json());
    expect(body.targetOverride).toBeNull();
    expect(body.targets).toEqual(computed);
    expect((await t.call('DELETE', '/me/target-override')).status).toBe(200);
  });
});

describe('the targets in use (AC17, D28)', () => {
  it("are the nutritionist's, with who proposed them", async () => {
    const { targets } = await withOverride();
    const body = await me();
    expect(body.targets).toMatchObject({ ...targets, formulaVersion: TARGET_OVERRIDE_FORMULA });
    expect(body.targetOverride).toMatchObject({
      ...targets,
      professionalName: 'Ana López García',
      linkActive: true,
      suspendedAt: null,
    });
  });

  it('stay when the link ends, saying the nutritionist no longer has access', async () => {
    const { targets, linkId } = await withOverride();
    await t.call('DELETE', `/me/pro-links/${linkId}`);
    const body = await me();
    expect(body.targets?.kcal).toBe(targets.kcal);
    expect(body.targetOverride?.linkActive).toBe(false);
  });

  it('are suspended once when they break a safety rule, and stay suspended (D29, D37)', async () => {
    const { computed } = await withOverride();
    const pregnant = await t.call(
      'PUT',
      '/me/profile',
      profileInput({ healthFlags: ['pregnancy'] }),
    );
    expect(pregnant.status).toBe(200);
    const suspended = await me();
    expect(suspended.targets?.formulaVersion).not.toBe(TARGET_OVERRIDE_FORMULA);
    expect(suspended.targetOverride?.suspendedAt).toBe(t.clock.now.toISOString());
    // The profile is as before again: the computed targets stay until the client decides.
    await t.call('PUT', '/me/profile', profileInput());
    const after = await me();
    expect(after.targets?.kcal).toBe(computed.kcal);
    expect(after.targetOverride?.suspendedAt).toBe(suspended.targetOverride?.suspendedAt);
  });

  it('do not change with a weight save (no "Tus objetivos cambian")', async () => {
    const { targets } = await withOverride();
    const res = await t.call('PUT', `/me/weights/${TODAY}`, {
      weightKg: 66,
      recordedAt: new Date(t.clock.now.getTime() + 60_000).toISOString(),
      today: TODAY,
    });
    expect(res.status).toBe(200);
    expect(WeightSaveResponseSchema.parse(await res.json()).targetsChange).toBeNull();
    expect((await me()).targets?.kcal).toBe(targets.kcal);
  });

  it('show in the professional overview with the limits (AC8, AC13)', async () => {
    const { proToken, targets } = await withOverride();
    const { nutrition } = await overviewOf(proToken);
    expect(nutrition?.targets?.kcal).toBe(targets.kcal);
    expect(nutrition?.targetOverride).toMatchObject({ byYou: true, suspended: false });
    expect(nutrition?.targetLimits?.kcalMin).toBeLessThanOrEqual(targets.kcal);
  });
});

describe('the export and the deletion (AC19, AC20)', () => {
  it('exports the proposals received and the override, removed or not', async () => {
    const { proposalId, targets } = await withOverride();
    await t.call('DELETE', '/me/target-override');
    const res = await t.call('GET', '/me/export');
    const { professionals } = ExportResponseSchema.parse(await res.json());
    expect(professionals.proposals.map((p) => [p.id, p.status])).toEqual([
      [proposalId, 'accepted'],
    ]);
    expect(professionals.targetOverride).toMatchObject({
      ...targets,
      removedAt: t.clock.now.toISOString(),
    });
    const sent = await t.call('GET', '/me/export', undefined, await t.tokens.sign({ sub: PRO_ID }));
    const proSide = ExportResponseSchema.parse(await sent.json()).professionals;
    expect(proSide.sentProposals.map((p) => p.id)).toEqual([proposalId]);
  });

  it("a professional's deletion keeps what their clients accepted, without them", async () => {
    const { proToken, proposalId } = await withOverride();
    const pending = await t.call(
      'POST',
      `/pro/clients/${CLIENT_ID}/proposals`,
      { payload: { kind: 'targets', targets: await validTargets() }, note: null },
      proToken,
    );
    expect(pending.status).toBe(200);
    expect((await t.call('DELETE', '/me', undefined, proToken)).status).toBe(204);
    const res = await t.call('GET', '/me/proposals');
    const { proposals } = ClientProposalsResponseSchema.parse(await res.json());
    expect(proposals.map((p) => [p.id, p.status, p.professional])).toEqual([
      [proposalId, 'accepted', null],
    ]);
    expect((await me()).targetOverride).toMatchObject({
      professionalName: null,
      linkActive: false,
    });
  });
});
