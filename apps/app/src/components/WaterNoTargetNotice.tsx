import type { WaterNoTargetReason } from '@pt/contracts';
import type { ReactNode } from 'react';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Notice } from './Notice';

/**
 * No computed water target (spec 023 AC3): with a medical condition or pregnancy and breastfeeding,
 * the user's own target, and the line about the doctor's or the midwife's advice.
 */
export function WaterNoTargetNotice({
  reason,
  children,
}: {
  reason: WaterNoTargetReason | null;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const o = t.water.ownTarget;
  return (
    <Notice tone="info" message={o.noTarget} testID="water-no-target">
      <AppText variant="label" weight="regular">
        {reason === 'pregnancy' ? o.pregnancy : o.medical}
      </AppText>
      {children}
    </Notice>
  );
}
