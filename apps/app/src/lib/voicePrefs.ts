import { useSyncExternalStore } from 'react';
import { storage } from './storage';

/**
 * "Leer el resumen en voz alta" (spec 021 AC16), on by default. Per device, as the appearance: it is
 * about the phone's speaker, and it never reaches the API.
 */
const SPEAK_SUMMARY_KEY = 'pt.voice.speakSummary.v1';

let speakSummary = storage.getItem(SPEAK_SUMMARY_KEY) !== 'off';
const listeners = new Set<() => void>();

export function setSpeakSummary(on: boolean): void {
  if (on === speakSummary) return;
  speakSummary = on;
  storage.setItem(SPEAK_SUMMARY_KEY, on ? 'on' : 'off');
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => speakSummary;

export function useSpeakSummary(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
