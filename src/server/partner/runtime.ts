import type { AstroCookies } from 'astro';

import { getConfig } from '../config.ts';
import { createPool, type DatabasePool } from '../db/pool.ts';
import { getFlagService } from '../flags/app-service.ts';
import { createFraudService } from '../fraud/service.ts';
import { currentRules } from '../giveaway/rules-catalog.ts';
import { consumeRateLimit } from '../ratelimit/consume.ts';
import { hashedIpPrefix } from '../ratelimit/ip-prefix.ts';
import {
  resolvePageSession,
  resolveRenderSession,
} from '../session/runtime.ts';
import { verifyTurnstileToken } from '../turnstile/verify.ts';
import { emailTokenSecret } from '../verification/token-derivation.ts';

import {
  createPartnerApplicationHandler,
  createPartnerSubmitService,
  type PartnerApplicationOutcome,
} from './application.ts';
import { partnerApplicationIpWindowMs } from './config.ts';
import {
  createPartnerConfirmationService,
  type PartnerConfirmationOutcome,
} from './confirm.ts';
import { createPartnerDashboardService } from './dashboard.ts';

let database: DatabasePool | undefined;
function getDatabase(): DatabasePool {
  database ??= createPool(getConfig().databaseUrl);
  return database;
}

const isEnabled = () => getFlagService().isEnabled('partners.enabled');

export function partnerDashboard() {
  return createPartnerDashboardService(getDatabase(), {
    isEnabled,
    tokenSecret: emailTokenSecret(),
  });
}

interface DashboardFormRequest {
  readonly cookies: AstroCookies;
  readonly request: Request;
  readonly clientAddress: string;
}

export async function readPartnerDashboard(
  context: Pick<DashboardFormRequest, 'cookies'>,
) {
  const session = await resolveRenderSession(context.cookies, false);
  return {
    view: await partnerDashboard().read(session),
    csrf: session?.csrf,
  };
}

export async function savePartnerDashboardSettings(
  context: DashboardFormRequest,
) {
  return partnerDashboard().save(
    await resolvePageSession(context.cookies, false),
    await context.request.formData().catch(() => new FormData()),
    hashedIpPrefix(context.clientAddress, getConfig().ipPrefixPepper),
  );
}

/** `/partners/apply`'s submit, wired to the application's services. */
export function runPartnerApplication(
  form: FormData,
  clientAddress: string,
): Promise<PartnerApplicationOutcome> {
  const config = getConfig();
  const pool = getDatabase();
  const fraud = createFraudService(pool);
  return createPartnerApplicationHandler({
    // The raw client address is not forwarded to the provider; it stays in
    // the truncate-then-hash rate-limit path (standing rule 9).
    verifyTurnstile: (token) => verifyTurnstileToken(token),
    isEnabled,
    hashIpPrefix: (address) => {
      const hash = hashedIpPrefix(address, config.ipPrefixPepper);
      return hash === null ? null : Buffer.from(hash, 'hex');
    },
    consumeIpRateLimit: (prefixHash, now, strict) =>
      consumeRateLimit(
        pool,
        strict
          ? `partner:apply:ip:strict:${prefixHash}`
          : `partner:apply:ip:${prefixHash}`,
        partnerApplicationIpWindowMs,
        now,
      ),
    submit: createPartnerSubmitService(pool, {
      screenEmailDomain: (domain) => fraud.screen({ domain }),
    }),
  })(form, clientAddress);
}

/** `/partners/apply`'s confirmation POST, wired to the application's services. */
export function runPartnerConfirmation(
  token: string,
  clientAddress: string,
): Promise<PartnerConfirmationOutcome> {
  const pool = getDatabase();
  return createPartnerConfirmationService(pool, {
    isEnabled,
    consumeIpRateLimit: (prefixHash, now) =>
      consumeRateLimit(
        pool,
        `partner:confirm:ip:${prefixHash}`,
        partnerApplicationIpWindowMs,
        now,
      ),
    giveaway: { flags: getFlagService(), currentRules },
  })(token, hashedIpPrefix(clientAddress, getConfig().ipPrefixPepper) ?? '');
}
