// Italian copy from docs/translations/it/copy/partners.md.

import { signupCopy, signupFormCopy } from './signup.ts';

export const partnersCopy = {
  programme: {
    eyebrow: 'Programma partner',
    cardHeading: 'Candidati come partner',
    cardBody:
      'Raccontaci dove condivideresti Valstara. Chi ha fondato Valstara esamina personalmente ogni candidatura.',
    apply: 'Candidati al programma partner',
  },
  apply: {
    title: 'Candidati al programma partner',
    description:
      'Candidati per promuovere la campagna di prelancio di Valstara con il tuo link e il tuo codice.',
    heading: 'Candidati al programma partner',
    line: 'Raccontaci come condivideresti Valstara. Chi ha fondato Valstara esamina personalmente ogni candidatura.',
    noJavaScript:
      'Attiva JavaScript per completare il controllo di sicurezza e inviare la candidatura.',
    summaryLink: 'Leggi come funziona il programma partner',
    fields: {
      fullName: 'Nome e cognome',
      emailAddress: 'Indirizzo email',
      emailAddressDescription:
        'A questo indirizzo ti mandiamo un link di conferma.',
      country: 'Paese di residenza',
      countryPrompt: 'Scegli il tuo paese',
      countryDescription: 'Serve solo per il contratto di partner.',
      partnerType: 'Tipo di partner',
      typePrompt: 'Scegli un tipo',
      types: {
        standard: 'Standard',
        student_ambassador: 'Ambassador universitario',
        creator: 'Creator',
      },
      channels: 'Canali principali di promozione',
      channelOptions: {
        tiktok: 'TikTok',
        youtube: 'YouTube',
        instagram: 'Instagram',
        x: 'X',
        discord: 'Discord',
        telegram_whatsapp: 'Gruppi Telegram o WhatsApp',
        newsletter_blog: 'Newsletter o blog',
        campus_offline: 'Università o di persona',
        other: 'Altro',
      },
      handles: 'Profili o link',
      handlesDescription:
        'Almeno uno. Se sono più di uno, separali con virgole o spazi.',
      audienceSize: 'Dimensione approssimativa del pubblico',
      audiencePrompt: 'Scegli una fascia',
      audienceOptions: {
        under_1k: 'Meno di 1.000',
        '1k_10k': 'Da 1.000 a 10.000',
        '10k_50k': 'Da 10.000 a 50.000',
        '50k_150k': 'Da 50.000 a 150.000',
        '150k_plus': '150.000 o più',
      },
      promotionPlan: 'Come promuoverai Valstara?',
      promotionPlanDescription: 'Massimo 500 caratteri.',
      requestedCode: 'Codice preferito',
      requestedCodeDescription:
        'Da 4 a 16 lettere e numeri. Chi ha fondato Valstara può cambiarlo quando approva la candidatura.',
      university: 'Università o istituto',
      universityDescription: 'Obbligatorio per gli ambassador universitari.',
      studentEmail: 'Email universitaria',
      studentEmailDescription: 'Facoltativa, per gli ambassador universitari.',
      companyName: "Nome dell'azienda",
      companyNameDescription: 'Facoltativo, se ti candidi come azienda.',
      age: 'Ho almeno 18 anni.',
      terms:
        "Accetto il riepilogo del programma partner e l'informativa sulla privacy.",
      privacyLink: "Leggi l'informativa sulla privacy",
    },
    membership: {
      waitlist:
        "Confermando la candidatura ti iscrivi anche alla lista d'attesa di Valstara.",
      waitlistAndGiveaway:
        "Confermando la candidatura ti iscrivi anche alla lista d'attesa di Valstara e partecipi al giveaway.",
      waitlistThenGiveaway:
        "Confermando la candidatura ti iscrivi anche alla lista d'attesa di Valstara. Non partecipi però al giveaway, che è riservato a chi ha almeno 18 anni: dopo la conferma, puoi partecipare dalla tua pagina personale.",
    },
    ageStatement: 'Aperto a chi ha almeno 18 anni.',
    freeEntryDisclosure: signupFormCopy.freeEntryDisclosure,
    giveawayRulesLink: signupFormCopy.giveawayRulesLink,
    giveawayRulesLinkEnd: signupFormCopy.giveawayRulesLinkEnd,
    submit: 'Invia la candidatura',
    errors: {
      required: 'Compila questo campo.',
      too_long: 'Il testo è più lungo di quanto consenta il modulo.',
      invalid: 'Controlla questo campo.',
      blocked_domain: signupCopy.blockedDomain,
      format: 'Usa da 4 a 16 lettere e numeri, senza spazi.',
      blocked: 'Questo codice non si può usare.',
      taken: 'Questo codice è già in uso.',
    },
    alternatives: 'Questi codici sono disponibili:',
    refused: 'Controlla i campi segnalati e invia di nuovo la candidatura.',
    challengeFailed:
      'Non siamo riusciti a confermare questa richiesta. Riprova.',
    rateLimited:
      'Troppe candidature da questa connessione. Aspetta qualche minuto e riprova.',
    unavailable:
      'Al momento non possiamo ricevere candidature. Riprova tra qualche minuto.',
    paused:
      'Le candidature al programma partner sono sospese. Torna più tardi.',
    pausedHeading: 'Le candidature sono sospese',
    accepted: {
      heading: 'Controlla la tua email',
      line: 'Se questo indirizzo può candidarsi, gli abbiamo mandato un link di conferma. La candidatura conta da quando la confermi.',
    },
    confirm: {
      heading: 'Conferma la tua candidatura',
      line: 'Conferma per inviare la candidatura a chi ha fondato Valstara, che la esaminerà.',
      button: 'Conferma la candidatura',
    },
    confirmed: {
      heading: 'Candidatura ricevuta',
      line: 'Grazie. Chi ha fondato Valstara esamina personalmente ogni candidatura e risponde via email.',
    },
    invalid: {
      heading: 'Questo link non è disponibile',
      line: 'Candidati di nuovo per ricevere un nuovo link di conferma.',
      apply: 'Candidati di nuovo',
    },
  },
  email: {
    confirm: {
      subject: 'Conferma la tua candidatura come partner Valstara',
      preheader: 'Conferma il tuo indirizzo email per inviare la candidatura.',
      firstLine: 'Conferma la tua candidatura come partner Valstara.',
      body: "Usa il link qui sotto per confermare il tuo indirizzo email. La candidatura conta da quando lo fai, e con la conferma ti iscrivi anche alla lista d'attesa di Valstara. Se la candidatura non l'hai inviata tu, ignora questa email.",
      action: 'Conferma la candidatura',
    },
    received: {
      subject: 'Abbiamo ricevuto la tua candidatura come partner Valstara',
      preheader:
        'Chi ha fondato Valstara esamina personalmente ogni candidatura.',
      firstLine: 'Abbiamo ricevuto la tua candidatura come partner.',
      body: 'Chi ha fondato Valstara esamina personalmente ogni candidatura e risponde via email. Per ora non devi fare altro.',
      action: 'Leggi come funziona il programma partner',
    },
    approved: {
      subject: 'La tua candidatura come partner Valstara è stata approvata',
      preheader: 'Il prossimo passo è il tuo contratto di partner.',
      firstLine: 'La tua candidatura come partner è stata approvata.',
      body: 'Il contratto ti arriverà a breve via email da signfree.io. Il tuo codice e il tuo link si attivano quando registriamo il contratto firmato, e te lo diciamo via email.',
      action: 'Leggi come funziona il programma partner',
    },
    rejected: {
      subject: 'La tua candidatura come partner Valstara',
      preheader: 'Grazie per la tua candidatura al programma partner.',
      firstLine:
        'Grazie per la tua candidatura al programma partner di Valstara.',
      body: "Questa volta non possiamo offrirti una collaborazione. Il tuo posto nella lista d'attesa non cambia, e puoi candidarti di nuovo più avanti.",
    },
    invite: {
      subject: 'Un invito a candidarti al programma partner di Valstara',
      preheader: 'Puoi candidarti per promuovere Valstara con il tuo codice.',
      firstLine: (threshold: number) =>
        `${threshold} persone che hai invitato hanno confermato il loro posto nella lista d'attesa di Valstara.`,
      body: "Ti invitiamo a candidarti al programma partner di Valstara. I partner promuovono Valstara con il proprio link e il proprio codice, e possono guadagnare una commissione quando apre l'accesso anticipato. Le condizioni sono nella pagina del programma.",
      review:
        'Il link per candidarti compila già il tuo indirizzo email. Chi ha fondato Valstara esamina personalmente ogni candidatura.',
      action: 'Candidati al programma partner',
      programme: 'Leggi come funziona il programma partner',
    },
    firstSignup: {
      subject: 'La tua prima iscrizione confermata come partner',
      preheader:
        'Una persona che hai invitato ha confermato il suo indirizzo email.',
      firstLine: 'È arrivata la tua prima iscrizione confermata come partner.',
      body: 'Una persona che si è iscritta con il tuo link o codice partner ha confermato il suo indirizzo email, quindi ora rientra nelle tue iscrizioni confermate.',
      dashboard:
        'Il tuo pannello partner privato mostra i tuoi numeri. Lo apri con il link nella tua email di benvenuto come partner. Se non hai più quel link, puoi chiederne uno nuovo.',
      action: 'Chiedi un nuovo link al pannello partner',
    },
    digest: {
      subject: (period: string) =>
        `Il tuo riepilogo partner Valstara: ${period}`,
      preheader:
        "Le tue iscrizioni confermate, la tua posizione e la crescita della lista d'attesa, con due righe da chi ha fondato Valstara.",
      firstLine: (period: string) =>
        `Ecco il tuo riepilogo partner Valstara: ${period}.`,
      monthLabel: (month: string, year: number) => `${month} ${year}`,
      weekLabel: (week: number, year: number) =>
        `settimana ${week} del ${year}`,
      months: [
        'gennaio',
        'febbraio',
        'marzo',
        'aprile',
        'maggio',
        'giugno',
        'luglio',
        'agosto',
        'settembre',
        'ottobre',
        'novembre',
        'dicembre',
      ],
      noteHeading: 'Due righe da chi ha fondato Valstara:',
      confirmedInPeriod: (period: string, count: number) =>
        `Iscrizioni confermate (${period}): ${count.toLocaleString('it-IT')}`,
      confirmedTotal: (count: number) =>
        `Iscrizioni confermate in totale: ${count.toLocaleString('it-IT')}`,
      rank: (rank: number, asOf: string) =>
        `La tua posizione nella classifica partner: ${rank} (aggiornamento: ${asOf})`,
      unranked: (asOf: string) =>
        `Non hai una posizione nella classifica partner (aggiornamento: ${asOf}).`,
      rankUnavailable: 'Al momento la classifica partner non è disponibile.',
      categories: 'Categorie del sondaggio tra le tue iscrizioni confermate:',
      category: (label: string, count: number) =>
        `${label}: ${count.toLocaleString('it-IT')}`,
      waitlistInPeriod: (period: string, count: number) =>
        `Persone che hanno confermato il loro posto nella lista d'attesa (${period}): ${count.toLocaleString('it-IT')}`,
      waitlistTotal: (count: number) =>
        `Persone con un posto confermato nella lista d'attesa: ${count.toLocaleString('it-IT')}`,
      dashboard:
        'Il tuo pannello partner privato mostra i tuoi numeri. Lo apri con il link nella tua email di benvenuto come partner. Se non hai più quel link, puoi chiederne uno nuovo.',
      choice:
        "Ricevi questo riepilogo perché hai scelto di ricevere le email facoltative del programma partner. Se annulli l'iscrizione, disattivi solo questa scelta: la tua collaborazione come partner, il tuo posto nella lista d'attesa e le altre email per i partner restano invariati.",
      action: 'Chiedi un nuovo link al pannello partner',
    },
    announcement: {
      preheader: 'Un annuncio dal programma partner di Valstara.',
      dashboard:
        'Il tuo pannello partner privato mostra i tuoi numeri. Lo apri con il link nella tua email di benvenuto come partner. Se non hai più quel link, puoi chiederne uno nuovo.',
      choice:
        "Ricevi questo annuncio perché hai scelto di ricevere le email facoltative del programma partner. Se annulli l'iscrizione, disattivi solo questa scelta: la tua collaborazione come partner, il tuo posto nella lista d'attesa e le altre email per i partner restano invariati.",
      action: 'Chiedi un nuovo link al pannello partner',
    },
  },
} as const;
