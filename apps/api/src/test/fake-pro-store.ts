import {
  PRO_LIMITS,
  type ProfessionalExport,
  type ProfessionalRequest,
  type ProLinkEvent,
  type ProLinkEventKind,
  type Program,
  type ProposalKind,
  type ProposedTargets,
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
  type PlanChanges,
} from '@pt/core';
import { randomUUID } from 'node:crypto';
import { toClientProposal, toProProposal, toTargetOverride } from '../proposal-views';
import type {
  ClientLinkRecord,
  ClientProposalRecord,
  ProgramWriteConflict,
  ProposalAcceptRefusal,
  ProposalApplication,
  ProposalWrite,
  StoredProposal,
  StoredTargetOverride,
  LinkScopeDecision,
  LinkScopeRefusal,
  LinkScopeState,
  ProfessionalRecord,
  ProLinkRecord,
  RedeemResult,
  StoredProLink,
} from '../deps';

/** What the professional data needs from the rest of the fake store. */
export interface FakeProHost {
  hasProfile(userId: string): boolean;
  /** The last live meal item's and workout's day of a user, or null. */
  lastMealDate(userId: string): string | null;
  lastWorkoutDate(userId: string): string | null;
  /** The plan's bulk writes of an accepted proposal (spec 022 AC15). */
  writePlan(userId: string, changes: PlanChanges): 'id_taken' | null;
  /** The user's live routine, its id and time of write, or null. */
  liveProgram(userId: string): { id: string; recordedAt: string } | null;
  writeProgram(userId: string, program: Program): Promise<Program | null | ProgramWriteConflict>;
}

/** A client's override as stored (spec 022 AC17). */
export interface FakeTargetOverride extends ProposedTargets {
  proposalId: string | null;
  setAt: string;
  suspendedAt: string | null;
  removedAt: string | null;
}

/** In-memory professional accounts (spec 022), same semantics as `store/pro-store.ts`. */
export class FakeProStore {
  readonly professionals = new Map<string, ProfessionalRecord>();
  /** One live code per client: its hash and expiry. */
  readonly codes = new Map<string, { codeHash: string; expiresAt: Date }>();
  links: StoredProLink[] = [];
  events: (ProLinkEvent & { linkId: string })[] = [];
  proposals: StoredProposal[] = [];
  readonly overrides = new Map<string, FakeTargetOverride>();

  constructor(private readonly host: FakeProHost) {}

  /** What the auth admin's cascade removes with an account (AC20). */
  deleteUser(userId: string) {
    this.professionals.delete(userId);
    this.codes.delete(userId);
    const gone = new Set(
      this.links.filter((l) => l.clientId === userId || l.proId === userId).map((l) => l.id),
    );
    this.links = this.links.filter((l) => !gone.has(l.id));
    this.events = this.events.filter((e) => !gone.has(e.linkId));
    // The client's proposals and override go; a professional's keep only the client's side (D30).
    this.proposals = this.proposals.filter((p) => p.clientId !== userId);
    for (const p of this.proposals) {
      if (p.linkId && gone.has(p.linkId)) p.linkId = null;
      if (p.proId === userId) p.proId = null;
    }
    this.overrides.delete(userId);
  }

  /** `pro:review` as the human runs it, for tests. */
  review(userId: string, status: ProfessionalRecord['status'], reason: string | null = null) {
    const pro = this.professionals.get(userId);
    if (!pro) throw new Error('no professional request');
    pro.status = status;
    pro.statusReason = reason;
  }

  private addEvent(
    linkId: string,
    kind: ProLinkEventKind,
    at: Date,
    detail: Pick<ProLinkEvent, 'scopes' | 'endedBy'> = { scopes: null, endedBy: null },
  ) {
    this.events.push({ linkId, kind, at: at.toISOString(), proposalKind: null, ...detail });
  }

  private history(linkId: string): ProLinkEvent[] {
    return this.events
      .filter((e) => e.linkId === linkId)
      .map(({ linkId: _, ...event }) => structuredClone(event));
  }

  private open(predicate: (link: StoredProLink) => boolean) {
    return this.links.filter((l) => l.status !== 'ended' && predicate(l));
  }

  async getProfessional(userId: string) {
    const pro = this.professionals.get(userId);
    return pro ? structuredClone(pro) : null;
  }

