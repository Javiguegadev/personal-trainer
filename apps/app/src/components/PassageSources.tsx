import { KNOWLEDGE_SOURCES, knowledgePassage, knowledgeShortName } from '@pt/core';
import { useI18n } from '@/hooks/useI18n';
import { AppText } from './AppText';

/** The sources behind the passages an AI text cites, one line each ("Fuente: una guía, ACSM"). */
export function PassageSources({ cited, testID }: { cited: readonly string[]; testID: string }) {
  const { t, format } = useI18n();
  const p = t.programAi.preview;
  const sources = [
    ...new Set(
      cited.flatMap((id) => {
        const passage = knowledgePassage(id);
        return passage ? [passage.sourceId] : [];
      }),
    ),
  ];
  return sources.map((id) => {
    const name = knowledgeShortName(id);
    return (
      <AppText key={id} variant="caption" tone="muted" testID={`${testID}-${id}`}>
        {name === null
          ? p.sourceRules
          : format(p.source, { evidence: p.evidence[KNOWLEDGE_SOURCES[id].evidence], name })}
      </AppText>
    );
  });
}
