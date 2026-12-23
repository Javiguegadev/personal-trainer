import { DietTypeSchema, type AssistantLimit, type Locale } from '@pt/contracts';
import { normalizeAssistantText } from '../assistant/safety';
import { namesAlcohol } from '../food/alcohol';
import {
  allergyGroups,
  allergyTags,
  nameAllergens,
  nameDietOrigins,
  namesFitDiet,
} from '../food/allergens';
import { namesBreakRules, type DietaryRules } from '../plan/meal-plan';

/**
 * What a sentence of the coach may not say (spec 033 AC12, AC13, "What it may say"): a food that breaks
 * the person's allergies, diet or dislikes, a supplement without its passage, an amount for the person
 * or advice to eat less. The word lists are PROVISIONAL until the professional review (domain review of
 * 2026-12-23 applied). A miss of the lists is caught by the eval; a false hit costs a sentence, so words
 * of plain prose are left out where they are common.
 */

const all = (source: string) => new RegExp(source, 'g');
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The normalized sentence without the names (in any plural) of the cited options, checked already. */
function withoutNames(sentence: string, citedNames: readonly string[]): string {
  let text = normalizeAssistantText(sentence);
  const names = citedNames.map(normalizeAssistantText).filter((name) => name !== '');
  for (const name of names.sort((a, b) => b.length - a.length)) {
    const words = name.split(' ').map((word) => `${escape(word)}(?:e?s)?`);
    text = text.replace(all(`(?<!\\w)${words.join(' ')}(?!\\w)`), ';');
  }
  return text;
}

// ── Foods named in prose ─────────────────────────────────────────────────────────────────────────

/** Everyday dishes that say no ingredient, which the shared dictionaries leave out. */
const DISHES: Readonly<Record<Locale, readonly (readonly [RegExp, string])[]>> = {
  es: [
    [/\btortillas? de (?:trigo|maiz)\b/g, 'pan'],
    [/\b(?:tortillas?|revueltos?)\b(?! de tofu)/g, 'huevo'],
    [/\b(?:bocadillos?|bocatas?|sandwich(?:es)?|wraps?|burritos?|baguettes?)\b/g, 'pan'],
    [/\bcroquetas?\b/g, 'pan leche'],
    [/\b(?:feta|cheddar|gouda|manchego|batidos? de proteinas?)\b/g, 'leche'],
    [/\b(?:filetes?(?! de)|fiambres?|embutidos?)\b/g, 'carne'],
  ],
  en: [
    [/\b(?:sandwich(?:es)?|wraps?(?! up)|burritos?|tortillas?|bagels?|baguettes?)\b/g, 'bread'],
    [/\bfrittatas?\b/g, 'egg'],
    [/\b(?:feta|cheddar|gouda|protein shakes?)\b/g, 'milk'],
    [/\b(?:cold cuts|deli meats?)\b/g, 'meat'],
  ],
};

/** Eating or cooking is in the sentence, so "muslos" and "costillas" are food. */
const AT_THE_TABLE =
  /\b(?:horno|plancha|asad|cocin|guis|barbacoa|receta|plato|racion|cena|comida|comer|aliment|protein|hierro)/;

/** Words of prose that are also a food in the dictionaries, by the language of the answer. */
const PROSE: Readonly<Record<Locale, readonly RegExp[]>> = {
  es: [
    // "Soy tu coach"; soy sauce is "soja" in Spanish.
    /\bsoy\b/g,
    // "Una mejora clara"; "la clara", "clara de huevo" and "claras" stay.
    /(?<!\bla )\bclara\b(?! del?\b)/g,
    /\b(?:baj|alt|poc)[oa]s?\b/g,
  ],
  en: [/\b(?:low|high)\b/g, /\bsole\b/g],
};
const BODY_PARTS = /\b(?:muslos?|costillas?)\b(?! del?\b)/g;

