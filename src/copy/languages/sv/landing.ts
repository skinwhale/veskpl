// Swedish copy from docs/translations/sv/copy/landing.md.

import type { RulesRevision } from '../../../server/giveaway/rules.ts';

interface DiscountRange {
  readonly minimum: number;
  readonly maximum: number;
}

const percentRange = ({ minimum, maximum }: DiscountRange) =>
  `${minimum}–\u2060${maximum}\u00a0%`;

export const landingCopy = {
  meta: {
    title: 'Gå med i Valstaras väntelista',
    description:
      'Gå med i väntelistan för Valstara, som säljer digitala varor direkt och står bakom dem med Trippelgarantin.',
  },
  hero: {
    heading: (discount: DiscountRange) =>
      `${discount.minimum}–${discount.maximum}\u00a0% rabatt på abonnemang och AI-verktyg`,
    headingWithoutOffers: 'Abonnemang och AI-verktyg till lägre pris',
    leadProviders: ['ChatGPT', 'Netflix', 'Spotify'],
    lead: (providers: readonly string[], more: number) =>
      `${providers.join(', ')} och ${more}+ andra produkter under ordinarie pris, alla\u00a0skyddade av vår Trippelgaranti. Vi löser problemet, ersätter produkten eller betalar tillbaka pengarna.`,
    note: 'Gratis att gå med. Du behöver inget betalkort.',
    earlyAccess: (members: string, referrals: number) =>
      `Tidig tillgång för de första ${members} medlemmarna, eller för alla som får ${referrals} ${referrals === 1 ? 'vän' : 'vänner'} att gå med.`,
    earlyAccessWithoutReferrals: (members: string) =>
      `Tidig tillgång för de första ${members} medlemmarna.`,
    cards: {
      name: (service: string, plan: string) => `${service} ${plan}`,
      terms: (shortest: number, longest: number) =>
        shortest === longest
          ? `${longest} ${longest === 1 ? 'månad' : 'månader'}`
          : `${shortest}–${longest} månader`,
      discount: (percent: number) => `${percent}\u00a0% rabatt`,
      more: (count: number, discount: DiscountRange) =>
        `Över ${count} varumärken till ${percentRange(discount)} under ordinarie pris`,
      moreWithoutOffers: (count: number) => `Över ${count} varumärken`,
      guarantee: 'Varje beställning omfattas av vår Trippelgaranti.',
    },
  },
  form: {
    label: 'E-postadress',
    placeholder: 'du@example.com',
    submit: 'Gå med i väntelistan',
  },
  paused: {
    heading: 'Anmälningarna är pausade',
    body: 'Vi tar inte emot nya anmälningar just nu. Titta in igen om en stund. Väntelistan öppnar snart igen.',
  },
  catalogue: {
    heading: 'Det här kan du köpa vid lanseringen.',
    body: 'AI-verktyg, streaming, designappar och säkerhet, allt från en och samma säljare.',
  },
  seller: {
    heading: 'Du köper direkt av oss',
    supportingLine:
      'Marknadsplatser kopplar ihop dig med säljare du inte känner. Här är Valstara säljaren. Du betalar oss, vi levererar din beställning, och om något går fel löser vi det.',
  },
  how: {
    heading: 'Gå med i två steg.',
    headingLine: 'Dela sedan din länk och få belöningar.',
    headingLineWithoutReferrals: 'Håll sedan utkik efter vårt mejl.',
    steps: [
      'Ange din e-postadress',
      'Bekräfta din e-postadress',
      'Dela din länk',
    ],
    joinLine: 'Det är gratis att gå med. Inget betalkort och inget lösenord.',
    confirmLine: 'Klicka på länken i vårt mejl för att bekräfta din plats.',
    shareLine: (target: number, members: string) =>
      `Inte bland de första ${members}? Värva ${target} ${target === 1 ? 'vän som bekräftar' : 'vänner som bekräftar'} så får du också tidig tillgång.`,
    inboxHeading: 'Håll koll på inkorgen',
    inboxLine: 'Vi mejlar dig när den tidiga tillgången öppnar.',
    illustration: {
      join: 'Gå med',
      confirmSubject: 'Bekräfta din plats',
      confirmSender: 'Valstaras väntelista',
      confirm: 'Bekräfta',
      progress: (count: number, target: number) =>
        `${count} av ${target} vänner har bekräftat`,
      earlyAccessSubject: 'Den tidiga tillgången har öppnat',
    },
  },
  rewards: {
    heading: 'Belöningar för medlemmar.',
    supporting: {
      referrals: (discount: DiscountRange) =>
        `Alla får ${percentRange(discount)} rabatt på ordinarie pris. Värva vänner för att få ännu mer.`,
      referralsWithoutOffers:
        'Värva vänner för att få tidig tillgång och extra rabatter.',
      giveaway: 'Tidig tillgång och en utlottning.',
      access: 'Tidig tillgång.',
    },
    accessHeading: 'Få tidig tillgång',
    accessLine:
      'Du kan beställa före den officiella lanseringen på två sätt. Det räcker med ett.',
    accessLineAlone: 'Beställ före den officiella lanseringen.',
    firstMembers: (members: string) =>
      `Bli en av de första ${members} medlemmarna`,
    firstMembersLine: 'Gå med och bekräfta din e-postadress.',
    or: 'eller',
    referralAccess: (count: number) =>
      count === 1 ? 'Värva 1 vän' : `Värva ${count} vänner`,
    referralAccessLine:
      'De går med via din länk och bekräftar sin e-postadress.',
    couponHeading: (maximum: number) =>
      `Upp till ${maximum}\u00a0% extra rabatt`,
    couponLine:
      'Värva vänner och få kuponger som gäller ovanpå våra redan sänkta priser.',
    couponEquation: {
      price: 'Vårt sänkta pris',
      coupon: (maximum: number) => `Kupong, upp till ${maximum}\u00a0% rabatt`,
      total: 'Du betalar ännu mindre',
    },
    couponScale: 'Bekräftade värvningar',
    couponStep: (count: number, percent: string) =>
      `${percent} vid ${count} bekräftade värvningar`,
    couponAt: (count: number) => `${count} värvningar`,
    prize: (
      rules: Pick<RulesRevision, 'prizeCount' | 'prizeApproxRetailValueEur'>,
    ) =>
      `${rules.prizeCount} ${rules.prizeCount === 1 ? 'paket värt' : 'paket värda'} cirka ${rules.prizeApproxRetailValueEur.toLocaleString('sv-SE')}\u00a0€ vardera`,
    draw: (date: string) => `Dragning den ${date}`,
    legacyEntries:
      '1 lott när du bekräftar, och 1 till för varje vän som bekräftar.',
    legacyOwnEntry: '1 lott när du bekräftar.',
    legacyOwnEntryCondition:
      'Medlemmar som gick med när åldersgränsen var 13+ behöver också ha tackat ja till utlottningen.',
    legacyFriendEntryCondition:
      'Vänner som gick med när åldersgränsen var 13+ behöver ha tackat ja till utlottningen senast när de bekräftar.',
    optInEntry:
      'Bekräfta din e-postadress och kryssa i den separata rutan för utlottningen för att få 1 lott.',
    friendOptInRequired:
      'Få 1 lott till för varje vän som bekräftar och som har tackat ja till utlottningen senast vid bekräftelsen.',
    friendOptInOptional:
      'Få 1 lott till för varje vän som bekräftar. Det är frivilligt för din vän att tacka ja till utlottningen.',
    freeEntry: 'Inget köp krävs',
    age: 'Från 18 år',
    rulesLink: 'Läs reglerna för utlottningen',
    verifiedOnly:
      'En värvning räknas när din vän har bekräftat sin e-postadress.',
    leaderboardLink: 'Se topplistan',
  },
  trust: {
    heading: 'Trippelgarantin.',
    name: 'Trippelgaranti',
    intro: 'Tre löften för varje beställning.',
    promises: [
      {
        numeral: 'I',
        title: 'Levererat inom 24 timmar.',
        line: 'Vi förbereder varje beställning för hand, måndag till fredag, och levererar den inom 24 timmar efter köpet.',
      },
      {
        numeral: 'II',
        title: 'Din betalning och dina uppgifter är skyddade.',
        line: '256-bitars kryptering hela vägen. PCI-kompatibel betalningshantering. Vi säljer aldrig dina uppgifter.',
      },
      {
        numeral: 'III',
        title: 'Löst, ersatt eller återbetalt.',
        line: 'Om något går fel när som helst under din abonnemangsperiod löser vi det. Om vi inte kan lösa det ersätter vi det. Om vi inte kan ersätta det betalar vi tillbaka pengarna. I den ordningen, utan diskussion.',
      },
    ],
    interfaces: [
      [
        'Beställningen är betald',
        'Förberedd för hand',
        'Levererad inom 24 timmar',
      ],
      [
        '256-bitars kryptering',
        'PCI-kompatibla betalningar',
        'Dina uppgifter säljs aldrig',
      ],
      ['Löst', 'Ersatt', 'Återbetalt'],
    ],
    prefix: (numeral: string) => `${numeral}. `,
    link: 'Läs hela garantin',
  },
  faq: {
    heading: 'Frågor innan du går med',
    line: 'Hittar du inte svaret? Mejla oss. Vi läser varje meddelande.',
    emailAction: 'Mejla kundtjänst',
    photoAlt: 'Personen som svarar i Valstaras kundtjänst',
    card: {
      title: 'Valstaras kundtjänst',
      responseTime:
        'Vi strävar efter att svara inom 24–48 timmar; upp till 7 dagar om ärendet behöver utredas.',
    },
    links: [
      {
        href: '/legit',
        label: 'Är Valstara seriöst? Se bevisen',
      },
      {
        href: '/about',
        label: 'Vilka vi är',
      },
    ],
    questions: {
      price: 'Hur kan ni sälja under ordinarie pris?',
      company: 'Är Valstara ett riktigt företag?',
      launch: 'När öppnar Valstara?',
      earlyAccess: 'Vem får tidig tillgång?',
      coupons: 'Hur fungerar kupongerna?',
      giveaway: 'Hur fungerar utlottningen?',
      cost: 'Vad kostar det att gå med?',
      email: 'Vad gör ni med min e-postadress?',
      delivery: 'Hur snabb är leveransen efter lanseringen?',
      leave: 'Kan jag lämna väntelistan?',
    },
    answers: {
      price:
        'Vi köper från verifierade leverantörer eller skaffar produkterna direkt. Vi kommer inte alltid att ha det lägsta priset på internet, men varje beställning omfattas av vår Trippelgaranti: vi löser problemet, ersätter produkten eller betalar tillbaka pengarna.',
      company: (legalLine: string) =>
        `Ja. ${legalLine} Företagets registreringsuppgifter, och hur du själv kan kontrollera oss, finns på valstara.com/legit.`,
      launch: (dates: { earlyAccess: string; publicLaunch: string }) =>
        `Den tidiga tillgången öppnar den ${dates.earlyAccess}. Den officiella lanseringen sker den ${dates.publicLaunch}. Gå med i väntelistan så mejlar vi dig när butiken öppnar.`,
      earlyAccess: (members: number) =>
        `De första ${members.toLocaleString('sv-SE')} medlemmarna som går med och bekräftar sin e-postadress.`,
      earlyAccessReferrals: (threshold: number) =>
        `Du kan också komma in genom att värva ${threshold} vänner som bekräftar. Det räcker med ett av de två sätten.`,
      couponsFirst: (threshold: number, percent: number) =>
        `${threshold} bekräftade värvningar ger Kupong 1: ${percent}\u00a0% extra rabatt.`,
      giveaway: (entry: string, prizeCount: number, valueEur: number) =>
        `${entry} Det finns ${prizeCount} vinster, och varje vinst är ett paket digitala varor värt cirka ${valueEur.toLocaleString('sv-SE')}\u00a0€. Inget köp krävs, du måste vara 18 år eller äldre, och det är en vinst per person. Se reglerna för utlottningen.`,
      cost: 'Ingenting. Det är gratis att gå med i väntelistan, och du behöver inget betalkort.',
      email:
        'Vi sparar den för att hantera din plats på väntelistan och skicka din bekräftelselänk och nyheter om lanseringen. Våra e-postleverantörer behandlar den för att leverera de mejlen. Vår integritetspolicy förklarar hur vi använder och sparar den.',
      delivery: (promise: string) =>
        `${promise} Det är det första löftet i vår Trippelgaranti.`,
      leave:
        'Ja. Varje mejl vi skickar har en länk där du avregistrerar dig med ett klick.',
    },
  },
  final: {
    heading: (discount: DiscountRange) =>
      `Få ${percentRange(discount)} rabatt på ordinarie pris när vi öppnar`,
    headingWithoutOffers: 'Gå med i Valstaras väntelista',
    launch: (publicLaunch: string) =>
      `Vi öppnar för alla den ${publicLaunch}. Gå med så mejlar vi dig.`,
  },
} as const;
