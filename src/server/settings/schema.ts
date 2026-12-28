import { z } from 'zod';

const text = z.string().trim().min(1);
const integer = z.int().nonnegative();
const positiveInteger = z.int().positive();
// A Giveaway 1 entry row is one unit (migration 0026), so a kind's value
// only switches it on (1) or off (0) (E4-07 item 4).
const entryUnit = z.int().min(0).max(1);
const bps = integer.max(10_000);
const minor = z
  .string()
  .regex(/^[0-9]+$/u)
  .transform(BigInt);
const currencies = new Set(Intl.supportedValuesOf('currency'));
const currency = z.string().refine((value) => currencies.has(value));
const host = z.string().regex(z.regexes.domain);
// The providers compare a From domain lowercased (E7-01).
const sendingDomain = host.refine((value) => value === value.toLowerCase());
const url = z.url({ protocol: /^https?$/u, hostname: z.regexes.domain });
const datetime = z.iso.datetime();
const rounding = z.enum(['half_up', 'floor']);

const itemDirectory = 'public/images/items/';
const itemPath = z.string().refine((value) => {
  if (!value.startsWith(itemDirectory) || /[\\%?#\p{Cc}]/u.test(value)) {
    return false;
  }
  return value
    .slice(itemDirectory.length)
    .split('/')
    .every((segment) => segment !== '' && segment !== '.' && segment !== '..');
});

const places = z
  .strictObject({ from: positiveInteger, to: positiveInteger })
  .refine(({ from, to }) => from <= to, { path: ['to'] });

const prizes = z
  .array(
    z.strictObject({
      places,
      label: text,
      valueMinor: minor.nullish(),
      imagePath: itemPath.nullish(),
      kind: z.enum(['item', 'balance']),
      // PL-OQ-08: 1st place is ranked, 2nd to 10th are drawn.
      award: z.enum(['ranked', 'drawn']),
    }),
  )
  .superRefine((rows, context) => {
    for (let index = 1; index < rows.length; index += 1) {
      if (rows[index].places.from <= rows[index - 1].places.to) {
        context.addIssue({ code: 'custom', path: [index, 'places', 'from'] });
      }
    }
  });

const comparison = z
  .strictObject({
    currency,
    defaultPriceMinor: minor,
    pricePresetsMinor: z.array(minor),
    minPriceMinor: minor,
    maxPriceMinor: minor,
    defaultCompetitor: z.string().regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/u),
    maxAgeDays: positiveInteger,
    rounding: z.strictObject({
      sellerFee: rounding,
      withdrawalFee: rounding,
      conversionFee: rounding,
    }),
  })
  .superRefine((settings, context) => {
    const { minPriceMinor, maxPriceMinor } = settings;
    if (minPriceMinor > maxPriceMinor) {
      context.addIssue({ code: 'custom', path: ['maxPriceMinor'] });
      return;
    }
    const inRange = (price: bigint) =>
      price >= minPriceMinor && price <= maxPriceMinor;
    if (!inRange(settings.defaultPriceMinor)) {
      context.addIssue({ code: 'custom', path: ['defaultPriceMinor'] });
    }
    for (const [index, price] of settings.pricePresetsMinor.entries()) {
      if (!inRange(price)) {
        context.addIssue({
          code: 'custom',
          path: ['pricePresetsMinor', index],
        });
      }
    }
  });

export const campaignSettingsSchema = z.strictObject({
  launch: z.strictObject({
    month: z.string().regex(/^[0-9]{4}-(?:0[1-9]|1[0-2])$/u),
    at: datetime.nullable(),
  }),
  fees: z.strictObject({
    sellerFeeBps: bps,
    buyerFeeBps: bps,
    withdrawalFeeBps: bps,
  }),
  site: z.strictObject({
    canonicalHost: host,
    marketplaceUrl: url.nullable(),
  }),
  comparison,
  campaign: z.strictObject({
    giveaway1: z.strictObject({
      prizeName: text.nullable(),
      prizeValueMinor: minor.nullable(),
      currency: currency.nullable(),
      imagePath: itemPath.nullable(),
      drawAt: datetime.nullable(),
      entries: z.strictObject({
        join: entryUnit,
        referralPerFriend: entryUnit,
        referralMax: integer,
        xShare: integer,
        discordJoin: integer,
        cap: positiveInteger,
      }),
      prizeHoldDays: positiveInteger,
      // FOUNDER-INPUT P-050: the days a drawn winner has before the deadline
      // sweep replaces them; empty until the founder sets it (E4-09 item 20).
      winnerResponseDays: positiveInteger.nullable(),
    }),
    // Giveaway 2 is the competition's draw (PL-OQ-08): its settings are
    // the competition's, and campaign.giveaway2 is gone (E4-12).
    competition: z.strictObject({
      topN: positiveInteger,
      poolMinor: minor.nullable(),
      currency: currency.nullable(),
      // Net fee revenue per entry in the 2nd-to-10th place draw.
      entryUnitMinor: minor.nullable(),
      prizes,
      prizeHoldDays: positiveInteger,
    }),
  }),
  leaderboard: z.strictObject({
    // leaderboard_snapshot holds at most 10 rows (valid_leaderboard_entries).
    publicRows: positiveInteger.max(10),
    snapshotMinutes: positiveInteger,
  }),
  partners: z.strictObject({
    commissionBps: bps,
    replyWithinDays: positiveInteger,
    signupLinkTtlDays: positiveInteger,
  }),
  session: z.strictObject({
    maxAgeDays: positiveInteger,
    idleDays: positiveInteger,
  }),
  steam: z.strictObject({
    profileRefreshHours: positiveInteger,
    recheckCooldownMinutes: positiveInteger,
  }),
  // E4-08: how long a code the Discord bot issued stays valid.
  giveaway: z.strictObject({ discordCodeTtlMinutes: positiveInteger }),
  verification: z.strictObject({ tokenHours: positiveInteger }),
  // The two sending domains stay distinct (E7-01): either may be empty, and
  // what depends on an empty one stays off.
  email: z
    .strictObject({
      fromName: text,
      transactionalDomain: sendingDomain.nullable(),
      broadcastDomain: sendingDomain.nullable(),
    })
    .refine(
      ({ transactionalDomain, broadcastDomain }) =>
        transactionalDomain === null ||
        broadcastDomain === null ||
        transactionalDomain.toLowerCase() !== broadcastDomain.toLowerCase(),
      { path: ['broadcastDomain'] },
    ),
  contact: z.strictObject({ email: z.email().nullable() }),
  social: z.strictObject({
    x: url.nullable(),
    discord: url.nullable(),
    youtube: url.nullable(),
    tiktok: url.nullable(),
    instagram: url.nullable(),
    reddit: url.nullable(),
  }),
  trustpilot: z.strictObject({ url: url.nullable() }),
  hero: z.strictObject({ imagePath: itemPath.nullable() }),
});

export type CampaignSettings = z.infer<typeof campaignSettingsSchema>;
