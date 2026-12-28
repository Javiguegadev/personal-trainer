import type { ComponentRef, RefObject } from 'react';
import { AccessibilityInfo, type View } from 'react-native';

export type ViewRef = ComponentRef<typeof View>;

/** Moves the screen reader to a view (`focus.web.ts` moves the browser's focus). */
export function focusView(ref: RefObject<ViewRef | null>): void {
  if (ref.current) AccessibilityInfo.sendAccessibilityEvent(ref.current, 'focus');
}
