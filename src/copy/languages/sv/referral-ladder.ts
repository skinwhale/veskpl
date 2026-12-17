// Swedish copy from docs/translations/sv/copy/referral-ladder.md.

const referrals = (count: number) =>
  `${count} ${count === 1 ? 'bekräftad värvning' : 'bekräftade värvningar'} kvar`;

const list = (values: readonly (number | string)[]) =>
  values.length < 2
    ? values.join('')
    : `${values.slice(0, -1).join(', ')} och ${values.at(-1)}`;

const earlyAccessOpens = 'Tidig tillgång öppnar den 12 september 2027.';

export const referralLadderCopy = {
  separator: ' · ',
  coupon: (number: number, percent: number) =>
    `Kupong ${number}: ${percent}\u00a0%`,
  couponName: (number: number) => `Kupong ${number}`,
  percent: (percent: number) => `${percent}\u00a0%`,
  nextPercent: (remaining: number, percent: number) =>
    `${referrals(remaining)} till ${percent}\u00a0%`,
  nextCoupon: (remaining: number, number: number, percent: number) =>
    `${referrals(remaining)} till kupong ${number} på ${percent}\u00a0%`,
  complete: 'Du har klarat alla steg',
  held: (expiryYears: number) =>
    `Kupongerna går att använda när en av vännerna du har värvat lägger sin första beställning, och de gäller i ${expiryYears} år efter lanseringen.`,
  heldShort:
    'Går att använda när en av vännerna du har värvat lägger sin första beställning.',
  heldState: 'Väntar',
  nextAt: (target: number) => `Vid ${target} bekräftade värvningar`,
  earlyAccessPill: 'Tidig tillgång',
  afterHandover: '12 sep. 2027',
  earlyAccessOpens,
  partnerWelcome: {
    named: 'Du gick med via ',
    namedBenefits: (percent: number) =>
      `: tidig tillgång och ${percent}\u00a0% rabatt på din första beställning. ${earlyAccessOpens}`,
    retained: (percent: number) =>
      `Eftersom en partner värvade dig får du tidig tillgång och ${percent}\u00a0% rabatt på din första beställning. ${earlyAccessOpens}`,
  },
  waveOne: {
    firstMembers: (firstMembers: string) =>
      `Du har tidig tillgång som en av de första ${firstMembers} bekräftade medlemmarna.`,
    referrals: (threshold: number) =>
      `Du har tidig tillgång eftersom du har nått ${threshold} bekräftade värvningar.`,
    activePartner: 'Du har tidig tillgång som aktiv partner.',
    partnerReferral: 'Du har tidig tillgång eftersom en partner värvade dig.',
    other: 'Du har tidig tillgång.',
    notYet: (remaining: number) =>
      `${referrals(remaining)} till tidig tillgång.`,
  },
  landing: {
    sentence: (
      threshold: number,
      percent: number,
      qualifiesForWaveOne: boolean,
    ) =>
      !qualifiesForWaveOne
        ? `${threshold} bekräftade värvningar → en kupong på ${percent}\u00a0%`
        : `${threshold} bekräftade värvningar → tidig tillgång och en kupong på ${percent}\u00a0%`,
    couponLabel: 'kupong',
    steps: (
      stepPercent: number,
      stepReferrals: number,
      maximumPercent: number,
    ) =>
      `Varje kupong ökar med ${stepPercent}\u00a0% för varje ${stepReferrals} nya bekräftade värvningar, upp till ${maximumPercent}\u00a0%.`,
    moreCoupons: (numbers: readonly number[], unlocks: readonly number[]) =>
      `${numbers.length === 1 ? 'Kupong' : 'Kupongerna'} ${list(numbers)} ${numbers.length === 1 ? 'börjar' : 'börjar'} vid ${list(unlocks)}.`,
    condition:
      'Kupongerna låses upp efter att personen du har värvat har lagt sin första beställning.',
    held: (expiryYears: number) =>
      `Kupongerna gäller när en vän du har värvat har lagt sin första beställning, i ${expiryYears} år efter lanseringen.`,
    waveOne: (threshold: number) =>
      `Med ${threshold} bekräftade värvningar får du också tidig tillgång.`,
  },
} as const;
