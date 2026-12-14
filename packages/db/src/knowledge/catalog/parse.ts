import {
  DietOriginSchema,
  EU_ALLERGENS,
  type DietOrigin,
  type EuAllergen,
  type QuantityUnit,
} from '@pt/contracts';

/**
 * The curated catalog (`foods.csv`, spec 005 AC1): which source records we use and the names,
 * synonyms and household servings we wrote for them. Values per 100 g always come from the source; a
 * drink is stored in ml with the density we give it (spec 020 AC1). A dish ingredient carries its
 * curated origin and EU-14 allergens (spec 025 AC1). An alcoholic drink is marked (`alcohol` = `yes`): it
 * does not count as water (spec 023).
 */

export const CATALOG_COLUMNS = [
  'key',
  'source',
  'source_id',
  'popularity',
  'name_es',
  'synonyms_es',
  'servings_es',
  'name_en',
  'servings_en',
  'unit',
  'density',
  'diet_origin',
  'allergens',
  'alcohol',
] as const;

export interface CatalogServing {
  labelEs: string;
  labelEn: string;
  /** In the food's unit: grams, or millilitres for a drink. */
  grams: number;
}

export interface CatalogEntry {
  key: string;
  source: string;
  sourceId: string;
  popularity: number;
  nameEs: string;
  nameEn: string;
  synonymsEs: string[];
  servings: CatalogServing[];
  /** `ml` for a drink (spec 020 AC1); empty in the CSV means `g`. */
  unit: QuantityUnit;
  /** Grams per millilitre; set exactly for a food in ml. */
  density: number | null;
  /**
   * Where the food comes from, curated for a dish ingredient (spec 025 AC1); null when the food is not
   * curated.
   */
  dietOrigin: DietOrigin | null;
  /**
   * The EU-14 allergens, traces included (`gluten | milk` in the CSV): complete when `dietOrigin` is
   * set, else empty, which means "no data".
   */
  allergens: EuAllergen[];
  /** An alcoholic drink (spec 023): only a food in ml can be one. */
  containsAlcohol: boolean;
}

const DENSITY_MIN = 0.5;
const DENSITY_MAX = 2;

/**
 * The `diet_origin` and `allergens` cells (spec 025 AC1): a curated food has an origin, and its
 * allergens (possibly none) are complete; a food without an origin has no allergens listed.
 */
function parseCuration(
  originCell: string,
  allergensCell: string,
): { dietOrigin: DietOrigin | null; allergens: EuAllergen[] } | string {
  const names = allergensCell
    .split('|')
    .map((name) => name.trim())
    .filter(Boolean);
  if (originCell === '') {
    return names.length
      ? 'allergens are listed only with a diet_origin'
      : { dietOrigin: null, allergens: [] };
  }
  const origin = DietOriginSchema.safeParse(originCell);
  if (!origin.success) return `diet_origin must be one of ${DietOriginSchema.options.join(', ')}`;
  const allergens: EuAllergen[] = [];
  for (const name of names) {
    const tag = EU_ALLERGENS.find((allergen) => allergen === `en:${name}`);
    if (!tag) return `unknown allergen "${name}"`;
    if (allergens.includes(tag)) return `repeated allergen "${name}"`;
    allergens.push(tag);
  }
  return { dietOrigin: origin.data, allergens };
}

/** RFC 4180 CSV: comma-separated, double quotes around fields that contain commas or quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((value) => value.trim() !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some((value) => value.trim() !== '')) rows.push(row);
  return rows;
}

const SERVING = /^(.+?)\s*\((\d+(?:[.,]\d+)?)\s*(g|ml)\)$/;

/**
 * `1 huevo mediano (55 g) | 1 huevo grande (65 g)` → labels and grams; a drink's servings are in ml
 * (`1 vaso (250 ml)`), and every serving must be in the food's unit.
 */
function parseServings(
  text: string,
  unit: QuantityUnit,
): { label: string; grams: number }[] | string {
  const parts = text
    .split('|')
    .map((part) => part.trim())
    .filter(Boolean);
  const servings: { label: string; grams: number }[] = [];
  for (const part of parts) {
    const match = SERVING.exec(part);
    if (!match) return `serving without grams or ml: "${part}"`;
    if (match[3] !== unit) return `serving in ${match[3]}, but the food is in ${unit}: "${part}"`;
    const grams = Number(match[2]!.replace(',', '.'));
    if (!(grams > 0 && grams <= 2000)) return `serving quantity out of range: "${part}"`;
    servings.push({ label: match[1]!.trim(), grams });
  }
  return servings;
}

