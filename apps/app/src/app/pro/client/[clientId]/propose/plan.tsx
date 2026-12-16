import {
  FOOD_LOG_LIMITS,
  MEAL_TYPES,
  PLAN_LIMITS,
  PRO_LIMITS,
  type Food,
  type MealItem,
  type MealType,
  type PlannedMealItem,
  type PlannedWorkout,
  type ProClientNutrition,
  type ProClientOverview,
} from '@pt/contracts';
import { isApiError, isProAccessRefused } from '@pt/api-client';
import {
  addDays,
  clientRecentFoods,
  dailyTotals,
  formatNumber,
  formatWeekdayDay,
  formatWeekdayLongDay,
  initialPortion,
  itemPortion,
  latestPerDay,
  planProposalDays,
  planProposalPayload,
  planTargetWeeks,
  plannedMealItemFromUpsert,
  proposalFoodResults,
  sortPlannedSessions,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { DaySelector } from '@/components/DaySelector';
import { FoodRow } from '@/components/FoodRow';
import { MealSection } from '@/components/MealSection';
import { Notice } from '@/components/Notice';
import { OfflineBanner } from '@/components/OfflineBanner';
import { PlannedSessionRow } from '@/components/PlannedSessionRow';
import { PlannedSessionSheet } from '@/components/PlannedSessionSheet';
import { PortionSheet } from '@/components/PortionSheet';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useI18n } from '@/hooks/useI18n';
import { useOnline } from '@/hooks/useOnline';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import {
  useFoods,
  useFoodSearch,
  useProClientOverview,
  useProClients,
  useSendProposal,
} from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { newId } from '@/lib/id';

const SEARCH_DEBOUNCE_MS = 250;
const RECENTS_MAX = 15;
const RESULTS_MAX = 30;

/** Where the composer is: the day, a meal's food search, a food's portion, or a session. */
type Step =
  | { kind: 'day' }
  | { kind: 'foods'; meal: MealType; added: string | null }
  | { kind: 'portion'; meal: MealType; food: Food; item: PlannedMealItem | null }
  | { kind: 'session'; editing: PlannedWorkout | null };

interface Draft {
  mealItems: PlannedMealItem[];
  workouts: PlannedWorkout[];
}

/**
 * "Proponer un plan" (spec 022 AC11, D31, D32): the professional fills days of the client's plan
 * horizon with meals (nutrition scope) and sessions (training scope), with the planner's own editors,
 * and sends them with a note. The search offers the catalog and the client's own foods and recents,
 * never the professional's; no quick add, no copy, no AI. The draft lives in memory only: leaving asks
 * first. Needs a connection to search and send.
 */
export default function ProposePlanScreen() {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const { clientId } = useLocalSearchParams<{ clientId: string }>();
  const today = useToday();
  // The client's last days: what they ate (the recents) and their workouts ("Repetir").
  const overview = useProClientOverview(clientId, {
    from: addDays(today, -(PRO_LIMITS.overviewDaysMax - 1)),
    to: today,
  });
  const clients = useProClients();
  const k = t.pro.planForm;
  const label =
    clients.data?.clients.find((c) => c.clientId === clientId)?.clientLabel ??
    overview.data?.client.clientLabel ??
    '';
  const gone = isApiError(overview.error) && overview.error.status === 404;
  const toClient = () =>
    router.canGoBack()
      ? router.back()
      : router.replace({ pathname: '/pro/client/[clientId]', params: { clientId } });

  if (overview.data) {
    return (
      <PlanComposer clientId={clientId} label={label} data={overview.data} onBack={toClient} />
    );
  }
  return (
    <Screen testID="pro-plan-screen">
      <BackLink fallback={{ pathname: '/pro/client/[clientId]', params: { clientId } }} />
      <AppText variant="title" accessibilityRole="header">
        {k.title}
      </AppText>
      <OfflineBanner />
      {gone || isProAccessRefused(overview.error) ? (
        <View style={styles.gap} testID="pro-plan-gone">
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
        <View style={styles.gap} testID="pro-plan-load-error">
          <Notice tone="danger" message={t.pro.client.loadError} />
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={() => void overview.refetch()}
          />
          <Button variant="ghost" label={format(k.back, { label })} onPress={toClient} />
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      )}
    </Screen>
  );
}

