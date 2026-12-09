import {
  ProfessionSchema,
  ProLinkEndedBySchema,
  ProLinkEventKindSchema,
  ProposalContentSchema,
  ProposalKindSchema,
  PRO_LIMITS,
  type ProfessionalExport,
  type ProfessionalProfile,
  type ProLinkEvent,
  type ProLinkEventKind,
  type ProposalKind,
  type ProScope,
} from '@pt/contracts';
import {
  isLinkCodeLive,
  isPendingLinkLive,
  pendingProposalsLeft,
  proposalScopes,
  recordWrongCode,
  routineProposalStale,
  sortScopes,
  wrongCodesLeft,
} from '@pt/core';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  ne,
  or,
  schema,
  sql,
  type Db,
  type SQL,
} from '@pt/db';
import type {
  ClientProposalRecord,
  ProfessionalRecord,
  ProposalAcceptRefusal,
  ProposalApplication,
  Store,
  StoredProLink,
  StoredProposal,
  StoredTargetOverride,
} from '../deps';
import { writeMealItemsIn, writeWorkoutsIn } from './plan-store';
import { writeProgramIn } from './training-store';
import { toClientProposal, toProProposal, toTargetOverride } from '../proposal-views';

const {
  mealItems,
  professionalProfiles,
  proLinkCodes,
  proLinkEvents,
  proLinks,
  proProposals,
  profiles,
  targetOverrides,
  workoutPrograms,
  workouts,
} = schema;

type ProfessionalRow = typeof professionalProfiles.$inferSelect;
type LinkRow = typeof proLinks.$inferSelect;
type EventRow = typeof proLinkEvents.$inferSelect;
type ProposalRow = typeof proProposals.$inferSelect;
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
    proposalKind: row.detail?.proposalKind
      ? ProposalKindSchema.parse(row.detail.proposalKind)
      : null,
  };
}

async function addEvent(
  tx: Pick<Db, 'insert'>,
  linkId: string,
  kind: ProLinkEventKind,
  at: Date,
  detail: { scopes?: string[]; endedBy?: string; proposalKind?: ProposalKind } | null = null,
) {
  await tx.insert(proLinkEvents).values({ linkId, kind, at, detail });
}

function toProposal(row: ProposalRow): StoredProposal {
  return {
    id: row.id,
    linkId: row.linkId,
    clientId: row.clientId,
    proId: row.proId,
    status: row.status,
    note: row.note,
    content: ProposalContentSchema.parse(row.payload),
    lastDate: row.lastDate,
    sentAt: row.sentAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    reason: row.reason,
  };
}

/**
 * The pending proposals matching `where` past their days (a plan whose last day is before the
 * client's today, D34) or their time are `expired`, each with its event (AC18, D3). A routine or
 * targets proposal expired when its time came; a plan when it is found.
 */
async function expireIn(tx: Tx, where: SQL | undefined, today: string, at: Date) {
  const expired = await tx
    .update(proProposals)
    .set({
      status: 'expired',
      decidedAt: sql`coalesce(${proProposals.expiresAt}, ${at.toISOString()}::timestamptz)`,
    })
    .where(
      and(
        where,
        eq(proProposals.status, 'pending'),
        or(
          and(eq(proProposals.kind, 'plan'), sql`${proProposals.lastDate} < ${today}`),
          and(
            ne(proProposals.kind, 'plan'),
            sql`${proProposals.expiresAt} <= ${at.toISOString()}::timestamptz`,
          ),
        ),
      ),
    )
    .returning({
      linkId: proProposals.linkId,
      kind: proProposals.kind,
      at: proProposals.decidedAt,
    });
  for (const row of expired) {
    if (row.linkId) {
      await addEvent(tx, row.linkId, 'proposal_expired', row.at ?? at, { proposalKind: row.kind });
    }
  }
}

/**
 * The pending proposals of a link that need a scope it no longer holds are withdrawn (an ended link
 * holds none): the professional can no longer stand behind them, and the client cannot accept them.
 */
