import { runPartnerIntake } from '../partner/intake.ts';
import { partnerIntakeJob } from '../partner/intake-job.ts';
import { createErasureService, runErasureJob } from '../dsr/service.ts';
import {
  getDatabaseUrl,
  getEmailWebhookConfiguration,
  getBrevoConfiguration,
  getDrandConfiguration,
  getP1AlertConfiguration,
  getResendDispatchConfiguration,
  getSeedTestConfiguration,
  getVerificationRateConfiguration,
  getReferralAttributionConfiguration,
  getWeeklySendConfiguration,
  getEmailQuotaConfiguration,
  getPartnerDigestConfiguration,
  getNodeEnvironment,
} from '../config.ts';
import { createMemberSessionRepository } from '../db/member-session.ts';
import { createOpenIdNonceRepository } from '../db/openid-nonce.ts';
import { createMaintenanceHeartbeatRepository } from '../db/maintenance-heartbeat.ts';
import { createPool } from '../db/pool.ts';
import { createSeedTestRepository } from '../db/seed-test.ts';
import { createPurgeJobRunRepository } from '../db/purge-job-run.ts';
import { checkDomainAuthenticationAtStartup } from '../email/domain-authentication.ts';
import {
  createImapSeedMailbox,
  createResendSeedSender,
} from '../email/seed-adapters.ts';
import {
  createSeedTestAlert,
  createSeedTestService,
} from '../email/seed-test.ts';
import { createResendProvider } from '../email/providers/resend.ts';
import { createBrevoProvider } from '../email/providers/brevo.ts';
import {
  emailSendingPlan,
  startTransactionalDomainCheck,
  transactionalSeedTest,
} from '../email/sending-domains.ts';
import { createEmailReconciliationJob } from '../email/reconcile.ts';
import {
  createBrevoContactSyncJob,
  runBrevoContactSync,
} from '../email/brevo-sync.ts';
import {
  createBroadcastSeedSender,
  createBroadcastSeedTest,
} from '../email/broadcast-seed.ts';
import {
  createResendDispatcher,
  runResendDispatch,
} from '../email/resend-dispatch.ts';
import { createRateLimitRetentionJob } from '../ratelimit/retention.ts';
import { createIpPrefixRetentionJob } from '../fraud/retention.ts';
import { createStrandedReferralReconciliationJob } from '../referral/reconcile-stranded.ts';
import { createAnalyticsService } from '../analytics/service.ts';
import { createReferralCounterRepairJob } from '../referral/counter-repair.ts';
import { createAlertWebhookTransport } from '../verification-rate/p1-webhook.ts';
import { createVerificationRateMonitor } from '../verification-rate/service.ts';
import { createVerificationTokenRetentionJob } from '../verification/retention.ts';
import { createPartnerActivationJob } from '../partner/activation.ts';
import { createPartnerLeaderboardJob } from '../partner/leaderboard.ts';
import { createPartnerApplicationPurgeJob } from '../partner/retention.ts';
import {
  createPartnerFirstSignupJob,
  createPartnerInviteJob,
} from '../partner/notification-mail.ts';
import { createPartnerWelcomeJob } from '../partner/welcome.ts';
import { createPartnerDigestJob } from '../partner/digest.ts';
import { createFlagService } from '../flags/service.ts';
import { createGiveawayEntryReconciliationJob } from '../giveaway/reconcile.ts';
import { currentRulesFromFiles } from '../giveaway/current-rules-file.ts';
import { createDrawService } from '../giveaway/draw.ts';
import { createDrawWorker } from '../giveaway/draw-worker.ts';
import { createAwardService } from '../giveaway/award.ts';
import { createRankingIntegrityService } from '../referral/ranking.ts';
import {
  createSharedLeaderboardSnapshotStore,
  runSharedSnapshotRefresh,
} from '../leaderboard/persisted.ts';
import { createWeeklyCampaignJob } from '../email/weekly-campaign.ts';
import { createWeeklyNoteService } from '../email/weekly-note.ts';
import { createEmailQueue } from '../email/queue.ts';
import { createLaunchAnnouncementLapseAlert } from '../email/launch-announcement.ts';
import { createEmailQuotaService } from '../email/quota.ts';
import { createRecordedPurgeJob } from './purge-run.ts';

import { createUnverifiedExpiryJob } from './expiry.ts';
import { createMaintenanceHeartbeat } from './heartbeat.ts';
import {
  createMaintenanceFailureReporter,
  createReferralAttributionMaintenanceScheduler,
} from './maintenance.ts';
import { createVerificationReminderJob } from './reminder.ts';

const database = createPool(getDatabaseUrl());
const clock = (): Date => new Date();
const alerts = createAlertWebhookTransport(getP1AlertConfiguration());
const reportFailure = createMaintenanceFailureReporter(alerts, { clock });
const heartbeat = createMaintenanceHeartbeat(
  createMaintenanceHeartbeatRepository(database),
  { clock },
);
const resendConfiguration = getResendDispatchConfiguration();
const brevoConfiguration = getBrevoConfiguration();
const webhookConfiguration = getEmailWebhookConfiguration();
const brevoProvider =
  brevoConfiguration === null
    ? null
    : createBrevoProvider(
        brevoConfiguration.apiKey,
        brevoConfiguration.sendingDomain,
        brevoConfiguration.listId,
      );
