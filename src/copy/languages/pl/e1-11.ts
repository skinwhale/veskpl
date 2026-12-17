// Polish copy from docs/translations/pl/copy/e1-11.md.

export const thinSliceCopy = {
  challengeFailed: 'Nie udało się zweryfikować tego zapisu. Spróbuj ponownie.',
  signupTitle: 'Lista oczekujących Valstara',
  signupDescription:
    'Dołącz do listy oczekujących Valstara i potwierdź adres e-mail, aby zapewnić sobie miejsce.',
  verifyTitle: 'Potwierdź adres e-mail',
  verifyDescription:
    'Potwierdź adres e-mail podany na liście oczekujących Valstara.',
  invalidInput: 'Wpisz poprawny adres e-mail.',
  rateLimited: 'Zbyt wiele prób. Spróbuj ponownie za kilka minut.',
  signupComplete: 'Sprawdź skrzynkę. Tam znajdziesz link potwierdzający.',
  signupSubmit: 'Dołącz do listy oczekujących',
  unavailable:
    'Lista oczekujących jest chwilowo niedostępna. Spróbuj ponownie za jakiś czas.',
  verificationComplete: 'Twój adres e-mail jest potwierdzony.',
  verificationInvalid: 'Ten link potwierdzający jest niedostępny.',
  verificationSubject: 'Potwierdź adres e-mail na liście oczekujących Valstara',
  verificationText: (verificationUrl: string) =>
    `Potwierdź adres e-mail na liście oczekujących: ${verificationUrl}`,
} as const;
