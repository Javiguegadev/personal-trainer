/**
 * What an error report may carry (spec 018 AC12): the error, where it happened (route patterns, status
 * codes, the platform) and the account id. Never the email, names, request or response bodies, query
 * strings, typed or dictated text, foods, weights, safety flags or AI text. Both apps send every report
 * through `scrubEvent` (Sentry's `beforeSend` and `beforeBreadcrumb`).
 */

/** The parts of a Sentry event this function reads; every other key passes unchanged. */
export interface ErrorReport {
  message?: string;
  logentry?: { message?: string; params?: unknown[] };
  transaction?: string;
  user?: { id?: string | number; [key: string]: unknown };
  request?: {
    method?: string;
    url?: string;
    data?: unknown;
    query_string?: unknown;
    cookies?: unknown;
    headers?: unknown;
    env?: unknown;
    [key: string]: unknown;
  };
  breadcrumbs?: ReportBreadcrumb[];
  exception?: { values?: ReportException[] };
  extra?: Record<string, unknown>;
  tags?: Record<string, unknown>;
  contexts?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ReportBreadcrumb {
  category?: string;
  type?: string;
  level?: string;
  message?: string;
  timestamp?: number;
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ReportException {
  type?: string;
  value?: string;
  stacktrace?: { frames?: Record<string, unknown>[]; [key: string]: unknown };
  [key: string]: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DIGITS = /^\d+$/;
const TOKEN = /^[A-Za-z0-9_-]{24,}$/;
const EMAIL = /[^\s@"'<>()]+@[^\s@"'<>()]+\.[^\s@"'<>()]+/g;
const DOUBLE_QUOTED = /"[^"\n]*"/g;
// An opening quote after a letter is an apostrophe ("can't"), not a quoted value.
const SINGLE_QUOTED = /(?<![A-Za-z])'[^'\n]*'/g;

/** The contexts that describe the device and the app, never the user. */
const KEPT_CONTEXTS = new Set(['app', 'device', 'os', 'runtime', 'culture', 'trace', 'react']);
/** The breadcrumb data that says where a request went and how it ended. */
const KEPT_BREADCRUMB_DATA = new Set(['method', 'status_code', 'url', 'from', 'to']);
const URL_KEYS = new Set(['url', 'from', 'to']);

/**
 * A URL without its query and fragment, with ids, dates, codes and encoded text in its path replaced by
 * `:id` ("/me/weights/2026-11-30?x=1" → "/me/weights/:id").
 */
export function redactUrl(url: string): string {
  const path = url.split(/[?#]/, 1)[0] ?? '';
  return path
    .split('/')
    .map((segment) =>
      UUID.test(segment) ||
      DATE.test(segment) ||
      DIGITS.test(segment) ||
      TOKEN.test(segment) ||
      segment.includes('%')
        ? ':id'
        : segment,
    )
    .join('/');
}

/** A message without quoted values or emails: an error may quote what the user typed. */
export function redactText(text: string): string {
  return text
    .replace(EMAIL, '[email]')
    .replace(DOUBLE_QUOTED, '"[redacted]"')
    .replace(SINGLE_QUOTED, "'[redacted]'");
}

function scrubBreadcrumb(crumb: ReportBreadcrumb): ReportBreadcrumb {
  // A breadcrumb's message can be a console line or the label of a tapped button: never kept.
  const { data, ...rest } = crumb;
  delete rest.message;
  if (!data) return rest;
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!KEPT_BREADCRUMB_DATA.has(key)) continue;
    kept[key] = URL_KEYS.has(key) && typeof value === 'string' ? redactUrl(value) : value;
  }
  return Object.keys(kept).length ? { ...rest, data: kept } : rest;
}

function scrubException(value: ReportException): ReportException {
  const scrubbed: ReportException = { ...value };
  if (typeof value.value === 'string') scrubbed.value = redactText(value.value);
  if (value.stacktrace?.frames) {
    // Local variables (`vars`) can hold anything the code was handling.
    scrubbed.stacktrace = {
      ...value.stacktrace,
      frames: value.stacktrace.frames.map((frame) => {
        const kept = { ...frame };
        delete kept.vars;
        return kept;
      }),
    };
  }
  return scrubbed;
}

function scrubTags(tags: Record<string, unknown>): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(tags)) {
    if (typeof value === 'string') kept[key] = value.includes('/') ? redactUrl(value) : value;
    else if (typeof value === 'number' || typeof value === 'boolean') kept[key] = value;
  }
  return kept;
}

/**
 * The report without personal or health data. The event given is not changed. Any object is accepted:
 * an SDK's event type is an interface without an index signature, read here as an `ErrorReport`.
 */
export function scrubEvent<T extends object>(event: T): T {
  const {
    user,
    request,
    breadcrumbs,
    exception,
    tags,
    contexts,
    message,
    logentry,
    transaction,
    ...rest
  } = event as ErrorReport;
  const scrubbed: ErrorReport = { ...rest };
  // Extra data is whatever the code attached: never kept.
  delete scrubbed.extra;

  if (user?.id !== undefined) scrubbed.user = { id: user.id };
  if (request) {
    scrubbed.request = {
      ...(request.method ? { method: request.method } : {}),
      ...(request.url ? { url: redactUrl(request.url) } : {}),
    };
  }
  if (breadcrumbs) scrubbed.breadcrumbs = breadcrumbs.map(scrubBreadcrumb);
  if (exception) {
    scrubbed.exception = { ...exception, values: exception.values?.map(scrubException) };
  }
  if (tags) scrubbed.tags = scrubTags(tags);
  if (contexts) {
    scrubbed.contexts = Object.fromEntries(
      Object.entries(contexts).filter(([key]) => KEPT_CONTEXTS.has(key)),
    );
  }
  if (typeof message === 'string') scrubbed.message = redactText(message);
  if (logentry?.message) scrubbed.logentry = { message: redactText(logentry.message) };
  if (typeof transaction === 'string') scrubbed.transaction = redactUrl(transaction);
  return scrubbed as T;
}
