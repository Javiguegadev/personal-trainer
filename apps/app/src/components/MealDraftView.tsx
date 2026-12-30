import {
  FOOD_LOG_LIMITS,
  MEAL_DRAFT_LIMITS,
  type DraftItem,
  type MealCorrectionResponse,
  type Food,
  type Portion,
} from '@pt/contracts';
import {
  draftTotals,
  formatNumber,
  formatPortion,
  initialPortion,
  portionForReplacement,
  portionPreview,
  scalePortion,
  scaleQuickAdd,
  type QuickAddValues,
} from '@pt/core';
import { isApiError } from '@pt/api-client';
import { tokens } from '@pt/ui';
import { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useOnline } from '@/hooks/useOnline';
import { useFoodSearch, useMealCorrection } from '@/lib/api';
import { AppText } from './AppText';
import { Button } from './Button';
import { DraftCorrection } from './DraftCorrection';
import { DraftSummary } from './DraftSummary';
import { Notice } from './Notice';
import { PortionSheet } from './PortionSheet';
import { QuickAddForm } from './QuickAddForm';
import { Screen } from './Screen';
import { TextField } from './TextField';

/** One line of the draft as the user edits it: a catalog food with its portion, or a quick add. */
export type DraftEntry =
  | ({ key: string; kind: 'food' } & DraftItem)
  | { key: string; kind: 'quick'; values: QuickAddValues & { label: string } };

/**
 * A line with the portion it was given and the "Raciones" at that moment, so changing them scales from
 * there: going up and down again always comes back to the same amounts (spec 038 AC11).
 */
type Line = {
  /** The rations when the amount was set. */
  at: number;
  /** What the last correction did to it (AC13). */
  corrected?: 'changed' | 'new';
} & (
  | (Extract<DraftEntry, { kind: 'food' }> & { base: Portion })
  | (Extract<DraftEntry, { kind: 'quick' }> & {
      base: Extract<DraftEntry, { kind: 'quick' }>['values'];
    })
);

/** The line at other rations; null when it would leave the limits of the food log. */
function scaled(line: Line, rations: number): Line | null {
  const factor = rations / line.at;
  if (line.kind === 'food') {
    const portion = scalePortion(line.food, line.base, factor);
    return portion && { ...line, portion };
  }
  const values = scaleQuickAdd(line.base, factor);
  return values && { ...line, values };
}

function scaleAll(lines: readonly Line[], rations: number): Line[] | null {
  const next = lines.map((line) => scaled(line, rations));
  return next.every((line) => line !== null) ? next : null;
}

const foodLine = (item: DraftItem, at: number, key = nextKey()): Line => ({
  ...item,
  key,
  kind: 'food',
  base: item.portion,
  at,
});

interface DraftState {
  lines: Line[];
  unresolved: Unresolved[];
  rations: number;
}

interface Unresolved {
  key: string;
  mention: string;
  /** The line it takes the place of ("no era pollo, era seitán"). */
  replaces?: string | null;
}

type View_ =
  | { kind: 'list' }
  | { kind: 'portion'; key: string }
  | { kind: 'search'; purpose: 'add' }
  | { kind: 'search'; purpose: 'replace'; key: string }
  | { kind: 'search'; purpose: 'resolve'; key: string; mention: string }
  | { kind: 'quick'; key: string; mention: string }
  | { kind: 'correct' };

interface MealDraftViewProps {
  source: 'text' | 'photo';
  items: DraftItem[];
  unresolved: { mention: string }[];
  /** The photo as a data URI, shown above the draft; it lives only in memory (AC3). */
  photoUri: string | null;
  /** "Guardar la foto con la comida", under the photo (spec 043 AC1). */
  photoOption: ReactNode;
  /** The meal chips of the add screen, when its meal can still change (AC7). */
  mealPicker: ReactNode;
  showNumbers: boolean;
  favouriteIds: ReadonlySet<string>;
  onToggleFavourite: (food: Food) => void;
  /** Saves every entry, in order (AC8). */
  onSave: (entries: DraftEntry[]) => void;
  onCancel: () => void;
}

let counter = 0;
const nextKey = () => `draft-${++counter}`;

/**
 * The editable draft of a sentence or a plate photo (spec 007 AC4–AC8). Nothing is logged until
 * "Añadir N alimentos": every item can change its portion or its food, or go; a mention without a food
 * is searched or quick-added; "Añadir otro" adds a food from the search. "Raciones" scales the whole
 * meal and "Corregir" changes it with a sentence (spec 038 AC10–AC15).
 */
