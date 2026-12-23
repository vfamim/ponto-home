import { useCallback, useEffect, useState } from 'react';
import type { Profile } from '@ponto/shared';
import { formatDate, todayInBrasilia } from '@/lib/schedule';
import { supabase } from '@/lib/supabase';

interface Justification {
  id: string;
  absence_date: string;
  reason: string;
}

const field =
  'w-full bg-slate-950 border border-slate-800/80 rounded-xl px-4 py-2.5 text-white text-sm focus:ring-2 focus:ring-emerald-500/30 focus:outline-none';
const label = 'block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5';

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
    <form onSubmit={handleSubmit} noValidate className="space-y-5 bg-slate-900 [color-scheme:dark] border border-slate-800/80 p-6 rounded-2xl shadow-xl max-w-lg">
      <div>
        <h2 className="text-xl font-bold text-white">Justificar falta de {worker.full_name}</h2>
        <p className="text-slate-400 text-sm mt-1">Serve para feriado, consulta, folga combinada. O dia deixa de contar como falta.</p>
      </div>

      {message && (
        <p role={message.ok ? 'status' : 'alert'}
          className={`px-4 py-3 rounded-xl text-sm font-semibold border ${
            message.ok ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-rose-500/10 border-rose-500/20 text-rose-400'
          }`}>
          {message.text}
        </p>
      )}

      <label className="block">
        <span className={label}>Data</span>
        <input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label className="block">
        <span className={label}>Motivo</span>
        <input type="text" maxLength={200} className={field} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>

      {recent.length > 0 && (
        <div>
          <h3 className={label}>Últimas justificativas</h3>
          <ul className="space-y-2 text-sm text-slate-300">
            {recent.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3">
                <span>{formatDate(item.absence_date)}: {item.reason}</span>
                <button type="button" disabled={busy} onClick={() => handleDelete(item)}
                  aria-label={`Excluir justificativa de ${formatDate(item.absence_date)}`}
                  className="text-xs font-bold px-3 py-1.5 rounded-lg border text-rose-400 hover:bg-rose-500/10 border-rose-500/20 cursor-pointer">
                  Excluir
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-3 pt-2">
        <button type="submit" disabled={busy}
          className="flex-1 bg-emerald-400 hover:bg-emerald-500 text-slate-950 py-2.5 px-4 rounded-xl font-black text-sm cursor-pointer disabled:opacity-50">
          {busy ? 'Salvando...' : 'Salvar justificativa'}
        </button>
        <button type="button" onClick={onClose}
          className="px-4 py-2.5 border border-slate-800 hover:bg-slate-800/40 text-slate-400 hover:text-white rounded-xl text-sm font-semibold cursor-pointer">
          Fechar
        </button>
      </div>
    </form>
  );
}
