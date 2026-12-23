import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NotificationKindSchema,
  PushKindSchema,
  SESSION_LEAD_MINUTES,
  SUGGESTED_NOTIFICATION_KINDS,
  type NotificationKind,
  type QuietHours,
  type SafetyFlag,
} from '@pt/contracts';
import { inQuietHours, notificationAllowed } from '@pt/core';
import { tokens } from '@pt/ui';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Checkbox } from '@/components/Checkbox';
import { ChoiceGroup } from '@/components/ChoiceGroup';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Screen } from '@/components/Screen';
import { TimeField } from '@/components/TimeField';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useTheme } from '@/hooks/useTheme';
import { useEntitlements, useMe, useProLinks } from '@/lib/api';
import {
  setNotificationKinds,
  updateNotificationSettings,
  useNotificationState,
} from '@/lib/notifications/state';
import {
  openNotificationSettings,
  requestNotificationPermission,
  useNotificationStatus,
} from '@/lib/notifications/sync';

const isPushed = (kind: NotificationKind) => PushKindSchema.safeParse(kind).success;

/**
 * "Notificaciones" (spec 034 AC1–AC3, AC18): the notices this phone may show, their times and the quiet
 * hours. The phone's permission is asked here only, when the first kind is turned on. The web and Expo Go
 * on Android only say where notices work.
 */
export default function NotificationsRoute() {
  const { t } = useI18n();
  const me = useMe();
  const { available } = useNotificationStatus();
  if (!me.data?.profile) return <BlockingState />;
  const n = t.notifications;
  return (
    <Screen testID="notifications-screen">
      <BackLink fallback="/profile" />
      <AppText variant="title" accessibilityRole="header">
        {n.title}
      </AppText>
      <OfflineBanner />
      {available === null ? (
        <AppText tone="muted">{t.common.loading}</AppText>
      ) : available ? (
        <NotificationSettingsForm flags={me.data.profile.safetyFlags} />
      ) : (
        <Notice tone="info" message={n.unavailable} testID="notifications-unavailable" />
      )}
    </Screen>
  );
}

function NotificationSettingsForm({ flags }: { flags: readonly SafetyFlag[] }) {
  const { t } = useI18n();
  const n = t.notifications;
  const online = useOnline();
  const status = useNotificationStatus();
  const { settings, everOn } = useNotificationState();
  const linked =
    useProLinks().data?.links.some((link) => link.status === 'active') ?? settings.kinds.proposal;
  const premium = useEntitlements().data?.premium ?? settings.kinds.ready;
  const [refused, setRefused] = useState(false);

  const kinds = NotificationKindSchema.options.filter(
    (kind) =>
      notificationAllowed(kind, flags) &&
      (!isPushed(kind) || status.pushes) &&
      (kind !== 'proposal' || linked) &&
      (kind !== 'ready' || premium),
  );
  const isOn = (kind: NotificationKind) => settings.kinds[kind];
  const paused = kinds.some(isOn) && status.permission !== 'granted';
  const suggested = kinds.filter(
    (kind) => SUGGESTED_NOTIFICATION_KINDS.includes(kind) && (online || !isPushed(kind)),
  );

  const turnOn = (next: readonly NotificationKind[]) => {
    void requestNotificationPermission().then((permission) => {
      setRefused(permission !== 'granted');
      if (permission === 'granted') setNotificationKinds(next, true);
    });
  };

  if (kinds.length === 0) {
    return <Notice tone="info" message={n.none} testID="notifications-none" />;
  }
  return (
    <>
      <AppText tone="muted">{n.intro}</AppText>
      {paused || (refused && status.permission !== 'granted') ? (
        <Notice tone="warning" message={n.refused} testID="notifications-refused">
          <Button
            variant="secondary"
            label={n.openSettings}
            onPress={() => void openNotificationSettings()}
            testID="notifications-open-settings"
          />
        </Notice>
      ) : null}
      {online && status.registrationFailed && !paused ? (
        <Notice tone="warning" message={n.registrationFailed} testID="notifications-push-failed" />
      ) : null}
      {!everOn && suggested.length > 0 ? (
        <Button
          variant="primary"
          label={n.recommended}
          onPress={() => turnOn(suggested)}
          testID="notifications-recommended"
        />
      ) : null}
      {kinds.map((kind) => (
        <Group key={kind} testID={`notifications-${kind}`}>
          {isPushed(kind) && !online ? (
            <View>
              <AppText>{`${isOn(kind) ? '✓ ' : ''}${n.kinds[kind].label}`}</AppText>
              <AppText variant="caption" tone="muted">
                {n.needsConnection}
              </AppText>
            </View>
          ) : (
            <Checkbox
              label={n.kinds[kind].label}
              checked={isOn(kind)}
              onChange={(on) => (on ? turnOn([kind]) : setNotificationKinds([kind], false))}
              testID={`notifications-${kind}-switch`}
            />
          )}
          <AppText variant="caption" tone="muted">
            {isOn(kind) && paused ? `${n.paused} · ${n.kinds[kind].text}` : n.kinds[kind].text}
          </AppText>
          {isOn(kind) ? <KindTime kind={kind} /> : null}
        </Group>
      ))}
      <QuietHoursCard />
    </>
  );
}