export function MealDraftView({
  source,
  items,
  unresolved: initialUnresolved,
  photoUri,
  photoOption,
  mealPicker,
  showNumbers,
  favouriteIds,
  onToggleFavourite,
  onSave,
  onCancel,
}: MealDraftViewProps) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const d = t.food.draft;
  const [draft, setDraft] = useState<DraftState>(() => ({
    lines: items.map((item) => foodLine(item, 1)),
    unresolved: initialUnresolved.map((u) => ({ ...u, key: nextKey() })),
    rations: 1,
  }));
  const { lines: entries, unresolved, rations } = draft;
  const [view, setView] = useState<View_>({ kind: 'list' });
  const toList = () => setView({ kind: 'list' });
  const online = useOnline();
  const correction = useMealCorrection();
  /** The draft before the last correction, for "Deshacer"; an edit by hand ends it. */
  const [previous, setPrevious] = useState<DraftState | null>(null);
  const [correctionError, setCorrectionError] = useState<'no_change' | 'cap' | 'failed' | null>(
    null,
  );
  /** Numbers each correction, so the answer of one the user left is dropped. */
  const correctionRun = useRef(0);

  const edit = (change: (current: DraftState) => DraftState) => {
    setPrevious(null);
    setDraft(change);
  };
  const update = (key: string, change: (entry: Line) => Line) =>
    edit((all) => ({ ...all, lines: all.lines.map((e) => (e.key === key ? change(e) : e)) }));
  const removeEntry = (key: string) =>
    edit((all) => ({ ...all, lines: all.lines.filter((e) => e.key !== key) }));
  /** Adds a line, or puts it in the place of the one its words correct. */
  const addLine = (line: (at: number) => Line, resolved?: string) =>
    edit((all) => {
      const added = line(all.rations);
      const replaces = all.unresolved.find((u) => u.key === resolved)?.replaces;
      const found = all.lines.some((l) => l.key === replaces);
      return {
        ...all,
        lines: found
          ? all.lines.map((l) => (l.key === replaces ? added : l))
          : [...all.lines, added],
        unresolved: all.unresolved.filter((u) => u.key !== resolved),
      };
    });
  const addFood = (food: Food, mention: string, resolved?: string) =>
    addLine(
      (at) =>
        foodLine(
          {
            food,
            portion: initialPortion(food, null),
            mention,
            confidence: 'high',
            quantityAssumed: false,
            inferred: false,
          },
          at,
        ),
      resolved,
    );
  const changeRations = (next: number) =>
    edit((all) => {
      const lines = scaleAll(all.lines, next);
      return lines ? { ...all, lines, rations: next } : all;
    });

  const foods = entries.flatMap((e) => (e.kind === 'food' ? [e] : []));

  /** The changes of "Corregir" on the draft as it is; what it does not name stays (AC14). */
  const applyCorrection = (result: Extract<MealCorrectionResponse, { status: 'ok' }>) => {
    const changes = new Map(
      result.changes.flatMap((c) => (c.kind === 'add' ? [] : [[c.key, c] as const])),
    );
    const lines = entries.flatMap((line): Line[] => {
      const change = changes.get(line.key);
      if (!change) return [{ ...line, corrected: undefined }];
      return change.kind === 'remove'
        ? []
        : [{ ...foodLine(change.item, rations, line.key), corrected: 'changed' }];
    });
    const added = result.changes.flatMap((c): Line[] =>
      c.kind === 'add' ? [{ ...foodLine(c.item, rations), corrected: 'new' }] : [],
    );
    setPrevious(draft);
    setDraft({
      rations,
      lines: [...lines, ...added],
      unresolved: [...unresolved, ...result.unresolved.map((u) => ({ ...u, key: nextKey() }))],
    });
  };

  const correct = async (text: string) => {
    const run = ++correctionRun.current;
    setCorrectionError(null);
    try {
      const result = await correction.mutateAsync({
        text,
        locale,
        rows: foods.map((e) => ({
          key: e.key,
          foodId: e.food.id,
          portion: e.portion,
          mention: e.mention.slice(0, MEAL_DRAFT_LIMITS.mentionMax),
          quantityAssumed: e.quantityAssumed,
          confidence: e.confidence,
        })),
      });
      if (run !== correctionRun.current) return;
      if (result.status === 'no_change') return setCorrectionError('no_change');
      applyCorrection(result);
      toList();
    } catch (error) {
      if (run !== correctionRun.current) return;
      setCorrectionError(isApiError(error, 'ai_cap_reached') ? 'cap' : 'failed');
    }
  };

  if (view.kind === 'correct') {
    const c = d.correction;
    return (
      <DraftCorrection
        foods={foods.map((e) => {
          const preview = portionPreview(e.food, e.portion);
          const amount = preview ? formatPortion(preview, locale) : null;
          return amount ? `${e.food.name}: ${amount}` : e.food.name;
        })}
        rations={rations}
        online={online}
        busy={correction.isPending}
        error={
          correctionError === null
            ? null
            : { no_change: c.noChange, cap: c.capReached, failed: c.failed }[correctionError]
        }
        canRetry={correctionError === 'failed'}
        onSubmit={(text) => void correct(text)}
        onCancel={() => {
          correctionRun.current++;
          toList();
        }}
      />
    );
  }

  if (view.kind === 'portion') {
    const entry = entries.find((e) => e.key === view.key);
    if (entry?.kind !== 'food') return null;
    return (
      <PortionSheet
        food={entry.food}
        initial={entry.portion}
        favourite={favouriteIds.has(entry.food.id)}
        onToggleFavourite={() => onToggleFavourite(entry.food)}
        showNumbers={showNumbers}
        submitLabel={d.save}
        onSubmit={(portion: Portion) => {
          // A portion the user chose is no longer assumed nor doubtful.
          update(entry.key, (e) =>
            e.kind === 'food'
              ? foodLine(
                  { ...e, portion, quantityAssumed: false, confidence: 'high' },
                  rations,
                  e.key,
                )
              : e,
          );
          toList();
        }}
        onCancel={toList}
        testID="draft-portion"
      >
        <View style={styles.gap}>
          <Button
            variant="secondary"
            label={d.change}
            onPress={() => setView({ kind: 'search', purpose: 'replace', key: entry.key })}
            testID="draft-change-food"
          />
          <Button
            variant="ghost"
            label={d.remove}
            onPress={() => {
              removeEntry(entry.key);
              toList();
            }}
            testID="draft-remove"
          />
        </View>
      </PortionSheet>
    );
  }

  if (view.kind === 'search') {
    const replacing =
      view.purpose === 'replace' ? entries.find((e) => e.key === view.key) : undefined;
    return (
      <DraftFoodSearch
        title={
          replacing?.kind === 'food'
            ? format(d.replaceTitle, { food: replacing.food.name })
            : d.searchTitle
        }
        initialQuery={view.purpose === 'resolve' ? view.mention : ''}
        showNumbers={showNumbers}
        onPick={(food) => {
          if (view.purpose === 'replace') {
            update(view.key, (e) =>
              e.kind === 'food'
                ? foodLine(
                    { ...e, food, portion: portionForReplacement(e.portion, e.food, food) },
                    rations,
                    e.key,
                  )
                : e,
            );
          } else if (view.purpose === 'resolve') {
            addFood(food, view.mention, view.key);
          } else {
            addFood(food, food.name);
          }
          toList();
        }}
        onCancel={toList}
      />
    );
  }

  if (view.kind === 'quick') {
    return (
      <QuickAddForm
        initialName={view.mention}
        onSubmit={(values) => {
          addLine((at) => ({ key: nextKey(), kind: 'quick', values, base: values, at }), view.key);
          toList();
        }}
        onCancel={toList}
      />
    );
  }

  const known = draftTotals(foods);
  const totals = entries.reduce(
    (sum, e) =>
      e.kind === 'food'
        ? sum
        : {
            kcal: sum.kcal + e.values.kcal,
            proteinG: sum.proteinG + (e.values.proteinG ?? 0),
            carbsG: sum.carbsG + (e.values.carbsG ?? 0),
            fatG: sum.fatG + (e.values.fatG ?? 0),
          },
    { kcal: known.kcal, proteinG: known.proteinG, carbsG: known.carbsG, fatG: known.fatG },
  );
  const notFoundText = (u: Unresolved) => {
    const line = entries.find((e) => e.key === u.replaces);
    return line?.kind === 'food'
      ? format(d.correction.notFoundFor, { words: u.mention, food: line.food.name })
      : format(d.notFound, { words: u.mention });
  };
  const { rationsMax, rationsStep } = MEAL_DRAFT_LIMITS;
  const atLimit = rations < rationsMax && scaleAll(entries, rations + rationsStep) === null;
  const count = entries.length;

  return (
    <Screen
      testID="meal-draft"
      footer={
        <>
          <AppText variant="caption" tone="muted" testID="draft-note">
            {source === 'photo' ? d.photoNote : d.textNote}
          </AppText>
          <Button
            label={count === 1 ? d.submitOne : format(d.submitOther, { count: String(count) })}
            onPress={() => onSave(entries)}
            disabled={count === 0}
            testID="draft-save"
          />
          <Button variant="ghost" label={t.food.portion.cancel} onPress={onCancel} />
        </>
      }
    >
      <AppText variant="title" accessibilityRole="header">
        {d.title}
      </AppText>
      {photoUri ? (
        <Image
          source={{ uri: photoUri }}
          style={[styles.photo, { backgroundColor: colors.surface }]}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
      ) : null}
      {photoUri ? photoOption : null}
      {mealPicker}
      {previous ? (
        <Notice tone="success" message={d.correction.done} testID="draft-corrected">
          <Button
            variant="secondary"
            label={d.correction.undo}
            onPress={() => {
              setDraft(previous);
              setPrevious(null);
            }}
            testID="draft-correction-undo"
          />
        </Notice>
      ) : null}
      {count > 0 ? (
        <DraftSummary
          totals={showNumbers ? totals : null}
          rations={rations}
          onRations={changeRations}
          atLimit={atLimit}
        />
      ) : null}
      <View testID="draft-items">
        {entries.map((entry) =>
          entry.kind === 'food' ? (
            <DraftFoodRow
              key={entry.key}
              entry={entry}
              showNumbers={showNumbers}
              source={source}
              onPress={() => setView({ kind: 'portion', key: entry.key })}
            />
          ) : (
            <View key={entry.key} style={[styles.row, { borderColor: colors.border }]}>
              <View style={styles.rowText}>
                <AppText>{entry.values.label}</AppText>
                {showNumbers ? (
                  <AppText tone="muted">
                    {format(t.food.kcal, { value: String(entry.values.kcal) })}
                  </AppText>
                ) : null}
              </View>
              <Button
                variant="ghost"
                label={d.remove}
                accessibilityLabel={`${d.remove}: ${entry.values.label}`}
                onPress={() => removeEntry(entry.key)}
              />
            </View>
          ),
        )}
      </View>
      {unresolved.map((u) => (
        <View
          key={u.key}
          style={[styles.unresolved, { borderColor: colors.border }]}
          testID="draft-unresolved"
        >
          <AppText>{notFoundText(u)}</AppText>
          <View style={styles.actions}>
            <Button
              variant="secondary"
              label={d.search}
              onPress={() =>
                setView({ kind: 'search', purpose: 'resolve', key: u.key, mention: u.mention })
              }
              testID="draft-unresolved-search"
            />
            <Button
              variant="secondary"
              label={d.quickAdd}
              onPress={() => setView({ kind: 'quick', key: u.key, mention: u.mention })}
              testID="draft-unresolved-quick"
            />
          </View>
        </View>
      ))}
      {unresolved.length > 0 && count > 0 ? (
        <Notice tone="warning" message={d.unresolvedLeft} testID="draft-unresolved-left" />
      ) : null}
      {count === 0 && unresolved.length === 0 ? (
        <AppText tone="muted" testID="draft-empty">
          {d.empty}
        </AppText>
      ) : null}
      {foods.length > 0 && foods.length <= MEAL_DRAFT_LIMITS.itemsMax ? (
        <Button
          variant="secondary"
          label={d.correct}
          onPress={() => {
            setCorrectionError(null);
            setView({ kind: 'correct' });
          }}
          testID="draft-correct"
        />
      ) : null}
      {count < MEAL_DRAFT_LIMITS.itemsMax ? (
        <Button
          variant="secondary"
          label={d.addAnother}
          onPress={() => setView({ kind: 'search', purpose: 'add' })}
          testID="draft-add-another"
        />
      ) : null}
    </Screen>
  );
}

