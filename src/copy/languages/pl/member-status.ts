// Polish copy from docs/translations/pl/copy/member-status.md.

import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';

import { signupFormCopy } from './signup.ts';

export const memberStatusCopy = {
  authenticated: {
    body: 'Ta prywatna strona pokazuje dane z listy oczekujących powiązane z tym linkiem.',
    confirmedReferrals: 'Potwierdzone polecenia',
    entries: 'Losy w losowaniu nagród',
    giveaway: 'Losowanie nagród',
    notEntered: 'Nie bierzesz udziału',
    heading: 'Twój status na liście oczekujących',
    rank: 'Twoje miejsce',
    rankUnavailable: 'Na razie poza rankingiem',
    status: 'Status',
    statusValues: {
      verified: 'Adres potwierdzony',
    },
    wave: 'Twój dostęp',
    earlyAccess: 'Wcześniejszy dostęp',
    earlyAccessNotYet: 'Jeszcze nie',
    wavePending: 'Jeszcze nie przydzielono',
  },
  referral: {
    copied: 'Skopiowano link polecający.',
    copy: 'Skopiuj link polecający',
    copyFailed: 'Nie udało się skopiować. Zaznacz link i skopiuj go ręcznie.',
    heading: 'Twój link polecający',
    linkLabel: 'Link polecający',
    share: 'Udostępnij link',
  },
  rewards: {
    heading: 'Twoje kupony',
    empty: (threshold: number) =>
      `Nie masz jeszcze kuponów. Pierwszy odblokujesz przy ${threshold} potwierdzonych poleceniach.`,
  },
  preferences: {
    heading: 'Preferencje',
  },
  survey: {
    heading: 'Zaktualizuj swoje preferencje na oficjalny start',
    submit: 'Zapisz zmienione preferencje',
  },
  marketing: {
    heading: 'E-maile marketingowe',
    enabled: 'Włączone',
    disabled: 'Wyłączone',
    wording: marketingOptInCopy.wording,
    turnOn: 'Włącz e-maile marketingowe',
    turnOff: 'Wyłącz e-maile marketingowe',
    saved: 'Zapisano twoje ustawienie e-maili marketingowych.',
    paused: 'To ustawienie jest teraz niedostępne. Spróbuj ponownie później.',
    invalidInput: 'Wybierz ustawienie e-maili i spróbuj ponownie.',
    challengeFailed:
      'Weryfikacja bezpieczeństwa się nie powiodła. Spróbuj ponownie.',
    rateLimited: 'Zbyt wiele prób. Spróbuj ponownie za kilka minut.',
    unavailable:
      'Nie udało się teraz zapisać tego ustawienia. Spróbuj ponownie później.',
    javaScriptRequired:
      'Do weryfikacji bezpieczeństwa potrzebny jest JavaScript.',
    sixteen: {
      wording: marketingOptInSixteenCopy.wording,
      affirmation: 'Mam ukończone 16 lat',
      required:
        'Potwierdź, że masz ukończone 16 lat, aby włączyć e-maile marketingowe.',
    },
    grantPaused: 'Na razie nie można włączyć e-maili marketingowych.',
  },
  giveaway: {
    heading: 'Losowanie nagród',
    body: 'Nie bierzesz udziału w losowaniu nagród. Losowanie jest przeznaczone dla osób od 18 lat.',
    bodyHeld:
      'Losy, które już masz, zostają przy tobie. Aby zdobywać nowe losy, zaznacz pole poniżej. Losowanie jest przeznaczone dla osób od 18 lat.',
    optIn: signupFormCopy.ageThirteen.giveawayOptIn,
    submit: 'Weź udział w losowaniu nagród',
    saved: 'Bierzesz udział w losowaniu nagród.',
    rulesLink: signupFormCopy.giveawayRulesLink,
    rulesLinkEnd: signupFormCopy.giveawayRulesLinkEnd,
    freeEntry: signupFormCopy.freeEntryDisclosure,
    closed: 'Zapisy do losowania nagród są zamknięte.',
    paused:
      'Zapisy do losowania są teraz niedostępne. Spróbuj ponownie później.',
    invalidInput: 'Zaznacz pole, aby wziąć udział w losowaniu.',
    challengeFailed:
      'Weryfikacja bezpieczeństwa się nie powiodła. Spróbuj ponownie.',
    rateLimited: 'Zbyt wiele prób. Spróbuj ponownie za kilka minut.',
    unavailable: 'Nie udało się teraz tego zapisać. Spróbuj ponownie później.',
    javaScriptRequired:
      'Do weryfikacji bezpieczeństwa potrzebny jest JavaScript.',
  },
  dataRights: {
    heading: 'Twoje dane',
  },
  leave: {
    heading: 'Wypisz się z listy oczekujących',
    body: 'Po wypisaniu Valstara nie wyśle już żadnego e-maila na ten adres.',
    submit: 'Wypisz się z listy i zatrzymaj wszystkie e-maile',
    saved:
      'Nie jesteś już na liście oczekujących. Nie wyślemy więcej e-maili na ten adres.',
    invalidInput: 'Nie możemy przetworzyć tej prośby.',
    challengeFailed:
      'Weryfikacja bezpieczeństwa się nie powiodła. Spróbuj ponownie.',
    rateLimited: 'Zbyt wiele prób. Spróbuj ponownie za kilka minut.',
    unavailable: 'Nie zapisano twojego wyboru. Spróbuj ponownie.',
    javaScriptRequired:
      'Do weryfikacji bezpieczeństwa potrzebny jest JavaScript.',
  },
  left: {
    heading: 'Nie jesteś już na liście oczekujących',
    body: 'Nie będziemy wysyłać e-maili na ten adres.',
  },
  disabled: {
    body: 'Strona statusu jest teraz niedostępna. Twoje miejsce na liście oczekujących się nie zmienia.',
    heading: 'Strona statusu niedostępna',
  },
  meta: {
    description: 'Sprawdź swój status na liście oczekujących Valstara.',
    title: 'Twój status na liście oczekujących',
  },
  recovery: {
    body: 'Poproś o nowy prywatny link. Wyślemy go e-mailem.',
    challengeFailed:
      'Weryfikacja bezpieczeństwa się nie powiodła. Spróbuj ponownie.',
    heading: 'Poproś o nowy link do statusu',
    javaScriptRequired:
      'Do weryfikacji bezpieczeństwa potrzebny jest JavaScript.',
    sent: 'Jeśli ten link da się odnowić, nowy przyjdzie e-mailem.',
    submit: 'Wyślij mi nowy link',
  },
} as const;
