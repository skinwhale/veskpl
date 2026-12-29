# VF-03 — Discord interactions and the guild-member lookup

Status: done · Ticket: E4-08 · Needed by: E4-08 (and through it E4-09 and E8-03) · Run: 2026-12-28 by the founder and Claude

Historical record: E4-13 removed the Discord entry and the Discord winner condition (PL-OQ-07, amended 2026-12-29), so nothing on the site uses these findings now.

## How it was run

A throwaway local tool (not committed anywhere) received Discord's interactions and called Discord's API (`v10`) with the bot token. The founder created a test Discord application with a bot and an empty test server, and kept the credentials in a private file outside the repository. A free tunnel gave the local endpoint a public HTTPS address for the session, and was closed afterwards. The tool stored field names and shapes only, never a real ID, name or token.

Two Discord accounts took part: **A**, the owner of the test server, and **B**, a second account that joined by invite. A server's owner cannot leave it, so B did the leave-and-rejoin check. The user command "Verification for giveaway entry" (type 2) was registered as a guild command with `PUT /applications/{application.id}/guilds/{guild.id}/commands`.

## Findings

| # | Finding | Result |
|---|---|---|
| 1 | **Signature.** Each request from Discord carries `X-Signature-Ed25519` (128 hexadecimal characters) and `X-Signature-Timestamp` (Unix seconds). Node's built-in `crypto.verify` accepts the signature over the timestamp followed by the raw body, with the application's public key. No dependency is needed. | verified |
| 2 | **Saving the endpoint URL.** Discord sent a signed PING (`type: 1`), answered with `{ "type": 1 }`. In the same second it sent a request with a 128-character signature that is not valid, answered with 401. Discord then accepted the URL. Discord's documentation says a URL is refused unless both are handled. | verified (one save; a refusal was not provoked) |
| 3 | **PING body.** It has `application_id`, `id`, `token`, `type`, `user` and `version`, among others, and no `member`, `guild_id` or `data`. | verified |
| 4 | **Command body.** `type` is 2, `data.type` is 2, `data.name` is the exact command name, and `guild_id` is the test server's ID. `member.user.id` is a string of digits and `member.joined_at` an ISO 8601 time. The body had the same top-level fields for A and B. | verified |
| 5 | **The person who runs the command is not always the person it is run on.** B ran it on A's name: `member` was B, while `data.target_id` and `data.resolved` were A. The command shows on every member's name, for every member. A code must be tied to `member.user.id`, never to `data.target_id`. | verified |
| 6 | **Private reply.** The answer `{ "type": 4, "data": { "content": "…", "flags": 64 } }` was shown to the person who ran the command, marked "Only you can see this". B did not see A's reply in the same channel. | verified (B looked after rejoining) |
| 7 | **Lookup, member.** `GET /guilds/{guild.id}/members/{user.id}` with the bot token returned 200 with `user.id` and `joined_at`. `joined_at` was the same string as in the interaction, for A and for B. | verified |
| 8 | **Lookup, someone who left.** After B left, the same call returned 404 with `{ "message": "Unknown Member", "code": 10007 }`. | verified |
| 9 | **Lookup, after rejoining.** The call returned 200 again, with a later `joined_at` than before. | verified |
| 10 | **Permissions.** The bot was installed with the scopes `bot` and `applications.commands` and permissions `0`. No privileged intent was asked for. | verified |
| 11 | **Time limit.** Discord's documentation says the first answer must arrive within 3 seconds. | not verified (stated by Discord, not tested) |
| 12 | **Client cache.** Right after the command was registered, A's open Discord app showed no commands. The command appeared later, after the founder was advised to reload the app. | observed once; the cause was not confirmed |

## Answer to the ticket's question

All three checks of E4-08's Verify-first step hold: (1) the signed command brings the member's Discord user ID and join time (findings 1 and 4), (2) the site can answer with a message only that member sees (finding 6), and (3) the lookup returns a member with their join time, and "Unknown Member" for someone who left (findings 7 and 8).

## What E4-08 should do (from these findings)

- Check the signature over the raw body before parsing it. An invalid signature must get 401, also when the URL is saved in the portal (finding 2).
- Validate only the fields it needs. Discord sends many more, and the body of a PING differs from that of a command (findings 3 and 4).
- Tie the code to `member.user.id` and `member.joined_at` (finding 5).
- In the draw check, read 404 with code 10007 as "not a member", and any other failure as "unknown" (finding 8).
- Someone who left and rejoined has a new `joined_at`, so a stored join time must not be used to decide whether they are a member now (finding 9).

## Raw shapes

Every ID, name and time is a fake of the same shape.

Command, the fields E4-08 needs:

```json
{
  "type": 2,
  "application_id": "900000000000000001",
  "guild_id": "900000000000000002",
  "data": { "type": 2, "name": "Verification for giveaway entry", "target_id": "900000000000000101" },
  "member": { "joined_at": "2026-01-01T00:00:00.000000+00:00", "user": { "id": "900000000000000102", "username": "example" } }
}
```

Lookup of someone who left (HTTP 404):

```json
{ "message": "Unknown Member", "code": 10007 }
```
