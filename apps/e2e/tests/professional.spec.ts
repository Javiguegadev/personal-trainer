import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  fillForm,
  localToday,
  openTab,
  screen,
  signInWithEmail,
} from './app';

/** Must match `MOCK_DB_KEY` and `MOCK_PRO_REVIEW_KEY` in packages/api-client/src/mock. */
const MOCK_DB_KEY = 'pt.mock-db.v22';
const MOCK_PRO_REVIEW_KEY = 'pt.mock-pro-review.v1';

const PRO = 'ana.dietista@example.com';
const CLIENT = 'maria@example.com';

async function onboard(page: Page, email: string, sex: 'female' | 'male'): Promise<Locator> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex,
    age: 35,
    height: { cm: '168' },
    weight: '64',
    job: 'sedentary',
    goal: 'maintain',
  });
  await form.getByTestId('form-continue').click();
  return confirmSummary(page);
}

/** Signs out from Perfil and back in with another account that has done the onboarding. */
async function switchTo(page: Page, email: string): Promise<Locator> {
  // From a stacked screen (no tab bar), back to the tabs first.
  await page.goto('/');
  await screen(page, 'today-screen');
  const profile = await openTab(page, 'profile');
  await profile.getByTestId('sign-out').click();
  await screen(page, 'sign-in-screen');
  await signInWithEmail(page, email);
  return screen(page, 'today-screen');
}

/** The human's `pro:review` on the mock (D20): applied on the next call that reads the account. */
async function review(page: Page, email: string, action: 'approve' | 'reject' | 'suspend') {
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
    MOCK_PRO_REVIEW_KEY,
    JSON.stringify({ reviews: [{ email, action }] }),
  ] as const);
}

/** Raises `ed_soft_stop` on an account of the mock backend, as the assistant would (spec 015). */
async function raiseSoftStop(page: Page, email: string): Promise<void> {
  await page.evaluate(
    ([key, target]) => {
      const db = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<
        string,
        { email: string | null; profile: { safetyFlags: string[] } | null }
      >;
      const record = Object.values(db).find((r) => r.email === target);
      if (record?.profile) record.profile.safetyFlags = ['ed_soft_stop'];
      localStorage.setItem(key, JSON.stringify(db));
    },
    [MOCK_DB_KEY, email] as const,
  );
}

async function openPanel(page: Page): Promise<Locator> {
  const profile = await openTab(page, 'profile');
  await profile.getByTestId('open-pro-panel').click();
  return screen(page, 'pro-panel-screen');
}

async function openMyProfessionals(page: Page): Promise<Locator> {
  const profile = await openTab(page, 'profile');
  await profile.getByTestId('open-my-professionals').click();
  return screen(page, 'my-professionals-screen');
}

