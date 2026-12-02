import { describe, expect, it } from 'vitest';
import { splitSentences } from './sentences';

describe('splitSentences (spec 019 AC3)', () => {
  it('ends a sentence at . ! ? … or a line break followed by a space', () => {
    expect(splitSentences('Duerme bien. ¿Entrenas hoy? ¡Sí! Bueno… Luego\nOtra línea')).toEqual([
      'Duerme bien.',
      ' ¿Entrenas hoy?',
      ' ¡Sí!',
      ' Bueno…',
      ' Luego',
      '\nOtra línea',
    ]);
  });

  it('keeps every character, so the sentences join back into the text', () => {
    for (const text of [
      'Primero esto.  Después aquello.\n\n- Un punto\n- Otro punto.',
      'Una sola frase.   ',
      '  Empieza con espacios. Y sigue.',
    ]) {
      expect(splitSentences(text).join('')).toBe(text);
    }
  });

  it('never splits inside a number', () => {
    expect(splitSentences('Tomas 1.6 g/kg o 1,6 g/kg y 2.000 kcal. Fin.')).toEqual([
      'Tomas 1.6 g/kg o 1,6 g/kg y 2.000 kcal.',
      ' Fin.',
    ]);
  });

  it('never splits after a common abbreviation (es/en)', () => {
    for (const text of [
      'Come proteína, p. ej. huevos o legumbres, en cada comida.',
      'Son aprox. 8 horas de sueño.',
      'Según Jäger y cols. la cifra es esa.',
      'El Dr. García lo explica.',
      'Eat protein, e.g. eggs, and fibre, i.e. vegetables.',
      'Rest vs. effort matters.',
    ]) {
      expect(splitSentences(text)).toEqual([text]);
    }
  });

  it('never splits after a list number at the start of a line', () => {
    expect(splitSentences('Dos ideas:\n1. Duerme 7 horas.\n2. Come proteína.')).toEqual([
      'Dos ideas:',
      '\n1. Duerme 7 horas.',
      '\n2. Come proteína.',
    ]);
    // A number ending a sentence mid-line is not a list number.
    expect(splitSentences('Tus series son 3. Descansa entre ellas.')).toEqual([
      'Tus series son 3.',
      ' Descansa entre ellas.',
    ]);
  });

  it('keeps closing quotes and brackets with their sentence', () => {
    expect(splitSentences('La OMS dice "muévete más." Luego (en casa.) Fin.')).toEqual([
      'La OMS dice "muévete más."',
      ' Luego (en casa.)',
      ' Fin.',
    ]);
  });

  it('gives no sentence for an empty text', () => {
    expect(splitSentences('')).toEqual([]);
    expect(splitSentences('   \n ')).toEqual([]);
  });
});
