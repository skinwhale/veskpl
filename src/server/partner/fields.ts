import { z } from 'zod';

import {
  partnerApplicationLimits as limits,
  partnerAudienceSizes,
  partnerChannels,
} from './config.ts';

const platform = z.enum(partnerChannels);
export const partnerContactMethods = [
  'email',
  'discord',
  'whatsapp',
  'telegram',
] as const;

const handle = z
  .string()
  .trim()
  .min(1)
  .max(limits.handleLength)
  .regex(/^[^\p{Cc}\p{Bidi_Control}]+$/u);
const contact = z.discriminatedUnion('method', [
  z.strictObject({
    method: z.literal('email'),
    value: z.string().trim().min(1).max(limits.email),
  }),
  z.strictObject({
    method: z.literal('discord'),
    value: z
      .string()
      .trim()
      .regex(/^@?[A-Za-z0-9_.]{2,32}(?:#[0-9]{4})?$/u),
  }),
  z.strictObject({
    method: z.literal('whatsapp'),
    value: z
      .string()
      .trim()
      .regex(/^\+[1-9][0-9]{6,14}$/u),
  }),
  z.strictObject({
    method: z.literal('telegram'),
    value: z
      .string()
      .trim()
      .regex(/^@?[A-Za-z0-9_]{5,32}$/u),
  }),
]);

export const applicationDetails = z
  .strictObject({
    socialHandles: z
      .partialRecord(platform, handle)
      .refine((handles) => Object.keys(handles).length > 0),
    promotionPlatforms: z.array(platform).min(1).max(partnerChannels.length),
    followerRange: z.enum(partnerAudienceSizes),
    note: z.string().trim().min(1).max(limits.note).nullable(),
    noGambling: z.literal(true),
  })
  .refine(
    ({ socialHandles, promotionPlatforms }) =>
      promotionPlatforms.every((name) => socialHandles[name] !== undefined),
    { path: ['promotionPlatforms'] },
  );

const applicationSchema = z.strictObject({
  details: applicationDetails,
  contact,
});
export const emailApplicationSchema = applicationSchema.extend({
  contact: z.strictObject({
    method: z.literal('email'),
    value: z.string().trim().min(1).max(limits.email),
  }),
});
export type PartnerApplicationFields = z.infer<typeof applicationSchema>;

export const partnerApplicationFieldNames = [
  ...partnerChannels.map((name) => `handle_${name}` as const),
  'promotion_platforms',
  'follower_range',
  'contact_method',
  'email_address',
  'discord_username',
  'whatsapp_number',
  'telegram_username',
  'application_note',
  'no_gambling',
] as const;

export type PartnerApplicationField =
  (typeof partnerApplicationFieldNames)[number];
export type PartnerFieldError = 'required' | 'too_long' | 'invalid';

export const contactInputs = {
  email: { type: 'email', maxLength: limits.email },
  discord: { type: 'text', maxLength: 38 },
  whatsapp: { type: 'tel', maxLength: 16 },
  telegram: { type: 'text', maxLength: 33 },
} as const;

export const contactField = {
  email: 'email_address',
  discord: 'discord_username',
  whatsapp: 'whatsapp_number',
  telegram: 'telegram_username',
} as const;

export type PartnerApplicationValues = Readonly<
  Record<
    Exclude<PartnerApplicationField, 'promotion_platforms' | 'no_gambling'>,
    string
  > & { promotion_platforms: readonly string[]; no_gambling: boolean }
>;

export function readPartnerApplicationValues(
  form: FormData,
): PartnerApplicationValues {
  const text = Object.fromEntries(
    partnerApplicationFieldNames.map((key) => {
      const value = form.get(key);
      return [key, typeof value === 'string' ? value : ''];
    }),
  ) as Record<PartnerApplicationField, string>;
  return {
    ...text,
    promotion_platforms: form
      .getAll('promotion_platforms')
      .filter((value): value is string => typeof value === 'string'),
    no_gambling: form.get('no_gambling') === 'yes',
  };
}

export const emptyPartnerApplicationValues = readPartnerApplicationValues(
  new FormData(),
);

export function parsePartnerApplication(values: PartnerApplicationValues) {
  const method = z.enum(partnerContactMethods).safeParse(values.contact_method);
  const selected = method.success
    ? contactField[method.data]
    : 'contact_method';
  const checked = applicationSchema.safeParse({
    details: {
      socialHandles: Object.fromEntries(
        partnerChannels
          .map((name) => [name, values[`handle_${name}`].trim()] as const)
          .filter(([, value]) => value !== ''),
      ),
      promotionPlatforms: [...new Set(values.promotion_platforms)],
      followerRange: values.follower_range,
      note: values.application_note.trim() || null,
      noGambling: values.no_gambling,
    },
    contact: { method: values.contact_method, value: values[selected] },
  });
  if (checked.success) return { ok: true, fields: checked.data } as const;

  const errors: Partial<Record<PartnerApplicationField, PartnerFieldError>> =
    {};
  for (const issue of checked.error.issues) {
    const [section, key, name] = issue.path;
    let field: PartnerApplicationField;
    switch (key) {
      case 'socialHandles':
        field =
          typeof name === 'string' && platform.safeParse(name).success
            ? (`handle_${name}` as PartnerApplicationField)
            : 'promotion_platforms';
        break;
      case 'promotionPlatforms':
        field = 'promotion_platforms';
        break;
      case 'followerRange':
        field = 'follower_range';
        break;
      case 'note':
        field = 'application_note';
        break;
      case 'noGambling':
        field = 'no_gambling';
        break;
      default:
        field = section === 'contact' ? selected : 'promotion_platforms';
    }
    const value = values[field];
    errors[field] =
      issue.code === 'too_big'
        ? 'too_long'
        : value === false ||
            value === '' ||
            (Array.isArray(value) && value.length === 0)
          ? 'required'
          : 'invalid';
  }
  return { ok: false, errors } as const;
}