async function withdrawOutOfScope(tx: Tx, linkId: string, scopes: readonly ProScope[], at: Date) {
  const pending = await tx
    .select({ id: proProposals.id, kind: proProposals.kind, payload: proProposals.payload })
    .from(proProposals)
    .where(and(eq(proProposals.linkId, linkId), eq(proProposals.status, 'pending')));
  const out = pending.filter(
    (p) => !proposalScopes(ProposalContentSchema.parse(p.payload)).every((s) => scopes.includes(s)),
  );
  if (out.length === 0) return;
  await tx
    .update(proProposals)
    .set({ status: 'withdrawn', decidedAt: at })
    .where(
      inArray(
        proProposals.id,
        out.map((p) => p.id),
      ),
    );
  for (const p of out)
    await addEvent(tx, linkId, 'proposal_withdrawn', at, { proposalKind: p.kind });
}

/** Rolls back an accept that cannot be applied after part of it was written. */
class AcceptRefused extends Error {
  constructor(readonly refusal: ProposalAcceptRefusal) {
    super(refusal);
  }
}

/**
 * What accepting writes, inside the decision's transaction (AC15–AC17): the plan's rows marked with
 * the proposal; the routine, unless the client changed it since its base (`stale`), recorded after
 * the one it replaces; the targets as the client's override.
 */
async function applyProposal(
  tx: Tx,
  clientId: string,
  proposalId: string,
  application: ProposalApplication,
  at: Date,
) {
  switch (application.kind) {
    case 'plan': {
      const { mealItems: meals, workouts: sessions } = application.changes;
      const items = await writeMealItemsIn(tx, clientId, meals.upserts, meals.deletes);
      const planned = await writeWorkoutsIn(tx, clientId, sessions.upserts, sessions.deletes);
      if (items === 'id_taken' || planned === 'id_taken') throw new AcceptRefused('id_taken');
      return;
    }
    case 'routine': {
      const [current] = await tx
        .select({ id: workoutPrograms.id, recordedAt: workoutPrograms.recordedAt })
        .from(workoutPrograms)
        .where(and(eq(workoutPrograms.userId, clientId), isNull(workoutPrograms.deletedAt)))
        .for('update');
      const live = current && { id: current.id, recordedAt: current.recordedAt.toISOString() };
      if (routineProposalStale(application.base, live ?? null)) throw new AcceptRefused('stale');
      // The later write wins (spec 010 AC22): after the routine it replaces, even if that one was
      // written by a device whose clock is ahead.
      const after = Math.max(at.getTime(), (current?.recordedAt.getTime() ?? 0) + 1);
      const program = { ...application.program, recordedAt: new Date(after).toISOString() };
      const conflict = await writeProgramIn(tx, clientId, program);
      if (conflict) throw new AcceptRefused(conflict);
      return;
    }
    case 'targets': {
      const values = {
        ...application.targets,
        proposalId,
        setAt: at,
        suspendedAt: null,
        removedAt: null,
      };
      await tx
        .insert(targetOverrides)
        .values({ userId: clientId, ...values })
        .onConflictDoUpdate({ target: targetOverrides.userId, set: values });
      return;
    }
  }
}

/** The client's proposals with who sent them (`where` on the proposals), newest first. */
async function loadClientProposals(
  db: Reader,
  where: SQL | undefined,
): Promise<ClientProposalRecord[]> {
  const rows = await db
    .select({ proposal: proProposals, pro: professionalProfiles })
    .from(proProposals)
    .leftJoin(professionalProfiles, eq(professionalProfiles.userId, proProposals.proId))
    .where(where)
    .orderBy(desc(proProposals.sentAt));
  return rows.map(({ proposal, pro }) => ({
    proposal: toProposal(proposal),
    professional: pro
      ? (({ fullName, professions, status }) => ({ fullName, professions, status }))(toProfile(pro))
      : null,
  }));
}

