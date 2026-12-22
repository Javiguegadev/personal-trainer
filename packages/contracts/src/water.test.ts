import { describe, expect, it } from 'vitest';
import { CONSENT_VERSION } from './consent-version';
import {
  WATER_FORMULA,
  WATER_LIMITS,
  WaterDayResponseSchema,
  WaterEntryUpsertRequestSchema,
  WaterOwnTargetRequestSchema,
  WaterTargetPartSchema,
  type WaterDayResponse,
  type WaterEntryUpsertRequest,
} from './water';

const request: WaterEntryUpsertRequest = {
  localDate: '2026-12-14',
  ml: 250,
  drankAt: '2026-12-14T10:00:00.000+01:00',
  recordedAt: '2026-12-14T10:00:00.000+01:00',
  today: '2026-12-14',
};

describe('water contracts (spec 023)', () => {
  it('accepts entries of 10–2000 whole ml and refuses the rest (AC12)', () => {
    for (const ml of [WATER_LIMITS.entryMinMl, 250, 500, WATER_LIMITS.entryMaxMl]) {
      expect(WaterEntryUpsertRequestSchema.safeParse({ ...request, ml }).success).toBe(true);
    }
    for (const ml of [0, 9, 2001, 250.5, -250]) {
      const result = WaterEntryUpsertRequestSchema.safeParse({ ...request, ml });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(['ml']);
    }
  });

  it('accepts an own target of 0.5–5 L, or null to go back to the computed one (AC3)', () => {
    for (const ml of [500, 2400, 5000, null]) {
      expect(WaterOwnTargetRequestSchema.safeParse({ ml }).success).toBe(true);
    }
    for (const ml of [499, 5001, 2400.5]) {
      expect(WaterOwnTargetRequestSchema.safeParse({ ml }).success).toBe(false);
    }
  });

  it('has the limits and the values of water-v1', () => {
    expect(WATER_LIMITS).toMatchObject({
      glassMl: 250,
      bottleMl: 500,
      dayMaxMl: 10_000,
      cautionDayMl: 5000,
      cautionWindowMl: 1000,
      cautionWindowMinutes: 60,
      targetMinMl: 1200,
      targetMaxMl: 4500,
      stepMl: 100,
    });
    expect(WATER_FORMULA.version).toBe('water-v1');
    expect(WATER_FORMULA.baseMl).toEqual({ female: 1600, male: 2000, other: 1800 });
    expect(WATER_FORMULA.referenceKg).toEqual({ female: 60, male: 70, other: 65 });
  });

  it('keeps the cap part negative', () => {
    expect(WaterTargetPartSchema.safeParse({ kind: 'cap', ml: -300 }).success).toBe(true);
    expect(WaterTargetPartSchema.safeParse({ kind: 'cap', ml: 300 }).success).toBe(false);
  });

  it('parses a day without a number (AC3)', () => {
    const entry = {
      localDate: request.localDate,
      ml: 250,
      drankAt: request.drankAt,
      recordedAt: request.recordedAt,
    };
    const day: WaterDayResponse = {
      localDate: '2026-12-14',
      target: {
        source: 'none',
        ml: null,
        parts: [],
        noTargetReason: 'pregnancy',
        formulaVersion: 'water-v1',
      },
      targetInput: {
        sex: 'female',
        weightKg: 62,
        training: [],
        physicalWorkDay: false,
        ownTargetMl: null,
        noTargetReason: 'pregnancy',
      },
      hotDay: false,
      entries: [{ id: '0b9c1d3e-6a3f-4f3e-9f57-6c1e2b3a4d5e', ...entry }],
      foodDrinks: [],
      foodLogMl: 0,
      totalMl: 250,
      week: [{ localDate: '2026-12-14', totalMl: 250, targetMl: null }],
    };
    expect(WaterDayResponseSchema.parse(day)).toEqual(day);
  });

  it('raises the consent version: the text names the water drunk (AC13)', () => {
    expect(CONSENT_VERSION).toBe('2026-12-v20');
  });
});
