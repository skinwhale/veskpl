// Polish copy from docs/translations/pl/copy/verification.md.

export const verificationCopy = {
  confirm: {
    body: 'Potwierdź adres e-mail',
    next: 'Potem pokażemy ci twoje miejsce i link polecający.',
    submit: 'Potwierdź adres e-mail',
  },
  complete: 'Twój adres e-mail jest potwierdzony.',
  completeNext:
    'Twoje miejsce jest potwierdzone. Udostępnij swój link i zdobywaj nagrody za polecenia.',
  completeNextNoReferral: 'Twoje miejsce jest potwierdzone.',
  invalid: 'Ten link potwierdzający jest niedostępny.',
  invalidHeading: 'Poproś o nowy link',
  meta: {
    description:
      'Potwierdź adres e-mail podany na liście oczekujących Valstara.',
    title: 'Potwierdź adres e-mail',
  },
  referral: {
    label: 'Twój link polecający',
    link: 'Udostępnij swój link polecający',
    linkLabel: 'Link polecający',
    copy: 'Kopiuj link',
    copied: 'Link skopiowany.',
    copyFailed: 'Zaznacz link i skopiuj go ręcznie.',
    share: 'Udostępnij link',
  },
  resend: {
    emailLabel: 'Adres e-mail',
    javaScriptRequired:
      'Do przejścia weryfikacji bezpieczeństwa i wysłania prośby o nowy link potrzebny jest JavaScript.',
    submit: 'Poproś o nowy link',
  },
  status: {
    label: 'Twój status na liście oczekujących',
    link: 'Zobacz swój status',
  },
} as const;
