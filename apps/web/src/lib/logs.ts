import type { LogType, Profile, TimeLog, WorkerStatus } from '@ponto/shared';
import type { IconName } from '@/components/ui';
import { WEEKDAYS, formatDate, todayInBrasilia } from '@/lib/schedule';

/** Como a batida aparece para o responsável (na tela da funcionária o texto é em primeira pessoa). */
export const LOG_INFO: Record<LogType, { label: string; icon: IconName; color: string }> = {
  clock_in: { label: 'Entrada', icon: 'enter', color: 'text-[#14743f]' },
  lunch_start: { label: 'Saiu para o almoço', icon: 'fork', color: 'text-[#8a5a00]' },
  lunch_end: { label: 'Voltou do almoço', icon: 'back', color: 'text-[#1457a8]' },
  clock_out: { label: 'Saída', icon: 'exit', color: 'text-danger' },
};

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const clock = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
export const formatTime = (date: string | Date) => clock.format(new Date(date));

const weekdayOf = (day: string) => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()];

/** "Terça, 22 de dezembro"; o ano só aparece quando não é o atual. */
export function longDate(day: string, today = todayInBrasilia()): string {
  const [year, month, date] = day.split('-').map(Number);
  return `${weekdayOf(day)}, ${date} de ${MONTHS[month - 1]}${day.slice(0, 4) === today.slice(0, 4) ? '' : ` de ${year}`}`;
}

export const dayTitle = (day: string) => (day === todayInBrasilia() ? 'Hoje' : longDate(day));
export const shortDay = (day: string) => (day === todayInBrasilia() ? 'Hoje' : `${weekdayOf(day).slice(0, 3)}, ${formatDate(day)}`);

/** Mantém a ordem recebida. */
export function groupByDay(logs: TimeLog[]): { day: string; logs: TimeLog[] }[] {
  const groups: { day: string; logs: TimeLog[] }[] = [];
  for (const log of logs) {
    const day = todayInBrasilia(new Date(log.logged_at));
    const last = groups[groups.length - 1];
    if (last?.day === day) last.logs.push(log);
    else groups.push({ day, logs: [log] });
  }
  return groups;
}

export interface WorkerDay {
  profile: Profile;
  status: WorkerStatus['status'];
  times: Partial<Record<LogType, string>>;
}

const STATUS_AFTER: Record<LogType, WorkerStatus['status']> = {
  clock_in: 'clocked_in',
  lunch_start: 'on_lunch',
  lunch_end: 'clocked_in',
  clock_out: 'clocked_out',
};

/** Resumo do dia de uma pessoa. `logs` vem da batida mais nova para a mais antiga. */
export function workerDay(profile: Profile, logs: TimeLog[], dayOff: boolean): WorkerDay {
  const own = logs.filter((log) => log.worker_id === profile.id);
  const times: WorkerDay['times'] = {};
  // Se a mesma batida se repete, vale a primeira entrada e a última das outras.
  for (const log of own) if (log.log_type === 'clock_in' || !times[log.log_type]) times[log.log_type] = formatTime(log.logged_at);
  const status = own[0] ? STATUS_AFTER[own[0].log_type] : dayOff ? 'day_off' : 'absent';
  return { profile, status, times };
}
