/** Version of the wording displayed wherever marketing consent is requested. */
export const marketingOptInCopy = {
  version: 'v4',
  // FOUNDER-INPUT P-017
  wording: 'Placeholder: marketing e-mail consent wording to come.',
} as const;

/** Historical consent records refer to the wording by version. */
export const marketingOptInWordingByVersion = {
  v1: 'Yes, email me weekly updates and product news from Valstara. I can switch this off at any time.',
  v2: "Yes, email me weekly updates and product news from Valstara. I'm 16 or over, and I can switch this off at any time.",
  // Founder, 2026-12-03.
  v3: 'Yes, email me weekly updates and product news from Valstara. Unsubscribe anytime.',
  v4: marketingOptInCopy.wording,
} as const;

export type MarketingOptInVersion = keyof typeof marketingOptInWordingByVersion;

/**
 * The versions a form may submit. A retained version stays accepted, so a
 * form left open across a wording deployment still submits.
 */
export const marketingOptInAcceptedVersions = [
  'v1',
  'v3',
  'v4',
] as const satisfies readonly MarketingOptInVersion[];
