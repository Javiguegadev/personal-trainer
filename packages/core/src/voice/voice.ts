import type { Locale } from '@pt/contracts';

/**
 * Voice dictation on the device (spec 016): when the microphone shows, which language it listens in,
 * how the words join the field and when listening stops. The app reads the platform; these rules
 * decide, so iOS, Android and the tests agree.
 */
export const VOICE_LIMITS = {
  /** One take never lasts longer (AC3). */
  maxTakeMs: 60_000,
  /** Listening stops this long after the last new words (AC3). */
  silenceMs: 3_000,
  /** With no word at all, a longer wait before "No te he oído" (AC5). */
  noSpeechMs: 6_000,
} as const;

export type VoicePlatform = 'ios' | 'android' | 'web';

export interface VoiceSupport {
  platform: VoicePlatform;
  /** The native speech module is in this build (it is not in Expo Go). */
  moduleLoaded: boolean;
  /** Android's API level; null elsewhere. */
  androidApiLevel: number | null;
  /**
   * The platform recognizes on the device: on iOS the recognizer of the device's own language, on
   * Android the on-device recognizer.
   */
  onDeviceSupported: boolean;
  /** The locale `recognitionLocale` chose, or null when none fits. */
  locale: string | null;
  /** Android: the locales whose on-device model is installed. */
  installedLocales: readonly string[];
}

/** `needs_download`: Android can recognize on the device once the language is downloaded (AC7). */
export type VoiceAvailability = 'hidden' | 'needs_download' | 'available';

/** Android's on-device recognizer (`createOnDeviceSpeechRecognizer`, model downloads) is 13 (API 33). */
const ANDROID_MIN_API = 33;

const DEFAULT_LOCALE: Record<Locale, string> = { es: 'es-ES', en: 'en-US' };

/** A BCP-47 tag as the comparisons read it: `-` as the separator, any case. */
const tagKey = (tag: string) => tag.replace(/_/g, '-').toLowerCase();
const languageOf = (tag: string) => tagKey(tag).split('-')[0] ?? '';
const sameTag = (a: string, b: string) => tagKey(a) === tagKey(b);
/** `es_mx` → `es-MX`. */
function normalizeTag(tag: string): string {
  const [language = '', ...rest] = tag.replace(/_/g, '-').split('-');
  return [language.toLowerCase(), ...rest.map((part, i) => (i === 0 ? part.toUpperCase() : part))]
    .filter(Boolean)
    .join('-');
}

/**
 * Whether the microphone shows (AC1, AC7, AC8). It never shows when recognition would leave the device:
 * the module's own option falls back to the network recognizer where on-device recognition is missing,
 * so the app must not start there at all.
 */
export function voiceAvailability(support: VoiceSupport): VoiceAvailability {
  const { platform, moduleLoaded, onDeviceSupported, locale } = support;
  if (platform === 'web' || !moduleLoaded || !onDeviceSupported || locale === null) return 'hidden';
  if (platform === 'ios') return 'available';
  if (support.androidApiLevel === null || support.androidApiLevel < ANDROID_MIN_API)
    return 'hidden';
  return support.installedLocales.some((installed) => sameTag(installed, locale))
    ? 'available'
    : 'needs_download';
}

export interface LocaleInput {
  appLocale: Locale;
  /** The device's preferred locales, in order (BCP-47; `_` is accepted). */
  deviceLocales: readonly string[];
  /** The locales the recognizer supports; empty when the platform does not say. */
  supportedLocales: readonly string[];
  /** Android: the locales whose on-device model is installed. */
  installedLocales: readonly string[];
  /**
   * iOS: on-device support can be checked only for the recognizer of the device's own language, so
   * recognition must use that locale.
   */
  requireDeviceLanguage: boolean;
}

/** The locale to listen in, in the app's language, or null when none can be used. */
export function recognitionLocale(input: LocaleInput): string | null {
  const { appLocale, deviceLocales, supportedLocales, installedLocales } = input;
  const supported = (tag: string) =>
    supportedLocales.length === 0 || supportedLocales.some((s) => sameTag(s, tag));
  const ofLanguage = (tags: readonly string[]) =>
    tags.filter((tag) => languageOf(tag) === appLocale).map(normalizeTag);

  if (input.requireDeviceLanguage) {
    const device = deviceLocales[0];
    if (device === undefined || languageOf(device) !== appLocale) return null;
    return supported(device) ? normalizeTag(device) : null;
  }

  const candidates = [...ofLanguage(deviceLocales), DEFAULT_LOCALE[appLocale]];
  const installed = ofLanguage(installedLocales);
  // An installed model is supported, whatever the list says.
  const usable = (tag: string) => installed.some((i) => sameTag(i, tag)) || supported(tag);
  // An installed model of the language beats the device's region: it works without a download.
  const preferred =
    candidates.find((tag) => installed.some((i) => sameTag(i, tag))) ?? installed[0];
  return (
    [preferred, ...candidates].find((tag): tag is string => tag !== undefined && usable(tag)) ??
    null
  );
}

/**
 * The field's text while and after dictating (AC4): what was typed stays as it is, the transcript goes
 * after it with one space, and the field's limit is never passed (cut at the last whole word that fits,
 * never inside the typed text).
 */
export function appendTranscript(
  base: string,
  transcript: string,
  max: number,
): { text: string; truncated: boolean } {
  const heard = transcript.trim().replace(/\s+/g, ' ');
  if (heard === '') return { text: base, truncated: false };
  const kept = base.trimEnd();
  if (kept.length >= max) return { text: kept.slice(0, max), truncated: true };
  const joined = kept === '' ? heard : `${kept} ${heard}`;
  if (joined.length <= max) return { text: joined, truncated: false };
  const cut = joined.slice(0, max);
  const boundary = joined[max] === ' ' ? max : cut.lastIndexOf(' ');
  const end = boundary > kept.length ? boundary : kept.length === 0 ? max : kept.length;
  return { text: joined.slice(0, end).trimEnd(), truncated: true };
}

export type DictationStop = 'silence' | 'no_speech' | 'time_limit';

/** Whether listening stops by itself now (AC3, AC5); times in milliseconds. */
export function dictationShouldStop(t: {
  startedAt: number;
  /** When the last new words arrived; null before the first. */
  lastWordsAt: number | null;
  now: number;
}): DictationStop | null {
  if (t.now - t.startedAt >= VOICE_LIMITS.maxTakeMs) return 'time_limit';
  if (t.lastWordsAt === null) {
    return t.now - t.startedAt >= VOICE_LIMITS.noSpeechMs ? 'no_speech' : null;
  }
  return t.now - t.lastWordsAt >= VOICE_LIMITS.silenceMs ? 'silence' : null;
}
