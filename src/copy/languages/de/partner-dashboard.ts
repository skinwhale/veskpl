// German copy from docs/translations/de/copy/partner-dashboard.md.

import { referralLadderCopy } from './referral-ladder.ts';

export const partnerDashboardCopy = {
  title: 'Partner-Dashboard',
  count: (count: number) => count.toLocaleString('de-DE'),
  description:
    'Sieh dir deine Empfehlungen, Bedingungen und Einstellungen als Valstara-Partner an.',
  recoveryLink: 'Neuen Link schicken',
  invalid:
    'Dieser Dashboard-Link ist nicht verfügbar. Fordere einen neuen an, mit der E-Mail-Adresse deiner Partnerschaft.',
  paused: 'Das Partnerprogramm ist pausiert.',
  unavailable:
    'Wir können das Dashboard gerade nicht öffnen. Bitte versuch es in ein paar Minuten noch einmal.',
  invalidSettings:
    'Dieses Einstellungsformular ist abgelaufen. Öffne deinen Dashboard-Link noch einmal, um ein neues Formular zu erhalten.',
  limitedSettings:
    'Zu viele Versuche. Bitte warte ein paar Minuten und öffne dann deinen Dashboard-Link noch einmal.',
  badName:
    'Gib einen Anzeigenamen mit bis zu 200 Zeichen ein, um deinen Namen zu zeigen. Lass E-Mail-Adressen und IP-Adressen weg.',
  saved: 'Deine Partnereinstellungen sind gespeichert.',
  sharing: {
    heading: 'Dein Einladungslink und Code',
    link: 'Einladungslink',
    code: 'Einladungscode',
    paused:
      'Dein Partnerlink ist pausiert und schreibt dir keine neuen Anmeldungen gut, solange deine Partnerschaft pausiert ist.',
    inactive:
      'Dein Partnerlink ist für neue Empfehlungen gerade nicht verfügbar.',
  },
  stats: {
    heading: 'Deine Empfehlungen',
    confirmed: 'Bestätigt',
    pending: 'Bestätigung ausstehend',
    voided: 'Ungültig',
    weekly: 'Bestätigte Anmeldungen pro Woche',
    week: 'Woche ab (UTC)',
    signups: 'Anmeldungen',
    noWeeks: 'Du hast noch keine bestätigten Anmeldungen.',
    survey: 'Umfragekategorien unter bestätigten Empfehlungen',
    category: 'Kategorie',
    responses: 'Antworten',
  },
  leaderboard: {
    heading: 'Partner-Rangliste',
    rank: 'Rang',
    partner: 'Partner',
    confirmed: 'Bestätigte Anmeldungen',
    genericName: 'Partner',
    asOf: 'Stand',
    ownRank: 'Dein Rang',
    unranked: 'In diesem Stand hast du keinen Rang.',
    empty: 'In diesem Stand gibt es keine Ränge von Partnern.',
    unavailable: 'Die Rangliste ist gerade nicht verfügbar.',
  },
  rewards: {
    heading: 'Deine Belohnungen für Empfehlungen',
    welcome: (discount: number) =>
      `Freunde, die du jetzt einlädst, bekommen ${discount}\u00a0% Rabatt auf ihre erste Bestellung.`,
  },
  terms: {
    heading: 'Deine Partnerbedingungen',
    commission:
      'Du erhältst 10 % des Bestellwerts auf alle Produkte von Kunden, die du während der Pre-Launch-Kampagne wirbst. Der Satz gilt für ihre Bestellungen ab dem Vorabzugang bis ein Jahr nach dem offiziellen Start.',
    level:
      'Die Provision gilt auf einer Ebene, für Kunden, die du direkt wirbst.',
    lock: 'Dein Gründungssatz ist für dieses eine Jahr fest.',
    timing:
      'Die Provision beginnt mit berechtigten Bestellungen im Vorabzugang ab dem 12. September 2027.',
    date: 'Vertrag unterschrieben',
    version: 'Vertragsversion',
  },
  settings: {
    heading: 'Einstellungen',
    displayName: 'Anzeigename',
    nameDisclosure:
      'Wenn du einen Anzeigenamen speicherst, sehen andere Partner deine Initialen in der Rangliste. Deinen vollständigen Anzeigenamen sehen sie nur, wenn du ihn teilen möchtest. Lösche den Namen und speichere, um beides zu verbergen.',
    confirmName: 'Diesen Namen für die Rangliste verwenden',
    showOnLeaderboard: 'Meinen Anzeigenamen in der Partner-Rangliste zeigen',
    nonessentialMail: 'Optionale E-Mails zum Partnerprogramm an mich senden',
    save: 'Einstellungen speichern',
  },
  recovery: {
    title: 'Neuen Link für das Partner-Dashboard anfordern',
    description:
      'Fordere einen Ersatz für den privaten Link zu deinem Partner-Dashboard bei Valstara an.',
    line: 'Gib die E-Mail-Adresse ein, die du für deine Partnerschaft verwendet hast.',
    address: 'E-Mail-Adresse',
    submit: 'Neuen Link schicken',
    accepted:
      'Wenn wir deine Adresse einer berechtigten Partnerschaft zuordnen können, schicken wir dir einen neuen Dashboard-Link.',
    challenge:
      'Wir konnten diese Anfrage nicht bestätigen. Bitte versuch es noch einmal.',
    invalid: 'Gib eine gültige E-Mail-Adresse ein.',
    limited:
      'Zu viele Anfragen. Bitte versuch es in ein paar Minuten noch einmal.',
    unavailable:
      'Wir können gerade keine Link-Anfragen annehmen. Bitte versuch es in ein paar Minuten noch einmal.',
  },
  kit: {
    heading: 'Dein Material-Set',
    line: 'Teile deinen Link mit einem QR-Code, einem gedruckten Flyer oder einer fertigen Nachricht. Jedes davon enthält deinen eigenen Link und Code.',
    qrHeading: 'QR-Code',
    qrLabel: (link: string) => `QR-Code für ${link}`,
    downloadPng: 'QR-Code als PNG herunterladen',
    downloadSvg: 'QR-Code als SVG herunterladen',
    flyerHeading: 'Flyer zum Drucken',
    flyerLine:
      'Ein einseitiger Flyer mit deinem QR-Code, deinem Code und dem Willkommensangebot, für A4- oder US-Letter-Papier.',
    flyerAction: 'Deinen Flyer zum Drucken öffnen',
    messagesHeading: 'Nachrichtenvorlagen',
    messagesLine:
      'Kopiere eine Nachricht und poste sie, wo immer du teilst. Dein Link und Code sind schon eingetragen.',
    downloadsHeading: 'Dateien und Videos',
    fileKind: {
      image: 'Bild',
      pdf: 'PDF',
    },
    video: 'Video',
  },
  flyer: {
    title: 'Partner-Flyer',
    description: 'Drucke deinen Partner-Flyer von Valstara.',
    heading: 'Trag dich in die Warteliste von Valstara ein',
    line: 'Valstara verkauft digitale Waren direkt, abgesichert durch die Dreifach-Garantie.',
    scan: 'Scanne den Code oder besuche',
    code: 'Einladungscode',
    perk: (percent: number) =>
      `Trag dich mit diesem Code ein und bestätige deine E-Mail-Adresse, um Vorabzugang und mindestens ${percent}\u00a0% Rabatt auf deine erste Bestellung zu bekommen. ${referralLadderCopy.earlyAccessOpens}`,
    printHeading: 'Diesen Flyer drucken',
    printLine:
      'Drucke diese Seite auf A4- oder US-Letter-Papier. Der Flyer passt auf eine Seite, und sonst wird nichts von dieser Seite gedruckt.',
    back: 'Zurück zu deinem Dashboard',
  },
  welcome: {
    subject: 'Deine Partnerschaft mit Valstara ist aktiv',
    preheader: 'Dein Dashboard, dein Link, dein Code und dein Material-Set.',
    firstLine:
      'Deine Partnerschaft mit Valstara ist aktiv, und dein Link und Code schreiben dir ab jetzt neue Anmeldungen gut.',
    dashboard:
      'Dein privates Dashboard zeigt deine bestätigten Anmeldungen, dein Material-Set und deine Einstellungen. Dieser Link ist 30 Tage gültig, und du kannst im Dashboard jederzeit einen neuen anfordern.',
    checklist: 'In drei Schritten loslegen:',
    steps: [
      '1. Hol dir deinen Code: Er steht unten und in deinem Dashboard.',
      '2. Teile ihn einmal: Poste eine Nachricht aus deinem Material-Set oder drucke deinen Flyer.',
      '3. Sieh deine erste bestätigte Anmeldung: Sie erscheint in deinem Dashboard, sobald dein Freund seine E-Mail-Adresse bestätigt.',
    ],
    kitFiles:
      'In deinem Dashboard findest du auch Dateien und Videos zum Teilen.',
    code: (code: string) => `Code: ${code}`,
    link: (link: string) => `Link: ${link}`,
    action: 'Dein Partner-Dashboard öffnen',
    flyer: 'Deinen Flyer zum Drucken öffnen',
  },
  mail: {
    subject: 'Dein neuer Link zum Partner-Dashboard von Valstara',
    preheader: 'Öffne dein privates Partner-Dashboard.',
    body: 'Dieser private Link ist 30 Tage gültig. Er ersetzt deinen bisherigen Dashboard-Link.',
    action: 'Dein Partner-Dashboard öffnen',
  },
} as const;
