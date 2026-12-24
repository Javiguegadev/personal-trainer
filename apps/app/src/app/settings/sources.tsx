import { KnowledgeSourceIdSchema } from '@pt/contracts';
import { guidelineReference, KNOWLEDGE_SOURCES } from '@pt/core';
import { tokens } from '@pt/ui';
import { openURL } from 'expo-linking';
import { useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/AppText';
import { BackLink } from '@/components/BackLink';
import { Button } from '@/components/Button';
import { Notice } from '@/components/Notice';
import { Screen } from '@/components/Screen';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { useFoodSources } from '@/lib/api';

/**
 * "Fuentes de datos" (spec 005 AC3): the attribution each source's license asks for, then the sources of
 * the published guidelines (spec 015 AC19, spec 033 AC16).
 */
export default function SourcesSettingsScreen() {
  const { t, format, locale } = useI18n();
  const { colors } = useTheme();
  const sources = useFoodSources(locale);
  const s = t.sources;

  return (
    <Screen testID="settings-sources-screen">
      <BackLink fallback="/profile" />
      <AppText variant="title">{s.title}</AppText>
      <AppText tone="muted">{s.intro}</AppText>
      {sources.data ? (
        sources.data.map((source) => (
          <View
            key={source.id}
            style={[styles.source, { borderColor: colors.border, backgroundColor: colors.surface }]}
            testID={`source-${source.id}`}
          >
            <AppText variant="subtitle" weight="bold" accessibilityRole="header">
              {source.name}
            </AppText>
            <AppText>{source.attribution}</AppText>
            <AppText variant="caption" tone="muted">
              {format(s.license, { license: source.license })}
            </AppText>
            <AppText variant="caption" tone="muted">
              {format(s.version, { version: source.version })}
            </AppText>
            <Button
              variant="ghost"
              label={format(s.open, { name: source.name })}
              onPress={() => void openURL(source.url)}
            />
          </View>
        ))
      ) : sources.isError ? (
        <View style={styles.gap}>
          <Notice tone="danger" message={s.loadError} />
          <Button
            variant="secondary"
            label={t.common.retry}
            onPress={() => void sources.refetch()}
          />
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} accessibilityLabel={t.common.loading} />
      )}
      <GuidelineSources />
    </Screen>
  );
}

/**
 * The sources of the published guidelines the answers and proposals rest on (spec 015 AC19, spec 033
 * AC16): each with its name, the reference, the year,
 * the license note and a link (the app's own rules open "¿Cómo se calcula?"). They ship with the app.
 */
function GuidelineSources() {
  const { t, format } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const g = t.guidelines;
  return (
    <View style={styles.gap} testID="guideline-sources">
      <AppText variant="subtitle" weight="bold" accessibilityRole="header">
        {g.title}
      </AppText>
      <AppText tone="muted">{g.intro}</AppText>
      {KnowledgeSourceIdSchema.options.map((id) => {
        const source = KNOWLEDGE_SOURCES[id];
        const { url } = source;
        const name = g.sources[id];
        return (
          <View
            key={id}
            style={[styles.source, { borderColor: colors.border, backgroundColor: colors.surface }]}
            testID={`guideline-source-${id}`}
          >
            <AppText weight="bold">{name}</AppText>
            {url ? (
              <AppText variant="caption" tone="muted">
                {guidelineReference(source)}
              </AppText>
            ) : null}
            <AppText variant="caption" tone="muted">
              {format(t.sources.license, { license: g.licenses[source.licenseKind] })}
            </AppText>
            <View style={styles.link}>
              {url ? (
                <Button
                  variant="ghost"
                  label={g.open}
                  accessibilityLabel={format(g.openA11y, { name })}
                  onPress={() => void openURL(url)}
                />
              ) : (
                <Button
                  variant="ghost"
                  label={g.openRules}
                  onPress={() => router.push('/settings/profile')}
                />
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  source: {
    borderWidth: 1,
    borderRadius: tokens.radius.lg,
    padding: tokens.space.md,
    gap: tokens.space.xs,
  },
  gap: { gap: tokens.space.sm },
  link: { alignSelf: 'flex-start', marginLeft: -tokens.space.md },
});
