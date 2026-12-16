# 022 — Professional accounts: nutritionists and trainers who propose plans, routines and targets

- Status: approved (2026-12-04)
- Phase: E11 Professionals, a new stage (BLUEPRINT §7), after the beta (backlog of 2026-12-04). Implemented in two parts: (a) accounts, links and the read-only client view; (b) proposals.
- Tier: free in the beta (approved professionals, limited clients); a paid professional plan after
  payments (E6), out of this spec.

## Problem / user story

As a dietitian-nutritionist or a personal trainer, I want to follow my clients' logs and propose their
meal plan, their routine and their targets in the app they already use, so that I work with real data
instead of screenshots. As a user, I want to give my professional access to exactly what they need,
accept or reject each change they propose, and take the access back whenever I want.

## Decisions taken with the human

- 2026-12-04 (backlog): nutritionists, personal trainers or both can request a professional account;
  with each user's prior consent, a new screen gives them control over that user's nutrition plan,
  training plan or both.
- 2026-12-04: **a professional's change is a proposal** that the client accepts or rejects, as the
  weekly review's proposals (spec 014); nothing changes until the client accepts.
- 2026-12-04: **scope: the plan, the routine and the targets** (kcal and macros), the targets always
  within the safety rules of `@pt/core`.
- 2026-12-04: **spec approved as written**: a professional is a user first, and no targets can be
  proposed under `ed_soft_stop` or a pregnancy until the professional review says otherwise.

## Assumptions (approved with the spec)

- **A professional is a user first.** Any signed-in, onboarded user can request a professional account
  from "Perfil"; the professional side is added to their account. Accounts with only the professional
  side (no personal profile) are left out.
- **Checked by hand.** The request names the profession (dietitian-nutritionist, personal trainer, or
  both), the full name, the registering body and number when there is one (a dietitian-nutritionist in
  Spain belongs to a regional college; trainers' qualifications vary) and the country (Spain in the
  beta). The human checks it against the public registers and approves, rejects or suspends it with a
  script (`pro:review`), as with beta invites. No document upload.
- **The client starts the link.** The client creates a one-time code (8 characters, valid 24 hours)
  and gives it to the professional; the professional enters it; the client then sees who asked (name,
  profession, number, verified) and accepts with the scope (nutrition, training or both, within the
  professional's professions) and an explicit consent. A code alone never grants access.
- **One professional per scope.** A client has at most one active link for nutrition and one for
  training (one professional may hold both), so two nutritionists never propose against each other.
- **What each scope reads** (minimization, shown to the client before accepting):
  - nutrition: sex, age, height, the weight series and trend, the goal, the diet, allergies and
    dislikes, the targets and how they are computed, the food log, the plan's meals, the user's own
    foods and recipes, the weekly review, the sleep and stress of the check-ins;
  - training: sex, age, the training focus and experience, injuries, "Mi semana" (work and
    activities), the routine, workouts, activities and records, the plan's sessions, the check-ins and
    the day readiness;
  - never: the email, the assistant's questions, the AI memory, the account and privacy settings, the
    other scope's data.
- **What each scope proposes:** nutrition proposes planned meals and the targets; training proposes
  planned sessions and activities and the routine. "Mi semana" is the client's life and stays theirs.
- **Beta limits:** 15 active clients per professional, 5 pending proposals per link, a note of up to
  500 characters per proposal. Clients under 18 cannot link (open question for the lawyer).
- **Consent changes:** the general consent text names professionals (version after spec 021's, e.g.
  `2026-12-v13`), and each link records its own explicit consent with that version.

## Acceptance criteria

### Part (a): accounts and links

- **AC1** — Given an onboarded user, when they open Perfil → "Soy nutricionista o entrenador" and send
  the form (professions, full name, registering body and number, country), then `POST /me/professional`
  stores a request `pending` and the screen says it will be checked by hand. A second request while one
  is pending or approved answers 409. _(free)_
- **AC2** — Given the human runs `pnpm --filter @pt/db pro:review approve <email>` (or `reject <email>
<reason>`, `suspend <email>`), then the status changes; an approved professional sees "Panel
  profesional" in Perfil; a rejected one sees the reason and can send a new request; a suspended one
  loses access to every client at once (their API calls answer 403 `professional_suspended`). _(free)_
- **AC3** — Given a client in Perfil → "Mis profesionales" → "Dar acceso a un profesional", then
  `POST /me/pro-links/codes` gives a code of 8 characters (no confusable letters), single use, valid 24
  hours, shown with "Compártelo solo con tu profesional"; creating a new code voids the previous one.
  _(free)_
- **AC4** — Given an approved professional in "Panel profesional" → "Añadir cliente", when they enter a
  valid code and a private label for the client ("María L."), then `POST /pro/links` creates a link
  `pending` and the professional sees "Esperando a que acepte". An unknown, used or expired code answers
  404 alike; 10 wrong codes in an hour answer 429. _(free)_
- **AC5** — Given a pending link, then the client sees on Today and in "Mis profesionales" who asked
  (name, profession, registering body and number, "Verificado por Personal Trainer"), chooses the scope
  within the professional's professions, reads what that scope can see and propose (the lists of the
  Assumptions) and accepts with an explicit checkbox; `POST /me/pro-links/{id}/accept` stores the scope,
  the consent version and the time. "Rechazar" deletes the link. A pending link expires after 7 days.
  _(free)_
