import { KNOWLEDGE_LIMITS, type KnowledgeTopic, type SafetyFlag } from '@pt/contracts';
import { KNOWLEDGE, isPassageWithheld, knowledgePassage, type KnowledgePassage } from './corpus';

/**
 * `searchGuidelines` (spec 029 AC7): the in-memory search of `guidelines-v2` behind `get_guideline`.
 * Deterministic: a BM25 score over three fields of each passage, its keywords (weight 3), its topic
 * (weight 2) and its text (weight 1), with English words reduced to a simple stem and a few gym
 * abbreviations spelled out; ties keep the corpus order. No database and no embeddings (decision D4).
 */

export interface GuidelineSearchRequest {
  query?: string | null;
  topic?: KnowledgeTopic | null;
  ids?: readonly string[] | null;
}

export interface GuidelineSearchOptions {
  /** The user's safety flags, from the caller (never from the model). */
  flags: readonly SafetyFlag[];
  /** Default 6, at most 8. */
  limit?: number;
  /** A caller's own limit besides the flags (the coach, spec 033): a refused passage is never returned. */
  allow?: (passage: KnowledgePassage) => boolean;
}

export interface GuidelineSearchResult {
  passages: KnowledgePassage[];
  /** Ids asked for that cannot be given: unknown, or withheld (without saying which, AC7). */
  missing: string[];
}

// ── Words ──────────────────────────────────────────────────────────────────────────────────────────

const STOPWORDS = new Set(
  (
    'a an the of for to in on and or is are was were be been it its this that these those how what ' +
    'when which who whom why do does did should can could would will i me my we our you your they ' +
    'their with without per by at as from about into than then so if any some there here very much ' +
    'many more most also just only get gets need needs want vs versus ok'
  ).split(' '),
);

/** Gym shorthand and spelling variants, spelled out as the passages write them. */
const ALIASES: Readonly<Record<string, string>> = {
  '1rm': 'one repetition maximum',
  rm: 'repetition maximum',
  reps: 'repetitions',
  rep: 'repetition',
  rir: 'reps in reserve failure',
  cardio: 'aerobic cardio',
  hiit: 'interval aerobic',
  bmr: 'resting energy bmr',
  tdee: 'daily energy needs tdee',
  fibre: 'fiber',
  carb: 'carbohydrate',
  carbs: 'carbohydrate',
  kcal: 'calories',
  workout: 'training session',
  workouts: 'training sessions',
  gym: 'resistance training',
  lifting: 'lifting resistance training',
  weights: 'weights resistance training',
  hypertrophy: 'hypertrophy muscle growth',
  bulking: 'bulking surplus',
  cutting: 'cutting deficit',
  elderly: 'elderly older adults',
  seniors: 'seniors older adults',
  teen: 'teenager adolescents',
  teens: 'teenagers adolescents',
  kids: 'kids children',
  pregnant: 'pregnant pregnancy',
  postpartum: 'postpartum pregnancy',
  preworkout: 'pre workout',
};

/** A light English stem: plurals, -ing and -ed, a doubled final consonant ("running" → "run"). */
export function stemGuidelineWord(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith('sses')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else return w;
  if (/([b-df-hj-km-np-rtv-z])\1$/.test(w) && !/(ll|ss|zz)$/.test(w)) w = w.slice(0, -1);
  return w;
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length > 0);
}

/** The search terms of a text: aliases spelled out, stopwords dropped, words stemmed. */
export function guidelineSearchTerms(text: string): string[] {
  return words(text)
    .flatMap((w) => (ALIASES[w] ? words(ALIASES[w]) : [w]))
    .filter((w) => !STOPWORDS.has(w))
    .map(stemGuidelineWord);
}

// ── The index ──────────────────────────────────────────────────────────────────────────────────────

const FIELD_WEIGHT = { keywords: 3, topic: 2, text: 1 } as const;
const K1 = 1.2;
const B = 0.75;

interface IndexedPassage {
  passage: KnowledgePassage;
  /** Weighted term frequencies over the three fields. */
  tf: Map<string, number>;
  length: number;
  /** Each multi-word keyword, as its terms. */
  phrases: string[][];
}

interface SearchIndex {
  entries: IndexedPassage[];
  idf: Map<string, number>;
  avgLength: number;
}

