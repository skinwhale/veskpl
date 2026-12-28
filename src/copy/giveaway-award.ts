// FOUNDER-INPUT P-050: stand-in wording for the winner's read-only status
// page (E4-09 item 20). The founder decides what the winner sees, whether
// the site collects anything from them (it collects nothing) and how the
// founder contacts them (PL-OQ-06 f).
export const giveawayAwardCopy = {
  meta: {
    title: 'Giveaway 1 prize',
    description: 'The status of your Velskins Giveaway 1 prize.',
  },
  heading: 'Your Giveaway 1 prize',
  unavailable:
    'This prize link is not available. Please check the link in your email.',
  notified:
    'You were drawn as a Giveaway 1 winner. Velskins will contact you to check your identity. There is nothing to do on this page.',
  confirmed:
    'Your identity is confirmed. Velskins sends the prize as a Steam trade once the hold in the rules has ended.',
  delivered: 'Your prize has been sent.',
  replaced:
    'This prize has passed to a new draw under the published rules.',
} as const;
