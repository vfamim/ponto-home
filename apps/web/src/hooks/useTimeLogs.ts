import { useState, useEffect, useCallback } from 'react';
import { buildTimeLogsCsv } from '@/lib/csv';
import { nextDay } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';
import type { TimeLog } from '@ponto/shared';

interface UseTimeLogsParams {
  workerId?: string;
  logType?: string;
  dateFrom?: string;
  dateTo?: string;
}

export function useTimeLogs(params: UseTimeLogsParams = {}) {
  const [logs, setLogs] = useState<TimeLog[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    let query = supabase
      .from('time_logs')
      .select('*')
      .order('logged_at', { ascending: false })
      .limit(500);

    if (params.workerId) query = query.eq('worker_id', params.workerId);
    if (params.logType) query = query.eq('log_type', params.logType);
    // O dia vai da meia-noite à meia-noite de Brasília, e o "Até" inclui o dia escolhido.
    if (params.dateFrom) query = query.gte('logged_at', `${params.dateFrom}T00:00:00-03:00`);
    if (params.dateTo) query = query.lt('logged_at', `${nextDay(params.dateTo)}T00:00:00-03:00`);

    const { data, error } = await query;

    if (error) {
      console.error('Error fetching time logs:', error.message);
    } else {
      setLogs(data as TimeLog[]);
    }
    setLoading(false);
  }, [params.workerId, params.logType, params.dateFrom, params.dateTo]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const insertManualLog = async (log: {
    worker_id: string;
    log_type: string;
    logged_at: string;
    qr_code_value: string;
  }) => {
    const { error } = await supabase.from('time_logs').insert({
      ...log,
      boss_id: (await supabase.auth.getUser()).data.user?.id,
      log_source: 'manual',
      synced: true,
    });
    if (error) throw error;
    await fetchLogs();
  };

  const exportCsv = (names: Record<string, string>) => {
    // O BOM faz o Excel mostrar os acentos certos.
    const blob = new Blob(['\ufeff', buildTimeLogsCsv(logs, names)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `time_logs_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return { logs, loading, insertManualLog, exportCsv, refetch: fetchLogs };
}
