import { tokens } from '@pt/ui';
import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/hooks/useTheme';
import { DemoBanner } from './DemoBanner';

interface ScreenProps {
  children: ReactNode;
  /** Fixed area under the content (primary actions, chat composer). */
  footer?: ReactNode;
  /** Scrollable content (default). Use false for screens that manage their own list, like the chat. */
  scroll?: boolean;
  /** Narrower side margins, for rows that must fit 360 px (the live session, spec 009). */
  dense?: boolean;
  /**
   * A round button over the bottom-right of the content, above the footer (the microphone of the tab
   * screens, spec 021 AC1); the content keeps room under its last row so the button never covers it.
   */
  floating?: ReactNode;
  /** Over the whole screen, footer included (the record celebration of the live session, spec 024). */
  overlay?: ReactNode;
  /** Pull-to-refresh on a scrolling screen (Today, spec 027 AC4): the spinner stays until it settles. */
  onRefresh?: () => Promise<unknown>;
  testID?: string;
}

/** Room under the last row of a screen with a floating button: its 56 px and its margins. */
const FLOATING_ROOM = 56 + tokens.space.md * 2;

/**
 * Screen frame: safe areas, theme background, keyboard avoidance (edge-to-edge Android needs an explicit
 * `behavior`), and a capped content width on web/tablets.
 */
export function Screen({
  children,
  footer,
  scroll = true,
  dense = false,
  floating,
  overlay,
  onRefresh,
  testID,
}: ScreenProps) {
  const { colors } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = onRefresh
    ? () => {
        setRefreshing(true);
        void onRefresh()
          .catch(() => undefined)
          .finally(() => setRefreshing(false));
      }
    : undefined;
  const room = floating ? styles.floatingRoom : null;
  const content = scroll ? (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.content, dense && styles.dense, room]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        refresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.content, dense && styles.dense, styles.flex, room]}>{children}</View>
  );
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} testID={testID}>
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <DemoBanner />
        {floating ? (
          <View style={styles.flex}>
            {content}
            <View style={styles.floating} pointerEvents="box-none">
              {floating}
            </View>
          </View>
        ) : (
          content
        )}
        {footer ? (
          <View
            style={[
              styles.footer,
              { borderTopColor: colors.border, backgroundColor: colors.background },
            ]}
          >
            <View style={styles.footerInner}>{footer}</View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
      {overlay ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {overlay}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  content: {
    gap: tokens.space.md,
    padding: tokens.space.lg,
    width: '100%',
    maxWidth: tokens.layout.maxContentWidth,
    alignSelf: 'center',
  },
  dense: { paddingHorizontal: tokens.space.sm },
  floatingRoom: { paddingBottom: tokens.space.lg + FLOATING_ROOM },
  floating: { position: 'absolute', right: tokens.space.md, bottom: tokens.space.md },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: tokens.space.lg,
    paddingVertical: tokens.space.md,
  },
  footerInner: {
    gap: tokens.space.sm,
    width: '100%',
    maxWidth: tokens.layout.maxContentWidth,
    alignSelf: 'center',
  },
});