/** The client's override with who proposed it (AC17, AC19); null when they never had one. */
async function loadTargetOverride(
  db: Reader,
  userId: string,
): Promise<StoredTargetOverride | null> {
  const [row] = await db
    .select({
      override: targetOverrides,
      proId: proProposals.proId,
      professionalName: professionalProfiles.fullName,
      linkStatus: proLinks.status,
      linkScopes: proLinks.scopes,
    })
    .from(targetOverrides)
    .leftJoin(proProposals, eq(proProposals.id, targetOverrides.proposalId))
    .leftJoin(professionalProfiles, eq(professionalProfiles.userId, proProposals.proId))
    .leftJoin(proLinks, eq(proLinks.id, proProposals.linkId))
    .where(eq(targetOverrides.userId, userId));
  if (!row) return null;
  const { override } = row;
  return {
    kcal: override.kcal,
    proteinG: override.proteinG,
    carbsG: override.carbsG,
    fatG: override.fatG,
    proposalId: override.proposalId,
    setAt: override.setAt.toISOString(),
    suspendedAt: override.suspendedAt?.toISOString() ?? null,
    removedAt: override.removedAt?.toISOString() ?? null,
    proId: row.proId ?? null,
    professionalName: row.professionalName ?? null,
    // The nutritionist still holds the nutrition scope of an active link.
    linkActive:
      row.linkStatus === 'active' && Scopes.parse(row.linkScopes ?? []).includes('nutrition'),
  };
}

