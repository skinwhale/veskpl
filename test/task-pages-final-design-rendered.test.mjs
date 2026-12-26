// E11.5-11t: the final-design task pages (Task.dc.html and its placements on
// TaskUnsubDsr1440/390, Award1440/390 and Errors). Asserts /dsr's own POST
// and every outcome it renders, the award checks step's country field error,
// the redesign's geometry (E11.9-17) at rest at 390, 768, 1024 and 1440 in
// both themes, the entrance
// and the outcome fade with motion allowed, nothing moving under reduced
// motion, focus never mid-motion, the layout checks and axe.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';

import axe from 'axe-core';
import { testPool } from './helpers/test-pool.ts';
import { dsrCopy } from '../src/copy/dsr.ts';
import { giveawayAwardCopy } from '../src/copy/giveaway-award.ts';
import { deriveEmailToken } from '../src/server/verification/token-derivation.ts';
import {
  atRest,
  atRestContext,
  checkPageLayout,
  designThemes,
} from '../scripts/design/layout-checks.mjs';
import { entranceEnded, focusMotionIssues } from './helpers/motion.mjs';
import { publishedPort, startAppServer } from './helpers/listen-port.mjs';
import { ensureAppBuild } from '../scripts/ci/app-build.mjs';
import {
  containerOwnerArguments,
  removeOrphanedContainers,
} from './helpers/container-owner.mjs';
import { connectBrowser } from './helpers/site-theme.mjs';

const executeFile = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://velskins_owner:velskins-local-only@127.0.0.1:55432/postgres';
const appPassword =
  process.env.VELSKINS_APP_DB_PASSWORD ?? 'velskins-app-local-only';
const browserImage =
  'mcr.microsoft.com/playwright:v1.62.1-noble@sha256:dcc5531e97840b9b5e794f2814476b21571c5124a3fca2267d73041f56e7580e';
const browserContainer = 'velskins-task-final-' + process.pid;
const rulesVersion = 'VAL-GW-LAUNCH-20261009-r1';
// The redesign's widths (E11.9-17): the split from 1024px, the stack below
// it, and the card's 40px padding from 768px.
const taskWidths = [390, 768, 1024, 1440];
const offer = {
  approvedBy: 'founder',
  unavailableProductIds: ['bundle-item'],
  cashEurCents: 5000,
  availableOriginalValueEurCents: 25000,
  statedBundleValueEurCents: 30000,
  replacements: [
    {
      id: 'replacement-one',
      name: 'Replacement one',
      retailValueEurCents: 5000,
    },
    {
      id: 'replacement-two',
      name: 'Replacement two',
      retailValueEurCents: 6000,
    },
  ],
};

function token(id) {
  return deriveEmailToken(id, process.env.EMAIL_TOKEN_SECRET);
}

async function insertToken(database, subscriberId, purpose) {
  const id = randomUUID();
  const value = token(id);
  await database.query(
    "INSERT INTO verification_token (id,subscriber_id,token_hash,purpose,expires_at) VALUES ($1,$2,$3,$4,'2099-01-01T00:00:00Z')",
    [id, subscriberId, createHash('sha256').update(value).digest(), purpose],
  );
  return value;
}

async function fixture() {
  const name = 'velskins_task_final_' + randomUUID().replaceAll('-', '');
  const adminUrl = new URL(databaseUrl);
  const fixtureUrl = new URL(adminUrl);
  fixtureUrl.pathname = '/' + name;
  const appUrl = new URL(fixtureUrl);
  appUrl.username = 'velskins_app';
  appUrl.password = appPassword;
  const admin = testPool({ connectionString: adminUrl.toString() });
  await admin.query('CREATE DATABASE "' + name + '"');
  const database = testPool({ connectionString: fixtureUrl.toString() });
  const dispose = async () => {
    await database.end();
    await admin.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1',
      [name],
    );
    await admin.query('DROP DATABASE "' + name + '"');
    await admin.end();
  };
  try {
    await executeFile(
      'npx',
      ['tsx', 'src/server/db/run-migrations.ts', 'e11-5-11t-test'],
      {
        env: {
          ...process.env,
          MIGRATION_DATABASE_URL: fixtureUrl.toString(),
          VELSKINS_APP_DB_PASSWORD: appPassword,
        },
      },
    );
    const winnerId = randomUUID();
    const exporterId = randomUUID();
    const eraserId = randomUUID();
    const replacedId = randomUUID();
    await database.query(
      "INSERT INTO subscriber (id,email,email_normalised,email_domain,status,verified_at,referral_code) VALUES ($1,'task-final-winner@example.test','task-final-winner@example.test','example.test','verified','2026-10-01T00:00:00Z','TFWENNER2345'),($2,'task-final-export@example.test','task-final-export@example.test','example.test','verified','2026-10-01T00:00:00Z','TFEXPART2345'),($3,'task-final-erase@example.test','task-final-erase@example.test','example.test','verified','2026-10-01T00:00:00Z','TFERASER2345'),($4,'task-final-replaced@example.test','task-final-replaced@example.test','example.test','verified','2026-10-01T00:00:00Z','TFREPLACE234')",
      [winnerId, exporterId, eraserId, replacedId],
    );
    const unsubscribeId = randomUUID();
    const unsubscribe = token(unsubscribeId);
    await database.query(
      "INSERT INTO verification_token (id,subscriber_id,token_hash,purpose,expires_at) VALUES ($1,$2,$3,'unsubscribe','2099-01-01T00:00:00Z')",
      [
        unsubscribeId,
        winnerId,
        createHash('sha256').update(unsubscribe).digest(),
      ],
    );
    await database.query(
      "INSERT INTO email_send (id,subscriber_id,template,provider,business_key,state,unsubscribe_token_id) VALUES ($1,$2,'status_link','resend',$3,'sent',$4)",
      [randomUUID(), winnerId, randomUUID(), unsubscribeId],
    );
    const winnerStatus = await insertToken(database, winnerId, 'status');
    const replacedStatus = await insertToken(database, replacedId, 'status');
    const exportToken = await insertToken(database, exporterId, 'dsr_export');
    const deleteToken = await insertToken(database, eraserId, 'dsr_delete');

    await database.query(
      "INSERT INTO campaign_flag (key,enabled,updated_by) VALUES ('giveaway.open',true,'task-final-test') ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled",
    );
    const drawId = randomUUID();
    const entryId = randomUUID();
    const replacedEntry = randomUUID();
    await database.query(
      "INSERT INTO giveaway_draw (id,executed_by) VALUES ($1,'task-final-test')",
      [drawId],
    );
    for (const [entry, subscriber] of [
      [entryId, winnerId],
      [replacedEntry, replacedId],
    ]) {
      await database.query(
        "INSERT INTO giveaway_entry (id,subscriber_id,method,entries,rules_version,rules_sha256) VALUES ($1,$2,'base',1,$3,decode($4,'hex'))",
        [entry, subscriber, rulesVersion, 'ab'.repeat(32)],
      );
      await database.query(
        "INSERT INTO giveaway_draw_snapshot_row (draw_id,entry_id,subscriber_id,method,rules_version,rules_sha256) VALUES ($1,$2,$3,'base',$4,decode($5,'hex'))",
        [drawId, entry, subscriber, rulesVersion, 'ab'.repeat(32)],
      );
    }
    await database.query(
      'INSERT INTO giveaway_draw_selection (draw_id,position,subscriber_id,entry_id,is_winner) VALUES ($1,1,$2,$3,true),($1,2,$4,$5,false)',
      [drawId, winnerId, entryId, replacedId, replacedEntry],
    );
    await database.query(
      "UPDATE giveaway_draw SET snapshot_committed_at='2026-10-01T00:00:00Z', entry_snapshot_hash=decode($2,'hex'), snapshot_count=2, prize_count=1, rules_version=$3, rules_sha256=decode($4,'hex'), drand_chain_hash=decode($5,'hex'), drand_chain_info='{}'::jsonb, target_round=1, target_round_at='2026-10-01T00:06:00Z' WHERE id=$1",
      [drawId, 'cd'.repeat(32), rulesVersion, 'ab'.repeat(32), 'ef'.repeat(32)],
    );
    await database.query(
      "UPDATE giveaway_draw SET state='published', seed=$2, seed_generated_at='2026-10-01T00:01:00Z', beacon_round=1, beacon_randomness=decode($3,'hex'), beacon_signature=decode($4,'hex'), beacon_relay_used='test', beacon_verified_relays='[\"one\",\"two\"]'::jsonb, winners=$5::jsonb, reproduced_at='2026-10-01T00:02:00Z', published_at='2026-10-01T00:02:00Z' WHERE id=$1",
      [
        drawId,
        'ab'.repeat(32),
        '12'.repeat(32),
        '34'.repeat(48),
        JSON.stringify([winnerId]),
      ],
    );
    const awardId = randomUUID();
    await database.query(
      "INSERT INTO giveaway_award (id,draw_id,prize_slot,entry_snapshot_hash,selection_position,entry_id,subscriber_id,notified_at,response_deadline_at) VALUES ($1,$2,1,decode($3,'hex'),1,$4,$5,'2026-10-01T00:03:00Z','2099-01-01T00:00:00Z')",
      [awardId, drawId, 'cd'.repeat(32), entryId, winnerId],
    );
    // The earlier provisional winner the award passed over.
    await database.query(
      "INSERT INTO giveaway_award_candidate (draw_id,selection_position,award_id,subscriber_id,outcome,reason,checked_at) VALUES ($1,2,$2,$3,'replaced','deadline','2026-10-02T00:00:00Z')",
      [drawId, awardId, replacedId],
    );
    return {
      appUrl: appUrl.toString(),
      awardId,
      database,
      deleteToken,
      dispose,
      exporterId,
      exportToken,
      replacedStatus,
      unsubscribe,
      winnerStatus,
    };
  } catch (error) {
    await dispose();
    throw error;
  }
}

