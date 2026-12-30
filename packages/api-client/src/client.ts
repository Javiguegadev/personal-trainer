import {
  AliasResponseSchema,
  CommunityListResponseSchema,
  CommunityRecipeResponseSchema,
  DishWithRatingResponseSchema,
  OwnRecipeResponseSchema,
  PublicationResponseSchema,
  RatingResponseSchema,
  type AliasResponse,
  type CommunityListResponse,
  type CommunityRecipe,
  type CommunitySort,
  type CommunitySource,
  type DishDiet,
  type DishWithRatingResponse,
  type MealType,
  type OwnRecipeResponse,
  type Publication,
  type PublicationRequest,
  type RatingSummary,
  type RecipeBenefit,
  type ReportRequest,
  StrengthComparisonSchema,
  StrengthStandingResponseSchema,
  type StrengthComparison,
  type StrengthComparisonRequest,
  type StrengthStandingQuery,
  type StrengthStandingResponse,
  MemoryListResponseSchema,
  MemoryProposeResponseSchema,
  MemorySaveResponseSchema,
  MemorySettingsSchema,
  type MemoryDecision,
  type MemoryListQuery,
  type MemoryListResponse,
  type MemoryPatternDecision,
  type MemoryProposeRequest,
  type MemoryProposeResponse,
  type MemorySaveResponse,
  type MemorySettings,
  type MemoryUpdate,
  WaterDayResponseSchema,
  WaterEntrySaveResponseSchema,
  WaterHotDayResponseSchema,
  WaterOwnTargetResponseSchema,
  type WaterDayQuery,
  type WaterDayResponse,
  type WaterEntryDeleteQuery,
  type WaterEntrySaveResponse,
  type WaterEntryUpsertRequest,
  type WaterHotDayRequest,
  type WaterHotDayResponse,
  type WaterOwnTargetRequest,
  type WaterOwnTargetResponse,
  ApiErrorSchema,
  AssistantAskResponseSchema,
  COACH_LIMITS,
  AssistantLabsResponseSchema,
  AssistantStreamEventSchema,
  CalibrationResetResponseSchema,
  CheckinListResponseSchema,
  CheckinSaveResponseSchema,
  ClientProLinksResponseSchema,
  CustomExerciseSaveResponseSchema,
  CustomFoodsResponseSchema,
  RecipeResponseSchema,
  DailyFeedbackResponseSchema,
  DishListResponseSchema,
  DishResponseSchema,
  ExerciseCatalogResponseSchema,
  ExerciseHistoryResponseSchema,
  ExerciseStatsResponseSchema,
  ExportResponseSchema,
  AiJobListResponseSchema,
  AiJobRunningResponseSchema,
  AiJobStartResponseSchema,
  MealPlanAiSafetyResponseSchema,
  WorkoutProgramAiSafetyResponseSchema,
  AdaptationDecisionResponseSchema,
  TrainingAdaptationResponseSchema,
  WeeklyInsightsResponseSchema,
  ChallengesResponseSchema,
  ChallengesSettingsSchema,
  WeeklyInsightsSchema,
  EntitlementsResponseSchema,
  FavouriteFoodsResponseSchema,
  FoodLogResponseSchema,
  FoodSchema,
  FoodSearchResponseSchema,
  HealthImportedDeleteResponseSchema,
  HealthImportResponseSchema,
  HealthMetricsResponseSchema,
  HealthResponseSchema,
  KnowledgeSourcesResponseSchema,
  LabelScanResponseSchema,
  MealCorrectionResponseSchema,
  MealDraftResponseSchema,
  MealItemSaveResponseSchema,
  MeResponseSchema,
  PlanMealChangesResponseSchema,
  PlanResponseSchema,
  PlanWorkoutChangesResponseSchema,
  ClientProposalResponseSchema,
  ClientProposalsResponseSchema,
  ProClientDaySchema,
  ProClientOverviewSchema,
  ProClientsResponseSchema,
  ProfessionalResponseSchema,
  ProgramResponseSchema,
  ProLinkCodeResponseSchema,
  ProLinkRedeemResponseSchema,
  ProProposalResponseSchema,
  ProProposalsResponseSchema,
  RecentFoodsResponseSchema,
  ReviewDecisionResponseSchema,
  ReviewResponseSchema,
  TargetsPreviewResponseSchema,
  WeightListResponseSchema,
  WeightSaveResponseSchema,
  WorkoutLogResponseSchema,
  WorkoutSaveResponseSchema,
  VoiceCommandResponseSchema,
  WorkoutDraftResponseSchema,
  type ApiErrorCode,
  type AppleAuthorizationRequest,
  type AssistantAskRequestBody,
  type AssistantAskResponse,
  type CoachStep,
  type AssistantLabsResponse,
  type CalibrationResetResponse,
  type CheckinDeleteQuery,
  type CheckinListQuery,
  type CheckinListResponse,
  type CheckinSaveResponse,
  type CheckinUpsertRequest,
  type ClientProLinksResponse,
  type ConsentRequest,
  type CustomExerciseDeleteQuery,
  type CustomExerciseSaveResponse,
  type CustomExerciseUpsertRequest,
  type CustomFoodUpsertRequest,
  type CustomFoodsResponse,
  type Recipe,
  type RecipeUpsertRequest,
  type DailyFeedbackRequest,
  type DailyFeedbackResponse,
  type Dish,
  type DishListResponse,
  type ExerciseCatalogResponse,
  type ExerciseHistoryResponse,
  type ExerciseStatsResponse,
  type ExportResponse,
  type PushDeviceDelete,
  type PushDevicePut,
  type AiJobListResponse,
  type AiJob,
  type AiJobStartResponse,
  type MealPlanAiRequest,
  type MealPlanAiSafetyResponse,
  type WorkoutProgramAiRequest,
  type AdaptationDecisionRequest,
  type AdaptationDecisionResponse,
  type AdaptationExplainRequest,
  type TrainingAdaptationQuery,
  type TrainingAdaptationResponse,
  type InsightTextsRequest,
  type WeeklyInsights,
  type WeeklyInsightsQuery,
  type ChallengesQuery,
  type ChallengesResponse,
  type ChallengesSeenRequest,
  type ChallengesSettings,
  type ChooseChallengeRequest,
  type WeeklyInsightsResponse,
  type WorkoutProgramAiSafetyResponse,
  type EntitlementsResponse,
  type FavouriteFoodsResponse,
  type Food,
  type FoodLogQuery,
  type FoodLogResponse,
  type FoodSearchResponse,
  type HealthImportedDeleteQuery,
  type HealthImportedDeleteResponse,
  type HealthImportRequest,
  type HealthImportResponse,
  type HealthMetricsQuery,
  type HealthMetricsResponse,
  type HealthResponse,
  type KnowledgeSourcesResponse,
  type LabelScanRequest,
  type LabelScanResponse,
  type MealCorrectionRequest,
  type MealCorrectionResponse,
  type MealDraftResponse,
  type MealPhoto,
  type MealPhotoDraftRequest,
  MealPhotoSchema,
  type MealPhotoSettings,
  MealPhotoSettingsSchema,
  type MealPhotoSettingsUpdate,
  type MealPhotosQuery,
  type MealPhotosResponse,
  MealPhotosResponseSchema,
  type MealPhotoUpload,
  type MealTextDraftRequest,
  type Locale,
  type MealItemDeleteQuery,
  type MealItemSaveResponse,
  type MealItemUpsertRequest,
  type MeResponse,
  type PlanMealChangesRequest,
  type PlanMealChangesResponse,
  type PlanQuery,
  type PlanResponse,
  type PlanWorkoutChangesRequest,
  type PlanWorkoutChangesResponse,
  type ProClientDay,
  type ProClientOverview,
  type ProClientOverviewQuery,
  type ProClientsResponse,
  type ProfessionalRequest,
  type ProfessionalResponse,
  type ProLinkAcceptRequest,
  type ProLinkCodeResponse,
  type ProLinkLabelRequest,
  type ProLinkRedeemRequest,
  type ProLinkRedeemResponse,
  type ProLinkScopeRequest,
  type ClientProposalResponse,
  type ClientProposalsResponse,
  type ProposalAcceptRequest,
  type ProposalRejectRequest,
  type ProposalRequest,
  type ProProposalResponse,
  type ProProposalsResponse,
  type RecentFoodsResponse,
  type ReviewDecisionRequest,
  type ReviewDecisionResponse,
  type ReviewQuery,
  type ReviewResponse,
  type ProfileInput,
  type SoftStopLiftRequest,
  type TargetsPreviewResponse,
  type WeightDeleteQuery,
  type WeightListQuery,
  type WeightListResponse,
  type WeightSaveResponse,
  type WeightUpsertRequest,
  type WorkoutDeleteQuery,
  type WorkoutLogQuery,
  type WorkoutLogResponse,
  type WorkoutSaveResponse,
  type WorkoutUpsertRequest,
  type WorkoutDraftResponse,
  type VoiceCommandRequest,
  type VoiceCommandResponse,
  type WorkoutTextDraftRequest,
  type ProgramDeleteQuery,
  type ProgramResponse,
  type ProgramUpsertRequest,
  type TrainingProfileUpdate,
  type WeekRequest,
} from '@pt/contracts';
import type { z } from 'zod';
import { readSse } from './sse';