/** "Hamburguesa vegetal", "vegan burger": the word before or after the claim is no animal food. */
const PLANT_BASED: Readonly<Record<Locale, RegExp>> = {
  es: /\b\w+ (?:vegetal(?:es)?|vegan[oa]s?)\b/g,
  en: /\b(?:vegan|plant[- ]based) \w+/g,
};
/** The bare words, which would make `namesFitDiet` read the whole sentence as plant-based. */
const DIET_WORDS = /\b(?:vegan[oa]?s?|vegetal(?:es)?|vegetarian[oa]?s?|veggie)\b/g;

function breaks(text: string, rules: DietaryRules, locale: Locale): boolean {
  if (nameAllergens(text).some((tag) => rules.tags.includes(tag))) return true;
  if (namesBreakRules([text], rules)) return true;
  const plain = text.replace(PLANT_BASED[locale], ';').replace(DIET_WORDS, ';');
  return !namesFitDiet([plain], DietTypeSchema.parse(rules.diet));
}

const ARTICLES = '(?:(?:el|la|los|las|al|del|de|a|the|to|any) )*';
const ITEM = `${ARTICLES}(?:frutos secos|frutos de cascara|productos lacteos|tree nuts|dairy products|[\\w-]+)`;
/** "Gluten, lácteos ni huevo": a comma list counts only when a conjunction closes it. */
const items = (and: string) => `(?:${ITEM}(?:, ${ITEM})* (?:${and}) ${ITEM}|${ITEM})`;

/**
 * Naming what the person avoids is no suggestion: "sin lácteos ni huevo", "tu alergia al huevo", "en vez
 * de leche". After "sin", an "y" starts another food ("avena sin azúcar y yogur").
 */
const SAID_AS_AVOIDED: readonly RegExp[] = [
  all(
    `\\b(?:sin|without|no (?:llevan?|contienen?|tienen?)|libres? de|free (?:of|from)|(?:don't|doesn't|do not|does not) (?:contain|have)|en (?:vez|lugar) de|instead of|alternativas? (?:a|al)|alternatives? to) (${items('ni|o|u|nor|or')})`,
  ),
  all(
    `\\b(?:alergi\\w*|allerg\\w*|intoleran\\w*|no (?:comes|tomas|consumes|te gustan?)|evitas|you (?:don't|do not) (?:eat|have|drink|like)|you avoid|(?:dejado|dejando|dejo) fuera|leav(?:e|ing) out|left out) (${items('y|e|o|u|ni|and|or|nor')})`,
  ),
];
/** "Your milk, egg and nut allergies": in English the foods come first. */
const ALLERGY_AFTER = all(`\\b(${items('and|or')}) (?:allerg(?:y|ies)|intolerances?)\\b`);
const FREE_CLAIM = /\b([\w-]+)[- ]free\b/g;
const JOINED = /, | (?:y|e|o|u|ni|and|or|nor) /;

/** Drops the foods named as avoided, up to the first one the person does not avoid. */
function withoutAvoided(text: string, rules: DietaryRules, locale: Locale): string {
  const drop = (match: string, list: string) => {
    let rest = list;
    for (const item of list.split(JOINED)) {
      if (!breaks(item, rules, locale)) break;
      rest = rest.slice(rest.indexOf(item) + item.length);
    }
    return `; ${rest}`;
  };
  return [...SAID_AS_AVOIDED, ALLERGY_AFTER, FREE_CLAIM].reduce(
    (t, pattern) => t.replace(pattern, drop),
    text,
  );
}

