import { MOCK_BACKEND } from '@/lib/backend';
import { fakeHealthStore } from './fakeHealthStore';
import type { HealthStore } from './types';

/**
 * The web reads no health store (spec 027 AC1, ADR 007): "Salud conectada" says it is available in
 * the installed app. Only the mock build's E2E fake connects (AC19).
 */
const store: HealthStore | null = MOCK_BACKEND ? fakeHealthStore() : null;

export function loadHealthStore(): Promise<HealthStore | null> {
  return Promise.resolve(store);
}
