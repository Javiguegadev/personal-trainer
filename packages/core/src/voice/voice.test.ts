import { describe, expect, it } from 'vitest';
import {
  addRecognition,
  appendTranscript,
  dictationShouldStop,
  EMPTY_HEARD,
  heardText,
  recognitionLocale,
  voiceAvailability,
  VOICE_LIMITS,
  type HeardWords,
  type LocaleInput,
  type VoiceSupport,
} from './voice';

const support = (over: Partial<VoiceSupport> = {}): VoiceSupport => ({
  platform: 'ios',
  moduleLoaded: true,
  androidApiLevel: null,
  onDeviceSupported: true,
  locale: 'es-ES',
  installedLocales: [],
  ...over,
});

describe('voiceAvailability (AC1, AC7, AC8)', () => {
  it('shows the button on an iPhone whose own recognizer works on the device', () => {
    expect(voiceAvailability(support())).toBe('available');
  });

  it('hides it on the web, in Expo Go (no native module) and without a language', () => {
    expect(voiceAvailability(support({ platform: 'web' }))).toBe('hidden');
    expect(voiceAvailability(support({ moduleLoaded: false }))).toBe('hidden');
    expect(voiceAvailability(support({ locale: null }))).toBe('hidden');
  });

  it('hides it when recognition would leave the device (never the network recognizer)', () => {
    expect(voiceAvailability(support({ onDeviceSupported: false }))).toBe('hidden');
    expect(
      voiceAvailability(
        support({ platform: 'android', androidApiLevel: 34, onDeviceSupported: false }),
      ),
    ).toBe('hidden');
  });

  it('on Android needs version 13 or later, then the language installed or a download', () => {
    const android = (over: Partial<VoiceSupport>) =>
      support({ platform: 'android', androidApiLevel: 34, ...over });
    expect(voiceAvailability(android({ androidApiLevel: 32, installedLocales: ['es-ES'] }))).toBe(
      'hidden',
    );
    expect(voiceAvailability(android({ androidApiLevel: null }))).toBe('hidden');
    expect(voiceAvailability(android({ installedLocales: ['es-ES'] }))).toBe('available');
    // Tags compare without case and with either separator.
    expect(voiceAvailability(android({ installedLocales: ['ES_es'] }))).toBe('available');
    expect(voiceAvailability(android({ installedLocales: ['en-US'] }))).toBe('needs_download');
    expect(voiceAvailability(android({ installedLocales: [] }))).toBe('needs_download');
  });
});

const ios = (over: Partial<LocaleInput> = {}): LocaleInput => ({
  appLocale: 'es',
  deviceLocales: ['es-ES'],
  supportedLocales: ['es-ES', 'es-MX', 'en-US'],
  installedLocales: [],
  requireDeviceLanguage: true,
  ...over,
});

const android = (over: Partial<LocaleInput> = {}): LocaleInput =>
  ios({ requireDeviceLanguage: false, ...over });

describe('recognitionLocale', () => {
  it('on iOS uses the device locale when its language is the app language', () => {
    expect(recognitionLocale(ios())).toBe('es-ES');
    expect(recognitionLocale(ios({ deviceLocales: ['es_MX', 'en-US'] }))).toBe('es-MX');
    expect(
      recognitionLocale(ios({ appLocale: 'en', deviceLocales: ['en-GB'], supportedLocales: [] })),
    ).toBe('en-GB');
  });

  it('on iOS gives none when the device speaks another language or its locale is not supported', () => {
    // The on-device check reads only the recognizer of the device's own language.
    expect(recognitionLocale(ios({ deviceLocales: ['en-US', 'es-ES'] }))).toBeNull();
    expect(recognitionLocale(ios({ deviceLocales: [] }))).toBeNull();
    expect(recognitionLocale(ios({ deviceLocales: ['es-AR'] }))).toBeNull();
  });

  it('on Android prefers an installed locale of the language, then the device region, then the default', () => {
    expect(
      recognitionLocale(
        android({ deviceLocales: ['es-MX'], installedLocales: ['es-US', 'en-US'] }),
      ),
    ).toBe('es-US');
    expect(recognitionLocale(android({ deviceLocales: ['es-MX', 'en-US'] }))).toBe('es-MX');
    expect(recognitionLocale(android({ deviceLocales: ['fr-FR'] }))).toBe('es-ES');
    expect(
      recognitionLocale(
        android({ appLocale: 'en', deviceLocales: ['es-ES'], supportedLocales: ['en-US'] }),
      ),
    ).toBe('en-US');
  });

  it('on Android gives none when the recognizer supports no locale of the language', () => {
    expect(recognitionLocale(android({ supportedLocales: ['en-US', 'fr-FR'] }))).toBeNull();
  });

  it('takes any candidate when the supported list is unknown (empty)', () => {
    expect(recognitionLocale(android({ deviceLocales: ['es-MX'], supportedLocales: [] }))).toBe(
      'es-MX',
    );
  });
});

