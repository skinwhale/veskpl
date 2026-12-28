# Operations

Status: index. Operational documents are written by the tickets that own them, when their open questions are answered:

| Document | Ticket | Waits on |
|---|---|---|
| [`export-runbook.md`](export-runbook.md) — freeze, export, validate, hand over | E6-03 | — (written and rehearsed 2026-12-28; the subdomain's name is open, PL-OQ-15 (b)) |
| `runbook.md` — host, DNS, Turnstile, sending domains, secrets, flags in order, backups, monitoring, rollback, go-live | E10-06 | PL-OQ-14, PL-OQ-15 |
| `production-readiness.md` — the founder's sign-off checklist | E10-07 | E10-06 |

The copied infrastructure (Compose, Caddy, backups, deploy and rollback scripts, firewall, monitoring) is kept and renamed (E1-01, E1-03); its environment variables are in `infra/ENV.md`.
