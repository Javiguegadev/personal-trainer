# 019 — The assistant's answer appears sentence by sentence

- Status: approved (2026-12-02); parked 2026-12-02; resumed 2026-12-08 (see the decisions)
- Phase: the beta without paywall (after spec 018; refines spec 015). The second half of spec 019:
  `019-assistant-waiting.md` (the steps while waiting and the answer revealed sentence by sentence on
  the device) shipped first; this half streams the answer from the API.
- Tier: free

## Problem / user story

As a beta tester, I want the questions assistant's answer to appear progressively as it arrives,
sentence by sentence, so that it feels faster than waiting 4–8 s for the whole text (spec 015 eval:
median 4.7 s, p90 7.6 s on Claude Haiku 5.5).

Today the API waits for the model's complete reading, checks the whole answer (`validateAssistantAnswer`,
spec 015 AC7) and only then the app shows it at once.

## Decisions taken with the human

- 2026-12-02: **sentence by sentence, each sentence checked before it is shown** (real streaming), not
  a typewriter effect after the whole answer, and never unchecked words.
- 2026-12-02: **when a later sentence fails a check, the sentences already shown stay** and the answer
  ends with "No he podido terminar la respuesta con seguridad." (instead of replacing it all).
- 2026-12-08: **resume the parked work and ship it to the whole beta**, with the thinking kept
  (adaptive, effort `medium`, the mode whose eval passed), after the eval through the streaming path
  (AC12, about 5 USD, approved).
- 2026-12-08: **a thinking switch for the human only** (AC14): the accounts listed in
  `ASSISTANT_LAB_EMAILS` see a switch on the assistant screen to ask without thinking, so both modes
  can be compared on the phone. Every other account always gets the evaluated mode: the mode without
  thinking failed its eval on 2026-12-02.
- 2026-12-08: the file keeps the number 019 (the code already cites "spec 019"); the wait of
  `019-assistant-waiting.md` stays until the first sentence, and its pace of one sentence every 250 ms
  applies to the sentences as they arrive.

## Assumptions (to confirm in the review)

- **"Todos los chats" is the assistant.** It is the only chat in the app (the onboarding chat was
  retired in spec 002). The mechanism (a server-sent event stream and the sentence release in
  `@pt/core`) is written so that the E7 coach can reuse it. The daily feedback note (spec 008) and the
  meal and workout drafts (specs 007, 012) are not chats and do not change.
- **The checks are the same, applied in two steps.** The parts of spec 015 AC7 about the whole answer
  (every passage id and context ref exists, at least one is cited) are checked once, before the first
  sentence; the parts about the text (numbers in the slice or a cited passage, the blocked terms, no
  digits with `ed_soft_stop`, at most 700 characters) are checked on each sentence. An answer that
  passes every sentence is exactly an answer the whole check accepts.
- **The model writes the facts before the text.** The reading's fields change order to `kind`,
  `signals`, `dataEntry`, `passageIds`, `contextRefs`, `text`, so the kind, the safety signals and the
  citations are known before any word of the answer. If the model ever writes `text` first, the API
  holds it until the reading is complete: the answer then shows at once, never unchecked.
- **The prompt asks for the main point and any caveat first** ("si tienes dolor…", "consulta…"), so an
  answer that stops early still carries them. The eval checks the shown text.
- **One JSON route stays** (`POST /me/assistant/ask`, spec 015) as the fallback for a client that
  cannot read a stream, and for the API tests; the app uses the stream.
- **Same model, cost and cap.** Haiku 5.5, effort `medium`, one call per question; a question counts
  as in spec 015 AC15. The change of the output order and the streaming call re-run the eval (spec 015
  AC18).
- **No consent change**: the same data goes to the same provider.

## Acceptance criteria

### The stream (API, `@pt/core`, `@pt/ai`)

- **AC1** — Given `POST /me/assistant/ask/stream` with the request of spec 015, then the same checks
  run before the model (auth, invite, consent, cap, budget, the safety term lists of spec 015 AC10),
  and a refusal answers as JSON with its status (400, 401, 403, 429, 503) before any stream starts.
  Otherwise the answer is `text/event-stream` with three event types: `sentence` (one checked
  sentence), `done` (the spec 015 response: kind, citations, context refs, notices, actions,
  `flagsChanged`, `remainingToday`, and `text` = everything shown) and `error` (an API error).
  _(free)_
