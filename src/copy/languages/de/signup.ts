// German copy from docs/translations/de/copy/signup.md.

import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';

export const signupCopy = {
  pending: 'Danke. Falls ein nächster Schritt nötig ist, kommt er per E-Mail.',
  referralUnavailable: 'Dieser Einladungscode konnte nicht übernommen werden.',
  paused:
    'Wir nehmen gerade keine neuen Anmeldungen an. Schau bald wieder vorbei. Die Warteliste öffnet in Kürze wieder.',
  invalidInput: 'Gib eine gültige E-Mail-Adresse ein.',
  invalidEmail: 'Gib eine gültige E-Mail-Adresse ein.',
  blockedDomain:
    'Nutze eine dauerhafte E-Mail-Adresse, um dich in die Warteliste einzutragen.',
  challengeFailed:
    'Wir konnten diese Anfrage nicht bestätigen. Bitte versuch es noch einmal.',
  rateLimited: 'Zu viele Versuche. Versuch es in ein paar Minuten noch einmal.',
  rateLimitedWait: (minutes: number) =>
    `Zu viele Versuche. Versuch es in ${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'} noch einmal.`,
  unavailable:
    'Wir können gerade keine Anmeldungen annehmen. Versuch es in ein paar Minuten noch einmal.',
  internal:
    'Etwas ist schiefgegangen. Bitte versuch es in ein paar Minuten noch einmal.',
  formChanged:
    'Dieses Formular hat sich geändert, seit du es geöffnet hast. Lade die Seite neu, um das aktuelle Formular zu sehen, und trag dich dann noch einmal ein.',
} as const;

export const signupFormCopy = {
  javaScriptRequired:
    'Für die Sicherheitsprüfung und die Anmeldung zur Warteliste wird JavaScript benötigt.',
  challengePending: 'Sicherheitsprüfung läuft …',
  challengeUnavailable:
    'Wir konnten die Sicherheitsprüfung nicht abschließen. Bitte versuch es noch einmal.',
  submitting: 'Wir tragen dich in die Warteliste ein …',
  connection:
    'Wir konnten die Warteliste gerade nicht erreichen. Prüf deine Verbindung und versuch es noch einmal.',
  emailRequired: 'Gib deine E-Mail-Adresse ein.',
  referralToggle: 'Hast du einen Einladungscode?',
  referralLabel: 'Einladungscode',
  marketing: marketingOptInCopy,
  giveawayAgeStatement: 'Das Gewinnspiel ist für Personen ab 18 Jahren.',
  ageThirteen: {
    ageStatement: 'Offen für Personen ab 13 Jahren.',
    marketing: marketingOptInSixteenCopy,
    giveawayOptIn:
      'Ich bin 18 Jahre oder älter, nehmt mich ins Gewinnspiel auf',
  },
  freeEntryDisclosure: 'Kein Kauf erforderlich.',
  giveawayRulesLink: 'Teilnahmebedingungen ansehen',
  giveawayRulesLinkEnd: '.',
  successHeading: 'Sieh in dein Postfach',
  successStep:
    'Wenn eine E-Mail von Valstara ankommt, öffne sie und klick auf den Link, um deine Adresse zu bestätigen. Erst dann zählt deine Anmeldung.',
  differentAddress: 'Andere Adresse verwenden',
  resendLink: 'Link erneut senden',
  barLabel: 'Auf die Warteliste',
  barEmailLabel: 'E-Mail-Adresse',
  barClose: 'Schließen',
  barConfirmation: 'Sieh in dein Postfach.',
} as const;
