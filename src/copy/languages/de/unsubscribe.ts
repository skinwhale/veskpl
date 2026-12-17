// German copy from docs/translations/de/copy/unsubscribe.md.

export const unsubscribeCopy = {
  meta: {
    title: 'E-Mail-Einstellungen',
    description: 'Lege fest, welche E-Mails du von Valstara bekommst.',
  },
  confirm: {
    heading: 'Wähle, was du abbestellen möchtest',
    body: 'Über den Link in einer Werbe-E-Mail bestellst du die Werbung ab. Über den Link in einer Service-E-Mail bestellst du alle E-Mails ab. Du kannst auch ganz von der Warteliste gehen.',
    message: 'Diese E-Mails abbestellen',
    leave: 'Warteliste verlassen und alle E-Mails abbestellen',
  },
  complete: {
    heading: 'Deine Wahl ist gespeichert',
    body: 'Deine E-Mail-Einstellung ist geändert.',
  },
  invalid: {
    heading: 'Dieser Link ist nicht verfügbar',
    body: 'Dieser Link zu deinen E-Mail-Einstellungen ist abgelaufen oder ungültig.',
  },
  unavailable: {
    heading: 'Das hat nicht geklappt',
    body: 'Deine Wahl wurde nicht gespeichert. Bitte versuch es erneut.',
    retry: 'Erneut versuchen',
  },
  rateLimitedHeading: 'Bitte warte einen Moment',
  rateLimited:
    'Zu viele Versuche. Bitte versuch es in ein paar Minuten erneut.',
  invalidInput: 'Diese Anfrage konnte nicht verwendet werden.',
} as const;