/** A planned item as the meal sections show a logged one: the composer's rows are plain items. */
const asItem = (item: PlannedMealItem): MealItem => ({
  ...item,
  inputMethod: 'search',
  plannedItemId: null,
});

function PlanComposer({
  clientId,
  label,
  data,
  onBack,
}: {
  clientId: string;
  label: string;
  data: ProClientOverview;
  onBack: () => void;
}) {
  const { t, format, locale } = useI18n();
  const online = useOnline();
  const send = useSendProposal();
  const { client, nutrition, training } = data;
  const clientToday = client.today;
  const days = planTargetWeeks(clientToday).flatMap((week) => week.days);
  const [day, setDay] = useState(clientToday);
  const [draft, setDraft] = useState<Draft>({ mealItems: [], workouts: [] });
  // The food of each meal row, to reopen its portion: rows are only built from a food in hand.
  const [foods, setFoods] = useState<ReadonlyMap<string, Food>>(() => new Map());
  const [view, setView] = useState<Step>({ kind: 'day' });
  const [note, setNote] = useState('');
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const [discarded, setDiscarded] = useState(false);
  const k = t.pro.planForm;
  const empty = draft.mealItems.length === 0 && draft.workouts.length === 0;

  // The draft is in memory only: leaving with it asks first; a sub-view goes back to the day.
  usePreventRemove(
    !send.isSuccess && !discarded && (!empty || view.kind !== 'day'),
    ({ repeat }) => {
      if (view.kind !== 'day') return setView({ kind: 'day' });
      setLeaving(() => repeat);
    },
  );

  const change = (next: (current: Draft) => Draft) => {
    setDraft(next);
    send.reset();
  };
  const toDay = () => setView({ kind: 'day' });

  if (view.kind === 'foods' && nutrition) {
    return (
      <FoodPicker
        label={label}
        nutrition={nutrition}
        meal={view.meal}
        day={day}
        added={view.added}
        full={!canAddMeal(draft, day)}
        onPick={(food) => setView({ kind: 'portion', meal: view.meal, food, item: null })}
        onDone={toDay}
      />
    );
  }

  if (view.kind === 'portion') {
    const { food, item, meal } = view;
    const recent = clientRecentFoods(nutrition?.mealItems ?? [], RECENTS_MAX).find(
      (r) => r.foodId === food.id,
    );
    return (
      <PortionSheet
        food={food}
        initial={(item && itemPortion(item)) ?? initialPortion(food, recent?.portion ?? null)}
        showNumbers
        submitLabel={item ? k.food.save : t.plan.addToPlan}
        onSubmit={(portion) => {
          const row = plannedMealItemFromUpsert(
            {
              kind: 'food',
              id: item?.id ?? newId(),
              localDate: day,
              mealType: meal,
              foodId: food.id,
              portion,
              recordedAt: new Date().toISOString(),
            },
            food,
          );
          if ('error' in row) return;
          setFoods((current) => new Map(current).set(food.id, food));
          change((current) => ({
            ...current,
            mealItems: item
              ? current.mealItems.map((m) => (m.id === item.id ? row : m))
              : [...current.mealItems, row],
          }));
          setView(
            item
              ? { kind: 'day' }
              : { kind: 'foods', meal, added: format(t.plan.added, { food: row.label }) },
          );
        }}
        onCancel={() => setView(item ? { kind: 'day' } : { kind: 'foods', meal, added: null })}
        testID="pro-plan-portion"
      >
        {item ? (
          <Button
            variant="secondary"
            label={k.food.remove}
            onPress={() => {
              change((current) => ({
                ...current,
                mealItems: current.mealItems.filter((m) => m.id !== item.id),
              }));
              toDay();
            }}
            testID="pro-plan-item-remove"
          />
        ) : null}
      </PortionSheet>
    );
  }

  if (view.kind === 'session' && training) {
    const { editing } = view;
    return (
      <PlannedSessionSheet
        plannedActivities={training.plannedActivities}
        workBlocks={training.week.workBlocks}
        checkins={latestPerDay(training.checkins)}
        program={training.program}
        workouts={training.workouts}
        planned={draft.workouts}
        editing={editing}
        date={editing?.localDate ?? day}
        today={clientToday}
        title={k.sessionTitle}
        whatLabel={format(k.sessionWhat, { label })}
        submitLabel={editing ? k.sessionSave : t.plan.addToPlan}
        onSave={(row) => {
          change((current) => ({
            ...current,
            workouts: editing
              ? current.workouts.map((w) => (w.id === editing.id ? row : w))
              : [...current.workouts, row],
          }));
          setDay(row.localDate);
          toDay();
        }}
        onRemove={
          editing
            ? () => {
                change((current) => ({
                  ...current,
                  workouts: current.workouts.filter((w) => w.id !== editing.id),
                }));
                toDay();
              }
            : undefined
        }
        onCancel={toDay}
        testID="pro-plan-session"
      />
    );
  }

  const submit = () => {
    if (empty) return;
    send.mutate({
      clientId,
      body: { payload: planProposalPayload(draft), note: note.trim() || null },
    });
  };

  if (send.isSuccess) {
    return (
      <Screen testID="pro-plan-screen">
        <AppText variant="title" accessibilityRole="header">
          {k.title}
        </AppText>
        <View style={styles.gap} testID="pro-plan-sent">
          <Notice tone="success" message={format(k.sent, { label })} />
          <Button variant="secondary" label={format(k.back, { label })} onPress={onBack} />
        </View>
      </Screen>
    );
  }

  const failure = !send.isError ? null : sendFailure(send.error, label, t, format);
  const planDays = planProposalDays(draft);

  return (
    <Screen
      testID="pro-plan-screen"
      footer={
        // In the footer, so the question is in view however far the plan was scrolled.
        leaving ? (
          <Notice tone="warning" message={k.leave} testID="pro-plan-leave">
            <Button
              variant="danger"
              label={k.leaveYes}
              onPress={() => {
                setDiscarded(true);
                leaving();
              }}
              testID="pro-plan-leave-yes"
            />
            <Button variant="ghost" label={k.leaveNo} onPress={() => setLeaving(null)} />
          </Notice>
        ) : (
          <>
            {failure ? <Notice tone="danger" message={failure} testID="pro-plan-error" /> : null}
            <Button
              label={k.send}
              onPress={submit}
              loading={send.isPending}
              disabled={!online || empty}
              testID="pro-plan-send"
            />
          </>
        )
      }
    >
      <BackLink fallback={{ pathname: '/pro/client/[clientId]', params: { clientId } }} />
      <AppText variant="title" accessibilityRole="header">
        {k.title}
      </AppText>
      <OfflineBanner />
      <AppText>{format(k.intro, { label })}</AppText>
      {nutrition ? <ClientPrefs nutrition={nutrition} /> : null}
      {client.numbersHidden ? (
        <Notice
          tone="info"
          message={format(k.numbersHidden, { label })}
          testID="pro-plan-numbers-hidden"
        />
      ) : null}
      <DaySelector
        label={k.day}
        days={days}
        today={clientToday}
        value={day}
        onChange={setDay}
        layout="scroll"
        testID="pro-plan-day"
      />
      {nutrition ? (
        <Meals
          nutrition={nutrition}
          draft={draft}
          foods={foods}
          day={day}
          onAdd={(meal) => setView({ kind: 'foods', meal, added: null })}
          onOpen={(item, food) => setView({ kind: 'portion', meal: item.mealType, food, item })}
        />
      ) : null}
      {training ? (
        <Sessions
          draft={draft}
          day={day}
          onAdd={() => setView({ kind: 'session', editing: null })}
          onOpen={(editing) => setView({ kind: 'session', editing })}
        />
      ) : null}
      <AppText tone="muted" testID="pro-plan-summary">
        {planDays.length === 0
          ? k.empty
          : format(planDays.length === 1 ? k.summaryOne : k.summaryOther, {
              count: String(planDays.length),
              days: planDays.map((d) => formatWeekdayDay(d, locale)).join(', '),
            })}
      </AppText>
      <TextField
        label={format(k.note, { label })}
        hint={k.noteHint}
        value={note}
        onChangeText={setNote}
        maxLength={PRO_LIMITS.noteMax}
        multiline
        testID="pro-plan-note"
      />
      {!online ? (
        <AppText variant="caption" tone="muted">
          {k.offline}
        </AppText>
      ) : null}
    </Screen>
  );
}

