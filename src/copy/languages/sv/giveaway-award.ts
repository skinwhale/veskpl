// Swedish copy from docs/translations/sv/copy/giveaway-award.md.

export const giveawayAwardCopy = {
  meta: {
    title: 'Vinst i utlottningen',
    description: 'Svara om din preliminära vinst i Valstaras utlottning.',
  },
  heading: 'Din vinst i utlottningen',
  unavailable:
    'Den här vinstlänken går inte att använda. Kontrollera länken i ditt mejl.',
  paused: 'Det går inte att svara om vinster just nu. Försök igen senare.',
  challengeFailed: 'Säkerhetskontrollen gick inte igenom. Försök igen.',
  rateLimited: 'För många försök. Försök igen om några minuter.',
  invalidInput: 'Kontrollera ditt svar och försök igen.',
  saved: 'Vi har registrerat ditt svar.',
  replaced:
    'Enligt de publicerade reglerna uppfyller du inte villkoren för den här vinsten.',
  checks: {
    heading: 'Bekräfta att du uppfyller villkoren',
    country: 'Land där du bor (landskod med två bokstäver)',
    age: 'Jag bekräftar att jag är 18 år eller äldre.',
    skill: 'Om du bor i Kanada: vad är (8 × 7) − 6?',
    publicity:
      'Jag godkänner separat att ett foto eller ett omdöme som jag lämnar får användas.',
    submit: 'Skicka mitt svar',
  },
  substitution: {
    heading: 'Välj en ersättning',
    body: 'En produkt i ditt paket är inte tillgänglig. Välj ersättningsvaror så att paketet behåller minst sitt angivna värde enligt ordinarie pris, eller tacka nej till ersättning och få den otillgängliga produktens värde enligt ordinarie pris kontant.',
    replacement: 'Välj de här ersättningsvarorna',
    decline:
      'Jag vill inte ha ersättningsvaror; betala ut den otillgängliga produktens värde enligt ordinarie pris kontant.',
    deadline: (at: Date) =>
      `Välj senast ${at.toISOString()}. Om du inte väljer gäller kontantalternativet.`,
    product: (name: string, cents: number) =>
      `${name}: ${(cents / 100).toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`,
  },
  confirmed: 'Din vinst är bekräftad.',
  cash: 'Vi har registrerat att den här vinsten byts mot kontanter.',
  replacement: 'Vi har registrerat ditt val av ersättning.',
  exhausted: 'Det finns ingen reserv kvar för den här vinsten.',
  javaScriptRequired: 'JavaScript krävs för att göra säkerhetskontrollen.',
} as const;
