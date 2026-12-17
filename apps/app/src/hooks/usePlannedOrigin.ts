import type { PlannedOrigin } from '@pt/contracts';
import { plannedOriginOf } from '@pt/core';
import { useI18n } from './useI18n';
import { useProposedBy } from './useProposedBy';

/**
 * The muted line under a planned row that says where it came from (spec 028 AC15): "Propuesto por Ana"
 * for a professional's proposal (spec 022 AC15), "Del menú propuesto" for a menu, "Del plan con IA" for
 * an AI plan; null for a row made by hand.
 */
export function usePlannedOrigin(): (row: {
  origin?: PlannedOrigin;
  proposalId?: string | null;
}) => string | null {
  const { t } = useI18n();
  const proposedBy = useProposedBy();
  return (row) => {
    switch (plannedOriginOf(row)) {
      case 'professional':
        return proposedBy(row.proposalId);
      case 'menu':
        return t.plan.origin.menu;
      case 'ai':
        return t.plan.origin.ai;
      case 'manual':
        return null;
    }
  };
}
