import type { Provider } from '../../content/provider-showcase.ts';

// S-02: the marks a price page shows beside a name, so a visitor who scans
// the page recognises a service or a country before reading it. A service's
// mark is the provider logo the landing shows for it, through the landing
// hero's logo map (service ID → showcase name); a market's is its flag, a
// same-origin file in public/images/flags/. Either is decorative: the name is
// always printed beside it. A service or market without a mark shows its name
// alone.

/** A provider logo, on the light chip, or the ink chip for a white-only mark. */
export interface ServiceMark {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly ink: boolean;
}

/** A national flag, drawn 4:3. */
export interface MarketFlag {
  readonly src: string;
  readonly width: number;
  readonly height: number;
}

/** The flags' own aspect: flag-icons' 4x3 set. */
const flagWidth = 4;
const flagHeight = 3;

/** `/public/images/flags/se.svg` → `SE`, for every flag file the build holds. */
export function flagCodes(files: Iterable<string>): ReadonlySet<string> {
  const codes = new Set<string>();
  for (const file of files) {
    const code = /\/images\/flags\/([a-z]{2})\.svg$/u.exec(file)?.[1];
    if (code !== undefined) codes.add(code.toUpperCase());
  }
  return codes;
}

/** The market's flag, or null when the build holds no flag for it. */
export function marketFlag(
  market: string,
  codes: ReadonlySet<string>,
): MarketFlag | null {
  if (!/^[A-Z]{2}$/u.test(market) || !codes.has(market)) return null;
  return {
    src: `/images/flags/${market.toLowerCase()}.svg`,
    width: flagWidth,
    height: flagHeight,
  };
}

/**
 * The service's logo, or null when the landing hero's logo map or the
 * showcase does not know it. `logoSize` reads the logo's declared size, so
 * the image reserves its box before it loads.
 */
export function serviceMark(
  serviceId: string,
  logos: Readonly<Record<string, string>>,
  providers: readonly Provider[],
  logoSize: (logo: string) => { width: number; height: number } | null,
): ServiceMark | null {
  const showcaseName = Object.hasOwn(logos, serviceId)
    ? logos[serviceId]
    : undefined;
  if (showcaseName === undefined) return null;
  const provider = providers.find((item) => item.name === showcaseName);
  if (provider === undefined) return null;
  const size = logoSize(provider.logo);
  if (size === null) return null;
  return {
    src: provider.logo,
    width: size.width,
    height: size.height,
    ink: provider.chipTone === 'dark',
  };
}
