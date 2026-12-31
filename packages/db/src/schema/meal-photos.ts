import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  pgPolicy,
  pgTable,
  smallint,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { authenticatedRole, authUid } from 'drizzle-orm/supabase';
import { mealTypeEnum } from './enums';
import { profiles } from './profiles';

/** The private Storage bucket of the photo files; `storage:setup` creates it. */
export const MEAL_PHOTO_BUCKET = 'meal-photos';

/**
 * The photos kept with the meals (spec 043). A meal is a day and a type, so a photo points at both and
 * not at one food. The file is `<user_id>/<id>.jpg` in the bucket: deleting a row does not delete it, the
 * API does, and its daily job sweeps what was left behind.
 * RLS: users may only read their own rows; every write goes through apps/api.
 */
export const mealPhotos = pgTable(
  'meal_photos',
  {
    /** Made by the device, so a retried upload keeps one photo. */
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    localDate: date('local_date', { mode: 'string' }).notNull(),
    mealType: mealTypeEnum('meal_type').notNull(),
    width: smallint('width').notNull(),
    height: smallint('height').notNull(),
    bytes: integer('bytes').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('meal_photos_user_date_idx').on(t.userId, t.localDate),
    check('meal_photos_size', sql`${t.width} > 0 and ${t.height} > 0`),
    // MEAL_PHOTO_LIMITS.imageBytesMax in @pt/contracts.
    check('meal_photos_bytes_range', sql`${t.bytes} between 1 and 1000000`),
    pgPolicy('meal_photos_select_own', {
      for: 'select',
      to: authenticatedRole,
      using: sql`${t.userId} = ${authUid}`,
    }),
  ],
);
