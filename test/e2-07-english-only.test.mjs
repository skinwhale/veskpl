import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { testPool } from './helpers/pg-pool.ts';

import { emailCopy } from '../src/copy/email.ts';
import { signupCopy } from '../src/copy/join.ts';
import { memberStatusCopy } from '../src/copy/member-status.ts';
import { createPool } from '../src/server/db/pool.ts';
import { createEmailService } from '../src/server/email/service.ts';
import { createTransactionalTemplateData } from '../src/server/email/transactional-template-data.ts';
import { createTransactionalRenderers } from '../src/server/email/transactional-templates.ts';
import { sourcePagePaths } from './helpers/page-inventory.mjs';
import { seedPartnerDashboard } from './helpers/partner-dashboard-fixture.mjs';
import {
  seedSteamMember,
  seedSteamSession,
} from './helpers/steam-member-fixture.ts';
import {
  documentOf,
  elements,
  elementWith,
  fetchRoutes,
  projectRoot,
  startRenderedSiteServer,
} from './helpers/rendered-site.mjs';

// The retired brand name, read from the copy rules' term table
// (scripts/forbidden-copy.json), so that no test holds it.
const legacyName = JSON.parse(
  readFileSync(
    new URL('../scripts/forbidden-copy.json', import.meta.url),
    'utf8',
  ),
).entries.find(({ replacement }) => replacement === 'Velskins').term;
const LegacyName = legacyName[0].toUpperCase() + legacyName.slice(1);

const retiredLanguages = ['de', 'es', 'fr', 'it', 'pl', 'sv'];

