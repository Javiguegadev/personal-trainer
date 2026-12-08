import type { Speaker } from './speakerTypes';

/**
 * The phone's voice in the web mock build (spec 021 AC16, AC17): it records what would be read, and
 * the reading lasts until the E2E journey calls `__ptSpeech.finish()`, so a test can check that the
 * microphone opens only after it. It exists only with the mock backend.
 */
export interface SpeechFakeControl {
  /** Every text read, in order. */
  spoken: string[];
  /** The language of the last reading. */
  language: string | null;
  speaking: boolean;
  stops: number;
  /** Ends the current reading as the phone would. */
  finish: () => void;
}

interface FakeGlobals {
  __ptSpeech?: SpeechFakeControl;
}

export function fakeSpeaker(): Speaker {
  let onEnd: (() => void) | null = null;
  const control: SpeechFakeControl = {
    spoken: [],
    language: null,
    speaking: false,
    stops: 0,
    finish: () => {
      const end = onEnd;
      onEnd = null;
      control.speaking = false;
      end?.();
    },
  };
  (globalThis as FakeGlobals).__ptSpeech = control;
  return {
    speak: (text, language, end) => {
      control.spoken.push(text);
      control.language = language;
      control.speaking = true;
      onEnd = end;
    },
    stop: () => {
      if (control.speaking) control.stops += 1;
      control.speaking = false;
      onEnd = null;
    },
  };
}