/** A food of the draft: name, portion, kcal and the marks of AC4 and AC5. Tap to edit it. */
function DraftFoodRow({
  entry,
  showNumbers,
  source,
  onPress,
}: {
  entry: Extract<Line, { kind: 'food' }>;
  showNumbers: boolean;
  source: 'text' | 'photo';
  onPress: () => void;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const d = t.food.draft;
  const preview = portionPreview(entry.food, entry.portion);
  const portion = preview ? formatPortion(preview, locale) : null;
  const marks = [
    entry.corrected === 'changed' ? d.correction.changed : null,
    entry.corrected === 'new' ? d.correction.added : null,
    entry.inferred ? d.probable : null,
    entry.quantityAssumed ? d.assumed : null,
    // A sentence gives exact amounts: any estimate there is worth a look (domain review).
    !entry.quantityAssumed &&
    (entry.confidence === 'low' || (source === 'text' && entry.confidence === 'medium'))
      ? d.checkAmount
      : null,
  ].filter((mark): mark is string => mark !== null);
  const details = [
    portion,
    showNumbers && preview
      ? format(t.food.kcal, { value: formatNumber(preview.nutrients.kcal, locale, 0) })
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={format(d.edit, { food: entry.food.name })}
      style={({ pressed }) => [
        styles.row,
        { borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
      ]}
      testID="draft-item"
    >
      <View style={styles.rowText}>
        <AppText>
          {entry.food.brand ? `${entry.food.name} · ${entry.food.brand}` : entry.food.name}
        </AppText>
        {details ? <AppText tone="muted">{details}</AppText> : null}
        {entry.mention && entry.mention !== entry.food.name ? (
          <AppText tone="muted" variant="caption">
            {format(d.fromWords, { words: entry.mention })}
          </AppText>
        ) : null}
        {marks.length > 0 ? (
          <View style={styles.marks}>
            {marks.map((mark) => (
              <View
                key={mark}
                style={[styles.mark, { backgroundColor: colors.warningSurface }]}
                testID="draft-mark"
              >
                <AppText variant="caption">{mark}</AppText>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

/** The search inside the draft: to add a food, give a food to a mention, or replace a food (AC6, AC7). */
function DraftFoodSearch({
  title,
  initialQuery,
  showNumbers,
  onPick,
  onCancel,
}: {
  title: string;
  initialQuery: string;
  showNumbers: boolean;
  onPick: (food: Food) => void;
  onCancel: () => void;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const a = t.food.add;
  const [query, setQuery] = useState(initialQuery.slice(0, FOOD_LOG_LIMITS.searchMaxLength));
  const debounced = useDebouncedValue(query, 250).trim();
  const enabled = debounced.length >= FOOD_LOG_LIMITS.searchMinLength;
  const search = useFoodSearch(enabled ? debounced : '', locale);
  const results = search.data ?? [];

  return (
    <Screen
      testID="draft-search"
      footer={<Button variant="ghost" label={t.food.portion.cancel} onPress={onCancel} />}
    >
      <AppText variant="title" accessibilityRole="header">
        {title}
      </AppText>
      <TextField
        label={a.search}
        placeholder={a.searchPlaceholder}
        value={query}
        onChangeText={setQuery}
        maxLength={FOOD_LOG_LIMITS.searchMaxLength}
        autoFocus
        autoCorrect={false}
        autoCapitalize="none"
        inputMode="search"
        testID="draft-search-field"
      />
      {search.isFetching ? (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      ) : null}
      {search.isError ? <Notice tone="danger" message={a.searchError} /> : null}
      {enabled && search.isSuccess && results.length === 0 ? (
        <AppText tone="muted">{format(a.noResults, { query: debounced })}</AppText>
      ) : null}
      <View testID="draft-search-results">
        {results.map((food) => {
          const preview = portionPreview(food, initialPortion(food, null));
          const kcal =
            showNumbers && preview
              ? format(t.food.kcal, { value: formatNumber(preview.nutrients.kcal, locale, 0) })
              : null;
          const portion = preview ? formatPortion(preview, locale) : null;
          return (
            <Pressable
              key={food.id}
              onPress={() => onPick(food)}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.row,
                { borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
              ]}
              testID="draft-search-result"
            >
              <View style={styles.rowText}>
                <AppText>{food.brand ? `${food.name} · ${food.brand}` : food.name}</AppText>
                {portion ? (
                  <AppText tone="muted">{kcal ? `${portion} · ${kcal}` : portion}</AppText>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: tokens.space.sm, marginTop: tokens.space.sm },
  photo: {
    width: '100%',
    aspectRatio: 4 / 3,
    maxHeight: 140,
    borderRadius: tokens.radius.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
    minHeight: 56,
    paddingVertical: tokens.space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowText: { flex: 1, gap: 2 },
  marks: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.xs },
  mark: {
    paddingHorizontal: tokens.space.sm,
    paddingVertical: 2,
    borderRadius: tokens.radius.sm,
  },
  unresolved: {
    gap: tokens.space.sm,
    paddingVertical: tokens.space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space.sm },
});
