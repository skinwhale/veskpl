# VF-01 — Steam OpenID 2.0: request, response, verification, claimed ID and nonce

Status: done · Ticket: E1-04 · Needed by: E4-01 · Run: 2026-12-19 by the founder (browser) and Claude (records)

## How it was run

A throwaway local test page (not committed anywhere) on `http://localhost:8787` started each sign-in against `https://steamcommunity.com/openid/login`, received the browser redirect back and called `check_authentication` from the same machine. No tunnel was used. There were 12 sign-ins with two accounts:

- **Account A:** an established account, not limited. 9 sign-ins (profile public and private).
- **Account B:** a new account created for the test, limited (it has never spent $5). 3 sign-ins.

Three cases were run for each account: **normal** (verify, then send the same response again), **tampered** (verify with the claimed ID changed, then the genuine response, then the same response again) and **deferred** (store the response and verify it later).

Every personal value below is a fake of the same shape. SteamID64s are `765611900000001NN` (A = `…101`, B = `…102`). The signature keeps its length, with every character set to `A`. The random part of the nonce keeps its length, with every letter replaced by `x` and every digit by `0`.

## Findings

| # | Finding | Result |
|---|---|---|
| 1 | Discovery (`GET https://steamcommunity.com/openid`, XRDS) names one OP endpoint: `https://steamcommunity.com/openid/login`, type `http://specs.openid.net/auth/2.0/server`. | verified |
| 2 | Steam accepts `openid.realm = http://localhost:8787/` and a `return_to` under it. It redirects the browser back to the exact `return_to`, **query string included** (`?case=normal`). No public URL or tunnel is needed for development. | verified |
| 3 | The positive response carries exactly 10 fields, the same in all 12 sign-ins: `openid.ns`, `openid.mode` (`id_res`), `openid.op_endpoint`, `openid.claimed_id`, `openid.identity`, `openid.return_to`, `openid.response_nonce`, `openid.assoc_handle`, `openid.signed`, `openid.sig`. | verified |
| 4 | `openid.op_endpoint` is always `https://steamcommunity.com/openid/login`. `openid.claimed_id` always equals `openid.identity`. | verified (12/12) |
| 5 | `openid.signed` is always `signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle`. | verified (12/12) |
| 6 | `openid.assoc_handle` is always the constant `1234567890`. It identifies nothing, so Steam works stateless: the signature can only be checked with `check_authentication`. | verified (12/12) |
| 7 | `openid.sig` is 28 base64 characters (20 bytes, the size of an HMAC-SHA1 value). | verified (12/12); the algorithm itself not verified |
| 8 | The claimed ID has the form `https://steamcommunity.com/openid/id/<SteamID64>`, `https` only, no trailing slash. | verified (12/12) |
| 9 | `check_authentication`: `POST https://steamcommunity.com/openid/login` with `application/x-www-form-urlencoded`, every received `openid.*` field unchanged except `openid.mode=check_authentication`. The answer is `text/plain;charset=utf-8`, **HTTP 200 whether valid or not**, with the body `ns:http://specs.openid.net/auth/2.0\nis_valid:true\n` or `…is_valid:false\n`. Only the body decides. | verified |
| 10 | **Replay:** verifying the same response a second time returns `is_valid:false`. Steam itself allows each response to be verified once. | verified (6/6) |
| 11 | **Tampered claimed ID:** the same response with `claimed_id` and `identity` changed to another SteamID64 returns `is_valid:false`, and **does not use up the response**: the genuine response still verifies afterwards (`true`), then fails on replay (`false`). A forged attempt cannot spend a real user's sign-in. | verified (3/3) |
| 12 | **Nonce format:** `YYYY-MM-DDTHH:MM:SSZ` (UTC, whole seconds) followed by 28 characters from the base64 alphabet (`A–Z a–z 0–9 + /`, ending `=`). The timestamp was at most 1 s before the response reached the page. | verified (12/12) |
| 13 | **Nonce lifetime:** a stored response first verified after 0.1, 0.1, 0.2, 5.6, 12.5 and **77.7 minutes** was accepted every time. The upper limit was not measured. Velskins does not depend on it: E4-01 verifies at once and enforces its own maximum age from the nonce timestamp (recommendation below). | lower bound verified; upper limit not verified |
| 14 | Profile privacy and the limited status do not change sign-in: A (public and private) and B (limited) produced identical responses. | verified |
| 15 | Cancelling on Steam (`openid.mode=cancel`) was not exercised with a real account; only a simulated cancel reached the page. | not verified |
| 16 | Steam publishes no rate limit for OpenID, and its responses carry no rate-limit headers. | not verified (none stated) |
| 17 | TD §17 ("check endpoint, return URL, nonce replay, `check_authentication`, SteamID64 format") matches everything above. Nothing here contradicts TD. | verified |

