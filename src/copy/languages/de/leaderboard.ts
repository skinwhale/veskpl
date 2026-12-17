// German copy from docs/translations/de/copy/leaderboard.md.

const rankLabel = 'Platz';

function confirmedReferralsLabel(count: number): string {
  return `bestätigte ${count === 1 ? 'Empfehlung' : 'Empfehlungen'}`;
}

export const leaderboardCopy = {
  meta: {
    title: 'Valstara-Rangliste der Empfehlungen',
    description:
      'Die anonymisierte Rangliste der Valstara-Warteliste, sortiert nach bestätigten Empfehlungen.',
  },
  heading: 'Rangliste der Empfehlungen',
  introduction:
    'Sortiert nach bestätigten Empfehlungen, höchstens die ersten 10.',
  loading: 'Der neueste Stand der Rangliste wird geladen.',
  empty: 'In diesem Stand gibt es noch keine bestätigten Empfehlungen.',
  paused: 'Die Rangliste ist gerade pausiert.',
  unavailable:
    'Die Rangliste ist gerade nicht verfügbar. Bitte schau bald wieder vorbei.',
  snapshotAsOf: 'Stand vom',
  snapshotAge(seconds: number): string {
    if (seconds < 60) {
      return `Alter des Stands: ${seconds} ${seconds === 1 ? 'Sekunde' : 'Sekunden'}.`;
    }
    const minutes = Math.floor(seconds / 60);
    return `Alter des Stands: ${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'}.`;
  },
  rankLabel: rankLabel,
  rank(rank: number): string {
    return `${rankLabel} ${rank}`;
  },
  handle(handle: string): string {
    return `Anonym ${handle}`;
  },
  confirmedReferralsLabel: confirmedReferralsLabel,
  confirmedReferrals(count: number): string {
    return `${count} ${confirmedReferralsLabel(count)}`;
  },
} as const;

export const leaderboardPanelCopy = {
  counts: {
    heading: 'Was zählt',
    lines: [
      'Es zählen nur Empfehlungen, die ihre E-Mail-Adresse bestätigt haben.',
      'Die Zahlen sind exakt, und jede Person erscheint unter einem anonymen Namen.',
    ],
  },
  cta: {
    heading: 'Hol dir deinen eigenen Einladungslink',
    join: 'Auf die Warteliste',
    member:
      'Schon eingetragen? Öffne deine Statusseite über den Link in unseren E-Mails.',
  },
} as const;
