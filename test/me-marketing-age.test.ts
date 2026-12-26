import assert from 'node:assert/strict';
import test from 'node:test';

import { marketingOptInCopy } from '../src/copy/marketing.ts';
import { memberStatusCopy } from '../src/copy/member-status.ts';
import { createMarketingRoute } from '../src/pages/api/me/marketing.ts';
import type { DatabasePool } from '../src/server/db/pool.ts';
import type { FlagService } from '../src/server/flags/types.ts';
import { resolvePageSession } from '../src/server/session/runtime.ts';
import {
  createMarketingService,
  hasMarketingMember,
} from '../src/server/subscriber/marketing.ts';

import {
  migratedDatabase,
  type MigratedDatabase,
} from './helpers/migrated-database.ts';
import {
  seedSteamSession,
  submitMemberEmail,
  verifyFixtureMember,
} from './helpers/steam-member-fixture.ts';

const signupTime = new Date('2026-10-05T09:00:00.000Z');
const verifyTime = new Date('2026-10-06T09:00:00.000Z');
const laterTime = new Date('2026-10-20T09:00:00.000Z');

async function admit(f: MigratedDatabase) {
  const member = await submitMemberEmail(f.app, signupTime);
  await verifyFixtureMember(f.app, verifyTime, member.token);
  return {
    id: member.id,
    session: await seedSteamSession(f.app, member.steamId64),
  };
}

// E2-05 (PL-OQ-13): a marketing grant from /me asks no age question. It
// records the current wording version, turning it off stays available, and
// a request that carries the removed 16+ affirmation is refused unchanged.

function route(f: MigratedDatabase, flags: FlagService) {
  const marketing = createMarketingService(f.app, {
    flags,
    clock: () => laterTime,
  });
  return {
    marketing,
    async send(
      session: Awaited<ReturnType<typeof seedSteamSession>>,
      fields: Record<string, string>,
      address = '203.0.113.50',
    ): Promise<{ status: number; body: unknown }> {
      const response = await createMarketingRoute({
        resolveSession: (cookies, touch) =>
          resolvePageSession(cookies, touch, f.app),
        hasMember: (steamId64) => hasMarketingMember(f.app, steamId64),
        change: (input) => marketing.change(input),
        ipPrefixPepper: 'pepper',
      })({
        clientAddress: address,
        cookies: session.cookies,
        request: new Request('https://velskins.test/api/me/marketing', {
          method: 'POST',
          body: new URLSearchParams({ csrf: session.csrf, ...fields }),
        }),
      } as never);
      return { status: response.status, body: await response.json() };
    },
  };
}

async function consent(owner: DatabasePool, id: string) {
  return owner.readOne<{
    marketing_consent_version: string | null;
    marketing_consent_source: string | null;
  }>({
    text: `SELECT marketing_consent_version, marketing_consent_source
           FROM subscriber WHERE id = $1`,
    values: [id],
  });
}

async function grants(owner: DatabasePool, id: string) {
  return owner.list<{ action: string; detail: unknown }>(
    {
      text: `SELECT action, detail FROM audit_log
             WHERE subject_id = $1 AND action LIKE 'consent.marketing_%'
             ORDER BY at`,
      values: [id],
    },
    10,
  );
}

const saved = {
  status: 200,
  body: { status: 'accepted', message: memberStatusCopy.marketing.saved },
};

test('a member grants and withdraws marketing with no age question, and a request carrying an age affirmation is refused', async () => {
  const f = await migratedDatabase('e2-05-marketing');
  try {
    const flags = f.flags();
    // E5-14: member.dashboard defaults to off; this member uses the dashboard.
    await flags.set('member.dashboard', true, 'e2-05-test');
    const { send } = route(f, flags);
    const { id: member, session } = await admit(f);
    const invalid = {
      status: 400,
      body: {
        error: {
          code: 'invalid_input',
          message: memberStatusCopy.marketing.invalidInput,
        },
      },
    };

    for (const [affirmation, address] of [
      ['yes', '203.0.113.50'],
      ['', '203.0.113.51'],
    ] as const) {
      assert.deepEqual(
        await send(
          session,
          { marketing: 'on', marketing_age_affirmed: affirmation },
          address,
        ),
        invalid,
      );
    }
    assert.deepEqual(await grants(f.owner, member), []);
    assert.deepEqual(await consent(f.owner, member), {
      marketing_consent_version: null,
      marketing_consent_source: null,
    });

    assert.deepEqual(
      await send(session, { marketing: 'on' }, '203.0.113.52'),
      saved,
    );
    assert.deepEqual(await consent(f.owner, member), {
      marketing_consent_version: marketingOptInCopy.version,
      marketing_consent_source: 'member_status',
    });
    assert.deepEqual(await grants(f.owner, member), [
      {
        action: 'consent.marketing_granted',
        detail: {
          source: 'member_status',
          version: marketingOptInCopy.version,
        },
      },
    ]);

    assert.deepEqual(
      await send(session, { marketing: 'off' }, '203.0.113.53'),
      saved,
    );
    assert.equal(
      (await consent(f.owner, member))?.marketing_consent_version,
      null,
    );
    assert.deepEqual(
      (await grants(f.owner, member)).map((row) => row.action),
      ['consent.marketing_granted', 'consent.marketing_withdrawn'],
    );
  } finally {
    await f.dispose();
  }
});
