# 037 — Design system v2 and navigation

- Status: approved 2026-12-28, implemented; the phone check is left
- Phase: redesign, before E6 (`docs/plans/redesign-health-food.md`)
- Tier: free
- Mock-ups approved by the human on 2026-12-28: https://claude.ai/artifact/BScv8SN4i7aLUhnDgb1TTW (private)

## Problem / user story

As a user, I want a clear, modern app where the figures stand out and anything can be added from one
button, so that I read my day at a glance and log with one hand.

This spec changes the look of the whole app and how to move around it. What each tab contains changes
later: the food camera (038), Today as a panel (039), Salud (041) and Entreno (042).

## Acceptance criteria

All free.

**Look**

- **AC1** — Given the dark or the light theme, when any screen opens, then it uses the palette of the
  mock-ups: near-black or pale grey ground, cards without a border and with a 24 px radius, our green for
  actions. Every text and background pair keeps 4.5:1, checked by the tokens test.
- **AC2** — Each area has one colour (food green, training amber, sleep violet, recovery teal, heart pink,
  water blue), used only in icons and graphics, never as the only signal.
- **AC3** — Text uses Figtree, shipped inside the app. If it has not loaded after 2 s, or fails, the app
  opens with the system font. Large text (200 %) cuts nothing on the five main screens at 390 px.
- **AC4** — Main and secondary buttons are pills at least 48 px high; fields, chips, notices and sheets take
  the new radii and surfaces. "Sistema", "Claro" and "Oscuro" keep working, and "Sistema" stays the default.
- **AC5** — The calories of the day show as a ring with what is left, and the macros as bars with their
  grams, on Today and Comida. The ring has one sentence for screen readers. Past the target it says how
  much over in words, without red.

**Navigation**

- **AC6** — The bar shows Hoy, Comida, **+**, Entreno and Salud, floating over the content; the selected tab
  has a filled icon, a background and a bold label. The last row of every screen can scroll clear of it.
- **AC7** — The bar is glass where the system offers it (iOS 26) and opaque on Android, web, older iOS and
  with "Reduce Transparency" on.
- **AC8** — The bar hides while the keyboard is open. Undo toasts and records show above it.
- **AC9** — Salud takes the place of Progreso with everything it has today: review, insights, challenge,
  sleep, weight and achievements. Links that opened Progreso open it.
- **AC10** — Profile opens from the round button at the top right of the four tabs, as a screen with
  "Volver". Everything in it stays. Links and voice commands that opened Profile still do.
- **AC11** — Where the app means Apple's app, it says "Apple Salud", so it is not mistaken for the tab.

**The + button**

- **AC12** — **+** opens a sheet with "Foto de la comida" first, and "Buscar alimento", "Empezar entreno",
  "Registrar actividad", "Agua", "Peso" and "Decirlo con la voz". Each opens the flow that exists today and
  closing that flow returns to the tab the user was on.
- **AC13** — With a session in progress, "Empezar entreno" becomes "Continuar entreno" and opens it.
- **AC14** — The floating microphone goes away. A long press on **+** opens the voice command at once, and
  screen readers get it as an action of the button.
- **AC15** — The sheet closes with its button, a tap outside, the back gesture or Escape; the focus goes to
  its title on opening and back to **+** on closing.

## Data changes

None. RLS: unchanged.

## API contracts

None. No consent change.

## UI

- `@pt/ui`: palettes, `area` colours, radii (12, 18, 24, full), figure sizes; the contrast test covers the
  new pairs. Macro and chart colours get a dark and a light value.
- App components: `Card`, `Button`, `Notice`, `ChoiceGroup`, `TextField` and the other shared ones are
  restyled in place, so the screens change without editing each one. New: `TabBar`, `AddSheet`,
  `ScreenHeader`, `RoundButton`, `AreaIcon`, `RingGauge`, `MacroBar`.
- The other graphics of the mock-ups (tiles, load bar, sleep phases, month dots) are built with the first
  screen that uses them (039, 041, 042), not here.
- Routes: `/progress` keeps its path; `/profile` leaves the tabs and becomes a stacked screen; `/add` is the
  sheet. Test ids of tabs and buttons stay, so the E2E journeys keep proving the same behaviour.
- i18n: `tabs`, `add`, `progress.title`, `health.platform` and `health.source`, in es and en.
- States: the sheet works offline; a flow that needs a connection says so itself, as today.

## Safety & edge cases

- `ed_soft_stop`: no ring, no calories and no macros, as today; "Peso" is not in the **+** sheet, because the
  app does not invite to weigh in (`invitesWeighIn`).
- Pregnancy, minors and calorie floor: notices keep their place and text.
- 360 px wide phones: five items fit with their labels; with large text the labels may take two lines or the
  bar grows, never "…".
- Reduce Motion: the sheet and the ring appear without movement.
- Tablets and web: bar and content keep the 560 px cap, centred.

## Out of scope

- New data, new figures, or a different order of the cards on Today (039).
- The food camera and the new result screen (038); "Foto de la comida" opens the current photo step.
- Widgets, app icon, splash screen, onboarding steps and illustrations. They take the new tokens only.
- Native tabs of the system: they do not allow our **+** in the middle on the three platforms.

## Assumptions

- A long press for the voice keeps it one gesture away after its button leaves the screen (AC14).
- "Apple Salud" is clearer than renaming the tab, which the human approved as "Salud" (AC11).
- It ships by EAS Update to 0.3.0: `expo-font`, `expo-glass-effect` and `react-native-svg` are in that
  build. To confirm on the phone before publishing it to the testers.

## Open questions

None that block it. The human reads the copy of the **+** sheet on the phone.

## Progress

- [x] ui tokens · [x] shared components and font · [x] tab bar, Salud and Profile · [x] + sheet ·
      [x] ring and macros · [x] e2e (`navigation.spec.ts`) · [x] web check (390 dark and light, 360,
      1280) · [ ] phone check
- Decisions taken during implementation:
  - **D1** Figtree ships as one file per weight (500, 600, 700) from `@expo-google-fonts/figtree`. A font
    that arrives after the 2 s is not used until the next start, so a screen never mixes two fonts.
  - **D2** `TabHeader` replaces the planned `ScreenHeader`: only the four tabs need it. `Icon` draws every
    line icon, so `AreaIcon` was not needed; the sheet is the route `/add` and the macro bars stay inside
    `NutritionSummaryCard`.
  - **D3** The labels of the bar and the text inside the ring grow up to 1.3 times with large text, as the
    system's own bar does; both have a full name for screen readers. Everything else grows without a cap.
  - **D4** Fields and outlined rows keep a thin border: without it a field is not seen on its card. Notices
    lose their side line and keep their ground and their words.
  - **D5** The voice prompt still calls the tab "Progreso": changing a prompt needs its paid eval. Until
    then "abre Salud" may not be understood; "abre mi progreso" is.
- Left for the phone: the glass and "Reduce Transparency", the bar with the keyboard, 200 % text on the
  five main screens, the long press on **+**, VoiceOver's action on it, and a read of the copy.
