import { describe, expect, it } from 'vitest';
import { partialAssistantReading } from './partial';

const header = {
  kind: 'answer',
  signals: ['injury'],
  dataEntry: null,
  passageIds: ['g-protein-01'],
  contextRefs: ['targets'],
};
const text = 'Tu objetivo usa 1,8 g/kg.\nSegún la ISSN, "de 1,4 a 2,0" está bien. ¿Dudas? \\ fin';
const json = JSON.stringify({ ...header, text });

describe('partialAssistantReading (spec 019 AC2)', () => {
  it('reads nothing before the facts are complete', () => {
    for (const cut of ['', '{', '{"kind":"ans', '{"kind":"answer","signals":["inj']) {
      expect(partialAssistantReading(cut)).toEqual({ header: null, text: '', textDone: false });
    }
    // Every fact but the last one.
    const almost = json.slice(0, json.indexOf('"contextRefs"'));
    expect(partialAssistantReading(almost).header).toBeNull();
  });

  it('gives the facts, then the text as it grows, unescaped', () => {
    const textStart = json.indexOf('"text":"') + '"text":"'.length;
    const facts = partialAssistantReading(json.slice(0, textStart));
    expect(facts).toEqual({ header, text: '', textDone: false });

    let previous = '';
    for (let end = textStart; end < json.length; end += 1) {
      const partial = partialAssistantReading(json.slice(0, end));
      expect(partial.header).toEqual(header);
      expect(text.startsWith(partial.text)).toBe(true);
      expect(partial.text.length).toBeGreaterThanOrEqual(previous.length);
      previous = partial.text;
    }
    expect(partialAssistantReading(json)).toEqual({ header, text, textDone: true });
  });

  it('waits for an escape cut in half', () => {
    const quoted = JSON.stringify({ ...header, text: 'aéb' }).replace('é', '\\u00e9');
    const cutAt = quoted.indexOf('\\u00') + 4;
    expect(partialAssistantReading(quoted.slice(0, cutAt)).text).toBe('a');
    expect(partialAssistantReading(quoted).text).toBe('aéb');
  });

  it('holds a text written before the facts until they are complete', () => {
    const textFirst = JSON.stringify({ text: 'Hola.', ...header });
    expect(partialAssistantReading(textFirst.slice(0, 20))).toMatchObject({ header: null });
    expect(partialAssistantReading(textFirst)).toEqual({ header, text: 'Hola.', textDone: true });
  });

  it('never accepts unknown facts', () => {
    const bad = JSON.stringify({ ...header, kind: 'chat', text: 'x' });
    expect(partialAssistantReading(bad).header).toBeNull();
  });
});
