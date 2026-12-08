import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';

/** Whether the on-screen keyboard is open (always false on the web, which has no such events). */
export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const subscriptions = [
      Keyboard.addListener('keyboardDidShow', () => setVisible(true)),
      Keyboard.addListener('keyboardDidHide', () => setVisible(false)),
    ];
    return () => subscriptions.forEach((s) => s.remove());
  }, []);
  return visible;
}
