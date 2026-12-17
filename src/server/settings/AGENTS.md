# AGENTS.md — `src/server/settings`

Module rules. Spec: [settings registry](../../../docs/config/settings-registry.md).

1. `config/campaign.json` contains public campaign settings only. Validate it at boot and reject unknown keys at every level.
2. Represent unset scalar settings as JSON `null` and unset lists as `[]`. Keep founder inputs empty until supplied.
3. Parse digit strings directly into bigint minor units. Rates are integer basis points, and timestamps are UTC.
4. Item paths must stay under `public/images/items/`. Keep credentials in environment configuration and never print raw settings in a diagnostic.
5. Other modules read the typed settings through `index.ts`.
