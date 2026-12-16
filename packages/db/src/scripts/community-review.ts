/**
 * The hand review of community recipes (spec 026 AC13, D10), in the database of the `DATABASE_URL` it
 * runs with (the dev one from `.env`, or production when the human sets it for this command). It shows
 * the reports' reasons and notes, never who sent them.
 *
 *   pnpm --filter @pt/db community:review list
 *   pnpm --filter @pt/db community:review restore <recipe id>
 *   pnpm --filter @pt/db community:review remove <recipe id> "Publicidad de una tienda"
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { createDb } from '../client';
import { publishedRecipes, recipeReports } from '../schema';
import {
  COMMUNITY_REVIEW_FROM,
  COMMUNITY_REVIEW_USAGE,
  parseCommunityReviewCommand,
} from './community-review-command';

async function main(): Promise<void> {
  const command = parseCommunityReviewCommand(process.argv.slice(2));
  if ('error' in command) {
    console.error(`${command.error}\n\n${COMMUNITY_REVIEW_USAGE}`);
    process.exitCode = 1;
    return;
  }
  const { DATABASE_URL } = process.env;
  if (!DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const db = createDb(DATABASE_URL);
  try {
    if (command.action === 'list') {
      const rows = await db.execute<{
        food_id: string;
        name: string;
        alias: string | null;
        withdrawn: boolean;
        description: string | null;
        reason: string | null;
        note: string | null;
        created_at: Date | string | null;
      }>(sql`
        select p.food_id, f.name_es as name, pr.public_alias as alias,
               p.withdrawn_at is not null as withdrawn, p.description,
               r.reason, r.note, r.created_at
        from published_recipes p
        join foods f on f.id = p.food_id
        join profiles pr on pr.id = p.author_id
        left join recipe_reports r on r.food_id = p.food_id and r.resolved_at is null
        where p.status = 'in_review'
        order by p.updated_at, p.food_id, r.created_at`);
      let current: string | null = null;
      let recipes = 0;
      for (const r of rows) {
        if (r.food_id !== current) {
          current = r.food_id;
          recipes += 1;
          const withdrawn = r.withdrawn ? ' (withdrawn by its author)' : '';
          console.log(`\n${r.food_id}\t${r.name}\t@${r.alias ?? '?'}${withdrawn}`);
          if (r.description) console.log(`  ${r.description}`);
        }
        if (r.reason) {
          const at = r.created_at ? new Date(r.created_at).toISOString() : '';
          console.log(`  - ${r.reason}\t${at}\t${r.note ?? ''}`.trimEnd());
        }
      }
      console.log(`\n${recipes} recipe(s) in review`);
      return;
    }

    const now = new Date();
    const restore = command.action === 'restore';
    const moved = await db.transaction(async (tx) => {
      const updated = await tx
        .update(publishedRecipes)
        .set(
          restore
            ? { status: 'published', removedReason: null, removedAt: null, updatedAt: now }
            : {
                status: 'removed',
                removedReason: command.reason,
                removedAt: now,
                updatedAt: now,
              },
        )
        .where(
          and(
            eq(publishedRecipes.foodId, command.recipeId),
            inArray(publishedRecipes.status, COMMUNITY_REVIEW_FROM[command.action]),
          ),
        )
        .returning({ foodId: publishedRecipes.foodId });
      if (updated.length === 0) return false;
      await tx
        .update(recipeReports)
        .set({ resolvedAt: now, resolution: restore ? 'restored' : 'removed' })
        .where(and(eq(recipeReports.foodId, command.recipeId), isNull(recipeReports.resolvedAt)));
      return true;
    });
    if (!moved) {
      const [current] = await db
        .select({ status: publishedRecipes.status })
        .from(publishedRecipes)
        .where(eq(publishedRecipes.foodId, command.recipeId));
      console.error(
        current
          ? `${command.recipeId} is ${current.status}: "${command.action}" works on ${COMMUNITY_REVIEW_FROM[command.action].join(' or ')}`
          : `${command.recipeId} is not a published recipe`,
      );
      process.exitCode = 1;
      return;
    }
    console.log(`${command.recipeId} is now ${restore ? 'published' : 'removed'}`);
  } finally {
    await db.$client.end();
  }
}

await main();
