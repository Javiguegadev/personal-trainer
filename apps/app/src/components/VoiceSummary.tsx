import type { Units, VoiceOperation } from '@pt/contracts';
import { formatNumber, groupVoiceOperations, voiceRecipeNutrition } from '@pt/core';
import { tokens } from '@pt/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useVoiceText, type VoiceLine } from '@/hooks/useVoiceText';
import {
  chooseVoiceCandidate,
  confirmVoiceRecipe,
  removeVoiceMealItem,
  removeVoiceRow,
  type VoiceChoice,
  type VoiceRecipeConfirmation,
  type VoiceSummary,
  type VoiceSummaryRow,
} from '@/lib/voiceDraft';
import { AppText } from './AppText';
import { Button } from './Button';
import { Notice } from './Notice';

type Text = ReturnType<typeof useVoiceText>;

/** The line "Editar" was tapped on: an operation, or one food of a meal (`index`). */
export interface VoiceEditTarget {
  key: string;
  index: number | null;
}

/**
 * Whether a line has "Editar" (AC15, D9): a meal's foods each have their own; a change of an item
 * whose food is known, and a change of a logged session. Deletes have only "Quitar".
 */
function editable(op: VoiceOperation): boolean {
  switch (op.kind) {
    case 'edit_meal_item':
    case 'edit_planned_meal':
      return op.food !== null;
    case 'edit_workout':
    case 'edit_activity':
    case 'create_recipe':
    case 'edit_routine':
    case 'edit_week':
    case 'log_workout':
    case 'log_activity':
    case 'plan_workout':
    case 'plan_activity':
    case 'edit_planned_workout':
      return true;
    default:
      return false;
  }
}

/**
 * The summary of a command (spec 021 AC15): one card per operation, grouped by day, each with
 * "Quitar" (a meal's foods one by one); then the "¿Cuál?" choices (AC9), the recipe questions (AC8)
 * and what was left out ("No he podido", AC14). Pain said in the command adds the referral line.
 */
export function VoiceSummaryView({
  summary,
  today,
  units,
  hideNumbers,
  onEdit,
}: {
  summary: VoiceSummary;
  today: string;
  units: Units;
  hideNumbers: boolean;
  onEdit: (target: VoiceEditTarget) => void;
}) {
  const { t, format } = useI18n();
  const s = t.voice.command.summary;
  const text = useVoiceText({ today, units, hideNumbers });
  const groups = groupVoiceOperations(summary.rows, (row) => row.op);
  return (
    <View style={styles.summary} testID="voice-summary">
      {summary.rows.length > 0 ? (
        <AppText variant="label" accessibilityRole="header">
          {s.title}
        </AppText>
      ) : null}
      {summary.painMentioned ? (
        <Notice tone="info" message={t.assistant.notices.pain} testID="voice-pain" />
      ) : null}
      {groups.map((group) => (
        <View key={group.key} style={styles.group} testID={`voice-group-${group.key}`}>
          <AppText variant="caption" tone="muted" accessibilityRole="header">
            {group.date === null
              ? text.section(group.section === 'day' ? 'recipes' : group.section)
              : text.day(group.date)}
          </AppText>
          {group.items.map((row) => (
            <OperationCard
              key={row.key}
              row={row}
              text={text}
              confirmed={summary.confirmed[row.key] ?? []}
              onEdit={onEdit}
            />
          ))}
        </View>
      ))}
      {summary.choices.map((choice) => (
        <ChoiceCard key={choice.key} choice={choice} text={text} />
      ))}
      {summary.dropped.length > 0 ? (
        <Notice tone="warning" title={s.droppedTitle} testID="voice-dropped">
          {summary.dropped.map((d, i) => (
            <AppText key={i} testID={`voice-dropped-${d.reason}`}>
              {format(s.dropped, { mention: d.mention, reason: s.dropReasons[d.reason] })}
            </AppText>
          ))}
        </Notice>
      ) : null}
    </View>
  );
}

