import { useCallback } from 'react';
/**
 * TanStack Query bindings. Query options are plain factories (testable without React);
 * `createApiHooks(api)` binds them to one client so every screen and platform reuses them.
 */
import type {
  CheckinSaveResponse,
  ConsentRequest,
  CustomExerciseSaveResponse,
  WorkoutSaveResponse,
  DailyFeedbackRequest,
  DailyFeedbackResponse,
  Food,
  HealthImportedDeleteResponse,
  HealthImportResponse,
  LabelScanRequest,
  MealPhoto,
  MealPhotoDraftRequest,
  MealPhotosQuery,
  MealCorrectionRequest,
  MealTextDraftRequest,
  WorkoutTextDraftRequest,
  Locale,
  MealItemSaveResponse,
  MeResponse,
  PlanMealChangesResponse,
  PlanWorkoutChangesResponse,
  ProfileInput,
  ProgramResponse,
  Recipe,
  TargetsChange,
  VoiceOperation,
  WaterEntrySaveResponse,
  WaterHotDayResponse,
  WaterOwnTargetResponse,
  SetValues,
  StrengthComparison,
  WeekRequest,
  WeightSaveResponse,
} from '@pt/contracts';
import {
  keepPreviousData,
  skipToken,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useMutationState,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  restampVoiceWrites,
  voiceWrites,
  type PlanChanges,
  type VoiceStamp,
  type VoiceWrite,
} from '@pt/core';
import {
  askAssistantMutationOptions,
  assistantKeys,
  clearConversation,
  EMPTY_CONVERSATION,
  readConversation,
  settledConversation,
  type AskAssistantVariables,
  type AssistantConversation,
} from './assistant';
import { isApiError, type ApiClient, type CommunityListFilters } from './client';
import {
  aliasQueryOptions,
  communityListQueryOptions,
  communityRecipeQueryOptions,
  copyRecipeMutationOptions,
  dishRatingQueryOptions,
  publishRecipeMutationOptions,
  rateMutationOptions,
  recipePublicationQueryOptions,
  reportRecipeMutationOptions,
  setAliasMutationOptions,
  withdrawRecipeMutationOptions,
} from './community';
import { dishesQueryOptions, dishQueryOptions } from './dishes';
import { feedbackKeys, writeTouchesDay } from './feedback';
import {
  cachedFoodByBarcode,
  customFoodsQueryOptions,
  dismissRejectedFoodWrite,
  favouriteFoodsQueryOptions,
  foodByBarcodeQueryOptions,
  foodKeys,
  foodLogQueryOptions,
  foodQueryOptions,
  foodSearchQueryOptions,
  foodSourcesQueryOptions,
  recentFoodsQueryOptions,
  recipeQueryOptions,
  type DeleteCustomFoodVariables,
  type DeleteMealItemVariables,
  type FavouriteFoodVariables,
  type RejectedFoodWrite,
  type SaveCustomFoodVariables,
  type SaveMealItemVariables,
  type SaveRecipeVariables,
} from './foods';
import {
  deleteImportedMutationOptions,
  dismissHealthRejection,
  healthKeys,
  healthMetricsQueryOptions,
  type DeleteImportedVariables,
  type HealthImportVariables,
  type RejectedHealthImport,
} from './health';
import {
  dismissRejectedTrainingWrite,
  exerciseCatalogQueryOptions,
  exerciseHistoryQueryOptions,
  exerciseStatsQueryOptions,
  programQueryOptions,
  trainingKeys,
  workoutsQueryOptions,
  type DeleteCustomExerciseVariables,
  type DeleteProgramVariables,
  type DeleteWorkoutVariables,
  type RejectedTrainingWrite,
  type SaveCustomExerciseVariables,
  type SaveProgramVariables,
  type SaveTrainingProfileVariables,
  type SaveWorkoutVariables,
} from './training';
import {
  adaptationKeys,
  decideAdaptationMutationOptions,
  explainAdaptationMutationOptions,
  trainingAdaptationQueryOptions,
  undoAdaptationMutationOptions,
} from './training-adaptation';
import {
  challengesQueryOptions,
  challengesSeenMutationOptions,
  challengesSettingsMutationOptions,
  chooseChallengeMutationOptions,
} from './challenges';
import { insightsQueryOptions, insightTextsMutationOptions } from './insights';
import { meKey, strengthKey } from './keys';
import {
  deleteAllMealPhotosMutationOptions,
  deleteMealPhotoMutationOptions,
  dismissMealPhotoUpload,
  mealPhotoKeys,
  mealPhotoSettingsMutationOptions,
  mealPhotoSettingsQueryOptions,
  mealPhotosQueryOptions,
  mealPhotoUploadState,
  uploadMealPhotoMutationOptions,
  type UploadMealPhotoVariables,
} from './meal-photos';
import { mealPlanSourcesState, recipeIdsOf, type MealPlanSourcesState } from './meal-plan';
import {
  dismissRejectedPlanWrite,
  planKeys,
  planQueryOptions,
  planWriteVariables,
  type RejectedPlanWrite,
  type SavePlanMealsVariables,
  type SavePlanWorkoutsVariables,
} from './plan';
import {
  decideMemoryMutationOptions,
  decideMemoryPatternMutationOptions,
  deleteAllMemoriesMutationOptions,
  deleteMemoryMutationOptions,
  memoriesQueryOptions,
  memorySettingsMutationOptions,
  proposeMemoriesMutationOptions,
  updateMemoryMutationOptions,
} from './memory';
import {
  decideReviewMutationOptions,
  deleteAllCheckinsMutationOptions,
  dismissCalibrationNotice,
  resetCalibrationMutationOptions,
  reviewKeys,
  reviewQueryOptions,
  type CalibrationTargetsChange,
} from './review';
import {
  acceptProLinkMutationOptions,
  changeProLinkScopesMutationOptions,
  createLinkCodeMutationOptions,
  endProClientMutationOptions,
  endProLinkMutationOptions,
  proClientDayQueryOptions,
  proClientOverviewQueryOptions,
  proClientsQueryOptions,
  professionalQueryOptions,
  proLinksQueryOptions,
  redeemLinkCodeMutationOptions,
  requestProfessionalMutationOptions,
  setProClientLabelMutationOptions,
} from './professional';
import {
  acceptProposalMutationOptions,
  proposalsQueryOptions,
  proProposalsQueryOptions,
  rejectProposalMutationOptions,
  removeTargetOverrideMutationOptions,
  sendProposalMutationOptions,
  withdrawProposalMutationOptions,
} from './proposals';
import { liftSoftStopMutationOptions } from './safety';
import { runVoiceWrites, voiceCommandMutationOptions } from './voice';
import { weekLogQueryOptions, type WeekSaveResult } from './week';
import {
  dismissWeightNotice,
  weightKeys,
  weightsQueryOptions,
  type DeleteWeightVariables,
  type RejectedWeightWrite,
  type SaveWeightVariables,
} from './weights';
import {
  checkinKeys,
  checkinsQueryOptions,
  dismissCheckinRejection,
  type DeleteCheckinVariables,
  type RejectedCheckinWrite,
  type SaveCheckinVariables,
} from './checkins';
import {
  dismissWaterRejection,
  waterDayQueryOptions,
  waterKeys,
  type DeleteWaterEntryVariables,
  type RejectedWaterWrite,
  type SaveWaterEntryVariables,
  type SetWaterHotDayVariables,
  type SetWaterTargetVariables,
} from './water';
import {
  applySetToStanding,
  dismissStrengthRejection,
  strengthKeys,
  strengthStandingQueryOptions,
  type RejectedStrengthWrite,
  type SetStrengthComparisonVariables,
} from './strength';
import {
  aiJobQueryOptions,
  entitlementsQueryOptions,
  setAiJob,
  unseenAiJobsQueryOptions,
  withoutSeenJob,
} from './ai-jobs';
import { mealPlanAiStartMutationOptions } from './meal-plan-ai';
import {
  workoutProgramAiStartMutationOptions,
  type WorkoutProgramSave,
  type WorkoutProgramUndo,
} from './workout-program-ai';
import type { DeviceContext } from '@pt/core';

