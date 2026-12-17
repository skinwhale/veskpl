import { chromium } from 'playwright';

// The site is light unless the visitor chose dark (founder, 2026-12-03), so a
// dark device setting alone leaves a page light. A test that opens a context
// with `colorScheme: 'dark'` means the site's dark theme, so this gives the
// context the visitor's saved choice as well, before any page script runs.
// It never replaces a choice the page itself saved. Without JavaScript there
// is no saved choice, and the page is light.
//
// Exports only: node --test runs every file under test/, helpers included.

export const themeStorageKey = 'valstara-theme';

/** Saves the dark choice for every page the context or page opens next. */
export function chooseDark(target) {
  return target.addInitScript((key) => {
    try {
      if (globalThis.localStorage.getItem(key) === null)
        globalThis.localStorage.setItem(key, 'dark');
    } catch {
      // A page without storage, such as about:blank.
    }
  }, themeStorageKey);
}

/** Marks every page the context opens dark, for pages with no theme script. */
export function markDark(context) {
  return context.addInitScript(() => {
    globalThis.document.addEventListener('DOMContentLoaded', () => {
      globalThis.document.documentElement.dataset.theme = 'dark';
    });
  });
}

/** chromium.connect, with `colorScheme: 'dark'` meaning the dark theme. */
export async function connectBrowser(...connectArguments) {
  const browser = await chromium.connect(...connectArguments);
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options = {}) => {
    const context = await newContext(options);
    if (options.colorScheme === 'dark') await chooseDark(context);
    return context;
  };
  return browser;
}
