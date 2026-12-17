// Italian copy from docs/translations/it/copy/error-pages.md.

export const errorPagesCopy = {
  notFound: {
    meta: {
      title: 'Pagina non trovata',
      description:
        'Questa pagina di Valstara non esiste o ha cambiato indirizzo.',
    },
    heading: 'Non troviamo questa pagina',
    body: 'Il link potrebbe contenere un errore di battitura, oppure la pagina ha cambiato indirizzo.',
  },
  serverError: {
    meta: {
      title: 'Qualcosa è andato storto',
      description: 'Al momento Valstara non riesce a caricare questa pagina.',
    },
    heading: 'Qualcosa è andato storto da parte nostra',
    body: 'Riprova tra qualche minuto.',
  },
  home: 'Vai alla home page',
  legit: 'Valstara è affidabile?',
} as const;
