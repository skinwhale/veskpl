# ADR-009 — Crimson Ledger tokens and the Velskins copy layer

**Status:** Accepted · **Date:** 2026-12-15

**Context.** The copy carries Valstara's palette, fonts and copy. BG §4–§6 define the Velskins brand; the founder's note confirms the brand colours seen in the mock-up are BG's.

**Decision.** `src/styles/tokens.css` holds exactly the BG tokens (via the main platform's tokens file); the three BG fonts are self-hosted; all strings live in the Velskins copy layer with source comments; the forbidden-word scan uses BG §4.4 plus Valstara terms. Components use tokens only (the copied literal-value check stays).

**Consequences.** E3-01 … E3-05; every E5 ticket builds on them.

**Sources.** BG §4, §5, §6 · founder note · main tokens and copy rules.
