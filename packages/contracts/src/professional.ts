import { z } from 'zod';
import {
  DietaryPrefsSchema,
  EquipmentAccessSchema,
  GoalSchema,
  IsoDateSchema,
  PlannedActivitySchema,
  ProStatusSchema,
  SexSchema,
  StoredTargetsSchema,
  TargetOverrideSchema,
  TargetsBreakdownSchema,
  TrainingExperienceSchema,
  TrainingFocusSchema,
  WeekSchema,
} from './profile';
import { DailyCheckinSchema, SleepMinutesSchema, StressLevelSchema } from './checkin';
import { FoodSchema, MealItemSchema } from './food';
import {
  PlannedFoodContentSchema,
  PlannedMealItemSchema,
  PlannedWorkoutContentSchema,
  PlannedWorkoutSchema,
} from './plan';
import { WeeklyReviewSchema } from './review';
import {
  ExerciseStatsSchema,
  ProgramSchema,
  ProgramUpsertRequestSchema,
  WorkoutSchema,
} from './training';
import { WeightEntrySchema } from './weight';

/**
 * Professional accounts (spec 022): a dietitian-nutritionist or a personal trainer, checked by hand,
 * whom a client links with a one-time code and a scope. Part (a): the request, the codes, the links
 * and the read-only view of a client. Part (b): the proposals of plans, routines and targets.
 */
export const PRO_LIMITS = {
  /** The link code: 8 characters of an alphabet without look-alikes (no I, L, O, 0, 1; AC3). */
  codeLength: 8,
  codeAlphabet: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
  codeTtlHours: 24,
  /** Wrong codes a professional may enter in an hour before 429 (AC4). */
  wrongCodesPerHour: 10,
  /** A pending link not accepted by then is gone (AC5). */
  pendingLinkDays: 7,
  /** Active and pending links of a professional in the beta (AC7). */
  clientsMax: 15,
  /** `last_viewed_at` is written at most once in this many minutes (AC9). */
  viewRecordMinutes: 60,
  /** The longest range of `GET /pro/clients/{id}/overview` (a month of the week view). */
  overviewDaysMax: 31,
  /** The weight series of the overview ends on `to` and starts this many days before (AC8). */
  weightDays: 91,
  /** Part (b): pending proposals per link, the note, the expiry of routine and targets proposals. */
  pendingProposalsPerLink: 5,
  noteMax: 500,
  proposalExpiryDays: 14,
  /** A plan proposal's meal items and sessions; the planner's day limits apply too (AC11). */
  proposalMealItemsMax: 300,
  proposalWorkoutsMax: 60,
  /** Decided proposals are listed for this many days after they were sent; pending ones always. */
  proposalsListDays: 60,
  /** Sanity bounds of a targets proposal: `core` checks the real ones (AC13). */
  proposalKcalMax: 6000,
  proposalMacroMaxG: 1000,
  fullNameMin: 3,
  fullNameMax: 120,
  registryBodyMax: 120,
  registryNumberMax: 40,
  clientLabelMax: 40,
  reasonMax: 500,
} as const;

/** What a professional is, and what a link lets them see and propose. */
export const ProfessionSchema = z.enum(['nutrition', 'training']);
export type Profession = z.infer<typeof ProfessionSchema>;

export const ProScopeSchema = ProfessionSchema;
export type ProScope = Profession;

/** One or both, each once (`core` sorts them: nutrition, then training). */
export const ProScopesSchema = z
  .array(ProfessionSchema)
  .min(1)
  .max(2)
  .refine((list) => new Set(list).size === list.length, { message: 'duplicate' });

const datetime = z.iso.datetime({ offset: true });

/** Null when not given; never an empty string. */
const optionalText = (max: number) => z.string().trim().min(1).max(max).nullable();

/** `POST /me/professional` (AC1). Spain only in the beta. */
export const ProfessionalRequestSchema = z
  .object({
    professions: ProScopesSchema,
    fullName: z.string().trim().min(PRO_LIMITS.fullNameMin).max(PRO_LIMITS.fullNameMax),
    /** The college or body that registers the profession, when there is one. */
    registryBody: optionalText(PRO_LIMITS.registryBodyMax),
    registryNumber: optionalText(PRO_LIMITS.registryNumberMax),
    country: z.literal('ES'),
  })
  .refine((r) => r.registryNumber === null || r.registryBody !== null, {
    path: ['registryBody'],
    message: 'registry_body_required',
  });
