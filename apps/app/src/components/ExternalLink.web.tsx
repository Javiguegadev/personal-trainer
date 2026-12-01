import { tokens } from '@pt/ui';
import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';

interface ExternalLinkProps {
  label: string;
  url: string;
  testID?: string;
}

/** A web page opened in a new tab, as a real link (middle click, "copy link"). */
export function ExternalLink({ label, url, testID }: ExternalLinkProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.link}>
      <Link
        href={url as `${string}:${string}`}
        target="_blank"
        rel="noopener noreferrer"
        style={[styles.text, { color: colors.primary }]}
        testID={testID}
      >
        {label}
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: 44, justifyContent: 'center', alignItems: 'flex-start' },
  text: {
    fontSize: tokens.fontSize.body,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
});