// E7-01: what an empty sending-domain setting switches off.
const sendingPlan = emailSendingPlan({
  transactionalDomain: resendConfiguration.resendSendingDomain,
  brevo: brevoProvider,
});
const { transactionalDomain, broadcastProvider } = sendingPlan;
const broadcastFlags = createFlagService(database);
const purgeRuns = createPurgeJobRunRepository(database);
const sharedSnapshot = createSharedLeaderboardSnapshotStore(
  database,
  createRankingIntegrityService(database),
  clock,
);
const seedConfiguration = getSeedTestConfiguration();
const seedTest = transactionalSeedTest(transactionalDomain, (sendingDomain) =>
  seedConfiguration === null
    ? undefined
    : createSeedTestService(
        createSeedTestRepository(database),
        createResendSeedSender(
          createResendProvider(resendConfiguration.resendApiKey, sendingDomain),
          seedConfiguration,
        ),
        createImapSeedMailbox(seedConfiguration),
        createSeedTestAlert(alerts),
        clock,
      ),
);
const broadcastSeedTest =
  seedConfiguration === null || broadcastProvider === null
    ? undefined
    : createBroadcastSeedTest(
        database,
        createBroadcastSeedSender(
          broadcastProvider,
          {
            gmail: seedConfiguration.gmail.address,
            outlook: seedConfiguration.outlook.address,
            gmx: seedConfiguration.gmx.address,
            web_de: seedConfiguration.web_de.address,
          },
          resendConfiguration.emailBaseUrl,
        ),
        createImapSeedMailbox(seedConfiguration),
        alerts,
        clock,
      );

async function reportVerificationRateCollapse(alert: {
  readonly baselineRate: number;
  readonly currentRate: number;
  readonly measuredAt: Date;
  readonly relativeDrop: number;
  readonly severity: 'P1';
}): Promise<void> {
  await alerts.send({
    detail: {
      baseline_rate: alert.baselineRate,
      current_rate: alert.currentRate,
      relative_drop: alert.relativeDrop,
    },
    event: 'verification_rate_collapsed',
    occurredAt: alert.measuredAt,
    severity: alert.severity,
  });
}

const analytics = createAnalyticsService();
const scheduler = createReferralAttributionMaintenanceScheduler(
  {
    giveawayEntryReconciliation: createGiveawayEntryReconciliationJob(
      database,
      createFlagService(database),
      currentRulesFromFiles,
      undefined,
      clock,
      (method) => {
        void analytics.track('giveaway_entered', { method }).catch(() => {});
      },
    ),
    expiry: createUnverifiedExpiryJob(database, { clock }),
    ipPrefixRetention: createRecordedPurgeJob(
      createIpPrefixRetentionJob(database, { clock }),
      purgeRuns,
      'ip_prefix_retention',
      clock,
    ),
    rateLimitRetention: createRecordedPurgeJob(
      createRateLimitRetentionJob(database, { clock }),
      purgeRuns,
      'rate_limit_retention',
      clock,
    ),
    referralCounterRepair: createReferralCounterRepairJob(database, {
      alert: (alert) => alerts.send(alert),
    }),
    reminder: createVerificationReminderJob(database, { clock }),
    strandedReferral: createStrandedReferralReconciliationJob(database, {
      clock,
      onConfirmed: () => {
        void analytics.track('referral_confirmed', {}).catch(() => {});
      },
    }),
    verificationRate: createVerificationRateMonitor(
      database,
      getVerificationRateConfiguration(),
      { alert: reportVerificationRateCollapse, clock },
    ),
    memberSessionPurge: createRecordedPurgeJob(
      {
        run: (limit) =>
          createMemberSessionRepository(database).purgeExpired(clock(), limit),
      },
      purgeRuns,
      'member_session_purge',
      clock,
    ),
    openIdNoncePurge: createRecordedPurgeJob(
      {
        run: (limit) =>
          createOpenIdNonceRepository(database).purgeExpired(clock(), limit),
      },
      purgeRuns,
      'openid_nonce_purge',
      clock,
    ),
    verificationTokenRetention: createRecordedPurgeJob(
      createVerificationTokenRetentionJob(database, { clock }),
      purgeRuns,
      'verification_token_retention',
      clock,
    ),
    partnerLeaderboard: createPartnerLeaderboardJob(
      database,
      () => broadcastFlags.isEnabled('partners.enabled'),
      clock,
    ),
    partnerActivation: createPartnerActivationJob(database),
    partnerWelcome: createPartnerWelcomeJob(database, {
      clock,
      email: createEmailQueue(database, clock),
    }),
    partnerFirstSignup: createPartnerFirstSignupJob(database, {
      clock,
      email: createEmailQueue(database, clock),
    }),
    partnerInvite: createPartnerInviteJob(database, {
      clock,
      email: createEmailQueue(database, clock),
    }),
    partnerApplicationPurge: createRecordedPurgeJob(
      createPartnerApplicationPurgeJob(database, { clock }),
      purgeRuns,
      'partner_application_purge',
      clock,
    ),
    seedTest,
    broadcastSeedTest,
    emailReconciliation: createEmailReconciliationJob(
      database,
      brevoProvider,
      alerts,
      clock,
      webhookConfiguration.resendWebhookGapMinutes,
    ),
    weeklyCampaign: createWeeklyCampaignJob({
      database,
      flags: broadcastFlags,
      snapshot: sharedSnapshot,
      email: createEmailQueue(database, clock),
      alerts,
      clock,
      tokenSecret: resendConfiguration.emailTokenSecret,
      schedule: getWeeklySendConfiguration(),
      note: createWeeklyNoteService({
        database,
        clock,
        isEnabled: () => broadcastFlags.isEnabled('email.weekly_note'),
      }),
    }),
    launchAnnouncementLapse: createLaunchAnnouncementLapseAlert(
      database,
      alerts,
      clock,
    ),
    partnerDigest: createPartnerDigestJob({
      database,
      flags: broadcastFlags,
      email: createEmailQueue(database, clock),
      alerts,
      clock,
      schedule: getPartnerDigestConfiguration(),
      tokenSecret: resendConfiguration.emailTokenSecret,
    }),
    emailQuota: createEmailQuotaService(
      database,
      getEmailQuotaConfiguration(),
      alerts,
      clock,
    ),
    leaderboardSnapshotPurge: createRecordedPurgeJob(
      {
        async run(limit) {
          let removed = 0;
          for (let batch = 0; batch < 1_000; batch += 1) {
            const count = await sharedSnapshot.purge(limit);
            removed += count;
            if (count < limit) break;
          }
          return removed;
        },
      },
      purgeRuns,
      'leaderboard_snapshot_purge',
      clock,
    ),
  },
  {
    database,
    flags: broadcastFlags,
    configuration: getReferralAttributionConfiguration(),
    alerts,
    clock,
    reportFailure,
    onCycleComplete: () => heartbeat.beat('scheduler_cycle'),
  },
);

