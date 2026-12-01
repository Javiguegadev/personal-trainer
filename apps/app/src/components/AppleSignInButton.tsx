export interface AppleSignInButtonProps {
  onPress: () => void;
  /** Supabase is signing in: the button shows a spinner. */
  loading: boolean;
  /** Another sign-in is running. */
  disabled: boolean;
}

/**
 * "Continuar con Apple" exists on iOS only (spec 018 AC10, `AppleSignInButton.ios.tsx`): Android and
 * the web show nothing.
 */
export function AppleSignInButton(_props: AppleSignInButtonProps): null {
  return null;
}
