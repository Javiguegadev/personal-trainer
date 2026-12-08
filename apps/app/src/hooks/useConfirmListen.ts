import { VOICE_COMMAND_LIMITS, type Locale } from '@pt/contracts';
import {
  addRecognition,
  EMPTY_HEARD,
  heardText,
  matchConfirmWord,
  type HeardWords,
} from '@pt/core';
import { ImpactFeedbackStyle, impactAsync } from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { recognizer } from '@/lib/voice/recognizer';

export type ConfirmAnswer = 'yes' | 'no' | null;

/**
 * Words heard with no new ones for this long are the whole answer: "no" may be the start of "no sé",
 * so a match on words still coming is not acted on until they settle (or the segment closes).
 */
const SETTLE_MS = 700;

interface Listen {
  words: HeardWords;
  settle: ReturnType<typeof setTimeout> | null;
  limit: ReturnType<typeof setTimeout>;
  unsubscribe: () => void;
  onAnswer: (answer: ConfirmAnswer) => void;
}

const haptic = () => {
  try {
    impactAsync(ImpactFeedbackStyle.Light).catch(() => undefined);
  } catch {
    // No haptics (web): the sheet shows the state.
  }
};

/**
 * The single listen after a command's summary (spec 021 AC17): on the device, in the locale the
 * command was recognized in, for up to 6 seconds. A yes or a no word (`matchConfirmWord`) answers;
 * anything else, the silence, an error or the limit answer null and leave the buttons. It never starts
 * again by itself; `cancel` stops it without an answer (a tap, a change of the summary, the sheet
 * closing, the app leaving the foreground).
 */
export function useConfirmListen() {
  const [listening, setListening] = useState(false);
  const current = useRef<Listen | null>(null);

  const end = useCallback((answer: ConfirmAnswer, notify: boolean) => {
    const listen = current.current;
    if (!listen) return;
    current.current = null;
    if (listen.settle) clearTimeout(listen.settle);
    clearTimeout(listen.limit);
    listen.unsubscribe();
    recognizer.abort();
    setListening(false);
    if (notify) listen.onAnswer(answer);
  }, []);

  const cancel = useCallback(() => end(null, false), [end]);

  const listen = useCallback(
    async (voiceLocale: string, locale: Locale, onAnswer: (answer: ConfirmAnswer) => void) => {
      if (current.current) return;
      const granted = await recognizer.requestPermission().catch(() => false);
      if (!granted) return;
      const take: Listen = {
        words: EMPTY_HEARD,
        settle: null,
        limit: setTimeout(() => {
          if (current.current === take) end(null, true);
        }, VOICE_COMMAND_LIMITS.confirmListenMs),
        unsubscribe: () => undefined,
        onAnswer,
      };
      current.current = take;
      setListening(true);
      haptic();
      const decide = () => {
        if (current.current !== take) return;
        end(matchConfirmWord(heardText(take.words), locale), true);
      };
      take.unsubscribe = recognizer.start(
        { availability: 'available', locale: voiceLocale },
        {
          onWords: (transcript, isFinal) => {
            if (current.current !== take) return;
            take.words = addRecognition(take.words, transcript, isFinal);
            if (take.settle) clearTimeout(take.settle);
            take.settle = null;
            if (heardText(take.words) === '') return;
            if (isFinal) decide();
            else take.settle = setTimeout(decide, SETTLE_MS);
          },
          onLevel: () => undefined,
          onError: () => {
            if (current.current === take) end(null, true);
          },
          onEnd: () => {
            if (current.current !== take) return;
            // Ended by itself: the words so far are the answer, if any.
            end(matchConfirmWord(heardText(take.words), locale), true);
          },
        },
      );
    },
    [end],
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') cancel();
    });
    return () => {
      subscription.remove();
      cancel();
    };
  }, [cancel]);

  return { listening, listen, cancel };
}
