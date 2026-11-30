import type { VoiceAvailability } from '@pt/core';
import type { ExpoSpeechRecognitionOptions } from 'expo-speech-recognition';
import { startOptions } from './startOptions';
import type { DictationError, Recognizer, RecognizerListeners } from './types';

/**
 * A scripted recognizer for the web mock build (spec 016 AC10): the E2E journeys set
 * `__ptVoiceFake` before the app starts (Playwright `addInitScript`) and drive `__ptVoice` from the
 * test. It exists only with the mock backend, which only exists in development builds.
 */
export interface VoiceFakeConfig {
  availability: VoiceAvailability;
  /** Whether the microphone permission is granted when asked. */
  permission: boolean;
  /** The locale the fake listens in (default `es-ES`). */
  locale?: string;
}

export interface VoiceFakeControl {
  listening: boolean;
  starts: number;
  stops: number;
  aborts: number;
  downloads: string[];
  /** The options of the last start, as the phone would get them. */
  lastOptions: ExpoSpeechRecognitionOptions | null;
  say: (transcript: string, isFinal?: boolean) => void;
  /** The voice level, from 0 to 1. */
  level: (value: number) => void;
  fail: (error: DictationError) => void;
}

interface FakeGlobals {
  __ptVoiceFake?: VoiceFakeConfig;
  __ptVoice?: VoiceFakeControl;
}

const globals = globalThis as FakeGlobals;

/** The fake when a test asked for it, otherwise null. */
export function fakeRecognizer(): Recognizer | null {
  const config = globals.__ptVoiceFake;
  if (!config) return null;
  let listeners: RecognizerListeners | null = null;
  let interim = '';

  const end = () => {
    const current = listeners;
    listeners = null;
    control.listening = false;
    current?.onEnd();
  };

  const control: VoiceFakeControl = {
    listening: false,
    starts: 0,
    stops: 0,
    aborts: 0,
    downloads: [],
    lastOptions: null,
    say: (transcript, isFinal = false) => {
      interim = isFinal ? '' : transcript;
      listeners?.onWords(transcript, isFinal);
    },
    level: (value) => listeners?.onLevel(value),
    fail: (error) => {
      listeners?.onError(error);
      end();
    },
  };
  globals.__ptVoice = control;

  return {
    check: () =>
      Promise.resolve({
        availability: config.availability,
        locale: config.availability === 'hidden' ? null : (config.locale ?? 'es-ES'),
      }),
    requestPermission: () => Promise.resolve(config.permission),
    download: (locale) => {
      control.downloads.push(locale);
      return Promise.resolve();
    },
    start: (voice, next) => {
      const options = startOptions(voice.availability, voice.locale);
      if (!options) {
        next.onError('language_unavailable');
        next.onEnd();
        return () => undefined;
      }
      control.starts += 1;
      control.lastOptions = options;
      control.listening = true;
      interim = '';
      listeners = next;
      return () => {
        if (listeners === next) listeners = null;
      };
    },
    // As the phone: a stop closes the segment with its last words, then ends.
    stop: () => {
      control.stops += 1;
      if (interim) listeners?.onWords(interim, true);
      interim = '';
      end();
    },
    abort: () => {
      control.aborts += 1;
      interim = '';
      end();
    },
  };
}
