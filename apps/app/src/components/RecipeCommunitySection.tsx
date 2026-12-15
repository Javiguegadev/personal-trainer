import type { RecipePublicationState } from '@pt/api-client';
import { formatNumber } from '@pt/core';
import { tokens } from '@pt/ui';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useTheme } from '@/hooks/useTheme';
import { useWithdrawRecipe } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { AppText } from './AppText';
import { Button } from './Button';
import { Notice } from './Notice';

interface RecipeCommunitySectionProps {
  recipeId: string;
  /** The recipe's publication, read with the recipe (D19); undefined while it loads. */
  state: RecipePublicationState | undefined;
  loadFailed: boolean;
  onRetry: () => void;
  /** Why "Publicar" cannot open now (unsaved changes, too few ingredients…), or null. */
  blocker: string | null;
  /** Opens the "Publicar en la comunidad" sheet. */
  onPublish: () => void;
}

/**
 * "En la comunidad" on the recipe screen (spec 026 AC1, AC3, AC12, AC13): "Publicar en la comunidad",
 * or the state of the publication ("Publicada" with its stars and saves, "En revisión", "Retirada por
 * moderación: …"), "Cambiar la publicación" and "Retirar de la comunidad" with a confirmation. The
 * writes need a connection.
 */
export function RecipeCommunitySection({
  recipeId,
  state,
  loadFailed,
  onRetry,
  blocker,
  onPublish,
}: RecipeCommunitySectionProps) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const online = useOnline();
  const withdraw = useWithdrawRecipe();
  const [confirming, setConfirming] = useState(false);
  const [withdrawn, setWithdrawn] = useState(false);
  const c = t.community;

  const header = (
    <AppText variant="label" accessibilityRole="header">
      {c.section}
    </AppText>
  );
  if (!state) {
    return (
      <View style={styles.section} testID="recipe-community">
        {header}
        {loadFailed ? (
          <>
            <AppText tone="muted">{c.loadError}</AppText>
            <Button
              variant="ghost"
              label={t.common.retry}
              onPress={onRetry}
              testID="recipe-community-retry"
            />
          </>
        ) : null}
      </View>
    );
  }

  const { publication } = state;
  const blockedLine = blocker ? (
    <AppText tone="muted" testID="recipe-publish-blocked">
      {blocker}
    </AppText>
  ) : null;
  const offlineLine = !online ? (
    <AppText tone="muted" testID="recipe-community-offline">
      {c.offline}
    </AppText>
  ) : null;

  if (!publication) {
    return (
      <View style={styles.section} testID="recipe-community">
        {header}
        {withdrawn ? (
          <Notice tone="success" message={c.withdrawn} testID="recipe-withdrawn" />
        ) : null}
        <AppText tone="muted">{c.publishText}</AppText>
        {blockedLine}
        {offlineLine}
        <Button
          variant="secondary"
          label={c.publish}
          onPress={onPublish}
          disabled={blocker !== null || !online}
          testID="recipe-publish"
        />
      </View>
    );
  }

  const { status, rating, saveCount } = publication;
  const ratings =
    rating.mean === null || rating.count === 0
      ? c.ratingNone
      : format(c.rating, {
          mean: formatNumber(rating.mean, locale, 1),
          count:
            rating.count === 1
              ? c.ratingsOne
              : format(c.ratingsOther, { count: formatNumber(rating.count, locale) }),
        });
  const saves =
    saveCount === 0
      ? c.savesNone
      : saveCount === 1
        ? c.savesOne
        : format(c.savesOther, { count: formatNumber(saveCount, locale) });

  const runWithdraw = () => {
    withdraw.mutate(recipeId, {
      onSuccess: () => {
        setConfirming(false);
        setWithdrawn(true);
      },
    });
  };

  return (
    <View style={styles.section} testID="recipe-community">
      {header}
      <View
        style={[styles.state, { backgroundColor: colors.surface, borderColor: colors.border }]}
        testID={`recipe-community-${status}`}
      >
        <AppText weight="bold" testID="recipe-community-status">
          {status === 'removed' && publication.removedReason
            ? format(c.removedText, { reason: publication.removedReason })
            : c.status[status]}
        </AppText>
        {status === 'published' ? (
          <>
            <AppText tone="muted">{c.publishedText}</AppText>
            <AppText testID="recipe-community-stats">{`${ratings} · ${saves}`}</AppText>
          </>
        ) : (
          <AppText tone="muted">{status === 'in_review' ? c.inReviewText : c.removedAgain}</AppText>
        )}
      </View>
      {blockedLine}
      {offlineLine}
      <Button
        variant="secondary"
        label={status === 'removed' ? c.publishAgain : c.editPublication}
        onPress={onPublish}
        disabled={blocker !== null || !online}
        testID="recipe-publish"
      />
      {confirming ? (
        <Notice
          tone="warning"
          title={c.withdrawTitle}
          message={c.withdrawText}
          testID="recipe-withdraw-confirm"
        >
          {withdraw.error ? (
            <AppText tone="danger" role="alert" testID="recipe-withdraw-error">
              {errorMessage(withdraw.error, t)}
            </AppText>
          ) : null}
          <Button
            variant="danger"
            label={c.withdrawConfirm}
            onPress={runWithdraw}
            loading={withdraw.isPending}
            disabled={!online || withdraw.isPending}
            testID="recipe-withdraw-yes"
          />
          <Button
            variant="ghost"
            label={c.withdrawCancel}
            onPress={() => {
              setConfirming(false);
              withdraw.reset();
            }}
            testID="recipe-withdraw-no"
          />
        </Notice>
      ) : (
        <Button
          variant="ghost"
          label={c.withdraw}
          onPress={() => setConfirming(true)}
          disabled={!online}
          testID="recipe-withdraw"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: tokens.space.sm },
  state: {
    borderWidth: 1,
    borderRadius: tokens.radius.lg,
    padding: tokens.space.md,
    gap: tokens.space.xs,
  },
});
