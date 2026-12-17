import { chromium } from 'playwright';

/** Marks every page the context opens dark, for pages with no theme script. */
export function markDark(context) {
  return context.addInitScript(() => {
    globalThis.document.addEventListener('DOMContentLoaded', () => {
      globalThis.document.documentElement.dataset.theme = 'dark';
    });
  });
}

export function connectBrowser(...connectArguments) {
  return chromium.connect(...connectArguments);
}