// Turnstile's siteverify, stubbed inside the app process: one token is
// rejected, one finds the provider down, every other one passes.
const siteverifyStub = `data:text/javascript,${encodeURIComponent(`
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.includes('challenges.cloudflare.com/turnstile/v0/siteverify')) {
      const body = String(init?.body ?? '');
      if (body.includes('turnstile-reject'))
        return Response.json({ success: false, 'error-codes': ['invalid-input-response'] });
      if (body.includes('turnstile-down'))
        return new globalThis.Response('down', { status: 503 });
      return Response.json({ success: true });
    }
    return realFetch(input, init);
  };
`)}`;

function appEnvironment(databaseUrlForApp, alertPort) {
  return () => ({
    P1_ALERT_WEBHOOK_URL: `http://127.0.0.1:${alertPort}/alert`,
    P1_ALERT_WEBHOOK_TOKEN: 'task-final-alert-token',
    ADMIN_CREDENTIAL: 'task-final-admin-credential-32-chars',
    ADMIN_TOTP_SECRET: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
    DATABASE_URL: databaseUrlForApp,
    HOST: '0.0.0.0',
    IP_PREFIX_PEPPER: 'task-final-prefix-pepper',
    REFERRAL_SIGNING_SECRET: 'task-final-referral-secret',
    RESEND_API_KEY: 'task-final-resend-key',
    RESEND_DKIM_EXPECTED_VALUE: 'p=test-public-key',
    RESEND_KEY_MODE: 'test',
    RESEND_RSEND_CNAME_EXPECTED_TARGET: 'rsend-euw1.forge.rmta.net',
    RESEND_SEND_CNAME_EXPECTED_TARGET: 'send.forge.rmta.net',
    TURNSTILE_SECRET_KEY: 'task-final-turnstile-secret',
  });
}

