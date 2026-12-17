// French copy from docs/translations/fr/copy/leaderboard.md.

const rankLabel = 'Rang';

function confirmedReferralsLabel(count: number): string {
  return count > 1 ? 'parrainages confirmés' : 'parrainage confirmé';
}

export const leaderboardCopy = {
  meta: {
    title: 'Classement des parrainages Valstara',
    description:
      "Consultez le classement anonymisé de la liste d'attente Valstara, trié par parrainages confirmés.",
  },
  heading: 'Classement des parrainages',
  introduction: "Classement par parrainages confirmés, jusqu'aux 10 premiers.",
  loading: 'Chargement du dernier relevé du classement.',
  empty: 'Aucun parrainage confirmé ne figure encore dans ce relevé.',
  paused: 'Le classement est en pause pour le moment.',
  unavailable:
    "Le classement n'est pas disponible pour le moment. Revenez dans un instant.",
  snapshotAsOf: 'Relevé du',
  snapshotAge(seconds: number): string {
    if (seconds < 60) {
      return `Relevé pris il y a ${seconds} ${seconds > 1 ? 'secondes' : 'seconde'}.`;
    }
    const minutes = Math.floor(seconds / 60);
    return `Relevé pris il y a ${minutes} ${minutes > 1 ? 'minutes' : 'minute'}.`;
  },
  rankLabel: rankLabel,
  rank(rank: number): string {
    return `${rankLabel} ${rank}`;
  },
  handle(handle: string): string {
    return `Anonyme ${handle}`;
  },
  confirmedReferralsLabel: confirmedReferralsLabel,
  confirmedReferrals(count: number): string {
    return `${count} ${confirmedReferralsLabel(count)}`;
  },
} as const;

export const leaderboardPanelCopy = {
  counts: {
    heading: 'Ce qui compte',
    lines: [
      "Seuls comptent les parrainages dont l'adresse e-mail est confirmée.",
      'Les chiffres sont exacts, et chaque personne apparaît sous un identifiant anonyme.',
    ],
  },
  cta: {
    heading: 'Obtenez votre propre lien de parrainage',
    join: "Rejoindre la liste d'attente",
    member:
      'Déjà sur la liste\u00a0? Ouvrez votre page de suivi avec le lien reçu dans nos e-mails.',
  },
} as const;