export const queryKeys = {
  me: meKey,
  targetsPreview: (input: ProfileInput | null) => ['onboarding', 'targets-preview', input] as const,
};

/** Do not retry errors the user (or a new session) must fix; retry transient ones twice. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (isApiError(error) && error.status < 500) return false;
  return failureCount < 2;
}

export function meQueryOptions(api: ApiClient) {
  return queryOptions({ queryKey: queryKeys.me, queryFn: () => api.me(), retry: shouldRetry });
}

/** Preview recomputed whenever the summary fields change; nothing is stored. `null` = incomplete (disabled). */
export function targetsPreviewQueryOptions(api: ApiClient, input: ProfileInput | null) {
  return queryOptions({
    queryKey: queryKeys.targetsPreview(input),
    queryFn: input ? () => api.targetsPreview(input) : skipToken,
    retry: shouldRetry,
    placeholderData: keepPreviousData,
    // The preview depends only on the input: never refetch it on its own. A refetch of a failed query
    // would also clear its error (e.g. 422 age_blocked) while it runs, making the UI flicker.
    staleTime: Infinity,
    retryOnMount: false,
    refetchOnWindowFocus: false,
  });
}

/** After consent the `/me` status changes: refetch it so the root guard moves on. */
export async function afterConsent(queryClient: QueryClient): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: queryKeys.me });
}

/**
 * `PUT /me/profile` returns the new `/me`: write it to the cache instead of refetching. The sex, the
 * birth date or a flag can change whether and how the user is compared (spec 024 AC5): the cached
 * standing is dropped and fetched again.
 */
export function afterProfileSaved(queryClient: QueryClient, me: MeResponse): void {
  queryClient.setQueryData(queryKeys.me, me);
  void queryClient.resetQueries({ queryKey: strengthKey });
}

/**
 * "Guardar" on "Mi semana" (spec 010 AC4) and a week change of a voice command (spec 021 D6): needs a
 * connection, never paused and replayed, never retried.
 */
function saveWeekMutationOptions(api: ApiClient, queryClient: QueryClient) {
  return {
    mutationFn: async (body: WeekRequest): Promise<WeekSaveResult> => {
      const previousTargets = queryClient.getQueryData<MeResponse>(queryKeys.me)?.targets ?? null;
      return { me: await api.saveWeek(body), previousTargets };
    },
    networkMode: 'always',
    retry: false,
    onSuccess: ({ me }: WeekSaveResult) => afterProfileSaved(queryClient, me),
  } as const;
}

/** After deleting the account nothing cached may survive (AC24). */
export function afterAccountDeleted(queryClient: QueryClient): void {
  queryClient.clear();
}

/** What `useMealDraft` sends: a sentence or a plate photo. */
export type MealDraftInput =
  { kind: 'text'; body: MealTextDraftRequest } | { kind: 'photo'; body: MealPhotoDraftRequest };

