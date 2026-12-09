/**
 * The mock's professional accounts (spec 022 part a), with the API's rules (`apps/api/src/services/
 * professional.ts`, `apps/api/src/store/pro-store.ts`) and the same `@pt/core` functions. A link lives
 * on the client's record; the professional's side is found by reading every record.
 *
 * The human's review (`pro:review`) is the storage key `MOCK_PRO_REVIEW_KEY`, so an E2E or a person
 * testing `web:mock` can approve, reject or suspend a request:
 * `{ "reviews": [{ "email": "ana@example.com", "action": "approve" }] }`. Each review is applied once,
 * when the account's status allows it (D10), then removed.
 */
import {
  CONSENT_VERSION,
  PRO_LIMITS,
  ProClientDayParamSchema,
  ProClientOverviewQuerySchema,
  ProClientParamSchema,
  ProfessionalRequestSchema,
  ProLinkAcceptRequestSchema,
  ProLinkIdParamSchema,
  ProLinkLabelRequestSchema,
  ProLinkRedeemRequestSchema,
  ProLinkScopeRequestSchema,
  type ApiErrorCode,
  type ClientProLink,
  type ClientProLinksResponse,
  type DailyCheckin,
  type DietaryPrefs,
  type ExerciseStats,
  type Food,
  type MealItem,
  type PlanResponse,
  type ProClient,
  type ProClientBasics,
  type ProClientsResponse,
  type ProfessionalExport,
  type ProfessionalProfile,
  type Profile,
  type Program,
  type ProLinkEndedBy,
  type ProLinkEvent,
  type ProLinkStatus,
  type ProScope,
  type ProStatus,
  type StoredTargets,
  type WeeklyReview,
  type WeightEntry,
  type Workout,
} from '@pt/contracts';
import {
  assistantBreakdown,
  canLinkProfessional,
  canRequestProfessional,
  clientToday,
  codeExpiresAt,
  computeAge,
  generateLinkCode,
  isLinkCodeLive,
  isPendingLinkLive,
  normalizeLinkCode,
  pendingLinkExpiresAt,
  proAccess,
  proWeightsFrom,
  recordWrongCode,
  scopeAllows,
  scopesTaken,
  scopesWithinProfessions,
  shouldRecordView,
  showsFoodNumbers,
  sortScopes,
  wrongCodesLeft,
} from '@pt/core';
import type { z } from 'zod';
import type { ApiClient, ApiError } from '../client';
import type { KeyValueStorage } from './backend';
import type { MockUser } from './identity';

/** Storage key of the mock's `pro:review` (see the module comment). */
export const MOCK_PRO_REVIEW_KEY = 'pt.mock-pro-review.v1';

export interface MockProReview {
  email: string;
  action: 'approve' | 'reject' | 'suspend';
  reason?: string;
}

/** The statuses each review moves from and to, as `pro:review` (D10). */
const REVIEW_FROM: Record<MockProReview['action'], ProStatus[]> = {
  approve: ['pending', 'suspended'],
  reject: ['pending'],
  suspend: ['pending', 'approved'],
};
const REVIEW_TO = { approve: 'approved', reject: 'rejected', suspend: 'suspended' } as const;

/** The professional side as stored: the profile and the wrong-codes window (D2), JSON-safe. */
export interface MockProfessional extends ProfessionalProfile {
  wrongCodes: { count: number; since: string | null };
}

/** The live code of a client; the mock keeps it as normalized, there is no hash to protect. */
export interface MockLinkCode {
  code: string;
  expiresAt: string;
}

/** A link, kept on the client's record with its history (oldest first). */
export interface MockProLink {
  id: string;
  proId: string;
  status: ProLinkStatus;
  scopes: ProScope[];
  clientLabel: string;
  consentVersion: string | null;
  requestedAt: string;
  acceptedAt: string | null;
  lastViewedAt: string | null;
  endedAt: string | null;
  endedBy: ProLinkEndedBy | null;
  history: ProLinkEvent[];
}

/** The part of the mock's user record this module reads and writes. */
export interface MockProRecord {
  email: string | null;
  professional: MockProfessional | null;
  linkCode: MockLinkCode | null;
  proLinks: MockProLink[];
}