/** The filters of `GET /community/recipes` (spec 026 AC5–AC7); the page is apart. */
export interface CommunityListFilters {
  source: CommunitySource;
  query?: string;
  /** Every one must hold. */
  benefits?: readonly RecipeBenefit[];
  minStars?: number;
  mealType?: MealType;
  diet?: DishDiet;
  sort: CommunitySort;
  /** "Mostrar también las que pueden tener tus alérgenos" (AC7). */
  withAllergens?: boolean;
  locale: Locale;
}

/** The query string of a list's page: only the filters set, in a fixed order. */
export function communityListSearch(filters: CommunityListFilters, cursor?: number): string {
  const params = new URLSearchParams({ source: filters.source, sort: filters.sort });
  const query = filters.query?.trim();
  if (query) params.set('query', query);
  if (filters.benefits && filters.benefits.length > 0) {
    params.set('benefits', filters.benefits.join(','));
  }
  if (filters.minStars !== undefined) params.set('minStars', String(filters.minStars));
  if (filters.mealType) params.set('mealType', filters.mealType);
  if (filters.diet) params.set('diet', filters.diet);
  if (filters.withAllergens) params.set('withAllergens', 'true');
  if (cursor) params.set('cursor', String(cursor));
  params.set('locale', filters.locale);
  return params.toString();
}

/** Code used when the response body is not an `ApiErrorSchema` body (proxy error, network, …). */
const FALLBACK_CODES: Partial<Record<number, ApiErrorCode>> = {
  400: 'validation_error',
  401: 'unauthorized',
  404: 'not_found',
  413: 'image_too_large',
  429: 'rate_limited',
};

/**
 * Error thrown for every non-2xx response. `code` maps to the i18n key `errors.<code>`;
 * `fields` maps a field path to an error code (AC22).
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly fields: Readonly<Record<string, string>> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function isApiError(error: unknown, code?: ApiErrorCode): error is ApiError {
  return error instanceof ApiError && (code === undefined || error.code === code);
}

/** Why the closed beta refuses the account (spec 018 AC7): never invited, or the invite ended. */
export type BetaRefusal = 'not_invited' | 'invite_removed';

/** The closed beta's refusal carried by this error, or null for any other error. */
export function betaRefusal(error: unknown): BetaRefusal | null {
  return isApiError(error, 'not_invited') || isApiError(error, 'invite_removed')
    ? (error.code as BetaRefusal)
    : null;
}

/**
 * A capped feature refused the call (spec 028 AC10): its plan has no use of it (403 `not_entitled`) or
 * the day's uses are spent (429 `ai_cap_reached`). The app refreshes the entitlements then.
 */
export function isCapRefusal(error: unknown): boolean {
  return isApiError(error, 'not_entitled') || isApiError(error, 'ai_cap_reached');
}

/**
 * How long a request waits for the response. Without a limit, a request to an address that does not
 * answer (a stale LAN IP in Expo Go) hangs and the app spins forever. The AI calls get more: the API
 * itself gives the model up to 20 s, and a photo takes time to upload.
 */
export const API_TIMEOUTS = {
  defaultMs: 15_000,
  aiMs: 45_000,
  /** The coach's whole call, then the assistant's when it gives nothing (spec 033 AC3). */
  coachMs: COACH_LIMITS.timeoutMs + 45_000,
} as const;

/**
 * The response did not arrive in time. A `TypeError`, as `fetch` throws when the server is
 * unreachable, so the app shows the network message with "Reintentar" and retries it like one.
 */
