import {
  ProfessionSchema,
  ProLinkEndedBySchema,
  ProLinkEventKindSchema,
  PRO_LIMITS,
  type ProfessionalExport,
  type ProfessionalProfile,
  type ProLinkEvent,
  type ProLinkEventKind,
} from '@pt/contracts';
import {
  isLinkCodeLive,
  isPendingLinkLive,
  recordWrongCode,
  sortScopes,
  wrongCodesLeft,
} from '@pt/core';
import { and, asc, eq, inArray, isNull, ne, schema, sql, type Db } from '@pt/db';
import type { ProfessionalRecord, Store, StoredProLink } from '../deps';

const {
  mealItems,
  professionalProfiles,
  proLinkCodes,
  proLinkEvents,
  proLinks,
  profiles,
  workouts,
} = schema;

type ProfessionalRow = typeof professionalProfiles.$inferSelect;
type LinkRow = typeof proLinks.$inferSelect;
type EventRow = typeof proLinkEvents.$inferSelect;
type Reader = Pick<Db, 'select'>;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const OPEN = ne(proLinks.status, 'ended');
const Scopes = ProfessionSchema.array();

function toProfile(row: ProfessionalRow): ProfessionalProfile {
  return {
    professions: sortScopes(Scopes.parse(row.professions)),
    fullName: row.fullName,
    registryBody: row.registryBody,
    registryNumber: row.registryNo,
    country: row.country,
    status: row.status,
    statusReason: row.statusReason,
    requestedAt: row.requestedAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
  };
}

function toLink(row: LinkRow): StoredProLink {
  return {
    id: row.id,
    clientId: row.clientId,
    proId: row.proId,
    status: row.status,
    scopes: sortScopes(Scopes.parse(row.scopes)),
    clientLabel: row.clientLabel,
    consentVersion: row.consentVersion,
    requestedAt: row.createdAt.toISOString(),
    acceptedAt: row.acceptedAt?.toISOString() ?? null,
    lastViewedAt: row.lastViewedAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    endedBy: row.endedBy === null ? null : ProLinkEndedBySchema.parse(row.endedBy),
  };
}

function toEvent(row: EventRow): ProLinkEvent {
  return {
    kind: ProLinkEventKindSchema.parse(row.kind),
    at: row.at.toISOString(),
    scopes: row.detail?.scopes ? sortScopes(Scopes.parse(row.detail.scopes)) : null,
    endedBy: row.detail?.endedBy ? ProLinkEndedBySchema.parse(row.detail.endedBy) : null,
    proposalKind: null,
  };
}

async function addEvent(
  tx: Pick<Db, 'insert'>,
  linkId: string,
  kind: ProLinkEventKind,
  at: Date,
  detail: { scopes?: string[]; endedBy?: string } | null = null,
) {
  await tx.insert(proLinkEvents).values({ linkId, kind, at, detail });
}

/** Events of the same instant in the order of a link's life (an end withdraws proposals first). */
const LIFE_ORDER: readonly ProLinkEventKind[] = [
  'requested',
  'accepted',
  'scope_changed',
  'proposal_sent',
  'proposal_accepted',
  'proposal_rejected',
  'proposal_withdrawn',
  'proposal_expired',
  'ended',
];

/** The history of these links, oldest first, by link id. */
async function loadHistory(db: Reader, linkIds: string[]): Promise<Map<string, ProLinkEvent[]>> {
  const history = new Map<string, ProLinkEvent[]>(linkIds.map((id) => [id, []]));
  if (linkIds.length === 0) return history;
  const rows = await db
    .select()
    .from(proLinkEvents)
    .where(inArray(proLinkEvents.linkId, linkIds))
    .orderBy(asc(proLinkEvents.at));
  const events = rows.map((row) => ({ linkId: row.linkId, event: toEvent(row) }));
  events.sort(
    (a, b) =>
      a.event.at.localeCompare(b.event.at) ||
      LIFE_ORDER.indexOf(a.event.kind) - LIFE_ORDER.indexOf(b.event.kind),
  );
  for (const { linkId, event } of events) history.get(linkId)?.push(event);
  return history;
}

async function hasProfile(db: Reader, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1);
  return row !== undefined;
}

/** A pending link the client never accepted is ended by the system (AC5, D3). */
async function endExpired(tx: Tx, row: LinkRow, at: Date) {
  await tx
    .update(proLinks)
    .set({ status: 'ended', endedAt: at, endedBy: 'system' })
    .where(eq(proLinks.id, row.id));
  await addEvent(tx, row.id, 'ended', at, { endedBy: 'system' });
}

