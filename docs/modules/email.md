# Module: email

Status: authoritative for the target. Tickets E7-01 … E7-05, E4-07, E4-09.

## Templates

| Template | Sent when | Ticket |
|---|---|---|
| `verification_test` | E-mail step submitted | E7-02 |
| `verification_reminder` | Copied ladder | E7-02 |
| `welcome` | First e-mail verification, including confirmation of an inherited partner application (referral link, how entries work) | E4-02, E7-02 |
| `giveaway_entry_receipt` | Entry accrued | E4-07 |
| `giveaway_winner` | Winner selected | E4-09 |
| Weekly update | Weekly, to verified members with marketing consent | E7-03 |
| Launch announcement | Once, by command, at launch | E7-04 |
| Partner welcome / review | Partner lifecycle | E4-06 |
| Partner digest / announcements | Schedules | E7-05 |

Removed: `status_link` (E4-01 removes its only sender, E7-02 the template and its copy; plan E4-01 item 3), `milestone_reached` (E2-03), Subslush announcement (E2-08).

The `email_send` outbox stores reference-only payloads. New rows and changed payloads must omit the retired `tier` key. Historical sends that carry it keep their payload and can still receive state, error and timestamp updates.

## Invariants (kept)

One e-mail per business key; suppression re-checked at dispatch; no tracking pixels; no remote images; unsubscribe header; sender names and domains from settings (`email.*`); provider adapters only through `src/server/email/providers/` (PL-OQ-16).
