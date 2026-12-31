import { MEAL_PHOTO_LIMITS } from '@pt/contracts';
import { and, asc, count, eq, gte, inArray, lte, schema, sql, type Db } from '@pt/db';
import type { Store, StoredMealPhoto } from '../deps';

const { mealItems, mealPhotos, profiles } = schema;
const { MEAL_PHOTO_BUCKET } = schema;

type Row = typeof mealPhotos.$inferSelect;
type Writer = Pick<Db, 'update'>;

/** The file of a photo in the bucket: the owner's folder, so an account's files are found together. */
export const mealPhotoPath = (userId: string, id: string) => `${userId}/${id}.jpg`;

const toPhoto = (row: Row): StoredMealPhoto => ({
  id: row.id,
  localDate: row.localDate,
  mealType: row.mealType,
  width: row.width,
  height: row.height,
  createdAt: row.createdAt.toISOString(),
});

/** Photos of a user, oldest first. */
async function readPhotos(db: Pick<Db, 'select'>, userId: string, from?: string, to?: string) {
  const rows = await db
    .select()
    .from(mealPhotos)
    .where(
      and(
        eq(mealPhotos.userId, userId),
        from === undefined ? undefined : gte(mealPhotos.localDate, from),
        to === undefined ? undefined : lte(mealPhotos.localDate, to),
      ),
    )
    .orderBy(asc(mealPhotos.localDate), asc(mealPhotos.createdAt), asc(mealPhotos.id));
  return rows.map(toPhoto);
}

/** A meal: a day and a type. */
export interface MealOf {
  localDate: string;
  mealType: Row['mealType'];
}

/**
 * The last food of a meal went to another meal: its photos go with it, even past three (spec 043 AC9).
 * With a food left in the first meal, nothing moves.
 */
export async function followMeal(db: Writer, userId: string, from: MealOf, to: MealOf) {
  await db
    .update(mealPhotos)
    .set({ localDate: to.localDate, mealType: to.mealType })
    .where(
      and(
        eq(mealPhotos.userId, userId),
        eq(mealPhotos.localDate, from.localDate),
        eq(mealPhotos.mealType, from.mealType),
        sql`not exists (select 1 from ${mealItems} i where i.user_id = ${userId} and i.local_date = ${from.localDate} and i.meal_type = ${from.mealType} and i.deleted_at is null)`,
      ),
    );
}

/** What an upload finds: the photo that is there, why there is no room, or null when there is. */
async function photoRoom(
  db: Pick<Db, 'select'>,
  userId: string,
  photo: MealOf & { id: string },
  since: Date,
) {
  const [stored] = await db.select().from(mealPhotos).where(eq(mealPhotos.id, photo.id));
  // A retry after a lost answer keeps the photo that is there.
  if (stored) return stored.userId === userId ? toPhoto(stored) : 'taken';
  const mine = eq(mealPhotos.userId, userId);
  const [[meal], [day]] = await Promise.all([
    db
      .select({ n: count() })
      .from(mealPhotos)
      .where(
        and(
          mine,
          eq(mealPhotos.localDate, photo.localDate),
          eq(mealPhotos.mealType, photo.mealType),
        ),
      ),
    db
      .select({ n: count() })
      .from(mealPhotos)
      .where(and(mine, gte(mealPhotos.createdAt, since))),
  ]);
  if ((meal?.n ?? 0) >= MEAL_PHOTO_LIMITS.perMeal) return 'meal_full';
  if ((day?.n ?? 0) >= MEAL_PHOTO_LIMITS.perDay) return 'daily_limit';
  return null;
}

/** The photos kept with the meals (spec 043). The files are in Storage; the API deletes them apart. */
export function createMealPhotoStore(
  db: Db,
): Pick<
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
  return {
    async getMealPhotoSettings(userId) {
      const [[profile], [photos]] = await Promise.all([
        db
          .select({ enabled: profiles.keepMealPhotos })
          .from(profiles)
          .where(eq(profiles.id, userId)),
        db.select({ n: count() }).from(mealPhotos).where(eq(mealPhotos.userId, userId)),
      ]);
      return { enabled: profile?.enabled ?? false, count: photos?.n ?? 0 };
    },

    async setKeepMealPhotos(userId, enabled, at) {
      const updated = await db
        .update(profiles)
        .set({ keepMealPhotos: enabled, updatedAt: at })
        .where(eq(profiles.id, userId))
        .returning({ id: profiles.id });
      return updated.length > 0;
    },

    listMealPhotos: (userId, from, to) => readPhotos(db, userId, from, to),

    checkMealPhoto: (userId, photo, since) => photoRoom(db, userId, photo, since),

    async addMealPhoto(userId, photo, since) {
      return db.transaction(async (tx) => {
        // The row lock serialises one user's uploads, so two at once cannot pass a limit.
        await tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(eq(profiles.id, userId))
          .for('update');
        const found = await photoRoom(tx, userId, photo, since);
        if (found) return found;
        const [row] = await tx
          .insert(mealPhotos)
          .values({ ...photo, userId, createdAt: new Date(photo.createdAt) })
          .returning();
        return toPhoto(row!);
      });
    },

    async deleteMealPhoto(userId, id) {
      const rows = await db
        .delete(mealPhotos)
        .where(and(eq(mealPhotos.id, id), eq(mealPhotos.userId, userId)))
        .returning({ id: mealPhotos.id });
      return rows.length > 0;
    },

    async deleteMealPhotos(userId) {
      await db.delete(mealPhotos).where(eq(mealPhotos.userId, userId));
    },

    async listMealPhotoFiles(userId) {
      const rows = await db.execute<{ name: string }>(
        sql`select name from storage.objects where bucket_id = ${MEAL_PHOTO_BUCKET} and starts_with(name, ${`${userId}/`})`,
      );
      return rows.map((r) => r.name);
    },

    async deleteEmptyMealPhotos(before) {
      const at = before.toISOString();
      const empty = db
        .select({ id: mealPhotos.id })
        .from(mealPhotos)
        .where(
          and(
            lte(mealPhotos.createdAt, before),
            sql`not exists (select 1 from ${mealItems} i where i.user_id = ${mealPhotos.userId} and i.local_date = ${mealPhotos.localDate} and i.meal_type = ${mealPhotos.mealType} and (i.deleted_at is null or i.deleted_at > ${at}::timestamptz))`,
          ),
        );
      const rows = await db
        .delete(mealPhotos)
        .where(inArray(mealPhotos.id, empty))
        .returning({ id: mealPhotos.id, userId: mealPhotos.userId });
      return rows.map((r) => mealPhotoPath(r.userId, r.id));
    },

    async listOrphanMealPhotoFiles(before, limit) {
      // Reading Storage's own table is one query; the files are only ever deleted through its API.
      const rows = await db.execute<{ name: string }>(sql`
        select o.name from storage.objects o
        where o.bucket_id = ${MEAL_PHOTO_BUCKET}
          and o.created_at < ${before.toISOString()}::timestamptz
          and not exists (
            select 1 from ${mealPhotos} p where p.user_id::text || '/' || p.id::text || '.jpg' = o.name
          )
        order by o.created_at
        limit ${limit}`);
      return rows.map((r) => r.name);
    },
  };
}

/** Everything the export needs; the route adds the links (AC14). */
export async function exportMealPhotos(db: Db, userId: string) {
  const [photos, settings] = await Promise.all([
    readPhotos(db, userId),
    createMealPhotoStore(db).getMealPhotoSettings(userId),
  ]);
  return { mealPhotos: photos, keepMealPhotos: settings.enabled };
}