export type ProfessionalRequest = z.infer<typeof ProfessionalRequestSchema>;

/** The professional side of an account, as its owner sees it (AC1, AC2). */
export const ProfessionalProfileSchema = z.object({
  professions: z.array(ProfessionSchema),
  fullName: z.string(),
  registryBody: z.string().nullable(),
  registryNumber: z.string().nullable(),
  country: z.string(),
  status: ProStatusSchema,
  /** Why it was rejected or suspended. */
  statusReason: z.string().nullable(),
  requestedAt: datetime,
  reviewedAt: datetime.nullable(),
});
export type ProfessionalProfile = z.infer<typeof ProfessionalProfileSchema>;

export const ProfessionalResponseSchema = z.object({
  professional: ProfessionalProfileSchema.nullable(),
});
export type ProfessionalResponse = z.infer<typeof ProfessionalResponseSchema>;

// ── Codes and links ───────────────────────────────────────────────────────────────────────────────

/** `POST /me/pro-links/codes` (AC3): shown once, since only its hash is kept. */
export const ProLinkCodeResponseSchema = z.object({
  code: z.string().length(PRO_LIMITS.codeLength),
  expiresAt: datetime,
});
export type ProLinkCodeResponse = z.infer<typeof ProLinkCodeResponseSchema>;

/** `POST /pro/links` (AC4): the code as typed (spaces, dashes and case are forgiven) and a label. */
export const ProLinkRedeemRequestSchema = z.object({
  code: z.string().trim().min(1).max(20),
  clientLabel: z.string().trim().min(1).max(PRO_LIMITS.clientLabelMax),
});
export type ProLinkRedeemRequest = z.infer<typeof ProLinkRedeemRequestSchema>;

export const ProLinkStatusSchema = z.enum(['pending', 'active', 'ended']);
export type ProLinkStatus = z.infer<typeof ProLinkStatusSchema>;

export const ProLinkEndedBySchema = z.enum(['client', 'pro', 'system']);
export type ProLinkEndedBy = z.infer<typeof ProLinkEndedBySchema>;

/**
 * What a professional proposes (part b): a plan of days (meals need nutrition, sessions need
 * training), a routine (training) or the targets (nutrition).
 */
export const ProposalKindSchema = z.enum(['plan', 'routine', 'targets']);
export type ProposalKind = z.infer<typeof ProposalKindSchema>;

export const ProposalStatusSchema = z.enum([
  'pending',
  'accepted',
  'rejected',
  'withdrawn',
  'expired',
]);
export type ProposalStatus = z.infer<typeof ProposalStatusSchema>;

/** The history of a link (AC9, AC18). */
export const ProLinkEventKindSchema = z.enum([
  'requested',
  'accepted',
  'scope_changed',
  'ended',
  'proposal_sent',
  'proposal_accepted',
  'proposal_rejected',
  'proposal_withdrawn',
  'proposal_expired',
]);
export type ProLinkEventKind = z.infer<typeof ProLinkEventKindSchema>;

export const ProLinkEventSchema = z.object({
  kind: ProLinkEventKindSchema,
  at: datetime,
  /** `accepted`, `scope_changed`: the scopes after it. */
  scopes: z.array(ProScopeSchema).nullable(),
  /** `ended`: who ended it. */
  endedBy: ProLinkEndedBySchema.nullable(),
  /** `proposal_*`: what was proposed. */
  proposalKind: ProposalKindSchema.nullable().default(null),
});
export type ProLinkEvent = z.infer<typeof ProLinkEventSchema>;

/** Who asked, as the client sees them before accepting (AC5). */
export const LinkedProfessionalSchema = z.object({
  fullName: z.string(),
  professions: z.array(ProfessionSchema),
  registryBody: z.string().nullable(),
  registryNumber: z.string().nullable(),
  /** Approved by hand and not suspended: "Verificado por Personal Trainer". */
  verified: z.boolean(),
});
export type LinkedProfessional = z.infer<typeof LinkedProfessionalSchema>;

