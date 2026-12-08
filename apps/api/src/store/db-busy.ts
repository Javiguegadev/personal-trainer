/**
 * Postgres' own "too many connections" (SQLSTATE 53300) and Supavisor's refusals once its pool is
 * full: `(EMAXCONNSESSION) max clients reached in session mode`, `(EMAXCONN) ...` and
 * `Max client connections reached`.
 */
const TOO_MANY_CONNECTIONS = '53300';
const POOLER_FULL = /\(EMAXCONN\w*\)|max client connections reached/i;

/** How deep the `cause` chain is followed (Drizzle wraps the driver's error in its own). */
const MAX_DEPTH = 5;

/**
 * Whether an error means the database had no free connection for this request. On the session
 * pooler each API connection holds a server connection, so a burst of instances can fill the pool
 * (2026-12-08): the request failed before any query ran, and a retry a moment later succeeds.
 */
export function isDbBusy(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < MAX_DEPTH; depth += 1) {
    if (typeof current !== 'object' || current === null) return false;
    const { code, message, cause } = current as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (code === TOO_MANY_CONNECTIONS) return true;
    if (typeof code === 'string' && code.startsWith('EMAXCONN')) return true;
    if (typeof message === 'string' && POOLER_FULL.test(message)) return true;
    current = cause;
  }
  return false;
}
