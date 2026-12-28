// E6-02, E6-03:
// `tsx scripts/export-prelaunch.ts --output=<new directory> [--rehearsal]`.
//
// Writes the pre-launch export (docs/data/export-contract.md) into a new
// directory: the main contract's partners.jsonl and attributions.jsonl, and
// the site's members.jsonl, partner-statuses.jsonl and referrals.jsonl. The
// directory is created with mode 0700 and each file with mode 0600; a
// directory that exists, or one inside this repository (the web root and
// anything that could be committed), is refused. After writing, every line of
// every file is validated against its schema. A failure removes the
// directory, so a partial or invalid export never remains to be handed over.
// Prints each file's line count.
//
// Without `--rehearsal` it is the final export: it refuses to run before the
// freeze (24 hours before `launch.at`), while signup.enabled or
// referral.enabled is on, or when the data holds a member or referral made
// after the freeze. A rehearsal skips those checks and is never handed over.
// The procedure is docs/ops/export-runbook.md.
import { createWriteStream, type WriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { finished } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

import { getDatabaseUrl } from '../src/server/config.ts';
import { createPool } from '../src/server/db/pool.ts';
import { assertExportFrozen } from '../src/server/export/freeze.ts';
import {
  runPrelaunchExport,
  type PrelaunchExportFile,
} from '../src/server/export/prelaunch.ts';
import {
  formatExportReport,
  prelaunchExportFiles,
  validateExportDirectory,
} from '../src/server/export/validate.ts';
import { getFreezeAt } from '../src/server/settings/index.ts';

const repositoryRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const usage =
  'Usage: tsx scripts/export-prelaunch.ts --output=<new directory> [--rehearsal]';

/** The output directory, refused inside the repository. */
export function exportOutputDirectory(args: readonly string[]): string {
  const [argument, ...rest] = args;
  if (rest.length > 0 || !argument?.startsWith('--output=')) {
    throw new Error(usage);
  }
  const value = argument.slice('--output='.length);
  if (value === '') throw new Error(usage);
  const output = resolve(value);
  const inside = relative(repositoryRoot, output);
  if (inside === '' || (!inside.startsWith('..') && !isAbsolute(inside))) {
    throw new Error(
      'The export is written outside the repository and the web root.',
    );
  }
  return output;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const rehearsal = args.at(-1) === '--rehearsal';
  const output = exportOutputDirectory(rehearsal ? args.slice(0, -1) : args);
  const database = createPool(getDatabaseUrl());
  const streams = new Map<PrelaunchExportFile, WriteStream>();
  let created = false;
  let completed = false;
  try {
    // Refuse an existing directory, so an earlier export is never overwritten.
    await mkdir(output, { recursive: false, mode: 0o700 });
    created = true;
    for (const { name } of prelaunchExportFiles) {
      streams.set(
        name,
        createWriteStream(join(output, name), { flags: 'wx', mode: 0o600 }),
      );
    }
    const counts = await runPrelaunchExport(
      database,
      async (file, chunk) => {
        const stream = streams.get(file);
        if (stream === undefined)
          throw new Error(`Unknown export file ${file}.`);
        if (!stream.write(chunk)) await once(stream, 'drain');
      },
      rehearsal
        ? {}
        : {
            check: (snapshot) =>
              assertExportFrozen(snapshot, getFreezeAt(), new Date()),
          },
    );
    await Promise.all(
      [...streams.values()].map(async (stream) => {
        const done = finished(stream);
        stream.end();
        await done;
      }),
    );
    const report = await validateExportDirectory(output, prelaunchExportFiles);
    if (!report.valid) {
      for (const line of formatExportReport(report)) {
        process.stderr.write(`${line}\n`);
      }
      throw new Error('The export failed validation and was removed.');
    }
    completed = true;
    process.stdout.write(`${JSON.stringify(counts)}\n`);
    process.stderr.write(
      rehearsal
        ? 'Rehearsal: the freeze was not checked. Never hand these files over.\n'
        : 'Final export: the freeze held.\n',
    );
  } finally {
    if (created && !completed) {
      for (const stream of streams.values()) stream.destroy();
      await rm(output, { recursive: true, force: true });
    }
    await database.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
