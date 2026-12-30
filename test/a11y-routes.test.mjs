import assert from 'node:assert/strict';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';

import axe from 'axe-core';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import { startBrowserServer } from '../scripts/design/full-contact-sheet.mjs';
import {
  designThemes,
  designWidths,
  openRoute,
} from '../scripts/design/layout-checks.mjs';
import { stubTurnstileScript } from '../scripts/design/turnstile-script.mjs';
import { createPool } from '../src/server/db/pool.ts';
import { createSharedLeaderboardSnapshotStore } from '../src/server/leaderboard/persisted.ts';
import { createRankingIntegrityService } from '../src/server/referral/ranking.ts';
import { entranceEnded } from './helpers/motion.mjs';
import { sourcePagePaths } from './helpers/page-inventory.mjs';
import {
  projectRoot,
  startRenderedSiteServer,
} from './helpers/rendered-site.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';
import {
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';

const wcagTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const errorStatuses = new Map([
  ['/404', 404],
  ['/500', 500],
]);
const flags = {
  'signup.enabled': true,
  'referral.enabled': true,
  'leaderboard.public': true,
  'giveaway.visible': true,
  'partners.enabled': true,
  'comparison.enabled': true,
  'payout.figures': true,
  'member.dashboard': true,
};

let fixtureRoot;
let site;
let browserServer;
let browser;
let origin;

async function seedLeaderboard(databaseUrl) {
  const database = createPool(databaseUrl);
  const timestamp = new Date('2026-12-01T12:00:00Z');
  try {
    const member = await submitMemberEmail(database, timestamp);
    await verifyFixtureMember(database, timestamp, member.token);
    await database.execute({
      text: 'UPDATE subscriber SET confirmed_referrals = 3 WHERE id = $1',
      values: [member.id],
    });
    await createSharedLeaderboardSnapshotStore(
      database,
      createRankingIntegrityService(database),
      () => timestamp,
    ).refresh();
  } finally {
    await database.close();
  }
}

before(async () => {
  await ensureAppBuild();
  fixtureRoot = await mkdtemp(join(tmpdir(), 'velskins-a11y-routes-'));
  const fixtureConfig = join(fixtureRoot, 'config');
  await mkdir(fixtureConfig);
  for (const directory of ['dist', 'src']) {
    await symlink(join(projectRoot, directory), join(fixtureRoot, directory));
  }
  for (const file of ['partner-code-blocklist.json', 'utm-convention.json']) {
    await symlink(join(projectRoot, 'config', file), join(fixtureConfig, file));
  }
  const settings = JSON.parse(
    await readFile(join(projectRoot, 'config/campaign.json'), 'utf8'),
  );
  const markets = JSON.parse(
    await readFile(
      new URL('./fixtures/comparison.json', import.meta.url),
      'utf8',
    ),
  );
  // Render the surfaces that require populated settings, only in this fixture.
  settings.launch = { month: '2099-07', at: '2099-07-15T12:00:00Z' };
  settings.comparison.defaultCompetitor = markets[0].id;
  settings.comparison.maxAgeDays = 36500;
  await writeFile(
    join(fixtureConfig, 'campaign.json'),
    JSON.stringify(settings),
  );
  await writeFile(
    join(fixtureConfig, 'comparison.json'),
    JSON.stringify(
      markets.map((market) => ({ ...market, checkedOn: markets[0].checkedOn })),
    ),
  );

  // The public board uses the broadcast schedule to choose its snapshot.
  process.env.WEEKLY_SEND_UTC ??= '2@09:00';
  site = await startRenderedSiteServer({
    label: 'E10-01 axe routes',
    host: '0.0.0.0',
    root: fixtureRoot,
    flags,
  });
  await seedLeaderboard(site.ownerDatabaseUrl);
  origin = `http://host.docker.internal:${site.port}`;
  browserServer = await startBrowserServer(
    `velskins-a11y-routes-${process.pid}`,
  );
  browser = await connectBrowser(browserServer.endpoint);
});

after(async () => {
  try {
    await browser?.close();
  } finally {
    try {
      await browserServer?.stop();
    } finally {
      try {
        await site?.dispose();
      } finally {
        if (fixtureRoot)
          await rm(fixtureRoot, { recursive: true, force: true });
      }
    }
  }
});

async function violations(page) {
  await entranceEnded(page);
  await page.addScriptTag({ content: axe.source });
  return page.evaluate(async (tags) => {
    const result = await globalThis.axe.run(globalThis.document, {
      resultTypes: ['violations'],
      runOnly: { type: 'tag', values: tags },
    });
    return result.violations.map(({ id, nodes }) => ({
      id,
      targets: nodes.map(({ target }) => target),
    }));
  }, wcagTags);
}

async function auditRoute(context, route) {
  const page = await context.newPage();
  try {
    await stubTurnstileScript(page);
    const response = await openRoute(page, route, origin);
    assert.equal(response.status(), errorStatuses.get(route) ?? 200, route);
    assert.equal(new URL(page.url()).pathname, route);
    assert.equal(await page.getByRole('main').count(), 1, route);
    if (route === '/') {
      await page
        .locator('velskins-countdown time')
        .waitFor({ state: 'attached' });
      await page.locator('#comparison [data-competitor]').waitFor();
      await page.locator('#join velskins-join-block').waitFor();
    }
    if (route === '/' || route === '/leaderboard') {
      const board = page.locator('velskins-leaderboard');
      await board.scrollIntoViewIfNeeded();
      await board.getByRole('rowheader').waitFor();
    }
    return { route, violations: await violations(page) };
  } finally {
    await page.close();
  }
}

test('each rendered route has zero WCAG 2.2 AA axe violations at every design width', async (t) => {
  const { routes } = await sourcePagePaths();
  assert.ok(routes.includes('/') && routes.includes('/leaderboard'));
  for (const width of designWidths) {
    for (const colorScheme of designThemes) {
      await t.test(
        `${width}px, ${colorScheme} system colour scheme`,
        async () => {
          const context = await browser.newContext({
            viewport: { width, height: 900 },
            colorScheme,
          });
          try {
            const findings = [];
            for (const route of routes) {
              const result = await auditRoute(context, route);
              if (result.violations.length > 0) findings.push(result);
            }
            assert.deepEqual(findings, []);
          } finally {
            await context.close();
          }
        },
      );
    }
  }
});

test('the scan detects a button with no accessible name', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(
      '<html lang="en"><head><title>Fixture</title></head><body><main><button></button></main></body></html>',
    );
    assert.deepEqual(await violations(page), [
      { id: 'button-name', targets: [['button']] },
    ]);
  } finally {
    await page.close();
  }
});
