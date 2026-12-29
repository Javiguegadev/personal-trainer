import type { HealthHeldWeight, HealthPlatform, Profile } from '@pt/contracts';
import { formatShortDate, healthReadTypes } from '@pt/core';
import { tokens } from '@pt/ui';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { HealthMoreCard } from '@/components/HealthMoreCard';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Screen } from '@/components/Screen';
import { TargetsChangeNotice } from '@/components/WeightNotices';
import { useHealthAvailability } from '@/hooks/useHealthAvailability';
import { useHealthCopy } from '@/hooks/useHealthCopy';
import { requestHealthSync, useHealthSyncInput } from '@/hooks/useHealthSync';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useToday } from '@/hooks/useToday';
import { useWeightFormat } from '@/hooks/useWeightFormat';
import {
  useDeleteImported,
  useMe,
  usePendingHealthImports,
  useRejectedHealthImport,
  useSaveWeight,
} from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { heldKey, settleHeldWeight, useHealthState } from '@/lib/health/state';
import { connectHealth, disconnectHealth, useHealthSyncStatus } from '@/lib/health/sync';
import type { HealthReadTypes, HealthStore } from '@/lib/health/types';

/**
 * "Salud conectada" (spec 027 AC1–AC6, AC11): what is read and what never is, "Conectar", and once
 * connected the last read, what it brought, the weights to confirm, "Desconectar" and "Borrar los
 * datos importados". The web and Expo Go only say where it is available. Under `ed_soft_stop` nothing
 * here talks about weight (spec 017) and the weights to confirm are hidden (D18).
 */
export default function HealthRoute() {
  const me = useMe();
  if (!me.data?.profile) return <BlockingState />;
  return <Health profile={me.data.profile} />;
}

function Health({ profile }: { profile: Profile }) {
  const { t, format } = useI18n();
  const h = t.health;
  const copy = useHealthCopy();
  const { availability, store } = useHealthAvailability();
  const state = useHealthState();
  const hideWeight = profile.safetyFlags.includes('ed_soft_stop');
  const platform = copy.platformName(store?.platform);
  const [disconnected, setDisconnected] = useState(false);

  let body: ReactNode;
  if (availability === null) {
    body = (
      <AppText tone="muted" testID="health-checking">
        {h.checking}
      </AppText>
    );
  } else if (availability === 'unavailable' || !store) {
    // The web and Expo Go (AC1): only where it is available, nothing else.
    body = (
      <Notice
        tone="info"
        message={hideWeight ? h.unavailableNoWeight : h.unavailable}
        testID="health-unavailable"
      />
    );
  } else if (availability === 'provider_missing') {
    body = (
      <Notice tone="info" message={h.providerMissing} testID="health-provider-missing">
        <Button
          variant="primary"
          label={h.install}
          onPress={() => void store.openInstall()}
          testID="health-install"
        />
      </Notice>
    );
  } else if (state.platform === store.platform) {
    body = (
      <Connected
        store={store}
        profile={profile}
        hideWeight={hideWeight}
        onDisconnected={() => setDisconnected(true)}
      />
    );
  } else {
    body = (
      <NotConnected
        store={store}
        hideWeight={hideWeight}
        disconnected={disconnected}
        onConnected={() => setDisconnected(false)}
      />
    );
  }

  return (
    <Screen testID="health-screen">
      <BackLink fallback="/profile" />
      <AppText variant="title" accessibilityRole="header">
        {h.title}
      </AppText>
      <OfflineBanner />
      <TargetsChangeNotice />
      {body}
      {availability === 'available' ? (
        <AppText variant="caption" tone="muted">
          {format(h.neverWrites, { platform })}
        </AppText>
      ) : null}
    </Screen>
  );
}

function NotConnected({
  store,
  hideWeight,
  disconnected,
  onConnected,
}: {
  store: HealthStore;
  hideWeight: boolean;
  disconnected: boolean;
  onConnected: () => void;
}) {
  const { t, format } = useI18n();
  const h = t.health;
  const copy = useHealthCopy();
  const input = useHealthSyncInput();
  const platform = copy.platformName(store.platform);
  const [connecting, setConnecting] = useState(false);
  const [outcome, setOutcome] = useState<'denied' | 'failed' | null>(null);

  const connect = () => {
    setConnecting(true);
    setOutcome(null);
    void connectHealth(input).then((result) => {
      setConnecting(false);
      if (result === 'connected') onConnected();
      else setOutcome(result === 'denied' ? 'denied' : 'failed');
    });
  };

  return (
    <>
      {disconnected ? (
        <Notice tone="success" message={h.disconnected} testID="health-disconnected" />
      ) : null}
      <AppText testID="health-intro">{format(h.intro, { platform })}</AppText>
      <ReadList types={input.allowed} />
      {outcome ? (
        <Notice
          tone={outcome === 'denied' ? 'warning' : 'danger'}
          message={outcome === 'denied' ? h.denied : format(h.connectFailed, { platform })}
          testID={`health-connect-${outcome}`}
        />
      ) : null}
      <Button
        variant="primary"
        label={h.connect}
        onPress={connect}
        loading={connecting}
        testID="health-connect"
      />
      {/* What a connection imported stays after "Desconectar", on any later visit too (AC6). */}
      <DeleteImported hideWeight={hideWeight} />
    </>
  );
}

