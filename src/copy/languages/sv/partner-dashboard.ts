// Swedish copy from docs/translations/sv/copy/partner-dashboard.md.

import { referralLadderCopy } from './referral-ladder.ts';

export const partnerDashboardCopy = {
  title: 'Partnerpanel',
  count: (count: number) => count.toLocaleString('sv-SE'),
  description:
    'Se dina värvningar, villkor och inställningar i Valstaras partnerprogram.',
  recoveryLink: 'Skicka en ny länk till mig',
  invalid:
    'Den här länken till partnerpanelen är inte tillgänglig. Be om en ny med den e-postadress som hör till ditt partnerskap.',
  paused: 'Partnerprogrammet är pausat.',
  unavailable:
    'Vi kan inte öppna partnerpanelen just nu. Försök igen om några minuter.',
  invalidSettings:
    'Det här formuläret för inställningar har gått ut. Öppna länken till din partnerpanel igen för att få ett nytt formulär.',
  limitedSettings:
    'För många försök. Vänta några minuter och öppna sedan länken till din partnerpanel igen.',
  badName:
    'Ange ett visningsnamn på högst 200 tecken för att visa ditt namn. Skriv inga e-postadresser eller IP-adresser.',
  saved: 'Dina partnerinställningar är sparade.',
  sharing: {
    heading: 'Din värvningslänk och kod',
    link: 'Värvningslänk',
    code: 'Värvningskod',
    paused:
      'Din partnerlänk är pausad och räknar inga nya anmälningar till dig så länge ditt partnerskap är pausat.',
    inactive: 'Din partnerlänk kan inte användas för nya värvningar just nu.',
  },
  stats: {
    heading: 'Dina värvningar',
    confirmed: 'Bekräftade',
    pending: 'Väntar på bekräftelse',
    voided: 'Ogiltigförklarade',
    weekly: 'Bekräftade anmälningar per vecka',
    week: 'Veckans början (UTC)',
    signups: 'Anmälningar',
    noWeeks: 'Du har inga bekräftade anmälningar än.',
    survey: 'Enkätkategorier bland bekräftade värvningar',
    category: 'Kategori',
    responses: 'Svar',
  },
  leaderboard: {
    heading: 'Partnertopplista',
    rank: 'Placering',
    partner: 'Partner',
    confirmed: 'Bekräftade anmälningar',
    genericName: 'Partner',
    asOf: 'Läge per',
    ownRank: 'Din placering',
    unranked: 'Du har ingen placering i den här sammanställningen.',
    empty: 'Den här sammanställningen innehåller inga placeringar för partner.',
    unavailable: 'Topplistan är inte tillgänglig just nu.',
  },
  rewards: {
    heading: 'Dina belöningar för värvningar',
    welcome: (discount: number) =>
      `Vänner som du värvar nu får ${discount}\u00a0% rabatt på sin första beställning.`,
  },
  terms: {
    heading: 'Dina partnervillkor',
    commission:
      'Du får 10 % av ordervärdet på alla produkter från kunder som du värvar under kampanjen före lanseringen. Satsen gäller deras beställningar från den tidiga tillgången fram till ett år efter den officiella lanseringen.',
    level: 'Provisionen har en nivå och gäller kunder som du värvar direkt.',
    lock: 'Din sats som tidig partner är låst under det året.',
    timing:
      'Provisionen börjar med kvalificerade beställningar under den tidiga tillgången, från och med den 12 september 2027.',
    date: 'Avtal undertecknat',
    version: 'Avtalsversion',
  },
  settings: {
    heading: 'Inställningar',
    displayName: 'Visningsnamn',
    nameDisclosure:
      'Om du sparar ett visningsnamn kan andra partner se dina initialer på topplistan. De ser hela ditt visningsnamn bara om du väljer att dela det. Töm namnet och spara för att dölja båda.',
    confirmName: 'Använd det här namnet när jag delar på topplistan',
    showOnLeaderboard: 'Visa mitt visningsnamn på partnertopplistan',
    nonessentialMail: 'Skicka frivilliga mejl från partnerprogrammet till mig',
    save: 'Spara inställningarna',
  },
  recovery: {
    title: 'Be om en ny länk till partnerpanelen',
    description:
      'Be om en ny länk som ersätter din privata länk till Valstaras partnerpanel.',
    line: 'Ange den e-postadress som du använde för ditt partnerskap.',
    address: 'E-postadress',
    submit: 'Skicka en ny länk till mig',
    accepted:
      'Om vi hittar ett giltigt partnerskap med din adress mejlar vi dig en ny länk till partnerpanelen.',
    challenge: 'Vi kunde inte bekräfta begäran. Försök igen.',
    invalid: 'Ange en giltig e-postadress.',
    limited: 'För många förfrågningar. Försök igen om några minuter.',
    unavailable:
      'Vi kan inte ta emot förfrågningar om nya länkar just nu. Försök igen om några minuter.',
  },
  kit: {
    heading: 'Ditt materialpaket',
    line: 'Dela din länk med en QR-kod, ett utskrivet flygblad eller ett färdigt meddelande. Alla innehåller din egen länk och kod.',
    qrHeading: 'QR-kod',
    qrLabel: (link: string) => `QR-kod för ${link}`,
    downloadPng: 'Ladda ner QR-koden som PNG',
    downloadSvg: 'Ladda ner QR-koden som SVG',
    flyerHeading: 'Flygblad att skriva ut',
    flyerLine:
      'Ett flygblad på en sida med din QR-kod, din kod och ditt välkomsterbjudande, för papper i A4 eller US Letter.',
    flyerAction: 'Öppna ditt flygblad för utskrift',
    messagesHeading: 'Meddelandemallar',
    messagesLine:
      'Kopiera ett meddelande och publicera det där du delar. Din länk och kod är redan ifyllda.',
    downloadsHeading: 'Filer och videor',
    fileKind: {
      image: 'Bild',
      pdf: 'PDF',
    },
    video: 'Video',
  },
  flyer: {
    title: 'Partnerflygblad',
    description: 'Skriv ut ditt partnerflygblad från Valstara.',
    heading: 'Gå med i Valstaras väntelista',
    line: 'Valstara säljer digitala varor direkt, med Trippelgarantin i ryggen.',
    scan: 'Skanna koden eller besök',
    code: 'Värvningskod',
    perk: (percent: number) =>
      `Anmäl dig med den här koden och bekräfta din e-postadress, så får du tidig tillgång och minst ${percent}\u00a0% rabatt på din första beställning. ${referralLadderCopy.earlyAccessOpens}`,
    printHeading: 'Skriv ut flygbladet',
    printLine:
      'Skriv ut den här sidan på papper i A4 eller US Letter. Flygbladet ryms på en sida, och inget annat på sidan skrivs ut.',
    back: 'Tillbaka till partnerpanelen',
  },
  welcome: {
    subject: 'Ditt partnerskap med Valstara är aktivt',
    preheader: 'Din partnerpanel, länk, kod och ditt materialpaket.',
    firstLine:
      'Ditt partnerskap med Valstara är aktivt, och nu räknas nya anmälningar via din länk och kod till dig.',
    dashboard:
      'Din privata partnerpanel visar dina bekräftade anmälningar, ditt materialpaket och dina inställningar. Den här länken gäller i 30 dagar, och du kan när som helst be om en ny från partnerpanelen.',
    checklist: 'Tre steg för att komma i gång:',
    steps: [
      '1. Hämta din kod: den står nedan och i din partnerpanel.',
      '2. Dela den en gång: publicera ett meddelande från ditt materialpaket eller skriv ut ditt flygblad.',
      '3. Se din första bekräftade anmälan: den syns i din partnerpanel när din vän har bekräftat sin e-postadress.',
    ],
    kitFiles: 'I din partnerpanel finns också filer och videor att dela.',
    code: (code: string) => `Kod: ${code}`,
    link: (link: string) => `Länk: ${link}`,
    action: 'Öppna din partnerpanel',
    flyer: 'Öppna ditt flygblad för utskrift',
  },
  mail: {
    subject: 'Din nya länk till Valstaras partnerpanel',
    preheader: 'Öppna din privata partnerpanel.',
    body: 'Den här privata länken gäller i 30 dagar. Den ersätter din tidigare länk till partnerpanelen.',
    action: 'Öppna din partnerpanel',
  },
} as const;
