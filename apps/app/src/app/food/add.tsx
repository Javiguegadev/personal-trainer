import { isApiError } from '@pt/api-client';
import {
  FOOD_LOG_LIMITS,
  IsoDateSchema,
  MEAL_TYPES,
  MealTypeSchema,
  PLAN_LIMITS,
  PortionSchema,
  type DraftItem,
  type Food,
  type FoodInputMethod,
  type ImageUpload,
  type LabelImage,
  type MealDraftResponse,
  type MealUnreadableReason,
  type MealType,
  type Portion,
} from '@pt/contracts';
import {
  addDays,
  canPlan,
  customFoodAsFood,
  formatPortion,
  formatWeekdayDay,
  formatWeekdayLongDay,
  initialPortion,
  isOwnFood,
  mealTypeForTime,
  showsFoodNumbers,
  WEEK_VIEW,
} from '@pt/core';
import { tokens } from '@pt/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { ChoiceGroup } from '@/components/ChoiceGroup';
import { CustomFoodForm } from '@/components/CustomFoodForm';
import { DishLink } from '@/components/DishLink';
import { FoodCamera } from '@/components/FoodCamera';
import type { CameraMode } from '@/components/FoodCameraFallback';
import { FoodRejectedNotice } from '@/components/FoodRejectedNotice';
import { FoodRow } from '@/components/FoodRow';
import { KeepPhotoSwitch } from '@/components/KeepPhotoSwitch';
import { MealDraftView } from '@/components/MealDraftView';
import { MealTextInput } from '@/components/MealTextInput';
import { Notice } from '@/components/Notice';
import { PlanRejectedNotice } from '@/components/PlanRejectedNotice';
import { PortionSheet } from '@/components/PortionSheet';
import { ProductNotFound, type ProductMiss } from '@/components/ProductNotFound';
import { QuickAddForm } from '@/components/QuickAddForm';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { UndoToast } from '@/components/UndoToast';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useDeferredFoodDelete } from '@/hooks/useDeferredFoodDelete';
import { useFoodLogActions } from '@/hooks/useFoodLogActions';
import { useI18n } from '@/hooks/useI18n';
import { useMealPhotosAllowed } from '@/hooks/useMealPhotosAllowed';
import { useOnline } from '@/hooks/useOnline';
import { usePlanActions, type NewPlannedItem } from '@/hooks/usePlanActions';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import {
  useBarcodeLookup,
  useCustomFoods,
  useFavouriteFoods,
  useFood,
  useFoodSearch,
  useMealDraft,
  useMealPhotoSettings,
  useMealPhotoWrites,
  useMe,
  usePlan,
  useRecentFoods,
  useSaveCustomFood,
  useSetFavouriteFood,
} from '@/lib/api';
import { useFoodUndo } from '@/lib/foodUndo';
import { useDishChoice } from '@/lib/dishChoice';
import { newId } from '@/lib/id';
import { photoToKeep, pickPhoto } from '@/lib/photo';
import { usePlanUndo } from '@/lib/planUndo';
import { addRecipeIngredient, useSavedRecipe } from '@/lib/recipeDraft';

const SEARCH_DEBOUNCE_MS = 250;

/** How a food reaches the log from this screen (a quick add and "repeat yesterday" have their own). */
type AddMethod = Exclude<FoodInputMethod, 'quick_add' | 'repeat'>;

type Step =
  | { kind: 'search' }
  /** `portion`: the one a daily-feedback suggestion brings (spec 008 AC16). */
  | { kind: 'portion'; food: Food; inputMethod: AddMethod; portion?: Portion }
  | { kind: 'quick'; name: string }
  /** The camera (spec 038); `direct`: this screen opened on it, so closing it closes the screen. */
  | { kind: 'camera'; mode: CameraMode; direct?: boolean }
  /** A scanned code without a food (spec 006 AC6, AC7). */
  | { kind: 'miss'; barcode: string; reason: ProductMiss }
  /** "Crear alimento": new (with the barcode of a scan, or a label photo already taken) or `food`. */
  | { kind: 'custom'; barcode: string | null; name: string; image?: LabelImage; food?: Food }
  /** The shortcuts of spec 007: a sentence, the wait, the draft, or why there is none. */
  | { kind: 'describe'; text: string }
  | { kind: 'preparing'; run: number; source: DraftSource; text: string; photoUri: string | null }
  | {
      kind: 'draft';
      source: DraftSource;
      items: DraftItem[];
      unresolved: { mention: string }[];
      photoUri: string | null;
      /** The photo of the plate, to keep it with the meal (spec 043). */
      image: ImageUpload | null;
    }
  | { kind: 'draftFailed'; source: DraftSource; text: string; message: string };

