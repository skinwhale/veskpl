// Italian copy from docs/translations/it/copy/giveaway-award.md.

export const giveawayAwardCopy = {
  meta: {
    title: 'Premio del giveaway',
    description:
      'Rispondi sul tuo premio provvisorio del giveaway di Valstara.',
  },
  heading: 'Il tuo premio del giveaway',
  unavailable:
    "Questo link per il premio non è disponibile. Controlla il link nell'email.",
  paused: 'Al momento non è possibile rispondere sui premi. Riprova più tardi.',
  challengeFailed:
    'Il controllo di sicurezza non è andato a buon fine. Riprova.',
  rateLimited: 'Troppi tentativi. Riprova tra qualche minuto.',
  invalidInput: 'Controlla la tua risposta e riprova.',
  saved: 'Abbiamo registrato la tua risposta.',
  replaced:
    'In base al regolamento pubblicato non hai i requisiti per questo premio.',
  checks: {
    heading: 'Conferma di avere i requisiti',
    country: 'Paese di residenza (codice del paese di due lettere)',
    age: 'Confermo di avere almeno 18 anni.',
    skill: 'Se vivi in Canada: quanto fa (8 × 7) − 6?',
    publicity:
      "Autorizzo separatamente l'uso di una foto o di una testimonianza che fornisco.",
    submit: 'Invia la mia risposta',
  },
  substitution: {
    heading: 'Scegli una sostituzione',
    body: 'Un prodotto del tuo pacchetto non è disponibile. Scegli beni sostitutivi in modo che il pacchetto mantenga almeno il valore al dettaglio indicato, oppure rifiuta le sostituzioni e ricevi in denaro il valore al dettaglio del prodotto non disponibile.',
    replacement: 'Scegli questi beni sostitutivi',
    decline:
      'Non voglio beni sostitutivi; pagatemi in denaro il valore al dettaglio del prodotto non disponibile.',
    deadline: (at: Date) =>
      `Scegli entro ${at.toISOString()}. Se non scegli, si applica l'opzione in denaro.`,
    product: (name: string, cents: number) =>
      `${name}: ${(cents / 100).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`,
  },
  confirmed: 'Il tuo premio è confermato.',
  cash: 'Abbiamo registrato la sostituzione in denaro per questo premio.',
  replacement: 'Abbiamo registrato la tua scelta di sostituzione.',
  exhausted: 'Non restano riserve per questo premio.',
  javaScriptRequired:
    'Per completare il controllo di sicurezza serve JavaScript.',
} as const;
