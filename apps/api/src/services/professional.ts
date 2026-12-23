import {
  PRO_LIMITS,
  type ClientProLink,
  type DailyCheckin,
  type PlanResponse,
  type ClientProLinksResponse,
  type ProClient,
  type ProClientBasics,
  type ProClientDay,
  type ProClientNutrition,
  type ProClientOverview,
  type ProClientTraining,
  type ProfessionalRequest,
  type ProfessionalResponse,
  type ProLinkAcceptRequest,
  type ProLinkCodeResponse,
  type ProScope,
} from '@pt/contracts';
import {
  addDays,
  assistantBreakdown,
  buildExerciseStats,
  canLinkProfessional,
  clientToday,
  codeExpiresAt,
  computeAge,
  generateLinkCode,
  isLinkCodeLive,
  isPendingLinkLive,
  normalizeLinkCode,
  pendingLinkExpiresAt,
  proWeightsFrom,
  scopeAllows,
  scopesTaken,
  scopesWithinProfessions,
  shouldRecordView,
  showsFoodNumbers,
  targetLimits,
} from '@pt/core';
import { createHash, randomInt } from 'node:crypto';
import type {
  ClientLinkRecord,
  Deps,
  LinkScopeDecision,
  LinkScopeState,
  MeRecord,
  ProfessionalRecord,
  ProLinkRecord,
  StoredProLink,
} from '../deps';
import { toFood } from './foods';
import { effectiveMe, type EffectiveMe } from './targets';

/**
 * Professional accounts (spec 022 part a): the request, the codes, the links of both sides and the
 * read-only view of a client within the link's scopes. The rules are in `@pt/core`.
 */

/** SHA-256 of the normalized code, in hex (D4): the code itself is never stored. */
export function hashLinkCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

/** The wrong-codes window is the API's own: the professional never sees it. */
const withoutWrongCodes = ({ wrongCodes: _, ...profile }: ProfessionalRecord) => profile;

// ── The professional side (AC1, AC2) ─────────────────────────────────────────────────────────────

export async function getProfessional(deps: Deps, userId: string): Promise<ProfessionalResponse> {
  const record = await deps.store.getProfessional(userId);
  if (!record) return { professional: null };
  return { professional: withoutWrongCodes(record) };
}

export async function requestProfessional(
  deps: Deps,
  userId: string,
  request: ProfessionalRequest,
): Promise<ProfessionalResponse | 'exists' | 'no_profile'> {
  const result = await deps.store.requestProfessional(userId, request, deps.now());
  if (result !== 'ok') return result;
  return getProfessional(deps, userId);
}

// ── The client's side (AC3, AC5, AC6, AC7, AC9, AC22) ────────────────────────────────────────────

/** Whether this profile may give a professional access: adults only (AC22). */
function canLink(profile: MeRecord['profile'], now: Date): boolean {
  if (!profile) return false;
  return canLinkProfessional(profile.birthDate, clientToday(now, profile.week.dayStartMinute));
}

/** A new code replaces the previous one (AC3). A hash already used by another client draws again. */
export async function createLinkCode(
  deps: Deps,
  clientId: string,
): Promise<ProLinkCodeResponse | 'no_profile' | 'adult_only'> {
  const now = deps.now();
  const { profile } = await deps.store.getMe(clientId);
  if (!profile) return 'no_profile';
  if (!canLink(profile, now)) return 'adult_only';
  const expiresAt = codeExpiresAt(now);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateLinkCode((n) => randomInt(n));
    const saved = await deps.store.saveLinkCode(clientId, hashLinkCode(code), expiresAt, now);
    if (saved === 'no_profile') return 'no_profile';
    if (saved === 'ok') return { code, expiresAt: expiresAt.toISOString() };
  }
  throw new Error('no free link code after 5 draws');
}

