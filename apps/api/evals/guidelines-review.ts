/**
 * Fidelity review of `guidelines-v2` (spec 029 AC12, AC13), against the real model:
 *
 *   pnpm --filter @pt/api eval:guidelines-review          # Claude Fable 5.2 checks every new passage
 *   pnpm --filter @pt/api eval:guidelines-review:check    # fills the source cache and checks the inputs
 *   pnpm --filter @pt/api eval:guidelines-review:doc      # writes the table of docs/knowledge/guidelines-review.md
 *
 * The review spends API money (a few dollars: one Fable 5.2 call per source, with its full text):
 * ask before running it. `--check` and `--doc` are free. The sources' texts are cached outside git in
 * `evals/.cache/guidelines/`: the open-access full text from PubMed Central when the source has a
 * PMCID and PMC gives its body, otherwise the PubMed abstract, both through the public E-utilities.
 * Passages of the app's own rules (`app_rules`) have no source to check and are listed apart.
 *
 * Options: `--only=issn_creatine_2017,acsm_fluid_2007` (some sources, no gate, a report of its own),
 * `--refresh` (downloads the cached texts again).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GUIDELINES_REVIEW_SETTINGS,
  PRICING_USD_PER_MTOK,
  createGuidelinesReviewer,
  createStreamFn,
  type GuidelineReviewInput,
} from '@pt/ai';
import {
  GuidelineReviewVerdictSchema,
  type GuidelineReviewVerdict,
  type KnowledgeSourceId,
} from '@pt/contracts';
import {
  GUIDELINES,
  KNOWLEDGE,
  KNOWLEDGE_SOURCES,
  KNOWLEDGE_VERSION,
  type KnowledgePassage,
} from '@pt/core';
import { z } from 'zod';

const CONCURRENCY = 3;
/** E-utilities allow 3 requests a second without a key. */
const EUTILS_GAP_MS = 400;
const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi';
/** A cached text shorter than this is not a source text (an error page, an empty abstract). */
const MIN_TEXT_CHARS = 500;
/** For the estimate of `--check`: about 3.5 characters a token, and the answer with its thinking. */
const CHARS_PER_TOKEN = 3.5;
const OUTPUT_TOKENS_PER_SOURCE = 8_000;

const evalsDir = dirname(fileURLToPath(import.meta.url));
const here = resolve(evalsDir, 'guidelines-review');
const cacheDir = resolve(evalsDir, '.cache', 'guidelines');
const docFile = resolve(evalsDir, '../../../docs/knowledge/guidelines-review.md');

const V1_IDS = new Set(GUIDELINES.map((p) => p.id));
const NEW_PASSAGES = KNOWLEDGE.filter((p) => !V1_IDS.has(p.id));
const REVIEWED = NEW_PASSAGES.filter((p) => p.sourceId !== 'app_rules');
const APP_RULES = NEW_PASSAGES.filter((p) => p.sourceId === 'app_rules');

/** The new passages grouped by source, in the corpus order. */
function bySource(
  passages: readonly KnowledgePassage[],
): Map<KnowledgeSourceId, KnowledgePassage[]> {
  const groups = new Map<KnowledgeSourceId, KnowledgePassage[]>();
  for (const p of passages) groups.set(p.sourceId, [...(groups.get(p.sourceId) ?? []), p]);
  return groups;
}

const citation = (id: KnowledgeSourceId) => {
  const s = KNOWLEDGE_SOURCES[id];
  return `${s.authors} (${s.year}). ${s.title}. ${s.publication}.${s.url ? ` ${s.url}` : ''}`;
};

// ── The source cache ──────────────────────────────────────────────────────────────────────────────