const shutdown = new AbortController();
const stop = (): void => shutdown.abort();

process.once('SIGINT', stop);
process.once('SIGTERM', stop);

const drawWorker = createDrawWorker(
  createDrawService(database, createFlagService(database), alerts, {
    config: getDrandConfiguration(),
  }),
  alerts,
  clock,
  createAwardService(database, { flags: createFlagService(database), clock }),
);

async function reportPartnerIntakeFailure() {
  const event = 'partner_intake_failed';
  try {
    await alerts.send({
      event,
      severity: 'P2',
      occurredAt: clock(),
      detail: {},
    });
  } catch {
    process.stderr.write(`${JSON.stringify({ event, severity: 'P2' })}\n`);
  }
}
const running = [
  runPartnerIntake(
    partnerIntakeJob(database, clock, reportPartnerIntakeFailure),
    reportPartnerIntakeFailure,
    shutdown.signal,
  ),
  runErasureJob(
    createErasureService(database, {
      clock,
      alerts,
      deleteContact: async (email) => {
        if (brevoProvider === null) throw new Error('brevo_unconfigured');
        await brevoProvider.deleteContact(email);
      },
    }),
    alerts,
    clock,
    shutdown.signal,
  ),
  runSharedSnapshotRefresh(sharedSnapshot, shutdown.signal, () =>
    reportFailure('leaderboard_snapshot'),
  ),
  // E7-01: an empty transactional domain skips the check and raises one P1.
  startTransactionalDomainCheck({
    transactionalDomain,
    nodeEnvironment: getNodeEnvironment(),
    alerts,
    clock,
    checkDomainAuthentication: (sendingDomain) =>
      checkDomainAuthenticationAtStartup({
        alerts,
        clock,
        configuration: {
          ...resendConfiguration.resendDomainAuthentication,
          sendingDomain,
        },
        writeLog: (line) => process.stderr.write(line),
      }),
  }),
  scheduler.run(undefined, shutdown.signal),
  drawWorker.run(shutdown.signal),
  runResendDispatch(
    createResendDispatcher(
      database,
      resendConfiguration,
      alerts,
      clock,
      undefined,
      {
        provider: brevoProvider,
        isEnabled: () => broadcastFlags.isEnabled('email.broadcast'),
        isWeeklyNoteEnabled: () =>
          broadcastFlags.isEnabled('email.weekly_note'),
      },
    ),
    alerts,
    clock,
    shutdown.signal,
    () => heartbeat.beat('email_dispatch'),
  ),
  runBrevoContactSync(
    createBrevoContactSyncJob(database, broadcastFlags, brevoProvider, clock),
    alerts,
    clock,
    shutdown.signal,
  ),
];

try {
  await Promise.all(running);
} finally {
  shutdown.abort();
  await Promise.allSettled(running);
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
  await database.close();
}