/** A link as the client sees it (AC5, AC6, AC9). Ended links are not listed. */
export const ClientProLinkSchema = z.object({
  id: z.uuid(),
  status: ProLinkStatusSchema.exclude(['ended']),
  /** Empty while pending. */
  scopes: z.array(ProScopeSchema),
  professional: LinkedProfessionalSchema,
  requestedAt: datetime,
  /** A pending link is gone after this. */
  expiresAt: datetime.nullable(),
  acceptedAt: datetime.nullable(),
  lastViewedAt: datetime.nullable(),
  /** Oldest first. */
  history: z.array(ProLinkEventSchema),
});
export type ClientProLink = z.infer<typeof ClientProLinkSchema>;

/** `GET /me/pro-links`. */
export const ClientProLinksResponseSchema = z.object({
  links: z.array(ClientProLinkSchema),
  /** When the live code expires; null without one. The code itself is never shown again. */
  codeExpiresAt: datetime.nullable(),
  /** False for a client under 18 (AC22): no code can be created. */
  canLink: z.boolean(),
});
export type ClientProLinksResponse = z.infer<typeof ClientProLinksResponseSchema>;

/** `POST /me/pro-links/{id}/accept` (AC5): the scopes and the link's own explicit consent. */
export const ProLinkAcceptRequestSchema = z.object({
  scopes: ProScopesSchema,
  /**
   * The checkbox: the version of the text the app showed. Only the current one is accepted: the API
   * answers any other with 409 `consent_outdated`, as `POST /me/consent` does.
   */
  consentVersion: z.string().min(1).max(40),
});
export type ProLinkAcceptRequest = z.infer<typeof ProLinkAcceptRequestSchema>;

/** `PUT /me/pro-links/{id}` (AC6). */
export const ProLinkScopeRequestSchema = z.object({ scopes: ProScopesSchema });
export type ProLinkScopeRequest = z.infer<typeof ProLinkScopeRequestSchema>;

/** `PUT /pro/links/{id}`: the professional's private label. */
export const ProLinkLabelRequestSchema = z.object({
  clientLabel: z.string().trim().min(1).max(PRO_LIMITS.clientLabelMax),
});
export type ProLinkLabelRequest = z.infer<typeof ProLinkLabelRequestSchema>;

export const ProLinkIdParamSchema = z.object({ id: z.uuid() });

/** A client as the professional sees them in "Panel profesional" (AC4, AC8). */
export const ProClientSchema = z.object({
  linkId: z.uuid(),
  /** Null while pending: the client's id is not shown before they accept. */
  clientId: z.uuid().nullable(),
  status: ProLinkStatusSchema.exclude(['ended']),
  clientLabel: z.string(),
  scopes: z.array(ProScopeSchema),
  requestedAt: datetime,
  acceptedAt: datetime.nullable(),
  /** The last day with a food item or a workout within the scopes; null while pending or none. */
  lastLogDate: IsoDateSchema.nullable(),
});
export type ProClient = z.infer<typeof ProClientSchema>;

/** `GET /pro/clients`. */
export const ProClientsResponseSchema = z.object({
  clients: z.array(ProClientSchema),
  clientsMax: z.number().int(),
});
export type ProClientsResponse = z.infer<typeof ProClientsResponseSchema>;

/** `POST /pro/links`. */
export const ProLinkRedeemResponseSchema = z.object({ client: ProClientSchema });
export type ProLinkRedeemResponse = z.infer<typeof ProLinkRedeemResponseSchema>;

// ── The read-only view of a client (AC8, AC10) ────────────────────────────────────────────────────

export const ProClientParamSchema = z.object({ clientId: z.uuid() });
export const ProClientDayParamSchema = z.object({ clientId: z.uuid(), date: IsoDateSchema });

