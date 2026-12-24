import { useSegments } from 'expo-router';
import { useEffect, useRef } from 'react';
import { useChallengeState } from '@/hooks/useChallengeState';
import { useChallengeActions } from '@/lib/api';
import { clearChallengeToast, offerChallengeToast } from '@/lib/challengeToast';
import { useSession } from '@/lib/liveSession';
import { useRecordToast } from '@/lib/recordToast';

/**
 * Tells a completed challenge and the new achievements once (spec 036 AC7, AC10): on a tab, after the live
 * session and any record toast. It draws nothing; `useTabToasts` shows it.
 */
export function ChallengeEvents() {
  const { data, today, query } = useChallengeState();
  const { mutate } = useChallengeActions().seen;
  const onTab = useSegments()[0] === '(tabs)';
  const training = useSession('live') !== null;
  const record = useRecordToast() !== null;
  const told = useRef(new Set<string>());
  const on = data?.status === 'on';
  const unseen = on ? data.unseen : null;

  useEffect(() => {
    if (!unseen || !onTab || training || record) return;
    // Once per run too, if saying so to the API fails
    const challenges = unseen.challenges.filter((c) => !told.current.has(c.weekStart));
    const achievements = unseen.achievements.filter((code) => !told.current.has(code));
    if (challenges.length + achievements.length === 0) return;
    const weeks = challenges.map((c) => c.weekStart);
    for (const key of [...weeks, ...achievements]) told.current.add(key);
    offerChallengeToast({ challenges, achievements, recognised: [] });
    mutate({ challenges: weeks, achievements });
  }, [unseen, onTab, training, record, mutate]);

  useEffect(() => {
    if (!on) clearChallengeToast();
  }, [on]);

  // The app left open overnight: a new day can be a new week
  const day = useRef(today);
  const { refetch } = query;
  useEffect(() => {
    if (day.current === today) return;
    day.current = today;
    if (on) void refetch();
  }, [today, on, refetch]);
  return null;
}
