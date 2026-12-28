import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseFrontmatter } from 'astro/markdown';

import type { CurrentGiveawayRules } from './accrue.ts';
import {
  rulesEntryStamp,
  validateRulesCatalog,
  validateRulesMetadata,
  type GiveawayRulesData,
} from './rules.ts';

const rulesDirectory = () =>
  resolve(process.cwd(), 'src/content/giveaway-rules');

/**
 * The current rules version's validated frontmatter, read with Astro's
 * frontmatter parser and the rules catalog's metadata checks.
 */
export async function currentRulesDataFromFiles(
  directory = rulesDirectory(),
): Promise<GiveawayRulesData> {
  const revisions = [];
  for (const name of await readdir(directory)) {
    if (!name.endsWith('.md')) continue;
    const source = await readFile(join(directory, name), 'utf8');
    revisions.push(
      validateRulesMetadata(name, parseFrontmatter(source).frontmatter),
    );
  }
  return validateRulesCatalog(revisions).current;
}

/** What an entry stamps, and what the flag and the entry period read. */
export async function currentRulesFromFiles(
  directory = rulesDirectory(),
): Promise<CurrentGiveawayRules> {
  return rulesEntryStamp(await currentRulesDataFromFiles(directory));
}
