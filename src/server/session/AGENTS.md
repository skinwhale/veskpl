# AGENTS.md — `src/server/session`

1. The session authenticates a SteamID64 from the Steam verifier. Membership and giveaway eligibility require their own checks.
2. Store only SHA-256 hashes of session tokens. Do not log a token, CSRF value, SteamID64 or cookie.
3. This module alone sets or clears `__Host-velskins_session`. The pre-authentication cookie binds the Steam response to the initiating browser and authenticates no session.
4. Session writes check CSRF. Steam start uses the middleware same-origin form guard and ends the prior session.
5. Apply the configured absolute and idle lifetimes. Purge only expired rows in bounded batches.
