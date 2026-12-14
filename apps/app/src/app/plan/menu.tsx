import type { MealPlan, MealPlanRequest, MealType } from '@pt/contracts';
import {
  acceptMealPlan,
  alternativesFor,
  applyAlternative,
  buildMealPlan,
  mealPlanAvailability,
  mealPlanDayChoices,
  mealPlanDays,
  mealPlanInputFrom,
  removeSlot,
  replanDay,
  type MealPlanInput,
} from '@pt/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { BlockingState } from '@/components/BlockingState';
import { Button } from '@/components/Button';
import { MealPlanForm, type MealPlanFormValues } from '@/components/MealPlanForm';
import { MealPlanPreview, type OpenAlternatives } from '@/components/MealPlanPreview';
import { Notice } from '@/components/Notice';
import { Screen } from '@/components/Screen';
import { useI18n } from '@/hooks/useI18n';
import { usePlanActions } from '@/hooks/usePlanActions';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { useMe, useMealPlanSources } from '@/lib/api';
import { newId } from '@/lib/id';
import { queryClient } from '@/lib/query';
import { MENU_UNDO_MS } from '@/lib/planUndo';

/** A proposal on the device: the request, the plan and the seed each day was last built with. */
interface Proposal {
  request: MealPlanRequest;
  plan: MealPlan;
  seeds: Readonly<Record<string, number>>;
}

/** The first proposal of a request; "Otra propuesta" moves a day's seed on from it (AC6, AC7). */
const FIRST_SEED = 0;

/**
 * "Proponer menú" (spec 025 part b): the form (AC4), then the proposed menu built on the device by
 * `@pt/core` from the cached dishes, targets and plan (AC5–AC7, AC9), and "Añadir al plan" as one plan
 * write with a 10-second undo (AC8). Never offered with `ed_soft_stop` or `pregnancy` (AC14, AC15).
 * `?week=` (a Monday) comes from the planner: next week's opens on "La semana que viene".
 */
export default function MealPlanRoute() {
  const me = useMe();
  const today = useToday();
  const { week } = useLocalSearchParams<{ week?: string }>();
  if (!me.data?.profile) return <BlockingState />;
  const nextWeek = week !== undefined && week === mealPlanDayChoices(today).nextWeek[0];
  return <MealPlanScreen today={today} startNextWeek={nextWeek} />;
}

function MealPlanScreen({ today, startNextWeek }: { today: string; startNextWeek: boolean }) {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const me = useMe();
  const actions = usePlanActions();
  const f = t.mealPlan.form;
  const p = t.mealPlan.preview;
  const [values, setValues] = useState<MealPlanFormValues>(() => ({
    option: startNextWeek ? 'next_week' : 'rest_of_week',
    picked: [],
    mealsPerDay: 4,
    maxPrepMinutes: null,
    useOwnRecipes: false,
  }));
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [changing, setChanging] = useState<OpenAlternatives | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const sources = useMealPlanSources(today, locale, { ownRecipes: values.useOwnRecipes });
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const choices = mealPlanDayChoices(today);
  const days = mealPlanDays(values.option, values.picked, choices);
  const profile = me.data?.profile ?? null;
  const availability = mealPlanAvailability(
    profile?.safetyFlags ?? [],
    profile !== null && me.data?.targets !== null,
  );

  /** The plan's input for a request, from what the device holds now; null when none is offered. */
  const inputFor = (request: MealPlanRequest): MealPlanInput | null => {
    if (sources.status !== 'ready') return null;
    const start = mealPlanInputFrom(request, sources.sources);
    return start.ok ? start.input : null;
  };

  // Opened by a link with a flag that offers no menus: the planner's line instead (AC14, AC15).
  if (availability !== 'ok') {
    return (
      <Screen
        testID="meal-plan-unavailable"
        footer={<Button variant="ghost" label={f.cancel} onPress={close} />}
      >
        <Notice
          tone="info"
          message={
            availability === 'ed_soft_stop'
              ? t.mealPlan.edSoftStop
              : availability === 'pregnancy'
                ? t.mealPlan.pregnancy
                : f.noTargets
          }
        />
      </Screen>
    );
  }

  if (proposal) {
    const input = inputFor(proposal.request);
    const update = (plan: MealPlan, seeds = proposal.seeds) => {
      setChanging(null);
      setNotice(null);
      setProposal({ ...proposal, plan, seeds });
    };
    const accept = () => {
      // The hard rules again, with the profile of the tap (D14).
      const now = inputFor(proposal.request);
      if (!now) return setNotice(f.loadError);
      const result = acceptMealPlan(proposal.plan, now, newId, new Date().toISOString());
      const count = result.items.length;
      if (count === 0) return setNotice(p.nothing);
      const added = count === 1 ? p.acceptedOne : format(p.acceptedOther, { count: String(count) });
      const skipped =
        result.skipped > 0 ? format(p.skipped, { count: String(result.skipped) }) : null;
      actions.saveWithUndo(
        result.changes,
        result.undo,
        skipped ? `${added}. ${skipped}` : added,
        MENU_UNDO_MS,
      );
      close();
    };
    return (
      <MealPlanPreview
        plan={proposal.plan}
        changing={changing}
        onChange={(date: string, mealType: MealType) =>
          input &&
          setChanging({
            date,
            mealType,
            alternatives: alternativesFor(proposal.plan, input, date, mealType),
          })
        }
        onPickAlternative={(alternative) => update(applyAlternative(proposal.plan, alternative))}
        onCloseAlternatives={() => setChanging(null)}
        onRemove={(date, mealType) =>
          input && update(removeSlot(proposal.plan, input, date, mealType))
        }
        onAnother={(date) => {
          if (!input) return;
          const seed = (proposal.seeds[date] ?? proposal.request.seed) + 1;
          update(replanDay(proposal.plan, input, date, seed), { ...proposal.seeds, [date]: seed });
        }}
        notice={notice}
        onAccept={accept}
        onBack={() => {
          setChanging(null);
          setNotice(null);
          setProposal(null);
        }}
      />
    );
  }

  const request: MealPlanRequest = {
    days,
    mealsPerDay: values.mealsPerDay,
    maxPrepMinutes: values.maxPrepMinutes,
    useOwnRecipes: values.useOwnRecipes,
    seed: FIRST_SEED,
  };
  const status =
    sources.status === 'loading' ? (
      <ActivityIndicator
        color={colors.primary}
        accessibilityLabel={f.loading}
        testID="meal-plan-loading"
      />
    ) : sources.status === 'offline' ? (
      <Notice tone="info" message={f.offline} testID="meal-plan-offline" />
    ) : sources.status === 'error' ? (
      <Notice tone="danger" message={f.loadError} testID="meal-plan-error">
        <Button
          variant="secondary"
          label={t.common.retry}
          // The pieces that failed are among the screen's active queries.
          onPress={() => void queryClient.refetchQueries({ type: 'active' })}
          testID="meal-plan-retry"
        />
      </Notice>
    ) : null;

  return (
    <MealPlanForm
      values={values}
      onChange={setValues}
      choices={choices}
      today={today}
      prefs={me.data?.dietaryPrefs ?? null}
      dayCount={days.length}
      status={status}
      canSubmit={sources.status === 'ready'}
      onSubmit={() => {
        const input = inputFor(request);
        if (!input) return;
        setProposal({ request, plan: buildMealPlan(input), seeds: {} });
      }}
      onCancel={close}
    />
  );
}
