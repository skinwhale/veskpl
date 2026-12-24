export const verificationCopy = {
  confirm: {
    body: 'Confirm your email address',
    next: 'Next, we will show your place and referral link.',
    submit: 'Confirm email address',
    pending: 'Confirming your e-mail address…',
  },
  complete: 'Your email address is verified.',
  completeNext:
    'Your place is confirmed. Share your link to earn referral rewards.',
  completeNextNoReferral: 'Your place is confirmed.',
  invalid: 'This verification link is not available.',
  invalidHeading: 'Request a new link',
  meta: {
    description: 'Confirm your Velskins waitlist e-mail address.',
    title: 'Verify your email',
  },
  referral: {
    label: 'Your referral link',
    link: 'Share your referral link',
    linkLabel: 'Referral link',
    copy: 'Copy link',
    copied: 'Link copied.',
    copyFailed: 'Select and copy the link instead.',
    share: 'Share link',
  },
  resend: {
    javaScriptRequired:
      'JavaScript is required to complete the security check and request a new link.',
  },
  requestLink: 'Go to the waitlist to request a new link',
} as const;
