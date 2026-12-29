import { betaRefusal } from '@pt/api-client';
import { IsRestoringProvider, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { BlockingState } from '@/components/BlockingState';
import { ChallengeEvents } from '@/components/ChallengeEvents';
import { EntitlementsRefresh } from '@/components/EntitlementsRefresh';
import { HealthSync } from '@/components/HealthSync';
import { NotificationEvents, Notifications } from '@/components/Notifications';
import { useAuth } from '@/hooks/useAuth';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useMe } from '@/lib/api';
import { setAssistantPrefsUser } from '@/lib/assistantPrefs';
import { setBetaAccessUser, useBetaRefusal } from '@/lib/betaAccess';
import { setCheckinPrefsUser } from '@/lib/checkinPrefs';
import { errorMessage } from '@/lib/errors';
import { useAppFont } from '@/lib/fonts';
import { setHealthUser } from '@/lib/health/state';
import { setSessionUser } from '@/lib/liveSession';
import { setMonitorUser, withMonitor } from '@/lib/monitor';
import { setNotificationUser } from '@/lib/notifications/state';
import { startOfflineCache, useOfflineCacheRestored } from '@/lib/offline';
import { queryClient } from '@/lib/query';
import { setReviewPrefsUser } from '@/lib/reviewPrefs';
import { signOut } from '@/lib/session';
import { setTodayPrefsUser } from '@/lib/todayPrefs';

// The splash stays until the font is there, or two seconds (spec 037 AC3).
void SplashScreen.preventAutoHideAsync();

export default withMonitor(RootLayout);

function RootLayout() {
  const { scheme, colors } = useTheme();
  const fontReady = useAppFont();
  const authState = useAuth();
  const userId = authState.status === 'signedIn' ? authState.session.userId : null;
  const restored = useOfflineCacheRestored(userId);
  useEffect(() => {
    if (userId) startOfflineCache(userId);
    setSessionUser(userId);
    setCheckinPrefsUser(userId);
    setHealthUser(userId);
    setReviewPrefsUser(userId);
    setTodayPrefsUser(userId);
    setNotificationUser(userId);
    setAssistantPrefsUser(userId);
    setBetaAccessUser(userId);
    setMonitorUser(userId);
  }, [userId]);
  useEffect(() => {
    if (fontReady) SplashScreen.hide();
  }, [fontReady]);
  if (!fontReady) return null;

  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const theme = {
    ...base,
    colors: {
      ...base.colors,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
      primary: colors.primary,
    },
  };
  return (
    <QueryClientProvider client={queryClient}>
      {/* Queries wait for the user's saved cache, so offline they show it instead of an error (AC5). */}
      <IsRestoringProvider value={userId !== null && !restored}>
        <ThemeProvider value={theme}>
          <RootNavigator />
          <StatusBar style="auto" />
        </ThemeProvider>
      </IsRestoringProvider>
    </QueryClientProvider>
  );
}

/**
 * Root guard (spec 001): signed out → (auth); signed in without a completed onboarding → onboarding
 * (consent first, see onboarding/_layout); otherwise the tabs (spec 003). An account the closed beta
 * refuses goes to the not-invited screen before anything else (spec 018 AC8). Guards are client-side
 * only: the API enforces auth, the invite and consent on every request.
 */
