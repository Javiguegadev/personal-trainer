import { BETA_INVITE_LIMITS, InviteEmailSchema } from '@pt/contracts';

export type InviteCommand =
  | { action: 'add'; email: string; note: string | null }
  | { action: 'remove'; email: string }
  | { action: 'list' };

export const INVITE_USAGE = [
  'Usage: pnpm --filter @pt/db beta:invite <command>',
  '  add <email> [note]   invite an email (lower-cased; adding it again updates the note)',
  '  remove <email>       remove an invite (the account and its data stay)',
  '  list                 list the invites',
].join('\n');

/** The `beta:invite` arguments (spec 018 AC9), or the reason they are wrong. */
export function parseInviteCommand(args: readonly string[]): InviteCommand | { error: string } {
  const [action, rawEmail, ...rest] = args;
  if (action === 'list') {
    return rawEmail === undefined ? { action } : { error: '"list" takes no arguments' };
  }
  if (action !== 'add' && action !== 'remove')
    return { error: `Unknown command "${action ?? ''}"` };
  const email = InviteEmailSchema.safeParse(rawEmail ?? '');
  if (!email.success) return { error: `Not an email: "${rawEmail ?? ''}"` };
  if (action === 'remove') {
    return rest.length === 0
      ? { action, email: email.data }
      : { error: '"remove" takes one email' };
  }
  const note = rest.join(' ').trim();
  if (note.length > BETA_INVITE_LIMITS.noteMaxLength) {
    return { error: `The note is longer than ${BETA_INVITE_LIMITS.noteMaxLength} characters` };
  }
  return { action, email: email.data, note: note === '' ? null : note };
}
