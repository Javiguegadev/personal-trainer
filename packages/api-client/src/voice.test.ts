import type { Food, VoiceCommandResponse, WeekRequest } from '@pt/contracts';
import type { PlanChanges, VoiceWrite } from '@pt/core';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, ApiTimeoutError, type ApiClient } from './client';
import { meKey, reviewKey } from './keys';
import {
  runVoiceWrites,
  voiceCommandFailure,
  voiceCommandMutationOptions,
  type VoiceWriteRunners,
} from './voice';

/** The voice command client (spec 021): one command, and the writes of "Confirmar" and "Deshacer". */

const PLAN: PlanChanges = {
  mealItems: { upserts: [], deletes: [] },
  workouts: { upserts: [], deletes: [] },
};
const WEEK = { workPattern: 'none' } as unknown as WeekRequest;
const RECIPE = { id: 'r1' } as unknown as Food;

function recordingRunners(saveWeek: (request: WeekRequest) => Promise<unknown>) {
  const calls: string[] = [];
  const runners: VoiceWriteRunners = {
    saveMealItem: ({ id }) => void calls.push(`save_meal_item ${id}`),
    deleteMealItem: ({ id, recordedAt }) => void calls.push(`delete_meal_item ${id} ${recordedAt}`),
    savePlan: () => void calls.push('plan'),
    saveWorkout: ({ id }) => void calls.push(`save_workout ${id}`),
    deleteWorkout: ({ id }) => void calls.push(`delete_workout ${id}`),
    saveRecipe: ({ id }) => void calls.push(`save_recipe ${id}`),
    deleteFood: ({ food }) => void calls.push(`delete_food ${food.id}`),
    saveProgram: ({ id }) => void calls.push(`save_program ${id}`),
    saveWeek: async (request) => {
      calls.push('save_week');
      return saveWeek(request);
    },
  };
  return { calls, runners };
}

const write = (type: VoiceWrite['type'], id = 'x'): VoiceWrite =>
  ({
    save_meal_item: { type, id, request: {}, preview: {} },
    delete_meal_item: { type, id, recordedAt: 't' },
    plan: { type, changes: PLAN },
    save_workout: { type, id, request: {}, preview: {} },
    delete_workout: { type, id, recordedAt: 't' },
    save_recipe: { type, id, request: {}, preview: {} },
    delete_food: { type, food: RECIPE },
    save_program: { type, id, request: {}, preview: {} },
    save_week: { type, request: WEEK },
  })[type] as VoiceWrite;

describe('runVoiceWrites (AC18)', () => {
  it('runs every write through its mutation, in order', async () => {
    const { calls, runners } = recordingRunners(async () => undefined);
    await runVoiceWrites(
      [
        write('save_recipe', 'r1'),
        write('save_meal_item', 'm1'),
        write('delete_meal_item', 'm2'),
        write('save_workout', 'w1'),
        write('delete_workout', 'w2'),
        write('save_program', 'p1'),
        write('save_week'),
        write('delete_food'),
        write('plan'),
      ],
      runners,
    );
    expect(calls).toEqual([
      'save_recipe r1',
      'save_meal_item m1',
      'delete_meal_item m2 t',
      'save_workout w1',
      'delete_workout w2',
      'save_program p1',
      'save_week',
      'delete_food r1',
      'plan',
    ]);
  });

  it('waits for the week, and stops at a week the API refused (D6)', async () => {
    let finish: () => void = () => undefined;
    const { calls, runners } = recordingRunners(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const done = runVoiceWrites([write('save_week'), write('save_meal_item', 'm1')], runners);
    await Promise.resolve();
    expect(calls).toEqual(['save_week']);
    finish();
    await done;
    expect(calls).toEqual(['save_week', 'save_meal_item m1']);

    const refused = recordingRunners(() =>
      Promise.reject(new ApiError(400, 'validation_error', 'validation_error')),
    );
    await expect(
      runVoiceWrites(
        [write('save_meal_item', 'm1'), write('save_week'), write('plan')],
        refused.runners,
      ),
    ).rejects.toBeInstanceOf(ApiError);
    expect(refused.calls).toEqual(['save_meal_item m1', 'save_week']);
  });
});

describe('a voice command (AC3, AC19, AC23)', () => {
  it('says why a command failed', () => {
    expect(voiceCommandFailure(new ApiError(503, 'ai_unavailable', 'ai_unavailable'))).toBe(
      'ai_unavailable',
    );
    expect(voiceCommandFailure(new ApiError(429, 'ai_cap_reached', 'ai_cap_reached'))).toBe(
      'ai_cap_reached',
    );
    expect(voiceCommandFailure(new ApiTimeoutError('/me/voice/command', 45_000))).toBe('network');
    expect(voiceCommandFailure(new TypeError('Failed to fetch'))).toBe('network');
    expect(voiceCommandFailure(new ApiError(400, 'validation_error', 'validation_error'))).toBe(
      'other',
    );
  });

  it('is never paused or retried, and fetches /me again after a raised flag', async () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const options = voiceCommandMutationOptions({} as ApiClient, queryClient);
    expect(options).toMatchObject({ networkMode: 'always', retry: false });

    const navigate: VoiceCommandResponse = { status: 'navigate', screen: 'food' };
    await options.onSuccess(navigate);
    await options.onSuccess({ status: 'safety', kind: 'pregnancy', flagsChanged: false });
    expect(invalidate).not.toHaveBeenCalled();
    await options.onSuccess({ status: 'safety', kind: 'support', flagsChanged: true });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: meKey });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: reviewKey });
  });
});
