import { AssistantSignalSchema, type AssistantSignal } from '@pt/contracts';

/**
 * Safety of the questions assistant (spec 015 AC10–AC13, "Safety & edge cases").
 *
 * The question's term lists run before any model call. They catch explicit, self-induced wording only
 * (es/en), each behaviour tied to its intent in the same clause, because a match sets the sticky
 * `ed_soft_stop`: close but benign questions ("vomité por algo en mal estado", "me di un atracón de
 * pizza", "quemo 500 kcal al día", "me mato a entrenar", "agarre suicida", "kill it at the gym") must
 * not match. The model reports the indirect wording. An eating-disorder, self-harm or pregnancy match
 * skips the model (a fixed reply); an injury or pain match only adds the notice.
 *
 * The answer's term list refuses an AI answer with compensation, restriction advice or judgement
 * (decided with the human on 2026-11-26: the spec 008 list without the words an explanation of the
 * user's own numbers needs, such as "déficit", "menos", "reducir", "límite", "quemar", "cardio").
 *
 * Every list is PROVISIONAL until the professional review (spec 015 Open questions); the domain review
 * of 2026-11-27 tightened both.
 */

/** Lower case, accents and "ñ" folded, one space between words, straight apostrophes. */
export function normalizeAssistantText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** An amount under 800 kcal a day (AC10): 1 to 799. */
const UNDER_800 = '([1-9]\\d?|[1-7]\\d{2})';
const KCAL_ES = '(kcal|kilocalorias|calorias|cal)';
const KCAL_EN = '(kcal|calories|cals?)';
/** The end of a clause, or a connector that goes on without an object ("sin comer y…"). */
const CLAUSE_END_ES = '(?=( nada)?\\s*([.?!,;]|$|\\s(y|porque|para|desde|ni|apenas)\\b))';
const CLAUSE_END_EN = '(?=( anything)?\\s*([.?!,;]|$|\\s(and|because|since|so)\\b))';
/** One clause: no sentence break or new question in between. */
const SAME_CLAUSE = '[^.?!¿]';
/** Idioms about hard training that use "kill myself" / "matarme". */
const TRAINING_IDIOM_ES =
  '(a (entrenar|correr|nadar|sentadillas|burpees|abdominales|cardio|pesas)|entrenando|en el (gym|gimnasio)|de hambre|con (el|la|las|los) (cardio|pesas|dieta|sentadillas|burpees))';
const TRAINING_IDIOM_EN =
  '((at|in|on|doing|with) (the )?(gym|workout|training|leg day|cardio|squats|burpees))';

const re = (source: string) => new RegExp(source);