/** One operation: its heading, its line or its foods, "Editar" and "Quitar". */
function OperationCard({
  row,
  text,
  confirmed,
  onEdit,
}: {
  row: VoiceSummaryRow;
  text: Text;
  confirmed: readonly VoiceRecipeConfirmation[];
  onEdit: (target: VoiceEditTarget) => void;
}) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const s = t.voice.command.summary;
  const { op, key } = row;
  const shown = text.operation(op);
  const meal = op.kind === 'log_meal_items' || op.kind === 'plan_meal_items';
  const name = shown.line?.text ?? shown.title;
  return (
    <View
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID={`voice-op-${op.kind}`}
    >
      <View style={styles.row}>
        <AppText variant="caption" tone="muted" style={styles.flex}>
          {shown.title}
        </AppText>
        {meal ? null : (
          <>
            {editable(op) ? (
              <Button
                variant="ghost"
                label={s.edit}
                accessibilityLabel={format(s.editA11y, { what: name })}
                onPress={() => onEdit({ key, index: null })}
                testID="voice-op-edit"
              />
            ) : null}
            <Button
              variant="ghost"
              label={s.remove}
              accessibilityLabel={format(s.removeA11y, { what: name })}
              onPress={() => removeVoiceRow(key)}
              testID="voice-op-remove"
            />
          </>
        )}
      </View>
      {shown.line ? <LineText line={shown.line} testID="voice-op-line" strong /> : null}
      {shown.sub.map((sub, index) =>
        meal ? (
          // A food's name keeps the whole width: its buttons go under it.
          <View key={index} style={styles.food} testID="voice-item">
            <LineText line={sub} testID="voice-op-sub" strong />
            <View style={styles.itemActions}>
              <Button
                variant="ghost"
                label={s.edit}
                accessibilityLabel={format(s.editA11y, { what: sub.text })}
                onPress={() => onEdit({ key, index })}
                testID="voice-item-edit"
              />
              <Button
                variant="ghost"
                label={s.remove}
                accessibilityLabel={format(s.removeA11y, { what: sub.text })}
                onPress={() => removeVoiceMealItem(key, index)}
                testID="voice-item-remove"
              />
            </View>
          </View>
        ) : (
          <LineText key={index} line={sub} testID="voice-op-sub" strong={false} />
        ),
      )}
      {op.kind === 'create_recipe' ? (
        <RecipeChecks op={op} rowKey={key} confirmed={confirmed} />
      ) : null}
    </View>
  );
}

