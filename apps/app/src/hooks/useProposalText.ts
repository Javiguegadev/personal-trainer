import type { ClientProposal } from '@pt/contracts';
import { planProposalDays, proposalScopes } from '@pt/core';
import { useI18n } from './useI18n';
import { useProText } from './useProText';

/**
 * The wording of a professional's proposal for the client (spec 022 AC14): "Ana López, tu
 * nutricionista, te propone un plan para 5 días.", and its status with when it was decided.
 */
export function useProposalText() {
  const { t, format } = useI18n();
  const text = useProText();
  const k = t.pro.proposals;

  /** "tu nutricionista": from what the proposal touches (meals and targets, sessions and routine). */
  const role = (proposal: ClientProposal) => {
    const scopes = proposalScopes(proposal.content);
    return scopes.length === 2 ? k.role.both : scopes[0] ? k.role[scopes[0]] : null;
  };

  const what = ({ content }: ClientProposal) => {
    switch (content.kind) {
      case 'plan': {
        const count = planProposalDays(content).length;
        return count === 1 ? k.what.planOne : format(k.what.planOther, { count: String(count) });
      }
      case 'routine':
        return content.base ? k.what.routineChange : k.what.routineNew;
      case 'targets':
        return k.what.targets;
    }
  };

  /** The professional's name; a fixed phrase once their account is gone (AC20). */
  const name = (proposal: ClientProposal) => proposal.professional?.fullName ?? k.someone;

  return {
    name,
    summary: (proposal: ClientProposal) => {
      const r = proposal.professional ? role(proposal) : null;
      return r
        ? format(k.summary, { name: name(proposal), role: r, what: what(proposal) })
        : format(k.summaryNoRole, { name: name(proposal), what: what(proposal) });
    },
    /** "Pendiente", "Aceptada hoy, 10:42", "Caducada". */
    status: ({ status, decidedAt }: ClientProposal, now: Date) =>
      status === 'pending' || status === 'expired'
        ? k.status[status]
        : format(k.status[status], {
            when: decidedAt ? text.moment(decidedAt, now) : '',
          }).trim(),
  };
}
