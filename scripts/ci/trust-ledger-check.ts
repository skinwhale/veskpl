// E11.8-01: run before every build. Every file in src/content/trust-ledger/
// must be a Trust Ledger entry, `YYYY-MM.json`, holding that month and
// passing the entry schema, with no forbidden-copy term. Any problem fails
// the build. The site's bundle validates the same entries again
// (src/server/trust-ledger/bundled.ts), so the build cannot pass over one.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  trustLedgerDirectory,
  trustLedgerEntryFile,
  trustLedgerFileProblems,
} from '../../src/server/trust-ledger/ledger.ts';

const root = process.cwd();
const policy = JSON.parse(
  await readFile(join(root, 'scripts/forbidden-copy.json'), 'utf8'),
) as { entries: { term: string }[] };

const directory = join(root, trustLedgerDirectory);
let names: string[];
try {
  names = (await readdir(directory)).filter((name) => !name.startsWith('.'));
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  names = [];
}
// The named operator reviews the exact bytes in the publication PR. A review
// of an earlier draft cannot authorize a changed entry.
const entryNames = names.filter((name) => trustLedgerEntryFile.test(name));
const reviews: unknown =
  entryNames.length === 0
    ? {}
    : JSON.parse(
        await readFile(
          join(root, 'config/trust-ledger-privacy-reviews.json'),
          'utf8',
        ),
      );
if (reviews === null || typeof reviews !== 'object' || Array.isArray(reviews))
  throw new Error('Trust Ledger privacy reviews must be keyed by entry file.');
const reviewByEntry = reviews as Record<
  string,
  { reviewed_by?: unknown; sha256?: unknown } | undefined
>;
const files: Record<string, unknown> = {};
const problems: string[] = [];
for (const name of names.sort()) {
  const bytes = await readFile(join(directory, name));
  const source = bytes.toString('utf8');
  if (trustLedgerEntryFile.test(name)) {
    const review = reviewByEntry[name];
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (
      typeof review?.reviewed_by !== 'string' ||
      review.reviewed_by.trim() === '' ||
      review.reviewed_by.startsWith('system:') ||
      review.sha256 !== hash
    )
      problems.push(`${name}: missing privacy review for these exact bytes`);
  }
  for (const { term } of policy.entries) {
    if (
      new RegExp(
        `\\b${term.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\b`,
        'iu',
      ).test(source)
    )
      problems.push(`${name}: forbidden copy "${term}"`);
  }
  try {
    files[name] = JSON.parse(source);
  } catch {
    problems.push(`${name}: not valid JSON`);
    files[name] = null;
  }
}
problems.push(...trustLedgerFileProblems(files));
if (problems.length > 0) {
  process.stderr.write(
    `A Trust Ledger entry failed its checks:\n${[...new Set(problems)].map((problem) => `- ${problem}`).join('\n')}\n`,
  );
  process.exit(1);
}
