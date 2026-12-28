import { Tabs } from 'expo-router';
import { TabBar } from '@/components/TabBar';
import { useI18n } from '@/hooks/useI18n';

/**
 * The tab shell (spec 003 AC1, spec 037 AC6): Hoy, Comida, Entreno and Salud, with "+" in the middle of
 * the bar. JS tabs from expo-router, which render the same on iOS, Android and web. Salud keeps the path
 * it had as Progreso.
 */
export default function TabsLayout() {
  const { t } = useI18n();
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="index" options={{ title: t.tabs.today }} />
      <Tabs.Screen name="food" options={{ title: t.tabs.food }} />
      <Tabs.Screen name="training" options={{ title: t.tabs.training }} />
      <Tabs.Screen name="progress" options={{ title: t.tabs.progress }} />
    </Tabs>
  );
}
