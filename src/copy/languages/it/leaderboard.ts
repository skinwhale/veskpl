// Italian copy from docs/translations/it/copy/leaderboard.md.

const rankLabel = 'Posizione';

function confirmedReferralsLabel(count: number): string {
  return count === 1 ? 'invito confermato' : 'inviti confermati';
}

export const leaderboardCopy = {
  meta: {
    title: 'Classifica degli inviti di Valstara',
    description:
      "Guarda la classifica anonima della lista d'attesa di Valstara, ordinata per inviti confermati.",
  },
  heading: 'Classifica degli inviti',
  introduction: 'Ordinata per inviti confermati, fino ai primi 10.',
  loading: 'Stiamo caricando la classifica più recente.',
  empty: 'In questa classifica non ci sono ancora inviti confermati.',
  paused: 'Al momento la classifica è in pausa.',
  unavailable: 'Al momento la classifica non è disponibile. Riprova tra poco.',
  snapshotAsOf: 'Classifica aggiornata a:',
  snapshotAge(seconds: number): string {
    if (seconds < 60) {
      return `Aggiornata ${seconds} ${seconds === 1 ? 'secondo' : 'secondi'} fa.`;
    }
    const minutes = Math.floor(seconds / 60);
    return `Aggiornata ${minutes} ${minutes === 1 ? 'minuto' : 'minuti'} fa.`;
  },
  rankLabel,
  rank(rank: number): string {
    return `${rankLabel} ${rank}`;
  },
  handle(handle: string): string {
    return `Profilo anonimo ${handle}`;
  },
  confirmedReferralsLabel,
  confirmedReferrals(count: number): string {
    return `${count} ${confirmedReferralsLabel(count)}`;
  },
} as const;

export const leaderboardPanelCopy = {
  counts: {
    heading: 'Cosa conta',
    lines: [
      'Contano solo le persone invitate che hanno confermato il loro indirizzo email.',
      'I conteggi sono esatti, e ogni persona appare con un nome anonimo.',
    ],
  },
  cta: {
    heading: 'Ottieni il tuo link di invito',
    join: "Iscriviti alla lista d'attesa",
    member:
      "Sei già nella lista d'attesa? Apri la tua pagina personale dal link nelle nostre email.",
  },
} as const;