/** Each type read with what it is for, and what is never read (spec 040 AC4). */
function ReadList({ types }: { types: HealthReadTypes }) {
  const { t } = useI18n();
  const h = t.health;
  const items = [
    h.readItems.sleep,
    ...(types.weight ? [h.readItems.weight] : []),
    h.readItems.workouts,
    ...(types.distance ? [h.readItems.distance] : []),
    ...(types.heart ? [h.readItems.heartRate, h.readItems.restingHr, h.readItems.hrv] : []),
  ];
  return (
    <>
      <Card title={h.reads} testID="health-reads">
        {items.map((item) => (
          <View key={item.name}>
            <AppText weight="semibold">{item.name}</AppText>
            <AppText variant="label" tone="muted">
              {item.use}
            </AppText>
          </View>
        ))}
      </Card>
      <Card title={h.neverReads} testID="health-never-reads">
        <AppText>{h.neverItems}</AppText>
      </Card>
    </>
  );
}

function Connected({
  store,
  profile,
  hideWeight,
  onDisconnected,
}: {
  store: HealthStore;
  profile: Profile;
  hideWeight: boolean;
  onDisconnected: () => void;
}) {
  const { t, format } = useI18n();
  const h = t.health;
  const copy = useHealthCopy();
  const state = useHealthState();
  const status = useHealthSyncStatus();
  const today = useToday();
  const allowed = healthReadTypes({
    safetyFlags: profile.safetyFlags,
    birthDate: profile.birthDate,
    today,
  });
  const pending = usePendingHealthImports();
  const { rejected, dismiss } = useRejectedHealthImport();
  const platform = copy.platformName(store.platform);
  const apiErrors: Record<string, string> = t.errors;
  const now = useMinuteClock();
  const brought = state.lastCounts ? copy.counts(state.lastCounts, hideWeight) : null;
  const sync = () => void requestHealthSync('full');
  const found = state.lastFound ? copy.counts(state.lastFound, hideWeight) : null;

  return (
    <>
      <Card title={format(h.connected, { platform })} testID="health-connected">
        <AppText testID="health-last-sync">
          {status === 'syncing'
            ? format(h.syncing, { platform })
            : state.lastSyncAt
              ? format(h.lastSync, { ago: copy.ago(state.lastSyncAt, now) })
              : h.neverSynced}
        </AppText>
        {state.lastCounts && status !== 'syncing' ? (
          <AppText tone="muted" testID="health-brought">
            {brought ? format(h.brought, { items: brought }) : h.broughtNothing}
          </AppText>
        ) : null}
        {found && status !== 'syncing' ? (
          <AppText variant="caption" tone="muted" testID="health-found">
            {format(h.found, { platform, items: found })}
          </AppText>
        ) : null}
        {pending > 0 ? (
          <AppText variant="caption" tone="muted" testID="health-pending">
            {h.pending}
          </AppText>
        ) : null}
        <View style={styles.actions}>
          <Button
            variant="secondary"
            label={h.syncNow}
            onPress={sync}
            loading={status === 'syncing'}
            testID="health-sync-now"
          />
        </View>
      </Card>
      <HealthMoreCard profile={profile} />
      {state.lastFound?.nights === 0 && status === 'idle' ? (
        <Notice
          tone="warning"
          title={h.noSleep}
          message={format(h.noSleepText, { platform })}
          testID="health-no-sleep"
        />
      ) : null}
      {status === 'error' ? (
        <Notice
          tone="danger"
          message={format(h.syncError, { platform })}
          testID="health-sync-error"
        >
          <Button variant="secondary" label={h.retry} onPress={sync} testID="health-retry" />
        </Notice>
      ) : null}
      {rejected ? (
        <Notice
          tone="warning"
          message={format(h.rejected, { reason: apiErrors[rejected.code] ?? t.errors.unknown })}
          testID="health-rejected"
        >
          <Button variant="ghost" label={h.rejectedDismiss} onPress={dismiss} />
        </Notice>
      ) : null}
      {state.permissionRemoved ? (
        <Notice
          tone="warning"
          title={h.permissionRemoved}
          message={h.permissionRemovedText}
          testID="health-permission-removed"
        >
          <Button
            variant="secondary"
            label={h.openHealthConnect}
            onPress={() => void store.openSettings()}
            testID="health-open-settings"
          />
        </Notice>
      ) : null}
      {!hideWeight && state.held.length > 0 ? (
        <HeldWeights held={state.held} profile={profile} />
      ) : null}
      <ReadList
        types={{
          weight: state.weightRead && allowed.weight,
          heart: state.heartRead && allowed.heart,
          distance: state.distanceRead && allowed.distance,
        }}
      />
      {store.platform === 'apple_health' ? (
        <IosPermissions store={store} platform={store.platform} />
      ) : null}
      <Button
        variant="secondary"
        label={h.disconnect}
        onPress={() => {
          onDisconnected();
          void disconnectHealth();
        }}
        testID="health-disconnect"
      />
      <DeleteImported hideWeight={hideWeight} />
    </>
  );
}

