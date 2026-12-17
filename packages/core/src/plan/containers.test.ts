import type { PlanContainer } from '@pt/contracts';
import { describe, expect, it } from 'vitest';
import { planChangeBatches, planMealRequest, stampChanges } from './changes';
import {
  handMade,
  menuContainer,
  pendingContainerItems,
  plannedOriginOf,
  removeContainerChanges,
  resolvePlannedOrigin,
} from './containers';
import { plannedItemToUpsert } from './items';
import { LATER, RECORDED, loggedItem, plannedItem, uuid } from './test-fixtures';

const MENU_ID = uuid(50);
const menu: PlanContainer = {
  id: MENU_ID,
  kind: 'meal',
  origin: 'menu',
  aiJobId: null,
  fromDate: '2026-11-26',
  toDate: '2026-11-28',
  recordedAt: RECORDED,
};

const ofMenu = (n: number, localDate: string) =>
  plannedItem({ id: uuid(n), localDate, containerId: MENU_ID, origin: 'menu' });

describe('the menu container (spec 028 AC14)', () => {
  it('covers the first to the last day of the menu, in any order', () => {
    expect(menuContainer(MENU_ID, ['2026-11-28', '2026-11-26', '2026-11-27'], RECORDED)).toEqual(
      menu,
    );
  });

  it('sends the container with the first batch, before the rows that point at it', () => {
    const items = [ofMenu(1, '2026-11-26'), ofMenu(2, '2026-11-28')];
    const batches = planChangeBatches({
      mealItems: { upserts: items, deletes: [], containers: [menu] },
      workouts: { upserts: [], deletes: [] },
    });
    expect(batches.mealItems).toHaveLength(1);
    const request = planMealRequest(batches.mealItems[0]!, 'es');
    expect(request.containers).toEqual([menu]);
    expect(request.upserts?.map((u) => u.containerId)).toEqual([MENU_ID, MENU_ID]);
  });

  it('stamps the containers of an undo too', () => {
    const stamped = stampChanges(
      {
        mealItems: { upserts: [], deletes: [], containers: [menu], containerDeletes: [] },
        workouts: { upserts: [], deletes: [] },
      },
      LATER,
    );
    expect(stamped.mealItems.containers?.[0]?.recordedAt).toBe(LATER);
  });

  it('keeps the container of a row in its upsert, and a hand-made row has none', () => {
    expect(plannedItemToUpsert(ofMenu(1, '2026-11-26')).containerId).toBe(MENU_ID);
    expect(plannedItemToUpsert(plannedItem()).containerId).toBeUndefined();
  });
});

describe('the origin of a planned row (spec 028 AC15, AC17)', () => {
  it('reads an older cached row as hand-made, or a proposal as professional', () => {
    expect(plannedOriginOf(plannedItem())).toBe('manual');
    expect(plannedOriginOf(plannedItem({ proposalId: uuid(9) }))).toBe('professional');
    expect(plannedOriginOf(ofMenu(1, '2026-11-26'))).toBe('menu');
  });

  it('makes a copy hand-made: no container, no proposal', () => {
    expect(handMade(ofMenu(1, '2026-11-26'))).toMatchObject({
      containerId: null,
      origin: 'manual',
      proposalId: null,
    });
  });

  it('gives a new row the origin of its container, else manual', () => {
    const containers = new Map([[MENU_ID, 'menu' as const]]);
    const origin = (id: string) => containers.get(id) ?? null;
    expect(
      resolvePlannedOrigin({ stored: null, containerId: MENU_ID, containerOrigin: origin }),
    ).toEqual({ containerId: MENU_ID, origin: 'menu' });
    expect(
      resolvePlannedOrigin({ stored: null, containerId: null, containerOrigin: origin }),
    ).toEqual({
      containerId: null,
      origin: 'manual',
    });
    expect(
      resolvePlannedOrigin({ stored: null, containerId: undefined, containerOrigin: origin }),
    ).toEqual({ containerId: null, origin: 'manual' });
  });

  it("refuses a container that is not the user's", () => {
    expect(
      resolvePlannedOrigin({ stored: null, containerId: uuid(77), containerOrigin: () => null }),
    ).toBe('unknown_container');
  });

  it('keeps the stored container and origin of an edited row, whatever the app sends', () => {
    const stored = { containerId: MENU_ID, origin: 'menu' as const };
    expect(
      resolvePlannedOrigin({ stored, containerId: null, containerOrigin: () => null }),
    ).toEqual(stored);
    const professional = { containerId: null, origin: 'professional' as const };
    expect(
      resolvePlannedOrigin({
        stored: professional,
        containerId: MENU_ID,
        containerOrigin: () => 'menu',
      }),
    ).toEqual(professional);
  });
});

describe('"Quitar este menú" (spec 028 AC16)', () => {
  const logged = ofMenu(2, '2026-11-26');
  const plan = {
    mealItems: [
      ofMenu(1, '2026-11-26'),
      logged,
      ofMenu(3, '2026-11-28'),
      // Added by hand on a day of the menu: it stays.
      plannedItem({ id: uuid(4), localDate: '2026-11-27' }),
      // Of another menu.
      plannedItem({ id: uuid(5), localDate: '2026-11-27', containerId: uuid(51), origin: 'menu' }),
    ],
  };
  const logs = [loggedItem({ plannedItemId: logged.id })];

  it('lists the pending items of the menu only', () => {
    expect(pendingContainerItems(menu, plan.mealItems, logs).map((i) => i.id)).toEqual([
      uuid(1),
      uuid(3),
    ]);
  });

  it('deletes exactly those and marks the menu removed; the undo brings them back', () => {
    const { changes, undo, count } = removeContainerChanges(menu, plan.mealItems, logs, LATER);
    expect(count).toBe(2);
    expect(changes.mealItems.deletes).toEqual([
      { id: uuid(1), recordedAt: LATER },
      { id: uuid(3), recordedAt: LATER },
    ]);
    expect(changes.mealItems.containerDeletes).toEqual([{ id: MENU_ID, recordedAt: LATER }]);
    expect(changes.mealItems.upserts).toEqual([]);
    expect(undo.mealItems.upserts.map((i) => i.id)).toEqual([uuid(1), uuid(3)]);
    expect(undo.mealItems.containers).toEqual([menu]);
    expect(undo.mealItems.deletes).toEqual([]);
  });

  it('has nothing to remove once every item is logged', () => {
    const all = [ofMenu(1, '2026-11-26')];
    const done = [loggedItem({ plannedItemId: uuid(1) })];
    expect(removeContainerChanges(menu, all, done, LATER).count).toBe(0);
  });
});
