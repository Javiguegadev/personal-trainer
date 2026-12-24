import {
  BODY_AREAS,
  INJURY_SIGNS,
  type BodyArea,
  type InjuryScreenAnswers,
  type InjuryScreenResult,
  type InjurySign,
} from '@pt/contracts';
import { tokens } from '@pt/ui';
import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';
import { Button } from './Button';
import { Card } from './Card';
import { Checkbox } from './Checkbox';
import { ChoiceGroup } from './ChoiceGroup';
import { Notice } from './Notice';
import { ToggleChips } from './ToggleChips';

/** The screen's taps as the user leaves them; `injuryAnswers` turns them into the request's answers. */
export interface InjuryScreenDraft {
  /** Null until answered. */
  bothering: boolean | null;
  areas: BodyArea[];
  signs: InjurySign[];
  willSeeProfessional: boolean | null;
}

/** The answers the request sends, or null while a needed tap is missing. */
export function injuryAnswers(draft: InjuryScreenDraft): InjuryScreenAnswers | null {
  if (draft.bothering === null) return null;
  if (!draft.bothering) return { bothering: false };
  if (draft.areas.length === 0) return null;
  return {
    bothering: true,
    areas: draft.areas,
    signs: draft.signs,
    willSeeProfessional: draft.signs.length > 0 ? draft.willSeeProfessional : null,
  };
}

const toggled = <T,>(list: readonly T[], value: T): T[] =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

/**
 * The injury screen of the AI program (spec 030 AC5, AC6): still bothering, the areas (prefilled with
 * the last ones), the warning signs, and "¿Vas a ir?" when there is a sign. `@pt/core` decides
 * (`injuryScreen`); this shows its outcome: the areas left out, the conservative mode, or the stop.
 */
export function InjuryScreenFields({
  draft,
  onChange,
  result,
  onRemoveInjury,
}: {
  draft: InjuryScreenDraft;
  onChange: (draft: InjuryScreenDraft) => void;
  /** "Quitar la lesión de mi perfil" (AC6): opens the profile, where the injury is changed. */
  onRemoveInjury: () => void;
  /** `injuryScreen` of the current answers; null while they are incomplete. */
  result: InjuryScreenResult | null;
}) {
  const { t, format } = useI18n();
  const j = t.programAi.injury;
  const firstSign = draft.signs[0];

  return (
    <Card title={j.title} testID="program-ai-injury">
      <AppText tone="muted">{j.intro}</AppText>
      <ChoiceGroup
        label={j.bothering}
        options={[
          { value: 'yes', label: j.yes },
          { value: 'no', label: j.healed },
        ]}
        value={draft.bothering === null ? null : draft.bothering ? 'yes' : 'no'}
        onChange={(value) => onChange({ ...draft, bothering: value === 'yes' })}
        testID="program-ai-bothering"
      />
      {draft.bothering === false ? (
        <>
          <AppText tone="muted" testID="program-ai-healed">
            {j.healedLine}
          </AppText>
          <Button
            variant="ghost"
            label={j.removeInjury}
            onPress={onRemoveInjury}
            testID="program-ai-remove-injury"
          />
        </>
      ) : null}
      {draft.bothering ? (
        <>
          <ToggleChips
            label={j.areas}
            options={BODY_AREAS.map((value) => ({ value, label: j.areaNames[value] }))}
            selected={draft.areas}
            onToggle={(area) => onChange({ ...draft, areas: toggled(draft.areas, area) })}
            testID="program-ai-areas"
            chipTestID="program-ai-area"
          />
          <View style={styles.signs} role="group" aria-label={j.signs}>
            <AppText variant="label">{j.signs}</AppText>
            {INJURY_SIGNS.map((sign) => (
              <Checkbox
                key={sign}
                label={j.signNames[sign]}
                checked={draft.signs.includes(sign)}
                onChange={() => {
                  const signs = toggled(draft.signs, sign);
                  onChange({
                    ...draft,
                    signs,
                    willSeeProfessional: signs.length > 0 ? draft.willSeeProfessional : null,
                  });
                }}
                testID={`program-ai-sign-${sign}`}
              />
            ))}
          </View>
          {firstSign && result?.outcome !== 'stop' ? (
            <View style={styles.signs}>
              <Notice
                tone="warning"
                message={format(j.seeProfessional, { sign: j.signNames[firstSign].toLowerCase() })}
                testID="program-ai-see-professional"
              />
              <ChoiceGroup
                label={j.willSee}
                options={[
                  { value: 'yes', label: j.willSeeYes },
                  { value: 'no', label: j.willSeeNo },
                ]}
                value={
                  draft.willSeeProfessional === null
                    ? null
                    : draft.willSeeProfessional
                      ? 'yes'
                      : 'no'
                }
                onChange={(value) => onChange({ ...draft, willSeeProfessional: value === 'yes' })}
                testID="program-ai-will-see"
              />
            </View>
          ) : null}
        </>
      ) : null}
      <InjuryLines result={result} />
    </Card>
  );
}

/** What the screen decided, in one or two lines (also shown in the preview, AC10). */
export function InjuryLines({ result }: { result: InjuryScreenResult | null }) {
  const { t, format } = useI18n();
  const j = t.programAi.injury;
  const areas = (list: readonly BodyArea[]) => list.map((a) => j.areaNouns[a]).join(j.and);
  if (!result || result.outcome === 'none') return null;
  if (result.outcome === 'stop') {
    return (
      <Notice
        tone="danger"
        message={result.stopReason === 'nerve_spine' ? j.stopNerve : j.stopFew}
        testID="program-ai-stop"
      />
    );
  }
  if (result.outcome === 'clear') {
    return (
      <AppText tone="muted" testID="program-ai-clear">
        {format(j.clear, { areas: areas(result.areas) })}
      </AppText>
    );
  }
  return (
    <View style={styles.signs} testID="program-ai-conservative">
      <AppText tone="muted">{format(j.conservative, { areas: areas(result.areas) })}</AppText>
      {result.willSeeProfessional === null ? null : (
        <AppText tone="muted" testID="program-ai-going">
          {result.willSeeProfessional ? j.going : j.notGoing}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  signs: { gap: tokens.space.xs },
});
