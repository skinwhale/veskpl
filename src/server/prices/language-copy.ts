import { pricesCopy } from '../../copy/prices.ts';
import { pageCopy } from '../languages/copy.ts';
import {
  formatLanguageDate,
  formatLanguagePrice,
} from '../languages/locale.ts';
import type { PageLanguage } from '../languages/routes.ts';

export function priceCopyFor(context?: PageLanguage): typeof pricesCopy {
  if (context === undefined || context.language === 'en') return pricesCopy;
  const { language } = context;
  const copy = pageCopy(context, 'prices', { pricesCopy }).pricesCopy;
  return {
    ...copy,
    dayText: (date) =>
      formatLanguageDate(language, date, { dateStyle: 'long' }),
    monthText: (date) =>
      formatLanguageDate(language, date, { month: 'long', year: 'numeric' }),
    page: {
      ...copy.page,
      price: (amount, currency) =>
        formatLanguagePrice(language, amount, currency),
    },
  };
}
