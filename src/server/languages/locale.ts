import type { SiteLanguage } from './config.ts';

/** Use a fixed time zone so a calendar date is the same across all hosts. */
export function formatLanguageDate(
  language: SiteLanguage,
  date: string,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat(language, {
    ...options,
    timeZone: 'UTC',
  }).format(new Date(date));
}

export function formatLanguagePrice(
  language: SiteLanguage,
  amount: string,
  currency: string,
): string {
  const fractionDigits = amount.split('.')[1]?.length ?? 0;
  return new Intl.NumberFormat(language, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(Number(amount));
}
