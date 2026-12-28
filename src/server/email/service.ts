import {
  hasOtherVerifiedOwner,
  lockVerifiedAddress,
} from '../db/verified-address.ts';
import { isVerifiedMember } from '../db/verified-member.ts';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';

import {
  createEmailRepository,
  type EmailRecipientRow,
  type QueuedEmailRow,
} from '../db/email.ts';
import type { DatabaseConnection, DatabasePool } from '../db/pool.ts';
import { withTransaction } from '../db/transaction.ts';
import { createVerificationService } from '../verification/service.ts';
import { deriveEmailToken } from '../verification/token-derivation.ts';
import {
  getEmailQuotaConfiguration,
  type EmailQuotaConfiguration,
} from '../config.ts';

import { quotaHealth } from './quota.ts';

export interface Message {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html?: string;
}

/**
 * A provider adapter throws this only when the provider certainly did not
 * accept the message: the adapter refused it before the call, or the provider
 * answered with a refusal (G8-2-I1). Any other error is an ambiguous outcome.
 */
export class EmailProviderRefusal extends Error {}

export interface EmailProvider {
  readonly id: string;
  readonly sendingDomain: string;
  /** Conservative replay window, including allowance for the network call. */
  readonly safeReplayMilliseconds?: number;
  readonly capabilities: {
    readonly broadcast: boolean;
    readonly contactSync: boolean;
    readonly dailyFreeCap: number;
  };
  send(input: {
    readonly message: Message;
    readonly idempotencyKey: string;
    readonly headers: Readonly<Record<string, string>>;
  }): Promise<{ readonly providerMessageId: string }>;
}

/** What dispatch knows about the recipient when it asks a renderer. */
export interface DispatchRecipient {
  readonly status: string;
  readonly steam_id64: string | null;
  readonly verified_at: Date | null;
  readonly marketing_consent_at: Date | null;
}

export interface TemplateRenderer {
  readonly kind: 'transactional' | 'broadcast';
  /** Leave queued mail untouched while its programme is paused. */
  readonly dispatchEnabled?: (
    connection: DatabaseConnection,
    lock: boolean,
  ) => Promise<boolean>;
  /**
   * The renderer's own dispatch consent check, re-run for every send inside
   * the dispatch transaction. Suppression is always checked first, for every
   * renderer. Without one, a broadcast requires a verified recipient with
   * current marketing consent (ADR-027) and a transactional message requires
   * nothing more (E11.7-13, D-071).
   */
  readonly dispatchConsent?: (input: {
    readonly connection: DatabaseConnection;
    readonly subscriberId: string;
    readonly recipient: DispatchRecipient;
  }) => Promise<boolean>;
  render(input: {
    readonly businessKey?: string;
    readonly subscriberId?: string;
    readonly email: string;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly token: (id: string) => Promise<string>;
    readonly unsubscribePageUrl: string;
  }): Promise<Message>;
}

export interface QueueEmailInput {
  readonly template: string;
  readonly subscriberId: string;
  readonly businessKey: string;
  readonly provider: string;
  readonly payload: Readonly<Record<string, string | number>>;
  readonly expiresAt?: Date;
}

export interface DispatchSummary {
  readonly scanned: number;
  readonly sent: number;
  readonly suppressed: number;
  readonly unregistered: number;
  readonly broadcastPaused: number;
  readonly retried: number;
  readonly failed: number;
}

export interface EmailServiceDependencies {
  readonly clock: () => Date;
  readonly tokenSecret: string;
  readonly baseUrl: string;
  readonly providers: ReadonlyMap<string, EmailProvider>;
  readonly renderers: ReadonlyMap<string, TemplateRenderer>;
  readonly quotaConfiguration?: EmailQuotaConfiguration;
  readonly isBroadcastEnabled: () => Promise<boolean>;
  readonly operatorTask: (input: {
    readonly emailSendId: string;
    readonly code: string;
    readonly provider: string;
  }) => Promise<void>;
}

export const maxDispatchBatch = 100;
export const maxSendAttempts = 5;
export const maxBackoffMs = 60 * 60 * 1000;
export const initialBackoffMs = 60 * 1000;
/**
 * A retry of an envelope bound to an ambiguous outcome is due at least this
 * long before the provider's replay window closes: two dispatch loop passes.
 */