type DraftSource = 'text' | 'photo';

/** What the screen says when a draft cannot be made (spec 007 AC11, AC12). */
function draftFailure(
  error: unknown,
  d: { capReached: string; unavailable: string; tooLarge: string; error: string },
): string {
  if (isApiError(error, 'ai_cap_reached')) return d.capReached;
  if (isApiError(error, 'ai_unavailable')) return d.unavailable;
  if (isApiError(error, 'image_too_large')) return d.tooLarge;
  return d.error;
}

/** Each draft request gets a number, so the answer of one the user cancelled is dropped. */
let draftRuns = 0;

/** Why the API gave no food for a barcode. Anything unexpected counts as "could not ask". */
function missReason(error: unknown): ProductMiss {
  if (isApiError(error, 'product_not_found')) return 'not_found';
  if (isApiError(error, 'product_incomplete')) return 'incomplete';
  if (isApiError(error, 'rate_limited')) return 'rate_limited';
  return 'unavailable';
}

/**
 * The add screen (spec 005 AC7, AC8, AC12), opened over the tabs. `?date=&meal=` come from a meal of the
 * Food tab; without `meal` (opened from Today) the meal is preselected from the time of day and can be
 * changed with chips. Scanning a barcode and creating a food (spec 006) are steps of this screen, like
 * the portion sheet, so the search, the meal and the day stay as they were. `?plan=1` is the plan mode
 * of spec 013 AC5: the foods go to the plan of a day in the horizon, and the shortcuts that read food
 * in front of the user (barcode, label, plate photo, sentence) are hidden. `?pick=recipe` is the picking
 * mode of spec 020 AC9: a food and its portion go to the recipe being made, the screen above which this
 * one opened; there are no meals, quick adds, shortcuts or recipes.
 */
export default function FoodAddRoute() {
  const me = useMe();
  const today = useToday();
  const params = useLocalSearchParams<{
    date?: string;
    meal?: string;
    foodId?: string;
    portion?: string;
    plan?: string;
    describe?: string;
    photo?: string;
    scan?: string;
    pick?: string;
    /**
     * `dish`: the food and portion come from a dish screen opened alone (spec 025 AC3); `community`:
     * from a community recipe's screen (spec 026 AC8); `coach`: a food the coach named, without a portion
     * (spec 033 AC16).
     */
    via?: string;
  }>();
  // The meal is chosen once, when the screen opens: it must not change while the user adds foods.
  const [timeMeal] = useState(() => {
    const now = new Date();
    return mealTypeForTime(now.getHours() * 60 + now.getMinutes());
  });
  if (!me.data?.profile) return <BlockingState />;

  const pickMode = params.pick === 'recipe';
  const planMode = params.plan === '1' && !pickMode;
  const requestedDate = IsoDateSchema.safeParse(params.date);
  const date = !requestedDate.success
    ? today
    : planMode
      ? // A plan goes from today to the end of the horizon (spec 013 AC1).
        canPlan(requestedDate.data, today)
        ? requestedDate.data
        : today
      : requestedDate.data <= today &&
          // The Food tab offers 6 days back; a day screen of the week view 27 (spec 010 AC12).
          requestedDate.data >= addDays(today, -WEEK_VIEW.addDaysBack)
        ? requestedDate.data
        : today;
  const requestedMeal = MealTypeSchema.safeParse(params.meal);
  const fromRecipeScreen = params.via === 'dish' || params.via === 'community';
  return (
    <FoodAdd
      date={date}
      today={today}
      initialMeal={requestedMeal.success ? requestedMeal.data : timeMeal}
      mealFixed={requestedMeal.success}
      showNumbers={showsFoodNumbers(me.data.profile.safetyFlags)}
      // A dish's or a community recipe's "Planificar" brings it to the plan of a day (spec 025 AC3,
      // spec 026 AC8); a feedback suggestion is for the log only.
      suggested={
        pickMode || (planMode && !fromRecipeScreen)
          ? null
          : params.via === 'coach'
            ? coachFood(params.foodId)
            : suggestedFood(params.foodId, params.portion, fromRecipeScreen ? 'search' : 'recent')
      }
      planMode={planMode}
      pickMode={pickMode}
      startDescribing={params.describe === '1' && !planMode && !pickMode}
      startCamera={
        planMode || pickMode
          ? null
          : params.photo === '1'
            ? 'meal'
            : params.scan === '1'
              ? 'code'
              : null
      }
    />
  );
}

