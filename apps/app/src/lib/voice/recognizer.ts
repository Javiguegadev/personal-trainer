import type { Locale } from '@pt/contracts';
import { recognitionLocale, voiceAvailability } from '@pt/core';
import { requireOptionalNativeModule } from 'expo';
import { getLocales } from 'expo-localization';
import type { ExpoSpeechRecognitionErrorCode } from 'expo-speech-recognition';
import type { ExpoSpeechRecognitionModuleType } from 'expo-speech-recognition/build/ExpoSpeechRecognitionModule.types';
import { Platform } from 'react-native';
import { startOptions } from './startOptions';
import type { DictationError, Recognizer, VoiceCheck } from './types';

/**
 * The phone's recognizer (spec 016), through `expo-speech-recognition`. The module is loaded only when
 * this build has it: Expo Go does not, and importing the package there would throw, so the native
 * module is read directly and the button stays hidden without it (AC1).
 */
const native =
  requireOptionalNativeModule<ExpoSpeechRecognitionModuleType>('ExpoSpeechRecognition');

const HIDDEN: VoiceCheck = { availability: 'hidden', locale: null };

/** The on-device service on Android: it lists the installed language models. */
const ANDROID_ON_DEVICE_SERVICE = 'com.google.android.as';

async function check(appLocale: Locale): Promise<VoiceCheck> {
  if (!native) return HIDDEN;
  const platform = Platform.OS === 'ios' ? 'ios' : 'android';
  let supported: string[] = [];
  let installed: string[] = [];
  try {
    const locales = await native.getSupportedLocales(
      platform === 'android' ? { androidRecognitionServicePackage: ANDROID_ON_DEVICE_SERVICE } : {},
    );
    supported = locales.locales;
    installed = locales.installedLocales;
  } catch {
    // Android cannot say which models are installed without that service: no on-device promise.
    if (platform === 'android') return HIDDEN;
  }
  let onDeviceSupported: boolean;
  try {
    onDeviceSupported = native.supportsOnDeviceRecognition() && native.isRecognitionAvailable();
  } catch {
    return HIDDEN;
  }
  const locale = recognitionLocale({
    appLocale,
    deviceLocales: getLocales().map((l) => l.languageTag),
    supportedLocales: supported,
    installedLocales: installed,
    requireDeviceLanguage: platform === 'ios',
  });
  const availability = voiceAvailability({
    platform,
    moduleLoaded: true,
    androidApiLevel: platform === 'android' ? Number(Platform.Version) : null,
    onDeviceSupported,
    locale,
    installedLocales: installed,
  });
  return { availability, locale: availability === 'hidden' ? null : locale };
}

/** The module's level goes from -2 to 10, under 0 inaudible. */
const levelOf = (value: number) => Math.min(1, Math.max(0, value / 10));

function errorOf(code: ExpoSpeechRecognitionErrorCode): DictationError | null {
  switch (code) {
    // The user's own stop, or a call: listening ends and the words stay (AC3).
    case 'aborted':
    case 'interrupted':
      return null;
    case 'no-speech':
    case 'speech-timeout':
      return 'no_speech';
    case 'not-allowed':
      return 'not_allowed';
    // "network" would mean the recognizer wanted the network: on-device is not available.
    case 'language-not-supported':
    case 'service-not-allowed':
    case 'network':
      return 'language_unavailable';
    default:
      return 'mic_failed';
  }
}

export const recognizer: Recognizer = {
  check,
  requestPermission: async () => {
    if (!native) return false;
    const response = await native.requestPermissionsAsync();
    return response.granted;
  },
  download: async (locale) => {
    if (!native) return;
    await native.androidTriggerOfflineModelDownload({ locale });
  },
  start: (voice, listeners) => {
    const options = native ? startOptions(voice.availability, voice.locale) : null;
    if (!native || !options) {
      // AC8: never a recognition without confirmed on-device support.
      listeners.onError('language_unavailable');
      listeners.onEnd();
      return () => undefined;
    }
    const subscriptions = [
      native.addListener('result', (event) => {
        listeners.onWords(event.results[0]?.transcript ?? '', event.isFinal);
      }),
      native.addListener('volumechange', (event) => listeners.onLevel(levelOf(event.value))),
      native.addListener('error', (event) => {
        const error = errorOf(event.error);
        if (error) listeners.onError(error);
      }),
      native.addListener('end', () => listeners.onEnd()),
    ];
    native.start(options);
    return () => {
      for (const subscription of subscriptions) subscription.remove();
    };
  },
  stop: () => native?.stop(),
  abort: () => native?.abort(),
};