/** What the professional reads of a client, through the mock's own readers. */
export interface MockClientReads<R> {
  profile(record: R): Profile | null;
  dietaryPrefs(record: R): DietaryPrefs | null;
  targets(record: R): StoredTargets | null;
  weights(record: R, from: string, to: string): WeightEntry[];
  mealItems(record: R, from: string, to: string): MealItem[];
  workouts(record: R, from: string, to: string): Workout[];
  plan(record: R, from: string, to: string): PlanResponse;
  checkins(record: R, from: string, to: string): DailyCheckin[];
  /** The client's own foods and recipes, in Spanish. */
  customFoods(record: R): Food[];
  latestReview(record: R): WeeklyReview | null;
  program(record: R): Program | null;
  records(record: R): ExerciseStats[];
}

export interface MockProContext<R extends MockProRecord> {
  db: Record<string, R>;
  now: () => Date;
  persist: () => void;
  storage?: KeyValueStorage;
  authenticateWithConsent: () => Promise<{ user: MockUser; record: R }>;
  fail: (code: ApiErrorCode, fields?: Record<string, string>) => ApiError;
  parse: <S extends z.ZodType>(schema: S, body: unknown) => z.infer<S>;
  reads: MockClientReads<R>;
}

type ProMethods = Pick<
  ApiClient,
  | 'professional'
  | 'requestProfessional'
  | 'createLinkCode'
  | 'proLinks'
  | 'acceptProLink'
  | 'changeProLinkScopes'
  | 'endProLink'
  | 'proClients'
  | 'redeemLinkCode'
  | 'setProClientLabel'
  | 'endProClient'
  | 'proClientOverview'
  | 'proClientDay'
>;

const EARLIEST = '0000-01-01';
const LATEST = '9999-12-31';

const isOpen = (link: MockProLink) => link.status !== 'ended';

const event = (
  kind: ProLinkEvent['kind'],
  at: string,
  detail: Partial<Pick<ProLinkEvent, 'scopes' | 'endedBy' | 'proposalKind'>> = {},
): ProLinkEvent => ({
  kind,
  at,
  scopes: detail.scopes ?? null,
  endedBy: detail.endedBy ?? null,
  proposalKind: detail.proposalKind ?? null,
});

const withoutWrongCodes = ({ wrongCodes: _, ...profile }: MockProfessional): ProfessionalProfile =>
  profile;

