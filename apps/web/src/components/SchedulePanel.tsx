import { useCallback, useEffect, useState } from 'react';
import type { Profile } from '@ponto/shared';
import { ScheduleFields } from '@/components/ScheduleFields';
import { WEEKDAYS, WEEK_ORDER, draftFrom, emptySchedule, formatDate, validateSchedule, type ScheduleDraft, type ScheduleVersion } from '@/lib/schedule';
import { deleteSchedule, fetchLunchMinutes, fetchSchedules, saveSchedule } from '@/lib/scheduleApi';

const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'Não foi possível salvar. Tente de novo.');

const describe = (version: ScheduleVersion) =>
  WEEK_ORDER.flatMap((weekday) => version.work_schedule_days.filter((day) => day.weekday === weekday))
    .map((day) => `${WEEKDAYS[day.weekday].slice(0, 3)} ${day.starts_at.slice(0, 5)}–${day.ends_at.slice(0, 5)}`)
    .join(', ');

export function SchedulePanel({ worker, onClose }: { worker: Profile; onClose: () => void }) {
  const [draft, setDraft] = useState<ScheduleDraft | null>(null);
  const [versions, setVersions] = useState<ScheduleVersion[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [found, lunchMinutes] = await Promise.all([fetchSchedules(worker.id), fetchLunchMinutes()]);
    setVersions(found);
    setDraft(found[0] ? draftFrom(found[0], lunchMinutes) : emptySchedule(lunchMinutes));
  }, [worker.id]);

  useEffect(() => {
    load().catch((err: unknown) => setError(messageOf(err)));
  }, [load]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await action();
      await load();
      setSaved(true);
    } catch (err: unknown) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const problem = validateSchedule(draft);
    if (problem) {
      setSaved(false);
      setError(problem);
      return;
    }
    void run(() => saveSchedule(worker.id, draft));
  };

  const handleDelete = (version: ScheduleVersion) => {
    if (window.confirm(`Excluir a jornada que começa em ${formatDate(version.starts_on)}? O saldo desses dias será recalculado.`)) {
      void run(() => deleteSchedule(version.id));
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5 bg-slate-900 [color-scheme:dark] border border-slate-800/80 p-6 rounded-2xl shadow-xl max-w-2xl">
      <div>
        <h2 className="text-xl font-bold text-white">Jornada de {worker.full_name}</h2>
        <p className="text-slate-400 text-sm mt-1">Os dias anteriores à data de início continuam com a jornada antiga.</p>
      </div>

      {error && <p role="alert" className="bg-rose-500/10 border border-rose-500/20 text-rose-400 px-4 py-3 rounded-xl text-sm font-semibold">{error}</p>}
      {saved && <p role="status" className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 px-4 py-3 rounded-xl text-sm font-semibold">Jornada atualizada.</p>}

      {draft ? <ScheduleFields value={draft} onChange={setDraft} /> : !error && <p className="text-slate-400 text-sm">Carregando...</p>}

      {versions.length > 0 && (
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">Jornadas cadastradas</h3>
          <ul className="space-y-2 text-sm text-slate-300">
            {versions.map((version) => (
              <li key={version.id} className="flex items-center justify-between gap-3">
                <span>Desde {formatDate(version.starts_on)}: {describe(version)}</span>
                <button type="button" disabled={busy} onClick={() => handleDelete(version)}
                  aria-label={`Excluir jornada de ${formatDate(version.starts_on)}`}
                  className="text-xs font-bold px-3 py-1.5 rounded-lg border text-rose-400 hover:bg-rose-500/10 border-rose-500/20 cursor-pointer">
                  Excluir
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-3 pt-2">
        <button type="submit" disabled={busy || !draft}
          className="flex-1 bg-emerald-400 hover:bg-emerald-500 text-slate-950 py-2.5 px-4 rounded-xl font-black text-sm cursor-pointer disabled:opacity-50">
          {busy ? 'Salvando...' : 'Salvar jornada'}
        </button>
        <button type="button" onClick={onClose}
          className="px-4 py-2.5 border border-slate-800 hover:bg-slate-800/40 text-slate-400 hover:text-white rounded-xl text-sm font-semibold cursor-pointer">
          Fechar
        </button>
      </div>
    </form>
  );
}
