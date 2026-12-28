import { Figtree_500Medium } from '@expo-google-fonts/figtree/500Medium';
import { Figtree_600SemiBold } from '@expo-google-fonts/figtree/600SemiBold';
import { Figtree_700Bold } from '@expo-google-fonts/figtree/700Bold';
import { loadAsync } from 'expo-font';
import { useEffect, useState } from 'react';
import type { TextStyle } from 'react-native';

export type FontWeight = 'regular' | 'semibold' | 'bold';

/** Figtree (SIL Open Font License), shipped in the app: a file, and so a family, per weight. */
const FILES = { Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold };
const FAMILY: Record<FontWeight, keyof typeof FILES> = {
  regular: 'Figtree_500Medium',
  semibold: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
};
const SYSTEM: Record<FontWeight, TextStyle['fontWeight']> = {
  regular: '400',
  semibold: '600',
  bold: '700',
};

/** The app never waits longer for its font (spec 037 AC3). */
const WAIT_MS = 2000;

/** Set once, before the first screen renders, so a screen never mixes both fonts. */
let family = false;

/** The style of a weight: Figtree, or the system font when the files did not load in time. */
export function fontStyle(weight: FontWeight): TextStyle {
  return family ? { fontFamily: FAMILY[weight] } : { fontWeight: SYSTEM[weight] };
}

/** Loads the font once; false when it failed or took too long, and then it is never used. */
const fontLoad: Promise<void> = Promise.race([
  loadAsync(FILES).then(
    () => true,
    () => false,
  ),
  new Promise<boolean>((resolve) => setTimeout(() => resolve(false), WAIT_MS)),
]).then((loaded) => {
  family = loaded;
});

/** Whether the first screen can show: the font loaded, failed, or took too long. */
export function useAppFont(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void fontLoad.then(() => setReady(true));
  }, []);
  return ready;
}
