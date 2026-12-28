import type { ComponentRef, RefObject } from 'react';
import type { View } from 'react-native';

export type ViewRef = ComponentRef<typeof View>;

export function focusView(ref: RefObject<ViewRef | null>): void {
  (ref.current as unknown as HTMLElement | null)?.focus({ preventScroll: true });
}
