import type { MemoryPattern } from '@pt/contracts';
import { messages } from '@pt/i18n';
import { describe, expect, it } from 'vitest';
import { patternText } from './memory';

describe('patternText (spec 032 AC5)', () => {
  const both = (pattern: MemoryPattern) => [
    patternText(pattern, messages.es, 'es'),
    patternText(pattern, messages.en, 'en'),
  ];

  it('words each habit of the logs in both languages', () => {
    expect(
      both({ kind: 'usual_food', key: 'k', mealType: 'breakfast', foodName: 'Avena' }),
    ).toEqual(['Sueles desayunar avena', 'You usually have avena for breakfast']);
    expect(both({ kind: 'training_time', key: 'k', part: 'morning' })).toEqual([
      'Sueles entrenar por la mañana',
      'You usually train in the morning',
    ]);
  });

  it('names the training days in a list', () => {
    const [es, en] = both({ kind: 'training_days', key: 'k', weekdays: [1, 3, 6] });
    expect(es).toContain('lunes, miércoles y sábado');
    expect(en).toContain('Monday, Wednesday and Saturday');
  });
});
