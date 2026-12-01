import { describe, expect, it } from 'vitest';
import { legalUrl } from './legal';

describe('legalUrl (spec 018 AC17)', () => {
  it('builds the page of the locale under the base URL', () => {
    expect(legalUrl('https://example.com/legal', 'privacy', 'es')).toBe(
      'https://example.com/legal/es/privacy',
    );
    expect(legalUrl('https://example.com/legal/', 'terms', 'en')).toBe(
      'https://example.com/legal/en/terms',
    );
    expect(legalUrl(' https://example.com ', 'terms', 'es')).toBe('https://example.com/es/terms');
  });

  it('gives no link without a valid base URL', () => {
    expect(legalUrl(undefined, 'privacy', 'es')).toBeNull();
    expect(legalUrl('', 'privacy', 'es')).toBeNull();
    expect(legalUrl('example.com/legal', 'privacy', 'es')).toBeNull();
    expect(legalUrl('javascript:alert(1)', 'privacy', 'es')).toBeNull();
  });
});
