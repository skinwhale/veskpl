# Module: partner

PL-OQ-17 defines the application and review flow. The application and dashboard layouts are developed in E5-10 and E5-15. E7-05 owns the remaining digest and announcement copy.

## Applications and review

Applicants enter their social handles, choose which of those platforms they would promote on, select a follower range and supply one contact method. The note is optional. The confirmation that they do not promote gambling sites is required. A confirmed application does not join the waitlist or enter a giveaway.

E-mail applications use double opt-in on a contact row without a SteamID64. Discord, WhatsApp and Telegram applications enter review on validated submission and create no subscriber. The founder verifies these contacts by hand. A Turnstile timeout leaves the typed values in the form. Non-e-mail submissions receive 503 without recording anything. E-mail takes the existing stricter rate limit and records the challenge-timeout flag when applicable.

Drain the previous release's queued partner form intake before migrating. Migration 0091 locks the intake table against writes and refuses while either kind of work is unexpired. The worker removes old payloads as failed work without acting on their contents. The migration also refuses while any legacy partner has kind `standard`; no legacy partner is converted (founder decision 2026-12-29, P-030). Old application answers stay under the existing purge. Approval of an old application returns 400 `invalid_input`: the applicant applies again on the new form (founder decision 2026-12-29, P-031).

Approval requires a founder-chosen kind (`creator`, `community` or `vendor`) and code. Codes follow the main platform's format and blocklist and are unique regardless of case. Review mail goes only to confirmed addresses. The founder can replace a code from approval onward, while its registry row still has an owner. Replacement retires the old code permanently, preserves every existing attribution and writes `partner.code_changed`. The new code is registered inactive and uses the same activation path as the original.

The review CSV preserves its columns, order and paging. It includes unpurged contracted partners with a verified linked member and a confirmed, unsuppressed application inbox. E-mail and marketing consent columns come from the application inbox. Counts come from the linked member. New applications leave FULL_NAME empty (founder decision 2026-12-29, P-032).

## Steam linking and dashboard

After contract signing, an authenticated admin can issue a single-use link expiring after `partners.signupLinkTtlDays`. Issuance replaces the previous link. The URL is returned once with no-store, the database holds only its token hash, and issuance audit detail is empty. A linked partner cannot get another link or rebind to a different Steam account.

The native sign-up form carries the query through its own POST. The signed Steam state includes the link ID. The verified callback links and consumes the link in one transaction after the joining gate. A used, expired or replaced link does not link an account. The same applies to a link for a partner already bound to Steam or an account already bound to a partner. A limited new account's acknowledgement step keeps the link unconsumed. The person can reopen the link after the member record exists.

`partners.enabled` defaults off. The dashboard opens through the linked Steam session. A partner's code resolves and new partner edges accrue only while the programme is enabled, the partner is active and its linked Steam member is verified. The linked member is the referrer. The application contact never counts. The dashboard shows its own partner's facts and the retained snapshot's ranked names and counts. Settings writes require the session's CSRF token and a signed tag matching the current stored name settings.

Commission is stated from `partners.commissionBps`, as a share of the seller fee for life. This site pays nothing.

Historical `partner_dashboard` rows are reached only by the shared purge, export and erasure paths until they expire.

## Partner mail

The auto-invite still requires a verified member at the referral threshold, marketing consent and an unsuppressed address. It excludes a member already linked to any partner or whose confirmed address is held by an unpurged, separately confirmed e-mail application. Unconfirmed applications and unlinked applications using another contact method do not exclude the member.

The welcome and first-signup mail link to `/partners/dashboard` and tell the recipient to sign in with Steam. A welcome resolves the live code through the partner in its send-once key and checks that the queued recipient still owns it. Dispatch leaves welcomes queued while `partners.enabled` is off. A pause before dispatch commits a reservation leaves the welcome eligible for a fresh submission on resumption. An earlier submission with an uncertain outcome still follows the e-mail replay window. Historical welcome token references are ignored.

Optional mail uses the linked, verified Steam member's confirmed address. The linked member is the subject of counts and unsubscribe tokens. Marketing consent is neither required nor read for this mail. The digest and announcements link to the dashboard. Their opt-out turns off only that partner's optional mail. Suppression is checked again at dispatch.

## Data requests

Founder decision 2026-12-29 (P-029): a Steam-session data request includes the partner directly linked to that SteamID64. Deleting through that session purges that partner and clears the link in the request transaction. Member erasure is then fulfilled through the existing queue.

A confirmed mailbox covers its own application, without disclosing the linked SteamID64. When both rows independently confirmed the same inbox, one mailbox confirmation can cover both rows under P-014. Erasure of the application contact detaches historical edges that used that row as the referrer. Edges referred by the linked Steam member keep their endpoints when only the application contact is erased. Erasure of that member detaches its edges.
