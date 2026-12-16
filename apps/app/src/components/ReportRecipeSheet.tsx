import { isApiError } from '@pt/api-client';
import { COMMUNITY_LIMITS, ReportReasonSchema, type ReportReason } from '@pt/contracts';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useReportRecipe } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { AppText } from './AppText';
import { Button } from './Button';
import { ChoiceGroup } from './ChoiceGroup';
import { Notice } from './Notice';
import { Screen } from './Screen';
import { TextField } from './TextField';

interface ReportRecipeSheetProps {
  recipeId: string;
  recipeName: string;
  /** Sent, or already sent from another device: the recipe is hidden for the user (AC11). */
  onDone: () => void;
  onCancel: () => void;
}

/**
 * "Denunciar" a community recipe (spec 026 AC11): a reason and an optional note, sent once. The author
 * never learns who reported it. Needs a connection.
 */
export function ReportRecipeSheet({
  recipeId,
  recipeName,
  onDone,
  onCancel,
}: ReportRecipeSheetProps) {
  const { t, format } = useI18n();
  const online = useOnline();
  const report = useReportRecipe();
  const r = t.community.report;
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);

  const submit = () => {
    if (!reason) return setReasonError(r.reasonRequired);
    const trimmed = note.trim();
    report.mutate(
      { id: recipeId, request: { reason, note: trimmed === '' ? null : trimmed } },
      {
        onSuccess: onDone,
        // Reported from another device: it is hidden all the same.
        onError: (error) => {
          if (isApiError(error, 'already_reported')) onDone();
        },
      },
    );
  };

  return (
    <Screen
      testID="report-sheet"
      footer={
        <>
          {!online ? (
            <AppText tone="muted" testID="report-offline">
              {r.offline}
            </AppText>
          ) : null}
          <Button
            variant="danger"
            label={r.submit}
            onPress={submit}
            loading={report.isPending}
            disabled={!online || report.isPending}
            testID="report-submit"
          />
          <Button variant="ghost" label={r.cancel} onPress={onCancel} testID="report-cancel" />
        </>
      }
    >
      <AppText variant="title" accessibilityRole="header">
        {r.title}
      </AppText>
      <AppText tone="muted">{format(r.text, { name: recipeName })}</AppText>
      <ChoiceGroup<ReportReason>
        label={r.reason}
        options={ReportReasonSchema.options.map((value) => ({
          value,
          label: r.reasons[value],
          description: r.reasonHints[value],
        }))}
        value={reason}
        onChange={(value) => {
          setReason(value);
          setReasonError(null);
          report.reset();
        }}
        layout="list"
        error={reasonError}
        testID="report-reason"
      />
      <TextField
        label={r.note}
        hint={r.noteHint}
        value={note}
        onChangeText={(text) => {
          setNote(text);
          report.reset();
        }}
        multiline
        maxLength={COMMUNITY_LIMITS.reportNoteMax}
        inputStyle={styles.note}
        testID="report-note"
      />
      {report.error && !isApiError(report.error, 'already_reported') ? (
        <Notice tone="danger" message={errorMessage(report.error, t)} testID="report-error" />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  note: { minHeight: 88, textAlignVertical: 'top' },
});
