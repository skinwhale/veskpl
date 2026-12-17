// Swedish copy from docs/translations/sv/copy/email.md.

import { layoutCopy } from './layout.ts';

export const emailCopy = {
  senderName: 'Valstara',
  wordmark: layoutCopy.siteName,
  footer: {
    legalLine: layoutCopy.legalLine,
    supportEmail: layoutCopy.supportEmail,
  },
  seed: {
    subject: (marker: string) => `Valstara leveranstest ${marker}`,
    text: (marker: string) =>
      `Valstara leveranstest ${marker}. Den här inkorgen används för att övervaka leveranser.`,
    broadcastText: (marker: string, url: string) =>
      `Valstara utskickstest ${marker}. Länk: ${url}`,
    broadcastHtml: (marker: string, url: string) =>
      `<p>Valstara utskickstest ${marker}.</p><a href="${url}">Valstara</a>`,
  },
  unsubscribe: 'Avregistrera dig från Valstaras mejl',
  status: 'Se din status på väntelistan',
  referral: 'Din värvningslänk',
  trust: 'Så fungerar Valstara',
  rules: 'Läs reglerna för utlottningen som gäller för de här lotterna',
  verify: {
    subject: 'Bekräfta din e-postadress för Valstara',
    preheader: 'Gå med i väntelistan genom att bekräfta din e-postadress.',
    firstLine: 'Bekräfta din e-postadress för Valstara.',
    body: 'Använd länken nedan för att bekräfta din plats på väntelistan.',
    action: 'Bekräfta din e-postadress',
  },
  reminder: {
    subject: 'Påminnelse: bekräfta din e-postadress för Valstara',
    preheader:
      'Om du fortfarande vill gå med i väntelistan behöver du bekräfta din e-postadress.',
    firstLine: 'Din e-postadress för Valstara är ännu inte bekräftad.',
    body: 'Använd länken nedan om du fortfarande vill gå med i väntelistan.',
    action: 'Bekräfta din e-postadress',
  },
  welcome: {
    subject: 'Välkommen till Valstaras väntelista',
    preheader: 'Din statuslänk, din värvningslänk och dina aktuella uppgifter.',
    firstLine: 'Din plats på Valstaras väntelista är bekräftad.',
    body: 'Här nedan ser du dina aktuella uppgifter. De kan ändras när vänner du har värvat bekräftar sina e-postadresser.',
    referredByMember:
      'Du gick med för att en vän bjöd in dig. Om du vill göra detsamma har du din egen länk här.',
  },
  milestone: {
    subject: 'Dina värvningsbelöningar hos Valstara',
    preheader: 'Dina kuponger och din tidiga tillgång, som de ser ut i dag.',
    firstLine: 'Så här ser dina värvningsbelöningar ut just nu.',
  },
  statusLink: {
    subject: 'Din statuslänk för Valstaras väntelista',
    preheader: 'Din privata länk där du ser din status på väntelistan.',
    firstLine: 'Här är din privata statuslänk för väntelistan.',
    body: 'Länken slutar gälla 30 dagar efter att den skapades. Du kan be om en ny när den har slutat gälla.',
  },
  receipt: {
    subject: 'Kvitto på dina lotter i Valstaras utlottning',
    preheader: 'Dina lotter och vilken version av reglerna som gäller för dem.',
    firstLine: 'Dina lotter i utlottningen är registrerade.',
    count: (entries: number, version: string) =>
      `Du har ${entries} ${entries === 1 ? 'lott' : 'lotter'} enligt version ${version} av reglerna.`,
  },
  winner: {
    subject: 'Svar behövs för din preliminära vinst i utlottningen',
    preheader: 'Slutför vinnarkontrollerna innan tiden för att svara går ut.',
    firstLine: 'Du är preliminär vinnare i Valstaras utlottning.',
    deadline: (date: Date) =>
      `Svara senast ${date.toISOString()} för att slutföra vinnarkontrollerna i avsnitt 9 i reglerna för utlottningen.`,
    action: 'Svara om din preliminära vinst',
  },
  weekly: {
    subject: 'Din veckouppdatering från Valstaras väntelista',
    preheader: 'Veckans topplista efter bekräftade värvningar.',
    firstLine: 'Här är veckans uppdatering från Valstaras väntelista.',
    leaderboardHeading: 'Topp 10 efter bekräftade värvningar',
    snapshotAsOf: (asOf: string) => `Topplistan per ${asOf}.`,
    empty: 'Det finns inga bekräftade värvningar på topplistan än.',
    entry: (rank: number, handle: string, count: number) =>
      `${rank}. ${handle}: ${count} ${count === 1 ? 'bekräftad värvning' : 'bekräftade värvningar'}`,
    noteHeading: 'Några rader från grundaren:',
  },
} as const;
