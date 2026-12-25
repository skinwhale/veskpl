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

## Layout, senders and domains (E7-01)

- **Sending domains** are the settings `email.transactionalDomain` (Resend; `mail.velskins.com`) and `email.broadcastDomain` (Brevo; `news.velskins.com`) in `config/campaign.json`, never environment variables. Boot rejects a value that is not lowercase and the two when equal, and succeeds with either empty. Brevo is configured when `BREVO_API_KEY` or `BREVO_LIST_ID` is set, and then both are required.
- **Empty domain** ([fallbacks](../architecture/fallbacks.md)): an empty transactional domain registers no Resend provider, so its rows stay queued; maintenance skips the transactional seed test and the domain authentication check and raises one P1 (`email_transactional_domain_missing`) at start in production; admin health's `domainAuthentication` entry reads `domain: null`, `state: 'not_configured'` and `not_configured` for each record. An empty broadcast domain keeps the Brevo provider for contact sync and erasure's contact deletion; only broadcast dispatch and the broadcast seed test stop (`canBroadcast` in `providers/brevo.ts`, `emailSendingPlan` in `sending-domains.ts`), with no alert.
- **From line**: every template's From is `senderAddress(domain)` in `template-layout.ts`, the `email.fromName` setting at `hello@` on the sending domain.
- **Layout**: one palette from `src/styles/tokens.css` (`EmailTheme.palette`), dark only: no `prefers-color-scheme` block, and `color-scheme` and `supported-color-schemes` read `dark`. Fonts, sizes, spacing, radius, the 600px width and the 44px targets come from the tokens.
- **Footer** (stand-in P-019 under P-004, `docs/open-questions.md` §6): no legal-entity line; the support address is the `contact.email` setting, shown in the HTML and the plain text only while it is set; the unsubscribe link always.