export function createApiHooks(api: ApiClient) {
  return {
    useMe: (options: { enabled?: boolean } = {}) =>
      useQuery({ ...meQueryOptions(api), enabled: options.enabled ?? true }),

    /** Pass `null` while the profile is incomplete. */
    useTargetsPreview: (input: ProfileInput | null) =>
      useQuery(targetsPreviewQueryOptions(api, input)),

    useGrantConsent: () => {
      const queryClient = useQueryClient();
      return useMutation({
        mutationFn: (body: ConsentRequest) => api.grantConsent(body),
        onSuccess: () => afterConsent(queryClient),
      });
    },

    useUpdateProfile: () => {
      const queryClient = useQueryClient();
      return useMutation({
        mutationFn: (body: ProfileInput) => api.updateProfile(body),
        onSuccess: (me) => afterProfileSaved(queryClient, me),
      });
    },

    /** The weight log of the last year, oldest first (spec 003). */
    useWeights: (today: string, options: { enabled?: boolean } = {}) =>
      useQuery({ ...weightsQueryOptions(api, today), enabled: options.enabled ?? true }),

    /**
     * Optimistic and offline-safe: the function comes from the defaults registered with
     * `registerWeightMutations`, found by key, so a queued write survives a restart (AC18).
     */
    useSaveWeight: () =>
      useMutation<WeightSaveResponse, unknown, SaveWeightVariables>({
        mutationKey: weightKeys.save,
      }),

    useDeleteWeight: () =>
      useMutation<WeightSaveResponse, unknown, DeleteWeightVariables>({
        mutationKey: weightKeys.remove,
      }),

    /** Days with a write that has not reached the server yet (AC18). */
    usePendingWeightDates: (): string[] =>
      useMutationState({
        filters: { mutationKey: weightKeys.mutations, status: 'pending' },
        select: (mutation) => (mutation.state.variables as { localDate: string }).localDate,
      }),

    /** The last targets change caused by a weight write, and how to dismiss it (AC11). */
    useWeightTargetsChange: () => {
      const queryClient = useQueryClient();
      const { data } = useQuery<TargetsChange | null>({
        queryKey: weightKeys.targetsChange,
        queryFn: () => null,
        enabled: false,
        initialData: null,
      });
      return {
        change: data,
        dismiss: () => dismissWeightNotice(queryClient, weightKeys.targetsChange),
      };
    },

    /** The last write the API rejected, and how to dismiss it (AC21). */
    useRejectedWeightWrite: () => {
      const queryClient = useQueryClient();
      const { data } = useQuery<RejectedWeightWrite | null>({
        queryKey: weightKeys.rejected,
        queryFn: () => null,
        enabled: false,
        initialData: null,
      });
      return {
        rejected: data,
        dismiss: () => dismissWeightNotice(queryClient, weightKeys.rejected),
      };
    },

    /** The check-ins from 12 weeks back to today, oldest first (spec 011). Cached offline. */
    useCheckins: (today: string, options: { enabled?: boolean } = {}) =>
      useQuery({ ...checkinsQueryOptions(api, today), enabled: options.enabled ?? true }),

    /**
     * Optimistic and offline-safe (AC14): the functions come from the defaults registered with
     * `registerCheckinMutations`, found by key, so a queued write survives a restart.
     */
    useSaveCheckin: () =>
      useMutation<CheckinSaveResponse, unknown, SaveCheckinVariables>({
        mutationKey: checkinKeys.save,
      }),

    useDeleteCheckin: () =>
      useMutation<CheckinSaveResponse, unknown, DeleteCheckinVariables>({
        mutationKey: checkinKeys.remove,
      }),

    /** Days with a check-in write that has not reached the server yet (AC14). */
    usePendingCheckinDates: (): string[] =>
      useMutationState({
        filters: { mutationKey: checkinKeys.mutations, status: 'pending' },
        select: (mutation) => (mutation.state.variables as { localDate: string }).localDate,
      }),

    /** The last check-in write the API rejected, and how to dismiss it. */
    useRejectedCheckinWrite: () => {
      const queryClient = useQueryClient();
      const { data } = useQuery<RejectedCheckinWrite | null>({
        queryKey: checkinKeys.rejected,
        queryFn: () => null,
        enabled: false,
        initialData: null,
      });
      return { rejected: data, dismiss: () => dismissCheckinRejection(queryClient) };
    },

    /** The nights, heart values and workout metrics read from the health app (spec 040). */
    useHealthMetrics: (today: string, options: { enabled?: boolean } = {}) =>
      useQuery({ ...healthMetricsQueryOptions(api, today), enabled: options.enabled ?? true }),

    /**
     * Sends what a sync read from Apple Health or Health Connect (spec 027 AC4). Offline-safe: the
     * function comes from the defaults registered with `registerHealthMutations`, found by key, so a
     * queued import survives a restart.
     */
    useHealthImport: () =>
      useMutation<HealthImportResponse, unknown, HealthImportVariables>({
        mutationKey: healthKeys.import,
      }),

    /** "Borrar los datos importados" (AC6). Needs a connection: never queued or retried. */
    useDeleteImported: () => {
      const queryClient = useQueryClient();
      return useMutation<HealthImportedDeleteResponse, unknown, DeleteImportedVariables>(
        deleteImportedMutationOptions(api, queryClient),
      );
    },

    /** How many imports have not reached the server yet (AC4). */
    usePendingHealthImports: (): number =>
      useMutationState({
        filters: { mutationKey: healthKeys.import, status: 'pending' },
        select: (mutation) => mutation.mutationId,
      }).length,

    /** The last import the API refused, and how to dismiss it. */
    useRejectedHealthImport: () => {
      const queryClient = useQueryClient();
      const { data } = useQuery<RejectedHealthImport | null>({
        queryKey: healthKeys.rejected,
        queryFn: () => null,
        enabled: false,
        initialData: null,
      });
      return { rejected: data, dismiss: () => dismissHealthRejection(queryClient) };
    },

    /** The water of a day: target, entries, food-log drinks and the 7 days (spec 023). Cached offline. */
    useWaterDay: (date: string, today: string, options: { enabled?: boolean } = {}) =>
      useQuery({ ...waterDayQueryOptions(api, date, today), enabled: options.enabled ?? true }),

    /**
     * Optimistic and offline-safe (AC8): the functions come from the defaults registered with
     * `registerWaterMutations`, found by key, so a queued write survives a restart.
     */
    useSaveWaterEntry: () =>
      useMutation<WaterEntrySaveResponse, unknown, SaveWaterEntryVariables>({
        mutationKey: waterKeys.save,
      }),

    useDeleteWaterEntry: () =>
      useMutation<WaterEntrySaveResponse, unknown, DeleteWaterEntryVariables>({
        mutationKey: waterKeys.remove,
      }),

    /** The hot-day chip (AC4). */
    useSetWaterHotDay: () =>
      useMutation<WaterHotDayResponse, unknown, SetWaterHotDayVariables>({
        mutationKey: waterKeys.hotDay,
      }),

    /** The user's own target, or null for the computed one (AC3). */
    useSetWaterTarget: () =>
      useMutation<WaterOwnTargetResponse, unknown, SetWaterTargetVariables>({
        mutationKey: waterKeys.target,
      }),

    /** The photos of at most 31 days (spec 043). Kept offline: the pictures seen before still show. */
    useMealPhotos: (range: MealPhotosQuery, options: { enabled?: boolean } = {}) =>
      useQuery({ ...mealPhotosQueryOptions(api, range), enabled: options.enabled ?? true }),

    /** "Guardar la foto con la comida" and how many are kept (spec 043 AC1, AC11). */
    useMealPhotoSettings: (options: { enabled?: boolean } = {}) =>
      useQuery({ ...mealPhotoSettingsQueryOptions(api), enabled: options.enabled ?? true }),

    /** The writes of the photos: all need a connection (spec 043 AC10). */
    useMealPhotoWrites: () => {
      const queryClient = useQueryClient();
      return {
        upload: useMutation<MealPhoto, unknown, UploadMealPhotoVariables>(
          uploadMealPhotoMutationOptions(api, queryClient),
        ),
        remove: useMutation(deleteMealPhotoMutationOptions(api, queryClient)),
        removeAll: useMutation(deleteAllMealPhotosMutationOptions(api, queryClient)),
        settings: useMutation(mealPhotoSettingsMutationOptions(api, queryClient)),
      };
    },

    /** The uploads running and failed, whatever screen started them (spec 043 AC3). */
    useMealPhotoUploads: () => {
      const queryClient = useQueryClient();
      const uploads = useMutationState({
        filters: { mutationKey: mealPhotoKeys.upload },
        select: mealPhotoUploadState,
      }).filter((upload) => upload !== null);
      return { uploads, dismiss: (id: string) => dismissMealPhotoUpload(queryClient, id) };
    },

    /** How many water writes have not reached the server yet (AC8). */
    usePendingWaterWrites: (): number =>
      useMutationState({
        filters: { mutationKey: waterKeys.mutations, status: 'pending' },
        select: (mutation) => mutation.mutationId,
      }).length,

    /** The last water write the API rejected, and how to dismiss it (AC10, AC12). */
    useRejectedWaterWrite: () => {
      const queryClient = useQueryClient();
      const { data } = useQuery<RejectedWaterWrite | null>({
        queryKey: waterKeys.rejected,
        queryFn: () => null,
        enabled: false,
        initialData: null,
      });
      return { rejected: data, dismiss: () => dismissWaterRejection(queryClient) };
    },

    /**
     * The strength standing: status, lifts with percentile, league and blended table, "Tu liga" (spec
     * 024). Cached offline (AC15): with no coverage the last one shows, with its `computedAt`.
     */
    useStrengthStanding: (locale: Locale, today: string, options: { enabled?: boolean } = {}) =>
      useQuery({
        ...strengthStandingQueryOptions(api, locale, today),
        enabled: options.enabled ?? true,
      }),

    /**
     * "Comparaciones con otros usuarios" and the group of sex `other` (AC13, D5): optimistic and
     * offline-safe, from the defaults registered with `registerStrengthMutations`.
     */
    useSetStrengthComparison: () =>
      useMutation<StrengthComparison, unknown, SetStrengthComparisonVariables>({
        mutationKey: strengthKeys.comparison,
      }),

    /** How many strength writes have not reached the server yet. */
    usePendingStrengthWrites: (): number =>
      useMutationState({
        filters: { mutationKey: strengthKeys.mutations, status: 'pending' },
        select: (mutation) => mutation.mutationId,
      }).length,

    /** The last strength write the API rejected, and how to dismiss it. */
    useRejectedStrengthWrite: () => {
      const queryClient = useQueryClient();
      const { data } = useQuery<RejectedStrengthWrite | null>({
        queryKey: strengthKeys.rejected,
        queryFn: () => null,
        enabled: false,
        initialData: null,
      });
      return { rejected: data, dismiss: () => dismissStrengthRejection(queryClient) };
    },

    /** AC15: places a completed set in the cached standing, offline too (see `applySetToStanding`). */
    useApplySetToStanding: () => {
      const queryClient = useQueryClient();
      return (record: { exerciseId: string; set: SetValues }, context: DeviceContext) =>
        applySetToStanding(queryClient, record, context);
    },

    /** The food log of the last 8 days (spec 005 AC15, AC13). */
    useFoodLog: (today: string, options: { enabled?: boolean } = {}) =>
      useQuery({ ...foodLogQueryOptions(api, today), enabled: options.enabled ?? true }),

    /** Debounce `q` in the screen. Offline, the query is paused (`fetchStatus: 'paused'`, AC6). */
    useFoodSearch: (q: string, locale: Locale) => useQuery(foodSearchQueryOptions(api, q, locale)),

    /** Pass `null` while no food is selected. */
    useFood: (foodId: string | null, locale: Locale) =>
      useQuery(foodQueryOptions(api, foodId, locale)),

    /**
     * Several foods by id, from the cache or the API (the foods of a recipe's ingredients, spec 020
     * AC16, AC17): the ones found so far, by id. A food that is gone or unreadable is just missing.
     */
    useFoods: (foodIds: readonly string[], locale: Locale): ReadonlyMap<string, Food> =>
      useQueries({
        queries: [...new Set(foodIds)].map((id) => foodQueryOptions(api, id, locale)),
        combine: (results) =>
          new Map(results.flatMap((r) => (r.data ? [[r.data.id, r.data] as const] : []))),
      }),

    useFoodSources: (locale: Locale) => useQuery(foodSourcesQueryOptions(api, locale)),

    useRecentFoods: (locale: Locale) => useQuery(recentFoodsQueryOptions(api, locale)),

    useFavouriteFoods: (locale: Locale) => useQuery(favouriteFoodsQueryOptions(api, locale)),

    /**
     * Optimistic and offline-safe, like the weight log: the functions come from the defaults registered
     * with `registerFoodMutations`, found by key (AC19). Build the variables with `saveItemVariables`.
     */
    useSaveMealItem: () =>
      useMutation<MealItemSaveResponse, unknown, SaveMealItemVariables>({
        mutationKey: foodKeys.saveItem,
      }),

    useDeleteMealItem: () =>
      useMutation<MealItemSaveResponse, unknown, DeleteMealItemVariables>({
        mutationKey: foodKeys.deleteItem,
      }),

    useSetFavouriteFood: () =>
      useMutation<void, unknown, FavouriteFoodVariables>({ mutationKey: foodKeys.favourite }),

    /** The user's own foods, most recently changed first (spec 006 AC12). */
    useCustomFoods: (locale: Locale) => useQuery(customFoodsQueryOptions(api, locale)),

    /**
     * Optimistic and offline-safe, in the queue of the food log: a food created without a connection is
     * sent before its first item (spec 006 AC11). Registered with `registerCustomFoodMutations`.
     */
    useSaveCustomFood: () =>
      useMutation<Food, unknown, SaveCustomFoodVariables>({ mutationKey: foodKeys.saveFood }),

    useDeleteCustomFood: () =>
      useMutation<void, unknown, DeleteCustomFoodVariables>({ mutationKey: foodKeys.deleteFood }),

    /** A recipe with its ingredients and whether one changed (spec 020 AC16, AC17); null id: none. */
    useRecipe: (id: string | null, locale: Locale) => useQuery(recipeQueryOptions(api, id, locale)),

    /**
     * Optimistic and offline-safe, in the queue of the food log, like an own food (spec 020 AC18).
     * Registered with `registerCustomFoodMutations`.
     */
    useSaveRecipe: () =>
      useMutation<Recipe, unknown, SaveRecipeVariables>({ mutationKey: foodKeys.saveRecipe }),

    /**
     * A save of this recipe is still queued or being sent: publishing now would publish the version
     * the API holds (spec 026 AC1, AC4).
     */
    useRecipeSaving: (id: string | null): boolean =>
      useMutationState({
        filters: {
          mutationKey: foodKeys.saveRecipe,
          status: 'pending',
          predicate: (mutation) =>
            id !== null && (mutation.state.variables as SaveRecipeVariables | undefined)?.id === id,
        },
      }).length > 0,

    /**
     * The dish catalog in the user's language (spec 025), kept offline in that language only: the
     * free plan is built from it on the device (AC5), and the food search opens a variant's dish.
     */
    useDishes: (locale: Locale, options: { enabled?: boolean } = {}) =>
      useQuery({ ...dishesQueryOptions(api, locale), enabled: options.enabled ?? true }),

    /** One dish (AC3), at once from the cached list when it has it; null id: none. */
    useDish: (id: string | null, locale: Locale) => {
      const queryClient = useQueryClient();
      return useQuery(dishQueryOptions(api, queryClient, id, locale));
    },

    /**
     * What "Proponer menú" builds the free plan from (AC4, AC5): `/me`, the dishes, the food log, the
     * plan, the weight log and, when the form asks for them, the user's recipes with their ingredients.
     * Turn it into the plan's input with `mealPlanInputFrom` (`@pt/core`).
     */
    useMealPlanSources: (
      today: string,
      locale: Locale,
      options: { ownRecipes: boolean },
    ): MealPlanSourcesState => {
      const me = useQuery(meQueryOptions(api));
      const dishes = useQuery(dishesQueryOptions(api, locale));
      const foodLog = useQuery(foodLogQueryOptions(api, today));
      const plan = useQuery(planQueryOptions(api, today));
      const weights = useQuery(weightsQueryOptions(api, today));
      const customFoods = useQuery({
        ...customFoodsQueryOptions(api, locale),
        enabled: options.ownRecipes,
      });
      const recipeIds = options.ownRecipes ? recipeIdsOf(customFoods.data) : [];
      const recipes = useQueries({
        queries: recipeIds.map((id) => recipeQueryOptions(api, id, locale)),
      });
      return mealPlanSourcesState(today, {
        me,
        dishes,
        foodLog,
        plan,
        weights,
        ownRecipes: options.ownRecipes ? { customFoods, recipes } : null,
      });
    },

    /**
     * The food of a barcode (spec 006): `cached` looks among the foods the device already holds, which
     * also works without a connection (AC8); `fetch` asks the API once per code (AC3) and rejects with
     * the API error (`product_not_found`, `product_incomplete`, `lookup_unavailable`, `rate_limited`).
     */
    useBarcodeLookup: () => {
      const queryClient = useQueryClient();
      return {
        cached: (barcode: string, locale: Locale) =>
          cachedFoodByBarcode(queryClient, barcode, locale),
        fetch: (barcode: string, locale: Locale) =>
          queryClient.fetchQuery(foodByBarcodeQueryOptions(api, barcode, locale)),
      };
    },

    /** Reads a label photo into an editable draft (spec 006 AC14). Not retried: every call is metered. */
    useScanLabel: () =>
      useMutation({ mutationFn: (body: LabelScanRequest) => api.scanLabel(body), retry: false }),

    /**
     * The draft of a plate photo or a sentence (spec 007). Never retried and never queued: it needs a
     * connection and costs a call to the model.
     */
    useMealDraft: () =>
      useMutation({
        mutationFn: (input: MealDraftInput) =>
          input.kind === 'photo' ? api.draftFromPhoto(input.body) : api.draftFromText(input.body),
        retry: false,
      }),

    /** The changes of "Corregir" (spec 038). Never retried and never queued, as `useMealDraft`. */
    useMealCorrection: () =>
      useMutation({
        mutationFn: (body: MealCorrectionRequest) => api.correctDraft(body),
        retry: false,
      }),

    /**
     * The draft of a workout sentence (spec 012). Never retried and never queued: it needs a connection
     * and costs a call to the model. Saving the draft is an ordinary `useSaveWorkout`.
     */
    useWorkoutDraft: () =>
      useMutation({
        mutationFn: (body: WorkoutTextDraftRequest) => api.draftWorkoutFromText(body),
        retry: false,
      }),

    /** Items with a write that has not reached the server yet ("waiting to sync", AC19). */
    usePendingMealItemIds: (): string[] =>
      useMutationState({
        filters: { mutationKey: foodKeys.mutations, status: 'pending' },
        select: (mutation) => {
          const variables = mutation.state.variables as { id?: string; food?: { id: string } };
          return variables.id ?? variables.food?.id ?? '';
        },
      }),

    /**
     * The daily feedback of `localDate` (spec 008): the last one asked for, kept in the query cache,
     * and how to ask for it (again). Needs a connection: it is never queued.
     */
    useDailyFeedback: (localDate: string) => {
      const queryClient = useQueryClient();
      const { data } = useQuery<DailyFeedbackResponse | null>({
        queryKey: feedbackKeys.day(localDate),
        queryFn: () => null,
        enabled: false,
        initialData: null,
        gcTime: 24 * 60 * 60 * 1000,
      });
      const ask = useMutation({
        mutationFn: (body: DailyFeedbackRequest) => api.dailyFeedback(body),
        // Never paused and replayed later: offline the button is disabled.
        networkMode: 'always',
        retry: false,
        onSuccess: (feedback) =>
          queryClient.setQueryData(feedbackKeys.day(feedback.localDate), feedback),
      });
      return { feedback: data, ask };
    },

    /** A food-log write of `localDate` has not reached the server yet (spec 008 AC3). */
    useFoodLogSyncing: (localDate: string): boolean =>
      useMutationState({
        filters: {
          mutationKey: foodKeys.mutations,
          status: 'pending',
          predicate: (mutation) => writeTouchesDay(mutation, localDate),
        },
      }).length > 0,

    /** The last food-log write the API rejected, and how to dismiss it (AC21). */
    useRejectedFoodWrite: () => {
      const queryClient = useQueryClient();
      const { data } = useQuery<RejectedFoodWrite | null>({
        queryKey: foodKeys.rejected,
        queryFn: () => null,
        enabled: false,
        initialData: null,
      });
      return { rejected: data, dismiss: () => dismissRejectedFoodWrite(queryClient) };
    },

    /** The exercise catalog and the user's own exercises, kept offline (spec 009 AC3, AC22). */
    useExerciseCatalog: (options: { enabled?: boolean } = {}) =>
      useQuery({ ...exerciseCatalogQueryOptions(api), enabled: options.enabled ?? true }),

    /** The workouts of the last 60 days, newest first (spec 009 AC20, AC22). */
    useWorkouts: (today: string, options: { enabled?: boolean } = {}) =>
      useQuery({ ...workoutsQueryOptions(api, today), enabled: options.enabled ?? true }),

    /** Last session, bests and last rest of every exercise done, kept offline (AC7, AC9, AC10). */
    useExerciseStats: (options: { enabled?: boolean } = {}) =>
      useQuery({ ...exerciseStatsQueryOptions(api), enabled: options.enabled ?? true }),

    /** Pass `null` while no exercise is open (AC15). */
    useExerciseHistory: (exerciseId: string | null, limit?: number) =>
      useQuery(exerciseHistoryQueryOptions(api, exerciseId, limit)),

    /**
     * Optimistic and offline-safe: the functions come from the defaults registered with
     * `registerTrainingMutations`, found by key (AC22). Build the variables with `saveWorkoutVariables`.
     */
    useSaveWorkout: () =>
      useMutation<WorkoutSaveResponse, unknown, SaveWorkoutVariables>({
        mutationKey: trainingKeys.saveWorkout,
      }),

    useDeleteWorkout: () =>
      useMutation<WorkoutSaveResponse, unknown, DeleteWorkoutVariables>({
        mutationKey: trainingKeys.deleteWorkout,
      }),

    useSaveCustomExercise: () =>
      useMutation<CustomExerciseSaveResponse, unknown, SaveCustomExerciseVariables>({
        mutationKey: trainingKeys.saveExercise,
      }),

    useDeleteCustomExercise: () =>
      useMutation<CustomExerciseSaveResponse, unknown, DeleteCustomExerciseVariables>({
        mutationKey: trainingKeys.deleteExercise,
      }),

    /** Workouts and exercises with a write that has not reached the server yet (AC22). */
    usePendingTrainingIds: (): string[] =>
      useMutationState({
        filters: { mutationKey: trainingKeys.mutations, status: 'pending' },
        select: (mutation) => (mutation.state.variables as { id: string }).id,
      }),

    /** The last training write the API rejected, and how to dismiss it (AC23). */
    useRejectedTrainingWrite: () => {
      const queryClient = useQueryClient();
      const { data } = useQuery<RejectedTrainingWrite | null>({
        queryKey: trainingKeys.rejected,
        queryFn: () => null,
        enabled: false,
        initialData: null,
      });
      return { rejected: data, dismiss: () => dismissRejectedTrainingWrite(queryClient) };
    },

    /** The active routine, or null; kept offline (spec 010 AC21). */
    useProgram: (options: { enabled?: boolean } = {}) =>
      useQuery({ ...programQueryOptions(api), enabled: options.enabled ?? true }),

    /**
     * Optimistic and offline-safe, in the queue of the workouts (spec 010 AC21). Build the variables
     * with `saveProgramVariables`. "Cambiar de rutina" deletes the old one first (AC20).
     */
    useSaveProgram: () =>
      useMutation<ProgramResponse, unknown, SaveProgramVariables>({
        mutationKey: trainingKeys.saveProgram,
      }),

    useDeleteProgram: () =>
      useMutation<ProgramResponse, unknown, DeleteProgramVariables>({
        mutationKey: trainingKeys.deleteProgram,
      }),

    /** The wizard's experience and equipment (spec 010 AC14); queued, so the wizard works offline. */
    useSaveTrainingProfile: () =>
      useMutation<MeResponse, unknown, SaveTrainingProfileVariables>({
        mutationKey: trainingKeys.saveTrainingProfile,
      }),

    /**
     * The meals and workouts of the week starting on `monday` (spec 010 AC8, AC10). A week visited
     * before stays cached; offline, an unvisited one is paused with no data.
     */
    useWeekLog: (monday: string, options: { enabled?: boolean } = {}) =>
      useQuery({ ...weekLogQueryOptions(api, monday), enabled: options.enabled ?? true }),

    /**
     * "Guardar" on "Mi semana" (spec 010 AC4). Needs a connection (AC21): never paused and replayed,
     * never retried; the screen keeps the edits on an error. `weekTargetsChange(result)` gives the old
     * and new targets for the notice when the training load changed them.
     */
    useSaveWeek: () => {
      const queryClient = useQueryClient();
      return useMutation(saveWeekMutationOptions(api, queryClient));
    },

    /**
     * The plan from 27 days back to the end of the horizon (spec 013 AC22): one list for the week view,
     * the day screens, Today and the Training tab. Kept offline.
     */
    usePlan: (today: string, options: { enabled?: boolean } = {}) =>
      useQuery({ ...planQueryOptions(api, today), enabled: options.enabled ?? true }),

    /**
     * Saves a change of the plan (spec 013): optimistic and offline-safe, cut into bulk writes queued
     * with the food log (meals) and the workouts (sessions), whose functions come from the defaults
     * registered with `registerPlanMutations`. Build the change with `@pt/core`; for an undo, pass the
     * change's undo stamped at undo time (`stampChanges`).
     */
    useSavePlanChanges: () => {
      const meals = useMutation<PlanMealChangesResponse, unknown, SavePlanMealsVariables>({
        mutationKey: planKeys.saveMeals,
      });
      const workouts = useMutation<PlanWorkoutChangesResponse, unknown, SavePlanWorkoutsVariables>({
        mutationKey: planKeys.saveWorkouts,
      });
      return (changes: PlanChanges, locale: Locale): void => {
        const writes = planWriteVariables(changes, locale);
        for (const variables of writes.mealItems) meals.mutate(variables);
        for (const variables of writes.workouts) workouts.mutate(variables);
      };
    },

    /** Planned rows with a write that has not reached the server yet ("pendiente de sincronizar"). */
    usePendingPlanIds: (): string[] =>
      useMutationState({
        filters: { mutationKey: planKeys.mutations, status: 'pending' },
        select: (mutation) => {
          const { batch } = mutation.state.variables as SavePlanMealsVariables;
          return [...batch.upserts.map((r) => r.id), ...batch.deletes.map((d) => d.id)];
        },
      }).flat(),

    /** The last plan write the API rejected, and how to dismiss it. */
    useRejectedPlanWrite: () => {
      const queryClient = useQueryClient();
      const { data } = useQuery<RejectedPlanWrite | null>({
        queryKey: planKeys.rejected,
        queryFn: () => null,
        enabled: false,
        initialData: null,
      });
      return { rejected: data, dismiss: () => dismissRejectedPlanWrite(queryClient) };
    },

    /**
     * The latest weekly review, the ones before it and the streak (spec 014 AC1, AC9). Kept offline:
     * without a connection the last one received shows (AC15).
     */
    useReview: (today: string, options: { enabled?: boolean } = {}) =>
      useQuery({ ...reviewQueryOptions(api, today), enabled: options.enabled ?? true }),

    /** The weekly insights (spec 035): the facts of the reviewed week and the weeks before. */
    useInsights: (today: string, options: { enabled?: boolean } = {}) =>
      useQuery({ ...insightsQueryOptions(api, today), enabled: options.enabled ?? true }),

    /** The week's challenges, the achievements and the points (spec 036). Kept offline (AC16). */
    useChallenges: (today: string, options: { enabled?: boolean } = {}) =>
      useQuery({ ...challengesQueryOptions(api, today), enabled: options.enabled ?? true }),

    /** Choosing, telling and the switch of the challenges (spec 036). They need a connection. */
    useChallengeActions: () => {
      const queryClient = useQueryClient();
      return {
        choose: useMutation(chooseChallengeMutationOptions(api, queryClient)),
        seen: useMutation(challengesSeenMutationOptions(api, queryClient)),
        settings: useMutation(challengesSettingsMutationOptions(api, queryClient)),
      };
    },

    /** The AI's text of the week (spec 035 AC7). Needs a connection. */
    useInsightTexts: () => {
      const queryClient = useQueryClient();
      return useMutation(insightTextsMutationOptions(api, queryClient));
    },

    /**
     * "Aplicar" or "Ahora no" (AC6). Needs a connection (AC15): never paused and replayed, never
     * retried. A 409 fetches the review and `/me` again; the screen says why.
     */
    useDecideReview: () => {
      const queryClient = useQueryClient();
      return useMutation(decideReviewMutationOptions(api, queryClient));
    },

    /** "Volver al cálculo inicial" (AC12): the calibration back to 0. Needs a connection (AC15). */
    useResetCalibration: () => {
      const queryClient = useQueryClient();
      return useMutation(resetCalibrationMutationOptions(api, queryClient));
    },

    /** The old and new targets of the last calibration change, and how to dismiss them (AC6). */
    useCalibrationTargetsChange: () => {
      const queryClient = useQueryClient();
      const { data } = useQuery<CalibrationTargetsChange | null>({
        queryKey: reviewKeys.targetsChange,
        queryFn: () => null,
        enabled: false,
        initialData: null,
      });
      return { change: data, dismiss: () => dismissCalibrationNotice(queryClient) };
    },

    /**
     * The assistant's conversation on this device (spec 015 AC4), and "Borrar conversación". A question
     * left sending when the app closed shows as failed, with "Reintentar".
     */
    useAssistantConversation: () => {
      const queryClient = useQueryClient();
      const { data } = useQuery<AssistantConversation>({
        queryKey: assistantKeys.conversation,
        // Never fetched: the cached copy is the conversation, a refetch must not empty it.
        queryFn: () => readConversation(queryClient),
        enabled: false,
        initialData: EMPTY_CONVERSATION,
      });
      const sendingIds = useMutationState({
        filters: { mutationKey: assistantKeys.ask, status: 'pending' },
        select: (mutation) => (mutation.state.variables as AskAssistantVariables).id,
      });
      return {
        conversation: settledConversation(data, sendingIds),
        clear: () => clearConversation(queryClient),
      };
    },

    /**
     * Sends a question, or sends a failed one again with its id (spec 015 AC3, AC16). Needs a
     * connection: never paused, queued or retried; the screen disables it offline.
     */
    useAskAssistant: () => {
      const queryClient = useQueryClient();
      return useMutation(askAssistantMutationOptions(api, queryClient));
    },

    /**
     * Whether this account sees the thinking switch (spec 019 AC14). Off until known, and off offline
     * without a cached answer: the switch is for comparing modes, never needed to ask.
     */
    useAssistantLabs: () =>
      useQuery({
        queryKey: assistantKeys.labs,
        queryFn: () => api.assistantLabs(),
        staleTime: 60 * 60 * 1000,
      }),

    /**
     * Sends one voice command (spec 021 AC4). Needs a connection: never paused, queued or retried; the
     * sheet shows the offline state instead (AC3). `voiceCommandFailure(error)` says why one failed.
     */
    useVoiceCommand: () => {
      const queryClient = useQueryClient();
      return useMutation(voiceCommandMutationOptions(api, queryClient));
    },

    /**
     * "Confirmar" and "Deshacer" of a voice command's summary (spec 021 AC18). `apply` runs the writes
     * of `voiceWrites` through the screens' own mutations (queued and offline-safe; the week needs a
     * connection) and returns the writes that undo them; `undo` runs those stamped at the tap. The
     * promise rejects only when a week change could not be saved.
     */
    useApplyVoiceCommand: () => {
      const queryClient = useQueryClient();
      const saveItem = useMutation<MealItemSaveResponse, unknown, SaveMealItemVariables>({
        mutationKey: foodKeys.saveItem,
      });
      const deleteItem = useMutation<MealItemSaveResponse, unknown, DeleteMealItemVariables>({
        mutationKey: foodKeys.deleteItem,
      });
      const saveRecipe = useMutation<Recipe, unknown, SaveRecipeVariables>({
        mutationKey: foodKeys.saveRecipe,
      });
      const deleteFood = useMutation<void, unknown, DeleteCustomFoodVariables>({
        mutationKey: foodKeys.deleteFood,
      });
      const saveWorkout = useMutation<WorkoutSaveResponse, unknown, SaveWorkoutVariables>({
        mutationKey: trainingKeys.saveWorkout,
      });
      const deleteWorkout = useMutation<WorkoutSaveResponse, unknown, DeleteWorkoutVariables>({
        mutationKey: trainingKeys.deleteWorkout,
      });
      const saveProgram = useMutation<ProgramResponse, unknown, SaveProgramVariables>({
        mutationKey: trainingKeys.saveProgram,
      });
      const planMeals = useMutation<PlanMealChangesResponse, unknown, SavePlanMealsVariables>({
        mutationKey: planKeys.saveMeals,
      });
      const planWorkouts = useMutation<
        PlanWorkoutChangesResponse,
        unknown,
        SavePlanWorkoutsVariables
      >({ mutationKey: planKeys.saveWorkouts });
      const saveWeek = useMutation(saveWeekMutationOptions(api, queryClient));
      const run = (writes: readonly VoiceWrite[], locale: Locale) =>
        runVoiceWrites(writes, {
          saveMealItem: (variables) => saveItem.mutate(variables),
          deleteMealItem: (variables) => deleteItem.mutate(variables),
          savePlan: (changes) => {
            const batches = planWriteVariables(changes, locale);
            for (const variables of batches.mealItems) planMeals.mutate(variables);
            for (const variables of batches.workouts) planWorkouts.mutate(variables);
          },
          saveWorkout: (variables) => saveWorkout.mutate(variables),
          deleteWorkout: (variables) => deleteWorkout.mutate(variables),
          saveRecipe: (variables) => saveRecipe.mutate(variables),
          deleteFood: (variables) => deleteFood.mutate(variables),
          saveProgram: (variables) => saveProgram.mutate(variables),
          saveWeek: (request) => saveWeek.mutateAsync(request),
        });
      return {
        /** `writes`: what the command saves (its new records, spec 024 AC4). */
        apply: (operations: readonly VoiceOperation[], stamp: VoiceStamp) => {
          const { writes, undo } = voiceWrites(operations, stamp);
          return { writes, undo, done: run(writes, stamp.locale) };
        },
        undo: (writes: readonly VoiceWrite[], recordedAt: string, locale: Locale) =>
          run(restampVoiceWrites(writes, recordedAt), locale),
      };
    },

    /** What the AI remembers and proposes to remember (spec 032). Cached offline. */
    useMemories: (today: string, timeZone: string, options: { enabled?: boolean } = {}) =>
      useQuery({
        ...memoriesQueryOptions(api, today, timeZone),
        enabled: options.enabled ?? true,
      }),

    /** Looks for something to remember in the user's sentence; never fails (AC1, AC2). */
    useProposeMemories: () => {
      const queryClient = useQueryClient();
      return useMutation(proposeMemoriesMutationOptions(api, queryClient));
    },

    /** The writes of the memory (AC8, AC9, AC12). They need a connection. */
    useMemoryActions: () => {
      const queryClient = useQueryClient();
      return {
        decide: useMutation(decideMemoryMutationOptions(api, queryClient)),
        decidePattern: useMutation(decideMemoryPatternMutationOptions(api, queryClient)),
        update: useMutation(updateMemoryMutationOptions(api, queryClient)),
        remove: useMutation(deleteMemoryMutationOptions(api, queryClient)),
        removeAll: useMutation(deleteAllMemoriesMutationOptions(api, queryClient)),
        settings: useMutation(memorySettingsMutationOptions(api, queryClient)),
      };
    },

    /** "Borrar mis check-ins" (AC12): every check-in, after a confirmation. Needs a connection. */
    useDeleteAllCheckins: () => {
      const queryClient = useQueryClient();
      return useMutation(deleteAllCheckinsMutationOptions(api, queryClient));
    },

    /**
     * "No me refería a eso" or "Volver a ver las cifras" (spec 017 AC5–AC7). Needs a connection: never
     * paused, queued or retried. It writes the new `/me` and fetches the review again; a 409 fetches
     * `/me` again, so the screen shows the status.
     */
    useLiftSoftStop: () => {
      const queryClient = useQueryClient();
      return useMutation(liftSoftStopMutationOptions(api, queryClient));
    },

    /** The user's professional side, or null (spec 022 AC1, AC2): Perfil's entry and status. */
    useProfessional: (options: { enabled?: boolean } = {}) =>
      useQuery({ ...professionalQueryOptions(api), enabled: options.enabled ?? true }),

    /** "Soy nutricionista o entrenador" → "Enviar" (AC1). Needs a connection. */
    useRequestProfessional: () => {
      const queryClient = useQueryClient();
      return useMutation(requestProfessionalMutationOptions(api, queryClient));
    },

    /** The user's links as a client, the code's expiry and whether they may link (AC3, AC5, AC22). */
    useProLinks: (options: { enabled?: boolean } = {}) =>
      useQuery({ ...proLinksQueryOptions(api), enabled: options.enabled ?? true }),

    /** "Dar acceso a un profesional" (AC3): the code is the mutation's data, shown once (D4). */
    useCreateLinkCode: () => {
      const queryClient = useQueryClient();
      return useMutation(createLinkCodeMutationOptions(api, queryClient));
    },

    /** "Aceptar" a pending link with the scopes and the consent checkbox (AC5, AC7). */
    useAcceptProLink: () => {
      const queryClient = useQueryClient();
      return useMutation(acceptProLinkMutationOptions(api, queryClient));
    },

    /** "Cambiar acceso" of an active link (AC6). */
    useChangeProLinkScopes: () => {
      const queryClient = useQueryClient();
      return useMutation(changeProLinkScopesMutationOptions(api, queryClient));
    },

    /** "Rechazar" a pending link or "Quitar acceso" (AC5, AC6). */
    useEndProLink: () => {
      const queryClient = useQueryClient();
      return useMutation(endProLinkMutationOptions(api, queryClient));
    },

    /** "Panel profesional": the clients, pending ones included (AC4, AC8). */
    useProClients: (options: { enabled?: boolean } = {}) =>
      useQuery({ ...proClientsQueryOptions(api), enabled: options.enabled ?? true }),

    /** "Añadir cliente" with the client's code and a label (AC4, AC7). */
    useRedeemLinkCode: () => {
      const queryClient = useQueryClient();
      return useMutation(redeemLinkCodeMutationOptions(api, queryClient));
    },

    /** The private label of a client. */
    useSetProClientLabel: () => {
      const queryClient = useQueryClient();
      return useMutation(setProClientLabelMutationOptions(api, queryClient));
    },

    /** The professional ends a link or withdraws a request (AC6). */
    useEndProClient: () => {
      const queryClient = useQueryClient();
      return useMutation(endProClientMutationOptions(api, queryClient));
    },

    /** A range of a client's week view, read only and within the scopes (AC8, AC10). */
    useProClientOverview: (
      clientId: string,
      range: { from: string; to: string },
      options: { enabled?: boolean } = {},
    ) =>
      useQuery({
        ...proClientOverviewQueryOptions(api, clientId, range),
        enabled: options.enabled ?? true,
      }),

    /** One day's detail of a client (AC8). */
    useProClientDay: (clientId: string, date: string, options: { enabled?: boolean } = {}) =>
      useQuery({
        ...proClientDayQueryOptions(api, clientId, date),
        enabled: options.enabled ?? true,
      }),

    /**
     * What the user's plan allows today (spec 028 AC10): kept offline; read again on app open and after
     * a refusal of a capped route (`onCapRefusal` of the client).
     */
    useEntitlements: (options: { enabled?: boolean } = {}) =>
      useQuery({ ...entitlementsQueryOptions(api), enabled: options.enabled ?? true }),

    /** An AI job, polled every 2 s while it runs (spec 028 AC3). `null` until there is one. */
    useAiJob: (id: string | null) => useQuery(aiJobQueryOptions(api, id)),

    /** The jobs that finished while the app was closed or elsewhere, not seen yet (spec 028 AC4). */
    useUnseenAiJobs: (options: { enabled?: boolean } = {}) =>
      useQuery({ ...unseenAiJobsQueryOptions(api), enabled: options.enabled ?? true }),

    /** "Cancelar" while a job runs (AC5): needs a connection; 409 `job_finished` once it ended. */
    /**
     * "Proponer menú con IA" (spec 025 part c): starts the job, needs a connection; the job is then
     * followed with `useAiJob`. Rejects with `not_entitled`, `menus_unavailable` or `ai_cap_reached`.
     */
    useStartMealPlanAi: () => {
      const queryClient = useQueryClient();
      return useMutation(mealPlanAiStartMutationOptions(api, queryClient));
    },

    /**
     * "Crear con IA" (spec 030 AC8): starts the AI program's job, needs a connection; the job is then
     * followed with `useAiJob`. Rejects with `not_entitled`, `programs_unavailable`,
     * `injury_screen_required` or `ai_cap_reached`.
     */
    useStartWorkoutProgramAi: () => {
      const queryClient = useQueryClient();
      return useMutation(workoutProgramAiStartMutationOptions(api, queryClient));
    },

    /**
     * "Guardar programa" and "Deshacer" (spec 030 AC11, AC12): offline-safe writes of the `training`
     * queue, in order. Build them with `workoutProgramSave` and `workoutProgramUndo`.
     */
    useSaveWorkoutProgram: () => {
      const saveProgram = useMutation<ProgramResponse, unknown, SaveProgramVariables>({
        mutationKey: trainingKeys.saveProgram,
      });
      const deleteProgram = useMutation<ProgramResponse, unknown, DeleteProgramVariables>({
        mutationKey: trainingKeys.deleteProgram,
      });
      const planWorkouts = useMutation<
        PlanWorkoutChangesResponse,
        unknown,
        SavePlanWorkoutsVariables
      >({ mutationKey: planKeys.saveWorkouts });
      const plan = (changes: PlanChanges, locale: Locale) => {
        for (const variables of planWriteVariables(changes, locale).workouts) {
          planWorkouts.mutate(variables);
        }
      };
      return {
        save: (saved: WorkoutProgramSave, locale: Locale): void => {
          if (saved.deletePrevious) deleteProgram.mutate(saved.deletePrevious);
          saveProgram.mutate(saved.save);
          plan(saved.placements.changes, locale);
        },
        undo: (undo: WorkoutProgramUndo, locale: Locale): void => {
          deleteProgram.mutate(undo.deleteNew);
          if (undo.restorePrevious) saveProgram.mutate(undo.restorePrevious);
          plan(undo.plan, locale);
        },
      };
    },

    /**
     * The weekly training proposal and the lighter week (spec 031). Kept offline: the live session reads
     * the lighter week without a connection (AC16).
     */
    useTrainingAdaptation: (today: string, options: { enabled?: boolean } = {}) =>
      useQuery({
        ...trainingAdaptationQueryOptions(api, today),
        enabled: options.enabled ?? true,
      }),

    /** Starts the week's explanation (AC7); the job is then followed with `useAiJob`. */
    useExplainAdaptation: () => {
      const queryClient = useQueryClient();
      return useMutation(explainAdaptationMutationOptions(api, queryClient));
    },

    /** Reads the proposal again once its job ended: its texts are saved on it. */
    useRefreshAdaptation: () => {
      const queryClient = useQueryClient();
      return useCallback(
        () => queryClient.invalidateQueries({ queryKey: adaptationKeys.current, exact: true }),
        [queryClient],
      );
    },

    /** "Aplicar N cambios" or "Ahora no" (AC10). Needs a connection. */
    useDecideAdaptation: () => {
      const queryClient = useQueryClient();
      return useMutation(decideAdaptationMutationOptions(api, queryClient));
    },

    /** "Deshacer" (AC13). Needs a connection. */
    useUndoAdaptation: () => {
      const queryClient = useQueryClient();
      return useMutation(undoAdaptationMutationOptions(api, queryClient));
    },

    useCancelAiJob: () => {
      const queryClient = useQueryClient();
      return useMutation({
        mutationFn: async (id: string) => (await api.cancelAiJob(id)).job,
        networkMode: 'always',
        retry: false,
        onSuccess: (job) => setAiJob(queryClient, job),
      });
    },

    /** Marks a finished job seen once its result is shown (AC4); it leaves the list at once. */
    useMarkAiJobSeen: () => {
      const queryClient = useQueryClient();
      return useMutation({
        mutationFn: (id: string) => api.markAiJobSeen(id),
        onMutate: (id: string) => withoutSeenJob(queryClient, id),
      });
    },

    /** The proposals received as a client (spec 022 AC14): the Today card and the list. */
    useProposals: (options: { enabled?: boolean } = {}) =>
      useQuery({ ...proposalsQueryOptions(api), enabled: options.enabled ?? true }),

    /** "Aceptar" a proposal (AC15–AC17). Needs a connection. */
    useAcceptProposal: () => {
      const queryClient = useQueryClient();
      return useMutation(acceptProposalMutationOptions(api, queryClient));
    },

    /** "Rechazar" a proposal with an optional reason (AC18). Needs a connection. */
    useRejectProposal: () => {
      const queryClient = useQueryClient();
      return useMutation(rejectProposalMutationOptions(api, queryClient));
    },

    /** "Volver a mis objetivos calculados" (AC17). Needs a connection. */
    useRemoveTargetOverride: () => {
      const queryClient = useQueryClient();
      return useMutation(removeTargetOverrideMutationOptions(api, queryClient));
    },

    /** The proposals sent to a client, with their decisions (AC18). */
    useProProposals: (clientId: string, options: { enabled?: boolean } = {}) =>
      useQuery({ ...proProposalsQueryOptions(api, clientId), enabled: options.enabled ?? true }),

    /** "Enviar propuesta" (AC11–AC13). Needs a connection. */
    useSendProposal: () => {
      const queryClient = useQueryClient();
      return useMutation(sendProposalMutationOptions(api, queryClient));
    },

    /** "Retirar" a pending proposal (AC18). Needs a connection. */
    useWithdrawProposal: () => {
      const queryClient = useQueryClient();
      return useMutation(withdrawProposalMutationOptions(api, queryClient));
    },

    /** The public alias and when it can change again (spec 026 D3). */
    useAlias: (options: { enabled?: boolean } = {}) =>
      useQuery({ ...aliasQueryOptions(api), enabled: options.enabled ?? true }),

    /** "Tu alias" (spec 026 AC1, AC2). Needs a connection. */
    useSetAlias: () => {
      const queryClient = useQueryClient();
      return useMutation(setAliasMutationOptions(api, queryClient));
    },

    /** One of the user's recipes in the community, and the recipe it copies (AC3, AC13, D6). */
    useRecipePublication: (id: string | null, locale: Locale) =>
      useQuery(recipePublicationQueryOptions(api, id, locale)),

    /** "Publicar" (AC1, AC4). Needs a connection. */
    usePublishRecipe: () => {
      const queryClient = useQueryClient();
      return useMutation(publishRecipeMutationOptions(api, queryClient));
    },

    /** "Retirar de la comunidad" (AC3). Needs a connection. */
    useWithdrawRecipe: () => {
      const queryClient = useQueryClient();
      return useMutation(withdrawRecipeMutationOptions(api, queryClient));
    },

    /** "Recetas": community, dishes or saved, filtered, sorted, by pages of 20 (AC5–AC7). */
    useCommunityList: (filters: CommunityListFilters, options: { enabled?: boolean } = {}) =>
      useInfiniteQuery({
        ...communityListQueryOptions(api, filters),
        enabled: options.enabled ?? true,
      }),

    /** A community recipe's screen (AC8); a 404 means it is no longer there. */
    useCommunityRecipe: (id: string | null, locale: Locale) =>
      useQuery(communityRecipeQueryOptions(api, id, locale)),

    /** A dish's stars and saves (AC9, D8). */
    useDishRating: (id: string | null, locale: Locale) =>
      useQuery(dishRatingQueryOptions(api, id, locale)),

    /** The stars of a recipe or a dish, or null to remove them (AC9). Needs a connection. */
    useRate: () => {
      const queryClient = useQueryClient();
      return useMutation(rateMutationOptions(api, queryClient));
    },

    /** "Denunciar" (AC11). Needs a connection. */
    useReportRecipe: () => {
      const queryClient = useQueryClient();
      return useMutation(reportRecipeMutationOptions(api, queryClient));
    },

    /** "Hacer una copia" (D6). Needs a connection. */
    useCopyRecipe: () => {
      const queryClient = useQueryClient();
      return useMutation(copyRecipeMutationOptions(api, queryClient));
    },

    useExportData: () => useMutation({ mutationFn: () => api.exportData() }),

    useDeleteAccount: () => {
      const queryClient = useQueryClient();
      return useMutation({
        mutationFn: () => api.deleteAccount(),
        onSuccess: () => afterAccountDeleted(queryClient),
      });
    },
  };
}

export type ApiHooks = ReturnType<typeof createApiHooks>;
