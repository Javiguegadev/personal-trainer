/**
 * OpenPowerlifting (spec 024, decision D4): the upper part of the anchor lifts' reference curves comes
 * from raw full-power meets. Public domain (the data waives every right; attribution is suggested).
 * `summarizeOpl` reduces the bulk CSV to per-sex, per-age-band quantiles of each lift's ratio to body
 * weight, one entry per lifter and band (their best), plus the per-lifter squat/bench and
 * deadlift/bench ratios used to draw the lower part of the squat and deadlift curves (D2).
 */
import type { AgeBand, StrengthGroup } from '@pt/contracts';

export type OplLift = 'squat' | 'bench' | 'deadlift';
export const OPL_LIFTS: readonly OplLift[] = ['squat', 'bench', 'deadlift'];

/** The percentile points kept from OpenPowerlifting. */
export const OPL_POINTS = [5, 10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90, 95, 99] as const;

/** Meets from this date: raw lifting before it was a small, different population. */
export const OPL_FROM_DATE = '2012-01-01';

export interface OplEntry {
  name: string;
  sex: StrengthGroup;
  age: number;
  bodyweightKg: number;
  squatKg: number;
  benchKg: number;
  deadliftKg: number;
}

/** Splits one CSV line, with quoted fields ("Meet, City"). */
export function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      fields.push(field);
      field = '';
    } else field += c;
  }
  fields.push(field);
  return fields;
}

/**
 * One row of the bulk CSV as an entry, or null when it is out: not a raw full-power (SBD) result, a
 * disqualified or absent lifter, a missing lift (a failed one is negative), no age or under 18, no
 * body weight, or a meet before 2012.
 */
export function parseOplRow(
  fields: readonly string[],
  header: ReadonlyMap<string, number>,
): OplEntry | null {
  const get = (name: string) => fields[header.get(name) ?? -1] ?? '';
  if (get('Event') !== 'SBD' || get('Equipment') !== 'Raw') return null;
  const sex = get('Sex') === 'M' ? 'male' : get('Sex') === 'F' ? 'female' : null;
  if (sex === null) return null;
  if (['DQ', 'DD', 'NS'].includes(get('Place'))) return null;
  if (get('Date') < OPL_FROM_DATE) return null;
  const age = Number(get('Age'));
  const bodyweightKg = Number(get('BodyweightKg'));
  const squatKg = Number(get('Best3SquatKg'));
  const benchKg = Number(get('Best3BenchKg'));
  const deadliftKg = Number(get('Best3DeadliftKg'));
  if (!get('Age') || !(age >= 18)) return null;
  if (!(bodyweightKg >= 30)) return null;
  if (!(squatKg > 0 && benchKg > 0 && deadliftKg > 0)) return null;
  return { name: get('Name'), sex, age, bodyweightKg, squatKg, benchKg, deadliftKg };
}

export function oplAgeBand(age: number): AgeBand {
  if (age < 30) return '18-29';
  if (age < 40) return '30-39';
  if (age < 50) return '40-49';
  if (age < 60) return '50-59';
  return '60+';
}

/** The value at percentile `p` of sorted values, interpolated between neighbours. */
function quantile(sorted: readonly number[], p: number): number {
  const index = (p / 100) * (sorted.length - 1);
  const low = Math.floor(index);
  const high = Math.ceil(index);
  return sorted[low]! + (index - low) * (sorted[high]! - sorted[low]!);
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

export type OplQuantiles = Record<string, number>;

export interface OplSummary {
  /** Lifters counted, per sex and band. */
  lifters: Record<StrengthGroup, Record<AgeBand, number>>;
  /** Per sex, band and lift: the ratio (lift / body weight) at each point of `OPL_POINTS`. */
  quantiles: Record<StrengthGroup, Record<AgeBand, Record<OplLift, OplQuantiles>>>;
  /** Per sex, every band: the median of each lifter's squat/bench and deadlift/bench (D2). */
  medianToBench: Record<StrengthGroup, { squat: number; deadlift: number }>;
}

const BANDS: readonly AgeBand[] = ['18-29', '30-39', '40-49', '50-59', '60+'];
const GROUPS: readonly StrengthGroup[] = ['female', 'male'];

/**
 * The summary of the entries: one per lifter and band, their best ratio of each lift in that band (a
 * lifter who competes often would weigh more otherwise).
 */
export function summarizeOpl(entries: Iterable<OplEntry>): OplSummary {
  const best = new Map<
    string,
    { sex: StrengthGroup; band: AgeBand; squat: number; bench: number; deadlift: number }
  >();
  for (const e of entries) {
    const band = oplAgeBand(e.age);
    const key = `${e.sex}|${band}|${e.name}`;
    const ratios = {
      squat: e.squatKg / e.bodyweightKg,
      bench: e.benchKg / e.bodyweightKg,
      deadlift: e.deadliftKg / e.bodyweightKg,
    };
    const current = best.get(key);
    best.set(key, {
      sex: e.sex,
      band,
      squat: Math.max(current?.squat ?? 0, ratios.squat),
      bench: Math.max(current?.bench ?? 0, ratios.bench),
      deadlift: Math.max(current?.deadlift ?? 0, ratios.deadlift),
    });
  }
  const lifters = {} as OplSummary['lifters'];
  const quantiles = {} as OplSummary['quantiles'];
  const medianToBench = {} as OplSummary['medianToBench'];
  for (const sex of GROUPS) {
    lifters[sex] = {} as Record<AgeBand, number>;
    quantiles[sex] = {} as Record<AgeBand, Record<OplLift, OplQuantiles>>;
    const all = [...best.values()].filter((b) => b.sex === sex);
    const sortedOf = (values: number[]) => values.sort((a, b) => a - b);
    medianToBench[sex] = {
      squat: round3(quantile(sortedOf(all.map((b) => b.squat / b.bench)), 50)),
      deadlift: round3(quantile(sortedOf(all.map((b) => b.deadlift / b.bench)), 50)),
    };
    for (const band of BANDS) {
      const rows = all.filter((b) => b.band === band);
      lifters[sex][band] = rows.length;
      quantiles[sex][band] = {} as Record<OplLift, OplQuantiles>;
      for (const lift of OPL_LIFTS) {
        const sorted = sortedOf(rows.map((b) => b[lift]));
        quantiles[sex][band][lift] = Object.fromEntries(
          OPL_POINTS.map((p) => [String(p), sorted.length ? round3(quantile(sorted, p)) : 0]),
        );
      }
    }
  }
  return { lifters, quantiles, medianToBench };
}
