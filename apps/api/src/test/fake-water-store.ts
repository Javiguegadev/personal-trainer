import {
  WATER_LIMITS,
  type MealItem,
  type WaterDay,
  type WaterEntry,
  type WaterFoodDrink,
} from '@pt/contracts';
import { foodLogDrinks } from '@pt/core';
import type { Store } from '../deps';

/** What the water data needs from the rest of the fake store. */
export interface FakeWaterHost {
  hasProfile(userId: string): boolean;
  /** The user's live meal items. */
  liveMealItems(userId: string): MealItem[];
  /** An alcoholic food, or a recipe with an alcoholic ingredient (D7). */
  isAlcoholic(foodId: string | null): boolean;
}

type StoredEntry = WaterEntry & { userId: string; deletedAt: string | null };

/** The water counter in memory (spec 023), with the database's rules. */
export class FakeWaterStore implements Pick<
  Store,
  | 'listWaterEntries'
  | 'upsertWaterEntry'
  | 'deleteWaterEntry'
  | 'listWaterFoodDrinks'
  | 'listWaterDays'
  | 'setWaterHotDay'
  | 'getWaterTarget'
  | 'setWaterTarget'
> {
  entries: StoredEntry[] = [];
  days = new Map<string, WaterDay[]>();
  targets = new Map<string, number | null>();

  constructor(private readonly host: FakeWaterHost) {}

  private live(userId: string, id: string): WaterEntry | null {
    const row = this.entries.find((e) => e.id === id && e.userId === userId);
    if (!row || row.deletedAt !== null) return null;
    return {
      id: row.id,
      localDate: row.localDate,
      ml: row.ml,
      drankAt: row.drankAt,
      recordedAt: row.recordedAt,
    };
  }

  async listWaterEntries(userId: string, from: string, to: string) {
    return this.entries
      .filter(
        (e) =>
          e.userId === userId && e.deletedAt === null && e.localDate >= from && e.localDate <= to,
      )
      .sort((a, b) => a.drankAt.localeCompare(b.drankAt))
      .map((e) => this.live(userId, e.id)!);
  }

  async upsertWaterEntry(userId: string, entry: WaterEntry, at: Date) {
    const stored = this.entries.find((e) => e.id === entry.id);
    if (!stored) {
      this.entries.push({ ...entry, userId, deletedAt: null });
    } else if (stored.userId === userId && stored.recordedAt <= entry.recordedAt) {
      Object.assign(stored, entry, { deletedAt: null });
    }
    const purgeBefore = new Date(at.getTime() - WATER_LIMITS.tombstoneDays * 86_400_000);
    this.entries = this.entries.filter(
      (e) => e.userId !== userId || e.deletedAt === null || new Date(e.deletedAt) >= purgeBefore,
    );
    return this.live(userId, entry.id);
  }

  async deleteWaterEntry(userId: string, id: string, recordedAt: string) {
    const stored = this.entries.find((e) => e.id === id && e.userId === userId);
    if (stored && stored.recordedAt <= recordedAt) {
      stored.recordedAt = recordedAt;
      stored.deletedAt ??= recordedAt;
    }
    return this.live(userId, id);
  }

  async listWaterFoodDrinks(
    userId: string,
    from: string,
    to: string,
  ): Promise<(WaterFoodDrink & { localDate: string })[]> {
    const items = this.host
      .liveMealItems(userId)
      .filter((i) => i.localDate >= from && i.localDate <= to);
    const dayOf = new Map(items.map((i) => [i.id, i.localDate]));
    const byFood = new Map(items.map((i) => [i.id, i.foodId]));
    return foodLogDrinks(items, (i) => this.host.isAlcoholic(byFood.get(i.id) ?? null)).map(
      (drink) => ({ ...drink, localDate: dayOf.get(drink.mealItemId)! }),
    );
  }

  async listWaterDays(userId: string, from: string, to: string) {
    return (this.days.get(userId) ?? [])
      .filter((d) => d.localDate >= from && d.localDate <= to)
      .sort((a, b) => a.localDate.localeCompare(b.localDate));
  }

  async setWaterHotDay(userId: string, day: WaterDay) {
    const days = this.days.get(userId) ?? [];
    const stored = days.find((d) => d.localDate === day.localDate);
    if (!stored) days.push({ ...day });
    else if (stored.recordedAt <= day.recordedAt) Object.assign(stored, day);
    this.days.set(userId, days);
    return days.find((d) => d.localDate === day.localDate)!.hotDay;
  }

  async getWaterTarget(userId: string) {
    return this.targets.get(userId) ?? null;
  }

  async setWaterTarget(userId: string, ml: number | null) {
    if (!this.host.hasProfile(userId)) return false;
    this.targets.set(userId, ml);
    return true;
  }

  export(userId: string) {
    return {
      waterEntries: this.entries
        .filter((e) => e.userId === userId)
        .sort(
          (a, b) => a.localDate.localeCompare(b.localDate) || a.drankAt.localeCompare(b.drankAt),
        )
        .map(({ userId: _u, ...e }) => e),
      waterDays: [...(this.days.get(userId) ?? [])].sort((a, b) =>
        a.localDate.localeCompare(b.localDate),
      ),
      waterTargetMl: this.targets.get(userId) ?? null,
    };
  }

  deleteUser(userId: string) {
    this.entries = this.entries.filter((e) => e.userId !== userId);
    this.days.delete(userId);
    this.targets.delete(userId);
  }
}
