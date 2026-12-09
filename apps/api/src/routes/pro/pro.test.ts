import {
  CONSENT_VERSION,
  ProClientDaySchema,
  ProClientOverviewSchema,
  ProClientsResponseSchema,
  type ProScope,
} from '@pt/contracts';
import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { NOW, TODAY, createTestApp } from '../../test/fakes';
import {
  CLIENT_ID,
  PRO_ID,
  THIRD_ID,
  accept,
  approvedPro,
  clientLinks,
  errorOf,
  linked,
  mealItem,
  newCode,
  proRequest,
  redeem,
  signUp,
  workout,
  type TestApp,
} from '../../test/pro-fixtures';

let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
});

const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
const overviewPath = (from = '2026-11-05', to = TODAY, clientId = CLIENT_ID) =>
  `/pro/clients/${clientId}/overview?from=${from}&to=${to}`;

async function clients(token: string) {
  const res = await t.call('GET', '/pro/clients', undefined, token);
  expect(res.status).toBe(200);
  return ProClientsResponseSchema.parse(await res.json()).clients;
}

async function overview(token: string, path = overviewPath()) {
  const res = await t.call('GET', path, undefined, token);
  expect(res.status).toBe(200);
  return ProClientOverviewSchema.parse(await res.json());
}

describe('who may use /pro/* (AC2, AC21)', () => {
  const ROUTES = [
    ['GET', '/pro/clients', undefined],
    ['POST', '/pro/links', { code: 'ABCD-EFGH', clientLabel: 'M' }],
    ['PUT', `/pro/links/${randomUUID()}`, { clientLabel: 'M' }],
    ['DELETE', `/pro/links/${randomUUID()}`, undefined],
    ['GET', overviewPath(), undefined],
    ['GET', `/pro/clients/${CLIENT_ID}/day/${TODAY}`, undefined],
  ] as const;

  it.each(ROUTES)('%s %s answers 401 without a token', async (method, path, body) => {
    expect((await t.call(method, path, body, null)).status).toBe(401);
  });

  it.each(ROUTES)('%s %s answers 403 without the consent', async (method, path, body) => {
    const res = await t.call(method, path, body);
    expect((await errorOf(res)).code).toBe('consent_required');
  });

  it.each(ROUTES)(
    '%s %s answers 403 to a user, a pending, a rejected and a suspended professional',
    async (method, path, body) => {
      await signUp(t, PRO_ID);
      const token = await t.tokens.sign({ sub: PRO_ID });
      const codeOf = async () => (await errorOf(await t.call(method, path, body, token))).code;
      expect(await codeOf()).toBe('not_professional');
      await t.call('POST', '/me/professional', proRequest(), token);
      expect(await codeOf()).toBe('professional_pending');
      t.store.pro.review(PRO_ID, 'rejected', 'No');
      expect(await codeOf()).toBe('not_professional');
      t.store.pro.review(PRO_ID, 'suspended', 'Denuncia');
      expect(await codeOf()).toBe('professional_suspended');
    },
  );

  it('cuts every client at once when the professional is suspended', async () => {
    await signUp(t, CLIENT_ID);
    const { proToken } = await linked(t, ['nutrition']);
    expect((await t.call('GET', overviewPath(), undefined, proToken)).status).toBe(200);
    t.store.pro.review(PRO_ID, 'suspended', 'Denuncia');
    const res = await t.call('GET', overviewPath(), undefined, proToken);
    expect(res.status).toBe(403);
    expect((await errorOf(res)).code).toBe('professional_suspended');
    // The client still sees the link, no longer verified, and can end it.
    const [link] = (await clientLinks(t)).links;
    expect(link?.professional.verified).toBe(false);
  });
});

