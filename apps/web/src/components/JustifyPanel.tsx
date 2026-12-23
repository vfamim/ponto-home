import { useCallback, useEffect, useState } from 'react';
import type { Profile } from '@ponto/shared';
import { StatusBanner } from '@/components/StatusBanner';
import { ui } from '@/components/ui';
import { formatDate, todayInBrasilia } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';

interface Justification {
  id: string;
  absence_date: string;
  reason: string;
}


export function JustifyPanel({ worker, onClose }: { worker: Profile; onClose: () => void }) {
  const [date, setDate] = useState(todayInBrasilia());
  const [reason, setReason] = useState('');
  const [recent, setRecent] = useState<Justification[]>([]);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('justifications')
      .select('id, absence_date, reason')
      .eq('worker_id', worker.id)
      .order('absence_date', { ascending: false })
      .limit(10);
    if (error) setMessage({ ok: false, text: error.message });
    else setRecent(data as Justification[]);
  }, [worker.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const finish = async (error: { message: string } | null, text: string) => {
    setMessage(error ? { ok: false, text: error.message } : { ok: true, text });
    if (!error) await load();
    setBusy(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!date || !reason.trim()) {
      setMessage({ ok: false, text: 'Informe a data e o motivo.' });
      return;
    }
    setBusy(true);
    const { error } = await supabase
      .from('justifications')
      .upsert(
        { worker_id: worker.id, boss_id: worker.boss_id, absence_date: date, reason: reason.trim() },
        { onConflict: 'worker_id,absence_date' }
      );
    if (!error) setReason('');
    await finish(error, `Falta de ${formatDate(date)} justificada.`);
  };

  const handleDelete = async (item: Justification) => {
    if (!window.confirm(`Excluir a justificativa de ${formatDate(item.absence_date)}?`)) return;
    setBusy(true);
    const { error } = await supabase.from('justifications').delete().eq('id', item.id);
    await finish(error, 'Justificativa excluída.');
  };

  return (
    <form onSubmit={handleSubmit} noValidate className={`${ui.card} max-w-2xl space-y-5 p-5`}>
      <div>
        <h2 className={ui.heading}>Justificar falta de {worker.full_name}</h2>
        <p className="mt-1 text-sub">Serve para feriado, consulta, folga combinada. O dia deixa de contar como falta.</p>
      </div>

      {message && <StatusBanner type={message.ok ? 'success' : 'error'} message={message.text} />}

      <label className="block">
        <span className={ui.label}>Data</span>
        <input type="date" className={ui.field} value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label className="block">
        <span className={ui.label}>Motivo</span>
        <input type="text" maxLength={200} className={ui.field} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>

      {recent.length > 0 && (
        <div>
          <h3 className={ui.label}>Últimas justificativas</h3>
          <ul className="divide-y divide-line">
            {recent.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3">
                <span>{formatDate(item.absence_date)}: {item.reason}</span>
                <button type="button" disabled={busy} onClick={() => handleDelete(item)}
                  aria-label={`Excluir justificativa de ${formatDate(item.absence_date)}`}
                  className={`${ui.link} shrink-0 px-2 text-danger hover:text-danger`}>
                  Excluir
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-3 pt-2">
        <button type="submit" disabled={busy}
          className={`${ui.primary} flex-1`}>
          {busy ? 'Salvando...' : 'Salvar justificativa'}
        </button>
        <button type="button" onClick={onClose}
          className={ui.secondary}>
          Fechar
        </button>
      </div>
    </form>
  );
}