/** The time of a reminder: a daily or weekly one, or the minutes before a session. */
function KindTime({ kind }: { kind: NotificationKind }) {
  const { t } = useI18n();
  const n = t.notifications;
  const { settings } = useNotificationState();
  if (kind === 'session') {
    return (
      <ChoiceGroup
        label={n.lead.label}
        options={SESSION_LEAD_MINUTES.map((minutes) => ({
          value: String(minutes),
          label: n.lead.options[`m${minutes}`],
        }))}
        value={String(settings.sessionLeadMinutes)}
        onChange={(value) => {
          const minutes = SESSION_LEAD_MINUTES.find((m) => String(m) === value);
          if (minutes) updateNotificationSettings({ sessionLeadMinutes: minutes });
        }}
        testID="notifications-lead"
      />
    );
  }
  if (kind !== 'review' && kind !== 'checkin') return null;
  const field = kind === 'review' ? 'reviewMinute' : 'checkinMinute';
  const minute = settings[field];
  return (
    <>
      <TimeField
        label={n.time}
        value={minute}
        onChange={(value) => {
          if (value !== null) updateNotificationSettings({ [field]: value });
        }}
        testID={`notifications-${kind}-time`}
      />
      {inQuietHours(minute, settings.quiet) ? (
        <AppText variant="caption" tone="muted" testID={`notifications-${kind}-quiet`}>
          {n.insideQuiet}
        </AppText>
      ) : null}
    </>
  );
}

function QuietHoursCard() {
  const { t } = useI18n();
  const q = t.notifications.quiet;
  const { quiet } = useNotificationState().settings;
  const [same, setSame] = useState(false);

  const change = (part: Partial<QuietHours>) => {
    if (!quiet) return;
    const next = { ...quiet, ...part };
    const equal = next.startMinute === next.endMinute;
    setSame(equal);
    if (!equal) updateNotificationSettings({ quiet: next });
  };
  return (
    <Group testID="notifications-quiet">
      <Checkbox
        label={q.label}
        checked={quiet !== null}
        onChange={(on) =>
          updateNotificationSettings({ quiet: on ? DEFAULT_NOTIFICATION_SETTINGS.quiet : null })
        }
        testID="notifications-quiet-switch"
      />
      <AppText variant="caption" tone="muted">
        {q.text}
      </AppText>
      {quiet ? (
        <View style={styles.times}>
          <TimeField
            label={q.from}
            value={quiet.startMinute}
            onChange={(value) => value !== null && change({ startMinute: value })}
            testID="notifications-quiet-from"
          />
          <TimeField
            label={q.to}
            value={quiet.endMinute}
            onChange={(value) => value !== null && change({ endMinute: value })}
            testID="notifications-quiet-to"
          />
        </View>
      ) : null}
      {same ? (
        <AppText variant="caption" tone="danger" role="alert">
          {q.same}
        </AppText>
      ) : null}
    </Group>
  );
}

/** A switch with what depends on it. */
function Group({ testID, children }: { testID: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={testID}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    borderWidth: 1,
    borderRadius: tokens.radius.lg,
    padding: tokens.space.lg,
    gap: tokens.space.sm,
  },
  times: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.lg },
});
