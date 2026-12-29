import { useRouter } from 'expo-router';
import { useI18n } from '@/hooks/useI18n';
import { Button } from './Button';

/** "¿Por qué?" on the readiness and the session banner (spec 015 AC1): the assistant, topic session. */
export function AskWhySession() {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      label={t.assistant.entry.session}
      accessibilityLabel={t.assistant.entry.sessionA11y}
      onPress={() => router.push({ pathname: '/ask', params: { topic: 'session' } })}
      testID="ask-session-link"
    />
  );
}
