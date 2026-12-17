// Italian copy from docs/translations/it/copy/referral-ladder.md.

const referrals = (count: number) =>
  `${count} ${count === 1 ? 'invito confermato' : 'inviti confermati'} in più`;

const list = (values: readonly (number | string)[]) =>
  values.length < 2
    ? values.join('')
    : `${values.slice(0, -1).join(', ')} e ${values.at(-1)}`;

const elided = (value: number) => /^(?:8|11$|1$)/.test(String(value));

/** "al 15%", "all'8%". */
const toPercent = (percent: number) =>
  `${elided(percent) ? "all'" : 'al '}${percent}%`;

/** "del 15%", "dell'8%". */
const ofPercent = (percent: number) =>
  `${elided(percent) ? "dell'" : 'del '}${percent}%`;

const earlyAccessOpens = "L'accesso anticipato apre il 12 settembre 2027.";

export const referralLadderCopy = {
  separator: ' · ',
  coupon: (number: number, percent: number) => `Coupon ${number}: ${percent}%`,
  couponName: (number: number) => `Coupon ${number}`,
  percent: (percent: number) => `${percent}%`,
  nextPercent: (remaining: number, percent: number) =>
    `${referrals(remaining)} per arrivare ${toPercent(percent)}`,
  nextCoupon: (remaining: number, number: number, percent: number) =>
    `${referrals(remaining)} per il Coupon ${number} ${ofPercent(percent)}`,
  complete: 'Hai completato la scala',
  held: (expiryYears: number) =>
    `I coupon diventano utilizzabili quando una delle persone che hai invitato fa il suo primo ordine, e restano validi per ${expiryYears} anni dopo il lancio.`,
  heldShort:
    'Utilizzabili quando una delle persone che hai invitato fa il suo primo ordine.',
  heldState: 'In attesa',
  nextAt: (target: number) => `Con ${target} inviti confermati`,
  earlyAccessPill: 'Accesso anticipato',
  afterHandover: '12 set 2027',
  earlyAccessOpens,
  partnerWelcome: {
    named: 'Sei qui grazie a ',
    namedBenefits: (percent: number) =>
      `: accesso anticipato e uno sconto ${ofPercent(percent)} sul tuo primo ordine. ${earlyAccessOpens}`,
    retained: (percent: number) =>
      `Grazie all'invito di un partner hai l'accesso anticipato e uno sconto ${ofPercent(percent)} sul tuo primo ordine. ${earlyAccessOpens}`,
  },
  waveOne: {
    firstMembers: (firstMembers: string) =>
      `Hai l'accesso anticipato perché sei tra i primi ${firstMembers} membri confermati.`,
    referrals: (threshold: number) =>
      `Hai l'accesso anticipato perché hai raggiunto ${threshold} inviti confermati.`,
    activePartner: "Hai l'accesso anticipato come partner attivo.",
    partnerReferral:
      "Hai l'accesso anticipato grazie all'invito di un partner.",
    other: "Hai l'accesso anticipato.",
    notYet: (remaining: number) =>
      `${referrals(remaining)} per avere l'accesso anticipato.`,
  },
  landing: {
    sentence: (
      threshold: number,
      percent: number,
      qualifiesForWaveOne: boolean,
    ) =>
      !qualifiesForWaveOne
        ? `${threshold} inviti confermati → un coupon ${ofPercent(percent)}`
        : `${threshold} inviti confermati → accesso anticipato e un coupon ${ofPercent(percent)}`,
    couponLabel: 'coupon',
    steps: (
      stepPercent: number,
      stepReferrals: number,
      maximumPercent: number,
    ) =>
      `Ogni coupon sale ${ofPercent(stepPercent)} ogni ${stepReferrals} inviti confermati in più, fino ${toPercent(maximumPercent)}.`,
    moreCoupons: (numbers: readonly number[], unlocks: readonly number[]) =>
      `${numbers.length === 1 ? 'Il Coupon' : 'I Coupon'} ${list(numbers)} ${numbers.length === 1 ? 'parte' : 'partono'} da ${list(unlocks)}.`,
    condition:
      'I coupon si sbloccano quando la persona che hai invitato fa il suo primo ordine.',
    held: (expiryYears: number) =>
      `I coupon valgono dal primo ordine di una persona che hai invitato, per ${expiryYears} anni dopo il lancio.`,
    waveOne: (threshold: number) =>
      `Con ${threshold} inviti confermati ottieni anche l'accesso anticipato.`,
  },
} as const;
