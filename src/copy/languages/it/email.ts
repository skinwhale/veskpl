// Italian copy from docs/translations/it/copy/email.md.

import { layoutCopy } from './layout.ts';

export const emailCopy = {
  senderName: 'Valstara',
  wordmark: layoutCopy.siteName,
  footer: {
    legalLine: layoutCopy.legalLine,
    supportEmail: layoutCopy.supportEmail,
  },
  seed: {
    subject: (marker: string) => `Test di consegna Valstara ${marker}`,
    text: (marker: string) =>
      `Test di consegna Valstara ${marker}. Usiamo questa casella per controllare la consegna delle email.`,
    broadcastText: (marker: string, url: string) =>
      `Test di invio Valstara ${marker}. Link: ${url}`,
    broadcastHtml: (marker: string, url: string) =>
      `<p>Test di invio Valstara ${marker}.</p><a href="${url}">Valstara</a>`,
  },
  unsubscribe: "Annulla l'iscrizione alle email di Valstara",
  status: "Vedi il tuo stato nella lista d'attesa",
  referral: 'Il tuo link di invito',
  trust: 'Come funziona Valstara',
  rules: 'Leggi il regolamento del giveaway che vale per queste partecipazioni',
  verify: {
    subject: 'Conferma il tuo indirizzo email per Valstara',
    preheader:
      "Conferma il tuo indirizzo email per entrare nella lista d'attesa.",
    firstLine: 'Conferma il tuo indirizzo email per Valstara.',
    body: "Usa il link qui sotto per confermare il tuo posto nella lista d'attesa.",
    action: "Conferma l'indirizzo email",
  },
  reminder: {
    subject: 'Promemoria: conferma il tuo indirizzo email per Valstara',
    preheader:
      "Conferma il tuo indirizzo se vuoi ancora entrare nella lista d'attesa.",
    firstLine: 'Il tuo indirizzo email per Valstara non è ancora confermato.',
    body: "Usa il link qui sotto se vuoi ancora entrare nella lista d'attesa.",
    action: "Conferma l'indirizzo email",
  },
  welcome: {
    subject: "Ti diamo il benvenuto nella lista d'attesa di Valstara",
    preheader:
      'Il tuo link personale, il tuo link di invito e i tuoi dati aggiornati.',
    firstLine: "Il tuo posto nella lista d'attesa di Valstara è confermato.",
    body: 'Qui sotto trovi i tuoi dati aggiornati. Possono cambiare quando le persone che hai invitato confermano il loro indirizzo email.',
    referredByMember:
      "Sei qui grazie all'invito di una persona amica. Se vuoi fare lo stesso, ecco il tuo link.",
  },
  milestone: {
    subject: 'I tuoi premi per gli inviti su Valstara',
    preheader: 'I tuoi coupon e il tuo accesso anticipato, come sono oggi.',
    firstLine: 'Ecco a che punto sono i tuoi premi per gli inviti.',
  },
  statusLink: {
    subject: "Il tuo link personale per la lista d'attesa di Valstara",
    preheader:
      "Il tuo link privato per vedere il tuo stato nella lista d'attesa.",
    firstLine:
      "Ecco il tuo link privato per vedere il tuo stato nella lista d'attesa.",
    body: 'Questo link scade 30 giorni dopo essere stato creato. Se scade, puoi chiederne un altro.',
  },
  receipt: {
    subject: 'La ricevuta delle tue partecipazioni al giveaway di Valstara',
    preheader:
      'Le tue partecipazioni e la versione del regolamento che vale per loro.',
    firstLine: 'Abbiamo registrato le tue partecipazioni al giveaway.',
    count: (entries: number, version: string) =>
      `Hai ${entries} ${entries === 1 ? 'partecipazione' : 'partecipazioni'} secondo la versione ${version} del regolamento.`,
  },
  winner: {
    subject: 'Serve una tua risposta per il premio provvisorio del giveaway',
    preheader:
      'Completa i controlli per la vincita entro la scadenza per rispondere.',
    firstLine: 'Hai vinto in via provvisoria nel giveaway di Valstara.',
    deadline: (date: Date) =>
      `Rispondi entro ${date.toISOString()} per completare i controlli per la vincita previsti dalla sezione 9 del regolamento del giveaway.`,
    action: 'Rispondi per il tuo premio provvisorio',
  },
  weekly: {
    subject:
      "Il tuo aggiornamento settimanale dalla lista d'attesa di Valstara",
    preheader: 'La classifica della settimana per inviti confermati.',
    firstLine:
      "Ecco l'aggiornamento di questa settimana dalla lista d'attesa di Valstara.",
    leaderboardHeading: 'I primi 10 per inviti confermati',
    snapshotAsOf: (asOf: string) => `Classifica aggiornata a: ${asOf}.`,
    empty: 'In classifica non ci sono ancora inviti confermati.',
    entry: (rank: number, handle: string, count: number) =>
      `${rank}. ${handle}: ${count} ${count === 1 ? 'invito confermato' : 'inviti confermati'}`,
    noteHeading: 'Due righe da chi ha fondato Valstara:',
  },
} as const;
