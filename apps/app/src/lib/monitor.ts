import * as Sentry from '@sentry/react-native';
import type { ComponentType } from 'react';
import { MOCK_BACKEND } from './backend';
import { sentryOptions } from './monitorOptions';

/**
 * Error reporting (spec 018 AC12): Sentry (EU) when the build has `EXPO_PUBLIC_SENTRY_DSN` (the
 * release builds, web and native); nothing is sent without it (dev, tests, E2E) or with the mock.
 */
const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim();
const enabled = Boolean(dsn) && !MOCK_BACKEND;

if (enabled && dsn) {
  Sentry.init(
    sentryOptions(dsn, process.env.EXPO_PUBLIC_APP_ENV ?? (__DEV__ ? 'development' : 'production')),
  );
}

/** The account id (UUID) is the only user data a report carries; null after sign-out. */
export function setMonitorUser(userId: string | null): void {
  if (enabled) Sentry.setUser(userId ? { id: userId } : null);
}

/** The root component, wrapped so render errors and crashes reach Sentry (unchanged without it). */
export function withMonitor<P extends Record<string, unknown>>(
  Root: ComponentType<P>,
): ComponentType<P> {
  return enabled ? Sentry.wrap(Root) : Root;
}
