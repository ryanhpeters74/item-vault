/** Hubertech palette: dark navy/indigo primary, deep purple accent, high-contrast neutrals. */

export const palette = {
  navy900: '#0E1330',
  navy800: '#1B2347',
  indigo700: '#2E3A87',
  indigo500: '#4A58C9',
  purple700: '#4B1F7A',
  purple500: '#6D3BB0',
  purple100: '#EDE4F7',
  neutral0: '#FFFFFF',
  neutral50: '#F5F6FA',
  neutral200: '#D9DCE6',
  neutral600: '#5A5F73',
  neutral900: '#11131A',
  warning: '#B26A00',
  warningBg: '#FFF3D6',
  danger: '#B3261E',
  dangerBg: '#FCE4E2',
} as const;

export interface Theme {
  dark: boolean;
  colors: {
    background: string;
    surface: string;
    text: string;
    textMuted: string;
    border: string;
    primary: string;
    onPrimary: string;
    accent: string;
    confidenceMedium: string;
    confidenceMediumBg: string;
    confidenceLow: string;
    confidenceLowBg: string;
  };
}

export const lightTheme: Theme = {
  dark: false,
  colors: {
    background: palette.neutral50,
    surface: palette.neutral0,
    text: palette.neutral900,
    textMuted: palette.neutral600,
    border: palette.neutral200,
    primary: palette.navy800,
    onPrimary: palette.neutral0,
    accent: palette.purple700,
    confidenceMedium: palette.warning,
    confidenceMediumBg: palette.warningBg,
    confidenceLow: palette.danger,
    confidenceLowBg: palette.dangerBg,
  },
};

export const darkTheme: Theme = {
  dark: true,
  colors: {
    background: palette.navy900,
    surface: palette.navy800,
    text: palette.neutral50,
    textMuted: palette.neutral200,
    border: palette.indigo700,
    primary: palette.indigo500,
    onPrimary: palette.neutral0,
    accent: palette.purple500,
    confidenceMedium: '#FFC657',
    confidenceMediumBg: '#3A2E10',
    confidenceLow: '#FF8A80',
    confidenceLowBg: '#3D1614',
  },
};
