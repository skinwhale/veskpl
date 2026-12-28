import { z } from 'zod';

/**
 * `DiscordProvider`: the only place that calls Discord's API (E4-08,
 * `docs/architecture/modules.md`). The guild-member lookup answers whether a
 * Discord user is in the Velskins server now. `404` with Discord's code
 * `10007` ("Unknown Member") is not a member; every other failure, a
 * timeout, an unreadable answer, or the bot token or server ID unset, is
 * unknown (VF-03 findings 7 to 9). The token is never logged.
 */
export type GuildMembership = 'member' | 'not_member' | 'unknown';

export interface DiscordProvider {
  guildMembership(discordUserId: string): Promise<GuildMembership>;
}

export const discordApiBase = 'https://discord.com/api/v10';
export const discordLookupTimeoutMs = 5_000;

const memberAnswer = z.object({
  user: z.object({ id: z.string().regex(/^[0-9]{1,20}$/u) }),
});
const unknownMember = z.object({ code: z.literal(10007) });

export function createDiscordProvider(options: {
  readonly botToken: string | null;
  readonly guildId: string | null;
  readonly fetch?: typeof globalThis.fetch;
  readonly timeoutMs?: number;
}): DiscordProvider {
  const request = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? discordLookupTimeoutMs;
  return {
    async guildMembership(discordUserId) {
      if (
        options.botToken === null ||
        options.guildId === null ||
        !/^[0-9]{1,20}$/u.test(discordUserId)
      )
        return 'unknown';
      try {
        const response = await request(
          `${discordApiBase}/guilds/${options.guildId}/members/${discordUserId}`,
          {
            headers: { Authorization: `Bot ${options.botToken}` },
            redirect: 'error',
            signal: AbortSignal.timeout(timeoutMs),
          },
        );
        const body: unknown = await response.json().catch(() => null);
        if (response.status === 200) {
          const parsed = memberAnswer.safeParse(body);
          return parsed.success && parsed.data.user.id === discordUserId
            ? 'member'
            : 'unknown';
        }
        if (response.status === 404 && unknownMember.safeParse(body).success)
          return 'not_member';
        return 'unknown';
      } catch {
        return 'unknown';
      }
    },
  };
}

/**
 * Registers the user command "Verification for giveaway entry" (type 2) as a
 * guild command in the Velskins server only (E4-08 decision 5). Bulk
 * overwrite: the server then has exactly this one command from the
 * application. Answers the HTTP status; never the token or Discord's body.
 */
export async function registerGuildCommand(options: {
  readonly applicationId: string;
  readonly guildId: string;
  readonly botToken: string;
  readonly name: string;
  readonly fetch?: typeof globalThis.fetch;
}): Promise<number> {
  const request = options.fetch ?? globalThis.fetch;
  const response = await request(
    `${discordApiBase}/applications/${options.applicationId}/guilds/${options.guildId}/commands`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bot ${options.botToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([{ name: options.name, type: 2 }]),
      redirect: 'error',
      signal: AbortSignal.timeout(discordLookupTimeoutMs),
    },
  );
  await response.body?.cancel();
  return response.status;
}
