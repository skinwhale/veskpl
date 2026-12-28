import { createPublicKey, verify, type KeyObject } from 'node:crypto';

import { z } from 'zod';

/**
 * Discord's interactions endpoint (E4-08, VF-03). Every request is checked
 * before its body is used: `X-Signature-Timestamp` present, all digits and
 * within `maxInteractionAgeSeconds` of the server clock either way, and
 * `X-Signature-Ed25519` a valid Ed25519 signature, by the application's
 * public key, over the timestamp followed by the raw body (VF-03 finding 1).
 */
export const maxInteractionAgeSeconds = 5 * 60;

/** The user command the founder registers (E4-08 decision 5). */
export const giveawayCommandName = 'Verification for giveaway entry';

/** An Ed25519 public key in SPKI DER is this prefix and the 32 raw bytes. */
const ed25519SpkiPrefix = Buffer.from('302a300506032b6570032100', 'hex');

export function discordPublicKey(hex: string): KeyObject | null {
  if (!/^[0-9a-fA-F]{64}$/u.test(hex)) return null;
  try {
    return createPublicKey({
      key: Buffer.concat([ed25519SpkiPrefix, Buffer.from(hex, 'hex')]),
      format: 'der',
      type: 'spki',
    });
  } catch {
    return null;
  }
}

/** `true` only for a fresh, validly signed request. */
export function verifyInteractionSignature(
  headers: Headers,
  rawBody: Uint8Array,
  publicKey: KeyObject,
  now: Date,
): boolean {
  const timestamp = headers.get('X-Signature-Timestamp');
  const signature = headers.get('X-Signature-Ed25519');
  if (timestamp === null || !/^[0-9]{1,15}$/u.test(timestamp)) return false;
  const seconds = Number(timestamp);
  if (
    !Number.isSafeInteger(seconds) ||
    Math.abs(Math.floor(now.getTime() / 1000) - seconds) >
      maxInteractionAgeSeconds
  )
    return false;
  if (signature === null || !/^[0-9a-fA-F]{128}$/u.test(signature))
    return false;
  try {
    return verify(
      null,
      Buffer.concat([Buffer.from(timestamp, 'utf8'), Buffer.from(rawBody)]),
      publicKey,
      Buffer.from(signature, 'hex'),
    );
  } catch {
    return false;
  }
}

const snowflake = z.string().regex(/^[0-9]{1,20}$/u);

/** Only the fields E4-08 needs; Discord sends many more (VF-03 finding 3). */
const ping = z.object({ type: z.literal(1) });
const command = z.object({
  type: z.literal(2),
  guild_id: snowflake.optional(),
  data: z.object({ type: z.literal(2), name: z.string().max(100) }),
  member: z
    .object({
      user: z.object({ id: snowflake }),
      joined_at: z.iso.datetime({ offset: true }).nullish(),
    })
    .optional(),
});

export type ParsedInteraction =
  | { readonly kind: 'ping' }
  | {
      readonly kind: 'command';
      readonly guildId: string | null;
      /** The person who ran the command, never `data.target_id` (finding 5). */
      readonly userId: string | null;
      readonly joinedAt: Date | null;
    }
  | { readonly kind: 'invalid' };

export function parseInteraction(rawBody: Uint8Array): ParsedInteraction {
  let body: unknown;
  try {
    body = JSON.parse(Buffer.from(rawBody).toString('utf8'));
  } catch {
    return { kind: 'invalid' };
  }
  if (ping.safeParse(body).success) return { kind: 'ping' };
  const parsed = command.safeParse(body);
  if (!parsed.success || parsed.data.data.name !== giveawayCommandName)
    return { kind: 'invalid' };
  const joinedAt =
    parsed.data.member?.joined_at === undefined ||
    parsed.data.member.joined_at === null
      ? null
      : new Date(parsed.data.member.joined_at);
  return {
    kind: 'command',
    guildId: parsed.data.guild_id ?? null,
    userId: parsed.data.member?.user.id ?? null,
    joinedAt:
      joinedAt === null || Number.isNaN(joinedAt.getTime()) ? null : joinedAt,
  };
}
