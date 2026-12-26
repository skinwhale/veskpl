#!/bin/bash
# Stands in for the browser image's Chromium executable inside the
# contact-sheet browser container of test/member-leaderboard-redesign.test.mjs,
# which copies it over the executable at container start and keeps the real one
# beside it as <executable>.real. Playwright 1.62.1's run-server passes no
# browser log lines, whatever DEBUG says, so this copies Chromium's stderr both
# to Playwright, as before, and to the container's stderr (process 1's), where
# the suite keeps the last 200 lines for a failed capture's error. Arguments
# reach Chromium unchanged (founder decision D-206, 2026-12-26, G3-3-B3;
# docs/testing/strategy.md#unable-to-capture-screenshot).
exec 2> >(tee -a /proc/1/fd/2 >&2)
printf '%s\n' 'velskins-chromium-stderr-wrapper: start' >&2
exec "$0.real" "$@"
