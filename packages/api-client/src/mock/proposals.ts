/**
 * The mock's proposals (spec 022 part b), with the API's rules (`apps/api/src/services/proposals.ts`,
 * `apps/api/src/store/pro-store.ts`) and the same `@pt/core` functions. A proposal lives on the
 * client's record; the professional's side reads every record.
 */
import {
  PRO_LIMITS,
  ProClientParamSchema,
  ProposalAcceptRequestSchema,
  ProposalIdParamSchema,
  ProposalRejectRequestSchema,
  ProposalRequestSchema,
  type ApiErrorCode,
  type ClientProposal,
  type Food,
  type Locale,
  type PlannedMealItem,
  type PlannedWorkout,
  type PlanResponse,
  type Profile,
  type Program,
  type ProposalContent,
  type ProposalRequest,
  type ProProposal,
  type TargetLimits,
} from '@pt/contracts';
import {
  checkPlanProposal,
  checkTargetOverride,
  clientToday,
  pendingProposalsLeft,
  planProposalChanges,
  planProposalDays,
  plannedMealItemFromUpsert,
  plannedWorkoutFromUpsert,
  programFromRequest,
  proposalDecision,
  proposalExpiresAt,
  proposalScopes,
  routineProposalStale,
  type LoggableExercise,
  type PlanChanges,
} from '@pt/core';
import type { z } from 'zod';
import type { ApiClient, ApiError } from '../client';
import type { MockUser } from './identity';
import { event, type MockProLink, type MockProposal, type MockProRecord } from './professional';

type ProposalMethods = Pick<
  ApiClient,
  | 'proProposals'
  | 'sendProposal'
  | 'withdrawProposal'
  | 'proposals'
  | 'acceptProposal'
  | 'rejectProposal'
>;

type Owner = 'own' | 'other' | 'missing';

/** What the proposals read and write of a client, through the mock's own readers and writers. */
export interface MockProposalClient<R> {
  profile(record: R): Profile | null;
  /** The client's limits today; null when no targets can be proposed (AC13). */
  targetLimits(record: R): TargetLimits | null;
  /** The client's food of this id (the catalog or their own), or null when gone. */
  food(record: R, id: string, locale: Locale): Food | null;
  /** Who owns a routine session or a workout of this id (the planner's links, spec 013). */
  sessionOwner(clientId: string, sessionId: string): Owner;
  workoutOwner(clientId: string, workoutId: string): Owner;
  plan(record: R, from: string, to: string): PlanResponse;
  program(record: R): Program | null;
  loggable(record: R): Map<string, LoggableExercise>;
  /** The planner's write of both tables after its day limits (spec 013), or the limit reached. */
  writePlan(
    clientId: string,
    record: R,
    changes: PlanChanges,
  ): 'too_many_items' | 'too_many_sessions' | null;
  /** "Mi rutina"'s write (spec 010): the routine of this id written or replaced. */
  writeProgram(record: R, program: Program): void;
}

export interface MockProposalContext<R extends MockProRecord> {
  db: Record<string, R>;
  now: () => Date;
  persist: () => void;
  fail: (code: ApiErrorCode, fields?: Record<string, string>) => ApiError;
  parse: <S extends z.ZodType>(schema: S, body: unknown) => z.infer<S>;
  /** A signed-in user with the current consent. */
  session: () => Promise<{ user: MockUser; record: R }>;
  /** An approved professional, else the 403 of `proAccess` (AC21). */
  proSession: () => Promise<{ user: MockUser; record: R }>;
  toProProposal: (p: MockProposal) => ProProposal;
  toClientProposal: (p: MockProposal) => ClientProposal;
  client: MockProposalClient<R>;
}

const DAY_MS = 24 * 3_600_000;

const newestFirst = (list: MockProposal[]) =>
  [...list].sort((a, b) => b.sentAt.localeCompare(a.sentAt));

