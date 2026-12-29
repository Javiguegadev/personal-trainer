import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  acceptConsent,
  confirmSummary,
  fillForm,
  localToday,
  openNotices,
  openTab,
  screen,
  signInWithEmail,
} from './app';

/** Must match `MOCK_PRO_REVIEW_KEY` in packages/api-client/src/mock. */
const MOCK_PRO_REVIEW_KEY = 'pt.mock-pro-review.v1';

const PRO = 'ana.pro@example.com';
const PRO_NAME = 'Ana Pérez Gómez';
const CLIENT = 'lucia@example.com';

async function onboard(page: Page, email: string): Promise<Locator> {
  await signInWithEmail(page, email);
  const form = await acceptConsent(page);
  await fillForm(form, {
    sex: 'female',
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

/** The day after an ISO date. */
function nextDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Part (a) in short: an approved nutritionist and trainer, and a client who gave them both scopes.
 * Leaves the professional on the client's screen.
 */
async function linkedClient(page: Page): Promise<Locator> {
  await onboard(page, PRO);
  let profile = await openTab(page, 'profile');
  await profile.getByTestId('open-professional').click();
  const request = await screen(page, 'pro-request-screen');
  await request.getByTestId('pro-request-professions-nutrition').click();
  await request.getByTestId('pro-request-professions-training').click();
  await request.getByTestId('pro-request-full-name').fill(PRO_NAME);
  await request.getByTestId('pro-request-registry-body').fill('CODINMA');
  await request.getByTestId('pro-request-registry-number').fill('AND-01234');
  await request.getByTestId('pro-request-send').click();
  await expect(request.getByTestId('pro-status-pending')).toBeVisible();
  // The human's `pro:review` on the mock (D20).
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
    MOCK_PRO_REVIEW_KEY,
    JSON.stringify({ reviews: [{ email: PRO, action: 'approve' }] }),
  ] as const);

  await page.goto('/');
  await screen(page, 'today-screen');
  profile = await openTab(page, 'profile');
  await profile.getByTestId('sign-out').click();
  await screen(page, 'sign-in-screen');
  await onboard(page, CLIENT);
  profile = await openTab(page, 'profile');
  await profile.getByTestId('open-my-professionals').click();
  const mine = await screen(page, 'my-professionals-screen');
  await mine.getByTestId('link-code-create').click();
  const code = (await mine.getByTestId('link-code').innerText()).trim();

  await switchTo(page, PRO);
  profile = await openTab(page, 'profile');
  await profile.getByTestId('open-pro-panel').click();
  let panel = await screen(page, 'pro-panel-screen');
  await panel.getByTestId('pro-panel-add').click();
  const add = await screen(page, 'pro-add-screen');
  await add.getByTestId('pro-add-code').fill(code);
  await add.getByTestId('pro-add-label').fill('Lucía');
  await add.getByTestId('pro-add-send').click();
  await expect(
    (await screen(page, 'pro-panel-screen')).getByTestId('pro-panel-pending'),
  ).toBeVisible();

  const today = await switchTo(page, CLIENT);
  await today.getByTestId('today-pro-links-review').click();
  const decide = await screen(page, 'pro-link-screen');
  await decide.getByTestId('pro-link-scopes-nutrition').click();
  await decide.getByTestId('pro-link-scopes-training').click();
  await decide.getByTestId('pro-link-consent').click();
  await decide.getByTestId('pro-link-accept').click();
  await expect(decide.getByTestId('pro-link-accepted')).toBeVisible();

  await switchTo(page, PRO);
  profile = await openTab(page, 'profile');
  await profile.getByTestId('open-pro-panel').click();
  panel = await screen(page, 'pro-panel-screen');
  await panel.getByTestId('pro-panel-active').locator('[data-testid$="-open"]').click();
  return screen(page, 'pro-client-screen');
}

/** "Proponer objetivos": the targets in use with `delta` g of protein moved from the carbohydrates. */
async function proposeTargets(page: Page, client: Locator, delta: number, note: string) {
  await client.getByTestId('pro-propose-targets').click();
  const form = await screen(page, 'pro-targets-screen');
  const protein = Number(await form.getByTestId('pro-targets-protein').inputValue());
  const carbs = Number(await form.getByTestId('pro-targets-carbs').inputValue());
  await form.getByTestId('pro-targets-protein').fill(String(protein + delta));
  await form.getByTestId('pro-targets-carbs').fill(String(carbs - delta));
  await form.getByTestId('pro-targets-note').fill(note);
  await form.getByTestId('pro-targets-send').click();
  await expect(form.getByTestId('pro-targets-sent')).toContainText('Propuesta enviada');
  await form.getByTestId('pro-targets-sent').getByRole('button').click();
  return { protein: protein + delta, client: await screen(page, 'pro-client-screen') };
}

/** A pending proposal in "Mis profesionales" whose summary has `text`, opened. */
async function openProposal(page: Page, text: string): Promise<Locator> {
  const mine = await screen(page, 'my-professionals-screen');
  await mine
    .getByTestId('proposals-pending')
    .locator('[data-testid^="proposal-row-"]')
    .filter({ hasText: text })
    .first()
    .locator('[data-testid$="-open"]')
    .click();
  return screen(page, 'proposal-screen');
}

test.describe('proposals (spec 022, part b)', () => {
  test('a professional proposes targets, a plan and a routine; the client accepts them, rejects one with a reason, and the professional sees how each ended (AC11–AC18)', async ({
    page,
  }) => {
    test.setTimeout(360_000);
    // A phone that allows notices (spec 034), scripted as in notifications.spec.ts.
    await page.addInitScript(() => {
      (globalThis as { __ptNotificationsFake?: unknown }).__ptNotificationsFake = {
        permission: 'granted',
      };
    });
    let client = await linkedClient(page);
    const tomorrow = nextDay(await localToday(page));

    // AC13: targets within the client's limits, with a note.
    const proposed = await proposeTargets(page, client, 10, 'Un poco más de proteína.');
    client = proposed.client;

    // AC11: a plan, with the planner's own editors: tomorrow's breakfast found by search.
    await client.getByTestId('pro-propose-plan').click();
    let composer = await screen(page, 'pro-plan-screen');
    await composer.getByTestId(`pro-plan-day-${tomorrow}`).click();
    await composer.getByTestId('meal-breakfast-add').click();
    const search = await screen(page, 'pro-plan-food');
    await search.getByTestId('pro-plan-search').fill('pechuga');
    await search
      .getByTestId('pro-plan-results')
      .getByText('Pechuga de pollo a la plancha', { exact: true })
      .click();
    await expect(page.getByTestId('portion-submit')).toHaveText('Añadir al plan');
    await page.getByTestId('portion-submit').click();
    await expect(
      (await screen(page, 'pro-plan-food')).getByTestId('pro-plan-food-added'),
    ).toContainText('Pechuga de pollo a la plancha');
    await page.getByTestId('pro-plan-food-done').click();
    composer = await screen(page, 'pro-plan-screen');
    await expect(composer.getByTestId('pro-plan-summary')).toContainText('En el plan: 1 día');
    await composer.getByTestId('pro-plan-send').click();
    await expect(composer.getByTestId('pro-plan-sent')).toBeVisible();
    await composer.getByTestId('pro-plan-sent').getByRole('button').click();
    client = await screen(page, 'pro-client-screen');

    // AC12: a routine for a client who has none, with the routine editor in proposal mode.
    await client.getByTestId('pro-propose-routine').click();
    let routine = await screen(page, 'pro-routine-screen');
    await expect(routine).toContainText('Lucía no tiene rutina');
    await expect(routine.getByTestId('pro-routine-send')).toBeDisabled();
    await routine.getByTestId('routine-add-exercise-0').click();
    const picker = await screen(page, 'exercise-picker');
    await expect(picker.getByTestId('picker-create')).toHaveCount(0);
    await picker.getByTestId('picker-search').fill('press banca');
    await picker.getByTestId('exercise-option-press-banca').click();
    await picker.getByTestId('picker-add').click();
    routine = await screen(page, 'pro-routine-screen');
    await expect(routine.getByTestId('routine-exercise-0-0')).toContainText('Press de banca');
    await routine.getByTestId('pro-routine-send').click();
    await expect(routine.getByTestId('pro-routine-sent')).toBeVisible();
    await routine.getByTestId('pro-routine-sent').getByRole('button').click();
    client = await screen(page, 'pro-client-screen');

    // A second targets proposal, which the client will reject.
    client = (await proposeTargets(page, client, 5, 'Otra opción.')).client;
    await expect(client.getByTestId('pro-proposals-count')).toHaveText('4 de 5 pendientes');

    // AC14: the client sees them on Today and in "Mis profesionales".
    const today = await switchTo(page, CLIENT);
    await expect(today.getByTestId('today-proposals-text')).toHaveText(
      'Tienes 4 propuestas pendientes de tus profesionales.',
    );
    // Spec 034 AC1, AC4: a link offers the notices, and "Propuestas" is among them.
    await openNotices(today);
    await today.getByTestId('notifications-card-choose').click();
    const notices = await screen(page, 'notifications-screen');
    await notices.getByTestId('notifications-proposal-switch').click();
    await expect(notices.getByTestId('notifications-proposal-switch')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.goBack();
    await expect(today.getByTestId('notifications-card')).toHaveCount(0);
    await today.getByTestId('today-proposals-open').click();

    // Spec 034 AC14: the notice of a proposal opens it.
    const row = (await screen(page, 'my-professionals-screen'))
      .getByTestId('proposals-pending')
      .locator('[data-testid^="proposal-row-"]:not([data-testid$="-open"])')
      .first();
    const id = (await row.getAttribute('data-testid'))!.replace('proposal-row-', '');
    await page.evaluate((proposalId) => {
      (
        globalThis as unknown as { __ptNotifications: { open: (data: unknown) => void } }
      ).__ptNotifications.open({ target: { kind: 'proposal', id: proposalId } });
    }, id);
    await screen(page, 'proposal-screen');
    await page.goBack();

    // AC17: the targets before and after, then accepted: Today uses them, with a way back.
    let proposal = await openProposal(page, 'nuevos objetivos diarios');
    await expect(proposal.getByTestId('proposal-note')).toContainText('Un poco más de proteína.');
    await expect(proposal.getByTestId('proposal-targets')).toContainText(`${proposed.protein} g`);
    await proposal.getByTestId('proposal-accept').click();
    await expect(proposal.getByTestId('proposal-accepted')).toBeVisible();

    // AC15: the plan's day with its meal, accepted into the planner with "Propuesto por".
    await page.goBack();
    proposal = await openProposal(page, 'plan para 1 día');
    await expect(proposal.getByTestId(`proposal-day-${tomorrow}`)).toContainText(
      'Pechuga de pollo a la plancha',
    );
    await proposal.getByTestId('proposal-accept').click();
    await expect(proposal.getByTestId('proposal-accepted')).toBeVisible();

    // AC16: the routine proposed (the client had none), accepted as "Mi rutina".
    await page.goBack();
    proposal = await openProposal(page, 'te propone una rutina');
    await expect(proposal.getByTestId('proposal-routine-proposed')).toContainText('Press de banca');
    await proposal.getByTestId('proposal-accept').click();
    await expect(proposal.getByTestId('proposal-accepted')).toBeVisible();

    // AC18: the second targets proposal, rejected with a reason.
    await page.goBack();
    proposal = await openProposal(page, 'nuevos objetivos diarios');
    await proposal.getByTestId('proposal-reject').click();
    await proposal.getByTestId('proposal-reason-field').fill('Prefiero probar la primera un mes.');
    await proposal.getByTestId('proposal-reject-yes').click();
    await expect(proposal.getByTestId('proposal-rejected')).toBeVisible();

    // What was accepted is in use: the nutritionist's targets on Today, the plan, the routine.
    await page.goto('/');
    const home = await screen(page, 'today-screen');
    await expect(home.getByTestId('today-proposals')).toHaveCount(0);
    await expect(home.getByTestId('target-override')).toContainText(
      `Objetivos de ${PRO_NAME}, tu nutricionista`,
    );
    const training = await openTab(page, 'training');
    await expect(training).toContainText('Siguiente: Sesión A');

    // "Volver a mis objetivos calculados", confirmed first.
    const back = await openTab(page, 'today');
    await back.getByTestId('target-override-remove').click();
    await back.getByTestId('target-override-remove-yes').click();
    await expect(back.getByTestId('target-override')).toHaveCount(0);

    await page.goto(`/day/${tomorrow}`);
    const day = await screen(page, 'day-screen');
    await expect(day.getByTestId('day-plan-item-origin')).toHaveText(`Propuesto por ${PRO_NAME}`);

    // The professional sees how each ended, the client's reason, and withdraws a new one (AC18).
    await switchTo(page, PRO);
    const profile = await openTab(page, 'profile');
    await profile.getByTestId('open-pro-panel').click();
    const panel = await screen(page, 'pro-panel-screen');
    await panel.getByTestId('pro-panel-active').locator('[data-testid$="-open"]').click();
    client = await screen(page, 'pro-client-screen');
    const sent = client.getByTestId('pro-proposals');
    await expect(client.getByTestId('pro-proposals-count')).toHaveText('0 de 5 pendientes');
    await expect(sent.getByText(/^Aceptada/)).toHaveCount(3);
    await expect(sent.getByText(/^Rechazada/)).toHaveCount(1);
    await expect(sent).toContainText('Su motivo: Prefiero probar la primera un mes.');

    client = (await proposeTargets(page, client, 5, 'Última propuesta.')).client;
    await client
      .locator('[data-testid^="pro-proposal-"][data-testid$="-withdraw"]')
      .first()
      .click();
    await client.getByTestId('pro-proposal-withdraw-yes').click();
    await expect(client.getByText(/^Retirada/)).toHaveCount(1);
    await expect(client.getByTestId('pro-proposals-count')).toHaveText('0 de 5 pendientes');
  });
});
