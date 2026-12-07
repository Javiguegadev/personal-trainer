import * as Speech from 'expo-speech';
import type { Speaker } from './speakerTypes';

/**
 * `expo-speech` (in Expo Go too): the text-to-speech of iOS and Android, on the device. It reads in
 * its own audio session (`useApplicationAudioSession: false`), so the recognizer's session of the
 * command does not route it to the earpiece. On iOS it is silent in silent mode, as the system's.
 */
let current: (() => void) | null = null;

export const speaker: Speaker = {
  speak: (text, language, onEnd) => {
    current = null;
    void Speech.stop();
    const ended = () => {
      if (current !== ended) return;
      current = null;
      onEnd();
    };
    current = ended;
    Speech.speak(text, {
      ...(language ? { language } : {}),
      useApplicationAudioSession: false,
      onDone: ended,
      onError: ended,
    });
  },
  stop: () => {
    current = null;
    void Speech.stop();
  },
};
