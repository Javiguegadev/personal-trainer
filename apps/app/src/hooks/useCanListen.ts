import { useEffect, useState } from 'react';
import { recognizer } from '@/lib/voice/recognizer';
import { useI18n } from './useI18n';

/**
 * Whether this phone can recognize the app's language on the device (spec 016), now or after the
 * language download: only then is a command ever spoken, so only then does "Leer el resumen en voz
 * alta" mean anything (spec 021 AC16).
 */
export function useCanListen(): boolean {
  const { locale } = useI18n();
  const [canListen, setCanListen] = useState(false);
  useEffect(() => {
    let alive = true;
    recognizer
      .check(locale)
      .then((voice) => {
        if (alive) setCanListen(voice.availability !== 'hidden');
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [locale]);
  return canListen;
}
