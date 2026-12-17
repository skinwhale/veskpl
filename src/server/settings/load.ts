import { readFileSync } from 'node:fs';

import { campaignSettingsSchema, type CampaignSettings } from './schema.ts';

const credentialPatterns: readonly [RegExp, string][] = [
  // Keep the four CI secret-scan formats in sync with scripts/ci/security-gates.mjs.
  [/-----BEGIN(?: [A-Z]+)? PRIVATE KEY-----/u, 'private key header'],
  [/(?:ghp|github_pat)_[A-Za-z0-9_]{20,}/u, 'GitHub credential pattern'],
  [/AKIA[0-9A-Z]{16}/u, 'AWS credential pattern'],
  [/\bsk_(?:live|test)_[A-Za-z0-9]{16,}/u, 'secret key pattern'],
  [/re_[A-Za-z0-9_]{16,}/u, 'Resend credential pattern'],
  [/xkeysib-|xsmtpsib-/u, 'Brevo credential prefix'],
  [/eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/u, 'JWT pattern'],
  [/[A-Za-z0-9]{32,}/u, '32-character token pattern'],
  [/[a-z][a-z0-9+.-]*:\/\/[^/\\\s?#]*@/iu, 'URL user information'],
];

class CampaignSettingsError extends Error {
  constructor(key: string, reason: string) {
    super(
      `Invalid campaign settings in config/campaign.json: ${key}: ${reason}.`,
    );
    this.name = 'CampaignSettingsError';
  }
}

function safePropertyName(key: string): string {
  const isIdentifier = /^[A-Za-z][A-Za-z0-9_]*$/u.test(key);
  return isIdentifier &&
    !credentialPatterns.some(([pattern]) => pattern.test(key))
    ? key
    : '<key>';
}

function settingKey(path: readonly PropertyKey[]): string {
  let name = '';
  for (const segment of path) {
    if (typeof segment === 'number') {
      name += `[${segment}]`;
    } else {
      const key =
        typeof segment === 'string' ? safePropertyName(segment) : '<key>';
      name += name === '' ? key : `.${key}`;
    }
  }
  return name || '<root>';
}

type JsonScope =
  | { kind: 'object'; key: string; keys: Set<string> }
  | { kind: 'array'; index: number };

function rejectDuplicateProperties(raw: string): void {
  // JSON.parse has already checked syntax. Scan the original tokens because
  // the parsed object only retains the last occurrence of each property.
  const tokens = /"([ \t\r\n]*:)?|\\.|[{}[\],]/gu;
  const scopes: JsonScope[] = [];
  let stringStart: number | undefined;

  for (const match of raw.matchAll(tokens)) {
    const [token, colon] = match;
    const delimiter = token[0];
    if (stringStart !== undefined && delimiter !== '"') {
      continue;
    }

    const scope = scopes.at(-1);
    switch (delimiter) {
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
        if (scope?.kind === 'array') {
          scope.index += 1;
        }
        break;
      case '"':
        if (stringStart === undefined) {
          stringStart = match.index;
          break;
        }
        if (colon !== undefined && scope?.kind === 'object') {
          const key: string = JSON.parse(
            raw.slice(stringStart, match.index + 1),
          );
          scope.key = key;
          if (scope.keys.has(key)) {
            const path = scopes.map((parent) =>
              parent.kind === 'object' ? parent.key : parent.index,
            );
            throw new CampaignSettingsError(
              settingKey(path),
              'duplicate property',
            );
          }
          scope.keys.add(key);
        }
        stringStart = undefined;
        break;
    }
  }
}

function rejectCredentials(value: unknown, path: PropertyKey[] = []): void {
  if (typeof value === 'string') {
    const matched = credentialPatterns.find(([pattern]) => pattern.test(value));
    if (matched !== undefined) {
      throw new CampaignSettingsError(settingKey(path), matched[1]);
    }

    // The URL parser can also recognise user information after normalising a URL.
    const url = URL.parse(value);
    if (url !== null && (url.username !== '' || url.password !== '')) {
      throw new CampaignSettingsError(settingKey(path), 'URL user information');
    }
  } else if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      rejectCredentials(item, [...path, index]);
    }
  } else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      rejectCredentials(item, [...path, key]);
    }
  }
}

export function loadCampaignSettings(): CampaignSettings {
  let raw: string;
  try {
    raw = readFileSync('config/campaign.json', 'utf8');
  } catch {
    throw new CampaignSettingsError('<root>', 'could not read file');
  }

  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    throw new CampaignSettingsError('<root>', 'expected valid JSON');
  }

  rejectDuplicateProperties(raw);
  rejectCredentials(input);
  const result = campaignSettingsSchema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    if (issue.code === 'unrecognized_keys') {
      throw new CampaignSettingsError(
        settingKey([...issue.path, issue.keys[0]]),
        'unknown setting',
      );
    }
    throw new CampaignSettingsError(settingKey(issue.path), 'invalid value');
  }
  return result.data;
}
