// German copy from docs/translations/de/copy/landing.md.

import type { RulesRevision } from '../../../server/giveaway/rules.ts';

interface DiscountRange {
  readonly minimum: number;
  readonly maximum: number;
}

const percentRange = ({ minimum, maximum }: DiscountRange) =>
  `${minimum}–\u2060${maximum}\u00a0%`;

export const landingCopy = {
  meta: {
    title: 'Trag dich in die Valstara-Warteliste ein',
    description:
      'Trag dich in die Warteliste von Valstara ein, einem Direktverkäufer digitaler Waren mit der Dreifach-Garantie.',
  },
  hero: {
    heading: (discount: DiscountRange) =>
      `${discount.minimum}–${discount.maximum}\u00a0% Rabatt auf Abos und KI-Tools`,
    headingWithoutOffers: 'Abos und KI-Tools für weniger Geld',
    leadProviders: ['ChatGPT', 'Netflix', 'Spotify'],
    lead: (providers: readonly string[], more: number) =>
      `${providers.join(', ')} und ${more}+ weitere Produkte unter dem regulären Preis, alle\u00a0abgesichert durch unsere Dreifach-Garantie. Wir beheben es, ersetzen es oder erstatten dir dein Geld.`,
    note: 'Kostenlos eintragen. Keine Kreditkarte nötig.',
    earlyAccess: (members: string, referrals: number) =>
      `Vorabzugang für die ersten ${members} Mitglieder oder wenn sich ${referrals} ${referrals === 1 ? 'Freund über dich einträgt' : 'Freunde über dich eintragen'}.`,
    earlyAccessWithoutReferrals: (members: string) =>
      `Vorabzugang für die ersten ${members} Mitglieder.`,
    cards: {
      name: (service: string, plan: string) => `${service} ${plan}`,
      terms: (shortest: number, longest: number) =>
        shortest === longest
          ? `${longest} ${longest === 1 ? 'Monat' : 'Monate'}`
          : `${shortest}–${longest} Monate`,
      discount: (percent: number) => `${percent}\u00a0% Rabatt`,
      more: (count: number, discount: DiscountRange) =>
        `Über ${count} Marken, ${percentRange(discount)} unter dem regulären Preis`,
      moreWithoutOffers: (count: number) => `Über ${count} Marken`,
      guarantee:
        'Jede Bestellung ist durch unsere Dreifach-Garantie abgesichert.',
    },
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
  catalogue: {
    heading: 'Was du zum Start kaufen kannst.',
    body: 'KI-Tools, Streaming, Design-Apps und Sicherheit, alles von einem Verkäufer.',
  },
  seller: {
    heading: 'Du kaufst direkt bei uns',
    supportingLine:
      'Marktplätze bringen dich mit Verkäufern zusammen, die du nicht kennst. Hier ist Valstara der Verkäufer. Du bezahlst uns, wir liefern deine Bestellung, und wenn etwas schiefgeht, beheben wir es.',
  },
  how: {
    heading: 'In zwei Schritten dabei.',
    headingLine: 'Dann teile deinen Link und erhalte Belohnungen.',
    headingLineWithoutReferrals: 'Dann achte auf unsere E-Mail.',
    steps: [
      'E-Mail-Adresse eingeben',
      'E-Mail-Adresse bestätigen',
      'Link teilen',
    ],
    joinLine:
      'Die Anmeldung ist kostenlos. Ohne Kreditkarte und ohne Passwort.',
    confirmLine:
      'Klick auf den Link in unserer E-Mail, um deinen Platz zu bestätigen.',
    shareLine: (target: number, members: string) =>
      `Nicht unter den ersten ${members}? Lade ${target} ${target === 1 ? 'Freund ein, der bestätigt' : 'Freunde ein, die bestätigen'}, dann bekommst du ebenfalls Vorabzugang.`,
    inboxHeading: 'Behalte dein Postfach im Blick',
    inboxLine: 'Wir schreiben dir, sobald der Vorabzugang startet.',
    illustration: {
      join: 'Eintragen',
      confirmSubject: 'Bestätige deinen Platz',
      confirmSender: 'Valstara-Warteliste',
      confirm: 'Bestätigen',
      progress: (count: number, target: number) =>
        `${count} von ${target} Freunden bestätigt`,
      earlyAccessSubject: 'Der Vorabzugang ist geöffnet',
    },
  },
  rewards: {
    heading: 'Belohnungen für Mitglieder.',
    supporting: {
      referrals: (discount: DiscountRange) =>
        `Alle erhalten ${percentRange(discount)} Rabatt auf den regulären Preis. Lade Freunde ein und erhalte noch mehr.`,
      referralsWithoutOffers:
        'Lade Freunde ein und erhalte Vorabzugang und zusätzliche Rabatte.',
      giveaway: 'Vorabzugang und ein Gewinnspiel.',
      access: 'Vorabzugang.',
    },
    accessHeading: 'Vorabzugang erhalten',
    accessLine:
      'Es gibt zwei Wege, vor dem offiziellen Start zu bestellen. Einer davon reicht.',
    accessLineAlone: 'Bestelle vor dem offiziellen Start.',
    firstMembers: (members: string) =>
      `Gehöre zu den ersten ${members} Mitgliedern`,
    firstMembersLine: 'Trag dich ein und bestätige deine E-Mail-Adresse.',
    or: 'oder',
    referralAccess: (count: number) =>
      count === 1 ? '1 Freund einladen' : `${count} Freunde einladen`,
    referralAccessLine:
      'Sie tragen sich über deinen Link ein und bestätigen ihre E-Mail-Adresse.',
    couponHeading: (maximum: number) =>
      `Bis zu ${maximum}\u00a0% zusätzlicher Rabatt`,
    couponLine:
      'Lade Freunde ein und sichere dir Gutscheine, zusätzlich zu unseren bereits reduzierten Preisen.',
    couponEquation: {
      price: 'Unser reduzierter Preis',
      coupon: (maximum: number) => `Gutschein, bis zu ${maximum}\u00a0% Rabatt`,
      total: 'Du zahlst noch weniger',
    },
    couponScale: 'Bestätigte Empfehlungen',
    couponStep: (count: number, percent: string) =>
      `${percent} bei ${count} bestätigten Empfehlungen`,
    couponAt: (count: number) => `${count} Empfehlungen`,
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
  trust: {
    heading: 'Die Dreifach-Garantie.',
    name: 'Dreifach-Garantie',
    intro: 'Drei Versprechen für jede Bestellung.',
    promises: [
      {
        numeral: 'I',
        title: 'Innerhalb von 24 Stunden geliefert.',
        line: 'Wir bereiten jede Bestellung von Hand vor, montags bis freitags, und liefern sie innerhalb von 24 Stunden nach dem Kauf.',
      },
      {
        numeral: 'II',
        title: 'Deine Zahlung und deine Daten, geschützt.',
        line: 'Durchgehend 256-Bit-Verschlüsselung. PCI-konforme Zahlungsabwicklung. Wir verkaufen deine Daten nie.',
      },
      {
        numeral: 'III',
        title: 'Behoben, ersetzt oder erstattet.',
        line: 'Wenn zu irgendeinem Zeitpunkt in deinem Abozeitraum etwas schiefgeht, beheben wir es. Wenn wir es nicht beheben können, ersetzen wir es. Wenn wir es nicht ersetzen können, erstatten wir dir dein Geld. In dieser Reihenfolge, ohne Diskussion.',
      },
    ],
    interfaces: [
      [
        'Bestellung bezahlt',
        'Von Hand vorbereitet',
        'Innerhalb von 24 Stunden geliefert',
      ],
      [
        '256-Bit-Verschlüsselung',
        'PCI-konforme Zahlungen',
        'Wir verkaufen deine Daten nie',
      ],
      ['Behoben', 'Ersetzt', 'Erstattet'],
    ],
    prefix: (numeral: string) => `${numeral}. `,
    link: 'Die ganze Garantie lesen',
  },
  faq: {
    heading: 'Fragen vor der Anmeldung',
    line: 'Keine Antwort gefunden? Schreib uns. Wir lesen jede Nachricht.',
    emailAction: 'E-Mail an den Support',
    photoAlt: 'Die Person, die beim Valstara-Support antwortet',
    card: {
      title: 'Valstara-Support',
      responseTime:
        'Wir möchten innerhalb von 24–48 Stunden antworten; bis zu 7 Tage, wenn wir etwas prüfen müssen.',
    },
    links: [
      {
        href: '/legit',
        label: 'Ist Valstara seriös? Sieh dir die Belege an',
      },
      {
        href: '/about',
        label: 'Wer wir sind',
      },
    ],
    questions: {
      price: 'Wie könnt ihr unter dem regulären Preis verkaufen?',
      company: 'Ist Valstara ein echtes Unternehmen?',
      launch: 'Wann öffnet Valstara?',
      earlyAccess: 'Wer bekommt Vorabzugang?',
      coupons: 'Wie funktionieren die Gutscheine?',
      giveaway: 'Wie funktioniert das Gewinnspiel?',
      cost: 'Was kostet die Anmeldung?',
      email: 'Was macht ihr mit meiner E-Mail-Adresse?',
      delivery: 'Wie schnell liefert ihr nach dem Start?',
      leave: 'Kann ich die Warteliste wieder verlassen?',
    },
    answers: {
      price:
        'Wir kaufen bei geprüften Lieferanten oder beziehen Produkte direkt. Wir haben nicht immer den niedrigsten Preis im Internet, aber jede Bestellung ist durch unsere Dreifach-Garantie abgesichert: Wir beheben es, ersetzen es oder erstatten dir dein Geld.',
      company: (legalLine: string) =>
        `Ja. ${legalLine} Die Registrierungsdaten des Unternehmens und wie du uns selbst überprüfen kannst, findest du unter valstara.com/legit.`,
      launch: (dates: { earlyAccess: string; publicLaunch: string }) =>
        `Der Vorabzugang startet am ${dates.earlyAccess}. Der offizielle Start ist am ${dates.publicLaunch}. Trag dich in die Warteliste ein, dann schreiben wir dir, sobald der Shop öffnet.`,
      earlyAccess: (members: number) =>
        `Die ersten ${members.toLocaleString('de-DE')} Mitglieder, die sich eintragen und ihre E-Mail-Adresse bestätigen.`,
      earlyAccessReferrals: (threshold: number) =>
        `Du kannst auch Vorabzugang erhalten, indem du ${threshold} Freunde einlädst, die bestätigen. Einer der beiden Wege reicht.`,
      couponsFirst: (threshold: number, percent: number) =>
        `${threshold} bestätigte Empfehlungen bringen dir Gutschein 1: ${percent}\u00a0% zusätzlicher Rabatt.`,
      giveaway: (entry: string, prizeCount: number, valueEur: number) =>
        `${entry} Es gibt ${prizeCount} Gewinne, jeweils ein Paket digitaler Waren im Wert von etwa ${valueEur.toLocaleString('de-DE')}\u00a0€. Kein Kauf erforderlich, ab 18 Jahren, ein Gewinn pro Person. Details stehen in den Teilnahmebedingungen.`,
      cost: 'Nichts. Die Anmeldung zur Warteliste ist kostenlos, und du brauchst keine Kreditkarte.',
      email:
        'Wir speichern sie, um deinen Platz auf der Warteliste zu verwalten und dir deinen Bestätigungslink und Neuigkeiten zum Start zu schicken. Unsere E-Mail-Dienstleister verarbeiten sie, um diese Nachrichten zuzustellen. In unserer Datenschutzerklärung steht, wie wir sie nutzen und aufbewahren.',
      delivery: (promise: string) =>
        `${promise} Das ist das erste Versprechen der Dreifach-Garantie.`,
      leave:
        'Ja. Jede E-Mail von uns enthält einen Link, mit dem du dich mit einem Klick abmeldest.',
    },
  },
  final: {
    heading: (discount: DiscountRange) =>
      `Hol dir ${percentRange(discount)} Rabatt auf den regulären Preis, sobald wir öffnen`,
    headingWithoutOffers: 'Trag dich in die Valstara-Warteliste ein',
    launch: (publicLaunch: string) =>
      `Wir öffnen am ${publicLaunch} für alle. Trag dich ein, dann schreiben wir dir.`,
  },
} as const;
