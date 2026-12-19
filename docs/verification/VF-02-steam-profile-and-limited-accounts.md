# VF-02 — Steam profile data and limited-account detection

Status: done · Ticket: E1-04 · Needed by: E4-03 (with main OQ-21) · Run: 2026-12-19 by the founder and Claude

## How it was run

A throwaway local script (not committed anywhere) called the Steam Web API with a standard Web API key and fetched the public community XML profile. The key was registered at `https://steamcommunity.com/dev/apikey` on **account A**. Accounts and fakes are as in [VF-01](VF-01-steam-openid.md): A (`…101`) is established and not limited; B (`…102`) is new and limited (it has never spent $5).

States recorded:

| Label | Account | State |
|---|---|---|
| A-public | A | profile public |
| A-private | A | profile private |
| B-new | B | community profile **not yet set up** |
| B-public | B | profile set up, public |
| B-private | B | profile set up, private |

Calls per state: `ISteamUser/GetPlayerSummaries/v2`, `IPlayerService/GetSteamLevel/v1`, `ISteamUser/GetPlayerBans/v1`, `ISteamUser/GetFriendList/v1`, and `https://steamcommunity.com/profiles/<id>/?xml=1`. The XML page was fetched once plainly and, from B-public on, once with a unique extra parameter (`&nocache=<ms>`). No ban values could be tested: neither account has a ban.

## Findings

| # | Finding | Result |
|---|---|---|
| 1 | **The key's owner sees its own private data.** With A's profile set to private, `GetPlayerSummaries` still returned A with `communityvisibilitystate: 3` and every public-only field (country, current game, account creation date). The keyless XML page correctly said `private`. The cause is inferred: B, which does not own the key, behaved as expected when private (finding 3). It was not confirmed with a second key. **A's private results do not show what Velskins sees about other users**, and findings 2–9 rely on B for the private case. | observed; cause not verified |
| 2 | `GetPlayerSummaries`, public set-up profile: `steamid`, `communityvisibilitystate` (3), `profilestate` (1), `personaname`, `profileurl`, `avatar`, `avatarmedium`, `avatarfull`, `avatarhash`, `personastate`, `personastateflags`, `primaryclanid`, `timecreated`. Optional fields appear only when the user shares them: `commentpermission`, `lastlogoff`, `loccountrycode`, `gameextrainfo`, `gameid`, `gameserversteamid`. B (new) had none of these. | verified |
| 3 | `GetPlayerSummaries`, private profile (B-private): `communityvisibilitystate: 1`, plus only `steamid`, `profilestate`, `personaname`, `profileurl`, the three avatars, `avatarhash` and `personastate`. Persona name and avatar stay available for private profiles. | verified |
| 4 | **Profile not set up:** for B-new, `GetPlayerSummaries` had **no `profilestate` field** (with `communityvisibilitystate: 3`, a name and an avatar). The next call after the founder set the profile up returned `profilestate: 1`. The call is not cached (`cache-control: max-age=0, no-cache, no-store`), and `profilestate: 1` stays present when the profile is private (B-private). The official API can tell "profile set up" from "not set up", whatever the privacy setting. | verified (one account, one change) |
| 5 | `GetSteamLevel`: public → `{"response":{"player_level":N}}` (A 75, B 0). Private → `{"response":{}}`. Cached by Steam for up to 15 minutes (`cache-control: private, max-age=900`). | verified |
| 6 | `GetPlayerBans` answers for every account, whatever the privacy: `CommunityBanned`, `VACBanned`, `NumberOfVACBans`, `DaysSinceLastBan`, `NumberOfGameBans`, `EconomyBan` (`"none"` for both accounts). What a banned account returns was not seen. | fields verified; banned values not verified |
| 7 | `GetFriendList`: HTTP **401** with body `{}` when the friend list is private (A, whose profile was public, and B-private). HTTP 200 with `{"friendslist":{"friends":[]}}` for B-public, which has no friends. Friend-list privacy is separate from profile privacy. | verified |
| 8 | **No Web API call above returns a limited-account field.** With the Web API key alone, Velskins cannot tell a limited account apart. Level 0 points in that direction, but a non-limited account can also be level 0, so it is not proof. | verified (absence in these five calls) |
| 9 | **The community XML page does:** `<isLimitedAccount>1</isLimitedAccount>` for B and `0` for A. The field is present with the profile **public and private** (B-public, B-private). It is **absent while the profile is not set up**: the page then holds only `steamID64`, `steamID`, `vacBanned`, `tradeBanState` and the `privacyMessage` "This user has not yet set up their Steam Community profile." The page also shows `tradeBanState` and `vacBanned`. | verified |
| 10 | **The XML page is cached for an hour:** `cache-control: public,max-age=3600`, `last-modified` on the hour. The plain URL kept serving B's "not set up" copy for more than 10 minutes after the profile was set up. The same URL with a unique extra parameter returned the current page at once. A check must always add such a parameter. | verified |
| 11 | Valve's documentation calls the community XML data deprecated and recommends the Web API. The page may change or disappear without notice, so an XML-based check must survive its failure. | not verified (stated by Valve, not tested) |
| 12 | Rate limits: the Steam Web API Terms of Use allow 100,000 calls a day per key. No response carried a rate-limit header. Calls took 90–720 ms each. | terms stated; no headers verified |
| 13 | The key type: a standard user Web API key was enough for every call above. A Steamworks publisher key (which needs a Steamworks partner account) was not used and is not needed for these calls. | verified |
| 14 | TD does not cover Steam profile data (main OQ-21 exists for that gap), so nothing here contradicts TD. | verified |

