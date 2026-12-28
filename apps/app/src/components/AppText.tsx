import { tokens, type Palette } from '@pt/ui';
import { Text, type TextProps } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { fontStyle, type FontWeight } from '@/lib/fonts';

type Variant = keyof typeof tokens.fontSize;
type Tone = 'default' | 'muted' | 'primary' | 'danger' | 'warning' | 'info' | 'success';

const TONE: Record<Tone, keyof Palette> = {
  default: 'text',
  muted: 'textMuted',
  primary: 'primary',
  danger: 'danger',
  warning: 'warning',
  info: 'info',
  success: 'success',
};

export interface AppTextProps extends TextProps {
  variant?: Variant;
  tone?: Tone;
  weight?: FontWeight;
}

/** Text with the design-system sizes and theme colors. Titles are exposed as headers. */
export function AppText({
  variant = 'body',
  tone = 'default',
  weight,
  style,
  ...rest
}: AppTextProps) {
  const { colors } = useTheme();
  const isHeading = variant === 'title' || variant === 'display';
  const face = weight ?? (isHeading ? 'bold' : variant === 'label' ? 'semibold' : 'regular');
  return (
    <Text
      accessibilityRole={isHeading ? 'header' : undefined}
      style={[
        {
          color: colors[TONE[tone]],
          fontSize: tokens.fontSize[variant],
          lineHeight: Math.round(tokens.fontSize[variant] * (isHeading ? 1.2 : 1.45)),
          letterSpacing: isHeading ? -0.5 : 0,
        },
        fontStyle(face),
        style,
      ]}
      {...rest}
    />
  );
}
