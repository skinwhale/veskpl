// French copy from docs/translations/fr/copy/referral-ladder.md.

const referrals = (count: number) =>
  `${count} ${count > 1 ? 'parrainages confirmés' : 'parrainage confirmé'} de plus`;

const list = (values: readonly (number | string)[]) =>
  values.length < 2
    ? values.join('')
    : `${values.slice(0, -1).join(', ')} et ${values.at(-1)}`;

const earlyAccessOpens = "L'accès anticipé ouvre le 12 septembre 2027.";

export const referralLadderCopy = {
  separator: ' · ',
  coupon: (number: number, percent: number) =>
    `Bon de réduction ${number}\u00a0: ${percent}\u00a0%`,
  couponName: (number: number) => `Bon de réduction ${number}`,
  percent: (percent: number) => `${percent}\u00a0%`,
  nextPercent: (remaining: number, percent: number) =>
    `${referrals(remaining)} pour passer à ${percent}\u00a0%`,
  nextCoupon: (remaining: number, number: number, percent: number) =>
    `${referrals(remaining)} pour obtenir le bon de réduction ${number} de ${percent}\u00a0%`,
  complete: 'Vous avez atteint le dernier palier',
  held: (expiryYears: number) =>
    `Les bons de réduction deviennent utilisables dès que l'un de vos amis parrainés passe sa première commande, et restent valables jusqu'à ${expiryYears} ${expiryYears > 1 ? 'ans' : 'an'} après le lancement.`,
  heldShort:
    "Utilisable dès que l'un de vos amis parrainés passe sa première commande.",
  heldState: 'En attente',
  nextAt: (target: number) => `À ${target} parrainages confirmés`,
  earlyAccessPill: 'Accès anticipé',
  afterHandover: '12 sept. 2027',
  earlyAccessOpens: earlyAccessOpens,
  partnerWelcome: {
    named: 'Vous avez rejoint Valstara via ',
    namedBenefits: (percent: number) =>
      `\u00a0: accès anticipé et ${percent}\u00a0% de réduction sur votre première commande. ${earlyAccessOpens}`,
    retained: (percent: number) =>
      `Le parrainage d'un partenaire vous donne l'accès anticipé et ${percent}\u00a0% de réduction sur votre première commande. ${earlyAccessOpens}`,
  },
  waveOne: {
    firstMembers: (firstMembers: string) =>
      `Vous avez l'accès anticipé, car vous faites partie des ${firstMembers} premiers membres confirmés.`,
    referrals: (threshold: number) =>
      `Vous avez l'accès anticipé, car vous avez atteint ${threshold} parrainages confirmés.`,
    activePartner:
      "Vous avez l'accès anticipé, car votre compte partenaire est actif.",
    partnerReferral:
      "Vous avez l'accès anticipé grâce au parrainage d'un partenaire.",
    other: "Vous avez l'accès anticipé.",
    notYet: (remaining: number) =>
      `${referrals(remaining)} pour obtenir l'accès anticipé.`,
  },
  landing: {
    sentence: (
      threshold: number,
      percent: number,
      qualifiesForWaveOne: boolean,
    ) =>
      !qualifiesForWaveOne
        ? `${threshold} parrainages confirmés → un bon de réduction de ${percent}\u00a0%`
        : `${threshold} parrainages confirmés → l'accès anticipé et un bon de réduction de ${percent}\u00a0%`,
    couponLabel: 'bon de réduction',
    steps: (
      stepPercent: number,
      stepReferrals: number,
      maximumPercent: number,
    ) =>
      `Chaque bon de réduction augmente de ${stepPercent}\u00a0% tous les ${stepReferrals} parrainages confirmés supplémentaires, jusqu'à ${maximumPercent}\u00a0%.`,
    moreCoupons: (numbers: readonly number[], unlocks: readonly number[]) =>
      `${numbers.length > 1 ? 'Les bons de réduction' : 'Le bon de réduction'} ${list(numbers)} ${numbers.length > 1 ? 'commencent' : 'commence'} à ${list(unlocks)}.`,
    condition:
      'Les bons de réduction se débloquent quand la personne que vous avez parrainée passe sa première commande.',
    held: (expiryYears: number) =>
      `Les bons de réduction s'appliquent dès qu'un ami parrainé passe une première commande, pendant ${expiryYears} ${expiryYears > 1 ? 'ans' : 'an'} après le lancement.`,
    waveOne: (threshold: number) =>
      `${threshold} parrainages confirmés vous donnent aussi l'accès anticipé.`,
  },
} as const;