export function createMockProposals<R extends MockProRecord>(ctx: MockProposalContext<R>) {
  const { db, now, persist, fail, parse, client } = ctx;

  /** The proposals listed: sent in the last 60 days, and every pending one. */
  const listed = (p: MockProposal) =>
    p.status === 'pending' ||
    Date.parse(p.sentAt) >= now().getTime() - PRO_LIMITS.proposalsListDays * DAY_MS;

  const todayOf = (profile: Profile) => clientToday(now(), profile.week.dayStartMinute);

  const linkOf = (record: R, p: MockProposal) => record.proLinks.find((l) => l.id === p.linkId);

  /** Pending proposals past their days (a plan, D34) or their time are expired, with their event. */
  function expire(record: R, today: string) {
    const at = now();
    let changed = false;
    for (const p of record.proposals) {
      if (p.status !== 'pending') continue;
      const past =
        p.content.kind === 'plan'
          ? p.lastDate !== null && p.lastDate < today
          : p.expiresAt !== null && Date.parse(p.expiresAt) <= at.getTime();
      if (!past) continue;
      p.status = 'expired';
      p.decidedAt = p.expiresAt ?? at.toISOString();
      linkOf(record, p)?.history.push(
        event('proposal_expired', at.toISOString(), { proposalKind: p.content.kind }),
      );
      changed = true;
    }
    if (changed) persist();
  }

  /** A decision of either side, with its event in the link's history (AC18). */
  function decide(
    record: R,
    p: MockProposal,
    status: MockProposal['status'],
    reason: string | null,
  ) {
    const at = now().toISOString();
    p.status = status;
    p.decidedAt = at;
    p.reason = reason;
    const kind =
      status === 'accepted'
        ? 'proposal_accepted'
        : status === 'rejected'
          ? 'proposal_rejected'
          : 'proposal_withdrawn';
    linkOf(record, p)?.history.push(event(kind, at, { proposalKind: p.content.kind }));
  }

  // ── The professional's side (AC11–AC13, AC18, AC21) ─────────────────────────────────────────

  interface ProClientContext {
    record: R;
    clientId: string;
    link: MockProLink;
    profile: Profile;
    today: string;
  }

  /** The active link of this professional and client; anything else is 404 (AC21). */
  function proClient(proId: string, clientId: string): ProClientContext {
    const record = db[clientId];
    const link = record?.proLinks.find((l) => l.proId === proId && l.status === 'active');
    const profile = record ? client.profile(record) : null;
    if (!record || !link || !profile) throw fail('not_found');
    return { record, clientId, link, profile, today: todayOf(profile) };
  }

  /** A planned session linked as the planner links it: someone else's is 404, a gone one is free. */
  function linkWorkout(clientId: string, row: PlannedWorkout, field: string): PlannedWorkout {
    let linked = row;
    if (linked.programSessionId !== null) {
      const owner = client.sessionOwner(clientId, linked.programSessionId);
      if (owner === 'other')
        throw fail('not_found', { [`${field}.programSessionId`]: 'not_found' });
      if (owner === 'missing') linked = { ...linked, programSessionId: null };
    }
    if (linked.repeatWorkoutId !== null) {
      const owner = client.workoutOwner(clientId, linked.repeatWorkoutId);
      if (owner === 'other') throw fail('not_found', { [`${field}.repeatWorkoutId`]: 'not_found' });
      if (owner === 'missing') linked = { ...linked, repeatWorkoutId: null };
    }
    return linked;
  }

  /** A plan's rows as stored: new ids, the client's own foods and routine, their language (AC11). */
  function planContent(
    { record, clientId, profile, today }: ProClientContext,
    payload: Extract<ProposalRequest['payload'], { kind: 'plan' }>,
  ): ProposalContent {
    const invalid = checkPlanProposal(payload, today);
    if (invalid) throw fail('validation_error', invalid);
    const recordedAt = now().toISOString();
    const mealItems = payload.mealItems.map((item, i): PlannedMealItem => {
      const upsert = { kind: 'food' as const, ...item, id: crypto.randomUUID(), recordedAt };
      const row = plannedMealItemFromUpsert(
        upsert,
        client.food(record, item.foodId, profile.locale),
      );
      if (!('error' in row)) return row;
      const field = `payload.mealItems.${i}`;
      if (row.error === 'food_not_found')
        throw fail('not_found', { [`${field}.foodId`]: 'not_found' });
      throw row.error === 'portion_too_large'
        ? fail('validation_error', { [`${field}.portion.servings`]: 'too_big' })
        : fail('validation_error', { [`${field}.portion.servingId`]: 'not_found' });
    });
    const workouts = payload.workouts.map((w, i) =>
      linkWorkout(
        clientId,
        plannedWorkoutFromUpsert({ ...w, id: crypto.randomUUID(), recordedAt }),
        `payload.workouts.${i}`,
      ),
    );
    return { kind: 'plan', mealItems, workouts };
  }

  /** A routine checked by spec 010's rules against the client's exercises, in their language (AC12). */
  function routineContent(
    { record, profile }: ProClientContext,
    payload: Extract<ProposalRequest['payload'], { kind: 'routine' }>,
  ): ProposalContent {
    // A copy of a routine the client has changed since is refused at once (D40).
    if (routineProposalStale(payload.base, client.program(record))) throw fail('stale');
    const program = programFromRequest(
      payload.base?.programId ?? crypto.randomUUID(),
      { ...payload.program, recordedAt: now().toISOString(), locale: profile.locale },
      client.loggable(record),
    );
    if ('error' in program) {
      if (program.error === 'exercise_not_found') {
        throw fail('not_found', { 'payload.program.exerciseId': 'not_found' });
      }
      throw fail('validation_error', {
        [`payload.program.sessions.${program.sessionIndex}.exercises.${program.exerciseIndex}`]:
          'target_mismatch',
      });
    }
    const { name, origin, templateKey, sessions } = program;
    return {
      kind: 'routine',
      program: { name, origin, templateKey, aiJobId: null, sessions },
      base: payload.base,
    };
  }

  // ── The client's side (AC14–AC18) ─────────────────────────────────────────────────────────────

  /**
   * A pending proposal of a professional no longer approved is hidden and cannot be decided (D39);
   * a decided one stays in the history.
   */
  const visible = (p: MockProposal) =>
    p.status !== 'pending' ||
    (p.proId !== null && db[p.proId]?.professional?.status === 'approved');

  /** One of the client's proposals they can decide now, or the refusal. */
  function decidable(record: R, id: string) {
    parse(ProposalIdParamSchema, { id });
    const profile = client.profile(record);
    if (!profile) throw fail('not_found');
    const today = todayOf(profile);
    expire(record, today);
    const p = record.proposals.find((x) => x.id === id);
    if (!p || !visible(p)) throw fail('not_found');
    const refused = proposalDecision(
      { kind: p.content.kind, status: p.status, lastDate: p.lastDate, expiresAt: p.expiresAt },
      today,
      now(),
    );
    if (refused) throw fail(refused);
    return { p, profile, today };
  }

  /** "Aceptar" a plan (AC15, D27, D34): the days not passed, checked again, added or replacing. */
  function acceptPlan(
    clientId: string,
    record: R,
    p: MockProposal,
    content: Extract<ProposalContent, { kind: 'plan' }>,
    { profile, today, replace }: { profile: Profile; today: string; replace: boolean },
  ) {
    // A food gone since keeps its snapshot without the link; a session gone since is free (D41).
    const mealItems = content.mealItems.map((row) => {
      const food = row.foodId ? client.food(record, row.foodId, profile.locale) : null;
      if (!food) return { ...row, foodId: null, servingId: null };
      return food.servings.some((s) => s.id === row.servingId) ? row : { ...row, servingId: null };
    });
    const workouts = content.workouts.map((w, i) => linkWorkout(clientId, w, `workouts.${i}`));
    const days = planProposalDays({ mealItems, workouts }).filter((day) => day >= today);
    const { changes } = planProposalChanges({
      proposalId: p.id,
      content: { kind: 'plan', mealItems, workouts },
      plan: client.plan(record, days[0]!, days.at(-1)!),
      today,
      replace,
      recordedAt: now().toISOString(),
    });
    const refused = client.writePlan(clientId, record, changes);
    if (refused) throw fail('validation_error', { replacePlanned: refused });
  }

  /** "Aceptar" a routine (AC16): stale when the routine or an exercise changed since. */
  function acceptRoutine(
    record: R,
    content: Extract<ProposalContent, { kind: 'routine' }>,
    locale: Locale,
  ) {
    const current = client.program(record);
    if (routineProposalStale(content.base, current)) throw fail('stale');
    const { program, base } = content;
    const at = now();
    const checked = programFromRequest(
      base?.programId ?? crypto.randomUUID(),
      {
        name: program.name,
        origin: program.origin,
        templateKey: program.templateKey,
        aiJobId: null,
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
        recordedAt: at.toISOString(),
        locale,
      },
      client.loggable(record),
    );
    if ('error' in checked) throw fail('stale');
    // Recorded after the routine it replaces, so a later edit of either side still wins.
    const after = Math.max(at.getTime(), current ? Date.parse(current.recordedAt) + 1 : 0);
    client.writeProgram(record, { ...checked, recordedAt: new Date(after).toISOString() });
  }

  const methods: ProposalMethods = {
    proProposals: async (clientId) => {
      const { user } = await ctx.proSession();
      parse(ProClientParamSchema, { clientId });
      const { record, today } = proClient(user.userId, clientId);
      expire(record, today);
      return {
        proposals: newestFirst(
          record.proposals.filter((p) => p.proId === user.userId && listed(p)),
        ).map(ctx.toProProposal),
        pendingMax: PRO_LIMITS.pendingProposalsPerLink,
      };
    },

    sendProposal: async (clientId, body) => {
      const { user } = await ctx.proSession();
      parse(ProClientParamSchema, { clientId });
      const request = parse(ProposalRequestSchema, body);
      const context = proClient(user.userId, clientId);
      const { payload } = request;
      // A scope the link does not hold is no client for this professional (AC21).
      if (!proposalScopes(payload).every((s) => context.link.scopes.includes(s))) {
        throw fail('not_found');
      }
      let content: ProposalContent;
      if (payload.kind === 'plan') {
        content = planContent(context, payload);
      } else if (payload.kind === 'routine') {
        content = routineContent(context, payload);
      } else {
        const limits = client.targetLimits(context.record);
        if (!limits) throw fail('targets_not_allowed');
        const errors = Object.entries(checkTargetOverride(payload.targets, limits));
        if (errors.length > 0) {
          throw fail(
            'validation_error',
            Object.fromEntries(
              errors.map(([field, reason]) => [`payload.targets.${field}`, reason]),
            ),
          );
        }
        content = { kind: 'targets', targets: payload.targets };
      }
      expire(context.record, context.today);
      const pending = context.record.proposals.filter(
        (p) => p.linkId === context.link.id && p.status === 'pending',
      ).length;
      if (pendingProposalsLeft(pending) <= 0) throw fail('proposals_limit');
      const at = now();
      const proposal: MockProposal = {
        id: crypto.randomUUID(),
        linkId: context.link.id,
        proId: user.userId,
        status: 'pending',
        note: request.note,
        content,
        lastDate: content.kind === 'plan' ? (planProposalDays(content).at(-1) ?? null) : null,
        sentAt: at.toISOString(),
        expiresAt: proposalExpiresAt(content.kind, at)?.toISOString() ?? null,
        decidedAt: null,
        reason: null,
      };
      context.record.proposals.push(proposal);
      context.link.history.push(
        event('proposal_sent', proposal.sentAt, { proposalKind: content.kind }),
      );
      persist();
      return { proposal: ctx.toProProposal(proposal) };
    },

    withdrawProposal: async (id) => {
      const { user } = await ctx.proSession();
      parse(ProposalIdParamSchema, { id });
      const found = Object.entries(db)
        .flatMap(([clientId, record]) =>
          record.proposals
            .filter((p) => p.id === id && p.proId === user.userId)
            .map((p) => ({ clientId, record, p })),
        )
        .at(0);
      if (!found) throw fail('not_found');
      const { today } = proClient(user.userId, found.clientId);
      expire(found.record, today);
      if (found.p.status !== 'pending') throw fail('proposal_decided');
      decide(found.record, found.p, 'withdrawn', null);
      persist();
      return { proposal: ctx.toProProposal(found.p) };
    },

    proposals: async () => {
      const { record } = await ctx.session();
      const profile = client.profile(record);
      if (!profile) return { proposals: [] };
      expire(record, todayOf(profile));
      return {
        proposals: newestFirst(record.proposals.filter((p) => listed(p) && visible(p))).map(
          ctx.toClientProposal,
        ),
      };
    },

    acceptProposal: async (id, body) => {
      const { user, record } = await ctx.session();
      const { replacePlanned } = parse(ProposalAcceptRequestSchema, body);
      const { p, profile, today } = decidable(record, id);
      const { content } = p;
      if (content.kind === 'plan') {
        acceptPlan(user.userId, record, p, content, {
          profile,
          today,
          replace: replacePlanned ?? false,
        });
      } else if (content.kind === 'routine') {
        acceptRoutine(record, content, profile.locale);
      } else {
        // Checked again against the client as they are now (AC17).
        const limits = client.targetLimits(record);
        const fits =
          limits !== null && Object.keys(checkTargetOverride(content.targets, limits)).length === 0;
        if (!fits) throw fail('stale');
        record.targetOverride = {
          ...content.targets,
          proposalId: p.id,
          setAt: now().toISOString(),
          suspendedAt: null,
          removedAt: null,
        };
      }
      decide(record, p, 'accepted', null);
      persist();
      return { proposal: ctx.toClientProposal(p) };
    },

    rejectProposal: async (id, body) => {
      const { record } = await ctx.session();
      const { reason } = parse(ProposalRejectRequestSchema, body);
      const { p } = decidable(record, id);
      decide(record, p, 'rejected', reason);
      persist();
      return { proposal: ctx.toClientProposal(p) };
    },
  };

  return { methods };
}
