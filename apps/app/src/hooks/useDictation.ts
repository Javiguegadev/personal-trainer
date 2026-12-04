import { appendTranscript, dictationShouldStop, type VoiceAvailability } from '@pt/core';
import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Keyboard } from 'react-native';
import { recognizer } from '@/lib/voice/recognizer';
import type { DictationError, VoiceCheck } from '@/lib/voice/types';
import { useI18n } from './useI18n';

/** What the field says under the button (spec 016 AC2, AC4, AC5, AC7). */
export type DictationNotice =
  | Exclude<DictationError, 'not_allowed'>
  | 'denied'
  | 'download_needed'
  | 'download_started'
  | 'limit';

export interface Dictation {
  /** null while the phone is being asked. */
  availability: VoiceAvailability | null;
  listening: boolean;
  /** The voice level while listening, from 0 to 1. */
  level: number;
  notice: DictationNotice | null;
  disabled: boolean;
  toggle: () => void;
  download: () => void;
}

/** How often the silence and the time limit are checked. */
const TICK_MS = 250;
/** A stop that never ends (a stuck recognizer) is closed after this. */
const STOP_GRACE_MS = 2_000;

/** One listening, from the tap to the end. */
interface Take {
  /** The field's text when listening started: it stays as it is (AC4). */
  base: string;
  finals: string[];
  interim: string;
  startedAt: number;
  lastWordsAt: number | null;
  heard: boolean;
  /** The field's text with the words heard so far. */
  text: string;
  unsubscribe: () => void;
  timer: ReturnType<typeof setInterval>;
  stopTimer: ReturnType<typeof setTimeout> | null;
}

/** Everything heard in this take: the closed segments, then the open one. */
const heardOf = (take: { finals: readonly string[]; interim: string }) =>
  [...take.finals, take.interim].filter(Boolean).join(' ');

const haptic = () => {
  try {
    impactAsync(ImpactFeedbackStyle.Light).catch(() => undefined);
  } catch {
    // No haptics (web): the button's label says the state.
  }
};

interface Options {
  value: string;
  onChange: (text: string) => void;
  maxLength: number;
  /** The field cannot be edited (AC6): the button is disabled with it and listening stops. */
  disabled: boolean;
  /**
   * Listening ended by a tap, the silence, the time limit or an error: the field's text with the words
   * heard, or null when nothing was heard. Not called when the screen goes. The voice commands of spec
   * 021 send the text from here (AC2); the fields of spec 016 leave it for the user.
   */
  onFinish?: (text: string | null) => void;
}

/**
 * Dictation into a text field (spec 016): a tap starts listening, the words join the field as they
 * come (after what was typed), and a tap, the silence or the time limit stop it. The text stays in the
 * field for the user to review; nothing is ever sent from here (AC4).
 */
