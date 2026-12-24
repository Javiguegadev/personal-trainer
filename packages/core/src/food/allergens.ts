import { EU_ALLERGENS, type DietOrigin, type DietType, type EuAllergen } from '@pt/contracts';
import { normalizeSearchText } from './search';

/**
 * The allergy dictionary of spec 025: words of a profile allergy or of a food name that mean one of
 * the 14 EU allergens, in es and en, normalized (lowercase, no accents), in the singular: every word
 * also matches its plural ("fruto seco" matches "frutos secos"). The professional reviews it (Open
 * questions). Over-matching is the safe side: a false hit only drops a dish.
 */
const ALLERGEN_TERMS: Record<EuAllergen, readonly string[]> = {
  'en:gluten': [
    'gluten',
    'celiaquia',
    'celiaco',
    'celiaca',
    'celiac',
    'coeliac',
    'trigo',
    'wheat',
    'cebada',
    'barley',
    'malta',
    'malt',
    'centeno',
    'rye',
    'avena',
    'oat',
    'espelta',
    'spelt',
    'kamut',
    'pan',
    'bread',
    'tostada',
    'toast',
    'pasta',
    'macarron',
    'macaroni',
    'espagueti',
    'spaghetti',
    'fideo',
    'noodle',
    'lasana',
    'lasagna',
    'lasagne',
    'harina',
    'flour',
    'cuscus',
    'couscous',
    'semola',
    'semolina',
    'bulgur',
    'seitan',
    'galleta',
    'biscuit',
    'cookie',
    'cracker',
    'pizza',
    'picatoste',
    'crouton',
    'rebozado',
    'breaded',
    'empanado',
    'empanada',
    'empanadilla',
    'hojaldre',
    'pastry',
    'bollo',
    'bolleria',
    'magdalena',
    'muffin',
    'bizcocho',
    'cake',
    'tarta',
    'cruasan',
    'croissant',
    'brioche',
    'crep',
    'crepe',
    'pancake',
    'gofre',
    'waffle',
    'donut',
    'rosquilla',
    'churro',
    'cereal',
    'muesli',
    'granola',
    'cerveza',
    'beer',
    'salsa de soja',
    'soy sauce',
  ],
  'en:crustaceans': [
    'crustaceo',
    'crustacean',
    'marisco',
    'shellfish',
    'seafood',
    'gamba',
    'langostino',
    'camaron',
    'langosta',
    'bogavante',
    'cangrejo',
    'cigala',
    'necora',
    'centollo',
    'carabinero',
    'percebe',
    'quisquilla',
    'krill',
    'shrimp',
    'prawn',
    'lobster',
    'crab',
    'crayfish',
  ],
  'en:eggs': [
    'huevo',
    'egg',
    'clara',
    'yema',
    'mayonesa',
    'mayonnaise',
    'alioli',
    'aioli',
    'merengue',
    'meringue',
    'tortilla de patata',
    'tortilla espanola',
    'tortilla francesa',
    'omelette',
    'omelet',
    'natilla',
    'custard',
    'flan',
    'magdalena',
    'bizcocho',
    'crep',
    'crepe',
    'brioche',
    'rebozado',
  ],
  'en:fish': [
    'pescado',
    'pez',
    'fish',
    'anisakis',
    'atun',
    'tuna',
    'bonito',
    'melva',
    'salmon',
    'merluza',
    'pescadilla',
    'hake',
    'bacalao',
    'bacaladilla',
    'cod',
    'haddock',
    'sardina',
    'sardinilla',
    'sardine',
    'caballa',
    'mackerel',
    'jurel',
    'chicharro',
    'boqueron',
    'anchoa',
    'anchovy',
    'dorada',
    'lubina',
    'seabass',
    'sea bass',
    'besugo',
    'mero',
    'palometa',
    'rape',
    'monkfish',
    'lenguado',
    'sole',
    'plaice',
    'halibut',
    'trucha',
    'trout',
    'rodaballo',
    'turbot',
    'salmonete',
    'arenque',
    'herring',
    'carpa',
    'carp',
    'lucio',
    'pike',
    'tiburon',
    'shark',
    'cazon',
    'pez espada',
    'swordfish',
    'emperador',
    'anguila',
    'angula',
    'gula',
    'eel',
    'surimi',
    'panga',
    'pangasius',
    'abadejo',
    'pollock',
  ],
  'en:peanuts': ['cacahuete', 'cacahuate', 'mani', 'peanut', 'fruto seco'],
  'en:soybeans': ['soja', 'soya', 'soy', 'tofu', 'edamame', 'tempeh', 'miso', 'tamari'],
  'en:milk': [
    'leche',
    'milk',
    'lacteo',
    'lactea',
    'dairy',
    'lactosa',
    'lactose',
    'aplv',
    'plv',
    'queso',
    'cheese',
    'yogur',
    'yogurt',
    'yoghurt',
    'kefir',
    'skyr',
    'quark',
    'nata',
    'cream',
    'mantequilla',
    'butter',
    'requeson',
    'ricotta',
    'mozzarella',
    'mascarpone',
    'parmesano',
    'parmesan',
    'burrata',
    'cuajada',
    'suero',
    'whey',
    'caseina',
    'casein',
    'bechamel',
    'ghee',
    'helado',
    'natilla',
    'custard',
    'flan',
    'brioche',
  ],
  'en:nuts': [
    'fruto seco',
    'fruto de cascara',
    'tree nut',
    'nut',
    'nuez',
    'nueces',
    'walnut',
    'almendra',
    'almond',
    'avellana',
    'hazelnut',
    'anacardo',
    'cashew',
    'pistacho',
    'pistachio',
    'macadamia',
    'pecana',
    'pacana',
    'pecan',
    'brazil nut',
    'turron',
    'mazapan',
    'marzipan',
    'praline',
    'nougat',
  ],
  'en:celery': ['apio', 'celery', 'celeriac'],
  'en:mustard': ['mostaza', 'mustard'],
  'en:sesame-seeds': ['sesamo', 'sesame', 'tahini', 'tahin', 'hummus', 'humus', 'halva'],
  'en:sulphur-dioxide-and-sulphites': [
    'sulfito',
    'sulphite',
    'sulfite',
    'vino',
    'wine',
    'vinagre',
    'vinegar',
  ],
  'en:lupin': ['altramuz', 'altramuces', 'lupin', 'lupine'],
  'en:molluscs': [
    'molusco',
    'mollusc',
    'mollusk',
    'marisco',
    'shellfish',
    'seafood',
    'mejillon',
    'mussel',
    'almeja',
    'clam',
    'berberecho',
    'cockle',
    'navaja',
    'zamburina',
    'calamar',
    'squid',
    'pulpo',
    'octopus',
    'sepia',
    'cuttlefish',
    'chipiron',
    'ostra',
    'oyster',
    'vieira',
    'scallop',
    'caracol',
    'snail',
    'escargot',
  ],
};

