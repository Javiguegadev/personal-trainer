/**
 * Hands a short text to the user (the link code, spec 022 AC3). Native (iOS/Android): the message in
 * the system share sheet. Web: see shareText.web.ts.
 */
import { Share } from 'react-native';

/** What the button says: the share sheet here, a copy on the web. */
export const SHARE_KIND: 'share' | 'copy' = 'share';

export interface SharedText {
  /** A sentence for a chat ("Mi código de Personal Trainer es …"). */
  message: string;
  /** The bare value, for the clipboard. */
  value: string;
}

/** True when the text left the app (shared or copied). */
export async function shareText({ message }: SharedText): Promise<boolean> {
  const result = await Share.share({ message });
  return result.action === Share.sharedAction;
}
