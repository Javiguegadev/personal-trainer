# ADR 009: Where long AI work runs

- Status: accepted (2026-12-17, with spec 028)
- Date: 2026-12-17
- Answers: BLUEPRINT §10 "Where long AI jobs run"; plan `docs/plans/e7-e8-health.md` D3
- Amended: 2026-12-22 by spec 031: adaptive training runs as an interactive job when the user opens the
  weekly proposal, so point 4 (the weekly batch) stays only for the weekly insights of 035
- Amended: 2026-12-23 by spec 035: the weekly insights are written in the request when the user opens the
  review (Claude Haiku 5.5, about 0.001 USD), so no weekly batch is left in point 4
- Amends: the plan's D3 recommendation (Supabase Cron for the weekly work becomes Vercel Cron)

## Context

E7 adds AI work that is longer than a request the app waits on today. Claude Opus 5.5 writes a weekly meal
plan (025c) or a workout program (030) in tens of seconds, sometimes with several tool turns; the weekly
work (adaptive training 031, weekly insights 035) runs for every user without anybody waiting. The
questions assistant (spec 019) streams its answer over SSE, which works because it takes seconds and the
user watches the screen.

The API runs on Vercel (spec 018: Node, `dub1`, Hobby plan, Fluid compute). Checked on 2026-12-17 in
Vercel's docs: a function runs at most 300 s on Hobby (800 s on Pro); `waitUntil` of
`@vercel/functions` (already used by `src/vercel.ts`) keeps work running after the response, within that
limit; Hobby cron jobs run at most once a day, within the scheduled hour, only on the production
deployment, and send `CRON_SECRET` as a bearer token.

A phone locks, changes network or leaves the screen during a 30–90 s generation, so an open stream is
not enough: the work must finish without the connection, and the result must wait for the app.

## Decision

1. **Interactive generation runs as a job, in the request's function.** The feature's route checks the
   access and the cap, creates an `ai_jobs` row (`running`), answers **202** with the job at once, and
   does the work after the response with `waitUntil`. The job stops itself at 240 s
   (`AI_JOB_LIMITS.runMs`), under the 300 s limit.
2. **The app polls the job**, every 2 s while its wait screen is open, and reads the job's real `step`
   (reading, choosing, checking) for the wait in steps of spec 019. On the next app open it asks for the
   finished jobs it has not shown. Polling a row survives a locked phone, a new network and an app
   restart; a stream does not.
3. **A job that died is found when it is read.** A `running` job older than 300 s is stored and returned
   as `failed` (`timeout`). No sweeper is needed for that.
4. **Scheduled work uses Vercel Cron**, one daily route (`GET /internal/cron/daily`, bearer
   `CRON_SECRET`). Spec 028 uses it to delete expired jobs. The weekly work of 031 and 035 joins it:
   each daily run handles the users whose week ended, submits one Message Batch and collects the
   batches that finished (batches can take up to a day, so a daily run is enough). If a job ever needs
   a finer schedule, Vercel Schedules or Supabase Cron are the options, decided in that spec.
5. **No queue service yet.** Supabase Queues or a workflow engine come only when a job needs more than
   240 s, retries, or more parallel work than a function gives.

## Consequences

- One table (`ai_jobs`) holds the input, the minimal snapshot the model saw, the step, the result or the
  failure, and links the `ai_usage` rows of its model calls, so the cost of one plan is a sum.
- A job keeps running after the user cancels it (the result is discarded), and its calls still count.
- Snapshots hold health data: jobs are deleted after 30 days, exported with the account and deleted with
  it; Sentry gets the job id, never its content.
- Local development runs the work as a floating promise, and tests await it through `Deps`.
- On Pro (planned before the launch) the run limit can rise to 800 s without changing the design.
- Rejected: SSE for the whole generation (dies with the connection); Supabase Cron calling the API
  (`pg_net` plus a secret stored in the database, and logs in two places) while a daily Vercel cron
  covers the weekly work.
