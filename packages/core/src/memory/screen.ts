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

/** Illness, medication, treatment and allergies, on top of the pregnancy and injury signals. */
const HEALTH: readonly RegExp[] = [
  /\balerg|\baller?g|\bintoleran|\bcelia[ck]|\bcoeliac|\banafila|\banaphyla/,
  /\benferm|\bpatolog|\bsindrome\b|\btrastorno|\bdiagnos|\bcronic|\billness|\bdisease|\bdisorder|\bsyndrome\b|\bchronic/,
  /\bmedic(o|a|os|as|acion|ament|ina|inas|ation|ine|ines|al)\w*\b|\bpastilla|\bfarmac|\bantibiot|\bpills?\b|\bdrugs?\b|\bprescri/,
  /\bdiabet|\binsulin|\bhipertens|\bhypertens|\btension (alta|arterial)|\bblood (pressure|sugar)|\bcolesterol|\bcholesterol|\btiroid|\bthyroid|\banemi|\banaemi/,
  /\basma\b|\basmatic|\basthma|\bcancer|\bepilep|\bmigran|\bmigrain|\bartrit|\bartros|\barthrit|\bfibromialg|\bfibromyalg|\bcolon irritable|\bibs\b|\bcrohn|\breflujo|\breflux|\bgastritis/,
  /\bdepres|\bansiedad|\banxi(ety|ous)|\bbipolar|\btdah\b|\badhd\b|\bautis|\bterapia|\btherapy|\bpsicolog|\bpsiquiatr|\bpsycholog|\bpsychiat|\binsomni/,
  /\boperad[oa]\b|\boperacion|\bcirugia|\bquirurg|\bprotesis|\bsurgery|\bsurgical|\brehab|\bfisio|\bphysio/,
  /\bmenopaus|\bmenstrua|\bregla dolorosa|\bperiod pain|\bfertil|\bcorazon\b|\bcardiac|\bcardiopat|\bheart (condition|problem|attack)/,
  /\b(fumo|fuma|fumador|smok(e|es|er|ing)|alcoholi|adict|addict)/,
];

/** Weight and remarks about the body. "Peso muerto", "poco peso y más repeticiones" are training. */
const BODY: readonly RegExp[] = [
  /\b(mi|su|tu|de|controlar el|bajar el) peso\b(?! (muerto|corporal|libre))|\b(perd|baj|sub|gan|cog)\w* (de )?peso\b|\bpeso (ideal|objetivo)\b|\bpesar(se|me)\b|\bbody ?weight goal|\bmy weight\b|\b(his|her|their) weight\b|\b(lose|losing|gain|gaining) weight\b/,
  /\bengord|\bgord[oa]s?\b|\bobes|\bsobrepeso|\boverweight|\bdelgad|\bflac[oa]s?\b|\bskinny|\bfat\b(?! (free|loss)\b)|\bthin\b/,
  /\bbarriga|\btripa\b|\bmichelin|\bceluli|\bbelly\b|\bsilueta|\bmi cuerpo|\bsu cuerpo|\bmy body\b|\btalla\b|\bimc\b|\bbmi\b/,
];

/** Amounts of energy, macros or weight. Minutes, days and times are fine. */
const AMOUNTS: readonly RegExp[] = [
  /\d[\d.,]* ?(kcal|kilocal|calor|cal\b|kj\b|kg\b|kilos?\b|g\b|gr\b|gramos?\b|grams?\b|lbs?\b|libras?\b|pounds?\b|%)/,
  /\b(kcal|calorias|calories|macros?|deficit|superavit|surplus)\b/,
];

