import { z } from 'zod';

/**
 * The way out of the numbers-hidden mode (spec 017). Each raise and lift of `ed_soft_stop` is recorded
 * with its time and how it happened, never with the words that raised it (spec 015 AC20).
 */
const datetime = z.iso.datetime({ offset: true });

export const SafetyEventFlagSchema = z.enum(['ed_soft_stop']);
export type SafetyEventFlag = z.infer<typeof SafetyEventFlagSchema>;

export const SafetyEventActionSchema = z.enum(['raised', 'lifted']);
export type SafetyEventAction = z.infer<typeof SafetyEventActionSchema>;

/** `assistant`: raised by a signal (spec 015 AC11); `undo`: "No me refería a eso"; `user`: after 7 days. */
export const SafetyEventSourceSchema = z.enum(['assistant', 'undo', 'user']);
export type SafetyEventSource = z.infer<typeof SafetyEventSourceSchema>;

export const SafetyEventSchema = z.object({
  flag: SafetyEventFlagSchema,
  action: SafetyEventActionSchema,
  source: SafetyEventSourceSchema,
  createdAt: datetime,
});
export type SafetyEvent = z.infer<typeof SafetyEventSchema>;

/** Where the user stands with `ed_soft_stop` (AC2); null on `/me` without the flag. */
export const SoftStopStatusSchema = z.object({
  /** The latest raise; null for a flag from before spec 017 (nothing recorded). */
  raisedAt: datetime.nullable(),
  /** "No me refería a eso" is open until then; null when closed or already used on this account. */
  undoUntil: datetime.nullable(),
  /** "Volver a ver las cifras" opens then; null when it is open already. */
  liftFrom: datetime.nullable(),
});
export type SoftStopStatus = z.infer<typeof SoftStopStatusSchema>;

export const SoftStopLiftKindSchema = z.enum(['undo', 'lift']);
export type SoftStopLiftKind = z.infer<typeof SoftStopLiftKindSchema>;

export const SoftStopLiftRequestSchema = z.object({
  kind: SoftStopLiftKindSchema,
  /** The user's local date (the profile is evaluated on it, as a save). */
  today: z.iso.date(),
});
export type SoftStopLiftRequest = z.infer<typeof SoftStopLiftRequestSchema>;
