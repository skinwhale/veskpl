# ADR-004 — Five islands

**Status:** Accepted · **Date:** 2026-12-15

**Context.** Valstara capped client-side islands at three (signup form, theme toggle, leaderboard). The Velskins design needs a live countdown, a compact comparison that swaps a panel, a copy-link button and the join block's states (design spec §2.5).

**Decision.** Exactly five islands: `JoinBlock` (replaces `SignupForm`), `Countdown`, `Comparison`, `CopyLink`, `Leaderboard` (kept). The theme toggle is removed (ADR-010). A sixth needs a new ADR. Each island server-renders useful HTML first. The Steam button and the Comparison price form submit with JavaScript off. The e-mail step and resend can submit without the JoinBlock script and require Turnstile for both native and island submissions. Islands hydrate with the narrowest directive (`client:visible` or `client:idle`).

**Consequences.** The zero-JS checks and the island inventory test list these five.

**Sources.** Design spec §2.5, §6 · founder note (comparison).
