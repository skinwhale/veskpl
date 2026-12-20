// Swedish copy from docs/translations/sv/copy/landing.md.

import type { RulesRevision } from '../../../server/giveaway/rules.ts';

export const landingCopy = {
  meta: {
    title: 'Gå med i Valstaras väntelista',
    description:
      'Gå med i väntelistan för Valstara, som säljer digitala varor direkt.',
  },
  hero: {
    headingWithoutOffers: 'Abonnemang och AI-verktyg till lägre pris',
    note: 'Gratis att gå med. Du behöver inget betalkort.',
  },
  // FOUNDER-INPUT P-010
  countdown: {
    days: 'Dagar',
    hours: 'Timmar',
    minutes: 'Minuter',
    seconds: 'Sekunder',
    live: 'Velskins är live',
    launchingOn: (date: string) => `Lansering den ${date}`,
  },
  form: {
    label: 'E-postadress',
    placeholder: 'du@example.com',
    submit: 'Gå med i väntelistan',
  },
  paused: {
    heading: 'Anmälningarna är pausade',
    body: 'Vi tar inte emot nya anmälningar just nu. Titta in igen om en stund. Väntelistan öppnar snart igen.',
  },
  how: {
    heading: 'Gå med i två steg.',
    headingLine: 'Dela sedan din länk och få belöningar.',
    headingLineWithoutReferrals: 'Håll sedan utkik efter vårt mejl.',
    steps: ['Ange din e-postadress', 'Bekräfta din e-postadress'],
    joinLine: 'Det är gratis att gå med. Inget betalkort och inget lösenord.',
    confirmLine: 'Klicka på länken i vårt mejl för att bekräfta din plats.',
    illustration: {
      join: 'Gå med',
      confirmSubject: 'Bekräfta din plats',
      confirmSender: 'Valstaras väntelista',
      confirm: 'Bekräfta',
    },
  },
  rewards: {
    heading: 'Belöningar för medlemmar.',
    prize: (
      rules: Pick<RulesRevision, 'prizeCount' | 'prizeApproxRetailValueEur'>,
    ) =>
      `${rules.prizeCount} ${rules.prizeCount === 1 ? 'paket värt' : 'paket värda'} cirka ${rules.prizeApproxRetailValueEur.toLocaleString('sv-SE')}\u00a0€ vardera`,
    draw: (date: string) => `Dragning den ${date}`,
    legacyEntries:
      '1 lott när du bekräftar, och 1 till för varje vän som bekräftar.',
    legacyOwnEntry: '1 lott när du bekräftar.',
    legacyOwnEntryCondition:
      'Medlemmar som gick med när åldersgränsen var 13+ behöver också ha tackat ja till utlottningen.',
    legacyFriendEntryCondition:
      'Vänner som gick med när åldersgränsen var 13+ behöver ha tackat ja till utlottningen senast när de bekräftar.',
    optInEntry:
      'Bekräfta din e-postadress och kryssa i den separata rutan för utlottningen för att få 1 lott.',
    friendOptInRequired:
      'Få 1 lott till för varje vän som bekräftar och som har tackat ja till utlottningen senast vid bekräftelsen.',
    friendOptInOptional:
      'Få 1 lott till för varje vän som bekräftar. Det är frivilligt för din vän att tacka ja till utlottningen.',
    freeEntry: 'Inget köp krävs',
    age: 'Från 18 år',
    rulesLink: 'Läs reglerna för utlottningen',
    verifiedOnly:
      'En värvning räknas när din vän har bekräftat sin e-postadress.',
    leaderboardLink: 'Se topplistan',
  },
  faq: {
    heading: 'Frågor innan du går med',
    line: 'Hittar du inte svaret? Mejla oss. Vi läser varje meddelande.',
    emailAction: 'Mejla kundtjänst',
    questions: {
      launch: 'När öppnar Valstara?',
      giveaway: 'Hur fungerar utlottningen?',
      cost: 'Vad kostar det att gå med?',
      email: 'Vad gör ni med min e-postadress?',
      leave: 'Kan jag lämna väntelistan?',
    },
    answers: {
      launch: (month: string) =>
        `Den officiella lanseringen sker i ${month}. Gå med i väntelistan så mejlar vi dig när butiken öppnar.`,
      giveaway: (entry: string, prizeCount: number, valueEur: number) =>
        `${entry} Det finns ${prizeCount} vinster, och varje vinst är ett paket digitala varor värt cirka ${valueEur.toLocaleString('sv-SE')}\u00a0€. Inget köp krävs, du måste vara 18 år eller äldre, och det är en vinst per person. Se reglerna för utlottningen.`,
      cost: 'Ingenting. Det är gratis att gå med i väntelistan, och du behöver inget betalkort.',
      email:
        'Vi sparar den för att hantera din plats på väntelistan och skicka din bekräftelselänk och nyheter om lanseringen. Våra e-postleverantörer behandlar den för att leverera de mejlen. Vår integritetspolicy förklarar hur vi använder och sparar den.',
      leave:
        'Ja. Varje mejl vi skickar har en länk där du avregistrerar dig med ett klick.',
    },
  },
  final: {
    headingWithoutOffers: 'Gå med i Valstaras väntelista',
    launch: (month: string) =>
      `Vi öppnar för alla i ${month}. Gå med så mejlar vi dig.`,
  },
} as const;
