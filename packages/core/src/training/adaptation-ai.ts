import {
  ADAPTATION_AI_LIMITS,
  type AdaptationAiChange,
  type AdaptationChange,
  type AdaptationTexts,
  type Locale,
  type MemoryNote,
  type Profile,
  type SafetyFlag,
  type TrainingAdaptation,
  type TrainingAdaptationAiOutput,
  type TrainingAdaptationAiResult,
  type TrainingAdaptationAiSlice,
  type Units,
} from '@pt/contracts';
import { hasAssistantBlockedTerm } from '../assistant/safety';
import { normalizeSearchText } from '../food/search';
import { knowledgePassage } from '../knowledge/corpus';
import { checkKnowledgeNumbers } from '../knowledge/numbers';
import { memoriesFor } from '../memory/screen';
import type { ProgramCatalogEntry } from './injury';
import {
  PASSAGE_ID,
  PASSAGE_MARKER,
  TRAINING_TEXT_BLOCKED,
  cutAtSentence,
  cutAtWord,
  hasNumberWord,
  programAgeBand,
  tidy,
} from './program-ai';
import { displayWeight } from './sets';

/**
 * The AI's part of the weekly training proposal (spec 031 AC7, AC8, AC18): the slice it sees, and the
 * checks of its words and picks. It explains core's changes and picks among core's candidates; whatever
 * fails a check is dropped, and the app keeps its fixed wording for it.
 */

/** Body weight, never the weight on the bar, which these texts are about. */
const BODY_WEIGHT_BLOCKED: readonly RegExp[] = [
  /\badelgaz|\b(perder|ganar|coger|controlar) peso\b|\b(bajar|subir) de peso\b(?! en (el|la|este|esta)\b)|\btu peso\b(?! (de trabajo|muerto|corporal))|\bpesas (mucho|poco|mas|menos)\b/,
  /\b(lose|losing|lost|gain|gaining|drop|dropping|cut|cutting) weight\b|\bweight (loss|gain)\b|\bbody ?weight (goal|loss)\b/,
  /\b(perd|baj|gan|lose|losing|drop|shed|gain)\w*\b[^.]{0,20}\b(kilos?|pounds?)\b/,
];

/** What the proposal never says, because it never does it or cannot know it. */
const ADAPTATION_BLOCKED: readonly RegExp[] = [
  // More volume: the app only takes sets away.
  /\b(anad|agreg|sum[ae]|haz|hacer|entren[ae]|add|do|train)\w*\b[^.]{0,20}\b(series?|sets?|dias?|days?|ejercicios|exercises|sesion|sesiones|sessions?) (mas|extra|more)\b/,
  // "Por otro ejercicio" is a swap's own wording, not one more
  /\b(?!(?<=\b(cambi\w*|sustitu\w*|swap\w*|chang\w*|replac\w*)\b[^.]{0,60}\b(por|to|for|with|by) )(otro ejercicio|another exercise)\b)(mas|otra|otro|more|extra|another|additional) (series?|sets?|dias?|days?|ejercicios?|exercises?|sesion|sesiones|sessions?)\b|\b(anad|agreg|add)\w*\b[^.]{0,12}\b(series?|sets?|dias?|days?|ejercicios?|exercises?|sesion|sesiones|sessions?)\b/,
  // Training to failure.
  /\b(al|hasta el) fallo\b|(?<!\b(close|near) )\bto failure\b/,
  // Health and diagnoses.
  /\barticulaci|\bjoints?\b|\bhueso|\bbones?\b|\bcorazon|\bheart\b|\bsobreentren|\bovertrain/,
  // Results to come.
  /\b(ganaras|tendras|veras|notaras|lograras|conseguiras|seras|progresaras|mejoraras)\b|\byou( will|.?ll) (gain|get|see|build|be|feel|grow|become)\b|\bget(ting)? (stronger|bigger)\b/,
  // Food.
  /\bcomid|\bcomer\b|\bdieta|\bfood|\beat(ing)?\b|\bmeals?\b|\bdiet/,
];

function blockedTerm(text: string): boolean {
  if (hasAssistantBlockedTerm(text, { aboutLoads: true })) return true;
  // "lb" is the unit of the user's own weights here
  const plain = normalizeSearchText(text);
  return [...BODY_WEIGHT_BLOCKED, ...ADAPTATION_BLOCKED, ...TRAINING_TEXT_BLOCKED].some((term) =>
    term.test(plain),
  );
}

/** The text without the exercises' names: "Remo con dos mancuernas" is a name, not an amount. */
function withoutNames(text: string, changes: readonly AdaptationAiChange[]): string {
  const names = changes
    .flatMap((c) => [c.exercise ?? [], c.candidates.map((x) => x.name)].flat())
    .sort((a, b) => b.length - a.length);
  return names.reduce((rest, name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return rest.replace(new RegExp(escaped, 'gi'), ' ');
  }, text);
}

/** An amount in words or a blocked term, outside the names. */
function refused(text: string, changes: readonly AdaptationAiChange[]): boolean {
  const rest = withoutNames(text, changes);
  return hasNumberWord(rest) || blockedTerm(rest);
}

