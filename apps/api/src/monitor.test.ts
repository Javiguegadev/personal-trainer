import type { ErrorEvent, EventHint } from '@sentry/node';
import { describe, expect, it } from 'vitest';
import { sentryOptions } from './monitor';

const options = sentryOptions({
  dsn: 'https://key@o1.ingest.de.sentry.io/1',
  release: 'api@1.0.0',
  environment: 'production',
});

describe('Sentry options of the API (spec 018 AC12)', () => {
  it('collects no request, user or AI data and sends no transactions', () => {
    expect(options.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      stackFrameVariables: false,
    });
    expect(options.tracesSampleRate).toBeUndefined();
    expect(options.beforeSendTransaction?.({} as never, {} as EventHint)).toBeNull();
    const names = (Array.isArray(options.integrations) ? options.integrations : []).map(
      (i) => i.name,
    );
    expect(names).not.toContain('RequestData');
    expect(names).not.toContain('Console');
    expect(names).not.toContain('Http');
    expect(names).not.toContain('LocalVariables');
  });

  it('sends every event through scrubEvent', async () => {
    const event: ErrorEvent = {
      type: undefined,
      message: 'Failed for "ana@example.com" typing "dos huevos"',
      user: { id: 'u-1', email: 'ana@example.com', ip_address: '1.2.3.4' },
      request: {
        url: 'https://api.example.com/me/weights/2026-11-30?today=2026-11-30',
        data: '{"weightKg":70}',
        headers: { authorization: 'Bearer x' },
      },
      extra: { body: { weightKg: 70 } },
    };
    const sent = (await options.beforeSend?.(event, {} as EventHint)) as ErrorEvent;
    const text = JSON.stringify(sent);
    for (const leak of [
      'ana@example.com',
      'dos huevos',
      'weightKg',
      '1.2.3.4',
      'Bearer',
      'today=',
    ]) {
      expect(text).not.toContain(leak);
    }
    expect(sent.user).toEqual({ id: 'u-1' });
    expect(sent.request?.url).toBe('https://api.example.com/me/weights/:id');
  });
});
