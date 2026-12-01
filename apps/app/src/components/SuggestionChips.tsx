import type { AssistantSuggestion } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Chip } from './Chip';

/** The suggested questions (spec 015 AC2): one tap sends one. Disabled offline, while sending or capped. */
export function SuggestionChips({
  suggestions,
  onAsk,
  disabled,
}: {
  suggestions: readonly AssistantSuggestion[];
  onAsk: (suggestion: AssistantSuggestion) => void;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const a = t.assistant;
  if (suggestions.length === 0) return null;
  return (
    <View style={styles.group} testID="ask-suggestions">
      <AppText variant="label" tone="muted">
        {a.suggestionsTitle}
      </AppText>
      <View style={styles.chips}>
        {suggestions.map((suggestion) => (
          <Chip
            key={suggestion}
            label={a.suggestions[suggestion]}
            onPress={() => onAsk(suggestion)}
            disabled={disabled}
            testID={`ask-suggestion-${suggestion}`}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
