export type AppThemeId = 'cyberpunk-green' | 'solar-orange';

export interface AppThemeOption {
  id: AppThemeId;
  name: string;
  tagline: string;
  accent: string;
  accentSoft: string;
  secondary: string;
  bg: string;
  surface: string;
  elevated: string;
}

export const APP_THEME_STORAGE_KEY = 'pkall:app-theme';

export const CYBERPUNK_GREEN_THEME: AppThemeOption = {
  id: 'cyberpunk-green',
  name: 'Neon Green',
  tagline: 'Classic PK All neon palette',
  accent: '#00FF66',
  accentSoft: '#00E676',
  secondary: '#00FF66',
  bg: '#050806',
  surface: '#0B110D',
  elevated: '#101B14',
};

export const SOLAR_ORANGE_THEME: AppThemeOption = {
  id: 'solar-orange',
  name: 'Solar Orange',
  tagline: 'High-energy 2026 orange palette',
  accent: '#FF7A00',
  accentSoft: '#FF9500',
  secondary: '#FFB000',
  bg: '#080604',
  surface: '#120C07',
  elevated: '#1B120A',
};

export const APP_THEMES: AppThemeOption[] = [
  CYBERPUNK_GREEN_THEME,
  SOLAR_ORANGE_THEME,
];

function normalizeThemeId(raw: string | null | undefined): AppThemeId {
  return raw === 'solar-orange' ? 'solar-orange' : 'cyberpunk-green';
}

export function getSavedAppTheme(): AppThemeId {
  if (typeof window === 'undefined') return 'cyberpunk-green';
  try {
    return normalizeThemeId(window.localStorage.getItem(APP_THEME_STORAGE_KEY));
  } catch {
    return 'cyberpunk-green';
  }
}

export function applyAppTheme(themeId?: AppThemeId): AppThemeId {
  const next = normalizeThemeId(themeId ?? getSavedAppTheme());
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-pk-theme', next);
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(APP_THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota issues
    }
  }
  return next;
}
