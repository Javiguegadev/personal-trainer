import { COMMUNITY_LIMITS, CommunityIdParamSchema, type CommunityStatus } from '@pt/contracts';

export type CommunityReviewCommand =
  | { action: 'list' }
  | { action: 'restore'; recipeId: string }
  | { action: 'remove'; recipeId: string; reason: string };

export const COMMUNITY_REVIEW_USAGE = [
  'Usage: pnpm --filter @pt/db community:review <command>',
  '  list                         list the recipes in review with their open reports',
  '  restore <recipe id>          publish it again; its open reports are closed',
  '  remove <recipe id> <reason>  remove it; the reason is shown to its author (Spanish)',
].join('\n');

/** The `community:review` arguments (spec 026 AC13), or the reason they are wrong. */
export function parseCommunityReviewCommand(
  args: readonly string[],
): CommunityReviewCommand | { error: string } {
  const [action, rawId, ...rest] = args;
  if (action === 'list') {
    return rawId === undefined ? { action } : { error: '"list" takes no arguments' };
  }
  if (action !== 'restore' && action !== 'remove') {
    return { error: `Unknown command "${action ?? ''}"` };
  }
  const parsed = CommunityIdParamSchema.safeParse({ id: (rawId ?? '').trim().toLowerCase() });
  if (!parsed.success) return { error: `Not a recipe id: "${rawId ?? ''}"` };
  const recipeId = parsed.data.id;
  const reason = rest.join(' ').trim();
  if (action === 'restore') {
    return reason === '' ? { action, recipeId } : { error: '"restore" takes one id' };
  }
  if (reason === '') return { error: '"remove" needs a reason, shown to the author' };
  if (reason.length > COMMUNITY_LIMITS.removedReasonMax) {
    return { error: `The reason is longer than ${COMMUNITY_LIMITS.removedReasonMax} characters` };
  }
  return { action, recipeId, reason };
}

/** The states each command moves from: a removed recipe can be restored, never removed twice. */
export const COMMUNITY_REVIEW_FROM: Record<
  Exclude<CommunityReviewCommand['action'], 'list'>,
  CommunityStatus[]
> = {
  restore: ['in_review', 'removed'],
  remove: ['in_review', 'published'],
};
