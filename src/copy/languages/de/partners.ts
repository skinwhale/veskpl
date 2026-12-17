// German copy from docs/translations/de/copy/partners.md.

import { signupCopy, signupFormCopy } from './signup.ts';

export const partnersCopy = {
  programme: {
    eyebrow: 'Partnerprogramm',
    cardHeading: 'Als Partner bewerben',
    cardBody:
      'Erzähl uns, wo du Valstara teilen würdest. Der Gründer prüft jede Bewerbung persönlich.',
    apply: 'Für das Partnerprogramm bewerben',
  },
  apply: {
    title: 'Für das Partnerprogramm bewerben',
    description:
      'Bewirb dich, um die Pre-Launch-Kampagne von Valstara mit deinem eigenen Link und Code zu bewerben.',
    heading: 'Für das Partnerprogramm bewerben',
    line: 'Erzähl uns, wie du Valstara teilen würdest. Der Gründer prüft jede Bewerbung persönlich.',
    noJavaScript:
      'Aktiviere JavaScript, um die Sicherheitsprüfung abzuschließen und deine Bewerbung zu senden.',
    summaryLink: 'Mehr über das Partnerprogramm',
    fields: {
      fullName: 'Vollständiger Name',
      emailAddress: 'E-Mail-Adresse',
      emailAddressDescription:
        'An diese Adresse schicken wir einen Bestätigungslink.',
      country: 'Wohnsitzland',
      countryPrompt: 'Land auswählen',
      countryDescription: 'Nur für den Partnervertrag.',
      partnerType: 'Partnertyp',
      typePrompt: 'Typ auswählen',
      types: {
        standard: 'Standard',
        student_ambassador: 'Studentischer Botschafter',
        creator: 'Creator',
      },
      channels: 'Wichtigste Kanäle für deine Empfehlungen',
      channelOptions: {
        tiktok: 'TikTok',
        youtube: 'YouTube',
        instagram: 'Instagram',
        x: 'X',
        discord: 'Discord',
        telegram_whatsapp: 'Telegram- oder WhatsApp-Gruppen',
        newsletter_blog: 'Newsletter oder Blog',
        campus_offline: 'Campus oder offline',
        other: 'Sonstiges',
      },
      handles: 'Profilnamen oder Links',
      handlesDescription:
        'Mindestens einer. Trenne mehrere durch Kommas oder Leerzeichen.',
      audienceSize: 'Ungefähre Reichweite',
      audiencePrompt: 'Bereich auswählen',
      audienceOptions: {
        under_1k: 'Unter 1.000',
        '1k_10k': '1.000 bis 10.000',
        '10k_50k': '10.000 bis 50.000',
        '50k_150k': '50.000 bis 150.000',
        '150k_plus': '150.000 oder mehr',
      },
      promotionPlan: 'Wie willst du Valstara bewerben?',
      promotionPlanDescription: 'Bis zu 500 Zeichen.',
      requestedCode: 'Wunschcode',
      requestedCodeDescription:
        '4 bis 16 Buchstaben und Ziffern. Der Gründer kann ihn bei der Freigabe ändern.',
      university: 'Universität oder Hochschule',
      universityDescription: 'Pflichtfeld für studentische Botschafter.',
      studentEmail: 'Studentische E-Mail-Adresse',
      studentEmailDescription: 'Optional, für studentische Botschafter.',
      companyName: 'Firmenname',
      companyNameDescription:
        'Optional, wenn du dich als Unternehmen bewirbst.',
      age: 'Ich bin mindestens 18 Jahre alt.',
      terms:
        'Ich stimme der Zusammenfassung des Partnerprogramms und der Datenschutzerklärung zu.',
      privacyLink: 'Datenschutzerklärung lesen',
    },
    membership: {
      waitlist:
        'Wenn du deine Bewerbung bestätigst, trägst du dich damit auch in die Warteliste von Valstara ein.',
      waitlistAndGiveaway:
        'Wenn du deine Bewerbung bestätigst, trägst du dich damit auch in die Warteliste von Valstara ein und nimmst am Gewinnspiel teil.',
      waitlistThenGiveaway:
        'Wenn du deine Bewerbung bestätigst, trägst du dich damit auch in die Warteliste von Valstara ein. Am Gewinnspiel nimmst du dadurch nicht teil, denn es ist für Personen ab 18 Jahren: Sobald du bestätigt hast, kannst du auf deiner Statusseite teilnehmen.',
    },
    ageStatement: 'Offen für Personen ab 18 Jahren.',
    freeEntryDisclosure: signupFormCopy.freeEntryDisclosure,
    giveawayRulesLink: signupFormCopy.giveawayRulesLink,
    giveawayRulesLinkEnd: signupFormCopy.giveawayRulesLinkEnd,
    submit: 'Bewerbung senden',
    errors: {
      required: 'Fülle dieses Feld aus.',
      too_long: 'Das ist länger, als das Formular erlaubt.',
      invalid: 'Prüfe dieses Feld.',
      blocked_domain: signupCopy.blockedDomain,
      format: 'Verwende 4 bis 16 Buchstaben und Ziffern, ohne Leerzeichen.',
      blocked: 'Dieser Code kann nicht verwendet werden.',
      taken: 'Dieser Code ist bereits vergeben.',
    },
    alternatives: 'Diese Codes sind frei:',
    refused: 'Prüfe die markierten Felder und sende deine Bewerbung erneut.',
    challengeFailed:
      'Wir konnten diese Anfrage nicht bestätigen. Bitte versuch es noch einmal.',
    rateLimited:
      'Zu viele Bewerbungen über diese Verbindung. Bitte warte ein paar Minuten und versuch es dann noch einmal.',
    unavailable:
      'Wir können gerade keine Bewerbungen annehmen. Bitte versuch es in ein paar Minuten noch einmal.',
    paused:
      'Bewerbungen für das Partnerprogramm sind pausiert. Bitte schau später wieder vorbei.',
    pausedHeading: 'Bewerbungen sind pausiert',
    accepted: {
      heading: 'Sieh in dein Postfach',
      line: 'Wenn sich diese Adresse bewerben kann, haben wir ihr einen Bestätigungslink geschickt. Deine Bewerbung zählt, sobald du sie bestätigst.',
    },
    confirm: {
      heading: 'Bestätige deine Bewerbung',
      line: 'Bestätige, um deine Bewerbung zur Prüfung an den Gründer zu senden.',
      button: 'Bewerbung bestätigen',
    },
    confirmed: {
      heading: 'Bewerbung eingegangen',
      line: 'Danke. Der Gründer prüft jede Bewerbung persönlich und antwortet per E-Mail.',
    },
    invalid: {
      heading: 'Dieser Link ist nicht verfügbar',
      line: 'Bewirb dich noch einmal, um einen neuen Bestätigungslink zu erhalten.',
      apply: 'Erneut bewerben',
    },
  },
  email: {
    confirm: {
      subject: 'Bestätige deine Bewerbung als Valstara-Partner',
      preheader:
        'Bestätige deine E-Mail-Adresse, um deine Bewerbung zu senden.',
      firstLine: 'Bestätige deine Bewerbung als Valstara-Partner.',
      body: 'Bestätige über den Link unten deine E-Mail-Adresse. Erst dann zählt deine Bewerbung, und mit der Bestätigung trägst du dich auch in die Warteliste von Valstara ein. Wenn du dich nicht beworben hast, ignoriere diese E-Mail.',
      action: 'Bewerbung bestätigen',
    },
    received: {
      subject: 'Deine Bewerbung als Valstara-Partner ist eingegangen',
      preheader: 'Der Gründer prüft jede Bewerbung persönlich.',
      firstLine: 'Deine Bewerbung als Partner ist bei uns eingegangen.',
      body: 'Der Gründer prüft jede Bewerbung persönlich und antwortet per E-Mail. Mehr musst du im Moment nicht tun.',
      action: 'Mehr über das Partnerprogramm',
    },
    approved: {
      subject: 'Deine Bewerbung als Valstara-Partner ist angenommen',
      preheader: 'Als Nächstes folgt dein Partnervertrag.',
      firstLine: 'Deine Bewerbung als Partner ist angenommen.',
      body: 'Dein Vertrag kommt in Kürze per E-Mail von signfree.io. Dein Code und dein Link werden aktiv, sobald dein unterschriebener Vertrag erfasst ist, und wir schreiben dir, wenn es so weit ist.',
      action: 'Mehr über das Partnerprogramm',
    },
    rejected: {
      subject: 'Deine Bewerbung als Valstara-Partner',
      preheader: 'Danke für deine Bewerbung für das Partnerprogramm.',
      firstLine:
        'Danke für deine Bewerbung für das Partnerprogramm von Valstara.',
      body: 'Wir können dir dieses Mal keine Partnerschaft anbieten. Dein Platz auf der Warteliste bleibt unverändert, und du kannst dich gern später noch einmal bewerben.',
    },
    invite: {
      subject:
        'Eine Einladung zur Bewerbung für das Partnerprogramm von Valstara',
      preheader:
        'Du kannst dich bewerben, um Valstara mit deinem eigenen Code zu empfehlen.',
      firstLine: (threshold: number) =>
        `${threshold} von dir eingeladene Personen haben ihren Platz auf der Warteliste von Valstara bestätigt.`,
      body: 'Wir laden dich ein, dich für das Partnerprogramm von Valstara zu bewerben. Partner empfehlen Valstara mit ihrem eigenen Link und Code und können eine Provision verdienen, sobald der Vorabzugang startet. Die Bedingungen stehen auf der Seite des Programms.',
      review:
        'Der Bewerbungslink trägt deine E-Mail-Adresse schon ein. Der Gründer prüft jede Bewerbung persönlich.',
      action: 'Für das Partnerprogramm bewerben',
      programme: 'Mehr über das Partnerprogramm',
    },
    firstSignup: {
      subject: 'Die erste von dir geworbene Anmeldung ist bestätigt',
      preheader:
        'Eine von dir eingeladene Person hat ihre E-Mail-Adresse bestätigt.',
      firstLine:
        'Die erste Anmeldung über deinen Partnerlink oder Code ist bestätigt.',
      body: 'Jemand, der sich über deinen Partnerlink oder Code angemeldet hat, hat seine E-Mail-Adresse bestätigt und zählt jetzt zu deinen bestätigten Anmeldungen.',
      dashboard:
        'Dein privates Dashboard zeigt deine Zahlen. Du öffnest es über den Link in deiner Willkommens-E-Mail als Partner. Wenn du diesen Link nicht mehr hast, kannst du einen neuen anfordern.',
      action: 'Neuen Dashboard-Link anfordern',
    },
    digest: {
      subject: (period: string) =>
        `Deine Partner-Übersicht von Valstara für ${period}`,
      preheader:
        'Deine bestätigten Anmeldungen, dein Rang und das Wachstum der Warteliste, mit einer Notiz vom Gründer.',
      firstLine: (period: string) =>
        `Hier ist deine Partner-Übersicht von Valstara für ${period}.`,
      monthLabel: (month: string, year: number) => `${month} ${year}`,
      weekLabel: (week: number, year: number) =>
        `Kalenderwoche ${week}/${year}`,
      months: [
        'Januar',
        'Februar',
        'März',
        'April',
        'Mai',
        'Juni',
        'Juli',
        'August',
        'September',
        'Oktober',
        'November',
        'Dezember',
      ],
      noteHeading: 'Eine Notiz vom Gründer:',
      confirmedInPeriod: (period: string, count: number) =>
        `Bestätigte Anmeldungen (${period}): ${count.toLocaleString('de-DE')}`,
      confirmedTotal: (count: number) =>
        `Bestätigte Anmeldungen insgesamt: ${count.toLocaleString('de-DE')}`,
      rank: (rank: number, asOf: string) =>
        `Dein Rang in der Partner-Rangliste: ${rank} (Stand: ${asOf})`,
      unranked: (asOf: string) =>
        `Du hast keinen Rang in der Partner-Rangliste (Stand: ${asOf}).`,
      rankUnavailable: 'Die Partner-Rangliste ist gerade nicht verfügbar.',
      categories: 'Umfragekategorien unter deinen bestätigten Anmeldungen:',
      category: (label: string, count: number) =>
        `${label}: ${count.toLocaleString('de-DE')}`,
      waitlistInPeriod: (period: string, count: number) =>
        `Personen, die ihren Platz auf der Warteliste bestätigt haben (${period}): ${count.toLocaleString('de-DE')}`,
      waitlistTotal: (count: number) =>
        `Personen mit bestätigtem Platz auf der Warteliste: ${count.toLocaleString('de-DE')}`,
      dashboard:
        'Dein privates Dashboard zeigt deine Zahlen. Du öffnest es über den Link in deiner Willkommens-E-Mail als Partner. Wenn du diesen Link nicht mehr hast, kannst du einen neuen anfordern.',
      choice:
        'Du bekommst diese Übersicht, weil du optionale E-Mails zum Partnerprogramm gewählt hast. Wenn du dich davon abmeldest, schaltest du nur diese Wahl aus: Deine Partnerschaft, dein Platz auf der Warteliste und deine übrigen Partner-E-Mails bleiben unverändert.',
      action: 'Neuen Dashboard-Link anfordern',
    },
    announcement: {
      preheader: 'Eine Mitteilung aus dem Partnerprogramm von Valstara.',
      dashboard:
        'Dein privates Dashboard zeigt deine Zahlen. Du öffnest es über den Link in deiner Willkommens-E-Mail als Partner. Wenn du diesen Link nicht mehr hast, kannst du einen neuen anfordern.',
      choice:
        'Du bekommst diese Mitteilung, weil du optionale E-Mails zum Partnerprogramm gewählt hast. Wenn du dich davon abmeldest, schaltest du nur diese Wahl aus: Deine Partnerschaft, dein Platz auf der Warteliste und deine übrigen Partner-E-Mails bleiben unverändert.',
      action: 'Neuen Dashboard-Link anfordern',
    },
  },
} as const;