## The claimed-ID regular expression for E4-01

```
^https://steamcommunity\.com/openid/id/([0-9]{17})$
```

Then check the number, as a `bigint` (AGENTS.md: never a JS `number`): `steamId64 − 76561197960265728` must lie between `1` and `4294967295`. That range covers every individual account in the public universe.

Do **not** require the prefix `7656119`, even though both test accounts have it. That prefix only covers account numbers up to 2,039,734,271, and the new test account is already above 1.9 billion. Accounts starting `7656120…` will appear, so a prefix rule would soon refuse real new users. This point is derived from the SteamID64 layout, not observed.

## What E4-01 should do (from these findings)

- Build the request exactly as in the example below, with `openid.realm` set to the site's origin and `return_to` beneath it. The signed `state` may travel in the `return_to` query (finding 2).
- On the callback: require `openid.mode=id_res`, `op_endpoint` equal to the endpoint, `claimed_id` equal to `identity` and matching the regular expression, and `return_to` equal to the URL this request was answered on. Then call `check_authentication` and trust the response only if the body contains the line `is_valid:true`. The HTTP status means nothing (finding 9).
- Keep Velskins' own single-use nonce store (`openid_nonce`, E4-01) even though Steam also refuses replays (findings 10 and 11). Also refuse a nonce whose timestamp is older than a short window. Steam accepted a response 77.7 minutes old (finding 13), so the window is Velskins' choice. Five minutes is generous for a real browser round trip.
- Never verify the signature locally (finding 6).

## Raw records (redacted)

Request (browser redirect):

```
https://steamcommunity.com/openid/login?openid.ns=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0&openid.mode=checkid_setup&openid.return_to=http%3A%2F%2Flocalhost%3A8787%2Fcallback%3Fcase%3Dnormal&openid.realm=http%3A%2F%2Flocalhost%3A8787%2F&openid.identity=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select&openid.claimed_id=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select
```

Response fields (callback query, decoded):

```
openid.ns             = http://specs.openid.net/auth/2.0
openid.mode           = id_res
openid.op_endpoint    = https://steamcommunity.com/openid/login
openid.claimed_id     = https://steamcommunity.com/openid/id/76561190000000101
openid.identity       = https://steamcommunity.com/openid/id/76561190000000101
openid.return_to      = http://localhost:8787/callback?case=normal
openid.response_nonce = 2026-12-19T08:23:33Zx0xxx0xxxxxxx/0xx0xxxx0xxx0=
openid.assoc_handle   = 1234567890
openid.signed         = signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle
openid.sig            = AAAAAAAAAAAAAAAAAAAAAAAAAAA=
```

Verification answers:

```
genuine response            HTTP 200  ns:http://specs.openid.net/auth/2.0\nis_valid:true\n
same response again         HTTP 200  ns:http://specs.openid.net/auth/2.0\nis_valid:false\n
claimed ID changed          HTTP 200  ns:http://specs.openid.net/auth/2.0\nis_valid:false\n
```

Discovery document:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<xrds:XRDS xmlns:xrds="xri://$xrds" xmlns="xri://$xrd*($v*2.0)">
	<XRD>
		<Service priority="0">
			<Type>http://specs.openid.net/auth/2.0/server</Type>
			<URI>https://steamcommunity.com/openid/login</URI>
		</Service>
	</XRD>
</xrds:XRDS>
```
