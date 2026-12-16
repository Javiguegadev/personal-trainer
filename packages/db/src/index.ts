/**
 * @pt/db — Drizzle schema, client and migrations.
 * Only apps/api may import this package (enforced by ESLint).
 */
export * as schema from './schema';
export { DB_IDLE_TIMEOUT_SECONDS, createDb, type Db, type DbOptions } from './client';
// Query operators re-exported so apps/api uses the same drizzle-orm instance as the schema.
export {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
