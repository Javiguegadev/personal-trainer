import {
  PRO_LIMITS,
  PLAN_LIMITS,
  type ApiErrorCode,
  type ClientProposal,
  type ClientProposalResponse,
  type ClientProposalsResponse,
  type PlannedMealItem,
  type PlannedWorkout,
  type Profile,
  type ProProposal,
  type ProProposalResponse,
  type ProProposalsResponse,
  type ProposalAcceptRequest,
  type ProposalContent,
  type ProposalRequest,
  type ProScope,
} from '@pt/contracts';
import {
  addDays,
  checkPlanProposal,
  checkTargetOverride,
  clientToday,
  planProposalChanges,
  planProposalDays,
  plannedWorkoutFromUpsert,
  programFromRequest,
  proposalDecision,
  proposalExpiresAt,
  proposalScopes,
  routineProposalStale,
  targetLimits,
} from '@pt/core';
import { randomUUID } from 'node:crypto';
import type {
  ClientProposalRecord,
  Deps,
  ProposalAcceptRefusal,
  ProposalApplication,
  StoredProLink,
  StoredProposal,
} from '../deps';
import { resolveFoods, type Catalog } from './foods';
import { linkPlannedWorkouts, overDayLimit, plannedMealRows } from './plan';
import { loggableExercises } from './training';

/**
 * A professional's proposals (spec 022 part b): sent within the link's scopes and checked by `core`
 * (AC11–AC13), read by both sides (AC14, AC18), accepted through the planner's, the routine's and the
 * override's writes (AC15–AC17), rejected or withdrawn (AC18). Expiries are written when read (D3).
 */

export interface ProposalFailure {
  status: 400 | 404 | 409;
  code: ApiErrorCode;
  fields?: Record<string, string>;
}

type Result<T> = T | { failure: ProposalFailure };

const failure = (
  status: ProposalFailure['status'],
  code: ApiErrorCode,
  fields?: Record<string, string>,
): { failure: ProposalFailure } => ({ failure: { status, code, fields } });

const NOT_FOUND = failure(404, 'not_found');
const DAY_MS = 24 * 3_600_000;

/** The proposals listed: sent in the last 60 days, and every pending one. */
const listedSince = (now: Date) => new Date(now.getTime() - PRO_LIMITS.proposalsListDays * DAY_MS);

function toProProposal(p: StoredProposal): ProProposal {
  return {
    id: p.id,
    linkId: p.linkId,
    status: p.status,
    note: p.note,
    content: p.content,
    sentAt: p.sentAt,
    expiresAt: p.expiresAt,
    decidedAt: p.decidedAt,
    reason: p.reason,
  };
}

function toClientProposal({ proposal, professional }: ClientProposalRecord): ClientProposal {
  return {
    ...toProProposal(proposal),
    professional: professional && {
      fullName: professional.fullName,
      professions: professional.professions,
    },
  };
}

/**
 * A pending proposal of a professional no longer approved is hidden from the client and cannot be
 * decided (D39), as a pending link (D15); a decided one stays in their history.
 */
const visibleToClient = ({ proposal, professional }: ClientProposalRecord) =>
  proposal.status !== 'pending' || professional?.status === 'approved';

/** The weight log of the last 7 days: the low-BMI recovery rule reads it (spec 003 AC12). */
async function limitsOf(deps: Deps, clientId: string, profile: Profile, today: string) {
  const context = await deps.store.getSafetyContext(clientId, addDays(today, -6));
  return targetLimits(profile, today, context.weights);
}

// ── The professional's side (AC11–AC13, AC18, AC21) ────────────────────────────────────────────

interface ProClientContext {
  link: StoredProLink;
  profile: Profile;
  today: string;
}

/** The active link of this professional and client and the client's profile; null: 404 (AC21). */
async function proClient(
  deps: Deps,
  proId: string,
  clientId: string,
): Promise<ProClientContext | null> {
  const link = await deps.store.getActiveProLink(proId, clientId);
  if (!link) return null;
  const { profile } = await deps.store.getMe(clientId);
  if (!profile) return null;
  return { link, profile, today: clientToday(deps.now(), profile.week.dayStartMinute) };
}

/** `GET /pro/clients/{clientId}/proposals` (AC18): newest first, with their decisions. */
export async function listProProposals(
  deps: Deps,
  proId: string,
  clientId: string,
): Promise<ProProposalsResponse | null> {
  const context = await proClient(deps, proId, clientId);
  if (!context) return null;
  const now = deps.now();
  await deps.store.expireProposals(clientId, context.today, now);
  const proposals = await deps.store.listProProposals(proId, clientId, listedSince(now));
  return {
    proposals: proposals.map(toProProposal),
    pendingMax: PRO_LIMITS.pendingProposalsPerLink,
  };
}

