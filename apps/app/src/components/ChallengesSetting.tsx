import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useChallengeState } from '@/hooks/useChallengeState';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useChallengeActions } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { AppText } from './AppText';
import { Checkbox } from './Checkbox';
import { Notice } from './Notice';

/** "Retos y logros" in Profile (spec 036 AC17): not there while a safety rule hides them (AC13). */
export function ChallengesSetting() {
  const { t } = useI18n();
  const online = useOnline();
  const { data } = useChallengeState();
  const { settings } = useChallengeActions();
  if (!data) return null;
  const s = t.challenges.setting;
  // The box moves at once, before the answer
  const checked = settings.isPending ? settings.variables.enabled : data.status === 'on';
  return (
    <View style={styles.setting}>
      <Checkbox
        label={s.label}
        checked={checked}
        disabled={!online || settings.isPending}
        onChange={(enabled) => settings.mutate({ enabled })}
        testID="challenges-setting"
      />
      <AppText variant="caption" tone="muted">
        {online ? s.note : t.challenges.offline}
      </AppText>
      {settings.isError ? <Notice tone="danger" message={errorMessage(settings.error, t)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({ setting: { gap: tokens.space.xs } });
