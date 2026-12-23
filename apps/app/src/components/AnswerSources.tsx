import type { AssistantCitation, AssistantContextRef, CoachReply } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { useAssistantNavigation } from '@/hooks/useAssistant';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Chip } from './Chip';

/**
 * The sources of an answer (spec 015 AC3): the guidelines it cites, by source (a published one opens its
 * page, the app's rules open "¿Cómo se calcula?"), and the parts of the user's data it used, as chips
 * that open their screen. The coach's answers also show a chip per food and exercise they name, which
 * opens its page (spec 033 AC16).
 */
export function AnswerSources({
  citations,
  contextRefs,
  coach,
}: {
  citations: readonly AssistantCitation[];
  contextRefs: readonly AssistantContextRef[];
  coach?: CoachReply | undefined;
}) {
  const { t, format } = useI18n();
  const nav = useAssistantNavigation();
  const a = t.assistant;
  const sources = [...new Set(citations.map((c) => c.sourceId))];
  const foods = coach?.foods ?? [];
  const exercises = coach?.exercises ?? [];
  if (sources.length + contextRefs.length + foods.length + exercises.length === 0) return null;
  return (
    <View style={styles.group} testID="ask-sources">
      {foods.length > 0 ? (
        <View style={styles.list}>
          <AppText variant="caption" weight="semibold" tone="muted">
            {a.coach.foods}
          </AppText>
          <View style={styles.chips}>
            {foods.map(({ id, name }) => (
              <Chip
                key={id}
                role="link"
                label={name}
                accessibilityLabel={format(a.coach.openFoodA11y, { name })}
                onPress={() => nav.openFood(id)}
                testID={`ask-food-${id}`}
              />
            ))}
          </View>
        </View>
      ) : null}
      {exercises.length > 0 ? (
        <View style={styles.list}>
          <AppText variant="caption" weight="semibold" tone="muted">
            {a.coach.exercises}
          </AppText>
          <View style={styles.chips}>
            {exercises.map(({ id, name }) => (
              <Chip
                key={id}
                role="link"
                label={name}
                accessibilityLabel={format(a.coach.openExerciseA11y, { name })}
                onPress={() => nav.openExercise(id)}
                testID={`ask-exercise-${id}`}
              />
            ))}
          </View>
        </View>
      ) : null}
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
