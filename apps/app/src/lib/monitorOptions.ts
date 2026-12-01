import { scrubEvent } from '@pt/core';
import type { Breadcrumb, ErrorEvent, ReactNativeOptions } from '@sentry/react-native';

/**
 * The app's Sentry options (spec 018 AC12): errors and crashes only, with the release, the platform and
 * the account id. No tracing, profiling, replay, logs, screenshots or view hierarchy, no default
 * personal data, and `scrubEvent` (`@pt/core`, shared with the API) is the last step before a report
 * leaves the device. The release (app version and build) and the EAS Update id come from the SDK's
 * own integrations.
 */
export function sentryOptions(dsn: string, environment: string): ReactNativeOptions {
  return {
    dsn,
    environment,
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    reportAccessibilityIdentifier: false,
    enableCaptureFailedRequests: false,
    enableLogs: false,
    enableUserInteractionTracing: false,
    // No `tracesSampleRate`, `profilesSampleRate` or replay rates: those features stay off.
    beforeSend: (event: ErrorEvent) => scrubEvent(event),
    beforeBreadcrumb: (breadcrumb: Breadcrumb) => keepBreadcrumb(breadcrumb),
  };
}

/**
 * Console lines may quote what the person typed: they never become breadcrumbs. The others (navigation,
 * requests, touches) are scrubbed with the event before it is sent.
 */
export function keepBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  return breadcrumb.category === 'console' ? null : breadcrumb;
}