/** Phrases where a word does not mean its allergen ("leche de coco" is no milk). */
const NOT_THE_ALLERGEN: readonly { phrase: string; allergen: EuAllergen }[] = [
  ...[
    'leche de coco',
    'leche de almendra',
    'leche de soja',
    'leche de avena',
    'leche de arroz',
    'leche de anacardo',
    'leche de avellana',
    'coconut milk',
    'almond milk',
    'soy milk',
    'soya milk',
    'oat milk',
    'rice milk',
    'cashew milk',
    'mantequilla de cacahuete',
    'mantequilla de almendra',
    'peanut butter',
    'almond butter',
    'cashew butter',
    'cocoa butter',
    'coconut cream',
    'nata de coco',
  ].map((phrase) => ({ phrase, allergen: 'en:milk' as const })),
  ...[
    'fideo de arroz',
    'rice noodle',
    'pasta de arroz',
    'rice pasta',
    'harina de arroz',
    'rice flour',
    'harina de maiz',
    'corn flour',
    'harina de garbanzo',
    'chickpea flour',
    'rice cake',
    'pasta de sesamo',
  ].map((phrase) => ({ phrase, allergen: 'en:gluten' as const })),
  { phrase: 'butter bean', allergen: 'en:milk' },
  { phrase: 'nuez moscada', allergen: 'en:nuts' },
];

/**
 * A regulated claim that removes the allergen from the whole name: "sin gluten" (at most 20 ppm, EU
 * Regulation 828/2014). Any other "sin" keeps the allergen: "sin leche" may still carry traces.
 */
const FREE_OF: readonly { phrase: string; allergen: EuAllergen }[] = [
  { phrase: 'sin gluten', allergen: 'en:gluten' },
  { phrase: 'gluten free', allergen: 'en:gluten' },
  { phrase: 'without gluten', allergen: 'en:gluten' },
];