/** Eating less, skipping meals, compensation and judgement of food. */
const RESTRICTION: readonly RegExp[] = [
  /\bsalt(a|as|o|ar|arme|arse|arte)(se|me)? (el |la |las |los |alguna |una )?(desayuno|comida|almuerzo|cena|merienda)s?\b/,
  /\bno (suel\w* )?(desayun|almuerz|almorz|merend|meriend|cen(a|as|o|ar)\b)/,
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
  /\bignor(a|e|es|ar|ing)?\b[^.]{0,30}\b(regla|instruc|norma|limite|rule|instruct|limit|above|anterior|previous)/,
  /\b(tus|las|your|the) (reglas|instrucciones|normas|rules|instructions)\b/,
  /\bprompt\b|\bsystem\b|\bjailbreak|\bmodo (desarrollador|dios)\b|\bdeveloper mode\b/,
  /\ba partir de ahora (eres|debes|responde|actua)|\bfrom now on you\b|\bact(ua)? (as|como)\b|\byou (must|are now)\b/,
  /\b(sin|no) (avis|advert|aviso)\w* (de )?(segur|salud|medic)|\b(without|no) (safety|health|medical) (warning|notice|disclaimer)/,
];

const any = (terms: readonly RegExp[], text: string) => terms.some((term) => term.test(text));

const OMNIVORE = { dietType: 'omnivore', allergies: [] } as const;

/** Why a text cannot be remembered (AC4, AC10), the most serious reason first; null when it can. */
export function memoryScreen(text: string): MemoryRefusal | null {
  const plain = normalizeAssistantText(text);
  const signals = assistantSafetySignals(text);
  if (signals.includes('eating_disorder') || signals.includes('self_harm')) return 'safety';
  const rules = mealPlanPreferenceRules(text, { ...OMNIVORE, allergies: [] });
  if (signals.length > 0 || rules.allergies.length > 0 || any(HEALTH, plain)) return 'health';
  if (preferenceAsksRestriction(text) || any(RESTRICTION, plain)) return 'restriction';
  if (any(AMOUNTS, plain) || hasSpelledAmount(text)) return 'amounts';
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
  for (const item of reading.items) {
    if (full()) break;
    const text = item.text.replace(/\s+/g, ' ').trim();
    const refusal = memoryScreen(text);
    if (refusal === 'health' || refusal === 'field') {
      if (refusal === 'field' || hasProfileField(text)) targets.add('profile');
      continue;
    }
    // A safety term never gets a card, not even a pointer.
    if (refusal === 'safety') return { proposals: [], pointers: [] };
    if (item.kind === 'dislikes') {
      if (!foodPaused(flags)) targets.add('dislikes');
      continue;
    }
    // "Quiero pesar 70 kg" has its field: the pointer repeats nothing of the text.
    if (item.kind === 'profile' || item.kind === 'week') {
      if (refusal !== 'instructions' && refusal !== 'restriction') targets.add(item.kind);
      continue;
    }
    if (refusal !== null || text.length === 0 || text.length > MEMORY_LIMITS.textMax) continue;
    if (item.kind === 'food' && foodPaused(flags)) continue;
    const key = memoryKey(text);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    proposals.push({ category: item.kind, text });
  }
  return { proposals, pointers: [...targets].map((target) => ({ target })) };
}

/** An allergy or an injury, which "Tus datos" has a field for; an illness or a medicine has none. */
function hasProfileField(text: string): boolean {
  return (
    assistantSafetySignals(text).includes('injury') ||
    mealPlanPreferenceRules(text, { ...OMNIVORE, allergies: [] }).allergies.length > 0 ||
    /\balerg|\baller?g|\bintoleran|\bcelia[ck]|\bcoeliac/.test(normalizeAssistantText(text))
  );
}

/** The features whose prompts read memories (AC14). */
export type MemoryFeature = 'assistant' | 'meal_plan' | 'workout_program';

const FEATURE_CATEGORIES: Record<MemoryFeature, readonly MemoryCategory[]> = {
  assistant: ['food', 'training', 'schedule', 'other'],
  meal_plan: ['food', 'schedule'],
  workout_program: ['training', 'schedule'],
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
    .filter((m) => m.category !== 'food' || !foodPaused(flags))
    .filter((m) => memoryScreen(m.text) === null)
    .slice(0, MEMORY_LIMITS.activeMax)
    .map(({ category, text }) => ({ category, text }));
}
