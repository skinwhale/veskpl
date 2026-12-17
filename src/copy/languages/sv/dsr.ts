// Swedish copy from docs/translations/sv/copy/dsr.md.

export const dsrCopy = {
  title: 'Dina uppgifter',
  description:
    'Be om en kopia av dina uppgifter eller radera din registrering på väntelistan.',
  export: {
    heading: 'Ladda ner dina uppgifter',
    body: 'Bekräfta för att ladda ner de uppgifter vi har om din registrering på väntelistan.',
    button: 'Ladda ner mina uppgifter',
    subject: 'Din länk för att ladda ner dina uppgifter',
    preheader: 'Bekräfta din begäran om att ladda ner dina uppgifter.',
  },
  delete: {
    heading: 'Radera dina uppgifter',
    body: 'Bekräfta för att stoppa behandlingen av din registrering på väntelistan och begära radering. Integritetspolicyn förklarar vilka uppgifter om vinsttilldelning, säkerhetskopior och leveransloggar vi sparar.',
    button: 'Begär radering',
    subject: 'Bekräfta din begäran om radering',
    preheader:
      'Bekräfta din begäran om att radera din registrering på väntelistan.',
  },
  emailBody:
    'Använd den här länken för att bekräfta din begäran. Den gäller i 24 timmar. Om du inte har gjort den här begäran behöver du inte göra något.',
  accepted:
    'Om den här adressen är registrerad på väntelistan mejlar vi en bekräftelselänk.',
  pending:
    'Om din begäran om radering har bekräftats har behandlingen stoppats och raderingen pågår.',
  exportUsed:
    'Den här länken har redan använts. Be om en ny länk om du behöver en ny kopia.',
  invalid:
    'Den här länken går inte att använda. Be om en ny länk med din e-postadress.',
  unavailable: 'Vi kan inte slutföra begäran just nu. Försök igen om en stund.',
  rateLimited: 'För många försök. Försök igen om 15 minuter.',
  challengeFailed: 'Det gick inte igenom. Försök igen.',
  request: 'Mejla mig en bekräftelselänk',
  email: 'E-postadress',
  noJavaScript: 'Slå på JavaScript för att be om en bekräftelselänk.',
  privacy: 'Läs integritetspolicyn',
} as const;