/** Shown to the client: pending links still live and of an approved professional, active links. */
function clientLinkView(record: ClientLinkRecord, now: Date): ClientProLink | null {
  const { link, professional, history } = record;
  if (link.status === 'ended') return null;
  const approved = professional.status === 'approved';
  if (link.status === 'pending') {
    if (!approved || !isPendingLinkLive(new Date(link.requestedAt), now)) return null;
  }
  return {
    id: link.id,
    status: link.status,
    scopes: link.scopes,
    professional: {
      fullName: professional.fullName,
      professions: professional.professions,
      registryBody: professional.registryBody,
      registryNumber: professional.registryNumber,
      verified: approved,
    },
    requestedAt: link.requestedAt,
    expiresAt:
      link.status === 'pending'
        ? pendingLinkExpiresAt(new Date(link.requestedAt)).toISOString()
        : null,
    acceptedAt: link.acceptedAt,
    lastViewedAt: link.lastViewedAt,
    history,
  };
}

export async function listClientLinks(
  deps: Deps,
  clientId: string,
): Promise<ClientProLinksResponse> {
  const now = deps.now();
  const [records, codeExpiry, me] = await Promise.all([
    deps.store.listClientLinks(clientId),
    deps.store.getLinkCodeExpiry(clientId),
    deps.store.getMe(clientId),
  ]);
  return {
    links: records.map((r) => clientLinkView(r, now)).filter((l) => l !== null),
    codeExpiresAt: codeExpiry && isLinkCodeLive(codeExpiry, now) ? codeExpiry.toISOString() : null,
    canLink: canLink(me.profile, now),
  };
}

/** Whether a linked professional holds the training scope: that person decides the training. */
export const hasLinkedTrainer = async (
  store: Pick<Deps['store'], 'listClientLinks'>,
  clientId: string,
): Promise<boolean> =>
  (await store.listClientLinks(clientId)).some(
    ({ link }) => link.status === 'active' && link.scopes.includes('training'),
  );

export type LinkChangeResult =
  ClientProLinksResponse | 'not_found' | 'scope_taken' | 'not_allowed' | 'adult_only';

/** The scopes within the professional's professions and not held by another active link (AC5, AC7). */
function decideScopes(
  state: LinkScopeState,
  scopes: ProScope[],
  consentVersion: string | null,
): LinkScopeDecision {
  if (!scopesWithinProfessions(scopes, state.professional.professions)) return 'not_allowed';
  if (scopesTaken(state.otherActive, scopes, state.link.id).length > 0) return 'scope_taken';
  return { scopes, consentVersion };
}

/** "Aceptar" with the scopes and the link's own consent (AC5). */
export async function acceptLink(
  deps: Deps,
  clientId: string,
  linkId: string,
  body: ProLinkAcceptRequest,
): Promise<LinkChangeResult> {
  const now = deps.now();
  if (!canLink((await deps.store.getMe(clientId)).profile, now)) return 'adult_only';
  const result = await deps.store.setLinkScopes(
    clientId,
    linkId,
    (state) => {
      const live =
        state.link.status === 'pending' &&
        isPendingLinkLive(new Date(state.link.requestedAt), now) &&
        state.professional.status === 'approved';
      if (!live) return 'not_found';
      return decideScopes(state, body.scopes, body.consentVersion);
    },
    now,
  );
  return typeof result === 'string' ? result : listClientLinks(deps, clientId);
}

/** "Cambiar acceso" of an active link (AC6). */
export async function changeLinkScopes(
  deps: Deps,
  clientId: string,
  linkId: string,
  scopes: ProScope[],
): Promise<LinkChangeResult> {
  const now = deps.now();
  const result = await deps.store.setLinkScopes(
    clientId,
    linkId,
    (state) => {
      if (state.link.status !== 'active') return 'not_found';
      return decideScopes(state, scopes, state.link.consentVersion);
    },
    now,
  );
  return typeof result === 'string' ? result : listClientLinks(deps, clientId);
}

/** "Rechazar" a pending link or "Quitar acceso" to an active one (AC5, AC6). */
export async function endClientLink(
  deps: Deps,
  clientId: string,
  linkId: string,
): Promise<ClientProLinksResponse | 'not_found'> {
  const ended = await deps.store.endLink('client', clientId, linkId, deps.now());
  return ended ? listClientLinks(deps, clientId) : 'not_found';
}

// ── The professional's side (AC4, AC7, AC8) ──────────────────────────────────────────────────────

