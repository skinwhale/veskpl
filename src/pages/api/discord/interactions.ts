import type { APIRoute } from 'astro';

import { giveawaySocialCopy } from '../../../copy/giveaway.ts';
import { getConfig } from '../../../server/config.ts';
import {
  createDiscordInteractionHandler,
  type InteractionAnswer,
} from '../../../server/discord/index.ts';
import { getFlagService } from '../../../server/flags/app-service.ts';
import { getSocialEntryService } from '../../../server/giveaway/social-entry-runtime.ts';
import { getCampaignSettings } from '../../../server/settings/index.ts';

/**
 * `POST /api/discord/interactions` (E4-08, VF-03): the Velskins bot's
 * command. The signature and its timestamp are checked before the body is
 * used; a bad or missing one is `401 unauthorized` and stores nothing. A
 * PING gets type 1; the command gets a reply only the person who ran it
 * sees (type 4, flags 64), with the code or the reason none was issued.
 */
export type InteractionHandler = (
  headers: Headers,
  rawBody: Uint8Array,
) => Promise<InteractionAnswer>;

/** Discord's `MESSAGE` flag that shows a reply to its requester only. */
const ephemeral = 64;
const channelMessage = 4;
const pong = 1;
const maxBodyBytes = 64 * 1024;

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

export function createInteractionsRoute(
  handle: InteractionHandler,
  codeTtlMinutes: number,
): APIRoute {
  return async ({ request }) => {
    const raw = new Uint8Array(
      await request.arrayBuffer().catch(() => new ArrayBuffer(0)),
    );
    if (raw.byteLength > maxBodyBytes)
      return json(400, {
        error: {
          code: 'invalid_input',
          message: giveawaySocialCopy.interactions.invalid,
        },
      });
    const answer = await handle(request.headers, raw);
    switch (answer.kind) {
      case 'unavailable':
        return json(503, {
          error: {
            code: 'unavailable',
            message: giveawaySocialCopy.interactions.unavailable,
          },
        });
      case 'unauthorized':
        return json(401, {
          error: {
            code: 'unauthorized',
            message: giveawaySocialCopy.interactions.unauthorized,
          },
        });
      case 'invalid':
        return json(400, {
          error: {
            code: 'invalid_input',
            message: giveawaySocialCopy.interactions.invalid,
          },
        });
      case 'pong':
        return json(200, { type: pong });
      case 'code':
        return json(200, {
          type: channelMessage,
          data: {
            content: giveawaySocialCopy.bot.code(answer.code, codeTtlMinutes),
            flags: ephemeral,
          },
        });
      case 'reply':
        return json(200, {
          type: channelMessage,
          data: {
            content: giveawaySocialCopy.bot[answer.reply],
            flags: ephemeral,
          },
        });
    }
  };
}

let route: APIRoute | undefined;

export const POST: APIRoute = (context) => {
  if (route === undefined) {
    const config = getConfig();
    const service = getSocialEntryService();
    route = createInteractionsRoute(
      createDiscordInteractionHandler({
        publicKey: config.discordPublicKey,
        guildId: config.discordGuildId,
        flags: getFlagService(),
        issueCode: (input) => service.issueDiscordCode(input),
      }),
      getCampaignSettings().giveaway.discordCodeTtlMinutes,
    );
  }
  return route(context);
};