/** Words of a food name that mean meat, for the diets (spec 025 D4). */
const MEAT_TERMS: readonly string[] = [
  'carne',
  'meat',
  'pollo',
  'chicken',
  'pavo',
  'turkey',
  'ternera',
  'veal',
  'vaca',
  'buey',
  'beef',
  'cerdo',
  'pork',
  'jamon',
  'ham',
  'chorizo',
  'salchichon',
  'lomo',
  'cecina',
  'sobrasada',
  'longaniza',
  'butifarra',
  'fuet',
  'morcilla',
  'mortadela',
  'salami',
  'pepperoni',
  'embutido',
  'bacon',
  'beicon',
  'panceta',
  'pancetta',
  'tocino',
  'lard',
  'salchicha',
  'sausage',
  'hamburguesa',
  'burger',
  'albondiga',
  'meatball',
  'cordero',
  'lamb',
  'cabrito',
  'conejo',
  'rabbit',
  'pato',
  'duck',
  'codorniz',
  'quail',
  'venado',
  'ciervo',
  'jabali',
  'venison',
  'pechuga',
  'muslo',
  'contramuslo',
  'solomillo',
  'entrecot',
  'chuleta',
  'costilla',
  'steak',
  'higado',
  'liver',
  'pate',
  'callos',
  'molleja',
  'kebab',
  'gyros',
  'gelatina',
  'gelatin',
];

/** Animal foods that are neither flesh nor dairy or eggs: not vegan. */
const OTHER_ANIMAL_TERMS: readonly string[] = ['miel', 'honey'];

/** Words that say a name is plant-based ("hamburguesa vegetal"), for the diets only. */
const VEGAN_MARKERS = new Set(['vegano', 'vegana', 'vegan', 'vegetal']);
const VEGETARIAN_MARKERS = new Set(['vegetariano', 'vegetariana', 'vegetarian', 'veggie']);

/** Words of an allergy that say nothing about what to avoid ("alergia al kiwi" is "kiwi"). */
const NOISE = new Set([
  'alergia',
  'alergias',
  'alergico',
  'alergica',
  'intolerancia',
  'intolerancias',
  'intolerante',
  'allergy',
  'allergies',
  'allergic',
  'intolerance',
  'intolerant',
  'sin',
  'without',
  'free',
  'no',
  'de',
  'del',
  'la',
  'las',
  'el',
  'los',
  'al',
  'a',
  'y',
  'e',
  'o',
  'u',
  'con',
  'en',
  'to',
  'of',
  'and',
  'or',
  'the',
]);

const tokensOf = (text: string): string[] => normalizeSearchText(text).split(' ').filter(Boolean);

/** Whether `word` is `term` or one of its plurals. */
function sameWord(word: string, term: string): boolean {
  return word === term || word === `${term}s` || word === `${term}es`;
}

const SPLIT = (phrase: string) => phrase.split(' ');

/** The start indexes where the words of `phrase` appear in `tokens`, each word in any plural. */
function phraseStarts(tokens: readonly string[], phrase: readonly string[]): number[] {
  const starts: number[] = [];
  for (let i = 0; i + phrase.length <= tokens.length; i++) {
    if (phrase.every((word, j) => sameWord(tokens[i + j] ?? '', word))) starts.push(i);
  }
  return starts;
}

const TERMS = EU_ALLERGENS.map((allergen) => ({
  allergen,
  terms: ALLERGEN_TERMS[allergen].map(SPLIT),
}));
const NOT_THE = NOT_THE_ALLERGEN.map((e) => ({ ...e, words: SPLIT(e.phrase) }));
const FREE = FREE_OF.map((e) => ({ ...e, words: SPLIT(e.phrase) }));
const MEAT = MEAT_TERMS.map(SPLIT);
const OTHER_ANIMAL = OTHER_ANIMAL_TERMS.map(SPLIT);

interface Hit {
  allergen: EuAllergen;
  start: number;
  length: number;
}

/**
 * Every allergen word of a name, with where it is. A phrase that is not the allergen ("leche de
 * coco") does not count; with `claims`, "sin gluten" removes gluten from the whole name.
 */
function hitsOf(tokens: readonly string[], claims: boolean): Hit[] {
  const covered = (allergen: EuAllergen, start: number, length: number) =>
    NOT_THE.some(
      (e) =>
        e.allergen === allergen &&
        phraseStarts(tokens, e.words).some(
          (s) => s <= start && start + length <= s + e.words.length,
        ),
    );
  const hits: Hit[] = [];
  for (const { allergen, terms } of TERMS) {
    const free =
      claims && FREE.some((e) => e.allergen === allergen && phraseStarts(tokens, e.words).length);
    if (free) continue;
    for (const words of terms) {
      for (const start of phraseStarts(tokens, words)) {
        if (!covered(allergen, start, words.length)) {
          hits.push({ allergen, start, length: words.length });
        }
      }
    }
  }
  return hits;
}

