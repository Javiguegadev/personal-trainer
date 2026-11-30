import type { AssistantCitation, AssistantContextRef, GuidelineSourceId } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAssistantNavigation } from '@/hooks/useAssistant';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Chip } from './Chip';

/**
 * The sources of an answer (spec 015 AC3): the guidelines it cites, by source (a published one opens its
 * page, the app's rules open "¿Cómo se calcula?"), and the parts of the user's data it used, as chips
 * that open their screen.
 */
export function AnswerSources({
  citations,
  contextRefs,
}: {
  citations: readonly AssistantCitation[];
  contextRefs: readonly AssistantContextRef[];
}) {
  const { t } = useI18n();
  const nav = useAssistantNavigation();
  const a = t.assistant;
  const sources = [...new Set(citations.map((c) => c.sourceId))] as GuidelineSourceId[];
  if (sources.length === 0 && contextRefs.length === 0) return null;
  return (
    <View style={styles.group} testID="ask-sources">
      {sources.length > 0 ? (
        <View style={styles.list}>
          <AppText variant="caption" weight="semibold" tone="muted">
            {a.sources.title}
          </AppText>
          {sources.map((id) => (
            <Pressable
              key={id}
              role="link"
              onPress={() => nav.openSource(id)}
              style={styles.source}
              testID={`ask-source-${id}`}
            >
              <AppText variant="caption" tone="primary">
                {t.guidelines.sources[id]}
              </AppText>
            </Pressable>
          ))}
        </View>
      ) : null}
      {contextRefs.length > 0 ? (
        <View style={styles.list}>
          <AppText variant="caption" weight="semibold" tone="muted">
            {a.sources.data}
          </AppText>
          <View style={styles.chips}>
            {contextRefs.map((ref) => (
              <Chip
                key={ref}
                role="link"
                label={a.refs[ref]}
                onPress={() => nav.openRef(ref)}
                testID={`ask-ref-${ref}`}
              />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.sm },
  list: { gap: tokens.space.xs },
  source: { minHeight: 44, justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
