import { describe, expect, it } from 'vitest';
import { MeResponseSchema } from './profile';
import { SafetyEventSchema, SoftStopLiftRequestSchema, SoftStopStatusSchema } from './safety';

describe('safety contracts (spec 017)', () => {
  it('records a raise or a lift with its source and time, nothing else', () => {
    const event = {
      flag: 'ed_soft_stop',
      action: 'raised',
      source: 'assistant',
      createdAt: '2026-11-30T10:00:00.000Z',
    };
    expect(SafetyEventSchema.parse(event)).toEqual(event);
    expect(SafetyEventSchema.safeParse({ ...event, source: 'support' }).success).toBe(false);
    expect(SafetyEventSchema.safeParse({ ...event, flag: 'pregnancy' }).success).toBe(false);
    // Unknown keys (a question's text) are stripped.
    expect(SafetyEventSchema.parse({ ...event, question: 'texto' })).not.toHaveProperty('question');
  });

  it('takes an undo or a lift with the local day', () => {
    expect(SoftStopLiftRequestSchema.safeParse({ kind: 'undo', today: '2026-11-30' }).success).toBe(
      true,
    );
    expect(SoftStopLiftRequestSchema.safeParse({ kind: 'lift', today: '30/11/2026' }).success).toBe(
      false,
    );
    expect(
      SoftStopLiftRequestSchema.safeParse({ kind: 'remove', today: '2026-11-30' }).success,
    ).toBe(false);
  });

  it('gives the status on /me, null without the flag', () => {
    const status = { raisedAt: null, undoUntil: null, liftFrom: null };
    expect(SoftStopStatusSchema.parse(status)).toEqual(status);
    const me = {
      userId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
      consent: { healthData: true, version: null },
      onboardingCompleted: false,
      profile: null,
      dietaryPrefs: null,
      targets: null,
      softStop: null,
    };
    expect(MeResponseSchema.parse(me).softStop).toBeNull();
    expect(MeResponseSchema.safeParse({ ...me, softStop: undefined }).success).toBe(false);
  });
});