- **AC6** — Given an active link, then the client can change the scope (`PUT /me/pro-links/{id}`) or
  revoke it (`DELETE /me/pro-links/{id}`) at any time; revoking takes effect on the next request of the
  professional (404), withdraws the pending proposals and keeps everything already accepted as the
  client's own data. The professional can end the link too (`DELETE /pro/links/{id}`). _(free)_
- **AC7** — Given a scope already held by another active link, then accepting a new link for it asks
  the client to end the old one first. Given 15 active clients, then a professional's 16th link answers
  409 `client_limit`. _(free)_
- **AC8** — Given an active link, then "Panel profesional" lists the clients (label, scope, last log
  day) and a client's screen shows, read only and within the scope: the week view of spec 010 with the
  plan and the logs, each day's detail, the weight trend, the targets and how they are computed, the
  routine and the records, and the check-ins. Data outside the scope is never sent by the API
  (`GET /pro/clients/{clientId}/overview?from&to` and `GET /pro/clients/{clientId}/day/{date}`).
  _(free)_
- **AC9** — Given a professional's read, then the link's `last_viewed_at` is updated (at most once an
  hour) and the client sees "Vio tus datos por última vez: hoy, 10:42" in "Mis profesionales", with the
  history of the link (requested, accepted, scope changed, proposals sent and decided, revoked).
  _(free)_
- **AC10** — Given a client with `ed_soft_stop`, then the professional sees "Este cliente no ve cifras"
  and every number keeps being hidden on the client's side; given a client who becomes 18 after a minor
  profile, nothing changes (minors cannot link, AC22). _(free)_

### Part (b): proposals

- **AC11** — Given an active nutrition link, when the professional fills days of the plan horizon (spec
  013: today to 3 weeks ahead) with meals, using the planner's own editors in "proposal mode" (search,
  recents of the client's foods, portions), and sends with an optional note, then
  `POST /pro/clients/{clientId}/proposals` stores a `plan` proposal `pending`. A training link does the
  same with sessions (routine sessions, templates, exercises) and activities. _(free)_
- **AC12** — Given an active training link, when the professional edits a copy of the client's routine
  (spec 010 editor: sessions, exercises, sets, reps, rest, rotation) and sends it, then a `routine`
  proposal is stored, checked by the routine rules of spec 010. _(free)_
- **AC13** — Given an active nutrition link, when the professional sets kcal, protein, carbohydrates and
  fat and sends them with a note, then a `targets` proposal is stored only if `core` accepts it: kcal
  at or above the calorie floor and the BMR (as `targets-v4`), within the maximum deficit and surplus of
  the client's goal, protein within the app's bounds, fat at or above the minimum share, and the macros'
  energy within 5 % of the kcal. Otherwise 400 with the rule broken, shown next to the field. Given a
  client with `ed_soft_stop`, pregnancy or no numeric targets, then targets cannot be proposed (400
  `targets_not_allowed`; open question for the professional review). _(free)_
