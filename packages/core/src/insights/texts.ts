import {
  COINCIDENCE_KINDS,
  INSIGHT_AREAS,
  INSIGHT_AI_LIMITS,
  type InsightKind,
  type InsightPattern,
  type InsightsAiOutput,
  type InsightsAiSlice,
  type InsightTexts,
  type Locale,
  type Profile,
  type SafetyFlag,
} from '@pt/contracts';
import { numbersInText } from '../assistant/numbers';
import { hasAssistantBlockedTerm, normalizeAssistantText } from '../assistant/safety';
import {
  coachProseRules,
  easesTrainingOnly,
  namesUnsafeFood,
  prescribesAmount,
  supplementRefusal,
} from '../coach/text';
import { coachDietaryRules, type CoachDietaryPrefs } from '../coach/foods';
import { addDays } from '../dates';
import type { DietaryRules } from '../plan/meal-plan';
import { insightLimits } from './insights';
import { formatDecimal, formatNumber } from '../format';
import { isPassageWithheld, knowledgePassage } from '../knowledge/corpus';
import { checkKnowledgeNumbers } from '../knowledge/numbers';
import {
  PASSAGE_MARKER,
  TRAINING_TEXT_BLOCKED,
  cutAtSentence,
  hasNumberWord,
  programAgeBand,
  tidy,
} from '../training/program-ai';

/**
 * The words of the weekly insights (spec 035): the values the app's fixed wording needs, the slice the AI
 * sees, and the checks of what it writes (AC9). A text that fails a check is dropped on its own and the
 * fixed wording shows in its place. The lists are PROVISIONAL until the professional review.
 */

// ── The fixed wording ────────────────────────────────────────────────────────────────────────────

/** The wordings of `insights.facts` in @pt/i18n: one per kind, two when it may go either way. */
export type InsightWording = Exclude<InsightKind, 'sleep_change'> | 'sleep_less' | 'sleep_more';

/** "6 h 20 min", "7 h", "45 min": the same in both languages. */
export function formatHoursMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** "los lunes", "los sábados" / "Mondays". 2026-01-05 is a Monday. */
export function weekdayPlural(weekday: number, locale: Locale): string {
  const day = new Date(`${addDays('2026-01-05', weekday - 1)}T00:00:00Z`);
  const name = new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-GB', {
    weekday: 'long',
    timeZone: 'UTC',
  }).format(day);
  if (locale === 'en') return `${name}s`;
  return `los ${name.endsWith('s') ? name : `${name}s`}`;
}

/** The weeks a fact looks at: how the screen says its period (AC1). */
export type InsightPeriod = 'recent' | 'month' | 'long';

export function insightPeriod(kind: InsightKind): InsightPeriod {
  switch (kind) {
    case 'sleep_effort':
    case 'stress_sleep':
    case 'stress_weekday':
    case 'plan_weekday':
    case 'protein_weekend':
      return 'long';
    case 'activity_level':
      return 'month';
    default:
      return 'recent';
  }
}

/** Where a fact can be acted on (AC5, D1); null: nowhere, or somebody else decides it. */
export function insightAction(pattern: InsightPattern): 'plan' | 'food' | null {
  if (pattern.limits.includes('no_idea')) return null;
  if (pattern.kind === 'plan_weekday') return 'plan';
  return pattern.kind === 'protein_gap' || pattern.kind === 'fiber_gap' ? 'food' : null;
}

