import { strengthDeviceContext } from '@pt/api-client';
import { liveCelebration, type RecordCelebration } from '@pt/core';
import { NotificationFeedbackType, notificationAsync } from 'expo-haptics';
import { useState } from 'react';
import { useApplySetToStanding, useMe, useStrengthStanding, useWeights } from '@/lib/api';
import { dispatchSession, readSession, type SessionSlot } from '@/lib/liveSession';
import { useI18n } from './useI18n';
import { useToday } from './useToday';

/** A celebration on screen: `key` is the set that raised it, so a new one restarts its timer. */
export interface ShownCelebration {
  key: string;
  exercise: string;
  celebration: RecordCelebration;
}

/**
 * The record celebration of a live session (spec 024 AC1–AC3, AC15). Call `onSetCompleted` once a set
 * is completed: it celebrates a beaten best of a weight exercise done before, once per exercise and
 * session (`markCelebrated`), with a success haptic and the percentile and league rise from the cached
 * standing; then it places the set in the cached standing, so the card and "Ligas" follow offline.
 */
export function useRecordCelebration(slot: SessionSlot, live: boolean) {
  const { locale } = useI18n();
  const today = useToday();
  const me = useMe();
  const weights = useWeights(today, { enabled: live });
  const standing = useStrengthStanding(locale, today, { enabled: live });
  const applySet = useApplySetToStanding();
  const [shown, setShown] = useState<ShownCelebration | null>(null);

  const onSetCompleted = (uid: string, setId: string) => {
    const session = readSession(slot);
    const context = strengthDeviceContext(me.data, weights.data, today);
    if (!session || session.mode !== 'live' || !context) return;
    const exercise = session.exercises.find((e) => e.uid === uid);
    const set = exercise?.sets.find((s) => s.id === setId);
    if (!exercise || !set?.completedAt) return;
    const celebration = liveCelebration({
      session,
      uid,
      setId,
      standing: standing.data ?? null,
      context,
    });
    if (celebration) {
      dispatchSession(slot, { type: 'markCelebrated', exerciseId: celebration.exerciseId });
      // No haptics on the web: the celebration still shows.
      notificationAsync(NotificationFeedbackType.Success).catch(() => undefined);
      setShown({ key: setId, exercise: exercise.label, celebration });
    }
    // Every completed set: one can beat the 12-month best without beating the all-time one.
    if (exercise.tracking === 'weight_reps') {
      applySet({ exerciseId: exercise.exerciseId, set: set.values }, context);
    }
  };

  return { shown, dismiss: () => setShown(null), onSetCompleted };
}