/** Sent from `since` on, or still pending. */
const recentOrPending = (since: Date) =>
  or(gte(proProposals.sentAt, since), eq(proProposals.status, 'pending'));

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
  const [history, received, sent, override] = await Promise.all([
    loadHistory(
      db,
      asClient.map((r) => r.link.id),
    ),
    loadClientProposals(db, eq(proProposals.clientId, userId)),
    db
      .select()
      .from(proProposals)
      .where(eq(proProposals.proId, userId))
      .orderBy(asc(proProposals.sentAt)),
    loadTargetOverride(db, userId),
  ]);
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
    proposals: received.reverse().map(toClientProposal),
    sentProposals: sent.map((row) => toProProposal(toProposal(row))),
    targetOverride: override && toTargetOverride(override),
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
  | 'createProposal'
  | 'expireProposals'
  | 'listClientProposals'
  | 'listProProposals'
  | 'getClientProposal'
  | 'getProProposal'
  | 'acceptProposal'
  | 'closeProposal'
  | 'getTargetOverride'
  | 'suspendTargetOverride'
  | 'removeTargetOverride'
  | 'deleteUnacceptedProposals'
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
          await withdrawOutOfScope(tx, linkId, scopes, at);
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
        await withdrawOutOfScope(tx, linkId, [], at);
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

    async createProposal(write, at) {
      return db.transaction(async (tx) => {
        const [link] = await tx
          .select({ id: proLinks.id, scopes: proLinks.scopes })
          .from(proLinks)
          .where(
            and(
              eq(proLinks.id, write.linkId),
              eq(proLinks.proId, write.proId),
              eq(proLinks.clientId, write.clientId),
              eq(proLinks.status, 'active'),
            ),
          )
          .for('update');
        if (!link) return 'not_found' as const;
        const held = Scopes.parse(link.scopes);
        if (!write.scopes.every((s) => held.includes(s))) return 'not_found' as const;
        await expireIn(tx, eq(proProposals.linkId, link.id), write.today, at);
        const [pending] = await tx
          .select({ n: count() })
          .from(proProposals)
          .where(and(eq(proProposals.linkId, link.id), eq(proProposals.status, 'pending')));
        if (pendingProposalsLeft(pending?.n ?? 0) === 0) return 'proposals_limit' as const;
        const [row] = await tx
          .insert(proProposals)
          .values({
            linkId: link.id,
            clientId: write.clientId,
            proId: write.proId,
            kind: write.content.kind,
            payload: write.content,
            note: write.note,
            firstDate: write.firstDate,
            lastDate: write.lastDate,
            expiresAt: write.expiresAt,
            sentAt: at,
          })
          .returning();
        await addEvent(tx, link.id, 'proposal_sent', at, { proposalKind: write.content.kind });
        return toProposal(row!);
      });
    },

    async expireProposals(clientId, today, at) {
      await db.transaction((tx) => expireIn(tx, eq(proProposals.clientId, clientId), today, at));
    },

    async listClientProposals(clientId, since) {
      return loadClientProposals(
        db,
        and(eq(proProposals.clientId, clientId), recentOrPending(since)),
      );
    },

    async listProProposals(proId, clientId, since) {
      const rows = await db
        .select()
        .from(proProposals)
        .where(
          and(
            eq(proProposals.proId, proId),
            eq(proProposals.clientId, clientId),
            recentOrPending(since),
          ),
        )
        .orderBy(desc(proProposals.sentAt));
      return rows.map(toProposal);
    },

    async getClientProposal(clientId, id) {
      const [record] = await loadClientProposals(
        db,
        and(eq(proProposals.id, id), eq(proProposals.clientId, clientId)),
      );
      return record ?? null;
    },

    async getProProposal(proId, id) {
      const [row] = await db
        .select()
        .from(proProposals)
        .where(and(eq(proProposals.id, id), eq(proProposals.proId, proId)));
      return row ? toProposal(row) : null;
    },

    async acceptProposal(clientId, id, application, at) {
      try {
        return await db.transaction(async (tx) => {
          const [row] = await tx
            .select()
            .from(proProposals)
            .where(and(eq(proProposals.id, id), eq(proProposals.clientId, clientId)))
            .for('update');
          if (!row) return 'not_found' as const;
          if (row.status !== 'pending') return 'proposal_decided' as const;
          if (row.kind !== application.kind) throw new Error('a proposal applied as another kind');
          await applyProposal(tx, clientId, id, application, at);
          const [updated] = await tx
            .update(proProposals)
            .set({ status: 'accepted', decidedAt: at })
            .where(eq(proProposals.id, id))
            .returning();
          if (row.linkId) {
            await addEvent(tx, row.linkId, 'proposal_accepted', at, { proposalKind: row.kind });
          }
          return toProposal(updated!);
        });
      } catch (error) {
        if (error instanceof AcceptRefused) return error.refusal;
        throw error;
      }
    },

    async getTargetOverride(userId) {
      return loadTargetOverride(db, userId);
    },

    async suspendTargetOverride(userId, at) {
      await db
        .update(targetOverrides)
        .set({ suspendedAt: at })
        .where(and(eq(targetOverrides.userId, userId), isNull(targetOverrides.suspendedAt)));
    },

    async removeTargetOverride(userId, at) {
      const removed = await db
        .update(targetOverrides)
        .set({ removedAt: at })
        .where(and(eq(targetOverrides.userId, userId), isNull(targetOverrides.removedAt)))
        .returning({ userId: targetOverrides.userId });
      return removed.length > 0;
    },

    async deleteUnacceptedProposals(proId) {
      await db
        .delete(proProposals)
        .where(and(eq(proProposals.proId, proId), ne(proProposals.status, 'accepted')));
    },

    async closeProposal(side, userId, id, reason, at) {
      return db.transaction(async (tx) => {
        const owner = side === 'client' ? proProposals.clientId : proProposals.proId;
        const [row] = await tx
          .select()
          .from(proProposals)
          .where(and(eq(proProposals.id, id), eq(owner, userId)))
          .for('update');
        if (!row) return 'not_found' as const;
        if (row.status !== 'pending') return 'proposal_decided' as const;
        const byClient = side === 'client';
        const [updated] = await tx
          .update(proProposals)
          .set({
            status: byClient ? 'rejected' : 'withdrawn',
            decidedAt: at,
            reason: byClient ? reason : null,
          })
          .where(eq(proProposals.id, id))
          .returning();
        if (row.linkId) {
          const kind = byClient ? 'proposal_rejected' : 'proposal_withdrawn';
          await addEvent(tx, row.linkId, kind, at, { proposalKind: row.kind });
        }
        return toProposal(updated!);
      });
    },
  };
}