function RootNavigator() {
  const { t } = useI18n();
  const authState = useAuth();
  const signedIn = authState.status === 'signedIn';
  // A refused account stays on the not-invited screen: nothing asks the API again by itself.
  const stored = useBetaRefusal(authState.session?.userId ?? null);
  const me = useMe({ enabled: signedIn && stored === null });
  const refused = signedIn && (stored ?? betaRefusal(me.error)) !== null;
  const onboarded = me.data?.onboardingCompleted === true;
  const consented = me.data?.consent.healthData === true;

  const loading =
    authState.status === 'loading' || (signedIn && !refused && me.isPending && !me.isError);
  const failed = signedIn && !refused && me.isError && !me.data;
  // While the session or the account is still loading, no guard redirects: a deep link (or a reload
  // on /settings/privacy) must survive until we know where the user belongs. BlockingState covers it.
  const allow = (condition: boolean) => loading || condition;

  // Where the user belongs right now. Groups have no index route, so every guard redirects to a real
  // screen instead of the group itself. Consent comes before everything else, also for an onboarded
  // account whose consent is for an older version of the text (spec 002 AC14).
  const destination = !signedIn
    ? '/sign-in'
    : refused
      ? '/not-invited'
      : !consented
        ? '/onboarding/consent'
        : onboarded
          ? '/'
          : '/onboarding/form';
  const ready = signedIn && !refused && onboarded && consented;

  return (
    <>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={allow(!signedIn)} redirectTo={destination}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={allow(refused)} redirectTo={destination}>
          <Stack.Screen name="not-invited" />
        </Stack.Protected>
        <Stack.Protected guard={allow(signedIn && !refused && !ready)} redirectTo={destination}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
        <Stack.Protected guard={allow(ready)} redirectTo={destination}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="add"
            options={{ presentation: 'transparentModal', animation: 'fade' }}
          />
          <Stack.Screen name="profile" />
          <Stack.Screen name="weight" options={{ presentation: 'modal' }} />
          <Stack.Screen name="food/add" options={{ presentation: 'modal' }} />
          <Stack.Screen name="food/item/[id]" options={{ presentation: 'modal' }} />
          <Stack.Screen name="food/recipe" options={{ presentation: 'modal' }} />
          <Stack.Screen name="food/dishes/[id]" options={{ presentation: 'modal' }} />
          <Stack.Screen name="food/recipes/index" />
          <Stack.Screen name="food/recipes/[id]" />
          <Stack.Screen name="training/session" options={{ gestureEnabled: false }} />
          <Stack.Screen name="training/picker" options={{ presentation: 'modal' }} />
          <Stack.Screen name="training/activity" options={{ presentation: 'modal' }} />
          <Stack.Screen name="training/describe" />
          <Stack.Screen name="training/workout/[id]" options={{ presentation: 'modal' }} />
          <Stack.Screen name="training/exercises/index" />
          <Stack.Screen name="training/exercises/[id]" />
          <Stack.Screen name="training/exercises/new" options={{ presentation: 'modal' }} />
          <Stack.Screen name="training/leagues" />
          <Stack.Screen name="training/load" />
          <Stack.Screen name="training/history" />
          <Stack.Screen name="training/routine/index" />
          <Stack.Screen name="training/routine/new" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="review" />
          <Stack.Screen name="achievements" />
          <Stack.Screen name="ask" />
          <Stack.Screen name="voice" options={{ presentation: 'modal' }} />
          <Stack.Screen name="day/[date]" />
          <Stack.Screen name="checkin/[date]" options={{ presentation: 'modal' }} />
          <Stack.Screen name="water/[date]" />
          <Stack.Screen name="health/sleep" />
          <Stack.Screen name="health/heart" />
          <Stack.Screen name="health/weight" />
          <Stack.Screen name="plan/item/[id]" options={{ presentation: 'modal' }} />
          <Stack.Screen name="plan/workout" options={{ presentation: 'modal' }} />
          <Stack.Screen name="plan/copy" options={{ presentation: 'modal' }} />
          <Stack.Screen name="plan/fill" options={{ presentation: 'modal' }} />
          <Stack.Screen name="plan/menu" options={{ presentation: 'modal' }} />
          <Stack.Screen name="pro/index" />
          <Stack.Screen name="pro/add" options={{ presentation: 'modal' }} />
          <Stack.Screen name="pro/client/[clientId]/index" />
          <Stack.Screen name="pro/client/[clientId]/[date]" />
          <Stack.Screen name="pro/client/[clientId]/propose/targets" />
          <Stack.Screen name="pro/client/[clientId]/propose/plan" />
          <Stack.Screen name="pro/client/[clientId]/propose/routine" />
        </Stack.Protected>
      </Stack>
      {/* Apple Health or Health Connect, once connected (spec 027 AC4). */}
      {ready ? <HealthSync /> : null}
      {/* What the beta plan allows today (spec 028 AC10). */}
      {ready ? <EntitlementsRefresh /> : null}
      {/* A completed challenge and the new achievements, told once (spec 036). */}
      {ready ? <ChallengeEvents /> : null}
      {/* The phone's notices and the one that was tapped (spec 034). */}
      <NotificationEvents />
      {ready ? <Notifications /> : null}
      {loading ? <BlockingState /> : null}
      {failed ? (
        <BlockingState
          error={errorMessage(me.error, t)}
          onRetry={() => void me.refetch()}
          onSignOut={() => void signOut()}
        />
      ) : null}
    </>
  );
}
