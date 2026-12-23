export const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
/** Ordem de exibição: a semana de trabalho começa na segunda. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export interface DayDraft {
  enabled: boolean;
  startsAt: string;
  endsAt: string;
  breakMinutes: string;
}

export interface ScheduleDraft {
  startsOn: string;
  toleranceMinutes: string;
  /** Posição = dia da semana, 0 = domingo. */
  days: DayDraft[];
}

export interface ScheduleVersion {
  id: string;
  starts_on: string;
  late_tolerance_minutes: number;
  work_schedule_days: { weekday: number; starts_at: string; ends_at: string; break_minutes: number }[];
}

/** Data de hoje (AAAA-MM-DD) em Brasília, seja qual for o fuso do aparelho. */
export function todayInBrasilia(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now);
}

/** Dia seguinte a uma data AAAA-MM-DD. */
export function nextDay(date: string): string {
  const next = new Date(`${date}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

export const formatDate = (date: string) => date.split('-').reverse().join('/');

export function emptySchedule(lunchMinutes = 60): ScheduleDraft {
  return {
    startsOn: todayInBrasilia(),
    toleranceMinutes: '10',
    days: WEEKDAYS.map(() => ({ enabled: false, startsAt: '08:00', endsAt: '17:00', breakMinutes: String(lunchMinutes) })),
  };
}

export function draftFrom(version: ScheduleVersion, lunchMinutes?: number): ScheduleDraft {
  const draft = emptySchedule(lunchMinutes);
  draft.toleranceMinutes = String(version.late_tolerance_minutes);
  for (const day of version.work_schedule_days) {
    draft.days[day.weekday] = {
      enabled: true,
      startsAt: day.starts_at.slice(0, 5),
      endsAt: day.ends_at.slice(0, 5),
      breakMinutes: String(day.break_minutes),
    };
  }
  return draft;
}

export const hasWorkDays = (draft: ScheduleDraft) => draft.days.some((day) => day.enabled);

export function repeatFirstDay(draft: ScheduleDraft): ScheduleDraft {
  const first = WEEK_ORDER.map((weekday) => draft.days[weekday]).find((day) => day.enabled);
  return first ? { ...draft, days: draft.days.map((day) => (day.enabled ? { ...first } : day)) } : draft;
}

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const isWholeNumber = (text: string) => /^\d+$/.test(text);

/** Mensagem do primeiro problema encontrado, ou null. O banco confere de novo. */
export function validateSchedule(draft: ScheduleDraft): string | null {
  if (!draft.startsOn) return 'Informe a data de início da jornada.';
  if (!hasWorkDays(draft)) return 'Marque pelo menos um dia de trabalho.';
  for (const weekday of WEEK_ORDER) {
    const day = draft.days[weekday];
    if (!day.enabled) continue;
    const period = toMinutes(day.endsAt) - toMinutes(day.startsAt);
    if (!day.startsAt || !day.endsAt || period <= 0) return `${WEEKDAYS[weekday]}: a saída deve ser depois da entrada.`;
    if (!isWholeNumber(day.breakMinutes) || Number(day.breakMinutes) >= period) {
      return `${WEEKDAYS[weekday]}: o almoço deve ser menor que o período de trabalho.`;
    }
  }
  if (!isWholeNumber(draft.toleranceMinutes) || Number(draft.toleranceMinutes) > 240) {
    return 'A tolerância deve ficar entre 0 e 240 minutos.';
  }
  return null;
}

export function scheduleParams(workerId: string, draft: ScheduleDraft) {
  return {
    p_worker_id: workerId,
    p_starts_on: draft.startsOn,
    p_late_tolerance_minutes: Number(draft.toleranceMinutes),
    p_days: draft.days.flatMap((day, weekday) =>
      day.enabled
        ? [{ weekday, starts_at: day.startsAt, ends_at: day.endsAt, break_minutes: Number(day.breakMinutes) }]
        : []
    ),
  };
}

/** "Seg a sex, 08:00–17:00"; quando os horários variam, só os dias: "Seg, qua e sex". */
export function describeWeek(version: ScheduleVersion | undefined): string {
  const days = WEEK_ORDER.flatMap((weekday) => version?.work_schedule_days.filter((day) => day.weekday === weekday) ?? []);
  if (days.length === 0) return 'Sem jornada cadastrada';
  const names = days.map((day, i) => {
    const name = WEEKDAYS[day.weekday].slice(0, 3);
    return i === 0 ? name : name.toLowerCase();
  });
  const positions = days.map((day) => WEEK_ORDER.indexOf(day.weekday));
  const inSequence = days.length > 2 && positions.every((position, i) => position === positions[0] + i);
  const list = inSequence
    ? `${names[0]} a ${names[names.length - 1]}`
    : names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}` : names[0];
  const hours = new Set(days.map((day) => `${day.starts_at.slice(0, 5)}–${day.ends_at.slice(0, 5)}`));
  return hours.size === 1 ? `${list}, ${[...hours][0]}` : list;
}
