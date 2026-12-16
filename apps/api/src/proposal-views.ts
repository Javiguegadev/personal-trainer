import type { ClientProposal, ProProposal, TargetOverride } from '@pt/contracts';
import type { ClientProposalRecord, StoredProposal, StoredTargetOverride } from './deps';

/** A stored proposal as both sides read it (spec 022 AC14, AC18, AC19). */
export function toProProposal(p: StoredProposal): ProProposal {
  return {
    id: p.id,
    linkId: p.linkId,
    status: p.status,
    note: p.note,
    content: p.content,
    sentAt: p.sentAt,
    expiresAt: p.expiresAt,
    decidedAt: p.decidedAt,
    reason: p.reason,
  };
}

/** A proposal as its client reads it, with who sent it (null once their account is gone). */
export function toClientProposal({ proposal, professional }: ClientProposalRecord): ClientProposal {
  return {
    ...toProProposal(proposal),
    professional: professional && {
      fullName: professional.fullName,
      professions: professional.professions,
    },
  };
}

/** A client's override as `GET /me` and the export show it (AC17, AC19). */
export function toTargetOverride(stored: StoredTargetOverride): TargetOverride {
  return {
    kcal: stored.kcal,
    proteinG: stored.proteinG,
    carbsG: stored.carbsG,
    fatG: stored.fatG,
    setAt: stored.setAt,
    professionalName: stored.professionalName,
    linkActive: stored.linkActive,
    suspendedAt: stored.suspendedAt,
    removedAt: stored.removedAt,
  };
}
