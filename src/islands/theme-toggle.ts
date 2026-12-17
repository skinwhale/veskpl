export const themePreferenceKey = 'valstara-theme';

export type Theme = 'dark' | 'light';

export function isTheme(value: string | null): value is Theme {
  return value === 'dark' || value === 'light';
}

/** Light unless the visitor chose dark (founder, 2026-12-03). */
export function resolveTheme(storedTheme: string | null): Theme {
  return isTheme(storedTheme) ? storedTheme : 'light';
}

export function readThemePreference(): Theme | null {
  try {
    const storedTheme = localStorage.getItem('valstara-theme');
    return isTheme(storedTheme) ? storedTheme : null;
  } catch {
    return null;
  }
}

export function writeThemePreference(theme: Theme): void {
  try {
    localStorage.setItem('valstara-theme', theme);
  } catch {
    // The active page can still use its data-theme attribute.
  }
}

export const themeBootstrapScript = String.raw`
  (() => {
    try {
      const theme = localStorage.getItem('valstara-theme');
      if (theme === 'dark' || theme === 'light') {
        document.documentElement.dataset.theme = theme;
      }
    } catch {
      // Without storage the page stays light.
    }
  })();
`;