export const ProClientOverviewQuerySchema = z
  .object({ from: IsoDateSchema, to: IsoDateSchema })
  .refine((q) => q.from <= q.to, { path: ['from'], message: 'from_after_to' })
  .refine(
    (q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < PRO_LIMITS.overviewDaysMax,
    { path: ['to'], message: 'range_too_long' },
  );
export type ProClientOverviewQuery = z.infer<typeof ProClientOverviewQuerySchema>;

/** What both scopes read: no name, email or birth date (the age instead). */
export const ProClientBasicsSchema = z.object({
  linkId: z.uuid(),
  clientLabel: z.string(),
  scopes: z.array(ProScopeSchema),
  sex: SexSchema,
  age: z.number().int(),
  /** The client's own day, so a range and "today" match theirs (spec 010 day start). */
  today: IsoDateSchema,
  /** The client sees no numbers (`ed_soft_stop`, AC10): the professional is told. */
  numbersHidden: z.boolean(),
});
export type ProClientBasics = z.infer<typeof ProClientBasicsSchema>;

/**
 * The kcal a targets proposal must keep and the weight its macros are checked against (AC13, D35,
 * D36): `core` checks the protein, the fat and the macros' energy from them.
 */
export const TargetLimitsSchema = z.object({
  kcalMin: z.number().int(),
  kcalMax: z.number().int(),
  /**
   * The lowest kcal accepted targets keep each time they are read (D37): the floor and the largest
   * deficit (none for a profile that gets none), whatever the goal. Under it they are suspended.
   */
  kcalSafeMin: z.number().int(),
  /** The actual weight, or the BMI-25 weight from BMI 30 (as `targets-v4`). */
  referenceWeightKg: z.number(),
});
export type TargetLimits = z.infer<typeof TargetLimitsSchema>;

/** The nutrition scope (the lists of the Assumptions). */
export const ProClientNutritionSchema = z.object({
  heightCm: z.number(),
  goal: GoalSchema,
  targetWeightKg: z.number().nullable(),
  dietaryPrefs: DietaryPrefsSchema.nullable(),
  /** The targets in use (D28); null without numeric targets (a minor, a pregnancy). */
  targets: StoredTargetsSchema.nullable(),
  /** How the computed targets come out (spec 002 AC15); null when the profile no longer gives them. */
  breakdown: TargetsBreakdownSchema.nullable(),
  /** Null when no targets can be proposed (AC13: `ed_soft_stop`, a pregnancy, no numeric targets). */
  targetLimits: TargetLimitsSchema.nullable(),
  /** The client's targets from a nutritionist, this one or an earlier one. */
  targetOverride: z
    .object({
      setAt: datetime,
      byYou: z.boolean(),
      suspended: z.boolean(),
    })
    .nullable(),
  /** The last `weightDays` days up to `to`, oldest first. */
  weights: z.array(WeightEntrySchema),
  mealItems: z.array(MealItemSchema),
  plannedMeals: z.array(PlannedMealItemSchema),
  /** The client's own foods and recipes, in Spanish. */
  customFoods: z.array(FoodSchema),
  /** The latest weekly review, as the client's review screen shows it. */
  review: WeeklyReviewSchema.nullable(),
  /** Only the sleep and the stress of the check-ins. */
  checkins: z.array(
    z.object({
      localDate: IsoDateSchema,
      sleepMinutes: SleepMinutesSchema.nullable(),
      stress: StressLevelSchema.nullable(),
    }),
  ),
});
export type ProClientNutrition = z.infer<typeof ProClientNutritionSchema>;

/** The training scope. */
export const ProClientTrainingSchema = z.object({
  trainingFocus: TrainingFocusSchema.nullable(),
  trainingExperience: TrainingExperienceSchema.nullable(),
  equipmentAccess: EquipmentAccessSchema.nullable(),
  injuries: z.string().nullable(),
  /** "Mi semana": the work and the activities with their days. */
  week: WeekSchema,
  plannedActivities: z.array(PlannedActivitySchema),
  program: ProgramSchema.nullable(),
  workouts: z.array(WorkoutSchema),
  plannedWorkouts: z.array(PlannedWorkoutSchema),
  /** The personal bests of every exercise done. */
  records: z.array(ExerciseStatsSchema),
  /** Whole check-ins, for the day readiness. */
  checkins: z.array(DailyCheckinSchema),
});
export type ProClientTraining = z.infer<typeof ProClientTrainingSchema>;

/**
 * `GET /pro/clients/{clientId}/overview?from&to` (AC8): the range's days within the scopes. A scope
 * the link does not hold is null, and its data is never read.
 */
export const ProClientOverviewSchema = z.object({
  client: ProClientBasicsSchema,
  from: IsoDateSchema,
  to: IsoDateSchema,
  nutrition: ProClientNutritionSchema.nullable(),
  training: ProClientTrainingSchema.nullable(),
});
export type ProClientOverview = z.infer<typeof ProClientOverviewSchema>;

// ── Proposals (part b: AC11–AC18) ─────────────────────────────────────────────────────────────────

const grams = z.number().int().min(0).max(PRO_LIMITS.proposalMacroMaxG);

/** Kcal and macros a nutritionist proposes (AC13); `core` checks them against the client. */
export const ProposedTargetsSchema = z.object({
  kcal: z.number().int().min(1).max(PRO_LIMITS.proposalKcalMax),
  proteinG: grams,
  carbsG: grams,
  fatG: grams,
});
export type ProposedTargets = z.infer<typeof ProposedTargetsSchema>;

/**
 * The client's routine the professional's copy started from (its id and time of write), so accepting
 * knows whether it changed since (AC16); null when the client had none.
 */
export const RoutineBaseSchema = z.object({ programId: z.uuid(), recordedAt: datetime }).nullable();
export type RoutineBase = z.infer<typeof RoutineBaseSchema>;

/** `POST /pro/clients/{clientId}/proposals`: what is proposed, as the editors build it. */
export const ProposalPayloadSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('plan'),
    mealItems: z.array(PlannedFoodContentSchema).max(PRO_LIMITS.proposalMealItemsMax),
    workouts: z.array(PlannedWorkoutContentSchema).max(PRO_LIMITS.proposalWorkoutsMax),
  }),
  z.object({
    kind: z.literal('routine'),
    /** "Mi rutina"'s write without its time of write; names are snapshots in the client's language. */
    program: ProgramUpsertRequestSchema.omit({ recordedAt: true, locale: true }),
    base: RoutineBaseSchema,
  }),
  z.object({ kind: z.literal('targets'), targets: ProposedTargetsSchema }),
]);
export type ProposalPayload = z.infer<typeof ProposalPayloadSchema>;

