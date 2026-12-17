// Swedish copy from docs/translations/sv/copy/partners.md.

import { signupCopy, signupFormCopy } from './signup.ts';

export const partnersCopy = {
  programme: {
    eyebrow: 'Partnerprogram',
    cardHeading: 'Ansök om att bli partner',
    cardBody:
      'Berätta var du skulle dela Valstara. Grundaren går igenom varje ansökan personligen.',
    apply: 'Ansök till partnerprogrammet',
  },
  apply: {
    title: 'Ansök till partnerprogrammet',
    description:
      'Ansök om att marknadsföra Valstaras kampanj före lanseringen med din egen länk och kod.',
    heading: 'Ansök till partnerprogrammet',
    line: 'Berätta hur du skulle dela Valstara. Grundaren går igenom varje ansökan personligen.',
    noJavaScript:
      'Aktivera JavaScript för att klara säkerhetskontrollen och skicka din ansökan.',
    summaryLink: 'Läs om partnerprogrammet',
    fields: {
      fullName: 'Fullständigt namn',
      emailAddress: 'E-postadress',
      emailAddressDescription:
        'Vi skickar en bekräftelselänk till den här adressen.',
      country: 'Land där du bor',
      countryPrompt: 'Välj ditt land',
      countryDescription: 'Används bara för partneravtalet.',
      partnerType: 'Typ av partner',
      typePrompt: 'Välj en typ',
      types: {
        standard: 'Standard',
        student_ambassador: 'Studentambassadör',
        creator: 'Innehållsskapare',
      },
      channels: 'Viktigaste kanaler för marknadsföring',
      channelOptions: {
        tiktok: 'TikTok',
        youtube: 'YouTube',
        instagram: 'Instagram',
        x: 'X',
        discord: 'Discord',
        telegram_whatsapp: 'Grupper på Telegram eller WhatsApp',
        newsletter_blog: 'Nyhetsbrev eller blogg',
        campus_offline: 'Campus eller offline',
        other: 'Annat',
      },
      handles: 'Användarnamn eller länkar',
      handlesDescription:
        'Minst ett. Skilj flera åt med kommatecken eller mellanslag.',
      audienceSize: 'Ungefärlig storlek på din publik',
      audiencePrompt: 'Välj ett intervall',
      audienceOptions: {
        under_1k: 'Under 1 000',
        '1k_10k': '1 000 till 10 000',
        '10k_50k': '10 000 till 50 000',
        '50k_150k': '50 000 till 150 000',
        '150k_plus': '150 000 eller fler',
      },
      promotionPlan: 'Hur kommer du att marknadsföra Valstara?',
      promotionPlanDescription: 'Högst 500 tecken.',
      requestedCode: 'Önskad kod',
      requestedCodeDescription:
        '4 till 16 bokstäver och siffror. Grundaren kan ändra koden när ansökan godkänns.',
      university: 'Universitet eller högskola',
      universityDescription: 'Krävs för studentambassadörer.',
      studentEmail: 'E-postadress från lärosätet',
      studentEmailDescription: 'Valfritt, för studentambassadörer.',
      companyName: 'Företagsnamn',
      companyNameDescription: 'Valfritt, om du ansöker som företag.',
      age: 'Jag är 18 år eller äldre.',
      terms:
        'Jag godkänner sammanfattningen av partnerprogrammet och integritetspolicyn.',
      privacyLink: 'Läs integritetspolicyn',
    },
    membership: {
      waitlist:
        'När du bekräftar din ansökan går du också med i Valstaras väntelista.',
      waitlistAndGiveaway:
        'När du bekräftar din ansökan går du också med i Valstaras väntelista och deltar i utlottningen.',
      waitlistThenGiveaway:
        'När du bekräftar din ansökan går du också med i Valstaras väntelista. Bekräftelsen ger dig ingen plats i utlottningen, som är för personer som är 18 år eller äldre: när du har bekräftat kan du delta från din statussida.',
    },
    ageStatement: 'För personer från 18 år.',
    freeEntryDisclosure: signupFormCopy.freeEntryDisclosure,
    giveawayRulesLink: signupFormCopy.giveawayRulesLink,
    giveawayRulesLinkEnd: signupFormCopy.giveawayRulesLinkEnd,
    submit: 'Skicka ansökan',
    errors: {
      required: 'Fyll i det här fältet.',
      too_long: 'Texten är längre än formuläret tillåter.',
      invalid: 'Kontrollera det här fältet.',
      blocked_domain: signupCopy.blockedDomain,
      format: 'Använd 4 till 16 bokstäver och siffror, utan mellanslag.',
      blocked: 'Den här koden kan inte användas.',
      taken: 'Den här koden används redan.',
    },
    alternatives: 'De här koderna är lediga:',
    refused: 'Kontrollera de markerade fälten och skicka din ansökan igen.',
    challengeFailed: 'Vi kunde inte bekräfta begäran. Försök igen.',
    rateLimited:
      'För många ansökningar från den här anslutningen. Vänta några minuter och försök igen.',
    unavailable:
      'Vi kan inte ta emot ansökningar just nu. Försök igen om några minuter.',
    paused:
      'Ansökningar till partnerprogrammet är pausade. Titta in igen senare.',
    pausedHeading: 'Ansökningarna är pausade',
    accepted: {
      heading: 'Kolla din e-post',
      line: 'Om den här adressen kan ansöka har vi skickat en bekräftelselänk till den. Din ansökan räknas när du har bekräftat den.',
    },
    confirm: {
      heading: 'Bekräfta din ansökan',
      line: 'Bekräfta för att skicka din ansökan till grundaren för granskning.',
      button: 'Bekräfta ansökan',
    },
    confirmed: {
      heading: 'Ansökan mottagen',
      line: 'Tack. Grundaren går igenom varje ansökan personligen och svarar via mejl.',
    },
    invalid: {
      heading: 'Den här länken går inte att använda',
      line: 'Ansök igen för att få en ny bekräftelselänk.',
      apply: 'Ansök igen',
    },
  },
  email: {
    confirm: {
      subject: 'Bekräfta din partneransökan till Valstara',
      preheader: 'Bekräfta din e-postadress för att skicka din ansökan.',
      firstLine: 'Bekräfta din partneransökan till Valstara.',
      body: 'Använd länken nedan för att bekräfta din e-postadress. Din ansökan räknas när du har gjort det, och när du bekräftar går du också med i Valstaras väntelista. Om du inte har ansökt kan du bortse från det här mejlet.',
      action: 'Bekräfta ansökan',
    },
    received: {
      subject: 'Vi har tagit emot din partneransökan till Valstara',
      preheader: 'Grundaren går igenom varje ansökan personligen.',
      firstLine: 'Vi har fått din partneransökan.',
      body: 'Grundaren går igenom varje ansökan personligen och svarar via mejl. Du behöver inte göra något mer just nu.',
      action: 'Läs om partnerprogrammet',
    },
    approved: {
      subject: 'Din partneransökan till Valstara är godkänd',
      preheader: 'Nästa steg är ditt partneravtal.',
      firstLine: 'Din partneransökan är godkänd.',
      body: 'Ditt avtal kommer snart via mejl från signfree.io. Din kod och länk aktiveras när ditt underskrivna avtal har registrerats, och vi mejlar dig när det sker.',
      action: 'Läs om partnerprogrammet',
    },
    rejected: {
      subject: 'Din partneransökan till Valstara',
      preheader: 'Tack för att du ansökte till partnerprogrammet.',
      firstLine: 'Tack för att du ansökte till Valstaras partnerprogram.',
      body: 'Vi kan inte erbjuda dig ett partnerskap den här gången. Din plats på väntelistan är oförändrad, och du är välkommen att ansöka igen senare.',
    },
    invite: {
      subject: 'En inbjudan att ansöka till Valstaras partnerprogram',
      preheader: 'Du kan ansöka om att marknadsföra Valstara med din egen kod.',
      firstLine: (threshold: number) =>
        `${threshold} personer som du har värvat har bekräftat sin plats på Valstaras väntelista.`,
      body: 'Du är inbjuden att ansöka till Valstaras partnerprogram. Våra partner marknadsför Valstara med sin egen länk och kod och kan tjäna provision när den tidiga tillgången öppnar. Villkoren står på programsidan.',
      review:
        'Ansökningslänken fyller i din e-postadress åt dig. Grundaren går igenom varje ansökan personligen.',
      action: 'Ansök till partnerprogrammet',
      programme: 'Läs om partnerprogrammet',
    },
    firstSignup: {
      subject: 'Din första bekräftade anmälan via partnerprogrammet',
      preheader: 'Någon som du har värvat har bekräftat sin e-postadress.',
      firstLine:
        'Din första bekräftade anmälan via partnerprogrammet har kommit in.',
      body: 'Någon som anmälde sig via din partnerlänk eller kod har bekräftat sin e-postadress och räknas nu bland dina bekräftade anmälningar.',
      dashboard:
        'Din privata partnerpanel visar dina siffror. Du öppnar den med länken i ditt välkomstmejl som partner. Om du inte längre har den länken kan du be om en ny.',
      action: 'Be om en ny länk till partnerpanelen',
    },
    digest: {
      subject: (period: string) =>
        `Din partnersammanfattning från Valstara för ${period}`,
      preheader:
        'Dina bekräftade anmälningar, din placering och väntelistans tillväxt, med några rader från grundaren.',
      firstLine: (period: string) =>
        `Här är din partnersammanfattning från Valstara för ${period}.`,
      monthLabel: (month: string, year: number) => `${month} ${year}`,
      weekLabel: (week: number, year: number) => `vecka ${week} år ${year}`,
      months: [
        'januari',
        'februari',
        'mars',
        'april',
        'maj',
        'juni',
        'juli',
        'augusti',
        'september',
        'oktober',
        'november',
        'december',
      ],
      noteHeading: 'Några rader från grundaren:',
      confirmedInPeriod: (period: string, count: number) =>
        `Bekräftade anmälningar under ${period}: ${count.toLocaleString('sv-SE')}`,
      confirmedTotal: (count: number) =>
        `Bekräftade anmälningar totalt: ${count.toLocaleString('sv-SE')}`,
      rank: (rank: number, asOf: string) =>
        `Din placering på partnertopplistan: ${rank} (per ${asOf})`,
      unranked: (asOf: string) =>
        `Du har ingen placering på partnertopplistan (per ${asOf}).`,
      rankUnavailable: 'Partnertopplistan är inte tillgänglig just nu.',
      categories: 'Enkätkategorier bland dina bekräftade anmälningar:',
      category: (label: string, count: number) =>
        `${label}: ${count.toLocaleString('sv-SE')}`,
      waitlistInPeriod: (period: string, count: number) =>
        `Personer som bekräftade sin plats på väntelistan under ${period}: ${count.toLocaleString('sv-SE')}`,
      waitlistTotal: (count: number) =>
        `Personer med en bekräftad plats på väntelistan: ${count.toLocaleString('sv-SE')}`,
      dashboard:
        'Din privata partnerpanel visar dina siffror. Du öppnar den med länken i ditt välkomstmejl som partner. Om du inte längre har den länken kan du be om en ny.',
      choice:
        'Du får den här sammanfattningen eftersom du har valt att få frivilliga mejl från partnerprogrammet. Om du avregistrerar dig från den stängs bara det valet av: ditt partnerskap, din plats på väntelistan och dina övriga partnermejl förblir oförändrade.',
      action: 'Be om en ny länk till partnerpanelen',
    },
    announcement: {
      preheader: 'Ett meddelande från Valstaras partnerprogram.',
      dashboard:
        'Din privata partnerpanel visar dina siffror. Du öppnar den med länken i ditt välkomstmejl som partner. Om du inte längre har den länken kan du be om en ny.',
      choice:
        'Du får det här meddelandet eftersom du har valt att få frivilliga mejl från partnerprogrammet. Om du avregistrerar dig från det stängs bara det valet av: ditt partnerskap, din plats på väntelistan och dina övriga partnermejl förblir oförändrade.',
      action: 'Be om en ny länk till partnerpanelen',
    },
  },
} as const;