test.describe('professional accounts (spec 022, part a)', () => {
  test('a professional is approved, a client links them with a code, they read the client within the scope, and the client removes the access (AC1–AC6, AC8–AC10)', async ({
    page,
  }) => {
    test.setTimeout(240_000);

    // AC1: the professional asks for a professional account from Perfil.
    await onboard(page, PRO, 'female');
    let profile = await openTab(page, 'profile');
    await profile.getByTestId('open-professional').click();
    const request = await screen(page, 'pro-request-screen');
    await request.getByTestId('pro-request-professions-nutrition').click();
    await request.getByTestId('pro-request-professions-training').click();
    await request.getByTestId('pro-request-full-name').fill('Ana Pérez Gómez');
    await request.getByTestId('pro-request-registry-body').fill('CODINMA');
    await request.getByTestId('pro-request-registry-number').fill('AND-01234');
    await request.getByTestId('pro-request-send').click();
    await expect(request.getByTestId('pro-status-pending')).toBeVisible();
    await expect(request.getByTestId('pro-request-summary')).toContainText('Ana Pérez Gómez');

    // AC2: checked by hand (the mock's `pro:review`), then "Panel profesional" opens.
    await review(page, PRO, 'approve');
    await page.reload();
    const approved = await screen(page, 'pro-request-screen');
    await expect(approved.getByTestId('pro-status-approved')).toBeVisible();
    await approved.getByTestId('pro-request-open-panel').click();
    let panel = await screen(page, 'pro-panel-screen');
    await expect(panel.getByTestId('pro-panel-count')).toHaveText('0 de 15 clientes');
    await expect(panel.getByTestId('pro-panel-empty')).toBeVisible();

    // AC3: the client creates a code in "Mis profesionales".
    await page.goto('/');
    await screen(page, 'today-screen');
    profile = await openTab(page, 'profile');
    await profile.getByTestId('sign-out').click();
    await screen(page, 'sign-in-screen');
    await onboard(page, CLIENT, 'female');
    let mine = await openMyProfessionals(page);
    await expect(mine.getByTestId('pro-links-empty')).toBeVisible();
    await mine.getByTestId('link-code-create').click();
    const code = (await mine.getByTestId('link-code').innerText()).trim();
    expect(code).toMatch(/^[A-Z2-9]{4}[ -]?[A-Z2-9]{4}$/);

    // AC4: the professional enters it with a label of their own; the client must still accept.
    await switchTo(page, PRO);
    panel = await openPanel(page);
    await panel.getByTestId('pro-panel-add').click();
    const add = await screen(page, 'pro-add-screen');
    await add.getByTestId('pro-add-code').fill(code.toLowerCase());
    await add.getByTestId('pro-add-label').fill('María L.');
    await add.getByTestId('pro-add-send').click();
    panel = await screen(page, 'pro-panel-screen');
    const pending = panel.getByTestId('pro-panel-pending');
    await expect(pending).toContainText('María L.');
    await expect(pending).toContainText('Esperando a que acepte');

    // AC5: the client sees the request on Today, chooses the scopes and accepts with the consent.
    const today = await switchTo(page, CLIENT);
    await expect(today.getByTestId('today-pro-links')).toBeVisible();
    await today.getByTestId('today-pro-links-review').click();
    const decide = await screen(page, 'pro-link-screen');
    await expect(decide.getByTestId('pro-link-identity')).toContainText('Ana Pérez Gómez');
    await expect(decide.getByTestId('pro-link-accept')).toBeDisabled();
    await decide.getByTestId('pro-link-scopes-nutrition').click();
    await decide.getByTestId('pro-link-scopes-training').click();
    await decide.getByTestId('pro-link-consent').click();
    await decide.getByTestId('pro-link-accept').click();
    await expect(decide.getByTestId('pro-link-accepted')).toBeVisible();
    await expect(decide.getByTestId('pro-link-scopes-line')).toContainText(
      'nutrición y entrenamiento',
    );

    // AC8: the professional reads the client within the scopes, read only.
    await switchTo(page, PRO);
    panel = await openPanel(page);
    const active = panel.getByTestId('pro-panel-active');
    await expect(active).toContainText('María L.');
    await expect(active).toContainText('Ves: nutrición y entrenamiento');
    await active.locator('[data-testid$="-open"]').click();
    const client = await screen(page, 'pro-client-screen');
    await expect(client.getByTestId('pro-client-scopes')).toHaveText(
      'Ves: nutrición y entrenamiento',
    );
    await expect(client.getByTestId('pro-client-about')).toContainText('Mujer, 35 años');
    await expect(client.getByTestId('pro-client-week')).toBeVisible();
    await expect(client.getByTestId('targets-card')).toContainText('Sus objetivos diarios');
    await expect(client.getByTestId('pro-client-weight')).toContainText('Último peso: 64 kg');
    await expect(client.getByTestId('pro-client-routine')).toContainText('Aún no tiene rutina.');
    await expect(client.getByTestId('pro-client-numbers-hidden')).toHaveCount(0);
    // Nothing to log or change: no "Añadir" and no planning on the client's week.
    await expect(client.getByTestId('week-plan-fill')).toHaveCount(0);

    // Each day opens its detail.
    const date = await localToday(page);
    await client.getByTestId(`week-day-${date}`).click();
    const day = await screen(page, 'pro-client-day-screen');
    await expect(day).toContainText('María L.');
    await expect(day.getByTestId('pro-day-meals')).toContainText('Sin comidas registradas.');
    await expect(day.getByTestId('pro-day-workouts')).toContainText('Sin entrenos registrados.');
    await page.goBack();
    await screen(page, 'pro-client-screen');

    // AC10: under `ed_soft_stop` the professional is told the client sees no numbers.
    await raiseSoftStop(page, CLIENT);
    await page.reload();
    const hidden = await screen(page, 'pro-client-screen');
    await expect(hidden.getByTestId('pro-client-numbers-hidden')).toContainText(
      'Este cliente no ve cifras',
    );

    // AC9 and AC6: the client sees when they were last read and removes the access.
    await switchTo(page, CLIENT);
    mine = await openMyProfessionals(page);
    const linkRow = mine.getByTestId('pro-links-active').locator('[data-testid$="-viewed"]');
    await expect(linkRow).toContainText('Vio tus datos por última vez: hoy');
    await mine.getByTestId('pro-links-active').locator('[data-testid$="-open"]').click();
    const link = await screen(page, 'pro-link-screen');
    await link.getByTestId('pro-link-remove').click();
    await link.getByTestId('pro-link-remove-yes').click();
    mine = await screen(page, 'my-professionals-screen');
    await expect(mine.getByTestId('pro-links-empty')).toBeVisible();

    // The professional no longer has the client.
    await switchTo(page, PRO);
    panel = await openPanel(page);
    await expect(panel.getByTestId('pro-panel-count')).toHaveText('0 de 15 clientes');
    await expect(panel.getByTestId('pro-panel-empty')).toBeVisible();
  });
});
