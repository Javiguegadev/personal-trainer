import { describe, expect, it } from 'vitest';
import { aiBudget, budgetAlerts } from './budget';

describe('global daily AI budget (spec 018 AC14, AC15)', () => {
  it('allows a call while the day spent less than the budget', () => {
    expect(aiBudget(0, 2)).toEqual({ allowed: true });
    expect(aiBudget(1.999, 2)).toEqual({ allowed: true });
  });

  it('refuses a call once the day reached the budget', () => {
    expect(aiBudget(2, 2)).toEqual({ allowed: false });
    expect(aiBudget(2.5, 2)).toEqual({ allowed: false });
  });

  it('has no global budget without one (dev)', () => {
    expect(aiBudget(1000, null)).toEqual({ allowed: true });
  });

  it('names the thresholds a call crossed, once each', () => {
    // 80 % of 2 USD is 1.6 USD.
    expect(budgetAlerts(1.5, 1.59, 2)).toEqual([]);
    expect(budgetAlerts(1.5, 1.6, 2)).toEqual([80]);
    expect(budgetAlerts(1.6, 1.7, 2)).toEqual([]);
    expect(budgetAlerts(1.9, 2.05, 2)).toEqual([100]);
    expect(budgetAlerts(1.5, 2, 2)).toEqual([80, 100]);
    expect(budgetAlerts(2.1, 2.2, 2)).toEqual([]);
  });

  it('raises no alert without a budget or for a call that cost nothing', () => {
    expect(budgetAlerts(1, 5, null)).toEqual([]);
    expect(budgetAlerts(1.7, 1.7, 2)).toEqual([]);
  });
});

describe('the premium share of the budget (spec 028 AC13)', () => {
  it('stops premium calls at 75 % of the day while standard ones go on', () => {
    expect(aiBudget(1.49, 2, 'premium')).toEqual({ allowed: true });
    expect(aiBudget(1.5, 2, 'premium')).toEqual({ allowed: false });
    expect(aiBudget(1.5, 2, 'standard')).toEqual({ allowed: true });
    expect(aiBudget(1.5, 2)).toEqual({ allowed: true });
    expect(aiBudget(1000, null, 'premium')).toEqual({ allowed: true });
  });

  it('warns once when the day crosses 75 % (premium AI paused)', () => {
    expect(budgetAlerts(1.4, 1.5, 2)).toEqual([75]);
    expect(budgetAlerts(1.5, 1.55, 2)).toEqual([]);
    expect(budgetAlerts(1.4, 2, 2)).toEqual([75, 80, 100]);
  });
});
