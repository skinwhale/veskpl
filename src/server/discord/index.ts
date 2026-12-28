import type { FlagService } from '../flags/types.ts';

import {
  discordPublicKey,
  parseInteraction,
  verifyInteractionSignature,
} from './interaction.ts';
import { createDiscordProvider, type DiscordProvider } from './provider.ts';

export {
  giveawayCommandName,
  maxInteractionAgeSeconds,
} from './interaction.ts';
export type { DiscordProvider, GuildMembership } from './provider.ts';

/**
 * What `POST /api/discord/interactions` answers (E4-08 items 4, 5 and 14).
 * The route turns it into JSON; this module decides it.
 */
export type InteractionAnswer =
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'unauthorized' }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'pong' }
  | {
      readonly kind: 'reply';
      readonly reply:
        'paused' | 'wrongServer' | 'noJoinTime' | 'rateLimited' | 'failed';
    }
  | { readonly kind: 'code'; readonly code: string };

export interface InteractionDependencies {
  /** `DISCORD_PUBLIC_KEY`; `null`, every request answers `unavailable`. */
  readonly publicKey: string | null;
  /** `DISCORD_GUILD_ID`; `null`, no code is issued anywhere. */
  readonly guildId: string | null;
  readonly flags: Pick<FlagService, 'isEnabled'>;
  readonly issueCode: (input: {
    readonly discordUserId: string;
    readonly joinedAt: Date;
  }) => Promise<
    | { readonly kind: 'issued'; readonly code: string }
    | { kind: 'rate_limited' }
  >;
  readonly clock?: () => Date;
}

/**
 * The signature and its timestamp are checked first, before the body is
 * read; a PING is answered whatever the flag. The command issues a code only
 * with `giveaway.social_entries` on, in the Velskins server, with the
 * runner's join time, and within the per-user limit; every other case gets a
 * private reply and stores nothing.
 */
export function createDiscordInteractionHandler(
  dependencies: InteractionDependencies,
): (headers: Headers, rawBody: Uint8Array) => Promise<InteractionAnswer> {
  const key =
    dependencies.publicKey === null
      ? null
      : discordPublicKey(dependencies.publicKey);
  const clock = dependencies.clock ?? (() => new Date());
  return async (headers, rawBody) => {
    if (key === null) return { kind: 'unavailable' };
    if (!verifyInteractionSignature(headers, rawBody, key, clock()))
      return { kind: 'unauthorized' };
    const interaction = parseInteraction(rawBody);
    if (interaction.kind === 'invalid') return { kind: 'invalid' };
    if (interaction.kind === 'ping') return { kind: 'pong' };
    if (!(await dependencies.flags.isEnabled('giveaway.social_entries')))
      return { kind: 'reply', reply: 'paused' };
    if (
      dependencies.guildId === null ||
      interaction.guildId !== dependencies.guildId ||
      interaction.userId === null
    )
      return { kind: 'reply', reply: 'wrongServer' };
    if (interaction.joinedAt === null)
      return { kind: 'reply', reply: 'noJoinTime' };
    try {
      const issued = await dependencies.issueCode({
        discordUserId: interaction.userId,
        joinedAt: interaction.joinedAt,
      });
      return issued.kind === 'issued'
        ? { kind: 'code', code: issued.code }
        : { kind: 'reply', reply: 'rateLimited' };
    } catch {
      // The database failed: no code was issued and nothing is stored; the
      // PostgreSQL row's P1 covers the outage (fallbacks.md).
      return { kind: 'reply', reply: 'failed' };
    }
  };
}

let provider: DiscordProvider | undefined;

/** The app's provider, from `DISCORD_BOT_TOKEN` and `DISCORD_GUILD_ID`. */
export function getDiscordProvider(config: {
  readonly discordBotToken: string | null;
  readonly discordGuildId: string | null;
}): DiscordProvider {
  provider ??= createDiscordProvider({
    botToken: config.discordBotToken,
    guildId: config.discordGuildId,
  });
  return provider;
}

export { createDiscordProvider };
