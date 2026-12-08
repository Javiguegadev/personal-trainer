/**
 * Voice commands on the device (spec 021). A command needs a connection (AC3): it is never paused,
 * queued or retried, and the API saves nothing of it. "Confirmar" applies the summary through the
 * writes the screens already use (AC18): the food log, the plan, training and the routine are queued
 * and offline-safe; the week needs a connection, as "Mi semana" (D6). "Deshacer" runs the inverse
 * writes, stamped at the tap, through the same queues.
 */
import type { VoiceCommandRequest, VoiceCommandResponse, WeekRequest } from '@pt/contracts';
import type { PlanChanges, VoiceWrite } from '@pt/core';
import type { QueryClient } from '@tanstack/react-query';
import { isApiError, type ApiClient } from './client';
import type {
  DeleteCustomFoodVariables,
  DeleteMealItemVariables,
  SaveMealItemVariables,
  SaveRecipeVariables,
} from './foods';
import { meKey, reviewKey } from './keys';
import type {
  DeleteWorkoutVariables,
  SaveProgramVariables,
  SaveWorkoutVariables,
} from './training';

export const voiceKeys = {
  /** The mutation of one command. */
  command: ['voice', 'command'] as const,
};

/**
 * Why a command got no answer (AC19). `ai_cap_reached` and `ai_unavailable` offer the taps; `network`
 * also covers a time-out.
 */
export type VoiceCommandFailure = 'ai_unavailable' | 'ai_cap_reached' | 'network' | 'other';

export function voiceCommandFailure(error: unknown): VoiceCommandFailure {
  if (isApiError(error, 'ai_unavailable')) return 'ai_unavailable';
  if (isApiError(error, 'ai_cap_reached')) return 'ai_cap_reached';
  if (error instanceof TypeError) return 'network';
  return 'other';
}

/**
 * One command. A safety reply that raised a flag fetches `/me` and the review again, as the
 * assistant does (AC23): the screens then hide the numbers.
 */
export function voiceCommandMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    mutationKey: voiceKeys.command,
    networkMode: 'always',
    retry: false,
    mutationFn: (request: VoiceCommandRequest) => api.voiceCommand(request),
    onSuccess: async (response: VoiceCommandResponse) => {
      if (response.status === 'safety' && response.flagsChanged) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: meKey }),
          queryClient.invalidateQueries({ queryKey: reviewKey }),
        ]);
      }
    },
  } as const;
}

/** The existing mutations a confirmed summary runs through (the hook wires them). */
export interface VoiceWriteRunners {
  saveMealItem: (variables: SaveMealItemVariables) => void;
  deleteMealItem: (variables: DeleteMealItemVariables) => void;
  /** Cut into the plan's bulk writes, in the command's locale. */
  savePlan: (changes: PlanChanges) => void;
  saveWorkout: (variables: SaveWorkoutVariables) => void;
  deleteWorkout: (variables: DeleteWorkoutVariables) => void;
  saveRecipe: (variables: SaveRecipeVariables) => void;
  deleteFood: (variables: DeleteCustomFoodVariables) => void;
  saveProgram: (variables: SaveProgramVariables) => void;
  /** Needs a connection: the promise settles with the API's answer. */
  saveWeek: (request: WeekRequest) => Promise<unknown>;
}

/**
 * Runs the writes in order (AC18). The queued ones start at once and survive a lost connection; a week
 * write is awaited, so the writes after it start once it is saved, and its failure rejects the promise
 * (the sheet says so; the queued writes before it stay).
 */
export async function runVoiceWrites(
  writes: readonly VoiceWrite[],
  runners: VoiceWriteRunners,
): Promise<void> {
  for (const write of writes) {
    switch (write.type) {
      case 'save_meal_item':
        runners.saveMealItem({ id: write.id, request: write.request, preview: write.preview });
        break;
      case 'delete_meal_item':
        runners.deleteMealItem({ id: write.id, recordedAt: write.recordedAt });
        break;
      case 'plan':
        runners.savePlan(write.changes);
        break;
      case 'save_workout':
        runners.saveWorkout({ id: write.id, request: write.request, preview: write.preview });
        break;
      case 'delete_workout':
        runners.deleteWorkout({ id: write.id, recordedAt: write.recordedAt });
        break;
      case 'save_recipe':
        runners.saveRecipe({ id: write.id, request: write.request, preview: write.preview });
        break;
      case 'delete_food':
        runners.deleteFood({ food: write.food });
        break;
      case 'save_program':
        runners.saveProgram({ id: write.id, request: write.request, preview: write.preview });
        break;
      case 'save_week':
        await runners.saveWeek(write.request);
        break;
    }
  }
}