/** Salud never says what was refused (AC5): missing data may mean a refused permission. */
function IosPermissions({ store, platform }: { store: HealthStore; platform: HealthPlatform }) {
  const { t } = useI18n();
  const h = t.health;
  return (
    <View style={styles.note} testID={`health-permissions-${platform}`}>
      <AppText variant="caption" tone="muted">
        {h.iosPermissions}
      </AppText>
      <View style={styles.link}>
        <Button
          variant="ghost"
          label={h.openSalud}
          onPress={() => void store.openSettings()}
          testID="health-open-settings"
        />
      </View>
    </View>
  );
}

/**
 * Imported weights more than 3 % away from the previous one, or every imported weight of a minor
 * (AC11, D17): "Añadir" saves it as the user's own (D18), "Descartar" sets it aside for good (D4).
 */
function HeldWeights({ held, profile }: { held: readonly HealthHeldWeight[]; profile: Profile }) {
  const { t, format, locale } = useI18n();
  const h = t.health.held;
  const today = useToday();
  const weight = useWeightFormat(profile.units);
  const save = useSaveWeight();
  const teen = profile.safetyFlags.includes('teen_limited');

  const add = (item: HealthHeldWeight) => {
    save.mutate({
      localDate: item.localDate,
      weightKg: item.weightKg,
      recordedAt: new Date().toISOString(),
      today,
    });
    settleHeldWeight(item, false);
  };

  return (
    <Card title={h.title} testID="health-held">
      <AppText tone="muted">{teen ? h.teenText : h.text}</AppText>
      {held.map((item) => {
        const values = {
          date: formatShortDate(item.localDate, locale),
          weight: weight.weight(item.weightKg),
        };
        return (
          <View key={heldKey(item)} style={styles.held} testID={`health-held-${item.localDate}`}>
            <AppText weight="semibold">{format(h.value, values)}</AppText>
            <AppText variant="caption" tone="muted">
              {format(h.previous, { weight: weight.weight(item.previousKg) })}
            </AppText>
            <View style={styles.actions}>
              <Button
                variant="secondary"
                label={h.add}
                accessibilityLabel={format(h.addA11y, values)}
                onPress={() => add(item)}
                testID={`health-held-add-${item.localDate}`}
              />
              <Button
                variant="ghost"
                label={h.discard}
                accessibilityLabel={format(h.discardA11y, values)}
                onPress={() => settleHeldWeight(item, true)}
                testID={`health-held-discard-${item.localDate}`}
              />
            </View>
          </View>
        );
      })}
    </Card>
  );
}

/**
 * "Borrar los datos importados" (AC6, D7) after a confirmation; it needs a connection (D24). What the
 * user typed or changed stays.
 */
function DeleteImported({ hideWeight }: { hideWeight: boolean }) {
  const { t, format } = useI18n();
  const h = t.health;
  const copy = useHealthCopy();
  const today = useToday();
  const online = useOnline();
  const remove = useDeleteImported();
  const [confirming, setConfirming] = useState(false);

  const deleted = remove.data
    ? copy.counts(
        {
          nights: remove.data.sleepDays,
          weights: remove.data.weights,
          workouts: remove.data.workouts,
        },
        hideWeight,
      )
    : null;

  return (
    <View style={styles.section}>
      {confirming ? (
        <Notice
          tone="warning"
          message={hideWeight ? h.deleteConfirmNoWeight : h.deleteConfirm}
          testID="health-delete-confirm"
        >
          <View style={styles.actions}>
            <Button
              variant="danger"
              label={h.deleteYes}
              onPress={() => remove.mutate({ today }, { onSuccess: () => setConfirming(false) })}
              loading={remove.isPending}
              disabled={!online}
              testID="health-delete-yes"
            />
            <Button variant="ghost" label={h.cancel} onPress={() => setConfirming(false)} />
          </View>
        </Notice>
      ) : (
        <Button
          variant="ghost"
          label={h.deleteImported}
          onPress={() => {
            remove.reset();
            setConfirming(true);
          }}
          disabled={!online}
          testID="health-delete"
        />
      )}
      {remove.isSuccess ? (
        <Notice
          tone="success"
          message={deleted ? format(h.deleted, { items: deleted }) : h.deletedNothing}
          testID="health-deleted"
        />
      ) : null}
      {remove.isError ? <Notice tone="danger" message={errorMessage(remove.error, t)} /> : null}
      {online ? null : (
        <AppText variant="caption" tone="muted" testID="health-delete-offline">
          {h.needsConnection}
        </AppText>
      )}
    </View>
  );
}

/** The time, again every minute, so "hace 5 min" stays true while the screen is open. */
function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
  held: { gap: tokens.space.xs, paddingTop: tokens.space.sm },
  note: { gap: tokens.space.xs },
  link: { alignSelf: 'flex-start', marginLeft: -tokens.space.md },
  section: { gap: tokens.space.sm },
});
