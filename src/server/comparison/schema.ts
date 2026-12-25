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

function dataError(
  input: unknown,
  path: readonly PropertyKey[],
  reason: string,
): ComparisonDataError {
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
    field === 'sellerFeeTiers'
      ? ` sellerFeeTiers[${String(tierIndex ?? 0)}]${tierField === undefined ? '' : `.${String(tierField)}`}`
      : field === undefined
        ? ''
        : ` ${String(field)}`;
  return new ComparisonDataError(location + detail, reason);
}

export function parseComparisonData(input: unknown): Marketplace[] {
  const result = marketplaces.safeParse(input);
  if (result.success) return result.data;

  const { code, path, message } = result.error.issues[0];
  throw dataError(input, path, code === 'custom' ? message : 'invalid value');
}

type JsonScope =
  | { kind: 'object'; key: string; keys: Set<string> }
  | { kind: 'array'; index: number };

function duplicatePropertyPath(raw: string): PropertyKey[] | undefined {
  // JSON.parse has checked syntax. Scan full string tokens so punctuation in
  // values stays inside the string and escapes in property names can be decoded.
  const tokens = /"(?:[^"\\]|\\.)*"([ \t\r\n]*:)?|[{}[\],]/gu;
  const scopes: JsonScope[] = [];
  for (const [token, colon] of raw.matchAll(tokens)) {
    const scope = scopes.at(-1);
    switch (token) {
      case '{':
        scopes.push({ kind: 'object', key: '', keys: new Set() });
        break;
      case '[':
        scopes.push({ kind: 'array', index: 0 });
        break;
      case '}':
      case ']':
        scopes.pop();
        break;
      case ',':
        if (scope?.kind === 'array') scope.index += 1;
        break;
      default: {
        if (colon === undefined || scope?.kind !== 'object') break;
        const key: string = JSON.parse(token.slice(0, -colon.length));
        scope.key = key;
        if (scope.keys.has(key)) {
          return scopes.map((parent) =>
            parent.kind === 'object' ? parent.key : parent.index,
          );
        }
        scope.keys.add(key);
      }
    }
  }
}

/**
 * Boot refuses a `checkedOn` after the current UTC date: a date in the future
 * would never go stale under `comparison.maxAgeDays`.
 */
export function rejectFutureCheckedOn(
  marketplaces: readonly Marketplace[],
  now: Date,
): void {
  const today = now.toISOString().slice(0, 10);
  const future = marketplaces.find(({ checkedOn }) => checkedOn > today);
  if (future !== undefined) {
    throw new ComparisonDataError(
      `marketplace ${future.id} checkedOn`,
      'later than the current UTC date',
    );
  }
}

export function parseComparisonJson(raw: string): Marketplace[] {
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    throw new ComparisonDataError('<root>', 'expected valid JSON');
  }

  const duplicate = duplicatePropertyPath(raw);
  if (duplicate !== undefined) {
    const [index, field, tierIndex] = duplicate;
    const location: PropertyKey[] = typeof index === 'number' ? [index] : [];
    if (field === 'sellerFeeTiers') {
      location.push(field, typeof tierIndex === 'number' ? tierIndex : 0);
    }
    throw dataError(input, location, 'duplicate property');
  }

  return parseComparisonData(input);
}
