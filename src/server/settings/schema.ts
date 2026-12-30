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

/**
 * The 249 officially assigned ISO 3166-1 alpha-2 country codes: the countries
 * a member can name when they enter Giveaway 1 (E4-14), and the only values
 * `campaign.giveaway1.openCountries` accepts.
 */
export const isoCountryCodes: readonly string[] = Object.freeze(
  [
    'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE ',
    'BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD ',
    'CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM ',
    'DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF ',
    'GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ',
    'ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN ',
    'KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME ',
    'MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA ',
    'NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM ',
    'PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI ',
    'SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK ',
    'TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI ',
    'VN VU WF WS YE YT ZA ZM ZW',
  ]
    .join('')
    .split(' '),
);
const isoCountries = new Set(isoCountryCodes);
const countryCode = z.string().refine((value) => isoCountries.has(value));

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
        cap: positiveInteger,
      }),
      prizeHoldDays: positiveInteger,
      // The days a drawn winner has before the deadline sweep replaces them
      // (E4-09 item 20); the draw refuses while it is empty.
      winnerResponseDays: positiveInteger.nullable(),
      // E4-14: the countries whose residents hold entries, as ISO 3166-1
      // alpha-2 codes, each once. Empty until the founder supplies them
      // (FOUNDER-INPUT P-056); while empty, `giveaway.open` cannot be
      // switched on and nobody holds an entry.
      openCountries: z
        .array(countryCode)
        .refine((codes) => new Set(codes).size === codes.length),
    }),
    // Every place is ranked by net fee revenue (PL-OQ-08, amended
    // 2026-12-29); nothing is drawn. It runs `durationMonths` from launch.
    competition: z.strictObject({
      topN: positiveInteger,
      poolMinor: minor.nullable(),
      currency: currency.nullable(),
      durationMonths: positiveInteger,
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
  // E5-17 (PL-OQ-14, founder 2026-12-29): the company that runs Velskins.
  // The name and address show in the footer, the organisation metadata and
  // every e-mail footer; the registration number is for the legal pages and
  // nothing renders it yet.
  company: z.strictObject({
    name: text.nullable(),
    address: text.nullable(),
    registrationNumber: text.nullable(),
  }),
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
