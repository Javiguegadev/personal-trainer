import { MOCK_BACKEND } from '@/lib/backend';
import { fakeSpeaker } from './fakeSpeaker';
import type { Speaker } from './speakerTypes';

/**
 * The web never reads a summary: a command there is typed (the web has no on-device recognizer, spec
 * 016), and the browser's voices may be remote. Only the mock build's E2E fake records what the phone
 * would say.
 */
const none: Speaker = {
  speak: (_text, _language, onEnd) => onEnd(),
  stop: () => undefined,
};

export const speaker: Speaker = MOCK_BACKEND ? fakeSpeaker() : none;
