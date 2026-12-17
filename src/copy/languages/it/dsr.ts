// Italian copy from docs/translations/it/copy/dsr.md.

export const dsrCopy = {
  title: 'I tuoi dati',
  description:
    "Chiedi una copia dei tuoi dati o cancella la tua registrazione nella lista d'attesa.",
  export: {
    heading: 'Scarica i tuoi dati',
    body: "Conferma per scaricare i dati che abbiamo sulla tua registrazione nella lista d'attesa.",
    button: 'Scarica i miei dati',
    subject: 'Il tuo link per scaricare i dati',
    preheader: 'Conferma la tua richiesta di scaricare i tuoi dati.',
  },
  delete: {
    heading: 'Cancella i tuoi dati',
    body: "Conferma per fermare il trattamento della tua registrazione nella lista d'attesa e chiedere la cancellazione. L'informativa sulla privacy spiega quali registrazioni dell'assegnazione dei premi, backup e registri di consegna conserviamo.",
    button: 'Chiedi la cancellazione',
    subject: 'Conferma la tua richiesta di cancellazione',
    preheader:
      "Conferma la tua richiesta di cancellare la tua registrazione nella lista d'attesa.",
  },
  emailBody:
    'Usa questo link per confermare la tua richiesta. Vale 24 ore. Se non hai fatto tu questa richiesta, non devi fare nulla.',
  accepted:
    "Se questo indirizzo ha una registrazione nella lista d'attesa, ti mandiamo via email un link di conferma.",
  pending:
    'Se la tua richiesta di cancellazione è stata confermata, il trattamento è stato fermato e la cancellazione è in corso.',
  exportUsed:
    'Questo link è già stato usato. Se ti serve una nuova copia, chiedi un altro link.',
  invalid:
    'Questo link non è disponibile. Chiedi un altro link con il tuo indirizzo email.',
  unavailable:
    'Al momento non possiamo completare questa richiesta. Riprova tra poco.',
  rateLimited: 'Troppi tentativi. Riprova tra 15 minuti.',
  challengeFailed: 'Non è andata a buon fine. Riprova.',
  request: 'Mandami un link di conferma via email',
  email: 'Indirizzo email',
  noJavaScript: 'Attiva JavaScript per chiedere un link di conferma.',
  privacy: "Leggi l'informativa sulla privacy",
} as const;
