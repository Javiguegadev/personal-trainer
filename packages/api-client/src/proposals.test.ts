import type {
  ClientProposalsResponse,
  MeResponse,
  ProposalPayload,
  ProProposalsResponse,
} from '@pt/contracts';
import { addDays, targetLimits } from '@pt/core';
import { MutationObserver, QueryClient, type MutationOptions } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from './client';
import { meKey, reviewKey } from './keys';
import { MOCK_CATALOG, toMockFood } from './mock/foods';
import { planKeys } from './plan';
import { changeProLinkScopesMutationOptions } from './professional';
import {
  acceptProposalMutationOptions,
  pendingProposals,
  proposalKeys,
  proposalsQueryOptions,
  proProposalsQueryOptions,
  rejectProposalMutationOptions,
  removeTargetOverrideMutationOptions,
  sendProposalMutationOptions,
  withdrawProposalMutationOptions,
} from './proposals';
import { CLIENT, PRO, proWorld, TODAY } from './test/pro-world';

const BASE = 'http://api.test';
const egg = toMockFood(
  MOCK_CATALOG.find((f) => f.key === 'd-huevo')!,
  'es',
);

const plan: ProposalPayload = {
  kind: 'plan',
  mealItems: [
    {
      localDate: addDays(TODAY, 1),
      mealType: 'breakfast',
      foodId: egg.id,
      portion: { kind: 'serving', servingId: egg.servings[0]!.id, servings: 2 },
    },
  ],
  workouts: [],
};

/** Runs a mutation's options as `useMutation` would. */
function run<TData, TVariables>(
  queryClient: QueryClient,
  options: MutationOptions<TData, unknown, TVariables>,
  variables: TVariables,
): Promise<TData> {
  return new MutationObserver(queryClient, options).mutate(variables);
}

/** A client linked to an approved professional with both scopes; the session is on the client. */
async function linked() {
  const w = proWorld();
  await w.approvedPro();
  w.as(CLIENT);
  await w.onboard();
  const linkId = await w.link(['nutrition', 'training']);
  return { w, linkId };
}

async function sent(w: ReturnType<typeof proWorld>, payload: ProposalPayload = plan) {
  w.as(PRO);
  const { proposal } = await w.api().sendProposal(CLIENT.userId, { payload, note: null });
  w.as(CLIENT);
  return proposal;
}

