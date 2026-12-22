import assert from 'node:assert/strict';
import test from 'node:test';

import { securityCopy } from '../src/copy/security.ts';
import { POST as postMarketing } from '../src/pages/api/me/marketing.ts';
import type { DatabasePool } from '../src/server/db/pool.ts';
import { createMarketingService } from '../src/server/subscriber/marketing.ts';
import { seedMemberSession } from './helpers/member-session-fixture.ts';
import {
  ageFixture,
  insertMember,
  laterTime,
} from './helpers/waitlist-age-fixture.ts';

async function send(
  session: { cookie: string; csrf: string },
  fields: Record<string, string>,
) {
  const request = new Request('https://velskins.example/api/me/marketing', {
    method: 'POST',
    headers: { Cookie: session.cookie },
    body: new URLSearchParams({ csrf: session.csrf, ...fields }),
  });
  const response = await postMarketing({ request } as never);
  return { status: response.status, body: await response.json() };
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

const memberRequired = {
  status: 401,
  body: {
    error: { code: 'session_required', message: securityCopy.sessionRequired },
  },
};

test('with the age flag on, no marketing request changes consent for a session without a member', async () => {
  const f = await ageFixture('e11-8-06-marketing-on');
  try {
    const flags = f.flags();
    await flags.set('waitlist.age_13', true, 'e11-8-06-test');
    const marketing = createMarketingService(f.app, {
      flags,
      clock: () => laterTime,
    });
    const session = await seedMemberSession(f.app, laterTime);
    for (const admission of ['18_plus', '13_plus'] as const) {
      const member = await insertMember(f.owner, { admission });
      assert.equal(
        await marketing.grantRequirement(member),
        'sixteen_affirmation',
      );
      const before = await consent(f.owner, member);
      const cases: Record<string, string>[] = [
        { marketing: 'on' },
        { marketing: 'on', marketing_age_affirmed: 'nope' },
        { marketing: 'on', marketing_age_affirmed: 'yes' },
        { marketing: 'off' },
      ];
      for (const fields of cases) {
        assert.deepEqual(await send(session, fields), memberRequired);
        assert.deepEqual(await grants(f.owner, member), []);
        assert.deepEqual(await consent(f.owner, member), before);
      }
    }
  } finally {
    await f.dispose();
  }
});

test('after age flag rollback, a session without a member can neither grant nor withdraw consent', async () => {
  const f = await ageFixture('e11-8-06-marketing-rollback');
  try {
    const flags = f.flags();
    const marketing = createMarketingService(f.app, {
      flags,
      clock: () => laterTime,
    });
    const session = await seedMemberSession(f.app, laterTime);
    const admitted13 = await insertMember(f.owner, { admission: '13_plus' });
    const consented13 = await insertMember(f.owner, { admission: '13_plus' });
    await f.owner.execute({
      text: `UPDATE subscriber SET marketing_consent_at = $2,
               marketing_consent_version = 'v2',
               marketing_consent_source = 'member_status'
             WHERE id = $1`,
      values: [consented13, laterTime],
    });
    const adult = await insertMember(f.owner, { admission: '18_plus' });
    assert.equal(await flags.isEnabled('waitlist.age_13'), false);
    assert.equal(await marketing.grantRequirement(admitted13), 'paused');
    assert.equal(await marketing.grantRequirement(adult), 'none');
    assert.deepEqual(await send(session, { marketing: 'on' }), memberRequired);
    assert.deepEqual(
      await send(session, { marketing: 'on', marketing_age_affirmed: 'yes' }),
      memberRequired,
    );
    assert.deepEqual(await grants(f.owner, admitted13), []);
    assert.equal(
      (await consent(f.owner, admitted13))?.marketing_consent_version,
      null,
    );
    assert.deepEqual(await send(session, { marketing: 'off' }), memberRequired);
    assert.equal(
      (await consent(f.owner, consented13))?.marketing_consent_version,
      'v2',
    );
    assert.deepEqual(
      (await grants(f.owner, consented13)).map((row) => row.action),
      [],
    );
    assert.deepEqual(await send(session, { marketing: 'on' }), memberRequired);
    assert.deepEqual(await consent(f.owner, adult), {
      marketing_consent_version: null,
      marketing_consent_source: null,
    });
  } finally {
    await f.dispose();
  }
});