/** A unique index broken by a concurrent write (Postgres 23505), wrapped or not by Drizzle. */
function isUniqueViolation(error: unknown): boolean {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    if ((e as { code?: unknown }).code === '23505') return true;
  }
  return false;
}

/** The professional side and the links of both sides, for "Descargar mis datos" (AC19). */
export async function exportProfessionals(db: Db, userId: string): Promise<ProfessionalExport> {
  const [[profile], [code], asClient, asPro] = await Promise.all([
    db.select().from(professionalProfiles).where(eq(professionalProfiles.userId, userId)),
    db
      .select({ expiresAt: proLinkCodes.expiresAt })
      .from(proLinkCodes)
      .where(eq(proLinkCodes.clientId, userId)),
    db
      .select({ link: proLinks, pro: professionalProfiles })
      .from(proLinks)
      .innerJoin(professionalProfiles, eq(professionalProfiles.userId, proLinks.proId))
      .where(eq(proLinks.clientId, userId))
      .orderBy(asc(proLinks.createdAt)),
    db.select().from(proLinks).where(eq(proLinks.proId, userId)).orderBy(asc(proLinks.createdAt)),
  ]);
  const history = await loadHistory(
    db,
    asClient.map((r) => r.link.id),
  );
  return {
    profile: profile ? toProfile(profile) : null,
    linkCodeExpiresAt: code?.expiresAt.toISOString() ?? null,
    links: asClient.map(({ link, pro }) => {
      const stored = toLink(link);
      const { fullName, professions, registryBody, registryNumber } = toProfile(pro);
      return {
        id: stored.id,
        status: stored.status,
        scopes: stored.scopes,
        professional: { fullName, professions, registryBody, registryNumber },
        requestedAt: stored.requestedAt,
        acceptedAt: stored.acceptedAt,
        consentVersion: stored.consentVersion,
        lastViewedAt: stored.lastViewedAt,
        endedAt: stored.endedAt,
        endedBy: stored.endedBy,
        history: history.get(stored.id) ?? [],
      };
    }),
    clients: asPro.map((row) => {
      const stored = toLink(row);
      return {
        id: stored.id,
        status: stored.status,
        clientLabel: stored.clientLabel,
        scopes: stored.scopes,
        requestedAt: stored.requestedAt,
        acceptedAt: stored.acceptedAt,
        endedAt: stored.endedAt,
        endedBy: stored.endedBy,
      };
    }),
    proposals: [],
    sentProposals: [],
    targetOverride: null,
  };
}

/**
 * Professional accounts (spec 022 part a): the request, the one-time codes, the links and their
 * history. The rules come from `@pt/core`; the transactions keep the limits exact under concurrent
 * requests (a professional's row is locked while a code is redeemed, a client's links while one is
 * accepted or changed).
 */
export function createProStore(
  db: Db,
): Pick<
  Store,
  | 'getProfessional'
  | 'requestProfessional'
  | 'saveLinkCode'
  | 'getLinkCodeExpiry'
  | 'redeemLinkCode'
  | 'listClientLinks'
  | 'setLinkScopes'
  | 'endLink'
  | 'listProLinks'
  | 'getActiveProLink'
  | 'setLinkLabel'
  | 'recordLinkView'
