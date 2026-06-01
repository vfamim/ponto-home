import { useState } from 'react';
import { useTimeLogs } from '@/hooks/useTimeLogs';
import { TimeLogTable } from '@/components/TimeLogTable';
import { DateRangePicker } from '@/components/DateRangePicker';

export default function TimeLogsPage() {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [logType, setLogType] = useState('');

  const { logs, loading, exportCsv } = useTimeLogs({
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    logType: logType || undefined,
  });

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-white">Registros de Ponto</h1>
        <p className="text-slate-400 text-sm mt-1">Monitore e filtre o histórico de batidas de ponto dos colaboradores.</p>
      </div>

      <div className="flex flex-wrap gap-5 items-end bg-slate-900/50 border border-slate-800/80 p-5 rounded-2xl shadow-lg">
        <DateRangePicker
          dateFrom={dateFrom}
          dateTo={dateTo}
          onDateFromChange={setDateFrom}
          onDateToChange={setDateTo}
        />

        <div className="flex flex-col">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">Tipo</label>
          <select
            value={logType}
            onChange={(e) => setLogType(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-slate-200 focus:ring-2 focus:ring-emerald-500/30 focus:border-transparent focus:outline-none transition-all cursor-pointer min-w-[160px]"
          >
            <option value="">Todos</option>
            <option value="clock_in">Entrada</option>
            <option value="clock_out">Saída</option>
            <option value="lunch_start">Almoço Início</option>
            <option value="lunch_end">Almoço Fim</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-400" />
        </div>
      ) : (
        <div className="bg-slate-900/40 border border-slate-800/80 rounded-2xl overflow-hidden shadow-sm">
          <TimeLogTable logs={logs} onExportCsv={exportCsv} />
        </div>
      )}
    </div>
  );
}