/** Whether another food fits the day and the proposal (the planner's day limit, the proposal's cap). */
function canAddMeal(draft: Draft, day: string): boolean {
  return (
    draft.mealItems.length < PRO_LIMITS.proposalMealItemsMax &&
    draft.mealItems.filter((m) => m.localDate === day).length < PLAN_LIMITS.itemsPerDayMax
  );
}

/** Why the API refused the proposal, in words the professional can act on. */
function sendFailure(
  error: unknown,
  label: string,
  t: ReturnType<typeof useI18n>['t'],
  format: ReturnType<typeof useI18n>['format'],
): string {
  const k = t.pro.planForm;
  const fields = isApiError(error) ? Object.keys(error.fields) : [];
  const about = (side: string) => fields.some((field) => field.startsWith(`payload.${side}`));
  if (isApiError(error, 'validation_error')) {
    return fields.some((f) => f.includes('.foodId') || f.includes('.portion'))
      ? k.foodGone
      : format(k.changed, { label });
  }
  if (isApiError(error, 'not_found')) {
    if (about('mealItems')) return k.foodGone;
    if (about('workouts')) return k.sessionGone;
    return t.pro.client.gone;
  }
  return errorMessage(error, t);
}

/**
 * The client's diet and allergies next to the plan and the search: core cannot check a food against
 * them (free text), so the professional sees them (domain review of part b).
 */
