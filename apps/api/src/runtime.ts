import {
  AiUnavailableError,
  FEATURES,
  createAssistantAsker,
  createAssistantStreamer,
  createCoachStreamer,
  createStreamFn,
  createFeedbackWriter,
  createLabelReader,
  createMemoryFinder,
  createMealCorrectionReader,
  createMealReader,
  createVoiceCommandReader,
  createMealPlanChooser,
  createTrainingAdaptationExplainer,
  createWorkoutProgramChooser,
  type ChooseMealPlan,
  type ChooseWorkoutProgram,
  type ExplainTrainingAdaptation,
  type FindMemories,
  createWorkoutReader,
  createMessageFn,
  type AiFeature,
  type AskAssistant,
  type StreamAssistant,
  type StreamCoach,
  type ReadLabel,
  type ReadMeal,
  type ReadMealCorrection,
  type WordFeedback,
  type WordInsights,
  createInsightsWriter,
  type ReadVoiceCommand,
  type ReadWorkout,
} from '@pt/ai';
import { createDb } from '@pt/db';
import { createApp } from './app';
import type { Deps } from './deps';
import { readEnv, type ApiConfig } from './env';
import { supabaseJwtVerifier } from './middleware/auth';
import { createSentryMonitor, silentMonitor, type Monitor } from './monitor';
import { createAppleClient } from './apple/client';
import { createOffClient } from './off/client';
import { createExpoPush } from './push/client';
import { createDrizzleStore } from './store/drizzle-store';
import { createSupabasePhotoFiles } from './store/photo-files';
import { createSupabaseAuthAdmin } from './store/supabase-admin';

/** The failure of every AI call when there is no API key: the app falls back to its forms. */
function noApiKey(feature: AiFeature): AiUnavailableError {
  return new AiUnavailableError(
    'error',
    {
      feature,
      model: FEATURES[feature].model,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      latencyMs: 0,
      status: 'error',
    },
    'ANTHROPIC_API_KEY is not set',
  );
}

/** Without an API key every label read fails as "AI unavailable", and the form is filled by hand. */
function createReadLabel(apiKey: string | null): ReadLabel {
  if (apiKey) return createLabelReader(createMessageFn(apiKey));
  console.warn('ANTHROPIC_API_KEY missing: label photos answer 503 (ai_unavailable)');
  return async () => {
    throw noApiKey('label_scan');
  };
}

/** Without an API key the plate photo and the sentence answer 503; the search keeps working. */
function createReadMeal(apiKey: string | null): ReadMeal {
  if (apiKey) return createMealReader(createMessageFn(apiKey));
  return async (input) => {
    throw noApiKey(input.kind === 'photo' ? 'meal_photo' : 'meal_text');
  };
}

/** Without an API key a correction answers 503; the draft is edited by taps. */
function createReadMealCorrection(apiKey: string | null): ReadMealCorrection {
  if (apiKey) return createMealCorrectionReader(createMessageFn(apiKey));
  return async () => {
    throw noApiKey('meal_correction');
  };
}

/** Without an API key the daily feedback uses the fixed wording (spec 008 AC15). */
function createWordFeedback(apiKey: string | null): WordFeedback {
  if (apiKey) return createFeedbackWriter(createMessageFn(apiKey));
  return async () => {
    throw noApiKey('daily_feedback');
  };
}

/** Without an API key the workout sentence answers 503; logging by taps keeps working. */
function createReadWorkout(apiKey: string | null): ReadWorkout {
  if (apiKey) return createWorkoutReader(createMessageFn(apiKey));
  return async () => {
    throw noApiKey('workout_text');
  };
}

/** Without an API key every question that needs the model answers 503; the safety replies still work. */
function createAskAssistant(apiKey: string | null): AskAssistant {
  if (apiKey) return createAssistantAsker(createMessageFn(apiKey));
  return async () => {
    throw noApiKey('assistant');
  };
}

/** Without an API key a command answers 503 (the safety replies still work); taps keep working. */
function createReadVoiceCommand(apiKey: string | null): ReadVoiceCommand {
  if (apiKey) return createVoiceCommandReader(createMessageFn(apiKey));
  return async () => {
    throw noApiKey('voice_command');
  };
}

function createChooseMealPlan(apiKey: string | null): ChooseMealPlan {
  if (apiKey) return createMealPlanChooser(createMessageFn(apiKey));
  return async () => {
    throw noApiKey('meal_plan');
  };
}

function createChooseWorkoutProgram(apiKey: string | null): ChooseWorkoutProgram {
  if (apiKey) return createWorkoutProgramChooser(createMessageFn(apiKey));
  return async () => {
    throw noApiKey('workout_program');
  };
}

function createExplainAdaptation(apiKey: string | null): ExplainTrainingAdaptation {
  if (apiKey) return createTrainingAdaptationExplainer(createMessageFn(apiKey));
  return async () => {
    throw noApiKey('training_adaptation');
  };
}

/** Without an API key the insights keep their fixed wording (spec 035 AC8). */
function createWordInsights(apiKey: string | null): WordInsights {
  if (apiKey) return createInsightsWriter(createMessageFn(apiKey));
  return async () => {
    throw noApiKey('weekly_insights');
  };
}

