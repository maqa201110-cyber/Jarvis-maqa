/**
 * Semantic design tokens for the mobile app.
 *
 * These tokens mirror the naming conventions used in web artifacts (index.css)
 * so that multi-artifact projects share a cohesive visual identity.
 *
 * Replace the placeholder values below with values that match the project's
 * brand. If a sibling web artifact exists, read its index.css and convert the
 * HSL values to hex so both artifacts use the same palette.
 *
 * To add dark mode, add a `dark` key with the same token names.
 * The useColors() hook will automatically pick it up.
 */

const palette = {
  text: '#E9F4FA',
  tint: '#69DCEB',
  background: '#071019',
  foreground: '#E9F4FA',
  card: '#0D1A25',
  cardForeground: '#E9F4FA',
  primary: '#61D9E7',
  primaryForeground: '#06141C',
  secondary: '#132431',
  secondaryForeground: '#C2D6DF',
  muted: '#132431',
  mutedForeground: '#8298A4',
  accent: '#173A45',
  accentForeground: '#A4F2F5',
  destructive: '#F07778',
  destructiveForeground: '#1C090D',
  border: '#1A303D',
  input: '#1A303D',
  surface: '#0A151F',
  elevated: '#10212D',
  cyan: '#70E2EE',
  cyanDim: '#2C8997',
  success: '#71D7AE',
  warning: '#F2C675',
  outline: '#24404E',
};

const colors = {
  light: palette,
  dark: palette,
  radius: 14,
};

export default colors;
