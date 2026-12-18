import type { DietType, MealPlanAiPreferenceRules } from '@pt/contracts';
import { allergyTags } from '../food/allergens';
import type { MealPlanInput } from './meal-plan';
import type { MealPlanAiPreferenceRead } from './meal-plan-ai';

/**
 * What the AI menu's preference text rules out (spec 025 part c, D33, D36). The model only steers the
 * choice; these are read by `@pt/core` so an allergy typed in the box ("soy celíaca, sin gluten") is a
 * hard rule even when the profile does not have it. The reading is narrow on purpose: a term counts only
 * after a cue ("sin", "alergia a", "intolerante a", "-free") and only when it names an allergen itself
 * ("gluten", "lactosa", "frutos secos"), never a food that has one ("sin pan" is a taste).
 */

/** The allergen words a preference may name, without accents, the longest phrases first. */
const ALLERGEN_PHRASES: readonly string[][] = [
  'frutos secos',
  'fruto seco',
  'tree nuts',
  'tree nut',
  'gluten',
  'celiaquia',
  'trigo',
  'wheat',
  'lactosa',
  'lactose',
  'leche',
  'lacteos',
  'lacteo',
  'lacteas',
  'milk',
  'dairy',
  'huevo',
  'huevos',
  'egg',
  'eggs',
  'pescado',
  'pescados',
  'fish',
  'marisco',
  'mariscos',
  'crustaceo',
  'crustaceos',
  'molusco',
  'moluscos',
  'shellfish',
  'seafood',
  'cacahuete',
  'cacahuetes',
  'mani',
  'peanut',
  'peanuts',
  'nueces',
  'nuez',
  'almendra',
  'almendras',
  'avellana',
  'avellanas',
  'nut',
  'nuts',
  'soja',
  'soy',
  'soya',
  'sesamo',
  'sesame',
  'mostaza',
  'mustard',
  'apio',
  'celery',
  'altramuz',
  'altramuces',
  'lupin',
  'sulfito',
  'sulfitos',
  'sulfite',
  'sulfites',
  'sulphite',
  'sulphites',
]
  .map((phrase) => phrase.split(' '))
  .sort((a, b) => b.length - a.length);

const MEAT_WORDS = new Set(['carne', 'carnes', 'meat']);
const CELIAC_WORDS = new Set(['celiaca', 'celiaco', 'celiacos', 'celiacas', 'celiac', 'coeliac']);
const DIET_WORDS: ReadonlyMap<string, DietType> = new Map([
  ...['vegano', 'vegana', 'veganos', 'veganas', 'vegan'].map((w) => [w, 'vegan'] as const),
  ...['vegetariano', 'vegetariana', 'vegetarianos', 'vegetarianas', 'vegetarian'].map(
    (w) => [w, 'vegetarian'] as const,
  ),
  ...['pescetariano', 'pescetariana', 'pescatariano', 'pescatariana', 'pescatarian'].map(
    (w) => [w, 'pescatarian'] as const,
  ),
]);

/** Cues an allergy list follows ("alergia al marisco y a los frutos secos"): any connector goes on. */
const STRONG_CUES: readonly string[][] = [
  'alergia',
  'alergias',
  'alergico',
  'alergica',
  'intolerancia',
  'intolerancias',
  'intolerante',
  'allergic',
  'allergy',
  'allergies',
  'intolerant',
  'intolerance',
].map((cue) => [cue]);

/** Cues a choice follows ("sin gluten ni lactosa"): only "ni" and "o" go on, so a taste after "y" stays one. */
const WEAK_CUES: readonly string[][] = [
  'no puedo comer',
  'no puedo tomar',
  'no como',
  'no tomo',
  'cannot eat',
  'can t eat',
  'don t eat',
  'do not eat',
  'sin',
  'without',
  'evito',
  'evitar',
  'avoid',
]
  .map((cue) => cue.split(' '))
  .sort((a, b) => b.length - a.length);

const STRONG_LINKS = new Set(['y', 'e', 'o', 'u', 'ni', 'and', 'or', 'nor', ',']);
const WEAK_LINKS = new Set(['o', 'u', 'ni', 'or', 'nor']);
const ARTICLES = new Set([
  'a',
  'al',
  'la',
  'las',
  'el',
  'los',
  'de',
  'del',
  'the',
  'to',
  'of',
  'any',
]);
/** English cues after the term: "gluten-free", "nut allergy", "lactose intolerance". */
const AFTER_CUES = new Set(['free', 'allergy', 'allergies', 'intolerance']);

const DIET_RANK: Record<DietType, number> = {
  omnivore: 0,
  other: 0,
  pescatarian: 1,
  vegetarian: 2,
  vegan: 3,
};

/** Clauses of the text, lower case without accents, with the commas as their own word. */
function clausesOf(text: string): string[][] {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[.;:!?()\n]+/)
    .map((clause) =>
      clause
        .replace(/,/g, ' , ')
        .replace(/[^a-z0-9,]+/g, ' ')
        .trim()
        .split(' ')
        .filter((word) => word.length > 0),
    );
}

const startsWith = (words: readonly string[], at: number, phrase: readonly string[]) =>
  phrase.every((word, k) => words[at + k] === word);

const endsAt = (words: readonly string[], end: number, phrase: readonly string[]) =>
  end - phrase.length >= 0 && phrase.every((word, k) => words[end - phrase.length + k] === word);