  async requestProfessional(userId: string, request: ProfessionalRequest, at: Date) {
    if (!this.host.hasProfile(userId)) return 'no_profile' as const;
    const stored = this.professionals.get(userId);
    if (stored && stored.status !== 'rejected') return 'exists' as const;
    this.professionals.set(userId, {
      professions: sortScopes(request.professions),
      fullName: request.fullName,
      registryBody: request.registryBody,
      registryNumber: request.registryNumber,
      country: request.country,
      status: 'pending',
      statusReason: null,
      requestedAt: at.toISOString(),
      reviewedAt: null,
      wrongCodes: stored?.wrongCodes ?? { count: 0, since: null },
    });
    return 'ok' as const;
  }

  async saveLinkCode(clientId: string, codeHash: string, expiresAt: Date, _at?: Date) {
    if (!this.host.hasProfile(clientId)) return 'no_profile' as const;
    for (const [other, code] of this.codes) {
      if (other !== clientId && code.codeHash === codeHash) return 'collision' as const;
    }
    this.codes.set(clientId, { codeHash, expiresAt });
    return 'ok' as const;
  }

  async getLinkCodeExpiry(clientId: string) {
    return this.codes.get(clientId)?.expiresAt ?? null;
  }

  async redeemLinkCode(
    proId: string,
    codeHash: string,
    clientLabel: string,
    at: Date,
  ): Promise<RedeemResult> {
    const pro = this.professionals.get(proId);
    if (!pro) return 'not_found';
    if (wrongCodesLeft(pro.wrongCodes, at) === 0) return 'rate_limited';
    const entry = [...this.codes].find(([, code]) => code.codeHash === codeHash);
    if (!entry || !isLinkCodeLive(entry[1].expiresAt, at) || entry[0] === proId) {
      pro.wrongCodes = recordWrongCode(pro.wrongCodes, at);
      return 'not_found';
    }
    const clientId = entry[0];
    let [open] = this.open((l) => l.clientId === clientId && l.proId === proId);
    if (open?.status === 'pending' && !isPendingLinkLive(new Date(open.requestedAt), at)) {
      open.status = 'ended';
      open.endedAt = at.toISOString();
      open.endedBy = 'system';
      this.addEvent(open.id, 'ended', at, { scopes: null, endedBy: 'system' });
      open = undefined;
    }
    if (open) {
      this.codes.delete(clientId);
      return { kind: 'linked', link: structuredClone(open) };
    }
    const live = this.open(
      (l) =>
        l.proId === proId &&
        (l.status === 'active' || isPendingLinkLive(new Date(l.requestedAt), at)),
    ).length;
    if (live >= PRO_LIMITS.clientsMax) return 'client_limit';
    const link: StoredProLink = {
      id: randomUUID(),
      clientId,
      proId,
      status: 'pending',
      scopes: [],
      clientLabel,
      consentVersion: null,
      requestedAt: at.toISOString(),
      acceptedAt: null,
      lastViewedAt: null,
      endedAt: null,
      endedBy: null,
    };
    this.links.push(link);
    this.addEvent(link.id, 'requested', at);
    this.codes.delete(clientId);
    return { kind: 'linked', link: structuredClone(link) };
  }

  private linkedProfessional(proId: string) {
    const pro = this.professionals.get(proId);
    if (!pro) throw new Error('a link without its professional');
    const { fullName, professions, registryBody, registryNumber, status } = pro;
    return { fullName, professions, registryBody, registryNumber, status };
  }

  async listClientLinks(clientId: string): Promise<ClientLinkRecord[]> {
    return this.open((l) => l.clientId === clientId).map((link) => ({
      link: structuredClone(link),
      professional: this.linkedProfessional(link.proId),
      history: this.history(link.id),
    }));
  }

