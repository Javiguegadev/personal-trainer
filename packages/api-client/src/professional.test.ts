import {
  CONSENT_VERSION,
  type ClientProLinksResponse,
  type ProClient,
  type ProClientsResponse,
  type ProfessionalResponse,
  type ProLinkAcceptRequest,
} from '@pt/contracts';
import { MutationObserver, QueryClient, type MutationOptions } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, isApiError } from './client';
import {
  acceptProLinkMutationOptions,
  changeProLinkScopesMutationOptions,
  createLinkCodeMutationOptions,
  endProClientMutationOptions,
  endProLinkMutationOptions,
  isProAccessRefused,
  proClientDayQueryOptions,
  proClientOverviewQueryOptions,
  proClientsQueryOptions,
  professionalQueryOptions,
  proKeys,
  proLinksQueryOptions,
  redeemLinkCodeMutationOptions,
  requestProfessionalMutationOptions,
  setProClientLabelMutationOptions,
  withProClient,
} from './professional';
import { CLIENT, OTHER_PRO, PRO, proRequest, proWorld, TODAY } from './test/pro-world';

const BASE = 'http://api.test';
const LINK_ID = '7a000000-0000-4000-8000-000000000001';
const CLIENT_ID = '7b000000-0000-4000-8000-000000000001';

const linksBody: ClientProLinksResponse = { links: [], codeExpiresAt: null, canLink: true };
const clientsBody: ProClientsResponse = { clients: [], clientsMax: 15 };
const professionalBody: ProfessionalResponse = { professional: null };
const proClient: ProClient = {
  linkId: LINK_ID,
  clientId: null,
  status: 'pending',
  clientLabel: 'María L.',
  scopes: [],
  requestedAt: '2026-12-09T10:00:00.000Z',
  acceptedAt: null,
  lastLogDate: null,
};
const basics = {
  linkId: LINK_ID,
  clientLabel: 'María L.',
  scopes: ['training'],
  sex: 'female',
  age: 36,
  today: TODAY,
  numbersHidden: false,
};

/** Runs a mutation's options as `useMutation` would. */
function run<TData, TVariables>(
  queryClient: QueryClient,
  options: MutationOptions<TData, unknown, TVariables>,
  variables: TVariables,
): Promise<TData> {
  return new MutationObserver(queryClient, options).mutate(variables);
}

