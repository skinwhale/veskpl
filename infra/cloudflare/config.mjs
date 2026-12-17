import process from 'node:process';
import { URL } from 'node:url';

import { z } from 'zod';

const zone = z
  .string()
  .max(253)
  .regex(
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/iu,
  );
const origin = z
  .string()
  .regex(/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?\/?$/iu)
  .pipe(z.url());

const zoneResult = zone.safeParse(process.env.CLOUDFLARE_ZONE_NAME);
if (!zoneResult.success) {
  throw new Error('CLOUDFLARE_ZONE_NAME must be set to a DNS zone name');
}
const originResult = origin.safeParse(process.env.SITE_ORIGIN);
if (!originResult.success) {
  throw new Error('SITE_ORIGIN must be set to a bare HTTPS origin');
}

export const zoneName = zoneResult.data.toLowerCase();
export const wwwName = `www.${zoneName}`;
export const siteOrigin = new URL(originResult.data).origin;
