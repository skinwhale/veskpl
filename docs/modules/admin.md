# Module: admin (admin, admin-auth, fraud, audit)

Status: authoritative for the target. Tickets E8-01, E8-02, E8-03, E4-06, E4-09.

## Responsibilities

Admin authentication (credential + TOTP, kept); CLI and routes for members (by SteamID64 or e-mail), referrals (void/unvoid), partners (lifecycle with the new kinds), fraud review, giveaway draw and award, source report, health; CSV export with SteamID64 columns; the append-only audit log.

## Invariants

1. Every admin write is audited with the actor.
2. Fraud signals flag; humans decide. No `disqualified` without a recorded human actor.
3. Signals per OQ-33 (linked IP ranges, devices); never fingerprinting unless an ADR allows it after OQ-33.
4. Admin responses never include tokens or full IPs.
