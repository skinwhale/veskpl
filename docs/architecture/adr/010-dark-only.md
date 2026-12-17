# ADR-010 — Dark theme only

**Status:** Accepted · **Date:** 2026-12-15

**Context.** Valstara was light-first with a theme toggle that wrote one storage value. BG §6.4: the product UI is dark at launch (a light theme may come later); Paper is for editorial blocks. The mock-up is dark with one Paper band.

**Decision.** One dark theme. No toggle, no `prefers-color-scheme` light variant, no storage write. Paper-50 only where the design spec says.

**Consequences.** E2-08 removes the toggle; E3-01 removes the light tokens; the privacy gate's storage allowlist becomes empty.

**Sources.** BG §6.4 · mock-up 00.