export class ApiTimeoutError extends TypeError {
  constructor(path: string, timeoutMs: number) {
    super(`${path} timed out after ${timeoutMs} ms`);
    this.name = 'ApiTimeoutError';
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  getAccessToken?: () => Promise<string | null>;
  /** Called on every 401 (expired or revoked session), e.g. to sign out locally. */
  onUnauthorized?: () => void;
  /**
   * Called on every 403 `not_invited` or `invite_removed`, from any route (spec 018 AC8), so the app
   * leaves its screens for the not-invited one even when the refusal comes from a write.
   */
  onAccessRefused?: (code: BetaRefusal) => void;
  /** Called on every 403 `not_entitled` and 429 `ai_cap_reached` (spec 028 AC10). */
  onCapRefusal?: () => void;
  fetchImpl?: typeof fetch;
  /** The time-out of every request but the AI ones (`API_TIMEOUTS.defaultMs` by default). */
  timeoutMs?: number;
}

type SendInit = RequestInit & {
  json?: unknown;
  timeoutMs?: number;
  accept?: string;
  /** Error statuses whose body the caller reads (a 409 with the running job). */
  okStatuses?: readonly number[];
};

/**
 * What `POST /me/meal-plans/ai` answers (spec 025 part c): the job it started or found by the request
 * id (202), the running job of the kind (409, spec 028 AC2), or the safety reply (200).
 */
export type MealPlanAiStartResult =
  | { status: 'started'; job: AiJob }
  | { status: 'job_running'; job: AiJob }
  | MealPlanAiSafetyResponse;

/** The week's explanation job (spec 031 AC7): started or found (202), or another one running (409). */
export interface AdaptationExplainResult {
  status: 'started' | 'job_running';
  job: AiJob;
}

/** What `POST /me/workout-programs/ai` answers (spec 030), as the AI menu's start. */
export type WorkoutProgramAiStartResult =
  | { status: 'started'; job: AiJob }
  | { status: 'job_running'; job: AiJob }
  | WorkoutProgramAiSafetyResponse;

/** The time-out of the AI calls (drafts, label photo, daily feedback, the assistant). */
const AI = { timeoutMs: API_TIMEOUTS.aiMs } as const;

async function toApiError(res: Response, fallbackMessage: string): Promise<ApiError> {
  const body: unknown = await res.json().catch(() => null);
  const parsed = ApiErrorSchema.safeParse(body);
  if (parsed.success) {
    const { code, message, fields } = parsed.data;
    return new ApiError(res.status, code, message, fields);
  }
  return new ApiError(res.status, FALLBACK_CODES[res.status] ?? 'internal_error', fallbackMessage);
}

export function createApiClient({
  baseUrl,
  getAccessToken,
  onUnauthorized,
  onAccessRefused,
  onCapRefusal,
  fetchImpl = fetch,
  timeoutMs: defaultTimeoutMs = API_TIMEOUTS.defaultMs,
}: ApiClientOptions) {
  async function send(path: string, init: SendInit = {}) {
    const {
      json,
      timeoutMs = defaultTimeoutMs,
      signal,
      accept = 'application/json',
      okStatuses,
      ...rest
    } = init;
    const headers = new Headers(rest.headers);
    headers.set('accept', accept);
    if (json !== undefined) headers.set('content-type', 'application/json');
    const token = await getAccessToken?.();
    if (token) headers.set('authorization', `Bearer ${token}`);

    // AbortController + setTimeout rather than AbortSignal.timeout/any, which React Native lacks.
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const forward = () => controller.abort();
    signal?.addEventListener('abort', forward);
    try {
      const res = await fetchImpl(new URL(path, baseUrl), {
        ...rest,
        headers,
        signal: controller.signal,
        ...(json === undefined ? {} : { body: JSON.stringify(json) }),
      });
      if (!res.ok && !okStatuses?.includes(res.status)) {
        if (res.status === 401) onUnauthorized?.();
        const error = await toApiError(
          res,
          `${rest.method ?? 'GET'} ${path} failed (${res.status})`,
        );
        const refusal = betaRefusal(error);
        if (refusal) onAccessRefused?.(refusal);
        if (isCapRefusal(error)) onCapRefusal?.();
        throw error;
      }
      return res;
    } catch (error) {
      if (timedOut) throw new ApiTimeoutError(path, timeoutMs);
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', forward);
    }
  }

  async function request<S extends z.ZodType>(
    path: string,
    schema: S,
    init: SendInit = {},
  ): Promise<z.infer<S>> {
    const res = await send(path, init);
    return schema.parse(await res.json());
  }

  return {
    health: (): Promise<HealthResponse> => request('/health', HealthResponseSchema),

    /** `GET /me`: profile, prefs, current targets, consent and onboarding status. */
    me: (): Promise<MeResponse> => request('/me', MeResponseSchema),

    /** `POST /me/consent` (AC6). */
    grantConsent: async (body: ConsentRequest): Promise<void> => {
      await send('/me/consent', { method: 'POST', json: body });
    },

    /** `PUT /me/push-device`: this phone gets the pushed notices that are on (spec 034 AC9). */
    savePushDevice: async (body: PushDevicePut): Promise<void> => {
      await send('/me/push-device', { method: 'PUT', json: body });
    },

    /** `DELETE /me/push-device`: with no pushed kind on, on sign-out or without the permission. */
    deletePushDevice: async (body: PushDeviceDelete): Promise<void> => {
      await send('/me/push-device', { method: 'DELETE', json: body });
    },

    /** `PUT /me/profile`: stores profile + prefs + new targets (AC10, AC11, AC16). */
    updateProfile: (body: ProfileInput): Promise<MeResponse> =>
      request('/me/profile', MeResponseSchema, { method: 'PUT', json: body }),

    /** `POST /onboarding/targets-preview`: targets + safety, nothing stored (AC10, AC13–AC19). */
    targetsPreview: (body: ProfileInput): Promise<TargetsPreviewResponse> =>
      request('/onboarding/targets-preview', TargetsPreviewResponseSchema, {
        method: 'POST',
        json: body,
      }),

    /** `GET /me/weights`: the entries of a range of at most 366 days, oldest first (spec 003). */
    listWeights: ({ from, to }: WeightListQuery): Promise<WeightListResponse> =>
      request(`/me/weights?from=${from}&to=${to}`, WeightListResponseSchema),

    /** `PUT /me/weights/:localDate`: one entry per day; idempotent (spec 003 AC8, AC19). */
    saveWeight: (localDate: string, body: WeightUpsertRequest): Promise<WeightSaveResponse> =>
      request(`/me/weights/${localDate}`, WeightSaveResponseSchema, { method: 'PUT', json: body }),

    /** `DELETE /me/weights/:localDate`: succeeds when the entry no longer exists (spec 003 AC9). */
    deleteWeight: (localDate: string, query: WeightDeleteQuery): Promise<WeightSaveResponse> =>
      request(`/me/weights/${localDate}?today=${query.today}`, WeightSaveResponseSchema, {
        method: 'DELETE',
      }),

    /** `GET /me/checkins`: the check-ins of a range of at most 92 days, oldest first (spec 011). */
    listCheckins: ({ from, to }: CheckinListQuery): Promise<CheckinListResponse> =>
      request(`/me/checkins?from=${from}&to=${to}`, CheckinListResponseSchema),

    /** `PUT /me/checkins/:localDate`: one check-in per day; the later `recordedAt` wins (AC15). */
    saveCheckin: (localDate: string, body: CheckinUpsertRequest): Promise<CheckinSaveResponse> =>
      request(`/me/checkins/${localDate}`, CheckinSaveResponseSchema, {
        method: 'PUT',
        json: body,
      }),

    /** `DELETE /me/checkins/:localDate`: a tombstone that an older write cannot undo (AC15). */
    deleteCheckin: (
      localDate: string,
      { recordedAt, today }: CheckinDeleteQuery,
    ): Promise<CheckinSaveResponse> =>
      request(
        `/me/checkins/${localDate}?recordedAt=${encodeURIComponent(recordedAt)}&today=${today}`,
        CheckinSaveResponseSchema,
        { method: 'DELETE' },
      ),

    /** `DELETE /me/checkins`: every check-in of the user ("Borrar mis check-ins", spec 014 AC12). */
    deleteAllCheckins: async (): Promise<void> => {
      await send('/me/checkins', { method: 'DELETE' });
    },

    /**
     * `POST /me/health/import`: the sleep, weights and workouts a sync read from Apple Health or Health
     * Connect, summarised on the device (spec 027 AC17). The same request twice leaves the same rows.
     */
    importHealth: (body: HealthImportRequest): Promise<HealthImportResponse> =>
      request('/me/health/import', HealthImportResponseSchema, { method: 'POST', json: body }),

    /** `GET /me/health/metrics`: the nights, heart values and workout metrics of a range (spec 040). */
    getHealthMetrics: ({ from, to }: HealthMetricsQuery): Promise<HealthMetricsResponse> =>
      request(`/me/health/metrics?from=${from}&to=${to}`, HealthMetricsResponseSchema),

    /** `DELETE /me/health/imported`: "Borrar los datos importados" (spec 027 AC6, D7). */
    deleteImportedHealth: ({
      today,
    }: HealthImportedDeleteQuery): Promise<HealthImportedDeleteResponse> =>
      request(`/me/health/imported?today=${today}`, HealthImportedDeleteResponseSchema, {
        method: 'DELETE',
      }),

    /** `GET /me/memories`: the switch, the proposals, the patterns and the active ones (spec 032). */
    listMemories: ({ today, timeZone }: MemoryListQuery): Promise<MemoryListResponse> =>
      request(
        `/me/memories?today=${today}&timeZone=${encodeURIComponent(timeZone)}`,
        MemoryListResponseSchema,
      ),

    /** `POST /me/memories/propose`: the user's own sentence; empty when there is nothing to keep. */
    proposeMemories: (body: MemoryProposeRequest): Promise<MemoryProposeResponse> =>
      request('/me/memories/propose', MemoryProposeResponseSchema, { method: 'POST', json: body }),

    /** `POST /me/memories/:id/decision`: "Recordar" or "No recordar" (AC8). */
    decideMemory: (id: string, body: MemoryDecision): Promise<MemorySaveResponse> =>
      request(`/me/memories/${id}/decision`, MemorySaveResponseSchema, {
        method: 'POST',
        json: body,
      }),

    /** `POST /me/memories/patterns/decision`: the same for a habit of the logs (AC5). */
    decideMemoryPattern: (body: MemoryPatternDecision): Promise<MemorySaveResponse> =>
      request('/me/memories/patterns/decision', MemorySaveResponseSchema, {
        method: 'POST',
        json: body,
      }),

    /** `PATCH /me/memories/:id` (AC9). */
    updateMemory: (id: string, body: MemoryUpdate): Promise<MemorySaveResponse> =>
      request(`/me/memories/${id}`, MemorySaveResponseSchema, { method: 'PATCH', json: body }),

    /** `DELETE /me/memories/:id` (AC9). */
    deleteMemory: async (id: string): Promise<void> => {
      await send(`/me/memories/${id}`, { method: 'DELETE' });
    },

    /** `DELETE /me/memories`: everything, with what was dismissed (AC9). */
    deleteAllMemories: async (): Promise<void> => {
      await send('/me/memories', { method: 'DELETE' });
    },

    /** `PUT /me/memories/settings`: "Usar lo que recuerdo" (AC12). */
    setMemorySettings: (body: MemorySettings): Promise<MemorySettings> =>
      request('/me/memories/settings', MemorySettingsSchema, { method: 'PUT', json: body }),

    /** `GET /me/water`: the day's target, entries, food-log drinks and the 7 days (spec 023). */
    getWaterDay: ({ date, today }: WaterDayQuery): Promise<WaterDayResponse> =>
      request(`/me/water?date=${date}&today=${today}`, WaterDayResponseSchema),

    /** `PUT /me/water/:id`: creates or replaces an entry; the later `recordedAt` wins (AC8). */
    saveWaterEntry: (id: string, body: WaterEntryUpsertRequest): Promise<WaterEntrySaveResponse> =>
      request(`/me/water/${id}`, WaterEntrySaveResponseSchema, { method: 'PUT', json: body }),

    /** `DELETE /me/water/:id`: a tombstone that an older write cannot undo (AC8). */
    deleteWaterEntry: (
      id: string,
      { recordedAt, today }: WaterEntryDeleteQuery,
    ): Promise<WaterEntrySaveResponse> =>
      request(
        `/me/water/${id}?recordedAt=${encodeURIComponent(recordedAt)}&today=${today}`,
        WaterEntrySaveResponseSchema,
        { method: 'DELETE' },
      ),

    /** `PUT /me/water/days/:date`: the hot-day chip (AC4). */
    setWaterHotDay: (date: string, body: WaterHotDayRequest): Promise<WaterHotDayResponse> =>
      request(`/me/water/days/${date}`, WaterHotDayResponseSchema, { method: 'PUT', json: body }),

    /** `PUT /me/water/target`: the user's own target, or null for the computed one (AC3). */
    setWaterTarget: (body: WaterOwnTargetRequest): Promise<WaterOwnTargetResponse> =>
      request('/me/water/target', WaterOwnTargetResponseSchema, { method: 'PUT', json: body }),

    /**
     * `GET /me/strength/standing`: the status, each weight lift with its percentile, league and blended
     * table, and "Tu liga" (spec 024). `today` is the device's day (D11).
     */
    getStrengthStanding: ({
      locale,
      today,
    }: StrengthStandingQuery): Promise<StrengthStandingResponse> =>
      request(
        `/me/strength/standing?locale=${locale}&today=${today}`,
        StrengthStandingResponseSchema,
      ),

    /** `PUT /me/strength/comparison`: "Comparaciones con otros usuarios" and the group (AC13, D5). */
    setStrengthComparison: (body: StrengthComparisonRequest): Promise<StrengthComparison> =>
      request('/me/strength/comparison', StrengthComparisonSchema, { method: 'PUT', json: body }),

    /** `GET /foods/search`: at most 25 foods, best first (spec 005 AC4). */
    searchFoods: (q: string, locale: Locale): Promise<FoodSearchResponse> =>
      request(
        `/foods/search?q=${encodeURIComponent(q)}&locale=${locale}`,
        FoodSearchResponseSchema,
      ),

    /** `GET /foods/:foodId`: one catalog food, to edit a logged portion (spec 005 AC11). */
    getFood: (foodId: string, locale: Locale): Promise<Food> =>
      request(`/foods/${foodId}?locale=${locale}`, FoodSchema),

    /** `GET /dishes`: the whole dish catalog and its version, kept on the device (spec 025 AC5). */
    listDishes: (locale: Locale): Promise<DishListResponse> =>
      request(`/dishes?locale=${locale}`, DishListResponseSchema),

    /** `GET /dishes/:id`: one dish with its variants, ingredients and steps (spec 025 AC3). */
    getDish: async (id: string, locale: Locale): Promise<Dish> =>
      (await request(`/dishes/${id}?locale=${locale}`, DishResponseSchema)).dish,

    /** `GET /foods/sources`: the "Fuentes de datos" screen (spec 005 AC3). */
    foodSources: (locale: Locale): Promise<KnowledgeSourcesResponse> =>
      request(`/foods/sources?locale=${locale}`, KnowledgeSourcesResponseSchema),

    /** `GET /me/food-log`: the items of at most 31 days (spec 005). */
    listFoodLog: ({ from, to }: FoodLogQuery): Promise<FoodLogResponse> =>
      request(`/me/food-log?from=${from}&to=${to}`, FoodLogResponseSchema),

    /** `PUT /me/food-log/items/:id`: idempotent; the later `recordedAt` wins (spec 005 AC9, AC20). */
    saveMealItem: (id: string, body: MealItemUpsertRequest): Promise<MealItemSaveResponse> =>
      request(`/me/food-log/items/${id}`, MealItemSaveResponseSchema, {
        method: 'PUT',
        json: body,
      }),

    /** `DELETE /me/food-log/items/:id`: succeeds when the item does not exist (spec 005 AC11, AC20). */
    deleteMealItem: (
      id: string,
      { recordedAt }: MealItemDeleteQuery,
    ): Promise<MealItemSaveResponse> =>
      request(
        `/me/food-log/items/${id}?recordedAt=${encodeURIComponent(recordedAt)}`,
        MealItemSaveResponseSchema,
        { method: 'DELETE' },
      ),

    /** `GET /me/meal-photos`: the photos of at most 31 days, with links for an hour (spec 043). */
    listMealPhotos: ({ from, to }: MealPhotosQuery): Promise<MealPhotosResponse> =>
      request(`/me/meal-photos?from=${from}&to=${to}`, MealPhotosResponseSchema),

    /**
     * `PUT /me/meal-photos/:id`: keeps a photo with a meal. 403 `photos_unavailable`, 409
     * `meal_photos_full`, 413 `image_too_large`, 429 `daily_limit` (spec 043).
     */
    saveMealPhoto: (id: string, body: MealPhotoUpload): Promise<MealPhoto> =>
      request(`/me/meal-photos/${id}`, MealPhotoSchema, { method: 'PUT', json: body, ...AI }),

    /** `DELETE /me/meal-photos/:id`: succeeds when it does not exist (spec 043 AC7). */
    deleteMealPhoto: async (id: string): Promise<void> => {
      await send(`/me/meal-photos/${id}`, { method: 'DELETE' });
    },

    /** `DELETE /me/meal-photos`: all of them (spec 043 AC11). */
    deleteAllMealPhotos: async (): Promise<void> => {
      await send('/me/meal-photos', { method: 'DELETE' });
    },

    /** `GET /me/meal-photos/settings`: the switch and how many are kept (spec 043 AC11). */
    getMealPhotoSettings: (): Promise<MealPhotoSettings> =>
      request('/me/meal-photos/settings', MealPhotoSettingsSchema),

    /** `PUT /me/meal-photos/settings`: 403 `photos_unavailable` when turning it on (spec 043 AC12). */
    setMealPhotoSettings: (body: MealPhotoSettingsUpdate): Promise<MealPhotoSettings> =>
      request('/me/meal-photos/settings', MealPhotoSettingsSchema, { method: 'PUT', json: body }),

    /** `GET /me/foods/recent`: with the portion used last (spec 005 AC7). */
    recentFoods: (locale: Locale): Promise<RecentFoodsResponse> =>
      request(`/me/foods/recent?locale=${locale}`, RecentFoodsResponseSchema),

    /** `GET /me/foods/favourites` (spec 005 AC14). */
    favouriteFoods: (locale: Locale): Promise<FavouriteFoodsResponse> =>
      request(`/me/foods/favourites?locale=${locale}`, FavouriteFoodsResponseSchema),

    /** `PUT` / `DELETE /me/foods/favourites/:foodId`: idempotent (spec 005 AC14). */
    setFavouriteFood: async (foodId: string, favourite: boolean): Promise<void> => {
      await send(`/me/foods/favourites/${foodId}`, { method: favourite ? 'PUT' : 'DELETE' });
    },

    /**
     * `GET /foods/barcode/:code`: the user's own food with that barcode, else the product of Open Food
     * Facts. 404 `product_not_found` or `product_incomplete`, 503 `lookup_unavailable` (spec 006 AC3).
     */
    foodByBarcode: (code: string, locale: Locale): Promise<Food> =>
      request(`/foods/barcode/${code}?locale=${locale}`, FoodSchema),

    /** `GET /me/foods`: the user's own foods, most recently changed first (spec 006 AC12). */
    customFoods: (locale: Locale): Promise<CustomFoodsResponse> =>
      request(`/me/foods?locale=${locale}`, CustomFoodsResponseSchema),

    /** `PUT /me/foods/:id`: a food of the user's own under a client id; idempotent (spec 006 AC11). */
    saveCustomFood: (id: string, body: CustomFoodUpsertRequest): Promise<Food> =>
      request(`/me/foods/${id}`, FoodSchema, { method: 'PUT', json: body }),

    /**
     * `GET /me/recipes/:id`: a recipe of the user's with its ingredients and whether one of them changed
     * (spec 020 AC16, AC17). 404 when it is not one of their recipes.
     */
    recipe: async (id: string, locale: Locale): Promise<Recipe> =>
      (await request(`/me/recipes/${id}?locale=${locale}`, RecipeResponseSchema)).recipe,

    /** `GET /me/recipes/:id` with its community publication and the recipe it copies (spec 026 D11). */
    ownRecipe: (id: string, locale: Locale): Promise<OwnRecipeResponse> =>
      request(`/me/recipes/${id}?locale=${locale}`, OwnRecipeResponseSchema),

    /**
     * `PUT /me/recipes/:id`: a recipe under a client id; idempotent. The API computes every value again
     * (spec 020 AC13). 400 `recipe_in_recipe`, `food_limit_reached` or out of range, 404 (AC14); for a
     * published recipe, 400 `text_rejected` or `diet_mismatch` (spec 026 AC4, D2).
     */
    saveRecipe: async (id: string, body: RecipeUpsertRequest): Promise<Recipe> =>
      (await request(`/me/recipes/${id}`, RecipeResponseSchema, { method: 'PUT', json: body }))
        .recipe,

    /** `GET /me/alias`: the public alias and when it can change again (spec 026 D3). */
    alias: (): Promise<AliasResponse> => request('/me/alias', AliasResponseSchema),

    /** `PUT /me/alias`: 400 `text_rejected`, 409 `alias_taken` or `alias_change_too_soon` (AC2). */
    setAlias: (alias: string): Promise<AliasResponse> =>
      request('/me/alias', AliasResponseSchema, { method: 'PUT', json: { alias } }),

    /**
     * `PUT /me/recipes/:id/publication` (spec 026 AC1, AC4): 400 `text_rejected` or `diet_mismatch`,
     * 409 `alias_required` or `not_publishable` (reason in `fields.recipe`), 429 `daily_limit`.
     */
    publishRecipe: async (id: string, body: PublicationRequest): Promise<Publication | null> =>
      (
        await request(`/me/recipes/${id}/publication`, PublicationResponseSchema, {
          method: 'PUT',
          json: body,
        })
      ).publication,

    /** `DELETE /me/recipes/:id/publication`: withdrawn at once (spec 026 AC3). */
    withdrawRecipe: async (id: string): Promise<void> => {
      await send(`/me/recipes/${id}/publication`, { method: 'DELETE' });
    },

    /** `GET /community/recipes`: a page of 20 cards and the count (spec 026 AC5–AC7). */
    communityRecipes: (
      filters: CommunityListFilters,
      cursor?: number,
    ): Promise<CommunityListResponse> =>
      request(
        `/community/recipes?${communityListSearch(filters, cursor)}`,
        CommunityListResponseSchema,
      ),

    /** `GET /community/recipes/:id` (spec 026 AC8): 404 when it is no longer in the community. */
    communityRecipe: async (id: string, locale: Locale): Promise<CommunityRecipe> =>
      (await request(`/community/recipes/${id}?locale=${locale}`, CommunityRecipeResponseSchema))
        .recipe,

    /** `PUT` or, with null, `DELETE /community/recipes/:id/rating` (spec 026 AC9). */
    rateRecipe: async (id: string, stars: number | null): Promise<RatingSummary> =>
      (
        await request(
          `/community/recipes/${id}/rating`,
          RatingResponseSchema,
          stars === null ? { method: 'DELETE' } : { method: 'PUT', json: { stars } },
        )
      ).rating,

    /** `PUT` or, with null, `DELETE /dishes/:id/rating` (spec 026 AC9, D8). */
    rateDish: async (id: string, stars: number | null): Promise<RatingSummary> =>
      (
        await request(
          `/dishes/${id}/rating`,
          RatingResponseSchema,
          stars === null ? { method: 'DELETE' } : { method: 'PUT', json: { stars } },
        )
      ).rating,

    /** `GET /dishes/:id` with its stars and saves (spec 026 D8). */
    dishWithRating: (id: string, locale: Locale): Promise<DishWithRatingResponse> =>
      request(`/dishes/${id}?locale=${locale}`, DishWithRatingResponseSchema),

    /** `POST /community/recipes/:id/reports`: 409 `already_reported`, 429 `daily_limit` (AC11). */
    reportRecipe: async (id: string, body: ReportRequest): Promise<void> => {
      await send(`/community/recipes/${id}/reports`, { method: 'POST', json: body });
    },

    /** `POST /community/recipes/:id/copy`: an independent copy under `newId` (spec 026 D6). */
    copyRecipe: (id: string, newId: string, locale: Locale): Promise<OwnRecipeResponse> =>
      request(`/community/recipes/${id}/copy`, OwnRecipeResponseSchema, {
        method: 'POST',
        json: { newId, locale },
      }),

    /** `DELETE /me/foods/:id`: succeeds when the food does not exist (spec 006 AC12). */
    deleteCustomFood: async (id: string): Promise<void> => {
      await send(`/me/foods/${id}`, { method: 'DELETE' });
    },

    /**
     * `POST /me/foods/label-scan`: the editable draft of a label photo, or why it cannot be read. 429
     * `ai_cap_reached`, 503 `ai_unavailable`, 413 `image_too_large` (spec 006 AC14–AC18).
     */
    scanLabel: (body: LabelScanRequest): Promise<LabelScanResponse> =>
      request('/me/foods/label-scan', LabelScanResponseSchema, {
        method: 'POST',
        json: body,
        ...AI,
      }),

    /**
     * `POST /me/food-log/drafts/text`: the editable draft of a typed or dictated meal, or why it gives
     * none. Needs a connection (never queued). 429 `ai_cap_reached`, 503 `ai_unavailable` (spec 007).
     */
    draftFromText: (body: MealTextDraftRequest): Promise<MealDraftResponse> =>
      request('/me/food-log/drafts/text', MealDraftResponseSchema, {
        method: 'POST',
        json: body,
        ...AI,
      }),

    /**
     * `POST /me/food-log/drafts/photo`: the editable draft of a plate photo, or why it gives none.
     * Needs a connection (never queued). 413 `image_too_large`, 429, 503 (spec 007).
     */
    draftFromPhoto: (body: MealPhotoDraftRequest): Promise<MealDraftResponse> =>
      request('/me/food-log/drafts/photo', MealDraftResponseSchema, {
        method: 'POST',
        json: body,
        ...AI,
      }),

    /**
     * `POST /me/food-log/drafts/correct`: what "eran dos huevos, sin pan" changes in a draft (spec 038).
     * Needs a connection (never queued). 429 `ai_cap_reached`, 503 `ai_unavailable`.
     */
    correctDraft: (body: MealCorrectionRequest): Promise<MealCorrectionResponse> =>
      request('/me/food-log/drafts/correct', MealCorrectionResponseSchema, {
        method: 'POST',
        json: body,
        ...AI,
      }),

    /**
     * `POST /me/food-log/feedback`: a few notes on one day (spec 008). Needs a connection (never
     * queued). 422 `feedback_unavailable` with `ed_soft_stop` or without numeric targets (AC2).
     */
    dailyFeedback: (body: DailyFeedbackRequest): Promise<DailyFeedbackResponse> =>
      request('/me/food-log/feedback', DailyFeedbackResponseSchema, {
        method: 'POST',
        json: body,
        ...AI,
      }),

    /**
     * `POST /me/assistant/ask`: one question to the assistant, with the last answered exchanges as
     * history (spec 015 AC4, AC5). Needs a connection (never queued, never retried). 429
     * `ai_cap_reached`, 503 `ai_unavailable` (neither counts).
     */
    askAssistant: (body: AssistantAskRequestBody): Promise<AssistantAskResponse> =>
      request('/me/assistant/ask', AssistantAskResponseSchema, {
        method: 'POST',
        json: body,
        ...AI,
      }),

    /**
     * `POST /me/assistant/ask/stream` (spec 019): the same question, its answer read sentence by
     * sentence as the API checks each one (`onSentence`), resolving with the whole response at
     * `done`. A refusal before the stream throws as `askAssistant` does; an `error` event throws
     * its `ApiError`; a stream that ends without `done` throws a `TypeError`, as a lost connection.
     * `onStep` says what the coach is doing (spec 033 AC15), only when the request has `coach`. The
     * time-out of the AI calls covers the whole answer; with `coach`, the coach's call and the
     * assistant's after it.
     */
    askAssistantStream: async (
      body: AssistantAskRequestBody,
      {
        onSentence,
        onStep,
        signal,
      }: {
        onSentence: (text: string) => void;
        onStep?: (step: CoachStep) => void;
        signal?: AbortSignal;
      },
    ): Promise<AssistantAskResponse> => {
      const path = '/me/assistant/ask/stream';
      const timeoutMs = body.coach ? API_TIMEOUTS.coachMs : API_TIMEOUTS.aiMs;
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      const forward = () => controller.abort();
      signal?.addEventListener('abort', forward);
      try {
        const res = await send(path, {
          method: 'POST',
          json: body,
          accept: 'text/event-stream',
          signal: controller.signal,
          timeoutMs,
        });
        let done: AssistantAskResponse | null = null;
        let failed: ApiError | null = null;
        await readSse(res, (data) => {
          if (done || failed) return;
          const event = AssistantStreamEventSchema.parse(JSON.parse(data));
          if (event.type === 'sentence') onSentence(event.text);
          else if (event.type === 'done') done = event.response;
          else if (event.type === 'step') onStep?.(event.step);
          else {
            const status = event.error.code === 'ai_unavailable' ? 503 : 500;
            failed = new ApiError(
              status,
              event.error.code,
              event.error.message,
              event.error.fields,
            );
          }
        });
        if (failed) throw failed;
        if (!done) throw new TypeError(`${path} ended before its answer`);
        return done;
      } catch (error) {
        if (timedOut) throw new ApiTimeoutError(path, timeoutMs);
        throw error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', forward);
      }
    },

    /** `GET /me/assistant/labs`: whether this account sees the thinking switch (spec 019 AC14). */
    assistantLabs: (): Promise<AssistantLabsResponse> =>
      request('/me/assistant/labs', AssistantLabsResponseSchema),

    /**
     * `POST /me/voice/command`: a spoken or typed command read into a summary to confirm, a screen, a
     * question, a reason or the safety reply (spec 021). Saves nothing. Needs a connection (never
     * queued, never retried). 429 `ai_cap_reached`, 503 `ai_unavailable`.
     */
    voiceCommand: (body: VoiceCommandRequest): Promise<VoiceCommandResponse> =>
      request('/me/voice/command', VoiceCommandResponseSchema, {
        method: 'POST',
        json: body,
        ...AI,
      }),

    /** `GET /exercises`: the whole catalog and the user's own exercises, cached on the device (spec 009). */
    exerciseCatalog: (): Promise<ExerciseCatalogResponse> =>
      request('/exercises', ExerciseCatalogResponseSchema),

    /** `PUT /me/exercises/:id`: an exercise of the user's own under a client id; idempotent (spec 009). */
    saveCustomExercise: (
      id: string,
      body: CustomExerciseUpsertRequest,
    ): Promise<CustomExerciseSaveResponse> =>
      request(`/me/exercises/${id}`, CustomExerciseSaveResponseSchema, {
        method: 'PUT',
        json: body,
      }),

    /** `DELETE /me/exercises/:id`: succeeds when it does not exist; past sets keep their label. */
    deleteCustomExercise: (
      id: string,
      { recordedAt }: CustomExerciseDeleteQuery,
    ): Promise<CustomExerciseSaveResponse> =>
      request(
        `/me/exercises/${id}?recordedAt=${encodeURIComponent(recordedAt)}`,
        CustomExerciseSaveResponseSchema,
        { method: 'DELETE' },
      ),

    /** `GET /me/workouts`: the workouts of at most 62 days, newest first (spec 009). */
    listWorkouts: ({ from, to }: WorkoutLogQuery): Promise<WorkoutLogResponse> =>
      request(`/me/workouts?from=${from}&to=${to}`, WorkoutLogResponseSchema),

    /** `PUT /me/workouts/:id`: replaces the whole workout; the later `recordedAt` wins (spec 009 AC23). */
    saveWorkout: (id: string, body: WorkoutUpsertRequest): Promise<WorkoutSaveResponse> =>
      request(`/me/workouts/${id}`, WorkoutSaveResponseSchema, { method: 'PUT', json: body }),

    /**
     * `POST /me/workouts/drafts/text`: the editable draft of a typed or dictated workout, or why it
     * gives none (spec 012). 429 `ai_cap_reached`, 503 `ai_unavailable`.
     */
    draftWorkoutFromText: (body: WorkoutTextDraftRequest): Promise<WorkoutDraftResponse> =>
      request('/me/workouts/drafts/text', WorkoutDraftResponseSchema, {
        method: 'POST',
        json: body,
        ...AI,
      }),

    /** `DELETE /me/workouts/:id`: succeeds when it does not exist; leaves a tombstone (AC19, AC23). */
    deleteWorkout: (id: string, { recordedAt }: WorkoutDeleteQuery): Promise<WorkoutSaveResponse> =>
      request(
        `/me/workouts/${id}?recordedAt=${encodeURIComponent(recordedAt)}`,
        WorkoutSaveResponseSchema,
        { method: 'DELETE' },
      ),

    /** `GET /me/exercises/stats`: last session, bests and last rest of each exercise done (AC7–AC10). */
    exerciseStats: (): Promise<ExerciseStatsResponse> =>
      request('/me/exercises/stats', ExerciseStatsResponseSchema),

    /** `GET /me/exercises/:id/history`: the last sessions and the bests of one exercise (AC15). */
    exerciseHistory: (id: string, limit?: number): Promise<ExerciseHistoryResponse> =>
      request(
        `/me/exercises/${id}/history${limit === undefined ? '' : `?limit=${limit}`}`,
        ExerciseHistoryResponseSchema,
      ),

    /**
     * `PUT /me/week`: the typical week and the activities with their days in one write; new targets
     * when the training load changed (spec 010 AC4). Needs a connection (never queued, AC21).
     */
    saveWeek: (body: WeekRequest): Promise<MeResponse> =>
      request('/me/week', MeResponseSchema, { method: 'PUT', json: body }),

    /** `PUT /me/training-profile`: the routine wizard's experience and equipment (spec 010 AC14). */
    saveTrainingProfile: (body: TrainingProfileUpdate): Promise<MeResponse> =>
      request('/me/training-profile', MeResponseSchema, { method: 'PUT', json: body }),

    /** `GET /me/program`: the active routine, or null (spec 010). */
    program: (): Promise<ProgramResponse> => request('/me/program', ProgramResponseSchema),

    /**
     * `PUT /me/program/:id`: replaces the routine; the later `recordedAt` wins (spec 010 AC22). 409
     * `program_exists` while another routine is active: delete it first (AC20).
     */
    saveProgram: (id: string, body: ProgramUpsertRequest): Promise<ProgramResponse> =>
      request(`/me/program/${id}`, ProgramResponseSchema, { method: 'PUT', json: body }),

    /** `DELETE /me/program/:id`: a tombstone; past workouts keep their sets (spec 010 AC20). */
    deleteProgram: (id: string, { recordedAt }: ProgramDeleteQuery): Promise<ProgramResponse> =>
      request(
        `/me/program/${id}?recordedAt=${encodeURIComponent(recordedAt)}`,
        ProgramResponseSchema,
        { method: 'DELETE' },
      ),

    /**
     * `GET /me/review`: the review of the last complete week (computed and stored on its first read),
     * the reviews before it and the logging streak (spec 014 AC1, AC9).
     */
    getInsights: ({ today }: WeeklyInsightsQuery): Promise<WeeklyInsightsResponse> =>
      request(`/me/insights?today=${today}`, WeeklyInsightsResponseSchema),

    /** `GET /me/challenges` (spec 036): the first read of a week stores its challenges. */
    getChallenges: ({ today }: ChallengesQuery): Promise<ChallengesResponse> =>
      request(`/me/challenges?today=${today}`, ChallengesResponseSchema),

    /** `PUT /me/challenges/:weekStart` (spec 036 AC3): null drops the choice. */
    chooseChallenge: (
      weekStart: string,
      body: ChooseChallengeRequest,
    ): Promise<ChallengesResponse> =>
      request(`/me/challenges/${weekStart}`, ChallengesResponseSchema, {
        method: 'PUT',
        json: body,
      }),

    markChallengesSeen: async (body: ChallengesSeenRequest): Promise<void> => {
      await send('/me/challenges/seen', { method: 'POST', json: body });
    },

    /** "Retos y logros" (spec 036 AC17). */
    setChallengesSettings: (body: ChallengesSettings): Promise<ChallengesSettings> =>
      request('/me/challenges/settings', ChallengesSettingsSchema, { method: 'PUT', json: body }),

    /** `POST /me/insights/:weekStart/texts` (spec 035 AC7): without texts when the AI fails (AC8). */
    writeInsightTexts: (weekStart: string, body: InsightTextsRequest): Promise<WeeklyInsights> =>
      request(`/me/insights/${weekStart}/texts`, WeeklyInsightsSchema, {
        method: 'POST',
        body: JSON.stringify(body),
      }),

    getReview: ({ today }: ReviewQuery): Promise<ReviewResponse> =>
      request(`/me/review?today=${today}`, ReviewResponseSchema),

    /**
     * `POST /me/review/:weekStart/decision`: "Aplicar" or "Ahora no" (spec 014 AC6). 409
     * `review_decided` or `review_stale`. Needs a connection (never queued, AC15).
     */
    decideReview: (
      weekStart: string,
      body: ReviewDecisionRequest,
    ): Promise<ReviewDecisionResponse> =>
      request(`/me/review/${weekStart}/decision`, ReviewDecisionResponseSchema, {
        method: 'POST',
        json: body,
      }),

    /** `DELETE /me/energy-calibration`: "Volver al cálculo inicial" (spec 014 AC12). */
    resetCalibration: ({ today }: ReviewQuery): Promise<CalibrationResetResponse> =>
      request(`/me/energy-calibration?today=${today}`, CalibrationResetResponseSchema, {
        method: 'DELETE',
      }),

    /**
     * `POST /me/safety/soft-stop/lift`: "No me refería a eso" or "Volver a ver las cifras" (spec 017
     * AC6). Returns the new `/me`; 409 `soft_stop_locked` when that path is closed (AC7). Needs a
     * connection (never queued, AC5).
     */
    liftSoftStop: (body: SoftStopLiftRequest): Promise<MeResponse> =>
      request('/me/safety/soft-stop/lift', MeResponseSchema, { method: 'POST', json: body }),

    /** `GET /me/plan`: the planned items and sessions of at most 63 days (spec 013 AC22). */
    getPlan: ({ from, to }: PlanQuery): Promise<PlanResponse> =>
      request(`/me/plan?from=${from}&to=${to}`, PlanResponseSchema),

    /**
     * `POST /me/plan/meal-items`: planned items to store and to delete, at most 300; stored entirely or
     * not at all, the later `recordedAt` winning (spec 013 AC23).
     */
    savePlanMealChanges: (body: PlanMealChangesRequest): Promise<PlanMealChangesResponse> =>
      request('/me/plan/meal-items', PlanMealChangesResponseSchema, { method: 'POST', json: body }),

    /** `POST /me/plan/workouts`: planned sessions to store and to delete (spec 013 AC23). */
    savePlanWorkoutChanges: (
      body: PlanWorkoutChangesRequest,
    ): Promise<PlanWorkoutChangesResponse> =>
      request('/me/plan/workouts', PlanWorkoutChangesResponseSchema, {
        method: 'POST',
        json: body,
      }),

    /** `GET /me/professional`: the user's professional side, or null (spec 022 AC1, AC2, D12). */
    professional: (): Promise<ProfessionalResponse> =>
      request('/me/professional', ProfessionalResponseSchema),

    /**
     * `POST /me/professional`: the request, checked by hand (spec 022 AC1). 409 `professional_exists`
     * while one is pending, approved or suspended; 400 `{ profile: 'required' }` before onboarding.
     */
    requestProfessional: (body: ProfessionalRequest): Promise<ProfessionalResponse> =>
      request('/me/professional', ProfessionalResponseSchema, { method: 'POST', json: body }),

    /**
     * `POST /me/pro-links/codes`: a one-time code for a professional, shown once (spec 022 AC3, D4); a
     * new one voids the previous one. 403 `adult_only` for a client under 18 (AC22).
     */
    createLinkCode: (): Promise<ProLinkCodeResponse> =>
      request('/me/pro-links/codes', ProLinkCodeResponseSchema, { method: 'POST' }),

    /** `GET /me/pro-links`: the client's links, the live code's expiry and whether they may link. */
    proLinks: (): Promise<ClientProLinksResponse> =>
      request('/me/pro-links', ClientProLinksResponseSchema),

    /**
     * `POST /me/pro-links/{id}/accept`: the scopes and the link's own consent (spec 022 AC5). Answers
     * the whole list (D16). 409 `scope_taken` (AC7), 404 when it expired or is gone.
     */
    acceptProLink: (id: string, body: ProLinkAcceptRequest): Promise<ClientProLinksResponse> =>
      request(`/me/pro-links/${id}/accept`, ClientProLinksResponseSchema, {
        method: 'POST',
        json: body,
      }),

    /** `PUT /me/pro-links/{id}`: "Cambiar acceso" of an active link (spec 022 AC6). 409 `scope_taken`. */
    changeProLinkScopes: (id: string, body: ProLinkScopeRequest): Promise<ClientProLinksResponse> =>
      request(`/me/pro-links/${id}`, ClientProLinksResponseSchema, { method: 'PUT', json: body }),

    /** `DELETE /me/pro-links/{id}`: "Rechazar" a pending link or "Quitar acceso" (AC5, AC6, D15). */
    endProLink: (id: string): Promise<ClientProLinksResponse> =>
      request(`/me/pro-links/${id}`, ClientProLinksResponseSchema, { method: 'DELETE' }),

    /**
     * `GET /pro/clients`: "Panel profesional" (spec 022 AC8). Every `/pro/*` call answers 403
     * `not_professional`, `professional_pending` or `professional_suspended` unless approved (AC21).
     */
    proClients: (): Promise<ProClientsResponse> =>
      request('/pro/clients', ProClientsResponseSchema),

    /**
     * `POST /pro/links`: "Añadir cliente" with the client's code and a private label (spec 022 AC4).
     * 404 for an unknown, used or expired code alike, 409 `client_limit` (AC7), 429 after 10 wrong
     * codes in an hour.
     */
    redeemLinkCode: (body: ProLinkRedeemRequest): Promise<ProLinkRedeemResponse> =>
      request('/pro/links', ProLinkRedeemResponseSchema, { method: 'POST', json: body }),

    /** `PUT /pro/links/{id}`: the professional's private label of a client; answers the list (D16). */
    setProClientLabel: (linkId: string, body: ProLinkLabelRequest): Promise<ProClientsResponse> =>
      request(`/pro/links/${linkId}`, ProClientsResponseSchema, { method: 'PUT', json: body }),

    /** `DELETE /pro/links/{id}`: the professional ends a link or withdraws a request (AC6, D15). */
    endProClient: (linkId: string): Promise<ProClientsResponse> =>
      request(`/pro/links/${linkId}`, ProClientsResponseSchema, { method: 'DELETE' }),

    /**
     * `GET /pro/clients/{clientId}/overview`: a range of at most 31 days of a client, read only and
     * within the link's scopes (spec 022 AC8, AC10). 404 when the link is not active (AC21).
     */
    proClientOverview: (
      clientId: string,
      { from, to }: ProClientOverviewQuery,
    ): Promise<ProClientOverview> =>
      request(`/pro/clients/${clientId}/overview?from=${from}&to=${to}`, ProClientOverviewSchema),

    /** `GET /pro/clients/{clientId}/day/{date}`: one day's detail of a client (spec 022 AC8). */
    proClientDay: (clientId: string, date: string): Promise<ProClientDay> =>
      request(`/pro/clients/${clientId}/day/${date}`, ProClientDaySchema),

    /** `GET /pro/clients/{clientId}/proposals`: the proposals sent to a client (spec 022 AC18). */
    proProposals: (clientId: string): Promise<ProProposalsResponse> =>
      request(`/pro/clients/${clientId}/proposals`, ProProposalsResponseSchema),

    /**
     * `POST /pro/clients/{clientId}/proposals`: a plan, a routine or targets (spec 022 AC11–AC13).
     * 400 with the rule broken next to its field or `targets_not_allowed`, 404 for a scope the link
     * does not hold (AC21), 409 `proposals_limit` (5 pending) or `stale` (a routine changed since).
     */
    sendProposal: (clientId: string, body: ProposalRequest): Promise<ProProposalResponse> =>
      request(`/pro/clients/${clientId}/proposals`, ProProposalResponseSchema, {
        method: 'POST',
        json: body,
      }),

    /** `DELETE /pro/proposals/{id}`: the professional withdraws a pending proposal (AC18). */
    withdrawProposal: (id: string): Promise<ProProposalResponse> =>
      request(`/pro/proposals/${id}`, ProProposalResponseSchema, { method: 'DELETE' }),

    /** `GET /me/proposals`: the proposals received, pending first by date (spec 022 AC14). */
    proposals: (): Promise<ClientProposalsResponse> =>
      request('/me/proposals', ClientProposalsResponseSchema),

    /**
     * `POST /me/proposals/{id}/accept` (spec 022 AC15–AC17). 400 `{ replacePlanned }` past the day
     * limits, 409 `proposal_decided`, `proposal_expired` or `stale`.
     */
    acceptProposal: (id: string, body: ProposalAcceptRequest): Promise<ClientProposalResponse> =>
      request(`/me/proposals/${id}/accept`, ClientProposalResponseSchema, {
        method: 'POST',
        json: body,
      }),

    /** `POST /me/proposals/{id}/reject`: with an optional reason the professional sees (AC18). */
    rejectProposal: (id: string, body: ProposalRejectRequest): Promise<ClientProposalResponse> =>
      request(`/me/proposals/${id}/reject`, ClientProposalResponseSchema, {
        method: 'POST',
        json: body,
      }),

    /** `GET /me/entitlements`: the plan and what each capped feature has left today (spec 028 AC10). */
    getEntitlements: (): Promise<EntitlementsResponse> =>
      request('/me/entitlements', EntitlementsResponseSchema),

    /** `GET /me/ai-jobs/{id}`: a job's status, step, result or failure, polled while it runs (AC3). */
    getAiJob: (id: string): Promise<AiJobStartResponse> =>
      request(`/me/ai-jobs/${id}`, AiJobStartResponseSchema),

    /** `GET /me/ai-jobs?unseen=true`: the jobs that finished in the last 24 h, not seen yet (AC4). */
    listUnseenAiJobs: (): Promise<AiJobListResponse> =>
      request('/me/ai-jobs?unseen=true', AiJobListResponseSchema),

    /** `POST /me/ai-jobs/{id}/seen` (AC4). */
    markAiJobSeen: async (id: string): Promise<void> => {
      await send(`/me/ai-jobs/${id}/seen`, { method: 'POST' });
    },

    /** `POST /me/ai-jobs/{id}/cancel`: 409 `job_finished` once it ended (AC5). */
    cancelAiJob: (id: string): Promise<AiJobStartResponse> =>
      request(`/me/ai-jobs/${id}/cancel`, AiJobStartResponseSchema, { method: 'POST' }),

    /**
     * `POST /me/meal-plans/ai` (spec 025 part c): starts the AI menu's job. Rejects with 403
     * `not_entitled` or `menus_unavailable` and 429 `ai_cap_reached` (AC12).
     */
    startMealPlanAi: async (body: MealPlanAiRequest): Promise<MealPlanAiStartResult> => {
      const res = await send('/me/meal-plans/ai', {
        method: 'POST',
        json: body,
        okStatuses: [409],
      });
      const json: unknown = await res.json();
      if (res.status === 200) return MealPlanAiSafetyResponseSchema.parse(json);
      if (res.status === 409) {
        return { status: 'job_running', job: AiJobRunningResponseSchema.parse(json).job };
      }
      return { status: 'started', job: AiJobStartResponseSchema.parse(json).job };
    },

    /**
     * `POST /me/workout-programs/ai` (spec 030): starts the AI program's job. Rejects with 400
     * `injury_screen_required`, 403 `not_entitled` or `programs_unavailable` and 429 `ai_cap_reached`.
     */
    startWorkoutProgramAi: async (
      body: WorkoutProgramAiRequest,
    ): Promise<WorkoutProgramAiStartResult> => {
      const res = await send('/me/workout-programs/ai', {
        method: 'POST',
        json: body,
        okStatuses: [409],
      });
      const json: unknown = await res.json();
      if (res.status === 200) return WorkoutProgramAiSafetyResponseSchema.parse(json);
      if (res.status === 409) {
        return { status: 'job_running', job: AiJobRunningResponseSchema.parse(json).job };
      }
      return { status: 'started', job: AiJobStartResponseSchema.parse(json).job };
    },

    /**
     * `GET /me/training-adaptation?today=` (spec 031): the week's proposal, computed on its first read,
     * and the lighter week. Rejects with 403 `not_entitled` or `programs_unavailable`.
     */
    getTrainingAdaptation: ({
      today,
    }: TrainingAdaptationQuery): Promise<TrainingAdaptationResponse> =>
      request(`/me/training-adaptation?today=${today}`, TrainingAdaptationResponseSchema),

    /** `POST …/{weekStart}/explain` (AC7): one job a week; a repeat answers the same one. */
    explainTrainingAdaptation: async (
      weekStart: string,
      body: AdaptationExplainRequest,
    ): Promise<AdaptationExplainResult> => {
      const res = await send(`/me/training-adaptation/${weekStart}/explain`, {
        method: 'POST',
        json: body,
        okStatuses: [409],
      });
      const json: unknown = await res.json();
      return res.status === 409
        ? { status: 'job_running', job: AiJobRunningResponseSchema.parse(json).job }
        : { status: 'started', job: AiJobStartResponseSchema.parse(json).job };
    },

    /** `POST …/{weekStart}/decision` (AC10): 409 `adaptation_decided` or `adaptation_stale`. */
    decideTrainingAdaptation: (
      weekStart: string,
      body: AdaptationDecisionRequest,
    ): Promise<AdaptationDecisionResponse> =>
      request(`/me/training-adaptation/${weekStart}/decision`, AdaptationDecisionResponseSchema, {
        method: 'POST',
        json: body,
      }),

    /** `DELETE …/{weekStart}/decision`: "Deshacer" (AC13). */
    undoTrainingAdaptation: (weekStart: string): Promise<AdaptationDecisionResponse> =>
      request(`/me/training-adaptation/${weekStart}/decision`, AdaptationDecisionResponseSchema, {
        method: 'DELETE',
      }),

    /** `DELETE /me/target-override`: "Volver a mis objetivos calculados" (spec 022 AC17). */
    removeTargetOverride: (): Promise<MeResponse> =>
      request('/me/target-override', MeResponseSchema, { method: 'DELETE' }),

    /**
     * `POST /me/apple/authorization`: Apple's one-time code after an Apple sign-in, so the API can
     * revoke the account's token when it is deleted (spec 018 AC11). 502 `apple_unavailable` when
     * Apple refused it: the sign-in already succeeded, the caller ignores it.
     */
    appleAuthorization: async (body: AppleAuthorizationRequest): Promise<void> => {
      await send('/me/apple/authorization', { method: 'POST', json: body });
    },

    /**
     * `GET /me/export` (AC23). The caller turns it into a file (platform-specific). Works after the
     * invite is removed (spec 018 AC7).
     */
    exportData: (): Promise<ExportResponse> => request('/me/export', ExportResponseSchema),

    /** `DELETE /me` (AC24). The caller then signs out locally. */
    deleteAccount: async (): Promise<void> => {
      await send('/me', { method: 'DELETE' });
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