export const ProposalRequestSchema = z
  .object({
    payload: ProposalPayloadSchema,
    /** The only text between them (Out of scope: no chat). */
    note: optionalText(PRO_LIMITS.noteMax),
  })
  .refine(
    ({ payload }) =>
      payload.kind !== 'plan' || payload.mealItems.length + payload.workouts.length > 0,
    { path: ['payload'], message: 'empty_plan' },
  );
export type ProposalRequest = z.infer<typeof ProposalRequestSchema>;

/**
 * What a proposal holds once stored: the plan as planned rows (ids and snapshots from when it was
 * sent; accepting reuses the ids), the routine with its exercises' names, or the targets.
 */
export const ProposalContentSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('plan'),
    mealItems: z.array(PlannedMealItemSchema),
    workouts: z.array(PlannedWorkoutSchema),
  }),
  z.object({
    kind: z.literal('routine'),
    program: ProgramSchema.omit({ id: true, recordedAt: true }),
    base: RoutineBaseSchema,
  }),
  z.object({ kind: z.literal('targets'), targets: ProposedTargetsSchema }),
]);
export type ProposalContent = z.infer<typeof ProposalContentSchema>;

const proposalFields = {
  id: z.uuid(),
  /** Null once the professional's account is gone (AC20). */
  linkId: z.uuid().nullable(),
  status: ProposalStatusSchema,
  note: z.string().nullable(),
  content: ProposalContentSchema,
  sentAt: datetime,
  /** A routine or targets proposal expires 14 days after it was sent; a plan, with its days (D34). */
  expiresAt: datetime.nullable(),
  decidedAt: datetime.nullable(),
  /** The client's reason for "Rechazar", when they gave one (AC18). */
  reason: z.string().nullable(),
};

/** A proposal as the professional who sent it sees it (AC18). */
export const ProProposalSchema = z.object(proposalFields);
export type ProProposal = z.infer<typeof ProProposalSchema>;

/** A proposal as the client sees it (AC14), with who sent it. */
export const ClientProposalSchema = z.object({
  ...proposalFields,
  /** Null once the professional's account is gone (AC20). */
  professional: LinkedProfessionalSchema.pick({ fullName: true, professions: true }).nullable(),
});
export type ClientProposal = z.infer<typeof ClientProposalSchema>;

/** `GET /pro/clients/{clientId}/proposals`: newest first, pending ones and the recent decisions. */
export const ProProposalsResponseSchema = z.object({
  proposals: z.array(ProProposalSchema),
  pendingMax: z.number().int(),
});
export type ProProposalsResponse = z.infer<typeof ProProposalsResponseSchema>;

