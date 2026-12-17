// Polish copy from docs/translations/pl/copy/signup.md.

import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';

function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const lastDigit = n % 10;
  const lastTwo = n % 100;
  return lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14)
    ? few
    : many;
}

export const signupCopy = {
  pending:
    'Dziękujemy. Jeśli czeka cię kolejny krok, napiszemy o nim w e-mailu.',
  referralUnavailable: 'Nie udało się zastosować tego kodu polecającego.',
  paused:
    'Na razie nie przyjmujemy nowych zapisów. Wróć tu za jakiś czas. Lista oczekujących wkrótce znów będzie otwarta.',
  invalidInput: 'Wpisz poprawny adres e-mail.',
  invalidEmail: 'Wpisz poprawny adres e-mail.',
  blockedDomain:
    'Aby dołączyć do listy oczekujących, użyj stałego adresu e-mail.',
  challengeFailed:
    'Nie udało się zweryfikować tego zgłoszenia. Spróbuj ponownie.',
  rateLimited: 'Zbyt wiele prób. Spróbuj ponownie za kilka minut.',
  rateLimitedWait: (minutes: number) =>
    `Zbyt wiele prób. Spróbuj ponownie za ${minutes} ${plural(minutes, 'minutę', 'minuty', 'minut')}.`,
  unavailable:
    'Nie możemy teraz przyjmować zapisów. Spróbuj ponownie za kilka minut.',
  internal: 'Coś poszło nie tak. Spróbuj ponownie za kilka minut.',
  formChanged:
    'Ten formularz zmienił się, odkąd go otwarto. Odśwież stronę, aby zobaczyć aktualny formularz, i dołącz jeszcze raz.',
} as const;

export const signupFormCopy = {
  javaScriptRequired:
    'Do przejścia weryfikacji bezpieczeństwa i zapisu na listę oczekujących potrzebny jest JavaScript.',
  challengePending: 'Trwa weryfikacja bezpieczeństwa…',
  challengeUnavailable:
    'Nie udało się przeprowadzić weryfikacji bezpieczeństwa. Spróbuj ponownie.',
  submitting: 'Dodajemy cię do listy oczekujących…',
  connection:
    'Nie udało się połączyć z listą oczekujących. Sprawdź połączenie z internetem i spróbuj ponownie.',
  emailRequired: 'Wpisz swój adres e-mail.',
  referralToggle: 'Masz kod polecający?',
  referralLabel: 'Kod polecający',
  marketing: marketingOptInCopy,
  giveawayAgeStatement:
    'W losowaniu nagród mogą brać udział osoby, które mają ukończone 18 lat.',
  ageThirteen: {
    ageStatement: 'Zapisać się mogą osoby od 13 lat.',
    marketing: marketingOptInSixteenCopy,
    giveawayOptIn: 'Mam ukończone 18 lat, zapiszcie mnie do losowania nagród',
  },
  freeEntryDisclosure: 'Zakup nie jest wymagany.',
  giveawayRulesLink: 'Zobacz regulamin losowania',
  giveawayRulesLinkEnd: '.',
  successHeading: 'Sprawdź skrzynkę',
  successStep:
    'Jeśli przyjdzie e-mail od sklepu Valstara, otwórz go i kliknij link, aby potwierdzić adres. Dopóki tego nie zrobisz, nic się nie liczy.',
  differentAddress: 'Użyj innego adresu',
  resendLink: 'Wyślij link ponownie',
  barLabel: 'Dołącz do listy oczekujących',
  barEmailLabel: 'Adres e-mail',
  barClose: 'Zamknij',
  barConfirmation: 'Sprawdź skrzynkę.',
} as const;
