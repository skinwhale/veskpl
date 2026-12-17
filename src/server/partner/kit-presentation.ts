import { partnerDashboardCopy } from '../../copy/partner-dashboard.ts';
import type { PartnerDashboardRow } from '../db/partner-dashboard.ts';
import { partnerWelcomeDiscount } from '../referral/partner-perks.ts';
import { siteOrigin } from '../seo.ts';

import { flyerPath } from './config.ts';
import {
  fillPartnerMessage,
  hasKitDownloads,
  partnerKit,
  partnerMessageTemplates,
  type PartnerKit,
} from './kit.ts';
import { qrDownloads, qrSvg } from './qr.ts';

export interface PartnerKitDownloads {
  readonly files: readonly {
    readonly href: string;
    readonly title: string;
    readonly kind: string;
  }[];
  readonly videos: readonly { readonly href: string; readonly title: string }[];
}

/** The files and video links, or null when the kit lists none. */
export function presentKitDownloads(
  kit: PartnerKit = partnerKit,
  copy = partnerDashboardCopy.kit,
): PartnerKitDownloads | null {
  if (!hasKitDownloads(kit)) return null;
  return {
    files: kit.files.map((file) => ({
      href: `/${file.path}`,
      title: file.title,
      kind: copy.fileKind[file.kind],
    })),
    videos: kit.videos.map((video) => ({
      href: video.url,
      title: video.title,
    })),
  };
}

/**
 * The asset kit for an authenticated dashboard or flyer. Only a partner whose
 * link credits signups gets one: a paused partner's link redirects without
 * attributing, so a QR code, flyer or message for it would mislead.
 */
export function presentPartnerKit(
  row: Pick<
    PartnerDashboardRow,
    'status' | 'active_code' | 'code' | 'partner_type'
  >,
  bearer: string,
  referralEnabled: boolean,
  kit: PartnerKit = partnerKit,
  templates = partnerMessageTemplates,
  copy = partnerDashboardCopy,
) {
  if (row.status !== 'active' || !row.active_code) return null;
  const link = new URL(`/r/${row.code}`, siteOrigin).href;
  const flyer = new URL(flyerPath, siteOrigin);
  flyer.searchParams.set('t', bearer);
  const downloads = qrDownloads(link);
  return {
    link,
    code: row.code,
    qr: qrSvg(link, copy.kit.qrLabel(link)),
    qrPng: downloads.png,
    qrSvg: downloads.svg,
    qrFileName: `valstara-${row.code.toLowerCase()}-qr`,
    flyerHref: `${flyer.pathname}${flyer.search}`,
    messages: templates.map((template) => ({
      id: template.id,
      title: template.title,
      body: fillPartnerMessage(template, { code: row.code, link }),
    })),
    perk: referralEnabled
      ? copy.flyer.perk(
          // The floor at a count of zero, never the current value: the
          // friend's discount is fixed at their own signup, and a printed
          // flyer outlives the stage it was printed at (D-069 Q1, option C).
          partnerWelcomeDiscount(0, row.partner_type),
        )
      : null,
    downloads: presentKitDownloads(kit, copy.kit),
  };
}

export type PartnerKitView = NonNullable<ReturnType<typeof presentPartnerKit>>;
