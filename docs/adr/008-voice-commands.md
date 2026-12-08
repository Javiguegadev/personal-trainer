# ADR 008: Voice commands on the phone, with a summary to confirm

- Status: accepted
- Date: 2026-12-04
- Amends: ADR 004 decisions 1 (touch first) and 4 (the chat does not log)

## Context

ADR 004 made taps the primary input and kept sentences and photos as shortcuts inside each feature.
Spec 016 added on-device dictation to three text fields. On 2026-12-04 the human asked for the app to be
used mainly by voice on the phone: one microphone button on the main screens, through which the user
logs, plans and changes meals, workouts, recipes, the routine and "Mi semana" by saying what they did
or will do, with a summary to confirm by voice or with a button, and with sensitive actions reduced to
opening their screen.

## Decision

1. **Voice is a first-class input on the phone**, next to taps: a floating microphone button on the tab
   screens sends one command (spec 021). Where on-device recognition is missing, the same button takes
   a typed command.
2. **Nothing is written without a confirmation.** A command becomes a summary of operations, each
   editable with the existing editors; the user confirms with a tap or a short "sí", and one undo
   reverts the whole command. This is ADR 004's "editable draft" for a command.
3. **Taps stay complete.** Every operation a command can do can still be done by touch; no feature is
   voice-only.
4. **The AI chooses, the code computes.** The model returns operations with catalog or item IDs and
   quantities; `@pt/core` validates them and computes every number; the existing write paths store them.
5. **Sensitive actions are never commands.** Account, privacy, consent, email, safety and numbers
   settings, and professional links are only opened as screens.
6. **The audio stays on the phone** (ADR 004 decision 5): the phone transcribes, the text and the tool
   results reach Claude, and the spoken summary uses the device's own voice.
7. **The questions assistant still does not log.** A question said to the button opens the assistant
   with the text, and the user sends it there.

## Consequences

- BLUEPRINT principle 2 and the feature map change; spec 015 AC9's fixed reply points to the button.
- A new consent version: commands send the user's recent and planned item labels and a summary of the
  routine and the week, not only the sentence.
- One endpoint with tools over the user's data needs an eval with every operation kind, navigation and
  sensitive requests (no sensitive operation ever), a daily cap and the global AI budget.
- The transcript is sent by itself after a silence (spec 016 needed a tap), because nothing is saved
  before the confirmation; a misheard safety term can still raise `ed_soft_stop`, with spec 017's way
  out (to confirm with the professional review).