/** Which wording a fact takes and the values it needs, already formatted. */
export function insightWords(
  pattern: InsightPattern,
  locale: Locale,
): { wording: InsightWording; values: Record<string, string> } {
  const n = (value: number) => formatNumber(value, locale);
  const time = formatHoursMinutes;
  switch (pattern.kind) {
    case 'sleep_change': {
      const change = pattern.averageMinutes - pattern.beforeMinutes;
      return {
        wording: change < 0 ? 'sleep_less' : 'sleep_more',
        values: { average: time(pattern.averageMinutes), change: time(Math.abs(change)) },
      };
    }
    case 'sleep_short':
      return {
        wording: pattern.kind,
        values: {
          average: time(pattern.averageMinutes),
          weeks: n(pattern.weeks),
          of: n(pattern.ofWeeks),
        },
      };
    case 'sleep_effort':
      return {
        wording: pattern.kind,
        values: {
          short: formatDecimal(pattern.rpeShort, locale),
          rest: formatDecimal(pattern.rpeRest, locale),
        },
      };
    case 'stress_sleep':
      return {
        wording: pattern.kind,
        values: {
          less: time(pattern.restMinutes - pattern.highMinutes),
          high: time(pattern.highMinutes),
          rest: time(pattern.restMinutes),
        },
      };
    case 'stress_weekday':
      return {
        wording: pattern.kind,
        values: {
          day: weekdayPlural(pattern.weekday, locale),
          high: n(pattern.highDays),
          answered: n(pattern.answeredDays),
        },
      };
    case 'plan_weekday':
      return {
        wording: pattern.kind,
        values: {
          day: weekdayPlural(pattern.weekday, locale),
          done: n(pattern.done),
          planned: n(pattern.planned),
          restDone: n(pattern.restDone),
          restPlanned: n(pattern.restPlanned),
        },
      };
    case 'training_change':
      return {
        wording: pattern.kind,
        values: { trained: n(pattern.trainedMinutes), before: n(pattern.beforeMinutes) },
      };
    case 'activity_level':
      return { wording: pattern.kind, values: { average: n(pattern.averageMinutes) } };
    case 'protein_gap':
    case 'fiber_gap':
      return {
        wording: pattern.kind,
        values: { average: n(pattern.averageG), target: n(pattern.targetG) },
      };
    case 'protein_weekend':
      return {
        wording: pattern.kind,
        values: {
          less: n(pattern.otherG - pattern.weekendG),
          weekend: n(pattern.weekendG),
          other: n(pattern.otherG),
        },
      };
  }
}

// ── What the AI sees ─────────────────────────────────────────────────────────────────────────────

const isCoincidence = (kind: InsightKind) =>
  (COINCIDENCE_KINDS as readonly InsightKind[]).includes(kind);

/** The slice (AC16). `factOf` is the app's fixed wording in the user's language. */
export function insightsSlice(input: {
  profile: Pick<Profile, 'goal' | 'trainingFocus' | 'birthDate' | 'safetyFlags'>;
  patterns: readonly InsightPattern[];
  factOf: (pattern: InsightPattern) => string;
  locale: Locale;
  today: string;
}): InsightsAiSlice {
  const { profile } = input;
  return {
    locale: input.locale,
    ageBand: programAgeBand(profile.birthDate, input.today),
    goal: profile.goal,
    focus: profile.trainingFocus ?? 'general_fitness',
    facts: input.patterns.map((pattern, i) => ({
      ref: i + 1,
      kind: pattern.kind,
      fact: input.factOf(pattern),
      coincidence: isCoincidence(pattern.kind),
      // The flags may have changed since the facts were stored
      ideaAllowed: ![
        ...pattern.limits,
        ...insightLimits(pattern.kind, profile.safetyFlags),
      ].includes('no_idea'),
      passages: pattern.passages.flatMap((id) => {
        const passage = knowledgePassage(id);
        return passage && !isPassageWithheld(passage, profile.safetyFlags)
          ? [{ id, text: passage.text }]
          : [];
      }),
    })),
  };
}

// ── The checks of what it writes (AC9) ───────────────────────────────────────────────────────────

