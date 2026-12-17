import { mkdir, readFile, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { z } from 'zod';

import { changeEntrySchema, changesFile } from '../schema/changes.ts';
import {
  publishedUrlSchema,
  publishedUrlsFile,
} from '../schema/published-urls.ts';
import { runIdPattern, runLogDirectory } from '../schema/run-files.ts';
import { coverageReportDirectory } from '../schema/coverage-report.ts';
import { writeFileAtomic } from '../storage/atomic-write.ts';
import { appendChanges, readChanges } from '../storage/changes-file.ts';
import {
  appendPublishedUrls,
  newPublishedUrls,
  readPublishedUrls,
} from '../storage/published-urls-file.ts';

export const pendingBuildFile = 'data/price-index/.pending-build.json';

const generationSchema = z.strictObject({
  runId: z.string().regex(runIdPattern),
  date: z.iso.date(),
  snapshot: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}(?:-(?:[2-9]|[1-9][0-9]+))?\.json$/u),
  latest: z.string(),
  runLog: z.string(),
  coverageJson: z.string(),
  coverageMarkdown: z.string(),
  changes: z.array(changeEntrySchema),
  publishedUrls: z.array(publishedUrlSchema),
});

export type BuildGeneration = z.infer<typeof generationSchema>;

function code(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}

export async function readPendingBuild(
  root: string,
): Promise<BuildGeneration | null> {
  let source: string;
  try {
    source = await readFile(resolve(root, pendingBuildFile), 'utf8');
  } catch (error) {
    if (code(error) === 'ENOENT') return null;
    throw error;
  }
  return generationSchema.parse(JSON.parse(source));
}

export async function recordPendingBuild(
  root: string,
  generation: BuildGeneration,
): Promise<void> {
  const target = resolve(root, pendingBuildFile);
  await mkdir(dirname(target), { recursive: true });
  await writeFileAtomic(target, JSON.stringify(generation), { mode: 'create' });
}

export function finishBuildPaths(generation: BuildGeneration) {
  return {
    snapshot: `data/price-index/snapshots/${generation.snapshot}`,
    latest: 'data/price-index/latest.json',
    runLog: `${runLogDirectory}/${generation.runId}.json`,
    json: `${coverageReportDirectory}/coverage-${generation.date}.json`,
    markdown: `${coverageReportDirectory}/coverage-${generation.date}.md`,
  };
}

export async function publishPendingBuild(
  root: string,
  generation: BuildGeneration,
): Promise<void> {
  const paths = finishBuildPaths(generation);
  const write = async (
    path: string,
    content: string,
    mode: 'create' | 'replace',
  ) => {
    const target = resolve(root, path);
    await mkdir(dirname(target), { recursive: true });
    try {
      await writeFileAtomic(target, content, { mode });
    } catch (error) {
      if (
        mode !== 'create' ||
        code(error) !== 'EEXIST' ||
        (await readFile(target, 'utf8')) !== content
      )
        throw error;
    }
  };

  // All operations are repeatable from the same journal. Leave latest as the
  // last write so that even a checkout without this journal cannot get a
  // newer latest from a failed build.
  const changesPath = resolve(root, changesFile);
  const urlsPath = resolve(root, publishedUrlsFile);
  const priorChanges = await readChanges(changesPath);
  const priorUrls = await readPublishedUrls(urlsPath);
  if (priorChanges === null || priorUrls === null)
    throw new Error('A price ledger disappeared during publication.');
  const known = new Set(
    priorChanges.changes.map((entry) => JSON.stringify(entry)),
  );
  await appendChanges(
    changesPath,
    generation.changes.filter((entry) => !known.has(JSON.stringify(entry))),
  );
  await appendPublishedUrls(
    urlsPath,
    newPublishedUrls(priorUrls, generation.publishedUrls),
  );
  await write(paths.snapshot, generation.latest, 'create');
  await write(paths.runLog, generation.runLog, 'replace');
  await write(paths.json, generation.coverageJson, 'replace');
  await write(paths.markdown, generation.coverageMarkdown, 'replace');
  await write(paths.latest, generation.latest, 'replace');
  await unlink(resolve(root, pendingBuildFile));
}
