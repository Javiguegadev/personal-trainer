# 019 — A clearer wait for the assistant, and the answer revealed sentence by sentence

- Status: done (2026-12-02; phone check pending)
- Phase: the beta without paywall (after spec 018; refines spec 015)
- Tier: free

## Problem / user story

As a beta tester, I want the questions assistant to show what it is doing while I wait and to reveal
its answer progressively, so that the 4–9 s it takes feels shorter than a static "Pensando…" followed by
a block of text.

## Decisions taken with the human

- 2026-12-02: the human asked for the answer to appear progressively "so it looks faster". The first
  version of this spec streamed the model's answer sentence by sentence, each sentence checked before it
  was shown. Measured with the real model: with adaptive thinking (effort `medium`) Claude Haiku 5.5
  writes nothing for about 7–8 s, then the whole reading in about 1 s, so streaming brings the first
  sentence only about 1 s earlier. Without thinking the first sentence came at 1.4 s (median), but the
  eval failed (judge 72.6 % against 90 %, expected kind 90.4 % against 95 %, one control question
  raised a safety signal).
- 2026-12-02: the human chose **a clearer wait instead**: status lines that change while the model
  works, and the finished answer revealed sentence by sentence with a short animation. **The streaming
  work is parked** on the branch `park/spec-019-streaming` (contracts, core sentence checks, the
  streamed model call, the streamed pipeline in the API, the timing script and both measurements), to
  revisit when a faster model or setting passes the eval.

## Assumptions (to confirm in the review)

- **No change to the API, the model, its prompt or its settings**, so no eval run: the answer is the
  one spec 015 checks whole, and the app only changes how it shows it.
- **The status lines describe what really happens**, in order: the API reads the person's data, then
  the model reads the guidelines and prepares the answer (which the app checks). They are timed in the
  app (the API sends no progress), so they are worded as a sequence, never as a percentage or a promise
  of time.
- **Only a newly received answer is revealed progressively**; the conversation restored from the
  device, the fixed replies and the support and crisis replies show at once (a safety message never
  waits for an animation).

## Acceptance criteria

- **AC1** — Given a sent question, then instead of the single "Pensando…" the reply shows a status line
  with a small activity indicator: "Leyendo tus datos…" at once, "Consultando las guías…" after 2 s and
  "Preparando la respuesta…" after 5 s, which stays until the reply arrives. Given reduced motion, the
  lines change without a transition. Screen readers hear "Pensando…" once, not every line. es and en.
  _(free)_
- **AC2** — Given a reply that arrives sooner (a support reply decided before the model, a fixed reply,
  a failure), then the lines stop there: none is skipped ahead or forced to finish. _(free)_
- **AC3** — Given a new `answer` reply, then its sentences appear one after another (a fade of about
  150 ms each, about 250 ms apart; the whole answer within 1.5 s), then the sources, the chips, the
  notices and the actions. A tap on the reply shows it all at once. Given reduced motion, it shows at
  once. The text is the same as spec 015's, cut into sentences by `splitSentences` in `@pt/core`
  (decimals, abbreviations and list numbers never cut a sentence; tested). _(free)_
- **AC4** — Given a `support` or `crisis` reply, a fixed reply (`no_source`, `not_grounded`,
  `pregnancy`, `medical`, `data_entry`, `out_of_scope`), a failure with "Reintentar", or the
  conversation restored from the device, then it shows at once, as today. _(free)_
- **AC5** — Given a screen reader, then the live region announces the whole answer once, when the reveal
  starts (not each sentence). The field and the suggestions stay disabled until the reply has arrived
  (not until the animation ends). Same on iOS, Android and web; light and dark; 360–430 px. _(free)_
- **AC6** — Given the mock backend (E2E), then a scripted delay lets the tests see the status lines
  change, the answer revealed sentence by sentence, the sources after it, a tap that shows it all, a
  support reply shown at once, and reduced motion showing the answer at once. _(free)_

## Data changes

None.

## API contracts

None. `@pt/core` gains `splitSentences(text)` (the sentence cutting of the parked work, without the
streaming parts) with tests.

## UI

- `AssistantMessage`: `AssistantWaiting` (the timed status lines with the indicator) replaces the
  sending row; `RevealedAnswer` (sentences with a fade, tap to complete) for a newly received answer.
- The screen marks the entry whose reply arrived in this session, so only it is revealed.
- i18n (es reference + en): `assistant.waiting.reading`, `assistant.waiting.guidelines`,
  `assistant.waiting.preparing`; `assistant.sending` stays for screen readers.
- Mobile-first, light and dark, touch targets unchanged.

## Safety & edge cases

- **Safety replies never wait**: support and crisis show at once (AC4).
- **Hidden numbers** (`ed_soft_stop`): the masked text of spec 017 is the one revealed.
- **Honest waiting copy**: the lines name real steps, in order, without times or percentages.
- **Reduced motion**: no fades, the answer at once; the status lines still change.
- **Offline and failures**: unchanged (spec 015 AC16).

## Out of scope

- Streaming the model's answer (parked on `park/spec-019-streaming`).
- Any change of the model, its effort or thinking, its prompt, or the API.
- A "Detener" button; progress sent by the API.

## Open questions

- None.

## Progress

- [x] core · [x] ui · [x] e2e (2026-12-02: core 74dffe6, UI 140f0a0, E2E e9ab3ec)
- Decisions taken during implementation:
  - The fade is on the answer as a whole (150 ms), not on each sentence: React Native cannot animate
    a span inside a paragraph, so the paragraph grows by a sentence (every 250 ms, the whole within
    1.5 s). An answer of one sentence shows at once.
  - The accessibility preferences are read once when the app starts (`hooks/useAccessibilityPrefs`),
    so the first render already knows them. react-native-web always reports a screen reader, so the
    web reads it as off (`lib/screenReader.web.ts`); the answer stays in a polite live region there.
  - The waiting line sits in a view labelled "Pensando…" whose text is hidden from screen readers, so
    the live region never repeats the steps.
  - The mock answers a question marked "[lento]" or "[slow]" in 6 s (AC6).
  - Checked: E2E of the assistant and the soft stop 8 / 8 (two new: the steps, the growing answer with
    its sources after it, the restored conversation whole; reduced motion whole, a support reply at
    once); Playwright MCP at 390 px, light and dark: the steps, the reveal, and a tap during the reveal
    showing the whole answer and its sources at once (the tap is timing-bound, so it is not an E2E).
  - Left for the human: the phone check in Expo Go (the steps, the reveal and the tap, VoiceOver and
    TalkBack announcing the answer once, "Reducir movimiento" showing it whole).
