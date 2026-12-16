import { Stack } from 'expo-router';

export default function SettingsLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="profile" />
      <Stack.Screen name="privacy" />
      <Stack.Screen name="sources" />
      <Stack.Screen name="health" />
      <Stack.Screen name="week" />
      <Stack.Screen name="about-me" />
      <Stack.Screen name="alias" />
      <Stack.Screen name="numbers" />
      <Stack.Screen name="professional" />
      <Stack.Screen name="my-professionals" />
      <Stack.Screen name="pro-link/[id]" />
      <Stack.Screen name="proposal/[id]" />
    </Stack>
  );
}
