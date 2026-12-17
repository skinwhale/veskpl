// Polish copy from docs/translations/pl/copy/leaderboard.md.

function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const lastDigit = n % 10;
  const lastTwo = n % 100;
  return lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14)
    ? few
    : many;
}

const rankLabel = 'Miejsce';

function confirmedReferralsLabel(count: number): string {
  return plural(
    count,
    'potwierdzone polecenie',
    'potwierdzone polecenia',
    'potwierdzonych poleceń',
  );
}

export const leaderboardCopy = {
  meta: {
    title: 'Ranking poleceń Valstara',
    description:
      'Zobacz anonimowy ranking listy oczekujących Valstara, ułożony według potwierdzonych poleceń.',
  },
  heading: 'Ranking poleceń',
  introduction:
    'Kolejność według potwierdzonych poleceń, maksymalnie 10 pierwszych miejsc.',
  loading: 'Wczytywanie najnowszego stanu rankingu.',
  empty: 'W tym stanie rankingu nie ma jeszcze potwierdzonych poleceń.',
  paused: 'Ranking jest teraz wstrzymany.',
  unavailable: 'Ranking jest teraz niedostępny. Zajrzyj tu za chwilę.',
  snapshotAsOf: 'Stan na',
  snapshotAge(seconds: number): string {
    if (seconds < 60) {
      return `Ranking zaktualizowano ${seconds} ${plural(seconds, 'sekundę', 'sekundy', 'sekund')} temu.`;
    }
    const minutes = Math.floor(seconds / 60);
    return `Ranking zaktualizowano ${minutes} ${plural(minutes, 'minutę', 'minuty', 'minut')} temu.`;
  },
  rankLabel: rankLabel,
  rank(rank: number): string {
    return `${rankLabel} ${rank}`;
  },
  handle(handle: string): string {
    return `Anonim ${handle}`;
  },
  confirmedReferralsLabel: confirmedReferralsLabel,
  confirmedReferrals(count: number): string {
    return `${count} ${confirmedReferralsLabel(count)}`;
  },
} as const;

export const leaderboardPanelCopy = {
  counts: {
    heading: 'Co się liczy',
    lines: [
      'Liczą się tylko polecone osoby, które potwierdziły swój adres e-mail.',
      'Liczby są dokładne, a każda osoba widnieje pod anonimowym pseudonimem.',
    ],
  },
  cta: {
    heading: 'Zdobądź własny link polecający',
    join: 'Dołącz do listy oczekujących',
    member:
      'Jesteś już na liście? Otwórz stronę statusu z linku w naszych e-mailach.',
  },
} as const;
