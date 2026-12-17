// Spanish copy from docs/translations/es/copy/leaderboard.md.

const rankLabel = 'Puesto';

function confirmedReferralsLabel(count: number): string {
  return count === 1 ? 'invitación confirmada' : 'invitaciones confirmadas';
}

export const leaderboardCopy = {
  meta: {
    title: 'Clasificación de invitaciones de Valstara',
    description:
      'Consulta la clasificación anónima de la lista de espera de Valstara, ordenada por invitaciones confirmadas.',
  },
  heading: 'Clasificación de invitaciones',
  introduction:
    'Ordenada por invitaciones confirmadas. Muestra hasta los 10 primeros puestos.',
  loading: 'Cargando la clasificación más reciente.',
  empty: 'Todavía no hay invitaciones confirmadas en esta clasificación.',
  paused: 'La clasificación está en pausa en este momento.',
  unavailable:
    'La clasificación no está disponible en este momento. Vuelve a mirarla en breve.',
  snapshotAsOf: 'Última actualización:',
  snapshotAge(seconds: number): string {
    if (seconds < 60) {
      return `Actualizada hace ${seconds} ${seconds === 1 ? 'segundo' : 'segundos'}.`;
    }
    const minutes = Math.floor(seconds / 60);
    return `Actualizada hace ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}.`;
  },
  rankLabel,
  rank(rank: number): string {
    return `${rankLabel} ${rank}`;
  },
  handle(handle: string): string {
    return `Perfil anónimo ${handle}`;
  },
  confirmedReferralsLabel,
  confirmedReferrals(count: number): string {
    return `${count} ${confirmedReferralsLabel(count)}`;
  },
} as const;

export const leaderboardPanelCopy = {
  counts: {
    heading: 'Qué cuenta',
    lines: [
      'Solo cuentan las personas invitadas que han confirmado su dirección de email.',
      'Las cifras son exactas, y cada persona aparece con un nombre anónimo.',
    ],
  },
  cta: {
    heading: 'Consigue tu propio enlace de invitación',
    join: 'Únete a la lista de espera',
    member:
      '¿Ya estás en la lista de espera? Abre tu página personal desde el enlace de nuestros emails.',
  },
} as const;
