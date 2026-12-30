import { MEAL_PHOTO_LIMITS, type MealItem } from '@pt/contracts';
import type { MealPhotoWrite, PhotoFiles, Store } from '../deps';
import { mealPhotoPath } from '../store/meal-photo-store';

/** What the photos need from the rest of the fake store. */
export interface FakeMealPhotoHost {
  hasProfile(userId: string): boolean;
  /** Live items and tombstones; `deletedAt` is null for a live one. */
  mealItems(
    userId: string,
  ): (Pick<MealItem, 'localDate' | 'mealType'> & { deletedAt: string | null })[];
}

/** The private bucket in memory: what is stored, and whether it is down. */
export class FakePhotoFiles implements PhotoFiles {
  files = new Map<string, { bytes: Uint8Array; createdAt: Date }>();
  signed: { paths: string[]; seconds: number }[] = [];
  down = false;

  constructor(private readonly now: () => Date) {}

  private check() {
    if (this.down) throw new Error('Supabase Storage failed with HTTP 503');
  }

  async put(path: string, bytes: Uint8Array) {
    this.check();
    this.files.set(path, { bytes, createdAt: this.now() });
  }

  async sign(paths: string[], seconds: number) {
    this.check();
    if (paths.length > 0) this.signed.push({ paths, seconds });
    return new Map(
      paths.filter((p) => this.files.has(p)).map((p) => [p, `https://files.test/${p}?token=t`]),
    );
  }

  async remove(paths: string[]) {
    this.check();
    for (const path of paths) this.files.delete(path);
  }
}

type StoredRow = MealPhotoWrite & { userId: string };

/** The photos of the meals in memory (spec 043), with the database's rules. */
export class FakeMealPhotoStore implements Pick<
  Store,
  | 'getMealPhotoSettings'
  | 'setKeepMealPhotos'
  | 'listMealPhotos'
  | 'checkMealPhoto'
  | 'addMealPhoto'
  | 'deleteMealPhoto'
  | 'deleteMealPhotos'
  | 'listMealPhotoFiles'
  | 'deleteEmptyMealPhotos'
  | 'listOrphanMealPhotoFiles'
> {
  rows: StoredRow[] = [];
  enabled = new Set<string>();
  files: FakePhotoFiles | null = null;

  constructor(private readonly host: FakeMealPhotoHost) {}

  private view = ({ userId: _u, bytes: _b, ...photo }: StoredRow) => photo;

  private of(userId: string) {
    return this.rows
      .filter((p) => p.userId === userId)
      .sort(
        (a, b) => a.localDate.localeCompare(b.localDate) || a.createdAt.localeCompare(b.createdAt),
      );
  }

  async getMealPhotoSettings(userId: string) {
    return { enabled: this.enabled.has(userId), count: this.of(userId).length };
  }

  async setKeepMealPhotos(userId: string, enabled: boolean) {
    if (!this.host.hasProfile(userId)) return false;
    if (enabled) this.enabled.add(userId);
    else this.enabled.delete(userId);
    return true;
  }

  async listMealPhotos(userId: string, from: string, to: string) {
    return this.of(userId)
      .filter((p) => p.localDate >= from && p.localDate <= to)
      .map(this.view);
  }

  async checkMealPhoto(
    userId: string,
    photo: Pick<MealPhotoWrite, 'id' | 'localDate' | 'mealType'>,
    since: Date,
  ) {
    const stored = this.rows.find((p) => p.id === photo.id);
    if (stored) return stored.userId === userId ? this.view(stored) : 'taken';
    const mine = this.of(userId);
    const meal = mine.filter(
      (p) => p.localDate === photo.localDate && p.mealType === photo.mealType,
    );
    if (meal.length >= MEAL_PHOTO_LIMITS.perMeal) return 'meal_full';
    const today = mine.filter((p) => p.createdAt >= since.toISOString());
    return today.length >= MEAL_PHOTO_LIMITS.perDay ? 'daily_limit' : null;
  }

  async addMealPhoto(userId: string, photo: MealPhotoWrite, since: Date) {
    const found = await this.checkMealPhoto(userId, photo, since);
    if (found) return found;
    const row = { ...photo, userId };
    this.rows.push(row);
    return this.view(row);
  }

  async deleteMealPhoto(userId: string, id: string) {
    const before = this.rows.length;
    this.rows = this.rows.filter((p) => p.id !== id || p.userId !== userId);
    return this.rows.length < before;
  }

  async deleteMealPhotos(userId: string) {
    this.rows = this.rows.filter((p) => p.userId !== userId);
  }

  async listMealPhotoFiles(userId: string) {
    return [...(this.files?.files.keys() ?? [])].filter((path) => path.startsWith(`${userId}/`));
  }

  async deleteEmptyMealPhotos(before: Date) {
    const at = before.toISOString();
    const empty = this.rows.filter(
      (p) =>
        p.createdAt <= at &&
        !this.host
          .mealItems(p.userId)
          .some(
            (i) =>
              i.localDate === p.localDate &&
              i.mealType === p.mealType &&
              (i.deletedAt === null || i.deletedAt > at),
          ),
    );
    this.rows = this.rows.filter((p) => !empty.includes(p));
    return empty.map((p) => mealPhotoPath(p.userId, p.id));
  }

  async listOrphanMealPhotoFiles(before: Date, limit: number) {
    const known = new Set(this.rows.map((p) => mealPhotoPath(p.userId, p.id)));
    return [...(this.files?.files ?? [])]
      .filter(([path, file]) => !known.has(path) && file.createdAt < before)
      .slice(0, limit)
      .map(([path]) => path);
  }

  /** The last food of a meal went to another one (AC9). */
  follow(
    userId: string,
    from: Pick<MealItem, 'localDate' | 'mealType'>,
    to: Pick<MealItem, 'localDate' | 'mealType'>,
  ) {
    const left = this.host
      .mealItems(userId)
      .some(
        (i) =>
          i.deletedAt === null && i.localDate === from.localDate && i.mealType === from.mealType,
      );
    if (left) return;
    for (const p of this.of(userId)) {
      if (p.localDate === from.localDate && p.mealType === from.mealType) {
        p.localDate = to.localDate;
        p.mealType = to.mealType;
      }
    }
  }

  export(userId: string) {
    return {
      mealPhotos: this.of(userId).map(this.view),
      keepMealPhotos: this.enabled.has(userId),
    };
  }

  deleteUser(userId: string) {
    this.rows = this.rows.filter((p) => p.userId !== userId);
    this.enabled.delete(userId);
  }
}
