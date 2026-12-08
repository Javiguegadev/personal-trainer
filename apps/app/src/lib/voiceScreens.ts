import type { VoiceScreenKey } from '@pt/contracts';
import type { Href, useRouter } from 'expo-router';
import { setTodayView } from './todayView';

type Router = ReturnType<typeof useRouter>;

/** The tabs a command may open: the command sheet closes onto them. */
const TABS: Partial<Record<VoiceScreenKey, Href>> = {
  today: '/',
  week_view: '/',
  food: '/food',
  training: '/training',
  progress: '/progress',
  profile: '/profile',
  // Signing out and the email live on the Profile tab.
  settings: '/profile',
};

/** The stacked screens: they take the sheet's place, so "back" returns to the tab under it. */
const STACKED: Partial<Record<VoiceScreenKey, Href>> = {
  my_week: '/settings/week',
  routine: '/training/routine',
  weekly_review: '/review',
  about_me: '/settings/about-me',
  privacy: '/settings/privacy',
  numbers: '/settings/numbers',
  assistant: '/ask',
};

/**
 * Opens the screen a command asked for (spec 021 AC11), from the command sheet. "La semana" is the
 * week view of Today (spec 010 AC7), remembered as the other choice of the Day / Week switch.
 */
export function openVoiceScreen(router: Router, screen: VoiceScreenKey): void {
  if (screen === 'week_view') setTodayView('week');
  const tab = TABS[screen];
  if (tab) {
    router.dismissTo(tab);
    return;
  }
  const stacked = STACKED[screen];
  if (stacked) router.replace(stacked);
}

/** "Preguntar al asistente" (AC12): the assistant with the command in its field, not sent. */
export function openAssistantWith(router: Router, text: string): void {
  router.replace({ pathname: '/ask', params: { text } });
}
