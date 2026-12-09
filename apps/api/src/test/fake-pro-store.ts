import {
  PRO_LIMITS,
  type ProfessionalExport,
  type ProfessionalRequest,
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
import { randomUUID } from 'node:crypto';
import type {
  ClientLinkRecord,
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
}

/** In-memory professional accounts (spec 022), same semantics as `store/pro-store.ts`. */
export class FakeProStore {
  readonly professionals = new Map<string, ProfessionalRecord>();
  /** One live code per client: its hash and expiry. */
  readonly codes = new Map<string, { codeHash: string; expiresAt: Date }>();
  links: StoredProLink[] = [];
  events: (ProLinkEvent & { linkId: string })[] = [];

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

  export(userId: string): ProfessionalExport {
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
      proposals: [],
      sentProposals: [],
      targetOverride: null,
    };
  }
}
