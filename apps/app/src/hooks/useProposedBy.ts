import { useProposals } from '@/lib/api';
import { useI18n } from './useI18n';

/**
 * "Propuesto por Ana García López" for a planned row that came from an accepted proposal (spec 022
 * AC15), named from the client's proposals (listed 60 days after they were sent, longer than the plan
 * horizon); "Propuesto por tu profesional" when the name is not known. Null for any other row.
 */
export function useProposedBy(): (proposalId: string | null | undefined) => string | null {
  const { t, format } = useI18n();
  const proposals = useProposals();
  const k = t.pro.proposals;
  return (proposalId) => {
    if (!proposalId) return null;
    const name = proposals.data?.proposals.find((p) => p.id === proposalId)?.professional?.fullName;
    return name ? format(k.proposedBy, { name }) : k.proposedByNoName;
  };
}
