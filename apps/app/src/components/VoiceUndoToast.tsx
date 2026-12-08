import type { ReactNode } from 'react';
import { useI18n } from '@/hooks/useI18n';
import { useApplyVoiceCommand } from '@/lib/api';
import { clearVoiceUndo, offerVoiceUndo, useVoiceUndo, type VoiceUndo } from '@/lib/voiceUndo';
import { UndoToast } from './UndoToast';

/**
 * "Hecho: N cambios" with "Deshacer" (spec 021 AC18), in the footer of the tab screens, where the
 * command sheet closes. It undoes every change of the command at once; an undo whose week change could
 * not be saved says so and is offered again.
 */
function VoiceUndoToast({ offer }: { offer: VoiceUndo }) {
  const { t, format } = useI18n();
  const c = t.voice.command;
  const apply = useApplyVoiceCommand();
  const message = offer.failed
    ? c.undoFailed
    : offer.count === 1
      ? c.doneOne
      : format(c.doneOther, { count: String(offer.count) });
  return (
    <UndoToast
      message={message}
      onUndo={() => {
        clearVoiceUndo();
        apply
          .undo(offer.undo, new Date().toISOString(), offer.locale)
          .catch(() => offerVoiceUndo({ ...offer, failed: true }));
      }}
    />
  );
}

/** The toast while a command can be undone, else null (the screen's own footer shows). */
export function useVoiceUndoToast(): ReactNode | null {
  const offer = useVoiceUndo();
  return offer ? <VoiceUndoToast offer={offer} /> : null;
}
