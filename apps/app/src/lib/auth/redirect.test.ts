import { describe, expect, it } from 'vitest';
import { authRedirectUrl } from './redirect';

describe('authRedirectUrl', () => {
  it('turns the IP host of Expo Go into a nip.io name on iOS (Supabase refuses IP hosts)', () => {
    expect(authRedirectUrl('exp://192.168.0.61:8081/--/', 'ios')).toBe(
      'exp://192.168.0.61.nip.io:8081/--/',
    );
    expect(authRedirectUrl('exp://10.0.0.5/--/', 'ios')).toBe('exp://10.0.0.5.nip.io/--/');
  });

  it('leaves names, builds and Android as they are', () => {
    for (const url of [
      'exp://192.168.0.65.nip.io:8081/--/',
      'personaltrainer://',
      'exp://u.expo.dev/abc/--/',
    ]) {
      expect(authRedirectUrl(url, 'ios')).toBe(url);
    }
    expect(authRedirectUrl('exp://192.168.0.61:8081/--/', 'android')).toBe(
      'exp://192.168.0.61:8081/--/',
    );
  });
});