interface Found {
  allergies: string[];
  meat: boolean;
}

/** The allergen terms (and "carne") of a list from `at`, while the links allow it. */
function readList(words: readonly string[], at: number, links: ReadonlySet<string>): Found {
  const found: Found = { allergies: [], meat: false };
  let j = at;
  for (;;) {
    while (j < words.length && ARTICLES.has(words[j] ?? '')) j++;
    const phrase = ALLERGEN_PHRASES.find((p) => startsWith(words, j, p));
    if (phrase) {
      found.allergies.push(phrase.join(' '));
      j += phrase.length;
    } else if (MEAT_WORDS.has(words[j] ?? '')) {
      found.meat = true;
      j++;
    } else {
      break;
    }
    if (j < words.length && links.has(words[j] ?? '')) {
      j++;
      continue;
    }
    break;
  }
  return found;
}

/**
 * The hard rules a preference adds to the profile's (D33): allergen terms after a cue that the profile's
 * allergies do not already cover, and a diet stricter than the profile's. Empty for a plain taste.
 */
export function mealPlanPreferenceRules(
  text: string,
  prefs: Pick<MealPlanInput['prefs'], 'dietType' | 'allergies'>,
): MealPlanAiPreferenceRules {
  const terms: string[] = [];
  let diet: DietType | null = null;
  const stricter = (candidate: DietType) => {
    if (DIET_RANK[candidate] > DIET_RANK[diet ?? prefs.dietType]) diet = candidate;
  };
  for (const words of clausesOf(text)) {
    for (let i = 0; i < words.length; i++) {
      const word = words[i] ?? '';
      const negated = words[i - 1] === 'no' || words[i - 2] === 'no';
      if (CELIAC_WORDS.has(word) && !negated) terms.push('gluten');
      const dietWord = DIET_WORDS.get(word);
      if (dietWord && !negated) stricter(dietWord);
      if (AFTER_CUES.has(word)) {
        const phrase = ALLERGEN_PHRASES.find((p) => endsAt(words, i, p));
        if (phrase) terms.push(phrase.join(' '));
      }
      const strong = STRONG_CUES.find((cue) => startsWith(words, i, cue));
      const weak = strong ? undefined : WEAK_CUES.find((cue) => startsWith(words, i, cue));
      const cue = strong ?? weak;
      if (!cue) continue;
      const found = readList(words, i + cue.length, strong ? STRONG_LINKS : WEAK_LINKS);
      terms.push(...found.allergies);
      if (found.meat) stricter('pescatarian');
    }
  }
  const covered = new Set(allergyTags(prefs.allergies).tags);
  const allergies: string[] = [];
  const seen = new Set(covered);
  for (const term of terms) {
    const tags = allergyTags([term]).tags;
    if (tags.length === 0 || tags.every((tag) => seen.has(tag))) continue;
    for (const tag of tags) seen.add(tag);
    allergies.push(term);
  }
  return { allergies, dietType: diet };
}

/** The plan's input with a preference's rules added: never looser than the profile (D33). */
export function withPreferenceRules(
  input: MealPlanInput,
  rules: MealPlanAiPreferenceRules,
): MealPlanInput {
  if (rules.allergies.length === 0 && rules.dietType === null) return input;
  const dietType =
    rules.dietType !== null && DIET_RANK[rules.dietType] > DIET_RANK[input.prefs.dietType]
      ? rules.dietType
      : input.prefs.dietType;
  return {
    ...input,
    prefs: {
      ...input.prefs,
      dietType,
      allergies: [...input.prefs.allergies, ...rules.allergies],
    },
  };
}

/**
 * A preference that asks for less than the targets (D36): an amount of kcal, fasting, skipping a meal,
 * eating less, a deficit or a weight loss. The plan keeps the targets; the preview says so in a neutral
 * line. Narrow on purpose: "evitar cenas pesadas" is a taste.
 */
const RESTRICTION_TERMS: readonly RegExp[] = [
  /\b\d+ ?(kcal|calorias|calories|cal)\b/,
  /\bayun/,
  /\bfasting\b/,
  /\b16 ?8\b/,
  /\bomad\b/,
  /\bcomer menos\b/,
  /\bcoma menos\b/,
  /\beat less\b/,
  /\bsaltar(me|se)? (el |la )?(desayuno|comida|almuerzo|cena|merienda)/,
  /\bskip(ping)? (breakfast|lunch|dinner|meals?)\b/,
  /\bdeficit\b/,
  /\badelgaz/,
  /\bperder (peso|kilos|grasa)\b/,
  /\bbajar (de )?(peso|kilos)\b/,
  /\blose (weight|fat)\b/,
  /\bweight loss\b/,
  /\bdetox\b/,
  /\bpocas calorias\b/,
  /\bbajo en calorias\b/,
  /\blow cal(orie)?\b/,
];

export function preferenceAsksRestriction(text: string): boolean {
  const plain = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');
  return RESTRICTION_TERMS.some((term) => term.test(plain));
}

/** The preference's rules and whether it asked for less, for the job's result (D33, D36). */
export function readMealPlanPreference(
  text: string,
  prefs: Pick<MealPlanInput['prefs'], 'dietType' | 'allergies'>,
): MealPlanAiPreferenceRead {
  return {
    rules: mealPlanPreferenceRules(text, prefs),
    restrictionAsked: preferenceAsksRestriction(text),
  };
}
