import { resolve } from 'node:path';

import { currentRulesDataFromFiles } from './current-rules-file.ts';

export interface CurrentDrawRules {
  /** `null` only on the placeholder version (P-048). */
  readonly prizeCount: number | null;
  readonly rulesVersion: string;
  readonly rulesSha256: string;
  /** The version's `entriesFrom`; the draw's entry start derives from it. */
  readonly entriesFrom?: string | null;
}

export async function currentDrawRulesFromFiles(
  directory = resolve(process.cwd(), 'src/content/giveaway-rules'),
): Promise<CurrentDrawRules> {
  const rules = await currentRulesDataFromFiles(directory);
  return {
    prizeCount: rules.prizeCount,
    rulesVersion: rules.rulesVersion,
    rulesSha256: rules.sha256,
    entriesFrom: rules.entriesFrom,
  };
}
