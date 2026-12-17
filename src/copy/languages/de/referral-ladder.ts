// German copy from docs/translations/de/copy/referral-ladder.md.

const referrals = (count: number) =>
  `${count} weitere bestätigte ${count === 1 ? 'Empfehlung' : 'Empfehlungen'}`;

const list = (values: readonly (number | string)[]) =>
  values.length < 2
    ? values.join('')
    : `${values.slice(0, -1).join(', ')} und ${values.at(-1)}`;

const earlyAccessOpens = 'Der Vorabzugang startet am 12. September 2027.';

export const referralLadderCopy = {
  separator: ' · ',
  coupon: (number: number, percent: number) =>
    `Gutschein ${number}: ${percent}\u00a0%`,
  couponName: (number: number) => `Gutschein ${number}`,
  percent: (percent: number) => `${percent}\u00a0%`,
  nextPercent: (remaining: number, percent: number) =>
    `${referrals(remaining)} bis ${percent}\u00a0%`,
  nextCoupon: (remaining: number, number: number, percent: number) =>
    `${referrals(remaining)} bis Gutschein ${number} mit ${percent}\u00a0%`,
  complete: 'Alle Stufen erreicht',
  held: (expiryYears: number) =>
    `Gutscheine werden nutzbar, sobald einer deiner eingeladenen Freunde seine erste Bestellung aufgibt, und gelten bis ${expiryYears} ${expiryYears === 1 ? 'Jahr' : 'Jahre'} nach dem Start.`,
  heldShort:
    'Nutzbar, sobald einer deiner eingeladenen Freunde seine erste Bestellung aufgibt.',
  heldState: 'Zurückgehalten',
  nextAt: (target: number) => `Bei ${target} bestätigten Empfehlungen`,
  earlyAccessPill: 'Vorabzugang',
  afterHandover: '12. Sept. 2027',
  earlyAccessOpens: earlyAccessOpens,
  partnerWelcome: {
    named: 'Du bist über ',
    namedBenefits: (percent: number) =>
      ` dabei: Vorabzugang und ${percent}\u00a0% Rabatt auf deine erste Bestellung. ${earlyAccessOpens}`,
    retained: (percent: number) =>
      `Deine Partner-Empfehlung gibt dir Vorabzugang und ${percent}\u00a0% Rabatt auf deine erste Bestellung. ${earlyAccessOpens}`,
  },
  waveOne: {
    firstMembers: (firstMembers: string) =>
      `Du hast Vorabzugang als eines der ersten ${firstMembers} bestätigten Mitglieder.`,
    referrals: (threshold: number) =>
      `Du hast Vorabzugang, weil du ${threshold} bestätigte Empfehlungen erreicht hast.`,
    activePartner: 'Du hast Vorabzugang als aktiver Partner.',
    partnerReferral: 'Du hast Vorabzugang über eine Partner-Empfehlung.',
    other: 'Du hast Vorabzugang.',
    notYet: (remaining: number) =>
      `${referrals(remaining)} bis zum Vorabzugang.`,
  },
  landing: {
    sentence: (
      threshold: number,
      percent: number,
      qualifiesForWaveOne: boolean,
    ) =>
      !qualifiesForWaveOne
        ? `${threshold} bestätigte Empfehlungen → ein Gutschein über ${percent}\u00a0%`
        : `${threshold} bestätigte Empfehlungen → Vorabzugang und ein Gutschein über ${percent}\u00a0%`,
    couponLabel: 'Gutschein',
    steps: (
      stepPercent: number,
      stepReferrals: number,
      maximumPercent: number,
    ) =>
      `Jeder Gutschein steigt um ${stepPercent}\u00a0% je ${stepReferrals} weitere bestätigte Empfehlungen, bis zu ${maximumPercent}\u00a0%.`,
    moreCoupons: (numbers: readonly number[], unlocks: readonly number[]) =>
      `Gutschein${numbers.length === 1 ? '' : 'e'} ${list(numbers)} ${numbers.length === 1 ? 'beginnt' : 'beginnen'} bei ${list(unlocks)}.`,
    condition:
      'Gutscheine werden freigeschaltet, sobald eine von dir eingeladene Person ihre erste Bestellung aufgibt.',
    held: (expiryYears: number) =>
      `Gutscheine lassen sich nutzen, sobald ein eingeladener Freund eine erste Bestellung aufgibt, und zwar bis ${expiryYears} ${expiryYears === 1 ? 'Jahr' : 'Jahre'} nach dem Start.`,
    waveOne: (threshold: number) =>
      `${threshold} bestätigte Empfehlungen bringen dir außerdem Vorabzugang.`,
  },
} as const;
