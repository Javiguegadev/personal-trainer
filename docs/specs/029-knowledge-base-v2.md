# 029 — Knowledge base v2: training guidelines, study summaries and `get_guideline`

- Status: done on 2026-12-18 (approved on 2026-12-17; the human accepted the assumptions as written)
- Phase: E7 (second spec; `docs/plans/e7-e8-health.md`, decision D4)
- Tier: free (infrastructure; its first users are premium: 030 AI workout programs, 033 coach chat)

## Problem / user story

As the team, we want the AI features of E7 to answer and plan from published guidelines and study
summaries that we wrote, checked and can cite, so that an AI workout program (030) or the coach chat
(033) never invents a training or nutrition rule.

`guidelines-v1` (spec 015) has about 53 passages that go whole into the questions assistant's cached
prompt, under an 8,000-token cap. It covers energy, protein, carbohydrates, activity and only five
passages on resistance training. A program needs much more: weekly volume per muscle, frequency, load
and repetitions, closeness to failure, deloads, warm-up, training with a sport, older adults,
adolescents and pregnancy. That corpus is too big for a prompt, so it is read on demand with a tool.

## Decisions taken with the human (2026-12-17)

- **Storage (D4):** the passages stay in `@pt/core`, in code and versioned, with tests on their
  numbers. `get_guideline` searches them in memory by topic and words. There is no database table and
  no embeddings. pgvector (BLUEPRINT §4) comes only if the corpus or the search quality needs it.
- **The questions assistant stays on `guidelines-v1`.** This spec builds the corpus, the tool and a
  search eval with no API cost. 030 is its first user; the assistant moves to v2 in 033.
- **Supplements are in, for adults only.** Creatine and caffeine come from the ISSN position stands.
  Their passages never reach adolescents, pregnancy or a declared medical condition. Each one says to
  ask a professional, and none gives the person a dose.

## Assumptions (to confirm in the review)

- **Passages in English, in our own words**, as in v1: no copied text, table or figure. The model
  answers in the user's language. The tool's description asks for English queries.
- **v2 = v1 + new passages.** The v1 passages keep their id, text and numbers. The assistant's prompt,
  schemas and validator do not change, so its eval (spec 015, 019) still holds.
- **Sources** are open-access position stands and guidelines where they exist, otherwise meta-analyses
  read from their PubMed abstract. Each source is checked (DOI, license) when its passages are written.
  A source that cannot be checked is replaced or dropped, and the Progress says so.
- **Claude Fable 5.2 reviews the summaries** (plan row 029: "Fable as reviewer"). It is a paid run, like
  the evals, and it runs only with the human's OK. It checks each new passage against the source text
  or abstract: is it faithful, are the numbers right, is it overstated. The professional review is still
  the gate before 030 ships (as in spec 015).
- **No UI in this spec.** "Fuentes de datos" lists the sources of the slices in use, which are v1's
  today. The new sources appear there with their names in es/en when 030 or 033 uses them.
- **Size:** about 70 new passages from about 15 new sources, about 120 passages in all, under 30,000
  tokens. One tool answer holds at most 8 passages (6 by default).

## Acceptance criteria

### The corpus (`guidelines-v2`)

- **AC1** — Given `guidelines-v2` in `@pt/core`:
  - Each passage has:
    - an id `g-<topic>-NN`;
    - a topic;
    - a source id;
    - an English summary in our words;
    - the numbers it states;
    - 3 to 12 English keywords for the search;
    - optionally the safety flags it is withheld from;
    - optionally a caution line.
  - The topics are v1's plus `volume`, `frequency`, `intensity`, `failure`, `deload`, `warmup`,
    `concurrent`, `recovery`, `aging`, `youth`, `pregnancy`, `injury`, `timing`, `supplements`,
    `hydration`, `bodycomp`.
  - Every v1 passage is in v2 with the same id, text and numbers. _(free)_
- **AC2** — Given each new source:
  - It has authors, title, publication, year, a DOI or publisher URL and, when it has one, its PMID.
  - It has a license note with its kind (`own_words`, `open_access_cc_by_4`, …).
  - It has an evidence kind: `guideline`, `position_stand`, `consensus`, `meta_analysis` or `app_rules`.
    030 and 033 cite it as "una guía", "una revisión de estudios" and so on.
  - The v1 source ids and their schema (`GuidelineSourceIdSchema`) do not change; v2 has its own enum
    (`KnowledgeSourceIdSchema`, v1 ids plus the new ones). _(free)_
