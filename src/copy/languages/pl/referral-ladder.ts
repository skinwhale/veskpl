// Polish copy from docs/translations/pl/copy/referral-ladder.md.

function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const lastDigit = n % 10;
  const lastTwo = n % 100;
  return lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14)
    ? few
    : many;
}

const referrals = (count: number) =>
  `Jeszcze ${count} ${plural(count, 'potwierdzone polecenie', 'potwierdzone polecenia', 'potwierdzonych poleceń')}`;

const list = (values: readonly (number | string)[]) =>
  values.length < 2
    ? values.join('')
    : `${values.slice(0, -1).join(', ')} i ${values.at(-1)}`;

const earlyAccessOpens = 'Wcześniejszy dostęp otworzymy 12 września 2027.';

export const referralLadderCopy = {
  separator: ' · ',
  coupon: (number: number, percent: number) => `Kupon ${number}: ${percent}%`,
  couponName: (number: number) => `Kupon ${number}`,
  percent: (percent: number) => `${percent}%`,
  nextPercent: (remaining: number, percent: number) =>
    `${referrals(remaining)} do ${percent}%`,
  nextCoupon: (remaining: number, number: number, percent: number) =>
    `${referrals(remaining)} do kuponu ${number} z rabatem ${percent}%`,
  complete: 'Wszystkie progi są osiągnięte',
  held: (expiryYears: number) =>
    `Kupony można wykorzystać, gdy jedna z poleconych przez ciebie osób złoży pierwsze zamówienie. Są ważne do upływu ${expiryYears} lat od oficjalnego startu.`,
  heldShort:
    'Do wykorzystania, gdy jedna z poleconych przez ciebie osób złoży pierwsze zamówienie.',
  heldState: 'Oczekuje',
  nextAt: (target: number) => `Przy ${target} potwierdzonych poleceniach`,
  earlyAccessPill: 'Wcześniejszy dostęp',
  afterHandover: '12 wrz 2027',
  earlyAccessOpens: earlyAccessOpens,
  partnerWelcome: {
    named: 'Jesteś na liście z polecenia partnera ',
    namedBenefits: (percent: number) =>
      `: wcześniejszy dostęp i ${percent}% rabatu na pierwsze zamówienie. ${earlyAccessOpens}`,
    retained: (percent: number) =>
      `Polecenie partnera daje ci wcześniejszy dostęp i ${percent}% rabatu na pierwsze zamówienie. ${earlyAccessOpens}`,
  },
  waveOne: {
    firstMembers: (firstMembers: string) =>
      `Masz wcześniejszy dostęp jako jedna z pierwszych ${firstMembers} osób z potwierdzonym adresem.`,
    referrals: (threshold: number) =>
      `Masz wcześniejszy dostęp za osiągnięcie progu ${threshold} potwierdzonych poleceń.`,
    activePartner: 'Masz wcześniejszy dostęp dzięki aktywnemu kontu partnera.',
    partnerReferral: 'Masz wcześniejszy dostęp dzięki poleceniu partnera.',
    other: 'Masz wcześniejszy dostęp.',
    notYet: (remaining: number) =>
      `${referrals(remaining)} do wcześniejszego dostępu.`,
  },
  landing: {
    sentence: (
      threshold: number,
      percent: number,
      qualifiesForWaveOne: boolean,
    ) =>
      !qualifiesForWaveOne
        ? `Po ${threshold} potwierdzonych poleceniach → kupon rabatowy ${percent}%`
        : `Po ${threshold} potwierdzonych poleceniach → wcześniejszy dostęp i kupon rabatowy ${percent}%`,
    couponLabel: 'kupon',
    steps: (
      stepPercent: number,
      stepReferrals: number,
      maximumPercent: number,
    ) =>
      `Każdy kupon rośnie o ${stepPercent}% po każdych kolejnych ${stepReferrals} potwierdzonych poleceniach, aż do ${maximumPercent}%.`,
    moreCoupons: (numbers: readonly number[], unlocks: readonly number[]) =>
      `${numbers.length === 1 ? 'Kupon' : 'Kupony'} ${list(numbers)} ${numbers.length === 1 ? 'zaczyna się' : 'zaczynają się'} od ${list(unlocks)}.`,
    condition:
      'Kupony odblokowują się, gdy polecona przez ciebie osoba złoży pierwsze zamówienie.',
    held: (expiryYears: number) =>
      `Kupony działają, gdy polecona osoba złoży pierwsze zamówienie, do upływu ${expiryYears} lat od oficjalnego startu.`,
    waveOne: (threshold: number) =>
      `Po ${threshold} potwierdzonych poleceniach dostajesz też wcześniejszy dostęp.`,
  },
} as const;