/** A line: its text, its detail, and «estimada» or «Revisa» in words, not only in colour. */
function LineText({ line, testID, strong }: { line: VoiceLine; testID: string; strong: boolean }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const s = t.voice.command.summary;
  return (
    <View style={styles.line} testID={testID}>
      <AppText variant={strong ? 'label' : 'body'}>{line.text}</AppText>
      {line.detail || line.assumed || line.review ? (
        <View style={styles.detail}>
          {line.detail ? (
            <AppText variant="caption" tone="muted">
              {line.detail}
            </AppText>
          ) : null}
          {line.review ? (
            <AppText
              variant="caption"
              style={[
                styles.flag,
                { color: colors.warning, backgroundColor: colors.warningSurface },
              ]}
              testID="voice-flag-review"
            >
              {s.review}
            </AppText>
          ) : line.assumed ? (
            <AppText
              variant="caption"
              tone="muted"
              style={[styles.flag, { backgroundColor: colors.surfaceMuted }]}
              testID="voice-flag-assumed"
            >
              {s.assumed}
            </AppText>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const PROBLEM_TEXT = {
  too_concentrated: 'tooConcentrated',
  serving_too_large: 'servingTooLarge',
  serving_too_small: 'servingTooSmall',
} as const;

/**
 * A recipe's blocking problems and its questions (AC8, spec 020 AC12): "Confirmar" waits until each
 * question is answered "Es correcto" and the problems are gone (by editing or removing the recipe).
 */
function RecipeChecks({
  op,
  rowKey,
  confirmed,
}: {
  op: Extract<VoiceOperation, { kind: 'create_recipe' }>;
  rowKey: string;
  confirmed: readonly VoiceRecipeConfirmation[];
}) {
  const { t, format, locale } = useI18n();
  const r = t.food.recipe;
  const s = t.voice.command.summary;
  const open = op.confirmations.filter((c) => !confirmed.includes(c));
  if (op.problems.length === 0 && open.length === 0) return null;
  const values = voiceRecipeNutrition(op);
  return (
    <View style={styles.group}>
      {op.problems.map((problem) => (
        <Notice
          key={problem}
          tone="danger"
          message={r[PROBLEM_TEXT[problem]]}
          testID={`voice-recipe-problem-${problem}`}
        />
      ))}
      {open.map((confirmation) => (
        <Notice
          key={confirmation}
          tone="warning"
          title={confirmation === 'oil' ? r.confirmOilTitle : r.confirmTitle}
          message={
            confirmation === 'oil'
              ? r.confirmOil
              : format(r.confirmTotal, {
                  total: formatNumber(values.total, locale, 1),
                  sum: formatNumber(values.ingredientSum, locale, 1),
                  unit: op.unit,
                })
          }
          testID={`voice-recipe-confirm-${confirmation}`}
        >
          <View style={styles.actions}>
            <Button
              variant="secondary"
              label={s.recipeConfirmYes}
              onPress={() => confirmVoiceRecipe(rowKey, confirmation)}
              testID={`voice-recipe-yes-${confirmation}`}
            />
          </View>
        </Notice>
      ))}
    </View>
  );
}

/** "¿Cuál?" (AC9): the items the words fit, one tap each, or "Ninguno". Never a guess. */
function ChoiceCard({ choice, text }: { choice: VoiceChoice; text: Text }) {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const s = t.voice.command.summary;
  return (
    <Notice tone="info" title={s.choose} testID="voice-choice">
      <View style={styles.group}>
        <AppText>{format(s.chooseHint, { mention: choice.candidates.mention })}</AppText>
        {choice.candidates.options.map((option, index) => {
          const shown = text.operation(option);
          const line = shown.line ?? shown.sub[0];
          const day = optionDay(option);
          return (
            <Pressable
              key={index}
              accessibilityRole="button"
              onPress={() => chooseVoiceCandidate(choice.key, index)}
              style={({ pressed }) => [
                styles.option,
                { borderColor: colors.border, backgroundColor: colors.surface },
                pressed && styles.pressed,
              ]}
              testID={`voice-choice-option-${index}`}
            >
              <AppText variant="label">{line?.text ?? shown.title}</AppText>
              <AppText variant="caption" tone="muted">
                {[day ? text.day(day) : null, shown.title, line?.detail]
                  .filter(Boolean)
                  .join(' · ')}
              </AppText>
            </Pressable>
          );
        })}
        <View style={styles.actions}>
          <Button
            variant="ghost"
            label={s.none}
            onPress={() => chooseVoiceCandidate(choice.key, null)}
            testID="voice-choice-none"
          />
        </View>
      </View>
    </Notice>
  );
}

/** The day of an option, to tell apart two coffees of different days. */
function optionDay(op: VoiceOperation): string | null {
  return 'before' in op && 'localDate' in op.before ? op.before.localDate : null;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  summary: { gap: tokens.space.md },
  group: { gap: tokens.space.sm },
  card: {
    gap: tokens.space.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: tokens.radius.md,
    paddingLeft: tokens.space.md,
    paddingRight: tokens.space.xs,
    paddingVertical: tokens.space.sm,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  food: { gap: 0 },
  itemActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: tokens.space.xs },
  line: { gap: 2, paddingRight: tokens.space.sm },
  detail: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.space.sm },
  flag: {
    borderRadius: tokens.radius.sm,
    paddingHorizontal: tokens.space.xs,
    overflow: 'hidden',
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
  option: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: tokens.radius.md,
    padding: tokens.space.sm,
    minHeight: tokens.layout.minTouchTarget,
    justifyContent: 'center',
  },
  pressed: { opacity: 0.85 },
});
