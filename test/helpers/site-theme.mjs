import { chromium } from 'playwright';

/** Marks every page the context opens dark, for pages with no theme script. */
export function markDark(context) {
  return context.addInitScript(() => {
    globalThis.document.addEventListener('DOMContentLoaded', () => {
      globalThis.document.documentElement.dataset.theme = 'dark';
    });
  });
}

export async function connectBrowser(...connectArguments) {
  const browser = await chromium.connect(...connectArguments);
  browser.newContext = browser.newContext.bind(browser);
  return browser;
}