test(
  'E2-07 built pages and sitemaps serve English without language controls',
  { timeout: 180_000 },
  async (t) => {
    const weeklySend = process.env.WEEKLY_SEND_UTC;
    process.env.WEEKLY_SEND_UTC = '2@09:00';
    t.after(() => {
      if (weeklySend === undefined) delete process.env.WEEKLY_SEND_UTC;
      else process.env.WEEKLY_SEND_UTC = weeklySend;
    });
    const app = await startRenderedSiteServer({
      flags: {
        'signup.enabled': true,
        'member.dashboard': true,
        'giveaway.open': true,
        'partners.enabled': true,
        'leaderboard.public': true,
      },
      turnstileFixture: true,
    });
    const owner = testPool({ connectionString: app.ownerDatabaseUrl });
    const database = createPool(app.databaseUrl);
    t.after(async () => {
      await database.close();
      await owner.end();
      await app.dispose();
    });

    const memberId = randomUUID();
    const snapshotId = randomUUID();
    const emailSecret = process.env.EMAIL_TOKEN_SECRET;
    const steamId64 = '76561201000000001';
    const session = await seedSteamSession(database, steamId64);
    async function signedIn() {
      const member = await seedSteamMember(database, new Date());
      return seedSteamSession(database, member.steam_id64);
    }
    await owner.query(
      `INSERT INTO subscriber
      (id, email, email_normalised, email_domain, status, verified_at, referral_code, steam_id64)
      VALUES ($1, 'english-member@example.test', 'english-member@example.test',
              'example.test', 'verified', '2026-12-05Z', 'ENGLSH234567', $2)`,
      [memberId, steamId64],
    );
    await owner.query(
      `INSERT INTO leaderboard_snapshot (id, as_of, entries)
      VALUES ($1, '2026-12-05T09:00:00Z', $2::jsonb)`,
      [
        snapshotId,
        JSON.stringify([
          { rank: 1, display_handle: 'FixtureMbr01', confirmed_referrals: 3 },
        ]),
      ],
    );
    const partner = await seedPartnerDashboard(
      owner,
      memberId,
      app.databaseUrl,
    );
    const origin = `http://127.0.0.1:${app.port}`;

    async function responseAt(path, options) {
      const response = await globalThis.fetch(origin + path, options);
      const body = await response.json();
      return {
        status: response.status,
        code: body.error?.code ?? body.status,
        body,
      };
    }

    function post(path, fields, cookie) {
      return responseAt(path, {
        method: 'POST',
        headers: cookie
          ? { Origin: origin, Cookie: cookie }
          : { Origin: origin },
        body: new globalThis.URLSearchParams({
          turnstile_token: 'fixture',
          ...fields,
        }),
      });
    }

    await t.test(
      'valid signup keeps the English status, code and body with a stale field',
      async () => {
        // The verified address below uses a deliverable domain, so both requests
        // exercise the same signup path without queuing a send to a real address.
        const email = `e207-${randomUUID()}@gmail.com`;
        await owner.query(
          `INSERT INTO subscriber
        (id, email, email_normalised, email_domain, status, verified_at, referral_code, steam_id64)
        VALUES ($1, $2, $2, 'gmail.com', 'verified', '2026-12-05Z', 'ENGLSH234568',
                '76561201000000002')`,
          [randomUUID(), email],
        );
        const joining = await signedIn();
        const fields = { email, csrf: joining.csrf };
        const english = await post('/api/signup', fields, joining.cookie);
        assert.deepEqual(english, {
          status: 200,
          code: 'pending',
          body: {
            status: 'pending',
            message: signupCopy.pending,
            maskedEmail: 'e***@gmail.com',
          },
        });
        const stale = await signedIn();
        assert.deepEqual(
          await post(
            '/api/signup',
            { email, csrf: stale.csrf, language: 'de' },
            stale.cookie,
          ),
          english,
        );
      },
    );

    await t.test(
      'valid member marketing keeps the English status, code and body with a stale field',
      async () => {
        const path = '/api/me/marketing';
        const fields = { csrf: session.csrf, marketing: 'on' };
        const consent = async () =>
          (
            await owner.query(
              'SELECT marketing_consent_version FROM subscriber WHERE id = $1',
              [memberId],
            )
          ).rows[0].marketing_consent_version;
        const english = await post(path, fields, session.cookie);
        assert.deepEqual(english, {
          status: 200,
          code: 'accepted',
          body: {
            status: 'accepted',
            message: memberStatusCopy.marketing.saved,
          },
        });
        const version = await consent();
        assert.ok(version);
        assert.equal(
          (await post(path, { ...fields, marketing: 'off' }, session.cookie))
            .status,
          200,
        );
        assert.equal(await consent(), null);
        assert.deepEqual(
          await post(path, { ...fields, language: 'de' }, session.cookie),
          english,
        );
        assert.equal(await consent(), version);
      },
    );

    await t.test(
      'the built signup route queues an English verification e-mail',
      async () => {
        const joining = await signedIn();
        const email = `e207-${randomUUID()}@gmail.com`;
        const sendingDomain = 'send.example.test';
        const messages = [];
        const dispatcher = createEmailService(database, {
          baseUrl: origin,
          clock: () => new Date(),
          tokenSecret: emailSecret,
          providers: new Map([
            [
              'resend',
              {
                id: 'resend',
                sendingDomain,
                safeReplayMilliseconds: 60_000,
                capabilities: {
                  broadcast: false,
                  contactSync: false,
                  dailyFreeCap: 100,
                },
                async send({ message }) {
                  messages.push(message);
                  return { providerMessageId: 'fixture-verification' };
                },
              },
            ],
          ]),
          renderers: createTransactionalRenderers({
            baseUrl: origin,
            sendingDomain,
            data: createTransactionalTemplateData(database),
          }),
          isBroadcastEnabled: async () => false,
          operatorTask: async ({ code }) => assert.fail(code),
        });
        assert.equal(
          (
            await post(
              '/api/signup',
              { email, csrf: joining.csrf, language: 'de' },
              joining.cookie,
            )
          ).status,
          200,
        );
        assert.equal((await dispatcher.dispatch(1)).sent, 1);
        assert.equal(messages.length, 1);
        const [message] = messages;
        assert.equal(message.to, email);
        assert.equal(message.subject, emailCopy.verify.subject);
        assert.match(message.html, /<html lang="en">/u);
        assert.ok(message.text.startsWith(emailCopy.verify.firstLine));
        assert.ok(message.text.includes(`${origin}/verify?token=`));
      },
    );

    await t.test(
      'a stale leaderboard header leaves the English snapshot response intact',
      async () => {
        const path = '/api/leaderboard';
        let english = await responseAt(path);
        for (
          let attempt = 0;
          english.status === 503 && attempt < 20;
          attempt += 1
        ) {
          await delay(50);
          english = await responseAt(path);
        }
        assert.equal(english.status, 200);
        assert.deepEqual(english.body.entries, [
          { confirmed_referrals: 3, display_handle: 'FixtureMbr01', rank: 1 },
        ]);
        assert.deepEqual(
          await responseAt(path, {
            headers: { [`X-${LegacyName}-Language`]: 'de' },
          }),
          english,
        );
      },
    );

    await t.test(
      'English routes render no alternates, language menu or language form control',
      async () => {
        const { routes } = await sourcePagePaths();
        const pages = await fetchRoutes(app.port, routes);
        const dashboard = await globalThis.fetch(
          origin + '/partners/dashboard',
          {
            headers: { Cookie: partner.session.cookie },
          },
        );
        pages.set('/partners/dashboard', {
          status: dashboard.status,
          headers: dashboard.headers,
          body: await dashboard.text(),
        });
        const joining = await signedIn();
        const landing = await globalThis.fetch(origin + '/', {
          headers: { Cookie: joining.cookie },
        });
        pages.set('/ (signed in)', {
          status: landing.status,
          headers: landing.headers,
          body: await landing.text(),
        });
        const response = await globalThis.fetch(origin + '/me', {
          headers: { Cookie: session.cookie },
        });
        pages.set('/me (signed in)', {
          status: response.status,
          headers: response.headers,
          body: await response.text(),
        });
        let forms = 0;
        for (const [path, page] of pages) {
          assert.match(
            page.headers.get('content-type') ?? '',
            /^text\/html\b/u,
            path,
          );
          const document = documentOf(page.body);
          assert.equal(elementWith(document, 'html')?.attribs.lang, 'en', path);
          const languageElements = elements(
            document,
            (node) =>
              Object.hasOwn(node.attribs, 'hreflang') ||
              node.attribs.id === 'site-language-menu' ||
              (['input', 'button', 'select', 'textarea'].includes(node.name) &&
                node.attribs.name === 'language'),
          );
          assert.deepEqual(
            languageElements.map(({ name, attribs }) => ({ name, attribs })),
            [],
            path,
          );
          forms += elements(document, (node) => node.name === 'form').length;
        }
        assert.ok(forms > 0);
        assert.match(
          pages.get('/ (signed in)').body,
          /<form action="\/api\/signup"/u,
        );
        assert.match(
          pages.get('/me (signed in)').body,
          /action="\/auth\/sign-out"/u,
        );

        const retired = retiredLanguages.flatMap((code) => [
          ...routes.map((path) => `/${code}${path}`),
          `/sitemaps/language/${code}.xml`,
        ]);
        for (const [path, page] of await fetchRoutes(app.port, retired)) {
          assert.equal(page.status, 404, path);
        }
        const index = await fetchRoutes(app.port, ['/sitemap.xml']);
        assert.match(index.get('/sitemap.xml').body, /\/sitemaps\/pages\.xml/u);
        assert.doesNotMatch(
          index.get('/sitemap.xml').body,
          /\/sitemaps\/language\//u,
        );
      },
    );
  },
);

test('source and build inputs contain no translation loaders or language checks', async () => {
  const languageLayer =
    /(?:\/languages\/|languages\.json|language-check\.ts|checkTranslationSources|checkLanguageCompleteness|checkBuiltLanguageResponses|published-language-routes)/u;
  for (const directory of ['src', 'config', 'scripts']) {
    const files = await readdir(join(projectRoot, directory), {
      recursive: true,
    });
    for (const path of files) {
      assert.doesNotMatch(
        path,
        /(?:^|\/)languages\/|(?:^|\/)(?:languages\.json|language-check\.ts)$/u,
      );
      if (/\.(?:mjs|ts|astro|json)$/u.test(path)) {
        assert.doesNotMatch(
          await readFile(join(projectRoot, directory, path), 'utf8'),
          languageLayer,
          path,
        );
      }
    }
  }
  for (const path of ['astro.config.mjs', 'Dockerfile', 'package.json']) {
    assert.doesNotMatch(
      await readFile(join(projectRoot, path), 'utf8'),
      languageLayer,
      path,
    );
  }
});
