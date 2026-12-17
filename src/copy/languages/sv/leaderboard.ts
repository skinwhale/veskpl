// Swedish copy from docs/translations/sv/copy/leaderboard.md.

const rankLabel = 'Plats';

function confirmedReferralsLabel(count: number): string {
  return count === 1 ? 'bekräftad värvning' : 'bekräftade värvningar';
}

export const leaderboardCopy = {
  meta: {
    title: 'Valstaras topplista för värvningar',
    description:
      'Se den anonymiserade topplistan för Valstaras väntelista, rangordnad efter bekräftade värvningar.',
  },
  heading: 'Topplista för värvningar',
  introduction: 'Rangordnad efter bekräftade värvningar, upp till topp 10.',
  loading: 'Hämtar den senaste versionen av topplistan.',
  empty: 'Den här versionen av topplistan har inga bekräftade värvningar än.',
  paused: 'Topplistan är pausad just nu.',
  unavailable:
    'Topplistan går inte att visa just nu. Titta in igen om en stund.',
  snapshotAsOf: 'Uppdaterad',
  snapshotAge(seconds: number): string {
    if (seconds < 60) {
      return `Uppdaterad för ${seconds} ${seconds === 1 ? 'sekund' : 'sekunder'} sedan.`;
    }
    const minutes = Math.floor(seconds / 60);
    return `Uppdaterad för ${minutes} ${minutes === 1 ? 'minut' : 'minuter'} sedan.`;
  },
  rankLabel,
  rank(rank: number): string {
    return `${rankLabel} ${rank}`;
  },
  handle(handle: string): string {
    return `Anonym ${handle}`;
  },
  confirmedReferralsLabel,
  confirmedReferrals(count: number): string {
    return `${count} ${confirmedReferralsLabel(count)}`;
  },
} as const;

export const leaderboardPanelCopy = {
  counts: {
    heading: 'Det här räknas',
    lines: [
      'Bara värvade personer som har bekräftat sin e-postadress räknas.',
      'Siffrorna är exakta, och varje person visas med ett anonymt alias.',
    ],
  },
  cta: {
    heading: 'Skaffa din egen värvningslänk',
    join: 'Gå med i väntelistan',
    member: 'Redan med? Öppna din statussida via länken i våra mejl.',
  },
} as const;