/** A plan's rows as stored: new ids, the client's own foods and routine, their language (AC11). */
async function planContent(
  deps: Deps,
  catalog: Catalog,
  { link, profile, today }: ProClientContext,
  payload: Extract<ProposalRequest['payload'], { kind: 'plan' }>,
): Promise<Result<Extract<ProposalContent, { kind: 'plan' }>>> {
  const invalid = checkPlanProposal(payload, today);
  if (invalid) return failure(400, 'validation_error', invalid);
  const recordedAt = deps.now().toISOString();
  const meals = await plannedMealRows(
    deps,
    catalog,
    link.clientId,
    payload.mealItems.map((item) => ({ kind: 'food', ...item, id: randomUUID(), recordedAt })),
    profile.locale,
    (i) => `payload.mealItems.${i}`,
  );
  if (!meals.ok) return { failure: meals.failure };
  const sessions = await linkPlannedWorkouts(
    deps,
    link.clientId,
    payload.workouts.map((w) => plannedWorkoutFromUpsert({ ...w, id: randomUUID(), recordedAt })),
    (i) => `payload.workouts.${i}`,
  );
  if (!sessions.ok) return { failure: sessions.failure };
  return { kind: 'plan', mealItems: meals.value, workouts: sessions.value };
}

/** A routine checked by spec 010's rules against the client's exercises, in their language (AC12). */
async function routineContent(
  deps: Deps,
  { link, profile }: ProClientContext,
  payload: Extract<ProposalRequest['payload'], { kind: 'routine' }>,
): Promise<Result<Extract<ProposalContent, { kind: 'routine' }>>> {
  // A copy of a routine the client has changed since is refused at once (D40), as accepting it would.
  const current = await deps.store.getProgram(link.clientId);
  if (routineProposalStale(payload.base, current)) return failure(409, 'stale');
  const ids = payload.program.sessions.flatMap((s) => s.exercises.map((e) => e.exerciseId));
  const program = programFromRequest(
    payload.base?.programId ?? randomUUID(),
    { ...payload.program, recordedAt: deps.now().toISOString(), locale: profile.locale },
    await loggableExercises(deps.store, link.clientId, ids),
  );
  if ('error' in program) {
    if (program.error === 'exercise_not_found') {
      return failure(404, 'not_found', { 'payload.program.exerciseId': 'not_found' });
    }
    return failure(400, 'validation_error', {
      [`payload.program.sessions.${program.sessionIndex}.exercises.${program.exerciseIndex}`]:
        'target_mismatch',
    });
  }
  const { name, origin, templateKey, sessions } = program;
  return { kind: 'routine', program: { name, origin, templateKey, sessions }, base: payload.base };
}

/** `POST /pro/clients/{clientId}/proposals` (AC11–AC13, AC18 limit, AC21). */
export async function createProposal(
  deps: Deps,
  catalog: Catalog,
  proId: string,
  clientId: string,
  request: ProposalRequest,
): Promise<Result<ProProposalResponse>> {
  const context = await proClient(deps, proId, clientId);
  if (!context) return NOT_FOUND;
  const { payload } = request;
  const scopes: ProScope[] = proposalScopes(payload);
  // A scope the link does not hold is no client for this professional (AC21).
  if (!scopes.every((s) => context.link.scopes.includes(s))) return NOT_FOUND;

  let content: Result<ProposalContent>;
  if (payload.kind === 'plan') {
    content = await planContent(deps, catalog, context, payload);
  } else if (payload.kind === 'routine') {
    content = await routineContent(deps, context, payload);
  } else {
    const limits = await limitsOf(deps, clientId, context.profile, context.today);
    if (!limits) return failure(400, 'targets_not_allowed');
    const errors = checkTargetOverride(payload.targets, limits);
    const fields = Object.fromEntries(
      Object.entries(errors).map(([field, reason]) => [`payload.targets.${field}`, reason]),
    );
    if (Object.keys(fields).length > 0) return failure(400, 'validation_error', fields);
    content = { kind: 'targets', targets: payload.targets };
  }
  if ('failure' in content) return content;

  const now = deps.now();
  const days = content.kind === 'plan' ? planProposalDays(content) : [];
  const stored = await deps.store.createProposal(
    {
      linkId: context.link.id,
      proId,
      clientId,
      scopes,
      content,
      note: request.note,
      firstDate: days[0] ?? null,
      lastDate: days.at(-1) ?? null,
      expiresAt: proposalExpiresAt(content.kind, now),
      today: context.today,
    },
    now,
  );
  if (stored === 'not_found') return NOT_FOUND;
  if (stored === 'proposals_limit') return failure(409, 'proposals_limit');
  return { proposal: toProProposal(stored) };
}

