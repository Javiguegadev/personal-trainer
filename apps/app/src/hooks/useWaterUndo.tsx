import type { Units, WaterEntry } from '@pt/contracts';
import { useEffect, useState, type ReactElement } from 'react';
import { UndoToast } from '@/components/UndoToast';
import { useI18n } from './useI18n';
import type { useWaterActions } from './useWater';
import { useWaterFormat } from './useWaterFormat';

/** How long an added or deleted entry can be undone (spec 023 AC5, D18). */
export const WATER_UNDO_MS = 5000;

export interface WaterUndo {
  kind: 'added' | 'deleted';
  entry: WaterEntry;
}

/**
 * The last added or deleted entry, with "Deshacer" for 5 s: undoing an addition deletes the entry,
 * undoing a delete writes it again (both queued offline, AC8).
 */
export function useWaterUndo(
  actions: ReturnType<typeof useWaterActions>,
  units: Units,
): { offer: (undo: WaterUndo) => void; toast: ReactElement | null } {
  const { t, format } = useI18n();
  const fmt = useWaterFormat(units);
  const [undo, setUndo] = useState<WaterUndo | null>(null);

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), WATER_UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  const toast = undo ? (
    <UndoToast
      message={format(
        undo.kind === 'added' ? t.water.card.added : t.water.detail.deleted,
        fmt.entryParts(undo.entry.ml),
      )}
      onUndo={() => {
        if (undo.kind === 'added') actions.remove(undo.entry);
        else actions.restore(undo.entry);
        setUndo(null);
      }}
    />
  ) : null;
  return { offer: setUndo, toast };
}