export function useDictation({
  value,
  onChange,
  maxLength,
  disabled,
  onFinish,
}: Options): Dictation {
  const { t, locale } = useI18n();
  const [voice, setVoice] = useState<VoiceCheck | null>(null);
  const [listening, setListening] = useState(false);
  const [level, setLevel] = useState(0);
  const [notice, setNotice] = useState<DictationNotice | null>(null);

  const latest = useRef({ value, onChange, maxLength, onFinish, ready: t.voice.ready });
  // Read by the recognizer's callbacks, which must see the latest values without restarting.
  useEffect(() => {
    latest.current = { value, onChange, maxLength, onFinish, ready: t.voice.ready };
  });
  const take = useRef<Take | null>(null);

  // Ask the phone on mount, and again when the app comes back (a language download may have ended).
  useEffect(() => {
    let alive = true;
    const run = () => {
      recognizer
        .check(locale)
        .then((result) => {
          if (alive) setVoice(result);
        })
        .catch(() => {
          if (alive) setVoice({ availability: 'hidden', locale: null });
        });
    };
    run();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => {
      alive = false;
      subscription.remove();
    };
  }, [locale]);

  const finish = useCallback((notify: boolean = true) => {
    const current = take.current;
    if (!current) return;
    take.current = null;
    clearInterval(current.timer);
    if (current.stopTimer) clearTimeout(current.stopTimer);
    current.unsubscribe();
    if (!notify) return;
    setListening(false);
    setLevel(0);
    haptic();
    if (current.heard) AccessibilityInfo.announceForAccessibility(latest.current.ready);
    latest.current.onFinish?.(current.heard ? current.text : null);
  }, []);

  const stop = useCallback(() => {
    const current = take.current;
    if (!current || current.stopTimer) return;
    recognizer.stop();
    // It may have ended at once (with its last words).
    if (take.current !== current) return;
    // The last words come with the end; a recognizer that never ends is closed anyway.
    current.stopTimer = setTimeout(() => {
      recognizer.abort();
      finish();
    }, STOP_GRACE_MS);
  }, [finish]);

  const abort = useCallback(
    (notify: boolean = true) => {
      if (!take.current) return;
      recognizer.abort();
      finish(notify);
    },
    [finish],
  );

  const start = useCallback(async () => {
    if (!voice || take.current) return;
    if (voice.availability === 'needs_download') {
      setNotice('download_needed');
      return;
    }
    if (voice.availability !== 'available') return;
    setNotice(null);
    const granted = await recognizer.requestPermission().catch(() => false);
    if (!granted) {
      setNotice('denied');
      return;
    }
    Keyboard.dismiss();
    haptic();
    const now = Date.now();
    const current: Take = {
      base: latest.current.value,
      finals: [],
      interim: '',
      startedAt: now,
      lastWordsAt: null,
      heard: false,
      text: latest.current.value,
      unsubscribe: () => undefined,
      timer: setInterval(() => {
        const reason = dictationShouldStop({
          startedAt: current.startedAt,
          lastWordsAt: current.lastWordsAt,
          now: Date.now(),
        });
        if (reason === 'no_speech') {
          setNotice('no_speech');
          abort();
        } else if (reason) {
          stop();
        }
      }, TICK_MS),
      stopTimer: null,
    };
    take.current = current;
    setListening(true);
    current.unsubscribe = recognizer.start(voice, {
      onWords: (transcript, isFinal) => {
        if (take.current !== current) return;
        const words = transcript.trim();
        const before = heardOf(current);
        if (isFinal) {
          if (words) current.finals.push(words);
          current.interim = '';
        } else {
          current.interim = words;
        }
        const heard = heardOf(current);
        if (heard === before || heard === '') return;
        current.lastWordsAt = Date.now();
        current.heard = true;
        const next = appendTranscript(current.base, heard, latest.current.maxLength);
        current.text = next.text;
        latest.current.onChange(next.text);
        if (next.truncated) {
          setNotice('limit');
          stop();
        }
      },
      onLevel: (value) => {
        if (take.current === current) setLevel(value);
      },
      onError: (error) => {
        if (take.current !== current) return;
        setNotice(error === 'not_allowed' ? 'denied' : error);
      },
      onEnd: () => {
        if (take.current === current) finish();
      },
    });
  }, [voice, abort, stop, finish]);

  // Listening stops with the field (AC6), when the app leaves the foreground and when the screen goes
  // (AC3); the words so far stay in the field.
  useEffect(() => {
    if (disabled) stop();
  }, [disabled, stop]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') stop();
    });
    return () => subscription.remove();
  }, [stop]);
  useEffect(() => () => abort(false), [abort]);

  const toggle = useCallback(() => {
    if (take.current) stop();
    else void start();
  }, [start, stop]);

  const download = useCallback(() => {
    if (!voice?.locale) return;
    recognizer
      .download(voice.locale)
      .then(() => setNotice('download_started'))
      .catch(() => setNotice('language_unavailable'));
  }, [voice]);

  return {
    availability: voice?.availability ?? null,
    listening,
    level,
    notice,
    disabled: disabled && !listening,
    toggle,
    download,
  };
}
