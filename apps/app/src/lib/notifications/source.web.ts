import { MOCK_BACKEND } from '@/lib/backend';
import { fakeNotificationSource } from './fakeSource';
import type { NotificationSource } from './types';

/** The web has no notices (spec 034 AC18). Only the mock build's E2E fake has a source. */
const source: NotificationSource | null = MOCK_BACKEND ? fakeNotificationSource() : null;

export function loadNotificationSource(): Promise<NotificationSource | null> {
  return Promise.resolve(source);
}
