// German copy from docs/translations/de/copy/verification.md.

export const verificationCopy = {
  confirm: {
    body: 'Bestätige deine E-Mail-Adresse',
    next: 'Danach zeigen wir dir deinen Platz und deinen Einladungslink.',
    submit: 'E-Mail-Adresse bestätigen',
  },
  complete: 'Deine E-Mail-Adresse ist bestätigt.',
  completeNext:
    'Dein Platz ist bestätigt. Teile deinen Link, um Belohnungen für Empfehlungen zu erhalten.',
  completeNextNoReferral: 'Dein Platz ist bestätigt.',
  invalid: 'Dieser Bestätigungslink ist nicht verfügbar.',
  invalidHeading: 'Neuen Link anfordern',
  meta: {
    description: 'Bestätige deine E-Mail-Adresse für die Valstara-Warteliste.',
    title: 'E-Mail-Adresse bestätigen',
  },
  referral: {
    label: 'Dein Einladungslink',
    link: 'Teile deinen Einladungslink',
    linkLabel: 'Einladungslink',
    copy: 'Link kopieren',
    copied: 'Link kopiert.',
    copyFailed: 'Markiere den Link und kopiere ihn selbst.',
    share: 'Link teilen',
  },
  resend: {
    emailLabel: 'E-Mail-Adresse',
    javaScriptRequired:
      'Für die Sicherheitsprüfung und einen neuen Link wird JavaScript benötigt.',
    submit: 'Neuen Link anfordern',
  },
  status: {
    label: 'Dein Status auf der Warteliste',
    link: 'Deinen Status ansehen',
  },
} as const;
