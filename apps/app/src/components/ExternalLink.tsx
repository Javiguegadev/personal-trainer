import { tokens } from '@pt/ui';
import * as WebBrowser from 'expo-web-browser';
import { Pressable, StyleSheet } from 'react-native';
import { AppText } from './AppText';

interface ExternalLinkProps {
  label: string;
  url: string;
  testID?: string;
}

/** A web page opened in the in-app browser (iOS, Android). The web version is a real link. */
export function ExternalLink({ label, url, testID }: ExternalLinkProps) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => void WebBrowser.openBrowserAsync(url)}
      hitSlop={tokens.space.sm}
      style={styles.link}
      testID={testID}
    >
      <AppText tone="primary" weight="semibold" style={styles.text}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: 44, justifyContent: 'center' },
  text: { textDecorationLine: 'underline' },
});
