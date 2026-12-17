import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { validateLandingFinal } from '../../src/content/landing-final.ts';
import {
  checkHeroLead,
  checkHeroLogoMap,
  parseLandingHero,
} from '../../src/content/landing-hero.ts';
import { landingCopy } from '../../src/copy/landing.ts';
import { validateProviderShowcase } from '../../src/content/provider-showcase.ts';
import { readPriceSiteInputs } from '../../src/server/prices/files.ts';
import { resolveHeroCards } from '../../src/server/prices/hero.ts';
import { createPriceSite } from '../../src/server/prices/site.ts';

const entries: unknown = JSON.parse(
  await readFile('src/content/provider-showcase.json', 'utf8'),
);
const providers = await validateProviderShowcase(entries);
// E11.9-03: the hero lead names only launch providers.
checkHeroLead(landingCopy.hero.leadProviders, providers);
// E11.9-04: the hero's products and its launch-service logo map. Every mapped
// name is a showcase entry with a logo, and every launch service is mapped.
const hero = parseLandingHero(
  JSON.parse(await readFile('src/content/landing-hero.json', 'utf8')),
  providers,
);
// The price data comes from this script's own checkout, the files the build
// bundles (src/server/prices/bundled.ts), like the copy imported above.
const priceInputs = await readPriceSiteInputs(
  fileURLToPath(new URL('../..', import.meta.url)),
);
checkHeroLogoMap(
  hero,
  (
    priceInputs.catalogue as {
      services: { service_id: string; status: string }[];
    }
  ).services,
);
// Each product is a launch product inside the founder's discount range, with
// the offers on or off.
const site = createPriceSite(priceInputs);
for (const offersOn of [false, true])
  resolveHeroCards({
    site,
    content: hero,
    providers,
    offersOn,
    logoSize: () => null,
  });
// E11.5-11p: so must the final call to action's three banners.
validateLandingFinal(
  JSON.parse(await readFile('src/content/landing-final.json', 'utf8')),
  providers,
);
