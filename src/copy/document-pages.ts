// Interface strings around the legal and giveaway-rules prose
// (E11.5-09). The prose itself, each page's H1 and its summary line come from
// the page's content file in src/content/ and are never repeated here.
export const documentPagesCopy = {
  eyebrow: {
    legal: 'Legal',
    rules: 'Giveaway rules',
    // E11.7-05: the partner programme page.
    partners: 'Partner programme',
  },
  rules: {
    version: 'Rules version',
    hash: 'SHA-256',
    published: 'Published',
  },
  verification: {
    already: 'Your email address is already verified.',
    expired: 'This verification link has expired.',
  },
  contents: {
    heading: 'On this page',
    label: 'Contents',
  },
} as const;
