import { randomUUID } from 'node:crypto';
import { NOTIFICATION_RULES, type ExportedPushDevice } from '@pt/contracts';
import type { PushDevice, Store } from '../deps';

type Row = PushDevice & {
  userId: string;
  lastProposalPushAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/** The push devices in memory (spec 034), with the database's rules. */
export class FakePushStore implements Pick<
  Store,
  | 'savePushDevice'
  | 'deletePushDevice'
  | 'listPushDevices'
  | 'listTicketedPushDevices'
  | 'claimProposalPush'
  | 'setPushTickets'
  | 'deletePushDevices'
  | 'deletePushDevicesBefore'
> {
  rows: Row[] = [];

  constructor(private readonly host: { hasProfile(userId: string): boolean }) {}

  private out({
    userId: _u,
    lastProposalPushAt: _l,
    createdAt: _c,
    updatedAt: _t,
    ...device
  }: Row) {
    return structuredClone(device);
  }

  private remove(gone: (row: Row) => boolean) {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => !gone(r));
    return before - this.rows.length;
  }

  async savePushDevice(...[userId, device, at]: Parameters<Store['savePushDevice']>) {
    if (!this.host.hasProfile(userId)) return false;
    const old = this.rows.find((r) => r.token === device.token);
    if (old) {
      if (old.userId !== userId) old.lastProposalPushAt = null;
      Object.assign(old, structuredClone(device), { userId, updatedAt: at });
    } else {
      this.rows.push({
        ...structuredClone(device),
        id: randomUUID(),
        userId,
        lastTicketId: null,
        lastProposalPushAt: null,
        createdAt: at,
        updatedAt: at,
      });
    }
    const extra = this.rows
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .slice(NOTIFICATION_RULES.devicesMax);
    this.remove((r) => extra.includes(r));
    return true;
  }

  async deletePushDevice(userId: string, token: string) {
    this.remove((r) => r.userId === userId && r.token === token);
  }

  async listPushDevices(userId: string) {
    return this.rows.filter((r) => r.userId === userId).map((r) => this.out(r));
  }

  async listTicketedPushDevices() {
    return this.rows.filter((r) => r.lastTicketId !== null).map((r) => this.out(r));
  }

  async claimProposalPush(userId: string, at: Date, since: Date) {
    const own = this.rows.filter((r) => r.userId === userId);
    if (own.some((r) => r.lastProposalPushAt && r.lastProposalPushAt > since)) return [];
    const claimed = own.filter((r) => r.proposal);
    for (const row of claimed) row.lastProposalPushAt = at;
    return claimed.map((r) => this.out(r));
  }

  async setPushTickets(tickets: readonly { id: string; ticketId: string | null }[]) {
    for (const { id, ticketId } of tickets) {
      const row = this.rows.find((r) => r.id === id);
      if (row) row.lastTicketId = ticketId;
    }
  }

  async deletePushDevices(ids: readonly string[]) {
    return this.remove((r) => ids.includes(r.id));
  }

  async deletePushDevicesBefore(before: Date) {
    return this.remove((r) => r.updatedAt < before);
  }

  export(userId: string): ExportedPushDevice[] {
    return this.rows
      .filter((r) => r.userId === userId)
      .map((r) => ({
        platform: r.platform,
        locale: r.locale,
        timeZone: r.timeZone,
        proposal: r.proposal,
        ready: r.ready,
        quiet: r.quiet,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      }));
  }

  deleteUser(userId: string) {
    this.remove((r) => r.userId === userId);
  }
}
