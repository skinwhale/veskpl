// Italian copy from docs/translations/it/copy/unsubscribe.md.

export const unsubscribeCopy = {
  meta: {
    title: 'Preferenze email',
    description: 'Scegli quali email ricevere da Valstara.',
  },
  confirm: {
    heading: 'Scegli cosa interrompere',
    body: "Il link in un'email promozionale interrompe le email promozionali. Il link in un'email di servizio interrompe tutte le email. Puoi anche uscire del tutto dalla lista d'attesa.",
    message: "Annulla l'iscrizione a questa email",
    leave: "Esci dalla lista d'attesa e interrompi tutte le email",
  },
  complete: {
    heading: 'La tua scelta è salvata',
    body: 'Abbiamo aggiornato le tue preferenze email.',
  },
  invalid: {
    heading: 'Questo link non è disponibile',
    body: 'Questo link per le preferenze email è scaduto o non è valido.',
  },
  unavailable: {
    heading: 'Non ha funzionato',
    body: 'Non abbiamo salvato la tua scelta. Riprova.',
    retry: 'Riprova',
  },
  rateLimitedHeading: 'Attendi un momento',
  rateLimited: 'Troppi tentativi. Riprova tra qualche minuto.',
  invalidInput: 'Non possiamo usare questa richiesta.',
} as const;
