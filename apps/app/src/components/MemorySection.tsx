import {
  MEMORY_LIMITS,
  MemoryCategorySchema,
  type Memory,
  type MemoryListResponse,
  type SafetyFlag,
} from '@pt/contracts';
import { formatShortDate, toLocalIsoDate } from '@pt/core';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import type { useDeferredMemoryDelete } from '@/hooks/useDeferredMemoryDelete';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useMemories, useMemoryActions } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { deviceTimeZone } from '@/lib/memory';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { Checkbox } from './Checkbox';
import { MemoryPatternCard, MemoryProposalCard } from './MemoryProposalCard';
import { MemoryTextForm } from './MemoryTextForm';
import { Notice } from './Notice';

type Deletion = ReturnType<typeof useDeferredMemoryDelete>;

/**
 * "Lo que recuerdo" in "Lo que sé de ti" (spec 032 AC7–AC13): what waits for an answer first, then the
 * confirmed memories by category with their origin and date, the switch and "Borrar todo". The last
 * list shows offline, with every action disabled. The undo of a delete is in the screen's footer.
 */
export function MemorySection({
  flags,
  deletion,
}: {
  flags: readonly SafetyFlag[];
  deletion: Deletion;
}) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const today = useToday();
  const memories = useMemories(today, deviceTimeZone());
  const m = t.memory;
  return (
    <Card title={m.title} testID="memory-section">
      {memories.data ? (
        <MemoryList list={memories.data} flags={flags} deletion={deletion} />
      ) : memories.isPending && !memories.isPaused ? (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      ) : (
        <>
          <Notice tone="danger" message={m.loadError} testID="memory-load-error" />
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={() => void memories.refetch()}
          />
        </>
      )}
    </Card>
  );
}

function MemoryList({
  list,
  flags,
  deletion,
}: {
  list: MemoryListResponse;
  flags: readonly SafetyFlag[];
  deletion: Deletion;
}) {
  const { t, format } = useI18n();
  const online = useOnline();
  const { settings, removeAll } = useMemoryActions();
  const [confirm, setConfirm] = useState(false);
  const m = t.memory;
  const active = list.active.filter((memory) => !deletion.isDeleted(memory.id));
  const groups = MemoryCategorySchema.options
    .map((category) => ({ category, rows: active.filter((row) => row.category === category) }))
    .filter((group) => group.rows.length > 0);
  const empty =
    list.proposals.length === 0 && list.patterns.length === 0 && list.active.length === 0;
  const foodPaused = flags.includes('ed_soft_stop') || flags.includes('pregnancy');
  const failed = settings.error ?? removeAll.error ?? deletion.error;
  return (
    <View style={styles.list}>
      <Checkbox
        label={m.useIt}
        checked={list.enabled}
        onChange={(enabled) => {
          if (online && !settings.isPending) settings.mutate({ enabled });
        }}
        testID="memory-enabled"
      />
      <AppText variant="caption" tone="muted" testID="memory-note">
        {list.enabled ? m.note : m.paused}
      </AppText>
      {empty ? (
        <AppText tone="muted" testID="memory-empty">
          {m.empty}
        </AppText>
      ) : null}
      {list.proposals.map((memory) => (
        <MemoryProposalCard key={memory.id} memory={memory} showSource />
      ))}
      {list.patterns.map((pattern) => (
        <MemoryPatternCard key={pattern.key} pattern={pattern} />
      ))}
      {list.active.length >= MEMORY_LIMITS.activeMax ? (
        <Notice
          tone="info"
          message={format(m.full, { max: MEMORY_LIMITS.activeMax })}
          testID="memory-full"
        />
      ) : null}
      {groups.map(({ category, rows }) => (
        <View key={category} style={styles.group} testID={`memory-group-${category}`}>
          <AppText variant="label" weight="bold" accessibilityRole="header">
            {m.categories[category]}
          </AppText>
          {category === 'food' && foodPaused ? (
            <AppText variant="caption" tone="muted" testID="memory-food-paused">
              {m.foodPaused}
            </AppText>
          ) : null}
          {rows.map((memory) => (
            <MemoryRow
              key={memory.id}
              memory={memory}
              onDelete={() => deletion.request(memory)}
              online={online}
            />
          ))}
        </View>
      ))}
      {failed ? (
        <Notice tone="danger" message={errorMessage(failed, t)} testID="memory-action-error" />
      ) : null}
      {confirm ? (
        <Notice tone="warning" message={m.deleteAllConfirm} testID="memory-delete-all-confirm">
          <View style={styles.actions}>
            <Button
              variant="danger"
              label={m.deleteAllYes}
              onPress={() => {
                deletion.undo();
                removeAll.mutate(undefined, { onSuccess: () => setConfirm(false) });
              }}
              loading={removeAll.isPending}
              disabled={!online}
              testID="memory-delete-all-yes"
            />
            <Button variant="ghost" label={m.cancel} onPress={() => setConfirm(false)} />
          </View>
        </Notice>
      ) : (
        <View style={styles.actions}>
          <Button
            variant="ghost"
            label={m.deleteAll}
            onPress={() => setConfirm(true)}
            disabled={!online}
            testID="memory-delete-all"
          />
        </View>
      )}
      {online ? null : (
        <AppText variant="caption" tone="muted" testID="memory-offline">
          {t.aboutMe.needsConnection}
        </AppText>
      )}
    </View>
  );
}

function MemoryRow({
  memory,
  onDelete,
  online,
}: {
  memory: Memory;
  onDelete: () => void;
  online: boolean;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const { update } = useMemoryActions();
  const [editing, setEditing] = useState(false);
  const m = t.memory;
  const day = formatShortDate(
    toLocalIsoDate(new Date(memory.decidedAt ?? memory.createdAt)),
    locale,
  );
  return (
    <View style={[styles.row, { borderTopColor: colors.border }]} testID={`memory-${memory.id}`}>
      {editing ? (
        <MemoryTextForm
          initial={memory.text}
          saving={update.isPending}
          error={update.error}
          onSave={(text) =>
            text === memory.text
              ? setEditing(false)
              : update.mutate({ id: memory.id, text }, { onSuccess: () => setEditing(false) })
          }
          onCancel={() => {
            update.reset();
            setEditing(false);
          }}
          onChange={update.reset}
        />
      ) : (
        <>
          <AppText testID="memory-row-text">{memory.text}</AppText>
          <AppText variant="caption" tone="muted">
            {format(m.origin, { source: m.sources[memory.source], day })}
          </AppText>
          <View style={[styles.actions, styles.rowActions]}>
            <Button
              variant="ghost"
              label={m.edit}
              accessibilityLabel={format(m.editA11y, { text: memory.text })}
              onPress={() => setEditing(true)}
              disabled={!online}
              testID="memory-row-edit"
            />
            <Button
              variant="ghost"
              label={m.delete}
              accessibilityLabel={format(m.deleteA11y, { text: memory.text })}
              onPress={onDelete}
              disabled={!online}
              testID="memory-row-delete"
            />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: tokens.space.md },
  group: { gap: tokens.space.sm },
  row: { gap: 2, paddingTop: tokens.space.sm, borderTopWidth: StyleSheet.hairlineWidth },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
  rowActions: { marginLeft: -tokens.space.md },
});