- **AC3** — Given the tests of `guidelines-v2`:
  - The ids are unique and match the id pattern.
  - Every source exists.
  - Every number in a text is in its number list, and the other way round.
  - Every topic has at least 2 passages, and every passage has keywords.
  - The whole corpus is under 30,000 tokens (counted as the v1 test counts them).
  - The v1 slice is unchanged (a snapshot of its passages) and still under 8,000 tokens. _(free)_
- **AC4** — Given a passage of the `supplements` topic, then it is withheld from `teen_limited`,
  `pregnancy` and `medical_condition`. It carries the caution "talk to a doctor or a dietitian before
  taking it". It states what studies or position stands used, never a dose for the reader (for example
  "the position stand describes loading phases of…", not "take…"). A test checks the flags and the
  caution on every one. _(free)_
- **AC5** — Given a passage about an energy deficit, weight loss or "cutting", then it is withheld from
  `ed_soft_stop`, `low_bmi` and `low_target_bmi`. A test checks the flags on every passage of the
  `bodycomp` topic and on the deficit passages of other topics. _(free)_
- **AC6** — Given the `injury` topic, then its passages hold no exercise prescription, rehabilitation
  plan or diagnosis. They say only that:
  - sharp or lasting pain is a reason to stop the exercise and see a professional;
  - the app does not plan around an injury (`app_rules`);
  - a professional can adapt the training.

  Passages for `pregnancy` and `aging` describe what the guidelines say for the group and send to a
  midwife, doctor or professional for the person. _(free)_

### Search

- **AC7** — Given `searchGuidelines({ query?, topic?, ids? }, { flags, limit })` in `@pt/core`, then:
  - The search is deterministic.
  - With `ids`, it returns those passages in that order. An unknown id is listed in `missing`.
  - With `topic`, it returns that topic's passages, ranked by `query` when given.
  - With only `query`, it scores every passage by its keywords, topic and text.
  - A passage withheld from one of `flags` is never returned. Asked by id, it goes to `missing`, so the
    model learns nothing from the refusal.
  - `limit` defaults to 6, at most 8. _(free)_
- **AC8** — Given the search eval in `@pt/core`, then it passes in `pnpm check`:
  - The fixture has at least 80 cases. Each case is an English query, with or without a topic, as a
    model would write it for the needs of 030 (build a program: volume, frequency, progression,
    deload, sport, age, pregnancy) and 033 (questions on training and nutrition).
  - The cases are written by an agent that has not seen the passages' keywords.
  - The expected passage comes first in at least 75 % of the cases and in the top 3 in at least 90 %.
  - Every case for a flagged user gets no withheld passage. _(free)_

### The tool

- **AC9** — Given the `get_guideline` tool in `@pt/ai`, then:
  - Its input is `GetGuidelineInputSchema` from `@pt/contracts`: `query` (3 to 120 characters),
    `topic` (the v2 topics) and `ids` (at most 8 ids). At least one of them is required.
  - The caller passes the user's safety flags; the model never does.
  - The answer is a short text: the version, then one row per passage with
    `id | topic | citation (authors, year) | evidence | caution | summary`, and the ids it could not
    give.
  - An invalid input answers a tool error text instead of throwing.
  - One answer stays under 2,000 tokens. _(free)_
- **AC10** — Given an output that cites v2 passages, then `@pt/core` checks its numbers against the
  cited passages with the rule of spec 015 (`numbersOfPassages(ids)`, v2 lookup `knowledgePassage(id)`).
  030 and 033 use that check. The v1 lookup and validator of the assistant are unchanged. _(free)_
- **AC11** — Given the questions assistant (spec 015, 019), then its cached system prompt, its answer
  schema and its validator are unchanged. A snapshot test of the prompt's guideline block proves it.
  _(free)_

### Review and versions

- **AC12** — Given `pnpm --filter @pt/api eval:guidelines-review`, then the fidelity review:
  - It needs the human's OK, because it spends API money; `--check` validates the inputs for free.
  - It first fills a cache outside git (`apps/api/evals/.cache/guidelines/`) with each source's
    open-access text, or its PubMed abstract through the public E-utilities.
  - It sends each new passage with its citation and that text to Claude Fable 5.2
    (`claude-fable-5-2`). For each passage the model answers `faithful`, `number_mismatch`,
    `overstated` or `not_in_source`, with a reason.
  - The report goes to `apps/api/evals/guidelines-review/` with the cost.
  - It passes when no `number_mismatch` or `not_in_source` is left after the fixes. An `overstated`
    passage is rewritten or explained in the review document. _(free)_
