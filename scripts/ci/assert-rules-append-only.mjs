import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const rulesDirectory = 'src/content/giveaway-rules';

// Founder decision 2026-12-28 (E4-09 item 10): the four earlier rules revisions
// may be deleted, and only deleted. Every other revision stays append-only.
const deletableRevisions = new Set([
  `${rulesDirectory}/VAL-GW-LAUNCH-20260925-r1.md`,
  `${rulesDirectory}/VAL-GW-LAUNCH-20261001-r1.md`,
  `${rulesDirectory}/VAL-GW-LAUNCH-20261009-r1.md`,
  `${rulesDirectory}/VAL-GW-LAUNCH-20261126-r1.md`,
]);

function git(root, args) {
  return execFileSync('git', args, { cwd: root });
}

export function assertRulesAppendOnly(root, baseRevision) {
  const files = git(root, [
    'ls-tree',
    '-r',
    '--name-only',
    baseRevision,
    '--',
    rulesDirectory,
  ])
    .toString('utf8')
    .trim()
    .split('\n')
    .filter((path) => path.endsWith('.md'));
  for (const file of files) {
    const published = git(root, ['show', `${baseRevision}:${file}`]);
    let working;
    try {
      working = readFileSync(join(root, file));
    } catch {
      if (deletableRevisions.has(file)) continue;
      throw new Error(`Published giveaway rules revision was deleted: ${file}`);
    }
    if (!published.equals(working)) {
      throw new Error(`Published giveaway rules revision was edited: ${file}`);
    }
  }
}
