# 016 — Voice dictation on the device: the assistant and the sentence shortcuts

- Status: approved (2026-11-30)
- Phase: E5b (ADR 004), third of three specs: 014 weekly review (done), 015 questions assistant (done),
  016 (this one).
- Tier: free (beta). Nothing reaches a server and nothing costs money, so there is no cap.

## Problem / user story

As a user with busy hands, or who types slowly on the phone, I want to tap a microphone, say my
question, my meal or my workout, watch the words appear in the field, fix them and then send, so that I
ask and log faster, knowing that my voice never leaves my phone.

## Decisions taken with the human

- 2026-11-12 (ADR 004): the phone transcribes, the audio is never uploaded or stored, and only the text
  reaches Claude. Where on-device recognition is unavailable the microphone is hidden and keyboard
  dictation remains. A speech-to-text provider is the fallback and needs its own ADR.
- 2026-11-30: **one microphone component in three fields**: the assistant's question (spec 015), "Describe
  lo que has comido" (spec 007) and "Describe tu entreno" (spec 012).
- 2026-11-30: **tested on an iPhone with an EAS development build**; the human joins the Apple Developer
  Program. Android runs the same code; its phone check waits until an Android device is at hand.

## Assumptions (to confirm in the review)

- **Module: `expo-speech-recognition` 58.x** (community module by jamsch, versioned with the Expo SDK;
  58.0.2 published on 2026-11-29). It wraps `SFSpeechRecognizer` on iOS, `SpeechRecognizer` on Android
  and the browser's Web Speech API on the web, with an option to keep recognition on the device. Expo
  has no first-party speech-to-text module in SDK 58. It is the only new runtime dependency, plus
  `expo-dev-client` for the development build.
- **On the device only, checked by the app.** Recognition starts only after the app has confirmed that
  on-device recognition exists for the chosen language: on iOS the recognizer of that locale supports it;
  on Android 13 or later the on-device recognizer exists and the language is installed. Every start
  passes `requiresOnDeviceRecognition: true` and no recording option, so no audio file is written. The
  option alone is not trusted: the module applies it only "if the device supports it" and otherwise uses
  the network recognizer of Apple or Google, which ADR 004 rules out.
- **No microphone on the web.** The module's web side is the browser's Web Speech API, which in Chrome
  sends the audio to Google's servers, and the module does not wire the browser's on-device option. The
  web keeps the hint about the keyboard's or the system's dictation.
- **No microphone in Expo Go.** The native module is missing there, so the app checks for it and hides
  the button; every other feature keeps working in Expo Go, which stays the daily tool. Voice is tried in
  the development build only.
- **Tap to talk, then review; never send by voice.** A tap starts listening and the words appear in the
  field as they are recognized; a second tap, 3 seconds without new words or 60 seconds in total stop
  it. The text stays in the field, editable, and nothing is sent, drafted or logged until the user taps
  the field's own button. Reason: a misheard word must never send a question by itself, since a safety
  term sets the sticky `ed_soft_stop` (spec 015 AC11).
- **Language.** The app's language: Spanish uses the device's Spanish region when the recognizer
  supports it on the device (e.g. `es-MX`), otherwise `es-ES`; English the same way with `en-US` as the
  default. Punctuation is requested (`addsPunctuation`) where the platform supports it.
- **The transcript joins what is typed.** Text already in the field is kept and the transcript goes after
  it, separated by a space, so a user can type part and dictate the rest. The field's limit (500
  characters for the assistant and the workout, 300 for the meal) is never exceeded: listening stops at
  the limit and says so.
- **No consent change.** No new data leaves the device, so `CONSENT_VERSION` stays; the field's hint says
  that the voice is transcribed on the phone and not sent. The iOS permission texts (microphone, speech
  recognition) say the same, in Spanish and English.