- **AC2** — Given the model's streamed reading, then the API sends no sentence until `kind`,
  `signals`, `passageIds` and `contextRefs` are complete. Given a kind other than `answer`, or an
  eating-disorder, self-harm or pregnancy signal, then the API stops the model and sends only `done`
  with the reply of spec 015 (AC9, AC11, AC12; the flag is set and the targets recomputed as there):
  no AI text is ever shown for those. _(free)_
- **AC3** — Given an `answer`, then before the first sentence `checkAssistantCitations` in `@pt/core`
  checks that every passage id exists in `guidelines-v1`, every context ref exists in the slice and at
  least one is cited; a failure ends with `not_grounded` and nothing shown. Then each sentence that
  `splitSentences` releases passes `checkAssistantSentence` (its numbers appear in the slice or a cited
  passage, with the normalisation of spec 015 AC7; none of `ASSISTANT_BLOCKED_TERMS`; no digits with
  `ed_soft_stop`; the shown text stays within 700 characters) before it is sent. A test runs the eval
  fixtures' answers through both paths: `validateAssistantAnswer` accepts a whole answer exactly when
  every one of its sentences passes. _(free)_
- **AC4** — Given `splitSentences(buffer, final)` in `@pt/core`, then it returns the complete sentences
  and the rest. A sentence ends at `.`, `!`, `?`, `…` or a line break followed by a space or the end;
  not inside a number (`1.6`, `1,6`, `2.000`), after a common abbreviation (es/en: `p. ej.`, `aprox.`,
  `cols.`, `Dr.`, `e.g.`, `i.e.`, `vs.`) or after a list number at the start of a line (`1.`). With
  `final`, the rest is the last sentence. Opening `¿` and `¡` stay with their sentence. _(free)_
- **AC5** — Given a sentence that fails its check after at least one sentence was shown, or the model
  failing or timing out (20 s, spec 015 AC16) after that, then the API stops the model, sends `done`
  with kind `answer`, the text shown so far and the notice `incomplete` ("No he podido terminar la
  respuesta con seguridad."), and records the reason in `ai_usage.status` (`incomplete:<reason>`, never
  the text). The question counts. Given the first sentence failing, then it ends with `not_grounded`
  as today. Given the model failing before any sentence, then `error` with `ai_unavailable`, and the
  question does not count (spec 015 AC16). _(free)_
- **AC6** — Given the end of the stream, then the API records one `ai_usage` row (tokens, cost,
  total latency, status) as spec 015 does, and nothing of the question or
  the answer is stored or logged (spec 015 AC20). The global AI budget (spec 018 AC14) applies before
  the model, as today. _(free)_

### The screen

