import { StrengthGroupSchema, type StrengthGroup } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import {
  useMe,
  usePendingStrengthWrites,
  useRejectedStrengthWrite,
  useSetStrengthComparison,
  useStrengthStanding,
} from '@/lib/api';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { Checkbox } from './Checkbox';
import { ChoiceGroup } from './ChoiceGroup';
import { Notice } from './Notice';
import { SyncBadge } from './SyncBadge';

/**
 * "Comparaciones con otros usuarios" in Privacidad (spec 024 AC13, D1): on by default; it says the best
 * marks and the weight are used anonymously and in aggregate. Off, the user's data leave the next
 * cohort and no percentile or league shows. A user with sex `other` chooses the group to be compared
 * with (D5). Optimistic and queued offline; a write the API refused is undone and said here.
 */
export function CompareStrengthCard() {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const today = useToday();
  const me = useMe();
  const standing = useStrengthStanding(locale, today);
  const setComparison = useSetStrengthComparison();
  const pending = usePendingStrengthWrites();
  const { rejected, dismiss } = useRejectedStrengthWrite();
  const c = t.settings.compareStrength;
  const comparison = standing.data?.comparison;

  let body;
  if (!comparison) {
    body = standing.isPending ? (
      <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
    ) : (
      <>
        <Notice tone="danger" message={c.loadError} />
        <Button
          variant="secondary"
          label={t.common.retry}
          onPress={() => void standing.refetch()}
        />
      </>
    );
  } else {
    const apiErrors: Record<string, string> = t.errors;
    body = (
      <>
        <Checkbox
          label={c.label}
          checked={comparison.enabled}
          onChange={(enabled) => setComparison.mutate({ enabled })}
          testID="compare-strength"
        />
        <AppText variant="caption" tone="muted">
          {c.note}
        </AppText>
        {comparison.enabled ? null : (
          <AppText variant="caption" tone="muted" testID="compare-strength-off">
            {c.offNote}
          </AppText>
        )}
        {comparison.enabled && me.data?.profile?.sex === 'other' ? (
          <ChoiceGroup<StrengthGroup>
            label={c.group}
            hint={c.groupHint}
            options={StrengthGroupSchema.options.map((group) => ({
              value: group,
              label: c.groups[group],
            }))}
            value={comparison.group}
            onChange={(group) => setComparison.mutate({ enabled: true, group })}
            testID="compare-strength-group"
          />
        ) : null}
        {pending > 0 ? <SyncBadge /> : null}
        {rejected ? (
          <Notice
            tone="danger"
            message={format(c.rejected, { reason: apiErrors[rejected.code] ?? t.errors.unknown })}
            testID="compare-strength-rejected"
          >
            <View style={styles.actions}>
              <Button variant="ghost" label={t.today.dismiss} onPress={dismiss} />
            </View>
          </Notice>
        ) : null}
      </>
    );
  }
  return (
    <Card title={c.title} testID="compare-strength-card">
      {body}
    </Card>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
