import type {
  CommunityExport,
  CommunityStatus,
  RecipeIngredient,
  ReportReason,
  ReportResolution,
} from '@pt/contracts';
import type {
  CatalogFood,
  CommunityRecord,
  RatingTarget,
  RatingTotals,
  Store,
  StoredPublication,
} from '../deps';

/** What the community needs from the rest of the fake store. */
export interface FakeCommunityHost {
  hasProfile(userId: string): boolean;
  /** A recipe of any user, with its ingredients and last save; null when it is not a recipe. */
  recipe(
    foodId: string,
  ): { food: CatalogFood; ingredients: RecipeIngredient[]; updatedAt: Date } | null;
  /** How many users starred each food. */
  favouriteCounts(foodIds: readonly string[]): Map<string, number>;
  /** The recipe a copy was made from (D6). */
  basedOn(recipeId: string): string | null;
}

interface StoredRating {
  userId: string;
  foodId: string | null;
  dishId: string | null;
  stars: number;
  updatedAt: Date;
}

interface StoredReport {
  reporterId: string;
  foodId: string;
  reason: ReportReason;
  note: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
  resolution: ReportResolution | null;
}

const matches = (rating: StoredRating, target: RatingTarget) =>
  'foodId' in target ? rating.foodId === target.foodId : rating.dishId === target.dishId;

const totalsOf = (ratings: readonly StoredRating[]): RatingTotals => ({
  sum: ratings.reduce((n, r) => n + r.stars, 0),
  count: ratings.length,
});

/** Community recipes in memory (spec 026), with the database's rules and cascades. */
export class FakeCommunityStore implements Pick<
  Store,
  | 'getAlias'
  | 'setAlias'
  | 'getPublication'
  | 'savePublication'
  | 'withdrawPublication'
  | 'countPublicationsSince'
  | 'listCommunityRecipes'
  | 'listDishRatings'
  | 'countSaves'
  | 'getRatingTotals'
  | 'listUserRatings'
  | 'setRating'
  | 'countRatingsSince'
  | 'listReportedFoodIds'
  | 'countReportsSince'
  | 'addReport'
  | 'getBasedOnAlias'
