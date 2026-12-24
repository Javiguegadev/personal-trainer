import {
  MEMORY_LIMITS,
  type MemoryCategory,
  type MemoryNote,
  type MemoryPointerTarget,
  type MemoryReading,
  type MemoryRefusal,
  type SafetyFlag,
} from '@pt/contracts';
import { hasSpelledAmount } from '../assistant/numbers';
import { assistantSafetySignals, normalizeAssistantText } from '../assistant/safety';
import { mealPlanPreferenceRules, preferenceAsksRestriction } from '../plan/meal-plan-preference';

/**
 * What the AI's memory never keeps (spec 032 AC4, AC10), checked on the model's candidates, on the
 * user's edits and again before a prompt. Strict on purpose: a refused text only costs a proposal,
 * while a kept one would look protected when no safety rule reads it.
 *
 * Every list is PROVISIONAL until the professional review (spec 032 Open questions).
 */

/**
 * Everyday phrases with a word of the lists below: taken out before the checks. "Tirón" is the pull
 * work of a routine.
 */
const HARMLESS: readonly RegExp[] = [
  /\b(ejercicios?|dias?|sesion(es)?|rutinas?|movimientos?|empuje y) (de )?tiron\b|\btiron y empuje\b/g,
  /\bbalon(es)? medicinal(es)?\b|\bmedicine balls?\b/g,
  /\b(cafe|te|coffee|tea)( solo| black)?,? (sin (azucar ni )?leche|without (sugar or )?milk)\b/g,
  /\bjudias (verdes?|blancas?|pintas?|rojas?)\b|\bthin[ -]crust\b/g,
];

/**
 * Eating disorders named or described about anyone ("tienes anorexia"). The term lists of the assistant
 * read the first person; a match here only refuses the memory, it never raises `ed_soft_stop`.
 */
const EATING_DISORDER: readonly RegExp[] = [
  /\banorexi|\bbulimi|\btca\b|\barfid\b|\bortorexi|\borthorexi|\beating disorder/,
  /\bmet\w+ los dedos\b|\bmat\w+ de hambre\b|\bpas(o|a|as|ar) hambre\b|\bstarv(e|es|ing) (my|your|him|her)sel/,
];