let index: SearchIndex | null = null;

function buildIndex(): SearchIndex {
  const entries = KNOWLEDGE.map((passage): IndexedPassage => {
    const tf = new Map<string, number>();
    const add = (terms: readonly string[], weight: number) => {
      for (const t of terms) tf.set(t, (tf.get(t) ?? 0) + weight);
    };
    const keywordTerms = passage.keywords.map(guidelineSearchTerms);
    for (const terms of keywordTerms) add(terms, FIELD_WEIGHT.keywords);
    add(guidelineSearchTerms(passage.topic), FIELD_WEIGHT.topic);
    add(guidelineSearchTerms(passage.text), FIELD_WEIGHT.text);
    const length = [...tf.values()].reduce((sum, n) => sum + n, 0);
    return { passage, tf, length, phrases: keywordTerms.filter((terms) => terms.length > 1) };
  });
  const df = new Map<string, number>();
  for (const e of entries) for (const term of e.tf.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  const n = entries.length;
  const idf = new Map(
    [...df].map(([term, count]) => [term, Math.log(1 + (n - count + 0.5) / (count + 0.5))]),
  );
  const avgLength = entries.reduce((sum, e) => sum + e.length, 0) / n;
  return { entries, idf, avgLength };
}

const searchIndex = (): SearchIndex => (index ??= buildIndex());

/** The BM25 score of a passage for the query terms, plus a bonus per whole keyword phrase matched. */
function score(entry: IndexedPassage, terms: readonly string[], idx: SearchIndex): number {
  let total = 0;
  for (const term of new Set(terms)) {
    const f = entry.tf.get(term);
    if (!f) continue;
    const norm = f + K1 * (1 - B + (B * entry.length) / idx.avgLength);
    total += (idx.idf.get(term) ?? 0) * ((f * (K1 + 1)) / norm);
  }
  const querySet = new Set(terms);
  for (const phrase of entry.phrases) {
    if (phrase.every((t) => querySet.has(t))) total += phrase.length;
  }
  return total;
}

const clampLimit = (limit: number | undefined) =>
  Math.min(
    Math.max(Math.trunc(limit ?? KNOWLEDGE_LIMITS.limitDefault), 1),
    KNOWLEDGE_LIMITS.limitMax,
  );

/**
 * The passages for a request (AC7): by `ids` in their order (unknown or withheld ids to `missing`);
 * otherwise the passages of `topic`, ranked by `query` when given, or every passage ranked by
 * `query`. A passage withheld from one of `flags` is never returned.
 */
export function searchGuidelines(
  request: GuidelineSearchRequest,
  options: GuidelineSearchOptions,
): GuidelineSearchResult {
  const allowed = (p: KnowledgePassage) =>
    !isPassageWithheld(p, options.flags) && (options.allow?.(p) ?? true);

  if (request.ids && request.ids.length > 0) {
    // Asked by id, every id given is answered, up to the most one answer holds.
    const ids = [...new Set(request.ids)].slice(
      0,
      clampLimit(options.limit ?? KNOWLEDGE_LIMITS.limitMax),
    );
    const passages: KnowledgePassage[] = [];
    const missing: string[] = [];
    for (const id of ids) {
      const p = knowledgePassage(id);
      if (p && allowed(p)) passages.push(p);
      else missing.push(id);
    }
    return { passages, missing };
  }

  const limit = clampLimit(options.limit);

  const idx = searchIndex();
  const pool = idx.entries.filter(
    (e) => allowed(e.passage) && (request.topic == null || e.passage.topic === request.topic),
  );
  const terms = request.query ? guidelineSearchTerms(request.query) : [];
  if (terms.length === 0) {
    // A topic alone lists its passages in corpus order; nothing to rank without a query.
    const passages = request.topic == null ? [] : pool.map((e) => e.passage);
    return { passages: passages.slice(0, limit), missing: [] };
  }
  const ranked = pool
    .map((entry, order) => ({ entry, order, score: score(entry, terms, idx) }))
    .filter((r) => r.score > 0 || request.topic != null)
    .sort((a, b) => b.score - a.score || a.order - b.order);
  return { passages: ranked.slice(0, limit).map((r) => r.entry.passage), missing: [] };
}
