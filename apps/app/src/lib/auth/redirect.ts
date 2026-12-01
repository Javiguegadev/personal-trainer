/**
 * The URL Supabase sends the browser back to after Google. Supabase refuses a redirect URL whose host
 * is an IP, and Expo Go serves the app from one (`exp://192.168.0.61:8081/--/`). A `nip.io` name holds
 * the same IP, and on iOS the auth session catches the redirect by its scheme (`exp`) before loading it,
 * so the name never needs to resolve on the phone. On Android the browser hands the URL to Expo Go,
 * which might open it as another project: there, set `REACT_NATIVE_PACKAGER_HOSTNAME=<ip>.nip.io`.
 */
export function authRedirectUrl(url: string, platform: string): string {
  if (platform !== 'ios') return url;
  return url.replace(/^(exp:\/\/)(\d{1,3}(?:\.\d{1,3}){3})(?=[:/]|$)/, '$1$2.nip.io');
}
