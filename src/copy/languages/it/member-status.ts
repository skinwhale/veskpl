// Italian copy from docs/translations/it/copy/member-status.md.

import { marketingOptInCopy, marketingOptInSixteenCopy } from './marketing.ts';
import { signupFormCopy } from './signup.ts';

export const memberStatusCopy = {
  authenticated: {
    body: "Questa pagina privata mostra i dati della lista d'attesa collegati a questo link.",
    confirmedReferrals: 'Inviti confermati',
    entries: 'Partecipazioni al giveaway',
    giveaway: 'Giveaway',
    notEntered: 'Non partecipi',
    heading: "Il tuo stato nella lista d'attesa",
    rank: 'La tua posizione',
    rankUnavailable: 'Al momento non in classifica',
    status: 'Stato',
    statusValues: {
      verified: 'Email confermata',
    },
    wave: 'Il tuo accesso',
    earlyAccess: 'Accesso anticipato',
    earlyAccessNotYet: 'Non ancora',
    wavePending: 'Non ancora assegnato',
  },
  referral: {
    copied: 'Link di invito copiato.',
    copy: 'Copia il link di invito',
    copyFailed: 'Copia non riuscita. Seleziona il link e copialo a mano.',
    heading: 'Il tuo link di invito',
    linkLabel: 'Link di invito',
    share: 'Condividi il link',
  },
  rewards: {
    heading: 'I tuoi coupon',
    empty: (threshold: number) =>
      `Nessun coupon per ora. Il primo si sblocca a ${threshold} inviti confermati.`,
  },
  preferences: {
    heading: 'Preferenze',
  },
  survey: {
    heading: 'Aggiorna le tue preferenze per il lancio',
    submit: 'Salva le preferenze aggiornate',
  },
  marketing: {
    heading: 'Email promozionali',
    enabled: 'Attive',
    disabled: 'Disattivate',
    wording: marketingOptInCopy.wording,
    turnOn: 'Attiva le email promozionali',
    turnOff: 'Disattiva le email promozionali',
    saved: 'Abbiamo aggiornato la tua preferenza per le email promozionali.',
    paused:
      'Al momento questa preferenza non è disponibile. Riprova più tardi.',
    invalidInput: 'Scegli una preferenza per le email e riprova.',
    challengeFailed:
      'Il controllo di sicurezza non è andato a buon fine. Riprova.',
    rateLimited: 'Troppi tentativi. Riprova tra qualche minuto.',
    unavailable:
      'Al momento non siamo riusciti a salvare questa preferenza. Riprova più tardi.',
    javaScriptRequired:
      'Per completare il controllo di sicurezza serve JavaScript.',
    sixteen: {
      wording: marketingOptInSixteenCopy.wording,
      affirmation: 'Ho almeno 16 anni',
      required:
        'Per attivare le email promozionali, conferma di avere almeno 16 anni.',
    },
    grantPaused: 'Al momento non è possibile attivare le email promozionali.',
  },
  giveaway: {
    heading: 'Il giveaway',
    body: 'Non partecipi al giveaway. Il giveaway è riservato a chi ha almeno 18 anni.',
    bodyHeld:
      'Le partecipazioni che hai già restano tue. Per ottenerne di nuove, spunta la casella qui sotto. Il giveaway è riservato a chi ha almeno 18 anni.',
    optIn: signupFormCopy.ageThirteen.giveawayOptIn,
    submit: 'Partecipa al giveaway',
    saved: 'Ora partecipi al giveaway.',
    rulesLink: signupFormCopy.giveawayRulesLink,
    rulesLinkEnd: signupFormCopy.giveawayRulesLinkEnd,
    freeEntry: signupFormCopy.freeEntryDisclosure,
    closed: 'Le partecipazioni al giveaway sono chiuse.',
    paused:
      'Al momento non è possibile partecipare al giveaway. Riprova più tardi.',
    invalidInput: 'Spunta la casella per partecipare al giveaway.',
    challengeFailed:
      'Il controllo di sicurezza non è andato a buon fine. Riprova.',
    rateLimited: 'Troppi tentativi. Riprova tra qualche minuto.',
    unavailable:
      'Al momento non siamo riusciti a salvare la tua scelta. Riprova più tardi.',
    javaScriptRequired:
      'Per completare il controllo di sicurezza serve JavaScript.',
  },
  dataRights: {
    heading: 'I tuoi dati',
  },
  leave: {
    heading: "Esci dalla lista d'attesa",
    body: 'Così smettiamo di inviare qualsiasi email di Valstara a questo indirizzo.',
    submit: "Esci dalla lista d'attesa e interrompi tutte le email",
    saved:
      "Hai lasciato la lista d'attesa. Non scriveremo più a questo indirizzo.",
    invalidInput: 'Non possiamo usare questa richiesta.',
    challengeFailed:
      'Il controllo di sicurezza non è andato a buon fine. Riprova.',
    rateLimited: 'Troppi tentativi. Riprova tra qualche minuto.',
    unavailable: 'Non abbiamo salvato la tua scelta. Riprova.',
    javaScriptRequired:
      'Per completare il controllo di sicurezza serve JavaScript.',
  },
  left: {
    heading: "Non sei più nella lista d'attesa",
    body: 'Non invieremo più email a questo indirizzo.',
  },
  disabled: {
    body: "Al momento la pagina personale non è disponibile. Il tuo posto nella lista d'attesa non cambia.",
    heading: 'Pagina personale non disponibile',
  },
  meta: {
    description: "Vedi il tuo stato nella lista d'attesa di Valstara.",
    title: "Il tuo stato nella lista d'attesa",
  },
  recovery: {
    body: 'Chiedi un nuovo link privato via email.',
    challengeFailed:
      'Il controllo di sicurezza non è andato a buon fine. Riprova.',
    heading: 'Chiedi un nuovo link personale',
    javaScriptRequired:
      'Per completare il controllo di sicurezza serve JavaScript.',
    sent: 'Se questo link si può rinnovare, ti arriverà via email un nuovo link.',
    submit: 'Mandami un nuovo link via email',
  },
} as const;
