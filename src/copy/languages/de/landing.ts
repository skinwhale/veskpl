// German copy from docs/translations/de/copy/landing.md.

import type { RulesRevision } from '../../../server/giveaway/rules.ts';

export const landingCopy = {
  meta: {
    title: 'Trag dich in die Valstara-Warteliste ein',
    description:
      'Trag dich in die Warteliste von Valstara ein, einem Direktverkäufer digitaler Waren.',
  },
  hero: {
    headingWithoutOffers: 'Abos und KI-Tools für weniger Geld',
    note: 'Kostenlos eintragen. Keine Kreditkarte nötig.',
  },
  // FOUNDER-INPUT P-010
  countdown: {
    days: 'Tage',
    hours: 'Stunden',
    minutes: 'Minuten',
    seconds: 'Sekunden',
    live: 'Velskins ist live',
    launchingOn: (date: string) => `Start am ${date}`,
  },
  form: {
    label: 'E-Mail-Adresse',
    placeholder: 'du@example.com',
    submit: 'Auf die Warteliste',
  },
  paused: {
    heading: 'Anmeldungen sind pausiert',
    body: 'Wir nehmen gerade keine neuen Anmeldungen an. Schau bald wieder vorbei. Die Warteliste öffnet in Kürze wieder.',
  },
  how: {
    heading: 'In zwei Schritten dabei.',
    headingLine: 'Dann teile deinen Link und erhalte Belohnungen.',
    headingLineWithoutReferrals: 'Dann achte auf unsere E-Mail.',
    steps: ['E-Mail-Adresse eingeben', 'E-Mail-Adresse bestätigen'],
    joinLine:
      'Die Anmeldung ist kostenlos. Ohne Kreditkarte und ohne Passwort.',
    confirmLine:
      'Klick auf den Link in unserer E-Mail, um deinen Platz zu bestätigen.',
    illustration: {
      join: 'Eintragen',
      confirmSubject: 'Bestätige deinen Platz',
      confirmSender: 'Valstara-Warteliste',
      confirm: 'Bestätigen',
    },
  },
  rewards: {
    heading: 'Belohnungen für Mitglieder.',
    prize: (
      rules: Pick<RulesRevision, 'prizeCount' | 'prizeApproxRetailValueEur'>,
    ) =>
      `${rules.prizeCount} ${rules.prizeCount === 1 ? 'Paket' : 'Pakete'} im Wert von je etwa ${rules.prizeApproxRetailValueEur.toLocaleString('de-DE')}\u00a0€`,
    draw: (date: string) => `Auslosung am ${date}`,
    legacyEntries:
      '1 Los, wenn du bestätigst, und 1 weiteres für jeden Freund, der bestätigt.',
    legacyOwnEntry: '1 Los, wenn du bestätigst.',
    legacyOwnEntryCondition:
      'Mitglieder, die unter der Altersregel ab 13 Jahren beigetreten sind, brauchen außerdem eine Einwilligung zum Gewinnspiel.',
    legacyFriendEntryCondition:
      'Freunde, die unter der Altersregel ab 13 Jahren beigetreten sind, brauchen spätestens bei ihrer Bestätigung eine Einwilligung zum Gewinnspiel.',
    optInEntry:
      'Bestätige deine E-Mail-Adresse und kreuze das separate Kästchen zum Gewinnspiel an, um 1 Los zu erhalten.',
    friendOptInRequired:
      'Erhalte 1 weiteres Los pro Freund, der bestätigt und spätestens bei seiner Bestätigung eingewilligt hat.',
    friendOptInOptional:
      'Erhalte 1 weiteres Los pro Freund, der bestätigt. Die Einwilligung deines Freundes ist freiwillig.',
    freeEntry: 'Kein Kauf erforderlich',
    age: 'Ab 18 Jahren',
    rulesLink: 'Teilnahmebedingungen lesen',
    verifiedOnly:
      'Eine Empfehlung zählt, sobald dein Freund seine E-Mail-Adresse bestätigt.',
    leaderboardLink: 'Zur Rangliste',
  },
  faq: {
    heading: 'Fragen vor der Anmeldung',
    line: 'Keine Antwort gefunden? Schreib uns. Wir lesen jede Nachricht.',
    emailAction: 'E-Mail an den Support',
    questions: {
      launch: 'Wann öffnet Valstara?',
      giveaway: 'Wie funktioniert das Gewinnspiel?',
      cost: 'Was kostet die Anmeldung?',
      email: 'Was macht ihr mit meiner E-Mail-Adresse?',
      leave: 'Kann ich die Warteliste wieder verlassen?',
    },
    answers: {
      launch: (month: string) =>
        `Der offizielle Start ist im ${month}. Trag dich in die Warteliste ein, dann schreiben wir dir, sobald der Shop öffnet.`,
      giveaway: (entry: string, prizeCount: number, valueEur: number) =>
        `${entry} Es gibt ${prizeCount} Gewinne, jeweils ein Paket digitaler Waren im Wert von etwa ${valueEur.toLocaleString('de-DE')}\u00a0€. Kein Kauf erforderlich, ab 18 Jahren, ein Gewinn pro Person. Details stehen in den Teilnahmebedingungen.`,
      cost: 'Nichts. Die Anmeldung zur Warteliste ist kostenlos, und du brauchst keine Kreditkarte.',
      email:
        'Wir speichern sie, um deinen Platz auf der Warteliste zu verwalten und dir deinen Bestätigungslink und Neuigkeiten zum Start zu schicken. Unsere E-Mail-Dienstleister verarbeiten sie, um diese Nachrichten zuzustellen. In unserer Datenschutzerklärung steht, wie wir sie nutzen und aufbewahren.',
      leave:
        'Ja. Jede E-Mail von uns enthält einen Link, mit dem du dich mit einem Klick abmeldest.',
    },
  },
  final: {
    headingWithoutOffers: 'Trag dich in die Valstara-Warteliste ein',
    launch: (month: string) =>
      `Wir öffnen im ${month} für alle. Trag dich ein, dann schreiben wir dir.`,
  },
} as const;
