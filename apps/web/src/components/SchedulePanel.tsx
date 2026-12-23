import { useCallback, useEffect, useState } from 'react';
import type { Profile } from '@ponto/shared';
import { StatusBanner } from '@/components/StatusBanner';
import { ui } from '@/components/ui';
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
    <form onSubmit={handleSubmit} noValidate className={`${ui.card} max-w-2xl space-y-5 p-5`}>
      <div>
        <h2 className={ui.heading}>Jornada de {worker.full_name}</h2>
        <p className="mt-1 text-sub">Os dias anteriores à data de início continuam com a jornada antiga.</p>
      </div>

      {error && <StatusBanner type="error" message={error} />}
      {saved && <StatusBanner type="success" message="Jornada atualizada." />}

      {draft ? <ScheduleFields value={draft} onChange={setDraft} /> : !error && <p className="text-sub">Carregando...</p>}

      {versions.length > 0 && (
        <div>
          <h3 className={ui.label}>Jornadas cadastradas</h3>
          <ul className="divide-y divide-line">
            {versions.map((version) => (
              <li key={version.id} className="flex items-center justify-between gap-3">
                <span>Desde {formatDate(version.starts_on)}: {describe(version)}</span>
                <button type="button" disabled={busy} onClick={() => handleDelete(version)}
                  aria-label={`Excluir jornada de ${formatDate(version.starts_on)}`}
                  className={`${ui.link} shrink-0 px-2 text-danger hover:text-danger`}>
                  Excluir
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-3 pt-2">
        <button type="submit" disabled={busy || !draft}
          className={`${ui.primary} flex-1`}>
          {busy ? 'Salvando...' : 'Salvar jornada'}
        </button>
        <button type="button" onClick={onClose}
          className={ui.secondary}>
          Fechar
        </button>
      </div>
    </form>
  );
}
