import { supabase } from '@/lib/supabase';
import { scheduleParams, todayInBrasilia, type ScheduleDraft, type ScheduleVersion } from '@/lib/schedule';

export async function saveSchedule(workerId: string, draft: ScheduleDraft): Promise<void> {
  const { error } = await supabase.rpc('save_work_schedule', scheduleParams(workerId, draft));
  if (error) throw new Error(error.message);
}

/** Da mais nova para a mais antiga. Versões sem dias marcam o fim de uma jornada e não aparecem na tela. */
export async function fetchSchedules(workerId: string): Promise<ScheduleVersion[]> {
  const { data, error } = await supabase
    .from('work_schedules')
    .select('id, starts_on, late_tolerance_minutes, work_schedule_days(weekday, starts_at, ends_at, break_minutes)')
    .eq('worker_id', workerId)
    .order('starts_on', { ascending: false });
  if (error) throw new Error(error.message);
  return (data as ScheduleVersion[]).filter((version) => version.work_schedule_days.length > 0);
}

/** A jornada que vale hoje para cada pessoa. Uma versão sem dias quer dizer que a jornada terminou. */
export async function fetchCurrentSchedules(): Promise<Record<string, ScheduleVersion>> {
  const { data, error } = await supabase
    .from('work_schedules')
    .select('id, worker_id, starts_on, late_tolerance_minutes, work_schedule_days(weekday, starts_at, ends_at, break_minutes)')
    .lte('starts_on', todayInBrasilia())
    .order('starts_on', { ascending: false });
  if (error) throw new Error(error.message);
  const current: Record<string, ScheduleVersion> = {};
  for (const version of data as (ScheduleVersion & { worker_id: string })[]) current[version.worker_id] ??= version;
  return current;
}

export async function deleteSchedule(id: string): Promise<void> {
  const { error } = await supabase.from('work_schedules').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function fetchLunchMinutes(): Promise<number> {
  const { data } = await supabase.from('app_config').select('value').eq('key', 'lunch_break_minutes').maybeSingle();
  const minutes = Number(data?.value);
  return Number.isInteger(minutes) && minutes > 0 ? minutes : 60;
}