export const ProProposalResponseSchema = z.object({ proposal: ProProposalSchema });
export type ProProposalResponse = z.infer<typeof ProProposalResponseSchema>;

/** `GET /me/proposals`: newest first, pending ones and the recent decisions ("Propuesto por"). */
export const ClientProposalsResponseSchema = z.object({
  proposals: z.array(ClientProposalSchema),
});
export type ClientProposalsResponse = z.infer<typeof ClientProposalsResponseSchema>;

export const ClientProposalResponseSchema = z.object({ proposal: ClientProposalSchema });
export type ClientProposalResponse = z.infer<typeof ClientProposalResponseSchema>;

export const ProposalIdParamSchema = z.object({ id: z.uuid() });

/** `POST /me/proposals/{id}/accept` (AC15–AC17). */
export const ProposalAcceptRequestSchema = z.object({
  /** A plan whose days already hold planned items: replace what it covers (D27), or add to them. */
  replacePlanned: z.boolean().default(false),
});
export type ProposalAcceptRequest = z.input<typeof ProposalAcceptRequestSchema>;

/** `POST /me/proposals/{id}/reject` (AC18): the reason the professional sees, if any. */
export const ProposalRejectRequestSchema = z.object({
  reason: optionalText(PRO_LIMITS.reasonMax),
});
export type ProposalRejectRequest = z.infer<typeof ProposalRejectRequestSchema>;

// ── Export (AC19) ─────────────────────────────────────────────────────────────────────────────────

/** A link where the user is the client, ended ones included. */
export const ExportedClientProLinkSchema = z.object({
  id: z.uuid(),
  status: ProLinkStatusSchema,
  scopes: z.array(ProScopeSchema),
  professional: LinkedProfessionalSchema.omit({ verified: true }),
  requestedAt: datetime,
  acceptedAt: datetime.nullable(),
  /** The consent text the client accepted the link with. */
  consentVersion: z.string().nullable(),
  lastViewedAt: datetime.nullable(),
  endedAt: datetime.nullable(),
  endedBy: ProLinkEndedBySchema.nullable(),
  history: z.array(ProLinkEventSchema),
});
export type ExportedClientProLink = z.infer<typeof ExportedClientProLinkSchema>;

/** A link where the user is the professional: no client health data, only the link itself. */
export const ExportedProClientSchema = z.object({
  id: z.uuid(),
  status: ProLinkStatusSchema,
  clientLabel: z.string(),
  scopes: z.array(ProScopeSchema),
  requestedAt: datetime,
  acceptedAt: datetime.nullable(),
  endedAt: datetime.nullable(),
  endedBy: ProLinkEndedBySchema.nullable(),
});
export type ExportedProClient = z.infer<typeof ExportedProClientSchema>;

/** Both sides of the user's professional data in "Descargar mis datos". */
export const ProfessionalExportSchema = z.object({
  /** The user's own professional side, if they asked for one. */
  profile: ProfessionalProfileSchema.nullable(),
  /** The live code's expiry (its hash is not exported: it is not personal data of use). */
  linkCodeExpiresAt: datetime.nullable(),
  /** As a client, oldest first. */
  links: z.array(ExportedClientProLinkSchema),
  /** As a professional, oldest first. */
  clients: z.array(ExportedProClientSchema),
  /** As a client: every proposal received, with its content and decision, oldest first (AC19). */
  proposals: z.array(ClientProposalSchema),
  /** As a professional: every proposal sent, oldest first; `linkId` matches `clients` (AC19). */
  sentProposals: z.array(ProProposalSchema),
  /** As a client: the nutritionist's targets, if any (AC19). */
  targetOverride: TargetOverrideSchema.nullable(),
});
export type ProfessionalExport = z.infer<typeof ProfessionalExportSchema>;

/** `GET /pro/clients/{clientId}/day/{date}`: one day's detail, the same parts as the overview. */
export const ProClientDaySchema = z.object({
  client: ProClientBasicsSchema,
  date: IsoDateSchema,
  nutrition: ProClientNutritionSchema.pick({
    targets: true,
    mealItems: true,
    plannedMeals: true,
    checkins: true,
  }).nullable(),
  training: ProClientTrainingSchema.pick({
    workouts: true,
    plannedWorkouts: true,
    checkins: true,
  }).nullable(),
});
export type ProClientDay = z.infer<typeof ProClientDaySchema>;