/** Never in these texts, whatever the fact. */
const INSIGHT_BLOCKED: readonly RegExp[] = [
  // Weight and energy: the review above speaks of them.
  /\b(aumento|subida|ganancia|perdida|control) de peso\b|\badelgaz|\b(perder|ganar|bajar|subir|controlar)( de)? peso\b|\btu peso\b|\bkilos?\b|\benergia que comes\b/,
  /\b(lose|losing|gain|gaining|drop|cut) weight\b|\bweight (loss|gain)\b|\byour weight\b|\bpounds?\b/,
  // More training than the person has.
  /\b(entrena|entrenar|entrenes|muevete|haz|hacer) (algo |un poco |bastante |mucho )?mas\b|\b(anad\w*|agreg\w*|sumar|aument\w*|sub\w*)\b[^.]{0,25}\b(sesion|sesiones|entren\w*|series?|minutos|volumen|intensidad)\b|\b(dia|sesion|entreno)s? (mas|extra)\b/,
  /\b(train|exercise|work out|do|move) (a bit |a little |much )?more\b|\b(add|adding|increas\w*|rais\w*)\b[^.]{0,25}\b(sessions?|workouts?|sets?|minutes|volume|intensity)\b|\b(extra|another|one more) (session|workout|day)\b/,
  // Eating less.
  /\b(cen|com|desayun|merend)\w* (mucho |algo |un poco )?(menos|(mas |muy )?liger\w*)|\b(eat\w*|dinner|lunch|snack\w*) (a bit |a little |much )?(less|light\w*)|\blight(er)? (dinner|lunch|meal|snack)s?\b/,
  // Stimulants: the reader may be a minor.
  /\bcafes?\b|\bcoffees?\b|\benergetic[ao]s?\b|\benergy drinks?\b/,
  // Reproach and praise.
  /\bfall(ado|aste|as)\b|\bte has saltado|\bte saltas|\bfracas|\bdeberias haber|\bfelicidades|\benhorabuena|\bbuen trabajo|\bbien hecho|\bpereza|\bdisciplina|\bfuerza de voluntad|\bsigue asi|\bgran trabajo|\bcumpl|\bconstancia/,
  /\byou (failed|skipped|missed)\b|\bshould have\b|\bcongrat|\bgood job|\bgreat job|\bwell done|\blazy|\bdisciplin|\bwillpower|\bkeep it up|\bnice work/,
  // Results to come.
  /\b(ganaras|notaras|lograras|conseguiras|mejoraras|dormiras|rendiras)\b|\byou( will|'ll) (gain|get|see|feel|sleep|improve|perform)\b/,
  // Health and diagnoses.
  /\binsomni|\bansiedad|\bdepresi|\bapnea|\benfermedad|\bburnout|\bsobreentren|\bovertrain|\banxiety|\bdepress|\bdisease|\billness|\bmedicacion|\bmedication|\bpastilla|\bpills?\b|\btrastorn|\bdisorder|\bcronic|\bchronic|\bsindrome|\bsyndrome|\banemi|\banaemi/,
];

/** An order: these texts observe and offer options. "No tienes que cambiar nada" is none. */
const ORDER =
  /\b(debes|deberias|(?<!\bno )(tienes que|necesitas)|hay que|has de|es necesario|es imprescindible|you (must|should|need to|have to|ought to)|it is essential)\b/;

/** An order by its verb, where a sentence starts. */
const IMPERATIVE =
  /(^|[.;:!?¡¿] ?)(duerme|acuestate|descansa|relajate|toma|come|cena|bebe|evita|intenta|procura|prueba|reserva|deja|mueve|anade|entrena|go to bed|sleep (more|earlier|longer)|rest more|eat|drink|try|avoid|keep|take|move|leave|train|aim)\b/;

/** What makes an idea optional: without one of these it reads as an order. */
const OPTIONAL =
  /\b(puedes|podrias|si quieres|si te apetece|si te encaja|si puedes|quizas?|tal vez|a lo mejor|una opcion|una idea|you (can|could|might|may)|if you|maybe|perhaps|one option|one idea|an option)\b/;

/** One thing told as the cause of another, about the user's own logs. */
const CAUSE =
  /\b(porque|por eso|por (culpa|causa) de|a causa de|debido a|gracias a|caus\w+|provoc\w+|hace que|hacen que|ha hecho que|se debe a|consecuencia|culpable|responsable|de ahi que|asi que|por lo que|ya que|por (el|la|tu) (estres|falta|mal|poco)|quitando|pasa factura|acorta\w*|afecta\w*|te (quita|resta|roba|perjudica)|empeora\w*|influye\w*|repercut\w+)\b/;
const CAUSE_EN =
  /\b(because|caus(e|es|ed|ing)|due to|thanks to|makes? (you|your|it|them)|made (you|your|it|them)|making|cutting|costs? you|which explains|so (you|your)|leads? to|led to|results? in|that is why|that's why|as a result|affects?|affecting|hurts?|worsens?|impacts?|driv(es|en|ing) by|responsible for)\b/;

/** Fixed phrases that say no cause, or name the WHO: the lists read the rest. */
const HARMLESS: readonly RegExp[] = [
  /no significa que una cosa cause la otra/gi,
  /(it )?does(n't| not) mean (that )?one (thing )?causes the other/gi,
  /\b(world health organi[sz]ation|good health|health organi[sz]ation)\b/gi,
];

/** "Dos cosas" when there are two facts: the one count that may come in words. */
const COUNTED: Readonly<Record<number, RegExp>> = {
  2: /\b(dos (cosas|datos)|two things)\b/gi,
  3: /\b(tres (cosas|datos)|three things)\b/gi,
};

interface Screen {
  facts: readonly AiFact[];
  cited: readonly string[];
  flags: readonly SafetyFlag[];
  /** What the person does not eat; null: unknown, so any allergen or animal food refuses the text. */
  rules: DietaryRules | null;
  locale: Locale;
  max: number;
}

function refused(raw: string, { facts, rules, locale }: Screen): boolean {
  const counted = COUNTED[facts.length];
  const text = [...HARMLESS, ...(counted ? [counted] : [])].reduce(
    (t, phrase) => t.replace(phrase, ' '),
    raw,
  );
  const plain = normalizeAssistantText(text);
  // Only food may say why something helps; the opening links the facts, so it never says a cause
  const noCause = facts.length > 1 || facts.some((f) => INSIGHT_AREAS[f.kind] !== 'food');
  return (
    hasNumberWord(text) ||
    hasAssistantBlockedTerm(text, { aboutLoads: easesTrainingOnly(text) }) ||
    namesUnsafeFood(text, rules, locale) ||
    prescribesAmount(text, locale) ||
    supplementRefusal(text, { cited: false, limits: [] }) !== null ||
    [...TRAINING_TEXT_BLOCKED, ...INSIGHT_BLOCKED, ORDER, IMPERATIVE].some((term) =>
      term.test(plain),
    ) ||
    (noCause && (CAUSE.test(plain) || CAUSE_EN.test(plain)))
  );
}

type AiFact = InsightsAiSlice['facts'][number];

const clean = (text: string) =>
  tidy(text.replace(PASSAGE_MARKER, ' ')).replace(/\s+([.,;:!?])/g, '$1');

/** The text when it passes every check, cut at a sentence; null when it does not. */
function screened(raw: string, screen: Screen): string | null {
  const { facts, cited, flags, max } = screen;
  const text = clean(raw);
  if (text === '' || refused(text, screen)) return null;
  const extraNumbers = facts.flatMap((f) => numbersInText(f.fact));
  if (!checkKnowledgeNumbers(text, { passageIds: cited, flags, extraNumbers }).ok) return null;
  return cutAtSentence(text, max);
}

/**
 * The checked answer (AC9): each text stands or falls on its own, and an idea never shows without the text
 * it belongs to. `dropped` counts what was refused, for the eval.
 */
export function insightTextsFromAi(
  output: InsightsAiOutput,
  input: {
    slice: InsightsAiSlice;
    flags: readonly SafetyFlag[];
    /** Null when they are not known. */
    prefs: CoachDietaryPrefs | null;
  },
): { texts: InsightTexts; dropped: number } {
  const { slice, flags, prefs } = input;
  const rules = prefs && coachProseRules(coachDietaryRules(prefs));
  const { locale } = slice;
  let dropped = 0;
  const keep = (text: string | null) => {
    if (text === null) dropped++;
    return text;
  };

  const facts = slice.facts.map((fact): InsightTexts['facts'][number] => {
    const said = output.facts.find((f) => f.ref === fact.ref);
    const none = { kind: fact.kind, text: null, idea: null, cited: [] };
    if (!said) {
      dropped++;
      return none;
    }
    const known = fact.passages.map((p) => p.id);
    const marked = [...`${said.text} ${said.idea ?? ''}`.matchAll(PASSAGE_MARKER)].map(
      (m) => m[1]!,
    );
    const cited = [...new Set([...said.cited.map((id) => id.trim()), ...marked])];
    // A passage of another fact, or an invented one
    if (cited.some((id) => !known.includes(id))) {
      dropped++;
      return none;
    }
    const screen = { facts: [fact], cited, flags, rules, locale };
    const text = keep(screened(said.text, { ...screen, max: INSIGHT_AI_LIMITS.textMax }));
    if (text === null) return none;
    if (said.idea === null || clean(said.idea) === '') {
      return { kind: fact.kind, text, idea: null, cited };
    }
    const optional = OPTIONAL.test(normalizeAssistantText(said.idea));
    // An idea has no amounts, not even those of the fact
    const idea = keep(
      fact.ideaAllowed && optional && !/\d/.test(clean(said.idea))
        ? screened(said.idea, { ...screen, max: INSIGHT_AI_LIMITS.ideaMax })
        : null,
    );
    return { kind: fact.kind, text, idea, cited };
  });
  const refs = new Set(slice.facts.map((f) => f.ref));
  dropped += output.facts.filter((f) => !refs.has(f.ref)).length;
  const opening = keep(
    screened(output.opening, {
      facts: slice.facts,
      cited: [],
      flags,
      rules,
      locale,
      max: INSIGHT_AI_LIMITS.openingMax,
    }),
  );
  return { texts: { locale, opening, facts }, dropped };
}