describe('appendTranscript (AC4)', () => {
  it('puts the transcript after what was typed, with one space', () => {
    expect(appendTranscript('Dos huevos', ' y una tostada ', 300)).toEqual({
      text: 'Dos huevos y una tostada',
      truncated: false,
    });
    expect(appendTranscript('Dos huevos ', 'y una tostada', 300).text).toBe(
      'Dos huevos y una tostada',
    );
    expect(appendTranscript('', '¿Cuánta proteína necesito?', 500).text).toBe(
      '¿Cuánta proteína necesito?',
    );
  });

  it('continues a typed sentence without the capital the recognizer starts with', () => {
    expect(appendTranscript('Dos huevos', 'Y una tostada', 300).text).toBe(
      'Dos huevos y una tostada',
    );
    expect(appendTranscript('Dos huevos.', 'Luego un café', 300).text).toBe(
      'Dos huevos. Luego un café',
    );
  });

  it('keeps the typed text as it is when nothing was heard', () => {
    expect(appendTranscript('Dos huevos ', '  ', 300)).toEqual({
      text: 'Dos huevos ',
      truncated: false,
    });
  });

  it('never goes over the limit, cutting at the last whole word that fits', () => {
    expect(appendTranscript('abc', 'uno dos tres', 11)).toEqual({
      text: 'abc uno dos',
      truncated: true,
    });
    expect(appendTranscript('', 'palabrademasiadolarga', 8)).toEqual({
      text: 'palabrad',
      truncated: true,
    });
    expect(appendTranscript('abcdef', 'uno', 6)).toEqual({ text: 'abcdef', truncated: true });
  });
});

describe('heardText (AC4)', () => {
  const heard = (...segments: string[]): HeardWords => ({
    finals: segments.slice(0, -1),
    interim: segments.at(-1) ?? '',
  });

  it('lowers the capital of a segment that continues the sentence after a pause', () => {
    expect(heardText(heard('Dos huevos', 'Y una tostada', 'Con aceite'))).toBe(
      'Dos huevos y una tostada con aceite',
    );
    expect(heardText(heard('Fui', 'A correr media hora,', 'Él vino conmigo'))).toBe(
      'Fui a correr media hora, él vino conmigo',
    );
  });

  it('keeps the capital after the end of a sentence', () => {
    expect(heardText(heard('Comí pollo.', 'Después una manzana'))).toBe(
      'Comí pollo. Después una manzana',
    );
    expect(heardText(heard('¿Cuánta proteína necesito?', 'Peso 80 kilos'))).toBe(
      '¿Cuánta proteína necesito? Peso 80 kilos',
    );
    expect(heardText(heard('¡Qué cansado!', 'Hoy no entreno…', 'Mañana sí'))).toBe(
      '¡Qué cansado! Hoy no entreno… Mañana sí',
    );
  });

  it('keeps acronyms, the English "I" and a question that opens', () => {
    expect(heardText(heard('Compré pan en', 'ABC'))).toBe('Compré pan en ABC');
    expect(heardText(heard('After the run', "I'm tired"))).toBe("After the run I'm tired");
    expect(heardText(heard('Then', 'I ate two eggs'))).toBe('Then I ate two eggs');
    expect(heardText(heard('Comí pollo', '¿Cuánta proteína tiene?'))).toBe(
      'Comí pollo ¿Cuánta proteína tiene?',
    );
  });
});

