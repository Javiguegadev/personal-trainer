import type { Locale } from '@pt/contracts';
import type { VoiceAvailability } from '@pt/core';

/** What went wrong while listening (spec 016 AC5); a refused permission is its own state (AC2). */
export type DictationError = 'no_speech' | 'mic_failed' | 'language_unavailable' | 'not_allowed';

export interface VoiceCheck {
  availability: VoiceAvailability;
  /** The locale to listen in; null when hidden. */
  locale: string | null;
}

export interface RecognizerListeners {
  /** The words of the current segment so far (`isFinal`: the segment is closed). */
  onWords: (transcript: string, isFinal: boolean) => void;
  /** The input level, from 0 (silence) to 1. */
  onLevel: (level: number) => void;
  onError: (error: DictationError) => void;
  /** Listening ended, after a stop, an abort, an error or by itself. */
  onEnd: () => void;
}

/**
 * The platform's speech recognizer (spec 016): the module on iOS and Android, nothing on the web
 * (or the fake of AC10 in the mock build). Recognition only starts where `check` says `available`.
 */
export interface Recognizer {
  check: (appLocale: Locale) => Promise<VoiceCheck>;
  /** Asks for the microphone (and, on iOS, speech recognition) when needed. */
  requestPermission: () => Promise<boolean>;
  /** Android: starts the system download of the language's on-device model (AC7). */
  download: (locale: string) => Promise<void>;
  /**
   * Starts listening with the result of `check` (it refuses anything but `available`); returns a
   * function that removes the listeners.
   */
  start: (voice: VoiceCheck, listeners: RecognizerListeners) => () => void;
  /** Stops and waits for the last words. */
  stop: () => void;
  /** Stops at once, without the last words. */
  abort: () => void;
}
