// German copy from docs/translations/de/copy/giveaway-award.md.

export const giveawayAwardCopy = {
  meta: {
    title: 'Gewinn im Gewinnspiel',
    description:
      'Antworte auf deinen vorläufigen Gewinn im Valstara-Gewinnspiel.',
  },
  heading: 'Dein Gewinn im Gewinnspiel',
  unavailable:
    'Dieser Link zum Gewinn ist nicht verfügbar. Bitte prüfe den Link in deiner E-Mail.',
  paused:
    'Antworten auf Gewinne sind gerade nicht möglich. Bitte versuch es später erneut.',
  challengeFailed:
    'Die Sicherheitsprüfung hat nicht geklappt. Bitte versuch es erneut.',
  rateLimited: 'Zu viele Versuche. Versuch es in ein paar Minuten erneut.',
  invalidInput: 'Bitte prüfe deine Antwort und versuch es erneut.',
  saved: 'Deine Antwort ist gespeichert.',
  replaced:
    'Nach den veröffentlichten Teilnahmebedingungen kannst du diesen Gewinn nicht erhalten.',
  checks: {
    heading: 'Bestätige, dass du teilnahmeberechtigt bist',
    country: 'Land, in dem du wohnst (Ländercode aus zwei Buchstaben)',
    age: 'Ich bestätige, dass ich 18 Jahre oder älter bin.',
    skill: 'Wenn du in Kanada wohnst: Was ist (8 × 7) − 6?',
    publicity:
      'Ich erlaube gesondert die Verwendung eines von mir selbst bereitgestellten Fotos oder Erfahrungsberichts.',
    submit: 'Antwort senden',
  },
  substitution: {
    heading: 'Ersatz wählen',
    body: 'Ein Produkt in deinem Paket ist nicht verfügbar. Wähle Ersatzwaren, damit dein Paket mindestens seinen angegebenen Verkaufswert behält, oder lehne Ersatz ab und erhalte den Verkaufswert des nicht verfügbaren Produkts in bar.',
    replacement: 'Diese Ersatzwaren wählen',
    decline:
      'Ich möchte keine Ersatzwaren. Zahlt mir den Verkaufswert des nicht verfügbaren Produkts in bar aus.',
    deadline: (at: Date) =>
      `Wähle bis ${at.toISOString()}. Wenn du nichts wählst, gilt die Barauszahlung.`,
    product: (name: string, cents: number) =>
      `${name}: ${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`,
  },
  confirmed: 'Dein Gewinn ist bestätigt.',
  cash: 'Die Barauszahlung für diesen Gewinn ist gespeichert.',
  replacement: 'Deine Wahl des Ersatzes ist gespeichert.',
  exhausted: 'Für diesen Gewinn gibt es keinen Ersatz mehr.',
  javaScriptRequired: 'Für die Sicherheitsprüfung wird JavaScript benötigt.',
} as const;