function toProClient({ link, lastLogDate }: ProLinkRecord): ProClient {
  return {
    linkId: link.id,
    // The client's id is not shown before they accept.
    clientId: link.status === 'active' ? link.clientId : null,
    status: link.status === 'active' ? 'active' : 'pending',
    clientLabel: link.clientLabel,
    scopes: link.scopes,
    requestedAt: link.requestedAt,
    acceptedAt: link.acceptedAt,
    lastLogDate,
  };
}

const isListed = (link: StoredProLink, now: Date) =>
  link.status === 'active' ||
  (link.status === 'pending' && isPendingLinkLive(new Date(link.requestedAt), now));

export async function listProClients(deps: Deps, proId: string) {
  const now = deps.now();
  const records = await deps.store.listProLinks(proId);
  return {
    clients: records.filter((r) => isListed(r.link, now)).map(toProClient),
    clientsMax: PRO_LIMITS.clientsMax,
  };
}

/** "Añadir cliente" (AC4): the code as typed; a malformed one counts as a wrong code too. */
export async function redeemLinkCode(
  deps: Deps,
  proId: string,
  typed: string,
  clientLabel: string,
): Promise<{ client: ProClient } | 'not_found' | 'rate_limited' | 'client_limit'> {
  const code = normalizeLinkCode(typed) ?? typed.toUpperCase();
  const result = await deps.store.redeemLinkCode(
    proId,
    hashLinkCode(code),
    clientLabel,
    deps.now(),
  );
  if (typeof result === 'string') return result;
  const records = await deps.store.listProLinks(proId);
  const record = records.find((r) => r.link.id === result.link.id) ?? {
    link: result.link,
    lastLogDate: null,
  };
  return { client: toProClient(record) };
}

export async function setLinkLabel(deps: Deps, proId: string, linkId: string, clientLabel: string) {
  const link = await deps.store.setLinkLabel(proId, linkId, clientLabel);
  if (!link || !isListed(link, deps.now())) return 'not_found' as const;
  return listProClients(deps, proId);
}

export async function endProLink(deps: Deps, proId: string, linkId: string) {
  const ended = await deps.store.endLink('pro', proId, linkId, deps.now());
  return ended ? listProClients(deps, proId) : ('not_found' as const);
}

// ── The read-only view of a client (AC8, AC9, AC10) ──────────────────────────────────────────────

interface ClientContext {
  link: StoredProLink;
  me: EffectiveMe & { profile: NonNullable<MeRecord['profile']> };
  basics: ProClientBasics;
}

/**
 * The active link of this professional and client, the client's profile and the basics both scopes
 * read; records the view at most once an hour (AC9). Null: no such client for them (404, AC21).
 */
async function openClient(
  deps: Deps,
  proId: string,
  clientId: string,
): Promise<ClientContext | null> {
  const now = deps.now();
  const link = await deps.store.getActiveProLink(proId, clientId);
  if (!link) return null;
  const me = await effectiveMe(deps, clientId);
  const profile = me.profile;
  if (!profile) return null;
  if (shouldRecordView(link.lastViewedAt ? new Date(link.lastViewedAt) : null, now)) {
    await deps.store.recordLinkView(link.id, now);
  }
  const today = clientToday(now, profile.week.dayStartMinute);
  return {
    link,
    me: { ...me, profile },
    basics: {
      linkId: link.id,
      clientLabel: link.clientLabel,
      scopes: link.scopes,
      sex: profile.sex,
      age: computeAge(profile.birthDate, today),
      today,
      // D7: the professional still sees the numbers, and is told that the client does not.
      numbersHidden: !showsFoodNumbers(profile.safetyFlags),
    },
  };
}

/** What both scopes read of a range: the plan and the check-ins, read once. */
interface Shared {
  plan: PlanResponse;
  checkins: DailyCheckin[];
}

const sleepAndStress = (checkins: DailyCheckin[]) =>
  checkins.map(({ localDate, sleepMinutes, stress }) => ({ localDate, sleepMinutes, stress }));

