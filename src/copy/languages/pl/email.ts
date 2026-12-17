// Polish copy from docs/translations/pl/copy/email.md.

import { layoutCopy } from './layout.ts';

function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const lastDigit = n % 10;
  const lastTwo = n % 100;
  return lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14)
    ? few
    : many;
}

export const emailCopy = {
  senderName: 'Valstara',
  wordmark: layoutCopy.siteName,
  footer: {
    legalLine: layoutCopy.legalLine,
    supportEmail: layoutCopy.supportEmail,
  },
  seed: {
    subject: (marker: string) => `Test doręczania Valstara ${marker}`,
    text: (marker: string) =>
      `Test doręczania Valstara ${marker}. Ta skrzynka służy do monitorowania doręczania e-maili.`,
    broadcastText: (marker: string, url: string) =>
      `Test wysyłki zbiorczej Valstara ${marker}. Link: ${url}`,
    broadcastHtml: (marker: string, url: string) =>
      `<p>Test wysyłki zbiorczej Valstara ${marker}.</p><a href="${url}">Valstara</a>`,
  },
  unsubscribe: 'Wypisz się z e-maili od sklepu Valstara',
  status: 'Zobacz swój status na liście oczekujących',
  referral: 'Twój link polecający',
  trust: 'Jak działa Valstara',
  rules: 'Przeczytaj regulamin losowania, który obowiązuje dla tych losów',
  verify: {
    subject: 'Valstara: potwierdź swój adres e-mail',
    preheader: 'Potwierdź adres e-mail, aby dołączyć do listy oczekujących.',
    firstLine:
      'Potwierdź swój adres e-mail podany na liście oczekujących Valstara.',
    body: 'Kliknij link poniżej, aby potwierdzić swoje miejsce na liście oczekujących.',
    action: 'Potwierdź adres e-mail',
  },
  reminder: {
    subject: 'Przypomnienie: potwierdź swój adres e-mail na liście Valstara',
    preheader:
      'Potwierdź adres, jeśli nadal chcesz dołączyć do listy oczekujących.',
    firstLine:
      'Twój adres e-mail na liście oczekujących Valstara nadal nie jest potwierdzony.',
    body: 'Kliknij link poniżej, jeśli nadal chcesz dołączyć do listy oczekujących.',
    action: 'Potwierdź adres e-mail',
  },
  welcome: {
    subject: 'Witamy na liście oczekujących Valstara',
    preheader: 'Twój link do statusu, link polecający i aktualne dane.',
    firstLine:
      'Twoje miejsce na liście oczekujących Valstara jest potwierdzone.',
    body: 'Poniżej znajdziesz swoje aktualne dane. Mogą się zmieniać, gdy polecone osoby będą potwierdzać swoje adresy.',
    referredByMember:
      'Jesteś na liście, bo zaprosiła cię znajoma osoba. Jeśli chcesz zrobić to samo, oto twój własny link.',
  },
  milestone: {
    subject: 'Twoje nagrody za polecenia na liście Valstara',
    preheader: 'Twoje kupony i wcześniejszy dostęp według stanu na dziś.',
    firstLine: 'Tak wyglądają teraz twoje nagrody za polecenia.',
  },
  statusLink: {
    subject: 'Twój link do statusu na liście oczekujących Valstara',
    preheader:
      'Twój prywatny link, pod którym sprawdzisz status na liście oczekujących.',
    firstLine: 'Oto twój prywatny link do statusu na liście oczekujących.',
    body: 'Ten link wygasa 30 dni od wystawienia. Gdy wygaśnie, możesz poprosić o nowy.',
  },
  receipt: {
    subject: 'Potwierdzenie twoich losów w losowaniu nagród Valstara',
    preheader: 'Twoje losy i wersja regulaminu, która ich dotyczy.',
    firstLine: 'Twoje losy w losowaniu nagród są zapisane.',
    count: (entries: number, version: string) =>
      `Masz ${entries} ${plural(entries, 'los', 'losy', 'losów')} według regulaminu w wersji ${version}.`,
  },
  winner: {
    subject: 'Potrzebna twoja odpowiedź w sprawie wstępnie przyznanej nagrody',
    preheader:
      'Przejdź weryfikację zwycięzcy przed upływem terminu odpowiedzi.',
    firstLine: 'Wstępnie przyznaliśmy ci nagrodę w losowaniu Valstara.',
    deadline: (date: Date) =>
      `Odpowiedz do ${date.toISOString()}, aby przejść weryfikację zwycięzcy opisaną w punkcie 9 regulaminu losowania.`,
    action: 'Odpowiedz w sprawie wstępnie przyznanej nagrody',
  },
  weekly: {
    subject: 'Cotygodniowe wieści z listy oczekujących Valstara',
    preheader: 'Ranking tego tygodnia według potwierdzonych poleceń.',
    firstLine: 'Oto wieści z listy oczekujących Valstara z tego tygodnia.',
    leaderboardHeading: '10 pierwszych miejsc według potwierdzonych poleceń',
    snapshotAsOf: (asOf: string) => `Stan rankingu na ${asOf}.`,
    empty: 'W rankingu nie ma jeszcze potwierdzonych poleceń.',
    entry: (rank: number, handle: string, count: number) =>
      `${rank}. ${handle}: ${count} ${plural(count, 'potwierdzone polecenie', 'potwierdzone polecenia', 'potwierdzonych poleceń')}`,
    noteHeading: 'Kilka słów od założyciela:',
  },
} as const;