async function startBrowser() {
  await removeOrphanedContainers();
  const server = spawn(
    'docker',
    [
      'run',
      ...containerOwnerArguments(),
      '--rm',
      '--name',
      browserContainer,
      '--add-host',
      'host.docker.internal:host-gateway',
      '--publish',
      '127.0.0.1::3000',
      '--volume',
      root + ':/work:ro',
      '--workdir',
      '/work',
      browserImage,
      '/work/node_modules/.bin/playwright',
      'run-server',
      '--host',
      '0.0.0.0',
      '--port',
      '3000',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  server.stdout.on('data', (chunk) => {
    output += chunk;
  });
  server.stderr.on('data', (chunk) => {
    output += chunk;
  });
  try {
    for (
      let attempt = 0;
      attempt < 240 && !output.includes('Listening on');
      attempt += 1
    ) {
      if (server.exitCode !== null) throw new Error(output);
      await new Promise((resolve) => globalThis.setTimeout(resolve, 250));
    }
    assert.match(output, /Listening on/u);
    const browserEndpoint =
      'ws://127.0.0.1:' + (await publishedPort(browserContainer, 3000)) + '/';
    return {
      server,
      browser: await connectBrowser(browserEndpoint, {
        exposeNetwork: '<loopback>',
      }),
    };
  } catch (error) {
    await executeFile('docker', ['rm', '--force', browserContainer]).catch(
      () => {},
    );
    if (server.exitCode === null) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
    throw error;
  }
}

async function axeViolations(page) {
  await page.addScriptTag({ content: axe.source });
  return page.evaluate(async () =>
    (
      await globalThis.axe.run(globalThis.document, {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
        },
      })
    ).violations.map((violation) => violation.id),
  );
}

// The task card (the `data-task-state` article).
function card(html, state) {
  const start = html.indexOf(`data-task-state="${state}"`);
  assert.notEqual(start, -1, `task card ${state} renders`);
  const open = html.lastIndexOf('<article', start);
  return html.slice(open, html.indexOf('</article>', start));
}

// The state tile: its tone class and the icon drawn in it.
function assertTile(body, state, tone, icon) {
  const tile = body.match(
    /<span class="task-card__tile ([^"]*)"[^>]*>\s*<svg class="([^"]*)"/u,
  );
  assert.ok(tile, `${state} draws its tile`);
  assert.deepEqual(
    [tile[1].split(/\s+/u), tile[2].split(/\s+/u).includes(`icon--${icon}`)],
    [[`task-card__tile--${tone}`], true],
    `${state} tile is ${tone} with the ${icon} icon`,
  );
}

// Boxes of the card's parts and its picture, relative to the viewport, plus
// the theme colours the tile and notices resolve to.
function measureCard() {
  const { document, getComputedStyle } = globalThis;
  globalThis.scrollTo({ top: 0, behavior: 'instant' });
  const box = (element) => {
    if (element === null) return null;
    const style = getComputedStyle(element);
    if (style.display === 'none' || element.getClientRects().length === 0)
      return null;
    const rect = element.getBoundingClientRect();
    return {
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
      bottom: rect.bottom,
      right: rect.right,
    };
  };
  const probe = (property, value) => {
    const element = document.createElement('div');
    element.style[property] = value;
    document.body.append(element);
    const resolved = getComputedStyle(element)[property];
    element.remove();
    return resolved;
  };
  const colour = (value) => probe('backgroundColor', value);
  const article = document.querySelector('[data-task-state]');
  const style = getComputedStyle(article);
  // The nearest drawn box before an element: its previous drawn sibling, or
  // its parent's, inside the card.
  const visibleBefore = (element) => {
    for (let node = element; node !== article; node = node.parentElement) {
      let sibling = node.previousElementSibling;
      while (sibling !== null && box(sibling) === null)
        sibling = sibling.previousElementSibling;
      if (sibling !== null) return box(sibling);
    }
    return null;
  };
  const actions = article.querySelector('.task-card__actions');
  const leadNotice = article.querySelector(':scope > .task-card__notice');
  const link = article.querySelector('.task-card__link');
  const tile = article.querySelector('.task-card__tile');
  const heading = article.querySelector('h1');
  const picture = document.querySelector('.task-picture');
  const pictureTile = picture?.querySelector('.task-picture__tile') ?? null;
  return {
    viewport: document.documentElement.clientWidth,
    header: box(document.querySelector('.site-header')),
    shell: box(document.querySelector('.site-header [data-design-container]')),
    footer: box(document.querySelector('body > footer')),
    container: box(article.closest('[data-design-container]')),
    card: box(article),
    padding: [style.paddingTop, style.paddingLeft],
    tile: box(tile),
    tileColour: getComputedStyle(tile).backgroundColor,
    tileTones: {
      accent: colour('var(--bone-50-alpha-16)'),
      neutral: colour('var(--bone-50-alpha-06)'),
      success: colour('var(--teal-400-alpha-28)'),
      error: colour('var(--rose-400-alpha-24)'),
    },
    heading: box(heading),
    headingType: [
      getComputedStyle(heading).fontSize,
      getComputedStyle(heading).fontWeight,
      getComputedStyle(heading).paddingTop,
      getComputedStyle(heading).textAlign,
    ],
    display: probe('fontSize', 'var(--text-display-2)'),
    head: box(article.querySelector('.task-card__head')),
    line: box(article.querySelector('.task-card__line')),
    notice: box(leadNotice),
    noticeShadow:
      leadNotice === null ? null : getComputedStyle(leadNotice).boxShadow,
    noticeBackground:
      leadNotice === null ? null : getComputedStyle(leadNotice).backgroundColor,
    surface: colour('var(--ink-800)'),
    wash: colour('var(--bone-50-alpha-06)'),
    form: box(article.querySelector('.task-card__form')),
    actions: box(actions),
    beforeActions: actions === null ? null : visibleBefore(actions),
    buttons: [...article.querySelectorAll('.task-card__actions .button')].map(
      box,
    ),
    link: box(link),
    beforeLink: link === null ? null : visibleBefore(link),
    picture: box(picture),
    pictureHidden: picture?.getAttribute('aria-hidden') ?? null,
    pictureGround:
      picture === null ? null : getComputedStyle(picture).backgroundImage,
    panelGround: probe('backgroundImage', 'var(--panel-ground)'),
    pictureTile: box(pictureTile),
    pictureTileColour:
      pictureTile === null
        ? null
        : getComputedStyle(pictureTile).backgroundColor,
    pictureTileShadow:
      pictureTile === null ? null : getComputedStyle(pictureTile).boxShadow,
  };
}

function near(actual, expected, message) {
  assert.ok(
    Math.abs(actual - expected) <= 1,
    `${message}: ${actual} is not ${expected} (±1px)`,
  );
}

// The redesign's geometry (E11.9-17, design rules 2 to 4, as /verify's task
// card, E11.9-12), at rest. The shell's 1280px container with 24px gutters;
// from 1024px the 12-column split, the card in columns 1–6 and its picture
// from column 7, top-aligned and as tall as the card; below 1024px the card
// then the 160px picture, full width, 16px apart (24px from 768px). Inside
// the card: the 48px tile above the Display 2 heading, then the line,
// notice, form, actions and link at their spacing.
function assertTaskGeometry(m, width, label) {
  const wide = width >= 1024;
  const pad = width >= 768 ? 40 : 24;
  const gutter = 24;
  const containerWidth = Math.min(m.viewport - 2 * gutter, 1280);
  const left = (m.viewport - containerWidth) / 2;
  near(m.container.left, left, `${label} container left`);
  near(m.container.width, containerWidth, `${label} container width`);
  near(m.container.left, m.shell.left, `${label} container on the shell left`);
  near(
    m.container.right,
    m.shell.right,
    `${label} container on the shell right`,
  );
  near(m.card.left, left, `${label} card on the left line`);
  near(
    m.card.top - m.header.bottom,
    wide ? 64 : width >= 768 ? 48 : 32,
    `${label} card below the header`,
  );
  assert.ok(m.picture !== null, `${label} draws its picture`);
  assert.equal(m.pictureHidden, 'true', `${label} picture is decorative`);
  if (wide) {
    const column = (containerWidth - 11 * gutter) / 12;
    const half = column * 6 + 5 * gutter;
    near(m.card.width, half, `${label} card spans cols 1–6`);
    near(m.picture.left, left + half + gutter, `${label} picture on col 7`);
    near(m.picture.width, half, `${label} picture spans cols 7–12`);
    near(m.picture.top, m.card.top, `${label} picture top-aligned`);
    near(m.picture.height, m.card.height, `${label} picture as tall as card`);
  } else {
    near(m.card.width, containerWidth, `${label} card is full width`);
    near(m.picture.left, left, `${label} picture on the left line`);
    near(m.picture.width, containerWidth, `${label} picture is full width`);
    near(
      m.picture.top - m.card.bottom,
      width >= 768 ? 24 : 16,
      `${label} picture below the card`,
    );
    near(m.picture.height, 160, `${label} picture height`);
  }
  const last = wide ? m.card : m.picture;
  near(m.footer.top - last.bottom, wide ? 80 : 64, `${label} footer gap`);
  assert.equal(m.pictureGround, m.panelGround, `${label} panel ground`);
  assert.equal(m.pictureTileColour, m.surface, `${label} picture tile`);
  assert.notEqual(m.pictureTileShadow, 'none', `${label} picture shadow`);
  near(
    m.pictureTile.left + m.pictureTile.width / 2,
    m.picture.left + m.picture.width / 2,
    `${label} picture tile centred across`,
  );
  near(
    m.pictureTile.top + m.pictureTile.height / 2,
    m.picture.top + m.picture.height / 2,
    `${label} picture tile centred down`,
  );
  assert.deepEqual(m.padding, [pad + 'px', pad + 'px'], `${label} padding`);
  near(m.tile.left - m.card.left, pad, `${label} tile x`);
  near(m.tile.top - m.card.top, pad, `${label} tile y`);
  near(m.tile.width, 48, `${label} tile width`);
  near(m.tile.height, 48, `${label} tile height`);
  near(m.heading.left, m.tile.left, `${label} H1 on the tile's left line`);
  near(m.heading.top - m.tile.bottom, 24, `${label} H1 24px below the tile`);
  assert.deepEqual(
    [m.headingType[0], m.headingType[1], m.headingType[2]],
    [m.display, '600', '0px'],
    `${label} H1 is Display 2 semibold`,
  );
  assert.ok(
    ['start', 'left'].includes(m.headingType[3]),
    `${label} H1 is left-aligned`,
  );
  let previous = m.head;
  if (m.line !== null) {
    near(m.line.top - m.head.bottom, 16, `${label} line 16px below the head`);
    previous = m.line;
  }
  if (m.notice !== null) {
    near(m.notice.top - previous.bottom, 24, `${label} notice 24px below`);
    previous = m.notice;
  }
  if (m.form !== null) {
    near(m.form.top - previous.bottom, 24, `${label} form 24px below`);
  }
  if (m.actions !== null) {
    near(
      m.actions.top - m.beforeActions.bottom,
      32,
      `${label} actions 32px below`,
    );
    const inner = m.card.width - 2 * pad;
    if (width < 768) {
      // Stacked, each the full width of the card, 12px apart.
      m.buttons.forEach((button, index) => {
        near(button.width, inner, `${label} button ${index} full width`);
        if (index > 0)
          near(
            button.top - m.buttons[index - 1].bottom,
            12,
            `${label} stacked 12px apart`,
          );
      });
    } else if (m.buttons.length > 1 && m.buttons[1].top === m.buttons[0].top) {
      near(
        m.buttons[1].left - m.buttons[0].right,
        12,
        `${label} buttons 12px apart`,
      );
    }
    for (const button of m.buttons)
      assert.ok(button.height >= 48 - 1, `${label} button is 48px tall`);
  }
  if (m.link !== null) {
    near(m.link.top - m.beforeLink.bottom, 16, `${label} link 16px below`);
    assert.ok(m.link.height >= 44 - 1, `${label} link is a 44px target`);
  }
}

// The outcome's fade, proven on a fresh copy of the outcome that replaces it
// once the page is loaded: the copy has no style yet, so its first style
// applies the @starting-style rule. Returns the opacity transitions that
// start in the card from then on, each marked by whether it ran on the
// outcome. With the fade removed, none starts and this returns [].
function outcomeFadeOnFirstStyle(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const outcome = globalThis.document.querySelector(
          '[data-task-outcome]',
        );
        const before = globalThis.__taskTransitions.length;
        const fresh = outcome.cloneNode(true);
        let settled = false;
        const settle = (event) => {
          if (settled) return;
          if (event !== undefined && event.target !== fresh) return;
          settled = true;
          resolve(
            globalThis.__taskTransitions
              .slice(before)
              .filter((transition) => transition.property === 'opacity'),
          );
        };
        fresh.addEventListener('transitionend', settle);
        fresh.addEventListener('transitioncancel', settle);
        // Without a fade, nothing ends: settle after ten seconds.
        globalThis.setTimeout(settle, 10_000);
        outcome.replaceWith(fresh);
      }),
  );
}

