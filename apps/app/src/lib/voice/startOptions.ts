import type { VoiceAvailability } from '@pt/core';
import type { ExpoSpeechRecognitionOptions } from 'expo-speech-recognition';

/**
 * The options of every recognition (spec 016 AC8), or null when it must not start. Recognition stays on
 * the device: it starts only where the app has confirmed on-device support (`available`), always with
 * `requiresOnDeviceRecognition`, and never with a recording or a file source, so no audio file exists.
 */
export function startOptions(
  availability: VoiceAvailability,
  locale: string | null,
): ExpoSpeechRecognitionOptions | null {
  if (availability !== 'available' || locale === null) return null;
  return {
    lang: locale,
    interimResults: true,
    // Listening ends with the user's tap, the silence or the time limit (core `dictationShouldStop`).
    continuous: true,
    requiresOnDeviceRecognition: true,
    addsPunctuation: true,
    maxAlternatives: 1,
    iosTaskHint: 'dictation',
    volumeChangeEventOptions: { enabled: true, intervalMillis: 150 },
  };
}