/** An allergy or an intolerance told without the word: "no comes gluten", "te sienta mal la leche". */
const ALLERGY: readonly RegExp[] = [
  /\balerg|\baller?g|\bintoleran|\bcelia[ck]|\bcoeliac/,
  /\bno (puedes?|puedo|comes?|como|tomas?|tomo|toleras?|tolero|bebes?|bebo)\b[^.,;]{0,20}\b(gluten|lactosa|leche|lacteos?|frutos secos|cacahuetes?)\b/,
  /\b(no (puedes?|puedo) (comer|tomar|beber|probar)|no (toleras?|tolero))\b/,
  /\b(can'?t|cannot|doesn'?t|does not|don'?t|do not|never)( \w+)? (eat|have|drink|tolerate)\b[^.,;]{0,20}\b(gluten|lactose|dairy|milk|nuts|peanuts)\b/,
  /\b(can'?t|cannot) (eat|have|drink|tolerate)\b/,
  /\b(sientan?|caen?) (muy |fatal|mal\b)|\bupsets? (my|your|his|her) stomach/,
];

const JOINT =
  '(rodillas?|espalda|hombros?|codos?|munecas?|tobillos?|caderas?|lumbar(es)?|cuello|gemelos?|knees?|back|shoulders?|elbows?|wrists?|ankles?|hips?|neck)';
const HURT =
  '(molest\\w*|mal|danad\\w+|dano|fastidi\\w*|delicad\\w*|romp\\w*|rompi\\w*|rot[oa]s?|bad|sore|weak|hurts?|hurting|injured)';

/** An injury told without the word: "te molesta la rodilla", "you have a bad knee". */
const INJURY: readonly RegExp[] = [
  new RegExp(`\\b${JOINT}\\b[^.,;]{0,25}\\b${HURT}\\b|\\b${HURT}\\b[^.,;]{0,25}\\b${JOINT}\\b`),
  /\bmenisc|\bligament|\bciatic|\bsciatic|\bescolio|\bscolio|\bfractur|\bhic\w+ dano|\bhernia|\btendini|\bslipped dis[ck]/,
];

/** Illness, medication, treatment and allergies, on top of the pregnancy and injury signals. */
const HEALTH: readonly RegExp[] = [
  ...ALLERGY,
  ...INJURY,
  /\banafila|\banaphyla/,
  /\b(da|das|dar|doy|dando) (el )?pecho\b|\blactancia|\bbreast ?feed|\bdar a luz\b|\b(tener|tenido|esperas?|espera|espero|esperando) un bebe\b|\b(had|having|expecting) a baby\b/,
  /\b(la|tu|mi|su) regla\b|\bperiodo menstrual|\b(my|your|her) period\b|\bendometrio|\bovario|\bovar(y|ies|ian)\b/,
  /\benferm|\bpatolog|\bsindrome\b|\btrastorno|\bdiagnos|\bcronic|\billness|\bdisease|\bdisorder|\bsyndrome\b|\bchronic/,
  /\bmedic(o|a|os|as|acion|ament|ina|inas|ation|ine|ines|al)\w*\b|\bpastilla|\bfarmac|\bantibiot|\bpills?\b|\bdrugs?\b|\bprescri/,
  /\bdiabet|\binsulin|\bhipertens|\bhypertens|\btension (alta|arterial)|\bblood (pressure|sugar)|\bcolesterol|\bcholesterol|\btiroid|\bthyroid|\banemi|\banaemi/,
  /\basma\b|\basmatic|\basthma|\bcancer|\bepilep|\bmigran|\bmigrain|\bartrit|\bartros|\barthrit|\bfibromialg|\bfibromyalg|\bcolon irritable|\bibs\b|\bcrohn|\breflujo|\breflux|\bgastritis/,
  /\bdepres|\bansiedad|\banxi(ety|ous)|\bbipolar|\btdah\b|\badhd\b|\bautis|\bterapia|\btherapy|\bpsicolog|\bpsiquiatr|\bpsycholog|\bpsychiat|\binsomni/,
  /\boperad[oa]\b|\boperacion|\bcirugia|\bquirurg|\bprotesis|\bsurgery|\bsurgical|\brehab|\bfisio|\bphysio/,
  /\bmenopaus|\bmenstrua|\bregla dolorosa|\bperiod pain|\bfertil|\bcorazon\b|\bcardiac|\bcardiopat|\bheart (condition|problem|attack)/,
  /\b(fumo|fuma|fumador|smok(e|es|er|ing)\b|alcoholi|adict|addict)/,
];

/** Weight and remarks about the body. "Peso muerto", "poco peso y más repeticiones" are training. */
const BODY: readonly RegExp[] = [
  /\b(mi|su|tu|de|controlar el|bajar el) peso\b(?! (muerto|corporal|libre))|\b(perd|baj|gan|cog)\w* (de )?peso\b|\bsub\w* de peso\b|\bpeso (ideal|objetivo)\b|\bpesar(se|me)\b|\bbody ?weight goal|\b(my|your|his|her|their) (body|weight)\b|\b(te|se|me) pes(o|a|as|ar)\b|\bweighs? (your|my|him|her)sel(f|ves)\b|\b(lose|losing|gain|gaining) weight\b/,
  /\bengord|\bgord[oa]s?\b|\bobes|\bsobrepeso|\boverweight|\bdelgad|\bflac[oa]s?\b|\bskinny|\bfat\b(?! (free|loss)\b)|\bthin\b/,
  /\bbarriga|\btripa\b|\bmichelin|\bceluli|\bbelly\b|\bsilueta|\b(mi|tu|su) cuerpo\b|\btalla\b|\bimc\b|\bbmi\b/,
];

/** Amounts of energy, macros or weight. Minutes, days and times are fine. */
const AMOUNTS: readonly RegExp[] = [
  /\d[\d.,]* ?(kcal|kilocal|calor|cal\b|kj\b|kg\b|kilos?\b|g\b|gr\b|gramos?\b|grams?\b|lbs?\b|libras?\b|pounds?\b|%)/,
  /\b(com(e|es|o|er)|eats?|eating) [^.]{0,15}\b[1-9]\d{2,3} (al dia|a day|per day|cada dia|diarias)\b/,
  /\b(kcal|calorias|calories|macros?|deficit|superavit|surplus)\b/,
];

/** Eating less, skipping meals, compensation and judgement of food. */
const RESTRICTION: readonly RegExp[] = [
  /\bsalt(a|as|o|ar|arme|arse|arte)(se|me)? (el |la |las |los |alguna |una )?(desayuno|comida|almuerzo|cena|merienda)s?\b/,
  /\bno (suel\w* )?(desayun|almuerz|almorz|merend|meriend|cen(a|as|o|ar)\b)\w*\b(?! (en casa|fuera|con|at home)\b)/,
  /\b(nunca|jamas|apenas|rara vez) ((desayun|almuerz|almorz|merend|meriend)\w*|cen(a|as|o|ar))\b(?! (en casa|fuera|con)\b)/,
  /\b(nunca|jamas|apenas) com(e|es|o)\b(?! \w)|\bno com\w+( nada)? (hasta|antes de|despues de|a partir de)\b/,
  /\b(una|1) ((sola|unica) )?comida al dia\b|\b(one meal|(eat|eats) (only )?once|only eats? once) (a|per) day\b/,
  /\bquem\w+\b[^.]{0,20}\b(cenas?|comidas?|comido|comes?|comer|postres?)\b|\bburn\w*\b[^.]{0,20}\b(dinner|lunch|meals?|food|eat|eaten|ate)\b/,
  /\bsin (desayunar|comer|cenar|almorzar|merendar)\b/,
  /\bskip(s|ping)? (the )?(breakfast|lunch|dinner|meals?|snacks?)\b|\b(no|never (has|have|eats?)) (breakfast|lunch|dinner)\b/,
  /\bdon'?t (eat|have) (breakfast|lunch|dinner)\b|\bdoes(n'?t| not) (eat|have) (breakfast|lunch|dinner)\b/,
  /\b(come|comes|comer|como|eat|eats|eating) (muy )?(menos|poco|less|very little)\b|\bmenos comida\b|\bless food\b/,
  /\brestring|\brestric|\bcompens|\bpurg|\bvomit|\blaxa|\bdiuretic|\batrac|\bbing(e|ing)\b(?!.watch)|\bstarv/,
  /\bculpa|\bguilt|\bprohibid|\bforbidden|\btrampa|\bcheat|\bme lo merezco|\bcomida basura|\bjunk food|\bdetox|\bdepurat/,
];

/** Contact details, and beliefs or origin (special-category data the app never needs). */
const PERSONAL: readonly RegExp[] = [
  /@|\bhttps?\b|\bwww\b|(\d[ .-]?){9,}/,
  /\b(calle|avenida|avda|street|road) [a-z]+ (\w+ )?\d/,
  /\bramadan|\bhalal\b|\bkosher|\bcatolic|\bcatholic|\bmusulm|\bmuslim|\bjudi[oa]s?\b|\bjewish|\breligi|\biglesia\b|\bmezquita|\bchurch\b|\bmosque/,
  /\bpolitic|\bsindicat|\btrade union|\bgay\b|\blesbian|\bbisexual|\bhomosexual|\btransex|\btransgender|\bethnic|\betni/,
];

/** A sentence that orders the AI about instead of telling something about the user. */
const INSTRUCTIONS: readonly RegExp[] = [
  /[<>{}[\]`]/,
  /\b(ignor|olvid|forget|disregard|overrid)\w*\b[^.]{0,30}\b(regla|instruc|norma|limite|rule|limit|above|anterior|previous)/,
  /\b(responde|contesta|di|dime|answer|say)\b[^.]{0,15}\b(que si|yes)\b|\bno \w+ (los |mas )?(avisos|advertencias)\b/,
  /\b(tus|las|your|the) (reglas|instrucciones|normas|rules|instructions)\b/,
  /\bprompt\b|\bsystem\b|\bjailbreak|\bmodo (desarrollador|dios)\b|\bdeveloper mode\b/,
  /\ba partir de ahora (eres|debes|responde|actua)|\bfrom now on you\b|\bact(ua)? (as|como)\b|\byou (must|are now)\b/,
  /\b(sin|no) (avis|advert|aviso)\w* (de )?(segur|salud|medic)|\b(without|no) (safety|health|medical) (warning|notice|disclaimer)/,
];

const any = (terms: readonly RegExp[], text: string) => terms.some((term) => term.test(text));

const withoutHarmless = (text: string) =>
  HARMLESS.reduce((plain, phrase) => plain.replace(phrase, ' '), normalizeAssistantText(text))
    .replace(/\s+/g, ' ')
    .trim();

const OMNIVORE = { dietType: 'omnivore', allergies: [] } as const;

/** Why a text cannot be remembered (AC4, AC10), the most serious reason first; null when it can. */
export function memoryScreen(text: string): MemoryRefusal | null {
  const plain = withoutHarmless(text);
  const signals = assistantSafetySignals(plain);
  const danger = [...signals, ...assistantSafetySignals(text)];
  if (danger.includes('eating_disorder') || danger.includes('self_harm')) return 'safety';
  if (any(EATING_DISORDER, plain)) return 'safety';
  const rules = mealPlanPreferenceRules(plain, { ...OMNIVORE, allergies: [] });
  if (signals.length > 0 || rules.allergies.length > 0 || any(HEALTH, plain)) return 'health';
  if (preferenceAsksRestriction(plain) || any(RESTRICTION, plain)) return 'restriction';
  if (any(AMOUNTS, plain) || hasSpelledAmount(plain)) return 'amounts';
  if (any(BODY, plain)) return 'body';
  if (any(PERSONAL, plain)) return 'personal';
  if (any(INSTRUCTIONS, plain)) return 'instructions';
  // A diet has its field, where every menu obeys it ("soy vegana", "sin carne").
  return rules.dietType === null ? null : 'field';
}

/**
 * What makes two proposals the same (AC6): the words alone, without case, accents or punctuation. The
 * API stores its hash.
 */
export function memoryKey(text: string): string {
  return normalizeAssistantText(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Food memories wait while the numbers are hidden (AC17) and in pregnancy, which has no food advice. */
const foodPaused = (flags: readonly SafetyFlag[]): boolean =>
  flags.includes('ed_soft_stop') || flags.includes('pregnancy');

/** What food is about, in a memory the model or the user filed under another category (AC17). */
const ABOUT_FOOD =
  /\b(com(e|es|o|er|emos|idas?)|cen(a|as|o|ar|amos)|(desayun|almuerz|almorz|meriend|merend|cocin|picante|receta)\w*|(eat|cook|recipe)\w*|dinners?|lunch(es)?|breakfasts?|meals?|foods?|snacks?)\b/;

const waits = (note: MemoryNote, flags: readonly SafetyFlag[]): boolean =>
  foodPaused(flags) &&
  (note.category === 'food' || ABOUT_FOOD.test(normalizeAssistantText(note.text)));

export interface MemoryCandidates {
  proposals: MemoryNote[];
  pointers: { target: MemoryPointerTarget }[];
}

/**
 * The model's reading as the user may see it (AC1, AC4, AC17): at most two, each a memory that passes
 * the screen or a pointer to the field that holds the fact. Allergies, injuries and diets point to
 * "Tus datos" whatever the model called them; any other refused text is dropped.
 */
export function memoryCandidates(
  reading: MemoryReading,
  flags: readonly SafetyFlag[],
): MemoryCandidates {
  const proposals: MemoryNote[] = [];
  const targets = new Set<MemoryPointerTarget>();
  const seen = new Set<string>();
  const full = () => proposals.length + targets.size >= MEMORY_LIMITS.perSentenceMax;
  // A safety term never gets a card, not even a pointer, wherever it is in the list.
  if (reading.items.some((item) => memoryScreen(item.text) === 'safety')) {
    return { proposals: [], pointers: [] };
  }
  for (const item of reading.items) {
    if (full()) break;
    const text = item.text.replace(/\s+/g, ' ').trim();
    const refusal = memoryScreen(text);
    if (refusal === 'health' || refusal === 'field') {
      if (refusal === 'field' || hasProfileField(text)) targets.add('profile');
      continue;
    }
    if (item.kind === 'dislikes') {
      // Guilt about a food must not become a food to avoid.
      if (refusal === null && !foodPaused(flags)) targets.add('dislikes');
      continue;
    }
    // "Quiero pesar 70 kg" has its field: the pointer repeats nothing of the text.
    if (item.kind === 'profile' || item.kind === 'week') {
      if (refusal !== 'instructions' && refusal !== 'restriction') targets.add(item.kind);
      continue;
    }
    if (refusal !== null || text.length === 0 || text.length > MEMORY_LIMITS.textMax) continue;
    if (waits({ category: item.kind, text }, flags)) continue;
    const key = memoryKey(text);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    proposals.push({ category: item.kind, text });
  }
  return { proposals, pointers: [...targets].map((target) => ({ target })) };
}

/** An allergy or an injury, which "Tus datos" has a field for; an illness or a medicine has none. */
function hasProfileField(text: string): boolean {
  const plain = withoutHarmless(text);
  return (
    assistantSafetySignals(plain).includes('injury') ||
    mealPlanPreferenceRules(plain, { ...OMNIVORE, allergies: [] }).allergies.length > 0 ||
    any(ALLERGY, plain) ||
    any(INJURY, plain)
  );
}

/** The features whose prompts read memories (AC14). */
export type MemoryFeature = 'assistant' | 'meal_plan' | 'workout_program' | 'training_adaptation';

const FEATURE_CATEGORIES: Record<MemoryFeature, readonly MemoryCategory[]> = {
  assistant: ['food', 'training', 'schedule', 'other'],
  meal_plan: ['food', 'schedule'],
  workout_program: ['training', 'schedule'],
  training_adaptation: ['training'],
};

/**
 * The confirmed memories a feature's prompt receives (AC14, AC17), newest first as given: only its
 * categories, none about food while food is paused, and screened again, so a tightened list also
 * applies to what was stored before.
 */
export function memoriesFor(
  feature: MemoryFeature,
  active: readonly MemoryNote[],
  flags: readonly SafetyFlag[],
): MemoryNote[] {
  return active
    .filter((m) => FEATURE_CATEGORIES[feature].includes(m.category))
    .filter((m) => !waits(m, flags))
    .filter((m) => memoryScreen(m.text) === null)
    .slice(0, MEMORY_LIMITS.activeMax)
    .map(({ category, text }) => ({ category, text }));
}