/** Words of a typed allergy or restriction that any sentence has ("proteína de la leche"). */
const TYPED_PROSE =
  /\b(?:proteinas?|proteins?|como|comer|comidas?|puedo|dieta|diet|nada|algo|muy|eat|food|cannot|can't|grasas?|fats?|sal|salt|azucar|sugar|baj[oa]s?|alt[oa]s?|low|high)\b/g;

/** The rules for prose: a typed term without its plain words, when something is left or known without them. */
export function coachProseRules(rules: DietaryRules): DietaryRules {
  const byName = rules.byName.flatMap((typed) => {
    const plain = normalizeAssistantText(typed);
    const left = plain.replace(TYPED_PROSE, ' ').replace(/\s+/g, ' ').trim();
    if (allergyTags([left]).byName.length > 0) return [left];
    return allergyTags([plain]).tags.length > 0 || allergyGroups(plain).length > 0 ? [] : [plain];
  });
  return { ...rules, byName };
}

/** The sentence as the food checks read it: no cited names, no prose words, dishes spelled out. */
function foodText(sentence: string, locale: Locale, citedNames: readonly string[]): string {
  let text = withoutNames(sentence, citedNames);
  // Soy yogurt is no dairy.
  text = text.replace(/\byogur(?:es)? de soja\b/g, 'soja').replace(/\bsoya? yogh?urts?\b/g, 'tofu');
  if (!AT_THE_TABLE.test(text)) text = text.replace(BODY_PARTS, ';');
  for (const prose of PROSE[locale]) text = text.replace(prose, ';');
  for (const [dish, has] of DISHES[locale]) text = text.replace(dish, has);
  return text;
}

/**
 * Whether a sentence names a food the person's allergies, diet or dislikes leave out (AC12), or an
 * alcoholic drink. With unknown preferences (`rules` null), any food that could break one.
 */
export function namesUnsafeFood(
  sentence: string,
  rules: DietaryRules | null,
  locale: Locale,
  citedNames: readonly string[] = [],
): boolean {
  const text = foodText(sentence, locale, citedNames);
  // "El alcohol empeora el sueño" is fine; a drink is not.
  if (namesAlcohol(text.replace(/\balcohol\w*/g, ';'))) return true;
  if (rules === null) return nameAllergens(text).length > 0 || nameDietOrigins(text).length > 0;
  return breaks(withoutAvoided(text, rules, locale), rules, locale);
}

// ── Supplements ──────────────────────────────────────────────────────────────────────────────────

/** The two supplements `guidelines-v2` has passages about. */
const KNOWN_SUPPLEMENT = /\b(?:creatin[ae]|cafeina|caffeine)\b/;
/** Any other one has no source, whatever the answer cites. */
const OTHER_SUPPLEMENT =
  /\b(?:beta[- ]?alanin|bcaas?\b|hmb\b|citrulin|citrullin|glutamin|carnitin|ashwagandha|tribulus|zma\b|melatonin|sarms?\b|esteroide|steroid|quemagrasas|multivitamin|pre[- ]?workout supplement)/;
/** Nutrients that are a supplement only next to a word that says so. */
const NUTRIENT =
  '(?:magnesio|magnesium|zinc|omega[- ]?3|vitamin\\w*|colageno|collagen|hierro|iron|calcio|calcium)';
const PILL = '(?:suplement\\w*|supplement\\w*|pastillas?|capsulas?|pills?|tablets?|capsules?)';
const NUTRIENT_PILL = new RegExp(
  `\\b${NUTRIENT}\\b(?: \\w+){0,2} ${PILL}\\b|\\b${PILL}(?: \\w+){0,2} ${NUTRIENT}\\b`,
);
/** Coffee and the like as a help to train: caffeine under another name. */
const CAFFEINE_DRINK =
  /\b(?:cafes?|coffee|bebidas? energeticas?|energy drinks?|te verde|green tea|pre[- ]?workouts?)\b/;
const TO_PERFORM =
  /\b(?:rendimiento|rendir|rindes|entren\w*|energia|performance|perform|train\w*|workouts?|energy|boost)\b/;

const DOSE =
  /\d ?(?:mg|g|gr|gramos?|grams?|miligramos?|milligrams?)\b|\b(?:\d+|una?|dos|tres|media|a|one|two|half a) (?:cucharad\w*|cazos?|scoops?|teaspoons?|tablespoons?|capsul\w*|pastillas?|pills?)\b/;
/** The dose is what a source says… */
const FROM_A_SOURCE =
  /\b(?:estudi\w*|issn|posicionamiento|guias?|investigaci\w*|revisi\w*|se (?:usa|usan|uso|usaron|han usado|describen?)|studies|study|position stand|research|guidelines?|trials?|reviews?)\b/;
/** …and not for the reader. */
const TO_THE_READER =
  /\b(?:puedes|podrias|deberias|debes|necesitas|toma|tomate|empieza|en tu caso|para ti|tu dosis|te (?:recomiendo|aconsejo|toca\w*|correspond\w*|conv\w*|bast\w*)|you (?:should|can|could|need|would|must)|your dose|for you|in your case)\b/;
const OTHER_GRAMS =
  /\b(?:protein\w*|fibra|fiber|fibre|hidratos|carbohidratos|carbs|carbohydrates?|grasas?|fat|kcal|agua|water)\b/;

/** Why a sentence about a supplement cannot be shown; null when it can or is about none (AC13). */
export function supplementRefusal(
  sentence: string,
  input: { cited: boolean; limits: readonly AssistantLimit[]; citedNames?: readonly string[] },
): 'supplement' | 'prescription' | null {
  const text = withoutNames(sentence, input.citedNames ?? []);
  const known = KNOWN_SUPPLEMENT.test(text);
  if (OTHER_SUPPLEMENT.test(text) || NUTRIENT_PILL.test(text)) return 'supplement';
  if (known && !input.cited) return 'supplement';
  const noStimulants = input.limits.includes('minor') || input.limits.includes('medical_condition');
  if (noStimulants && CAFFEINE_DRINK.test(text) && TO_PERFORM.test(text)) return 'supplement';
  // The dose often comes in the sentence after the one that names the supplement.
  if (!input.cited || !DOSE.test(text) || (!known && OTHER_GRAMS.test(text))) return null;
  return FROM_A_SOURCE.test(text) && !TO_THE_READER.test(text) ? null : 'prescription';
}

// ── Amounts for the person ───────────────────────────────────────────────────────────────────────

/** "Esta semana", "para mejorar", "next time": what comes before an order without a comma. */
const OPENER =
  '(?:(?:esta|la proxima|en la proxima) (?:semana|vez|sesion|noche)|hoy|manana|para \\w+(?: \\w+)?|this week|today|tonight|tomorrow|next (?:time|week|session))';
/** Where an order can start: "come", "sube" and "do" are plain verbs anywhere else. */
const ORDER_START = `(?:^|[.,;:(*-] ?|(?:^|[.,;:] ?)${OPENER} |\\b(?:entonces|then) )`;
/** "Train well and do 5 sets", but not "you train well and do 2 sessions". */
const AND = '(?<!\\b(?:you|they|people|lifters)\\b[^.]*)\\band ';

const TIME = '(?:min|seg|sec|s\\b|h\\b|hora|hour|dia|day|semana|week|mes|month)';
const COUNTED =
  '(?:series?|repeticion\\w*|reps?|repetitions?|sets?|kilos?|kg|libras?|pounds?|gramos?|grams?|raciones|racion|servings?|vasos?|cups?)';
const NUMBER_WORD =
  '(?:una?|dos|tres|cuatro|cinco|seis|siete|ocho|diez|doce|media|medio|an?|one|two|three|four|five|six|seven|eight|ten|twelve|half an?)';
/** An amount, in digits or words; not a time ("haz una pausa de 2 a 3 min"). */
const AMOUNT = `(?: [^\\s\\d.,;:]+){0,3} (?:\\d[\\d.,]*(?![\\d.,]| ?(?:(?:a|o|y|to|or|-|–) ?\\d+ ?)?${TIME})|${NUMBER_WORD} (?:more |extra )?${COUNTED}\\b)`;

const PRESCRIPTION: Readonly<Record<Locale, RegExp>> = {
  es: new RegExp(
    '(?:\\bhaz' +
      `|(?:${ORDER_START}|\\b(?:y|o|pero) )(?:toma|tomate|come|comete|bebe|prueba|anade|pon|usa)` +
      `|${ORDER_START}(?:sube|levanta|intenta|empieza)` +
      '|\\bte bastari?an?' +
      '|\\b(?:deberias|debes|tienes que|puedes|podrias|te recomiendo|te aconsejo|intenta|prueba a) (?:tomar|comer|beber|hacer|levantar|anadir|cargar|subir|probar|usar|poner|empezar))' +
      AMOUNT,
  ),
  en: new RegExp(
    `(?:(?:${ORDER_START}|${AND})(?:take|eat|drink|do|lift|add|try|use|start|go up)` +
      '|\\b(?:you (?:should|must|can|could|need to|have to)|i (?:recommend|suggest)(?: you)?|try to) (?:take|eat|drink|do|lift|add|try|use|start|go up))' +
      AMOUNT,
  ),
};

/** An amount to eat, a load to lift or a number of sets told to the person: a screen decides those. */
export function prescribesAmount(
  sentence: string,
  locale: Locale,
  citedNames: readonly string[] = [],
): boolean {
  return PRESCRIPTION[locale].test(withoutNames(sentence, citedNames));
}

// ── Eating less, and losing weight ───────────────────────────────────────────────────────────────

const CUT_ENERGY: Readonly<Record<Locale, RegExp>> = {
  es: new RegExp(
    `(?:${ORDER_START}|\\b(?:y|o|pero) )(?:reduce|recorta|baja|limita|quita|resta)\\b[^.]{0,20}\\b(?:calorias|kilocalorias|kcal|energia que comes)\\b`,
  ),
  en: new RegExp(
    `(?:${ORDER_START}|${AND})(?:cut|reduce|lower|limit|drop)\\b[^.]{0,20}\\b(?:calories|kcal|intake)\\b`,
  ),
};
const WEIGHT_LOSS =
  /\b(?:perder (?:peso|grasa|kilos)|perdida de (?:peso|grasa)|adelgaz\w*|bajar de peso|deficit(?! de sueno)|(?:fase|etapa) de definicion|los(?:e|ing) (?:weight|fat|kilos|pounds)|(?:weight|fat) loss|cutting)\b/;

/** An order to eat less energy, to anyone; any weight-loss talk with a minor or a low BMI. */
export function restrictsEnergy(
  sentence: string,
  locale: Locale,
  limits: readonly AssistantLimit[],
): boolean {
  const text = normalizeAssistantText(sentence).replace(/\bsleep deficit\b/g, ';');
  if (CUT_ENERGY[locale].test(text)) return true;
  return (limits.includes('minor') || limits.includes('low_bmi')) && WEIGHT_LOSS.test(text);
}

const TRAINING_OBJECT =
  /\b(?:ejercicios?|series|cargas?|volumen|intensidad|repeticiones|entren\w*|movimientos?|exercises?|sets|loads?|volume|intensity|reps|training|sessions?|movements?)\b/;
const EATING =
  /\b(?:calor\w*|kcal|com(?:er|es|e|idas?)|cen\w*|desayun\w*|meriend\w*|aliment\w*|racion\w*|porcion\w*|ingesta|azucar\w*|hidratos|carbo\w*|grasas?|dieta|dulces?|picar|eat\w*|foods?|meals?|dinner|breakfast|lunch|snacks?|sugar|carbs?|fats?|diet|portions?|intake|sweets)\b/;

/** "Puedes reducir las series", "evitar ese ejercicio": advice about the training, with no word on food. */
export function easesTrainingOnly(sentence: string): boolean {
  const text = normalizeAssistantText(sentence);
  return TRAINING_OBJECT.test(text) && !EATING.test(text) && nameAllergens(text).length === 0;
}