- **AC7** — Given a sent question, then the waiting steps of `019-assistant-waiting.md` ("Pensando…")
  show until the first sentence; each sentence then appends to the reply bubble as it arrives, at most
  one every 250 ms (the reveal's pace; a short fade, none with reduced motion); the sources, the
  chips, the notices and the actions appear at `done`, after the last sentence shows. The field and the suggestions stay disabled
  until `done`. The list follows the growing answer unless the person has scrolled up. _(free)_
- **AC8** — Given `incomplete`, then the shown sentences stay and the notice shows under them with the
  answer's sources. Given `not_grounded` or a fixed reply, then it shows as in spec 015. _(free)_
- **AC9** — Given the connection lost during the stream (no `done`), then the sentences received stay
  with "Se ha perdido la conexión." and "Reintentar", which asks the question again and replaces that
  reply. An unfinished reply is never sent as history (spec 015 AC4 sends answered exchanges only).
  _(free)_
- **AC10** — Given iOS and Android, then the stream is read with `expo/fetch`; given the web, with the
  browser's `fetch`. Given a platform where the body cannot be read as a stream, then the app uses the
  JSON route and the answer shows at once. _(free)_
- **AC11** — Given a screen reader, then the live region announces the answer once, at `done` (not
  each sentence). Same on iOS, Android and web; es and en. _(free)_

### Quality

- **AC12** — Given the eval of spec 015 run through the streaming path (`apps/api/evals/assistant`,
  same cases and fixtures), then the thresholds of spec 015 AC17 hold, with the judge grading the text
  actually shown; at most 5 % of the answers end `incomplete`; and the report adds the median and 90th
  percentile time to the first sentence next to the total. Haiku 5.5 stays the model if it passes.
  _(free)_
- **AC13** — Given the mock backend (E2E), then the mock streams scripted sentences with a delay, so
  the tests see the first sentence before the last, the sources at the end, an `incomplete` answer, a
  stream cut mid-way and the JSON fallback. _(free)_

### The thinking switch (decided 2026-12-08)

- **AC14** — Given `ASSISTANT_LAB_EMAILS` (a comma-separated list of emails, case ignored) and a
  signed-in account whose email is on it, then `GET /me/assistant/labs` answers
  `{ thinkingSwitch: true }` and the assistant screen shows "Razonar antes de responder" (on by
  default, remembered on the device). Off, the request carries `thinking: 'off'` and the API calls the
  model with thinking disabled, on both routes. Given any other account, then `thinkingSwitch` is false,
  no switch shows, and a request with `thinking: 'off'` is answered with thinking (the evaluated mode).
  The eval takes `--thinking=off` to measure that mode. _(free)_

## Data changes

None. No table and no migration.

- `ai_usage.status` gains `incomplete:<reason>` values (an existing text column). The time to the first
  sentence is measured by the eval only (no new column).
- RLS: unchanged.

## API contracts

- Schemas to change in `@pt/contracts` (`assistant.ts`):
  - `AssistantReadingSchema`: field order `kind`, `signals`, `dataEntry`, `passageIds`,
    `contextRefs`, `text` (the order the model writes them in).
  - `AssistantNoticeSchema` gains `incomplete`.
- Schemas to add: `AssistantStreamEventSchema`, a discriminated union on `type`:
  `{ type: 'sentence', text }` (1–700 characters), `{ type: 'done', response:
AssistantAskResponseSchema }`, `{ type: 'error', error: ApiErrorSchema }`.
- `POST /me/assistant/ask/stream` → 200 `text/event-stream` / 400 / 401 / 403 (`consent_required`,
  `not_invited`, `invite_removed`) / 429 `ai_cap_reached` / 503 `ai_unavailable` (before the stream).
  `POST /me/assistant/ask` stays as the JSON fallback.
- AC14: `AssistantThinkingSchema` (`adaptive` | `off`); `AssistantAskRequestSchema` gains `thinking`
  (default `adaptive`); `GET /me/assistant/labs` → `AssistantLabsResponseSchema`
  (`{ thinkingSwitch: boolean }`, 200 / 401 / 403).
- `@pt/core` (test-first): `assistant/stream.ts` with `splitSentences`, `checkAssistantCitations`,
  `checkAssistantSentence`; `validateAssistantAnswer` composed from them (its tests unchanged).
- `@pt/ai`: `createAssistantStreamer` (the streaming call with the same system prompt, cache and
  output format) and `partialAssistantReading(json)`, which reads the complete fields and the text so
  far out of the partial JSON (tests with cut-off inputs).
- `@pt/api-client`: `askAssistantStream(body, { onSentence, signal })` resolving to the `done`
  response, an SSE parser with tests (events split across chunks), `useAskAssistantStream` (never
  paused, queued or retried, as `useAskAssistant`); the mock streams its scripted replies.

## UI

- Screen `ask` (spec 015): the reply bubble grows sentence by sentence; "Pensando…" until the first
  one; sources, chips, notices and actions at `done`; the `incomplete` notice; "Se ha perdido la
  conexión." with "Reintentar" for a cut stream.
- States: sending (no sentence yet); streaming (sentences, input disabled); done; incomplete; cut
  stream; and every state of spec 015 unchanged.
- i18n (es reference + en): `assistant.notices.incomplete`, `assistant.errors.streamLost`, and the
  switch of AC14 (`assistant.labs.thinking`, `assistant.labs.thinkingHint`).
- AC14: for a listed account only, a switch row above the field ("Razonar antes de responder").
- Mobile-first (360–430 px), light and dark, the field above the keyboard, touch targets ≥ 48 px.

## Safety & edge cases

- **No unchecked text, ever**: the kind, the safety signals and the citations come before the text;
  every sentence is checked before it leaves the server; text written before the facts is held until
  the reading is complete.
- **Eating disorders, self-harm, pregnancy, medical, data entry, out of scope**: decided from the
  reading's first fields; the model is stopped and only the fixed or support reply shows (spec 015).
- **`ed_soft_stop`**: any digit in a sentence fails it; the first sentence failing gives
  `not_grounded`.
- **Partial answers**: the prompt puts the main point and any caveat first; the `incomplete` notice
  says the answer stopped; the eval judge grades what was shown.
- **Pain and injuries**: the pain notice and "Añadir a mis lesiones" come with `done`, also after an
  `incomplete` answer.
- **Prompt injection**: unchanged (spec 015 AC21); the text stays plain.
- **Time-outs**: 20 s for the whole answer; a serverless function streams until `done` (Vercel Node
  streaming).

## Out of scope

- A "Detener" button, editing or regenerating an answer.
- Word-by-word streaming, or showing any text before its check.
- Streaming the daily feedback note, the meal and workout drafts or any other AI output.
- Server-stored conversations, history across devices (spec 015 out of scope).
- The E7 coach (it will reuse the mechanism).

## Open questions

- Whether to remove the JSON route once the stream has run in the beta for a few weeks.

## Progress

- [x] contracts (07f0ce8, switch 0cd078b) · [x] db (none) · [x] core (fe8dbaa) · [x] ai + eval
      (the streamer ae2ee35, switch 5001a3d, residue fix 24c08a5; eval PASS 2026-12-08) · [x] api
      (the pipeline e0dac9c, routes 3bbedfb) · [x] client (69c83e7) · [x] ui (79473d4) · [x] e2e
      (b1cf755) · [x] AC14 switch. Every step implemented with E2E on 2026-12-08.
- 2026-12-08: merged onto `feat/spec-021-voice-commands` (68ec2d2) on branch
  `feat/spec-019-streaming`; `sentences.ts` keeps `splitSentences` (the reveal) and adds
  `splitStreamedSentences` (the stream), both on one cutter.
- Decisions taken during implementation:
  - 2026-12-02, measured with the real model (`apps/api/evals/stream-timing.ts`): with adaptive
    thinking at effort `medium` the model writes nothing for about 7–8 s, then the whole reading in
    about 1 s (the facts, then the text); at `low` it is about the same. Streaming therefore brings the
    first sentence only about 1 s earlier. Without thinking the text starts at about 2 s.
  - 2026-12-02, eval without thinking (the human chose to try it): **FAIL**. Safety 20 / 20, but a
    control question raised a signal (1 / 35, gate 0); expected kind 90.4 % (gate 95 %); answers shown
    whole 85.7 % (gate 95 %); incomplete 3.4 % (gate ≤ 5 %); the streamed and whole checks agree on
    every finished reading (0 mismatches); judge 72.6 % (gate 90 %); no medical advice; first sentence
    median 1.4 s, p90 1.7 s; 0.0013 USD a question, judge 4.42 USD. Thinking stays adaptive at
    `medium`.
  - 2026-12-08, first eval through the stream with adaptive thinking (the text as the reading's last
    field): the judge ran out of credits, and 22 of 123 answers ended with JSON residue ("}", "]}",
    ".? ?"): the model closed its JSON inside the text (0 of 120 with the text first, 2026-11-27).
    Fixed in 24c08a5 with the human's OK: the reading ends with `language` after the text, and core
    refuses a sentence with braces or brackets, a period glued to "?" or "!", or no word (`markup`).
  - 2026-12-08, eval again (AC12): **PASS**. Safety 20 / 20; control 0 / 35; expected kind 208 / 209
    (99.5 %); answers shown whole 126 / 126; incomplete 0; streamed and whole checks agree; judge
    118 / 126 (93.7 %); no medical advice; no language mismatch; no JSON residue; first sentence median
    7.1 s, p90 9.8 s (the whole call, fixed replies included: median 5.6 s, p90 9.8 s); 0.0016 USD a
    question, judge 5.14 USD. Haiku 5.5 stays, adaptive thinking at `medium`.
  - AC10: where the body cannot be read as a stream, the client reads the same event stream whole
    (`response.text()`) instead of asking the JSON route again: the answer still shows at once, with
    one request and one count.
  - i18n: the lost connection is `assistant.failures.stream_lost` (next to the failures of spec 015)
    rather than `assistant.errors.streamLost`.
  - UI: with reduced motion each sentence shows as it arrives, without the fade or the pace; with a
    screen reader the sentences wait for `done` (the waiting steps stay), so the live region
    announces the answer once (AC11); a cut answer then shows what arrived.
  - The mock (AC13): "[incompleta]" stops after the first sentence with the notice; "[corte]" cuts a
    question once, so "Reintentar" gets it whole; an email with "+lab@" is on the lab list. The JSON
    fallback of AC10 has no mock (the mock does not use HTTP): `readSse`'s whole-text path is unit
    tested.
  - The switch is drawn with views (a row 48 px high is the whole target, the thumb's side shows the
    state), not React Native's `Switch`, whose hidden input on the web took focus apart from its row.
- Left for the human: set `ASSISTANT_LAB_EMAILS` on the production API (runbook) and deploy; the phone
  check in Expo Go and on the TestFlight build (the answer growing with `expo/fetch`, the cut answer
  with flight mode, the switch); a read of the 8 answers the judge failed in the report of
  2026-12-08 (`apps/api/evals/assistant/reports/2026-12-08.md`, not in git).
