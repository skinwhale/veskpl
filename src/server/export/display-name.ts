// E6-02 item 4: the public name a `partners.jsonl` line carries.

/** The contract's `displayName` limit, in UTF-16 code units (`.max(64)`). */
export const exportDisplayNameLimit = 64;

/**
 * A partner's own display name, else its linked member's Steam name (founder
 * decision 2026-12-29, P-039); for a `user` line (no own name), the member's Steam name
 * (OQ-19). A longer name is shortened to at most 64 UTF-16 code units without
 * splitting a surrogate pair. `null` means no name at all, and then there is no
 * `partners.jsonl` line: no fallback name is invented.
 */
export function exportDisplayName(
  ownName: string | null,
  steamName: string | null,
): string | null {
  const name = ownName ?? steamName;
  if (name === null || name === '') return null;
  if (name.length <= exportDisplayNameLimit) return name;
  const last = name.charCodeAt(exportDisplayNameLimit - 1);
  // A high surrogate in the last kept place starts a pair the cut would split.
  const end =
    last >= 0xd800 && last <= 0xdbff
      ? exportDisplayNameLimit - 1
      : exportDisplayNameLimit;
  return name.slice(0, end);
}
