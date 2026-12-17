// Swedish copy from docs/translations/sv/copy/member-status.md.

import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';
import { signupFormCopy } from './signup.ts';

export const memberStatusCopy = {
  authenticated: {
    body: 'Den här privata sidan visar uppgifterna på väntelistan som hör till den här länken.',
    confirmedReferrals: 'Bekräftade värvningar',
    entries: 'Lotter i utlottningen',
    giveaway: 'Utlottning',
    notEntered: 'Inte med',
    heading: 'Din status på väntelistan',
    rank: 'Din placering',
    rankUnavailable: 'Ingen placering just nu',
    status: 'Status',
    statusValues: {
      verified: 'Bekräftad',
    },
    wave: 'Din tillgång',
    earlyAccess: 'Tidig tillgång',
    earlyAccessNotYet: 'Inte än',
    wavePending: 'Inte tilldelad än',
  },
  referral: {
    copied: 'Värvningslänken är kopierad.',
    copy: 'Kopiera värvningslänken',
    copyFailed:
      'Det gick inte att kopiera. Markera och kopiera länken själv i stället.',
    heading: 'Din värvningslänk',
    linkLabel: 'Värvningslänk',
    share: 'Dela länken',
  },
  rewards: {
    heading: 'Dina kuponger',
    empty: (threshold: number) =>
      `Inga kuponger än. Din första låses upp vid ${threshold} bekräftade värvningar.`,
  },
  preferences: {
    heading: 'Inställningar',
  },
  survey: {
    heading: 'Uppdatera dina val inför lanseringen',
    submit: 'Spara dina ändrade val',
  },
  marketing: {
    heading: 'Marknadsföringsmejl',
    enabled: 'På',
    disabled: 'Av',
    wording: marketingOptInCopy.wording,
    turnOn: 'Slå på marknadsföringsmejl',
    turnOff: 'Stäng av marknadsföringsmejl',
    saved: 'Ditt val för marknadsföringsmejl är uppdaterat.',
    paused:
      'Den här inställningen går inte att ändra just nu. Försök igen senare.',
    invalidInput: 'Välj ett alternativ för mejl och försök igen.',
    challengeFailed: 'Säkerhetskontrollen gick inte igenom. Försök igen.',
    rateLimited: 'För många försök. Försök igen om några minuter.',
    unavailable:
      'Vi kunde inte spara inställningen just nu. Försök igen senare.',
    javaScriptRequired: 'JavaScript krävs för att göra säkerhetskontrollen.',
    sixteen: {
      wording: marketingOptInSixteenCopy.wording,
      affirmation: 'Jag är 16 år eller äldre',
      required:
        'Bekräfta att du är 16 år eller äldre för att slå på marknadsföringsmejl.',
    },
    grantPaused: 'Marknadsföringsmejl går inte att slå på just nu.',
  },
  giveaway: {
    heading: 'Utlottningen',
    body: 'Du är inte med i utlottningen. Utlottningen är för personer som är 18 år eller äldre.',
    bodyHeld:
      'Du behåller de lotter du redan har. Kryssa i rutan nedan för att få nya lotter. Utlottningen är för personer som är 18 år eller äldre.',
    optIn: signupFormCopy.ageThirteen.giveawayOptIn,
    submit: 'Delta i utlottningen',
    saved: 'Du är med i utlottningen.',
    rulesLink: signupFormCopy.giveawayRulesLink,
    rulesLinkEnd: signupFormCopy.giveawayRulesLinkEnd,
    freeEntry: signupFormCopy.freeEntryDisclosure,
    closed: 'Utlottningen är stängd för nya lotter.',
    paused:
      'Det går inte att gå med i utlottningen just nu. Försök igen senare.',
    invalidInput: 'Kryssa i rutan för att delta i utlottningen.',
    challengeFailed: 'Säkerhetskontrollen gick inte igenom. Försök igen.',
    rateLimited: 'För många försök. Försök igen om några minuter.',
    unavailable: 'Vi kunde inte spara det just nu. Försök igen senare.',
    javaScriptRequired: 'JavaScript krävs för att göra säkerhetskontrollen.',
  },
  dataRights: {
    heading: 'Dina uppgifter',
  },
  leave: {
    heading: 'Lämna väntelistan',
    body: 'Det här stoppar alla mejl från Valstara till den här adressen.',
    submit: 'Lämna väntelistan och stoppa alla mejl',
    saved:
      'Du har lämnat väntelistan. Vi skickar inga fler mejl till den här adressen.',
    invalidInput: 'Den här begäran gick inte att använda.',
    challengeFailed: 'Säkerhetskontrollen gick inte igenom. Försök igen.',
    rateLimited: 'För många försök. Försök igen om några minuter.',
    unavailable: 'Ditt val sparades inte. Försök igen.',
    javaScriptRequired: 'JavaScript krävs för att göra säkerhetskontrollen.',
  },
  left: {
    heading: 'Du har lämnat väntelistan',
    body: 'Vi skickar inga mejl till den här adressen.',
  },
  disabled: {
    body: 'Medlemssidan går inte att öppna just nu. Din plats på väntelistan är oförändrad.',
    heading: 'Medlemssidan är inte tillgänglig',
  },
  meta: {
    description: 'Se din status på Valstaras väntelista.',
    title: 'Din status på väntelistan',
  },
  recovery: {
    body: 'Be om en ny privat länk via e-post.',
    challengeFailed: 'Säkerhetskontrollen gick inte igenom. Försök igen.',
    heading: 'Be om en ny statuslänk',
    javaScriptRequired: 'JavaScript krävs för att göra säkerhetskontrollen.',
    sent: 'Om den här länken kan förnyas får du en ny via e-post.',
    submit: 'Mejla mig en ny länk',
  },
} as const;
