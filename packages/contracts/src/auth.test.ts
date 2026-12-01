import { describe, expect, it } from 'vitest';
import { AppleAuthorizationRequestSchema } from './auth';
import { ApiErrorCodeSchema, ApiErrorSchema } from './errors';

describe('beta readiness contracts (spec 018)', () => {
  it("takes Apple's authorization code, trimmed and bounded", () => {
    expect(AppleAuthorizationRequestSchema.parse({ authorizationCode: ' c0de ' })).toEqual({
      authorizationCode: 'c0de',
    });
    expect(AppleAuthorizationRequestSchema.safeParse({ authorizationCode: '  ' }).success).toBe(
      false,
    );
    expect(
      AppleAuthorizationRequestSchema.safeParse({ authorizationCode: 'x'.repeat(2001) }).success,
    ).toBe(false);
  });

  it('names the invite and configuration failures', () => {
    for (const code of ['not_invited', 'invite_removed', 'misconfigured', 'apple_unavailable']) {
      expect(ApiErrorCodeSchema.safeParse(code).success).toBe(true);
    }
  });

  it('carries the request id of a 500 and the missing variable names of a 503', () => {
    const body = {
      code: 'misconfigured',
      message: 'The server is not configured',
      fields: { SENTRY_DSN: 'missing' },
      requestId: 'req_123',
    };
    expect(ApiErrorSchema.parse(body)).toEqual(body);
  });
});
