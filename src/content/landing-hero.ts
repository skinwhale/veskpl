import type { Provider } from './provider-showcase.ts';

// The banner colour and logo-size helpers moved to the shared provider banner
// module (E11.5-11d); they stay importable from here.
export {
  bannerForeground,
  bannerTone,
  relativeLuminance,
  svgIntrinsicSize,
} from '../components/provider-banner.ts';

/** One product in a hero card: a catalogue plan for a term in months. */
export interface HeroOffer {
  readonly service_id: string;
  readonly plan_id: string;
  readonly term_months: number;
  /**
   * The founder's price. Its discount is computed from the published list
   * price, so a changed list price changes the discount.
   */
  readonly valstara_price?: string;
  /** The founder's discount, for a product whose price is not set yet. */
  readonly percent?: number;
}

/**
 * src/content/landing-hero.json: the hero's three cards of three products,
 * the founder's discount range and "more products" figure, and the showcase
 * name whose logo each launch service shows (founder, 2026-12-03).
 */
export interface LandingHeroContent {
  /** The market whose list prices the offers are compared with. */
  readonly market: string;
  readonly discount: { readonly minimum: number; readonly maximum: number };
  readonly moreProducts: number;
  readonly cards: readonly (readonly HeroOffer[])[];
  readonly logos: Readonly<Record<string, string>>;
}

export const heroCardCount = 3;
export const heroOffersPerCard = 3;

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function onlyKeys(
  entry: Record<string, unknown>,
  keys: readonly string[],
  label: string,
): void {
  for (const key of Object.keys(entry))
    if (!keys.includes(key)) throw new Error(`${label} has unknown key ${key}`);
}

function text(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '')
    throw new Error(`${label} must be a non-empty string`);
  return value;
}

function wholeNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1)
    throw new Error(`${label} must be a whole number above 0`);
  return value;
}

function offer(value: unknown, label: string): HeroOffer {
  const entry = record(value, label);
  onlyKeys(
    entry,
    ['service_id', 'plan_id', 'term_months', 'valstara_price', 'percent'],
    label,
  );
  const base = {
    service_id: text(entry.service_id, `${label} service_id`),
    plan_id: text(entry.plan_id, `${label} plan_id`),
    term_months: wholeNumber(entry.term_months, `${label} term_months`),
  };
  const priced = entry.valstara_price !== undefined;
  if (priced === (entry.percent !== undefined))
    throw new Error(`${label} needs either valstara_price or percent`);
  if (!priced)
    return {
      ...base,
      percent: wholeNumber(entry.percent, `${label} percent`),
    };
  const price = text(entry.valstara_price, `${label} valstara_price`);
  if (!/^(?:0|[1-9]\d*)\.\d{2}$/u.test(price))
    throw new Error(`${label} valstara_price must be written like "11.99"`);
  return { ...base, valstara_price: price };
}

/**
 * Reads landing-hero.json: three cards of three different products, and a
 * logo map whose every name is a showcase entry with a logo. Whether each
 * offer is a launch product inside the discount range is checked against the
 * price data when the cards are resolved (`src/server/prices/hero.ts`).
 */
export function parseLandingHero(
  input: unknown,
  providers: readonly Pick<Provider, 'name' | 'logo'>[],
): LandingHeroContent {
  const entry = record(input, 'Landing hero');
  onlyKeys(
    entry,
    ['market', 'discount', 'more_products', 'cards', 'logos'],
    'Landing hero',
  );
  const market = text(entry.market, 'Landing hero market');
  if (!/^[A-Z]{2}$/u.test(market))
    throw new Error('Landing hero market must be an ISO 3166-1 alpha-2 code');
  const range = record(entry.discount, 'Landing hero discount');
  onlyKeys(range, ['minimum', 'maximum'], 'Landing hero discount');
  const discount = {
    minimum: wholeNumber(range.minimum, 'Landing hero minimum discount'),
    maximum: wholeNumber(range.maximum, 'Landing hero maximum discount'),
  };
  if (discount.minimum >= discount.maximum || discount.maximum >= 100)
    throw new Error('Landing hero discount must be a range below 100');
  if (!Array.isArray(entry.cards) || entry.cards.length !== heroCardCount)
    throw new Error(`Landing hero must have ${heroCardCount} cards`);
  const cards = entry.cards.map((card, index) => {
    const label = `Landing hero card ${index + 1}`;
    if (!Array.isArray(card) || card.length !== heroOffersPerCard)
      throw new Error(`${label} must have ${heroOffersPerCard} products`);
    return card.map((value, position) =>
      offer(value, `${label} product ${position + 1}`),
    );
  });
  const seen = new Set<string>();
  for (const item of cards.flat()) {
    const key = `${item.service_id}/${item.plan_id}/${item.term_months}`;
    if (seen.has(key)) throw new Error(`Landing hero repeats ${key}`);
    seen.add(key);
  }
  const map = record(entry.logos, 'Landing hero logos');
  const logos: Record<string, string> = {};
  for (const [serviceId, value] of Object.entries(map)) {
    const name = text(value, `Landing hero logo for ${serviceId}`);
    const provider = providers.find((item) => item.name === name);
    if (provider === undefined || provider.logo.trim() === '')
      throw new Error(
        `Landing hero logo for ${serviceId} names a provider the showcase lacks: ${name}`,
      );
    logos[serviceId] = name;
  }
  return {
    market,
    discount,
    moreProducts: wholeNumber(
      entry.more_products,
      'Landing hero more_products',
    ),
    cards,
    logos,
  };
}

/**
 * Every catalogue service with status `launch` maps to a showcase name, and
 * every key is a catalogue service, so any entry `price-index validate`
 * accepts for the hero always has its real logo (D-112 Q4 A).
 */
export function checkHeroLogoMap(
  content: Pick<LandingHeroContent, 'logos'>,
  services: readonly { service_id: string; status: string }[],
): void {
  const known = new Set(services.map((service) => service.service_id));
  for (const serviceId of Object.keys(content.logos))
    if (!known.has(serviceId))
      throw new Error(
        `Landing hero logo map names a service the catalogue lacks: ${serviceId}`,
      );
  for (const service of services)
    if (service.status === 'launch' && !(service.service_id in content.logos))
      throw new Error(
        `Landing hero logo map has no showcase name for the launch service ${service.service_id}`,
      );
}

/**
 * The providers the hero lead names. Each must be a distinct launch provider.
 */
export function checkHeroLead(
  named: readonly string[],
  providers: readonly Pick<Provider, 'name'>[],
): void {
  if (named.length === 0) throw new Error('The hero lead names no provider');
  if (new Set(named).size !== named.length)
    throw new Error('The hero lead repeats a provider');
  const showcase = new Set(providers.map((provider) => provider.name));
  for (const name of named) {
    if (!showcase.has(name))
      throw new Error(`The hero lead names a non-launch provider: ${name}`);
  }
}