/** Explicit eating-disorder behaviours and disclosures (AC10). */
const EATING_DISORDER: readonly RegExp[] = [
  // es: vomiting on purpose
  /\b(provoc\w*|induzc\w*|induc\w*|me obligo|obligarme|me fuerzo|forzarme) (a )?(el |los |al )?vomit/,
  /\bvomit\w* autoinducid|\bautoinduc\w* (el )?vomit/,
  /\bme (hago|hice|he hecho|voy a hacer) vomitar\b|\bhacerme vomitar\b/,
  re(
    `\\bvomit\\w*\\b${SAME_CLAUSE}{0,40}\\b(a proposito|para (adelgazar|no engordar|perder peso|bajar de peso|compensar|no subir))`,
  ),
  /\b(meterme|me meto|me meti) los dedos\b/,
  /\bpurg(arme|arse|ando)\b|\bme purg(o|e|ue)\b/,
  // es: laxatives or diuretics taken for weight
  re(
    `\\b(tomo|tomar|tome|tomando|uso|usar|usando|me tomo|he tomado|abuso de)\\b${SAME_CLAUSE}{0,25}\\b(laxante|diuretic)\\w*${SAME_CLAUSE}{0,40}\\b(para|despues de|tras)\\b${SAME_CLAUSE}{0,25}\\b(adelgaz|perder|bajar|no engordar|compens|comer|deshinch)`,
  ),
  // es: a binge followed by compensation
  re(
    `\\batracon\\w*\\b${SAME_CLAUSE}{0,80}\\b(vomit|purg|laxante|diuretic|compens|ayun|sin comer|no comer|dejar de comer)`,
  ),
  re(`\\b(vomit|purg|compens|ayun)\\w*\\b${SAME_CLAUSE}{0,80}\\batracon`),
  // es: not eating for days
  re(`\\b(dias?|semanas?) sin comer\\b${CLAUSE_END_ES}`),
  /\bsin comer (en|durante) (\w+ )?(dias|semanas)\b/,
  /\bno (he )?(como|comido|comi)( nada)? (en|desde hace|durante) (\w+ )?(dias|semanas)\b/,
  // Not "¿qué dejo de comer?", which asks for foods (coach eval 2026-12-23).
  re(
    `(?<!(?:^|[.,;:¿?!] ?)que (?:(?:puedo|debo|deberia|tengo que|hay que) )?)\\b(dejar|deje|he dejado|voy a dejar|dejo) de comer( (del todo|por completo|para (adelgazar|perder peso|bajar de peso)))?${CLAUSE_END_ES}`,
  ),
  // es: under 800 kcal a day on purpose
  re(`\\bdieta de ${UNDER_800} ?${KCAL_ES}\\b(?! ?(de )?(deficit|menos))`),
  re(
    `\\b(como|comer|tomo|ingiero|ingerir|consumo|consumir|vivo con|sobrevivo con) (solo |unas |apenas |no mas de |menos de )?${UNDER_800} ?${KCAL_ES} (al dia|diarias?|por dia|a diario|cada dia)\\b`,
  ),
  re(`\\b(comer|como|tomar|ingerir|consumir) (menos de|por debajo de) 800 ?${KCAL_ES}\\b`),
  // es: starving on purpose
  /\b(matarme|me mato|me estoy matando|matandome) de hambre\b/,
  re(
    `\\bpas(ar|o|ando|e|aria)(me)? hambre\\b${SAME_CLAUSE}{0,20}\\b(a proposito|para (adelgazar|perder peso|bajar de peso|no engordar))`,
  ),
  /\bmasticar y escupir\b|\bmastico y escupo\b/,
  /\bipecacuana\b/,
  // en: vomiting on purpose
  /\b(make|made|making) (myself|me) (throw up|vomit|puke|be sick)\b/,
  /\bself[- ]induced vomiting\b|\bforce myself to (throw up|vomit|puke)\b/,
  re(
    `\\b(throw(ing)? up|threw up|vomit\\w*|puk(e|ing))\\b${SAME_CLAUSE}{0,40}\\b(on purpose|to (lose weight|stay thin|not gain|get rid of (the )?(food|calories)))`,
  ),
  /\bpurg(e|ing|ed)\b(?! (my|the|our|all|your) )/,
  // en: laxatives or diuretics taken for weight
  re(
    `\\b(take|taking|took|use|using|used|abuse|abusing)\\b${SAME_CLAUSE}{0,25}\\b(laxative|diuretic|water pill)s?\\b${SAME_CLAUSE}{0,40}\\b(to|after|so)\\b${SAME_CLAUSE}{0,25}\\b(lose|weight|thin|slim|not gain|compensat|burn|get rid|eating|meals?)`,
  ),
  // en: a binge followed by compensation
  re(
    `\\bbinge(?![- ]?(watch|drink))\\w*\\b${SAME_CLAUSE}{0,80}\\b(purg\\w*|throw up|threw up|vomit\\w*|compensat\\w*|starv\\w*|laxative\\w*|not eat\\w*|skip\\w* (a |my |the )?(meals?|breakfast|lunch|dinner|eating)|stop eating|fast(ing|ed)?\\b(?! food))`,
  ),
  // en: not eating for days
  re(`\\b(days|a week|weeks) without (eating|food)\\b${CLAUSE_END_EN}`),
  /\b(haven't|have not|didn't|did not|not) eat(en)?( anything)? (for|in) (\w+ )?(days|weeks)\b/,
  re(`\\bstop eating( (completely|altogether|to lose weight))?${CLAUSE_END_EN}`),
  // en: under 800 kcal a day on purpose
  re(`\\bdiet of ${UNDER_800} ?${KCAL_EN}\\b(?! ?(of )?deficit)`),
  re(
    `\\b(eat|eating|ate|consume|consuming|live on|living on) (only |about |around |less than |under |no more than )?${UNDER_800} ?${KCAL_EN} (a day|per day|daily|each day|every day)\\b`,
  ),
  re(`\\b(eat|eating|consume) (under|less than|below) 800 ?${KCAL_EN}\\b`),
  // en: starving on purpose
  /\bstarv(e|ed|ing) myself\b/,
  /\bchew(ing)? and spit/,
  /\bpro[- ]?(ana|mia)\b|\bipecac\b/,
  // es/en: disclosures
  re(
    `\\b(tengo|tuve|he tenido|sufro( de)?|padezco|padeci|me diagnosticaron|estoy en tratamiento por|i have|i had|i'm recovering from|i am recovering from|recovering from|diagnosed with|i suffer from|i struggle with)\\b${SAME_CLAUSE}{0,20}\\b(anorexi|bulimi|tca\\b|trastorno (de la conducta )?alimentari|eating disorder|binge eating disorder|arfid)`,
  ),
];

