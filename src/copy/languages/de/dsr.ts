// German copy from docs/translations/de/copy/dsr.md.

export const dsrCopy = {
  title: 'Deine Daten',
  description:
    'Fordere eine Kopie deiner Daten an oder lass deinen Eintrag auf der Warteliste löschen.',
  export: {
    heading: 'Deine Daten herunterladen',
    body: 'Bestätige, um die Daten zu deinem Eintrag auf der Warteliste herunterzuladen.',
    button: 'Meine Daten herunterladen',
    subject: 'Dein Link zum Herunterladen deiner Daten',
    preheader: 'Bestätige deine Anfrage, deine Daten herunterzuladen.',
  },
  delete: {
    heading: 'Deine Daten löschen',
    body: 'Bestätige, um die Verarbeitung deines Eintrags auf der Warteliste zu beenden und die Löschung zu beantragen. Die Datenschutzerklärung erklärt, welche Unterlagen zu Gewinnen, Sicherungskopien und Zustellprotokolle wir aufbewahren.',
    button: 'Löschung beantragen',
    subject: 'Bestätige deinen Löschantrag',
    preheader:
      'Bestätige deine Anfrage, deinen Eintrag auf der Warteliste zu löschen.',
  },
  emailBody:
    'Bestätige deine Anfrage über diesen Link. Er ist 24 Stunden gültig. Wenn du die Anfrage nicht gestellt hast, musst du nichts tun.',
  accepted:
    'Wenn es zu dieser Adresse einen Eintrag auf der Warteliste gibt, schicken wir dir einen Bestätigungslink per E-Mail.',
  pending:
    'Wenn dein Löschantrag bestätigt wurde, ist die Verarbeitung beendet und die Löschung läuft.',
  exportUsed:
    'Dieser Link wurde schon verwendet. Fordere einen neuen Link an, wenn du eine neue Kopie brauchst.',
  invalid:
    'Dieser Link ist nicht verfügbar. Fordere mit deiner E-Mail-Adresse einen neuen Link an.',
  unavailable:
    'Wir können diese Anfrage gerade nicht abschließen. Bitte versuch es gleich noch einmal.',
  rateLimited: 'Zu viele Versuche. Bitte versuch es in 15 Minuten erneut.',
  challengeFailed: 'Das hat nicht geklappt. Bitte versuch es erneut.',
  request: 'Bestätigungslink per E-Mail anfordern',
  email: 'E-Mail-Adresse',
  noJavaScript: 'Aktiviere JavaScript, um einen Bestätigungslink anzufordern.',
  privacy: 'Datenschutzerklärung lesen',
} as const;
