import { describe, expect, it } from 'vitest';
import { isDbBusy } from './db-busy';

/** The driver's error as postgres.js builds it from the server's ErrorResponse. */
const driverError = (message: string, code = 'XX000') =>
  Object.assign(new Error(message), { code });

/** Drizzle's wrapper: its own message, the driver's error as `cause`. */
const failedQuery = (cause: unknown) =>
  new Error('Failed query: select "id" from "beta_invites" where "email" = $1 limit $2', { cause });

describe('isDbBusy', () => {
  it('recognises the session pooler refusing a client once its pool is full', () => {
    const error = driverError(
      '(EMAXCONNSESSION) max clients reached in session mode - max clients are limited to pool_size: 15',
    );
    expect(isDbBusy(error)).toBe(true);
    expect(isDbBusy(failedQuery(error))).toBe(true);
  });

  it("recognises the pooler's other refusals and Postgres' too many connections", () => {
    expect(isDbBusy(failedQuery(driverError('(EMAXCONN) max clients reached')))).toBe(true);
    expect(isDbBusy(driverError('Max client connections reached'))).toBe(true);
    expect(isDbBusy(driverError('sorry, too many clients already', '53300'))).toBe(true);
  });

  it('leaves every other error to the 500 answer', () => {
    expect(
      isDbBusy(failedQuery(driverError('canceling statement due to statement timeout', '57014'))),
    ).toBe(false);
    expect(isDbBusy(failedQuery(driverError('duplicate key value', '23505')))).toBe(false);
    expect(isDbBusy(new Error('connection lost while writing'))).toBe(false);
    expect(isDbBusy('EMAXCONNSESSION')).toBe(false);
    expect(isDbBusy(null)).toBe(false);
  });

  it('stops on a cause chain that loops', () => {
    const a: { message: string; cause?: unknown } = { message: 'a' };
    a.cause = a;
    expect(isDbBusy(a)).toBe(false);
  });
});
