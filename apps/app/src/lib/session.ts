import { removeAssistantPrefs } from './assistantPrefs';
import { auth } from './auth';
import { removeBetaAccess } from './betaAccess';
import { removeCheckinPrefs } from './checkinPrefs';
import { removeTodayPrefs } from './todayPrefs';
import { removeHealthState } from './health/state';
import { removeSessions } from './liveSession';
import { removeNotificationState } from './notifications/state';
import { stopNotifications } from './notifications/sync';
import { stopOfflineCache } from './offline';
import { clearPhotoCache } from './photoCache';
import { queryClient } from './query';
import { removeReviewPrefs } from './reviewPrefs';

/**
 * Signs out and removes everything cached on the device, the queue of writes included, so the next
 * account never sees the previous one's data (spec 003 AC22). The caller asks first when writes are
 * still waiting to sync.
 */
export function signOut(): Promise<void> {
  // A call refused while signing out (401) asks to sign out again: it is the same one.
  running ??= endSession().finally(() => {
    running = null;
  });
  return running;
}

let running: Promise<void> | null = null;

async function endSession(): Promise<void> {
  // First: the API forgets this phone's push token with the session still valid (spec 034 AC17).
  await stopNotifications();
  const user = auth.getState().session?.userId ?? null;
  const removeSavedCache = stopOfflineCache();
  await auth.signOut();
  // Clears the queries and the mutations (the queue).
  queryClient.clear();
  await removeSavedCache();
  // The pictures of the meals (spec 043).
  clearPhotoCache();
  // The workout in progress and a draft are this user's too (spec 009 AC11), and so are "Hoy no" and
  // the preferred shift hours of the check-in (spec 011), the dismissed weekly review (spec 014) and
  // the closed beta's refusal (spec 018: "Salir" lets the person sign in again once invited) and the
  // assistant's thinking switch (spec 019 AC14), the health anchors and held weights (spec 027) and the notices' settings (spec 034).
  if (user) {
    removeSessions(user);
    removeCheckinPrefs(user);
    removeReviewPrefs(user);
    removeTodayPrefs(user);
    removeBetaAccess(user);
    removeAssistantPrefs(user);
    removeHealthState(user);
    removeNotificationState(user);
  }
}
