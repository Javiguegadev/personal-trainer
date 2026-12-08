/**
 * The hand check of professional accounts (spec 022 AC2), in the database of the `DATABASE_URL` it runs
 * with (the dev one from `.env`, or production when the human sets it for this command). Check the
 * request against the public register of the profession before approving it.
 *
 *   pnpm --filter @pt/db pro:review list
 *   pnpm --filter @pt/db pro:review approve ana@example.com
 *   pnpm --filter @pt/db pro:review reject ana@example.com "No figuras en el registro del colegio"
 *   pnpm --filter @pt/db pro:review suspend ana@example.com "Motivo"
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { createDb } from '../client';
import { professionalProfiles } from '../schema';
import {
  PRO_REVIEW_FROM,
  PRO_REVIEW_TO,
  PRO_REVIEW_USAGE,
  parseProReviewCommand,
} from './pro-review-command';

const STATUS_ORDER = ['pending', 'approved', 'suspended', 'rejected'];

async function main(): Promise<void> {
  const command = parseProReviewCommand(process.argv.slice(2));
  if ('error' in command) {
    console.error(`${command.error}\n\n${PRO_REVIEW_USAGE}`);
    process.exitCode = 1;
    return;
  }
  const { DATABASE_URL } = process.env;
  if (!DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const db = createDb(DATABASE_URL);
  try {
    if (command.action === 'list') {
      const rows = await db.execute<{
        email: string | null;
        status: string;
        professions: string[];
        full_name: string;
        registry_body: string | null;
        registry_no: string | null;
        requested_at: Date | string;
        status_reason: string | null;
      }>(sql`
        select u.email, p.status, p.professions, p.full_name, p.registry_body, p.registry_no,
               p.requested_at, p.status_reason
        from professional_profiles p
        left join auth.users u on u.id = p.user_id
        order by p.requested_at`);
      const sorted = [...rows].sort(
        (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status),
      );
      for (const r of sorted) {
        const registry = [r.registry_body, r.registry_no].filter(Boolean).join(' ') || '-';
        const at = new Date(r.requested_at).toISOString();
        console.log(
          [
            r.status,
            r.email ?? '?',
            r.professions.join('+'),
            r.full_name,
            registry,
            at,
            r.status_reason ?? '',
          ]
            .join('\t')
            .trimEnd(),
        );
      }
      console.log(`${rows.length} professional request(s)`);
      return;
    }

    const [user] = await db.execute<{ id: string }>(
      sql`select id from auth.users where lower(email) = ${command.email} limit 1`,
    );
    if (!user) {
      console.error(`No account with the email ${command.email}`);
      process.exitCode = 1;
      return;
    }
    const to = PRO_REVIEW_TO[command.action];
    const reason = command.action === 'approve' ? null : command.reason;
    const updated = await db
      .update(professionalProfiles)
      .set({ status: to, statusReason: reason, reviewedAt: new Date() })
      .where(
        and(
          eq(professionalProfiles.userId, user.id),
          inArray(professionalProfiles.status, PRO_REVIEW_FROM[command.action]),
        ),
      )
      .returning({ status: professionalProfiles.status });
    if (updated.length === 0) {
      const [current] = await db
        .select({ status: professionalProfiles.status })
        .from(professionalProfiles)
        .where(eq(professionalProfiles.userId, user.id));
      console.error(
        current
          ? `${command.email} is ${current.status}: "${command.action}" works on ${PRO_REVIEW_FROM[command.action].join(' or ')}`
          : `${command.email} has not requested a professional account`,
      );
      process.exitCode = 1;
      return;
    }
    console.log(`${command.email} is now ${to}`);
  } finally {
    await db.$client.end();
  }
}

await main();
