import { describe, expect, it } from 'vitest';
import { devEnvironment, parseSeedCommand } from './strength-cohort-command';

const REF = 'abcdefghijklmnopqrst';
const OTHER = 'zyxwvutsrqponmlkjihg';

const dev = {
  DEV_SUPABASE_REF: REF,
  EXPO_PUBLIC_SUPABASE_URL: `https://${REF}.supabase.co`,
  SUPABASE_SERVICE_ROLE_KEY: 'service-role',
  DATABASE_URL: `postgresql://postgres.${REF}:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`,
};

describe('seed:strength-cohort arguments (spec 024 AC16)', () => {
  it('seeds without arguments and removes with --remove', () => {
    expect(parseSeedCommand([])).toEqual({ action: 'seed' });
    expect(parseSeedCommand(['--remove'])).toEqual({ action: 'remove' });
  });

  it('refuses anything else', () => {
    expect(parseSeedCommand(['remove'])).toHaveProperty('error');
    expect(parseSeedCommand(['--remove', 'x'])).toHaveProperty('error');
  });
});

describe('the dev environment of the seed (AC16, D3)', () => {
  it('accepts the dev project, by its pooler user or its direct host', () => {
    expect(devEnvironment(dev)).toEqual({
      supabaseUrl: `https://${REF}.supabase.co`,
      serviceRoleKey: 'service-role',
      databaseUrl: dev.DATABASE_URL,
    });
    expect(
      devEnvironment({
        ...dev,
        APP_ENV: 'development',
        SUPABASE_URL: `https://${REF}.supabase.co/`,
        DATABASE_URL: `postgresql://postgres:secret@db.${REF}.supabase.co:5432/postgres`,
      }),
    ).not.toHaveProperty('error');
  });

  it('refuses when APP_ENV is not development', () => {
    expect(devEnvironment({ ...dev, APP_ENV: 'production' })).toHaveProperty('error');
    expect(devEnvironment({ ...dev, APP_ENV: 'preview' })).toHaveProperty('error');
  });

  it('refuses without DEV_SUPABASE_REF or with a malformed one', () => {
    expect(devEnvironment({ ...dev, DEV_SUPABASE_REF: undefined })).toHaveProperty('error');
    expect(devEnvironment({ ...dev, DEV_SUPABASE_REF: ' ' })).toHaveProperty('error');
    expect(devEnvironment({ ...dev, DEV_SUPABASE_REF: 'supabase.co' })).toHaveProperty('error');
  });

  it("refuses another project's Supabase URL, a missing one and a broken one", () => {
    expect(
      devEnvironment({ ...dev, EXPO_PUBLIC_SUPABASE_URL: `https://${OTHER}.supabase.co` }),
    ).toHaveProperty('error');
    // SUPABASE_URL wins over the app's public URL, as in apps/api.
    expect(devEnvironment({ ...dev, SUPABASE_URL: `https://${OTHER}.supabase.co` })).toHaveProperty(
      'error',
    );
    expect(
      devEnvironment({ ...dev, EXPO_PUBLIC_SUPABASE_URL: `https://${REF}.supabase.co.evil.test` }),
    ).toHaveProperty('error');
    expect(devEnvironment({ ...dev, EXPO_PUBLIC_SUPABASE_URL: undefined })).toHaveProperty('error');
    expect(devEnvironment({ ...dev, EXPO_PUBLIC_SUPABASE_URL: 'not a url' })).toHaveProperty(
      'error',
    );
  });

  it("refuses another project's database, by its pooler user or its host", () => {
    expect(
      devEnvironment({
        ...dev,
        DATABASE_URL: `postgresql://postgres.${OTHER}:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`,
      }),
    ).toHaveProperty('error');
    expect(
      devEnvironment({
        ...dev,
        DATABASE_URL: `postgresql://postgres:secret@db.${OTHER}.supabase.co:5432/postgres`,
      }),
    ).toHaveProperty('error');
    expect(devEnvironment({ ...dev, DATABASE_URL: undefined })).toHaveProperty('error');
  });

  it('refuses without the service-role key', () => {
    expect(devEnvironment({ ...dev, SUPABASE_SERVICE_ROLE_KEY: '' })).toHaveProperty('error');
  });

  it('never repeats a secret in its message', () => {
    const refused = devEnvironment({
      ...dev,
      DATABASE_URL: `postgresql://postgres.${OTHER}:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`,
    });
    expect(JSON.stringify(refused)).not.toContain('secret');
    expect(JSON.stringify(refused)).not.toContain(OTHER);
  });
});
