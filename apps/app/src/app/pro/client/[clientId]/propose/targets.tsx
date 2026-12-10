import {
  PRO_LIMITS,
  type ProClientNutrition,
  type TargetLimits,
  type StoredTargets,
} from '@pt/contracts';
import { isApiError, isProAccessRefused } from '@pt/api-client';
import {
  addDays,
  checkTargetOverride,
  formatNumber,
  macrosKcal,
  parseTargetsForm,
  targetOverrideBounds,
  weekStartOf,
  type TargetsFormFields,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { useI18n } from '@/hooks/useI18n';
import { useNow } from '@/hooks/useNow';
import { useOnline } from '@/hooks/useOnline';
import { useProText } from '@/hooks/useProText';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useProClientOverview, useProClients, useSendProposal } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

/**
 * "Proponer objetivos" (spec 022 AC13): kcal, protein, carbohydrates and fat, started from the targets
 * the client uses, with the client's limits as hints (the kcal range of their goal, the protein and fat
 * bounds, what the macros must add up to). `core` checks them before sending and the API again; a rule
 * broken shows next to its field. The client decides on Today. Needs a connection.
 */
export default function ProposeTargetsScreen() {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const { clientId } = useLocalSearchParams<{ clientId: string }>();
  const today = useToday();
  const from = weekStartOf(today);
  // This week's overview: the client's screen already read it unless another week is shown there.
  const overview = useProClientOverview(clientId, { from, to: addDays(from, 6) });
  const clients = useProClients();
  const k = t.pro.targetsForm;
  const label =
    clients.data?.clients.find((c) => c.clientId === clientId)?.clientLabel ??
    overview.data?.client.clientLabel ??
    '';
  const gone = isApiError(overview.error) && overview.error.status === 404;
  const toClient = () =>
    router.canGoBack()
      ? router.back()
      : router.replace({ pathname: '/pro/client/[clientId]', params: { clientId } });
  const nutrition = overview.data?.nutrition ?? null;

  return (
    <Screen testID="pro-targets-screen">
      <BackLink fallback={{ pathname: '/pro/client/[clientId]', params: { clientId } }} />
      <AppText variant="title" accessibilityRole="header">
        {k.title}
      </AppText>
      <OfflineBanner />
      {overview.data ? (
        nutrition?.targetLimits ? (
          <TargetsForm
            clientId={clientId}
            label={label}
            nutrition={nutrition}
            limits={nutrition.targetLimits}
            onBack={toClient}
            onStale={() => void overview.refetch()}
          />
        ) : (
          <View style={styles.gap} testID="pro-targets-not-allowed">
            <Notice tone="info" message={k.notAllowed} />
            <Button variant="secondary" label={format(k.back, { label })} onPress={toClient} />
          </View>
        )
      ) : gone || isProAccessRefused(overview.error) ? (
        <View style={styles.gap} testID="pro-targets-gone">
          <Notice
            tone="info"
            message={gone ? t.pro.client.gone : errorMessage(overview.error, t)}
          />
          <Button
            variant="secondary"
            label={t.pro.client.backToPanel}
            onPress={() => router.replace('/pro')}
          />
        </View>
      ) : overview.isError ? (
        <View style={styles.gap} testID="pro-targets-load-error">
          <Notice tone="danger" message={t.pro.client.loadError} />
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={() => void overview.refetch()}
          />
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      )}
    </Screen>
  );
}

const fieldsOf = (targets: StoredTargets | null): TargetsFormFields => ({
  kcal: targets ? String(Math.round(targets.kcal)) : '',
  proteinG: targets ? String(Math.round(targets.proteinG)) : '',
  carbsG: targets ? String(Math.round(targets.carbsG)) : '',
  fatG: targets ? String(Math.round(targets.fatG)) : '',
});