/** `DELETE /pro/proposals/{id}` (AC18): a pending proposal withdrawn while the link is active. */
export async function withdrawProposal(
  deps: Deps,
  proId: string,
  id: string,
): Promise<Result<ProProposalResponse>> {
  const sent = await deps.store.getProProposal(proId, id);
  if (!sent) return NOT_FOUND;
  const context = await proClient(deps, proId, sent.clientId);
  if (!context) return NOT_FOUND;
  const now = deps.now();
  await deps.store.expireProposals(sent.clientId, context.today, now);
  const closed = await deps.store.closeProposal('pro', proId, id, null, now);
  if (closed === 'not_found') return NOT_FOUND;
  if (closed === 'proposal_decided') return failure(409, 'proposal_decided');
  return { proposal: toProProposal(closed) };
}

// ── The client's side (AC14–AC18) ────────────────────────────────────────────────────────────────

/** The client's today, with their proposals' expiries written (D3, D34); null without a profile. */
async function clientSide(deps: Deps, clientId: string) {
  const { profile } = await deps.store.getMe(clientId);
  if (!profile) return null;
  const now = deps.now();
  const today = clientToday(now, profile.week.dayStartMinute);
  await deps.store.expireProposals(clientId, today, now);
  return { profile, today, now };
}

/** `GET /me/proposals` (AC14): newest first, pending ones and the recent decisions. */
export async function listClientProposals(
  deps: Deps,
  clientId: string,
): Promise<ClientProposalsResponse> {
  const side = await clientSide(deps, clientId);
  if (!side) return { proposals: [] };
  const records = await deps.store.listClientProposals(clientId, listedSince(side.now));
  return { proposals: records.filter(visibleToClient).map(toClientProposal) };
}

/** One of the client's proposals they can decide now, or why not. */
async function decidable(deps: Deps, clientId: string, id: string) {
  const side = await clientSide(deps, clientId);
  if (!side) return NOT_FOUND;
  const record = await deps.store.getClientProposal(clientId, id);
  if (!record || !visibleToClient(record)) return NOT_FOUND;
  const { content, status, lastDate, expiresAt } = record.proposal;
  const refused = proposalDecision(
    { kind: content.kind, status, lastDate, expiresAt },
    side.today,
    side.now,
  );
  if (refused) return failure(409, refused);
  return { ...side, record };
}

/** `POST /me/proposals/{id}/reject` (AC18): with the reason the professional sees, if any. */
export async function rejectProposal(
  deps: Deps,
  clientId: string,
  id: string,
  reason: string | null,
): Promise<Result<ClientProposalResponse>> {
  const open = await decidable(deps, clientId, id);
  if ('failure' in open) return open;
  const closed = await deps.store.closeProposal('client', clientId, id, reason, open.now);
  if (closed === 'not_found') return NOT_FOUND;
  if (closed === 'proposal_decided') return failure(409, 'proposal_decided');
  return { proposal: toClientProposal({ ...open.record, proposal: closed }) };
}

/**
 * A plan's rows checked again when accepted (AC15): a food gone since keeps its snapshot without the
 * link, as a deleted food in the planner; a routine session gone since leaves a free gym session.
 */
async function livePlanRows(
  deps: Deps,
  catalog: Catalog,
  clientId: string,
  rows: { mealItems: PlannedMealItem[]; workouts: PlannedWorkout[] },
): Promise<Result<{ mealItems: PlannedMealItem[]; workouts: PlannedWorkout[] }>> {
  const ids = rows.mealItems.flatMap((r) => (r.foodId ? [r.foodId] : []));
  const foods = await resolveFoods(deps.store, catalog, clientId, ids);
  const mealItems = rows.mealItems.map((row) => {
    const food = row.foodId ? foods.get(row.foodId) : undefined;
    if (!food) return { ...row, foodId: null, servingId: null };
    const serving = food.servings.some((s) => s.id === row.servingId);
    return serving ? row : { ...row, servingId: null };
  });
  const workouts = await linkPlannedWorkouts(deps, clientId, rows.workouts, (i) => `workouts.${i}`);
  if (!workouts.ok) return { failure: workouts.failure };
  return { mealItems, workouts: workouts.value };
}

