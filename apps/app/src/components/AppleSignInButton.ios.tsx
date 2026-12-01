import { tokens } from '@pt/ui';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useTheme } from '@/hooks/useTheme';
import { isAppleSignInAvailable } from '@/lib/auth/apple';
import type { AppleSignInButtonProps } from './AppleSignInButton';

/**
 * Apple's system button (spec 018 AC10): its own shape and localized wording, black in light mode and
 * white in dark mode, as tall as the app's buttons. Hidden where the device cannot sign in with Apple.
 */
export function AppleSignInButton({ onPress, loading, disabled }: AppleSignInButtonProps) {
  const { t } = useI18n();
  const { scheme, colors } = useTheme();
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let live = true;
    isAppleSignInAvailable()
      .then((value) => {
        if (live) setAvailable(value);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (!available) return null;
  const inactive = loading || disabled;
  return (
    <View
      style={[styles.wrap, inactive && styles.inactive, disabled && !loading && styles.dimmed]}
      testID="apple-sign-in"
    >
      <AppleAuthentication.AppleAuthenticationButton
        buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
        buttonStyle={
          scheme === 'dark'
            ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
            : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
        }
        cornerRadius={tokens.radius.md}
        style={styles.button}
        onPress={onPress}
      />
      {loading ? (
        // The text colour is the inverse of the background in both modes, as the button is.
        <View
          style={[StyleSheet.absoluteFill, styles.busy, { backgroundColor: colors.text }]}
          accessibilityLabel={t.auth.apple.signingIn}
          accessible
        >
          <ActivityIndicator color={colors.background} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%' },
  inactive: { pointerEvents: 'none' },
  dimmed: { opacity: 0.5 },
  button: { width: '100%', height: tokens.layout.minTouchTarget },
  busy: {
    borderRadius: tokens.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
