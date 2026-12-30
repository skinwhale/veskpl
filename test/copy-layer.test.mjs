import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  findInlineProse,
  runSecurityGates,
} from '../scripts/ci/security-gates.mjs';

// The retired brand name, read from the copy rules' term table
// (scripts/forbidden-copy.json), so that no test holds it.
const legacyName = JSON.parse(
  readFileSync(
    new URL('../scripts/forbidden-copy.json', import.meta.url),
    'utf8',
  ),
).entries.find(({ replacement }) => replacement === 'Velskins').term;
const LegacyName = legacyName[0].toUpperCase() + legacyName.slice(1);

test('the inline-prose scan finds no inline prose on the repository baseline', async () => {
  const issues = await runSecurityGates({ audit: false });
  const inlineProse = issues.filter((issue) => issue.scan === 'inline-prose');
  assert.deepEqual(
    inlineProse,
    [],
    `every customer-visible string must live in the copy layer:\n${JSON.stringify(inlineProse, null, 2)}`,
  );
});

test('findInlineProse flags literal template text', async () => {
  const hits = await findInlineProse(`<p>Join the ${LegacyName} waitlist</p>`);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].text, `Join the ${LegacyName} waitlist`);
  assert.equal(hits[0].line, 1);
});

test('findInlineProse ignores copy routed through an expression', async () => {
  // A string rendered from the copy layer is the sanctioned path and must pass,
  // otherwise the scan would forbid the very thing the ticket requires.
  const hits = await findInlineProse('<p>{landingCopy.hero.body}</p>');
  assert.deepEqual(hits, []);
});

test('findInlineProse ignores script and style bodies', async () => {
  const script = await findInlineProse(
    '<script>const message = "hello there";</script>',
  );
  assert.deepEqual(script, []);
  const style = await findInlineProse(
    '<style>.hero { color: var(--bone-50); background: red }</style>',
  );
  assert.deepEqual(style, []);
});

test('findInlineProse ignores separators, numerals and whitespace', async () => {
  const hits = await findInlineProse('<span>{numeral}</span>\n  <b>·</b> — 24');
  assert.deepEqual(hits, []);
});

test('findInlineProse flags markup nested inside an expression', async () => {
  // An element inside a map re-enters markup mode; smuggling prose there is
  // still inline prose and must not slip past the scan.
  const hits = await findInlineProse(
    '{items.map((item) => (<li>Static label</li>))}',
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0].text, 'Static label');
});

test('findInlineProse flags customer-visible prose in an attribute', async () => {
  // Copy read out by assistive technology is prose inline in markup just as
  // visible text is (standing rule 16); a literal aria-label must not ship.
  const hits = await findInlineProse(
    '<button aria-label="Close the menu" type="button">{icon}</button>',
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0].text, 'aria-label="Close the menu"');
  assert.equal(hits[0].line, 1);
});

test('findInlineProse flags each customer-visible text attribute', async () => {
  const alt = await findInlineProse(
    '<img alt="Team at the warehouse" src="/x" />',
  );
  assert.equal(alt.length, 1);
  const title = await findInlineProse('<abbr title="European Union">EU</abbr>');
  assert.equal(title.length, 2); // the title attribute and the "EU" text node
  const placeholder = await findInlineProse(
    '<input placeholder="Your email address" name="email" />',
  );
  assert.equal(placeholder.length, 1);
});

test('findInlineProse ignores an attribute routed through an expression', async () => {
  // The copy-layer path for an attribute is the sanctioned one and must pass.
  const hits = await findInlineProse('<div aria-label={layoutCopy.nav} />');
  assert.deepEqual(hits, []);
});

test('findInlineProse ignores non-copy attributes', async () => {
  // ids, tokens, URLs, enumerated ARIA states and meta content are not copy.
  const hits = await findInlineProse(
    '<meta name="viewport" content="width=device-width, initial-scale=1" />\n' +
      '<a class="site-name" href="/" role="button" aria-pressed="false" />',
  );
  assert.deepEqual(hits, []);
});
