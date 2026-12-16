import { communityCards, type CommunityListFilters } from '@pt/api-client';
import type {
  CommunityRecipeCard as Card,
  CommunitySource,
  DietaryPrefs,
  Profile,
} from '@pt/contracts';
import {
  communityFilterCount,
  defaultCommunityDiet,
  formatNumber,
  showsFoodNumbers,
  visibleBenefits,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { Checkbox } from '@/components/Checkbox';
import {
  CommunityFilterSheet,
  type CommunityFilterChoice,
} from '@/components/CommunityFilterSheet';
import { CommunityRecipeCard } from '@/components/CommunityRecipeCard';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { Screen } from '@/components/Screen';
import { SegmentedControl } from '@/components/SegmentedControl';
import { TextField } from '@/components/TextField';
import { useCommunityText } from '@/hooks/useCommunityText';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useTheme } from '@/hooks/useTheme';
import { useCommunityList, useMe, useSetFavouriteFood } from '@/lib/api';

const SEARCH_DEBOUNCE_MS = 250;
const SOURCES: readonly CommunitySource[] = ['community', 'dishes', 'saved'];

/** The diet filter on the profile's diet, whatever it is when read (AC6). */
const PROFILE_DIET = 'profile';
type Choice = Omit<CommunityFilterChoice, 'diet'> & {
  diet: CommunityFilterChoice['diet'] | typeof PROFILE_DIET;
};
const INITIAL_CHOICE: Choice = {
  benefits: [],
  minStars: undefined,
  mealType: undefined,
  diet: PROFILE_DIET,
  sort: 'top_rated',
};

/**
 * "Recetas" (spec 026 AC5–AC7, AC14): the community's recipes, the app's dishes and the saved ones,
 * searched by name, filtered and sorted in a sheet, by pages of 20, with the count of results. For a
 * user with allergies, the recipes that may hold them are hidden until "Mostrar también…".
 */
export default function RecipesRoute() {
  const me = useMe();
  if (!me.data?.profile) return <BlockingState />;
  return <Recipes profile={me.data.profile} prefs={me.data.dietaryPrefs} />;
}

