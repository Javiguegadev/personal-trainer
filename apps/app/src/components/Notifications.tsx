import type { NotificationTarget } from '@pt/contracts';
import { isApiError } from '@pt/api-client';
import { usePathname, useRouter, useSegments, type Href } from 'expo-router';
import { useEffect } from 'react';
import { useNotificationSync } from '@/hooks/useNotificationSync';
import { api, useProposals } from '@/lib/api';
import {
  clearPendingTarget,
  setCurrentPath,
  startNotificationEvents,
  usePendingTarget,
} from '@/lib/notifications/events';
import { targetPath } from '@/lib/notifications/notices';

/**
 * Listens for taps from the first moment, signed in or not (spec 034 AC14), and tells which screen is
 * on top (AC15). It draws nothing.
 */
export function NotificationEvents() {
  const path = usePathname();
  useEffect(() => startNotificationEvents(), []);
  useEffect(() => setCurrentPath(path), [path]);
  return null;
}

/** The notices of the signed-in app: keeps them in step and opens the one that was tapped. */
export function Notifications() {
  useNotificationSync();
  useOpenTarget();
  return null;
}

/** The screens where the root guard is still taking the user into the app. */
const OUTSIDE = new Set(['(auth)', 'onboarding', 'not-invited']);

/** Opens the tapped notice's screen, or Today when what it names is not there (AC14). */
function useOpenTarget() {
  const router = useRouter();
  const inside = !OUTSIDE.has(useSegments()[0] ?? '');
  const target = usePendingTarget();
  const { refetch } = useProposals({ enabled: false });

  useEffect(() => {
    if (!target || !inside) return;
    clearPendingTarget();
    void hrefOf(target, async () => (await refetch()).data?.proposals).then((href) => {
      if (href) router.push(href);
      else router.dismissTo('/');
    });
  }, [target, inside, refetch, router]);
}

/** Null when the proposal or the job is not this account's, or no longer exists. */
async function hrefOf(
  target: NotificationTarget,
  readProposals: () => Promise<{ id: string }[] | undefined>,
): Promise<Href | null> {
  if (target.kind === 'proposal') {
    // Offline with no copy: the screen says so.
    const proposals = await readProposals();
    return proposals && !proposals.some((p) => p.id === target.id) ? null : targetPath(target);
  }
  if (target.kind !== 'ready') return targetPath(target);
  try {
    const { job } = await api.getAiJob(target.id);
    const params = { job: job.id };
    if (job.kind === 'meal_plan') return { pathname: '/plan/menu', params };
    if (job.kind === 'workout_program') return { pathname: '/training/program-ai', params };
    return null;
  } catch (error) {
    if (!isApiError(error)) throw error;
    return null;
  }
}
