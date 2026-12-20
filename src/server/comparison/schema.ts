import { z } from 'zod';

const minor = z
  .string()
  .regex(/^[0-9]+$/u)
  .transform(BigInt);
const bps = z.int().min(0).max(10_000);
const label = z.string().trim().min(1);
const marketplaceId = z
  .string()
  .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/u)
  .refine((id) => id !== 'velskins');
const sourceUrl = z
  .url({ protocol: /^https?$/u, hostname: z.regexes.domain })
  .refine((value) => {
    const url = URL.parse(value);
    return url !== null && url.username === '' && url.password === '';
  });
const tier = z.strictObject({
  fromMinor: minor,
  toMinor: minor.optional(),
  bps,
});

const sellerFeeTiers = z.array(tier).superRefine((tiers, context) => {
  const issue = (index: number, field: string, message: string) => {
    context.addIssue({ code: 'custom', path: [index, field], message });
  };
  if (tiers.length === 0) {
    issue(0, 'fromMinor', 'at least one tier is required');
    return;
  }
  for (const [index, { fromMinor, toMinor }] of tiers.entries()) {
    if (toMinor === undefined && index !== tiers.length - 1) {
      issue(index, 'toMinor', 'only the last tier may be open-ended');
    }
    if (toMinor !== undefined && toMinor < fromMinor) {
      issue(index, 'toMinor', 'must be at least fromMinor');
    }
    const previousEnd = tiers[index - 1]?.toMinor;
    if (previousEnd !== undefined && fromMinor !== previousEnd + 1n) {
      issue(
        index,
        'fromMinor',
        'must follow the previous tier without a gap or overlap',
      );
    }
  }
});

const marketplace = z.strictObject({
  id: marketplaceId,
  displayName: label,
  sellerFeeTiers,
  withdrawal: z.strictObject({
    bps: bps.optional(),
    fixedMinor: minor.optional(),
  }),
  conversion: z.strictObject({ bps: bps.optional() }),
  checkedOn: z.iso.date(),
  sourceUrl,
  sourceLabel: label,
  note: label.optional(),
});

const marketplaces = z.array(marketplace).superRefine((rows, context) => {
  const seen = new Set<string>();
  for (const [index, { id }] of rows.entries()) {
    if (seen.has(id)) {
      context.addIssue({
        code: 'custom',
        path: [index, 'id'],
        message: 'duplicate marketplace id',
      });
    }
    seen.add(id);
  }
});

export type Marketplace = z.infer<typeof marketplace>;

export class ComparisonDataError extends Error {
  constructor(location: string, reason: string) {
    super(
      `Invalid comparison data in config/comparison.json: ${location}: ${reason}.`,
    );
    this.name = 'ComparisonDataError';
  }
}

export function parseComparisonData(input: unknown): Marketplace[] {
  const result = marketplaces.safeParse(input);
  if (result.success) return result.data;

  const { code, path, message } = result.error.issues[0];
  const [index, field, tierIndex, tierField] = path;
  const row: unknown =
    Array.isArray(input) && typeof index === 'number' ? input[index] : null;
  const id =
    row !== null && typeof row === 'object' && 'id' in row
      ? marketplaceId.safeParse(row.id)
      : undefined;
  const location = id?.success
    ? `marketplace ${id.data}`
    : `marketplaces[${String(index ?? 'root')}]`;
  const detail =
    field === 'sellerFeeTiers' && typeof tierIndex === 'number'
      ? ` sellerFeeTiers[${tierIndex}]${tierField === undefined ? '' : `.${String(tierField)}`}`
      : field === undefined
        ? ''
        : ` ${String(field)}`;
  throw new ComparisonDataError(
    location + detail,
    code === 'custom' ? message : 'invalid value',
  );
}