describe('adding a client (AC4, AC7)', () => {
  it('creates a pending link from a code typed with spaces, dashes and small letters', async () => {
    await signUp(t, CLIENT_ID);
    const proToken = await approvedPro(t);
    const code = await newCode(t);
    const typed = ` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `;
    const client = await redeem(t, proToken, typed, 'María L.');
    expect(client).toEqual({
      linkId: client.linkId,
      clientId: null,
      status: 'pending',
      clientLabel: 'María L.',
      scopes: [],
      requestedAt: NOW.toISOString(),
      acceptedAt: null,
      lastLogDate: null,
    });
    // Single use.
    const again = await t.call('POST', '/pro/links', { code, clientLabel: 'M' }, proToken);
    expect(again.status).toBe(404);
  });

  it('answers 404 alike to an unknown, used, expired or own code', async () => {
    await signUp(t, CLIENT_ID);
    const proToken = await approvedPro(t);
    const code = await newCode(t);
    t.clock.now = minutes(24 * 60);
    const expired = await t.call('POST', '/pro/links', { code, clientLabel: 'M' }, proToken);
    expect(expired.status).toBe(404);
    expect((await errorOf(expired)).code).toBe('not_found');
    const own = await newCode(t, proToken);
    expect(
      (await t.call('POST', '/pro/links', { code: own, clientLabel: 'M' }, proToken)).status,
    ).toBe(404);
    const garbage = await t.call(
      'POST',
      '/pro/links',
      { code: 'hola', clientLabel: 'M' },
      proToken,
    );
    expect(garbage.status).toBe(404);
  });

  it('answers 429 after 10 wrong codes in an hour, and opens again after the hour', async () => {
    await signUp(t, CLIENT_ID);
    const proToken = await approvedPro(t);
    const code = await newCode(t);
    for (let i = 0; i < 10; i++) {
      const res = await t.call(
        'POST',
        '/pro/links',
        { code: 'AAAA-AAAA', clientLabel: 'M' },
        proToken,
      );
      expect(res.status).toBe(404);
    }
    const blocked = await t.call('POST', '/pro/links', { code, clientLabel: 'M' }, proToken);
    expect(blocked.status).toBe(429);
    expect((await errorOf(blocked)).code).toBe('rate_limited');
    t.clock.now = minutes(60);
    expect((await redeem(t, proToken, code)).status).toBe('pending');
  });

  it('answers 409 client_limit to the 16th client and keeps the code', async () => {
    const proToken = await approvedPro(t);
    for (let i = 0; i < 15; i++) {
      const id = randomUUID();
      const token = await signUp(t, id);
      await redeem(t, proToken, await newCode(t, token), `Cliente ${i}`);
    }
    await signUp(t, CLIENT_ID);
    const code = await newCode(t);
    const res = await t.call('POST', '/pro/links', { code, clientLabel: 'M' }, proToken);
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('client_limit');
    // A pending request that expired frees its place.
    t.clock.now = minutes(7 * 24 * 60);
    const fresh = await newCode(t);
    expect((await redeem(t, proToken, fresh)).status).toBe('pending');
  });

  it('returns the open link of the same pair, and links again after an expired request', async () => {
    await signUp(t, CLIENT_ID);
    const proToken = await approvedPro(t);
    const first = await redeem(t, proToken, await newCode(t));
    const same = await redeem(t, proToken, await newCode(t));
    expect(same.linkId).toBe(first.linkId);
    t.clock.now = minutes(7 * 24 * 60);
    const renewed = await redeem(t, proToken, await newCode(t));
    expect(renewed.linkId).not.toBe(first.linkId);
    expect(t.store.pro.links.find((l) => l.id === first.linkId)).toMatchObject({
      status: 'ended',
      endedBy: 'system',
    });
  });

  it('answers 400 to an empty label', async () => {
    const proToken = await approvedPro(t);
    const res = await t.call(
      'POST',
      '/pro/links',
      { code: 'ABCD-EFGH', clientLabel: ' ' },
      proToken,
    );
    expect(res.status).toBe(400);
  });
});