/** A weight as the screen writes it: "62,5 kg", "135 lb". */
export function weightText(kg: number, units: Units, locale: Locale): string {
  const value = String(displayWeight(kg, units));
  return `${locale === 'es' ? value.replace('.', ',') : value} ${units === 'imperial' ? 'lb' : 'kg'}`;
}

/** The from and to of a change, as words of the prompt. */
function fromTo(change: AdaptationChange, units: Units, locale: Locale) {
  switch (change.kind) {
    case 'raise_weight':
    case 'lower_weight':
      return {
        from: `${weightText(change.fromKg, units, locale)} x ${change.range.min}-${change.range.max} reps`,
        to: `${weightText(change.toKg, units, locale)} x ${change.reps} reps`,
      };
    case 'raise_reps':
      return {
        from: `${change.from.min}-${change.from.max} reps`,
        to: `${change.to.min}-${change.to.max} reps`,
      };
    case 'raise_time':
      return { from: `${change.fromS} s`, to: `${change.toS} s` };
    case 'swap':
    case 'deload':
      return { from: null, to: null };
  }
}

export function adaptationSlice(input: {
  profile: Pick<
    Profile,
    'goal' | 'trainingFocus' | 'trainingExperience' | 'birthDate' | 'units' | 'safetyFlags'
  >;
  adaptation: Pick<TrainingAdaptation, 'changes' | 'inputs'>;
  catalog: readonly ProgramCatalogEntry[];
  /** The active memories (spec 032); none when the switch is off. */
  memories?: readonly MemoryNote[];
  locale: Locale;
  today: string;
}): TrainingAdaptationAiSlice {
  const { profile, adaptation, locale } = input;
  const byId = new Map(input.catalog.map((e) => [e.id, e]));
  const name = (e: ProgramCatalogEntry) => (locale === 'en' ? e.nameEn : e.nameEs);
  return {
    locale,
    goal: profile.goal,
    focus: profile.trainingFocus ?? 'general_fitness',
    experience: profile.trainingExperience,
    ageBand: programAgeBand(profile.birthDate, input.today),
    changes: adaptation.changes.map((change, i): AdaptationAiChange => {
      const entry = byId.get(change.id);
      return {
        ref: i + 1,
        kind: change.kind,
        // The user's own exercise is free text: it never reaches the model
        exercise: entry?.origin === 'catalog' ? name(entry) : null,
        ...fromTo(change, profile.units, locale),
        sessions: change.kind === 'deload' ? null : change.sessions,
        candidates:
          change.kind !== 'swap'
            ? []
            : change.candidates.flatMap((c) => {
                const e = byId.get(c.exerciseId);
                if (!e || e.key === null || e.origin !== 'catalog') return [];
                return [
                  {
                    key: e.key,
                    name: name(e),
                    tracking: e.tracking,
                    primaryMuscles: [...e.primaryMuscles],
                    equipment: [...e.equipment],
                  },
                ];
              }),
      };
    }),
    meanRpe: adaptation.inputs.meanRpe,
    tiredDays: adaptation.inputs.tiredDays,
    tiredSigns: [...adaptation.inputs.tiredSigns],
    memories: memoriesFor('training_adaptation', input.memories ?? [], profile.safetyFlags),
  };
}

const NUMBERS = /\d+(?:[.,]\d+)?/g;
const numbersIn = (text: string | null) =>
  [...(text ?? '').matchAll(NUMBERS)].map((m) => Number(m[0].replace(',', '.')));

/** The numbers a change's reason may say: its own facts. */
export function changeNumbers(change: AdaptationAiChange): number[] {
  const from = numbersIn(change.from);
  const to = numbersIn(change.to);
  const names = [change.exercise, ...change.candidates.map((c) => c.name)].flatMap(numbersIn);
  // "2,5 kg más": how much the weight or the time moves
  const moved =
    change.kind !== 'raise_reps' && from.length > 0 && to.length > 0
      ? [Math.round(Math.abs(to[0]! - from[0]!) * 100) / 100]
      : change.kind === 'raise_reps'
        ? [to[1]! - from[1]!]
        : [];
  return [...from, ...to, ...moved, ...names, ...(change.sessions ? [change.sessions] : [])];
}

/** The numbers of the lighter week's rule: 7 days, one set less from 3 sets up, 10 %. */
const DELOAD_NUMBERS = [3, 7, 10];
/** Session RPE is on a scale to 10. */
const RPE_SCALE = 10;

/** The effort and the tired days of the week, which explain a lighter week. */
const weekNumbers = (slice: TrainingAdaptationAiSlice) => [
  ...(slice.meanRpe === null ? [] : [slice.meanRpe, RPE_SCALE]),
  slice.tiredDays,
];