describe('proposals client (spec 022 part b)', () => {
  it('maps each method to its route, verb and JSON body', async () => {
    const { w } = await linked();
    const proposal = await sent(w);
    const [clientProposal] = (await w.api().proposals()).proposals;
    const me: MeResponse = await w.api().me();
    const ID = proposal.id;
    const CLIENT_ID = CLIENT.userId;
    const request = { payload: plan, note: null };
    const cases = [
      {
        run: (a: Api) => a.proProposals(CLIENT_ID),
        method: 'GET',
        path: `/pro/clients/${CLIENT_ID}/proposals`,
        res: { proposals: [proposal], pendingMax: 5 },
      },
      {
        run: (a: Api) => a.sendProposal(CLIENT_ID, request),
        method: 'POST',
        path: `/pro/clients/${CLIENT_ID}/proposals`,
        body: request,
        res: { proposal },
      },
      {
        run: (a: Api) => a.withdrawProposal(ID),
        method: 'DELETE',
        path: `/pro/proposals/${ID}`,
        res: { proposal },
      },
      {
        run: (a: Api) => a.proposals(),
        method: 'GET',
        path: '/me/proposals',
        res: { proposals: [clientProposal] },
      },
      {
        run: (a: Api) => a.acceptProposal(ID, { replacePlanned: true }),
        method: 'POST',
        path: `/me/proposals/${ID}/accept`,
        body: { replacePlanned: true },
        res: { proposal: clientProposal },
      },
      {
        run: (a: Api) => a.rejectProposal(ID, { reason: 'No' }),
        method: 'POST',
        path: `/me/proposals/${ID}/reject`,
        body: { reason: 'No' },
        res: { proposal: clientProposal },
      },
      {
        run: (a: Api) => a.removeTargetOverride(),
        method: 'DELETE',
        path: '/me/target-override',
        res: me,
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
});

type Api = ReturnType<typeof createApiClient>;

describe('proposals cache (spec 022 part b)', () => {
  it('every write needs a connection: never paused, never retried', () => {
    const w = proWorld();
    const queryClient = new QueryClient();
    for (const options of [
      sendProposalMutationOptions(w.api(), queryClient),
      withdrawProposalMutationOptions(w.api(), queryClient),
      acceptProposalMutationOptions(w.api(), queryClient),
      rejectProposalMutationOptions(w.api(), queryClient),
      removeTargetOverrideMutationOptions(w.api(), queryClient),
    ]) {
      expect(options).toMatchObject({ networkMode: 'always', retry: false });
    }
  });

  it('keeps the professional’s list under the client’s keys (never saved on the device)', () => {
    expect(proposalKeys.sent('c1')[0]).toBe('pro-client');
  });

  it('sending fetches the list of that client again; withdrawing shows it at once', async () => {
    const { w } = await linked();
    w.as(PRO);
    const queryClient = new QueryClient();
    await queryClient.fetchQuery(proProposalsQueryOptions(w.api(), CLIENT.userId));
    const { proposal } = await run(queryClient, sendProposalMutationOptions(w.api(), queryClient), {
      clientId: CLIENT.userId,
      body: { payload: plan, note: null },
    });
    expect(queryClient.getQueryState(proposalKeys.sent(CLIENT.userId))?.isInvalidated).toBe(true);
    await queryClient.fetchQuery(proProposalsQueryOptions(w.api(), CLIENT.userId));
    await run(queryClient, withdrawProposalMutationOptions(w.api(), queryClient), {
      clientId: CLIENT.userId,
      id: proposal.id,
    });
    const cached = queryClient.getQueryData<ProProposalsResponse>(proposalKeys.sent(CLIENT.userId));
    expect(cached?.proposals.map((p) => p.status)).toEqual(['withdrawn']);
  });

  it('accepting a plan shows it decided and fetches the plan again (AC15)', async () => {
    const { w } = await linked();
    const proposal = await sent(w);
    const queryClient = new QueryClient();
    await queryClient.fetchQuery(proposalsQueryOptions(w.api()));
    queryClient.setQueryData(planKeys.plan, { mealItems: [], workouts: [] });
    await run(queryClient, acceptProposalMutationOptions(w.api(), queryClient), {
      id: proposal.id,
      kind: 'plan',
    });
    const cached = queryClient.getQueryData<ClientProposalsResponse>(proposalKeys.mine);
    expect(cached?.proposals.map((p) => p.status)).toEqual(['accepted']);
    expect(pendingProposals(cached)).toEqual([]);
    expect(queryClient.getQueryState(planKeys.plan)?.isInvalidated).toBe(true);
  });

  it('accepting targets fetches /me and the review again; removing them writes /me (AC17)', async () => {
    const { w } = await linked();
    const { profile } = await w.api().me();
    const l = targetLimits(profile!, TODAY, [])!;
    const kcal = Math.round((l.kcalMin + l.kcalMax) / 20) * 10;
    const proteinG = Math.ceil(1.6 * l.referenceWeightKg);
    const fatG = Math.ceil((kcal * 0.3) / 9);
    const carbsG = Math.round((kcal - 4 * proteinG - 9 * fatG) / 4);
    const proposal = await sent(w, { kind: 'targets', targets: { kcal, proteinG, fatG, carbsG } });
    const queryClient = new QueryClient();
    queryClient.setQueryData(meKey, await w.api().me());
    queryClient.setQueryData(reviewKey, { stale: true });
    await run(queryClient, acceptProposalMutationOptions(w.api(), queryClient), {
      id: proposal.id,
      kind: 'targets',
    });
    expect(queryClient.getQueryState(meKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(reviewKey)?.isInvalidated).toBe(true);
    await run(queryClient, removeTargetOverrideMutationOptions(w.api(), queryClient), undefined);
    expect(queryClient.getQueryData<MeResponse>(meKey)?.targetOverride).toBeNull();
  });

  it('a refused decision fetches the list again; a rejection shows at once (AC18)', async () => {
    const { w } = await linked();
    const first = await sent(w);
    const queryClient = new QueryClient();
    await queryClient.fetchQuery(proposalsQueryOptions(w.api()));
    await run(queryClient, rejectProposalMutationOptions(w.api(), queryClient), {
      id: first.id,
      reason: 'No me va bien',
    });
    const cached = queryClient.getQueryData<ClientProposalsResponse>(proposalKeys.mine);
    expect(cached?.proposals[0]).toMatchObject({ status: 'rejected', reason: 'No me va bien' });
    const error = await run(queryClient, acceptProposalMutationOptions(w.api(), queryClient), {
      id: first.id,
      kind: 'plan',
    }).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'proposal_decided' });
    expect(queryClient.getQueryState(proposalKeys.mine)?.isInvalidated).toBe(true);
  });

  it('a link change fetches the proposals again: some may be withdrawn (D39)', async () => {
    const { w, linkId } = await linked();
    const queryClient = new QueryClient();
    await queryClient.fetchQuery(proposalsQueryOptions(w.api()));
    await run(queryClient, changeProLinkScopesMutationOptions(w.api(), queryClient), {
      id: linkId,
      scopes: ['nutrition'],
    });
    expect(queryClient.getQueryState(proposalKeys.mine)?.isInvalidated).toBe(true);
  });
});
