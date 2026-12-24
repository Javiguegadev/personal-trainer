import { describe, expect, it } from 'vitest';
import { messages, locales } from './index';

/** What anybody may read on a lock screen (spec 034 AC13). */
const FORBIDDEN =
  /\d|peso|pesas|kilo|\bkg\b|calor|kcal|comer|comida|dieta|racha|registrad|weight|calorie|\beat|food|diet|streak|\blog/i;

describe('the texts of the notices (spec 034 AC13)', () => {
  it.each(locales)('carry no number, body, food or streak word (%s)', (locale) => {
    const { texts } = messages[locale].notifications;
    for (const text of Object.values(texts)) expect(text).not.toMatch(FORBIDDEN);
    // The only value ever put into one: the time of the session.
    const placeholders = Object.values(texts).flatMap((text) => text.match(/\{\w+\}/g) ?? []);
    expect(placeholders).toEqual(['{time}']);
  });
});
