/**
 * Manages the closed beta's invite list (spec 018 AC9), in the database of the `DATABASE_URL` it runs
 * with (the dev one from `.env`, or production when the human sets it for this command):
 *
 *   pnpm --filter @pt/db beta:invite add ana@example.com "gym friend"
 *   pnpm --filter @pt/db beta:invite remove ana@example.com
 *   pnpm --filter @pt/db beta:invite lab ana@example.com     (spec 028 AC11)
 *   pnpm --filter @pt/db beta:invite unlab ana@example.com
 *   pnpm --filter @pt/db beta:invite list
 */
import { asc, eq } from 'drizzle-orm';
import { createDb } from '../client';
import { betaInvites } from '../schema';
import { INVITE_USAGE, parseInviteCommand } from './invite-command';

async function main(): Promise<void> {
  const command = parseInviteCommand(process.argv.slice(2));
  if ('error' in command) {
    console.error(`${command.error}\n\n${INVITE_USAGE}`);
    process.exitCode = 1;
    return;
  }
  const { DATABASE_URL } = process.env;
  if (!DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const db = createDb(DATABASE_URL);
  try {
    if (command.action === 'list') {
      const rows = await db.select().from(betaInvites).orderBy(asc(betaInvites.email));
      for (const row of rows) {
        const lab = row.lab ? 'lab' : '';
        console.log(`${row.email}\t${lab}\t${row.createdAt.toISOString()}\t${row.note ?? ''}`);
      }
      console.log(`${rows.length} invite(s)`);
    } else if (command.action === 'add') {
      await db
        .insert(betaInvites)
        .values({ email: command.email, note: command.note })
        .onConflictDoUpdate({ target: betaInvites.email, set: { note: command.note } });
      console.log(`Invited ${command.email}`);
    } else if (command.action === 'lab') {
      await db
        .insert(betaInvites)
        .values({ email: command.email, lab: true })
        .onConflictDoUpdate({ target: betaInvites.email, set: { lab: true } });
      console.log(`${command.email}: lab`);
    } else if (command.action === 'unlab') {
      const updated = await db
        .update(betaInvites)
        .set({ lab: false })
        .where(eq(betaInvites.email, command.email))
        .returning({ email: betaInvites.email });
      console.log(
        updated.length ? `${command.email}: not lab` : `${command.email} was not invited`,
      );
    } else {
      const removed = await db
        .delete(betaInvites)
        .where(eq(betaInvites.email, command.email))
        .returning({ email: betaInvites.email });
      console.log(removed.length ? `Removed ${command.email}` : `${command.email} was not invited`);
    }
  } finally {
    await db.$client.end();
  }
}

await main();
