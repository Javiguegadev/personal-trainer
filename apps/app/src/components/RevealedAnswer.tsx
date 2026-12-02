import { splitSentences } from '@pt/core';
import { useEffect, useMemo, useState } from 'react';
import { Animated, Platform, Pressable } from 'react-native';
import { useReducedMotion, useScreenReader } from '@/hooks/useAccessibilityPrefs';
import { AppText } from './AppText';

/** The pause between two sentences, shortened so the whole answer shows within 1.5 s (AC3). */
const SENTENCE_MS = 250;
const WHOLE_MS = 1500;
const FADE_MS = 150;

/**
 * Whether an answer is revealed sentence by sentence (spec 019 AC3–AC5): only one that arrived just
 * now, with more than one sentence, and never with reduced motion or a screen reader on (it then
 * shows whole, so it is announced once).
 */
export function useRevealsAnswer(text: string, arrivedNow: boolean): boolean {
  const reducedMotion = useReducedMotion();
  const screenReader = useScreenReader();
  const many = useMemo(() => splitSentences(text).length > 1, [text]);
  return arrivedNow && many && !reducedMotion && !screenReader;
}

/**
 * An answer shown one sentence after another (spec 019 AC3): after a short fade in, the paragraph
 * grows by a sentence every 250 ms (faster for long answers, the whole within 1.5 s). A tap shows it
 * all. Without `animate` it shows whole at once. `onRevealed` runs once the whole text shows, so the
 * sources and buttons come after it.
 */
export function RevealedAnswer({
  text,
  animate,
  onRevealed,
  testID,
}: {
  text: string;
  animate: boolean;
  onRevealed: () => void;
  testID?: string;
}) {
  const sentences = useMemo(() => splitSentences(text), [text]);
  const [count, setCount] = useState(1);
  const shown = animate ? Math.min(count, sentences.length) : sentences.length;
  const done = shown >= sentences.length;

  const [opacity] = useState(() => new Animated.Value(animate ? 0 : 1));
  useEffect(() => {
    if (!animate) {
      opacity.setValue(1);
      return;
    }
    // The web has no native animation driver.
    const nativeDriver = Platform.OS !== 'web';
    Animated.timing(opacity, {
      toValue: 1,
      duration: FADE_MS,
      useNativeDriver: nativeDriver,
    }).start();
  }, [animate, opacity]);

  useEffect(() => {
    if (done) return;
    const pause = Math.min(SENTENCE_MS, Math.floor(WHOLE_MS / sentences.length));
    const timer = setTimeout(() => setCount((n) => n + 1), pause);
    return () => clearTimeout(timer);
  }, [done, count, sentences.length]);

  useEffect(() => {
    if (done) onRevealed();
  }, [done, onRevealed]);

  return (
    <Pressable
      onPress={() => setCount(sentences.length)}
      disabled={done}
      accessible={false}
      testID={testID ? `${testID}-reveal` : undefined}
    >
      <Animated.View style={{ opacity }}>
        <AppText selectable testID={testID}>
          {sentences.slice(0, shown).join('').trim()}
        </AppText>
      </Animated.View>
    </Pressable>
  );
}
