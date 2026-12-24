import type { MemoryProposeResponse } from '@pt/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { MemoryPointerCard, MemoryProposalCard } from './MemoryProposalCard';

/**
 * What a sentence gave to remember, under an answer or on the wait of an AI menu or program (spec 032
 * AC1, AC4): one card at a time. The rest, and what is left unanswered, waits in "Lo que sé de ti".
 */
export function MemorySuggestion({ found }: { found: MemoryProposeResponse }) {
  const { t } = useI18n();
  const [decided, setDecided] = useState<Readonly<Record<string, boolean>>>({});
  const next = found.proposals.find((memory) => !(memory.id in decided));
  const [pointer] = found.pointers;
  const remembered = found.proposals.some((memory) => decided[memory.id]);
  return (
    <View accessibilityLiveRegion="polite">
      {next ? (
        <MemoryProposalCard
          key={next.id}
          memory={next}
          onDecided={(yes) => setDecided((now) => ({ ...now, [next.id]: yes }))}
        />
      ) : pointer ? (
        <MemoryPointerCard target={pointer.target} />
      ) : remembered ? (
        <AppText variant="caption" tone="muted" testID="memory-remembered">
          {t.memory.remembered}
        </AppText>
      ) : null}
    </View>
  );
}
