import type { Profile } from '@pt/contracts';
import { BlockingState } from '@/components/BlockingState';
import { LastNightCard } from '@/components/LastNightCard';
import { OfflineBanner } from '@/components/OfflineBanner';
import { ProgressReview } from '@/components/ProgressReview';
import { RecoveryCard } from '@/components/RecoveryCard';
import { Screen } from '@/components/Screen';
import { TabHeader } from '@/components/TabHeader';
import { useTabToasts } from '@/components/VoiceUndoToast';
import { WeeklyChallenge } from '@/components/WeeklyChallenge';
import { TargetsChangeNotice, WeightRejectedNotice } from '@/components/WeightNotices';
import { WeightSummaryCard } from '@/components/WeightSummaryCard';
import { useI18n } from '@/hooks/useI18n';
import { useToday } from '@/hooks/useToday';
import { useMe } from '@/lib/api';

/**
 * Salud (spec 041 AC1), at the path it had as Progreso: last night, recovery with the heart values, weight, the
 * logging streak with the weekly review (spec 014) and the week's challenge (spec 036). Each card opens
 * its detail.
 */
export default function HealthTab() {
  const me = useMe();
  if (!me.data?.profile) return <BlockingState />;
  return <Health profile={me.data.profile} />;
}

function Health({ profile }: { profile: Profile }) {
  const { t } = useI18n();
  const today = useToday();
  const tabToasts = useTabToasts();
  return (
    <Screen testID="progress-screen" tab footer={tabToasts}>
      <TabHeader title={t.progress.title} />
      <OfflineBanner />
      <WeightRejectedNotice />
      <TargetsChangeNotice withSafety />
      <LastNightCard />
      <RecoveryCard profile={profile} />
      <WeightSummaryCard profile={profile} />
      <ProgressReview today={today} />
      <WeeklyChallenge />
    </Screen>
  );
}