describe('professional client (spec 022)', () => {
  it('maps each method to its route, verb and JSON body', async () => {
    const accept: ProLinkAcceptRequest = { scopes: ['nutrition'], consentVersion: CONSENT_VERSION };
    const cases = [
      {
        run: (a: Api) => a.professional(),
        method: 'GET',
        path: '/me/professional',
        res: professionalBody,
      },
      {
        run: (a: Api) => a.requestProfessional(proRequest()),
        method: 'POST',
        path: '/me/professional',
        body: proRequest(),
        res: professionalBody,
      },
      {
        run: (a: Api) => a.createLinkCode(),
        method: 'POST',
        path: '/me/pro-links/codes',
        res: { code: 'ABCDEFGH', expiresAt: '2026-12-10T10:00:00.000Z' },
      },
      { run: (a: Api) => a.proLinks(), method: 'GET', path: '/me/pro-links', res: linksBody },
      {
        run: (a: Api) => a.acceptProLink(LINK_ID, accept),
        method: 'POST',
        path: `/me/pro-links/${LINK_ID}/accept`,
        body: accept,
        res: linksBody,
      },
      {
        run: (a: Api) => a.changeProLinkScopes(LINK_ID, { scopes: ['training'] }),
        method: 'PUT',
        path: `/me/pro-links/${LINK_ID}`,
        body: { scopes: ['training'] },
        res: linksBody,
      },
      {
        run: (a: Api) => a.endProLink(LINK_ID),
        method: 'DELETE',
        path: `/me/pro-links/${LINK_ID}`,
        res: linksBody,
      },
      { run: (a: Api) => a.proClients(), method: 'GET', path: '/pro/clients', res: clientsBody },
      {
        run: (a: Api) => a.redeemLinkCode({ code: 'abcd-efgh', clientLabel: 'María L.' }),
        method: 'POST',
        path: '/pro/links',
        body: { code: 'abcd-efgh', clientLabel: 'María L.' },
        res: { client: proClient },
      },
      {
        run: (a: Api) => a.setProClientLabel(LINK_ID, { clientLabel: 'María' }),
        method: 'PUT',
        path: `/pro/links/${LINK_ID}`,
        body: { clientLabel: 'María' },
        res: clientsBody,
      },
      {
        run: (a: Api) => a.endProClient(LINK_ID),
        method: 'DELETE',
        path: `/pro/links/${LINK_ID}`,
        res: clientsBody,
      },
      {
        run: (a: Api) => a.proClientOverview(CLIENT_ID, { from: '2026-12-07', to: '2026-12-13' }),
        method: 'GET',
        path: `/pro/clients/${CLIENT_ID}/overview?from=2026-12-07&to=2026-12-13`,
        res: {
          client: basics,
          from: '2026-12-07',
          to: '2026-12-13',
          nutrition: null,
          training: null,
        },
      },
      {
        run: (a: Api) => a.proClientDay(CLIENT_ID, TODAY),
        method: 'GET',
        path: `/pro/clients/${CLIENT_ID}/day/${TODAY}`,
        res: { client: basics, date: TODAY, nutrition: null, training: null },
      },
    ];

    for (const c of cases) {
      const fetchImpl = vi.fn(async (_url: URL, _init?: RequestInit) => Response.json(c.res));
      const api = createApiClient({
        baseUrl: BASE,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      await expect(c.run(api), c.path).resolves.toBeTruthy();
      const [url, init] = fetchImpl.mock.calls[0]!;
      expect(String(url), c.path).toBe(`${BASE}${c.path}`);
      expect(init?.method ?? 'GET', c.path).toBe(c.method);
      if ('body' in c) expect(JSON.parse(String(init?.body)), c.path).toEqual(c.body);
      else expect(init?.body, c.path).toBeUndefined();
    }
  });

  it('tells the 403 of a professional not approved apart from others (AC21)', () => {
    for (const code of [
      'not_professional',
      'professional_pending',
      'professional_suspended',
    ] as const) {
      expect(isProAccessRefused(new ApiError(403, code, 'x'))).toBe(true);
    }
    expect(isProAccessRefused(new ApiError(403, 'consent_required', 'x'))).toBe(false);
    expect(isProAccessRefused(new TypeError('offline'))).toBe(false);
  });
});

type Api = ReturnType<typeof createApiClient>;

describe('professional cache (spec 022)', () => {
  it('every write needs a connection: never paused, never retried', () => {
    const w = proWorld();
    const queryClient = new QueryClient();
    for (const options of [
      requestProfessionalMutationOptions(w.api(), queryClient),
      createLinkCodeMutationOptions(w.api(), queryClient),
      acceptProLinkMutationOptions(w.api(), queryClient),
      changeProLinkScopesMutationOptions(w.api(), queryClient),
      endProLinkMutationOptions(w.api(), queryClient),
      redeemLinkCodeMutationOptions(w.api(), queryClient),
      setProClientLabelMutationOptions(w.api(), queryClient),
      endProClientMutationOptions(w.api(), queryClient),
    ]) {
      expect(options).toMatchObject({ networkMode: 'always', retry: false });
    }
  });

  it('the request shows as pending at once; a 409 fetches it again (AC1)', async () => {
    const w = proWorld();
    w.as(PRO);
    await w.onboard();
    const queryClient = new QueryClient();
    await queryClient.fetchQuery(professionalQueryOptions(w.api()));
    const options = requestProfessionalMutationOptions(w.api(), queryClient);
    await run(queryClient, options, proRequest());
    expect(queryClient.getQueryData<ProfessionalResponse>(proKeys.professional)).toMatchObject({
      professional: { status: 'pending' },
    });
    const error = await run(queryClient, options, proRequest()).catch((e: unknown) => e);
    expect(isApiError(error, 'professional_exists')).toBe(true);
    expect(queryClient.getQueryState(proKeys.professional)?.isInvalidated).toBe(true);
  });

  it('a new code shows its expiry in the list; the code is only in the result (AC3, D4)', async () => {
    const w = proWorld();
    w.as(CLIENT);
    await w.onboard();
    const queryClient = new QueryClient();
    await queryClient.fetchQuery(proLinksQueryOptions(w.api()));
    const { code, expiresAt } = await run(
      queryClient,
      createLinkCodeMutationOptions(w.api(), queryClient),
      undefined,
    );
    const cached = queryClient.getQueryData<ClientProLinksResponse>(proKeys.links);
    expect(cached).toEqual({ links: [], codeExpiresAt: expiresAt, canLink: true });
    expect(JSON.stringify(cached)).not.toContain(code);
  });

  it('accept, change and end write the whole list; a 409 fetches it again (AC5–AC7, D16)', async () => {
    const w = proWorld();
    await w.approvedPro();
    await w.approvedPro(OTHER_PRO);
    w.as(CLIENT);
    await w.onboard();
    await w.link(['nutrition']);
    const code = await w.codeOf();
    w.as(OTHER_PRO);
    const { client } = await w.api().redeemLinkCode({ code, clientLabel: 'L' });
    w.as(CLIENT);
    const queryClient = new QueryClient();
    await queryClient.fetchQuery(proLinksQueryOptions(w.api()));
    const links = () => queryClient.getQueryData<ClientProLinksResponse>(proKeys.links)!.links;

    const accept = acceptProLinkMutationOptions(w.api(), queryClient);
    const taken = await run(queryClient, accept, {
      id: client.linkId,
      scopes: ['nutrition'],
      consentVersion: CONSENT_VERSION,
    }).catch((e: unknown) => e);
    expect(isApiError(taken, 'scope_taken')).toBe(true);
    expect(queryClient.getQueryState(proKeys.links)?.isInvalidated).toBe(true);

    await run(queryClient, accept, {
      id: client.linkId,
      scopes: ['training'],
      consentVersion: CONSENT_VERSION,
    });
    expect(links().map((l) => l.status)).toEqual(['active', 'active']);

    await run(queryClient, changeProLinkScopesMutationOptions(w.api(), queryClient), {
      id: client.linkId,
      scopes: ['training'],
    });
    await run(queryClient, endProLinkMutationOptions(w.api(), queryClient), client.linkId);
    expect(links()).toHaveLength(1);
  });

  it('"Añadir cliente" shows the new client at once, then fetches the list (AC4)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    const code = await w.codeOf();
    w.as(PRO);
    const queryClient = new QueryClient();
    await queryClient.fetchQuery(proClientsQueryOptions(w.api()));
    const { client } = await run(queryClient, redeemLinkCodeMutationOptions(w.api(), queryClient), {
      code,
      clientLabel: 'María L.',
    });
    expect(queryClient.getQueryData<ProClientsResponse>(proKeys.clients)?.clients).toEqual([
      client,
    ]);
  });

  it('a refused /pro write fetches the professional side and the clients again (AC2)', async () => {
    const w = proWorld();
    await w.approvedPro();
    const queryClient = new QueryClient();
    await queryClient.fetchQuery(professionalQueryOptions(w.api()));
    await queryClient.fetchQuery(proClientsQueryOptions(w.api()));
    w.review([{ email: PRO.email, action: 'suspend' }]);
    const error = await run(queryClient, redeemLinkCodeMutationOptions(w.api(), queryClient), {
      code: 'ABCDEFGH',
      clientLabel: 'L',
    }).catch((e: unknown) => e);
    expect(isApiError(error, 'professional_suspended')).toBe(true);
    expect(queryClient.getQueryState(proKeys.professional)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(proKeys.clients)?.isInvalidated).toBe(true);
  });

  it('ending a link leaves nothing read of that client in memory (AC6)', async () => {
    const w = proWorld();
    await w.approvedPro();
    w.as(CLIENT);
    await w.onboard();
    const linkId = await w.link(['training']);
    w.as(PRO);
    const queryClient = new QueryClient();
    await queryClient.fetchQuery(proClientsQueryOptions(w.api()));
    const range = { from: TODAY, to: TODAY };
    await queryClient.fetchQuery(proClientOverviewQueryOptions(w.api(), CLIENT.userId, range));
    await queryClient.fetchQuery(proClientDayQueryOptions(w.api(), CLIENT.userId, TODAY));

    await run(queryClient, setProClientLabelMutationOptions(w.api(), queryClient), {
      linkId,
      clientLabel: 'Lucía M.',
    });
    expect(queryClient.getQueryData<ProClientsResponse>(proKeys.clients)?.clients).toMatchObject([
      { clientLabel: 'Lucía M.' },
    ]);

    await run(queryClient, endProClientMutationOptions(w.api(), queryClient), linkId);
    expect(queryClient.getQueryData<ProClientsResponse>(proKeys.clients)?.clients).toEqual([]);
    expect(queryClient.getQueryData(proKeys.overview(CLIENT.userId, range))).toBeUndefined();
    expect(queryClient.getQueryData(proKeys.day(CLIENT.userId, TODAY))).toBeUndefined();
  });

  it('puts a client in place of its link, or first', () => {
    const other = { ...proClient, linkId: '7a000000-0000-4000-8000-000000000002' };
    const list = { clients: [other, proClient], clientsMax: 15 };
    const active = { ...proClient, status: 'active' as const, clientId: CLIENT_ID };
    expect(withProClient(list, active).clients).toEqual([other, active]);
    expect(withProClient({ clients: [other], clientsMax: 15 }, proClient).clients).toEqual([
      proClient,
      other,
    ]);
  });
});
