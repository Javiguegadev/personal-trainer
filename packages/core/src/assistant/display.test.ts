import { describe, expect, it } from 'vitest';
import { maskAnswerNumbers } from './display';

describe('maskAnswerNumbers (spec 015, decided 2026-11-30)', () => {
  it('hides every number with the unit right after it', () => {
    expect(maskAnswerNumbers('Entre 1,4 y 2 g de proteína por kg al día.')).toBe(
      'Entre … y … de proteína por kg al día.',
    );
    expect(maskAnswerNumbers('Tu objetivo es de 2.150 kcal y 120g de proteína.')).toBe(
      'Tu objetivo es de … y … de proteína.',
    );
    expect(maskAnswerNumbers('Baja un 0.5 % a la semana, unas 1.1 lb.')).toBe(
      'Baja un … a la semana, unas ….',
    );
    expect(maskAnswerNumbers('Dormir 7 horas o más; de 2 a 3 minutos.')).toBe(
      'Dormir … horas o más; de … a … minutos.',
    );
  });

  it('leaves words that start like a unit and a text without digits as they are', () => {
    expect(maskAnswerNumbers('Unos 2 gramos')).toBe('Unos … gramos');
    expect(maskAnswerNumbers('Tu sesión de hoy se ajusta con tu check-in.')).toBe(
      'Tu sesión de hoy se ajusta con tu check-in.',
    );
  });
});