> {
  readonly aliases = new Map<string, { alias: string; key: string; changedAt: Date }>();
  readonly publications = new Map<string, StoredPublication & { authorId: string }>();
  ratings: StoredRating[] = [];
  reports: StoredReport[] = [];

  constructor(private readonly host: FakeCommunityHost) {}

  /** The publication as the store answers it: the author stays out (AC15). */
  private withoutAuthor(p: StoredPublication & { authorId: string }): StoredPublication {
    const publication: Partial<typeof p> = structuredClone(p);
    delete publication.authorId;
    return publication as StoredPublication;
  }

  /** Published and not withdrawn: what every user may read (AC3, AC12). */
  isVisible(foodId: string): boolean {
    const p = this.publications.get(foodId);
    return Boolean(p && p.status === 'published' && p.withdrawnAt === null);
  }

  async getAlias(userId: string) {
    const stored = this.aliases.get(userId);
    return { alias: stored?.alias ?? null, changedAt: stored?.changedAt ?? null };
  }

  async setAlias(userId: string, alias: string, key: string, at: Date) {
    if (!this.host.hasProfile(userId)) return true;
    for (const [other, stored] of this.aliases) {
      if (other !== userId && stored.key === key) return false;
    }
    this.aliases.set(userId, { alias, key, changedAt: at });
    return true;
  }

  async getPublication(userId: string, foodId: string) {
    const p = this.publications.get(foodId);
    if (!p || p.authorId !== userId) return null;
    return this.withoutAuthor(p);
  }

  async savePublication(
    userId: string,
    foodId: string,
    write: Parameters<Store['savePublication']>[2],
    at: Date,
  ) {
    const recipe = this.host.recipe(foodId);
    if (!recipe || recipe.food.ownerId !== userId) return null;
    // published_recipes_removed: a removal exactly when removed.
    if (
      (write.status === 'removed') !==
      (write.removedAt !== null && write.removedReason !== null)
    ) {
      throw new Error('published_recipes_removed check violated');
    }
    const saved = { ...structuredClone(write), foodId, authorId: userId, updatedAt: at };
    this.publications.set(foodId, saved);
    return this.withoutAuthor(saved);
  }

  async withdrawPublication(userId: string, foodId: string, at: Date) {
    const p = this.publications.get(foodId);
    if (!p || p.authorId !== userId || p.withdrawnAt !== null) return false;
    p.withdrawnAt = at;
    p.updatedAt = at;
    return true;
  }

  async countPublicationsSince(userId: string, since: Date) {
    return [...this.publications.values()].filter(
      (p) => p.authorId === userId && p.publishedAt.getTime() >= since.getTime(),
    ).length;
  }

  async listCommunityRecipes(query: { visible: true } | { foodIds: readonly string[] }) {
    const ids =
      'visible' in query
        ? [...this.publications.keys()].filter((id) => this.isVisible(id))
        : query.foodIds.filter((id) => this.publications.has(id));
    const saves = this.host.favouriteCounts(ids);
    return ids.flatMap((id): CommunityRecord[] => {
      const p = this.publications.get(id);
      const recipe = this.host.recipe(id);
      if (!p || !recipe) return [];
      const { authorId, ...publication } = p;
      return [
        {
          publication: structuredClone(publication),
          authorId,
          alias: this.aliases.get(authorId)?.alias ?? null,
          recipe: structuredClone(recipe),
          rating: totalsOf(this.ratings.filter((r) => r.foodId === id)),
          saveCount: saves.get(id) ?? 0,
        },
      ];
    });
  }

  async listDishRatings() {
    const totals = new Map<string, RatingTotals>();
    for (const rating of this.ratings) {
      if (!rating.dishId) continue;
      const t = totals.get(rating.dishId) ?? { sum: 0, count: 0 };
      totals.set(rating.dishId, { sum: t.sum + rating.stars, count: t.count + 1 });
    }
    return totals;
  }

  async countSaves(foodIds: readonly string[]) {
    return this.host.favouriteCounts(foodIds);
  }

  async getRatingTotals(target: RatingTarget) {
    return totalsOf(this.ratings.filter((r) => matches(r, target)));
  }

  async listUserRatings(userId: string) {
    return this.ratings
      .filter((r) => r.userId === userId)
      .map(({ foodId, dishId, stars }) => ({ foodId, dishId, stars }));
  }

  async setRating(userId: string, target: RatingTarget, stars: number | null, at: Date) {
    this.ratings = this.ratings.filter((r) => !(r.userId === userId && matches(r, target)));
    if (stars === null) return;
    this.ratings.push({
      userId,
      foodId: 'foodId' in target ? target.foodId : null,
      dishId: 'dishId' in target ? target.dishId : null,
      stars,
      updatedAt: at,
    });
  }

  async countRatingsSince(userId: string, since: Date) {
    return this.ratings.filter(
      (r) => r.userId === userId && r.updatedAt.getTime() >= since.getTime(),
    ).length;
  }

  async listReportedFoodIds(userId: string) {
    return this.reports.filter((r) => r.reporterId === userId).map((r) => r.foodId);
  }

  async countReportsSince(userId: string, since: Date) {
    return this.reports.filter(
      (r) => r.reporterId === userId && r.createdAt.getTime() >= since.getTime(),
    ).length;
  }

  async addReport(
    userId: string,
    foodId: string,
    report: { reason: ReportReason; note: string | null },
    at: Date,
    decide: (current: CommunityStatus, openReports: number) => CommunityStatus,
  ) {
    if (this.reports.some((r) => r.reporterId === userId && r.foodId === foodId)) {
      return 'duplicate' as const;
    }
    this.reports.push({
      reporterId: userId,
      foodId,
      reason: report.reason,
      note: report.note,
      createdAt: at,
      resolvedAt: null,
      resolution: null,
    });
    const p = this.publications.get(foodId);
    if (p) {
      const open = this.reports.filter((r) => r.foodId === foodId && r.resolvedAt === null).length;
      const status = decide(p.status, open);
      if (status !== p.status) {
        p.status = status;
        p.updatedAt = at;
      }
    }
    return 'added' as const;
  }

  async getBasedOnAlias(userId: string, recipeId: string) {
    const recipe = this.host.recipe(recipeId);
    const original = this.host.basedOn(recipeId);
    if (!recipe || recipe.food.ownerId !== userId || !original) return null;
    const p = this.publications.get(original);
    return p ? (this.aliases.get(p.authorId)?.alias ?? null) : null;
  }

  /** The review script's decisions (AC13), for the tests. */
  resolve(foodId: string, resolution: ReportResolution, at: Date, reason: string | null = null) {
    const p = this.publications.get(foodId);
    if (!p) return;
    for (const r of this.reports) {
      if (r.foodId === foodId && r.resolvedAt === null) {
        r.resolvedAt = at;
        r.resolution = resolution;
      }
    }
    p.status = resolution === 'restored' ? 'published' : 'removed';
    p.removedReason = resolution === 'removed' ? reason : null;
    p.removedAt = resolution === 'removed' ? at : null;
    p.updatedAt = at;
  }

  export(userId: string): { community: CommunityExport } {
    const alias = this.aliases.get(userId);
    return {
      community: {
        alias: alias?.alias ?? null,
        aliasChangedAt: alias?.changedAt.toISOString() ?? null,
        publications: [...this.publications.values()]
          .filter((p) => p.authorId === userId)
          .sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime())
          .map((p) => ({
            recipeId: p.foodId,
            status: p.status,
            removedReason: p.removedReason,
            description: p.description,
            steps: p.steps,
            mealTypes: p.mealTypes,
            declaredDiet: p.declaredDiet,
            prepMinutes: p.prepMinutes,
            publishedAt: p.publishedAt.toISOString(),
            updatedAt: p.updatedAt.toISOString(),
            withdrawnAt: p.withdrawnAt?.toISOString() ?? null,
          })),
        ratings: this.ratings
          .filter((r) => r.userId === userId)
          .map((r) => ({
            foodId: r.foodId,
            dishId: r.dishId,
            stars: r.stars,
            updatedAt: r.updatedAt.toISOString(),
          })),
        reports: this.reports
          .filter((r) => r.reporterId === userId)
          .map((r) => ({
            foodId: r.foodId,
            reason: r.reason,
            note: r.note,
            createdAt: r.createdAt.toISOString(),
            resolvedAt: r.resolvedAt?.toISOString() ?? null,
            resolution: r.resolution,
          })),
      },
    };
  }

  /** The cascades of an account's deletion; `recipeIds` are the user's recipes, deleted with it. */
  deleteUser(userId: string, recipeIds: ReadonlySet<string>) {
    this.aliases.delete(userId);
    for (const [id, p] of this.publications) {
      if (p.authorId === userId || recipeIds.has(id)) this.publications.delete(id);
    }
    this.ratings = this.ratings.filter(
      (r) => r.userId !== userId && !(r.foodId && recipeIds.has(r.foodId)),
    );
    this.reports = this.reports.filter((r) => r.reporterId !== userId && !recipeIds.has(r.foodId));
  }

  /** A food deleted by its owner: its publication, ratings and reports go with it. */
  deleteFood(foodId: string) {
    this.publications.delete(foodId);
    this.ratings = this.ratings.filter((r) => r.foodId !== foodId);
    this.reports = this.reports.filter((r) => r.foodId !== foodId);
  }
}
