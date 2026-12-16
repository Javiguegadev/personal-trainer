import { pendingProposals } from '@pt/api-client';
import { useRouter } from 'expo-router';
import { useI18n } from '@/hooks/useI18n';
import { useProposalText } from '@/hooks/useProposalText';
import { useProposals } from '@/lib/api';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';

/**
 * A professional proposes a change (spec 022 AC14): "Ana López, tu nutricionista, te propone un plan
 * para 5 días." with "Ver la propuesta" (or "Mis profesionales" when several wait). Nothing without a
 * pending proposal.
 */
export function TodayProposals() {
  const { t, format } = useI18n();
  const router = useRouter();
  const text = useProposalText();
  const pending = pendingProposals(useProposals().data);
  const [first] = pending;
  if (!first) return null;
  const k = t.pro.proposals.today;
  const one = pending.length === 1;

  return (
    <Card title={one ? k.title : k.titleMany} testID="today-proposals">
      <AppText testID="today-proposals-text">
        {one ? text.summary(first) : format(k.many, { count: String(pending.length) })}
      </AppText>
      <Button
        label={one ? k.open : k.openMany}
        onPress={() =>
          one
            ? router.push({ pathname: '/settings/proposal/[id]', params: { id: first.id } })
            : router.push('/settings/my-professionals')
        }
        testID="today-proposals-open"
      />
    </Card>
  );
}
