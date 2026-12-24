import type { ReactNode } from 'react';
import { useI18n } from '@/hooks/useI18n';
import { useApplyVoiceCommand, useMe } from '@/lib/api';
import { clearRecordToast, useRecordToast } from '@/lib/recordToast';
import { clearVoiceUndo, offerVoiceUndo, useVoiceUndo, type VoiceUndo } from '@/lib/voiceUndo';
import { useChallengeToast } from '@/lib/challengeToast';
import { ChallengeToast } from './ChallengeToast';
import { RecordToast } from './RecordToast';
import { UndoToast } from './UndoToast';
import { useProgramUndo } from '@/lib/programUndo';
import { ProgramUndoToast } from './ProgramUndoToast';

/**
 * "Hecho: N cambios" with "Deshacer" (spec 021 AC18), in the footer of the tab screens, where the
 * command sheet closes. It undoes every change of the command at once (its records too, so their toast
 * goes); an undo whose week change could not be saved says so and is offered again.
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
        clearRecordToast();
        apply
          .undo(offer.undo, new Date().toISOString(), offer.locale)
          .catch(() => offerVoiceUndo({ ...offer, failed: true }));
      }}
    />
  );
}

/**
 * The toasts every tab screen shows in its footer, where a sheet or a session closes onto it: the new
 * records of a saved workout (spec 024 AC4) above a voice command's undo. `own` is the screen's own undo, which
 * shows without them; a challenge reached (spec 036) goes above either, so it never takes an undo away.
 */
export function useTabToasts(own: ReactNode = null): ReactNode {
  const offer = useVoiceUndo();
  const records = useRecordToast();
  const program = useProgramUndo();
  const challenge = useChallengeToast();
  const me = useMe();
  const others = offer ?? records ?? program;
  if (!others && !challenge) return own;
  return (
    <>
      {challenge ? <ChallengeToast unseen={challenge} /> : null}
      {others ? null : own}
      {records ? (
        <RecordToast records={records} units={me.data?.profile?.units ?? 'metric'} />
      ) : null}
      {offer ? <VoiceUndoToast offer={offer} /> : null}
      {/* A saved AI program (spec 030 AC12): its screen closes onto a tab. */}
      {program ? <ProgramUndoToast /> : null}
    </>
  );
}