## Answer to the ticket's question

**Can a limited account be detected with Velskins' key?** Not with the key: no Web API call returns it (finding 8). It can be detected without a key from the deprecated community XML page (`isLimitedAccount`), provided the profile is set up (finding 9) and the cached copy is bypassed (finding 10). This is the input to main OQ-21.

## What E4-03 should do (from these findings)

- Register the production key on a Steam account that belongs to Velskins, not on a member's or the founder's trading account (finding 1). Otherwise that account's own checks return its private data, and a key on a trading account is the classic tool of Steam "API scams".
- Detect "profile not set up" from `GetPlayerSummaries`: `profilestate` is missing (finding 4).
- Read the limited flag from `https://steamcommunity.com/profiles/<id>/?xml=1&<unique parameter>`, parsed strictly. Treat a missing field, a non-200 answer, unparsable XML or a timeout as "could not be checked" (findings 9–11).
- Read the ban flags from `GetPlayerBans`: they are available for every account (finding 6).
- Persona and avatar come from `GetPlayerSummaries` for public and private profiles alike (finding 3).

## Raw records (redacted)

B-new, `GetPlayerSummaries` (profile not set up: no `profilestate`):

```json
{"response":{"players":[{"steamid":"76561190000000102","communityvisibilitystate":3,"personaname":"FAKE_PERSONA","profileurl":"https://steamcommunity.com/profiles/76561190000000102/","avatar":"https://avatars.steamstatic.com/0000000000000000000000000000000000000000.jpg","avatarmedium":"https://avatars.steamstatic.com/0000000000000000000000000000000000000000_medium.jpg","avatarfull":"https://avatars.steamstatic.com/0000000000000000000000000000000000000000_full.jpg","avatarhash":"0000000000000000000000000000000000000000","personastate":0,"primaryclanid":"103582791400000000","timecreated":1500000000,"personastateflags":0}]}}
```

B-new, XML page:

```xml
<profile>
	<steamID64>76561190000000102</steamID64>
	<steamID><![CDATA[REDACTED]]></steamID>
	<vacBanned>0</vacBanned>
	<tradeBanState>None</tradeBanState>
	<privacyMessage>This user has not yet set up their Steam Community profile.<br />If you know this person, encourage them to set up their profile and join in the gaming!</privacyMessage>
</profile>
```

B-private, `GetPlayerSummaries`:

```json
{"response":{"players":[{"steamid":"76561190000000102","communityvisibilitystate":1,"profilestate":1,"personaname":"FAKE_PERSONA","profileurl":"https://steamcommunity.com/profiles/76561190000000102/","avatar":"https://avatars.steamstatic.com/0000000000000000000000000000000000000000.jpg","avatarmedium":"https://avatars.steamstatic.com/0000000000000000000000000000000000000000_medium.jpg","avatarfull":"https://avatars.steamstatic.com/0000000000000000000000000000000000000000_full.jpg","avatarhash":"0000000000000000000000000000000000000000","personastate":0}]}}
```

B-private, XML page with a unique parameter:

```xml
<profile>
	<steamID64>76561190000000102</steamID64>
	<steamID><![CDATA[REDACTED]]></steamID>
	<onlineState>offline</onlineState>
	<stateMessage><![CDATA[REDACTED]]></stateMessage>
	<privacyState>private</privacyState>
	<visibilityState>1</visibilityState>
	<avatarIcon><![CDATA[REDACTED]]></avatarIcon>
	<avatarMedium><![CDATA[REDACTED]]></avatarMedium>
	<avatarFull><![CDATA[REDACTED]]></avatarFull>
	<vacBanned>0</vacBanned>
	<tradeBanState>None</tradeBanState>
	<isLimitedAccount>1</isLimitedAccount>
</profile>
```

A-public, `GetPlayerBans` (B identical apart from the ID):

```json
{"players":[{"SteamId":"76561190000000101","CommunityBanned":false,"VACBanned":false,"NumberOfVACBans":0,"DaysSinceLastBan":0,"NumberOfGameBans":0,"EconomyBan":"none"}]}
```

`GetSteamLevel`: A-public `{"response":{"player_level":75}}` · B-public `{"response":{"player_level":0}}` · B-private `{"response":{}}`.

`GetFriendList`: A (friend list private) HTTP 401 `{}` · B-public HTTP 200 `{"friendslist":{"friends":[]}}` · B-private HTTP 401 `{}`.