- **AC14** — Given a pending proposal, then the client sees it on Today ("Ana, tu nutricionista, te
  propone un plan para 5 días") and in "Mis profesionales", opens it and sees the note and the change:
  the days with their meals or sessions (without numbers under `ed_soft_stop`), the routine before and
  after, or the targets before and after. _(free)_
- **AC15** — Given "Aceptar" on a `plan` proposal, then the API checks it again with `core` and applies
  it through the planner's writes: when those days already have planned items, the client chooses
  "Sustituir lo planificado" or "Añadir" (spec 013's replace confirmation); the new planned items carry
  the proposal id ("Propuesto por Ana"). A proposal whose days have passed is `expired` and cannot be
  accepted. _(free)_
- **AC16** — Given "Aceptar" on a `routine` proposal, then it replaces the client's routine as "Mi
  rutina" does (spec 010, the rotation kept when the sessions keep their ids); given a routine changed by
  the client after the proposal was sent, then accepting answers 409 `stale` and the client sees
  "Tu rutina ha cambiado desde la propuesta". _(free)_
- **AC17** — Given "Aceptar" on a `targets` proposal, then the API checks it again and stores it as the
  client's target override; Today, the Food tab and every feature use the override instead of the
  computed targets, with "Objetivos de Ana (tu nutricionista)" and "Volver a mis objetivos calculados"
  (`DELETE /me/target-override`). While an override is active, the weekly review (spec 014) proposes no
  kcal change and says that the professional manages the targets. Revoking the link keeps the override
  until the client removes it, and says so. _(free)_
- **AC18** — Given "Rechazar", then the proposal is `rejected` with an optional reason the professional
  sees. A professional can withdraw a pending proposal. Pending `routine` and `targets` proposals expire
  after 14 days. Every decision is recorded in the link's history (AC9). _(free)_

### Privacy, data and limits

- **AC19** — Given "Descargar mis datos", then a client's export has their links (professional's name,
  profession, scope, dates, consent version), the link history, the proposals with their content and
  decision, and the target override; a professional's export has their professional profile, their
  links (labels, scopes, dates) and the proposals they sent, and no client health data. _(free)_
- **AC20** — Given "Borrar mi cuenta", then a client's links, codes, proposals and override are deleted;
  a professional's profile, links and pending proposals are deleted, and the proposals their clients
  accepted stay in the clients' data without the professional's id. The schema-driven tests cover the new
  tables. _(free)_
- **AC21** — Given any `/pro/*` route, then the API checks, on every request, that the caller is an
  approved, not suspended professional, that the link is active and that the data or proposal is within
  its scope; otherwise 403 (not a professional) or 404 (no such client for them), never a hint that the
  client exists. Row-level security never gives a professional access to a client's tables. _(free)_
- **AC22** — Given a client under 18 (`teen_limited`), then "Mis profesionales" says that linking a
  professional needs to be an adult, and no code can be created. _(free)_

## Data changes

| Table                 | Column                                | Type                                                                      | Notes                                          |
| --------------------- | ------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------- |
| professional_profiles | user_id                               | uuid PK FK auth user `on delete cascade`                                  |                                                |
|                       | professions                           | text[] (`nutrition`, `training`), 1–2                                     |                                                |
|                       | full_name, registry_body, registry_no | text, text null, text null                                                |                                                |
|                       | country                               | char(2)                                                                   | `ES` in the beta                               |
|                       | status, status_reason                 | enum `pro_status` (`pending`, `approved`, `rejected`, `suspended`), text  |                                                |
|                       | requested_at, reviewed_at             | timestamptz                                                               |                                                |
| pro_link_codes        | client_id, code_hash, expires_at      | uuid PK FK, text, timestamptz                                             | one live code per client; the code is hashed   |
| pro_links             | id                                    | uuid PK                                                                   |                                                |
|                       | client_id, pro_id                     | uuid FK `on delete cascade`                                               | unique (client_id, pro_id)                     |
|                       | scopes                                | text[] (`nutrition`, `training`)                                          | one active link per client and scope (trigger) |
|                       | status                                | enum `pro_link_status` (`pending`, `active`, `ended`)                     |                                                |
|                       | client_label                          | text (1–40)                                                               | the professional's private label               |
|                       | consent_version, accepted_at          | text, timestamptz                                                         |                                                |
|                       | last_viewed_at, ended_at, ended_by    | timestamptz, timestamptz, text (`client`, `pro`, `system`)                |                                                |
| pro_link_events       | id, link_id, kind, at, detail         | uuid, uuid FK cascade, text, timestamptz, jsonb                           | the history of AC9                             |
| pro_proposals         | id, link_id, client_id, pro_id        | uuid PK, uuid FK cascade, uuid FK cascade, uuid FK `on delete set null`   |                                                |
|                       | kind                                  | enum (`plan`, `routine`, `targets`)                                       |                                                |
|                       | payload                               | jsonb (validated by `ProProposalPayloadSchema`)                           |                                                |
|                       | note, status, decided_at, reason      | text, enum (`pending`, `accepted`, `rejected`, `withdrawn`, `expired`), … |                                                |
| target_overrides      | user_id                               | uuid PK FK cascade                                                        | the client                                     |
|                       | kcal, protein_g, carbs_g, fat_g       | numeric                                                                   | checked by `core` when stored and when read    |
|                       | proposal_id, set_at                   | uuid FK `on delete set null`, timestamptz                                 |                                                |
| planned_meal_items    | proposal_id                           | uuid null FK `on delete set null`                                         | "Propuesto por …" (AC15)                       |
| planned_workouts      | proposal_id                           | uuid null FK `on delete set null`                                         |                                                |

RLS: every new table has RLS on, with read policies only (a professional reads their own profile, links
and proposals; a client reads the links, proposals and override where they are the client); no write
policies (every write goes through the API). No policy on the existing health tables changes: a
professional reads a client's data only through the API, which checks the link and its scope.

## API contracts

- Schemas to add to `@pt/contracts` (`professional.ts`): `PRO_LIMITS` (codes, clients, pending
  proposals, note, expiries, attempts), `ProfessionSchema`, `ProfessionalRequestSchema`,
  `ProfessionalProfileSchema`, `ProLinkCodeResponseSchema`, `ProLinkRedeemRequestSchema`,
  `ProLinkSchema` (client and professional views), `ProLinkAcceptRequestSchema`, `ProLinkEventSchema`,
  `ProClientOverviewSchema` (scope-filtered: profile basics, targets, weight series, days with logs and
  plan, routine, records, check-ins), `ProProposalPayloadSchema` (by `kind`: `plan` {meal items,
  workouts, activities}, `routine` {the program}, `targets` {kcal, macros}), `ProProposalSchema`,
  `ProposalDecisionRequestSchema` (`replacePlanned` for plans, an optional reason), `TargetOverrideSchema`;
  `MeResponseSchema` gains the override and the professional status; error codes `professional_pending`,
  `professional_suspended`, `client_limit`, `scope_taken`, `targets_not_allowed`, `stale`.
- Client: `POST /me/professional` → 200 / 400 / 401 / 403 / 409 · `GET /me/professional` → 200 / 401 /
  403 · `POST /me/pro-links/codes` → 200 / 401 / 403 (minor) · `GET /me/pro-links` → 200 / 401 / 403 ·
  `POST /me/pro-links/{id}/accept` → 200 / 400 / 401 / 403 / 404 / 409 (`scope_taken`) ·
  `PUT /me/pro-links/{id}` → 200 / 400 / 401 / 403 / 404 / 409 · `DELETE /me/pro-links/{id}` → 200 /
  401 / 403 / 404 · `GET /me/proposals` → 200 / 401 / 403 · `POST /me/proposals/{id}/accept` → 200 /
  400 / 401 / 403 / 404 / 409 (`stale`, not pending, expired) · `POST /me/proposals/{id}/reject` → 200 /
  401 / 403 / 404 / 409 · `DELETE /me/target-override` → 200 / 401 / 403.
- Professional: `POST /pro/links` → 200 / 400 / 401 / 403 / 404 / 409 (`client_limit`) / 429 ·
  `GET /pro/clients` → 200 / 401 / 403 · `GET /pro/clients/{clientId}/overview?from&to` → 200 / 400 /
  401 / 403 / 404 · `GET /pro/clients/{clientId}/day/{date}` → 200 / 401 / 403 / 404 ·
  `POST /pro/clients/{clientId}/proposals` → 200 / 400 / 401 / 403 / 404 / 409 (too many pending) ·
  `GET /pro/clients/{clientId}/proposals` → 200 / 401 / 403 / 404 · `DELETE /pro/proposals/{id}` → 200 /
  401 / 403 / 404 / 409 · `PUT /pro/links/{id}` (label) and `DELETE /pro/links/{id}` → 200 / 401 / 403 / 404.
- Every route needs the current consent. Every `/pro/*` route: happy path, 401, 403 (not a
  professional, pending, suspended) and 404 (other professional's client, ended link, data out of scope)
  tests.
- `@pt/core`: `checkTargetOverride` (AC13), `scopeAllows(scopes, kind)`, `proposalExpired`,
  `routineProposalStale`, `effectiveTargets(computed, override)` used everywhere targets are read.
- `@pt/db`: migration with the tables above, the enums, the scope trigger and the RLS; script
  `pro:review list | approve <email> | reject <email> <reason> | suspend <email>`.

## UI

- Client: Perfil → "Mis profesionales" (empty state with "Dar acceso a un profesional"; the code with
  its expiry and "Compartir"; pending request with scope choice, the lists of what is shared and the
  consent checkbox; active links with scope, last view, history, "Cambiar acceso" and "Quitar acceso");
  a proposal card on Today; the proposal screen (note, before and after, "Aceptar" / "Rechazar", the
  replace-or-add choice); the targets card's "Objetivos de Ana" line and "Volver a mis objetivos
  calculados".
- Professional: Perfil → "Soy nutricionista o entrenador" (form, pending, rejected with reason);
  "Panel profesional" (clients list with empty state and "Añadir cliente", code entry with the label);
  a client's screen (week view and day detail read only, weight, targets, routine, records, check-ins,
  proposals and their status); the planner, routine and targets editors in proposal mode with "Enviar
  propuesta" and the note.
- Works on the phone and on the web; the professional's screens cap their width on large screens and
  are checked at 1280 px too. Light and dark, touch targets of at least 44 px.
- i18n (es reference + en): `pro.*` (request, review states, panel, codes, links, scopes and their
  lists, history, proposals, targets override), the consent text, the new error codes.

## Safety & edge cases

- **The client decides.** Nothing a professional does changes the client's data until the client
  accepts; every accepted change can be edited or undone afterwards with the existing screens, and the
  override can be removed at once.
- **Targets** proposed by a professional pass the same rules as computed ones (calorie floor, BMR,
  maximum deficit and surplus, macro bounds), checked when proposed, when accepted and when read; a
  later profile change that makes an override unsafe (a lower weight, pregnancy, `ed_soft_stop`)
  suspends it and returns to the computed targets with a notice (D37: when read, only the safety
  rules).
- **Plans and allergies:** the catalog carries no allergen or diet data, and core cannot check a
  proposed food against the client's allergies (free text). The professional's composer shows the
  client's allergies and diet next to the search, and the client's proposal screen shows them with
  each day's planned kcal against the targets in use (without numbers under `ed_soft_stop`): the
  client decides with them in view (domain review of part b).
- **`ed_soft_stop`:** the client still sees no numbers, plans without kcal; targets cannot be proposed
  (open question). The professional is told, so that the care happens outside the app.
- **Injuries:** the trainer sees them and a routine proposal is checked by spec 010's rules; the app
  keeps its "see a professional" line for injuries.
- **Minors:** cannot link (AC22). **Pregnancy:** no numeric targets, so no targets proposals (open
  question); plans and routines can be proposed.
- **Identity and abuse:** professionals are checked by hand; a suspension cuts every access at once;
  codes are single use, short-lived, hashed and rate limited; reads are recorded on the link; 15 clients
  per professional in the beta.
- **Medical and legal:** the app shows the professional's verified identity; it does not vouch for
  their advice. The professional terms say they act under their own professional duties.
- **Dates:** proposals are dated in the client's days (day start of spec 010); a plan proposal for days
  that have passed expires.

## Out of scope

- Messages or chat between client and professional (the proposal's note is the only text).
- Push or email notifications of proposals (E8); payments and the professional plan (E6).
- Clinics, teams, assistants of a professional, more than one professional per scope.
- Accounts with only the professional side, document uploads, automatic register checks.
- A professional editing the client's logs, "Mi semana", the profile or the safety flags; seeing the
  assistant's questions or the AI memory.
- AI help for professionals (drafting plans, E7), shared plan templates, a professional directory or
  search.
- Countries other than Spain.

## Open questions

- Lawyer: the professional's role under the GDPR (independent controller for their practice, the app as
  processor or as controller of the link), the professional terms, and whether clients aged 16–17 could
  link with parental consent.
- Professional review: whether a dietitian treating a client with `ed_soft_stop` or a pregnancy may
  propose targets (today: no); the minimum fat share and the protein bounds for overrides.
- The registers the human checks for each profession (the colleges of dietitian-nutritionists; for
  trainers, which qualifications count).
- Pricing of the professional plan, and whether linked clients need anything (decided with E6).
- Order against spec 021: both raise `CONSENT_VERSION`; whichever ships second takes the next version.

## Progress

- Part (a): [x] contracts · [x] db (migration `0019` applied on dev, script `pro:review`) · [x] core · [x] api (the dev-DB test covers the store and the deletion with two accounts) · [x] client · [x] ui (the request, "Mis profesionales" and the Today card, "Panel profesional", the client's screen and day) · [x] e2e (`apps/e2e/tests/professional.spec.ts`)
- Part (b): [x] contracts · [x] db (migrations `0020` and `0021` applied on dev) · [x] core · [x] api (the dev-DB test covers the proposals of both sides, the override, the export and the deletion) · [x] client (mock DB `pt.mock-db.v15`) · [x] ui (the client's proposals; the override and "Propuesto por"; the professional's proposals and the targets form; the plan composer; the routine in proposal mode) · [x] e2e (`apps/e2e/tests/proposals.spec.ts`)
- Plan of part (a) approved on 2026-12-08 on `feat/spec-022-professional-accounts`: one commit per step
  above (the ui in four: the request, "Mis profesionales" and the Today card, "Panel profesional", the
  client's screen); part (b) gets its own plan once part (a) is done.
- Decisions taken during implementation:
  - D1. "One active link per client and scope" is two partial unique indexes on `pro_links` (`client_id`
    where active and the scopes hold `nutrition`, and the same for `training`), generated by Drizzle,
    instead of a trigger: the migration needs no hand-written SQL.
  - D2. The 10 wrong codes an hour of AC4 are counted in the database (on the professional's profile),
    not in memory: every serverless instance has its own memory, and it is a security limit.
  - D3. Expiries (the code after 24 h, a pending link after 7 days) are checked when read; no job.
  - D4. The code is kept as its SHA-256 hash, shown once when created; "Mis profesionales" then shows
    only its expiry.
  - D5. The overview and the day of a client carry the same shapes as the client's own reads (food log,
    plan, workouts, weights, check-ins, routine, records, review), split by scope, so the client's
    screen reuses the week view and the day detail.
  - D6. Error codes added to the spec's: `not_professional` (no professional side, or rejected),
    `professional_exists` (AC1's 409) and `adult_only` (AC22's 403).
  - D7 (user's answer 2026-12-08, AC10). Under `ed_soft_stop` the professional still sees the client's
    numbers, with "Este cliente no ve cifras"; only the client's side hides them.
  - D8. Consent `2026-12-v13`: the point on where the data is kept now says that a verified
    nutritionist or trainer the user gives access sees only the scope allowed, never the email, the
    assistant's questions or what the app knows, and only proposes changes. `CONSENT_VERSION` moved to
    `consent-version.ts` so that `professional.ts` can use it without an import cycle.
  - D9. One open link per client and professional (a partial unique index where the status is not
    `ended`) instead of a plain unique pair: an ended link stays for the history and the export, and
    the same two people can link again later.
  - D10. `pro:review` moves only from the statuses that make sense: approve a pending or suspended
    request, reject a pending one (with a reason, required), suspend a pending or approved one. A
    rejected professional sends a new request.
  - D11. Core of part (a) in `packages/core/src/professional/professional.ts`: the code (drawn from an
    injected secure randomness, normalized as typed, shown as `ABCD-EFGH`), the expiries, the wrong
    codes window, the scopes (`scopeAllows`, `scopesWithinProfessions`, `scopesTaken`), `proAccess`
    (the 403 code of every `/pro/*` route), `canLinkProfessional` (adults only), the view record and
    the weight series' first day. A client's day for the professional is read in `Europe/Madrid` with
    the client's day start (Spain only in the beta). `numbersHidden` reuses `showsFoodNumbers`.
  - D12. Perfil reads the professional side with `GET /me/professional`; `MeResponse` gains only the
    target override, in part (b).
  - D13. A code of a client who already has an open link with the same professional returns that link
    (the code is used). A pending link past its 7 days is ended by the system when the pair links
    again; otherwise it is only hidden when read (D3).
  - D14. At the client limit (409) the code is kept, so the professional can free a place and enter it
    again. A malformed code counts as a wrong code, like every other 404 of AC4.
  - D15. "Rechazar" and the professional withdrawing a pending request delete the link (nothing was
    shared); an active link is ended with who ended it. A pending link of a professional no longer
    approved is hidden and cannot be accepted; an active one shows as not verified and the client can
    end it.
  - D16. Accepting, changing and ending a link answer the client's whole list (`GET /me/pro-links`);
    the label and the end on the professional's side answer the clients list.
  - D17. The export (AC19) gains `professionals`: the professional side, the live code's expiry, the
    links as a client (with the professional, the consent version and the history) and as a
    professional (label, scopes, dates, no client data). Part (b) adds the proposals and the override.
  - D18. Events of the same instant are listed in the order of a link's life (found by the dev-DB test).
  - D19. Every write of part (a) needs a connection (never paused, queued or retried), as the weekly
    review's decision: a link, a code or a request is not worth replaying later. What a professional
    reads of a client (`pro-client` queries) stays in memory only, never saved in the offline cache, and
    is removed when the professional ends the link.
  - D20. The mock backend (`web:mock`, E2E) has the same rules; the human's `pro:review` is the storage
    key `pt.mock-pro-review.v1` (`{ "reviews": [{ "email", "action", "reason"? }] }`), each review applied
    once when the status allows it. `MOCK_DB_KEY` is `v14`.
  - D21. UI routes: `settings/professional` (the request and its status), `settings/my-professionals`
    and `settings/pro-link/[id]` (a request is decided on its own screen; an active access is changed,
    removed and its history read there), `pro` ("Panel profesional") and `pro/add`. Perfil shows
    "Mis profesionales", the professional entry with its status and, once approved, "Panel profesional".
  - D22. A request from a professional with two professions starts with no scope chosen (the client
    picks); with one, it is chosen. "Cambiar acceso" shows only when there is something to change (two
    professions). The lists of what a scope sees and proposes show for the chosen scopes.
  - D23. The code is shared with the system share sheet on the phone and copied on the web
    (`lib/shareText`). "hoy, 10:42" comes from `momentParts` in `core/format`.
  - D24. The client's screen is `pro/client/[clientId]` and a day `pro/client/[clientId]/[date]`
    ("Ver sus datos" on an active client of the panel). It reuses the week view's rows (`weekRows`,
    `WeekDayRow` with an `onPress`), `TargetsCard` ("Sus objetivos diarios"), `WeightChart`,
    `NutritionSummaryCard` ("Le quedan …") and `MealSection` read only (no handlers, plain rows). The
    week asked for is this week of the device (D11); "hoy" and the arrows follow the client's `today`.
    The weekly review the API sends in `nutrition.review` is not shown in part (a).
  - D25. "How the targets are computed" (AC8) needed the breakdown, which the overview did not carry:
    `nutrition.breakdown` is added (`assistantBreakdown` of `core`, as the assistant reads it: null
    when the profile no longer gives the stored targets).
  - D26. Records carry no exercise name (`ExerciseStats`): the app names them from the catalog, then
    from the routine and the workouts read; a client's own exercise not found there shows as
    "Ejercicio propio del cliente". The first 8 show, then "Ver todos (n)".
- Plan of part (b) approved on 2026-12-09: contracts, db (`0020`), core
  (`professional/proposals.ts`), api in two commits (proposals; the override, export and deletion),
  client with the mock, ui in five commits (the client's proposal screen with the Today card and the
  list; the override on the targets card with "Propuesto por"; the professional's proposals section
  and targets form; the plan composer; the routine in proposal mode), e2e (`proposals.spec.ts`), close.
  - D27. "Sustituir lo planificado" replaces, on each day of the proposal, only the planned items of the
    meal types it fills and the planned sessions when it brings any; logs are never touched. A proposed
    item the client edits later keeps "Propuesto por".
  - D28. `GET /me` `targets` are the targets in use (the override while valid) and `targetOverride` says
    whose they are; the computed targets are still stored and used by the profile writes and the review.
  - D29. An override found unsafe when read (a lower weight, pregnancy, `ed_soft_stop`) is suspended
    once and stays suspended, with a notice, so it never flips with a weight near a bound.
  - D30. `pro_proposals.link_id` is `on delete set null`, not `cascade`: a professional's deletion
    deletes their links, and the proposals their clients accepted stay (AC20); the deletion removes their
    other proposals.
  - D31. The professional's plan composer has its own screens under `pro/client/[clientId]/propose/`,
    reusing `FoodRow`, `PortionSheet` and the planned-session sheet; it searches the catalog and the
    client's own foods and recents; no quick add, no copy, no AI; its draft lives in memory only.
  - D32. A plan proposal may carry meals and sessions when the link holds both scopes.
  - D33. No consent change: `2026-12-v13` already says a professional only proposes.
  - D34 (user's answer). A plan proposal opened late: the days already passed are skipped when
    accepting; it is `expired` once all its days have passed.
  - D35 (user's answer). The kcal of a targets proposal follow the client's applied goal: lose, from
    TDEE minus the maximum deficit (as `targets-v4`) to TDEE; maintain, TDEE ± the maximum surplus (10 %,
    at most 300 kcal); gain, from TDEE to TDEE plus the maximum surplus; always at or above the floor and
    the BMR, and no deficit for a profile that gets none (`NO_DECREASE_FLAGS`).
  - D36 (user's answer, provisional until the professional review). Protein at least 0.8 g/kg of the
    reference weight and at most 35 % of the kcal; fat at least 20 % of the kcal and 0.6 g/kg;
    carbohydrates at least 0; the macros' energy within 5 % of the kcal.
  - D37 (user's answer, after the domain review). Accepted targets are checked again each time they
    are read, but only against the safety rules: the floor and the BMR, the largest deficit whatever
    the goal (`kcalSafeMin`; none for a profile that gets none), `ed_soft_stop`, a pregnancy or a
    minor, protein at most 35 % and fat at least 20 % of the kcal, and the macros' energy. The
    minimums in g/kg and the top of the range move with normal progress (a weight lost, BMI 30
    crossed downward) and are checked only when proposed and accepted.
  - D38. Domain review of the core step: the macros' energy must also stay within the kcal range (4
    kcal of rounding), so eating to the macros never goes under the floor or into a deficit the range
    forbids; the check fails closed on a value that is not a whole number; a minor gets no limits
    (a guard besides AC22). While an override applies, the weekly review still judges the weight and
    keeps `fast_loss` with `see_professional`, and ends with "Usas los objetivos de tu
    nutricionista: la revisión no propone cambiar las calorías" (true after the link ends too);
    `targetsManaged` is a required input. For the API: the review waits two weeks after the targets in
    use change (an override set or ended), its `targetsHistory` holds the override's kcal on the days
    it applied, and a review's kcal proposal cannot be accepted while an override applies.
  - D39. A pending proposal of a professional no longer approved (suspended) is hidden from the
    client and cannot be decided (404), as a pending link (D15); a decided one stays in the history.
    Ending a link withdraws its pending proposals, and narrowing its scopes withdraws those that need
    a scope it lost, each with its `proposal_withdrawn` event.
  - D40. A routine proposal whose base is already out of date when sent answers 409 `stale` at once,
    as accepting it would; the professional copies the client's routine again.
  - D41. Accepting checks the proposal again against the client as they are then: a plan's food gone
    since keeps its snapshot without the link, a routine session gone since leaves a free gym session
    (as the planner, spec 013), "Añadir" beyond the planner's day limits answers 400
    (`replacePlanned`); targets that no longer fit the client's limits, or a routine with an exercise
    gone since, answer 409 `stale`. The proposal's ids and snapshots are those of when it was sent.
    An expiry already written when read answers `proposal_expired`, not `proposal_decided`.
  - D42. "Volver a mis objetivos calculados" keeps the override's row with `removed_at` (migration
    `0021`): the weekly review dates when the targets in use changed (D38) and the export keeps it;
    `GET /me` shows no override then, and a new accepted one replaces the row. Under the override, a
    weight save and a voice week change show no targets change (the targets in use do not move), and
    the professional's overview shows the computed targets' breakdown next to the targets in use. A
    professional's proposals that no client accepted are deleted before their account (AC20).
  - D43. The client's proposal screen is `settings/proposal/[id]`; Today's card opens it, or "Mis
    profesionales" when several wait, which lists the pending ones (oldest first) and the decided
    ones. A decided plan no longer shows the allergies notice or "no se añadirá".
  - D44. "Propuesto por Ana" is named from `GET /me/proposals` (decided ones listed 60 days, longer
    than the plan horizon), else "Propuesto por tu profesional"; it shows on the Food tab, the day
    screen (with its plan of a future day) and the routine card, not on the professional's read.
  - D45. Today's targets card carries the override line and "Volver a mis objetivos calculados",
    confirmed first (the override cannot come back); a suspended override is removed without it, and
    without "Puedes pedirle…" once the link ended. The Food tab shows the line alone; the profile
    screen keeps the computed targets in its card (it previews profile edits) and says that the
    nutritionist's are in use.
  - D46. "Propuestas" sits on the client's screen after the week: how many wait of the 5, the
    entries to propose ("Proponer objetivos" with the nutrition scope; the plan and the routine come in
    parts 4 and 5), and every proposal sent, newest first, with what it is (a targets proposal with its
    values), its status, the client's reason and the professional's note; "Retirar" is confirmed
    first. No detail screen for the professional. Without `targetLimits` it says why no targets can be
    proposed.
  - D47. "Proponer objetivos" is `pro/client/[clientId]/propose/targets`, started from the targets in
    use (the app's own always fit the range). The hints follow the kcal typed (`targetOverrideBounds`
    with the macros' energy range); with kcal out of the range only the macros' sum shows. `core`
    checks before sending (`parseTargetsForm`: whole numbers, "1.850" read as 1850); a 400 from the API
    (the client's data changed since read) reads the overview again and says so.
  - D48. "Proponer un plan" is one route, `pro/client/[clientId]/propose/plan`, whose steps (the day,
    a meal's search, a portion, a session) keep the draft in its state; it reads the client's last 31
    days (their recents and workouts for "Repetir") and plans in the client's horizon from their
    `today`. The day shows the meals (nutrition scope) with the day's kcal against the targets in use,
    and the sessions (training scope). The search puts the client's own foods that match first, then
    the catalog and scanned products, without the professional's own foods (`proposalFoodResults`); the
    rows have no star. The planned-session sheet is now `PlannedSessionSheet`, shared with the planner
    and the voice summary. The client's diet and allergies show on the day and next to the search.
    Leaving with a draft asks first (`usePreventRemove`, the question in the footer); the back gesture in
    a step returns to the day. A 400 or 404 from the API says which part of the plan to fix.
  - D49. The routine in proposal mode is `pro/client/[clientId]/propose/routine` ("Proponer cambios en
    su rutina", or "Proponer una rutina" when the client has none, with the training scope). It edits a
    copy of the client's routine, kept as copied (a later read never moves it), or an empty routine
    built by hand (no wizard template: the trainer decides); the editor's fields are now
    `RoutineEditorFields`, shared with "Mi rutina". The picker is a step of the same screen with the
    draft in its state: the catalog and the client's own exercises found in their routine and their
    last 31 days of workouts (`proposalExercises`, marked "De Lucía"), the client's recents, no "Crear
    ejercicio" and never the professional's own exercises (the API resolves them as the client). An
    unchanged copy cannot be sent. A 409 `stale` offers "Copiar su rutina actual", which reads the
    overview again and starts over from it. The client's experience, equipment and injuries show above
    the routine. Leaving with changes asks first, as the plan composer.
- Part (a) done on 2026-12-09: the E2E covers the request, the approval (`pt.mock-pro-review.v1`), the
  code, the professional's entry, the client's decision with the scopes and the consent, the client's
  screen and a day, "Este cliente no ve cifras", "Vio tus datos por última vez" and the removal. Left
  for the human: the first real `pro:review` on dev; the phone check in Expo Go (the request form and
  its keyboard, the code with the system share sheet, the professional's code entry, the decision
  screen, the client's screen and a day at 360 px, the weight chart); a read of the copy (the link
  consent, "Este cliente no ve cifras"; the breakdown keeps the client's "tu metabolismo basal" on the
  professional's screen); the professional review (Open questions).
- Part (b) done on 2026-12-11: the E2E covers a targets proposal, a plan for tomorrow and a routine for a
  client who had none, sent by the professional with the editors in proposal mode; the client's Today
  card and "Mis profesionales" with four pending; the before and after of each; the three accepted (the
  nutritionist's targets on Today and "Volver a mis objetivos calculados", "Propuesto por" on the
  planned meal, the routine in Entreno); one rejected with a reason the professional reads; a withdrawal.
  A routine copy gone stale (409 `stale`, "Copiar su rutina actual") is covered by the API and mock
  tests only: the mock reads its storage once, so the browser cannot change the client's routine under an
  open copy. Left for the human: the phone check in Expo Go (the Today card and the proposal screen with
  the replace-or-add choice, the plan composer with its search keyboard, portion sheet and day chips at
  360 px, the routine composer and its picker, the targets form and its keyboard, the override line and
  its confirmation); a read of the copy (the summaries, the override notices, the routine composer);
  migrations `0019` to `0021` on production before the merge; the professional review (Open questions:
  targets under `ed_soft_stop` or a pregnancy, D36's protein and fat bounds) and the lawyer's questions.
