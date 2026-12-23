import { useState } from 'react';
import type { LogType } from '@ponto/shared';
import { DateRangePicker } from '@/components/DateRangePicker';
import { TimeLogTable } from '@/components/TimeLogTable';
import { Icon, Spinner, ui } from '@/components/ui';
import { useTimeLogs } from '@/hooks/useTimeLogs';
import { useWorkers } from '@/hooks/useWorkers';
import { LOG_INFO } from '@/lib/logs';

export default function TimeLogsPage() {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [logType, setLogType] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const { workers, loading: loadingWorkers } = useWorkers();
  const { logs, loading, exportCsv } = useTimeLogs({
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    logType: logType || undefined,
  });
  const names = Object.fromEntries(workers.map((worker) => [worker.id, worker.full_name]));
  const active = [dateFrom, dateTo, logType].filter(Boolean).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h1 className={ui.title}>Registros</h1>
        <button type="button" onClick={() => exportCsv(names)} disabled={loading || loadingWorkers} className={`${ui.link} gap-2`}>
          <Icon name="share" />
          Exportar CSV
        </button>
      </div>

      <button type="button" aria-expanded={showFilters} aria-controls="filtros" onClick={() => setShowFilters(!showFilters)}
        className={`${ui.field} flex items-center justify-between font-semibold lg:hidden`}>
        {active > 0 ? `Filtros (${active})` : 'Filtrar por data ou tipo'}
        <Icon name="down" className={`size-5 ${showFilters ? 'rotate-180' : ''}`} />
      </button>
      <div id="filtros" className={`${showFilters ? 'flex' : 'hidden'} flex-wrap gap-3.5 lg:flex`}>
        <DateRangePicker dateFrom={dateFrom} dateTo={dateTo} onDateFromChange={setDateFrom} onDateToChange={setDateTo} />
        <label className="min-w-44 flex-1 lg:max-w-60">
          <span className={ui.label}>Tipo</span>
          <select value={logType} onChange={(e) => setLogType(e.target.value)} className={ui.field}>
            <option value="">Todos</option>
            {(Object.keys(LOG_INFO) as LogType[]).map((type) => <option key={type} value={type}>{LOG_INFO[type].label}</option>)}
          </select>
        </label>
      </div>

      {loading || loadingWorkers ? <Spinner /> : <TimeLogTable logs={logs} names={names} />}
    </div>
  );
}
