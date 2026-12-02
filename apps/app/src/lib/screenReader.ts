import { AccessibilityInfo } from 'react-native';

/** Whether a screen reader is on (iOS VoiceOver, Android TalkBack), and its changes. */
export function watchScreenReader(onChange: (enabled: boolean) => void): void {
  AccessibilityInfo.isScreenReaderEnabled()
    .then(onChange)
    .catch(() => undefined);
  AccessibilityInfo.addEventListener('screenReaderChanged', onChange);
}
