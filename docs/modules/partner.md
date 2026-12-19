# Module: partner

Status: authoritative for the target; application details wait on PL-OQ-17. Tickets E2-04, E4-06, E5-10, E5-15, E7-05. ADR-006.

## Responsibilities

Partner kinds `creator`, `community`, `vendor`; application intake (fields per PL-OQ-17) with Turnstile and the member session; admin review lifecycle (approve, reject, contract sent/signed, pause, terminate, reactivate, change kind, note — kept); partner code (contract format); dashboard (link, code, completed referrals, status); digest and announcements; retention of rejected applications (kept purge).

## Invariants

1. Commission terms are stated from `partners.commissionBps` (20 % of the seller fee, BP §8.5); this site pays nothing.
2. Non-gambling: the attestation and screening per PL-OQ-17; partners with gambling sponsors are not approved (BG §8).
3. The application accepts `standard` and `creator` until E4-06 applies the target kinds.
4. Application data minimised to the answered fields; every admin action audited.

E2-03 removed the welcome discount from attribution and partner sharing. Partner invite and first-signup mail use `partner/notification-mail.ts` and `db/partner-notification-mail.ts` with the same recipients, schedule and batch cap. Attribution retains its partner ID, method and signup count. E2-04 removed the print route, QR downloads, message templates and kit from the dashboard, and removed their links and instructions from the welcome email. The welcome still issues a private dashboard link and shows the referral link and code. E2-06 removes survey-category counts from the dashboard and digest.
