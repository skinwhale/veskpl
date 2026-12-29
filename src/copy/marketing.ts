/** Version of the wording displayed wherever marketing consent is requested. */
export const marketingOptInCopy = {
  version: 'v4',
  // Founder, 2026-12-29.
  wording:
    'Yes, email me weekly updates and product news from Velskins. Unsubscribe anytime.',
} as const;

/** Stored consent records refer to the wording by version. */
export const marketingOptInWordingByVersion = {
  v4: marketingOptInCopy.wording,
} as const;

export type MarketingOptInVersion = keyof typeof marketingOptInWordingByVersion;

/**
 * The versions a form may submit. When the wording changes, the previous
 * version stays accepted, so a form left open across a wording deployment
 * still submits.
 */
export const marketingOptInAcceptedVersions = [
  'v4',
] as const satisfies readonly MarketingOptInVersion[];