function TargetsForm({
  clientId,
  label,
  nutrition,
  limits,
  onBack,
  onStale,
}: {
  clientId: string;
  label: string;
  nutrition: ProClientNutrition;
  limits: TargetLimits;
  onBack: () => void;
  /** The API found a rule broken that the form did not: the client's data changed since it was read. */
  onStale: () => void;
}) {
  const { t, format, locale } = useI18n();
  const text = useProText();
  const now = useNow(60_000);
  const online = useOnline();
  const send = useSendProposal();
  const [fields, setFields] = useState(() => fieldsOf(nutrition.targets));
  const [note, setNote] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const k = t.pro.targetsForm;
  const e = k.errors;
  const n = (value: number) => formatNumber(value, locale);

  const parsed = parseTargetsForm(fields);
  const kcal = parsed.ok ? parsed.targets.kcal : (parsed.values.kcal ?? null);
  const bounds = kcal === null ? null : targetOverrideBounds(kcal, limits);
  const rules = parsed.ok ? checkTargetOverride(parsed.targets, limits) : {};
  const energy = parsed.ok ? macrosKcal(parsed.targets) : null;
  // With kcal out of the range the kcal field says so; the macros' range follows once it is fixed.
  const energyWrong =
    showErrors &&
    rules.macros !== undefined &&
    bounds !== null &&
    bounds.energyMinKcal <= bounds.energyMaxKcal;

  const fieldError = (key: keyof TargetsFormFields): string | null => {
    if (!showErrors) return null;
    if (!parsed.ok) {
      const code = parsed.errors[key];
      if (!code) return null;
      return code === 'required' || code === 'too_small' || code === 'too_big'
        ? e[code]
        : e.invalid_number;
    }
    if (key === 'kcal' && rules.kcal) {
      return rules.kcal === 'too_low'
        ? format(e.kcalLow, { min: n(limits.kcalMin) })
        : format(e.kcalHigh, { max: n(limits.kcalMax) });
    }
    if (key === 'proteinG' && rules.proteinG && bounds) {
      return rules.proteinG === 'too_low'
        ? format(e.proteinLow, { min: n(bounds.proteinMinG) })
        : format(e.proteinHigh, { max: n(bounds.proteinMaxG) });
    }
    if (key === 'fatG' && rules.fatG && bounds) return format(e.fatLow, { min: n(bounds.fatMinG) });
    return null;
  };
  const set = (key: keyof TargetsFormFields) => (value: string) => {
    setFields((current) => ({ ...current, [key]: value }));
    send.reset();
  };

  const submit = () => {
    setShowErrors(true);
    if (!parsed.ok || Object.keys(rules).length > 0) return;
    send.mutate(
      {
        clientId,
        body: { payload: { kind: 'targets', targets: parsed.targets }, note: note.trim() || null },
      },
      { onError: (error) => (isApiError(error, 'validation_error') ? onStale() : undefined) },
    );
  };

  if (send.isSuccess) {
    return (
      <View style={styles.gap} testID="pro-targets-sent">
        <Notice tone="success" message={format(k.sent, { label })} />
        <Button variant="secondary" label={format(k.back, { label })} onPress={onBack} />
      </View>
    );
  }

  const failure = !send.isError
    ? null
    : isApiError(send.error, 'validation_error')
      ? format(k.changed, { label })
      : isApiError(send.error, 'targets_not_allowed')
        ? k.notAllowed
        : isApiError(send.error, 'not_found')
          ? t.pro.client.gone
          : errorMessage(send.error, t);
  const current = nutrition.targets;
  const override = nutrition.targetOverride;

  return (
    <>
      <AppText>{format(k.intro, { label })}</AppText>
      {current ? (
        <View style={styles.lines} testID="pro-targets-now">
          <AppText tone="muted">
            {format(k.now, {
              kcal: n(current.kcal),
              protein: n(current.proteinG),
              carbs: n(current.carbsG),
              fat: n(current.fatG),
            })}
          </AppText>
          {override && !override.suspended ? (
            <AppText variant="caption" tone="muted">
              {override.byYou
                ? format(k.nowYours, { when: text.moment(override.setAt, now) })
                : k.nowOther}
            </AppText>
          ) : null}
        </View>
      ) : null}
      <View style={styles.form}>
        <TextField
          label={k.kcal}
          hint={format(k.range, { min: n(limits.kcalMin), max: n(limits.kcalMax) })}
          value={fields.kcal}
          onChangeText={set('kcal')}
          keyboardType="number-pad"
          maxLength={6}
          error={fieldError('kcal')}
          testID="pro-targets-kcal"
        />
        <TextField
          label={k.protein}
          hint={
            bounds
              ? format(k.proteinHint, { min: n(bounds.proteinMinG), max: n(bounds.proteinMaxG) })
              : undefined
          }
          value={fields.proteinG}
          onChangeText={set('proteinG')}
          keyboardType="number-pad"
          maxLength={5}
          error={fieldError('proteinG')}
          testID="pro-targets-protein"
        />
        <TextField
          label={k.carbs}
          hint={k.carbsHint}
          value={fields.carbsG}
          onChangeText={set('carbsG')}
          keyboardType="number-pad"
          maxLength={5}
          error={fieldError('carbsG')}
          testID="pro-targets-carbs"
        />
        <TextField
          label={k.fat}
          hint={bounds ? format(k.fatHint, { min: n(bounds.fatMinG) }) : undefined}
          value={fields.fatG}
          onChangeText={set('fatG')}
          keyboardType="number-pad"
          maxLength={5}
          error={fieldError('fatG')}
          testID="pro-targets-fat"
        />
        {energy !== null && bounds ? (
          <AppText
            variant="caption"
            tone={energyWrong ? 'danger' : 'muted'}
            accessibilityLiveRegion={energyWrong ? 'polite' : undefined}
            testID="pro-targets-energy"
          >
            {bounds.energyMinKcal > bounds.energyMaxKcal
              ? format(k.energySum, { kcal: n(energy) })
              : format(k.energy, {
                  kcal: n(energy),
                  min: n(bounds.energyMinKcal),
                  max: n(bounds.energyMaxKcal),
                })}
          </AppText>
        ) : null}
        <TextField
          label={format(k.note, { label })}
          hint={k.noteHint}
          value={note}
          onChangeText={setNote}
          maxLength={PRO_LIMITS.noteMax}
          multiline
          testID="pro-targets-note"
        />
        {failure ? <Notice tone="danger" message={failure} testID="pro-targets-error" /> : null}
        <Button
          label={k.send}
          onPress={submit}
          loading={send.isPending}
          disabled={!online}
          testID="pro-targets-send"
        />
        {!online ? (
          <AppText variant="caption" tone="muted">
            {k.offline}
          </AppText>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  lines: { gap: tokens.space.xs },
  form: { gap: tokens.space.md },
});
