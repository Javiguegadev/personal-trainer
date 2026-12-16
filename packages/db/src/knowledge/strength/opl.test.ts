import { describe, expect, it } from 'vitest';
import { oplAgeBand, parseOplRow, splitCsvLine, summarizeOpl, type OplEntry } from './opl';

const HEADER =
  'Name,Sex,Event,Equipment,Age,BodyweightKg,Best3SquatKg,Best3BenchKg,Best3DeadliftKg,Place,Date,MeetName';
const header = new Map(HEADER.split(',').map((name, i) => [name, i]));
const row = (values: Partial<Record<string, string>>) => {
  const base: Record<string, string> = {
    Name: 'Ana López',
    Sex: 'F',
    Event: 'SBD',
    Equipment: 'Raw',
    Age: '27',
    BodyweightKg: '60',
    Best3SquatKg: '100',
    Best3BenchKg: '55',
    Best3DeadliftKg: '120',
    Place: '1',
    Date: '2024-05-04',
    MeetName: 'Open',
    ...values,
  };
  return HEADER.split(',').map((name) => base[name] ?? '');
};

describe('OpenPowerlifting rows (spec 024 D4)', () => {
  it('splits quoted fields', () => {
    expect(splitCsvLine('a,"Meet, City","say ""hi""",b')).toEqual([
      'a',
      'Meet, City',
      'say "hi"',
      'b',
    ]);
  });

  it('keeps a raw full-power result of an adult', () => {
    expect(parseOplRow(row({}), header)).toEqual({
      name: 'Ana López',
      sex: 'female',
      age: 27,
      bodyweightKg: 60,
      squatKg: 100,
      benchKg: 55,
      deadliftKg: 120,
    });
  });

  it('leaves out equipped, single-lift, disqualified, failed, minor, ageless and old results', () => {
    for (const change of [
      { Equipment: 'Single-ply' },
      { Equipment: 'Wraps' },
      { Event: 'B' },
      { Place: 'DQ' },
      { Place: 'NS' },
      { Best3BenchKg: '-60' },
      { Best3SquatKg: '' },
      { Age: '17.5' },
      { Age: '' },
      { BodyweightKg: '' },
      { Sex: 'Mx' },
      { Date: '2011-12-31' },
    ]) {
      expect(parseOplRow(row(change), header), JSON.stringify(change)).toBeNull();
    }
  });

  it('maps ages to the bands', () => {
    expect([18, 29.5, 30, 45, 59, 60, 75].map(oplAgeBand)).toEqual([
      '18-29',
      '18-29',
      '30-39',
      '40-49',
      '50-59',
      '60+',
      '60+',
    ]);
  });
});

describe('summarizeOpl', () => {
  const entry = (name: string, benchKg: number, age = 25): OplEntry => ({
    name,
    sex: 'male',
    age,
    bodyweightKg: 100,
    squatKg: benchKg * 1.5,
    benchKg,
    deadliftKg: benchKg * 2,
  });

  it('counts each lifter once per band, with their best', () => {
    const summary = summarizeOpl([
      entry('A', 100),
      entry('A', 120),
      entry('B', 140),
      entry('C', 80, 45),
    ]);
    expect(summary.lifters.male['18-29']).toBe(2);
    expect(summary.lifters.male['40-49']).toBe(1);
    // A's best (1.2) and B's (1.4): the median is 1.3.
    expect(summary.quantiles.male['18-29'].bench['50']).toBe(1.3);
    expect(summary.medianToBench.male).toEqual({ squat: 1.5, deadlift: 2 });
  });
});
