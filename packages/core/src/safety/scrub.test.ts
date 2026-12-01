import { describe, expect, it } from 'vitest';
import { redactText, redactUrl, scrubEvent, type ErrorReport } from './scrub';

const USER_ID = '6f1c2b1e-4f7a-4d2b-9a55-0f3f6a0c1d2e';

describe('error reports carry no personal or health data (spec 018 AC12)', () => {
  it('keeps the path of a URL with its ids, dates and codes replaced, never the query', () => {
    expect(redactUrl(`https://api.example.com/me/weights/2026-11-30?note=hola#x`)).toBe(
      'https://api.example.com/me/weights/:id',
    );
    expect(redactUrl(`/me/food-log/items/${USER_ID}`)).toBe('/me/food-log/items/:id');
    expect(redactUrl('/foods/barcode/8410000810004')).toBe('/foods/barcode/:id');
    expect(redactUrl('/plan/day/2026-12-01/meals')).toBe('/plan/day/:id/meals');
    expect(redactUrl('/me')).toBe('/me');
    expect(redactUrl('not a url ?with=query')).toBe('not a url ');
  });

  it('removes quoted text and emails from messages', () => {
    expect(redactText('"he comido fatal" is not valid JSON')).toBe(
      '"[redacted]" is not valid JSON',
    );
    expect(redactText("Unknown food 'tortilla de patatas'")).toBe("Unknown food '[redacted]'");
    expect(redactText('no account for ana.perez@example.com')).toBe('no account for [email]');
    expect(redactText('Request failed with status 500')).toBe('Request failed with status 500');
  });

  it('keeps only the account id of the user', () => {
    const event = scrubEvent({
      user: { id: USER_ID, email: 'ana@example.com', ip_address: '1.2.3.4', username: 'Ana' },
    });
    expect(event.user).toEqual({ id: USER_ID });
    expect(scrubEvent({ user: { email: 'ana@example.com' } }).user).toBeUndefined();
  });

  it('drops request bodies, query strings, cookies and headers', () => {
    const event = scrubEvent({
      request: {
        method: 'POST',
        url: 'https://api.example.com/me/assistant/ask?x=1',
        data: { question: 'me quiero morir' },
        query_string: 'x=1',
        cookies: { sb: 'token' },
        headers: { authorization: 'Bearer abc', 'user-agent': 'Expo' },
        env: { REMOTE_ADDR: '1.2.3.4' },
      },
    });
    expect(event.request).toEqual({
      method: 'POST',
      url: 'https://api.example.com/me/assistant/ask',
    });
  });

  it('keeps the route and status of breadcrumbs, never their messages or other data', () => {
    const event = scrubEvent({
      breadcrumbs: [
        { category: 'console', level: 'log', message: 'peso 82.4 kg', timestamp: 1 },
        {
          category: 'fetch',
          type: 'http',
          timestamp: 2,
          data: {
            method: 'PUT',
            url: `/me/weights/2026-11-30?unit=kg`,
            status_code: 200,
            body: '{"weightKg":82.4}',
          },
        },
        { category: 'ui.click', message: 'Button[label="Tortilla de patatas"]', timestamp: 3 },
        { category: 'navigation', timestamp: 4, data: { from: '/food/item/123456', to: '/' } },
      ],
    });
    expect(event.breadcrumbs).toEqual([
      { category: 'console', level: 'log', timestamp: 1 },
      {
        category: 'fetch',
        type: 'http',
        timestamp: 2,
        data: { method: 'PUT', url: '/me/weights/:id', status_code: 200 },
      },
      { category: 'ui.click', timestamp: 3 },
      { category: 'navigation', timestamp: 4, data: { from: '/food/item/:id', to: '/' } },
    ]);
  });

  it('drops extra data and unknown contexts, and redacts messages and the transaction', () => {
    const report: ErrorReport = {
      message: 'Lookup failed for "leche entera"',
      transaction: '/me/weights/2026-11-30',
      extra: { profile: { weightKg: 82 } },
      tags: { route: '/me/weights/:date', platform: 'ios', url: '/me/weights/2026-11-30?x=1' },
      contexts: {
        os: { name: 'iOS' },
        app: { app_version: '0.1.0' },
        profile: { safetyFlags: ['ed_soft_stop'] },
      },
      exception: {
        values: [
          {
            type: 'SyntaxError',
            value: '"me encuentro fatal" is not valid JSON',
            stacktrace: { frames: [{ filename: 'app:///index.js', lineno: 1 }] },
          },
        ],
      },
    };
    const event = scrubEvent(report);
    expect(event.message).toBe('Lookup failed for "[redacted]"');
    expect(event.transaction).toBe('/me/weights/:id');
    expect(event.extra).toBeUndefined();
    expect(event.tags).toEqual({
      route: '/me/weights/:date',
      platform: 'ios',
      url: '/me/weights/:id',
    });
    expect(event.contexts).toEqual({ os: { name: 'iOS' }, app: { app_version: '0.1.0' } });
    expect(event.exception?.values?.[0]).toEqual({
      type: 'SyntaxError',
      value: '"[redacted]" is not valid JSON',
      stacktrace: { frames: [{ filename: 'app:///index.js', lineno: 1 }] },
    });
  });

  it('does not change the event it was given', () => {
    const report: ErrorReport = { user: { id: USER_ID, email: 'ana@example.com' } };
    scrubEvent(report);
    expect(report.user?.email).toBe('ana@example.com');
  });
});
