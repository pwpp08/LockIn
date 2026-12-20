import { Platform } from 'react-native';

/**
 * Dark, warm gray (not black), built around the blue dome. Blue is the brand
 * (character, main actions, study time); olive marks breaks and "done"; orange is
 * for the dome's small accessories and the "now" line. Never pink.
 * `ink` is the light text colour. On blue, olive or any light fill, text and
 * icons use `onAccent` instead (dark on blue is 6.0:1).
 */
export const Colors = {
  bg: '#262523',
  surface: '#33312E',
  surfaceHigh: '#403D39',
  line: 'rgba(242, 239, 233, 0.12)',
  ink: '#F2EFE9',
  inkMuted: 'rgba(242, 239, 233, 0.62)',
  onAccent: '#1E1D1B',
  blue: '#8EA4BA',
  blueSoft: '#46525F',
  blueMist: '#2E353C',
  olive: '#9AA851',
  oliveSoft: '#3D4230',
  orange: '#F0A05A',
  /** Deleting. */
  danger: '#F0776A',
  dangerSoft: 'rgba(240, 119, 106, 0.16)',
  white: '#FFFFFF',
  /** The light rim around the dome's hat, so the black cap reads on dark gray. */
  hatOutline: 'rgba(242, 239, 233, 0.7)',
  /** Full-screen timer: a step darker than the app, calm on a lock screen at night. */
  night: '#1A1917',
  nightSurface: '#2A2825',
  nightBlue: '#3A4652',
  nightOlive: '#3C3F2A',
  nightText: 'rgba(242, 239, 233, 0.62)',
  nightOutline: 'rgba(242, 239, 233, 0.7)',
} as const;

export type ColorName = keyof typeof Colors;

/** Font family names as registered by useFonts in the root layout. */
export const Fonts = {
  display: 'BricolageGrotesque_800ExtraBold',
  displayBold: 'BricolageGrotesque_700Bold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemiBold: 'Inter_600SemiBold',
  bodyBold: 'Inter_700Bold',
} as const;

export const Type = {
  display: { fontFamily: Fonts.display, fontSize: 44, lineHeight: 44 * 0.98, letterSpacing: -0.9 },
  title: { fontFamily: Fonts.display, fontSize: 32, lineHeight: 32 * 1.05, letterSpacing: -0.6 },
  heading: { fontFamily: Fonts.displayBold, fontSize: 22, lineHeight: 26, letterSpacing: -0.3 },
  body: { fontFamily: Fonts.body, fontSize: 16, lineHeight: 16 * 1.45 },
  bodyStrong: { fontFamily: Fonts.bodySemiBold, fontSize: 16, lineHeight: 16 * 1.45 },
  small: { fontFamily: Fonts.bodyMedium, fontSize: 13, lineHeight: 18 },
  /** Task sizes carry importance: Fontos / Normál / Ráér. */
  taskHigh: { fontFamily: Fonts.displayBold, fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  taskNormal: { fontFamily: Fonts.bodyMedium, fontSize: 17, lineHeight: 24 },
  taskLow: { fontFamily: Fonts.body, fontSize: 14, lineHeight: 20 },
} as const;

export type TypeVariant = keyof typeof Type;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const Radius = {
  card: 24,
  pill: 999,
} as const;

export const MaxContentWidth = 720;

/** Height reserved at the bottom of scroll views for the floating tab bar. */
export const TabBarSpace = Platform.select({ web: 104, default: 112 });
