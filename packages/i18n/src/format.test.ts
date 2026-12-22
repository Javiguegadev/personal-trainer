import { describe, expect, it } from 'vitest';
import { format, resolveLocale } from './format';
import { messages } from './index';

describe('format', () => {
  it('replaces placeholders', () => {
    expect(format('Reenviar en {seconds} s', { seconds: 42 })).toBe('Reenviar en 42 s');
    expect(format('{a} y {b}', { a: 'x', b: 'y' })).toBe('x y y');
  });

  it('leaves unknown placeholders visible', () => {
    expect(format('Hola {name}', {})).toBe('Hola {name}');
  });
});

describe('resolveLocale', () => {
  it('picks the first supported language, ignoring the region', () => {
    expect(resolveLocale(['en-GB', 'es'])).toBe('en');
    expect(resolveLocale(['ca', 'es-ES'])).toBe('es');
    expect(resolveLocale(['EN_us'])).toBe('en');
  });

  it('falls back to Spanish', () => {
    expect(resolveLocale(['fr', null, undefined])).toBe('es');
    expect(resolveLocale([])).toBe('es');
  });
});

describe('messages', () => {
  /** Placeholders must match between locales, or a translation would drop a value. */
  function placeholders(record: unknown, path = ''): Record<string, string[]> {
    if (typeof record === 'string') {
      return { [path]: [...record.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort() };
    }
    return Object.entries(record as Record<string, unknown>).reduce<Record<string, string[]>>(
      (acc, [key, value]) => ({ ...acc, ...placeholders(value, path ? `${path}.${key}` : key) }),
      {},
    );
  }

  it('uses the same placeholders in every locale', () => {
    expect(placeholders(messages.en)).toEqual(placeholders(messages.es));
  });

  it('has no empty strings', () => {
    for (const locale of ['es', 'en'] as const) {
      const empty = Object.entries(placeholders(messages[locale])).filter(([path]) => {
        const value = path
          .split('.')
          .reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], messages[locale]);
        return typeof value === 'string' && value.trim() === '';
      });
      expect(empty, locale).toEqual([]);
    }
  });
});

describe('consent text', () => {
  /** Every input that reaches the AI provider is named (spec 006 AC21, spec 007 AC17). */
  it('names the label photo, the plate photo and the sentence in both locales', () => {
    expect(messages.es.consent.points.use).toMatch(/etiqueta.*plato.*frase.*Anthropic/);
    expect(messages.en.consent.points.use).toMatch(/label.*plate.*sentence.*Anthropic/);
    // Spec 012 AC21: workout sentences and the names of the user's own exercises.
    expect(messages.es.consent.points.use).toMatch(
      /entreno.*Anthropic.*ejercicios que hayas creado/,
    );
    expect(messages.en.consent.points.use).toMatch(/workout.*Anthropic.*exercises you created/);
    // Spec 015 AC22: the assistant's questions with a summary of the user's context.
    expect(messages.es.consent.points.use).toMatch(
      /pregunta al asistente.*resumen de tus datos.*no recibe tu nombre ni tu email/,
    );
    expect(messages.en.consent.points.use).toMatch(
      /assistant a question.*summary of your data.*does not receive your name or email/,
    );
    // Spec 031 AC18: the weekly training proposal, and what never goes with it.
    expect(messages.es.consent.points.use).toMatch(
      /propuesta semanal para tu entreno.*mismo proveedor recibe esos cambios.*esfuerzo medio.*no recibe tu nombre, email, edad exacta, peso corporal, lesiones ni horas de sueño/,
    );
    expect(messages.en.consent.points.use).toMatch(
      /weekly proposal for your training.*same provider receives those changes.*average effort.*does not receive your name, email, exact age, body weight, injuries or hours of sleep/,
    );
    // Spec 021 AC21: voice commands, the voice kept on the phone, what the provider receives.
    expect(messages.es.consent.points.use).toMatch(
      /micrófono.*tu voz se transcribe en tu móvil y no se envía.*rutina.*semana.*no recibe tu nombre, email, edad, peso ni objetivos/,
    );
    expect(messages.en.consent.points.use).toMatch(
      /microphone.*your voice is transcribed on your phone and never sent.*routine.*week.*does not receive your name, email, age, weight or targets/,
    );
  });
});
