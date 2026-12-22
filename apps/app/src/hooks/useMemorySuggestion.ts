import type { MemoryProposeRequest, MemoryProposeResponse } from '@pt/contracts';
import { useState } from 'react';
import { useProposeMemories } from '@/lib/api';
import { useI18n } from './useI18n';

const NOTHING: MemoryProposeResponse = { proposals: [], pointers: [] };

/**
 * Looks for something to remember in what the user just wrote (spec 032 AC1), after an answer or a
 * started job. Nobody waits for it and a failure shows nothing (AC2). `found` feeds `MemorySuggestion`;
 * once the screen is left, a proposal waits in "Lo que sé de ti".
 */
export function useMemorySuggestion() {
  const { locale } = useI18n();
  const { mutate, reset } = useProposeMemories();
  const [found, setFound] = useState(NOTHING);
  // The reset also drops the answer to an earlier sentence that is still on its way.
  const clear = () => {
    reset();
    setFound(NOTHING);
  };
  return {
    found,
    look: (source: MemoryProposeRequest['source'], text: string) => {
      clear();
      const sentence = text.trim();
      if (sentence === '') return;
      mutate({ source, text: sentence, locale }, { onSuccess: setFound });
    },
    clear,
  };
}
