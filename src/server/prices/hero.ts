import type {
  HeroOffer,
  LandingHeroContent,
} from '../../content/landing-hero.ts';
import type { Provider } from '../../content/provider-showcase.ts';
import { landingCopy } from '../../copy/landing.ts';
import type { HeroPlan, PriceSite } from './site.ts';

// The landing hero's three cards of three products (founder, 2026-12-03).
// The products, the founder's prices and the founder's discounts come from
// src/content/landing-hero.json. A priced product's discount is computed from
// the published list price and rounded down, so it never overstates, and a
// discount outside the founder's range fails the build rather than ship.
// With `landing.offers` off no price and no discount is shown.

/** The hero data cannot be shown honestly, so the build fails. */
export class HeroCardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HeroCardError';
  }
}

/** A product's founder price beside the list price it is compared with. */
export interface HeroPrice {
  readonly list: string;
  readonly valstara: string;
}

export interface HeroProduct {
  readonly serviceId: string;
  readonly planId: string;
  readonly termMonths: number;
  /** The showcase entry whose logo the row shows. */
  readonly provider: Provider;
  readonly logoWidth: number;
  readonly logoHeight: number;
  /** "Netflix Premium (4K)". */
  readonly name: string;
  /** "12 months". */
  readonly term: string;
  /** Null while offers are off. */
  readonly percent: number | null;
  /** "58% off", or null while offers are off. */
  readonly discount: string | null;
  /** Null while offers are off, or until the founder sets a price. */
  readonly price: HeroPrice | null;
}

export interface HeroCard {
  readonly position: number;
  /** "1–3 months". */
  readonly heading: string;
  readonly products: readonly HeroProduct[];
}

export interface HeroCards {
  readonly cards: readonly HeroCard[];
  /** The line under the cards. */
  readonly more: string;
}

export interface HeroCardInputs {
  readonly site: Pick<PriceSite, 'heroPlan'>;
  readonly content: LandingHeroContent;
  readonly providers: readonly Provider[];
  /** `landing.offers`. */
  readonly offersOn: boolean;
  /** A logo's intrinsic size, so the image reserves its box before it loads. */
  readonly logoSize: (logo: string) => { width: number; height: number } | null;
}

/** An exact two-decimal amount in cents. */
function cents(amount: string, label: string): number {
  const match = /^(\d+)\.(\d{2})$/u.exec(amount);
  if (match === null)
    throw new HeroCardError(`${label}: ${amount} is not a two-decimal amount`);
  return Number(match[1]) * 100 + Number(match[2]);
}

function dollars(value: number): string {
  return `$${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}`;
}

function launchPlan(
  inputs: HeroCardInputs,
  offer: HeroOffer,
  label: string,
): HeroPlan {
  const plan = inputs.site.heroPlan({
    service_id: offer.service_id,
    plan_id: offer.plan_id,
    market: inputs.content.market,
    term_months: offer.term_months,
  });
  if (plan === null)
    throw new HeroCardError(
      `${label} names a service, plan or market the price configuration does not have`,
    );
  if (plan.serviceStatus !== 'launch')
    throw new HeroCardError(
      `${label} is not a launch service: its catalogue status is ${plan.serviceStatus}`,
    );
  return plan;
}

/** The founder's price against the published list price for the same term. */
function comparison(plan: HeroPlan, price: string, label: string) {
  if (plan.list === null)
    throw new HeroCardError(`${label} has a price but no published list price`);
  if (plan.list.currency !== 'USD' || plan.billingPeriod !== 'month')
    throw new HeroCardError(`${label} needs a monthly list price in USD`);
  const list = cents(plan.list.amount, label) * plan.termMonths;
  const valstara = cents(price, label);
  return {
    percent: Math.floor(((list - valstara) * 100) / list),
    price: { list: dollars(list), valstara: dollars(valstara) },
  };
}

function product(
  inputs: HeroCardInputs,
  offer: HeroOffer,
  label: string,
): HeroProduct {
  const { content, providers, offersOn, logoSize } = inputs;
  const plan = launchPlan(inputs, offer, label);
  const { percent, price } =
    offer.valstara_price === undefined
      ? { percent: offer.percent ?? 0, price: null }
      : comparison(plan, offer.valstara_price, label);
  if (percent < content.discount.minimum || percent > content.discount.maximum)
    throw new HeroCardError(
      `${label} is ${percent}% off, outside ${content.discount.minimum}–${content.discount.maximum}%`,
    );
  const showcaseName = content.logos[plan.serviceId];
  const provider = providers.find((item) => item.name === showcaseName);
  if (showcaseName === undefined || provider === undefined)
    throw new HeroCardError(
      `${label} has no showcase logo in the landing hero logo map`,
    );
  const size = logoSize(provider.logo) ?? { width: 1, height: 1 };
  const copy = landingCopy.hero.cards;
  return {
    serviceId: plan.serviceId,
    planId: plan.planId,
    termMonths: plan.termMonths,
    provider,
    logoWidth: size.width,
    logoHeight: size.height,
    name: copy.name(plan.serviceName, plan.planName),
    term: plan.termText,
    percent: offersOn ? percent : null,
    discount: offersOn ? copy.discount(percent) : null,
    price: offersOn ? price : null,
  };
}

function range(values: readonly number[]): readonly [number, number] {
  return [Math.min(...values), Math.max(...values)];
}

/** The three cards in order, and the line under them. */
export function resolveHeroCards(inputs: HeroCardInputs): HeroCards {
  const { content, offersOn } = inputs;
  const copy = landingCopy.hero.cards;
  return {
    cards: content.cards.map((offers, index): HeroCard => {
      const position = index + 1;
      const products = offers.map((offer, row) =>
        product(inputs, offer, `Hero card ${position} product ${row + 1}`),
      );
      return {
        position,
        heading: copy.terms(
          ...range(products.map(({ termMonths }) => termMonths)),
        ),
        products,
      };
    }),
    more: offersOn
      ? copy.more(content.moreProducts, content.discount)
      : copy.moreWithoutOffers(content.moreProducts),
  };
}
