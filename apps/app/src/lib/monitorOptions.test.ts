import { describe, expect, it } from 'vitest';
import type { ErrorEvent } from '@sentry/react-native';
import { keepBreadcrumb, sentryOptions } from './monitorOptions';

const DSN = 'https://key@o1.ingest.de.sentry.io/2';

describe('the app sends errors only, without personal data (spec 018 AC12)', () => {
  const options = sentryOptions(DSN, 'production');

  it('turns off tracing, profiling, replay, logs, screenshots and default personal data', () => {
    expect(options).toMatchObject({
      dsn: DSN,
      environment: 'production',
      sendDefaultPii: false,
      attachScreenshot: false,
      attachViewHierarchy: false,
      reportAccessibilityIdentifier: false,
      enableCaptureFailedRequests: false,
      enableLogs: false,
    });
    for (const key of [
      'tracesSampleRate',
      'tracesSampler',
      'profilesSampleRate',
      'replaysSessionSampleRate',
      'replaysOnErrorSampleRate',
    ]) {
      expect(options).not.toHaveProperty(key);
    }
  });

  it('scrubs every report before it leaves: only the account id stays', () => {
    const event = {
      message: 'Failed to save "Pollo con arroz" for ana@example.com',
      user: { id: '0b8e6f3a-6a51-4f0f-9a39-2f1d6a0f1c2d', email: 'ana@example.com' },
      request: { url: 'https://api.example.com/me/weights/2026-12-01?kg=80', data: '{"kg":80}' },
      extra: { body: { text: 'tengo ansiedad' } },
    } as unknown as ErrorEvent;
    const sent = options.beforeSend?.(event, {}) as ErrorEvent;
    expect(sent.user).toEqual({ id: '0b8e6f3a-6a51-4f0f-9a39-2f1d6a0f1c2d' });
    expect(JSON.stringify(sent)).not.toMatch(/ana@example\.com|Pollo|kg=80|ansiedad|"kg":80/);
  });

  it('drops console breadcrumbs and keeps the others for the scrubber', () => {
    expect(keepBreadcrumb({ category: 'console', message: 'typed: me siento mal' })).toBeNull();
    const navigation = { category: 'navigation', data: { to: '/settings/privacy' } };
    expect(keepBreadcrumb(navigation)).toBe(navigation);
    expect(options.beforeBreadcrumb?.({ category: 'console' }, undefined)).toBeNull();
  });
});