- **AC13** — Given `docs/knowledge/guidelines-review.md`, then it lists every new passage with its
  source, its Fable verdict and an empty column for the professional's verdict. Every passage stays
  PROVISIONAL until that review, as in v1. 030 does not ship before the training and supplement
  passages are reviewed. _(free)_
- **AC14** — Given `KNOWLEDGE_VERSION = 'guidelines-v2'`, then the tool's answer names it. 030 and 033
  store it with their job (spec 028 `snapshot`), so an answer can be traced to the corpus it read.
  `GUIDELINES_VERSION` stays `guidelines-v1` for the assistant. _(free)_

## Data changes

None. The corpus is code in `@pt/core`. The source cache of AC12 is a local file outside git, with no
user data.

RLS: not applicable.

## API contracts

- Schemas to add to `@pt/contracts`:
  - `KnowledgeSourceIdSchema` (v1 ids plus the new ones);
  - `KnowledgeTopicSchema` (v1 topics plus the new ones);
  - `GuidelineEvidenceSchema`;
  - `GetGuidelineInputSchema`.
- No route. The tool runs inside the API's AI calls of 030 and 033. No consent change: nothing new is
  sent or stored.

## Sources (new in v2; each checked when written)

| Topic                                  | Candidate source                                                                                                                       |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Weekly volume per muscle               | Schoenfeld B.J., Ogborn D., Krieger J.W., dose-response of weekly volume and hypertrophy, meta-analysis (J Sports Sci 2017)            |
| Frequency                              | Schoenfeld B.J., Ogborn D., Krieger J.W., training frequency and hypertrophy, meta-analysis (Sports Med 2016)                          |
| Load and repetitions                   | Schoenfeld B.J. et al., low- vs high-load training, meta-analysis (J Strength Cond Res 2017)                                           |
| Closeness to failure                   | Grgic J. et al., training to failure vs non-failure, meta-analysis (J Sport Health Sci 2022, open access)                              |
| Deload                                 | Bell L. et al., deloading, international Delphi consensus (Sports Med Open 2023, CC BY 4.0)                                            |
| Warm-up                                | Fradkin A.J., Zazryn T.R., Smoliga J.M., warming-up and performance, meta-analysis (J Strength Cond Res 2010)                          |
| Training with a sport (concurrent)     | Schumann M. et al., compatibility of concurrent aerobic and strength training, meta-analysis (Sports Med 2022)                         |
| Recovery between sessions, progression | ACSM progression models (2009, already in v1)                                                                                          |
| Older adults                           | Fragala M.S. et al., NSCA position statement on resistance training for older adults (J Strength Cond Res 2019)                        |
| Adolescents                            | Lloyd R.S. et al., international consensus on youth resistance training (Br J Sports Med 2014)                                         |
| Pregnancy                              | Mottola M.F. et al., Canadian guideline for physical activity throughout pregnancy (Br J Sports Med 2018); WHO 2020                    |
| Nutrient timing                        | Kerksick C.M. et al., ISSN position stand: nutrient timing (JISSN 2017, CC BY 4.0)                                                     |
| Creatine                               | Kreider R.B. et al., ISSN position stand: creatine (JISSN 2017, CC BY 4.0)                                                             |
| Caffeine                               | Guest N.S. et al., ISSN position stand: caffeine and exercise performance (JISSN 2021, CC BY 4.0); EFSA NDA, safety of caffeine (2015) |
| Hydration in exercise                  | Sawka M.N. et al., ACSM position stand: exercise and fluid replacement (MSSE 2007)                                                     |
| Diets and body composition             | Aragon A.A. et al., ISSN position stand: diets and body composition (JISSN 2017, CC BY 4.0)                                            |
| Injury                                 | Not a guideline: app rules (the app does not plan around an injury; see a professional)                                                |

## UI

None. The new sources reach "Fuentes de datos" with the feature that uses them (030, 033), with their
es/en names.

## Safety & edge cases

- Supplements: adults only; withheld from `teen_limited`, `pregnancy` and `medical_condition` (AC4).
  Never a personal dose, always the caution.
- Eating disorder signal and low BMI: no deficit or "cutting" passage (AC5), as the assistant's
  fixed replies already do.
- Injuries and medical conditions: general statements only, and a professional for the person (AC6).
  030 decides what an injury means for a program (spec 030, `core`).
- Adolescents: the youth consensus passages are allowed (supervised, technique first); adult load
  passages are not withheld, but 030's `core` rules for `teen_limited` apply on top.
