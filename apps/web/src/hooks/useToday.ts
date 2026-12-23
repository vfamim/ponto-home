import { useEffect, useState } from 'react';
import type { Profile, TimeLog } from '@ponto/shared';
import { workerDay, type WorkerDay } from '@/lib/logs';
import { todayInBrasilia } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';

/** Quem está ativo hoje e as batidas do dia, da mais nova para a mais antiga. */
export function useToday() {
  const [days, setDays] = useState<WorkerDay[]>([]);
  const [logs, setLogs] = useState<TimeLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const load = async () => {
      const today = todayInBrasilia();
      const [workers, todayLogs, daysOff] = await Promise.all([
        supabase.from('profiles').select('*').eq('role', 'worker').eq('active', true).order('full_name'),
        supabase.from('time_logs').select('*').gte('logged_at', `${today}T00:00:00-03:00`).order('logged_at', { ascending: false }),
        supabase.from('attendance_days').select('worker_id').eq('work_date', today).eq('status', 'day_off'),
      ]);
      const found = (todayLogs.data ?? []) as TimeLog[];
      const off = new Set((daysOff.data ?? []).map((day) => day.worker_id));
      setLogs(found);
      setDays(((workers.data ?? []) as Profile[]).map((worker) => workerDay(worker, found, off.has(worker.id))));
      // Sem as batidas, todo mundo pareceria ausente.
      setFailed(Boolean(workers.error || todayLogs.error));
      setLoading(false);
    };
    void load();
  }, []);

  return { days, logs, loading, failed };
}