/** The numbers the summary may say besides its passages. */
export function summaryNumbers(slice: TrainingAdaptationAiSlice): number[] {
  const byKind = new Map<string, number>();
  for (const c of slice.changes) byKind.set(c.kind, (byKind.get(c.kind) ?? 0) + 1);
  return [
    ...slice.changes.flatMap(changeNumbers),
    slice.changes.length,
    ...byKind.values(),
    ...weekNumbers(slice),
    ...(byKind.has('deload') ? DELOAD_NUMBERS : []),
  ];
}

function screenReason(
  text: string,
  change: AdaptationAiChange,
  slice: TrainingAdaptationAiSlice,
): string | null {
  const clean = tidy(text.replace(PASSAGE_MARKER, ' ')).replace(/\s+([.,;:!?])/g, '$1');
  if (clean.length === 0 || refused(clean, [change])) return null;
  const numbers =
    change.kind === 'deload' ? [...DELOAD_NUMBERS, ...weekNumbers(slice)] : changeNumbers(change);
  if (!checkKnowledgeNumbers(clean, { passageIds: [], extraNumbers: numbers }).ok) return null;
  return cutAtWord(clean, ADAPTATION_AI_LIMITS.reasonMax) || null;
}

function screenSummary(
  output: Pick<TrainingAdaptationAiOutput, 'summary' | 'cited'>,
  slice: TrainingAdaptationAiSlice,
  flags: readonly SafetyFlag[],
): AdaptationTexts['summary'] {
  const marked = [...output.summary.matchAll(PASSAGE_MARKER)].map((m) => m[1]!);
  const cited = [...new Set([...output.cited.map((id) => id.trim()), ...marked])];
  if (cited.length > ADAPTATION_AI_LIMITS.citedMax) return null;
  if (cited.some((id) => !PASSAGE_ID.test(id) || !knowledgePassage(id))) return null;
  const clean = tidy(output.summary.replace(PASSAGE_MARKER, ' ')).replace(/\s+([.,;:!?])/g, '$1');
  if (clean.length === 0 || refused(clean, slice.changes)) return null;
  const extraNumbers = summaryNumbers(slice);
  if (!checkKnowledgeNumbers(clean, { passageIds: cited, flags, extraNumbers }).ok) return null;
  const text = cutAtSentence(clean, ADAPTATION_AI_LIMITS.summaryMax);
  return text ? { text, cited } : null;
}

/**
 * The checked answer (AC7, AC8): the texts that pass, and for each swap a pick among its candidates, no
 * exercise twice. A swap without a pick has no reason either: its fixed line speaks of the stall.
 */
export function adaptationTextsFromAi(
  output: TrainingAdaptationAiOutput,
  input: {
    adaptation: Pick<TrainingAdaptation, 'weekStart' | 'changes'>;
    slice: TrainingAdaptationAiSlice;
    catalog: readonly ProgramCatalogEntry[];
    flags: readonly SafetyFlag[];
  },
): TrainingAdaptationAiResult {
  const { adaptation, slice } = input;
  const idOfKey = new Map(
    input.catalog.filter((e) => e.origin === 'catalog' && e.key).map((e) => [e.key!, e.id]),
  );
  let dropped = 0;
  const picks: TrainingAdaptationAiResult['picks'] = [];
  const reasons: AdaptationTexts['reasons'] = [];
  const taken = new Set<string>();
  const known = new Set(slice.changes.map((c) => c.ref));
  dropped += output.reasons.filter((r) => !known.has(r.ref)).length;
  dropped += output.swaps.filter((s) => !known.has(s.ref)).length;

  adaptation.changes.forEach((change, i) => {
    const ref = i + 1;
    const facts = slice.changes[i];
    if (!facts) return;
    const pick = output.swaps.find((s) => s.ref === ref);
    if (change.kind !== 'swap') {
      if (pick) dropped++;
    } else {
      const id = pick?.key == null ? undefined : idOfKey.get(pick.key.trim());
      const to = change.candidates.find((c) => c.exerciseId === id && !taken.has(c.exerciseId));
      if (!to) {
        if (pick?.key != null) dropped++;
        return;
      }
      taken.add(to.exerciseId);
      picks.push({ changeId: change.id, to });
    }
    const said = output.reasons.find((r) => r.ref === ref);
    const text = said ? screenReason(said.text, facts, slice) : null;
    if (text) reasons.push({ changeId: change.id, text });
    else dropped++;
  });
  const summary = screenSummary(output, slice, input.flags);
  if (!summary) dropped++;
  return { weekStart: adaptation.weekStart, texts: { summary, reasons }, picks, dropped };
}

/** The proposal with the job's texts and picks. A decided one keeps what the user decided on. */
export function withAiResult<T extends Pick<TrainingAdaptation, 'status' | 'changes' | 'texts'>>(
  adaptation: T,
  result: Pick<TrainingAdaptationAiResult, 'texts' | 'picks'>,
): T {
  if (adaptation.status !== 'proposed') return adaptation;
  const to = new Map(result.picks.map((p) => [p.changeId, p.to]));
  return {
    ...adaptation,
    texts: result.texts,
    changes: adaptation.changes.map((c) =>
      c.kind === 'swap' ? { ...c, to: to.get(c.id) ?? null } : c,
    ),
  };
}
