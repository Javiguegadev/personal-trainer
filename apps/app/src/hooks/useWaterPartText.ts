import type { Units, WaterTargetPart } from '@pt/contracts';
import { useI18n } from './useI18n';
import { useWaterFormat } from './useWaterFormat';

/**
 * One part of "Por qué 2,4 L" in words (spec 023 AC7): "Base por tu sexo y peso: 2,0 L", "Entreno de
 * hoy (60 min, intenso): +0,8 L". Under `ed_soft_stop` the base reads "Base por tu perfil" (D13).
 */
export function useWaterPartText(units: Units) {
  const { t, format } = useI18n();
  const fmt = useWaterFormat(units);
  const p = t.water.parts;
  return (part: WaterTargetPart, options: { isToday: boolean; plain: boolean }): string => {
    const amount = fmt.parts(part.ml);
    switch (part.kind) {
      case 'base':
        return format(options.plain ? p.base : p.baseProfile, amount);
      case 'training': {
        const day = options.isToday ? p.trainingToday : p.trainingDay;
        const minutes = String(part.minutes);
        return part.intensity === null
          ? format(p.trainingMixed, { ...amount, day, minutes })
          : format(p.training, { ...amount, day, minutes, intensity: p.intensity[part.intensity] });
      }
      case 'job':
        return format(p.job, amount);
      case 'hot_day':
        return format(p.hot_day, amount);
      case 'cap':
        return format(p.cap, amount);
    }
  };
}
