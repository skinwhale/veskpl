# Module: partner

Status: authoritative for the target; PL-OQ-17 answered 2026-12-20. Tickets E2-04, E4-06, E5-10, E5-15, E7-05. ADR-006.

## Responsibilities

Partner kinds `creator`, `community`, `vendor`; application intake without sign-in (the PL-OQ-17 fields and the no-gambling confirmation) with Turnstile; admin review lifecycle (approve with a kind and a code set by the founder, reject, contract sent/signed, pause, terminate, reactivate, change kind, note — kept); partner code (contract format, set and changed by the founder, unique without regard to case); the per-partner sign-up link that links the partner's Steam account, once; dashboard by Steam sign-in (link, code, completed referrals, status); digest and announcements; retention of rejected applications (kept purge).

Until E4-06, inherited application intake selects only e-mail-only subscriber rows, and dashboard-link recovery selects only the subscriber who owns a partner record. A Steam member who shares the address is outside both lookups. E4-06 removes dashboard-link recovery: the dashboard opens by Steam sign-in, and the digest's and announcement's dashboard links point at `/partners/dashboard` (plan E4-06, fifth Build item).

## Invariants

1. Commission terms are stated from `partners.commissionBps` (20 % of the seller fee, BP §8.5); this site pays nothing.
2. Non-gambling: the required confirmation on the application and the founder's screening (PL-OQ-17); partners with gambling sponsors are not approved (BG §8).
3. The application accepts `standard` and `creator` until E4-06 applies the target kinds.
4. Application data minimised to the answered fields; every admin action audited.

E2-03 removed the welcome discount from attribution and partner sharing. Partner invite and first-signup mail use `partner/notification-mail.ts` and `db/partner-notification-mail.ts` with the same recipients, schedule and batch cap. Attribution retains its partner ID, method and signup count. E2-04 removed the print route, QR downloads, message templates and kit from the dashboard, and removed their links and instructions from the welcome email. The welcome still issues a private dashboard link and shows the referral link and code. E2-06 removes survey-category counts from the dashboard and digest.
