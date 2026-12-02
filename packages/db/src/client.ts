import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

/**
 * Seconds an unused connection stays open. A serverless instance (Vercel Fluid) sleeps between
 * requests, and a connection kept open across a sleep can be dead when it wakes, or hold one of the
 * pooler's few server connections while asleep. The API keeps each instance awake this long after a
 * request (`apps/api/src/vercel.ts`), so idle connections close before it sleeps.
 */
export const DB_IDLE_TIMEOUT_SECONDS = 5;

export interface DbOptions {
  /** Connections this client may open (postgres.js default: 10). */
  max?: number;
}

/**
 * The database for a Supabase connection string. Production uses the **session** pooler (port
 * 5432): the transaction pooler (6543) lost pipelined queries (several queries at once on one
 * connection, as postgres.js sends them), so a request waited until the 300 s function timeout and
 * the server cancelled the half-received statement after 2 min (2026-12-02).
 */
export function createDb(databaseUrl: string, options: DbOptions = {}) {
  const client = postgres(databaseUrl, {
    // Needed by the transaction pooler (6543), harmless elsewhere.
    prepare: false,
    idle_timeout: DB_IDLE_TIMEOUT_SECONDS,
    // A new connection gives up after 10 s instead of hanging.
    connect_timeout: 10,
    ...(options.max ? { max: options.max } : {}),
  });
  return drizzle(client, { schema });
}

export type Db = ReturnType<typeof createDb>;
