// Spanish copy from docs/translations/es/copy/referral-ladder.md.

const referrals = (count: number) =>
  `${count} ${count === 1 ? 'invitación confirmada' : 'invitaciones confirmadas'} más`;

const list = (values: readonly (number | string)[]) =>
  values.length < 2
    ? values.join('')
    : `${values.slice(0, -1).join(', ')} y ${values.at(-1)}`;

const earlyAccessOpens =
  'El acceso anticipado se abre el 12 de septiembre de 2027.';

export const referralLadderCopy = {
  separator: ' · ',
  coupon: (number: number, percent: number) =>
    `Cupón ${number}: ${percent}\u00a0%`,
  couponName: (number: number) => `Cupón ${number}`,
  percent: (percent: number) => `${percent}\u00a0%`,
  nextPercent: (remaining: number, percent: number) =>
    `${referrals(remaining)} para llegar al ${percent}\u00a0%`,
  nextCoupon: (remaining: number, number: number, percent: number) =>
    `${referrals(remaining)} para el Cupón ${number} del ${percent}\u00a0%`,
  complete: 'Has completado la escalera de cupones',
  held: (expiryYears: number) =>
    `Los cupones se pueden usar cuando una de las personas que has invitado hace su primer pedido, y son válidos durante ${expiryYears} años después del lanzamiento.`,
  heldShort:
    'Se pueden usar cuando una de las personas que has invitado hace su primer pedido.',
  heldState: 'En espera',
  nextAt: (target: number) => `Con ${target} invitaciones confirmadas`,
  earlyAccessPill: 'Acceso anticipado',
  afterHandover: '12 sept 2027',
  earlyAccessOpens,
  partnerWelcome: {
    named: 'Te has unido gracias a ',
    namedBenefits: (percent: number) =>
      `: acceso anticipado y un ${percent}\u00a0% de descuento en tu primer pedido. ${earlyAccessOpens}`,
    retained: (percent: number) =>
      `Gracias a la invitación de un partner, tienes acceso anticipado y un ${percent}\u00a0% de descuento en tu primer pedido. ${earlyAccessOpens}`,
  },
  waveOne: {
    firstMembers: (firstMembers: string) =>
      `Tienes acceso anticipado por estar entre los primeros ${firstMembers} miembros confirmados.`,
    referrals: (threshold: number) =>
      `Tienes acceso anticipado por haber llegado a ${threshold} invitaciones confirmadas.`,
    activePartner: 'Tienes acceso anticipado por ser partner en activo.',
    partnerReferral:
      'Tienes acceso anticipado gracias a la invitación de un partner.',
    other: 'Tienes acceso anticipado.',
    notYet: (remaining: number) =>
      `${referrals(remaining)} para conseguir acceso anticipado.`,
  },
  landing: {
    sentence: (
      threshold: number,
      percent: number,
      qualifiesForWaveOne: boolean,
    ) =>
      !qualifiesForWaveOne
        ? `${threshold} invitaciones confirmadas → un cupón del ${percent}\u00a0%`
        : `${threshold} invitaciones confirmadas → acceso anticipado y un cupón del ${percent}\u00a0%`,
    couponLabel: 'cupón',
    steps: (
      stepPercent: number,
      stepReferrals: number,
      maximumPercent: number,
    ) =>
      `Cada cupón sube un ${stepPercent}\u00a0% por cada ${stepReferrals} invitaciones confirmadas más, hasta el ${maximumPercent}\u00a0%.`,
    moreCoupons: (numbers: readonly number[], unlocks: readonly number[]) =>
      `${numbers.length === 1 ? 'El Cupón' : 'Los Cupones'} ${list(numbers)} ${numbers.length === 1 ? 'empieza' : 'empiezan'} en ${list(unlocks)}.`,
    condition:
      'Los cupones se desbloquean cuando la persona que has invitado hace su primer pedido.',
    held: (expiryYears: number) =>
      `Los cupones se pueden usar desde el primer pedido de una persona que hayas invitado, durante ${expiryYears} años después del lanzamiento.`,
    waveOne: (threshold: number) =>
      `Con ${threshold} invitaciones confirmadas también consigues acceso anticipado.`,
  },
} as const;
