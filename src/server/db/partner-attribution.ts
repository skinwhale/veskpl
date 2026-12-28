import {
  confirmedReferralCredit,
  isVerifiedMember,
} from './verified-member.ts';
import type { DatabaseConnection } from './pool.ts';

interface CodeOwner {
  readonly referrer_id: string;
  readonly owner_kind: 'member' | 'partner';
}

interface LivePartner {
  readonly id: string;
  readonly partner_type: string;
}

interface PartnerWork {
  readonly partner_id: string;
  readonly referrer_id: string;
}

interface RetroactiveEdge extends PartnerWork {
  readonly id: string;
  readonly referred_id: string;
}

const eligiblePartner = `
  p.status = 'active' AND p.personal_data_purged_at IS NULL
  AND ${isVerifiedMember('s')}
`;

const partnerCode = `
  JOIN referral_code c ON c.owner_kind = 'partner' AND c.owner_id = p.id
`;

const retroactiveEdges = `
  FROM referral_edge e
  JOIN subscriber friend ON friend.id = e.referred_id
  JOIN subscriber s ON s.id = e.referrer_id
  JOIN partner p ON p.steam_id64 = s.steam_id64
  ${partnerCode}
  WHERE ${eligiblePartner} AND c.active
    AND e.partner_id IS NULL AND ${confirmedReferralCredit('e', 'friend')}
    AND EXISTS (
      SELECT 1 FROM audit_log approval
      WHERE approval.subject_type = 'partner' AND approval.action = 'partner.approved'
        AND approval.subject_id = p.id::text
        AND friend.created_at < (approval.detail #>> '{after,status_changed_at}')::timestamptz
    )
`;

export function createPartnerAttributionRepository(db: DatabaseConnection) {
  return {
    findCodeOwner(code: string) {
      return db.readOne<CodeOwner>({
        text: `
          SELECT c.owner_kind, s.id AS referrer_id
          FROM referral_code c
          LEFT JOIN partner p ON c.owner_kind = 'partner' AND c.owner_id = p.id
          JOIN subscriber s ON (c.owner_kind = 'member' AND s.id = c.owner_id)
            OR s.steam_id64 = p.steam_id64
          WHERE c.code = $1 AND c.active AND (
            (c.owner_kind = 'member' AND s.status NOT IN ('erasure_pending', 'erased'))
            OR (c.owner_kind = 'partner' AND ${eligiblePartner})
          )
        `,
        values: [code],
      });
    },

    findLivePartner(referrerId: string, code: string | null) {
      return db.readOne<LivePartner>({
        text: `
          SELECT p.id, p.partner_type
          FROM partner p JOIN subscriber s ON s.steam_id64 = p.steam_id64
          ${partnerCode}
          WHERE s.id = $1 AND ${eligiblePartner}
            AND c.active AND ($2::text IS NULL OR c.code = $2)
        `,
        values: [referrerId, code],
      });
    },

    findLiveShortCode(code: string) {
      return db.readOne<{ code: string }>({
        text: `
          SELECT c.code
          FROM partner p JOIN subscriber s ON s.steam_id64 = p.steam_id64
          ${partnerCode}
          WHERE c.code = $1 AND c.active AND ${eligiblePartner}
        `,
        values: [code],
      });
    },

    findDeferredPartners(limit: number) {
      return db.list<PartnerWork>(
        {
          text: `
          SELECT p.id AS partner_id, s.id AS referrer_id
          FROM partner p JOIN subscriber s ON s.steam_id64 = p.steam_id64
          ${partnerCode}
          WHERE ${eligiblePartner} AND NOT c.active
          ORDER BY p.id
        `,
        },
        limit,
      );
    },

    async setCodeActive(partnerId: string, active: boolean) {
      await db.readOne({
        text: 'SELECT set_partner_code_active($1, $2)',
        values: [partnerId, active],
      });
    },

    findRetroactiveEdges(limit: number) {
      return db.list<RetroactiveEdge>(
        {
          text: `
          SELECT e.id, e.referred_id, e.referrer_id, p.id AS partner_id
          ${retroactiveEdges}
          ORDER BY e.id
        `,
        },
        limit,
      );
    },

    lockRetroactiveEdge(edgeId: string, partnerId: string) {
      return db.readOne<{ id: string }>({
        text: `
          SELECT e.id
          ${retroactiveEdges}
          AND e.id = $1 AND p.id = $2
          FOR UPDATE OF e FOR SHARE OF p
        `,
        values: [edgeId, partnerId],
      });
    },

    attributeRetroactively(edgeId: string, partnerId: string) {
      return db.execute({
        text: `
          UPDATE referral_edge SET partner_id = $2, attribution_method = 'retroactive'
          WHERE id = $1 AND partner_id IS NULL AND state = 'confirmed' AND voided_at IS NULL
        `,
        values: [edgeId, partnerId],
      });
    },
  };
}
