import * as Sentry from '@sentry/node';
import { scrubEvent } from '@pt/core';

/** Where an unexpected exception happened (spec 018 AC13): never the request's data. */
export interface ExceptionContext {
  /** The route pattern (`/me/weights/:id`), never the path with its ids. */
  route: string;
  method: string;
  requestId: string;
  /** The account id (UUID), the only user data a report carries (AC12). */
  userId: string | null;
}

/** Error reporting (Sentry in production; nothing without a DSN). */
export interface Monitor {
  exception(error: unknown, context: ExceptionContext): void;
  /** A warning grouped by its fingerprint: one issue per fingerprint (AC15). */
  warning(message: string, fingerprint: string[]): void;
  /** Waits (at most 2 s) until the queued reports are sent: a serverless instance may stop after. */
  flush(): Promise<void>;
}

/** Dev, tests and E2E: nothing is sent. */
export const silentMonitor: Monitor = {
  exception: () => undefined,
  warning: () => undefined,
  flush: async () => undefined,
};

/**
 * Errors only (no tracing, no profiling) and no collected request data: Sentry v11 collects user info,
 * headers, cookies, bodies and AI inputs by default, so every category is turned off here, and
 * `scrubEvent` (`@pt/core`) is the last step before anything leaves (AC12).
 */
export function sentryOptions(options: {
  dsn: string;
  release: string;
  environment: string;
}): Sentry.NodeOptions {
  return {
    dsn: options.dsn,
    release: options.release,
    environment: options.environment,
    // No request data, console or HTTP breadcrumbs, local variables or tracing integrations.
    integrations: [
      Sentry.dedupeIntegration(),
      Sentry.linkedErrorsIntegration(),
      Sentry.functionToStringIntegration(),
      Sentry.onUncaughtExceptionIntegration(),
      Sentry.onUnhandledRejectionIntegration(),
      Sentry.nodeContextIntegration(),
      Sentry.contextLinesIntegration(),
    ],
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    beforeSend: (event) => scrubEvent(event),
    beforeSendTransaction: () => null,
  };
}

export function createSentryMonitor(options: {
  dsn: string;
  release: string;
  environment: string;
}): Monitor {
  Sentry.initWithoutDefaultIntegrations(sentryOptions(options));
  return {
    exception(error, context) {
      Sentry.withScope((scope) => {
        scope.setTags({
          route: context.route,
          method: context.method,
          request_id: context.requestId,
        });
        if (context.userId) scope.setUser({ id: context.userId });
        Sentry.captureException(error);
      });
    },
    warning(message, fingerprint) {
      Sentry.withScope((scope) => {
        scope.setLevel('warning');
        scope.setFingerprint(fingerprint);
        Sentry.captureMessage(message);
      });
    },
    async flush() {
      await Sentry.flush(2000);
    },
  };
}