function ClientPrefs({ nutrition }: { nutrition: ProClientNutrition }) {
  const { t, format } = useI18n();
  const prefs = nutrition.dietaryPrefs;
  if (!prefs) return null;
  const k = t.pro.planForm;
  return (
    <View style={styles.lines} testID="pro-plan-prefs">
      <AppText variant="caption" tone="muted">
        {format(k.diet, { diet: t.onboarding.form.dietOptions[prefs.dietType] })}
      </AppText>
      {prefs.allergies.length > 0 ? (
        <AppText variant="caption" weight="semibold" testID="pro-plan-allergies">
          {format(k.allergies, { list: prefs.allergies.join(', ') })}
        </AppText>
      ) : null}
    </View>
  );
}

/** The day's meals of the draft, as the Food tab shows them, with the day's kcal against the targets. */
function Meals({
  nutrition,
  draft,
  foods,
  day,
  onAdd,
  onOpen,
}: {
  nutrition: ProClientNutrition;
  draft: Draft;
  foods: ReadonlyMap<string, Food>;
  day: string;
  onAdd: (meal: MealType) => void;
  onOpen: (item: PlannedMealItem, food: Food) => void;
}) {
  const { t, format, locale } = useI18n();
  const k = t.pro.planForm;
  const items = draft.mealItems.filter((m) => m.localDate === day);
  const kcal = Math.round(dailyTotals(items).kcal);
  const target = nutrition.targets?.kcal ?? null;
  const addable = canAddMeal(draft, day);
  return (
    <View style={styles.section} testID="pro-plan-meals">
      <AppText variant="subtitle" weight="bold" accessibilityRole="header">
        {k.meals}
      </AppText>
      <AppText tone="muted" testID="pro-plan-day-kcal">
        {target === null
          ? format(k.dayKcal, { kcal: formatNumber(kcal, locale) })
          : format(k.dayKcalTarget, {
              kcal: formatNumber(kcal, locale),
              target: formatNumber(Math.round(target), locale),
            })}
      </AppText>
      {addable ? null : <Notice tone="info" message={t.plan.dayFull} testID="pro-plan-day-full" />}
      {MEAL_TYPES.map((meal) => (
        <MealSection
          key={meal}
          meal={meal}
          items={items.filter((m) => m.mealType === meal).map(asItem)}
          showNumbers
          pendingIds={[]}
          repeatable={null}
          onAdd={addable ? () => onAdd(meal) : undefined}
          onOpenItem={(item) => {
            const planned = items.find((m) => m.id === item.id);
            const food = planned?.foodId ? (foods.get(planned.foodId) ?? null) : null;
            if (planned && food) onOpen(planned, food);
          }}
        />
      ))}
    </View>
  );
}