export const replayRetryMarginMs = 2 * 60 * 1000;

export function backoffMs(attempt: number): number {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new RangeError('Attempt number must be positive.');
  }
  return Math.min(
    maxBackoffMs,
    initialBackoffMs * 2 ** Math.min(attempt - 1, 20),
  );
}

export function unsubscribeHeaders(
  baseUrl: string,
  token: string,
): Readonly<Record<string, string>> {
  const { headerUrl } = unsubscribeTargets(baseUrl, token);
  return unsubscribeHeadersForUrl(headerUrl);
}

function unsubscribeTargets(
  baseUrl: string,
  token: string,
): {
  headerUrl: string;
  pageUrl: string;
} {
  const header = new URL('/api/unsubscribe', baseUrl);
  header.searchParams.set('token', token);
  const page = new URL('/unsubscribe', baseUrl);
  page.searchParams.set('t', token);
  return { headerUrl: header.toString(), pageUrl: page.toString() };
}

function unsubscribeHeadersForUrl(
  headerUrl: string,
): Readonly<Record<string, string>> {
  return {
    'List-Unsubscribe': `<${headerUrl}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}

function tokenMatches(hash: Buffer, token: string): boolean {
  const calculated = createHash('sha256').update(token).digest();
  return hash.length === calculated.length && timingSafeEqual(hash, calculated);
}

export async function prepareDispatchMessage(input: {
  readonly row: QueuedEmailRow;
  readonly recipient: string;
  readonly renderer: TemplateRenderer;
  readonly baseUrl: string;
  readonly token: (id: string, purpose?: string) => Promise<string>;
}): Promise<{ message: Message; headers: Readonly<Record<string, string>> }> {
  const { row, recipient, renderer, baseUrl, token } = input;
  if (row.unsubscribe_token_id === null)
    throw new Error('unsubscribe_token_missing');
  const unsubscribe = await token(row.unsubscribe_token_id, 'unsubscribe');
  const targets = unsubscribeTargets(baseUrl, unsubscribe);
  const message = await renderer.render({
    businessKey: row.business_key,
    subscriberId: row.subscriber_id,
    email: recipient,
    payload: row.payload,
    token: (id) => token(id),
    unsubscribePageUrl: targets.pageUrl,
  });
  if (typeof message.text !== 'string' || message.text.trim() === '') {
    throw new Error('text_alternative_missing');
  }
  if (message.to !== recipient) throw new Error('recipient_mismatch');
  return { message, headers: unsubscribeHeadersForUrl(targets.headerUrl) };
}

function dispatchConsent(
  renderer: TemplateRenderer,
  connection: DatabaseConnection,
  subscriberId: string,
  recipient: DispatchRecipient,
): Promise<boolean> {
  if (renderer.dispatchConsent !== undefined)
    return renderer.dispatchConsent({ connection, subscriberId, recipient });
  return Promise.resolve(
    renderer.kind === 'transactional' ||
      (isVerifiedMember(recipient) && recipient.marketing_consent_at !== null),
  );
}

export function createEmailService(
  database: DatabasePool,
  dependencies: EmailServiceDependencies,
) {
  const base = new URL(dependencies.baseUrl);
  if (
    base.pathname !== '/' ||
    base.search ||
    base.hash ||
    base.username ||
    base.password
  ) {
    throw new RangeError('Email base URL must be a bare origin.');
  }

  async function queueInTransaction(
    connection: DatabaseConnection,
    input: QueueEmailInput,
  ): Promise<boolean> {
    const repo = createEmailRepository(connection);
    if (
      input.businessKey === '' ||
      input.template === '' ||
      input.provider === ''
    ) {
      throw new RangeError('Email queue identifiers must be nonempty.');
    }
    if ((await repo.recipient(input.subscriberId)) === null) return false;
    await repo.lockBusinessKey(input.businessKey);
    if (await repo.findByBusinessKey(input.businessKey)) return false;
    const unsubscribe = await createVerificationService(connection, {
      clock: dependencies.clock,
      tokenSecret: dependencies.tokenSecret,
    }).issue(input.subscriberId, 'unsubscribe');
    await repo.insert({
      id: randomUUID(),
      subscriberId: input.subscriberId,
      template: input.template,
      provider: input.provider,
      businessKey: input.businessKey,
      payload: { ...input.payload },
      unsubscribeTokenId: unsubscribe.id,
      now: dependencies.clock(),
      expiresAt: input.expiresAt,
    });
    return true;
  }

  async function verifiedToken(
    connection: DatabaseConnection,
    id: string,
    subscriberId: string,
    purpose?: string,
  ): Promise<string> {
    const row = await createEmailRepository(connection).tokenById(id);
    if (
      row === null ||
      row.subscriber_id !== subscriberId ||
      (purpose !== undefined && row.purpose !== purpose)
    ) {
      throw new Error('email_token_missing');
    }
    if (row.expires_at <= dependencies.clock())
      throw new Error('email_token_expired');
    const token = deriveEmailToken(id, dependencies.tokenSecret);
    if (!tokenMatches(row.token_hash, token))
      throw new Error('token_secret_rotated');
    return token;
  }

  type DispatchResult =
    'sent' | 'suppressed' | 'broadcastPaused' | 'retried' | 'failed';
  type PreparedEmail = Awaited<ReturnType<typeof prepareDispatchMessage>>;
  type Reservation = { created: boolean; startedAt: Date };

  async function failSend(
    repo: ReturnType<typeof createEmailRepository>,
    row: QueuedEmailRow,
    code: string,
    report: boolean,
  ): Promise<'failed'> {
    await repo.markFailed(row.id, dependencies.clock(), code);
    if (report)
      await dependencies.operatorTask({
        emailSendId: row.id,
        code,
        provider: row.provider,
      });
    return 'failed';
  }

  async function dispatchOne(
    candidate: QueuedEmailRow,
    renderer: TemplateRenderer,
    provider: EmailProvider,
  ): Promise<DispatchResult | null> {
    const replayWindow = provider.safeReplayMilliseconds ?? 0;
    const initialRecipient = await createEmailRepository(database).recipient(
      candidate.subscriber_id,
      false,
    );
    let prepared: PreparedEmail | undefined;
    let renderError = 'recipient_ineligible';
    if (
      initialRecipient !== null &&
      !initialRecipient.suppressed &&
      (await dispatchConsent(
        renderer,
        database,
        candidate.subscriber_id,
        initialRecipient,
      ))
    ) {
      try {
        prepared = await prepareDispatchMessage({
          row: candidate,
          recipient: initialRecipient.email,
          renderer,
          baseUrl: base.origin,
          token: (id, purpose) =>
            verifiedToken(database, id, candidate.subscriber_id, purpose),
        });
      } catch (error) {
        renderError =
          error instanceof Error &&
          [
            'email_token_missing',
            'email_token_expired',
            'token_secret_rotated',
            'unsubscribe_token_missing',
            'text_alternative_missing',
            'recipient_mismatch',
          ].includes(error.message)
            ? error.message
            : 'render_failed';
      }
    }
    const hash =
      prepared === undefined
        ? ''
        : createHash('sha256')
            .update(
              JSON.stringify([
                prepared.message.from,
                prepared.message.to,
                prepared.message.subject,
                prepared.message.text,
                prepared.message.html ?? null,
                prepared.headers,
              ]),
            )
            .digest('hex');

    const verification =
      candidate.template === 'verification_test' ||
      candidate.template === 'verification_reminder';
    const programmePaused = new Error('email_programme_paused');

    // The marker commits before the provider call. A crash rolling back
    // the local result cannot erase the original request's age or identity.
    function reserve(lockProgramme?: () => Promise<boolean>) {
      return withTransaction<{ outcome: DispatchResult } | Reservation | null>(
        database,
        async (connection) => {
          const repo = createEmailRepository(connection);
          const now = dependencies.clock();
          const row = await repo.lockDue(candidate.id, candidate.attempts, now);
          if (row === null) return null;
          const startedAt = row.submission_started_at;
          const expired = row.expires_at != null && row.expires_at <= now;
          if (startedAt == null && !expired && prepared !== undefined)
            await repo.reserveSubmission(row.id, now, hash);
          // The send transaction takes the programme lock before this one commits.
          // A pause rolls back only work from this transaction, including a new
          // marker. A marker from an earlier submission stays bound.
          if ((await lockProgramme?.()) === false) throw programmePaused;
          if (
            startedAt != null &&
            (row.submission_sha256 !== hash ||
              now < startedAt ||
              now.getTime() - startedAt.getTime() >= replayWindow ||
              expired)
          )
            return {
              outcome: await failSend(
                repo,
                row,
                'provider_outcome_uncertain',
                true,
              ),
            } as const;
          if (expired)
            return {
              outcome: await failSend(repo, row, 'send_window_expired', false),
            } as const;
          if (prepared === undefined) {
            if (renderError === 'recipient_ineligible') {
              await repo.markFailed(row.id, now, renderError);
              return { outcome: 'suppressed' } as const;
            }
            return {
              outcome: await failSend(repo, row, renderError, true),
            } as const;
          }
          return {
            created: startedAt == null,
            startedAt: startedAt ?? now,
          } as const;
        },
      );
    }

    async function lockRecipient(connection: DatabaseConnection) {
      // Lock in subscriber, suppression, then email order. Consent updates
      // and suppression writes can commit during rendering, before this lock.
      if (verification && initialRecipient !== null)
        await lockVerifiedAddress(
          connection,
          initialRecipient.email_normalised,
        );
      return createEmailRepository(connection).lockRecipient(
        candidate.subscriber_id,
      );
    }

    async function submit(
      connection: DatabaseConnection,
      recipient: EmailRecipientRow | null,
      reservation: Reservation,
    ): Promise<DispatchResult | null> {
      if (prepared === undefined)
        throw new Error('email_submission_without_render');
      const outgoing = prepared;
      const repo = createEmailRepository(connection);
      const row = await repo.lockDue(
        candidate.id,
        candidate.attempts,
        dependencies.clock(),
      );
      if (row === null) return null;
      if (
        renderer.kind === 'broadcast' &&
        !(await dependencies.isBroadcastEnabled().catch(() => false))
      )
        return 'broadcastPaused';
      if (
        recipient === null ||
        recipient.suppressed ||
        recipient.email !== outgoing.message.to ||
        (verification &&
          (recipient.status !== 'pending' ||
            (await hasOtherVerifiedOwner(
              connection,
              row.subscriber_id,
              recipient.email_normalised,
            )))) ||
        !(await dispatchConsent(
          renderer,
          connection,
          row.subscriber_id,
          recipient,
        ))
      ) {
        if (!reservation.created)
          return failSend(repo, row, 'provider_outcome_uncertain', true);
        await repo.markFailed(
          row.id,
          dependencies.clock(),
          'recipient_ineligible',
        );
        return 'suppressed';
      }
      const now = dependencies.clock();
      const elapsed = now.getTime() - reservation.startedAt.getTime();
      const submissionWindow = reservation.created
        ? Math.max(replayWindow, 60_000)
        : replayWindow;
      if (
        row.submission_sha256 !== hash ||
        elapsed < 0 ||
        elapsed >= submissionWindow
      )
        return failSend(repo, row, 'provider_outcome_uncertain', true);
      if (row.expires_at != null && row.expires_at <= now)
        return failSend(
          repo,
          row,
          reservation.created
            ? 'send_window_expired'
            : 'provider_outcome_uncertain',
          !reservation.created,
        );

      let sent: Awaited<ReturnType<EmailProvider['send']>>;
      try {
        sent = await provider.send({
          message: outgoing.message,
          headers: outgoing.headers,
          idempotencyKey: row.business_key,
        });
      } catch (error) {
        const after = dependencies.clock();
        // Only the attempt that wrote the marker can release it. An earlier
        // ambiguous attempt under the same key keeps the envelope bound.
        const refused =
          error instanceof EmailProviderRefusal && reservation.created;
        if (replayWindow === 0 && !refused)
          return failSend(repo, row, 'provider_outcome_uncertain', true);
        if (row.attempts + 1 >= maxSendAttempts)
          return failSend(repo, row, 'provider_unavailable', true);
        const backoff = after.getTime() + backoffMs(row.attempts + 1);
        if (refused) {
          await repo.markRefused(row.id, after, new Date(backoff));
          return 'retried';
        }
        // Keep every retry of a bound envelope inside the replay window.
        const latest =
          reservation.startedAt.getTime() + replayWindow - replayRetryMarginMs;
        await repo.markDeferred(
          row.id,
          after,
          new Date(Math.max(after.getTime(), Math.min(backoff, latest))),
          'provider_unavailable',
        );
        return 'retried';
      }
      // Database errors propagate and leave the durable reservation in place.
      await repo.markSent(row.id, sent.providerMessageId, dependencies.clock());
      return 'sent';
    }

    const dispatchEnabled = renderer.dispatchEnabled;
    if (dispatchEnabled !== undefined) {
      if (!(await dispatchEnabled(database, false))) return null;
      return withTransaction(database, async (connection) => {
        const recipient = await lockRecipient(connection);
        const reservation = await reserve(() =>
          dispatchEnabled(connection, true),
        ).catch((error: unknown) => {
          if (error === programmePaused) return null;
          throw error;
        });
        if (reservation === null) return null;
        if ('outcome' in reservation) return reservation.outcome;
        return submit(connection, recipient, reservation);
      });
    }

    const reservation = await reserve();
    if (reservation === null) return null;
    if ('outcome' in reservation) return reservation.outcome;
    return withTransaction(database, async (connection) => {
      return submit(connection, await lockRecipient(connection), reservation);
    });
  }

  return {
    quotaProjection() {
      return quotaHealth(
        database,
        dependencies.quotaConfiguration ?? getEmailQuotaConfiguration(),
        dependencies.clock,
      );
    },
    queue(
      input: QueueEmailInput,
      connection?: DatabaseConnection,
    ): Promise<boolean> {
      return connection
        ? queueInTransaction(connection, input)
        : withTransaction(database, (transaction) =>
            queueInTransaction(transaction, input),
          );
    },
    async health(): Promise<{ unregisteredQueued: number }> {
      return {
        unregisteredQueued: await createEmailRepository(
          database,
        ).countUnregistered(
          [...dependencies.providers.keys()],
          [...dependencies.renderers.keys()],
        ),
      };
    },
    async dispatch(limit: number): Promise<DispatchSummary> {
      if (!Number.isInteger(limit) || limit < 1 || limit > maxDispatchBatch) {
        throw new RangeError(
          `Email dispatch limit must be between 1 and ${maxDispatchBatch}.`,
        );
      }
      const now = dependencies.clock();
      const broadcastEnabled = await dependencies
        .isBroadcastEnabled()
        .catch(() => false);
      const providerIds = [...dependencies.providers.keys()];
      const activeTemplates = (
        await Promise.all(
          [...dependencies.renderers].map(async ([template, renderer]) =>
            (renderer.kind === 'transactional' || broadcastEnabled) &&
            (await renderer.dispatchEnabled?.(database, false)) !== false
              ? template
              : null,
          ),
        )
      ).filter((template) => template !== null);
      const repo = createEmailRepository(database);
      const ready = await repo.listDue(
        now,
        limit,
        providerIds,
        activeTemplates,
        true,
      );
      const blocked =
        ready.length < limit
          ? await repo.listDue(
              now,
              limit - ready.length,
              providerIds,
              activeTemplates,
              false,
            )
          : [];
      const due = [...ready, ...blocked];
      const summary = {
        scanned: due.length,
        sent: 0,
        suppressed: 0,
        unregistered: 0,
        broadcastPaused: 0,
        retried: 0,
        failed: 0,
      };
      for (const row of due) {
        const checkedAt = dependencies.clock();
        if (row.expires_at != null && row.expires_at <= checkedAt) {
          const outcome = await withTransaction(
            database,
            async (connection) => {
              const repository = createEmailRepository(connection);
              const locked = await repository.lockDue(
                row.id,
                row.attempts,
                checkedAt,
              );
              if (locked === null) return null;
              return locked.submission_started_at == null
                ? failSend(repository, locked, 'send_window_expired', false)
                : failSend(
                    repository,
                    locked,
                    'provider_outcome_uncertain',
                    true,
                  );
            },
          );
          if (outcome !== null) summary.failed += 1;
          continue;
        }
        const provider = dependencies.providers.get(row.provider);
        const renderer = dependencies.renderers.get(row.template);
        if (provider === undefined || renderer === undefined) {
          summary.unregistered += 1;
          continue;
        }
        if (renderer.kind === 'broadcast' && !broadcastEnabled) {
          summary.broadcastPaused += 1;
          continue;
        }
        const outcome = await dispatchOne(row, renderer, provider);
        if (outcome !== null) summary[outcome] += 1;
      }
      return summary;
    },
  };
}
