// Italian copy from docs/translations/it/copy/signup.md.

import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';

export const signupCopy = {
  pending: 'Grazie. Se ci sono altri passaggi, te li indicheremo via email.',
  referralUnavailable:
    'Non siamo riusciti ad applicare questo codice di invito.',
  paused:
    "Al momento non accettiamo nuove iscrizioni. Torna tra poco: la lista d'attesa riaprirà presto.",
  invalidInput: 'Inserisci un indirizzo email valido.',
  invalidEmail: 'Inserisci un indirizzo email valido.',
  blockedDomain:
    "Usa un indirizzo email permanente per iscriverti alla lista d'attesa.",
  challengeFailed: 'Non siamo riusciti a confermare questa richiesta. Riprova.',
  rateLimited: 'Troppi tentativi. Riprova tra qualche minuto.',
  rateLimitedWait: (minutes: number) =>
    `Troppi tentativi. Riprova tra ${minutes} ${minutes === 1 ? 'minuto' : 'minuti'}.`,
  unavailable:
    'Al momento non possiamo accettare iscrizioni. Riprova tra qualche minuto.',
  internal: 'Qualcosa è andato storto. Riprova tra qualche minuto.',
  formChanged:
    "Questo modulo è cambiato da quando l'hai aperto. Ricarica la pagina per vedere il modulo aggiornato, poi iscriviti di nuovo.",
} as const;

export const signupFormCopy = {
  javaScriptRequired:
    "Serve JavaScript per completare il controllo di sicurezza e iscriverti alla lista d'attesa.",
  challengePending: 'Controllo di sicurezza in corso…',
  challengeUnavailable:
    'Non siamo riusciti a completare il controllo di sicurezza. Riprova.',
  submitting: "Ti stiamo aggiungendo alla lista d'attesa…",
  connection:
    "Al momento non riusciamo a raggiungere la lista d'attesa. Controlla la connessione e riprova.",
  emailRequired: 'Inserisci il tuo indirizzo email.',
  referralToggle: 'Hai un codice di invito?',
  referralLabel: 'Codice di invito',
  marketing: marketingOptInCopy,
  giveawayAgeStatement: 'Il giveaway è riservato a chi ha almeno 18 anni.',
  ageThirteen: {
    ageStatement: 'Aperto a chi ha almeno 13 anni.',
    marketing: marketingOptInSixteenCopy,
    giveawayOptIn: 'Ho almeno 18 anni, iscrivimi al giveaway',
  },
  freeEntryDisclosure: 'Nessun acquisto necessario.',
  giveawayRulesLink: 'Leggi il regolamento del giveaway',
  giveawayRulesLinkEnd: '.',
  successHeading: 'Controlla la posta',
  successStep:
    "Se ti arriva un'email da Valstara, aprila e clicca sul link per confermare il tuo indirizzo. Finché non lo fai, non conta nulla.",
  differentAddress: 'Usa un altro indirizzo',
  resendLink: 'Invia di nuovo il link',
  barLabel: "Iscriviti alla lista d'attesa",
  barEmailLabel: 'Indirizzo email',
  barClose: 'Chiudi',
  barConfirmation: 'Controlla la posta.',
} as const;
