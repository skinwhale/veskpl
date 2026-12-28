import { createHash } from 'node:crypto';
import { z } from 'astro/zod';

// FOUNDER-INPUT P-048: the Velskins rules-version schema (decision 15). The
// founder, with legal advice, decides which limits a published Giveaway 1
// rules version must meet (PL-OQ-06 a and g).
export const giveawayRulesSchema = z.object({
  rulesVersion: z.string().regex(/^VS-GW1-\d{8}-r[1-9]\d*$/u),
  portTarget: z.literal('/giveaway/rules'),
  publishedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
  revision: z.number().int().positive(),
  title: z.string().min(1),
  description: z.string().min(1),
  versionLabel: z.string().min(1),
  earlierVersionsNote: z.string().min(1),
  prizeCount: z.number().int().positive().nullable(),
  prizeValueUsd: z.number().positive().nullable(),
  placeholder: z.boolean(),
  entriesFrom: z.iso.datetime().nullable(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
});

export type GiveawayRulesData = z.infer<typeof giveawayRulesSchema>;

export interface RulesRevision {
  rulesVersion: string;
  sha256: string;
  html: string;
  title: string;
  description: string;
  publishedOn: string;
  revision: number;
  prizeCount: number | null;
  prizeValueUsd: number | null;
  placeholder: boolean;
  entriesFrom: string | null;
}

export function compareRulesRevisions(
  left: Pick<RulesRevision, 'publishedOn' | 'revision'>,
  right: Pick<RulesRevision, 'publishedOn' | 'revision'>,
): number {
  return left.publishedOn === right.publishedOn
    ? left.revision - right.revision
    : left.publishedOn.localeCompare(right.publishedOn);
}

function escapeHtml(value: string): string {
  return value.replaceAll(/[&<>"']/gu, (character) => {
    const escaped: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return escaped[character];
  });
}

export function renderRulesArticle(
  data: Pick<
    GiveawayRulesData,
    'title' | 'versionLabel' | 'rulesVersion' | 'earlierVersionsNote'
  >,
  renderedHtml: string,
): string {
  return (
    `<h1>${escapeHtml(data.title)}</h1>` +
    `<p><strong>${escapeHtml(data.versionLabel)}</strong> ${escapeHtml(data.rulesVersion)} · ${escapeHtml(data.earlierVersionsNote)}</p>` +
    renderedHtml
  );
}

export function validateRulesMetadata(filePath: string, input: unknown) {
  const data = giveawayRulesSchema.parse(input);
  if (filePath.split('/').at(-1) !== `${data.rulesVersion}.md`) {
    throw new Error('Giveaway rules filename must equal rulesVersion.');
  }
  const versionSuffix = `${data.publishedOn.replaceAll('-', '')}-r${data.revision}`;
  if (!data.rulesVersion.endsWith(versionSuffix)) {
    throw new Error(
      'Giveaway rules version must match publication date and revision.',
    );
  }
  return data;
}

/** What an entry stamps, and what the entry period and the flag read. */
export function rulesEntryStamp(data: GiveawayRulesData) {
  return {
    rulesVersion: data.rulesVersion,
    sha256: data.sha256,
    placeholder: data.placeholder,
    entriesFrom: data.entriesFrom,
  };
}

export function validateRulesRevision(input: {
  filePath: string;
  data: unknown;
  body: string;
  renderedHtml: string;
}): RulesRevision {
  const data = validateRulesMetadata(input.filePath, input.data);
  if (
    /\[(?:todo|tbd|placeholder|set by)[^\]]*\]|\b(?:todo|tbd|placeholder|lorem ipsum|dummy product)\b/iu.test(
      input.body,
    )
  ) {
    throw new Error('Giveaway rules contain a placeholder marker.');
  }
  if (!data.placeholder) {
    // The US$5,000 pool limit, for every published version (P-048).
    if (data.prizeCount === null || data.prizeValueUsd === null) {
      throw new Error('Giveaway rules must state the prize count and value.');
    }
    if (data.prizeCount * data.prizeValueUsd >= 5000) {
      throw new Error('The giveaway prize pool must stay below US$5,000.');
    }
  }

  const html = renderRulesArticle(data, input.renderedHtml);
  const actualHash = createHash('sha256').update(html, 'utf8').digest('hex');
  if (actualHash !== data.sha256) {
    throw new Error(
      `Giveaway rules ${data.rulesVersion} SHA-256 mismatch: recorded ${data.sha256}, rendered ${actualHash}.`,
    );
  }
  return {
    ...rulesEntryStamp(data),
    html,
    title: data.title,
    description: data.description,
    publishedOn: data.publishedOn,
    revision: data.revision,
    prizeCount: data.prizeCount,
    prizeValueUsd: data.prizeValueUsd,
    placeholder: data.placeholder,
    entriesFrom: data.entriesFrom,
  };
}

export function validateRulesCatalog<
  Revision extends Pick<
    RulesRevision,
    'rulesVersion' | 'publishedOn' | 'revision'
  >,
>(
  revisions: Revision[],
): {
  current: Revision;
  byVersion: ReadonlyMap<string, Revision>;
} {
  const byVersion = new Map<string, Revision>();
  for (const revision of revisions) {
    if (byVersion.has(revision.rulesVersion)) {
      throw new Error('Giveaway rules versions must be unique.');
    }
    byVersion.set(revision.rulesVersion, revision);
  }
  if (revisions.length === 0) {
    throw new Error('At least one giveaway rules revision is required.');
  }
  const ordered = [...revisions].sort(compareRulesRevisions);
  for (let index = 1; index < ordered.length; index += 1) {
    if (
      ordered[index].publishedOn === ordered[index - 1].publishedOn &&
      ordered[index].revision === ordered[index - 1].revision
    ) {
      throw new Error(
        'Giveaway rules publication date and revision must be unique.',
      );
    }
  }
  return { current: ordered[ordered.length - 1], byVersion };
}