export function createMockProfessional<R extends MockProRecord>(ctx: MockProContext<R>) {
  const { db, now, persist, storage, fail, parse, reads } = ctx;

  /** The reviews of the storage key that can be applied now, applied and removed (D10). */
  function applyReviews() {
    let reviews: MockProReview[];
    try {
      const raw = storage?.getItem(MOCK_PRO_REVIEW_KEY);
      if (!raw) return;
      reviews = (JSON.parse(raw) as { reviews: MockProReview[] }).reviews;
    } catch {
      return;
    }
    const left = reviews.filter((review) => {
      const email = review.email.trim().toLowerCase();
      const record = Object.values(db).find((r) => r.email?.trim().toLowerCase() === email);
      const professional = record?.professional;
      if (!professional || !REVIEW_FROM[review.action].includes(professional.status)) return true;
      professional.status = REVIEW_TO[review.action];
      professional.statusReason = review.action === 'approve' ? null : (review.reason ?? null);
      professional.reviewedAt = now().toISOString();
      return false;
    });
    if (left.length === reviews.length) return;
    storage?.setItem(MOCK_PRO_REVIEW_KEY, JSON.stringify({ reviews: left }));
    persist();
  }

  async function session() {
    const result = await ctx.authenticateWithConsent();
    applyReviews();
    return result;
  }

  /** Every `/pro/*` call: an approved professional, else the 403 of `proAccess` (AC2, AC21). */
  async function proSession() {
    const result = await session();
    const refusal = proAccess(result.record.professional?.status ?? null);
    if (refusal) throw fail(refusal);
    return result;
  }

  // ── The client's side ──────────────────────────────────────────────────────────────────────────

  const canLink = (profile: Profile | null) =>
    profile !== null &&
    canLinkProfessional(profile.birthDate, clientToday(now(), profile.week.dayStartMinute));

  /** As `clientLinkView` of the API: live pending links of an approved professional, active links. */
  function clientLinkView(link: MockProLink): ClientProLink | null {
    const professional = db[link.proId]?.professional;
    if (!professional || link.status === 'ended') return null;
    const approved = professional.status === 'approved';
    if (link.status === 'pending') {
      if (!approved || !isPendingLinkLive(new Date(link.requestedAt), now())) return null;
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
      history: link.history,
    };
  }

  function linksOf(record: R): ClientProLinksResponse {
    const code = record.linkCode;
    return {
      links: record.proLinks.map(clientLinkView).filter((l) => l !== null),
      codeExpiresAt:
        code && isLinkCodeLive(new Date(code.expiresAt), now()) ? code.expiresAt : null,
      canLink: canLink(reads.profile(record)),
    };
  }

  /** The scopes within the professional's professions and free of another active link (AC5, AC7). */
  function checkScopes(record: R, link: MockProLink, scopes: ProScope[]): ProScope[] {
    const professions = db[link.proId]?.professional?.professions ?? [];
    if (!scopesWithinProfessions(scopes, professions)) {
      throw fail('validation_error', { scopes: 'not_allowed' });
    }
    const others = record.proLinks
      .filter((l) => l.id !== link.id && l.status === 'active')
      .map((l) => ({ id: l.id, scopes: l.scopes }));
    if (scopesTaken(others, scopes, link.id).length > 0) throw fail('scope_taken');
    return sortScopes(scopes);
  }

  const openLinkOf = (record: R, id: string) =>
    record.proLinks.find((l) => l.id === id && isOpen(l));

  /** Ends a link, kept for the history and the export, with who ended it. */
  function close(link: MockProLink, by: ProLinkEndedBy) {
    const at = now().toISOString();
    link.status = 'ended';
    link.endedAt = at;
    link.endedBy = by;
    link.history.push(event('ended', at, { endedBy: by }));
  }

  /** Ends an open link: a pending one goes (nothing was shared), an active one is closed (D15). */
  function endLink(owner: R, link: MockProLink, by: ProLinkEndedBy) {
    if (link.status === 'pending') {
      owner.proLinks = owner.proLinks.filter((l) => l.id !== link.id);
    } else {
      close(link, by);
    }
  }

  // ── The professional's side ────────────────────────────────────────────────────────────────────

  /** The open links of a professional with their client's record, oldest first. */
  function linksAsPro(proId: string): { client: R; clientId: string; link: MockProLink }[] {
    return Object.entries(db)
      .flatMap(([clientId, client]) =>
        client.proLinks
          .filter((link) => link.proId === proId && isOpen(link))
          .map((link) => ({ client, clientId, link })),
      )
      .sort((a, b) => a.link.requestedAt.localeCompare(b.link.requestedAt));
  }

  const isListed = (link: MockProLink) =>
    link.status === 'active' ||
    (link.status === 'pending' && isPendingLinkLive(new Date(link.requestedAt), now()));

  /** The last day with a live food item or workout within the scopes (AC8). */
  function lastLogDate(client: R, link: MockProLink): string | null {
    if (link.status !== 'active') return null;
    const days = [
      ...(scopeAllows(link.scopes, 'nutrition')
        ? reads.mealItems(client, EARLIEST, LATEST).map((i) => i.localDate)
        : []),
      ...(scopeAllows(link.scopes, 'training')
        ? reads.workouts(client, EARLIEST, LATEST).map((w) => w.localDate)
        : []),
    ];
    return days.sort().at(-1) ?? null;
  }

  function toProClient(client: R, clientId: string, link: MockProLink): ProClient {
    return {
      linkId: link.id,
      clientId: link.status === 'active' ? clientId : null,
      status: link.status === 'active' ? 'active' : 'pending',
      clientLabel: link.clientLabel,
      scopes: link.scopes,
      requestedAt: link.requestedAt,
      acceptedAt: link.acceptedAt,
      lastLogDate: lastLogDate(client, link),
    };
  }

  function clientsOf(proId: string): ProClientsResponse {
    return {
      clients: linksAsPro(proId)
        .filter(({ link }) => isListed(link))
        .map(({ client, clientId, link }) => toProClient(client, clientId, link)),
      clientsMax: PRO_LIMITS.clientsMax,
    };
  }

  /** The active link of this professional and client, the view recorded at most once an hour (AC9). */
  function openClient(proId: string, clientId: string) {
    const client = db[clientId];
    const link = client?.proLinks.find((l) => l.proId === proId && l.status === 'active');
    const profile = client ? reads.profile(client) : null;
    if (!client || !link || !profile) throw fail('not_found');
    const at = now();
    if (shouldRecordView(link.lastViewedAt ? new Date(link.lastViewedAt) : null, at)) {
      link.lastViewedAt = at.toISOString();
      persist();
    }
    const today = clientToday(at, profile.week.dayStartMinute);
    const basics: ProClientBasics = {
      linkId: link.id,
      clientLabel: link.clientLabel,
      scopes: link.scopes,
      sex: profile.sex,
      age: computeAge(profile.birthDate, today),
      today,
      numbersHidden: !showsFoodNumbers(profile.safetyFlags),
    };
    return { client, link, profile, basics };
  }

  const sleepAndStress = (checkins: DailyCheckin[]) =>
    checkins.map(({ localDate, sleepMinutes, stress }) => ({ localDate, sleepMinutes, stress }));

  const methods: ProMethods = {
    professional: async () => {
      const { record } = await session();
      return {
        professional: record.professional ? withoutWrongCodes(record.professional) : null,
      };
    },

    requestProfessional: async (body) => {
      const { record } = await session();
      const request = parse(ProfessionalRequestSchema, body);
      if (!reads.profile(record)) throw fail('validation_error', { profile: 'required' });
      if (!canRequestProfessional(record.professional?.status ?? null)) {
        throw fail('professional_exists');
      }
      record.professional = {
        professions: sortScopes(request.professions),
        fullName: request.fullName,
        registryBody: request.registryBody,
        registryNumber: request.registryNumber,
        country: request.country,
        status: 'pending',
        statusReason: null,
        requestedAt: now().toISOString(),
        reviewedAt: null,
        wrongCodes: record.professional?.wrongCodes ?? { count: 0, since: null },
      };
      persist();
      applyReviews();
      return { professional: withoutWrongCodes(record.professional) };
    },

    createLinkCode: async () => {
      const { record } = await session();
      const profile = reads.profile(record);
      if (!profile) throw fail('validation_error', { profile: 'required' });
      if (!canLink(profile)) throw fail('adult_only');
      const taken = new Set(
        Object.values(db)
          .filter((r) => r !== record && r.linkCode)
          .map((r) => r.linkCode?.code),
      );
      let code = generateLinkCode((n) => Math.floor(Math.random() * n));
      while (taken.has(code)) code = generateLinkCode((n) => Math.floor(Math.random() * n));
      const expiresAt = codeExpiresAt(now()).toISOString();
      record.linkCode = { code, expiresAt };
      persist();
      return { code, expiresAt };
    },

    proLinks: async () => {
      const { record } = await session();
      return linksOf(record);
    },

    acceptProLink: async (id, body) => {
      const { record } = await session();
      parse(ProLinkIdParamSchema, { id });
      const { scopes } = parse(ProLinkAcceptRequestSchema, body);
      if (!canLink(reads.profile(record))) throw fail('adult_only');
      const link = openLinkOf(record, id);
      const live =
        link?.status === 'pending' &&
        isPendingLinkLive(new Date(link.requestedAt), now()) &&
        db[link.proId]?.professional?.status === 'approved';
      if (!link || !live) throw fail('not_found');
      const sorted = checkScopes(record, link, scopes);
      const at = now().toISOString();
      link.status = 'active';
      link.scopes = sorted;
      link.consentVersion = CONSENT_VERSION;
      link.acceptedAt = at;
      link.history.push(event('accepted', at, { scopes: sorted }));
      persist();
      return linksOf(record);
    },

    changeProLinkScopes: async (id, body) => {
      const { record } = await session();
      parse(ProLinkIdParamSchema, { id });
      const { scopes } = parse(ProLinkScopeRequestSchema, body);
      const link = openLinkOf(record, id);
      if (link?.status !== 'active') throw fail('not_found');
      const sorted = checkScopes(record, link, scopes);
      if (sorted.join() !== link.scopes.join()) {
        link.scopes = sorted;
        link.history.push(event('scope_changed', now().toISOString(), { scopes: sorted }));
        persist();
      }
      return linksOf(record);
    },

    endProLink: async (id) => {
      const { record } = await session();
      parse(ProLinkIdParamSchema, { id });
      const link = openLinkOf(record, id);
      if (!link) throw fail('not_found');
      endLink(record, link, 'client');
      persist();
      return linksOf(record);
    },

    proClients: async () => {
      const { user } = await proSession();
      return clientsOf(user.userId);
    },

    redeemLinkCode: async (body) => {
      const { user, record } = await proSession();
      const { code: typed, clientLabel } = parse(ProLinkRedeemRequestSchema, body);
      const professional = record.professional!;
      const at = now();
      const wrongCodes = {
        count: professional.wrongCodes.count,
        since: professional.wrongCodes.since ? new Date(professional.wrongCodes.since) : null,
      };
      if (wrongCodesLeft(wrongCodes, at) <= 0) throw fail('rate_limited');
      const code = normalizeLinkCode(typed) ?? typed.toUpperCase();
      const entry = Object.entries(db).find(
        ([clientId, r]) =>
          clientId !== user.userId &&
          r.linkCode?.code === code &&
          isLinkCodeLive(new Date(r.linkCode.expiresAt), at),
      );
      if (!entry) {
        const next = recordWrongCode(wrongCodes, at);
        professional.wrongCodes = { count: next.count, since: next.since?.toISOString() ?? null };
        persist();
        throw fail('not_found');
      }
      const [clientId, client] = entry;
      let link = client.proLinks.find((l) => l.proId === user.userId && isOpen(l));
      // D13: a pending link past its 7 days is ended by the system when the pair links again.
      if (link?.status === 'pending' && !isPendingLinkLive(new Date(link.requestedAt), at)) {
        close(link, 'system');
        link = undefined;
      }
      if (!link) {
        // D14: at the limit the code is kept, so the professional can free a place and enter it again.
        if (
          linksAsPro(user.userId).filter(({ link: l }) => isListed(l)).length >=
          PRO_LIMITS.clientsMax
        ) {
          throw fail('client_limit');
        }
        link = {
          id: crypto.randomUUID(),
          proId: user.userId,
          status: 'pending',
          scopes: [],
          clientLabel,
          consentVersion: null,
          requestedAt: at.toISOString(),
          acceptedAt: null,
          lastViewedAt: null,
          endedAt: null,
          endedBy: null,
          history: [event('requested', at.toISOString())],
        };
        client.proLinks.push(link);
      }
      client.linkCode = null;
      persist();
      return { client: toProClient(client, clientId, link) };
    },

    setProClientLabel: async (linkId, body) => {
      const { user } = await proSession();
      parse(ProLinkIdParamSchema, { id: linkId });
      const { clientLabel } = parse(ProLinkLabelRequestSchema, body);
      const found = linksAsPro(user.userId).find(({ link }) => link.id === linkId);
      if (!found || !isListed(found.link)) throw fail('not_found');
      found.link.clientLabel = clientLabel;
      persist();
      return clientsOf(user.userId);
    },

    endProClient: async (linkId) => {
      const { user } = await proSession();
      parse(ProLinkIdParamSchema, { id: linkId });
      const found = linksAsPro(user.userId).find(({ link }) => link.id === linkId);
      if (!found) throw fail('not_found');
      endLink(found.client, found.link, 'pro');
      persist();
      return clientsOf(user.userId);
    },

    proClientOverview: async (clientId, query) => {
      const { user } = await proSession();
      parse(ProClientParamSchema, { clientId });
      const { from, to } = parse(ProClientOverviewQuerySchema, query);
      const { client, link, profile, basics } = openClient(user.userId, clientId);
      const plan = reads.plan(client, from, to);
      const checkins = reads.checkins(client, from, to);
      return {
        client: basics,
        from,
        to,
        nutrition: scopeAllows(link.scopes, 'nutrition')
          ? {
              heightCm: profile.heightCm,
              goal: profile.goal,
              targetWeightKg: profile.targetWeightKg,
              dietaryPrefs: reads.dietaryPrefs(client),
              targets: reads.targets(client),
              breakdown: assistantBreakdown(
                profile,
                reads.targets(client),
                basics.today,
                reads.weights(client, proWeightsFrom(to), to),
              ),
              targetLimits: null,
              targetOverride: null,
              weights: reads.weights(client, proWeightsFrom(to), to),
              mealItems: reads.mealItems(client, from, to),
              plannedMeals: plan.mealItems,
              customFoods: reads.customFoods(client),
              review: reads.latestReview(client),
              checkins: sleepAndStress(checkins),
            }
          : null,
        training: scopeAllows(link.scopes, 'training')
          ? {
              trainingFocus: profile.trainingFocus,
              trainingExperience: profile.trainingExperience,
              equipmentAccess: profile.equipmentAccess,
              injuries: profile.injuries,
              week: profile.week,
              plannedActivities: profile.plannedActivities,
              program: reads.program(client),
              workouts: reads.workouts(client, from, to),
              plannedWorkouts: plan.workouts,
              records: reads.records(client),
              checkins,
            }
          : null,
      };
    },

    proClientDay: async (clientId, date) => {
      const { user } = await proSession();
      parse(ProClientDayParamSchema, { clientId, date });
      const { client, link, basics } = openClient(user.userId, clientId);
      const plan = reads.plan(client, date, date);
      const checkins = reads.checkins(client, date, date);
      return {
        client: basics,
        date,
        nutrition: scopeAllows(link.scopes, 'nutrition')
          ? {
              targets: reads.targets(client),
              mealItems: reads.mealItems(client, date, date),
              plannedMeals: plan.mealItems,
              checkins: sleepAndStress(checkins),
            }
          : null,
        training: scopeAllows(link.scopes, 'training')
          ? {
              workouts: reads.workouts(client, date, date),
              plannedWorkouts: plan.workouts,
              checkins,
            }
          : null,
      };
    },
  };

  /** Both sides of the user's professional data for "Descargar mis datos" (AC19, D17). */
  function exportOf(userId: string, record: R): ProfessionalExport {
    return {
      profile: record.professional ? withoutWrongCodes(record.professional) : null,
      linkCodeExpiresAt: record.linkCode?.expiresAt ?? null,
      links: record.proLinks.flatMap((link) => {
        const professional = db[link.proId]?.professional;
        if (!professional) return [];
        const { fullName, professions, registryBody, registryNumber } = professional;
        return [
          {
            id: link.id,
            status: link.status,
            scopes: link.scopes,
            professional: { fullName, professions, registryBody, registryNumber },
            requestedAt: link.requestedAt,
            acceptedAt: link.acceptedAt,
            consentVersion: link.consentVersion,
            lastViewedAt: link.lastViewedAt,
            endedAt: link.endedAt,
            endedBy: link.endedBy,
            history: link.history,
          },
        ];
      }),
      clients: Object.values(db)
        .flatMap((client) => client.proLinks.filter((link) => link.proId === userId))
        .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))
        .map((link) => ({
          id: link.id,
          status: link.status,
          clientLabel: link.clientLabel,
          scopes: link.scopes,
          requestedAt: link.requestedAt,
          acceptedAt: link.acceptedAt,
          endedAt: link.endedAt,
          endedBy: link.endedBy,
        })),
      proposals: [],
      sentProposals: [],
      targetOverride: null,
    };
  }

  /** "Borrar mi cuenta" (AC20): the links where the user was the professional go too. */
  function deleteUser(userId: string) {
    for (const record of Object.values(db)) {
      record.proLinks = record.proLinks.filter((link) => link.proId !== userId);
    }
  }

  return { methods, exportOf, deleteUser };
}
