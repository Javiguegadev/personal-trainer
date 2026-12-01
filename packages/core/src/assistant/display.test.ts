import { describe, expect, it } from 'vitest';
import { guidelineReference, maskAnswerNumbers } from './display';
import { GUIDELINE_SOURCES } from './guidelines';

describe('guidelineReference (AC19)', () => {
  it('reads as one reference whether the authors end with a full stop or not', () => {
    expect(guidelineReference(GUIDELINE_SOURCES.issn_protein_2017)).toBe(
      'Jäger R. et al. International Society of Sports Nutrition position stand: protein and exercise. Journal of the International Society of Sports Nutrition, 2017.',
    );
    expect(guidelineReference(GUIDELINE_SOURCES.fao_who_unu_2004)).toBe(
      'FAO/WHO/UNU Expert Consultation. Human energy requirements. FAO Food and Nutrition Technical Report Series 1, 2004.',
    );
  });
});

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
