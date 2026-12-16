import {
  ApiErrorSchema,
  CONSENT_VERSION,
  ClientProLinksResponseSchema,
  ProLinkCodeResponseSchema,
  ProLinkRedeemResponseSchema,
  type MealItem,
  type ProfessionalRequest,
  type ProfileInput,
  type ProScope,
  type Workout,
} from '@pt/contracts';
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { OTHER_USER_ID, USER_ID, profileInput, type createTestApp } from './fakes';

/** Spec 022 tests: the client is the default user; the professional is another user. */
export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

export const CLIENT_ID = USER_ID;
export const PRO_ID = OTHER_USER_ID;
/** A second professional, or a second client. */
export const THIRD_ID = '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f';

export const errorOf = async (res: Response) => ApiErrorSchema.parse(await res.json());

export function proRequest(overrides: Partial<ProfessionalRequest> = {}): ProfessionalRequest {
  return {
    professions: ['nutrition'],
    fullName: 'Ana López García',
    registryBody: 'CODINMA',
    registryNumber: 'AND-00123',
    country: 'ES',
    ...overrides,
  };
}

/** Signed-in users with a consent and a profile, and their bearer tokens. */
export async function signUp(t: TestApp, userId: string, profile: Partial<ProfileInput> = {}) {
  const token =
    userId === USER_ID ? t.token : await t.tokens.sign({ sub: userId, email: `${userId}@x.es` });
  const consent = await t.call(
    'POST',
    '/me/consent',
    { kind: 'health_data', version: CONSENT_VERSION },
    token,
  );
  expect(consent.status).toBe(204);
  const saved = await t.call('PUT', '/me/profile', profileInput(profile), token);
  expect(saved.status).toBe(200);
  return token;
}

/** A user whose professional request the human approved. */
export async function approvedPro(
  t: TestApp,
  userId: string = PRO_ID,
  professions: ProScope[] = ['nutrition', 'training'],
) {
  const token = await signUp(t, userId);
  const res = await t.call('POST', '/me/professional', proRequest({ professions }), token);
  expect(res.status).toBe(200);
  t.store.pro.review(userId, 'approved');
  return token;
}

export async function newCode(t: TestApp, token: string = t.token) {
  const res = await t.call('POST', '/me/pro-links/codes', undefined, token);
  expect(res.status).toBe(200);
  return ProLinkCodeResponseSchema.parse(await res.json()).code;
}

export async function redeem(t: TestApp, proToken: string, code: string, label = 'María L.') {
  const res = await t.call('POST', '/pro/links', { code, clientLabel: label }, proToken);
  expect(res.status).toBe(200);
  return ProLinkRedeemResponseSchema.parse(await res.json()).client;
}

export async function clientLinks(t: TestApp, token: string = t.token) {
  const res = await t.call('GET', '/me/pro-links', undefined, token);
  expect(res.status).toBe(200);
  return ClientProLinksResponseSchema.parse(await res.json());
}

export async function accept(
  t: TestApp,
  linkId: string,
  scopes: ProScope[],
  token: string = t.token,
) {
  return t.call(
    'POST',
    `/me/pro-links/${linkId}/accept`,
    {
      scopes,
      consentVersion: CONSENT_VERSION,
    },
    token,
  );
}

/**
 * The client (signed up) linked to an approved professional with these scopes: returns the
 * professional's token and the link id.
 */
export async function linked(
  t: TestApp,
  scopes: ProScope[],
  options: { proId?: string; clientToken?: string } = {},
) {
  const proToken = await approvedPro(t, options.proId ?? PRO_ID);
  const client = await redeem(t, proToken, await newCode(t, options.clientToken ?? t.token));
  const res = await accept(t, client.linkId, scopes, options.clientToken ?? t.token);
  expect(res.status).toBe(200);
  return { proToken, linkId: client.linkId };
}

export function mealItem(localDate: string, overrides: Partial<MealItem> = {}): MealItem {
  return {
    id: randomUUID(),
    localDate,
    mealType: 'lunch',
    foodId: null,
    servingId: null,
    servings: null,
    servingLabel: null,
    grams: null,
    unit: 'g',
    label: 'Lentejas',
    nutrients: { kcal: 450, proteinG: 25, carbsG: 60, fatG: 9, fiberG: null },
    inputMethod: 'quick_add',
    plannedItemId: null,
    recordedAt: `${localDate}T12:00:00.000Z`,
    ...overrides,
  };
}

export function workout(localDate: string): Workout {
  return {
    id: randomUUID(),
    localDate,
    kind: 'gym',
    activity: null,
    name: 'Torso',
    startedAt: `${localDate}T18:00:00.000Z`,
    minutes: 50,
    sessionRpe: null,
    inputMethod: 'live',
    programSessionId: null,
    plannedWorkoutId: null,
    importPlatform: null,
    originName: null,
    exercises: [],
    recordedAt: `${localDate}T19:00:00.000Z`,
  };
}
