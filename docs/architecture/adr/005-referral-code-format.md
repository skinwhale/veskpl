# ADR-005 — Referral codes in the main platform's format; attribution by SteamID64

**Status:** Accepted · **Date:** 2026-12-15

**Context.** Valstara codes were `A–Z0–9`, 4–16 characters, and edges keyed by e-mail identity. The main platform imports `referralCode` matching `^[A-HJ-NP-Z2-9]{6,16}$` (case-insensitive) and attributions by `referredSteamId64` (main spec §1, §2.1; TD §15).

**Decision.** Generated codes: 12 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, from a CSPRNG. Chosen partner codes: 6–16 characters matching the contract regex, stored upper-case, checked against a blocklist. A check constraint enforces the format. Attribution: first touch, immutable, one edge per referred SteamID64, written at the referred person's first Steam sign-in, confirmed when they become a verified member; self-referral by SteamID64 rejected.

**Consequences.** E4-04, E4-05; any copied code outside the format is rewritten by a migration.

**Sources.** Main spec §1, §2.1 · TD §15 · BP §8.4.
