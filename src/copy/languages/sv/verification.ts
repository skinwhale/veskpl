// Swedish copy from docs/translations/sv/copy/verification.md.

export const verificationCopy = {
  confirm: {
    body: 'Bekräfta din e-postadress',
    next: 'Sedan visar vi din plats och din värvningslänk.',
    submit: 'Bekräfta e-postadressen',
  },
  complete: 'Din e-postadress är bekräftad.',
  completeNext:
    'Din plats är bekräftad. Dela din länk för att få belöningar för värvningar.',
  completeNextNoReferral: 'Din plats är bekräftad.',
  invalid: 'Den här bekräftelselänken går inte att använda.',
  invalidHeading: 'Be om en ny länk',
  meta: {
    description: 'Bekräfta e-postadressen du angav för Valstaras väntelista.',
    title: 'Bekräfta din e-postadress',
  },
  referral: {
    label: 'Din värvningslänk',
    link: 'Dela din värvningslänk',
    linkLabel: 'Värvningslänk',
    copy: 'Kopiera länken',
    copied: 'Länken är kopierad.',
    copyFailed: 'Markera och kopiera länken själv i stället.',
    share: 'Dela länken',
  },
  resend: {
    emailLabel: 'E-postadress',
    javaScriptRequired:
      'JavaScript krävs för att göra säkerhetskontrollen och be om en ny länk.',
    submit: 'Be om en ny länk',
  },
  status: {
    label: 'Din status på väntelistan',
    link: 'Visa din status',
  },
} as const;
