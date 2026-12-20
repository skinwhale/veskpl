# AGENTS.md — `src/server/comparison`

Module rules. Spec: [comparison](../../../docs/modules/comparison.md) and [ADR-011](../../../docs/architecture/adr/011-comparison-data.md).

1. Load and validate competitor data at boot, even with `comparison.enabled` off. The deployed list stays empty until verified data is supplied.
2. Use bigint minor units and the rounding modes from campaign settings. Velskins fees come from `fees.*` and are targets until OQ-04.
3. Omit competitors with stale data, a price outside their tiers or a negative landed payout. Velskins remains available.
4. Report stale data as a structured P3 on stderr, at most once per marketplace per UTC day per process. Inject the clock and reporter in tests.
5. Keep this module server-only. It never fetches a source URL and handles no personal data.