describe('addRecognition (AC4)', () => {
  type Result = [transcript: string, isFinal: boolean];
  const run = (results: Result[]) =>
    heardText(
      results.reduce<HeardWords>(
        (heard, [transcript, isFinal]) => addRecognition(heard, transcript, isFinal),
        EMPTY_HEARD,
      ),
    );

  it('joins the segments of Android, each closed once and then only the new words', () => {
    expect(
      run([
        ['Dos', false],
        ['Dos huevos', false],
        ['Dos huevos', true],
        ['y una', false],
        ['y una tostada', false],
        ['y una tostada', true],
      ]),
    ).toBe('Dos huevos y una tostada');
  });

  it('joins the segments of a sentence without the capital each one starts with', () => {
    expect(
      run([
        ['Dos huevos', true],
        ['Y una', false],
        ['Y una tostada', true],
      ]),
    ).toBe('Dos huevos y una tostada');
  });

  it('shows the open segment after the closed ones while listening', () => {
    expect(
      run([
        ['Dos huevos', true],
        ['y una', false],
      ]),
    ).toBe('Dos huevos y una');
  });

  it('writes a final result once when iOS sends it again as listening stops', () => {
    expect(
      run([
        ['Comí arroz con pollo', false],
        ['Comí arroz con pollo.', true],
        ['Comí arroz con pollo.', true],
      ]),
    ).toBe('Comí arroz con pollo.');
    expect(
      run([
        ['Comí arroz con pollo.', true],
        ['comí arroz con pollo', true],
      ]),
    ).toBe('comí arroz con pollo');
  });

  it('drops a closed result that repeats only the start of the last segment', () => {
    expect(
      run([
        ['Comí arroz con pollo.', true],
        ['Comí arroz', true],
      ]),
    ).toBe('Comí arroz con pollo.');
  });

  it('replaces the closed segments when a result carries the whole take so far', () => {
    expect(
      run([
        ['Comí arroz', false],
        ['Comí arroz.', true],
        ['Comí arroz, con pollo', false],
        ['Comí arroz con pollo y una manzana.', true],
      ]),
    ).toBe('Comí arroz con pollo y una manzana.');
    expect(
      run([
        ['Dos huevos', true],
        ['y una tostada', true],
        ['Dos huevos y una tostada con aceite', false],
      ]),
    ).toBe('Dos huevos y una tostada con aceite');
  });

  it('keeps the open words when listening ends with an empty final result', () => {
    expect(
      run([
        ['Dos huevos', true],
        ['y una tostada', false],
        ['', true],
      ]),
    ).toBe('Dos huevos y una tostada');
    expect(
      run([
        ['Dos huevos', true],
        ['', true],
      ]),
    ).toBe('Dos huevos');
  });

  it('ignores empty open results and extra spaces', () => {
    expect(
      run([
        ['  Dos   huevos ', true],
        ['   ', false],
      ]),
    ).toBe('Dos huevos');
    expect(run([])).toBe('');
  });
});

describe('dictationShouldStop (AC3, AC5)', () => {
  const start = 1_000_000;

  it('keeps listening while words arrive', () => {
    expect(
      dictationShouldStop({ startedAt: start, lastWordsAt: start + 2000, now: start + 4000 }),
    ).toBeNull();
  });

  it(`stops after ${VOICE_LIMITS.silenceMs / 1000} s without new words`, () => {
    expect(
      dictationShouldStop({
        startedAt: start,
        lastWordsAt: start + 2000,
        now: start + 2000 + VOICE_LIMITS.silenceMs,
      }),
    ).toBe('silence');
  });

  it('gives more time before the first word, then reports no speech', () => {
    expect(
      dictationShouldStop({
        startedAt: start,
        lastWordsAt: null,
        now: start + VOICE_LIMITS.silenceMs,
      }),
    ).toBeNull();
    expect(
      dictationShouldStop({
        startedAt: start,
        lastWordsAt: null,
        now: start + VOICE_LIMITS.noSpeechMs,
      }),
    ).toBe('no_speech');
  });

  it(`stops at ${VOICE_LIMITS.maxTakeMs / 1000} s even while words arrive`, () => {
    expect(
      dictationShouldStop({
        startedAt: start,
        lastWordsAt: start + VOICE_LIMITS.maxTakeMs - 100,
        now: start + VOICE_LIMITS.maxTakeMs,
      }),
    ).toBe('time_limit');
  });
});