  async setLinkScopes(
    clientId: string,
    linkId: string,
    decide: (state: LinkScopeState) => LinkScopeDecision,
    at: Date,
  ): Promise<StoredProLink | LinkScopeRefusal> {
    const open = this.open((l) => l.clientId === clientId);
    const link = open.find((l) => l.id === linkId);
    if (!link) return 'not_found';
    const pro = this.professionals.get(link.proId);
    if (!pro) return 'not_found';
    const decision = decide({
      link: structuredClone(link),
      professional: { professions: [...pro.professions], status: pro.status },
      otherActive: open
        .filter((l) => l.id !== linkId && l.status === 'active')
        .map((l) => ({ id: l.id, scopes: [...l.scopes] })),
    });
    if (typeof decision === 'string') return decision;
    const scopes = sortScopes(decision.scopes);
    // The partial unique indexes of the database: one active link per client and scope.
    const taken = open.some(
      (l) => l.id !== linkId && l.status === 'active' && l.scopes.some((s) => scopes.includes(s)),
    );
    if (taken) return 'scope_taken';
    if (link.status === 'pending') {
      Object.assign(link, {
        status: 'active',
        scopes,
        consentVersion: decision.consentVersion,
        acceptedAt: at.toISOString(),
      });
      this.addEvent(linkId, 'accepted', at, { scopes, endedBy: null });
    } else if (link.scopes.join() !== scopes.join()) {
      link.scopes = scopes;
      this.addEvent(linkId, 'scope_changed', at, { scopes, endedBy: null });
      this.withdrawOutOfScope(linkId, scopes, at);
    }
    return structuredClone(link);
  }

  async endLink(side: 'client' | 'pro', userId: string, linkId: string, at: Date) {
    const [link] = this.open(
      (l) => l.id === linkId && (side === 'client' ? l.clientId : l.proId) === userId,
    );
    if (!link) return false;
    if (link.status === 'pending') {
      this.links = this.links.filter((l) => l.id !== linkId);
      this.events = this.events.filter((e) => e.linkId !== linkId);
      return true;
    }
    link.status = 'ended';
    link.endedAt = at.toISOString();
    link.endedBy = side;
    this.withdrawOutOfScope(linkId, [], at);
    this.addEvent(linkId, 'ended', at, { scopes: null, endedBy: side });
    return true;
  }

  async listProLinks(proId: string): Promise<ProLinkRecord[]> {
    return this.open((l) => l.proId === proId).map((link) => {
      if (link.status !== 'active') return { link: structuredClone(link), lastLogDate: null };
      const days = [
        link.scopes.includes('nutrition') ? this.host.lastMealDate(link.clientId) : null,
        link.scopes.includes('training') ? this.host.lastWorkoutDate(link.clientId) : null,
      ].filter((d): d is string => d !== null);
      return { link: structuredClone(link), lastLogDate: days.sort().at(-1) ?? null };
    });
  }

  async getActiveProLink(proId: string, clientId: string) {
    const link = this.links.find(
      (l) => l.proId === proId && l.clientId === clientId && l.status === 'active',
    );
    return link ? structuredClone(link) : null;
  }

  async setLinkLabel(proId: string, linkId: string, clientLabel: string) {
    const [link] = this.open((l) => l.id === linkId && l.proId === proId);
    if (!link) return null;
    link.clientLabel = clientLabel;
    return structuredClone(link);
  }

  async recordLinkView(linkId: string, at: Date) {
    const link = this.links.find((l) => l.id === linkId);
    if (link) link.lastViewedAt = at.toISOString();
  }

  // ── Proposals (spec 022 part b) ───────────────────────────────────────────────────────────────

  private stored(p: StoredProposal): StoredProposal {
    return structuredClone(p);
  }

  /** The pending proposals matching `match` past their days or time are expired, with their event. */
  private expireWhere(match: (p: StoredProposal) => boolean, today: string, at: Date) {
    for (const p of this.proposals) {
      if (p.status !== 'pending' || !match(p)) continue;
      const kind = p.content.kind;
      const past =
        kind === 'plan'
          ? p.lastDate !== null && p.lastDate < today
          : p.expiresAt !== null && Date.parse(p.expiresAt) <= at.getTime();
      if (!past) continue;
      p.status = 'expired';
      p.decidedAt = p.expiresAt ?? at.toISOString();
      if (p.linkId)
        this.addProposalEvent(p.linkId, 'proposal_expired', new Date(p.decidedAt), kind);
    }
  }

  private addProposalEvent(
    linkId: string,
    kind: ProLinkEventKind,
    at: Date,
    proposalKind: ProposalKind,
  ) {
    this.events.push({
      linkId,
      kind,
      at: at.toISOString(),
      scopes: null,
      endedBy: null,
      proposalKind,
    });
  }

  /** The pending proposals of a link needing a scope it no longer holds are withdrawn. */
  private withdrawOutOfScope(linkId: string, scopes: readonly ProScope[], at: Date) {
    for (const p of this.proposals) {
      if (p.linkId !== linkId || p.status !== 'pending') continue;
      if (proposalScopes(p.content).every((s) => scopes.includes(s))) continue;
      p.status = 'withdrawn';
      p.decidedAt = at.toISOString();
      this.addProposalEvent(linkId, 'proposal_withdrawn', at, p.content.kind);
    }
  }

