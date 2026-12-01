import { expect, test, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  fillForm,
  openTab,
  screen,
  signInWithEmail,
  signInWithGoogle,
} from './app';

/** Must match `MOCK_BETA_KEY` and `MOCK_DB_KEY` in packages/api-client/src/mock/backend.ts. */
const MOCK_BETA_KEY = 'pt.mock-beta.v1';
const MOCK_DB_KEY = 'pt.mock-db.v12';

/** The placeholder base URL that `web:mock` sets (apps/app/scripts/start-mock.mjs). */
const LEGAL_BASE = 'https://example.com/legal';

/**
 * Turns the mock's invite list on (as `BETA_INVITE_ONLY=true`) with these emails. The mock reads it on
 * every call, so a test can change it between two steps.
 */
async function setInvites(page: Page, invites: string[]): Promise<void> {
  await page.evaluate(
    ([key, list]) => localStorage.setItem(key, JSON.stringify({ invites: list })),
    [MOCK_BETA_KEY, invites] as const,
  );
}

async function invites(page: Page): Promise<string[]> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as { invites: string[] }).invites : [];
  }, MOCK_BETA_KEY);
}

/** The emails of the accounts the mock backend holds (what the server has). */
async function accounts(page: Page): Promise<(string | null)[]> {
  return page.evaluate((key) => {
    const db = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<
      string,
      { email: string | null }
    >;
    return Object.values(db).map((record) => record.email);
  }, MOCK_DB_KEY);
}

/** The app's origin, before the first sign-in: localStorage needs a page of the app. */
async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await screen(page, 'sign-in-screen');
}

test.describe('closed beta (spec 018)', () => {
  test('the web sign-in has no Apple button (AC10)', async ({ page }) => {
    await openApp(page);
    const signIn = await screen(page, 'sign-in-screen');
    await expect(signIn.getByTestId('google-sign-in')).toBeVisible();
    await expect(page.getByTestId('apple-sign-in')).toHaveCount(0);
  });

  test('an email off the list sees the not-invited screen, keeps no account and leaves with "Salir" (AC7, AC8)', async ({
    page,
  }) => {
    await openApp(page);
    await setInvites(page, ['ana@example.com']);
    await signInWithEmail(page, 'Luis@Example.com');

    const refused = await screen(page, 'not-invited-screen');
    await expect(refused.getByTestId('not-invited-title')).toHaveText(
      'Esta beta es solo por invitación',
    );
    await expect(refused.getByTestId('not-invited-email')).toContainText('luis@example.com');
    await expect(refused).toContainText('Si entraste con Apple ocultando tu correo');
    // No app data and no way into it: no export, no deletion, no tabs.
    await expect(page.getByTestId('export-data')).toHaveCount(0);
    await expect(page.getByTestId('tab-today')).toHaveCount(0);
    // AC17: the legal pages, in a new tab on the web.
    await expect(refused.getByTestId('legal-privacy')).toHaveAttribute(
      'href',
      `${LEGAL_BASE}/es/privacy`,
    );
    await expect(refused.getByTestId('legal-terms')).toHaveAttribute(
      'href',
      `${LEGAL_BASE}/es/terms`,
    );
    await expect(refused.getByTestId('legal-terms')).toHaveAttribute('target', '_blank');
    // The account never used the app, so the server removed it.
    expect(await accounts(page)).toEqual([]);

    // The refusal is kept on the device: a reload opens the same screen, not the tabs or consent.
    await page.reload();
    await screen(page, 'not-invited-screen');
    expect(await accounts(page)).toEqual([]);

    await page.getByTestId('not-invited-sign-out').click();
    await screen(page, 'sign-in-screen');

    // Invited later (in any case), the same person gets in as today: consent first.
    await setInvites(page, ['ana@example.com', 'LUIS@example.com']);
    await signInWithEmail(page, 'luis@example.com');
    const consent = await screen(page, 'consent-screen');
    await expect(consent.getByTestId('legal-privacy')).toHaveAttribute(
      'href',
      `${LEGAL_BASE}/es/privacy`,
    );
  });

  test('a removed invite keeps the data: export it, then delete the account (AC7, AC8)', async ({
    page,
  }) => {
    await openApp(page);
    await setInvites(page, ['google.demo@example.com']);
    await signInWithGoogle(page);
    await acceptConsent(page);
    expect(await accounts(page)).toEqual(['google.demo@example.com']);

    // The human removes the invite; the next call to the API is refused, and the data stays.
    await setInvites(page, ['ana@example.com']);
    await page.reload();
    const refused = await screen(page, 'not-invited-screen');
    await expect(refused.getByTestId('not-invited-title')).toHaveText(
      'Tu invitación a la beta ha terminado',
    );
    await expect(page.getByTestId('tab-today')).toHaveCount(0);
    expect(await accounts(page)).toEqual(['google.demo@example.com']);

    // "Descargar mis datos": the export still works after a removed invite.
    const download = page.waitForEvent('download');
    await refused.getByTestId('export-data').click();
    expect((await download).suggestedFilename()).toMatch(
      /^personal-trainer-export-\d{4}-\d{2}-\d{2}\.json$/,
    );
    await expect(refused.getByTestId('export-done')).toBeVisible();

    // "Borrar mi cuenta" works without an invite and leaves nothing of the person.
    await expect(refused.getByTestId('delete-account')).toBeDisabled();
    await refused.getByTestId('delete-confirmation').fill('ELIMINAR');
    await refused.getByTestId('delete-account').click();
    await screen(page, 'sign-in-screen');
    expect(await accounts(page)).toEqual([]);
    expect(await invites(page)).toEqual(['ana@example.com']);

    // Signing in again, the account is new and off the list: simply not invited, no account kept.
    await signInWithGoogle(page);
    await expect(
      (await screen(page, 'not-invited-screen')).getByTestId('not-invited-title'),
    ).toHaveText('Esta beta es solo por invitación');
    expect(await accounts(page)).toEqual([]);
  });

  test('an invited account uses the app as today, and deleting it deletes its invite (AC7, AC9)', async ({
    page,
  }) => {
    await openApp(page);
    await setInvites(page, ['ana@example.com', 'google.demo@example.com']);
    await signInWithGoogle(page);
    const form = await acceptConsent(page);
    await fillForm(form, {
      sex: 'male',
      age: 41,
      height: { cm: '178' },
      weight: '80',
      job: 'standing',
      goal: 'lose',
    });
    await form.getByTestId('form-continue').click();
    await confirmSummary(page);

    await (await openTab(page, 'profile')).getByTestId('open-privacy').click();
    const privacy = await screen(page, 'settings-privacy-screen');
    // AC17: the legal pages replace the "pending" line.
    await expect(privacy.getByTestId('legal-privacy')).toHaveAttribute(
      'href',
      `${LEGAL_BASE}/es/privacy`,
    );
    await privacy.getByTestId('delete-confirmation').fill('ELIMINAR');
    await privacy.getByTestId('delete-account').click();
    await screen(page, 'sign-in-screen');

    // Nothing of the person stays: no account, no invite; the other invites are untouched.
    expect(await accounts(page)).toEqual([]);
    expect(await invites(page)).toEqual(['ana@example.com']);
  });
});