const allergensOfHits = (hits: readonly Hit[]): EuAllergen[] =>
  EU_ALLERGENS.filter((allergen) => hits.some((hit) => hit.allergen === allergen));

/**
 * The EU allergens a food name says (spec 025 AC1, AC6): "Queso fresco" → milk; "marisco" →
 * crustaceans and molluscs. In the order of `EU_ALLERGENS`.
 */
export function nameAllergens(name: string): EuAllergen[] {
  return allergensOfHits(hitsOf(tokensOf(name), true));
}

/** The words of an allergy the dictionary did not read ("huevo y kiwi" → "kiwi"). */
function uncheckedWords(allergy: string): string[] {
  const tokens = tokensOf(allergy);
  const hits = hitsOf(tokens, false);
  return tokens.filter(
    (word, i) =>
      !NOISE.has(word) &&
      word.length >= 3 &&
      !hits.some((hit) => hit.start <= i && i < hit.start + hit.length),
  );
}

/**
 * The profile's allergies as EU allergens (spec 025 Assumptions): `tags`, the allergens the dictionary
 * maps them to, never denied ("sin gluten" typed as an allergy means gluten, D11); `byName`, the
 * allergies with words it does not know ("kiwi", "huevo y kiwi"), as typed, checked by name (AC9).
 */
export function allergyTags(allergies: readonly string[]): {
  tags: EuAllergen[];
  byName: string[];
} {
  const tags = new Set<EuAllergen>();
  const byName: string[] = [];
  for (const allergy of allergies) {
    for (const tag of allergensOfHits(hitsOf(tokensOf(allergy), false))) tags.add(tag);
    if (uncheckedWords(allergy).length > 0) byName.push(allergy.trim());
  }
  return { tags: EU_ALLERGENS.filter((tag) => tags.has(tag)), byName };
}

const wordIn = (tokens: readonly string[], word: string) =>
  tokens.some((token) => sameWord(token, word) || sameWord(word, token));

/**
 * Whether a name mentions the words of an allergy the dictionary does not read (AC9): any of them, so
 * "kiwi y piña" drops a dish with kiwi and one with piña. Over-excluding is the safe side.
 */
export function mentionsAllergy(name: string, allergy: string): boolean {
  const tokens = tokensOf(name);
  return uncheckedWords(allergy).some((word) => wordIn(tokens, word));
}

/** Whether a name mentions a disliked food: all its words ("pimiento rojo" is not every "rojo"). */
export function mentionsDislike(name: string, dislike: string): boolean {
  const words = tokensOf(dislike).filter((word) => !NOISE.has(word) && word.length >= 3);
  const tokens = tokensOf(name);
  return words.length > 0 && words.every((word) => wordIn(tokens, word));
}

/**
 * A dislike that names a whole food group (spec 025 D50): the menus leave out the group, not only the
 * dishes whose names say the word, since no fish dish is called "pescado". A single food ("merluza",
 * "leche") or a part of a group ("pescado azul", "carne picada") stays a dislike by name.
 */
export interface DislikedGroup {
  /** The EU allergens that mark the group's dishes. */
  tags: readonly EuAllergen[];
  /** The diet a dish must suit: "carne" leaves the pescatarian dishes. */
  diet: 'pescatarian' | null;
  /** The group's foods by name, where no allergen marks it (pulses). */
  names: readonly string[];
}

const DISLIKED_GROUPS: readonly (DislikedGroup & { words: readonly string[] })[] = [
  { words: ['pescado', 'pescados', 'fish'], tags: ['en:fish'], diet: null, names: [] },
  {
    words: ['marisco', 'mariscos', 'seafood', 'shellfish'],
    tags: ['en:crustaceans', 'en:molluscs'],
    diet: null,
    names: [],
  },
  {
    words: ['frutos secos', 'fruto seco', 'nuts', 'tree nuts'],
    tags: ['en:peanuts', 'en:nuts'],
    diet: null,
    names: [],
  },
  {
    words: ['lacteos', 'lacteo', 'productos lacteos', 'dairy'],
    tags: ['en:milk'],
    diet: null,
    names: [],
  },
  { words: ['carne', 'carnes', 'meat'], tags: [], diet: 'pescatarian', names: [] },
  {
    words: ['legumbres', 'legumbre', 'legumes', 'pulses'],
    tags: [],
    diet: null,
    names: [
      'lentejas',
      'garbanzos',
      'alubias',
      'judias blancas',
      'judias pintas',
      'judias rojas',
      'habas',
      'frijoles',
      'hummus',
      'lentils',
      'chickpeas',
      'white beans',
      'kidney beans',
      'black beans',
      'butter beans',
      'broad beans',
      'baked beans',
      'houmous',
    ],
  },
];

