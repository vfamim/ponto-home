import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Profile, TimeLog, WorkerStatus } from '@ponto/shared';
import { LOG_TYPE_LABELS } from '@ponto/shared';
import { todayInBrasilia } from '@/lib/schedule';

export default function DashboardPage() {
  const [workerStatuses, setWorkerStatuses] = useState<WorkerStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [todayCount, setTodayCount] = useState({ clockIn: 0, clockOut: 0, lunchStart: 0, lunchEnd: 0 });

  useEffect(() => {
    fetchDashboard();
  }, []);

  const fetchDashboard = async () => {
    setLoading(true);

    const { data: workers } = await supabase
      .from('profiles')
      .select('*')
      .eq('role', 'worker')
      .eq('active', true);

    const today = todayInBrasilia();
    const [{ data: todayLogs }, { data: daysOff }] = await Promise.all([
      supabase
        .from('time_logs')
        .select('*')
        .gte('logged_at', `${today}T00:00:00-03:00`)
        .order('logged_at', { ascending: false }),
      supabase.from('attendance_days').select('worker_id').eq('work_date', today).eq('status', 'day_off'),
    ]);
    const offToday = new Set((daysOff ?? []).map((day) => day.worker_id));

    const logs = (todayLogs ?? []) as TimeLog[];
    const counts = { clockIn: 0, clockOut: 0, lunchStart: 0, lunchEnd: 0 };
    logs.forEach((log) => {
      if (log.log_type in counts) counts[log.log_type as keyof typeof counts]++;
    });
    setTodayCount(counts);

    const statuses: WorkerStatus[] = (workers ?? []).map((w: Profile) => {
      const workerLogs = logs.filter((l) => l.worker_id === w.id);
      const lastLog = workerLogs[0] ?? null;
      let status: WorkerStatus['status'] = offToday.has(w.id) ? 'day_off' : 'absent';
      if (lastLog) {
        if (lastLog.log_type === 'clock_in') status = 'clocked_in';
        else if (lastLog.log_type === 'lunch_start') status = 'on_lunch';
        else if (lastLog.log_type === 'lunch_end') status = 'clocked_in';
        else if (lastLog.log_type === 'clock_out') status = 'clocked_out';
      }
      return { profile: w, last_log: lastLog, status };
    });

    setWorkerStatuses(statuses);
    setLoading(false);
  };

  const statusLabel: Record<WorkerStatus['status'], string> = {
    clocked_in: 'Presente',
    clocked_out: 'Saiu',
    on_lunch: 'No almoço',
    absent: 'Ausente',
    day_off: 'Folga',
  };

  const statusColor: Record<WorkerStatus['status'], string> = {
    clocked_in: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
    clocked_out: 'bg-slate-800 text-slate-400 border border-slate-700',
    on_lunch: 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
    absent: 'bg-rose-500/10 text-rose-400 border border-rose-500/20',
    day_off: 'bg-sky-500/10 text-sky-400 border border-sky-500/20',
  };

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-400" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-white">Painel de Hoje</h1>
        <p className="text-slate-400 text-sm mt-1">Acompanhe o status e registros dos colaboradores em tempo real.</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-emerald-950/20 border border-emerald-900/30 rounded-2xl p-5 text-center shadow-lg shadow-emerald-950/5">
          <p className="text-3xl font-extrabold text-emerald-450">{todayCount.clockIn}</p>
          <p className="text-xs font-semibold text-emerald-500/80 mt-1 uppercase tracking-wider">Entradas</p>
        </div>
        <div className="bg-rose-950/20 border border-rose-900/30 rounded-2xl p-5 text-center shadow-lg shadow-rose-950/5">
          <p className="text-3xl font-extrabold text-rose-450">{todayCount.clockOut}</p>
          <p className="text-xs font-semibold text-rose-500/80 mt-1 uppercase tracking-wider">Saídas</p>
        </div>
        <div className="bg-amber-950/20 border border-amber-900/30 rounded-2xl p-5 text-center shadow-lg shadow-amber-950/5">
          <p className="text-3xl font-extrabold text-amber-450">{todayCount.lunchStart}</p>
          <p className="text-xs font-semibold text-amber-500/80 mt-1 uppercase tracking-wider">Almoço Início</p>
        </div>
        <div className="bg-sky-950/20 border border-sky-900/30 rounded-2xl p-5 text-center shadow-lg shadow-sky-950/5">
          <p className="text-3xl font-extrabold text-sky-450">{todayCount.lunchEnd}</p>
          <p className="text-xs font-semibold text-sky-500/80 mt-1 uppercase tracking-wider">Almoço Fim</p>
        </div>
      </div>

      <div className="space-y-4">
        <h2 className="text-xl font-bold text-white">Status dos Colaboradores</h2>
        <div className="grid gap-4">
          {workerStatuses.map((ws) => (
            <div key={ws.profile.id} className="bg-slate-900/40 border border-slate-800/80 hover:border-slate-700/50 transition-all duration-300 rounded-2xl p-5 flex items-center justify-between shadow-sm">
              <div>
                <p className="text-lg font-bold text-white">{ws.profile.full_name}</p>
                {ws.last_log ? (
                  <p className="text-sm text-slate-400 mt-1">
                    Último registro: <span className="font-semibold text-slate-350">{LOG_TYPE_LABELS[ws.last_log.log_type]}</span> às <span className="font-semibold text-slate-350">{new Date(ws.last_log.logged_at).toLocaleTimeString('pt-BR')}</span>
                  </p>
                ) : (
                  <p className="text-sm text-slate-500 mt-1">Nenhum registro hoje</p>
                )}
              </div>
              <span className={`px-4 py-1.5 rounded-full text-xs font-bold border ${statusColor[ws.status]}`}>
                {statusLabel[ws.status]}
              </span>
            </div>
          ))}
          {workerStatuses.length === 0 && (
            <div className="text-center py-16 bg-slate-900/20 border border-dashed border-slate-800/80 rounded-2xl">
              <p className="text-slate-500 text-sm">Nenhum colaborador ativo cadastrado</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
