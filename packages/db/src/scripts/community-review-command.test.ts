import { describe, expect, it } from 'vitest';
import { parseCommunityReviewCommand } from './community-review-command';

const ID = '76000000-0000-4000-8000-000000000001';

describe('community:review arguments (spec 026 AC13)', () => {
  it('lists without arguments', () => {
    expect(parseCommunityReviewCommand(['list'])).toEqual({ action: 'list' });
    expect(parseCommunityReviewCommand(['list', ID])).toHaveProperty('error');
  });

  it('restores one recipe by id', () => {
    expect(parseCommunityReviewCommand(['restore', ` ${ID.toUpperCase()} `])).toEqual({
      action: 'restore',
      recipeId: ID,
    });
    expect(parseCommunityReviewCommand(['restore', ID, 'x'])).toHaveProperty('error');
  });

  it('removes with a reason, which is required', () => {
    expect(
      parseCommunityReviewCommand(['remove', ID, 'Publicidad', 'de', 'una', 'tienda']),
    ).toEqual({
      action: 'remove',
      recipeId: ID,
      reason: 'Publicidad de una tienda',
    });
    expect(parseCommunityReviewCommand(['remove', ID])).toHaveProperty('error');
  });

  it('refuses a wrong command, a wrong id and a long reason', () => {
    expect(parseCommunityReviewCommand([])).toHaveProperty('error');
    expect(parseCommunityReviewCommand(['delete', ID])).toHaveProperty('error');
    expect(parseCommunityReviewCommand(['restore', 'abc'])).toHaveProperty('error');
    expect(parseCommunityReviewCommand(['remove', ID, 'x'.repeat(301)])).toHaveProperty('error');
  });
});