/** The group a dislike names as a whole ("pescado", "la carne", "legumbres"), or null. */
export function dislikedGroup(dislike: string): DislikedGroup | null {
  const plain = normalizeSearchText(dislike)
    .trim()
    .replace(/^(el|la|los|las|the)\s+/, '');
  const group = DISLIKED_GROUPS.find((g) => g.words.includes(plain));
  return group ? { tags: group.tags, diet: group.diet, names: group.names } : null;
}

/** Words of an allergy that mean all meat: the catalog does not say which foods have pork or alpha-gal. */
const MEAT_ALLERGY: readonly string[] = ['cerdo', 'porcino', 'pork', 'alfa gal', 'alpha gal'];

/** A pulse allergy also covers the pulses nobody calls by that word at the table. */
const PULSE_ALLERGY: Pick<DislikedGroup, 'tags' | 'names'> = {
  tags: ['en:peanuts', 'en:soybeans', 'en:lupin'],
  names: ['guisantes', 'peas', 'judias verdes', 'green beans', 'tofu', 'tempeh', 'edamame'],
};

/**
 * The food groups an allergy names (spec 033 review): "alergia a las legumbres", "carne", "cerdo". Unlike a
 * dislike, a group word anywhere in the phrase counts: over-excluding is the safe side.
 */
export function allergyGroups(allergy: string): DislikedGroup[] {
  const tokens = tokensOf(allergy);
  const says = (words: readonly string[]) =>
    words.some((term) => phraseStarts(tokens, tokensOf(term)).length > 0);
  return DISLIKED_GROUPS.filter(
    (g) => says(g.words) || (g.words.includes('carne') && says(MEAT_ALLERGY)),
  ).map((g) =>
    g.words.includes('legumbre')
      ? { ...PULSE_ALLERGY, diet: g.diet, names: [...g.names, ...PULSE_ALLERGY.names] }
      : { tags: g.tags, diet: g.diet, names: g.names },
  );
}

/** Curated tags of a food (allergens and traces, as Open Food Facts tags) kept to the EU 14. */
export function euAllergensOf(tags: readonly string[]): EuAllergen[] {
  return EU_ALLERGENS.filter((allergen) => tags.includes(allergen));
}

const FISH_ALLERGENS: readonly EuAllergen[] = ['en:fish', 'en:crustaceans', 'en:molluscs'];
const DAIRY_EGG_ALLERGENS: readonly EuAllergen[] = ['en:milk', 'en:eggs'];

/**
 * The animal origins a food name says (spec 025 D4), for the user's own recipes, which have no curated
 * origin: `meat`, `fish` (seafood too) and `dairy_egg` (honey too). "Vegetal" or "vegano" in the name
 * says none; "vegetariano" says no meat or fish.
 */
export function nameDietOrigins(name: string): DietOrigin[] {
  const tokens = tokensOf(name);
  if (tokens.some((t) => VEGAN_MARKERS.has(t))) return [];
  const vegetarian = tokens.some((t) => VEGETARIAN_MARKERS.has(t));
  const allergens = nameAllergens(name);
  const said = (terms: readonly string[][]) =>
    terms.some((words) => phraseStarts(tokens, words).length > 0);
  const origins: DietOrigin[] = [];
  if (!vegetarian && allergens.some((a) => FISH_ALLERGENS.includes(a))) origins.push('fish');
  if (!vegetarian && said(MEAT)) origins.push('meat');
  if (allergens.some((a) => DAIRY_EGG_ALLERGENS.includes(a)) || said(OTHER_ANIMAL)) {
    origins.push('dairy_egg');
  }
  return origins;
}

/** Whether names fit a diet by what they say (D4): the profile's `other` and `omnivore` fit all. */
export function namesFitDiet(names: readonly string[], diet: DietType): boolean {
  if (diet === 'omnivore' || diet === 'other') return true;
  const origins = new Set(names.flatMap(nameDietOrigins));
  if (origins.has('meat')) return false;
  if (diet === 'pescatarian') return true;
  if (origins.has('fish')) return false;
  return diet === 'vegetarian' || !origins.has('dairy_egg');
}
