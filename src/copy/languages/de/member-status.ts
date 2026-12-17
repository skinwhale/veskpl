// German copy from docs/translations/de/copy/member-status.md.

import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';

import { signupFormCopy } from './signup.ts';

export const memberStatusCopy = {
  authenticated: {
    body: 'Diese private Seite zeigt die Angaben zur Warteliste, die zu diesem Link gehören.',
    confirmedReferrals: 'Bestätigte Empfehlungen',
    entries: 'Lose im Gewinnspiel',
    giveaway: 'Gewinnspiel',
    notEntered: 'Nicht teilgenommen',
    heading: 'Dein Status auf der Warteliste',
    rank: 'Dein Rang',
    rankUnavailable: 'Derzeit ohne Rang',
    status: 'Status',
    statusValues: {
      verified: 'Bestätigt',
    },
    wave: 'Dein Zugang',
    earlyAccess: 'Vorabzugang',
    earlyAccessNotYet: 'Noch nicht',
    wavePending: 'Noch nicht zugeteilt',
  },
  referral: {
    copied: 'Einladungslink kopiert.',
    copy: 'Einladungslink kopieren',
    copyFailed:
      'Kopieren fehlgeschlagen. Markiere den Link und kopiere ihn selbst.',
    heading: 'Dein Einladungslink',
    linkLabel: 'Einladungslink',
    share: 'Link teilen',
  },
  rewards: {
    heading: 'Deine Gutscheine',
    empty: (threshold: number) =>
      `Noch keine Gutscheine. Deinen ersten bekommst du ab ${threshold} bestätigten Empfehlungen.`,
  },
  preferences: {
    heading: 'Einstellungen',
  },
  survey: {
    heading: 'Deine Wünsche zum Start aktualisieren',
    submit: 'Aktualisierte Wünsche speichern',
  },
  marketing: {
    heading: 'Werbe-E-Mails',
    enabled: 'An',
    disabled: 'Aus',
    wording: marketingOptInCopy.wording,
    turnOn: 'Werbe-E-Mails einschalten',
    turnOff: 'Werbe-E-Mails ausschalten',
    saved: 'Deine Einstellung zu Werbe-E-Mails ist aktualisiert.',
    paused:
      'Diese Einstellung ist gerade nicht verfügbar. Bitte versuch es später noch einmal.',
    invalidInput: 'Wähle eine E-Mail-Einstellung und versuch es noch einmal.',
    challengeFailed:
      'Die Sicherheitsprüfung hat nicht geklappt. Bitte versuch es noch einmal.',
    rateLimited:
      'Zu viele Versuche. Versuch es in ein paar Minuten noch einmal.',
    unavailable:
      'Wir konnten diese Einstellung gerade nicht speichern. Bitte versuch es später noch einmal.',
    javaScriptRequired: 'Für die Sicherheitsprüfung wird JavaScript benötigt.',
    sixteen: {
      wording: marketingOptInSixteenCopy.wording,
      affirmation: 'Ich bin 16 Jahre oder älter',
      required:
        'Bestätige, dass du 16 Jahre oder älter bist, um Werbe-E-Mails einzuschalten.',
    },
    grantPaused: 'Werbe-E-Mails können gerade nicht eingeschaltet werden.',
  },
  giveaway: {
    heading: 'Das Gewinnspiel',
    body: 'Du nimmst nicht am Gewinnspiel teil. Das Gewinnspiel ist für Personen ab 18 Jahren.',
    bodyHeld:
      'Die Lose, die du hast, behältst du. Um neue Lose zu sammeln, setze unten das Häkchen. Das Gewinnspiel ist für Personen ab 18 Jahren.',
    optIn: signupFormCopy.ageThirteen.giveawayOptIn,
    submit: 'Am Gewinnspiel teilnehmen',
    saved: 'Du nimmst am Gewinnspiel teil.',
    rulesLink: signupFormCopy.giveawayRulesLink,
    rulesLinkEnd: signupFormCopy.giveawayRulesLinkEnd,
    freeEntry: signupFormCopy.freeEntryDisclosure,
    closed: 'Die Teilnahme am Gewinnspiel ist beendet.',
    paused:
      'Die Teilnahme am Gewinnspiel ist gerade nicht möglich. Bitte versuch es später noch einmal.',
    invalidInput: 'Setze das Häkchen, um am Gewinnspiel teilzunehmen.',
    challengeFailed:
      'Die Sicherheitsprüfung hat nicht geklappt. Bitte versuch es noch einmal.',
    rateLimited:
      'Zu viele Versuche. Versuch es in ein paar Minuten noch einmal.',
    unavailable:
      'Wir konnten das gerade nicht speichern. Bitte versuch es später noch einmal.',
    javaScriptRequired: 'Für die Sicherheitsprüfung wird JavaScript benötigt.',
  },
  dataRights: {
    heading: 'Deine Daten',
  },
  leave: {
    heading: 'Warteliste verlassen',
    body: 'Damit bekommt diese Adresse keine E-Mails mehr von Valstara.',
    submit: 'Warteliste verlassen und alle E-Mails stoppen',
    saved:
      'Du hast die Warteliste verlassen. Wir senden dieser Adresse keine E-Mails mehr.',
    invalidInput: 'Diese Anfrage konnte nicht verwendet werden.',
    challengeFailed:
      'Die Sicherheitsprüfung hat nicht geklappt. Bitte versuch es noch einmal.',
    rateLimited:
      'Zu viele Versuche. Bitte versuch es in ein paar Minuten noch einmal.',
    unavailable:
      'Deine Auswahl wurde nicht gespeichert. Bitte versuch es noch einmal.',
    javaScriptRequired: 'Für die Sicherheitsprüfung wird JavaScript benötigt.',
  },
  left: {
    heading: 'Du hast die Warteliste verlassen',
    body: 'Wir senden keine E-Mails mehr an diese Adresse.',
  },
  disabled: {
    body: 'Die Mitgliederseite ist gerade nicht verfügbar. Dein Platz auf der Warteliste bleibt unverändert.',
    heading: 'Mitgliederseite nicht verfügbar',
  },
  meta: {
    description: 'Sieh dir deinen Status auf der Warteliste von Valstara an.',
    title: 'Dein Status auf der Warteliste',
  },
  recovery: {
    body: 'Fordere per E-Mail einen neuen privaten Link an.',
    challengeFailed:
      'Die Sicherheitsprüfung hat nicht geklappt. Bitte versuch es noch einmal.',
    heading: 'Neuen Statuslink anfordern',
    javaScriptRequired: 'Für die Sicherheitsprüfung wird JavaScript benötigt.',
    sent: 'Wenn sich dieser Link erneuern lässt, kommt ein neuer per E-Mail.',
    submit: 'Neuen Link per E-Mail schicken',
  },
} as const;