/** The `unit` and `density` cells (spec 020 AC1): a drink in ml needs a density, nothing else has one. */
function parseUnit(
  unitCell: string,
  densityCell: string,
): { unit: QuantityUnit; density: number | null } | string {
  if (unitCell !== '' && unitCell !== 'g' && unitCell !== 'ml') return 'unit must be g or ml';
  const unit: QuantityUnit = unitCell === 'ml' ? 'ml' : 'g';
  if (unit === 'g')
    return densityCell === '' ? { unit, density: null } : 'only a food in ml has a density';
  const density = Number(densityCell);
  const valid =
    densityCell !== '' &&
    /^\d+(\.\d{1,3})?$/.test(densityCell) &&
    density >= DENSITY_MIN &&
    density <= DENSITY_MAX;
  return valid
    ? { unit, density }
    : `a food in ml needs a density between ${DENSITY_MIN} and ${DENSITY_MAX} g/ml`;
}

export interface CatalogParseResult {
  entries: CatalogEntry[];
  /** Line number (1 = header) and reason, for rows that cannot be used. */
  errors: { line: number; reason: string }[];
}

const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Parses and validates `foods.csv`; invalid rows are reported, never imported. */
export function parseCatalog(text: string): CatalogParseResult {
  const [header, ...rows] = parseCsv(text);
  const errors: { line: number; reason: string }[] = [];
  if (!header || header.map((h) => h.trim()).join(',') !== CATALOG_COLUMNS.join(',')) {
    return {
      entries: [],
      errors: [{ line: 1, reason: `header must be ${CATALOG_COLUMNS.join(',')}` }],
    };
  }
  const entries: CatalogEntry[] = [];
  const keys = new Set<string>();
  const records = new Set<string>();
  rows.forEach((cells, index) => {
    const line = index + 2;
    if (cells.length !== CATALOG_COLUMNS.length) {
      errors.push({
        line,
        reason: `expected ${CATALOG_COLUMNS.length} fields, got ${cells.length}`,
      });
      return;
    }
    const [
      key,
      source,
      sourceId,
      popularity,
      nameEs,
      synonymsEs,
      servingsEs,
      nameEn,
      servingsEn,
      unitCell,
      densityCell,
      originCell,
      allergensCell,
      alcoholCell,
    ] = cells.map((cell) => cell.trim()) as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const fail = (reason: string) => errors.push({ line, reason: `${key || '?'}: ${reason}` });
    if (!KEY.test(key)) return fail('key must be kebab-case ASCII');
    if (keys.has(key)) return fail('duplicate key');
    if (records.has(`${source}:${sourceId}`))
      return fail(`duplicate source record ${source}:${sourceId}`);
    if (!source || !sourceId) return fail('source and source_id are required');
    const pop = Number(popularity);
    if (!Number.isInteger(pop) || pop < 1 || pop > 9) return fail('popularity must be 1–9');
    if (!nameEs || !nameEn) return fail('name_es and name_en are required');
    const quantity = parseUnit(unitCell, densityCell);
    if (typeof quantity === 'string') return fail(quantity);
    const es = parseServings(servingsEs, quantity.unit);
    const en = parseServings(servingsEn, quantity.unit);
    if (typeof es === 'string') return fail(es);
    if (typeof en === 'string') return fail(en);
    if (es.length !== en.length || es.some((s, i) => s.grams !== en[i]!.grams)) {
      return fail('servings_es and servings_en must list the same grams in the same order');
    }
    const curation = parseCuration(originCell, allergensCell);
    if (typeof curation === 'string') return fail(curation);
    if (alcoholCell !== '' && alcoholCell !== 'yes') return fail('alcohol must be yes or empty');
    if (alcoholCell === 'yes' && quantity.unit !== 'ml')
      return fail('only a drink in ml has alcohol');
    keys.add(key);
    records.add(`${source}:${sourceId}`);
    entries.push({
      key,
      source,
      sourceId,
      popularity: pop,
      nameEs,
      nameEn,
      synonymsEs: synonymsEs
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean),
      servings: es.map((s, i) => ({ labelEs: s.label, labelEn: en[i]!.label, grams: s.grams })),
      unit: quantity.unit,
      density: quantity.density,
      ...curation,
      containsAlcohol: alcoholCell === 'yes',
    });
  });
  return { entries, errors };
}
