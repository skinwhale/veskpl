import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import { z } from 'zod';

import {
  captureUtm,
  carriedReferralCodePattern,
  type CarriedReferral,
} from '../referral/capture.ts';
import { equalDigest } from '../session/token.ts';
import { stateLifetimeMs } from './constants.ts';

const captureSchema = z
  .strictObject({
    ref: z.string().nullable(),
    utm: z
      .strictObject({
        source: z.string().optional(),
        medium: z.string().optional(),
        campaign: z.string().optional(),
        content: z.string().optional(),
        term: z.string().optional(),
      })
      .nullable(),
  })
  .refine(({ utm }) => {
    const query = new URLSearchParams(
      Object.entries(utm ?? {}).map(([name, value]) => [`utm_${name}`, value]),
    );
    return JSON.stringify(captureUtm(query)) === JSON.stringify(utm);
  });

// E4-05: the referral the start form submitted (`submittedReferral`), in the
// registry's code format. A state without one has no `referral` key.
const referralSchema = z.strictObject({
  code: z.string().regex(carriedReferralCodePattern),
  method: z.enum(['link', 'code']),
});

// A limited visitor's "continue" carries the SteamID64 of the session that
// saw the limited-account step. It counts only when the returning SteamID64
// is the same (E4-03 decision 6; option C, founder decision 2026-12-29,
// P-027). A state without one has no `ack` key.
const ackSchema = z.string().regex(/^[0-9]{17}$/u);

const stateSchema = z.strictObject({
  capture: captureSchema.nullable(),
  referral: referralSchema.optional(),
  ack: ackSchema.optional(),
  partnerSignupLinkId: z.uuid().optional(),
  bindingHash: z.string().regex(/^[0-9a-f]{64}$/u),
  iat: z.int(),
  exp: z.int(),
});

const packedState = z.string().regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/u);

function deriveKey(secret: string, label: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), label, 32));
}

// Keep the verified referral capture hidden from Steam (founder decision
// 2026-12-29, P-013).
function createStateEncryption(key: Buffer) {
  const ivBytes = 12;
  const tagBytes = 16;
  return {
    encrypt(text: string): string {
      const iv = randomBytes(ivBytes);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const ciphertext = Buffer.concat([
        cipher.update(text, 'utf8'),
        cipher.final(),
      ]);
      return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
        'base64url',
      );
    },
    decrypt(packed: string): string {
      const data = Buffer.from(packed, 'base64url');
      const decipher = createDecipheriv(
        'aes-256-gcm',
        key,
        data.subarray(0, ivBytes),
      );
      decipher.setAuthTag(data.subarray(ivBytes, ivBytes + tagBytes));
      return Buffer.concat([
        decipher.update(data.subarray(ivBytes + tagBytes)),
        decipher.final(),
      ]).toString('utf8');
    },
  };
}

export function createOpenIdState(secret: string) {
  const signingKey = deriveKey(secret, 'velskins/openid-state/v1');
  const encryption = createStateEncryption(
    deriveKey(secret, 'velskins/openid-state-enc/v1'),
  );
  const sign = (packed: string) =>
    createHmac('sha256', signingKey).update(packed).digest();
  return {
    issue(
      capture: z.input<typeof captureSchema> | null,
      referral: CarriedReferral | null,
      bindingHash: Buffer,
      now: Date,
      ack: string | null = null,
      partnerSignupLinkId: string | null = null,
    ) {
      const iat = now.getTime();
      const packed = encryption.encrypt(
        JSON.stringify({
          capture,
          ...(referral === null
            ? {}
            : { referral: referralSchema.parse(referral) }),
          ...(ack === null ? {} : { ack: ackSchema.parse(ack) }),
          ...(partnerSignupLinkId === null
            ? {}
            : { partnerSignupLinkId: z.uuid().parse(partnerSignupLinkId) }),
          bindingHash: bindingHash.toString('hex'),
          iat,
          exp: iat + stateLifetimeMs,
        }),
      );
      return `${packed}.${sign(packed).toString('base64url')}`;
    },
    read(state: unknown, now: Date) {
      const parsed = packedState.safeParse(state);
      if (!parsed.success) return null;
      const [packed = '', signature = ''] = parsed.data.split('.');
      const expected = sign(packed);
      if (
        !equalDigest(expected, Buffer.from(signature, 'base64url')) ||
        expected.toString('base64url') !== signature
      )
        return null;
      try {
        const content = stateSchema.safeParse(
          JSON.parse(encryption.decrypt(packed)),
        );
        if (!content.success) return null;
        const { iat, exp } = content.data;
        return iat <= now.getTime() &&
          now.getTime() < exp &&
          exp - iat === stateLifetimeMs
          ? content.data
          : null;
      } catch {
        return null;
      }
    },
  };
}
