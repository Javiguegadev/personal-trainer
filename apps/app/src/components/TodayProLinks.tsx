import { useRouter } from 'expo-router';
import { useI18n } from '@/hooks/useI18n';
import { useProText } from '@/hooks/useProText';
import { useProLinks } from '@/lib/api';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';

/** The requests of professionals that wait for a decision. */
export function usePendingProLinks() {
  return useProLinks().data?.links.filter((link) => link.status === 'pending') ?? [];
}

/**
 * A professional asks to see the data (spec 022 AC5): who, and "Revisar y decidir", which opens the
 * request (or "Mis profesionales" when several ask). Nothing without a pending request.
 */
export function TodayProLinks() {
  const { t, format } = useI18n();
  const router = useRouter();
  const text = useProText();
  const pending = usePendingProLinks();
  const [first] = pending;
  if (!first) return null;
  const k = t.pro.today;

  return (
    <Card title={k.title} testID="today-pro-links">
      <AppText testID="today-pro-links-text">
        {pending.length === 1
          ? format(k.asks, {
              name: first.professional.fullName,
              profession: text.professionsInline(first.professional.professions),
            })
          : format(k.asksMany, { count: String(pending.length) })}
      </AppText>
      <Button
        label={k.review}
        onPress={() =>
          pending.length === 1
            ? router.push({ pathname: '/settings/pro-link/[id]', params: { id: first.id } })
            : router.push('/settings/my-professionals')
        }
        testID="today-pro-links-review"
      />
    </Card>
  );
}
