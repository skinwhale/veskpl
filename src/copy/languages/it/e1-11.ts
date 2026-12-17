// Italian copy from docs/translations/it/copy/e1-11.md.

export const thinSliceCopy = {
  challengeFailed:
    'Non siamo riusciti a verificare questa iscrizione. Riprova.',
  signupTitle: "Lista d'attesa Valstara",
  signupDescription:
    "Iscriviti alla lista d'attesa di Valstara e conferma la tua email per assicurarti il posto.",
  verifyTitle: 'Conferma la tua email',
  verifyDescription:
    "Conferma il tuo indirizzo email per la lista d'attesa di Valstara.",
  invalidInput: 'Inserisci un indirizzo email valido.',
  rateLimited: 'Troppi tentativi. Riprova tra qualche minuto.',
  signupComplete: 'Cerca il link di conferma nella tua casella di posta.',
  signupSubmit: "Iscriviti alla lista d'attesa",
  unavailable:
    "La lista d'attesa è temporaneamente non disponibile. Riprova tra poco.",
  verificationComplete: 'Il tuo indirizzo email è confermato.',
  verificationInvalid: 'Questo link di conferma non è disponibile.',
  verificationSubject:
    "Conferma la tua email per la lista d'attesa di Valstara",
  verificationText: (verificationUrl: string) =>
    `Conferma la tua email per la lista d'attesa: ${verificationUrl}`,
} as const;