  private clientRecord(p: StoredProposal): ClientProposalRecord {
    const pro = p.proId ? this.professionals.get(p.proId) : undefined;
    return {
      proposal: this.stored(p),
      professional: pro
        ? { fullName: pro.fullName, professions: [...pro.professions], status: pro.status }
        : null,
    };
  }

  private newestFirst(list: StoredProposal[]) {
    return [...list].sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  }

  async createProposal(
    write: ProposalWrite,
    at: Date,
  ): Promise<StoredProposal | 'not_found' | 'proposals_limit'> {
    const link = this.links.find(
      (l) =>
        l.id === write.linkId &&
        l.proId === write.proId &&
        l.clientId === write.clientId &&
        l.status === 'active',
    );
    if (!link || !write.scopes.every((s) => link.scopes.includes(s))) return 'not_found';
    this.expireWhere((p) => p.linkId === link.id, write.today, at);
    const pending = this.proposals.filter((p) => p.linkId === link.id && p.status === 'pending');
    if (pendingProposalsLeft(pending.length) === 0) return 'proposals_limit';
    const proposal: StoredProposal = {
      id: randomUUID(),
      linkId: link.id,
      clientId: write.clientId,
      proId: write.proId,
      status: 'pending',
      note: write.note,
      content: structuredClone(write.content),
      lastDate: write.lastDate,
      sentAt: at.toISOString(),
      expiresAt: write.expiresAt?.toISOString() ?? null,
      decidedAt: null,
      reason: null,
    };
    this.proposals.push(proposal);
    this.addProposalEvent(link.id, 'proposal_sent', at, write.content.kind);
    return this.stored(proposal);
  }

  async expireProposals(clientId: string, today: string, at: Date) {
    this.expireWhere((p) => p.clientId === clientId, today, at);
  }

  async listClientProposals(clientId: string, since: Date) {
    const listed = this.proposals.filter(
      (p) =>
        p.clientId === clientId &&
        (Date.parse(p.sentAt) >= since.getTime() || p.status === 'pending'),
    );
    return this.newestFirst(listed).map((p) => this.clientRecord(p));
  }

  async listProProposals(proId: string, clientId: string, since: Date) {
    const listed = this.proposals.filter(
      (p) =>
        p.proId === proId &&
        p.clientId === clientId &&
        (Date.parse(p.sentAt) >= since.getTime() || p.status === 'pending'),
    );
    return this.newestFirst(listed).map((p) => this.stored(p));
  }

  async getClientProposal(clientId: string, id: string) {
    const p = this.proposals.find((q) => q.id === id && q.clientId === clientId);
    return p ? this.clientRecord(p) : null;
  }

  async getProProposal(proId: string, id: string) {
    const p = this.proposals.find((q) => q.id === id && q.proId === proId);
    return p ? this.stored(p) : null;
  }

  async acceptProposal(
    clientId: string,
    id: string,
    application: ProposalApplication,
    at: Date,
  ): Promise<StoredProposal | ProposalAcceptRefusal> {
    const p = this.proposals.find((q) => q.id === id && q.clientId === clientId);
    if (!p) return 'not_found';
    if (p.status !== 'pending') return 'proposal_decided';
    if (p.content.kind !== application.kind) throw new Error('a proposal applied as another kind');
    switch (application.kind) {
      case 'plan': {
        if (this.host.writePlan(clientId, application.changes) === 'id_taken') return 'id_taken';
        break;
      }
      case 'routine': {
        const current = this.host.liveProgram(clientId);
        if (routineProposalStale(application.base, current)) return 'stale';
        const after = Math.max(at.getTime(), current ? Date.parse(current.recordedAt) + 1 : 0);
        const program = { ...application.program, recordedAt: new Date(after).toISOString() };
        const written = await this.host.writeProgram(clientId, program);
        if (written === 'id_taken' || written === 'program_exists') return written;
        break;
      }
      case 'targets': {
        this.overrides.set(clientId, {
          ...application.targets,
          proposalId: id,
          setAt: at.toISOString(),
          suspendedAt: null,
          removedAt: null,
        });
        break;
      }
    }
    p.status = 'accepted';
    p.decidedAt = at.toISOString();
    if (p.linkId) this.addProposalEvent(p.linkId, 'proposal_accepted', at, p.content.kind);
    return this.stored(p);
  }