function Recipes({ profile, prefs }: { profile: Profile; prefs: DietaryPrefs | null }) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const online = useOnline();
  const text = useCommunityText();
  const setFavourite = useSetFavouriteFood();
  const b = t.community.browse;
  const flags = profile.safetyFlags;
  const profileDiet = defaultCommunityDiet(prefs?.dietType ?? null);
  const hasAllergies = (prefs?.allergies.length ?? 0) > 0;

  const [source, setSource] = useState<CommunitySource>('community');
  const [query, setQuery] = useState('');
  // The diet follows the profile's (read from the cache first, then fetched) until the user picks one.
  const [picked, setPicked] = useState<Choice>(INITIAL_CHOICE);
  const choice: CommunityFilterChoice = {
    ...picked,
    diet: picked.diet === PROFILE_DIET ? profileDiet : picked.diet,
  };
  const [withAllergens, setWithAllergens] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const search = useDebouncedValue(query, SEARCH_DEBOUNCE_MS).trim();

  // A calorie filter is never sent for a user it is not offered to (AC14).
  const benefits = visibleBenefits(choice.benefits, flags);
  const filters: CommunityListFilters = {
    source,
    sort: choice.sort,
    locale,
    ...(search ? { query: search } : {}),
    ...(benefits.length > 0 ? { benefits } : {}),
    ...(choice.minStars !== undefined ? { minStars: choice.minStars } : {}),
    ...(choice.mealType ? { mealType: choice.mealType } : {}),
    ...(choice.diet ? { diet: choice.diet } : {}),
    ...(withAllergens ? { withAllergens: true } : {}),
  };
  const filterCount = communityFilterCount({ ...choice, benefits });
  const list = useCommunityList(filters);
  const cards = communityCards(list.data?.pages);
  // Offline, a list never fetched waits paused; the previous filters' results are not these (AC6).
  const waitingOffline =
    list.fetchStatus === 'paused' && (list.isPending || list.isPlaceholderData);
  const first = waitingOffline ? undefined : list.data?.pages[0];
  const countText = first ? text.recipes(first.total) : null;
  const updating = list.isPlaceholderData;
  const showNumbers = showsFoodNumbers(flags);

  // "Quitar los filtros" clears the profile's diet too; the order stays.
  const reset = () => setPicked({ ...INITIAL_CHOICE, diet: undefined, sort: picked.sort });
  /** A dish opens its screen (spec 025), a community recipe its own (AC8). */
  const openOf = (card: Card) =>
    card.availability === 'unavailable'
      ? undefined
      : card.source === 'dish'
        ? () => router.push({ pathname: '/food/dishes/[id]', params: { id: card.id } })
        : () => router.push({ pathname: '/food/recipes/[id]', params: { id: card.id } });

  if (filtering) {
    return (
      <CommunityFilterSheet
        choice={{ ...choice, benefits }}
        onChange={(change) => setPicked((current) => ({ ...current, ...change }))}
        onReset={reset}
        onClose={() => setFiltering(false)}
        safetyFlags={flags}
        profileDiet={profileDiet}
        countText={countText}
        updating={updating}
        filterCount={filterCount}
      />
    );
  }

  let body;
  if (waitingOffline) {
    body = <Notice tone="info" message={b.offline} testID="community-offline" />;
  } else if (list.isPending) {
    body = (
      <ActivityIndicator
        color={colors.primary}
        accessibilityLabel={t.common.loading}
        style={styles.loading}
      />
    );
  } else if (list.isError && !list.data) {
    body = (
      <View style={styles.gap} testID="community-error">
        <Notice tone={online ? 'danger' : 'info'} message={online ? b.loadError : b.offline} />
        <Button variant="secondary" label={t.common.retry} onPress={() => void list.refetch()} />
      </View>
    );
  } else if (cards.length === 0) {
    body = (
      <Empty
        source={source}
        search={search}
        filtered={filterCount > 0}
        onReset={reset}
        onCommunity={() => setSource('community')}
        onCreate={() => router.push('/food/recipe')}
      />
    );
  } else {
    body = (
      <View style={styles.gap} testID="community-list">
        {cards.map((card) => (
          <CommunityRecipeCard
            key={card.id}
            card={card}
            showNumbers={showNumbers}
            safetyFlags={flags}
            onOpen={openOf(card)}
            onUnsave={() =>
              setFavourite.mutate({ food: { id: card.foodId }, favourite: false, locale })
            }
            testID={`community-card-${card.id}`}
          />
        ))}
        {list.hasNextPage ? (
          <Button
            variant="secondary"
            label={b.more}
            onPress={() => void list.fetchNextPage()}
            loading={list.isFetchingNextPage}
            disabled={!online}
            testID="community-more"
          />
        ) : null}
      </View>
    );
  }

  const hidden = first?.hiddenByAllergens ?? 0;
  return (
    <Screen testID="community-screen">
      <BackLink fallback="/food" />
      <AppText variant="title">{b.title}</AppText>
      <OfflineBanner />
      <SegmentedControl
        label={b.sources}
        options={SOURCES.map((value) => ({ value, label: b.source[value] }))}
        value={source}
        onChange={setSource}
        testID="community-source"
      />
      <TextField
        label={b.search}
        value={query}
        onChangeText={setQuery}
        placeholder={b.placeholder}
        autoCorrect={false}
        returnKeyType="search"
        testID="community-search"
      />
      <View style={styles.countRow}>
        <View style={styles.count}>
          <AppText weight="bold" accessibilityLiveRegion="polite" testID="community-count">
            {countText === null ? ' ' : updating ? b.updating : countText}
          </AppText>
          <AppText variant="caption" tone="muted">
            {format(b.sortedBy, { sort: t.community.filtersSheet.sorts[choice.sort] })}
          </AppText>
        </View>
        <Button
          variant="secondary"
          label={
            filterCount > 0
              ? format(b.filtersCount, { count: formatNumber(filterCount, locale) })
              : b.filters
          }
          accessibilityLabel={format(b.filtersLabel, {
            count: formatNumber(filterCount, locale),
          })}
          onPress={() => setFiltering(true)}
          testID="community-filters-open"
        />
      </View>
      {hasAllergies ? (
        <View style={styles.gap}>
          {hidden > 0 ? (
            <AppText tone="muted" testID="community-hidden">
              {hidden === 1
                ? b.hiddenOne
                : format(b.hiddenOther, { count: formatNumber(hidden, locale) })}
            </AppText>
          ) : null}
          <Checkbox
            label={b.withAllergens}
            checked={withAllergens}
            onChange={setWithAllergens}
            testID="community-with-allergens"
          />
        </View>
      ) : null}
      {body}
    </Screen>
  );
}

/** Nothing to list: why, and the way on (AC5). */
function Empty({
  source,
  search,
  filtered,
  onReset,
  onCommunity,
  onCreate,
}: {
  source: CommunitySource;
  search: string;
  filtered: boolean;
  onReset: () => void;
  onCommunity: () => void;
  onCreate: () => void;
}) {
  const { t, format } = useI18n();
  const b = t.community.browse;
  if (!search && !filtered && source === 'saved') {
    return (
      <View style={styles.gap} testID="community-empty">
        <AppText tone="muted">{b.emptySaved}</AppText>
        <Button variant="secondary" label={b.seeCommunity} onPress={onCommunity} />
      </View>
    );
  }
  if (!search && !filtered && source === 'community') {
    return (
      <View style={styles.gap} testID="community-empty">
        <AppText tone="muted">{b.emptyCommunity}</AppText>
        <Button
          variant="secondary"
          label={b.createRecipe}
          onPress={onCreate}
          testID="community-create"
        />
      </View>
    );
  }
  return (
    <View style={styles.gap} testID="community-empty">
      <AppText tone="muted">
        {search ? format(filtered ? b.emptyQuery : b.emptyQueryOnly, { query: search }) : b.empty}
      </AppText>
      {filtered ? (
        <Button
          variant="secondary"
          label={b.clearFilters}
          onPress={onReset}
          testID="community-clear"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { marginVertical: tokens.space.xl },
  gap: { gap: tokens.space.sm },
  countRow: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  count: { flex: 1, gap: 2 },
});
