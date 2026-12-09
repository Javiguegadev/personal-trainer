import {
  CONSENT_VERSION,
  type ProfessionalRequest,
  type ProfileInput,
  type ProScope,
} from '@pt/contracts';
import { createMockApiClient, MOCK_DB_KEY, type KeyValueStorage } from '../mock/backend';
import { mockAccessToken, mockUserFromEmail, type MockUser } from '../mock/identity';
import { MOCK_PRO_REVIEW_KEY, type MockProReview } from '../mock/professional';
import { profileInput } from './fixtures';

/**
 * A mock backend shared by several accounts (spec 022): one client of the mock, as the app has, whose
 * session is switched with `as`. `seed` changes the stored rows and reopens it.
 */
export const TODAY = '2026-12-09';

export const CLIENT = mockUserFromEmail('lucia@example.com');
export const PRO = mockUserFromEmail('ana@example.com');
export const OTHER_PRO = mockUserFromEmail('marta@example.com');

export const proRequest = (
  professions: ProScope[] = ['nutrition', 'training'],
): ProfessionalRequest => ({
  professions,
  fullName: 'Ana García López',
  registryBody: 'CODINMA',
  registryNumber: 'AND-00123',
  country: 'ES',
});

function memoryStorage(): KeyValueStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

export function proWorld() {
  const storage = memoryStorage();
  let now = new Date(`${TODAY}T10:00:00.000Z`);
  let user: MockUser = CLIENT;
  const open = () =>
    createMockApiClient({
      getAccessToken: async () => mockAccessToken(user),
      storage,
      now: () => now,
    });
  let api = open();

  const world = {
    storage,
    /** The backend as last opened, signed in as the last `as`. */
    api: () => api,
    /** Signs in as this account and returns the backend. */
    as: (next: MockUser) => {
      user = next;
      return api;
    },
    now: () => now,
    /** Moves the server clock forward. */
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
    /** Consent and a profile for the current account. */
    onboard: async (overrides: Partial<ProfileInput> = {}) => {
      await api.grantConsent({ kind: 'health_data', version: CONSENT_VERSION });
      return api.updateProfile({ ...profileInput, today: TODAY, ...overrides });
    },
    /** The human's `pro:review` (see `MOCK_PRO_REVIEW_KEY`). */
    review: (reviews: MockProReview[]) => {
      storage.setItem(MOCK_PRO_REVIEW_KEY, JSON.stringify({ reviews }));
    },
    /** An onboarded, approved professional; leaves the session on them. */
    approvedPro: async (who: MockUser = PRO, professions?: ProScope[]) => {
      world.as(who);
      await world.onboard();
      await api.requestProfessional(proRequest(professions));
      world.review([{ email: who.email, action: 'approve' }]);
      await api.professional();
      return api;
    },
    /** A code created by this client; leaves the session on them. */
    codeOf: async (who: MockUser = CLIENT) => {
      world.as(who);
      return (await api.createLinkCode()).code;
    },
    /** An active link of `client` with `pro` and these scopes; leaves the session on the client. */
    link: async (scopes: ProScope[], pro: MockUser = PRO, client: MockUser = CLIENT) => {
      const code = await world.codeOf(client);
      world.as(pro);
      const { client: added } = await api.redeemLinkCode({ code, clientLabel: 'Lucía' });
      world.as(client);
      await api.acceptProLink(added.linkId, { scopes, consentVersion: CONSENT_VERSION });
      return added.linkId;
    },
    /** Changes the stored rows, then reopens the backend so it reads them. */
    seed: (mutate: (db: Record<string, Record<string, unknown>>) => void) => {
      const db = JSON.parse(storage.getItem(MOCK_DB_KEY)!) as Record<
        string,
        Record<string, unknown>
      >;
      mutate(db);
      storage.setItem(MOCK_DB_KEY, JSON.stringify(db));
      api = open();
    },
  };
  return world;
}