- Pregnancy: what the guidelines say for the group, plus the midwife or doctor for the person. There is
  no passage on starting a new hard sport in pregnancy beyond what the guideline states.
- Withheld passages asked by id come back as `missing` without a reason (AC7), so a flag is not
  revealed through the tool.
- Licenses: summaries in our words only. Full texts are not stored in git. The review cache stays
  outside git and is deleted at will.
- Model output that cites a passage still goes through `core`'s number check (AC10). A wrong citation
  is a rejected output, not a shown one.

## Out of scope

- A database table, full-text search in Postgres or pgvector (D4: only if needed).
- Moving the questions assistant to v2 (033), and any change to its prompt or eval.
- The rules of an AI program (volume caps, match days, work hours): spec 030's `core`.
- Spanish passages, full texts, figures or tables of the sources.
- Listing the v2 sources in "Fuentes de datos" (with 030 or 033).
- Guidance for medical conditions, rehabilitation or supplements other than creatine and caffeine.

## Open questions

- For the professional reviewer: every new passage (AC13), first the training and supplement ones.
- Whether the search thresholds (75 % first, 90 % top 3) are enough for 030. 030's eval will tell; the
  thresholds can rise.
- The cost of the Fable review (estimated at a few dollars for about 70 passages); the report gives the
  real cost.

## Progress

- [x] contracts (1602795) · [x] core (corpus e911023, search 22901fe, search eval a5bb9f2) · [x] ai
      (`get_guideline` 77990bc) · [x] review (tooling 0d9fc0c, Fable run and fixes on 2026-12-18) ·
      [x] close
- 2026-12-17: contracts (1602795), corpus (e911023: v1 plus 67 passages from 16 new sources, 4 of them
  app rules), search (22901fe), `get_guideline` (77990bc), search eval (a5bb9f2: 172 cases, first
  80.9 %, top 3 93.8 %, no withheld passage for the 24 flagged cases).
- 2026-12-18: the review tooling (AC12, AC13): `GuidelineReviewSchema`, the Fable 5.2 reviewer in
  `@pt/ai`, `eval:guidelines-review` (`:check` free, `:doc` writes the table of
  `docs/knowledge/guidelines-review.md`). `:check` passes: 63 passages to review from 18 sources
  (9 full texts from PubMed Central, 9 abstracts), estimate about 7.56 USD.
- 2026-12-18: the Fable 5.2 review passed (AC12) after the human's OK: 63 passages, 3.05 USD, 61
  `faithful`, 2 `overstated` (`g-deload-02`, `g-timing-03`), no `number_mismatch` or `not_in_source`.
  Both were rewritten and their two sources checked again (0.58 USD): all 12 passages `faithful`.
  `docs/knowledge/guidelines-review.md` lists every new passage with its verdict and an empty column
  for the professional (AC13). A first attempt failed with 401 (a revoked key) and cost nothing.
- Every AC is covered: AC1–AC6 and AC14 by `packages/core/src/knowledge/corpus.test.ts` (with the v1
  snapshot); AC2 and AC9's input also by `packages/contracts/src/knowledge.test.ts`; AC7 and AC10 by
  `knowledge/search.test.ts`; AC8 by `knowledge/search-eval.test.ts`; AC9 and AC14 by
  `packages/ai/src/tools/get-guideline.test.ts`; AC11 by the prompt snapshot in
  `packages/ai/src/prompts/assistant/assistant.test.ts`; AC12 by the review run and
  `prompts/guidelines-review/guidelines-review.test.ts`; AC13 by the review document.
- Left for the human:
  - The professional review of every new passage (`docs/knowledge/guidelines-review.md`), first the
    training and supplement ones and the passages read against an abstract only: 030 does not ship
    before it.
  - Nothing on production: no migration, no env var, no consent change. The new sources reach
    "Fuentes de datos" with 030 or 033.
- Decisions taken during implementation:
  - Sources different from the candidate table: youth from the CSEP position paper (Behm et al. 2008)
    instead of Lloyd et al. 2014; pregnancy from WHO 2020 only (no Mottola 2018); caffeine from the
    ISSN position stand only (no EFSA 2015); added Grgic et al. 2018 (frequency and strength) and the
    ICFSR 2021 guidelines (older adults).
  - The review has no refusal fallback to another model: the spec names Fable as the reviewer, so a
    refused source is reported as not reviewed.
  - The source of a passage reviewed against its abstract only is listed as such in the review
    document; the professional reads those first.