function createFindMemories(apiKey: string | null): FindMemories {
  if (apiKey) return createMemoryFinder(createMessageFn(apiKey));
  return async () => {
    throw noApiKey('memory');
  };
}

/** The same, streamed (spec 019): without an API key it fails before any sentence (503). */
function createStreamAssistant(apiKey: string | null): StreamAssistant {
  if (apiKey) return createAssistantStreamer(createStreamFn(apiKey));
  return async () => {
    throw noApiKey('assistant');
  };
}

/** Without an API key the coach fails before any sentence, and the assistant is asked (spec 033 AC3). */
function createStreamCoach(apiKey: string | null): StreamCoach {
  if (apiKey) return createCoachStreamer(createStreamFn(apiKey));
  return async () => {
    throw noApiKey('coach');
  };
}

/** Open Food Facts asks every app for `AppName/Version (ContactEmail)`. */
function offUserAgent(config: ApiConfig): string {
  const app = `PersonalTrainer/${config.version}`;
  if (!config.offContactEmail) {
    console.warn('OFF_CONTACT_EMAIL missing: Open Food Facts asks for a contact in the User-Agent');
    return app;
  }
  return `${app} (${config.offContactEmail})`;
}

/** How the host keeps work running after a response (spec 028, ADR 009). */
export type Background = Deps['background'];

/** The local server: the process stays up, so the promise just runs. */
const runInProcess: Background = (task) => {
  void task;
};

function createDeps(config: ApiConfig, monitor: Monitor, background: Background): Deps | undefined {
  const { supabase, anthropicApiKey } = config;
  if (!supabase) {
    console.warn(
      'Supabase env missing (SUPABASE_URL, DATABASE_URL, SUPABASE_SERVICE_ROLE_KEY): serving /health only',
    );
    return undefined;
  }
  if (!config.apple) {
    console.warn('APPLE_* missing: Apple tokens are neither stored nor revoked (spec 018 AC11)');
  }

  return {
    verifyToken: supabaseJwtVerifier(supabase.url),
    // The session pooler gives each connection a server connection of a small pool (Pool Size 40 in
    // production, 15 by default on the Free plan): few per instance, queued above that. A full pool
    // answers 503 `server_busy` (see `isDbBusy`).
    store: createDrizzleStore(createDb(supabase.databaseUrl, { max: 3 })),
    authAdmin: createSupabaseAuthAdmin({
      supabaseUrl: supabase.url,
      serviceRoleKey: supabase.serviceRoleKey,
    }),
    photoFiles: createSupabasePhotoFiles({
      supabaseUrl: supabase.url,
      serviceRoleKey: supabase.serviceRoleKey,
    }),
    lookupProduct: createOffClient({ fetch, userAgent: offUserAgent(config) }),
    readLabel: createReadLabel(anthropicApiKey),
    readMeal: createReadMeal(anthropicApiKey),
    readMealCorrection: createReadMealCorrection(anthropicApiKey),
    wordFeedback: createWordFeedback(anthropicApiKey),
    readWorkout: createReadWorkout(anthropicApiKey),
    askAssistant: createAskAssistant(anthropicApiKey),
    readVoiceCommand: createReadVoiceCommand(anthropicApiKey),
    chooseMealPlan: createChooseMealPlan(anthropicApiKey),
    chooseWorkoutProgram: createChooseWorkoutProgram(anthropicApiKey),
    explainTrainingAdaptation: createExplainAdaptation(anthropicApiKey),
    wordInsights: createWordInsights(anthropicApiKey),
    findMemories: createFindMemories(anthropicApiKey),
    streamAssistant: createStreamAssistant(anthropicApiKey),
    streamCoach: createStreamCoach(anthropicApiKey),
    push: config.expoAccessToken ? createExpoPush(config.expoAccessToken) : null,
    monitor,
    betaInviteOnly: config.betaInviteOnly,
    assistantLabEmails: config.assistantLabEmails,
    aiDailyBudgetUsd: config.aiDailyBudgetUsd,
    strengthCohortSynthetic: config.strengthCohortSynthetic,
    premiumAiAccess: config.premiumAiAccess,
    cronSecret: config.cronSecret,
    background,
    apple: config.apple ? createAppleClient(config.apple) : null,
    now: () => new Date(),
  };
}

/**
 * The API as configured by the environment: the same app for the local server (`index.ts`) and for
 * Vercel (`vercel.ts`, spec 018 AC2).
 */
export function appFromEnv(
  env: Record<string, string | undefined>,
  background: Background = runInProcess,
) {
  const { config, problems } = readEnv(env);
  const monitor = config.sentryDsn
    ? createSentryMonitor({
        dsn: config.sentryDsn,
        release: `api@${config.version}`,
        environment: config.environment,
      })
    : silentMonitor;

  const missing = Object.keys(problems);
  if (missing.length > 0) {
    // Names only: a value may be a secret.
    console.error(`API misconfigured, every route answers 503: ${missing.join(', ')}`);
  }
  const app = createApp({
    webOrigins: config.webOrigins,
    version: config.version,
    monitor,
    ...(missing.length > 0
      ? { misconfigured: problems }
      : { deps: createDeps(config, monitor, background) }),
  });
  return { app, config };
}