/** The day's sessions of the draft (training scope) and "Añadir entreno". */
function Sessions({
  draft,
  day,
  onAdd,
  onOpen,
}: {
  draft: Draft;
  day: string;
  onAdd: () => void;
  onOpen: (session: PlannedWorkout) => void;
}) {
  const { t } = useI18n();
  const k = t.pro.planForm;
  const sessions = sortPlannedSessions(draft.workouts.filter((w) => w.localDate === day));
  return (
    <View style={styles.section} testID="pro-plan-sessions">
      <AppText variant="subtitle" weight="bold" accessibilityRole="header">
        {k.sessions}
      </AppText>
      {sessions.length === 0 ? (
        <AppText tone="muted">{k.noSessions}</AppText>
      ) : (
        sessions.map((session) => (
          <PlannedSessionRow
            key={session.id}
            planned={session}
            action={null}
            onOpen={() => onOpen(session)}
          />
        ))
      )}
      <View style={styles.action}>
        <Button
          variant="secondary"
          label={k.addSession}
          onPress={onAdd}
          disabled={draft.workouts.length >= PRO_LIMITS.proposalWorkoutsMax}
          testID="pro-plan-add-session"
        />
      </View>
    </View>
  );
}

/**
 * A meal's food search in the composer (D31): the catalog and the client's own foods, the client's
 * recents and own foods when the field is empty. No star, quick add or "Crear alimento": the
 * favourites and foods would be the professional's.
 */
