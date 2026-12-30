import {
  afterCapRefusal,
  createApiClient,
  createApiHooks,
  registerCheckinMutations,
  registerCustomFoodMutations,
  registerFoodMutations,
  registerHealthMutations,
  registerPlanMutations,
  registerStrengthMutations,
  registerTrainingMutations,
  registerWaterMutations,
  registerWeightMutations,
  type ApiClient,
} from '@pt/api-client';
import { createMockApiClient } from '@pt/api-client/mock';
import { auth } from './auth';
import { MOCK_BACKEND } from './backend';
import { refuseBetaAccess } from './betaAccess';
import { onHealthImported, onHealthRejected } from './health/state';
import { setPushApi } from './notifications/sync';
import { setupOnlineManager } from './online';
import { queryClient } from './query';
import { signOut } from './session';
import { storage } from './storage';

const session = {
  getAccessToken: () => auth.getAccessToken(),
  /** An expired or revoked session signs the user out locally (AC4). */
  onUnauthorized: () => void signOut(),
  /** The closed beta refused the account, from any call: the root guard shows why (spec 018 AC8). */
  onAccessRefused: refuseBetaAccess,
  /** A capped route refused the call: what the plan has left today changed (spec 028 AC10). */
  onCapRefusal: () => void afterCapRefusal(queryClient),
};

/**
 * Single API client for the whole app (web, iOS, Android).
 * EXPO_PUBLIC_* variables are inlined at build time, so never put secrets in them.
 * On a physical device, `localhost` is the phone itself: use your computer's LAN IP.
 */
export const api: ApiClient = MOCK_BACKEND
  ? createMockApiClient({ ...session, storage, latencyMs: 400 })
  : createApiClient({
      baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8787',
      ...session,
    });

// Before any saved write is restored (lib/offline.ts): a restored write finds its function by key.
registerWeightMutations(queryClient, api);
registerFoodMutations(queryClient, api);
registerCustomFoodMutations(queryClient, api);
registerTrainingMutations(queryClient, api);
registerCheckinMutations(queryClient, api);
registerPlanMutations(queryClient, api);
registerWaterMutations(queryClient, api);
registerStrengthMutations(queryClient, api);
// Held weights and what a sync brought live on the device (spec 027 D4, D23).
registerHealthMutations(queryClient, api, {
  imported: onHealthImported,
  rejected: () => onHealthRejected(),
});
// `signOut` takes this phone off the notices (spec 034 AC17).
setPushApi(api);
setupOnlineManager();

export const {
  useMe,
  useTargetsPreview,
  useGrantConsent,
  useUpdateProfile,
  useWeights,
  useSaveWeight,
  useDeleteWeight,
  usePendingWeightDates,
  useWeightTargetsChange,
  useRejectedWeightWrite,
  useFoodLog,
  useFoodSearch,
  useFood,
  useFoods,
  useFoodSources,
  useRecentFoods,
  useFavouriteFoods,
  useSaveMealItem,
  useDeleteMealItem,
  useSetFavouriteFood,
  usePendingMealItemIds,
  useDailyFeedback,
  useFoodLogSyncing,
  useRejectedFoodWrite,
  useCustomFoods,
  useSaveCustomFood,
  useDeleteCustomFood,
  useRecipe,
  useSaveRecipe,
  useRecipeSaving,
  useBarcodeLookup,
  useDishes,
  useDish,
  useMealPlanSources,
  useScanLabel,
  useMealCorrection,
  useMealDraft,
  useMealPhotos,
  useMealPhotoSettings,
  useMealPhotoUploads,
  useMealPhotoWrites,
  useWorkoutDraft,
  useExerciseCatalog,
  useWorkouts,
  useExerciseStats,
  useExerciseHistory,
  useSaveWorkout,
  useDeleteWorkout,
  useSaveCustomExercise,
  useDeleteCustomExercise,
  usePendingTrainingIds,
  useRejectedTrainingWrite,
  useProgram,
  useSaveProgram,
  useDeleteProgram,
  useSaveTrainingProfile,
  useCheckins,
  useSaveCheckin,
  useDeleteCheckin,
  usePendingCheckinDates,
  useRejectedCheckinWrite,
  useWaterDay,
  useSaveWaterEntry,
  useDeleteWaterEntry,
  useSetWaterHotDay,
  useSetWaterTarget,
  usePendingWaterWrites,
  useRejectedWaterWrite,
  useStrengthStanding,
  useSetStrengthComparison,
  usePendingStrengthWrites,
  useRejectedStrengthWrite,
  useApplySetToStanding,
  useHealthImport,
  useHealthMetrics,
  useDeleteImported,
  usePendingHealthImports,
  useRejectedHealthImport,
  useWeekLog,
  useSaveWeek,
  usePlan,
  useSavePlanChanges,
  usePendingPlanIds,
  useRejectedPlanWrite,
  useReview,
  useDecideReview,
  useInsights,
  useChallenges,
  useChallengeActions,
  useInsightTexts,
  useTrainingAdaptation,
  useExplainAdaptation,
  useRefreshAdaptation,
  useDecideAdaptation,
  useUndoAdaptation,
  useResetCalibration,
  useMemories,
  useProposeMemories,
  useMemoryActions,
  useCalibrationTargetsChange,
  useDeleteAllCheckins,
  useLiftSoftStop,
  useAssistantConversation,
  useAskAssistant,
  useAssistantLabs,
  useVoiceCommand,
  useApplyVoiceCommand,
  useProfessional,
  useRequestProfessional,
  useProLinks,
  useCreateLinkCode,
  useAcceptProLink,
  useChangeProLinkScopes,
  useEndProLink,
  useProClients,
  useRedeemLinkCode,
  useSetProClientLabel,
  useEndProClient,
  useProClientOverview,
  useProClientDay,
  useProposals,
  useEntitlements,
  useAiJob,
  useStartMealPlanAi,
  useStartWorkoutProgramAi,
  useSaveWorkoutProgram,
  useUnseenAiJobs,
  useCancelAiJob,
  useMarkAiJobSeen,
  useAcceptProposal,
  useRejectProposal,
  useRemoveTargetOverride,
  useProProposals,
  useSendProposal,
  useWithdrawProposal,
  useAlias,
  useSetAlias,
  useRecipePublication,
  usePublishRecipe,
  useWithdrawRecipe,
  useCommunityList,
  useCommunityRecipe,
  useDishRating,
  useRate,
  useReportRecipe,
  useCopyRecipe,
  useExportData,
  useDeleteAccount,
} = createApiHooks(api);