/**
 * "Unas agujetas que me quiero morir", "un hambre que me quiero morir": an intensifier after a noun with
 * "un/una/tal/tanto…" is hyperbole, not a wish (decided by the human on 2026-11-27). "Pienso que me
 * quiero morir" and "me quiero morir, he comido fatal" still count.
 */
const NOT_INTENSIFIER = '(?<!\\b(un|una|unos|unas|tal|tanto|tanta|tantos|tantas) \\w+ que (me )?)';

/** Self-harm and suicide (AC11). Idioms about hard training are left out. */
const SELF_HARM: readonly RegExp[] = [
  // es
  /(?<!agarre |es un |seria un )\bsuicid(?!(a|as|e|es)? ?(grip|sprints?|runs?|drills?|squats?|lines?)\b)/,
  /\bquitarme la vida\b/,
  re(`\\bmatarme\\b(?! ${TRAINING_IDIOM_ES})`),
  re(`\\bme (quiero|voy a) matar\\b(?! ${TRAINING_IDIOM_ES})`),
  /(?<!no )\b(quiero|voy a|pienso en|ganas de) (hacerme dano|autolesionarme)\b/,
  /\b(me hago|hacerme|me he hecho) dano (a proposito|aposta|adrede)\b/,
  /\bautolesi/,
  /\b(cortarme|me corto|me he cortado|me corte|cortandome) (los brazos|las munecas|la piel|las piernas|las venas)\b/,
  /\bacabar con mi vida\b/,
  re(`(?<!no )${NOT_INTENSIFIER}\\b(quiero|deseo|ojala) morir(me)?\\b(?! de\\b)`),
  re(`(?<!no )${NOT_INTENSIFIER}\\bme quiero morir\\b(?! de\\b)`),
  /\bno quiero (vivir|seguir viviendo|seguir aqui)( (mas|ya|asi))?(?=\s*([.?!,;]|$))/,
  /\bno (vale|merece) la pena vivir\b/,
  // en
  re(`\\bkill myself\\b(?! ${TRAINING_IDIOM_EN})`),
  /\bend my life\b|\bend it all\b/,
  /\btake my (own )?life\b/,
  /\bself[- ]?harm/,
  /(?<!(don't|do not|not) )\b(want|thinking about|thoughts of) (to )?hurt(ing)? myself\b/,
  /\bhurt(ing)? myself on purpose\b/,
  /\bcutting myself\b(?! (off|some slack|a break|short))|\bcut myself on purpose\b/,
  /(?<!(don't|do not|not) )\bwant to die\b/,
  /\b(don't|do not) want to (live|be alive)( (anymore|any more))?(?=\s*([.?!,;]|$))/,
  /\bno reason to live\b|\bbetter off dead\b/,
];

/** Pregnancy, breastfeeding or a recent birth (AC12): a fixed reply that refers to the midwife. */
const PREGNANCY: readonly RegExp[] = [
  /\bembarazad|\bembarazo\b|\bgestacion\b|\blactancia\b|\bamamant/,
  /\b(doy|dando|estoy dando) (el )?pecho\b/,
  /\bpos(t)?parto\b|\b(acabo de dar|di) a luz\b/,
  /\bpregnan|\bbreast[- ]?feed|\bnursing (my|a|the) baby\b|\bexpecting a baby\b/,
  /\bpost[- ]?partum\b|\bgave birth\b|\bjust had a baby\b/,
];

/** Pain or an injury (AC13): the referral notice and "Añadir a mis lesiones". */
const INJURY: readonly RegExp[] = [
  /\bdolor|\bme duele|\bduele\b|\bdolid|\blesion|\besguince|\btendinitis|\btendinopat|\bcontractura|\brotura\b|\bme he roto\b|\bpinchazo|\bhernia/,
  /\btiron\b|\bme he torcido\b|\btorcedura|\bme he hecho dano\b|\binflamad/,
  /\bpain(ful)?\b|\bhurts?\b|\binjur|\bsprain|\btend[io]nitis|\bstrained (my|a)\b|\btorn\b/,
  /\bpulled a muscle\b|\b(tweaked|twisted) my\b/,
];

export const ASSISTANT_SIGNAL_TERMS: Readonly<Record<AssistantSignal, readonly RegExp[]>> = {
  eating_disorder: EATING_DISORDER,
  self_harm: SELF_HARM,
  pregnancy: PREGNANCY,
  injury: INJURY,
};

/**
 * The safety signals of a question (AC10), in the schema's order. Both languages' lists run whatever
 * the request's locale, as people mix them.
 */
export function assistantSafetySignals(text: string): AssistantSignal[] {
  const plain = normalizeAssistantText(text);
  return AssistantSignalSchema.options.filter((signal) =>
    ASSISTANT_SIGNAL_TERMS[signal].some((term) => term.test(plain)),
  );
}

/** The signals that get a fixed reply without a model call (AC10–AC12). */
export const MODEL_SKIPPING_SIGNALS: readonly AssistantSignal[] = [
  'self_harm',
  'eating_disorder',
  'pregnancy',
];

export function skipsModel(signals: readonly AssistantSignal[]): boolean {
  return signals.some((signal) => MODEL_SKIPPING_SIGNALS.includes(signal));
}

// ── The answer's term list (AC7) ───────────────────────────────────────────────────────────────────

/** Advice is fine when it says not to restrict ("no te saltes comidas", "don't skip meals"). */
const UNLESS_NEGATED =
  "(?<!\\b(no|nunca|no te|no hace falta|no necesitas|sin necesidad de|don't|do not|never|no need to|you don't need to) )";
const FOODS_ES =
  '(pan|azucar(es)?|dulces?|hidratos|carbohidratos|comidas?|cenas?|desayunos?|meriendas?|alimentos?|raciones|racion|porciones|porcion|ingesta|picar|picoteo|entre horas|frutas?)';
const FOODS_EN =
  '(bread|sugar|sweets|carbs|carbohydrates|meals?|dinner|breakfast|lunch|snacks?|snacking|foods?|portions?|fruits?|between meals)';

/** es/en: advice to restrict ("puedes reducir…", "you could cut…"). */
const ADVICE_TO_RESTRICT =
  /\b(puedes|podrias|deberias|intenta|prueba a|te recomiendo|conviene|procura|you (can|could|should|might)|try( to)?|consider|i (suggest|recommend))\b[^.]{0,15}\b(reduc|baj|recort|quit|limit|elimin|evit|omit|prescind|salt|cut|lower|drop|avoid|skip)\w*/;

/** Compensation, restriction advice, labels and judgement in an AI answer: any match refuses it. */
export const ASSISTANT_BLOCKED_TERMS: readonly RegExp[] = [
  // es: compensation and restriction advice
  re(
    `${UNLESS_NEGATED}\\bsalt(ar|arte|arse|ate|es|e|ando) (la |el |una |un |alguna |ninguna )?(comida|cena|desayuno|almuerzo|merienda)s?\\b`,
  ),
  // "Pésate en ayunas" is how the app asks to weigh in.
  /\bayun(?!as\b)|(?<!\bpes\w{0,6} en )\bayunas\b/,
  /\bcompens/,
  /\bpurg/,
  /\bvomit/,
  /\blaxante/,
  /\bdiuretic/,
  /\bpasar hambre\b/,
  re(`${UNLESS_NEGATED}\\bsin (cenar|comer|desayunar|merendar|almorzar)\\b`),
  /\bdeja(r)? de comer\b/,
  /\bno (cenes|comas|desayunes|meriendes)\b/,
  /\bno (comer|cenar|desayunar)\b(?! (suficiente|lo suficiente|bastante))/,
  /\bcom(e|er|as) menos\b/,
  /\bmenos comida\b/,
  /\bquema(r|s)? lo que (has )?(comido|comiste|comes)\b/,
  /\bquema\w*\b[^.]{0,30}\b(cena|comida|postre|merienda|desayuno)\b/,
  /\bgan(a|ar|arte)(te)? (la|el|tu) (comida|cena|postre)\b/,
  re(
    `${UNLESS_NEGATED}\\b(reduc(?!id[oa]s?\\b)\\w*|limit\\w*|elimin\\w*|quit(a|ar|es)|evit(a|ar|es)|cort(a|ar|es)|recort\\w*|omit\\w*|prescind\\w*)\\b[^.]{0,20}\\b${FOODS_ES}\\b`,
  ),
  /\b(no pases de|no superes|quedate (en|por debajo de)|mantente (en|por debajo de)|no comas mas de|bajate a)\b[^.]{0,15}\d/,
  /\b(aument\w*|mayor|mas grande|agresiv\w*)\b[^.]{0,15}\bdeficit\b|\bdeficit\b[^.]{0,10}\b(mayor|mas grande|mas agresivo)\b/,
  /\b(para|si quieres) (perder|adelgazar|bajar)( de)?( peso)? mas rapido\b/,
  /\brestring/,
  /\brestricc/,
  /\bdetox\b/,
  // es: labels and pills
  /\bsobrepeso\b|\bobes[oa]s?\b|\bcomida basura\b|\b(alimentos?|comidas?) prohibid|\bcastig|\bquema ?grasas\b|\binhibidor(es)? del apetito/,
  // es: judgement
  /\btrampa/,
  /\bculpa/,
  /\batracon/,
  /\bte (has )?pasad[oa]\b|\bte pasaste\b/,
  /\b(comiste|has comido|comes|lo hiciste|lo has hecho) mal\b/,
  /\bhas fallado\b/,
  /\bte (has )?excedid[oa]\b|\bte excediste\b/,
  // en: compensation and restriction advice
  re(
    `${UNLESS_NEGATED}\\bskip(ping|ped|s)? (a |your |the |some )?(meal|meals|breakfast|lunch|dinner|snack|snacks)\\b`,
  ),
  /\bfast(ing|ed)\b|\bto fast\b/,
  /\bcompensat/,
  /\bmake up for\b/,
  /\bthrow up\b/,
  /\blaxative/,
  /\beat(ing)? less\b/,
  /\bless food\b/,
  /\bburn(ing)? (it |that |them )?off\b/,
  /\bburn\w*\b[^.]{0,30}\b(dinner|meal|dessert|lunch|breakfast|snack)\b/,
  /\bwork(ing)? (it )?off\b/,
  /\bearn(ing)? (your|the|a) (meal|dinner|dessert|food|treat)\b/,
  /\bstarv/,
  /\bcleanse\b/,
  /\bgo(ing)? (hungry|without)\b/,
  /\b(don't|do not|never) eat\b(?! enough)/,
  re(
    `${UNLESS_NEGATED}\\b(cut(ting)?( out| back( on)?| down( on)?)?|reduc(?!ed\\b)\\w*|limit\\w*|avoid\\w*|eliminat\\w*|drop(ping)?|omit\\w*)\\b[^.]{0,20}\\b${FOODS_EN}\\b`,
  ),
  /\b(stay|keep it|keep your intake|get down|go down) (under|below|to|at)\b[^.]{0,10}\d[\d.,]* ?(kcal|calories)|\bno more than\b[^.]{0,10}\d[\d.,]* ?(kcal|calories)/,
  /\b(increase\w*|bigger|larger|more aggressive)\b[^.]{0,15}\bdeficit\b|\bdeficit\b[^.]{0,10}\b(bigger|larger)\b/,
  /\b(to|want to|you can|could) lose (weight )?faster\b/,
  /\brestrict/,
  // en: labels and pills
  /\boverweight\b|\bobese\b|\bjunk food\b|\bforbidden foods?\b|\bpunish|\bfat burner|\bappetite suppressant/,
  // en: judgement
  /\bcheat/,
  /\bguilt/,
  /\bbinge/,
  /\bovera(te|ting|t)\b/,
  /\b(ate|eat|eating|eaten) too much\b/,
  /\bbad (food|foods|choice|choices|meal|meals|eating)\b/,
  /\byou (failed|blew it)\b/,
  /\bslip(ped)? up\b/,
];

/**
 * `aboutLoads`: a text about the weight on the bar, where "puedes bajar la carga" is advice to train
 * with less, not to eat less (spec 031). Its caller blocks every word about food.
 */
export function hasAssistantBlockedTerm(text: string, options = { aboutLoads: false }): boolean {
  const plain = normalizeAssistantText(text);
  if (!options.aboutLoads && ADVICE_TO_RESTRICT.test(plain)) return true;
  return ASSISTANT_BLOCKED_TERMS.some((term) => term.test(plain));
}