function FoodPicker({
  label,
  nutrition,
  meal,
  day,
  added,
  full,
  onPick,
  onDone,
}: {
  label: string;
  nutrition: ProClientNutrition;
  meal: MealType;
  day: string;
  added: string | null;
  full: boolean;
  onPick: (food: Food) => void;
  onDone: () => void;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const online = useOnline();
  const [query, setQuery] = useState('');
  const k = t.pro.planForm;
  const a = t.food.add;
  const debounced = useDebouncedValue(query, SEARCH_DEBOUNCE_MS).trim();
  const searching =
    debounced.length >= FOOD_LOG_LIMITS.searchMinLength &&
    query.trim().length >= FOOD_LOG_LIMITS.searchMinLength;
  const search = useFoodSearch(searching && online ? debounced : '', locale);

  const own = new Map(nutrition.customFoods.map((food) => [food.id, food]));
  const recents = clientRecentFoods(nutrition.mealItems, RECENTS_MAX);
  const recentPortion = new Map(recents.map((r) => [r.foodId, r.portion]));
  const fetched = useFoods(
    recents.map((r) => r.foodId).filter((id) => !own.has(id)),
    locale,
  );
  const recentFoods = recents.flatMap((r) => {
    const food = own.get(r.foodId) ?? fetched.get(r.foodId);
    return food ? [food] : [];
  });

  const row = (food: Food, key: string) => (
    <FoodRow
      key={`${key}-${food.id}`}
      food={food}
      portion={initialPortion(food, recentPortion.get(food.id) ?? null)}
      showNumbers
      onPress={() => (full ? undefined : onPick(food))}
    />
  );
  const spinner = (
    <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
  );

  let list;
  if (searching) {
    const results = proposalFoodResults({
      query: debounced,
      locale,
      clientFoods: nutrition.customFoods,
      results: search.data ?? [],
      limit: RESULTS_MAX,
    });
    const settled = !online || (search.isSuccess && !search.isPlaceholderData);
    list = (
      <View testID="pro-plan-results">
        <View style={styles.heading}>
          <AppText variant="label" accessibilityRole="header">
            {a.results}
          </AppText>
          {search.isFetching ? spinner : null}
        </View>
        {search.isError ? (
          <View style={styles.gap}>
            <Notice tone="danger" message={a.searchError} testID="pro-plan-search-error" />
            <Button
              variant="secondary"
              label={t.common.retry}
              onPress={() => void search.refetch()}
            />
          </View>
        ) : settled && results.length === 0 ? (
          <AppText tone="muted" testID="pro-plan-no-results">
            {format(a.noResults, { query: debounced })}
          </AppText>
        ) : (
          <View style={search.isPlaceholderData ? styles.stale : undefined}>
            {results.map((food) => row(food, 'result'))}
          </View>
        )}
      </View>
    );
  } else {
    list = (
      <>
        {recentFoods.length > 0 ? (
          <View testID="pro-plan-recents">
            <AppText variant="label" accessibilityRole="header">
              {format(k.food.recents, { label })}
            </AppText>
            {recentFoods.map((food) => row(food, 'recent'))}
          </View>
        ) : null}
        {nutrition.customFoods.length > 0 ? (
          <View testID="pro-plan-mine">
            <AppText variant="label" accessibilityRole="header">
              {format(k.food.mine, { label })}
            </AppText>
            {nutrition.customFoods.map((food) => row(food, 'mine'))}
          </View>
        ) : null}
        {recentFoods.length === 0 && nutrition.customFoods.length === 0 ? (
          <AppText tone="muted" testID="pro-plan-food-hint">
            {format(k.food.hint, { label })}
          </AppText>
        ) : null}
      </>
    );
  }

  return (
    <Screen
      testID="pro-plan-food"
      footer={
        <Button
          variant="secondary"
          label={k.food.done}
          onPress={onDone}
          testID="pro-plan-food-done"
        />
      }
    >
      <AppText variant="title" accessibilityRole="header">
        {format(t.plan.addTitle, {
          meal: t.food.meals[meal],
          day: formatWeekdayLongDay(day, locale),
        })}
      </AppText>
      {added ? <Notice tone="success" message={`✓ ${added}`} testID="pro-plan-food-added" /> : null}
      <ClientPrefs nutrition={nutrition} />
      {full ? <Notice tone="info" message={t.plan.dayFull} testID="pro-plan-day-full" /> : null}
      <TextField
        label={a.search}
        placeholder={a.searchPlaceholder}
        value={query}
        onChangeText={setQuery}
        maxLength={FOOD_LOG_LIMITS.searchMaxLength}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        inputMode="search"
        testID="pro-plan-search"
      />
      {online ? null : <Notice tone="info" message={a.offline} testID="pro-plan-search-offline" />}
      {list}
    </Screen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm },
  lines: { gap: tokens.space.xs },
  section: { gap: tokens.space.sm },
  action: { alignSelf: 'flex-start' },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
    minHeight: 24,
  },
  stale: { opacity: 0.5 },
});