interface SourceText {
  kind: GuidelineReviewInput['textKind'];
  text: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function eutils(query: string): Promise<string> {
  await sleep(EUTILS_GAP_MS);
  const res = await fetch(`${EUTILS}?${query}`, { headers: { 'User-Agent': 'eval-script/1.0' } });
  if (!res.ok) throw new Error(`E-utilities ${res.status} for ${query}`);
  return res.text();
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/** The abstract and body of a PMC article, tags stripped; tables kept as rows. */
function pmcText(xml: string): string {
  const body = xml.match(/<body[\s\S]*<\/body>/)?.[0] ?? '';
  if (!body) return '';
  const abstract = xml.match(/<abstract[\s\S]*?<\/abstract>/)?.[0] ?? '';
  return `${abstract}\n${body}`
    .replace(/<xref[^>]*>[\s\S]*?<\/xref>/g, '')
    .replace(/<table-wrap[\s\S]*?<\/table-wrap>/g, (t) =>
      t.replace(/<\/(td|th)>/g, ' | ').replace(/<\/tr>/g, '\n'),
    )
    .replace(/<\/(p|title|sec|list-item|tr)>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(lt|gt|amp|quot|apos);/g, (_m, e: string) => ENTITIES[e] ?? '')
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

async function fetchSource(id: KnowledgeSourceId): Promise<SourceText> {
  const { pmid, pmcid } = KNOWLEDGE_SOURCES[id];
  if (pmcid) {
    const text = pmcText(await eutils(`db=pmc&id=${pmcid.replace(/^PMC/, '')}&rettype=xml`));
    if (text.length >= MIN_TEXT_CHARS) return { kind: 'full_text', text };
  }
  if (!pmid) throw new Error(`${id}: no PMID to read its abstract`);
  const text = (await eutils(`db=pubmed&id=${pmid}&rettype=abstract&retmode=text`)).trim();
  return { kind: 'abstract', text };
}

async function sourceText(id: KnowledgeSourceId, refresh: boolean): Promise<SourceText> {
  const file = resolve(cacheDir, `${id}.txt`);
  if (!refresh && existsSync(file)) {
    const [head = '', ...rest] = readFileSync(file, 'utf8').split('\n');
    const kind = head.replace(/^kind: /, '');
    if (kind === 'full_text' || kind === 'abstract') return { kind, text: rest.join('\n') };
  }
  const fetched = await fetchSource(id);
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(file, `kind: ${fetched.kind}\n${fetched.text}`);
  return fetched;
}

// ── The free checks ───────────────────────────────────────────────────────────────────────────────

/** The passage's numbers that the source text does not have as written ("0·3" counts as "0.3"). */
function numbersNotInText(p: KnowledgePassage, text: string): number[] {
  const plain = text.replace(/·/g, '.');
  return p.numbers.filter((n) => {
    const s = String(n).replace('.', '\\.');
    return !new RegExp(`(?<![\\d.])${s}(?![\\d]|\\.\\d)`).test(plain);
  });
}

// ── The review document (AC13) ────────────────────────────────────────────────────────────────────

const ReportSchema = z.object({
  day: z.string(),
  version: z.string(),
  model: z.string(),
  costUsd: z.number(),
  sources: z.array(z.object({ id: z.string(), kind: z.string(), error: z.string().nullable() })),
  verdicts: z.array(GuidelineReviewVerdictSchema),
});
type Report = z.infer<typeof ReportSchema>;

const START = '<!-- passages:start (written by eval:guidelines-review:doc) -->';
const END = '<!-- passages:end -->';
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

/**
 * The last full run, with the verdicts of the `--only` runs of that day or later on top: a passage
 * rewritten after the full run keeps the verdict of its re-check.
 */
function latestReport(): { report: Report; rechecks: Report[] } | null {
  const dir = resolve(here, 'reports');
  if (!existsSync(dir)) return null;
  const read = (f: string) => ReportSchema.parse(JSON.parse(readFileSync(resolve(dir, f), 'utf8')));
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const last = files.filter((f) => !f.includes('-only')).at(-1);
  if (!last) return null;
  const report = read(last);
  const rechecks = files
    .filter((f) => f.includes('-only') && f.slice(0, 10) >= report.day)
    .map(read);
  return { report, rechecks };
}

function writeDoc(): string {
  const latest = latestReport();
  const report = latest?.report ?? null;
  const verdicts = new Map(
    [report, ...(latest?.rechecks ?? [])].flatMap((r) => r?.verdicts ?? []).map((v) => [v.id, v]),
  );
  const rechecks = latest?.rechecks.length
    ? `, with the re-checks of the rewritten passages (${latest.rechecks.map((r) => `${r.day}, ${r.costUsd.toFixed(2)} USD`).join('; ')})`
    : '';
  const rows = NEW_PASSAGES.map((p) => {
    const v = verdicts.get(p.id);
    const fable =
      p.sourceId === 'app_rules' ? 'app rule' : v ? `**${v.verdict}**: ${v.reason}` : 'pending';
    return `| ${p.id} | ${KNOWLEDGE_SOURCES[p.sourceId].authors.split(',')[0]} ${KNOWLEDGE_SOURCES[p.sourceId].year} | ${cell(p.text)} | ${cell(fable)} | |`;
  });
  const table = [
    START,
    '',
    report
      ? `Fable verdicts from the run of ${report.day} (${report.model}, ${report.costUsd.toFixed(2)} USD)${rechecks}.`
      : 'No Fable run yet: every verdict is pending.',
    '',
    '| Passage | Source | Summary | Fable 5.2 | Professional |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
    END,
  ].join('\n');
  const current = existsSync(docFile) ? readFileSync(docFile, 'utf8') : '';
  const from = current.indexOf(START);
  const to = current.indexOf(END);
  if (from < 0 || to < 0) throw new Error(`${docFile} lacks the passage table markers`);
  writeFileSync(docFile, `${current.slice(0, from)}${table}${current.slice(to + END.length)}`);
  return docFile;
}

// ── Main ──────────────────────────────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--doc')) {
    console.log(`Written: ${writeDoc()}`);
    return;
  }
  const check = args.includes('--check');
  const refresh = args.includes('--refresh');
  const only = args
    .find((a) => a.startsWith('--only='))
    ?.slice('--only='.length)
    .split(',');

  const groups = bySource(REVIEWED);
  const unknown = (only ?? []).filter((id) => !groups.has(id as KnowledgeSourceId));
  if (unknown.length) throw new Error(`--only: no new passage cites ${unknown.join(', ')}`);
  const sources = [...groups.keys()].filter((id) => !only || only.includes(id));

  // The inputs: every source has a PubMed id and a text; the numbers are listed when not found as
  // written (a warning, not an error: a unit may be converted or a number written in words).
  const errors: string[] = [];
  const texts = new Map<KnowledgeSourceId, SourceText>();
  let estimateUsd = 0;
  const price = PRICING_USD_PER_MTOK[GUIDELINES_REVIEW_SETTINGS.model];
  for (const id of sources) {
    if (!KNOWLEDGE_SOURCES[id].pmid) {
      errors.push(`${id}: no PMID`);
      continue;
    }
    try {
      const st = await sourceText(id, refresh);
      if (st.text.length < MIN_TEXT_CHARS) errors.push(`${id}: text of ${st.text.length} chars`);
      texts.set(id, st);
      const passages = groups.get(id) ?? [];
      const missing = passages
        .map((p) => [p.id, numbersNotInText(p, st.text)] as const)
        .filter(([, n]) => n.length > 0);
      const inputTokens = (st.text.length + passages.length * 400 + 3_000) / CHARS_PER_TOKEN;
      estimateUsd += (inputTokens * price.input + OUTPUT_TOKENS_PER_SOURCE * price.output) / 1e6;
      console.log(
        `${id}: ${st.kind}, ${st.text.length} chars, ${passages.length} passages${missing.length ? `; numbers not found as written: ${missing.map(([pid, n]) => `${pid} (${n.join(', ')})`).join('; ')}` : ''}`,
      );
    } catch (error) {
      errors.push(`${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  console.log(
    `\n${KNOWLEDGE_VERSION}: ${NEW_PASSAGES.length} new passages, ${REVIEWED.length} to review from ${sources.length} sources, ${APP_RULES.length} app rules not reviewed.`,
  );
  console.log(`Estimated cost of the review: about ${estimateUsd.toFixed(2)} USD.`);
  if (errors.length) {
    console.error(`\nInput errors:\n${errors.join('\n')}`);
    process.exitCode = 1;
    return;
  }
  if (check) {
    console.log('Check passed: no model call made.');
    return;
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set (see .env.example)');
  const review = createGuidelinesReviewer(createStreamFn(apiKey));

  const verdicts: GuidelineReviewVerdict[] = [];
  const outcomes: Report['sources'] = [];
  let cost = 0;
  const queue = [...sources];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const st = texts.get(id);
      if (!st) continue;
      const passages = groups.get(id) ?? [];
      try {
        const result = await review({
          sourceId: id,
          citation: citation(id),
          textKind: st.kind,
          sourceText: st.text,
          passages: passages.map((p) => ({ id: p.id, text: p.text, numbers: p.numbers })),
        });
        verdicts.push(...result.verdicts);
        cost += result.costUsd;
        outcomes.push({ id, kind: st.kind, error: null });
        console.log(
          `${id}: ${result.verdicts.map((v) => `${v.id} ${v.verdict}`).join(', ')} (${result.costUsd.toFixed(3)} USD, ${Math.round(result.latencyMs / 1000)} s)`,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        outcomes.push({ id, kind: st.kind, error: message });
        console.error(`${id}: not reviewed: ${message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const order = new Map(NEW_PASSAGES.map((p, i) => [p.id, i]));
  verdicts.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const count = (kind: GuidelineReviewVerdict['verdict']) =>
    verdicts.filter((v) => v.verdict === kind).length;
  const failed = outcomes.filter((o) => o.error);
  const blocking = verdicts.filter(
    (v) => v.verdict === 'number_mismatch' || v.verdict === 'not_in_source',
  );
  const passed = failed.length === 0 && blocking.length === 0;
  const day = new Date().toISOString().slice(0, 10);
  const report: Report = {
    day,
    version: KNOWLEDGE_VERSION,
    model: GUIDELINES_REVIEW_SETTINGS.model,
    costUsd: cost,
    sources: outcomes,
    verdicts,
  };
  const summary = [
    `# Fidelity review of ${KNOWLEDGE_VERSION} (${day})`,
    '',
    `Model ${GUIDELINES_REVIEW_SETTINGS.model}, effort ${GUIDELINES_REVIEW_SETTINGS.effort}. Cost: ${cost.toFixed(4)} USD.`,
    `Passages reviewed: ${verdicts.length} of ${REVIEWED.filter((p) => sources.includes(p.sourceId)).length}. faithful ${count('faithful')}, overstated ${count('overstated')}, number_mismatch ${count('number_mismatch')}, not_in_source ${count('not_in_source')}.`,
    `Sources not reviewed: ${failed.map((o) => `${o.id} (${o.error})`).join('; ') || 'none'}.`,
    '',
    only
      ? 'Subset run: no gate.'
      : passed
        ? 'PASS: no number_mismatch or not_in_source. Rewrite or explain every overstated passage in docs/knowledge/guidelines-review.md.'
        : 'FAIL: fix the passages below (or the sources not reviewed) and run again.',
    '',
    '| Passage | Source | Text | Verdict | Reason |',
    '| --- | --- | --- | --- | --- |',
    ...verdicts.map((v) => {
      const p = KNOWLEDGE.find((k) => k.id === v.id);
      return `| ${v.id} | ${p?.sourceId ?? '?'} | ${cell(p?.text ?? '')} | ${v.verdict} | ${cell(v.reason)} |`;
    }),
    '',
    `App rules, not reviewed: ${APP_RULES.map((p) => p.id).join(', ')}.`,
  ];
  mkdirSync(resolve(here, 'reports'), { recursive: true });
  const base = resolve(here, 'reports', `${day}${only ? '-only' : ''}`);
  writeFileSync(`${base}.md`, summary.join('\n'));
  writeFileSync(`${base}.json`, JSON.stringify(report, null, 2));
  console.log(`\n${summary.slice(2, 7).join('\n')}\nReport: ${base}.md`);
  if (!passed && !only) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
