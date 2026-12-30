import type { DatabaseConnection } from '../../src/server/db/pool.ts';

/**
 * E4-14 (D-273 item 5): the shared fixture for tests whose members must have
 * entered Giveaway 1 with an open country. The code under test gets the
 * sample list through its injectable dependencies; the code itself keeps no
 * fallback list, so the shipped `campaign.giveaway1.openCountries` stays
 * empty (FOUNDER-INPUT P-056).
 */
export const sampleOpenCountry = 'DE';
export const sampleOpenCountries: readonly string[] = Object.freeze([
  sampleOpenCountry,
  'NL',
]);
/** A country that is not in `sampleOpenCountries`. */
export const sampleClosedCountry = 'US';

type Executor =
  | Pick<DatabaseConnection, 'execute'>
  | { query(text: string, values?: unknown[]): Promise<unknown> };

/**
 * Stores each member's entry-step answer, as `POST /api/me/giveaway` with
 * `entry=country` would, with a sample open country unless another is given.
 * A member who already has an answer keeps it.
 */
export async function enterWithSampleCountry(
  database: Executor,
  subscriberIds: string | readonly string[],
  options: { readonly country?: string; readonly answeredAt?: Date } = {},
): Promise<void> {
  const text = `INSERT INTO giveaway_entry_country
                  (subscriber_id, country, rules_version, rules_sha256, answered_at)
                SELECT id, $2, 'VS-GW1-20260925-r1', decode(repeat('ab', 32), 'hex'), $3
                FROM unnest($1::uuid[]) AS id
                ON CONFLICT (subscriber_id) DO NOTHING`;
  const values = [
    typeof subscriberIds === 'string' ? [subscriberIds] : [...subscriberIds],
    options.country ?? sampleOpenCountry,
    options.answeredAt ?? new Date('2026-10-01T12:00:00.000Z'),
  ];
  if ('execute' in database) await database.execute({ text, values });
  else await database.query(text, values);
}
