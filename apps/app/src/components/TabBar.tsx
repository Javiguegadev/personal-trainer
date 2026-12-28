import { tokens } from '@pt/ui';
import { useRouter } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Fragment, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useI18n } from '@/hooks/useI18n';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { useTheme } from '@/hooks/useTheme';
import { focusView, type ViewRef } from '@/lib/focus';
import { setTabBarSpace } from '@/lib/tabBarSpace';
import { AppText } from './AppText';
import { Icon } from './Icon';
import { TabBarSurface } from './TabBarSurface';
import { TabIcon, type TabIconName } from './TabIcon';

const ICONS: Record<string, TabIconName> = {
  index: 'today',
  food: 'food',
  training: 'training',
  progress: 'progress',
};

/**
 * The floating tab bar (spec 037 AC6–AC8): the four tabs with "+" in the middle. The selected tab has a
 * filled icon, a ground and a bold label, not a colour alone. A long press on "+" opens the voice
 * command (AC14), also as an action for screen readers. Hidden while the keyboard is open.
 */
export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const keyboard = useKeyboardVisible();
  const add = useRef<ViewRef>(null);
  useEffect(() => {
    onAddClosed = () => focusView(add);
    return () => {
      onAddClosed = null;
    };
  }, []);
  if (keyboard) return null;

  const voice = () => router.push('/voice');
  const addButton = (
    <Pressable
      ref={add}
      accessibilityRole="button"
      accessibilityLabel={t.add.button}
      accessibilityActions={[{ name: 'voice', label: t.voice.command.button }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'voice') voice();
      }}
      onPress={() => router.push('/add')}
      onLongPress={voice}
      testID="add-button"
      style={({ pressed }) => [
        styles.add,
        { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <Icon name="plus" color={colors.onPrimary} size={28} />
    </Pressable>
  );
  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, tokens.space.md) }]}
      onLayout={(event) => setTabBarSpace(event.nativeEvent.layout.height)}
    >
      <TabBarSurface style={styles.bar}>
        {state.routes.map((route, index) => {
          const name = ICONS[route.name];
          if (!name) return null;
          const focused = state.index === index;
          const title = descriptors[route.key]?.options.title ?? route.name;
          return (
            <Fragment key={route.key}>
              {index === 2 ? addButton : null}
              <Pressable
                role="tab"
                accessibilityLabel={title}
                aria-selected={focused}
                onPress={() => {
                  const event = emitter.emit({
                    type: 'tabPress',
                    target: route.key,
                    canPreventDefault: true,
                  });
                  if (!focused && !event.defaultPrevented) navigateToTab(route.key);
                }}
                testID={`tab-${name}`}
                style={[styles.tab, focused && { backgroundColor: colors.primarySurface }]}
              >
                <TabIcon
                  name={name}
                  color={focused ? colors.primary : colors.text}
                  focused={focused}
                />
                <AppText
                  variant="caption"
                  weight={focused ? 'bold' : 'regular'}
                  // The bar keeps its shape with large text, as the system's does; the name is read out.
                  maxFontSizeMultiplier={1.3}
                  style={styles.label}
                >
                  {title}
                </AppText>
              </Pressable>
            </Fragment>
          );
        })}
      </TabBarSurface>
    </View>
  );
}

let onAddClosed: (() => void) | null = null;

/** The sheet closed without choosing: the focus goes back to "+" (spec 037 AC15). */
export function focusAddButton(): void {
  onAddClosed?.();
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: tokens.space.md,
    paddingTop: tokens.space.sm,
    alignItems: 'center',
  },
  bar: {
    width: '100%',
    maxWidth: tokens.layout.maxContentWidth - tokens.space.md * 2,
    minHeight: 68,
    borderRadius: 34,
    padding: 6,
    gap: 2,
    flexDirection: 'row',
    alignItems: 'center',
  },
  tab: {
    flex: 1,
    minHeight: 56,
    paddingVertical: tokens.space.xs,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { textAlign: 'center' },
  add: {
    width: 56,
    height: 56,
    borderRadius: tokens.radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