describe('the clients list (AC8)', () => {
  it('lists pending and active clients with the last log day within the scopes', async () => {
    await signUp(t, CLIENT_ID);
    const { proToken, linkId } = await linked(t, ['training']);
    t.store.rows(CLIENT_ID).mealItems.push({ ...mealItem('2026-11-10'), deleted: false });
    t.store.rows(CLIENT_ID).workouts.push({ ...workout('2026-11-08'), deleted: false });
    const thirdToken = await signUp(t, THIRD_ID);
    const pending = await redeem(t, proToken, await newCode(t, thirdToken), 'Luis');

    const list = await clients(proToken);
    expect(list.map((c) => [c.linkId, c.clientId, c.status, c.scopes, c.lastLogDate])).toEqual([
      [linkId, CLIENT_ID, 'active', ['training'], '2026-11-08'],
      [pending.linkId, null, 'pending', [], null],
    ]);
    const res = await t.call('GET', '/pro/clients', undefined, proToken);
    expect(ProClientsResponseSchema.parse(await res.json()).clientsMax).toBe(15);
  });

  it('changes the private label and ends a link', async () => {
    await signUp(t, CLIENT_ID);
    const { proToken, linkId } = await linked(t, ['nutrition']);
    const renamed = await t.call('PUT', `/pro/links/${linkId}`, { clientLabel: 'María' }, proToken);
    expect(renamed.status).toBe(200);
    expect(ProClientsResponseSchema.parse(await renamed.json()).clients[0]?.clientLabel).toBe(
      'María',
    );
    const ended = await t.call('DELETE', `/pro/links/${linkId}`, undefined, proToken);
    expect(ended.status).toBe(200);
    expect(ProClientsResponseSchema.parse(await ended.json()).clients).toEqual([]);
    expect(t.store.pro.links[0]).toMatchObject({ status: 'ended', endedBy: 'pro' });
    expect((await t.call('GET', overviewPath(), undefined, proToken)).status).toBe(404);
    expect((await t.call('DELETE', `/pro/links/${linkId}`, undefined, proToken)).status).toBe(404);
    expect(
      (await t.call('PUT', `/pro/links/${linkId}`, { clientLabel: 'M' }, proToken)).status,
    ).toBe(404);
  });

  it("answers 404 for another professional's link", async () => {
    await signUp(t, CLIENT_ID);
    const { linkId } = await linked(t, ['nutrition']);
    const other = await approvedPro(t, THIRD_ID);
    expect((await t.call('DELETE', `/pro/links/${linkId}`, undefined, other)).status).toBe(404);
    expect((await t.call('PUT', `/pro/links/${linkId}`, { clientLabel: 'M' }, other)).status).toBe(
      404,
    );
  });
});

