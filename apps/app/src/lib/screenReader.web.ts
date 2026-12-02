/**
 * A browser cannot tell whether a screen reader is on (react-native-web always answers yes), so the
 * web reads it as off: content that grows (the revealed answer, spec 019) stays in a polite live
 * region, which screen readers follow.
 */
export function watchScreenReader(_onChange: (enabled: boolean) => void): void {}