- **Development build.** `eas.json` gets a `development` profile (development client, internal
  distribution); `app.json` gets the module's config plugin with the permission texts,
  `ios.bundleIdentifier` and `android.package`. The identifiers are an open decision of BLUEPRINT §10:
  the human chooses them before the first build (see Open questions). The human registers the iPhone
  (`eas device:create`) and runs the build (`eas build --profile development --platform ios`).
- **Existing permission switches.** `app.json` sets `microphonePermission: false` for `expo-audio` and
  `expo-image-picker` and `recordAudioAndroid: false` for `expo-camera` and `expo-audio`, which may
  remove the microphone permission the new plugin adds. They change so that the final Info.plist has
  `NSMicrophoneUsageDescription` and `NSSpeechRecognitionUsageDescription` and the Android manifest has
  `RECORD_AUDIO`, checked with `npx expo config --type introspect`.
- **Accuracy check instead of an eval.** There is no model and no money to spend, so the check is a
  human reading on the iPhone (AC12), in airplane mode, which also proves that recognition runs on the
  device.

## Acceptance criteria

### The microphone

- **AC1** — Given the assistant's field, "Describe lo que has comido" or "Describe tu entreno", on a phone
  where on-device recognition is available for the app's language, then a "Dictar" button (≥ 48 px, read
  as "Dictar con la voz; se transcribe en tu móvil") sits next to the field, and the hint says "Toca
  «Dictar»: tu voz se transcribe en tu móvil y no se envía." Where it is unavailable (web, Expo Go, an
  older phone, a language without on-device recognition), then there is no button and the hint about the
  keyboard's microphone stays as today. _(free)_
- **AC2** — Given the first tap, then the system asks for the microphone (and, on iOS, speech
  recognition) with our texts. Given a refusal, then a notice says "Para dictar, permite el micrófono en
  Ajustes" with "Abrir Ajustes", typing keeps working, and the app does not ask again by itself. _(free)_
- **AC3** — Given listening, then the button reads "Parar" with a level indicator that follows the voice,
  the keyboard closes, and the recognized words appear in the field as they come. A tap, 3 seconds
  without new words or 60 seconds stop it; leaving the screen, the app going to the background or an
  interruption (a call) stop it too, and the words so far stay in the field. Only one field listens at a
  time. _(free)_
- **AC4** — Given listening has stopped, then the text is in the field, editable, and a screen reader
  hears "Texto dictado: revísalo antes de enviarlo". Nothing is sent, drafted or logged until the user
  taps the field's own button ("Enviar", "Preparar borrador"). Text typed before is kept, the transcript
  goes after it with a space, and at the field's limit listening stops with "Has llegado al límite de
  caracteres". _(free)_
