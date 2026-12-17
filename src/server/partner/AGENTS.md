# AGENTS.md — `src/server/partner`

Module rules. Spec: [`docs/modules/partner.md`](../../../docs/modules/partner.md), ADR-006. Human review required.

1. Kinds are `creator`, `community`, `vendor`; a member referrer is exported as `user`. No student ambassadors, campuses, flyers, partner kits, discounts or tiers.
2. Commission is stated from `partners.commissionBps`; this site pays nothing and promises nothing beyond the settings.
3. Application fields, Steam sign-in for applicants and screening follow PL-OQ-17; until it is answered, E4-06 is blocked: do not build them.
4. Partners with gambling sponsors are not approved (BG §8).
5. Every admin action on a partner is audited; rejected applications are purged on the copied schedule.