> {
  return {
    async getProfessional(userId): Promise<ProfessionalRecord | null> {
      const [row] = await db
        .select()
        .from(professionalProfiles)
        .where(eq(professionalProfiles.userId, userId));
      if (!row) return null;
      return {
        ...toProfile(row),
        wrongCodes: { count: row.wrongCodes, since: row.wrongCodesSince },
      };
    },

    async requestProfessional(userId, request, at) {
      if (!(await hasProfile(db, userId))) return 'no_profile';
      const values = {
        professions: sortScopes(request.professions),
        fullName: request.fullName,
        registryBody: request.registryBody,
        registryNo: request.registryNumber,
        country: request.country,
        status: 'pending' as const,
        statusReason: null,
        requestedAt: at,
        reviewedAt: null,
      };
      // Only a rejected request is replaced (AC2): the guard holds under concurrent requests too.
      const written = await db
        .insert(professionalProfiles)
        .values({ userId, ...values })
        .onConflictDoUpdate({
          target: professionalProfiles.userId,
          set: values,
          setWhere: eq(professionalProfiles.status, 'rejected'),
        })
        .returning({ userId: professionalProfiles.userId });
      return written.length > 0 ? 'ok' : 'exists';
    },

    async saveLinkCode(clientId, codeHash, expiresAt, at) {
      if (!(await hasProfile(db, clientId))) return 'no_profile';
      const [other] = await db
        .select({ clientId: proLinkCodes.clientId })
        .from(proLinkCodes)
        .where(and(eq(proLinkCodes.codeHash, codeHash), ne(proLinkCodes.clientId, clientId)))
        .limit(1);
      if (other) return 'collision';
      await db
        .insert(proLinkCodes)
        .values({ clientId, codeHash, expiresAt, createdAt: at })
        .onConflictDoUpdate({
          target: proLinkCodes.clientId,
          set: { codeHash, expiresAt, createdAt: at },
        });
      return 'ok';
    },

    async getLinkCodeExpiry(clientId) {
      const [row] = await db
        .select({ expiresAt: proLinkCodes.expiresAt })
        .from(proLinkCodes)
        .where(eq(proLinkCodes.clientId, clientId));
      return row?.expiresAt ?? null;
    },

    async redeemLinkCode(proId, codeHash, clientLabel, at) {
      return db.transaction(async (tx) => {
        const [pro] = await tx
          .select({
            count: professionalProfiles.wrongCodes,
            since: professionalProfiles.wrongCodesSince,
          })
          .from(professionalProfiles)
          .where(eq(professionalProfiles.userId, proId))
          .for('update');
        if (!pro) return 'not_found' as const;
        if (wrongCodesLeft(pro, at) === 0) return 'rate_limited' as const;

        const [code] = await tx
          .select()
          .from(proLinkCodes)
          .where(eq(proLinkCodes.codeHash, codeHash))
          .for('update');
        if (!code || !isLinkCodeLive(code.expiresAt, at) || code.clientId === proId) {
          const next = recordWrongCode(pro, at);
          await tx
            .update(professionalProfiles)
            .set({ wrongCodes: next.count, wrongCodesSince: next.since })
            .where(eq(professionalProfiles.userId, proId));
          return 'not_found' as const;
        }
        const { clientId } = code;
        const useCode = () => tx.delete(proLinkCodes).where(eq(proLinkCodes.clientId, clientId));

        let [open] = await tx
          .select()
          .from(proLinks)
          .where(and(eq(proLinks.clientId, clientId), eq(proLinks.proId, proId), OPEN))
          .for('update');
        if (open?.status === 'pending' && !isPendingLinkLive(open.createdAt, at)) {
          await endExpired(tx, open, at);
          open = undefined;
        }
        if (open) {
          await useCode();
          return { kind: 'linked' as const, link: toLink(open) };
        }

        const links = await tx
          .select({ status: proLinks.status, createdAt: proLinks.createdAt })
          .from(proLinks)
          .where(and(eq(proLinks.proId, proId), OPEN));
        const live = links.filter(
          (l) => l.status === 'active' || isPendingLinkLive(l.createdAt, at),
        ).length;
        // The code is kept: the professional can free a place and enter it again (AC7).
        if (live >= PRO_LIMITS.clientsMax) return 'client_limit' as const;

        const [created] = await tx
          .insert(proLinks)
          .values({ clientId, proId, clientLabel, createdAt: at })
          .returning();
        await addEvent(tx, created!.id, 'requested', at);
        await useCode();
        return { kind: 'linked' as const, link: toLink(created!) };
      });
    },

    async listClientLinks(clientId) {
      const rows = await db
        .select({ link: proLinks, pro: professionalProfiles })
        .from(proLinks)
        .innerJoin(professionalProfiles, eq(professionalProfiles.userId, proLinks.proId))
        .where(and(eq(proLinks.clientId, clientId), OPEN))
        .orderBy(asc(proLinks.createdAt));
      const history = await loadHistory(
        db,
        rows.map((r) => r.link.id),
      );
      return rows.map(({ link, pro }) => {
        const { fullName, professions, registryBody, registryNumber, status } = toProfile(pro);
        return {
          link: toLink(link),
          professional: { fullName, professions, registryBody, registryNumber, status },
          history: history.get(link.id) ?? [],
        };
      });
    },

    async setLinkScopes(clientId, linkId, decide, at) {
      try {
        return await db.transaction(async (tx) => {
          // Every open link of the client is locked: two accepts never take the same scope.
          const open = await tx
            .select()
            .from(proLinks)
            .where(and(eq(proLinks.clientId, clientId), OPEN))
            .orderBy(asc(proLinks.id))
            .for('update');
          const row = open.find((l) => l.id === linkId);
          if (!row) return 'not_found' as const;
          const [pro] = await tx
            .select({
              professions: professionalProfiles.professions,
              status: professionalProfiles.status,
            })
            .from(professionalProfiles)
            .where(eq(professionalProfiles.userId, row.proId));
          if (!pro) return 'not_found' as const;
          const decision = decide({
            link: toLink(row),
            professional: { professions: Scopes.parse(pro.professions), status: pro.status },
            otherActive: open
              .filter((l) => l.id !== linkId && l.status === 'active')
              .map((l) => ({ id: l.id, scopes: Scopes.parse(l.scopes) })),
          });
          if (typeof decision === 'string') return decision;
          const scopes = sortScopes(decision.scopes);
          if (row.status === 'pending') {
            const [updated] = await tx
              .update(proLinks)
              .set({
                status: 'active',
                scopes,
                consentVersion: decision.consentVersion,
                acceptedAt: at,
              })
              .where(eq(proLinks.id, linkId))
              .returning();
            await addEvent(tx, linkId, 'accepted', at, { scopes });
            return toLink(updated!);
          }
          const before = sortScopes(Scopes.parse(row.scopes));
          if (before.join() === scopes.join()) return toLink(row);
          const [updated] = await tx
            .update(proLinks)
            .set({ scopes })
            .where(eq(proLinks.id, linkId))
            .returning();
          await addEvent(tx, linkId, 'scope_changed', at, { scopes });
          return toLink(updated!);
        });
      } catch (error) {
        if (isUniqueViolation(error)) return 'scope_taken';
        throw error;
      }
    },

    async endLink(side, userId, linkId, at) {
      return db.transaction(async (tx) => {
        const owner = side === 'client' ? proLinks.clientId : proLinks.proId;
        const [row] = await tx
          .select()
          .from(proLinks)
          .where(and(eq(proLinks.id, linkId), eq(owner, userId), OPEN))
          .for('update');
        if (!row) return false;
        // Nothing was shared before the client accepted: a refused or withdrawn request goes.
        if (row.status === 'pending') {
          await tx.delete(proLinks).where(eq(proLinks.id, linkId));
          return true;
        }
        await tx
          .update(proLinks)
          .set({ status: 'ended', endedAt: at, endedBy: side })
          .where(eq(proLinks.id, linkId));
        await addEvent(tx, linkId, 'ended', at, { endedBy: side });
        return true;
      });
    },

    async listProLinks(proId) {
      const rows = await db
        .select()
        .from(proLinks)
        .where(and(eq(proLinks.proId, proId), OPEN))
        .orderBy(asc(proLinks.createdAt));
      const links = rows.map(toLink);
      const active = links.filter((l) => l.status === 'active');
      const nutrition = active.filter((l) => l.scopes.includes('nutrition')).map((l) => l.clientId);
      const training = active.filter((l) => l.scopes.includes('training')).map((l) => l.clientId);
      const [meals, sessions] = await Promise.all([
        nutrition.length === 0
          ? []
          : db
              .select({ userId: mealItems.userId, last: sql<string>`max(${mealItems.localDate})` })
              .from(mealItems)
              .where(and(inArray(mealItems.userId, nutrition), isNull(mealItems.deletedAt)))
              .groupBy(mealItems.userId),
        training.length === 0
          ? []
          : db
              .select({ userId: workouts.userId, last: sql<string>`max(${workouts.localDate})` })
              .from(workouts)
              .where(and(inArray(workouts.userId, training), isNull(workouts.deletedAt)))
              .groupBy(workouts.userId),
      ]);
      const lastMeal = new Map(meals.map((r) => [r.userId, r.last]));
      const lastSession = new Map(sessions.map((r) => [r.userId, r.last]));
      return links.map((link) => {
        if (link.status !== 'active') return { link, lastLogDate: null };
        const days = [
          link.scopes.includes('nutrition') ? lastMeal.get(link.clientId) : undefined,
          link.scopes.includes('training') ? lastSession.get(link.clientId) : undefined,
        ].filter((d): d is string => typeof d === 'string');
        return { link, lastLogDate: days.sort().at(-1) ?? null };
      });
    },

    async getActiveProLink(proId, clientId) {
      const [row] = await db
        .select()
        .from(proLinks)
        .where(
          and(
            eq(proLinks.proId, proId),
            eq(proLinks.clientId, clientId),
            eq(proLinks.status, 'active'),
          ),
        );
      return row ? toLink(row) : null;
    },

    async setLinkLabel(proId, linkId, clientLabel) {
      const [row] = await db
        .update(proLinks)
        .set({ clientLabel })
        .where(and(eq(proLinks.id, linkId), eq(proLinks.proId, proId), OPEN))
        .returning();
      return row ? toLink(row) : null;
    },

    async recordLinkView(linkId, at) {
      await db.update(proLinks).set({ lastViewedAt: at }).where(eq(proLinks.id, linkId));
    },
  };
}
