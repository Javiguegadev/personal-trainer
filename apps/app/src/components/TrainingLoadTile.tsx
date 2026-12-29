import type { Profile } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useEffortAnswer } from '@/hooks/useEffortAnswer';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useTrainingLoad } from '@/hooks/useTrainingLoad';
import { useWorkoutText } from '@/hooks/useWorkoutText';
import { putOffEffort } from '@/lib/todayPrefs';
import { AppText } from './AppText';
import { EffortQuestion } from './EffortQuestion';
import { EmptyTile, MetricTile, useTileSentence } from './MetricTile';
import { MiniBars } from './MiniBars';

/**
 * The last 7 days of training against the user's usual week (spec 039 AC13–AC17), in neutral words, and
 * the effort of a workout just imported. Nothing with an eating-disorder signal.
 */
export function TrainingLoadTile({
  profile,
  onTab = false,
}: {
  profile: Profile;
  /** On the Entreno tab (spec 042 AC4): without the effort question, which is on Today. */
  onTab?: boolean;
}) {
  const { t, format } = useI18n();
  const { scheme } = useTheme();
  const router = useRouter();
  const text = useWorkoutText();
  const sentence = useTileSentence();
  const { load, view, question, today } = useTrainingLoad(profile);
  const effort = useEffortAnswer();
  if (!load) return null;
  const l = t.load;

  if (!load.hasWorkouts) {
    return (
      <EmptyTile
        title={l.title}
        area="training"
        text={l.empty}
        onPress={() => router.navigate(onTab ? '/training/activity' : '/training')}
        testID="load-empty"
      />
    );
  }

  const minutes = format(l.lastDays, { minutes: text.minutes(load.weekMinutes) });
  const compared = view === 'full' && load.state !== null;
  const figure = compared ? l.states[load.state!] : text.minutes(load.weekMinutes);
  const details = compared
    ? [minutes, load.basis === 'minutes' ? l.byMinutes : null]
    : [l.inLastDays, view === 'full' ? l.noUsual : null];
  const lines = details.filter((line): line is string => line !== null);
  return (
    <MetricTile
      wide
      title={l.title}
      area="training"
      figure={figure}
      figureTestID="load-state"
      detail={lines.map((line) => (
        <AppText key={line} variant="caption" tone="muted">
          {line}
        </AppText>
      ))}
      graphic={
        <MiniBars
          values={load.days.map((day) => day.value || null)}
          color={tokens.area[scheme].training}
          height={48}
        />
      }
      a11y={sentence(l.title, figure, ...lines.map((line) => `${line}.`))}
      hint={l.openHint}
      onPress={() => router.push('/training/load')}
      testID="load-tile"
      pressTestID="load-open"
    >
      {effort.toast}
      {question && !onTab ? (
        <EffortQuestion
          workout={question}
          today={today}
          onAnswer={(rpe) => effort.answer(question, rpe)}
          onLater={() => putOffEffort(question.id)}
        />
      ) : null}
    </MetricTile>
  );
}
