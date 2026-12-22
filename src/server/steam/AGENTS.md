# AGENTS.md — `src/server/steam`

1. Only Steam's positive `check_authentication` answer can authenticate a SteamID64. Keep it as text and enforce the VF-01 endpoint, claimed-ID, return URL and nonce rules.
2. Verify signed state, expiry and the pre-authentication cookie binding. Store no referral capture, session token or full IP.
3. Nonces are single use across processes. Only provider unavailability opens an outage. Sanitize all logs and alerts.
