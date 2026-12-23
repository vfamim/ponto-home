import { useEffect, useState } from 'react';
import { ScheduleFields } from '@/components/ScheduleFields';
import { emptySchedule, hasWorkDays, validateSchedule, type ScheduleDraft } from '@/lib/schedule';
import { fetchLunchMinutes } from '@/lib/scheduleApi';

interface WorkerFormProps {
  onSubmit: (data: { full_name: string; pin_code: string; phone: string; schedule?: ScheduleDraft }) => Promise<void>;
  onCancel: () => void;
}

export function WorkerForm({ onSubmit, onCancel }: WorkerFormProps) {
  const [fullName, setFullName] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [phone, setPhone] = useState('');
  const [schedule, setSchedule] = useState(() => emptySchedule());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Só muda dias ainda não marcados, para não apagar o que a pessoa já digitou.
    fetchLunchMinutes().then((minutes) =>
      setSchedule((current) => ({
        ...current,
        days: current.days.map((day) => (day.enabled ? day : { ...day, breakMinutes: String(minutes) })),
      }))
    ).catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const withSchedule = hasWorkDays(schedule);
    const problem = withSchedule ? validateSchedule(schedule) : null;
    if (problem) {
      setError(problem);
      return;
    }
    setLoading(true);
    setError(null);

    try {
      await onSubmit({ full_name: fullName, pin_code: pinCode, phone, ...(withSchedule && { schedule }) });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro ao criar funcionario';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5 bg-slate-900 [color-scheme:dark] border border-slate-800/80 p-6 rounded-2xl shadow-xl max-w-2xl">
      {error && (
        <div className="bg-rose-500/10 border border-rose-500/20 text-rose-400 px-4 py-3 rounded-xl text-sm font-semibold">
          {error}
        </div>
      )}

      <div>
        <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">Nome completo</label>
        <input
          type="text"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          required
          className="w-full bg-slate-950 border border-slate-800/80 rounded-xl px-4 py-2.5 text-white focus:ring-2 focus:ring-emerald-500/30 focus:border-transparent focus:outline-none transition-all text-sm font-medium"
        />
      </div>

      <div>
        <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">PIN (4 dígitos)</label>
        <input
          type="text"
          inputMode="numeric"
          maxLength={4}
          value={pinCode}
          onChange={(e) => setPinCode(e.target.value.replace(/\D/g, ''))}
          required
          className="w-full bg-slate-950 border border-slate-800/80 rounded-xl px-4 py-2.5 text-white focus:ring-2 focus:ring-emerald-500/30 focus:border-transparent focus:outline-none transition-all text-sm font-mono tracking-widest text-center"
        />
      </div>

      <div>
        <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">Telefone</label>
        <input
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className="w-full bg-slate-950 border border-slate-800/80 rounded-xl px-4 py-2.5 text-white focus:ring-2 focus:ring-emerald-500/30 focus:border-transparent focus:outline-none transition-all text-sm font-medium"
        />
      </div>

      <div>
        <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">Foto de perfil</label>
        <input
          type="file"
          accept="image/*"
          className="w-full text-sm text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-slate-800 file:text-slate-300 hover:file:bg-slate-700 file:cursor-pointer"
        />
      </div>

      <ScheduleFields value={schedule} onChange={setSchedule} />
      <p className="text-slate-500 text-xs">Se preferir, deixe os dias desmarcados e cadastre a jornada depois. Sem ela, não há saldo de horas nem aviso de falta.</p>

      <div className="flex gap-3 pt-2">
        <button
          type="submit"
          disabled={loading}
          className="flex-1 bg-emerald-400 hover:bg-emerald-500 text-slate-950 py-2.5 px-4 rounded-xl font-black text-sm shadow-md shadow-emerald-400/5 transition-all cursor-pointer disabled:opacity-50"
        >
          {loading ? 'Criando...' : 'Criar Colaborador'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2.5 border border-slate-850 hover:bg-slate-800/40 text-slate-400 hover:text-white rounded-xl text-sm font-semibold transition-all cursor-pointer"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}