test('the task pages, 404 and 500 follow the final design: /dsr outcomes, the award field error, geometry at rest, motion and axe', async () => {
  await ensureAppBuild();
  const data = await fixture();
  const workspace = await mkdtemp(join(tmpdir(), 'velskins-task-award-'));
  const alerts = createServer((request, response) => {
    request.resume();
    request.on('end', () => response.writeHead(200).end());
  });
  alerts.listen(0, '127.0.0.1');
  await once(alerts, 'listening');
  let app;
  let remote;
  try {
    await cp(
      join(root, 'config/campaign.json'),
      join(workspace, 'config/campaign.json'),
    );
    await cp(
      join(root, 'config/comparison.json'),
      join(workspace, 'config/comparison.json'),
    );
    await mkdir(join(workspace, 'src'), { recursive: true });
    await cp(join(root, 'src/content'), join(workspace, 'src/content'), {
      recursive: true,
    });
    await writeFile(
      join(workspace, 'src/content/giveaway-award-catalog.json'),
      JSON.stringify({
        rulesVersion,
        approvedBy: 'fixture-operator',
        bundleProductIds: ['fixture-bundle'],
        products: [
          {
            id: 'fixture-bundle',
            name: 'Fixture bundle',
            retailValueEurCents: 30000,
            availableGlobally: true,
            unavailableCountries: [],
            replacementEligible: false,
          },
        ],
      }),
    );
    app = await startAppServer({
      label: 'Final task pages',
      cwd: workspace,
      entry: join(root, 'dist/server/entry.mjs'),
      readyPath: '/privacy',
      nodeArguments: ['--import', siteverifyStub],
      env: appEnvironment(data.appUrl, alerts.address().port),
    });
    const local = 'http://127.0.0.1:' + app.port;
    const post = (path, fields) =>
      globalThis.fetch(local + path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: local,
        },
        body: new globalThis.URLSearchParams(fields),
      });
    const get = (path) => globalThis.fetch(local + path);
    const states = [];
    const capture = async (state, path, response, status, method) => {
      assert.equal(response.status, status, `${state} status`);
      assert.equal(response.headers.get('set-cookie'), null, state);
      const html = await response.text();
      states.push({ state, path, status, html, method });
      return html;
    };

    // /dsr handles its own POST (founder decision 2026-11-12). The request
    // acknowledgement is identical for a known and an unknown address, and
    // the typed address is never rendered back.
    const exportPath = '/dsr?operation=export';
    const deletePath = '/dsr?operation=delete';
    const known = 'task-final-export@example.test';
    const unknown = 'nobody-here@example.test';
    const knownHtml = await capture(
      'export-accepted',
      exportPath + '&state=accepted',
      await post(exportPath, { email: known, turnstile_token: 'ok' }),
      200,
      'POST',
    );
    const unknownHtml = await (
      await post(exportPath, { email: unknown, turnstile_token: 'ok' })
    ).text();
    assert.equal(
      card(knownHtml, 'export-accepted'),
      card(unknownHtml, 'export-accepted'),
    );
    let body = card(knownHtml, 'export-accepted');
    assert.match(body, /data-tone="success"/u);
    assert.ok(body.includes(dsrCopy.accepted));
    assert.doesNotMatch(body, /<form\b/u);
    assert.doesNotMatch(knownHtml, /turnstile/u);
    assert.match(body, /href="\/privacy"/u);
    assert.ok(!knownHtml.includes(known) && !unknownHtml.includes(unknown));
    // The same logic ran: the known address got its emailed link queued.
    assert.equal(
      (
        await data.database.query(
          "SELECT count(*)::int AS n FROM email_send WHERE subscriber_id=$1 AND template='dsr_export'",
          [data.exporterId],
        )
      ).rows[0].n,
      1,
    );
    // The API route still answers with its unchanged JSON.
    const api = await post('/api/dsr/export', {
      email: unknown,
      turnstile_token: 'ok',
    });
    assert.equal(api.status, 200);
    assert.equal(
      await api.text(),
      JSON.stringify({ message: dsrCopy.accepted }),
    );

    for (const [state, fields, status, tone, message] of [
      ['check-failed', { email: known }, 400, 'error', dsrCopy.challengeFailed],
      [
        'check-failed',
        { email: known, turnstile_token: 'turnstile-reject' },
        400,
        'error',
        dsrCopy.challengeFailed,
      ],
      [
        'unavailable',
        { email: known, turnstile_token: 'turnstile-down' },
        503,
        'error',
        dsrCopy.unavailable,
      ],
    ]) {
      const html = await capture(
        'export-' + state,
        exportPath + '&state=' + state,
        await post(exportPath, fields),
        status,
        'POST',
      );
      body = card(html, 'export-' + state);
      assert.match(body, new RegExp(`data-tone="${tone}"`, 'u'));
      assert.ok(body.includes(message), state);
      // The request form comes back, empty: no address is echoed.
      assert.match(body, /action="\/dsr\?operation=export"/u);
      assert.match(body, /<input[^>]*name="email"/u);
      assert.doesNotMatch(body, /<input[^>]*name="email"[^>]*value=/u);
      assert.ok(!html.includes(known), `${state} echoes no address`);
      assert.match(body, /class="cf-turnstile"/u);
    }

    // The signed-link confirmations.
    let html = await capture(
      'export-invalid',
      exportPath + '&state=invalid',
      await post(exportPath, { token: 'not-a-real-link' }),
      400,
      'POST',
    );
    body = card(html, 'export-invalid');
    assert.match(body, /data-tone="info"/u);
    assert.ok(body.includes(dsrCopy.invalid));
    assert.match(body, /<input[^>]*name="email"/u);
    assert.doesNotMatch(body, /name="token"/u);

    remote = await startBrowser();
    const origin = 'http://host.docker.internal:' + app.port;
    const native = await remote.browser.newPage({ javaScriptEnabled: false });
    await native.route('**/*', (route) =>
      new URL(route.request().url()).origin === local
        ? route.continue()
        : route.abort(),
    );
    async function nativeSubmit(path, fill) {
      const opened = await native.goto(local + path, {
        waitUntil: 'domcontentloaded',
      });
      assert.equal(opened.headers()['referrer-policy'], 'no-referrer');
      if (fill !== undefined) await fill();
      const received = native.waitForResponse(
        (response) => response.request().method() === 'POST',
      );
      await native
        .locator('main form')
        .evaluate((form) => form.requestSubmit());
      const response = await received;
      const headers = await response.request().allHeaders();
      assert.equal(headers.origin, 'null');
      assert.equal(headers.referer, undefined);
      return response;
    }

    const downloadedFile = native.waitForEvent('download');
    // A failing native POST throws before the browser emits a download.
    void downloadedFile.catch(() => undefined);
    const download = await nativeSubmit(
      exportPath + '&t=' + encodeURIComponent(data.exportToken),
    );
    assert.equal(download.status(), 200);
    assert.equal(download.headers()['content-type'], 'application/x-ndjson');
    assert.equal(
      download.headers()['content-disposition'],
      'attachment; filename="velskins-data.ndjson"',
    );
    assert.equal(download.headers()['cache-control'], 'private, no-store');
    const dataFile = await downloadedFile;
    const stream = await dataFile.createReadStream();
    let content = '';
    for await (const chunk of stream) content += chunk.toString('utf8');
    const lines = content.trim().split('\n');
    assert.ok(lines.length > 0);
    for (const line of lines) JSON.parse(line);
    assert.ok(lines.some((line) => line.includes(data.exporterId)));

    html = await capture(
      'export-used',
      exportPath + '&state=used',
      await post(exportPath, { token: data.exportToken }),
      200,
      'POST',
    );
    body = card(html, 'export-used');
    assert.match(body, /data-tone="info"/u);
    assert.ok(body.includes(dsrCopy.exportUsed));
    assert.match(body, /<input[^>]*name="email"/u);

    const erased = await nativeSubmit(
      deletePath + '&t=' + encodeURIComponent(data.deleteToken),
    );
    html = await capture(
      'delete-pending',
      deletePath + '&state=pending',
      new globalThis.Response(await erased.body(), {
        status: erased.status(),
        headers: erased.headers(),
      }),
      200,
      'POST',
    );
    body = card(html, 'delete-pending');
    assert.match(body, /data-tone="success"/u);
    assert.ok(body.includes(dsrCopy.pending));
    assert.doesNotMatch(body, /<form\b/u);
    assert.doesNotMatch(body, /task-card__line/u);

    let limited;
    for (let attempt = 0; attempt < 8 && limited === undefined; attempt += 1) {
      const response = await post(deletePath, {
        token: 'not-a-link-' + attempt,
      });
      if (response.status === 429) limited = response;
      else await response.arrayBuffer();
    }
    assert.ok(limited, 'the confirmation IP limit is reached');
    html = await capture(
      'delete-rate-limited',
      deletePath + '&state=rate-limited',
      limited,
      429,
      'POST',
    );
    body = card(html, 'delete-rate-limited');
    assert.match(body, /data-tone="wait"/u);
    assert.ok(body.includes(dsrCopy.rateLimited));
    assert.match(body, /action="\/dsr\?operation=delete"/u);

    // GET states, for the geometry and motion below.
    await capture(
      'export-request',
      exportPath,
      await get(exportPath),
      200,
      'GET',
    );
    await capture(
      'delete-confirm',
      deletePath + '&t=emailed-link',
      await get(deletePath + '&t=emailed-link'),
      200,
      'GET',
    );
    html = await capture(
      'export-confirm',
      exportPath + '&t=emailed-link',
      await get(exportPath + '&t=emailed-link'),
      200,
      'GET',
    );
    assert.match(card(html, 'export-confirm'), /name="token"/u);
    // /unsubscribe, every state, each with its own tile tone and icon.
    const unsubscribePath =
      '/unsubscribe?t=' + encodeURIComponent(data.unsubscribe);
    html = await capture(
      'confirm',
      unsubscribePath,
      await get(unsubscribePath),
      200,
      'GET',
    );
    assertTile(card(html, 'confirm'), 'confirm', 'accent', 'mail');
    html = await capture(
      'invalid',
      '/unsubscribe',
      await get('/unsubscribe'),
      200,
      'GET',
    );
    assertTile(card(html, 'invalid'), 'invalid', 'neutral', 'link');
    html = await capture(
      'invalid',
      '/unsubscribe?state=invalid-post',
      await post('/unsubscribe', { t: 'not-a-token', intent: 'message' }),
      400,
      'POST',
    );
    assertTile(card(html, 'invalid'), 'invalid (POST)', 'neutral', 'link');
    // The suppression write fails, so the unsubscribe is unavailable.
    await data.database.query(
      "CREATE FUNCTION reject_suppression() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END; $$",
    );
    await data.database.query(
      'CREATE TRIGGER reject_suppression BEFORE INSERT ON suppression FOR EACH ROW EXECUTE FUNCTION reject_suppression()',
    );
    html = await capture(
      'unavailable',
      '/unsubscribe?state=unavailable',
      await post('/unsubscribe', { t: data.unsubscribe, intent: 'message' }),
      503,
      'POST',
    );
    assertTile(
      card(html, 'unavailable'),
      'unavailable',
      'error',
      'alert-circle',
    );
    await data.database.query('DROP TRIGGER reject_suppression ON suppression');
    html = await capture(
      'complete',
      '/unsubscribe?state=complete',
      await post('/unsubscribe', { t: data.unsubscribe, intent: 'message' }),
      200,
      'POST',
    );
    assertTile(card(html, 'complete'), 'complete', 'success', 'check-circle');
    // The outcome line is what fades after a POST; the H1 and tile do not.
    assert.match(
      card(html, 'complete'),
      /class="task-card__line"[^>]*data-task-outcome/u,
    );
    let unsubscribeLimited;
    for (
      let attempt = 0;
      attempt < 12 && unsubscribeLimited === undefined;
      attempt += 1
    ) {
      const response = await post('/unsubscribe', {
        t: 'not-a-token-' + attempt,
        intent: 'message',
      });
      if (response.status === 429) unsubscribeLimited = response;
      else await response.arrayBuffer();
    }
    assert.ok(unsubscribeLimited, 'the unsubscribe IP limit is reached');
    html = await capture(
      'rate-limited',
      '/unsubscribe?state=rate-limited',
      unsubscribeLimited,
      429,
      'POST',
    );
    assertTile(card(html, 'rate-limited'), 'rate-limited', 'neutral', 'clock');

    // The award checks step: invalid_input is the country field's error, with
    // the bearer's answers kept (founder decision 2026-11-12).
    const awardPath =
      '/giveaway/award?award=' +
      data.awardId +
      '&t=' +
      encodeURIComponent(data.winnerStatus);
    await capture('checks', awardPath, await get(awardPath), 200, 'GET');
    html = await capture(
      'checks',
      awardPath + '&state=country-error',
      await post(awardPath, {
        step: 'checks',
        country: '1X',
        age_confirmed: 'yes',
        skill_answer: '50',
        publicity_permission: 'yes',
        turnstile_token: 'ok',
      }),
      200,
      'POST',
    );
    body = card(html, 'checks');
    assert.doesNotMatch(body, /data-tone="error"/u);
    const country = body.match(/<input[^>]*id="award-country"[^>]*>/u)[0];
    assert.match(country, /aria-invalid="true"/u);
    assert.match(country, /aria-describedby="award-country-error"/u);
    assert.match(country, /value="1X"/u);
    assert.match(country, /pattern="\[A-Za-z\]\{2\}"/u);
    assert.doesNotMatch(body, /<select\b/u);
    const error = body.match(/id="award-country-error"[^>]*>([^<]*)</u);
    assert.equal(error?.[1], giveawayAwardCopy.invalidInput);
    // The error sits under the country input, and nothing under the skill
    // field: it comes before the age confirmation in the markup.
    assert.ok(
      body.indexOf('award-country-error') <
        body.indexOf('name="age_confirmed"'),
    );
    assert.equal([...body.matchAll(/class="field__error"/gu)].length, 1);
    assert.match(body, /name="age_confirmed"[^>]*checked/u);
    assert.match(body, /name="publicity_permission"[^>]*checked/u);
    assert.match(body, /<input[^>]*name="skill_answer"[^>]*value="50"/u);
    // A first GET never shows an error or keeps an answer.
    const fresh = card(await (await get(awardPath)).text(), 'checks');
    assert.doesNotMatch(fresh, /aria-invalid|class="field__error"|checked/u);

    const award = (columns) =>
      data.database.query(`UPDATE giveaway_award SET ${columns} WHERE id=$1`, [
        data.awardId,
      ]);
    // The award's closed states: no link, no reserve left, passed over.
    await capture(
      'unavailable',
      '/giveaway/award',
      await get('/giveaway/award'),
      200,
      'GET',
    );
    const nativeAward = await nativeSubmit(awardPath, async () => {
      await native.locator('main form').evaluate((form) => {
        const challenge = globalThis.document.createElement('input');
        challenge.type = 'hidden';
        challenge.name = 'turnstile_token';
        challenge.value = 'turnstile-ok';
        form.append(challenge);
        form.elements.namedItem('country').value = 'SE';
        form.elements.namedItem('age_confirmed').checked = true;
      });
    });
    assert.equal(nativeAward.status(), 200);
    assert.equal(
      (
        await data.database.query(
          'SELECT state FROM giveaway_award WHERE id=$1',
          [data.awardId],
        )
      ).rows[0].state,
      'confirmed',
    );
    await award("state='exhausted'");
    await capture(
      'exhausted',
      awardPath + '&state=exhausted',
      await get(awardPath),
      200,
      'GET',
    );
    const replacedPath =
      '/giveaway/award?award=' +
      data.awardId +
      '&t=' +
      encodeURIComponent(data.replacedStatus);
    await capture(
      'replaced',
      replacedPath,
      await get(replacedPath),
      200,
      'GET',
    );
    await award(
      "state='confirmed', country_of_residence='DE', age_confirmed=true, sanctions_passed=true",
    );
    await data.database.query(
      "UPDATE giveaway_award SET substitution_state='offered', substitution_offered_at='2026-10-03T00:00:00Z', substitution_deadline_at='2099-01-01T00:00:00Z', substitution_offer=$2::jsonb WHERE id=$1",
      [data.awardId, JSON.stringify(offer)],
    );
    await capture('substitution', awardPath, await get(awardPath), 200, 'GET');
    // The substitution step's invalid_input stays a card notice.
    html = await capture(
      'substitution',
      awardPath + '&state=substitution-invalid',
      await post(awardPath, {
        step: 'substitution',
        choice: 'replacement',
        turnstile_token: 'ok',
      }),
      200,
      'POST',
    );
    body = card(html, 'substitution');
    assert.match(
      body,
      /class="task-card__notice"[^>]*data-tone="error"[\s\S]*role="status"[^>]*>Please check your response and try again\./u,
    );
    assert.doesNotMatch(body, /field__error|aria-invalid/u);
    await award(
      'substitution_state=\'cash\', substitution=\'{"choice":"cash"}\'::jsonb',
    );
    await capture(
      'confirmed',
      awardPath + '&state=confirmed',
      await get(awardPath),
      200,
      'GET',
    );

    // 404 and 500, as served.
    await capture(
      'not-found',
      '/not-a-page',
      await get('/not-a-page'),
      404,
      'GET',
    );
    states.push({
      state: 'server-error',
      path: '/500',
      status: 500,
      html: await readFile(root + 'dist/client/500.html', 'utf8'),
      method: 'GET',
    });

    await native.close();
    const open = async (context, entry) => {
      const page = await context.newPage();
      // Every transition that starts on the page, from its first style.
      await page.addInitScript(() => {
        globalThis.__taskTransitions = [];
        globalThis.document.addEventListener(
          'transitionrun',
          (event) =>
            globalThis.__taskTransitions.push({
              property: event.propertyName,
              outcome: event.target.hasAttribute('data-task-outcome'),
            }),
          true,
        );
      });
      const target = new URL(entry.path, origin).href;
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        // Turnstile stays out of the page, so its slot is deterministic.
        if (url.origin !== new URL(origin).origin) return route.abort();
        if (url.href === target)
          return route.fulfill({
            status: entry.status,
            contentType: 'text/html; charset=utf-8',
            body: entry.html,
          });
        const response = await globalThis.fetch(
          local + url.pathname + url.search,
        );
        return route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: globalThis.Buffer.from(await response.arrayBuffer()),
        });
      });
      await page.goto(target);
      assert.equal(
        await page.locator('[data-task-state]').getAttribute('data-task-state'),
        entry.state,
      );
      return page;
    };

    // Geometry, layout checks and axe, at rest, at the redesign's widths.
    for (const entry of states) {
      for (const width of taskWidths) {
        for (const theme of designThemes) {
          const label = `${entry.path} (${entry.state}) ${width}px ${theme}`;
          const context = await remote.browser.newContext({
            ...atRestContext,
            viewport: { width, height: 900 },
            colorScheme: theme,
          });
          try {
            const page = await open(context, entry);
            assert.deepEqual(await checkPageLayout(page), [], label);
            const m = await page.evaluate(measureCard);
            assertTaskGeometry(m, width, label);
            const tone = await page.evaluate(
              () =>
                [
                  ...globalThis.document.querySelector('.task-card__tile')
                    .classList,
                ]
                  .find((name) => name.startsWith('task-card__tile--'))
                  .split('--')[1],
            );
            assert.equal(m.tileColour, m.tileTones[tone], `${label} tile`);
            if (m.notice !== null) {
              const noticeTone = await page.getAttribute(
                '[data-task-state] > .task-card__notice',
                'data-tone',
              );
              assert.equal(
                m.noticeBackground,
                noticeTone === 'info'
                  ? m.wash
                  : noticeTone === 'success'
                    ? m.tileTones.success
                    : m.surface,
                `${label} notice fill`,
              );
              if (noticeTone === 'error')
                assert.match(m.noticeShadow, /1\.5px/u, `${label} error rule`);
            }
            assert.deepEqual(await axeViolations(page), [], `${label} axe`);
          } finally {
            await context.close();
          }
        }
      }
    }

    // Motion. The card enters at first paint, rising only: the tile and H1,
    // then the line, then the form or actions. Nothing in the card fades on
    // entrance, and only a POST outcome fades in, over --duration-base.
    const motionStates = [
      ['GET', 'confirm'],
      ['POST', 'complete'],
      ['GET', 'export-request'],
      ['POST', 'export-check-failed'],
      ['POST', 'delete-pending'],
      ['GET', 'not-found'],
      ['GET', 'server-error'],
    ].map(([method, state]) =>
      states.find((entry) => entry.method === method && entry.state === state),
    );
    for (const entry of motionStates) {
      const label = `${entry.state} (${entry.method})`;
      const context = await remote.browser.newContext({
        viewport: { width: 1440, height: 900 },
        reducedMotion: 'no-preference',
      });
      try {
        const page = await open(context, entry);
        const entrance = await page.evaluate(() =>
          [
            '.task-card__head',
            '.task-card__line',
            '[data-task-state] > .task-card__notice',
            '.task-card__body',
          ].map((selector) => {
            const element = globalThis.document.querySelector(selector);
            if (element === null) return null;
            const style = globalThis.getComputedStyle(element);
            return {
              enter: element.getAttribute('data-enter'),
              outcome: element.hasAttribute('data-task-outcome'),
              name: style.animationName,
              delay: style.animationDelay,
              transition: [style.transitionProperty, style.transitionDuration],
            };
          }),
        );
        const [head, line, notice, bodyPart] = entrance;
        assert.deepEqual(
          [head.enter, head.name, head.delay],
          ['shift', 'motion-enter-shift', '0s'],
          `${label} head`,
        );
        assert.deepEqual(
          [bodyPart.enter, bodyPart.name, bodyPart.delay],
          ['shift', 'motion-enter-shift', '0.12s'],
          `${label} form or actions`,
        );
        const outcomePart = [line, notice].find((part) => part?.outcome);
        if (entry.method === 'POST') {
          assert.ok(outcomePart, `${label} has an outcome`);
          // Opacity only, over --duration-base, with no entrance of its own.
          assert.equal(outcomePart.enter, null);
          assert.equal(outcomePart.name, 'none');
          assert.deepEqual(outcomePart.transition, ['opacity', '0.2s']);
        } else {
          assert.equal(outcomePart, undefined, `${label} has no outcome fade`);
        }
        for (const part of [line, notice]) {
          if (part === null || part.outcome) continue;
          assert.deepEqual(
            [part.enter, part.name, part.delay],
            ['shift', 'motion-enter-shift', '0.06s'],
            `${label} line or notice`,
          );
        }
        // No element in the card changes opacity on entrance.
        const fading = await page.evaluate(() =>
          globalThis.document
            .getAnimations()
            .filter(
              (animation) =>
                animation.effect?.target?.closest?.('[data-task-state]') &&
                animation.animationName !== 'motion-enter-shift',
            )
            .map((animation) => animation.animationName ?? 'transition'),
        );
        assert.ok(
          fading.every((name) => name === 'transition'),
          `${label}: ${fading}`,
        );
        // Focus moved into the card at once is never mid-motion.
        const controls = page.locator(
          '[data-task-state] :is(input:not([type="hidden"]), button, a[href])',
        );
        if ((await controls.count()) > 0) {
          await controls.first().focus();
          assert.deepEqual(await focusMotionIssues(page), [], `${label} focus`);
        }
        await entranceEnded(page);
        await page.waitForFunction(() =>
          globalThis.document
            .getAnimations()
            .every((animation) => animation.playState !== 'running'),
        );
        const transitions = await page.evaluate(
          () => globalThis.__taskTransitions,
        );
        const opacity = transitions.filter(
          (transition) => transition.property === 'opacity',
        );
        // Under CPU load, Chrome sometimes gives the outcome its first style
        // without starting the @starting-style transition, so the load itself
        // records the fade at most once, on the outcome only, and never on a
        // GET page (docs/testing/strategy.md, known flake e). The fade itself
        // is proven on a fresh copy of the outcome, first styled at rest.
        assert.ok(
          opacity.length <= (entry.method === 'POST' ? 1 : 0) &&
            opacity.every((transition) => transition.outcome),
          `${label} outcome fade on load: ${JSON.stringify(opacity)}`,
        );
        if (entry.method === 'POST') {
          assert.deepEqual(
            await outcomeFadeOnFirstStyle(page),
            [{ property: 'opacity', outcome: true }],
            `${label} outcome fade`,
          );
          await page.waitForFunction(() =>
            globalThis.document
              .getAnimations()
              .every((animation) => animation.playState !== 'running'),
          );
        }
        assert.equal(
          await page.evaluate(() =>
            [...globalThis.document.querySelectorAll('[data-task-state] *')]
              .map((element) => globalThis.getComputedStyle(element).opacity)
              .every((value) => value === '1'),
          ),
          true,
          `${label} at rest at full opacity`,
        );
        // A focus walk through the card at rest.
        for (let step = 0; step < 6; step += 1) {
          await page.keyboard.press('Tab');
          assert.deepEqual(
            await focusMotionIssues(page),
            [],
            `${label} tab ${step}`,
          );
        }
      } finally {
        await context.close();
      }

      // With reduced motion nothing enters, nothing fades, nothing moves.
      const reduced = await remote.browser.newContext({
        viewport: { width: 1440, height: 900 },
        reducedMotion: 'reduce',
      });
      try {
        const page = await open(reduced, entry);
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              globalThis.requestAnimationFrame(() =>
                globalThis.requestAnimationFrame(resolve),
              ),
            ),
        );
        assert.deepEqual(
          await page.evaluate(() => ({
            animations: globalThis.document.getAnimations().length,
            transitions: globalThis.__taskTransitions.length,
            outcome: [
              ...globalThis.document.querySelectorAll('[data-task-outcome]'),
            ].map((element) => globalThis.getComputedStyle(element).opacity),
          })),
          {
            animations: 0,
            transitions: 0,
            outcome: entry.method === 'POST' ? ['1'] : [],
          },
          `${entry.state} reduced motion`,
        );
      } finally {
        await reduced.close();
      }
    }

    // The at-rest harness puts the page back to motion allowed afterwards;
    // the outcome does not fade again, so a later read sees it at rest.
    const replay = states.find(
      (entry) =>
        entry.method === 'POST' && entry.state === 'export-check-failed',
    );
    const context = await remote.browser.newContext({
      viewport: { width: 390, height: 900 },
      reducedMotion: 'no-preference',
    });
    try {
      const page = await open(context, replay);
      await entranceEnded(page);
      assert.deepEqual(
        await outcomeFadeOnFirstStyle(page),
        [{ property: 'opacity', outcome: true }],
        'the outcome fades on its first style',
      );
      await page.waitForFunction(() =>
        globalThis.document
          .getAnimations()
          .every((animation) => animation.playState !== 'running'),
      );
      const opacityCount = () =>
        page.evaluate(
          () =>
            globalThis.__taskTransitions.filter(
              (transition) => transition.property === 'opacity',
            ).length,
        );
      const faded = await opacityCount();
      await atRest(page, async () => {});
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            globalThis.requestAnimationFrame(() =>
              globalThis.requestAnimationFrame(resolve),
            ),
          ),
      );
      assert.equal(
        await opacityCount(),
        faded,
        'the outcome fades once, on first render',
      );
    } finally {
      await context.close();
    }
  } finally {
    await remote?.browser.close();
    await executeFile('docker', ['rm', '--force', browserContainer]).catch(
      () => {},
    );
    if (remote?.server.exitCode === null) {
      const exited = once(remote.server, 'exit');
      remote.server.kill('SIGTERM');
      await exited;
    }
    await app?.stop();
    alerts.close();
    await once(alerts, 'close');
    await data.dispose();
    await rm(workspace, { recursive: true, force: true });
  }
});
