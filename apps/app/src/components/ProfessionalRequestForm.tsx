import {
  PRO_LIMITS,
  ProfessionSchema,
  ProfessionalRequestSchema,
  type Profession,
  type ProfessionalProfile,
  type ProfessionalRequest,
} from '@pt/contracts';
import { sortScopes } from '@pt/core';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useRequestProfessional } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { AppText } from './AppText';
import { Button } from './Button';
import { Notice } from './Notice';
import { TextField } from './TextField';
import { ToggleChips } from './ToggleChips';

type Field = 'professions' | 'fullName' | 'registryBody';

/** The fields the schema refused, by the first part of each issue's path. */
function invalidFields(request: unknown): Set<Field> {
  const parsed = ProfessionalRequestSchema.safeParse(request);
  if (parsed.success) return new Set();
  return new Set(
    parsed.error.issues
      .map((issue) => issue.path[0])
      .filter((key): key is Field =>
        ['professions', 'fullName', 'registryBody'].includes(String(key)),
      ),
  );
}

/**
 * "Soy nutricionista o entrenador" (spec 022 AC1): the professions, the full name, the registering
 * body and number when there is one, and the country (Spain only in the beta). After a rejection the
 * form starts from what was sent (AC2). Sending needs a connection (D19).
 */
export function ProfessionalRequestForm({ previous }: { previous: ProfessionalProfile | null }) {
  const { t } = useI18n();
  const r = t.pro.request;
  const online = useOnline();
  const send = useRequestProfessional();
  const [professions, setProfessions] = useState<Profession[]>(previous?.professions ?? []);
  const [fullName, setFullName] = useState(previous?.fullName ?? '');
  const [registryBody, setRegistryBody] = useState(previous?.registryBody ?? '');
  const [registryNumber, setRegistryNumber] = useState(previous?.registryNumber ?? '');
  const [showErrors, setShowErrors] = useState(false);

  const request: ProfessionalRequest = {
    professions: sortScopes(professions),
    fullName: fullName.trim(),
    registryBody: registryBody.trim() || null,
    registryNumber: registryNumber.trim() || null,
    country: 'ES',
  };
  const invalid = showErrors ? invalidFields(request) : new Set<Field>();

  const submit = () => {
    const parsed = ProfessionalRequestSchema.safeParse(request);
    if (!parsed.success) {
      setShowErrors(true);
      return;
    }
    send.mutate(parsed.data);
  };

  const toggle = (value: Profession) =>
    setProfessions((current) =>
      current.includes(value) ? current.filter((p) => p !== value) : [...current, value],
    );

  return (
    <View style={styles.form} testID="pro-request-form">
      <ToggleChips
        label={r.professions}
        options={ProfessionSchema.options.map((value) => ({
          value,
          label: t.pro.professions[value],
        }))}
        selected={professions}
        onToggle={toggle}
        error={invalid.has('professions') ? r.errors.professions : null}
        testID="pro-request-professions"
      />
      <TextField
        label={r.fullName}
        hint={r.fullNameHint}
        value={fullName}
        onChangeText={setFullName}
        maxLength={PRO_LIMITS.fullNameMax}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        error={invalid.has('fullName') ? r.errors.fullName : null}
        testID="pro-request-full-name"
      />
      <TextField
        label={r.registryBody}
        hint={r.registryBodyHint}
        value={registryBody}
        onChangeText={setRegistryBody}
        maxLength={PRO_LIMITS.registryBodyMax}
        error={invalid.has('registryBody') ? r.errors.registryBody : null}
        testID="pro-request-registry-body"
      />
      <TextField
        label={r.registryNumber}
        value={registryNumber}
        onChangeText={setRegistryNumber}
        maxLength={PRO_LIMITS.registryNumberMax}
        autoCapitalize="characters"
        autoCorrect={false}
        testID="pro-request-registry-number"
      />
      <View style={styles.country}>
        <AppText variant="label">{r.country}</AppText>
        <AppText tone="muted" testID="pro-request-country">
          {r.countryValue}
        </AppText>
      </View>
      {send.isError ? (
        <Notice tone="danger" message={errorMessage(send.error, t)} testID="pro-request-error" />
      ) : null}
      <Button
        label={r.send}
        onPress={submit}
        loading={send.isPending}
        disabled={!online}
        testID="pro-request-send"
      />
      {!online ? (
        <AppText variant="caption" tone="muted" testID="pro-request-offline">
          {r.offline}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: tokens.space.md },
  country: { gap: tokens.space.xs },
});
