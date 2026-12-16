/**
 * Web: the bare value is copied to the clipboard. The Web Share API is missing from most desktop
 * browsers, and a copied code can be pasted in any app.
 */
import type { SharedText } from './shareText';

export type { SharedText } from './shareText';

export const SHARE_KIND: 'share' | 'copy' = 'copy';

/** True when the value was copied. */
export async function shareText({ value }: SharedText): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard) return false;
  await navigator.clipboard.writeText(value);
  return true;
}