/** A food and portion opened with the add screen, from the route params. */
interface SuggestedFood {
  foodId: string;
  /** Null: the last one the user logged, or the food's first serving. */
  portion: Portion | null;
  /** `recent` for a suggestion of the daily feedback (spec 008 AC16), `search` for a dish's version. */
  inputMethod: 'recent' | 'search';
  /** Cancelling goes back to the screen that opened it (the coach's answer), not to the search. */
  peek?: boolean;
}

const coachFood = (foodId: string | undefined): SuggestedFood | null =>
  foodId ? { foodId, portion: null, inputMethod: 'search', peek: true } : null;

function suggestedFood(
  foodId: string | undefined,
  portion: string | undefined,
  inputMethod: SuggestedFood['inputMethod'],
): SuggestedFood | null {
  if (!foodId || !portion) return null;
  try {
    const parsed = PortionSchema.safeParse(JSON.parse(portion));
    return parsed.success ? { foodId, portion: parsed.data, inputMethod } : null;
  } catch {
    return null;
  }
}

function FoodAdd({
  date,
  today,
  initialMeal,
  mealFixed,
  showNumbers,
  suggested,
  planMode,
  pickMode,
  startDescribing,
  startCamera,
}: {
  date: string;
  today: string;
  initialMeal: MealType;
  mealFixed: boolean;
  showNumbers: boolean;
  suggested: SuggestedFood | null;
  /** Spec 013 AC5: the foods go to the plan of `date`, not to the log. */
  planMode: boolean;
  /** Spec 020 AC9: a food and its portion go to the recipe being made, then the screen closes. */
  pickMode: boolean;
  /** `?describe=1`: opens on "Describe lo que has comido" (the assistant's data-entry reply, spec 015 AC9). */
  startDescribing: boolean;
  /** `?photo=1` opens the camera on the meal (the + sheet), `?scan=1` on the barcode (spec 038). */
  startCamera: CameraMode | null;
}) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const online = useOnline();
  const actions = useFoodLogActions();
  const planActions = usePlanActions();
  const planUndo = usePlanUndo();
  const plan = usePlan(today);
  // The API refuses more than 150 planned items on a day: say so here instead (spec 013 Limits).
  const dayFull =
    planMode &&
    (plan.data?.mealItems ?? []).filter((item) => item.localDate === date).length >=
      PLAN_LIMITS.itemsPerDayMax;
  const setFavourite = useSetFavouriteFood();
  const saveFood = useSaveCustomFood();
  const deferredDelete = useDeferredFoodDelete();
  const barcodes = useBarcodeLookup();
  const mealDraft = useMealDraft();
  const photosAllowed = useMealPhotosAllowed();
  const photoSettings = useMealPhotoSettings({ enabled: photosAllowed });
  const { upload: uploadPhoto } = useMealPhotoWrites();
  const undo = useFoodUndo();
  const recents = useRecentFoods(locale);
  const favourites = useFavouriteFoods(locale);
  const ownFoods = useCustomFoods(locale);
  const [step, setStep] = useState<Step>(() =>
    startDescribing
      ? { kind: 'describe', text: '' }
      : startCamera
        ? { kind: 'camera', mode: startCamera, direct: true }
        : { kind: 'search' },
  );
  // A suggestion of the daily feedback opens its portion sheet once, with the suggested portion; the
  // food is in the cache already (the feedback card put it there). Nothing is logged until "Añadir".
  const suggestion = useFood(suggested?.foodId ?? null, locale);
  const suggestionShown = useRef(false);
  useEffect(() => {
    if (!suggested || suggestionShown.current || !suggestion.data) return;
    suggestionShown.current = true;
    setStep({
      kind: 'portion',
      food: suggestion.data,
      inputMethod: suggested.inputMethod,
      ...(suggested.portion ? { portion: suggested.portion } : {}),
    });
  }, [suggested, suggestion.data]);
  const [mealType, setMealType] = useState(initialMeal);
  const [query, setQuery] = useState('');
  /** What just happened ("Añadido: 2 huevos"), shown above the search. */
  const [done, setDone] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const a = t.food.add;
  const c = t.food.custom;
  const s = t.food.scan;
  const r = t.food.recipe;

  // The recipe screen above this one closed after "Guardar": a new recipe is logged now (spec 020
  // AC13), an edited one only says it was saved (AC16). A picker never logs.
  useSavedRecipe(({ food, created }) => {
    if (pickMode) return;
    if (created) return setStep({ kind: 'portion', food, inputMethod: 'custom' });
    setDone(format(c.saved, { food: food.name }));
    setStep({ kind: 'search' });
  });
  // A version chosen on the dish screen above opens its portion here, for the log or the plan of this
  // day (spec 025 AC3). A picker never opens a dish (D24).
  useDishChoice((food) => {
    if (!pickMode) setStep({ kind: 'portion', food, inputMethod: 'search' });
  });

  // Results follow the typing after a short pause; an emptied field shows the recents at once.
  const debounced = useDebouncedValue(query, SEARCH_DEBOUNCE_MS).trim();
  const searching =
    online &&
    debounced.length >= FOOD_LOG_LIMITS.searchMinLength &&
    query.trim().length >= FOOD_LOG_LIMITS.searchMinLength;
  const search = useFoodSearch(searching ? debounced : '', locale);

  // A food whose delete can still be undone is already gone from every list. A recipe, a dish's
  // version too, is not an ingredient of another (spec 020 AC9, AC14; spec 025 D24).
  const shown = (food: Food) =>
    food.id !== deferredDelete.pending?.id &&
    !(pickMode && (food.origin === 'recipe' || food.origin === 'dish'));
  const favouriteIds = new Set((favourites.data ?? []).map((food) => food.id));
  const lastPortion = (food: Food): Portion | null =>
    recents.data?.find((recent) => recent.food.id === food.id)?.lastPortion ?? null;
  const toggleFavourite = (food: Food) =>
    setFavourite.mutate({ food, favourite: !favouriteIds.has(food.id), locale });

  const close = () => (router.canGoBack() ? router.back() : router.replace('/food'));
  const toSearch = () => setStep({ kind: 'search' });
  /** Back to the search with a confirmation, so several foods can be added in a row (AC8). */
  const afterAdd = (label: string, portion: string | null) => {
    setDone(
      format(planMode ? t.plan.added : a.added, {
        food: portion ? `${label} · ${portion}` : label,
      }),
    );
    setQuery('');
    toSearch();
  };
  /** "Añadir al plan" (spec 013 AC5): the planned row, with an undo that removes it. */
  const addPlanned = (item: NewPlannedItem, food: Food | null) =>
    dayFull
      ? null
      : planActions.addItem(item, food, (row) => format(t.plan.added, { food: row.label }));

  /**
   * The food of a scanned or typed barcode (spec 006 AC3, AC8): first among the foods the device holds,
   * which also works without a connection, then from the API.
   */
  const findBarcode = async (barcode: string) => {
    const cached = barcodes.cached(barcode, locale);
    if (cached) return setStep({ kind: 'portion', food: cached, inputMethod: 'barcode' });
    if (!online) return setStep({ kind: 'miss', barcode, reason: 'offline' });
    setLooking(true);
    try {
      const food = await barcodes.fetch(barcode, locale);
      setStep({ kind: 'portion', food, inputMethod: 'barcode' });
    } catch (error) {
      setStep({ kind: 'miss', barcode, reason: missReason(error) });
    } finally {
      setLooking(false);
    }
  };

  /** "Leer la etiqueta con una foto" of AC6: the photo is taken here and the form reads it. */
  const photographLabel = async (barcode: string) => {
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const photo = await pickPhoto('camera');
      if (photo.status === 'ok') setStep({ kind: 'custom', barcode, name: '', image: photo.image });
      if (photo.status === 'denied') setPhotoError(t.food.label.permission);
    } catch {
      setPhotoError(t.food.label.failed);
    } finally {
      setPhotoBusy(false);
    }
  };

  /** Sends the sentence or the photo and opens the draft (spec 007 AC4, AC5, AC10–AC12). */
  const prepareDraft = async (
    source: DraftSource,
    input: { text: string } | { image: ImageUpload },
  ) => {
    const run = ++draftRuns;
    const text = 'text' in input ? input.text : '';
    const photoUri =
      'image' in input ? `data:${input.image.mediaType};base64,${input.image.data}` : null;
    setStep({ kind: 'preparing', run, source, text, photoUri });
    const still = (current: Step) => current.kind === 'preparing' && current.run === run;
    let draft: MealDraftResponse;
    try {
      draft =
        'text' in input
          ? await mealDraft.mutateAsync({ kind: 'text', body: { text: input.text, locale } })
          : await mealDraft.mutateAsync({ kind: 'photo', body: { image: input.image, locale } });
    } catch (error) {
      const message = draftFailure(error, t.food.draft);
      setStep((current) =>
        still(current) ? { kind: 'draftFailed', source, text, message } : current,
      );
      return;
    }
    setStep((current) => {
      if (!still(current)) return current;
      if (draft.status === 'ok') {
        return {
          kind: 'draft',
          source,
          items: draft.items,
          unresolved: draft.unresolved,
          photoUri,
          image: 'image' in input ? input.image : null,
        };
      }
      const reason: MealUnreadableReason = draft.reason;
      const message =
        source === 'text' && reason === 'not_food'
          ? t.food.draft.notFoodText
          : t.food.draft.unreadable[reason];
      return { kind: 'draftFailed', source, text, message };
    });
  };

  if (step.kind === 'describe') {
    return (
      <MealTextInput
        initialText={step.text}
        online={online}
        onSubmit={(text) => void prepareDraft('text', { text })}
        onCancel={toSearch}
      />
    );
  }
  if (step.kind === 'camera') {
    return (
      <FoodCamera
        mode={step.mode}
        onMode={(mode) => setStep({ ...step, mode })}
        modes={pickMode ? ['code', 'label'] : ['meal', 'code', 'label']}
        online={online}
        busy={looking}
        notice={
          looking ? (
            <Notice tone="info" message={s.looking} testID="barcode-looking" />
          ) : online ? null : (
            <Notice tone="info" message={s.offline} testID="barcode-offline" />
          )
        }
        onCode={(barcode) => void findBarcode(barcode)}
        onPhoto={(mode, image) =>
          mode === 'meal'
            ? void prepareDraft('photo', { image })
            : setStep({ kind: 'custom', barcode: null, name: '', image })
        }
        onSearch={toSearch}
        onDescribe={pickMode ? null : () => setStep({ kind: 'describe', text: '' })}
        onClose={step.direct ? close : toSearch}
      />
    );
  }
  if (step.kind === 'preparing') {
    return (
      <Screen
        testID="meal-draft-preparing"
        footer={<Button variant="ghost" label={t.food.portion.cancel} onPress={toSearch} />}
      >
        <AppText variant="title" accessibilityRole="header">
          {t.food.draft.title}
        </AppText>
        {step.photoUri ? (
          <Image
            source={{ uri: step.photoUri }}
            style={styles.photo}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
          />
        ) : (
          <AppText tone="muted">«{step.text}»</AppText>
        )}
        <View style={styles.heading}>
          <ActivityIndicator color={colors.primary} />
          <AppText accessibilityLiveRegion="polite">{t.food.draft.preparing}</AppText>
        </View>
      </Screen>
    );
  }
  if (step.kind === 'draftFailed') {
    const { source, text } = step;
    return (
      <Screen
        testID="meal-draft-failed"
        footer={<Button variant="ghost" label={t.food.portion.cancel} onPress={toSearch} />}
      >
        <AppText variant="title" accessibilityRole="header">
          {t.food.draft.title}
        </AppText>
        <Notice tone="warning" message={step.message} testID="meal-draft-failed-message" />
        <Button
          label={source === 'photo' ? t.food.draft.retakePhoto : t.food.draft.editText}
          onPress={() =>
            setStep(
              source === 'photo' ? { kind: 'camera', mode: 'meal' } : { kind: 'describe', text },
            )
          }
          testID="meal-draft-retry"
        />
        <Button
          variant="secondary"
          label={t.food.draft.toSearch}
          onPress={toSearch}
          testID="meal-draft-to-search"
        />
      </Screen>
    );
  }
  if (step.kind === 'draft') {
    const { source } = step;
    return (
      <MealDraftView
        source={source}
        items={step.items}
        unresolved={step.unresolved}
        photoUri={step.photoUri}
        photoOption={photosAllowed ? <KeepPhotoSwitch note={t.food.photos.keepNote} /> : null}
        mealPicker={
          mealFixed ? null : (
            <ChoiceGroup
              label={a.meal}
              options={MEAL_TYPES.map((value) => ({ value, label: t.food.meals[value] }))}
              value={mealType}
              onChange={setMealType}
              testID="draft-meal"
            />
          )
        }
        showNumbers={showNumbers}
        favouriteIds={favouriteIds}
        onToggleFavourite={toggleFavourite}
        onSave={(entries) => {
          const items = actions.addDraft(entries, source, date, mealType);
          // After the foods, which never wait for it (spec 043 AC2).
          if (step.image && photosAllowed && photoSettings.data?.enabled) {
            void photoToKeep(step.image).then((image) =>
              uploadPhoto.mutate({ id: newId(), localDate: date, mealType, image }),
            );
          }
          setDone(
            format(t.food.item.added, {
              count:
                items.length === 1
                  ? t.food.foodsOne
                  : format(t.food.foodsOther, { count: String(items.length) }),
            }),
          );
          setQuery('');
          toSearch();
        }}
        onCancel={toSearch}
      />
    );
  }

  if (step.kind === 'portion') {
    const { food, inputMethod } = step;
    return (
      <PortionSheet
        // A version chosen on the dish screen replaces the open sheet's food: a new sheet, with that
        // food's servings (spec 025 AC3).
        key={food.id}
        food={food}
        initial={initialPortion(food, step.portion ?? lastPortion(food))}
        favourite={favouriteIds.has(food.id)}
        onToggleFavourite={() => toggleFavourite(food)}
        showNumbers={showNumbers}
        submitLabel={pickMode ? r.addToRecipe : planMode ? t.plan.addToPlan : t.food.portion.add}
        onSubmit={(portion) => {
          if (pickMode) {
            addRecipeIngredient(food, portion);
            return close();
          }
          const item = planMode
            ? addPlanned(
                { kind: 'food', foodId: food.id, portion, localDate: date, mealType },
                food,
              )
            : actions.addFood(food, portion, inputMethod, date, mealType);
          if (item) afterAdd(item.label, formatPortion(item, locale));
          else toSearch();
        }}
        onCancel={suggested?.peek && suggested.foodId === food.id ? close : toSearch}
      >
        {food.origin === 'dish' && !pickMode ? (
          <DishLink food={food} mode={planMode ? 'plan' : 'log'} />
        ) : null}
        {/* Another user's recipe from the community is a recipe too, but not one to edit (spec 026). */}
        {isOwnFood(food) && ownFoods.data?.some((f) => f.id === food.id) && !pickMode ? (
          <View style={styles.gap}>
            <Button
              variant="secondary"
              label={c.edit}
              accessibilityLabel={format(c.editFood, { food: food.name })}
              onPress={() =>
                food.origin === 'recipe'
                  ? router.push({ pathname: '/food/recipe', params: { id: food.id } })
                  : setStep({ kind: 'custom', food, barcode: food.barcode, name: food.name })
              }
              testID="custom-food-edit"
            />
            <Button
              variant="ghost"
              label={c.delete}
              accessibilityLabel={format(c.deleteFood, { food: food.name })}
              onPress={() => {
                deferredDelete.request(food);
                setDone(null);
                toSearch();
              }}
              testID="custom-food-delete"
            />
          </View>
        ) : null}
      </PortionSheet>
    );
  }
  if (step.kind === 'quick') {
    return (
      <QuickAddForm
        initialName={step.name}
        onSubmit={(values) => {
          const item = planMode
            ? addPlanned({ kind: 'quick_add', ...values, localDate: date, mealType }, null)
            : actions.addQuick(values, date, mealType);
          if (item) afterAdd(item.label, null);
          else toSearch();
        }}
        onCancel={toSearch}
      />
    );
  }
  if (step.kind === 'miss') {
    const { barcode } = step;
    return (
      <ProductNotFound
        barcode={barcode}
        reason={step.reason}
        busy={looking || photoBusy}
        showNumbers={showNumbers}
        error={photoError}
        onRetry={() => void findBarcode(barcode)}
        onLabelPhoto={() => void photographLabel(barcode)}
        onByHand={() => setStep({ kind: 'custom', barcode, name: '' })}
        onQuickAdd={pickMode ? null : () => setStep({ kind: 'quick', name: '' })}
        onScanAnother={() => setStep({ kind: 'camera', mode: 'code' })}
        onCancel={toSearch}
      />
    );
  }
  if (step.kind === 'custom') {
    const editing = step.food;
    return (
      <CustomFoodForm
        food={editing}
        barcode={step.barcode}
        initialName={step.name}
        initialImage={step.image}
        showNumbers={showNumbers}
        labelPhoto={!planMode}
        onSubmit={(request) => {
          // Optimistic and queued: the food is in the lists at once, also without a connection.
          const id = editing?.id ?? newId();
          saveFood.mutate({ id, request });
          const food = customFoodAsFood(id, request);
          if (editing) {
            setDone(format(c.saved, { food: food.name }));
            return toSearch();
          }
          // A new food is for logging now: its portion comes next.
          const inputMethod = request.origin === 'label' ? 'label' : 'custom';
          setStep({ kind: 'portion', food, inputMethod });
        }}
        onCancel={toSearch}
      />
    );
  }

  const row = (food: Food, inputMethod: AddMethod) => (
    <FoodRow
      key={food.id}
      food={food}
      portion={initialPortion(food, lastPortion(food))}
      showNumbers={showNumbers}
      favourite={favouriteIds.has(food.id)}
      onPress={() => setStep({ kind: 'portion', food, inputMethod })}
      onToggleFavourite={() => toggleFavourite(food)}
    />
  );
  const spinner = (
    <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
  );

  let list;
  if (searching) {
    const results = (search.data ?? []).filter(shown);
    const settled = search.isSuccess && !search.isPlaceholderData;
    list = (
      <View testID="food-results">
        <View style={styles.heading}>
          <AppText variant="label" accessibilityRole="header">
            {a.results}
          </AppText>
          {search.isFetching ? spinner : null}
        </View>
        {search.isError ? (
          <View style={styles.gap}>
            <Notice tone="danger" message={a.searchError} testID="food-search-error" />
            <Button
              variant="secondary"
              label={t.common.retry}
              onPress={() => void search.refetch()}
            />
          </View>
        ) : settled && results.length === 0 ? (
          <View style={styles.gap} testID="food-no-results">
            <AppText tone="muted">{format(a.noResults, { query: debounced })}</AppText>
            <Button
              variant="secondary"
              label={format(c.createNamed, { query: debounced })}
              onPress={() => setStep({ kind: 'custom', barcode: null, name: debounced })}
              testID="custom-food-query"
            />
            {pickMode ? null : (
              <Button
                variant="secondary"
                label={format(a.quickAddQuery, { query: debounced })}
                onPress={() => setStep({ kind: 'quick', name: debounced })}
                testID="quick-add-query"
              />
            )}
          </View>
        ) : (
          <View style={search.isPlaceholderData ? styles.stale : undefined}>
            {results.map((food) => row(food, 'search'))}
          </View>
        )}
      </View>
    );
  } else {
    const recentFoods = (recents.data ?? []).filter((recent) => shown(recent.food));
    const favouriteFoods = (favourites.data ?? []).filter(shown);
    const myFoods = (ownFoods.data ?? []).filter(shown);
    list =
      recentFoods.length === 0 && favouriteFoods.length === 0 && myFoods.length === 0 ? (
        recents.isLoading || favourites.isLoading || ownFoods.isLoading ? (
          spinner
        ) : (
          <AppText tone="muted" testID="food-add-hint">
            {a.hint}
          </AppText>
        )
      ) : (
        <>
          {recentFoods.length > 0 ? (
            <View testID="food-recents">
              <AppText variant="label" accessibilityRole="header">
                {a.recents}
              </AppText>
              {recentFoods.map((recent) => row(recent.food, 'recent'))}
            </View>
          ) : null}
          {favouriteFoods.length > 0 ? (
            <View testID="food-favourites">
              <AppText variant="label" accessibilityRole="header">
                {a.favourites}
              </AppText>
              {favouriteFoods.map((food) => row(food, 'favourite'))}
            </View>
          ) : null}
          {myFoods.length > 0 ? (
            <View testID="food-mine">
              <AppText variant="label" accessibilityRole="header">
                {c.mine}
              </AppText>
              {myFoods.map((food) => row(food, 'search'))}
            </View>
          ) : null}
        </>
      );
  }

  const deleted = deferredDelete.pending;
  return (
    <Screen
      // The picker opens over the recipe screen, itself over an add screen: each has its own id.
      testID={pickMode ? 'food-pick-screen' : 'food-add-screen'}
      footer={
        <>
          {pickMode ? null : deleted ? (
            <UndoToast
              message={format(c.deleted, { food: deleted.name })}
              onUndo={deferredDelete.undo}
            />
          ) : planMode ? (
            planUndo ? (
              <UndoToast
                message={planUndo.message}
                onUndo={() => {
                  planActions.undo(planUndo);
                  setDone(null);
                }}
              />
            ) : null
          ) : undo?.kind === 'added' ? (
            <UndoToast
              message={format(t.food.item.added, {
                count:
                  undo.items.length === 1
                    ? t.food.foodsOne
                    : format(t.food.foodsOther, { count: String(undo.items.length) }),
              })}
              onUndo={() => {
                actions.undo(undo);
                setDone(null);
              }}
            />
          ) : null}
          {pickMode ? (
            <Button
              variant="ghost"
              label={t.food.portion.cancel}
              onPress={close}
              testID="food-add-cancel"
            />
          ) : (
            <Button label={a.done} onPress={close} testID="food-add-done" />
          )}
        </>
      }
    >
      {pickMode ? (
        <AppText variant="title" accessibilityRole="header" testID="food-add-pick-title">
          {r.pickTitle}
        </AppText>
      ) : planMode ? (
        <AppText variant="title" testID="food-add-plan-title">
          {/* "Planificar · Cena del jueves 27" (spec 013 AC5). */}
          {mealFixed
            ? format(t.plan.addTitle, {
                meal: t.food.meals[mealType],
                day: formatWeekdayLongDay(date, locale),
              })
            : format(t.plan.addTitleDay, { day: formatWeekdayLongDay(date, locale) })}
        </AppText>
      ) : (
        <View>
          <AppText variant="title">
            {mealFixed ? format(a.titleMeal, { meal: t.food.meals[mealType] }) : a.title}
          </AppText>
          {date === today ? null : <AppText tone="muted">{formatWeekdayDay(date, locale)}</AppText>}
        </View>
      )}
      {mealFixed || pickMode ? null : (
        <ChoiceGroup
          label={a.meal}
          options={MEAL_TYPES.map((value) => ({ value, label: t.food.meals[value] }))}
          value={mealType}
          onChange={setMealType}
          testID="food-add-meal"
        />
      )}
      {done ? <Notice tone="success" message={`✓ ${done}`} testID="food-added" /> : null}
      {pickMode ? null : planMode ? <PlanRejectedNotice /> : <FoodRejectedNotice />}
      {dayFull ? <Notice tone="info" message={t.plan.dayFull} testID="plan-day-full" /> : null}
      <View style={styles.searchRow}>
        <View style={styles.searchField}>
          <TextField
            label={a.search}
            placeholder={a.searchPlaceholder}
            value={query}
            onChangeText={setQuery}
            maxLength={FOOD_LOG_LIMITS.searchMaxLength}
            // No autofocus (human, 2026-11-27): the keyboard opens when the user taps the field, so
            // the recents, favourites and shortcuts are in view first, and after each addition.
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            inputMode="search"
            testID="food-search"
          />
        </View>
        {/* The shortcuts that read food in front of the user are not for planning (spec 013 AC5). */}
        {planMode ? null : (
          <Button
            variant="secondary"
            label={s.open}
            accessibilityLabel={s.openLabel}
            onPress={() => setStep({ kind: 'camera', mode: 'code' })}
            testID="food-scan"
          />
        )}
      </View>
      {planMode || pickMode ? null : (
        <View style={styles.shortcuts}>
          <View style={styles.shortcut}>
            <Button
              variant="secondary"
              label={t.food.shortcuts.photo}
              accessibilityLabel={t.food.shortcuts.photoLabel}
              onPress={() => setStep({ kind: 'camera', mode: 'meal' })}
              disabled={!online}
              testID="food-plate-photo"
            />
          </View>
          <View style={styles.shortcut}>
            <Button
              variant="secondary"
              label={t.food.shortcuts.describe}
              accessibilityLabel={t.food.shortcuts.describeLabel}
              onPress={() => setStep({ kind: 'describe', text: '' })}
              disabled={!online}
              testID="food-describe"
            />
          </View>
        </View>
      )}
      {online ? null : (
        <>
          <Notice tone="info" message={a.offline} testID="food-search-offline" />
          {planMode || pickMode ? null : (
            <Notice
              tone="info"
              message={t.food.shortcuts.offline}
              testID="food-shortcuts-offline"
            />
          )}
        </>
      )}
      {list}
      <Button
        variant="secondary"
        label={c.create}
        onPress={() => setStep({ kind: 'custom', barcode: null, name: '' })}
        testID="custom-food-open"
      />
      {pickMode ? null : (
        <>
          <Button
            variant="secondary"
            label={r.create}
            onPress={() => router.push('/food/recipe')}
            testID="recipe-open"
          />
          <Button
            variant="secondary"
            label={a.quickAdd}
            onPress={() => setStep({ kind: 'quick', name: '' })}
            testID="quick-add-open"
          />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
    minHeight: 24,
  },
  gap: { gap: tokens.space.sm, marginTop: tokens.space.sm },
  stale: { opacity: 0.5 },
  // The scan button sits beside the field, level with its input (the label is above it).
  searchRow: { flexDirection: 'row', alignItems: 'flex-end', gap: tokens.space.sm },
  searchField: { flex: 1 },
  shortcuts: { flexDirection: 'row', gap: tokens.space.sm },
  shortcut: { flex: 1 },
  photo: { width: '100%', aspectRatio: 4 / 3, maxHeight: 140, borderRadius: tokens.radius.md },
});
