// Swedish copy from docs/translations/sv/copy/signup.md.

import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';

export const signupCopy = {
  pending: 'Tack. Om det finns ett nästa steg får du det via e-post.',
  referralUnavailable: 'Den här värvningskoden kunde inte användas.',
  paused:
    'Vi tar inte emot nya anmälningar just nu. Titta in igen om en stund. Väntelistan öppnar snart igen.',
  invalidInput: 'Ange en giltig e-postadress.',
  invalidEmail: 'Ange en giltig e-postadress.',
  blockedDomain:
    'Använd en permanent e-postadress för att gå med i väntelistan.',
  challengeFailed: 'Vi kunde inte bekräfta begäran. Försök igen.',
  rateLimited: 'För många försök. Försök igen om några minuter.',
  rateLimitedWait: (minutes: number) =>
    `För många försök. Försök igen om ${minutes} ${minutes === 1 ? 'minut' : 'minuter'}.`,
  unavailable:
    'Vi kan inte ta emot anmälningar just nu. Försök igen om några minuter.',
  internal: 'Något gick fel. Försök igen om några minuter.',
  formChanged:
    'Formuläret har ändrats sedan du öppnade det. Ladda om sidan för att se det aktuella formuläret och gå sedan med igen.',
} as const;

export const signupFormCopy = {
  javaScriptRequired:
    'JavaScript krävs för att göra säkerhetskontrollen och gå med i väntelistan.',
  challengePending: 'Säkerhetskontrollen pågår…',
  challengeUnavailable:
    'Vi kunde inte slutföra säkerhetskontrollen. Försök igen.',
  submitting: 'Vi lägger till dig på väntelistan…',
  connection:
    'Vi kunde inte nå väntelistan just nu. Kontrollera din anslutning och försök igen.',
  emailRequired: 'Ange din e-postadress.',
  referralToggle: 'Har du en värvningskod?',
  referralLabel: 'Värvningskod',
  marketing: marketingOptInCopy,
  giveawayAgeStatement:
    'Utlottningen är för personer som är 18 år eller äldre.',
  ageThirteen: {
    ageStatement: 'Öppen för personer från 13 år.',
    marketing: marketingOptInSixteenCopy,
    giveawayOptIn: 'Jag är 18 år eller äldre, anmäl mig till utlottningen',
  },
  freeEntryDisclosure: 'Inget köp krävs.',
  giveawayRulesLink: 'Läs reglerna för utlottningen',
  giveawayRulesLinkEnd: '.',
  successHeading: 'Kolla din inkorg',
  successStep:
    'Om du får ett mejl från Valstara, öppna det och klicka på länken för att bekräfta din adress. Inget räknas förrän du har gjort det.',
  differentAddress: 'Använd en annan adress',
  resendLink: 'Skicka länken igen',
  barLabel: 'Gå med i väntelistan',
  barEmailLabel: 'E-postadress',
  barClose: 'Stäng',
  barConfirmation: 'Kolla din inkorg.',
} as const;
