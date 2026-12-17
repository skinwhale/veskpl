// German copy from docs/translations/de/copy/e1-11.md.

export const thinSliceCopy = {
  challengeFailed:
    'Wir konnten diese Anmeldung nicht prüfen. Bitte versuch es noch einmal.',
  signupTitle: 'Warteliste von Valstara',
  signupDescription:
    'Trag dich in die Warteliste von Valstara ein und bestätige deine E-Mail-Adresse, um deinen Platz zu sichern.',
  verifyTitle: 'E-Mail-Adresse bestätigen',
  verifyDescription:
    'Bestätige die E-Mail-Adresse für deine Warteliste bei Valstara.',
  invalidInput: 'Gib eine gültige E-Mail-Adresse ein.',
  rateLimited:
    'Zu viele Versuche. Bitte versuch es in ein paar Minuten noch einmal.',
  signupComplete: 'Sieh in deinem Postfach nach deinem Bestätigungslink.',
  signupSubmit: 'Auf die Warteliste',
  unavailable:
    'Die Warteliste ist vorübergehend nicht erreichbar. Bitte versuch es bald noch einmal.',
  verificationComplete: 'Deine E-Mail-Adresse ist bestätigt.',
  verificationInvalid: 'Dieser Bestätigungslink ist nicht verfügbar.',
  verificationSubject:
    'Bestätige deine E-Mail-Adresse für die Warteliste von Valstara',
  verificationText: (verificationUrl: string) =>
    `Bestätige deine E-Mail-Adresse für die Warteliste: ${verificationUrl}`,
} as const;
