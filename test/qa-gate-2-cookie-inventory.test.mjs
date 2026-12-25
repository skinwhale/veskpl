// GATE-2 run 1, finding G2-1-B1 (pass 7, docs/engineering/prompts/03-integrated-qa.md).
// What the site publishes about cookies must match what the privacy gate
// allows. `test/storage-inventory.test.mjs` reconciles browser storage only,
// so an allowlisted cookie can ship while the rendered pages still say the
// site sets none. Either fix satisfies this case: an inventory that names
// every allowed cookie, or placeholder pages that make no cookie claim.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const published = ['src/content/privacy.md', 'src/content/privacy-storage.md'];

test('no published page denies an allowlisted cookie, and every cookie inventory names each one', async () => {
  const allowlist = JSON.parse(await read('scripts/ci/privacy-allowlist.json'));
  const cookies = allowlist.cookies.map((cookie) => cookie.name);
  assert.ok(cookies.length > 0, 'the privacy gate allows the session cookie');
  for (const path of published) {
    if (!existsSync(new URL(path, root))) continue;
    const page = await read(path);
    assert.doesNotMatch(
      page,
      /sets no cookies?|no cookies are set/iu,
      `${path} says the site sets no cookies while the privacy gate allows ${cookies.join(', ')}`,
    );
    if (!/cookie and storage inventory/iu.test(page)) continue;
    for (const name of cookies) {
      assert.ok(
        page.includes(name),
        `${path} carries a cookie inventory that does not name ${name}`,
      );
    }
  }
});
