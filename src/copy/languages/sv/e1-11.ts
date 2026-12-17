// Swedish copy from docs/translations/sv/copy/e1-11.md.

export const thinSliceCopy = {
  challengeFailed: 'Vi kunde inte kontrollera den här anmälan. Försök igen.',
  signupTitle: 'Valstaras väntelista',
  signupDescription:
    'Gå med i Valstaras väntelista och bekräfta din e-postadress för att säkra din plats.',
  verifyTitle: 'Bekräfta din e-postadress',
  verifyDescription:
    'Bekräfta e-postadressen du angav för Valstaras väntelista.',
  invalidInput: 'Ange en giltig e-postadress.',
  rateLimited: 'För många försök. Försök igen om några minuter.',
  signupComplete: 'Titta i din inkorg. Där hittar du din bekräftelselänk.',
  signupSubmit: 'Gå med i väntelistan',
  unavailable: 'Väntelistan är tillfälligt otillgänglig. Försök igen snart.',
  verificationComplete: 'Din e-postadress är bekräftad.',
  verificationInvalid: 'Den här bekräftelselänken går inte att använda.',
  verificationSubject: 'Bekräfta din e-postadress för Valstaras väntelista',
  verificationText: (verificationUrl: string) =>
    `Bekräfta din e-postadress för väntelistan: ${verificationUrl}`,
} as const;
