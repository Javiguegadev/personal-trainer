import type { Memory, MemoryPattern, MemoryPointerTarget } from '@pt/contracts';
import { tokens } from '@pt/ui';
import { useRouter, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useToday } from '@/hooks/useToday';
import { useMemoryActions } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { deviceTimeZone, patternText } from '@/lib/memory';
import { AppText } from './AppText';
import { Button } from './Button';
import { MemoryTextForm } from './MemoryTextForm';
import { Notice } from './Notice';

/**
 * "¿Quieres que lo recuerde?" (spec 032 AC1, AC8): the text with "Recordar", "Editar" and "No
 * recordar". Nothing is used before "Recordar". Offline the actions are disabled (AC13).
 */
function ProposalFrame({
  text,
  source,
  saving,
  error,
  onRemember,
  onDismiss,
  onReset,
  testID,
}: {
  text: string;
  /** Where it came from ("De tus registros"); left out under the sentence itself. */
  source?: string | undefined;
  saving: boolean;
  error: unknown;
  onRemember: (text: string) => void;
  onDismiss: () => void;
  onReset: () => void;
  testID: string;
}) {
  const { t, format } = useI18n();
  const online = useOnline();
  const [editing, setEditing] = useState(false);
  const m = t.memory;
  return (
    <Notice tone="info" title={m.ask} testID={testID}>
      {editing ? (
        <MemoryTextForm
          initial={text}
          saving={saving}
          error={error}
          onSave={onRemember}
          onCancel={() => {
            onReset();
            setEditing(false);
          }}
          onChange={onReset}
        />
      ) : (
        <>
          <AppText testID="memory-proposal-text">{text}</AppText>
          {source ? (
            <AppText variant="caption" tone="muted">
              {source}
            </AppText>
          ) : null}
          {error ? (
            <AppText variant="caption" tone="danger" role="alert" testID="memory-error">
              {errorMessage(error, t)}
            </AppText>
          ) : null}
          <View style={styles.actions}>
            <Button
              label={m.remember}
              accessibilityLabel={format(m.rememberA11y, { text })}
              onPress={() => onRemember(text)}
              loading={saving}
              disabled={!online}
              testID="memory-remember"
            />
            <Button
              variant="secondary"
              label={m.edit}
              accessibilityLabel={format(m.editA11y, { text })}
              onPress={() => setEditing(true)}
              disabled={!online || saving}
              testID="memory-edit"
            />
            <Button
              variant="ghost"
              label={m.dismiss}
              accessibilityLabel={format(m.dismissA11y, { text })}
              onPress={onDismiss}
              disabled={!online || saving}
              testID="memory-dismiss"
            />
          </View>
          {online ? null : (
            <AppText variant="caption" tone="muted">
              {t.aboutMe.needsConnection}
            </AppText>
          )}
        </>
      )}
    </Notice>
  );
}

/** A proposal found in a sentence. `onDecided`: once the API stored the answer. */
export function MemoryProposalCard({
  memory,
  showSource = false,
  onDecided,
}: {
  memory: Memory;
  showSource?: boolean;
  onDecided?: (remembered: boolean) => void;
}) {
  const { t } = useI18n();
  const { decide } = useMemoryActions();
  const { id } = memory;
  return (
    <ProposalFrame
      text={memory.text}
      source={showSource ? t.memory.sources[memory.source] : undefined}
      saving={decide.isPending}
      error={decide.error}
      onRemember={(text) =>
        decide.mutate(
          { id, decision: 'remember', ...(text === memory.text ? {} : { text }) },
          { onSuccess: () => onDecided?.(true) },
        )
      }
      onDismiss={() =>
        decide.mutate({ id, decision: 'dismiss' }, { onSuccess: () => onDecided?.(false) })
      }
      onReset={decide.reset}
      testID="memory-proposal"
    />
  );
}

/**
 * A habit of the logs (AC5): a proposal with the app's wording, or, for the gym days, a pointer to
 * "Mi semana", which plans with them.
 */
export function MemoryPatternCard({ pattern }: { pattern: MemoryPattern }) {
  const { t, locale } = useI18n();
  const today = useToday();
  const online = useOnline();
  const { decidePattern } = useMemoryActions();
  const text = patternText(pattern, t, locale);
  const context = { patternKey: pattern.key, today, timeZone: deviceTimeZone() };
  const dismiss = () => decidePattern.mutate({ ...context, decision: 'dismiss' });
  if (pattern.kind === 'training_days') {
    return (
      <PointerFrame target="week" text={text} error={decidePattern.error}>
        <Button
          variant="ghost"
          label={t.memory.notNow}
          onPress={dismiss}
          loading={decidePattern.isPending}
          disabled={!online}
          testID="memory-pointer-dismiss"
        />
      </PointerFrame>
    );
  }
  return (
    <ProposalFrame
      text={text}
      source={t.memory.sources.pattern}
      saving={decidePattern.isPending}
      error={decidePattern.error}
      onRemember={(edited) =>
        decidePattern.mutate({ ...context, decision: 'remember', text: edited })
      }
      onDismiss={dismiss}
      onReset={decidePattern.reset}
      testID={`memory-pattern-${pattern.kind}`}
    />
  );
}

const POINTER_HREF: Record<MemoryPointerTarget, Href> = {
  dislikes: '/settings/profile',
  profile: '/settings/profile',
  week: '/settings/week',
};

/**
 * "Esto se guarda en…" (AC4): the fact has a field that the app's rules obey. The button opens its
 * screen; nothing is written by itself, and nothing the user wrote is repeated.
 */
export function MemoryPointerCard({ target }: { target: MemoryPointerTarget }) {
  return <PointerFrame target={target} />;
}

function PointerFrame({
  target,
  text,
  error,
  children,
}: {
  target: MemoryPointerTarget;
  text?: string;
  error?: unknown;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const p = t.memory.pointers[target];
  return (
    <Notice tone="info" message={text ?? p.text} testID={`memory-pointer-${target}`}>
      {error ? (
        <AppText variant="caption" tone="danger" role="alert">
          {errorMessage(error, t)}
        </AppText>
      ) : null}
      <View style={styles.actions}>
        <Button
          variant="secondary"
          label={p.open}
          onPress={() => router.push(POINTER_HREF[target])}
          testID={`memory-pointer-${target}-open`}
        />
        {children}
      </View>
    </Notice>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