async function nutritionOf(
  deps: Deps,
  { link, me, basics }: ClientContext,
  { plan, checkins }: Shared,
  from: string,
  to: string,
): Promise<ProClientNutrition> {
  const clientId = link.clientId;
  const [weights, mealItems, customFoods, reviews, safety] = await Promise.all([
    deps.store.listWeights(clientId, proWeightsFrom(to), to),
    deps.store.listMealItems(clientId, from, to),
    deps.store.listCustomFoods(clientId),
    deps.store.listWeeklyReviews(clientId, 1),
    deps.store.getSafetyContext(clientId, addDays(basics.today, -6)),
  ]);
  const override = me.storedOverride?.removedAt === null ? me.storedOverride : null;
  return {
    heightCm: me.profile.heightCm,
    goal: me.profile.goal,
    targetWeightKg: me.profile.targetWeightKg,
    dietaryPrefs: me.dietaryPrefs,
    targets: me.targets,
    // How the computed targets come out, whichever are in use.
    breakdown: assistantBreakdown(me.profile, me.computedTargets, basics.today, weights),
    targetLimits: targetLimits(me.profile, basics.today, safety.weights),
    targetOverride: override && {
      setAt: override.setAt,
      byYou: override.proId === link.proId,
      suspended: me.targetOverride?.suspendedAt != null,
    },
    weights,
    mealItems,
    plannedMeals: plan.mealItems,
    customFoods: customFoods.map((food) => toFood(food, 'es')),
    review: reviews[0] ?? null,
    checkins: sleepAndStress(checkins),
  };
}

async function trainingOf(
  deps: Deps,
  { link, me }: ClientContext,
  { plan, checkins }: Shared,
  from: string,
  to: string,
): Promise<ProClientTraining> {
  const clientId = link.clientId;
  const [program, workouts, setRows] = await Promise.all([
    deps.store.getProgram(clientId),
    deps.store.listWorkouts(clientId, from, to),
    deps.store.listExerciseSetRows(clientId),
  ]);
  return {
    trainingFocus: me.profile.trainingFocus,
    trainingExperience: me.profile.trainingExperience,
    equipmentAccess: me.profile.equipmentAccess,
    injuries: me.profile.injuries,
    week: me.profile.week,
    plannedActivities: me.profile.plannedActivities,
    program,
    workouts,
    plannedWorkouts: plan.workouts,
    records: buildExerciseStats(setRows),
    checkins,
  };
}

/** `GET /pro/clients/{clientId}/overview?from&to` (AC8): a scope the link does not hold is not read. */
export async function getClientOverview(
  deps: Deps,
  proId: string,
  clientId: string,
  from: string,
  to: string,
): Promise<ProClientOverview | null> {
  const context = await openClient(deps, proId, clientId);
  if (!context) return null;
  const { scopes } = context.link;
  const [plan, checkins] = await Promise.all([
    deps.store.listPlan(clientId, from, to),
    deps.store.listCheckins(clientId, from, to),
  ]);
  const shared = { plan, checkins };
  const [nutrition, training] = await Promise.all([
    scopeAllows(scopes, 'nutrition') ? nutritionOf(deps, context, shared, from, to) : null,
    scopeAllows(scopes, 'training') ? trainingOf(deps, context, shared, from, to) : null,
  ]);
  return { client: context.basics, from, to, nutrition, training };
}

/** `GET /pro/clients/{clientId}/day/{date}` (AC8): the same parts for one day. */
export async function getClientDay(
  deps: Deps,
  proId: string,
  clientId: string,
  date: string,
): Promise<ProClientDay | null> {
  const context = await openClient(deps, proId, clientId);
  if (!context) return null;
  const { scopes } = context.link;
  const nutrition = scopeAllows(scopes, 'nutrition');
  const training = scopeAllows(scopes, 'training');
  const [mealItems, workouts, plan, checkins] = await Promise.all([
    nutrition ? deps.store.listMealItems(clientId, date, date) : [],
    training ? deps.store.listWorkouts(clientId, date, date) : [],
    deps.store.listPlan(clientId, date, date),
    deps.store.listCheckins(clientId, date, date),
  ]);
  return {
    client: context.basics,
    date,
    nutrition: nutrition
      ? {
          targets: context.me.targets,
          mealItems,
          plannedMeals: plan.mealItems,
          checkins: sleepAndStress(checkins),
        }
      : null,
    training: training ? { workouts, plannedWorkouts: plan.workouts, checkins } : null,
  };
}
