import { DB_IDLE_TIMEOUT_SECONDS } from '@pt/db';
import { waitUntil } from '@vercel/functions';
import { appFromEnv } from './runtime';

/**
 * The Vercel function (Node, `dub1`, next to the database; spec 018 AC2): the same app and
 * dependencies as the local server. Vercel calls the default export's `fetch` with a Web `Request`.
 */
// AI jobs run after their 202 (spec 028, ADR 009): `waitUntil` keeps the function alive until they end.
const { app } = appFromEnv(process.env, waitUntil);

/** A little longer than the database's idle timeout. */
const KEEP_AWAKE_MS = (DB_IDLE_TIMEOUT_SECONDS + 1) * 1000;

export default {
  async fetch(request: Request): Promise<Response> {
    const response = await app.fetch(request);
    // Keeps the instance awake until its idle database connections close: one left open while the
    // instance sleeps can be dead when it wakes, or hold a pooler connection (see `createDb`).
    waitUntil(new Promise((resolve) => setTimeout(resolve, KEEP_AWAKE_MS)));
    return response;
  },
};
