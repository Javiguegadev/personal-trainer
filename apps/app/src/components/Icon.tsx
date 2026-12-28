import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';

/** Stroke paths on a 24 px grid; a circle or a box is a path too, so every icon draws the same way. */
const PATHS = {
  plus: ['M12 5v14M5 12h14'],
  close: ['M6 6l12 12M18 6 6 18'],
  user: ['M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z', 'M4.5 20c1.2-4 4-5.5 7.5-5.5s6.3 1.5 7.5 5.5'],
  chat: ['M4 5h16v11H10l-4 4v-4H4Z'],
  camera: ['M4 8h3l2-3h6l2 3h3v11H4Z', 'M12 9.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z'],
  search: ['M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z', 'm16 16 4 4'],
  play: ['M8 5v14l11-7Z'],
  activity: ['M3 12h4l3-7 4 14 3-7h4'],
  water: ['M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z'],
  weight: [
    'M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Z',
    'M8 9a6 6 0 0 1 8 0l-3 3h-2Z',
  ],
  torch: ['M13 3 5 14h6l-1 7 8-11h-6Z'],
  image: ['M4 5h16v14H4Z', 'm4 16 5-5 4 4 3-3 4 4'],
  pencil: ['M4 20l1-4L16 5l3 3L8 19Z'],
  microphone: [
    'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z',
    'M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
  ],
} as const;

export type IconName = keyof typeof PATHS;

/** A line icon (iOS, Android and web); decorative: its button or label carries the name. */
export function Icon({
  name,
  color,
  size = 24,
}: {
  name: IconName;
  color: ColorValue;
  size?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {PATHS[name].map((d) => (
        <Path
          key={d}
          d={d}
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      ))}
    </Svg>
  );
}