/** What accepting a plan writes (AC15, D27, D34), or why the day limits refuse it. */
async function planApplication(
  deps: Deps,
  catalog: Catalog,
  clientId: string,
  proposal: StoredProposal,
  content: Extract<ProposalContent, { kind: 'plan' }>,
  today: string,
  replace: boolean,
): Promise<Result<ProposalApplication>> {
  const live = await livePlanRows(deps, catalog, clientId, content);
  if ('failure' in live) return live;
  const days = planProposalDays(live).filter((day) => day >= today);
  const plan = await deps.store.listPlan(clientId, days[0]!, days.at(-1)!);
  const { changes } = planProposalChanges({
    proposalId: proposal.id,
    content: { kind: 'plan', ...live },
    plan,
    today,
    replace,
    recordedAt: deps.now().toISOString(),
  });
  // "Añadir" keeps what was planned: the planner's day limits still hold (spec 013).
  const { mealItems: meals, workouts: planned } = changes;
  const items = overDayLimit(
    plan.mealItems,
    { rows: meals.upserts, deletes: meals.deletes },
    PLAN_LIMITS.itemsPerDayMax,
  );
  if (items >= 0) return failure(400, 'validation_error', { replacePlanned: 'too_many_items' });
  const sessions = overDayLimit(
    plan.workouts,
    { rows: planned.upserts, deletes: planned.deletes },
    PLAN_LIMITS.sessionsPerDayMax,
  );
  if (sessions >= 0) {
    return failure(400, 'validation_error', { replacePlanned: 'too_many_sessions' });
  }
  return { kind: 'plan', changes };
}

/** What accepting a routine writes (AC16): checked again against the client's exercises. */
async function routineApplication(
  deps: Deps,
  clientId: string,
  profile: Profile,
  content: Extract<ProposalContent, { kind: 'routine' }>,
): Promise<Result<ProposalApplication>> {
  const { program, base } = content;
  const request = {
    name: program.name,
    origin: program.origin,
    templateKey: program.templateKey,
    sessions: program.sessions.map((s) => ({
      id: s.id,
      name: s.name,
      exercises: s.exercises.map((e) => ({
        exerciseId: e.exerciseId ?? '',
        sets: e.sets,
        repsMin: e.repsMin,
        repsMax: e.repsMax,
        durationS: e.durationS,
        restS: e.restS,
      })),
    })),
    recordedAt: deps.now().toISOString(),
    locale: profile.locale,
  };
  const ids = request.sessions.flatMap((s) => s.exercises.map((e) => e.exerciseId));
  const checked = programFromRequest(
    base?.programId ?? randomUUID(),
    request,
    await loggableExercises(deps.store, clientId, ids),
  );
  // An exercise gone since (the client deleted their own one): the routine changed under it.
  if ('error' in checked) return failure(409, 'stale');
  return { kind: 'routine', program: checked, base };
}

/** `POST /me/proposals/{id}/accept` (AC15–AC17). */
export async function acceptProposal(
  deps: Deps,
  catalog: Catalog,
  clientId: string,
  id: string,
  body: ProposalAcceptRequest,
): Promise<Result<ClientProposalResponse>> {
  const open = await decidable(deps, clientId, id);
  if ('failure' in open) return open;
  const { record, profile, today, now } = open;
  const { content } = record.proposal;

  let application: Result<ProposalApplication>;
  if (content.kind === 'plan') {
    const replace = body.replacePlanned ?? false;
    application = await planApplication(
      deps,
      catalog,
      clientId,
      record.proposal,
      content,
      today,
      replace,
    );
  } else if (content.kind === 'routine') {
    application = await routineApplication(deps, clientId, profile, content);
  } else {
    // Checked again against the client as they are now (AC17): out of the limits, it no longer fits.
    const limits = await limitsOf(deps, clientId, profile, today);
    const fits = limits && Object.keys(checkTargetOverride(content.targets, limits)).length === 0;
    application = fits ? { kind: 'targets', targets: content.targets } : failure(409, 'stale');
  }
  if ('failure' in application) return application;

  const accepted = await deps.store.acceptProposal(clientId, id, application, now);
  if (typeof accepted === 'string') return refusal(accepted);
  return { proposal: toClientProposal({ ...record, proposal: accepted }) };
}

function refusal(refused: ProposalAcceptRefusal): { failure: ProposalFailure } {
  switch (refused) {
    case 'not_found':
      return NOT_FOUND;
    case 'proposal_decided':
      return failure(409, 'proposal_decided');
    case 'stale':
      return failure(409, 'stale');
    case 'id_taken':
      return failure(409, 'id_taken', { id: 'taken' });
    case 'program_exists':
      return failure(409, 'program_exists');
  }
}

/** For the export (AC19): the views of both sides. */
export { toClientProposal, toProProposal };
