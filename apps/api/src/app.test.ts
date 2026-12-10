import { ApiErrorSchema, CONSENT_VERSION, HealthResponseSchema } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { createApp } from './app';
import { USER_ID, createTestApp } from './test/fakes';

const app = createApp({ webOrigins: ['http://localhost:8081'], version: 'test' });

describe('GET /health', () => {
  it('returns a response matching the shared contract', async () => {
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    const body = HealthResponseSchema.parse(await res.json());
    expect(body.version).toBe('test');
  });

  it('sets CORS headers for the Expo web origin', async () => {
    const res = await app.request('/health', { headers: { origin: 'http://localhost:8081' } });
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:8081');
  });
});

describe('GET /openapi.json', () => {
  it('documents the health route', async () => {
    const res = await app.request('/openapi.json');
    const doc = (await res.json()) as { paths: Record<string, unknown> };
    expect(doc.paths).toHaveProperty('/health');
  });
});

describe('user routes', () => {
  it('are documented in /openapi.json when deps are configured', async () => {
    const { app: full } = await createTestApp();
    const doc = (await (await full.request('/openapi.json')).json()) as {
      paths: Record<string, unknown>;
    };
    for (const path of [
      '/me',
      '/me/consent',
      '/me/profile',
      '/me/export',
      '/onboarding/targets-preview',
      '/me/week',
      '/me/training-profile',
      '/me/program',
      '/me/program/{id}',
      '/me/plan',
      '/me/plan/meal-items',
      '/me/plan/workouts',
      '/me/apple/authorization',
    ]) {
      expect(doc.paths).toHaveProperty([path]);
    }
  });

  it('are not mounted without deps (missing env in dev)', async () => {
    const res = await app.request('/me');
    expect(res.status).toBe(404);
  });
});

describe('unexpected exceptions (spec 018 AC13)', () => {
  it('answer 500 with a request id and report the route pattern and the account id only', async () => {
    const t = await createTestApp();
    await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
    t.store.writeWeight = async () => {
      throw new Error('connection lost while writing "70 kg"');
    };
    const res = await t.call('PUT', '/me/weights/2026-11-11', {
      weightKg: 70,
      recordedAt: '2026-11-11T09:00:00.000Z',
      today: '2026-11-11',
    });
    expect(res.status).toBe(500);
    const body = ApiErrorSchema.parse(await res.json());
    expect(body.code).toBe('internal_error');
    expect(body.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers.get('x-request-id')).toBe(body.requestId);
    expect(JSON.stringify(body)).not.toContain('70 kg');

    expect(t.monitor.exceptions).toHaveLength(1);
    expect(t.monitor.exceptions[0]?.context).toEqual({
      route: '/me/weights/:localDate',
      method: 'PUT',
      requestId: body.requestId,
      userId: USER_ID,
    });
  });

  it('answer 503 server_busy with a warning when the database has no free connection', async () => {
    const t = await createTestApp();
    await t.call('POST', '/me/consent', { kind: 'health_data', version: CONSENT_VERSION });
    t.store.writeWeight = async () => {
      const refused = Object.assign(
        new Error(
          '(EMAXCONNSESSION) max clients reached in session mode - max clients are limited to pool_size: 15',
        ),
        { code: 'XX000' },
      );
      throw new Error('Failed query: insert into "weights" ...', { cause: refused });
    };
    const res = await t.call('PUT', '/me/weights/2026-11-11', {
      weightKg: 70,
      recordedAt: '2026-11-11T09:00:00.000Z',
      today: '2026-11-11',
    });
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('2');
    const body = ApiErrorSchema.parse(await res.json());
    expect(body.code).toBe('server_busy');
    expect(body.requestId).toBe(res.headers.get('x-request-id'));

    expect(t.monitor.exceptions).toEqual([]);
    expect(t.monitor.warnings).toEqual([
      { message: 'Database busy: no free connection in the pool', fingerprint: ['db-busy'] },
    ]);
  });

  it('are not reported for 4xx answers or AI fallbacks', async () => {
    const t = await createTestApp();
    expect((await t.call('GET', '/me', undefined, null)).status).toBe(401);
    expect((await t.call('PUT', '/me/profile', { nope: true })).status).toBe(403);
    expect((await t.call('GET', '/nope')).status).toBe(404);
    const malformed = await t.app.request('/me/consent', {
      method: 'POST',
      headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
      body: '{not json',
    });
    expect(malformed.status).toBe(400);
    expect(t.monitor.exceptions).toEqual([]);
  });

  it('every answer carries a request id header', async () => {
    const res = await app.request('/health');
    expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });
});