  async closeProposal(
    side: 'client' | 'pro',
    userId: string,
    id: string,
    reason: string | null,
    at: Date,
  ): Promise<StoredProposal | 'not_found' | 'proposal_decided'> {
    const p = this.proposals.find(
      (q) => q.id === id && (side === 'client' ? q.clientId : q.proId) === userId,
    );
    if (!p) return 'not_found';
    if (p.status !== 'pending') return 'proposal_decided';
    const byClient = side === 'client';
    p.status = byClient ? 'rejected' : 'withdrawn';
    p.decidedAt = at.toISOString();
    p.reason = byClient ? reason : null;
    if (p.linkId) {
      const kind = byClient ? 'proposal_rejected' : 'proposal_withdrawn';
      this.addProposalEvent(p.linkId, kind, at, p.content.kind);
    }
    return this.stored(p);
  }

  getTargetOverride(userId: string): Promise<StoredTargetOverride | null> {
    const o = this.overrides.get(userId);
    if (!o) return Promise.resolve(null);
    const p = this.proposals.find((x) => x.id === o.proposalId);
    const pro = p?.proId ? this.professionals.get(p.proId) : undefined;
    const link = p?.linkId ? this.links.find((l) => l.id === p.linkId) : undefined;
    return Promise.resolve({
      ...structuredClone(o),
      proId: p?.proId ?? null,
      professionalName: pro?.fullName ?? null,
      linkActive: link?.status === 'active' && link.scopes.includes('nutrition'),
    });
  }

  suspendTargetOverride(userId: string, at: Date): Promise<void> {
    const o = this.overrides.get(userId);
    if (o && o.suspendedAt === null) o.suspendedAt = at.toISOString();
    return Promise.resolve();
  }

  removeTargetOverride(userId: string, at: Date): Promise<boolean> {
    const o = this.overrides.get(userId);
    if (!o || o.removedAt !== null) return Promise.resolve(false);
    o.removedAt = at.toISOString();
    return Promise.resolve(true);
  }

  deleteUnacceptedProposals(proId: string): Promise<void> {
    this.proposals = this.proposals.filter((p) => p.proId !== proId || p.status === 'accepted');
    return Promise.resolve();
  }

  async export(userId: string): Promise<ProfessionalExport> {
    const override = await this.getTargetOverride(userId);
    const oldestFirst = (list: StoredProposal[]) =>
      [...list].sort((a, b) => a.sentAt.localeCompare(b.sentAt));
    const pro = this.professionals.get(userId);
    const code = this.codes.get(userId);
    const byRequest = (a: StoredProLink, b: StoredProLink) =>
      a.requestedAt.localeCompare(b.requestedAt);
    return {
      profile: pro ? (({ wrongCodes: _, ...profile }) => structuredClone(profile))(pro) : null,
      linkCodeExpiresAt: code?.expiresAt.toISOString() ?? null,
      links: this.links
        .filter((l) => l.clientId === userId)
        .sort(byRequest)
        .map((l) => {
          const { fullName, professions, registryBody, registryNumber } = this.linkedProfessional(
            l.proId,
          );
          const professional = { fullName, professions, registryBody, registryNumber };
          return {
            id: l.id,
            status: l.status,
            scopes: [...l.scopes],
            professional,
            requestedAt: l.requestedAt,
            acceptedAt: l.acceptedAt,
            consentVersion: l.consentVersion,
            lastViewedAt: l.lastViewedAt,
            endedAt: l.endedAt,
            endedBy: l.endedBy,
            history: this.history(l.id),
          };
        }),
      clients: this.links
        .filter((l) => l.proId === userId)
        .sort(byRequest)
        .map((l) => ({
          id: l.id,
          status: l.status,
          clientLabel: l.clientLabel,
          scopes: [...l.scopes],
          requestedAt: l.requestedAt,
          acceptedAt: l.acceptedAt,
          endedAt: l.endedAt,
          endedBy: l.endedBy,
        })),
      proposals: oldestFirst(this.proposals.filter((p) => p.clientId === userId)).map((p) =>
        toClientProposal(this.clientRecord(p)),
      ),
      sentProposals: oldestFirst(this.proposals.filter((p) => p.proId === userId)).map((p) =>
        toProProposal(this.stored(p)),
      ),
      targetOverride: override && toTargetOverride(override),
    };
  }
}