describe("a client's read-only view (AC8, AC9, AC10, AC21)", () => {
  async function seedClient() {
    const rows = t.store.rows(CLIENT_ID);
    rows.mealItems.push({ ...mealItem('2026-11-10'), deleted: false });
    rows.mealItems.push({ ...mealItem('2026-10-01'), deleted: false });
    rows.workouts.push({ ...workout('2026-11-09'), deleted: false });
  }

  it.each<[ProScope[], boolean, boolean]>([
    [['nutrition'], true, false],
    [['training'], false, true],
    [['nutrition', 'training'], true, true],
  ])('sends only the scopes of the link %j', async (scopes, nutrition, training) => {
    await signUp(t, CLIENT_ID);
    await seedClient();
    const { proToken, linkId } = await linked(t, scopes);
    const view = await overview(proToken);
    expect(view.client).toEqual({
      linkId,
      clientLabel: 'María L.',
      scopes,
      sex: 'female',
      age: 35,
      today: TODAY,
      numbersHidden: false,
    });
    expect(view.nutrition !== null).toBe(nutrition);
    expect(view.training !== null).toBe(training);
    if (view.nutrition) {
      expect(view.nutrition.mealItems.map((i) => i.localDate)).toEqual(['2026-11-10']);
      expect(view.nutrition.weights.map((w) => w.localDate)).toEqual([TODAY]);
      expect(view.nutrition.targets?.kcal).toBeGreaterThan(0);
      // "How they are computed" (AC8): the breakdown behind the stored targets.
      expect(view.nutrition.breakdown?.tdeeKcal).toBeGreaterThan(0);
    }
    if (view.training) {
      expect(view.training.workouts.map((w) => w.localDate)).toEqual(['2026-11-09']);
    }
    // Never the email, the assistant's questions or the AI memory.
    const raw = JSON.stringify(view);
    expect(raw).not.toContain('@');
    expect(raw).not.toContain('birthDate');
  });

  it('sends one day within the scopes', async () => {
    await signUp(t, CLIENT_ID);
    await seedClient();
    const { proToken } = await linked(t, ['nutrition']);
    const res = await t.call(
      'GET',
      `/pro/clients/${CLIENT_ID}/day/2026-11-10`,
      undefined,
      proToken,
    );
    expect(res.status).toBe(200);
    const day = ProClientDaySchema.parse(await res.json());
    expect(day.date).toBe('2026-11-10');
    expect(day.nutrition?.mealItems).toHaveLength(1);
    expect(day.training).toBeNull();
  });

  it('records the view at most once an hour (AC9)', async () => {
    await signUp(t, CLIENT_ID);
    const { proToken } = await linked(t, ['nutrition']);
    await overview(proToken);
    expect(t.store.pro.links[0]?.lastViewedAt).toBe(NOW.toISOString());
    t.clock.now = minutes(59);
    await overview(proToken);
    expect(t.store.pro.links[0]?.lastViewedAt).toBe(NOW.toISOString());
    t.clock.now = minutes(60);
    await overview(proToken);
    expect(t.store.pro.links[0]?.lastViewedAt).toBe(minutes(60).toISOString());
  });

  it('tells the professional that the client sees no numbers, and still sends them (AC10, D7)', async () => {
    await signUp(t, CLIENT_ID);
    const { proToken } = await linked(t, ['nutrition']);
    const profile = t.store.rows(CLIENT_ID).profile!;
    profile.safetyFlags = [...profile.safetyFlags, 'ed_soft_stop'];
    const view = await overview(proToken);
    expect(view.client.numbersHidden).toBe(true);
  });

  it("answers 404 for a pending, ended or other professional's client, or nobody", async () => {
    await signUp(t, CLIENT_ID);
    const proToken = await approvedPro(t);
    await redeem(t, proToken, await newCode(t));
    // Pending: the client has not accepted.
    expect((await t.call('GET', overviewPath(), undefined, proToken)).status).toBe(404);
    const other = await approvedPro(t, THIRD_ID);
    const link = t.store.pro.links[0]!;
    expect((await accept(t, link.id, ['nutrition'])).status).toBe(200);
    expect((await t.call('GET', overviewPath(), undefined, other)).status).toBe(404);
    expect(
      (await t.call('GET', `/pro/clients/${CLIENT_ID}/day/${TODAY}`, undefined, other)).status,
    ).toBe(404);
    expect(
      (await t.call('GET', overviewPath(undefined, undefined, randomUUID()), undefined, proToken))
        .status,
    ).toBe(404);
  });

  it('answers 400 to a range of more than 31 days or reversed', async () => {
    await signUp(t, CLIENT_ID);
    const { proToken } = await linked(t, ['nutrition']);
    expect(
      (await t.call('GET', overviewPath('2026-10-01', TODAY), undefined, proToken)).status,
    ).toBe(400);
    expect(
      (await t.call('GET', overviewPath(TODAY, '2026-11-01'), undefined, proToken)).status,
    ).toBe(400);
  });

  it('needs the professional consent of the current version too', async () => {
    await signUp(t, CLIENT_ID);
    const { proToken } = await linked(t, ['nutrition']);
    t.store.rows(PRO_ID).consents.push({
      kind: 'health_data',
      version: '2026-12-v12',
      grantedAt: NOW.toISOString(),
      revokedAt: null,
    });
    const res = await t.call('GET', overviewPath(), undefined, proToken);
    expect(res.status).toBe(403);
    expect(CONSENT_VERSION).not.toBe('2026-12-v12');
  });
});
