// German copy from docs/translations/de/copy/email.md.

import { layoutCopy } from './layout.ts';

export const emailCopy = {
  senderName: 'Valstara',
  wordmark: layoutCopy.siteName,
  footer: {
    legalLine: layoutCopy.legalLine,
    supportEmail: layoutCopy.supportEmail,
  },
  seed: {
    subject: (marker: string) => `Valstara-Zustelltest ${marker}`,
    text: (marker: string) =>
      `Valstara-Zustelltest ${marker}. Dieses Postfach dient der Überwachung der Zustellung.`,
    broadcastText: (marker: string, url: string) =>
      `Valstara-Rundmailtest ${marker}. Link: ${url}`,
    broadcastHtml: (marker: string, url: string) =>
      `<p>Valstara-Rundmailtest ${marker}.</p><a href="${url}">Valstara</a>`,
  },
  unsubscribe: 'Von E-Mails von Valstara abmelden',
  status: 'Deinen Status auf der Warteliste ansehen',
  referral: 'Dein Einladungslink',
  trust: 'So funktioniert Valstara',
  rules: 'Die Teilnahmebedingungen lesen, die für diese Lose gelten',
  verify: {
    subject: 'Bestätige deine E-Mail-Adresse für Valstara',
    preheader:
      'Bestätige deine E-Mail-Adresse, um dich in die Warteliste einzutragen.',
    firstLine: 'Bestätige deine E-Mail-Adresse für Valstara.',
    body: 'Mit dem Link unten bestätigst du deinen Platz auf der Warteliste.',
    action: 'E-Mail-Adresse bestätigen',
  },
  reminder: {
    subject: 'Erinnerung: Bestätige deine E-Mail-Adresse für Valstara',
    preheader:
      'Bestätige deine Adresse, wenn du dich noch in die Warteliste eintragen möchtest.',
    firstLine: 'Deine E-Mail-Adresse für Valstara ist noch nicht bestätigt.',
    body: 'Nutze den Link unten, wenn du dich noch in die Warteliste eintragen möchtest.',
    action: 'E-Mail-Adresse bestätigen',
  },
  welcome: {
    subject: 'Willkommen auf der Valstara-Warteliste',
    preheader:
      'Dein Statuslink, dein Einladungslink und deine aktuellen Angaben.',
    firstLine: 'Dein Platz auf der Valstara-Warteliste ist bestätigt.',
    body: 'Deine aktuellen Angaben stehen unten. Sie können sich ändern, wenn Empfehlungen bestätigt werden.',
    referredByMember:
      'Du bist dabei, weil dich ein Freund eingeladen hat. Wenn du das auch tun möchtest, ist hier dein eigener Link.',
  },
  milestone: {
    subject: 'Deine Belohnungen für Empfehlungen bei Valstara',
    preheader: 'Deine Gutscheine und dein Vorabzugang, Stand heute.',
    firstLine: 'So stehen deine Belohnungen für Empfehlungen.',
  },
  statusLink: {
    subject: 'Dein Statuslink für die Valstara-Warteliste',
    preheader: 'Dein privater Link zu deinem Status auf der Warteliste.',
    firstLine: 'Hier ist dein privater Statuslink für die Warteliste.',
    body: 'Dieser Link läuft 30 Tage nach seiner Ausstellung ab. Danach kannst du einen neuen anfordern.',
  },
  receipt: {
    subject: 'Deine Teilnahmebestätigung für das Valstara-Gewinnspiel',
    preheader:
      'Deine Lose und die Version der Teilnahmebedingungen, die für sie gilt.',
    firstLine: 'Deine Lose für das Gewinnspiel sind erfasst.',
    count: (entries: number, version: string) =>
      `Du hast ${entries} ${entries === 1 ? 'Los' : 'Lose'} nach der Version ${version} der Teilnahmebedingungen.`,
  },
  winner: {
    subject: 'Antwort nötig zu deinem vorläufigen Gewinn',
    preheader: 'Schließ die Gewinnerprüfung vor Ablauf der Antwortfrist ab.',
    firstLine: 'Du hast im Valstara-Gewinnspiel vorläufig gewonnen.',
    deadline: (date: Date) =>
      `Antworte bis ${date.toISOString()}, um die Gewinnerprüfung nach Abschnitt 9 der Teilnahmebedingungen abzuschließen.`,
    action: 'Auf deinen vorläufigen Gewinn antworten',
  },
  weekly: {
    subject: 'Dein wöchentliches Update zur Valstara-Warteliste',
    preheader: 'Die Rangliste dieser Woche nach bestätigten Empfehlungen.',
    firstLine: 'Hier ist das Update dieser Woche zur Valstara-Warteliste.',
    leaderboardHeading: 'Die besten 10 nach bestätigten Empfehlungen',
    snapshotAsOf: (asOf: string) => `Rangliste, Stand ${asOf}.`,
    empty: 'Auf der Rangliste stehen noch keine bestätigten Empfehlungen.',
    entry: (rank: number, handle: string, count: number) =>
      `${rank}. ${handle}: ${count} bestätigte ${count === 1 ? 'Empfehlung' : 'Empfehlungen'}`,
    noteHeading: 'Eine Nachricht vom Gründer:',
  },
} as const;
