/**
 * The phone's own voice (spec 021 AC16): it reads the short summary of a spoken command, on the
 * device, with no network. `onEnd` runs when the reading ends by itself or fails (the summary is then
 * shown), never after `stop`, so a stopped reading never opens the microphone.
 */
export interface Speaker {
  /** `language`: the BCP-47 locale the command was recognized in, or null for the device's default. */
  speak: (text: string, language: string | null, onEnd: () => void) => void;
  stop: () => void;
}
