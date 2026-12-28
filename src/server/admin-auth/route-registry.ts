export type AdminHttpMethod = 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT';

export type AdminRouteMethod =
  | { readonly method: 'GET'; readonly audit: 'read-only' | 'required' }
  | {
      readonly method: Exclude<AdminHttpMethod, 'GET'>;
      readonly audit: 'required';
    };

export interface AdminRouteRegistration {
  readonly source: string;
  readonly pathname: string;
  readonly methods: readonly AdminRouteMethod[];
}

export function defineAdminRouteRegistry(
  routes: readonly AdminRouteRegistration[],
): readonly AdminRouteRegistration[] {
  const sources = new Set<string>();
  const methodPaths = new Set<string>();

  for (const route of routes) {
    if (!route.pathname.startsWith('/api/admin/')) {
      throw new Error(
        `Admin route is outside the protected prefix: ${route.pathname}`,
      );
    }
    if (sources.has(route.source)) {
      throw new Error(`Duplicate admin route source: ${route.source}`);
    }
    sources.add(route.source);

    for (const registration of route.methods) {
      const key = `${registration.method} ${route.pathname}`;
      if (methodPaths.has(key)) {
        throw new Error(`Duplicate admin route registration: ${key}`);
      }
      methodPaths.add(key);
    }
  }

  return Object.freeze([...routes]);
}

// Tickets that add an admin endpoint add its source, request path and methods
// here in the same change. The generated test reconciles this registry with
// src/pages/api/admin, then exercises every entry through the prefix middleware.
export const adminRouteRegistry = defineAdminRouteRegistry([
  {
    source: 'src/pages/api/admin/export.csv.ts',
    pathname: '/api/admin/export.csv',
    methods: [{ method: 'GET', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/draw.ts',
    pathname: '/api/admin/draw',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  // E4-09 item 19: the activity check and the winner process.
  {
    source: 'src/pages/api/admin/giveaway/activity-check.ts',
    pathname: '/api/admin/giveaway/activity-check',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/giveaway/entries/[id]/review.ts',
    pathname: '/api/admin/giveaway/entries/:id/review',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/giveaway/awards/[id]/check.ts',
    pathname: '/api/admin/giveaway/awards/:id/check',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/giveaway/awards/[id]/replace.ts',
    pathname: '/api/admin/giveaway/awards/:id/replace',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  // E8-03 (D-263 item 3): the activity-check import and the winner view.
  {
    source: 'src/pages/api/admin/giveaway/activity-import.ts',
    pathname: '/api/admin/giveaway/activity-import',
    methods: [
      { method: 'GET', audit: 'read-only' },
      { method: 'POST', audit: 'required' },
    ],
  },
  {
    source: 'src/pages/api/admin/giveaway/awards/[id]/index.ts',
    pathname: '/api/admin/giveaway/awards/:id',
    methods: [{ method: 'GET', audit: 'read-only' }],
  },
  {
    source: 'src/pages/api/admin/giveaway/awards/[id]/x-post.ts',
    pathname: '/api/admin/giveaway/awards/:id/x-post',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/fraud.ts',
    pathname: '/api/admin/fraud',
    methods: [{ method: 'GET', audit: 'read-only' }],
  },
  {
    source: 'src/pages/api/admin/health.ts',
    pathname: '/api/admin/health',
    methods: [{ method: 'GET', audit: 'read-only' }],
  },
  {
    source: 'src/pages/api/admin/fraud/[id].ts',
    pathname: '/api/admin/fraud/:id',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/referrals/void.ts',
    pathname: '/api/admin/referrals/void',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/referrals/unvoid.ts',
    pathname: '/api/admin/referrals/unvoid',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  // E8-01: the member lookup reads one member, and every lookup is audited.
  {
    source: 'src/pages/api/admin/members/lookup.ts',
    pathname: '/api/admin/members/lookup',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  // E11.7-06: the partner review, contract and lifecycle commands. The two
  // reads are audited too (D-052 Q4d), so every method is `required`.
  {
    source: 'src/pages/api/admin/partners/index.ts',
    pathname: '/api/admin/partners',
    methods: [{ method: 'GET', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/partners/export.csv.ts',
    pathname: '/api/admin/partners/export.csv',
    methods: [{ method: 'GET', audit: 'required' }],
  },
  // E11.7-16: partners announce.
  {
    source: 'src/pages/api/admin/partners/announce.ts',
    pathname: '/api/admin/partners/announce',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/partners/[id].ts',
    pathname: '/api/admin/partners/:id',
    methods: [{ method: 'GET', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/partners/[id]/approve.ts',
    pathname: '/api/admin/partners/:id/approve',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/partners/[id]/signup-link.ts',
    pathname: '/api/admin/partners/:id/signup-link',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/partners/[id]/code.ts',
    pathname: '/api/admin/partners/:id/code',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/partners/[id]/reject.ts',
    pathname: '/api/admin/partners/:id/reject',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/partners/[id]/contract-sent.ts',
    pathname: '/api/admin/partners/:id/contract-sent',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/partners/[id]/contract-signed.ts',
    pathname: '/api/admin/partners/:id/contract-signed',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/partners/[id]/pause.ts',
    pathname: '/api/admin/partners/:id/pause',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/partners/[id]/terminate.ts',
    pathname: '/api/admin/partners/:id/terminate',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/partners/[id]/reactivate.ts',
    pathname: '/api/admin/partners/:id/reactivate',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/partners/[id]/type.ts',
    pathname: '/api/admin/partners/:id/type',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  {
    source: 'src/pages/api/admin/partners/[id]/note.ts',
    pathname: '/api/admin/partners/:id/note',
    methods: [{ method: 'POST', audit: 'required' }],
  },
  // E11.8-02: the per-platform signup report; every run is audited.
  {
    source: 'src/pages/api/admin/reports/sources.ts',
    pathname: '/api/admin/reports/sources',
    methods: [{ method: 'GET', audit: 'required' }],
  },
]);
