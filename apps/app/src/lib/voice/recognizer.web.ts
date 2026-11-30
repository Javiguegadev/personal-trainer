import { MOCK_BACKEND } from '@/lib/backend';
import { fakeRecognizer } from './fakeRecognizer';
import type { Recognizer } from './types';

/**
 * The web has no microphone button (spec 016): the browser's Web Speech API sends the audio to the
 * browser maker's servers (Chrome: Google), so it cannot stay on the device. The keyboard's or the
 * system's dictation remains. Only the mock build's E2E fake shows the button (AC10).
 */
const none: Recognizer = {
  check: () => Promise.resolve({ availability: 'hidden', locale: null }),
  requestPermission: () => Promise.resolve(false),
  download: () => Promise.resolve(),
  start: (_voice, listeners) => {
    listeners.onError('language_unavailable');
    listeners.onEnd();
    return () => undefined;
  },
  stop: () => undefined,
  abort: () => undefined,
};

export const recognizer: Recognizer = (MOCK_BACKEND ? fakeRecognizer() : null) ?? none;