- **AC5** — Given no speech, a microphone failure or an unsupported language during listening, then it
  stops, the field keeps what it had, and a short notice says what happened ("No te he oído. Prueba otra
  vez.", "No he podido usar el micrófono."); nothing is sent and nothing crashes. _(free)_
- **AC6** — Given a field that cannot be edited (the assistant offline, at the daily cap or while a
  question is sending, spec 015 AC15 and AC16), then the button is disabled with it. Dictation itself
  needs no connection: in the meal and workout sentences the text can be dictated offline and waits for
  "Preparar borrador", which stays disabled offline as today. _(free)_
- **AC7** — Given Android 13 or later with the on-device recognizer but without the language installed,
  then the first tap explains "Para dictar sin enviar tu voz, tu móvil tiene que descargar el idioma una
  vez" with "Descargar", which opens the system download; once installed, the button dictates. Older
  Android versions get no button. _(free; checked on an Android phone later)_

### Privacy

- **AC8** — Given any recognition, then the app has checked on-device support for that language before
  starting, starts it with `requiresOnDeviceRecognition: true` and without any recording option, and
  only the text the user sends reaches the API, as typed text does (specs 007, 012, 015). A unit test
  checks the start options and that an unsupported language never starts. On the iPhone, the human
  dictates in airplane mode (AC12). _(free)_
- **AC9** — Given the iOS permission prompts, then they read (es) "Personal Trainer usa el micrófono solo
  mientras dictas, para escribir lo que dices." and "Personal Trainer convierte tu voz en texto en tu
  móvil; el audio no se envía ni se guarda.", with the English versions, and the store-facing privacy
  answers later (E9) say that no audio is collected. _(free)_

### Platforms and tests

- **AC10** — Given the web mock build (`web:mock`) with the E2E flag, then a fake recognizer (only in
  development builds, as the mock backend) shows the button and lets Playwright send words, silence,
  errors and a refusal, so the journeys of AC1 to AC6 run on the web. Without the flag, and in every
  production web build, there is no button. _(free)_
- **AC11** — Given `@pt/core`, then pure functions decide the availability (`voiceAvailability`: hidden,
  needs a download, available), the language (`recognitionLocale`) and the joined text
  (`appendTranscript`: the text, whether it was cut at the limit), with tests written first. _(free)_

### Accuracy (human check, replaces an eval)

- **AC12** — Given the development build on the iPhone in airplane mode, when the human dictates the 25
  sentences of "Accuracy check" below into the matching field (nothing is sent), then at least 20 of
  25 need one corrected word or none, and every number is right in at least 23 of 25 (digits or words
  both count). The result goes to "Progress". If Spanish fails, the speech-to-text provider ADR is
  written before anything else (ADR 004 fallback). _(free)_

## Accuracy check

Assistant (es): 1 "¿Por qué tengo este objetivo de calorías?" · 2 "¿Cuánta proteína necesito si
entreno cuatro días a la semana?" · 3 "¿Por qué ha cambiado mi sesión de hoy?" · 4 "¿Cuánto tengo que
descansar entre series de sentadilla?" · 5 "¿Es normal que mi peso suba medio kilo de un día para
otro?" · 6 "¿Qué dice mi revisión semanal sobre las calorías?" · 7 "He dormido cinco horas, ¿entreno
igual?" · 8 "¿Cuánta agua debería beber si salgo a correr?"

Meal (es): 9 "Dos huevos fritos, una tostada con aceite y un café con leche" · 10 "Un plato de lentejas
con chorizo y un yogur natural" · 11 "Doscientos gramos de pechuga de pollo con arroz y ensalada" · 12
"Un bocadillo de jamón serrano y una manzana" · 13 "Cien gramos de salmón al horno con patatas" · 14
"Un tazón de avena con leche, plátano y nueces"

Workout (es): 15 "Sentadilla cuatro series de ocho con ochenta kilos" · 16 "Press de banca tres series
de diez con sesenta kilos" · 17 "He corrido cuarenta y cinco minutos a ritmo suave" · 18 "Dominadas
tres series de seis y remo con mancuerna tres de doce" · 19 "Una hora de pádel por la tarde" · 20 "Peso
muerto cinco series de cinco con cien kilos"

English (app in English): 21 "Why is my calorie target lower this week?" · 22 "How much protein do I
need to build muscle?" · 23 "Two scrambled eggs, toast and an orange juice" · 24 "Bench press three
sets of eight at sixty kilos" · 25 "I ran five kilometres in thirty minutes"

## Data changes

None. No table, no column, no migration. RLS: unchanged.

## API contracts

None. No route, no schema in `@pt/contracts`: the transcript is the same text the three fields already
send (`AssistantAskRequestSchema`, the meal sentence and the workout sentence requests).

- `@pt/core` (test-first): `voice/` with `voiceAvailability`, `recognitionLocale`, `appendTranscript` and
  `VOICE_LIMITS` (60 s per take, 3 s of silence).
- `apps/app`: `lib/voice/recognizer.native.ts` (the module, the on-device checks, the start options),
  `lib/voice/recognizer.web.ts` (nothing, or the fake of AC10 in the mock build), a `useDictation` hook,
  a `DictateButton` component.
- Dependencies: `pnpm --filter @pt/app exec expo install expo-speech-recognition expo-dev-client`, then
  `pnpm --filter @pt/app run doctor`.

## UI

- `DictateButton` next to `AskField` (between the field and "Enviar"), and under the field of
  `MealTextInput` and of the workout sentence screen.
- States: hidden; idle ("Dictar"); asking for permission; listening ("Parar", level indicator, the
  words arriving in the field); stopped (text in the field, announced); refused (notice with "Abrir
  Ajustes"); download needed (Android); error notices (no speech, microphone failed, language not
  available); limit reached; disabled with the field.
- A light haptic at start and stop on the phone (`expo-haptics`, already installed).
- Mobile-first (360–430 px: the assistant row fits the field, "Dictar" and "Enviar" at 48 px), light and
  dark, the keyboard closed while listening.
- i18n (es reference + en): `voice.*` (dictate, dictateA11y, stop, stopA11y, listening, hint, ready,
  permissionDenied, openSettings, downloadNeeded, download, noSpeech, failed, languageUnavailable,
  limitReached) and the iOS permission texts in `apps/app/locales/{es,en}.json`.

## Safety & edge cases

- **Misheard words.** The text is always reviewed before it is sent; a dictated question goes through
  the same term lists and checks as a typed one (spec 015). A misheard safety term cannot set
  `ed_soft_stop` without the user seeing and sending it.
- **Numbers and units.** Recognizers write "ocho" or "8", "1,5" or "1.5", "80 kilos" or "80 kg"; the
  sentence parsers (specs 007, 012) and the assistant already take both. Nothing is converted: the
  transcript is plain text, and the units stay as the user said them.
- **Minors, low BMI, pregnancy, injuries.** No difference from typing: the same answers and drafts.
- **Screen readers.** VoiceOver or TalkBack speech can be picked up by the microphone: the button says
  its state, and the phone check tries dictation with VoiceOver on.
- **Interruptions.** A call, another app taking the microphone or a headset change stop listening and
  keep the text.
- **No audio kept.** No file, no upload, no log of the transcript besides what the user sends.

## Out of scope

- A speech-to-text provider (ADR 004 fallback, its own ADR), and voice on the web, including the
  browser's on-device option, until the module or the browsers make it reliable.
- Sending by voice, wake words, voice commands, hands-free logging of sets in the live session.
- Keeping audio, playing it back, voice replies (text-to-speech).
- The microphone in other fields (food search, injuries, notes).
- Apple's newer on-device speech API (`SpeechAnalyzer`), unless the module adopts it.
- TestFlight, store builds and production signing (launch, E9); the Android phone check (when a device
  is available).

## Open questions

- **Before the first build (human):** the iOS bundle identifier and the Android package (BLUEPRINT §10:
  "App name, bundle identifiers and store accounts"). They are hard to change once the app is on the
  stores; for the development build a reverse domain the human controls is enough, e.g.
  `com.<your-domain>.personaltrainer`.
- Whether iOS reports on-device support per locale through the module, or the app needs to try a start
  and treat a refusal as "unavailable": to check in the first development build (AC8 holds either way).

## Progress

- [x] contracts (none) · [x] db (none) · [x] core · [x] api (none) · [x] client (none) · [x] app config
      (module, dev client, eas.json, permissions) · [x] ui · [x] e2e · [ ] human: development build, phone
      check and accuracy check (AC12)
- Decisions taken during implementation:
  - Plan approved by the human (2026-11-30, "si, adelante"): core → app config (module, dev client,
    eas.json, permissions) → UI part 1 (recognizer, hook, button, assistant) → UI part 2 (meal and
    workout sentences) → e2e → close. No bundle identifier in `app.json` yet: `eas build` asks for it
    the first time and writes it.
  - iOS reports on-device support only for the recognizer of the device's own language
    (`supportsOnDeviceRecognition()` reads `SFSpeechRecognizer()`), so on iOS the button shows only when
    the device's language is the app's, and recognition uses the device's locale (e.g. `es-MX`).
  - Core (2026-11-30, `35ae2b2`): `voice/voice.ts` with `VOICE_LIMITS` (60 s, 3 s of silence, and
    6 s before the first word for "No te he oído"), `voiceAvailability`, `recognitionLocale` (Android
    prefers an installed model of the language, which counts as supported), `appendTranscript` (cut at
    the last whole word that fits, never inside the typed text) and `dictationShouldStop`.
  - App config (`dcc046f`): `expo-speech-recognition` 58.0.2 and `expo-dev-client` 58.0.22;
    `eas.json` with a `development` profile. `npx expo config --type introspect` showed that the
    `recordAudioAndroid: false` of `expo-camera` and `expo-audio` wrote `RECORD_AUDIO` with
    `tools:node="remove"` and that another plugin replaced the microphone text: the four `false`
    switches are gone, and the final Info.plist and manifest have our texts and `RECORD_AUDIO`. The
    plugin's Android package visibility includes `com.google.android.as` (the on-device service that
    lists installed models). With the development client installed, `expo start` would open the
    development build instead of Expo Go, so `dev`, `android`, `ios` and `dev:mock` pass `--go`;
    `dev:client` starts for the build.
  - UI (`689953d`, `09aa188`): the platform split follows the repo's pattern (`recognizer.ts` for the
    phones, `recognizer.web.ts`), not `.native.ts`. The native module is read with
    `requireOptionalNativeModule` (importing the package in Expo Go would throw). Both permissions are
    asked together (`requestPermissionsAsync`), as AC2 says. Module errors map to the notices:
    `no-speech`/`speech-timeout` → no speech; `language-not-supported`, `service-not-allowed` and
    `network` (it wanted the network) → language unavailable; `aborted` and `interrupted` end quietly
    with the words kept; the rest → microphone failed. A stop that never ends is closed after 2 s.
    "Dictar" sits under the field in the three screens (in the assistant, beside its hint, so the field
    and "Enviar" keep their width at 360 px). Verified on web with the fake at 390 px, light and dark.
  - E2E (`36e4ba6`, `apps/e2e/tests/voice.spec.ts`, four journeys): no button on the web without the
    fake; the words joining the typed text, the on-device options, the stop, nothing sent until "Enviar"
    (AC1, AC3, AC4, AC8, AC10); refused permission, a microphone failure, no speech, the silence stop,
    the 500-character limit, leaving the screen (AC2–AC5); the assistant offline and the meal sentence
    dictated offline (AC6); the Android download (AC7). The assistant, meal-draft and workout-sentence
    suites still pass.
  - Fix after the phone test (2026-12-10): the recognizer starts each segment with a capital, also one
    that continues the sentence after a pause ("Dos huevos Y una tostada"). Core lowers the first
    letter of a segment, or of the dictation after the typed text, when what comes before does not end
    in `.`, `?`, `!` or `…`; acronyms, the English "I" and a segment opening with "¿" or "¡" keep
    theirs. Accepted by the human: a name said right after a pause comes out lowercase. The human
    wants dictation like ChatGPT or Gemini (record, then a cloud model writes the whole text), which
    changes the 2026-11-12 decision: a new spec with its ADR.
- Left for the human:
  - Choose the iOS bundle identifier (Open questions), then `cd apps/app`, `npx eas-cli@latest
device:create` (register the iPhone), `npx eas-cli@latest build --profile development --platform
ios`, install it from the link, and run `pnpm --filter @pt/app dev:client` with the phone on the
    same network.
  - The phone check: the permission prompts in Spanish, the three fields, the keyboard and the button,
    VoiceOver on, a call during dictation, and Expo Go still opening the app without the button.
  - AC12: the 25 sentences of "Accuracy check" in airplane mode, turned on once the app has loaded
    (the development build gets its code from the computer); record the result here.
