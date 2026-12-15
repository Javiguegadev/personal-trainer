import type { CommunityRecipeCard as Card, SafetyFlag } from '@pt/contracts';
import { allergenNames, formatList, formatNumber, visibleBenefits } from '@pt/core';
import { tokens } from '@pt/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCommunityText } from '@/hooks/useCommunityText';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { AppText } from './AppText';
import { Button } from './Button';

interface CommunityRecipeCardProps {
  card: Card;
  /** The food log's rule for the kcal and protein (AC14). */
  showNumbers: boolean;
  safetyFlags: readonly SafetyFlag[];
  /** Opens the recipe or the dish; without it the card is not a button. */
  onOpen?: () => void;
  /** "Quitar de guardadas" of a recipe no longer in the community (D16). */
  onUnsave?: () => void;
  unsaveDisabled?: boolean;
  testID?: string;
}

/**
 * One recipe of "Recetas" (spec 026 AC5, AC7): its name, the author's alias or "De la app", the stars
 * and their count, kcal and protein per serving, the benefits as text chips, the time, "Guardada", and
 * "Contiene: …" or "Alérgenos sin comprobar". A saved recipe no longer in the community is "No
 * disponible", with "Quitar de guardadas".
 */
export function CommunityRecipeCard({
  card,
  showNumbers,
  safetyFlags,
  onOpen,
  onUnsave,
  unsaveDisabled = false,
  testID,
}: CommunityRecipeCardProps) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const text = useCommunityText();
  const k = t.community.card;
  const frame = [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }];

  if (card.availability === 'unavailable') {
    return (
      <View style={frame} testID={testID}>
        <AppText weight="bold">{card.name}</AppText>
        <AppText weight="semibold" tone="warning">
          {k.unavailable}
        </AppText>
        <AppText tone="muted">{k.unavailableText}</AppText>
        {onUnsave ? (
          <View style={styles.action}>
            <Button
              variant="secondary"
              label={k.unsave}
              accessibilityLabel={format(k.unsaveLabel, { name: card.name })}
              onPress={onUnsave}
              disabled={unsaveDisabled}
              testID={testID ? `${testID}-unsave` : undefined}
            />
          </View>
        ) : null}
      </View>
    );
  }

  const names: Record<string, string> = t.food.product.allergenNames;
  const byline = [
    card.source === 'dish' ? k.app : format(k.alias, { alias: card.alias ?? '' }),
    card.own ? k.own : null,
    card.prepMinutes !== null
      ? format(t.dishes.time, { minutes: formatNumber(card.prepMinutes, locale) })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const benefits = visibleBenefits(card.benefits, safetyFlags);

  const body = (
    <>
      <View style={styles.titleRow}>
        <AppText weight="bold" style={styles.name}>
          {card.name}
        </AppText>
        {card.saved ? (
          <AppText variant="caption" weight="bold" tone="primary" testID="card-saved">
            {`✓ ${k.saved}`}
          </AppText>
        ) : null}
      </View>
      <AppText variant="caption" tone="muted">
        {byline}
      </AppText>
      <View style={styles.ratingRow}>
        {/* The star is decoration: the words say the rating. */}
        <AppText
          tone="warning"
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {card.rating.count > 0 ? '★' : '☆'}
        </AppText>
        <AppText testID="card-rating">{text.rating(card.rating)}</AppText>
      </View>
      {showNumbers ? (
        <AppText testID="card-numbers">
          {format(k.perServing, {
            kcal: formatNumber(Math.round(card.perServing.kcal), locale),
            protein: formatNumber(Math.round(card.perServing.proteinG), locale),
          })}
        </AppText>
      ) : null}
      {benefits.length > 0 ? (
        <View style={styles.chips} testID="card-benefits">
          {benefits.map((benefit) => (
            <View
              key={benefit}
              style={[
                styles.chip,
                { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
              ]}
            >
              <AppText variant="caption" weight="semibold">
                {t.community.benefits[benefit]}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
      {card.userAllergens.length > 0 ? (
        <AppText variant="caption" weight="bold" tone="warning" testID="card-contains">
          {format(k.contains, {
            list: formatList(allergenNames(card.userAllergens, names), locale),
          })}
        </AppText>
      ) : null}
      {card.allergensUnchecked ? (
        <AppText variant="caption" weight="semibold" tone="warning" testID="card-unchecked">
          {k.unchecked}
        </AppText>
      ) : null}
    </>
  );

  return onOpen ? (
    <Pressable
      role="button"
      onPress={onOpen}
      testID={testID}
      style={({ pressed }) => [...frame, { opacity: pressed ? 0.85 : 1 }]}
    >
      {body}
    </Pressable>
  ) : (
    <View style={frame} testID={testID}>
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: tokens.radius.lg,
    padding: tokens.space.md,
    gap: tokens.space.xs,
    minHeight: tokens.layout.minTouchTarget,
  },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: tokens.space.sm },
  name: { flex: 1 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.xs },
  chip: {
    borderWidth: 1,
    borderRadius: tokens.radius.full,
    paddingHorizontal: tokens.space.sm,
    paddingVertical: 2,
  },
  action: { alignSelf: 'flex-start' },
});
