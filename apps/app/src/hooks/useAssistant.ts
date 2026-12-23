import type {
  AssistantAction,
  AssistantContextRef,
  AssistantSuggestion,
  AssistantTopic,
  KnowledgeSourceId,
  Profile,
} from '@pt/contracts';
import {
  coachOffered,
  coachSuggestionData,
  KNOWLEDGE_SOURCES,
  readinessLine,
  suggestedQuestions,
} from '@pt/core';
import { useRouter, type Href } from 'expo-router';
import { Linking } from 'react-native';
import { useEntitlements, useMe, useReview, useWorkouts } from '@/lib/api';
import { useTodayPlan, useTodayReadiness } from './useCheckin';
import { useToday } from './useToday';

/**
 * The coach on this account (spec 033 AC1, AC4): on the plan, and not with an eating-disorder signal or a
 * pregnancy. `cap` and `remaining` are the answers of a day; null while it is not offered.
 */
export function useCoach(profile: Profile): { cap: number; remaining: number } | null {
  const allowance = useEntitlements().data?.features.coach;
  if (!allowance || allowance.cap === 0 || !coachOffered(profile.safetyFlags)) return null;
  return { cap: allowance.cap, remaining: allowance.remaining };
}

/**
 * The suggested questions of the assistant (spec 015 AC1, AC2, AC14), from what the app already has: the
 * applied goal and flags, whether there is a weekly review, and whether today's readiness changes the
 * training (the readiness line says so: a cut routine session or a lighter activity). With the coach, the
 * questions only it answers come too, each when there is data for it (spec 033 AC17).
 */
export function useAssistantSuggestions(
  profile: Profile,
  topic: AssistantTopic | null,
  coach: boolean,
): AssistantSuggestion[] {
  const today = useToday();
  const review = useReview(today);
  const { checkin, readiness } = useTodayReadiness();
  const plan = useTodayPlan(profile);
  const workouts = useWorkouts(today, { enabled: coach });
  const targets = useMe().data?.targets ?? null;
  const line = readinessLine(readiness, plan, checkin?.sleepMinutes != null);
  return suggestedQuestions(
    {
      goalApplied: profile.goal,
      flags: profile.safetyFlags,
      hasReview: Boolean(review.data?.review),
      readinessChanged: line.type === 'routine' || line.type === 'activity',
      coach: coach ? coachSuggestionData(workouts.data ?? [], targets !== null, today) : null,
    },
    topic,
  );
}

/** Where each part of the user's data an answer used opens (AC3). */
function refHref(ref: AssistantContextRef, today: string): Href {
  switch (ref) {
    case 'targets':
      // "Tus datos" shows the targets with "¿Cómo se calcula?".
      return '/settings/profile';
    case 'today_food':
      return '/food';
    case 'session':
      return '/training';
    case 'readiness':
      return { pathname: '/checkin/[date]', params: { date: today } };
    case 'review':
      return '/review';
    case 'weight_trend':
    case 'history':
      return '/progress';
    case 'profile':
    case 'memory':
      return '/settings/about-me';
  }
}

/** The buttons under a reply open a screen and never change data (AC8, AC9, AC12, AC13). */
const ACTION_HREF: Record<AssistantAction, Href> = {
  open_injuries: '/settings/profile',
  open_profile: '/settings/profile',
  open_meal_text: { pathname: '/food/add', params: { describe: '1' } },
  open_workout_text: '/training/describe',
  open_menu: '/plan/menu',
  open_program: '/training/program-ai',
  open_routine: '/training/routine',
  open_adaptation: '/training/adaptation',
};

export function useAssistantNavigation() {
  const router = useRouter();
  const today = useToday();
  return {
    openRef: (ref: AssistantContextRef) => router.push(refHref(ref, today)),
    openAction: (action: AssistantAction) => router.push(ACTION_HREF[action]),
    /**
     * A food has no page of its own: the add screen opens on its portion, with its values, and nothing is
     * logged until "Añadir" (spec 033 AC16).
     */
    openFood: (id: string) =>
      router.push({ pathname: '/food/add', params: { foodId: id, via: 'coach' } }),
    openExercise: (id: string) =>
      router.push({ pathname: '/training/exercises/[id]', params: { id } }),
    /** A published guideline opens its page; the app's own rules open "¿Cómo se calcula?". */
    openSource: (id: KnowledgeSourceId) => {
      const url = KNOWLEDGE_SOURCES[id].url;
      if (url) void Linking.openURL(url);
      else router.push('/settings/profile');
    },
  };
}
