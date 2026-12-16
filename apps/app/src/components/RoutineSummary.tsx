import type { Program } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useProgramText } from '@/hooks/useProgramText';
import { AppText } from './AppText';

/**
 * A routine read only: its name, then each session with its exercises and their targets (spec 022: a
 * client's routine for the professional, and a routine proposal before and after).
 */
export function RoutineSummary({
  program,
  testID,
}: {
  program: Pick<Program, 'name' | 'sessions'>;
  testID?: string;
}) {
  const { t, format } = useI18n();
  const programText = useProgramText();
  const k = t.pro.client;
  return (
    <View style={styles.list} testID={testID}>
      <AppText weight="bold">{program.name}</AppText>
      {program.sessions.map((session) => (
        <View key={session.id} style={styles.session}>
          <AppText weight="semibold">
            {format(session.exercises.length === 1 ? k.sessionOne : k.sessionOther, {
              name: session.name,
              count: session.exercises.length,
            })}
          </AppText>
          {session.exercises.map((exercise, index) => (
            <AppText key={`${session.id}-${index}`} variant="caption" tone="muted">
              {`${exercise.label} · ${programText.target(exercise)}`}
            </AppText>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: tokens.space.sm },
  session: { gap: tokens.space.xs },
});
