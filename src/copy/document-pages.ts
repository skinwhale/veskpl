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
    // E4-09 item 17: the closing and draw dates, outside the hashed article,
    // each shown only once its setting is set.
    closes: (date: string, time: string) =>
      `Entries close 24 hours before launch, on ${date} at ${time} UTC.`,
    draw: (date: string, time: string) =>
      `The draw is on ${date} at ${time} UTC.`,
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
